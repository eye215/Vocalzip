// 한 해 돌아보기 (#/year-review/<YYYY>, app/year-review.js): the year's numbers from fake records, and my own lines kept
// in ONE year row of the journal list (never a day's journal). Fake data only.
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test);
const KEY = 'vocal-zip_mvp_v1';
const stub = "window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:'ui-test-user',email:'test@example.invalid'}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{access_token:'t'}}})},storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:'/x.wav'},error:null}),upload:async()=>({error:null}),remove:async()=>({error:null})})},from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:null,error:null}),order:async()=>({data:[],error:null})}),order:async()=>({data:[],error:null})}),upsert:async()=>({error:null}),insert:async()=>({error:null}),delete:()=>({eq:async()=>({error:null})})}),channel:()=>({on(){return this},subscribe(){return this}}),removeChannel(){},functions:{invoke:async()=>({data:null,error:null})}})};";
const OPEN = 'issue:11111111-1111-4111-8111-111111111111', DONE = 'issue:22222222-2222-4222-8222-222222222222';
const seed = () => ({categories:[], comparisonReports:[],
  songs:[{id:'a', title:'노래 A'}, {id:'b', title:'노래 B'}, {id:'c', title:'아주 긴 노래 제목이 들어가도 줄이 넘치지 않는지 보는 곡'}],
  practices:[{id:'p1', date:'2026-03-02', songId:'a', minutes:60}, {id:'p2', date:'2026-03-05', songId:'', minutes:30}, {id:'p3', date:'2026-07-10', songId:'b', minutes:90},
    {id:'p-old', date:'2025-12-31', songId:'a', minutes:500}],
  lessons:[{id:'l1', date:'2026-01-10', status:'done', startTime:'18:30', endTime:'19:30', recordings:[]}, {id:'l2', date:'2026-01-24', status:'done', recordings:[]}, {id:'l3', date:'2026-05-03', startTime:'10:00', endTime:'11:30', recordings:[]},
    {id:'l-next', date:'2026-12-30', status:'scheduled', recordings:[]}, {id:'l-old', date:'2025-11-01', status:'done', recordings:[]}],
  performances:[{id:'show1', ownerId:'ui-test-user', title:'지킬 앤 하이드', start:'2026-10-23', status:'done', sessions:[{id:'s1', date:'2026-10-23', appeared:true}, {id:'s2', date:'2026-10-24', appeared:false}], songLinks:[{songId:'a'}]},
    {id:'show2', ownerId:'ui-test-user', title:'위키드 오디션', role:'엘파바', start:'2026-06-01', status:'done', sessions:[]},
    {id:'show3', ownerId:'ui-test-user', title:'취소된 공연', start:'2026-08-01', status:'cancelled', sessions:[]},
    {id:'show-other', ownerId:'someone-else', title:'남의 공연', start:'2026-09-01', status:'done', sessions:[]}],
  issues:[{kind:'issue', id:OPEN, title:'고음에서 턱에 힘', created:1}, {kind:'issue', id:DONE, title:'다 고친 것', created:2},
    {kind:'status', id:'ist:' + DONE + ':5', issueId:DONE, at:5, status:'stable'}],
  journals:[{id:'journal:2026-12-01', date:'2026-12-01', memo:'하루 일지', created:1}]});
