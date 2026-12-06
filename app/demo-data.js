/* 체험 모드의 예시 학생 (docs/planner/12-처음안내-사용법-사양.md, Part C): about three months of INVENTED records that end on
 * the day the demo is opened — songs, lessons, an audition, 오늘의 연습 runs with their 기본기 measures, song practice,
 * 보이스 체크, homework, lesson points grouped into problems (the “턱 힘” example of 앱 사용법 5장) with solutions and
 * trials, a 다이어리 of the last weeks, and recording METADATA with measurements (no audio file exists for any of them).
 * Pure: no DOM, storage or network; also loaded by the Node tests (tests/demo-data.test.cjs). Nothing here is a real
 * person, lesson or recording. Used ONLY inside the sandboxed demo frame (app/demo-sandbox.js, app/demo-mode.js).
 *
 *   build({today})            → {db, media}  the base records (deterministic for a given today)
 *   enrich(db, {IM, L, JM, CM, today}) → db  adds what the app's own models write: the 다이어리 (app/journal-model.js,
 *                                           app/condition-model.js), the lesson points, problems, status
 *                                           rows, solutions and trials (app/issue-model.js writers) and the earned
 *                                           기본기 steps and level state (app/levels-model.js award / keep). Called in
 *                                           the demo frame once those models are loaded, on the in-memory copy only. */
(function (root, factory) { const api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else root.VzipDemoData = api; })(typeof self !== 'undefined' ? self : globalThis, () => {
'use strict';
const OWNER = 'demo-student', DAYS = 90, KEY = 'vocal-zip_mvp_v1';
const pad = n => String(n).padStart(2, '0');
const ymdLocal = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const dayNo = date => Math.round(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) / 864e5);
const shift = (date, n) => new Date((dayNo(date) + n) * 864e5).toISOString().slice(0, 10);
/** A time on a local day (the frame's own clock, as the app reads it). */
const at = (date, hour = 20, min = 0) => { const [y, m, d] = date.split('-').map(Number); return new Date(y, m - 1, d, hour, min).getTime(); };
const dow = date => new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10))).getUTCDay();
const lerp = (a, b, t) => a + (b - a) * Math.max(0, Math.min(1, t));
const r1 = n => Math.round(n * 10) / 10;
/** A small fixed pseudo-random sequence: the same demo for the same day. */
const rng = seed => () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

const SONGS = [
  {id:'demo-s-oom', title:'On My Own', show:'Les Misérables', from:0},
  {id:'demo-s-moment', title:'지금 이 순간', show:'지킬 앤 하이드', from:10},
  {id:'demo-s-gravity', title:'Defying Gravity', show:'Wicked', from:45}
];
const TEACHER = '예시 선생님';

/** A v2 measurement as app/analysis.js saves it (invented numbers). */
function analysis(date, {into, wob, low = 'A3', high = 'D5', lowCents = 5700, highCents = 7400, longer = 0}) {
  return {v:2, at:at(date, 21), seconds:150, metrics:{voicedSeconds:70,
    intonation:{meanAbsCents:into, within20:Math.round(lerp(55, 85, (30 - into) / 20)), notes:42}, stability:{wobbleCents:wob, notes:16},
    vibrato:{share:18, notes:9, rateHz:5.4, extentCents:38, regularity:.85},
    range:{validHigh:{note:high, cents:highCents + 100}, stableHigh:{note:high, cents:highCents}, main:{low, high, lowCents, highCents}},
    breath:{phrases:6, medianPhrase:r1(3.1 + longer)},
    phrases:{v:1, rows:[[12, r1(3 + longer), 64, into, wob], [20, r1(2.6 + longer), 67, into, wob], [31, r1(3.4 + longer), 69, into, wob], [44, r1(3.8 + longer), 71, into, wob]]},
    pitchBands:{v:1, rows:[[57, 4, .6, 1, 3, 6], [62, 4, .6, 1, 3, 6], [67, 5, .7, 1.2, 4, 7], [71, 3, .8, 1.1, 3, Math.round(wob + 3)]]}},
    confidence:{pitchConfidence:.93, voiceOverMrDb:12}};
}

