/* VOCAL.zip 알고 있는 MR 빼기 (시험판): a recording sung over one of the song's own MR files → the voice alone.
 * The MR the singer heard is known (songs[].mrTracks), so instead of guessing what is voice (AI source separation)
 * the MR itself is lined up with the recording and subtracted:
 *  1. coarse alignment (mralign1, 2026-11-30): band-energy onsets and chroma from the STFT of both (they survive a
 *     loud voice and a phone speaker better than broadband onset flux), cross-correlated over every lag and a few
 *     speed ratios; the best distinct lags are verified by drift-compensated GCC-PHAT in 2 s windows across the take
 *     (the matches must lie on one line, a waveform property another version of the song does not share), and the
 *     verified one that explains the most of the take is used. Only when none verifies, the earlier search runs:
 *     onset envelopes (log spectral flux, 100 per second) cross-correlated over every lag, waveform anchors over the
 *     whole MR, local tracking for a delay that wanders. A failure says why (why: not-found · other-version ·
 *     too-short · mr-too-quiet).
 *  2. fine alignment: GCC-PHAT in a few windows spread over the overlap gives the lag to a fraction of a sample and
 *     the speed ratio (a YouTube copy and the uploaded file can differ by a few tenths of a percent).
 *  3. subtraction: per frequency bin, the way the MR reached the microphone (speaker, room, level) is estimated as a
 *     slowly changing complex gain H (least squares over ~1.5 s blocks) and H·MR is subtracted; what that misses
 *     (reverb tails) is reduced with a mild spectral-subtraction gain.
 * The result is only an analysis input: nothing is saved as a recording, the original and the MR file are untouched.
 * Pure functions (Node tests use them); 8 kHz mono in, the same rate out. */
(function (root) {
'use strict';
const SR = 8000;
const RULES = {
  envHop:80, envWin:256,           // onset envelope: 10 ms steps, 32 ms window
  minOverlap:10,                   // seconds of the take that must lie inside the MR
  minScore:0.2,                    // correlation of the onset envelopes at a candidate lag
  candidates:12,                   // best distinct lags tried by actually subtracting (repeated choruses look alike)
  onsetGridWindows:64,              // bounded full-take rescue after both ordinary searches fail
  onsetGridMinMatch:0.85,            // direct valid local windows, not interpolated coverage
  trySeconds:8,                    // excerpt used to compare candidates
  minRemoved:3,                    // use one shared response for a quiet, globally verified MR
  verifiedWindows:4, verifiedPeak:0.2, verifiedError:4, // independent waveform matches; samples of fit error at 8 kHz
  anchorWin:16384, anchorSearch:0.5, anchorCount:9,
  anchorPeak:0.1, anchorError:40, anchorWindows:5,
  localStep:4000, localSearch:240, localPeak:0.1, localOutlier:8,
  localCoverage:0.85, transferRadius:16, // ~50 s of neighbouring context; current block is held out
  fineWin:4096, fineSearch:0.05,   // GCC-PHAT windows (0.5 s) and ± search around the coarse lag (s)
  fineCount:7,
  searchFactor:16, searchSeconds:128, searchAnchorSeconds:2, searchAnchors:5,
  win:512, hop:128,                // STFT 64 ms / 16 ms
  block:96,                        // frames per transfer estimate (~1.5 s)
  residual:0.12, floor:0.08,       // leftover MR power assumed after subtraction, and the lowest gain
  // mralign1: harmonic coarse search + line verification
  featWin:512, featHop:256, featBands:20, featLo:250, featHi:3500, chromaHi:2000,
  ratioSpan:0.006, ratioStep:0.0015,   // speeds tried by the coarse search (a copy can differ by a few tenths of a percent)
  harmonicMinOverlap:8,               // seconds of the take inside the MR
  harmonicCandidates:8, harmonicApart:0.5,
  verifyWin:16384, verifyMax:12, verifyLo:300, verifyHi:3600,
  verifyZ:4.5, verifyTol:2, verifyWideTol:4, verifyMinInliers:4, verifyFraction:0.3, verifySpan:0.35,
  nonlinearZ:6,                       // strong waveform matches off any one line: the delay wanders (local tracking)
  quietShare:0.004,                   // MR explaining less than this share of the take: too quiet to need removing
  shortSeconds:12,                    // a take shorter than this that cannot be placed is called too short
  otherBeat:0.1, otherHarmony:0.3,    // beat / harmony correlation without a waveform match: another version of the song
  sameSongScore:0.235,                // …unless the whole match is as close as the MR's own (then it is only not placed)
  legacyBelow:0.2                     // the earlier search runs after a miss only when the harmonic match was this weak
};

/* ---------- small numerics ---------- */
const fftCache = new Map();
function fftTables(n) {
  if (fftCache.has(n)) return fftCache.get(n);
  const rev = new Uint32Array(n), bits = Math.log2(n);
  for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) r = (r << 1) | ((i >> b) & 1); rev[i] = r; }
  const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = -Math.sin(2 * Math.PI * i / n); }
  const t = {rev, cos, sin}; fftCache.set(n, t); return t;
}
/** In-place complex FFT (inverse = true divides by n). n is a power of two. */
function fft(re, im, inverse = false) {
  const n = re.length, {rev, cos, sin} = fftTables(n);
  for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1, step = n / size;
    for (let start = 0; start < n; start += size) for (let k = 0; k < half; k++) {
      const wr = cos[k * step], wi = inverse ? -sin[k * step] : sin[k * step], a = start + k, b = a + half;
      const tr = re[b] * wr - im[b] * wi, ti = re[b] * wi + im[b] * wr;
      re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}
const pow2 = n => 1 << Math.ceil(Math.log2(Math.max(2, n)));
const hann = n => Float64Array.from({length:n}, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n));

/* ---------- 1. coarse alignment ---------- */
/** Onset strength per 10 ms: positive log-magnitude change summed over the spectrum, mean removed. */
function envelope(x) {
  const N = RULES.envWin, hop = RULES.envHop, w = hann(N), frames = Math.max(0, Math.floor((x.length - N) / hop) + 1);
  const out = new Float64Array(frames), re = new Float64Array(N), im = new Float64Array(N), half = N / 2;
  let prev = new Float64Array(half);
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < N; i++) { re[i] = x[f * hop + i] * w[i]; im[i] = 0; }
    fft(re, im);
    const cur = new Float64Array(half); let s = 0;
    for (let k = 1; k < half; k++) { cur[k] = Math.log(1e-6 + Math.hypot(re[k], im[k])); const d = cur[k] - prev[k]; if (d > 0) s += d; }
    out[f] = f ? s : 0; prev = cur;
  }
  let m = 0; for (const v of out) m += v; m /= out.length || 1;
  for (let i = 0; i < out.length; i++) out[i] -= m;
  return out;
}
/** Pearson correlation of a and b where b is shifted by lag frames (a[i] ↔ b[i + lag]). */
function corrAt(a, b, lag) {
  let sab = 0, saa = 0, sbb = 0, n = 0;
  const from = Math.max(0, -lag), to = Math.min(a.length, b.length - lag);
  for (let i = from; i < to; i++) { const x = a[i], y = b[i + lag]; sab += x * y; saa += x * x; sbb += y * y; n++; }
  return n && saa > 0 && sbb > 0 ? {r:sab / Math.sqrt(saa * sbb), n} : {r:0, n};
}
/** Light blur (±4 frames) so a small speed difference does not split an onset peak over a 15 s piece. */
function blur(e) { const out = new Float64Array(e.length); for (let i = 0; i < e.length; i++) { let s = 0, n = 0; for (let j = Math.max(0, i - 4); j <= Math.min(e.length - 1, i + 4); j++) { const w = 5 - Math.abs(i - j); s += e[j] * w; n += w; } out[i] = s / n; } return out; }
/** Cross-correlation c[lag] = Σ a[i]·b[i + lag] for every lag, by FFT. */
function xcorr(a, b) {
  const size = pow2(a.length + b.length), ar = new Float64Array(size), ai = new Float64Array(size), br = new Float64Array(size), bi = new Float64Array(size);
  ar.set(a); br.set(b); fft(ar, ai); fft(br, bi);
  for (let k = 0; k < size; k++) { const r = ar[k] * br[k] + ai[k] * bi[k], i = ar[k] * bi[k] - ai[k] * br[k]; ar[k] = r; ai[k] = i; }
  fft(ar, ai, true);
  return lag => ar[(lag + size) % size];
}
/** Where the take (rec) may sit in the MR: candidate lags (samples) such that rec sample n ↔ MR sample n + lag.
 * Pieces of the take (≈15 s: start, middle, end) are matched on their own, so a speed difference that builds up over
 * a long take does not blur the match; each piece keeps its few best distinct lags. */
