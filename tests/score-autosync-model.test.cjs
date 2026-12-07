// 마디와 MR 자동으로 맞추기 (app/score-autosync-model.js): an invented score (melody + piano chords, MusicXML) and a
// synthetic MR rendered from its own notes (additive tones; never real music) under different tempos, keys, intros and
// endings. The measure starts found must be within 0.15 s of where the MR really plays them; a different song must be
// called bad and offer no anchors; the result must be the stored sync format (score-sync-model check / pack / entry).
const test = require('node:test'), assert = require('node:assert/strict');
const A = require('../app/score-autosync-model.js');
const S = require('../app/score-sync-model.js');
const F = require('./helpers/autosync-fixture.cjs');
const {parseXml} = require('./helpers/score-song.cjs');

const LIMIT = .15;
const base = F.inputs(F.xml(F.song({measures:16, seed:5})));
/** Runs the model on an MR rendered from `inp` and returns the result with the error of every measure start. */
function solve(inp, opts = {}, against = inp) {
  const mr = F.render(inp.timeline, opts), out = A.run(mr.samples, mr.rate, against.timeline);
  const errors = out.anchors.map((a, i) => Math.abs(a.t - mr.truth[i]));
  return {out, mr, errors, max:errors.length ? Math.max(...errors) : NaN, mean:errors.reduce((x, y) => x + y, 0) / (errors.length || 1)};
}
const accuracy = {};
function expectGood(name, r, inp = base) {
  accuracy[name] = {max:+r.max.toFixed(3), mean:+r.mean.toFixed(3), verdict:r.out.verdict, key:r.out.key, scale:r.out.scale};
  assert.notEqual(r.out.verdict, 'bad', name + ': ' + JSON.stringify(r.out.stats));
  assert.equal(r.out.anchors.length, inp.order.length, name + ': one anchor per played measure');
  assert.deepEqual(r.out.anchors.map(a => a.m), inp.order, name + ': in play order');
  r.errors.forEach((e, i) => assert.ok(e <= LIMIT, name + ': measure step ' + i + ' off by ' + e.toFixed(3) + ' s'));
  assert.equal(S.check(r.out.anchors, inp.seq.length, {duration:r.mr.samples.length / r.mr.rate}), '', name + ': a usable sync');
}

