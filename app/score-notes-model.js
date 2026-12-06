/* 악보 음표 (window.VzipScoreNotes): the notes of one part of a converted score (MusicXML) as plain events, for the
 * 피아노 멜로디 track (app/piano-melody.js) and anything else that plays or follows a score (리듬 builds on it).
 * Pure: no DOM, no storage. The parsed document comes from DOMParser in the app or a tiny parser in the Node tests;
 * the part list and the sung-part guess come from app/score-range-model.js (it never picks a piano/chord part).
 *
 *   read(xml, {parse, partId, accompaniment})   → {parts, pick, ambiguous, part, accompaniment?} (see below)
 *   extract(doc, partId, {mode})                → {partId, part, events, measures, tempo, tempoDefault, beats, keySig}
 *        mode 'melody' (default): the part's main voice, a chord keeps its top note
 *        mode 'all': every staff and voice, every chord note (the piano part as 반주)
 *   seconds(score, {tempoScale})                → [{i, midi, t, dur, measure, mi, lyric?}] in seconds
 *   timeAt(score, beat, {tempoScale}) · beatAt(score, sec, {tempoScale}) · measureStart(score, no) · measureAt(score, beat)
 *
 * Events: {midi, start, dur, measure, mi, beat, lyric?}. start/dur are quarter-note beats from the first measure;
 * `measure` is the measure's number as written, `mi` its index; `beat` is where it falls in its measure, in quarter
 * beats from 1 (1 = the downbeat). Ties are merged, rests leave gaps, grace and cue notes are left out.
 * Measures: {no, mi, start, beats, timeSig}. Tempo: [{at (beat), bpm (quarter notes per minute)}] from <sound tempo> or a
 * metronome mark; with neither, [{at:0, bpm:100}] and tempoDefault:true (the screen says so).
 * keySig: the part's first key signature as written, {fifths (−7…7), mode ('major' | 'minor' | '' when not written)},
 * or null without one (added for 곡 맞춤 오늘의 연습, app/song-fit-model.js; nothing else reads it).
 * Not done in v1: repeats and D.C./D.S. are played once as written (not unfolded). A measure numbering that restarts at
 * 1 is treated as a new movement and ends the part, as app/score-range-model.js does. */
