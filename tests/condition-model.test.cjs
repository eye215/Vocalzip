// 컨디션 model (Phase 2, T2-02 · 10 §3 condition-model): ids, limits, D5 (보이스 체크 read as a suggestion, never copied),
// 나쁜 날 rule, guidance levels and the words it may never use. Invented data only.
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const C = require('../app/condition-model.js');
const Merge = require('../data-merge.js');
const F = require('./helpers/planner-fixture.cjs');
const fresh = () => F.build().db;

test('ids: condition:<date>:<pre|post|day>, one row per phase', () => {
  const db = fresh();
  for (const phase of C.PHASES) C.save(db, '2026-11-25', phase, phase === 'post' ? {keyFit:'ok'} : {sleepHours:7}, {now:1});
  assert.deepEqual(db.conditions.map(c => c.id).sort(), ['condition:2026-11-25:day', 'condition:2026-11-25:post', 'condition:2026-11-25:pre']);
  C.save(db, '2026-11-25', 'pre', {sleepHours:6.5});
  assert.equal(db.conditions.length, 3);
  assert.equal(C.get(db, '2026-11-25', 'pre').sleepHours, 6.5);
  assert.throws(() => C.save(db, '2026-11-25', 'night', {}), /연습 전/);
});

test('quick input writes throat only (FR-C-01 · FR-C-09 ①), a second tap changes the value of the same row', () => {
  const db = fresh();
  const row = C.quick(db, '2026-11-25', 3, {now:5});
  assert.deepEqual(Object.keys(row).sort(), ['created', 'date', 'id', 'phase', 'throat']);
  C.quick(db, '2026-11-25', 4);
  assert.equal(db.conditions.length, 1); assert.equal(db.conditions[0].throat, 4);
  assert.throws(() => C.quick(db, '2026-11-25', 0)); assert.throws(() => C.quick(db, '2026-11-25', 2.5));
});

test('detailed input: ranges, empty fields have no key, false is kept, 300-character memo limit (never cut)', () => {
  const db = fresh();
  const row = C.save(db, '2026-11-25', 'day', {sleepHours:7.5, sleepQuality:'', water:8, stretch:false, rest:true, tension:{neck:2, jaw:'', tongue:0}, meal:'light', memo:'  목이 건조함 '});
  assert.equal('sleepQuality' in row, false);
  assert.equal(row.stretch, false); assert.equal(row.rest, true);
  assert.deepEqual(row.tension, {neck:2, tongue:0});
  assert.equal(row.memo, '목이 건조함');
  for (const bad of [{sleepHours:7.3}, {sleepHours:25}, {water:21}, {stress:0}, {meal:'big'}, {tension:{neck:4}}, {stretch:'yes'}, {humidity:101}, {warmup:121}])
    assert.throws(() => C.save(db, '2026-11-26', 'day', bad), undefined, JSON.stringify(bad));
  C.save(db, '2026-11-26', 'day', {memo:'가'.repeat(300)});
  assert.throws(() => C.save(db, '2026-11-26', 'day', {memo:'가'.repeat(301)}), /300자/);
  assert.equal(C.get(db, '2026-11-26', 'day').memo.length, 300);
  // A field cleared in the form loses its key; a field this app does not know stays.
  const kept = C.get(db, '2026-11-25', 'day'); kept.futureField = 7;
  C.save(db, '2026-11-25', 'day', {sleepHours:7.5});
  assert.equal('water' in C.get(db, '2026-11-25', 'day'), false);
  assert.equal(C.get(db, '2026-11-25', 'day').futureField, 7);
  // Nothing to keep and no row yet: nothing is written.
  assert.throws(() => C.save(db, '2026-11-27', 'pre', {}), e => e.code === 'empty');
});

test('after practice keeps only 키 맞음 · 목소리 피로 · 메모 (FR-C-03); 키 맞음 is for after practice only', () => {
  const db = fresh();
  const post = C.save(db, '2026-11-25', 'post', {keyFit:'high', voiceFatigue:3, memo:'후렴 높음', sleepHours:7});
  assert.deepEqual(Object.keys(post).sort(), ['created', 'date', 'id', 'keyFit', 'memo', 'phase', 'voiceFatigue']);
  const pre = C.save(db, '2026-11-25', 'pre', {keyFit:'high', throat:4});
  assert.equal('keyFit' in pre, false);
});

