// 레슨 지적 누적 추적 model (app/issue-model.js): 04 FR-I-01~11 and the cases of 10 §3 "issue-model 필수 케이스".
// Every value is invented (the E2E-14 "목 과긴장" story): no real person, lesson or recording.
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const M = require('../app/issue-model.js'), P = require('../app/score-points-model.js'), DM = require('../data-merge.js');

const at = (date, h = 12) => Date.parse(date + 'T' + String(h).padStart(2, '0') + ':00:00');
const lesson = (id, date, extra = {}) => ({id, date, startTime:'19:00', status:'done', teacher:'김선생', feedback:'원문 피드백 ' + id, songIds:['song-oom'], songId:'song-oom', created:at(date), ...extra});
function base() {
  return {songs:[{id:'song-oom', title:'On My Own'}], assignments:[], practicePlans:[{id:'week:2026-11-30', period:'week', date:'2026-11-30', targetMinutes:120}],
    lessons:[lesson('les-1107', '2026-11-07'), lesson('les-1114', '2026-11-14'), lesson('les-1121', '2026-11-21'), lesson('les-1205', '2026-12-05', {status:'scheduled'})],
    scoreAnnotations:[
      {id:'point:p1', kind:'score-point', songId:'song-oom', measures:{from:12, to:16}, text:'목 과긴장', lessonId:'les-1107', created:at('2026-11-07'), updated:at('2026-11-07')},
      {id:'point:p2', kind:'score-point', songId:'song-oom', measures:{from:20, to:22}, text:'목 과긴장', lessonId:'les-1114', created:at('2026-11-14'), updated:at('2026-11-14'), fromMark:'stroke-1'},
      {id:'point:p3', kind:'score-point', text:'목 과긴장 고음', lessonId:'les-1121', created:at('2026-11-21'), updated:at('2026-11-21'), severity:4, rank:1},
      {id:'point:p4', kind:'score-point', text:'고음에서 턱 긴장', lessonId:'les-1121', created:at('2026-11-21', 13), updated:at('2026-11-21'), rank:2},
      {id:'point-run:r1', kind:'score-point-run', songId:'song-oom', date:'2026-11-22', at:1, results:{'point:p1':'kept'}}],
    deleted:{}};
}
let n = 0;
const uid = () => 'u' + (++n);
const change = (data, fn) => { fn(data); return data; };
/** E2E-14 steps 1–2: I1 from p1 (p2 linked), I2 from p3 merged into I1, p4 linked to I1 then split to I3. */
function grouped() {
  const d = base();
  const i1 = M.createIssue(d, {title:'목 과긴장', skillKeys:['pitch-stability'], songIds:['song-oom'], pointIds:['point:p1']}, {now:at('2026-11-07', 20), uid:'I1'});
  M.link(d, 'point:p2', i1.id);
  const i2 = M.createIssue(d, {title:'목 과긴장 고음', pointIds:['point:p3']}, {now:at('2026-11-21', 20), uid:'I2'});
  M.link(d, 'point:p4', i1.id);
  M.merge(d, i2.id, i1.id);
  return d;
}

test('statistics are computed from the linked points and the lessons, and nothing is stored for them', () => {
  const d = grouped();
  const s = M.stats(d, 'issue:I1', {today:'2026-11-29'});
  assert.equal(s.count, 4);
  assert.equal(s.first, '2026-11-07'); assert.equal(s.last, '2026-11-21');
  assert.deepEqual(s.lessons.map(g => [g.date, g.count, g.severity]), [['2026-11-07', 1, null], ['2026-11-14', 1, null], ['2026-11-21', 2, 4]]);
  assert.deepEqual(s.line, [{date:'2026-11-21', severity:4, count:2}]);
  // The problem rows carry no count / date / rate copies.
  for (const r of d.issues) for (const k of ['count', 'firstDate', 'lastDate', 'rate', 'status']) if (r.kind === 'issue') assert.equal(k in r, false, k);
  // Split p4 to I3: I1 keeps three points over three lessons (1·1·1), I3 gets one and an open row.
  const i3 = M.split(d, 'issue:I1', ['point:p4'], {title:'턱 긴장', now:at('2026-11-22'), uid:'I3'});
  assert.equal(M.point(d, 'point:p4').issueId, i3.id);
  assert.deepEqual(M.stats(d, 'issue:I1').lessons.map(g => g.count), [1, 1, 1]);
  assert.deepEqual(M.current(d, i3.id).rows.map(r => r.status), ['open']);
  assert.deepEqual(M.solutionsOf(d, i3.id), []);
});

test('a deleted lesson keeps its points (D8): dated by when they were made and still counted', () => {
  const d = grouped();
  d.lessons = d.lessons.filter(l => l.id !== 'les-1114'); d.deleted.lessons = ['les-1114'];
  const s = M.stats(d, 'issue:I1');
  assert.equal(s.count, 4);
  const g = s.lessons.find(x => x.deleted);
  assert.equal(g.date, '2026-11-14'); assert.equal(g.count, 1);
  assert.equal(M.lessonGone(d, M.point(d, 'point:p2')), true);
});

