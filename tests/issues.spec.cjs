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
const section = page => page.locator('[data-lesson-issues]');
const point = (page, id) => section(page).locator('[data-iss-point="' + id + '"]');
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

test('레슨 정리 shows the lesson points in order, the 악보 필기 point among them, and opening it writes nothing', async ({page}) => {
  await boot(page, rich(), {hash:'#/lesson/L4'});
  await expect(section(page).getByRole('heading', {name:/레슨 정리/})).toBeVisible();
  const before = await stored(page);
  await expect(section(page).locator('.iss-point-text')).toHaveText(['고음 턱 들림', '숨이 부족해 프레이즈 끝이 흔들림', '30마디 숨 미리 마시기']);
  await expect(point(page, 'point:m1').locator('.iss-point-meta')).toContainText('악보 필기');
  await expect(point(page, 'point:p4').locator('[data-iss-issue-chip="issue:I1"]')).toContainText('고음에서 턱이 들림 · 같은 디렉션 3번 받았어요');
  await expect(point(page, 'point:p5').locator('[data-iss-group]')).toHaveText('같은 디렉션 묶기');
  await expect(point(page, 'point:p4').locator('[data-iss-sev][aria-pressed="true"]')).toHaveCount(2);
  // 해결책 of the problem written in other lessons: pointed to, not repeated here; the trials since this lesson.
  await expect(section(page).locator('[data-iss-sol-group="issue:I1"]')).toContainText('다른 해결책 2개는 디렉션 화면에서 봐요');
  await expect(section(page).locator('[data-iss-after]')).toHaveCount(1);
  await expect(section(page).locator('[data-iss-after]')).toContainText('조금');
  expect(await stored(page)).toBe(before);
  await targets(section(page).locator('[data-iss-sev],[data-iss-move],.iss-chip'));
  await noOverflow(page);
  // The 악보 필기 point is the score row itself: shown here, never copied.
  expect((await db(page)).scoreAnnotations.filter(r => r.fromMark)).toHaveLength(1);
});

test('severity: a dot sets it, the same dot again clears it, the order moves with the arrows', async ({page}) => {
  await boot(page, rich(), {hash:'#/lesson/L4'});
  await point(page, 'point:p5').locator('[data-iss-sev="3"]').click();
  await expect(point(page, 'point:p5').locator('[data-iss-sev][aria-pressed="true"]')).toHaveCount(3);
  expect((await db(page)).scoreAnnotations.find(r => r.id === 'point:p5').severity).toBe(3);
  await point(page, 'point:p5').locator('[data-iss-sev="3"]').click();
  await expect(point(page, 'point:p5').locator('[data-iss-sev][aria-pressed="true"]')).toHaveCount(0);
  expect((await db(page)).scoreAnnotations.find(r => r.id === 'point:p5')).not.toHaveProperty('severity');
  await point(page, 'point:m1').locator('[data-iss-move="-1"]').click();
  await expect(section(page).locator('.iss-point-text')).toHaveText(['고음 턱 들림', '30마디 숨 미리 마시기', '숨이 부족해 프레이즈 끝이 흔들림']);
  const d = await db(page);
  expect(['point:p4', 'point:m1', 'point:p5'].map(id => d.scoreAnnotations.find(r => r.id === id).rank)).toEqual([1, 2, 3]);
  expect(d.scoreAnnotations.find(r => r.id === 'point:m1').fromMark).toBe('mark:k1'); // the mark link is kept
});

