// 레슨 지적 전·후 녹음 (app/issue-takes.js, app/issue-model.js kind 'take'): labels on a lesson's recordings, the attach
// sheet (전 / 후 always chosen by the person), the offer after a lesson recording (나중에 할게요 writes nothing), the
// 전·후 녹음 card on 문제 상세, the compare screen (same relative position on 전 ↔ 후, the reference value only from saved
// results, 내 귀로는? → the take and, with a solution, a trial), deleting a problem (takes go, recordings stay) and a gone
// recording. Invented data: silent WAV files made here, the issues fixture's fake lessons. No live account or network.
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test, {approvedHome:true});
const {IM, at, rich, boot} = require('./helpers/issues-fixture.cjs');

test.afterEach(async ({page}) => expect(page.__errors || []).toEqual([]));
const to = (page, hash) => page.evaluate(h => { location.hash = h; }, hash);
const db = page => page.evaluate(() => JSON.parse(JSON.stringify(VZ.db)));
const takes = d => (d.discoveries || []).filter(r => r.kind === 'take' && !(d.deleted?.discoveries || []).includes(r.id));
const planner = d => JSON.stringify([d.issues, d.discoveries, d.scoreAnnotations, d.deleted?.discoveries || [], d.deleted?.issues || []]);
const sheet = (page, name) => page.getByRole('dialog', {name});
const ms = (ymd, hm) => Date.parse(ymd + 'T' + hm + ':00+09:00');
/** A silent mono WAV of `seconds` (8 kHz, 16 bit): real audio the browser can load, nothing anyone said. */
const wav = seconds => { const sr = 8000, n = sr * seconds, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); return b.toString('base64'); };
const REC = [
  {id:'rec-b', name:'레슨 녹음 19:12', source:'lesson', songId:'s1', created:ms('2026-11-28', '19:12'), recordedDate:'2026-11-28', durationSeconds:10},
  {id:'rec-a', name:'레슨 녹음 19:15', source:'lesson', songId:'s1', created:ms('2026-11-28', '19:15'), recordedDate:'2026-11-28', durationSeconds:20},
  {id:'rec-c', name:'레슨 녹음 19:34', source:'lesson', songId:'s1', created:ms('2026-11-28', '19:34'), recordedDate:'2026-11-28', durationSeconds:6},
  {id:'rec-p', name:'This Is the Moment 12.3', source:'practice', songId:'s1', created:ms('2026-12-03', '21:00'), recordedDate:'2026-12-03', durationSeconds:15}];
