// 곡 맞춤 오늘의 연습: the switch at the top of 오늘의 연습 (기초 / 레슨 곡 / 공연 곡 / 고른 곡), the set made from a song's
// converted score (사이렌 · 지속음 · 스케일 · 호흡 · 리듬 with a green 왜 line), 곡 리듬 with the piano melody or the “타”,
// the run row's basis, two bases a day, the fallback for a song without a score, VzipMyScore when it is there, nothing
// written on open, and the width at 320 / 390 px. Invented data and invented tiny scores only; no account or network.
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test, {approvedHome:true});
const {KEY, stub} = require('./helpers/r2-fixture.cjs');
const MAIN = require('./helpers/daily-set-model-main.cjs');
const NOW = '2026-12-06T03:00:00.000Z', TODAY = '2026-12-06';
test.afterEach(async ({page}) => expect(page.__errors || []).toEqual([]));

/* ---------- invented scores ---------- */
const STEPS = ['C', 'C', 'D', 'D', 'E', 'F', 'F', 'G', 'G', 'A', 'A', 'B'], ALTER = [0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0];
const pitch = m => '<pitch><step>' + STEPS[m % 12] + '</step>' + (ALTER[m % 12] ? '<alter>1</alter>' : '') + '<octave>' + (Math.floor(m / 12) - 1) + '</octave></pitch>';
/** A voice part: measures of [midi|null, beats, lyric?, syllabic?] (divisions 4), its key and tempo; one 3/4 measure when asked. */
function scoreXml(measures, {fifths = 1, mode = 'major', tempo = 60, waltz = -1} = {}) {
  const body = measures.map((bar, i) => '<measure number="' + (i + 1) + '">' +
    (i === 0 ? '<attributes><divisions>4</divisions><key><fifths>' + fifths + '</fifths><mode>' + mode + '</mode></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes><direction><sound tempo="' + tempo + '"/></direction>' : '') +
    (i === waltz ? '<attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes>' : i === waltz + 1 && waltz >= 0 ? '<attributes><time><beats>4</beats><beat-type>4</beat-type></time></attributes>' : '') +
    bar.map(([m, b, ly, syl]) => m == null ? '<note><rest/><duration>' + b * 4 + '</duration><voice>1</voice></note>' :
      '<note>' + pitch(m) + '<duration>' + Math.round(b * 4) + '</duration><voice>1</voice>' + (ly ? '<lyric number="1"><syllabic>' + (syl || 'single') + '</syllabic><text>' + ly + '</text></lyric>' : '') + '</note>').join('') + '</measure>').join('');
  return '<?xml version="1.0" encoding="UTF-8"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list><part id="P1">' + body + '</part></score-partwise>';
}
// G major, ♩=60 (the same song as tests/song-fit-model.test.cjs): range D4–E5, long notes B4 ‘de-fy-ing’ (2), D5 (3),
// B4 (5); the longest phrase 3–5 (11 s); rhythm 1 → level 1, 2 → 2, 3 and 5 → 3, 4 is 3/4.
const SONG_A = scoreXml([
  [[67, 1, 'la'], [69, 1], [71, 1], [72, 1]],
  [[67, .5, 'de', 'begin'], [69, .5, 'fy', 'middle'], [71, 2, 'ing', 'end'], [null, 1]],
  [[62, .25], [67, .25], [69, .5], [71, 1], [74, 2]],
  [[76, 1], [67, 1], [67, 1]],
  [[72, .5, 'sky'], [74, 1], [72, .5], [71, 2]]
], {waltz:3});
// E♭ minor-ish second song (fifths −6 minor = E♭m), ♩=90, all quarters and halves.
const SONG_B = scoreXml([[[63, 1, 'oh'], [66, 1], [70, 1], [68, 1]], [[66, 2, 'stay'], [63, 2]], [[61, 1], [63, 1], [66, 1], [70, 1]], [[75, 4, 'yeah']]], {fifths:-6, mode:'minor', tempo:90});
const scoreRow = (song, id) => ({id, songId:song, title:'악보', fileName:'s.pdf', r2Key:'u/x/' + id + '/original.pdf', size:10, uploadedAt:1});
const VOICE = {voiceType:'alto', refNote:60, highNote:69, tones:true};
function seed(extra = {}) {
  return {categories:[], assignments:[], comparisonReports:[], dailyGoals:[], practices:[], practicePlans:[], scoreAnnotations:[],
    settings:{voiceCheck:VOICE},
    songs:[
      {id:'s1', title:'Gravity Song', scores:[scoreRow('s1', 'sc-a')]},
      {id:'s2', title:'Lesson Song', scores:[scoreRow('s2', 'sc-b')]},
      {id:'s3', title:'No Score Song'},
      {id:'s4', title:'Range Song', vocalRange:{lowMidi:57, highMidi:69, source:'manual', low:'A3', high:'A4'}}],
    lessons:[{id:'l1', date:'2026-11-28', songIds:['s2', 's1'], updatedAt:1}, {id:'l2', date:'2026-12-20', songIds:['s4']}],
    performances:[{id:'pf1', title:'연말 공연', kind:'performance', status:'preparing', start:'2026-12-20', songLinks:[{songId:'s1'}, {songId:'s4'}]}],
    ...extra};
}
async function boot(page, value = seed(), {myScore = null} = {}) {
  page.__errors = [];
  page.on('pageerror', e => page.__errors.push(e.message));
  await page.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:stub}));
  await page.route('**/r2-config.js*', r => r.fulfill({contentType:'application/javascript', body:"window.VZIP_R2_ENDPOINT='';"}));
  await page.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await page.route('**/*.supabase.co/**', r => r.abort());
  for (const [id, xml] of [['sc-a', SONG_A], ['sc-b', SONG_B]]) await page.route('**/__omr/' + id + '.mxl', r => r.fulfill({contentType:'application/vnd.recordare.musicxml', body:xml}));
  await page.clock.install({time:new Date(NOW)});
  await page.addInitScript(() => {
    // A fake sound context: oscillator starts are counted (window.__tones: their frequencies) — the “타” is 392 Hz.
    window.__tones = [];
    window.AudioContext = window.webkitAudioContext = class {
      sampleRate = 48000; currentTime = 0; destination = {}; state = 'running';
      resume() { return Promise.resolve(); } close() { return Promise.resolve(); }
      createGain() { return {gain:{value:1, setValueAtTime() {}, linearRampToValueAtTime() {}}, connect(x) { return x; }, disconnect() {}}; }
      createOscillator() { const o = {type:'', frequency:{value:0}, connect(g) { return g; }, start() { window.__tones.push(Math.round(o.frequency.value)); }, stop() {}, disconnect() {}}; return o; }
    };
  });
  if (myScore) await page.addInitScript(myScore);
  await page.addInitScript(([k, s]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, s); sessionStorage.setItem('seeded', '1'); } }, [KEY, JSON.stringify(value)]);
  await page.goto('/#/home');
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await page.evaluate(() => {
    window.vzipCloudSignedIn = () => false;
    VzipR2.enabled = () => true;
    window.__omrCalls = 0;
    VzipR2.omr.status = async id => { window.__omrCalls++; return ['sc-a', 'sc-b'].includes(id) ? {id:'job-' + id, scoreId:id, status:'done', resultKey:'u/x/' + id + '/omr.mxl', finished:5} : {id:'job-' + id, scoreId:id, status:'queued'}; };
    VzipR2.url = async key => '/__omr/' + key.split('/')[2] + '.mxl';
    // The piano melody of 곡 리듬: every schedule is counted (window.__piano: the notes of each call).
    window.__piano = [];
    VzipPiano.schedule = (ctx, events) => { window.__piano.push(events.map(e => e.midi)); return {stop() {}}; };
  });
}
const stored = page => page.evaluate(k => localStorage.getItem(k), KEY);
const db = page => page.evaluate(() => JSON.parse(JSON.stringify(VZ.db)));
const openPlan = async page => { await page.evaluate(() => { location.hash = '#/practice-set'; }); await expect(page.locator('[data-basis-bar]')).toBeVisible(); };
const tab = (page, mode) => page.locator('[data-basis="' + mode + '"]');
const rows = page => page.locator('.pset-plan .pset-list > .pset-row');
const rowIds = page => rows(page).evaluateAll(els => els.map(e => e.dataset.step));
const ready = async page => { await expect(page.locator('[data-basis-wait]')).toHaveCount(0); await expect(page.locator('.pset-plan [data-start]')).toBeEnabled(); };
const basisRow = async page => (await db(page)).practicePlans.find(p => p.id === 'practice-basis') || null;
async function noOverflow(page) {
  const r = await page.evaluate(() => ({wide:Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth,
    over:[...document.querySelectorAll('#view *')].filter(e => { const b = e.getBoundingClientRect(); return b.width && b.right > innerWidth + 1; }).map(e => e.className || e.tagName).slice(0, 5)}));
  expect(r.wide).toBeLessThanOrEqual(1); expect(r.over).toEqual([]);
}
/** The set main's D.build (tests/helpers/daily-set-model-main.cjs) makes for the page's records, with the options the
 * screen passes (app/practice-set.js fresh: the most recent song, ① 보이스 체크). */
