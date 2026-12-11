// 다이어리 (Phase 2: 하루 일지 + 컨디션) on the real screens, with the shared invented data (tests/helpers/planner-fixture.cjs).
// E2E-03 (녹음 → 이 날 일지), E2E-04 (녹음 없는 날: 컨디션 1탭 + 일지 + 내일 목표), E2E-18 (지우기), E2E-20 (지운 일지는 동기화로
// 되살아나지 않음, 양쪽 방향), E2E-21 (글자 수), E2E-22/23 (나쁜 날 체크리스트와 안내 문구), D5 (보이스 체크 값은 제안만),
// T2-03 (쓰기 스위치), T2-05 (시간 모름), and "opening a screen writes nothing". Nothing leaves the page.
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test, {approvedHome:true});
const F = require('./helpers/planner-fixture.cjs');
const KEY = 'vocal-zip_mvp_v1';
const stub = "window.__up=[];window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:'ui-test-user',email:'test@example.invalid'}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{access_token:'t'}}})},\n storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:'/x.wav'},error:null}),upload:async()=>({error:null}),remove:async()=>({error:null})})},\n from:()=>{const c={};for(const m of ['select','eq','is','order','range','upsert','update','delete','maybeSingle'])c[m]=(...a)=>{if(m==='upsert')window.__up.push(a[0]);return c};c.then=r=>r({data:[],error:null});return c}})};";
test.use({timezoneId:'Asia/Seoul', locale:'ko-KR'});
const FORBIDDEN = ['진단', '질환', '질병', '치료', '결절', '병원', '처방', '증상', '위험', '원인', '때문에', '덕분에', '해결됐', '고쳐졌'];

async function boot(page, hash, time, {change = () => {}, writes} = {}) {
  const {db, media} = F.build();
  change(db);
  await page.clock.install({time:new Date(time)});
  await page.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:stub}));
  await page.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await page.route('**/*.supabase.co/**', r => r.abort());
  if (writes === false) await page.addInitScript(() => { Object.defineProperty(window, 'VZIP_JOURNAL_WRITES_ENABLED', {value:false, writable:true, configurable:true}); });
  await page.addInitScript(([k, s]) => { if (!sessionStorage.getItem('seed')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('seed', '1'); } }, [KEY, db]);
  await page.addInitScript(files => { window.__files = files; }, media.filter(m => !db.deleted.media.includes(m.id)));
  await page.goto('/' + hash);
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await page.evaluate(() => { const files = window.__files; VZ.media.cached = () => files; VZ.media.list = async () => files; VZ.media.cloudError = () => ''; VZ.render(); });
}
const stored = page => page.evaluate(k => localStorage.getItem(k), KEY);
const db = async page => JSON.parse(await stored(page));
const go = (page, hash) => page.evaluate(h => { location.hash = h; }, hash);
const quick = page => page.locator('[data-home-quick]');

test('opening 오늘, 기록 › 일, 일지 쓰기 and 컨디션 writes nothing; 기록 › 일 reads the day', async ({page}) => {
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  await boot(page, '#/plan/day/2026-11-24', '2026-11-29T20:00:00+09:00');
  const before = await stored(page);
  const day = page.locator('[data-day-page="2026-11-24"]');
  await expect(day.locator('[data-day-title]')).toContainText('11월 24일');
  await expect(day.locator('[data-practice]')).toHaveCount(2);
  await expect(day.locator('[data-day-total]')).toHaveText('합계 40분 · 연습 2회');
  await expect(day.locator('[data-rec="m-oom-24a"]')).toContainText('3:12');
  await expect(day.locator('[data-day-all]')).toHaveAttribute('href', '#/practices');
  await expect(page.locator('.v-nav a[aria-current="page"]')).toHaveAttribute('data-nav', 'growth'); // 기록 left the dock (2026-12-06): 일 is under 성장
  // ‹ › move a day.
  await day.locator('[data-day-prev]').click();
  await expect(page.locator('[data-day-page="2026-11-23"]')).toBeVisible();
  await go(page, '#/plan/day/2026-11-21');
  await expect(page.locator('[data-day-lesson]')).toContainText('김선생 레슨');
  await go(page, '#/journal/2026-11-24');
  await expect(page.locator('[data-journal-page="2026-11-24"] [data-practice]')).toHaveCount(2);
  await go(page, '#/condition/2026-11-24');
  await expect(page.locator('[data-condition-page]')).toBeVisible();
  expect(await stored(page)).toBe(before);
  // 오늘: the block itself writes nothing. (Opening 오늘 already writes practicePlans and the empty planner lists before this
  // phase — the same without app/journal.js — so here only the diary's own collections and the practice rows are compared.)
  await go(page, '#/home');
  await expect(quick(page)).toBeVisible();
  const home = await db(page), was = JSON.parse(before);
  expect([home.journals || [], home.conditions || [], home.practices, home.dailyGoals]).toEqual([[], [], was.practices, was.dailyGoals]);
  expect(errors).toEqual([]);
});

