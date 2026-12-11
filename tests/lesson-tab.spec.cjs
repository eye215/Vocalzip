// 레슨 탭 (app/lesson-tab.js, app/lesson-profile-model.js; owner 2026-12-06): the dock 오늘 · 내 곡 · 레슨 · 성장 (or without
// 레슨), the 레슨 tab with the 레슨권 read from an invented billing ledger, 성장 › 달력, the old 기록 routes with their new
// owner, the 설정 switches, and the four first-run lesson questions (app/onboarding.js) writing the answer, one lesson and
// the billing rows through billing/. A fixed clock (Saturday 2026-12-05, Asia/Seoul) and invented data only.
const {test, expect} = require('@playwright/test');
const {IM, KEY, base, rich, boot} = require('./helpers/issues-fixture.cjs');
const R = require('../app/lesson-repeat-model.js');
const SHOTS = process.env.LT_SHOTS || '';
const firstRun = info => /first run/.test(info.title);
require('./legacy-session-mode.cjs')(test, {approvedHome:true, onboarding:firstRun, lessonSetup:firstRun});
test.use({timezoneId:'Asia/Seoul'});
const OWNER = 'device'; // the fixture never links a cloud account: app and billing both use this device's ledger
const shot = async (page, name) => { if (SHOTS) { await page.waitForTimeout(300); await page.screenshot({path:SHOTS + '/' + name + '.png'}); } };
/** The rich fixture (4 done lessons, L5 on 12-12) with L5 repeating every week. */
function weekly() { const d = rich(); R.setRepeat(d, 'L5', 7, {uid:'w'}); for (const l of d.lessons) l.updatedAt ??= 1; return d; }
/** One invented pass: `total` lessons for 240,000원, `used` of them gone through an adjustment (no deduction, so nothing
 * is imported as a lesson on start). */
const ledger = (total, used) => ({owner:OWNER, schemaVersion:1, revision:2, passes:[{id:'p1', name:'레슨권 ' + total + '회', totalUnits:total * 100, amount:240000, teacher:'가상 선생', memo:'', createdAt:'2026-11-01T00:00:00Z', updatedAt:'2026-11-01T00:00:00Z', version:1}],
  payments:[{id:'pay1', passId:'p1', date:'2026-11-01', kind:'payment', amount:240000, method:'', memo:'', student:'', reference:'', createdAt:'2026-11-01T00:00:00Z', updatedAt:'2026-11-01T00:00:00Z', version:1}],
  adjustments:used ? [{id:'a1', passId:'p1', date:'2026-11-28', unitsDelta:-used * 100, amountDelta:0, memo:'테스트', createdAt:'2026-11-28T00:00:00Z', updatedAt:'2026-11-28T00:00:00Z', version:1}] : [],
  deductions:[], imports:[], importRows:[], history:[]});
