// 끊긴 연결 고치기 (app/link-repair-model.js): plan → apply → undo on invented data. Every value here is made up.
const test = require('node:test'), assert = require('node:assert/strict');
const R = require('../app/link-repair-model.js'), A = require('../app/link-audit-model.js');
const T = require('../app/practice-time-model.js'), W = require('../app/weekly-summary-model.js');
const TODAY = '2026-12-06';
const freeze = v => { if (v && typeof v === 'object') { Object.freeze(v); Object.values(v).forEach(freeze); } return v; };
const fixture = () => ({
  songs:[{id:'s1', title:'On My Own'}],
  assignments:[{id:'a1', title:'롱톤 10초 × 5'}, {id:'aTomb', title:'지운 표시만 남은 디렉션'}],
  practices:[
    {id:'p1', date:'2026-11-02', songId:'s1', minutes:20, manualMinutes:20, completed:['a1', 'aGone', 'aTomb'], assignmentReps:{aGone:3, a1:2}, assignmentNotes:{aGone:'잘 됨'}, mystery:{keep:true}, updatedAt:5},
    {id:'p2', date:'2026-11-03', practiceMode:'training', minutes:10, completed:['a1']},
    {id:'pDup', date:'2026-11-04', minutes:5, completed:['aGone']}, {id:'pDup', date:'2026-11-04', minutes:6, completed:['aGone']},
    {id:'pTomb', date:'2026-11-05', minutes:7, completed:['aGone']},
    {id:'pOld', date:'2026-11-06', minutes:8, completed:['aGone2'], completedGone:['aEarlier']}
  ],
  dailyGoals:[
    {id:'g1', date:'2026-11-02', title:'롱톤', source:'homework', sourceId:'aGone', completed:true, order:0, routineId:'routine:hw:aGone:2026-11-01', routine:true, extra:1},
    {id:'g2', date:'2026-12-20', title:'호흡', source:'homework', sourceId:'a1', completed:false},
    {id:'g3', date:'2026-12-20', title:'미래 디렉션', source:'homework', sourceId:'aGone', completed:false},
    {id:'monthly-plan:gone:2026-12-10', date:'2026-12-10', title:'1절 10분', source:'personal', sourceId:'monthly-plan:gone', completed:false},
    {id:'monthly-plan:ended:2026-12-10', date:'2026-12-10', title:'2절 10분', source:'personal', sourceId:'monthly-plan:ended', completed:false},
    {id:'monthly-plan:gone:2026-12-01', date:'2026-12-01', title:'지난 날', source:'personal', sourceId:'monthly-plan:gone', completed:false}
  ],
  practicePlans:[{id:'monthly-plan:ended', kind:'monthly-vocal', archived:true}],
  lessons:[{id:'l1', date:'2026-11-01', songId:'sGone'}],
  deleted:{assignments:['aTomb'], practices:['pTomb']}
});

test('plan: lists what is broken, matches the audit, and changes nothing', () => {
  const db = freeze(fixture()), before = JSON.stringify(db);
  const p = R.plan(db, {today:TODAY}), a = A.audit(db, {today:TODAY});
  assert.equal(JSON.stringify(db), before);
  for (const k of ['homework', 'planGoals', 'songs', 'recordings', 'total']) assert.equal(p.counts[k], a[k], k);
  assert.equal(p.counts.homework, 2 + 2 + 1 + 2); // p1: aGone + aTomb, pDup ×2, pOld, g1 + g3
  assert.deepEqual(p.changes.map(c => c.list + ':' + c.id), ['practices:p1', 'practices:pOld', 'dailyGoals:g1', 'dailyGoals:g3', 'dailyGoals:monthly-plan:gone:2026-12-10']);
  assert.equal(p.counts.fixable, 2 + 1 + 1 + 1 + 1);
  assert.equal(p.counts.shown, p.counts.total - p.counts.fixable);
  const show = p.items.filter(i => i.fix === 'show').map(i => i.id + ':' + i.why);
  assert.deepEqual(show, ['pDup:duplicate', 'pDup:duplicate', 'monthly-plan:ended:2026-12-10:ended-plan', 'l1:song']);
  assert.equal(R.text(p.items[0]), '11월 2일 연습 · 지워진 디렉션 2개를 ‘지켰어요’로 가리켜요');
  assert.match(R.text(p.items.find(i => i.id === 'g1')), /^11월 2일 목표 ‘롱톤’ · 지워진 디렉션을 가리켜요$/);
});

