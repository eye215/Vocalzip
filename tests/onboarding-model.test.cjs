// 처음 안내 · 새 계정 화면 정리 — the pure model (app/onboarding-model.js) and the week target it adds to the home model.
// Every value is invented.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const O = require('../app/onboarding-model.js');
const H = require('../app/student-home-model.js');
const A = require('../app/repertoire-model.js');
const F = require('./helpers/planner-fixture.cjs');
const empty = () => ({categories:[], songs:[], lessons:[], assignments:[], practices:[], practicePlans:[], performances:[], settings:{}});
let n = 0; const uid = () => 'id-' + (++n);
const NOW = Date.parse('2026-12-05T10:00:00+09:00');

test('opens only after the cloud check, with the recording list loaded, on an empty account; resumes the step', () => {
  const db = empty();
  assert.equal(O.shouldOpen({db, media:[], mediaOk:true, checked:false}), null);
  assert.equal(O.shouldOpen({db, media:[], mediaOk:false, checked:true}), null);
  assert.deepEqual(O.shouldOpen({db, media:[], mediaOk:true, checked:true}), {step:0});
  O.reach(db, 3, {now:NOW});
  assert.deepEqual(O.shouldOpen({db, media:[], mediaOk:true, checked:true}), {step:3});
  // Any song, practice or recording: not a new account any more.
  assert.equal(O.shouldOpen({db, media:[{id:'m1'}], mediaOk:true, checked:true}), null);
  assert.equal(O.shouldOpen({db:{...db, songs:[{id:'s'}]}, media:[], mediaOk:true, checked:true}), null);
  // A deleted recording does not count.
  assert.deepEqual(O.shouldOpen({db:{...db, deleted:{media:['m1']}}, media:[{id:'m1'}], mediaOk:true, checked:true}), {step:3});
  // What the flow made itself (its stage songs, first song, its recording and that recording's 보이스 체크) does not count.
  O.setFields(db, {goal:{kind:'audition', title:'가상 오디션', songIds:['s1']}, firstSongId:'s2', mediaId:'m1'}, {now:NOW});
  const own = {...db, songs:[{id:'s1'}, {id:'s2'}], practices:[{id:'voice-check:m1', date:'2026-12-05'}]};
  assert.deepEqual(O.shouldOpen({db:own, media:[{id:'m1'}], mediaOk:true, checked:true}), {step:3});
  assert.equal(O.shouldOpen({db:own, media:[{id:'m1'}, {id:'m2'}], mediaOk:true, checked:true}), null);
  assert.equal(O.shouldOpen({db:{...own, songs:[...own.songs, {id:'s3'}]}, media:[], mediaOk:true, checked:true}), null);
  assert.equal(O.shouldOpen({db:{...own, practices:[{id:'p-other', date:'2026-12-05'}]}, media:[], mediaOk:true, checked:true}), null);
  O.finish(db, {now:NOW + 1});
  assert.equal(O.shouldOpen({db, media:[], mediaOk:true, checked:true}), null);
  const r = O.row(db);
  assert.equal(r.startedAt, NOW); assert.equal(r.doneAt, NOW + 1); assert.equal(r.kind, 'onboarding'); assert.equal(r.v, 1);
});

test('reach keeps startedAt and unknown fields; again does not move the step back', () => {
  const db = empty();
  db.practicePlans.push({id:'onboarding', kind:'onboarding', v:1, step:5, startedAt:7, mine:'keep'});
  O.reach(db, 2, {now:NOW, again:true});
  assert.deepEqual(O.row(db), {id:'onboarding', kind:'onboarding', v:1, step:5, startedAt:7, mine:'keep'});
  O.reach(db, 6, {now:NOW});
  assert.equal(O.row(db).step, 6); assert.equal(O.row(db).startedAt, 7);
});

test('thresholds are the ones written in app/metric-help.js', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'app', 'metric-help.js'), 'utf8');
  assert.match(src, /±10 cent 안팎: 매우 정확/); assert.match(src, /±20 cent 안/); assert.match(src, /±25 cent 이상/);
  assert.match(src, /±5~8 cent: 안정적/); assert.match(src, /±12 cent 이상/);
  assert.deepEqual(O.THRESHOLDS, {into:{great:10, ok:20, off:25}, wob:{stable:8, shaky:12}});
});

