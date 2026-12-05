// 하루 일지 model (Phase 2, T2-01 · 10 §3 journal-model). Invented data only (tests/helpers/planner-fixture.cjs).
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const J = require('../app/journal-model.js');
const Merge = require('../data-merge.js');
const F = require('./helpers/planner-fixture.cjs');
const fresh = () => F.build();

test('id is journal:<date>, one row a day, saved again = the same row', () => {
  const {db} = fresh();
  const row = J.save(db, '2026-11-25', {memo:'고음 앞에서 숨이 짧았다', satisfaction:4}, {now:1000});
  assert.equal(row.id, 'journal:2026-11-25');
  assert.deepEqual(Object.keys(row).sort(), ['created', 'date', 'id', 'memo', 'satisfaction']);
  J.save(db, '2026-11-25', {memo:'다시 씀', satisfaction:3, nextGoal:'후렴 숨 위치'}, {now:2000});
  assert.equal(db.journals.length, 1);
  assert.equal(db.journals[0].memo, '다시 씀');
  assert.equal(db.journals[0].created, 1000);
  assert.equal(J.get(db, '2026-11-25').nextGoal, '후렴 숨 위치');
});

test('stores no time, session list, recording id or analysis (P1, P3, P4)', () => {
  const {db} = fresh();
  const row = J.save(db, '2026-11-24', {memo:'메모', satisfaction:5, nextGoal:'목표', links:['https://example.invalid/a'], checklist:[{text:'물 마시기'}],
    minutes:30, practices:['p1'], mediaIds:['m-oom-24a'], analysis:{x:1}});
  for (const k of ['minutes', 'manualMinutes', 'practices', 'mediaIds', 'mediaId', 'analysis', 'metrics', 'sessions']) assert.equal(k in row, false, k);
  assert.deepEqual(row.links, [{url:'https://example.invalid/a'}]);
});

test('2,000 characters is the memo limit: 2,000 saves, 2,001 is refused (never cut)', () => {
  const {db} = fresh();
  J.save(db, '2026-11-24', {memo:'가'.repeat(2000)});
  assert.equal(J.get(db, '2026-11-24').memo.length, 2000);
  assert.throws(() => J.save(db, '2026-11-24', {memo:'가'.repeat(2001)}), /2,000자/);
  assert.equal(J.get(db, '2026-11-24').memo.length, 2000, 'the earlier text is kept as it was');
  assert.throws(() => J.save(db, '2026-11-24', {nextGoal:'나'.repeat(201)}), /200자/);
  assert.throws(() => J.save(db, '2026-11-24', {links:['http://example.invalid']}), /https/);
  assert.throws(() => J.save(db, '2026-11-24', {links:Array.from({length:6}, (_, i) => 'https://example.invalid/' + i)}), /5개/);
  assert.throws(() => J.save(db, '2026-11-24', {satisfaction:6}), /1–5/);
});

test('an empty journal is not saved; a cleared field loses its key; unknown fields stay', () => {
  const {db} = fresh();
  assert.throws(() => J.save(db, '2026-11-24', {memo:'  ', nextGoal:''}), e => e.code === 'empty');
  assert.equal((db.journals || []).length, 0);
  const row = J.save(db, '2026-11-24', {memo:'메모', satisfaction:2});
  row.futureField = {keep:true};
  J.save(db, '2026-11-24', {memo:'메모만'});
  assert.equal('satisfaction' in J.get(db, '2026-11-24'), false);
  assert.deepEqual(J.get(db, '2026-11-24').futureField, {keep:true});
});