(function (root, factory) {
  const R = typeof module === 'object' && module.exports ? require('./score-range-model.js') : root.VzipScoreRange;
  const api = factory(R);
  if (typeof module === 'object' && module.exports) module.exports = api; else root.VzipScoreNotes = api;
})(globalThis, R => {
'use strict';
const STEP = {C:0, D:2, E:4, F:5, G:7, A:9, B:11};
const DEFAULT_BPM = 100;
const local = el => String(el.localName || el.tagName || '').replace(/^.*:/, '');
const kids = (el, name) => el ? [...el.children].filter(c => !name || local(c) === name) : [];
const first = (el, name) => kids(el, name)[0] || null;
const text = (el, name) => { const x = name ? first(el, name) : el; return x ? String(x.textContent || '').trim() : ''; };
const round = v => Math.round(v * 1000) / 1000;
const transposeOf = el => (Number(text(el, 'chromatic')) || 0) + 12 * (Number(text(el, 'octave-change')) || 0);
const UNIT = {whole:4, half:2, quarter:1, eighth:.5, '16th':.25, '32nd':.125};

function streamsOf(doc) {
  const root = doc?.documentElement || doc, kind = root && local(root);
  if (!root || doc.querySelector?.('parsererror') || !['score-partwise', 'score-timewise'].includes(kind)) throw Error('MusicXML 악보 형식이 아니에요.');
  const concert = !!first(first(root, 'defaults'), 'concert-score');
  const names = new Map(kids(first(root, 'part-list'), 'score-part').map(p => [p.getAttribute('id') || '', text(p, 'part-name') || text(first(p, 'score-instrument'), 'instrument-name')]));
  const streams = new Map();
  const add = (id, el, number) => { if (!streams.has(id)) streams.set(id, []); streams.get(id).push({el, number}); };
  if (kind === 'score-partwise') for (const part of kids(root, 'part')) for (const m of kids(part, 'measure')) add(part.getAttribute('id') || '', m, m.getAttribute('number'));
  else for (const m of kids(root, 'measure')) for (const part of kids(m, 'part')) add(part.getAttribute('id') || '', part, m.getAttribute('number'));
  return {concert, names, streams};
}
/** Tempo marks inside one measure element: [{pos (divisions), bpm}]. <sound tempo> wins over a metronome mark. */
function tempoMarks(el, divisionsRef) {
  const out = []; let pos = 0;
  for (const node of kids(el)) {
    const name = local(node);
    if (name === 'attributes') { const d = Number(text(node, 'divisions')); if (d > 0) divisionsRef.d = d; continue; }
    if (name === 'backup') { pos = Math.max(0, pos - (Number(text(node, 'duration')) || 0)); continue; }
    if (name === 'forward') { pos += Number(text(node, 'duration')) || 0; continue; }
    if (name === 'note') { if (!first(node, 'chord') && !first(node, 'grace')) pos += Number(text(node, 'duration')) || 0; continue; }
    if (name !== 'direction' && name !== 'sound') continue;
    const offset = name === 'direction' ? Number(text(node, 'offset')) || 0 : 0;
    const snd = name === 'sound' ? node : first(node, 'sound');
    let bpm = Number(snd?.getAttribute('tempo'));
    if (!(bpm > 0) && name === 'direction') {
      for (const type of kids(node, 'direction-type')) {
        const m = first(type, 'metronome'); if (!m) continue;
        const per = Number(text(m, 'per-minute')), unit = UNIT[text(m, 'beat-unit')] || 0;
        if (per > 0 && unit) { bpm = per * unit * (kids(m, 'beat-unit-dot').length ? 1.5 : 1); break; }
      }
    }
    if (bpm > 0) out.push({pos:pos + offset, bpm:Math.round(bpm * 100) / 100});
  }
  return out;
}

function extract(doc, partId, {mode = 'melody', maxNotes = 8000} = {}) {
  const {concert, names, streams} = streamsOf(doc);
  if (!streams.has(partId)) throw Error('악보에서 고른 파트를 찾지 못했어요.');
  const measuresEl = streams.get(partId), all = mode === 'all';
  const voiceOf = node => (text(node, 'staff') || '1') + '/' + (text(node, 'voice') || '1');
  let main = null;
  if (!all) {
    const counts = new Map();
    for (const {el} of measuresEl) for (const node of kids(el, 'note')) {
      if (first(node, 'rest') || first(node, 'grace') || first(node, 'cue') || !first(node, 'pitch')) continue;
      counts.set(voiceOf(node), (counts.get(voiceOf(node)) || 0) + 1);
    }
    main = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'en', {numeric:true}))[0]?.[0] || '1/1';
  }
  const events = [], measures = [], shift = {}, open = new Map(); // open ties: voice|midi → event
  let divisions = 1, start = 0, timeBeats = 4, timeSig = '4/4', seenHigh = false, mi = 0, keySig = null;
  const tieOf = (node, type) => kids(node, 'tie').some(t => t.getAttribute('type') === type) || kids(first(node, 'notations'), 'tied').some(t => t.getAttribute('type') === type);
  for (const {el, number} of measuresEl) {
    const n = Number(number);
    if (n === 1 && seenHigh) break; // a second movement
    if (n >= 2) seenHigh = true;
    let pos = 0, extent = 0, prevOnset = null;
    for (const node of kids(el)) {
      const name = local(node);
      if (name === 'attributes') {
        const d = Number(text(node, 'divisions')); if (d > 0) divisions = d;
        const t = first(node, 'time');
        if (t) { const b = Number(text(t, 'beats')), bt = Number(text(t, 'beat-type')); if (b > 0 && bt > 0) { timeBeats = b * 4 / bt; timeSig = b + '/' + bt; } }
        const k = first(node, 'key'), f = k ? Number(text(k, 'fifths')) : NaN;
        if (!keySig && k && text(k, 'fifths') !== '' && Number.isInteger(f) && f >= -7 && f <= 7) keySig = {fifths:f, mode:/^(major|minor)$/i.test(text(k, 'mode')) ? text(k, 'mode').toLowerCase() : ''};
        if (!concert) for (const tr of kids(node, 'transpose')) shift[tr.getAttribute('number') || ''] = transposeOf(tr);
        continue;
      }
      if (name === 'backup') { pos = Math.max(0, pos - (Number(text(node, 'duration')) || 0)); continue; }
      if (name === 'forward') { pos += Number(text(node, 'duration')) || 0; extent = Math.max(extent, pos); continue; }
      if (name !== 'note' || first(node, 'grace')) continue;
      const chord = !!first(node, 'chord'), dur = Number(text(node, 'duration')) || 0;
      const onset = chord && prevOnset != null ? prevOnset : pos;
      if (!chord) { prevOnset = pos; pos += dur; extent = Math.max(extent, pos); }
      if ((!all && voiceOf(node) !== main) || first(node, 'rest') || first(node, 'cue') || node.getAttribute('print-object') === 'no') continue;
      const pitch = first(node, 'pitch'); if (!pitch) continue;
      const step = STEP[text(pitch, 'step').toUpperCase()], octave = Number(text(pitch, 'octave'));
      if (step == null || !Number.isFinite(octave)) continue;
      const midi = (octave + 1) * 12 + step + Math.round(Number(text(pitch, 'alter')) || 0) + (shift[text(node, 'staff')] ?? shift[''] ?? 0);
      const at = round(start + onset / divisions), beats = round(Math.max(dur / divisions, .125));
      const voice = all ? voiceOf(node) : 'm';
      const last = events[events.length - 1];
      if (!all && chord && last && Math.abs(last.start - at) < 1e-6) { // the top note of a chord in the sung part
        if (midi > last.midi) { open.delete(voice + '|' + last.midi); last.midi = midi; if (tieOf(node, 'start')) open.set(voice + '|' + midi, last); }
        continue;
      }
      const tied = tieOf(node, 'stop') ? open.get(voice + '|' + midi) : null;
      if (tied && Math.abs(tied.start + tied.dur - at) < 1e-3) {
        tied.dur = round(tied.dur + beats);
        if (!tieOf(node, 'start')) open.delete(voice + '|' + midi);
        continue;
      }
      const ly = all ? null : kids(node, 'lyric').find(l => text(l, 'text'));
      const syl = ly ? text(ly, 'syllabic') : '';
      const ev = {midi, start:at, dur:beats, measure:number == null ? String(mi + 1) : String(number), mi, beat:round(1 + onset / divisions),
        ...(ly ? {lyric:(text(ly, 'text') + (syl === 'begin' || syl === 'middle' ? '-' : '')).slice(0, 16)} : {})};
      events.push(ev);
      if (tieOf(node, 'start')) open.set(voice + '|' + midi, ev); else open.delete(voice + '|' + midi);
      if (events.length >= maxNotes) break;
    }
    const length = extent > 0 ? extent / divisions : timeBeats;
    measures.push({no:number == null ? String(mi + 1) : String(number), mi, start:round(start), beats:round(length), timeSig});
    start += length; mi++;
    if (events.length >= maxNotes) break;
  }
  if (all) events.sort((a, b) => a.start - b.start || a.midi - b.midi);
  const tempo = tempoOf(streams, measures);
  return {partId, part:names.get(partId) || partId, events, measures, tempo:tempo.length ? tempo : [{at:0, bpm:DEFAULT_BPM}], tempoDefault:!tempo.length, beats:round(start), keySig};
}
/** Tempo marks from every part (a score often has them only on the top staff), placed on `measures` by index. */
function tempoOf(streams, measures) {
  const marks = new Map();
  for (const [, list] of streams) {
    const ref = {d:1};
    list.forEach(({el}, i) => {
      const m = measures[i]; const marksHere = tempoMarks(el, ref);
      if (!m) return;
      for (const t of marksHere) { const at = round(m.start + t.pos / ref.d); if (!marks.has(at)) marks.set(at, t.bpm); }
    });
  }
  const out = [...marks].sort((a, b) => a[0] - b[0]).map(([at, bpm]) => ({at, bpm}));
  const dedup = out.filter((t, i) => i === 0 || t.bpm !== out[i - 1].bpm);
  if (dedup.length && dedup[0].at > 0) dedup.unshift({at:0, bpm:dedup[0].bpm}); // the first mark also covers a pickup
  return dedup;
}

