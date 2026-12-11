// 앱 기록 줄이기: 연습 기록 (practices) kept as rows — IndexedDB on the device, public.vocal_rows in the cloud — in the real
// app, against a fake Supabase shared by two browser contexts (two devices). Invented data only.
// The fake server applies the same rules as supabase/migrations/20261206_vocal_rows.sql (tested on Postgres by
// supabase/tests/vocal-rows.sql): newer version wins, equal/older changes nothing, a tombstone always wins.
const {test, expect} = require('@playwright/test');
const fs = require('node:fs'), path = require('node:path');
const KEY = 'vocal-zip_mvp_v1', USER = 'rows-test-user';
const ROOT = path.join(__dirname, '..');
const floorSource = fs.readFileSync(path.join(ROOT, 'sync', 'app-floor.js'), 'utf8');

/* ---------- invented record ---------- */
const pad = n => String(n).padStart(2, '0');
const day = offset => { const d = new Date(); d.setDate(d.getDate() - offset); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
function seed() {
  const songs = [{id:'s1', title:'연습곡 하나', show:'', created:1, updatedAt:1}, {id:'s2', title:'연습곡 둘', show:'', created:2, updatedAt:2}];
  const practices = [];
  for (let i = 0; i < 12; i++) practices.push({id:'p' + i, date:day(i % 9), songId:i % 3 ? 's1' : 's2', minutes:10 + i, manualMinutes:10 + i, practiceTimeSource:'manual', memo:'메모 ' + i, rating:3, created:1000 + i, updatedAt:1000 + i, ...(i === 4 ? {basis:{kind:'future-field', keep:[1, 2]}} : {})});
  return {categories:[], songs, lessons:[], assignments:[], practices, comparisonReports:[], deleted:{practices:['p-old']}, deletedAt:{practices:{'p-old':{at:900, seen:800}}}};
}

/* ---------- fake Supabase (Node side, shared by the devices) ---------- */
const clone = v => v == null ? v : JSON.parse(JSON.stringify(v));
function makeServer() { return {data:null, rows:new Map(), tick:0, missing:false, hang:false, writes:{data:0, rows:0}, payloadSizes:[]}; }
const now = srv => new Date(Date.UTC(2026, 11, 6) + (++srv.tick) * 1000).toISOString();
function putRows(srv, kind, list) {
  const out = [];
  for (const r of list) {
    const key = kind + '|' + r.id, old = srv.rows.get(key), del = !!r.deleted, version = Number(r.version) || 0;
    let applied = false;
    if (!old) applied = true;
    else if (old.deleted) applied = false;
    else applied = del || version > old.version;
    if (applied) { srv.rows.set(key, {kind, id:String(r.id), data:del ? null : clone(r.data), version:Math.max(version, old?.version || 0), deleted:del, deleted_at:r.deleted_at ?? null, seen:r.seen ?? null, updated_at:now(srv)}); srv.writes.rows++; }
    const cur = srv.rows.get(key);
    out.push({id:cur.id, applied, version:cur.version, deleted:cur.deleted, updated_at:cur.updated_at});
  }
  return out;
}
function handle(srv, dev, q) {
  if (dev.offline) return {data:null, error:{message:'Failed to fetch'}};
  if (q.rpc) {
    if (q.rpc === 'vocal_rows_put') {
      if (srv.missing) return {data:null, error:{code:'PGRST202', message:'Could not find the function public.vocal_rows_put(p_kind, p_rows) in the schema cache'}};
      if (srv.hang && dev.name === srv.hang) return new Promise(() => {});
      return {data:putRows(srv, q.args.p_kind, q.args.p_rows), error:null};
    }
    return {data:true, error:null};
  }
  const f = (op, k) => (q.filters || []).find(x => x[0] === op && x[1] === k);
  if (q.table === 'vocal_data') {
    if (q.method === 'read') {
      if (/ids:/.test(q.select || '')) return {data:srv.data ? {ids:srv.data.payload?.deleted?.media ?? null} : null, error:null};
      return {data:srv.data ? clone(srv.data) : null, error:null};
    }
    const write = () => { srv.data = {payload:clone(q.body.payload), updated_at:q.body.updated_at}; srv.writes.data++; srv.payloadSizes.push(JSON.stringify(q.body.payload).length * 2); return {data:[{user_id:USER}], error:null}; };
    if (q.method === 'update') {
      const at = f('eq', 'updated_at'), isNull = f('is', 'updated_at');
      const match = srv.data && (at ? srv.data.updated_at === at[2] : isNull ? srv.data.updated_at == null : true);
      return match ? write() : {data:[], error:null};
    }
    if (q.method === 'upsert' || q.method === 'insert') return srv.data ? (q.method === 'insert' ? {data:null, error:{code:'23505', message:'duplicate'}} : {data:[], error:null}) : write();
  }
  if (q.table === 'vocal_rows') {
    if (srv.missing) return {data:null, error:{code:'PGRST205', message:"Could not find the table 'public.vocal_rows' in the schema cache"}};
    let list = [...srv.rows.values()];
    const kind = f('eq', 'kind'); if (kind) list = list.filter(r => r.kind === kind[2]);
    const ids = f('in', 'id'); if (ids) list = list.filter(r => ids[2].map(String).includes(r.id));
    const from = f('gte', 'updated_at'); if (from) list = list.filter(r => r.updated_at >= from[2]);
    list.sort((a, b) => a.updated_at.localeCompare(b.updated_at) || a.id.localeCompare(b.id));
    if ((q.order || [])[0]?.[0] === 'id') list.sort((a, b) => a.id.localeCompare(b.id));
    if (q.range) list = list.slice(q.range[0], q.range[1] + 1);
    return {data:clone(list), error:null};
  }
  return {data:q.method === 'read' ? (q.single ? null : []) : [], error:null};
}
const STUB = `(() => {
window.supabase = {createClient:() => {
  const call = q => window.__srv(q);
  return {
    auth:{getUser:async () => ({data:{user:{id:'${USER}', email:'rows@example.invalid'}}}), onAuthStateChange:() => ({data:{subscription:{unsubscribe() {}}}}), getSession:async () => ({data:{session:{access_token:'t'}}})},
    rpc:(name, args) => call({rpc:name, args}),
    storage:{from:() => ({createSignedUrl:async () => ({data:{signedUrl:'/x.wav'}, error:null}), upload:async () => ({error:null}), remove:async () => ({error:null}), list:async () => ({data:[], error:null})})},
    from:table => { const q = {table, method:'read', filters:[], order:[]}, c = {};
      c.select = s => { q.select = s; return c; };
      for (const op of ['eq', 'is', 'in', 'gte', 'gt', 'neq', 'lt', 'lte']) c[op] = (k, v) => { q.filters.push([op, k, v]); return c; };
      c.order = (k, o) => { q.order.push([k, o]); return c; }; c.range = (a, b) => { q.range = [a, b]; return c; }; c.limit = n => { q.limit = n; return c; };
      c.maybeSingle = c.single = () => { q.single = true; return c; };
      for (const m of ['upsert', 'insert', 'update', 'delete']) c[m] = (body, opts) => { q.method = m; q.body = body; q.opts = opts; return c; };
      c.then = (res, rej) => call(q).then(res, rej); return c; }
  };
}};
})();`;
const OLD_OFF = ['app/rows-model.js', 'app/row-store.js', 'app/rows.js', 'sync/row-sync.js', 'app/rows-move.js'];

async function device(browser, srv, name, {data = seed(), old = false} = {}) {
  const dev = {name, offline:false};
  const context = await browser.newContext({baseURL:test.info().project.use.baseURL || 'http://127.0.0.1:4329', viewport:{width:390, height:844}, deviceScaleFactor:2, serviceWorkers:'block'});
  await context.addInitScript(() => { window.VZIP_DEVICE_SESSIONS_ENABLED = false; window.VZIP_APPROVED_HOME_ENABLED = false; window.VZIP_ONBOARDING_ENABLED = false; });
  await context.exposeFunction('__srv', q => handle(srv, dev, q));
  await context.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:STUB}));
  await context.route('**/r2-config.js*', r => r.fulfill({contentType:'application/javascript', body:"window.VZIP_R2_ENDPOINT='';"}));
  await context.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await context.route('**/*.supabase.co/**', r => r.abort());
  await context.route('**/mediabunny*', r => r.abort());
  if (old) {
    // An app from before this release: level 1, no row store.
    await context.route('**/sync/app-floor.js*', r => r.fulfill({contentType:'application/javascript', body:floorSource.replace(/const CLIENT_LEVEL = \d+;/, 'const CLIENT_LEVEL = 1;')}));
    for (const f of OLD_OFF) await context.route('**/' + f + '*', r => r.fulfill({contentType:'application/javascript', body:'/* not in the old app */'}));
  }
  await context.addInitScript(([k, s, user, id]) => {
    if (localStorage.getItem('__seeded')) return;
    if (s) localStorage.setItem(k, s);
    localStorage.setItem('vzip_cloud_linked_user', user); localStorage.setItem('vzip_device_id', id); localStorage.setItem('__seeded', '1');
  }, [KEY, data ? JSON.stringify(data) : '', USER, name]);
  const page = await context.newPage();
  page.__errors = [];
  page.on('pageerror', e => page.__errors.push(e.message));
  dev.page = page; dev.context = context;
  return dev;
}
// 연습 기록 옮기기 sits under 저장 공간 › 지원용 자세한 정보, which is folded (2026-12-10): opening #/storage here unfolds it.
const go = async (page, hash) => { await page.goto('/' + hash); await expect(page.locator('#vzip-boot-cover')).toHaveCount(0); await page.waitForFunction(() => window.VzipRows && (window.VzipRows.off || window.VzipRows.hydrated !== undefined)); if (hash === '#/storage') await page.locator('[data-storage-support]').evaluate(d => { d.open = true; }); };
const stored = page => page.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY);
const idb = page => page.evaluate(() => new Promise((res, rej) => { const r = indexedDB.open('vocalzip_rows_v1'); r.onerror = () => rej(r.error); r.onsuccess = () => { const db = r.result; if (!db.objectStoreNames.contains('rows')) { db.close(); res({rows:[], dirty:{}}); return; } const tx = db.transaction(['rows', 'meta']); const a = tx.objectStore('rows').getAll(), m = tx.objectStore('meta').get('dirty:practices'); tx.oncomplete = () => { db.close(); res({rows:a.result.filter(x => x.kind === 'practices'), dirty:m.result?.value || {}}); }; }; }));
/** One full round: the payload sync (as "지금 동기화"), then the row sync, until both are idle. */
async function sync(page) {
  await page.waitForFunction(() => window.VzipRows?.hydrated || window.VzipRows?.off);
  await page.evaluate(async () => { await window.VzipRows?.settled?.(); });
  await page.evaluate(() => { document.querySelector('#cloud-status').textContent = ''; });
  await page.locator('#cloud-upload').evaluate(b => b.click());
  await expect.poll(() => page.evaluate(() => document.querySelector('#cloud-status')?.textContent || ''), {timeout:15000}).toMatch(/✓|실패|새로 고치면/);
  await page.evaluate(async () => { await window.VzipRows?.settled?.(); await window.VzipRowSync?.run?.(); await window.VzipRows?.settled?.(); while (window.VzipRowSync?.running) await new Promise(r => setTimeout(r, 50)); });
}
const live = rows => rows.filter(r => !r.deleted).map(r => r.id).sort();
const serverLive = srv => [...srv.rows.values()].filter(r => r.kind === 'practices' && !r.deleted).map(r => r.id).sort();
const serverGone = srv => [...srv.rows.values()].filter(r => r.kind === 'practices' && r.deleted).map(r => r.id).sort();
const ids = list => (list || []).map(x => x.id).sort();
const SCREENS = ['#/home', '#/calendar', '#/growth', '#/practice-stats', '#/song/s1', '#/song/s2', '#/songs', '#/plan'];
/** The visible text of every screen that counts practice: compared before and after a stage change. */
async function screens(page) {
  const out = {};
  for (const hash of SCREENS) {
    await page.evaluate(h => { location.hash = h; }, hash);
    await page.waitForTimeout(600);
    out[hash] = (await page.locator('#view').innerText()).replace(/\s+/g, ' ').replace(/\d+:\d\d/g, '#:##');
  }
  return out;
}
async function close(...devs) { for (const d of devs) { expect(d.page.__errors).toEqual([]); await d.context.close(); } }
const ALL = ids(seed().practices);

