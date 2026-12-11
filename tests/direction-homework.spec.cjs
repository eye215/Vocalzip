// 디렉션 = 숙제 (owner 2026-12-08; app/direction-homework-model.js, app/direction-homework.js, the VZ.change hook in
// app/core.js): a new 디렉션 in the most recent lesson becomes this week's homework (0/3) in the same write; [지켰어요]
// three times finishes it (each tap can be taken back from the toast); a recording never counts; no separate homework
// check box is left; "또 나옴 · n번째" and "숙제 끝낸 뒤 또 나옴" on the 디렉션, and an unconfirmed repeat stays the person's
// question ("같은 디렉션일 수 있어요 · 확인"). Opening screens writes nothing. Invented data on a fixed clock
// (Asia/Seoul); no live account, cloud or AI — this is not iPhone, iPad or cloud verification.
const {test, expect} = require('@playwright/test');
const {KEY, IM, base, boot} = require('./helpers/issues-fixture.cjs');
const SHOTS = process.env.HW_SHOTS || '';
require('./legacy-session-mode.cjs')(test, {approvedHome:true});
test.use({timezoneId:'Asia/Seoul'});
if (SHOTS) test.use({deviceScaleFactor:2}); // screenshots a person will look at
test.afterEach(async ({page}) => expect(page.__errors || []).toEqual([]));

const KST = (ymd, hm) => ymd + 'T' + hm + ':00+09:00';
const at = (ymd, hm = '12:00') => Date.parse(KST(ymd, hm));
const lesson = (id, date, extra = {}) => ({id, date, startTime:'20:00', endTime:'21:00', place:'연습실 가', teacher:'가상 선생', status:'scheduled', songIds:['s1', 's2'], songId:'s1', feedback:'', created:at('2026-11-01'), updatedAt:1, ...extra});
/** L0 (11-28, done) gave "고음에서 턱이 들림" (12–14마디); its homework was finished on 11-30 (3/3). Today's lesson LD
 * (12-05) gave it again — grouped by the person into G1 — plus "숨을 미리 마시기" (30마디), and "소리가 얇아져요" (13마디),
 * which overlaps the old one but is not grouped (the person's question). Rows were made before this feature: no homework
 * for the LD 디렉션s. */
function day() {
  const d = base({lessons:[lesson('L0', '2026-11-28', {status:'done'}), lesson('LD', '2026-12-05')]});
  IM.addPoint(d, {text:'고음에서 턱이 들림', lessonId:'L0', songId:'s1', measures:{from:12, to:14}}, {now:at('2026-11-28', '20:30'), uid:'old'});
  IM.addPoint(d, {text:'턱이 또 들려요', lessonId:'LD', songId:'s1', measures:{from:12, to:12}}, {now:at('2026-12-05', '20:05'), uid:'again'});
  IM.createIssue(d, {title:'고음에서 턱이 들림', songIds:['s1'], pointIds:['point:old', 'point:again']}, {now:at('2026-12-05', '20:06'), uid:'G1'});
  IM.addPoint(d, {text:'숨을 미리 마시기', lessonId:'LD', songId:'s1', measures:{from:30, to:30}}, {now:at('2026-12-05', '20:10'), uid:'a'});
  IM.addPoint(d, {text:'소리가 얇아져요', lessonId:'LD', songId:'s1', measures:{from:13, to:13}}, {now:at('2026-12-05', '20:15'), uid:'b'});
  d.assignments.push({id:'hw-old', title:'고음에서 턱이 들림', lessonId:'L0', lessonIds:['L0'], songId:'s1', pointId:'point:old', status:'done', doneAt:at('2026-11-30'), doneBy:'kept',
    kept:[at('2026-11-29'), at('2026-11-30', '10:00'), at('2026-11-30')], startDate:'2026-11-28', created:at('2026-11-28', '21:00'), updatedAt:at('2026-11-30')});
  for (const k of ['issues', 'scoreAnnotations']) for (const row of d[k]) row.updatedAt ??= row.created || 1;
  return d;
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({path:SHOTS + '/' + name + '.png'}); };
const go = (page, hash) => page.evaluate(h => { location.hash = h; }, hash);
const db = page => page.evaluate(() => JSON.parse(JSON.stringify(VZ.db)));
const stored = page => page.evaluate(k => (window.VzipAccountScope?.storage || localStorage).getItem(k), KEY);
const wrap = page => page.locator('[data-lesson-wrap]');
const row = (page, id) => wrap(page).locator('[data-ld-pt="' + id + '"]');

