// Planner test fixture (Phase 1, T1-01). EVERY value here is invented: no real person, recording or lesson.
// One student who sings "On My Own" and does 롱톤 (long-tone) training, in November 2026 (weeks run Monday–Sunday):
//   lessons    les-1107 · les-1114 · les-1121 (done) — teacher name text "김선생" (a name, not an account)
//   homework   5 (asg-long = 롱톤 10초 × 5)
//   practices  40 rows (39 ids: one id is saved twice), including the double-entry cases of asis/03 §5.2:
//                G2  11/24 On My Own typed 20 min (m-oom-24a) + the goal's own row goal:g-oom-24 20 min (same take) = 40
//                G1  11/25 free-timer 롱톤 30 min + the automatic rec-time row of a 5-minute take = 35
//                G3  11/20 typed 25 min + two imported rows (unconfirmed, 0 min) = 25
//              and the edge rows: the same id saved twice (11/26: 10 → 15 min, the newer wins), 30-second 보이스 체크
//              rows (0.5 min: listed, never counted as a session), and a stale row whose id is in deleted.practices.
//   media      20 recordings (one deleted, one with only a timestamp 30 minutes after midnight in Korea)
//   scoreAnnotations 12 (6 lesson points, 6 runs)
// Every song take sits on a day with a typed row of that song (or is linked to a row), so the app's automatic
// 곡 녹음 → 연습 시간 rows (app/recording-time.js) have nothing to add in a browser test. The deleted m-gone-1127 is in
// the list for model tests; a browser test passes the list without it, as the app's own list is.
// build() returns a fresh deep copy each time: tests may change it freely.
// build({large:true}) adds 1,000 more practice rows (Jan–Oct 2026) for size / speed checks.
'use strict';
const DAY = 864e5;
const kst = (date, time = '20:00') => Date.parse(date + 'T' + time + ':00+09:00');
const shift = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);

const SONG = 'song-oom', SPRING = 'song-spring';
const WEEK = {from:'2026-11-23', to:'2026-11-29'};          // the fixture's main week (Monday–Sunday)
const TODAY = '2026-11-29';                                  // Sunday: the last day of that week