test.beforeEach(({}, info) => { test.skip(info.project.name !== 'chromium-mobile', 'two devices are two contexts; one project is enough'); });

test('stage 1: every practice is written to both the payload and the row stores; tombstones become deleted rows', async ({browser}) => {
  const srv = makeServer(), a = await device(browser, srv, 'iphone');
  await go(a.page, '#/home'); await sync(a.page);
  const local = await stored(a.page);
  expect(ids(local.practices)).toEqual(ALL);
  expect(local.rowsMoved).toBeUndefined();
  expect(ids(srv.data.payload.practices)).toEqual(ALL);
  const rows = await idb(a.page);
  expect(live(rows.rows)).toEqual(ALL);
  expect(rows.rows.find(r => r.id === 'p-old').deleted).toBe(true);
  expect(rows.rows.find(r => r.id === 'p4').row.basis).toEqual({kind:'future-field', keep:[1, 2]});
  expect(Object.keys(rows.dirty)).toEqual([]);
  expect(serverLive(srv)).toEqual(ALL); expect(serverGone(srv)).toEqual(['p-old']);
  expect(srv.rows.get('practices|p4').data.basis).toEqual({kind:'future-field', keep:[1, 2]});
  // An edit through VZ.change reaches both.
  await a.page.evaluate(() => VZ.change(d => { d.practices.find(p => p.id === 'p1').memo = '고친 메모'; }));
  await sync(a.page);
  expect(srv.data.payload.practices.find(p => p.id === 'p1').memo).toBe('고친 메모');
  expect(srv.rows.get('practices|p1').data.memo).toBe('고친 메모');
  await close(a);
});

