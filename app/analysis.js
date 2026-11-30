/* VOCAL.zip 보컬 분석 (시험판): one recording → pitch curve over time + measurements.
 * Decoding happens here (the browser's audio decoder); the analysis runs in a Web Worker
 * (app/vocal-analysis.js) so the screen stays responsive. Nothing leaves the device.
 * The summary (no curve) is saved on the recording as `analysis` (changed field only). */
(() => {
'use strict';
const VZ = window.VZ, M = VZ.media, esc = VZ.esc, L = window.VzipAudioFile;
const WORKER = 'app/vocal-analysis.js?v=14', MAX_BYTES = 250 * 1024 * 1024, MAX_SECONDS = 15 * 60;
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = c => { const m = Math.round(c / 100); return NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1); };

/** Mono samples of a recording, decoded by the browser. */
async function decode(item, onStage, signal) {
  onStage('파일 불러오는 중…');
  const bytes = await L.read({source:L.recordingSource(M,item),signal,maxBytes:MAX_BYTES,
    onRetry:() => onStage('파일 연결을 다시 시도하는 중…')});
  onStage('소리 꺼내는 중…');
  return L.task(() => decodeBytes(bytes),{signal,stage:'decode'});
}
async function decodeBytes(bytes) {
  if (bytes.byteLength > MAX_BYTES) throw Error('파일이 너무 커요. 250MB 이하 녹음만 분석할 수 있어요.');
  const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!Ctx) throw Error('이 브라우저는 오디오 분석을 지원하지 않아요.');
  // Decode straight to 8 kHz (the analyzer's rate): less memory on the phone. Older engines refuse low rates.
  let ctx = null; for (const rate of [8000, 16000, 44100]) { try { ctx = new Ctx(1, rate, rate); break; } catch {} }
  if (!ctx) throw Error('이 브라우저는 오디오 분석을 지원하지 않아요.');
  const buf = await new Promise((resolve, reject) => { const p = ctx.decodeAudioData(bytes, resolve, reject); if (p?.then) p.then(resolve, reject); });
  const n = Math.min(buf.length, Math.floor(MAX_SECONDS * buf.sampleRate)), mono = new Float32Array(n);
  for (let ch = 0; ch < buf.numberOfChannels; ch++) { const d = buf.getChannelData(ch); for (let i = 0; i < n; i++) mono[i] += d[i] / buf.numberOfChannels; }
  return {samples:mono, sampleRate:buf.sampleRate, cut:buf.length > n};
}
function runWorker(samples, sampleRate, onProgress, {voiceOnly = false, signal} = {}) {
  return post({samples, sampleRate, voiceOnly}, [samples.buffer], onProgress, signal).then(d => d.result);
}
function post(message, transfer, onProgress, signal) {
  return new Promise((resolve, reject) => {
    if(signal?.aborted){reject(new DOMException('분석 중단','AbortError'));return;}
    let w;
    try { w = new Worker(WORKER); } catch (e) { reject(e); return; }
    const cleanup=()=>{signal?.removeEventListener('abort',abort);w.terminate()};
    const abort=()=>{cleanup();reject(new DOMException('분석 중단','AbortError'))};
    signal?.addEventListener('abort',abort,{once:true});
    w.onmessage = e => { const d = e.data; if (d.progress != null) onProgress(d.progress); else { cleanup(); d.error ? reject(Error(d.error)) : resolve(d); } };
    w.onerror = e => { cleanup(); reject(Error(e.message || '분석 중 오류가 났어요.')); };
    w.postMessage(message, transfer);
  });
}

/** Analyze raw mono samples in the worker (used by the song finder to locate the singing). The array is transferred. */
VZ.analyzeSamples = (samples, sampleRate, onProgress = () => {}, options = {}) => runWorker(samples, sampleRate, onProgress, options);
/** The summary kept with a recording (no curve: it would make every library row heavy). */
const HISTORY_KEEP = 5; // earlier summaries kept on the recording when it is analysed again (newest last)
const summaryOf = (result, previous) => {
  const history = Array.isArray(previous?.history) ? previous.history.slice() : [];
  if(previous?.v){const {history:ignored,...saved}=previous;history.push(saved);}
  return {v:result.version,at:Date.now(),seconds:result.seconds,metrics:result.metrics,confidence:result.confidence,
    ...(history.length?{history:history.slice(-HISTORY_KEEP)}:{}),scope:{kind:'whole-recording',cut:!!result.cut}};
};
VZ.analysisSummary = summaryOf;
/** A saved result that is not analysed over: the current analyzer version with the detail rows. The same rule as
 * the server worker (worker/analysis-worker.mjs isCurrentAnalysis). */
VZ.analysisCurrent = (a, version = 2) => !!a && Number(a.v) >= version && !!a.metrics && Object.prototype.hasOwnProperty.call(a.metrics, 'phrases');
/* ---------- 알고 있는 MR 빼기 ----------
 * A take the analysis cannot trust (the MR drowned the voice) is analysed again with the song's own MR files
 * subtracted (app/mr-cancel.js in the worker). Only uploaded MR files can be used (a YouTube MR has no file). The MR
 * and the recording stay as they are; the cleaned voice is kept only for listening on this screen. */
