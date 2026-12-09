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
    const next = e + 1 < steps.length ? r.anchors[e + 1]?.t : NaN;
    // An anchor with its own end (melody alignment) says where the measure ends, or that it is not in the recording.
    let start = r.anchors[k]?.t, end = Number.isFinite(next) ? next : r.anchors[e] && 'end' in r.anchors[e] ? r.anchors[e].end : e + 1 >= steps.length ? r.end : NaN;
    // Partly in the recording (it starts or stops inside these measures): the part that is (melody alignment).
    if (Number.isFinite(r.from) && !Number.isFinite(start) && Number.isFinite(end) && end > r.from + 1) start = r.from;
    if (Number.isFinite(r.to) && Number.isFinite(start) && !Number.isFinite(end) && start < r.to - 1) end = r.to;
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    const sure = Math.min(...r.sure.slice(k, e + 1));
    const confidence = round2(clamp(sure * clamp(r.stats.score / .75, 0, 1), 0, 1));
    out.push({start:round2(Math.max(0, start - PAD)), end:round2(end + PAD), coreStart:round2(start), coreEnd:round2(end), confidence,
      good:r.verdict === 'good' && sure >= AS.SURE, key:r.key, variant:w.variant, by:'whole'});
    k = e;
  }
  return out;
}
/* ---------- the sung melody, exact pitch (owner 2026-12-09: "노래가 어디부터 시작인지 측정해야지", "잘릴수도 있는거고") ----------
 * A phone recording of a voice with a quiet piano: chroma (the pitch classes of everything) barely tells where in the
 * song it is, the voice's own pitch, exact (not only its class), does. Per frame: how strong each MIDI pitch 48–88 is
 * (harmonic sum over the frame's log spectrum, relative to the frame's own floor) against the other pitches in that
 * frame (z). It is aligned with the score's sung part by a local alignment free at both ends on both sides: the
 * recording may start or stop anywhere in the song (cut), with talk before and after. */
const MEL_LO = 48, MEL_HI = 88, MEL_N = MEL_HI - MEL_LO + 1, MEL_FPS = 10, MEL_RATE = 8000, MEL_MAX_CELLS = 4e7;
const MEL_HARM = [[1, 1], [2, .8], [3, .6], [4, .45], [5, .35]], MEL_TH = .2, MEL_REST = -.05, MEL_OCTAVE = .3, MEL_CAP = 3;
// Used by itself (without the person saying it is a run-through) only when its notes clearly fit, nearly all the song's
// sung part is in it, at an even pace (a lesson that sings measures 1–8 and then 3–6 again is not); asked (runThrough:
// 곡을 순서대로 쭉 부른 녹음, which may start or stop mid-song), only a clearly wrong one is refused.
const MEL_AUTO = .6, MEL_ASKED = .25, MEL_COVER = .8, MEL_EXTRA = 2, MEL_LOW = .3, MEL_LOW_SHARE = .15, MEL_STEADY = .85;
/** Mono samples → {n, fps, z (n × MEL_N: each pitch's strength against the frame's others), sound (0/1 a frame), seconds}. */
function salience(samples, sampleRate, {fps = MEL_FPS, onProgress = () => {}} = {}) {
  const factor = Math.max(1, Math.round(sampleRate / MEL_RATE)), rate = sampleRate / factor;
  let x = samples;
  if (factor > 1) {
    const out = new Float32Array(Math.floor(samples.length / factor));
    for (let i = 0, j = 0; j < out.length; j++) { let s = 0; for (let k = 0; k < factor; k++) s += samples[i++]; out[j] = s / factor; }
    x = out;
  }
  let size = 256; while (size < rate * .24) size <<= 1;
  const half = size >> 1, tables = fftTables(size), hop = rate / fps, n = Math.max(0, Math.floor(x.length / hop));
  const win = new Float32Array(size); for (let i = 0; i < size; i++) win[i] = .5 - .5 * Math.cos(2 * Math.PI * i / size);
  const bins = [];
  for (let m = 0; m < MEL_N; m++) {
    const f = 440 * 2 ** ((MEL_LO + m - 69) / 12), row = [];
    for (const [h, w] of MEL_HARM) { const k = Math.round(f * h * size / rate); if (k >= half - 1) break; row.push(k, w); }
    bins.push(row);
  }
  const z = new Float32Array(n * MEL_N), energy = new Float32Array(n), re = new Float32Array(size), im = new Float32Array(size);
  const mag = new Float32Array(half), lm = new Float32Array(half), tmp = new Float32Array(half);
  for (let j = 0; j < n; j++) {
    const c = Math.round(j * hop) - half;
    for (let i = 0; i < size; i++) { const q = c + i; re[i] = q >= 0 && q < x.length ? x[q] * win[i] : 0; im[i] = 0; }
    fft(re, im, tables);
    let en = 0;
    for (let k = 0; k < half; k++) { mag[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]); tmp[k] = mag[k]; en += mag[k] * mag[k]; }
    energy[j] = en;
    tmp.sort();
    const floor = tmp[half >> 1] + 1e-9;
    for (let k = 0; k < half; k++) lm[k] = Math.log1p(mag[k] / floor);
    const o = j * MEL_N; let s = 0, s2 = 0;
    for (let m = 0; m < MEL_N; m++) {
      const row = bins[m]; let v = 0;
      for (let r = 0; r < row.length; r += 2) { const k = row[r]; v += row[r + 1] * Math.max(lm[k - 1], lm[k], lm[k + 1]); }
      z[o + m] = v; s += v; s2 += v * v;
    }
    const mu = s / MEL_N, sd = Math.sqrt(Math.max(1e-9, s2 / MEL_N - mu * mu));
    for (let m = 0; m < MEL_N; m++) z[o + m] = (z[o + m] - mu) / sd;
    if ((j & 255) === 0) onProgress(j / n);
  }
  onProgress(1);
  // Sound (not silence): within 40 dB of the loud part of the file.
  const sorted = Float32Array.from(energy).sort(), loud = sorted[Math.floor(sorted.length * .95)] || 0, sound = new Uint8Array(n);
  for (let j = 0; j < n; j++) sound[j] = energy[j] > loud * 1e-4 ? 1 : 0;
  return {n, fps, z, sound, seconds:x.length / rate};
}
/** The sung part's pitch per row (fps × scale rows a written second), -1 for none; the highest when several sound. */
function melRows(tl, scale, fps = MEL_FPS, key = 0) {
  const N = Math.max(1, Math.ceil(tl.length * scale * fps)), e = new Int16Array(N).fill(-1);
  for (const nt of tl.notes) {
    const a = Math.floor(nt.t * scale * fps), b = Math.max(a + 1, Math.ceil((nt.t + nt.d) * scale * fps));
    for (let i = Math.max(0, a); i < Math.min(N, b); i++) if (nt.midi + key > e[i]) e[i] = nt.midi + key;
  }
  return e;
}
/** The best local alignment of the sung part (rows) in the recording (columns), steps (1,1) (2,1) (1,2): every row on the
 * path counts once; a note row gains how much stronger its pitch (or its octave, a little less) is than MEL_TH. */
