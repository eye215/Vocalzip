/* 레슨 녹음에서 디렉션마다 그 구간 찾기 (owner 2026-12-08: "레슨 곡녹음한거중에도 대표 선택해가지고 어떤구간 지적한거 before로
 * 자동으로 못들어가나", then "아니 구간별로 붙여야지 녹음도"): pure helpers, also loaded by the Node tests and by
 * app/take-segment-worker.js. Nothing here touches the DOM, storage or the network; the screen (app/take-segments.js)
 * decodes the recording and reads the converted score, this file only does the arithmetic, on the device.
 *
 * A lesson recording is not a performance: the singer stops, restarts from a later measure, repeats one phrase many
 * times and talks in between. So unless the recording is a run-through (see "the whole song in order" below: then the
 * whole song IS aligned in order, as app/score-autosync-model.js does for an MR), each 디렉션's excerpt is searched on its own:
 *  1. The recording → chroma (12 pitch classes) 10 times a second (FFT of a Hann window on the sound brought down to
 *     ≤ 11 kHz; 60–2100 Hz). Only the chroma is kept: 30 minutes are about 0.9 MB, whatever the file was.
 *  2. Each 디렉션 → an excerpt of the score: its measures plus about one measure before and after (lead-in / lead-out),
 *     more after (then before) until it is at least 8 s long (a first bar has no lead-in; one bar alone matches anywhere),
 *     in two variants: the accompaniment only (the sung part left out, as the MR alignment does) and with the sung part
 *     (a voice + piano lesson recording has both; the better of the two is kept). The score frames are the autosync
 *     model's (each note with its fifth and third a little, a note strongest as it starts).
 *  3. Subsequence DTW of the excerpt (rows) against the whole recording (columns, any start and end), steps (1,1) (2,1)
 *     (1,2): the singing may be from half to twice the excerpt's pace, at two pace guesses. The lead-in and lead-out
 *     rows may be skipped at a fixed cost (a restart right at the 디렉션's measure has no lead-in). Every path adds one
 *     cost per excerpt row, so paths of any length compare. Only rolling rows are kept: memory is a few columns wide.
 *     First coarse (2.5 frames a second, the four transpositions the recording's pitch profile ranks first), then the
 *     best few windows again at 10 frames a second, only around themselves.
 *  4. The lesson's key: the transposition most excerpts match best in; a window in another key costs a little more
 *     and is never called sure.
 *  5. Up to 3 windows that do not overlap, each with a confidence: how much better the excerpt matched there than it
 *     typically matches elsewhere in the recording (with its lead-in / lead-out, and the 디렉션's measures alone) and
 *     than chance. The good ones come first, earliest first: 전 is the singing BEFORE the 디렉션. A short excerpt in
 *     a long recording of the same key can match a wrong place well: such a window is offered as "확인이 필요해요".
 *     Never sure: a window in another key than the lesson's, or for thin measures (under 3 s, or under 4 pitch classes).
 *     Windows in another key are offered only when nothing in the lesson's key is worth a listen.
 *
 *   excerpt(tl, {from, to}, {lead}) · chroma(samples, rate) · search(rec, items) · run(samples, rate, items, {scores})
 *   wholeAlign(audio, timelines) · wholeSections(whole, {from, to}): the whole song in order, tried first (see below)
 * A section is stored on the take row as start / end seconds; the recording itself is never cut or changed. */