const reliableResult = r => !!VZ.analysisReliable?.({v:r.version, metrics:r.metrics, confidence:r.confidence});
const mrFilesOf = item => window.VzipR2?.enabled?.() ? (VZ.song(item?.songId)?.mrTracks || []).filter(t => t && !t.deleted && t.kind === 'file' && t.r2Key).slice(0, 3) : [];
const MR_CACHE_BYTES = 24 * 1024 * 1024; // optional batch-local decoded PCM; never persisted or shared across runs
const checkAbort = signal => { if (signal?.aborted) throw new DOMException('분석 중단','AbortError'); };
/* Why the MR could not be taken out (mr-cancel's why), as one plain line. Shown right after a run, never stored. */
const MR_WHY = {'not-found':'MR 위치를 못 찾았어요', 'other-version':'이 MR과 다른 버전 같아요', 'too-short':'녹음이 너무 짧아 맞추지 못했어요', 'mr-too-quiet':'반주가 너무 작게 들어가 빼지 않아도 돼요'};
VZ.mrWhyText = why => MR_WHY[why] || '';
/** {result, why}: result is the analysis with the MR removed, or null with why (when the MR files were read). */
async function withoutMr(samples, sampleRate, tracks, onStage, onProgress, signal, mrCache, hint = null) {
  onStage('곡 MR 불러오는 중… (반주를 빼고 다시 분석)');
  const mrs = [];
  for (const t of tracks) {
    try {
      checkAbort(signal);
      const key = JSON.stringify([t.id,t.r2Key,t.size,t.created,t.updated,t.updatedAt,t.etag]);
      let d = mrCache?.get(key);
      if (!d) {
        const bytes = await L.read({source:async ({signal,attempt}) => ({url:await window.VzipR2.url(t.r2Key,{signal,refresh:attempt>1})}),signal,maxBytes:MAX_BYTES,
          onRetry:() => onStage('MR 연결을 다시 시도하는 중…')});
        d = await L.task(() => decodeBytes(bytes),{signal,stage:'decode'});
        checkAbort(signal);
        if (mrCache && d.samples.byteLength <= MR_CACHE_BYTES) {
          let bytes = [...mrCache.values()].reduce((n,v) => n + v.samples.byteLength, 0);
          for (const [old, v] of mrCache) { if (bytes + d.samples.byteLength <= MR_CACHE_BYTES) break; bytes -= v.samples.byteLength; mrCache.delete(old); }
          mrCache.set(key, d);
        }
      }
      // The worker owns its transferred buffers. Never detach the PCM reused by the next recording.
      mrs.push({id:t.id, samples:mrCache?.has(key) ? d.samples.slice() : d.samples, sampleRate:d.sampleRate});
    } catch (e) { checkAbort(signal); if (e?.name === 'AbortError') throw e; }
  }
  if (!mrs.length) return {result:null, why:null};
  onStage('반주(MR) 빼는 중…');
  const d = await post({samples, sampleRate, mrs, ...(hint ? {hint} : {})}, [samples.buffer, ...mrs.map(m => m.samples.buffer)], onProgress, signal);
  return {result:d.result || null, why:d.result ? null : d.why || 'not-found'};
}
VZ.analysisWithoutMrAvailable = item => mrFilesOf(item).length > 0;
/** Decode + analyze one recording and keep the summary on it (only the `analysis` field changes).
 * Used by the analysis screen and the song page's "analyze all". Returns the full result (with curve).
 * signal (AbortSignal) stops the download and the worker; nothing is saved then. */
/* alsoMr (성장's 이 녹음도 MR 빼고 재기): a take trusted as recorded is also measured with the MR removed; a trusted result
 * of that is attached as result.mrAlt. The result itself stays the one as recorded. */
/* mrWhy (mralign1): when the song's MR files were read but none could be lined up with the take, result.mrWhy says why
 * (VZ.mrWhyText turns it into the line shown). In memory only: the saved summary never carries it.
 * mrHint {offsetSeconds} (MR 시작 위치 직접 맞추기): the person's own MR start for this one run; the MR is taken out at
 * that position (refined ±0.5 s) and the result is used as it is. result.mrManual marks it; never saved by itself. */
VZ.analyzeRecording = async (item, {onStage = () => {}, onProgress = () => {}, save = true, signal, mrCache, alsoMr = false, mrHint = null} = {}) => {
  const {samples, sampleRate, cut} = await decode(item, onStage, signal), tracks = mrFilesOf(item), keep = tracks.length ? samples.slice() : null;
  onStage('목소리 찾는 중… (반주와 구분)');
  let result = await runWorker(samples, sampleRate, onProgress, {signal});
  const tryMr = hint => withoutMr(keep, sampleRate, tracks, onStage, onProgress, signal, mrCache, hint).catch(e => { if (e?.name === 'AbortError') throw e; return {result:null, why:null}; });
  if (keep && mrHint) {
    const got = await tryMr(mrHint);
    if (got.result) { result = got.result; result.mrManual = true; } else if (got.why) result.mrWhy = got.why;
  } else if (keep && !reliableResult(result)) {
    // Kept only when it is trustworthy, or at least clearly better read than the take as recorded.
    const {result:cleaned, why} = await tryMr(null);
    if (cleaned && (reliableResult(cleaned) || (cleaned.confidence?.pitchConfidence || 0) > (result.confidence?.pitchConfidence || 0) + 0.1)) result = cleaned;
    else if (why) result.mrWhy = why;
  } else if (keep && alsoMr) {
    const {result:cleaned, why} = await tryMr(null);
    if (cleaned?.confidence?.mrRemoved && reliableResult(cleaned)) result.mrAlt = cleaned;
    else if (why) result.mrWhy = why;
  }
  result.cut = cut; result.summary = summaryOf(result, item.analysis);
  if (save) { await M.update(item, {analysis:result.summary}, {quiet:true}); window.dispatchEvent(new CustomEvent('vzip:analysis-saved', {detail:{id:item.id, analysis:result.summary}})); }
  return result;
};
/** Whether a saved summary is trustworthy enough to chart (enough singing, voice not drowned by the MR). */
VZ.analysisReliable = a => !!a?.metrics?.voicedSeconds && a.metrics.voicedSeconds >= 10 && (a.confidence?.voiceOverMrDb == null || a.confidence.voiceOverMrDb >= 3) && (a.v < 2 || Number(a.confidence?.pitchConfidence) >= .8);
VZ.analysisComparable = (a,b) => !!a && !!b && a.v === b.v && VZ.analysisReliable(a) && VZ.analysisReliable(b);

/* ---------- drawing ---------- */
const PX_PER_S = 36, H = 200, PAD = 30;
/* Purple only (ovw1): the note marks of the chart, the strip and the legend share these shades. */
const OVW_COLORS = {ok:'#7A32F5', warn:'#B892FF', bad:'#98A2B3', curve:'#D3C1F6'};
const PO = () => window.VzipPitchOverview;
function rangeOf(pts) {
  if (PO()) return PO().range(pts);
  let min = Infinity, max = -Infinity; for (const v of pts) if (v != null) { if (v < min) min = v; if (v > max) max = v; }
  return min === Infinity ? null : {lo:Math.floor((min - 150) / 100) * 100, hi:Math.ceil((max + 150) / 100) * 100};
}
const noteClass = dev => PO() ? PO().noteClass(dev) : Math.abs(dev) <= 20 ? 'ok' : Math.abs(dev) <= 35 ? 'warn' : 'bad';
/* 전체 보기 (ovw1): the whole recording in one strip above the scrolling chart, which shows ~10 s at a time.
 * A slider: the box marks what the chart shows; tap/drag/arrows move the chart there. Drawn once to a canvas. */