test('measure: values with words and the badge; not measured says why', () => {
  const s = {metrics:{voicedSeconds:24, intonation:{meanAbsCents:14.2}, stability:{wobbleCents:13}, range:{main:{low:'A3', high:'E5'}}}};
  const song = O.measure(s, {source:'song'});
  assert.equal(song.measured, true); assert.equal(song.badge, '이 노래 기준');
  assert.deepEqual(song.items.map(x => [x.key, x.value, x.word]), [['into', '±14 cent', '맞게 들려요'], ['wob', '±13 cent', '흔들려요'], ['range', 'A3–E5', '이 노래에서 낸 음 기준']]);
  assert.equal(O.measure(s, {source:'voice-check'}).badge, '보이스 체크 기준');
  assert.equal(O.measure({metrics:{voicedSeconds:20, intonation:{meanAbsCents:8}}}).items[0].word, '매우 정확해요');
  assert.equal(O.measure({metrics:{voicedSeconds:20, intonation:{meanAbsCents:30}}}).items[0].word, '뜨거나 처지게 들릴 수 있어요');
  const none = O.measure({metrics:{voicedSeconds:0}});
  assert.equal(none.measured, false); assert.match(none.reason, /목소리를 찾지 못했어요/);
  assert.match(O.measure({metrics:{voicedSeconds:2}}).reason, /2초뿐/);
  assert.match(O.measure(null, {error:'decode'}).reason, /읽지 못했어요/);
});

test('먼저 해 볼 것: 음정 off → 음정 step, wobble → 지속음 step, else the 기본기 focus', () => {
  const levels = {next:a => ({step:1, title:{pitch:'음정', sustain:'지속음'}[a], exercise:'ex-' + a}), focus:{area:'breath', title:'호흡', exercise:'breath-hiss', step:1, why:'호흡을 아직 재지 않았어요'}};
  assert.equal(O.firstPick({metrics:{intonation:{meanAbsCents:28}, stability:{wobbleCents:20}}}, levels).area, 'pitch');
  assert.equal(O.firstPick({metrics:{intonation:{meanAbsCents:12}, stability:{wobbleCents:14}}}, levels).area, 'sustain');
  assert.deepEqual(O.firstPick({metrics:{intonation:{meanAbsCents:9}}}, levels), {exercise:'breath-hiss', area:'breath', title:'호흡', step:1, why:'호흡을 아직 재지 않았어요'});
  assert.equal(O.firstPick(null, {}), null);
  // first goes first only on its own day, and a recording-based focus still wins.
  const db = empty(); O.setFields(db, {first:{exercise:'breath-hiss', area:'breath', title:'호흡', step:1, date:'2026-12-05'}}, {now:NOW});
  assert.equal(O.firstFocus(db, '2026-12-05', null)[0].exercise, 'breath-hiss');
  assert.equal(O.firstFocus(db, '2026-12-06', null), null);
  // A focus from the recordings wins; the 기본기 fallback of 내 로드맵 (from:'skill') does not.
  assert.equal(O.firstFocus(db, '2026-12-05', [{exercise:'x', from:'recording'}]), null);
  assert.equal(O.firstFocus(db, '2026-12-05', [{exercise:'x', from:'skill'}])[0].exercise, 'breath-hiss');
});

test('stage: with a date → 나의 공연 row with kind (repertoire-model rules), songs linked; without a date → goal only', () => {
  const db = empty();
  db.songs.push({id:'old', title:'Defying Gravity', show:'Wicked', created:1, extra:'keep'});
  const goal = O.saveStage(db, {kind:'audition', title:'위키드', date:'2026-12-29', songs:['defying gravity', 'Popular']}, {uid, now:NOW, owner:'u1', performance:A.performance});
  assert.equal(db.performances.length, 1);
  const p = db.performances[0];
  assert.equal(p.kind, 'audition'); assert.equal(p.start, '2026-12-29'); assert.equal(p.ownerId, 'u1'); assert.equal(p.status, 'preparing'); assert.equal(p.title, '위키드');
  assert.deepEqual(p.songLinks.map(l => l.title), ['Defying Gravity', 'Popular']);
  assert.deepEqual(db.songs[0], {id:'old', title:'Defying Gravity', show:'Wicked', created:1, extra:'keep'});
  assert.equal(db.songs.length, 2);
  assert.deepEqual(O.row(db).goal, {kind:'audition', title:'위키드', date:'2026-12-29', songIds:['old', db.songs[1].id], performanceId:p.id});
  assert.deepEqual(goal, O.row(db).goal);
  // Again (처음 안내 다시 보기): the same row is updated, never a second one; its other fields stay.
  db.performances[0].venue = '극장';
  O.saveStage(db, {kind:'audition', title:'위키드 2차', date:'2027-01-05', songs:['Popular']}, {uid, now:NOW, owner:'u1', performance:A.performance});
  assert.equal(db.performances.length, 1); assert.equal(db.performances[0].venue, '극장'); assert.equal(db.performances[0].start, '2027-01-05');
  // The home model reads its kind: 오디션, not 무대.
  assert.equal(H.build({...db}, {today:'2026-12-05'}).stage.kind, 'audition');
  // Without a date: no 나의 공연 row.
  const d2 = empty();
  O.saveStage(d2, {kind:'exam', title:'콩쿠르', date:'', songs:['아리아']}, {uid, now:NOW, owner:'u1', performance:A.performance});
  assert.equal(d2.performances.length, 0); assert.deepEqual(Object.keys(O.row(d2).goal), ['kind', 'title', 'songIds']);
  assert.throws(() => O.saveStage(empty(), {kind:'audition', title:'', date:''}, {uid}), /이름/);
});