function practices() {
  const out = [];
  const add = row => { out.push({practiceMode:'song', mediaIds:[], memo:'', created:kst(row.date), updatedAt:kst(row.date), ...row}); };
  // 11/02 – 11/22: ordinary days, one song row and one 롱톤 row a day on weekdays of three weeks (15 + 6 = 21 rows)
  let n = 0;
  for (let d = '2026-11-02'; d <= '2026-11-20'; d = shift(d, 1)) {
    const dow = new Date(d + 'T00:00:00Z').getUTCDay();
    if (dow === 0 || dow === 6) continue;
    n++;
    if (n % 3 === 0) add({id:'p-long-' + d, date:d, practiceMode:'training', categoryLabel:'롱톤', detail:'롱톤 10초', minutes:12, manualMinutes:12, practiceTimeSource:'manual'});
    add({id:'p-oom-' + d, date:d, songId:n % 4 === 0 ? SPRING : SONG, minutes:15, manualMinutes:15, practiceTimeSource:'manual', ...(n % 5 === 0 ? {completed:['asg-long'], assignmentReps:{'asg-long':2}} : {})});
  }
  // G3 (11/20): a typed 25 minutes and two imported takes without time
  add({id:'p-oom-1120-typed', date:'2026-11-20', songId:SONG, minutes:25, manualMinutes:25, practiceTimeSource:'manual'});
  add({id:'p-import-1120-a', date:'2026-11-20', songId:SONG, minutes:0, manualMinutes:0, practiceTimeSource:'unconfirmed', mediaIds:['m-imp-1120a']});
  add({id:'p-import-1120-b', date:'2026-11-20', songId:SONG, minutes:0, manualMinutes:0, practiceTimeSource:'unconfirmed', mediaIds:['m-imp-1120b']});
  // the lesson weekend 11/21 – 11/22
  add({id:'p-oom-1121', date:'2026-11-21', songId:SONG, minutes:20, manualMinutes:20, practiceTimeSource:'manual', rating:4});
  add({id:'p-long-1121', date:'2026-11-21', practiceMode:'training', categoryLabel:'롱톤', detail:'롱톤 20초', minutes:8, manualMinutes:8, practiceTimeSource:'manual'});
  add({id:'p-oom-1122', date:'2026-11-22', songId:SONG, minutes:12, manualMinutes:12, practiceTimeSource:'manual'});
  add({id:'p-vc-1122', date:'2026-11-22', practiceMode:'training', categoryLabel:'음정', detail:'보이스 체크', minutes:.5, manualMinutes:.5, practiceTimeSource:'voice-check', voiceCheck:{v:1, selfRating:2}});
  // the main week, 11/23 – 11/29
  add({id:'p-vc-1123', date:'2026-11-23', practiceMode:'training', categoryLabel:'음정', detail:'보이스 체크', minutes:.5, manualMinutes:.5, practiceTimeSource:'voice-check', voiceCheck:{v:1, selfRating:4}});
  add({id:'p-long-1123', date:'2026-11-23', practiceMode:'training', categoryLabel:'롱톤', detail:'롱톤 10초', minutes:10, manualMinutes:10, practiceTimeSource:'manual', completed:['asg-long'], assignmentReps:{'asg-long':5}});
  // G2 (11/24)
  add({id:'p-oom-1124-typed', date:'2026-11-24', songId:SONG, minutes:20, manualMinutes:20, practiceTimeSource:'manual', mediaIds:['m-oom-24a']});
  add({id:'goal:g-oom-24', date:'2026-11-24', songId:SONG, minutes:20, manualMinutes:20, practiceTimeSource:'goal', goalId:'g-oom-24', mediaIds:['m-oom-24a']});
  // G1 (11/25)
  add({id:'practice-set:ps-1125:free', date:'2026-11-25', practiceMode:'training', categoryLabel:'롱톤', minutes:30, manualMinutes:30, practiceTimeSource:'manual', practiceSetId:'ps-1125'});
  add({id:'rec-time:2026-11-25:' + SONG, date:'2026-11-25', songId:SONG, minutes:5, manualMinutes:5, practiceTimeSource:'recording', mediaIds:['m-oom-25a']});
  // the same id saved twice (two devices): 10 then 15 minutes — the newer one is the record
  add({id:'p-oom-1126', date:'2026-11-26', songId:SONG, minutes:10, manualMinutes:10, practiceTimeSource:'manual', updatedAt:kst('2026-11-26', '20:00')});
  add({id:'p-oom-1126', date:'2026-11-26', songId:SONG, minutes:15, manualMinutes:15, practiceTimeSource:'manual', updatedAt:kst('2026-11-26', '21:00')});
  add({id:'p-vc-1126', date:'2026-11-26', practiceMode:'training', categoryLabel:'음정', detail:'보이스 체크', minutes:.5, manualMinutes:.5, practiceTimeSource:'voice-check', voiceCheck:{v:1, selfRating:3}});
  // a stale row whose id is in the deleted list (another device deleted it): never counted
  add({id:'p-gone-1127', date:'2026-11-27', songId:SONG, minutes:60, manualMinutes:60, practiceTimeSource:'manual'});
  add({id:'p-spring-1128', date:'2026-11-28', songId:SPRING, minutes:8, manualMinutes:8, practiceTimeSource:'manual'});
  // an empty 오늘의 연습 step row (hidden on the calendar, 0 min)
  add({id:'practice-set:ps-1128:warmup', date:'2026-11-28', practiceMode:'training', minutes:0, manualMinutes:0, practiceTimeSource:'manual', practiceSetId:'ps-1128'});
  // after the main week: Monday 11/30
  add({id:'p-oom-1130', date:'2026-11-30', songId:SONG, minutes:18, manualMinutes:18, practiceTimeSource:'manual'});
  return out;
}

