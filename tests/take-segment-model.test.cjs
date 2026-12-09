// 레슨 녹음에서 디렉션마다 그 구간 찾기 (app/take-segment-model.js): an invented voice + piano score (melody + piano chords,
// MusicXML; tests/helpers/autosync-fixture.cjs) and a synthetic 3-minute "lesson" rendered from its own notes (a sung
// vowel tone with vibrato over decaying piano chords; additive tones, never real music, nobody's voice): the song sung
// partly, stops, a restart from measure 9, one phrase sung 4 more times, 20 s of "talking" (pitch glides and noise)
// between, everything transposed +2. Each 디렉션's best window must be within 0.5 s of where its measures really sound
// (the earliest time they do), good ones earliest first; an excerpt of another song must not be called good.
const test = require('node:test'), assert = require('node:assert/strict');
const T = require('../app/take-segment-model.js');
const L = require('./helpers/lesson-synth.cjs');
const F = require('./helpers/autosync-fixture.cjs'), A = require('../app/score-autosync-model.js');

const LIMIT = .5;
const sc = L.score({seed:5}), other = L.score({seed:77});
// 0–8 talk · 1–8 · 20 s talk · restart at 9: 9–16 · talk · 13–14 four more times with talk between · 20 s talk · 3–6 again
const PLAN = [{talk:8}, {from:1, to:8, pace:1.1}, {talk:20}, {from:9, to:16, pace:1.15}, {talk:6},
  {from:13, to:14, pace:1.2}, {talk:3}, {from:13, to:14, pace:1.2}, {talk:3}, {from:13, to:14, pace:1.25}, {talk:3}, {from:13, to:14, pace:1.2},
  {talk:20}, {from:3, to:6, pace:1.05}, {talk:10}];
const rec = L.lesson(sc, PLAN, {shift:2});
/** Every time measures from–to sound as one run: [[start, end]] in recording seconds. */
const truth = (from, to) => (rec.truth[from] || []).map(x => [x.start, (rec.truth[to] || []).find(y => y.end > x.start && y.end - x.start < 30)?.end]).filter(x => x[1] != null);
const DIRS = [[2, 3], [9, 10], [13, 14], [5, 6], [7, 7], [11, 12], [16, 16]];
const items = [...DIRS.map(([a, b]) => L.item(sc, a + '-' + b, a, b)), L.item(other, 'other-5-6', 5, 6), L.item(other, 'other-3', 3, 3)];
let out = null;
const accuracy = {};
test.before(() => { out = T.run(rec.samples, rec.rate, items); });
const result = id => out.results.find(r => r.id === id);

