/* 옛 분석 다시 하기 (#/reanalyze-old, tab 성장): 곡 분석's "n개 다시 분석" (app/vocal-lab.js, data-growth-reanalyze) for
 * every song at once. Which recordings: app/reanalyze-model.js (measured but not detailed — 이전 분석 v1 · 세부 측정 없음;
 * the takes the verdicts count, with the 연습 녹음 포함 switch as 성장 has it; deleted ones never).
 *   count    how many, by reason and by song, a rough time, and the recordings this device cannot analyse (with why)
 *   run      after one confirm, ONE AT A TIME: VZ.analyzeRecording(m, {save:true}) — the per-song button's own call, which
 *            saves the new summary on the recording (only `analysis` changes; the previous result goes to its history)
 *            and sends 'vzip:analysis-saved'. Nothing else is stored, nothing is sent to AI, no paid service.
 *   stop     멈추기 · leaving the screen · signing out abort the recording being analysed (nothing is saved for it).
 *            Results already saved stay. Coming back counts again, so a run can go on later.
 *   hidden   no new recording is started while the page is hidden; it waits for the page to come back.
 * VZ.reanalyzeEntry(host, items?) draws the small "옛 분석 다시 하기 · n개 ›" row (nothing at n = 0); 분석 기준
 * (#/growth-basis, app/growth-lab.js) calls it under its 이전 분석 count. */