/** rich() (issues fixture) + L4's three lesson clips; with takes: rec-b 전, rec-a 후 of I1 (the problem of L4's p4). */
function data({withTakes = false, analysis = null} = {}) {
  const d = rich();
  d.lessons.find(l => l.id === 'L4').recordings = [{id:'rec-b', note:''}, {id:'rec-a', note:''}, {id:'rec-c', note:''}];
  if (withTakes) {
    let r = 0; const rand = () => (r += .21) % 1;
    IM.attachTake(d, {issueId:'issue:I1', mediaId:'rec-b', role:'before', date:'2026-11-28', lessonId:'L4'}, {now:at('2026-11-28') + 100, rand});
    IM.attachTake(d, {issueId:'issue:I1', mediaId:'rec-a', role:'after', date:'2026-11-28', lessonId:'L4'}, {now:at('2026-11-28') + 200, rand});
  }
  return d;
}
async function open(page, value, hash, {recs = REC, analysis = {}} = {}) {
  await boot(page, value, {hash:'#/home'});
  await page.evaluate(async ([recs, audio, analysis]) => {
    const bytes = s => Uint8Array.from(atob(audio[s]), c => c.charCodeAt(0)).buffer;
    const idb = await new Promise((ok, no) => { const q = indexedDB.open('vocalzip_media_v1', 1); q.onupgradeneeded = () => q.result.createObjectStore('recordings', {keyPath:'id'}); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
    await new Promise((ok, no) => { const tx = idb.transaction('recordings', 'readwrite'); for (const m of recs) tx.objectStore('recordings').put({...m, type:'audio/wav', bytes:bytes(m.durationSeconds), ...(analysis[m.id] ? {analysis:analysis[m.id]} : {})}); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
    idb.close();
  }, [recs, Object.fromEntries([...new Set(recs.map(m => m.durationSeconds))].map(s => [s, wav(s)])), analysis]);
  await page.evaluate(h => { location.hash = h; }, hash);
  await page.reload();
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => !!window.VZ?.issueTakes)).toBe(true);
}
const recRow = (page, id) => page.locator('[data-recs] [data-media="' + id + '"]');
async function noOverflow(page) {
  const r = await page.evaluate(() => {
    const all = [...document.querySelectorAll('#view *,.sheet *')];
    return {wide:Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth, over:all.filter(e => { const b = e.getBoundingClientRect(); return b.width && b.right > innerWidth + 1 && !e.closest('svg'); }).map(e => e.className || e.tagName).slice(0, 5)};
  });
  expect(r.wide).toBeLessThanOrEqual(1); expect(r.over).toEqual([]);
}
async function targets(locator, min = 44) {
  for (const el of await locator.all()) {
    if (!await el.isVisible()) continue;
    const b = await el.boundingBox();
    expect(b.height, await el.evaluate(e => e.outerHTML.slice(0, 80))).toBeGreaterThanOrEqual(min - .1); expect(b.width).toBeGreaterThanOrEqual(min - .1);
  }
}

test('lesson screen: attach a clip as 전, change it to 후, detach — the recording stays in IndexedDB and in the list', async ({page}) => {
  await open(page, data(), '#/lesson/L4');
  await expect(recRow(page, 'rec-c').locator('[data-ba-rec-go]')).toHaveText('지적에 붙이기');
  const before = planner(await db(page));
  await recRow(page, 'rec-c').locator('[data-ba-rec-go]').click();
  const s = sheet(page, '이 녹음은 어떤 지적이에요?');
  await expect(s).toBeVisible();
  expect(planner(await db(page))).toBe(before); // opening the sheet writes nothing
  // This lesson's problem first, then its point not grouped yet, then + 새 지적 적기; nothing guessed for 전 / 후.
  await expect(s.locator('.ba-issue-text strong').first()).toHaveText('고음에서 턱이 들림');
  await expect(s.locator('.ba-issue')).toContainText(['고음에서 턱이 들림', '숨이 부족해 프레이즈 끝이 흔들림']);
  await expect(s.locator('[data-ba-new]')).toContainText('+ 새 지적 적기');
  await expect(s.locator('[name=ba-role]:checked')).toHaveCount(0);
  await expect(s.locator('.ba-seg-item')).toHaveText(['전 · 지적받기 전', '후 · 고친 뒤']);
  await expect(s.locator('.ba-note')).toContainText('녹음 파일은 그대로예요. 어느 지적의 전·후인지 표시만 붙여요.');
  await s.locator('label.ba-issue', {hasText:'고음에서 턱이 들림'}).click();
  await s.locator('[data-ba-go]').click();
  await expect(page.locator('.toast').last()).toContainText('전인지 후인지 골라 주세요');
  expect(takes(await db(page))).toHaveLength(0);
  await s.locator('.ba-seg-item.before').click();
  await s.locator('[data-ba-go]').click();
  await expect(s).toHaveCount(0);
  let d = await db(page), t = takes(d);
  expect(t).toHaveLength(1);
  expect(t[0]).toMatchObject({kind:'take', issueId:'issue:I1', mediaId:'rec-c', role:'before', date:'2026-11-28', lessonId:'L4'});
  expect(t[0].id).toMatch(/^take:issue:I1:/);
  await expect(recRow(page, 'rec-c').locator('.ba-tag')).toHaveText(/전\s*고음에서 턱이 들림/);
  await expect(recRow(page, 'rec-c').locator('[data-ba-rec-go]')).toHaveText('바꾸기');
  // 바꾸기: the same pair, now 후 — one row, its id kept.
  await recRow(page, 'rec-c').locator('[data-ba-rec-go]').click();
  await expect(s.locator('[name=ba-role][value=before]')).toBeChecked();
  await s.locator('.ba-seg-item.after').click();
  await s.locator('[data-ba-go]').click();
  await expect(recRow(page, 'rec-c').locator('.ba-tag')).toHaveText(/후\s*고음에서 턱이 들림/);
  d = await db(page);
  expect(takes(d).map(x => [x.id, x.role])).toEqual([[t[0].id, 'after']]);
  // 떼기 asks first, then only the label goes.
  await recRow(page, 'rec-c').locator('.ba-tag').click();
  await s.locator('[data-ba-detach]').click();
  await expect(page.getByRole('dialog', {name:'표시 떼기'})).toContainText('표시만 떼요. 녹음은 그대로예요.');
  await page.getByRole('dialog', {name:'표시 떼기'}).getByRole('button', {name:'떼기'}).click();
  await expect(recRow(page, 'rec-c').locator('[data-ba-rec-go]')).toHaveText('지적에 붙이기');
  d = await db(page);
  expect(takes(d)).toHaveLength(0);
  expect(d.deleted.discoveries).toContain(t[0].id);
  expect(await page.evaluate(async () => (await window.vzipReadMedia()).map(m => m.id).sort())).toEqual(['rec-a', 'rec-b', 'rec-c', 'rec-p']);
  expect(await page.evaluate(async () => (await VZ.media.list(true)).some(m => m.id === 'rec-c'))).toBe(true);
  await expect(recRow(page, 'rec-c')).toBeVisible();
  expect(d.lessons.find(l => l.id === 'L4').recordings.map(r => r.id)).toEqual(['rec-b', 'rec-a', 'rec-c']);
});
