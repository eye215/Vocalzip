// Phase 1 (T1-11 · T1-13 · T1-14 · T1-16, FR-X-04/06/07): the same fake data gives the same week, the same practice
// minutes and the same practice count on every screen model — 오늘 (home week + today card), 주간 요약, 성장 기간
// (한 것 and 나's 연습량), 기록 (week strip + month summary) and the one definition in app/practice-time-model.js.
// The browser half (the screens themselves, 연습 시간 자세히 included) is tests/cross-screen-numbers.spec.cjs.
const test = require('node:test'), assert = require('node:assert/strict');
require('../app/local-day.js').setZone('Asia/Seoul');
const F = require('./helpers/planner-fixture.cjs'), I = require('./helpers/integrity-count.cjs');
const Time = require('../app/practice-time-model.js');
const Home = require('../app/student-home-model.js');
const TodayCard = require('../app/today-card.js');
const Weekly = require('../app/weekly-summary-model.js');
const GM = require('../app/growth-month-model.js');
const ME = require('../app/growth-me-model.js');
const Rec = require('../app/record-week-model.js');
const Cal = require('../app/calendar-summary.js');

const W = F.EXPECTED_WEEK;
const entries = db => Time.entries(Time.live(db)); // what VZ.timeEntries gives the home

test('home week = 기록 week = 주간 요약 week = 성장 week (Monday–Sunday), for every day of the week', () => {
  const {db, media} = F.build();
  for (let d = W.from; d <= W.to; d = F.shift(d, 1)) {
    const home = Home.build(db, {today:W.today, weekStart:d, timeEntries:entries(db)}).week;
    const weekly = Weekly.build(db, media, {today:W.today, weekStart:d, growth:false});
    const growth = GM.period('week', d);
    const rec = Rec.weekDays(d);
    assert.deepEqual([home.start, home.end], [W.from, W.to], d);
    assert.deepEqual([weekly.start, weekly.end], [W.from, W.to], d);
    assert.deepEqual([growth.from, growth.to], [W.from, W.to], d);
    assert.deepEqual([rec[0], rec[6]], [W.from, W.to], d);
    assert.deepEqual(home.days.map(x => x.date), rec, d);
  }
  // Sunday night belongs to the week that started on Monday; Monday starts the next one — on every screen.
  assert.equal(Rec.weekStart('2026-11-29'), '2026-11-23'); assert.equal(Weekly.monday('2026-11-29'), '2026-11-23');
  assert.equal(Rec.weekStart('2026-11-30'), '2026-11-30'); assert.equal(GM.period('week', '2026-11-30').from, '2026-11-30');
});