function coarse(rec, mr, {dense = false, onProgress = () => {}} = {}) {
  const ea = blur(envelope(rec)), b = blur(envelope(mr)), piece = Math.min(ea.length, 1500), picked = [];
  const regular = [0, Math.floor((ea.length - piece) / 2), ea.length - piece].map(x => Math.max(0, x));
  const span = Math.max(0,ea.length-piece), step = Math.max(500,Math.ceil(span/(RULES.onsetGridWindows-1)/500)*500);
  const starts = [...new Set([...regular,...(dense?Array.from({length:Math.floor(span/step)+1},(_,i)=>i*step):[])])];
  let topScore = 0;
  for (const [index,p0] of starts.entries()) {
    const a = ea.subarray(p0, p0 + piece), c = xcorr(a, b), cands = [];
    // Require ten seconds of actual overlap, including the envelope window's edges. The old
    // 80%-of-piece bounds excluded the correct lag when playback started late in a short take.
    const overlap = Math.min(piece, Math.floor((RULES.minOverlap * SR - RULES.envWin) / RULES.envHop) + 1);
    if (b.length < overlap) continue;
    for (let lag = overlap - piece; lag <= b.length - overlap; lag++) cands.push([lag, c(lag)]);
    cands.sort((x, y) => y[1] - x[1]);
    const scored = cands.slice(0, 120).map(([lag]) => ({lag, ...corrAt(a, b, lag)})).sort((x, y) => y.r - x.r), mine = [];
    topScore = Math.max(topScore, scored[0]?.r || 0);
    for (const s of scored) { if (s.r < RULES.minScore) break; if (mine.every(m => Math.abs(m.lag - s.lag) > 50)) mine.push(s); if (mine.length >= RULES.candidates / 2) break; }
    for (const m of mine) {
      const lag = (m.lag - p0) * RULES.envHop, prior = picked.find(q => Math.abs(q.lag-lag)<=.3*SR);
      if(!prior)picked.push({lag,score:m.r,...(dense?{votes:1,lastWindow:index}:{})});
      else if(dense){
        if(prior.lastWindow!==index){prior.votes++;prior.lastWindow=index;}
        if(m.r>prior.score){prior.lag=lag;prior.score=m.r;}
      }
    }
    onProgress((index+1)/starts.length);
  }
  picked.sort((x, y) => (dense?y.votes-x.votes:0) || y.score-x.score);
  onProgress(1);
  return {ok:picked.length > 0, reason:picked.length ? '' : 'no-match', score:topScore,
    candidates:picked.slice(0,RULES.candidates).map(({lastWindow,...candidate})=>candidate)};
}

/** Independent start-position proposals, not acceptance evidence. Search the entire MR
 * with short, low-pass 500 Hz waveform anchors. Reuse a bounded FFT workspace even for
 * long files; all proposals still require the original 8 kHz verification below. */
function waveformCandidates(rec, mr, onProgress = () => {}) {
  const factor = RULES.searchFactor, rate = SR / factor, taps = 65, filter = new Float64Array(taps), cutoff = .4 / factor;
  let sum = 0;
  for (let j = 0; j < taps; j++) { const t = j - (taps - 1) / 2; filter[j] = (t ? Math.sin(2*Math.PI*cutoff*t)/(Math.PI*t) : 2*cutoff) * (.5-.5*Math.cos(2*Math.PI*j/(taps-1))); sum += filter[j]; }
  for (let j = 0; j < taps; j++) filter[j] /= sum;
  const low = input => Float32Array.from({length:Math.ceil(input.length/factor)}, (_,i) => {
    let v = 0; for (let j = 0; j < taps; j++) v += (input[i*factor+j-(taps-1)/2] || 0) * filter[j]; return v;
  });
  const a = low(rec), b = low(mr), length = Math.min(a.length,Math.round(RULES.searchAnchorSeconds*rate));
  if (length < rate || b.length < length) return [];
  const block = Math.round(RULES.searchSeconds*rate), step = block-length+1, size = pow2(Math.min(block,b.length)+length), window = hann(length);
  const ar = new Float64Array(size), ai = new Float64Array(size), br = new Float64Array(size), bi = new Float64Array(size), found = [];
  const starts = [...new Set(Array.from({length:RULES.searchAnchors},(_,i)=>Math.round((a.length-length)*i/(RULES.searchAnchors-1))))];
  const blocks = Math.ceil(Math.max(1,b.length-length+1)/step), overlap = Math.min(rec.length,mr.length,RULES.minOverlap*SR);
  for (let base = 0, part = 0; base+length <= b.length; base += step,part++) {
    const count = Math.min(block,b.length-base);br.fill(0);bi.fill(0);br.set(b.subarray(base,base+count));fft(br,bi);
    for (const [index,start] of starts.entries()) {
      ar.fill(0);ai.fill(0);let energy = 0;
      for (let i = 0; i < length; i++) { ar[i] = a[start+i]*window[i]; energy += ar[i]*ar[i]; }
      if (energy > 1e-10) {
        fft(ar,ai);
        for (let k = 0; k < size; k++) { const re=ar[k]*br[k]+ai[k]*bi[k],im=ar[k]*bi[k]-ai[k]*br[k],mag=Math.hypot(re,im)||1;ar[k]=re/mag;ai[k]=im/mag; }
        fft(ar,ai,true);
        const peaks = [];
        for (let pick = 0; pick < 2; pick++) {
          let best = -1, peak = 0;
          for (let j = 0; j <= count-length; j++) if (ar[j]>peak && peaks.every(p=>Math.abs(p-j)>.5*rate)) { best=j;peak=ar[j]; }
          if (best < 0 || peak < 1e-5) break;
          peaks.push(best);const lag=(base+best-start)*factor;
          if (Math.min(rec.length,mr.length-lag)-Math.max(0,-lag)<overlap) continue;
          const near = found.find(p=>Math.abs(p.lag-lag)<.25*SR);
          if (near) { near.votes++;if(peak>near.score){near.lag=lag;near.score=peak;} }
          else found.push({lag,score:peak,votes:1,search:'waveform'});
        }
      }
      onProgress((part+(index+1)/starts.length)/blocks);
    }
  }
  onProgress(1);
  return found.sort((x,y)=>y.votes-x.votes||y.score-x.score).slice(0,RULES.candidates);
}

