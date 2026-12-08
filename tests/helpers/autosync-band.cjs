// Realistic fixtures for 마디와 MR 자동으로 맞추기 (bug of 2026-12-08: every real MR was called "잘 맞지 않아요").
// A voice + piano song score (the owner's case) on a repeated pop progression, and an MR that is the accompaniment
// only, played by other instruments (pad, strummed chords, bass with its own timbre), with a drum kit, echo, noise,
// a light tempo drift and an intro that is not in the score. Also: the same score with OMR-like errors, a lead sheet
// with chord symbols, and a different song for the MR. Everything is invented and synthesized: no real music.
'use strict';
const {parseXml} = require('./score-song.cjs');

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const STEPS = [['C', 0], ['C', 1], ['D', 0], ['E', -1], ['E', 0], ['F', 0], ['F', 1], ['G', 0], ['A', -1], ['A', 0], ['B', -1], ['B', 0]];
const pitch = midi => { const [step, alter] = STEPS[((midi % 12) + 12) % 12]; return '<pitch><step>' + step + '</step>' + (alter ? '<alter>' + alter + '</alter>' : '') + '<octave>' + (Math.floor(midi / 12) - 1) + '</octave></pitch>'; };
const TYPE = {4:'whole', 3:'half', 2:'half', 1.5:'quarter', 1:'quarter', .5:'eighth'};
const SCALE = [0, 2, 4, 5, 7, 9, 11];
// Chords by scale degree (0 = I): [root pc in the key, quality].
const DEG = {I:[0, 'major'], ii:[2, 'minor'], iii:[4, 'minor'], IV:[5, 'major'], V:[7, 'major'], vi:[9, 'minor'], V7:[7, 'dominant'], bVII:[10, 'major']};
const QUALITY = {major:[0, 4, 7], minor:[0, 3, 7], dominant:[0, 4, 7, 10]};
const KIND_TEXT = {major:'', minor:'m', dominant:'7'};

/** A song of `measures` bars of 4/4 in `key` (0 = C): sections of 8 bars on `verse` / `chorus` progressions (one chord
 * a bar, the pop way: the same four chords again and again). Returns {key, bpm, measures:[{chord:[rootPc, quality],
 * melody:[[midi|null, beats]], rh:[[[midis], beats]], lh:[[midi, beats]]}]}. */
function popSong({measures = 40, seed = 1, key = 0, verse = ['I', 'V', 'vi', 'IV'], chorus = ['IV', 'V', 'iii', 'vi'], bpm = 92} = {}) {
  const r = rng(seed), out = [];
  let deg = 2;
  for (let m = 0; m < measures; m++) {
    const section = Math.floor(m / 8) % 2 ? chorus : verse, name = section[m % section.length], [root, quality] = DEG[name];
    const pcs = QUALITY[quality].map(i => (key + root + i) % 12);
    // Melody: quarters and eighths, mostly on chord tones, a rest now and then, a long note at a phrase end.
    const melody = []; let left = 4;
    while (left > 0) {
      let d = m % 4 === 3 && left === 4 ? 2 : [1, 1, .5, 1.5, 2][Math.floor(r() * 5)];
      if (d > left) d = left; if (d === 1.5 && left - 1.5 < .5) d = 1;
      deg = Math.max(0, Math.min(11, deg + [-1, 1, 0, 2, -2][Math.floor(r() * 5)]));
      let midi = 60 + key + 12 * Math.floor(deg / 7) + SCALE[deg % 7];
      if (r() < .6) { const near = pcs.map(pc => midi - ((((midi - pc) % 12) + 12) % 12)).concat(pcs.map(pc => midi + ((((pc - midi) % 12) + 12) % 12))); midi = near.sort((a, b) => Math.abs(a - midi) - Math.abs(b - midi))[0]; }
      melody.push([r() < .07 ? null : midi, d]); left -= d;
      if (d === .5 && left >= .5) { melody.push([midi + (r() < .5 ? 2 : -1), .5]); left -= .5; }
    }
    // Piano right hand: block chords on 1 and 3 in the verse, eighth-note arpeggios in the chorus.
    const voicing = pcs.map(pc => 60 + ((pc - 60 % 12 + 12) % 12)).sort((a, b) => a - b);
    const rh = Math.floor(m / 8) % 2 ? Array.from({length:8}, (_, i) => [[voicing[[0, 1, 2, 1][i % 4]] + (i % 4 === 2 ? 12 : 0)], .5]) : [[voicing, 2], [voicing, 2]];
    // Left hand: the root low, then its fifth.
    const bass = 36 + ((pcs[0] - 36 % 12 + 12) % 12);
    const lh = [[bass, 2], [bass + 7, 1], [bass, 1]];
    out.push({chord:[(key + root) % 12, quality], melody, rh, lh});
  }
  return {key, bpm, measures:out};
}