test('merging only marks the merged problem; a chain resolves, a loop is refused, undo gives the same numbers', () => {
  const d = grouped(), before = structuredClone(d);
  assert.equal(M.resolve(d, 'issue:I2'), 'issue:I1');
  assert.deepEqual(M.members(d, 'issue:I1').sort(), ['issue:I1', 'issue:I2']);
  assert.deepEqual(M.tops(d).map(r => r.id), ['issue:I1']);
  // p3 still says I2: nothing was rewritten.
  assert.equal(M.point(d, 'point:p3').issueId, 'issue:I2');
  assert.throws(() => M.merge(d, 'issue:I1', 'issue:I2'), /합칠 수는 없어요/);
  assert.throws(() => M.merge(d, 'issue:I1', 'issue:I1'));
  // Two steps: I4 → I2 → I1 shows all under I1.
  M.createIssue(d, {title:'목에 힘'}, {now:1, uid:'I4'}); M.merge(d, 'issue:I4', 'issue:I2');
  assert.equal(M.resolve(d, 'issue:I4'), 'issue:I1');
  // A loop written by hand (two devices) stops and gives back the asked id.
  const loop = structuredClone(d); loop.issues.find(r => r.id === 'issue:I1').mergedInto = 'issue:I4';
  assert.equal(M.resolve(loop, 'issue:I1'), 'issue:I1');
  // Undo: the numbers are those before the merge.
  const statsI1 = M.stats(before, 'issue:I1');
  M.unmerge(d, 'issue:I4'); M.unmerge(d, 'issue:I2');
  assert.equal(M.stats(d, 'issue:I1').count, 3); assert.equal(M.stats(d, 'issue:I2').count, 1);
  M.merge(d, 'issue:I2', 'issue:I1');
  assert.deepEqual(M.stats(d, 'issue:I1'), statsI1);
});

test('suggestions: FR-I-01 example ranks first, same skill and song add to it, nothing is written', () => {
  const d = base();
  M.createIssue(d, {title:'롱톤 끝 음 처짐', skillKeys:['pitch-stability'], songIds:['song-oom']}, {now:1, uid:'L1'});
  M.createIssue(d, {title:'모음 /a/ 납작함'}, {now:2, uid:'L2'});
  M.createIssue(d, {title:'롱톤 끝 처짐'}, {now:3, uid:'L3'});
  const before = JSON.stringify(d);
  const got = M.suggest(d, {text:'롱톤 끝에서 음이 처짐', tag:'pitch', songId:'song-oom'});
  assert.equal(got[0].issueId, 'issue:L1');
  assert.ok(got[0].score > got[1].score);
  assert.ok(got.every(x => x.score >= M.SUGGEST_MIN)); assert.ok(got.length <= 3);
  assert.equal(got.some(x => x.issueId === 'issue:L2'), false);
  // The same normalised words are 1 (spaces, brackets, width).
  assert.equal(M.likeness('목 (과)긴장', '목과긴장'), 1);
  assert.equal(JSON.stringify(d), before);
});

test('status: newest row is current, open when none, six values only, both devices keep their rows', () => {
  const d = grouped();
  assert.equal(M.current(d, 'issue:I1').status, 'open');
  assert.throws(() => M.setStatus(d, 'issue:I1', 'solved'), /상태/);
  const phone = structuredClone(d), tablet = structuredClone(d);
  M.setStatus(phone, 'issue:I1', 'understanding', {now:at('2026-11-14', 21)});
  M.setStatus(tablet, 'issue:I1', 'practicing', {now:at('2026-11-20', 21)});
  for (const x of [phone, tablet]) for (const r of x.issues) r.updatedAt ??= 1;
  const out = DM.merge(phone, tablet).data;
  assert.deepEqual(M.current(out, 'issue:I1').rows.map(r => r.status), ['open', 'understanding', 'practicing']);
  assert.equal(M.current(out, 'issue:I1').status, 'practicing');
  // The merged I2's own 미해결 row (made when it was created, 11/21) is history under I1, not I1's status.
  assert.deepEqual(M.current(out, 'issue:I1').history.map(r => [r.issueId, r.status]), [['issue:I1', 'open'], ['issue:I1', 'understanding'], ['issue:I1', 'practicing'], ['issue:I2', 'open']]);
  // A second row in the same millisecond gets its own id.
  const a = M.setStatus(d, 'issue:I1', 'practicing', {now:5}), b = M.setStatus(d, 'issue:I1', 'improving', {now:5});
  assert.notEqual(a.id, b.id); assert.match(b.id, /^ist:issue:I1:\d+$/);
});

