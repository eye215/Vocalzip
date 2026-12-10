// Phase 1 (T1-11 · T1-12 · T1-13 · T1-14 · T1-16): the shared fake data (tests/helpers/planner-fixture.cjs) on the real
// screens. One week (Mon 11/23 – Sun 11/29) and one practice total / count everywhere: 기록 (week strip, day line, 📊),
// 주간 요약, 연습 시간 자세히 (#/practice-stats), and what 오늘 and 성장 compute in the page. Then the time zone setting
// (설정 › 시간대): it moves today, the week and the day of a timestamp-only take — and no stored date.
// The model half is tests/cross-screen-numbers.test.cjs. Invented data only; nothing leaves the page.
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test);
const F = require('./helpers/planner-fixture.cjs');
const KEY = 'vocal-zip_mvp_v1';
const W = F.EXPECTED_WEEK;
const stub = "window.__up=[];window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:'ui-test-user',email:'test@example.invalid'}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{access_token:'t'}}})},\n storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:'/x.wav'},error:null}),upload:async()=>({error:null}),remove:async()=>({error:null})})},\n from:()=>{const c={};for(const m of ['select','eq','is','order','range','upsert','update','delete','maybeSingle'])c[m]=(...a)=>{if(m==='upsert')window.__up.push(a[0]);return c};c.then=r=>r({data:[],error:null});return c}})};";
test.use({timezoneId:'Asia/Seoul', locale:'ko-KR'});

async function boot(page, hash, time, change = () => {}) {
  const {db, media} = F.build();
  change(db);
  await page.clock.install({time:new Date(time)});
  await page.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:stub}));
  await page.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await page.route('**/*.supabase.co/**', r => r.abort());
  await page.addInitScript(([k, s]) => { if (!sessionStorage.getItem('seed')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('seed', '1'); } }, [KEY, db]);
  // The fixture's recordings stand in for the media list (IndexedDB / cloud are not used).
  // The app's list leaves deleted recordings out (the fixture keeps one for the model tests).
  await page.addInitScript(files => { window.__files = files; }, media.filter(m => !db.deleted.media.includes(m.id)));
  await page.goto('/' + hash);
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await page.evaluate(() => { const files = window.__files; VZ.media.cached = () => files; VZ.media.list = async () => files; VZ.media.cloudError = () => ''; VZ.render(); });
}
const stored = page => page.evaluate(k => localStorage.getItem(k), KEY);