(function (root, factory) {
  const api = factory(typeof module === 'object' && module.exports ? require('./score-autosync-model.js') : root.VzipScoreAutoSync);
  if (typeof module === 'object' && module.exports) module.exports = api; else root.VzipTakeSegmentModel = api;
})(typeof self !== 'undefined' ? self : globalThis, AS => {
'use strict';
const VERSION = 1;
const FPS = 10, POOL = 4, TARGET_RATE = 11025, FMIN = 60, FMAX = 2100;
const SKIP = .4, ONE_SILENT = .55, KEYS = 4, SCALES = [.8, 1.3], COARSE_PICKS = 8, BAND = 3, MAX = 5, PAD = .5;
const GOOD = .75, CHECK = .35, KEY_COST = .08, CONTEXT = 8, THIN_SECONDS = 3, THIN_PCS = 4;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round2 = v => Math.round(v * 100) / 100;

/* ---------- the score excerpt ---------- */
/** The 디렉션's measures in a timeline (app/score-autosync-model.js timeline: play steps of measure boxes `m`, notes in
 * seconds at the written tempo). from / to: the boxes (ords) of its first and last measure. The first time the music
 * plays `from` is used, with `lead` steps before and after. → {notes:[{t, d, midi, w?}] from 0, length, core:[a, b]}
 * (the 디렉션's own measures inside the excerpt, in seconds) or null when the score does not have the measure. */
function excerpt(tl, {from, to = from} = {}, {lead = 1} = {}) {
  const steps = tl?.steps || [];
  const k0 = steps.findIndex(s => s.m === from);
  if (k0 < 0) return null;
  let k1 = k0;
  if (to !== from) { const k = steps.findIndex((s, i) => i >= k0 && s.m === to); if (k >= 0 && k - k0 < 64) k1 = k; }
  let a = Math.max(0, k0 - lead), b = Math.min(steps.length - 1, k1 + lead);
  // At least CONTEXT seconds of music around the measures (owner 2026-12-09: a 1마디 디렉션 was found near the end of a
  // lesson recording): a measure at the start of the song has no lead-in, and one or two measures alone (an intro bar,
  // a held chord) match some other place of the song just as well. More measures after it (then before it) are added
  // until the excerpt is long enough; like the lead-in and lead-out they may be skipped, at a cost.
  while (steps[b].t1 - steps[a].t0 < CONTEXT && (b < steps.length - 1 || a > 0)) {
    if (b < steps.length - 1 && (b - k1 <= k0 - a || a === 0)) b++; else a--;
  }
  const t0 = steps[a].t0, t1 = steps[b].t1, notes = [];
  for (const nt of tl.notes || []) {
    if (nt.t >= t1 || nt.t + nt.d <= t0) continue;
    const s = Math.max(nt.t, t0), e = Math.min(nt.t + nt.d, t1);
    if (e - s > .01) notes.push(nt.w == null ? {t:s - t0, d:e - s, midi:nt.midi} : {t:s - t0, d:e - s, midi:nt.midi, w:nt.w});
  }
  if (!notes.length) return null;
  const core = [steps[k0].t0 - t0, steps[k1].t1 - t0];
  // Thin: the measures themselves are short or hold few different pitch classes — they can sound the same as another
  // place of the song, so a window found for them is never called sure without a listen.
  const pcs = new Set(notes.filter(n => n.t < core[1] && n.t + n.d > core[0]).map(n => ((Math.round(n.midi) % 12) + 12) % 12));
  return {notes, length:t1 - t0, core, thin:core[1] - core[0] < THIN_SECONDS || pcs.size < THIN_PCS};
}

/* ---------- the recording in frames ---------- */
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
/** Mono samples → {n, fps, chroma (n×12, unit length, zero when silent), silent (0/1), seconds}. The samples are read
 * in place (never copied whole); onProgress(0–1) now and then. */
function chroma(samples, sampleRate, {fps = FPS, onProgress = () => {}, peaks = false} = {}) {
  const factor = Math.max(1, Math.round(sampleRate / TARGET_RATE)), rate = sampleRate / factor, len = Math.floor(samples.length / factor);
  const at = factor === 1 ? i => samples[i] : i => { let s = 0; const o = i * factor; for (let k = 0; k < factor; k++) s += samples[o + k]; return s / factor; };
  let size = 1024; while (size < rate * .15 && size < 4096) size <<= 1;
  const tables = fftTables(size), hop = rate / fps, n = Math.max(0, Math.floor(len / hop));
  const win = new Float32Array(size); for (let i = 0; i < size; i++) win[i] = .5 - .5 * Math.cos(2 * Math.PI * i / size);
  const lo = Math.max(1, Math.floor(FMIN * size / rate)), hi = Math.min(size / 2 - 1, Math.ceil(FMAX * size / rate));
  const pcA = new Uint8Array(hi + 1), pcB = new Uint8Array(hi + 1), wA = new Float32Array(hi + 1);
  for (let k = lo; k <= hi; k++) {
    const midi = 69 + 12 * Math.log2(k * rate / size / 440), near = Math.round(midi), off = midi - near;
    pcA[k] = ((near % 12) + 12) % 12; pcB[k] = (((near + (off > 0 ? 1 : -1)) % 12) + 12) % 12; wA[k] = 1 - Math.abs(off);
  }
  const out = new Float32Array(n * 12), energy = new Float32Array(n), silent = new Uint8Array(n), re = new Float32Array(size), im = new Float32Array(size);
  const mag = peaks ? new Float32Array(hi + 2) : null, tmp = peaks ? new Float32Array(hi - lo + 1) : null;
  for (let j = 0; j < n; j++) {
    const c = Math.round(j * hop) - size / 2;
    for (let i = 0; i < size; i++) { const q = c + i; re[i] = q >= 0 && q < len ? at(q) * win[i] : 0; im[i] = 0; }
    fft(re, im, tables);
    let e = 0; const o = j * 12;
    if (peaks) e = AS.peakChroma(re, im, lo, hi, out, o, pcA, pcB, wA, mag, tmp);
    else for (let k = lo; k <= hi; k++) {
      const m = Math.sqrt(re[k] * re[k] + im[k] * im[k]), v = Math.sqrt(m);
      e += m * m; out[o + pcA[k]] += v * (.5 + .5 * wA[k]); out[o + pcB[k]] += v * (.5 - .5 * wA[k]);
    }
    energy[j] = e;
    if ((j & 511) === 0) onProgress(j / n);
  }
  const sorted = Float32Array.from(energy).sort(), loud = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(.95 * sorted.length))] : 0, floor = Math.max(loud * 1e-3, 1e-9);
  for (let j = 0; j < n; j++) {
    const o = j * 12;
    if (energy[j] < floor) { silent[j] = 1; out.fill(0, o, o + 12); continue; }
    let s = 0; for (let p = 0; p < 12; p++) s += out[o + p] * out[o + p];
    s = Math.sqrt(s) || 1; for (let p = 0; p < 12; p++) out[o + p] /= s;
  }
  onProgress(1);
  return {n, fps, chroma:out, silent, seconds:len / rate};
}
/** `f` frames averaged into one, unit length again (a frame more than half silent is silent). */
function pool(feat, f) {
  if (f <= 1) return feat;
  const n = Math.max(1, Math.ceil(feat.n / f)), out = new Float32Array(n * 12), silent = new Uint8Array(n);
  for (let j = 0; j < n; j++) {
    let quiet = 0, count = 0;
    for (let i = j * f; i < Math.min(feat.n, (j + 1) * f); i++) { count++; if (feat.silent[i]) { quiet++; continue; } for (let p = 0; p < 12; p++) out[j * 12 + p] += feat.chroma[i * 12 + p]; }
    let s = 0; for (let p = 0; p < 12; p++) s += out[j * 12 + p] ** 2;
    if (!(s > 0) || quiet * 2 > count) { silent[j] = 1; out.fill(0, j * 12, j * 12 + 12); continue; }
    s = Math.sqrt(s); for (let p = 0; p < 12; p++) out[j * 12 + p] /= s;
  }
  return {n, fps:feat.fps / f, chroma:out, silent};
}
/** The recording's chroma turned by `key` semitones (the score is compared as written, the recording turned back). */
function rotate(feat, key) {
  const k = ((key % 12) + 12) % 12;
  if (!k) return feat;
  const out = new Float32Array(feat.chroma.length);
  for (let j = 0; j < feat.n; j++) for (let p = 0; p < 12; p++) out[j * 12 + p] = feat.chroma[j * 12 + (p + k) % 12];
  return {...feat, chroma:out};
}
function profile(feat) { const p = new Float64Array(12); for (let j = 0; j < feat.n; j++) if (!feat.silent[j]) for (let k = 0; k < 12; k++) p[k] += feat.chroma[j * 12 + k]; const s = Math.hypot(...p) || 1; return p.map(v => v / s); }
/** Excerpt (score) frames at `fps`: the autosync model's score frames of the excerpt's notes. */
const frames = (ex, {fps = FPS, scale = 1} = {}) => AS.scoreFrames({notes:ex.notes, length:ex.length, steps:[]}, {fps, scale, key:0});
function costFn(S, A) {
  const sc = S.chroma, ac = A.chroma, ss = S.silent, as = A.silent;
  return (i, j) => {
    if (ss[i] && as[j]) return 0;
    if (ss[i] || as[j]) return ONE_SILENT;
    const a = i * 12, b = j * 12; let d = 0; for (let p = 0; p < 12; p++) d += sc[a + p] * ac[b + p];
    return 1 - d;
  };
}
/** How alike unrelated moments are (random pairs of non-silent frames): the yardstick for "matched". */
function chance(S, A, cost, draws = 1500) {
  let s = 99991 >>> 0; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const rows = [], cols = [];
  for (let i = 0; i < S.n; i++) if (!S.silent[i]) rows.push(i);
  for (let j = 0; j < A.n; j += Math.max(1, Math.floor(A.n / 4000))) if (!A.silent[j]) cols.push(j);
  if (!rows.length || !cols.length) return 1;
  let sum = 0; for (let d = 0; d < draws; d++) sum += cost(rows[Math.floor(r() * rows.length)], cols[Math.floor(r() * cols.length)]);
  return sum / draws || 1;
}

