// T2-11 on the real screens: a tapped delete of a 일지 / 컨디션 is asked to leave the server's 복구용 백업 기록 too (after
// the normal sync, never before the local delete), the confirm says so only when the server function is there, and
// #/storage offers the one-time catch-up for older deletes. The server is a stand-in (no network); invented data only.
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test, {approvedHome:true});
const F = require('./helpers/planner-fixture.cjs');
const KEY = 'vocal-zip_mvp_v1', QUEUE = 'vzip_history_purge_v1', SHOTS_DIR = process.env.VZ_SHOTS_DIR || '';
test.use({timezoneId:'Asia/Seoul', locale:'ko-KR', ...(SHOTS_DIR ? {deviceScaleFactor:2} : {})});
// A signed-in Supabase stand-in. window.__purgeMode: 'ready' (the migration is applied) or 'missing' (not yet).
const stub = "window.__up=[];window.__rpc=[];window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:'ui-test-user',email:'test@example.invalid'}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{access_token:'t'}}})},\n" +
  " storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:'/x.wav'},error:null}),upload:async()=>({error:null}),remove:async()=>({error:null})})},\n" +
  " rpc:async(name,args)=>{window.__rpc.push({name,args});const missing={data:null,error:{code:'PGRST202',message:'Could not find the function public.'+name}};\n" +
  "  if(window.__purgeMode!=='ready')return missing;\n" +
  "  if(name==='vzip_history_purge_capabilities')return {data:{version:1,kinds:['journals','conditions','discoveries','issues']},error:null};\n" +
  "  if(name==='vzip_purge_history_entries')return {data:{ok:true,kind:args.p_kind,done:true,next:args.p_after,scanned:0,purged:1,accepted:[...args.p_ids].sort(),skipped:[]},error:null};\n" +
  "  return missing;},\n" +
  " from:()=>{const c={};for(const m of ['select','eq','is','order','range','upsert','update','delete','maybeSingle'])c[m]=(...a)=>{if(m==='upsert')window.__up.push(a[0]);return c};c.then=r=>r({data:[],error:null});return c}})};";

async function boot(page, hash, {mode = 'ready', change = () => {}} = {}) {
  const {db} = F.build();
  change(db);
  await page.clock.install({time:new Date('2026-11-29T20:00:00+09:00')});
  await page.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:stub}));
  await page.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await page.route('**/*.supabase.co/**', r => r.abort());
  await page.addInitScript(m => { window.__purgeMode = m; }, mode);
  await page.addInitScript(([k, s]) => { if (!sessionStorage.getItem('seed')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('seed', '1'); } }, [KEY, db]);
  await page.goto('/' + hash);
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await page.evaluate(() => { VZ.media.cached = () => []; VZ.media.list = async () => []; VZ.media.cloudError = () => ''; VZ.render(); });
  await expect.poll(() => page.evaluate(() => !!window.vzipCloudSignedIn?.())).toBe(true);
}
const rpcs = (page, name) => page.evaluate(n => window.__rpc.filter(c => c.name === n).map(c => c.args), name);
const queue = page => page.evaluate(k => JSON.parse(localStorage.getItem(k) || 'null'), QUEUE);
const record = page => page.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY);
const day = d => { d.journals = [{id:'journal:2026-11-24', date:'2026-11-24', memo:'지울 일지', satisfaction:3, created:1, updatedAt:1}];
  d.conditions = [{id:'condition:2026-11-24:day', date:'2026-11-24', phase:'day', throat:3, memo:'지울 컨디션 메모', created:1, updatedAt:1}]; };
/** Let the app find out whether the server function is there (it asks after load / the first sync). */
const settle = async page => { await page.clock.runFor(15000); await expect.poll(() => rpcs(page, 'vzip_history_purge_capabilities').then(c => c.length)).toBeGreaterThan(0); };

