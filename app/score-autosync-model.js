/* 마디와 MR 자동으로 맞추기 (automatic measure ↔ MR alignment): pure helpers, also loaded by the Node tests and by
 * app/score-autosync-worker.js. Nothing here touches the DOM, storage or the network: the screen (app/score-sync.js)
 * decodes the MR and reads the converted score, this file only does the arithmetic, on the device.
 *
 * The method (a standard one for audio-to-score alignment):
 *  1. The MR → a chroma vector (12 pitch classes) and an onset strength 20 times a second (FFT of a Hann window on the
 *     MR brought down to about 11 kHz; chroma from 60–2100 Hz, onsets from the rise of the log spectrum).
 *  2. The score → the same per small time step, from the parts the MR plays (scoreParts: a voice + piano score uses
 *     the piano, both staves, never the sung part; a lead sheet its chord symbols, the melody only lightly), in the
 *     order the music is played: repeats, 1st/2nd endings, D.C./D.S. al Fine/Coda are unfolded (unfold). Each note
 *     also lights its fifth and third a little, as real instruments do through their overtones. The written tempo is only
 *     a first guess; the MR's own length gives a second one.
 *  3. The 12 transpositions are ranked by the whole-song pitch-class profile; the best few are tried.
 *  4. Subsequence DTW with steps (1,1), (2,1), (1,2) (the tempo may drift between half and double, the MR may start and
 *     end anywhere: intros, count-ins, fades, an extra ending), first coarse (2 frames a second, every key and tempo
 *     guess), then fine (20 a second) only in a band of ±3 s around the coarse path — memory stays a few MB for a
 *     5-minute MR.
 *  5. Every measure gets the MR time where the path crosses its start, in the same anchor form the manual taps make
 *     ({t, m}, m = the measure box's place in VzipScoreMeasures.sequence), a confidence (how well the music matched
 *     there and whether its length fits its neighbours), and the whole an overall verdict:
 *     'good' · 'check' (some measures need a look) · 'bad' (clearly another piece: offer nothing).
 *     The verdict rests on a 맞춤 점수 (stats.score) of three checks that a song repeating the same chords cannot fool:
 *     key contrast frame by frame (the score fits the MR in the key found clearly better than in any other key), a
 *     steady pace (measures as long as their neighbours) and the match against chance. Until 2026-12-08 it compared
 *     with the measures shuffled, which a pop song's repeated chords match almost as well: real MRs were all 'bad'.
 *
 *   form(doc) · unfold(marks) · playOrder(seq, marks) · timeline({parts, seq, order}) · features(samples, rate)
 *   align(audio, timeline, {onProgress}) → {verdict, why, anchors, sure, confidence, key, scale, start, end, stats}
 *   run(samples, rate, timeline, {onProgress})  features + align, with timings */