/** MusicXML (partwise). layout 'voice-piano': the voice part (lyrics unless lyrics:false) and the piano part on two
 * staves; 'lead': one part, the melody with <harmony> chord symbols (harmony:false leaves them out).
 * names: [voice name, piano name] ('' for none, e.g. generic 'P1'). */
function popXml(s, {layout = 'voice-piano', names = ['Voice', 'Piano'], lyrics = true, harmony = true} = {}) {
  const attrs = (staves, clef) => '<attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time>' + (staves > 1 ? '<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef>' : clef) + '</attributes>';
  const tempo = '<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>' + s.bpm + '</per-minute></metronome></direction-type><sound tempo="' + s.bpm + '"/></direction>';
  const note = (midi, d, {chord = false, staff = 0, voice = 1, lyric = ''} = {}) => '<note>' + (chord ? '<chord/>' : '') + (midi == null ? '<rest/>' : pitch(midi)) + '<duration>' + Math.round(d * 2) + '</duration><voice>' + voice + '</voice><type>' + (TYPE[d] || 'quarter') + '</type>' + (d === 1.5 || d === 3 ? '<dot/>' : '') + (staff ? '<staff>' + staff + '</staff>' : '') + (lyric ? '<lyric><syllabic>single</syllabic><text>' + lyric + '</text></lyric>' : '') + '</note>';
  const harm = ([root, quality]) => { const [step, alter] = STEPS[root]; return '<harmony><root><root-step>' + step + '</root-step>' + (alter ? '<root-alter>' + alter + '</root-alter>' : '') + '</root><kind text="' + KIND_TEXT[quality] + '">' + quality + '</kind></harmony>'; };
  const voiceBar = (m, i, withHarmony) => (withHarmony && harmony ? harm(m.chord) : '') + m.melody.map(([midi, d]) => note(midi, d, {lyric:lyrics && midi != null ? 'la' : ''})).join('');
  const pianoBar = m => m.rh.map(([ch, d]) => ch.map((midi, k) => note(midi, d, {chord:k > 0, staff:1, voice:1})).join('')).join('') + '<backup><duration>8</duration></backup>' + m.lh.map(([midi, d]) => note(midi, d, {staff:2, voice:5})).join('');
  const part = (id, bar, head) => '<part id="' + id + '">' + s.measures.map((m, i) => '<measure number="' + (m.no ?? i + 1) + '">' + (i ? '' : head) + bar(m, i) + '</measure>').join('') + '</part>';
  const scorePart = (id, name) => '<score-part id="' + id + '"><part-name>' + name + '</part-name></score-part>';
  const G = '<clef><sign>G</sign><line>2</line></clef>';
  let list, body;
  if (layout === 'lead') { list = scorePart('P1', names[0]); body = part('P1', (m, i) => voiceBar(m, i, true), attrs(1, G) + tempo); }
  else { list = scorePart('P1', names[0]) + scorePart('P2', names[1]); body = part('P1', m => voiceBar(m, 0, false), attrs(1, G) + tempo) + part('P2', pianoBar, attrs(2)); }
  return '<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list>' + list + '</part-list>' + body + '</score-partwise>';
}