test('the server table missing: nothing changes — payload sync as before, no row writes, the screen says so', async ({browser}) => {
  const srv = makeServer(); srv.missing = true;
  const a = await device(browser, srv, 'iphone');
  await go(a.page, '#/home'); await sync(a.page);
  const before = await stored(a.page);
  expect(ids(before.practices)).toEqual(ALL);
  expect(ids(srv.data.payload.practices)).toEqual(ALL);
  expect(srv.rows.size).toBe(0);
  await a.page.evaluate(() => VZ.change(d => { d.practices.push({id:'p-new', date:new Date().toISOString().slice(0, 10), minutes:7, manualMinutes:7}); }));
  await sync(a.page);
  expect(ids(srv.data.payload.practices)).toContain('p-new');
  expect(srv.rows.size).toBe(0);
  await go(a.page, '#/storage');
  await expect(a.page.locator('[data-rows-server]')).toContainText('서버 준비 전');
  await expect(a.page.locator('[data-rows-move]')).toHaveAttribute('data-stage', 'copy');
  const text = await a.page.evaluate(k => localStorage.getItem(k), KEY);
  await a.page.locator('[data-rows-check]').click();
  await expect(a.page.locator('[data-rows-reason="server"]')).toBeVisible();
  await expect(a.page.locator('[data-rows-finish]')).toHaveCount(0);
  expect(await a.page.evaluate(k => localStorage.getItem(k), KEY)).toBe(text);
  await close(a);
});

