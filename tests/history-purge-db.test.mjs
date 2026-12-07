// T2-11 end to end: the app's queue (app/history-purge-model.js) against the real SQL function in a disposable local
// PostgreSQL. Never connects to an operating database; invented accounts and text only.
import {test as base, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import pg from 'pg';
import need from './helpers/prerequisites.cjs';
const require = createRequire(import.meta.url);
const M = require('../app/history-purge-model.js');
const url = process.env.VZ_HISTORY_PURGE_TEST_DB;
const skip = need.nodeSkip(!!url, 'needs a fresh disposable local PostgreSQL: set VZ_HISTORY_PURGE_TEST_DB=postgres://…@localhost:5432/… (see .github/workflows/history-purge-db-check.yml).');
if (!skip && !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) throw Error('Disposable local PostgreSQL is required');
const test = skip ? name => base(name, {skip}, () => {}) : base;
const db = skip ? null : new pg.Client({connectionString:url}); if (db) await db.connect();
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';
const json = x => JSON.stringify(x), migration = 'supabase/migrations/20261206_planner_permanent_delete.sql';
const record = () => ({songs:[{id:'s1', title:'keep song'}], practices:[{id:'p1', minutes:12}], lessons:[{id:'l1', feedback:'keep lesson'}],
  journals:[{id:'journal:2026-12-01', memo:'private journal words'}, {id:'journal:2026-12-02', memo:'keep journal'}],
  conditions:[{id:'condition:2026-12-01:pre', memo:'private condition words'}],
  issues:[{id:'issue:x', kind:'issue', title:'private problem words'}, {id:'sol:x1', kind:'solution', issueId:'issue:x', text:'private solution words'}],
  discoveries:[{id:'trial:sol:x1:1', kind:'trial', target:'sol:x1', result:'works', note:'private trial words'}], deleted:{}});
const PRIVATE = /private (journal|condition|problem|solution|trial) words/;

async function admin(c = db) { await c.query('reset role'); }
async function as(id, c = db, active = 'yes') {
  await admin(c); await c.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.fixture_active',$2,false)", [id, active]);
  await c.query('set role authenticated');
}
/** The app's rpc (cloud-sync.js window.vzipCloudHistoryPurge) over a plain connection signed in as `id`. */
const rpcFor = c => async (kind, ids, after, limit) => {
  try { return {data:(await c.query('select public.vzip_purge_history_entries($1,$2,$3,$4) x', [kind, ids, after, limit])).rows[0].x}; }
  catch (e) { return {error:{code:e.code, message:e.message}}; }
};
/** Save the app record as the app does (the history trigger keeps a copy of every version). */
async function save(id, payload) {
  await as(id);
  await db.query('insert into public.vocal_data(user_id,payload) values($1,$2) on conflict(user_id) do update set payload=excluded.payload,updated_at=clock_timestamp()', [id, json(payload)]);
}
/** The app's delete: rows leave the list and their ids become tombstones (app/core.js stampedText). */
function remove(payload, kind, ids) {
  payload[kind] = payload[kind].filter(r => !ids.includes(r.id));
  payload.deleted[kind] = [...new Set([...(payload.deleted[kind] || []), ...ids])];
  return payload;
}
async function history(id) { await admin(); return (await db.query("select id,data,xmin::text x from public.vocal_history where user_id=$1 and source='vocal_data' order by id", [id])).rows; }

before(async () => {
  if (skip) return;
  // Roles are cluster-wide: tolerate a cluster that already has them.
  const setup = (await readFile('billing/tests/sql-setup.sql', 'utf8')).replace(/create role (\w+) nologin;/g, (_, role) => 'do $$ begin create role ' + role + ' nologin; exception when duplicate_object then null; end $$;');
  await db.query(setup);
  await db.query(await readFile('supabase/tests/app-tables.sql', 'utf8'));
  await db.query(await readFile('billing/migrations/20261104_billing_cloud.sql', 'utf8'));
  await db.query(await readFile('supabase/migrations/20261106_keep_history.sql', 'utf8'));
  await db.query(`create function public.vzip_session_read_allowed() returns boolean language sql stable as
   $$ select auth.uid() is not null and coalesce(current_setting('request.fixture_active',true),'')='yes' $$;
  create function public.vzip_assert_session() returns void language plpgsql as $$
  begin if not public.vzip_session_read_allowed() then raise exception 'inactive session' using errcode='42501';end if;end;$$;
  grant execute on function public.vzip_assert_session() to authenticated;`);
  // The lesson-delete migration is on the operating database too: its history trigger must not get in the way.
  await db.query(await readFile('supabase/migrations/20261114_permanent_lesson_delete.sql', 'utf8'));
});
after(async () => { await db?.end(); });

test('before the migration: the queue stops quietly and keeps every id', async () => {
  await save(A, record()); await save(A, remove(record(), 'journals', ['journal:2026-12-01']));
  const s = M.empty(); M.enqueue(s, M.added({}, M.tombstones(remove(record(), 'journals', ['journal:2026-12-01']))), {owner:A});
  await as(A); const r = await M.run(s, {rpc:rpcFor(db), owner:A});
  assert.equal(r.stopped, 'missing'); assert.equal(s.available, false); assert.deepEqual(s.items.map(i => i.id), ['journal:2026-12-01']);
  await admin(); const m = await readFile(migration, 'utf8'); await db.query(m); await db.query(m);
});

test('a delete in the app: the queue cleans every history copy of that account, and nothing else', async () => {
  // A and B both had the same words; A deletes. Several versions are in the history (one per save).
  let a = record(); for (let i = 0; i < 4; i++) { a.songs[0].title = 'keep song ' + i; await save(A, a); }
  await save(B, record());
  a = remove(remove(remove(a, 'conditions', ['condition:2026-12-01:pre']), 'issues', ['issue:x', 'sol:x1']), 'discoveries', ['trial:sol:x1:1']);
  a = remove(a, 'journals', ['journal:2026-12-01']);
  await save(A, a);
  await admin(); const appBefore = (await db.query('select payload::text p,updated_at from public.vocal_data order by user_id')).rows;
  const hA = await history(A), hB = await history(B);
  assert.ok(hA.filter(r => PRIVATE.test(json(r.data))).length >= 5);
  const s = M.empty(); M.enqueue(s, M.backlog(s, a), {owner:A});
  await as(A); const r = await M.run(s, {rpc:rpcFor(db), owner:A, page:2, isDeleted:(k, id) => M.tombstones(a)[k].has(id)});
  assert.equal(r.stopped, ''); assert.equal(r.cleaned, 5); assert.deepEqual(s.items, []);
  const after = await history(A);
  assert.equal(after.length, hA.length);
  assert.equal(after.filter(row => PRIVATE.test(json(row.data))).length, 0);
  for (const [i, row] of after.entries()) {
    const was = hA[i].data;
    for (const k of Object.keys(was.payload)) if (!M.KINDS.includes(k)) assert.deepEqual(row.data.payload[k], was.payload[k], k);
    assert.deepEqual(row.data.payload.deleted, was.payload.deleted); // tombstones kept
    if (was.payload.journals?.some(j => j.id === 'journal:2026-12-02')) assert.ok(row.data.payload.journals.some(j => j.id === 'journal:2026-12-02'));
  }
  assert.deepEqual((await history(B)).map(row => row.data), hB.map(row => row.data));
  assert.deepEqual((await db.query('select payload::text p,updated_at from public.vocal_data order by user_id')).rows, appBefore);
  // Again (another device asks too): no history row is written.
  const xmins = (await history(A)).map(row => row.x);
  const t = M.empty(); M.enqueue(t, [{kind:'journals', id:'journal:2026-12-01'}, {kind:'issues', id:'issue:x'}], {owner:A});
  await as(A); const again = await M.run(t, {rpc:rpcFor(db), owner:A});
  assert.equal(again.purged, 0); assert.deepEqual((await history(A)).map(row => row.x), xmins);
});

test('ids not deleted on the server wait; another account cannot clean what it never deleted', async () => {
  const s = M.empty(); M.enqueue(s, [{kind:'journals', id:'journal:2026-12-02'}, {kind:'journals', id:'journal:2026-12-01'}], {owner:B});
  const hB = await history(B);
  await as(B); const r = await M.run(s, {rpc:rpcFor(db), owner:B});
  assert.equal(r.cleaned, 0); assert.equal(r.skipped, 2); assert.ok(s.items.every(i => i.tries === 1));
  assert.deepEqual((await history(B)).map(row => row.x), hB.map(row => row.x));
  await as(B, db, 'no'); const off = await M.run(M.parse(M.serialize(s)), {rpc:rpcFor(db), owner:B, now:Date.now() + 1e9});
  assert.equal(off.stopped, 'session');
});

test('locking: a purge in progress never blocks the app saving its record, and two devices purging do not deadlock', async () => {
  let a = record(); a.deleted = {}; await save(A, a);
  a = remove(a, 'conditions', ['condition:2026-12-01:pre']); await save(A, a);
  const one = new pg.Client({connectionString:url}), two = new pg.Client({connectionString:url});
  await one.connect(); await two.connect();
  try {
    for (const c of [one, two]) { await as(A, c); await c.query("set statement_timeout='5s'"); }
    await one.query('begin');
    const first = await rpcFor(one)('conditions', ['condition:2026-12-01:pre'], 0, 200);
    assert.ok(first.data.purged >= 1);
    // While `one` holds its row locks, the app saves again: not blocked (vocal_data is only read by the purge).
    a.songs[0].title = 'saved during purge';
    await two.query('update public.vocal_data set payload=$1,updated_at=clock_timestamp() where user_id=$2', [json(a), A]);
    // A second device's purge waits for the first and then finds nothing more.
    const second = rpcFor(two)('conditions', ['condition:2026-12-01:pre'], 0, 200);
    await new Promise(r => setTimeout(r, 100));
    await one.query('commit');
    const r2 = await second; assert.equal(r2.error, undefined); assert.equal(r2.data.purged, 0);
  } finally { await one.query('rollback').catch(() => {}); await one.end(); await two.end(); }
  assert.equal((await history(A)).filter(row => /private condition words/.test(json(row.data))).length, 0);
});
