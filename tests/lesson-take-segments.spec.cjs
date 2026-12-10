// 녹음에서 디렉션마다 그 마디 구간 찾아 붙이기 (owner 2026-12-08: "아니 구간별로 붙여야지 녹음도", "레슨이든 연습이든
// 녹음에서 마디별로 지적구간따기", "전후개념 없애자"; app/take-segments.js, app/take-segment-model.js in
// app/take-segment-worker.js, app/issue-model.js start / end):
//   레슨 정리 → [녹음에서 마디 구간 찾아 붙이기] → pick one recording (this lesson's, or another of the song: practice,
//   another lesson) → one sheet with every 디렉션 of that song from that lesson, one section per row found in the
//   recording (▶ plays only it), a mark (추측 · 들어 보고 골라요 / 추측 · 자신 없어요 / 구간을 직접 정해 주세요), [직접 정하기],
//   [다른 곳]; nothing is ticked by the app (owner 2026-12-09: "엉뚱한 곳을 짚음" — a found section is a guess)
//   → [붙이기 (n)] writes exactly the n ticked ones into each 디렉션's 녹음 기록 (role 'take'; no 전 / 후).
//   A place of the recording already on the 디렉션 is marked; another place of it is a new item.
//   Every cancel writes nothing; the compare view and the 디렉션 card play only a take's section; a take without one
//   plays whole; the attach sheet's 구간 line.
// Invented data only: the issues fixture's fake lessons; the "lesson recording" is a WAV made here from an invented
// score (tests/helpers/lesson-synth.cjs: additive tones, nobody's voice); the score's conversion is that invented
// MusicXML handed to VZ.takeSegments.conversion (no R2, no OMR server). The recording is really decoded and heard in the
// browser's Worker. Fixed clock (2026-12-05). No live account, cloud or network.
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test, {approvedHome:true});
const {IM, at, rich, boot} = require('./helpers/issues-fixture.cjs');
const F = require('./helpers/autosync-fixture.cjs');
const L = require('./helpers/lesson-synth.cjs');
const SHOTS = process.env.TS_SHOTS || '';
if (SHOTS) test.use({deviceScaleFactor:2});
test.use({timezoneId:'Asia/Seoul'}); // the times on screen as on a phone in Korea
test.describe.configure({timeout:90000});

test.afterEach(async ({page}) => expect(page.__errors || []).toEqual([]));
const db = page => page.evaluate(() => JSON.parse(JSON.stringify(VZ.db)));
const store = page => page.evaluate(() => localStorage.getItem('vocal-zip_mvp_v1'));
const takes = d => (d.discoveries || []).filter(r => r.kind === 'take' && !(d.deleted?.discoveries || []).includes(r.id));
const sheet = (page, name) => page.getByRole('dialog', {name});
const shot = async (page, name) => { if (!SHOTS) return; await page.evaluate(() => document.querySelectorAll('.toast').forEach(t => t.remove())); await page.screenshot({path:SHOTS + '/' + name + '.png'}); };
const ms = (ymd, hm) => Date.parse(ymd + 'T' + hm + ':00+09:00');
const mediaBytes = page => page.evaluate(async () => (await window.vzipReadMedia()).map(m => m.id + ':' + (m.bytes?.byteLength ?? m.blob?.size ?? 0)).sort());

// The invented song (16 measures of 4/4 at 96 bpm: 2.5 s a measure) and a lesson recording of it: talk, measures 1–8,
// talk, 3–6 again, talk. Measures 13–14 are never sung.
const SONG = F.song({measures:16, seed:5}), XML = F.xml(SONG, {bpm:96});
const SC = L.score({seed:5});
const LESSON = L.lesson(SC, [{talk:3}, {from:1, to:8, pace:1.1}, {talk:5}, {from:3, to:6, pace:1.05}, {talk:3}], {rate:8000});
const pcmWav = (samples, sr) => {
  let peak = 0; for (const v of samples) peak = Math.max(peak, Math.abs(v));
  const n = samples.length, b = Buffer.alloc(44 + n * 2), k = peak ? .8 / peak : 1;
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(samples[i] * k * 32767))), 44 + i * 2);
  return b.toString('base64');
};
const silent = seconds => pcmWav(new Float32Array(8000 * seconds), 8000);
const LEN = Math.round(LESSON.seconds * 100) / 100;
// A run-through (the whole song once, in order, a little slower): the whole-song alignment places every 디렉션.
const RUN = L.lesson(SC, [{talk:3}, {from:1, to:16, pace:1.05}, {talk:4}], {rate:8000, seed:9});
// The song's MR (an invented arrangement of the same score, tests/helpers/lesson-synth.cjs mr) synced to the score, and a
// practice over it: talk, measures 2–6 with the MR, talk, 2–3 again, talk (13–14 never played).
const MR = L.mr(SC), OVER = L.overMr(SC, MR, [{talk:3}, {from:2, to:6}, {talk:4}, {from:2, to:3}, {talk:3}]);
const MR_SYNC = require('../app/score-sync-model.js').entry({anchors:MR.anchors, count:16, duration:MR.seconds, now:Date.parse('2026-11-02T10:00:00+09:00')});
const AUDIO = {lesson:pcmWav(LESSON.samples, LESSON.rate), quiet:silent(20), old:silent(10), run:pcmWav(RUN.samples, RUN.rate), over:pcmWav(OVER.samples, OVER.rate)};
const MR_WAV = pcmWav(MR.samples, MR.rate);
const REC = [
  {id:'rec-lesson', name:'레슨 녹음 19:05', source:'lesson', songId:'s1', created:ms('2026-11-28', '19:05'), recordedDate:'2026-11-28', durationSeconds:LEN, audio:'lesson'},
  {id:'rec-quiet', name:'레슨 녹음 19:40', source:'lesson', songId:'s1', created:ms('2026-11-28', '19:40'), recordedDate:'2026-11-28', durationSeconds:20, audio:'quiet'},
  {id:'rec-old', name:'This Is the Moment 11.20', source:'practice', songId:'s1', created:ms('2026-11-20', '21:00'), recordedDate:'2026-11-20', durationSeconds:10, audio:'old'},
  // A practice recording two days after the lesson (the same invented singing): its sections join the lists too.
  {id:'rec-practice', name:'연습 11.30', source:'practice', songId:'s1', created:ms('2026-11-30', '20:10'), recordedDate:'2026-11-30', durationSeconds:LEN, audio:'lesson'},
  {id:'rec-run', name:'연습 11.29', source:'practice', songId:'s1', created:ms('2026-11-29', '20:00'), recordedDate:'2026-11-29', durationSeconds:Math.round(RUN.seconds * 100) / 100, audio:'run'}];