/* ---------- time ---------- */
function timeAt(score, beat, {tempoScale = 1} = {}) {
  const tempo = score.tempo?.length ? score.tempo : [{at:0, bpm:DEFAULT_BPM}], k = tempoScale > 0 ? tempoScale : 1;
  let t = 0;
  for (let i = 0; i < tempo.length; i++) {
    const from = tempo[i].at, to = i + 1 < tempo.length ? tempo[i + 1].at : Infinity;
    if (beat <= from) break;
    t += (Math.min(beat, to) - from) * 60 / tempo[i].bpm;
  }
  return t / k;
}
function beatAt(score, sec, {tempoScale = 1} = {}) {
  const tempo = score.tempo?.length ? score.tempo : [{at:0, bpm:DEFAULT_BPM}], k = tempoScale > 0 ? tempoScale : 1;
  let left = Math.max(0, sec * k);
  for (let i = 0; i < tempo.length; i++) {
    const from = tempo[i].at, to = i + 1 < tempo.length ? tempo[i + 1].at : Infinity, span = (to - from) * 60 / tempo[i].bpm;
    if (left <= span) return from + left * tempo[i].bpm / 60;
    left -= span;
  }
  return 0;
}
function seconds(score, {tempoScale = 1} = {}) {
  return (score.events || []).map((e, i) => {
    const t = timeAt(score, e.start, {tempoScale});
    return {i, midi:e.midi, t:Math.round(t * 10000) / 10000, dur:Math.round((timeAt(score, e.start + e.dur, {tempoScale}) - t) * 10000) / 10000, measure:e.measure, mi:e.mi, ...(e.lyric ? {lyric:e.lyric} : {})};
  });
}
/** The first measure written with this number (or index `mi` when given a number). */
const measureByNo = (score, no) => (score.measures || []).find(m => m.no === String(no)) || null;
const measureStart = (score, no) => measureByNo(score, no)?.start ?? null;
function measureAt(score, beat) {
  const list = score.measures || []; let found = list[0] || null;
  for (const m of list) { if (m.start <= beat + 1e-9) found = m; else break; }
  return found;
}

