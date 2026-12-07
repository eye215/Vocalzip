// Fixtures for 마디와 MR 자동으로 맞추기 (app/score-autosync-model.js): an invented score written as MusicXML (a melody and
// a piano part with chords, optional repeats, endings and a tempo mark) and a synthetic MR rendered from its notes
// (additive tones with overtones, any tempo curve, key, intro, fade-out or extra ending). No real music is used.
'use strict';
const {parseXml} = require('./score-song.cjs');

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const STEPS = [['C', 0], ['C', 1], ['D', 0], ['D', 1], ['E', 0], ['F', 0], ['F', 1], ['G', 0], ['G', 1], ['A', 0], ['A', 1], ['B', 0]];
const pitch = midi => { const [step, alter] = STEPS[((midi % 12) + 12) % 12]; return '<pitch><step>' + step + '</step>' + (alter ? '<alter>1</alter>' : '') + '<octave>' + (Math.floor(midi / 12) - 1) + '</octave></pitch>'; };
const TYPE = {4:'whole', 2:'half', 1:'quarter', .5:'eighth', 3:'half', 1.5:'quarter'};
const SCALE = [0, 2, 4, 5, 7, 9, 11];
// Chords as MIDI (bass, then three notes): I vi IV V iii ii bVII… a varied progression, not a four-chord loop.
const CHORDS = [[36, 48, 52, 55], [45, 45, 48, 52], [41, 48, 53, 57], [43, 47, 50, 55], [40, 47, 52, 55], [38, 50, 53, 57], [46, 50, 53, 58], [44, 48, 51, 56], [42, 50, 54, 57], [39, 51, 55, 58]];

/** An invented song of `measures` bars of 4/4: {measures:[{melody:[[midi|null, beats]], chords:[chord, chord]}]}. */
function song({measures = 16, seed = 5} = {}) {
  const r = rng(seed), out = [];
  let degree = 9;
  const midiOf = d => 60 + 12 * Math.floor(d / 7) + SCALE[((d % 7) + 7) % 7] - 12;
  for (let m = 0; m < measures; m++) {
    const melody = []; let left = 4;
    while (left > 0) {
      const opts = [1, 1, .5, 2, 1.5].filter(d => d <= left);
      let d = opts[Math.floor(r() * opts.length)];
      if (d === 1.5 && left - 1.5 < .5) d = 1;
      degree = Math.max(5, Math.min(16, degree + [-2, -1, 1, 2, 3, -3, 0][Math.floor(r() * 7)]));
      melody.push([r() < .08 ? null : midiOf(degree) + 12, d]); left -= d;
      if (d === .5 && left >= .5) { degree += r() < .5 ? 1 : -1; melody.push([midiOf(degree) + 12, .5]); left -= .5; }
    }
    out.push({melody, chords:[CHORDS[Math.floor(r() * CHORDS.length)], CHORDS[Math.floor(r() * CHORDS.length)]]});
  }
  return {measures:out};
}
/** MusicXML (partwise) of a song. repeats: [{from, to, endings?:[[firstEndingFrom, firstEndingTo]]}] in measure numbers
 * (1-based); bpm: a <sound tempo> on the first measure (none: the default 100). */
