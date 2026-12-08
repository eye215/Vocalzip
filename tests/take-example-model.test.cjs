// 예시 takes (owner 2026-12-08 "예시칸 전후에서 더하는거!"; app/issue-model.js role 'example' with an optional note):
// the role round-trips, takeCounts / takeCountText count it apart, the 전·후-only readers (compare reference, lesson
// progress) never take it for 전 or 후, and the app before 예시 (main at c1bdb318, the base of this branch) neither
// crashes on, shows, counts, changes nor deletes such a row. Invented ids only: no real recording.
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), {execFileSync} = require('node:child_process');
const M = require('../app/issue-model.js'), DM = require('../data-merge.js'), P = require('../app/lesson-profile-model.js');

const rnd = () => { let r = 0; return () => (r += .173) % 1; };
function data() {
  const d = {songs:[{id:'s1', title:'가상 곡'}], lessons:[{id:'L1', date:'2026-11-28', status:'done'}], scoreAnnotations:[], issues:[], discoveries:[], assignments:[], deleted:{}};
  M.createIssue(d, {title:'고음에서 턱이 들림', songIds:['s1']}, {now:1, uid:'I1'});
  const r = rnd();
  M.attachTake(d, {issueId:'issue:I1', mediaId:'rec-before', role:'before', date:'2026-11-28', lessonId:'L1'}, {now:10, rand:r});
  M.attachTake(d, {issueId:'issue:I1', mediaId:'rec-after', role:'after', date:'2026-12-03'}, {now:20, rand:r});
  M.attachTake(d, {issueId:'issue:I1', mediaId:'rec-demo', role:'example', date:'2026-11-28', lessonId:'L1', note:'  선생님   시범 '}, {now:30, rand:r});
  return d;
}

test('예시: a third role next to 전 / 후, with a one-line note; it round-trips and changes only on a tap', () => {
  assert.deepEqual(M.ROLES.map(r => r.slice(0, 2)), [['before', '전'], ['after', '후'], ['example', '예시']]);
  assert.deepEqual(M.EXAMPLE_NOTES, ['선생님 시범', '잘 된 예', '피할 예']);
  const d = data(), ex = M.takeRows(d).find(t => t.mediaId === 'rec-demo');
  assert.deepEqual({...ex, id:''}, {id:'', kind:'take', issueId:'issue:I1', mediaId:'rec-demo', role:'example', date:'2026-11-28', created:30, updatedAt:30, lessonId:'L1', note:'선생님 시범'});
  // Order: 전, 후, then 예시.
  assert.deepEqual(M.takesOf(d, 'issue:I1').map(t => t.role), ['before', 'after', 'example']);
  // Through JSON and the account merge (whole-record, by updatedAt) the row comes back the same.
  const copy = JSON.parse(JSON.stringify(d));
  assert.deepEqual(M.takesOf(copy, 'issue:I1'), M.takesOf(d, 'issue:I1'));
  const merged = DM.merge({discoveries:[], issues:[], deleted:{}}, copy).data;
  assert.deepEqual(merged.discoveries.find(t => t.id === ex.id), ex);
  // Note: a quick word or free text (≤ 80, spaces tidied); '' takes it away; nothing else on the row moves.
  M.setTakeNote(d, ex.id, '피할 예', {now:40});
  assert.deepEqual([ex.note, ex.role, ex.updatedAt], ['피할 예', 'example', 40]);
  M.setTakeNote(d, ex.id, 'x'.repeat(200), {now:41}); assert.equal(ex.note.length, M.TAKE_NOTE_MAX);
  M.setTakeNote(d, ex.id, '', {now:42}); assert.equal('note' in ex, false);
  // Attaching the same pair again with a note sets role and note on that one row (no second row).
  const again = M.attachTake(d, {issueId:'issue:I1', mediaId:'rec-demo', role:'example', date:'2026-12-08', note:'잘 된 예'}, {now:50});
  assert.equal(again.id, ex.id); assert.equal(ex.note, '잘 된 예'); assert.equal(ex.date, '2026-11-28');
  // Another role keeps the note (hidden, not deleted) unless one is given.
  M.setTakeRole(d, ex.id, 'after', {now:60}); assert.equal(ex.note, '잘 된 예');
  M.setTakeRole(d, ex.id, 'example', {now:61});
  // A role nobody knows is refused in plain words.
  assert.throws(() => M.attachTake(d, {issueId:'issue:I1', mediaId:'rec-x', role:'demo', date:'2026-11-28'}), /전인지 후인지 예시인지/);
  assert.throws(() => M.setTakeRole(d, ex.id, ''), /전인지 후인지 예시인지/);
  // A note on a 전 / 후 take is kept too (the attach sheet writes one only for 예시).
  const t = M.attachTake(d, {issueId:'issue:I1', mediaId:'rec-y', role:'before', date:'2026-11-28'}, {now:70, rand:rnd()});
  assert.equal('note' in t, false);
});

test('takeCounts and "전 n · 후 n · 예시 n": 예시 is counted on its own, zero parts left out', () => {
  const d = data();
  assert.deepEqual(M.takeCounts(d, 'issue:I1'), {before:1, after:1, example:1});
  assert.equal(M.takeCountText(M.takeCounts(d, 'issue:I1')), '전 1 · 후 1 · 예시 1');
  assert.equal(M.takeCountText({before:0, after:2, example:0}), '후 2');
  assert.equal(M.takeCountText({before:1, after:0, example:3}), '전 1 · 예시 3');
  assert.equal(M.takeCountText({before:0, after:0, example:0}), '');
  M.createIssue(d, {title:'예시만'}, {now:2, uid:'I2'});
  M.attachTake(d, {issueId:'issue:I2', mediaId:'rec-demo2', role:'example', date:'2026-11-28'}, {now:80, rand:rnd()});
  assert.deepEqual(M.takeCounts(d, 'issue:I2'), {before:0, after:0, example:1});
});

