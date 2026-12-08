// 구간이 있는 전·후·예시 (owner 2026-12-08 "아니 구간별로 붙여야지 녹음도"; app/issue-model.js): a take may carry start / end
// seconds of its recording (+ measures, segBy). Checked on write (numbers, inside the recording, start < end); old rows
// stay as they are; the account merge keeps the fields; the app before 구간 (main at 66fe9f70, the base of this branch)
// keeps such a row, shows it as a normal take (the whole recording) and, when it changes the row, keeps the section.
// Invented ids only: no real recording.
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), {execFileSync} = require('node:child_process');
const M = require('../app/issue-model.js'), DM = require('../data-merge.js');

const rnd = () => { let r = 0; return () => (r += .173) % 1; };
function data() {
  const d = {songs:[{id:'s1', title:'가상 곡'}], lessons:[{id:'L1', date:'2026-11-28', status:'done'}], scoreAnnotations:[], issues:[], discoveries:[], assignments:[], deleted:{}};
  M.createIssue(d, {title:'후렴 끝 숨', songIds:['s1']}, {now:1, uid:'I1'});
  M.createIssue(d, {title:'고음에서 턱이 들림', songIds:['s1']}, {now:2, uid:'I2'});
  // A row as the app before 2026-12-08 wrote it (전).
  d.discoveries.push({id:'take:issue:I1:50abcd', kind:'take', issueId:'issue:I1', mediaId:'rec-old', role:'before', date:'2026-11-20', created:5, updatedAt:5});
  return d;
}

test('구간: in range kept (rounded to 0.01), shown as "1:12–1:24 · 20–21마디"; a take without one plays whole', () => {
  const d = data(), r = rnd();
  const t = M.attachTake(d, {issueId:'issue:I1', mediaId:'rec-lesson', role:'before', date:'2026-11-28', lessonId:'L1', segment:{start:72.004, end:84.336, measures:'20–21', segBy:'auto'}, duration:1800}, {now:10, rand:r});
  assert.deepEqual([t.start, t.end, t.measures, t.segBy], [72, 84.34, '20–21', 'auto']);
  assert.deepEqual(M.section(t), {start:72, end:84.34, measures:'20–21', segBy:'auto'});
  assert.equal(M.sectionText(t), '1:12–1:24 · 20–21마디');
  // The old row is unchanged and has no section.
  const old = M.takeRows(d).find(x => x.mediaId === 'rec-old');
  assert.deepEqual(Object.keys(old).sort(), ['created', 'date', 'id', 'issueId', 'kind', 'mediaId', 'role', 'updatedAt']);
  assert.equal(M.section(old), null); assert.equal(M.sectionText(old), '');
  // The same recording on ANOTHER 디렉션, another section: its own row.
  const t2 = M.attachTake(d, {issueId:'issue:I2', mediaId:'rec-lesson', role:'before', date:'2026-11-28', segment:{start:300, end:311.5, measures:'31', segBy:'hand'}}, {now:11, rand:r});
  assert.notEqual(t2.id, t.id);
  assert.deepEqual(M.takesOfMedia(d, 'rec-lesson').map(x => [x.issueId, x.start, x.end]), [['issue:I1', 72, 84.34], ['issue:I2', 300, 311.5]]);
  // The same recording on the SAME 디렉션, nearly the same place again: one row, the newer section replaces the older.
  const again = M.attachTake(d, {issueId:'issue:I1', mediaId:'rec-lesson', date:'2026-11-28', segment:{start:74, end:84, segBy:'hand'}}, {now:12, rand:r});
  assert.equal(again.id, t.id);
  assert.deepEqual(M.section(again), {start:74, end:84, segBy:'hand'}); assert.equal('measures' in again, false);
  assert.equal(again.updatedAt, 12);
  // Another place of it on the same 디렉션: its own row (one lesson recording, several tries).
  const other = M.attachTake(d, {issueId:'issue:I1', mediaId:'rec-lesson', date:'2026-11-28', segment:{start:90, end:99, segBy:'hand'}}, {now:12.5, rand:r});
  assert.notEqual(other.id, t.id);
  // Attaching again without a segment (an old screen) updates its first row and leaves the section; null makes it whole.
  M.attachTake(d, {issueId:'issue:I1', mediaId:'rec-lesson', date:'2026-11-28'}, {now:13, rand:r});
  assert.deepEqual([again.role, again.start, again.end], ['take', 74, 84]);
  M.setTakeSegment(d, again.id, null, {now:14});
  assert.equal(M.section(again), null); assert.equal('start' in again || 'end' in again || 'segBy' in again, false);
  assert.equal(again.updatedAt, 14);
  // Setting the same section twice does not touch updatedAt the second time.
  M.setTakeSegment(d, again.id, {start:1, end:2}, {now:15}); M.setTakeSegment(d, again.id, {start:1, end:2}, {now:16});
  assert.equal(again.updatedAt, 15);
});
test('구간: out of range, NaN, strings, start ≥ end, too short or an unknown segBy are refused; nothing is written', () => {
  const bad = [{start:-1, end:5}, {start:5, end:5}, {start:8, end:5}, {start:NaN, end:5}, {start:1, end:Infinity}, {start:'1', end:'5'}, {start:1}, {start:1, end:1.05},
    {start:10, end:2000}, {start:1, end:5, segBy:'ai'}, 'x', 5];
  for (const segment of bad) {
    const d = data(), before = JSON.stringify(d);
    assert.throws(() => M.attachTake(d, {issueId:'issue:I1', mediaId:'rec-x', role:'before', date:'2026-11-28', segment, duration:1800}, {now:9, rand:rnd()}), /구간/, JSON.stringify(segment));
    assert.equal(JSON.stringify(d), before, JSON.stringify(segment));
  }
  // null = whole recording: allowed.
  const d = data(); M.attachTake(d, {issueId:'issue:I1', mediaId:'rec-x', role:'before', date:'2026-11-28', segment:null}, {now:9, rand:rnd()});
  assert.equal(M.takeRows(d).length, 2);
  // An end a hair past the length (rounding) is clipped to it, not refused.
  const t = M.attachTake(d, {issueId:'issue:I2', mediaId:'rec-y', role:'before', date:'2026-11-28', segment:{start:10, end:30.004}, duration:30}, {now:9, rand:rnd()});
  assert.equal(t.end, 30);
  // A stored row whose section cannot be read (another device, an old bug) plays whole: section() → null.
  for (const row of [{start:'3', end:9}, {start:9, end:3}, {start:-2, end:3}, {start:1}]) assert.equal(M.section(row), null);
});
test('data merge keeps the section fields (whole-record, newer updatedAt wins)', () => {
  const d = data();
  const t = M.attachTake(d, {issueId:'issue:I1', mediaId:'rec-lesson', role:'before', date:'2026-11-28', segment:{start:12.5, end:20, measures:'3–4', segBy:'auto'}}, {now:10, rand:rnd()});
  const phone = JSON.parse(JSON.stringify(d)), tablet = JSON.parse(JSON.stringify(data()));
  const merged = DM.merge(tablet, phone).data;
  assert.deepEqual(merged.discoveries.find(x => x.id === t.id), t);
  // A later change on the tablet (the section set by hand) wins as a whole record.
  const later = JSON.parse(JSON.stringify(merged));
  M.setTakeSegment(later, t.id, {start:13, end:19, measures:'3–4', segBy:'hand'}, {now:50});
  const back = DM.merge(phone, later).data.discoveries.find(x => x.id === t.id);
  assert.deepEqual([back.start, back.end, back.segBy, back.updatedAt], [13, 19, 'hand', 50]);
});

