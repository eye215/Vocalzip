const test = require('node:test'), assert = require('node:assert/strict');
const M = require('../data-merge.js');
const base = () => ({categories:[], songs:[], lessons:[], assignments:[], practices:[]});
test('Nothing on either side is lost: device and cloud records are unioned by id', () => {
  const device = {...base(), songs:[{id:'s1', title:'This Is the Moment'}, {id:'s3', title:'새 곡'}], practices:[{id:'p1', minutes:30}]};
  const cloud = {...base(), songs:[{id:'s1', title:'This Is the Moment'}, {id:'s2', title:'On My Own'}], lessons:[{id:'l1', date:'2026-11-01'}]};
  const {data, added} = M.merge(device, cloud);
  assert.deepEqual(data.songs.map(s => s.id), ['s1', 's3', 's2']);
  assert.deepEqual(data.lessons.map(l => l.id), ['l1']);
  assert.deepEqual(data.practices.map(p => p.id), ['p1']);
  assert.equal(added.songs, 1);
});
test('An empty device (new browser) never wipes the cloud, and a stale cloud never wipes the device', () => {
  const full = {...base(), songs:[{id:'s1', title:'a'}, {id:'s2', title:'b'}]};
  assert.equal(M.merge(base(), full).data.songs.length, 2);
  assert.equal(M.merge(full, base()).data.songs.length, 2);
});
test('Deliberate deletions (tombstones) win on both sides; newer updatedAt wins on conflicts', () => {
  const device = {...base(), songs:[{id:'s1', title:'new title', updatedAt:200}], deleted:{songs:['s2']}};
  const cloud = {...base(), songs:[{id:'s1', title:'old title', updatedAt:100}, {id:'s2', title:'deleted on phone'}]};
  const {data} = M.merge(device, cloud);
  assert.deepEqual(data.songs, [{id:'s1', title:'new title', updatedAt:200}]);
  assert.deepEqual(data.deleted.songs, ['s2']);
  const newerCloud = M.merge({...base(), songs:[{id:'s1', title:'x', updatedAt:1}]}, {...base(), songs:[{id:'s1', title:'y', updatedAt:2}]}).data;
  assert.equal(newerCloud.songs[0].title, 'y');
});
test('Without timestamps the device version wins and other fields are kept', () => {
  const {data} = M.merge({...base(), songs:[{id:'s1', title:'device'}], extra:1}, {...base(), songs:[{id:'s1', title:'cloud'}], comparisonReports:[{id:'r1'}]});
  assert.equal(data.songs[0].title, 'device');
  assert.equal(data.extra, 1);
  assert.deepEqual(data.comparisonReports, [{id:'r1'}]);
  assert.ok(M.valid(data));
});

test('Daily goal checks from different devices and explicit plan deletions survive sync',()=>{
 const a={...base(),dailyGoals:[{id:'a',date:'2026-11-07',completed:true,updatedAt:20},{id:'b',completed:false,updatedAt:1}],practicePlans:[{id:'day:2026-11-07',targetMinutes:30}],deleted:{practicePlans:['week:2026-11-02']}};
 const b={...base(),dailyGoals:[{id:'a',completed:false,updatedAt:1},{id:'b',completed:true,updatedAt:30}],practicePlans:[{id:'week:2026-11-02',targetMinutes:180}]};
 const out=M.merge(a,b).data;
 assert.deepEqual(out.dailyGoals.map(g=>[g.id,g.completed]),[['a',true],['b',true]]);
 assert.deepEqual(out.practicePlans.map(p=>p.id),['day:2026-11-07']);
 assert.deepEqual(out.deleted.practicePlans,['week:2026-11-02']);
});

