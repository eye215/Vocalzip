// T1-10 최소 앱 버전 (D4): the shipped cloud-sync.js + sync/app-floor.js + data-merge.js, run against a fake PostgREST
// row (same approach as cloud-sync.test.cjs). Fake data only; nothing leaves the process.
// Protection cases (owner request 2026-11-30):
//  (a) payload edits made while blocked stay on the device, are never uploaded while blocked, and after the update
//      merge and upload with tombstones respected (both directions);
//  (b) drafts and (c) pending upload journals in localStorage are untouched by a blocked sync (browser side:
//      tests/app-floor.spec.cjs also covers the lesson draft, a new recording and the file upload);
//  (e) warn-only (kill switch: flag, payload mode, device key) uploads as usual.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const F = require('../sync/app-floor.js');
const KEY = 'vocal-zip_mvp_v1';
const base = () => ({categories:[], songs:[], lessons:[], assignments:[], practices:[]});
const copy = x => x == null ? x : JSON.parse(JSON.stringify(x));

/* ---------- model ---------- */
test('floorOf reads a number, {planner, at} and any other numeric area; garbage reads as no floor', () => {
  assert.equal(F.CLIENT_LEVEL, 2); // 2 since 앱 기록 줄이기 (2026-12-06): the floors below are one above it
  assert.equal(F.floorOf(null), 0); assert.equal(F.floorOf({}), 0); assert.equal(F.floorOf(base()), 0);
  assert.equal(F.floorOf({appFloor:2}), 2); assert.equal(F.floorOf({appFloor:'3'}), 3);
  assert.equal(F.floorOf({appFloor:{planner:2, at:1764000000000}}), 2);
  assert.equal(F.floorOf({appFloor:{planner:1, lessons:3, at:9e12, mode:'warn'}}), 3);
  for (const bad of [[], 'x', -1, {planner:'?'}, {at:5}, true]) assert.equal(F.floorOf({appFloor:bad}), 0, JSON.stringify(bad));
});
test('decide: blocks only above this level; warn-only never blocks', () => {
  assert.equal(F.decide({floor:0}).state, 'ok');
  assert.equal(F.decide({floor:1}).state, 'ok');
  assert.equal(F.decide({floor:2}).state, 'ok');
  assert.equal(F.decide({floor:3}).state, 'block');
  assert.equal(F.decide({floor:3, warn:true}).state, 'warn');
  assert.equal(F.decide({floor:3, level:3}).state, 'ok');
  assert.equal(F.decide({floor:2, level:1}).state, 'block'); // an app before 앱 기록 줄이기 under appFloor.rows = 2
});
test('check remembers the floor it saw (for the banner before the next read) and forgets it when the cloud has none', () => {
  const m = new Map(), storage = {getItem:k => m.get(k) ?? null, setItem:(k, v) => m.set(k, String(v)), removeItem:k => m.delete(k)};
  assert.equal(F.check(undefined, {storage}).state, 'ok');
  assert.equal(F.check({appFloor:{planner:3}}, {storage}).state, 'block');
  assert.equal(F.check(undefined, {storage}).state, 'block');
  assert.equal(F.check({appFloor:{planner:3}}, {storage, flag:'warn'}).state, 'warn');
  assert.equal(F.check({appFloor:{planner:3, mode:'warn'}}, {storage}).state, 'warn');
  m.set(F.MODE_KEY, 'warn'); assert.equal(F.check(undefined, {storage}).state, 'warn'); m.delete(F.MODE_KEY);
  assert.equal(F.check(base(), {storage}).state, 'ok');
  assert.equal(m.has(F.SEEN_KEY), false);
});