test('the recording: about 3 minutes, the song in pieces, transposed +2', () => {
  assert.ok(rec.seconds > 150 && rec.seconds < 200, rec.seconds);
  assert.equal(truth(13, 14).length, 5, 'measures 13–14: once in the run from 9, then 4 more times');
  assert.equal(truth(9, 10).length, 1);
  assert.equal(out.results.length, items.length);
});
test('each 디렉션: its best window is within 0.5 s of where its measures first sound (start and end)', () => {
  for (const [a, b] of DIRS) {
    const r = result(a + '-' + b), c = r.candidates[0], t = truth(a, b)[0];
    assert.ok(c, a + '–' + b + ': a window');
    const err = Math.max(Math.abs(c.coreStart - t[0]), Math.abs(c.coreEnd - t[1]));
    accuracy[a + '–' + b] = {err:+err.toFixed(2), confidence:c.confidence, status:r.status, key:c.key, variant:c.variant};
    assert.ok(err <= LIMIT, a + '–' + b + ': off by ' + err.toFixed(2) + ' s ' + JSON.stringify(c));
    // The stored section is the measures with half a second around, inside the recording.
    assert.ok(c.start <= c.coreStart && c.end >= c.coreEnd && c.start >= 0 && c.end <= rec.seconds + .01);
    assert.equal(c.key, 2, a + '–' + b + ': found in the key it was sung in');
  }
});
test('the restart from measure 9 (no lead-in sung before it) is found and called good or 확인 필요', () => {
  const r = result('9-10');
  assert.ok(['good', 'check'].includes(r.status), r.status);
  assert.ok(r.candidates[0].confidence >= T.CHECK);
});
test('a phrase sung 5 times: up to T.MAX windows, none overlapping, the good ones earliest first; the first is the first time', () => {
  const r = result('13-14'), list = r.candidates, times = truth(13, 14);
  assert.ok(list.length >= 2 && list.length <= T.MAX, 'windows: ' + list.length);
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) assert.ok(list[i].coreEnd <= list[j].coreStart || list[j].coreEnd <= list[i].coreStart, 'no overlap');
  const goods = list.filter(c => c.good);
  assert.ok(goods.length >= 1);
  assert.deepEqual(goods.map(c => c.coreStart), [...goods.map(c => c.coreStart)].sort((x, y) => x - y), 'good ones by time');
  assert.equal(list.findIndex(c => !c.good) === -1 ? goods.length : list.findIndex(c => !c.good), goods.length, 'the good ones before the others');
  assert.ok(Math.abs(list[0].coreStart - times[0][0]) <= LIMIT, '전 = the earliest: ' + list[0].coreStart + ' vs ' + times[0][0]);
  // Every window offered is one of the real five.
  for (const c of list) assert.ok(times.some(t => Math.abs(c.coreStart - t[0]) <= 1), 'a real time: ' + c.coreStart);
  // Measures 5–6: sung in the first run and again at the end; the first run comes first.
  const d = result('5-6').candidates, t56 = truth(5, 6);
  assert.ok(Math.abs(d[0].coreStart - t56[0][0]) <= LIMIT);
  if (d[1]?.good) assert.ok(Math.abs(d[1].coreStart - t56[1][0]) <= 1);
});
test('an excerpt of another song: low confidence, no good window', () => {
  for (const id of ['other-5-6', 'other-3']) {
    const r = result(id);
    accuracy[id] = {status:r.status, confidence:r.candidates[0]?.confidence ?? 0};
    assert.equal(r.candidates.some(c => c.good), false, id + ': ' + JSON.stringify(r.candidates));
    assert.notEqual(r.status, 'good');
    assert.ok((r.candidates[0]?.confidence ?? 0) < T.GOOD);
  }
});
test('an item without a usable excerpt (no measures, no score) gets nothing; excerpt() of a measure the score lacks is null', () => {
  const r = T.search(T.chroma(rec.samples.subarray(0, rec.rate * 20), rec.rate), [{id:'none', variants:[]}]);
  assert.deepEqual(r, [{id:'none', candidates:[], status:'none'}]);
  assert.equal(T.excerpt(sc.acc, {from:99}), null);
  const ex = T.excerpt(sc.acc, {from:4, to:5});
  // measures 4–5 with one measure before and after: 4 measures of 2.5 s at 96 bpm; the core in the middle
  assert.ok(Math.abs(ex.length - 10) < .01 && Math.abs(ex.core[0] - 2.5) < .01 && Math.abs(ex.core[1] - 7.5) < .01, JSON.stringify({l:ex.length, c:ex.core}));
  assert.ok(ex.notes.every(n => n.t >= 0 && n.t + n.d <= ex.length + 1e-9));
  // The first measure has no lead-in.
  assert.equal(T.excerpt(sc.acc, {from:0}).core[0], 0);
});
test('a 30-minute lesson recording (8 kHz, the 3-minute lesson 12 times over): time reported, memory bounded', () => {
  const n = rec.samples.length, long = new Float32Array(n * 12);
  for (let k = 0; k < 12; k++) long.set(rec.samples, k * n);
  const seconds = long.length / rec.rate;
  assert.ok(seconds > 1800 && seconds < 2400, seconds);
  const heap0 = process.memoryUsage().heapUsed;
  const t0 = Date.now(), res = T.run(long, rec.rate, items.slice(0, 6)), ms = Date.now() - t0;
  const heap = Math.round((process.memoryUsage().heapUsed - heap0) / 1048576);
  accuracy['30-minute'] = {seconds:Math.round(seconds), ms, timing:res.timing, directions:6, heapMB:heap};
  // The earliest time is still the first copy's.
  const c = res.results.find(r => r.id === '2-3').candidates[0];
  assert.ok(Math.abs(c.coreStart - truth(2, 3)[0][0]) <= LIMIT, 'first copy: ' + c.coreStart);
  assert.ok(ms < 60000, 'took ' + ms + ' ms');
});
test.after(() => { console.log('take-segment accuracy ' + JSON.stringify(accuracy, null, 1)); });

