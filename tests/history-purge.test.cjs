// T2-11: the client queue for the server history clean-up (app/history-purge-model.js). The server is a mock with the
// same contract as vzip_purge_history_entries; invented ids only. The real SQL runs in supabase/tests/history-purge.sql
// and tests/history-purge-db.test.mjs.
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../app/history-purge-model.js');

const ME = 'user-a', NOW = 1_800_000_000_000;
const db = () => ({
  journals:[{id:'journal:2026-12-02', memo:'keep'}], conditions:[], issues:[{id:'issue:y', kind:'issue'}], discoveries:[], songs:[{id:'s1'}],
  deleted:{journals:['journal:2026-12-01', 'journal:2026-12-02'], conditions:['condition:2026-12-01:pre'], issues:['issue:x', 'sol:x1'],
    discoveries:['trial:sol:x1:1', 'take:issue:x:abc'], songs:['s0'], lessons:['l0']}});

/** A server with history rows; it accepts ids tombstoned in `server` (its copy of the record), pages by `rows`. */
function mockServer({server = db(), rows = 7, fail = null} = {}) {
  const calls = [];
  const rpc = async (kind, ids, after, limit) => {
    calls.push({kind, ids:[...ids], after, limit});
    if (fail) { const f = fail(calls.length, kind); if (f) return f; }
    if (!M.KINDS.includes(kind)) return {error:{code:'22023', message:'kind'}};
    const live = new Set((server[kind] || []).map(r => r.id)), dead = new Set(server.deleted?.[kind] || []);
    const accepted = [...new Set(ids)].filter(id => dead.has(id) && !live.has(id)).sort(), skipped = [...new Set(ids)].filter(id => !accepted.includes(id)).sort();
    if (!accepted.length) return {data:{ok:true, kind, done:true, next:after, scanned:0, purged:0, accepted:[], skipped}};
    const scanned = Math.max(0, Math.min(limit, rows - after));
    return {data:{ok:true, kind, done:scanned < limit, next:after + scanned, scanned, purged:scanned, accepted, skipped}};
  };
  return {rpc, calls};
}
const queued = (s, kind) => s.items.filter(it => it.kind === kind).map(it => it.id).sort();

test('tombstones: only the four D9 kinds, only ids not live again, and never 전·후 labels', () => {
  const t = M.tombstones(db());
  assert.deepEqual(Object.keys(t), ['journals', 'conditions', 'discoveries', 'issues']);
  assert.deepEqual([...t.journals], ['journal:2026-12-01']); // 12-02 is live again (an edit won)
  assert.deepEqual([...t.discoveries], ['trial:sol:x1:1']);  // take:… is a label on a recording
  assert.deepEqual([...t.issues], ['issue:x', 'sol:x1']);
  assert.equal(M.eligible('songs', 's0'), false); assert.equal(M.eligible('lessons', 'l0'), false);
  assert.deepEqual(M.tombstones({}), {journals:new Set(), conditions:new Set(), discoveries:new Set(), issues:new Set()});
});

test('added: a new delete is noticed once; an old one is not', () => {
  const before = M.tombstones(db()), next = db();
  next.deleted.conditions.push('condition:2026-12-03:day'); next.deleted.songs.push('s9');
  assert.deepEqual(M.added(before, M.tombstones(next)), [{kind:'conditions', id:'condition:2026-12-03:day'}]);
  assert.deepEqual(M.added(M.tombstones(next), M.tombstones(next)), []);
});

test('enqueue: deduplicated, owner kept, only eligible ids, capped (oldest go first)', () => {
  const s = M.empty();
  assert.equal(M.enqueue(s, [{kind:'journals', id:'j1'}, {kind:'journals', id:'j1'}, {kind:'songs', id:'s1'}, {kind:'discoveries', id:'take:x'}, null], {owner:ME, now:NOW}), 1);
  assert.deepEqual(s.items, [{kind:'journals', id:'j1', owner:ME, at:NOW, tries:0, next:0}]);
  const many = Array.from({length:M.MAX_ITEMS + 5}, (_, i) => ({kind:'issues', id:'issue:' + i}));
  M.enqueue(s, many, {now:NOW});
  assert.equal(s.items.length, M.MAX_ITEMS); assert.equal(s.items.at(-1).id, 'issue:' + (M.MAX_ITEMS + 4));
});