async function mainSet(page) {
  const o = await page.evaluate(() => {
    let recent = '';
    try { const a = VZ.songActivity?.(VZ.media?.cached?.() || []); if (a) recent = [...a.keys()].filter(id => VZ.song(id)).sort((x, y) => a.get(y).localeCompare(a.get(x)))[0] || ''; } catch {}
    return {db:JSON.parse(JSON.stringify(VZ.db)), recent, voiceCheck:!!VZ.voiceCheck?.open};
  });
  return MAIN.build(o.db, {today:TODAY, recentSongId:o.recent, voiceCheck:o.voiceCheck});
}
const run = page => page.locator('[data-pset-run]');
const skipTo = async (page, exercise) => {
  for (let i = 0; i < 14; i++) {
    const id = await page.evaluate(() => { const s = JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith('vzip_practice_set_live:')))); return s.steps[s.index].exercise || s.steps[s.index].kind; });
    if (id === exercise) return;
    await run(page).locator('[data-run-skip]').click();
  }
  throw Error('no ' + exercise);
};

test('기초 is main’s set exactly; opening the screen writes nothing; the tabs show each mode’s song', async ({page}) => {
  await boot(page);
  const before = await stored(page);
  await openPlan(page);
  await ready(page);
  await expect(tab(page, 'basic')).toHaveAttribute('aria-selected', 'true');
  await expect(tab(page, 'lesson')).toContainText('Lesson Song');
  await expect(tab(page, 'performance')).toContainText('Gravity Song');
  await expect(tab(page, 'pick')).toContainText('곡 고르기');
  // 기초: the steps the main branch's D.build makes for the same records and options.
  const main = await mainSet(page);
  expect(await rowIds(page)).toEqual(main.steps.map(s => s.id));
  await expect(page.locator('[data-fit-why]')).toHaveCount(0);
  expect(await stored(page)).toBe(before);
  // Looking at the lesson tab's song card does not write either: only a tap does.
  await tab(page, 'lesson').click();
  await ready(page);
  const row = await basisRow(page);
  expect(row).toMatchObject({id:'practice-basis', kind:'practice-basis', mode:'lesson', songId:'s2'});
  await tab(page, 'basic').click();
  await expect(tab(page, 'basic')).toHaveAttribute('aria-selected', 'true');
  expect(await rowIds(page)).toEqual(main.steps.map(s => s.id));
  expect((await basisRow(page)).mode).toBe('basic');
});