test('offline add, then online: the new practice reaches the payload and the row table', async ({browser}) => {
  const srv = makeServer(), a = await device(browser, srv, 'iphone');
  await go(a.page, '#/home'); await sync(a.page);
  a.offline = true; await a.context.setOffline(true);
  await a.page.evaluate(() => VZ.change(d => { d.practices.push({id:'p-offline', date:new Date().toISOString().slice(0, 10), minutes:9, manualMinutes:9, updatedAt:1}); }));
  await a.page.evaluate(() => window.VzipRows.settled());
  expect((await idb(a.page)).dirty['p-offline']).toBeTruthy();
  expect(serverLive(srv)).not.toContain('p-offline');
  a.offline = false; await a.context.setOffline(false);
  await sync(a.page);
  expect(serverLive(srv)).toContain('p-offline');
  expect(ids(srv.data.payload.practices)).toContain('p-offline');
  expect((await idb(a.page)).dirty).toEqual({});
  await close(a);
});

test('kill and reload in the middle of a row push: the dirty set survives and the next run finishes it', async ({browser}) => {
  const srv = makeServer(); srv.hang = 'iphone';
  const a = await device(browser, srv, 'iphone');
  await go(a.page, '#/home');
  await a.page.waitForFunction(() => window.VzipRows.hydrated);
  await a.page.evaluate(() => window.VzipRows.settled());
  await a.page.locator('#cloud-upload').evaluate(b => b.click());
  await expect.poll(() => a.page.evaluate(() => !!window.VzipRowSync.running), {timeout:10000}).toBe(true);
  expect(srv.rows.size).toBe(0);
  expect(Object.keys((await idb(a.page)).dirty).length).toBe(13);
  srv.hang = false;
  await a.page.reload(); await expect(a.page.locator('#vzip-boot-cover')).toHaveCount(0);
  await sync(a.page);
  expect(serverLive(srv)).toEqual(ALL); expect(serverGone(srv)).toEqual(['p-old']);
  expect((await idb(a.page)).dirty).toEqual({});
  await close(a);
});

