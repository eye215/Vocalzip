// 레슨 날 흐름 (app/lesson-day.js, app/lesson-day-model.js, app/lesson-repeat-model.js): 반복 레슨 일정, the 홈 레슨 카드 by a
// fixed clock (전 · 중 · 후), 레슨 정리 (챌린지 · 숙제 · 레슨비 · 레슨 완료), the 챌린지 panel of the score viewer with a
// 지적별 녹음 (fake microphone) attached as 전 and changed in one tap, the MR starting one measure before a 챌린지, the word
// on the issue screens, the same-챌린지 suggestion and the AI flow with a stubbed vzipCloudCoach. Invented data only.
const {test, expect} = require('@playwright/test');
const {IM, base, boot} = require('./helpers/issues-fixture.cjs');
const SHOTS = process.env.LD_SHOTS || '';
require('./legacy-session-mode.cjs')(test, {approvedHome:true});
test.use({timezoneId:'Asia/Seoul'});
const KST = (ymd, hm) => ymd + 'T' + hm + ':00+09:00';
const at = (ymd, hm = '12:00') => Date.parse(KST(ymd, hm));
const lesson = (id, date, extra = {}) => ({id, date, startTime:'20:00', endTime:'21:00', place:'연습실 가', teacher:'가상 선생', status:'scheduled', songIds:['s1', 's2'], songId:'s1', feedback:'', created:at('2026-11-01'), updatedAt:1, ...extra});
/** An earlier lesson with one grouped 챌린지 on s1 measures 12–14, and today's lesson LD (20:00–21:00) with two 챌린지. */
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
const homeCard = page => page.locator('[data-approved-home-host] > *').locator('[data-lesson-day]');

test('smoke: home card and 레슨 정리 render', async ({page}) => {
  await boot(page, day(), {time:KST('2026-12-05', '20:30')});
  await expect(homeCard(page)).toHaveAttribute('data-state', 'during');
  await page.goto('/#/lesson-wrap/LD');
  await expect(page.locator('[data-lesson-wrap]')).toBeVisible();
  expect(page.__errors).toEqual([]);
});
