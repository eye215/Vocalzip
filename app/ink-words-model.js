/* 손글씨 인식 돕기 (window.VzipInkWords) — pure: no DOM, storage or network; also loaded by the Node tests.
 * Owner, 2026-12-06: "손글씨 인식 너무 못하드라" (score handwriting → text is poor). The browser half is app/ink-vision.js.
 *
 * 1. MEMOS (split): the selected strokes are split into separate memos by the gaps between them, and each memo is
 *    sent as its own picture. Distances are in page-width units (y × the page's aspect), as in
 *    app/score-ink-points-bulk-model.js. The gaps follow the writing's size g (glyph(): the 75th percentile of the
 *    letters' heights, a letter being the stacked strokes of one syllable): two strokes are one memo when their boxes are within GAP_X·g sideways and GAP_Y·g up/down.
 *    A speck far from everything (smaller than SPECK·g) joins the nearest memo instead of being sent alone; more
 *    than MAX_PARTS memos are joined, nearest first. Order: reading order (lines top to bottom, left to right).
 *    Left out of the picture: 스티커 메모 (tool 'note'), 악보 표기 (mark / glyph / group / measures) and highlighter —
 *    unless nothing else was selected.
 * 2. PICTURE (plan): black strokes on white. The scale makes the writing's height LINE_PX (80) px; the longest side
 *    stays ≤ MAX_SIDE and the area ≤ MAX_AREA (the writing may then be smaller). Every stroke is drawn at least
 *    MIN_WIDTH × the glyph height thick (at least 2 px) and at most MAX_WIDTH × it, so thin pencil lines survive.
 *    PAD × the glyph height (at least 16 px) of white around. PNG, or JPEG ≥ 0.92 when the PNG would be too big
 *    (fits(): ≤ IMAGE_BYTES decoded and ≤ IMAGE_CHARS as a data URL; the server allows 450 000 / 600 000).
 * 3. WORDS: the vocabulary is VOCAL (vocal-lesson words, a constant) + the song's lyrics words + 내 단어장.
 *    suggest(text, vocab) compares each word with it at the level of 자모 (distance(): Levenshtein over jamo, with
 *    look-alike letters ㄷ/ㅌ, ㅓ/ㅕ … costing half) and offers corrections; nothing is replaced by itself.
 * 4. 내 단어장: one synced row per account, written only on a tap (save of an edited recognition, or the list editor):
 *      practicePlans {id:'ink-words', kind:'ink-words', v:1, words:[…newest first, ≤ WORDS_MAX], updatedAt}
 *    Merged like every practicePlans row (data-merge.js: the newer updatedAt wins, the whole row). Unknown fields stay.
 * 5. REPLY (parse): the server's old {text, confidence} and the new {text, confidence, alternatives:[…≤3]}.
 * 6. HINTS (hints): sent with the picture, {words:[≤ HINT_WORDS, each ≤ HINT_WORD_CHARS], lyrics:'≤ HINT_LYRICS'}.
 *    The function deployed on 2026-12-06 ignores them; supabase/functions/vzip-score-vision/index.ts uses them once
 *    deployed (docs/ops/2026-12-06-score-vision-hints.md). */
