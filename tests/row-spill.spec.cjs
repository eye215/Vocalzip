// 기기 보관 (app/rows.js, R.LOCAL): 악보 필기와 리포트의 줄은 이 기기의 row store(IndexedDB)에 두고 localStorage 글에서는 뺀다.
// 클라우드(vocal_data.payload)는 그대로 모든 줄을 가진다. 실제 앱을 가짜 Supabase(두 기기 = 두 컨텍스트)에 붙여 확인한다.
// Invented data only. The harness is the one of tests/row-practices.spec.cjs.
const {test, expect} = require('@playwright/test');
const fs = require('node:fs'), path = require('node:path');
const KEY = 'vocal-zip_mvp_v1', USER = 'rows-test-user', FLAG = 'vzip_rows_spill_v1';
const ROOT = path.join(__dirname, '..');
const floorSource = fs.readFileSync(path.join(ROOT, 'sync', 'app-floor.js'), 'utf8');
const LOCAL = ['scoreAnnotations', 'monthlyGrowthReports', 'monthlyAiReports', 'overallAiReports', 'vocalPlanReports'];

/* ---------- invented record ---------- */
const stroke = (i, n = 24) => ({version:1, id:'ink' + i, ownerId:USER, songId:'s1', scoreId:'sc1', r2Key:'u/x/score.pdf', pdfHash:'h', page:1 + (i % 3), color:'#223344', tool:'pen', width:0.004,
  points:Array.from({length:n}, (_, j) => [Math.round((i * 7 + j) % 100) / 100, Math.round((i * 3 + j * 2) % 100) / 100, 0.5]), createdAt:5000 + i, updatedAt:5000 + i});
function seed({strokes = 40, points = 24} = {}) {
  const songs = [{id:'s1', title:'연습곡 하나', show:'', created:1, updatedAt:1}];
  const practices = [0, 1, 2].map(i => ({id:'p' + i, date:'2026-12-0' + (i + 1), songId:'s1', minutes:10 + i, manualMinutes:10 + i, practiceTimeSource:'manual', created:1000 + i, updatedAt:1000 + i}));
  return {categories:[], songs, lessons:[], assignments:[], practices,
    comparisonReports:[{id:'cmp1', title:'비교 하나', updatedAt:10}],
    scoreAnnotations:Array.from({length:strokes}, (_, i) => stroke(i, points)),
    monthlyGrowthReports:[{id:'growth:2026-10', month:'2026-10', body:'시월 기록', updatedAt:20}, {id:'growth:2026-11', month:'2026-11', body:'십일월 기록', updatedAt:21}],
    monthlyAiReports:[{id:'ai:2026-10', month:'2026-10', createdDate:'2026-11-01', text:'긴 글 '.repeat(200), updatedAt:30}, {id:'ai:2026-11', month:'2026-11', createdDate:'2026-12-01', text:'또 긴 글 '.repeat(200), keep:{future:[1, 2]}, updatedAt:31}],
    overallAiReports:[{id:'overall-ai:all', createdDate:'2026-12-15', text:'전체 종합 '.repeat(300), updatedAt:40}],
    vocalPlanReports:[{id:'plan1', text:'계획 하나', updatedAt:50}],
    deleted:{scoreAnnotations:['ink-old']}, deletedAt:{scoreAnnotations:{'ink-old':{at:900, seen:800}}}};
}
const SEED = seed();
const idsOf = list => (list || []).map(x => x.id);
const allIds = data => Object.fromEntries(LOCAL.map(k => [k, idsOf(data[k])]));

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
const go = async (page, hash) => { await page.goto('/' + hash); await expect(page.locator('#vzip-boot-cover')).toHaveCount(0); await page.waitForFunction(() => window.VzipRows && (window.VzipRows.off || window.VzipRows.hydrated !== undefined)); if (hash === '#/storage') await page.locator('[data-storage-support]').evaluate(d => { d.open = true; }); };
const stored = page => page.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY);
/** One full round: the payload sync (as "지금 동기화"), then the row sync, until both are idle. */
async function sync(page) {
  await page.waitForFunction(() => window.VzipRows?.hydrated || window.VzipRows?.off);
  await page.evaluate(async () => { await window.VzipRows?.settled?.(); });
  await page.evaluate(() => { document.querySelector('#cloud-status').textContent = ''; });
  await page.locator('#cloud-upload').evaluate(b => b.click());
  await expect.poll(() => page.evaluate(() => document.querySelector('#cloud-status')?.textContent || ''), {timeout:15000}).toMatch(/✓|실패|새로 고치면/);
  await page.evaluate(async () => { await window.VzipRows?.settled?.(); await window.VzipRowSync?.run?.(); await window.VzipRows?.settled?.(); while (window.VzipRowSync?.running) await new Promise(r => setTimeout(r, 50)); });
}
const go2 = async (page, hash = '#/home') => { await go(page, hash); await page.waitForFunction(() => window.VzipRows?.hydrated); await settle(page); };
/** A real reload (going to the same address with only the hash would not load the app again). */
const reload = async page => { await page.reload(); await expect(page.locator('#vzip-boot-cover')).toHaveCount(0); await page.waitForFunction(() => window.VzipRows?.hydrated); await settle(page); };
const settle = page => page.evaluate(async () => { await window.VzipRows.settled(); await new Promise(r => setTimeout(r, 50)); await window.VzipRows.settled(); });
const memory = page => page.evaluate(kinds => Object.fromEntries(kinds.map(k => [k, (VZ.db[k] || []).map(x => x.id)])), LOCAL);
const flag = page => page.evaluate(k => localStorage.getItem(k), FLAG);
const idb = page => page.evaluate(() => new Promise((res, rej) => { const r = indexedDB.open('vocalzip_rows_v1'); r.onerror = () => rej(r.error); r.onsuccess = () => { const db = r.result; const a = db.transaction('rows').objectStore('rows').getAll(); a.onsuccess = () => { db.close(); res(a.result); }; a.onerror = () => rej(a.error); }; }));
const liveIn = (rows, kind) => rows.filter(r => r.kind === kind && !r.deleted).map(r => r.id).sort();
async function close(...devs) { for (const d of devs) { expect(d.page.__errors).toEqual([]); await d.context.close(); } }