function melLocal(sal, tl, scale, key = 0) {
  const e = melRows(tl, scale, sal.fps, key), N = e.length, M = sal.n;
  if (!M || N * M > MEL_MAX_CELLS) return null;
  const ids = new Map(), row = new Int16Array(N);
  for (let i = 0; i < N; i++) { if (e[i] < 0) { row[i] = -1; continue; } if (!ids.has(e[i])) ids.set(e[i], ids.size); row[i] = ids.get(e[i]); }
  const G = new Float32Array(Math.max(1, ids.size) * M), z = sal.z, rows = new Float64Array(ids.size);
  for (let i = 0; i < N; i++) if (row[i] >= 0) rows[row[i]]++;
  // A note's gain: how much stronger its pitch is than the same notes anywhere in the recording (a key whose notes
  // are strong everywhere, a 4th or a 3rd off by the overtones, gains nothing for it) plus MEL_TH.
  let base = 0, all = 0;
  for (const [midi, q] of ids) {
    let sum = 0;
    for (let j = 0; j < M; j++) {
      let v = -9;
      for (const [d, pen] of [[0, 0], [-12, MEL_OCTAVE], [12, MEL_OCTAVE]]) { const p = midi + d - MEL_LO; if (p >= 0 && p < MEL_N) v = Math.max(v, z[j * MEL_N + p] - pen); }
      G[q * M + j] = v = Math.min(v, MEL_CAP); sum += v;
    }
    base += rows[q] * sum / M; all += rows[q];
  }
  const th = (all ? base / all : 0) + MEL_TH;
  for (let k = 0; k < G.length; k++) G[k] -= th;
  const g = (i, j) => row[i] < 0 ? MEL_REST : G[row[i] * M + j];
  let D2 = new Float32Array(M), D1 = new Float32Array(M), D0 = new Float32Array(M);
  const st = new Uint8Array(N * M);
  let best = 0, bi = -1, bj = -1;
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < M; j++) {
      const c = g(i, j); let v = c, s = 0;
      if (i > 0 && j > 0) { const a = D1[j - 1] + c; if (a > v) { v = a; s = 1; } }
      if (i > 1 && j > 0) { const a = D2[j - 1] + g(i - 1, j) + c; if (a > v) { v = a; s = 2; } }
      if (i > 0 && j > 1) { const a = D1[j - 2] + c + g(i, j - 1); if (a > v) { v = a; s = 3; } }
      if (v <= 0) { v = 0; s = 0; }
      D0[j] = v; st[i * M + j] = s;
      if (v > best) { best = v; bi = i; bj = j; }
    }
    const t = D2; D2 = D1; D1 = D0; D0 = t;
  }
  if (bi < 0) return null;
  const path = new Float32Array(N).fill(NaN);
  let i = bi, j = bj, i0 = bi;
  while (i >= 0 && j >= 0) {
    path[i] = j; i0 = i;
    const s = st[i * M + j];
    if (s === 0) break;
    if (s === 1) { i--; j--; } else if (s === 2) { path[i - 1] = j - .5; i0 = i - 1; i -= 2; j--; } else { i--; j -= 2; }
  }
  return {best, path, i0, i1:bi, scale, key, e, g, th};
}
/** Along a path: how much its notes stand out from the semitones next to them → {sum, n} over its note rows. */
function melSharp(sal, r) {
  const at = (j, m) => { let v = -9; for (const [d, pen] of [[0, 0], [-12, MEL_OCTAVE], [12, MEL_OCTAVE]]) { const p = m + d - MEL_LO; if (p >= 0 && p < MEL_N) v = Math.max(v, sal.z[j * MEL_N + p] - pen); } return Math.min(v, MEL_CAP); };
  let sum = 0, n = 0;
  for (let i = r.i0; i <= r.i1; i++) {
    const m = r.e[i]; if (m < 0 || !Number.isFinite(r.path[i])) continue;
    const j = Math.round(r.path[i]); sum += at(j, m) - (at(j, m - 1) + at(j, m + 1)) / 2; n++;
  }
  return {sum, n};
}
/** Every f frames as one (each pitch's strongest): the key search's coarse level. */
function melPool(sal, f) {
  const n = Math.ceil(sal.n / f), z = new Float32Array(n * MEL_N).fill(-9), sound = new Uint8Array(n);
  for (let j = 0; j < sal.n; j++) { const o = Math.floor(j / f) * MEL_N; for (let p = 0; p < MEL_N; p++) if (sal.z[j * MEL_N + p] > z[o + p]) z[o + p] = sal.z[j * MEL_N + p]; sound[Math.floor(j / f)] |= sal.sound[j]; }
  return {n, fps:sal.fps / f, z, sound, seconds:sal.seconds};
}
/** → {ok, result:{anchors, sure, end, from, to, stats, verdict, key}, variant:'melody', tl} like wholeAlign, from the sung part. */
function melodyAlign(sal, tl, {runThrough = false} = {}) {
  if (!sal?.n || !tl?.steps?.length || !tl.notes?.length) return {ok:false};
  if (sal.seconds > Math.max(8 * 60, tl.length * WHOLE_MAX_RATIO)) return {ok:false};
  // Keys worth trying (the singer may sing it in another key): the recording's strongest pitches against the sung part.
  // The key: every key at half the frames, at the pace as written; the one whose notes along its path stand out most
  // from the semitones next to them (a key a 4th or a 3rd off fits through overtones, and as well a semitone off);
  // then the pace as that path says (rows and columns one to one).
  let r = null;
  const coarse = melPool(sal, 2);
  const tried = [];
  for (let key = -5; key <= 6; key++) { const k = melLocal(coarse, tl, 1.1, key); if (k && k.i1 - k.i0 >= 2) tried.push({k, ...melSharp(coarse, k)}); }
  // The sharpest on average, of the paths at least half as long as the longest (a short one can be sharp by luck).
  const longest = Math.max(0, ...tried.map(x => x.n));
  for (const x of tried) if (x.n >= longest / 2 && (!r || x.sum / x.n > r.sum / r.n)) r = x;
  r = r?.k || null;
  if (r) r = melLocal(sal, tl, 1.1, r.key);
  if (!r) return {ok:false};
  const slope = (r.path[r.i1] - r.path[r.i0]) / (r.i1 - r.i0);
  if (Number.isFinite(slope) && Math.abs(slope - 1) > .06) { const k2 = melLocal(sal, tl, clamp(r.scale * slope, .4, 3), r.key); if (k2 && k2.i1 - k2.i0 >= 4) r = k2; }
  const {path, i0, i1, scale, key, e, g, th} = r, fps = sal.fps, M = sal.n, pace = (path[i1] - path[i0]) / Math.max(1, i1 - i0);
  // How well the notes fit along the path, against the same notes anywhere (chance).
  let fit = 0, fitN = 0, ch = 0, chN = 0, sung = 0, sungIn = 0;
  for (let i = 0; i < e.length; i++) {
    if (e[i] < 0) continue;
    sung++;
    for (let d = 0; d < 3; d++) { ch += g(i, (i * 7919 + d * 104729) % M) + th; chN++; }
    if (i >= i0 && i <= i1 && Number.isFinite(path[i])) { sungIn++; fit += g(i, Math.round(path[i])) + th; fitN++; }
  }
  fit /= Math.max(1, fitN); ch /= Math.max(1, chN);
  const cover = sungIn / Math.max(1, sung), score = round2(clamp((fit - ch) / 1.2, 0, 1));
  // Rows with no sung note between a row and the path: an intro, an interlude, an ending (extrapolated at its pace).
  // Up to MEL_EXTRA measures more where the recording still sounds (a soft ending the voice barely carries).
  const sungBetween = (a, b) => { for (let i = Math.max(0, a); i < Math.min(e.length, b); i++) if (e[i] >= 0) return true; return false; };
  const bar = tl.steps.reduce((a, s) => a + s.t1 - s.t0, 0) / tl.steps.length * scale * fps * MEL_EXTRA;
  const sounds = (a, b) => { let k = 0, c = 0; for (let j = Math.max(0, Math.floor(a)); j < Math.min(M, Math.ceil(b)); j++) { c++; k += sal.sound[j]; } return c > 0 && k / c > .8; };
  const colAt = x => {
    if (x < i0) { const c = path[i0] - (i0 - x) * pace; return !sungBetween(Math.ceil(x), i0) || (i0 - x <= bar && sounds(c, path[i0])) ? c : NaN; }
    if (x > i1) { const c = path[i1] + (x - i1) * pace; return !sungBetween(i1 + 1, Math.floor(x)) || (x - i1 <= bar && sounds(path[i1], c)) ? c : NaN; }
    const a = Math.floor(x), f = x - a, p = path[a], q = path[Math.min(i1, a + 1)];
    return Number.isFinite(p) ? p + (Number.isFinite(q) ? (q - p) * f : 0) : NaN;
  };
  const timeAt = sec => { const c = colAt(sec * scale * fps); return Number.isFinite(c) && c >= 0 && c <= M ? c / fps : NaN; };
  // How sure a measure's place is: the notes of it and its neighbours (a measure sung wrong, the very thing a 디렉션 is
  // about, is still placed by the ones around it).
  const anchors = [], sure = [], steps = tl.steps;
  const fitOf = (a, b) => { let v = 0, k = 0; for (let i = Math.max(a, i0); i < Math.min(b, i1 + 1); i++) if (e[i] >= 0 && Number.isFinite(path[i])) { v += g(i, Math.round(path[i])) + th; k++; } return k ? v / k : null; };
  const rowOf = sec => Math.floor(sec * scale * fps);
  steps.forEach((s, k) => {
    const t = timeAt(s.t0), end = timeAt(s.t1);
    anchors.push({t:Number.isFinite(t) ? round2(t) : NaN, m:s.m, end:Number.isFinite(end) ? round2(end) : NaN});
    const a = rowOf(s.t0), b = Math.max(a + 1, rowOf(s.t1)), inside = a >= i0 && b - 1 <= i1;
    const near = fitOf(rowOf(steps[Math.max(0, k - 1)].t0), rowOf(steps[Math.min(steps.length - 1, k + 1)].t1));
    sure.push(round2(!Number.isFinite(t) ? 0 : !inside ? .4 : near == null ? .5 : clamp((near - ch) / 1.2, 0, 1)));
  });
  // A run-through, not a lesson that stops: the measures along the path about as long as their neighbours (talk in
  // between stretches some), and nearly every sung measure in it fits by its own notes (one sung again elsewhere
  // does not).
  const durs = steps.map(s => anchors[steps.indexOf(s)]).map((a, k) => (Number.isFinite(a.t) && Number.isFinite(a.end) ? a.end - a.t : NaN) / ((steps[k].t1 - steps[k].t0) || 1));
  // (Against the pace of the whole path: a lesson whose path rushes through the rest of the song in its repeats is uneven.)
  const pace0 = (() => { const q = durs.filter(Number.isFinite).sort((x, y) => x - y); return q.length ? q[q.length >> 1] : 0; })();
  let even = 0, counted = 0, sungM = 0, lowM = 0;
  steps.forEach((s, k) => {
    const a = rowOf(s.t0), b = Math.max(a + 1, rowOf(s.t1));
    if (a < i0 || b - 1 > i1) return;
    if (Number.isFinite(durs[k]) && pace0 > 0) { counted++; const f = durs[k] / pace0; if (f > .75 && f < 1.33) even++; }
    const own = fitOf(a, b); if (own != null) { sungM++; if ((own - ch) / 1.2 < MEL_LOW) lowM++; }
  });
  const steady = round2(counted ? even / counted : 0), low = round2(sungM ? lowM / sungM : 1);
  const from = round2(path[i0] / fps), to = round2(path[i1] / fps), heard = round2((to - from) / Math.max(1, sal.seconds));
  const stats = {score, fit:round2(fit), chance:round2(ch), cover:round2(cover), heard, steady, low, scale:round2(scale), key, from, to, by:'melody'};
  const ok = runThrough ? score >= MEL_ASKED : score >= MEL_AUTO && cover >= MEL_COVER && steady >= MEL_STEADY && low <= MEL_LOW_SHARE;
  const result = {anchors, sure, end:to, from, to, stats, verdict:score >= MEL_AUTO ? 'good' : 'check', key};
  return {ok, result, variant:'melody', tl};
}
/** Chroma and search in one go (what the worker runs), with timings. scores: [{acc, all, mel, runThrough}] (timelines of
 * each song's score: accompaniment, with the sung part, the sung part alone; items point at theirs with `score` and
 * carry their measures as `ords`): the whole-song alignment is tried first; the items it places are done, the others
 * are searched per 디렉션. */