/* ---------- 2. fine alignment ---------- */
/** GCC-PHAT lag (samples, sub-sample) between rec[start…] and mr[start + guess…], searched within ±range. */
function lagReader(N) {
  const size = pow2(2 * N), w = hann(N);
  const xr = new Float64Array(size), xi = new Float64Array(size), yr = new Float64Array(size), yi = new Float64Array(size);
  return (rec, mr, start, guess, range) => {
  xr.fill(0); xi.fill(0); yr.fill(0); yi.fill(0);
  const g = Math.round(guess);
  for (let i = 0; i < N; i++) { xr[i] = (rec[start + i] || 0) * w[i]; const j = start + g + i; yr[i] = (j >= 0 && j < mr.length ? mr[j] : 0) * w[i]; }
  fft(xr, xi); fft(yr, yi);
  for (let k = 0; k < size; k++) {
    const r = xr[k] * yr[k] + xi[k] * yi[k], i = xr[k] * yi[k] - xi[k] * yr[k], m = Math.hypot(r, i) || 1;
    xr[k] = r / m; xi[k] = i / m;
  }
  fft(xr, xi, true);
  let best = 0, bestV = -Infinity;
  for (let d = -range; d <= range; d++) { const v = xr[(d + size) % size]; if (v > bestV) { bestV = v; best = d; } }
  const at = d => xr[(d + size) % size], l = at(best - 1), c = at(best), r = at(best + 1), den = l - 2 * c + r;
  const frac = den ? 0.5 * (l - r) / den : 0;
  return {lag:g + best + Math.max(-0.5, Math.min(0.5, frac)), peak:bestV};
  };
}
const gccLag = (rec, mr, start, guess, range) => lagReader(RULES.fineWin)(rec, mr, start, guess, range);
/** Lag at the start of the take and the MR speed relative to the take (mr index ≈ lag + n·ratio). */
function fine(rec, mr, coarseLag) {
  const N = RULES.fineWin, range = Math.round(RULES.fineSearch * SR);
  const from = Math.max(0, -coarseLag), to = Math.min(rec.length, mr.length - coarseLag) - N;
  if (to - from < N) return {lag:coarseLag, ratio:1, points:0};
  const pts = [];
  // Windows from the start of the overlap onwards, so a speed difference is followed as it grows.
  for (let k = 0; k < RULES.fineCount; k++) {
    const start = Math.round(from + (to - from) * (k + 0.5) / RULES.fineCount);
    const est = pts.length >= 2 ? fit(pts).lag + (fit(pts).ratio - 1) * start : pts.length ? pts[0][1] : coarseLag;
    const g = gccLag(rec, mr, start, est, range);
    if (g.peak > 0.05) pts.push([start, g.lag, g.peak]);
  }
  if (!pts.length) return {lag:coarseLag, ratio:1, points:0};
  // Drop windows off the line by > 10 ms (a window of silence or of solo voice); the line itself may slope (speed).
  let line = fit(pts), good = pts;
  for (let pass = 0; pass < 2 && good.length > 2; pass++) {
    const kept = good.filter(([x, y]) => Math.abs(line.lag + (line.ratio - 1) * x - y) < 0.01 * SR);
    if (kept.length < 2 || kept.length === good.length) break;
    good = kept; line = fit(good);
  }
  return {...line, points:good.length,
    phasePeak:good.reduce((s, p) => s + p[2], 0) / good.length,
    errorSamples:Math.sqrt(good.reduce((s, [x,y]) => s + (line.lag + (line.ratio - 1) * x - y) ** 2, 0) / good.length)};
}
function fit(pts) {
  if (pts.length < 2) return {lag:pts[0][1], ratio:1};
  const n = pts.length, mx = pts.reduce((s, p) => s + p[0], 0) / n, my = pts.reduce((s, p) => s + p[1], 0) / n;
  let sxy = 0, sxx = 0; for (const [x, y] of pts) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; }
  const b = sxx ? sxy / sxx : 0;
  return {lag:my - b * mx, ratio:1 + b};
}

/* A long-window fallback retrieves a waveform match when the onset peak is displaced, then
 * follows local clock/codec drift. It must establish evidence across the take before subtraction.
 * A relaxed global line alone is insufficient: the reference is warped, uncertain stretches
 * are left as recorded, and the transfer is estimated without the block being subtracted. */
function robustLine(points) {
  let best = [];
  for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) {
    const line = fit([points[i], points[j]]);
    if (Math.abs(line.ratio - 1) > 0.02) continue;
    const kept = points.filter(([x,y]) => Math.abs(y - line.lag - (line.ratio - 1) * x) < 80);
    if (kept.length > best.length) best = kept;
  }
  if (best.length < RULES.anchorWindows) return null;
  const line = fit(best);
  return {...line, points:best.length, phasePeak:best.reduce((s,p) => s + p[2], 0) / best.length,
    errorSamples:Math.sqrt(best.reduce((s,[x,y]) => s + (y - line.lag - (line.ratio - 1) * x) ** 2, 0) / best.length),
    span:best.at(-1)[0] - best[0][0]};
}
function findAnchors(rec, mr, candidates, onProgress) {
  const N = RULES.anchorWin, read = lagReader(N), found = [];
  for (const [index,candidate] of candidates.entries()) {
    const lag = candidate.lag, from = Math.max(0, -lag), to = Math.min(rec.length, mr.length - lag) - N;
    if (to - from < N) continue;
    const points = [];
    for (let k = 0; k < RULES.anchorCount; k++) {
      const start = Math.round(from + (to - from) * (k + 0.5) / RULES.anchorCount);
      const g = read(rec, mr, start, lag, Math.round(RULES.anchorSearch * SR));
      if (g.peak >= 0.07) points.push([start + N / 2, g.lag, g.peak]);
    }
    const line = robustLine(points);
    // Whole-file search has no independent onset agreement. Require strong correspondence
    // in nearly every anchor; a different arrangement can share several exact chord passages.
    const required = candidate.search ? Math.ceil(RULES.anchorCount*.85) : RULES.anchorWindows;
    const peak = candidate.search ? RULES.verifiedPeak : RULES.anchorPeak;
    if (line && line.points >= required && line.phasePeak >= peak && line.errorSamples <= RULES.anchorError && line.span >= (to - from) * 0.4)
      found.push({...line, score:candidate.score, ...(candidate.search ? {search:candidate.search} : {})});
    onProgress((index + 1) / candidates.length);
  }
  return found.sort((a,b) => b.phasePeak - a.phasePeak);
}
const median = values => values.sort((a,b) => a - b)[Math.floor(values.length / 2)];
/** Confidence-weighted local quadratic fit. Downweight ambiguous peaks; a straight blur
 * biases a changing delay enough to leave audible high-frequency MR in the result. */