// Owner 2026-12-09: a 1마디 디렉션 was found near the end of a lesson recording. The first bar of a song (an intro bar,
// piano only) can sound like another bar of the song: with no lead-in and one bar of lead-out it matched elsewhere and
// was called sure. Now the excerpt has at least 8 s of music around the measures, and a short or plain one is never sure.
test('measure 1 (a piano-only intro bar like another bar): at least 8 s of context, never called sure; found first when it was played', () => {
  const s = F.song({measures:16, seed:5});
  const bar = {melody:[[null, 4]], chords:[s.measures[3].chords[0], s.measures[3].chords[0]]};
  s.measures[0] = JSON.parse(JSON.stringify(bar)); s.measures[15] = JSON.parse(JSON.stringify(bar));
  const inp = F.inputs(F.xml(s, {bpm:96})), [voice, piano] = inp.parts;
  const sc2 = {inp, voice, piano, acc:A.timeline({parts:[piano], seq:inp.seq, order:inp.order}), all:A.timeline({parts:[voice, piano], seq:inp.seq, order:inp.order})};
  const ex = T.excerpt(sc2.acc, {from:0});
  assert.ok(ex.length >= 8 - 1e-9 && ex.core[0] === 0 && ex.thin, JSON.stringify({l:ex.length, core:ex.core, thin:ex.thin}));
  // Played from the start: the right place first, but not called sure (it is a plain bar).
  const r1 = L.lesson(sc2, [{talk:6}, {from:1, to:16}, {talk:8}]);
  const a = T.run(r1.samples, r1.rate, [L.item(sc2, 'm1', 1, 1)]).results[0];
  assert.ok(Math.abs(a.candidates[0].coreStart - r1.truth[1][0].start) <= LIMIT, JSON.stringify(a.candidates[0]));
  assert.ok(a.candidates.every(c => !c.good) && a.status !== 'good');
  // The intro never played (the singer starts at measure 2): whatever is offered, nothing is called sure.
  const r2 = L.lesson(sc2, [{talk:6}, {from:2, to:16}, {talk:8}]);
  const b = T.run(r2.samples, r2.rate, [L.item(sc2, 'm1', 1, 1)]).results[0];
  assert.ok(b.candidates.every(c => !c.good) && b.status !== 'good', JSON.stringify(b.candidates));
});

// Owner 2026-12-09: "반복이 많은데 이 노래" → the whole song in order first. A song whose measures 9–16 repeat 1–8 and
// whose last bar is its first: measure by measure they cannot be told apart; in order they can.
test('a run-through of a song that repeats itself: the whole song in order places every measure, the repeat included; a lesson that stops is searched per 디렉션', () => {
  const s = F.song({measures:24, seed:11});
  for (let i = 0; i < 8; i++) s.measures[8 + i] = JSON.parse(JSON.stringify(s.measures[i]));
  s.measures[23] = JSON.parse(JSON.stringify(s.measures[0]));
  const inp = F.inputs(F.xml(s, {bpm:96})), [voice, piano] = inp.parts;
  const sc3 = {inp, voice, piano, acc:A.timeline({parts:[piano], seq:inp.seq, order:inp.order}), all:A.timeline({parts:[voice, piano], seq:inp.seq, order:inp.order})};
  const mk = (id, a, b = a) => ({...L.item(sc3, id, a, b), ords:{from:a - 1, to:b - 1}, score:0});
  const its = [mk('m1', 1), mk('m9', 9), mk('m3-4', 3, 4), mk('m12', 12), mk('m24', 24)];
  for (const [plan, shift] of [[[{talk:5}, {from:1, to:24, pace:1.08}, {talk:6}], 0], [[{talk:2}, {from:1, to:24, pace:.95}, {talk:3}], 3]]) {
    const r = L.lesson(sc3, plan, {shift}), out = T.run(r.samples, r.rate, its, {scores:[{acc:sc3.acc, all:sc3.all}]});
    assert.equal(out.wholes[0].ok, true, JSON.stringify(out.wholes));
    for (const x of out.results) {
      const n = Number(x.id.match(/\d+/)[0]), t = r.truth[n][0], c = x.candidates[0];
      assert.equal(c.by, 'whole', x.id);
      assert.equal(x.candidates.length, 1, x.id + ': played once in the run');
      assert.ok(Math.abs(c.coreStart - t.start) <= LIMIT, x.id + ': ' + c.coreStart + ' vs ' + t.start);
      assert.ok(c.start >= 0 && c.end > c.start);
    }
  }
  // Stops, restarts and talk: not a run-through → the search per 디렉션 (the whole alignment is not used).
  const r = L.lesson(sc3, [{talk:8}, {from:1, to:6}, {talk:20}, {from:9, to:14}, {talk:10}, {from:3, to:4}, {talk:6}, {from:20, to:24}, {talk:5}]);
  const out = T.run(r.samples, r.rate, its, {scores:[{acc:sc3.acc, all:sc3.all}]});
  assert.equal(out.wholes[0].ok, false);
  assert.ok(out.results.every(x => x.candidates.every(c => c.by !== 'whole')));
  // Said to be a run-through (처음부터 끝까지 한 번에 부른 녹음) although it is not: the alignment is clearly wrong here
  // (verdict 'bad'), so it is still not used — the screen then says it could not be aligned in order.
  const asked = T.run(r.samples, r.rate, its, {scores:[{acc:sc3.acc, all:sc3.all, runThrough:true}]});
  assert.equal(asked.wholes[0].asked, true); assert.equal(asked.wholes[0].ok, false);
  // A real run-through that scores low (noise, a real voice) is used when asked: the first run-through with its MR
  // half as loud as the noise around it.
  const r2 = L.lesson(sc3, [{talk:2}, {from:1, to:24, pace:1.03}, {talk:2}], {noise:.08, piano:.12});
  const used = T.run(r2.samples, r2.rate, its, {scores:[{acc:sc3.acc, all:sc3.all, runThrough:true}]});
  assert.equal(used.wholes[0].ok, true, JSON.stringify(used.wholes));
  for (const x of used.results) {
    const n = Number(x.id.match(/\d+/)[0]), c = x.candidates[0];
    assert.equal(c.by, 'whole'); assert.ok(Math.abs(c.coreStart - r2.truth[n][0].start) <= 1, x.id + ': ' + c.coreStart + ' vs ' + r2.truth[n][0].start);
  }
});
test('peak chroma: a frame of noise with a tone in it keeps the tone and drops the floor', () => {
  const rate = 8000, n = rate * 3, x = new Float32Array(n);
  let seed = 3; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) - .5;
  for (let i = 0; i < n; i++) x[i] = .5 * rnd() + .08 * Math.sin(2 * Math.PI * 392 * i / rate); // G4 under loud noise
  const plain = T.chroma(x, rate), peaks = T.chroma(x, rate, {peaks:true});
  const share = f => { let g = 0, all = 0; for (let j = 0; j < f.n; j++) { g += f.chroma[j * 12 + 7]; for (let p = 0; p < 12; p++) all += f.chroma[j * 12 + p]; } return g / all; };
  assert.ok(share(peaks) > .4 && share(peaks) > share(plain) * 2, JSON.stringify({plain:share(plain), peaks:share(peaks)}));
});