function overview(r) {
  const P = PO(); if (!P) return '';
  const secs = r.curve.length / r.fps, sung = P.segments(r.curve, r.fps).length;
  return '<div class="ana-ovw" data-ovw><div class="ana-ovw-strip" data-ovw-strip role="slider" tabindex="0" aria-label="전체 녹음에서 볼 곳" aria-valuemin="0" aria-valuemax="' + Math.round(secs) + '" aria-valuenow="0" aria-valuetext="' + P.valueText(0, secs) + '">' +
    '<canvas data-ovw-canvas aria-hidden="true"></canvas><span class="ana-ovw-win" data-ovw-win aria-hidden="true"></span><span class="ana-ovw-head" data-ovw-head aria-hidden="true" hidden></span></div>' +
    '<p class="small muted ana-ovw-line" data-ovw-line>전체 ' + P.total(secs) + ' · 노래한 곳 ' + sung + '곳 · 밀어서 자세히</p></div>';
}
/** Draws the strip for its current size (CSS pixels × devicePixelRatio). */
function drawOverview(canvas, r) {
  const P = PO(), box = canvas.parentElement, w = box.clientWidth, h = box.clientHeight;
  if (!P || !w || !h) return false;
  const dpr = Math.min(3, window.devicePixelRatio || 1), ctx = canvas.getContext('2d'); if (!ctx) return false;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
  const g = rangeOf(r.curve); if (!g) return false;
  const pad = 6, secs = r.curve.length / r.fps, y = c => pad + (g.hi - c) / (g.hi - g.lo) * (h - pad * 2);
  ctx.fillStyle = OVW_COLORS.curve;
  P.columns(r.curve, w).forEach((c, x) => { if (!c) return; const top = y(c.max), bottom = y(c.min); ctx.fillRect(x, top - .75, 1, Math.max(1.5, bottom - top + 1.5)); });
  ctx.lineCap = 'round'; ctx.lineWidth = 3;
  for (const cls of ['bad', 'warn', 'ok']) {   // closest last, so it stays on top
    ctx.strokeStyle = OVW_COLORS[cls]; ctx.beginPath();
    for (const n of r.notes) if (P.noteClass(n.dev) === cls) { const x0 = n.t / secs * w, x1 = Math.max(x0 + .5, (n.t + n.dur) / secs * w); ctx.moveTo(x0, y(n.cents)); ctx.lineTo(x1, y(n.cents)); }
    ctx.stroke();
  }
  canvas.dataset.drawnWidth = String(w);
  return true;
}
function chart(r) {
  const pts = r.curve, secs = pts.length / r.fps, w = Math.max(320, Math.round(secs * PX_PER_S));
  const g = rangeOf(pts);
  if (!g) return '';
  const {lo, hi} = g;
  const y = c => PAD / 2 + (hi - c) / (hi - lo) * (H - PAD), x = t => t / secs * w;
  let grid = '';
  for (let c = lo; c <= hi; c += 100) {
    const isC = ((Math.round(c / 100) % 12) + 12) % 12 === 0;
    grid += '<line x1="0" x2="' + w + '" y1="' + y(c).toFixed(1) + '" y2="' + y(c).toFixed(1) + '" class="' + (isC ? 'g-c' : 'g') + '"/>';
  }
  let d = '', open = false;
  pts.forEach((v, i) => { if (v == null) { open = false; return; } d += (open ? 'L' : 'M') + x(i / r.fps).toFixed(1) + ' ' + y(v).toFixed(1); open = true; });
  const dots = r.notes.map(n => { const cls = noteClass(n.dev); return '<line x1="' + x(n.t).toFixed(1) + '" x2="' + x(n.t + n.dur).toFixed(1) + '" y1="' + y(n.cents).toFixed(1) + '" y2="' + y(n.cents).toFixed(1) + '" class="n ' + cls + '"><title>' + noteName(n.cents) + ' ' + (n.dev > 0 ? '+' : '') + n.dev + ' cent</title></line>'; }).join('');
  // Note names stay put on the left while the curve scrolls.
  let labels = '';
  for (let c = lo; c <= hi; c += 100) if (((Math.round(c / 100) % 12) + 12) % 12 === 0 || c === lo + 100 || c === hi - 100) labels += '<span style="top:' + (y(c) - 7).toFixed(0) + 'px">' + noteName(c) + '</span>';
  return overview(r) + '<div class="ana-chart"><div class="ana-labels">' + labels + '</div><div class="ana-scroll" data-scroll><svg width="' + w + '" height="' + H + '" viewBox="0 0 ' + w + ' ' + H + '" role="img" aria-label="시간에 따른 음높이 곡선">' + grid + '<path d="' + d + '" class="curve"/>' + dots + '<line class="head" data-head x1="0" x2="0" y1="0" y2="' + H + '"/></svg></div></div>' +
    '<p class="small muted ana-legend"><span><span class="k ok"></span>±20</span><span><span class="k warn"></span>±35</span><span><span class="k bad"></span>그 밖 (cent)</span><span>· 곡선을 누르면 그 위치부터 재생</span></p>';
}
const HELP_KEY = {'음정 정확도':'into', '지속음 흔들림':'wob', '비브라토':'vib', '음역':'range', '프레이즈 길이':'phr'};
const card = (icon, title, value, sub, help, extra = '') => '<div class="card ana-card"><div class="ana-k"><i class="ph ph-' + icon + '"></i>' + title + (HELP_KEY[title] && VZ.metricInfo ? VZ.metricInfo(HELP_KEY[title], title) : '') + '</div><div class="ana-v">' + value + '</div>' + (sub ? '<div class="small">' + sub + '</div>' : '') + (help ? '<div class="small muted">' + help + '</div>' : '') + extra + '</div>';
/** "Listen" buttons for where a highest note happened (seconds from the start of the recording).
 * Without a player (the sheet) the positions are still shown as text. */
