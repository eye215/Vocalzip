// 피아노 소리: 설정 › 기준음 소리 (피아노 / 맑은 소리), the reference notes of 오늘의 연습 and 보이스 체크 on the piano
// with the same notes and times as the sine, and the 피아노 멜로디 track of a song (render → play, 키 · 속도 · 반복 ·
// 마디로 이동 · 반주, 이어 듣기). Invented data and invented tiny scores only; no live account, cloud or network.
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test, {approvedHome:true});
const {KEY, stub} = require('./helpers/r2-fixture.cjs');
const NOW = '2026-11-20T03:00:00.000Z', TODAY = '2026-11-20';
test.afterEach(async ({page}) => expect(page.__errors || []).toEqual([]));

/* ---------- invented scores ---------- */
const STEPS = ['C', 'C', 'D', 'D', 'E', 'F', 'F', 'G', 'G', 'A', 'A', 'B'], ALTER = [0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0];
const pitch = m => '<pitch><step>' + STEPS[m % 12] + '</step>' + (ALTER[m % 12] ? '<alter>1</alter>' : '') + '<octave>' + (Math.floor(m / 12) - 1) + '</octave></pitch>';
/** A voice part of measures [[midi, beats], …] (divisions 2), with lyrics, an optional tempo and an optional piano part. */
function scoreXml(measures, {tempo = 120, piano = true, name = 'Voice'} = {}) {
  let k = 0;
  const voice = measures.map((bar, i) => '<measure number="' + (i + 1) + '">' + (i ? '' : '<attributes><divisions>2</divisions><key><fifths>0</fifths><mode>major</mode></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes>' + (tempo ? '<direction><sound tempo="' + tempo + '"/></direction>' : '')) +
    bar.map(([m, b]) => m == null ? '<note><rest/><duration>' + b * 2 + '</duration><voice>1</voice></note>' : '<note>' + pitch(m) + '<duration>' + b * 2 + '</duration><voice>1</voice><lyric number="1"><syllabic>single</syllabic><text>la' + (k++) + '</text></lyric></note>').join('') + '</measure>').join('');
  const pno = measures.map((bar, i) => '<measure number="' + (i + 1) + '">' + (i ? '' : '<attributes><divisions>2</divisions><staves>2</staves></attributes>') +
    '<note>' + pitch(48) + '<duration>8</duration><staff>2</staff></note><note><chord/>' + pitch(55) + '<duration>8</duration><staff>2</staff></note></measure>').join('');
  return '<?xml version="1.0" encoding="UTF-8"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>' + name + '</part-name></score-part>' + (piano ? '<score-part id="P2"><part-name>Piano</part-name></score-part>' : '') + '</part-list>' +
    '<part id="P1">' + voice + '</part>' + (piano ? '<part id="P2">' + pno + '</part>' : '') + '</score-partwise>';
}
// 8 measures of 4/4 at ♩=120: 16 s.
const MELODY = [[[60, 1], [62, 1], [64, 1], [65, 1]], [[67, 2], [67, 2]], [[69, 1], [69, 1], [69, 1], [69, 1]], [[67, 4]],
  [[65, 1], [65, 1], [65, 1], [65, 1]], [[64, 2], [64, 2]], [[62, 1], [62, 1], [62, 1], [62, 1]], [[60, 3], [null, 1]]];