/* ---------- subsequence DTW, one excerpt against the whole recording ---------- */
/** Rolling rows: for every column j the cheapest path that ends there (cost per excerpt row, skipped rows SKIP each),
 * the column it started in and how many rows it skipped. Rows ≤ lin may be skipped at the start, rows ≥ N − 1 − lout
 * at the end. → {cost: Float32Array(M), start: Int32Array(M), skip: Uint16Array(M)} */
function sweep(cost, N, M, lin, lout) {
  let p2c = new Float32Array(M).fill(Infinity), p2s = new Int32Array(M), p2k = new Uint16Array(M), p1c = new Float32Array(M).fill(Infinity), p1s = new Int32Array(M), p1k = new Uint16Array(M);
  let cc = new Float32Array(M), cs = new Int32Array(M), ck = new Uint16Array(M);
  const endC = new Float32Array(M).fill(Infinity), endS = new Int32Array(M).fill(-1), endK = new Uint16Array(M);
  for (let i = 0; i < N; i++) {
    const fresh = i <= lin ? i * SKIP : Infinity;
    for (let j = 0; j < M; j++) {
      const c = cost(i, j);
      let best = fresh + c, from = j, skip = i;
      if (i > 0 && j > 0) { const a = p1c[j - 1] + c; if (a < best) { best = a; from = p1s[j - 1]; skip = p1k[j - 1]; } }
      if (i > 1 && j > 0) { const b = p2c[j - 1] + 2 * c; if (b < best) { best = b; from = p2s[j - 1]; skip = p2k[j - 1]; } }
      if (i > 0 && j > 1) { const d = p1c[j - 2] + c; if (d < best) { best = d; from = p1s[j - 2]; skip = p1k[j - 2]; } }
      cc[j] = best; cs[j] = from; ck[j] = skip;
    }
    if (i >= N - 1 - lout) {
      const tail = N - 1 - i;
      for (let j = 0; j < M; j++) { const v = (cc[j] + tail * SKIP) / N; if (v < endC[j]) { endC[j] = v; endS[j] = cs[j]; endK[j] = ck[j] + tail; } }
    }
    let t = p2c; p2c = p1c; p1c = cc; cc = t;
    let u = p2s; p2s = p1s; p1s = cs; cs = u;
    let w = p2k; p2k = p1k; p1k = ck; ck = w;
  }
  return {cost:endC, start:endS, skip:endK};
}
/** The same in a small window with the whole path kept: {cost (per row, skipped rows SKIP), path: column of every
 * row (NaN: skipped)}. */