function media() {
  const m = (id, date, extra = {}) => ({id, recordedDate:date, created:kst(date), durationSeconds:180, songId:SONG, source:'practice', category:'song', ...extra});
  const out = [
    m('m-oom-0303', '2026-11-03'), m('m-oom-1104', '2026-11-04'), m('m-oom-1110', '2026-11-10'), m('m-oom-1112', '2026-11-12'),
    m('m-les-1107', '2026-11-07', {source:'lesson', occasion:'lesson', category:'lesson', durationSeconds:3000}),
    m('m-les-1114', '2026-11-14', {source:'lesson', occasion:'lesson', category:'lesson', durationSeconds:3000}),
    m('m-les-1121', '2026-11-21', {source:'lesson', occasion:'lesson', category:'lesson', durationSeconds:3000}),
    m('m-imp-1120a', '2026-11-20', {source:'import'}), m('m-imp-1120b', '2026-11-20', {source:'import'}),
    m('m-long-1123', '2026-11-23', {songId:'', category:'training', recordingCategory:'training'}),
    m('m-vc-1123', '2026-11-23', {songId:'', voiceCheck:true, durationSeconds:30, category:'training'}),
    m('m-oom-24a', '2026-11-24', {durationSeconds:192}),
    m('m-oom-25a', '2026-11-25', {durationSeconds:300}),
    m('m-oom-26a', '2026-11-26'), m('m-oom-26b', '2026-11-26'),
    m('m-spring-1128', '2026-11-28', {songId:SPRING}),
    m('m-gone-1127', '2026-11-27'),                                             // deleted (deleted.media)
    m('m-stage-1129', '2026-11-29', {occasion:'performance', songId:SONG}),
    m('m-oom-1130', '2026-11-30')
  ];
  // Timestamp only: 2026-11-29 15:30 UTC = Monday 11/30 00:30 in Korea, Sunday 11/29 07:30 in Los Angeles. A 롱톤 take
  // (no song), so the app's automatic song-time rows never pick it up whatever day it lands on.
  out.push({id:'m-midnight', created:Date.parse('2026-11-29T15:30:00Z'), durationSeconds:60, songId:'', source:'practice', category:'training', recordingCategory:'training'});
  return out;
}