// Owner 2026-12-09: "노래가 어디부터 시작인지 측정해야지", "잘릴수도 있는거고". With the score's sung part, the run-through
// is aligned by the voice's exact pitch, free at both ends: the singing may start anywhere (talk before it, or a
// recording cut in the middle of the song) and stop anywhere. A song that repeats itself, as above.
test('the sung melody in order: a run-through (any key) puts every measure within 0.5 s; a recording cut in the middle places only what is in it; a lesson that stops is not taken for a run-through unless the person says so', () => {
  const s = F.song({measures:24, seed:11});
  for (let i = 0; i < 8; i++) s.measures[8 + i] = JSON.parse(JSON.stringify(s.measures[i]));
  s.measures[23] = JSON.parse(JSON.stringify(s.measures[0]));
  const inp = F.inputs(F.xml(s, {bpm:96})), [voice, piano] = inp.parts, tl = parts => A.timeline({parts, seq:inp.seq, order:inp.order});
  const sc = {inp, voice, piano, acc:tl([piano]), all:tl([voice, piano]), mel:tl([voice])};
  const mk = (id, a, b = a) => ({...L.item(sc, id, a, b), ords:{from:a - 1, to:b - 1}, score:0});
  const its = [mk('m1', 1), mk('m9', 9), mk('m3-4', 3, 4), mk('m12', 12), mk('m19-20', 19, 20), mk('m24', 24)];
  const scores = (extra = {}) => [{acc:sc.acc, all:sc.all, mel:sc.mel, ...extra}];
  for (const [plan, opt] of [[[{talk:5}, {from:1, to:24, pace:1.08}, {talk:6}], {}], [[{talk:2}, {from:1, to:24, pace:.95}, {talk:3}], {shift:3}],
    [[{talk:2}, {from:1, to:24, pace:1.03}, {talk:2}], {noise:.08, piano:.12}]]) {
    const r = L.lesson(sc, plan, opt), out = T.run(r.samples, r.rate, its, {scores:scores()});
    assert.equal(out.wholes[0].ok, true, JSON.stringify(out.wholes));
    assert.equal(out.wholes[0].stats.by, 'melody'); assert.equal(out.wholes[0].stats.key, opt.shift || 0);
    for (const x of out.results) {
      const n = Number(x.id.match(/\d+/)[0]), t = r.truth[n][0], c = x.candidates[0];
      assert.equal(c.by, 'whole', x.id); assert.equal(x.candidates.length, 1, x.id);
      assert.ok(Math.abs(c.coreStart - t.start) <= LIMIT, x.id + ': ' + c.coreStart + ' vs ' + t.start);
    }
  }
  // Cut: the recording holds measures 9–20 only (talk before it). Those are placed; 1, 3–4 and 24 are not in it.
  const cut = L.lesson(sc, [{talk:3}, {from:9, to:20, pace:1.05}, {talk:2}]);
  const c1 = T.run(cut.samples, cut.rate, its, {scores:scores({runThrough:true})});
  assert.equal(c1.wholes[0].ok, true, JSON.stringify(c1.wholes));
  for (const id of ['m9', 'm12', 'm19-20']) {
    const n = Number(id.match(/\d+/)[0]), c = c1.results.find(x => x.id === id).candidates[0];
    assert.equal(c.by, 'whole', id); assert.ok(Math.abs(c.coreStart - cut.truth[n][0].start) <= LIMIT, id + ': ' + c.coreStart + ' vs ' + cut.truth[n][0].start);
  }
  for (const id of ['m1', 'm3-4', 'm24']) { const x = c1.results.find(y => y.id === id); assert.equal(x.candidates.length, 0, id + ' is not in the recording: no guess elsewhere'); assert.equal(x.why, 'outside', id); }
  // Stops, restarts, a phrase again and again: not used by itself …
  const stops = L.lesson(sc, [{talk:4}, {from:1, to:8}, {talk:6}, {from:5, to:8}, {talk:6}, {from:5, to:8}, {talk:5}, {from:9, to:16}, {talk:4}]);
  const auto = T.run(stops.samples, stops.rate, its, {scores:scores()});
  assert.equal(auto.wholes[0].ok, false, JSON.stringify(auto.wholes));
  assert.ok(auto.results.every(x => x.candidates.every(c => c.by !== 'whole')));
});
test('salience: a sung tone is its own pitch, not a 4th or a semitone off', () => {
  const rate = 8000, n = rate * 2, x = new Float32Array(n);
  for (let i = 0; i < n; i++) { const p = 2 * Math.PI * 293.66 * i / rate; x[i] = .3 * (Math.sin(p) + .6 * Math.sin(2 * p) + .45 * Math.sin(3 * p) + .25 * Math.sin(4 * p)); } // D4
  const sal = T.salience(x, rate), N = 41, at = m => { let v = 0; for (let j = 2; j < sal.n - 2; j++) v += sal.z[j * N + m - 48]; return v / (sal.n - 4); };
  for (const m of [61, 63, 57, 55, 50]) assert.ok(at(62) > at(m) + 1, m + ': ' + at(m) + ' vs ' + at(62));
});
test('the song\'s MR (synced): a lesson over it places every 디렉션 each time it was played, also with the MR turned up; measures it never played are not guessed; a part the MR has twice note for note is offered unsure', () => {
  const S = require('../app/score-sync-model.js');
  const sc5 = L.score({seed:5}), seq = sc5.inp.seq;
  const run = (M, rec, dirs) => {
    const B = S.build(seq, M.anchors);
    const its = dirs.map(([a, b]) => ({...L.item(sc5, a + '-' + b, a, b), ords:{from:a - 1, to:b - 1}, score:0, mr:T.mrRanges(B, seq, {from:a - 1, to:b - 1}, M.seconds)}));
    return T.run(rec.samples, rec.rate, its, {scores:[{acc:sc5.acc, all:sc5.all, mr:{samples:M.samples, sampleRate:M.rate}}]});
  };
  const M = L.mr(sc5), PLAN = [{talk:6}, {from:5, to:10}, {talk:8}, {from:5, to:8}, {talk:5}, {from:13, to:16}, {talk:4}];
  const DIRS = [[5, 6], [7, 8], [9, 10], [13, 14], [2, 3]];
  for (const [rec, key] of [[L.overMr(sc5, M, PLAN), 0], [L.overMr(sc5, M, PLAN, {played:L.mr(sc5, {shift:2})}), 2]]) {
    const out = run(M, rec, DIRS);
    assert.equal(out.mrs[0].key, key, 'the MR heard ' + key + ' semitones up');
    for (const [a, b] of DIRS.slice(0, 4)) {
      const r = out.results.find(x => x.id === a + '-' + b), times = rec.truth[a].map(x => x.start);
      assert.equal(r.by, 'mr', a + '–' + b);
      assert.equal(r.candidates.length, times.length, a + '–' + b + ': once for every time it was played');
      r.candidates.forEach((c, i) => {
        assert.equal(c.by, 'mr'); assert.equal(c.good, true);
        assert.ok(Math.abs(c.coreStart - times[i]) <= .3, a + '–' + b + ': ' + c.coreStart + ' vs ' + times[i]);
        const end = rec.truth[b].find(x => x.end > times[i]).end;
        assert.ok(Math.abs(c.coreEnd - end) <= 1.2, a + '–' + b + ' end: ' + c.coreEnd + ' vs ' + end);
      });
    }
    // 2–3 never played: no guess from the other searches inside the places the MR played other measures.
    const miss = out.results.find(x => x.id === '2-3');
    assert.deepEqual(miss.candidates, [], JSON.stringify(miss.candidates));
  }
  // Measures 1–4 copied onto 9–12 in the MR; the lesson plays only 9–12: both places fit, neither is called sure.
  const Mc = L.mr(sc5, {copy:[1, 4, 9]}), rc = L.overMr(sc5, Mc, [{talk:5}, {from:9, to:12}, {talk:6}, {from:5, to:6}, {talk:4}]);
  const oc = run(Mc, rc, [[9, 10], [1, 2], [5, 6]]);
  const r9 = oc.results.find(x => x.id === '9-10'), r1 = oc.results.find(x => x.id === '1-2'), r5 = oc.results.find(x => x.id === '5-6');
  assert.equal(r9.status, 'check'); assert.ok(r9.candidates.every(c => !c.good && c.confidence < T.GOOD));
  assert.ok(Math.abs(r9.candidates[0].coreStart - rc.truth[9][0].start) <= .5, r9.candidates[0].coreStart + ' vs ' + rc.truth[9][0].start);
  assert.equal(r1.status, 'check', 'the same sound is measures 1–2 as well: unsure');
  assert.equal(r5.status, 'good'); assert.ok(Math.abs(r5.candidates[0].coreStart - rc.truth[5][0].start) <= .3);
});
test('the song\'s MR: no MR in the recording → nothing from it and the searches run as before; measures after the last synced one go on at its pace inside the MR', () => {
  const S = require('../app/score-sync-model.js');
  const sc5 = L.score({seed:5}), seq = sc5.inp.seq, M = L.mr(sc5);
  // The singer and a piano of their own (no MR): the MR finds no stretch, the per-디렉션 search still answers.
  const rec = L.lesson(sc5, [{talk:4}, {from:3, to:8, pace:1.1}, {talk:4}]);
  const B = S.build(seq, M.anchors);
  const its = [[3, 4], [6, 7]].map(([a, b]) => ({...L.item(sc5, a + '-' + b, a, b), ords:{from:a - 1, to:b - 1}, score:0, mr:T.mrRanges(B, seq, {from:a - 1, to:b - 1}, M.seconds)}));
  const out = T.run(rec.samples, rec.rate, its, {scores:[{acc:sc5.acc, all:sc5.all, mr:{samples:M.samples, sampleRate:M.rate}}]});
  assert.equal(out.mrs[0].stretches.length, 0, JSON.stringify(out.mrs));
  for (const r of out.results) { assert.notEqual(r.by, 'mr'); assert.ok(r.candidates.length, r.id); assert.ok(Math.abs(r.candidates[0].coreStart - rec.truth[Number(r.id.split('-')[0])][0].start) <= LIMIT, r.id); }
  // A sync tapped only to measure 12 of 16: measures 13–14 at measure 12's pace, soft; past the MR's end: none.
  const part = S.build(seq, M.anchors.slice(0, 12));
  const r13 = T.mrRanges(part, seq, {from:12, to:13}, M.seconds);
  assert.equal(r13.length, 1); assert.equal(r13[0].soft, true);
  assert.ok(Math.abs(r13[0].start - M.at(13)) < .05 && Math.abs(r13[0].end - M.at(15)) < .05, JSON.stringify(r13));
  assert.deepEqual(T.mrRanges(part, seq, {from:15, to:15}, M.at(14)), []);
  assert.deepEqual(T.mrRanges(null, seq, {from:1, to:2}), []);
});