test.beforeEach(({}, info) => { test.skip(info.project.name !== 'chromium-mobile', 'two devices are two contexts; one project is enough'); });

test('first run: the rows go to the row store, leave the stored text, and every screen still reads them in the same order', async ({browser}) => {
  const srv = makeServer(), a = await device(browser, srv, 'iphone');
  const before = JSON.stringify(SEED).length;
  await go2(a.page);
  const text = await stored(a.page);
  for (const k of LOCAL) expect(text[k], k).toEqual([]);
  // Everything else is untouched: other kinds, tombstones, and no cloud marker.
  expect(idsOf(text.practices)).toEqual(idsOf(SEED.practices));
  expect(text.comparisonReports).toEqual(SEED.comparisonReports);
  expect(text.deleted.scoreAnnotations).toEqual(['ink-old']);
  expect(text.rowsMoved).toBeUndefined();
  expect(await flag(a.page)).toBe('1');
  expect(JSON.stringify(text).length).toBeLessThan(before / 5);
  expect(await memory(a.page)).toEqual(allIds(SEED));
  expect(await a.page.evaluate(() => VZ.db.monthlyAiReports.find(r => r.id === 'ai:2026-11').keep)).toEqual({future:[1, 2]});
  expect(await a.page.evaluate(() => VZ.db.scoreAnnotations[7])).toEqual(SEED.scoreAnnotations[7]);
  const rows = await idb(a.page);
  for (const k of LOCAL) expect(liveIn(rows, k), k).toEqual(idsOf(SEED[k]).sort());
  expect(rows.find(r => r.kind === 'scoreAnnotations' && r.id === 'ink-old').deleted).toBe(true);
  // A reload: the first screen waits for the row store; nothing is missing, nothing is written back.
  await reload(a.page);
  expect(await memory(a.page)).toEqual(allIds(SEED));
  for (const k of LOCAL) expect((await stored(a.page))[k], k).toEqual([]);
  // The first screen waited for the row store: what it drew came from the joined record.
  await close(a);
});