/** One finished 오늘의 연습 as app/daily-set-model.js saves it, with the measures its mic exercises write. */
function setRun(date, t, rand, id) {
  const item = (exercise, group, title, mode, seconds, measures = [], mic = true) => ({id:'ex-' + exercise, kind:'exercise', exercise, group, title, state:'done', seconds, minutes:r1(seconds / 60), mode, ...(mic ? {mic:true} : {}), ...(measures.length ? {measures} : {})});
  const jitter = k => (rand() - .5) * k;
  const hiss = r1(lerp(7, 24, t) + jitter(3)), held = Math.round(lerp(2.6, 5, t) + jitter(1)), sd = Math.round(lerp(29, 11, t) + jitter(4));
  const siren = Math.round(lerp(4, 13, t) + jitter(2)), high = Math.round(lerp(64, 68, t));
  const items = [
    item('loosen-siren', 'loosen', '사이렌', 'siren', 150, [{area:'path', kind:'siren', value:siren, unit:'반음', breaks:rand() < .25 && t < .5 ? 1 : 0, flips:t > .7 ? 0 : 1, both:t > .3 ? 1 : 0}]),
    item('breath-hiss', 'breath', '“스~” 길게', 'hiss', 110, [{area:'breath', kind:'hiss', value:hiss, unit:'초', even:r1(lerp(5, 2.6, t))}]),
    item('voice-mum', 'voice', '“멈” 롱톤', 'hold', 60, [{area:'sustain', kind:'longtone', value:sd, unit:'cent', hold:t > .5 ? 8 : 6, count:3, of:3},
      {area:'range', kind:'comfortable', value:high - 57, unit:'반음', low:57, high, seconds:2, count:4}]),
    item('ear-follow', 'ear', '음 따라 부르기', 'hold', 45, [{area:'pitch', kind:'hold', value:Math.max(2, Math.min(5, held)), of:5, unit:'개', hold:t > .5 ? 4 : 3, tolerance:t > .5 ? 25 : 35}])
  ];
  const minutes = r1(items.reduce((n, x) => n + x.minutes, 0));
  return {id:'practice-set:' + id, date, minutes, manualMinutes:minutes, practiceTimeSource:'practice-set', practiceMode:'training', songId:'', categoryLabel:'오늘의 연습', detail:'오늘의 연습',
    technique:[], memo:'[오늘의 연습]', mediaIds:[], completed:[], assignmentReps:{}, assignmentNotes:{}, practiceSetId:id, dailySet:{v:1, minutes, items}, created:at(date, 19, 30), demo:true};
}

