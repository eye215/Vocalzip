/* 성장 › 리포트 (#/growth-report; it was the 기록 tab, before that 연구소) — the screen behind the 리포트 pill of 성장's
 * header (성장 구조 정리, 2026-11-29, design GrowReport). One card per kind of report, each row saying what is there now:
 *   월간 리포트   this month (진행 중, kept by itself when it ends) and the months 월별 리포트 kept (monthlyGrowthReports),
 *                newest first, then 전체 — each opens that period's report (#/growth-report/month/<YYYY-MM> · /all,
 *                app/growth-month.js)
 *   AI 종합       전체 리포트's AI 종합 (app/overall-growth-ui.js): the button opens 전체 리포트 and presses its own button,
 *                which says what is sent before anything goes (보내기 · 취소)
 *   주간 요약     이번 주 · 지난주 (#/growth-report/week/<monday>; ‹ › there for the weeks before)
 *   깊이 보기     녹음 하나 분석 · 발성 정밀 측정 · 발성 정밀 리포트 · 소리 길 흔적 (시험판) · MR로 다시 분석 · 저장한 비교
 *                리포트 (#/lab-reports)
 *   기준          분석 기준·뺀 것 (#/growth-basis) · 귀와 숫자 표 (#/growth-ear) · 연습 시간 자세히 (#/practice-stats)
 * An address with a period (#/growth-report/<week|month|all>/…) is that period's report (VZ.growthPeriodPage).
 * Read-only apart from 월별 리포트's own monthly archive (as opening its report always did): every count is worked out
 * on each draw from what is already kept (the library, the 정밀 측정 and 소리 길 stores of this device). */
