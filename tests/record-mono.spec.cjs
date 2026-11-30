// 녹음이 한쪽 귀로만 들리던 문제 (owner, 2026-11-30: "녹음한 게 왼쪽 스피커로만 들려"): a 2-channel microphone with the
// voice on one side only is recorded as one channel at full level (app/media.js M.capture + app/mic-channels.js).
// The microphone here is a fake built from Web Audio (an oscillator on one side of a ChannelMerger), and Chromium's
// MediaRecorder encodes it: what an iPhone's mic and Safari's encoder do is NOT tested here.
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test);
const KEY = 'vocal-zip_mvp_v1';
const stub = `window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:'ui-test-user',email:'test@example.invalid'}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{access_token:'t'}}})},
 storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:'/x.wav'},error:null}),upload:async()=>({error:null}),remove:async()=>({error:null})})},
 from:()=>{const c={};for(const m of ['select','eq','is','order','range','upsert','update','delete','maybeSingle'])c[m]=()=>c;c.then=r=>r({data:[],error:null});return c}})};`;
const seed = {categories:[], songs:[{id:'s1', title:'This Is the Moment'}], lessons:[], assignments:[], practices:[], performances:[], comparisonReports:[], dailyGoals:[]};

/** side: 'left' | 'right' (2 channels, sound on one side) | 'mono' (a track that reports 1 channel) | null (Chromium's
 * own fake device, which reports 2 channels when voice processing is off). Constraints asked are kept. */
function fakeStereoMic(side) {
  window.__constraints = [];
  const real = MediaDevices.prototype.getUserMedia;
  const fake = async function (constraints) {
    window.__constraints.push(constraints);
    if (!side) return real.call(navigator.mediaDevices, constraints);
    const ctx = new AudioContext(), osc = ctx.createOscillator(), level = ctx.createGain(), merge = ctx.createChannelMerger(2), dest = ctx.createMediaStreamDestination();
    osc.frequency.value = 330; level.gain.value = .5;
    if (side === 'mono') level.connect(dest); else { level.connect(merge, 0, side === 'right' ? 1 : 0); merge.connect(dest); }
    osc.connect(level); osc.start();
    dest.stream.__mic = true;
    const track = dest.stream.getAudioTracks()[0], settings = track.getSettings.bind(track);
    track.getSettings = () => ({...settings(), channelCount:side === 'mono' ? 1 : 2}); // 2: as an iPhone's raw mic reports it
    return dest.stream;
  };
  Object.defineProperty(MediaDevices.prototype, 'getUserMedia', {value:fake, configurable:true, writable:true});
  Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {value:fake, configurable:true, writable:true});
}
async function boot(page, side) {
  page.__errors = [];
  page.on('pageerror', e => page.__errors.push(e.message));
  await page.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:stub}));
  await page.route('**/r2-config.js*', r => r.fulfill({contentType:'application/javascript', body:"window.VZIP_R2_ENDPOINT='';"}));
  await page.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await page.route('**/*.supabase.co/**', r => r.abort());
  await page.addInitScript(fakeStereoMic, side);
  await page.addInitScript(([k, s]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, s); sessionStorage.setItem('seeded', '1'); } }, [KEY, JSON.stringify(seed)]);
  await page.goto('/#/home');
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await expect(page.locator('#vzip-auth-screen')).toBeHidden();
  await page.evaluate(() => { window.vzipCloudSignedIn = () => false; });
}
/** Records ~1.5 s through VZ.media.capture and decodes the saved blob: channels, RMS of each channel (after the first
 * half second), the largest left−right difference, and what the mix chose. */
const recordTake = page => page.evaluate(async () => {
  const session = await VZ.media.capture({});
  session.start();
  await new Promise(r => setTimeout(r, 1500));
  const mix = session.monoMix, res = await session.stop();
  res.releaseProtection();
  return {mix, mime:session.mime, ...await window.__decode(res.blob), type:res.type, seconds:res.durationSeconds, waveform:res.waveform.length};
});
const addDecoder = page => page.evaluate(() => {
  window.__decode = async blob => {
    const buf = await new AudioContext().decodeAudioData(await blob.arrayBuffer());
    const chans = [...Array(buf.numberOfChannels)].map((_, i) => buf.getChannelData(i)), from = Math.floor(buf.sampleRate * .5);
    const rms = chans.map(c => { let s = 0; for (let i = from; i < c.length; i++) s += c[i] * c[i]; return Math.sqrt(s / Math.max(1, c.length - from)); });
    let diff = 0; if (chans.length > 1) for (let i = from; i < chans[0].length; i++) diff = Math.max(diff, Math.abs(chans[0][i] - chans[1][i]));
    return {channels:buf.numberOfChannels, rms, diff, duration:buf.duration};
  };
});
test.afterEach(async ({page}) => expect(page.__errors || []).toEqual([]));
test.skip(({browserName}) => browserName !== 'chromium', 'MediaRecorder on a Web Audio stream is Chromium-only here; not an iPhone test.');

