// 피아노 소리 (app/piano.js): which sample plays which note, the loudness match to the sine, the sample files on disk,
// and the scheduling on a fake Web Audio context (no browser needed: the nodes only record what they were told).
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const P = require('../app/piano.js');

test('samples: every minor third from A1 to C7, the files exist, small, licensed', () => {
  assert.equal(P.SAMPLES.length, 22);
  assert.deepEqual([P.SAMPLES[0].midi, P.SAMPLES.at(-1).midi], [33, 96]);
  assert.deepEqual(P.SAMPLES.slice(0, 5).map(s => s.file), ['A1.mp3', 'C2.mp3', 'Ds2.mp3', 'Fs2.mp3', 'A2.mp3']);
  const dir = path.join(__dirname, '..', 'sounds', 'piano');
  let total = 0;
  for (const s of P.SAMPLES) {
    const buf = fs.readFileSync(path.join(dir, s.file));
    total += buf.length;
    assert.ok(buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0 || buf.slice(0, 3).toString() === 'ID3', s.file + ' is an MP3 stream');
  }
  assert.ok(total < 1.5 * 1024 * 1024, 'total ' + total);
  const license = fs.readFileSync(path.join(dir, 'LICENSE.md'), 'utf8');
  assert.match(license, /Salamander Grand Piano/); assert.match(license, /Alexander Holm/); assert.match(license, /CC BY 3\.0/);
  assert.equal(fs.readdirSync(dir).filter(f => f.endsWith('.mp3')).length, 22);
});

test('nearest sample: at most one semitone away, shifted by playbackRate', () => {
  for (let m = 33; m <= 96; m++) {
    const {sample, rate} = P.nearest(m);
    assert.ok(Math.abs(sample.midi - m) <= 1, String(m));
    assert.ok(Math.abs(rate - 2 ** ((m - sample.midi) / 12)) < 1e-12);
  }
  assert.deepEqual([P.nearest(69).sample.file, P.nearest(69).rate], ['A4.mp3', 1]);
  assert.equal(P.nearest(70).sample.file, 'A4.mp3');
  assert.equal(P.nearest(71).sample.file, 'C5.mp3');
  assert.equal(P.nearest(20).sample.file, 'A1.mp3'); // below the range: the lowest file
});

test('loudness: a piano note at the sine level has the same RMS as that sine', () => {
  // Sine RMS = level/√2; sample RMS over the attack = 0.12 → gain = level·0.707/0.12.
  assert.ok(Math.abs(P.gainFor(.16) * 0.12 - .16 * Math.SQRT1_2) < 1e-12);
  assert.equal(P.gainFor(0), 0);
});

/* A context that records nodes and their automation. */
function fakeContext() {
  const log = [];
  const param = (owner, key) => ({value:0, setValueAtTime(v, t) { log.push([owner.kind, key, 'set', v, t]); }, linearRampToValueAtTime(v, t) { log.push([owner.kind, key, 'ramp', v, t]); }});
  const node = kind => {
    const n = {kind, listeners:{}, connect(x) { return x; }, disconnect() {}, addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
      start(t, offset) { log.push([kind, 'start', t, offset]); }, stop(t) { log.push([kind, 'stop', t]); }};
    n.gain = param(n, 'gain'); n.frequency = param(n, 'frequency'); n.playbackRate = param(n, 'playbackRate');
    return n;
  };
  return {currentTime:10, destination:{}, log, createOscillator:() => node('osc'), createGain:() => node('gain'), createBufferSource:() => node('src')};
}

test('before the files are decoded, play() makes the app sine at the same time and length (never late, never lost)', () => {
  P._reset();
  const ctx = fakeContext(), n = P.play(ctx, 69, {when:10.5, dur:1, level:.16});
  assert.equal(n.piano, false);
  assert.equal(n.frequency.value, 440);
  const starts = ctx.log.filter(x => x[1] === 'start'), stops = ctx.log.filter(x => x[1] === 'stop');
  assert.deepEqual(starts, [['osc', 'start', 10.5, undefined]]);
  assert.deepEqual(stops, [['osc', 'stop', 11.52]]);
  // The same envelope as app/daily-set-run.js and app/voice-check.js: 30 ms up, down over the last 80 ms.
  assert.deepEqual(ctx.log.filter(x => x[0] === 'gain').map(x => [x[2], x[3], +x[4].toFixed(3)]), [['set', 0, 10.5], ['ramp', .16, 10.53], ['set', .16, 11.42], ['ramp', 0, 11.5]]);
});

test('schedule(): tempoScale and transpose move every note, stop() stops them all', () => {
  P._reset();
  const ctx = fakeContext();
  const h = P.schedule(ctx, [{midi:60, t:0, dur:.5}, {midi:62, t:.5, dur:.5}], {at:.1, tempoScale:.5, transpose:2});
  const osc = ctx.log.filter(x => x[0] === 'osc' && x[1] === 'start').map(x => x[2]);
  assert.deepEqual(osc, [10.1, 11.1]);
  assert.equal(h.at, 10.1);
  h.stop();
  assert.equal(ctx.log.filter(x => x[1] === 'stop').length, 4); // 2 scheduled + 2 by stop()
});

test('wav(): 16-bit mono PCM with a correct header', async () => {
  const data = new Float32Array([0, .5, -.5, 1, -1, 2]);
  const out = P.wav({sampleRate:22050, getChannelData:() => data});
  const v = new DataView(out instanceof ArrayBuffer ? out : await out.arrayBuffer());
  assert.equal(out.type, 'audio/wav');
  assert.equal(String.fromCharCode(v.getUint8(0), v.getUint8(1), v.getUint8(2), v.getUint8(3)), 'RIFF');
  assert.equal(v.getUint32(24, true), 22050);
  assert.equal(v.getUint16(22, true), 1);
  assert.equal(v.getUint32(40, true), 12);
  assert.deepEqual([1, 2, 3, 4, 5].map(i => v.getInt16(44 + i * 2, true)), [16383, -16384, 32767, -32768, 32767]);
});