(function (root, factory) { const api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else root.VzipInkWords = api; })(typeof self !== 'undefined' ? self : globalThis, () => {
'use strict';
const T = Object.freeze({GAP_X:1.6, GAP_Y:0.7, GAP_X_MIN:0.015, GAP_Y_MIN:0.006, SPECK:0.35, MAX_PARTS:8, TINY:0.002, DRAWING:3,
  LINE_PX:80, MIN_LINE_PX:64, MAX_SIDE:2048, MAX_AREA:2400000, MIN_WIDTH:0.07, MAX_WIDTH:0.16, PAD:0.4, PAD_MIN:16, MIN_SIDE:64,
  IMAGE_BYTES:440000, IMAGE_CHARS:590000, JPEG:[0.95, 0.92], CONCURRENCY:2,
  WORD_MIN:2, WORD_MAX:10, WORDS_MAX:300, HINT_WORDS:60, HINT_WORD_CHARS:20, HINT_LYRICS:300, LYRIC_WORDS:15, MAX_CHIPS:6, TEXT_MAX:1200, ALT_MAX:3});
const ROW_ID = 'ink-words', ROW_KIND = 'ink-words';
/** Vocal-lesson words the owner's teachers write (the brief's list and a few more of the same kind). */
const VOCAL = Object.freeze(['롱톤', '받치기', '호흡', '턱', '혀', '레가토', '비브라토', '숨표', '브레스', '크레센도', '데크레센도', '공명', '비강', '두성', '흉성',
  '믹스', '파사지오', '아치', '모음', '자음', '발음', '끝음', '음정', '박자', '쉼표', '강세', '복식', '횡격막', '성대', '연구개', '입모양', '가성', '진성', '음색',
  '고음', '저음', '바이브레이션', '스타카토', '페르마타', '포르테', '피아노', '애드리브', '프레이즈', '템포', '리듬', '딕션', '공기', '지지', '힘빼기', '숨', '반음', '마디', '가사', '소리', '처음', '다시']);

const list = v => Array.isArray(v) ? v : [];
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const live = (db, key) => { const gone = new Set(list(db?.deleted?.[key]).map(String)); return list(db?.[key]).filter(x => isObj(x) && !gone.has(String(x.id))); };

/* ---------- 1. memos ---------- */
const isMarkish = s => s.mark !== undefined || s.glyph !== undefined || s.group !== undefined || s.measures !== undefined;
/** Strokes that go into the picture: pen strokes with points (also those written on a 스티커 메모); highlighter and
 * 악보 표기 only when nothing else is there. */
function drawable(rows) {
  const withPoints = list(rows).filter(s => isObj(s) && s.tool !== 'note' && Array.isArray(s.points) && s.points.length > 0);
  const pen = withPoints.filter(s => s.tool !== 'highlighter' && !isMarkish(s));
  return pen.length ? pen : withPoints;
}
/** A stroke's box in page-width units (y × aspect). */
function box(s, aspect) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of s.points) { const x = p[0], y = p[1] * aspect; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return {x0, y0, x1, y1};
}
const union = (a, b) => ({x0:Math.min(a.x0, b.x0), y0:Math.min(a.y0, b.y0), x1:Math.max(a.x1, b.x1), y1:Math.max(a.y1, b.y1)});
const gap = (a0, a1, b0, b1) => Math.max(0, Math.max(a0, b0) - Math.min(a1, b1));
const quantile = (v, q) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(q * (s.length - 1) + 0.5))] : 0; };
/** The writing's height (page-width units): the 75th percentile of the strokes' heights, never under TINY. Korean
 * letters are drawn in several strokes, most of them shorter than the syllable; a long stroke (an arrow) is rare. */