// Tombstones carry {at, seen} (deletedAt, written by core.js): an edit the deleting device never saw wins.
test('A goal checked on another device survives a routine ended here, whichever happened first', () => {
  const goal = (updatedAt, completed) => ({id:'g1', title:'호흡 연습', completed, updatedAt});
  // Created at t=1 on both. Phone ends the routine (removing today's unchecked goal); tablet checks it.
  for (const [endAt, checkAt] of [[1000, 1500], [1500, 1000]]) {
    const phone = {...base(), dailyGoals:[], deleted:{dailyGoals:['g1']}, deletedAt:{dailyGoals:{g1:{at:endAt, seen:1}}}};
    const tablet = {...base(), dailyGoals:[goal(checkAt, true)]};
    for (const [first, second] of [[phone, tablet], [tablet, phone]]) {
      const {data} = M.merge(first, second);
      assert.deepEqual(data.dailyGoals, [goal(checkAt, true)], 'end '+endAt+' check '+checkAt);
      assert.equal(data.deleted.dailyGoals, undefined);
      assert.equal(data.deletedAt, undefined);
    }
  }
});
test('A deletion made after seeing the latest edit still wins, and its record is kept for the next merge', () => {
  const phone = {...base(), dailyGoals:[], deleted:{dailyGoals:['g1']}, deletedAt:{dailyGoals:{g1:{at:2000, seen:1500}}}};
  const tablet = {...base(), dailyGoals:[{id:'g1', completed:true, updatedAt:1500}]};
  const {data} = M.merge(tablet, phone);
  assert.deepEqual(data.dailyGoals, []);
  assert.deepEqual(data.deleted.dailyGoals, ['g1']);
  assert.deepEqual(data.deletedAt, {dailyGoals:{g1:{at:2000, seen:1500}}});
});
test('Old tombstones without deletedAt still always win (unchanged), and two tombstones keep the better-informed one', () => {
  const old = {...base(), dailyGoals:[], deleted:{dailyGoals:['g1']}};
  const edited = {...base(), dailyGoals:[{id:'g1', updatedAt:9e12}]};
  assert.deepEqual(M.merge(edited, old).data.dailyGoals, []);
  assert.deepEqual(M.merge(old, edited).data.dailyGoals, []);
  const a = {...base(), deleted:{dailyGoals:['g2']}, deletedAt:{dailyGoals:{g2:{at:100, seen:40}}}};
  const b = {...base(), deleted:{dailyGoals:['g2']}, deletedAt:{dailyGoals:{g2:{at:300, seen:20}}}};
  assert.deepEqual(M.merge(a, b).data.deletedAt, {dailyGoals:{g2:{at:300, seen:40}}});
});
test('Lessons, songs and other permanently deleted records stay deleted even if edited elsewhere later', () => {
  for (const k of ['lessons', 'songs', 'practices', 'scoreAnnotations']) {
    const gone = {...base(), [k]:[], deleted:{[k]:['x1']}, deletedAt:{[k]:{x1:{at:1000, seen:1}}}};
    const edited = {...base(), [k]:[{id:'x1', note:'edited elsewhere', updatedAt:5000}]};
    assert.deepEqual(M.merge(edited, gone).data[k], [], k);
    assert.deepEqual(M.merge(gone, edited).data.deleted[k], ['x1'], k);
  }
  const plan = M.merge({...base(), practicePlans:[{id:'p1', updatedAt:5000}]}, {...base(), practicePlans:[], deleted:{practicePlans:['p1']}, deletedAt:{practicePlans:{p1:{at:1000, seen:1}}}}).data;
  assert.deepEqual(plan.practicePlans.map(p => p.id), ['p1']);
});
test('core.js records when each tombstone was made and which version it removed', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../app/core.js'), 'utf8');
  // The save's own code: the tracked lists, then everything from TRACKED up to VZ.change (snapshot, stampedText).
  const body = src.slice(src.indexOf('const ARRAYS'), src.indexOf('\n', src.indexOf('const ARRAYS'))) + '\n' + src.slice(src.indexOf('const TRACKED'), src.indexOf('VZ.change ='));
  const stamp = new Function(body + '\nreturn (before, after) => stampedText(snapshot(before), after);')();
  const before = {dailyGoals:[{id:'g1', updatedAt:42}, {id:'g2'}, {id:'g3'}]}, after = {dailyGoals:[{id:'g3'}], deleted:{dailyGoals:['old']}, deletedAt:{dailyGoals:{old:{at:5, seen:2}}}};
  const t0 = Date.now(); stamp(before, after);
  assert.deepEqual(after.deleted.dailyGoals, ['old', 'g1', 'g2']);
  assert.deepEqual(after.deletedAt.dailyGoals.old, {at:5, seen:2});
  assert.equal(after.deletedAt.dailyGoals.g1.seen, 42);assert.equal(after.deletedAt.dailyGoals.g2.seen, 0);
  assert.ok(after.deletedAt.dailyGoals.g1.at >= t0 && after.deletedAt.dailyGoals.g1.at <= Date.now());
  // The text a save stores is the stamped state, character for character.
  const next = {dailyGoals:[{id:'g3', title:'바뀜'}, {id:'g4'}], settings:{a:1}};
  assert.equal(stamp({dailyGoals:[{id:'g3'}], settings:{a:1}}, next), JSON.stringify(next));
  assert.ok(next.dailyGoals[0].updatedAt >= t0 && next.dailyGoals[1].updatedAt >= t0);
});