/** The issue model as it is on main before 구간 (66fe9f70), loaded from git; else this one with the section code cut. */
function oldModel() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vz-old-im-seg-'));
  let src = '';
  try { src = execFileSync('git', ['show', '66fe9f70:app/issue-model.js'], {cwd:path.join(__dirname, '..'), encoding:'utf8', stdio:['ignore', 'pipe', 'ignore']}); } catch { src = ''; }
  const fromGit = /const takeRows = /.test(src) && !/setTakeSegment/.test(src);
  if (!fromGit) src = fs.readFileSync(path.join(__dirname, '..', 'app', 'issue-model.js'), 'utf8');
  fs.writeFileSync(path.join(dir, 'issue-model.js'), src);
  fs.copyFileSync(path.join(__dirname, '..', 'app', 'point-word.js'), path.join(dir, 'point-word.js'));
  return {mod:require(path.join(dir, 'issue-model.js')), src, fromGit};
}
test('compatibility: the app before 구간 keeps a sectioned take, shows and counts it, and keeps the section when it changes the row', () => {
  const {mod:OLD, src, fromGit} = oldModel();
  if (fromGit) {
    // The exact filter on main (app/issue-model.js line 99): only kind, id, issueId, mediaId and role are looked at.
    assert.ok(src.split('\n')[98].startsWith("const takeRows = data => live(data, TRIALS).filter(r => r.kind === TAKE && String(r.id).startsWith('take:') && validId(r.issueId) && validId(r.mediaId) && ROLE_KEYS.includes(r.role));"), src.split('\n')[98]);
  }
  const d = data();
  // A sectioned row as the deployed app (816d526a) writes it: role 전, with start / end.
  const t = {id:'take:issue:I1:a0wxyz', kind:'take', issueId:'issue:I1', mediaId:'rec-lesson', role:'before', date:'2026-11-28', created:10, updatedAt:10, start:72, end:84, measures:'20–21', segBy:'auto'};
  d.discoveries.push(structuredClone(t));
  assert.deepEqual(OLD.takeRows(d).find(x => x.id === t.id), t);
  assert.deepEqual(OLD.takeCounts(d, 'issue:I1'), {before:2, after:0, example:0}); assert.deepEqual(M.takeCounts(d, 'issue:I1'), {takes:2, example:0});
  assert.deepEqual(OLD.takesOf(d, 'issue:I1').map(x => x.mediaId), ['rec-old', 'rec-lesson']);
  // Changing the role, the note or the verdict on the old app edits the row in place: the section stays.
  OLD.setTakeRole(d, t.id, 'after', {now:20});
  OLD.setVerdict(d, t.id, 'better', {now:21});
  OLD.attachTake(d, {issueId:'issue:I1', mediaId:'rec-lesson', role:'before', date:'2026-11-28'}, {now:22, rand:rnd()});
  const row = d.discoveries.find(x => x.id === t.id);
  assert.deepEqual([row.start, row.end, row.measures, row.segBy, row.role, row.verdict], [72, 84, '20–21', 'auto', 'before', 'better']);
  assert.equal(d.discoveries.filter(x => x.kind === 'take' && x.mediaId === 'rec-lesson').length, 1);
  // Detaching on the old app drops the row as before (VZ.change writes the tombstone); the recording is never part of it.
  OLD.detachTake(d, t.id);
  assert.equal(d.discoveries.some(x => x.id === t.id), false);
});

