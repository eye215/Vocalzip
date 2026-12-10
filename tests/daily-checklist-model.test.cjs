// 하루 체크리스트 (Phase 2 part of T2-15 · FR-J-12/13/14). Built from what is stored; never saved itself. Invented data only.
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const K = require('../app/daily-checklist-model.js');
const J = require('../app/journal-model.js');
const F = require('./helpers/planner-fixture.cjs');

test('order: 디렉션, 반복, 오늘 목표, 내 메모; the homework title comes from the homework; writes nothing', () => {
  const {db} = F.build();
  db.dailyGoals.push(
    {id:'g-own', date:'2026-11-23', title:'후렴 두 번', source:'personal', completed:false, order:2},
    {id:'g-rt', date:'2026-11-23', title:'립트릴', source:'personal', routineId:'routine:lip', completed:false, order:1});
  J.addItem(db, '2026-11-23', '스트레칭', {now:1, rand:() => .2});
  db.assignments.find(t => t.id === 'asg-long').title = '롱톤 12초 × 5';     // renamed later: shown at once
  const before = JSON.stringify(db);
  const out = K.build(db, '2026-11-23');
  assert.deepEqual(out.items.map(x => [x.kind, x.title, x.done]), [
    ['homework', '롱톤 12초 × 5', true], ['routine', '립트릴', false], ['goal', '후렴 두 번', false], ['note', '스트레칭', false]]);
  assert.deepEqual(out.counts, {done:1, total:4});
  assert.equal(JSON.stringify(db), before);
});

test('a linked recording or practice row is a chip, never a tick (FR-J-13)', () => {
  const {db} = F.build();
  db.dailyGoals.find(g => g.id === 'g-oom-24').completed = false;
  const item = K.build(db, '2026-11-24').items.find(x => x.id === 'g-oom-24');
  assert.deepEqual(item.chips, ['recording', 'record']);
  assert.equal(item.done, false);
});

test('deleted goals stay out; a goal whose homework was deleted or finished says so', () => {
  const {db} = F.build();
  db.dailyGoals.push({id:'g-x', date:'2026-11-23', title:'지운 디렉션 목표', source:'homework', sourceId:'asg-gone', completed:false},
    {id:'g-done', date:'2026-11-23', title:'고음', source:'homework', sourceId:'asg-oom-high', completed:false},
    {id:'g-del', date:'2026-11-23', title:'지운 목표', source:'personal', completed:false});
  db.deleted.dailyGoals = ['g-del'];
  const items = K.build(db, '2026-11-23').items;
  assert.equal(items.some(x => x.id === 'g-del'), false);
  assert.equal(items.find(x => x.id === 'g-x').state, 'deleted');
  assert.equal(items.find(x => x.id === 'g-done').state, 'finished');
});

test('나쁜 날 items show as 내 메모 with their tag; an empty day is an empty list', () => {
  const {db} = F.build();
  J.toggleCare(db, '2026-11-28', {key:'water', text:'물 마시기'});
  assert.deepEqual(K.build(db, '2026-11-28').items, [{kind:'note', id:'care-water', title:'물 마시기', done:true, chips:[], tag:'condition'}]);
  assert.deepEqual(K.build(db, '2026-12-01'), {date:'2026-12-01', items:[], counts:{done:0, total:0}});
});