test('day(): reads the day\'s practices, recordings and lessons; T and N as practice-time-model; writes nothing', () => {
  const {db, media} = fresh();
  const before = JSON.stringify(db);
  const d = J.day(db, '2026-11-24', {media, dateOf:m => m.recordedDate || ''});
  assert.deepEqual(d.practices.map(p => p.id).sort(), ['goal:g-oom-24', 'p-oom-1124-typed']);
  assert.equal(d.minutes, 40); assert.equal(d.count, 2);
  assert.deepEqual(d.recordings.map(m => m.id), ['m-oom-24a']);
  assert.deepEqual(d.loose, []);
  assert.equal(d.journal, null);
  // A day with a lesson: its recording belongs to the lesson, not to "따로 남긴 녹음".
  const lessonDay = J.day(db, '2026-11-21', {media, dateOf:m => m.recordedDate || ''});
  assert.deepEqual(lessonDay.lessons.map(l => l.id), ['les-1121']);
  assert.equal(lessonDay.loose.some(m => m.id === 'm-les-1121'), false);
  // Deleted rows and recordings stay out (11/27).
  const gone = J.day(db, '2026-11-27', {media, dateOf:m => m.recordedDate || ''});
  assert.deepEqual(gone.practices, []); assert.deepEqual(gone.recordings, []); assert.equal(gone.empty, true);
  // Imported takes without time (G3, 11/20): 0 minutes of their own.
  const g3 = J.day(db, '2026-11-20', {media, dateOf:m => m.recordedDate || ''});
  assert.ok(g3.practices.some(p => p.id === 'p-import-1120-a'));
  assert.equal(g3.minutes, g3.practices.filter(p => p.practiceTimeSource !== 'unconfirmed').reduce((n, p) => n + p.manualMinutes, 0));
  assert.equal(JSON.stringify(db), before);
});

test('saving a journal changes no practice time (T unchanged)', () => {
  const {db} = fresh();
  const T = require('../app/practice-time-model.js'), total = () => T.live(db).reduce((n, p) => n + T.actualMinutes(p), 0);
  const was = total(), practices = JSON.stringify(db.practices);
  J.save(db, '2026-11-25', {memo:'일지', satisfaction:4});
  assert.equal(total(), was); assert.equal(JSON.stringify(db.practices), practices);
});

test('remove(): only the journal goes; practices, goals and conditions stay', () => {
  const {db} = fresh();
  J.save(db, '2026-11-24', {memo:'지울 일지'});
  db.conditions = [{id:'condition:2026-11-24:day', date:'2026-11-24', phase:'day', throat:3, created:1}];
  const keep = JSON.stringify([db.practices, db.dailyGoals, db.conditions]);
  assert.equal(J.remove(db, '2026-11-24'), 1);
  assert.equal(J.get(db, '2026-11-24'), null);
  assert.equal(JSON.stringify([db.practices, db.dailyGoals, db.conditions]), keep);
});

test('tombstone: a deleted journal does not come back in a merge either way, and writing the day again survives the sync', () => {
  const {db} = fresh();
  J.save(db, '2026-11-24', {memo:'폰에서 쓴 일지'}, {now:100});
  const tablet = JSON.parse(JSON.stringify(db));
  tablet.journals[0].updatedAt = 100;
  // Phone deletes (core.js would add the tombstone; the same shape here).
  J.remove(db, '2026-11-24');
  db.deleted = {...db.deleted, journals:['journal:2026-11-24']}; db.deletedAt = {...db.deletedAt, journals:{'journal:2026-11-24':{at:200, seen:100}}};
  // The tablet edits later, without having seen the deletion: deletion still wins (permanent-deletion policy).
  tablet.journals[0].memo = '태블릿에서 고침'; tablet.journals[0].updatedAt = 300;
  for (const [a, b] of [[db, tablet], [tablet, db]]) {
    const out = Merge.merge(a, b).data;
    assert.equal(J.get(out, '2026-11-24'), null);
    assert.ok(out.deleted.journals.includes('journal:2026-11-24'));
  }
  // Written again on the phone after the deletion: a new row id, which the tombstone does not hide.
  const again = J.save(db, '2026-11-24', {memo:'다시 쓴 일지'}, {now:400, rand:() => .5});
  assert.match(again.id, /^journal:2026-11-24:[0-9a-z]+$/);
  for (const [a, b] of [[db, tablet], [tablet, db]]) assert.equal(J.get(Merge.merge(a, b).data, '2026-11-24').memo, '다시 쓴 일지');
});