function smoothTrack(points) {
  return points.map((point,index) => {
    const near = points.slice(Math.max(0,index - 3),index + 4).filter(p => Math.abs(p[0] - point[0]) <= 2 * SR);
    const a = Array.from({length:3}, () => [0,0,0,0]);
    for (const [x,y,peak] of near) {
      const t = (x - point[0]) / SR, weight = peak ** 4, powers = [1,t,t*t,t*t*t,t*t*t*t];
      for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) a[i][j] += weight * powers[i+j]; a[i][3] += weight * (y - point[1]) * powers[i]; }
    }
    for (let col = 0; col < 3; col++) {
      let pivot = col;
      for (let row = col + 1; row < 3; row++) if (Math.abs(a[row][col]) > Math.abs(a[pivot][col])) pivot = row;
      [a[col],a[pivot]] = [a[pivot],a[col]];
      const d = a[col][col]; if (Math.abs(d) < 1e-10) return [...point,0];
      for (let j = col; j < 4; j++) a[col][j] /= d;
      for (let i = 0; i < 3; i++) { if (i === col) continue; const f = a[i][col]; for (let j = col; j < 4; j++) a[i][j] -= f * a[col][j]; }
    }
    return [point[0],point[1] + a[0][3],point[2],a[1][3] / SR];
  });
}
function localTrack(rec, mr, line, onProgress = () => {}, stats = null) {
  const N = RULES.fineWin, read = lagReader(N), points = [];
  const from = Math.max(0, Math.ceil(-line.lag / line.ratio)), to = Math.min(rec.length, Math.floor((mr.length - line.lag) / line.ratio)) - N;
  for (let start = from; start <= to; start += RULES.localStep) {
    const g = read(rec, mr, start, line.lag + (line.ratio - 1) * (start + N / 2), RULES.localSearch);
    points.push([start + N / 2,g.lag,g.peak]);
    onProgress((start - from + RULES.localStep) / Math.max(RULES.localStep,to - from + RULES.localStep));
  }
  const selected = points.filter(([x,y,peak],i) => {
    const radius = Math.min(3,i,points.length - 1 - i);
    return peak >= RULES.localPeak && Math.abs(y - median(points.slice(i - radius,i + radius + 1).map(p => p[1]))) <= RULES.localOutlier;
  });
  const matchedFraction=points.length?selected.length/points.length:0;
  if(stats)stats.bestLocalFraction=Math.max(stats.bestLocalFraction||0,matchedFraction);
  if (selected.length < RULES.anchorWindows) return null;
  // A low-confidence gap must not be bridged with an arbitrary delay. Large jumps also split
  // the trusted stretches; no reference is subtracted in their unsupported middle.
  const good = smoothTrack(selected), heard = new Float32Array(rec.length);
  let index = 0, covered = 0;
  function at(n) {
    while (index + 1 < good.length && good[index + 1][0] < n) index++;
    const a = good[index], b = good[Math.min(index + 1,good.length - 1)], h = b[0] - a[0];
    const u = h ? Math.max(0,Math.min(1,(n - a[0]) / h)) : 0;
    const distance = Math.min(Math.abs(n - a[0]),Math.abs(n - b[0]));
    const supported = h <= 4 * SR && Math.abs(b[1] - a[1]) <= Math.max(8,h * 0.005) && n >= a[0] && n <= b[0];
    const jump = h > 0 && Math.abs(b[1] - a[1]) > Math.max(8,h * 0.005) && n > a[0] && n < b[0];
    const weight = jump ? 0 : supported ? 1 : Math.max(0,Math.min(1,(1.5 * SR - distance) / (0.5 * SR)));
    const nearest = Math.abs(n - a[0]) <= Math.abs(n - b[0]) ? a : b;
    const lag = supported ? (2*u*u*u - 3*u*u + 1)*a[1] + (u*u*u - 2*u*u + u)*h*a[3] + (-2*u*u*u + 3*u*u)*b[1] + (u*u*u - u*u)*h*b[3]
      : nearest[1] + (n - nearest[0]) * Math.max(-0.005,Math.min(0.005,nearest[3]));
    return {lag,weight};
  }
  for (let n = 0; n < rec.length; n++) {
    const {lag,weight} = at(n), p = n + lag, i = Math.floor(p), f = p - i;
    if (weight > 0 && i >= 0 && i + 1 < mr.length) { heard[n] = (mr[i]*(1-f) + mr[i+1]*f) * weight; covered++; }
  }
  const coverage = covered / rec.length;
  if(stats)stats.bestCoverage=Math.max(stats.bestCoverage||0,coverage);
  if (coverage < RULES.localCoverage) return null;
  return {heard, coverage, matchedFraction, points:good.length, blend(voice) {
    index = 0;
    for (let n = 0; n < rec.length; n++) { const {weight} = at(n); voice[n] = rec[n] + weight * (voice[n] - rec[n]); }
  }};
}
function cancelLocally(rec, mr, candidates, onProgress, {minMatchFraction=0,stats=null}={}) {
  const seen = new Set(), lines = findAnchors(rec,mr,candidates,p => onProgress(0.5 + 0.15*p)).filter(line => {
    // Identical integer search windows produce identical local tracks. Do not reprocess
    // the same match proposed independently by the onset and waveform searches.
    const from = Math.max(0,Math.ceil(-line.lag/line.ratio)), to = Math.min(rec.length,Math.floor((mr.length-line.lag)/line.ratio))-RULES.fineWin;
    let key = from+':'+to;
    for(let start=from;start<=to;start+=RULES.localStep)key+=','+Math.round(line.lag+(line.ratio-1)*(start+RULES.fineWin/2));
    if(seen.has(key))return false;seen.add(key);return true;
  });
  if(stats)stats.anchorMatches=lines.length;
  let before = 0, best = null, bestReduction = -Infinity;
  for (let n = 0; n < rec.length; n++) before += rec[n] ** 2;
  onProgress(0.65);
  for(const [index,line] of lines.entries()){
    const begin=.65+.35*index/lines.length, finish=.65+.35*(index+1)/lines.length;
    const progress = p => onProgress(Math.min(finish,begin+(finish-begin)*p));
    const track = localTrack(rec,mr,line,p => progress(.4*p),stats);
    if(!track || track.matchedFraction<minMatchFraction){onProgress(finish);continue;}
    const result = subtract(rec,track.heard,p => progress(.4+.6*p),{transferRadius:RULES.transferRadius,excludeCurrent:true,residual:0});
    track.blend(result.voice);
    let after = 0;for(let n=0;n<rec.length;n++)after+=result.voice[n]**2;
    // Compare every independently validated match by held-out whole-take prediction,
    // not its short anchor peak. Keep only the best residual, never all candidate audio.
    const reduction = before > 0 && after > 0 ? 10*Math.log10(before/after) : 0;
    if(reduction>=.05 && reduction>bestReduction){bestReduction=reduction;
      best={ok:true,voice:result.voice,report:{offsetSeconds:round(line.lag/SR,3),speed:round(line.ratio,5),score:round(line.score,3),
    windows:line.points,tried:candidates.length,removedDb:round(reduction,1),alignmentVerified:true,
    method:'local',localWindows:track.points,coverage:round(track.coverage,3),phasePeak:round(line.phasePeak,3),...(line.search ? {search:line.search} : {})}};
    }
    onProgress(finish);
  }
  return best;
}

/* ---------- 3. subtraction ---------- */
/** The MR as heard at each sample of the take (linear interpolation; silence outside the file). */
function alignedMr(mr, length, lag, ratio) {
  const out = new Float32Array(length);
  for (let n = 0; n < length; n++) { const p = lag + n * ratio, i = Math.floor(p), f = p - i; if (i >= 0 && i + 1 < mr.length) out[n] = mr[i] * (1 - f) + mr[i + 1] * f; }
  return out;
}
function stft(x, frames, start = 0, reuse) {
  const N = RULES.win, hop = RULES.hop, w = hann(N), half = N / 2 + 1;
  const re = reuse?.re || Array.from({length:RULES.block}, () => new Float64Array(half)), im = reuse?.im || Array.from({length:RULES.block}, () => new Float64Array(half));
  const br = new Float64Array(N), bi = new Float64Array(N);
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < N; i++) { const j = (start + f) * hop + i; br[i] = (j < x.length ? x[j] : 0) * w[i]; bi[i] = 0; }
    fft(br, bi);
    re[f].set(br.subarray(0, half)); im[f].set(bi.subarray(0, half));
  }
  return {re, im};
}
/** Subtract the lined-up MR. Returns the voice estimate and how much MR was removed. */
function subtract(rec, mrAligned, onProgress = () => {}, {sharedTransfer = false, transferRadius = 0, excludeCurrent = false, residual = RULES.residual} = {}) {
  const N = RULES.win, hop = RULES.hop, half = N / 2 + 1, frames = Math.ceil(Math.max(0, rec.length - N) / hop) + 1;
  const B = RULES.block;
  const out = new Float64Array(N), voice = new Float32Array(rec.length), mask = N - 1;
  const norm = 1.5 * (RULES.hop * 4 / N); // Σ hann² over a 75 % overlap
  const w = hann(N), br = new Float64Array(N), bi = new Float64Array(N);
  let before = 0, after = 0, mrPow = 0;
  const blocks = Math.ceil(frames / B), pending = new Map();
  let spare = null;
  // Complex gain per block and bin, least squares: H = Σ X·conj(R) / Σ |R|², smoothed over neighbouring blocks.
  // Keep only the current and next block's spectra. Whole-take STFTs used hundreds of MB on long phone takes.
  function block(b) {
    if (pending.has(b)) return pending.get(b);
    const count = Math.min(B, frames - b * B), X = stft(rec, count, b * B, spare?.X), R = stft(mrAligned, count, b * B, spare?.R);
    spare = null;
    const a = new Float64Array(half), c = new Float64Array(half), d = new Float64Array(half);
    for (let f = 0; f < count; f++) for (let k = 0; k < half; k++) {
      const xr = X.re[f][k], xi = X.im[f][k], rr = R.re[f][k], ri = R.im[f][k];
      a[k] += xr * rr + xi * ri; c[k] += xi * rr - xr * ri; d[k] += rr * rr + ri * ri;
    }
    const value = {X, R, a, c, d, count}; pending.set(b, value); return value;
  }
  // With a quieter MR, fitting a different gain in each short block can fit away the singer.
  // Estimate one room response over the take instead. Reuse the same bounded spectra; neither
  // this extra pass nor the subtraction allocates a whole-take spectrogram.
  let shared = null;
  if (sharedTransfer && !transferRadius) {
    shared = {a:new Float64Array(half), c:new Float64Array(half), d:new Float64Array(half)};
    for (let b = 0; b < blocks; b++) {
      const s = block(b);
      for (let k = 0; k < half; k++) { shared.a[k] += s.a[k]; shared.c[k] += s.c[k]; shared.d[k] += s.d[k]; }
      spare = {X:s.X, R:s.R}; pending.delete(b);
      onProgress(0.25 * (b + 1) / blocks);
    }
  }
  const statistics = [];
  if (transferRadius) {
    for (let b = 0; b < blocks; b++) {
      const s = block(b); statistics.push({a:s.a,c:s.c,d:s.d});
      spare = {X:s.X,R:s.R}; pending.delete(b);
      onProgress(0.25 * (b + 1) / blocks);
    }
  }
  for (let b = 0; b < blocks; b++) {
    const current = block(b), {X, R, count} = current;
    if (b + 1 < blocks) block(b + 1);
    const hr = new Float64Array(half), hi = new Float64Array(half);
    for (let k = 0; k < half; k++) {
      let a = 0, c = 0, d = 0;
      for (let j = Math.max(0, b - 1); j <= Math.min(blocks - 1, b + 1); j++) { const wgt = j === b ? 2 : 1, s = pending.get(j); a += wgt * s.a[k]; c += wgt * s.c[k]; d += wgt * s.d[k]; }
      if (shared) { a = shared.a[k]; c = shared.c[k]; d = shared.d[k]; }
      if (transferRadius) {
        a = c = d = 0;
        for (let j = Math.max(0,b - transferRadius); j <= Math.min(blocks - 1,b + transferRadius); j++) {
          if (excludeCurrent && j === b) continue;
          const s = statistics[j]; a += s.a[k]; c += s.c[k]; d += s.d[k];
        }
      }
      if (d > 1e-9) { hr[k] = a / d; hi[k] = c / d; }
    }
    for (let f = 0; f < count; f++) {
      for (let k = 0; k < half; k++) {
        const xr = X.re[f][k], xi = X.im[f][k], rr = R.re[f][k], ri = R.im[f][k];
        const mr = hr[k] * rr - hi[k] * ri, mi = hr[k] * ri + hi[k] * rr; // H·R: the MR as the microphone heard it
        let er = xr - mr, ei = xi - mi;
        const pe = er * er + ei * ei, pm = mr * mr + mi * mi;
        const g = pe > 0 ? Math.max(RULES.floor, Math.sqrt(Math.max(0, 1 - residual * pm / pe))) : 0;
        er *= g; ei *= g;
        before += xr * xr + xi * xi; after += er * er + ei * ei; mrPow += pm;
        br[k] = er; bi[k] = ei; if (k && k < half - 1) { br[N - k] = er; bi[N - k] = -ei; }
      }
      fft(br, bi, true);
      const start = (b * B + f) * hop;
      for (let i = 0; i < N; i++) out[(start + i) & mask] += br[i] * w[i];
      // Future windows start at start + hop. These samples are complete; recycle the overlap-add ring.
      for (let i = start; i < Math.min(rec.length, start + hop); i++) { voice[i] = out[i & mask] / norm; out[i & mask] = 0; }
    }
    spare = {X, R};
    current.X = current.R = null; // retain neighbouring statistics, recycle spectra for the next block
    pending.delete(b - 1);
    const extraPass = shared || transferRadius;
    onProgress((extraPass ? 0.25 : 0) + (extraPass ? 0.75 : 1) * (b + 1) / blocks);
  }
  for (let i = frames * hop; i < rec.length; i++) voice[i] = out[i & mask] / norm;
  return {voice, removedDb:after > 0 ? Math.round(10 * Math.log10(before / after) * 10) / 10 : null, mrShareDb:mrPow > 0 && after > 0 ? Math.round(10 * Math.log10(mrPow / after) * 10) / 10 : null};
}