function glyph(rows, aspect = 1.414, {writing = false} = {}) {
  // The strokes of one syllable first become one letter: stacked (their x ranges overlap by 30 % of the narrower one)
  // and close up/down (within 0.3 × the taller one) — ㄹ over ㅗ over ㅇ is 롱. Side-by-side parts (ㅁ + ㅣ) stay apart.
  const boxes = drawable(rows).map(s => box(s, aspect)), parent = boxes.map((_, i) => i);
  const root = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j], narrow = Math.min(a.x1 - a.x0, b.x1 - b.x0), overlap = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
    if (overlap >= 0.3 * narrow && overlap >= 0 && gap(a.y0, a.y1, b.y0, b.y1) <= 0.3 * Math.max(a.y1 - a.y0, b.y1 - b.y0)) parent[root(i)] = root(j);
  }
  const letters = new Map();
  boxes.forEach((b, i) => { const r = root(i); letters.set(r, letters.has(r) ? union(letters.get(r), b) : b); });
  const h = [...letters.values()].map(b => Math.max(b.y1 - b.y0, (b.x1 - b.x0) * 0.6));
  if (!writing) return Math.max(T.TINY, quantile(h, 0.75));
  // For the picture: a drawn circle, a long line or an arrow beside a few small letters is not a letter. Shapes taller
  // than DRAWING × the lower median are left out of the height (2026-12-08: a circle with a stem made "앞으로" so small
  // in the picture that it came back as "도미솔").
  const s = [...h].sort((a, b) => a - b), low = s[Math.floor((s.length - 1) / 2)], kept = h.filter(v => v <= T.DRAWING * low);
  return Math.max(T.TINY, quantile(kept.length ? kept : h, 0.75));
}
/** The separate memos among `rows`, in reading order: [{rows, box:{x0, y0, x1, y1} (width units)}]. One memo stays one. */
function split(rows, aspect = 1.414) {
  const strokes = drawable(rows);
  if (!strokes.length) return [];
  const g = glyph(strokes, aspect), gx = Math.max(T.GAP_X_MIN, T.GAP_X * g), gy = Math.max(T.GAP_Y_MIN, T.GAP_Y * g);
  const items = strokes.map(s => ({s, b:box(s, aspect)}));
  const parent = items.map((_, i) => i), root = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = items[i].b, b = items[j].b;
    if (gap(a.x0, a.x1, b.x0, b.x1) <= gx && gap(a.y0, a.y1, b.y0, b.y1) <= gy) parent[root(i)] = root(j);
  }
  const groups = new Map();
  items.forEach((it, i) => { const r = root(i); (groups.get(r) || groups.set(r, []).get(r)).push(it); });
  let memos = [...groups.values()].map(g2 => ({items:g2, b:g2.map(x => x.b).reduce(union)}));
  const far = (a, b) => Math.hypot(gap(a.b.x0, a.b.x1, b.b.x0, b.b.x1), gap(a.b.y0, a.b.y1, b.b.y0, b.b.y1));
  const join = (i, j) => { const a = memos[i], b = memos[j]; memos[i] = {items:[...a.items, ...b.items], b:union(a.b, b.b)}; memos.splice(j, 1); };
  // A speck alone (a dot of a letter written apart, a slip of the pen) goes with the nearest memo.
  for (let changed = true; changed && memos.length > 1;) {
    changed = false;
    const i = memos.findIndex(m => Math.max(m.b.x1 - m.b.x0, m.b.y1 - m.b.y0) < T.SPECK * g);
    if (i < 0) break;
    let best = -1, d = Infinity;
    memos.forEach((m, j) => { if (j !== i) { const x = far(memos[i], m); if (x < d) { d = x; best = j; } } });
    if (best >= 0) { join(Math.min(i, best), Math.max(i, best)); changed = true; }
  }
  // Too many memos: the two closest join until MAX_PARTS are left.
  while (memos.length > T.MAX_PARTS) {
    let bi = 0, bj = 1, d = Infinity;
    for (let i = 0; i < memos.length; i++) for (let j = i + 1; j < memos.length; j++) { const x = far(memos[i], memos[j]); if (x < d) { d = x; bi = i; bj = j; } }
    join(bi, bj);
  }
  const out = memos.map(m => ({rows:m.items.map(x => x.s).sort((p, q) => (Number(p.createdAt) || 0) - (Number(q.createdAt) || 0) || (p.id < q.id ? -1 : p.id > q.id ? 1 : 0)), box:m.b}));
  return reading(out);
}
/** Reading order: memos whose boxes share at least half of the smaller one's height are one line (left to right);
 * lines go top to bottom. */
function reading(memos) {
  const rest = [...memos].sort((a, b) => a.box.y0 - b.box.y0 || a.box.x0 - b.box.x0), lines = [];
  for (const m of rest) {
    const line = lines.find(l => l.some(o => { const overlap = Math.min(o.box.y1, m.box.y1) - Math.max(o.box.y0, m.box.y0); return overlap >= 0.5 * Math.min(o.box.y1 - o.box.y0, m.box.y1 - m.box.y0); }));
    if (line) line.push(m); else lines.push([m]);
  }
  return lines.flatMap(l => l.sort((a, b) => a.box.x0 - b.box.x0));
}

/* ---------- 2. picture ---------- */
/** How one memo is drawn: {origin:{x, y} (width units, top-left of the picture), scale (px per page width), width,
 * height (px), glyphPx, minWidth, maxWidth (px), pad (px), rect:{x, y, w, h} (page fractions, clamped to the page)}. */
