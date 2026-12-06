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
test('sameAs (a): the same song and overlapping measures is asked even when the words differ, with the old words and day; at most 3', () => {
  const d = base();
  d.lessons.push({id:'Lmid', date:'2026-12-01', status:'done'});
  IM.addPoint(d, {text:'호흡이 짧아요', lessonId:'Lold', songId:'s1', measures:{from:12, to:14}}, {now:1, uid:'m1'});
  IM.addPoint(d, {text:'발음이 뭉개져요', lessonId:'Lmid', songId:'s1', measures:{from:14, to:16}}, {now:2, uid:'m2'});
  IM.createIssue(d, {title:'발음이 뭉개져요', pointIds:['point:m2']}, {now:3, uid:'GM'});
  IM.addPoint(d, {text:'다른 곡 같은 마디', lessonId:'Lold', songId:'s2', measures:{from:12, to:14}}, {now:4, uid:'m3'});
  IM.addPoint(d, {text:'뒤쪽 마디', lessonId:'Lold', songId:'s1', measures:{from:40, to:41}}, {now:5, uid:'m4'});
  IM.addPoint(d, {text:'고음에서 소리가 얇아짐', lessonId:'L1', songId:'s1', measures:{from:13, to:15}}, {now:10, uid:'n'});
  const snap = JSON.stringify(d), got = IM.sameAs(d, 'point:n');
  assert.equal(JSON.stringify(d), snap);
  assert.deepEqual(got.map(x => [x.kind, x.issueId || x.pointId, x.why, x.text, x.last]), [
    ['issue', 'issue:GM', 'measures', '발음이 뭉개져요', '2026-12-01'],
    ['point', 'point:m1', 'measures', '호흡이 짧아요', '2026-11-24']]);
  // At most 3, measures first.
  for (let i = 0; i < 4; i++) IM.addPoint(d, {text:'고음에서 소리가 얇아짐 ' + i, lessonId:'Lold', songId:'s9'}, {now:5 + i / 10, uid:'w' + i});
  const many = IM.sameAs(d, 'point:n');
  assert.equal(many.length, 3);
  assert.deepEqual(many.slice(0, 2).map(x => x.why), ['measures', 'measures']);
  // A point already in that group is not asked about it.
  IM.link(d, 'point:n', 'issue:GM');
  assert.equal(IM.sameAs(d, 'point:n').some(x => x.issueId === 'issue:GM'), false);
});
test('recentGroups (예전 지적이랑 같아요): this song first, then the last day heard', () => {
  const d = base();
  d.lessons.push({id:'Lmid', date:'2026-12-01', status:'done'});
  IM.addPoint(d, {text:'가', lessonId:'Lold', songId:'s1'}, {now:1, uid:'a'});
  IM.addPoint(d, {text:'나', lessonId:'Lmid', songId:'s2'}, {now:2, uid:'b'});
  IM.addPoint(d, {text:'다', lessonId:'Lold', songId:'s2'}, {now:3, uid:'c'});
  for (const x of ['a', 'b', 'c']) IM.issueFor(d, 'point:' + x, {now:5, uid:'g' + x});
  assert.deepEqual(IM.recentGroups(d, {songId:'s1'}).map(g => g.issueId), ['issue:ga', 'issue:gb', 'issue:gc']);
  assert.deepEqual(IM.recentGroups(d, {}).map(g => g.issueId), ['issue:gb', 'issue:ga', 'issue:gc']);
  assert.equal(IM.recentGroups(d, {max:1}).length, 1);
});
test('AI로 같은 지적 찾기: what is sent is only this lesson\'s points and the group titles; the reply is checked against them', () => {
  const d = base();
  IM.addPoint(d, {text:'고음에서 턱이 들림', lessonId:'Lold', songId:'s1'}, {now:1, uid:'old'});
  IM.issueFor(d, 'point:old', {now:2, uid:'G'});
  IM.addPoint(d, {text:'턱 힘 빼기', lessonId:'L1', songId:'s1', measures:{from:3, to:4}, severity:4}, {now:10, uid:'n1'});
  IM.addPoint(d, {text:'숨 끝까지', lessonId:'L1'}, {now:11, uid:'n2'});
  IM.issueFor(d, 'point:n2', {now:12, uid:'self'}); // a group of this lesson only: not an "earlier" 지적
  const ask = IM.aiAsk(d, 'L1', {songTitle:id => id === 's1' ? '가상 노래' : ''});
  assert.deepEqual(ask, {points:[{id:'point:n1', text:'턱 힘 빼기', song:'가상 노래', measures:'3-4'}, {id:'point:n2', text:'숨 끝까지', song:'', measures:''}],
    groups:[{id:'issue:G', title:'고음에서 턱이 들림'}]});
  const ids = {pointIds:ask.points.map(p => p.id), groupIds:ask.groups.map(g => g.id)};
  const note = '여기요\n```json\n[{"newPointId":"point:n1","groupId":"issue:G","reason":"둘 다 턱 이야기"},' +
    '{"newPointId":"point:n1","groupId":"issue:G","reason":"중복"},{"newPointId":"point:x","groupId":"issue:G"},' +
    '{"newPointId":"point:n2","groupId":"issue:made-up"},{"newPointId":"point:n2"},"text",null]\n```';
  assert.deepEqual(IM.aiPairs({note}, ids), [{newPointId:'point:n1', groupId:'issue:G', reason:'둘 다 턱 이야기'}]);
  assert.deepEqual(IM.aiPairs({note:'{"pairs":[{"newPointId":"point:n2","groupId":"issue:G","reason":' + JSON.stringify('긴'.repeat(100)) + '}]}'}, ids)[0].reason.length, 80);
  assert.deepEqual(IM.aiPairs({note:'모르겠어요'}, ids), []);
  assert.deepEqual(IM.aiPairs({note:'[{"newPointId":'}, ids), []);
  assert.deepEqual(IM.aiPairs([{newPointId:'point:n1', groupId:'issue:G', reason:5}], ids), [{newPointId:'point:n1', groupId:'issue:G', reason:''}]);
  assert.deepEqual(IM.aiPairs(null, ids), []);
});
test('point-word: one noun, particles that follow it (a rename is one line)', () => {
  const W = require('../app/point-word.js');
  assert.equal(W.NOUN, '챌린지'); // owner 2026-12-06
  assert.deepEqual(['이/가', '을/를', '은/는', '과/와', '으로/로', '이에요/예요'].map(W.of), ['챌린지가', '챌린지를', '챌린지는', '챌린지와', '챌린지로', '챌린지예요']);
  assert.deepEqual(['이/가', '을/를', '으로/로', '이에요/예요'].map(x => W.josa('지적', x)), ['지적이', '지적을', '지적으로', '지적이에요']);
  assert.deepEqual(['포인트', '피드백', '고칠 점'].map(w => W.josa(w, '을/를')), ['포인트를', '피드백을', '고칠 점을']);
  assert.deepEqual(['포인트', '피드백', '고칠 점', '하늘'].map(w => W.josa(w, '으로/로')), ['포인트로', '피드백으로', '고칠 점으로', '하늘로']);
  assert.equal(W.josa('포인트', '이에요/예요'), '포인트예요');
});