test('stage plan line: 다듬기 → 마무리 (last 7 days) → 당일', () => {
  const g = {kind:'audition', title:'위키드', date:'2026-12-29'};
  assert.deepEqual([O.stagePlan(g, '2026-12-05').line, O.stagePlan(g, '2026-12-05').now], ['위키드 오디션까지 D-24', 'polish']);
  assert.equal(O.stagePlan(g, '2026-12-21').now, 'polish');
  assert.equal(O.stagePlan(g, '2026-12-22').now, 'finish');
  assert.equal(O.stagePlan(g, '2026-12-29').now, 'day');
  assert.equal(O.stagePlan(g, '2026-12-30'), null);
  assert.equal(O.stagePlan({kind:'audition', title:'x'}, '2026-12-05'), null);
});

test('나에 대해: identity and the year row; other goals of the year are kept', () => {
  const db = empty();
  db.practicePlans.push({id:'year:2026', kind:'year-goal', year:2026, goals:[{id:'mine', title:'내 목표'}], note:'keep'});
  O.saveAbout(db, {why:'무대가 좋아서', dreamRoles:[{show:'위키드', role:'엘파바'}, {show:'', role:''}], teacherName:'김선생', year:2026, goalKeys:['high', 'habit'], other:'영어 가사'});
  assert.deepEqual(O.identity(db), {id:'identity', kind:'identity', why:'무대가 좋아서', dreamRoles:[{show:'위키드', role:'엘파바'}], teacherName:'김선생'});
  assert.deepEqual(O.yearGoals(db, 2026), {id:'year:2026', kind:'year-goal', year:2026, note:'keep', goals:[{id:'mine', title:'내 목표'},
    {id:'onboarding:high', title:'고음을 편하게'}, {id:'onboarding:habit', title:'매일 연습 습관'}, {id:'onboarding:other', title:'영어 가사'}]});
  O.saveAbout(db, {year:2026, goalKeys:['pitch']});
  assert.deepEqual(O.yearGoals(db, 2026).goals.map(g => g.id), ['mine', 'onboarding:pitch']);
});

test('주간 목표: settings and week:<monday> with targetCount; the home model carries it to later weeks', () => {
  const db = empty();
  db.practicePlans.push({id:'week:2026-11-30', period:'week', date:'2026-11-30', targetMinutes:999, note:'keep'});
  O.saveWeek(db, {today:'2026-12-05', days:4, minutes:20});
  assert.equal(db.settings.dailyTargetMinutes, 20);
  assert.deepEqual(db.practicePlans[0], {id:'week:2026-11-30', period:'week', date:'2026-11-30', targetMinutes:80, targetCount:4, note:'keep'});
  const opts = today => ({today, defaultDailyTargetMinutes:20, timeEntries:[]});
  let w = H.build(db, opts('2026-12-05')).week;
  assert.deepEqual([w.targetMinutes, w.targetSource, w.targetCount], [80, 'week', 4]);
  w = H.build(db, opts('2026-12-16')).week;
  assert.deepEqual([w.targetMinutes, w.targetSource, w.targetCount], [80, 'count', 4]);
  // A later week with its own row keeps its own.
  db.practicePlans.push({id:'week:2026-12-14', period:'week', date:'2026-12-14', targetMinutes:60});
  w = H.build(db, opts('2026-12-16')).week;
  assert.deepEqual([w.targetMinutes, w.targetSource, w.targetCount], [60, 'week', undefined]);
  assert.throws(() => O.saveWeek(empty(), {today:'2026-12-05', days:0, minutes:20}), /며칠/);
});

