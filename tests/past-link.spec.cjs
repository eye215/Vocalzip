// 지난 녹음 묶기 (#/past-link, app/past-link.js): the review list, ticks, the one confirmation, the links it makes in one
// change, practice time unchanged on 연습 시간 and 기록, 되돌리기, and the ways in (녹음 정리, a past day in 기록). Invented data.
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test);
const stub = "window.__up=[];window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:'ui-test-user',email:'test@example.invalid'}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{access_token:'t'}}})},\n storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:'/x.wav'},error:null}),upload:async()=>({error:null}),remove:async()=>({error:null})})},\n from:()=>{const c={};for(const m of ['select','eq','is','order','range','upsert','update','delete','maybeSingle'])c[m]=(...a)=>{if(m==='upsert')window.__up.push(a[0]);return c};c.then=r=>r({data:[],error:null});return c}})};";
const pad = n => String(n).padStart(2, '0'), ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
const T = day(0), D1 = day(-3), D2 = day(-40), D3 = day(-5), KEY = 'vocal-zip_mvp_v1';
const seed = {categories:[], comparisonReports:[], assignments:[],
  songs:[{id:'s1', title:'This Is the Moment'}, {id:'s2', title:'On My Own'}, {id:'s3', title:'Defying Gravity'}],
  lessons:[{id:'l1', date:D1, startTime:'10:00', songIds:['s1'], status:'done', recordings:[{id:'f1'}]}],
  dailyGoals:[{id:'g1', date:D1, songId:'s1', title:'고음 연습', source:'personal', completed:false},
    {id:'g3', date:D2, songId:'s1', title:'2절 가사', source:'personal', completed:true},
    {id:'g4', date:D1, songId:'s3', title:'도입부', source:'personal', completed:false}],
  practices:[{id:'p2', date:D1, songId:'s2', minutes:20, manualMinutes:20, practiceMode:'song', mediaIds:['h1'], memo:'곡 연습'},
    {id:'m0', date:D3, songId:'s2', minutes:0, manualMinutes:0, practiceMode:'song', memo:'메모만'}]};
const files = [
  ['a1', 's1', D1, 90], ['a2', 's1', D1, 40], ['a3', 's3', D1, 0], ['b1', 's2', D1, 60], ['c1', 's1', D2, 120], ['d1', 's3', D3, 75], ['e1', '', D1, 30],
  ['f1', 's1', D1, 1800, {source:'lesson', occasion:'lesson'}], ['h1', 's2', D1, 50], ['t0', 's1', T, 45], ['k1', 's2', D3, 300]]
  .map(([id, songId, date, seconds, extra], i) => ({id, name:'녹음 ' + id, songId, recordedDate:date, durationSeconds:seconds, source:'practice', created:Date.now() - (60 - i) * 864e5, ...(extra || {})}));
async function boot(page, hash = '#/past-link') {
  page.__errors = [];page.on('pageerror', e => page.__errors.push(e.message));
  await page.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:stub}));
  await page.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await page.route('**/*.supabase.co/**', r => r.abort());
  await page.addInitScript(s => { if (!sessionStorage.getItem('seed')) { localStorage.setItem('vocal-zip_mvp_v1', JSON.stringify(s)); sessionStorage.setItem('seed', '1'); } }, seed);
  await page.addInitScript(files => { window.__files = files; }, files);
  await page.goto('/#/home');await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await page.evaluate(async () => {
    const files = window.__files;VZ.media.cached = () => files;VZ.media.list = async () => files;VZ.media.cloudError = () => '';
    await VZ.recordingTime.run(); // the automatic recording time caught up, as it is in the app before anything here
  });
  await page.evaluate(h => { location.hash = h; }, hash);
}
const data = page => page.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY);
// Practice minutes per day and song as the app counts them (VzipPracticeTime), after the automatic time caught up.
const totals = page => page.evaluate(async () => { await VZ.recordingTime.run();
  const out = {};for (const e of VzipPracticeTime.entries(VZ.db.practices)) { const k = e.date + '|' + (e.training ? 'training' : e.songId); out[k] = (out[k] || 0) + e.minutes; }
  return Object.fromEntries(Object.entries(out).sort()); });
const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const dialog = page => page.locator('[role=dialog]').last();

