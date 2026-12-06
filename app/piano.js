/* 피아노 소리 (window.VzipPiano): a small piano sampler on Web Audio, used for the reference notes (기준음: 보이스 체크,
 * 오늘의 연습 지속음·스케일·사이렌·화음) and the 피아노 멜로디 track of a song (app/piano-melody.js).
 * - Samples: sounds/piano/*.mp3 in the app itself (Salamander Grand Piano, Alexander Holm, CC BY 3.0 — see
 *   sounds/piano/LICENSE.md): one note every minor third from A1 to C7. A note in between is the nearest file played a
 *   semitone faster or slower (playbackRate). No CDN: the files come with the app and work offline once seen.
 * - Loaded lazily on first use (ready() / warm()). Until the files are decoded, or when they cannot be, play() makes the
 *   sine tone the app always used, with the same timing: a cue is never late and never lost.
 * - A note sounds for `dur`, then fades out over RELEASE (0.15 s). Loudness is matched roughly to the sine at the same
 *   `level` (the same RMS over the first half second).
 * - settings.toneSound: 'piano' (also when unset — the owner's default) or 'pure' (맑은 소리, the sine as before).
 *   Written only by the 설정 › 연습 row (app/piano-ui.js) on a tap.
 * Nothing here writes the user's data, and no audio made here is ever stored as a recording.
 *
 *   VzipPiano.ready()                                    → Promise<boolean> (true when the piano is decoded)
 *   VzipPiano.warm()                                     — ready() in the background when the setting is piano
 *   VzipPiano.loaded()                                   → boolean
 *   VzipPiano.usePiano()                                 → boolean: the setting says piano
 *   VzipPiano.play(ctx, midi, {when, dur, level, vel, dest}) → the source node (stop(), onended), piano or sine
 *   VzipPiano.schedule(ctx, events, {at, dest, tempoScale, transpose, level}) → {stop()}
 *   VzipPiano.render(events, {sampleRate, tempoScale, transpose, level, onProgress}) → Promise<AudioBuffer>
 *   VzipPiano.wav(audioBuffer)                           → Blob (16-bit PCM WAV)
 * events: [{midi, t, dur, vel?}] with t and dur in seconds (VzipScoreNotes.seconds() makes them from a score). */