const REC_MR = {id:'rec-over', name:'반주 연습 12.01', source:'practice', songId:'s1', created:ms('2026-12-01', '20:00'), recordedDate:'2026-12-01', durationSeconds:Math.round(OVER.seconds * 100) / 100, audio:'over'};
/** Where measures from–to really sound first in the recording (seconds). */
const truth = (from, to) => [LESSON.truth[from][0].start, LESSON.truth[to][0].end];

/**
 * rich() + in L4 (11-28, s1): "2–3마디 첫 음 준비" (2–3, no group), "13–14마디 고음 열기" (13–14, never sung),
 * "4–6마디 숨 처리" (4–6, group I3 with rec-old as an OLD '전' row, kept as it is) and the fixture's p4 "고음 턱 들림"
 * (no measures, I1). Earlier open 디렉션 of s1: p1 (L1, 12–14) and p3 (L2), both in I1. s1 has a converted score; L4
 * links two recordings. compare: I1 gets rec-lesson with a section (10–14 s) and rec-quiet (whole).
 */
function data({compare = false, mr = false} = {}) {
  const d = rich();
  const pt = (uid, text, measures) => IM.addPoint(d, {text, lessonId:'L4', songId:'s1', ...(measures ? {measures} : {})}, {now:at('2026-11-28') + 40 + uid.length, uid});
  pt('pa', '2–3마디 첫 음 준비', {from:2, to:3});
  pt('pb', '13–14마디 고음 열기', {from:13, to:14});
  pt('pd', '4–6마디 숨 처리', {from:4, to:6});
  IM.createIssue(d, {title:'4–6마디 숨 처리', songIds:['s1'], pointIds:['point:pd']}, {now:at('2026-11-28') + 60, uid:'I3'});
  let r = 0; const rand = () => (r += .21) % 1;
  IM.attachTake(d, {issueId:'issue:I3', mediaId:'rec-old', role:'take', date:'2026-11-20', note:''}, {now:at('2026-11-28') + 70, rand}).role = 'before';
  if (compare) {
    IM.attachTake(d, {issueId:'issue:I1', mediaId:'rec-lesson', role:'take', date:'2026-11-28', lessonId:'L4', segment:{start:10, end:14, measures:'5–6', segBy:'auto'}, duration:LEN}, {now:at('2026-11-28') + 80, rand});
    IM.attachTake(d, {issueId:'issue:I1', mediaId:'rec-quiet', role:'take', date:'2026-11-28', lessonId:'L4'}, {now:at('2026-11-28') + 90, rand});
  }
  d.songs[0].scores = [{id:'score-s1', name:'가상 악보.pdf', r2Key:'u/ui-test-user/score-s1/original.pdf', created:at('2026-11-01')}];
  if (mr) {
    d.songs[0].mrTracks = [{id:'mr-test', kind:'file', title:'가상 MR', fileName:'가상 MR.wav', type:'audio/wav', size:MR.samples.length * 2 + 44, r2Key:'u/ui-test-user/mr-test/original.wav', created:at('2026-11-01')}];
    d.songs[0].scores[0].mrSync = {'mr-test':MR_SYNC};
  }
  d.lessons.find(l => l.id === 'L4').recordings = [{id:'rec-lesson'}, {id:'rec-quiet'}];
  for (const k of ['scoreAnnotations', 'discoveries', 'issues']) for (const row of d[k]) row.updatedAt ??= row.created || 1;
  return d;
}
async function open(page, hash, opts = {}) {
  // The MR file (what R2 would serve): only the synced MR's key is answered here; nothing else goes anywhere.
  if (opts.mr) await page.route('**/__test-mr.wav', route => route.fulfill({status:200, contentType:'audio/wav', body:Buffer.from(MR_WAV, 'base64')}));
  await boot(page, data(opts), {hash:'#/home'});
  await page.evaluate(async ([recs, audio]) => {
    const bytes = s => Uint8Array.from(atob(audio[s]), c => c.charCodeAt(0)).buffer;
    const idb = await new Promise((ok, no) => { const q = indexedDB.open('vocalzip_media_v1', 1); q.onupgradeneeded = () => q.result.createObjectStore('recordings', {keyPath:'id'}); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
    await new Promise((ok, no) => { const tx = idb.transaction('recordings', 'readwrite'); for (const {audio:a, ...m} of recs) tx.objectStore('recordings').put({...m, type:'audio/wav', bytes:bytes(a)}); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
    idb.close();
  }, [opts.mr ? [...REC, REC_MR] : REC, AUDIO]);
  await page.evaluate(h => { location.hash = h; }, hash);
  await page.reload();
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => !!window.VZ?.takeSegments?.findSheet && !!window.VZ?.issueTakes)).toBe(true);
  // The converted score: the invented MusicXML (what the R2 OMR result would unzip to).
  await page.evaluate(xml => { VZ.takeSegments.conversion = async score => score.id === 'score-s1' ? xml : null; }, XML);
  if (opts.mr) await page.evaluate(() => { const R2 = window.VzipR2 ||= {}, url = R2.url; R2.url = async (key, o) => key === 'u/ui-test-user/mr-test/original.wav' ? location.origin + '/__test-mr.wav' : url?.(key, o); });
}
const rowOf = (s, id) => s.locator('[data-ts-row="point:' + id + '"]');
const secOf = async (s, id) => { const t = await rowOf(s, id).locator('[data-ts-sec]').textContent(); return t.split('–').map(x => { const [m, sec] = x.split(':'); return Number(m) * 60 + Number(sec); }); };
async function rowsReady(page) {
  const s = sheet(page, '디렉션별 구간');
  await expect(s.locator('[data-ts-progress]')).toBeHidden({timeout:60000});
  return s;
}
async function pickAndFind(page, which = '19:05') {
  await page.locator('[data-ld-segs]').click();
  const pick = sheet(page, '녹음에서 구간 찾기');
  await pick.locator('label.ts-rec', {hasText:which}).click();
  await page.locator('[data-ts-go]').click();
  return rowsReady(page);
}
/** Waits for the section player in `box` to stop by itself; → {t, paused, start, end} in seconds. */
const played = (page, sel) => page.evaluate(async sel => {
  const p = document.querySelector(sel)?.tsPlayer || document.querySelector(sel)?.baPlayer; if (!p) return null;
  const t0 = performance.now(); let max = 0, min = 1e9;
  while (performance.now() - t0 < 20000) { await new Promise(r => setTimeout(r, 50)); if (!p.el.paused) { max = Math.max(max, p.el.currentTime); min = Math.min(min, p.el.currentTime); } if (p.el.paused && max > 0) break; }
  return {t:p.el.currentTime, paused:p.el.paused, max, min, start:p.section?.start ?? null, end:p.section?.end ?? null};
}, sel);
const targets = async loc => { for (const box of await loc.evaluateAll(els => els.filter(e => e.offsetParent).map(e => { const r = e.getBoundingClientRect(); return {h:r.height, w:r.width, t:(e.textContent || e.getAttribute('aria-label') || '').trim()}; }))) { expect(box.h, box.t).toBeGreaterThanOrEqual(44); expect(box.w, box.t).toBeGreaterThanOrEqual(44); } };
const noOverflow = async page => expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth)).toBeLessThanOrEqual(1);

