// 이 기기 기록 공간 줄이기 (app/rows.js, HOLD): 필기 rows of scoreAnnotations leave this device's stored text (localStorage,
// about 5MB on iPhone/iPad) once IndexedDB holds them AND the cloud payload was seen to hold them. The real app, with
// the account boundary on as released, against a fake Supabase kept on the Node side and shared by two browser contexts
// (two devices). Invented data only.
//  - nothing is ever missing from VZ.db or from the cloud payload, whatever the stored text holds;
//  - a row that has not reached the cloud stays in the stored text;
//  - a device whose storage cannot take the whole record still syncs and saves (before: "동기화 실패", for good);
//  - an app from before this change, and a device that lost its IndexedDB, get every row back from the cloud.
const {test, expect} = require('@playwright/test');
const fs = require('node:fs'), path = require('node:path');
const KEY = 'vocal-zip_mvp_v1', USER = 'A', NS = 'vzip_account_v1:A:', ROWS_DB = 'vocalzip_rows_v1_account_A';
const ROOT = path.join(__dirname, '..');

/* ---------- invented record ---------- */
const HASH = 'a'.repeat(64), R2 = 'u/A/score-1/original.pdf';
const pts = (seed, n = 30) => Array.from({length:n}, (_, i) => [((seed * 37 + i * 911) % 100000) / 100000, ((seed * 53 + i * 577) % 100000) / 100000, 0.5]);
const stroke = (id, t) => ({version:1, id, ownerId:USER, songId:'s1', scoreId:'score-1', r2Key:R2, pdfHash:HASH, page:1, tool:'pen', color:'#7a32f5', width:0.004, points:pts(t), createdAt:t, updatedAt:t});
const memo = (id, t) => ({version:1, id, ownerId:USER, songId:'s1', scoreId:'score-1', r2Key:R2, pdfHash:HASH, page:1, tool:'note', color:'#fbe88c', rect:[0.1, 0.1, 0.2, 0.2], mode:'text', text:'메모 ' + id, createdAt:t, updatedAt:t});
const point = (id, t) => ({id:'point:' + id, kind:'score-point', songId:'s1', scoreId:'score-1', text:'지적 ' + id, created:t, updatedAt:t});
const preset = (id, t) => ({id:'marker-preset:' + id, kind:'marker-preset', name:'표기 ' + id, updatedAt:t});
/** n strokes with other rows of the same list between them (they always stay in the stored text). */
function seed(n = 40) {
  const rows = [point('p1', 10), preset('m1', 11)];
  for (let i = 0; i < n; i++) { rows.push(stroke('ink-' + i, 1000 + i)); if (i === 5) rows.push(point('p2', 12)); if (i === 9) rows.push(memo('memo-1', 990)); }
  return {categories:[], songs:[{id:'s1', title:'연습곡', show:'', created:1, updatedAt:1, scores:[{id:'score-1', r2Key:R2, name:'악보.pdf', size:1000}]}], lessons:[], assignments:[], practices:[], comparisonReports:[],
    scoreAnnotations:rows, deleted:{scoreAnnotations:['ink-erased']}, deletedAt:{scoreAnnotations:{'ink-erased':{at:900, seen:800}}}};
}
const isInk = r => r && r.kind === undefined && r.version === 1;
const inkIds = list => (list || []).filter(isInk).map(r => r.id).sort();
const otherIds = list => (list || []).filter(r => !isInk(r)).map(r => r.id);
const ALL_INK = inkIds(seed().scoreAnnotations), OTHER = otherIds(seed().scoreAnnotations);