// No 전·후 (owner 2026-12-08 "전후개념 없애자"): new rows are role 'take'. The app deployed before (main 816d526a) knows
// only before / after / example.
function deployedModel() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vz-old-im-tl-'));
  let src = '';
  try { src = execFileSync('git', ['show', '816d526a:app/issue-model.js'], {cwd:path.join(__dirname, '..'), encoding:'utf8', stdio:['ignore', 'pipe', 'ignore']}); } catch { src = ''; }
  if (!/setTakeSegment/.test(src) || /WRITE_ROLES/.test(src)) return null; // git history not here (a shallow copy)
  fs.writeFileSync(path.join(dir, 'issue-model.js'), src);
  fs.copyFileSync(path.join(__dirname, '..', 'app', 'point-word.js'), path.join(dir, 'point-word.js'));
  return {OLD:require(path.join(dir, 'issue-model.js')), src};
}
test('compatibility: the deployed app (816d526a) keeps a take row in the store, never shows, counts, changes or deletes it', t => {
  const got = deployedModel(); if (!got) { t.skip('git history not here'); return; }
  const {OLD, src} = got;
  // Its filter: only roles it knows (line 114 of that file).
  assert.ok(/ROLE_KEYS\.includes\(r\.role\)\);/.test(src.split('\n').find(x => x.startsWith('const takeRows = ')) || ''));
  const d = data(), r = rnd();
  const a = M.attachTake(d, {issueId:'issue:I1', mediaId:'rec-lesson', date:'2026-11-28', segment:{start:72, end:84}}, {now:10, rand:r});
  const b = M.attachTake(d, {issueId:'issue:I1', mediaId:'rec-lesson', date:'2026-11-28', segment:{start:610, end:622}}, {now:11, rand:r});
  assert.deepEqual([a.role, b.role], ['take', 'take']);
  const keep = structuredClone(d.discoveries.filter(x => x.id === a.id || x.id === b.id));
  // Reading: not shown, not counted; the old 전 row reads as before.
  assert.deepEqual(OLD.takesOf(d, 'issue:I1').map(x => x.mediaId), ['rec-old']);
  assert.deepEqual(OLD.takeCounts(d, 'issue:I1'), {before:1, after:0, example:0});
  assert.equal(OLD.take(d, a.id), null);
  assert.throws(() => OLD.setTakeRole(d, a.id, 'after'), /찾을 수 없어요/);
  // Its own edits elsewhere, and a new attach of the same recording (its own row), leave them as they are.
  OLD.setVerdict(d, 'take:issue:I1:50abcd', 'better', {now:20});
  OLD.attachTake(d, {issueId:'issue:I1', mediaId:'rec-lesson', role:'after', date:'2026-11-28'}, {now:21, rand:rnd()});
  assert.deepEqual(d.discoveries.filter(x => x.id === a.id || x.id === b.id), keep);
  // Deleting the 디렉션 there drops only what it knows; these rows stay (hidden here while their 디렉션 is gone).
  OLD.removeIssue(d, 'issue:I1');
  assert.deepEqual(d.discoveries.filter(x => x.id === a.id || x.id === b.id), keep);
  assert.equal((d.deleted.discoveries || []).some(id => id === a.id || id === b.id), false);
  // The new app reads every row the old one wrote, 전 / 후 included, in one list.
  const d2 = data();
  OLD.attachTake(d2, {issueId:'issue:I1', mediaId:'rec-p', role:'after', date:'2026-12-01', segment:{start:1, end:9}}, {now:30, rand:rnd()});
  assert.deepEqual(M.takesOf(d2, 'issue:I1').map(x => [x.mediaId, x.role]), [['rec-old', 'before'], ['rec-p', 'after']]);
  // Account merge keeps the new rows.
  const merged = DM.merge({discoveries:[], issues:[], deleted:{}}, structuredClone(d)).data;
  assert.deepEqual(merged.discoveries.filter(x => x.id === a.id || x.id === b.id), keep);
});