/** The earlier pipeline (onset candidates, waveform anchors, local tracking). Used when the harmonic search below finds
 * nothing that verifies; unchanged. */
function legacyCancel(rec, mr, {onProgress = () => {}} = {}) {
  onProgress(0);
  if (rec.length < SR * 3 || mr.length < SR * 3) return {ok:false, reason:'short'};
  const c = coarse(rec, mr);
  onProgress(0.05);
  const alignment = (stage, f) => ({stage, score:round(f?.score ?? c.score, 3),
    offsetSeconds:f ? round(f.lag / SR, 3) : null, speed:f ? round(f.ratio, 5) : null,
    windows:f?.points || 0, phasePeak:round(f?.phasePeak, 3), errorSamples:round(f?.errorSamples, 3)});
  // Try each candidate on the same excerpt of the take; the true position removes the most level.
  const tries = [];
  const examine = (candidates,begin,finish) => {for (const [index, cand] of candidates.entries()) {
    onProgress(begin + (finish-begin) * index / candidates.length);
    const f = fine(rec, mr, cand.lag);
    if (!f.points || Math.abs(f.ratio - 1) > 0.02) continue;
    const from = Math.max(0, Math.ceil(-f.lag / f.ratio)), to = Math.min(rec.length, Math.floor((mr.length - f.lag) / f.ratio));
    const len = Math.min(to - from, RULES.trySeconds * SR), start = from + Math.max(0, Math.floor((to - from - len) / 2));
    if (len < SR * 2) continue;
    const part = rec.subarray(start, start + len), heard = alignedMr(mr, len, f.lag + start * f.ratio, f.ratio);
    const required = cand.search ? Math.ceil(RULES.fineCount*.85) : RULES.verifiedWindows;
    const verified = f.points >= required && f.phasePeak >= RULES.verifiedPeak && f.errorSamples <= RULES.verifiedError;
    tries.push({...f, verified, score:cand.score, removed:subtract(part, heard).removedDb || 0,...(cand.search ? {search:cand.search} : {})});
  }};
  examine(c.candidates,0.05,0.35);
  let extra = [];
  if (!tries.some(t=>t.verified)) {
    extra=waveformCandidates(rec,mr,p=>onProgress(0.35+.1*p));
    examine(extra,0.45,0.5);
  }
  // Prefer consistent waveform alignment to a loudness drop: a wrong repeated phrase can also
  // lose energy in a fitted filter. A quieter but verified MR is not a different source file.
  tries.sort((x, y) => Number(y.verified) - Number(x.verified) || (x.verified ? y.phasePeak - x.phasePeak : y.removed - x.removed));
  const best=tries[0];
  if (!best || !best.verified) {
    const local = cancelLocally(rec,mr,[...c.candidates,...extra],p=>onProgress(.5+(p-.5)*.5));
    if (local) {onProgress(1);return local;}
    // A three-window onset miss and a five-anchor waveform miss are not evidence
    // that the MR differs. Repeated agreement elsewhere can still locate it.
    onProgress(.75);
    const grid=coarse(rec,mr,{dense:true,onProgress:p=>onProgress(.75+.1*p)});
    const stats={candidates:grid.candidates.length,repeatVotes:grid.candidates[0]?.votes||0};
    const rescued=cancelLocally(rec,mr,grid.candidates,p=>onProgress(.85+(p-.5)*.3),{minMatchFraction:RULES.onsetGridMinMatch,stats});
    onProgress(1);
    if(rescued){rescued.report.tried+=c.candidates.length+extra.length;rescued.report.search='onset-grid';return rescued;}
    return {ok:false, reason:'no-match', score:round(c.score, 3), removedDb:best ? round(best.removed, 1) : null,
      alignment:alignment(best ? 'validation' : c.ok ? 'fine' : 'coarse', best),search:stats};
  }
  const s = subtract(rec, alignedMr(mr, rec.length, best.lag, best.ratio), p => onProgress(.5+p*.5), {sharedTransfer:best.removed < RULES.minRemoved});
  return {ok:true, voice:s.voice, report:{offsetSeconds:round(best.lag / SR, 3), speed:round(best.ratio, 5), score:round(best.score, 3), windows:best.points, tried:tries.length, removedDb:s.removedDb, alignmentVerified:best.verified,...(best.search ? {search:best.search} : {})}};
}
const round = (x, d = 0) => Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : null;

/* ---------- 1b. harmonic coarse search (mralign1) ---------- */
/** Per 32 ms frame: positive change of log energy in 20 bands (250–3500 Hz, the phone speaker's range) and the
 * 12 pitch classes (shape per frame), each row standardised over time. A loud voice adds its own notes, but the
 * MR's drum hits and chord changes still line up over the whole take. */