test('E2E-03: from a recording, 이 날 일지 → write → saved once for that day, with no recording or time in it', async ({page}) => {
  await boot(page, '#/take/m-oom-24a', '2026-11-29T20:00:00+09:00');
  const before = await db(page);
  const row = page.locator('[data-recd-journal]');
  await expect(row).toContainText('이 날 일지');
  await row.click();
  await expect(page).toHaveURL(/#\/journal\/2026-11-24$/);
  const form = page.locator('[data-jr-form]');
  await expect(page.locator('[data-jr-recs] [data-rec="m-oom-24a"]')).toBeVisible();
  await form.locator('[data-sat] [data-v="4"]').click();
  await form.locator('textarea[name="memo"]').fill('후렴 앞에서 숨을 미리 채웠다');
  await form.locator('input[name="nextGoal"]').fill('2절 고음 앞 숨 위치');
  await form.locator('[data-jr-save]').click();
  await expect(page).toHaveURL(/#\/plan\/day\/2026-11-24$/);
  await expect(page.locator('[data-day-memo]')).toHaveText('후렴 앞에서 숨을 미리 채웠다');
  const after = await db(page);
  const rows = after.journals.filter(j => j.date === '2026-11-24');
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({id:'journal:2026-11-24', date:'2026-11-24', satisfaction:4, memo:'후렴 앞에서 숨을 미리 채웠다', nextGoal:'2절 고음 앞 숨 위치'});
  for (const k of ['mediaIds', 'mediaId', 'practices', 'minutes', 'manualMinutes']) expect(rows[0][k]).toBeUndefined();
  // The recording and the practice rows are untouched.
  expect(after.practices).toEqual(before.practices);
  // Opening the journal again shows what was saved.
  await go(page, '#/journal/2026-11-24');
  await expect(page.locator('textarea[name="memo"]')).toHaveValue('후렴 앞에서 숨을 미리 채웠다');
  await expect(page.locator('[data-sat] [data-v="4"]')).toHaveAttribute('aria-pressed', 'true');
});

test('E2E-04: a day with no recording — 오늘의 컨디션 in one tap, a journal, 내일 목표로 담기', async ({page}) => {
  await boot(page, '#/home', '2026-12-02T19:00:00+09:00');
  const block = quick(page);
  await expect(block.locator('[data-hq]')).toHaveText(['연습 녹음', '일지 쓰기', '오늘의 컨디션']);
  await block.locator('[data-face="4"]').click();
  await expect(block.locator('[data-face="4"]')).toHaveAttribute('aria-pressed', 'true');
  let data = await db(page);
  expect(data.conditions).toHaveLength(1);
  const c = data.conditions[0];
  expect(c).toMatchObject({id:'condition:2026-12-02:day', date:'2026-12-02', phase:'day', throat:4});
  expect(Object.keys(c).filter(k => !['id', 'date', 'phase', 'throat', 'created', 'updatedAt'].includes(k))).toEqual([]);
  await block.locator('[data-hq="journal"]').click();
  await expect(page).toHaveURL(/#\/journal\/2026-12-02$/);
  await expect(page.locator('[data-jr-nopractice]')).toContainText('오늘 연습 기록은 없어요');
  await page.locator('textarea[name="memo"]').fill('녹음 없이 허밍만 10분');
  await page.locator('input[name="nextGoal"]').fill('립트릴 5분');
  await page.locator('[data-jr-save]').click();
  await expect(page).toHaveURL(/#\/plan\/day\/2026-12-02$/);
  await go(page, '#/journal/2026-12-02');
  await page.locator('[data-jr-tomorrow]').click();
  await page.locator('[data-jr-tomorrow]').click();
  data = await db(page);
  const goals = data.dailyGoals.filter(g => g.sourceId === 'journal:2026-12-02');
  expect(goals).toHaveLength(1);
  expect(goals[0]).toMatchObject({date:'2026-12-03', title:'립트릴 5분', source:'personal', completed:false});
  // The plain address for today's journal (later onboarding links here).
  await go(page, '#/journal');
  await expect(page.locator('[data-journal-page="2026-12-02"]')).toBeVisible();
});

// 오늘의 컨디션 (2026-12-11): the button used to hide the face row and nothing else — a tap that looked broken.
test('오늘의 컨디션 never only hides the faces: open with nothing written today; folded once today is written, and the button opens them', async ({page}) => {
  await boot(page, '#/home', '2026-12-02T19:00:00+09:00');
  let block = quick(page);
  const faces = () => quick(page).locator('[data-hq-faces]'), button = () => quick(page).locator('[data-hq="condition"]');
  await expect(faces()).toBeVisible();
  await expect(button()).toHaveAttribute('aria-expanded', 'true');
  await button().click();
  await expect(faces()).toBeVisible();
  await button().click();
  await expect(faces()).toBeVisible();
  await expect(button()).toHaveAttribute('aria-expanded', 'true');
  expect((await db(page)).conditions || []).toEqual([]); // the button itself writes nothing
  // A face tapped now stays under the finger (the row is not folded away while home is on screen).
  await block.locator('[data-face="4"]').click();
  await expect(block.locator('[data-face="4"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(faces()).toBeVisible();
  // Home drawn again with today's condition written: the faces start folded, and the button opens them at the chosen face.
  await go(page, '#/songs');
  await expect(page).toHaveURL(/#\/songs$/);
  await go(page, '#/home');
  await expect(button()).toHaveAttribute('aria-expanded', 'false');
  await expect(faces()).toBeHidden();
  await button().click();
  await expect(faces()).toBeVisible();
  await expect(button()).toHaveAttribute('aria-expanded', 'true');
  await expect(quick(page).locator('[data-face="4"]')).toBeFocused();
  await button().click();
  await expect(faces()).toBeVisible();
  expect((await db(page)).conditions).toHaveLength(1);
});

test('D5: 보이스 체크 목 상태 is shown as a suggestion with its time and source; it is written only on 저장, never overwritten', async ({page}) => {
  await boot(page, '#/condition/2026-11-26', '2026-11-29T20:00:00+09:00', {change:d => { d.practices.find(p => p.id === 'p-vc-1126').voiceCheck.at = Date.parse('2026-11-26T08:10:00+09:00'); }});
  const before = await stored(page);
  const face = page.locator('[data-scale="throat"] [data-v="3"]');
  await expect(face).toHaveAttribute('aria-pressed', 'true');
  await expect(face).toHaveAttribute('data-suggested', 'true');
  await expect(page.locator('[data-cd-vc]')).toContainText('보이스 체크 · 보통');
  await expect(page.locator('[data-cd-vc]')).toContainText('8:10');
  expect(await stored(page)).toBe(before);
  // The day page shows the same suggestion without writing either.
  await go(page, '#/plan/day/2026-11-26');
  await expect(page.locator('[data-faces] [data-face="3"]')).toHaveAttribute('data-suggested', 'true');
  expect(await stored(page)).toBe(before);
  // A different value is the person's own; the 보이스 체크 row keeps its own.
  await go(page, '#/condition/2026-11-26');
  await page.locator('[data-scale="throat"] [data-v="2"]').click();
  await page.locator('[data-cd-save]').click();
  await expect(page).toHaveURL(/#\/plan\/day\/2026-11-26$/);
  const data = await db(page);
  expect(data.conditions.find(c => c.id === 'condition:2026-11-26:day').throat).toBe(2);
  expect(data.practices.find(p => p.id === 'p-vc-1126').voiceCheck.selfRating).toBe(3);
});

test('E2E-22/23: a bad day opens the checklist with plain guidance; a tap keeps the item in that day\'s journal', async ({page}) => {
  await boot(page, '#/condition/2026-11-28', '2026-11-29T20:00:00+09:00');
  const care = page.locator('[data-care]');
  await expect(care).toBeHidden();
  await page.locator('[data-scale="throat"] [data-v="1"]').click();
  await expect(care).toBeVisible();
  await expect(care.locator('[data-guide]')).toHaveText(/오늘은 (쉬거나 가볍게만 해요|강도를 낮춰 보세요)/);
  await care.locator('[data-care-key="water"]').click();
  await expect(care.locator('[data-care-key="water"]')).toHaveAttribute('aria-checked', 'true');
  const data = await db(page);
  expect(data.journals.find(j => j.date === '2026-11-28').checklist).toEqual([{id:'care-water', text:'물 마시기', done:true, tag:'condition'}]);
  // The words on the screen: suggestions, no diagnosis words.
  const text = await page.locator('#view').innerText();
  for (const w of FORBIDDEN) expect(text, w).not.toContain(w);
  // Saved with 저장: the guidance stays a suggestion (no forced rest).
  await page.locator('[data-cd-save]').click();
  await expect(page).toHaveURL(/#\/plan\/day\/2026-11-28$/);
  await expect(page.locator('[data-guide]').first()).toBeVisible();
  for (const w of FORBIDDEN) expect(await page.locator('#view').innerText(), w).not.toContain(w);
});

test('E2E-21: memo 2,000 and condition memo 300 characters are the limits on screen', async ({page}) => {
  await boot(page, '#/journal/2026-11-25', '2026-11-29T20:00:00+09:00');
  const memo = page.locator('textarea[name="memo"]');
  await expect(memo).toHaveAttribute('maxlength', '2000');
  await memo.fill('가'.repeat(2000));
  await expect(page.locator('[data-jr-count]')).toHaveText('2,000 / 2,000자');
  await page.locator('[data-jr-save]').click();
  await expect(page).toHaveURL(/#\/plan\/day\/2026-11-25$/);
  expect((await db(page)).journals.find(j => j.date === '2026-11-25').memo).toHaveLength(2000);
  await go(page, '#/condition/2026-11-25');
  await expect(page.locator('input[name="memo"]')).toHaveAttribute('maxlength', '300');
});

test('E2E-18 + E2E-20: deleting a journal and a condition leaves everything else; a sync either way does not bring them back', async ({page}) => {
  await boot(page, '#/journal/2026-11-24', '2026-11-29T20:00:00+09:00', {change:d => {
    d.journals = [{id:'journal:2026-11-24', date:'2026-11-24', memo:'지울 일지', satisfaction:3, created:1, updatedAt:1}];
    d.conditions = [{id:'condition:2026-11-24:day', date:'2026-11-24', phase:'day', throat:3, created:1, updatedAt:1}, {id:'condition:2026-11-24:post', date:'2026-11-24', phase:'post', keyFit:'ok', created:1, updatedAt:1}];
  }});
  const before = await db(page);
  const older = JSON.parse(JSON.stringify(before));   // the other device, which has not seen the deletion
  await page.locator('[data-jr-delete]').click();
  await expect(page.locator('.sheet')).toContainText('연습 기록·녹음·컨디션·목표는 그대로 남아요');
  await page.locator('.sheet [data-ok]').click();
  await expect(page).toHaveURL(/#\/plan\/day\/2026-11-24$/);
  await go(page, '#/condition/2026-11-24?slot=day');
  await page.locator('[data-cd-delete]').click();
  await page.locator('.sheet [data-ok]').click();
  await expect(page).toHaveURL(/#\/plan\/day\/2026-11-24$/);
  const after = await db(page);
  expect(after.journals).toEqual([]);
  expect(after.conditions.map(c => c.id)).toEqual(['condition:2026-11-24:post']);
  expect(after.deleted.journals).toEqual(['journal:2026-11-24']);
  expect(after.deleted.conditions).toEqual(['condition:2026-11-24:day']);
  expect(after.practices).toEqual(before.practices);
  expect(after.dailyGoals).toEqual(before.dailyGoals);
  // The other device edits the journal later, without seeing the deletion; merging either way keeps it deleted.
  older.journals[0].memo = '다른 기기에서 고침'; older.journals[0].updatedAt = Date.now() + 60000;
  const merged = await page.evaluate(([a, b]) => [window.VzipDataMerge.merge(a, b).data, window.VzipDataMerge.merge(b, a).data].map(d => ({j:(d.journals || []).map(x => x.id), c:(d.conditions || []).map(x => x.id)})), [after, older]);
  for (const m of merged) expect(m).toEqual({j:[], c:['condition:2026-11-24:post']});
  // The day page no longer shows it.
  await expect(page.locator('[data-day-memo]')).toHaveCount(0);
  // Written again on this device: a new row that the old deletion does not hide, and that survives a merge.
  await go(page, '#/journal/2026-11-24');
  await page.locator('textarea[name="memo"]').fill('다시 쓴 일지');
  await page.locator('[data-jr-save]').click();
  await expect(page).toHaveURL(/#\/plan\/day\/2026-11-24$/);
  const again = await db(page);
  const back = await page.evaluate(([a, b]) => [window.VzipDataMerge.merge(a, b).data, window.VzipDataMerge.merge(b, a).data].map(d => window.VzipJournal.get(d, '2026-11-24')?.memo), [again, older]);
  expect(back).toEqual(['다시 쓴 일지', '다시 쓴 일지']);
});

test('T2-03: with the switch off nothing is written and what was written is still shown', async ({page}) => {
  await boot(page, '#/plan/day/2026-11-24', '2026-11-29T20:00:00+09:00', {writes:false, change:d => {
    d.journals = [{id:'journal:2026-11-24', date:'2026-11-24', memo:'예전에 쓴 일지', created:1}];
  }});
  const before = await stored(page);
  await expect(page.locator('[data-day-memo]')).toHaveText('예전에 쓴 일지');
  await expect(page.locator('[data-faces] [data-face="3"]')).toBeDisabled();
  await go(page, '#/journal/2026-11-24');
  await expect(page.locator('[data-jr-off]')).toBeVisible();
  await expect(page.locator('[data-jr-save]')).toBeDisabled();
  await expect(page.locator('[data-jr-delete]')).toHaveCount(0);
  await go(page, '#/condition/2026-11-24');
  await expect(page.locator('[data-cd-save]')).toBeDisabled();
  expect(await stored(page)).toBe(before);
  await go(page, '#/home');
  await expect(quick(page).locator('[data-face="3"]')).toBeDisabled();
  await quick(page).locator('[data-hq-note]').waitFor();
  await expect(quick(page).locator('[data-hq-note]')).toContainText('잠시 꺼 두었어요');
  const home = await db(page);
  expect([home.journals, home.conditions || []]).toEqual([JSON.parse(before).journals, []]);
});

test('T2-05: 연습 추가 from a journal can save 시간 모름 — 0 minutes, so the day total and count stay', async ({page}) => {
  await boot(page, '#/journal/2026-11-25', '2026-11-29T20:00:00+09:00');
  const total = await page.locator('.vz-day-total').first().textContent().catch(() => '');
  await page.locator('[data-jr-add-practice]').click();
  const sheet = page.locator('.sheet');
  await sheet.locator('input[name="timeUnknown"]').check();
  await expect(sheet.locator('input[name="minutes"]')).toBeDisabled();
  await sheet.locator('[data-practice-extra] summary').click();
  await sheet.locator('input[name="measureFrom"]').fill('9');
  await sheet.locator('input[name="measureTo"]').fill('16');
  await sheet.locator('textarea[name="checklist"]').fill('후렴 숨 위치');
  await page.locator('.sheet-foot button[type="submit"], .sheet button[form="practice-log"]').first().click();
  const data = await db(page);
  const row = data.practices.filter(p => p.date === '2026-11-25').find(p => p.manualMinutes === 0 && p.practiceTimeSource === 'manual');
  expect(row).toBeTruthy();
  expect(row.segment).toEqual({measures:{from:9, to:16}});
  expect(row.checklist.map(c => [c.text, c.done])).toEqual([['후렴 숨 위치', false]]);
  const after = await page.evaluate(() => { const T = window.VzipPracticeTime, rows = T.live(VZ.db).filter(p => p.date === '2026-11-25'); return {minutes:rows.reduce((n, p) => n + T.actualMinutes(p), 0), count:rows.filter(T.counts).length}; });
  const was = F.build().db.practices.filter(p => p.date === '2026-11-25');
  const T = require('../app/practice-time-model.js');
  expect(after).toEqual({minutes:was.reduce((n, p) => n + T.actualMinutes(p), 0), count:T.practiceCount(was)});
  if (total) await expect(page.locator('.vz-day-total').first()).toHaveText(total);
});

test('T2-12: 내보내기 says the diary text is in the file; the records JSON holds journals and conditions as stored', async ({page}) => {
  await boot(page, '#/data-export', '2026-11-29T20:00:00+09:00', {change:d => {
    d.journals = [{id:'journal:2026-11-24', date:'2026-11-24', memo:'내보낼 일지', created:1, futureField:{keep:true}}];
    d.conditions = [{id:'condition:2026-11-24:day', date:'2026-11-24', phase:'day', throat:3, created:1}];
  }});
  await expect(page.locator('[data-export-diary]')).toContainText('일지·컨디션 본문');
  const out = await page.evaluate(() => { const j = VZ.dataExport.recordsJson(null, 'x'); return {counts:[j.counts.journals, j.counts.conditions], journals:j.records.journals, conditions:j.records.conditions.length}; });
  expect(out).toEqual({counts:[1, 1], journals:[{id:'journal:2026-11-24', date:'2026-11-24', memo:'내보낼 일지', created:1, futureField:{keep:true}}], conditions:1});
});

test('FR-X-17: saving over a journal another device changed meanwhile asks first; "저장된 일지 보기" keeps the typed text on this device', async ({page}) => {
  await boot(page, '#/journal/2026-11-24', '2026-11-29T20:00:00+09:00', {change:d => { d.journals = [{id:'journal:2026-11-24', date:'2026-11-24', memo:'처음 일지', created:1, updatedAt:1}]; }});
  await page.locator('textarea[name="memo"]').fill('이 기기에서 고친 일지');
  // A sync brings the other device's newer copy while the page is open.
  await page.evaluate(() => VZ.change(d => { d.journals[0].memo = '태블릿에서 고친 일지'; }, {silent:true}));
  await page.locator('[data-jr-save]').click();
  const sheet = page.locator('.sheet');
  await expect(sheet).toContainText('다른 기기에서 고친 일지가 있어요');
  await expect(sheet).toContainText('태블릿에서 고친 일지');
  await sheet.getByRole('button', {name:'저장된 일지 보기'}).click();
  expect((await db(page)).journals[0].memo).toBe('태블릿에서 고친 일지');
  const drafts = await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('vzip_field_draft_v1:') && k.includes('journal%3A2026-11-24')).map(k => JSON.parse(localStorage.getItem(k)).text));
  expect(drafts).toContain('이 기기에서 고친 일지');
});
