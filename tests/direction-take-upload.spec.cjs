// 디렉션에 녹음 올리기 (owner 2026-12-08 "녹음된거 올릴수도 잇게"; app/lesson-day.js panel, app/issue-takes.js addSheet,
// app/views-more.js VZ.importSheet onSaved): the score viewer's 이 곡 디렉션 panel has [● 이 디렉션 녹음] [녹음 올리기]
// [악보에서 보기] on each row (44px, fitting at 320 / 390 / 430); 녹음 올리기 and the 디렉션 screen's 녹음 붙이기 open the
// same "이 디렉션에 녹음 붙이기" sheet: 앱에 있는 녹음에서 고르기 (this song's, newest first) or 파일에서 가져오기 (the
// existing one-file import: the song set, the date from the file's name, not the upload time), then the same attach sheet
// with this 디렉션 chosen (no 전 / 후 since 2026-12-08: the recording joins the 디렉션's list by time, or is marked 예시). Nothing is written before 가져오기 / 붙이기; every cancel writes nothing.
// The panel is opened through VZ.lessonDay.viewer on a stand-in viewer element (the real panel sheet and rows; no PDF).
// Invented data: the issues fixture's fake lessons, silent WAV files made here. No live account, cloud or network; the
// import parser (Mediabunny, from a CDN) is not loaded, so the import uses its own fallback — no real iPhone file picker.
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test, {approvedHome:true});
const {IM, at, rich, boot} = require('./helpers/issues-fixture.cjs');
const SHOTS = process.env.TU_SHOTS || '';
if (SHOTS) test.use({deviceScaleFactor:2});

test.afterEach(async ({page}) => expect(page.__errors || []).toEqual([]));
test.beforeEach(async ({context}) => {
  // Without a local parser copy the import worker would wait for the CDN; failing fast takes the import's own fallback.
  if (!process.env.VZ_MEDIABUNNY) await context.route('**/mediabunny@1.65.1/**', route => route.abort());
});
const db = page => page.evaluate(() => JSON.parse(JSON.stringify(VZ.db)));
const takes = d => (d.discoveries || []).filter(r => r.kind === 'take' && !(d.deleted?.discoveries || []).includes(r.id));
const planner = d => JSON.stringify([d.issues, d.discoveries, d.scoreAnnotations, d.lessons, d.assignments, d.deleted || {}]);
const sheet = (page, name) => page.getByRole('dialog', {name});
const shot = async (page, name) => { if (!SHOTS) return; await page.evaluate(() => document.querySelectorAll('.toast').forEach(t => t.remove())); await page.screenshot({path:SHOTS + '/' + name + '.png'}); };
const ms = (ymd, hm) => Date.parse(ymd + 'T' + hm + ':00+09:00');
const mediaIds = page => page.evaluate(async () => (await window.vzipReadMedia()).map(m => m.id).sort());
/** A silent mono WAV of `seconds` (8 kHz, 16 bit): real audio the browser can load, nothing anyone said. */
const wav = seconds => { const sr = 8000, n = sr * seconds, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); return b.toString('base64'); };
const REC = [
  {id:'rec-b', name:'레슨 녹음 19:12', source:'lesson', songId:'s1', created:ms('2026-11-28', '19:12'), recordedDate:'2026-11-28', durationSeconds:10},
  {id:'rec-a', name:'레슨 녹음 19:15', source:'lesson', songId:'s1', created:ms('2026-11-28', '19:15'), recordedDate:'2026-11-28', durationSeconds:20},
  {id:'rec-p', name:'This Is the Moment 12.3', source:'practice', songId:'s1', created:ms('2026-12-03', '21:00'), recordedDate:'2026-12-03', durationSeconds:15},
  {id:'rec-o', name:'지금 이 순간 12.4', source:'practice', songId:'s2', created:ms('2026-12-04', '21:00'), recordedDate:'2026-12-04', durationSeconds:12}];
/** rich() + a 디렉션 of s1 in no group yet ("후렴 끝 숨 처리", L4, 20–21마디) and I1's takes: rec-b (an OLD '전' row,
 * as the app before 2026-12-08 wrote it) and rec-a; example: rec-p as I1's 예시 "선생님 시범"; single: without rec-a. */