test('D5: 보이스 체크 alone shows as the day\'s 목 상태 with its source and time, and nothing is written', () => {
  const db = fresh();
  db.practices.find(p => p.id === 'p-vc-1126').voiceCheck.at = Date.parse('2026-11-26T08:12:00+09:00');
  const before = JSON.stringify(db);
  const t = C.throat(db, '2026-11-26');
  assert.equal(t.value, 3); assert.equal(t.source, 'voice-check');
  assert.equal(t.voiceCheck.label, '보통'); assert.equal(t.voiceCheck.practiceId, 'p-vc-1126'); assert.equal(t.voiceCheck.at, Date.parse('2026-11-26T08:12:00+09:00'));
  assert.equal(JSON.stringify(db), before);
  assert.equal((db.conditions || []).length, 0);
});

test('D5: a condition row wins, the 보이스 체크 value stays beside it; neither overwrites the other', () => {
  const db = fresh();
  const vc = JSON.stringify(db.practices.find(p => p.id === 'p-vc-1126'));
  C.quick(db, '2026-11-26', 5);
  const t = C.throat(db, '2026-11-26');
  assert.equal(t.value, 5); assert.equal(t.source, 'condition'); assert.equal(t.voiceCheck.rating, 3);
  assert.equal(JSON.stringify(db.practices.find(p => p.id === 'p-vc-1126')), vc, 'the 보이스 체크 row is unchanged');
  assert.equal('voiceCheck' in db.conditions[0], false); assert.equal('selfRating' in db.conditions[0], false);
});

test('나쁜 날: 목 상태 ≤ 2, or 목 건조 / 목소리 피로 ≥ 4', () => {
  const db = fresh();
  C.quick(db, '2026-12-01', 3); assert.equal(C.badDay(db, '2026-12-01'), false);
  C.quick(db, '2026-12-01', 2); assert.equal(C.badDay(db, '2026-12-01'), true);
  C.save(db, '2026-12-02', 'day', {throat:4, dryness:4}); assert.equal(C.badDay(db, '2026-12-02'), true);
  C.save(db, '2026-12-03', 'post', {voiceFatigue:4}); assert.equal(C.badDay(db, '2026-12-03'), true);
  C.save(db, '2026-12-04', 'day', {throat:4, dryness:3, voiceFatigue:3}); assert.equal(C.badDay(db, '2026-12-04'), false);
  // 보이스 체크 2 alone (11/22 in the fixture) is a bad day too.
  assert.equal(C.badDay(db, '2026-11-22'), true);
});

test('guidance levels at their edges (FR-C-06) and the professional line from 3 rest days', () => {
  const db = {practices:[], conditions:[]};
  const g = d => C.guidance(db, d);
  assert.equal(g('2026-12-10').level, 'normal');
  C.quick(db, '2026-12-10', 3); assert.equal(g('2026-12-10').level, 'normal'); assert.equal(g('2026-12-10').text, '');
  C.save(db, '2026-12-10', 'day', {throat:3, sleepHours:4.5}); assert.equal(g('2026-12-10').level, 'light');
  C.save(db, '2026-12-10', 'day', {throat:3, sleepHours:5}); assert.equal(g('2026-12-10').level, 'normal');
  C.save(db, '2026-12-10', 'day', {throat:3, voiceFatigue:4}); assert.equal(g('2026-12-10').level, 'light');
  C.save(db, '2026-12-10', 'day', {throat:3, voiceFatigue:5}); assert.equal(g('2026-12-10').level, 'rest');
  C.save(db, '2026-12-10', 'day', {throat:2}); assert.equal(g('2026-12-10').level, 'light', 'one low day: lighter');
  C.quick(db, '2026-12-11', 1); assert.equal(g('2026-12-11').level, 'rest', 'two low days in a row: rest');
  assert.equal(g('2026-12-11').longer, '');
  C.quick(db, '2026-12-12', 2); C.quick(db, '2026-12-13', 2);
  assert.equal(g('2026-12-12').restDays, 2); assert.equal(g('2026-12-12').longer, '');
  assert.equal(g('2026-12-13').restDays, 3); assert.equal(g('2026-12-13').longer, C.TEXT.longer);
  assert.equal(g('2026-12-11').text, C.TEXT.rest);
});