// Sync asks unchanged(device, merged) before storing a merged copy and redrawing (cloud-sync.js). A merge that only
// brought nothing new must read as unchanged, whatever text merge() gave it; every real difference must not.
test('unchanged: a merge that brings nothing new is not a change, whatever its text', () => {
  const device = {...base(), songs:[{id:'s1', title:'On My Own', updatedAt:5}], performances:[{id:'p1', title:'갈라'}], settings:{dailyMinutes:30}};
  // The server copy is this device's own earlier save, with its keys in another order.
  const cloud = {settings:{dailyMinutes:30}, performances:[{title:'갈라', id:'p1'}], practices:[], assignments:[], lessons:[], songs:[{updatedAt:5, title:'On My Own', id:'s1'}], categories:[]};
  const merged = M.merge(device, cloud).data;
  assert.equal(M.same(device, merged), false);                  // deleted:{} and songLinks:[] were added, keys moved
  assert.equal(M.unchanged(device, merged), true);
  assert.equal(M.unchanged(merged, M.merge(merged, cloud).data), true);
  // Tombstones: the same ids, kinds in merge()'s own order, numbers as text.
  const withDeleted = {...device, deleted:{practices:['x'], songs:[7], media:['m1']}, deletedAt:{practices:{x:{at:9, seen:3}}}};
  const again = M.merge(withDeleted, {...cloud, deleted:{songs:['7']}}).data;
  assert.deepEqual(Object.keys(again.deleted), ['songs', 'practices', 'media']);
  assert.equal(M.unchanged(withDeleted, again), true);
  assert.equal(M.unchanged({...device, deleted:{}, deletedAt:{}}, device), true);
  assert.equal(M.unchanged({...device, deleted:{songs:[]}}, device), true);
});
test('unchanged: every real difference is a change', () => {
  const device = {...base(), songs:[{id:'s1', title:'On My Own', updatedAt:5}, {id:'s2', title:'Stars', updatedAt:5}], practices:[{id:'p1', minutes:20, mediaIds:['m1']}], performances:[{id:'f1', songLinks:[{songId:'s1'}]}], settings:{dailyMinutes:30}};
  const differs = (name, cloud) => assert.equal(M.unchanged(device, M.merge(device, cloud).data), false, name);
  const copy = () => structuredClone(device);
  let cloud = copy(); cloud.songs.push({id:'s3', title:'다른 기기의 곡'}); differs('a record from another device', cloud);
  cloud = copy(); cloud.songs[0] = {...cloud.songs[0], title:'바뀐 제목', updatedAt:9}; differs('a newer edit', cloud);
  cloud = copy(); cloud.deleted = {songs:['s2']}; differs('a deletion', cloud);
  cloud = copy(); cloud.deleted = {media:['m1']}; differs('a deleted recording unlinked from a practice', cloud);
  cloud = copy(); cloud.goalSettings = {weekly:3}; differs('a key only the other device has', cloud);
  cloud = copy(); cloud.deleted = {dailyGoals:['g1']}; differs('a tombstone alone', cloud);
  // Not merge results, but what the comparison itself must tell apart.
  assert.equal(M.unchanged(device, {...device, songs:[device.songs[1], device.songs[0]]}), false);            // list order
  assert.equal(M.unchanged(device, {...device, settings:{dailyMinutes:45}}), false);
  assert.equal(M.unchanged(device, {...device, practices:[{id:'p1', minutes:20, mediaIds:[]}]}), false);
  assert.equal(M.unchanged({...device, practices:[{id:'p1', minutes:20}]}, {...device, practices:[{id:'p1', minutes:20, mediaIds:[]}]}), false);   // only merge()'s own empties are ignored
  assert.equal(M.unchanged({...device, deletedAt:{dailyGoals:{g1:{at:1, seen:1}}}}, device), false);
  assert.equal(M.unchanged(null, device), false);
  // A record the merge drops (a row saved twice) is a change to store, not a matter of text.
  const twice = {...device, songs:[...device.songs, device.songs[0]]};
  assert.equal(M.unchanged(twice, M.merge(twice, device).data), false);
});

