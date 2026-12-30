// 지워진 곡 되살리기 on screen (#/deleted-songs). The server is a stand-in; invented data only.
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test);
test.use({timezoneId:'Asia/Seoul', locale:'ko-KR'});
const KEY = 'vocal-zip_mvp_v1';
// A signed-in stand-in for Supabase: vocal_data (one row, compare-and-set) and vocal_history (read only).
const stub = `(()=>{
const H=[{id:3,at:'2026-12-29T00:00:00Z',songs:[]},{id:2,at:'2026-12-28T02:00:00Z',lyrics:'최신 가사'},{id:1,at:'2026-12-01T00:00:00Z',lyrics:'옛 가사'}];
window.__row={payload:JSON.parse(JSON.stringify(window.__seed)),updated_at:'2026-12-29T00:00:00.000Z'};
const user={id:'ui-test-user',email:'t@example.invalid'};
const table=name=>{const f={};let patch=null,cols='';
 const run=()=>{
  if(name==='vocal_history'){
   if(window.__down)return {data:null,error:{message:'down'}};
   if(f.source!=='vocal_data'||f.user_id!==user.id)return {data:[],error:null};
   if(f.id==null)return {data:H.map(({id,at})=>({id,at})),error:null};
   const h=H.find(x=>x.id===f.id);return {data:{songs:h.songs||[{...window.__old,lyrics:h.lyrics}],performances:[]},error:null};}
  if(name==='vocal_data'){if(patch){Object.assign(window.__row,JSON.parse(JSON.stringify(patch)));return {data:[{user_id:user.id}],error:null};}return {data:window.__row,error:null};}
  return {data:[],error:null};};
 const q=new Proxy({},{get:(_,k)=>k==='then'?(ok,no)=>Promise.resolve(run()).then(ok,no):k==='maybeSingle'||k==='single'?async()=>{const r=run();return Array.isArray(r.data)?{data:r.data[0]||null,error:r.error}:r;}:k==='update'?p=>{patch=p;return q;}:k==='eq'?(c,v)=>{f[c]=v;return q;}:()=>q});return q;};
window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{access_token:'t'}}})},from:table,rpc:async()=>({data:null,error:{code:'PGRST202'}}),storage:{from:()=>({})}})};
})();`;
const old = {id:'gone', title:'없어진 곡', show:'시험 작품', lyrics:'가사', scores:[{id:'sc', name:'a.pdf'}], created:1};
const seed = {categories:[], songs:[{id:'keep', title:'남은 곡', created:1}], lessons:[], assignments:[], practices:[{id:'p1', songId:'gone', date:'2026-11-01', minutes:10}], deleted:{songs:['gone']}, deletedAt:{songs:{gone:{at:Date.parse('2026-12-28T03:00:00Z'), seen:1}}}};
async function boot(page, {versions = true} = {}) {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:stub}));
  await page.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await page.route('**/*.supabase.co/**', r => r.abort());
  await page.addInitScript(([s, o, down]) => { window.__seed = s; window.__old = o; window.__down = down; }, [seed, old, !versions]);
  await page.addInitScript(([k, s]) => { if (!sessionStorage.getItem('seed')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('seed', '1'); } }, [KEY, seed]);
  await page.goto('/#/songs');
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => !!window.vzipCloudSignedIn?.())).toBe(true);
  return errors;
}
const record = page => page.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY);

test('a deleted song is listed from the server history and comes back under its own id', async ({page}) => {
  const errors = await boot(page), before = await record(page);
  await page.locator('[data-songs-deleted]').click();
  const row = page.locator('[data-deleted-song="gone"]');
  await expect(row).toContainText('없어진 곡'); await expect(row).toContainText('악보 1개'); await expect(row).toContainText('지워짐');
  await expect(page.locator('[data-deleted-song]')).toHaveCount(1);
  expect(await record(page)).toEqual(before); // looking changes nothing
  if (process.env.SHOT) await page.screenshot({path:process.env.SHOT});
  await row.getByRole('button').click(); await page.locator('.sheet [data-ok]').click();
  await expect(page).toHaveURL(/#\/song\/gone$/); await expect(page.locator('.vz-song-detail-title')).toHaveText('없어진 곡');
  const after = await record(page);
  expect(after.songs.map(s => s.id)).toEqual(['keep', 'gone']); expect(after.songs[1].lyrics).toBe('최신 가사');
  expect(after.deleted.songs).toEqual([]); expect(after.practices).toEqual(before.practices); expect(after.songs[0]).toEqual(before.songs[0]);
  // The cloud copy gets it too.
  await expect.poll(() => page.evaluate(() => window.__row.payload.songs.map(x => x.id)), {timeout:15000}).toEqual(['keep', 'gone']);
  // Another device's copy that still has the deletion does not remove it; deleting it again does.
  expect(await page.evaluate(s => VzipDataMerge.merge(s, VZ.db).data.songs.length, seed)).toBe(2);
  expect(await page.evaluate(s => { const back = structuredClone(VZ.db); VZ.change(d => { d.songs = d.songs.filter(x => x.id !== 'gone'); }); return VzipDataMerge.merge(back, VZ.db).data.songs.map(x => x.id); })).toEqual(['keep']);
  expect(errors).toEqual([]);
});
test('when the server cannot be read the screen says so and offers another try', async ({page}) => {
  await boot(page, {versions:false});
  await page.locator('[data-songs-deleted]').click();
  await expect(page.locator('[data-restore-problem]')).toContainText('서버에 남은 기록을 읽지 못했어요');
  await expect(page.locator('[data-restore-retry]')).toBeVisible();
});