function xml(s, {bpm = 96, repeats = []} = {}) {
  const n = s.measures.length;
  const bar = (i, part) => {
    const no = i + 1, rep = repeats.find(r => r.from === no || r.to === no || r.ending && (r.ending[0] === no || r.ending[1] === no || r.ending[1] + 1 === no));
    let head = '', tail = '';
    if (rep && rep.from === no) head += '<barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>';
    if (rep?.ending && rep.ending[0] === no) head += '<barline location="left"><ending number="1" type="start"/></barline>';
    if (rep?.ending && rep.ending[1] + 1 === no) head += '<barline location="left"><ending number="2" type="start"/></barline>';
    if (rep?.ending && rep.ending[1] + 1 === no) tail += '<barline location="right"><ending number="2" type="discontinue"/></barline>';
    if (rep && rep.to === no) tail += '<barline location="right">' + (rep.ending ? '<ending number="1" type="stop"/>' : '') + '<bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>';
    const attrs = i ? '' : '<attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time>' + (part === 'P2' ? '<staves>1</staves><clef><sign>F</sign><line>4</line></clef>' : '<clef><sign>G</sign><line>2</line></clef>') + '</attributes>' +
      (part === 'P1' && bpm ? '<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>' + bpm + '</per-minute></metronome></direction-type><sound tempo="' + bpm + '"/></direction>' : '');
    let notes = '';
    if (part === 'P1') for (const [m, d] of s.measures[i].melody) notes += '<note>' + (m == null ? '<rest/>' : pitch(m)) + '<duration>' + d * 2 + '</duration><voice>1</voice><type>' + (TYPE[d] || 'quarter') + '</type>' + (d === 3 || d === 1.5 ? '<dot/>' : '') + '</note>';
    else for (const c of s.measures[i].chords) c.forEach((m, k) => { notes += '<note>' + (k ? '<chord/>' : '') + pitch(m) + '<duration>4</duration><voice>1</voice><type>half</type></note>'; });
    return '<measure number="' + no + '">' + head + attrs + notes + tail + '</measure>';
  };
  const part = id => '<part id="' + id + '">' + Array.from({length:n}, (_, i) => bar(i, id)).join('') + '</part>';
  return '<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Voice</part-name></score-part><score-part id="P2"><part-name>Piano</part-name></score-part></part-list>' + part('P1') + part('P2') + '</score-partwise>';
}
/** The model's inputs from MusicXML text: {doc, parts, seq, marks, order, timeline}. seq is one box per measure. */
function inputs(text, A = require('../../app/score-autosync-model.js'), N = require('../../app/score-notes-model.js')) {
  const doc = parseXml(text);
  const ids = [...text.matchAll(/<score-part id="([^"]+)"/g)].map(m => m[1]);
  const parts = ids.map(id => N.extract(doc, id, {mode:'all'}));
  const seq = parts[0].measures.map((m, i) => ({ord:i, index:i, number:m.no, beats:m.beats, page:1, system:Math.floor(i / 4), first:i % 4 === 0}));
  const marks = A.form(doc), order = A.playOrder(seq, marks);
  return {doc, parts, seq, marks, order, timeline:A.timeline({parts, seq, order})};
}
/** Renders the timeline's notes as an MR. warp(scoreSec) → MR seconds (default: as written, shifted by `intro`);
 * shift: semitones; intro: seconds of drums/clicks before; tail: seconds after (an extra ending: held chord);
 * fade: seconds of fade-out at the end of the music. Returns {samples, rate, truth: [MR second of every play step]}. */
function render(tl, {rate = 11025, warp = null, shift = 0, intro = 0, tail = 1, fade = 0, seed = 3, notes = null, noise = .01} = {}) {
  const w = warp || (t => t), r = rng(seed);
  const at = t => intro + w(t), end = at(tl.length) + tail, n = Math.ceil(end * rate), x = new Float32Array(n);
  const list = notes || tl.notes;
  for (const nt of list) {
    const a = at(nt.t), b = at(nt.t + nt.d), f = 440 * 2 ** ((nt.midi + shift - 69) / 12), amp = nt.midi >= 60 ? .22 : .16;
    const i0 = Math.max(0, Math.floor(a * rate)), i1 = Math.min(n, Math.ceil((b + .05) * rate));
    for (let i = i0; i < i1; i++) {
      const t = i / rate - a, env = Math.min(1, t / .01) * (.55 + .45 * Math.exp(-t / .3)) * Math.min(1, Math.max(0, (b + .05 - i / rate) / .05));
      let v = 0; for (let h = 1; h <= 4; h++) v += Math.sin(2 * Math.PI * f * h * t) / (h * h);
      x[i] += amp * env * v;
    }
  }
  // The intro: a count-in of clicks (noise bursts) on the beat; the tail: the last chord held longer.
  for (let b = 0; b * .6 < intro; b++) { const s = Math.round(b * .6 * rate); for (let i = 0; i < 400 && s + i < n; i++) x[s + i] += (r() * 2 - 1) * .4 * Math.exp(-i / 80); }
  if (tail > 1) { const last = list.filter(nt => nt.t + nt.d >= tl.length - .01); const a = at(tl.length); for (const nt of last) { const f = 440 * 2 ** ((nt.midi + shift - 69) / 12); for (let i = Math.floor(a * rate); i < n; i++) { const t = i / rate - a; x[i] += .12 * Math.sin(2 * Math.PI * f * t) * Math.exp(-t / 2); } } }
  if (fade > 0) { const e = at(tl.length), s = e - fade; for (let i = Math.max(0, Math.floor(s * rate)); i < n; i++) x[i] *= Math.max(0, 1 - (i / rate - s) / fade); }
  for (let i = 0; i < n; i++) x[i] += (r() * 2 - 1) * noise;
  return {samples:x, rate, truth:tl.steps.map(s => at(s.t0))};
}
/** 16-bit PCM WAV bytes of mono samples. */
function wav(samples, rate) {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(samples.length * 2, 40);
  let peak = 0; for (const v of samples) peak = Math.max(peak, Math.abs(v));
  const k = peak > .95 ? .95 / peak : 1;
  for (let i = 0; i < samples.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i] * k)) * 32767), 44 + i * 2);
  return b;
}
module.exports = {song, xml, inputs, render, wav, rng};
