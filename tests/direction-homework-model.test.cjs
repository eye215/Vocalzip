// 디렉션 = 숙제 (owner 2026-12-08; app/direction-homework-model.js): a new 디렉션 of the latest lesson becomes this week's
// homework in the same change; [지켰어요] taps finish it at 3 (a 되돌리기 takes one back); recordings never count; old
// rows read as 0 taps; the account merge keeps the fields; the deployed app (98a788eb) keeps them untouched; 또 나옴.
// Invented data only.
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), {execFileSync} = require('node:child_process');
const H = require('../app/direction-homework-model.js'), DM = require('../data-merge.js');

let n = 0; const uid = () => 'hw-' + (++n);
const point = (id, lessonId, extra = {}) => ({id:'point:' + id, kind:'score-point', text:'디렉션 ' + id, songId:'s1', created:1, updated:1, ...(lessonId ? {lessonId} : {}), ...extra});
function data() {
  return {songs:[{id:'s1', title:'가상 곡'}], lessons:[
    {id:'L1', date:'2026-11-14', status:'done'}, {id:'L2', date:'2026-11-21', status:'done'}, {id:'L3', date:'2026-11-28', status:'done'},
    {id:'Lx', date:'2026-12-01', status:'cancelled'}, {id:'L4', date:'2026-12-12', status:'scheduled'}],
  assignments:[], practices:[], categories:[], scoreAnnotations:[], deleted:{}};
}
/** What VZ.change does around a change: pre → the edit → post. */
function change(d, fn, {today = '2026-12-08', now = 1000} = {}) { const b = H.pre(d); fn(d); return H.post(d, b, {today, now, uid, due:'2026-12-12'}); }

test('a new 디렉션 of the latest lesson becomes homework in the same change (0/3); an older lesson, a cancelled one or none: no', () => {
  const d = data();
  const r = change(d, x => x.scoreAnnotations.push(point('a', 'L3')));
  assert.equal(r.added.length, 1);
  const t = d.assignments[0];
  assert.deepEqual({pointId:t.pointId, lessonId:t.lessonId, lessonIds:t.lessonIds, status:t.status, auto:t.auto, title:t.title, songId:t.songId, startDate:t.startDate, dueDate:t.dueDate}, {pointId:'point:a', lessonId:'L3', lessonIds:['L3'], status:'active', auto:true, title:'디렉션 a', songId:'s1', startDate:'2026-12-08', dueDate:'2026-12-12'});
  assert.deepEqual(H.progress(t), {n:0, target:3, done:false, left:3});
  // L2 is older than L3 (done, up to today): filling in an old lesson makes no homework.
  assert.equal(change(d, x => x.scoreAnnotations.push(point('b', 'L2'))).added.length, 0);
  assert.equal(change(d, x => x.scoreAnnotations.push(point('c', 'Lx'))).added.length, 0, 'cancelled');
  assert.equal(change(d, x => x.scoreAnnotations.push(point('d', ''))).added.length, 0, 'no lesson');
  // A coming lesson (after today) counts as recent: its 디렉션 are written ahead.
  assert.equal(change(d, x => x.scoreAnnotations.push(point('e', 'L4'))).added.length, 1);
  // On 12-13, L4 (12-12) is the latest up to today: L3 is old now.
  assert.equal(change(d, x => x.scoreAnnotations.push(point('f', 'L3')), {today:'2026-12-13'}).added.length, 0);
  // A retired point, an edit of an existing one, a point that already has its row: nothing.
  assert.equal(change(d, x => x.scoreAnnotations.push(point('g', 'L3', {retired:5}))).added.length, 0);
  assert.equal(change(d, x => { x.scoreAnnotations.find(p => p.id === 'point:b').text = '고침'; }).added.length, 0, 'existing 디렉션 never get one afterwards');
  d.assignments.push({id:'mine', pointId:'point:h', lessonId:'L3', lessonIds:['L3'], status:'active', title:'h'});
  assert.equal(change(d, x => x.scoreAnnotations.push(point('h', 'L3'))).added.length, 0, 'it has one already');
});

test('the 디렉션 removed again (undo) takes only its untouched automatic homework; a tapped one or a person-made one stays', () => {
  const d = data();
  change(d, x => x.scoreAnnotations.push(point('a', 'L3'), point('b', 'L3')));
  assert.equal(d.assignments.length, 2);
  const tb = d.assignments.find(t => t.pointId === 'point:b');
  H.keep(d, tb.id, {now:50});
  d.assignments.push({id:'mine', pointId:'point:a', lessonId:'L2', lessonIds:['L2'], status:'active', title:'a'});
  const r = change(d, x => { x.scoreAnnotations = x.scoreAnnotations.filter(p => p.id !== 'point:a' && p.id !== 'point:b'); });
  assert.deepEqual(r.removed.length, 1);
  assert.deepEqual(d.assignments.map(t => t.id).sort(), [tb.id, 'mine'].sort());
});