function harmonicFeatures(x) {
  const N = RULES.featWin, hop = RULES.featHop, w = hann(N), frames = Math.max(0, Math.floor((x.length - N) / hop) + 1);
  const nb = RULES.featBands, bin = SR / N, edges = Array.from({length:nb + 1}, (_, i) => Math.round(RULES.featLo * (RULES.featHi / RULES.featLo) ** (i / nb) / bin));
  const pcOf = new Int8Array(N / 2).fill(-1);
  for (let k = Math.ceil(RULES.featLo / bin); k < Math.min(N / 2, RULES.chromaHi / bin); k++) pcOf[k] = ((Math.round(12 * Math.log2(k * bin / 440)) % 12) + 12) % 12;
  const rows = Array.from({length:nb + 12}, () => new Float32Array(frames)), prev = new Float64Array(nb), band = new Float64Array(nb), pc = new Float64Array(12);
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < N; i++) { re[i] = x[f * hop + i] * w[i]; im[i] = 0; }
    fft(re, im);
    pc.fill(0);
    for (let b = 0; b < nb; b++) { let e = 0; for (let k = edges[b]; k < edges[b + 1]; k++) e += re[k] * re[k] + im[k] * im[k]; band[b] = Math.log(1e-9 + e); }
    for (let k = 0; k < N / 2; k++) if (pcOf[k] >= 0) pc[pcOf[k]] += re[k] * re[k] + im[k] * im[k];
    for (let b = 0; b < nb; b++) { rows[b][f] = f ? Math.max(0, band[b] - prev[b]) : 0; prev[b] = band[b]; }
    let m = 0; for (let p = 0; p < 12; p++) { pc[p] = Math.log(1e-9 + pc[p]); m += pc[p]; }
    m /= 12; let v = 0; for (let p = 0; p < 12; p++) v += (pc[p] - m) ** 2; v = Math.sqrt(v / 12) || 1;
    for (let p = 0; p < 12; p++) rows[nb + p][f] = (pc[p] - m) / v;
  }
  for (const r of rows) {
    let m = 0; for (const v of r) m += v; m /= r.length || 1;
    let s2 = 0; for (const v of r) s2 += (v - m) ** 2; const sd = Math.sqrt(s2 / (r.length || 1)) || 1;
    for (let i = 0; i < r.length; i++) r[i] = (r[i] - m) / sd;
  }
  return {rows, frames};
}
/** Candidate (lag, ratio) pairs: every lag and speed scored by the normalised correlation of the feature rows.
 * Returns the best distinct lags and how clearly the best stands out (z against all lags). */
function harmonicSearch(rec, mr, onProgress = () => {}) {
  const A = harmonicFeatures(rec); onProgress(.2);
  const M = harmonicFeatures(mr); onProgress(.5);
  const hop = RULES.featHop, rows = A.rows.length, T = A.frames, MF = M.frames;
  const ratios = []; for (let r = 1 - RULES.ratioSpan; r <= 1 + RULES.ratioSpan + 1e-9; r += RULES.ratioStep) ratios.push(Math.round(r * 1e5) / 1e5);
  const minOv = Math.round(RULES.harmonicMinOverlap * SR / hop);
  if (T < 2 || MF < minOv) return {candidates:[], z:0, score:0};
  const maxTr = Math.floor((T - 1) * ratios.at(-1)) + 1, size = pow2(maxTr + MF + 2);
  // Energy prefix sums for the per-lag normalisation (rows are standardised, but silence and partial overlaps vary).
  const prefix = (F, n) => { const p = new Float64Array(n + 1); for (let t = 0; t < n; t++) { let e = 0; for (const r of F.rows) e += r[t] * r[t]; p[t + 1] = p[t] + e; } return p; };
  const pm = prefix(M, MF);
  const accR = ratios.map(() => new Float64Array(size)), accI = ratios.map(() => new Float64Array(size));
  const ar = new Float64Array(size), ai = new Float64Array(size), br = new Float64Array(size), bi = new Float64Array(size);
  const resampled = ratios.map(r => { const Tr = Math.floor((T - 1) * r) + 1, idx = new Float64Array(Tr); for (let u = 0; u < Tr; u++) idx[u] = u / r; return idx; });
  // Two real rows per complex FFT (row j in re, row j+1 in im), separated by symmetry.
  for (let j = 0; j < rows; j += 2) {
    const m0 = M.rows[j], m1 = M.rows[j + 1];
    br.fill(0); bi.fill(0); br.set(m0); if (m1) bi.set(m1); fft(br, bi);
    for (const [ri, idx] of resampled.entries()) {
      const a0 = A.rows[j], a1 = A.rows[j + 1];
      ar.fill(0); ai.fill(0);
      for (let u = 0; u < idx.length; u++) { const p = idx[u], i = Math.floor(p), f = p - i, i1 = Math.min(T - 1, i + 1); ar[u] = a0[i] * (1 - f) + a0[i1] * f; if (a1) ai[u] = a1[i] * (1 - f) + a1[i1] * f; }
      fft(ar, ai);
      const sr = accR[ri], si = accI[ri];
      for (let k = 0; k < size; k++) {
        const n = (size - k) % size;
        // X0 = (Z[k] + conj Z[n]) / 2, X1 = (Z[k] - conj Z[n]) / 2i, the same for the MR; accumulate conj(A)·M per row.
        const x0r = (ar[k] + ar[n]) / 2, x0i = (ai[k] - ai[n]) / 2, x1r = (ai[k] + ai[n]) / 2, x1i = -(ar[k] - ar[n]) / 2;
        const y0r = (br[k] + br[n]) / 2, y0i = (bi[k] - bi[n]) / 2, y1r = (bi[k] + bi[n]) / 2, y1i = -(br[k] - br[n]) / 2;
        sr[k] += x0r * y0r + x0i * y0i + (a1 ? x1r * y1r + x1i * y1i : 0);
        si[k] += x0r * y0i - x0i * y0r + (a1 ? x1r * y1i - x1i * y1r : 0);
      }
    }
    onProgress(.5 + .4 * (j + 2) / rows);
  }
  const best = new Map();
  for (const [ri, ratio] of ratios.entries()) {
    const sr = accR[ri], si = accI[ri]; fft(sr, si, true);
    const idx = resampled[ri], Tr = idx.length, pa = new Float64Array(Tr + 1);
    for (let u = 0; u < Tr; u++) { const p = idx[u], i = Math.floor(p), f = p - i, i1 = Math.min(T - 1, i + 1); let e = 0; for (const r of A.rows) { const v = r[i] * (1 - f) + r[i1] * f; e += v * v; } pa[u + 1] = pa[u] + e; }
    const ov = Math.min(minOv, Tr);
    for (let lag = ov - Tr; lag <= MF - ov; lag++) {
      const u0 = Math.max(0, -lag), u1 = Math.min(Tr, MF - lag);
      if (u1 - u0 < ov) continue;
      const ea = pa[u1] - pa[u0], em = pm[u1 + lag] - pm[u0 + lag];
      if (ea <= 0 || em <= 0) continue;
      const score = sr[(lag + size) % size] / Math.sqrt(ea * em), prior = best.get(lag);
      if (!prior || score > prior.score) best.set(lag, {lag, ratio, score});
    }
  }
  const all = [...best.values()];
  if (!all.length) return {candidates:[], z:0, score:0};
  const values = all.map(c => c.score).sort((a, b) => a - b), med = values[values.length >> 1];
  const mad = values.map(v => Math.abs(v - med)).sort((a, b) => a - b)[values.length >> 1] * 1.4826 || 1e-9;
  all.sort((a, b) => b.score - a.score);
  const apart = Math.round(RULES.harmonicApart * SR / hop), picked = [];
  for (const c of all) { if (picked.every(p => Math.abs(p.lag - c.lag) > apart)) picked.push(c); if (picked.length >= RULES.harmonicCandidates) break; }
  // At the best lag, the beat (band onsets) and the harmony (pitch classes, in any key) on their own: another version
  // of the song shares both without sharing the waveform.
  const top = picked[0], nb = RULES.featBands, part = (from, to, shift = 0) => {
    let sab = 0, saa = 0, sbb = 0;
    for (let u = Math.max(0, -top.lag); u < Math.min(Math.floor((T - 1) * top.ratio) + 1, MF - top.lag); u++) {
      const p = u / top.ratio, i = Math.floor(p), f = p - i, i1 = Math.min(T - 1, i + 1);
      for (let r = from; r < to; r++) {
        const a = A.rows[r][i] * (1 - f) + A.rows[r][i1] * f, b = M.rows[r < nb ? r : nb + (r - nb + shift) % 12][u + top.lag];
        sab += a * b; saa += a * a; sbb += b * b;
      }
    }
    return saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : 0;
  };
  const beat = part(0, nb), harmony = Math.max(...Array.from({length:12}, (_, k) => part(nb, nb + 12, k)));
  onProgress(1);
  return {candidates:picked.map(c => ({lag:c.lag * hop, ratio:c.ratio, score:c.score, search:'harmonic'})), z:(top.score - med) / mad, score:top.score, beat, harmony};
}

/* ---------- 1c. line verification ---------- */
/** Drift-compensated GCC-PHAT reader for windows of the take: the MR is resampled at the candidate's speed, so a
 * speed difference does not smear the peak inside a window. Rec spectra are cached per window start. */
