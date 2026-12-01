// 같은 연습 겹침 → 합치기 제안 (app/practice-overlap-model.js, T1-17/T1-18): detection only reads; merge/undo never
// delete a row; a merged row counts 0 in this app AND in old apps (manualMinutes ?? minutes). Node only; invented data.
const test = require('node:test'), assert = require('node:assert/strict');
const O = require('../app/practice-overlap-model.js'), Time = require('../app/practice-time-model.js'), Rec = require('../app/recording-time-model.js');
const F = require('./helpers/overlap-fixture.cjs');
const total = (db, date) => Time.entries(db.practices).filter(e => !date || e.date === date).reduce((n, e) => n + e.minutes, 0);
// What an app from before this change reads: no mergedInto, no VzipPracticeTime rule changes.
const oldTotal = (db, date) => db.practices.filter(p => p.date === date && p.practiceTimeSource !== 'unconfirmed').reduce((n, p) => n + (Number(p.manualMinutes ?? p.minutes) || 0), 0);
const frozen = db => JSON.stringify(db);

test('G2 (E2E-15): typed 20 + goal 20 = 40 → one suggestion; merge keeps a row of 20, the other row stays with manualMinutes 0; undo → 40', () => {
  const db = F.g2();
  assert.equal(total(db, F.D24), 40);
  const before = frozen(db), list = O.suggest(db, {date:F.D24});
  assert.equal(frozen(db), before, 'detection writes nothing');
  assert.equal(list.length, 1);
  const [s] = list;
  assert.equal(s.kind, 'goal');
  assert.deepEqual(s.ids.slice().sort(), ['goal:g-oom', 'p-oom-typed']);
  assert.equal(s.keepId, 'goal:g-oom', 'default keeps the row with the goal and the recording');
  assert.equal(s.before, 40);assert.equal(O.after(s), 20);assert.equal(O.after(s, 'p-oom-typed'), 20);
  const rows = db.practices.length;
  assert.deepEqual(O.merge(db, {ids:s.ids, keepId:s.keepId, now:1000}), ['p-oom-typed']);
  assert.equal(db.practices.length, rows, 'no row deleted');
  const other = db.practices.find(p => p.id === 'p-oom-typed');
  assert.deepEqual({m:other.manualMinutes, min:other.minutes, src:other.practiceTimeSource, into:other.mergedInto, from:other.mergedFrom},
    {m:0, min:20, src:'manual', into:'goal:g-oom', from:{manualMinutes:20, minutes:20, practiceTimeSource:'manual', at:1000}});
  assert.equal(total(db, F.D24), 20);
  assert.equal(oldTotal(db, F.D24), 20, 'an old app (manualMinutes ?? minutes) counts the merged row 0');
  assert.equal(Time.actualMinutes(other), 0);
  assert.deepEqual(O.suggest(db, {date:F.D24}), [], 'merged: asked no more');
  assert.deepEqual(O.mergedRows(db, {date:F.D24}), [{id:'p-oom-typed', into:'goal:g-oom', orphan:false, minutes:20}]);
  assert.deepEqual(O.undo(db, {keepId:'goal:g-oom', now:2000}), ['p-oom-typed']);
  const back = db.practices.find(p => p.id === 'p-oom-typed');
  assert.equal(back.mergedInto, undefined);assert.equal(back.mergedFrom, undefined);
  assert.deepEqual([back.manualMinutes, back.minutes, back.practiceTimeSource], [20, 20, 'manual']);
  assert.equal(total(db, F.D24), 40);assert.equal(oldTotal(db, F.D24), 40);
  assert.equal(db.practices.length, rows);
});

