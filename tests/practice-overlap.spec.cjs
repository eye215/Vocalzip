// 같은 연습 겹침 → 합치기 제안 (T1-17/T1-18/T1-19; E2E-15, E2E-16, E2E-17 of docs/planner/10-테스트-시나리오.md).
// Only a suggestion: nothing changes until the person taps; merging never deletes a row and 되돌리기 restores the totals.
// Fixture-only (tests/helpers/overlap-fixture.cjs): no live Supabase, media or account writes.
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test,{approvedHome:true});
const F = require('./helpers/overlap-fixture.cjs');
const KEY = 'vocal-zip_mvp_v1';
const NOW = '2026-11-04T12:00:00.000Z';
const TODAY = '2026-11-04';
const withPlan = d => ({...d, practicePlans:[{id:'day:' + TODAY, period:'day', date:TODAY, targetMinutes:30}]});
function installSDK() {
  const row = () => JSON.parse(sessionStorage.getItem('overlap-server-row') || 'null');
  const clone = x => x == null ? x : JSON.parse(JSON.stringify(x));
  const client = {
    auth:{
      getUser:async () => ({data:{user:{id:'home-qa-user',email:'home@example.invalid',user_metadata:{name:'김유리'}}},error:null}),
      getSession:async () => ({data:{session:{access_token:'fixture-token'}}}),
      onAuthStateChange:() => ({data:{subscription:{unsubscribe(){}}}})
    },
    storage:{from:() => ({createSignedUrl:async () => ({data:{signedUrl:'/fixture.wav'},error:null})})},
    async rpc(){return {data:null,error:null};},
    from(table) {
      const q = {method:'read',filters:{},single:false}, chain = {};
      chain.select = columns => {q.columns=columns;return chain;};
      chain.eq = chain.is = (key,value) => {q.filters[key]=value;return chain;};
      for (const method of ['order','range','limit','in']) chain[method] = () => chain;
      chain.maybeSingle = () => {q.single=true;return chain;};
      for (const method of ['upsert','insert','update','delete']) chain[method] = (body,options) => {Object.assign(q,{method,body,options});return chain;};
      chain.then = (resolve,reject) => Promise.resolve().then(() => {
        if (table !== 'vocal_data') return {data:q.single?null:[],error:null};
        const current = row();
        if (q.method === 'read') {
          const value = q.columns?.startsWith('ids:') ? (current ? {ids:current.payload?.deleted?.media || []}:null) : current;
          return {data:q.single?clone(value):(value?[clone(value)]:[]),error:null};
        }
        if (q.method === 'update' && (!current || q.filters.updated_at !== current.updated_at)) return {data:[],error:null};
        if ((q.method === 'upsert' || q.method === 'insert') && current && q.options?.ignoreDuplicates) return {data:[],error:null};
        sessionStorage.setItem('overlap-server-row',JSON.stringify({payload:q.body.payload,updated_at:q.body.updated_at}));
        return {data:[{user_id:'home-qa-user'}],error:null};
      }).then(resolve,reject);
      return chain;
    }
  };
  window.supabase = {createClient:() => client};
}
async function boot(page, value) {
  page.__errors = [];
  page.on('pageerror', e => page.__errors.push(e.message));
  await page.clock.install({time:new Date(NOW)});
  await page.addInitScript(({key,value}) => {
    if (!sessionStorage.getItem('overlap-seeded')) {
      localStorage.setItem(key,JSON.stringify(value));
      sessionStorage.setItem('overlap-server-row',JSON.stringify({payload:value,updated_at:'2026-11-04T11:00:00.000Z'}));
      sessionStorage.setItem('overlap-seeded','1');
    }
  }, {key:KEY,value});
  await page.route('**/supabase.min.js', route => route.fulfill({contentType:'application/javascript',body:'('+installSDK.toString()+')();'}));
  await page.route('**/r2-config.js*', route => route.fulfill({contentType:'application/javascript',body:"window.VZIP_R2_ENDPOINT='';"}));
  await page.route('**/tus.min.js', route => route.fulfill({contentType:'application/javascript',body:'window.tus={}'}));
  await page.route('**/*.supabase.co/**', route => route.abort());
  await page.goto('/#/home');
  await ready(page);
}
async function ready(page) {
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => !!window.VZ?.db && typeof window.VZ?.change === 'function' && !!window.VZ?.overlap)).toBe(true);
  await expect(page.locator('.vz-student-home')).toBeVisible();
}
const db = page => page.evaluate(() => JSON.parse(JSON.stringify(VZ.db)));
const card = page => page.locator('.vz-student-home [data-home-today]');
const band = page => card(page).locator('[data-today-overlap]');
const dialog = (page, name) => page.getByRole('dialog', {name, exact:true});
const todayMinutes = page => page.evaluate(() => VZ.todayPractice().minutes);
const to = (page, hash) => page.evaluate(h => {location.hash = h;}, hash);
const row = (d, id) => d.practices.find(p => p.id === id);
test.afterEach(async ({page}) => expect(page.__errors || []).toEqual([]));