function phatReader() {
  const W = RULES.verifyWin, N = 2 * pow2(W), w = hann(W), kLo = Math.ceil(RULES.verifyLo / SR * N), kHi = Math.floor(RULES.verifyHi / SR * N);
  const xr = new Float64Array(N), xi = new Float64Array(N), yr = new Float64Array(N), yi = new Float64Array(N), cache = new Map();
  return {W, read(rec, mr, s, lag, ratio, D, peakRange = D) {
    let X = cache.get(s);
    if (!X) {
      xr.fill(0); xi.fill(0); let e = 0;
      for (let i = 0; i < W; i++) { xr[i] = (rec[s + i] || 0) * w[i]; e += xr[i] * xr[i]; }
      if (e < 1e-10) X = null; else { fft(xr, xi); X = {re:Float32Array.from(xr), im:Float32Array.from(xi)}; }
      cache.set(s, X);
    }
    if (!X) return null;
    yr.fill(0); yi.fill(0); let e = 0;
    for (let j = 0; j < W + 2 * D; j++) { const q = lag + (s + j - D) * ratio, k = Math.floor(q), f = q - k; const v = k >= 0 && k + 1 < mr.length ? mr[k] * (1 - f) + mr[k + 1] * f : 0; yr[j] = v; e += v * v; }
    if (e < 1e-10) return null;
    fft(yr, yi);
    for (let k = 0; k < N; k++) {
      const kk = k <= N / 2 ? k : N - k;
      if (kk < kLo || kk > kHi) { yr[k] = yi[k] = 0; continue; }
      const r = X.re[k] * yr[k] + X.im[k] * yi[k], i = X.re[k] * yi[k] - X.im[k] * yr[k], m = Math.hypot(r, i) || 1;
      yr[k] = r / m; yi[k] = i / m;
    }
    fft(yr, yi, true);
    // yr[m] = Σ x[i]·y[i + m]; m = D is the candidate's own position.
    let best = D, bv = -Infinity;
    for (let m = D - peakRange; m <= D + peakRange; m++) if (yr[m] > bv) { bv = yr[m]; best = m; }
    // Noise level of the correlation away from the peak (mean |c| of a Gaussian is 0.80 σ).
    let sum = 0, n = 0;
    for (let m = 0; m <= 2 * D; m++) if (Math.abs(m - best) > 8) { sum += Math.abs(yr[m]); n++; }
    const sigma = (sum / (n || 1)) / 0.7979 || 1e-12, l = best > 0 ? yr[best - 1] : bv, r = yr[best + 1], den = l - 2 * bv + r;
    return {d:best - D + (den ? Math.max(-.5, Math.min(.5, .5 * (l - r) / den)) : 0), z:bv / sigma, peak:bv};
  }};
}
/** The line most window matches agree with, within tol samples. Points are [n, lag at n (mr index − n), z, peak], the
 * convention of fit(): lag(n) = lag + (ratio − 1)·n. */
function bestLine(pts, tol, zMin) {
  let best = [];
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
    if (pts[i][2] < zMin || pts[j][2] < zMin) continue;
    const b = (pts[j][1] - pts[i][1]) / (pts[j][0] - pts[i][0]), a = pts[i][1] - b * pts[i][0];
    if (Math.abs(b) > RULES.ratioSpan + 0.002) continue;
    const kept = pts.filter(p => p[2] >= zMin && Math.abs(p[1] - a - b * p[0]) <= tol);
    if (kept.length > best.length) best = kept;
  }
  if (best.length < 2) return null;
  const line = fit(best);
  return {...line, inliers:best.length, meanZ:best.reduce((s, p) => s + p[2], 0) / best.length, span:best.at(-1)[0] - best[0][0],
    phasePeak:best.reduce((s, p) => s + p[3], 0) / best.length,
    errorSamples:Math.sqrt(best.reduce((s, [x, y]) => s + (line.lag + (line.ratio - 1) * x - y) ** 2, 0) / best.length)};
}
function overlapOf(n, mr, lag, ratio) { return [Math.max(0, Math.ceil(-lag / ratio)), Math.min(n, Math.floor((mr.length - lag) / ratio))]; }
/** Waveform evidence for one candidate: a wide pass (±D around the coarse guess) and a narrow pass around the line it
 * found. ok: enough windows on one line, spread over the take. nonlinear: strong matches that no line explains. */
function verifyCandidate(rec, mr, cand, reader, {wide = 0} = {}) {
  const W = reader.W, [from, end] = overlapOf(rec.length, mr, cand.lag, cand.ratio), to = end - W;
  if (to - from < 0) return {ok:false, windows:0, inliers:0};
  const count = Math.max(1, Math.min(RULES.verifyMax, Math.floor((to - from) / (W * 0.75)) + 1));
  const starts = Array.from({length:count}, (_, k) => Math.round(count === 1 ? from : from + (to - from) * k / (count - 1)));
  const D = wide || Math.min(6144, 768 + Math.ceil((RULES.ratioStep / 2 + 0.0002) * (end - from)));
  const pass = (lag, ratio, d, range) => starts.map(s => { const g = reader.read(rec, mr, s, lag, ratio, d, range); const n = s + W / 2; return g ? [n, lag + (ratio - 1) * n + g.d, g.z, g.peak] : [n, 0, 0, 0]; });
  const p1 = pass(cand.lag, cand.ratio, D, D), l1 = bestLine(p1, RULES.verifyWideTol, 4);
  const strong = p1.filter(p => p[2] >= RULES.nonlinearZ).length;
  const nonlinear = strong >= RULES.verifyMinInliers + 1 && (!l1 || l1.inliers < strong * 0.6);
  if (!l1 || l1.inliers < 3) return {ok:false, windows:count, inliers:l1?.inliers || 0, nonlinear, strong};
  const p2 = pass(l1.lag, l1.ratio, 256, 48), l2 = bestLine(p2, RULES.verifyTol, RULES.verifyZ);
  const inliers = l2?.inliers || 0;
  const ok = !!l2 && inliers >= Math.max(RULES.verifyMinInliers, Math.ceil(RULES.verifyFraction * count)) &&
    l2.span >= RULES.verifySpan * (to - from) && Math.abs(l2.ratio - 1) <= RULES.ratioSpan + 0.002;
  return {ok, windows:count, inliers, nonlinear, strong, ...(l2 ? {lag:l2.lag, ratio:l2.ratio, meanZ:l2.meanZ, phasePeak:l2.phasePeak, errorSamples:l2.errorSamples} : {})};
}
/** How much of the take one fixed response per frequency (speaker and room) can explain from the MR on this line (moved
 * by shift samples): the share of the take's energy a whole-take least-squares fit removes. The same a few hundred ms
 * off the line (not on a beat) is what chance and sustained notes explain; the difference is the MR's share. */
function explainedAt(rec, mr, lag, ratio, shift = 0) {
  // Frames side by side (no overlap): independent, and half the work.
  const N = RULES.featWin, hop = N, half = N / 2 + 1, w = hann(N), [from, end] = overlapOf(rec.length, mr, lag, ratio);
  const xr = new Float64Array(N), xi = new Float64Array(N), yr = new Float64Array(N), yi = new Float64Array(N);
  {
    const a = new Float64Array(half), c = new Float64Array(half), d = new Float64Array(half); let total = 0;
    for (let s = from; s + N <= end; s += hop) {
      for (let i = 0; i < N; i++) { const n = s + i, q = lag + shift + n * ratio, k = Math.floor(q), f = q - k; xr[i] = rec[n] * w[i]; xi[i] = 0; yr[i] = (k >= 0 && k + 1 < mr.length ? mr[k] * (1 - f) + mr[k + 1] * f : 0) * w[i]; yi[i] = 0; }
      fft(xr, xi); fft(yr, yi);
      for (let k = 1; k < half - 1; k++) { a[k] += xr[k] * yr[k] + xi[k] * yi[k]; c[k] += xi[k] * yr[k] - xr[k] * yi[k]; d[k] += yr[k] * yr[k] + yi[k] * yi[k]; total += xr[k] * xr[k] + xi[k] * xi[k]; }
    }
    let e = 0; for (let k = 1; k < half - 1; k++) if (d[k] > 1e-12) e += (a[k] * a[k] + c[k] * c[k]) / d[k];
    return {e, total};
  }
}
/** Why a take could not be placed, in one word the screens turn into a sentence. */
function whyFailed(rec, h, stats) {
  if (rec.length < RULES.shortSeconds * SR) return 'too-short';
  // Some waveform agreement on a line, too little to trust: the MR is there but faint.
  if (stats.bestInliers >= 3) return 'mr-too-quiet';
  // The beat and the harmony line up as closely as the MR itself would: the MR is very likely there, only not placed.
  if (h.score >= RULES.sameSongScore) return 'not-found';
  // The beat and the harmony line up, more loosely, without any waveform agreement: another recording or key of the song.
  if (h.beat >= RULES.otherBeat || (h.beat >= RULES.otherBeat * .6 && h.harmony >= RULES.otherHarmony * .7) || h.harmony >= RULES.otherHarmony) return 'other-version';
  return 'not-found';
}