test('재발일까요? is proposed only after a new point on 부분 개선 / 안정화, and is the only proposal there is', () => {
  for (const [status, want] of [['open', 0], ['understanding', 0], ['practicing', 0], ['relapsed', 0], ['improving', 1], ['stable', 1]]) {
    const d = grouped();
    M.setStatus(d, 'issue:I1', status, {now:at('2026-11-27')});
    assert.deepEqual(M.proposals(d, 'issue:I1'), [], status + ' before a new point');
    d.lessons.push(lesson('les-1128', '2026-11-28'));
    const p = M.addPoint(d, {text:'목 과긴장', lessonId:'les-1128'}, {now:at('2026-11-28'), uid:'p6'});
    const before = JSON.stringify(d);
    M.link(d, p.id, 'issue:I1');
    const got = M.proposals(d, 'issue:I1');
    assert.equal(got.length, want, status);
    if (want) assert.deepEqual(got, [{kind:'relapsed', pointId:'point:p6'}]);
    assert.equal(M.current(d, 'issue:I1').status, status, 'nothing was written by asking');
    assert.notEqual(JSON.stringify(d), before);
  }
});

test('no automatic resolving: 0–20 lessons without a mention propose nothing and change nothing, only the fact moves', () => {
  for (let k = 0; k <= 20; k++) {
    const d = grouped();
    M.setStatus(d, 'issue:I1', 'practicing', {now:at('2026-11-22')});
    for (let i = 1; i <= k; i++) d.lessons.push(lesson('les-x' + i, '2026-12-' + String(i).padStart(2, '0'), {feedback:''}));
    const before = JSON.stringify(d), today = '2026-12-31';
    assert.deepEqual(M.proposals(d, 'issue:I1'), []);
    assert.equal(M.current(d, 'issue:I1').status, 'practicing');
    // les-1205 is scheduled but its date passed: it counts as a lesson after the last mention.
    assert.equal(M.stats(d, 'issue:I1', {today}).silent, k + 1);
    assert.ok(M.prep(d, {today}).problems.some(x => x.issueId === 'issue:I1'), 'still in prep');
    assert.equal(JSON.stringify(d), before);
  }
  // The proposal function only ever returns 'relapsed'.
  assert.deepEqual([...new Set(M.proposals.toString().match(/kind:'[a-z-]+'/g))], ["kind:'relapsed'"]);
});

test('trials: every trial is listed from the first, the rate waits for 3; partial / not-yet / no are only in the denominator', () => {
  const d = grouped();
  const s2 = M.addSolution(d, {issueId:'issue:I1', source:'teacher', lessonId:'les-1114', text:'턱 아래 손가락 대고 롱톤'}, {now:1, uid:'S2'});
  const s4 = M.addSolution(d, {issueId:'issue:I1', source:'self', text:'빨대 발성 30초 후 롱톤'}, {now:2, uid:'S4'});
  M.addTrial(d, {target:s4.id, result:'works', date:'2026-11-23', mediaId:'m-oom-23'}, {now:at('2026-11-23')});
  M.addTrial(d, {target:s4.id, result:'not-yet', date:'2026-11-25'}, {now:at('2026-11-25')});
  let r = M.reproduction(M.trialsOf(d, s4.id));
  assert.equal(r.n, 2); assert.equal(r.rate, null); assert.equal(r.list.length, 2); assert.equal(r.last, 'not-yet');
  assert.equal(M.rateText(r), '아직 부족해요 (2/3)');
  for (const [date, result] of [['2026-11-22', 'works'], ['2026-11-24', 'partial'], ['2026-11-25', 'works'], ['2026-11-26', 'works']]) M.addTrial(d, {target:s2.id, result, date}, {now:at(date)});
  r = M.reproduction(M.trialsOf(d, s2.id));
  assert.deepEqual([r.n, r.works, r.partial, r.rate, r.last], [4, 3, 1, 75, 'works']);
  assert.equal(M.rateText(r), '효과 있음 3/4 · 75%');
  assert.equal(M.reproduction([{result:'works'}, {result:'no'}, {result:'no'}, {result:'works'}]).rate, 50);
  assert.equal(M.reproduction([]).rate, null);
  // The solutions of a problem, best rate first; one under 3 trials after.
  assert.deepEqual(M.solutionsOf(d, 'issue:I1').map(s => s.id), [s2.id, s4.id]);
  // Ids: target + base36 time + 4 letters, different even in the same millisecond.
  const ids = new Set(Array.from({length:50}, () => M.addTrial(d, {target:s2.id, result:'works', date:'2026-11-27'}, {now:7}).id));
  assert.equal(ids.size, 50);
  for (const id of ids) assert.match(id, /^trial:sol:S2:7[0-9a-z]{4}$/);
  // Editing keeps it one row; only result and note change.
  const t = d.discoveries[0], copy = {...t};
  M.editTrial(d, t.id, {result:'partial', note:'반 박 일찍 숨'});
  assert.deepEqual({...t, result:copy.result, note:undefined}, {...copy, note:undefined});
  // A merged problem's solutions show under the target, marked as from it.
  const s3 = M.addSolution(d, {issueId:'issue:I2', text:'/u/ 로 시작'}, {now:3, uid:'S3'});
  assert.equal(M.solutionsOf(d, 'issue:I1').find(s => s.id === s3.id).from, 'issue:I2');
});