const XML_A = scoreXml(MELODY), XML_B = scoreXml([[[64, 2], [62, 2]], [[60, 4]]], {tempo:0, piano:false, name:'Soprano'});
const XML_C = scoreXml([[[72, 1], [71, 1], [69, 2]], [[67, 4]]], {tempo:96});
const scoreRow = (song, id) => ({id, songId:song, title:'악보', fileName:'s.pdf', r2Key:'u/x/' + id + '/original.pdf', size:10, uploadedAt:1});
const day = n => '2026-11-' + String(n).padStart(2, '0');
const practice = (id, songId, date) => ({id, songId, date, minutes:20, categoryLabel:'곡 연습', created:Date.parse(date + 'T10:00:00Z')});
function songSeed() {
  return {categories:[], lessons:[], assignments:[], comparisonReports:[], performances:[], dailyGoals:[], practicePlans:[],
    songs:[
      {id:'s1', title:'Practice Song', scores:[scoreRow('s1', 'sc-a')]},
      {id:'s2', title:'Second Song', scores:[scoreRow('s2', 'sc-b')]},
      {id:'s3', title:'Quiet Song', scores:[scoreRow('s3', 'sc-c')]},
      {id:'s4', title:'Not Converted', scores:[scoreRow('s4', 'sc-d')]},
      {id:'s5', title:'No Score'}],
    practices:[practice('p1', 's1', day(19)), practice('p2', 's2', day(18)), practice('p3', 's2', day(17)), practice('p4', 's2', day(10)),
      practice('p5', 's4', day(19)), practice('p6', 's4', day(18)), practice('p7', 's4', day(16)), practice('p8', 's4', day(15)),
      practice('p9', 's3', '2026-10-01')]};
}
async function bootSongs(page, value = songSeed()) {
  page.__errors = [];
  page.on('pageerror', e => page.__errors.push(e.message));
  await page.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:stub}));
  await page.route('**/r2-config.js*', r => r.fulfill({contentType:'application/javascript', body:"window.VZIP_R2_ENDPOINT='';"}));
  await page.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await page.route('**/*.supabase.co/**', r => r.abort());
  for (const [id, xml] of [['sc-a', XML_A], ['sc-b', XML_B], ['sc-c', XML_C]]) await page.route('**/__omr/' + id + '.mxl', r => r.fulfill({contentType:'application/vnd.recordare.musicxml', body:xml}));
  await page.clock.install({time:new Date(NOW)}); await page.clock.resume();
  // The lock screen's buttons: keep the handlers the app sets so the test can press them.
  await page.addInitScript(() => { window.__ms = {}; const ms = navigator.mediaSession; if (!ms) return; const set = ms.setActionHandler.bind(ms); ms.setActionHandler = (a, fn) => { window.__ms[a] = fn; try { set(a, fn); } catch {} }; });
  await page.addInitScript(([k, s]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, s); sessionStorage.setItem('seeded', '1'); } }, [KEY, JSON.stringify(value)]);
  await page.goto('/#/home');
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await page.evaluate(() => {
    window.vzipCloudSignedIn = () => false;
    VzipR2.enabled = () => true;
    VzipR2.omr.status = async id => ['sc-a', 'sc-b', 'sc-c'].includes(id) ? {id:'job-' + id, scoreId:id, status:'done', resultKey:'u/x/' + id + '/omr.mxl', finished:5} : {id:'job-' + id, scoreId:id, status:'queued'};
    VzipR2.url = async key => '/__omr/' + key.split('/')[2] + '.mxl';
  });
}
const openSong = async (page, id) => { await page.evaluate(h => { location.hash = h; }, '#/song/' + id + '?tab=ar'); await expect(page.locator('[data-song-mr]')).toBeAttached(); };
const track = page => page.locator('[data-song-piano] [data-piano-track]');
const state = page => page.evaluate(() => VZ.pianoMelody.state());
const stored = page => page.evaluate(k => localStorage.getItem(k), KEY);
const mediaRows = page => page.evaluate(() => new Promise(resolve => { const r = indexedDB.open('vocalzip_media_v1'); r.onsuccess = () => { const db = r.result; if (!db.objectStoreNames.contains('recordings')) { db.close(); return resolve(-1); } const q = db.transaction('recordings').objectStore('recordings').count(); q.onsuccess = () => { db.close(); resolve(q.result); }; }; r.onerror = () => resolve(-2); }));
async function targets(locator, min = 44) {
  for (const el of await locator.all()) {
    if (!await el.isVisible()) continue;
    const b = await el.boundingBox();
    expect(b.height, await el.evaluate(e => e.outerHTML.slice(0, 90))).toBeGreaterThanOrEqual(min); expect(b.width).toBeGreaterThanOrEqual(44);
  }
}
async function noOverflow(page) {
  const r = await page.evaluate(() => ({wide:Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth,
    over:[...document.querySelectorAll('#view *')].filter(e => { const b = e.getBoundingClientRect(); return b.width && b.right > innerWidth + 1 && !e.closest('.song-tabs'); }).map(e => e.className || e.tagName).slice(0, 5)}));
  expect(r.wide).toBeLessThanOrEqual(1); expect(r.over).toEqual([]);
}