test('G1 (E2E-16): timer 30 + automatic recording row 5 = 35 → one suggestion; merge → 30 and the recording joins the timer row; the recording engine leaves both rows alone; undo → 35', () => {
  const db = F.g1(), recs = F.g1Recordings();
  // The engine's own state is settled before the suggestion (nothing to write).
  assert.deepEqual(Rec.plan(db, recs.map(r => ({id:r.id, songId:r.songId, date:r.date, seconds:r.seconds}))), {rows:[], remove:[]});
  assert.equal(total(db, F.D25), 35);
  const [s, ...more] = O.suggest(db, {date:F.D25, recordings:recs});
  assert.equal(more.length, 0);assert.equal(s.kind, 'timer');assert.equal(s.keepId, 'p-timer');
  assert.equal(O.after(s), 30);
  O.merge(db, {ids:s.ids, keepId:s.keepId, now:1000});
  const timer = db.practices.find(p => p.id === 'p-timer'), auto = db.practices.find(p => p.id === F.AUTO25);
  assert.deepEqual(timer.mediaIds, ['m-oom-25a']);
  assert.deepEqual([auto.manualMinutes, auto.practiceTimeSource, auto.mergedInto, auto.mergedFrom.linkedMediaIds], [0, 'manual', 'p-timer', ['m-oom-25a']]);
  assert.equal(total(db, F.D25), 30);assert.equal(oldTotal(db, F.D25), 30);
  // The automatic-row engine (app/recording-time-model.js) neither removes nor remakes the merged row.
  const recIn = recs.map(r => ({id:r.id, songId:r.songId, date:r.date, seconds:r.seconds}));
  assert.deepEqual(Rec.plan(db, recIn), {rows:[], remove:[]});
  O.undo(db, {ids:[F.AUTO25], now:2000});
  assert.deepEqual(timer.mediaIds, [], 'the recording leaves the timer row again');
  assert.deepEqual([auto.manualMinutes, auto.practiceTimeSource, auto.mergedInto], [5, 'recording', undefined]);
  assert.deepEqual(Rec.plan(db, recIn), {rows:[], remove:[]}, 'after undo the engine finds its row as it was');
  assert.equal(total(db, F.D25), 35);
});

test('G1: a recording made long before the timer ran, or longer than it, is not suggested', () => {
  const far = F.g1Recordings().map(r => ({...r, created:r.created - 5 * 3600 * 1000}));
  assert.deepEqual(O.suggest(F.g1(), {date:F.D25, recordings:far}), []);
  const db = F.g1();db.practices.find(p => p.id === 'p-timer').manualMinutes = 3;
  assert.deepEqual(O.suggest(db, {date:F.D25}), []);
});

test('import (E2E-17): typed 25 + two imported rows (0) → one suggestion; merge links both files to the typed row, total stays 25; undo', () => {
  const db = F.imports();
  assert.equal(total(db, F.D20), 25);
  const list = O.suggest(db, {date:F.D20});
  assert.equal(list.length, 1);
  const [s] = list;
  assert.equal(s.kind, 'import');assert.equal(s.keepId, 'p-oom-20');assert.equal(s.keys.length, 2);
  assert.deepEqual(s.ids.slice().sort(), ['imp-a', 'imp-b', 'p-oom-20']);
  assert.equal(O.after(s), 25);
  O.merge(db, {ids:s.ids, keepId:s.keepId, now:1000});
  const kept = db.practices.find(p => p.id === 'p-oom-20');
  assert.deepEqual(kept.mediaIds, ['m-imp-a', 'm-imp-b']);
  for (const id of ['imp-a', 'imp-b']) {
    const p = db.practices.find(x => x.id === id);
    assert.deepEqual([p.manualMinutes, p.mergedInto, p.mergedFrom.practiceTimeSource], [0, 'p-oom-20', 'unconfirmed']);
  }
  assert.equal(total(db, F.D20), 25, 'recording length is never added');
  // The engine sees time entered for the song: nothing to make, nothing to remove.
  assert.deepEqual(Rec.plan(db, F.importRecordings()), {rows:[], remove:[]});
  O.undo(db, {ids:['imp-a'], now:2000});
  assert.deepEqual(kept.mediaIds, ['m-imp-b'], 'only the undone row\'s file leaves');
  assert.equal(db.practices.find(p => p.id === 'imp-a').practiceTimeSource, 'unconfirmed');
  O.undo(db, {keepId:'p-oom-20', now:3000});
  assert.deepEqual(kept.mediaIds, []);
  assert.equal(total(db, F.D20), 25);assert.equal(db.practices.length, 3);
});

test('normal data gives zero suggestions', () => {
  for (const [name, db] of Object.entries(F.normal())) assert.deepEqual(O.suggest(db), [], name);
});

test('a dismissed pair is not asked again; the marks stay small', () => {
  const db = F.g2(), [s] = O.suggest(db);
  assert.deepEqual(O.suggest(db, {dismissed:s.keys}), []);
  assert.deepEqual(O.suggest(db, {dismissed:new Set(s.keys)}), []);
  let marks = O.readMarks(null);
  assert.deepEqual(marks, {ok:[], asked:'', snoozed:''});
  for (let i = 0; i < 260; i++) marks.ok.push('a' + i + '|b' + i);
  marks.asked = F.D24;
  const text = O.writeMarks(marks), back = O.readMarks(text);
  assert.equal(back.ok.length, O.MAX_KEPT);assert.equal(back.ok.at(-1), 'a259|b259');assert.equal(back.asked, F.D24);
  assert.deepEqual(O.readMarks('{broken'), {ok:[], asked:'', snoozed:''});
});

