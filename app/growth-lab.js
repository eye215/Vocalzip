/* 성장 › 리포트 (#/growth-report; it was the 기록 tab, before that 연구소) — the screen behind the 리포트 pill of 성장's
 * header (성장 구조 정리 2026-11-29, design GrowReport; 성장 하위 화면 합치기 2026-11-29). Cards, each row saying what is
 * there now:
 *   기간 리포트   주 · 월 · 전체 — each opens the ONE 기간 리포트 page on that tab (#/growth-report/week/<monday> ·
 *                /month/<YYYY-MM> · /all, app/growth-month.js), where ‹ › steps to earlier periods
 *   AI 종합       전체 리포트's AI 종합 (app/overall-growth-ui.js): the button opens 전체 and presses its own button, which
 *                says what is sent before anything goes (보내기 · 취소)
 *   더 보기       보관함 (#/lab-reports: the months 월별 리포트 kept and the saved 비교 리포트, app/vocal-lab.js) · 발성 정밀
 *                측정 · 분석 기준 (#/growth-basis) · 연습 시간 (#/practice-stats, with what each period held)
 * Left here before: 녹음 하나 분석 (→ a recording's own screen), 소리 길 흔적 (→ 단계 › 소리 길), 귀와 숫자 (→ 듣고 고르기),
 * 발성 정밀 리포트 and MR로 다시 분석 (→ 곡 분석 › 깊이 보기; 발성 정밀 측정's results link the report too).
 * An address with a period (#/growth-report/<week|month|all>/…) is that period's report (VZ.growthPeriodPage).
 * Read-only apart from 월별 리포트's own monthly archive (as opening its report always did): every count is worked out
 * on each draw from what is already kept. */