test('add, edit and delete through VZ.change survive a reload; a deletion stays a tombstone in the text', async ({browser}) => {
  const srv = makeServer(), a = await device(browser, srv, 'iphone');
  await go2(a.page);
  expect(await a.page.evaluate(() => VZ.change(d => {
    d.monthlyAiReports.push({id:'ai:2026-12', month:'2026-12', createdDate:'2027-01-01', text:'새 리포트'});
    const at = d.overallAiReports.findIndex(r => r.id === 'overall-ai:all'); d.overallAiReports[at] = {...d.overallAiReports[at], text:'다시 받은 종합'};
    d.scoreAnnotations = d.scoreAnnotations.filter(s => s.id !== 'ink3'); d.scoreAnnotations.push({...d.scoreAnnotations[0], id:'ink-new', createdAt:9000});
    d.songs.push({id:'s2', title:'새 곡', show:'', created:3});
  }))).toBe(true);
  // Right after the save the changed rows are still in the text (the write-ahead copy) …
  const ahead = await stored(a.page);
  expect(idsOf(ahead.monthlyAiReports)).toEqual(['ai:2026-12']);
  expect(idsOf(ahead.scoreAnnotations)).toEqual(['ink-new']);
  await settle(a.page);
  // … and leave it once IndexedDB holds them.
  const text = await stored(a.page);
  for (const k of LOCAL) expect(text[k], k).toEqual([]);
  expect(text.deleted.scoreAnnotations.sort()).toEqual(['ink-old', 'ink3']);
  expect(idsOf(text.songs)).toEqual(['s1', 's2']);
  await reload(a.page);
  const m = await memory(a.page);
  expect(m.monthlyAiReports).toEqual(['ai:2026-10', 'ai:2026-11', 'ai:2026-12']);
  expect(m.scoreAnnotations).toEqual([...idsOf(SEED.scoreAnnotations).filter(id => id !== 'ink3'), 'ink-new']);
  expect(await a.page.evaluate(() => VZ.db.overallAiReports.map(r => r.text))).toEqual(['다시 받은 종합']);
  await close(a);
});

test('the cloud keeps every row: upload from a device whose text has none; a new device gets them into its row store, not its text', async ({browser}) => {
  const srv = makeServer(), a = await device(browser, srv, 'iphone');
  await go2(a.page); await sync(a.page);
  for (const k of LOCAL) expect(idsOf(srv.data.payload[k]), k).toEqual(idsOf(SEED[k]));
  expect(srv.data.payload.scoreAnnotations[7]).toEqual(SEED.scoreAnnotations[7]);
  expect(srv.data.payload.rowsMoved).toBeUndefined();
  expect([...srv.rows.keys()].filter(k => !k.startsWith('practices|'))).toEqual([]); // these kinds never go to vocal_rows
  // A second sync with nothing new writes nothing.
  const writes = srv.writes.data; await sync(a.page); expect(srv.writes.data).toBe(writes);
  // A new device: starts empty, pulls the record.
  const b = await device(browser, srv, 'ipad', {data:null});
  await go2(b.page); await sync(b.page); await settle(b.page);
  expect(await memory(b.page)).toEqual(allIds(SEED));
  const text = await stored(b.page);
  for (const k of LOCAL) expect(text[k] || [], k).toEqual([]);
  expect(await flag(b.page)).toBe('1');
  for (const k of LOCAL) expect(idsOf(srv.data.payload[k]), k).toEqual(idsOf(SEED[k]));
  // B adds and deletes; A gets both.
  await b.page.evaluate(() => VZ.change(d => { d.vocalPlanReports.push({id:'plan2', text:'아이패드에서 쓴 계획'}); d.scoreAnnotations = d.scoreAnnotations.filter(s => s.id !== 'ink5'); }));
  await settle(b.page); await sync(b.page);
  expect(idsOf(srv.data.payload.vocalPlanReports)).toEqual(['plan1', 'plan2']);
  expect(idsOf(srv.data.payload.scoreAnnotations)).not.toContain('ink5');
  await sync(a.page); await settle(a.page);
  const m = await memory(a.page);
  expect(m.vocalPlanReports).toEqual(['plan1', 'plan2']);
  expect(m.scoreAnnotations).not.toContain('ink5');
  expect(m.scoreAnnotations.length).toBe(SEED.scoreAnnotations.length - 1);
  for (const k of LOCAL) expect((await stored(a.page))[k], k).toEqual([]);
  // After a reload of both, still the same.
  await reload(a.page); await reload(b.page);
  expect(await memory(a.page)).toEqual(await memory(b.page));
  await close(a, b);
});