/* ---------- the MR itself (owner 2026-12-09: "Mr로 맞춰바 그럼", "지금껏 반주로 맞춰둔거 아냐?") ----------
 * In a lesson the teacher plays the song's MR, and the song's MR is already synced to the score (app/score-sync-model.js,
 * 반주 싱크). So where in the MR a moment of the recording is says which measure it is: the same audio, not a guess
 * from pitches. Per frame (10 a second) of both: how much each semitone band (MIDI 36–96) got louder than the frame
 * before (onsets: the MR's own drum hits, chords and notes; a voice on top or the room barely changes them), centred and
 * normalised. A 4-second window of the recording is matched at every offset into the MR at the same speed: the MR
 * there is the one whose onsets line up, far above every other offset (a repeated chorus is played and mixed a little
 * differently each time, so even the second verse stands out from the first). Windows next to each other at the same
 * offset are one stretch of the MR played (the teacher stops it, goes back, plays it again: a new stretch). A
 * 디렉션's measures are where its time in the MR (the sync) was played; a recording without this MR finds no stretch
 * and the other searches below run as before. Nothing about the recording is sent anywhere: this runs on the device. */
const MR_LO = 36, MR_HI = 96, MR_B = MR_HI - MR_LO, MR_FPS = 10, MR_WIN = 40, MR_HOP = 10, MR_TH = .25, MR_GAP = .1, MR_AWAY = 30;
const MR_JOIN = 2, MR_GAP_JOIN = 150, MR_EDGE = .2, MR_COVER = .8, MR_GOOD = .7, MR_MIN = .5, MR_MIN_SECONDS = 1.5, MR_PROBE = 6;
/** Mono samples → {n, fps, f (n × MR_B onsets, each frame centred and of length 1; a still frame all 0), seconds}.
 * Heard twice a frame (every 50 ms), each band's rise over 100 ms, the larger of the two kept: the recording's frames
 * fall anywhere between the MR's (it was started at any moment), and an onset halfway between two frames would
 * otherwise be heard only weakly. */