(function (root, factory) { const api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else root.VzipScoreAutoSync = api; })(globalThis, () => {
'use strict';
const VERSION = 1;
const FPS = 20, ONSET_FPS = 100, SNAP = .25, COARSE = 2, TARGET_RATE = 11025, FMIN = 60, FMAX = 2100, BAND = 3; // seconds each side of the coarse path
const ONSET_WEIGHT = .25, ONE_SILENT = .55, SURE = .5, MIN_MUSIC = 4, BAD_BELOW = .4, GOOD_FROM = .75;
const local = el => String(el?.localName || el?.tagName || '').replace(/^.*:/, '');
const kids = (el, name) => el ? [...el.children].filter(c => !name || local(c) === name) : [];
const first = (el, name) => kids(el, name)[0] || null;
const text = (el, name) => { const x = name ? first(el, name) : el; return x ? String(x.textContent || '').trim() : ''; };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round2 = v => Math.round(v * 100) / 100;

/* ---------- the play order ---------- */
/** Repeat and jump marks of every measure in file order (all parts together): {fwd, bwd, times, ending:[numbers] when
 * an ending starts here, endStop, segno, coda, tocoda, dc, ds, fine}. Read from <barline>, <sound> and <words>. */
function form(doc) {
  const root = doc?.documentElement || doc;
  const lists = [];
  if (local(root) === 'score-partwise') for (const part of kids(root, 'part')) lists.push(kids(part, 'measure'));
  else if (local(root) === 'score-timewise') { const ms = kids(root, 'measure'), at = new Map(); for (const m of ms) for (const p of kids(m, 'part')) { const id = p.getAttribute('id') || ''; if (!at.has(id)) at.set(id, lists.push([]) - 1); lists[at.get(id)].push(p); } }
  const count = Math.max(0, ...lists.map(l => l.length));
  const marks = Array.from({length:count}, () => ({fwd:false, bwd:false, times:2, ending:null, endStop:false, segno:false, coda:false, tocoda:false, dc:false, ds:false, fine:false}));
  const sounds = el => [...kids(el, 'sound'), ...kids(el, 'direction').flatMap(d => kids(d, 'sound'))];
  for (const list of lists) list.forEach((el, i) => {
    const k = marks[i];
    for (const b of kids(el, 'barline')) {
      const r = first(b, 'repeat'), dir = r?.getAttribute('direction');
      if (dir === 'forward') k.fwd = true;
      if (dir === 'backward') { k.bwd = true; const t = Number(r.getAttribute('times')); if (t >= 2 && t <= 8) k.times = Math.round(t); }
      const e = first(b, 'ending');
      if (e) {
        const type = e.getAttribute('type');
        if (type === 'start') k.ending = String(e.getAttribute('number') || '1').split(/[\s,]+/).map(Number).filter(n => n > 0);
        if (type === 'stop' || type === 'discontinue') k.endStop = true;
      }
    }
    for (const s of sounds(el)) {
      if (s.getAttribute('segno') != null) k.segno = true;
      if (s.getAttribute('coda') != null) k.coda = true;
      if (s.getAttribute('tocoda') != null) k.tocoda = true;
      if (s.getAttribute('dacapo') === 'yes') k.dc = true;
      if (s.getAttribute('dalsegno') != null) k.ds = true;
      if (s.getAttribute('fine') != null) k.fine = true;
    }
    for (const d of kids(el, 'direction')) for (const t of kids(d, 'direction-type')) {
      if (first(t, 'segno')) k.segno = true;
      if (first(t, 'coda')) k.coda = true;
      for (const w of kids(t, 'words')) {
        const s = text(w).replace(/\s+/g, ' ');
        if (/^\s*D\.\s?C\./i.test(s) || /da capo/i.test(s)) k.dc = true;
        else if (/^\s*D\.\s?S\./i.test(s) || /dal segno/i.test(s)) k.ds = true;
        else if (/to coda/i.test(s)) k.tocoda = true;
        else if (/^\s*fine\s*$/i.test(s)) k.fine = true;
      }
    }
  });
  // A coda sign on a To Coda measure is the jump, not the target.
  for (const k of marks) if (k.coda && k.tocoda) k.coda = false;
  return marks;
}
/** File measure indexes in the order they are played. Repeats (times="n"), endings, D.C./D.S. (once, then al Fine / al
 * Coda, repeats not taken again). Bounded: never more than four times the measures. */
function unfold(marks) {
  const n = marks?.length || 0, out = [], limit = n * 4 + 64;
  let i = 0, start = 0, pass = 1, back = false, after = false;
  const stopOf = from => { for (let j = from; j < n; j++) if (marks[j].endStop) return j; return from; };
  /** After a jump only the last ending of a group is played. */
  const lastEnding = j => { const e = stopOf(j); return !(marks[e + 1]?.ending); };
  while (i < n && out.length < limit) {
    const k = marks[i];
    if (k.fwd && !back && !after) { start = i; pass = 1; }
    back = false;
    if (k.ending && (after ? !lastEnding(i) : !k.ending.includes(pass))) { i = stopOf(i) + 1; continue; }
    out.push(i);
    if (k.bwd && !after) {
      if (pass < k.times) { pass++; i = start; back = true; continue; }
      start = i + 1; pass = 1;
    }
    if (after && k.fine) break;
    if (after && k.tocoda) { const c = marks.findIndex((x, j) => j > i && x.coda); if (c > i) { i = c; continue; } }
    if (!after && (k.dc || k.ds)) {
      after = true;
      const s = k.ds ? marks.findIndex(x => x.segno) : 0;
      i = s >= 0 ? s : 0; continue;
    }
    i++;
  }
  return out;
}
/** The measure boxes (ords of `seq`) in play order: file indexes mapped onto boxes (a multi-measure rest box holds
 * several file measures, played as one step). Without marks every box once, in order. */
function playOrder(seq, marks) {
  const count = seq?.length || 0;
  if (!count) return [];
  if (!marks?.length) return seq.map((_, m) => m);
  const ordOf = f => { let lo = 0, hi = count - 1, best = -1; while (lo <= hi) { const mid = (lo + hi) >> 1; if (seq[mid].index <= f) { best = mid; lo = mid + 1; } else hi = mid - 1; } return best; };
  const out = []; let prevFile = -2;
  for (const f of unfold(marks)) {
    const m = ordOf(f);
    if (m < 0) { prevFile = f; continue; }
    if (!(out.length && out.at(-1) === m && f === prevFile + 1)) out.push(m);
    prevFile = f;
  }
  return out;
}

/* ---------- which parts an MR plays ---------- */
// An MR is the accompaniment: the sung part is not in it. In a voice + piano score (the usual case) only the piano
// (both staves) is matched; a lead sheet (one sung part) uses its chord symbols, with the melody only lightly.
const MELODY_WEIGHT = .3;
/** Parts as app/score-range-model.js lists them (type, lyrics, staves, notes) → {voice:[ids], used:[ids], lead}.
 * The voice: the parts the sung-part guess picks (every vocal-looking part); when it is unsure, the part with lyrics,
 * else, in a score of one keyboard part and one single line, that line. Never a piano or a chord part. */
function roles(list, guess = null) {
  const withNotes = (list || []).filter(p => p && p.notes > 0);
  if (!withNotes.length) return {voice:[], used:[], lead:false};
  const keys = p => p.type === 'piano' || p.type === 'chords';
  let voice = withNotes.filter(p => p.type === 'vocal').map(p => p.id);
  if (!voice.length && guess && withNotes.some(p => p.id === guess && !keys(p))) voice = [guess];
  if (!voice.length) { const sung = withNotes.filter(p => p.lyrics > 0 && !keys(p)).sort((a, b) => b.lyrics - a.lyrics); if (sung.length) voice = [sung[0].id]; }
  if (!voice.length) { const lines = withNotes.filter(p => !keys(p) && p.type !== 'instrument'); if (lines.length === 1 && withNotes.some(keys)) voice = [lines[0].id]; }
  const used = withNotes.filter(p => !voice.includes(p.id)).map(p => p.id);
  if (!used.length) return {voice, used:voice.slice(0, 1), lead:true};
  return {voice, used, lead:false};
}
const KINDS = {major:[0, 4, 7], minor:[0, 3, 7], augmented:[0, 4, 8], diminished:[0, 3, 6], dominant:[0, 4, 7, 10], 'major-seventh':[0, 4, 7, 11],
  'minor-seventh':[0, 3, 7, 10], 'diminished-seventh':[0, 3, 6, 9], 'augmented-seventh':[0, 4, 8, 10], 'half-diminished':[0, 3, 6, 10], 'major-minor':[0, 3, 7, 11],
  'major-sixth':[0, 4, 7, 9], 'minor-sixth':[0, 3, 7, 9], 'dominant-ninth':[0, 4, 7, 10, 2], 'major-ninth':[0, 4, 7, 11, 2], 'minor-ninth':[0, 3, 7, 10, 2],
  'dominant-11th':[0, 4, 7, 10, 5], 'dominant-13th':[0, 4, 7, 10, 9], 'suspended-second':[0, 2, 7], 'suspended-fourth':[0, 5, 7], power:[0, 7], pedal:[0]};
const PC = {C:0, D:2, E:4, F:5, G:7, A:9, B:11};
/** Chord symbols (<harmony>) of one part as events on the beat line of `measures` (score-notes-model extract of the same
 * part): each chord lasts to the next one, split at every bar line. [{midi, start, dur}] (root low, chord tones above). */
function harmonyEvents(doc, partId, measures) {
  const root = doc?.documentElement || doc;
  let els = [];
  if (local(root) === 'score-partwise') els = kids(kids(root, 'part').find(p => (p.getAttribute('id') || '') === partId), 'measure');
  else for (const m of kids(root, 'measure')) { const p = kids(m, 'part').find(x => (x.getAttribute('id') || '') === partId); if (p) els.push(p); }
  const chords = [];
  let divisions = 1;
  els.forEach((el, mi) => {
    const m = measures?.[mi];
    if (!m) return;
    let pos = 0, prev = 0;
    for (const node of kids(el)) {
      const name = local(node);
      if (name === 'attributes') { const d = Number(text(node, 'divisions')); if (d > 0) divisions = d; }
      else if (name === 'backup') pos = Math.max(0, pos - (Number(text(node, 'duration')) || 0));
      else if (name === 'forward') pos += Number(text(node, 'duration')) || 0;
      else if (name === 'note') { if (!first(node, 'grace')) { if (first(node, 'chord')) pos = prev; else { prev = pos; pos += Number(text(node, 'duration')) || 0; } } }
      else if (name === 'harmony') {
        const r = first(node, 'root'), step = PC[text(r, 'root-step').toUpperCase()];
        if (step == null) continue;
        const pc = (((step + Math.round(Number(text(r, 'root-alter')) || 0)) % 12) + 12) % 12;
        const kind = text(node, 'kind').toLowerCase();
        if (kind === 'none') continue;
        const tones = KINDS[kind] || (/^minor/.test(kind) ? KINDS.minor : /^dim/.test(kind) ? KINDS.diminished : /^sus/.test(kind) ? KINDS['suspended-fourth'] : KINDS.major);
        const b = first(node, 'bass'), bs = b ? PC[text(b, 'bass-step').toUpperCase()] : null;
        const bass = bs == null ? pc : (((bs + Math.round(Number(text(b, 'bass-alter')) || 0)) % 12) + 12) % 12;
        const at = m.start + Math.max(0, pos + (Number(text(node, 'offset')) || 0)) / divisions;
        chords.push({at:Math.min(at, m.start + m.beats - .01), midis:[36 + bass, ...tones.map(i => 48 + pc + i)]});
      }
    }
  });
  const last = measures?.length ? measures.at(-1).start + measures.at(-1).beats : 0, out = [];
  chords.sort((a, b) => a.at - b.at).forEach((c, i) => {
    const end = i + 1 < chords.length ? chords[i + 1].at : last;
    // One event per bar it sounds in (the timeline places notes by the bar they start in).
    for (const m of measures) {
      const a = Math.max(c.at, m.start), b = Math.min(end, m.start + m.beats);
      if (b - a > .01) for (const midi of c.midis) out.push({midi, start:a, dur:b - a});
    }
  });
  return out;
}
/** The parts to match an MR with, from a parsed MusicXML document: {parts:[extract + weight], voice, used, lead, chords
 * (chord symbols read)}. range / notes: app/score-range-model.js and app/score-notes-model.js (window or require). */
function scoreParts(doc, {range, notes}) {
  const list = range.parts(doc);
  let guess = null; try { guess = range.choose(list).pick; } catch {}
  const r = roles(list, guess);
  const parts = [];
  let chords = 0;
  for (const id of r.used) {
    let p = null; try { p = notes.extract(doc, id, {mode:'all'}); } catch { p = null; }
    if (!p) continue;
    if (r.lead) {
      const h = harmonyEvents(doc, id, p.measures);
      chords = h.length;
      if (h.length) { parts.push({...p, weight:MELODY_WEIGHT}); parts.push({...p, events:h, weight:1}); continue; }
    }
    if (p.events.length) parts.push(r.lead ? {...p, weight:1, melodyOnly:true} : {...p, weight:1});
  }
  const names = Object.fromEntries((list || []).map(p => [p.id, p.name || p.id]));
  return {parts, voice:r.voice, used:r.used, lead:r.lead, chords, names};
}

/* Chroma of one frame from its spectral peaks only (peaks: true; owner 2026-12-09, a phone recording of the singer whose
 * low half was broadband noise — the plain chroma of it was almost flat, every key alike). A bin counts when it is a
 * local maximum standing PEAK_OVER times above the frame's median magnitude in the band (the noise floor); what it
 * adds is its height above that floor. Harmonic lines (voice, piano) stay, noise and hum between them go.
 * Adds to out[o…o+11]; → the frame's energy (all bins, as the plain way, so silence is judged alike). */
const PEAK_OVER = 3;
function peakChroma(re, im, lo, hi, out, o, pcA, pcB, wA, mag, tmp) {
  let e = 0;
  for (let k = lo; k <= hi; k++) { const m = Math.sqrt(re[k] * re[k] + im[k] * im[k]); mag[k] = m; tmp[k - lo] = m; e += m * m; }
  mag[lo - 1] = 0; mag[hi + 1] = 0;
  tmp.sort();
  const floor = tmp[tmp.length >> 1] || 0, bar = floor * PEAK_OVER;
  for (let k = lo; k <= hi; k++) {
    const m = mag[k];
    if (m <= bar || m < mag[k - 1] || m < mag[k + 1]) continue;
    const v = Math.sqrt(m - floor);
    out[o + pcA[k]] += v * (.5 + .5 * wA[k]); out[o + pcB[k]] += v * (.5 - .5 * wA[k]);
  }
  return e;
}

/* ---------- the score in seconds ---------- */
function timeAt(tempo, beat) {
  const list = tempo?.length ? tempo : [{at:0, bpm:100}];
  let t = 0;
  for (let i = 0; i < list.length; i++) {
    const from = list[i].at, to = i + 1 < list.length ? list[i + 1].at : Infinity;
    if (beat <= from) break;
    t += (Math.min(beat, to) - from) * 60 / list[i].bpm;
  }
  return t;
}
/** The played music on one time line. parts: [{events, measures, tempo}] (score-notes-model extract, mode 'all');
 * seq: VzipScoreMeasures.sequence(layout); order: playOrder(seq, marks). Returns {steps:[{m, t0, t1, notes}], notes:
 * [{t, d, midi}], length} in seconds at the written tempo (default 100 when the score has none). */
function timeline({parts = [], seq = [], order} = {}) {
  const count = seq.length, play = order?.length ? order : seq.map((_, m) => m);
  const main = parts.reduce((a, p) => (p?.measures?.length || 0) > (a?.measures?.length || 0) ? p : a, null);
  const tempo = main?.tempo?.length ? main.tempo : [{at:0, bpm:100}];
  const measures = main?.measures || [];
  // Each box's place in file beats: from the converted notes when they have that measure, else the box lengths.
  const beatStart = [], beatEnd = [];
  let run = 0;
  for (let m = 0; m < count; m++) {
    const at = measures[seq[m].index], next = m + 1 < count ? measures[seq[m + 1].index] : null;
    const s = at ? at.start : run;
    const e = next ? next.start : at && m + 1 === count ? at.start + at.beats : s + (seq[m].beats || 4);
    beatStart.push(s); beatEnd.push(e > s ? e : s + (seq[m].beats || 4)); run = beatEnd[m];
  }
  const byBox = Array.from({length:count}, () => []);
  for (const p of parts) for (const e of p?.events || []) {
    const w = Number.isFinite(p?.weight) ? p.weight : 1;
    let lo = 0, hi = count - 1, m = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (beatStart[mid] <= e.start + 1e-9) { m = mid; lo = mid + 1; } else hi = mid - 1; }
    if (m >= 0 && e.start < beatEnd[m] - 1e-9) byBox[m].push(w === 1 ? e : {...e, w});
  }
  const steps = [], notes = [];
  let t = 0;
  for (const m of play) {
    if (!(m >= 0 && m < count)) continue;
    const s0 = timeAt(tempo, beatStart[m]), len = Math.max(.05, timeAt(tempo, beatEnd[m]) - s0);
    let n = 0;
    for (const e of byBox[m]) {
      const on = timeAt(tempo, e.start) - s0, off = Math.min(len, timeAt(tempo, e.start + e.dur) - s0);
      if (off > on) { notes.push(e.w == null ? {t:t + on, d:off - on, midi:e.midi} : {t:t + on, d:off - on, midi:e.midi, w:e.w}); n++; }
    }
    steps.push({m, t0:t, t1:t + len, notes:n});
    t += len;
  }
  notes.sort((a, b) => a.t - b.t);
  return {steps, notes, length:t, tempoDefault:!main?.tempo?.length, melodyOnly:parts.length > 0 && parts.every(p => p?.melodyOnly)};
}

/* ---------- the MR in frames ---------- */
function fftTables(n) {
  const rev = new Uint32Array(n), bits = Math.log2(n);
  for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); rev[i] = r; }
  const cos = new Float32Array(n / 2), sin = new Float32Array(n / 2);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = Math.sin(2 * Math.PI * i / n); }
  return {rev, cos, sin};
}
function fft(re, im, {rev, cos, sin}) {
  const n = re.length;
  for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1, step = n / size;
    for (let s = 0; s < n; s += size) for (let k = 0; k < half; k++) {
      const wr = cos[k * step], wi = -sin[k * step], a = s + k, b = a + half;
      const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
      re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
    }
  }
}
/** Mono samples → {n, fps, chroma (n×12, unit length, zero when silent), onset (0–1), silent (0/1), seconds}.
 * onProgress(0–1) now and then. */