/* ---------- fake Supabase (Node side, shared by the devices) ---------- */
const clone = v => v == null ? v : JSON.parse(JSON.stringify(v));
const makeServer = () => ({data:null, reads:0, writes:0});
function handle(srv, dev, q) {
  // down: the record cannot be read from or written to the cloud (the login itself was confirmed before).
  if (dev.down && q.table === 'vocal_data') return {data:null, error:{message:'Failed to fetch'}};
  if (q.rpc) {
    if (q.rpc === 'vzip_register_session' || q.rpc === 'vzip_list_sessions') return {data:{status:'active', current_session:dev.name, sessions:[{session_id:dev.name, label:dev.name}], revision:1, limit:2}, error:null};
    if (q.rpc === 'vocal_rows_put') return {data:null, error:{code:'PGRST202', message:'Could not find the function public.vocal_rows_put(p_kind, p_rows) in the schema cache'}};
    return {data:true, error:null};
  }
  const f = (op, k) => (q.filters || []).find(x => x[0] === op && x[1] === k);
  if (q.table === 'vocal_data') {
    if (q.method === 'read') {
      if (/ids:/.test(q.select || '')) return {data:srv.data ? {ids:srv.data.payload?.deleted?.media ?? null} : null, error:null};
      srv.reads++; return {data:srv.data ? clone(srv.data) : null, error:null};
    }
    const write = () => { srv.data = {payload:clone(q.body.payload), updated_at:q.body.updated_at}; srv.writes++; return {data:[{user_id:USER}], error:null}; };
    if (q.method === 'update') {
      const at = f('eq', 'updated_at'), isNull = f('is', 'updated_at');
      const match = srv.data && (at ? srv.data.updated_at === at[2] : isNull ? srv.data.updated_at == null : true);
      return match ? write() : {data:[], error:null};
    }
    if (q.method === 'upsert' || q.method === 'insert') return srv.data ? {data:[], error:null} : write();
  }
  if (q.table === 'vocal_rows') return {data:null, error:{code:'PGRST205', message:"Could not find the table 'public.vocal_rows' in the schema cache"}};
  return {data:q.method === 'read' ? (q.single ? null : []) : [], error:null};
}
const STUB = `(() => {
window.supabase = {createClient:() => {
  const call = q => window.__srv(q);
  return {
    auth:{getUser:async () => ({data:{user:{id:'${USER}', email:'ink@example.invalid'}}}), onAuthStateChange:() => ({data:{subscription:{unsubscribe() {}}}}), getSession:async () => ({data:{session:{access_token:'t'}}})},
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
/** An app from before this change knows no HOLD kind: it never reads IndexedDB for 필기, leaves nothing out of the stored
 * text and marks nothing. The same files with the list of HOLD kinds emptied behave exactly so. */
const NO_HOLD = fs.readFileSync(path.join(ROOT, 'app', 'rows-model.js'), 'utf8') + '\n;window.VzipRowsModel = {...window.VzipRowsModel, HOLD:Object.freeze([])};';

/**
 * One device. data: its stored record (null: a new device). quota: localStorage refuses a write that would take the
 * account's keys past this many characters, as a full device does. off: the switch in account-config.js is off.
 * old: the app from before this change.
 */
async function device(browser, srv, name, {data = seed(), quota = 0, off = false, old = false, storageState} = {}) {
  const dev = {name, down:false};
  const context = await browser.newContext({baseURL:test.info().project.use.baseURL || 'http://127.0.0.1:4173', viewport:{width:390, height:844}, deviceScaleFactor:2, serviceWorkers:'block', ...(storageState ? {storageState} : {})});
  await context.exposeFunction('__srv', q => handle(srv, dev, q));
  await context.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:STUB}));
  await context.route('**/r2-config.js*', r => r.fulfill({contentType:'application/javascript', body:"window.VZIP_R2_ENDPOINT='';"}));
  await context.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await context.route('**/*.supabase.co/**', r => r.abort());
  await context.route('**/mediabunny*', r => r.abort());
  if (old) await context.route('**/app/rows-model.js*', r => r.fulfill({contentType:'application/javascript', body:NO_HOLD}));
  await context.addInitScript(([k, ns, s, user, quota, off]) => {
    window.VZIP_APPROVED_HOME_ENABLED = false; window.VZIP_ONBOARDING_ENABLED = false;
    if (off) window.VZIP_ROWS_HOLD_ENABLED = false;
    window.__merges = 0; window.addEventListener('vzip:data-changed', e => { if (e.detail?.source === 'cloud-merge') window.__merges++; });
    window.__peak = 0; // the largest record text this device ever stored
    const real = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (this === window.localStorage && String(key) === ns + k) {
        if (quota) { let used = 0; for (let i = 0; i < this.length; i++) { const x = this.key(i); if (x !== key) used += x.length + (this.getItem(x) || '').length; } if (used + String(key).length + String(value).length > quota) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); }
        window.__peak = Math.max(window.__peak, String(value).length);
      }
      return real.call(this, key, value);
    };
    if (localStorage.getItem('__seeded')) return;
    localStorage.setItem('__seeded', '1'); localStorage.setItem('vzip_account_scope_owner_v1', user);
    if (s) { real.call(localStorage, ns + k, s); localStorage.setItem(ns + 'vzip_account_dirty', '1'); }
  }, [KEY, NS, data ? JSON.stringify(data) : '', USER, quota, off]);
  const page = await context.newPage();
  page.__errors = [];
  page.on('pageerror', e => page.__errors.push(e.message));
  dev.page = page; dev.context = context;
  return dev;
}
const status = page => page.evaluate(() => document.querySelector('#cloud-status')?.textContent || '');
/** Open the app and wait for its first sync to end (✓ or 실패). */
async function open(dev, hash = '#/songs') {
  await dev.page.goto('/' + hash);
  await expect(dev.page.locator('#vzip-boot-cover')).toHaveCount(0);
  await dev.page.waitForFunction(() => window.VzipRows && (window.VzipRows.off || window.VzipRows.hydrated));
  await expect.poll(() => status(dev.page), {timeout:15000}).toMatch(/✓|실패/);
  await settle(dev.page);
}
const settle = page => page.evaluate(async () => { for (let i = 0; i < 3; i++) { await new Promise(r => setTimeout(r, 60)); await window.VzipRows?.settled?.(); } });
/** "지금 동기화", until it has ended and what follows it in IndexedDB is written. */
async function sync(page) {
  await settle(page);
  await page.evaluate(() => { document.querySelector('#cloud-status').textContent = ''; });
  await page.locator('#cloud-upload').evaluate(b => b.click());
  await expect.poll(() => status(page), {timeout:15000}).toMatch(/✓|실패/);
  await settle(page);
  return status(page);
}
const stored = page => page.evaluate(k => JSON.parse(localStorage.getItem(k)), NS + KEY);
const memory = page => page.evaluate(() => JSON.parse(JSON.stringify(VZ.db.scoreAnnotations)));
const idb = page => page.evaluate(name => new Promise((res, rej) => { const r = indexedDB.open(name); r.onerror = () => rej(r.error); r.onsuccess = () => { const db = r.result; if (!db.objectStoreNames.contains('rows')) { db.close(); res([]); return; } const tx = db.transaction('rows'), a = tx.objectStore('rows').getAll(); tx.oncomplete = () => { db.close(); res(a.result.filter(x => x.kind === 'scoreAnnotations')); }; }; }), ROWS_DB);
/** A save as every screen saves (VZ.change). → whether it was stored. */
const addInk = (page, rows) => page.evaluate(rows => VZ.change(d => { d.scoreAnnotations.push(...rows); }, {silent:true}), rows);
const erase = (page, ids) => page.evaluate(ids => VZ.change(d => { d.scoreAnnotations = d.scoreAnnotations.filter(r => !ids.includes(r.id)); }, {silent:true}), ids);
async function close(...devs) { for (const d of devs) { expect(d.page.__errors).toEqual([]); await d.context.close(); } }

test.beforeEach(({}, info) => { test.skip(info.project.name !== 'chromium-mobile', 'two devices are two contexts; one project is enough'); });

test('필기 rows leave the stored text once IndexedDB and the cloud hold them; the app and the cloud keep every row', async ({browser}) => {
  const srv = makeServer(), A = await device(browser, srv, 'ipad');
  await open(A);
  expect(await status(A.page)).toContain('✓');
  // The cloud payload: everything, as before.
  expect(inkIds(srv.data.payload.scoreAnnotations)).toEqual(ALL_INK);
  expect(otherIds(srv.data.payload.scoreAnnotations)).toEqual(OTHER);
  // The stored text: only the rows that are not 필기 (지적, 표기 설정), in their order. Tombstones untouched.
  let text = await stored(A.page);
  expect(inkIds(text.scoreAnnotations)).toEqual([]);
  expect(otherIds(text.scoreAnnotations)).toEqual(OTHER);
  expect(text.deleted.scoreAnnotations).toEqual(['ink-erased']);
  expect(text.songs).toHaveLength(1);
  // The app: every row, each exactly as it was.
  const want = seed().scoreAnnotations, byId = list => Object.fromEntries(list.map(r => [r.id, r]));
  expect(byId(await memory(A.page))).toEqual(byId(want));
  // IndexedDB: one record per 필기 row, each marked with the hash the cloud holds.
  const rows = await idb(A.page);
  expect(rows.map(r => r.id).sort()).toEqual(ALL_INK);
  expect(rows.every(r => !r.deleted && r.cloud === r.hash && r.text === JSON.stringify(want.find(w => w.id === r.id)))).toBe(true);
  expect(await A.page.evaluate(ns => localStorage.getItem(ns + 'vzip_rows_hold_v1'), NS)).toBe('1');

  // A new stroke while the cloud cannot be reached: it is in IndexedDB at once, and stays in the stored text until the cloud has it.
  A.down = true;
  expect(await addInk(A.page, [stroke('ink-new', 5000)])).toBe(true);
  await settle(A.page);
  expect(inkIds((await stored(A.page)).scoreAnnotations)).toEqual(['ink-new']);
  expect((await idb(A.page)).find(r => r.id === 'ink-new').cloud).toBeUndefined();
  expect(await sync(A.page)).toContain('실패');
  expect(inkIds((await stored(A.page)).scoreAnnotations)).toEqual(['ink-new']);
  // Closed and opened again, still without the cloud: nothing is missing.
  await A.page.reload(); await open(A);
  expect(inkIds(await memory(A.page))).toEqual([...ALL_INK, 'ink-new'].sort());
  // Online: it reaches the cloud, then leaves the stored text.
  A.down = false;
  expect(await sync(A.page)).toContain('✓');
  expect(inkIds(srv.data.payload.scoreAnnotations)).toEqual([...ALL_INK, 'ink-new'].sort());
  expect(inkIds((await stored(A.page)).scoreAnnotations)).toEqual([]);
  expect(inkIds(await memory(A.page))).toEqual([...ALL_INK, 'ink-new'].sort());

  // Erasing a stroke that is only in IndexedDB: a tombstone as always, gone from the app and from the cloud payload,
  // and its content is dropped from IndexedDB.
  expect(await erase(A.page, ['ink-3'])).toBe(true);
  expect(await sync(A.page)).toContain('✓');
  text = await stored(A.page);
  expect(text.deleted.scoreAnnotations).toEqual(['ink-erased', 'ink-3']);
  expect(inkIds(await memory(A.page))).not.toContain('ink-3');
  expect(inkIds(srv.data.payload.scoreAnnotations)).not.toContain('ink-3');
  expect(srv.data.payload.deleted.scoreAnnotations).toContain('ink-3');
  expect((await idb(A.page)).find(r => r.id === 'ink-3')).toMatchObject({deleted:true, row:null, text:null});

  // Syncing again with nothing new: no write to the cloud, no merge announced, nothing redrawn for it.
  const writes = srv.writes, merges = await A.page.evaluate(() => window.__merges);
  expect(await sync(A.page)).toContain('✓'); expect(await sync(A.page)).toContain('✓');
  expect(srv.writes).toBe(writes);
  expect(await A.page.evaluate(() => window.__merges)).toBe(merges);
  await close(A);
});

test('a second device gets the cloud’s 필기 straight into IndexedDB; an erasure and a new stroke travel both ways', async ({browser}) => {
  const srv = makeServer(), A = await device(browser, srv, 'ipad'), B = await device(browser, srv, 'iphone', {data:null});
  await open(A); await open(B);
  if (!/✓/.test(await status(B.page))) await sync(B.page);
  // B never stored a single 필기 row in its small storage, and shows them all.
  expect(inkIds(await memory(B.page))).toEqual(ALL_INK);
  expect(otherIds(await memory(B.page))).toEqual(OTHER);
  expect(inkIds((await stored(B.page)).scoreAnnotations)).toEqual([]);
  const full = JSON.stringify(srv.data.payload).length;
  expect(await B.page.evaluate(() => window.__peak)).toBeLessThan(full / 4);
  expect((await idb(B.page)).filter(r => r.cloud === r.hash).map(r => r.id).sort()).toEqual(ALL_INK);
  // B writes a stroke and erases one of A's; A writes another at the same time.
  expect(await addInk(B.page, [stroke('ink-b', 6000)])).toBe(true);
  expect(await erase(B.page, ['ink-7'])).toBe(true);
  expect(await addInk(A.page, [stroke('ink-a', 6001)])).toBe(true);
  await sync(B.page); await sync(A.page); await sync(B.page);
  const want = [...ALL_INK.filter(id => id !== 'ink-7'), 'ink-a', 'ink-b'].sort();
  expect(inkIds(await memory(A.page))).toEqual(want);
  expect(inkIds(await memory(B.page))).toEqual(want);
  expect(inkIds(srv.data.payload.scoreAnnotations)).toEqual(want);
  for (const d of [A, B]) expect(inkIds((await stored(d.page)).scoreAnnotations)).toEqual([]);
  // Both in step: further syncs write nothing and announce nothing.
  const writes = srv.writes, merges = [await A.page.evaluate(() => window.__merges), await B.page.evaluate(() => window.__merges)];
  await sync(A.page); await sync(B.page); await sync(A.page);
  expect(srv.writes).toBe(writes);
  expect([await A.page.evaluate(() => window.__merges), await B.page.evaluate(() => window.__merges)]).toEqual(merges);
  await close(A, B);
});

test('a device whose storage cannot take the whole record still syncs and saves; with the switch off it fails as before', async ({browser}) => {
  // The cloud holds 400 strokes written elsewhere (about 380,000 characters); this device's storage takes 120,000.
  const big = seed(400), QUOTA = 120000;
  const makeCloud = () => { const srv = makeServer(); srv.data = {payload:clone(big), updated_at:'2026-12-30T00:00:00.000Z'}; return srv; };
  expect(JSON.stringify(big).length).toBeGreaterThan(QUOTA * 3);

  // The switch off (and every app before this change): the merged record does not fit, and the sync fails every time.
  const srvOff = makeCloud(), Off = await device(browser, srvOff, 'old-way', {data:null, quota:QUOTA, off:true});
  await open(Off);
  expect(await status(Off.page)).toContain('동기화 실패');
  expect(await sync(Off.page)).toContain('동기화 실패');
  expect(inkIds(await memory(Off.page))).toEqual([]);
  expect(srvOff.writes).toBe(0);
  await Off.context.close();

  const srv = makeCloud(), D = await device(browser, srv, 'iphone', {data:null, quota:QUOTA});
  await open(D);
  expect(await status(D.page)).toContain('✓');
  expect(inkIds(await memory(D.page))).toEqual(inkIds(big.scoreAnnotations));
  expect(await D.page.evaluate(() => window.__peak)).toBeLessThan(QUOTA);
  // Writing goes on: 60 more strokes, saved one by one, each reaching the cloud and leaving the stored text.
  for (let i = 0; i < 60; i++) {
    expect(await addInk(D.page, [stroke('more-' + i, 9000 + i)])).toBe(true);
    if (i % 20 === 19) expect(await sync(D.page)).toContain('✓');
  }
  expect(inkIds(srv.data.payload.scoreAnnotations)).toHaveLength(401 + 60);
  expect(inkIds(await memory(D.page))).toHaveLength(401 + 60);
  expect(inkIds((await stored(D.page)).scoreAnnotations)).toEqual([]);
  // Opened again: all of it, from IndexedDB, before the first screen.
  await D.page.reload(); await open(D, '#/songs');
  expect(inkIds(await memory(D.page))).toHaveLength(401 + 60);
  await close(D);
});

test('with the switch off nothing leaves the stored text, and rows that had left are written back into it', async ({browser}) => {
  const srv = makeServer(), A = await device(browser, srv, 'ipad', {off:true});
  await open(A);
  expect(inkIds((await stored(A.page)).scoreAnnotations)).toEqual(ALL_INK);
  expect(await idb(A.page)).toEqual([]);
  expect(await A.page.evaluate(ns => localStorage.getItem(ns + 'vzip_rows_hold_v1'), NS)).toBeNull();
  const state = await A.context.storageState({indexedDB:true});
  await close(A);

  // The same storage after the switch was on for a while, then turned off again.
  const srv2 = makeServer(), On = await device(browser, srv2, 'ipad');
  await open(On);
  expect(inkIds((await stored(On.page)).scoreAnnotations)).toEqual([]);
  const held = await On.context.storageState({indexedDB:true});
  await close(On);
  const Off = await device(browser, srv2, 'ipad', {off:true, storageState:held});
  await open(Off);
  expect(inkIds(await memory(Off.page))).toEqual(ALL_INK);          // still joined in from IndexedDB
  expect(await addInk(Off.page, [stroke('ink-off', 7000)])).toBe(true);
  expect(inkIds((await stored(Off.page)).scoreAnnotations)).toEqual([...ALL_INK, 'ink-off'].sort()); // and written back
  expect(await sync(Off.page)).toContain('✓');
  expect(inkIds(srv2.data.payload.scoreAnnotations)).toEqual([...ALL_INK, 'ink-off'].sort());
  expect(state.origins.length).toBeGreaterThan(0);
  await close(Off);
});

test('an app from before this change, and a device that lost its IndexedDB, get every row back from the cloud', async ({browser}) => {
  const srv = makeServer(), A = await device(browser, srv, 'ipad');
  await open(A);
  expect(await addInk(A.page, [stroke('ink-late', 8000)])).toBe(true);
  expect(await sync(A.page)).toContain('✓');
  expect(inkIds((await stored(A.page)).scoreAnnotations)).toEqual([]);
  const state = await A.context.storageState({indexedDB:true});
  await close(A);
  const want = [...ALL_INK, 'ink-late'].sort(), cloudBefore = clone(srv.data.payload);

  // The old app on this storage (a kept copy of the old files, or a rollback): it does not read IndexedDB for 필기, so it
  // starts without them — and its own sync brings every one back from the cloud. Nothing is tombstoned, nothing is lost.
  const Old = await device(browser, srv, 'ipad', {old:true, storageState:state});
  await open(Old);
  if (!/✓/.test(await status(Old.page))) await sync(Old.page);
  expect(inkIds(await memory(Old.page))).toEqual(want);
  expect(inkIds((await stored(Old.page)).scoreAnnotations)).toEqual(want);
  expect((await stored(Old.page)).deleted.scoreAnnotations).toEqual(['ink-erased']);
  expect(inkIds(srv.data.payload.scoreAnnotations)).toEqual(want);
  expect(srv.data.payload.deleted).toEqual(cloudBefore.deleted);
  await close(Old);

  // The new app, with the stored text as it was (no 필기 in it) and the row store gone.
  const Lost = await device(browser, srv, 'ipad', {storageState:{...state, origins:state.origins.map(o => ({...o, indexedDB:(o.indexedDB || []).filter(d => d.name !== ROWS_DB)}))}});
  await open(Lost);
  if (!/✓/.test(await status(Lost.page))) await sync(Lost.page);
  expect(inkIds(await memory(Lost.page))).toEqual(want);
  expect(inkIds(srv.data.payload.scoreAnnotations)).toEqual(want);
  expect(srv.data.payload.deleted).toEqual(cloudBefore.deleted);
  expect((await idb(Lost.page)).filter(r => r.cloud === r.hash).map(r => r.id).sort()).toEqual(want);
  await close(Lost);
});

test('two tabs on one device: a stroke written and synced in one tab stays in the other, and a save there keeps it', async ({browser}) => {
  const srv = makeServer(), A = await device(browser, srv, 'ipad');
  await open(A);
  const tab = await A.context.newPage(); tab.__errors = []; tab.on('pageerror', e => tab.__errors.push(e.message));
  const B = {...A, page:tab};
  await open(B);
  expect(inkIds(await memory(tab))).toEqual(ALL_INK);
  // Written in the first tab: the second reads it from the stored text (as always).
  expect(await addInk(A.page, [stroke('ink-tab', 9000)])).toBe(true);
  await expect.poll(async () => inkIds(await memory(tab))).toContain('ink-tab');
  // Synced in the first tab: it leaves the stored text. The second tab reads IndexedDB again and still has it.
  expect(await sync(A.page)).toContain('✓');
  expect(inkIds((await stored(A.page)).scoreAnnotations)).toEqual([]);
  await tab.waitForTimeout(600); await settle(tab);
  await expect.poll(async () => inkIds(await memory(tab))).toEqual([...ALL_INK, 'ink-tab'].sort());
  // A save in the second tab, then its sync: the stroke is still there, with no tombstone, here and in the cloud.
  expect(await tab.evaluate(() => VZ.change(d => { d.songs.push({id:'s-tab', title:'다른 탭에서 추가한 곡'}); }, {silent:true}))).toBe(true);
  expect(await sync(tab)).toContain('✓');
  expect(inkIds(srv.data.payload.scoreAnnotations)).toEqual([...ALL_INK, 'ink-tab'].sort());
  expect(srv.data.payload.deleted.scoreAnnotations).toEqual(['ink-erased']);
  expect(srv.data.payload.songs.map(s => s.id)).toEqual(['s1', 's-tab']);
  await expect.poll(async () => inkIds(await memory(A.page))).toEqual([...ALL_INK, 'ink-tab'].sort());
  expect(tab.__errors).toEqual([]);
  await close(A);
});

test('the cloud copy put back to an earlier one: a device with nothing unsent takes it as it is, once, and keeps the copy from before', async ({browser}) => {
  const srv = makeServer(), A = await device(browser, srv, 'ipad');
  await open(A);
  expect(await sync(A.page)).toContain('✓');
  expect(inkIds((await stored(A.page)).scoreAnnotations)).toEqual([]);
  // Elsewhere the cloud record is put back to a copy from before five of the strokes were written: they are simply not
  // in it (no tombstone). This device has nothing unsent, so — as before this change — it takes the cloud's copy as it is.
  const BACK = ['ink-30', 'ink-31', 'ink-32', 'ink-33', 'ink-34'], kept = ALL_INK.filter(id => !BACK.includes(id));
  const full = clone(srv.data.payload), earlier = {...clone(full), scoreAnnotations:full.scoreAnnotations.filter(r => !BACK.includes(r.id))};
  srv.data = {payload:clone(earlier), updated_at:'2026-12-30T05:00:00.000Z'};
  expect(await sync(A.page)).toContain('✓');
  expect(inkIds(await memory(A.page))).toEqual(kept);
  expect(inkIds((await stored(A.page)).scoreAnnotations)).toEqual([]);
  expect((await stored(A.page)).deleted.scoreAnnotations).toEqual(['ink-erased']);
  expect(srv.data.payload).toEqual(earlier);                         // the device wrote nothing over it
  // The record as it was before that sync, the five strokes included, is in 동기화 전 사본.
  const copies = await A.page.evaluate(async () => (await window.VzipDeviceStore.copies(['cloud'])).map(r => JSON.parse(r.text)));
  expect(copies.some(c => BACK.every(id => c.scoreAnnotations.some(r => r.id === id)))).toBe(true);
  // Settled: further syncs write nothing, announce nothing, and the strokes do not come back from IndexedDB — nor
  // after the app is opened again.
  const writes = srv.writes, merges = await A.page.evaluate(() => window.__merges);
  expect(await sync(A.page)).toContain('✓'); expect(await sync(A.page)).toContain('✓');
  expect(srv.writes).toBe(writes);
  expect(await A.page.evaluate(() => window.__merges)).toBe(merges);
  await A.page.reload(); await open(A);
  expect(inkIds(await memory(A.page))).toEqual(kept);
  expect(inkIds(srv.data.payload.scoreAnnotations)).toEqual(kept);
  // A stroke written now is saved and sent as always.
  expect(await addInk(A.page, [stroke('ink-after', 9500)])).toBe(true);
  expect(await sync(A.page)).toContain('✓');
  expect(inkIds(srv.data.payload.scoreAnnotations)).toEqual([...kept, 'ink-after'].sort());
  // The cloud record is put forward again (the five strokes are back in it): the device shows them again; those ids
  // now stay in the stored text.
  srv.data = {payload:{...clone(srv.data.payload), scoreAnnotations:[...srv.data.payload.scoreAnnotations, ...full.scoreAnnotations.filter(r => BACK.includes(r.id))]}, updated_at:'2026-12-30T06:00:00.000Z'};
  expect(await sync(A.page)).toContain('✓');
  expect(inkIds(await memory(A.page))).toEqual([...ALL_INK, 'ink-after'].sort());
  expect(inkIds((await stored(A.page)).scoreAnnotations)).toEqual(BACK);
  await A.page.reload(); await open(A);
  expect(inkIds(await memory(A.page))).toEqual([...ALL_INK, 'ink-after'].sort());
  await close(A);
});
