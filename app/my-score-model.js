/* 악보 내 버전 (window.VzipMyScore): the person's own version of a converted score — a few measures with other notes or
 * another rhythm ("악보를 나한테 맞게 수정하기도 하는데" → "음·리듬 몇 군데"). Pure: no DOM, no storage of its own.
 *
 * Stored: one row per (song, score) in practicePlans, written only through VZ.change on 저장 / 원래대로:
 *   {id:'scorever:<scoreId>', kind:'score-version', songId, scoreId, measures:{"<no>":[{midi, start, dur, lyric?}]}, updatedAt}
 *   - Only edited measures are kept: their replacement events, start/dur in quarter beats from the measure's start.
 *     An empty list is a measure whose notes were all taken out (a rest measure).
 *   - "모두 원래대로" empties `measures` and keeps the row (practicePlans rows are edits-beat-deletes records; a kept row
 *     never leaves a tombstone that would have to be cleaned up when the person edits again). Unknown fields stay.
 *   - The original PDF and the converted .mxl are never changed.
 *   - Measure numbers are the converted score's (VzipScoreNotes measure `no`, as written). When a number appears twice,
 *     the first measure with it is the one edited (as VzipScoreNotes.measureByNo finds it).
 *
 * The interface the rest of the app (피아노 멜로디, 곡 맞춤 오늘의 연습) relies on:
 *   versionOf(db, songId, scoreId) → {id, songId, scoreId, measures, updatedAt} | null (null also when nothing is edited)
 *   apply(part, version)           → the VzipScoreNotes part with the edited measures' events replaced; never mutates
 *   transposeOf(db, songId)        → 연습키 − 원키 in semitones (VzipSongKeys), 0 when unknown or not understood
 *   partFor(db, songId, scoreId, part, {mine = true}) → mine && versionOf ? apply(part, version) : part
 * Helpers for the editor (app/my-score.js) and the tests: write, clearAll, notesOf, same, describe, endOf, beatsText,
 * spell, stepMidi, noteName, keyAlter. */