async function screensOfTime(page) {
  // 연습 시간 (전체) and 기록 (the month's summary and the past day) as they read.
  await page.evaluate(() => { location.hash = '#/practice-stats'; });
  await page.locator('[data-pd="all"]').click();
  const stats = page.locator('[data-g]');await expect(stats).toContainText('분');
  const statsText = await stats.innerText();
  await page.evaluate(d => { location.hash = '#/calendar?date=' + d; }, D1);
  await expect(page.locator('[data-d="' + D1 + '"]')).toHaveAttribute('aria-pressed', 'true');
  const ring = await page.locator('[data-d="' + D1 + '"]').getAttribute('aria-label');
  const daySum = await page.locator('[data-day-summary]').innerText();
  const practice = await page.locator('[data-section=practice] .rt-sec-total').innerText();
  await page.locator('#top [data-cal-chart]').click();
  const month = await page.locator('[data-month-minutes]').innerText();
  await page.locator('#top [data-cal-chart]').click();
  return {statsText, ring, daySum, practice, month};
}

test('지난 녹음 묶기: groups by month → day → song with their record, ticked; untick, confirm, one change, time unchanged, 되돌리기', async ({page}) => {
  await boot(page, '#/home');
  const before = await data(page), timeBefore = await totals(page), shownBefore = await screensOfTime(page);
  await expect(page.locator('[data-section=loose] [data-media="a3"]')).toHaveCount(1);
  await page.evaluate(() => { location.hash = '#/past-link'; });
  await expect(page.locator('#top h1')).toHaveText('지난 녹음 묶기');
  await expect(page.locator('[data-plink-summary]')).toHaveText('묶을 녹음 5개 · 2일');
  await expect(page.locator('[data-plink-none]')).toContainText('묶을 기록이 없어요 1개');
  await expect(page.locator('[data-plink-time]')).toContainText('연습 시간이 바뀌어서 그대로 둔 녹음 1개');
  await expect(page.locator('[data-plink-songless]')).toContainText('곡이 정해지지 않은 녹음 1개');
  await expect(page.locator('[data-plink-songless]')).toHaveAttribute('href', '#/song-suggest');
  // Newest day first; each group says the song and where it goes, ticked.
  const days = page.locator('[data-plink-day]');
  await expect(days).toHaveCount(2);
  await expect(days.first()).toHaveAttribute('data-plink-day', D1);
  const g = page.locator('[data-plink-group]');
  await expect(g.locator('.plk-song')).toHaveText(['This Is the Moment', 'Defying Gravity', 'On My Own', 'This Is the Moment']);
  const short = d => { const [, m, dd] = d.split('-').map(Number);return m + '월 ' + dd + '일'; };
  await expect(g.locator('[data-plink-target]')).toHaveText([short(D1) + " '고음 연습' 목표에 · 2개", short(D1) + " '도입부' 목표에 · 1개", short(D1) + ' 연습 기록에 · 1개', short(D2) + " '2절 가사' 목표에 · 1개"]);
  await expect(g.nth(0).locator('[data-media]')).toHaveCount(2);
  for (const id of ['d1', 'e1', 'f1', 'h1', 't0', 'k1']) await expect(page.locator('[data-plink] [data-media="' + id + '"]')).toHaveCount(0);
  expect(await page.locator('[data-plink-key]:checked').count()).toBe(4);
  const btn = page.locator('[data-plink-apply]');
  await expect(btn).toHaveText('묶기 (5개)');
  // Untick the older day: 4 left.
  await g.nth(3).locator('[data-plink-key]').uncheck();
  await expect(btn).toHaveText('묶기 (4개)');
  for (const w of [320, 390, 430]) { await page.setViewportSize({width:w, height:844});expect(await noOverflow(page), 'width ' + w).toBe(true); }
  await page.setViewportSize({width:390, height:844});
  // Cancel: nothing written.
  await btn.click();
  await expect(dialog(page)).toContainText('녹음은 그대로고 연결만 생겨요. 연습 시간은 바뀌지 않아요.');
  await expect(dialog(page)).toContainText('고른 녹음 4개를');
  await dialog(page).getByRole('button', {name:'취소'}).click();
  expect(await data(page)).toEqual(before);
  // 묶기: one change, the existing links only.
  await btn.click();
  await dialog(page).getByRole('button', {name:'4개 묶기'}).click();
  await expect(page.locator('[data-plink-result]')).toContainText('녹음 4개를 묶었어요. 연습 시간은 그대로예요.');
  const after = await data(page);
  expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort());
  expect(after.practices.map(p => p.id).sort()).toEqual(before.practices.map(p => p.id).sort());
  expect(after.dailyGoals.map(x => x.id)).toEqual(before.dailyGoals.map(x => x.id));
  const g1 = after.dailyGoals.find(x => x.id === 'g1');
  expect([g1.completed, g1.performance.minutes, g1.performance.mediaIds]).toEqual([false, null, ['a1', 'a2']]);
  expect(after.dailyGoals.find(x => x.id === 'g3')).toEqual(before.dailyGoals.find(x => x.id === 'g3'));
  const p2 = after.practices.find(p => p.id === 'p2');
  expect([p2.mediaIds, p2.minutes, p2.manualMinutes]).toEqual([['h1', 'b1'], 20, 20]);
  expect(after.practices.find(p => p.id === 'm0')).toEqual(before.practices.find(p => p.id === 'm0'));
  expect(after.lessons).toEqual(before.lessons);
  expect(await totals(page)).toEqual(timeBefore);
  // What is left: the unticked group.
  await expect(page.locator('[data-plink-summary]')).toHaveText('묶을 녹음 1개 · 1일');
  expect(after.dailyGoals.find(x => x.id === 'g4').performance.mediaIds).toEqual(['a3']);
  // 연습 시간 and 기록 read the same. In 기록 the take with no record of its song that day (a3, no length: not in the 곡
  // 녹음 time) now stands under its goal instead of 따로 남긴 녹음; a1 and a2 stay under the day's 곡 녹음 time row.
  const shownAfter = await screensOfTime(page);
  expect(shownAfter).toEqual(shownBefore);
  await expect(page.locator('[data-section=practice] .rt-item[data-kind=goal] [data-media]')).toHaveCount(1);
  await expect(page.locator('[data-section=practice] .rt-item[data-kind=goal] [data-media="a3"]')).toHaveCount(1);
  await expect(page.locator('[data-section=loose] [data-media="a3"]')).toHaveCount(0);
  // 되돌리기 (this session): exactly those links go.
  await page.evaluate(() => { location.hash = '#/past-link'; });
  await page.locator('[data-plink-undo]').click();
  await expect(page.locator('[data-plink-result]')).toContainText('묶은 녹음 4개를 다시 풀었어요.');
  const undone = await data(page);
  expect('performance' in undone.dailyGoals.find(x => x.id === 'g1')).toBe(false);
  expect('performance' in undone.dailyGoals.find(x => x.id === 'g4')).toBe(false);
  expect(undone.practices.find(p => p.id === 'p2').mediaIds).toEqual(['h1']);
  expect(await totals(page)).toEqual(timeBefore);
  await expect(page.locator('[data-plink-summary]')).toHaveText('묶을 녹음 5개 · 2일');
  await expect(page.locator('[data-plink-undo]')).toHaveCount(0);
  expect(page.__errors).toEqual([]);
});