/* T1-08 등록 릴리스: the five planner collections are known to merge() before anything writes them. Each behaves like
 * the other permanently deleted lists: id union, the newer updatedAt wins, a tombstone wins even over a later edit
 * (deletedAt.seen does not bring it back), and the tombstone survives every merge. */
const PLANNER = ['journals', 'conditions', 'discoveries', 'skillRatings', 'issues'];
test('T1-08: the five planner collections are registered, and nothing else changed in the list', () => {
  assert.deepEqual(M.COLLECTIONS.slice(-5), PLANNER);
  assert.deepEqual(M.COLLECTIONS.slice(0, 15), ['categories', 'songs', 'lessons', 'assignments', 'practices', 'comparisonReports', 'performances', 'dailyGoals', 'practicePlans', 'videoFeedback', 'scoreAnnotations', 'monthlyGrowthReports', 'monthlyAiReports', 'overallAiReports', 'vocalPlanReports']);
  const core = require('node:fs').readFileSync(require('node:path').join(__dirname, '../app/core.js'), 'utf8');
  for (const k of PLANNER) assert.match(core.slice(core.indexOf('const ARRAYS'), core.indexOf('const DEFAULTS')), new RegExp("'" + k + "'"), 'core.js ARRAYS ' + k);
});
for (const k of PLANNER) test('T1-08 ' + k + ': union by id, newer updatedAt wins, tombstone wins over a later edit and survives', () => {
  const phone = {...base(), [k]:[{id:'a', text:'phone', updatedAt:200}, {id:'b', text:'only phone', updatedAt:1}]};
  const tablet = {...base(), [k]:[{id:'a', text:'tablet', updatedAt:100}, {id:'c', text:'only tablet', updatedAt:1}]};
  let out = M.merge(tablet, phone);
  assert.deepEqual(out.data[k].map(x => [x.id, x.text]), [['a', 'phone'], ['c', 'only tablet'], ['b', 'only phone']]);
  assert.equal(out.added[k], 1);
  // Deleted on the phone (with deletedAt), edited later on the tablet: deletion wins (not EDIT_BEATS_DELETE).
  const gone = {...base(), [k]:[], deleted:{[k]:['a']}, deletedAt:{[k]:{a:{at:1000, seen:200}}}};
  const edited = {...base(), [k]:[{id:'a', text:'edited later', updatedAt:5000}]};
  for (const [x, y] of [[edited, gone], [gone, edited]]) {
    out = M.merge(x, y).data;
    assert.deepEqual(out[k], [], k);
    assert.deepEqual(out.deleted[k], ['a'], k);
    assert.deepEqual(out.deletedAt[k], {a:{at:1000, seen:200}}, k);
  }
  // A third device that never had the collection keeps the tombstone through another round.
  const third = M.merge(base(), out).data;
  assert.deepEqual(third.deleted[k], ['a']); assert.deepEqual(third[k], []);
  assert.deepEqual(M.merge(third, edited).data[k], []);
});
test('T1-08: registering changes nothing for the old 15 collections and keeps unknown top-level keys', () => {
  const device = {...base(), songs:[{id:'s1', updatedAt:3}], dailyGoals:[{id:'g', updatedAt:9}], settings:{x:1}, appFloor:{planner:1, at:5}};
  const cloud = {...base(), songs:[{id:'s2'}], deleted:{songs:['s3']}, futureThing:{keep:true}};
  const out = M.merge(device, cloud).data;
  assert.deepEqual(out.songs.map(s => s.id), ['s1', 's2']);
  assert.deepEqual(out.deleted, {songs:['s3']});
  assert.deepEqual(out.futureThing, {keep:true}); assert.deepEqual(out.appFloor, {planner:1, at:5});
  // A side without the planner keys gets none added (no empty lists written by merge alone).
  for (const k of PLANNER) assert.equal(k in out, false, k);
});
/* T1-08 → T2-03 / Phase 3 (2026-12-05): the planner collections are written only through their one model each —
 * journals: app/journal-model.js, conditions: app/condition-model.js (screens app/journal.js call them inside VZ.change),
 * issues and the trial / take (전·후 녹음) rows of discoveries: app/issue-model.js (screens app/issues.js and
 * app/issue-takes.js go through VzipIssueModel).
 * skillRatings and the other discoveries are still written by nothing. */