test('each mode picks its song; 바꾸기 changes it within the mode; the rows say the song’s notes and why', async ({page}) => {
  await boot(page);
  await openPlan(page);
  // 레슨 곡: the newest lesson up to today (11.28: Lesson Song first; the 12.20 lesson is still ahead).
  await tab(page, 'lesson').click();
  await ready(page);
  const card = page.locator('[data-basis-card]');
  await expect(card.locator('[data-basis-song]')).toHaveText('Lesson Song');
  await expect(card).toContainText('최근 레슨 11.28');
  await expect(card).toContainText('악보 원본');
  await expect(page.locator('[data-step="ex-ear-scale"]')).toContainText('스케일 · E♭ 단조');
  await expect(page.locator('[data-step="ex-loosen-siren"] [data-fit-why]')).toContainText('이 곡 최저음 D♭4 ↔ 최고음 E♭5');
  await expect(page.locator('[data-step="song-s2"]')).toContainText('곡에 적용하기 · Lesson Song');
  await expect(page.locator('[data-step="song-s2"]')).toContainText('최근 레슨 곡이라 넣었어요');
  // Every exercise row of a song set says why, in green.
  for (const r of await page.locator('.pset-list > .pset-row[data-kind="exercise"]').all()) await expect(r.locator('[data-fit-why]')).toHaveCount(1);
  await expect(page.locator('[data-add]')).toHaveCount(0); // 연습 추가 rests: the 기초 template is never touched here
  // 바꾸기: the songs of the lessons.
  await card.locator('[data-basis-change]').click();
  const sheet = page.locator('[data-basis-pick]');
  await expect(sheet.locator('[data-pick-song]')).toHaveCount(2);
  await sheet.locator('[data-pick-song="s1"]').click();
  await ready(page);
  await expect(card.locator('[data-basis-song]')).toHaveText('Gravity Song');
  expect(await basisRow(page)).toMatchObject({mode:'lesson', songId:'s1'});
  // The long notes as sung: inside the comfortable range (this voice tops at A4, so B4 and D5 are both sung on A4).
  await expect(page.locator('[data-step="ex-voice-mum"]')).toContainText('지속음 · A4');
  await expect(page.locator('[data-step="ex-voice-mum"] [data-fit-why]')).toContainText('2마디 ‘de-fy-ing’ B4→A4');
  await expect(page.locator('[data-step="ex-breath-s"] [data-fit-why]')).toContainText('가장 긴 프레이즈(3–5마디, ♩=60로 11초)');
  await expect(page.locator('[data-step="ex-ear-scale"]')).toContainText('스케일 · G 장조');
  await expect(page.locator('[data-step="ex-rhythm-ta"]')).toContainText('리듬 · 1마디');
  // 공연 곡: the first song of the nearest performance in preparation, with its D-day.
  await tab(page, 'performance').click();
  await ready(page);
  await expect(card.locator('[data-basis-song]')).toHaveText('Gravity Song');
  await expect(card).toContainText('연말 공연 D-14');
  await expect(page.locator('[data-step="song-s1"]')).toContainText('다가오는 공연 곡이라 넣었어요');
  // 고른 곡: nothing picked before → the list; nothing is kept until a song is pressed.
  await tab(page, 'pick').click();
  await page.locator('[data-basis-pick] [data-pick-song="s4"]').click();
  await ready(page);
  await expect(card.locator('[data-basis-song]')).toHaveText('Range Song');
  await expect(card).toContainText('악보가 없어서 이 곡 음역으로');
  await expect(page.locator('[data-step="ex-loosen-siren"] [data-fit-why]')).toContainText('최저음 A3 ↔ 최고음 A4');
  // 호흡 · 발성 · 음감 · 리듬 have nothing to go by in a range: each says it is 기초's own.
  await expect(page.locator('[data-fit-why]', {hasText:'이 곡에서 맞출 게 없어서 기초 연습 그대로 해요'})).toHaveCount(4);
  expect(await basisRow(page)).toMatchObject({mode:'pick', songId:'s4'});
});

