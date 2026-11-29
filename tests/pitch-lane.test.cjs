// 음높이 선 (app/pitch-lane.js): the pure parts — the octave fold, the note rows and where a pitch sits among them, the mic
// level bar, the note plan of 화음 넣어 부르기 and the plain "여기를 고쳐 봐요" lines read from the per-note results the
// engines already keep (app/daily-measure-model.js scaleRound, app/daily-set-model.js holdResult). Made-up numbers only.
const test = require('node:test'), assert = require('node:assert/strict');
const PL = require('../app/pitch-lane.js'), M = require('../app/daily-measure-model.js'), D = require('../app/daily-set-model.js');

test('the octave fold: a note sung an octave (or two) away is drawn by its target; nothing heard stays nothing', () => {
  assert.equal(PL.foldTo(50.2, 62), 62.2);          // an octave under, 20 cent sharp
  assert.equal(PL.foldTo(74 - .3, 62), 62 - .3);    // an octave over, 30 cent flat
  assert.equal(PL.foldTo(86, 62), 62);              // two octaves over
  assert.equal(PL.foldTo(68, 62), 68);              // a tritone off: either octave is as near; it stays as sung
  assert.equal(PL.foldTo(null, 62), null);
  assert.equal(Math.round(PL.midiOf(440) * 100) / 100, 69);
  assert.equal(PL.midiOf(0), null);
  assert.equal(PL.signed(-32), '−32'); assert.equal(PL.signed(4.4), '+4'); assert.equal(PL.signed(0), '0');
});

test('rows: the major key (or the white keys) plus every target, lowest first; a pitch between rows sits between them', () => {
  assert.deepEqual(PL.rowsFor(60, 69).map(PL.noteName), ['C4', 'D4', 'E4', 'F4', 'G4', 'A4']);              // the scale design
  assert.deepEqual(PL.rowsFor(60, 70, {key:62}).map(PL.noteName), ['C#4', 'D4', 'E4', 'F#4', 'G4', 'A4']);   // D major (화음)
  assert.deepEqual(PL.rowsFor(60, 64, {targets:[61]}).map(PL.noteName), ['C4', 'C#4', 'D4', 'E4']);
  assert.deepEqual(PL.rowsAround(62).map(PL.noteName), ['C4', 'D4', 'E4']);   // 롱톤: the note in the middle row
  assert.deepEqual(PL.rowsAround(63).map(PL.noteName), ['D4', 'D#4', 'E4']);
  assert.deepEqual(PL.rowsAround(64).map(PL.noteName), ['D4', 'E4', 'F4']);
  const rows = PL.rowsFor(60, 69);
  assert.equal(PL.yIndex(60, rows), 0); assert.equal(PL.yIndex(64, rows), 2); assert.equal(PL.yIndex(63, rows), 1.5);
  assert.equal(PL.yIndex(64.5, rows), 2.5);            // E → F is one semitone: half a cent-step is half a row
  assert.equal(PL.yIndex(58, rows), -1);               // under the lowest row, the lowest spacing goes on
  assert.equal(PL.yIndex(71, rows), 6);
});

test('the mic pill: −60 dBFS empty, −15 dBFS full, the quiet floor of the pitch reader low on the bar', () => {
  assert.equal(PL.levelPart(0), 0); assert.equal(PL.levelPart(.001), 0);
  assert.equal(PL.levelPart(10 ** (-15 / 20)), 1); assert.equal(PL.levelPart(.5), 1);
  const floor = PL.levelPart(.004);
  assert.ok(floor > .2 && floor < .35, String(floor));
});