function local(cost, N, M, lin, lout) {
  const D = new Float32Array(N * M).fill(Infinity), step = new Uint8Array(N * M);
  for (let i = 0; i < N; i++) {
    const fresh = i <= lin ? i * SKIP : Infinity;
    for (let j = 0; j < M; j++) {
      const c = cost(i, j), k = i * M + j;
      let best = fresh + c, s = 0;
      if (i > 0 && j > 0) { const a = D[k - M - 1] + c; if (a < best) { best = a; s = 1; } }
      if (i > 1 && j > 0) { const b = D[k - 2 * M - 1] + 2 * c; if (b < best) { best = b; s = 2; } }
      if (i > 0 && j > 1) { const d = D[k - M - 2] + c; if (d < best) { best = d; s = 3; } }
      D[k] = best; step[k] = s;
    }
  }
  let end = -1, row = -1, best = Infinity;
  for (let i = Math.max(0, N - 1 - lout); i < N; i++) for (let j = 0; j < M; j++) { const v = D[i * M + j] + (N - 1 - i) * SKIP; if (v < best) { best = v; end = j; row = i; } }
  if (end < 0) return null;
  const path = new Float32Array(N).fill(NaN);
  let i = row, j = end;
  while (i >= 0) {
    path[i] = j;
    const s = step[i * M + j];
    if (s === 0) break;
    if (s === 1) { i--; j--; } else if (s === 2) { path[i - 1] = j - .5; i -= 2; j--; } else { i--; j -= 2; }
  }
  return {cost:best / N, path};
}

