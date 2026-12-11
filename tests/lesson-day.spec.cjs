// 레슨 날 흐름 (app/lesson-day.js, app/lesson-day-model.js, app/lesson-repeat-model.js, app/point-word.js): 반복 레슨 일정
// (add → complete → the next lesson once), the 홈 레슨 카드 by a fixed clock (전 · 중 · 후), 레슨 정리 during the lesson
// (+ 디렉션 first, ● 녹음, 숙제 at any time, 레슨비 and 레슨 완료 at the bottom; the deduction only in the existing
// completion question), the in-lesson "같은 디렉션?" mark instead of a question, "지난번이랑 같은 디렉션이에요?" after the
// lesson, the AI 같은 디렉션 찾기 with a stubbed vzipCloudCoach, the score viewer's 디렉션 panel with a 디렉션별 녹음 (fake
// microphone, stand-in MR) attached as 전 and changed in one tap, the MR starting one measure before the 디렉션, and the
// word: "문제" and "챌린지" nowhere on these screens. Opening the screens writes nothing. Invented data and a fixed
// clock (Asia/Seoul); no live account, cloud, billing ledger or AI — this is not iPhone, iPad or cloud verification.
const {test, expect} = require('@playwright/test');
const {KEY, IM, base, boot} = require('./helpers/issues-fixture.cjs');
const SHOTS = process.env.LD_SHOTS || '';
require('./legacy-session-mode.cjs')(test, {approvedHome:true});
test.use({timezoneId:'Asia/Seoul'});
test.afterEach(async ({page}) => expect(page.__errors || []).toEqual([]));

const KST = (ymd, hm) => ymd + 'T' + hm + ':00+09:00';
const at = (ymd, hm = '12:00') => Date.parse(KST(ymd, hm));
const lesson = (id, date, extra = {}) => ({id, date, startTime:'20:00', endTime:'21:00', place:'연습실 가', teacher:'가상 선생', status:'scheduled', songIds:['s1', 's2'], songId:'s1', feedback:'', created:at('2026-11-01'), updatedAt:1, ...extra});
/** An earlier lesson with one grouped 디렉션 on s1 measures 12–14, and today's lesson LD (12-05 20:00–21:00) with two
 * 디렉션: 30마디 and 13마디 (the second overlaps the old one: a "같은 디렉션?" candidate). */
function day() {
  const d = base({lessons:[lesson('L0', '2026-11-28', {status:'done'}), lesson('LD', '2026-12-05')]});
  IM.addPoint(d, {text:'고음에서 턱이 들림', lessonId:'L0', songId:'s1', measures:{from:12, to:14}}, {now:at('2026-11-28', '20:30'), uid:'old'});
  IM.createIssue(d, {title:'고음에서 턱이 들림', songIds:['s1'], pointIds:['point:old']}, {now:at('2026-11-28', '20:40'), uid:'G1'});
  IM.addPoint(d, {text:'숨을 미리 마시기', lessonId:'LD', songId:'s1', measures:{from:30, to:30}}, {now:at('2026-12-05', '20:10'), uid:'a'});
  IM.addPoint(d, {text:'소리가 얇아져요', lessonId:'LD', songId:'s1', measures:{from:13, to:13}}, {now:at('2026-12-05', '20:15'), uid:'b'});
  for (const k of ['issues', 'scoreAnnotations']) for (const row of d[k]) row.updatedAt ??= row.created || 1;
  return d;
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({path:SHOTS + '/' + name + '.png'}); };
const go = (page, hash) => page.evaluate(h => { location.hash = h; }, hash);
const db = page => page.evaluate(() => JSON.parse(JSON.stringify(VZ.db)));
const stored = page => page.evaluate(k => (window.VzipAccountScope?.storage || localStorage).getItem(k), KEY);
const homeCard = page => page.locator('[data-approved-home-host] > *').locator('[data-lesson-day]');
const sheet = (page, name) => page.getByRole('dialog', {name});
const wrap = page => page.locator('[data-lesson-wrap]');
const row = (page, id) => wrap(page).locator('[data-ld-pt="' + id + '"]');
/** The words the person must not see on these screens (the home card lives in a shadow root). */
async function noOldWords(page) {
  const text = await page.evaluate(() => document.body.innerText + [...document.querySelectorAll('*')].map(e => e.shadowRoot?.textContent || '').join(''));
  expect(text).not.toMatch(/문제|챌린지/);
}
/** On the screens of this work (레슨 정리, the home lesson card, the viewer panel) 숙제 is a 디렉션 too (owner 2026-12-06). */
// Owner 2026-12-08 brought 숙제 back for the finish ("[지켰어요] 3번이면 숙제 완료", "숙제 끝낸 뒤 또 나옴"): only that word is allowed.
const noHomeworkWord = async locator => expect((await locator.evaluate(e => e.innerText || e.textContent)).replace(/숙제 끝/g, '')).not.toMatch(/숙제|지적|문제|챌린지/);
/** 레슨비 정산 stand-ins: a ledger with one pass, "completing deducts 1회", and counters for every way a deduction starts
 * (VZ.billingAutoSync after a completion, VZ.billingLessonAction from the lesson card). */
const fakeBilling = page => page.evaluate(() => {
  window.__billing = {sync:0, action:0};
  VZ.billingLedger = async () => ({owner:'device', passes:[{id:'pass-1', totalUnits:400}], deductions:[], adjustments:[], payments:[]});
  VZ.billingStatusOf = () => null;
  VZ.billingAutoPreview = async l => l && l.status === 'scheduled' ? {units:100, text:'1회'} : null;
  VZ.billingAutoSync = () => { window.__billing.sync++; };
  VZ.billingLessonAction = async () => { window.__billing.action++; return {ok:true, message:''}; };
});
const billing = page => page.evaluate(() => window.__billing);
/** The home card on its own: 오늘의 목표 asks once on a new day's first visit (another feature), so that sheet is closed. */
const homeShot = async (page, name) => { if (!SHOTS) return; await page.evaluate(() => VZ.closeSheets()); await homeCard(page).scrollIntoViewIfNeeded(); await shot(page, name); };