function data({example = false, single = false} = {}) {
  const d = rich();
  IM.addPoint(d, {text:'후렴 끝 숨 처리', lessonId:'L4', songId:'s1', measures:{from:20, to:21}}, {now:at('2026-11-28') + 50, uid:'p6'});
  let r = 0; const rand = () => (r += .21) % 1;
  IM.attachTake(d, {issueId:'issue:I1', mediaId:'rec-b', role:'take', date:'2026-11-28', lessonId:'L4'}, {now:at('2026-11-28') + 100, rand}).role = 'before';
  if (!single) IM.attachTake(d, {issueId:'issue:I1', mediaId:'rec-a', role:'take', date:'2026-11-28', lessonId:'L4'}, {now:at('2026-11-28') + 200, rand});
  if (example) IM.attachTake(d, {issueId:'issue:I1', mediaId:'rec-p', role:'example', date:'2026-12-03', note:'선생님 시범'}, {now:at('2026-12-03') + 300, rand});
  for (const k of ['scoreAnnotations', 'discoveries']) for (const row of d[k]) row.updatedAt ??= row.created || 1;
  return d;
}
async function open(page, hash = '#/home', opts = {}) {
  await boot(page, data(opts), {hash:'#/home'});
  await page.evaluate(async ([recs, audio]) => {
    const bytes = s => Uint8Array.from(atob(audio[s]), c => c.charCodeAt(0)).buffer;
    const idb = await new Promise((ok, no) => { const q = indexedDB.open('vocalzip_media_v1', 1); q.onupgradeneeded = () => q.result.createObjectStore('recordings', {keyPath:'id'}); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
    await new Promise((ok, no) => { const tx = idb.transaction('recordings', 'readwrite'); for (const m of recs) tx.objectStore('recordings').put({...m, type:'audio/wav', bytes:bytes(m.durationSeconds)}); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
    idb.close();
  }, [REC, Object.fromEntries([...new Set(REC.map(m => m.durationSeconds))].map(s => [s, wav(s)]))]);
  await page.evaluate(h => { location.hash = h; }, hash);
  await page.reload();
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => !!window.VZ?.issueTakes?.addSheet && !!window.VZ?.lessonDay)).toBe(true);
}
/** The score viewer's 디렉션 panel for s1, through VZ.lessonDay.viewer on a stand-in viewer (its sheet head only). */
async function openPanel(page) {
  await page.evaluate(() => {
    document.querySelector('[data-fake-viewer]')?.remove();
    const root = document.createElement('div'); root.dataset.fakeViewer = ''; root.innerHTML = '<header class="sheet-head"></header>';
    document.body.append(root);
    window.__viewer?.destroy(); window.__viewer = VZ.lessonDay.viewer({el:root, songId:'s1', scoreId:'score-x', reveal:() => true, audio:() => null, timing:() => null});
    root.querySelector('[data-ld-points]').click();
  });
  const panel = sheet(page, '이 곡 디렉션');
  await expect(panel.locator('[data-ld-pt]')).toHaveCount(4);
  return panel;
}
/** Hands a picked file to the sheet's file input (the phone's picker cannot be driven): name, length, modified time. */
const pick = (page, name, seconds, lastModified) => page.evaluate(([name, b64, lastModified]) => {
  const input = document.querySelector('[data-ba-add-file]');
  const dt = new DataTransfer(); dt.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name, {type:'audio/wav', lastModified}));
  input.files = dt.files; input.dispatchEvent(new Event('change', {bubbles:true}));
}, [name, wav(seconds), lastModified]);
const UPLOAD_TIME = Date.parse('2026-12-05T03:00:00Z'); // the fixed clock's "now": a file modified just before picking

test('panel: each row has ● 이 디렉션 녹음 · 녹음 올리기 · 악보에서 보기, 44px targets that fit at 320 / 390 / 430; opening writes nothing', async ({page}) => {
  await open(page, '#/song/s1');
  const before = await page.evaluate(() => localStorage.getItem('vocal-zip_mvp_v1'));
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({width, height:844});
    const panel = await openPanel(page);
    const row = panel.locator('[data-ld-pt="point:p6"]');
    await expect(row.locator('.ld-pt-acts > button')).toHaveText(['● 이 디렉션 녹음', '녹음 올리기', '악보에서 보기']);
    await expect(row.locator('[data-ld-rec]')).toHaveClass(/ld-rec/); // the main one
    await expect(row.locator('[data-ld-up]')).toHaveClass(/ld-act/); // secondary, like 악보에서 보기
    // A row with takes keeps ▶ 듣기 too.
    await expect(panel.locator('[data-ld-pt="point:p1"] .ld-pt-acts > button')).toHaveText(['● 이 디렉션 녹음', '녹음 올리기', '▶ 듣기', '악보에서 보기']);
    const boxes = await panel.locator('.ld-pt-acts > button').evaluateAll(bs => bs.map(b => { const r = b.getBoundingClientRect(), row = b.closest('.ld-pt').getBoundingClientRect(); return {h:r.height, w:r.width, inside:r.left >= row.left - .5 && r.right <= row.right + .5, text:b.textContent, wraps:b.scrollWidth > b.clientWidth + 1}; }));
    for (const b of boxes) { expect(b.h, width + ' ' + b.text).toBeGreaterThanOrEqual(44); expect(b.w).toBeGreaterThanOrEqual(44); expect(b.inside, width + ' ' + b.text).toBe(true); expect(b.wraps).toBe(false); }
    expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth)).toBeLessThanOrEqual(1);
    if (width === 390) await shot(page, 'panel-3-buttons');
    await page.evaluate(() => VZ.closeSheets());
  }
  expect(await page.evaluate(() => localStorage.getItem('vocal-zip_mvp_v1'))).toBe(before);
});

