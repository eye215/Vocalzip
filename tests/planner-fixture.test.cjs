// T1-01: the shared planner fixture and the no-data-loss helper test themselves. Invented data only.
const test = require('node:test'), assert = require('node:assert/strict');
const F = require('./helpers/planner-fixture.cjs');
const I = require('./helpers/integrity-count.cjs');

test('the fixture: On My Own / 롱톤, three lessons, five homework, 40 practice rows, 20 recordings, 12 annotations', () => {
  const {db, media} = F.build();
  assert.equal(db.songs.find(s => s.id === F.SONG).title, 'On My Own');
  assert.ok(db.categories.some(c => c.name === '롱톤'));
  assert.deepEqual(db.lessons.map(l => l.date), ['2026-11-07', '2026-11-14', '2026-11-21']);
  assert.equal(db.lessons[0].teacher, '김선생');
  assert.equal(db.assignments.length, 5);
  assert.equal(db.practices.length, 40);
  assert.equal(media.length, 20);
  assert.equal(db.scoreAnnotations.length, 12);
  assert.equal(db.scoreAnnotations.filter(a => a.kind === 'score-point').length, 6);
  // the double-entry cases are there
  assert.ok(db.practices.some(p => p.id === 'goal:g-oom-24') && db.practices.some(p => p.id === 'p-oom-1124-typed'));
  assert.ok(db.practices.some(p => p.id.startsWith('rec-time:2026-11-25')) && db.practices.some(p => p.practiceSetId === 'ps-1125'));
  assert.equal(db.practices.filter(p => p.practiceTimeSource === 'unconfirmed').length, 2);
  assert.equal(db.practices.filter(p => p.id === 'p-oom-1126').length, 2);
  // fresh copies
  const a = F.build(), b = F.build(); a.db.practices.length = 0; assert.equal(b.db.practices.length, 40);
  assert.equal(F.build({large:true}).db.practices.length, 1040);
});

test('snapshot counts every collection, the practice time, media ids and tombstones', () => {
  const {db, media} = F.build(), s = I.snapshot(db, media);
  assert.equal(s.collections.practices.count, 40); assert.equal(s.collections.practices.ids.length, 39);
  assert.equal(s.collections.lessons.count, 3);
  assert.equal(s.mediaIds.length, 20);
  assert.deepEqual(s.tombstones, {practices:['p-gone-1127'], media:['m-gone-1127']});
  assert.equal(typeof s.minutes, 'number'); assert.ok(s.practiceCount > 0);
  assert.equal(JSON.stringify(F.build()), JSON.stringify({db, media})); // read-only
});

test('compare / assertNoLoss: a removed record, media or tombstone is reported; additions are fine', () => {
  const {db, media} = F.build(), before = I.snapshot(db, media);
  const same = I.assertNoLoss(before, I.snapshot(db, media), {sameTime:true});
  assert.equal(same.ok, true);
  db.journals = [{id:'journal:2026-11-24'}];
  assert.deepEqual(I.compare(before, I.snapshot(db, media)).added, {journals:1});
  const lostRow = structuredClone(db); lostRow.lessons.pop();
  assert.deepEqual(I.compare(before, I.snapshot(lostRow, media)).lost, {lessons:['les-1121']});
  assert.throws(() => I.assertNoLoss(before, I.snapshot(lostRow, media)), /les-1121/);
  assert.deepEqual(I.compare(before, I.snapshot(db, media.slice(1))).lostMedia, ['m-oom-0303']);
  const noTomb = structuredClone(db); noTomb.deleted.practices = [];
  assert.deepEqual(I.compare(before, I.snapshot(noTomb, media)).lostTombstones, {practices:['p-gone-1127']});
  const moreTime = structuredClone(db); moreTime.practices.push({id:'x', date:'2026-11-29', minutes:5});
  assert.throws(() => I.assertNoLoss(before, I.snapshot(moreTime, media), {sameTime:true}), /practice time/);
});

test('the large variant stays before the main data (Jan 1 – Oct 27): the main-week numbers and the recording-time engine are unchanged', () => {
  const RT = require('../app/recording-time-model.js'), Time = require('../app/practice-time-model.js');
  const small = F.build(), big = F.build({large:true}), bulk = big.db.practices.filter(p => p.id.startsWith('bulk-'));
  assert.deepEqual([bulk[0].date, bulk.at(-1).date], ['2026-01-01', '2026-10-27']);
  const span = {from:F.WEEK.from, to:F.WEEK.to, today:F.TODAY};
  assert.deepEqual(Time.period(big.db, span), Time.period(small.db, span));
  const gone = new Set(big.db.deleted.media);
  const recs = big.media.filter(m => !gone.has(m.id) && m.songId && m.category === 'song' && m.source !== 'lesson' && m.occasion !== 'performance')
    .map(m => ({id:m.id, songId:m.songId, date:m.recordedDate, seconds:m.durationSeconds}));
  assert.deepEqual(RT.plan(big.db, recs).rows, []);
});