test('the same week, week total and practice count on 기록, 주간 요약, 연습 시간 자세히, 오늘 and 성장', async ({page}) => {
  await boot(page, '#/calendar', '2026-11-29T20:00:00+09:00');   // Sunday evening: the last day of the week
  const before = await stored(page);
  // 기록: the strip runs Monday–Sunday and holds the same seven days as the other screens.
  const days = await page.locator('.rt-dayb').evaluateAll(b => b.map(x => x.dataset.d));
  expect(days).toEqual(['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29']);
  await expect(page.locator('.rt-dows span')).toHaveText(['월', '화', '수', '목', '금', '토', '일']);
  // 11/26: the same id saved twice adds once (15 + the 30-second 보이스 체크) and is listed once; the deleted row of 11/27 is gone.
  await page.locator('[data-d="2026-11-26"]').click();
  await expect(page.locator('[data-day-summary]')).toHaveText('보이스 체크 완료 · 연습 15분 · 녹음 2');
  await expect(page.locator('.rt-main[data-practice="p-oom-1126"]')).toHaveCount(1);
  await page.locator('[data-d="2026-11-27"]').click();
  await expect(page.locator('.rt-main[data-practice="p-gone-1127"]')).toHaveCount(0);
  const dayMinutes = await page.evaluate(ds => ds.map(d => window.VzipPracticeTime.live(VZ.db).filter(p => p.date === d).reduce((n, p) => n + VZ.practiceMinutes(p), 0)), days);
  expect(dayMinutes.reduce((a, b) => a + b, 0)).toBe(W.minutes);
  // 오늘 (the home week model with the app's entries) and 성장 (the period and 한 것) computed in the page.
  const inPage = await page.evaluate(async () => {
    const today = VZ.today(), media = await VZ.media.list();
    const home = window.VzipStudentHomeModel.build(VZ.db, {today, timeEntries:VZ.timeEntries(media)}).week;
    const p = window.VzipGrowthMonth.period('week', today), done = window.VzipGrowthMonth.done(VZ.db, media, {...p, today});
    return {today, home:[home.start, home.end, home.actualMinutes], growth:[p.from, p.to, done.minutes, done.count]};
  });
  expect(inPage).toEqual({today:W.today, home:[W.from, W.to, W.minutes], growth:[W.from, W.to, W.minutes, W.count]});
  // 주간 요약 (성장 › 리포트 › 주)
  await page.evaluate(() => { location.hash = '#/growth-report/week/2026-11-23'; });
  await expect(page.locator('[data-ws-minutes]')).toHaveText('1시간 49분');
  await expect(page.locator('[data-ws-count]')).toHaveText(W.count + '회');
  await expect(page.locator('[data-ws-days]')).toHaveText(W.days + '/7일');
  // 연습 시간 자세히, 이번 주
  await page.evaluate(() => { location.hash = '#/practice-stats'; });
  await page.locator('[data-pd="week"]').click();
  await expect(page.locator('.stat-hero b')).toHaveText('1시간 49분');
  await expect(page.locator('[data-ps-count]')).toHaveText('연습 ' + W.count + '회');
  await expect(page.locator('[data-gm-mix-total]')).toHaveText('합계 1시간 49분'); // 연습 구성 = practice minutes only
  // 기록 › 📊 (the month): the home's definition for November up to today, song time and recordings on their own line.
  await page.evaluate(() => { location.hash = '#/calendar'; });
  await page.locator('#top [data-cal-chart]').click();
  const month = await page.evaluate(() => window.VzipPracticeTime.period(VZ.db, {from:'2026-11-01', to:'2026-11-30', today:VZ.today()}));
  await expect(page.locator('[data-month-count]')).toHaveText(month.count + '회');
  await expect(page.locator('[data-month-sub]')).toContainText('곡 연습');
  await expect(page.locator('[data-month-recordings]')).toHaveText(/^녹음 \d+개$/);
  expect(await stored(page)).toBe(before); // looking writes nothing
});