test('a song without a score or a range: it says so and the set is 기초 (no basis on the set)', async ({page}) => {
  await boot(page, seed({practicePlans:[{id:'practice-basis', kind:'practice-basis', v:1, mode:'pick', songId:'s3', updatedAt:5, extra:'kept'}]}));
  const before = await stored(page);
  await openPlan(page);
  await ready(page);
  await expect(tab(page, 'pick')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('[data-basis-card]')).toHaveClass(/is-fallback/);
  await expect(page.locator('[data-basis-note]')).toHaveText('이 곡은 악보가 없어서 기초로 해요');
  expect(await rowIds(page)).toEqual((await mainSet(page)).steps.map(s => s.id));
  await expect(page.locator('[data-fit-why]')).toHaveCount(0);
  expect(await stored(page)).toBe(before); // opening with a song basis writes nothing either
  await page.locator('.pset-plan [data-start]').click();
  await expect(run(page)).toBeVisible();
  const live = await page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith('vzip_practice_set_live:')))));
  expect(live.basis).toBeUndefined();
});

test('사이렌 and 스케일 stay inside the comfortable range widened by 2 semitones; the doing screen says why', async ({page}) => {
  await boot(page, seed({practicePlans:[{id:'practice-basis', kind:'practice-basis', v:1, mode:'performance', songId:'s1', updatedAt:5}]}));
  await openPlan(page);
  await ready(page);
  await page.locator('.pset-plan [data-start]').click();
  const c = await page.evaluate(() => VzipDailySet.comfort({measured:null, voiceCheck:VZ.db.settings.voiceCheck, asked:VzipDailySet.prefs(VZ.db).comfort}));
  const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const midi = name => NAMES.indexOf(name.replace(/-?\d+$/, '')) + 12 * (Number(name.match(/-?\d+$/)[0]) + 1);
  await skipTo(page, 'loosen-siren');
  const low = midi(await run(page).locator('.dset-glide-low').innerText()), high = midi(await run(page).locator('.dset-glide-top').innerText());
  expect(low).toBeGreaterThanOrEqual(c.low - 2); expect(high).toBeLessThanOrEqual(c.high + 2); expect(high - low).toBeGreaterThanOrEqual(5);
  await expect(run(page).locator('[data-run-fit]')).toContainText('이 곡 최저음 D4 ↔ 최고음 E5');
  await skipTo(page, 'ear-scale');
  await expect(run(page).locator('[data-run-note]')).toContainText('G');
  await expect(run(page).locator('[data-run-fit]')).toContainText('이 곡 조성(G 장조)으로');
  const notes = await page.evaluate(comfort => {
    const s = JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith('vzip_practice_set_live:')))), st = s.steps[s.index];
    const e = VzipSongFit.apply(VzipDailySet.exercise('ear-scale'), st.fit, {comfort});
    return e.fitScale.keys.flatMap(k => e.fitScale.offsets.map(o => k + o));
  }, c);
  expect(Math.min(...notes)).toBeGreaterThanOrEqual(c.low - 2); expect(Math.max(...notes)).toBeLessThanOrEqual(c.high + 2);
  expect(notes.every(n => [7, 9, 11, 0, 2, 4, 6].includes(n % 12))).toBe(true); // G major
});

