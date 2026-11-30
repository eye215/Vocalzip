// 곡 녹음 → 연습 시간 (app/recording-time-model.js): per song and day, entered time wins; otherwise the recordings'
// length counts — imported rows (시간 미입력) count their own, the rest make one automatic row. Node only; invented data.
const test = require('node:test'), assert = require('node:assert/strict');
const T = require('../app/recording-time-model.js'), Time = require('../app/practice-time-model.js');
const D = '2026-11-20', rec = (id, songId, seconds, date = D) => ({id, songId, date, seconds});
const db = (practices = [], deleted = []) => ({practices, deleted:{practices:deleted}});
const run = (d, recs) => { const p = T.plan(d, recs, {now:5}); T.apply(d, p); return p; };
const total = d => Time.entries(d.practices).reduce((n, e) => n + e.minutes, 0);
// Since the 2026-11-30 hotfix an automatic row that has nothing to count is RETIRED (kept, 0 minutes, autoRemoved), not
// removed: a removal was a tombstone and read as the person's deletion. `counting` is the rows that are not retired.
const counting = d => d.practices.filter(p => !T.retired(p));
const isRetired = (d, id) => { const p = d.practices.find(x => x.id === id); return !!p && T.retired(p) && p.minutes === 0 && p.manualMinutes === 0 && p.mediaIds.length === 0; };

test('no time entered: one automatic row per song and day with its recordings\' length (rounded up)', () => {
  const d = db();
  run(d, [rec('a', 's1', 130), rec('b', 's1', 50), rec('c', 's2', 20), rec('d', 's1', 60, '2026-11-19')]);
  assert.deepEqual(d.practices.map(p => [p.id, p.minutes, p.mediaIds.join(), p.practiceTimeSource, p.practiceMode]).sort(), [
    ['rec-time:2026-11-19:s1', 1, 'd', 'recording', 'song'], ['rec-time:2026-11-20:s1', 3, 'a,b', 'recording', 'song'], ['rec-time:2026-11-20:s2', 1, 'c', 'recording', 'song']]);
  assert.equal(total(d), 5);
  // Again with nothing new: nothing to write.
  assert.deepEqual(T.plan(d, [rec('a', 's1', 130), rec('b', 's1', 50), rec('c', 's2', 20), rec('d', 's1', 60, '2026-11-19')]), {rows:[], remove:[]});
  // A recording deleted: its row follows; all of a day's gone: the row goes.
  run(d, [rec('a', 's1', 130), rec('c', 's2', 20), rec('d', 's1', 60, '2026-11-19')]);
  assert.equal(d.practices.find(p => p.id === 'rec-time:2026-11-20:s1').minutes, 3);
  run(d, [rec('a', 's1', 130)]);
  assert.deepEqual(counting(d).map(p => p.id), ['rec-time:2026-11-20:s1']);
  assert.ok(isRetired(d, 'rec-time:2026-11-19:s1') && isRetired(d, 'rec-time:2026-11-20:s2'), 'kept as 0-minute rows, not tombstoned');
  assert.equal(total(d), 3);
});

test('time entered for the song that day wins: no automatic row (one made before goes); other songs still count', () => {
  const d = db([{id:'m1', date:D, songId:'s1', minutes:20, manualMinutes:20, practiceTimeSource:'manual', practiceMode:'song'}]);
  run(d, [rec('a', 's1', 600), rec('c', 's2', 120)]);
  assert.deepEqual(d.practices.map(p => p.id).sort(), ['m1', 'rec-time:2026-11-20:s2']);
  assert.equal(total(d), 22);
  // Entered after the automatic row was made: the automatic row goes, nothing is counted twice.
  const e = db();run(e, [rec('a', 's1', 600)]);
  e.practices.push({id:'set:1', date:D, songId:'s1', minutes:7, practiceTimeSource:'practice-set', practiceMode:'song'});
  run(e, [rec('a', 's1', 600)]);
  assert.deepEqual(counting(e).map(p => p.id), ['set:1']);
  assert.ok(isRetired(e, 'rec-time:2026-11-20:s1'));
  // 트레이닝 rows are not time for the song.
  const t = db([{id:'tr', date:D, songId:'s1', minutes:9, practiceTimeSource:'manual', practiceMode:'training'}]);
  run(t, [rec('a', 's1', 90)]);
  assert.ok(t.practices.some(p => p.id === 'rec-time:2026-11-20:s1'));
});