// T2-11 (2026-12-06): app/history-purge-model.js and app/history-purge.js READ the tombstones (deleted[kind]) of four of
// them to ask the server to drop those rows from its history; they never write the lists.
test('T2-03 · T2-11: only the registration files, the one model per planner feature and the history clean-up queue (reads tombstones) mention the planner collections', () => {
  const fs = require('node:fs'), path = require('node:path'), root = path.join(__dirname, '..');
  const files = [...fs.readdirSync(path.join(root, 'app')).map(f => 'app/' + f), ...fs.readdirSync(root), ...fs.readdirSync(path.join(root, 'design-system')).map(f => 'design-system/' + f)].filter(f => /\.m?js$/.test(f));
  // app/storage-budget-model.js (1C, T1-07) only measures their size for #/storage (pure, reads; 0 until written).
  const registration = new Set(['app/core.js', 'data-merge.js', 'app/account-scope.js', 'app/storage.js', 'app/link-audit-model.js', 'app/storage-budget-model.js',
    'app/history-purge-model.js', 'app/history-purge.js']);
  const models = {journals:new Set(['app/journal-model.js']), conditions:new Set(['app/condition-model.js']),
    issues:new Set(['app/issue-model.js']), discoveries:new Set(['app/issue-model.js'])};
  for (const f of files) {
    if (registration.has(f)) continue;
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    for (const k of PLANNER) {
      if (models[k]?.has(f)) continue;
      assert.doesNotMatch(src, new RegExp('\\.' + k + '\\b|[\'"]' + k + '[\'"]'), f + ' mentions ' + k);
    }
  }
});

/* T1-20: deleting a recording also removes its dangling references in the four places asis/02 §7.3 found, keeping
 * every text and date. Fake ids only. */