function onsets(samples, sampleRate, {onProgress = () => {}} = {}) {
  const factor = Math.max(1, Math.round(sampleRate / TARGET_RATE)), rate = sampleRate / factor, len = Math.floor(samples.length / factor);
  const at = factor === 1 ? i => samples[i] : i => { let s = 0; const o = i * factor; for (let k = 0; k < factor; k++) s += samples[o + k]; return s / factor; };
  let size = 1024; while (size < rate * .2 && size < 4096) size <<= 1;
  const tables = fftTables(size), hop = rate / MR_FPS / 2, n = Math.max(0, Math.floor(len / hop / 2));
  const win = new Float32Array(size); for (let i = 0; i < size; i++) win[i] = .5 - .5 * Math.cos(2 * Math.PI * i / size);
  const band = new Int16Array(size / 2).fill(-1);
  for (let k = 1; k < size / 2; k++) { const b = Math.round(69 + 12 * Math.log2(k * rate / size / 440)) - MR_LO; if (b >= 0 && b < MR_B) band[k] = b; }
  const f = new Float32Array(n * MR_B), logs = [new Float32Array(MR_B), new Float32Array(MR_B), new Float32Array(MR_B)], cur = new Float32Array(MR_B);
  const re = new Float32Array(size), im = new Float32Array(size);
  for (let h = 0; h < n * 2; h++) {
    const c = Math.round(h * hop) - size / 2;
    for (let i = 0; i < size; i++) { const q = c + i; re[i] = q >= 0 && q < len ? at(q) * win[i] : 0; im[i] = 0; }
    fft(re, im, tables);
    cur.fill(0);
    for (let k = 1; k < size / 2; k++) { const b = band[k]; if (b < 0) continue; const m = re[k] * re[k] + im[k] * im[k]; if (m > cur[b]) cur[b] = m; }
    const now = logs[h % 3], before = logs[(h + 1) % 3], o = (h >> 1) * MR_B; // before: two half-frames back
    for (let b = 0; b < MR_B; b++) { now[b] = Math.log(1e-9 + cur[b]); const d = h >= 2 ? Math.max(0, now[b] - before[b]) : 0; if (d > f[o + b]) f[o + b] = d; }
    if ((h & 1023) === 0) onProgress(h / n / 2);
  }
  for (let j = 0; j < n; j++) {
    const o = j * MR_B; let mean = 0;
    for (let b = 0; b < MR_B; b++) mean += f[o + b];
    mean /= MR_B; let s = 0;
    for (let b = 0; b < MR_B; b++) { f[o + b] -= mean; s += f[o + b] * f[o + b]; }
    s = Math.sqrt(s);
    if (s > 1e-6) for (let b = 0; b < MR_B; b++) f[o + b] /= s; else f.fill(0, o, o + MR_B);
  }
  onProgress(1);
  return {n, fps:MR_FPS, f, seconds:len / rate};
}
/** How alike recording frame i and MR frame j are, the recording `key` semitones above the MR (played turned up). */
const mrSim = (R, Mf, key) => (i, j) => {
  const a = i * MR_B, b = j * MR_B; let d = 0;
  if (!key) { for (let k = 0; k < MR_B; k++) d += R.f[a + k] * Mf.f[b + k]; return d; }
  for (let k = Math.max(0, key); k < Math.min(MR_B, MR_B + key); k++) d += R.f[a + k] * Mf.f[b + k - key];
  return d;
};
/** Every 4-second window (rows a..a+W of the recording) → the offsets into the MR where it fits: [{a, peaks:[{d, v}],
 * sure}] for windows that fit somewhere (v ≥ MR_TH). peaks: the best offset and any other about as good (a part the
 * MR has twice, note for note: a copied chorus), MR_AWAY apart; sure: the best is clearly above every other offset.
 * d: MR frame − recording frame. rows: optional list of window starts (the key probe); otherwise every MR_HOP frames. */
