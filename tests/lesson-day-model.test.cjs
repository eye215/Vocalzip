// 레슨 날 흐름 (app/lesson-day-model.js): the 홈 레슨 카드 by time (전 / 중 / 후 / none, in the person's time zone), the
// parts of 레슨 정리, the role of a 지적별 녹음, recordings inside the lesson time; and the one-point group, the same-지적
// suggestion → link / merge (app/issue-model.js). Invented data only.
const test = require('node:test'), assert = require('node:assert/strict');
const D = require('../app/lesson-day-model.js');
const IM = require('../app/issue-model.js');
const SEOUL = 'Asia/Seoul';
const at = (ymd, hm) => Date.parse(ymd + 'T' + hm + ':00+09:00'); // a Seoul wall-clock moment
const L = (extra = {}) => ({id:'L1', date:'2026-12-08', startTime:'20:00', endTime:'21:00', status:'scheduled', songIds:['s1'], ...extra});
const card = (data, ms, zone = SEOUL) => { const c = D.card(data, {now:ms, zone}); return c ? c.state + ':' + c.day + ':' + c.lesson.id : null; };

test('clock reads the day and minute in the zone', () => {
  assert.deepEqual(D.clock(at('2026-12-08', '20:30'), SEOUL), {date:'2026-12-08', min:20 * 60 + 30});
  assert.deepEqual(D.clock(at('2026-12-08', '20:30'), 'America/Los_Angeles'), {date:'2026-12-08', min:3 * 60 + 30});
});
test('card: 전 the day before and that day before the start, 중 start → end, 후 up to two days, then nothing', () => {
  const d = {lessons:[L()]};
  assert.equal(card(d, at('2026-12-06', '23:00')), null);
  assert.equal(card(d, at('2026-12-07', '09:00')), 'before:tomorrow:L1');
  assert.equal(card(d, at('2026-12-08', '19:59')), 'before:today:L1');
  assert.equal(card(d, at('2026-12-08', '20:00')), 'during:today:L1');
  assert.equal(card(d, at('2026-12-08', '20:59')), 'during:today:L1');
  assert.equal(card(d, at('2026-12-08', '21:00')), 'after:today:L1');
  assert.equal(card(d, at('2026-12-10', '20:59')), 'after:earlier:L1');
  assert.equal(card(d, at('2026-12-10', '21:00')), null);
  // Completed or cancelled: no card at all.
  assert.equal(card({lessons:[L({status:'done'})]}, at('2026-12-08', '21:30')), null);
  assert.equal(card({lessons:[L({status:'cancelled'})]}, at('2026-12-08', '20:30')), null);
  // A legacy lesson without a status is a finished one.
  assert.equal(card({lessons:[L({status:undefined})]}, at('2026-12-08', '20:30')), null);
});
test('card: no end time → an hour; no start time → 전 all that day, never 중; deleted lessons ignored', () => {
  assert.equal(card({lessons:[L({endTime:''})]}, at('2026-12-08', '20:59')), 'during:today:L1');
  assert.equal(card({lessons:[L({endTime:''})]}, at('2026-12-08', '21:00')), 'after:today:L1');
  assert.equal(card({lessons:[L({startTime:'', endTime:''})]}, at('2026-12-08', '12:00')), 'before:today:L1');
  assert.equal(card({lessons:[L({startTime:'', endTime:''})]}, at('2026-12-09', '12:00')), 'after:yesterday:L1');
  assert.equal(card({lessons:[L()], deleted:{lessons:['L1']}}, at('2026-12-08', '20:30')), null);
});
test('card: time zone — the lesson is the person\'s wall clock', () => {
  const d = {lessons:[L()]}, ms = at('2026-12-08', '20:30'); // 20:30 in Seoul is 03:30 in Los Angeles
  assert.equal(card(d, ms, SEOUL), 'during:today:L1');
  assert.equal(card(d, ms, 'America/Los_Angeles'), 'before:today:L1');
});
test('card: which lesson — 중 first, then today\'s coming one, then one to wrap up, then tomorrow\'s', () => {
  const d = {lessons:[L({id:'old', date:'2026-12-07'}), L({id:'tom', date:'2026-12-09'})]};
  assert.equal(card(d, at('2026-12-08', '10:00')), 'after:yesterday:old');
  d.lessons.push(L({id:'now', date:'2026-12-08', startTime:'09:00', endTime:'11:00'}));
  assert.equal(card(d, at('2026-12-08', '10:00')), 'during:today:now');
  d.lessons.pop(); d.lessons.push(L({id:'eve', date:'2026-12-08', startTime:'18:00', endTime:'19:00'}));
  assert.equal(card(d, at('2026-12-08', '10:00')), 'before:today:eve');
});
test('during(): the lesson for a song happening now, else today\'s, else none', () => {
  const d = {lessons:[L(), L({id:'L2', songIds:['s2']})]};
  assert.equal(D.during(d, 's1', {now:at('2026-12-08', '20:10'), zone:SEOUL})?.id, 'L1');
  assert.equal(D.during(d, 's1', {now:at('2026-12-08', '10:00'), zone:SEOUL})?.id, 'L1');
  assert.equal(D.during(d, 's3', {now:at('2026-12-08', '20:10'), zone:SEOUL}), null);
  assert.equal(D.during(d, 's1', {now:at('2026-12-09', '20:10'), zone:SEOUL}), null);
});
test('take role: 전 from 레슨 정리 or on the lesson day, 후 otherwise', () => {
  const l = L();
  assert.equal(D.takeRole({fromWrap:true, lesson:l, day:'2026-12-20'}), 'before');
  assert.equal(D.takeRole({lesson:l, day:'2026-12-08'}), 'before');
  assert.equal(D.takeRole({lesson:l, day:'2026-12-09'}), 'after');
  assert.equal(D.takeRole({}), 'after');
});
test('wrap: the three parts touched', () => {
  const l = L();
  const d = {scoreAnnotations:[], assignments:[]};
  assert.deepEqual(D.wrap(d, l), {points:false, billing:false, homework:false, done:0, total:3});
  d.scoreAnnotations.push({id:'point:a', kind:'score-point', text:'턱', lessonId:'L1'});
  d.assignments.push({id:'t1', lessonIds:['L1'], title:'롱톤'});
  assert.deepEqual(D.wrap(d, l, {billingSeen:true}), {points:true, billing:true, homework:true, done:3, total:3});
  assert.equal(D.wrap({...d, deleted:{scoreAnnotations:['point:a'], assignments:['t1']}}, l).done, 0);
  assert.equal(D.wrap(d, {...l, billingDeductionId:'x'}).billing, true);
});
test('inLesson: recordings started inside the lesson time and not linked yet', () => {
  const l = L({recordings:[{id:'linked'}]});
  const media = [{id:'a', created:at('2026-12-08', '20:10')}, {id:'b', created:at('2026-12-08', '21:00')}, {id:'linked', created:at('2026-12-08', '20:20')}, {id:'c', created:at('2026-12-08', '19:59')}];
  assert.deepEqual(D.inLesson(media, l, {zone:SEOUL}).map(m => m.id), ['a']);
  assert.deepEqual(D.inLesson(media, L({startTime:''}), {zone:SEOUL}), []);
});
test('offerPoints: made on the lesson day for its songs, not of this lesson', () => {
  const dayOf = ms => D.clock(ms, SEOUL).date;
  const d = {scoreAnnotations:[
    {id:'point:x', kind:'score-point', text:'숨', songId:'s1', created:at('2026-12-08', '20:05'), lessonId:'older'},
    {id:'point:y', kind:'score-point', text:'턱', songId:'s1', created:at('2026-12-08', '20:06'), lessonId:'L1'},
    {id:'point:z', kind:'score-point', text:'다른 곡', songId:'s9', created:at('2026-12-08', '20:07')},
    {id:'point:w', kind:'score-point', text:'어제', songId:'s1', created:at('2026-12-07', '20:07')}]};
  assert.deepEqual(D.offerPoints(d, L(), {dayOf}).map(p => p.id), ['point:x']);
});

