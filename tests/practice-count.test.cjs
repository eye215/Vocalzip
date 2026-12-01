// Phase 1 T1-13 · T1-16 (owner decision D2, 2026-11-30): one live(practices) and one practice count in
// app/practice-time-model.js. Records under 1 minute are kept and listed; they just do not count.
const test = require('node:test'), assert = require('node:assert/strict');
const T = require('../app/practice-time-model.js');
const F = require('./helpers/planner-fixture.cjs');

test('live: one row per id (the newer wins) and no row whose id is in deleted.practices', () => {
  const db = {practices:[{id:'a', date:'2026-11-01', minutes:10, updatedAt:1}, {id:'a', date:'2026-11-01', minutes:15, updatedAt:2}, {id:'gone', date:'2026-11-01', minutes:60}, {date:'2026-11-01', minutes:3}],
    deleted:{practices:['gone']}};
  assert.deepEqual(T.live(db).map(p => [p.id, p.minutes]), [['a', 15], [undefined, 3]]);
  assert.deepEqual(T.live({}), []);
});

test('count: at least 1 minute of actual practice, after dedup; 0.5-minute and unconfirmed rows do not count', () => {
  assert.equal(T.COUNT_MIN_MINUTES, 1);
  assert.equal(T.counts({minutes:1}), true); assert.equal(T.counts({minutes:.5}), false); assert.equal(T.counts({minutes:.99}), false);
  assert.equal(T.counts({minutes:30, practiceTimeSource:'unconfirmed'}), false);
  assert.equal(T.counts({minutes:30, manualMinutes:0}), false); // merged / zeroed rows
  assert.equal(T.practiceCount([{id:'a', minutes:5}, {id:'a', minutes:5}, {id:'b', minutes:.5}, {id:'c', minutes:2}]), 2);
});

test('period: minutes, count and days of a span, up to today; the fixture week is 109 min · 7회 · 5일', () => {
  const {db} = F.build(), w = F.EXPECTED_WEEK;
  assert.deepEqual(T.period(db, {from:w.from, to:w.to, today:w.today}), {minutes:w.minutes, count:w.count, days:w.days});
  // a row after today is not counted yet
  assert.equal(T.period(db, {from:'2026-11-23', to:'2026-11-30', today:'2026-11-29'}).minutes, 109);
  assert.equal(T.period(db, {from:'2026-11-23', to:'2026-11-30', today:'2026-11-30'}).minutes, 127);
  // the 1-minute rule never hides a record: it is still in live()
  assert.ok(T.live(db).some(p => p.id === 'p-vc-1123'));
});

test('practiceDays (D2): a day counts with one counted session; a 보이스 체크-only day is 0회 · 0일 but its record stays', () => {
  const db = {practices:[{id:'vc', date:'2026-11-22', practiceMode:'training', minutes:.5, voiceCheck:{v:1}},
    {id:'a', date:'2026-11-23', minutes:.5}, {id:'b', date:'2026-11-23', minutes:.7},           // 1.2 minutes, but no 1-minute session
    {id:'c', date:'2026-11-24', minutes:3}, {id:'c', date:'2026-11-24', minutes:3}, {id:'u', date:'2026-11-25', minutes:30, practiceTimeSource:'unconfirmed'}]};
  assert.deepEqual(T.practiceDays(db.practices), ['2026-11-24']);
  assert.deepEqual(T.period(db, {from:'2026-11-22', to:'2026-11-22'}), {minutes:.5, count:0, days:0});
  assert.deepEqual(T.period(db, {from:'2026-11-22', to:'2026-11-25'}), {minutes:4.7, count:1, days:1});
  assert.equal(T.live(db).filter(p => p.date === '2026-11-22').length, 1); // still listed
});