/* ---------- 설정 › 기준음 소리 ---------- */
test('설정: 기준음 소리 row — piano by default, written only on a tap, credit line under the version', async ({page}) => {
  await bootSongs(page);
  const before = await stored(page);
  await page.evaluate(() => { location.hash = '#/settings'; });
  const row = page.locator('[data-tone-sound]');
  await expect(row).toContainText('기준음 소리');
  await expect(row).toContainText('보이스 체크 · 지속음 · 스케일 · 사이렌 · 화음');
  await expect(row.getByRole('button', {name:'피아노'})).toHaveAttribute('aria-pressed', 'true');
  await expect(row.getByRole('button', {name:'맑은 소리'})).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[data-settings-group="piano"]')).toContainText('피아노가 들리는 곳');
  await expect(page.locator('[data-piano-credit]')).toContainText('Salamander Grand Piano · Alexander Holm · CC BY 3.0');
  // Opening 설정 wrote nothing.
  expect(await stored(page)).toBe(before);
  expect(JSON.parse(before).settings?.toneSound).toBeUndefined();
  await targets(row.locator('button'));
  await row.getByRole('button', {name:'맑은 소리'}).click();
  await expect(row.getByRole('button', {name:'맑은 소리'})).toHaveAttribute('aria-pressed', 'true');
  expect(JSON.parse(await stored(page)).settings.toneSound).toBe('pure');
  expect(await page.evaluate(() => VzipPiano.usePiano())).toBe(false);
  // Tapping the chosen one again writes nothing new.
  const once = await stored(page);
  await row.getByRole('button', {name:'맑은 소리'}).click();
  expect(await stored(page)).toBe(once);
  await row.getByRole('button', {name:'피아노'}).click();
  expect(JSON.parse(await stored(page)).settings.toneSound).toBe('piano');
  // Other settings stay as they were.
  const s = JSON.parse(await stored(page));
  expect(Object.keys(s.songs)).toHaveLength(5);
  for (const w of [320, 390]) { await page.setViewportSize({width:w, height:800}); await noOverflow(page); await targets(row.locator('button')); }
});

/* ---------- reference notes ---------- */
/** A fake Web Audio that records what is started: oscillators {kind:'osc', f, at} and buffer sources {kind:'src', rate, at}.
 * Every context follows the page clock; the mic hears silence. OfflineAudioContext stays real (the piano files decode). */
function installAudio() {
  window.__starts = []; window.__mic = {opened:0};
  const base = performance.now(), clock = () => (performance.now() - base) / 1000;
  const fakeMic = async () => { window.__mic.opened++; return {getTracks:() => [{stop() {}}]}; };
  Object.defineProperty(MediaDevices.prototype, 'getUserMedia', {value:fakeMic, configurable:true, writable:true});
  Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {value:fakeMic, configurable:true, writable:true});
  const param = () => ({value:0, setValueAtTime() {}, linearRampToValueAtTime() {}});
  const node = extra => ({connect(x) { return x; }, disconnect() {}, addEventListener() {}, stop() {}, ...extra});
  window.AudioContext = window.webkitAudioContext = class {
    sampleRate = 48000; destination = {}; state = 'running';
    get currentTime() { return clock(); }
    resume() { return Promise.resolve(); } close() { return Promise.resolve(); }
    createMediaStreamSource() { return node(); }
    createAnalyser() { return node({fftSize:4096, getFloatTimeDomainData(d) { d.fill(0); }}); }
    createGain() { return node({gain:param()}); }
    createOscillator() { const o = node({type:'sine', frequency:{value:0}, start(at) { window.__starts.push({kind:'osc', f:o.frequency.value, at:at ?? 0}); }}); return o; }
    createBufferSource() { const s = node({buffer:null, playbackRate:{value:1}, start(at) { window.__starts.push({kind:'src', rate:s.playbackRate.value, at:at ?? 0}); }}); return s; }
  };
  try { Object.defineProperty(navigator, 'wakeLock', {configurable:true, value:{request:async () => ({release:async () => {}, addEventListener() {}})}}); } catch {}
}
const ONLY = {
  high:{off:{'voice-liptrill5':true, 'voice-hum':true, 'voice-mum':true, 'voice-vibrato':true}, groupsOff:{loosen:true, breath:true, ear:true, rhythm:true, song:true, 'voice-check':true}},
  scale:{off:{'ear-follow':true}, groupsOff:{loosen:true, breath:true, voice:true, rhythm:true, song:true, 'voice-check':true}},
  siren:{off:{'loosen-neck':true, 'loosen-liptrill':true, 'loosen-hum':true}, groupsOff:{breath:true, voice:true, ear:true, rhythm:true, song:true, 'voice-check':true}},
  harmony:{off:{'ear-follow':true, 'ear-scale':true, 'ear-harmony':false}, groupsOff:{loosen:true, breath:true, voice:true, rhythm:true, song:true, 'voice-check':true}}
};
const MODE = {high:'hold', scale:'scale', siren:'siren', harmony:'harmony'};
const setSeed = (only, toneSound) => ({categories:[], songs:[], lessons:[], assignments:[], practices:[], performances:[], comparisonReports:[], dailyGoals:[], scoreAnnotations:[],
  practicePlans:[{id:'daily-set-prefs', kind:'daily-set-prefs', v:1, replace:{}, ...ONLY[only]}], settings:{voiceCheck:{voiceType:'alto', refNote:60, highNote:69, tones:true}, ...(toneSound ? {toneSound} : {})}});