test('panel → 녹음 올리기 → 앱에 있는 녹음에서 고르기 → pick → 붙이기: attached to that 디렉션; existing takes, notes and the recording kept', async ({page}) => {
  await open(page, '#/song/s1');
  const panel = await openPanel(page);
  const d0 = await db(page), before = planner(d0), media0 = await mediaIds(page);
  await panel.locator('[data-ld-pt="point:p4"] [data-ld-up]').click(); // p4 is in I1 (고음에서 턱이 들림)
  const add = sheet(page, '이 디렉션에 녹음 붙이기');
  await expect(add.locator('.ba-add-for')).toContainText('‘고음에서 턱이 들림’');
  await expect(add.locator('.ba-choice-text strong')).toHaveText(['앱에 있는 녹음에서 고르기', '파일에서 가져오기']);
  await expect(add.locator('[data-ba-add-file]')).toHaveAttribute('accept', 'audio/*,video/*,.m4a,.mp3,.wav,.aac,.caf,.mov,.mp4');
  for (const el of await add.locator('.ba-choice').all()) expect((await el.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await shot(page, 'choice-sheet');
  expect(planner(await db(page))).toBe(before);
  await add.locator('[data-ba-add-app]').click();
  const list = sheet(page, '녹음 붙이기');
  // This song's recordings, newest first, with date and length; the attached ones marked.
  expect(await list.locator('[data-ba-pick-media]').evaluateAll(b => b.map(x => x.dataset.baPickMedia))).toEqual(['rec-p', 'rec-a', 'rec-b']);
  await expect(list.locator('[data-ba-pick-media="rec-p"] .item-sub')).toContainText('0:15');
  await expect(list.locator('[data-ba-pick-media="rec-b"] .badge')).toHaveText('붙음');
  await list.locator('[data-ba-pick-media="rec-p"]').click();
  const s = sheet(page, '이 녹음은 어떤 디렉션이에요?');
  await expect(s.locator('label.ba-issue', {hasText:'고음에서 턱이 들림'}).locator('input')).toBeChecked();
  await expect(s.locator('[name=ba-role]')).toHaveCount(0);
  await expect(s.locator('[name=ba-example]')).not.toBeChecked();
  expect(planner(await db(page))).toBe(before);
  await s.locator('[data-ba-go]').click();
  await expect(s).toHaveCount(0);
  const d1 = await db(page), t = takes(d1);
  expect(t).toHaveLength(3);
  for (const old of takes(d0)) expect(t.find(x => x.id === old.id)).toEqual(old); // the earlier takes, untouched
  expect(t.find(x => x.mediaId === 'rec-p')).toMatchObject({kind:'take', issueId:'issue:I1', role:'take', date:'2026-12-03'});
  expect(JSON.stringify([d1.issues, d1.scoreAnnotations, d1.lessons, d1.assignments])).toBe(JSON.stringify([d0.issues, d0.scoreAnnotations, d0.lessons, d0.assignments]));
  expect(d1.discoveries.filter(r => r.kind === 'trial')).toEqual(d0.discoveries.filter(r => r.kind === 'trial'));
  expect(await mediaIds(page)).toEqual(media0);
  // The panel underneath is still open and counts the new one (the old 전 row counts as an ordinary recording).
  await expect(panel.locator('[data-ld-pt="point:p4"] .ld-pt-meta')).toContainText('녹음 3');
  await expect(panel.locator('[data-ld-pt="point:p4"] .ld-pt-meta')).not.toContainText(/전|후/);
});

test('panel → 녹음 올리기 → 파일에서 가져오기 (WAV): a recording of this song dated by its file name, not the upload time → on a 디렉션 not grouped yet', async ({page}) => {
  test.setTimeout(90000);
  await open(page, '#/song/s1');
  const panel = await openPanel(page);
  const d0 = await db(page), media0 = await mediaIds(page);
  await panel.locator('[data-ld-pt="point:p6"] [data-ld-up]').click();
  const add = sheet(page, '이 디렉션에 녹음 붙이기');
  await expect(add.locator('.ba-add-for')).toContainText('‘후렴 끝 숨 처리’');
  await pick(page, '2026-11-30_19-20-05.wav', 26, UPLOAD_TIME);
  const imp = sheet(page, '파일 가져오기');
  await expect(imp.locator('[data-song]')).toHaveValue('s1');
  await expect(imp.locator('[data-date]')).toHaveValue('2026-11-30');
  await expect(imp.locator('.up-date em')).toHaveText('파일명에서 인식');
  expect(planner(await db(page))).toBe(planner(d0));
  expect(await mediaIds(page)).toEqual(media0); // nothing saved before 가져오기
  await page.locator('.sheet-foot [data-start]').click();
  const s = sheet(page, '이 녹음은 어떤 디렉션이에요?');
  await expect(s).toBeVisible({timeout:45000});
  await expect(imp).toHaveCount(0);
  await expect(s.locator('[data-ba-intro]')).toContainText('가져온 녹음');
  await expect(s.locator('[data-ba-intro]')).toContainText('파일 이름의 날짜');
  await expect(s.locator('label.ba-issue', {hasText:'후렴 끝 숨 처리'}).locator('input')).toBeChecked();
  await shot(page, 'before-after-step-after-file-import');
  const media1 = await page.evaluate(async () => (await window.vzipReadMedia()).map(({blob, bytes, ...m}) => m));
  const added = media1.filter(m => !media0.includes(m.id));
  expect(added).toHaveLength(1);
  expect(added[0]).toMatchObject({songId:'s1', source:'import', recordedDate:'2026-11-30', dateSource:'filename', originalFilename:'2026-11-30_19-20-05.wav'});
  expect(added[0].created).toBe(new Date(2026, 10, 30, 19, 20, 5).getTime());
  expect(planner(await db(page))).toBe(planner(d0)); // the recording only, no label yet
  await s.locator('[data-ba-go]').click();
  await expect(s).toHaveCount(0);
  const d1 = await db(page), p6 = d1.scoreAnnotations.find(p => p.id === 'point:p6'), group = d1.issues.find(r => r.id === p6.issueId);
  expect(group).toMatchObject({kind:'issue', title:'후렴 끝 숨 처리'}); // its one-point group, made on 붙이기
  const t = takes(d1).filter(x => !takes(d0).some(o => o.id === x.id));
  expect(t).toHaveLength(1);
  expect(t[0]).toMatchObject({issueId:group.id, mediaId:added[0].id, role:'take', date:'2026-11-30'});
  for (const old of takes(d0)) expect(takes(d1).find(x => x.id === old.id)).toEqual(old);
  expect(d1.scoreAnnotations.filter(p => p.id !== 'point:p6')).toEqual(d0.scoreAnnotations.filter(p => p.id !== 'point:p6'));
  const {issueId, updated, updatedAt, ...rest} = p6, {updated:u0, updatedAt:a0, ...old} = d0.scoreAnnotations.find(p => p.id === 'point:p6');
  expect(rest).toEqual(old);
  await expect(panel.locator('[data-ld-pt="point:p6"] .ld-pt-meta')).toContainText('녹음 1');
});

test('cancelling at each step writes nothing: the choice sheet, the list, the attach sheet, the import sheet, a short clip; after an import 나중에 할게요 adds no label', async ({page}) => {
  test.setTimeout(90000);
  await open(page, '#/song/s1');
  const panel = await openPanel(page);
  const stored = () => page.evaluate(() => localStorage.getItem('vocal-zip_mvp_v1'));
  const before = await stored(), media0 = await mediaIds(page);
  const add = sheet(page, '이 디렉션에 녹음 붙이기'), list = sheet(page, '녹음 붙이기'), s = sheet(page, '이 녹음은 어떤 디렉션이에요?'), imp = sheet(page, '파일 가져오기');
  const up = () => panel.locator('[data-ld-pt="point:p6"] [data-ld-up]').click();
  // 1. the choice sheet, closed
  await up(); await add.locator('[data-close]').click(); await expect(add).toHaveCount(0);
  // 2. the recordings list, closed
  await up(); await add.locator('[data-ba-add-app]').click(); await list.locator('[data-close]').click(); await expect(list).toHaveCount(0);
  // 3. the attach sheet: 나중에 할게요 (after ticking 예시로 표시 — still nothing)
  await up(); await add.locator('[data-ba-add-app]').click(); await list.locator('[data-ba-pick-media="rec-p"]').click();
  await s.locator('[name=ba-example]').check(); await s.locator('[data-ba-later]').click(); await expect(s).toHaveCount(0);
  // 4. the import sheet: 취소 before 가져오기
  await up(); await pick(page, '2026-11-30_19-20-05.wav', 26, UPLOAD_TIME); await imp.locator('[data-cancel]').click(); await expect(imp).toHaveCount(0);
  // 5. a 3-second clip (owner 2026-12-08: "짧은 것도 받게"): taken here, then 취소 before 가져오기
  await up(); await pick(page, '2026-11-30_19-40-00.wav', 3, UPLOAD_TIME);
  await expect(imp.locator('.up-row.failed')).toHaveCount(0);
  await expect(page.locator('.sheet-foot [data-start]')).toBeEnabled();
  await imp.locator('[data-cancel]').click(); await expect(imp).toHaveCount(0);
  expect(await stored()).toBe(before);
  expect(await mediaIds(page)).toEqual(media0);
  // 6. an import that saved its recording, then 나중에 할게요: the recording stays (a normal recording of this song), no label.
  const d0 = await db(page);
  await up(); await pick(page, '2026-11-30_19-20-05.wav', 26, UPLOAD_TIME); await page.locator('.sheet-foot [data-start]').click();
  await expect(s).toBeVisible({timeout:45000});
  await s.locator('[data-ba-later]').click(); await expect(s).toHaveCount(0);
  expect(planner(await db(page))).toBe(planner(d0));
  expect((await mediaIds(page)).length).toBe(media0.length + 1);
});

test('#/issue/<id>: 녹음 올리기 opens the same sheet — 앱에 있는 녹음 and 파일에서 가져오기 both join the list by time', async ({page}) => {
  test.setTimeout(90000);
  await open(page, '#/issue/' + encodeURIComponent('issue:I1'));
  const card = page.locator('[data-ba-takes]');
  await expect(card.locator('.ba-take')).toHaveCount(2);
  const d0 = await db(page), before = planner(d0);
  const add = sheet(page, '이 디렉션에 녹음 붙이기'), s = sheet(page, '이 녹음은 어떤 디렉션이에요?');
  await card.locator('[data-ba-pick]').click();
  await expect(add.locator('.ba-add-for')).toContainText('‘고음에서 턱이 들림’');
  await expect(add.locator('.ba-add-for small')).toHaveText('This Is the Moment');
  expect(planner(await db(page))).toBe(before);
  await add.locator('[data-ba-add-app]').click();
  await sheet(page, '녹음 붙이기').locator('[data-ba-pick-media="rec-p"]').click();
  await expect(s.locator('label.ba-issue', {hasText:'고음에서 턱이 들림'}).locator('input')).toBeChecked();
  await s.locator('[data-ba-go]').click();
  await expect(card.locator('[data-ba-list] .ba-take-main strong')).toHaveText([/^11\/28 \d\d:12 · 레슨$/, /^11\/28 \d\d:15 · 레슨$/, /^12\/3 \d\d:00 · 연습$/]);
  // 파일에서 가져오기
  await card.locator('[data-ba-pick]').click();
  await pick(page, '2026-11-21_20-05-00.wav', 26, UPLOAD_TIME);
  const imp = sheet(page, '파일 가져오기');
  await expect(imp.locator('[data-song]')).toHaveValue('s1');
  await page.locator('.sheet-foot [data-start]').click();
  await expect(s).toBeVisible({timeout:45000});
  await expect(s.locator('label.ba-issue', {hasText:'고음에서 턱이 들림'}).locator('input')).toBeChecked();
  await s.locator('[data-ba-go]').click();
  await expect(card.locator('.ba-take')).toHaveCount(4);
  // By time: the file dated 11/21 comes first.
  await expect(card.locator('[data-ba-list] .ba-take-main strong').first()).toHaveText(/^11\/21 /);
  const d1 = await db(page), added = takes(d1).filter(x => !takes(d0).some(o => o.id === x.id));
  expect(added.map(x => [x.issueId, x.role, x.date])).toEqual([['issue:I1', 'take', '2026-12-03'], ['issue:I1', 'take', '2026-11-21']]);
  const m = await page.evaluate(id => window.vzipReadMedia().then(all => { const x = all.find(r => r.id === id); return {songId:x.songId, recordedDate:x.recordedDate, source:x.source}; }), added[1].mediaId);
  expect(m).toEqual({songId:'s1', recordedDate:'2026-11-21', source:'import'});
  expect(JSON.stringify([d1.issues, d1.scoreAnnotations])).toBe(JSON.stringify([d0.issues, d0.scoreAnnotations]));
});

// ---------- 예시 (owner 2026-12-08 "예시칸 전후에서 더하는거!"; kept when 전·후 went) and 올리기 everywhere ("다 업로드 가능하게") ----------
const player = page => page.evaluate(() => { const p = document.querySelector('[data-ba-player]')?.baPlayer; return p && {id:p.item.id, t:p.el.currentTime, ready:p.el.readyState}; });
const at10 = (page, id) => expect.poll(async () => { const p = await player(page); return p && p.id === id && p.ready >= 1 ? Math.round(p.t * 10) / 10 : -1; });

test('예시: attached with "선생님 시범" from the 디렉션 screen; the card shows it in its own group with ▶; the row chip reads 녹음 2개 · 예시 1개', async ({page}) => {
  await open(page, '#/issue/' + encodeURIComponent('issue:I1'));
  const card = page.locator('[data-ba-takes]');
  await expect(card.locator('[data-ba-pick]')).toHaveText('녹음 올리기');
  const d0 = await db(page);
  await card.locator('[data-ba-pick]').click();
  await sheet(page, '이 디렉션에 녹음 붙이기').locator('[data-ba-add-app]').click();
  await sheet(page, '녹음 붙이기').locator('[data-ba-pick-media="rec-p"]').click();
  const s = sheet(page, '이 녹음은 어떤 디렉션이에요?');
  await expect(s.locator('[name=ba-example]')).not.toBeChecked();
  await expect(s.locator('[data-ba-example]')).toBeHidden();
  await s.locator('[name=ba-example]').check();
  await expect(s.locator('[data-ba-note-chip]')).toHaveText(['선생님 시범', '잘 된 예', '피할 예']);
  await s.locator('[data-ba-note-chip="선생님 시범"]').click();
  await expect(s.locator('[name=ba-note]')).toHaveValue('선생님 시범');
  await expect(s.locator('[data-ba-note-chip="선생님 시범"]')).toHaveAttribute('aria-pressed', 'true');
  for (const el of await s.locator('.ba-example-toggle, [data-ba-note-chip]').all()) expect((await el.boundingBox()).height).toBeGreaterThanOrEqual(44);
  expect(planner(await db(page))).toBe(planner(d0));
  await shot(page, 'attach-sheet-3-choices');
  await s.locator('[data-ba-go]').click();
  await expect(s).toHaveCount(0);
  const d1 = await db(page), t = takes(d1).filter(x => !takes(d0).some(o => o.id === x.id));
  expect(t.map(x => [x.issueId, x.mediaId, x.role, x.note, x.date])).toEqual([['issue:I1', 'rec-p', 'example', '선생님 시범', '2026-12-03']]);
  for (const old of takes(d0)) expect(takes(d1).find(x => x.id === old.id)).toEqual(old);
  // The card: the list by time, then the 예시 group with its note and ▶.
  await expect(card.locator('h3')).toHaveText('녹음 기록');
  await expect(card.locator('[data-ba-list] .ba-take-main strong')).toHaveText([/^11\/28 \d\d:12 · 레슨$/, /^11\/28 \d\d:15 · 레슨$/]);
  await expect(card.locator('[data-ba-example-head]')).toContainText('예시');
  await expect(card.locator('[data-ba-examples] [data-ba-note]')).toHaveText('선생님 시범 · 12/3 연습');
  await card.locator('[data-ba-examples] [data-ba-play]').click();
  await expect(card.locator('[data-ba-examples] [data-ba-take-player] .player')).toBeVisible();
  await card.locator('[data-ba-examples] [data-ba-play]').click();
  await expect(card.locator('[data-ba-compare]')).toContainText('두 개 비교 듣기');
  await shot(page, 'issue-card-with-example');
  // The 디렉션 row on the lesson screen (one lesson screen since 2026-12-10: the row itself counts them and has ▶ 듣기;
  // 두 개 비교 is on the 디렉션 page); the panel row says the same.
  await page.evaluate(() => { location.hash = '#/lesson/L4'; });
  await expect(page.locator('[data-lesson-wrap] [data-ld-pt="point:p4"] .ld-pt-meta')).toContainText('녹음 2 · 예시 1');
  await expect(page.locator('[data-lesson-wrap] [data-ld-pt="point:p4"] [data-ld-play]')).toHaveText('▶ 듣기');
  await page.evaluate(() => { location.hash = '#/song/s1'; });
  const panel = await openPanel(page);
  await expect(panel.locator('[data-ld-pt="point:p4"] .ld-pt-meta')).toContainText('녹음 2 · 예시 1');
});

test('compare: A and B are the oldest and newest of my own recordings; a 예시 can be picked for either, at the same relative position; no verdict', async ({page}) => {
  await open(page, '#/issue/' + encodeURIComponent('issue:I1') + '/compare', {example:true});
  const screen = page.locator('[data-ba-compare-screen]');
  await expect(screen.locator('[data-ba-side]')).toHaveCount(2);
  await expect(screen.locator('[data-ba-side] strong')).toHaveText(['A', 'B']);
  await expect(screen.locator('[data-ba-side="b"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(screen.locator('[data-ba-choose="b"] option')).toHaveCount(3);
  await expect.poll(async () => (await player(page))?.id).toBe('rec-a');
  const d0 = await db(page);
  // B → the 예시: the player follows (B is the one playing).
  const ex = takes(d0).find(t => t.role === 'example').id;
  await screen.locator('[data-ba-choose="b"]').selectOption(ex);
  await expect(screen.locator('[data-ba-side-when="b"]')).toHaveText(/^예시 · 선생님 시범 · 12\/3 \d\d:00 · 연습$/);
  await expect.poll(async () => (await player(page))?.ready >= 1 && (await player(page)).id).toBe('rec-p');
  // rec-p (예시, 15 s) at 7.5 s → rec-b (A, 10 s) at 5 s.
  await page.evaluate(() => { document.querySelector('[data-ba-player]').baPlayer.seek(7.5); });
  await screen.locator('[data-ba-side="a"]').click();
  await at10(page, 'rec-b').toBe(5);
  await expect(screen.locator('[data-ba-ref]')).toHaveCount(1);
  await expect(screen.locator('[data-ba-verdict-card], [data-ba-verdict]')).toHaveCount(0);
  expect(planner(await db(page))).toBe(planner(d0));
  expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth)).toBeLessThanOrEqual(1);
  for (const el of await screen.locator('[data-ba-side], [data-ba-choose]').all()) expect((await el.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await shot(page, 'compare-a-b');
});

test('compare with one recording and one 예시: those two compare', async ({page}) => {
  await open(page, '#/issue/' + encodeURIComponent('issue:I1') + '/compare', {example:true, single:true});
  const screen = page.locator('[data-ba-compare-screen]');
  await expect(screen.locator('[data-ba-cmp-missing]')).toHaveCount(0);
  await expect(screen.locator('[data-ba-side-when="a"]')).toHaveText(/^11\/28 \d\d:12 · 레슨$/);
  await expect(screen.locator('[data-ba-side-when="b"]')).toHaveText(/^예시 · 선생님 시범 · 12\/3 \d\d:00 · 연습$/);
  await expect.poll(async () => (await player(page))?.ready).toBeGreaterThanOrEqual(1);
  await page.evaluate(() => { document.querySelector('[data-ba-player]').baPlayer.seek(7.5); });
  await screen.locator('[data-ba-side="a"]').click();
  await at10(page, 'rec-b').toBe(5);
});

test('compare with one recording: 녹음 올리기 opens the same sheet; a file joins the list and the screen compares', async ({page}) => {
  test.setTimeout(90000);
  await open(page, '#/issue/' + encodeURIComponent('issue:I1') + '/compare', {single:true});
  const screen = page.locator('[data-ba-compare-screen]');
  await expect(screen.locator('[data-ba-cmp-missing]')).toHaveText('비교하려면 녹음이 두 개 있어야 해요. 지금은 1개예요.');
  await expect(screen.locator('[data-ba-cmp-up]')).toHaveText(['녹음 올리기']);
  await shot(page, 'compare-missing-upload');
  const d0 = await db(page);
  await screen.locator('[data-ba-cmp-up]').click();
  const add = sheet(page, '이 디렉션에 녹음 붙이기');
  await expect(add.locator('[data-ba-add]')).not.toHaveAttribute('data-ba-add-role', /./);
  await pick(page, '2026-12-04_21-10-00.wav', 26, UPLOAD_TIME);
  await page.locator('.sheet-foot [data-start]').click();
  const s = sheet(page, '이 녹음은 어떤 디렉션이에요?');
  await expect(s).toBeVisible({timeout:45000});
  await expect(s.locator('[name=ba-example]')).not.toBeChecked();
  await expect(s.locator('label.ba-issue', {hasText:'고음에서 턱이 들림'}).locator('input')).toBeChecked();
  expect(planner(await db(page))).toBe(planner(d0));
  await s.locator('[data-ba-go]').click();
  await expect(screen.locator('[data-ba-side]')).toHaveCount(2);
  const t = takes(await db(page)).filter(x => !takes(d0).some(o => o.id === x.id));
  expect(t.map(x => [x.issueId, x.role, x.date])).toEqual([['issue:I1', 'take', '2026-12-04']]);
  // addSheet with role 'example' opens the attach sheet with 예시로 표시 on (the person can still change it).
  await page.evaluate(() => VZ.issueTakes.addSheet({target:'issue:I1', songId:'s1', role:'example'}));
  await sheet(page, '이 디렉션에 녹음 붙이기').locator('[data-ba-add-app]').click();
  await expect(sheet(page, '녹음 붙이기').locator('[data-ba-pick-media="rec-o"]')).toHaveCount(0); // another song's recording is not listed
  await sheet(page, '녹음 붙이기').locator('[data-ba-pick-media="rec-p"]').click();
  await expect(s.locator('[name=ba-example]')).toBeChecked();
  await s.locator('[data-ba-later]').click();
});

test('레슨 정리: each 디렉션 row has a calm [올리기] icon button (44px, fits at 320 / 390 / 430) that opens the same sheet', async ({page}) => {
  await open(page, '#/lesson/L4');
  const wrap = page.locator('[data-lesson-wrap]');
  const before = await page.evaluate(() => localStorage.getItem('vocal-zip_mvp_v1'));
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({width, height:844});
    const up = wrap.locator('[data-ld-pt="point:p6"] [data-ld-up]');
    await expect(up).toHaveText('올리기');
    await expect(up).toHaveAttribute('aria-label', '녹음 올리기 · 후렴 끝 숨 처리');
    await expect(up.locator('i.ph-upload-simple')).toHaveCount(1);
    const boxes = await wrap.locator('[data-ld-pt] .ld-pt-acts > [data-ld-up]').evaluateAll(bs => bs.map(b => { const r = b.getBoundingClientRect(), row = b.closest('.ld-pt').getBoundingClientRect(); return {h:r.height, w:r.width, inside:r.left >= row.left - .5 && r.right <= row.right + .5}; }));
    expect(boxes.length).toBeGreaterThan(1);
    for (const b of boxes) { expect(b.h).toBeGreaterThanOrEqual(44); expect(b.w).toBeGreaterThanOrEqual(44); expect(b.inside).toBe(true); }
    expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth)).toBeLessThanOrEqual(1);
    if (width === 390) { await up.scrollIntoViewIfNeeded(); await shot(page, 'lesson-wrap-upload'); }
  }
  expect(await page.evaluate(() => localStorage.getItem('vocal-zip_mvp_v1'))).toBe(before);
  await wrap.locator('[data-ld-pt="point:p6"] [data-ld-up]').click();
  const add = sheet(page, '이 디렉션에 녹음 붙이기');
  await expect(add.locator('.ba-add-for strong')).toHaveText('‘후렴 끝 숨 처리’');
  await add.locator('[data-ba-add-app]').click();
  await sheet(page, '녹음 붙이기').locator('[data-ba-pick-media="rec-p"]').click();
  const s = sheet(page, '이 녹음은 어떤 디렉션이에요?');
  await s.locator('[data-ba-go]').click();
  await expect(wrap.locator('[data-ld-pt="point:p6"] .ld-pt-meta')).toContainText('녹음 1');
});

// Owner 2026-12-08: "짧은 것도 받게 풀어". A 디렉션's 녹음 올리기 takes clips under 25 s (a teacher's demonstration);
// the ordinary 파일 가져오기 keeps its 25-second rule.
test('a 4-second clip goes in through 녹음 올리기 as 예시; the ordinary import still leaves it out', async ({page}) => {
  test.setTimeout(90000);
  await open(page, '#/song/s1');
  const panel = await openPanel(page);
  const media0 = await mediaIds(page), d0 = await db(page);
  await panel.locator('[data-ld-pt="point:p6"] [data-ld-up]').click();
  await pick(page, '2026-11-30_19-45-00.wav', 4, UPLOAD_TIME);
  const imp = sheet(page, '파일 가져오기');
  await expect(imp.locator('.up-row.failed')).toHaveCount(0);
  await expect(imp).toContainText('1초 미만 파일은 제외해요');
  await page.locator('.sheet-foot [data-start]').click();
  const s = sheet(page, '이 녹음은 어떤 디렉션이에요?');
  await expect(s).toBeVisible({timeout:45000});
  await s.locator('[name=ba-example]').check();
  await s.locator('[data-ba-go]').click(); await expect(s).toHaveCount(0);
  const added = (await mediaIds(page)).filter(id => !media0.includes(id));
  expect(added).toHaveLength(1);
  const t = takes(await db(page)).filter(x => !takes(d0).some(o => o.id === x.id));
  expect(t).toHaveLength(1); expect(t[0]).toMatchObject({mediaId:added[0], role:'example'});
  // The ordinary import sheet (no minSeconds) still refuses it.
  await page.evaluate(() => { document.querySelectorAll('.sheet [data-close]').forEach(b => b.click()); });
  await page.evaluate(() => { window.VZ.importSheet({songId:'s1'}); });
  const plain = sheet(page, '파일 가져오기');
  await plain.locator('[data-file]').first().setInputFiles({name:'2026-11-30_19-50-00.wav', mimeType:'audio/wav', buffer:Buffer.from(wav(4).split(',').pop(), 'base64')});
  await expect(plain.locator('.up-row.failed')).toContainText('25초 미만');
});