/* ---------- reading a converted score ---------- */
/** Parts, the sung part picked like 악보 기준 음역 does (or `partId` when given), its notes, and the piano part as 반주
 * when the score has one and `accompaniment` is asked for. */
function read(xml, {parse = s => new DOMParser().parseFromString(s, 'application/xml'), partId = '', accompaniment = false} = {}) {
  const doc = parse(xml);
  const parts = R.parts(doc), choice = R.choose(parts);
  const known = id => parts.some(p => p.id === id && p.notes);
  let pick = known(partId) ? partId : choice.pick, guessed = false;
  if (!pick) { // ambiguous: the first sung-looking part, never a piano or a chord part
    const fallback = parts.find(p => p.type === 'vocal') || parts.find(p => p.type === 'unknown') || parts.find(p => p.type === 'instrument');
    pick = fallback?.id || null; guessed = !!pick;
  }
  if (!pick) return {parts, pick:null, ambiguous:true, part:null};
  const out = {parts, pick, ambiguous:choice.ambiguous && !known(partId), guessed, part:extract(doc, pick)};
  const piano = parts.find(p => p.type === 'piano' && p.id !== pick && p.notes);
  out.hasAccompaniment = !!piano;
  if (accompaniment && piano) out.accompaniment = extract(doc, piano.id, {mode:'all'});
  return out;
}

return {DEFAULT_BPM, extract, read, seconds, timeAt, beatAt, measureStart, measureAt, measureByNo};
});