test('a new 디렉션 becomes this week\'s homework (0/3); [지켰어요] ×3 finishes it, each tap undoable; opening writes nothing', async ({page}) => {
  await boot(page, day(), {time:KST('2026-12-05', '20:30')});
  const before = await stored(page);
  await go(page, '#/lesson/LD');
  await expect(wrap(page)).toBeVisible();
  // Old 디렉션s without a homework stay so (never retroactive); no separate check box anywhere.
  await expect(wrap(page).locator('[data-hw-keep]')).toHaveCount(0);
  await expect(page.locator('[data-ld-todo-done], [data-task-check], [data-lt-task-check]')).toHaveCount(0);
  expect(await stored(page)).toBe(before);
  // + 한 줄 디렉션 → the same write makes the homework, linked to the point and the lesson.
  await wrap(page).locator('[data-ld-add]').click();
  const add = page.getByRole('dialog', {name:'디렉션 추가'});
  await add.locator('textarea[name=text]').fill('모음을 세로로');
  await add.locator('[data-iss-more] summary').click(); // 마디 · 분류 are folded (글만 적어도 돼요)
  await add.locator('select[name=song]').selectOption('s1');
  await add.locator('[name=from]').fill('40');
  await page.locator('button[form=iss-point-form]').click();
  await expect(add).toHaveCount(0);
  let d = await db(page);
  const p = d.scoreAnnotations.find(x => x.text === '모음을 세로로');
  const rows = d.assignments.filter(t => t.pointId === p.id);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({title:'모음을 세로로', lessonId:'LD', lessonIds:['LD'], songId:'s1', status:'active', startDate:'2026-12-05', auto:true});
  expect(rows[0]).not.toHaveProperty('kept');
  expect(d.assignments.filter(t => t.pointId === 'point:a' || t.pointId === 'point:b')).toEqual([]);
  const id = rows[0].id;
  const keep = () => row(page, p.id).locator('[data-hw-keep]');
  await expect(row(page, p.id).locator('[data-ld-week]')).toHaveAttribute('aria-pressed', 'true');
  await expect(keep()).toHaveText('지켰어요 0/3');
  await shot(page, 'hw-new-direction-0of3');
  // One tap: 1/3, then 되돌리기 takes exactly that tap back.
  await keep().click();
  await expect(keep()).toHaveText('지켰어요 1/3');
  await expect(page.locator('.hw-toast')).toContainText('이번 주 1/3');
  expect((await db(page)).assignments.find(t => t.id === id).kept).toHaveLength(1);
  await shot(page, 'hw-kept-1of3-undo-toast');
  await page.locator('.hw-toast [data-hw-undo]').click();
  await expect(keep()).toHaveText('지켰어요 0/3');
  expect((await db(page)).assignments.find(t => t.id === id).kept ?? []).toEqual([]);
  // Three taps: done, by the taps.
  for (const n of [1, 2]) { await keep().click(); await expect(keep()).toHaveText('지켰어요 ' + n + '/3'); }
  await keep().click();
  await expect(page.locator('.hw-toast')).toContainText('끝! 3/3');
  d = await db(page);
  expect(d.assignments.find(t => t.id === id)).toMatchObject({status:'done', doneBy:'kept'});
  expect(d.assignments.find(t => t.id === id).kept).toHaveLength(3);
  await expect(row(page, p.id).locator('[data-hw-done]')).toContainText('끝 3/3');
  await shot(page, 'hw-done-3of3');
  // 되돌리기 on the finishing tap: back to 2/3 and active.
  await page.locator('.hw-toast [data-hw-undo]').click();
  await expect.poll(async () => (await db(page)).assignments.find(t => t.id === id).status).toBe('active');
  await expect(row(page, p.id).locator('[data-hw-keep]')).toHaveText('지켰어요 2/3');
  // [이번 주] can still be turned off (asks first).
  await row(page, p.id).locator('[data-ld-week]').click();
  await expect(page.getByRole('dialog', {name:'이번 주에서 빼기'})).toBeVisible();
});