test('설정 › 시간대: Los Angeles moves today, the week and a timestamp-only take; stored dates stay; back to the device zone', async ({page}) => {
  // Monday 11/30 00:30 in Korea = Sunday 11/29 07:30 in Los Angeles.
  // Without the fixture's duplicate-id row: any save (here the setting) stamps a duplicate's older copy as changed
  // (core.js stampedText compares each copy with the LAST one of that id) — an existing behaviour, reported, not this test's subject.
  await boot(page, '#/settings', '2026-11-29T15:30:00Z', db => { db.practices.splice(db.practices.findIndex(p => p.id === 'p-oom-1126'), 1); });
  const row = page.locator('[data-time-zone]');
  await expect(row).toContainText('기기 시간대 (Asia/Seoul)');
  const view = () => page.evaluate(async () => {
    const files = await VZ.media.list(), m = files.find(x => x.id === 'm-midnight');
    return {today:VZ.today(), week:window.VzipGrowthMonth.period('week', VZ.today()).from, recordWeek:window.VzipRecordWeek.weekStart(VZ.today()),
      midnight:VZ.media.dateOf(m), stored:VZ.media.dateOf(files.find(x => x.id === 'm-oom-1130'))};
  });
  const korea = await view();
  expect(korea).toEqual({today:'2026-11-30', week:'2026-11-30', recordWeek:'2026-11-30', midnight:'2026-11-30', stored:'2026-11-30'});
  const before = JSON.parse(await stored(page));
  // Pick Los Angeles.
  await row.click();
  await page.locator('[data-time-zone-select]').selectOption('America/Los_Angeles');
  await page.getByRole('button', {name:'저장', exact:true}).click();
  await expect(row).toContainText('America/Los_Angeles');
  const after = JSON.parse(await stored(page));
  expect(after.settings.timeZone).toBe('America/Los_Angeles');
  // (a) every stored record is byte-identical: only settings.timeZone was written.
  // (The five planner lists registered by T1-08 are read as [] and saved empty with any save: present, empty, nothing else.)
  const PLANNER = ['journals', 'conditions', 'discoveries', 'skillRatings', 'issues'];
  for (const k of PLANNER) expect(after[k] ?? []).toEqual([]);
  const strip = d => Object.fromEntries(Object.entries(d).filter(([k]) => !PLANNER.includes(k)));
  const {settings: s1, ...rest1} = strip(before), {settings: s2, ...rest2} = strip(after);
  expect(JSON.stringify(rest2)).toBe(JSON.stringify(rest1));
  expect({...s2, timeZone:undefined}).toEqual({...s1, timeZone:undefined});
  // (b) today and the week follow the zone; (c) the timestamp-only take shows under the zone's day; the stored date does not move.
  expect(await view()).toEqual({today:'2026-11-29', week:'2026-11-23', recordWeek:'2026-11-23', midnight:'2026-11-29', stored:'2026-11-30'});
  const snapshot = await stored(page);
  await page.evaluate(() => { location.hash = '#/calendar?date=2026-11-29'; });
  await expect(page.locator('[data-d="2026-11-29"]')).toHaveAttribute('aria-current', 'date');
  await expect(page.locator('.rt-day [data-media="m-midnight"]')).toHaveCount(1);
  expect(await stored(page)).toBe(snapshot); // showing it wrote nothing
  // Back to the device zone: the original display returns.
  await page.evaluate(() => { location.hash = '#/settings'; });
  await page.locator('[data-time-zone]').click();
  await page.locator('[data-time-zone-select]').selectOption('');
  await page.getByRole('button', {name:'저장', exact:true}).click();
  await expect(page.locator('[data-time-zone]')).toContainText('기기 시간대 (Asia/Seoul)');
  expect(await view()).toEqual(korea);
  const back = JSON.parse(await stored(page));
  expect('timeZone' in back.settings).toBe(false);
  const {settings: s3, ...rest3} = strip(back);
  expect(JSON.stringify(rest3)).toBe(JSON.stringify(rest1));
});

test('T1-22: a deleted homework, lesson or song reads 삭제된 디렉션 · 삭제된 레슨 · 곡 미지정 — the references stay', async ({page}) => {
  await boot(page, '#/calendar?date=2026-11-28', '2026-11-29T20:00:00+09:00', db => {
    // Gone as the app removes them (row out, id in the deleted list); the references to them are left as they are.
    for (const [key, id] of [['assignments', 'asg-long'], ['lessons', 'les-1121'], ['songs', F.SPRING]]) {
      db[key] = db[key].filter(x => x.id !== id); db.deleted[key] = [id];
    }
  });
  expect(await page.evaluate(() => VZ.MISSING)).toEqual({homework:'삭제된 디렉션', lesson:'삭제된 레슨', song:'곡 미지정'});
  // 기록 day: the record of the deleted song
  await expect(page.locator('[data-section=practice] .rt-main[data-practice="p-spring-1128"] .rt-title')).toHaveText('곡 미지정');
  // its detail: a homework session of the deleted homework keeps its line
  await page.locator('[data-d="2026-11-23"]').click();
  await page.locator('.rt-main[data-practice="p-long-1123"]').click();
  await expect(page.locator('[role=dialog]').last()).toContainText('삭제된 디렉션 5회');
  await page.keyboard.press('Escape');
  // 숙제: a homework of the deleted lesson
  await page.evaluate(() => { location.hash = '#/homework'; });
  // #/homework is the 디렉션 list on 이번 주 since 2026-12-06 (숙제 · 지적 · 문제 merged on screen): this row is 하는 중.
  await page.locator('[data-lt-seg="all"]').click();
  await expect(page.locator('[data-task="asg-oom-v1"]')).toContainText('삭제된 레슨');
  // nothing was rewritten: the references are still there
  const db = await page.evaluate(() => VZ.db);
  expect(db.practices.find(p => p.id === 'p-long-1123').completed).toEqual(['asg-long']);
  expect(db.practices.find(p => p.id === 'p-spring-1128').songId).toBe(F.SPRING);
  expect(db.assignments.find(t => t.id === 'asg-oom-v1').lessonIds).toEqual(['les-1121']);
});
