// 전체 보기 strip (app/pitch-overview-model.js): downsampling keeps peaks, the y-range matches the chart, sung parts,
// the window the chart shows and the slider text. Synthetic curves only.
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../app/pitch-overview-model.js');

test('columns: min/max per pixel column, so a one-frame peak survives downsampling', () => {
  const fps = 20, curve = new Array(10 * 60 * fps).fill(6000);   // ten minutes at the analyzer's 20 frames/s
  curve[7777] = 8400; curve[100] = 5000; curve.fill(null, 200, 400);
  const cols = P.columns(curve, 300);
  assert.equal(cols.length, 300);
  assert.ok(cols.some(c => c && c.max === 8400), 'the one-frame high note is kept');
  assert.ok(cols.some(c => c && c.min === 5000), 'the one-frame low note is kept');
  assert.equal(cols[Math.floor(7777 * 300 / curve.length)].max, 8400);
  // A silent stretch wider than a column is empty (no line drawn there).
  assert.equal(cols[Math.floor(300 * 300 / curve.length)], null);
  // Every sung frame lands somewhere: the last frame is in the last column.
  assert.deepEqual(cols[299], {min:6000, max:6000});
});

test('columns: more columns than frames, empty input, unvoiced frames', () => {
  const cols = P.columns([6000, null, 6100], 9);
  assert.equal(cols.length, 9);
  assert.deepEqual(cols.filter(Boolean), [{min:6000, max:6000}, {min:6100, max:6100}]);
  assert.deepEqual(P.columns([], 5), [null, null, null, null, null]);
  assert.deepEqual(P.columns([null, NaN, undefined], 2), [null, null]);
});

test('range: the chart\'s semitone grid 150 cent beyond the sung pitches; null when nothing was sung', () => {
  assert.deepEqual(P.range([null, 6050, 7020, null]), {lo:5900, hi:7200});
  assert.equal(P.range([null, null]), null);
  // A long curve (no Math.min(...spread) stack limits).
  const long = new Array(18000).fill(6500); long[5] = 6000;
  assert.deepEqual(P.range(long), {lo:5800, hi:6700});
});

test('noteClass: ±20 ok, ±35 warn, anything beyond bad (the chart\'s rule)', () => {
  assert.deepEqual([0, 20, -20, 21, 35, -35, 36, -80].map(P.noteClass), ['ok', 'ok', 'ok', 'warn', 'warn', 'warn', 'bad', 'bad']);
});

test('segments: voiced parts of at least 1 s, short gaps joined', () => {
  const fps = 20, v = s => new Array(Math.round(s * fps)).fill(6000), gap = s => new Array(Math.round(s * fps)).fill(null);
  const curve = [...gap(2), ...v(1.5), ...gap(.1), ...v(1), ...gap(1), ...v(.5), ...gap(1), ...v(1)];
  const seg = P.segments(curve, fps);
  assert.equal(seg.length, 2);                      // 1.5 s + 0.1 s gap + 1 s joined; 0.5 s too short; the last 1 s kept
  assert.deepEqual(seg[0], {start:2, end:4.6});
  assert.deepEqual(P.segments([], 20), []);
  assert.deepEqual(P.segments(gap(3), fps), []);
});

test('windowOf / scrollFor: the seconds the chart shows and the scroll that centres a time', () => {
  // A 216 s take at 36 px/s, a 300 px wide box.
  const w = 216 * 36;
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' ≈ ' + b);
  const z = P.windowOf(0, 300, w, 216); near(z.start, 0); near(z.end, 300 / 36); near(z.center, 150 / 36);
  const v = P.windowOf(3600, 300, w, 216);
  near(v.start, 100); near(v.center, 100 + 150 / 36);
  // Past the end it stays inside the recording.
  near(P.windowOf(w, 300, w, 216).start, 216);
  assert.equal(P.scrollFor(100, 300, w, 216), 3600 - 150);
  assert.equal(P.scrollFor(0, 300, w, 216), 0);                 // clamped at the start
  assert.equal(P.scrollFor(216, 300, w, 216), w - 300);         // and at the end
  assert.equal(P.scrollFor(5, 300, w, 0), 0);
});

test('clock / valueText', () => {
  assert.equal(P.clock(216), '3:36');
  assert.equal(P.clock(605.9), '10:05');
  assert.equal(P.valueText(83.4, 216), '1:23 / 3:36');
  assert.equal(P.total(19.95), '0:20');
  assert.equal(P.valueText(19.95, 19.95), '0:19 / 0:20');
});