test('the same week total and practice count on every screen model (G1 · G2 · duplicate id · deleted row · 0.5-minute rows)', () => {
  const {db, media} = F.build(), before = I.snapshot(db, media);
  const span = {from:W.from, to:W.to, today:W.today};
  const one = Time.period(db, span);
  assert.deepEqual(one, {minutes:W.minutes, count:W.count, days:W.days});
  const home = Home.build(db, {today:W.today, weekStart:W.from, timeEntries:entries(db)}).week;
  const homeFallback = Home.build(db, {today:W.today, weekStart:W.from}).week; // the model without the app's entries
  const weekly = Weekly.build(db, media, {today:W.today, weekStart:W.from, growth:false});
  const done = GM.done(db, media, {...GM.period('week', W.today), today:W.today});
  const me = ME.practice(db, span);
  const mix = ME.mix(db, [], span);
  // 기록 tab: the day ring / day total adds live(practices) of the day
  const recordDay = d => Time.live(db).filter(p => p.date === d).reduce((n, p) => n + Time.actualMinutes(p), 0);
  const recordWeek = Rec.weekDays(W.today).reduce((n, d) => n + recordDay(d), 0);
  for (const [name, minutes] of [['home', home.actualMinutes], ['home (model default)', homeFallback.actualMinutes], ['주간 요약', weekly.practice.minutes],
    ['성장 한 것', done.minutes], ['성장 나 연습량', me.total], ['연습 구성 합계', mix.total], ['기록 week strip', recordWeek]])
    assert.equal(minutes, W.minutes, name);
  for (const [name, count] of [['주간 요약', weekly.practice.count], ['성장 한 것', done.count]]) assert.equal(count, W.count, name);
  for (const [name, days] of [['주간 요약', weekly.practice.days], ['성장 한 것', done.days], ['성장 나', me.practised]]) assert.equal(days, W.days, name);
  // the 주간 요약 song rows add up to the same count
  assert.equal(weekly.practice.topSongs.reduce((n, x) => n + x.sessions, 0), W.count);
  // home day = today card day = 기록 day (11/24, the G2 day: 20 typed + 20 by the goal = 40, not merged in Phase 1)
  const card = TodayCard.build(db, {today:'2026-11-24'});
  const cardMinutes = card.plan.reduce((n, x) => n + x.minutes, 0) + card.extra.reduce((n, x) => n + x.minutes, 0);
  const homeDay = home.days.find(x => x.date === '2026-11-24').minutes;
  assert.deepEqual([homeDay, cardMinutes, recordDay('2026-11-24')], [40, 40, 40]);
  // 11/26: the same id saved twice counts once (15, the newer), on the home, the today card and the 기록 day
  const card26 = TodayCard.build(db, {today:'2026-11-26'});
  assert.equal(home.days.find(x => x.date === '2026-11-26').minutes, 15.5);
  assert.equal(recordDay('2026-11-26'), 15.5);
  assert.equal(card26.extra.filter(x => x.id === 'p-oom-1126').length, 1);
  // looking writes nothing
  I.assertNoLoss(before, I.snapshot(db, media), {sameTime:true});
  assert.equal(JSON.stringify({db, media}), JSON.stringify(F.build()));
});

test('the 기록 month summary total = the home definition for the month; song time is its own line', () => {
  const {db, media} = F.build();
  const month = Cal.summarize(db, media, '2026-11', m => Weekly.mediaDate(m), W.today);
  const done = GM.done(db, media, {...GM.period('month', W.today), today:W.today});
  const one = Time.period(db, {from:'2026-11-01', to:'2026-11-30', today:W.today});
  assert.equal(month.minutes, one.minutes); assert.equal(month.minutes, done.minutes);
  assert.equal(month.count, one.count); assert.equal(month.count, done.count);
  const song = Time.live(db).filter(p => p.practiceMode !== 'training' && p.date >= '2026-11-01' && p.date <= W.today).reduce((n, p) => n + Time.actualMinutes(p), 0);
  assert.equal(month.songMinutes, song); assert.ok(month.songMinutes < month.minutes);
  assert.equal(month.recordings, done.recordings); // 녹음 n개: the same recordings 성장 counts
});

test('연습한 날 · 연속 · day dots (D2): a day with only a 30-second 보이스 체크 is not a practice day on any screen', () => {
  const {db, media} = F.build();
  db.practices = db.practices.filter(p => p.id !== 'p-oom-1122');            // 11/22 keeps only its 보이스 체크 row
  const span = {from:'2026-11-16', to:'2026-11-22', today:'2026-11-22'};
  const one = Time.period(db, span);
  const home = Home.build(db, {today:'2026-11-22', weekStart:'2026-11-16', timeEntries:entries(db)}).week;
  const weekly = Weekly.build(db, media, {today:'2026-11-22', weekStart:'2026-11-16', growth:false});
  const done = GM.done(db, media, {...GM.period('week', '2026-11-22'), today:'2026-11-22'});
  const me = ME.practice(db, span);
  const sunday = home.days.find(d => d.date === '2026-11-22');
  assert.deepEqual([sunday.minutes, sunday.practiced, sunday.state], [.5, false, 'empty']);     // dot: not practised
  // 연속 is counted back from the latest practice day of the week (11/21, Saturday), not from the 보이스 체크-only Sunday.
  assert.equal(home.streak, weekly.practice.streak);
  const before = structuredClone(db); before.practices.push({id:'extra', date:'2026-11-22', minutes:5});
  assert.equal(Home.build(before, {today:'2026-11-22', weekStart:'2026-11-16', timeEntries:entries(before)}).week.streak, home.streak + 1);
  for (const [name, days] of [['period', one.days], ['주간 요약', weekly.practice.days], ['성장 한 것', done.days], ['성장 나', me.practised]])
    assert.equal(days, one.days, name);
  assert.equal(one.days, Time.practiceDays(Time.live(db).filter(p => p.date >= span.from && p.date <= span.to)).length);
  assert.ok(!Time.practiceDays(Time.live(db)).includes('2026-11-22'));
  assert.ok(Time.live(db).some(p => p.id === 'p-vc-1122'));                                    // the record itself stays
});