/** OMR-like damage to a song (a copy): `wrong` share of notes moved by 1–2 semitones or left out, and the measure at
 * index `drop` missing (the MR still plays it). */
function omrNoise(s, {wrong = .15, drop = 13, seed = 9} = {}) {
  const r = rng(seed), hit = () => r() < wrong;
  const bad = midi => midi == null ? null : r() < .5 ? null : midi + [-2, -1, 1, 2][Math.floor(r() * 4)];
  const measures = s.measures.map((m, i) => ({...m, no:i + 1,
    melody:m.melody.map(([midi, d]) => [hit() ? bad(midi) : midi, d]),
    rh:m.rh.map(([ch, d]) => { const kept = ch.map(x => hit() ? bad(x) : x).filter(x => x != null); return [kept.length ? kept : [ch[0]], d]; }),
    lh:m.lh.map(([midi, d]) => [hit() ? bad(midi) ?? midi : midi, d])}));
  if (drop != null) measures.splice(drop, 1);
  return {...s, measures};
}

/** The accompaniment of a song (from its own data, not the score) played by a small band, as an MR.
 * intro: seconds of drums and a held pad on the first chord before bar 1 (not in the score). drift: local tempo
 * wobble (share). scale: MR seconds per written second. Returns {samples, rate, truth: MR second of every bar}. */