async function bootSet(page, value) {
  page.__errors = [];
  page.on('pageerror', e => page.__errors.push(e.message));
  await page.clock.install({time:new Date(NOW)});
  await page.addInitScript(installAudio);
  await page.addInitScript(([key, v]) => { if (!sessionStorage.getItem('pset-seeded')) { localStorage.setItem(key, v); sessionStorage.setItem('pset-seeded', '1'); } }, [KEY, JSON.stringify(value)]);
  await page.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:stub}));
  await page.route('**/r2-config.js*', r => r.fulfill({contentType:'application/javascript', body:"window.VZIP_R2_ENDPOINT='';"}));
  await page.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await page.route('**/*.supabase.co/**', r => r.abort());
  await page.goto('/#/home');
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => !!window.VZ?.dailySet && !!window.VzipPiano)).toBe(true);
}
/** Spy on the piano: every note asked for, {midi, when, dur, level}. */
const spyPiano = page => page.evaluate(() => { window.__asked = []; const play = VzipPiano.play; VzipPiano.play = (ctx, midi, o) => { window.__asked.push({midi, when:o.when, dur:o.dur, level:o.level}); return play(ctx, midi, o); }; });
const midiOfHz = f => Math.round(69 + 12 * Math.log2(f / 440));
/** One set step, from the card to `seconds` into its doing: what was played, as [midi, time from the first note]. */
async function runStep(page, only, seconds) {
  const card = page.locator('.vz-student-home [data-home-practice] [data-row="practice-set"]');
  await expect(card).toBeVisible();
  await page.clock.pauseAt(new Date(Date.parse(NOW) + 60000));
  await card.locator('[data-set-go]').click();
  const run = page.locator('[data-pset-run]');
  await expect(run).toHaveAttribute('data-mode', MODE[only]);
  await run.locator('[data-run-primary]').click();
  if (await run.locator('[data-run-primary]').innerText() === '마이크 켜기') await run.locator('[data-run-primary]').click();
  await expect(run).toHaveAttribute('data-state', 'doing');
  for (let t = 0; t < seconds; t += .1) await page.clock.runFor(100);
  return page.evaluate(() => ({starts:window.__starts, asked:window.__asked || []}));
}
const rel = list => { const t0 = list.length ? list[0][1] : 0; return list.map(([m, t]) => [m, Math.round((t - t0) * 1000)]); };
for (const only of ['high', 'scale', 'siren', 'harmony']) {
  test('기준음 on the piano: ' + MODE[only] + ' asks the piano for the same notes at the same times as the sine; 맑은 소리 is the sine as before', async ({context}) => {
    test.setTimeout(90000);
    // 맑은 소리: oscillators only, as on main.
    const pure = await context.newPage();
    await bootSet(pure, setSeed(only, 'pure'));
    await spyPiano(pure);
    const a = await runStep(pure, only, 6);
    expect(a.asked).toEqual([]);
    expect(a.starts.every(s => s.kind === 'osc')).toBe(true);
    // A small cue (a G5/C6 beep of 0.12 s) is not a reference note; reference notes are everything else.
    const sine = a.starts.map(s => [midiOfHz(s.f), s.at]);
    expect(sine.length).toBeGreaterThan(0);
    await pure.close();
    // 피아노 (unset = piano): wait until the files are decoded, then the same step.
    const page = await context.newPage();
    await bootSet(page, setSeed(only));
    expect(await page.evaluate(() => VzipPiano.ready())).toBe(true);
    await spyPiano(page);
    const b = await runStep(page, only, 6);
    expect(b.asked.length).toBeGreaterThan(0);
    // Every piano note became a buffer source (the piano, not the sine fallback) at the asked time.
    const srcs = b.starts.filter(s => s.kind === 'src');
    expect(srcs.map(s => +s.at.toFixed(6))).toEqual(b.asked.map(x => +x.when.toFixed(6)));
    // Piano notes + the oscillators left (the cues) = the sine run, note for note and time for time.
    const piano = [...b.asked.map(x => [x.midi, x.when]), ...b.starts.filter(s => s.kind === 'osc').map(s => [midiOfHz(s.f), s.at])].sort((x, y) => x[1] - y[1] || x[0] - y[0]);
    expect(rel(piano)).toEqual(rel([...sine].sort((x, y) => x[1] - y[1] || x[0] - y[0])));
    // Only cues stayed on the sine: G5 / C6, at the small level.
    for (const s of b.starts.filter(x => x.kind === 'osc')) expect([79, 84]).toContain(midiOfHz(s.f));
    // Nothing about the sound was stored.
    expect(JSON.parse(await stored(page)).settings.toneSound).toBeUndefined();
    page.__errors = [...(page.__errors || []), ...(pure.__errors || [])];
    expect(page.__errors).toEqual([]);
    await page.close();
  });
}