async function boot(page, hash, analysed = []) {
  page.__errors = [];
  page.on('pageerror', e => page.__errors.push(e.message));
  await page.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:stub}));
  await page.route('**/r2-config.js*', r => r.fulfill({contentType:'application/javascript', body:"window.VZIP_R2_ENDPOINT='';"}));
  await page.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await page.route('**/*.supabase.co/**', r => r.abort());
  await page.addInitScript(([k, s]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, s); sessionStorage.setItem('seeded', '1'); } }, [KEY, JSON.stringify(seed())]);
  await page.goto('/#/home');
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await page.evaluate(async () => {
    window.vzipCloudSignedIn = () => false;
    const blob = new Blob([new Uint8Array(64)], {type:'audio/wav'});
    for (const [id, songId, date, rating] of [['r1', 'a', '2026-04-01', 5], ['r2', 'b', '2026-02-01', 3], ['r-old', 'a', '2025-05-01', 5]]) {
      await window.vzipStorePracticeMedia({id, name:'녹음 ' + id, created:new Date(date + 'T20:00:00').getTime(), recordedDate:date, dateSource:'metadata', type:'audio/wav', source:'practice', songId, song:'', blob, durationSeconds:60});
      const m = (await VZ.media.list(true)).find(x => x.id === id); await VZ.media.update(m, {rating}, {quiet:true});
    }
    VZ.media.invalidate();
  });
  if (analysed.length) await page.evaluate(async takes => {
    const blob = new Blob([new Uint8Array(64)], {type:'audio/wav'});
    for (const [id, songId, date, a] of takes) {
      await window.vzipStorePracticeMedia({id, name:'녹음 ' + id, created:new Date(date + 'T20:00:00').getTime(), recordedDate:date, dateSource:'metadata', type:'audio/wav', source:'practice', songId, song:'', blob, durationSeconds:120});
      const m = (await VZ.media.list(true)).find(x => x.id === id); await VZ.media.update(m, {analysis:a}, {quiet:true});
    }
    VZ.media.invalidate();
  }, analysed);
  await page.evaluate(h => { location.hash = h; }, hash);
}
const fits = page => page.evaluate(() => ({width:innerWidth, scroll:document.documentElement.scrollWidth}));
test.afterEach(async ({page}) => expect(page.__errors || []).toEqual([]));