test('반복: 매주 on a new lesson → 레슨 완료 makes the next lesson once, a week later, without the finished lesson\'s results', async ({page}) => {
  await boot(page, base({lessons:[]}), {time:KST('2026-12-05', '21:30')});
  await page.evaluate(() => VZ.lessonSheet({date:'2026-12-05'}));
  const s = sheet(page, '레슨 일정 추가');
  await s.locator('[name=start]').fill('18:00');
  await s.locator('[name=end]').fill('19:00');
  await expect(s.locator('[data-lesson-repeat] option')).toHaveText(['안 함', '매주', '2주마다']);
  await s.locator('[data-lesson-repeat]').selectOption('7');
  await expect(s.locator('[data-lesson-repeat-note]')).toContainText('같은 요일·시간으로 다음 레슨');
  await s.locator('[data-lesson-repeat]').scrollIntoViewIfNeeded();
  await shot(page, 'repeat-option');
  await page.locator('button[form=lesson-form]').click();
  await expect(page).toHaveURL(/#\/lesson\//);
  let d = await db(page);
  const first = d.lessons[0];
  expect(first.repeat).toEqual({every:7, slot:'2026-12-05', start:'18:00', end:'19:00'});
  expect(first.seriesId).toMatch(/^series-/);
  await expect(page.locator('[data-lesson-repeat-line]')).toHaveText('매주 반복');
  await expect(page.locator('[data-set="cancelled"]')).toHaveText('이번 주 쉬기');
  await page.locator('[data-set="done"]').click();
  await expect(page.locator('.toast')).toContainText('다음 레슨(');
  d = await db(page);
  const next = d.lessons.filter(l => l.seriesId === first.seriesId && l.id !== first.id);
  expect(next).toHaveLength(1);
  expect(next[0]).toMatchObject({id:'rep-' + first.seriesId + '-20261212', date:'2026-12-12', startTime:'18:00', endTime:'19:00', status:'scheduled', feedback:'', memo:'', recordings:[]});
  expect(next[0]).not.toHaveProperty('billingDeductionId');
  // 예정으로 되돌리기 → 레슨 완료 again: still one next lesson.
  await page.locator('[data-set="scheduled"]').click();
  await page.locator('[data-set="done"]').click();
  await expect.poll(async () => (await db(page)).lessons.find(l => l.id === first.id).status).toBe('done');
  expect((await db(page)).lessons.filter(l => l.seriesId === first.seriesId)).toHaveLength(2);
});

test('홈 레슨 카드: 내일 → 오늘 전 → 중 (악보 열기 · 디렉션 적기, the same size) → 후 (남은 것 n개), by a fixed clock; nothing written', async ({page}) => {
  await boot(page, day(), {time:KST('2026-12-04', '21:00')});
  await fakeBilling(page);
  const card = homeCard(page);
  await expect(card).toHaveAttribute('data-state', 'before');
  await expect(card.locator('h2')).toHaveText('내일 20:00 레슨 · 곡 2');
  const before = await stored(page);
  await page.clock.fastForward('20:00:00'); // 12-05 17:00
  await expect(card.locator('h2')).toHaveText('오늘 20:00 레슨 · 곡 2');
  await expect(card.locator('[data-ld-go]')).toHaveText(['레슨 준비', '악보 열기']);
  await homeShot(page, 'home-card-before');
  await noOldWords(page);
  await page.clock.fastForward('03:30:00'); // 20:30
  await expect(card).toHaveAttribute('data-state', 'during');
  await expect(card.locator('h2')).toHaveText('레슨 중 · 21:00까지');
  await expect(card.locator('[data-ld-go]')).toHaveText(['악보 열기', '디렉션 적기']);
  const [a, b] = await card.locator('[data-ld-go]').evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
  expect(a).toEqual(b);
  expect(a[1]).toBeGreaterThanOrEqual(48);
  await homeShot(page, 'home-card-during');
  await page.clock.fastForward('01:00:00'); // 21:30
  await expect(card).toHaveAttribute('data-state', 'after');
  // What is left, without "레슨 정리" or "했어요" (owner 2026-12-11): 디렉션 yes · 이번 주 no · 레슨비 not yet.
  await expect(card.locator('h2')).toHaveText('레슨 뒤 남은 것 2개');
  await expect(card.locator('[data-ld-go]')).toHaveText(['디렉션 적기']);
  expect(await page.evaluate(() => [...document.querySelectorAll('*')].map(e => e.shadowRoot?.textContent || '').join(''))).not.toMatch(/레슨 정리|했어요/);
  await expect(card.locator('.ld-home-steps li')).toHaveText(['✓ 디렉션', '이번 주', '레슨비']);
  await noHomeworkWord(card);
  await homeShot(page, 'home-card-after');
  await noOldWords(page);
  expect(await stored(page)).toBe(before);
  expect(await billing(page)).toEqual({sync:0, action:0});
  await page.evaluate(() => VZ.closeSheets()); // 오늘의 목표 asks once on a new day's first visit (another feature)
  await card.locator('[data-ld-go="wrap"]').click();
  await expect(page).toHaveURL(/#\/lesson\/LD\?at=directions$/); // the one lesson screen, at its 디렉션 (owner 2026-12-10)
  await expect(wrap(page)).toBeInViewport();
  // Two days after the end: no card any more (the lesson is still 예정; the 지난 레슨 결과 reminders take over).
  await go(page, '#/home');
  await expect(homeCard(page)).toHaveAttribute('data-state', 'after');
  await page.clock.fastForward('48:00:00');
  await expect(homeCard(page)).toHaveCount(0);
});

test('레슨 정리 during the lesson: + 디렉션 and + 할 일 디렉션 first, ● 녹음 and "이번 주" on each, the quiet "같은 디렉션?" mark, then 레슨비 and 레슨 완료 with the existing billing question', async ({page}) => {
  await boot(page, day(), {time:KST('2026-12-05', '20:30')});
  await fakeBilling(page);
  const before = await stored(page);
  await go(page, '#/lesson/LD');
  await expect(wrap(page)).toHaveAttribute('data-state', 'during');
  // The lesson screen: 레슨 완료 in its head card, then the 디렉션 part — + 디렉션 · + 할 일 디렉션 · the list (이번 주 on each) —
  // before 피드백. No 숙제 part, no second screen.
  const order = await page.locator('#view').locator('[data-set="done"], [data-ld-add], [data-ld-todo-new], [data-ld-points], [data-fb], [data-fb2]')
    .evaluateAll(els => els.map(e => Object.keys(e.dataset)[0]));
  expect(order.slice(0, 5)).toEqual(['set', 'ldAdd', 'ldTodoNew', 'ldPoints', 'fb']);
  await expect(page.locator('[data-lesson-wrap-link]')).toHaveCount(0);
  await expect(wrap(page).locator('[data-ld-add]')).toContainText('한 줄 디렉션');
  await expect(wrap(page).locator('[data-ld-todo-new]')).toHaveText('할 일 디렉션');
  await expect(wrap(page).locator('[data-ld-points] [data-ld-week]')).toHaveText(['이번 주', '이번 주']);
  await expect(wrap(page).locator('[data-ld-week][aria-pressed=true]')).toHaveCount(0);
  await noHomeworkWord(wrap(page));
  await expect(wrap(page).locator('#ld-points-title')).toHaveText('디렉션');
  // In measure order, each with ● 녹음.
  await expect(wrap(page).locator('[data-ld-points] .ld-pt-text')).toHaveText(['소리가 얇아져요', '숨을 미리 마시기']);
  await expect(wrap(page).locator('[data-ld-points] [data-ld-rec]')).toHaveCount(2);
  // 13마디 overlaps the old 12–14마디 디렉션: a quiet mark, no question.
  await expect(row(page, 'point:b').locator('[data-ld-same]')).toHaveText('같은 디렉션일 수 있어요 · 확인');
  await expect(row(page, 'point:a').locator('[data-ld-same]')).toHaveCount(0);
  await expect(page.locator('[data-ld-complete-note]')).toHaveText('완료로 기록할 때 레슨권 1회 차감을 먼저 물어봐요.');
  await expect(wrap(page).locator('[data-ld-progress]')).toHaveAttribute('data-done', '1');
  await expect(wrap(page).locator('[data-ld-progress]')).toHaveText('남은 것 2개 · 이번 주 · 레슨비 · 다 안 해도 돼요'); // what is left, by name
  await shot(page, 'lesson-wrap-during');
  await noOldWords(page);
  expect(await stored(page)).toBe(before); // opening writes nothing
  // + 한 줄 디렉션 during the lesson: the same place as the old 디렉션, yet no question pops up — the mark instead.
  await wrap(page).locator('[data-ld-add]').click();
  const add = sheet(page, '디렉션 추가');
  await add.locator('textarea[name=text]').fill('고음에서 턱이 또 들려요');
  await add.locator('[data-iss-more] summary').click(); // 마디 · 분류 are folded (글만 적어도 돼요)
  await add.locator('select[name=song]').selectOption('s1');
  await add.locator('[name=from]').fill('12');
  await page.locator('button[form=iss-point-form]').click();
  await expect(add).toHaveCount(0);
  await page.waitForTimeout(300);
  await expect(sheet(page, '지난번이랑 같은 디렉션이에요?')).toHaveCount(0);
  let d = await db(page);
  const added = d.scoreAnnotations.find(p => p.text === '고음에서 턱이 또 들려요');
  expect(added).toMatchObject({lessonId:'LD', songId:'s1', measures:{from:12, to:12}});
  expect(added).not.toHaveProperty('issueId');
  // Owner 2026-12-08: a 디렉션 written for the latest lesson is this week's homework at once (0/3), in the same write.
  expect(d.assignments.filter(t => t.pointId === added.id)).toEqual([expect.objectContaining({lessonId:'LD', status:'active', auto:true})]);
  await expect(row(page, added.id).locator('[data-ld-week]')).toHaveAttribute('aria-pressed', 'true');
  await expect(row(page, added.id).locator('[data-hw-keep]')).toHaveText('지켰어요 0/3');
  await expect(row(page, added.id).locator('[data-ld-same]')).toBeVisible();
  // Resolved later, by a tap: the mark opens the question; 같아요 links to the old one.
  await row(page, 'point:b').locator('[data-ld-same]').click();
  const same = sheet(page, '지난번이랑 같은 디렉션이에요?');
  await expect(same.locator('[data-iss-same-id="issue:G1"]')).toContainText('같은 마디');
  await noOldWords(page);
  await shot(page, 'same-direction-suggestion');
  await same.locator('[data-iss-same-id="issue:G1"] [data-iss-same-yes]').click();
  await expect.poll(async () => (await db(page)).scoreAnnotations.find(p => p.id === 'point:b').issueId).toBe('issue:G1');
  await expect(row(page, 'point:b').locator('[data-ld-same]')).toHaveCount(0);
  // "이번 주" at any time, one tap: exactly one assignments row, linked to the point and the lesson (the data as before).
  // (The 디렉션 added above has its own row already; the rows below are point:a's and the 할 일 디렉션's.)
  const autoRow = (await db(page)).assignments.find(t => t.pointId === added.id);
  const tasks = async () => ((await db(page)).assignments || []).filter(t => t.id !== autoRow.id);
  const week = () => row(page, 'point:a').locator('[data-ld-week]');
  expect(await tasks()).toEqual([]);
  await week().click();
  await expect(week()).toHaveAttribute('aria-pressed', 'true');
  let t = await tasks();
  expect(t).toHaveLength(1);
  expect(t[0]).toMatchObject({title:'숨을 미리 마시기', pointId:'point:a', lessonId:'LD', lessonIds:['LD'], songId:'s1', status:'active', startDate:'2026-12-05'});
  expect(await page.evaluate(() => [VZ.directionWeek.isOn('point:a', 'LD'), VZ.directionWeek.isOn('point:b', 'LD'), VZ.directionWeek.rows('LD').length])).toEqual([true, false, 2]) // with the auto row of the 디렉션 added above;
  await expect(wrap(page).locator('[data-ld-week-count]')).toHaveAttribute('data-ld-week-count', '2');
  // Off asks first; 취소 changes nothing; 빼기 takes the row off as the existing delete does (a tombstone).
  await week().click();
  let ask = sheet(page, '이번 주에서 빼기');
  await expect(ask).toContainText('‘숨을 미리 마시기’를 이번 주에서 뺄까요?');
  await ask.getByRole('button', {name:'취소'}).click();
  expect(await tasks()).toEqual(t);
  await week().click();
  await sheet(page, '이번 주에서 빼기').getByRole('button', {name:'빼기'}).click();
  await expect(week()).toHaveAttribute('aria-pressed', 'false');
  d = await db(page);
  expect(d.assignments.filter(x => x.pointId === 'point:a')).toEqual([]);
  expect(d.deleted.assignments).toContain(t[0].id);
  // On again: one new row. Finished ([지켰어요] ×3), it shows ✓ 숙제 끝 in green and one tap on 이번 주 makes the SAME row active.
  await week().click();
  t = await tasks();
  expect(t).toHaveLength(1);
  for (const n of [1, 2, 3]) await row(page, 'point:a').locator('[data-hw-keep]').click();
  await expect(row(page, 'point:a').locator('[data-hw-done]')).toHaveText('✓ 끝 3/3');
  await expect(week()).toHaveAttribute('aria-pressed', 'false');
  await week().click();
  await expect(week()).toHaveAttribute('aria-pressed', 'true');
  const again = await tasks();
  expect(again).toHaveLength(1);
  expect(again[0]).toMatchObject({id:t[0].id, status:'active'});
  expect(again[0]).not.toHaveProperty('doneAt');
  await expect(row(page, 'point:a').locator('[data-hw-keep]')).toHaveText('지켰어요 0/3'); // a new count; the old taps stay in the row
  expect(again[0].kept).toHaveLength(3);
  // + 할 일 디렉션: a row of its own (no pointId), [했어요 n/3]; 3 taps finish it, 되돌리기 takes the last one back.
  await wrap(page).locator('[data-ld-todo-new]').click();
  // The one 할 일 디렉션 sheet (the same as on the list and the song page, owner 2026-12-11): 무엇을 · 곡, the rest folded.
  const todo = page.getByRole('dialog', {name:'할 일 디렉션', exact:true});
  await noHomeworkWord(todo);
  await expect(todo.locator('[data-task-more]')).not.toHaveAttribute('open', '');
  await expect(todo.locator('[name=lesson]')).toHaveValue('LD');
  await todo.locator('textarea[name=title]').fill('후렴 숨 위치 표시하기');
  await todo.locator('select[name=song]').selectOption('s2');
  await page.locator('button[form=task-form]').click();
  await expect(todo).toHaveCount(0);
  t = await tasks();
  expect(t).toHaveLength(2);
  const own = t.find(x => !x.pointId);
  expect(own).toMatchObject({title:'후렴 숨 위치 표시하기', songId:'s2', lessonId:'LD', status:'active'});
  const todoRow = wrap(page).locator('[data-ld-todo="' + own.id + '"]');
  await expect(todoRow.locator('[data-ld-todo-done]')).toHaveCount(0);
  await expect(todoRow.locator('[data-hw-keep]')).toHaveText('지켰어요 0/3');
  for (const n of [1, 2, 3]) await todoRow.locator('[data-hw-keep]').click();
  await expect(todoRow.locator('[data-hw-done]')).toHaveText('✓ 끝 3/3');
  expect((await tasks()).find(x => x.id === own.id)).toMatchObject({status:'done', doneBy:'kept'});
  await page.locator('.hw-toast [data-hw-undo]').click();
  await expect(todoRow.locator('[data-hw-keep]')).toHaveText('지켰어요 2/3');
  expect(await tasks()).toHaveLength(2);
  await expect(wrap(page).locator('[data-ld-week-count]')).toHaveAttribute('data-ld-week-count', '3');
  await noHomeworkWord(wrap(page));
  await row(page, 'point:b').scrollIntoViewIfNeeded();
  await shot(page, 'lesson-wrap-this-week');
  // Nothing sideways at 320 px (one-hand phones) with the two add buttons and the toggles.
  await page.setViewportSize({width:320, height:700});
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.ld-pt, .ld-adds')].every(e => e.scrollWidth <= e.clientWidth + 1))).toBe(true);
  await page.setViewportSize({width:390, height:844});
  await noOldWords(page);
  expect(await billing(page)).toEqual({sync:0, action:0}); // nothing deducted by any of this
  // 레슨 완료: the existing question says what is deducted; 취소 keeps the lesson 예정 and deducts nothing.
  await page.locator('[data-set="done"]').click();
  ask = sheet(page, '레슨 완료');
  await expect(ask).toContainText('레슨비 정산에서 레슨권 1회가 차감돼요.');
  await ask.getByRole('button', {name:'취소'}).click();
  await expect(ask).toHaveCount(0);
  expect((await db(page)).lessons.find(l => l.id === 'LD').status).toBe('scheduled');
  await page.waitForTimeout(1500);
  expect(await billing(page)).toEqual({sync:0, action:0});
  // 완료로 기록: only now is 레슨비 정산 asked to deduct (its own automatic rule).
  await page.locator('[data-set="done"]').click();
  await sheet(page, '레슨 완료').getByRole('button', {name:'완료로 기록'}).click();
  await expect.poll(async () => (await db(page)).lessons.find(l => l.id === 'LD').status).toBe('done');
  await expect.poll(async () => (await billing(page)).sync).toBe(1);
  expect((await billing(page)).action).toBe(0);
});

test('● 녹음 on the lesson screen, on the lesson\'s own day: a lesson recording of this lesson, and the record screen names the 디렉션', async ({page}) => {
  await boot(page, day(), {time:KST('2026-12-05', '20:30')});
  await fakeBilling(page);
  await go(page, '#/lesson/LD');
  await row(page, 'point:a').locator('[data-ld-rec]').click();
  await expect(page).toHaveURL(/#\/record\?song=s1&lesson=LD&issue=[^&]+&role=take&point=point%3Aa$/);
  await expect(page.locator('[data-record-direction]')).toHaveText('디렉션 · 숨을 미리 마시기');
  await expect(page.locator('.vz-record-screen')).toContainText('레슨 녹음');
});

test('● 녹음 on the lesson screen, on another day: not a lesson recording — a practice take attached to the 디렉션', async ({page, browserName}) => {
  test.skip(browserName === 'webkit', 'the recorder needs the fake microphone, which only the Chromium projects have');
  test.setTimeout(90000);
  await boot(page, day(), {time:KST('2026-12-08', '11:00')});
  await fakeBilling(page);
  await go(page, '#/lesson/LD');
  await row(page, 'point:a').locator('[data-ld-rec]').click();
  await expect(page).toHaveURL(/#\/record\?song=s1&issue=[^&]+&role=take&point=point%3Aa$/);
  await expect(page.locator('[data-record-direction]')).toHaveText('디렉션 · 숨을 미리 마시기');
  await expect(page.locator('.vz-record-screen')).not.toContainText('레슨 녹음');
  const before = (await db(page)).lessons.find(l => l.id === 'LD').recordings || [];
  await page.getByRole('button', {name:'녹음 시작', exact:true}).click();
  await expect(page.getByRole('button', {name:'녹음 종료', exact:true})).toBeVisible();
  await page.waitForTimeout(700);
  await page.getByRole('button', {name:'녹음 종료', exact:true}).click();
  await page.locator('[data-review] [data-save]').click();
  await expect(page.locator('.ld-toast [data-ld-take-words]')).toHaveText('‘숨을 미리 마시기’에 붙였어요');
  const d = await db(page), takes = d.discoveries.filter(r => r.kind === 'take');
  expect(takes).toHaveLength(1);
  expect(takes[0]).toMatchObject({role:'take', date:'2026-12-08'});
  expect(takes[0]).not.toHaveProperty('lessonId');
  expect(d.lessons.find(l => l.id === 'LD').recordings || []).toEqual(before); // not put on the lesson
});

test('after the lesson a new 디렉션 asks "지난번이랑 같은 디렉션이에요?" (at most 3); 아니에요 writes nothing; the score sheet ticks "이 레슨 디렉션으로" only during the lesson', async ({page}) => {
  await boot(page, day(), {time:KST('2026-12-05', '21:30')});
  await go(page, '#/lesson/LD');
  await wrap(page).locator('[data-ld-add]').click();
  const add = sheet(page, '디렉션 추가');
  await add.locator('textarea[name=text]').fill('턱이 위로 올라가요');
  await add.locator('[data-iss-more] summary').click(); // 마디 · 분류 are folded (글만 적어도 돼요)
  await add.locator('select[name=song]').selectOption('s1');
  await add.locator('[name=from]').fill('13');
  await add.locator('[name=to]').fill('14');
  await page.locator('button[form=iss-point-form]').click();
  const same = sheet(page, '지난번이랑 같은 디렉션이에요?');
  await expect(same).toBeVisible();
  await expect(same.locator('[data-iss-same-id="issue:G1"]')).toContainText('고음에서 턱이 들림');
  expect(await same.locator('[data-iss-same-row]').count()).toBeLessThanOrEqual(3);
  await noOldWords(page);
  const before = await stored(page);
  await page.locator('[data-iss-same-no]').click();
  await expect(same).toHaveCount(0);
  expect(await stored(page)).toBe(before);
  // The score's 디렉션 추가 sheet (app/score-points.js): not ticked after the lesson ...
  await page.evaluate(() => VZ.scorePoints.editor('s1', {}));
  await expect(page.locator('#vz-pts-form')).toBeVisible();
  await expect(page.locator('[data-ld-lesson-check]')).toHaveCount(0);
  await page.evaluate(() => VZ.closeSheets());
  // ... ticked during it, with that lesson chosen; unticking clears the choice.
  await page.clock.setSystemTime(new Date(KST('2026-12-05', '20:40')));
  await page.evaluate(() => VZ.scorePoints.editor('s1', {}));
  const check = page.locator('[data-ld-lesson-check]');
  await expect(check).toContainText('이 레슨 디렉션으로');
  await expect(check.locator('input')).toBeChecked();
  await expect(page.locator('#vz-pts-form [name=lessonId]')).toHaveValue('LD');
  await check.locator('input').uncheck();
  await expect(page.locator('#vz-pts-form [name=lessonId]')).toHaveValue('');
});

test('AI로 같은 디렉션 찾기: the question shows exactly what is sent (디렉션 글 and 묶음 이름 only); the strict JSON answer is checked and links nothing without 같아요', async ({page}) => {
  await boot(page, day(), {time:KST('2026-12-05', '21:30')});
  await page.evaluate(() => {
    window.__ai = [];
    window.vzipCloudSignedIn = () => true;
    window.vzipCloudCoach = async input => {
      window.__ai.push(JSON.parse(JSON.stringify(input)));
      return window.__ai.length === 1 ? {note:'모르겠어요'} : {note:'```json\n[{"newPointId":"p2","groupId":"g1","reason":"둘 다 턱 이야기"},{"newPointId":"p1","groupId":"g9"},{"newPointId":"point:a","groupId":"issue:G1"}]\n```'};
    };
  });
  await go(page, '#/lesson/LD');
  const before = await stored(page);
  await wrap(page).locator('[data-ld-ai-go]').click();
  const ask = sheet(page, 'AI로 같은 디렉션 찾기');
  await expect(ask.locator('[data-ld-ai-points] li')).toHaveText(['숨을 미리 마시기', '소리가 얇아져요']);
  await expect(ask.locator('[data-ld-ai-groups] li')).toHaveText(['고음에서 턱이 들림']);
  await noOldWords(page);
  // 취소: nothing sent.
  await page.locator('[data-ld-ai-cancel]').click();
  expect(await page.evaluate(() => window.__ai.length)).toBe(0);
  // An answer that is not JSON pairs: nothing offered, nothing written.
  await wrap(page).locator('[data-ld-ai-go]').click();
  await page.locator('[data-ld-ai-send-go]').click();
  await expect(wrap(page).locator('[data-ld-ai-status]')).toHaveText('AI가 같은 디렉션을 찾지 못했어요.');
  const sent = (await page.evaluate(() => window.__ai))[0];
  expect(sent.mode).toBe('text');
  expect(JSON.parse(sent.answers[0])).toEqual({points:[{id:'p1', text:'숨을 미리 마시기'}, {id:'p2', text:'소리가 얇아져요'}], groups:[{id:'g1', title:'고음에서 턱이 들림'}]});
  // The checked pair only (unknown labels and stored ids are dropped), as a suggestion.
  await wrap(page).locator('[data-ld-ai-go]').click();
  await page.locator('[data-ld-ai-send-go]').click();
  const found = sheet(page, 'AI가 찾은 같은 디렉션');
  await expect(found.locator('[data-ld-ai-row]')).toHaveCount(1);
  await expect(found.locator('[data-ld-ai-row]')).toContainText('소리가 얇아져요');
  await expect(found.locator('[data-ld-ai-row]')).toContainText('고음에서 턱이 들림');
  expect(await stored(page)).toBe(before);
  await found.locator('[data-ld-ai-yes]').click();
  await expect.poll(async () => (await db(page)).scoreAnnotations.find(p => p.id === 'point:b').issueId).toBe('issue:G1');
  expect((await db(page)).scoreAnnotations.find(p => p.id === 'point:a')).not.toHaveProperty('issueId');
});

test('the 디렉션 word on the issue screens, the lesson screen, 다음 레슨 준비 and 오늘: never "문제" or "챌린지"', async ({page}) => {
  const d = day();
  IM.addPoint(d, {text:'턱이 또 들림', lessonId:'LD', songId:'s1'}, {now:at('2026-12-05', '20:20'), uid:'c'});
  IM.link(d, 'point:c', 'issue:G1');
  for (const r of d.scoreAnnotations) r.updatedAt ??= r.created || 1;
  await boot(page, d, {time:KST('2026-12-05', '21:30')});
  const before = await stored(page);
  for (const hash of ['#/issues', '#/issue/issue:G1', '#/lesson/LD', '#/lesson/L0', '#/lesson-prep/LD', '#/lesson-wrap/LD', '#/home']) {
    await go(page, hash);
    await expect.poll(() => page.evaluate(() => document.querySelector('#view').innerHTML.length)).toBeGreaterThan(30);
    await page.waitForTimeout(400);
    await noOldWords(page);
  }
  await go(page, '#/issue/issue:G1');
  await expect(page.locator('[data-iss-numbers]')).toContainText('또 나옴 · 2번');
  await shot(page, 'issue-screen-direction');
  expect(await stored(page)).toBe(before);
});

// ---------- the score viewer: the 디렉션 panel, ● 이 디렉션 녹음 with the MR one measure ahead, the take as 전 ----------
// The score of tests/score-points.spec.cjs: 12 measures of 4/4, the MR matched one measure a second from 1 s (5–8 twice);
// the MR is a stand-in player whose clock the test reads (no real audio); the microphone is Chromium's fake device.
const SP = require('./helpers/score-pdf-fixture.cjs');
const {boot:bootR2, fakeR2, R2} = require('./helpers/r2-fixture.cjs');
const nodeCrypto = require('node:crypto'), nodeFs = require('node:fs'), nodePath = require('node:path');
const PDFROOT = process.env.VZ_PDFJS_ROOT || '/tmp/vzip-score-pdfjs/node_modules/pdfjs-dist';
const SCORE12 = 'score-ld', PDF12 = 'u/ui-test-user/' + SCORE12 + '/original.pdf', MXL12 = 'u/ui-test-user/' + SCORE12 + '/omr.mxl';
const SYS12 = [
  {page:1, y:80, x0:30, x1:270, measures:[[1, 250], [2, 250], [3, 250], [4, 250]]},
  {page:1, y:200, x0:30, x1:270, measures:[[5, 250], [6, 250], [7, 250], [8, 250]]},
  {page:2, y:100, x0:30, x1:270, measures:[[9, 250], [10, 250], [11, 250], [12, 250]]}
];
const MR = {id:'mr-1', kind:'file', title:'연습 MR', fileName:'mr.wav', type:'audio/wav', r2Key:'u/ui-test-user/mr-1/original.wav', created:1};
const PLAYED = [[1, 0], [2, 1], [3, 2], [4, 3], [5, 4], [6, 5], [7, 6], [8, 7], [9, 4], [10, 5], [11, 6], [12, 7], [13, 8]].map(([t, m]) => ({t, m}));
async function viewerDay(page, time) {
  const r2 = await fakeR2(page), bytes = SP.pdf(SYS12), file = SP.mxl(SP.musicxml(SYS12));
  r2.store.set(PDF12, {bytes, type:'application/pdf', etag:'"pdf"'});
  r2.store.set(MXL12, {bytes:file, type:'application/vnd.recordare.musicxml', etag:'"mxl"'});
  const job = {id:'1'.repeat(24), scoreId:SCORE12, status:'done', created:1, finished:2, error:null, resultKey:MXL12, resultSize:file.length, movements:1};
  await page.route(R2 + '/v1/omr**', route => route.fulfill({json:{job}, headers:{'access-control-allow-origin':'*'}}));
  await page.context().route('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/**', route => {
    const suffix = new URL(route.request().url()).pathname.split('pdfjs-dist@4.10.38/')[1], f = nodePath.join(PDFROOT, suffix);
    if (!suffix || suffix.includes('..') || !nodeFs.existsSync(f)) return route.abort();
    return route.fulfill({path:f, contentType:f.endsWith('.mjs') ? 'text/javascript' : 'application/octet-stream', headers:{'access-control-allow-origin':'*'}});
  });
  await page.addInitScript(() => { const wait = setInterval(() => { const M = window.VZ?.media; if (!M?.player || M.player.__fake) return; const make = M.player;
    M.player = (host, item, opts) => { if (!/^mr-/.test(String(item?.id || ''))) return make(host, item, opts);
      const el = new EventTarget(); Object.assign(el, {currentTime:0, paused:true, readyState:4, duration:16, error:null, src:'blob:stand-in', playbackRate:1, ended:false, muted:false, play() { this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; }});
      const p = {el, item, load:() => Promise.resolve(), play:async () => { el.paused = false; }, pause:() => { el.paused = true; }, seek:t => { el.currentTime = t; }, destroy() {}}; window.__mr = p; return p; };
    M.player.__fake = true; clearInterval(wait); }, 5); });
  await page.clock.install({time:new Date(time)});
  await bootR2(page);
  await fakeBilling(page); // the done lesson L0 would otherwise go to the device's 정산 대기 (a toast over the screenshots)
  const point = (id, lessonId, from, to, text, day) => ({id:'point:' + id, kind:'score-point', songId:'s1', lessonId, measures:{from, to}, text, created:at(day, '20:10'), updated:at(day, '20:10'), updatedAt:at(day, '20:10')});
  await page.evaluate(([lessons, rows, size, mr, played, key]) => VZ.change(d => {
    d.lessons = lessons; d.scoreAnnotations = rows; d.songs[0].mrTracks = [mr];
    d.assignments = [{id:'task-a', title:'숨을 미리 마시기', pointId:'point:a', lessonId:'LD', lessonIds:['LD'], songId:'s1', status:'active', startDate:'2026-12-05', dueDate:'2026-12-12', created:1}];
    d.songs[0].scores = [{id:'score-ld', songId:'s1', title:'연습 악보', r2Key:key, size, uploadedAt:Date.now(), mrSync:{'mr-1':window.VzipScoreSyncModel.entry({anchors:played, count:12, duration:16, now:1700000000000})}}];
  }, {silent:true}), [[lesson('L0', '2026-11-28', {status:'done', songIds:['s1']}), lesson('LD', '2026-12-05', {songIds:['s1']})],
    [point('old', 'L0', 3, 4, '고음에서 턱이 들림', '2026-11-28'), point('a', 'LD', 6, 6, '숨을 미리 마시기', '2026-12-05')], bytes.length, MR, PLAYED, PDF12]);
}
const keep = page => page.evaluate(() => JSON.stringify(['lessons', 'issues', 'discoveries', 'scoreAnnotations'].map(k => VZ.db[k] || [])));

test('악보 during the lesson: [레슨 정리] in the viewer, the 디렉션 panel (this lesson\'s first), ● 이 디렉션 녹음 starts the MR one measure before, the take joins the 디렉션\'s 녹음 기록 with 바꾸기', async ({page, browserName}) => {
  test.skip(browserName === 'webkit', 'the recorder needs the fake microphone, which only the Chromium projects have');
  test.setTimeout(90000);
  await viewerDay(page, KST('2026-12-05', '20:30'));
  const before = await keep(page);
  await page.goto('/#/song/s1'); await page.getByRole('tab', {name:'악보', exact:true}).click();
  await page.getByRole('button', {name:'연습 악보 열기', exact:true}).click();
  const dialog = page.getByRole('dialog', {name:'악보 개인 필기'});
  await expect(dialog.locator('[data-ink-save-state]')).toContainText('필기 준비됨', {timeout:20000});
  await expect(dialog.locator('[data-ink-measure-sync]')).toHaveCount(1, {timeout:15000});
  const chips = dialog.locator('[data-ld-viewer]');
  await expect(chips.locator('[data-ld-points]')).toHaveText('디렉션 2');
  await expect(chips.locator('[data-ld-wrap="LD"]')).toHaveText('디렉션 적기');
  expect(await page.evaluate(() => { const h = document.querySelector('[data-ld-viewer]').closest('.sheet-head'); return h.scrollWidth <= h.clientWidth && document.querySelector('.score-ink-sheet').scrollWidth <= innerWidth; })).toBe(true);
  await shot(page, 'viewer-chips');
  await chips.locator('[data-ld-points]').click();
  const panel = sheet(page, '이 곡 디렉션');
  await expect(panel.locator('[data-ld-mine] [data-ld-pt]')).toHaveCount(1);
  await expect(panel.locator('[data-ld-mine] [data-ld-pt="point:a"] .ld-pt-m')).toHaveText('6마디');
  await expect(panel.locator('[data-ld-rest] [data-ld-pt="point:old"]')).toBeVisible();
  await expect(panel.locator('[data-ld-pt="point:a"] [data-ld-rec]')).toHaveText('● 이 디렉션 녹음');
  await expect(panel.locator('[data-ld-pt="point:a"] .ld-pt-meta')).toHaveText('12월 5일 레슨 · 이번 주'); // an assignments row of this lesson
  await expect(panel.locator('[data-ld-pt="point:old"] .ld-pt-meta')).toHaveText('11월 28일 레슨');
  await noHomeworkWord(panel);
  await expect(panel.locator('.ld-note')).toContainText('MR을 그 마디 한 마디 앞부터');
  await noOldWords(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await shot(page, 'viewer-direction-panel');
  expect(await keep(page)).toBe(before); // opening the viewer and the panel wrote nothing

  // ● 이 디렉션 녹음: 6마디 sounds at 6 s, so the MR starts at 5 s (one measure before), with the microphone.
  await panel.locator('[data-ld-pt="point:a"] [data-ld-rec]').click();
  await expect(page.locator('.toast').filter({hasText:'MR과 함께'})).toHaveText('0:05부터 MR과 함께 녹음해요 · 6마디');
  await expect.poll(() => page.evaluate(() => window.__mr && !window.__mr.el.paused && window.__mr.el.currentTime)).toBe(5);
  const bar = dialog.locator('[data-score-audio]');
  await bar.getByRole('button', {name:'정지', exact:true}).click();
  await bar.getByRole('button', {name:'저장', exact:true}).click();
  const toast = page.locator('.ld-toast');
  await expect(toast.locator('[data-ld-take-words]')).toHaveText('‘숨을 미리 마시기’에 붙였어요');
  await expect(toast).toHaveAttribute('data-ld-take-toast', /^take:/);
  await expect(toast).not.toContainText(/‘전’|‘후’/);
  await shot(page, 'take-toast');
  const take = async () => { const d = await db(page); return (d.discoveries || []).filter(r => r.kind === 'take'); };
  let takes = await take();
  expect(takes).toHaveLength(1);
  const d1 = await db(page), group = d1.issues.find(g => g.id === takes[0].issueId);
  expect(group).toMatchObject({kind:'issue', title:'숨을 미리 마시기'}); // the one-디렉션 group, made on this save
  expect(d1.scoreAnnotations.find(p => p.id === 'point:a').issueId).toBe(group.id);
  expect(takes[0]).toMatchObject({role:'take', date:'2026-12-05', lessonId:'LD'});
  const media = await page.evaluate(async () => (await VZ.media.list()).map(m => ({id:m.id, songId:m.songId, withMr:m.withMr})));
  expect(media.find(m => m.id === takes[0].mediaId)).toMatchObject({songId:'s1', withMr:{id:'mr-1', from:5}});
  // 바꾸기: the attach sheet for this take (the 디렉션 chosen); marked 예시 here, the same take; the recording untouched.
  await toast.getByRole('button', {name:'바꾸기'}).click();
  const s = sheet(page, '이 녹음은 어떤 디렉션이에요?');
  await expect(s.locator('label.ba-issue', {hasText:'숨을 미리 마시기'}).locator('input')).toBeChecked();
  await expect(s.locator('[name=ba-role]')).toHaveCount(0);
  await s.locator('[name=ba-example]').check();
  await s.locator('[data-ba-go]').click();
  await expect(s).toHaveCount(0);
  const id0 = takes[0].id;
  takes = await take();
  expect(takes).toHaveLength(1);
  expect(takes[0]).toMatchObject({id:id0, role:'example', mediaId:media.find(m => m.id === takes[0].mediaId).id});
  // In fullscreen the head hides: the same two are in 더보기. 레슨 정리 leaves the score for the wrap screen.
  await dialog.locator('[data-ink-more]').click();
  const more = dialog.locator('.score-ink-actions');
  await expect(more.locator('button[data-ld-points]')).toHaveAttribute('aria-label', '이 곡 디렉션 2개');
  await more.locator('button[data-ld-wrap="LD"]').click();
  await expect(wrap(page)).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(row(page, 'point:a').locator('.ld-pt-meta')).toContainText('예시 1');
});

test('악보 after the lesson: no [레슨 정리] in the viewer, ● 녹음 without the lesson joins the 녹음 기록 without a lesson', async ({page, browserName}) => {
  test.skip(browserName === 'webkit', 'the recorder needs the fake microphone, which only the Chromium projects have');
  test.setTimeout(90000);
  await viewerDay(page, KST('2026-12-08', '11:00'));
  await page.goto('/#/song/s1'); await page.getByRole('tab', {name:'악보', exact:true}).click();
  await page.getByRole('button', {name:'연습 악보 열기', exact:true}).click();
  const dialog = page.getByRole('dialog', {name:'악보 개인 필기'});
  await expect(dialog.locator('[data-ink-save-state]')).toContainText('필기 준비됨', {timeout:20000});
  const chips = dialog.locator('[data-ld-viewer]');
  await expect(chips.locator('[data-ld-points]')).toHaveText('디렉션 2');
  await expect(chips.locator('[data-ld-wrap]')).toHaveCount(0);
  await chips.locator('[data-ld-points]').click();
  const panel = sheet(page, '이 곡 디렉션');
  await panel.locator('[data-ld-pt="point:old"] [data-ld-rec]').click();
  const bar = dialog.locator('[data-score-audio]');
  await bar.getByRole('button', {name:'정지', exact:true}).click();
  await bar.getByRole('button', {name:'저장', exact:true}).click();
  await expect(page.locator('.ld-toast [data-ld-take-words]')).toHaveText('‘고음에서 턱이 들림’에 붙였어요');
  const takes = (await db(page)).discoveries.filter(r => r.kind === 'take');
  expect(takes).toHaveLength(1);
  expect(takes[0]).toMatchObject({role:'take', date:'2026-12-08'});
  expect(takes[0]).not.toHaveProperty('lessonId');
});

test('레슨 정리 suggests recordings made in the lesson time only through VZ.lessonRecMatches; the tap opens the 녹음 연결 sheet (else the lesson screen) and links nothing itself', async ({page}) => {
  await boot(page, day(), {time:KST('2026-12-05', '21:30')});
  await fakeBilling(page);
  const before = await stored(page);
  // Without the function (an app without the suggestion work, #616): nothing shows. Main now has both exports, so take
  // them away here; the stubs below stand in for them.
  await page.evaluate(() => { delete VZ.lessonRecMatches; delete VZ.linkMediaSheet; });
  await go(page, '#/lesson/LD');
  await expect(wrap(page)).toBeVisible();
  await page.waitForTimeout(300);
  await expect(wrap(page).locator('[data-ld-recs]')).toBeHidden();
  // With it, 2 in the lesson time (1 the same day only, not counted): one quiet line.
  await page.evaluate(() => {
    window.__asked = [];
    VZ.lessonRecMatches = async l => { window.__asked.push(typeof l === 'string' ? l : l.id); return {inTime:[{id:'m1', at:1, why:'레슨 시간'}, {id:'m2', at:2, why:'레슨 시간'}], sameDay:[{id:'m3', why:'같은 날'}]}; };
  });
  await go(page, '#/home'); await go(page, '#/lesson/LD');
  const line = wrap(page).locator('[data-ld-recs]');
  await expect(line).toHaveText('이 레슨 시간에 녹음한 게 2개 있어요 · 연결');
  expect(await page.evaluate(() => window.__asked)).toEqual(['LD']);
  expect(await stored(page)).toBe(before); // opening writes nothing
  // No exported sheet: 연결 presses the lesson screen's own [기존 녹음 연결] (this is that screen now). Nothing was linked.
  await page.evaluate(() => { window.__pressed = 0; document.querySelector('[data-link-media]').onclick = () => window.__pressed++; });
  await line.getByRole('button', {name:'연결'}).click();
  expect(await page.evaluate(() => window.__pressed)).toBe(1);
  await expect(page).toHaveURL(/#\/lesson\/LD$/);
  expect(await stored(page)).toBe(before);
  // With the sheet exported: the tap opens it for this lesson; linking is that sheet's own [연결 저장].
  await page.evaluate(() => { window.__sheet = []; VZ.linkMediaSheet = l => window.__sheet.push(l.id); });
  await go(page, '#/lesson/LD');
  await wrap(page).locator('[data-ld-recs] [data-ld-recs-link]').click();
  expect(await page.evaluate(() => window.__sheet)).toEqual(['LD']);
  expect(await stored(page)).toBe(before);
  // None in the lesson time: nothing shows.
  await page.evaluate(() => { VZ.lessonRecMatches = async () => ({inTime:[], sameDay:[{id:'m3', why:'같은 날'}]}); });
  await go(page, '#/home'); await go(page, '#/lesson/LD');
  await expect(wrap(page)).toBeVisible();
  await page.waitForTimeout(300);
  await expect(wrap(page).locator('[data-ld-recs]')).toBeHidden();
});