test('focus: twice in the last 4 lessons and not 안정화', () => {
  const d = grouped();
  const ids = () => M.focus(d, {today:'2026-11-29'}).map(x => x.issueId);
  assert.deepEqual(ids(), ['issue:I1']);
  let t = at('2026-11-28');
  for (const [status, want] of [['improving', ['issue:I1']], ['relapsed', ['issue:I1']], ['stable', []]]) {
    M.setStatus(d, 'issue:I1', status, {now:t++});
    assert.deepEqual(ids(), want, status);
  }
  // Once only: no candidate.
  const one = base(); M.createIssue(one, {title:'턱', pointIds:['point:p4']}, {now:1, uid:'X'});
  assert.deepEqual(M.focus(one, {today:'2026-11-29'}), []);
  // Confirming writes issueTargets on the week row and keeps its other fields.
  M.setFocus(d, 'week:2026-11-30', 'issue:I1', 3);
  assert.deepEqual(d.practicePlans[0], {id:'week:2026-11-30', period:'week', date:'2026-11-30', targetMinutes:120, issueTargets:[{issueId:'issue:I1', times:3}]});
  M.setFocus(d, 'month:2026-12', 'issue:I1');
  assert.deepEqual(d.practicePlans[1], {id:'month:2026-12', period:'month', date:'2026-12-01', issueTargets:[{issueId:'issue:I1', times:2}]});
});

test('next-lesson prep: open problems, solutions that worked by rate, not-yet as questions; nothing stored', () => {
  const d = grouped();
  M.split(d, 'issue:I1', ['point:p4'], {title:'턱 긴장', now:at('2026-11-22'), uid:'I3'});
  const s2 = M.addSolution(d, {issueId:'issue:I1', text:'턱 아래 손가락 대고 롱톤'}, {now:1, uid:'S2'});
  const s4 = M.addSolution(d, {issueId:'issue:I1', source:'self', text:'빨대 발성 30초 후 롱톤'}, {now:2, uid:'S4'});
  for (const [date, result] of [['2026-11-22', 'works'], ['2026-11-24', 'partial'], ['2026-11-25', 'works'], ['2026-11-26', 'works']]) M.addTrial(d, {target:s2.id, result, date}, {now:at(date)});
  M.addTrial(d, {target:s4.id, result:'works', date:'2026-11-23'}, {now:at('2026-11-23')});
  M.addTrial(d, {target:s4.id, result:'not-yet', date:'2026-11-25'}, {now:at('2026-11-25')});
  const before = JSON.stringify(d);
  const p = M.prep(d, {today:'2026-11-29', homework:[{id:'asg-1', title:'롱톤 10초 × 5', sessions:2}]});
  assert.deepEqual(p.problems.map(x => x.issueId), ['issue:I1', 'issue:I3']);
  assert.deepEqual(p.works.map(w => [w.solutionId, w.rate, w.n]), [[s2.id, 75, 4], [s4.id, null, 2]]);
  assert.deepEqual(p.questions.map(q => q.solutionId), [s4.id]);
  const text = M.prepText(p);
  assert.match(text, /질문: ‘빨대 발성 30초 후 롱톤’가 아직 잘 안 돼요/);
  assert.match(text, /보여 드리기: ‘턱 아래 손가락 대고 롱톤’ · 효과 있음 75%/);
  assert.match(text, /보여 드리기: ‘빨대 발성 30초 후 롱톤’ · 시도 2회/);
  assert.match(text, /디렉션: 롱톤 10초 × 5 · 2번 했어요/);
  assert.equal(M.prepText(p, {questions:[s4.id]}).split('\n').length, 1);
  assert.equal(JSON.stringify(d), before);
  // A 안정화 problem leaves the list.
  M.setStatus(d, 'issue:I3', 'stable', {now:at('2026-11-28')});
  assert.deepEqual(M.prep(d, {today:'2026-11-29'}).problems.map(x => x.issueId), ['issue:I1']);
});

test('deleting: a problem takes its solutions, trials and status rows; its points stay unlinked; merged ones come back', () => {
  const d = grouped();
  const s = M.addSolution(d, {issueId:'issue:I1', text:'하품 직전 목 공간'}, {now:1, uid:'S1'});
  M.addTrial(d, {target:s.id, result:'works', date:'2026-11-22', mediaId:'m1'}, {now:2});
  M.addTrial(d, {target:s.id, result:'no', date:'2026-11-23'}, {now:3});
  const plan = M.deletePlan(d, 'issue:I1');
  assert.deepEqual([plan.points.length, plan.solutions.length, plan.trials.length, plan.statuses.length, plan.unmerge], [3, 1, 2, 1, ['issue:I2']]);
  const songs = structuredClone(d.songs), lessons = structuredClone(d.lessons);
  M.removeIssue(d, 'issue:I1');
  assert.equal(M.issue(d, 'issue:I1'), null);
  assert.deepEqual(M.trialRows(d), []); assert.deepEqual(M.solutionRows(d), []);
  for (const id of ['point:p1', 'point:p2', 'point:p4']) { const p = M.point(d, id); assert.ok(p); assert.equal('issueId' in p, false); }
  assert.equal(M.issue(d, 'issue:I2').mergedInto, undefined);
  assert.equal(M.stats(d, 'issue:I2').count, 1);
  assert.deepEqual(d.songs, songs); assert.deepEqual(d.lessons, lessons);
  // A solution alone takes its own trials only.
  const e = grouped();
  const a = M.addSolution(e, {issueId:'issue:I1', text:'A'}, {now:1, uid:'A'}), b = M.addSolution(e, {issueId:'issue:I1', text:'B'}, {now:1, uid:'B'});
  M.addTrial(e, {target:a.id, result:'works', date:'2026-11-22'}, {now:2}); M.addTrial(e, {target:b.id, result:'works', date:'2026-11-22'}, {now:2});
  M.removeSolution(e, a.id);
  assert.deepEqual(M.trialRows(e).map(t => t.target), [b.id]);
});