test('an imported row (시간 미입력) counts its own recordings; entered time later puts it back to 시간 미입력', () => {
  const d = db([{id:'imp', date:D, songId:'s1', minutes:0, manualMinutes:0, mediaSeconds:200, practiceTimeSource:'unconfirmed', mediaIds:['a'], practiceMode:'song', importedFrom:'a'}]);
  run(d, [rec('a', 's1', 200), rec('b', 's1', 30)]);
  const imp = d.practices.find(p => p.id === 'imp');
  assert.deepEqual([imp.practiceTimeSource, imp.minutes, imp.fromUnconfirmed, imp.importedFrom], ['recording', 4, true, 'a']);
  assert.equal(d.practices.find(p => p.id === 'rec-time:2026-11-20:s1').minutes, 1, 'the other recording only');
  d.practices.push({id:'m', date:D, songId:'s1', minutes:15, manualMinutes:15, practiceTimeSource:'manual', practiceMode:'song'});
  run(d, [rec('a', 's1', 200), rec('b', 's1', 30)]);
  const back = d.practices.find(p => p.id === 'imp');
  assert.deepEqual([back.practiceTimeSource, back.minutes, 'fromUnconfirmed' in back], ['unconfirmed', 0, false]);
  assert.equal(counting(d).some(p => p.id === 'rec-time:2026-11-20:s1'), false);
  assert.ok(isRetired(d, 'rec-time:2026-11-20:s1'));
  assert.equal(total(d), 15);
});

test('the person\'s own: an edited automatic row is never touched again; a deleted one is not made again', () => {
  const d = db();run(d, [rec('a', 's1', 600)]);
  Object.assign(d.practices[0], {minutes:30, manualMinutes:30, practiceTimeSource:'manual'});
  assert.deepEqual(T.plan(d, [rec('a', 's1', 600), rec('b', 's1', 60)]), {rows:[], remove:[]});
  assert.deepEqual(T.plan(d, []), {rows:[], remove:[]});
  const gone = db([{id:'rec-time:2026-11-20:s1', date:D, songId:'s1', minutes:10, practiceTimeSource:'recording'}], ['rec-time:2026-11-20:s1']);
  assert.deepEqual(T.plan(gone, [rec('a', 's1', 600)]), {rows:[], remove:[]});
  // Bad input is left out.
  assert.deepEqual(T.plan(db(), [{id:'x', songId:'', date:D, seconds:9}, {id:'y', songId:'s', date:'', seconds:9}, {id:'z', songId:'s', date:D, seconds:0}, null]), {rows:[], remove:[]});
});

test('a recording that time entered on its day lists (트레이닝 or another song) is counted there only, not again', () => {
  // 녹음 길이로 채우기 in a 트레이닝 record: its 3 minutes are the recording's; the automatic row of it goes.
  const d = db();run(d, [rec('a', 's1', 170), rec('b', 's1', 60)]);
  assert.equal(d.practices.find(p => p.id === 'rec-time:2026-11-20:s1').minutes, 4);
  d.practices.push({id:'tr', date:D, songId:'', minutes:3, manualMinutes:3, practiceTimeSource:'manual', practiceMode:'training', mediaIds:['a']});
  run(d, [rec('a', 's1', 170), rec('b', 's1', 60)]);
  assert.deepEqual(d.practices.find(p => p.id === 'rec-time:2026-11-20:s1').mediaIds, ['b'], 'only the recording no entered time lists');
  assert.equal(total(d), 4);
  // A 목표 수행 기록 with its time, listing the rest: nothing is added for the song that day.
  d.practices.push({id:'goal:g1', date:D, songId:'', minutes:10, manualMinutes:10, practiceTimeSource:'goal', practiceMode:'training', mediaIds:['b']});
  run(d, [rec('a', 's1', 170), rec('b', 's1', 60)]);
  assert.equal(counting(d).some(p => p.id === 'rec-time:2026-11-20:s1'), false);
  assert.ok(isRetired(d, 'rec-time:2026-11-20:s1'));
  assert.equal(total(d), 13);
  // Listed by a record without time (a 목표 with no minutes) or on another day: still counted from the recording.
  const e = db([{id:'goal:g2', date:D, songId:'', minutes:0, manualMinutes:0, practiceTimeSource:'goal', practiceMode:'training', mediaIds:['a']},
    {id:'old', date:'2026-11-19', songId:'s1', minutes:5, manualMinutes:5, practiceTimeSource:'manual', practiceMode:'song', mediaIds:['a']}]);
  run(e, [rec('a', 's1', 170)]);
  assert.equal(e.practices.find(p => p.id === 'rec-time:2026-11-20:s1').minutes, 3);
  // An imported row it counted goes back to 시간 미입력 once entered time that day lists its recording.
  const i = db([{id:'imp', date:D, songId:'s1', minutes:0, manualMinutes:0, practiceTimeSource:'unconfirmed', mediaIds:['a'], practiceMode:'song'}]);
  run(i, [rec('a', 's1', 200)]);
  assert.equal(i.practices.find(p => p.id === 'imp').minutes, 4);
  i.practices.push({id:'tr', date:D, songId:'', minutes:4, manualMinutes:4, practiceTimeSource:'manual', practiceMode:'training', mediaIds:['a']});
  run(i, [rec('a', 's1', 200)]);
  assert.deepEqual([i.practices.find(p => p.id === 'imp').practiceTimeSource, total(i)], ['unconfirmed', 4]);
});