function base() {
  const db = {
    categories:[{id:'c-long', name:'롱톤', items:['롱톤 10초', '롱톤 20초']}, {id:'c-pitch', name:'음정', items:['보이스 체크']}],
    songs:[{id:SONG, title:'On My Own', show:'Les Misérables', created:kst('2026-09-01')}, {id:SPRING, title:'봄날의 노래', created:kst('2026-10-01')}],
    lessons:['2026-11-07', '2026-11-14', '2026-11-21'].map(d => ({id:'les-' + d.slice(5).replace('-', ''), date:d, startTime:'18:00', endTime:'19:00', teacher:'김선생', place:'연습실',
      songIds:[SONG], status:'done', feedback:'숨을 미리 채우기', recordings:[{id:'m-les-' + d.slice(5).replace('-', '')}]})),
    assignments:[
      {id:'asg-long', title:'롱톤 10초 × 5', lessonIds:['les-1121'], status:'active', created:kst('2026-11-21')},
      {id:'asg-oom-v1', title:'On My Own 1절 호흡 위치', lessonIds:['les-1121'], songId:SONG, status:'active', created:kst('2026-11-21')},
      {id:'asg-oom-high', title:'고음 턱 내리기', lessonIds:['les-1114'], songId:SONG, status:'done', doneAt:kst('2026-11-18'), created:kst('2026-11-14')},
      {id:'asg-lip', title:'립트릴 5분', lessonIds:['les-1107'], status:'done', doneAt:kst('2026-11-10'), created:kst('2026-11-07')},
      {id:'asg-spring', title:'봄날의 노래 가사 읽기', lessonIds:['les-1114'], songId:SPRING, status:'active', created:kst('2026-11-14')}],
    practices:practices(),
    comparisonReports:[], performances:[],
    dailyGoals:[
      {id:'g-oom-24', date:'2026-11-24', title:'On My Own 1절', source:'personal', songId:SONG, completed:true, performance:{minutes:20, mediaIds:['m-oom-24a']}},
      {id:'g-long-23', date:'2026-11-23', title:'롱톤 10초 × 5', source:'homework', sourceId:'asg-long', completed:true}],
    practicePlans:[{id:'week:2026-11-23', period:'week', date:'2026-11-23', targetMinutes:150}],
    videoFeedback:[],
    scoreAnnotations:[],
    monthlyGrowthReports:[], monthlyAiReports:[], overallAiReports:[], vocalPlanReports:[],
    settings:{dailyTargetMinutes:30},
    deleted:{practices:['p-gone-1127'], media:['m-gone-1127']},
    deletedAt:{practices:{'p-gone-1127':{at:kst('2026-11-28'), seen:kst('2026-11-27')}}}
  };
  for (let i = 1; i <= 6; i++) db.scoreAnnotations.push({id:'point:p' + i, kind:'score-point', songId:SONG, lessonId:['les-1107', 'les-1114', 'les-1121'][i % 3], measures:{from:i * 4, to:i * 4 + 2}, text:'디렉션 ' + i, created:kst('2026-11-0' + Math.min(9, i))});
  for (let i = 1; i <= 6; i++) db.scoreAnnotations.push({id:'point-run:r' + i, kind:'score-point-run', songId:SONG, date:shift('2026-11-15', i), at:kst(shift('2026-11-15', i)), results:{['point:p' + i]:i % 2 ? 'kept' : 'missed'}});
  return db;
}

function large(db) {
  // 1,000 invented rows, Jan 1 – Oct 27 2026 (before the main data), 3–4 a day, 20 minutes each. (Three a day ran on to
  // 11/30 and put song rows on the main days: the 11/25 automatic recording row then had typed time beside it.)
  for (let i = 0; i < 1000; i++) {
    const date = shift('2026-01-01', Math.floor(i * 3 / 10));
    db.practices.push({id:'bulk-' + i, date, practiceMode:i % 4 ? 'song' : 'training', songId:i % 4 ? SONG : '', categoryLabel:i % 4 ? '' : '롱톤', minutes:20, manualMinutes:20, practiceTimeSource:'manual', mediaIds:[], created:kst(date), updatedAt:kst(date)});
  }
  return db;
}

/** {db, media}: a fresh copy of the fixture. options.large adds 1,000 practice rows. */
function build(options = {}) {
  const db = base();
  if (options.large) large(db);
  return JSON.parse(JSON.stringify({db, media:media()}));
}

/* What every screen must show for the main week (11/23 – 11/29, today = 11/29), worked out by hand:
 *   minutes  0.5 + 10 (11/23) + 20 + 20 (11/24, G2 not merged) + 30 + 5 (11/25, G1) + 15 + 0.5 (11/26: the newer
 *            p-oom-1126 only) + 8 + 0 (11/28) = 109; p-gone-1127 (deleted) and p-oom-1130 (next week) are not in it
 *   count    rows with at least 1 minute: p-long-1123, p-oom-1124-typed, goal:g-oom-24, practice-set …free, rec-time,
 *            p-oom-1126, p-spring-1128 = 7 (the two 보이스 체크 rows and the 0-minute step row are not counted)
 *   days     days with any minutes: 11/23, 24, 25, 26, 28 = 5 */
const EXPECTED_WEEK = {from:WEEK.from, to:WEEK.to, today:TODAY, minutes:109, count:7, days:5};

module.exports = {build, SONG, SPRING, WEEK, TODAY, EXPECTED_WEEK, kst, shift};
