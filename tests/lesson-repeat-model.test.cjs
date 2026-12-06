// 반복 레슨 일정 (app/lesson-repeat-model.js): the next lesson on completion / cancel, once, on any device; nothing copied
// that belongs to the finished lesson (billingDeductionId, notes, results); 2주마다; 이번만 바꾸기; 반복 그만; an old app
// version keeps the fields. Invented lessons only.
const test = require('node:test'), assert = require('node:assert/strict');
const R = require('../app/lesson-repeat-model.js');
const M = require('../data-merge.js');
const lesson = (extra = {}) => ({id:'L1', date:'2026-12-08', startTime:'20:00', endTime:'21:00', place:'연습실 가', teacher:'가상 선생', songIds:['s1', 's2'], songId:'s1',
  status:'scheduled', feedback:'좋았어요', memo:'메모', prepMemo:'질문', recordings:[{id:'rec1', note:''}], songFeedback:{s1:'턱'}, billingDeductionId:'ded-1',
  completedAt:5, categoryLabel:'보컬', repeat:{every:7}, seriesId:'series-a', created:1, ...extra});
const store = (...lessons) => ({lessons, assignments:[], practices:[], songs:[], categories:[]});

test('addDays and the deterministic id', () => {
  assert.equal(R.addDays('2026-12-29', 7), '2027-01-05');
  assert.equal(R.addDays('2026-02-22', 14), '2026-03-08');
  assert.equal(R.nextId('series-a', '2026-12-15'), 'rep-series-a-20261215');
  assert.deepEqual(R.REPEATS.map(r => r[1]), ['안 함', '매주', '2주마다']);
});
test('completing a weekly lesson makes the next one a week later, copying only teacher, place, time and songs', () => {
  const d = store(lesson());
  d.lessons[0].status = 'done';
  const row = R.ensureNext(d, 'L1', {now:99});
  assert.deepEqual(row, {id:'rep-series-a-20261215', date:'2026-12-15', startTime:'20:00', endTime:'21:00', place:'연습실 가', teacher:'가상 선생', songIds:['s1', 's2'], songId:'s1',
    prepMemo:'', status:'scheduled', feedback:'', memo:'', recordings:[], repeat:{every:7, slot:'2026-12-15', start:'20:00', end:'21:00'}, seriesId:'series-a', created:99});
  for (const k of ['billingDeductionId', 'songFeedback', 'completedAt', 'categoryLabel']) assert.equal(k in row, false, k);
  // The finished lesson is not changed.
  assert.deepEqual(d.lessons[0], {...lesson(), status:'done'});
  // Once only: a second tap (예정으로 되돌리기 → 완료) or the same tap again makes nothing.
  assert.equal(R.ensureNext(d, 'L1'), null);
  assert.equal(d.lessons.length, 2);
});
test('2주마다 and cancelling (이번 주 쉬기) also make the next one', () => {
  const d = store(lesson({repeat:{every:14}, status:'cancelled'}));
  assert.equal(R.ensureNext(d, 'L1').date, '2026-12-22');
});
test('no duplicate across two devices: both make the same id, the merge keeps one row', () => {
  const phone = store(lesson({status:'done'})), pad = store(lesson({status:'done'}));
  R.ensureNext(phone, 'L1', {now:10}); R.ensureNext(pad, 'L1', {now:11});
  const out = M.merge(phone, pad).data;
  assert.deepEqual(out.lessons.map(l => l.id), ['L1', 'rep-series-a-20261215']);
  // A third device that already has the merged rows does not make another.
  assert.equal(R.ensureNext(out, 'L1'), null);
});
test('not made when deleted, when a later lesson of the series exists, or when that day has a lesson', () => {
  const deleted = {...store(lesson({status:'done'})), deleted:{lessons:['rep-series-a-20261215']}};
  assert.equal(R.ensureNext(deleted, 'L1'), null);
  const later = store(lesson({status:'done'}), lesson({id:'L2', date:'2026-12-20', status:'scheduled'}));
  assert.equal(R.ensureNext(later, 'L1'), null); // completing an older lesson of the series: it carries on from L2
  const busy = store(lesson({status:'done'}), {id:'other', date:'2026-12-15', status:'scheduled'});
  assert.equal(R.ensureNext(busy, 'L1'), null);
  const plain = store(lesson({repeat:undefined, status:'done'}));
  assert.equal(R.ensureNext(plain, 'L1'), null);
});
test('이번만 바꾸기: moving one lesson\'s day or time does not move the next one; the rule keeps the regular day and time', () => {
  const d = store({id:'N', date:'2026-12-01', startTime:'19:00', endTime:'20:00', status:'scheduled'});
  R.setRepeat(d, 'N', 7, {uid:'u1'});
  assert.deepEqual(d.lessons[0].repeat, {every:7, slot:'2026-12-01', start:'19:00', end:'20:00'});
  // This week only: Wednesday 20:30 instead of Tuesday 19:00 (the sheet's normal save, Object.assign of the fields).
  Object.assign(d.lessons[0], {date:'2026-12-02', startTime:'20:30', endTime:'21:30', status:'done'});
  const next = R.ensureNext(d, 'N', {now:5});
  assert.deepEqual([next.date, next.startTime, next.endTime, next.repeat], ['2026-12-08', '19:00', '20:00', {every:7, slot:'2026-12-08', start:'19:00', end:'20:00'}]);
  // Moved a day earlier (Monday): still the next Tuesday after it, never the slot it was moved from.
  Object.assign(next, {date:'2026-12-07', status:'cancelled'});
  assert.equal(R.ensureNext(d, next.id).date, '2026-12-15');
  // Moved past the next slot: the first slot after it.
  const far = store({id:'F', date:'2026-12-10', startTime:'19:00', status:'done', repeat:{every:7, slot:'2026-12-01'}, seriesId:'series-f'});
  assert.equal(R.ensureNext(far, 'F').date, '2026-12-15');
  // A rule from before the slot existed ({every} only): the lesson's own date and time.
  const plain = store({id:'P', date:'2026-12-01', startTime:'18:00', endTime:'19:00', status:'done', repeat:{every:14}, seriesId:'series-p'});
  const made = R.ensureNext(plain, 'P');
  assert.deepEqual(['date', 'startTime', 'endTime'].map(k => made[k]), ['2026-12-15', '18:00', '19:00']);
  // A broken rule time is not copied.
  const odd = store({id:'O', date:'2026-12-01', startTime:'18:00', status:'done', repeat:{every:7, slot:'2026-12-01', start:'8pm'}, seriesId:'series-o'});
  assert.equal(R.ensureNext(odd, 'O').startTime, '18:00');
});
test('반복 on the sheet: series id given once, 매주 → 2주마다, 반복 그만 takes the rule off the latest lesson only', () => {
  const d = store({id:'N', date:'2026-12-01', startTime:'19:00', status:'scheduled'});
  R.setRepeat(d, 'N', 7, {uid:'u1'});
  assert.deepEqual([d.lessons[0].repeat, d.lessons[0].seriesId], [{every:7, slot:'2026-12-01', start:'19:00'}, 'series-u1']);
  R.setRepeat(d, 'N', 14, {uid:'u2'});
  assert.deepEqual([d.lessons[0].repeat, d.lessons[0].seriesId], [{every:14, slot:'2026-12-01', start:'19:00'}, 'series-u1']);
  d.lessons[0].status = 'done'; R.ensureNext(d, 'N');
  assert.equal(R.ruleOf(d, d.lessons[0]), 14);
  R.setRepeat(d, 'N', 0); // from the old lesson's sheet: the rule comes off the latest one
  assert.deepEqual(d.lessons[0].repeat, {every:14, slot:'2026-12-01', start:'19:00'}); // past lesson unchanged
  assert.equal('repeat' in d.lessons[1], false);
  assert.equal(d.lessons[1].seriesId, 'series-u1');
  d.lessons[1].status = 'done';
  assert.equal(R.ensureNext(d, d.lessons[1].id), null); // stopped: nothing more
  assert.throws(() => R.setRepeat(d, 'N', 5), /반복/);
});
test('an old app version: the fields stay through its edit (Object.assign) and the merge', () => {
  const row = lesson();
  Object.assign(row, {date:'2026-12-09', startTime:'19:00'}); // the old sheet's save
  assert.deepEqual([row.repeat, row.seriesId], [{every:7}, 'series-a']);
  const out = M.merge(store({...row, updatedAt:2}), store({...lesson(), updatedAt:1})).data;
  assert.deepEqual(out.lessons[0].repeat, {every:7});
});