/* ---------- the shipped sync against a fake server ---------- */
class Server {
  constructor(row) { this.row = copy(row); this.writes = []; this.reads = 0; }
  client() {
    const server = this;
    return {
      auth:{getUser:async () => ({data:{user:{id:'A', email:'a@test.invalid'}}}), onAuthStateChange:() => ({}), getSession:async () => ({data:{session:{access_token:'fake'}}})},
      rpc:async name => ({data:name === 'vzip_register_session' ? {status:'active', current_session:'s1'} : true, error:null}),
      from(table) {
        const q = {table, filters:{}, method:'read'}, chain = {};
        for (const m of ['select', 'order', 'range', 'in', 'maybeSingle']) chain[m] = () => chain;
        chain.eq = chain.is = (k, v) => { q.filters[k] = v; return chain; };
        for (const m of ['upsert', 'insert', 'update', 'delete']) chain[m] = (body, options) => { Object.assign(q, {method:m, body, options}); return chain; };
        chain.then = (resolve, reject) => server.run(q).then(resolve, reject);
        return chain;
      }, storage:{from:() => ({})}
    };
  }
  async run(q) {
    if (q.table !== 'vocal_data') { if (q.method !== 'read') this.writes.push(copy(q)); return {data:[], error:null}; }
    if (q.method === 'read') { this.reads++; return {data:copy(this.row), error:null}; }
    this.writes.push(copy(q));
    if (q.method === 'update') {
      if (!this.row || q.filters.updated_at !== this.row.updated_at) return {data:[], error:null};
      this.row = copy(q.body); return {data:[{user_id:'A'}], error:null};
    }
    if (this.row && q.options?.ignoreDuplicates) return {data:[], error:null};
    this.row = copy({payload:q.body.payload, updated_at:q.body.updated_at}); return {data:[{user_id:'A'}], error:null};
  }
}
const memory = () => { const m = new Map(); return {map:m, getItem:k => m.get(k) ?? null, setItem:(k, v) => m.set(k, String(v)), removeItem:k => m.delete(k), key:i => [...m.keys()][i] ?? null, get length() { return m.size; }}; };
/** One app start on a device. `store` survives between starts (the device's localStorage); `level` is the app version
 * the start loads (the shipped app-floor.js with its CLIENT_LEVEL raised = the updated app). */
function start(server, store, {level = F.CLIENT_LEVEL, mode, guard = true} = {}) {
  const listeners = new Map(), elements = new Map();
  const element = k => { if (!elements.has(k)) elements.set(k, {textContent:'', hidden:false, value:'', dataset:{}, classList:{toggle() {}, contains() { return false; }}, remove() {}, appendChild() {}, insertAdjacentHTML() {}, querySelector:s => element(s), querySelectorAll:() => []}); return elements.get(k); };
  const on = (type, fn) => { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); };
  const window = {localStorage:store, VZIP_DEVICE_SESSIONS_ENABLED:true, VZIP_SNAPSHOT_REVISION_ENABLED:false, VZIP_APP_FLOOR_MODE:mode,
    VzipAccountScope:{owner:'A', storage:store, mediaDb:() => 'test-only', canImportLegacy:() => false},
    supabase:{createClient:() => server.client()}, addEventListener:on, dispatchEvent:e => { for (const fn of listeners.get(e.type) || []) fn(e); }};
  const document = {querySelector:element, querySelectorAll:() => [], getElementById:id => element('#' + id), createElement:() => ({querySelector:element, querySelectorAll:() => [], dataset:{}, appendChild() {}}), head:{appendChild() {}}, body:{appendChild() {}, classList:{toggle() {}}}, addEventListener:on};
  const context = vm.createContext({...window, window, document, localStorage:store, Date, navigator:{userAgent:'test', maxTouchPoints:0, locks:{request:async (n, o, work) => work({})}}, matchMedia:() => ({matches:false}),
    location:{href:'https://test.invalid/', reload() {}, origin:'https://test.invalid', pathname:'/'}, URL, TextEncoder, AbortController, atob, fetch:async () => { throw Error('Unexpected REST transport'); },
    structuredClone, crypto:require('node:crypto').webcrypto, CustomEvent:class { constructor(type, init) { this.type = type; this.detail = init?.detail; } }, Event:class { constructor(type) { this.type = type; } },
    setTimeout:(f, ms) => setTimeout(f, Math.min(ms, 10)), clearTimeout, setInterval() {}});
  vm.runInContext(read('data-merge.js'), context); window.VzipDataMerge = context.VzipDataMerge;
  if (guard) { vm.runInContext(read('sync/app-floor.js').replace(/const CLIENT_LEVEL = \d+;/, 'const CLIENT_LEVEL = ' + level + ';'), context); window.VzipAppFloor = context.VzipAppFloor; }
  vm.runInContext(read('cloud-sync.js'), context);
  return {status:() => element('#cloud-status').textContent, sync:() => element('#cloud-upload').onclick(), data:() => JSON.parse(store.getItem(KEY)),
    edit(mutate) { const d = JSON.parse(store.getItem(KEY)); mutate(d); store.setItem(KEY, JSON.stringify(d)); store.setItem('vzip_account_dirty', '1'); window.dispatchEvent(new CustomEvent('vzip:data-changed', {detail:{source:'v6'}})); }};
}
async function until(fn, what) { for (let n = 0; n < 600; n++) { if (fn()) return; await new Promise(r => setTimeout(r, 5)); } throw Error('Timed out: ' + what); }
const payloadWrites = s => s.writes.filter(w => w.table === 'vocal_data').length;
// The cloud copy written by a newer app: a song the newer app deleted (tombstone), a planner journal it deleted, and the floor.
const newerCloud = () => ({payload:{...base(), songs:[{id:'shared', title:'On My Own', updatedAt:10}, {id:'cloud-only', title:'Stars', updatedAt:10}],
  journals:[], deleted:{songs:['deleted-on-new'], journals:['journal:2026-11-24']}, deletedAt:{journals:{'journal:2026-11-24':{at:20, seen:10}}},
  appFloor:{planner:3, at:20}}, updated_at:'2026-11-30T00:00:00.000Z'});