test('points: a point without song or measures is saved; the old helpers ignore it but keep the new fields', () => {
  const d = base();
  const p = M.addPoint(d, {text:'프레이즈 끝 숨 부족', lessonId:'les-1121', severity:3}, {now:at('2026-11-21'), uid:'free'});
  assert.deepEqual(p, {id:'point:free', kind:'score-point', text:'프레이즈 끝 숨 부족', created:at('2026-11-21'), updated:at('2026-11-21'), lessonId:'les-1121', severity:3, rank:3});
  assert.equal(P.isPoint(p), false);
  assert.ok(M.isOccurrence(p));
  assert.throws(() => M.addPoint(d, {text:'x', severity:6}, {uid:'bad'}), /심각도/);
  assert.throws(() => M.addPoint(d, {text:'x', measures:{from:1, to:2}}, {uid:'bad'}), /곡/);
  // The old point editor keeps rank / severity / issueId of a point with measures (FR-L-02).
  const d2 = grouped(), old = M.point(d2, 'point:p1');
  old.rank = 1; old.severity = 5;
  const edited = P.edit(old, {text:'목 과긴장 (12마디)'}, {now:9});
  assert.deepEqual([edited.rank, edited.severity, edited.issueId, edited.text], [1, 5, 'issue:I1', '목 과긴장 (12마디)']);
  // Ranks and edits change only their own fields; the 악보 필기 point keeps fromMark.
  M.reorder(d2, ['point:p2', 'point:p1']);
  M.editPoint(d2, 'point:p2', {severity:2}, {now:10});
  const p2 = M.point(d2, 'point:p2');
  assert.deepEqual([p2.rank, p2.severity, p2.fromMark, p2.measures], [1, 2, 'stroke-1', {from:20, to:22}]);
  // A merge between devices keeps the song-less point and its fields.
  for (const r of d.scoreAnnotations) r.updatedAt ??= 1;
  const out = DM.merge(base(), d).data;
  assert.deepEqual(out.scoreAnnotations.find(r => r.id === 'point:free').severity, 3);
  // A lesson's points in rank order; unlinked ones are listed for grouping.
  assert.deepEqual(M.lessonPoints(d, 'les-1121').map(x => x.id), ['point:p3', 'point:p4', 'point:free']);
  assert.deepEqual(M.unlinked(d).map(x => x.id).sort(), ['point:free', 'point:p1', 'point:p2', 'point:p3', 'point:p4']);
});

test('cards read the same numbers: song, home and status counts', () => {
  const d = grouped();
  M.split(d, 'issue:I1', ['point:p4'], {title:'턱 긴장', now:at('2026-11-22'), uid:'I3'});
  M.setStatus(d, 'issue:I3', 'stable', {now:at('2026-11-23')});
  const before = JSON.stringify(d);
  assert.deepEqual(M.counts(d), {open:1, understanding:0, practicing:0, improving:0, stable:1, relapsed:0});
  const song = M.ofSong(d, 'song-oom');
  assert.deepEqual(song.map(x => [x.issueId, x.count, x.last]), [['issue:I1', 3, '2026-11-21']]);
  const home = M.home(d, {today:'2026-11-29', week:{issueTargets:[{issueId:'issue:I2', times:2}]}});
  assert.deepEqual(home.map(x => [x.issueId, x.focus, x.count]), [['issue:I1', true, 3]]);
  assert.equal(M.summary(d, 'issue:I2').issueId, 'issue:I1');
  assert.equal(JSON.stringify(d), before);
});

