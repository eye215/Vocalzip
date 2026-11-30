// 곡 녹음 → 연습 시간 hotfix (2026-11-30): the engine never tombstones its own rows (a take missing from one list gets its
// time back later), and 지난 녹음 복구 puts the length of past takes whose automatic row was tombstoned before back — once,
// only on a whole list after the cloud merge, one notice, 되돌리기 that sticks. Invented data; the cloud is a stub.
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test);
const stub = "window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:'ui-test-user',email:'test@example.invalid'}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{access_token:'t'}}})},\n storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:'/x.wav'},error:null}),upload:async()=>({error:null}),remove:async()=>({error:null})})},\n from:()=>{const c={};for(const m of ['select','eq','is','order','range','upsert','update','delete','maybeSingle','in','limit'])c[m]=()=>c;c.then=r=>r({data:[],error:null});return c}})};";
const pad = n => String(n).padStart(2, '0'), ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
const D1 = day(-27), D2 = day(-26), D3 = day(-20), D4 = day(-10), KEY = 'vocal-zip_mvp_v1';
// D1, D2: automatic rows tombstoned by the old engine. D3: typed time for the song (wins). D4: a take whose row the
// normal engine keeps (never tombstoned).
const seed = () => ({categories:[], comparisonReports:[], assignments:[], lessons:[], dailyGoals:[], performances:[],
  songs:[{id:'s1', title:"If I Ain't Got You"}, {id:'s2', title:'On My Own'}],
  practices:[{id:'typed', date:D3, songId:'s1', minutes:15, manualMinutes:15, practiceTimeSource:'manual', practiceMode:'song', memo:''}],
  deleted:{practices:['rec-time:' + D1 + ':s1', 'rec-time:' + D2 + ':s2', 'rec-time:' + D3 + ':s1']}});
const files = [['a1', 's1', D1, 150], ['b1', 's1', D1, 100], ['c2', 's2', D2, 61], ['e3', 's1', D3, 300], ['g4', 's2', D4, 30]]
  .map(([id, songId, date, seconds], i) => ({id, name:'녹음 ' + id, songId, recordedDate:date, durationSeconds:seconds, source:'practice', created:Date.now() - (40 - i) * 864e5}));
async function boot(page, {cloudError = '', synced = true} = {}) {
  page.__errors = [];page.on('pageerror', e => page.__errors.push(e.message));
  await page.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:stub}));
  await page.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await page.route('**/*.supabase.co/**', r => r.abort());
  await page.addInitScript(s => { if (!sessionStorage.getItem('seed')) { localStorage.setItem('vocal-zip_mvp_v1', JSON.stringify(s)); sessionStorage.setItem('seed', '1'); } }, seed());
  await page.addInitScript(files => { window.__files = files; }, files);
  await page.goto('/#/home');await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await cloud(page, {cloudError, synced});
}
/** The list as the app reads it, and the cloud state the restore waits for. */
const cloud = (page, {cloudError = '', synced = true, list = null} = {}) => page.evaluate(({cloudError, synced, list}) => {
  const files = list ? window.__files.filter(f => list.includes(f.id)) : window.__files;
  VZ.media.cached = () => files;VZ.media.list = async () => files;VZ.media.cloudError = () => cloudError;
  window.vzipCloudSignedIn = () => true;window.vzipCloudUserId = () => 'ui-test-user';window.vzipCloudSynced = () => synced;
  return VZ.recordingTime.run();
}, {cloudError, synced, list});
const data = page => page.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY);
const row = (d, id) => d.practices.find(p => p.id === id);
const minutesOn = page => page.evaluate(() => { const gone = new Set(VZ.db.deleted?.practices || []), out = {};
  for (const e of VzipPracticeTime.entries(VZ.db.practices.filter(p => !gone.has(String(p.id))))) out[e.date + '|' + e.songId] = (out[e.date + '|' + e.songId] || 0) + e.minutes;
  return out; });
const notice = page => page.locator('[data-rectime-restore]');
test.afterEach(async ({page}) => expect(page.__errors || []).toEqual([]));