test('server function there: the confirm says the backup goes too, the local delete is immediate, then only those ids are sent', async ({page}, info) => {
  const SHOTS = info.project.name === 'chromium-mobile' ? SHOTS_DIR : '';
  await boot(page, '#/journal/2026-11-24', {change:day});
  await settle(page);
  const before = await record(page);
  await page.locator('[data-jr-delete]').click();
  await expect(page.locator('.sheet')).toContainText('서버 백업 기록에서도 지워요.');
  await expect(page.locator('.sheet')).not.toContainText('한동안 남아 있을 수 있어요');
  if (SHOTS) await page.screenshot({path:SHOTS + '/journal-delete-confirm.png'});
  await page.locator('.sheet [data-ok]').click();
  await expect(page).toHaveURL(/#\/plan\/day\/2026-11-24$/);
  // Deleted on the device at once; the server has not been asked yet (it waits for the sync).
  const after = await record(page);
  expect(after.journals).toEqual([]); expect(after.deleted.journals).toEqual(['journal:2026-11-24']);
  expect(after.practices).toEqual(before.practices); expect(after.songs).toEqual(before.songs); expect(after.lessons).toEqual(before.lessons);
  expect(await rpcs(page, 'vzip_purge_history_entries')).toEqual([]);
  expect((await queue(page)).items.map(i => [i.kind, i.id])).toEqual([['journals', 'journal:2026-11-24']]);
  await page.clock.runFor(10000);
  await expect.poll(() => rpcs(page, 'vzip_purge_history_entries')).toEqual([{p_kind:'journals', p_ids:['journal:2026-11-24'], p_after:0, p_limit:10}]);
  await expect.poll(() => queue(page).then(q => [q.items.length, q.done.journals])).toEqual([0, ['journal:2026-11-24']]);
  // The condition too; the app record is not touched by any of this.
  await page.evaluate(() => { location.hash = '#/condition/2026-11-24?slot=day'; });
  await page.locator('[data-cd-delete]').click();
  await expect(page.locator('.sheet')).toContainText('서버 백업 기록에서도 지워요.');
  await page.locator('.sheet [data-ok]').click();
  await expect(page).toHaveURL(/#\/plan\/day\/2026-11-24$/);
  await page.clock.runFor(10000);
  await expect.poll(() => rpcs(page, 'vzip_purge_history_entries').then(c => c.map(a => [a.p_kind, a.p_ids]))).toEqual([['journals', ['journal:2026-11-24']], ['conditions', ['condition:2026-11-24:day']]]);
  const final = await record(page);
  expect(final.deleted.journals).toEqual(['journal:2026-11-24']); expect(final.deleted.conditions).toEqual(['condition:2026-11-24:day']);
  expect(JSON.stringify(final)).not.toContain('vzip_history_purge');
});

test('server function not there yet: the old line stays, the delete still works, the id waits quietly, no catch-up card', async ({page}) => {
  await boot(page, '#/journal/2026-11-24', {mode:'missing', change:day});
  await settle(page);
  await page.locator('[data-jr-delete]').click();
  await expect(page.locator('.sheet')).toContainText('서버의 복구용 백업에는 한동안 남아 있을 수 있어요.');
  await expect(page.locator('.sheet')).not.toContainText('서버 백업 기록에서도 지워요');
  await page.locator('.sheet [data-ok]').click();
  await expect(page).toHaveURL(/#\/plan\/day\/2026-11-24$/);
  expect((await record(page)).journals).toEqual([]);
  await page.clock.runFor(30000);
  expect(await rpcs(page, 'vzip_purge_history_entries')).toEqual([]);
  const q = await queue(page);
  expect(q.items.map(i => i.id)).toEqual(['journal:2026-11-24']); expect(q.available).toBe(false);
  await expect(page.locator('.toast, [role=alert]').filter({hasText:'백업'})).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#/storage'; });
  await expect(page.locator('[data-storage-plain]')).toBeVisible();
  await page.clock.runFor(2000);
  await expect(page.locator('[data-history-purge-card]')).toHaveCount(0);
});

test('#/storage catch-up: shown only for older deletes, asks first, sends each kind once, then goes away', async ({page}, info) => {
  const SHOTS = info.project.name === 'chromium-mobile' ? SHOTS_DIR : '';
  await boot(page, '#/home', {change:d => {
    d.deleted = {...(d.deleted || {}), journals:['journal:2026-10-01'], conditions:['condition:2026-10-02:pre'], issues:['issue:old', 'sol:old'],
      discoveries:['take:issue:old:k1'], songs:[...(d.deleted?.songs || []), 'song-gone']};
  }});
  await settle(page);
  const before = await record(page);
  await page.evaluate(() => { location.hash = '#/storage'; });
  const card = page.locator('[data-history-purge-card]');
  await expect(card).toBeVisible();
  await expect(card).toContainText('일지·컨디션·발성 감각·디렉션 기록 4개');
  await expect(card.getByRole('button', {name:'지운 일지·컨디션을 백업 기록에서도 지우기'})).toBeVisible();
  expect(await record(page)).toEqual(before); // opening the screen writes nothing to the records
  if (SHOTS) { await card.scrollIntoViewIfNeeded(); await page.screenshot({path:SHOTS + '/storage-catch-up-card.png'}); }
  // Cancel: nothing is sent.
  await card.getByRole('button', {name:'지운 일지·컨디션을 백업 기록에서도 지우기'}).click();
  await expect(page.locator('.sheet')).toContainText('되돌릴 수 없어요');
  if (SHOTS) await page.screenshot({path:SHOTS + '/storage-catch-up-confirm.png'});
  await page.locator('.sheet [data-close]').first().click();
  expect(await rpcs(page, 'vzip_purge_history_entries')).toEqual([]);
  await card.getByRole('button', {name:'지운 일지·컨디션을 백업 기록에서도 지우기'}).click();
  await page.locator('.sheet [data-ok]').click();
  await expect(page.locator('[data-history-purge-status]')).toContainText('4개를 백업 기록에서 지웠어요.');
  if (SHOTS) await page.screenshot({path:SHOTS + '/storage-catch-up-done.png'});
  const sent = (await rpcs(page, 'vzip_purge_history_entries')).map(a => [a.p_kind, a.p_ids]);
  expect(sent).toEqual([['journals', ['journal:2026-10-01']], ['conditions', ['condition:2026-10-02:pre']], ['issues', ['issue:old', 'sol:old']]]);
  await expect(card.getByRole('button')).toHaveCount(0);
  expect(await record(page)).toEqual(before);
  // Back later: nothing left to offer.
  await page.evaluate(() => { location.hash = '#/home'; });
  await page.evaluate(() => { location.hash = '#/storage'; });
  await expect(page.locator('[data-storage-plain]')).toBeVisible();
  await page.clock.runFor(2000);
  await expect(page.locator('[data-history-purge-card]')).toHaveCount(0);
});