test('레슨 정리 → one recording → 디렉션마다 그 구간 → ▶ only the section → 다른 곳 → 직접 정하기 → untick → [붙이기 (n)] writes exactly n into the 녹음 기록', async ({page}) => {
  await open(page, '#/lesson/L4');
  const before = await store(page), media0 = await mediaBytes(page), d0 = await db(page);
  await expect(page.locator('[data-ld-segs]')).toBeVisible();
  await expect(page.locator('[data-ld-segs]')).toContainText('녹음에서 마디 구간 찾아 붙이기');
  await expect(page.locator('[data-ld-segs]')).not.toContainText(/전|후/);
  await page.locator('[data-ld-segs]').click();
  const pick = sheet(page, '녹음에서 구간 찾기');
  // The lesson's 2 recordings first, then the song's other ones (practice, newest first); no 전 / 후 to choose.
  await expect(pick.locator('label.ts-rec')).toHaveCount(5);
  await expect(pick.locator('[data-ts-head]')).toHaveText(['이 레슨에서 녹음', /이 곡의 다른 녹음/]);
  expect(await pick.locator('label.ts-rec input').evaluateAll(x => x.map(e => e.value))).toEqual(['rec-lesson', 'rec-quiet', 'rec-practice', 'rec-run', 'rec-old']);
  await expect(pick.locator('[data-ts-count]')).toHaveAttribute('data-ts-count', '4');
  await expect(pick.locator('[name=ts-role]')).toHaveCount(0);
  // 곡을 순서대로 쭉 부른 녹음 (owner 2026-12-09; may start or stop mid-song): a switch, off by default.
  await expect(pick.locator('[data-ts-run]')).not.toBeChecked();
  await expect(pick.locator('label.ts-run')).toContainText('곡을 순서대로 쭉 부른 녹음이에요');
  await expect(page.locator('[data-ts-go]')).toBeDisabled();
  await pick.locator('label.ts-rec', {hasText:'19:05'}).click();
  await expect(page.locator('[data-ts-go]')).toBeEnabled();
  await shot(page, '1-choose-recording');
  if (SHOTS) { await pick.locator('label.ts-run').scrollIntoViewIfNeeded(); await shot(page, '1b-run-through-switch'); }
  expect(await store(page)).toBe(before);
  await page.locator('[data-ts-go]').click();
  const s = sheet(page, '디렉션별 구간');
  await expect(s.locator('[data-ts-stage]')).toContainText(/녹음 (불러오는|듣는) 중… \d+%/);
  await rowsReady(page);
  // This lesson's 4 디렉션 of s1, in measure order (no measures last), one section each.
  await expect(s.locator('[data-ts-row]')).toHaveCount(4);
  expect(await s.locator('[data-ts-row]').evaluateAll(x => x.map(e => e.dataset.tsRow))).toEqual(['point:pa', 'point:pd', 'point:pb', 'point:p4']);
  await expect(s.locator('[data-ts-tick]')).toHaveCount(4);
  await expect(s.locator('[data-ts-side]')).toHaveCount(0);
  await expect(s).not.toContainText(/‘전’|‘후’|전·후|전으로|후로/);
  // 2–3 (sung once): found, matching well, within 0.5 s of where 2–3 really sound (+ the half-second pad) — still a
  // guess: not ticked until the person ticks it.
  await expect(rowOf(s, 'pa').locator('[data-ts-mark]')).toHaveAttribute('data-ts-mark', 'good');
  await expect(rowOf(s, 'pa').locator('[data-ts-mark]')).toHaveText('추측 · 들어 보고 골라요');
  await expect(rowOf(s, 'pa').locator('[data-ts-tick]')).not.toBeChecked();
  // [직접 정하기] comes first in every row.
  await expect(rowOf(s, 'pa').locator('.ts-acts .ts-act').first()).toHaveText('직접 정하기');
  const [a0, a1] = await secOf(s, 'pa'), [t0, t1] = truth(2, 3);
  expect(Math.abs(a0 - (t0 - .5))).toBeLessThanOrEqual(1.01); expect(Math.abs(a1 - (t1 + .5))).toBeLessThanOrEqual(1.01);
  // 4–6 (sung in the run 1–8, then again in 3–6): the first time first, not ticked (its old recording is another
  // recording: it stays, this one joins the list); [다른 곳] gives the second time.
  await expect(rowOf(s, 'pd').locator('[data-ts-mark]')).toHaveAttribute('data-ts-mark', 'good');
  await expect(rowOf(s, 'pd').locator('[data-ts-tick]')).not.toBeChecked();
  await expect(rowOf(s, 'pd').locator('.ts-meta')).toContainText('녹음 1개 있어요');
  await expect(rowOf(s, 'pd').locator('[data-ts-on]')).toHaveCount(0);
  const dB = await secOf(s, 'pd');
  expect(Math.abs(dB[0] - (LESSON.truth[4][0].start - .5))).toBeLessThanOrEqual(1.01);
  // 13–14: never sung → 확인이 필요해요, not ticked. p4: no measures → cannot be ticked.
  await expect(rowOf(s, 'pb').locator('[data-ts-mark]')).toHaveText('추측 · 자신 없어요');
  await expect(rowOf(s, 'pb').locator('[data-ts-tick]')).not.toBeChecked();
  await expect(rowOf(s, 'p4').locator('[data-ts-mark]')).toHaveText('구간을 직접 정해 주세요');
  await expect(rowOf(s, 'p4').locator('[data-ts-tick]')).toBeDisabled();
  await expect(rowOf(s, 'p4').locator('[data-ts-sec]')).toHaveText('마디가 없어 자동으로 못 찾아요');
  await expect(page.locator('[data-ts-attach]')).toHaveText('붙이기 (0)');
  await expect(page.locator('[data-ts-attach]')).toBeDisabled();
  await shot(page, '2-rows');
  expect(await store(page)).toBe(before);
  // The earlier ones (p1, p3 of I1, not 안정화) behind the switch, off by default.
  await s.locator('[data-ts-old]').check();
  await expect(s.locator('[data-ts-row]')).toHaveCount(6);
  await s.locator('[data-ts-old]').uncheck();
  await expect(s.locator('[data-ts-row]')).toHaveCount(4);
  // ▶ 들어 보기 plays only the section: from its start, stops by itself near its end.
  await rowOf(s, 'pa').locator('[data-ts-play]').click();
  const p = await played(page, '[data-ts-player="point:pa"]');
  expect(p.paused).toBe(true);
  // a0 / a1 are read from the shown "0:05–0:12" (whole seconds, rounded): up to half a second off the real section.
  expect(p.min).toBeGreaterThanOrEqual(a0 - .65);
  expect(p.t).toBeGreaterThanOrEqual(a1 - .85); expect(p.t).toBeLessThanOrEqual(a1 + .75);
  // [다른 곳] on 4–6: the second time, later; the person ticks it.
  await expect(rowOf(s, 'pd').locator('[data-ts-next]')).toContainText('1/');
  await rowOf(s, 'pd').locator('[data-ts-next]').click();
  await expect(rowOf(s, 'pd').locator('[data-ts-next]')).toContainText('2/');
  const dA = await secOf(s, 'pd');
  expect(dA[0]).toBeGreaterThan(dB[1] - .01);
  expect(Math.abs(dA[0] - (LESSON.truth[4][1].start - .5))).toBeLessThanOrEqual(1.01);
  await expect(rowOf(s, 'pd').locator('[data-ts-tick]')).not.toBeChecked();
  await rowOf(s, 'pd').locator('[data-ts-tick]').check();
  await rowOf(s, 'pd').locator('[data-ts-play]').click();
  const q = await played(page, '[data-ts-player="point:pd"]');
  expect(Math.abs(q.start - dA[0])).toBeLessThanOrEqual(.51); expect(Math.abs(q.end - dA[1])).toBeLessThanOrEqual(.51);
  expect(q.min).toBeGreaterThanOrEqual(q.start - .15);
  expect(q.t).toBeGreaterThanOrEqual(q.end - .35); expect(q.t).toBeLessThanOrEqual(q.end + .25);
  // [다른 곳] on 13–14: another window.
  const pb0 = await secOf(s, 'pb');
  await expect(rowOf(s, 'pb').locator('[data-ts-next]')).toContainText('1/');
  await rowOf(s, 'pb').locator('[data-ts-next]').click();
  await expect(rowOf(s, 'pb').locator('[data-ts-next]')).toContainText('2/');
  expect(await secOf(s, 'pb')).not.toEqual(pb0);
  // [직접 정하기] on 13–14: 시작 / 끝 ±1초, then 이 구간으로 → 직접 정함, ticked.
  await rowOf(s, 'pb').locator('[data-ts-hand]').click();
  const ed = rowOf(s, 'pb').locator('[data-ts-editor]');
  await expect(ed).toBeVisible();
  const startText = await ed.locator('[data-ts-at=start]').textContent();
  await ed.locator('[data-ts-nudge="start:1"]').click();
  await ed.locator('[data-ts-nudge="end:1"]').click();
  await ed.locator('[data-ts-nudge="end:1"]').click();
  await expect(ed.locator('[data-ts-at=start]')).not.toHaveText(startText);
  await shot(page, '3-set-by-hand');
  await ed.locator('[data-ts-edit-ok]').click();
  await expect(rowOf(s, 'pb').locator('[data-ts-mark]')).toHaveText('직접 정함');
  await expect(rowOf(s, 'pb').locator('[data-ts-tick]')).toBeChecked();
  const hand = await secOf(s, 'pb');
  // Tick 2–3, then untick it again.
  await rowOf(s, 'pa').locator('[data-ts-tick]').check();
  await expect(page.locator('[data-ts-attach]')).toHaveText('붙이기 (3)');
  await rowOf(s, 'pa').locator('[data-ts-tick]').uncheck();
  await expect(page.locator('[data-ts-attach]')).toHaveText('붙이기 (2)');
  expect(await store(page)).toBe(before);
  await page.locator('[data-ts-attach]').click();
  await expect(s).toHaveCount(0);
  await expect(page.locator('.toast').last()).toContainText('2개 디렉션에 구간을 붙였어요. 녹음은 그대로예요.');
  // Exactly 2 new rows, both role 'take': 4–6's second time and 13–14 set by hand; everything that was there is kept.
  const d1 = await db(page), old = new Set(takes(d0).map(t => t.id)), added = takes(d1).filter(t => !old.has(t.id));
  expect(added).toHaveLength(2);
  for (const t of takes(d0)) expect(takes(d1).find(x => x.id === t.id)).toEqual(t);
  const gD = IM.resolve(d1, IM.point(d1, 'point:pd').issueId), gB = IM.resolve(d1, IM.point(d1, 'point:pb').issueId);
  expect(gD).toBe('issue:I3');
  const tD = added.find(t => t.issueId === gD), tB = added.find(t => t.issueId === gB);
  expect(tD).toMatchObject({mediaId:'rec-lesson', role:'take', lessonId:'L4', measures:'4–6', segBy:'auto', date:'2026-11-28'});
  expect(Math.abs(tD.start - dA[0])).toBeLessThanOrEqual(.51);
  expect(tB).toMatchObject({mediaId:'rec-lesson', role:'take', lessonId:'L4', measures:'13–14', segBy:'hand'});
  expect(Math.abs(tB.start - hand[0])).toBeLessThanOrEqual(.51); expect(tB.end).toBeGreaterThan(tB.start);
  expect(IM.point(d1, 'point:pa').issueId || '').toBe(''); // the unticked one: untouched
  // I3's list by time: the old row (kept as 'before', not rewritten), then this one.
  expect(IM.takesOf(d1, 'issue:I3').map(t => t.mediaId + ':' + t.role)).toEqual(['rec-old:before', 'rec-lesson:take']);
  // Points, notes, lessons unchanged; the recordings themselves untouched (same ids and bytes).
  expect(JSON.stringify(d1.lessons)).toBe(JSON.stringify(d0.lessons));
  expect(await mediaBytes(page)).toEqual(media0);
});