test('T1-20: a deleted recording leaves no reference in AI tips, point runs, note-compare takes or 곡 분석 reports', () => {
  const data = {...base(),
    songs:[{id:'s1', title:'On My Own', noteCompare:{scoreId:'sc1', takes:{rec1:{v:2, ok:'abc'}, rec2:{v:2, ok:'xyz'}}}}, {id:'s2', title:'Stars'}],
    practicePlans:[{id:'ai1', period:'ai-exercise', date:'2026-11-20', songId:'s1', mediaId:'rec1', segmentStart:12, tip:'숨을 먼저', created:5},
      {id:'ai2', period:'ai-exercise', date:'2026-11-21', songId:'s1', mediaId:'rec2', tip:'남는 것'}, {id:'day:2026-11-20', period:'day', mediaId:'rec1'}],
    scoreAnnotations:[{id:'point-run:1', kind:'score-point-run', songId:'s1', date:'2026-11-20', at:9, results:{'point:a':'kept'}, mode:'list', recordingId:'rec1'},
      {id:'point-run:2', kind:'score-point-run', songId:'s1', date:'2026-11-21', results:{}, recordingId:'rec2'}, {id:'point:a', kind:'score-point', recordingId:'rec1'}],
    comparisonReports:[{id:'lab1', kind:'vocal-lab', songId:'s1', song:'On My Own', created:7, metric:'wob', mediaIds:['rec1', 'rec2'], activeId:'rec1',
      snapshots:[{id:'rec1', date:'2026-11-20', name:'1번 테이크', rating:4, analysis:{pitch:1}}, {id:'rec2', date:'2026-11-21', name:'2번', rating:null, analysis:{pitch:2}}]},
      {id:'memo1', firstId:'rec1', secondId:'rec2', firstName:'1번 테이크', firstDate:1, measures:{first:{a:1}}, notes:'메모'}]};
  const before = structuredClone(data);
  const out = M.deleteMedia(data, 'rec1');
  assert.deepEqual(out.deleted.media, ['rec1']);
  // AI tip: link gone, tip/date/song kept. A non-AI plan with a mediaId field is not touched.
  assert.deepEqual(out.practicePlans[0], {...before.practicePlans[0], mediaId:''});
  assert.deepEqual(out.practicePlans[1], before.practicePlans[1]);
  assert.deepEqual(out.practicePlans[2], before.practicePlans[2]);
  // Point run: recordingId gone, results and date kept; a point (not a run) untouched.
  const {recordingId, ...run} = before.scoreAnnotations[0];
  assert.deepEqual(out.scoreAnnotations[0], run);
  assert.deepEqual(out.scoreAnnotations[1], before.scoreAnnotations[1]);
  assert.deepEqual(out.scoreAnnotations[2], before.scoreAnnotations[2]);
  // Note compare: the deleted take's saved result goes, the other stays, the song's other fields too.
  assert.deepEqual(out.songs[0], {...before.songs[0], noteCompare:{scoreId:'sc1', takes:{rec2:{v:2, ok:'xyz'}}}});
  assert.deepEqual(out.songs[1], before.songs[1]);
  // 곡 분석 report: list and active take unlinked, the take's analysis copy gone, its name and date kept.
  assert.deepEqual(out.comparisonReports[0], {...before.comparisonReports[0], mediaIds:['rec2'], activeId:'',
    snapshots:[{id:'', date:'2026-11-20', name:'1번 테이크', unlinked:true}, before.comparisonReports[0].snapshots[1]]});
  // Comparison memo: unchanged rule (ids cleared, names, dates, measures and notes kept).
  assert.deepEqual(out.comparisonReports[1], {...before.comparisonReports[1], firstId:''});
  // Running it again (every merge does) changes nothing more.
  assert.deepEqual(M.deleteMedia(structuredClone(out), 'rec1'), out);
});
test('T1-20: merge applies the same cleanup when the deletion came from the other device, and leaves untouched data alone', () => {
  const device = {...base(), practicePlans:[{id:'ai1', period:'ai-exercise', mediaId:'rec1', tip:'t', updatedAt:3}],
    scoreAnnotations:[{id:'point-run:1', kind:'score-point-run', recordingId:'rec1', results:{}, updatedAt:3}],
    songs:[{id:'s1', noteCompare:{takes:{rec1:{}, rec9:{}}}, updatedAt:3}],
    comparisonReports:[{id:'lab1', kind:'vocal-lab', mediaIds:['rec1'], snapshots:[{id:'rec1', date:'d', name:'n', analysis:{}}], updatedAt:3}]};
  const cloud = {...base(), deleted:{media:['rec1']}};
  const out = M.merge(device, cloud).data;
  assert.equal(out.practicePlans[0].mediaId, '');
  assert.equal('recordingId' in out.scoreAnnotations[0], false);
  assert.deepEqual(Object.keys(out.songs[0].noteCompare.takes), ['rec9']);
  assert.deepEqual(out.comparisonReports[0].mediaIds, []);
  assert.deepEqual(out.comparisonReports[0].snapshots, [{id:'', date:'d', name:'n', unlinked:true}]);
  // No media tombstone: the same records come back as they were.
  const plain = M.merge(device, base()).data;
  for (const k of ['practicePlans', 'scoreAnnotations', 'songs', 'comparisonReports']) assert.deepEqual(plain[k], device[k], k);
});