function band(s, {rate = 11025, intro = 8, drift = .04, scale = 1, tail = 3, noise = .015, seed = 4, echo = true, drums = 2, fills = .08} = {}) {
  const beat = 60 / s.bpm, bar = 4 * beat, len = s.measures.length * bar;
  // Written seconds → MR seconds: a slow wobble of the tempo around `scale`, after the intro.
  const P = 47, warp = t => intro + scale * (t + drift * P / (2 * Math.PI) * (1 - Math.cos(2 * Math.PI * t / P)));
  const end = warp(len) + tail, n = Math.ceil(end * rate), x = new Float32Array(n), r = rng(seed);
  const tone = (midi, a, b, {harm = [1, .6, .45, .3, .2, .12], attack = .02, decay = 1.2, sustain = .35, amp = .1, detune = 0} = {}) => {
    const f = 440 * 2 ** ((midi - 69) / 12) * (1 + detune), i0 = Math.max(0, Math.floor(a * rate)), i1 = Math.min(n, Math.ceil((b + .12) * rate));
    for (let i = i0; i < i1; i++) {
      const t = i / rate - a, rel = Math.min(1, Math.max(0, (b + .12 - i / rate) / .12));
      const env = Math.min(1, t / attack) * (sustain + (1 - sustain) * Math.exp(-t / decay)) * rel;
      let v = 0; for (let h = 0; h < harm.length; h++) v += harm[h] * Math.sin(2 * Math.PI * f * (h + 1) * t + h);
      x[i] += amp * env * v;
    }
  };
  const chordTones = m => QUALITY[m.chord[1]].map(i => m.chord[0] + i);
  s.measures.forEach((m, k) => {
    const t0 = k * bar, A = warp(t0), B = warp(t0 + bar);
    // Pad (strings): the chord held through the bar, slow attack, in the octave below middle C and above.
    for (const pc of chordTones(m)) { tone(55 + ((pc - 55 % 12 + 12) % 12), A, B, {attack:.15, decay:3, sustain:.7, amp:.05, harm:[1, .5, .35, .25, .15]}); tone(67 + ((pc - 67 % 12 + 12) % 12), A, B, {attack:.2, decay:3, sustain:.6, amp:.025, detune:.002}); }
    // Strummed guitar on 1, 2&, 4 (a little spread across the strings).
    for (const at of [0, 1.5, 3]) chordTones(m).forEach((pc, j) => { const a = warp(t0 + at * beat) + j * .012; tone(52 + ((pc - 52 % 12 + 12) % 12), a, a + .45, {decay:.25, sustain:.1, amp:.045, harm:[1, .8, .6, .5, .35, .25, .15]}); });
    // Bass: what the left hand plays, with a plucked timbre.
    let at = 0; for (const [midi, d] of m.lh) { const a = warp(t0 + at * beat); tone(midi - 12 < 28 ? midi : midi - 12, a, warp(t0 + (at + d) * beat) - .03, {decay:.4, sustain:.3, amp:.16, harm:[1, .7, .3, .15]}); at += d; }
    // Electric piano: the right hand's notes, softly (the MR follows the piano harmony).
    at = 0; for (const [ch, d] of m.rh) { for (const midi of ch) tone(midi, warp(t0 + at * beat), warp(t0 + (at + d) * beat), {decay:.5, sustain:.2, amp:.035, harm:[1, .3, .1]}); at += d; }
  });
  // A synth playing fills of its own (scale notes that are not in the score), as arrangements do.
  if (fills) for (let b = 0; b < s.measures.length * 4; b++) if (r() < .45) { const midi = 72 + s.key + SCALE[Math.floor(r() * 7)], a = warp(b * beat + (r() < .5 ? 0 : beat / 2)); tone(midi, a, a + beat * (.4 + r()), {decay:.3, sustain:.5, amp:fills, harm:[1, .2, .5, .1, .3]}); }
  // Intro: a pad on the first chord (not in the score).
  for (const pc of chordTones(s.measures[0])) tone(55 + ((pc - 55 % 12 + 12) % 12), .3, intro - .1, {attack:.8, decay:4, sustain:.8, amp:.04, harm:[1, .5, .3]});
  // Drums from the start of the intro to the end: kick on 1 and 3, snare on 2 and 4, hi-hat on every eighth.
  const kick = a => { const i0 = Math.floor(a * rate); for (let i = 0; i < .25 * rate && i0 + i < n; i++) { const t = i / rate; x[i0 + i] += .5 * drums * Math.sin(2 * Math.PI * (50 + 80 * Math.exp(-t / .03)) * t) * Math.exp(-t / .09); } };
  const snare = a => { const i0 = Math.floor(a * rate); for (let i = 0; i < .18 * rate && i0 + i < n; i++) { const t = i / rate; x[i0 + i] += drums * (.22 * (r() * 2 - 1) + .12 * Math.sin(2 * Math.PI * 190 * t)) * Math.exp(-t / .05); } };
  let prev = 0;
  const hat = a => { const i0 = Math.floor(a * rate); for (let i = 0; i < .05 * rate && i0 + i < n; i++) { const w = r() * 2 - 1, hp = w - prev; prev = w; x[i0 + i] += .06 * drums * hp * Math.exp(-i / rate / .012); } };
  const introBeats = Math.floor(intro / beat);
  for (let b = -introBeats; b < s.measures.length * 4; b++) {
    const a = b < 0 ? intro + b * beat : warp(b * beat);
    if (a < 0) continue;
    if (b % 2 === 0) kick(a); else snare(a);
    hat(a); hat(b < 0 ? a + beat / 2 : warp((b + .5) * beat));
  }
  // A room: two echoes; then noise (tape, a hum at 60 Hz).
  if (echo) for (const [d, g] of [[.043, .3], [.089, .18]]) { const k = Math.round(d * rate); for (let i = n - 1; i >= k; i--) x[i] += g * x[i - k]; }
  for (let i = 0; i < n; i++) x[i] += (r() * 2 - 1) * noise + .01 * Math.sin(2 * Math.PI * 60 * i / rate);
  return {samples:x, rate, truth:s.measures.map((_, k) => warp(k * bar))};
}

module.exports = {popSong, popXml, omrNoise, band, parseXml, rng};
