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
  assert.ok(calls.every(c => M.KINDS.includes(c.kind)));
  // 3 good pages at 3 → 6 for the next kind, and the size that worked is remembered.
  assert.deepEqual(calls.filter(c => c.kind === 'journals').map(c => c.limit), [3, 3, 3]);
  assert.deepEqual(calls.map(c => [c.kind[0], c.limit]), [['j', 3], ['j', 3], ['j', 3], ['c', 6], ['c', 6], ['d', 6], ['d', 12], ['i', 12]]);
  assert.equal(s.page, 12); assert.equal(r.limit, 12);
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
  const {rpc, calls} = mockServer({fail:(n, kind) => kind === 'journals' ? {error:{code:'XX000', message:'internal error'}} : null});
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

/** A server where a page of more than `fits` copies times out (the owner's ~2.8 MB record: 50 copies ≈ 140 MB). */
function slowServer({rows = 40, fits = 4, error = {code:'57014', message:'canceling statement due to statement timeout'}} = {}) {
  const {rpc:base, calls} = mockServer({rows});
  const rpc = async (kind, ids, after, limit) => {
    if (limit > fits(after)) { calls.push({kind, ids:[...ids], after, limit, timeout:true}); return {error}; }
    return base(kind, ids, after, limit);
  };
  return {rpc, calls};
}
const one = () => { const s = M.empty(); M.enqueue(s, [{kind:'journals', id:'journal:2026-12-01'}], {owner:ME, now:NOW}); return s; };

test('adaptive pages: starts at 10; a timeout halves the size and retries the same page, then the pass goes on to the end', async () => {
  assert.equal(M.empty().page, 10);
  const s = one(), {rpc, calls} = slowServer({rows:12, fits:() => 4});
  const r = await M.run(s, {rpc, owner:ME, now:NOW});
  assert.equal(r.stopped, ''); assert.equal(r.cleaned, 1); assert.deepEqual(s.items, []);
  // 10 ✗ → 5 ✗ → 2 ✓ (same after 0) … every page after a timeout starts where the timed-out one did.
  assert.deepEqual(calls.slice(0, 3).map(c => [c.after, c.limit, !!c.timeout]), [[0, 10, true], [0, 5, true], [0, 2, false]]);
  const good = calls.filter(c => !c.timeout);
  for (let i = 1; i < good.length; i++) assert.equal(good[i].after, good[i - 1].after + good[i - 1].limit);
  assert.equal(good.at(-1).after + good.at(-1).limit >= 12, true);
  assert.ok(calls.every(c => c.limit <= 4 || c.timeout));
  assert.ok(s.page >= 1 && s.page <= 4); assert.equal(s.resume, null);
  // The other timeout shapes halve too: PostgREST 504 / 500 with "statement timeout", and an aborted fetch.
  for (const error of [{status:504, message:'Gateway Timeout'}, {status:500, code:'', message:'upstream statement timeout'}, Object.assign(Error('The operation was aborted.'), {name:'AbortError'})]) {
    assert.equal(M.classify(error), 'timeout');
    const t = one(), srv = slowServer({rows:3, fits:() => 5, error});
    assert.equal((await M.run(t, {rpc:srv.rpc, owner:ME, now:NOW})).stopped, '');
    assert.deepEqual(srv.calls.map(c => c.limit), [10, 5]);
  }
});

test('adaptive pages: after 3 good pages the size doubles back, up to 50, and the last good size is kept in the queue', async () => {
  const s = one(); s.page = 2;
  const {rpc, calls} = mockServer({rows:400});
  await M.run(s, {rpc, owner:ME, now:NOW});
  assert.deepEqual(calls.map(c => c.limit), [2, 2, 2, 4, 4, 4, 8, 8, 8, 16, 16, 16, 32, 32, 32, 50, 50, 50, 50, 50]);
  assert.equal(s.page, 50);
  const back = M.parse(M.serialize(s)); assert.equal(back.page, 50);
  for (const bad of [0, 51, 2.5, 'x', null]) assert.equal(M.parse(JSON.stringify({...s, page:bad})).page, 10);
  // A size that times out after growing comes back down, and the queue remembers the smaller one.
  const t = one(); t.page = 4;
  const slow = slowServer({rows:100, fits:() => 6});
  await M.run(t, {rpc:slow.rpc, owner:ME, now:NOW});
  assert.deepEqual(slow.calls.slice(0, 5).map(c => [c.limit, !!c.timeout]), [[4, false], [4, false], [4, false], [8, true], [4, false]]);
  assert.equal(t.page, 4); assert.deepEqual(t.items, []);
});

test('adaptive pages: a timeout even at 1 stops the run, keeps the queue and the resume point, and backs off like a skipped id', async () => {
  // More than 5 copies at once is too much, and copy 6 is too big even alone (for now).
  const s = one(), {rpc, calls} = slowServer({rows:20, fits:after => Math.min(5, 6 - after)});
  const saved = [];
  const r = await M.run(s, {rpc, owner:ME, now:NOW, onPage:x => saved.push(M.serialize(x))});
  assert.equal(r.stopped, 'timeout'); assert.equal(r.cleaned, 0); assert.equal(r.limit, 1);
  assert.deepEqual(calls.map(c => [c.after, c.limit, !!c.timeout]), [[0, 10, true], [0, 5, false], [5, 5, true], [5, 2, true], [5, 1, false], [6, 1, true]]);
  assert.deepEqual(s.items.map(i => [i.id, i.tries, i.next]), [['journal:2026-12-01', 1, NOW + M.BACKOFF[0]]]);
  assert.equal(s.page, 1); assert.deepEqual(s.resume, {kind:'journals', ids:['journal:2026-12-01'], after:6});
  assert.ok(saved.length >= 2); assert.deepEqual(M.parse(saved.at(-1)).resume, s.resume); // kept as it went
  // Next opening: not due yet → nothing; when due, it goes on from copy 6 (not from 0) with the remembered size.
  const n = calls.length; await M.run(s, {rpc, owner:ME, now:NOW + 1}); assert.equal(calls.length, n);
  const fast = mockServer({rows:20});
  const again = await M.run(M.parse(M.serialize(s)), {rpc:fast.rpc, owner:ME, now:NOW + M.BACKOFF[0]});
  assert.equal(again.cleaned, 1); assert.deepEqual(fast.calls[0], {kind:'journals', ids:['journal:2026-12-01'], after:6, limit:1});
  // A different set of ids starts over from 0 (copies before 6 were never cleaned of the new id).
  const u = M.parse(M.serialize(s)); u.items = []; M.enqueue(u, [{kind:'journals', id:'journal:2026-12-01'}, {kind:'journals', id:'journal:2026-12-05'}], {now:NOW});
  const f2 = mockServer({rows:3}); await M.run(u, {rpc:f2.rpc, owner:ME, now:NOW});
  assert.equal(f2.calls[0].after, 0);
});