test('지켰어요: taps count, the 3rd finishes it (status done, doneAt, doneBy); 되돌리기 takes one back and un-finishes; done refuses more', () => {
  const d = data();
  change(d, x => x.scoreAnnotations.push(point('a', 'L3')));
  const id = d.assignments[0].id;
  assert.deepEqual(H.keep(d, id, {now:100}), {at:100, n:1, target:3, finished:false});
  assert.deepEqual(H.keep(d, id, {now:100}), {at:101, n:2, target:3, finished:false}, 'the same ms twice is two taps');
  const third = H.keep(d, id, {now:300});
  assert.equal(third.finished, true);
  const t = d.assignments[0];
  assert.deepEqual([t.status, t.doneAt, t.doneBy, t.kept], ['done', 300, 'kept', [100, 101, 300]]);
  assert.throws(() => H.keep(d, id, {now:400}), /이미 끝낸/);
  assert.equal(H.unkeep(d, id, 300), true);
  assert.deepEqual([t.status, t.doneAt, t.doneBy, t.kept], ['active', undefined, undefined, [100, 101]]);
  assert.equal(H.unkeep(d, id, 999), false);
  // A homework finished by hand before (no doneBy) is never un-finished by a 되돌리기.
  d.assignments.push({id:'old', status:'done', doneAt:5, title:'옛 숙제', kept:[1]});
  H.unkeep(d, 'old', 1);
  assert.equal(d.assignments.find(x => x.id === 'old').status, 'done');
});

test('target: 1–10 (3 when missing or wrong); lowering it to what was kept finishes it; 다시 하기 starts a new count, old taps stay', () => {
  const d = data();
  d.assignments.push({id:'t', status:'active', title:'t', target:'x'});
  assert.equal(H.targetOf(d.assignments[0]), 3);
  H.setTarget(d, 't', 5); assert.equal(d.assignments[0].target, 5);
  H.keep(d, 't', {now:10}); H.keep(d, 't', {now:20});
  assert.equal(d.assignments[0].status, 'active');
  H.setTarget(d, 't', 2, {now:30});
  assert.deepEqual([d.assignments[0].status, d.assignments[0].doneBy], ['done', 'kept']);
  assert.throws(() => H.setTarget(d, 't', 11), /1~10/);
  H.setTarget(d, 't', 3); assert.equal('target' in d.assignments[0], false, 'the default is not stored');
  assert.equal(H.again(d, 't', {now:40}), true);
  const t = d.assignments[0];
  assert.deepEqual([t.status, t.since, t.kept, H.progress(t).n], ['active', 40, [10, 20], 0]);
});

test('old rows: no fields → 0/3 active, done stays done; bad kept entries are left out', () => {
  assert.deepEqual(H.progress({id:'a', status:'active'}), {n:0, target:3, done:false, left:3});
  assert.deepEqual(H.progress({id:'b', status:'done', doneAt:9}), {n:0, target:3, done:true, left:3});
  assert.deepEqual(H.allKept({kept:[3, 'x', null, -1, 2]}), [2, 3]);
});