test('보이스 체크: 미리 듣기 plays 기준음 · 음계 · 고음 on the piano at the sine\'s notes and times', async ({context}) => {
  test.setTimeout(60000);
  const run = async toneSound => {
    const page = await context.newPage();
    await bootSet(page, setSeed('high', toneSound));
    if (!toneSound) expect(await page.evaluate(() => VzipPiano.ready())).toBe(true);
    await spyPiano(page);
    await page.evaluate(() => { location.hash = '#/voice-check/run'; });
    await page.clock.runFor(500);
    await page.getByRole('button', {name:'알토', exact:true}).click();
    await page.getByRole('button', {name:'기준음·음계·고음 미리 듣기'}).click();
    await page.clock.runFor(300);
    const out = await page.evaluate(() => ({starts:window.__starts, asked:window.__asked}));
    expect(page.__errors).toEqual([]);
    await page.close();
    return out;
  };
  const pure = await run('pure'), piano = await run('');
  expect(pure.asked).toEqual([]);
  const sine = pure.starts.map(s => [midiOfHz(s.f), s.at]);
  const VC = require('../app/voice-check-model.js');
  expect(sine.length).toBe(2 + VC.PROTOCOL.parts.find(x => x.kind === 'scale').offsets.length); // 기준음, the scale, 고음
  expect(piano.asked.length).toBe(sine.length);
  expect(rel(piano.asked.map(x => [x.midi, x.when]))).toEqual(rel(sine));
  expect(piano.starts.filter(s => s.kind === 'src').length).toBe(piano.asked.length);
});

/* ---------- 피아노 멜로디 ---------- */
test('곡 › 레퍼런스: the 피아노 멜로디 row shows only with a converted score (a hint when not converted, nothing without a score)', async ({page}) => {
  await bootSongs(page);
  await openSong(page, 's5');
  await page.waitForTimeout(300);
  await expect(page.locator('[data-song-piano]')).toBeEmpty();
  await openSong(page, 's4');
  await expect(page.locator('[data-song-piano] [data-piano-hint]')).toContainText('음표로 변환');
  await expect(track(page)).toHaveCount(0);
  await openSong(page, 's1');
  await expect(track(page)).toBeVisible();
  await expect(track(page)).toContainText('피아노 멜로디');
  await expect(track(page)).toContainText('악보 노래 파트에서 만들어요');
  // Right under the MRs, before the AR links.
  expect(await page.locator('[data-body] > div').evaluateAll(els => els.map(e => Object.keys(e.dataset)[0]))).toEqual(['songMr', 'songPiano', 'songArLinks', 'songArFile']);
  // Not signed in to the cloud: one line, no track.
  await page.evaluate(() => { VzipR2.enabled = () => false; });
  await openSong(page, 's2');
  await expect(page.locator('[data-song-piano] [data-piano-hint]')).toContainText('로그인하면');
});