(() => {
'use strict';
const V = window.VZ, M = V?.media;
if (!V || !M || !V.growthTabs) return;
const e = V.esc;
const gone = (list, id) => (V.db.deleted?.[list] || []).includes(id);
const owner = () => window.vzipCloudUserId?.() || window.VzipAccountScope?.owner || 'local';
const practice = () => !!V.growthSong?.practice?.();
const dayOf = m => window.VzipGrowthDataset?.dateOf(m) ?? M.dateOf(m);
const shortDate = d => d ? V.dateLabel(d).replace(/ \(.*$/, '') : '';
const todayOf = () => window.VzipGrowthDataset?.koreaDay?.(Date.now()) || V.today();
const NONE = '아직 없음';
let request = 0, view = null;   // view: {host, items, results (정밀 측정: undefined reading · null none · list), paths}

/* ---------- the rows ---------- */
// [key, name, static word before the state ('' none), href ('' = a button), shown()]
const DEEP = [
  ['take', '녹음 하나 분석', '', '', () => true],
  ['precision', '발성 정밀 측정', '', '#/precision-measurement', () => !!V.precisionMeasurement],
  ['precision-report', '발성 정밀 리포트', '', '#/precision-report', () => !!window.VzipPrecisionReport],
  ['voice-path', '소리 길 흔적', '시험판', '#/voice-path', () => !!window.VzipVoicePath],
  ['mr', 'MR로 다시 분석', '', '', () => !!V.mrReanalyze],
  ['reports', '저장한 비교 리포트', '', '#/lab-reports', () => true]
];
const BASIS = [
  ['basis', '분석 기준', '', '#/growth-basis', () => !!window.VzipGrowthChangesUI?.lab, '왜 뺐는지'],
  ['ear', '귀와 숫자 표', '', '#/growth-ear', () => !!window.VzipGrowthChangesUI?.lab && !!window.VzipEarAgreement],
  ['practice-stats', '연습 시간 자세히', '곡 · 기본기 · 녹음한 길이', '#/practice-stats', () => true]
];
const mrSongs = () => V.songsNewest().filter(s => V.mrReanalyze?.has(s));
/** What each row has now: {key: [text, has something]}; '' while a store is still being read. */
function states(v) {
  const out = {}, items = v.items, lab = window.VzipGrowthChangesUI?.lab;
  const n = (count, unit, none = NONE) => count ? [unit.replace('#', count), true] : [none, false];
  out['voice-path'] = v.paths == null ? ['', false] : n(v.paths, '결과 #개');
  const p = (() => { try { return V.precisionMeasurement?.summary?.()?.progress || null; } catch { return null; } })();
  out.precision = p ? ['과제 ' + p.complete + '/' + p.total + ' 완료', p.complete > 0] : [NONE, false];
  out['precision-report'] = v.results === undefined ? ['', false] : n((v.results || []).length, '결과 #개');
  out.mr = n(mrSongs().length, 'MR 있는 곡 #개', 'MR 올린 곡 없음');
  out.reports = n((V.db.comparisonReports || []).filter(r => r.kind !== 'listen-verdict' && !gone('comparisonReports', r.id)).length, '저장 #개');
  if (!items) { out.take = out.ear = out.basis = ['', false]; return out; }
  let analysed = 0;
  try { analysed = V.growthDataset(items).rows.filter(r => !r.deleted && r.analysed).length; } catch (error) { console.error(error); }
  out.take = n(analysed, '분석한 녹음 #개');
  const c = lab ? lab.counts(items, Array.isArray(v.results) ? v.results : null, {practice:practice()}) : null;
  out.ear = c ? n(c.verdicts, '평가 #개') : ['', false];
  out.basis = c ? n(c.excluded + c.earExcluded, '뺀 것 #개', '뺀 것 없음') : ['', false];
  return out;
}
const chev = '<svg class="gr-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 6l6 6-6 6"/></svg>';
const stateSpan = (key, [text, on]) => '<span class="gr-state" data-lab-state="' + key + '" data-state="' + (on ? 'ok' : 'none') + '"' + (text ? '' : ' hidden') + '>' + e(text) + '</span>';
function toolRow([key, title, word, href, , after = ''], st) {
  const sub = (word ? '<span>' + e(word) + '</span>' : '') + (st ? (word ? '<span class="gr-dot" aria-hidden="true"> · </span>' : '') + stateSpan(key, st) : '') + (after ? '<span> · ' + e(after) + '</span>' : '');
  const inner = '<span class="gr-main gr-inline"><strong>' + e(title) + '</strong><span class="gr-sub">' + sub + '</span></span>' + chev;
  return href ? '<a class="gr-row" href="' + href + '" data-lab-tool="' + key + '">' + inner + '</a>' : '<button type="button" class="gr-row" data-lab-tool="' + key + '">' + inner + '</button>';
}
const card = (key, title, body, side = '', label = '') => '<section class="gr-card" data-gr-card="' + key + '"' + (title ? ' aria-labelledby="gr-' + key + '"' : ' aria-label="' + e(label) + '"') + '>' +
  (title ? '<header class="gr-head"><h2 id="gr-' + key + '">' + e(title) + '</h2>' + (side ? '<span>' + e(side) + '</span>' : '') + '</header>' : '') + body + '</section>';
const monthName = key => (key.slice(0, 4) !== todayOf().slice(0, 4) ? key.slice(0, 4) + '년 ' : '') + Number(key.slice(5, 7)) + '월';
const lastDay = key => { const [y, m] = key.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
/** 월간 리포트: this month (진행 중), the months 월별 리포트 kept, newest first, then 전체. */
function monthsHtml() {
  const now = todayOf().slice(0, 7);
  const saved = (V.db.monthlyGrowthReports || []).filter(r => /^\d{4}-\d{2}$/.test(r?.month || '') && r.month !== now && !gone('monthlyGrowthReports', r.id))
    .slice().sort((a, b) => b.month.localeCompare(a.month));
  const row = (key, sub, chip = '') => '<a class="gr-row" href="#/growth-report/month/' + key + '" data-gr-month="' + key + '"><span class="gr-main gr-inline"><strong>' + e(monthName(key)) + '</strong>' + chip +
    '<span class="gr-sub">' + e(sub) + '</span></span>' + chev + '</a>';
  const savedRow = r => {
    const better = (r.metrics || []).filter(x => x.comparison?.state === 'better').length, worse = (r.metrics || []).filter(x => x.comparison?.state === 'worse').length;
    return row(r.month, ['녹음 ' + (r.recordingCount ?? r.analysisCount ?? 0), better ? '좋아짐 ' + better : '', worse ? '아쉬움 ' + worse : '', !better && !worse ? '비교 전' : ''].filter(Boolean).join(' · '));
  };
  const SHOW = 5, more = saved.slice(SHOW);
  return row(now, Number(now.slice(5, 7)) + '월 ' + lastDay(now) + '일까지 · 끝나면 자동 보관', '<span class="gr-chip">진행 중</span>') + saved.slice(0, SHOW).map(savedRow).join('') +
    (more.length ? '<details class="gr-more" data-gr-more><summary class="gr-row"><span class="gr-main"><strong>지난 리포트 ' + more.length + '개 더</strong></span>' + chev + '</summary>' + more.map(savedRow).join('') + '</details>' : '') +
    '<a class="gr-row" href="#/growth-report/all" data-gr-all><span class="gr-main gr-inline"><strong>전체</strong><span class="gr-sub">처음부터 지금까지 · 음역 흐름</span></span>' + chev + '</a>';
}
function aiHtml() {
  const found = (V.db.overallAiReports || []).find(x => x.id === 'overall-ai:all');
  const last = found?.createdDate ? '마지막: ' + Number(found.createdDate.slice(5, 7)) + '월 ' + Number(found.createdDate.slice(8, 10)) + '일' : '아직 받은 적 없어요';
  return '<p class="gr-text">지표 요약과 청취 기록만 보내요. 녹음 파일은 보내지 않아요. 보내기 전에 무엇을 보내는지 먼저 보여 드려요.</p>' +
    '<div class="gr-ai"><a class="gr-ai-btn" href="#/growth-report/all?ai=1" data-gr-ai>AI 종합 받기</a><span class="gr-sub" data-gr-ai-last>' + e(last) + '</span></div>';
}
/** 주간 요약: 이번 주 and 지난주, with their recordings once the list is read. */
function weeksHtml(v) {
  const GM = window.VzipGrowthMonth;
  if (!GM) return '';
  const now = GM.period('week', todayOf()), last = GM.period('week', new Date(Date.parse(now.from + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10));
  const md = d => Number(d.slice(5, 7)) + '/' + Number(d.slice(8, 10));
  const count = p => { if (!v.items) return ''; try { return ' · 녹음 ' + GM.done(V.db, v.items, {from:p.from, to:p.to, prev:null, today:todayOf()}).recordings; } catch { return ''; } };
  return [[now, '이번 주'], [last, '지난주']].map(([p, name]) => '<a class="gr-row" href="#/growth-report/week/' + p.from + '" data-gr-week="' + p.from + '"><span class="gr-main gr-inline"><strong>' + name + '</strong><span class="gr-sub">' +
    md(p.from) + '–' + md(p.to) + '<span data-gr-week-n>' + e(count(p)) + '</span></span></span>' + chev + '</a>').join('');
}
function html(v) {
  const st = states(v), rows = (list, st) => list.filter(r => r[4]()).map(r => toolRow(r, r[0] in st ? st[r[0]] : null)).join('');
  return card('months', '월간 리포트', monthsHtml(), '자동 보관') +
    (window.VzipOverallGrowthUI ? card('ai', 'AI 종합', aiHtml()) : '') +
    card('weeks', '주간 요약', weeksHtml(v)) +
    '<h2 class="gr-label" id="gr-deep-title">깊이 보기</h2><section class="gr-card" data-gr-card="deep" data-lab-group="deep" aria-labelledby="gr-deep-title" data-lab-tools>' + rows(DEEP, st) + '</section>' +
    '<section class="gr-card" data-gr-card="basis" data-lab-group="records" aria-label="분석 기준과 연습 시간" data-lab-tools>' + rows(BASIS, st) + '</section>' +
    '<p class="small muted growth-disclaimer">수치는 음성 측정에 기반한 참고 정보예요. 발성 건강을 진단하지 않아요.</p>';
}
/** Only the state words change after the first draw, so a row never moves under a finger. */
function paintStates(v) {
  const st = states(v);
  v.host.querySelectorAll('[data-lab-state]').forEach(chip => {
    const [text, on] = st[chip.dataset.labState] || ['', false];
    if (chip.textContent !== text) chip.textContent = text;
    chip.dataset.state = on ? 'ok' : 'none'; chip.hidden = !text;
    const dot = chip.previousElementSibling;
    if (dot?.classList.contains('gr-dot')) dot.hidden = !text;
  });
  const weeks = v.host.querySelector('[data-gr-card="weeks"]');
  if (weeks) weeks.innerHTML = '<header class="gr-head"><h2 id="gr-weeks">주간 요약</h2></header>' + weeksHtml(v);
  const months = v.host.querySelector('[data-gr-card="months"]');
  if (months) months.innerHTML = '<header class="gr-head"><h2 id="gr-months">월간 리포트</h2><span>자동 보관</span></header>' + monthsHtml();
  const ai = v.host.querySelector('[data-gr-ai-last]'), fresh = document.createElement('div');
  if (ai) { fresh.innerHTML = aiHtml(); ai.replaceWith(fresh.querySelector('[data-gr-ai-last]')); }
}

/* ---------- MR로 다시 분석: choose a song that has an MR file ---------- */
function openMr() {
  const songs = mrSongs();
  if (V.mrReanalyze.running()) { V.toast('다른 분석이 진행 중이에요. 끝난 뒤 다시 눌러 주세요.', 'error'); return; }
  if (!songs.length) {
    V.sheet({title:'MR로 다시 분석', variant:'compact',
      body:'<p class="growth-lab-sheet-note" data-lab-mr-empty>MR 파일을 올린 곡이 아직 없어요. 내 곡에서 곡을 열고 레퍼런스에 MR 파일을 올리면, 그 곡 녹음을 반주를 빼고 다시 잴 수 있어요. 유튜브 MR은 쓸 수 없어요.</p>',
      foot:'<a class="btn block" href="#/songs" data-lab-mr-songs>내 곡으로 가기</a>'});
    return;
  }
  V.menu({title:'어느 곡을 다시 잴까요?', body:'<div class="vz-choice-list growth-song-choices">' + songs.map(s =>
    '<button type="button" class="vz-choice" data-lab-mr-song="' + e(s.id) + '"><span class="growth-song-choice"><strong>' + e(s.title) + '</strong><small>MR 파일이 있어요</small></span></button>').join('') + '</div>',
    onMount:(el, close) => el.querySelectorAll('[data-lab-mr-song]').forEach(b => b.onclick = () => {
      const song = V.song(b.dataset.labMrSong); close();
      // The same sheet 곡 분석 opens; a saved result redraws the 성장 screens ('vzip:analysis-saved').
      if (song) V.mrReanalyze.open(song, {onClose:() => { const now = here(); if (now) paintStates(now); }});
    })});
}

/* ---------- 녹음 하나 분석: choose one recording ---------- */
const PICK_SHOWN = 30;
async function openTake() {
  let items = view?.items;
  if (!items) { try { items = await M.list(); } catch { items = M.cached(); } }
  const ds = V.growthDataset(items), rows = ds.rows.filter(r => !r.deleted);
  if (!rows.length) {
    V.sheet({title:'녹음 하나 분석', variant:'compact', body:'<p class="growth-lab-sheet-note" data-lab-take-empty>아직 녹음이 없어요. 녹음하거나 가져온 뒤에 여기에서 골라 볼 수 있어요.</p>',
      foot:'<a class="btn block" href="#/record">녹음하러 가기</a>'});
    return;
  }
  const line = r => [r.songId && V.song(r.songId) ? V.songTitle(r.songId) : '곡 미지정', shortDate(dayOf(r.m))].filter(Boolean).join(' · ');
  const item = r => '<a class="item" href="#/analysis/' + encodeURIComponent(r.id) + '" data-lab-take="' + e(r.id) + '" data-find="' + e((M.label(r.m) + ' ' + line(r)).toLowerCase()) + '"><i class="ph ph-waveform" aria-hidden="true"></i>' +
    '<span class="item-main"><span class="growth-hub-title"><span class="item-title">' + e(M.label(r.m)) + '</span><span class="growth-hub-chip" data-state="' + (r.analysed ? 'ok' : 'none') + '">' + (r.analysed ? '분석함' : '분석 전') + '</span></span>' +
    '<span class="item-sub">' + e(line(r)) + '</span></span>' + chev + '</a>';
  V.sheet({title:'녹음 하나 분석',
    body:'<div class="growth-lab-pick" data-lab-pick><p class="growth-lab-sheet-note">녹음을 하나 고르면 그 녹음의 음높이 곡선과 측정값을 보여 드려요. 이 기기 안에서 분석해요.</p>' +
      '<div class="search growth-hub-search"><i class="ph ph-magnifying-glass" aria-hidden="true"></i><input type="search" data-q data-lab-take-q placeholder="녹음 이름이나 곡 제목" aria-label="녹음 검색"></div>' +
      '<div class="list icons growth-hub-list" data-lab-takes>' + rows.map(item).join('') + '</div>' +
      '<p class="growth-hub-note" data-lab-take-none hidden>그 이름의 녹음이 없어요.</p>' +
      '<button type="button" class="btn secondary block" data-lab-take-more hidden></button></div>',
    onMount:el => {
      const q = el.querySelector('[data-lab-take-q]'), all = [...el.querySelectorAll('[data-lab-take]')], more = el.querySelector('[data-lab-take-more]');
      let limit = PICK_SHOWN;
      const filter = () => {
        const word = q.value.trim().toLowerCase(), hits = all.filter(a => !word || a.dataset.find.includes(word));
        all.forEach(a => { a.hidden = true; });
        hits.slice(0, limit).forEach(a => { a.hidden = false; });
        el.querySelector('[data-lab-take-none]').hidden = hits.length > 0;
        more.hidden = hits.length <= limit; more.textContent = '녹음 ' + (hits.length - limit) + '개 더 보기';
      };
      q.oninput = () => { limit = PICK_SHOWN; filter(); };
      more.onclick = () => { limit += PICK_SHOWN; filter(); };
      filter();
    }});
}

/* ---------- the screen ---------- */
/** The 발성 정밀 측정 results of this account (its own device store, read-only): a list, or null when there is none. */
async function readPrecision() {
  if (!window.VzipPrecisionStore) return null;
  try { return (await window.VzipPrecisionStore.list(owner())).map(r => r.result).filter(Boolean); } catch { return null; }
}
function bind(v) {
  v.host.querySelector('button[data-lab-tool="mr"]')?.addEventListener('click', openMr);
  v.host.querySelector('button[data-lab-tool="take"]')?.addEventListener('click', openTake);
}
async function mount(host) {
  const my = ++request, cached = M.cached?.() || [];
  const v = view = {host, items:cached.length ? cached : null, results:window.VzipPrecisionStore ? undefined : null, paths:V.voicePathCache ? null : 0};
  host.innerHTML = html(v); bind(v);
  const alive = () => my === request && host.isConnected;
  const [items, results, paths] = await Promise.all([
    M.list().catch(() => cached),
    readPrecision(),
    V.voicePathCache?.ids ? V.voicePathCache.ids().then(ids => ids.length).catch(() => 0) : 0
  ]);
  if (!alive()) return;
  Object.assign(v, {items, results, paths});
  // 월별 리포트 keeps the months that ended by itself when 성장 opens (app/monthly-growth.js), so the list is complete.
  try { V.growthReport?.archive?.(items); } catch (error) { console.error(error); }
  paintStates(v);
}
const here = () => document.body.dataset.vzRoute === 'growth-report' && view?.host?.isConnected ? view : null;
const P = () => V.growthPeriodPage;
const periodOf = r => P()?.ask?.(r) || null;
V.route('growth-report', {title:r => periodOf(r) ? P().title(r) : '리포트', back:true, tab:'growth', noAutoRefresh:true,
  render:r => periodOf(r) ? P().render(r) : '<div class="gr" data-growth-report></div>',
  mount(main, r) {
    // An address with a period is that period's report (app/growth-month.js); anything else after the name is the list.
    if (periodOf(r)) { view = null; P().mount(main, r); return; }
    if (r?.params?.length) { location.replace('#/growth-report'); return; }
    mount(main.querySelector('[data-growth-report]'));
  },
  leave() { request++; P()?.leave?.(); }
});
// The 기록 tab became this screen (성장 구조 정리): its address leads here (replaced).
V.route('growth-lab', {title:'리포트', tab:'growth', render:() => '', mount() { location.replace('#/growth-report'); }});
// A report saved, a recording analysed or re-sorted while the screen is open: the state words follow.
window.addEventListener('vzip:data-changed', () => { const v = here(); if (v) paintStates(v); });
for (const name of ['vzip:v6-media', 'vzip:analysis-saved', 'vzip:listen-verdicts']) window.addEventListener(name, async () => {
  const v = here();
  if (!v) return;
  const my = request;
  try { v.items = await M.list(); } catch {}
  if (my === request && v.host.isConnected) paintStates(v);
});

/* ---------- 귀와 숫자 표 전체 · 분석 기준·뺀 것 목록: the folded parts of 달라진 것, opened on their own page ---------- */
const ruleLine = () => '<p class="growth-lab-rule" data-lab-rule>' + (practice()
  ? '지금까지의 모든 기간 · 노래 연습실·트레이닝 연습 녹음도 넣어 셌어요. 성장 › 지표 › 곡마다 자세히의 연습 녹음 포함을 끄면 곡 녹음만 세요.'
  : '지금까지의 모든 기간 · 곡 녹음만 셌어요. 성장 › 지표 › 곡마다 자세히에서 연습 녹음 포함을 켜면 연습 녹음도 넣어 세요.') + '</p>';
async function page(host, draw) {
  const my = ++request;
  host.innerHTML = (window.VZ.loadingRows?.() ?? '<p class="muted" role="status">불러오는 중…</p>');
  let items;
  try { items = await M.list(); } catch { items = M.cached?.() || []; }
  const results = await readPrecision();
  if (my !== request || !host.isConnected) return;
  host.innerHTML = draw(items, results);
  host.querySelectorAll('details.gc-more').forEach(d => { d.open = true; });   // 표 전체: what was left out is shown, not folded
  window.VzipGrowthChangesUI?.lab?.bind(host);
  V.reanalyzeEntry?.(host.querySelector('[data-lab-basis]'), items);   // 분석 기준: 옛 분석 다시 하기 · n개 (app/reanalyze-old.js)
}
const subPage = (name, title, draw) => {
  const again = () => { const host = document.body.dataset.vzRoute === name && document.querySelector('[data-growth-lab-page]'); if (host) page(host, draw); };
  V.route(name, {title, back:true, tab:'growth', noAutoRefresh:true,
    render:() => '<div class="growth-hub growth-lab-page" data-growth-lab-page="' + name + '"></div>',
    mount(main) { page(main.querySelector('[data-growth-lab-page]'), draw); },
    leave() { request++; }
  });
  for (const ev of ['vzip:analysis-saved', 'vzip:listen-verdicts']) window.addEventListener(ev, again);
};
subPage('growth-ear', '귀와 숫자', items => {
  const lab = window.VzipGrowthChangesUI?.lab;
  return '<p class="growth-lab-lead">두 녹음을 가리고 들어 보고 남긴 평가와, 그 두 녹음의 숫자가 같은 쪽으로 움직였는지 세어 본 표예요.</p>' + ruleLine() +
    (lab?.earHtml(items, {practice:practice()}) || '<p class="growth-hub-note">귀와 숫자 표를 만들지 못했어요.</p>') +
    '<a class="btn secondary block" href="#/vocal-analysis" data-lab-ear-songs>곡에서 들어 보고 평가 남기기</a>';
});
subPage('growth-basis', '분석 기준·뺀 것', (items, results) => {
  const lab = window.VzipGrowthChangesUI?.lab, evidence = window.VzipOverallGrowthUI?.evidenceHtml;
  let basis = '';
  try { const report = V.growthOverallFor ? V.growthOverallFor(items, {practice:practice()}) : V.growthModel?.(items)?.overall; if (report && evidence) basis = evidence(report); } catch (error) { console.error(error); }
  const c = lab?.counts(items, results, {practice:practice()});
  return '<p class="growth-lab-lead">성장 화면이 무엇을 세고, 무엇을 왜 비교에서 뺐는지 한곳에 모았어요. 뺀 것도 기록은 그대로 있어요.</p>' + ruleLine() +
    '<div data-lab-basis>' + (basis || '<p class="growth-hub-note">분석 기준을 만들지 못했어요.</p>') + '</div>' +
    '<section class="growth-panel growth-lab-excluded" data-lab-excluded aria-labelledby="growth-lab-excluded-title"><h2 id="growth-lab-excluded-title">비교할 수 없어 뺀 것 <small>' + (c ? c.excluded + '개' : '') + '</small></h2>' +
    '<p class="small muted">같은 곡·같은 과제라도 잰 방법이나 분석 버전이 다르거나 견줄 다른 날 녹음이 없으면 비교에서 빼요.</p>' +
    (lab?.excludedHtml(items, results, {practice:practice()}) || '') + '</section>' +
    (c?.earExcluded ? '<a class="btn secondary block" href="#/growth-ear" data-lab-basis-ear>귀와 숫자에서 뺀 평가 ' + c.earExcluded + '개 보기</a>' : '');
});
})();