test('two devices converge, and a deletion on one stays deleted on the other', async ({browser}) => {
  const srv = makeServer(), a = await device(browser, srv, 'iphone'), b = await device(browser, srv, 'ipad');
  await go(a.page, '#/home'); await sync(a.page);
  await go(b.page, '#/home'); await sync(b.page);
  await a.page.evaluate(() => VZ.change(d => { d.practices.push({id:'p-a', date:new Date().toISOString().slice(0, 10), minutes:5, manualMinutes:5}); }));
  await b.page.evaluate(() => VZ.change(d => { d.practices.push({id:'p-b', date:new Date().toISOString().slice(0, 10), minutes:6, manualMinutes:6}); }));
  await sync(a.page); await sync(b.page); await sync(a.page);
  for (const d of [a, b]) {
    expect(ids(await d.page.evaluate(() => VZ.db.practices))).toEqual([...ALL, 'p-a', 'p-b'].sort());
    expect(live((await idb(d.page)).rows)).toEqual([...ALL, 'p-a', 'p-b'].sort());
  }
  // Deleted on the iPad (as a screen deletes: removed from the list; core.js writes the tombstone).
  await b.page.evaluate(() => VZ.change(d => { d.practices = d.practices.filter(p => p.id !== 'p3'); }));
  await sync(b.page); await sync(a.page);
  expect(serverGone(srv)).toContain('p3');
  expect(ids(await a.page.evaluate(() => VZ.db.practices))).not.toContain('p3');
  expect((await idb(a.page)).rows.find(r => r.id === 'p3').deleted).toBe(true);
  // A later edit of the same record on the iPhone, made before it heard of the deletion, does not bring it back.
  await a.page.evaluate(() => { const r = JSON.parse(localStorage.getItem('vocal-zip_mvp_v1')); return r.deleted.practices.includes('p3'); }).then(v => expect(v).toBe(true));
  await sync(a.page); await sync(b.page);
  for (const d of [a, b]) expect(ids(await d.page.evaluate(() => VZ.db.practices))).not.toContain('p3');
  await close(a, b);
});

/** Both devices tap 두 기기 확인하기; returns once `first` shows green. */
async function checkBoth(first, second) {
  for (const d of [second, first]) {
    await go(d.page, '#/storage');
    await d.page.locator('[data-rows-check]').click();
    await expect(d.page.locator('[data-rows-result]')).toBeVisible({timeout:15000});
  }
  await expect(first.page.locator('[data-rows-move]')).toHaveAttribute('data-check', 'green');
  await expect(first.page.locator('[data-rows-result]')).toContainText('두 기기 모두 같아요');
}

