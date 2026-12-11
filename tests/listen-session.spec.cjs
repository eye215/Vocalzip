// 듣고 고르기 (app/listen-session.js): one audio element plays the session and moves on by itself; A·B of a song's
// 예전 vs 요즘, blind; a choice is a 들어 본 평가 row; a pair that went by unanswered waits; 그냥 이어 듣기; the lock
// screen's title; the small bar on other screens. Fake recordings (short silent WAVs) and no live account or cloud.
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test, {approvedHome:true});
const KEY = 'vocal-zip_mvp_v1';
const stub = `window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:'ui-test-user',email:'test@example.invalid'}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{access_token:'t'}}})},
 storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:'/x.wav'},error:null}),upload:async()=>({error:null}),remove:async()=>({error:null})})},
 from:()=>{const c={};for(const m of ['select','eq','is','order','range','upsert','update','delete','maybeSingle','in','limit'])c[m]=()=>c;c.then=r=>r({data:[],error:null});return c}})};`;
const seed = {categories:[], songs:[{id:'river', title:'The River'}, {id:'home', title:'Home'}, {id:'one', title:'혼자'}], lessons:[], assignments:[], practices:[], performances:[], comparisonReports:[], dailyGoals:[], practicePlans:[]};
const TAKES = [['r1', 'river', '2026-08-01'], ['r2', 'river', '2026-09-10'], ['r3', 'river', '2026-11-20'], ['h1', 'home', '2026-10-01'], ['h2', 'home', '2026-11-19'], ['o1', 'one', '2026-11-02']];
async function boot(page, {nativeAudio = false} = {}) {
  page.__errors = []; page.on('pageerror', e => page.__errors.push(e.message));
  await page.addInitScript(([key, value]) => { if (!sessionStorage.getItem('ls-seeded')) { localStorage.setItem(key, value); sessionStorage.setItem('ls-seeded', '1'); } }, [KEY, JSON.stringify(seed)]);
  await page.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:stub}));
  await page.route('**/*.supabase.co/**', r => r.abort());
  await page.route('**/r2-config.js*', r => r.fulfill({contentType:'application/javascript', body:"window.VZIP_R2_ENDPOINT='';"}));
  await page.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await page.goto('/#/home');
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await page.evaluate(async ({takes, nativeAudio}) => {
    window.vzipCloudSignedIn = () => false;
    const sr = 8000, n = sr * (nativeAudio ? 60 : 2), buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf), w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
    for (const [id, songId, date] of takes) await window.vzipStorePracticeMedia({id, name:VZ.songTitle(songId) + ' ' + date, created:Date.parse(date + 'T12:00:00'), recordedDate:date, type:'audio/wav', source:'practice', recordingCategory:'song', songId, blob:new Blob([buf], {type:'audio/wav'}), durationSeconds:n / sr});
    VZ.media.invalidate();
    if (!nativeAudio) {
      // These interaction tests dispatch ended/timeupdate themselves. Stubbing play alone still lets WebKit
      // preload/decode every src and emit native media errors between our controlled steps. Keep the
      // transport in memory as well; real decoding and play/pause are checked separately below.
      const player = VZ.listenSession.audio;
      let src = '';
      const get = player.getAttribute.bind(player), remove = player.removeAttribute.bind(player);
      Object.defineProperty(player, 'src', {configurable:true, get:() => src, set:value => {src = String(value);}});
      player.getAttribute = name => name === 'src' ? (src || null) : get(name);
      player.removeAttribute = name => { if (name === 'src') src = ''; else remove(name); };
      player.load = () => {};
      player.play = () => Promise.resolve();
    }
  }, {takes:TAKES, nativeAudio});
}
test.afterEach(async ({page}) => expect(page.__errors || []).toEqual([]));
const now = page => page.locator('[data-ls-now]');
const verdicts = page => page.evaluate(() => (VZ.db.comparisonReports || []).filter(x => x.kind === 'listen-verdict').map(x => ({songId:x.songId, firstId:x.firstId, secondId:x.secondId, overall:x.overall, blind:x.blind, judge:x.judge, firstRange:x.firstRange})));
/** What is in the audio element now: the take id (its object URL's take is found through the session). */
const playing = page => page.evaluate(() => { const s = VZ.listenSession.state(), x = s && (s.extra || s.steps[s.index]); return x ? [x.side || '', x.take.id] : null; });
const end = page => page.evaluate(() => VZ.listenSession.audio.dispatchEvent(new Event('ended')));

