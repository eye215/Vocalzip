// 옛 분석 다시 하기 (app/reanalyze-model.js): which recordings are analysed again — 곡 분석's own rule (measured, not
// VzipGrowthMetrics.hasDetail), by reason and by song, deleted ones never, unreadable ones listed with why. Node only;
// invented data, nothing stored.
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../app/reanalyze-model.js');
const G = require('../app/growth-metrics-model.js');

const bytes = new ArrayBuffer(8);
const detail = {phrases:{v:1, rows:[[10, 3, 64, 12, 8]]}, pitchBands:{v:1, rows:[[60, 4, .6, 1, 3, 6]]}};
const base = {voicedSeconds:60, intonation:{meanAbsCents:12, notes:40}, stability:{wobbleCents:9, notes:15}, breath:{phrases:5, medianPhrase:3}};
const V1 = () => ({v:1, at:1, seconds:120, metrics:{...base}, confidence:{pitchConfidence:.9}});
const V2_BARE = () => ({v:2, at:1, seconds:120, metrics:{...base, range:{stableHigh:{note:'F5', cents:7700}}}, confidence:{pitchConfidence:.95}});
const V2 = () => ({v:2, at:1, seconds:120, metrics:{...base, ...detail}, confidence:{pitchConfidence:.95}});
const rec = (id, songId, analysis, extra = {}) => ({id, songId, name:'녹음 ' + id, type:'audio/wav', recordedDate:'2026-11-' + String(10 + Number(id.replace(/\D/g, '') || 0)).padStart(2, '0'),
  created:1e12 + Number(id.replace(/\D/g, '') || 0), durationSeconds:120, bytes, ...(analysis ? {analysis} : {}), ...extra});
const DB = {songs:[{id:'s1', title:'Defying Gravity'}, {id:'s2', title:'On My Own'}], practices:[], lessons:[], deleted:{media:['d9']}};

test('the predicate is 곡 분석\'s: measured and not detailed — v1 and v2 without detail; current, unanalysed and empty results are not', () => {
  assert.equal(R.eligible(rec('a1', 's1', V1())), true);
  assert.equal(R.eligible(rec('a2', 's1', V2_BARE())), true);
  assert.equal(R.eligible(rec('a3', 's1', V2())), false);
  assert.equal(R.eligible(rec('a4', 's1', null)), false);
  assert.equal(R.eligible(rec('a5', 's1', {v:2, at:1})), false);           // no metrics: never analysed far enough to redo
  // Exactly what 곡 분석 asks: analysis(m) && !G.hasDetail(analysis(m)).
  for (const a of [V1(), V2_BARE(), V2(), {v:1}, null]) { const m = rec('x1', 's1', a); assert.equal(R.eligible(m), !!m.analysis?.metrics && !G.hasDetail(m.analysis)); }
  assert.equal(R.reasonOf(rec('a1', 's1', V1())), 'v1');
  assert.equal(R.reasonOf(rec('a2', 's1', V2_BARE())), 'detail');
});

test('plan: counts by reason and by song, skips deleted recordings and recordings without a song, current ones stay out', () => {
  const media = [rec('a1', 's1', V1()), rec('a2', 's1', V2_BARE()), rec('a3', 's1', V2()), rec('b1', 's2', V1()), rec('d9', 's1', V1()),
    rec('n1', '', V1()), rec('g1', 'gone', V1()), rec('u1', 's2', null)];
  const before = JSON.stringify(media);
  const p = R.plan(media, DB);
  assert.deepEqual(p.items.map(x => x.id), ['a1', 'a2', 'b1']);           // s1 (2) before s2 (1); oldest first in a song
  assert.equal(p.total, 3);
  assert.deepEqual(p.byReason, {v1:2, detail:1});
  assert.deepEqual(p.bySong.map(s => [s.songId, s.title, s.total, s.v1, s.detail, s.blocked]), [['s1', 'Defying Gravity', 2, 1, 1, 0], ['s2', 'On My Own', 1, 1, 0, 0]]);
  assert.deepEqual(p.runnable.map(x => x.id), ['a1', 'a2', 'b1']);
  assert.deepEqual(p.blocked, []);
  assert.ok(p.seconds > 0);
  assert.equal(JSON.stringify(media), before);                             // read-only
});

test('unreadable on this device: no file anywhere, a video only here, over 250MB — listed with why, not dropped', () => {
  const media = [rec('a1', 's1', V1(), {bytes:undefined}),                                   // nothing here, not in the cloud
    rec('a2', 's1', V1(), {bytes:undefined, cloud:true}),                                    // cloud only: readable
    rec('a3', 's1', V2_BARE(), {type:'video/quicktime'}),                                    // video only on this device
    rec('a4', 's1', V2_BARE(), {type:'video/mp4', cloud:true}),                              // video in the cloud: readable
    rec('a5', 's2', V1(), {size:300 * 1024 * 1024})];
  const p = R.plan(media, DB);
  assert.equal(p.total, 5);
  assert.deepEqual(p.runnable.map(x => x.id), ['a2', 'a4']);
  assert.deepEqual(p.blocked.map(x => [x.id, x.why]), [['a1', 'no-file'], ['a3', 'video-local'], ['a5', 'too-big']]);
  assert.deepEqual(p.bySong.map(s => [s.songId, s.blocked]), [['s1', 2], ['s2', 1]]);
  for (const x of p.blocked) assert.ok(R.WHY[x.why]);
  assert.equal(R.whyNot({blob:{}, type:'audio/mp4'}), '');
});

test('the 연습 녹음 포함 switch: 연습실 · 트레이닝 takes only with it on (the rule the verdicts count)', () => {
  const db = {...DB, practices:[{id:'p1', practiceMode:'training', mediaIds:['t1']}]};
  const media = [rec('a1', 's1', V1()), rec('t1', 's1', V1())];
  assert.deepEqual(R.plan(media, db).items.map(x => x.id), ['a1']);
  assert.deepEqual(R.plan(media, db, {practice:true}).items.map(x => x.id), ['a1', 't1']);
});

test('time: about the length of the recordings, more for cloud files; words', () => {
  const here = rec('a1', 's1', V1()), cloud = rec('a2', 's1', V1(), {bytes:undefined, cloud:true});
  assert.ok(R.estimate([cloud]) > R.estimate([here]));
  assert.equal(R.estimate([]), 0);
  assert.equal(R.minutes(30), '1분 안쪽');
  assert.equal(R.minutes(600), '약 10분');
  assert.equal(R.plan([], DB).total, 0);
  assert.equal(R.plan(null, null).total, 0);
});