test('곡 리듬: the listen bar plays the measure on the piano or the “타” (들을 소리, kept on a tap); the lyric under the grid', async ({page}) => {
  await boot(page, seed({practicePlans:[{id:'practice-basis', kind:'practice-basis', v:1, mode:'performance', songId:'s1', updatedAt:5}]}));
  await openPlan(page);
  await ready(page);
  await page.locator('.pset-plan [data-start]').click();
  await skipTo(page, 'rhythm-ta');
  await expect(run(page).locator('[data-run-song-measure]')).toContainText('곡에서 고른 마디 · 악보 원본');
  await expect(run(page).locator('[data-listen="piano"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(run(page).locator('[data-run-fit]')).toContainText('이 곡 1마디');
  await run(page).locator('[data-run-primary]').click();
  await run(page).locator('[data-mic-off]').click();
  await expect.poll(() => page.evaluate(() => window.__piano.length)).toBe(1);
  // Level 1 of the plan: measure 1 (G4 A4 B4 C5) four times — the listen bars only; no “타” (392 Hz) under it.
  expect(await page.evaluate(() => window.__piano[0])).toEqual([67, 69, 71, 72, 67, 69, 71, 72, 67, 69, 71, 72, 67, 69, 71, 72]);
  expect(await page.evaluate(() => window.__tones.includes(392))).toBe(false);
  await page.clock.runFor(4200);
  await expect(run(page).locator('[data-run-measure]')).toHaveText('1마디');
  await expect(run(page).locator('[data-run-lyrics]')).toContainText('la');
  // “타” 소리만: kept on the practice-basis row; the next start plays the “타” and no piano.
  await run(page).locator('[data-run-redo]').click();
  await run(page).locator('[data-listen="ta"]').click();
  await expect.poll(async () => (await basisRow(page))?.listen).toBe('ta');
  expect(await basisRow(page)).toMatchObject({mode:'performance', songId:'s1'});
  await run(page).locator('[data-run-primary]').click();
  await expect.poll(() => page.evaluate(() => window.__tones.includes(392))).toBe(true);
  expect(await page.evaluate(() => window.__piano.length)).toBe(1);
});

/** Do the step in hand when it is a 목 풀기 (timed) one, to have one done step, then 여기까지 하고 마치기 and save. */
async function doOneAndSave(page) {
  for (let i = 0; i < 3; i++) {
    const kind = await page.evaluate(() => { const s = JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith('vzip_practice_set_live:')))); return VzipDailySet.modeOf(s.steps[s.index]); });
    if (kind === 'timed') break;
    await run(page).locator('[data-run-skip]').click();
  }
  await run(page).locator('[data-run-primary]').click();
  await page.clock.runFor(240000);
  await run(page).locator('[data-run-stop]').click();
  await page.locator('.pset-summary [data-save]').click();
  await expect(page.locator('.pset-done')).toBeVisible();
}
test('the run row keeps its basis; a 기초 set the same day is its own row; song-changed measures are not counted', async ({page}) => {
  await boot(page);
  await openPlan(page);
  await tab(page, 'lesson').click();
  await ready(page);
  await page.locator('.pset-plan [data-start]').click();
  await doOneAndSave(page);
  await expect(page.locator('[data-done-basis]')).toContainText('레슨 곡 · Lesson Song에 맞춰 했어요');
  let runs = (await db(page)).practices.filter(p => p.date === TODAY && p.dailySet);
  expect(runs.length).toBe(1);
  expect(runs[0].basis).toEqual({mode:'lesson', songId:'s2'});
  expect(runs[0].dailySet.items.filter(x => x.kind === 'exercise').every(x => x.fit && x.fit.why)).toBe(true);
  // A second set today on 기초: its own row, without a basis; the first is untouched.
  await page.evaluate(() => { location.hash = '#/home'; });
  await openPlan(page);
  await tab(page, 'basic').click();
  await ready(page);
  await page.locator('.pset-plan [data-start]').click();
  await doOneAndSave(page);
  await expect(page.locator('[data-done-basis]')).toHaveCount(0);
  runs = (await db(page)).practices.filter(p => p.date === TODAY && p.dailySet);
  expect(runs.length).toBe(2);
  expect(runs.map(r => r.basis || null)).toEqual([{mode:'lesson', songId:'s2'}, null]);
  // A song measure on a run row (as the doing screen would save it) is never a 기본기 measurement.
  const counted = await page.evaluate(() => {
    const m = VzipLevels.measurements({...VZ.db, practices:[{id:'x', date:'2026-12-06', dailySet:{v:1, items:[{id:'ex-rhythm-ta', kind:'exercise', exercise:'rhythm-ta', state:'done', measures:[{area:'rhythm', kind:'onset', value:60, unit:'ms', basis:'song'}]}]}}]});
    return m.filter(x => x.area === 'rhythm').length;
  });
  expect(counted).toBe(0);
});