test('a 디렉션 for an older lesson gets no homework; a recording or a "missed" check never counts; a "kept" check counts once; a backup merge adds nothing', async ({page}) => {
  await boot(page, day(), {time:KST('2026-12-05', '20:30')});
  const r = await page.evaluate(() => {
    const M = window.VzipIssueModel;
    VZ.change(d => { M.addPoint(d, {text:'지난 레슨 디렉션', lessonId:'L0', songId:'s1'}, {now:Date.now(), uid:'late'}); }, {silent:true});
    const older = VZ.db.assignments.filter(t => t.pointId === 'point:late').length;
    VZ.change(d => { M.addPoint(d, {text:'오늘 디렉션', lessonId:'LD', songId:'s2'}, {now:Date.now(), uid:'now'}); }, {silent:true});
    const t = VZ.db.assignments.find(x => x.pointId === 'point:now');
    // A recording attached to that 디렉션 (a practice with media, a take on the point): no tap.
    VZ.change(d => {
      d.practices.push({id:'pr1', date:'2026-12-05', songId:'s2', minutes:5, mediaId:'m1', recordingId:'m1', pointIds:['point:now'], created:Date.now()});
      const pt = d.scoreAnnotations.find(x => x.id === 'point:now'); pt.takes = [{mediaId:'m1', at:Date.now()}];
    }, {silent:true});
    const afterRec = (VZ.db.assignments.find(x => x.id === t.id).kept || []).length;
    VZ.change(d => { d.scoreAnnotations.push({id:'run:1', kind:'score-point-run', songId:'s2', at:Date.now(), recordingId:'m1', results:{'point:now':'missed'}, created:Date.now()}); }, {silent:true});
    const afterMissed = (VZ.db.assignments.find(x => x.id === t.id).kept || []).length;
    VZ.change(d => { d.scoreAnnotations.push({id:'run:2', kind:'score-point-run', songId:'s2', at:Date.now(), results:{'point:now':'kept'}, created:Date.now()}); }, {silent:true});
    const afterKept = (VZ.db.assignments.find(x => x.id === t.id).kept || []).length;
    // A backup merge (app/data-export.js passes {homework:false}): rows made elsewhere add no homework and no tap.
    VZ.change(d => {
      M.addPoint(d, {text:'백업에서 온 디렉션', lessonId:'LD', songId:'s1'}, {now:Date.now(), uid:'bk'});
      d.scoreAnnotations.push({id:'run:bk', kind:'score-point-run', songId:'s2', at:Date.now(), results:{'point:now':'kept'}, created:Date.now()});
    }, {silent:true, homework:false});
    const backup = [VZ.db.assignments.filter(x => x.pointId === 'point:bk').length, (VZ.db.assignments.find(x => x.id === t.id).kept || []).length];
    return {older, auto:t?.auto, status:t?.status, afterRec, afterMissed, afterKept, backup};
  });
  expect(r).toEqual({older:0, auto:true, status:'active', afterRec:0, afterMissed:0, afterKept:1, backup:[0, 1]});
});

