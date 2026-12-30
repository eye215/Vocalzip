// 앱 기록 줄이기 (row storage): the pure rules in app/rows-model.js. Invented data only.
const test = require('node:test'), assert = require('node:assert/strict');
const R = require('../app/rows-model.js');
const M = require('../data-merge.js');
const base = () => ({categories:[], songs:[], lessons:[], assignments:[], practices:[]});
const P = (id, t, extra = {}) => ({id, date:'2026-11-' + String(10 + (t % 18)).padStart(2, '0'), minutes:20, updatedAt:t, ...extra});

test('canon and hash: key order does not matter, content does', () => {
  assert.equal(R.canon({b:1, a:{d:[1, {y:2, x:1}], c:null}}), '{"a":{"c":null,"d":[1,{"x":1,"y":2}]},"b":1}');
  assert.equal(R.canon({a:undefined, b:() => 1, c:1}), '{"c":1}');
  assert.equal(R.canon([undefined, 1]), '[null,1]');
  assert.equal(R.rowHash({id:'p', minutes:1, songId:'s'}), R.rowHash({songId:'s', minutes:1, id:'p'}));
  assert.notEqual(R.rowHash({id:'p', minutes:1}), R.rowHash({id:'p', minutes:2}));
  assert.match(R.hash('x'), /^[0-9a-f]{16}$/);
});
test('summary: one row per id (newest), tombstones left out, rows without id counted apart; same rows → same hash anywhere', () => {
  const list = [P('a', 1), P('b', 2), P('a', 5, {memo:'newer'}), null, {minutes:3}];
  const s = R.summary(list, ['b']);
  assert.equal(s.count, 1); assert.equal(s.noId, 2);
  assert.equal(s.hash, R.summary([{...P('a', 5, {memo:'newer'})}]).hash);
  // The same records in another order and key order (as jsonb returns them) give the same hash.
  const rows = [P('x', 3, {basis:{kind:'song'}}), P('y', 4)];
  const shuffled = [{updatedAt:4, minutes:20, date:rows[1].date, id:'y'}, JSON.parse(JSON.stringify(rows[0]))];
  assert.equal(R.summary(rows).hash, R.summary(shuffled).hash);
});
test('server rows: a live row carries the record whole (unknown fields too); a tombstone carries no data', () => {
  const row = P('p1', 7, {basis:{kind:'song', future:true}, linkRepair:{at:1}});
  const s = R.toServer('practices', row);
  assert.deepEqual(s, {kind:'practices', id:'p1', data:row, version:7, deleted:false});
  assert.deepEqual(R.fromServer({...s, updated_at:'x'}), {id:'p1', row, deleted:false, version:7});
  const d = R.toServerDeleted('practices', 'p2', {at:100, seen:7});
  assert.deepEqual(d, {kind:'practices', id:'p2', data:null, version:7, deleted:true, deleted_at:100, seen:7});
  assert.deepEqual(R.fromServer(d), {id:'p2', row:null, deleted:true, version:7, deletedAt:{at:100, seen:7}});
  // A row whose data is not this record (other id, not an object) is never applied.
  assert.equal(R.fromServer({id:'p3', data:{id:'other'}, version:1}), null);
  assert.equal(R.fromServer({id:'p3', data:[1], version:1}), null);
});
test('merge per row: newer wins, older is ignored, tombstones win both ways, unknown fields kept, order kept', () => {
  const local = {list:[P('a', 10, {memo:'local'}), P('b', 10), P('c', 10, {basis:{kind:'x'}})], gone:['z'], deletedAt:{z:{at:1, seen:1}}};
  const server = [
    {kind:'practices', id:'a', data:P('a', 20, {memo:'server', extra:{keep:1}}), version:20},   // newer: wins
    {kind:'practices', id:'b', data:P('b', 5, {memo:'old'}), version:5},                         // older: ignored
    {kind:'practices', id:'c', deleted:true, data:null, version:10, deleted_at:50, seen:10},     // deleted elsewhere
    {kind:'practices', id:'z', data:P('z', 99), version:99},                                     // tombstoned here: stays gone
    {kind:'practices', id:'n', data:P('n', 1), version:1}                                        // new: appended
  ];
  const out = R.applyServer(local, server);
  assert.deepEqual(out.list.map(x => [x.id, x.memo]), [['a', 'server'], ['b', undefined], ['n', undefined]]);
  assert.deepEqual(out.list[0].extra, {keep:1});
  assert.deepEqual(out.gone.sort(), ['c', 'z']);
  assert.deepEqual(out.deletedAt.c, {at:50, seen:10});
  assert.deepEqual({added:out.added, updated:out.updated, removed:out.removed}, {added:1, updated:1, removed:1});
  // Inputs untouched.
  assert.equal(local.list[0].memo, 'local'); assert.deepEqual(local.gone, ['z']);
  // Equal updatedAt, different content: the server copy wins (devices converge); same content: nothing changes.
  const tie = R.applyServer({list:[P('t', 5, {memo:'mine'})]}, [{id:'t', data:P('t', 5, {memo:'server'}), version:5}]);
  assert.equal(tie.list[0].memo, 'server'); assert.equal(tie.updated, 1);
  assert.equal(R.applyServer({list:[P('t', 5)]}, [{id:'t', data:{...P('t', 5)}, version:5}]).updated, 0);
});
test('merge per row gives what data-merge gives for that kind (no exact ties)', () => {
  for (let seed = 1; seed <= 40; seed++) {
    let s = seed; const rnd = n => { s = (s * 1103515245 + 12345) % 2147483648; return s % n; };
    const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
    const device = {...base(), practices:[], deleted:{practices:[]}}, cloud = {...base(), practices:[], deleted:{practices:[]}};
    for (const id of ids) {
      const r = rnd(6);
      if (r === 0) device.practices.push(P(id, 10 + rnd(50) * 2, {v:'d'}));
      if (r === 1) cloud.practices.push(P(id, 11 + rnd(50) * 2, {v:'c'}));
      if (r === 2) { device.practices.push(P(id, 10 + rnd(50) * 2, {v:'d'})); cloud.practices.push(P(id, 11 + rnd(50) * 2, {v:'c'})); }
      if (r === 3) { device.practices.push(P(id, 10, {v:'d'})); cloud.deleted.practices.push(id); }
      if (r === 4) { device.deleted.practices.push(id); cloud.practices.push(P(id, 11, {v:'c'})); }
    }
    const want = M.merge(device, cloud).data;
    const server = [...cloud.practices.map(x => R.toServer('practices', x)), ...cloud.deleted.practices.map(id => R.toServerDeleted('practices', id, {}))];
    const got = R.applyServer({list:device.practices, gone:device.deleted.practices}, server);
    const key = l => l.map(x => x.id + ':' + x.updatedAt + ':' + x.v).sort();
    assert.deepEqual(key(got.list), key(want.practices), 'seed ' + seed);
    assert.deepEqual(got.gone.sort(), [...(want.deleted.practices || [])].sort(), 'seed ' + seed);
  }
});
test('combine: row store order, stored rows joined by LWW, no duplicates, tombstones out, id-less rows kept', () => {
  const cache = [{row:P('b', 5), seq:2}, {row:P('a', 9), seq:1}, {row:P('gone', 1), seq:0}];
  const stored = [P('a', 3, {memo:'old pending'}), P('b', 8, {memo:'newer pending'}), P('n', 1), {minutes:4}];
  const out = R.combine(cache, stored, ['gone']);
  assert.deepEqual(out.map(x => x.id ?? '-'), ['a', 'b', 'n', '-']);
  assert.equal(out[0].memo, undefined); assert.equal(out[1].memo, 'newer pending');
  // An old payload (an app that did not know the move) holding every row again: no loss, no duplicate.
  const all = cache.map(c => c.row).concat(stored);
  const again = R.combine(cache, all, ['gone']);
  assert.deepEqual(again.map(x => x.id ?? '-'), ['a', 'b', 'n', '-']);
  assert.equal(new Set(again.filter(x => x?.id).map(x => x.id)).size, 3);
});
test('in transit: only rows acked by a row store leave; rows without id never do; outbound adds unacked local rows once', () => {
  const acked = new Set(['a']);
  const list = [P('a', 1), P('b', 1), {minutes:2}];
  assert.deepEqual(R.inTransit(list, x => acked.has(x.id)).map(x => x.id ?? '-'), ['b', '-']);
  const out = R.outboundRows([P('a', 1), P('b', 1)], {cloudAcked:x => acked.has(x.id), dirtyRows:[P('b', 2), P('c', 1), P('gone', 1)], gone:['gone']});
  assert.deepEqual(out.map(x => x.id), ['b', 'c']);
});
test('marker: per kind, the newer `at` wins; unknown kinds kept; never lost when one side has none', () => {
  const a = {practices:{state:'moved', at:20, by:'ipad'}, future:{state:'copy', at:1}};
  const b = {practices:{state:'copy', at:30, by:'iphone'}, scoreAnnotations:{state:'moved', at:5}};
  assert.deepEqual(R.mergeMarkers(a, b), {practices:{state:'copy', at:30, by:'iphone'}, future:{state:'copy', at:1}, scoreAnnotations:{state:'moved', at:5}});
  assert.deepEqual(R.mergeMarkers(undefined, a), a); assert.deepEqual(R.mergeMarkers(a, undefined), a);
  assert.equal(R.mergeMarkers(undefined, undefined), undefined);
  assert.equal(R.stageOf({rowsMoved:a}, 'practices'), 'moved');
  assert.equal(R.stageOf({rowsMoved:{practices:{state:'bogus', at:1}}}, 'practices'), 'copy');
  assert.equal(R.stageOf({}, 'practices'), 'copy');
  assert.deepEqual(R.movedKinds({rowsMoved:{practices:{state:'moved', at:1}, scoreAnnotations:{state:'copy', at:1}}}), ['practices']);
});
test('data-merge: rowsMoved merges per kind and appFloor is only ever raised', () => {
  const device = {...base(), rowsMoved:{practices:{state:'moved', at:20}}, appFloor:{planner:1, at:5}};
  const cloud = {...base(), rowsMoved:{practices:{state:'copy', at:30}}, appFloor:{rows:2, at:40}};
  const out = M.merge(device, cloud).data;
  assert.deepEqual(out.rowsMoved, {practices:{state:'copy', at:30}});
  assert.deepEqual(out.appFloor, {planner:1, rows:2, at:40});
  // One side without them: the other side's stays (an old device never drops the marker or the floor).
  const old = M.merge(base(), {...base(), rowsMoved:{practices:{state:'moved', at:1}}, appFloor:{rows:2, at:1}}).data;
  assert.deepEqual(old.rowsMoved, {practices:{state:'moved', at:1}}); assert.deepEqual(old.appFloor, {rows:2, at:1});
  assert.equal('rowsMoved' in M.merge(base(), base()).data, false);
});
test('check (stage 2): green only when payload = local = cloud here and another device last reported the same', () => {
  const s = {count:3, hash:'h1'}, other = {count:3, hash:'h2'};
  const ok = R.check({payload:s, local:s, cloud:s, cloudOn:true, self:'me', reports:[{device:'me', hash:'h1', count:3, at:9}, {device:'pad', hash:'h1', count:3, at:5}]});
  assert.equal(ok.green, true); assert.equal(ok.peer.device, 'pad');
  // Only this device's own report: not enough.
  assert.deepEqual(R.check({payload:s, local:s, cloud:s, cloudOn:true, self:'me', reports:[{device:'me', hash:'h1', count:3}]}).reasons, ['peer-missing']);
  // The other device's latest report differs (an older matching one does not count).
  assert.deepEqual(R.check({payload:s, local:s, cloud:s, cloudOn:true, self:'me', reports:[{device:'pad', hash:'h1', count:3, at:1}, {device:'pad', hash:'h2', count:3, at:2}]}).reasons, ['peer-differs']);
  assert.ok(R.check({payload:s, local:other, cloud:s, cloudOn:true, self:'me', reports:[]}).reasons.includes('local'));
  assert.ok(R.check({payload:s, local:s, cloud:other, cloudOn:true, self:'me', reports:[]}).reasons.includes('cloud'));
  assert.ok(R.check({payload:s, local:s, cloud:null, cloudOn:false}).reasons.includes('server'));
  assert.ok(R.check({payload:{...s, noId:1}, local:s, cloud:s, cloudOn:true, self:'me', reports:[{device:'pad', hash:'h1', count:3}]}).reasons.includes('no-id'));
});
test('stage machine: copy → moved only by finish, moved → copy only by undo; finish needs every condition', () => {
  assert.equal(R.transition('copy', 'finish'), 'moved'); assert.equal(R.transition('moved', 'undo'), 'copy');
  assert.equal(R.transition('copy', 'undo'), 'copy'); assert.equal(R.transition('moved', 'finish'), 'moved');
  const green = {green:true};
  assert.deepEqual(R.canFinish({check:green, level:2, dirty:0, backup:true, signedIn:true}), {ok:true, reasons:[]});
  assert.deepEqual(R.canFinish({check:{green:false}, level:1, dirty:3, backup:false, signedIn:false, stage:'moved'}).reasons, ['stage', 'signed-out', 'check', 'level', 'dirty', 'backup']);
});
test('dirty set and cursor: an id leaves only for the version pushed; pull re-reads an overlap; cursor only moves forward', () => {
  const dirty = {a:'h1', b:'h2', c:'h3'};
  assert.deepEqual(R.ackDirty(dirty, {a:'h1', b:'old', x:'h'}), {b:'h2', c:'h3'});
  assert.equal(R.nextCursor(null, [{updated_at:'2026-12-06T10:00:00.000Z'}, {updated_at:'2026-12-06T09:00:00.000Z'}]), '2026-12-06T10:00:00.000Z');
  assert.equal(R.nextCursor('2026-12-06T11:00:00.000Z', [{updated_at:'2026-12-06T10:00:00.000Z'}]), '2026-12-06T11:00:00.000Z');
  assert.equal(R.pullFrom(null), null);
  assert.equal(R.pullFrom('2026-12-06T10:02:00.000Z'), '2026-12-06T10:00:00.000Z');
  assert.deepEqual(R.chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
});
test('tombstone sizes per kind (read only), on an invented fixture shaped like the owner\'s record', () => {
  const ids = n => Array.from({length:n}, (_, i) => 'id-' + i + '-' + 'x'.repeat(30));
  const times = list => Object.fromEntries(list.map(id => [id, {at:1764000000000, seen:1763000000000}]));
  const deleted = {practices:ids(400), scoreAnnotations:ids(900), dailyGoals:ids(200), media:ids(50)};
  const data = {...base(), deleted, deletedAt:{practices:times(deleted.practices), scoreAnnotations:times(deleted.scoreAnnotations), dailyGoals:times(deleted.dailyGoals)}};
  const sizes = R.deletedSizes(data);
  assert.deepEqual(sizes.map(s => s.kind), ['scoreAnnotations', 'practices', 'dailyGoals', 'media']);
  assert.equal(sizes[0].ids, 900);
  for (const s of sizes) assert.ok(s.listBytes > 0);
  assert.equal(sizes.find(s => s.kind === 'media').timesBytes, 0);
  // Nothing in the record changed.
  assert.equal(data.deleted.practices.length, 400);
  console.log('# deleted sizes on the fixture: ' + sizes.map(s => s.kind + ' ' + s.ids + ' ids ' + Math.round(s.listBytes / 1024) + 'KB + times ' + Math.round(s.timesBytes / 1024) + 'KB').join(' · '));
});

/* ---------- 이 기기 기록 공간 줄이기 (HOLD) ---------- */
const inkRow = (id, extra = {}) => ({version:1, id, ownerId:'A', songId:'s1', scoreId:'score-1', r2Key:'u/A/score-1/original.pdf', pdfHash:'a'.repeat(64), page:1, tool:'pen', color:'#7a32f5', width:0.004, points:[[0.1, 0.1, 0.5]], createdAt:1, updatedAt:1, ...extra});
test('HOLD: only ink records of scoreAnnotations may leave the stored text — never 지적, runs, marker presets or another kind', () => {
  assert.deepEqual([...R.HOLD], ['scoreAnnotations']);
  assert.equal(R.holdable('scoreAnnotations', inkRow('a')), true);
  assert.equal(R.holdable('scoreAnnotations', inkRow('memo', {tool:'note', points:undefined, rect:[0, 0, 0.2, 0.2], mode:'text'})), true);
  for (const row of [
    {id:'point:1', kind:'score-point', text:'지적', updatedAt:1},
    {id:'point-run:1', kind:'score-point-run', results:{}, updatedAt:1},
    {id:'marker-preset:1', kind:'marker-preset', name:'표기', updatedAt:1},
    inkRow('k', {kind:'something-new'}),        // a row with a kind is not ink, whatever else it carries
    inkRow('v2', {version:2}),                  // a record version this app does not know
    {...inkRow('x'), id:undefined}, {...inkRow('nohash'), pdfHash:undefined}, {...inkRow('nopoints'), points:undefined},
    null, undefined, 'ink', []
  ]) assert.equal(R.holdable('scoreAnnotations', row), false, JSON.stringify(row));
  assert.equal(R.holdable('practices', inkRow('a')), false);
  assert.equal(R.holdable('songs', inkRow('a')), false);
});
test('HOLD: two records that differ only in where their ink rows sit compare the same; any other difference still shows', () => {
  const p1 = {id:'point:1', kind:'score-point', text:'하나', updatedAt:1}, p2 = {id:'point:2', kind:'score-point', text:'둘', updatedAt:2};
  const a = inkRow('a'), b = inkRow('b'), c = inkRow('c');
  const x = {...base(), scoreAnnotations:[p1, a, b, p2, c]}, y = {...base(), scoreAnnotations:[c, p1, p2, b, a]};
  const same = (m, n) => JSON.stringify(R.holdSorted(m)) === JSON.stringify(R.holdSorted(n));
  assert.equal(same(x, y), true);
  assert.deepEqual(R.holdSorted(x).scoreAnnotations.map(r => r.id), ['point:1', 'point:2', 'a', 'b', 'c']);
  assert.deepEqual(x.scoreAnnotations.map(r => r.id), ['point:1', 'a', 'b', 'point:2', 'c'], 'the input is not changed');
  // The other rows keep their order: swapping two of them is a difference.
  assert.equal(same(x, {...base(), scoreAnnotations:[p2, a, b, p1, c]}), false);
  // A missing ink row, a changed one, and one more are differences.
  assert.equal(same(x, {...base(), scoreAnnotations:[p1, a, p2, c]}), false);
  assert.equal(same(x, {...base(), scoreAnnotations:[p1, a, {...b, color:'#000000'}, p2, c]}), false);
  assert.equal(same(x, {...base(), scoreAnnotations:[p1, a, b, p2, c, inkRow('d')]}), false);
  // Nothing to sort: the same object comes back (no copy of a large record).
  const plain = {...base(), scoreAnnotations:[p1, p2]};
  assert.equal(R.holdSorted(plain), plain);
  assert.equal(R.holdSorted(null), null);
});