test('parse: junk or another version gives an empty queue; a stored queue comes back the same', () => {
  for (const junk of [null, '', '{', '[]', '{"v":2,"items":[{"kind":"journals","id":"j"}]}', 5]) assert.deepEqual(M.parse(junk), M.empty());
  const s = M.empty(); M.enqueue(s, [{kind:'journals', id:'j1'}], {owner:ME, now:NOW}); s.done.issues = ['issue:x']; s.available = true; s.checkedAt = 9;
  assert.deepEqual(M.parse(M.serialize(s)), s);
  const odd = M.parse(JSON.stringify({v:1, items:[{kind:'songs', id:'s'}, {kind:'journals', id:''}, {kind:'journals', id:'j', tries:'x'}, {kind:'journals', id:'j'}], done:{songs:['s'], journals:[1, 'j']}}));
  assert.deepEqual(odd.items.map(i => [i.kind, i.id, i.tries]), [['journals', 'j', 0]]);
  assert.deepEqual(odd.done, {journals:['j']});
});

test('run: pages to the end, then the accepted ids leave the queue and are remembered as done', async () => {
  const s = M.empty(); M.enqueue(s, [...M.added({}, M.tombstones(db()))], {owner:ME, now:NOW});
  const {rpc, calls} = mockServer({rows:7});
  const r = await M.run(s, {rpc, owner:ME, now:NOW, page:3});
  assert.equal(r.stopped, ''); assert.equal(r.cleaned, 5); assert.equal(r.skipped, 0);
  assert.deepEqual(s.items, []);
  assert.deepEqual(s.done, {journals:['journal:2026-12-01'], conditions:['condition:2026-12-01:pre'], discoveries:['trial:sol:x1:1'], issues:['issue:x', 'sol:x1']});
  assert.equal(s.available, true);
  // Each kind: after 0, 3, 6 (7 rows, pages of 3), and only kinds of D9.
  assert.deepEqual(calls.filter(c => c.kind === 'journals').map(c => c.after), [0, 3, 6]);
  assert.ok(calls.every(c => M.KINDS.includes(c.kind) && c.limit === 3));
  assert.deepEqual(M.backlog(s, db()), []);
  // Again: nothing queued, no call.
  const again = await M.run(s, {rpc, owner:ME, now:NOW}); assert.equal(again.calls, 0);
});

test('run: ids the server does not accept yet wait, are asked again later, and are let go after a few tries', async () => {
  const s = M.empty(); M.enqueue(s, [{kind:'journals', id:'journal:2026-12-01'}, {kind:'journals', id:'journal:not-synced'}], {owner:ME, now:NOW});
  const {rpc, calls} = mockServer();
  await M.run(s, {rpc, owner:ME, now:NOW});
  assert.deepEqual(queued(s, 'journals'), ['journal:not-synced']);
  assert.equal(s.items[0].tries, 1); assert.equal(s.items[0].next, NOW + M.BACKOFF[0]);
  // Not due yet: no call.
  const n = calls.length; await M.run(s, {rpc, owner:ME, now:NOW + 1000}); assert.equal(calls.length, n);
  let t = NOW;
  for (let i = 1; i < M.MAX_TRIES; i++) { t = s.items[0]?.next ?? t; await M.run(s, {rpc, owner:ME, now:t}); }
  assert.deepEqual(s.items, []); assert.equal(calls.length, n + M.MAX_TRIES - 1);
});

test('run: no server function yet → quiet stop, queue kept as it was, marked unavailable', async () => {
  const s = M.empty(); M.enqueue(s, [{kind:'journals', id:'journal:2026-12-01'}], {owner:ME, now:NOW});
  const before = JSON.stringify(s.items);
  for (const error of [{code:'PGRST202', message:'Could not find the function public.vzip_purge_history_entries'}, {code:'42883', message:'function does not exist'}, {status:404, message:''}]) {
    const r = await M.run(s, {rpc:async () => ({error}), owner:ME, now:NOW});
    assert.equal(r.stopped, 'missing'); assert.equal(s.available, false); assert.equal(JSON.stringify(s.items), before);
  }
  const thrown = await M.run(s, {rpc:async () => { throw Object.assign(Error('offline'), {code:'fetch'}); }, owner:ME, now:NOW});
  assert.equal(thrown.stopped, 'error'); assert.equal(s.items[0].tries, 1); // a network error is a normal retry
});