test('recent: the three days before — minutes and days without a counted session (computed, not stored)', () => {
  const db = fresh();
  // 11/23 10.5, 11/24 40, 11/25 35 → before 11/26: 85.5 minutes, no rest day.
  assert.deepEqual(C.recent(db, '2026-11-26'), {minutes:85.5, restDays:0, from:'2026-11-23', to:'2026-11-25'});
  // 11/27 (deleted row only) and 11/29 had no practice; 11/28 had 8 minutes.
  assert.equal(C.recent(db, '2026-11-30').restDays, 2);
});

test('지난번과 같게 copies the latest earlier row of the phase (not its memo); nothing is written', () => {
  const db = fresh();
  C.save(db, '2026-11-20', 'pre', {sleepHours:6, water:5, memo:'예전'});
  C.save(db, '2026-11-22', 'pre', {sleepHours:7});
  const before = JSON.stringify(db);
  assert.deepEqual(C.last(db, '2026-11-25', 'pre'), {date:'2026-11-22', fields:{sleepHours:7}});
  assert.equal(C.last(db, '2026-11-21', 'post'), null);
  assert.equal(JSON.stringify(db), before);
});

test('tombstone: a deleted condition stays deleted in a merge; writing that phase again survives the sync', () => {
  const db = fresh();
  C.quick(db, '2026-11-24', 2, {now:10}); db.conditions[0].updatedAt = 10;
  const other = JSON.parse(JSON.stringify(db));
  C.remove(db, '2026-11-24', 'day');
  db.deleted.conditions = ['condition:2026-11-24:day']; db.deletedAt = {...db.deletedAt, conditions:{'condition:2026-11-24:day':{at:20, seen:10}}};
  other.conditions[0].throat = 4; other.conditions[0].updatedAt = 30;
  for (const [a, b] of [[db, other], [other, db]]) assert.equal(C.get(Merge.merge(a, b).data, '2026-11-24', 'day'), null);
  const again = C.quick(db, '2026-11-24', 5, {now:40, rand:() => .3});
  assert.notEqual(again.id, 'condition:2026-11-24:day');
  for (const [a, b] of [[db, other], [other, db]]) assert.equal(C.get(Merge.merge(a, b).data, '2026-11-24', 'day').throat, 5);
  // pre / post / day are deleted one by one (FR-C-08).
  C.save(db, '2026-11-25', 'pre', {sleepHours:7}); C.save(db, '2026-11-25', 'post', {keyFit:'ok'});
  assert.equal(C.remove(db, '2026-11-25', 'pre'), 1);
  assert.ok(C.get(db, '2026-11-25', 'post'));
});

/* No diagnosis words (FR-C-06, E2E-23, 07 §4.3): the guidance never names an illness, a cause or a treatment, and never
 * says the voice "got fixed". Checked on every sentence the model can say and on the whole source of the condition and
 * journal screens (comments included, so a later sentence copied from a comment cannot slip in). */
const FORBIDDEN = ['진단', '질환', '질병', '치료', '결절', '병원', '처방', '증상', '위험', '원인', '때문에', '덕분에', '해결됐', '고쳐졌'];
const sentences = () => [C.TEXT.rest, C.TEXT.light, C.TEXT.longer, C.TEXT.afterLow, C.TEXT.afterOk, ...Object.values(C.TEXT.reasons), ...C.CARE.map(c => c.text), ...C.FACES, ...Object.values(C.PHASE_LABEL)];
test('forbidden words: none in any guidance sentence', () => {
  for (const s of sentences()) for (const w of FORBIDDEN) assert.equal(s.includes(w), false, w + ' in "' + s + '"');
  // The suggestions are suggestions (E2E-23).
  assert.match(C.TEXT.rest, /쉬어 가도 좋아요/); assert.match(C.TEXT.light, /강도를 낮춰 보세요/);
});
test('forbidden words: none anywhere in the condition and journal sources', () => {
  for (const file of ['app/condition-model.js', 'app/journal-model.js', 'app/journal.js', 'design-system/home-quick-html.js']) {
    const p = path.join(__dirname, '..', file);
    if (!fs.existsSync(p)) continue;
    const src = fs.readFileSync(p, 'utf8');
    for (const w of FORBIDDEN) assert.equal(src.includes(w), false, w + ' in ' + file);
  }
});
test('the face words are 보이스 체크\'s words (one scale, D5)', () => {
  const src = fs.readFileSync(path.join(__dirname, '../app/voice-check.js'), 'utf8');
  const m = src.match(/const RATINGS=(\[[^\]]+\])/);
  assert.deepEqual(JSON.parse(m[1].replace(/'/g, '"')), [...C.FACES]);
});