function features(samples, sampleRate, {fps = FPS, onProgress = () => {}, peaks = false} = {}) {
  // Down to about 11 kHz by a box filter and decimation: enough for the pitch classes, a quarter of the work.
  const factor = Math.max(1, Math.round(sampleRate / TARGET_RATE)), rate = sampleRate / factor;
  let x = samples;
  if (factor > 1) {
    const out = new Float32Array(Math.floor(samples.length / factor));
    for (let i = 0, j = 0; j < out.length; j++) { let s = 0; for (let k = 0; k < factor; k++) s += samples[i++]; out[j] = s / factor; }
    x = out;
  }
  let size = 1024; while (size < rate / 2.7 && size < 4096) size <<= 1;
  const tables = fftTables(size), hop = rate / fps, n = Math.max(0, Math.floor(x.length / hop));
  const win = new Float32Array(size); for (let i = 0; i < size; i++) win[i] = .5 - .5 * Math.cos(2 * Math.PI * i / size);
  const lo = Math.max(1, Math.floor(FMIN * size / rate)), hi = Math.min(size / 2 - 1, Math.ceil(FMAX * size / rate));
  const pcA = new Uint8Array(hi + 1), pcB = new Uint8Array(hi + 1), wA = new Float32Array(hi + 1);
  for (let k = lo; k <= hi; k++) {
    const midi = 69 + 12 * Math.log2(k * rate / size / 440), near = Math.round(midi), off = midi - near;
    pcA[k] = ((near % 12) + 12) % 12; pcB[k] = (((near + (off > 0 ? 1 : -1)) % 12) + 12) % 12; wA[k] = 1 - Math.abs(off);
  }
  const chroma = new Float32Array(n * 12), onset = new Float32Array(n), energy = new Float32Array(n), silent = new Uint8Array(n);
  const mag = peaks ? new Float32Array(hi + 2) : null, tmp = peaks ? new Float32Array(hi - lo + 1) : null;
  const re = new Float32Array(size), im = new Float32Array(size);
  // Onsets from a short window (46 ms) ten times finer than the frames: the long chroma window blurs time.
  const SHORT = 512, sTables = fftTables(SHORT), sWin = new Float32Array(SHORT), sHop = rate / ONSET_FPS, sHi = Math.min(SHORT / 2 - 1, Math.ceil(4000 * SHORT / rate));
  for (let i = 0; i < SHORT; i++) sWin[i] = .5 - .5 * Math.cos(2 * Math.PI * i / SHORT);
  const fineN = Math.max(0, Math.floor(x.length / sHop)), fine = new Float32Array(fineN), prev = new Float32Array(sHi + 1), sre = new Float32Array(SHORT), sim = new Float32Array(SHORT);
  for (let j = 0; j < fineN; j++) {
    const c = Math.round(j * sHop) - SHORT / 2;
    for (let i = 0; i < SHORT; i++) { const q = c + i; sre[i] = q >= 0 && q < x.length ? x[q] * sWin[i] : 0; sim[i] = 0; }
    fft(sre, sim, sTables);
    let flux = 0;
    for (let k = 1; k <= sHi; k++) { const l = Math.log(1 + 1000 * Math.sqrt(sre[k] * sre[k] + sim[k] * sim[k]) / SHORT); if (j && l > prev[k]) flux += l - prev[k]; prev[k] = l; }
    fine[j] = flux;
    if ((j & 1023) === 0) onProgress(.3 * j / fineN);
  }
  normalizeOnset(fine, ONSET_FPS);
  const per = ONSET_FPS / fps;
  for (let j = 0; j < n; j++) { let m = 0; for (let k = Math.round((j - .5) * per); k < Math.round((j + .5) * per); k++) if (k >= 0 && k < fineN && fine[k] > m) m = fine[k]; onset[j] = m; }
  for (let j = 0; j < n; j++) {
    const c = Math.round(j * hop) - size / 2;
    for (let i = 0; i < size; i++) { const q = c + i; re[i] = q >= 0 && q < x.length ? x[q] * win[i] : 0; im[i] = 0; }
    fft(re, im, tables);
    let e = 0;
    const o = j * 12;
    if (peaks) e = peakChroma(re, im, lo, hi, chroma, o, pcA, pcB, wA, mag, tmp);
    else for (let k = lo; k <= hi; k++) {
      const m = Math.sqrt(re[k] * re[k] + im[k] * im[k]), v = Math.sqrt(m);
      e += m * m;
      chroma[o + pcA[k]] += v * (.5 + .5 * wA[k]); chroma[o + pcB[k]] += v * (.5 - .5 * wA[k]);
    }
    energy[j] = e;
    if ((j & 255) === 0) onProgress(.3 + .7 * j / n);
  }
  // Silence: far below the loud part of the file.
  const loud = percentile(energy, .95), floor = Math.max(loud * 1e-3, 1e-9);
  for (let j = 0; j < n; j++) {
    const o = j * 12;
    if (energy[j] < floor) { silent[j] = 1; chroma.fill(0, o, o + 12); continue; }
    let s = 0; for (let p = 0; p < 12; p++) s += chroma[o + p] * chroma[o + p];
    s = Math.sqrt(s) || 1; for (let p = 0; p < 12; p++) chroma[o + p] /= s;
  }
  onProgress(1);
  return {n, fps, chroma, onset, silent, fine, onsetFps:ONSET_FPS, seconds:x.length / rate};
}
function percentile(arr, q) {
  if (!arr.length) return 0;
  const s = Float32Array.from(arr).sort();
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
}
/** Onset strength minus its moving average over a second, scaled so the strong onsets are near 1. */
function normalizeOnset(onset, fps) {
  const n = onset.length, w = Math.max(1, Math.round(fps / 2)), out = new Float32Array(n);
  let sum = 0;
  const pre = new Float64Array(n + 1); for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + onset[i];
  for (let i = 0; i < n; i++) { const a = Math.max(0, i - w), b = Math.min(n, i + w + 1); out[i] = Math.max(0, onset[i] - (pre[b] - pre[a]) / (b - a)); }
  const top = percentile(out, .97) || 1;
  for (let i = 0; i < n; i++) { onset[i] = Math.min(1, out[i] / top); sum += onset[i]; }
  return sum;
}