test('피아노 멜로디: render → play; 키 and 속도 make it again; 반복 loops measures; 마디로 이동; 반주; nothing written', async ({page}) => {
  test.setTimeout(90000);
  await bootSongs(page);
  const before = await stored(page), rows = await mediaRows(page);
  await openSong(page, 's1');
  await expect(track(page)).toBeVisible();
  await track(page).getByRole('button', {name:'피아노 멜로디 재생'}).click();
  await expect.poll(async () => (await state(page)).playing, {timeout:20000}).toBe(true);
  let s = await state(page);
  expect(s.songId).toBe('s1');
  expect(s.duration).toBeGreaterThan(16); expect(s.duration).toBeLessThan(18.5); // 8 measures at ♩=120 + the last release
  await expect(track(page).locator('[data-piano-sub]')).toContainText('악보 "Voice" 파트에서 만듦 · 0:1');
  expect(await page.evaluate(() => VZ.pianoMelody.audio().src)).toMatch(/^blob:/);
  await expect(track(page).getByRole('button', {name:'피아노 멜로디 일시 정지'})).toBeVisible();
  await expect(track(page).locator('[data-piano-key-value]')).toHaveText('원키 (원키 C)');
  // 키 +2 → made again, still playing.
  await track(page).locator('[data-piano-key]').click();
  await page.getByRole('button', {name:'반음 올리기'}).click();
  await page.getByRole('button', {name:'반음 올리기'}).click();
  await page.getByRole('button', {name:'적용'}).click();
  await expect.poll(async () => (await state(page)).transpose).toBe(2);
  await expect.poll(async () => (await state(page)).playing).toBe(true);
  await expect(track(page).locator('[data-piano-key-value]')).toHaveText('+2 (원키 C)');
  // 속도 0.75× → longer by 1/0.75.
  await track(page).locator('[data-piano-speed]').click();
  await page.getByRole('button', {name:'0.75×'}).click();
  await expect.poll(async () => (await state(page)).speed).toBe(.75);
  s = await state(page);
  expect(s.duration).toBeGreaterThan(16 / .75); expect(s.duration).toBeLessThan(16 / .75 + 2.5);
  await expect(track(page).locator('[data-piano-speed-value]')).toHaveText('0.75×');
  // 마디로 이동 → measure 6 starts at beat 20: 10 s at ♩=120, 13.33 s at 0.75×.
  await track(page).locator('[data-piano-jump]').click();
  await page.locator('select[name="m"]').selectOption('6');
  await page.getByRole('button', {name:'이동', exact:true}).click();
  await expect.poll(async () => (await state(page)).time).toBeGreaterThan(13.3);
  await expect(track(page).locator('[data-piano-now]')).toContainText('6마디');
  // 반복 2–3마디: from 2.67 s to 8 s at 0.75×; past the end it goes back to the start of measure 2.
  await track(page).locator('[data-piano-loop]').click();
  await page.locator('select[name="from"]').selectOption('2');
  await page.locator('select[name="to"]').selectOption('3');
  await page.getByRole('button', {name:'이 마디 반복'}).click();
  await expect(track(page).locator('[data-piano-loop-label]')).toHaveText('반복 2–3마디');
  await expect(track(page).locator('[data-piano-band]')).toBeVisible();
  await expect.poll(async () => (await state(page)).time).toBeLessThan(8);
  await page.evaluate(() => { VZ.pianoMelody.audio().currentTime = 7.8; });
  await page.waitForTimeout(900);
  s = await state(page);
  expect(s.time).toBeGreaterThanOrEqual(2.6); expect(s.time).toBeLessThan(7.8);
  // 멜로디 + 피아노 반주 (the score has a piano part).
  await track(page).getByRole('button', {name:'멜로디 + 피아노 반주'}).click();
  await expect.poll(async () => (await state(page)).accomp).toBe(true);
  await expect(track(page).getByRole('button', {name:'멜로디 + 피아노 반주'})).toHaveAttribute('aria-pressed', 'true');
  // Plays like other audio: lock-screen title.
  expect(await page.evaluate(() => navigator.mediaSession?.metadata?.title)).toBe('Practice Song · 피아노 멜로디');
  // Pause.
  await track(page).getByRole('button', {name:'피아노 멜로디 일시 정지'}).click();
  await expect.poll(async () => (await state(page)).playing).toBe(false);
  // Listening wrote nothing: not the records, not the recordings.
  expect(await stored(page)).toBe(before);
  expect(await mediaRows(page)).toBe(rows);
  for (const w of [320, 390]) {
    await page.setViewportSize({width:w, height:800});
    await noOverflow(page);
    await targets(track(page).locator('button, input[type=range]').filter({visible:true}), 28);
    await targets(track(page).locator('button'));
  }
});