test('two devices make the same day: one row (deterministic id), the newer wins', () => {
  const a = {...fresh().db}, b = {...fresh().db};
  J.save(a, '2026-11-25', {memo:'A'}, {now:1}); a.journals[0].updatedAt = 10;
  J.save(b, '2026-11-25', {memo:'B'}, {now:2}); b.journals[0].updatedAt = 20;
  const out = Merge.merge(a, b).data;
  assert.equal(out.journals.length, 1); assert.equal(out.journals[0].memo, 'B');
});

test('내 메모 items: added, ticked, an item equal to a goal of the day is refused (FR-J-14 ④), the check lives in one place', () => {
  const {db} = fresh();
  db.dailyGoals.push({id:'g-lip', date:'2026-11-25', title:'립트릴 5분', source:'personal', completed:false});
  const goals = JSON.stringify(db.dailyGoals);
  assert.throws(() => J.addItem(db, '2026-11-25', '  립트릴   5분 '), e => e.code === 'duplicate-goal');
  assert.equal(J.get(db, '2026-11-25'), null, 'nothing saved');
  J.addItem(db, '2026-11-25', '스트레칭', {now:1, rand:() => .1});
  const item = J.get(db, '2026-11-25').checklist[0];
  assert.equal(item.done, false);
  J.setItem(db, '2026-11-25', item.id, true);
  assert.equal(J.get(db, '2026-11-25').checklist[0].done, true);
  assert.equal(JSON.stringify(db.dailyGoals), goals, 'goals untouched');
  assert.throws(() => J.addItem(db, '2026-11-25', '가'.repeat(81)), /80자/);
  // Removing the only item of an item-only journal removes the journal.
  J.removeItem(db, '2026-11-25', item.id);
  assert.equal(J.get(db, '2026-11-25'), null);
});

test('나쁜 날 체크리스트: a tap keeps a tagged item, a second tap unticks it', () => {
  const {db} = fresh();
  J.toggleCare(db, '2026-11-25', {key:'water', text:'물 마시기'});
  assert.deepEqual(J.get(db, '2026-11-25').checklist, [{id:'care-water', text:'물 마시기', done:true, tag:'condition'}]);
  J.toggleCare(db, '2026-11-25', {key:'water', text:'물 마시기'});
  assert.equal(J.get(db, '2026-11-25').checklist[0].done, false);
});

test('내일 목표로 담기: one goal on the next day, a second tap adds nothing (FR-J-07)', () => {
  const {db} = fresh();
  J.save(db, '2026-11-30', {nextGoal:'후렴 숨 위치'});
  let n = 0; const uid = () => 'g-new-' + (++n);
  const first = J.tomorrowGoal(db, '2026-11-30', {uid});
  assert.equal(first.added, true);
  assert.deepEqual({...first.goal, order:undefined}, {id:'g-new-1', date:'2026-12-01', title:'후렴 숨 위치', source:'personal', sourceId:'journal:2026-11-30', completed:false, order:undefined});
  const second = J.tomorrowGoal(db, '2026-11-30', {uid});
  assert.equal(second.added, false);
  assert.equal(db.dailyGoals.filter(g => g.sourceId === 'journal:2026-11-30').length, 1);
  // Deleting the journal leaves the goal (06 #20).
  J.remove(db, '2026-11-30');
  assert.equal(db.dailyGoals.filter(g => g.sourceId === 'journal:2026-11-30').length, 1);
});

test('budget: a year of ordinary journals stays well under the 300KB planner budget', () => {
  const db = {journals:[]};
  for (let i = 0; i < 365; i++) J.save(db, J.shift('2026-01-01', i), {memo:'오늘은 고음 앞에서 숨을 미리 채우는 연습을 했다. '.repeat(8).slice(0, 300), satisfaction:1 + i % 5, nextGoal:'후렴 숨 위치 다시'}, {now:1e12 + i});
  const chars = JSON.stringify(db.journals).length;
  assert.ok(chars < 300 * 1024, chars + ' chars');
});