test('E2E-15 G2: typed 20 + goal 20 = 40 → a small line on home; 합치기 keeps one row of 20 and leaves the other with manualMinutes 0; 되돌리기 → 40; no row is deleted', async ({page}) => {
  await boot(page, withPlan(F.g2(TODAY)));
  const before = await db(page);
  expect(await todayMinutes(page)).toBe(40);
  await expect(band(page)).toContainText('겹친 기록 1건 · 같은 연습인지 확인');
  // Showing it wrote nothing.
  expect((await db(page)).practices).toEqual(before.practices);
  await band(page).locator('[data-overlap-open]').click();
  const sheet = dialog(page, '같은 연습인가요?');
  await expect(sheet.locator('[data-overlap-preview]')).toHaveText('합치면 이 날 합계가 40분 → 20분이 돼요.');
  await expect(sheet.locator('[data-overlap-keep="goal:g-oom"]')).toHaveAttribute('aria-pressed', 'true');
  await sheet.locator('.sheet-foot [data-overlap-merge]').click();
  await expect(sheet).toHaveCount(0);
  const after = await db(page);
  expect(after.practices.length).toBe(before.practices.length);
  expect(row(after, 'goal:g-oom')).toEqual(expect.objectContaining({manualMinutes:20, minutes:20}));
  expect(row(after, 'p-oom-typed')).toEqual(expect.objectContaining({manualMinutes:0, minutes:20, mergedInto:'goal:g-oom',
    mergedFrom:expect.objectContaining({manualMinutes:20, minutes:20, practiceTimeSource:'manual'})}));
  expect(await todayMinutes(page)).toBe(20);
  await expect(band(page)).toHaveCount(0);
  // The 기록 day shows the merged row with 되돌리기 (its time back on 되돌리기 there or in the toast).
  await page.locator('[data-overlap-undo-toast]').click();
  await expect.poll(() => todayMinutes(page)).toBe(40);
  const undone = await db(page);
  expect(row(undone, 'p-oom-typed').mergedInto).toBeUndefined();
  expect(row(undone, 'p-oom-typed').mergedFrom).toBeUndefined();
  expect(row(undone, 'p-oom-typed').manualMinutes).toBe(20);
  expect(undone.practices.length).toBe(before.practices.length);
  // From 기록 › the day: keep the typed row this time, then undo from the day's line.
  await to(page, '#/calendar?date=' + TODAY);
  const day = page.locator('[data-overlap-day]');
  await day.locator('[data-overlap-open]').click();
  await sheet.locator('[data-overlap-keep="p-oom-typed"]').click();
  await expect(sheet.locator('[data-overlap-preview]')).toHaveText('합치면 이 날 합계가 40분 → 20분이 돼요.');
  await sheet.locator('.sheet-foot [data-overlap-merge]').click();
  await expect.poll(() => todayMinutes(page)).toBe(20);
  expect(row(await db(page), 'goal:g-oom')).toEqual(expect.objectContaining({manualMinutes:0, mergedInto:'p-oom-typed'}));
  await expect(day.locator('[data-overlap-merged]')).toContainText('합친 기록 1건');
  await expect(page.locator('[data-kind="practice"]').filter({hasText:'합친 기록'})).toHaveCount(1);
  await day.locator('[data-overlap-undo]').click();
  await dialog(page, '합치기 되돌리기').locator('[data-ok]').click();
  await expect.poll(() => todayMinutes(page)).toBe(40);
  await expect(day.locator('[data-overlap-merged]')).toHaveCount(0);
  expect((await db(page)).practices.length).toBe(before.practices.length);
});