async function putLedger(page, doc) {
  await page.evaluate(async doc => {
    const db = await new Promise((res, rej) => { const r = indexedDB.open('vocalzip_billing_v1', 2); r.onupgradeneeded = () => { for (const n of ['documents', 'sync', 'recovery']) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, {keyPath:'owner'}); }; r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    await new Promise((res, rej) => { const t = db.transaction('documents', 'readwrite'); t.objectStore('documents').put(doc); t.oncomplete = res; t.onerror = () => rej(t.error); });
    db.close();
  }, doc);
}
/** Every ledger document on this device (whatever owner billing chose), [] without the database. */
const ledgers = page => page.evaluate(async () => {
  if (!(await indexedDB.databases()).some(d => d.name === 'vocalzip_billing_v1')) return [];
  const db = await new Promise(r => { const q = indexedDB.open('vocalzip_billing_v1'); q.onsuccess = () => r(q.result); });
  if (!db.objectStoreNames.contains('documents')) { db.close(); return []; }
  const all = await new Promise(r => { const q = db.transaction('documents').objectStore('documents').getAll(); q.onsuccess = () => r(q.result || []); }); db.close(); return all;
});
const stored = page => page.evaluate(k => localStorage.getItem(k), KEY);
const dock = page => page.locator('nav.v-nav li:not([hidden]) a');
const lit = page => page.locator('nav.v-nav a[aria-current="page"]');

test('레슨 tab: the next lesson, 레슨권 3회 남음 / 4회, the repeat chips, the summary and the 디렉션 list', async ({page}) => {
  await boot(page, weekly(), {hash:'#/songs'});
  await putLedger(page, ledger(4, 1));
  await page.goto('/#/lesson-home');
  await expect(lit(page)).toHaveAttribute('data-nav', 'lesson');
  const card = page.locator('[data-lt-lesson]');
  await expect(card.locator('.lt-next-words strong')).toHaveText('12/12 토 19:00');
  await expect(card.locator('[data-lt-pass]')).toContainText('3회 남음 / 4회');
  await expect(card.locator('[data-lt-repeat]')).toHaveText(/12\/12 토.*12\/19 토.*12\/26 토.*매주/);
  await expect(page.locator('[data-lt-summary]')).toContainText('11/28 레슨 → 12/12 레슨');
  // 목록은 하나 (owner 2026-12-11): the tab shows only 이번 주 (none here) and one row to the list, with its 전체 number.
  await expect(page.locator('[data-lt-seg]')).toHaveCount(0);
  await expect(page.locator('.lt-dir-none')).toContainText('이번 주 디렉션이 없어요');
  await expect(page.locator('[data-lesson-home]')).not.toContainText('레슨 정리');
  await expect(page.locator('[data-lt-all]')).toHaveText('디렉션 전체 4개');
  // The summary's first button says what it opens (디렉션 적기 on the last lesson); 지난 레슨 opens the list on 완료.
  await expect(page.locator('[data-lt-wrap]')).toHaveText('디렉션 적기');
  await expect(page.locator('[data-lt-wrap]')).toHaveAttribute('data-lesson', 'L4');
  await expect(page.locator('[data-lt-prep]')).toHaveAttribute('href', '#/lesson-prep/L5');
  await shot(page, 'lesson-tab');
  await page.locator('[data-lt-past]').click();
  await expect(page).toHaveURL(/#\/lessons\?tab=past$/);
  await expect(page.locator('[data-lt="past"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-lt="past"]')).toHaveText('완료 4');
  // The list's own button says the same number as the tab's row; a tap on 예정 stays on 예정.
  await expect(page.locator('[data-iss-list-link]')).toHaveText('디렉션 전체 4개');
  await page.locator('[data-lt="upcoming"]').click();
  await expect(page.locator('[data-lt="upcoming"]')).toHaveAttribute('aria-pressed', 'true');
  expect(page.__errors).toEqual([]);
});

test('레슨 tab on the lesson day: once today\'s lesson has begun the button opens it, and 레슨 준비 is not offered for it', async ({page}) => {
  // Saturday 12-05: T today 18:00–19:00 (예정), L5 next week. Before it begins the tab is as on any day.
  const d = weekly(); d.lessons.push({id:'T', date:'2026-12-05', startTime:'18:00', endTime:'19:00', status:'scheduled', songIds:['s1'], updatedAt:1});
  await boot(page, d, {hash:'#/songs', time:'2026-12-05T10:00:00+09:00'});
  await page.goto('/#/lesson-home');
  await expect(page.locator('[data-lt-wrap]')).toHaveAttribute('data-lesson', 'L4');
  await expect(page.locator('[data-lt-prep]')).toHaveAttribute('href', '#/lesson-prep/T');
  // During the lesson, and after it while it is still 예정: the button is today's lesson, 레슨 준비 is the one after.
  for (const time of ['2026-12-05T18:20:00+09:00', '2026-12-05T21:00:00+09:00']) {
    await page.clock.setFixedTime(new Date(time));
    await page.goto('/#/songs'); await page.goto('/#/lesson-home');
    await expect(page.locator('[data-lt-wrap]')).toHaveText('오늘 레슨 디렉션 적기');
    await expect(page.locator('[data-lt-wrap]')).toHaveAttribute('data-lesson', 'T');
    await expect(page.locator('[data-lt-wrap]')).toHaveAttribute('href', '#/lesson/T?at=directions');
    await expect(page.locator('[data-lt-prep]')).toHaveAttribute('href', '#/lesson-prep/L5');
  }
  // A first lesson ever, begun: no "지난 레슨 →" summary to hang the button on, so the tab says it is today's lesson.
  await page.evaluate(() => VZ.change(x => { x.lessons = x.lessons.filter(l => l.id === 'T'); }, {silent:true}));
  await page.goto('/#/songs'); await page.goto('/#/lesson-home');
  await expect(page.locator('[data-lt-summary][data-lt-today] strong')).toHaveText('오늘 레슨이 끝났어요');
  await expect(page.locator('[data-lt-wrap]')).toHaveAttribute('data-lesson', 'T');
  await expect(page.locator('[data-lt-prep]')).toHaveCount(0);
  expect(page.__errors).toEqual([]);
});

/** weekly() with 숙제 rows: w1 marks the group I1 (its point p4), t1 is a 할 일 디렉션 of L4, t2 an old done one. */
function withTasks() {
  const d = weekly(), at = Date.parse('2026-11-28T12:00:00+09:00');
  d.assignments = [{id:'w1', pointId:'point:p4', lessonId:'L4', lessonIds:['L4'], title:'고음 턱 들림', status:'active', songId:'s1', created:at, updatedAt:at},
    {id:'t1', lessonId:'L4', lessonIds:['L4'], title:'2절 가사 외우기', status:'active', songId:'s1', startDate:'2026-11-28', dueDate:'2026-12-12', created:at + 1, updatedAt:at + 1, keepMe:'unknown field'},
    {id:'t2', lessonId:'L1', lessonIds:['L1'], title:'예전 디렉션', status:'done', doneAt:at - 864e5 * 14, created:at - 864e5 * 20, updatedAt:at - 864e5 * 14}];
  return d;
}
test('디렉션: the tab shows 이번 주 only and "디렉션 전체 n개"; the list has 이번 주 · 남은 것 · 끝 · 전체 (한 번 나온 디렉션 too); the summary counts [지켰어요] taps; a 할 일 row finishes by ×3', async ({page}) => {
  await boot(page, withTasks(), {hash:'#/songs'});
  await page.goto('/#/lesson-home');
  const seg = page.locator('[data-lt-seg]'), rows = page.locator('.lt-dir-list > *');
  // The tab: the two 이번 주 rows, no segments, no chip (every row is 이번 주), one row to the list with its 전체 number.
  await expect(seg).toHaveCount(0);
  await expect(rows).toHaveCount(2);
  await expect(page.locator('[data-lt-week]')).toHaveCount(0);
  await expect(page.locator('[data-lt-point]')).toHaveCount(0);
  await expect(page.locator('[data-lt-all]')).toHaveText('디렉션 전체 6개');
  // No check box (owner 2026-12-08 "숙제 체크 버튼은 따로 없어요"): a 할 일 row shows [지켰어요 0/3] too (one word, owner 2026-12-10),
  // and no "연습 n회" beside it (one count on a row, owner 2026-12-11).
  await expect(page.locator('[data-lt-task="t1"] [data-hw-keep]')).toHaveText('지켰어요 0/3');
  await expect(page.locator('[data-lt-task-check]')).toHaveCount(0);
  // The summary: 이번 주 디렉션 and how many got a [지켰어요] tap — taps only: a recording on the 디렉션 or a practice record
  // that did the row is not a tap (an old 해봤어요 of I1 is not counted either), no 숙제 count.
  await page.evaluate(() => VZ.change(d => {
    d.practices.push({id:'pr1', date:'2026-12-01', minutes:10, manualMinutes:10, practiceTimeSource:'manual', practiceMode:'song', songId:'s1', technique:[], mediaIds:[], completed:['t1'], assignmentReps:{t1:2}, memo:''});
    window.VzipIssueModel.attachTake(d, {issueId:'issue:I1', mediaId:'m-none', role:'take', date:'2026-12-02', lessonId:''}, {now:Date.now()});
  }, {silent:true}));
  await page.goto('/#/songs'); await page.goto('/#/lesson-home');
  await expect(page.locator('[data-lt-summary] strong')).toHaveText('이번 주 디렉션 2개 중 0개 지켰어요');
  await expect(page.locator('[data-lt-task="t1"]')).not.toContainText('연습 2회');
  await expect(page.locator('[data-lesson-home]')).not.toContainText('숙제');
  await shot(page, 'lesson-tab-directions');
  const before = JSON.parse(await stored(page)), t1 = before.assignments.find(t => t.id === 't1');
  // [지켰어요] three times → 끝 (status 'done', doneAt, doneBy 'kept', the three taps in kept); it leaves 이번 주.
  const keep = () => page.locator('[data-lt-task="t1"] [data-hw-keep]');
  for (const n of [1, 2]) { await keep().click(); await expect(keep()).toHaveText('지켰어요 ' + n + '/3'); }
  await expect(page.locator('[data-lt-summary] strong')).toHaveText('이번 주 디렉션 2개 중 1개 지켰어요');
  await expect(rows).toHaveCount(2);
  await keep().click();
  await expect(rows).toHaveCount(1);
  const after = JSON.parse(await stored(page)), t1b = after.assignments.find(t => t.id === 't1');
  expect(t1b).toMatchObject({status:'done', doneBy:'kept'}); expect(t1b.doneAt).toBeGreaterThan(0); expect(t1b.kept).toHaveLength(3);
  const {status, doneAt, doneBy, kept, updatedAt, ...rest} = t1b, {status:s0, updatedAt:u0, ...rest0} = t1;
  expect(rest).toEqual(rest0);                                                                   // every other field kept (keepMe too)
  for (const k of ['issues', 'scoreAnnotations', 'discoveries', 'lessons']) expect(after[k]).toEqual(before[k]);
  expect(after.assignments.filter(t => t.id !== 't1')).toEqual(before.assignments.filter(t => t.id !== 't1'));
  // 되돌리기 takes that last tap back.
  await page.locator('.hw-toast [data-hw-undo]').click();
  await expect(rows).toHaveCount(2);
  const undone = JSON.parse(await stored(page)).assignments.find(t => t.id === 't1');
  expect(undone).toMatchObject({status:'active'}); expect(undone.doneAt).toBeUndefined(); expect(undone.kept).toHaveLength(2);
  // 디렉션 전체 6개 › opens the one list on 전체 (the number the row said): the 이번 주 chip, the two 한 번 나온 디렉션 with
  // + 이번 주, and the group that is not 이번 주 with the same button.
  await page.locator('[data-lt-all]').click();
  await expect(page).toHaveURL(/#\/homework$/);
  await expect(seg).toHaveText(['이번 주 2', '남은 것 5', '끝 1', '전체 6']);
  await expect(page.locator('[data-lt-seg="all"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-lt-direction="issue:I1"] [data-lt-week]')).toHaveText('이번 주');
  await expect(page.locator('[data-lt-task="t1"] [data-lt-week]')).toHaveText('이번 주');
  await expect(page.locator('[data-lt-point] .item-title')).toHaveText(['숨이 부족해 프레이즈 끝이 흔들림', '30마디 숨 미리 마시기']);
  await expect(page.locator('[data-lt-point] [data-iss-homework]')).toHaveCount(2);
  await expect(page.locator('[data-lt-direction="issue:I2"] [data-iss-homework]')).toHaveCount(1);
  await expect(page.locator('[data-lt-direction="issue:I1"] [data-iss-homework]')).toHaveCount(0);
  // 또 나옴 on a row is short and whole ("또 나옴 · 3번": the lessons it was given in), never cut off.
  const sub = page.locator('[data-lt-direction="issue:I1"] .lt-dir-link .item-sub');
  await expect(sub).toHaveText('This Is the Moment · 또 나옴 · 3번');
  expect(await sub.evaluate(e => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  // + 이번 주 is one tap, as on the lesson screen: no sheet, the row is 이번 주 of the lesson the list reads (L4).
  const n0 = JSON.parse(await stored(page)).assignments.length;
  await page.locator('[data-lt-point="point:p5"] [data-iss-homework]').click();
  await expect(seg).toHaveText(['이번 주 3', '남은 것 5', '끝 1', '전체 6']);
  await expect(page.locator('.sheet[role=dialog]')).toHaveCount(0);
  const added = JSON.parse(await stored(page)).assignments;
  expect(added).toHaveLength(n0 + 1);
  expect(added.at(-1)).toMatchObject({pointId:'point:p5', lessonId:'L4', lessonIds:['L4'], status:'active', title:'숨이 부족해 프레이즈 끝이 흔들림'});
  // Finished again, the 할 일 row shows in 끝, green.
  await keep().click();
  await expect(seg).toHaveText(['이번 주 2', '남은 것 4', '끝 2', '전체 6']);
  await page.locator('[data-lt-seg="stable"]').click();
  await expect(page.locator('[data-lt-task="t1"] [data-hw-done]')).toHaveText('✓ 끝 3/3');
  const success = await page.evaluate(() => { const e = document.createElement('i'); e.style.color = 'var(--vz-color-success)'; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return c; });
  await expect(page.locator('[data-lt-task="t1"] [data-hw-done]')).toHaveCSS('color', success);   // green, like the other done marks
  expect(page.__errors).toEqual([]);
});

test('#/homework: the same 디렉션 list on 이번 주 with 레슨 lit; + 할 일 디렉션 adds an assignments row linked to the last lesson', async ({page}) => {
  await boot(page, withTasks(), {hash:'#/songs'});
  await page.goto('/#/homework');
  await expect(lit(page)).toHaveAttribute('data-nav', 'lesson');
  await expect(page.locator('#top h1')).toHaveText('디렉션');
  await expect(page.locator('[data-lt-seg="week"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.lt-dir-list > *')).toHaveCount(2);
  await shot(page, 'homework-directions');
  const before = JSON.parse(await stored(page));
  await page.locator('#top [data-add-task]').click();
  await expect(page.locator('#top [data-add-task]')).toHaveText('할 일 디렉션');
  // One 할 일 디렉션 sheet (owner 2026-12-11): 무엇을 · 곡 first, 기간 · 레슨 · 몇 번 folded with their values already in.
  const form = page.locator('#task-form');
  await expect(page.getByRole('dialog', {name:'할 일 디렉션', exact:true})).toBeVisible();
  await expect(form.locator('[data-task-more]')).not.toHaveAttribute('open', '');
  await expect(form.locator('[name=startDate]')).toBeHidden();
  await expect(form).not.toContainText('했는지 물어봐요');
  await expect(form.locator('[name=lesson]')).toHaveValue('L4');
  await form.locator('[name=title]').fill('후렴 숨 위치 표시하기');
  await page.locator('button[type=submit][form=task-form]').click();
  await expect(page.locator('[data-lt-seg="week"]')).toHaveText('이번 주 3');
  const after = JSON.parse(await stored(page)), made = after.assignments.filter(t => !before.assignments.some(b => b.id === t.id));
  expect(made).toHaveLength(1);
  expect(made[0]).toMatchObject({title:'후렴 숨 위치 표시하기', status:'active', lessonId:'L4', lessonIds:['L4']});
  expect(made[0].pointId).toBeUndefined();
  expect(page.__errors).toEqual([]);
});

test('레슨 tab: 1회 남음 · 곧 소진, then 레슨권을 다 썼어요 with [결제 등록] opening billing on a form', async ({page}) => {
  await boot(page, weekly(), {hash:'#/songs'});
  await putLedger(page, ledger(4, 3));
  await page.goto('/#/lesson-home');
  await expect(page.locator('[data-lt-pass]')).toHaveAttribute('data-level', 'low');
  await expect(page.locator('[data-lt-pass]')).toContainText('1회 남음 · 곧 소진 / 4회');
  await shot(page, 'lesson-tab-1-left');
  // The last one taken too, as billing records it: a deduction for L4 (11-28).
  const used = ledger(4, 3);
  used.deductions.push({id:'d4', passId:'p1', lessonId:'L4', legacyRef:'', date:'2026-11-28', start:'19:00', end:'20:00', status:'completed', units:100, memo:'', student:'', createdAt:'2026-11-28T12:00:00Z', updatedAt:'2026-11-28T12:00:00Z', version:1});
  await putLedger(page, used);
  await page.goto('/#/songs'); await page.goto('/#/lesson-home');
  const card = page.locator('[data-lt-lesson]');
  await expect(card).toHaveAttribute('data-level', 'empty');
  await expect(card).toContainText('레슨권을 다 썼어요');
  await expect(card).toContainText('다음 레슨 · 12/12 토 19:00');
  await expect(card.locator('[data-lt-pay]')).toHaveAttribute('href', 'billing/?open=payment');
  await shot(page, 'lesson-tab-0-left');
  // Nothing here deducts or writes: the ledger is as it was put.
  expect((await ledgers(page)).map(d => d.revision)).toEqual([2]);
  // 결제 등록: billing opens its 레슨권 form (no pass has lessons left, so a payment alone would add none) and saves nothing.
  await page.locator('[data-lt-pay]').click();
  await expect(page).toHaveURL(/billing\/\?open=payment/);
  await expect(page.locator('#pass-layer')).toBeVisible();
  expect((await ledgers(page)).map(d => d.revision)).toEqual([2]);
});

test('dock: 오늘 · 내 곡 · 레슨 · 성장; old 기록 addresses open with their new owner lit', async ({page}) => {
  await boot(page, weekly(), {hash:'#/songs'});
  await expect(dock(page)).toHaveText(['오늘', '내 곡', '레슨', '성장']);
  await expect(page.locator('nav.v-nav')).toHaveAttribute('data-dock', '4');
  // Each from a tab that is not in its tabFrom (those keep their behaviour), so the address shows its own owner.
  for (const [hash, tab] of [['#/calendar', 'growth'], ['#/lessons', 'lesson'], ['#/homework', 'lesson'], ['#/lesson/L4', 'lesson'], ['#/issues', 'lesson'], ['#/practices', 'growth'], ['#/performances', 'songs'], ['#/plan/day/2026-12-05', 'growth'], ['#/journal', 'growth']]) {
    const from = tab === 'lesson' ? 'songs' : 'lesson';
    await page.goto(from === 'songs' ? '/#/songs' : '/#/lesson-home');
    await expect(lit(page)).toHaveAttribute('data-nav', from);      // settle on the starting tab first
    await page.goto('/' + hash);
    await expect(lit(page), hash).toHaveAttribute('data-nav', tab);
  }
  // 성장 › 달력 is the existing calendar under the 성장 tabs, with its own buttons.
  await page.goto('/#/vocal-growth');
  await expect(page.locator('[data-growth-tab]')).toHaveText(['요약', '달력', '지표', '곡']);
  await page.locator('[data-growth-tab="calendar"]').click();
  await expect(page).toHaveURL(/#\/calendar$/);
  await expect(page.locator('[data-growth-tab="calendar"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.rt-cal')).toBeVisible();
  await expect(page.locator('.rt-links a')).toHaveText(['레슨', '디렉션', '연습 기록', '나의 공연']);
  await expect(page.locator('#top [data-add]')).toBeVisible();
  await expect(lit(page)).toHaveAttribute('data-nav', 'growth');
  await shot(page, 'growth-calendar');
  // The calendar's 레슨 link still opens the lesson list.
  await page.locator('.rt-links a[href="#/lessons"]').click();
  await expect(page.locator('#top h1')).toHaveText('레슨 목록');
  // 오늘's own dock (shadow root) says the same four.
  await page.goto('/#/home');
  const home = page.locator('[data-approved-home-host] > *');
  await expect(home.locator('.vz-nav-item span')).toHaveText(['오늘', '내 곡', '레슨', '성장']);
  await home.locator('.vz-nav-item[data-nav="lesson-home"]').click();
  await expect(page).toHaveURL(/#\/lesson-home$/);
});

test('오늘: one compact next-lesson row with 레슨권 3회, opening the 레슨 tab; the lesson-day card replaces it on the day before', async ({page}) => {
  await boot(page, weekly(), {hash:'#/songs'});
  await putLedger(page, ledger(4, 1));
  await page.goto('/#/home');
  const home = page.locator('[data-approved-home-host] > *'), row = home.locator('[data-lesson-row]');
  await expect(row.locator('b')).toHaveText('다음 레슨 · 토 19:00 · 7일 뒤');
  await expect(row.locator('[data-lesson-row-chip]')).toHaveText('레슨권 3회');
  await expect(home.locator('.vz-up-card[data-row="lesson"]')).toHaveCount(0);
  await expect(home.locator('[data-lesson-day]')).toHaveCount(0);
  await shot(page, 'today-row');
  await row.locator('[data-lesson-row-open]').click();
  await expect(page).toHaveURL(/#\/lesson-home$/);
});
test('오늘 on the day before the lesson: the lesson-day card only, no second row', async ({page}) => {
  await boot(page, weekly(), {hash:'#/home', time:'2026-12-11T03:00:00.000Z'});
  const home = page.locator('[data-approved-home-host] > *');
  await expect(home.locator('[data-lesson-day]')).toHaveCount(1);
  await expect(home.locator('[data-lesson-row]')).toHaveCount(0);
});

test('설정: 레슨 받아요 off hides 레슨 (3-item dock) and deletes nothing; on brings it back; 레슨비 기록 hides the 레슨권', async ({page}) => {
  await boot(page, weekly(), {hash:'#/songs'});
  await putLedger(page, ledger(4, 1));
  await page.goto('/#/settings');
  const before = JSON.parse(await stored(page));
  const lessons = page.locator('[data-lt-switch="lessons"]'), fees = page.locator('[data-lt-switch="fees"]');
  await expect(lessons).toHaveAttribute('aria-checked', 'true');
  await expect(fees).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-lt-setting="lessons"]')).toContainText('기록은 지우지 않아요');
  await page.locator('[data-lt-setting]').first().scrollIntoViewIfNeeded();
  await shot(page, 'settings-switches');
  // Opening 설정 wrote nothing.
  expect(JSON.parse(await stored(page)).practicePlans).toEqual(before.practicePlans);
  await lessons.click();
  await expect(dock(page)).toHaveText(['오늘', '내 곡', '성장']);
  await expect(page.locator('nav.v-nav')).toHaveAttribute('data-dock', '3');
  await expect(fees).toBeDisabled();
  let after = JSON.parse(await stored(page));
  expect(after.lessons).toEqual(before.lessons);
  expect(after.issues).toEqual(before.issues);
  expect(after.practicePlans.find(p => p.id === 'lesson-profile')).toMatchObject({kind:'lesson-profile', v:1, lessons:false, fees:true});
  // A 레슨 address still opens, with the tab you came from lit.
  await page.goto('/#/songs'); await page.goto('/#/lessons');
  await expect(page.locator('#top h1')).toHaveText('레슨 목록');
  await expect(lit(page)).toHaveAttribute('data-nav', 'songs');
  await page.goto('/#/home');
  const home = page.locator('[data-approved-home-host] > *');
  await expect(home.locator('.vz-nav-item:not([hidden]) span')).toHaveText(['오늘', '내 곡', '성장']);
  await expect(home.locator('[data-lesson-row]')).toHaveCount(0);
  await shot(page, 'dock-3');
  await page.goto('/#/settings');
  await lessons.click();
  await expect(dock(page)).toHaveText(['오늘', '내 곡', '레슨', '성장']);
  await fees.click();
  after = JSON.parse(await stored(page));
  expect(after.practicePlans.find(p => p.id === 'lesson-profile')).toMatchObject({lessons:true, fees:false});
  await page.goto('/#/lesson-home');
  await expect(page.locator('[data-lt-lesson]')).toBeVisible();
  await expect(page.locator('[data-lt-pass]')).toHaveCount(0);
  await expect(page.locator('#top [data-lt-billing]')).toHaveCount(0);
  expect((await ledgers(page)).map(d => d.revision)).toEqual([2]);
});

test('inference: an account with lessons never sees the lesson questions, and opening screens writes nothing', async ({page}) => {
  await boot(page, weekly(), {hash:'#/home'});
  const first = await stored(page);
  for (const hash of ['#/lesson-home', '#/settings', '#/calendar', '#/home']) { await page.goto('/' + hash); await page.waitForTimeout(250); }
  await page.evaluate(() => VZ.onboarding?.check?.());
  await page.waitForTimeout(400);
  await expect(page.locator('[data-onb-lesson]')).toHaveCount(0);
  expect(await page.evaluate(() => VZ.lessonProfile.state())).toMatchObject({lessons:true, fees:true, source:'inferred', ask:false});
  expect(await stored(page)).toBe(first);
});

/* ---------- first run: the four questions (app/onboarding.js) ---------- */
const STUB = "window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:'ui-test-user',email:'test@example.invalid'}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{access_token:'t'}}})},storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:'/x.wav'},error:null}),upload:async()=>({error:null}),remove:async()=>({error:null})})},rpc:async()=>({data:null,error:null}),from:()=>{const c={};for(const m of ['select','eq','is','in','order','range','limit','upsert','update','delete','maybeSingle'])c[m]=()=>c;c.then=r=>r({data:[],error:null});return c}})};";
/** A brand-new account (as tests/onboarding.spec.cjs boots it): nothing stored, no billing ledger. */
async function fresh(page) {
  page.__errors = []; page.on('pageerror', e => page.__errors.push(e.message));
  await page.clock.install({time:new Date('2026-12-05T10:00:00+09:00')});
  await page.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:STUB}));
  await page.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await page.route('**/*.supabase.co/**', r => r.abort());
  await page.goto('/#/home');
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await page.evaluate(() => { const M = VZ.media; M.cached = () => []; M.list = async () => []; M.cloudError = () => ''; window.vzipCloudSynced = () => true; VZ.onboarding.check(); });
}
const q = page => page.locator('[data-onb-lesson]');
const profile = async page => (JSON.parse(await stored(page) || '{}').practicePlans || []).find(p => p.id === 'lesson-profile') || null;

test('first run: "아니요, 혼자 연습해요" writes lessons = no and the dock has three items', async ({page}) => {
  await fresh(page);
  await expect(q(page)).toHaveAttribute('data-onb-lesson', '1');
  await expect(q(page).locator('h2')).toHaveText('레슨 받고 있어요?');
  await shot(page, 'q1-lessons');
  expect(await profile(page)).toBeNull();
  await page.locator('[data-onb-lq-take="0"]').click();
  expect(await profile(page)).toBeNull(); // choosing is not answering: 다음 is the tap that writes
  await page.locator('[data-onb-lq-next]').click();
  await expect(page.locator('[data-onb-step="0"]')).toBeVisible(); // on to 처음 안내
  expect(await profile(page)).toMatchObject({kind:'lesson-profile', v:1, lessons:false, fees:false});
  await page.locator('[data-onb-later]').click();
  await page.goto('/#/songs');
  await expect(dock(page)).toHaveText(['오늘', '내 곡', '성장']);
  expect(await ledgers(page)).toEqual([]);
  expect(page.__errors).toEqual([]);
});

test('first run: "네" with the next lesson and fees makes one lesson, one pass, one payment and one adjustment (남은 3회), once', async ({page, browserName}) => {
  test.fixme(browserName === 'webkit', 'WebKit (ui workflow, 2026-12-10): a page error for the media server request (access control checks) — not reproduced here (no WebKit in this environment); to be checked on a WebKit run or a real iPhone');
  await fresh(page);
  await page.locator('[data-onb-lq-take="1"]').click();
  await page.locator('[data-onb-lq-next]').click();
  await expect(q(page)).toHaveAttribute('data-onb-lesson', '2');
  await page.locator('[name="lqSince"]').selectOption('2025-03');
  await page.locator('[name="lqTeacher"]').fill('가상 선생');
  await page.locator('[name="lqWeekday"]').selectOption('2'); // 화요일
  await page.locator('[name="lqTime"]').fill('19:00');
  await page.locator('[data-onb-lq-every="7"]').click();
  await shot(page, 'q2-since');
  await page.locator('[data-onb-lq-next]').click();
  await expect(q(page)).toHaveAttribute('data-onb-lesson', '3');
  await page.locator('[data-onb-lq-fees="1"]').click();
  await shot(page, 'q3-fees');
  await page.locator('[data-onb-lq-next]').click();
  await expect(q(page)).toHaveAttribute('data-onb-lesson', '4');
  await page.locator('[name="lqCount"]').fill('4');
  await page.locator('[name="lqAmount"]').fill('280000');
  await page.locator('[name="lqUsed"]').fill('1');
  await expect(page.locator('[data-onb-lq-left]')).toContainText('남은 레슨3회');
  await expect(q(page)).toContainText('날짜를 모르면 오늘 날짜로 적고 메모를 남겨요.');
  await shot(page, 'q4-fees-now');
  expect(await profile(page)).toBeNull();
  expect(await ledgers(page)).toEqual([]);
  await page.locator('[data-onb-lq-start]').click();
  await expect(page.locator('[data-onb-step="0"]')).toBeVisible({timeout:30000});
  const p = await profile(page), data = JSON.parse(await stored(page));
  expect(p).toMatchObject({lessons:true, fees:true, since:'2025-03'});
  const made = data.lessons.filter(l => l.origin === 'lesson-setup');
  expect(made).toHaveLength(1);
  expect(made[0]).toMatchObject({id:'lesson-setup-20261208', date:'2026-12-08', startTime:'19:00', endTime:'20:00', teacher:'가상 선생', status:'scheduled'});
  expect(R.ruleOf(data, made[0])).toBe(7);
  let docs = await ledgers(page);
  expect(docs).toHaveLength(1);
  const doc = docs[0], live = k => doc[k].filter(r => !r.voidedAt);
  expect(live('passes')).toHaveLength(1); expect(live('payments')).toHaveLength(1); expect(live('adjustments')).toHaveLength(1); expect(live('deductions')).toHaveLength(0);
  expect(live('passes')[0]).toMatchObject({name:'레슨권 4회', totalUnits:400, amount:280000, teacher:'가상 선생'});
  expect(live('payments')[0]).toMatchObject({date:'2026-12-05', amount:280000, kind:'payment', reference:'vzip-setup-1', memo:'날짜 모름 · 처음 설정'});
  expect(live('adjustments')[0]).toMatchObject({unitsDelta:-100, amountDelta:0});
  // No lesson rows were made for the lesson already used.
  expect(data.lessons).toHaveLength(1);
  // Asked again from 설정 with the same answers: nothing is added twice.
  await page.locator('[data-onb-later]').click();
  await page.goto('/#/onboarding?lesson=1');
  await page.locator('[data-onb-lq-next]').click();
  await page.locator('[name="lqWeekday"]').selectOption('2'); await page.locator('[name="lqTime"]').fill('19:00');
  await page.locator('[data-onb-lq-next]').click();
  await page.locator('[data-onb-lq-next]').click();
  await page.locator('[name="lqCount"]').fill('4'); await page.locator('[name="lqAmount"]').fill('280000'); await page.locator('[name="lqUsed"]').fill('1');
  await page.locator('[data-onb-lq-start]').click();
  await expect(page).toHaveURL(/#\/settings$/, {timeout:30000});
  docs = await ledgers(page);
  expect(docs[0].passes).toHaveLength(1); expect(docs[0].payments).toHaveLength(1); expect(docs[0].adjustments).toHaveLength(1);
  expect(JSON.parse(await stored(page)).lessons).toHaveLength(1);
  await page.goto('/#/lesson-home');
  await expect(page.locator('[data-lt-pass]')).toContainText('3회 남음 / 4회');
  await expect(page.locator('[data-lt-lesson] .lt-next-words strong')).toHaveText('12/8 화 19:00');
  await shot(page, 'dock-4-after-setup');
  expect(page.__errors).toEqual([]);
});