/* ---------- the score in frames ---------- */
const OVERTONES = [[0, 1], [7, .35], [4, .15]];
/** The timeline as frames at `fps`, stretched by `scale` (MR seconds per written second), transposed by `key`. */
function scoreFrames(tl, {fps = FPS, scale = 1, key = 0, order = null} = {}) {
  const steps = order ? order.map(i => tl.steps[i]) : tl.steps;
  // `order`: the measures in another order, each with its notes (kept for experiments; the app does not use it).
  const notes = order ? [] : tl.notes;
  if (order) { let t = 0; for (const s of steps) { for (const nt of tl.notes) if (nt.t >= s.t0 && nt.t < s.t1) notes.push({t:t + nt.t - s.t0, d:Math.min(nt.d, s.t1 - nt.t), midi:nt.midi, w:nt.w}); t += s.t1 - s.t0; } }
  const length = order ? steps.reduce((a, s) => a + s.t1 - s.t0, 0) : tl.length;
  const n = Math.max(1, Math.ceil(length * scale * fps)), chroma = new Float32Array(n * 12), onset = new Float32Array(n), silent = new Uint8Array(n);
  for (const nt of notes) {
    const a = Math.floor(nt.t * scale * fps), b = Math.max(a + 1, Math.ceil((nt.t + nt.d) * scale * fps));
    const pc = (((nt.midi + key) % 12) + 12) % 12, nw = nt.w ?? 1;
    for (let j = Math.max(0, a); j < Math.min(n, b); j++) {
      // A note is strongest as it starts and settles to about half (a piano or a plucked chord does).
      const age = (j - a) / (scale * fps), w = .5 + .5 * Math.exp(-age / .8);
      for (const [d, k] of OVERTONES) chroma[j * 12 + (pc + d) % 12] += w * k * nw;
    }
    if (a >= 0 && a < n && nw >= .5) { onset[a] = 1; if (a + 1 < n) onset[a + 1] = Math.max(onset[a + 1], .5); if (a > 0) onset[a - 1] = Math.max(onset[a - 1], .3); }
  }
  for (let j = 0; j < n; j++) {
    const o = j * 12; let s = 0; for (let p = 0; p < 12; p++) s += chroma[o + p] * chroma[o + p];
    if (!(s > 0)) { silent[j] = 1; continue; }
    s = Math.sqrt(s); for (let p = 0; p < 12; p++) chroma[o + p] /= s;
  }
  return {n, fps, chroma, onset, silent, scale, key};
}
/** Averages `f` frames into one (coarse level), unit length again. */
function pool(feat, f) {
  const n = Math.max(1, Math.ceil(feat.n / f)), chroma = new Float32Array(n * 12), onset = new Float32Array(n), silent = new Uint8Array(n);
  for (let j = 0; j < n; j++) {
    let quiet = 0, count = 0;
    for (let i = j * f; i < Math.min(feat.n, (j + 1) * f); i++) {
      count++; onset[j] += feat.onset[i];
      if (feat.silent[i]) { quiet++; continue; }
      for (let p = 0; p < 12; p++) chroma[j * 12 + p] += feat.chroma[i * 12 + p];
    }
    onset[j] /= Math.max(1, count);
    let s = 0; for (let p = 0; p < 12; p++) s += chroma[j * 12 + p] ** 2;
    if (!(s > 0) || quiet * 2 > count) { silent[j] = 1; chroma.fill(0, j * 12, j * 12 + 12); continue; }
    s = Math.sqrt(s); for (let p = 0; p < 12; p++) chroma[j * 12 + p] /= s;
  }
  return {n, fps:feat.fps / f, chroma, onset, silent};
}
function costFn(S, A, onsetWeight = ONSET_WEIGHT) {
  const sc = S.chroma, ac = A.chroma, ss = S.silent, as = A.silent, so = S.onset, ao = A.onset;
  return (i, j) => {
    let c;
    if (ss[i] && as[j]) c = 0;
    else if (ss[i] || as[j]) c = ONE_SILENT;
    else { const a = i * 12, b = j * 12; let d = 0; for (let p = 0; p < 12; p++) d += sc[a + p] * ac[b + p]; c = 1 - d; }
    return c + onsetWeight * Math.abs(so[i] - ao[j]);
  };
}