test('VzipMyScore (내 버전 · 연습키) is used when it is there; the screen fits at 320 and 390 px', async ({page}) => {
  await boot(page, seed({practicePlans:[{id:'practice-basis', kind:'practice-basis', v:1, mode:'lesson', songId:'s1', updatedAt:5}]}), {myScore:() => {
    window.__my = [];
    window.VzipMyScore = {partFor(db, songId, scoreId, part) { window.__my.push([songId, scoreId]); return {...part, events:part.events.map(e => ({...e}))}; }, transposeOf(db, songId) { return songId === 's1' ? -2 : 0; }};
  }});
  await openPlan(page);
  await ready(page);
  expect(await page.evaluate(() => window.__my)).toEqual([['s1', 'sc-a']]);
  const card = page.locator('[data-basis-card]');
  await expect(card).toContainText('내 버전');
  await expect(card).toContainText('연습키 −2');
  await expect(page.locator('[data-step="ex-ear-scale"]')).toContainText('스케일 · F 장조');
  await expect(page.locator('[data-step="ex-loosen-siren"] [data-fit-why]')).toContainText('최저음 C4 ↔ 최고음 D5');
  for (const width of [320, 390]) {
    await page.setViewportSize({width, height:800});
    await noOverflow(page);
  }
  await page.locator('.pset-plan [data-start]').click();
  await skipTo(page, 'rhythm-ta');
  await expect(run(page).locator('[data-run-song-measure]')).toContainText('내 버전');
  for (const width of [320, 390]) {
    await page.setViewportSize({width, height:800});
    await noOverflow(page);
  }
});