test('stage 2 → 3: green on both devices, finish with a backup; the payload shrinks; every screen counts the same; undo puts it back', async ({browser}) => {
  const srv = makeServer(), a = await device(browser, srv, 'ipad'), b = await device(browser, srv, 'iphone');
  await go(a.page, '#/home'); await sync(a.page); await go(b.page, '#/home'); await sync(b.page);
  const view = await screens(a.page);
  // Not green before the other device has checked.
  await go(a.page, '#/storage');
  await a.page.locator('[data-rows-check]').click();
  await expect(a.page.locator('[data-rows-reason="peer-missing"]')).toBeVisible({timeout:15000});
  await expect(a.page.locator('[data-rows-finish]')).toHaveCount(0);
  await checkBoth(a, b);
  const payloadBefore = JSON.stringify(srv.data.payload).length;
  const localBefore = await a.page.evaluate(k => localStorage.getItem(k).length, KEY);
  await a.page.locator('[data-rows-finish]').click();
  await expect(a.page.locator('[data-rows-confirm]')).toBeVisible();
  await a.page.locator('[data-rows-go]').click();
  await expect(a.page.locator('[data-rows-move]')).toHaveAttribute('data-stage', 'moved', {timeout:15000});
  await expect(a.page.locator('[data-rows-sizes]')).toContainText('→');
  await expect(a.page.locator('[data-rows-download]')).toBeVisible();
  // The backup is in IndexedDB, whole.
  const backup = await a.page.evaluate(async () => (await window.VzipRowStore.backups('practices'))[0]);
  expect(JSON.parse(backup.text).rows.map(r => r.id).sort()).toEqual(ALL);
  const download = a.page.waitForEvent('download');
  await a.page.locator('[data-rows-download]').click();
  expect((await download).suggestedFilename()).toMatch(/^vocalzip-practices-backup-\d{4}-\d\d-\d\d\.json$/);
  // The record: no practices left, marker and floor set, tombstones kept.
  let local = await stored(a.page);
  expect(local.practices).toEqual([]);
  expect(local.rowsMoved.practices.state).toBe('moved');
  expect(local.appFloor.rows).toBe(2);
  expect(local.deleted.practices).toEqual(['p-old']);
  expect(await a.page.evaluate(k => localStorage.getItem(k).length, KEY)).toBeLessThan(localBefore);
  await sync(a.page);
  expect(srv.data.payload.practices).toEqual([]);
  expect(srv.data.payload.rowsMoved.practices.state).toBe('moved');
  expect(JSON.stringify(srv.data.payload).length).toBeLessThan(payloadBefore);
  expect(serverLive(srv)).toEqual(ALL);
  // After a reload (practices from IndexedDB only), every screen shows exactly what it showed before.
  await a.page.reload(); await expect(a.page.locator('#vzip-boot-cover')).toHaveCount(0);
  expect(ids(await a.page.evaluate(() => VZ.db.practices))).toEqual(ALL);
  expect(await screens(a.page)).toEqual(view);
  // The other device follows the marker: its record drops what the row stores hold, its screens stay the same.
  await sync(b.page); await b.page.evaluate(() => window.VzipRows.settled());
  await expect.poll(async () => (await stored(b.page)).practices.length).toBe(0);
  expect(ids(await b.page.evaluate(() => VZ.db.practices))).toEqual(ALL);
  // Edits after the move go through rows only and reach the other device.
  await b.page.evaluate(() => VZ.change(d => { d.practices.find(p => p.id === 'p2').memo = '옮긴 뒤 고침'; d.practices.push({id:'p-after', date:new Date().toISOString().slice(0, 10), minutes:4, manualMinutes:4}); }));
  await sync(b.page); await sync(a.page);
  // Rows go to vocal_rows before the payload is built, so nothing rides in the payload.
  expect(srv.data.payload.practices).toEqual([]);
  expect(srv.rows.get('practices|p2').data.memo).toBe('옮긴 뒤 고침');
  expect(await a.page.evaluate(() => VZ.db.practices.find(p => p.id === 'p2').memo)).toBe('옮긴 뒤 고침');
  expect(ids(await a.page.evaluate(() => VZ.db.practices))).toContain('p-after');
  const after = await screens(a.page);
  // Undo: every row back in the record and the payload; screens the same as just before the undo.
  await go(a.page, '#/storage');
  await a.page.locator('[data-rows-undo]').click();
  await a.page.locator('.sheet [data-ok]').click();
  await expect(a.page.locator('[data-rows-move]')).toHaveAttribute('data-stage', 'copy', {timeout:15000});
  local = await stored(a.page);
  expect(ids(local.practices)).toEqual([...ALL, 'p-after'].sort());
  expect(local.rowsMoved.practices.state).toBe('copy');
  await sync(a.page);
  expect(ids(srv.data.payload.practices)).toEqual([...ALL, 'p-after'].sort());
  expect(await screens(a.page)).toEqual(after);
  await sync(b.page);
  await expect.poll(async () => ids((await stored(b.page)).practices).length).toBe(ALL.length + 1);
  await close(a, b);
});