/* ---------- the search ---------- */
/** The transpositions worth trying, best first: the excerpts' pitch-class profile against the recording's. */
function keysFor(rec, items, keys = KEYS) {
  const all = {notes:[], length:0, core:[0, 0]};
  for (const it of items) for (const v of (it.variants || []).slice(0, 1)) { for (const nt of v.notes) all.notes.push({...nt, t:nt.t + all.length}); all.length += v.length; }
  if (!all.notes.length) return [0];
  const sp = profile(frames(all, {fps:2})), ap = profile(rec);
  return Array.from({length:12}, (_, k) => { let d = 0; for (let p = 0; p < 12; p++) d += sp[p] * ap[(p + k) % 12]; return {k, d}; }).sort((a, b) => b.d - a.d).slice(0, keys).map(x => x.k);
}
const leadRows = (ex, r) => [Math.max(0, Math.floor(ex.core[0] * r) - 1), Math.max(0, Math.floor((ex.length - ex.core[1]) * r) - 1)];
/** Pass 1 for one item: every variant × pace × key over the whole (coarse) recording. → {configs, outs} where each out
 * is the sweep with `rel` (cost against chance, skips included) and `mrel` (the matched rows only, against chance). */
function sweepItem(item, {keys, coarse, turned, fps}) {
  const configs = [], outs = [];
  item.variants.forEach((ex, v) => { for (const scale of SCALES) for (const key of keys) configs.push({v, scale, key}); });
  for (const cfg of configs) {
    const ex = item.variants[cfg.v], S = pool(frames(ex, {fps, scale:cfg.scale}), POOL), A = turned.get(cfg.key), M = coarse.n;
    if (S.n < 2 || S.n > M * 2 - 1) { outs.push(null); continue; }
    const cost = costFn(S, A), ch = chance(S, A, cost), [lin, lout] = leadRows(ex, coarse.fps * cfg.scale), out = sweep(cost, S.n, M, lin, lout);
    const rel = new Float32Array(M), mrel = new Float32Array(M);
    for (let j = 0; j < M; j++) { rel[j] = out.cost[j] / ch; const m = S.n - out.skip[j]; mrel[j] = m > 0 ? (out.cost[j] * S.n - out.skip[j] * SKIP) / m / ch : Infinity; }
    outs.push({rel, mrel, start:out.start});
  }
  return {configs, outs};
}
/** The key most items match best in (a lesson is usually sung in one key): the lowest sum of each item's best rel. */
function mainKey(sweeps, keys) {
  let bestKey = keys[0], bestSum = Infinity;
  for (const k of keys) {
    let sum = 0;
    for (const s of sweeps) { let m = Infinity; s.configs.forEach((c, i) => { if (c.key !== k || !s.outs[i]) return; for (const v of s.outs[i].rel) if (v < m) m = v; }); sum += Number.isFinite(m) ? m : 2; }
    if (sum < bestSum) { bestSum = sum; bestKey = k; }
  }
  return bestKey;
}
/** Pass 2 for one item: the cheapest windows (another key than the lesson's costs KEY_COST more), each again at the
 * fine rate around itself, with a confidence. → {id, candidates:[{start, end, coreStart, coreEnd, confidence, good,
 * key, variant}], status:'good'|'check'|'none'} — the good ones earliest first, then the others by confidence. */