test('the same recording again: the place already on a 디렉션 says 이미 붙어 있어요 and is not ticked; another place of it is a new item of the list', async ({page}) => {
  await open(page, '#/lesson/L4');
  // First: 4–6's first time from rec-lesson.
  let s = await pickAndFind(page);
  await rowOf(s, 'pd').locator('[data-ts-tick]').check();
  const first = await secOf(s, 'pd');
  await expect(page.locator('[data-ts-attach]')).toHaveText('붙이기 (1)');
  await page.locator('[data-ts-attach]').click();
  await expect(s).toHaveCount(0);
  const d0 = await db(page), before = await store(page);
  // Again: the same first time is already on it → marked, not ticked; the meta says the recording is on it.
  s = await pickAndFind(page);
  await expect(rowOf(s, 'pd').locator('.ts-meta')).toContainText('녹음 2개 있어요 · 이 녹음이 붙어 있어요');
  expect(await secOf(s, 'pd')).toEqual(first);
  await expect(rowOf(s, 'pd').locator('[data-ts-on]')).toHaveText('이미 붙어 있어요');
  await expect(rowOf(s, 'pd').locator('[data-ts-tick]')).not.toBeChecked();
  await expect(rowOf(s, 'pa').locator('[data-ts-tick]')).not.toBeChecked(); // nothing is ticked by the app
  expect(await store(page)).toBe(before);
  // 다른 곳 → the second time: not on it → can be ticked; a new item, the first one kept.
  await rowOf(s, 'pd').locator('[data-ts-next]').click();
  await expect(rowOf(s, 'pd').locator('[data-ts-on]')).toHaveCount(0);
  await rowOf(s, 'pd').locator('[data-ts-tick]').check();
  await expect(page.locator('[data-ts-attach]')).toHaveText('붙이기 (1)');
  await page.locator('[data-ts-attach]').click();
  await expect(s).toHaveCount(0);
  const d1 = await db(page);
  for (const t of takes(d0)) expect(takes(d1).find(x => x.id === t.id)).toEqual(t);
  const list = IM.takesOf(d1, 'issue:I3');
  expect(list.map(t => t.mediaId + ':' + t.role)).toEqual(['rec-old:before', 'rec-lesson:take', 'rec-lesson:take']);
  expect(list[1].start).toBeLessThan(list[2].start); // by time inside the recording: the first time, then the second
});