function plan(rows, aspect = 1.414, {shrink = 1} = {}) {
  const strokes = drawable(rows);
  if (!strokes.length) return null;
  const g = glyph(strokes, aspect, {writing:true}), b = strokes.map(s => box(s, aspect)).reduce(union);
  // Room for the drawn line itself around the points.
  let scale = T.LINE_PX / g;
  const pads = s => Math.max(T.PAD_MIN, T.PAD * g * s);
  const size = s => { const p = pads(s) / s; return {w:(b.x1 - b.x0 + 2 * p) * s, h:(b.y1 - b.y0 + 2 * p) * s}; };
  let z = size(scale);
  // The padding has a floor in px, so the fit is repeated until the picture is inside the limits.
  for (let i = 0; i < 4; i++) {
    const fit = Math.min(1, (T.MAX_SIDE - 1) / Math.max(z.w, z.h), Math.sqrt((T.MAX_AREA - 2 * T.MAX_SIDE) / Math.max(1, z.w * z.h)));
    if (fit >= 1) break;
    scale *= fit; z = size(scale);
  }
  if (shrink < 1) { scale *= shrink; z = size(scale); }
  const pad = pads(scale), width = Math.min(T.MAX_SIDE, Math.max(T.MIN_SIDE, Math.ceil(z.w))), height = Math.min(T.MAX_SIDE, Math.max(T.MIN_SIDE, Math.ceil(z.h)));
  // A picture smaller than MIN_SIDE keeps the writing in its middle.
  const x = b.x0 - pad / scale - (width - z.w) / 2 / scale, y = b.y0 - pad / scale - (height - z.h) / 2 / scale;
  const glyphPx = g * scale, minWidth = Math.max(2, T.MIN_WIDTH * glyphPx), maxWidth = Math.max(minWidth, T.MAX_WIDTH * glyphPx);
  const rx = Math.max(0, x), ry = Math.max(0, y / aspect);
  return {origin:{x, y}, scale, width, height, glyphPx, minWidth, maxWidth, pad,
    rect:{x:rx, y:ry, w:Math.min(1 - rx, width / scale), h:Math.min(1 - ry, height / scale / aspect)}};
}
/** The thickness a stroke is drawn with (px): its own, kept between the plan's minWidth and maxWidth. */
const lineWidth = (stroke, p) => Math.min(p.maxWidth, Math.max(p.minWidth, (Number(stroke?.width) || 0) * p.scale));
/** Bytes a base64 data URL decodes to. */
function decodedBytes(url) {
  const s = String(url || ''), at = s.indexOf(','), body = at < 0 ? '' : s.slice(at + 1), pad = body.endsWith('==') ? 2 : body.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor(body.length * 3 / 4) - pad);
}
/** Whether a picture may be sent (the server: ≤ 600 000 characters, ≤ 450 000 bytes; kept a little under). */
const fits = url => typeof url === 'string' && /^data:image\/(png|jpeg);base64,/.test(url) && url.length <= T.IMAGE_CHARS && decodedBytes(url) <= T.IMAGE_BYTES;
/** The first of the encodings that fits: PNG, then JPEG at each quality of T.JPEG. encode(type, quality) → data URL. */
function pick(encode) {
  for (const [type, q] of [['image/png'], ...T.JPEG.map(q => ['image/jpeg', q])]) { const url = encode(type, q); if (fits(url)) return url; }
  return null;
}