function mrWindows(R, Mf, {key = 0, rows = null, onProgress = () => {}} = {}) {
  const N = R.n, M = Mf.n, W = Math.min(MR_WIN, N), sim = mrSim(R, Mf, key), out = [];
  if (N < 10 || M < 10) return out;
  const look = (acc, a, i) => {
    // Offsets that overlap the MR at all; a window half off the MR's ends scores only its part (÷ W).
    const g0 = N - 1 - i, g1 = N - 1 + M - 1 - a, peaks = [];
    let bg = -1, bv = -Infinity; for (let g = g0; g <= g1; g++) if (acc[g] > bv) { bv = acc[g]; bg = g; }
    if (bv / W < MR_TH) return;
    peaks.push({g:bg, v:bv / W});
    let rv = -Infinity;
    for (let k = 0; k < 4; k++) {
      let g2 = -1, v2 = -Infinity;
      for (let g = g0; g <= g1; g++) if (acc[g] > v2 && peaks.every(p => Math.abs(g - p.g) > MR_AWAY)) { v2 = acc[g]; g2 = g; }
      if (g2 < 0) break;
      if (k === 0) rv = v2 / W;
      if (v2 / W < MR_TH || v2 / W < bv / W - MR_GAP) break;
      peaks.push({g:g2, v:v2 / W});
    }
    out.push({a, peaks:peaks.map(p => ({d:p.g - (N - 1), v:p.v})), sure:bv / W - (Number.isFinite(rv) ? rv : 0) >= MR_GAP});
  };
  if (rows) {
    for (const a of rows) {
      const acc = new Float64Array(N + M), i = Math.min(N - 1, a + W - 1);
      for (let r = a; r <= i; r++) for (let j = 0; j < M; j++) acc[j - r + N - 1] += sim(r, j);
      look(acc, a, i);
    }
    return out;
  }
  // Rolling: the last W rows' similarities summed along each offset (a diagonal of the recording × MR grid).
  const acc = new Float64Array(N + M), ring = new Float32Array(W * M);
  for (let i = 0; i < N; i++) {
    const slot = (i % W) * M;
    if (i >= W) { const old = i - W; for (let j = 0; j < M; j++) acc[j - old + N - 1] -= ring[slot + j]; }
    for (let j = 0; j < M; j++) { const s = sim(i, j); ring[slot + j] = s; acc[j - i + N - 1] += s; }
    const a = i - W + 1;
    if (a >= 0 && (a % MR_HOP === 0 || i === N - 1)) look(acc, a, i);
    if ((i & 255) === 0) onProgress(i / N);
  }
  onProgress(1);
  return out;
}
/** The stretches of the MR the recording holds: windows at the same offset one after another (a few unclear ones
 * between are the MR playing on under loud talk), the edges found frame by frame (the MR starts or stops inside a
 * window). A stretch with no sure window is a part the MR has twice note for note: kept, unsure, for each place, when
 * no sure stretch explains that time. → [{r0, r1 (recording seconds), d (MR − recording, seconds), v, sure}] by time. */