/** Whole pipeline. rec and mr are 8 kHz mono Float32Arrays. {ok:false, reason, why} when the MR is not removed.
 * hint {offsetSeconds}: where the person says the MR starts in the take (MR 시작 위치 직접 맞추기); searched ±0.5 s
 * and used even if the waveform evidence is thin (the person asked for it). Nothing is kept between calls. */
function cancel(rec, mr, {onProgress = () => {}, hint = null} = {}) {
  onProgress(0);
  if (rec.length < SR * 3 || mr.length < SR * 3) return {ok:false, reason:'short', why:'too-short'};
  const reader = phatReader();
  if (hint && Number.isFinite(hint.offsetSeconds)) return manual(rec, mr, hint.offsetSeconds, reader, onProgress);
  if (Math.min(rec.length, mr.length) < RULES.harmonicMinOverlap * SR) return {ok:false, reason:'short', why:'too-short'};
  const h = harmonicSearch(rec, mr, p => onProgress(.15 * p));
  const verified = [], stats = {candidates:0, nonlinear:0, bestInliers:0, windows:0}, cands = [];
  const check = (list, begin, finish) => {
    for (const [i, q] of list.entries()) {
      if (cands.some(p => Math.abs(p.lag - q.lag) <= .3 * SR)) continue;
      cands.push(q);
      const v = verifyCandidate(rec, mr, q, reader);
      stats.windows = Math.max(stats.windows, v.windows); stats.bestInliers = Math.max(stats.bestInliers, v.inliers);
      if (v.nonlinear) { stats.nonlinear++; stats.nonlinearStrong = Math.max(stats.nonlinearStrong || 0, v.strong); }
      if (v.ok && verified.every(p => Math.abs(p.lag - v.lag) > 8)) verified.push({...v, score:q.score, search:q.search});
      onProgress(begin + (finish - begin) * (i + 1) / list.length);
    }
  };
  check(h.candidates, .15, .55);
  // The earlier onset search is cheap and sometimes places a take the harmonic one ranks lower.
  if (!verified.length) check(coarse(rec, mr).candidates.map(x => ({...x, ratio:1, search:'onset'})), .55, .65);
  stats.candidates = cands.length;
  if (verified.length) {
    // Repeated passages (a chorus, a loop, the same drum bar) verify at several places: the one that explains the
    // most of the take wins.
    // Compared as energy of the take, not as a share of each one's overlap (a short overlap at the MR's quiet intro must
    // not beat the whole take), and net of what the same MR explains a little off the line (sustained chords, chance).
    for (const v of verified) {
      const at = explainedAt(rec, mr, v.lag, v.ratio, 0), off = (explainedAt(rec, mr, v.lag, v.ratio, 1777).e + explainedAt(rec, mr, v.lag, v.ratio, -2903).e) / 2;
      Object.assign(v, {net:at.e - off, share:at.total > 0 ? Math.max(0, at.e - off) / at.total : 0});
    }
    verified.sort((a, b) => b.net - a.net || b.inliers - a.inliers);
    const best = verified[0];
    onProgress(.7);
    // Elsewhere the waveform matched more strongly but its delay wandered (a copy whose clock drifts): follow that one
    // locally first; a straight line through a few windows must not win over it.
    let begin = .7;
    if (stats.nonlinearStrong > best.inliers) {
      const old = legacyCancel(rec, mr, {onProgress:p => onProgress(.7 + .15 * p)});
      if (old.ok) { onProgress(1); return old; }
      begin = .85;
    }
    if (best.share < RULES.quietShare) {
      onProgress(1);
      return {ok:false, reason:'no-match', why:'mr-too-quiet', score:round(h.score, 3), removedDb:null,
        alignment:{stage:'quiet', score:round(h.score, 3), offsetSeconds:round(best.lag / SR, 3), speed:round(best.ratio, 5), windows:best.inliers, phasePeak:round(best.phasePeak, 3), errorSamples:round(best.errorSamples, 3)}};
    }
    return subtractLine(rec, mr, best, {tried:cands.length, onProgress:p => onProgress(begin + (1 - begin) * p)});
  }
  // Nothing verified on one line. The earlier search (waveform anchors over the whole MR, local tracking of a delay
  // that wanders) gets its turn when strong matches wandered off the line, or when the beat and harmony gave the
  // search above little to go on (an MR without clear beats or chords); its own rules decide.
  const diag = {z:round(h.z, 1), beat:round(h.beat, 3), harmony:round(h.harmony, 3), candidates:cands.length, bestInliers:stats.bestInliers, windows:stats.windows};
  let old = null;
  if (stats.nonlinear || h.score < RULES.legacyBelow) {
    old = legacyCancel(rec, mr, {onProgress:p => onProgress(.65 + .35 * p)});
    if (old.ok) { onProgress(1); return old; }
  }
  onProgress(1);
  const top = h.candidates[0];
  return {ok:false, reason:old?.reason === 'short' ? 'short' : 'no-match', why:whyFailed(rec, h, stats), score:round(h.score, 3), removedDb:old?.removedDb ?? null,
    alignment:old?.alignment || {stage:'harmonic', score:round(h.score, 3), offsetSeconds:top ? round(top.lag / SR, 3) : null, speed:top ? round(top.ratio, 5) : null,
      windows:stats.bestInliers, phasePeak:null, errorSamples:null}, ...(old?.search ? {search:old.search} : {}), harmonic:diag};
}
/** Subtract the MR on a verified line (one shared response when the MR is quiet, as before). */
function subtractLine(rec, mr, line, {tried = 0, onProgress = () => {}, manual = false} = {}) {
  const [from, to] = overlapOf(rec.length, mr, line.lag, line.ratio), len = Math.min(to - from, RULES.trySeconds * SR);
  const start = from + Math.max(0, Math.floor((to - from - len) / 2));
  const removedTry = len >= SR * 2 ? subtract(rec.subarray(start, start + len), alignedMr(mr, len, line.lag + start * line.ratio, line.ratio)).removedDb || 0 : 0;
  onProgress(.1);
  const s = subtract(rec, alignedMr(mr, rec.length, line.lag, line.ratio), p => onProgress(.1 + .9 * p), {sharedTransfer:removedTry < RULES.minRemoved});
  onProgress(1);
  return {ok:true, voice:s.voice, report:{offsetSeconds:round(line.lag / SR, 3), speed:round(line.ratio, 5), score:round(line.score, 3), windows:line.inliers || 0,
    tried, removedDb:s.removedDb, alignmentVerified:!manual, search:manual ? 'manual' : line.search || 'harmonic', ...(Number.isFinite(line.share) ? {mrShare:round(line.share, 4)} : {})}};
}
/** MR 시작 위치 직접 맞추기: the person's start position, refined within ±0.5 s by the same window matches. */
function manual(rec, mr, offsetSeconds, reader, onProgress) {
  const guess = {lag:Math.round(offsetSeconds * SR), ratio:1};
  const [from, to] = overlapOf(rec.length, mr, guess.lag, 1);
  if (to - from < SR * 3) return {ok:false, reason:'short', why:'too-short'};
  const v = verifyCandidate(rec, mr, guess, reader, {wide:Math.round(0.5 * SR)});
  onProgress(.4);
  // The person's position is the evidence here: two windows agreeing near it are enough to refine it; with less, it is
  // used as given.
  const line = v.ok || (v.inliers >= 2 && Number.isFinite(v.lag)) ? v : {...guess, inliers:v.inliers};
  const out = subtractLine(rec, mr, {...line, score:null}, {onProgress:p => onProgress(.4 + .6 * p), manual:true});
  out.report.alignmentVerified = !!v.ok;
  return out;
}

const api = {SR, RULES, cancel, legacyCancel, coarse, fine, subtract, alignedMr, envelope, fft, localTrack, waveformCandidates, harmonicSearch, verifyCandidate, phatReader, explainedAt};
if (typeof module === 'object' && module.exports) module.exports = api;
else root.VzipMrCancel = api;
})(typeof self !== 'undefined' ? self : globalThis);