test('a practice recording after the lesson: no 전 / 후 to choose; each 디렉션 gets its section from it in its 녹음 기록, without the lesson', async ({page}) => {
  await open(page, '#/lesson/L4');
  const before = await store(page), d0 = await db(page);
  await page.locator('[data-ld-segs]').click();
  const pick = sheet(page, '녹음에서 구간 찾기');
  await pick.locator('label.ts-rec', {hasText:'연습 11.30'}).click();
  await expect(pick.locator('[name=ts-role]')).toHaveCount(0);
  await targets(pick.locator('label.ts-rec, [data-ts-listen]'));
  await shot(page, '4-practice-recording');
  expect(await store(page)).toBe(before);
  await page.locator('[data-ts-go]').click();
  const s = await rowsReady(page);
  await expect(s.locator('[data-ts-row]')).toHaveCount(4);
  await expect(s.locator('[data-ts-side]')).toHaveCount(0);
  await expect(rowOf(s, 'pa').locator('[data-ts-mark]')).toHaveAttribute('data-ts-mark', 'good');
  await expect(rowOf(s, 'pa').locator('[data-ts-tick]')).not.toBeChecked();
  await rowOf(s, 'pa').locator('[data-ts-tick]').check();
  await rowOf(s, 'pd').locator('[data-ts-tick]').check();
  const [a0] = await secOf(s, 'pa');
  expect(Math.abs(a0 - (truth(2, 3)[0] - .5))).toBeLessThanOrEqual(1.01);
  await expect(page.locator('[data-ts-attach]')).toHaveText('붙이기 (2)');
  await page.locator('[data-ts-attach]').click();
  await expect(s).toHaveCount(0);
  const d1 = await db(page), old = new Set(takes(d0).map(t => t.id)), added = takes(d1).filter(t => !old.has(t.id));
  expect(added.map(t => [t.mediaId, t.role, t.measures, t.date]).sort()).toEqual([['rec-practice', 'take', '2–3', '2026-11-30'], ['rec-practice', 'take', '4–6', '2026-11-30']]);
  for (const t of added) expect(t).not.toHaveProperty('lessonId');
  for (const t of takes(d0)) expect(takes(d1).find(x => x.id === t.id)).toEqual(t);
  expect(IM.takesOf(d1, 'issue:I3').map(t => t.mediaId + ':' + t.role)).toEqual(['rec-old:before', 'rec-practice:take']);
});