test('hotfix rows (2026-11-30): retired 0-minute recording-time rows change no number on any screen; a restored rec-time-r: row counts like any row', () => {
  const RT = require('../app/recording-time-model.js');
  const numbers = (db, media) => {
    const span = {from:W.from, to:W.to, today:W.today};
    const home = Home.build(db, {today:W.today, weekStart:W.from, timeEntries:entries(db)}).week;
    const weekly = Weekly.build(db, media, {today:W.today, weekStart:W.from, growth:false});
    const done = GM.done(db, media, {...GM.period('week', W.today), today:W.today});
    const me = ME.practice(db, span), month = Cal.summarize(db, media, '2026-11', m => Weekly.mediaDate(m), W.today);
    const card = TodayCard.build(db, {today:'2026-11-27'});
    return {period:Time.period(db, span), home:[home.actualMinutes, home.streak, home.days.map(d => d.state).join()],
      weekly:[weekly.practice.minutes, weekly.practice.count, weekly.practice.days, weekly.practice.topSongs.map(x => x.id + ':' + x.sessions).join()],
      done:[done.minutes, done.count, done.days], me:[me.total, me.practised], month:[month.minutes, month.count, month.songMinutes, JSON.stringify(month.rows)],
      card:[card.plan.length, card.extra.length, card.extra.reduce((n, x) => n + x.minutes, 0)]};
  };
  const {db, media} = F.build(), plain = numbers(db, media);
  const auto = d => ({id:'rec-time:' + d + ':song-oom', date:d, songId:'song-oom', minutes:4, manualMinutes:4, practiceTimeSource:'recording', practiceMode:'song', mediaIds:['m-x-' + d], technique:[], memo:'', categoryLabel:'곡 녹음', created:1, updatedAt:1});
  // retired (the engine's 0-minute kept row) and an undone restore, on a day with practice and on an empty day of the week
  const hidden = structuredClone(db);
  hidden.practices.push(RT.retire(auto('2026-11-27'), 2), RT.retire(auto('2026-11-28'), 2),
    {...RT.retire({...auto('2026-11-27'), id:RT.restoreId('2026-11-27', 'song-oom')}, 2), restoreUndone:true, restored:true, restoredRun:'r1'});
  assert.deepEqual(numbers(hidden, media), plain);
  // A restored row (source 'recording', >= 1 minute) is a practice session: +4 minutes and +1 session everywhere.
  const restored = structuredClone(db);
  restored.practices.push({...auto('2026-11-27'), id:RT.restoreId('2026-11-27', 'song-oom'), restored:true, restoredRun:'r1'});
  const r = numbers(restored, media);
  assert.deepEqual([r.period.minutes, r.period.count], [plain.period.minutes + 4, plain.period.count + 1]);
  assert.deepEqual([r.weekly[0], r.weekly[1], r.done[0], r.done[1], r.me[0]], [plain.weekly[0] + 4, plain.weekly[1] + 1, plain.done[0] + 4, plain.done[1] + 1, plain.me[0] + 4]);
  assert.equal(r.home[0], plain.home[0] + 4);
});