test('ways in: 녹음 정리 shows 지난 녹음 묶기 · n개; a past day in 기록 links to its day', async ({page}) => {
  await boot(page, '#/library-tidy');
  const row = page.locator('[data-tidy-pastlink]');
  await expect(row).toContainText('지난 녹음 묶기 · 5개');
  await row.click();await expect(page).toHaveURL(/#\/past-link$/);
  await expect(page.locator('[data-plink-summary]')).toHaveText('묶을 녹음 5개 · 2일');
  await page.evaluate(d => { location.hash = '#/calendar?date=' + d; }, D1);
  const link = page.locator('[data-rt-pastlink]');
  await expect(link).toHaveText('이 날 녹음 4개를 기록에 묶을 수 있어요');
  expect(await noOverflow(page)).toBe(true);
  await link.click();
  await expect(page).toHaveURL(new RegExp('#/past-link\\?day=' + D1 + '$'));
  await expect(page.locator('[data-plink-day="' + D1 + '"]')).toHaveClass(/is-focus/);
  // Today and a day with nothing to link: no way in there.
  await page.evaluate(d => { location.hash = '#/calendar?date=' + d; }, T);
  await expect(page.locator('.rt-day-head h2')).toBeVisible();
  await expect(page.locator('[data-rt-pastlink]')).toHaveCount(0);
  expect(page.__errors).toEqual([]);
});

test('nothing to link: a plain empty state, no button; 녹음 정리 has no row', async ({page}) => {
  await boot(page, '#/home');
  await page.evaluate(() => { const f = window.__files.filter(m => !['a1', 'a2', 'a3', 'b1', 'c1'].includes(m.id));VZ.media.cached = () => f;VZ.media.list = async () => f; });
  await page.evaluate(() => { location.hash = '#/past-link'; });
  await expect(page.locator('[data-plink] .empty')).toContainText('지금 묶을 지난 녹음이 없어요.');
  await expect(page.locator('[data-plink-apply]')).toHaveCount(0);
  await expect(page.locator('[data-plink-none]')).toContainText('1개');
  for (const w of [320, 430]) { await page.setViewportSize({width:w, height:844});expect(await noOverflow(page)).toBe(true); }
  await page.evaluate(() => { location.hash = '#/library-tidy'; });
  await expect(page.locator('.tidy-intro')).toBeVisible();
  await expect(page.locator('[data-tidy-pastlink]')).toHaveCount(0);
});
