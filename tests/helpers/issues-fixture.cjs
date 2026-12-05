// Fake data for 레슨 지적 누적 추적 (tests/issues.spec.cjs): four finished lessons and one coming, points (one from a
// 악보 필기 mark), two problems with their status rows, solutions and trials — all written with app/issue-model.js itself,
// so the rows have the stored shape. The app boots on a fixed clock (Saturday 2026-12-05). No live account, media or network.
const {expect} = require('@playwright/test');
const IM = require('../../app/issue-model.js');
const KEY = 'vocal-zip_mvp_v1', TODAY = '2026-12-05', NOW = '2026-12-05T03:00:00.000Z';
const stub = `window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:'ui-test-user',email:'test@example.invalid'}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{access_token:'t'}}})},
 storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:'/x.wav'},error:null}),upload:async()=>({error:null}),remove:async()=>({error:null})})},
 from:()=>{const c={};for(const m of ['select','eq','is','order','range','upsert','update','delete','maybeSingle','in','limit'])c[m]=()=>c;c.then=r=>r({data:[],error:null});return c}})};`;
const at = ymd => Date.parse(ymd + 'T05:00:00Z');
const lesson = (id, date, status = 'done') => ({id, date, startTime:'19:00', endTime:'20:00', place:'연습실 A', teacher:'가상 선생', status, songIds:['s1', 's2'], songId:'s1', feedback:status === 'done' ? '고음에서 턱이 들려요.\n롱톤 끝에서 음이 처져요.' : '', created:at(date)});
const base = (extra = {}) => ({categories:[], songs:[{id:'s1', title:'This Is the Moment'}, {id:'s2', title:'지금 이 순간'}], lessons:[], assignments:[], practices:[], performances:[],
  comparisonReports:[], dailyGoals:[], practicePlans:[], scoreAnnotations:[], issues:[], discoveries:[], settings:{}, ...extra});
/**
 * L1 11-07 · L2 11-14 · L3 11-21 · L4 11-28 (done), L5 12-12 (scheduled).
 * 문제 I1 "고음에서 턱이 들림" (s1): points in L1, L2, L4; 연습 중; solutions S1 (teacher, L1, trials 효과 있음 + 조금 = 2 < 3)
 *   and S2 (self, no trial).  문제 I2 "롱톤 끝 음 처짐" (s2): one point in L1; 미해결 (no point in the 3 lessons since).
 * Loose: "숨이 부족해 프레이즈 끝이 흔들림" (L4) and the 악보 필기 point "30마디 숨 미리 마시기" (L4, fromMark).
 */
function rich() {
  const d = base({lessons:[lesson('L1', '2026-11-07'), lesson('L2', '2026-11-14'), lesson('L3', '2026-11-21'), lesson('L4', '2026-11-28'), lesson('L5', '2026-12-12', 'scheduled')]});
  const pt = (uid, lessonId, text, songId, severity, extra = {}) => IM.addPoint(d, {text, lessonId, songId, severity, ...extra}, {now:at(d.lessons.find(l => l.id === lessonId).date), uid});
  pt('p1', 'L1', '고음에서 턱이 들림', 's1', 4, {measures:{from:12, to:14}});
  pt('p2', 'L1', '롱톤 끝에서 음이 처짐', 's2', 3);
  pt('p3', 'L2', '고음에서 턱이 올라감', 's1', 3);
  pt('p4', 'L4', '고음 턱 들림', 's1', 2);
  pt('p5', 'L4', '숨이 부족해 프레이즈 끝이 흔들림', 's2', '');
  // 악보 필기 (app/score-mark-actions.js): a score-point with fromMark, as the score sheet saves it — a lesson point too.
  d.scoreAnnotations.push({id:'point:m1', kind:'score-point', songId:'s2', measures:{from:30, to:30}, text:'30마디 숨 미리 마시기', lessonId:'L4', fromMark:'mark:k1', created:at('2026-11-28') + 5, updated:at('2026-11-28') + 5});
  IM.createIssue(d, {title:'고음에서 턱이 들림', skillKeys:['passaggio'], songIds:['s1'], pointIds:['point:p1', 'point:p3', 'point:p4']}, {now:at('2026-11-07') + 10, uid:'I1'});
  IM.setStatus(d, 'issue:I1', 'practicing', {now:at('2026-11-15')});
  IM.createIssue(d, {title:'롱톤 끝 음 처짐', songIds:['s2'], pointIds:['point:p2']}, {now:at('2026-11-07') + 20, uid:'I2'});
  IM.addSolution(d, {issueId:'issue:I1', source:'teacher', lessonId:'L1', text:'턱 아래 손가락 대고 롱톤'}, {now:at('2026-11-07') + 30, uid:'S1'});
  IM.addSolution(d, {issueId:'issue:I1', source:'self', text:'거울 보고 부르기'}, {now:at('2026-11-20'), uid:'S2'});
  let r = 0; const rand = () => (r += .137) % 1;
  IM.addTrial(d, {target:'sol:S1', result:'works', date:'2026-11-10'}, {now:at('2026-11-10'), rand});
  IM.addTrial(d, {target:'sol:S1', result:'partial', date:'2026-11-30', note:'숨을 반 박 일찍'}, {now:at('2026-11-30'), rand});
  for (const k of ['issues', 'discoveries', 'scoreAnnotations']) for (const row of d[k]) row.updatedAt ??= row.created || row.at || 1;
  return d;
}
async function boot(page, value = rich(), {time = NOW, hash = '#/home'} = {}) {
  page.__errors = [];
  page.on('pageerror', e => page.__errors.push(e.message));
  await page.clock.install({time:new Date(time)});
  await page.addInitScript(([key, value]) => { if (!sessionStorage.getItem('iss-seeded')) { localStorage.setItem(key, value); sessionStorage.setItem('iss-seeded', '1'); } }, [KEY, JSON.stringify(value)]);
  await page.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:stub}));
  await page.route('**/r2-config.js*', r => r.fulfill({contentType:'application/javascript', body:"window.VZIP_R2_ENDPOINT='';"}));
  await page.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await page.route('**/*.supabase.co/**', r => r.abort());
  await page.goto('/' + hash);
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => !!window.VZ?.db && typeof window.VZ?.change === 'function' && !!window.VZ.lessonIssues)).toBe(true);
}
module.exports = {KEY, TODAY, NOW, IM, at, lesson, base, rich, boot};