function pick(rec, item, {configs, outs}, {coarse, turned, key:main}) {
  const M = coarse.n, best = new Float32Array(M).fill(Infinity), mbest = new Float32Array(M).fill(Infinity), bestStart = new Int32Array(M).fill(-1), bestCfg = new Int16Array(M).fill(-1);
  outs.forEach((o, ci) => {
    if (!o) return;
    const extra = configs[ci].key === main ? 0 : KEY_COST;
    for (let j = 0; j < M; j++) { const v = o.rel[j] + extra; if (v < best[j]) { best[j] = v; mbest[j] = o.mrel[j] + extra; bestStart[j] = o.start[j]; bestCfg[j] = ci; } }
  });
  // How this excerpt matches where it is not: the median over the recording.
  const finite = Array.from(mbest).filter(Number.isFinite).sort((a, b) => a - b);
  const background = finite.length ? finite[Math.floor(finite.length / 2)] : 1;
  const order = Array.from({length:M}, (_, j) => j).filter(j => Number.isFinite(best[j])).sort((a, b) => best[a] - best[b]);
  const picks = [];
  for (const j of order) {
    const s = bestStart[j];
    if (picks.some(p => s <= p.e && j >= p.s)) continue;
    picks.push({s, e:j, rel:best[j], mrel:mbest[j], cfg:configs[bestCfg[j]]});
    if (picks.length >= COARSE_PICKS) break;
  }
  // The 디렉션's own measures alone over the whole recording, per setting used: how well they match where they match
  // best, typically (the yardstick for one window: a short excerpt matches something everywhere).
  const coreRel = new Map();
  const coreOf = cfg => {
    const id = cfg.v + ':' + cfg.scale + ':' + cfg.key;
    if (coreRel.has(id)) return coreRel.get(id);
    const ex = item.variants[cfg.v], core = {notes:ex.notes.filter(n => n.t < ex.core[1] && n.t + n.d > ex.core[0]).map(n => ({...n, t:Math.max(0, n.t - ex.core[0]), d:Math.min(n.t + n.d, ex.core[1]) - Math.max(n.t, ex.core[0])})), length:ex.core[1] - ex.core[0]};
    const S = pool(frames(core, {fps:rec.fps, scale:cfg.scale}), POOL), A = turned.get(cfg.key);
    let out = null;
    if (S.n >= 2 && S.n <= M * 2 - 1) {
      const cost = costFn(S, A), ch = chance(S, A, cost), sw = sweep(cost, S.n, M, 0, 0), rel = sw.cost.map(v => v / ch);
      const sorted = Array.from(rel).filter(Number.isFinite).sort((a, b) => a - b);
      out = {rel, bg:sorted.length ? sorted[Math.floor(sorted.length / 2)] : 1};
    }
    coreRel.set(id, out); return out;
  };
  const found = [];
  for (const p of picks) {
    const ex = item.variants[p.cfg.v], a = Math.max(0, p.s * POOL - BAND * rec.fps), b = Math.min(rec.n, (p.e + 1) * POOL + BAND * rec.fps);
    if (b - a < 2) continue;
    const A = sub(rec, a, b, p.cfg.key);
    // Both pace guesses again (the coarse pass may have picked the rougher one).
    let fit = null;
    for (const scale of [p.cfg.scale, ...SCALES.filter(x => x !== p.cfg.scale)]) {
      const S = frames(ex, {fps:rec.fps, scale}), cost = costFn(S, A), r = rec.fps * scale, [lin, lout] = leadRows(ex, r), w = local(cost, S.n, A.n, lin, lout);
      if (w && (!fit || w.cost < fit.w.cost)) fit = {S, cost, r, w};
    }
    if (!fit) continue;
    const {S, cost, r, w} = fit, ch = chance(S, A, cost, 600);
    const c0 = Math.min(S.n - 1, Math.round(ex.core[0] * r)), c1 = Math.max(c0, Math.min(S.n - 1, Math.ceil(ex.core[1] * r) - 1));
    // The 디렉션's own measures (the lead-in and lead-out only help to find them).
    let sum = 0, cnt = 0; for (let i = c0; i <= c1; i++) if (Number.isFinite(w.path[i])) { sum += cost(i, Math.round(w.path[i])); cnt++; }
    const col = i => { for (let k = i; k < S.n; k++) if (Number.isFinite(w.path[k])) return w.path[k]; for (let k = i; k >= 0; k--) if (Number.isFinite(w.path[k])) return w.path[k]; return 0; };
    const coreStart = (a + col(c0)) / rec.fps, coreEnd = (a + col(c1) + 1) / rec.fps;
    // Confidence: the sung rows against chance (here, finely) and against the rest of the recording (coarse).
    const fineGood = 1 - (cnt ? sum / cnt : 1) / (ch || 1), stand = background > 0 ? (background - p.mrel) / background : 0;
    const cr = coreOf(p.cfg), endCol = Math.round(coreEnd * coarse.fps);
    let cv = Infinity; if (cr) for (let j = Math.max(0, endCol - 2); j <= Math.min(M - 1, endCol + 2); j++) cv = Math.min(cv, cr.rel[j]);
    const coreStand = cr && Number.isFinite(cv) ? (cr.bg - cv) / cr.bg : 0;
    let conf = round2(clamp(.45 * clamp((stand - .15) / .25, 0, 1) + .3 * clamp((coreStand - .3) / .25, 0, 1) + .25 * clamp((fineGood - .3) / .3, 0, 1), 0, 1));
    // Another key than the rest of the lesson: never sure without a listen.
    if (p.cfg.key !== main) conf = Math.min(conf, round2(GOOD - .05));
    // A thin excerpt (see excerpt()): never sure without a listen either.
    if (ex.thin) conf = Math.min(conf, round2(GOOD - .05));
    found.push({start:round2(Math.max(0, coreStart - PAD)), end:round2(Math.min(rec.seconds, coreEnd + PAD)), coreStart:round2(coreStart), coreEnd:round2(coreEnd),
      confidence:conf, good:conf >= GOOD, inKey:p.cfg.key === main, key:p.cfg.key > 6 ? p.cfg.key - 12 : p.cfg.key, variant:p.cfg.v ? 'voice' : 'accompaniment',
      stats:{rel:round2(p.rel), stand:round2(stand), core:round2(coreStand), fine:round2(fineGood)}});
  }
  // Windows that overlap after refining: the more confident one stays.
  const kept = [];
  for (const f of found.sort((x, y) => y.confidence - x.confidence)) if (!kept.some(k => f.coreStart < k.coreEnd && f.coreEnd > k.coreStart)) kept.push(f);
  // Up to MAX (5, so a phrase sung many times can still give a 후 after the 전): the good ones by time, then the ones
  // worth a listen; a window below CHECK is offered only when nothing better was found.
  // A window in another key than the lesson's is offered only when nothing in the lesson's key is worth a listen.
  const inKey = kept.filter(f => f.inKey && f.confidence >= CHECK), pool2 = inKey.length ? kept.filter(f => f.inKey) : kept;
  const goods = pool2.filter(f => f.good).sort((x, y) => x.coreStart - y.coreStart);
  const rest = pool2.filter(f => !f.good).sort((x, y) => y.confidence - x.confidence || x.coreStart - y.coreStart);
  const worth = rest.filter(f => f.confidence >= CHECK);
  const candidates = [...goods, ...(goods.length || worth.length ? worth : rest)].slice(0, MAX).map(({inKey:_, ...f}) => f), top = candidates[0];
  return {id:item.id, candidates, status:top?.good ? 'good' : top && top.confidence >= CHECK ? 'check' : 'none'};
}
/** Frames a..b of the recording, turned by `key`. */
function sub(rec, a, b, key) {
  const n = b - a, k = ((key % 12) + 12) % 12, out = new Float32Array(n * 12), silent = rec.silent.slice(a, b);
  for (let j = 0; j < n; j++) for (let p = 0; p < 12; p++) out[j * 12 + p] = rec.chroma[(a + j) * 12 + (p + k) % 12];
  return {n, fps:rec.fps, chroma:out, silent};
}
/** Every item in the recording. items: [{id, variants:[excerpt…]}] (an item without variants gets status 'none').
 * onProgress(0–1) as items are done. → [{id, candidates, status}] in the items' order. */