test('전·후-only readers never take 예시 for 전 or 후: lesson progress counts only the person\'s own takes', () => {
  const d = data();
  // lesson progress (app/lesson-profile-model.js): a 예시 alone is not "tried".
  const only = {songs:[], lessons:[{id:'L1', date:'2026-11-28', status:'done'}], scoreAnnotations:[], issues:[], discoveries:[], assignments:[], practices:[], deleted:{}};
  M.createIssue(only, {title:'시범만 들음'}, {now:1, uid:'E'});
  M.attachTake(only, {issueId:'issue:E', mediaId:'rec-demo', role:'example', date:'2026-12-02'}, {now:5, rand:rnd()});
  const last = {id:'L1', date:'2026-11-28'};
  let p = P.progress(only, {IM:M, last, today:'2026-12-05'});
  assert.deepEqual([p.directions, p.takes], [{tried:0, total:1}, 0]);
  M.attachTake(only, {issueId:'issue:E', mediaId:'rec-mine', role:'after', date:'2026-12-03'}, {now:6, rand:rnd()});
  p = P.progress(only, {IM:M, last, today:'2026-12-05'});
  assert.deepEqual([p.directions, p.takes], [{tried:1, total:1}, 1]);
  // The compare screen's 전 / 후 lists and the reference value read role 'before' / 'after' only.
  const list = M.takesOf(d, 'issue:I1');
  assert.deepEqual(list.filter(t => t.role === 'before').map(t => t.mediaId), ['rec-before']);
  assert.deepEqual(list.filter(t => t.role === 'after').map(t => t.mediaId), ['rec-after']);
  // Deleting the 디렉션 drops its 예시 label too (the plan says so); the recording is never touched.
  assert.equal(M.deletePlan(d, 'issue:I1').takes.length, 3);
});

/** The issue model as it is on main before 예시 (c1bdb318), loaded from git; else this one with the old two roles. */
function oldModel() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vz-old-im-'));
  let src = '';
  try { src = execFileSync('git', ['show', 'c1bdb318:app/issue-model.js'], {cwd:path.join(__dirname, '..'), encoding:'utf8', stdio:['ignore', 'pipe', 'ignore']}); } catch { src = ''; }
  const fromGit = /ROLES = Object\.freeze/.test(src) && !/'example'/.test(src);
  if (!fromGit) src = fs.readFileSync(path.join(__dirname, '..', 'app', 'issue-model.js'), 'utf8').replace(/const ROLES = Object\.freeze\(\[.*?\]\);/, "const ROLES = Object.freeze([['before', '전', PW.NOUN + ' 받기 전'], ['after', '후', '고친 뒤']]);");
  fs.writeFileSync(path.join(dir, 'issue-model.js'), src);
  fs.copyFileSync(path.join(__dirname, '..', 'app', 'point-word.js'), path.join(dir, 'point-word.js'));
  const mod = require(path.join(dir, 'issue-model.js'));
  return {mod, fromGit};
}

test('compatibility: the app before 예시 does not crash on an example take, does not show, count, change or delete it', () => {
  const {mod:OLD} = oldModel();
  assert.deepEqual(OLD.ROLES.map(r => r[0]), ['before', 'after']);
  const d = data(), ex = structuredClone(M.takeRows(d).find(t => t.role === 'example'));
  // Reading: the row is left out everywhere; 전 / 후 stay exactly what they were.
  assert.deepEqual(OLD.takeCounts(d, 'issue:I1'), {before:1, after:1});
  assert.deepEqual(OLD.takesOf(d, 'issue:I1').map(t => t.mediaId), ['rec-before', 'rec-after']);
  assert.deepEqual(OLD.takesOfMedia(d, 'rec-demo'), []);
  assert.equal(OLD.take(d, ex.id), null);
  // Changing it from the old app is not possible (refused in words, not a crash) and leaves it as it is.
  assert.throws(() => OLD.setTakeRole(d, ex.id, 'before'), /찾을 수 없어요/);
  assert.throws(() => OLD.detachTake(d, ex.id), /찾을 수 없어요/);
  // Deleting the 디렉션 in the old app drops only the takes it knows; the 예시 row stays (the new app hides a take whose
  // 디렉션 is gone), so nothing is lost by an old device.
  assert.equal(OLD.deletePlan(d, 'issue:I1').takes.length, 2);
  OLD.removeIssue(d, 'issue:I1');
  assert.deepEqual(d.discoveries.find(t => t.id === ex.id), ex);
  assert.equal((d.deleted.discoveries || []).includes(ex.id), false);
  assert.deepEqual(M.takesOfMedia(d, 'rec-demo'), []);
  // An old device attaching the same recording as 전 adds its own row (it cannot see the 예시 one); both rows are kept.
  const d2 = data();
  OLD.attachTake(d2, {issueId:'issue:I1', mediaId:'rec-demo', role:'before', date:'2026-11-28'}, {now:90, rand:rnd()});
  assert.equal(d2.discoveries.filter(t => t.kind === 'take' && t.mediaId === 'rec-demo').length, 2);
  assert.equal(M.takesOf(d2, 'issue:I1').filter(t => t.mediaId === 'rec-demo').length, 1); // shown once in the new app
});