test('E2E-15: 따로 한 연습이에요 is kept on this device and not asked again; ✕ on home hides the line for the day only', async ({page}) => {
  await boot(page, withPlan(F.g2(TODAY)));
  const before = await db(page);
  await band(page).locator('[data-overlap-close]').click();
  await expect(band(page)).toHaveCount(0);
  // The 기록 day still has it (the person went there).
  await to(page, '#/calendar?date=' + TODAY);
  await page.locator('[data-overlap-day] [data-overlap-open]').click();
  await dialog(page, '같은 연습인가요?').locator('.sheet-foot [data-overlap-separate]').click();
  await expect(page.locator('[data-overlap-day] [data-overlap-open]')).toHaveCount(0);
  await page.reload();
  await ready(page).catch(() => {});
  await to(page, '#/home');
  await expect(card(page)).toBeVisible();
  await expect(band(page)).toHaveCount(0);
  expect((await db(page)).practices).toEqual(before.practices);
  expect(await todayMinutes(page)).toBe(40);
  const stored = await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('vzip_overlap_ok_v1:')).map(k => JSON.parse(localStorage.getItem(k))));
  expect(stored).toEqual([expect.objectContaining({ok:['goal:g-oom|p-oom-typed'], snoozed:TODAY})]);
});

test('T1-19: a goal of a song typed today offers 이 기록에 연결 first; linking adds no row and no minutes; 새로 시간 적기 keeps the old path', async ({page}) => {
  const seed = withPlan(F.base([F.row('p-oom-typed', TODAY, 20)], {dailyGoals:[{id:'g-oom', date:TODAY, title:'On My Own 2절', songId:'song-oom', source:'personal', sourceId:'', completed:false, order:0}]}));
  await boot(page, seed);
  await page.evaluate(() => VZ.goalPerformanceSheet('g-oom', {complete:true}));
  const sheet = page.getByRole('dialog', {name:'연습 시간·녹음'});
  await expect(sheet.locator('[data-time-link]')).toContainText('오늘 이 곡 기록이 있어요');
  await expect(sheet.locator('[data-perform]')).toBeHidden();
  await expect(sheet.locator('.sheet-foot [data-save]')).toBeHidden();
  await sheet.getByRole('button', {name:'이 기록에 연결 · On My Own 20분'}).click();
  await expect(sheet).toHaveCount(0);
  const d = await db(page);
  expect(d.practices.map(p => p.id)).toEqual(['p-oom-typed']);
  expect(row(d, 'p-oom-typed')).toEqual(expect.objectContaining({goalId:'g-oom', manualMinutes:20}));
  expect(d.dailyGoals[0].completed).toBe(true);
  expect(await todayMinutes(page)).toBe(20);
  await expect(band(page)).toHaveCount(0);
  // The old path is still there: 새로 시간 적기 → chips → 저장 writes the goal's own row as before.
  // Another typed On My Own record and another goal for the song: 연결 is offered again, and 새로 시간 적기 is the old sheet.
  await page.evaluate(() => VZ.change(d => { const day = d.dailyGoals[0].date;
    d.practices.push({...d.practices[0], id:'p-oom-2', minutes:15, manualMinutes:15, goalId:undefined});
    d.dailyGoals.push({id:'g2', date:day, title:'On My Own 1절', songId:'song-oom', source:'personal', sourceId:'', completed:true, order:1}); }, {silent:true}));
  await page.evaluate(() => VZ.goalPerformanceSheet('g2', {asked:true}));
  await expect(sheet.locator('[data-time-link]')).toBeVisible();
  await sheet.locator('[data-link-new]').click();
  await expect(sheet.locator('[data-time-link]')).toBeHidden();
  await sheet.getByRole('button', {name:'10분', exact:true}).click();
  await sheet.locator('.sheet-foot [data-save]').click();
  await expect(sheet).toHaveCount(0);
  const last = await db(page);
  expect(row(last, 'goal:g2')).toEqual(expect.objectContaining({manualMinutes:10, practiceTimeSource:'goal', goalId:'g2'}));
  expect(row(last, 'p-oom-2').goalId).toBeUndefined();
});