test('a new point: "지난번이랑 같은 디렉션이에요?" only suggests, 아니에요 links nothing', async ({page}) => {
  await boot(page, rich(), {hash:'#/lesson/L4'});
  await section(page).locator('h2 [data-iss-add-point]').click();
  const add = sheet(page, '디렉션 추가');
  await add.locator('textarea[name=text]').fill('고음에서 턱이 자꾸 들려요');
  await add.locator('select[name=song]').selectOption('s1');
  await page.locator('button[form=iss-point-form]').click();
  const group = sheet(page, '지난번이랑 같은 디렉션이에요?');
  await expect(group.locator('[data-iss-same-id="issue:I1"] [data-iss-same-yes]')).toBeVisible();
  await expect(group).toContainText('추천이에요. 같아요를 누른 것만 같은 디렉션으로 묶여요.');
  expect(await group.locator('[data-iss-same-row]').count()).toBeLessThanOrEqual(3);
  let d = await db(page);
  const added = d.scoreAnnotations.find(r => r.text === '고음에서 턱이 자꾸 들려요');
  expect(added).toMatchObject({kind:'score-point', lessonId:'L4', songId:'s1'}); expect(added).not.toHaveProperty('issueId');
  const before = await stored(page);
  await page.locator('[data-iss-same-no]').click();
  await expect(group).toHaveCount(0);
  expect(await stored(page)).toBe(before);
  await expect(point(page, added.id).locator('[data-iss-group]')).toHaveText('비슷한 디렉션 1개 · 묶기');
});