test('듣고 고르기: A then B then the next song by itself; a choice is a blind 들어 본 평가; unanswered pairs wait', async ({page}) => {
  await boot(page);
  await page.evaluate(() => { location.hash = '#/vocal-analysis'; });
  await page.locator('[data-listen-entry]').click();
  await expect(page).toHaveURL(/#\/listen$/);
  // River: r3 against r1 and r2 (both two weeks back or more); Home: h2 against h1; 혼자 (one take) makes none.
  await expect(page.locator('[data-ls-count]')).toHaveText('비교 3개');
  if (process.env.LS_SHOTS) await page.screenshot({path:process.env.LS_SHOTS + '/1-setup.png'});
  await page.locator('[data-ls-start]').click();
  await expect(now(page).locator('[data-ls-side]')).toHaveText('A');
  await expect(now(page)).toContainText('비교 1 / 3');
  await expect(now(page)).toContainText('The River');
  await expect.poll(() => page.evaluate(() => /^blob:/.test(VZ.listenSession.audio.src))).toBe(true);
  const [, a1] = await playing(page);
  expect(['r1', 'r3']).toContain(a1);
  // The lock screen's line (where the browser has Media Session).
  expect(await page.evaluate(() => window.MediaMetadata && navigator.mediaSession ? navigator.mediaSession.metadata?.title : 'A · The River')).toBe('A · The River');
  // The take ends: B comes on by itself.
  await end(page);
  await expect(now(page).locator('[data-ls-side]')).toHaveText('B');
  const [, b1] = await playing(page);
  expect(new Set([a1, b1])).toEqual(new Set(['r1', 'r3']));
  // A가 나아: saved blind; for a moment the choice is shown (which take was which, what it means), then on to the
  // next pair by itself (Home comes next: songs take turns).
  // The three answers in 해요체, the same words the saved result shows (2026-12-11: they were "A가 나아 / 비슷해 / B가 나아").
  await expect(now(page).locator('[data-ls-pick]')).toHaveText(['A가 나아요', '비슷해요', 'B가 나아요']);
  await now(page).locator('[data-ls-pick="A"]').click();
  const result = now(page).locator('[data-ls-result]');
  await expect(result).toContainText('A가 나아요');
  await expect(result.locator('[data-picked]')).toContainText(a1 === 'r1' ? '예전 · 8월 1일' : '요즘 · 11월 20일');
  await expect(result).toContainText(a1 === 'r1' ? '예전 녹음이 더 낫다고 남겼어요' : '요즘 녹음이 더 낫다고 남겼어요');
  await expect(now(page)).toContainText('비교 1 / 3 · 고른 것 1');
  if (process.env.LS_SHOTS) { await page.waitForTimeout(900); await page.screenshot({path:process.env.LS_SHOTS + '/result.png'}); }
  await expect(now(page)).toContainText('비교 2 / 3', {timeout:6000});
  await expect(now(page)).toContainText('Home');
  const v = await verdicts(page);
  expect(v).toEqual([{songId:'river', firstId:'r1', secondId:'r3', overall:a1 === 'r1' ? 'first' : 'second', blind:true, judge:'me', firstRange:null}]);
  // Home goes by without a choice: it waits in 답 안 한 비교.
  await end(page); await end(page);
  await expect(now(page)).toContainText('비교 3 / 3');
  await expect(page.locator('[data-ls-missed]')).toContainText('답 안 한 비교 1');
  await expect(page.locator('[data-ls-missed]')).toContainText('Home');
  if (process.env.LS_SHOTS) await page.screenshot({path:process.env.LS_SHOTS + '/2-play.png', fullPage:true});
  // Hear its B again: the session waits; then choose 비슷해 from the list.
  await page.locator('[data-ls-row] [data-ls-hear="B"]').click();
  await expect(now(page)).toContainText('다시 듣기');
  await page.locator('[data-ls-row] [data-ls-pick="same"]').click();
  await expect(page.locator('[data-ls-missed]')).toHaveCount(0);
  expect((await verdicts(page)).find(x => x.songId === 'home')).toEqual(expect.objectContaining({firstId:'h1', secondId:'h2', overall:'same'}));
  await page.locator('[data-ls-resume]').click();
  await expect(now(page)).toContainText('비교 3 / 3');
  // Another screen: the small bar plays on; back to the session from it.
  await page.evaluate(() => { location.hash = '#/home'; });
  await expect(page.locator('[data-listen-bar]')).toBeVisible();
  await expect(page.locator('[data-listen-bar]')).toContainText('The River');
  if (process.env.LS_SHOTS) await page.screenshot({path:process.env.LS_SHOTS + '/3-bar.png'});
  await page.locator('[data-listen-bar] a').click();
  await expect(page).toHaveURL(/#\/listen$/);
  await expect(page.locator('[data-listen-bar]')).toHaveCount(0);
  // The last pair ends: done. A pair already judged is not offered again.
  await end(page); await end(page);
  await expect(page.locator('[data-ls-done]')).toContainText('다 들었어요');
  // 이번에 고른 것: per song, which side was chosen (요즘 · 비슷 · 예전), each a way to that song's page.
  const sum = page.locator('[data-ls-summary]');
  await expect(sum.locator('[data-ls-sum-song="river"]')).toContainText(a1 === 'r1' ? '예전 쪽 1' : '요즘 쪽 1');
  await expect(sum.locator('[data-ls-sum-song="home"]')).toContainText('비슷 1');
  await expect(sum.locator('[data-ls-sum-song="river"] a')).toHaveAttribute('href', '#/growth-song/river');
  await page.locator('[data-ls-stop]').click();
  await expect(page.locator('[data-ls-count]')).toHaveText(/비교 [12]개/);
  await expect.poll(() => page.evaluate(() => VZ.listenSession.audio.paused)).toBe(true);
});

test('되돌리기 takes the choice back (the pair can be chosen anew); 바로 다음 goes on at once', async ({page}) => {
  await boot(page);
  await page.evaluate(() => { location.hash = '#/listen'; });
  await page.locator('[data-ls-start]').click();
  await now(page).locator('[data-ls-pick="B"]').click();
  await expect(now(page).locator('[data-ls-result]')).toContainText('B가 나아요');
  expect(await verdicts(page)).toHaveLength(1);
  await now(page).locator('[data-ls-undo]').click();
  await expect(now(page).locator('[data-ls-result]')).toHaveCount(0);
  await expect(now(page).locator('[data-ls-choice]')).toBeVisible();
  expect(await verdicts(page)).toEqual([]);
  await page.waitForTimeout(3000);
  await expect(now(page)).toContainText('비교 1 / 3');                       // taken back: it did not move on
  await now(page).locator('[data-ls-pick="same"]').click();
  await expect(now(page).locator('[data-ls-result]')).toContainText('비슷해요');
  await expect(now(page).locator('[data-ls-result]')).toContainText('비슷하다고 남겼어요');
  await now(page).locator('[data-ls-skip]').click();
  await expect(now(page)).toContainText('비교 2 / 3');
  expect((await verdicts(page)).map(v => v.overall)).toEqual(['same']);
});

test('곡이 틀렸어요: the take gets its song through 곡 지정, and its pairs leave the session', async ({page}) => {
  await boot(page);
  await page.evaluate(() => { location.hash = '#/listen?song=river'; });
  await expect(page.locator('[data-ls-count]')).toHaveText('비교 2개');
  await page.locator('[data-ls-start]').click();
  // The same 곡 지정 as everywhere (pick, then save on the recording); here a stand-in records what is saved.
  await page.evaluate(() => { window.__saved = []; VZ.pickRecordingSong = async () => 'home'; VZ.saveRecordingSong = async (m, v) => { window.__saved.push([m.id, v]); }; });
  const [side, take] = await playing(page);
  await now(page).locator('[data-ls-fix-song]').click();
  await expect(page.locator('.toast').last()).toContainText('이 비교는 건너뛸게요');
  expect(await page.evaluate(() => window.__saved)).toEqual([[take, 'home']]);
  // r3 (the latest) was in both pairs: if it was the one moved, nothing of River is left; else the other pair plays.
  if (take === 'r3') await expect(page.locator('[data-ls-done]')).toBeVisible();
  else { const next = await playing(page); expect(next[1]).not.toBe(take); await expect(now(page)).toContainText('The River'); }
  expect(side).toMatch(/^[AB]$/);
});

test('그냥 이어 듣기 · 앞 1분: every take newest first, on by itself; a choice of length is kept with a verdict', async ({page}) => {
  await boot(page);
  await page.evaluate(() => { location.hash = '#/listen'; });
  await page.locator('[data-ls-mode="play"]').click();
  await expect(page.locator('[data-ls-count]')).toHaveText('녹음 6개');
  await page.locator('[data-ls-song]').selectOption('river');
  await expect(page.locator('[data-ls-count]')).toHaveText('녹음 3개');
  await page.locator('[data-ls-start]').click();
  expect(await playing(page)).toEqual(['', 'r3']);
  await end(page); expect(await playing(page)).toEqual(['', 'r2']);
  // Every engine must use the same real controls, including WebKit.
  const tap = name => page.locator('[data-ls-' + name + ']').click();
  await tap('prev'); expect(await playing(page)).toEqual(['', 'r3']);
  await tap('next'); await tap('next');
  expect(await playing(page)).toEqual(['', 'r1']);
  expect(await page.evaluate(() => window.MediaMetadata && navigator.mediaSession ? navigator.mediaSession.metadata?.title : 'The River')).toBe('The River');
  await end(page);
  await expect(page.locator('[data-ls-done]')).toContainText('녹음 3개');
});

test('native playback: previous, next and play/pause use real buttons without synthetic ended events', async ({page}) => {
  await boot(page, {nativeAudio:true});
  await page.evaluate(() => { location.hash = '#/listen'; });
  await page.locator('[data-ls-mode="play"]').click();
  await page.locator('[data-ls-song]').selectOption('river');
  await page.locator('[data-ls-start]').click();
  const ready = async id => {
    await expect.poll(() => playing(page)).toEqual(['', id]);
    await expect.poll(() => page.evaluate(() => {
      const a = VZ.listenSession.audio;
      return a.readyState >= 2 && !a.paused && !a.error;
    })).toBe(true);
  };
  await ready('r3');
  await page.locator('[data-ls-next]').click(); await ready('r2');
  // Previous restarts the current take after 3 seconds. Pause and seek first so runner load cannot change
  // this check from 'previous take' to 'restart this take' while Playwright waits for the button.
  await page.locator('[data-ls-toggle]').click();
  await expect.poll(() => page.evaluate(() => VZ.listenSession.audio.paused)).toBe(true);
  await page.evaluate(() => { VZ.listenSession.audio.currentTime = 0; });
  await page.locator('[data-ls-prev]').click(); await ready('r3');
  await page.locator('[data-ls-next]').click(); await ready('r2');
  await page.locator('[data-ls-next]').click(); await ready('r1');
  await page.locator('[data-ls-toggle]').click();
  await expect.poll(() => page.evaluate(() => VZ.listenSession.audio.paused)).toBe(true);
  await page.locator('[data-ls-toggle]').click(); await ready('r1');
  expect(await page.evaluate(() => VZ.listenSession.state().failed)).toBe(0);
});

test('#/listen?song=<id> opens with that song chosen', async ({page}) => {
  await boot(page);
  await page.evaluate(() => { location.hash = '#/listen?song=home'; });
  await expect(page.locator('[data-ls-song]')).toHaveValue('home');
  await expect(page.locator('[data-ls-count]')).toHaveText('비교 1개');
});

test('320px: the setup and the player fit, every control at least 44px', async ({page}) => {
  await page.setViewportSize({width:320, height:640});
  await boot(page);
  await page.evaluate(() => { location.hash = '#/listen'; });
  await page.locator('[data-ls-start]').click();
  await expect(now(page)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  for (const b of await page.locator('[data-listen] button').all()) if (await b.isVisible()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
});

// 성장 하위 화면 합치기 3번 (2026-11-29): 듣고 고르기 is ONE screen — the start (pill tabs without a track, the purple
// gradient 시작), then 들어 본 평가 (every verdict kept) with 귀와 숫자 under them; #/growth-ear leads here.
test('one screen: pill tabs, gradient 시작, 들어 본 평가 (empty card, then the choice made here) with 귀와 숫자; #/growth-ear leads here', async ({page}) => {
  await boot(page);
  await page.evaluate(() => { location.hash = '#/listen'; });
  await expect(page.locator('[data-ls-count]')).toHaveText('비교 3개');
  // Pill tabs without a track: only the chosen one has a background.
  expect(await page.locator('.ls-tabs').first().evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  expect(await page.locator('[data-ls-mode="play"]').evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  expect(await page.locator('[data-ls-mode="pick"]').evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(239, 232, 252)');
  expect(await page.locator('[data-ls-start]').evaluate(el => getComputedStyle(el).backgroundImage)).toContain('linear-gradient');
  // No verdict yet: one empty-state card with its action, and no 귀와 숫자.
  const empty = page.locator('[data-ls-verdicts-empty]');
  await expect(empty.locator('strong')).toHaveText('아직 남긴 평가가 없어요');
  await expect(empty.locator('[data-lab-ear-songs]')).toHaveAttribute('href', '#/vocal-analysis');
  await expect(page.locator('[data-growth-ear]')).toHaveCount(0);
  // A choice made here is listed under 들어 본 평가 at once.
  await page.locator('[data-ls-start]').click();
  await expect(now(page).locator('[data-ls-side]')).toHaveText('A');
  await page.locator('[data-ls-pick="B"]').click();
  await expect(page.locator('[data-ls-verdicts] [data-gc-verdict]')).toHaveCount(1);
  await expect(page.locator('[data-ls-verdict-n]')).toHaveText('1개');
  await expect(page.locator('[data-ls-verdicts] [data-growth-ear] [data-gc-ear-summary]')).toBeVisible();
  // The old 귀와 숫자 address: here, its table open (the session goes on).
  await page.evaluate(() => { location.hash = '#/growth-ear'; });
  await expect(page).toHaveURL(/#\/listen\?ear=1$/);
  await expect(page.locator('#top h1')).toHaveText('듣고 고르기');
  await expect(page.locator('[data-growth-ear] [data-gc-ear]')).toHaveAttribute('open', '');
  await expect(now(page)).toBeVisible();
  // The session (one audio element, the lock screen's controls) was not touched by the move.
  expect(await page.evaluate(() => !!VZ.listenSession.state() && document.querySelectorAll('audio[data-listen-audio]').length)).toBe(1);
});

for (const width of [320, 390, 430]) test('듣고 고르기 at ' + width + 'px: nothing wider than the screen, with and without verdicts', async ({page}) => {
  await page.setViewportSize({width, height:800});
  await boot(page);
  await page.evaluate(() => { location.hash = '#/listen'; });
  await expect(page.locator('[data-ls-verdicts-empty]')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await page.locator('[data-ls-start]').click();
  await page.locator('[data-ls-pick="same"]').click();
  await expect(page.locator('[data-ls-verdicts] [data-gc-verdict]')).toHaveCount(1);
  await page.locator('[data-growth-ear] [data-gc-ear] > summary').click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  for (const b of await page.locator('[data-listen] button').all()) if (await b.isVisible()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(43.5);   // 44px target; sub-pixel rounding allowed
});