/* 전·후 녹음 (takes, owner 2026-12-06): discoveries {kind:'take'} rows written only here. Invented ids: no real recording. */
const rnd = () => { let r = 0; return () => (r += .173) % 1; };
test('takes: attach writes one row (role take) with the recording’s own day; the same place again updates it', () => {
  const d = grouped(), recs = structuredClone(d.lessons);
  const t = M.attachTake(d, {issueId:'issue:I1', mediaId:'rec-a', date:'2026-11-21', lessonId:'les-1121'}, {now:at('2026-12-06'), rand:rnd()});
  assert.match(t.id, /^take:issue:I1:[0-9a-z]+[0-9a-z]{4}$/);
  assert.deepEqual({...t, id:''}, {id:'', kind:'take', issueId:'issue:I1', mediaId:'rec-a', role:'take', date:'2026-11-21', created:at('2026-12-06'), updatedAt:at('2026-12-06'), lessonId:'les-1121'});
  // date is the recording's day (2026-11-21), never the day it was attached (2026-12-06).
  assert.notEqual(t.date, '2026-12-06');
  // An old screen or link may still say before / after: written as 'take' (no 전·후 since 2026-12-08).
  const again = M.attachTake(d, {issueId:'issue:I1', mediaId:'rec-a', role:'after', date:'2026-12-06'}, {now:at('2026-12-07')});
  assert.equal(again.id, t.id); assert.equal(again.role, 'take'); assert.equal(again.date, '2026-11-21');
  assert.equal(M.takeRows(d).length, 1);
  // One recording can be on several problems.
  M.createIssue(d, {title:'숨 부족'}, {now:1, uid:'I9'});
  M.attachTake(d, {issueId:'issue:I9', mediaId:'rec-a', date:'2026-11-21'}, {now:at('2026-12-08'), rand:rnd()});
  assert.deepEqual(M.takesOfMedia(d, 'rec-a').map(x => [x.issueId, x.role]), [['issue:I1', 'take'], ['issue:I9', 'take']]);
  // Refusals say why in plain words; nothing else in the store moved.
  assert.throws(() => M.attachTake(d, {issueId:'issue:none', mediaId:'x', date:'2026-11-21'}), /디렉션/);
  assert.throws(() => M.attachTake(d, {issueId:'issue:I1', mediaId:'rec-b', role:'good', date:'2026-11-21'}), /녹음인지 예시인지/);
  assert.throws(() => M.attachTake(d, {issueId:'issue:I1', mediaId:'rec-b', date:'12/6'}), /날짜/);
  assert.deepEqual(d.lessons, recs);
  // The rows are not trials: rates and trial lists do not see them.
  assert.deepEqual(M.trialRows(d), []);
});

test('takes: several sections of one recording on one problem are several rows; the same place updates; a whole one is its own', () => {
  const d = grouped(), r = rnd();
  const a = M.attachTake(d, {issueId:'issue:I1', mediaId:'rec-l', date:'2026-11-28', segment:{start:72, end:84, measures:'20–21', segBy:'auto'}, duration:1800}, {now:10, rand:r});
  const b = M.attachTake(d, {issueId:'issue:I1', mediaId:'rec-l', date:'2026-11-28', segment:{start:610, end:622, measures:'20–21', segBy:'auto'}, duration:1800}, {now:11, rand:r});
  assert.notEqual(a.id, b.id);
  // Nearly the same place (shares more than half): that row, moved; no third row.
  const a2 = M.attachTake(d, {issueId:'issue:I1', mediaId:'rec-l', date:'2026-11-28', segment:{start:74, end:85, segBy:'hand'}}, {now:12, rand:r});
  assert.equal(a2.id, a.id); assert.deepEqual([a2.start, a2.end, a2.segBy], [74, 85, 'hand']);
  // The whole recording (segment null) is another place.
  const w = M.attachTake(d, {issueId:'issue:I1', mediaId:'rec-l', date:'2026-11-28', segment:null}, {now:13, rand:r});
  assert.equal(M.takeRows(d).length, 3); assert.equal(M.section(w), null);
  // The list: by day, then where in the recording (whole first), then attach time.
  assert.deepEqual(M.takesOf(d, 'issue:I1').map(t => M.section(t)?.start ?? 'whole'), ['whole', 74, 610]);
  assert.deepEqual(M.takeCounts(d, 'issue:I1'), {takes:3, example:0});
  assert.equal(M.takeCountText(M.takeCounts(d, 'issue:I1')), '녹음 3개');
  assert.equal(M.samePlace({start:0, end:10}, {start:6, end:20}), false);
  assert.equal(M.samePlace({start:0, end:10}, {start:4, end:12}), true);
  assert.equal(M.samePlace(null, null), true); assert.equal(M.samePlace(null, {start:0, end:1}), false);
});

test('takes: 예시 on / off, verdict and detach change only the take row and keep unknown fields; the recording is never touched', () => {
  const d = grouped();
  const t = M.attachTake(d, {issueId:'issue:I1', mediaId:'rec-a', date:'2026-11-21'}, {now:10, rand:rnd()});
  const row = d.discoveries.find(r => r.id === t.id); row.fromNewerApp = {keep:true};
  M.setTakeRole(d, t.id, 'example', {now:11});
  M.setVerdict(d, t.id, 'better', {now:12});
  assert.deepEqual([row.role, row.verdict, row.fromNewerApp, row.updatedAt], ['example', 'better', {keep:true}, 12]);
  M.setTakeRole(d, t.id, 'take', {now:13}); assert.equal(row.role, 'take');
  assert.throws(() => M.setVerdict(d, t.id, 'great'), /느낌/);
  M.setVerdict(d, t.id, '', {now:14}); assert.equal('verdict' in row, false);
  const media = [{id:'rec-a', name:'레슨 녹음 11.21'}], copy = structuredClone(media);
  M.detachTake(d, t.id);
  assert.equal(M.take(d, t.id), null); assert.deepEqual(M.takesOf(d, 'issue:I1'), []);
  assert.deepEqual(media, copy);
  assert.throws(() => M.detachTake(d, t.id), /찾을 수 없어요/);
  // Inside VZ.change the removed row becomes a tombstone (core.js); a new attach of the same pair gets a new id.
  d.deleted.discoveries = [t.id];
  const next = M.attachTake(d, {issueId:'issue:I1', mediaId:'rec-a', date:'2026-11-21'}, {now:10, rand:rnd()});
  assert.notEqual(next.id, t.id);
});

