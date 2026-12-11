// 레슨 지적 누적 추적 (app/issues.js, app/issue-model.js): 레슨 정리 on the lesson screen (points in order with severity,
// the 악보 필기 point among them), grouping into problems (a suggestion first, linked only on a tap; 나중에 writes
// nothing), merge and split, solutions with every trial shown below 3, the six statuses chosen by the person (never
// set by the app), D8 (deleting a lesson keeps its points), homework from a point (never completed by a recording),
// 다음 레슨 준비, the cards on 오늘 · 내 곡 · 기록 · 성장 with the same numbers, and the rows following the account through
// a sync both ways (data-merge.js, as cloud-sync.js does). Fake data and a fake clock: no live account, media or network.
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test, {approvedHome:true});
const {KEY, IM, at, base, lesson, rich, boot} = require('./helpers/issues-fixture.cjs');

test.afterEach(async ({page}) => expect(page.__errors || []).toEqual([]));
const to = (page, hash) => page.evaluate(h => { location.hash = h; }, hash);
const db = page => page.evaluate(() => JSON.parse(JSON.stringify(VZ.db)));
const stored = page => page.evaluate(k => (window.VzipAccountScope?.storage || localStorage).getItem(k), KEY);
// One lesson screen (owner 2026-12-10): its 디렉션 part is app/lesson-day.js's (what 레슨 정리 was).
const section = page => page.locator('[data-lesson-wrap]');
const point = (page, id) => section(page).locator('[data-ld-pt="' + id + '"]');
const sheet = (page, name) => page.getByRole('dialog', {name});
const rowsOf = (d, prefix) => (d.issues || []).filter(r => r.id.startsWith(prefix));
const sync = (page, remote) => page.evaluate(remote => {
  const storage = window.VzipAccountScope?.storage || localStorage, merged = window.VzipDataMerge.merge(window.VZ.db, remote).data;
  storage.setItem('vocal-zip_mvp_v1', JSON.stringify(merged)); window.dispatchEvent(new CustomEvent('vzip:data-changed', {detail:{source:'cloud-merge'}}));
}, remote);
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