(function (root, factory) { const api = factory(root); if (typeof module === 'object' && module.exports) module.exports = api; else root.VzipPiano = api; })(globalThis, root => {
'use strict';
const TAG = 'piano1-20261206';
const BASE = 'sounds/piano/';
const RELEASE = 0.15;
/** RMS of every sample file over its first 0.6 s (set when the files were made, sounds/piano/LICENSE.md). */
const SAMPLE_RMS = 0.12;
const NAMES = ['C', 'Cs', 'D', 'Ds', 'E', 'F', 'Fs', 'G', 'Gs', 'A', 'As', 'B'];
const LOW = 33, HIGH = 96, STEP = 3; // A1 … C7, every minor third
const SAMPLES = [];
for (let m = LOW; m <= HIGH; m += STEP) SAMPLES.push({midi:m, file:NAMES[m % 12] + (Math.floor(m / 12) - 1) + '.mp3'});
const hz = midi => 440 * 2 ** ((midi - 69) / 12);
/** Runs fn when a source node ends, without taking its onended away from the caller. */
const onEnd = (node, fn) => {
  if (typeof node.addEventListener === 'function') node.addEventListener('ended', fn);
  else { const before = node.onended; node.onended = e => { try { before?.(e); } finally { fn(e); } }; }
};

/** The sample to play a note from and how fast: {sample, rate}. Below A1 / above C7 the outermost file is shifted. */
function nearest(midi) {
  const m = Math.round(Number(midi));
  let best = SAMPLES[0];
  for (const s of SAMPLES) if (Math.abs(s.midi - m) < Math.abs(best.midi - m)) best = s;
  return {sample:best, rate:2 ** ((m - best.midi) / 12)};
}
/** Gain of a piano note for the app's sine `level` (0.16 is a reference note): the same RMS as that sine. */
const gainFor = level => Math.max(0, Number(level) || 0) * Math.SQRT1_2 / SAMPLE_RMS;

/* ---------- the setting ---------- */
const usePiano = () => { try { return root.VZ?.db?.settings?.toneSound !== 'pure'; } catch { return true; } };

/* ---------- loading ---------- */
let buffers = null, loading = null;
function decode(ctx, data) {
  return new Promise((resolve, reject) => {
    try { const p = ctx.decodeAudioData(data, resolve, reject); if (p && typeof p.then === 'function') p.then(resolve, reject); } catch (e) { reject(e); }
  });
}
/** Where the hammer is heard in a decoded file (s): the decoder may add a few ms of silence in front. */
function onsetOf(buffer) {
  const x = buffer.getChannelData(0); let peak = 0;
  for (let i = 0; i < Math.min(x.length, buffer.sampleRate); i++) peak = Math.max(peak, Math.abs(x[i]));
  let i = 0; while (i < x.length && Math.abs(x[i]) < peak * 0.05) i++;
  return Math.max(0, i / buffer.sampleRate - 0.003);
}
function ready() {
  if (buffers) return Promise.resolve(true);
  if (loading) return loading;
  const Offline = root.OfflineAudioContext || root.webkitOfflineAudioContext;
  if (!Offline || typeof root.fetch !== 'function') return Promise.resolve(false);
  loading = (async () => {
    // Decoding needs a context but no sound: an offline one works before any tap (iPhone Safari too).
    const ctx = new Offline(1, 1, 44100), out = new Map();
    await Promise.all(SAMPLES.map(async s => {
      const res = await root.fetch(BASE + s.file + '?v=' + TAG);
      if (!res.ok) throw Error('piano sample ' + s.file + ' ' + res.status);
      const buffer = await decode(ctx, await res.arrayBuffer());
      out.set(s.midi, {buffer, onset:onsetOf(buffer)});
    }));
    buffers = out;
    return true;
  })().catch(error => { loading = null; try { console.warn('VzipPiano: samples not loaded, the sine is used', error); } catch {} return false; });
  return loading;
}
const warm = () => { if (usePiano()) ready(); };

/* ---------- one note ---------- */
/** The app's sine (the same envelope as the reference notes always had): the fallback, and 맑은 소리 elsewhere. */
function sine(ctx, midi, when, dur, level, dest) {
  const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = hz(midi);
  g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(level, when + .03); g.gain.setValueAtTime(level, Math.max(when + .03, when + dur - .08)); g.gain.linearRampToValueAtTime(0, when + dur);
  o.connect(g).connect(dest); onEnd(o, () => { try { g.disconnect(); } catch {} });
  o.start(when); o.stop(when + dur + .02);
  o.piano = false;
  return o;
}
function play(ctx, midi, {when, dur = 1, level = .16, vel = 1, dest} = {}) {
  const at = Number.isFinite(when) ? when : ctx.currentTime, out = dest || ctx.destination, lv = level * (Number.isFinite(vel) ? vel : 1);
  const length = Math.max(.02, Number(dur) || 0);
  const hit = buffers && nearest(midi), b = hit && buffers.get(hit.sample.midi);
  // Not decoded yet, or a context that cannot play buffers: the sine, at the same time.
  if (!b || typeof ctx.createBufferSource !== 'function') return sine(ctx, midi, at, length, lv, out);
  let src, g;
  try {
    src = ctx.createBufferSource(); g = ctx.createGain();
    const gain = gainFor(lv);
    src.buffer = b.buffer; src.playbackRate.value = hit.rate;
    g.gain.setValueAtTime(gain, at); g.gain.setValueAtTime(gain, at + length); g.gain.linearRampToValueAtTime(0, at + length + RELEASE);
    src.connect(g).connect(out); onEnd(src, () => { try { g.disconnect(); } catch {} });
    src.start(at, b.onset); src.stop(at + length + RELEASE + .02);
  } catch {
    try { src?.disconnect(); g?.disconnect(); } catch {}
    return sine(ctx, midi, at, length, lv, out);
  }
  src.piano = true;
  return src;
}
/** Plays a list of notes on a running context, `at` seconds from now (default 0.05). */
function schedule(ctx, events, {at = .05, dest, tempoScale = 1, transpose = 0, level = .16} = {}) {
  const t0 = ctx.currentTime + at, k = tempoScale > 0 ? tempoScale : 1, nodes = new Set();
  for (const e of events || []) {
    const n = play(ctx, e.midi + transpose, {when:t0 + e.t / k, dur:e.dur / k, level, vel:e.vel, dest});
    nodes.add(n); onEnd(n, () => nodes.delete(n));
  }
  return {at:t0, stop() { for (const n of nodes) { try { n.stop(); } catch {} } nodes.clear(); }};
}

/* ---------- a whole track, off line ---------- */
async function render(events, {sampleRate = 22050, tempoScale = 1, transpose = 0, level = .16, tail = 1.2, onProgress} = {}) {
  await ready();
  const Offline = root.OfflineAudioContext || root.webkitOfflineAudioContext;
  if (!Offline) throw Error('이 브라우저에서는 피아노 소리를 만들 수 없어요.');
  const k = tempoScale > 0 ? tempoScale : 1, list = (events || []).filter(e => Number.isFinite(e.midi) && e.dur > 0);
  const end = list.reduce((n, e) => Math.max(n, (e.t + e.dur) / k), 0) + RELEASE + tail;
  const length = Math.max(1, Math.ceil(end * sampleRate));
  const ctx = new Offline(1, length, sampleRate);
  for (const e of list) play(ctx, e.midi + transpose, {when:e.t / k, dur:e.dur / k, level, vel:e.vel, dest:ctx.destination});
  if (typeof onProgress === 'function' && typeof ctx.suspend === 'function') {
    for (let i = 1; i < 10; i++) {
      try { ctx.suspend(end * i / 10).then(() => { try { onProgress(i / 10); } catch {} ctx.resume(); }); } catch { break; }
    }
  }
  const buffer = await new Promise((resolve, reject) => {
    ctx.oncomplete = e => resolve(e.renderedBuffer);
    try { const p = ctx.startRendering(); if (p && typeof p.then === 'function') p.then(resolve, reject); } catch (e) { reject(e); }
  });
  // Many notes at once (melody + 반주) can go over full scale: bring the peak back under it.
  const x = buffer.getChannelData(0); let peak = 0;
  for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > peak) peak = v; }
  if (peak > .95) { const g = .95 / peak; for (let i = 0; i < x.length; i++) x[i] *= g; }
  try { onProgress?.(1); } catch {}
  return buffer;
}
/** 16-bit PCM WAV of the first channel. */
function wav(buffer) {
  const x = buffer.getChannelData(0), n = x.length, sr = buffer.sampleRate, out = new ArrayBuffer(44 + n * 2), v = new DataView(out);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) { const s = Math.max(-1, Math.min(1, x[i])); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
  return typeof Blob === 'function' ? new Blob([out], {type:'audio/wav'}) : out;
}

return {TAG, BASE, RELEASE, SAMPLES, nearest, gainFor, usePiano, onEnd, ready, warm, loaded:() => !!buffers, play, schedule, render, wav,
  /** Test hook: forget the decoded files (the next use loads them again). */
  _reset() { buffers = null; loading = null; }};
});