test('old 전 / 후 rows: shown as ordinary items of the list by time, never rewritten by the app on its own', () => {
  const d = grouped();
  const old = [{id:'take:issue:I1:old1abcd', kind:'take', issueId:'issue:I1', mediaId:'m-old-after', role:'after', date:'2026-11-28', created:5, updatedAt:5, verdict:'better'},
    {id:'take:issue:I1:old2abcd', kind:'take', issueId:'issue:I1', mediaId:'m-old-before', role:'before', date:'2026-11-21', created:4, updatedAt:4}];
  (d.discoveries ||= []).push(...structuredClone(old));
  M.attachTake(d, {issueId:'issue:I1', mediaId:'m-new', date:'2026-11-25'}, {now:9, rand:rnd()});
  assert.deepEqual(M.takesOf(d, 'issue:I1').map(t => t.mediaId), ['m-old-before', 'm-new', 'm-old-after']);
  assert.deepEqual(M.takeCounts(d, 'issue:I1'), {takes:3, example:0});
  // Attaching that recording there again (role take, the same place) leaves the old role and verdict as they were.
  M.attachTake(d, {issueId:'issue:I1', mediaId:'m-old-after', role:'take', date:'2026-11-28'}, {now:20});
  M.setTakeRole(d, 'take:issue:I1:old1abcd', 'take', {now:21});
  assert.deepEqual(d.discoveries.filter(x => x.id.includes(':old')), old);
});

test('takesOf: one list by the recording day, then section start, then attach time; 예시 after; merged problems show theirs', () => {
  const d = grouped(), r = rnd();
  M.attachTake(d, {issueId:'issue:I1', mediaId:'m-1203', date:'2026-12-03'}, {now:5, rand:r});
  M.attachTake(d, {issueId:'issue:I1', mediaId:'m-1128b', date:'2026-11-28'}, {now:4, rand:r});
  M.attachTake(d, {issueId:'issue:I1', mediaId:'m-1128a', date:'2026-11-28'}, {now:3, rand:r});
  M.attachTake(d, {issueId:'issue:I1', mediaId:'m-ex', role:'example', date:'2026-11-01', note:'선생님 시범'}, {now:2, rand:r});
  // I2 is merged into I1: its take shows under I1 (marked from), as its solutions do.
  M.attachTake(d, {issueId:'issue:I2', mediaId:'m-merged', date:'2026-11-21'}, {now:1, rand:r});
  const list = M.takesOf(d, 'issue:I1');
  assert.deepEqual(list.map(t => t.mediaId), ['m-merged', 'm-1128a', 'm-1128b', 'm-1203', 'm-ex']);
  assert.deepEqual(list.map(t => t.from), ['issue:I2', '', '', '', '']);
  assert.deepEqual(M.takeCounts(d, 'issue:I1'), {takes:4, example:1});
  assert.equal(M.takeCountText(M.takeCounts(d, 'issue:I1')), '녹음 4개 · 예시 1개');
  // The same recording on I1 and on merged I2: shown from I1 only (its own wins).
  M.attachTake(d, {issueId:'issue:I2', mediaId:'m-1128a', date:'2026-11-28', segment:{start:1, end:5}}, {now:20, rand:r});
  assert.equal(M.takesOf(d, 'issue:I1').filter(t => t.mediaId === 'm-1128a').length, 1);
  assert.equal(M.takesOf(d, 'issue:I1').find(t => t.mediaId === 'm-1128a').issueId, 'issue:I1');
  // Unmerged, I2 keeps its own.
  M.unmerge(d, 'issue:I2');
  assert.deepEqual(M.takesOf(d, 'issue:I2').map(t => t.mediaId), ['m-merged', 'm-1128a']);
  // A take whose problem is gone (deleted on another device) is not shown anywhere.
  d.discoveries.push({id:'take:issue:gone:1abcd', kind:'take', issueId:'issue:gone', mediaId:'m-x', role:'take', date:'2026-11-01', created:1});
  assert.deepEqual(M.takesOfMedia(d, 'm-x'), []);
});