test('T1-19: with no same-song record that day the goal sheet is exactly as before (no 연결, time question and 저장 shown, the goal row written as before)', async ({page}) => {
  // Time typed today for ANOTHER song, an automatic recording row of the goal's song: neither is offered.
  const seed = withPlan(F.base([F.row('p-other', TODAY, 15, {songId:'song-moment'}), F.autoRow(TODAY, 4, ['m-take'])],
    {dailyGoals:[{id:'g-oom', date:TODAY, title:'On My Own 2절', songId:'song-oom', source:'personal', sourceId:'', completed:false, order:0}]}));
  await boot(page, seed);
  await page.evaluate(() => VZ.goalPerformanceSheet('g-oom', {complete:true}));
  const sheet = page.getByRole('dialog', {name:'연습 시간·녹음'});
  await expect(sheet.locator('[data-perform]')).toBeVisible();
  await expect(sheet.locator('[data-time-link]')).toHaveCount(0);
  await expect(sheet.locator('.vz-time-question')).toHaveText('얼마나 연습했나요?');
  await expect(sheet.locator('.sheet-foot [data-save]')).toBeVisible();
  await expect(sheet.locator('.sheet-foot [data-skip]')).toHaveText('건너뛰기');
  await sheet.getByRole('button', {name:'20분', exact:true}).click();
  await sheet.locator('.sheet-foot [data-save]').click();
  await expect(sheet).toHaveCount(0);
  const d = await db(page);
  expect(d.dailyGoals[0].completed).toBe(true);
  expect(row(d, 'goal:g-oom')).toEqual(expect.objectContaining({minutes:20, manualMinutes:20, practiceTimeSource:'goal', practiceMode:'song', songId:'song-oom', goalId:'g-oom'}));
  expect(row(d, 'p-other').goalId).toBeUndefined();
});

test('E2E-16 G1: timer 30 + recording 5 = 35 → asked once right after 멈추기; 같은 연습 → 30 with the recording on the timer row; 되돌리기 → 35', async ({page}) => {
  await boot(page, withPlan(F.base([F.autoRow(TODAY, 5, ['m-oom-25a'])])));
  await page.clock.pauseAt(new Date('2026-11-04T12:10:00.000Z'));
  await card(page).locator('[data-timer-start]').click();
  await page.clock.fastForward(30 * 60 * 1000);
  await card(page).getByRole('button', {name:'멈추기', exact:true}).click();
  const sheet = dialog(page, '같은 시간이었나요?');
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText('타이머 30분 동안 On My Own 녹음(5분)도 했나요?');
  await expect(sheet.locator('[data-overlap-preview]')).toHaveText('합치면 이 날 합계가 35분 → 30분이 돼요.');
  const before = await db(page), timer = before.practices.find(p => p.freeTimer === true);
  expect(timer).toEqual(expect.objectContaining({minutes:30, manualMinutes:30, practiceMode:'training', mediaIds:[]}));
  expect(await todayMinutes(page)).toBe(35);
  await sheet.locator('.sheet-foot [data-overlap-merge]').click();
  await expect.poll(() => todayMinutes(page)).toBe(30);
  const after = await db(page);
  expect(after.practices.length).toBe(before.practices.length);
  expect(row(after, timer.id).mediaIds).toEqual(['m-oom-25a']);
  expect(row(after, 'rec-time:' + TODAY + ':song-oom')).toEqual(expect.objectContaining({manualMinutes:0, practiceTimeSource:'manual', mergedInto:timer.id,
    mergedFrom:expect.objectContaining({manualMinutes:5, minutes:5, practiceTimeSource:'recording', linkedMediaIds:['m-oom-25a']})}));
  await page.locator('[data-overlap-undo-toast]').click();
  await expect.poll(() => todayMinutes(page)).toBe(35);
  const undone = await db(page);
  expect(row(undone, timer.id).mediaIds).toEqual([]);
  expect(row(undone, 'rec-time:' + TODAY + ':song-oom')).toEqual(expect.objectContaining({manualMinutes:5, practiceTimeSource:'recording'}));
});