test('화음 (3도 위): melody 1-2-3-2-1 of the key with the last note longer, the harmony a diatonic third above each (3-4-5-4-3); keys inside the comfortable range, a semitone up', () => {
  const p = PL.harmonyPlan(62);
  assert.deepEqual(p.melody.map(n => PL.noteName(n.midi)), ['D4', 'E4', 'F#4', 'E4', 'D4']);
  assert.deepEqual(p.harmony.map(n => PL.noteName(n.midi)), ['F#4', 'G4', 'A4', 'G4', 'F#4']);  // the design picture
  assert.deepEqual(p.harmony.map(n => n.midi - n.melody), [4, 3, 3, 3, 4]);                      // major, minor, minor … thirds
  assert.deepEqual(p.harmony.map(n => n.at), [0, .8, 1.6, 2.4, 3.2]);
  assert.equal(p.harmony.at(-1).dur, 1.6); assert.equal(p.total, 4.8);
  assert.deepEqual(p.melody.map(n => n.at), p.harmony.map(n => n.at));
  const comfort = D.comfort({voiceCheck:{refNote:60, highNote:69}}), keys = PL.harmonyKeys(comfort);
  assert.deepEqual(keys, [60, 61, 62]);
  for (const k of keys) { const q = PL.harmonyPlan(k); assert.ok(Math.max(...q.harmony.map(n => n.midi)) <= comfort.high); assert.ok(Math.min(...q.melody.map(n => n.midi)) >= comfort.low); }
  assert.deepEqual(PL.harmonyKeys({low:50, high:60}), [51, 52, 53]);
  assert.deepEqual(PL.harmonyKeys(null), []);
});

/** A pitch track for a plan: every note at its midi plus cents[i] (null = silence), 0.1 s late, read every 25 ms. */
const track = (plan, cents) => { const out = []; for (let t = 0; t < plan.at(-1).at + plan.at(-1).dur; t += .025) { const i = plan.findIndex(n => t >= n.at + .1 && t < n.at + n.dur + .1); out.push({t, midi:i >= 0 && cents[i] != null ? plan[i].midi + cents[i] / 100 : null}); } return out; };

test('여기를 고쳐 봐요 · 스케일: the note most off said with its number, letter and cents; the top note held; a silent note; all right', () => {
  const plan = M.scalePlan('scale5', 60);
  const r = M.scaleRound(track(plan, [0, 5, -32, 0, 0, 0, 0, 0, 0]), plan);
  const f = PL.fixScale(r, plan);
  // −32 cent is still inside the tolerance (counted right): said as a lean, never as a miss.
  assert.deepEqual(f.lines, ['맞았지만 3번째 음(E)이 조금 낮은 편이었어요 (−32 cent)', '맨 위 음(G)은 2.8초 고르게 이었어요']);
  assert.equal(f.spot.i, 2); assert.equal(f.spot.text, '3번째 음 조금 낮음');
  const miss = PL.fixScale(M.scaleRound(track(plan, [0, 5, -80, 0, 0, 0, 0, 0, 0]), plan), plan);
  assert.equal(miss.lines[0], '3번째 음(E)이 평균 −80 cent 낮았어요'); assert.equal(miss.spot.text, '3번째 음 낮음');
  assert.ok(Math.abs(f.spot.m - (64 - .32)) < .02); assert.equal(f.spot.t, plan[2].at + plan[2].dur / 2);
  const quiet = PL.fixScale(M.scaleRound(track(plan, [0, 0, 0, null, 0, 0, 0, 0, 0]), plan), plan);
  assert.equal(quiet.lines[0], '4번째 음(F)이 잘 안 들렸어요');
  const good = PL.fixScale(M.scaleRound(track(plan, [3, -4, 2, 0, 0, 5, 0, -6, 0]), plan), plan);
  assert.deepEqual(good.lines, ['맨 위 음(G)은 2.8초 고르게 이었어요']); assert.equal(good.spot, null);
  assert.deepEqual(PL.fixScale(null, []).lines, ['소리가 들리면 여기에 고칠 곳을 알려 드려요']);
});