test('피아노 멜로디: a score without tempo plays at ♩=100 and says so; without a piano part there is no 반주 choice', async ({page}) => {
  await bootSongs(page);
  await openSong(page, 's2');
  await track(page).getByRole('button', {name:'피아노 멜로디 재생'}).click();
  await expect.poll(async () => (await state(page)).playing, {timeout:20000}).toBe(true);
  // 2 measures of 4/4 at ♩=100 = 4.8 s.
  const s = await state(page);
  expect(s.duration).toBeGreaterThan(4.8); expect(s.duration).toBeLessThan(6.5);
  await expect(track(page).locator('[data-piano-tempo-note]')).toHaveText('악보에 빠르기가 없어 ♩=100으로 쳐요.');
  await expect(track(page).locator('[data-piano-mix]')).toContainText('악보에 피아노 파트가 있을 때만 반주도 같이 쳐요');
  await expect(track(page).getByRole('button', {name:'멜로디 + 피아노 반주'})).toHaveCount(0);
  await expect(track(page).locator('[data-piano-sub]')).toContainText('"Soprano"');
});

test('이어 듣기: the most-sung songs of 14 days with converted scores, this song first; 다음 곡 and ⏭ move on; leaving pauses', async ({page}) => {
  test.setTimeout(90000);
  await bootSongs(page);
  const before = await stored(page);
  await openSong(page, 's1');
  await track(page).getByRole('button', {name:'피아노 멜로디 이어 듣기'}).click();
  await expect.poll(async () => (await state(page)).playing, {timeout:20000}).toBe(true);
  let s = await state(page);
  // s1 (on screen) first; s2 sung most; s4 has no converted score; s3 not sung in 14 days.
  expect(s.queue).toEqual(['s1', 's2']); expect(s.qi).toBe(0);
  const card = track(page).locator('[data-piano-queue-card]');
  await expect(card).toContainText('이어 듣기');
  await expect(card.getByRole('button', {name:'Practice Song'})).toHaveAttribute('aria-pressed', 'true');
  await targets(card.locator('button'));
  // ⏭ on the lock screen (Media Session nexttrack).
  await page.evaluate(() => window.__ms.nexttrack());
  await expect.poll(async () => (await state(page)).songId, {timeout:20000}).toBe('s2');
  await expect.poll(async () => (await state(page)).playing).toBe(true);
  expect(await page.evaluate(() => navigator.mediaSession?.metadata?.title)).toBe('Second Song · 피아노 멜로디');
  s = await state(page); expect(s.qi).toBe(1);
  await expect(card.getByRole('button', {name:'다음 곡'})).toBeDisabled();
  expect(await page.evaluate(() => window.__ms.nexttrack)).toBeNull(); // the last one: ⏭ greyed out
  // ⏮ goes back; 다음 곡 on the card moves on again.
  await page.evaluate(() => window.__ms.previoustrack());
  await expect.poll(async () => (await state(page)).songId, {timeout:20000}).toBe('s1');
  await card.getByRole('button', {name:'다음 곡'}).click();
  await expect.poll(async () => (await state(page)).songId, {timeout:20000}).toBe('s2');
  // Leaving the song pages pauses it.
  await page.evaluate(() => { location.hash = '#/home'; });
  await expect.poll(async () => (await state(page)).playing).toBe(false);
  expect(await stored(page)).toBe(before);
});