function search(rec, items, {onProgress = () => {}, keys = null} = {}) {
  const usable = items.filter(it => it?.variants?.length);
  const ks = keys || keysFor(rec, usable), coarse = pool(rec, POOL), turned = new Map(ks.map(k => [k, rotate(coarse, k)]));
  const sweeps = new Map();
  usable.forEach((it, i) => { sweeps.set(it, sweepItem(it, {keys:ks, coarse, turned, fps:rec.fps})); onProgress(.8 * (i + 1) / usable.length); });
  const key = mainKey([...sweeps.values()], ks);
  return items.map((it, i) => {
    const out = sweeps.has(it) ? pick(rec, it, sweeps.get(it), {coarse, turned, key}) : {id:it?.id, candidates:[], status:'none'};
    onProgress(.8 + .2 * (i + 1) / items.length);
    return out;
  });
}
/* ---------- the whole song in order (owner 2026-12-09: "반복이 많은데 이 노래", "순서대로 어떻게 맞춰 봐") ----------
 * A recording that sings the song through (a practice run over the MR, a run-through in a lesson) is aligned with the
 * whole score at once, in the order the music is played (repeats, endings, D.S. unfolded), the way the MR is aligned
 * (app/score-autosync-model.js align): both go forward only, so a chorus that comes back is the second chorus there and
 * measure 1 cannot land near the end. Every play step gets its time; a 디렉션's measures get one section per time they
 * are played. Used when the person says the recording is a run-through, or by itself when it clearly is (see below) —
 * a lesson recording that stops and restarts keeps the search per 디렉션 above. Both the recording's chroma here and
 * the search's use spectral peaks only (AS.peakChroma): a phone recording's noise floor otherwise flattens them. */
