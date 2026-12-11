/* VOCAL.zip 곡별 보컬 성장 (Phase 7): the measurements saved by 보컬 분석 (app/analysis.js) for every
 * recording of one song, by recording date — so a song shows how the singing changed, not just how much
 * was practised. Recordings without a measurement can be analyzed in one go (on the device, free).
 *   VZ.songVocalGrowth(host, song, media)  — card on the song page
 *   VZ.measureTable(a, b)                  — first/latest table (also used on the 녹음 비교 page)
 * Points with too little singing or a voice drowned by the MR are drawn hollow and left out of changes. */
(() => {
'use strict';
const VZ = window.VZ, M = VZ?.media;
if (!VZ || !M) return;
const esc = VZ.esc;
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = c => { const m = Math.round(c / 100); return NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1); };
const fresh = new Map();          // analyses saved in this session, shown before the library list refreshes
const batch = {songId:'', running:false, stop:false, done:0, total:0, failed:0, current:''};
let repaint = null;
let cmpOpen = false; // the first-vs-latest panel stays open across redraws
window.addEventListener('vzip:analysis-saved', e => {
  if (!e.detail?.id) return;
  fresh.set(e.detail.id, e.detail.analysis);
  // Redraw only when the result belongs to the song on screen (background analysis runs through every song).
  if (last?.media.some(m => m.id === e.detail.id)) { clearTimeout(repaint); repaint = setTimeout(() => paint(), 300); }
});
VZ.vocalBatchRunning = () => batch.running; // the background analyzer waits for it

/* What is measured, how to read it, and which way is "better" (+1 higher, −1 lower, 0 neither). */
// A cached older analysis.js may not define analysisComparable yet: never throw, use the same rule.
const comparable = (a, b) => VZ.analysisComparable ? VZ.analysisComparable(a, b) : !!a && !!b && a.v === b.v && !!VZ.analysisReliable?.(a) && !!VZ.analysisReliable?.(b);
// 성장 리포트 v2: labels follow the separated measures; judgements come from app/growth-metrics-model.js.
const G = window.VzipGrowthMetrics;
const METRICS = [
  {key:'into', model:'intonation', label:'음정 정확도', unit:'cent', better:-1, get:a => a.metrics.intonation?.meanAbsCents, fmt:v => '±' + v + ' cent', help:'가까운 반음과의 평균 오차 · 낮을수록 정확'},
  {key:'wob', model:'stability', label:'음정 안정성', unit:'cent', better:-1, get:a => a.metrics.stability?.wobbleCents, fmt:v => '±' + v + ' cent', help:'지속음 흔들림 · 낮을수록 안정'},
  {key:'high', label:'유효 최고음', unit:'', better:0, get:a => a.v>=2&&a.metrics.range?.validHigh ? Math.round(a.metrics.range.validHigh.cents/100)*100 : null, fmt:v => noteName(v), help:'0.2초 이상 · 신뢰도와 연속성 확인', step:100},
  {key:'stable', model:'range', label:'안정 최고음', unit:'', better:0, get:a => a.v>=2&&a.metrics.range?.stableHigh ? Math.round(a.metrics.range.stableHigh.cents/100)*100 : null, fmt:v => noteName(v), help:'0.5초 이상 · 흔들림과 신뢰도 확인', step:100},
  {key:'phr', model:'phrase', label:'프레이즈 길이', unit:'초', better:0, get:a => a.metrics.breath?.medianPhrase, fmt:v => v + '초', help:'참고값 · 호흡 유지는 같은 프레이즈끼리 비교'}
];
const VIB = {key:'vib', label:'비브라토', unit:'%', better:0, get:a => a.metrics.vibrato?.share, fmt:v => v + '%', help:'긴 음 중 비브라토를 쓴 비율'};
const referenceOf = songId => { const r = VZ.song?.(songId)?.vocalRange; return r && Number.isFinite(r.highMidi) ? r : null; };
const TONE = {better:'vg-good', worse:'vg-bad'};
/** A measured change in words: the model's judgement (or 판정 보류 and why), never a verdict from the highest note. */
function shortChange(x, table = false) {
  if (!x || x.state === 'hold') return '<span class="vg-same">판정 보류 · ' + esc(G.holdText(x?.reason)) + '</span>';
  if (x.id === 'range') return '<span class="vg-same">' + (x.delta ? (x.delta > 0 ? '▲ ' : '▼ ') + Math.abs(x.delta) + '반음' : '같은 음') + ' · 실력 판정 아님</span>';
  const mrNote = x.note === 'mr-removed' ? '<small class="vg-basis">' + esc(G.MR_REMOVED_NOTE || '반주를 뺀 녹음이라 참고') + '</small>'
    : x.note === 'ai-mixed' ? '<small class="vg-basis">' + esc(G.AI_MIXED_NOTE || 'AI 분리한 녹음과 비교라 참고') + '</small>'
    : x.note === 'ai-separated' ? '<small class="vg-basis">' + esc(G.AI_SEPARATED_NOTE || 'AI 분리 후 측정(참고)') + '</small>' : '';
  if (x.id === 'high') return '<span class="' + (TONE[x.state] || 'vg-same') + '">' + esc(G.stateLabel(x)) + ' · ' + esc(x.zone) + '</span>' + mrNote;
  const unit = x.id === 'phrase' ? '초' : ' cent', amount = x.delta ? (x.delta > 0 ? '▲ ' : '▼ ') + Math.abs(x.delta) + unit + ' ' : '';
  return '<span class="' + (TONE[x.state] || 'vg-same') + '">' + esc(amount + G.stateLabel(x)) + '</span>' + mrNote + (x.basis === 'phrases' ? '<small class="vg-basis">같은 프레이즈 ' + x.matched + '개' + (table ? '로 견줬어요 · 옆 숫자는 녹음 전체' : '') + '</small>' : x.basis === 'whole' ? '<small class="vg-basis">곡 전체</small>' : '');
}
/** Why one take's measurement is not trusted, in plain words with its own numbers. The rule itself is
 * VZ.analysisReliable (app/analysis.js): 10s of voice, voice 3 dB over the backing, pitch confidence 80%. */
function unreliableWhy(a) {
  if (!a?.metrics || VZ.analysisReliable?.(a)) return '';
  const out = [], sec = Number(a.metrics.voicedSeconds) || 0, db = a.confidence?.voiceOverMrDb, pc = Number(a.confidence?.pitchConfidence), one = n => Math.round(n * 10) / 10;
  if (sec < 10) out.push('목소리로 잡힌 구간이 ' + Math.round(sec) + '초뿐이에요 (10초 이상 필요)');
  if (db != null && db < 3) out.push(db < 0 ? '반주가 목소리보다 ' + one(-db) + ' dB 커요' : '목소리가 반주보다 ' + one(db) + ' dB만 커요 (3 dB 이상 필요)');
  if (a.v >= 2 && !(pc >= .8)) out.push(Number.isFinite(pc) ? '음높이 인식 신뢰도 ' + Math.round(pc * 100) + '% (80% 이상 필요)' : '음높이 인식 신뢰도가 낮아요');
  const tried = a.confidence?.mrRemoved ? '반주를 뺀 뒤에도 ' : a.confidence?.separated || a.confidence?.aiSeparated ? 'AI로 목소리를 분리한 뒤에도 ' : '';
  return tried + (out.join(' · ') || '측정 신뢰도가 낮아요');
}
const analysisOf = m => fresh.get(m.id) || m.analysis || null;
/* Which of the song's recordings this card counts, their order and their takes come from app/growth-dataset.js
 * (rule 'songCard': every recording handed in, videos only when they are in the cloud), read with the analyses saved
 * in this session. A point is a recording whose analysis the growth rules can read (v1 or v2). */
const dataset = media => VZ.growthDataset(media, {analysisOf});
/** A recording's day as every growth screen reads it: the recorded date, else the Korea day it was made. */
const dayOf = m => window.VzipGrowthDataset.dateOf(m);
const usable = (m, ds) => !!ds.row(m)?.readable;
function points(ds) {
  return ds.pick('songCard').filter(r => r.readable).sort((x, y) => G.takeOrder(x.take, y.take))
    .map(r => ({m:r.m, a:r.a, date:r.date, ok:r.ok, take:r.take, guess:r.m.dateSource === 'file-modified'}));
}
/** Change from first to latest (takes {id, a, date, ok}). Growth measures ask the model; 유효 최고음 is a neutral note
 * difference shown only when both takes are comparable. */
function change(metric, first, last, {pair = false, table = false} = {}) {
  if (metric.model && G) return shortChange(G.compareMetric(metric.model, first, last, {reference:referenceOf(first.songId || last.songId), sameDay:pair}), table);
  if (!comparable(first.a, last.a)) return '<span class="vg-same">' + esc(G?.holdLine ? G.holdLine(G.pairHold(first.a, last.a, a => !!VZ.analysisReliable?.(a))) : '판정 보류') + '</span>';
  const a = metric.get(first.a), b = metric.get(last.a);
  if (a == null || b == null) return '';
  const d = Math.round((b - a) * 10) / 10;
  if (metric.step ? Math.round(d / metric.step) === 0 : Math.abs(d) < 0.5) return '<span class="vg-same">비슷함</span>';
  const amount = metric.step ? Math.abs(Math.round(d / 100)) + '반음' : Math.abs(d) + (metric.unit ? ' ' + metric.unit : '');
  return '<span class="vg-same">' + (d > 0 ? '▲ ' : '▼ ') + amount + (metric.step ? ' · 실력 판정 아님' : '') + '</span>';
}
const takeOfPoint = p => p.take;
/** A small line chart of one measurement, oldest → newest; tap a point to open that recording's analysis. */
function spark(metric, pts) {
  const rows = pts.map(p => ({p, v:metric.get(p.a)})).filter(r => r.v != null);
  if (!rows.length) return '';
  const W = 300, H = 74, P = 10, vals = rows.map(r => r.v);
  let lo = Math.min(...vals), hi = Math.max(...vals); if (hi - lo < (metric.step || 2)) { lo -= (metric.step || 2) / 2; hi += (metric.step || 2) / 2; }
  const x = i => rows.length === 1 ? W / 2 : P + i * (W - 2 * P) / (rows.length - 1), y = v => P + (hi - v) / (hi - lo) * (H - 2 * P);
  const ok = rows.map((r, i) => r.p.ok ? [x(i), y(r.v)] : null).filter(Boolean);
  const line = ok.length > 1 ? '<polyline points="' + ok.map(([a, b]) => a.toFixed(1) + ',' + b.toFixed(1)).join(' ') + '" class="vg-line"/>' : '';
  const dots = rows.map((r, i) => '<a href="#/take/' + encodeURIComponent(r.p.m.id) + '?detail=1"><circle cx="' + x(i).toFixed(1) + '" cy="' + y(r.v).toFixed(1) + '" r="5" class="vg-dot' + (r.p.ok ? '' : ' weak') + '"><title>' + esc(VZ.dateLabel(r.p.date) + (r.p.guess ? ' (날짜 추정)' : '') + ' · ' + metric.fmt(r.v) + (r.p.ok ? '' : ' · 신뢰도 낮음')) + '</title></circle></a>').join('');
  const reliable = rows.filter(r => r.p.ok), last = reliable.at(-1) || rows.at(-1);
  return '<div class="vg-chart"><div class="vg-head"><span class="vg-label">' + metric.label + '</span><span class="vg-now">' + esc(metric.fmt(last.v)) + '</span></div>' +
    '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="' + esc(metric.label + ' 날짜별 변화, 최근 ' + metric.fmt(last.v)) + '">' + line + dots + '</svg>' +
    '<div class="vg-foot small muted"><span>' + esc(metric.help) + (VZ.metricInfo ? VZ.metricInfo(['high','stable'].includes(metric.key) ? 'range' : metric.key, metric.label) : '') + '</span>' + (reliable.length > 1 ? change(metric, takeOfPoint(reliable[0].p), takeOfPoint(reliable.at(-1).p)) : '') + '</div></div>';
}
/** First vs latest measurement table for two recordings (both need a saved analysis), then the growth measures
 * the table cannot show (same-phrase breath, high-note zone, passaggio reference). */
VZ.measureTable = (first, second) => {
  const a = first && analysisOf(first), b = second && analysisOf(second);
  if (!a?.metrics || !b?.metrics) return '';
  const sameSong=!!first.songId&&first.songId===second.songId;
  // Two recordings the person chose: the dataset's take shape, with this table's own trust check (any version).
  const take = (m, x) => window.VzipGrowthDataset.take(m, x, dayOf(m), VZ.analysisReliable?.(x));
  const ta = take(first, a), tb = take(second, b);
  // Both takes are held for the same reason (low confidence): each row says 판정 보류 once and the reason, with each
  // take's own numbers, is written once under the table instead of in every row.
  const lowConfidence = sameSong && G?.pairHold?.(a, b, x => !!VZ.analysisReliable?.(x)) === 'confidence';
  const held = '<span class="vg-same">판정 보류</span>';
  const rows = [...METRICS, VIB].map(m => { const x = m.get(a), y = m.get(b); return x == null && y == null ? '' : '<tr><th>' + m.label + (VZ.metricInfo ? VZ.metricInfo(['high','stable'].includes(m.key) ? 'range' : m.key, m.label) : '') + '</th><td>' + (x == null ? '–' : esc(m.fmt(x))) + '</td><td>' + (y == null ? '–' : esc(m.fmt(y))) + '</td><td>' + (lowConfidence?held:sameSong?change(m,ta,tb,{pair:true,table:true}):'판정 보류 · 같은 곡 확인') + '</td></tr>'; }).join('');
  let extra = '';
  if (G && sameSong) {
    const r = G.comparePair(ta, tb, {reference:referenceOf(first.songId)});
    const row = (label, x, before, after) => '<tr><th>' + label + '</th><td>' + esc(before) + '</td><td>' + esc(after) + '</td><td>' + (lowConfidence ? held : shortChange(x, true)) + '</td></tr>';
    extra = row('호흡 유지', r.phrase, r.phrase.before != null ? r.phrase.before + '초' : '–', r.phrase.after != null ? r.phrase.after + '초' : '–') +
      // 고음 안정성 is judged from the wobble AND the hold time: both are shown, so equal wobbles never sit beside 좋아짐.
      row('고음 안정성', r.high, r.high.before != null ? '±' + r.high.before + ' cent' + (r.high.heldBefore != null ? ' · 유지 ' + r.high.heldBefore + '초' : '') : '–', r.high.after != null ? '±' + r.high.after + ' cent' + (r.high.heldAfter != null ? ' · 유지 ' + r.high.heldAfter + '초' : '') : '–');
    const p = r.passaggio.latest;
    extra += '<tr class="vg-ref"><th>파사지오</th><td colspan="3">' + esc(G.passaggioText(p)) + '<small>' + esc(G.PASSAGGIO_SINGLE + ' (최근 쪽 녹음) · ' + G.PASSAGGIO_NOTE) + '</small></td></tr>';
  }
  const weak = !comparable(a,b) || !first.songId || first.songId!==second.songId;
  return '<table class="vg-table"><thead><tr><th></th><th>' + esc(VZ.dateLabel(dayOf(first))) + '</th><th>' + esc(VZ.dateLabel(dayOf(second))) + '</th><th>변화</th></tr></thead><tbody>' + rows + extra + '</tbody></table>' +
    (lowConfidence ? '<div class="vg-hold-why" data-hold-why><strong>판정 보류 · 측정 신뢰도가 낮아요</strong><ul>' +
        [[first, a], [second, b]].map(([m, x]) => { const why = unreliableWhy(x); return why ? '<li>' + esc(VZ.dateLabel(dayOf(m))) + ' 녹음: ' + esc(why) + '</li>' : ''; }).join('') +
        '</ul><p class="small muted">다시 분석해도 같은 결과예요. 곡에 MR 파일을 올려 두면 서버가 반주를 빼고 다시 재요. MR 파일이 없는 녹음은 서버가 차례대로 AI로 목소리를 분리해 다시 재고, 그래도 기준에 못 미치면 판정 보류로 남아요.</p></div>'
      : weak ? '<p class="small muted">분석 버전 또는 신뢰도를 확인해야 해요. 이전 결과를 보존하며 v2로 재분석할 수 있어요.</p>' : '') +
    '<p class="small muted">최고음은 참고로만 보여 주고 실력 판정에 쓰지 않아요. 판정 보류는 근거가 부족하다는 뜻이에요.</p>';
};
/** Measurement summary saved with a comparison report (numbers only). */
VZ.measureSnapshot = item => { const a = item && analysisOf(item); return a?.metrics ? {v:a.v, at:a.at, reliable:VZ.analysisReliable(a), metrics:a.metrics, confidence:a.confidence} : null; };

async function runBatch(song, todo) {
  if (batch.running || !VZ.analyzeRecording) return;
  Object.assign(batch, {songId:song.id, running:true, stop:false, done:0, failed:0, total:todo.length, current:''});
  M.keepAwake?.(true); paint();
  try {
    for (const m of todo) {
      if (batch.stop) break;
      if (fresh.get(m.id)?.v >= 2 && (!G || G.hasDetail(fresh.get(m.id)))) { batch.done++; continue; } // already done in the background
      batch.current = M.label(m); paint();
      try { await VZ.analyzeRecording(m); } catch { batch.failed++; }
      batch.done++; paint();
    }
  } finally {
    M.keepAwake?.(false); batch.running = false; batch.current = '';
    M.invalidate?.(); paint();
    VZ.toast(batch.done - batch.failed + '개 녹음을 분석했어요' + (batch.failed ? ' · ' + batch.failed + '개 실패' : '') + '.');
  }
}
let last = null; // {host, song, media} of the card on screen
function paint() { if (last && document.body.contains(last.host)) VZ.songVocalGrowth(last.host, last.song, last.media); }

VZ.songVocalGrowth = (host, song, media) => {
  if (!host) return;
  last = {host, song, media};
  const ds = dataset(media), audio = ds.items('songCard'), pts = points(ds);
  const todo = audio.filter(m => !usable(m, ds) || analysisOf(m)?.v < 2 || (G && !G.hasDetail(analysisOf(m)))), running = batch.running && batch.songId === song.id;
  if (!audio.length) { host.innerHTML = ''; return; }
  const reliable = pts.filter(p => p.ok);
  let body = '';
  if (pts.length) {
    if (G) {
      const report = G.songReport(pts.map(takeOfPoint), {reference:referenceOf(song.id)});
      body += '<ul class="vg-growth" aria-label="성장 지표">' + G.METRICS.map(d => { const x = report[d.id];
        return '<li><span>' + esc(d.title) + '</span>' + (d.reference ? '<span class="vg-same">' + esc(G.passaggioReportText(x)) + ' · ' + esc(G.PASSAGGIO_NOTE) + '</span>' : shortChange(x)) + '</li>'; }).join('') + '</ul>';
    }
    body += '<div class="vg-grid">' + METRICS.map(m => spark(m, pts)).join('') + '</div>';
    if (reliable.length >= 2) {
      const first = reliable[0], latest = reliable.at(-1);
      body += '<details class="vg-cmp"' + (cmpOpen ? ' open' : '') + '><summary>처음 vs 최근 측정값 비교</summary>' + VZ.measureTable(first.m, latest.m) +
        '<div class="btn-row"><a class="btn sm secondary" href="#/compare?song=' + encodeURIComponent(song.id) + '&a=' + encodeURIComponent(first.m.id) + '&b=' + encodeURIComponent(latest.m.id) + '"><i class="ph ph-headphones"></i>두 녹음 들어 보기</a><button type="button" class="btn sm" data-vg-save><i class="ph ph-floppy-disk"></i>이 비교 저장</button></div></details>';
    }
    const left = pts.length - reliable.length;
    if (left) body += '<p class="small muted" style="margin:6px 0 0">녹음 ' + left + '개는 노래가 짧거나 반주가 커서 변화 계산에서 뺐어요' + (pts.some(p => !p.ok && p.a.metrics.voicedSeconds) ? ' (그래프의 빈 점)' : '') + '.</p>';
  } else body += '<p class="small muted" style="margin:4px 0 0">아직 분석한 녹음이 없어요. 녹음을 분석하면 날짜별로 음정·흔들림·최고음·프레이즈가 어떻게 변했는지 보여 드려요.</p>';
  const action = running
    ? '<div class="vg-run"><span>분석 중 ' + Math.min(batch.done + 1, batch.total) + '/' + batch.total + ' · ' + esc(batch.current) + '</span><button type="button" class="btn sm ghost" data-vg-stop>멈추기</button></div><div class="ana-bar"><span style="width:' + Math.round(batch.done / Math.max(1, batch.total) * 100) + '%"></span></div>'
    : todo.length ? (VZ.serverAnalysisOn?.() ? '<p class="small muted" style="margin:0 0 6px">서버에서 자동으로 분석하고 있어요(앱을 닫아도 계속). 바로 보려면:</p>' : VZ.autoAnalysisStatus?.().enabled ? '<p class="small muted" style="margin:0 0 6px">앱을 켜 두면 자동으로 하나씩 분석해요. 바로 보려면:</p>' : '') + '<button type="button" class="btn sm secondary block" data-vg-run' + (batch.running ? ' disabled' : '') + '><i class="ph ph-chart-line-up"></i>지금 ' + todo.length + '개 분석하기 (이 기기에서 · 무료)</button>' : '';
  host.innerHTML = '<div class="card vg"><div class="row between"><strong>보컬 측정 변화</strong><span class="small muted">분석 ' + pts.length + '/' + audio.length + '개</span></div>' + body +
    (action ? '<div style="margin-top:10px">' + action + '</div>' : '') +
    '<p class="small muted vg-note">점을 누르면 그 녹음의 음높이 곡선을 볼 수 있어요. 시험판 측정값이라 실제 녹음으로 확인 중이에요.</p></div>';
  host.querySelector('[data-vg-run]')?.addEventListener('click', async () => {
    if (todo.length > 5 && !await VZ.confirm('녹음 ' + todo.length + '개 분석', '이 기기 안에서 하나씩 분석해요. 비용은 없고, 파일 하나에 보통 10~30초 걸려요. 분석하는 동안 화면은 켜 둘게요.', {ok:'분석 시작'})) return;
    runBatch(song, todo);
  });
  host.querySelector('[data-vg-stop]')?.addEventListener('click', () => { batch.stop = true; });
  host.querySelector('.vg-cmp')?.addEventListener('toggle', e => { cmpOpen = e.target.open; });
  host.querySelector('[data-vg-save]')?.addEventListener('click', () => {
    const first = reliable[0].m, latest = reliable.at(-1).m;
    const entry = {firstId:first.id, secondId:latest.id, firstName:M.label(first), secondName:M.label(latest), firstDate:first.created, secondDate:latest.created, song:song.title, songId:song.id,
      measures:{first:VZ.measureSnapshot(first), second:VZ.measureSnapshot(latest)}};
    const ok = VZ.change(d => { d.comparisonReports ||= []; const x = d.comparisonReports.find(y => y.kind !== 'listen-verdict' && y.firstId === first.id && y.secondId === latest.id); if (x) Object.assign(x, entry); else d.comparisonReports.push({id:VZ.uid(), created:Date.now(), notes:'', goal:'', ...entry}); }, {silent:true});
    if (ok) VZ.toast('측정값 비교를 저장했어요. 녹음 비교 화면의 "저장한 비교"에서 다시 볼 수 있어요.');
  });
};
})();