test('a mic with the voice on the left only is saved as one channel at full level (녹음 화면 → 저장)', async ({page}) => {
  await boot(page, 'left');
  await page.goto('/#/record?song=s1');
  await addDecoder(page);
  await page.getByRole('button', {name:'녹음 시작', exact:true}).click();
  await expect(page.getByRole('button', {name:'녹음 종료', exact:true})).toBeVisible();
  await page.waitForTimeout(1600);
  await page.getByRole('button', {name:'녹음 종료', exact:true}).click();
  await page.locator('[data-review] [data-save]').click();
  await expect(page.getByText('저장했어요', {exact:true})).toBeVisible();
  const saved = await page.evaluate(async () => {
    const rows = await window.vzipReadMedia();
    return Promise.all(rows.map(async row => ({type:row.type, songId:row.songId, ...await window.__decode(window.vzipMediaBlob(row))})));
  });
  expect(saved).toHaveLength(1);
  const [take] = saved;
  expect(take.songId).toBe('s1');
  expect(take.type).toMatch(/^audio\/(mp4|webm)$/);
  // One channel — or, if an encoder writes two, the same sound in both ears.
  expect(take.channels === 1 || take.diff < .02).toBe(true);
  // A sine of amplitude .5 has RMS .354: the live side is kept whole (averaging with the silent side would give ~.18).
  for (const rms of take.rms) expect(rms).toBeGreaterThan(.26);
  // The microphone was asked for one channel, with voice processing still off.
  expect(await page.evaluate(() => window.__constraints[0])).toEqual({audio:{echoCancellation:false, noiseSuppression:false, autoGainControl:false, channelCount:{ideal:1}}});
});

test('a mic with the voice on the right only: the right side is kept', async ({page}) => {
  await boot(page, 'right');
  await addDecoder(page);
  const take = await recordTake(page);
  expect(take.mix).toBe('take-right');
  expect(take.type).toBe(take.mime.split(';')[0]);
  expect(take.channels === 1 || take.diff < .02).toBe(true);
  for (const rms of take.rms) expect(rms).toBeGreaterThan(.26);
  expect(take.seconds).toBeGreaterThan(1);
  expect(take.waveform).toBeGreaterThan(0);
});

test('when Web Audio cannot mix, the take is recorded from the microphone as before (never lost)', async ({page}) => {
  await boot(page, 'left');
  await addDecoder(page);
  // 1) The mix cannot be built.
  await page.evaluate(() => { window.__split = AudioContext.prototype.createChannelSplitter; AudioContext.prototype.createChannelSplitter = () => { throw Error('no splitter'); }; });
  let take = await recordTake(page);
  expect(take.mix).toBeNull();
  expect(Math.max(...take.rms)).toBeGreaterThan(.1);
  expect(take.seconds).toBeGreaterThan(1);
  // 2) The context never starts running (as an iPhone may do outside a tap): after a short wait, the plain recorder.
  await page.evaluate(() => {
    AudioContext.prototype.createChannelSplitter = window.__split;
    const state = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'state');
    Object.defineProperty(AudioContext.prototype, 'state', {configurable:true, get() { return this.__fakeSuspended ? 'suspended' : state.get.call(this); }});
    const make = window.AudioContext;
    window.AudioContext = function (...a) { const c = new make(...a); c.__fakeSuspended = true; c.resume = () => new Promise(() => {}); return c; };
    window.AudioContext.prototype = make.prototype;
    window.__decodeWith = make;
  });
  await page.evaluate(() => { const make = window.__decodeWith, decode = window.__decode; window.__decode = async blob => { const A = window.AudioContext; window.AudioContext = make; try { return await decode(blob); } finally { window.AudioContext = A; } }; });
  take = await recordTake(page);
  expect(take.mix).toBeNull();
  expect(Math.max(...take.rms)).toBeGreaterThan(.1);
  // 3) MediaRecorder refuses the mixed stream: the microphone's stream is recorded.
  await page.evaluate(() => {
    window.AudioContext = window.__decodeWith;
    const MR = window.MediaRecorder;
    window.MediaRecorder = function (stream, opts) { if (!stream.__mic) throw Error('no'); return new MR(stream, opts); };
    window.MediaRecorder.isTypeSupported = t => MR.isTypeSupported(t);
  });
  take = await recordTake(page);
  expect(take.mix).toBeNull();
  expect(Math.max(...take.rms)).toBeGreaterThan(.1);
});

test('a mic that reports one channel is recorded as it comes (no mix)', async ({page}) => {
  await boot(page, 'mono');
  await addDecoder(page);
  const take = await recordTake(page);
  expect(take.mix).toBeNull();
  expect(take.seconds).toBeGreaterThan(1);
  expect(Math.max(...take.rms)).toBeGreaterThan(.26);
});

test("Chromium's own fake mic (2 channels with voice processing off) records through the mix", async ({page}) => {
  await boot(page, null);
  await addDecoder(page);
  const take = await recordTake(page);
  expect(take.mix).not.toBeNull();
  expect(take.seconds).toBeGreaterThan(1);
  expect(take.duration).toBeGreaterThan(1);
  expect(await page.evaluate(() => window.__constraints[0])).toEqual({audio:{echoCancellation:false, noiseSuppression:false, autoGainControl:false, channelCount:{ideal:1}}});
});