function build({today} = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(today || ''))) today = ymdLocal(new Date());
  const start = shift(today, -(DAYS - 1)), rand = rng(dayNo(today));
  const song = (id) => SONGS.find(s => s.id === id);
  const db = {categories:[{id:'c1', name:'발성', items:['립트릴', '허밍', '패사지오']}, {id:'c2', name:'호흡', items:['복식호흡', '호흡 유지']}, {id:'c3', name:'곡 연습', items:['음정 교정', '프레이징', '감정 표현']}],
    songs:SONGS.map(s => ({id:s.id, title:s.title, show:s.show, created:at(shift(start, s.from), 12), demo:true})),
    lessons:[], assignments:[], practices:[], comparisonReports:[], performances:[], dailyGoals:[], practicePlans:[], videoFeedback:[], scoreAnnotations:[],
    monthlyGrowthReports:[], monthlyAiReports:[], overallAiReports:[], vocalPlanReports:[], journals:[], conditions:[], discoveries:[], skillRatings:[], issues:[],
    settings:{dailyTargetMinutes:30, voiceCheck:{voiceType:'alto', refNote:60, highNote:69, tones:true}}, deleted:{}, deletedAt:{}};
  const media = [];

  // Lessons: one a week (the first two days in), and one coming in three days.
  for (let n = 0, d = shift(start, 2); d <= today; n++, d = shift(d, 7)) {
    const ids = n < 6 ? ['demo-s-oom'] : n < 9 ? ['demo-s-oom', 'demo-s-moment'] : ['demo-s-moment', 'demo-s-gravity'];
    db.lessons.push({id:'demo-les-' + n, date:d, startTime:'19:00', endTime:'20:00', teacher:TEACHER, place:'연습실', status:'done', songIds:ids, songId:ids[0],
      feedback:['고음에서 턱에 힘이 들어가요.', '프레이즈 끝까지 숨을 남겨 두세요.', '모음을 더 세로로 열어요.'][n % 3], created:at(d, 20, 10), demo:true});
  }
  const next = shift(today, 3);
  db.lessons.push({id:'demo-les-next', date:next, startTime:'19:00', endTime:'20:00', teacher:TEACHER, place:'연습실', status:'scheduled', songIds:['demo-s-gravity'], songId:'demo-s-gravity', created:at(today, 9), demo:true});

  // An audition in 20 days (나의 공연), for this account.
  db.performances.push({id:'demo-show-1', ownerId:OWNER, title:'위키드 오디션 (예시)', kind:'audition', start:shift(today, 20), end:'', status:'preparing', venue:'', company:'', role:'엘파바', casting:'', team:'', memo:'',
    sessions:[], songLinks:[{songId:'demo-s-gravity'}], assets:[], created:at(shift(today, -30), 12), demo:true});

  // Practice: 오늘의 연습 on most days, song practice three times a week, 보이스 체크 four times a week.
  for (let i = 0; i < DAYS; i++) {
    const d = shift(start, i), t = i / (DAYS - 1), w = dow(d);
    if (d === today) continue; // today is still to do
    if (w !== 0 && (w !== 3 || i % 2)) db.practices.push(setRun(d, t, rand, 'demo-' + d));
    if ([1, 3, 5, 6].includes(w)) db.practices.push({id:'demo-vc-' + d, date:d, minutes:.5, manualMinutes:.5, practiceTimeSource:'voice-check', practiceMode:'training', songId:'', categoryLabel:'음정', detail:'보이스 체크',
      voiceCheck:{v:1, selfRating:Math.max(2, Math.min(5, Math.round(lerp(3, 4.4, t) + (rand() - .5) * 2))), at:at(d, 19, 20)}, mediaIds:[], created:at(d, 19, 20), demo:true});
    if ([2, 4, 6].includes(w)) {
      const sid = i < 45 ? (w === 4 ? 'demo-s-moment' : 'demo-s-oom') : w === 2 ? 'demo-s-oom' : w === 4 ? 'demo-s-moment' : 'demo-s-gravity';
      if (song(sid).from > i) continue;
      const minutes = 15 + Math.round(rand() * 20), mid = 'demo-m-' + d;
      // A recording on two of the three days, with the measurement getting steadier over the months.
      const take = w !== 4 || i % 2 === 0;
      if (take) media.push({id:mid, name:song(sid).title + ' ' + d.slice(5).replace('-', '.'), songId:sid, song:song(sid).title + ' — ' + song(sid).show, recordedDate:d, dateSource:'metadata', created:at(d, 20, 40),
        type:'audio/mp4', source:'practice', category:'song', recordingCategory:'song', durationSeconds:150 + Math.round(rand() * 60), local:true, demo:true,
        analysis:analysis(d, {into:Math.round(lerp(27, 11, t) + (rand() - .5) * 4), wob:Math.round(lerp(17, 8, t) + (rand() - .5) * 2), high:t > .6 ? 'E5' : 'D5', highCents:t > .6 ? 7600 : 7400, longer:lerp(0, 1.2, t)})});
      db.practices.push({id:'demo-p-' + d, date:d, songId:sid, practiceMode:'song', minutes, manualMinutes:minutes, practiceTimeSource:'manual', mediaIds:take ? [mid] : [], memo:'', rating:3 + (i % 3 === 0 ? 1 : 0), created:at(d, 21), demo:true});
    }
  }
  // Lesson recordings (metadata only), the last three lessons.
  for (const l of db.lessons.filter(l => l.status === 'done').slice(-3)) {
    media.push({id:'demo-m-les-' + l.date, name:'레슨 ' + l.date.slice(5).replace('-', '.'), songId:'', recordedDate:l.date, dateSource:'metadata', created:at(l.date, 20), type:'audio/mp4', source:'lesson', occasion:'lesson', category:'lesson', recordingCategory:'lesson', durationSeconds:3300, local:true, demo:true});
    l.recordings = [{id:'demo-m-les-' + l.date}];
  }

  // Homework.
  const L = db.lessons.filter(l => l.status === 'done');
  db.assignments.push({id:'demo-hw-long', title:'“멈” 롱톤 8초 × 5', lessonIds:[L.at(-1).id], startDate:L.at(-1).date, dueDate:next, status:'active', created:at(L.at(-1).date, 20, 30), demo:true});
  db.assignments.push({id:'demo-hw-breath', title:'Defying Gravity 후렴 숨 위치 표시', lessonIds:[L.at(-2).id], songId:'demo-s-gravity', startDate:L.at(-2).date, dueDate:next, status:'active', created:at(L.at(-2).date, 20, 30), demo:true});
  db.assignments.push({id:'demo-hw-vowel', title:'On My Own 2절 모음 세로로', lessonIds:[L[3].id], songId:'demo-s-oom', startDate:L[3].date, dueDate:L[4].date, status:'done', doneAt:at(L[4].date, 10), created:at(L[3].date, 20, 30), demo:true});
  // Today's goals: the homework and one of the student's own.
  db.dailyGoals.push({id:'demo-g-hw', date:today, title:'“멈” 롱톤 8초 × 5', source:'homework', sourceId:'demo-hw-long', completed:false, order:0, demo:true});
  db.dailyGoals.push({id:'demo-g-own', date:today, title:'Defying Gravity 1절 녹음', source:'personal', songId:'demo-s-gravity', completed:false, order:1, demo:true});

  return {db, media};
}
/** 다이어리 of the last three weeks — a condition most days, a journal every other day. Written in enrich() through
 * app/condition-model.js and app/journal-model.js (the one writer of each), as the screens do. */