/* ---------- 3. words ---------- */
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const JUNG = ['ㅏ', 'ㅐ', 'ㅑ', 'ㅒ', 'ㅓ', 'ㅔ', 'ㅕ', 'ㅖ', 'ㅗ', 'ㅗㅏ', 'ㅗㅐ', 'ㅗㅣ', 'ㅛ', 'ㅜ', 'ㅜㅓ', 'ㅜㅔ', 'ㅜㅣ', 'ㅠ', 'ㅡ', 'ㅡㅣ', 'ㅣ'];
const JONG = ['', 'ㄱ', 'ㄲ', 'ㄱㅅ', 'ㄴ', 'ㄴㅈ', 'ㄴㅎ', 'ㄷ', 'ㄹ', 'ㄹㄱ', 'ㄹㅁ', 'ㄹㅂ', 'ㄹㅅ', 'ㄹㅌ', 'ㄹㅍ', 'ㄹㅎ', 'ㅁ', 'ㅂ', 'ㅂㅅ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
/** The letters of a word one by one: a Hangul syllable as its 자모 (double vowels and finals split: 와 → ㅇㅗㅏ),
 * anything else as itself, lower-cased. */
function jamo(word) {
  const out = [];
  for (const ch of String(word || '').normalize('NFC')) {
    const c = ch.codePointAt(0) - 0xAC00;
    if (c >= 0 && c < 11172) out.push(CHO[Math.floor(c / 588)], ...JUNG[Math.floor((c % 588) / 28)], ...JONG[c % 28]);
    else out.push(...ch.toLowerCase());
  }
  return out;
}
/** Letters a pen easily makes look alike: a swap between them costs half. */
const LOOKALIKE = new Set(['ㄷㅌ', 'ㄱㅋ', 'ㅂㅍ', 'ㅈㅊ', 'ㅇㅎ', 'ㄱㄲ', 'ㄷㄸ', 'ㅂㅃ', 'ㅅㅆ', 'ㅈㅉ', 'ㅁㅇ', 'ㄴㄹ', 'ㄹㅌ', 'ㅏㅑ', 'ㅓㅕ', 'ㅗㅛ', 'ㅜㅠ', 'ㅐㅔ', 'ㅡㅜ', 'ㅓㅏ', 'ㅗㅜ']
  .flatMap(p => [p, p[1] + p[0]]));
const cost = (a, b) => a === b ? 0 : LOOKALIKE.has(a + b) ? 0.5 : 1;
/** Edit distance between two words over their 자모 (insert / delete 1, swap 1 or ½ for look-alikes). */
function distance(a, b) {
  const x = jamo(a), y = jamo(b);
  let prev = Array.from({length:y.length + 1}, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const row = [i];
    for (let j = 1; j <= y.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost(x[i - 1], y[j - 1]));
    prev = row;
  }
  return prev[y.length];
}
/** How far a word may be from a vocabulary word (its 자모 count L) to be offered: one-syllable words only look-alikes. */
const allowed = L => L <= 3 ? 0.5 : L <= 7 ? 1 : L <= 10 ? 1.5 : 2;
/** The words of a text with where they are: [{word, start, end}]. */
function tokens(text) {
  const out = [];
  for (const m of String(text || '').matchAll(/[\p{L}\p{N}]+/gu)) out.push({word:m[0], start:m.index, end:m.index + m[0].length});
  return out;
}
const chars = w => [...String(w || '')].length;
/** One vocabulary from the three sources, each word once: personal first, then lyrics, then the vocal words.
 * → [{word, source:'mine' | 'lyrics' | 'vocal'}] */
function vocabulary({mine = [], lyrics = [], vocal = VOCAL} = {}) {
  const out = [], seen = new Set();
  for (const [source, words] of [['mine', mine], ['lyrics', lyrics], ['vocal', vocal]]) for (const w of list(words)) {
    const word = String(w || '').normalize('NFC').trim();
    if (!word || seen.has(word)) continue; seen.add(word); out.push({word, source});
  }
  return out;
}
/** Corrections to offer for a recognised text: for each word not in the vocabulary, the closest vocabulary word
 * within allowed(); a word with a particle after it (롱돈을) is compared by its front (롱돈 → 롱톤을).
 * → [{start, end, from, to, word, source, d}] in text order, at most MAX_CHIPS. Never applied by itself. */
function suggest(text, vocab) {
  const words = list(vocab).filter(v => v && v.word), known = new Set(words.map(v => v.word)), out = [];
  for (const t of tokens(text)) {
    if (/\p{N}/u.test(t.word)) continue;
    const n = chars(t.word), letters = [...t.word];
    // Right already, alone or with a particle after it (롱톤을).
    if ([n, n - 1, n - 2].some(k => k >= 2 && known.has(letters.slice(0, k).join(''))) || known.has(t.word)) continue;
    let best = null;
    for (const v of words) {
      const m = chars(v.word), L = jamo(v.word).length;
      if (m === 1 && n !== 1) continue;
      for (const k of [n, m]) { // the whole word, or its front as long as the vocabulary word (a particle after it)
        if (k > n || k < 1 || (k !== n && (n - k > 2 || m < 2))) continue;
        const front = letters.slice(0, k).join('');
        const d = distance(front, v.word);
        if (d > 0 && d <= allowed(L) && (!best || d < best.d || d === best.d && k > best.k)) {
          best = {start:t.start, end:t.start + front.length, from:front, to:v.word, word:t.word, source:v.source, d, k};
        }
      }
    }
    if (best) { delete best.k; out.push(best); }
    if (out.length >= T.MAX_CHIPS) break;
  }
  return out;
}
/** Applies one suggestion to the text as it is now (the person may have typed meanwhile): the first whole word that
 * still starts with `from` there gets `to`. Returns the new text, or the text unchanged when it is gone. */
function apply(text, s) {
  const t = String(text || '');
  for (const k of tokens(t)) if (k.word.startsWith(s.from) && (k.word === s.word || k.word.length - s.from.length <= 2)) return t.slice(0, k.start) + s.to + t.slice(k.start + s.from.length);
  return t;
}
/** The words of lyrics (text, or [syllables] as the converted score has them: "de-", "fy"), each once, 2+ letters. */
function lyricWords(lyrics, max = 400) {
  const text = Array.isArray(lyrics) ? lyrics.map(String).join(' ').replace(/-\s+/g, '') : String(lyrics || '');
  const out = [], seen = new Set();
  for (const t of tokens(text)) { if (/\p{N}/u.test(t.word) || chars(t.word) < 2 || chars(t.word) > T.HINT_WORD_CHARS || seen.has(t.word)) continue; seen.add(t.word); out.push(t.word); if (out.length >= max) break; }
  return out;
}

/* ---------- 4. 내 단어장 ---------- */
/** A word worth keeping: 2–10 letters (no digits, spaces or signs), and not one of the vocal words. */
function cleanWord(w) {
  const word = String(w ?? '').normalize('NFC').trim();
  const n = chars(word);
  return n >= T.WORD_MIN && n <= T.WORD_MAX && /^\p{L}+$/u.test(word) ? word : '';
}
function row(db) { return live(db, 'practicePlans').find(p => p.id === ROW_ID && p.kind === ROW_KIND) || null; }
/** 내 단어장, newest first. */
function words(db) { return list(row(db)?.words).map(cleanWord).filter(Boolean).filter((w, i, a) => a.indexOf(w) === i).slice(0, T.WORDS_MAX); }
/** Writes the list (call inside VZ.change, only on a tap). Unknown fields of the row stay. */
function write(db, next, now) {
  db.practicePlans ||= [];
  const at = db.practicePlans.findIndex(p => p && p.id === ROW_ID);
  const r = {...(at < 0 ? {} : db.practicePlans[at]), id:ROW_ID, kind:ROW_KIND, v:1, words:next.slice(0, T.WORDS_MAX), updatedAt:now};
  if (at < 0) db.practicePlans.push(r); else db.practicePlans[at] = r;
  return r;
}
/** The words the person wrote that recognition had not given: in `after`, not in `before` (each counted), worth
 * keeping, not a vocal word, each once. */
function corrected(before, after) {
  const had = new Map();
  for (const t of tokens(before)) had.set(t.word, (had.get(t.word) || 0) + 1);
  const out = [];
  for (const t of tokens(after)) {
    const n = had.get(t.word) || 0;
    if (n) { had.set(t.word, n - 1); continue; }
    const w = cleanWord(t.word);
    if (w && !VOCAL.includes(w) && !out.includes(w)) out.push(w);
  }
  return out;
}
/** On save of an edited recognition: adds the corrected words in front of 내 단어장 (≤ WORDS_MAX, the oldest go).
 * Writes nothing when no word changed. Returns the words added. Call inside VZ.change. */
function learn(db, before, after, {now = Date.now()} = {}) {
  if (String(before || '').trim() === String(after || '').trim()) return [];
  const add = corrected(before, after);
  if (!add.length) return [];
  const old = words(db);
  write(db, [...add, ...old.filter(w => !add.includes(w))], now);
  return add;
}
/** 내 단어장 editor: add one word (in front) / remove one. Returns whether it changed. Call inside VZ.change. */
function addWord(db, w, {now = Date.now()} = {}) {
  const word = cleanWord(w);
  if (!word) return false;
  const old = words(db);
  if (old[0] === word) return false;
  write(db, [word, ...old.filter(x => x !== word)], now);
  return true;
}
function removeWord(db, w, {now = Date.now()} = {}) {
  const old = words(db);
  if (!old.includes(w)) return false;
  write(db, old.filter(x => x !== w), now);
  return true;
}

/* ---------- 5. reply ---------- */
const CONF = ['low', 'medium', 'high'];
const cleanText = (t, max = T.TEXT_MAX) => String(t ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max);
/** The server's answer: old {text, confidence} or new {text, confidence, alternatives:[string | {text}]}.
 * → {text, confidence: high | medium | low, alternatives:[≤ ALT_MAX, other than text, each once]} */
function parse(reply) {
  const r = isObj(reply) ? reply : {}, text = cleanText(r.text), confidence = CONF.includes(r.confidence) ? r.confidence : 'low';
  const alternatives = [];
  for (const a of list(r.alternatives)) {
    const t = cleanText(isObj(a) ? a.text : a);
    if (t && t !== text && !alternatives.includes(t)) alternatives.push(t);
    if (alternatives.length >= T.ALT_MAX) break;
  }
  return {text, confidence, alternatives};
}
/** One result from the memos' answers in reading order: their texts on separate lines, the least sure confidence. */
function combine(parts) {
  const ok = list(parts).filter(p => p && !p.error);
  const text = ok.map(p => p.text).filter(Boolean).join('\n').slice(0, T.TEXT_MAX);
  const confidence = ok.length ? CONF[Math.min(...ok.map(p => CONF.indexOf(p.confidence)).map(i => i < 0 ? 0 : i))] : 'low';
  return {text, confidence, alternatives:ok.length === 1 ? ok[0].alternatives || [] : []};
}

/* ---------- 6. hints ---------- */
const hintWord = w => cleanText(w, 200).replace(/[\s<>{}\[\]"`\\]+/g, ' ').trim();
/** What goes with the picture: words likely to appear (the lyrics near the measures first, then 내 단어장, then the
 * vocal words; ≤ HINT_WORDS, each ≤ HINT_WORD_CHARS) and the lyrics near the measures (≤ HINT_LYRICS). */
function hints({lyrics = '', mine = [], vocal = VOCAL} = {}) {
  const lyricText = cleanText(String(lyrics || '').replace(/\s+/g, ' '), T.HINT_LYRICS);
  const out = [], seen = new Set();
  const add = (w, cap = Infinity, counter = {n:0}) => { const x = hintWord(w); if (!x || chars(x) > T.HINT_WORD_CHARS || seen.has(x) || out.length >= T.HINT_WORDS || counter.n >= cap) return; seen.add(x); out.push(x); counter.n++; };
  const c1 = {n:0}; for (const w of lyricWords(lyricText)) add(w, T.LYRIC_WORDS, c1);
  for (const w of list(mine)) add(w);
  for (const w of list(vocal)) add(w);
  return lyricText ? {words:out, lyrics:lyricText} : {words:out};
}
/** Whether a hints object is within the limits the server checks (the same numbers). */
function hintsOk(h) {
  if (h === undefined) return true;
  if (!isObj(h) || Object.keys(h).some(k => k !== 'words' && k !== 'lyrics')) return false;
  if (h.words !== undefined && (!Array.isArray(h.words) || h.words.length > T.HINT_WORDS || h.words.some(w => typeof w !== 'string' || !w.trim() || chars(w) > T.HINT_WORD_CHARS))) return false;
  if (h.lyrics !== undefined && (typeof h.lyrics !== 'string' || chars(h.lyrics) > T.HINT_LYRICS)) return false;
  return true;
}

return {T, ROW_ID, ROW_KIND, VOCAL, drawable, box, glyph, split, reading, plan, lineWidth, decodedBytes, fits, pick,
  jamo, distance, allowed, tokens, vocabulary, suggest, apply, lyricWords, cleanWord, row, words, corrected, learn, addWord, removeWord,
  parse, combine, hints, hintsOk};
});