// ── Hotfix 2026-11-30: engine removals are not deletions; past takes are restored once, with an undo that sticks. ──
const Old = require('./helpers/recording-time-model-old.cjs');
// VZ.change tombstones every id that leaves db.practices (app/core.js stampedText): the same here.
const change = (d, fn) => {
  const before = new Set(d.practices.map(p => String(p.id)));fn(d);
  const after = new Set(d.practices.map(p => String(p.id)));
  const gone = [...before].filter(id => !after.has(id));
  if (gone.length) d.deleted.practices = [...new Set([...(d.deleted.practices || []), ...gone])];
};
const runChanged = (d, recs, M = T) => change(d, x => M.apply(x, M.plan(x, recs, {now:7})));
const oldTotal = d => { const gone = new Set(d.deleted.practices || []); return d.practices.filter(p => !gone.has(String(p.id)) && p.practiceTimeSource !== 'unconfirmed').reduce((n, p) => n + (Number(p.manualMinutes ?? p.minutes) || 0), 0); };
const liveTotal = d => { const gone = new Set(d.deleted.practices || []); return Time.entries(d.practices.filter(p => !gone.has(String(p.id)))).reduce((n, e) => n + e.minutes, 0); };
const sessions = d => { const gone = new Set(d.deleted.practices || []); return Time.entries(d.practices.filter(p => !gone.has(String(p.id)))).filter(e => e.minutes >= 1).length; };

test('the reported bug: a take missing from one list, then back, gets its time back (no tombstone from the engine)', () => {
  const d = db(), take = rec('a', 's1', 200), other = rec('o', 's2', 60);
  runChanged(d, [take]);
  assert.equal(liveTotal(d), 4);
  // A list without the take (partial list, another device, the take moved to another song or day): before the fix the
  // row was removed and tombstoned, so it never came back.
  runChanged(d, [other]);
  assert.deepEqual(d.deleted.practices, [], 'the engine made no tombstone');
  assert.ok(isRetired(d, 'rec-time:2026-11-20:s1'));
  assert.equal(liveTotal(d), 1);
  runChanged(d, [take, other]);
  const back = d.practices.find(p => p.id === 'rec-time:2026-11-20:s1');
  assert.deepEqual([back.minutes, back.manualMinutes, back.practiceTimeSource, back.mediaIds, 'autoRemoved' in back], [4, 4, 'recording', ['a'], false]);
  assert.equal(liveTotal(d), 5);
  // Typed time for the song wins; when it goes again, the recording counts again.
  d.practices.push({id:'m', date:D, songId:'s1', minutes:20, manualMinutes:20, practiceTimeSource:'manual', practiceMode:'song'});
  runChanged(d, [take, other]);
  assert.ok(isRetired(d, 'rec-time:2026-11-20:s1'));assert.equal(liveTotal(d), 21);
  change(d, x => { x.practices = x.practices.filter(p => p.id !== 'm'); });
  runChanged(d, [take, other]);
  assert.equal(d.practices.find(p => p.id === 'rec-time:2026-11-20:s1').minutes, 4);
  assert.equal(liveTotal(d), 5);
  assert.deepEqual(d.deleted.practices, ['m'], 'only the person\'s deletion is a tombstone');
});