test('the same tempo as written: every measure start within 0.15 s', () => {
  const r = solve(base);
  expectGood('same tempo', r);
  assert.equal(r.out.verdict, 'good'); assert.equal(r.out.key, 0); assert.ok(Math.abs(r.out.scale - 1) < .05);
  assert.ok(r.out.sure.every(c => c >= A.SURE), 'every measure sure: ' + r.out.sure);
  // The DTW path alone (no onset refinement) is also within the limit, only coarser.
  const plain = A.align(A.features(r.mr.samples, r.mr.rate), base.timeline, {onsets:false});
  const plainMax = Math.max(...plain.anchors.map((a, i) => Math.abs(a.t - r.mr.truth[i])));
  accuracy['same tempo, path only'] = {max:+plainMax.toFixed(3)};
  assert.ok(plainMax <= LIMIT, 'path only: ' + plainMax);
});
test('a different steady tempo: 25% slower and 20% faster than written', () => {
  expectGood('25% slower', solve(base, {warp:t => t * 1.25}));
  expectGood('20% faster', solve(base, {warp:t => t * .8}));
});
test('a gradual tempo change (slowing down through the song)', () => {
  expectGood('gradual', solve(base, {warp:t => t + .008 * t * t}));
});
test('a 6-second intro of count-in clicks before the music', () => {
  const r = solve(base, {intro:6});
  expectGood('6 s intro', r);
  assert.ok(r.out.anchors[0].t > 5.8);
});
test('a fade-out and a held extra ending after the last measure', () => {
  expectGood('fade-out + extra ending', solve(base, {fade:5, tail:5}));
});
test('transposed: +2 and −3 semitones', () => {
  const up = solve(base, {shift:2}), down = solve(base, {shift:-3});
  expectGood('+2 semitones', up); expectGood('−3 semitones', down);
  assert.equal(up.out.key, 2); assert.equal(down.out.key, -3);
});
test('a repeat: the play order visits measures 3–6 twice, both times placed', () => {
  const inp = F.inputs(F.xml(F.song({measures:12, seed:8}), {repeats:[{from:3, to:6}]}));
  assert.deepEqual(inp.order, [0, 1, 2, 3, 4, 5, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  const r = solve(inp, {intro:2});
  expectGood('repeat', r, inp);
  const built = S.build(inp.seq, r.out.anchors);
  assert.equal(built.occurrences(3), 2); assert.ok(built.timeOf(3, 1) > built.timeOf(5, 0));
});
test('1st and 2nd endings, D.C. al Fine: unfolded the way the music is played', () => {
  const inp = F.inputs(F.xml(F.song({measures:12, seed:8}), {repeats:[{from:3, to:6, ending:[6, 6]}]}));
  assert.deepEqual(inp.order, [0, 1, 2, 3, 4, 5, 2, 3, 4, 6, 7, 8, 9, 10, 11]);
  const marks = Array.from({length:6}, () => ({fwd:false, bwd:false, times:2, ending:null, endStop:false, segno:false, coda:false, tocoda:false, dc:false, ds:false, fine:false}));
  marks[1].fine = true; marks[5].dc = true;
  assert.deepEqual(A.unfold(marks), [0, 1, 2, 3, 4, 5, 0, 1]);
  marks[5].dc = false; marks[5].ds = true; marks[2].segno = true;
  assert.deepEqual(A.unfold(marks), [0, 1, 2, 3, 4, 5, 2, 3, 4, 5]);
  marks[3].tocoda = true; marks[4].coda = true; marks[5].ds = false; marks[4].ds = true; marks[2].segno = true;
  // D.S. al Coda at 5 (index 4) → back to the segno (3), To Coda after 4 jumps to the coda (5).
  marks[4].coda = false; marks[5].coda = true;
  assert.deepEqual(A.unfold(marks), [0, 1, 2, 3, 4, 2, 3, 5]);
  // Words written by a converter: "D.C. al Fine" and "Fine" in <words>, a repeat played three times.
  const doc = parseXml('<score-partwise><part id="P1"><measure number="1"/><measure number="2"><direction><direction-type><words>Fine</words></direction-type></direction></measure>' +
    '<measure number="3"><barline location="right"><repeat direction="backward" times="3"/></barline></measure><measure number="4"><direction><direction-type><words>D.C. al Fine</words></direction-type></direction></measure></part></score-partwise>');
  assert.deepEqual(A.unfold(A.form(doc)), [0, 1, 2, 0, 1, 2, 0, 1, 2, 3, 0, 1]);
  // Without marks every box once; a multi-measure rest box (file measures 2–4) is one step.
  const seq = [{index:0}, {index:1}, {index:4}, {index:5}];
  assert.deepEqual(A.playOrder(seq, A.form(parseXml('<score-partwise><part id="P1">' + '<measure/>'.repeat(6) + '</part></score-partwise>'))), [0, 1, 2, 3]);
});
test('a different song (other notes, same key, same tempo): bad, and no anchors offered', () => {
  for (const seed of [11, 23, 42]) {
    const other = F.inputs(F.xml(F.song({measures:16, seed})));
    const r = solve(other, {}, base);
    assert.equal(r.out.verdict, 'bad', 'seed ' + seed + ': ' + JSON.stringify(r.out.stats));
    assert.deepEqual(r.out.anchors, []); assert.equal(r.out.confidence, 0);
    accuracy['mismatch seed ' + seed] = {verdict:r.out.verdict, ...r.out.stats};
  }
});
test('too little music (3 s of tones in a long silence): bad, short', () => {
  const mr = F.render(base.timeline, {}), cut = new Float32Array(mr.samples.length);
  cut.set(mr.samples.subarray(0, Math.round(3 * mr.rate)));
  const out = A.run(cut, mr.rate, base.timeline);
  assert.equal(out.verdict, 'bad'); assert.equal(out.why, 'short'); assert.deepEqual(out.anchors, []);
});
test('the result is the stored sync format: check, pack/unpack round trip, entry/read/status with auto', () => {
  const r = solve(base, {intro:3}), count = base.seq.length, duration = r.mr.samples.length / r.mr.rate;
  assert.equal(S.check(r.out.anchors, count, {duration}), '');
  assert.deepEqual(S.unpack(S.pack(r.out.anchors)), r.out.anchors);
  const stored = {...S.entry({anchors:r.out.anchors, count, duration, now:1700000000000}), auto:A.stamp(r.out)};
  assert.deepEqual(Object.keys(stored.auto).sort(), ['confidence', 'v']);
  assert.ok(stored.auto.confidence > .8 && stored.auto.confidence <= 1);
  const back = S.read(stored);
  assert.deepEqual(back.anchors, r.out.anchors); assert.equal(back.count, count);
  const track = {id:'mr-1', kind:'file', r2Key:'u/x/mr-1/original.wav'};
  assert.equal(S.status({'mr-1':stored}, track, {count, tracks:[track], duration}).state, 'ok');
  assert.ok(S.build(base.seq, back.anchors));
});
test('a 4-minute MR at 44.1 kHz: time and accuracy (reported)', () => {
  const inp = F.inputs(F.xml(F.song({measures:88, seed:12}), {repeats:[{from:9, to:16}]}));
  const mr = F.render(inp.timeline, {rate:44100, intro:4, fade:4, tail:3, warp:t => t * 1.02});
  const seconds = mr.samples.length / mr.rate;
  assert.ok(seconds > 235 && seconds < 260, 'about four minutes: ' + seconds);
  const t0 = Date.now(), out = A.run(mr.samples, mr.rate, inp.timeline), ms = Date.now() - t0;
  const errors = out.anchors.map((a, i) => Math.abs(a.t - mr.truth[i]));
  accuracy['4-minute MR'] = {seconds:+seconds.toFixed(1), ms, timing:out.timing, max:+Math.max(...errors).toFixed(3), verdict:out.verdict};
  assert.equal(out.anchors.length, inp.order.length); assert.ok(Math.max(...errors) <= LIMIT);
  assert.ok(ms < 20000, 'took ' + ms + ' ms');
});
test.after(() => { console.log('autosync accuracy ' + JSON.stringify(accuracy, null, 1)); });