test('a record that fills localStorage: once the rows have left the text, saves and the upload work', async ({browser}) => {
  // Over a million characters of ink, and fillers that take the rest of localStorage (less than 100K characters stay free).
  const big = seed({strokes:150, points:600});
  const srv = makeServer(), a = await device(browser, srv, 'iphone', {data:big});
  await a.context.addInitScript(() => { if (localStorage.getItem('__filled')) return; localStorage.setItem('__filled', '1'); for (let i = 0; i < 80; i++) { try { localStorage.setItem('__filler' + i, 'x'.repeat(100000)); } catch { break; } } });
  await a.context.addInitScript(() => { window.__kept = window.__kept ?? (localStorage.getItem('vocal-zip_mvp_v1') || '').length; });
  await go2(a.page);
  expect(await a.page.evaluate(() => window.__kept)).toBeGreaterThan(1000000); // the seed really was that large
  const text = await a.page.evaluate(k => localStorage.getItem(k), KEY);
  expect(text.length).toBeLessThan(20000);
  expect(await a.page.evaluate(k => localStorage.getItem(k), FLAG)).toBe('1');
  expect(await a.page.evaluate(() => VZ.db.scoreAnnotations.length)).toBe(150);
  // A save far larger than the room that was left before: it fits now.
  expect(await a.page.evaluate(() => VZ.change(d => { d.songs.push({id:'s-big', title:'긴 메모가 있는 곡', show:'', created:8, memo:'가'.repeat(300000)}); }))).toBe(true);
  expect(await a.page.evaluate(() => VZ.change(d => { d.songs.push({id:'s-after', title:'저장되는 곡', show:'', created:9}); }))).toBe(true);
  await sync(a.page);
  expect(srv.data.payload.scoreAnnotations.length).toBe(150);
  expect(idsOf(srv.data.payload.songs)).toContain('s-after');
  await close(a);
});

test('an app that does not know (an older tab): nothing is lost or deleted; afterwards the rows leave the text again', async ({browser}) => {
  const srv = makeServer(), a = await device(browser, srv, 'iphone');
  await go2(a.page); await sync(a.page);
  // The same device opens an app from before this release (no row store at all).
  for (const f of OLD_OFF) await a.context.route('**/' + f + '*', r => r.fulfill({contentType:'application/javascript', body:'/* not in the old app */'}));
  await a.page.reload(); await expect(a.page.locator('#vzip-boot-cover')).toHaveCount(0);
  expect(await a.page.evaluate(() => !window.VzipRows)).toBe(true);
  // It cannot read the row store; its own sync brings every row back from the cloud into its text.
  await expect.poll(() => a.page.evaluate(() => VZ.db.scoreAnnotations.length), {timeout:15000}).toBe(40);
  await a.page.evaluate(() => VZ.change(d => { d.songs.push({id:'s-old', title:'옛 앱에서 넣은 곡', show:'', created:5}); }));
  await a.page.evaluate(() => { document.querySelector('#cloud-status').textContent = ''; });
  await a.page.locator('#cloud-upload').evaluate(b => b.click());
  await expect.poll(() => a.page.evaluate(() => document.querySelector('#cloud-status')?.textContent || ''), {timeout:15000}).toMatch(/✓|실패|새로 고치면/);
  // Nothing is deleted: the server still has every row and no new tombstone.
  for (const k of LOCAL) expect(idsOf(srv.data.payload[k]), k).toEqual(idsOf(SEED[k]));
  expect(srv.data.payload.deleted?.scoreAnnotations || []).toEqual(['ink-old']);
  expect(idsOf(srv.data.payload.songs)).toContain('s-old');
  // Back on the current app.
  await a.context.unrouteAll({behavior:'wait'});
  await a.context.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:STUB}));
  await a.context.route('**/r2-config.js*', r => r.fulfill({contentType:'application/javascript', body:"window.VZIP_R2_ENDPOINT='';"}));
  await a.context.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await a.context.route('**/*.supabase.co/**', r => r.abort());
  await a.context.route('**/mediabunny*', r => r.abort());
  await reload(a.page);
  expect(await memory(a.page)).toEqual(allIds(SEED));
  for (const k of LOCAL) expect((await stored(a.page))[k], k).toEqual([]);
  await close(a);
});