test('a run-through: the whole song in order places every 디렉션 (곡 순서로 맞춤), nothing ticked, written only when ticked', async ({page}) => {
  await open(page, '#/lesson/L4');
  const d0 = await db(page), before = await store(page);
  const s = await pickAndFind(page, '연습 11.29');
  for (const [id, a, b] of [['pa', 2, 3], ['pd', 4, 6], ['pb', 13, 14]]) {
    await expect(rowOf(s, id).locator('[data-ts-mark]')).toHaveAttribute('data-ts-mark', 'whole');
    await expect(rowOf(s, id).locator('[data-ts-mark]')).toHaveText('곡 순서로 맞춤 · 들어 보고 골라요');
    await expect(rowOf(s, id).locator('[data-ts-tick]')).not.toBeChecked();
    const [x0, x1] = await secOf(s, id);
    expect(Math.abs(x0 - (RUN.truth[a][0].start - .5))).toBeLessThanOrEqual(.6);
    expect(Math.abs(x1 - (RUN.truth[b][0].end + .5))).toBeLessThanOrEqual(.6);
    await expect(rowOf(s, id).locator('[data-ts-next]')).toHaveCount(0); // played once in the run: one place
  }
  await expect(rowOf(s, 'p4').locator('[data-ts-sec]')).toHaveText('마디가 없어 자동으로 못 찾아요');
  await expect(page.locator('[data-ts-attach]')).toHaveText('붙이기 (0)');
  await shot(page, '5-run-through');
  expect(await store(page)).toBe(before);
  await rowOf(s, 'pb').locator('[data-ts-tick]').check();
  await page.locator('[data-ts-attach]').click();
  await expect(s).toHaveCount(0);
  const d1 = await db(page), added = takes(d1).filter(t => !takes(d0).some(x => x.id === t.id));
  expect(added).toHaveLength(1);
  expect(added[0]).toMatchObject({mediaId:'rec-run', role:'take', measures:'13–14', segBy:'auto'});
  expect(added[0]).not.toHaveProperty('lessonId');
});

test('every cancel writes nothing: closing the 대표 sheet, 그만하기 while it listens, 직접 정하기 → 취소, closing the rows', async ({page}) => {
  await open(page, '#/lesson/L4');
  // The app's own bookkeeping first: 곡 녹음 → 연습 시간 (app/recording-time.js) adds its row a few seconds after the
  // recordings are read, whatever is on screen. Run it now, so that what is compared below is the cancels alone (on a
  // slow machine it used to land in the middle of step 3).
  await page.evaluate(async () => { await VZ.media.list(); await VZ.recordingTime.run(); });
  const before = await store(page), media0 = await mediaBytes(page);
  expect(JSON.parse(before).practices.map(p => p.id).sort()).toEqual(['rec-time:2026-11-20:s1', 'rec-time:2026-11-29:s1', 'rec-time:2026-11-30:s1']);
  // 1. The 대표 sheet, closed.
  await page.locator('[data-ld-segs]').click();
  const pick = sheet(page, '녹음에서 구간 찾기');
  await pick.locator('label.ts-rec', {hasText:'19:05'}).click();
  await pick.locator('[data-close]').click();
  await expect(pick).toHaveCount(0);
  expect(await store(page)).toBe(before);
  // 2. 그만하기 while it listens: stops, says so, nothing ticked, nothing written; then closed. (The search is held
  // back 4 s here so the button can be reached before it finishes; it still runs for real.)
  await page.evaluate(() => { const run = window.__run = VZ.takeSegments.run; VZ.takeSegments.run = (pcm, items, o = {}) => new Promise((ok, no) => { o.signal?.addEventListener('abort', () => no(new DOMException('stop', 'AbortError'))); setTimeout(() => run(pcm, items, o).then(ok, no), 4000); }); });
  await page.locator('[data-ld-segs]').click();
  await pick.locator('label.ts-rec', {hasText:'19:05'}).click();
  await page.locator('[data-ts-go]').click();
  const s = sheet(page, '디렉션별 구간');
  await s.locator('[data-ts-stop]').click();
  await expect(s.locator('[data-ts-error]')).toContainText('그만했어요');
  await expect(page.locator('[data-ts-attach]')).toBeDisabled();
  await s.locator('[data-close]').click();
  expect(await store(page)).toBe(before);
  await page.evaluate(() => { VZ.takeSegments.run = window.__run; });
  // 3. Found, ticked by the person, 직접 정하기 → 취소, then closed without 붙이기.
  const s2 = await pickAndFind(page);
  await expect(page.locator('[data-ts-attach]')).toHaveText('붙이기 (0)');
  await rowOf(s2, 'pa').locator('[data-ts-tick]').check();
  await rowOf(s2, 'pd').locator('[data-ts-tick]').check();
  await expect(page.locator('[data-ts-attach]')).toHaveText('붙이기 (2)');
  await rowOf(s2, 'pa').locator('[data-ts-hand]').click();
  await rowOf(s2, 'pa').locator('[data-ts-edit-cancel]').click();
  await expect(rowOf(s2, 'pa').locator('[data-ts-editor]')).toHaveCount(0);
  await rowOf(s2, 'pa').locator('[data-ts-play]').click();
  await s2.locator('[data-close]').click();
  await expect(s2).toHaveCount(0);
  expect(await store(page)).toBe(before);
  expect(await mediaBytes(page)).toEqual(media0);
});