test('apply: moves dangling ids only, keeps every other field, and the audit drops to what is only shown', () => {
  const db = fixture(), p = R.plan(db, {today:TODAY});
  const r = R.apply(db, p.changes);
  assert.deepEqual(r.stale, []); assert.equal(r.done.length, 5);
  const p1 = db.practices[0];
  assert.deepEqual(p1.completed, ['a1']);
  assert.deepEqual(p1.completedGone, ['aGone', 'aTomb']);
  assert.deepEqual(p1.assignmentReps, {aGone:3, a1:2}); assert.deepEqual(p1.assignmentNotes, {aGone:'잘 됨'});
  assert.deepEqual(p1.mystery, {keep:true}); assert.equal(p1.minutes, 20); assert.equal(p1.date, '2026-11-02');
  assert.deepEqual(db.practices[5].completedGone, ['aEarlier', 'aGone2']);
  assert.deepEqual(db.practices[5].completed, []);
  const g1 = db.dailyGoals[0];
  assert.deepEqual(g1, {id:'g1', date:'2026-11-02', title:'롱톤', source:'personal', completed:true, order:0, routineId:'routine:hw:aGone:2026-11-01', routine:true, extra:1, sourceGone:{source:'homework', sourceId:'aGone'}});
  assert.equal(db.dailyGoals[1].source, 'homework'); // a live homework stays linked
  assert.deepEqual(db.dailyGoals[3].sourceGone, {source:'personal', sourceId:'monthly-plan:gone'}); assert.equal(db.dailyGoals[3].source, 'personal');
  assert.equal(db.dailyGoals[5].sourceId, 'monthly-plan:gone'); // a past day is not a broken link
  // Duplicates and tombstoned rows are untouched.
  assert.deepEqual(db.practices.filter(x => x.id === 'pDup').map(x => x.completed), [['aGone'], ['aGone']]);
  assert.deepEqual(db.practices.find(x => x.id === 'pTomb').completed, ['aGone']);
  assert.equal(db.practices.length, 6); assert.equal(db.dailyGoals.length, 6);
  const a = A.audit(db, {today:TODAY});
  assert.equal(a.homework, 2); assert.equal(a.planGoals, 1); assert.equal(a.songs, 1);
  assert.equal(R.plan(db, {today:TODAY}).counts.fixable, 0);
});

test('idempotent: a second plan has no changes and a second apply changes nothing', () => {
  const db = fixture(); R.apply(db, R.plan(db, {today:TODAY}).changes);
  const once = JSON.stringify(db), again = R.plan(db, {today:TODAY});
  assert.deepEqual(again.changes, []);
  R.apply(db, again.changes); assert.equal(JSON.stringify(db), once);
  // Replaying the first plan finds every row already changed: nothing written.
  const first = R.plan(fixture(), {today:TODAY});
  const r = R.apply(db, first.changes);
  assert.equal(r.done.length, 0); assert.equal(r.stale.length, 5); assert.equal(JSON.stringify(db), once);
});

test('undo writes the exact rows back (key order too), and skips a row changed since', () => {
  const db = fixture(), original = JSON.stringify(fixture()), p = R.plan(db, {today:TODAY});
  R.apply(db, p.changes);
  db.dailyGoals[2].title = '그 뒤에 바꾼 제목';
  const r = R.undo(db, p.changes);
  assert.deepEqual(r.stale, ['g3']); assert.equal(r.done.length, 4);
  const back = JSON.parse(original); back.dailyGoals[2] = db.dailyGoals[2];
  assert.equal(JSON.stringify(db), JSON.stringify(back));
  assert.equal(db.dailyGoals[2].sourceGone.sourceId, 'aGone');
});

test('rows with an odd existing *Gone field are shown, not changed', () => {
  const db = {assignments:[], practices:[{id:'x', completed:['a'], completedGone:'old'}], dailyGoals:[{id:'g', source:'homework', sourceId:'a', sourceGone:{source:'homework', sourceId:'b'}}]};
  const p = R.plan(db, {today:TODAY});
  assert.deepEqual(p.changes, []);
  assert.deepEqual(p.items.map(i => i.why), ['odd', 'odd']);
  assert.equal(p.counts.homework, 2);
});

test('empty or odd input does not throw', () => {
  for (const db of [null, {}, {practices:'x', dailyGoals:[null, 3]}, {practices:[{id:'p', completed:'a'}], deleted:[]}]) assert.equal(R.plan(db, {today:TODAY}).counts.total, 0);
});

test('visible numbers: practice time, homework counts and the weekly summary read the same before and after', () => {
  // As the owner's record is before any repair: no completedGone yet.
  const db = fixture(); delete db.practices[5].completedGone;
  const before = JSON.parse(JSON.stringify(db));
  R.apply(db, R.plan(db, {today:TODAY}).changes);
  const minutes = d => T.entries(d.practices).reduce((n, e) => n + e.minutes, 0);
  assert.equal(minutes(db), minutes(before));
  assert.deepEqual(T.homeworkProgress(db, 'a1'), T.homeworkProgress(before, 'a1'));
  const week = d => W.build(d, [], {weekStart:'2026-11-02', today:'2026-11-08'});
  const x = week(before), y = week(db);
  assert.equal(x.goals.homework.sessions, 4); // the removed 숙제 are still counted, as before
  assert.deepEqual(y.goals, x.goals);
  assert.deepEqual(y.practice, x.practice);
});
