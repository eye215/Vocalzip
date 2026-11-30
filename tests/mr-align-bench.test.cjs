// MR 위치 찾기 bench (mralign1): realistic synthetic phone takes (tests/helpers/mr-bench-synth.cjs — a several-minute
// accompaniment with repeated choruses, played through a phone speaker in a small room under a much louder voice, a
// slightly different speed, AAC-like low-pass) must be lined up with their MR, and pairs that do not match must never be
// accepted. Synthetic audio only. The full bench (more cases, timing) is tools/mr-align-bench.cjs.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const C = require('../app/mr-cancel.js'), B = require('./helpers/mr-bench-cases.cjs');

/* Before mralign1 (app/mr-cancel.js at main 9b38af28), measured with tools/mr-align-bench.cjs on the same cases (10 per
 * family): the share lined up (lag ±5 ms, speed ±0.05 %). It also accepted 2 wrong lags among the 10 short takes. The
 * new search must be at least as good on every family and accept nothing wrong. */
const BEFORE = {typical:0, 'loud-voice':0, 'pre-roll':0, short:.1, 'quiet-mr':0, 'sustained-sparse':.1, 'chorus-repeat':0};
const PER_FAMILY = 3;

test('takes are lined up with their MR in every case family, at least as often as before, never at a wrong lag', () => {
  const rows = B.cases(PER_FAMILY).map(c => B.score(C, c));
  for (const family of Object.keys(BEFORE)) {
    const mine = rows.filter(r => r.family === family), right = mine.filter(r => r.right).length / mine.length;
    assert.ok(right >= BEFORE[family], family + ': ' + right + ' < before ' + BEFORE[family]);
    for (const r of mine) {
      assert.equal(r.falsePositive, false, family + ' #' + r.i + ' accepted a wrong lag: ' + JSON.stringify(r.report));
      // Every take is either lined up exactly or says why not; a very quiet MR may be left in (it does not need removing).
      if (!r.right) assert.ok(['mr-too-quiet', 'not-found', 'other-version', 'too-short'].includes(r.why), family + ' #' + r.i + ' why ' + r.why);
    }
    if (family !== 'quiet-mr') assert.equal(right, 1, family + ': ' + mine.filter(r => !r.right).map(r => '#' + r.i + ' ' + r.why).join(', '));
    else assert.ok(mine.every(r => r.right || r.why === 'mr-too-quiet'), JSON.stringify(mine.map(r => r.why)));
  }
});

test('another version of the song, another key, another song, a voice alone and noise are never subtracted, and say why', () => {
  const rows = B.negatives(2).map(c => B.score(C, c));
  for (const r of rows) {
    assert.equal(r.ok, false, r.family + ' #' + r.i + ' accepted: ' + JSON.stringify(r.report));
    assert.ok(['not-found', 'other-version', 'too-short', 'mr-too-quiet'].includes(r.why), r.why);
  }
  // Another recording or key of the same song shares beat and harmony but not the waveform.
  for (const r of rows.filter(r => r.family === 'neg-other' || r.family === 'neg-key2')) assert.equal(r.why, 'other-version', r.family + ' #' + r.i);
  for (const r of rows.filter(r => r.family === 'neg-unrelated' || r.family === 'neg-noise')) assert.equal(r.why, 'not-found', r.family + ' #' + r.i);
});

test('a take too short to line up says so; the recording and the MR are never changed', () => {
  const main = B.lib().main.x, mrBefore = main.slice();
  const c = {family:'short', i:0, opts:{offset:40, length:6, voiceDb:10, seed:3}}, take = B.build(c), before = take.x.slice();
  const out = C.cancel(take.x, main);
  assert.equal(out.ok, false); assert.equal(out.why, 'too-short'); assert.equal(out.voice, undefined);
  assert.deepEqual(take.x, before); assert.deepEqual(main, mrBefore);
});

test('MR 시작 위치 직접 맞추기: a start position the person sets is refined within ±0.5 s and used for that run only', () => {
  const main = B.lib().main.x, c = {family:'pre-roll', i:0, opts:{offset:-6.3, length:30, speed:1.001, voiceDb:12, seed:21}}, take = B.build(c);
  // Tapped 0.3 s late: the MR began 6.3 s into the take.
  const out = C.cancel(take.x, main, {hint:{offsetSeconds:-6.6}});
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.ok(Math.abs(out.report.offsetSeconds + 6.3) <= 0.005, JSON.stringify(out.report));
  assert.equal(out.voice.length, take.x.length);
  // The hint is not remembered: the next call without it searches on its own.
  const again = C.cancel(take.x, main);
  assert.notEqual(again.report?.search, 'manual');
});