test('E2E-16: 따로 한 연습 keeps 35 and is not asked again; a second timer the same day is not asked by itself (once a day), only shown on the card', async ({page}) => {
  await boot(page, withPlan(F.base([F.autoRow(TODAY, 5, ['m-oom-25a'])])));
  await page.clock.pauseAt(new Date('2026-11-04T12:10:00.000Z'));
  await card(page).locator('[data-timer-start]').click();
  await page.clock.fastForward(30 * 60 * 1000);
  await card(page).getByRole('button', {name:'멈추기', exact:true}).click();
  await dialog(page, '같은 시간이었나요?').locator('.sheet-foot [data-overlap-separate]').click();
  await expect(dialog(page, '같은 시간이었나요?')).toHaveCount(0);
  expect(await todayMinutes(page)).toBe(35);
  await expect(band(page)).toHaveCount(0);
  const rows = (await db(page)).practices.length;
  await card(page).locator('[data-timer-start]').click();
  await page.clock.fastForward(10 * 60 * 1000);
  await card(page).getByRole('button', {name:'멈추기', exact:true}).click();
  await expect(card(page).locator('[data-today-note]')).toHaveText('연습 10분을 기록했어요.');
  await page.clock.runFor(1000);
  await expect(page.locator('.sheet-back')).toHaveCount(0);
  await expect(band(page)).toContainText('겹친 기록 1건');
  expect((await db(page)).practices.length).toBe(rows + 1);
  expect(await todayMinutes(page)).toBe(45);
});

test('E2E-17: typed 25 + two imported files (0) → 연결 links both files to the typed row; the total stays 25; nothing deleted', async ({page}) => {
  await boot(page, withPlan(F.imports(TODAY)));
  const before = await db(page);
  expect(await todayMinutes(page)).toBe(25);
  await band(page).locator('[data-overlap-open]').click();
  const sheet = dialog(page, '가져온 녹음을 연결할까요?');
  await expect(sheet).toContainText('가져온 녹음 2개를 이 날 On My Own 연습 기록(25분)에 연결할까요?');
  await expect(sheet.locator('[data-overlap-rows]')).toHaveCount(0);
  await sheet.locator('.sheet-foot [data-overlap-merge]').click();
  await expect(sheet).toHaveCount(0);
  const after = await db(page);
  expect(after.practices.length).toBe(before.practices.length);
  expect(row(after, 'p-oom-20').mediaIds).toEqual(['m-imp-a', 'm-imp-b']);
  for (const id of ['imp-a', 'imp-b']) expect(row(after, id)).toEqual(expect.objectContaining({manualMinutes:0, mergedInto:'p-oom-20', mergedFrom:expect.objectContaining({practiceTimeSource:'unconfirmed'})}));
  expect(await todayMinutes(page)).toBe(25);
  await expect(band(page)).toHaveCount(0);
});