// ---------- the one-point group and the same-지적 suggestion (app/issue-model.js) ----------
const base = () => ({lessons:[L({id:'Lold', date:'2026-11-24', status:'done'}), L()], scoreAnnotations:[], issues:[], discoveries:[], assignments:[]});
test('issueFor: a point without a group gets a one-point group, made then and only for it', () => {
  const d = base();
  IM.addPoint(d, {text:'고음에서 턱이 들림', lessonId:'L1', songId:'s1'}, {now:10, uid:'a'});
  IM.addPoint(d, {text:'숨 미리', lessonId:'L1', songId:'s1'}, {now:11, uid:'b'});
  const before = JSON.stringify(d.scoreAnnotations.find(p => p.id === 'point:b'));
  const id = IM.issueFor(d, 'point:a', {now:20, uid:'g1'});
  assert.equal(id, 'issue:g1');
  assert.deepEqual(IM.issue(d, id), {id:'issue:g1', kind:'issue', title:'고음에서 턱이 들림', created:20, songIds:['s1']});
  assert.equal(IM.current(d, id).status, 'open');
  assert.equal(d.scoreAnnotations.find(p => p.id === 'point:a').issueId, id);
  assert.equal(JSON.stringify(d.scoreAnnotations.find(p => p.id === 'point:b')), before); // the other point untouched
  // Again: the same group, nothing new.
  assert.equal(IM.issueFor(d, 'point:a', {now:30, uid:'g2'}), id);
  assert.equal(IM.issueRows(d).length, 1);
});
test('sameAs → confirmSame: a group links the new point, a loose earlier point makes a group of both, two groups merge', () => {
  const d = base();
  IM.addPoint(d, {text:'고음에서 턱이 들림', lessonId:'Lold', songId:'s1'}, {now:1, uid:'old'});
  IM.addPoint(d, {text:'롱톤 끝에서 음이 처짐', lessonId:'Lold', songId:'s1'}, {now:2, uid:'old2'});
  IM.createIssue(d, {title:'롱톤 끝에서 음이 처짐', pointIds:['point:old2']}, {now:3, uid:'G'});
  IM.addPoint(d, {text:'고음 턱 들림', lessonId:'L1', songId:'s1'}, {now:10, uid:'n1'});
  IM.addPoint(d, {text:'롱톤 끝 음 처짐', lessonId:'L1', songId:'s1'}, {now:11, uid:'n2'});
  IM.addPoint(d, {text:'완전히 다른 말', lessonId:'L1', songId:'s1'}, {now:12, uid:'n3'});
  const snap = JSON.stringify(d);
  const a = IM.sameAs(d, 'point:n1'), b = IM.sameAs(d, 'point:n2');
  assert.equal(JSON.stringify(d), snap); // suggestion only: nothing written
  assert.deepEqual(a.map(x => [x.kind, x.pointId || x.issueId]), [['point', 'point:old']]);
  assert.deepEqual(b.map(x => [x.kind, x.issueId]).slice(0, 1), [['issue', 'issue:G']]);
  assert.deepEqual(IM.sameAs(d, 'point:n3'), []);
  // [같아요] on the group: the new point joins it.
  assert.equal(IM.confirmSame(d, 'point:n2', b[0]), 'issue:G');
  assert.equal(IM.pointsOf(d, 'issue:G').length, 2);
  // [같아요] on a loose earlier point: one new group with both, named after the earlier one; the earlier point keeps its words.
  const g = IM.confirmSame(d, 'point:n1', a[0], {now:20, uid:'NEW'});
  assert.equal(g, 'issue:NEW');
  assert.equal(IM.issue(d, g).title, '고음에서 턱이 들림');
  assert.deepEqual(IM.pointsOf(d, g).map(p => p.id), ['point:old', 'point:n1']);
  // Both have groups: merge (nothing deleted).
  IM.addPoint(d, {text:'고음에서 턱이 또 들림', lessonId:'L1', songId:'s1'}, {now:30, uid:'n4'});
  IM.issueFor(d, 'point:n4', {now:31, uid:'own'});
  const c = IM.sameAs(d, 'point:n4').find(x => x.kind === 'issue' && x.issueId === 'issue:NEW');
  assert.ok(c);
  assert.equal(IM.confirmSame(d, 'point:n4', c), 'issue:NEW');
  assert.equal(IM.issue(d, 'issue:own').mergedInto, 'issue:NEW');
  assert.equal(IM.resolve(d, 'issue:own'), 'issue:NEW');
});
test('editPoint lessonId: 이 레슨 지적으로 moves the point to the lesson, last in its order', () => {
  const d = base();
  IM.addPoint(d, {text:'하나', lessonId:'L1'}, {now:1, uid:'a'});
  IM.addPoint(d, {text:'둘', lessonId:'Lold'}, {now:2, uid:'b'});
  IM.editPoint(d, 'point:b', {lessonId:'L1'}, {now:3});
  assert.deepEqual(IM.lessonPoints(d, 'L1').map(p => [p.id, p.rank]), [['point:a', 1], ['point:b', 2]]);
});