/* ---------- DTW ---------- */
/** Subsequence DTW of the score (rows, all of it) in the MR (columns, any stretch), steps (1,1) (2,1) (1,2), weighted
 * so every path adds up exactly one cost per score row (comparable whatever the MR stretch). band(i) → [lo, hi]
 * columns allowed in row i (inclusive), or null for every column. Returns {cost (per row), path:[col of each row],
 * start, end} or null. */
function dtw(cost, N, M, band = null) {
  const lo = new Int32Array(N), hi = new Int32Array(N), off = new Int32Array(N + 1);
  for (let i = 0; i < N; i++) { const b = band ? band(i) : [0, M - 1]; lo[i] = clamp(b[0], 0, M - 1); hi[i] = clamp(b[1], lo[i], M - 1); off[i + 1] = off[i] + hi[i] - lo[i] + 1; }
  const D = new Float32Array(off[N]).fill(Infinity), step = new Uint8Array(off[N]);
  const at = (i, j) => i < 0 || j < lo[i] || j > hi[i] ? Infinity : D[off[i] + j - lo[i]];
  for (let i = 0; i < N; i++) for (let j = lo[i]; j <= hi[i]; j++) {
    const c = cost(i, j), k = off[i] + j - lo[i];
    if (i === 0) { D[k] = c; continue; }
    const a = at(i - 1, j - 1) + c, b = at(i - 2, j - 1) + 2 * c, d = at(i - 1, j - 2) + c;
    if (a <= b && a <= d) { D[k] = a; step[k] = 1; } else if (b <= d) { D[k] = b; step[k] = 2; } else { D[k] = d; step[k] = 3; }
  }
  let end = -1, best = Infinity;
  for (let j = lo[N - 1]; j <= hi[N - 1]; j++) { const v = at(N - 1, j); if (v < best) { best = v; end = j; } }
  if (!(best < Infinity)) return null;
  const path = new Float32Array(N).fill(NaN);
  let i = N - 1, j = end;
  while (i >= 0) {
    path[i] = j;
    if (i === 0) break;
    const s = step[off[i] + j - lo[i]];
    if (s === 1) { i--; j--; } else if (s === 2) { path[i - 1] = j - .5; i -= 2; j--; } else { i--; j -= 2; }
  }
  return {cost:best / N, path, start:path[0], end};
}
/** Linear interpolation in a path (columns per row) at a fractional row. */
function along(path, x) {
  const n = path.length;
  if (x <= 0) return path[0];
  if (x >= n - 1) return path[n - 1];
  const i = Math.floor(x), f = x - i;
  return path[i] * (1 - f) + path[i + 1] * f;
}