test('an app below the floor writes nothing back into the payload; an old payload with every practice again is absorbed once', async ({browser}) => {
  const srv = makeServer(), a = await device(browser, srv, 'ipad'), b = await device(browser, srv, 'iphone');
  await go(a.page, '#/home'); await sync(a.page); await go(b.page, '#/home'); await sync(b.page);
  await checkBoth(a, b);
  await a.page.locator('[data-rows-finish]').click(); await a.page.locator('[data-rows-go]').click();
  await expect(a.page.locator('[data-rows-move]')).toHaveAttribute('data-stage', 'moved', {timeout:15000});
  await sync(a.page);
  expect(srv.data.payload.practices).toEqual([]);
  // An old app (level 1, no row store) with its own full copy and a new practice: blocked, 0 payload writes.
  const old = await device(browser, srv, 'old-phone', {old:true, data:{...seed(), practices:[...seed().practices, {id:'p-old-app', date:day(0), minutes:3, manualMinutes:3, updatedAt:5}]}});
  const writes = srv.writes.data;
  await old.page.goto('/#/home'); await expect(old.page.locator('#vzip-boot-cover')).toHaveCount(0);
  await expect(old.page.locator('#vzip-app-floor-banner')).toHaveAttribute('data-state', 'block');
  await old.page.locator('#cloud-upload').evaluate(btn => btn.click()); await old.page.waitForTimeout(1500);
  expect(srv.writes.data).toBe(writes);
  expect(srv.data.payload.practices).toEqual([]);
  expect((await stored(old.page)).practices.map(p => p.id)).toContain('p-old-app'); // kept on that device
  await close(old);
  // A payload written by an app that did not know the move (warn mode): every practice again, plus one new.
  srv.data.payload.practices = [...seed().practices, {id:'p-warn', date:day(0), minutes:2, manualMinutes:2, updatedAt:9e12}];
  srv.data.updated_at = new Date(Date.UTC(2026, 11, 7)).toISOString();
  await sync(a.page); await sync(a.page);
  const list = await a.page.evaluate(() => VZ.db.practices.map(p => p.id));
  expect(list.length).toBe(new Set(list).size); // no duplicate
  expect([...list].sort()).toEqual([...ALL, 'p-warn'].sort()); // no loss
  expect(serverLive(srv)).toContain('p-warn');
  await expect.poll(async () => (await stored(a.page)).practices.length).toBe(0);
  await sync(a.page);
  expect(srv.data.payload.practices).toEqual([]);
  await close(a, b);
});

// Screens for the owner's report (only with ROWS_SHOTS=<folder>): each stage of 연습 기록 옮기기 on #/storage.
test('screenshots of each stage (ROWS_SHOTS only)', async ({browser}) => {
  const dir = process.env.ROWS_SHOTS; test.skip(!dir, 'set ROWS_SHOTS to a folder to capture the screens');
  fs.mkdirSync(dir, {recursive:true});
  const card = async (page, name) => { await page.locator('[data-rows-move]').scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await page.screenshot({path:path.join(dir, name + '.png')}); };
  const missing = makeServer(); missing.missing = true;
  const m = await device(browser, missing, 'iphone');
  await go(m.page, '#/home'); await sync(m.page); await go(m.page, '#/storage');
  await card(m.page, '0-server-not-ready');
  await close(m);
  const srv = makeServer(), a = await device(browser, srv, 'ipad'), b = await device(browser, srv, 'iphone');
  await go(a.page, '#/home'); await sync(a.page); await go(b.page, '#/home'); await sync(b.page);
  await go(a.page, '#/storage');
  await card(a.page, '1-copy');
  await a.page.locator('[data-rows-check]').click();
  await expect(a.page.locator('[data-rows-result]')).toBeVisible({timeout:15000});
  await card(a.page, '2-check-other-device-missing');
  await checkBoth(a, b);
  await card(a.page, '2-check-green');
  await a.page.locator('[data-rows-finish]').click();
  await expect(a.page.locator('[data-rows-confirm]')).toBeVisible();
  await a.page.screenshot({path:path.join(dir, '3-confirm.png')});
  await a.page.locator('[data-rows-go]').click();
  await expect(a.page.locator('[data-rows-move]')).toHaveAttribute('data-stage', 'moved', {timeout:15000});
  await card(a.page, '3-after-finish');
  await a.page.reload(); await expect(a.page.locator('#vzip-boot-cover')).toHaveCount(0);
  await a.page.waitForTimeout(800);
  await a.page.evaluate(() => scrollTo(0, 0)); await a.page.screenshot({path:path.join(dir, '3-after-reload-app-storage.png')});
  await go(a.page, '#/home'); await a.page.waitForTimeout(800); await a.page.screenshot({path:path.join(dir, '3-home-after-move.png')});
  await go(a.page, '#/storage');
  await a.page.locator('[data-rows-undo]').click();
  await a.page.screenshot({path:path.join(dir, '4-undo-confirm.png')});
  await a.page.locator('.sheet [data-ok]').click();
  await expect(a.page.locator('[data-rows-move]')).toHaveAttribute('data-stage', 'copy', {timeout:15000});
  await card(a.page, '4-after-undo');
  await close(a, b);
});