test('여기를 고쳐 봐요 · 화음: a harmony note sung on the melody note is named as such; a wrong one with its cents; all right', () => {
  const p = PL.harmonyPlan(60), melody = p.harmony.map(n => n.melody);
  // The third note sung on the melody (E instead of G: −300 cent).
  const slip = M.scaleRound(track(p.harmony, [0, 0, -300, 0, 0]), p.harmony);
  assert.equal(slip.right, 4); assert.equal(slip.notes[2].ok, false);
  const f = PL.fixScale(slip, p.harmony, {word:'화음', melody});
  assert.equal(f.lines[0], '3번째는 멜로디 음(E)을 따라 불렀어요 · 한 칸 위를 떠올려 봐요');
  assert.equal(f.spot.m, 64);
  const flat = PL.fixScale(M.scaleRound(track(p.harmony, [0, -70, 0, 0, 0]), p.harmony), p.harmony, {word:'화음', melody});
  assert.equal(flat.lines[0], '2번째 화음(F)이 평균 −70 cent 낮았어요');
  assert.deepEqual(PL.fixScale(M.scaleRound(track(p.harmony, [4, 0, -3, 0, 6]), p.harmony), p.harmony, {word:'화음', melody}).lines, ['모든 화음을 박자 안에서 잘 맞췄어요']);
});

test('여기를 고쳐 봐요 · 롱톤: the note with the largest wobble (sd), one not held, one leaning; all steady', () => {
  const notes = [{midi:62, ok:true, held:4, sung:4.2, cents:3, sd:4}, {midi:64, ok:true, held:4, sung:4.5, cents:-4, sd:18.2}, {midi:65, ok:false, held:1.2, sung:6, cents:-20, sd:9}];
  const f = PL.fixHold(notes, {need:4});
  assert.deepEqual(f.lines, ['E4에서 흔들림이 컸어요 (±18 cent)', 'F4에서는 4초를 한 번에 잇지 못했어요']); assert.equal(f.worst, 1);
  assert.deepEqual(PL.fixHold([{midi:62, ok:true, held:4, sung:4, cents:15, sd:3}]).lines, ['D4에서 평균 +15 cent 높았어요']);
  assert.deepEqual(PL.fixHold([{midi:62, ok:true, held:4, sung:4, cents:2, sd:3}]), {lines:['모든 음을 흔들림 없이 이었어요'], worst:-1});
  assert.equal(PL.fixHold([{midi:62, ok:false, held:0, sung:0, cents:null}]).lines[0], 'D4에서는 소리가 들리지 않았어요');
  // The worst point of a trail (folded already): the farthest reading after the first 0.3 s.
  const trail = [{t:1.2, m:63}, {t:1.3, m:62.1}, {t:1.6, m:62.15}, {t:2, m:61.8}, {t:2.2, m:null}, {t:2.4, m:62}];
  assert.deepEqual(PL.worstPoint(trail, 62), {t:2, m:61.8, cents:-20});
});

test('여기를 고쳐 봐요 · 비브라토 · 사이렌, and where a glide broke', () => {
  const lim = {minHz:M.VIBRATO.minHz, maxHz:M.VIBRATO.maxHz, extent:M.VIBRATO.extent};
  assert.equal(PL.fixVibrato([{midi:62, voiced:1, seconds:0}, {midi:66, voiced:1, seconds:3, rate:5.5, extent:30}], lim).lines[0], 'D4에서는 떨림이 보이지 않았어요 · 신호 뒤에 소리를 살짝 흔들어 봐요');
  assert.deepEqual(PL.fixVibrato([{midi:62, voiced:1, seconds:3.5, rate:5.5, extent:30}], lim).lines, ['D4에서 비브라토를 3.5초 고르게 이었어요']);
  assert.match(PL.fixVibrato([{midi:62, voiced:1, seconds:2, rate:9, extent:30}], {...lim, maxHz:7.5}).lines[0], /빨랐어요 \(1초에 9번\)/);
  assert.deepEqual(PL.fixSiren([{voiced:1, value:12, breaks:0, flips:0}, {voiced:1, value:11, breaks:1, flips:0}]).lines, ['2번째에 소리가 1번 끊겼어요 · 끊긴 곳에서 숨을 조금 더 실어 봐요', '1번째에 12반음을 끊김 없이 이었어요']);
  const trail = [{t:0, m:52}, {t:.5, m:55}, {t:1, m:58}, {t:1.1, m:null}, {t:1.4, m:null}, {t:1.7, m:59}, {t:2, m:61}];
  assert.deepEqual(PL.gapSpot(trail), {t:1.4, m:58.5, seconds:.6});
  assert.equal(PL.gapSpot(trail.filter(p => p.m != null)), null);
});