/** Moves t (a measure start found by the path) by at most SNAP seconds to where the MR's onsets best line up with the
 * measure's own rhythm: `offsets` are its note starts in MR seconds from the measure start. Unchanged when no shift
 * stands out. */
function refine(fine, rate, t, offsets) {
  if (!offsets.length) return t;
  const val = x => { const k = x * rate, i = Math.floor(k); if (i < 0 || i + 1 >= fine.length) return 0; const f = k - i; return Math.max(fine[i] * (1 - f) + fine[i + 1] * f, i > 0 ? fine[i - 1] * .7 : 0, i + 2 < fine.length ? fine[i + 2] * .7 : 0); };
  const steps = Math.round(SNAP * 100), score = new Float32Array(steps * 2 + 1);
  // The downbeat itself counts half, the rest of the measure's rhythm the other half.
  for (let s = -steps; s <= steps; s++) { let sum = 0; for (const o of offsets) sum += val(t + s / 100 + o); score[s + steps] = .5 * val(t + s / 100 + offsets[0]) + .5 * sum / offsets.length - .12 * Math.abs(s) / steps; }
  let best = steps; for (let i = 0; i < score.length; i++) if (score[i] > score[best]) best = i;
  if (score[best] < .3 || score[best] - score[steps] < .05) return t;
  return t + (best - steps) / 100;
}