test('a row the person deleted stays deleted; a retired row counts 0 in old apps and old engines leave it alone', () => {
  const d = db();runChanged(d, [rec('a', 's1', 200)]);
  change(d, x => { x.practices = []; }); // the person deletes the automatic row
  runChanged(d, [rec('a', 's1', 200)]);
  assert.deepEqual(d.practices, []);
  const r = db();runChanged(r, [rec('a', 's1', 200)]);runChanged(r, []);runChanged(r, [rec('b', 's2', 60)]);
  assert.ok(isRetired(r, 'rec-time:2026-11-20:s1'));
  assert.equal(oldTotal(r), 1, 'an old app reads manualMinutes 0');
  // An old app's engine (source is not 'recording'): neither removes nor rewrites it, with or without the take.
  for (const list of [[], [rec('b', 's2', 60)], [rec('a', 's1', 200), rec('b', 's2', 60)]]) {
    const p = Old.plan(r, list, {now:9});
    assert.equal(p.remove.includes('rec-time:2026-11-20:s1'), false);
    assert.equal(p.rows.some(x => x.id === 'rec-time:2026-11-20:s1'), false);
  }
});

// Before the fix: automatic rows of 11/3 and 11/4 tombstoned by the engine; 11/5 typed time; 11/6 a take held by a
// 트레이닝 record with its time (녹음 길이로 채우기); 11/7 never had a row (the normal engine makes it).
const pastFixture = () => db([
  {id:'typed', date:'2026-11-05', songId:'s1', minutes:15, manualMinutes:15, practiceTimeSource:'manual', practiceMode:'song'},
  {id:'tr', date:'2026-11-06', songId:'', minutes:3, manualMinutes:3, practiceTimeSource:'manual', practiceMode:'training', mediaIds:['f6']}
], ['rec-time:2026-11-03:s1', 'rec-time:2026-11-04:s2', 'rec-time:2026-11-05:s1', 'rec-time:2026-11-06:s1']);
const pastRecs = () => [rec('a3', 's1', 150, '2026-11-03'), rec('b3', 's1', 100, '2026-11-03'), rec('c4', 's2', 61, '2026-11-04'),
  rec('e5', 's1', 300, '2026-11-05'), rec('f6', 's1', 170, '2026-11-06'), rec('g7', 's3', 30, '2026-11-07')];

test('restore: tombstoned groups with free takes get one rec-time-r row each; typed time and held takes are not counted again; idempotent', () => {
  const d = pastFixture(), recs = pastRecs();
  runChanged(d, recs); // the normal engine first (as on every start): it makes 11/7 only
  assert.deepEqual(counting(d).map(p => p.id).sort(), ['rec-time:2026-11-07:s3', 'tr', 'typed']);
  assert.equal(liveTotal(d), 19);
  const rows = T.restorePlan(d, recs, {now:10, run:'run-1'});
  assert.deepEqual(rows.map(r => [r.id, r.minutes, r.mediaIds.join(), r.practiceTimeSource, r.restored, r.restoredRun]), [
    ['rec-time-r:2026-11-03:s1', 5, 'a3,b3', 'recording', true, 'run-1'], ['rec-time-r:2026-11-04:s2', 2, 'c4', 'recording', true, 'run-1']]);
  change(d, x => T.apply(x, {rows}));
  assert.equal(liveTotal(d), 26, '19 + 5 + 2: each take once');
  assert.equal(oldTotal(d), 26, 'old apps count the restored rows as ordinary rows');
  assert.equal(sessions(d), 5, 'practice count (≥1 min) cross-checks the rows that count');
  // Second start: nothing to restore, nothing for the engine to change.
  assert.deepEqual(T.restorePlan(d, recs, {now:11, run:'run-2'}), []);
  assert.deepEqual(T.plan(d, recs, {now:11}), {rows:[], remove:[]});
  // Old engines leave the restored rows alone (their id is not 'rec-time:').
  const o = Old.plan(d, recs, {now:12});
  assert.equal(o.remove.some(id => id.startsWith('rec-time-r:')), false);
  assert.equal(o.rows.some(r => r.id.startsWith('rec-time-r:')), false);
  // The engine keeps a restored row in step: typed time for 11/3 later → it retires; typed time gone → it counts again.
  d.practices.push({id:'m3', date:'2026-11-03', songId:'s1', minutes:30, manualMinutes:30, practiceTimeSource:'manual', practiceMode:'song'});
  runChanged(d, recs);
  assert.ok(isRetired(d, 'rec-time-r:2026-11-03:s1'));assert.equal(liveTotal(d), 51);
  change(d, x => { x.practices = x.practices.filter(p => p.id !== 'm3'); });
  runChanged(d, recs);
  assert.equal(d.practices.find(p => p.id === 'rec-time-r:2026-11-03:s1').minutes, 5);
  assert.equal(liveTotal(d), 26);
  assert.equal(d.deleted.practices.some(id => id.startsWith('rec-time-r:')), false);
});