function mrStretches(R, Mf, wins, key = 0) {
  const sim = mrSim(R, Mf, key), N = R.n, M = Mf.n, W = Math.min(MR_WIN, N), tracks = [];
  for (const w of wins) for (const p of w.peaks) {
    let t = null;
    for (const x of tracks) if (Math.abs(p.d - x.d) <= MR_JOIN && w.a - x.a1 <= MR_GAP_JOIN && w.a > x.a1 && (!t || x.a1 > t.a1)) t = x;
    if (t) { t.a1 = w.a; t.ds.push(p.d); t.v += p.v; t.n++; t.sure += w.sure ? 1 : 0; }
    else tracks.push({a0:w.a, a1:w.a, d:p.d, ds:[p.d], v:p.v, n:1, sure:w.sure ? 1 : 0});
  }
  const edge = t => {
    const d = t.ds.sort((x, y) => x - y)[t.ds.length >> 1];
    const lo = Math.max(0, -d), hi = Math.min(N, M - d); // recording frames with an MR frame at this offset
    const smooth = i => { let s = 0, c = 0; for (let k = i - 5; k <= i + 5; k++) if (k >= lo && k < hi) { s += sim(k, k + d); c++; } return c ? s / c : 0; };
    let r0 = Math.max(lo, t.a0), r1 = Math.min(hi, t.a1 + W);
    while (r0 > lo && smooth(r0 - 1) >= MR_EDGE) r0--;
    while (r0 < r1 - 1 && smooth(r0) < MR_EDGE) r0++;
    while (r1 < hi && smooth(r1) >= MR_EDGE) r1++;
    while (r1 > r0 + 1 && smooth(r1 - 1) < MR_EDGE) r1--;
    return {r0:r0 / R.fps, r1:r1 / R.fps, d:d / R.fps, v:t.v / t.n, sure:t.sure > 0};
  };
  const sure = tracks.filter(t => t.sure).map(edge).sort((x, y) => x.r0 - y.r0);
  // Overlapping sure stretches (a window that matched two places): the stronger keeps the overlap.
  for (let k = 1; k < sure.length; k++) {
    const p = sure[k - 1], q = sure[k];
    if (q.r0 < p.r1) { if (q.v > p.v) p.r1 = q.r0; else q.r0 = p.r1; }
  }
  const unsure = tracks.filter(t => !t.sure && t.n >= 3).map(edge).filter(u => !sure.some(s => u.r0 < s.r1 - 1 && u.r1 > s.r0 + 1));
  return [...sure, ...unsure].filter(s => s.r1 - s.r0 >= 1).sort((x, y) => x.r0 - y.r0 || x.d - y.d);
}
/** Where the recording plays this MR: {key, stretches, cover (share of the recording's sounding time in a stretch)}. */
function mrMap(R, Mf, {onProgress = () => {}} = {}) {
  let key = 0, wins = mrWindows(R, Mf, {onProgress});
  // Nothing at the MR's own key: maybe it was played turned up or down (a lesson in the student's key). A few windows
  // at every key first; the full pass only at a key where some of them clearly are the MR.
  if (!wins.some(w => w.sure) && R.n >= MR_WIN) {
    const step = Math.max(MR_HOP, Math.floor((R.n - MR_WIN) / MR_PROBE)), rows = [];
    for (let a = 0; a + MR_WIN <= R.n && rows.length < MR_PROBE; a += step) rows.push(a);
    let bestKey = 0, hits = 0;
    for (const k of [1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6]) { const h = mrWindows(R, Mf, {key:k, rows}).filter(w => w.sure).length; if (h > hits) { hits = h; bestKey = k; } }
    if (hits >= 2) { key = bestKey; wins = mrWindows(R, Mf, {key}); }
  }
  const stretches = mrStretches(R, Mf, wins, key);
  let sound = 0; for (let i = 0; i < R.n; i++) { const o = i * MR_B; for (let b = 0; b < MR_B; b++) if (R.f[o + b] !== 0) { sound++; break; } }
  // The recording's time in some stretch (two unsure ones over the same time count once).
  let covered = 0, end = -Infinity;
  for (const s of [...stretches].sort((x, y) => x.r0 - y.r0)) { const a = Math.max(s.r0, end); if (s.r1 > a) covered += s.r1 - a; end = Math.max(end, s.r1); }
  return {key, stretches, cover:sound ? round2(Math.min(1, covered * R.fps / sound)) : 0};
}
/** Where measures from..to (play-order indexes of seq) are in the MR: [{start, end, soft?}] seconds, one per time they
 * are played. B: VzipScoreSyncModel.build(seq, anchors). Measures after the last synced one (the sync was tapped only
 * that far, the MR goes on): at the last measure's pace while the MR lasts (`duration`), soft (never sure). */