const deviceSeed = () => ({...base(), songs:[{id:'shared', title:'On My Own', updatedAt:10}, {id:'deleted-on-new', title:'지운 곡', updatedAt:5}],
  journals:[{id:'journal:2026-11-24', text:'예전 일지', updatedAt:10}]});

test('(a) blocked: 0 payload uploads, local edits kept as they are, dirty mark kept; (c) pending upload journal untouched', async () => {
  const server = new Server(newerCloud()), store = memory();
  store.setItem(KEY, JSON.stringify(deviceSeed())); store.setItem('vzip_account_dirty', '1'); store.setItem('vzip_cloud_linked_user', 'A');
  const pending = JSON.stringify([{id:'rec-1', owner:'A', paths:['A/rec-1.part0']}]);
  store.setItem('vzip_pending_media_parts_v1', pending);
  store.setItem('vzip_field_draft_v1:A:lesson%3AL1:feedback', JSON.stringify({v:1, owner:'A', text:'쓰는 중', base:'', at:1}));
  const old = start(server, store);
  await until(() => old.status().includes('새로 고치면'), 'blocked message');
  const before = store.getItem(KEY);
  // Edits while blocked: a new practice, a removed song (tombstone made by core.js), a changed title.
  old.edit(d => { d.practices.push({id:'p-blocked', date:'2026-11-30', minutes:20, updatedAt:100}); d.songs = d.songs.filter(s => s.id !== 'shared'); d.deleted = {...d.deleted, songs:['shared']}; });
  for (let i = 0; i < 3; i++) { await old.sync(); }
  await until(() => server.reads >= 4, 'reads');
  assert.equal(payloadWrites(server), 0, 'no payload upload while blocked');
  assert.equal(server.writes.length, 0, 'no write of any kind from a blocked sync');
  const local = old.data();
  assert.deepEqual(local.practices.map(p => p.id), ['p-blocked']);
  assert.deepEqual(local.deleted.songs, ['shared']);
  assert.ok(local.songs.some(s => s.id === 'deleted-on-new'), 'the older merge() was not applied to the device copy');
  assert.equal(local.appFloor, undefined, 'nothing from the cloud copy was written into the device copy');
  assert.notEqual(store.getItem(KEY), before); // only the person's own edit changed it
  assert.equal(store.getItem('vzip_account_dirty'), '1');
  assert.equal(store.getItem('vzip_pending_media_parts_v1'), pending);
  assert.ok(store.getItem('vzip_field_draft_v1:A:lesson%3AL1:feedback'));
  assert.equal(store.getItem(F.SEEN_KEY), '3');
  assert.equal(server.row.payload.songs.length, 2, 'the cloud copy is as the newer app left it');

  // (a) after the update: the same device storage, the newer app. Local edits merge, tombstones hold both ways.
  const updated = start(server, store, {level:3});
  await until(() => updated.status().startsWith('✓'), 'synced after update');
  assert.ok(payloadWrites(server) >= 1);
  const cloud = server.row.payload;
  assert.deepEqual(cloud.practices.map(p => p.id), ['p-blocked'], 'the blocked edit reached the cloud');
  assert.deepEqual(cloud.songs.map(s => s.id), ['cloud-only'], 'shared deleted here, deleted-on-new deleted on the newer app');
  assert.deepEqual([...cloud.deleted.songs].sort(), ['deleted-on-new', 'shared']);
  assert.deepEqual(cloud.journals, [], 'the planner tombstone wins over the old local journal');
  assert.deepEqual(cloud.deleted.journals, ['journal:2026-11-24']);
  assert.deepEqual(cloud.appFloor, {planner:3, at:20}, 'the floor stays');
  assert.deepEqual(updated.data().practices.map(p => p.id), ['p-blocked']);
  assert.equal(store.getItem('vzip_account_dirty'), null);
  assert.equal(store.getItem('vzip_pending_media_parts_v1'), pending);
});

