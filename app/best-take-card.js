/* 베스트 테이크 후보 on the song (owner, 2026-11-30: "곡별 베스트 테이크 추천해 주면 안 돼?"). The ranking is
 * app/best-take-model.js (측정 · 내 만족도 · 듣고 고르기); this file only shows it, in two places:
 *   song(host, song, media)   곡 상세 › 녹음 tab, top: a card with the song's 대표 테이크 (대표 chip, when one is chosen)
 *                             and up to three other candidates (mini player, date, reasons, 1순위 chip, 대표 테이크로),
 *                             then 듣고 고르기로 비교 (#/listen?song=). Under two analysable takes: one line and, when
 *                             there are takes not analysed yet, 녹음 n개 분석하기 (the existing on-device analysis).
 *   labRow(song, media)       곡 분석 › 흐름: one row "베스트 후보 1순위 · 11월 16일" to that take's 녹음 screen.
 * It only suggests. The one write is 대표 테이크로 after a tap: the same 대표 테이크 save the repertoire sheet uses
 * (VZ.repertoire.setTake → songs[].repertoire.takeId through VZ.change). No field of its own is kept. */
(() => {
'use strict';
const V = window.VZ, M = V?.media, esc = V?.esc;
if (!V || !M) return;
const B = () => window.VzipBestTake;
const gone = m => !!V.db?.deleted?.media?.includes(m.id);
const ok = m => { try { return V.growthDataset?.ok ? V.growthDataset.ok(m) : V.analysisReliable ? V.analysisReliable(m?.analysis) : true; } catch { return false; } };
const verdicts = id => { try { return window.VzipListenVerdict?.list(V.db, {songId:id}) || []; } catch { return []; } };
const day = m => { const d = M.dateOf(m) || ''; return /^\d{4}-\d{2}-\d{2}$/.test(d) ? Number(d.slice(5, 7)) + '월 ' + Number(d.slice(8)) + '일' : '날짜 미상'; };
/** The song's takes as the card sees them, and what it suggests. */
function model(song, media) {
  const list = (media || []).filter(m => m && m.songId === song.id && !gone(m));
  const picks = B() ? B().pick(list, {reliable:ok, verdicts:verdicts(song.id), limit:4}) : [];
  const repId = V.repertoire?.takeId?.(song) || '', rep = repId ? list.find(m => m.id === repId) || null : null;
  return {list, picks, rep, ready:B() ? B().eligible(list, {reliable:ok}).length : 0};
}
/** Takes this device can analyse now (audio, not analysed yet), oldest first — as 곡 분석's 녹음 n개 분석하기. */
const todo = list => list.filter(m => !m.analysis && !M.isVideo?.(m) && (!m.size || m.size <= 60 * 1024 * 1024)).slice()
  .sort((a, b) => String(M.dateOf(a) || '').localeCompare(String(M.dateOf(b) || '')) || (a.created || 0) - (b.created || 0));
const why = x => esc([...(x.reasons || [])].join(' · ') || x.values || '측정값이 고르게 좋아요');
function row(m, {rank = 0, rep = false, pick = null} = {}) {
  const chips = (rep ? '<span class="vz-best-chip is-rep">대표</span>' : '') +
    (rank === 1 ? '<span class="vz-best-chip">1순위</span>' : rank ? '<span class="vz-best-rank">' + rank + '순위</span>' : '');
  return '<div class="vz-best-row' + (rep ? ' is-rep' : '') + '" data-best-row="' + esc(m.id) + '"' + (rank ? ' data-best-rank="' + rank + '"' : '') + (rep ? ' data-best-rep' : '') + '>' +
    '<div class="vz-best-line">' + chips + '<strong class="vz-best-date">' + esc(day(m)) + '</strong>' +
    (rep ? '' : '<button type="button" class="vz-best-set" data-best-set="' + esc(m.id) + '">대표 테이크로</button>') + '</div>' +
    (pick ? '<p class="vz-best-why">' + why(pick) + '</p>' : rep ? '<p class="vz-best-why">직접 고른 대표 테이크예요</p>' : '') +
    '<div class="vz-best-player">' + V.mediaMini(m).replace('ph ph-waveform', 'ph-fill ph-play') + '</div></div>';
}
function html(song, x) {
  const rankOf = new Map(x.picks.map((p, i) => [p.take.id, i + 1]));
  const others = x.picks.filter(p => p.take.id !== x.rep?.id).slice(0, 3);
  const repPick = x.rep && x.picks.find(p => p.take.id === x.rep.id);
  const head = '<header class="vz-best-head"><h2 id="vz-best-title">베스트 테이크 후보</h2>' +
    '<small>음정 · 흔들림 · 프레이즈, 내 만족도, 듣고 고르기로 골랐어요</small></header>';
  const rep = x.rep ? row(x.rep, {rep:true, rank:rankOf.get(x.rep.id) || 0, pick:repPick}) : '';
  let body;
  if (!x.picks.length) {
    const n = todo(x.list).length;
    body = '<div class="vz-best-empty" data-best-empty><p>분석한 녹음이 2개 넘게 모이면 추천해요</p>' +
      (n ? '<button type="button" class="vz-best-analyse" data-best-analyse>녹음 ' + n + '개 분석하기</button><p class="vz-best-status" role="status" data-best-status></p>' : '') + '</div>';
  } else {
    // One candidate in view (two with a 대표); the rest folded so the 녹음 list below stays close.
    const rows = others.map(p => row(p.take, {rank:rankOf.get(p.take.id), pick:p}));
    body = '<div class="vz-best-list" data-best-list>' + rows[0] +
      (rows.length > 1 ? '<details class="vz-best-more" data-best-more><summary>후보 ' + (rows.length - 1) + '개 더 보기</summary>' + rows.slice(1).join('') + '</details>' : '') + '</div>' +
    '<a class="vz-best-listen" href="#/listen?song=' + encodeURIComponent(song.id) + '" data-best-listen>듣고 고르기로 비교<i class="ph ph-caret-right" aria-hidden="true"></i></a>';
  }
  return '<section class="vz-best" data-best-card data-no-media-select aria-labelledby="vz-best-title">' + head + rep + body +
    (x.picks.length ? '<p class="vz-best-note">추천일 뿐이에요. 들어 보고 정해요.</p>' : '') + '</section>';
}
let busy = false;
async function analyse(host, song, media) {
  if (busy) return;
  const list = todo(model(song, media).list);
  if (!list.length || !V.analyzeRecording) return;
  if (list.length > 5 && !await V.confirm('녹음 ' + list.length + '개 분석', '이 기기 안에서 하나씩 분석해요. 비용은 없고, 파일 하나에 보통 10~30초 걸려요.', {ok:'분석 시작'})) return;
  busy = true;
  host.querySelector('[data-best-analyse]')?.setAttribute('disabled', '');
  let done = 0, failed = 0;
  for (const m of list) {
    const note = host.querySelector('[data-best-status]');
    if (note) note.textContent = (done + failed + 1) + '/' + list.length + ' 분석 중';
    try { const r = await V.analyzeRecording(m, {save:true}); m.analysis = r.summary; done++; } catch { failed++; }
  }
  busy = false;
  V.toast(failed ? '분석 ' + done + '개 완료 · ' + failed + '개는 분석하지 못했어요' : '녹음 ' + done + '개를 분석했어요', failed ? 'error' : undefined);
  if (host.isConnected) song_(host, V.song(song.id) || song, media);
}
/** 곡 상세 › 녹음: draws (or keeps, when nothing shown changed — an open player keeps playing) the card in `host`. */
function song_(host, song, media) {
  if (!host || !song) return;
  const x = model(song, media);
  if (!x.list.length) { host.__best = ''; host.replaceChildren(); return; }
  const next = html(song, x);
  if (host.__best === next && host.firstElementChild) return;
  host.__best = next; host.innerHTML = next;
  const shown = [x.rep, ...x.picks.map(p => p.take)].filter(Boolean);
  V.wireMedia?.(host.querySelector('[data-best-card]'), shown);
  host.querySelectorAll('[data-best-set]').forEach(b => b.onclick = () => {
    const id = b.dataset.bestSet;
    try {
      if (!V.repertoire?.setTake) throw Error('지금은 대표 테이크를 정할 수 없어요.');
      V.repertoire.setTake(song.id, id);
      V.toast('대표 테이크로 정했어요.');
      song_(host, V.song(song.id) || song, media);
    } catch (e) { V.toast(e.message || String(e), 'error'); }
  });
  host.querySelector('[data-best-analyse]')?.addEventListener('click', () => analyse(host, song, media));
}
/** 곡 분석 › 흐름: one row to the first candidate's 녹음 screen ('' when there is none). */
function labRow(song, media) {
  if (!song) return '';
  const top = model(song, media).picks[0];
  if (!top) return '';
  const reason = (top.reasons || [])[0] || '';
  return '<nav class="sa-card sa-rows vz-best-lab" aria-label="베스트 테이크 후보"><a class="sa-row" href="#/take/' + encodeURIComponent(top.take.id) + '" data-sa-best="' + esc(top.take.id) + '">' +
    '<span><strong>베스트 후보 1순위 · ' + esc(day(top.take)) + '</strong>' + (reason ? '<small>' + esc(reason) + '</small>' : '') + '</span>' +
    '<i class="ph-fill ph-play-circle vz-best-lab-play" aria-hidden="true"></i></a></nav>';
}
V.bestTakeCard = {song:song_, labRow};
})();
