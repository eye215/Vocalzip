/* VOCAL.zip 전체 보기 (ovw1, 2026-11-30): the whole-recording overview strip above the pitch chart of the 녹음 화면 › 자세히
 * (app/analysis.js). Pure functions (also loaded by the Node tests); nothing here reads or writes saved data.
 *   range(curve)               the chart's y-range: a semitone grid 150 cent beyond the lowest/highest sung pitch
 *   columns(curve, width)      the curve downsampled to `width` pixel columns, min/max per column so short peaks survive
 *   noteClass(dev)             the note colour rule: ±20 cent ok, ±35 warn, anything beyond bad
 *   segments(curve, fps)       sung parts (voiced runs, gaps under 0.25 s joined) of at least 1 s
 *   windowOf(...)              the seconds the scrolling chart currently shows
 *   clock / total / valueText  "1:23" (floored), "3:36" (the whole length, rounded), "1:23 / 3:36" */
(function (root, factory) { const api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else root.VzipPitchOverview = api; })(typeof self !== 'undefined' ? self : globalThis, () => {
'use strict';
const ok = v => typeof v === 'number' && Number.isFinite(v);

/** {lo, hi} in cents, or null when nothing was sung. A loop (not Math.min(...)) so a 15-minute curve is fine. */
function range(curve) {
  let min = Infinity, max = -Infinity;
  for (const v of curve || []) if (ok(v)) { if (v < min) min = v; if (v > max) max = v; }
  if (min === Infinity) return null;
  return {lo:Math.floor((min - 150) / 100) * 100, hi:Math.ceil((max + 150) / 100) * 100};
}

/** One entry per pixel column: {min, max} of the sung frames that fall in it, or null (nothing sung there).
 * Every frame lands in exactly one column, so a one-frame peak is never lost. */
function columns(curve, width) {
  const n = (curve || []).length, w = Math.max(0, Math.floor(width)), out = new Array(w).fill(null);
  if (!n || !w) return out;
  for (let i = 0; i < n; i++) {
    const v = curve[i]; if (!ok(v)) continue;
    const c = Math.min(w - 1, Math.floor(i * w / n)), col = out[c];
    if (!col) out[c] = {min:v, max:v}; else { if (v < col.min) col.min = v; if (v > col.max) col.max = v; }
  }
  return out;
}

const noteClass = dev => { const a = Math.abs(Number(dev) || 0); return a <= 20 ? 'ok' : a <= 35 ? 'warn' : 'bad'; };

/** Sung parts as [{start, end}] in seconds: voiced runs, with gaps shorter than `joinGap` (consonants, a quick
 * breath) joined, kept when they last at least `minSeconds`. */
function segments(curve, fps, {minSeconds = 1, joinGap = .25} = {}) {
  const out = [], n = (curve || []).length; if (!n || !(fps > 0)) return out;
  let start = -1, last = -1;
  const close = () => { if (start >= 0 && (last + 1 - start) / fps >= minSeconds) out.push({start:start / fps, end:(last + 1) / fps}); };
  for (let i = 0; i < n; i++) {
    if (!ok(curve[i])) continue;
    if (start < 0) start = i;
    else if ((i - last - 1) / fps >= joinGap) { close(); start = i; }
    last = i;
  }
  close();
  return out;
}

/** The seconds the scrolling chart shows: {start, end, center}. */
function windowOf(scrollLeft, clientWidth, scrollWidth, duration) {
  const d = Math.max(0, Number(duration) || 0), sw = Math.max(1, Number(scrollWidth) || 1);
  const start = Math.max(0, Math.min(d, (Number(scrollLeft) || 0) / sw * d)), end = Math.max(start, Math.min(d, ((Number(scrollLeft) || 0) + (Number(clientWidth) || 0)) / sw * d));
  return {start, end, center:(start + end) / 2};
}
/** scrollLeft that puts second `t` in the middle of the chart (clamped to what the box can scroll). */
const scrollFor = (t, clientWidth, scrollWidth, duration) => {
  const d = Number(duration) || 0; if (!(d > 0)) return 0;
  return Math.max(0, Math.min(Math.max(0, scrollWidth - clientWidth), t / d * scrollWidth - clientWidth / 2));
};

const clock = s => { const t = Math.max(0, Math.floor(Number(s) || 0)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
/** The whole length is rounded (a 19.95 s analysis reads 0:20, like the player); a position is floored. */
const total = d => clock(Math.round(Number(d) || 0));
const valueText = (t, duration) => clock(t) + ' / ' + total(duration);

return {range, columns, noteClass, segments, windowOf, scrollFor, clock, total, valueText};
});