test('문제 · 방법: either one is enough, 저장 waits for one, both are kept and shown', async ({page}) => {
  await boot(page, rich(), {hash:'#/lesson/L4'});
  await section(page).locator('h2 [data-iss-add-point]').click();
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

test('confirming the suggestion links the point and the count grows on the lesson and the problem', async ({page}) => {
  await boot(page, rich(), {hash:'#/lesson/L4'});
  await point(page, 'point:p5').locator('[data-iss-group]').click();
  const group = sheet(page, '같은 디렉션 묶기');
  await expect(group.locator('[data-iss-no-suggest]')).toBeVisible();
  await group.locator('.iss-others summary').click();
  await group.locator('[data-iss-link="issue:I1"]').click();
  await expect(point(page, 'point:p5').locator('[data-iss-issue-chip]')).toContainText('같은 디렉션 4번 받았어요');
  expect((await db(page)).scoreAnnotations.find(r => r.id === 'point:p5').issueId).toBe('issue:I1');
  await to(page, '#/issue/issue:I1');
  await expect(page.locator('[data-iss-numbers]')).toContainText('같은 디렉션 4번 받았어요');
});

test('새 문제로 makes a problem with the point and an open status row', async ({page}) => {
  await boot(page, rich(), {hash:'#/lesson/L4'});
  await point(page, 'point:m1').locator('[data-iss-group]').click();
  const group = sheet(page, '같은 디렉션 묶기');
  await group.locator('input[name=title]').fill('숨 준비가 늦음');
  await group.locator('[data-iss-new]').click();
  await expect(point(page, 'point:m1').locator('[data-iss-issue-chip]')).toContainText('숨 준비가 늦음 · 한 번 받았어요');
  const d = await db(page), row = rowsOf(d, 'issue:').find(r => r.title === '숨 준비가 늦음');
  expect(rowsOf(d, 'ist:').filter(r => r.issueId === row.id).map(r => r.status)).toEqual(['open']);
  expect(d.scoreAnnotations.find(r => r.id === 'point:m1')).toMatchObject({issueId:row.id, fromMark:'mark:k1', text:'30마디 숨 미리 마시기'});
  expect(d.scoreAnnotations.filter(r => r.kind === 'score-point')).toHaveLength(6); // grouped, never copied
});

test('문제 상세: numbers, the severity line marked 내 평가, the timeline and the links', async ({page}) => {
  await boot(page, rich(), {hash:'#/issue/issue:I1'});
  const before = await stored(page);
  await expect(page.locator('[data-iss-title]')).toHaveText('고음에서 턱이 들림');
  await expect(page.locator('[data-iss-detail] [data-status]').first()).toHaveText('연습 중');
  await expect(page.locator('[data-iss-numbers]')).toHaveText('같은 디렉션 3번 받았어요 · 해결책 2가지 · 처음 11월 7일 · 최근 11월 28일 · 시도 2회');
  await expect(page.locator('.iss-sev-svg circle')).toHaveCount(3);
  await expect(page.locator('.iss-sev-svg')).toHaveAttribute('aria-label', /내 평가/);
  await expect(page.locator('.iss-timeline .iss-tl-lesson')).toHaveCount(3);
  await expect(page.locator('[data-iss-analysis]')).toContainText('측정');
  await expect(page.locator('.iss-links')).toContainText('이 디렉션으로 만든 숙제가 없어요.');
  expect(await stored(page)).toBe(before);
  await noOverflow(page);
});

test('trials below three are each shown, the rate only from the third', async ({page}) => {
  await boot(page, rich(), {hash:'#/issue/issue:I1'});
  const s1 = page.locator('[data-iss-sol="sol:S1"]');
  await expect(s1.locator('[data-iss-rate]')).toHaveText('아직 부족해요 (2/3)');
  await expect(s1.locator('[data-iss-trial]')).toHaveCount(2);
  await expect(s1.locator('[data-iss-trial]').first()).toContainText('11월 30일');
  await expect(s1.locator('[data-iss-trial]').first()).toContainText('숨을 반 박 일찍');
  await expect(s1.locator('[data-iss-counts]')).toHaveText('효과 있음 1 · 조금 1 · 아직 모르겠음 0 · 효과 없음 0');
  await expect(page.locator('[data-iss-sol="sol:S2"] [data-iss-rate]')).toHaveText('아직 부족해요 (0/3)');
  await s1.locator('[data-iss-try]').click();
  const t = sheet(page, '해봤어요');
  await t.getByText('효과 있음', {exact:true}).click();
  await page.locator('button[form=iss-trial-form]').click();
  await expect(s1.locator('[data-iss-rate]')).toHaveText('효과 있음 2/3 · 67%');
  await expect(s1.locator('[data-iss-trial]')).toHaveCount(3);
  const trials = (await db(page)).discoveries.filter(r => r.target === 'sol:S1');
  expect(trials).toHaveLength(3);
  for (const r of trials) expect(r.id).toMatch(/^trial:sol:S1:[0-9a-z]+$/);
  expect(trials.find(r => r.date === '2026-12-05')).toMatchObject({kind:'trial', result:'works'});
  // The status stays what the person chose: a good result is no resolution.
  await expect(page.locator('[data-iss-detail] [data-status]').first()).toHaveText('연습 중');
});

test('never resolved by the app: silence is told, the status stays, no status row is written', async ({page}) => {
  await boot(page, rich(), {hash:'#/issue/issue:I2'});
  await expect(page.locator('[data-iss-silent]')).toHaveText('최근 3번 레슨에서 언급 없음');
  await expect(page.locator('[data-iss-detail] [data-status]').first()).toHaveText('미해결');
  await to(page, '#/issues');
  await expect(page.locator('[data-iss-row="issue:I2"] [data-status]')).toHaveText('미해결');
  await to(page, '#/home');
  await to(page, '#/vocal-growth');
  await expect(page.locator('[data-iss-count="stable"] strong')).toHaveText('0');
  expect(rowsOf(await db(page), 'ist:issue:I2')).toHaveLength(1);
});

test('the person picks one of the six statuses, with a note, and the history keeps every choice', async ({page}) => {
  await boot(page, rich(), {hash:'#/issue/issue:I1'});
  await page.locator('[data-iss-status]').click();
  const s = sheet(page, '상태 고르기');
  await expect(s.locator('[data-iss-set-status]')).toHaveCount(6);
  await expect(s.locator('[data-iss-set-status]').locator('.item-title')).toHaveText(['미해결', '이해 중', '연습 중', '부분 개선', '안정화', '재발']);
  await s.locator('[data-iss-status-note]').fill('세 번 연속 괜찮음');
  await s.locator('[data-iss-set-status="stable"]').click();
  await expect(page.locator('[data-iss-detail] [data-status]').first()).toHaveText('안정화');
  const rows = rowsOf(await db(page), 'ist:issue:I1');
  expect(rows.map(r => r.status)).toEqual(['open', 'practicing', 'stable']);
  expect(rows.at(-1)).toMatchObject({note:'세 번 연속 괜찮음', kind:'status'});
  await page.locator('[data-iss-status]').click();
  await expect(sheet(page, '상태 고르기').locator('.iss-history li')).toHaveCount(3);
});

test('a new point on a stable problem: 재발일까요? is asked, 아니요 keeps it, the detail asks again until answered', async ({page}) => {
  const d = rich();
  d.lessons.push(lesson('L6', '2026-12-03'));
  IM.setStatus(d, 'issue:I1', 'stable', {now:at('2026-11-29')});
  await boot(page, d, {hash:'#/issue/issue:I1'});
  await expect(page.locator('[data-iss-relapse]')).toHaveCount(0); // the points so far are older than 안정화
  await to(page, '#/lesson/L6');
  await section(page).locator('.empty [data-iss-add-point]').click();
  await sheet(page, '디렉션 추가').locator('textarea[name=text]').fill('고음에서 턱이 들려요');
  await sheet(page, '디렉션 추가').locator('select[name=song]').selectOption('s1');
  await page.locator('button[form=iss-point-form]').click();
  await sheet(page, '지난번이랑 같은 디렉션이에요?').locator('[data-iss-same-id="issue:I1"] [data-iss-same-yes]').click();
  const ask = sheet(page, '재발일까요?');
  await expect(ask).toBeVisible();
  await ask.getByRole('button', {name:'아니요'}).click();
  expect(rowsOf(await db(page), 'ist:issue:I1').at(-1).status).toBe('stable');
  await to(page, '#/issue/issue:I1');
  await expect(page.locator('[data-iss-relapse]')).toBeVisible();
  await page.locator('[data-iss-relapse-yes]').click();
  await expect(page.locator('[data-iss-detail] [data-status]').first()).toHaveText('재발');
  expect(rowsOf(await db(page), 'ist:issue:I1').at(-1).status).toBe('relapsed');
});

test('merge: asked first, nothing deleted, the merged problem points to the other, undo brings it back', async ({page}) => {
  await boot(page, rich(), {hash:'#/issue/issue:I2'});
  const before = await db(page);
  await page.locator('[data-iss-merge]').click();
  await sheet(page, '다른 디렉션과 합치기').locator('[data-iss-merge-into="issue:I1"]').click();
  const ask = sheet(page, '디렉션 합치기');
  await expect(ask).toContainText('아무것도 지우지 않고');
  await ask.getByRole('button', {name:'합치기'}).click();
  await expect(page).toHaveURL(/#\/issue\/issue%3AI1$|#\/issue\/issue:I1$/);
  await expect(page.locator('[data-iss-numbers]')).toContainText('같은 디렉션 4번 받았어요');
  const after = await db(page);
  expect(rowsOf(after, 'issue:').find(r => r.id === 'issue:I2').mergedInto).toBe('issue:I1');
  expect(after.scoreAnnotations.length).toBe(before.scoreAnnotations.length);
  expect(after.issues.length).toBe(before.issues.length);
  await to(page, '#/issues');
  await expect(page.locator('[data-iss-row]')).toHaveCount(1);
  await page.locator('[data-iss-show-merged]').click();
  await expect(page.locator('#view')).toContainText('→ 고음에서 턱이 들림');
  await to(page, '#/issue/issue:I2');
  await expect(page.locator('[data-iss-merged]')).toBeVisible();
  await page.locator('[data-iss-merged] [data-iss-unmerge]').click();
  await expect(page.locator('[data-iss-detail]')).toBeVisible();
  expect(rowsOf(await db(page), 'issue:').find(r => r.id === 'issue:I2')).not.toHaveProperty('mergedInto');
});

test('split: the chosen points go to a new problem, the solutions stay', async ({page}) => {
  await boot(page, rich(), {hash:'#/issue/issue:I1'});
  await page.locator('[data-iss-split]').click();
  const s = sheet(page, '디렉션 나누기');
  await s.locator('input[value="point:p4"]').check();
  await s.locator('input[name=title]').fill('고음 턱 (11월 말)');
  await page.locator('button[form=iss-split-form]').click();
  await expect(page.locator('[data-iss-title]')).toHaveText('고음 턱 (11월 말)');
  await expect(page.locator('[data-iss-numbers]')).toContainText('한 번 받았어요 · 해결책 0가지');
  const d = await db(page), fresh = rowsOf(d, 'issue:').find(r => r.title === '고음 턱 (11월 말)');
  expect(d.scoreAnnotations.find(r => r.id === 'point:p4').issueId).toBe(fresh.id);
  expect(rowsOf(d, 'sol:').map(r => r.issueId)).toEqual(['issue:I1', 'issue:I1']);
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
  await expect(page.locator('[data-iss-numbers]')).toContainText('같은 디렉션 3번 받았어요');
  await expect(page.locator('.iss-timeline')).toContainText('삭제된 레슨');
});

test('숙제로: the sheet starts with the point, the homework keeps pointId and is never completed by a trial or a recording', async ({page}) => {
  await boot(page, rich(), {hash:'#/lesson/L4'});
  await point(page, 'point:p4').locator('[data-iss-homework]').click();
  const s = sheet(page, '숙제 추가');
  await expect(s.locator('textarea[name=title]')).toHaveValue('고음 턱 들림');
  await page.locator('button[form=task-form]').click();
  await expect(point(page, 'point:p4').locator('[data-hw-keep]')).toHaveText('지켰어요 0/3'); // no check box: 3 taps finish it (owner 2026-12-08)
  let task = (await db(page)).assignments.find(t => t.pointId === 'point:p4');
  expect(task).toMatchObject({title:'고음 턱 들림', status:'active', lessonId:'L4'});
  await to(page, '#/issue/issue:I1');
  await page.locator('[data-iss-sol="sol:S1"] [data-iss-try]').click();
  await sheet(page, '해봤어요').getByText('효과 있음', {exact:true}).click();
  await page.locator('button[form=iss-trial-form]').click();
  await expect(page.locator('[data-iss-sol="sol:S1"] [data-iss-trial]')).toHaveCount(3);
  task = (await db(page)).assignments.find(t => t.pointId === 'point:p4');
  expect(task.status).toBe('active');
  await expect(page.locator('[data-iss-hw]')).toContainText('고음 턱 들림');
});

test('다음 레슨 준비: gathered, not stored; 고른 것 goes under the memo only after asking, saved with the button', async ({page}) => {
  const d = rich();
  d.lessons.find(l => l.id === 'L5').prepMemo = '발성 질문';
  IM.addTrial(d, {target:'sol:S1', result:'not-yet', date:'2026-12-01'}, {now:at('2026-12-01'), rand:() => .5});
  await boot(page, d, {hash:'#/lesson/L5'});
  await page.locator('[data-lesson-prep]').click();
  await expect(page.locator('[data-iss-prep-group]')).toHaveCount(3);
  await expect(page.locator('[data-iss-prep-group="questions"]')).toContainText('‘턱 아래 손가락 대고 롱톤’가 아직 잘 안 돼요. 다른 방법이 있을까요?');
  await expect(page.locator('[data-iss-prep-group="problems"]')).toContainText('고음에서 턱이 들림');
  await expect(page.locator('[data-iss-prep-group="problems"]')).toContainText('롱톤 끝 음 처짐');
  const before = await stored(page);
  await page.locator('[data-iss-prep="problems"][value="issue:I2"]').uncheck();
  await page.locator('[data-iss-prep-fill]').click();
  await sheet(page, '준비 메모').getByRole('button', {name:'아래에 붙이기'}).click();
  const memo = page.locator('#iss-prep-form textarea[name=prep]');
  await expect(memo).toHaveValue(/^발성 질문\n/);
  await expect(memo).toHaveValue(/고음에서 턱이 들림/);
  await expect(memo).not.toHaveValue(/롱톤 끝 음 처짐/);
  expect(await stored(page)).toBe(before);
  await page.locator('#iss-prep-form button[type=submit]').click();
  expect((await db(page)).lessons.find(l => l.id === 'L5').prepMemo).toMatch(/^발성 질문\n.*고음에서 턱이 들림/s);
});

test('the lesson sheet offers the same list above 준비 메모, folded', async ({page}) => {
  await boot(page, rich(), {hash:'#/lesson/L5'});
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

test('문제 목록: status filter, sort, the points not grouped yet (악보 필기 included) and the focus suggestion', async ({page}) => {
  await boot(page, rich(), {hash:'#/issues'});
  await expect(page.locator('[data-iss-row]')).toHaveCount(2);
  await page.locator('[data-iss-filter="practicing"]').click();
  await expect(page.locator('[data-iss-row]')).toHaveCount(1);
  await expect(page.locator('[data-iss-row]')).toContainText('고음에서 턱이 들림');
  await page.locator('[data-iss-filter="stable"]').click();
  await expect(page.locator('[data-iss-row]')).toHaveCount(0);
  await page.locator('[data-iss-filter="all"]').click();
  await page.locator('[data-iss-sort="count"]').click();
  await expect(page.locator('[data-iss-row] .item-title')).toHaveText(['고음에서 턱이 들림', '롱톤 끝 음 처짐']);
  await expect(page.locator('[data-iss-loose] .item-title')).toHaveText(['숨이 부족해 프레이즈 끝이 흔들림', '30마디 숨 미리 마시기']);
  await expect(page.locator('[data-iss-loose]')).toContainText('악보 필기');
  const before = await stored(page);
  await expect(page.locator('[data-iss-focus-row="issue:I1"]')).toContainText('최근 4번 중 3번');
  expect(await stored(page)).toBe(before);
  await page.locator('[data-iss-focus="week"][data-issue="issue:I1"]').click();
  await expect(page.locator('[data-iss-focus-row="issue:I1"]')).toContainText('이번 주 집중');
  const plan = (await db(page)).practicePlans.find(p => p.id === 'week:2026-11-30');
  expect(plan).toMatchObject({period:'week', date:'2026-11-30'});
  expect(plan.issueTargets.map(t => t.issueId)).toEqual(['issue:I1']);
  await noOverflow(page);
});

test('the cards on 오늘 · 내 곡 · 기록 · 성장 show the same numbers and open the same problem', async ({page}) => {
  await boot(page, rich(), {hash:'#/home'});
  const home = page.locator('.vz-student-home [data-home-issues]');
  await expect(home.locator('[data-home-issue]')).toHaveCount(2);
  await expect(home.locator('[data-home-issue="issue:I1"]')).toContainText('고음에서 턱이 들림');
  await expect(home.locator('[data-home-issue="issue:I1"] small')).toHaveText('레슨 디렉션 · 연습 중 · 같은 디렉션 3번 받았어요 · 최근 조금');
  await home.locator('[data-home-issue="issue:I1"]').click();
  await expect(page.locator('[data-iss-numbers]')).toContainText('같은 디렉션 3번 받았어요');
  await expect(page.locator('.v-nav a[data-nav="home"]')).toHaveAttribute('aria-current', 'page');
  await to(page, '#/song/s1');
  const song = page.locator('[data-iss-song]');
  await expect(song.locator('[data-iss-song-row]')).toHaveCount(1);
  await expect(song.locator('[data-iss-song-row="issue:I1"]')).toContainText('같은 디렉션 3번 받았어요 · 효과 있던 방법: 턱 아래 손가락 대고 롱톤');
  await song.locator('[data-iss-song-row="issue:I1"]').click();
  await expect(page.locator('.v-nav a[data-nav="songs"]')).toHaveAttribute('aria-current', 'page');
  await to(page, '#/lessons');
  await expect(page.locator('[data-iss-list-link]')).toContainText('레슨 디렉션 2개');
  await to(page, '#/vocal-growth');
  const growth = page.locator('[data-iss-growth]');
  await expect(growth.locator('[data-iss-count="open"] strong')).toHaveText('1');
  await expect(growth.locator('[data-iss-count="practicing"] strong')).toHaveText('1');
  await expect(growth.locator('[data-iss-count]')).toHaveCount(6);
  await growth.locator('[data-iss-growth-all]').click();
  await expect(page.locator('[data-iss-row]')).toHaveCount(2);
  await expect(page.locator('.v-nav a[data-nav="growth"]')).toHaveAttribute('aria-current', 'page');
});

test('a focus chosen for this week comes first on 오늘', async ({page}) => {
  const d = rich();
  IM.setFocus(d, 'week:2026-11-30', 'issue:I2', 2);
  await boot(page, d, {hash:'#/home'});
  const rows = page.locator('.vz-student-home [data-home-issues] [data-home-issue]');
  await expect(rows.first()).toHaveAttribute('data-home-issue', 'issue:I2');
  await expect(rows.first().locator('small')).toHaveText(/^이번 주 집중 · 미해결 · 한 번 받았어요/);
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
  await expect(section(page)).toContainText('이 레슨에서 들은 디렉션을 적어 볼까요?');
  await section(page).locator('.empty [data-iss-add-point]').click();
  const add = sheet(page, '디렉션 추가');
  await add.locator('[data-iss-line]').first().click();
  await expect(add.locator('textarea[name=text]')).toHaveValue('고음에서 턱이 들려요.');
});

test('a solution of the lesson: added from 레슨 정리 with the lesson and the teacher as the source', async ({page}) => {
  await boot(page, rich(), {hash:'#/lesson/L4'});
  await section(page).locator('[data-iss-add-sol="issue:I1"]').click();
  const s = sheet(page, '해결책 추가');
  await expect(s.locator('input[name=source][value=teacher]')).toBeChecked();
  await s.locator('textarea[name=text]').fill('입을 세로로 열고 고음 진입');
  await page.locator('button[form=iss-sol-form]').click();
  await expect(section(page).locator('[data-iss-sol-group="issue:I1"] .iss-sol')).toHaveCount(1);
  const row = rowsOf(await db(page), 'sol:').find(r => r.text === '입을 세로로 열고 고음 진입');
  expect(row).toMatchObject({issueId:'issue:I1', source:'teacher', lessonId:'L4', kind:'solution'});
});

test('the rows follow the account through a sync both ways: no row twice, nothing lost, edits by time', async ({page, browser}, info) => {
  await boot(page, rich(), {hash:'#/issue/issue:I1'});
  const u = info.project.use, context = await browser.newContext({viewport:u.viewport, isMobile:u.isMobile, hasTouch:u.hasTouch, deviceScaleFactor:u.deviceScaleFactor, userAgent:u.userAgent, baseURL:new URL(page.url()).origin});
  await context.addInitScript(() => { window.VZIP_DEVICE_SESSIONS_ENABLED = false; window.VZIP_APPROVED_HOME_ENABLED = true; });
  const phone = await context.newPage();
  await boot(phone, base(), {hash:'#/issues'});
  await sync(phone, await db(page));
  await expect(phone.locator('[data-iss-row]')).toHaveCount(2);
  // The phone adds a trial and a status; the iPad adds a solution, meanwhile.
  await to(phone, '#/issue/issue:I1');
  await phone.locator('[data-iss-sol="sol:S1"] [data-iss-try]').click();
  await sheet(phone, '해봤어요').getByText('효과 없음', {exact:true}).click();
  await phone.locator('button[form=iss-trial-form]').click();
  await expect(phone.locator('[data-iss-sol="sol:S1"] [data-iss-trial]')).toHaveCount(3);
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
  await expect(page.locator('[data-iss-detail] [data-status]').first()).toHaveText('부분 개선');
  await expect(page.locator('[data-iss-sol="sol:S1"] [data-iss-rate]')).toHaveText('효과 있음 1/3 · 33%');
  await context.close();
});
