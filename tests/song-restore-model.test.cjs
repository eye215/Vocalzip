// 지워진 곡 되살리기: finding a kept copy and keeping the song through every later merge. Invented data only.
const test = require('node:test'), assert = require('node:assert/strict');
const R = require('../app/song-restore-model.js'), M = require('../data-merge.js');
const base = () => ({categories:[], songs:[], lessons:[], assignments:[], practices:[]});
const song = {id:'s1', title:'Test Song', lyrics:'la', scores:[{id:'sc'}], updatedAt:50};
const gone = () => ({...base(), deleted:{songs:['s1']}, deletedAt:{songs:{s1:{at:1000, seen:50}}}});
const item = {id:'s1', song, links:[]};
/** 500 versions, one a minute; the song lives in versions with from <= time < to. */
const history = (from, to, n = 500) => { let reads = 0; const list = Array.from({length:n}, (_, i) => { const t = (n - i) * 60000; return {at:t, read:async () => { reads++; return {songs:t >= from && t < to ? [{...song, lyrics:'v' + t}] : []}; }}; }); return {list, reads:() => reads}; };

test('the newest version that still has the song is used, with few reads', async () => {
  for (const at of [100 * 60000, 0]) {
    const h = history(60000, 100 * 60000), db = {...base(), deleted:{songs:['s1']}, deletedAt:at ? {songs:{s1:{at, seen:1}}} : {}};
    const r = await R.find(db, h.list);
    assert.equal(r.items.length, 1); assert.equal(r.items[0].copyAt, 99 * 60000); assert.equal(r.items[0].song.lyrics, 'v' + 99 * 60000);
    assert.equal(r.items[0].marked, true); assert.ok(h.reads() <= 40, String(h.reads()));
  }
});
test('a song missing without a deletion mark is found; live songs are not; a deleted song without a copy is reported', async () => {
  const h = history(0, 300 * 60000);
  const r = await R.find({...base(), deleted:{songs:['never']}}, h.list);
  assert.equal(r.items[0].marked, false); assert.equal(r.items[0].copyAt, 299 * 60000); assert.deepEqual(r.unknown, ['never']);
  assert.deepEqual((await R.find({...base(), songs:[song]}, h.list)).items, []);
});
test('an unreadable version does not stop the search', async () => {
  const h = history(0, 10 * 60000, 20); h.list[0].read = async () => { throw Error('x'); };
  const r = await R.find(gone(), h.list); assert.equal(r.items.length, 1); assert.equal(r.failed, 1);
});
test('restore keeps the id and relinks only 공연 links the deletion cut', () => {
  const db = {...gone(), performances:[{id:'p', songLinks:[{id:'l1', songId:'', unlinked:true, title:'Test Song'}, {id:'l2', songId:'other'}]}]};
  assert.equal(R.restore(db, {...item, links:[{performance:'p', link:'l1'}, {performance:'p', link:'l2'}]}, 2000), true);
  assert.deepEqual(db.songs, [song]); assert.deepEqual(db.deleted.songs, []); assert.equal(db.songsRestored.s1, 2000);
  assert.deepEqual(db.performances[0].songLinks.map(l => [l.songId, l.unlinked]), [['s1', undefined], ['other', undefined]]);
  assert.equal(R.restore(db, item, 3000), false);
});
test('a restored song survives a device that still has the deletion, in both directions, also with a slow clock', () => {
  for (const now of [2000, 5]) {
    const back = gone(); R.restore(back, item, now);
    for (const out of [M.merge(back, gone()).data, M.merge(gone(), back).data]) {
      assert.deepEqual(out.songs.map(s => s.id), ['s1']); assert.equal(out.deleted.songs, undefined); assert.equal(out.deletedAt, undefined);
      assert.deepEqual(M.merge(gone(), out).data.songs.map(s => s.id), ['s1']);
    }
  }
});
test('deleting it again wins, and a song that was never restored stays deleted', () => {
  const back = gone(); R.restore(back, item, 2000);
  const again = {...back, songs:[], deleted:{songs:['s1']}, deletedAt:{songs:{s1:{at:3000, seen:50}}}};
  for (const out of [M.merge(back, again).data, M.merge(again, back).data]) { assert.deepEqual(out.songs, []); assert.deepEqual(out.deleted.songs, ['s1']); }
  assert.deepEqual(M.merge({...base(), songs:[song]}, gone()).data.songs, []);
});
test('the newer restore time is kept', () => {
  assert.deepEqual(M.merge({...base(), songsRestored:{a:1, b:9}}, {...base(), songsRestored:{a:5, c:2}}).data.songsRestored, {a:5, b:9, c:2});
});