test('2026 돌아보기: the year in numbers from the records only, my picks and lines kept in one year row (320px)', async ({page}) => {
  await page.setViewportSize({width:320, height:740});
  await boot(page, '#/year-review/2026');
  const s = page.locator('[data-year-review]');
  await expect(s.locator('.yr-hero h2')).toHaveText('2026년 돌아보기');
  // 1 연습 시간: 2026 only (the 500 minutes of 2025 are not counted).
  await expect(s.locator('[data-yr="practice"] .yr-big')).toContainText('3시간');
  await expect(s.locator('[data-yr="practice"] .yr-big')).toContainText('연습한 날 3일 · 가장 많이 한 달 3월');
  // 2 무대: the session I appeared in + the start day of a show without sessions; not cancelled, not someone else's.
  await expect(s.locator('[data-yr="stages"] .yr-big strong')).toHaveText('2번');
  await expect(s.locator('[data-yr="stages"]')).toContainText('배역 엘파바');
  await expect(s.locator('[data-yr="stages"]')).toContainText('노래 A');
  await expect(s.locator('[data-yr="stages"]')).not.toContainText(/취소된 공연|남의 공연/);
  // 3 가장 좋았던 녹음: nothing analysed → says so; the takes I rated 4–5 in 2026 are still listed.
  await expect(s.locator('[data-yr="liked"] .yr-empty')).toContainText('고르지 못했어요');
  await expect(s.locator('[data-yr="liked"]')).toContainText('내가 별점 4개 이상 준 녹음 1개');
  await expect(s.locator('[data-yr="liked"] a')).toHaveAttribute('href', '#/take/r1');
  // 4 레슨: done lessons of 2026 (a lesson without status is done).
  await expect(s.locator('[data-yr="lessons"] .yr-big strong')).toHaveText('3번');
  await expect(s.locator('[data-yr="lessons"] .yr-big')).toContainText('마친 레슨 · 2시간 30분');
  // Month labels are short hours ("1.5"), the unit written once; 레슨 switches between 횟수 and 시간.
  await expect(s.locator('[data-yr="practice"] .yr-months li').nth(2).locator('.yr-v')).toHaveText('1.5');
  await expect(s.locator('[data-yr="practice"] .yr-unit')).toHaveText('단위: 시간');
  const L = s.locator('[data-yr="lessons"]');
  await expect(L.locator('[data-yr-lesson="count"] .yr-months li').first().locator('.yr-v')).toHaveText('2');
  await expect(L.locator('[data-yr-lesson="time"]')).toBeHidden();
  await L.locator('[data-yr-lesson-view="time"]').click();
  await expect(L.locator('[data-yr-lesson-view="time"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(L.locator('[data-yr-lesson="count"]')).toBeHidden();
  await expect(L.locator('[data-yr-lesson="time"] .yr-months li').nth(4).locator('.yr-v')).toHaveText('1.5');
  await expect(L.locator('[data-yr-lesson="time"]')).toContainText('시작·끝 시간이 적힌 레슨 2번만 시간에 셌어요.');
  if (process.env.VZ_SHOTS) await L.screenshot({path:process.env.VZ_SHOTS + '/yr-lessons-time.png'});
  await L.locator('[data-yr-lesson-view="count"]').click();
  await expect(L.locator('[data-yr-lesson="count"]')).toBeVisible();
  // 5 많이 는 것: no analysed takes → says so, never a guess.
  await expect(s.locator('[data-yr="growth"]')).toContainText('비교하지 못했어요');
  // 6 고민: only the problem that is not 안정화.
  await expect(s.locator('[data-yr-concern]')).toHaveCount(1);
  await expect(s.locator('[data-yr-concern]')).toContainText('고음에서 턱에 힘');
  expect(await fits(page)).toEqual({width:320, scroll:320});

  await s.locator('[data-yr-concern]').click();
  await s.locator('[data-yr-pick="confident"] [data-yr-song="a"]').click();
  await s.locator('[data-yr-pick="nextSongs"] [data-yr-song="c"]').click();
  await expect(s.locator('[data-yr-pick="confident"] [data-yr-left]')).toHaveText('1곡 골랐어요');
  await s.locator('[data-yr-text="nextText"]').fill('Defying Gravity');
  await s.locator('[data-yr-text="plan"]').fill('매일 립트릴 10분');
  await s.locator('[data-yr-text="note"]').fill('수고했어');
  // Leaving before saving asks first.
  await page.locator('[data-back]').click();
  await expect(page.locator('.sheet-back')).toContainText('저장하지 않은 내용이 있어요');
  await page.locator('.sheet-back button', {hasText:'취소'}).first().click();
  await s.locator('[data-yr-save]').click();
  await expect(page.locator('.toast').last()).toContainText('저장했어요');
  const stored = await page.evaluate(() => ({year:window.VzipJournal.yearReview(VZ.db, 2026), days:window.VzipJournal.all(VZ.db).map(x => x.id)}));
  expect(stored.year).toMatchObject({id:'year:2026', kind:'year-review', year:2026, concernIds:[OPEN], confident:['a'], nextSongs:['c'], nextText:'Defying Gravity', plan:'매일 립트릴 10분', note:'수고했어'});
  expect(stored.days).toEqual(['journal:2026-12-01']);
  // Nothing else was written: the counted records are as they were.
  expect(await page.evaluate(() => [VZ.db.practices.length, VZ.db.lessons.length, VZ.db.performances.length])).toEqual([4, 5, 4]);

  if (process.env.VZ_SHOTS) await page.screenshot({path:process.env.VZ_SHOTS + '/year-review-320.png', fullPage:true});
  await page.reload();
  await expect(s.locator('[data-yr-text="plan"]')).toHaveValue('매일 립트릴 10분');
  await expect(s.locator('[data-yr-concern]')).toHaveAttribute('aria-pressed', 'true');
  await expect(s.locator('[data-yr-pick="nextSongs"] [data-yr-song="c"]')).toHaveAttribute('aria-pressed', 'true');
  // Emptying a line removes it; the rest stays.
  await s.locator('[data-yr-text="note"]').fill('');
  await s.locator('[data-yr-save]').click();
  await expect.poll(() => page.evaluate(() => window.VzipJournal.yearReview(VZ.db, 2026))).not.toHaveProperty('note');
  expect(await page.evaluate(() => window.VzipJournal.yearReview(VZ.db, 2026).plan)).toBe('매일 립트릴 10분');
});

test('성장 › 리포트 has the 돌아보기 row; a year with no records says so in every counted section', async ({page}) => {
  await boot(page, '#/growth-report');
  const row = page.locator('[data-gr-year]');
  await expect(row).toContainText('돌아보기');
  await page.evaluate(() => { location.hash = '#/year-review/2024'; });
  const s = page.locator('[data-year-review]');
  await expect(s.locator('.yr-hero h2')).toHaveText('2024년 돌아보기');
  for (const k of ['practice', 'stages', 'liked', 'lessons', 'growth']) await expect(s.locator('[data-yr="' + k + '"] .yr-empty')).toBeVisible();
  await expect(s.locator('[data-yr="practice"] .yr-big, [data-yr="practice"] .yr-months')).toHaveCount(0);
});

// A v2 summary as the growth tests make it: same phrases, so two takes of a song are compared.
const note = c => ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][Math.round(c / 100) % 12] + (Math.floor(Math.round(c / 100) / 12) - 1);
const v2 = ({into, wob, longer = 0}) => ({v:2, at:Date.now(), seconds:120, metrics:{voicedSeconds:60,
  intonation:{meanAbsCents:into + 3, within20:70, notes:40}, stability:{wobbleCents:wob + 1, notes:15}, vibrato:{share:20, notes:10},
  range:{validHigh:{note:note(7900), cents:7900}, stableHigh:{note:note(7700), cents:7700}, instantaneous:{note:'C7', cents:9600, t:30}, main:{low:'C4', high:'D5', lowCents:6000, highCents:7400}},
  breath:{phrases:5, medianPhrase:3 + longer},
  phrases:{v:1, rows:[[10, 3 + longer, 64, into, wob], [15, 2.5 + longer, 67, into, wob], [20, 3.5 + longer, 69, into, wob], [26, 4 + longer, 72, into, wob], [32, 2 + longer, 71, into, wob]]},
  pitchBands:{v:1, rows:[[60, 4, .6, 1, 3, 6], [62, 4, .6, 1, 3, 6], [64, 5, .7, 1.2, 4, 7], [67, 4, .6, 1, 3, 6], [72, 3, .8, 1.2, 3, 12], [74, 2, .8, 1, 2, 12]]}},
  confidence:{pitchConfidence:.95, voiceOverMrDb:12}});

test("3 · 5: each song's 1순위 of the year by analysis (never song against song), and what grew across the songs", async ({page}) => {
  await page.setViewportSize({width:320, height:740});
  await boot(page, '#/year-review/2026', [['a1', 'a', '2026-02-10', v2({into:20, wob:12})], ['a2', 'a', '2026-06-10', v2({into:9, wob:8, longer:.5})], ['a3', 'a', '2026-09-10', v2({into:14, wob:10})],
    ['b1', 'b', '2026-03-01', v2({into:25, wob:14})], ['b2', 'b', '2026-10-01', v2({into:18, wob:15})], ['a-old', 'a', '2025-06-10', v2({into:2, wob:2})]]);
  const best = page.locator('[data-year-review] [data-yr-best] li');
  await expect(best).toHaveCount(2);
  // 노래 A has the most measured takes of 2026: first. Its best 2026 take is a2 (the 2025 take is not in the year).
  await expect(best.first().locator('a')).toHaveAttribute('href', '#/take/a2');
  await expect(best.first()).toContainText('노래 A');
  await expect(best.first()).toContainText('음정 오차');
  await expect(best.nth(1).locator('a')).toHaveAttribute('href', '#/take/b2');
  await expect(page.locator('[data-yr="liked"]')).toContainText('다른 곡끼리는 견주지 않아요');
  await expect(page.locator('[data-yr="liked"] [data-yr-liked] summary')).toHaveText('내가 별점 4개 이상 준 녹음 1개');
  // 5: 연초 (1–3월) against 연말 (10–12월): 노래 B (3/1 → 10/1) only; 노래 A has no 연말 take, so it is left out.
  await expect(page.locator('[data-yr="growth"] .yr-metrics li').first()).toBeVisible();
  await expect(page.locator('[data-yr="growth"] [data-yr-pairs] summary')).toHaveText('견준 곡 1개');
  await expect(page.locator('[data-yr="growth"] [data-yr-pairs] li')).toHaveCount(1);
  await expect(page.locator('[data-yr="growth"] [data-yr-pairs] li')).toContainText('노래 B');
  await expect(page.locator('[data-yr="growth"] [data-yr-pairs] li')).toContainText('3/1 → 10/1');
  await expect(page.locator('[data-yr="growth"] [data-yr-pairs] a')).toHaveAttribute('href', '#/growth-song/b');
  await expect(page.locator('[data-yr="growth"]')).toContainText('연초(1~3월) 녹음과 연말(10~12월) 녹음');
  await page.locator('[data-yr="growth"] [data-yr-pairs] summary').click();
  await expect(page.locator('[data-yr="growth"]')).toContainText('참고값');
  if (process.env.VZ_SHOTS) for (const k of ['liked', 'growth']) await page.locator('[data-yr="' + k + '"]').screenshot({path:process.env.VZ_SHOTS + '/year-review-' + k + '.png'});
  expect(await fits(page)).toEqual({width:320, scroll:320});
});