const clock = t => VZ.clock ? VZ.clock(t) : Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
VZ.analysisMoments = (point, label, playable) => {
  const times = (point?.times?.length ? point.times : point && Number.isFinite(point.t) ? [{t:point.t}] : []).filter(x => Number.isFinite(x?.t));
  if (!times.length) return '';
  return '<div class="ana-evidence">' + times.map(x => playable
    ? '<button type="button" class="chip ana-play-at" data-seek-at="' + x.t + '" aria-label="' + esc(label + ' ' + clock(x.t) + ' 부분 듣기') + '"><i class="ph-fill ph-play"></i> ' + clock(x.t) + '</button>'
    : '<span class="small muted">' + clock(x.t) + '</span>').join('') + '</div>';
};
/** Play a recording from a little before a moment, so the note is heard in context. play() stays inside
 * the tap (iPhone Safari); when the file is not loaded yet the seek waits for its metadata. */
VZ.analysisPrerollSeconds = 1;
VZ.analysisPlayAt = (player, t) => {
  const el = player?.el; if (!el || !Number.isFinite(Number(t))) return;
  const at = Math.max(0, Number(t) - VZ.analysisPrerollSeconds), go = () => { try { el.currentTime = at; } catch {} };
  if (el.readyState >= 1) go(); else el.addEventListener('loadedmetadata', go, {once:true});
  if (el.paused) player.play();
};
function cards(r, playable = false) {
  const m = r.metrics, out = [];
  const i = m.intonation;
  if (i) out.push(card('target', '음정 정확도', '평균 ±' + i.meanAbsCents + ' cent', '±20 cent 안 ' + i.within20 + '% · 지속음 ' + i.notes + '개', '반음 = 100 cent · 기준 ' + (r.confidence.tuningFrom === 'mr' ? 'MR 튜닝(' + (i.tuningCents > 0 ? '+' : '') + i.tuningCents + ')' : 'A4 440Hz')));
  const s = m.stability;
  if (s) out.push(card('wave-sine', '지속음 흔들림', '±' + s.wobbleCents + ' cent', '0.5초 넘는 음 ' + s.notes + '개', '비브라토를 뺀 흔들림 · 작을수록 안정'));
  const v = m.vibrato;
  if (v) out.push(card('waveform', '비브라토', v.rateHz ? '초당 ' + v.rateHz + '회' : '거의 없음', (v.rateHz ? '폭 ±' + v.extentCents + ' cent · ' : '') + '긴 음 ' + v.notes + '개 중 ' + v.share + '%' + (v.regularity != null ? ' · 규칙성 ' + Math.round(v.regularity * 100) + '%' : ''), '흔히 초당 5~7회 · 폭 ±20~60'));
  const g = m.range;
  if (g) {
    out.push(card('arrows-vertical','음역',g.validHigh ? '유효 최고 '+esc(g.validHigh.note) : '유효 최고 판정 보류',
      '안정 최고 '+esc(g.stableHigh?.note||'판정 보류')+' · 주 가창 '+esc(g.main?.low||'—')+' ~ '+esc(g.main?.high||'—'),
      '유효 0.2초 이상 · 안정 0.5초 이상과 흔들림 조건 · 신뢰도 함께 확인',
      g.validHigh ? '<div class="small" style="margin-top:6px">유효 최고 '+esc(g.validHigh.note)+' 위치 · 눌러서 직접 들어 보세요</div>'+VZ.analysisMoments(g.validHigh,'유효 최고음',playable) : ''));
    out.push(card('waveform','순간 검출 최고',esc(g.instantaneous?.note||'—'),'한 순간(10ms)의 최고값이라 미끄러짐·오검출이 포함될 수 있어요.','실력 평가와 성장 비교에는 사용하지 않아요.',
      VZ.analysisMoments(g.instantaneous,'순간 최고음',playable)));
  }
  const b = m.breath;
  if (b) out.push(card('wind', '프레이즈 길이', '평균 ' + b.medianPhrase + '초', '최장 ' + b.longestPhrase + '초 · ' + b.phrases + '개' + (b.medianGap != null ? ' · 숨 ' + b.medianGap + '초' : ''), '쉬지 않고 이어 부른 길이'));
  return out.join('');
}
/** 16-bit WAV of the cleaned voice, for the 목소리만 듣기 player (never saved). */
function wavUrl(samples, rate) {
  const n = samples.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf), w = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  let peak = 0; for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(samples[i]));
  const g = peak > 0 ? 0.9 / peak : 1;
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i] * g)) * 32767, true);
  return URL.createObjectURL(new Blob([buf], {type:'audio/wav'}));
}
function mrNote(r) {
  const m = r.confidence?.mrRemoved;
  if (!m) return '';
  const track = (VZ.db.songs.flatMap(s => s.mrTracks || []).find(t => String(t.id) === m.trackId)?.title) || '곡 MR';
  const at = Number.isFinite(m.offsetSeconds) ? (m.offsetSeconds >= 0 ? 'MR ' + clock(m.offsetSeconds) + '부터' : 'MR보다 ' + clock(-m.offsetSeconds) + ' 먼저 시작') : '';
  const listen = r.voice ? '<audio class="ana-voice" controls preload="none" data-voice-only aria-label="반주를 뺀 목소리 듣기" src="' + wavUrl(r.voice, r.voiceRate || 8000) + '"></audio>' : '';
  return '<div class="ana-note ok" data-mr-removed><i class="ph ph-music-notes-minus"></i><span><b>' + (r.mrManual ? '직접 맞춘 MR 시작 위치로 반주를 줄인 소리로 측정했어요.' : '곡 MR에 맞춰 반주를 줄인 소리로 측정했어요.') + '</b> ' + esc(track) + (at ? ' · ' + esc(at) : '') +
    '<br><small>반주가 남거나 분리 흔적이 섞일 수 있어요. 지속음 흔들림·비브라토는 참고로만 봐 주세요. 원본 녹음과 MR 파일은 그대로예요.</small>' + (listen ? '<br><small>반주를 줄인 소리 들어 보기</small>' + listen : '') + '</span></div>';
}
/** The one line saying why the MR was not taken out (right after a run only). */
const mrWhyNote = r => r.mrWhy && MR_WHY[r.mrWhy] ? '<div class="ana-note warn" data-mr-why="' + esc(r.mrWhy) + '"><i class="ph ph-music-notes-simple" aria-hidden="true"></i><span>' + esc(MR_WHY[r.mrWhy]) + '</span></div>' : '';
function confidence(r) {
  return mrWhyNote(r) + confidenceNote(r);
}
function confidenceNote(r) {
  const c = r.confidence;
  if (c.aiSeparated) return '<div class="ana-note ok" data-ai-separated><i class="ph ph-sparkle"></i><span><b>AI 분리 후 측정(참고)</b> · 곡 MR 파일이 없어 서버에서 AI로 반주와 목소리를 나눈 뒤 목소리만 측정했어요. 분리 흔적이 섞일 수 있어요. 원본 녹음은 그대로예요.</span></div>';
  if (c.mrRemoved) return mrNote(r) + (c.pitchConfidence < .8 ? '<div class="ana-note warn"><span>반주를 빼고도 피치 신뢰도가 낮아 성장 판정을 보류해요.</span></div>' : '');
  if (c.pitchConfidence < .8) return '<div class="ana-note warn"><span>피치 신뢰도가 낮아 성장 판정을 보류해요. 원본을 들으며 확인해 주세요.</span></div>';
  if (c.voiceOverMrDb == null) return '<p class="small muted">반주만 따로 들리는 구간이 없어서 목소리와 반주의 크기 차이는 재지 못했어요.</p>';
  if (c.voiceOverMrDb < 3) return '<div class="ana-note warn"><i class="ph ph-warning"></i><span>목소리가 반주보다 크게 녹음되지 않았어요. 반주를 목소리로 잘못 읽었을 수 있으니 곡선이 노래와 맞는지 들으며 확인해 주세요.</span></div>';
  const ok = c.voiceOverMrDb >= 10;
  return '<div class="ana-note ' + (ok ? 'ok' : 'warn') + '"><i class="ph ph-' + (ok ? 'check-circle' : 'warning') + '"></i><span>목소리가 반주보다 약 ' + Math.round(c.voiceOverMrDb) + 'dB 커요. ' + (ok ? '크기 차이만으로 보컬 분리가 확인되지는 않아요.' : '반주가 커서 일부 구간을 목소리로 잘못 읽었을 수 있어요. 곡선이 노래와 맞는지 들으며 확인해 주세요.') + '</span></div>';
}