test('data without targetCount: the home week is exactly as before', () => {
  const {db} = F.build();
  const before = JSON.stringify(H.build(db, {today:'2026-12-09', defaultDailyTargetMinutes:30}));
  assert.doesNotMatch(before, /targetCount|"count"/);
  const w = H.build(db, {today:'2026-12-09', defaultDailyTargetMinutes:30}).week;
  assert.equal(w.targetSource, 'daily'); assert.equal(w.targetMinutes, 210);
});

test('처음 일주일: items from the records, stage items, hidden after ✕, when done or after 7 days', () => {
  const db = empty();
  assert.equal(O.firstWeek(db, {now:NOW}), null);
  O.reach(db, 6, {now:NOW});
  let w = O.firstWeek(db, {now:NOW, media:[]});
  assert.deepEqual(w.items.map(x => [x.key, x.done, x.chapter]), [['record', false, 1], ['set', false, 2], ['again', false, 4], ['score', false, 4], ['journal', false, 2], ['review', false, 6]]);
  db.songs.push({id:'s1', title:'A', scores:[{id:'sc'}]});
  db.lessons.push({id:'l1', date:'2026-12-04', status:'done'});
  db.practices.push({id:'practice-set:x', date:'2026-12-05', dailySet:{v:1}});
  O.setFields(db, {goal:{kind:'audition', title:'위키드', songIds:['s1']}});
  const media = [{id:'m1', songId:'s1', durationSeconds:30}, {id:'m2', songId:'s1', durationSeconds:90}];
  w = O.firstWeek(db, {now:NOW, media, journalToday:true});
  assert.deepEqual(w.items.map(x => [x.key, x.done]), [['record', true], ['set', true], ['again', true], ['score', true], ['journal', true], ['review', false], ['lesson', false], ['stage-take', true], ['stage-score', true]]);
  assert.equal(w.items.find(x => x.key === 'lesson').chapter, 5); assert.equal(w.items.find(x => x.key === 'stage-take').chapter, 8);
  O.markReview(db, {now:NOW}); db.scoreAnnotations = [{id:'point:1', kind:'score-point'}];
  assert.equal(O.firstWeek(db, {now:NOW, media, journalToday:true}), null); // everything done
  db.scoreAnnotations = [];
  assert.equal(O.firstWeek(db, {now:NOW + 7 * 864e5, media}), null);    // 7 days later
  assert.ok(O.firstWeek(db, {now:NOW + 6 * 864e5, media}));
  O.closeWeek(db, {now:NOW});
  assert.equal(O.firstWeek(db, {now:NOW, media}), null);                   // ✕
});

test('B: new account (records < 2 weeks), few recordings (≤ 5), first change n/3, tips per tab', () => {
  const {db, media} = F.build();
  assert.equal(O.isNew(db, media, F.TODAY), false);
  assert.equal(O.isNew(empty(), [], '2026-12-05'), true);
  assert.equal(O.isNew({...empty(), practices:[{id:'p', date:'2026-11-25'}]}, [], '2026-12-05'), true);
  assert.equal(O.isNew({...empty(), practices:[{id:'p', date:'2026-11-21'}]}, [], '2026-12-05'), false);
  assert.equal(O.fewRecordings(db, media), false);
  assert.equal(O.fewRecordings(empty(), [1, 2, 3, 4, 5].map(i => ({id:'m' + i}))), true);
  assert.equal(O.fewRecordings(empty(), [1, 2, 3, 4, 5, 6].map(i => ({id:'m' + i}))), false);
  const d = {...empty(), songs:[{id:'s1', title:'A'}]};
  assert.deepEqual(O.firstChange(d, [{id:'m1', songId:'s1'}, {id:'m2', voiceCheck:true}]), {count:1, need:3, songId:'s1'});
  const t = empty();
  assert.equal(O.tipOpen(t, 'songs'), true);
  O.closeTip(t, 'songs', {now:NOW});
  assert.deepEqual([O.tipOpen(t, 'songs'), O.tipOpen(t, 'growth')], [false, true]);
});