function mrRanges(B, seq, {from, to = from} = {}, duration = Infinity) {
  const out = [];
  if (!B || !(from >= 0)) return out;
  for (let q = 0; q < B.occurrences(from); q++) { const r = B.rangeOf(from, to, q); if (r) out.push({start:r.start, end:r.end}); }
  if (out.length) return out;
  const last = B.spans?.at(-1); if (!last || from <= last.m) return out;
  const beats = m => seq?.[m]?.beats > 0 ? seq[m].beats : 4, pace = (last.t1 - last.t0) / beats(last.m);
  if (!(pace > 0)) return out;
  let t = last.t1; for (let m = last.m + 1; m < from; m++) t += pace * beats(m);
  let e = t; for (let m = from; m <= Math.max(from, to); m++) e += pace * beats(m);
  if (t < duration - 1) out.push({start:t, end:Math.min(e, duration), soft:true});
  return out;
}
/** One 디렉션's sections from the MR map. ranges: where its measures are in the MR ([{start, end}] seconds, one per
 * time they are played, from the sync). A section is where a stretch played at least half of one (MR_MIN). */
function mrSections(map, ranges) {
  const found = [];
  for (const rg of ranges || []) {
    const len = rg.end - rg.start; if (!(len > 0)) continue;
    for (const s of map.stretches) {
      const x0 = Math.max(rg.start, s.r0 + s.d), x1 = Math.min(rg.end, s.r1 + s.d);
      if (x1 - x0 < Math.min(len, MR_MIN_SECONDS) || x1 - x0 < len * MR_MIN) continue;
      const share = (x1 - x0) / len, coreStart = x0 - s.d, coreEnd = x1 - s.d, conf = share >= .95 ? .95 : .5 + .45 * share;
      found.push({start:round2(Math.max(0, coreStart - PAD)), end:round2(coreEnd + PAD), coreStart:round2(coreStart), coreEnd:round2(coreEnd),
        confidence:round2(rg.soft || !s.sure ? Math.min(conf, GOOD - .05) : conf), good:!rg.soft && s.sure && share >= MR_GOOD, key:map.key, variant:'mr', by:'mr',
        stats:{share:round2(share), fit:round2(s.v), at:round2(x0)}});
    }
  }
  // Whole ones by time, then the partial ones (the MR stopped inside the measures) by how much of them was played.
  const goods = found.filter(f => f.good).sort((x, y) => x.coreStart - y.coreStart), part = found.filter(f => !f.good).sort((x, y) => y.confidence - x.confidence || x.coreStart - y.coreStart);
  return [...goods, ...part].slice(0, MAX);
}
function run(samples, sampleRate, items, {onProgress:report = () => {}, scores = []} = {}) {
  const t0 = Date.now();
  const done = new Map(), wholes = [], mrs = [];
  // The song's synced MR first (above): the same audio the lesson played, so not a guess where it is found.
  const withMr = (scores || []).map((sc, i) => sc?.mr?.samples?.length && items.some(it => it?.score === i && it.mr?.length) ? i : -1).filter(i => i >= 0);
  const share = withMr.length ? .3 : 0, onProgress = p => report(share + p * (1 - share));
  let R = null;
  withMr.forEach((i, n) => {
    const part = p => report(share * (n + p) / withMr.length);
    R ||= onsets(samples, sampleRate, {onProgress:p => part(p * .2)});
    const Mf = onsets(scores[i].mr.samples, scores[i].mr.sampleRate, {onProgress:p => part(.2 + p * .1)});
    const map = mrMap(R, Mf, {onProgress:p => part(.3 + p * .7)});
    mrs.push({score:i, key:map.key, cover:map.cover, stretches:map.stretches.map(s => ({r0:round2(s.r0), r1:round2(s.r1), d:round2(s.d), v:round2(s.v), sure:s.sure}))});
    if (!map.stretches.length) return;
    for (const it of items) {
      if (it?.score !== i || !(it.mr?.length || it.ords)) continue;
      const candidates = mrSections(map, it.mr);
      if (candidates.length) done.set(it.id, {id:it.id, candidates, status:candidates.some(c => c.good) ? 'good' : 'check', by:'mr'});
      // The MR plays through nearly all of the recording and never these measures: not in this recording.
      else if (map.cover >= MR_COVER) done.set(it.id, {id:it.id, candidates:[], status:'none', why:'outside', by:'mr'});
    }
  });
  const tm = Date.now();
  const want = (scores || []).map((sc, i) => sc && items.some(it => it?.score === i && it.ords && !done.has(it.id)) ? i : -1).filter(i => i >= 0);
  if (want.length) {
    // The sung melody first (exact pitch: what a voice recording carries best, and it may start or stop anywhere); the
    // chroma of the whole song when the score has no sung part or the melody does not fit.
    const sal = want.some(i => scores[i].mel) ? salience(samples, sampleRate, {onProgress:p => onProgress(p * .1)}) : null;
    let audio = null;
    for (const i of want) {
      const runThrough = !!scores[i].runThrough;
      let w = sal && scores[i].mel ? melodyAlign(sal, scores[i].mel, {runThrough}) : {ok:false};
      if (!w.ok) {
        audio ||= AS.features(samples, sampleRate, {peaks:true, onProgress:p => onProgress(.1 + p * .15)});
        const c = wholeAlign(audio, [['accompaniment', scores[i].acc], ['voice', scores[i].all]], {runThrough});
        if (c.ok || !w.result) w = c;
      }
      wholes.push({score:i, ok:!!w.ok, asked:runThrough, stats:w.result?.stats || null, variant:w.variant || ''});
      if (!w.ok) continue;
      for (const it of items) {
        if (it?.score !== i || !it.ords || done.has(it.id)) continue;
        const candidates = wholeSections(w, it.ords).slice(0, MAX);
        if (candidates.length) done.set(it.id, {id:it.id, candidates, status:candidates.some(c => c.good) ? 'good' : 'check', by:'whole'});
        // The song in order says these measures are not in the recording (it starts later or stops earlier): no guess
        // from the search per 디렉션, which would only point somewhere else.
        else if (w.variant === 'melody') done.set(it.id, {id:it.id, candidates:[], status:'none', why:'outside', by:'whole'});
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
  let results = items.map(it => done.get(it?.id) || byId.get(it?.id) || {id:it?.id, candidates:[], status:'none'});
  // Where the MR was heard, the recording is the measures the MR played there: a guess from the other searches that
  // lies partly inside it (more than a second, a quarter of it) is another 디렉션's place, so it is not offered.
  const heard = new Map(mrs.filter(m => m.stretches.length).map(m => [m.score, m.stretches]));
  if (heard.size) results = results.map((r, k) => {
    const sp = heard.get(items[k]?.score);
    if (!sp || r.by === 'mr' || !r.candidates.length) return r;
    const candidates = r.candidates.filter(c => sp.reduce((s, x) => s + Math.max(0, Math.min(c.coreEnd, x.r1) - Math.max(c.coreStart, x.r0)), 0) <= Math.max(1, (c.coreEnd - c.coreStart) * .25));
    if (candidates.length === r.candidates.length) return r;
    const top = candidates[0];
    return {...r, candidates, status:top?.good ? 'good' : top && top.confidence >= CHECK ? 'check' : 'none'};
  });
  return {version:VERSION, seconds:round2(rec ? rec.seconds : samples.length / sampleRate), results, wholes, mrs, timing:{mr:tm - t0, whole:t1 - tm, search:Date.now() - t1}};
}
/** "1:12" */
const clock = s => { const v = Math.max(0, Math.round(Number(s) || 0)); return Math.floor(v / 60) + ':' + String(v % 60).padStart(2, '0'); };

return {VERSION, FPS, GOOD, CHECK, PAD, MAX, excerpt, chroma, pool, search, run, wholeAlign, wholeSections, salience, melodyAlign, onsets, mrMap, mrRanges, mrSections, keysFor, clock};
});