/** Reuse the existing whole-recording pitch graph in the vocal-lab point popup.
 * The saved measurement summary has no time-series curve, so regenerate it locally on demand,
 * without overwriting the previous analysis or making a paid STT request. */
VZ.openRecordingAnalysisSheet = item => {
  if(!item)return;
  let alive=true;
  VZ.sheet({
    title:(VZ.dateLabel(M.dateOf(item))||'날짜 없음')+' · 녹음 전체 그래프',
    variant:'page',
    body:'<div class="ana-sheet-detail"><p class="small muted">'+esc(M.label(item))+'</p><p data-ana-sheet-status role="status">전체 녹음의 음높이 곡선을 불러오는 중…</p><div data-ana-sheet-output></div></div>',
    onClose:()=>{alive=false;},
    onMount:async el=>{
      const status=el.querySelector('[data-ana-sheet-status]'),out=el.querySelector('[data-ana-sheet-output]');
      try{
        // Reuse the same renderer that powers the 녹음 화면's 자세히 (#/take/:id) and keep its result scoped to this sheet.
        const result=await VZ.analyzeRecording(item,{save:false,onStage:text=>{if(alive&&el.isConnected)status.textContent=text;}});
        if(!alive||!el.isConnected)return;
        if(!result.metrics?.voicedSeconds){
          status.textContent='이 녹음에서는 분석할 목소리가 충분히 검출되지 않았어요.';
          return;
        }
        status.textContent='녹음 전체 · '+VZ.clock(result.seconds||item.durationSeconds||0);
        out.innerHTML=chart(result)+confidence(result)+(result.cut?'<p class="small muted">앞 15분만 분석했어요.</p>':'')+
          '<div class="ana-grid">'+cards(result)+'</div>'+
          '<p class="small muted">그래프는 녹음 화면의 자세히와 같은 방식으로 이 기기에서 계산했어요. 저장된 녹음이나 측정 결과는 변경하지 않았어요.</p>';
      }catch(error){if(alive&&el.isConnected)status.textContent='전체 그래프를 불러오지 못했어요: '+String(error?.message||error);}
    }
  });
};
/* ---------- view ---------- */
/** 측정 방식별 비교: the result just computed on this device, the saved one (server: MR removed / AI separated) and the
 * one before it (history), side by side, so the change a method made can be checked against the recording itself.
 * Read-only; '' when there is nothing to compare. The AI-separated voice is never stored, so only its numbers show. */