test('a 부르면서 체크 run marking a 디렉션 kept is one tap of its active homework; missed and recordings add nothing', () => {
  const d = data();
  change(d, x => x.scoreAnnotations.push(point('a', 'L3'), point('b', 'L3')));
  const run = (id, results, at) => ({id:'point-run:' + id, kind:'score-point-run', songId:'s1', date:'2026-12-08', at, results, recordingId:'rec-1'});
  const r = change(d, x => x.scoreAnnotations.push(run('1', {'point:a':'kept', 'point:b':'missed'}, 500)));
  assert.deepEqual(r.kept.map(k => [k.n, k.at]), [[1, 500]]);
  const ta = d.assignments.find(t => t.pointId === 'point:a'), tb = d.assignments.find(t => t.pointId === 'point:b');
  assert.deepEqual([ta.kept, tb.kept], [[500], undefined]);
  // The same run again (an edit, not new) adds nothing.
  assert.equal(change(d, x => { x.scoreAnnotations.find(y => y.id === 'point-run:1').mode = 'list'; }).kept.length, 0);
  change(d, x => x.scoreAnnotations.push(run('2', {'point:a':'kept'}, 600), run('3', {'point:a':'kept'}, 700)));
  assert.equal(ta.status, 'done');
  // A recording (a take, a media row, the run's recordingId) is never a tap: the model reads no recording field.
  assert.equal(/mediaId|recordingId|discoveries/.test(fs.readFileSync(path.join(__dirname, '..', 'app', 'direction-homework-model.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')), false);
});

test('또 나옴: lessons of the 디렉션 by date (cancelled left out), the place of a lesson, and 숙제 끝낸 뒤 또 나옴', () => {
  const d = data();
  const pts = [point('a', 'L1'), point('b', 'L2'), point('c', 'L3'), point('x', 'Lx')];
  const r = H.repeats(d, pts, {dayOf:ms => new Date(ms).toISOString().slice(0, 10)});
  assert.deepEqual(r.lessons.map(l => l.id), ['L1', 'L2', 'L3']);
  assert.equal(H.repeatText(r, {lessonId:'L3'}), '또 나옴 · 3번째 (11/14 · 11/21 · 11/28)');
  assert.equal(H.repeatText(r), '또 나옴 · 3번 (11/14 · 11/21 · 11/28)');
  assert.equal(H.repeatText(H.repeats(d, [point('a', 'L1')])), '', 'once: nothing');
  assert.equal(r.afterDone, null);
  // The homework of the 11/14 디렉션 was finished on 11/18; 11/21 and 11/28 gave it again.
  d.assignments.push({id:'h', pointId:'point:a', status:'done', doneAt:Date.parse('2026-11-18T12:00:00Z'), title:'a'});
  const r2 = H.repeats(d, pts, {dayOf:ms => new Date(ms).toISOString().slice(0, 10)});
  assert.deepEqual(r2.afterDone, {date:'2026-11-28', doneDate:'2026-11-18'});
  assert.equal(H.afterDoneText(r2), '숙제 끝낸 뒤 또 나옴 (11/28)');
});

test('account merge keeps kept / target / since / auto (whole row, the newer updatedAt wins)', () => {
  const a = data(), b = data();
  a.assignments.push({id:'t', title:'t', status:'active', kept:[1, 2], target:4, since:1, auto:true, updatedAt:20});
  b.assignments.push({id:'t', title:'t', status:'active', kept:[1], updatedAt:10});
  const {data:m} = DM.merge(a, b);
  assert.deepEqual(m.assignments.find(t => t.id === 't'), a.assignments[0]);
  const {data:m2} = DM.merge(b, a);
  assert.deepEqual(m2.assignments.find(t => t.id === 't'), a.assignments[0], 'the newer row wins either way');
});

test('compatibility: the deployed app (98a788eb) reads, edits and merges a row with the new fields without losing them', () => {
  let src = '';
  try { src = execFileSync('git', ['show', '98a788eb:data-merge.js'], {cwd:path.join(__dirname, '..'), encoding:'utf8', stdio:['ignore', 'pipe', 'ignore']}); } catch { src = ''; }
  if (!src) return; // shallow copy without that commit
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vz-old-merge-'));
  fs.writeFileSync(path.join(dir, 'data-merge.js'), src);
  const OLD = require(path.join(dir, 'data-merge.js'));
  // The exact line: the whole newer row is kept (no field list).
  assert.ok(src.includes('map.set(id, tb > ta ? other : x);'));
  const a = data(), b = data();
  a.assignments.push({id:'t', title:'t', status:'done', doneAt:5, doneBy:'kept', kept:[1, 2, 5], auto:true, pointId:'point:a', updatedAt:20});
  b.assignments.push({id:'t', title:'t', status:'active', updatedAt:10});
  assert.deepEqual(OLD.merge(a, b).data.assignments[0], a.assignments[0]);
  // The old screens change status / doneAt in place (views-lessons.js, lesson-day.js, lesson-tab.js at 98a788eb):
  const old = (cmd) => execFileSync('git', ['show', '98a788eb:' + cmd], {cwd:path.join(__dirname, '..'), encoding:'utf8', stdio:['ignore', 'pipe', 'ignore']});
  assert.match(old('app/views-lessons.js'), /x\.status = done \? 'done' : 'active'; if \(done\) x\.doneAt = Date\.now\(\); else delete x\.doneAt;/);
  assert.match(old('app/lesson-tab.js'), /x\.status = done \? 'done' : 'active'; if \(done\) x\.doneAt = Date\.now\(\); else delete x\.doneAt;/);
  // …so a row un-finished there keeps its taps; here it reads as active with those taps (the person can tap on).
  const t = {...a.assignments[0], status:'active'}; delete t.doneAt;
  assert.deepEqual(H.progress(t), {n:3, target:3, done:false, left:0});
});