test('또 나옴 · n번째 and 디렉션 끝낸 뒤 또 나옴 on the 디렉션; an ungrouped overlap is only a question; fits 320/390/430 with 44px buttons', async ({page}) => {
  await boot(page, day(), {time:KST('2026-12-05', '20:30')});
  const before = await stored(page);
  await go(page, '#/lesson/LD');
  await expect(row(page, 'point:again').locator('[data-hw-again]')).toHaveText('또 나옴 · 2번째 (11/28 · 12/5)');
  await expect(row(page, 'point:again').locator('[data-hw-after-done]')).toHaveText('지켰는데 또 나옴 (12/5)');
  await expect(row(page, 'point:b').locator('[data-ld-same]')).toHaveText('같은 디렉션일 수 있어요 · 확인');
  await expect(row(page, 'point:b').locator('[data-hw-again]')).toHaveCount(0);
  await expect(row(page, 'point:a').locator('[data-hw-again], [data-ld-same]')).toHaveCount(0);
  await shot(page, 'hw-repeat-marks');
  // The 디렉션 page of the group shows the same.
  await go(page, '#/issue/issue:G1');
  // … said once there (owner 2026-12-11): "또 나옴 · 2번" in the numbers line, by the same rule (the lessons it was given in).
  await expect(page.locator('[data-iss-numbers]')).toContainText('또 나옴 · 2번');
  await expect(page.locator('[data-iss-again] [data-hw-again]')).toHaveCount(0);
  await expect(page.locator('[data-iss-again] [data-hw-after-done]')).toBeVisible();
  expect(await stored(page)).toBe(before); // nothing written by opening
  // Make one homework so a [지켰어요] is on screen, then check every width.
  await page.evaluate(() => VZ.change(d => { window.VzipIssueModel.addPoint(d, {text:'아주 긴 디렉션 문장이 좁은 화면에서도 넘치지 않는지 보는 줄이에요', lessonId:'LD', songId:'s1', measures:{from:50, to:52}}, {now:Date.now(), uid:'long'}); }, {silent:true}));
  await go(page, '#/home'); await go(page, '#/lesson/LD');
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({width, height:844});
    await expect(row(page, 'point:long').locator('[data-hw-keep]')).toBeVisible();
    const fit = await page.evaluate(() => ({
      page:document.documentElement.scrollWidth <= innerWidth,
      rows:[...document.querySelectorAll('.ld-pt')].every(e => e.scrollWidth <= e.clientWidth + 1),
      small:[...document.querySelectorAll('[data-hw-keep], [data-ld-week]')].filter(e => e.offsetParent && (e.getBoundingClientRect().height < 44 || e.getBoundingClientRect().width < 44)).length,
    }));
    expect(fit, 'width ' + width).toEqual({page:true, rows:true, small:0});
    if (width === 320) await shot(page, 'hw-320');
  }
});

test('homework list, lesson detail and the edit sheet: [지켰어요 n/3] instead of a check box; the target is the person\'s; 다시 하기', async ({page}) => {
  await boot(page, day(), {time:KST('2026-12-05', '20:30')});
  await page.evaluate(() => VZ.change(d => { window.VzipIssueModel.addPoint(d, {text:'숨을 반 박 일찍', lessonId:'LD', songId:'s1'}, {now:Date.now(), uid:'hw'}); }, {silent:true}));
  const id = (await db(page)).assignments.find(t => t.pointId === 'point:hw').id;
  await go(page, '#/homework');
  const keep = page.locator('[data-hw-keep="' + id + '"]');
  await expect(keep).toHaveText('지켰어요 0/3');
  await expect(page.locator('[data-task-check]')).toHaveCount(0);
  await keep.click();
  await expect(page.locator('[data-hw-keep="' + id + '"]')).toHaveText('지켰어요 1/3');
  await shot(page, 'hw-homework-list');
  // The edit sheet: no 숙제 완료 check box; 몇 번 지키면 끝낼까요 → 1번 finishes it (one tap already kept).
  await page.locator('[data-task="' + id + '"]').click();
  const sheet = page.locator('.sheet, [role=dialog]').filter({has:page.locator('.hw-target')});
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('input[name=done]')).toHaveCount(0);
  await sheet.locator('[data-task-more] summary').click(); // 기간 · 레슨 · 몇 번 are folded (owner 2026-12-11)
  await sheet.locator('.hw-target select').selectOption('1');
  await page.locator('button[form=task-form]').click();
  await expect.poll(async () => (await db(page)).assignments.find(t => t.id === id).status).toBe('done');
  expect((await db(page)).assignments.find(t => t.id === id)).toMatchObject({target:1, doneBy:'kept'});
  // It leaves 진행 중 (the list's active tab) — no [지켰어요] for it any more.
  await expect(page.locator('[data-hw-keep="' + id + '"]')).toHaveCount(0);
});