test('merge and undo refuse stale input and keep data as it was', () => {
  const db = F.g2(), before = frozen(db);
  assert.throws(() => O.merge(db, {ids:['p-oom-typed', 'goal:g-oom'], keepId:'nope'}));
  assert.throws(() => O.merge(db, {ids:['ghost', 'goal:g-oom'], keepId:'goal:g-oom'}));
  assert.equal(frozen(db), before);
  O.merge(db, {ids:['p-oom-typed', 'goal:g-oom'], keepId:'goal:g-oom', now:5});
  assert.throws(() => O.merge(db, {ids:['p-oom-typed', 'goal:g-oom'], keepId:'goal:g-oom'}), /이미 합친/);
  // Time typed again on the merged row (e.g. in an old app) is the person's latest word: undo keeps it.
  Object.assign(db.practices.find(p => p.id === 'p-oom-typed'), {manualMinutes:15, minutes:15});
  O.undo(db, {keepId:'goal:g-oom', now:6});
  const p = db.practices.find(x => x.id === 'p-oom-typed');
  assert.deepEqual([p.manualMinutes, p.mergedInto], [15, undefined]);
});

test('a merged row whose kept row was deleted is listed as orphan (its undo brings the time back)', () => {
  const db = F.g2();
  O.merge(db, {ids:['p-oom-typed', 'goal:g-oom'], keepId:'goal:g-oom', now:5});
  db.deleted = {practices:['goal:g-oom']};
  assert.deepEqual(O.mergedRows(db, {date:F.D24}).map(r => [r.id, r.orphan]), [['p-oom-typed', true]]);
  assert.equal(O.dayTotal(db, F.D24), 0);
  O.undo(db, {ids:['p-oom-typed'], now:6});
  assert.equal(O.dayTotal(db, F.D24), 20);
});

test('hotfix rows (2026-11-30): a restored rec-time-r: row is an automatic row (G1 with a timer); retired 0-minute rows are never one side of a pair', () => {
  // The restored row of 지난 녹음 복구 counts a take's length like 'rec-time:'.
  const db = F.g1(), recs = F.g1Recordings(), recIn = recs.map(r => ({id:r.id, songId:r.songId, date:r.date, seconds:r.seconds}));
  const auto = db.practices.find(p => p.id === F.AUTO25);
  Object.assign(auto, {id:Rec.restoreId(F.D25, 'song-oom'), restored:true, restoredRun:'r1'});
  db.deleted = {practices:[F.AUTO25]};                                   // the pre-hotfix tombstone the restore answers
  assert.deepEqual(Rec.plan(db, recIn).rows, [], 'the engine keeps the restored row as it is');
  const [s, ...more] = O.suggest(db, {date:F.D25, recordings:recs});
  assert.equal(more.length, 0); assert.equal(s.kind, 'timer'); assert.equal(s.keepId, 'p-timer');
  assert.deepEqual(s.rows.map(r => r.source).sort(), ['recording', 'timer']);
  O.merge(db, {ids:s.ids, keepId:s.keepId, now:1000});
  assert.equal(total(db, F.D25), 30);
  assert.deepEqual(Rec.plan(db, recIn).rows, [], 'a merged restored row is the person\'s: the engine leaves it');
  O.undo(db, {ids:[auto.id], now:2000});
  assert.equal(total(db, F.D25), 35);
  assert.deepEqual(Rec.plan(db, recIn).rows, []);
  // Retired rows (machine-kept at 0 minutes; restoreUndone too) beside a timer, a typed row and imported rows: no pair.
  const retired = (id, extra = {}) => ({...Rec.retire({...F.autoRow(F.D20, 3, ['m-imp-a']), id}, 1), ...extra});
  const quiet = F.base([F.timerRow(F.D20, 30), F.row('p-oom-20', F.D20, 25), retired('rec-time:' + F.D20 + ':song-oom'),
    retired(Rec.restoreId(F.D20, 'song-oom'), {restoreUndone:true, restored:true, restoredRun:'r1'})]);
  const before = frozen(quiet);
  assert.deepEqual(O.suggest(quiet), []);
  assert.equal(frozen(quiet), before);
});
