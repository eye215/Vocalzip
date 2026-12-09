// A synthetic "lesson recording" for 디렉션 구간 찾기 (app/take-segment-model.js): an invented voice + piano score (the
// autosync fixture's song: a melody part and a piano part with chords, MusicXML) rendered as a singer (a vowel-like tone
// with vibrato) over a piano (decaying chords), the way a lesson goes: stops, a restart from a later measure, one
// phrase sung again and again, "talking" between (pitch glides and noise bursts, nobody's voice), a transposition.
// No real music, no real voice. The truth is where every measure really sounds, each time it does.
'use strict';
const F = require('./autosync-fixture.cjs');
const A = require('../../app/score-autosync-model.js');

/** The score: {inp (F.inputs), acc (timeline, piano only), all (timeline, voice + piano), voice, piano}. */
function score({measures = 16, seed = 5, bpm = 96} = {}) {
  const inp = F.inputs(F.xml(F.song({measures, seed}), {bpm}));
  const [voice, piano] = inp.parts;
  return {inp, voice, piano, acc:A.timeline({parts:[piano], seq:inp.seq, order:inp.order}), all:A.timeline({parts:[voice, piano], seq:inp.seq, order:inp.order})};
}
/** The excerpt variants of measures from–to (1-based numbers; one box per measure here). */
const TSM = require('../../app/take-segment-model.js');
function item(sc, id, from, to = from) {
  const ords = {from:from - 1, to:to - 1};
  return {id, variants:[TSM.excerpt(sc.acc, ords), TSM.excerpt(sc.all, ords)].filter(Boolean)};
}

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
/**
 * plan: [{talk:seconds} | {from, to (measure numbers, inclusive), pace (recording seconds per written second)}]
 * → {samples, rate, truth: {[measureNumber]: [{start, end}]} in recording seconds, seconds}. shift: semitones for
 * everything (the singer and the piano sing it in another key). voice / piano: loudness of each.
 */
function lesson(sc, plan, {rate = 8000, shift = 0, seed = 7, voice = .5, piano = .35, noise = .004} = {}) {
  const r = rng(seed), steps = sc.all.steps;
  let t = 0; const parts = [], truth = {};
  for (const p of plan) {
    if (p.talk) { parts.push({talk:p.talk, at:t}); t += p.talk; continue; }
    const k0 = steps.findIndex(s => s.m === p.from - 1), k1 = steps.findIndex(s => s.m === p.to - 1);
    const t0 = steps[k0].t0, t1 = steps[k1].t1, pace = p.pace || 1;
    for (let k = k0; k <= k1; k++) (truth[steps[k].m + 1] ||= []).push({start:t + (steps[k].t0 - t0) * pace, end:t + (steps[k].t1 - t0) * pace});
    parts.push({at:t, t0, t1, pace});
    t += (t1 - t0) * pace + .3;
  }
  const seconds = t + 1, n = Math.ceil(seconds * rate), x = new Float32Array(n);
  const tone = (start, dur, midi, amp, kind) => {
    const f = 440 * 2 ** ((midi + shift - 69) / 12), i0 = Math.max(0, Math.floor(start * rate)), i1 = Math.min(n, Math.ceil((start + dur + (kind === 'piano' ? .15 : .04)) * rate));
    const vib = 5.3 + r() * .6, depth = kind === 'voice' ? .012 : 0;
    let ph = 0;
    for (let i = i0; i < i1; i++) {
      const tt = i / rate - start, ff = f * (1 + depth * Math.sin(2 * Math.PI * vib * tt) * Math.min(1, tt / .25));
      ph += 2 * Math.PI * ff / rate;
      const env = kind === 'piano' ? Math.min(1, tt / .005) * (.4 + .6 * Math.exp(-tt / .4)) * Math.min(1, Math.max(0, (start + dur + .15 - i / rate) / .15))
        : Math.min(1, tt / .04) * Math.min(1, Math.max(0, (start + dur + .04 - i / rate) / .04));
      let v = 0;
      if (kind === 'voice') { v = Math.sin(ph) + .6 * Math.sin(2 * ph) + .45 * Math.sin(3 * ph) + .25 * Math.sin(4 * ph) + .12 * Math.sin(5 * ph); }
      else for (let h = 1; h <= 4; h++) v += Math.sin(h * ph) / (h * h);
      x[i] += amp * env * v;
    }
  };
  for (const p of parts) {
    if (p.talk) {
      // "Talking": syllables of a gliding pitch (110–260 Hz) with a few harmonics, and breathy noise bursts.
      let s = p.at + .3;
      while (s < p.at + p.talk - .4) {
        const d = .12 + r() * .25, f0 = 110 + r() * 150, f1 = f0 * (.8 + r() * .4), i0 = Math.floor(s * rate), i1 = Math.min(n, Math.floor((s + d) * rate));
        let ph = 0;
        for (let i = i0; i < i1; i++) { const u = (i - i0) / Math.max(1, i1 - i0), ff = f0 + (f1 - f0) * u; ph += 2 * Math.PI * ff / rate; const env = Math.sin(Math.PI * u); x[i] += .25 * env * (Math.sin(ph) + .5 * Math.sin(2 * ph) + .3 * Math.sin(3 * ph) + .3 * (r() * 2 - 1)); }
        s += d + .05 + r() * .2;
        if (r() < .25) s += .3 + r() * .5;
      }
      continue;
    }
    for (const nt of sc.voice.events ? notesOf(sc, 'voice') : []) if (nt.t >= p.t0 - 1e-6 && nt.t < p.t1 - 1e-6) tone(p.at + (nt.t - p.t0) * p.pace, Math.min(nt.d, p.t1 - nt.t) * p.pace, nt.midi, voice * .5, 'voice');
    for (const nt of notesOf(sc, 'piano')) if (nt.t >= p.t0 - 1e-6 && nt.t < p.t1 - 1e-6) tone(p.at + (nt.t - p.t0) * p.pace, Math.min(nt.d, p.t1 - nt.t) * p.pace, nt.midi, piano * .4, 'piano');
  }
  for (let i = 0; i < n; i++) x[i] += (r() * 2 - 1) * noise;
  return {samples:x, rate, truth, seconds};
}
const cache = new Map();
/** The notes of one part on the play-order time line (voice: the sung part; piano: the accompaniment). */
function notesOf(sc, which) {
  if (!cache.has(sc)) cache.set(sc, {});
  const c = cache.get(sc);
  if (!c[which]) c[which] = A.timeline({parts:[which === 'voice' ? sc.voice : sc.piano], seq:sc.inp.seq, order:sc.inp.order}).notes;
  return c[which];
}
/**
 * A synthetic MR of the score (for 구간 찾기 by the song's MR): the piano chords, an eighth-note arpeggio in a seeded
 * pattern and a click on every beat with seeded accents (an invented arrangement: additive tones and noise, no real
 * music), `intro` seconds of silence first, at the score's own pace. copy: [from, to, at] measure numbers — measures
 * from–to copied note for note onto the measures from `at` (a chorus copied in the MR). shift: semitones.
 * → {samples, rate, seconds, anchors: [{t, m}] (every measure's start in it: what a 반주 싱크 stores), at(measure)}.
 */