test('the lesson screen shows its 디렉션 by measure, the 악보 필기 one among them, and opening it writes nothing', async ({page}) => {
  await boot(page, rich(), {hash:'#/lesson/L4'});
  await expect(section(page).getByRole('heading', {name:/디렉션/})).toBeVisible();
  const before = await stored(page);
  await expect(section(page).locator('.ld-pt-text')).toHaveText(['30마디 숨 미리 마시기', '고음 턱 들림', '숨이 부족해 프레이즈 끝이 흔들림']);
  await expect(point(page, 'point:m1').locator('.ld-pt-meta')).toContainText('악보 필기');
  // 레슨 + 디렉션 only (owner 2026-12-09): the linked one says 또 나옴 (it opens the 디렉션's own page), no 묶기 · 해결책 · 상태 · 해봤어요 here.
  await expect(point(page, 'point:p4').locator('[data-ld-history="issue:I1"]')).toHaveText(/또 나옴 · 3번째/);
  await expect(section(page).locator('[data-iss-group],[data-iss-sol-point],[data-iss-sol-group],[data-iss-after],[data-iss-try],.iss-status')).toHaveCount(0);
  await expect(section(page)).not.toContainText(/해결책|해봤어요|묶기|안정화/);
  // 심각도 (내 평가) and the order arrows are not on screen (owner 2026-12-10); the saved values stay.
  await expect(section(page).locator('[data-iss-sev],[data-iss-move]')).toHaveCount(0);
  await expect(section(page)).not.toContainText('내 평가');
  expect((await db(page)).scoreAnnotations.find(r => r.id === 'point:p4').severity).toBe(2);
  expect(await stored(page)).toBe(before);
  await targets(section(page).locator('[data-ld-add],[data-ld-todo-new],[data-ld-rec],[data-ld-up],[data-ld-week],[data-ld-history]'));
  await noOverflow(page);
  // The 악보 필기 point is the score row itself: shown here, never copied.
  expect((await db(page)).scoreAnnotations.filter(r => r.fromMark)).toHaveLength(1);
  // 또 나옴 opens that 디렉션's page; the old 레슨 정리 address opens this screen.
  await point(page, 'point:p4').locator('[data-ld-history]').click();
  await expect(page.locator('[data-iss-numbers]')).toContainText('또 나옴 · 3번');
  await to(page, '#/lesson-wrap/L4');
  await expect(page).toHaveURL(/#\/lesson\/L4\?at=directions$/);
  await expect(section(page)).toBeVisible();
  await expect(page.locator('#top h1')).toHaveText('레슨');
});

test('editing a 디렉션 keeps the 심각도 and the order it had (neither is on screen any more)', async ({page}) => {
  await boot(page, rich(), {hash:'#/lesson/L4'});
  const ranks = async () => { const d = await db(page); return ['point:p4', 'point:m1', 'point:p5'].map(id => d.scoreAnnotations.find(r => r.id === id).rank); };
  const before = await ranks();
  // The form has no 심각도 choice; saving other words leaves the saved value as it was.
  await point(page, 'point:p4').locator('[data-ld-edit]').click();
  const form = page.locator('#iss-point-form');
  await expect(form.locator('input[type=radio][name=severity]')).toHaveCount(0);
  await expect(form).not.toContainText('심각도');
  await form.locator('[name=how]').fill('하품하듯 열기');
  await page.locator('button[form=iss-point-form]').click();
  const kept = (await db(page)).scoreAnnotations.find(r => r.id === 'point:p4');
  expect(kept.severity).toBe(2); expect(kept.how).toBe('하품하듯 열기');
  await expect(point(page, 'point:p4').locator('.pw-how')).toContainText('하품하듯 열기');
  expect(await ranks()).toEqual(before);
  expect((await db(page)).scoreAnnotations.find(r => r.id === 'point:m1').fromMark).toBe('mark:k1'); // the mark link is kept
});

test('a new point: "지난번이랑 같은 디렉션이에요?" only suggests, 아니에요 links nothing', async ({page}) => {
  await boot(page, rich(), {hash:'#/lesson/L4'});
  await section(page).locator('[data-ld-add]').click();
  const add = sheet(page, '디렉션 추가');
  await add.locator('textarea[name=text]').fill('고음에서 턱이 자꾸 들려요');
  await add.locator('select[name=song]').selectOption('s1');
  await page.locator('button[form=iss-point-form]').click();
  const group = sheet(page, '지난번이랑 같은 디렉션이에요?');
  await expect(group.locator('[data-iss-same-id="issue:I1"] [data-iss-same-yes]')).toBeVisible();
  await expect(group).toContainText('추천이에요. 같아요를 누른 것만 ‘또 나옴’으로 이어져요.');
  expect(await group.locator('[data-iss-same-row]').count()).toBeLessThanOrEqual(3);
  let d = await db(page);
  const added = d.scoreAnnotations.find(r => r.text === '고음에서 턱이 자꾸 들려요');
  expect(added).toMatchObject({kind:'score-point', lessonId:'L4', songId:'s1'}); expect(added).not.toHaveProperty('issueId');
  const before = await stored(page);
  await page.locator('[data-iss-same-no]').click();
  await expect(group).toHaveCount(0);
  expect(await stored(page)).toBe(before);
  await expect(point(page, added.id).locator('[data-ld-same]')).toHaveText('같은 디렉션일 수 있어요 · 확인');
});

test('문제 · 방법: either one is enough, 저장 waits for one, both are kept and shown', async ({page}) => {
  await boot(page, rich(), {hash:'#/lesson/L4'});
  await section(page).locator('[data-ld-add]').click();
  const add = sheet(page, '디렉션 추가'), save = page.locator('button[form=iss-point-form]');
  await expect(add.locator('textarea[name=how]')).toBeVisible();
  await expect(save).toBeDisabled();
  await add.locator('textarea[name=how]').fill('턱을 손으로 살짝 받치고 불러요');
  await expect(save).toBeEnabled();
  await add.locator('textarea[name=how]').fill('');
  await expect(save).toBeDisabled();
  await add.locator('textarea[name=text]').fill('고음에서 턱이 들려요');
  await add.locator('textarea[name=how]').fill('턱을 손으로 살짝 받치고 불러요');
  await add.locator('select[name=song]').selectOption('s1');
  await save.click();
  const no = page.locator('[data-iss-same-no]'); if (await no.count()) await no.click();
  const d = await db(page);
  const added = d.scoreAnnotations.find(r => r.text === '고음에서 턱이 들려요');
  expect(added).toMatchObject({kind:'score-point', how:'턱을 손으로 살짝 받치고 불러요'});
  const row = point(page, added.id);
  await expect(row.locator('.pw-problem')).toHaveText('고음에서 턱이 들려요');
  await expect(row.locator('.pw-how')).toHaveText('방법 턱을 손으로 살짝 받치고 불러요');
});

test('confirming 같아요 links the point: 또 나옴 on the lesson, the count grows on the 디렉션 기록', async ({page}) => {
  await boot(page, rich(), {hash:'#/lesson/L4'});
  await section(page).locator('[data-ld-add]').click();
  await sheet(page, '디렉션 추가').locator('textarea[name=text]').fill('고음에서 턱이 자꾸 들려요');
  await sheet(page, '디렉션 추가').locator('select[name=song]').selectOption('s1');
  await page.locator('button[form=iss-point-form]').click();
  await page.locator('[data-iss-same-no]').click();
  const added = (await db(page)).scoreAnnotations.find(r => r.text === '고음에서 턱이 자꾸 들려요');
  await point(page, added.id).locator('[data-ld-same]').click();
  await sheet(page, '지난번이랑 같은 디렉션이에요?').locator('[data-iss-same-id="issue:I1"] [data-iss-same-yes]').click();
  await expect(page.locator('.toast')).toContainText('또 나온 디렉션으로 이었어요.');
  // Linked: the row now has the 또 나옴 link. One rule on both screens (owner 2026-12-11): the lessons it was given in —
  // this point is in the 3rd one (L4 already had one), so the 디렉션 page says 3번 too, not 4.
  await expect(point(page, added.id).locator('[data-ld-same]')).toHaveCount(0);
  await expect(point(page, added.id).locator('[data-ld-history="issue:I1"]')).toHaveText(/또 나옴 · 3번째/);
  expect((await db(page)).scoreAnnotations.find(r => r.id === added.id).issueId).toBe('issue:I1');
  await to(page, '#/issue/issue:I1');
  await expect(page.locator('[data-iss-numbers]')).toContainText('또 나옴 · 3번');
  await expect(page.locator('[data-iss-again] [data-hw-again]')).toHaveCount(0); // said once, in that line
});
test('디렉션 기록: numbers, the severity line marked 내 평가, the timeline and the links; 해결책 written before only read', async ({page}) => {
  await boot(page, rich(), {hash:'#/issue/issue:I1'});
  const before = await stored(page);
  await expect(page.locator('[data-iss-title]')).toHaveText('고음에서 턱이 들림');
  // No 상태 · 해결책 to add · 해봤어요 · 합치기 (owner 2026-12-09); the 해결책 in the data stay readable.
  await expect(page.locator('[data-iss-status],[data-iss-add-sol],[data-iss-try],[data-iss-edit-sol],[data-iss-merge],[data-iss-split]')).toHaveCount(0);
  await expect(page.locator('[data-iss-old-sols] .iss-sol')).toHaveCount(2);
  await expect(page.locator('[data-iss-old-sols]')).toContainText('턱 아래 손가락 대고 롱톤');
  await expect(page.locator('[data-iss-numbers]')).toHaveText('또 나옴 · 3번 · 처음 11월 7일 · 최근 11월 28일');
  await expect(page.locator('[data-iss-detail] .iss-rank')).toHaveCount(0); // no order number on the 디렉션 page (owner 2026-12-11)
  await expect(page.locator('.iss-sev-svg,.iss-sev-card')).toHaveCount(0);        // 심각도 is not on screen (owner 2026-12-10)
  await expect(page.locator('[data-iss-detail]')).not.toContainText('심각도');
  await expect(page.locator('.iss-timeline .iss-tl-lesson')).toHaveCount(3);
  await expect(page.locator('[data-iss-analysis]')).toContainText('측정');
  await expect(page.locator('[data-iss-week]')).toContainText('아직 이번 주에 넣지 않았어요.');
  await expect(page.locator('[data-iss-week] [data-iss-homework]')).toHaveText(/이번 주에 하기/);
  await expect(page.locator('.iss-timeline')).not.toContainText(/상태|해결책|시도/);
  expect(await stored(page)).toBe(before);
  await noOverflow(page);
});

test('D8: deleting a lesson keeps its points — the delete sheet says so and the problem still counts them', async ({page}) => {
  await boot(page, rich(), {hash:'#/lesson/L1'});
  await page.locator('[data-del-lesson]').click();
  await expect(page.locator('[data-iss-delete-note]')).toContainText('이 레슨의 디렉션 2건은 지우지 않고 남겨요');
  await page.locator('.sheet [data-close]').first().click();
  // The deletion itself (app/lesson-deletion.js runs VzipDataMerge.deleteLesson): the points stay with their lesson id.
  await page.evaluate(() => VZ.change(d => window.VzipDataMerge.deleteLesson(d, 'L1')));
  const d = await db(page);
  expect(d.lessons.some(l => l.id === 'L1')).toBe(false);
  expect(d.scoreAnnotations.filter(r => r.lessonId === 'L1').map(r => r.id).sort()).toEqual(['point:p1', 'point:p2']);
  await to(page, '#/issue/issue:I1');
  await expect(page.locator('[data-iss-numbers]')).toContainText('또 나옴 · 3번');
  await expect(page.locator('.iss-timeline')).toContainText('삭제된 레슨');
});

test('이번 주: one tap on the lesson screen makes the homework from the point; it keeps pointId and is never completed by a trial or a recording', async ({page}) => {
  await boot(page, rich(), {hash:'#/lesson/L4'});
  await expect(point(page, 'point:p4').locator('[data-ld-week]')).toHaveAttribute('aria-pressed', 'false');
  await point(page, 'point:p4').locator('[data-ld-week]').click();
  await expect(point(page, 'point:p4').locator('[data-ld-week]')).toHaveAttribute('aria-pressed', 'true');
  await expect(point(page, 'point:p4').locator('[data-hw-keep]')).toHaveText('지켰어요 0/3'); // no check box: 3 taps finish it (owner 2026-12-08)
  let task = (await db(page)).assignments.find(t => t.pointId === 'point:p4');
  expect(task).toMatchObject({title:'고음 턱 들림', status:'active', lessonId:'L4'});
  // A trial row (written before 2026-12-09, or synced from an older app) does not finish it either.
  await page.evaluate(() => VZ.change(d => window.VzipIssueModel.addTrial(d, {target:'sol:S1', result:'works', date:VZ.today()}, {now:Date.now()})));
  await to(page, '#/issue/issue:I1');
  task = (await db(page)).assignments.find(t => t.pointId === 'point:p4');
  expect(task.status).toBe('active');
  await expect(page.locator('[data-iss-hw]')).toContainText('고음 턱 들림');
});

test('다음 레슨 준비: 지켰는데 또 나온 디렉션 and the ones not finished; not stored; 고른 것 goes under the memo after asking', async ({page}) => {
  const d = rich();
  d.lessons.find(l => l.id === 'L5').prepMemo = '발성 질문';
  // 고음 턱 (p1, 11/7) was finished with [지켰어요] on 11/10 and came again on 11/14 and 11/28; 롱톤 is not finished.
  d.assignments.push({id:'hw-1', title:'고음에서 턱이 들림', pointId:'point:p1', lessonId:'L1', status:'done', doneAt:at('2026-11-10'), created:at('2026-11-07')},
    {id:'hw-2', title:'롱톤 끝에서 음이 처짐', pointId:'point:p2', lessonId:'L1', status:'active', created:at('2026-11-07')});
  await boot(page, d, {hash:'#/lesson/L5'});
  await page.locator('[data-lesson-prep]').click();
  await expect(page.locator('[data-iss-prep-group]')).toHaveCount(2);
  await expect(page.locator('[data-iss-prep-group="again"]')).toContainText('지켰는데 또 나온 디렉션');
  await expect(page.locator('[data-iss-prep-group="again"]')).toContainText('고음에서 턱이 들림');
  await expect(page.locator('[data-iss-prep-group="homework"]')).toContainText('롱톤 끝에서 음이 처짐');
  await expect(page.locator('main')).not.toContainText(/해결책|안정화/);
  const before = await stored(page);
  await page.locator('[data-iss-prep="homework"][value="hw-2"]').uncheck();
  await page.locator('[data-iss-prep-fill]').click();
  await sheet(page, '준비 메모').getByRole('button', {name:'아래에 붙이기'}).click();
  const memo = page.locator('#iss-prep-form textarea[name=prep]');
  await expect(memo).toHaveValue(/^발성 질문\n- 질문: ‘고음에서 턱이 들림’ 지켰는데 또 나왔어요 \(11월 28일\)$/);
  expect(await stored(page)).toBe(before);
  await page.locator('#iss-prep-form button[type=submit]').click();
  expect((await db(page)).lessons.find(l => l.id === 'L5').prepMemo).toMatch(/^발성 질문\n.*고음에서 턱이 들림/s);
});
test('the lesson sheet offers the same list above 준비 메모, folded', async ({page}) => {
  const d = rich();
  d.assignments.push({id:'hw-1', title:'고음에서 턱이 들림', pointId:'point:p1', lessonId:'L1', status:'done', doneAt:at('2026-11-10'), created:at('2026-11-07')});
  await boot(page, d, {hash:'#/lesson/L5'});
  await page.locator('[data-edit-lesson]').click();
  const panel = page.locator('[data-iss-prep-panel]');
  await expect(panel).toBeVisible();
  await expect(panel).not.toHaveAttribute('open', '');
  await panel.locator('summary').click();
  await panel.locator('[data-iss-prep-fill]').click();
  await expect(page.locator('#lesson-form textarea[name=prep]')).toHaveValue(/고음에서 턱이 들림/);
  // A finished lesson's sheet has no panel.
  await page.locator('.sheet [data-close]').first().click();
  const leave = page.getByRole('dialog').getByRole('button', {name:/닫기|나가기|버리기/});
  if (await leave.count()) await leave.first().click();
  await to(page, '#/lesson/L4');
  await page.locator('[data-edit-lesson]').click();
  await expect(page.locator('#lesson-form')).toBeVisible();
  await expect(page.locator('[data-iss-prep-panel]')).toHaveCount(0);
});

test('디렉션 목록은 하나: #/issues opens the one list; groups, the ones given once (악보 필기 included) with + 이번 주; no sort, focus or status', async ({page}) => {
  await boot(page, rich(), {hash:'#/issues'});
  await expect(page).toHaveURL(/#\/homework$/);
  await expect(page.locator('#top h1')).toHaveText('디렉션');
  const before = await stored(page);
  // Nothing is 이번 주 yet: the list opens on 남은 것 (both groups and the two given once).
  await expect(page.locator('[data-lt-seg]')).toHaveText(['이번 주 0', '남은 것 4', '끝 0', '전체 4']);
  await expect(page.locator('[data-lt-seg="doing"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-lt-direction] .item-title')).toHaveText(['고음에서 턱이 들림', '롱톤 끝 음 처짐']);
  await expect(page.locator('[data-lt-point] .item-title')).toHaveText(['숨이 부족해 프레이즈 끝이 흔들림', '30마디 숨 미리 마시기']);
  await expect(page.locator('[data-iss-filter],[data-iss-sort],[data-iss-focus-card],.iss-status,[data-iss-group],[data-iss-row]')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText(/해결책|안정화|묶|집중해 볼|확인을 눌러/);
  expect(await stored(page)).toBe(before);
  // + 이번 주 on a 한 번 나온 디렉션: one tap, as on the lesson screen (owner 2026-12-11) — no sheet; it is 이번 주 with [지켰어요 0/3].
  await page.locator('[data-lt-point="point:p5"] [data-iss-homework]').click();
  await expect(page.locator('.toast')).toContainText('이번 주에 넣었어요');
  await expect(page.locator('.sheet[role=dialog]')).toHaveCount(0);
  await expect(page.locator('[data-lt-seg]')).toHaveText(['이번 주 1', '남은 것 4', '끝 0', '전체 4']);
  const task = (await db(page)).assignments.find(t => t.pointId === 'point:p5');
  expect(task).toMatchObject({status:'active', lessonId:'L4'});
  await expect(page.locator('[data-lt-task="' + task.id + '"] [data-hw-keep]')).toHaveText('지켰어요 0/3');
  await expect(page.locator('[data-lt-point="point:p5"]')).toHaveCount(0);
  await noOverflow(page);
  expect(page.__errors).toEqual([]);
});

test('the cards on 오늘 · 내 곡 · 기록 · 성장 show the same numbers and open the same problem', async ({page}) => {
  // 오늘 lists only what is 이번 주 (owner 2026-12-10): I1 is (its 디렉션 p4 of the last lesson), I2 is not.
  const d = rich();
  d.assignments.push({id:'w1', pointId:'point:p4', lessonId:'L4', lessonIds:['L4'], title:'고음 턱 들림', status:'active', songId:'s1', created:at('2026-11-28'), updatedAt:at('2026-11-28')});
  await boot(page, d, {hash:'#/home'});
  const home = page.locator('.vz-student-home [data-home-issues]');
  await expect(home.locator('[data-home-issue]')).toHaveCount(1);
  await expect(home.locator('[data-home-issue="issue:I1"]')).toContainText('고음에서 턱이 들림');
  await expect(home.locator('[data-home-issue="issue:I1"] small')).toHaveText('이번 주 디렉션 · 지켰어요 0/3');
  await home.locator('[data-home-issue="issue:I1"]').click();
  await expect(page.locator('[data-iss-numbers]')).toContainText('또 나옴 · 3번');
  await expect(page.locator('.v-nav a[data-nav="home"]')).toHaveAttribute('aria-current', 'page');
  await to(page, '#/song/s1');
  const song = page.locator('[data-iss-song]');
  await expect(song.locator('[data-iss-song-row]')).toHaveCount(1);
  await expect(song.locator('[data-iss-song-row="issue:I1"]')).toHaveText(/고음에서 턱이 들림\s*또 나옴 · 3번$/);
  await song.locator('[data-iss-song-row="issue:I1"]').click();
  await expect(page.locator('.v-nav a[data-nav="songs"]')).toHaveAttribute('aria-current', 'page');
  await to(page, '#/lessons');
  await expect(page.locator('[data-iss-list-link]')).toHaveText('디렉션 전체 4개'); // the list's own 전체 number (2 groups + 2 given once)
  await to(page, '#/vocal-growth');
  const growth = page.locator('[data-iss-growth]');
  // No status counts (owner 2026-12-09): every 디렉션 and the ones given again.
  await expect(growth.locator('[data-iss-count]')).toHaveCount(2);
  await expect(growth.locator('[data-iss-count="all"] strong')).toHaveText('4');
  await expect(growth.locator('[data-iss-count="again"] strong')).toHaveText('1');
  await growth.locator('[data-iss-growth-all]').click();
  await expect(page).toHaveURL(/#\/homework$/);                      // the one 디렉션 list (owner 2026-12-10)
  await page.locator('[data-lt-seg="all"]').click();                 // it opens on 이번 주 (I1 only)
  await expect(page.locator('[data-lt-direction]')).toHaveCount(2);
});

test('오늘 shows no 디렉션 that is not 이번 주 — not an open one, not one kept as 이번 주 집중 before', async ({page}) => {
  const d = rich();
  IM.setFocus(d, 'week:2026-11-30', 'issue:I2', 2);
  await boot(page, d, {hash:'#/home'});
  await expect(page.locator('.vz-student-home')).toBeVisible();
  await expect(page.locator('.vz-student-home [data-home-issues]')).toBeHidden();
  expect(await page.evaluate(() => VZ.db.practicePlans.find(p => p.id === 'week:2026-11-30').issueTargets)).toEqual([{issueId:'issue:I2', times:2}]); // the old choice is kept
  // The week plan row with only issueTargets does not give 주간 연습 a target.
  expect(await page.evaluate(() => VZ.db.practicePlans.find(p => p.id === 'week:2026-11-30').targetMinutes)).toBeUndefined();
});

test('nothing to show: no card on 오늘, 내 곡, 성장 and no link on the lesson list; 레슨 정리 invites the first point', async ({page}) => {
  await boot(page, base({lessons:[lesson('L1', '2026-11-28')]}), {hash:'#/home'});
  await expect(page.locator('.vz-student-home [data-home-issues]')).toBeHidden();
  await to(page, '#/song/s1');
  await expect(page.locator('[data-song-issues]')).toBeEmpty();
  await to(page, '#/lessons');
  await expect(page.locator('[data-iss-list-link]')).toHaveCount(0);
  await to(page, '#/vocal-growth');
  await expect(page.locator('[data-growth-month]')).toBeVisible();
  await expect(page.locator('[data-iss-growth]')).toHaveCount(0);
  await to(page, '#/lesson/L1');
  await expect(section(page)).toContainText('아직 이 레슨에 적은 디렉션이 없어요.');
  await section(page).locator('[data-ld-add]').click();
  const add = sheet(page, '디렉션 추가');
  await add.locator('[data-iss-line]').first().click();
  await expect(add.locator('textarea[name=text]')).toHaveValue('고음에서 턱이 들려요.');
});

test('the rows follow the account through a sync both ways: no row twice, nothing lost, edits by time', async ({page, browser}, info) => {
  await boot(page, rich(), {hash:'#/issue/issue:I1'});
  const u = info.project.use, context = await browser.newContext({viewport:u.viewport, isMobile:u.isMobile, hasTouch:u.hasTouch, deviceScaleFactor:u.deviceScaleFactor, userAgent:u.userAgent, baseURL:new URL(page.url()).origin});
  await context.addInitScript(() => { window.VZIP_DEVICE_SESSIONS_ENABLED = false; window.VZIP_APPROVED_HOME_ENABLED = true; });
  const phone = await context.newPage();
  await boot(phone, base(), {hash:'#/issues'});
  await sync(phone, await db(page));
  await expect(phone.locator('[data-lt-direction]')).toHaveCount(2);
  // The phone adds a trial and a status; the iPad adds a solution, meanwhile.
  await to(phone, '#/issue/issue:I1');
  // 해봤어요 is not on the screens any more (owner 2026-12-09): the rows written before still sync as they are.
  await phone.evaluate(() => VZ.change(d => window.VzipIssueModel.addTrial(d, {target:'sol:S1', result:'no', date:VZ.today()}, {now:Date.now()})));
  await phone.evaluate(() => VZ.change(d => window.VzipIssueModel.setStatus(d, 'issue:I1', 'improving', {now:Date.now() + 1000})));
  await page.evaluate(() => VZ.change(d => window.VzipIssueModel.addSolution(d, {issueId:'issue:I1', source:'self', text:'빨대 발성'}, {now:Date.now(), uid:'ipad1'})));
  await sync(page, await db(phone)); await sync(phone, await db(page)); await sync(page, await db(phone));
  for (const p of [page, phone]) {
    const d = await db(p), ids = [...d.issues, ...d.discoveries, ...d.scoreAnnotations].map(r => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(rowsOf(d, 'sol:').map(r => r.id).sort()).toEqual(['sol:S1', 'sol:S2', 'sol:ipad1']);
    expect(d.discoveries.filter(r => r.target === 'sol:S1')).toHaveLength(3);
    expect(rowsOf(d, 'ist:issue:I1').map(r => r.status)).toEqual(['open', 'practicing', 'improving']);
    expect(d.scoreAnnotations.filter(r => r.issueId === 'issue:I1').map(r => r.id).sort()).toEqual(['point:p1', 'point:p3', 'point:p4']);
  }
  await to(page, '#/issue/issue:I1');
  // The old 해결책 reads as its words only (no 효과 verdict on screen, owner 2026-12-10); its rows are all there (above).
  await expect(page.locator('[data-iss-sol="sol:S1"] .iss-sol-text')).toHaveText('턱 아래 손가락 대고 롱톤');
  await expect(page.locator('[data-iss-sol="sol:S1"] [data-iss-rate]')).toHaveCount(0);
  await context.close();
});