test('지난 녹음 복구: on the whole list after the cloud merge, once: one row per tombstoned day and song, typed time wins, each take once; one notice', async ({page}) => {
  await boot(page);
  await expect(notice(page)).toContainText('지난 녹음 3개를 연습 시간에 넣었어요');
  const d = await data(page);
  expect(row(d, 'rec-time-r:' + D1 + ':s1')).toEqual(expect.objectContaining({minutes:5, manualMinutes:5, practiceTimeSource:'recording', restored:true, mediaIds:['a1', 'b1']}));
  expect(row(d, 'rec-time-r:' + D2 + ':s2')).toEqual(expect.objectContaining({minutes:2, practiceTimeSource:'recording', restored:true}));
  expect(row(d, 'rec-time-r:' + D3 + ':s1')).toBeUndefined();
  expect(row(d, 'rec-time-r:' + D1 + ':s1').restoredRun).toBe(row(d, 'rec-time-r:' + D2 + ':s2').restoredRun);
  expect(await minutesOn(page)).toEqual({[D1 + '|s1']:5, [D2 + '|s2']:2, [D3 + '|s1']:15, [D4 + '|s2']:1});
  // The day in 기록: the take stands under its practice row, counted from the recording.
  await page.evaluate(d => { location.hash = '#/calendar?date=' + d; }, D1);
  await expect(page.locator('[data-section=practice] .rt-item[data-kind=practice]')).toContainText('녹음으로 셈');
  await expect(page.locator('[data-section=loose] [data-media="a1"]')).toHaveCount(0);
  // Dismissed; a second run (and a second start) restores nothing more.
  await notice(page).locator('[data-rectime-close]').click();
  await expect(notice(page)).toHaveCount(0);
  await cloud(page);
  await page.reload();await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await cloud(page);
  await page.waitForTimeout(600);
  await expect(notice(page)).toHaveCount(0);
  expect((await data(page)).practices.map(p => p.id).sort()).toEqual(d.practices.map(p => p.id).sort());
});

test('지난 녹음 복구 waits: not on a list with a cloud error, nor before the cloud merge; then it runs', async ({page}) => {
  await boot(page, {cloudError:'클라우드 목록을 불러오지 못했어요', synced:true});
  await cloud(page, {cloudError:'', synced:false});
  await page.waitForTimeout(600);
  await expect(notice(page)).toHaveCount(0);
  expect((await data(page)).practices.some(p => String(p.id).startsWith('rec-time-r:'))).toBe(false);
  await cloud(page, {cloudError:'', synced:true});
  await expect(notice(page)).toContainText('지난 녹음 3개');
});

test('되돌리기: the run\'s rows count 0 (kept, not tombstoned), are hidden in 기록, and are not restored again after a reload', async ({page}) => {
  await boot(page);
  await expect(notice(page)).toBeVisible();
  await notice(page).locator('[data-rectime-undo]').click();
  await expect(notice(page)).toHaveCount(0);
  const d = await data(page);
  for (const id of ['rec-time-r:' + D1 + ':s1', 'rec-time-r:' + D2 + ':s2'])
    expect(row(d, id)).toEqual(expect.objectContaining({minutes:0, manualMinutes:0, mediaIds:[], autoRemoved:true, restoreUndone:true, practiceTimeSource:'auto-removed'}));
  expect(d.deleted.practices.some(id => id.startsWith('rec-time-r:'))).toBe(false);
  expect(await minutesOn(page)).toEqual({[D3 + '|s1']:15, [D4 + '|s2']:1});
  await page.evaluate(d => { location.hash = '#/calendar?date=' + d; }, D1);
  await expect(page.locator('[data-section=practice] .rt-item[data-kind=practice]')).toHaveCount(0);
  await expect(page.locator('[data-section=loose] [data-media="a1"]')).toHaveCount(1);
  await page.reload();await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await cloud(page);
  await page.waitForTimeout(600);
  await expect(notice(page)).toHaveCount(0);
  expect(await minutesOn(page)).toEqual({[D3 + '|s1']:15, [D4 + '|s2']:1});
});

test('the reported bug: a take missing from one list keeps its row (0 minutes, hidden, no tombstone) and gets its time back with the next whole list', async ({page}) => {
  await boot(page);
  await expect(notice(page)).toBeVisible();
  await cloud(page, {list:['a1', 'b1', 'c2', 'e3']}); // g4 missing (another device, an edit moving it)
  let d = await data(page);
  expect(row(d, 'rec-time:' + D4 + ':s2')).toEqual(expect.objectContaining({minutes:0, manualMinutes:0, autoRemoved:true}));
  expect(d.deleted.practices).not.toContain('rec-time:' + D4 + ':s2');
  await page.evaluate(d => { location.hash = '#/calendar?date=' + d; }, D4);
  await expect(page.locator('[data-section=practice] .rt-item[data-kind=practice]')).toHaveCount(0);
  await cloud(page);
  d = await data(page);
  expect(row(d, 'rec-time:' + D4 + ':s2')).toEqual(expect.objectContaining({minutes:1, practiceTimeSource:'recording', mediaIds:['g4']}));
  expect(row(d, 'rec-time:' + D4 + ':s2').autoRemoved).toBeUndefined();
  await expect(page.locator('[data-section=practice] .rt-item[data-kind=practice]')).toContainText('녹음으로 셈');
});