const methodOf = x => x?.confidence?.aiSeparated ? 'AI 분리 후' : x?.confidence?.mrRemoved ? 'MR 빼고' : '녹음 그대로';
const trusted = x => x?.version != null ? reliableResult(x) : !!VZ.analysisReliable?.(x);
VZ.analysisCompare = (result, saved) => {
  const cols = [{label:'지금 이 기기', x:result}];
  if (saved?.v) cols.push({label:'저장된 결과', x:saved});
  const prev = Array.isArray(saved?.history) ? saved.history[saved.history.length - 1] : null;
  if (prev?.metrics) cols.push({label:'그 전 결과', x:prev});
  if (cols.length < 2) return '';
  const num = (v, unit = '') => v == null || !Number.isFinite(Number(v)) ? '—' : esc(String(v)) + unit;
  const rows = [
    ['측정 방식', x => esc(methodOf(x))],
    ['성장 판정', x => trusted(x) ? '판정' : '<span class="ana-cmp-held">보류</span>'],
    ['피치 신뢰도', x => x.confidence?.pitchConfidence == null ? '—' : Math.round(x.confidence.pitchConfidence * 100) + '%'],
    ['노래한 시간', x => num(x.metrics?.voicedSeconds == null ? null : Math.round(x.metrics.voicedSeconds), '초')],
    ['음정 정확도', x => num(x.metrics?.intonation?.meanAbsCents, ' cent')],
    ['지속음 흔들림', x => num(x.metrics?.stability?.wobbleCents, ' cent')],
    ['유효 최고음', x => esc(x.metrics?.range?.validHigh?.note || '—')],
  ];
  return '<details class="card ana-cmp" data-ana-compare><summary><i class="ph ph-columns" aria-hidden="true"></i> 측정 방식별 비교<i class="ph ph-caret-down ana-cmp-caret" aria-hidden="true"></i></summary>' +
    '<div class="ana-cmp-scroll"><table><thead><tr><th scope="col"></th>' + cols.map(c => '<th scope="col">' + c.label + '</th>').join('') + '</tr></thead><tbody>' +
    rows.map(([k, f]) => '<tr><th scope="row">' + k + '</th>' + cols.map(c => '<td>' + f(c.x) + '</td>').join('') + '</tr>').join('') +
    '</tbody></table></div><p class="small muted">음정 정확도·흔들림은 작을수록 정확해요. AI로 나눈 목소리는 저장하지 않아서 숫자만 남아요. 원본 녹음은 위에서 들을 수 있어요.</p></details>';
};
/** Wires the 전체 보기 strip to the scrolling chart (and the player when there is one). Returns
 * {update, head(t, playing), held(), onSeek} or null. A tap seeks only while the recording is already playing. */
function wireOverview(out, r, scroll, w, player, signal) {
  const P = PO(), strip = out.querySelector('[data-ovw-strip]'); if (!P || !strip) return null;
  const canvas = strip.querySelector('[data-ovw-canvas]'), win = strip.querySelector('[data-ovw-win]'), dot = strip.querySelector('[data-ovw-head]');
  const secs = r.curve.length / r.fps;
  let frame = 0, drag = null, heldUntil = 0, drawnW = 0;
  const api = {onSeek:null};
  const draw = () => { const cw = strip.clientWidth; if (cw && cw !== drawnW && drawOverview(canvas, r)) drawnW = cw; };
  api.update = () => {
    frame = 0;
    const v = P.windowOf(scroll.scrollLeft, scroll.clientWidth, w, secs);
    win.style.left = (v.start / secs * 100) + '%'; win.style.width = ((v.end - v.start) / secs * 100) + '%';
    const now = Math.round(v.center); strip.setAttribute('aria-valuenow', String(now)); strip.setAttribute('aria-valuetext', P.valueText(now, secs));
  };
  const later = () => { if (!frame) frame = requestAnimationFrame(api.update); };
  api.head = (t, playing) => { dot.hidden = !(playing || t > 0); dot.style.left = (Math.min(secs, t) / secs * 100) + '%'; };
  api.held = () => Date.now() < heldUntil;
  const go = t => { heldUntil = Date.now() + 4000; scroll.scrollLeft = P.scrollFor(Math.max(0, Math.min(secs, t)), scroll.clientWidth, w, secs); api.update(); };
  const at = (x, box) => Math.max(0, Math.min(1, (x - box.left) / (box.width || 1))) * secs;
  scroll.addEventListener('scroll', later, {passive:true});
  strip.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    drag = {x:e.clientX, box:strip.getBoundingClientRect(), moved:false};
    try { strip.setPointerCapture(e.pointerId); } catch {}
    drag.t = at(e.clientX, drag.box); go(drag.t);
  });
  strip.addEventListener('pointermove', e => {
    if (!drag) return;
    if (Math.abs(e.clientX - drag.x) > 6) drag.moved = true;
    drag.t = at(e.clientX, drag.box); go(drag.t);
  });
  strip.addEventListener('pointerup', () => {
    const d = drag; drag = null; if (!d || d.moved) return;
    const el = player?.el; if (!el || el.paused) return;   // never starts playback by itself
    try { el.currentTime = d.t; } catch {}
    heldUntil = 0; api.onSeek?.();
  });
  strip.addEventListener('pointercancel', () => { drag = null; });
  strip.addEventListener('keydown', e => {
    const now = P.windowOf(scroll.scrollLeft, scroll.clientWidth, w, secs).center;
    const to = {ArrowLeft:now - 5, ArrowDown:now - 5, ArrowRight:now + 5, ArrowUp:now + 5, PageDown:now - 30, PageUp:now + 30, Home:0, End:secs}[e.key];
    if (to == null) return;
    e.preventDefault(); go(to);
  });
  draw();
  if (typeof ResizeObserver === 'function') { const ro = new ResizeObserver(draw); ro.observe(strip); signal?.addEventListener?.('abort', () => ro.disconnect(), {once:true}); }
  api.update();
  return api;
}
/* ---------- 녹음 화면의 자세히 (merge 6, 2026-11-29) ----------
 * What the 녹음 분석 screen (#/analysis/<id>) did now lives in the 녹음 화면 (#/take/<id>, app/recording-detail.js) under
 * its 자세히 fold: the same on-device analysis of the whole recording (curve, notes, measurement cards, 측정 방식별 비교),
 * the same saving rule and 다시 분석해서 저장. host gets the old [data-out] block; player is the 녹음 화면's M.player.
 * opts.signal stops the download and the worker (leaving the screen). Nothing here changes how a result is computed or
 * stored. Returns the result (or null). */
/* MR 시작 위치 직접 맞추기 (mralign1): when the MR could not be lined up (not when it was only too quiet), the person
 * plays the take and taps where the MR starts; the analysis runs again with that start (refined ±0.5 s) for this view
 * only — nothing is saved and the position is not kept. */