test('run: an inactive session stops everything without spending tries; a server error retries only that kind', async () => {
  const s = M.empty(); M.enqueue(s, [{kind:'journals', id:'journal:2026-12-01'}, {kind:'issues', id:'issue:x'}], {owner:ME, now:NOW});
  let r = await M.run(s, {rpc:async () => ({error:{code:'42501', message:'current login session is not active'}}), owner:ME, now:NOW});
  assert.equal(r.stopped, 'session'); assert.ok(s.items.every(it => it.tries === 0));
  const {rpc, calls} = mockServer({fail:(n, kind) => kind === 'journals' ? {error:{code:'57014', message:'canceling statement due to statement timeout'}} : null});
  r = await M.run(s, {rpc, owner:ME, now:NOW});
  assert.deepEqual(queued(s, 'journals'), ['journal:2026-12-01']); assert.equal(s.items[0].tries, 1);
  assert.deepEqual(queued(s, 'issues'), []); assert.deepEqual(s.done.issues, ['issue:x']);
  assert.deepEqual([...new Set(calls.map(c => c.kind))], ['journals', 'issues']);
  // A broken answer is not taken as done.
  const t = M.empty(); M.enqueue(t, [{kind:'conditions', id:'condition:2026-12-01:pre'}], {now:NOW});
  await M.run(t, {rpc:async () => ({data:{ok:true, done:true}}), owner:ME, now:NOW});
  assert.deepEqual(queued(t, 'conditions'), ['condition:2026-12-01:pre']); assert.deepEqual(t.done, {});
  // No record on the server yet: stop and wait.
  r = await M.run(t, {rpc:async () => ({error:{code:'PT409'}}), owner:ME, now:NOW + 1e9});
  assert.equal(r.stopped, 'sync');
});

test('run: rows brought back are dropped unasked; another login’s rows are kept for it; 200 ids per call', async () => {
  const s = M.empty();
  M.enqueue(s, [{kind:'journals', id:'journal:back'}], {owner:ME, now:NOW});
  M.enqueue(s, [{kind:'journals', id:'journal:other'}], {owner:'user-b', now:NOW});
  M.enqueue(s, Array.from({length:450}, (_, i) => ({kind:'issues', id:'issue:' + i})), {now:NOW});
  const server = {issues:[], deleted:{issues:Array.from({length:450}, (_, i) => 'issue:' + i)}};
  const {rpc, calls} = mockServer({server, rows:1});
  const r = await M.run(s, {rpc, owner:ME, now:NOW, isDeleted:(kind, id) => id !== 'journal:back'});
  assert.deepEqual(calls.map(c => [c.kind, c.ids.length]), [['issues', 200], ['issues', 200], ['issues', 50]]);
  assert.equal(r.cleaned, 450);
  assert.deepEqual(s.items.map(it => [it.id, it.owner]), [['journal:other', 'user-b']]);
  assert.equal(M.pendingCount(s, ME), 0); assert.equal(M.pendingCount(s, 'user-b'), 1);
});

test('run: a call budget stops between pages and keeps the queue untouched for the next run', async () => {
  const s = M.empty(); M.enqueue(s, [{kind:'journals', id:'journal:2026-12-01'}], {now:NOW});
  const {rpc} = mockServer({rows:1000});
  const r = await M.run(s, {rpc, owner:ME, now:NOW, maxCalls:3, page:10});
  assert.equal(r.stopped, 'budget'); assert.deepEqual(queued(s, 'journals'), ['journal:2026-12-01']); assert.equal(s.items[0].tries, 0);
  assert.equal(M.nextAt(s, ME), 0); assert.equal(M.nextAt(M.empty(), ME), Infinity);
});

test('backlog: the catch-up lists tombstoned ids that are neither queued nor done', () => {
  const s = M.empty();
  assert.deepEqual(M.backlog(s, db()).map(e => e.id), ['journal:2026-12-01', 'condition:2026-12-01:pre', 'trial:sol:x1:1', 'issue:x', 'sol:x1']);
  M.enqueue(s, [{kind:'issues', id:'issue:x'}], {now:NOW}); s.done.journals = ['journal:2026-12-01'];
  assert.deepEqual(M.backlog(s, db()).map(e => e.id), ['condition:2026-12-01:pre', 'trial:sol:x1:1', 'sol:x1']);
});

test('classify: the server answers the app can tell apart', () => {
  assert.equal(M.classify({code:'PGRST202'}), 'missing');
  assert.equal(M.classify({code:'42501'}), 'session'); assert.equal(M.classify({status:401}), 'session');
  assert.equal(M.classify({code:'PT409'}), 'sync');
  assert.equal(M.classify({code:'22023'}), 'error'); assert.equal(M.classify(null), 'error');
});