(() => {
'use strict';
const V = window.VZ, M = V?.media, R = window.VzipReanalyze;
if (!V || !M || !R) return;
const esc = V.esc;
const ROUTE = 'reanalyze-old', HREF = '#/' + ROUTE;
const practice = () => !!V.growthSong?.practice?.();
const chev = '<svg class="ro-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 6l6 6-6 6"/></svg>';
const SONGS_SHOWN = 6;

/** The plan for this list, by the 성장 screens' own dataset and switch. */
const planOf = items => R.plan(items, V.db, {practice:practice(), dataset:V.growthDataset ? V.growthDataset(items) : null, isVideo:M.isVideo, title:id => V.songTitle?.(id) || ''});
const titleOf = s => s.title || (s.songId ? '이름 없는 곡' : '곡 없음');
const shortDay = m => { const d = M.dateOf(m); return d ? V.dateLabel(d).replace(/ \(.*$/, '') : ''; };

/* ---------- the run (one at a time; at most one) ---------- */
let run = null;      // {list, total, done, saved, failed:[{m, text}], skipped, current, running, stopped, ctl}
let finished = null; // the last run, shown above the new count until the screen is left
const others = V.vocalBatchRunning;
// The background analyzer (app/auto-analysis.js) and 곡의 "모두 분석" wait while this runs, as they wait for each other.
V.vocalBatchRunning = () => !!run?.running || !!others?.();
const busyElsewhere = () => !!others?.() || !!V.mrReanalyze?.running?.();

/** Resolves when the page is visible (now, or once it comes back); false when the run was stopped meanwhile. */
const visible = signal => new Promise(resolve => {
  if (signal.aborted) { resolve(false); return; }
  if (document.visibilityState !== 'hidden') { resolve(true); return; }
  const done = ok => { document.removeEventListener('visibilitychange', check); signal.removeEventListener('abort', stop); resolve(ok); };
  const check = () => { if (document.visibilityState !== 'hidden') done(true); };
  const stop = () => done(false);
  document.addEventListener('visibilitychange', check); signal.addEventListener('abort', stop, {once:true});
});
const pause = ms => new Promise(r => setTimeout(r, ms));

async function go(list) {
  const ctl = new AbortController(), signal = ctl.signal;
  run = {list, total:list.length, done:0, saved:0, failed:[], skipped:0, current:null, running:true, stopped:false, ctl};
  const mine = run, auth = () => ctl.abort();
  const release = window.VzipAccountScope?.beforeLeave?.(() => ctl.abort());
  window.addEventListener('vzip:auth-changed', auth);
  M.keepAwake?.(true);
  paint();
  try {
    for (const item of list) {
      if (!await visible(signal) || signal.aborted) break;
      // The recording as it is now: deleted meanwhile, or analysed again elsewhere (server, another screen) → skip.
      const fresh = (await M.list().catch(() => null))?.find(x => x.id === item.id) || item;
      if (signal.aborted) break;
      if ((V.db.deleted?.media || []).includes(fresh.id) || !R.eligible(fresh)) { mine.skipped++; mine.done++; paint(); continue; }
      mine.current = fresh; paint();
      try {
        const r = await V.analyzeRecording(fresh, {save:true, signal});
        if (r?.summary) { fresh.analysis = r.summary; if (item !== fresh) item.analysis = r.summary; }
        mine.saved++;
      } catch (e) {
        if (signal.aborted) break;   // 멈추기 / leaving: nothing was saved for this one
        mine.failed.push({m:fresh, text:String(e?.message || e || '') || '분석하지 못했어요'});
      }
      mine.done++; mine.current = null; paint();
      await pause(60); // let the screen breathe between recordings
    }
  } finally {
    window.removeEventListener('vzip:auth-changed', auth); release?.();
    M.keepAwake?.(false);
    mine.running = false; mine.current = null; mine.stopped = mine.done < mine.total;
    if (mine.saved) M.invalidate?.();
    finished = document.body.dataset.vzRoute === ROUTE ? mine : null; run = null;   // left: the next visit only counts again
    if (document.body.dataset.vzRoute === ROUTE) draw(); // the summary and a fresh count
  }
}

/* ---------- screen ---------- */
const host = () => document.body.dataset.vzRoute === ROUTE ? document.querySelector('[data-reana]') : null;
const card = (key, inner, label = '') => '<section class="ro-card" data-reana-card="' + key + '"' + (label ? ' aria-label="' + esc(label) + '"' : '') + '>' + inner + '</section>';
const head = (title, side = '') => '<header class="ro-head"><h2>' + esc(title) + '</h2>' + (side ? '<span>' + esc(side) + '</span>' : '') + '</header>';
const recRow = (m, text, attr) => '<li class="ro-rec" ' + attr + '="' + esc(m.id) + '"><strong>' + esc(M.label(m)) + '</strong><span>' + esc([shortDay(m), V.songTitle?.(m.songId) || '', text].filter(Boolean).join(' · ')) + '</span></li>';

function readyHtml(p) {
  // The chips split the number above it (what will run); the recordings this device cannot do have their own card.
  const runBy = k => p.runnable.filter(x => x.reason === k).length;
  const chips = '<p class="ro-chips">' + ['v1', 'detail'].filter(runBy).map(k => '<span class="ro-chip" data-reana-reason="' + k + '">' + esc(R.REASONS[k]) + ' · ' + runBy(k) + '개</span>').join('') + '</p>';
  const n = p.runnable.length;
  const summary = card('summary', head('다시 분석할 녹음') +
    '<p class="ro-count"><strong data-reana-count>' + n + '</strong>개' + (p.blocked.length ? '<small> · 할 수 없는 녹음 ' + p.blocked.length + '개 따로</small>' : '') + '</p>' + chips +
    (n ? '<p class="ro-eta" data-reana-eta>예상 시간 ' + esc(R.minutes(p.seconds)) + ' · 이 기기에서 하나씩 분석해요</p>' +
      '<button type="button" class="ro-primary" data-reana-start><i class="ph ph-arrows-clockwise" aria-hidden="true"></i>다시 분석 시작</button>' +
      '<p class="ro-note">분석 결과만 새로 바꿔요. 원본 소리 · 날짜 · 메모 · 곡 연결은 그대로예요.</p>'
      : '<p class="ro-note" data-reana-none>이 기기에서 지금 다시 분석할 수 있는 녹음이 없어요.</p>'));
  const why = card('why', head('왜 다시 분석하나요') +
    '<ul class="ro-rows">' + (p.byReason.v1 ? '<li class="ro-row"><span class="ro-main"><strong>이전 분석 (v1)</strong><span>음역 · 호흡 · 고음 · 파사지오와 새 분석과의 비교에 쓰지 않아요</span></span><b>' + p.byReason.v1 + '개</b></li>' : '') +
    (p.byReason.detail ? '<li class="ro-row"><span class="ro-main"><strong>세부 측정 없음</strong><span>프레이즈 · 음높이별 측정이 없어 일부 비교를 미뤄요</span></span><b>' + p.byReason.detail + '개</b></li>' : '') + '</ul>');
  const songRow = s => '<li class="ro-row" data-reana-song="' + esc(s.songId) + '"><span class="ro-main"><strong>' + esc(titleOf(s)) + '</strong><span>' +
    esc([s.v1 ? 'v1 ' + s.v1 : '', s.detail ? '세부 없음 ' + s.detail : '', s.blocked ? '할 수 없음 ' + s.blocked : ''].filter(Boolean).join(' · ')) + '</span></span><b>' + s.total + '개</b></li>';
  const first = p.bySong.slice(0, SONGS_SHOWN), rest = p.bySong.slice(SONGS_SHOWN);
  const songs = card('songs', head('곡별', p.bySong.length + '곡') + '<ul class="ro-rows">' + first.map(songRow).join('') + '</ul>' +
    (rest.length ? '<details class="ro-more" data-reana-more><summary class="ro-row"><span class="ro-main"><strong>곡 ' + rest.length + '개 더 보기</strong></span>' + chev + '</summary><ul class="ro-rows">' + rest.map(songRow).join('') + '</ul></details>' : ''));
  const blocked = p.blocked.length ? card('blocked', head('이 기기에서 할 수 없는 녹음', p.blocked.length + '개') +
    '<p class="ro-text">건너뛰고 나머지만 분석해요. 파일이 있는 기기나 클라우드에 올린 뒤 다시 하면 돼요.</p>' +
    '<ul class="ro-recs" data-reana-blocked>' + p.blocked.map(x => recRow(x.m, R.WHY[x.why], 'data-reana-blocked-id')).join('') + '</ul>') : '';
  const rule = '<p class="ro-rule" data-reana-rule>' + (practice() ? '곡 녹음과 연습 녹음(노래 연습실 · 트레이닝)을 셌어요.' : '곡 녹음만 셌어요. 성장 › 곡마다 자세히에서 연습 녹음 포함을 켜면 연습 녹음도 세요.') + '</p>';
  return summary + why + songs + blocked + rule;
}
const emptyHtml = () => card('empty', '<div class="ro-empty"><span class="ro-empty-icon" aria-hidden="true"><i class="ph ph-check-circle"></i></span>' +
  '<strong>다시 분석할 옛 분석이 없어요</strong><p>곡 녹음이 모두 지금 방식으로 분석돼 있어요.</p>' +
  '<a class="ro-secondary" href="#/growth-basis" data-reana-basis>분석 기준 보기</a></div>');
function runningHtml(r) {
  const at = Math.min(r.total, r.done + (r.current ? 1 : 0)) || 1, pct = Math.round(r.done / Math.max(1, r.total) * 100);
  return card('running', head('다시 분석하는 중') +
    '<p class="ro-progress" data-reana-progress role="status" aria-live="polite"><strong>' + at + ' / ' + r.total + '</strong>' +
      (r.current ? '<span data-reana-now>' + esc(M.label(r.current)) + '</span>' : '<span data-reana-now>' + (document.visibilityState === 'hidden' ? '화면이 다시 보이면 이어서 해요' : '다음 녹음 준비 중') + '</span>') + '</p>' +
    '<div class="ro-bar" aria-hidden="true"><i style="width:' + pct + '%"></i></div>' +
    '<p class="ro-tally" data-reana-tally>다시 분석 ' + r.saved + '개 · 실패 ' + r.failed.length + '개</p>' +
    '<button type="button" class="ro-secondary ro-block" data-reana-stop><i class="ph ph-stop" aria-hidden="true"></i>멈추기</button>' +
    '<p class="ro-note">이 화면을 켜 두세요. 멈추거나 나가도 이미 바꾼 결과는 남고, 나중에 이어서 할 수 있어요.</p>');
}
function doneHtml(r) {
  const left = r.total - r.done;
  return card('done', head(r.stopped ? '멈췄어요' : '다 했어요') +
    '<p class="ro-tally ro-tally-big" data-reana-done role="status">다시 분석 ' + r.saved + '개 · 실패 ' + r.failed.length + '개</p>' +
    (r.skipped ? '<p class="ro-note">' + r.skipped + '개는 그사이 이미 분석됐거나 지워져서 건너뛰었어요.</p>' : '') +
    (r.stopped && left ? '<p class="ro-note" data-reana-left>남은 ' + left + '개는 다시 분석 시작을 누르면 이어서 해요.</p>' : '') +
    (r.failed.length ? '<ul class="ro-recs" data-reana-failed>' + r.failed.map(x => recRow(x.m, x.text, 'data-reana-failed-id')).join('') + '</ul>' : '') +
    (r.saved ? '<p class="ro-note">성장 화면과 곡 분석은 새 결과로 다시 계산돼요.</p>' : ''));
}

let drawing = 0;
async function draw() {
  const el = host(); if (!el) return;
  if (run?.running) { el.dataset.reanaView = 'running'; el.innerHTML = runningHtml(run); bind(el); return; }
  const my = ++drawing;
  let items;
  try { items = await M.list(); } catch { items = M.cached?.() || []; }
  if (my !== drawing || el !== host() || run?.running) return;
  const p = planOf(items);
  const top = finished ? doneHtml(finished) : '';
  el.dataset.reanaView = p.total ? 'ready' : 'empty';
  el.innerHTML = (p.total ? '<p class="ro-lead">예전 방식으로 잰 분석이라 성장 비교에서 빠지는 녹음이에요. 다시 분석하면 비교에 들어가요.</p>' : '') + top + (p.total ? readyHtml(p) : emptyHtml());
  bind(el, p);
}
/** The running card: drawn once, then only its words and bar change (the 멈추기 button stays the same element). */
function paint() {
  const el = host(); if (!el || !run) return;
  const progress = el.querySelector('[data-reana-progress]');
  if (el.dataset.reanaView !== 'running' || !progress) { el.dataset.reanaView = 'running'; el.innerHTML = runningHtml(run); bind(el); return; }
  const fresh = document.createElement('div'); fresh.innerHTML = runningHtml(run);
  for (const sel of ['[data-reana-progress]', '.ro-bar', '[data-reana-tally]']) { const a = el.querySelector(sel), b = fresh.querySelector(sel); if (a && b && a.outerHTML !== b.outerHTML) a.replaceWith(b); }
}
function bind(el, p) {
  const start = el.querySelector('[data-reana-start]');
  if (start && p) start.onclick = async () => {
    if (run?.running) return;
    if (busyElsewhere()) { V.toast('다른 분석이 진행 중이에요. 끝난 뒤 다시 눌러 주세요.', 'error'); return; }
    const n = p.runnable.length;
    start.disabled = true;
    const ok = await V.confirm('옛 분석 다시 하기', '녹음 ' + n + '개의 분석 결과만 새로 바꿔요.\n' +
      '원본 소리, 날짜, 메모, 곡 연결은 그대로예요.\n' +
      '이전 결과는 클라우드 저장 이력에 남아요.\n' +
      '이 기기에서 분석해요. 끝날 때까지 이 화면을 켜 두세요. AI로 보내지 않고 비용도 없어요.\n' +
      '언제든 멈출 수 있고, 나중에 이어서 할 수 있어요.', {ok:'시작'});
    if (!ok || run?.running || !host()) { if (start.isConnected) start.disabled = false; return; }
    finished = null;
    go(p.runnable.map(x => x.m));
  };
  const stop = el.querySelector('[data-reana-stop]');
  if (stop) stop.onclick = () => { stop.disabled = true; run?.ctl.abort(); };
}

V.route(ROUTE, {title:'옛 분석 다시 하기', back:true, tab:'growth', noAutoRefresh:true,
  render:() => '<div class="ro" data-reana data-reana-view="loading">' + (V.loadingRows?.(3) || '<p class="muted" role="status">불러오는 중…</p>') + '</div>',
  mount() { draw(); },
  leave() { drawing++; finished = null; run?.ctl.abort(); }
});
// Back to the page after it was hidden: a waiting run goes on by itself (see visible); the count is fresh on each draw.

/** The row under 분석 기준's 이전 분석 count: "옛 분석 다시 하기 · n개 ›" (n = every outdated analysis, runnable or not);
 * nothing when there is none. items: the media list when the caller has it. Replaces its own earlier row in host. */
V.reanalyzeEntry = async (el, items) => {
  if (!el) return 0;
  if (!items) { try { items = await M.list(); } catch { items = M.cached?.() || []; } }
  if (!el.isConnected) return 0;
  let n = 0;
  try { n = planOf(items).total; } catch (error) { console.error(error); }
  el.querySelector(':scope > [data-reana-entry]')?.remove();
  if (!n) return 0;
  el.insertAdjacentHTML('beforeend', '<a class="ro-entry" href="' + HREF + '" data-reana-entry><span class="ro-entry-main"><strong>옛 분석 다시 하기</strong> <span>· <b data-reana-entry-count>' + n + '</b>개</span></span>' + chev + '</a>');
  return n;
};
})();