(() => {
'use strict';
const V = window.VZ, M = V?.media;
if (!V || !M || !V.growthTabs) return;
const e = V.esc;
const gone = (list, id) => (V.db.deleted?.[list] || []).includes(id);
const owner = () => window.vzipCloudUserId?.() || window.VzipAccountScope?.owner || 'local';
const practice = () => !!V.growthSong?.practice?.();
const todayOf = () => V.today(); // the person's time zone (app/local-day.js)
const NONE = '아직 없음';
let request = 0, view = null;   // view: {host, items, results (정밀 측정: undefined reading · null none · list)}

/* ---------- the rows ---------- */
// [key, name, static word before the state ('' none), href, shown(), word after]
const TOOLS = [
  ['reports', '보관함', '', '#/lab-reports', () => true],
  ['precision', '발성 정밀 측정', '', '#/precision-measurement', () => !!V.precisionMeasurement],
  ['basis', '분석 기준', '', '#/growth-basis', () => !!window.VzipGrowthChangesUI?.lab, '왜 뺐는지'],
  ['practice-stats', '연습 시간', '곡 · 기본기 · 녹음 · 레슨', '#/practice-stats', () => true]
];
/** The saved reports 보관함 lists: the months 월별 리포트 kept and the saved comparison reports (들어 본 평가 are not). */
const savedCounts = () => ({month:(V.db.monthlyGrowthReports || []).filter(r => /^\d{4}-\d{2}$/.test(r?.month || '') && !gone('monthlyGrowthReports', r.id)).length,
  compare:(V.db.comparisonReports || []).filter(r => r.kind !== 'listen-verdict' && !gone('comparisonReports', r.id)).length});
/** What each row has now: {key: [text, has something]}; '' while a store is still being read. */
function states(v) {
  const out = {}, items = v.items, lab = window.VzipGrowthChangesUI?.lab;
  const n = (count, unit, none = NONE) => count ? [unit.replace('#', count), true] : [none, false];
  const p = (() => { try { return V.precisionMeasurement?.summary?.()?.progress || null; } catch { return null; } })();
  out.precision = p ? ['연습 ' + p.complete + '/' + p.total + ' 완료', p.complete > 0] : [NONE, false];
  const c = savedCounts();
  out.reports = c.month + c.compare ? [['월간 ' + c.month, '비교 ' + c.compare].join(' · '), true] : [NONE, false];
  if (!items) { out.basis = ['', false]; return out; }
  const k = lab ? lab.counts(items, Array.isArray(v.results) ? v.results : null, {practice:practice()}) : null;
  out.basis = k ? n(k.excluded + k.earExcluded, '뺀 것 #개', '뺀 것 없음') : ['', false];
  return out;
}
const chev = '<svg class="gr-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 6l6 6-6 6"/></svg>';
const stateSpan = (key, [text, on]) => '<span class="gr-state" data-lab-state="' + key + '" data-state="' + (on ? 'ok' : 'none') + '"' + (text ? '' : ' hidden') + '>' + e(text) + '</span>';
function toolRow([key, title, word, href, , after = ''], st) {
  const sub = (word ? '<span>' + e(word) + '</span>' : '') + (st ? (word ? '<span class="gr-dot" aria-hidden="true"> · </span>' : '') + stateSpan(key, st) : '') + (after ? '<span> · ' + e(after) + '</span>' : '');
  return '<a class="gr-row" href="' + href + '" data-lab-tool="' + key + '"><span class="gr-main gr-inline"><strong>' + e(title) + '</strong><span class="gr-sub">' + sub + '</span></span>' + chev + '</a>';
}
const card = (key, title, body, side = '', label = '') => '<section class="gr-card" data-gr-card="' + key + '"' + (title ? ' aria-labelledby="gr-' + key + '"' : ' aria-label="' + e(label) + '"') + '>' +
  (title ? '<header class="gr-head"><h2 id="gr-' + key + '">' + e(title) + '</h2>' + (side ? '<span>' + e(side) + '</span>' : '') + '</header>' : '') + body + '</section>';
const lastDay = key => { const [y, m] = key.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
/** 기간 리포트: 주 (이번 주, with its recordings once the list is read) · 월 (this month, 진행 중) · 전체. */
function periodsHtml(v) {
  const GM = window.VzipGrowthMonth, now = todayOf().slice(0, 7);
  const md = d => Number(d.slice(5, 7)) + '/' + Number(d.slice(8, 10));
  const row = (attr, href, name, sub, chip = '') => '<a class="gr-row" href="' + href + '" ' + attr + '><span class="gr-main gr-inline"><strong>' + e(name) + '</strong>' + chip + '<span class="gr-sub">' + sub + '</span></span>' + chev + '</a>';
  let week = '';
  if (GM) {
    const p = GM.period('week', todayOf());
    let count = '';
    if (v.items) try { count = ' · 녹음 ' + GM.done(V.db, v.items, {from:p.from, to:p.to, prev:null, today:todayOf()}).recordings; } catch {}
    week = row('data-gr-week="' + p.from + '"', '#/growth-report/week/' + p.from, '주', '이번 주 ' + md(p.from) + '–' + md(p.to) + '<span data-gr-week-n>' + e(count) + '</span>');
  }
  return week + row('data-gr-month="' + now + '"', '#/growth-report/month/' + now, '월', e(Number(now.slice(5, 7)) + '월 ' + lastDay(now) + '일까지 · 끝나면 보관함에 자동 보관'), '<span class="gr-chip">진행 중</span>') +
    row('data-gr-all', '#/growth-report/all', '전체', '처음부터 지금까지 · 음역 흐름');
}
/** 한 해 돌아보기 (app/year-review.js): the year's numbers and my own lines, one row. */
function yearHtml() {
  if (!V.yearReviewYear) return '';
  const y = V.yearReviewYear(), saved = window.VzipJournal?.yearReview?.(V.db, y);
  return card('year', '', '<a class="gr-row" href="#/year-review/' + y + '" data-gr-year="' + y + '"><span class="gr-main gr-inline"><strong>' + y + ' 돌아보기</strong><span class="gr-sub">연습 시간 · 무대 · 레슨 · 녹음 · 성장 · 내년 계획' + (saved ? ' · 쓴 내용 있음' : '') + '</span></span>' + chev + '</a>', '', y + ' 돌아보기');
}
function aiHtml() {
  const found = (V.db.overallAiReports || []).find(x => x.id === 'overall-ai:all');
  const last = found?.createdDate ? '마지막: ' + Number(found.createdDate.slice(5, 7)) + '월 ' + Number(found.createdDate.slice(8, 10)) + '일' : '아직 받은 적 없어요';
  return '<p class="gr-text">지표 요약과 청취 기록만 보내요. 녹음 파일은 보내지 않아요. 보내기 전에 무엇을 보내는지 먼저 보여 드려요.</p>' +
    '<div class="gr-ai"><a class="gr-ai-btn" href="#/growth-report/all?ai=1" data-gr-ai>AI 전체 종합 받기</a><span class="gr-sub" data-gr-ai-last>' + e(last) + '</span></div>';
}
function html(v) {
  const st = states(v);
  return card('periods', '기간 리포트', periodsHtml(v), '주 · 월 · 전체') + yearHtml() +
    (window.VzipOverallGrowthUI ? card('ai', 'AI 전체 종합', aiHtml()) : '') +
    '<section class="gr-card" data-gr-card="tools" data-lab-tools aria-label="보관함과 기준">' + TOOLS.filter(r => r[4]()).map(r => toolRow(r, r[0] in st ? st[r[0]] : null)).join('') + '</section>' +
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
  const periods = v.host.querySelector('[data-gr-card="periods"]');
  if (periods) periods.innerHTML = '<header class="gr-head"><h2 id="gr-periods">기간 리포트</h2><span>주 · 월 · 전체</span></header>' + periodsHtml(v);
  const ai = v.host.querySelector('[data-gr-ai-last]'), fresh = document.createElement('div');
  if (ai) { fresh.innerHTML = aiHtml(); ai.replaceWith(fresh.querySelector('[data-gr-ai-last]')); }
}

/* ---------- the screen ---------- */
/** The 발성 정밀 측정 results of this account (its own device store, read-only): a list, or null when there is none. */
async function readPrecision() {
  if (!window.VzipPrecisionStore) return null;
  try { return (await window.VzipPrecisionStore.list(owner())).map(r => r.result).filter(Boolean); } catch { return null; }
}
async function mount(host) {
  const my = ++request, cached = M.cached?.() || [];
  const v = view = {host, items:cached.length ? cached : null, results:window.VzipPrecisionStore ? undefined : null};
  host.innerHTML = html(v);
  const alive = () => my === request && host.isConnected;
  const [items, results] = await Promise.all([M.list().catch(() => cached), readPrecision()]);
  if (!alive()) return;
  Object.assign(v, {items, results});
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

/* ---------- 분석 기준·뺀 것 (#/growth-basis): reached from 지표's footnote and 리포트 ---------- */
const ruleLine = () => '<p class="growth-lab-rule" data-lab-rule>' + (practice()
  ? '지금까지의 모든 기간 · 연습실·트레이닝 연습 녹음도 넣어 셌어요. 성장 › 지표 › 어느 곡에서 변했나의 연습 녹음 포함을 끄면 곡 녹음만 세요.'
  : '지금까지의 모든 기간 · 곡 녹음만 셌어요. 성장 › 지표 › 어느 곡에서 변했나에서 연습 녹음 포함을 켜면 연습 녹음도 넣어 세요.') + '</p>';
const fold = body => '<details class="gl-more" data-gl-more><summary><span>자세히</span><i class="ph ph-caret-down" aria-hidden="true"></i></summary>' + body + '</details>';
/** 전체 리포트's 분석 기준 card, lighter: no eyebrow, its long paragraph folded under 자세히. */
const lighter = html => html.replace(/<p class="growth-eyebrow">[^<]*<\/p>/, '').replace(/(<p class="small muted">[^<]*<\/p>)(<\/section>)$/, (_, p, end) => fold(p) + end);
async function page(host, draw) {
  const my = ++request;
  host.innerHTML = (window.VZ.loadingRows?.() ?? '<p class="muted" role="status">불러오는 중…</p>');
  let items;
  try { items = await M.list(); } catch { items = M.cached?.() || []; }
  const results = await readPrecision();
  if (my !== request || !host.isConnected) return;
  host.innerHTML = draw(items, results);
  window.VzipGrowthChangesUI?.lab?.bind(host);
  V.reanalyzeEntry?.(host.querySelector('[data-lab-basis]'), items);   // 분석 기준: 옛 분석 다시 하기 · n개 (app/reanalyze-old.js)
}
const subPage = (name, title, draw) => {
  const again = () => { const host = document.body.dataset.vzRoute === name && document.querySelector('[data-growth-lab-page]'); if (host) page(host, draw); };
  V.route(name, {title, back:true, tab:'growth', noAutoRefresh:true,
    render:() => '<div class="growth-hub growth-lab-page gl-basis" data-growth-lab-page="' + name + '"></div>',
    mount(main) { page(main.querySelector('[data-growth-lab-page]'), draw); },
    leave() { request++; }
  });
  for (const ev of ['vzip:analysis-saved', 'vzip:listen-verdicts']) window.addEventListener(ev, again);
};
subPage('growth-basis', '분석 기준·뺀 것', (items, results) => {
  const lab = window.VzipGrowthChangesUI?.lab, evidence = window.VzipOverallGrowthUI?.evidenceHtml;
  let basis = '';
  try { const report = V.growthOverallFor ? V.growthOverallFor(items, {practice:practice()}) : V.growthModel?.(items)?.overall; if (report && evidence) basis = lighter(evidence(report)); } catch (error) { console.error(error); }
  const c = lab?.counts(items, results, {practice:practice()});
  return '<section class="gl-lead"><p class="growth-lab-lead">성장 화면이 무엇을 세고 무엇을 왜 뺐는지 모았어요. 뺀 것도 기록은 그대로 있어요.</p>' + ruleLine() + '</section>' +
    '<div data-lab-basis>' + (basis || '<p class="growth-hub-note">분석 기준을 만들지 못했어요.</p>') + '</div>' +
    '<section class="growth-panel growth-lab-excluded" data-lab-excluded aria-labelledby="growth-lab-excluded-title"><h2 id="growth-lab-excluded-title">비교할 수 없어 뺀 것 <small>' + (c ? c.excluded + '개' : '') + '</small></h2>' +
    fold('<p class="small muted">같은 곡·같은 연습이라도 잰 방법이나 분석 버전이 다르거나 견줄 다른 날 녹음이 없으면 비교에서 빼요.</p>') +
    (lab?.excludedHtml(items, results, {practice:practice()}) || '') + '</section>' +
    (c?.earExcluded ? '<a class="gl-link" href="#/listen?ear=1" data-lab-basis-ear><span>귀와 숫자에서 뺀 평가 ' + c.earExcluded + '개 보기</span><i class="ph ph-caret-right" aria-hidden="true"></i></a>' : '');
});
})();