// Used by itself only when it is clearly a run-through: a high 맞춤 점수 AND few measures unsure. On a real phone recording
// (noise under the voice) a right alignment scores low too, and a lesson that stops can score high on the 맞춤 점수 alone,
// so the person says it: runThrough (처음부터 끝까지 부른 녹음) uses the alignment unless it is clearly another piece.
const WHOLE_FROM = .75, WHOLE_LOW = .2, WHOLE_COVER = .6, WHOLE_MAX_RATIO = 2.5;
/** → {ok, result, variant, tl} for the best of the score's timelines (the accompaniment; with the sung part). */
function wholeAlign(audio, timelines, {runThrough = false} = {}) {
  let best = null;
  for (const [variant, tl] of timelines) {
    if (!tl?.steps?.length || !tl.notes?.length) continue;
    if (audio.seconds > Math.max(8 * 60, tl.length * WHOLE_MAX_RATIO)) continue; // far longer than the song: not a run-through
    let r = null; try { r = AS.align(audio, tl); } catch { r = null; }
    if (r && r.verdict !== 'bad' && (!best || r.stats.score > best.result.stats.score)) best = {result:r, variant, tl};
  }
  if (!best) return {ok:false};
  const st = best.result.stats, low = best.result.low / Math.max(1, best.result.sure.length);
  return {...best, ok:runThrough || (st.score >= WHOLE_FROM && low <= WHOLE_LOW && st.coverage >= WHOLE_COVER)};
}
/** The sections of measures ords {from, to} along a whole alignment: one per time the music plays `from` (through `to`). */
function wholeSections(w, {from, to = from}) {
  const {result:r, tl} = w, steps = tl.steps, out = [];
  for (let k = 0; k < steps.length; k++) {
    if (steps[k].m !== from) continue;
    let e = k;
    if (to !== from) { const j = steps.findIndex((s, i) => i >= k && i - k < 64 && s.m === to); if (j >= 0) e = j; }
    const start = r.anchors[k]?.t, end = e + 1 < steps.length ? r.anchors[e + 1]?.t : r.end;
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    const sure = Math.min(...r.sure.slice(k, e + 1));
    const confidence = round2(clamp(sure * clamp(r.stats.score / .75, 0, 1), 0, 1));
    out.push({start:round2(Math.max(0, start - PAD)), end:round2(end + PAD), coreStart:round2(start), coreEnd:round2(end), confidence,
      good:r.verdict === 'good' && sure >= AS.SURE, key:r.key, variant:w.variant, by:'whole'});
    k = e;
  }
  return out;
}
/** Chroma and search in one go (what the worker runs), with timings. scores: [{acc, all}] (timelines of each song's
 * score, items point at theirs with `score` and carry their measures as `ords`): the whole-song alignment is tried
 * first; the items it places are done, the others are searched per 디렉션. */
function run(samples, sampleRate, items, {onProgress = () => {}, scores = []} = {}) {
  const t0 = Date.now();
  const done = new Map(), wholes = [];
  const want = (scores || []).map((sc, i) => sc && items.some(it => it?.score === i && it.ords) ? i : -1).filter(i => i >= 0);
  if (want.length) {
    const audio = AS.features(samples, sampleRate, {peaks:true, onProgress:p => onProgress(p * .25)});
    for (const i of want) {
      const w = wholeAlign(audio, [['accompaniment', scores[i].acc], ['voice', scores[i].all]], {runThrough:!!scores[i].runThrough});
      wholes.push({score:i, ok:!!w.ok, asked:!!scores[i].runThrough, stats:w.result?.stats || null, variant:w.variant || ''});
      if (!w.ok) continue;
      for (const it of items) {
        if (it?.score !== i || !it.ords) continue;
        const candidates = wholeSections(w, it.ords).slice(0, MAX);
        if (candidates.length) done.set(it.id, {id:it.id, candidates, status:candidates.some(c => c.good) ? 'good' : 'check', by:'whole'});
      }
    }
  }
  const t1 = Date.now(), base = want.length ? .3 : 0;
  const rest = items.filter(it => !done.has(it?.id));
  let rec = null, found = [];
  if (rest.length) {
    rec = chroma(samples, sampleRate, {peaks:true, onProgress:p => onProgress(base + p * (1 - base) * .5)});
    found = search(rec, rest, {onProgress:p => onProgress(base + (1 - base) * (.5 + p * .5))});
  }
  const byId = new Map(found.map(r => [r.id, r]));
  const results = items.map(it => done.get(it?.id) || byId.get(it?.id) || {id:it?.id, candidates:[], status:'none'});
  return {version:VERSION, seconds:round2(rec ? rec.seconds : samples.length / sampleRate), results, wholes, timing:{whole:t1 - t0, search:Date.now() - t1}};
}
/** "1:12" */
const clock = s => { const v = Math.max(0, Math.round(Number(s) || 0)); return Math.floor(v / 60) + ':' + String(v % 60).padStart(2, '0'); };

return {VERSION, FPS, GOOD, CHECK, PAD, MAX, excerpt, chroma, pool, search, run, wholeAlign, wholeSections, keysFor, clock};
});