/* Duplicate ids (found by 1A): one id can appear twice in a list (older data). A save stamps a copy if and only if
 * that copy changed — the nth copy is compared with the nth copy before. An untouched stale copy is never stamped (it
 * used to be stamped on every save and won the next merge); an edited copy is, whichever it is (screens edit the first
 * copy find() returns), so the edit survives the merge. Rows are never removed by a save. */
const coreStamp = () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../app/core.js'), 'utf8');
  const body = src.slice(src.indexOf('const ARRAYS'), src.indexOf('\n', src.indexOf('const ARRAYS'))) + '\n' + src.slice(src.indexOf('const TRACKED'), src.indexOf('VZ.change ='));
  return new Function(body + '\nreturn (before, after) => stampedText(snapshot(before), after);')();
};
const dupRows = () => [{id:'p1', minutes:10, memo:'old copy', updatedAt:100}, {id:'p1', minutes:30, memo:'newer copy', updatedAt:200}];
test('duplicate ids: a save that touches another record stamps neither copy, and both rows stay', () => {
  const stamp = coreStamp();
  const before = {practices:dupRows(), songs:[{id:'s1', title:'a', updatedAt:1}]};
  const after = {practices:dupRows(), songs:[{id:'s1', title:'b', updatedAt:1}]};
  const t0 = Date.now(), text = JSON.parse(stamp(before, after));
  assert.deepEqual(text.practices, dupRows());
  assert.ok(text.songs[0].updatedAt >= t0);
  assert.equal(text.deleted, undefined);
  assert.equal(M.merge(text, base()).data.practices.find(p => p.id === 'p1').memo, 'newer copy');
});
test('duplicate ids: an edit to the first (stale) copy, as find() returns it, is stamped and survives the merge', () => {
  const stamp = coreStamp();
  const before = {practices:dupRows()};
  const after = structuredClone(before); after.practices.find(p => p.id === 'p1').memo = 'edited on the first copy';
  const t0 = Date.now(), text = JSON.parse(stamp(before, after));
  assert.equal(text.practices[0].memo, 'edited on the first copy'); assert.ok(text.practices[0].updatedAt >= t0);
  assert.deepEqual(text.practices[1], dupRows()[1]);
  const server = {...base(), practices:[{id:'p1', minutes:30, memo:'newer copy', updatedAt:200}]};
  for (const [x, y] of [[text, server], [server, text]]) assert.equal(M.merge(x, y).data.practices.find(p => p.id === 'p1').memo, 'edited on the first copy');
});
test('duplicate ids: an edit to the newest copy is stamped; the other copy stays as it was', () => {
  const stamp = coreStamp();
  const before = {practices:dupRows()};
  const after = structuredClone(before); after.practices[1].memo = 'edited';
  const t0 = Date.now(), text = JSON.parse(stamp(before, after));
  assert.deepEqual(text.practices[0], dupRows()[0]);
  assert.equal(text.practices[1].memo, 'edited'); assert.ok(text.practices[1].updatedAt >= t0);
});
test('duplicate ids: equal times — an unchanged save stamps neither, an edit to either copy stamps only that copy', () => {
  const stamp = coreStamp();
  const tie = () => [{id:'p2', memo:'first', updatedAt:300}, {id:'p2', memo:'second', updatedAt:300}];
  assert.deepEqual(JSON.parse(stamp({practices:tie()}, {practices:tie()})).practices, tie());
  for (const n of [0, 1]) {
    const after = {practices:tie()}; after.practices[n].memo = 'edited ' + n;
    const out = JSON.parse(stamp({practices:tie()}, after)).practices;
    assert.ok(out[n].updatedAt > 300, 'edited copy ' + n); assert.deepEqual(out[1 - n], tie()[1 - n]);
    assert.equal(M.merge({...base(), practices:out}, base()).data.practices[0].memo, 'edited ' + n);
  }
  // A removed id with two copies remembers the newest version this device had.
  const gone = {practices:[]}; stamp({practices:dupRows()}, gone);
  assert.equal(gone.deletedAt.practices.p1.seen, 200);
});