function mr(sc, {rate = 8000, intro = 2, shift = 0, copy = null, seed = 31} = {}) {
  const r = rng(seed), steps = sc.acc.steps, seconds = steps.at(-1).t1 + intro + 2, n = Math.ceil(seconds * rate), x = new Float32Array(n);
  const tone = (t, d, midi, amp) => {
    const f = 440 * 2 ** ((midi + shift - 69) / 12), i0 = Math.floor(t * rate), i1 = Math.min(n, Math.ceil((t + d + .1) * rate));
    let ph = 0;
    for (let i = i0; i < i1; i++) {
      const tt = i / rate - t; ph += 2 * Math.PI * f / rate;
      let v = 0; for (let h = 1; h <= 4; h++) v += Math.sin(h * ph) / (h * h);
      x[i] += amp * Math.min(1, tt / .005) * (.3 + .7 * Math.exp(-tt / .25)) * Math.min(1, Math.max(0, (t + d + .1 - i / rate) / .1)) * v;
    }
  };
  for (const nt of sc.acc.notes) tone(intro + nt.t, nt.d, nt.midi, .12);
  for (const s of steps) {
    const beat = (s.t1 - s.t0) / 4, chord = sc.acc.notes.filter(nt => nt.t >= s.t0 - 1e-6 && nt.t < s.t1 - 1e-6).map(nt => nt.midi);
    for (let k = 0; k < 8; k++) { if (r() < .25) continue; tone(intro + s.t0 + k * beat / 2, beat / 2, chord[Math.floor(r() * chord.length)] + 12 * (r() < .5 ? 1 : 2), .08); }
    for (let k = 0; k < 4; k++) { const i0 = Math.floor((intro + s.t0 + k * beat) * rate), amp = .05 + .1 * r(); for (let i = i0; i < Math.min(n, i0 + 400); i++) x[i] += amp * (r() * 2 - 1) * Math.exp(-(i - i0) / 80); }
  }
  const at = m => m > steps.length ? seconds - 2 : intro + steps.find(s => s.m === m - 1).t0;
  if (copy) { const [a, b, to] = copy; x.copyWithin(Math.floor(at(to) * rate), Math.floor(at(a) * rate), Math.floor(at(b + 1) * rate)); }
  return {samples:x, rate, seconds, at, anchors:steps.map(s => ({t:intro + s.t0, m:s.m}))};
}
/** A lesson over the MR: the singer and the talk of lesson() (no piano of its own) and, for every sung part, the MR's
 * measures from–to played under it (pace 1: the MR file as it is; `played`: the MR as the teacher's player sounded it,
 * e.g. turned up). → lesson()'s {samples, rate, truth, seconds}. */
function overMr(sc, M, plan, {played = M, level = .8, ...opts} = {}) {
  const v = lesson(sc, plan, {piano:0, ...opts}), x = v.samples.slice(), rate = v.rate;
  let t = 0;
  for (const p of plan) {
    if (p.talk) { t += p.talk; continue; }
    const a = Math.floor(played.at(p.from) * rate), b = Math.floor(played.at(p.to + 1) * rate), o = Math.floor(t * rate);
    for (let i = a; i < b && o + i - a < x.length; i++) x[o + i - a] += played.samples[i] * level;
    t += (b - a) / rate + .3;
  }
  return {...v, samples:x};
}
module.exports = {score, item, lesson, rng, mr, overMr};