test('the rows sheet fits at 320 / 390 / 430 with 44px targets', async ({page}) => {
  await open(page, '#/lesson/L4');
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({width, height:844});
    const s = await pickAndFind(page);
    await rowOf(s, 'pb').locator('[data-ts-hand]').click();
    await targets(s.locator('button:visible, label.ts-tick'));
    await targets(page.locator('[data-ts-attach]'));
    // Inside the screen once the sheet has slid in; nothing scrolls sideways.
    await expect.poll(() => s.locator('[data-ts-row]').evaluateAll(x => x.filter(e => { const r = e.getBoundingClientRect(); return !(r.left >= -.5 && r.right <= innerWidth + .5 && e.scrollWidth - e.clientWidth <= 1); }).map(e => { const r = e.getBoundingClientRect(); const wide = [...e.querySelectorAll('*')].filter(c => c.getBoundingClientRect().right > r.right + .5).map(c => c.className + ':' + Math.round(c.getBoundingClientRect().right)); return e.dataset.tsRow + ' ' + Math.round(r.left) + '-' + Math.round(r.right) + ' sw' + (e.scrollWidth - e.clientWidth) + ' ' + wide.slice(0, 4).join(','); }))).toEqual([]);
    await noOverflow(page);
    await s.locator('[data-close]').click();
  }
});