test('E2E-20 control: without the guard an old app would drop the planner tombstone; the guard makes 0 uploads instead', async () => {
  // The app before the registration release: data-merge without the five planner collections, no app-floor.js.
  const oldMerge = read('data-merge.js').replace(/,\s*\/\/ Planner collections[\s\S]*?'issues'\];/, '];');
  assert.ok(!/'journals'/.test(oldMerge.slice(0, oldMerge.indexOf('EDIT_BEATS_DELETE'))));
  const ctx = vm.createContext({}); vm.runInContext(oldMerge, ctx);
  const merged = ctx.VzipDataMerge.merge(deviceSeed(), newerCloud().payload).data;
  assert.equal(merged.deleted.journals, undefined, 'risk reproduced: the old merge loses deleted.journals');
  assert.deepEqual(merged.journals.map(j => j.id), ['journal:2026-11-24'], 'risk reproduced: the deleted journal comes back');
  // The same device on this release: blocked, nothing sent.
  const server = new Server(newerCloud()), store = memory();
  store.setItem(KEY, JSON.stringify(deviceSeed())); store.setItem('vzip_account_dirty', '1'); store.setItem('vzip_cloud_linked_user', 'A');
  const d = start(server, store);
  await until(() => d.status().includes('새로 고치면'), 'blocked');
  assert.equal(payloadWrites(server), 0);
  assert.deepEqual(server.row.payload.deleted.journals, ['journal:2026-11-24']);
});

for (const [name, opts, seed] of [
  ['flag VZIP_APP_FLOOR_MODE=warn', {mode:'warn'}, null],
  ['payload appFloor.mode=warn', {}, 'payload'],
  ['device key vzip_app_floor_mode_v1=warn', {}, 'device']
]) test('(e) warn-only (' + name + '): uploads as usual and merges', async () => {
  const row = newerCloud(); if (seed === 'payload') row.payload.appFloor.mode = 'warn';
  const server = new Server(row), store = memory();
  store.setItem(KEY, JSON.stringify({...deviceSeed(), practices:[{id:'p-warn', minutes:5, updatedAt:50}]})); store.setItem('vzip_account_dirty', '1'); store.setItem('vzip_cloud_linked_user', 'A');
  if (seed === 'device') store.setItem(F.MODE_KEY, 'warn');
  const d = start(server, store, opts);
  await until(() => d.status().startsWith('✓'), 'synced in warn mode');
  assert.ok(payloadWrites(server) >= 1);
  assert.deepEqual(server.row.payload.practices.map(p => p.id), ['p-warn']);
  assert.deepEqual(server.row.payload.deleted.journals, ['journal:2026-11-24'], 'this release knows the planner tombstone');
});

test('no floor, or a floor at this level: sync is unchanged', async () => {
  for (const floor of [undefined, 1]) {
    const row = newerCloud(); if (floor === undefined) delete row.payload.appFloor; else row.payload.appFloor = {planner:floor, at:1};
    const server = new Server(row), store = memory();
    store.setItem(KEY, JSON.stringify({...deviceSeed(), practices:[{id:'p-new', minutes:5, updatedAt:50}]})); store.setItem('vzip_account_dirty', '1'); store.setItem('vzip_cloud_linked_user', 'A');
    const d = start(server, store);
    await until(() => d.status().startsWith('✓'), 'synced');
    assert.equal(payloadWrites(server), 1, String(floor));
    assert.deepEqual(server.row.payload.practices.map(p => p.id), ['p-new']);
  }
});

test('a floor raised between two syncs stops the next one; the floor read first is remembered for the banner', async () => {
  const row = newerCloud(); delete row.payload.appFloor;
  const server = new Server(row), store = memory();
  store.setItem(KEY, JSON.stringify(deviceSeed())); store.setItem('vzip_account_dirty', '1'); store.setItem('vzip_cloud_linked_user', 'A');
  const d = start(server, store);
  await until(() => d.status().startsWith('✓'), 'first sync');
  const writes = payloadWrites(server);
  server.row.payload.appFloor = {planner:3, at:30}; server.row.updated_at = '2026-11-30T01:00:00.000Z';
  d.edit(x => { x.practices.push({id:'after-raise', minutes:3, updatedAt:200}); });
  await d.sync();
  await until(() => d.status().includes('새로 고치면'), 'blocked');
  assert.equal(payloadWrites(server), writes);
  assert.ok(d.data().practices.some(p => p.id === 'after-raise'));
  assert.equal(store.getItem(F.SEEN_KEY), '3');
});