const mrFixHtml = () => '<div class="ana-mrfix" data-mr-fix><button type="button" class="ana-mrfix-open" data-mr-fix-open aria-expanded="false"><i class="ph ph-crosshair" aria-hidden="true"></i><span>MR 시작 위치 직접 맞추기</span><i class="ph ph-caret-down" aria-hidden="true"></i></button>' +
  '<div class="ana-mrfix-panel" data-mr-fix-panel hidden><p class="small muted">녹음을 들으면서 반주(MR)가 시작되는 순간에 <b>여기서 MR 시작</b>을 눌러 주세요. 녹음하는 중에 MR을 처음부터 틀었을 때 쓸 수 있어요. 이번 분석에만 쓰고 저장하지 않아요.</p>' +
  '<div class="ana-mrfix-row"><button type="button" class="ana-mrfix-btn" data-mr-fix-play><i class="ph-fill ph-play" aria-hidden="true"></i> 처음부터 듣기</button><button type="button" class="ana-mrfix-btn is-main" data-mr-fix-mark><i class="ph ph-map-pin" aria-hidden="true"></i> 여기서 MR 시작</button></div>' +
  '<div class="ana-mrfix-row ana-mrfix-at"><button type="button" class="ana-mrfix-btn" data-mr-fix-nudge="-0.1" aria-label="0.1초 앞으로" disabled>−0.1초</button><output data-mr-fix-at aria-live="polite">아직 정하지 않았어요</output><button type="button" class="ana-mrfix-btn" data-mr-fix-nudge="0.1" aria-label="0.1초 뒤로" disabled>+0.1초</button></div>' +
  '<button type="button" class="ana-mrfix-run" data-mr-fix-run disabled>이 위치로 MR 빼고 다시 분석</button></div></div>';