test('restore: a partial list restores only what it sees and takes nothing away; the rest comes on the full list', () => {
  const d = pastFixture(), recs = pastRecs();
  const part = T.restorePlan(d, recs.filter(r => r.id !== 'c4'), {now:10, run:'p'});
  assert.deepEqual(part.map(r => r.id), ['rec-time-r:2026-11-03:s1']);
  change(d, x => T.apply(x, {rows:part}));
  assert.deepEqual(T.restorePlan(d, recs, {now:11, run:'q'}).map(r => r.id), ['rec-time-r:2026-11-04:s2']);
});

test('restore undo: the run\'s rows count 0, are never revived or restored again — also on another device; old apps count 0', () => {
  const d = pastFixture(), recs = pastRecs();
  runChanged(d, recs);
  const before = liveTotal(d);
  change(d, x => T.apply(x, {rows:T.restorePlan(x, recs, {now:10, run:'run-1'})}));
  assert.equal(liveTotal(d), before + 7);
  // Another device has the synced payload.
  const other = JSON.parse(JSON.stringify(d));
  change(d, x => { assert.deepEqual(T.undoRestore(x, 'run-1', {now:20}).sort(), ['rec-time-r:2026-11-03:s1', 'rec-time-r:2026-11-04:s2']); });
  assert.deepEqual(d.deleted.practices.filter(id => id.startsWith('rec-time-r:')), [], 'undo is not a deletion');
  assert.equal(liveTotal(d), before);assert.equal(oldTotal(d), before);
  for (const id of ['rec-time-r:2026-11-03:s1', 'rec-time-r:2026-11-04:s2']) assert.equal(d.practices.find(p => p.id === id).restoreUndone, true);
  assert.deepEqual(T.plan(d, recs, {now:21}), {rows:[], remove:[]});
  assert.deepEqual(T.restorePlan(d, recs, {now:21, run:'run-2'}), []);
  // The other device gets the undone rows by sync (newer updatedAt per row wins): it does not restore them again.
  for (const p of d.practices) { const at = other.practices.findIndex(x => x.id === p.id); if (at < 0) other.practices.push(p); else if ((p.updatedAt || 0) >= (other.practices[at].updatedAt || 0)) other.practices[at] = p; }
  assert.deepEqual(T.restorePlan(other, recs, {now:30, run:'run-3'}), []);
  assert.deepEqual(T.plan(other, recs, {now:30}), {rows:[], remove:[]});
  assert.equal(liveTotal(other), before);
});

test('a take held by an imported row is counted by that row, not again by the restored row', () => {
  const d = db([{id:'imp', date:'2026-11-03', songId:'s1', minutes:0, manualMinutes:0, practiceTimeSource:'unconfirmed', mediaIds:['a3'], practiceMode:'song'}], ['rec-time:2026-11-03:s1']);
  const recs = [rec('a3', 's1', 150, '2026-11-03'), rec('b3', 's1', 100, '2026-11-03')];
  const rows = T.restorePlan(d, recs, {now:10, run:'x'});
  assert.deepEqual(rows.map(r => [r.id, r.mediaIds.join(), r.minutes]), [['rec-time-r:2026-11-03:s1', 'b3', 2]]);
  change(d, x => T.apply(x, {rows}));
  runChanged(d, recs); // the engine now keeps the group: the imported row counts its own take (3)
  assert.equal(d.practices.find(p => p.id === 'imp').minutes, 3);
  assert.equal(liveTotal(d), 5);
  assert.deepEqual(T.plan(d, recs, {now:40}), {rows:[], remove:[]});
});