function diary(today) {
  const rand = rng(dayNo(today) + 7), out = [];
  for (let i = 20; i >= 1; i--) {
    const d = shift(today, -i), throat = Math.max(2, Math.min(5, 3 + Math.round((rand() - .3) * 2)));
    out.push({date:d, throat:i % 4 !== 3 ? throat : null, at:at(d, 22),
      journal:i % 2 === 0 ? {satisfaction:3 + (i % 3 ? 1 : 0), memo:['후렴 앞에서 숨을 미리 채웠더니 끝까지 갔다', '턱에 손가락 대고 롱톤, 고음에서 덜 들렸다', '목이 좀 무거워서 허밍만 길게', '오디션 곡 1절을 처음부터 끝까지 불러 봤다'][i % 4],
        nextGoal:['2절 고음 앞 숨 위치', '“멈” 롱톤 8초', '사이렌 한 옥타브'][i % 3]} : null});
  }
  return out;
}

/** The rows the app's own models write (see the header). Changes db in place and returns it. */
function enrich(db, {IM, L, JM, CM, today} = {}) {
  // 다이어리 through its models (the face tap and the journal save).
  for (const x of diary(today)) {
    if (x.throat && CM) CM.quick(db, x.date, x.throat, {now:x.at});
    if (x.journal && JM) JM.save(db, x.date, x.journal, {now:x.at + 1800e3});
  }
  if (!IM || !L) return db;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(today || ''))) today = ymdLocal(new Date());
  const lessons = db.lessons.filter(l => l.status === 'done');
  const les = k => lessons.at(k), when = (l, plus = 0) => at(l.date, 20, 30) + plus;
  let n = 0; const rand = () => ((n += .137) % 1);
  const point = (uid, l, text, songId, severity) => IM.addPoint(db, {text, lessonId:l.id, songId, severity}, {now:when(l), uid});
  // “턱 힘”: heard in four lessons, one problem, from 미해결 to 부분 개선.
  point('demo-p1', les(1), '고음에서 턱에 힘이 들어가요', 'demo-s-oom', 4);
  point('demo-p2', les(3), '고음 턱 힘', 'demo-s-oom', 3);
  point('demo-p3', les(6), '고음에서 턱이 들려요', 'demo-s-moment', 3);
  point('demo-p4', les(-2), '고음 턱 힘', 'demo-s-gravity', 2);
  IM.createIssue(db, {title:'고음에서 턱 힘', skillKeys:['passaggio'], songIds:['demo-s-oom', 'demo-s-moment', 'demo-s-gravity'], pointIds:['point:demo-p1', 'point:demo-p2', 'point:demo-p3', 'point:demo-p4']}, {now:when(les(1), 10), uid:'demo-jaw'});
  IM.setStatus(db, 'issue:demo-jaw', 'understanding', {now:when(les(1), 20)});
  IM.setStatus(db, 'issue:demo-jaw', 'practicing', {now:when(les(3), 20)});
  IM.setStatus(db, 'issue:demo-jaw', 'improving', {now:when(les(-3), 20)});
  IM.addSolution(db, {issueId:'issue:demo-jaw', source:'teacher', lessonId:les(1).id, text:'턱 아래 손가락 대고 롱톤'}, {now:when(les(1), 30), uid:'demo-sol-finger'});
  IM.addSolution(db, {issueId:'issue:demo-jaw', source:'self', text:'거울 보고 하품하듯 입 안 열기'}, {now:when(les(4), 30), uid:'demo-sol-mirror'});
  for (const [k, result] of [[2, 'partial'], [9, 'works'], [20, 'works'], [41, 'not-yet'], [55, 'works']]) {
    const d = shift(les(1).date, k); if (d >= today) continue;
    IM.addTrial(db, {target:'sol:demo-sol-finger', result, date:d, songId:'demo-s-oom'}, {now:at(d, 21), rand});
  }
  IM.addTrial(db, {target:'sol:demo-sol-mirror', result:'partial', date:shift(les(4).date, 3)}, {now:at(shift(les(4).date, 3), 21), rand});
  // 프레이즈 끝 숨: two lessons, 연습 중.
  point('demo-p5', les(-4), '프레이즈 끝에서 숨이 모자라요', 'demo-s-moment', 3);
  point('demo-p6', les(-1), '후렴 끝 숨 부족', 'demo-s-gravity', 3);
  IM.createIssue(db, {title:'프레이즈 끝 숨 부족', skillKeys:['breath-support'], songIds:['demo-s-moment', 'demo-s-gravity'], pointIds:['point:demo-p5', 'point:demo-p6']}, {now:when(les(-4), 10), uid:'demo-breath'});
  IM.setStatus(db, 'issue:demo-breath', 'practicing', {now:when(les(-4), 20)});
  IM.addSolution(db, {issueId:'issue:demo-breath', source:'teacher', lessonId:les(-4).id, text:'숨 위치를 악보에 표시하고 반 박 일찍 들이쉬기'}, {now:when(les(-4), 30), uid:'demo-sol-mark'});
  // A point of the last lesson not grouped yet.
  point('demo-p7', les(-1), '2절 가사 발음을 또렷하게', 'demo-s-gravity', 2);
  // Rows written above carry their time as updatedAt (as a save would).
  for (const rows of Object.values(db)) if (Array.isArray(rows)) for (const row of rows) if (row && typeof row === 'object') row.updatedAt ??= row.created || row.at || 1;
  // 기본기: the steps the measures earned and the level reached, as levels.js keeps them.
  try { const env = {today}; L.award(db, env, {now:at(today, 9)}); L.keep(db, env); } catch {}
  return db;
}

return {OWNER, KEY, DAYS, SONGS, build, enrich, shift};
});
