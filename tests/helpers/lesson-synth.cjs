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
module.exports = {score, item, lesson, rng};