test('switched off (VZIP_ROWS_SPILL = false): rows are still read from the row store and the next save writes them all back', async ({browser}) => {
  const srv = makeServer(), a = await device(browser, srv, 'iphone');
  await go2(a.page);
  for (const k of LOCAL) expect((await stored(a.page))[k], k).toEqual([]);
  await a.context.addInitScript(() => { window.VZIP_ROWS_SPILL = false; });
  await reload(a.page);
  expect(await memory(a.page)).toEqual(allIds(SEED));
  await a.page.evaluate(() => VZ.change(d => { d.songs.push({id:'s3', title:'곡', show:'', created:4}); }));
  await settle(a.page);
  const text = await stored(a.page);
  for (const k of LOCAL) expect(idsOf(text[k]), k).toEqual(idsOf(SEED[k]));
  await close(a);
});

test('the row store cannot be opened: the app says so, deletes nothing, and the cloud copy fills the text again', async ({browser}) => {
  const srv = makeServer(), a = await device(browser, srv, 'iphone');
  await go2(a.page); await sync(a.page);
  for (const k of LOCAL) expect((await stored(a.page))[k], k).toEqual([]);
  // From now on IndexedDB refuses the row store (as private mode or a broken database would).
  await a.context.addInitScript(() => { const open = indexedDB.open.bind(indexedDB); indexedDB.open = (name, ...rest) => { if (String(name).startsWith('vocalzip_rows_v1')) throw new Error('row store closed for this test'); return open(name, ...rest); }; });
  await a.page.reload(); await expect(a.page.locator('#vzip-boot-cover')).toHaveCount(0);
  await expect(a.page.locator('.toast, [role="status"], [role="alert"]').filter({hasText:'기록은 지워지지 않았어요'}).first()).toBeVisible({timeout:10000});
  expect(await a.page.evaluate(() => window.VzipRows.hydrated)).toBe(false);
  await a.page.evaluate(() => VZ.change(d => { d.songs.push({id:'s-blind', title:'저장소 없이 넣은 곡', show:'', created:6}); }));
  await a.page.evaluate(() => { document.querySelector('#cloud-status').textContent = ''; });
  await a.page.locator('#cloud-upload').evaluate(b => b.click());
  await expect.poll(() => a.page.evaluate(() => document.querySelector('#cloud-status')?.textContent || ''), {timeout:15000}).toMatch(/✓|실패|새로 고치면/);
  for (const k of LOCAL) expect(idsOf(srv.data.payload[k]), k).toEqual(idsOf(SEED[k]));
  expect(srv.data.payload.deleted?.scoreAnnotations || []).toEqual(['ink-old']);
  expect(idsOf(srv.data.payload.songs)).toContain('s-blind');
  // The merge with the cloud copy put every row back into the text, so the screens have them again.
  await expect.poll(() => memory(a.page), {timeout:15000}).toEqual(allIds(SEED));
  await a.context.close();
});

test('two tabs: what one tab saves (and has taken out of the text) shows in the other without a reload', async ({browser}) => {
  const srv = makeServer(), a = await device(browser, srv, 'iphone');
  await go2(a.page);
  const second = await a.context.newPage(); const errors = []; second.on('pageerror', e => errors.push(e.message));
  await go2(second);
  await a.page.evaluate(() => VZ.change(d => { d.vocalPlanReports.push({id:'plan-tab', text:'첫 탭에서 쓴 계획'}); d.scoreAnnotations = d.scoreAnnotations.filter(s => s.id !== 'ink9'); }));
  await settle(a.page);
  expect((await stored(a.page)).vocalPlanReports).toEqual([]);
  await expect.poll(() => second.evaluate(() => VZ.db.vocalPlanReports.map(r => r.id)), {timeout:10000}).toEqual(['plan1', 'plan-tab']);
  expect(await second.evaluate(() => VZ.db.scoreAnnotations.some(s => s.id === 'ink9'))).toBe(false);
  // The second tab saves something else: the first tab's row is still there afterwards, in both.
  await second.evaluate(() => VZ.change(d => { d.songs.push({id:'s-tab', title:'둘째 탭의 곡', show:'', created:7}); }));
  await settle(second);
  await reload(a.page);
  expect(await a.page.evaluate(() => VZ.db.vocalPlanReports.map(r => r.id))).toEqual(['plan1', 'plan-tab']);
  expect(await a.page.evaluate(() => VZ.db.songs.map(r => r.id))).toContain('s-tab');
  expect(errors).toEqual([]);
  await close(a);
});