(function (root, factory) {
  const keys = () => (typeof module === 'object' && module.exports ? require('./song-keys.js') : root.VzipSongKeys);
  const api = factory(keys);
  if (typeof module === 'object' && module.exports) module.exports = api; else root.VzipMyScore = api;
})(globalThis, keys => {
'use strict';
const KIND = 'score-version', PREFIX = 'scorever:';
const MAX_NOTES = 64, MAX_BEATS = 64, MAX_MEASURES = 2000;
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const round = v => Math.round(v * 1000) / 1000;
const idOf = scoreId => PREFIX + String(scoreId || '');

/* ---------- reading ---------- */
/** One measure's events, cleaned: invalid notes dropped, sorted by start. null when it is not a list. */
function clean(list) {
  if (!Array.isArray(list)) return null;
  const out = [];
  for (const e of list) {
    if (!isObj(e)) continue;
    const midi = Number(e.midi), start = Number(e.start), dur = Number(e.dur);
    if (!Number.isInteger(midi) || midi < 0 || midi > 127) continue;
    if (!Number.isFinite(start) || start < 0 || start >= MAX_BEATS) continue;
    if (!Number.isFinite(dur) || dur <= 0 || dur > MAX_BEATS) continue;
    const lyric = typeof e.lyric === 'string' ? e.lyric.trim().slice(0, 16) : '';
    out.push({midi, start:round(start), dur:round(dur), ...(lyric ? {lyric} : {})});
    if (out.length >= MAX_NOTES) break;
  }
  return out.sort((a, b) => a.start - b.start || a.midi - b.midi);
}
function cleanMeasures(obj) {
  const out = {};
  if (!isObj(obj)) return out;
  let n = 0;
  for (const [no, list] of Object.entries(obj)) {
    const key = String(no).trim();
    if (!key || key.length > 12) continue;
    const events = clean(list);
    if (!events) continue;
    out[key] = events;
    if (++n >= MAX_MEASURES) break;
  }
  return out;
}
/** The stored row of (song, score), or null. Rows of another kind, song or shape are not ours. */
function rowOf(db, songId, scoreId) {
  if (!scoreId) return null;
  const id = idOf(scoreId);
  const list = Array.isArray(db?.practicePlans) ? db.practicePlans : [];
  return list.find(p => isObj(p) && p.id === id && p.kind === KIND && (!songId || !p.songId || p.songId === songId)) || null;
}
function versionOf(db, songId, scoreId) {
  const row = rowOf(db, songId, scoreId);
  if (!row) return null;
  const measures = cleanMeasures(row.measures);
  if (!Object.keys(measures).length) return null;
  return {id:row.id, songId:row.songId || songId, scoreId:row.scoreId || scoreId, measures, updatedAt:Number(row.updatedAt) || 0};
}

/* ---------- applying ---------- */
function apply(part, version) {
  if (!part || !Array.isArray(part.events)) return part;
  const measures = cleanMeasures(version?.measures);
  const edited = Object.keys(measures);
  if (!edited.length) return part;
  const list = Array.isArray(part.measures) ? part.measures : [];
  const hit = new Map(); // mi → [no, events]
  for (const no of edited) {
    const m = list.find(x => x && String(x.no) === no);
    if (m && !hit.has(m.mi)) hit.set(m.mi, {m, events:measures[no]});
  }
  if (!hit.size) return part;
  const events = part.events.filter(e => !hit.has(e.mi));
  for (const {m, events:mine} of hit.values()) for (const e of mine) {
    events.push({midi:e.midi, start:round(m.start + e.start), dur:e.dur, measure:String(m.no), mi:m.mi, beat:round(1 + e.start), ...(e.lyric ? {lyric:e.lyric} : {})});
  }
  events.sort((a, b) => a.start - b.start || (a.mi - b.mi) || a.midi - b.midi);
  return {...part, events, edited:[...hit.values()].map(h => String(h.m.no))};
}

/* ---------- 연습키 ---------- */
function transposeOf(db, songId) {
  const K = keys();
  const song = (Array.isArray(db?.songs) ? db.songs : []).find(s => s && s.id === songId);
  if (!K || !song) return 0;
  let k;
  try { k = K.of(song); } catch { return 0; }
  const move = K.relative(k.practiceKey);
  if (Number.isInteger(move)) return Math.max(-12, Math.min(12, move));
  if (!k.practiceKey || !k.originalKey) return 0;
  const d = K.interval(k.originalKey, k.practiceKey);
  return Number.isInteger(d) ? d : 0;
}
function partFor(db, songId, scoreId, part, {mine = true} = {}) {
  if (!mine) return part;
  const v = versionOf(db, songId, scoreId);
  return v ? apply(part, v) : part;
}

/* ---------- writing (inside VZ.change) ---------- */
/** Sets one measure (`notes` a list) or takes it back to the original (`notes` null). Keeps every other field of the row.
 * Returns true when something changed. */
function write(db, {songId, scoreId, no, notes, now = Date.now()}) {
  if (!scoreId || no == null || String(no).trim() === '') throw Error('고칠 마디를 찾지 못했어요.');
  const key = String(no).trim(), id = idOf(scoreId);
  if (!Array.isArray(db.practicePlans)) db.practicePlans = [];
  let row = db.practicePlans.find(p => isObj(p) && p.id === id);
  if (row && row.kind && row.kind !== KIND) throw Error('저장 자리가 다른 기록과 겹쳐요.');
  if (!row) {
    if (notes == null) return false;
    row = {id, kind:KIND, songId, scoreId, measures:{}};
    db.practicePlans.push(row);
  }
  row.kind = KIND;
  if (songId) row.songId = songId;
  row.scoreId = scoreId;
  if (!isObj(row.measures)) row.measures = {};
  if (notes == null) {
    if (!(key in row.measures)) return false;
    delete row.measures[key];
  } else row.measures[key] = clean(notes) || [];
  row.updatedAt = now;
  untomb(db, id);
  return true;
}
/** 모두 원래대로: no measure edited any more. The row stays (empty), with its other fields. */
function clearAll(db, {songId, scoreId, now = Date.now()}) {
  const row = (Array.isArray(db.practicePlans) ? db.practicePlans : []).find(p => isObj(p) && p.id === idOf(scoreId) && p.kind === KIND && (!p.songId || p.songId === songId));
  if (!row || !isObj(row.measures) || !Object.keys(row.measures).length) return false;
  row.measures = {};
  row.updatedAt = now;
  return true;
}
/** A tombstone of an earlier delete of this row would hide it again on the next merge. */
function untomb(db, id) {
  const gone = db.deleted?.practicePlans;
  if (Array.isArray(gone) && gone.includes(id)) db.deleted.practicePlans = gone.filter(x => x !== id);
}

/* ---------- comparing and describing ---------- */
/** A measure's notes of a part, start relative to the measure ({midi, start, dur, lyric?}). [] when not found. */
function notesOf(part, no) {
  const m = (part?.measures || []).find(x => String(x.no) === String(no));
  if (!m) return [];
  return (part.events || []).filter(e => e.mi === m.mi).map(e => ({midi:e.midi, start:round(e.start - m.start), dur:e.dur, ...(e.lyric ? {lyric:e.lyric} : {})}));
}
const sig = list => (clean(list) || []).map(e => e.midi + '@' + e.start + '/' + e.dur).join(',');
/** Same notes (pitch, place, length; lyrics aside). */
const same = (a, b) => sig(a) === sig(b);
/** Where the last note ends, in beats from the measure's start. */
const endOf = list => (clean(list) || []).reduce((n, e) => Math.max(n, e.start + e.dur), 0);
/** 3.5 → "3½", 4 → "4", 2.25 → "2¼", 1.375 → "1.375". */
function beatsText(b) {
  const v = round(b), whole = Math.floor(v + 1e-9), frac = round(v - whole);
  const part = {0:'', 0.25:'¼', 0.5:'½', 0.75:'¾'}[frac];
  if (part === undefined) return String(v);
  return (whole || !part ? String(whole) : '') + part;
}

/* ---------- pitch spelling with the key signature ---------- */
const STEP = [0, 2, 4, 5, 7, 9, 11], LETTERS = 'CDEFGAB';
const SHARPS = [3, 0, 4, 1, 5, 2, 6], FLATS = [6, 2, 5, 1, 4, 0, 3]; // F C G D A E B / B E A D G C F as letter indexes
/** −1, 0 or +1: what the key signature (fifths) does to a letter (0 = C … 6 = B). */
function keyAlter(letter, fifths = 0) {
  const f = Math.max(-7, Math.min(7, Math.round(Number(fifths) || 0)));
  if (f > 0 && SHARPS.slice(0, f).includes(letter)) return 1;
  if (f < 0 && FLATS.slice(0, -f).includes(letter)) return -1;
  return 0;
}
/** How a note is written in the key: {letter, octave, alter, step (octave*7+letter: one per staff line or space), accidental
 * '' | 'sharp' | 'flat' | 'natural'}. In the key first; then a natural; then sharps in sharp keys, flats in flat keys. */
function spell(midi, fifths = 0) {
  const m = Math.round(midi), cands = [];
  for (let letter = 0; letter < 7; letter++) for (const alter of [-1, 0, 1]) {
    const base = m - alter - STEP[letter];
    if (base % 12) continue;
    const octave = base / 12 - 1;
    cands.push({letter, octave, alter});
  }
  const sharpKey = (Number(fifths) || 0) >= 0;
  const rank = c => c.alter === keyAlter(c.letter, fifths) ? 0 : c.alter === 0 ? 1 : c.alter === (sharpKey ? 1 : -1) ? 2 : 3;
  const best = cands.sort((a, b) => rank(a) - rank(b))[0];
  const k = keyAlter(best.letter, fifths);
  return {...best, step:best.octave * 7 + best.letter, accidental:best.alter === k ? '' : best.alter === 1 ? 'sharp' : best.alter === -1 ? 'flat' : 'natural'};
}
/** The note on a staff step in the key (a tap on a line or a space). */
function stepMidi(step, fifths = 0) {
  const letter = ((step % 7) + 7) % 7, octave = Math.floor(step / 7);
  return (octave + 1) * 12 + STEP[letter] + keyAlter(letter, fifths);
}
/** "A♭4", "C♯5", "B4". */
function noteName(midi, fifths = 0) {
  const s = spell(midi, fifths);
  return LETTERS[s.letter] + (s.alter === 1 ? '♯' : s.alter === -1 ? '♭' : '') + s.octave;
}
/** One short line for the 고친 곳 list: what changed in a measure. */
function describe(orig, mine, fifths = 0) {
  const a = clean(orig) || [], b = clean(mine) || [];
  if (same(a, b)) return '원본과 같아요';
  if (!b.length) return '음을 모두 뺐어요';
  const rhythm = x => x.map(e => e.start + '/' + e.dur).join(',');
  if (a.length === b.length && rhythm(a) === rhythm(b)) {
    const moved = a.map((e, i) => [e, b[i]]).filter(([x, y]) => x.midi !== y.midi);
    const head = moved.slice(0, 2).map(([x, y]) => noteName(x.midi, fifths) + ' → ' + noteName(y.midi, fifths)).join(', ');
    return '음 바꿈 ' + head + (moved.length > 2 ? ' 외 ' + (moved.length - 2) + '개' : '');
  }
  if (a.length === b.length && a.every((e, i) => e.midi === b[i].midi)) return '리듬 바꿈';
  return '음 ' + a.length + '개 → ' + b.length + '개';
}

return {KIND, PREFIX, idOf, clean, cleanMeasures, rowOf, versionOf, apply, transposeOf, partFor, write, clearAll, notesOf, same, endOf, beatsText, describe,
  keyAlter, spell, stepMidi, noteName};
});
