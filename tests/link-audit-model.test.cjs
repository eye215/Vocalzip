// T1-02 기록 연결 점검 (read only): counts broken references, never changes the input. Fake data only.
const test = require('node:test'), assert = require('node:assert/strict');
const A = require('../app/link-audit-model.js');
const freeze = v => { if (v && typeof v === 'object') { Object.freeze(v); Object.values(v).forEach(freeze); } return v; };
const fixture = () => ({
  categories:[], songs:[{id:'s1', title:'On My Own', noteCompare:{takes:{recGone:{}, recOk:{}}}}],
  lessons:[{id:'l1', songId:'s1', songIds:['s1', 'sGone']}, {id:'l2', songId:'sGone2'}, {id:'lDel', songId:'sX'}],
  assignments:[{id:'a1', songId:'s1'}],
  practices:[{id:'p1', songId:'s1', completed:['a1', 'aGone']}, {id:'p2', songId:'', completed:[]}],
  dailyGoals:[{id:'g1', date:'2026-11-29', source:'homework', sourceId:'aGone2'}, {id:'g2', date:'2026-11-29', source:'homework', sourceId:'a1'},
    {id:'monthly-plan:x:2026-12-02', date:'2026-12-02', sourceId:'monthly-plan:x', completed:false},
    {id:'monthly-plan:x:2026-12-01', date:'2026-12-01', sourceId:'monthly-plan:x', completed:true},
    {id:'monthly-plan:x:2026-11-29', date:'2026-11-29', sourceId:'monthly-plan:x', completed:false},
    {id:'monthly-plan:y:2026-12-02', date:'2026-12-02', sourceId:'monthly-plan:y', completed:false},
    {id:'monthly-plan:gone:2026-12-03', date:'2026-12-03', sourceId:'monthly-plan:gone', completed:false}],
  practicePlans:[{id:'monthly-plan:x', kind:'monthly-vocal', songId:'s1', archived:true}, {id:'monthly-plan:y', kind:'monthly-vocal', songId:'s1', archived:false},
    {id:'ai1', period:'ai-exercise', songId:'s1', mediaId:'recGone'}, {id:'ai2', period:'ai-exercise', songId:'s1', mediaId:'recOk'}],
  scoreAnnotations:[{id:'point-run:1', kind:'score-point-run', songId:'s1', recordingId:'recGone'}],
  comparisonReports:[{id:'lab', kind:'vocal-lab', songId:'s1', mediaIds:['recGone', 'recOk'], snapshots:[{id:'recGone'}, {id:'recOk'}]}],
  deleted:{media:['recGone'], lessons:['lDel']}
});
test('counts each kind of broken reference and writes nothing', () => {
  const db = freeze(fixture()), before = JSON.stringify(db);
  const r = A.audit(db, {today:'2026-11-30'});
  assert.equal(JSON.stringify(db), before);
  assert.equal(r.songs, 2);       // l1 → sGone, l2 → sGone2 (lDel is tombstoned, not counted)
  assert.equal(r.homework, 2);    // p1.completed aGone, g1 sourceId aGone2
  assert.equal(r.recordings, 5);  // ai1, the point run, the noteCompare take, the vocal-lab report's mediaIds and snapshot
  assert.equal(r.planGoals, 2);   // future open goal of the ended plan x, and of the removed plan
  assert.deepEqual(r.where, {'songs.lessons':2, 'homework.practices.completed':1, 'homework.dailyGoals.sourceId':1, 'recordings.practicePlans.mediaId':1,
    'recordings.scoreAnnotations.recordingId':1, 'recordings.songs.noteCompare.takes':1, 'recordings.comparisonReports.mediaIds':1, 'recordings.comparisonReports.snapshots':1, 'planGoals.dailyGoals':2});
  assert.equal(r.total, r.songs + r.homework + r.recordings + r.planGoals);
  assert.match(A.line(r), /끊긴 연결 \d+건/);
});
test('a healthy record counts nothing; empty or odd input does not throw', () => {
  assert.equal(A.audit({songs:[{id:'s1'}], practices:[{id:'p', songId:'s1', completed:[]}]}, {today:'2026-11-30'}).total, 0);
  assert.equal(A.audit(null).total, 0);
  assert.equal(A.audit({songs:'x', practices:[null, 3, {id:'p', completed:'a'}], deleted:[]}).total, 0);
  assert.equal(A.line(A.audit({})), '기록 연결 점검: 끊긴 연결이 없어요.');
});
test('after T1-20 cleanup (data-merge unlinkMedia) no deleted-recording reference is left', () => {
  const M = require('../data-merge.js');
  const db = fixture(); delete db.deleted.media;
  const cleaned = M.deleteMedia(db, 'recGone');
  assert.equal(A.audit(cleaned, {today:'2026-11-30'}).recordings, 0);
});
test('same-id duplicates are counted apart from broken links, and nothing is removed', () => {
  const db = freeze({songs:[{id:'s1'}], practices:[{id:'p1', songId:'s1', updatedAt:1}, {id:'p1', songId:'s1', updatedAt:2}, {id:'p2', songId:'s1'}, {id:'p1', songId:'s1'}],
    lessons:[{id:'l1'}, {id:'l1'}], journals:[]});
  const before = JSON.stringify(db), r = A.audit(db, {today:'2026-11-30'});
  assert.equal(JSON.stringify(db), before);
  assert.equal(r.duplicates, 3); assert.equal(r.total, 0);
  assert.deepEqual(r.where, {'duplicates.lessons':1, 'duplicates.practices':2});
  assert.equal(A.line(r), '기록 연결 점검: 끊긴 연결이 없어요. 같은 id 중복 3건 (보기만 해요).');
  assert.match(A.line({...r, total:1, songs:1}), /끊긴 연결 1건 \(곡 1건\)\. 눌러서 하나씩 보고 고칠 수 있어요\. 같은 id 중복 3건/);
});