function wireMrFix(box, player, run) {
  const panel = box.querySelector('[data-mr-fix-panel]'), open = box.querySelector('[data-mr-fix-open]'), at = box.querySelector('[data-mr-fix-at]'), go = box.querySelector('[data-mr-fix-run]');
  let t = null;
  const show = () => { const d = Math.round((t || 0) * 10); at.textContent = t == null ? '아직 정하지 않았어요' : 'MR 시작 ' + clock(Math.floor(d / 10)) + '.' + d % 10; go.disabled = t == null; box.querySelectorAll('[data-mr-fix-nudge]').forEach(b => { b.disabled = t == null; }); };
  open.onclick = () => { panel.hidden = !panel.hidden; open.setAttribute('aria-expanded', String(!panel.hidden)); };
  box.querySelector('[data-mr-fix-play]').onclick = () => { try { player.el.currentTime = 0; } catch {} if (player.el.paused) player.play(); };
  box.querySelector('[data-mr-fix-mark]').onclick = () => { t = Math.max(0, Number(player.el.currentTime) || 0); show(); };
  box.querySelectorAll('[data-mr-fix-nudge]').forEach(b => { b.onclick = () => { if (t == null) return; t = Math.max(0, Math.round((t + Number(b.dataset.mrFixNudge)) * 10) / 10); show(); }; });
  go.onclick = () => { if (t == null) return; go.disabled = true; try { player.el.pause(); } catch {} run({offsetSeconds:-t}); };
}
VZ.recordingAnalysisDetail = async (host, item, {player, signal, selected = [], from = '', mrHint = null} = {}) => {
  const id = item.id, alive = () => !signal?.aborted && host.isConnected;
  const allItems = selected.length > 1 ? await M.list().catch(() => []) : [];
  const allowed = new Set(selected.map(String));
  const chosen = allItems.filter(m => allowed.has(String(m.id)) && m.songId === item.songId);
  const chosenParam = chosen.map(m => m.id).join(',');
  // 선택한 녹음 (an old #/analysis/<id>?selected=… link): switch between them here.
  const selector = chosen.length > 1 ? '<div class="vz-analysis-selected"><div class="small muted">선택한 녹음 ' + chosen.length + '개</div><div class="vz-analysis-selected-scroll">' + chosen.map(m => '<a href="#/take/' + encodeURIComponent(m.id) + '?detail=1&selected=' + encodeURIComponent(chosenParam) + (from ? '&from=' + encodeURIComponent(from) : '') + '" aria-current="' + (m.id === id ? 'true' : 'false') + '">' + esc(M.label(m)) + '</a>').join('') + '</div></div>' : '';
  if (!alive()) return null;
  host.innerHTML = selector + '<div data-out><div class="ana-progress"><p data-stage>준비 중…</p><div class="ana-bar"><span data-bar style="width:0%"></span></div><p class="small muted">이 기기 안에서 분석해요. 파일이 밖으로 나가지 않아요. 5분짜리 곡은 보통 10~30초 걸려요.</p></div></div>';
  const out = host.querySelector('[data-out]'), stage = t => { const s = out.querySelector('[data-stage]'); if (s) s.textContent = t; }, bar = p => { const b = out.querySelector('[data-bar]'); if (b) b.style.width = Math.round(p * 100) + '%'; };
  let result;
  try {
    result = await VZ.analyzeRecording(item, {onStage:stage, onProgress:p => { if (alive()) bar(p); }, save:false, signal, ...(mrHint ? {mrHint} : {})});
  } catch (e) {
    if (alive()) out.innerHTML = '<div class="ana-note warn"><i class="ph ph-warning"></i><span>분석하지 못했어요: ' + esc(e.message) + '</span></div>';
    return null;
  }
  if (!alive()) return null;
  if (!result.metrics.voicedSeconds) {
    out.innerHTML = '<div class="empty"><i class="ph ph-microphone-slash"></i><p>목소리를 찾지 못했어요.</p><p class="small muted">반주만 있거나, 목소리가 반주보다 작게 녹음된 파일일 수 있어요.</p></div>';
    return result;
  }
  const canFix = result.mrWhy && result.mrWhy !== 'mr-too-quiet' && player?.el;
  out.innerHTML = chart(result) + confidence(result) + (canFix ? mrFixHtml() : '') + (result.cut ? '<p class="small muted">앞 15분만 분석했어요.</p>' : '') +
    '<div class="ana-grid">' + cards(result, true) + '</div>' +
    '<p class="small muted ana-trial" style="margin-top:12px">시험판이에요. 점수가 아니라 측정값이고, 같은 곡의 이전 녹음과 비교할 때 가장 의미 있어요. 음정 정확도는 맞는 음을 불렀는지가 아니라 낸 음이 반음 칸에 얼마나 정확히 맞았는지예요. 음원만으로 발성의 질이나 호흡법은 판단하지 않아요.</p><p class="small muted" data-saved></p>';
  // Playhead follows playback; tapping the curve seeks there. The 전체 보기 strip marks what the chart shows.
  const scroll = out.querySelector('[data-scroll]'), head = out.querySelector('[data-head]'), svg = scroll?.querySelector('svg');
  const ovw = svg ? wireOverview(out, result, scroll, +svg.getAttribute('width'), player, signal) : null;
  if (svg && player?.el) {
    const secs = result.curve.length / result.fps, w = +svg.getAttribute('width');
    const paint = () => {
      const t = player.el.currentTime || 0, x = t / secs * w; head.setAttribute('x1', x); head.setAttribute('x2', x); ovw?.head(t, !player.el.paused);
      if (!player.el.paused && !ovw?.held() && (x < scroll.scrollLeft || x > scroll.scrollLeft + scroll.clientWidth - 40)) scroll.scrollLeft = x - 40;
    };
    player.el.addEventListener('timeupdate', paint);
    player.el.addEventListener('pause', paint);
    if (ovw) ovw.onSeek = paint;
    svg.addEventListener('click', e => { const box = svg.getBoundingClientRect(), t = (e.clientX - box.left) / box.width * secs; player.el.currentTime = Math.max(0, t); paint(); if (player.el.paused) player.play(); });
  }
  // Start where the singing starts (intros are often long); the strip's box follows.
  const first = result.curve.findIndex(v => v != null);
  if (scroll && svg && first > 0) scroll.scrollLeft = Math.max(0, first / result.fps / (result.curve.length / result.fps) * +svg.getAttribute('width') - 20);
  ovw?.update();
  // Evidence: play the recording from just before the reported highest note.
  out.addEventListener('click', e => {
    const b = e.target.closest('[data-seek-at]'); if (b && player) VZ.analysisPlayAt(player, b.dataset.seekAt);
  });
  if (canFix) wireMrFix(out.querySelector('[data-mr-fix]'), player, hint => VZ.recordingAnalysisDetail(host, item, {player, signal, selected, from, mrHint:hint}));
  // Keep the summary with the recording (only this field changes; other devices' edits stay) — but never over a
  // current saved result (the server's included): that one changes only when the person asks for it.
  const note = out.querySelector('[data-saved]');
  // A run with a start position the person set is shown only; the saved result stays as it was.
  if (mrHint) { note.textContent = '직접 맞춘 MR 위치로 이번에만 잰 결과예요. 저장된 분석 결과는 그대로 두었어요.'; return result; }
  const keep = async previous => {
    const summary = summaryOf(result, previous);
    try { await M.update(item, {analysis:summary}, {quiet:true}); window.dispatchEvent(new CustomEvent('vzip:analysis-saved', {detail:{id:item.id, analysis:summary}})); if (alive()) note.textContent = '분석 v' + result.version + '를 저장했어요.' + (previous?.v ? ' 이전 결과는 분석 이력에 보존했어요.' : ''); return true; }
    catch (e) { if (alive()) note.textContent = '결과를 저장하지 못했어요: ' + e.message; return false; }
  };
  // The result saved right now (the server may have saved one while this screen was analysing).
  const saved = async () => ((await M.list().catch(() => [])).find(m => m.id === id) || item).analysis;
  const before = await saved();
  if (!alive()) return result;
  note.insertAdjacentHTML('beforebegin', VZ.analysisCompare(result, before));
  // A held-back saved result is replaced by one that can be trusted now (e.g. measured with the song's MR removed);
  // a result the server measured after AI separation stays unless the person asks.
  if (!VZ.analysisCurrent(before, result.version) || (!VZ.analysisReliable(before) && !before?.confidence?.aiSeparated && reliableResult(result))) { await keep(before); return result; }
  note.textContent = '저장된 분석 결과는 그대로 두었어요. 위 그래프와 값은 이 기기에서 방금 계산해 보여 드린 거예요.';
  if (before?.confidence?.aiSeparated) note.insertAdjacentHTML('beforebegin', '<div class="ana-note ok" data-ai-separated><i class="ph ph-sparkle"></i><span><b>저장된 결과: AI 분리 후 측정(참고)</b> · 서버에서 AI로 반주와 목소리를 나눈 뒤 목소리만 측정한 결과예요. 위 값은 녹음 그대로 이 기기에서 계산한 거예요.</span></div>');
  note.insertAdjacentHTML('afterend', '<div data-ana-redo><button type="button" class="btn sm ghost ana-redo" data-ana-reanalyze><i class="ph ph-arrows-clockwise" aria-hidden="true"></i> 다시 분석해서 저장</button>' +
    '<p class="small muted" style="margin-top:6px">누르면 저장된 결과를 이 기기의 결과로 바꿔요. 이전 결과는 이력으로 남겨요.</p></div>');
  const redo = out.querySelector('[data-ana-reanalyze]');
  redo.onclick = async () => {
    redo.disabled = true;
    if (await keep(await saved())) out.querySelector('[data-ana-redo]')?.remove(); else redo.disabled = false;
  };
  return result;
};
/* ---------- the old address ----------
 * #/analysis/<id>[?selected=…] opens that recording's 녹음 화면 with 자세히 open (the analysis runs there as it did here);
 * #/analysis without a recording, or one that no longer exists, opens 전체 녹음. location.replace: 뒤로 skips it. */
VZ.analysisHref = (id, {selected = '', from = 'growth'} = {}) => '#/take/' + encodeURIComponent(id) + '?detail=1' + (selected ? '&selected=' + encodeURIComponent(selected) : '') + (from ? '&from=' + encodeURIComponent(from) : '');
VZ.route('analysis', {title:'녹음', back:true, tab:'growth', noAutoRefresh:true,
  render() { return '<div class="vz-recd"><p class="vz-recd-loading" role="status">녹음을 불러오는 중…</p></div>'; },
  async mount(main, r) {
    const id = r.params[0], hash = location.hash;
    if (!id) { location.replace('#/library'); return; }
    const item = (await M.list().catch(() => M.cached?.() || [])).find(m => String(m.id) === String(id));
    if (location.hash !== hash) return; // the person already went elsewhere
    location.replace(item ? VZ.analysisHref(item.id, {selected:r.query.get('selected') || ''}) : '#/library');
  }
});
})();