test('deleting a problem drops its takes (counted in the plan), never a recording; merged problems keep theirs', () => {
  const d = grouped(), r = rnd();
  M.attachTake(d, {issueId:'issue:I1', mediaId:'rec-1', role:'before', date:'2026-11-21'}, {now:1, rand:r});
  M.attachTake(d, {issueId:'issue:I1', mediaId:'rec-2', role:'after', date:'2026-11-28'}, {now:2, rand:r});
  M.attachTake(d, {issueId:'issue:I2', mediaId:'rec-3', role:'after', date:'2026-11-28'}, {now:3, rand:r});
  const plan = M.deletePlan(d, 'issue:I1');
  assert.equal(plan.takes.length, 2);
  M.removeIssue(d, 'issue:I1');
  assert.deepEqual(M.takeRows(d).map(t => t.mediaId), ['rec-3']);
  assert.deepEqual(M.takesOf(d, 'issue:I2').map(t => t.mediaId), ['rec-3']);
});

test('verdict → trial: better/same/notyet record works/partial/not-yet once per solution and recording; status never moves', () => {
  const d = grouped(), r = rnd();
  const s = M.addSolution(d, {issueId:'issue:I1', text:'하품 공간'}, {now:1, uid:'S9'});
  const t = M.attachTake(d, {issueId:'issue:I1', mediaId:'rec-after', role:'after', date:'2026-12-03'}, {now:2, rand:r});
  const status = JSON.stringify(M.current(d, 'issue:I1'));
  assert.throws(() => M.trialFromVerdict(d, {takeId:t.id, solutionId:s.id}), /느낌/);
  for (const [v, result] of [['better', 'works'], ['same', 'partial'], ['notyet', 'not-yet']]) {
    M.setVerdict(d, t.id, v, {now:3});
    M.trialFromVerdict(d, {takeId:t.id, solutionId:s.id, songId:'song-oom'}, {now:4, rand:r});
    const trials = M.trialsOf(d, s.id);
    assert.equal(trials.length, 1);
    assert.deepEqual([trials[0].result, trials[0].mediaId, trials[0].songId, trials[0].date], [result, 'rec-after', 'song-oom', '2026-12-03']);
  }
  assert.equal(JSON.stringify(M.current(d, 'issue:I1')), status);
  assert.equal(M.statusRows(d).filter(x => x.issueId === 'issue:I1').length, 1);
});

test('reference value: only from saved results; notes → whole-take compare, else saved 음정 평균 오차; otherwise why not', () => {
  const S = require('../app/segment-ab-model.js');
  const notes = dev => Array.from({length:6}, (_, i) => ({t:i, dur:.8, dev}));
  const ok = M.takeReference({seconds:8, notes:notes(24)}, {seconds:8, notes:notes(-11)}, {S});
  assert.deepEqual([ok.status, ok.before, ok.after, ok.trend, ok.source], ['ok', 24, 11, 'lower', 'notes']);
  const saved = (v, cents, voiced = 30) => ({v, metrics:{voicedSeconds:voiced, intonation:{meanAbsCents:cents, notes:12}}, confidence:{pitchConfidence:.9}});
  const reliable = a => a.metrics.voicedSeconds >= 10;
  assert.deepEqual(M.takeReference(saved(2, 24), saved(2, 22.5), {S, ok:reliable}), {status:'ok', before:24, after:22.5, delta:-1.5, trend:'similar', source:'saved'});
  assert.match(M.takeReference(null, saved(2, 22), {S}).reason, /앞 녹음을 아직 분석하지 않았어요/);
  assert.match(M.takeReference(null, null, {S}).reason, /두 녹음 모두/);
  assert.match(M.takeReference(saved(2, 24, 4), saved(2, 20), {S, ok:reliable}).reason, /반주가 크거나/);
  assert.match(M.takeReference(saved(1, 24), saved(2, 20), {S, ok:reliable}).reason, /다른 방식/);
  assert.match(M.takeReference({seconds:2, notes:[{t:0, dur:.5, dev:3}]}, {seconds:8, notes:notes(5)}, {S}).reason, /길게 낸 음/);
});
test('문제 · 방법 on a 레슨 디렉션: addPoint keeps a 방법 (a 방법 only is the line too), editPoint changes or takes it away, every other field stays', () => {
  const d = {scoreAnnotations:[], issues:[], discoveries:[], lessons:[{id:'L1', date:'2026-12-01'}]};
  const a = M.addPoint(d, {text:'고음에서 턱이 들려요', how:'하품하듯 열기', lessonId:'L1'}, {now:1, uid:'a'});
  assert.equal(a.how, '하품하듯 열기');
  const b = M.addPoint(d, {text:'', how:'립트릴 5분', lessonId:'L1'}, {now:2, uid:'b'});
  assert.equal(b.text, '립트릴 5분'); assert.equal(b.how, '립트릴 5분');
  assert.throws(() => M.addPoint(d, {text:'', how:''}, {now:3, uid:'c'}));
  assert.throws(() => M.addPoint(d, {text:'x', how:'가'.repeat(M.POINT_MAX + 1)}, {now:3, uid:'c'}), /방법은/);
  a.extra = 'kept';
  M.editPoint(d, a.id, {how:'턱 아래 손가락'}); assert.equal(a.how, '턱 아래 손가락'); assert.equal(a.extra, 'kept');
  M.editPoint(d, a.id, {text:'고음 턱'}); assert.equal(a.how, '턱 아래 손가락');
  M.editPoint(d, a.id, {how:''}); assert.ok(!('how' in a));
});