/* ---------- alignment ---------- */
/** Pitch-class profile (the share of each class over the whole piece). */
function profile(feat) { const p = new Float64Array(12); for (let j = 0; j < feat.n; j++) if (!feat.silent[j]) for (let k = 0; k < 12; k++) p[k] += feat.chroma[j * 12 + k]; const s = Math.hypot(...p) || 1; return p.map(v => v / s); }
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function align(audio, tl, {onProgress = () => {}, keys = 4, onsets = true} = {}) {
  const t0 = Date.now(), fps = audio.fps, F = Math.round(fps / COARSE);
  const fail = (why, extra = {}) => ({version:VERSION, verdict:'bad', why, anchors:[], sure:[], confidence:0, ms:Date.now() - t0, ...extra});
  const steps = tl?.steps || [];
  if (steps.length < 2) return fail('score');
  if (!tl.notes.length) return fail('score');
  let music = 0; for (let j = 0; j < audio.n; j++) if (!audio.silent[j]) music++;
  music /= fps;
  if (music < MIN_MUSIC) return fail('short', {music});
  // Keys: the whole-song profiles say which transpositions are worth trying.
  const ap = profile(audio), sp = profile(scoreFrames(tl, {fps:COARSE, scale:1}));
  const ranked = Array.from({length:12}, (_, k) => { let d = 0; for (let p = 0; p < 12; p++) d += sp[p] * ap[(p + k) % 12]; return {k, d}; }).sort((a, b) => b.d - a.d).slice(0, keys).map(x => x.k);
  // Tempo guesses: as written, and as long as the MR's music.
  const guess = clamp(music / tl.length, .35, 3), scales = [];
  for (const s of [guess, guess * .82, guess * 1.2, 1]) if (s * tl.length <= audio.n / fps * 1.9 && !scales.some(x => Math.abs(x / s - 1) < .06)) scales.push(s);
  if (!scales.length) scales.push(Math.min(1, audio.n / fps / tl.length));
  const A = pool(audio, F);
  let best = null, tries = scales.length * ranked.length, done = 0;
  for (const scale of scales) for (const key of ranked) {
    const S = pool(scoreFrames(tl, {fps, scale, key}), F);
    if (S.n > A.n * 2 - 1) { done++; continue; }
    const r = dtw(costFn(S, A), S.n, A.n);
    if (r && (!best || r.cost < best.cost)) best = {...r, scale, key, S};
    onProgress(.1 + .5 * (++done) / tries);
  }
  if (!best) return fail('short', {music});
  const {key} = best;
  // The coarse path's own slope is a better tempo than the guess it started from (the fine band follows it).
  const span = best.end - best.start;
  const scale = span > 2 ? clamp(best.scale * (span + 1) / best.S.n, .3, 3.5) : best.scale, warp = best.scale / scale;
  onProgress(.65);
  // Fine: 20 frames a second, only near the coarse path.
  const S = scoreFrames(tl, {fps, scale, key}), R = Math.round(BAND * fps), half = (F - 1) / 2;
  const centre = i => along(best.path, ((i - half) / F) * warp) * F + half;
  const fine = dtw(costFn(S, audio), S.n, audio.n, i => { const c = Math.round(centre(i)); return [c - R, c + R]; });
  if (!fine) return fail('short', {music});
  onProgress(.9);
  // How alike unrelated moments are (random pairs): the yardstick for "matched".
  const cost = costFn(S, audio), r = rng(99991);
  let chance = 0; const draws = 3000;
  for (let d = 0; d < draws; d++) chance += cost(Math.floor(r() * S.n), Math.floor(r() * audio.n));
  chance /= draws;
  const starts = tl.notes.map(nt => nt.t);
  const startsWithNote = sec => { let lo = 0, hi = starts.length - 1; while (lo <= hi) { const mid = (lo + hi) >> 1; if (starts[mid] < sec - .02) lo = mid + 1; else hi = mid - 1; } return lo < starts.length && starts[lo] <= sec + .02; };
  const onsetsIn = st => { const out = []; for (const x of starts) { if (x >= st.t1 - .02) break; if (x >= st.t0 - .02 && (!out.length || x - st.t0 - out.at(-1) > .03)) out.push(Math.max(0, x - st.t0)); } return out; };
  /** MR seconds per written second around play step k (from the path over the measure and its neighbours). */
  const pace = k => { const a = steps[Math.max(0, k - 2)], b = steps[Math.min(steps.length - 1, k + 1)]; const d = timeOf(b.t0) - timeOf(a.t0), w = b.t0 - a.t0; return d > 0 && w > 0 ? d / w : scale; };
  const timeOf = sec => along(fine.path, sec * scale * fps) / fps;
  const anchors = [], sure = [], durs = [];
  steps.forEach((s, k) => {
    let t = Math.max(0, timeOf(s.t0));
    // The path moves in 50 ms steps and its chroma window is long: the measure's own rhythm against the MR's onsets
    // places it finer (only when the measure starts with a note).
    if (onsets && audio.fine && startsWithNote(s.t0)) t = refine(audio.fine, audio.onsetFps, t, onsetsIn(s).map(o => o * pace(k)));
    if (anchors.length && t < anchors.at(-1).t + .02) t = anchors.at(-1).t + .02;
    anchors.push({t:Math.round(t * 100) / 100, m:s.m});
  });
  for (let k = 0; k < steps.length; k++) durs.push((k + 1 < steps.length ? anchors[k + 1].t : timeOf(steps[k].t1)) - anchors[k].t);
  // Key contrast, frame by frame along the path: how much better the score fits the MR in the key found than in the
  // best other key. Repeated chords cannot fake it (every frame is compared with itself transposed), and a different
  // song does not get it (its chords fit other keys about as well).
  const contrast = (a, b) => {
    let sum = 0, cnt = 0;
    for (let i = Math.max(0, a); i < Math.min(b, S.n); i++) {
      const j = Math.round(fine.path[i]);
      if (!Number.isFinite(j) || S.silent[i] || audio.silent[j]) continue;
      const so = i * 12, ao = j * 12; let base = 0, other = -1;
      for (let r = 0; r < 12; r++) { let x = 0; for (let p = 0; p < 12; p++) x += S.chroma[so + p] * audio.chroma[ao + (p + r) % 12]; if (r) { if (x > other) other = x; } else base = x; }
      sum += base - other; cnt++;
    }
    return cnt ? sum / cnt : null;
  };
  const frameOf = sec => Math.floor(sec * scale * fps);
  const contrasts = steps.map(st => contrast(frameOf(st.t0), Math.max(frameOf(st.t0) + 1, frameOf(st.t1))));
  const keyContrast = contrast(0, S.n) ?? 0;
  // A steady pace: the share of measures as long as their neighbours say (a wrong song makes the path lurch).
  const expected = k => { const q = []; for (let x = Math.max(0, k - 4); x <= Math.min(steps.length - 1, k + 4); x++) if (x !== k) q.push(durs[x] / ((steps[x].t1 - steps[x].t0) * scale)); q.sort((x, y) => x - y); return q.length ? q[q.length >> 1] : 1; };
  const fits = steps.map((st, k) => durs[k] / ((st.t1 - st.t0) * scale * expected(k)));
  const steady = fits.filter(f => f > .75 && f < 1.33).length / fits.length;
  const goodness = 1 - fine.cost / (chance || 1);
  // 맞춤 점수 (0–1): key contrast, steadiness and the match against chance, each scaled to where a right MR lands.
  const plausible = (clamp((keyContrast + .02) / .08, 0, 1) + clamp((steady - .55) / .35, 0, 1) + clamp((goodness - .22) / .18, 0, 1)) / 3;
  steps.forEach((s, k) => {
    // How well this measure matched along the path: its own key contrast and its match against chance.
    const a = frameOf(s.t0), b = Math.max(a + 1, frameOf(s.t1));
    let sum = 0, n = 0; for (let i = a; i < Math.min(b, S.n); i++) { if (Number.isFinite(fine.path[i])) { sum += cost(i, Math.round(fine.path[i])); n++; } }
    const good = 1 - (n ? sum / n : chance) / (chance || 1), lk = contrasts[k];
    let c = lk == null ? clamp((good - .1) / .3, 0, 1) * .7 : .6 * clamp((lk + .01) / .06, 0, 1) + .4 * clamp((good - .1) / .3, 0, 1);
    // Its length against the measures around it (same pace expected).
    if (!(fits[k] > .6 && fits[k] < 1.65)) c *= .4;
    if (!s.notes) c = Math.min(c, .45); // a bar of rests: nothing to hear, its place comes from its neighbours
    sure.push(round2(c));
  });
  const confidence = round2(sure.reduce((a, b) => a + b, 0) / sure.length * clamp(plausible / .75, 0, 1));
  const low = sure.filter(c => c < SURE).length;
  // 'bad' only for what is clearly another piece (the person checks every result by ear before saving anyway);
  // plausible but unsure is 'check' with the unsure measures marked.
  let verdict = 'good', why = '';
  if (plausible < BAD_BELOW) { verdict = 'bad'; why = tl.melodyOnly ? 'melody' : 'match'; }
  else if (plausible < GOOD_FROM || low > 0) { verdict = 'check'; why = plausible < GOOD_FROM ? 'unsure' : 'some'; }
  onProgress(1);
  const stats = {score:round2(plausible), keyContrast:round2(keyContrast), steady:round2(steady), goodness:round2(goodness), cost:round2(fine.cost), chance:round2(chance), coarse:round2(best.cost), coverage:round2((fine.end - fine.start) / fps / Math.max(1, music))};
  return {version:VERSION, verdict, why, anchors:verdict === 'bad' ? [] : anchors, sure:verdict === 'bad' ? [] : sure, confidence:verdict === 'bad' ? 0 : confidence, low,
    key:key > 6 ? key - 12 : key, scale:round2(scale), start:round2(fine.start / fps), end:round2(fine.end / fps), music:round2(music), stats, ms:Date.now() - t0};
}
/** Features and alignment in one go (what the worker runs). */
function run(samples, sampleRate, tl, {onProgress = () => {}} = {}) {
  const t0 = Date.now();
  const audio = features(samples, sampleRate, {onProgress:p => onProgress(p * .45)});
  const t1 = Date.now();
  const out = align(audio, tl, {onProgress:p => onProgress(.45 + p * .55)});
  return {...out, seconds:round2(audio.seconds), timing:{features:t1 - t0, align:Date.now() - t1}};
}
/** What is stored with a saved automatic result (old code ignores it): {v, confidence}. */
const stamp = result => ({v:VERSION, confidence:clamp(Math.round((Number(result?.confidence) || 0) * 100) / 100, 0, 1)});

return {VERSION, FPS, SURE, form, unfold, playOrder, roles, harmonyEvents, scoreParts, timeline, features, peakChroma, scoreFrames, dtw, align, run, stamp, timeAt};
});