test('compare and the 디렉션 card: a take with a section plays only it (and 반복 loops in it); a take without one plays whole', async ({page}) => {
  await open(page, '#/issue/' + encodeURIComponent('issue:I1'), {compare:true});
  const card = page.locator('[data-ba-takes]');
  // By time: the same day, the whole one (rec-quiet) before the section (rec-lesson 0:10–0:14).
  await expect(card.locator('[data-ba-list] [data-ba-sec]')).toHaveText(['0:10–0:14 · 5–6마디']);
  await expect(card.locator('[data-ba-list] [data-ba-take]').last().locator('[data-ba-sec]')).toHaveCount(1);
  await shot(page, '5-direction-card-sectioned');
  await page.evaluate(() => { location.hash = '#/issue/' + encodeURIComponent('issue:I1') + '/compare'; });
  const screen = page.locator('[data-ba-compare-screen]');
  await expect(screen.locator('[data-ba-side="b"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(screen.locator('[data-ba-side-when="b"]')).toContainText('0:10–0:14 · 5–6마디');
  await expect(screen.locator('[data-ba-side-when="a"]')).not.toContainText('–');
  const info = () => page.evaluate(() => { const p = document.querySelector('[data-ba-player]').baPlayer; return p && {id:p.item.id, t:p.el.currentTime, ready:p.el.readyState, loop:p.el.loop, section:p.section || null, loopSection:p.loopSection}; });
  // B (a section): from 10 s, stops near 14 s.
  await expect.poll(async () => (await info())?.ready).toBeGreaterThanOrEqual(1);
  expect(await info()).toMatchObject({id:'rec-lesson', section:{start:10, end:14}});
  await screen.locator('[data-ba-player] [data-play]').click();
  await shot(page, '6-compare-playing-section');
  const p = await played(page, '[data-ba-player]');
  expect(p.paused).toBe(true); expect(p.min).toBeGreaterThanOrEqual(9.85); expect(p.t).toBeGreaterThanOrEqual(13.65); expect(p.t).toBeLessThanOrEqual(14.25);
  // 반복: it goes back to 10 s instead of stopping (the element's own loop stays off: it would loop the whole file).
  await screen.locator('[data-ba-loop]').click();
  expect(await info()).toMatchObject({loop:false, loopSection:true});
  await screen.locator('[data-ba-player] [data-play]').click();
  const looped = await page.evaluate(async () => {
    const p = document.querySelector('[data-ba-player]').baPlayer, seen = [];
    const t0 = performance.now(); while (performance.now() - t0 < 6500) { await new Promise(r => setTimeout(r, 50)); seen.push(p.el.currentTime); }
    const out = {playing:!p.el.paused, min:Math.min(...seen), max:Math.max(...seen), back:seen.some((t, i) => i && t < seen[i - 1] - 2)}; p.pause(); return out;
  });
  expect(looped.playing).toBe(true); expect(looped.back).toBe(true); expect(looped.min).toBeGreaterThanOrEqual(9.85); expect(looped.max).toBeLessThanOrEqual(14.25);
  // Switching to A (whole): rec-quiet plays whole with the element's loop.
  await screen.locator('[data-ba-side="a"]').click();
  await expect.poll(async () => (await info()).id).toBe('rec-quiet');
  expect(await info()).toMatchObject({section:null, loop:true});
});

test('the song’s MR synced: a practice over it places each 디렉션 where the MR played its measures (MR로 맞춤), each time; the attach line too', async ({page}) => {
  await open(page, '#/lesson/L4', {mr:true});
  const before = await store(page);
  const s = await pickAndFind(page, '반주 연습');
  for (const [id, a, b, times] of [['pa', 2, 3, 2], ['pd', 4, 6, 1]]) {
    await expect(rowOf(s, id).locator('[data-ts-mark]')).toHaveAttribute('data-ts-mark', 'mr');
    await expect(rowOf(s, id).locator('[data-ts-mark]')).toHaveText('MR로 맞춤 · 들어 보고 골라요');
    await expect(rowOf(s, id).locator('[data-ts-tick]')).not.toBeChecked();
    const [x0, x1] = await secOf(s, id);
    expect(Math.abs(x0 - (OVER.truth[a][0].start - .5))).toBeLessThanOrEqual(.6);
    expect(Math.abs(x1 - (OVER.truth[b][0].end + .5))).toBeLessThanOrEqual(1.2);
    await expect(rowOf(s, id).locator('[data-ts-next]')).toHaveCount(times > 1 ? 1 : 0);
  }
  await rowOf(s, 'pa').locator('[data-ts-next]').click();
  const [y0] = await secOf(s, 'pa');
  expect(Math.abs(y0 - (OVER.truth[2][1].start - .5))).toBeLessThanOrEqual(.6); // the second time 2–3 was played
  // 13–14 was never played: not placed by the MR, and nothing inside the places the MR played other measures.
  await expect(rowOf(s, 'pb').locator('[data-ts-mark]')).not.toHaveAttribute('data-ts-mark', 'mr');
  if (await rowOf(s, 'pb').locator('[data-ts-play]').count()) {
    const [z0, z1] = await secOf(s, 'pb'), played = [[OVER.truth[2][0].start, OVER.truth[6][0].end], [OVER.truth[2][1].start, OVER.truth[3][1].end]];
    for (const [p0, p1] of played) expect(Math.max(0, Math.min(z1 - .5, p1) - Math.max(z0 + .5, p0))).toBeLessThanOrEqual(1.5);
  }
  await shot(page, '6-mr');
  expect(await store(page)).toBe(before);
  await page.keyboard.press('Escape');
  // The attach sheet's 구간 line on the same recording: 구간만 → the MR's place.
  await page.evaluate(() => VZ.media.list().then(list => VZ.issueTakes.attachSheet({media:list.find(x => x.id === 'rec-over')})));
  const sh = sheet(page, '이 녹음은 어떤 디렉션이에요?');
  await sh.locator('label.ba-issue', {hasText:'4–6마디 숨 처리'}).click();
  const line = sh.locator('[data-ts-line]');
  await line.locator('label.ts-seg-item', {hasText:'구간만'}).click();
  await expect(line.locator('[data-ts-mark]')).toHaveAttribute('data-ts-mark', 'mr', {timeout:60000});
  const [a0] = (await line.locator('[data-ts-sec]').textContent()).split(' · ')[0].split('–').map(x => { const [m, sec] = x.split(':'); return Number(m) * 60 + Number(sec); });
  expect(Math.abs(a0 - (OVER.truth[4][0].start - .5))).toBeLessThanOrEqual(.6);
  expect(await store(page)).toBe(before);
});

test('the 디렉션 card ▶ plays the section; the attach sheet’s 구간 line: 전체 by default, 구간만 finds a section (a guess), a short one 전체', async ({page}) => {
  await open(page, '#/issue/' + encodeURIComponent('issue:I1'), {compare:true});
  const card = page.locator('[data-ba-takes]');
  await card.locator('[data-ba-take]', {has:page.locator('[data-ba-sec]')}).locator('[data-ba-play]').click();
  const p = await played(page, '[data-ba-takes] [data-ba-take-player]:not([hidden])');
  if (p) { expect(p.start).toBe(10); expect(p.t).toBeLessThanOrEqual(14.25); expect(p.t).toBeGreaterThanOrEqual(13.65); }
  // The attach sheet for rec-lesson (≥ 40 s) on 2–3마디 첫 음 준비: 전체 by default (a found section is a guess, owner
  // 2026-12-09); 구간만 → the section found (a guess) and written with it.
  const before = await store(page), d0 = await db(page);
  await page.evaluate(() => VZ.media.list().then(list => VZ.issueTakes.attachSheet({media:list.find(x => x.id === 'rec-lesson'), lessonId:'L4'})));
  const s = sheet(page, '이 녹음은 어떤 디렉션이에요?');
  await s.locator('label.ba-issue', {hasText:'2–3마디 첫 음 준비'}).click();
  const line = s.locator('[data-ts-line]');
  await expect(line.locator('[name=ts-mode][value=whole]')).toBeChecked();
  await expect(line.locator('[data-ts-mark]')).toHaveCount(0);
  await line.locator('label.ts-seg-item', {hasText:'구간만'}).click();
  await expect(line.locator('[data-ts-mark]')).toHaveAttribute('data-ts-mark', 'good', {timeout:60000});
  await expect(line.locator('[data-ts-mark]')).toHaveText('추측 · 들어 보고 골라요');
  await expect(line.locator('.ts-acts .ts-act').first()).toHaveText('직접 정하기');
  const [a0, a1] = (await line.locator('[data-ts-sec]').textContent()).split(' · ')[0].split('–').map(x => { const [m, sec] = x.split(':'); return Number(m) * 60 + Number(sec); });
  const [t0, t1] = truth(2, 3);
  expect(Math.abs(a0 - (t0 - .5))).toBeLessThanOrEqual(1.01); expect(Math.abs(a1 - (t1 + .5))).toBeLessThanOrEqual(1.01);
  await targets(line.locator('button:visible'));
  expect(await store(page)).toBe(before);
  await page.locator('[data-ba-go]').click();
  await expect(s).toHaveCount(0);
  const d1 = await db(page), added = takes(d1).filter(t => !takes(d0).some(x => x.id === t.id));
  expect(added).toHaveLength(1);
  expect(added[0]).toMatchObject({mediaId:'rec-lesson', role:'take', measures:'2–3', segBy:'auto'});
  expect(added[0].start).toBeGreaterThanOrEqual(0); expect(added[0].end).toBeGreaterThan(added[0].start);
  // A short clip (rec-quiet, 20 s): 전체 by default; attached without a section.
  await page.evaluate(() => VZ.media.list().then(list => VZ.issueTakes.attachSheet({media:list.find(x => x.id === 'rec-quiet'), lessonId:'L4'})));
  const s2 = sheet(page, '이 녹음은 어떤 디렉션이에요?');
  await s2.locator('label.ba-issue', {hasText:'4–6마디 숨 처리'}).click();
  await expect(s2.locator('[name=ts-mode][value=whole]')).toBeChecked();
  await page.locator('[data-ba-go]').click();
  const d2 = await db(page), t2 = takes(d2).find(t => t.mediaId === 'rec-quiet' && t.issueId === 'issue:I3');
  expect(t2).toBeTruthy(); expect(t2.role).toBe('take'); expect('start' in t2 || 'end' in t2).toBe(false);
});
