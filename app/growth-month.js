/* 성장 (성장 구조 정리, 2026-11-29 — owner-approved design GrowSummary · GrowMetrics · GrowReport). One period at a time:
 * the period pill in the header ("이번 달 · 11월") opens 주 · 월 · 전체 (월 by default, kept on this device) with ‹ › to
 * step back and forward through weeks or months (전체 has none). This file draws four screens of that period:
 *   요약  #/vocal-growth     n월 한마디 (one or two sentences from the measures that changed and the practice change,
 *                           app/growth-me-model.js oneLine; 측정값 기반 참고) with its small actions (다음 연습's first
 *                           목표에 담기 item, AI 종합, the period's 리포트) · 달라진 것 (up to two measures that got better
 *                           and two that got worse, before → after) · 다음 연습 (the first three of VZ.nextPractice) ·
 *                           연습량 · 목 상태 · 단계 (Lv and the eight 기본기, VZ.levels)
 *   지표  #/growth-metrics   지표 6가지 (tiles, the chosen measure's flow as period averages, 처음 · 평균 · 최고) · 어느 곡에서
 *                           변했나 (the chosen measure per song, before → after, each row → its 곡 분석; the 연습 녹음 포함
 *                           switch; folded under it 곡별로 달라진 것 — the one line with 두 녹음 듣기, every song's one-line
 *                           changes with ▶ 듣기 and 그 사이에 한 것, 같은 연습, 음역, 뺀 것: what 곡마다 자세히 was) · 음역 ·
 *                           분석 기준. &gc=<songId> opens that fold at the song's line.
 *   기간 리포트  #/growth-report/<week|month|all>[/<at>] (the 리포트 screen, app/growth-lab.js, links to it): 주 · 월 · 전체
 *                           pill tabs with ‹ ›, and the period's report — 주 → 주간 요약 (app/weekly-summary.js); 월 → 월별
 *                           리포트 (app/monthly-growth.js); 전체 → 전체 리포트 (app/overall-growth-ui.js). ?ai=1 presses its
 *                           AI 종합 button (which asks what it sends first). 한 것 (연습 시간 · 녹음 · 레슨 …) lives on
 *                           연습 시간 (#/practice-stats, app/views-more.js).
 * 요약 and 지표 say the period in their address: ?period=week|month|all (&week=YYYY-MM-DD | &month=YYYY-MM). The old
 * addresses (#/growth-flow?period=…, #/weekly-summary, #/growth-changes, #/vocal-growth?changes=1 | &gc=, ?mode=monthly)
 * lead here.
 * Read-only apart from 목표에 담기 (VZ.nextPractice.addGoal — today's goal as every screen makes it) and the reports' own
 * saving (월별 리포트's monthly archive, AI 종합 after 보내기). The period, the switch and the chosen song / measure are
 * per-device conveniences (localStorage or memory), not part of the library. */
(() => {
'use strict';
const V = window.VZ, M = V?.media, GM = window.VzipGrowthMonth;
if (!V || !M || !GM || !V.growthDataset) return;
const e = V.esc;
// PRACTICE_KEY is the ONE 연습 녹음 포함 setting of 성장: 곡 (the list and 곡 하나) reads the same key (VZ.growthSong, app/growth-hub.js).
const PRACTICE_KEY = 'vzip:growth-practice', SONG_KEY = 'vzip:monthly-growth-song';
const load = k => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
const save = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch {} };
const todayOf = () => V.today(); // the person's time zone (app/local-day.js)
const PERIODS = [['week', '주'], ['month', '월'], ['all', '전체']];
const WORDS = {
  week:{done:'이번 주에 한 것', then:'그 주에 한 것', compare:'그 주 기록', changes:'지난주와 비교', last:'지난주', step:'주'},
  month:{done:'이번 달에 한 것', then:'그 달에 한 것', compare:'그 달 기록', changes:'지난달과 비교', last:'지난달', step:'달'},
  all:{done:'지금까지 한 것', changes:'처음과 최근 비교', last:''}
};
const shiftDay = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
/** The period of kind that holds the day `at` (this one when left out): the model's span and words, said for a past one. */
function periodAt(kind, at = '') {
  const today = todayOf(), p = GM.period(kind, at && at <= today ? at : today);
  if (p.kind === 'all') return {...p, current:true};
  const current = p.from === GM.period(p.kind, today).from;
  return {...p, current, compare:current ? p.compare : WORDS[p.kind].compare};
}
/** The earliest day anything was kept (a recording, a practice, a lesson): ‹ › does not step before it. */
function firstDay(items) {
  let first = '';
  const take = d => { if (/^\d{4}-\d{2}-\d{2}$/.test(d || '') && (!first || d < first)) first = d; };
  for (const m of items || []) take(V.growthDataset.dateOf(m));
  for (const p of V.db.practices || []) take(String(p?.date || '').slice(0, 10));
  for (const l of V.db.lessons || []) take(String(l?.date || '').slice(0, 10));
  return first;
}
const ROUTE = {summary:'vocal-growth', metrics:'growth-metrics'};
const ROUTE_TABS = ['summary', 'metrics'];
const query = p => 'period=' + p.kind + (p.kind === 'week' && !p.current ? '&week=' + p.from : p.kind === 'month' && !p.current ? '&month=' + p.from.slice(0, 7) : '');
/** The report of a period: #/growth-report/week/<monday> · /month/<YYYY-MM> · /all. */
const reportHash = p => '#/growth-report/' + p.kind + (p.kind === 'week' ? '/' + p.from : p.kind === 'month' ? '/' + p.from.slice(0, 7) : '');
/** The address of a screen at this period (replaced, never added to the history). */
const hashOf = (p, page = 'summary') => page === 'report' ? reportHash(p) : '#/' + ROUTE[page] + '?' + query(p);
/** A tab's link: the bare address for the current period (the device's), the period named for a past one. */
const tabHref = (p, page) => p.current ? '#/' + ROUTE[page] : hashOf(p, page);
let request = 0, view = null;   // view: {host, page, items, period, practice, song, results, next, o, …}
let chosenMetric = 'intonation'; // the measure chosen on 지표 (this visit)
const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const chevR = '<svg class="gm-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 6l6 6-6 6"/></svg>';
const chevS = '<svg class="gm-chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 6l6 6-6 6"/></svg>';
const chevD = '<svg class="gm-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6"/></svg>';
const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 1.5c.6 5.4 3.1 9.9 10.5 10.5-7.4.6-9.9 5.1-10.5 10.5C11.4 17.1 8.9 12.6 1.5 12 8.9 11.4 11.4 6.9 12 1.5z"/></svg>';
/** A plain link with a chevron (the design's "… ›"). */
const moreLink = (href, label, attr = '') => '<a class="gm-link" href="' + e(href) + '"' + attr + '><span>' + e(label) + '</span>' + chevS + '</a>';

/* ---------- 곡별로 달라진 것 (지표 › 어느 곡에서 변했나, folded; it was the 곡마다 자세히 page) ---------- */
/** A song's own screen (곡 하나, #/growth-song/<id>) at the period's month when the period is a month. */
const songHref = (id, p) => '#/growth-song/' + encodeURIComponent(id) + (p?.kind === 'month' && p.from ? '?month=' + p.from.slice(0, 7) : '');
const changeOpts = v => ({period:v.period.from ? {from:v.period.from, to:v.period.to} : null, practice:v.practice});
const STATE_LINE = {compare:k => ({week:'지난주 녹음과 견줄 수 있어요', month:'지난달 녹음과 견줄 수 있어요', all:'처음과 최근을 견줄 수 있어요'})[k],
  new:k => k === 'all' ? '견줄 다른 날 녹음이 없어요' : '이 기간 전 녹음이 없어요', hold:() => '판정 보류'};
/** 지표 자세히 with the 연습 녹음 포함 switch on: the period's measures counted with 연습 takes (the reports count song
 * takes only, as 결과 리포트 always did — with the switch off they are the same numbers, so it is not repeated). */
function detailHtml(v, song) {
  const k = v.period.kind;
  try {
    if (k === 'month' && V.monthlyGrowthDetail) return V.monthlyGrowthDetail(v.items, {month:v.period.from.slice(0, 7), songId:song, practice:v.practice}).html;
    if (k === 'all' && V.growthOverallFor) {
      const r = V.growthOverallFor(v.items, {practice:v.practice, songId:song}), card = window.VzipOverallGrowthUI?.metricCard;
      if (!r || !card) return '';
      return '<div class="growth-month-section-title"><h3>6가지 성장 지표</h3><small>' + (song ? '이 곡의' : '같은 곡의') + ' 처음과 최근 녹음 비교 · 근거가 부족하면 판정 보류</small></div>' +
        (r.analysisCount ? '<div class="growth-metrics">' + r.metrics.map(m => card(m, {cls:'card growth-metric'})).join('') + '</div>' : '<p class="gm-empty">아직 측정된 곡 녹음이 없어요.</p>');
    }
    if (k === 'week' && V.weeklySummary) {
      const s = V.weeklySummary.build(v.items, v.period.from, {practice:v.practice});
      if (song) { const items = s.growth.items.filter(x => x.songId === song); s.growth = {songs:items.length, items, more:0}; }
      return V.weeklySummary.growthHtml(s);
    }
  } catch (error) { console.error(error); }
  return '';
}
/** The fold's body: the one line with 두 녹음 듣기, 곡 골라 보기, every song's one-line changes (무엇이 달라졌나 without
 * 들어 본 평가 — those are on 듣고 고르기) and, with the switch on, the period's measures counted with 연습 takes. */
function whereMoreHtml(v) {
  const k = v.period.kind, detail = v.practice ? detailHtml(v, '') : '', C = window.VzipGrowthChangesUI;
  return lineHtml(v) + '<p class="gm-basis" data-gm-basis="changes">' + e(WORDS[k].changes + ' · 같은 곡을 같은 방법·같은 분석 버전으로 잰 녹음끼리') + '</p>' +
    '<div class="gm-wfold-tools"><button type="button" class="gm-chip-btn" data-gm-scope="song" aria-haspopup="dialog"><span>곡 골라 보기</span>' + chevD + '</button></div>' +
    (C ? '<div class="gc-host" data-growth-changes></div>' : '') +
    (detail ? '<details class="gm-wfold gm-detail" data-gm-detail><summary class="gm-wfold-sum"><span><strong>지표 자세히 · 연습 녹음 포함</strong><small>' +
      (k === 'month' ? '이달의 변화 · 6가지 지표' : k === 'all' ? '6가지 지표' : '이번 주 성장') + ' · 리포트는 곡 녹음만 세요</small></span>' + chevD + '</summary><div class="gm-detail-body">' + detail + '</div></details>' : '');
}
/** Drawn the first time the fold opens (it reads every song's pairs): the card, the 곡 골라 보기 menu. */
function fillWhereMore(v, section) {
  const body = section.querySelector('[data-gm-where-body]');
  if (!body || body.dataset.filled) return null;
  body.dataset.filled = '1';
  body.innerHTML = whereMoreHtml(v);
  const host = body.querySelector('[data-growth-changes]'), C = window.VzipGrowthChangesUI;
  const list = C ? C.songChoices(v.items, changeOpts(v)) : [];
  body.querySelector('[data-gm-scope="song"]').onclick = () => {
    if (!list.length) { V.toast('이 기간에는 곡 녹음이 없어요.'); return; }
    V.growthSongMenu(list.map(s => ({songId:s.songId, title:s.title, line:'<span data-gm-song-state="' + s.state + '">' + e(STATE_LINE[s.state](v.period.kind)) + '</span>'})), v.song,
      id => { v.song = id; save(SONG_KEY, id); V.nav(songHref(id, v.period)); });
  };
  if (!host || !C) return null;
  const empty = v.period.from ? {songs:'이 기간에 ' + WORDS[v.period.kind].last + ' 녹음과 견줄 같은 곡 녹음이 없어요. 같은 곡을 다시 녹음하고 분석하면 여기에 보여 드려요.'} : null;
  return C.mount(host, v.items, {...changeOpts(v), songId:'', head:false, part:'measures', ...(empty ? {empty} : {})});
}
/** &gc=<songId> (the old 무엇이 달라졌나 link of a song): the fold opened at that song's line, once. */
function focusLine(v, id) {
  if (/[?&]gc=/.test(location.hash)) try { history.replaceState(null, '', hashOf(v.period, 'metrics')); } catch {}
  const find = () => [...v.host.querySelectorAll('[data-gc-song]')].find(x => x.dataset.gcSong === id);
  const go = smooth => {
    const line = find(); if (!line) return;
    const more = line.closest('details:not([data-gm-where-more])'); if (more) more.open = true;
    line.scrollIntoView({behavior:smooth && !reduced() ? 'smooth' : 'auto', block:'start'});
  };
  go(true);
  // The list redraws once the full recording list has loaded (Safari sooner or later than Chrome): land on the line
  // again if that redraw moved it out of view.
  for (const ms of [500, 1300]) setTimeout(() => { const line = find(); if (!line || !v.host.isConnected) return;
    const r = line.getBoundingClientRect(); if (r.bottom <= 0 || r.top >= innerHeight) go(false); }, ms);
}
function bindWhere(v, section) {
  const fold = section.querySelector('[data-gm-where-more]');
  const open = () => { v.whereOpen = fold.open; if (fold.open) { const done = fillWhereMore(v, section); if (v.focus) { const id = v.focus; v.focus = ''; Promise.resolve(done).then(() => focusLine(v, id)); } } };
  if (fold) { fold.addEventListener('toggle', open); if (fold.open) open(); }
  section.querySelector('[data-gm-practice]')?.addEventListener('change', ev => { v.practice = ev.target.checked; save(PRACTICE_KEY, v.practice ? '1' : ''); paintWhere(v); });
}
function paintWhere(v) {
  const old = v.host.querySelector('[data-gm-section="where"]');
  if (!old) return;
  const wrap = document.createElement('div'); wrap.innerHTML = whereHtml(v);
  const next = wrap.firstElementChild; old.replaceWith(next); bindWhere(v, next);
}
const ME = window.VzipGrowthMe, G = window.VzipGrowthMetrics;
/** ONE line of what changed (the latest song pair, else a listening verdict, else 음역) — on top of 곡별로 달라진 것. */
function changeLine(v) {
  if (!ME) return null;
  try { return ME.changeLine(window.VzipGrowthChangesUI?.model?.(v.items, changeOpts(v)), v.period.kind); } catch (error) { console.error(error); return null; }
}
function lineHtml(v) {
  const line = changeLine(v);
  return '<div class="gme-line" data-gm-section="line">' + (line ? '<p class="gme-line-text" data-gme-line>' + e(line.text) + '</p><p class="gm-basis">' + e(line.basis) + '</p>' +
      (line.songId ? '<a class="gm-pill gm-pill-line" href="' + e(songHref(line.songId, v.period)) + '" data-gme-listen><i class="ph ph-play" aria-hidden="true"></i>두 녹음 듣기</a>' : '')
    : '<p class="gm-empty" data-gme-line-empty>' + e(WORDS[v.period.kind].changes) + ' 견줄 같은 곡 녹음이 아직 없어요. 같은 곡을 다시 녹음하고 분석하면 한 줄로 알려 드려요.</p>') + '</div>';
}

/* ---------- 다음 연습 (요약): the first three of the ONE list ---------- */
const SHOWN = 3;
/** 다음 연습 as every screen reads it (VZ.nextPractice, app/next-practice.js — the same inputs, order and merging as 홈
 * and #/next-practice). Here: what is still to do today; 오늘 한 것 is on the full list. */
function nextModel(v) {
  if (!V.nextPractice) return null;
  try {
    const n = V.nextPractice({media:v.items, ...(Array.isArray(v.results) ? {results:v.results} : {})}), items = n.items.filter(x => !x.doneToday);
    return {items, total:items.length};
  } catch (error) { console.error(error); return null; }
}
const chipsOf = it => [...new Set((it.sources?.length ? it.sources : [it.source]).map(s => V.nextPractice?.label?.(s)).filter(Boolean))];
const clean = s => String(s ?? '').trim();
function reasonOf(it) {
  const song = it.songId ? clean(V.songTitle?.(it.songId)) : '', why = clean(it.why);
  return [song && !it.title.includes(song) && !why.includes(song) ? song : '', why].filter(Boolean).join(' · ');
}
function npAction(it) {
  if (it.canAdd || it.inGoals) return it.inGoals ? '<span class="gm-np-added" data-gm-np-added>담김 <i class="ph-bold ph-check" aria-hidden="true"></i></span>'
    : '<button type="button" class="gm-np-add" data-gm-np-add="' + e(it.id) + '" aria-label="' + e(it.title + ' 목표에 담기') + '">목표에 담기</button>';
  return it.go ? '<a class="gm-np-add" href="' + e(it.go.href) + '" data-gm-np-go>' + e(it.go.label) + '</a>' : '';
}
function nextHtml(v) {
  // v.next is undefined while the list is still being read: said as loading.
  const n = v.next, items = n?.items || [];
  const body = n === undefined ? '<p class="gm-empty" role="status" data-gm-next-wait>불러오는 중…</p>' : !n ? '<p class="gm-empty">다음 연습 목록을 만들지 못했어요.</p>' : !items.length
    ? '<p class="gm-empty" data-gm-next-empty>지금은 모아 보여 줄 다음 연습이 없어요. 디렉션이나 분석한 녹음이 생기면 여기에 모여요.</p>'
    : '<ol class="gm-next">' + items.slice(0, SHOWN).map((it, i) => '<li class="gm-next-item" data-gm-next="' + e(it.id) + '" data-source="' + e(it.source) + '"><span class="gm-next-num" aria-hidden="true">' + (i + 1) + '</span>' +
      '<div class="gm-next-main"><p class="gm-chips">' + chipsOf(it).map(c => '<span class="gm-chip" data-gm-chip="' + e(c) + '">' + e(c) + '</span>').join('') + '</p><strong>' + e(it.title) + '</strong>' +
      (reasonOf(it) ? '<small>' + e(reasonOf(it)) + '</small>' : '') + '</div><div class="gm-next-actions">' + npAction(it) + '</div></li>').join('') + '</ol>';
  return '<section class="gm-card gm-next-box" data-gm-section="next" aria-labelledby="gm-next-title"><header class="gm-card-head"><h2 id="gm-next-title">다음 연습</h2>' +
    (items.length ? '<span data-gm-next-sub>오늘 할 것 ' + items.length + '개</span>' : '') + '</header>' + body +
    // The whole list (오늘 한 것 too, 따라 하기, AI에게 하나 더 받기) on its own page.
    // The screens you practise on (오늘의 연습 · 보이스 체크 · 노래 연습실) live on 오늘 › 연습하기: one quiet link beside it.
    '<div class="gm-next-foot">' + (n ? moreLink('#/next-practice', items.length > SHOWN ? '전체 ' + items.length + '개 보기' : '다음 연습 전체 보기', ' data-gm-next-all') : '') +
    '<a class="gm-link gm-link-quiet" href="#/home" data-home-practice data-gm-today><span>연습은 오늘 탭에서 해요</span>' + chevS + '</a></div></section>';
}
function bindNext(v, section) {
  section.querySelectorAll('[data-gm-np-add]').forEach(b => b.onclick = () => {
    const it = v.next?.items?.find(x => x.id === b.dataset.gmNpAdd);
    if (!it) return;
    b.disabled = true;
    if (V.nextPractice.addGoal(it)) { paintNext(v); v.host.querySelector('[data-gm-next="' + CSS.escape(it.id) + '"] [data-gm-np-added]')?.setAttribute('tabindex', '-1'); }
    else b.disabled = false;
  });
}
function paintNext(v) {
  if (v.page !== 'summary') return;
  v.next = v.ready ? nextModel(v) : undefined;
  const old = v.host.querySelector('[data-gm-section="next"]');
  if (old) { const wrap = document.createElement('div'); wrap.innerHTML = nextHtml(v); const next = wrap.firstElementChild; old.replaceWith(next); bindNext(v, next); }
  paintWord(v);
}

/* ---------- the overview: everything 요약 and 지표 read, worked out once per drawing (read-only) ---------- */
const goneMedia = () => new Set((V.db.deleted?.media || []).map(String));
const r1 = n => Math.round(n * 10) / 10;
const refOf = id => { const r = V.song(id)?.vocalRange; return r && Number.isFinite(r.highMidi) ? r : null; };
/** The month the 지표 6가지 read for a period: the month itself, a week's month (the week's last day so far), none for 전체. */
const metricMonth = (p, today) => p.kind === 'month' ? p : p.kind === 'week' ? GM.period('month', p.to < today ? p.to : today) : null;
/** A take's value for one measure, as 월별 리포트 measures it (app/monthly-growth.js measure): null when it has none. */
function takeValue(m, id) {
  const a = m.analysis;
  if (id === 'passaggio') return null;
  if (id === 'high') { try { const w = G.single(a, {reference:refOf(m.songId)}).high?.wobble; return Number.isFinite(w) ? w : null; } catch { return null; } }
  const x = G.value(a, id);
  return Number.isFinite(x) ? x : null;
}
const noteOf = cents => G.noteName(G.midiOf(cents));
/** "±12 cent", "3.4초", "F5" — the value of a measure as the reports say it (a note name stays as it is). */
const valueText = (id, x) => id === 'range' && typeof x === 'string' ? x : x == null || !Number.isFinite(Number(x)) ? '—' : id === 'range' ? noteOf(x) : G.fmt(id, x);
const shortText = (id, x) => valueText(id, x).replace(/ cent$/, '');
/** "±14 → ±11 cent" (the unit once, on the later value). 고음 안정성 is judged from the wobble AND the hold time: when the
 * two wobbles read the same, the hold time that decided it is shown instead ("유지 0.9초 → 1.2초"), 2026-12-11. */
function pairText(id, x) {
  if (id === 'high' && shortText(id, x.before) === shortText(id, x.after) && Number.isFinite(Number(x.heldBefore)) && Number.isFinite(Number(x.heldAfter)) && x.heldBefore !== x.heldAfter)
    return ['유지 ' + r1(x.heldBefore) + '초', r1(x.heldAfter) + '초'];
  return [shortText(id, x.before), valueText(id, x.after)];
}
function overview(v) {
  const p = v.period, k = p.kind, today = todayOf(), o = {today};
  const first = v.first && v.first <= today ? v.first : today;
  o.span = k === 'all' ? {from:first, to:today, today} : {from:p.from, to:p.to, today};
  const gone = goneMedia(), dated = (v.items || []).filter(m => m && !gone.has(String(m.id))).map(m => ({m, date:V.growthDataset.dateOf(m)}));
  try { o.prac = ME.practice(V.db, o.span, k === 'all' ? null : p.prev); } catch (error) { console.error(error); o.prac = null; }
  o.dotSpan = k === 'all' ? {from:shiftDay(today, -27), to:today, today} : o.span;
  try { o.cond = ME.condition(V.db, dated.map(x => ({date:x.date, voiceCheck:!!x.m.voiceCheck})), o.dotSpan); } catch (error) { console.error(error); o.cond = null; }
  // 분석한 녹음 of the period (the 한마디's small line): analysed, not deleted, dated inside it.
  try { o.analysed = V.growthDataset(v.items || []).rows.filter(r => !r.deleted && r.analysed && r.date && (k === 'all' || (r.date >= p.from && r.date <= p.to))).length; } catch (error) { console.error(error); o.analysed = 0; }
  // 지표 6가지: 월별 리포트's numbers for the month (a week reads its month), 전체 리포트's for 전체 — never new ones.
  const mp = metricMonth(p, today);
  o.mp = mp;
  let rows = [];
  try {
    if (!mp) rows = V.growthOverallFor?.(v.items, {})?.metrics || [];
    else rows = (V.monthlyGrowthDetail?.(v.items, {month:mp.from.slice(0, 7)})?.rows || []).map(r => ({...r.d, ...r.agg, id:r.d.id, title:r.d.title}));
  } catch (error) { console.error(error); }
  o.metrics = ORDER.map(id => G.METRICS.find(d => d.id === id)).filter(Boolean).map(d => ({...d, ...(rows.find(r => r.id === d.id) || {}), id:d.id, title:d.title, direction:d.direction}));
  o.series = {};
  if (v.page !== 'metrics') return o;
  // The flow of each measure: every measured song take (rule 'verdict', reliable) of the month before and this one.
  const from = mp ? mp.prev.from : '', to = mp ? (mp.to < today ? mp.to : today) : today;
  let takes = [];
  try { takes = V.growthModel(v.items).songItems.filter(V.growthDataset.ok).map(m => ({m, date:V.growthDataset.dateOf(m)})).filter(x => x.date && (!from || x.date >= from) && x.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.m.created || 0) - (b.m.created || 0)); } catch (error) { console.error(error); }
  for (const d of G.METRICS) o.series[d.id] = takes.map(x => ({date:x.date, value:takeValue(x.m, d.id)})).filter(x => x.value != null);
  return o;
}

/* ---------- 요약 ---------- */
const monthWord = p => Number(p.from.slice(5, 7)) + '월';
function wordTitle(p) {
  if (p.kind === 'all') return '지금까지 한마디';
  if (p.kind === 'week') return (p.current ? '이번 주' : GM.md(p.from) + ' 주') + ' 한마디';
  return monthWord(p) + ' 한마디';
}
const reportName = p => p.kind === 'all' ? '전체 리포트' : p.kind === 'week' ? '주간 요약' : monthWord(p) + ' 리포트';
/** 다음 연습's first measured item that 목표에 담기 can take (the 한마디's suggestion). */
const suggestion = v => (v.next?.items || []).find(x => x.action?.kind === 'add-goal' && String(x.action.title || '').trim()) || null;
/** A few soft twinkling stars on the gradient card (none with reduced motion, app/growth-month.css). */
const stars = () => '<span class="gm-word-stars" aria-hidden="true">' + [['62%', '12%', 9, 2.4, 0], ['76%', '8%', 7, 2.1, .9], ['90%', '40%', 6, 2.6, 1.6], ['70%', '56%', 5, 2.2, .4]]
  .map(([x, y, s, d, w]) => '<i style="left:' + x + ';top:' + y + ';--s:' + s + 'px;--d:' + d + 's;--w:' + w + 's">' + STAR + '</i>').join('') + '</span>';
function wordHtml(v) {
  const o = v.o, p = v.period, k = p.kind;
  const judged = o.metrics.filter(m => m.judged && !m.reference && m.compared);
  let text = '';
  try { text = ME.oneLine({better:judged.filter(m => m.state === 'better').map(m => m.title), worse:judged.filter(m => m.state === 'worse').map(m => m.title),
    practice:o.prac?.trend || null, kind:k, fallback:changeLine(v)?.text || ''}); } catch (error) { console.error(error); }
  // 새 계정 화면 정리 (app/onboarding.js): 목표에 담기 (오늘의 연습 already gives it), AI 종합 and the report wait until
  // the records are two weeks old. An older account looks exactly as before.
  const fresh = !!V.newAccount?.();
  const s = fresh ? null : suggestion(v), done = !!s?.inGoals;
  const pick = s ? '<button type="button" class="gm-wpill gm-wpill-goal" data-gm-suggest="' + e(s.id) + '"' + (done ? ' disabled' : '') + ' aria-label="' + e(s.action.title + (done ? ' · 오늘 목표에 담았어요' : ' · 오늘 목표에 담기')) + '"><span class="gm-pill-t">‘' + e(s.title) + '’</span><span>' + (done ? ' 담김' : ' 목표에 담기') + '</span></button>' : '';
  // AI 종합: the report's own button (월별 · 전체 리포트) on the report page, so what it sends is asked first exactly as there.
  const ai = k === 'week' || fresh ? '' : '<a class="gm-wpill" href="' + e(reportHash(p) + '?ai=1') + '" data-gm-ai>' + (k === 'all' ? 'AI 전체 종합' : 'AI 월간 종합') + '</a>';
  const report = fresh ? '' : '<a class="gm-wpill" href="' + e(reportHash(p)) + '" data-gm-period-report><span>' + e(reportName(p)) + '</span>' + chevS + '</a>';
  const basis = [WORDS[k].changes, '분석한 녹음 ' + (o.analysed || 0) + '개', '측정값 기반 참고'].join(' · ');
  return '<section class="gm-word" data-gm-section="word" aria-labelledby="gm-word-title">' + stars() + '<h2 id="gm-word-title" class="gm-word-title">' + e(wordTitle(p)) + '</h2>' +
    '<p class="gm-word-text" data-gm-word>' + e(text) + '</p><p class="gm-word-basis" data-gm-word-basis>' + e(basis) + '</p>' +
    (pick || ai || report ? '<div class="gm-word-acts">' + pick + ai + report + '</div>' : '') + '</section>';
}
/* 달라진 것: up to two measures that got better and two that got worse in the period's comparison */
const CHANGED_WORD = {better:'좋아짐', wider:'넓어짐', worse:'아쉬움'};
function changedItems(o) {
  const judged = o.metrics.filter(m => m.judged && !m.reference && m.compared && m.before != null && m.after != null);
  const better = judged.filter(m => m.state === 'better').slice(0, 2).map(m => ({id:m.id, title:m.title, word:'better', before:m.before, after:m.after, heldBefore:m.heldBefore, heldAfter:m.heldAfter}));
  // 음역 is never judged: it is said only when every compared song's stable top went up (the song that rose the most).
  const range = o.metrics.find(m => m.id === 'range');
  const rose = (range?.rows || []).filter(x => (x.state === 'changed' || x.state === 'similar') && Number.isFinite(x.delta));
  if (better.length < 2 && rose.length && rose.every(x => x.delta > 0)) {
    const top = rose.slice().sort((a, b) => b.delta - a.delta)[0];
    better.push({id:'range', title:'최고음', word:'wider', before:top.before, after:top.after});
  }
  const worse = judged.filter(m => m.state === 'worse').slice(0, 2).map(m => ({id:m.id, title:m.title, word:'worse', before:m.before, after:m.after, heldBefore:m.heldBefore, heldAfter:m.heldAfter}));
  return {list:[...better, ...worse], compared:o.metrics.some(m => m.compared && !m.reference)};
}
function changedHtml(v) {
  const o = v.o, p = v.period, {list, compared} = changedItems(o);
  // A week reads its month's numbers (overview), so the week view says which month these are (2026-12-11).
  const span = o.mp ? (p.kind === 'week' ? monthWord(o.mp) + ' 기준 · ' : '') + '지난달 → ' + (o.mp.from === GM.period('month', o.today).from ? '이번 달' : monthWord(o.mp)) : '처음 → 최근';
  const body = list.length ? '<ul class="gm-changed">' + list.map(x => '<li data-gm-changed="' + x.id + '" data-state="' + x.word + '"><span class="gm-word-chip" data-state="' + x.word + '">' + CHANGED_WORD[x.word] + '</span>' +
      '<span class="gm-changed-name">' + e(x.title) + '</span><span class="gm-changed-vals"><span>' + e(pairText(x.id, x)[0]) + '</span><i aria-hidden="true">→</i><b>' + e(pairText(x.id, x)[1]) + '</b></span></li>').join('') + '</ul>'
    : '<p class="gm-empty" data-gm-changed-empty>' + (compared ? '견준 지표가 모두 비슷해요. 좋아지거나 아쉬운 쪽으로 뚜렷하게 움직인 지표가 없어요.'
      : (o.mp ? '지난달' : '처음') + '과 견줄 같은 곡 녹음이 아직 없어요. 같은 곡을 다시 녹음하고 분석하면 여기에 보여 드려요.') + '</p>';
  return '<section class="gm-card gm-changed-card" data-gm-section="changed" aria-labelledby="gm-changed-title"><header class="gm-card-head"><h2 id="gm-changed-title">달라진 것</h2><span>' + e(span) + '</span></header>' + body +
    moreLink(tabHref(p, 'metrics'), '지표에서 자세히', ' data-gm-to-metrics data-growth-replace') + '</section>';
}
/* 연습량 · 목 상태 */
const LAST_WORD = {week:'지난주', month:'지난달'};
function pracLine(o) {
  const pts = (o.prac?.line || []).slice(-60);
  if (pts.length < 2) return '<div class="gm-spark gm-spark-empty"></div>';
  const before = o.prac.before?.avg ?? null, top = Math.max(1, ...pts.map(x => x.avg), before || 0) * 1.12;
  const W = 134, H = 50, x = i => (i / (pts.length - 1)) * (W - 8), y = n => H - 4 - (n / top) * (H - 10);
  const line = pts.map((pt, i) => x(i).toFixed(1) + ',' + y(pt.avg).toFixed(1)).join(' '), end = pts.length - 1;
  return '<svg class="gm-spark" viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true" focusable="false"><defs><linearGradient id="gmSparkL" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#C9AEFB"/><stop offset=".6" stop-color="#7A32F5"/><stop offset="1" stop-color="#5B1FC2"/></linearGradient>' +
    '<linearGradient id="gmSparkA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8B45FF" stop-opacity=".28"/><stop offset="1" stop-color="#7A32F5" stop-opacity="0"/></linearGradient></defs>' +
    (before != null ? '<line x1="0" x2="' + W + '" y1="' + y(before).toFixed(1) + '" y2="' + y(before).toFixed(1) + '" stroke="#D0D5DD" stroke-dasharray="3 3" data-gm-spark-before/>' : '') +
    '<polygon points="0,' + H + ' ' + line + ' ' + x(end).toFixed(1) + ',' + H + '" fill="url(#gmSparkA)"/><polyline points="' + line + '" fill="none" stroke="url(#gmSparkL)" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>' +
    '<circle cx="' + x(end).toFixed(1) + '" cy="' + y(pts[end].avg).toFixed(1) + '" r="4" fill="#7A32F5" stroke="#fff" stroke-width="2"/></svg>';
}
const DOT = {1:'#DCC8FD', 2:'#B994FF', 3:'#9459F8', 4:'#7A32F5', 5:'#5B1FC2'};
function dotsHtml(o) {
  const days = ME.daysOf(o.dotSpan.from, o.dotSpan.to), by = new Map((o.cond?.dots || []).map(d => [d.date, d]));
  const cols = days.length <= 7 ? 7 : Math.min(16, Math.ceil(days.length / 2));
  return '<div class="gm-dots" style="--gm-cols:' + cols + '" aria-hidden="true">' + days.map(d => {
    const x = by.get(d);
    if (d > o.today) return '<i data-dot="later"></i>';
    if (x?.rating) return '<i data-dot="' + x.rating + '" style="background:' + DOT[x.rating] + '"></i>';
    return '<i data-dot="' + (x?.checked ? 'checked' : 'none') + '"></i>';
  }).join('') + '</div>';
}
function tilesHtml(v) {
  const o = v.o, k = v.period.kind, pr = o.prac, c = o.cond;
  const avg = pr ? Math.round(pr.avg) : 0, last = LAST_WORD[k];
  const trend = !pr ? ['', ''] : pr.trend === 'up' ? ['늘었어요', '↗ ' + last + '보다 +' + pr.delta + '분'] : pr.trend === 'down' ? ['줄었어요', '↘ ' + last + '보다 −' + Math.abs(pr.delta) + '분']
    : pr.trend === 'same' ? ['비슷해요', '→ ' + last + ME.josa(last, '과', '와') + ' 같아요'] : ['연습한 날', pr.practised + '일'];
  const cAvg = c?.avg == null ? '—' : r1(c.avg).toFixed(1);
  const cWord = c?.avg != null ? c.word : c?.checkedDays ? '점수 없음' : '기록 없음';
  return '<div class="gm-tiles2" data-gm-section="tiles">' +
    '<a class="gm-tile2" href="#/practice-stats" data-gm-tile2="practice" aria-label="연습량 하루 평균 ' + avg + '분 · ' + e(trend.join(' ')) + ', 연습 시간 자세히">' +
      '<span class="gm-tile2-head"><span>연습량</span>' + chevR + '</span>' + pracLine(o) +
      '<span class="gm-tile2-num"><b>' + avg + '</b><small> 분/일</small></span><span class="gm-tile2-foot"><strong>' + e(trend[0]) + '</strong><span>' + e(trend[1]) + '</span></span></a>' +
    '<a class="gm-tile2" href="#/voice-check" data-gm-tile2="condition" aria-label="목 상태 ' + (c?.avg == null ? '점수 없음' : '평균 ' + cAvg + '점 ' + e(cWord)) + ' · 기록 ' + (c?.checkedDays || 0) + '일, 보이스 체크 기록">' +
      '<span class="gm-tile2-head"><span>목 상태</span>' + chevR + '</span>' + dotsHtml(o) +
      '<span class="gm-tile2-num"><b>' + cAvg + '</b><small> /5 평균</small></span><span class="gm-tile2-foot"><strong>' + e(cWord) + '</strong><span>기록 ' + (c?.checkedDays || 0) + '일</span></span></a></div>';
}
/* 단계: the level chip and the eight 기본기 chips with five segments, as 오늘 shows them (VZ.levels) */
const areaSaid = a => a.state === 'step' ? (a.step ? a.step + '단계' : '아직 1단계 전') : a.state === 'calibrating' ? '기준 맞추는 중' : a.state === 'soon' ? '준비 중' : '아직';
/** 레슨 지적: how many problems in each status (app/issues.js draws it; '' when there is none or it is not loaded). */
const issuesHtml = () => { try { return V.lessonIssues?.growthCard?.() || ''; } catch (error) { console.error(error); return ''; } };
function levelHtml() {
  let lv = null, areas = [];
  try { lv = V.levels?.now?.() || ME?.lv?.(V.db, V.today()) || null; areas = V.levels?.areas?.() || []; } catch (error) { console.error(error); }
  if (!lv && !areas.length) return '';
  const next = !lv ? '' : lv.toNext == null ? '가장 높은 단계예요' : '다음 단계까지 ' + lv.toNext + '점';
  const chips = areas.filter(a => a?.id).map(a => {
    const step = a.state === 'step' ? Math.max(0, Math.min(5, Number(a.step) || 0)) : 0, state = step ? 'earned' : a.state === 'calibrating' ? 'calibrating' : 'none';
    return '<a class="gme-chip" href="#/levels/' + encodeURIComponent(a.id) + '" data-gme-area="' + e(a.id) + '" data-state="' + state + '" aria-label="' + e((a.title || '') + ', ' + areaSaid(a) + ', 자세히 보기') + '"><span class="gme-chip-face">' + e(a.title || '') +
      '<span class="gme-seg" aria-hidden="true">' + Array.from({length:5}, (_, i) => '<i' + (i < step ? ' class="is-on"' : '') + '></i>').join('') + '</span></span></a>';
  }).join('');
  return '<section class="gm-card gme-lv-card" data-gm-section="level" aria-labelledby="gme-lv-title"><header class="gm-card-head"><h2 id="gme-lv-title">단계</h2>' +
    moreLink('#/levels', '기본기 ' + (areas.length || 8) + '가지', ' data-gme-levels') + '</header>' +
    (lv ? '<div class="gme-lv-row"><a class="gme-lv" href="#/levels" data-gme-lv aria-label="' + e('큰 단계 Lv ' + lv.level + ' ' + lv.name + ', ' + next + ', 단계 보기') + '"><span>Lv ' + e(lv.level) + ' ' + e(lv.name) + '</span></a><span class="gme-lv-next" data-gme-lv-text>' + e(next) + '</span></div>' : '') +
    (chips ? '<div class="gme-chips" role="group" aria-label="기본기">' + chips + '</div>' : '') + freshLevelNote(lv) + '</section>';
}
/** 새 계정 (app/onboarding.js): what fills the 칸 and what the 점 are, in one line each. Nothing for an older account. */
function freshLevelNote(lv) {
  if (!V.newAccount?.()) return '';
  const P = window.VzipLevels?.POINTS;
  return '<p class="gme-fresh-note" data-gme-fresh-note>칸은 기본기를 하고 잰 만큼 차요.' +
    (lv && P ? ' 점수는 오늘의 연습을 끝내면 ' + P.set + '점, 연습 기록 ' + P.record + '점, 곡 녹음 ' + P.recording + '점, 보이스 체크 ' + P.voiceCheck + '점씩 쌓여요 (하루 ' + P.dayCap + '점까지).' : '') + '</p>';
}
/** 새 계정 (app/onboarding.js): "첫 변화까지 녹음 n/3" — the same song three times lets 처음 ↔ 최근 say something. */
function firstChangeHtml(v) {
  if (!V.newAccount?.() || !window.VzipOnboarding) return '';
  let f = null; try { f = window.VzipOnboarding.firstChange(V.db, v.items || []); } catch (error) { console.error(error); return ''; }
  if (!f || f.count >= f.need) return '';
  const href = f.songId ? '#/record?song=' + encodeURIComponent(f.songId) : '#/record';
  return '<section class="gm-card gm-first-change" data-gm-section="first-change" aria-labelledby="gm-first-title"><h2 id="gm-first-title" class="gm-first-title">첫 변화까지 녹음 <b>' + f.count + '/' + f.need + '</b></h2>' +
    '<p class="gm-first-text">같은 곡을 ' + f.need + '번 녹음하면 처음과 지금이 어떻게 다른지 보여요.</p>' +
    '<a class="gm-first-go" href="' + e(href) + '" data-gm-first-again>' + (f.songId ? '같은 곡 다시 부르기' : '곡 하나 녹음하기') + '</a></section>';
}

/* ---------- 지표 ---------- */
const SHORT = {passaggio:'파사지오', range:'안정 최고음'};   // the tile's note is the latest stable highest note (음역 is the card below)
// The order of the tiles: the three judged pitch/breath measures first, then 고음, 음역 and the reference one.
const ORDER = ['intonation', 'stability', 'phrase', 'high', 'range', 'passaggio'];
const STATE_WORD = {better:'좋아짐', worse:'아쉬움', similar:'비슷함', mixed:'엇갈림', changed:'달라짐', reference:'참고', hold:'판정 보류'};
const ARROW = {better:'↗', worse:'↘', similar:'→', mixed:'↕', changed:'↕'};
function shownValue(m, o) {
  if (m.id === 'passaggio') return '참고';
  if (m.id === 'range') return valueText('range', o.series?.range?.at(-1)?.value);
  return valueText(m.id, m.compared && m.after != null ? m.after : m.current);
}
function deltaText(m) {
  if (m.id === 'range') return m.delta ? (m.delta > 0 ? '+' : '−') + Math.abs(m.delta) + '반음' : '';
  if (m.before == null || m.after == null) return '';
  const d = r1(m.after - m.before), unit = m.unit === 'cent' ? ' cent' : m.unit === '초' ? '초' : '';
  return (d > 0 ? '+' : d < 0 ? '−' : '±') + Math.abs(d) + unit;
}
function flowSvg(m, o, pts, takes = pts.length) {
  const W = 318, H = 138, top = 14, bottom = 118, vals = pts.map(p => p.value);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < 1e-6) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * .12; lo -= pad; hi += pad;
  const up = m.direction === -1 ? v => (v - lo) / (hi - lo) : v => (hi - v) / (hi - lo);   // smaller is better: drawn higher
  const x = i => i / (pts.length - 1) * (W - 12), y = v => top + up(v) * (bottom - top);
  const line = pts.map((p, i) => x(i).toFixed(1) + ',' + y(p.value).toFixed(1)).join(' '), end = pts.length - 1, ex = x(end), ey = y(pts[end].value);
  const cut = o.mp ? pts.findIndex(p => p.date >= o.mp.from) : -1;
  const divider = cut > 0 ? '<line x1="' + x(cut).toFixed(1) + '" x2="' + x(cut).toFixed(1) + '" y1="0" y2="' + bottom + '" stroke="#D0D5DD" stroke-dasharray="2 3" data-gm-mx-divider/>' +
    '<text x="' + (x(cut) + 4).toFixed(1) + '" y="9" font-size="9" fill="#7D8597">' + Number(o.mp.from.slice(5, 7)) + '월</text>' : '';
  const md = d => Number(d.slice(5, 7)) + '/' + Number(d.slice(8, 10));
  const dir = m.direction === -1 || m.direction === 1 ? '위가 좋아요' : m.id === 'range' ? '위가 높은 음' : '';
  return '<div class="gm-flow" data-gm-mx-graph="' + m.id + '"><svg class="gm-flow-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + e(m.title + ' 흐름, ' + ME.UNIT_WORD[pts[0].unit] + '별 평균 ' + pts.length + '개, 녹음 ' + takes + '개') + '" focusable="false">' +
    '<defs><linearGradient id="gmFlowL" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#C9AEFB"/><stop offset=".6" stop-color="#7A32F5"/><stop offset="1" stop-color="#5B1FC2"/></linearGradient>' +
    '<linearGradient id="gmFlowA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8B45FF" stop-opacity=".34"/><stop offset="1" stop-color="#7A32F5" stop-opacity="0"/></linearGradient></defs>' +
    [.25, .5, .75].map(f => '<line x1="0" x2="' + W + '" y1="' + (top + f * (bottom - top)).toFixed(1) + '" y2="' + (top + f * (bottom - top)).toFixed(1) + '" stroke="#F3EEFC"/>').join('') + divider +
    (dir ? '<text x="0" y="9" font-size="9" fill="#98A2B3">' + dir + '</text>' : '') +
    '<polygon points="0,' + bottom + ' ' + line + ' ' + ex.toFixed(1) + ',' + bottom + '" fill="url(#gmFlowA)"/>' +
    '<polyline points="' + line + '" fill="none" stroke="url(#gmFlowL)" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>' +
    (pts.length <= 40 ? pts.slice(0, -1).map((p, i) => '<circle cx="' + x(i).toFixed(1) + '" cy="' + y(p.value).toFixed(1) + '" r="2.6" fill="#fff" stroke="#7A32F5" stroke-width="1.6" data-gm-mx-dot/>').join('') : '') +
    '<circle cx="' + ex.toFixed(1) + '" cy="' + ey.toFixed(1) + '" r="11" fill="#7A32F5" opacity=".12" data-gm-mx-glow/><circle cx="' + ex.toFixed(1) + '" cy="' + ey.toFixed(1) + '" r="5" fill="#5B1FC2" stroke="#fff" stroke-width="2"/>' +
    '<text x="0" y="' + (H - 4) + '" font-size="10" fill="#7D8597">' + e(pts[0].label || md(pts[0].date)) + '</text><text x="' + W + '" y="' + (H - 4) + '" font-size="10" fill="#7D8597" text-anchor="end">' + e(pts[end].label || md(pts[end].date)) + '</text></svg>' +
    // A few soft stars by the latest point (none with reduced motion, app/growth-month.css).
    '<span class="gm-stars" aria-hidden="true" style="left:' + (ex / W * 100).toFixed(2) + '%;top:' + (ey / H * 100).toFixed(2) + '%"><i style="--x:-16px;--y:-18px;--s:9px;--d:2.4s;--w:0s">' + STAR + '</i><i style="--x:6px;--y:-24px;--s:6px;--d:2.1s;--w:.9s">' + STAR + '</i><i style="--x:-26px;--y:-4px;--s:5px;--d:2.6s;--w:1.6s">' + STAR + '</i></span></div>';
}
const selected = v => v.o.metrics.find(x => x.id === chosenMetric) || v.o.metrics[0];
function flowHtml(v) {
  const o = v.o, m = selected(v), wk = v.period.kind === 'week' && v.period.from ? v.period : null;
  // 주 draws that week's days only (the numbers above stay the month's, "n월 기준"); 월 and 전체 draw the whole flow.
  const raw = (o.series[m.id] || []).filter(p => !wk || (p.date >= wk.from && p.date <= wk.to));
  // One point per day (주) · week (월) · month or quarter (전체): the average of that span's takes.
  const pts = ME.buckets(raw, v.period.kind), unit = pts[0] ? ME.UNIT_WORD[pts[0].unit] : '';
  const state = m.id === 'passaggio' ? 'reference' : m.compared ? m.state : '';
  const last = o.mp ? '지난달' : '처음', vs = m.compared && m.before != null ? '<span class="gm-mx-vs">' + last + ' ' + e(m.id === 'range' ? m.before : valueText(m.id, m.before)) +
    (ARROW[m.state] || deltaText(m) ? ' <b>' + (ARROW[m.state] || '') + (deltaText(m) ? ' ' + e(deltaText(m)) : '') + '</b>' : '') + '</span>' : '';
  const head = '<div class="gm-mx-head" data-gm-mx-head><span class="gm-mx-name">' + e(SHORT[m.id] || m.title) + '</span><span class="gm-mx-big">' + e(shownValue(m, o)) + '</span>' +
    '<span class="gm-mx-state" data-gm-mx-state>' + (STATE_WORD[state] || '비교 전') + '</span>' + vs + '</div>';
  let body;
  if (m.id === 'passaggio') body = '<p class="gm-mx-empty">파사지오는 참고로만 봐요 · ' + e(G.PASSAGGIO_NOTE) + '. 곡별 결과는 리포트에 있어요.</p>';
  else if (pts.length < 2) body = '<p class="gm-mx-empty" data-gm-mx-empty>' + (raw.length ? '다른 ' + (unit === '하루' ? '날' : unit) + '에 잰 녹음이 쌓이면 흐름을 그려요.' : wk ? '이 주에 잰 녹음이 아직 없어요.' : '이 기간에 잰 녹음이 아직 없어요.') + '</p>';
  else body = flowSvg(m, o, pts, raw.length) + '<p class="gm-mx-unit" data-gm-mx-unit>점 하나 = ' + e(unit) + ' 평균' + (wk ? ' · ' + (wk.current ? '이번 주' : GM.md(wk.from) + ' 주') : '') + '</p>';
  // 처음 · 최고 are of the averaged points (one stray take is not the best); 평균 and the count are of every take.
  const st = {...ME.stats(pts.map(p => p.value), m.direction), avg:ME.stats(raw.map(p => p.value)).avg, count:raw.length}, val = x => e(valueText(m.id, x).replace(/ cent$/, ''));
  const stats = st.count && m.id !== 'passaggio' ? '<p class="gm-mx-stats" data-gm-mx-stats><span>처음 <b>' + val(st.first) + '</b></span><span>평균 <b>' + val(m.id === 'range' ? Math.round(st.avg / 100) * 100 : st.avg) + '</b></span><span>' + (m.direction ? '최고' : '가장 높음') + ' <b>' + val(st.best) + '</b></span><span>녹음 ' + st.count + '개</span></p>' +
    '<p class="gm-note gm-mx-basis" data-gm-mx-basis>' + (m.id === 'range' ? '' : '위 큰 숫자는 ' + (o.mp ? '월별' : '전체') + ' 리포트가 견준 곡의 평균이에요. ') + '처음·평균·' + (m.direction ? '최고' : '가장 높음') + '는 그래프에 그린 녹음 ' + st.count + '개로 냈어요' + (/ cent$/.test(valueText(m.id, st.first)) ? ' · 단위 cent' : '') + '.</p>' : '';
  return '<div class="gm-mx-flow" data-gm-mx-flow="' + m.id + '">' + head + body + stats + '</div>';
}
function metricsHtml(v) {
  const o = v.o, sel = selected(v).id;
  return '<section class="gm-card gm-mx" data-gm-section="metrics" aria-labelledby="gm-mx-title"><h2 id="gm-mx-title" class="gm-sr">지표 6가지</h2>' +
    (v.period.kind === 'week' && o.mp ? '<p class="gm-note gm-mx-month" data-gm-mx-month>' + Number(o.mp.from.slice(5, 7)) + '월 기준 숫자예요 · 흐름은 이 주만 그려요</p>' : '') +
    '<div class="gm-mx-tiles" role="group" aria-label="지표 고르기">' + o.metrics.map(m => {
      const arrow = m.id === 'passaggio' || !m.compared ? '' : ARROW[m.state] || '';
      return '<button type="button" class="gm-mx-tile" data-gm-metric="' + m.id + '" aria-pressed="' + (m.id === sel) + '"><span>' + e(SHORT[m.id] || m.title) + '</span><b>' + e(shownValue(m, o)).replace(/ cent$/, '<small class="gm-u"> cent</small>') + (arrow ? ' <small>' + arrow + '</small>' : '') + '</b></button>';
    }).join('') + '</div><div class="gm-mx-rule"></div>' + flowHtml(v) + '</section>';
}
/* 어느 곡에서 변했나: the chosen measure per song in the period's comparison (the report's own per-song rows) */
const WHERE_ORDER = ['better', 'worse', 'mixed', 'changed', 'similar'];
/** The chosen measure's per-song rows: the report's (song takes only) — with the 연습 녹음 포함 switch on, the same
 * comparison with 연습실 · 트레이닝 takes in (V.monthlyGrowthDetail / V.growthOverallFor with practice, read-only). */
function whereRows(v, m) {
  if (!v.practice || m.id === 'passaggio') return m.rows || [];
  const o = v.o, key = v.period.kind + ':' + v.period.from + ':' + (o.mp?.from || '');
  if (v.pracRows?.key !== key) {
    let list = [];
    try {
      if (o.mp) list = (V.monthlyGrowthDetail?.(v.items, {month:o.mp.from.slice(0, 7), practice:true})?.rows || []).map(r => ({id:r.d.id, rows:r.agg?.rows || []}));
      else list = (V.growthOverallFor?.(v.items, {practice:true})?.metrics || []).map(x => ({id:x.id, rows:x.rows || []}));
    } catch (error) { console.error(error); }
    v.pracRows = {key, list};
  }
  return v.pracRows.list.find(x => x.id === m.id)?.rows || [];
}
function whereHtml(v) {
  const o = v.o, m = selected(v), month = o.mp || null, all = whereRows(v, m);
  const rows = all.filter(x => WHERE_ORDER.includes(x.state) && x.songId && x.before != null && x.after != null)
    .sort((a, b) => WHERE_ORDER.indexOf(a.state) - WHERE_ORDER.indexOf(b.state) || String(a.title || '').localeCompare(String(b.title || ''), 'ko'));
  const held = all.filter(x => x.state === 'hold').length;
  const body = m.id === 'passaggio' ? '<p class="gm-empty" data-gm-where-empty>파사지오는 곡끼리 견주지 않고 참고로만 봐요.</p>'
    : rows.length ? '<ul class="gm-where">' + rows.map(x => '<li><a href="' + e(songHref(x.songId, month)) + '" data-gm-where="' + e(x.songId) + '" data-state="' + x.state + '"><span class="gm-where-name">' + e(x.title || V.songTitle(x.songId) || '곡') + '</span>' +
        '<span class="gm-where-vals"><span>' + e(pairText(m.id, x)[0]) + '</span><i aria-hidden="true">→</i><b>' + e(pairText(m.id, x)[1]) + '</b></span><span class="gm-where-word">' + e(STATE_WORD[x.state] || '') + '</span>' + chevS + '</a></li>').join('') + '</ul>'
    : '<p class="gm-empty" data-gm-where-empty>' + (month ? '이 기간에 지난달 녹음과 견줄 수 있는 같은 곡이 없어요.' : '처음과 최근을 견줄 수 있는 곡이 아직 없어요.') + '</p>';
  const note = v.practice ? '연습실·트레이닝 연습 녹음도 넣어 견줘요. 끄면 리포트와 같은 기준이에요.' : '곡 녹음만 견줘요. 켜면 연습실·트레이닝 연습 녹음도 넣어요.';
  return '<section class="gm-card gm-where-card" data-gm-section="where" aria-labelledby="gm-where-title"><header class="gm-card-head"><h2 id="gm-where-title">어느 곡에서 변했나</h2><span data-gm-where-metric>' + e(m.title) + '</span></header>' + body +
    (held && m.id !== 'passaggio' ? '<p class="gm-note" data-gm-where-held>판정 보류 ' + held + '곡 · 녹음 방법이나 분석 버전이 달라 견주지 않았어요.</p>' : '') +
    '<div class="gm-where-switch"><label class="gm-switch"><input type="checkbox" role="switch" data-gm-practice' + (v.practice ? ' checked' : '') + '><span>연습 녹음 포함</span></label>' +
    '<p class="gm-note" data-gm-practice-note>' + e(note) + '</p></div>' +
    '<details class="gm-wfold" data-gm-where-more' + (v.whereOpen ? ' open' : '') + '><summary class="gm-wfold-sum"><span><strong>곡별로 달라진 것</strong><small>곡마다 한 줄 · 두 녹음 듣기</small></span>' + chevD + '</summary>' +
    '<div class="gm-wfold-body" data-gm-where-body></div></details></section>';
}
/* 음역: this month's (a week's month) and last month's observed range from the 음역 model (app/growth-range-model.js) */
function rangeHtml(v) {
  const o = v.o, UI = window.VzipGrowthRangeUI;
  let months = [];
  try { months = UI?.model?.(v.items, {all:true})?.months || []; } catch (error) { console.error(error); }
  const has = x => !!(x?.n && x.low && x.high);
  let now = null, before = null, nowName = '', beforeName = '';
  if (o.mp) {
    const key = o.mp.from.slice(0, 7), prev = o.mp.prev.from.slice(0, 7);
    now = months.find(x => x.month === key); before = months.find(x => x.month === prev);
    nowName = o.mp.from === GM.period('month', o.today).from ? '이번 달' : monthWord(o.mp); beforeName = '지난달';
  } else {
    const all = months.filter(has); now = all.at(-1) || null; before = all.length > 1 ? all[0] : null; nowName = '최근'; beforeName = '처음';
  }
  const span = x => x.low.note === x.high.note ? x.low.note : x.low.note + '–' + x.high.note;
  const top = x => x?.n && (x.high || x.low);   // only one end kept by enough recordings: said as it is, never filled in
  let body, side = '';
  if (!has(now) && top(now)) {
    const end = x => x.high ? '자주 닿은 최고음 ' + x.high.note : '자주 닿은 최저음 ' + x.low.note;
    body = '<p class="gm-range-text" data-gm-range-line>' + e(nowName + ' ' + end(now) + (top(before) ? ' · ' + beforeName + ' ' + end(before) : '')) + '</p>';
    side = '한쪽 끝만 셌어요';
  } else if (!has(now)) body = '<p class="gm-empty" data-gm-range-empty>이 기간에 음역을 셀 수 있는 녹음이 없어요.</p>';
  else {
    const both = has(before), lo = Math.min(now.low.midi, both ? before.low.midi : Infinity) - 1, hi = Math.max(now.high.midi, both ? before.high.midi : -Infinity) + 1;
    const pos = n => ((n - lo) / (hi - lo) * 100).toFixed(1) + '%', wid = x => Math.max(1.5, (x.high.midi - x.low.midi) / (hi - lo) * 100).toFixed(1) + '%';
    if (both) { const d = (now.high.midi - now.low.midi) - (before.high.midi - before.low.midi); side = d > 0 ? '반음 ' + d + '개 넓어졌어요' : d < 0 ? '반음 ' + -d + '개 좁아졌어요' : '폭은 같아요'; }
    else side = '견줄 ' + beforeName + ' 값 없음';
    body = '<div class="gm-range-bar" aria-hidden="true">' + (both ? '<i class="was" style="left:' + pos(before.low.midi) + ';width:' + wid(before) + '"></i>' : '') + '<i class="now" style="left:' + pos(now.low.midi) + ';width:' + wid(now) + '"></i></div>' +
      '<p class="gm-range-line" data-gm-range-line><span>' + e(G.noteName(lo + 1)) + '</span><span>' + e((both ? beforeName + ' ' + span(before) + ' · ' : '') + nowName + ' ' + span(now)) + '</span><span>' + e(G.noteName(hi - 1)) + '</span></p>';
  }
  return '<section class="gm-card gm-range" data-gm-section="range" aria-labelledby="gm-range-title"><header class="gm-card-head"><h2 id="gm-range-title">음역</h2>' + (side ? '<span data-gm-range-side>' + e(side) + '</span>' : '') + '</header>' + body +
    '<p class="gm-note">녹음에서 자주 닿은 음이에요. 부른 곡에 따라 달라지고, 실력 판정이 아니에요.</p>' + moreLink('#/growth-report/all', '음역 흐름 자세히', ' data-gm-range-more') + '</section>';
}

/* ---------- the period control ---------- */
const PILL = (p, today) => {
  if (p.kind === 'all') return '전체';
  if (p.kind === 'week') return p.current ? '이번 주' : GM.md(p.from) + ' 주';
  const m = Number(p.from.slice(5, 7)) + '월';
  return p.current ? '이번 달 · ' + m : (p.from.slice(0, 4) !== today.slice(0, 4) ? p.from.slice(0, 4) + '년 ' : '') + m;
};
/** 주 · 월 · 전체 and ‹ ›: behind the header pill on 요약 · 지표; on 기간 리포트 always shown, as pill tabs (no track). */
function barHtml(v) {
  const p = v.period, k = p.kind, first = v.first || '', open = v.periodOpen || !ROUTE_TABS.includes(v.page);
  const prev = k !== 'all' && !!first && first < p.from, next = k !== 'all' && !p.current;
  const arrow = (dir, on) => '<button type="button" class="gm-step-btn" data-gm-move="' + dir + '" aria-label="' + (dir < 0 ? '이전 ' : '다음 ') + WORDS[k].step + '"' + (on ? '' : ' disabled') + '><i class="ph ph-caret-' + (dir < 0 ? 'left' : 'right') + '" aria-hidden="true"></i></button>';
  if (v.page === 'report') return '<div class="gm-rp-bar" id="gm-period-panel" data-gm-period-panel><div class="gm-rp-tabs" role="group" aria-label="리포트 기간">' +
    PERIODS.map(([key, label]) => '<button type="button" class="gm-rp-tab' + (key === k ? ' active' : '') + '" data-gm-period="' + key + '" aria-pressed="' + (key === k) + '">' + label + '</button>').join('') + '</div>' +
    '<div class="gm-step gm-rp-step" data-gm-step>' + (k === 'all' ? '' : arrow(-1, prev)) + '<p class="gm-label" data-gm-label>' + e(k === 'all' ? '처음부터 지금까지' : p.label) + (k !== 'all' && p.current ? ' <small>' + (k === 'week' ? '이번 주' : '이번 달') + '</small>' : '') + '</p>' + (k === 'all' ? '' : arrow(1, next)) + '</div></div>';
  return '<div class="gm-period-panel" id="gm-period-panel" data-gm-period-panel' + (open ? '' : ' hidden') + '><div class="gm-bar"><div class="growth-view-tabs growth-range gm-period" role="group" aria-label="성장 기간"><span class="growth-range-label" aria-hidden="true">기간</span>' +
    PERIODS.map(([key, label]) => '<button type="button" data-gm-period="' + key + '" aria-pressed="' + (key === k) + '" class="' + (key === k ? 'active' : '') + '">' + label + '</button>').join('') + '</div>' +
    '<div class="gm-step" data-gm-step>' + (k === 'all' ? '' : arrow(-1, prev)) + '<p class="gm-label" data-gm-label>' + e(p.label) + (k !== 'all' && p.current ? ' <small>' + (k === 'week' ? '이번 주' : '이번 달') + '</small>' : '') + '</p>' + (k === 'all' ? '' : arrow(1, next)) + '</div></div></div>';
}
/** The period pill in the header of 요약 and 지표 (it opens 주 · 월 · 전체 and ‹ ›). */
function paintPill(v) {
  const slot = document.querySelector('#top [data-gm-period-slot]');
  if (!slot || !ROUTE_TABS.includes(v.page)) return;
  slot.innerHTML = '<button type="button" class="gm-period-pill" data-gm-period-open aria-controls="gm-period-panel" aria-expanded="' + !!v.periodOpen + '" aria-label="기간 ' + e(v.period.label) + ', 바꾸기">' +
    '<span data-gm-pill-text>' + e(PILL(v.period, todayOf())) + '</span>' + chevD + '</button>';
  slot.querySelector('[data-gm-period-open]').onclick = ev => {
    v.periodOpen = !v.periodOpen;
    ev.currentTarget.setAttribute('aria-expanded', String(v.periodOpen));
    const panel = v.host.querySelector('[data-gm-period-panel]');
    if (panel) panel.hidden = !v.periodOpen;
    if (v.periodOpen) panel?.querySelector('[data-gm-period][aria-pressed="true"]')?.focus({preventScroll:true});
  };
}
/** 요약 · 지표 tab links carry a past period, so moving between them keeps it. */
function paintTabs(v) {
  if (!ROUTE_TABS.includes(v.page)) return;
  for (const page of ROUTE_TABS) { const a = document.querySelector('.growth-top-tabs a[data-growth-tab="' + page + '"]'); if (a) a.setAttribute('href', tabHref(v.period, page)); }
}
/** The title of the report page (the header): ONE 기간 리포트 for 주 · 월 · 전체 — the tabs and ‹ › say which. */
const reportTitle = () => '기간 리포트';
/** The report of the period (what #/growth-flow showed), mounted by its own renderer. */
function mountReport(v) {
  const box = v.host.querySelector('[data-gm-report]'), p = v.period;
  if (!box) return;
  V.growthReport?.leave?.(); V.weeklySummary?.leave?.();
  if (p.kind === 'week') { V.weeklySummary?.mount(box, {week:p.from}); return; }
  const key = v.reportKey;
  Promise.resolve(V.growthReport?.mount(box, {kind:p.kind, month:p.from.slice(0, 7), onMonth:key => go(v, periodAt('month', key + '-01'))}))
    .catch(() => {}).then(() => {
      if (v.reportKey !== key || view !== v || !v.host.isConnected || !v.askAi) return;
      // ?ai=1 (요약's AI 종합, 리포트's AI 종합 받기): the report's own button, which says what it sends before anything goes.
      v.askAi = false;
      const run = box.querySelector(p.kind === 'all' ? '[data-overall-ai-run]' : '[data-monthly-ai-run]');
      if (!run) return;
      run.closest('[data-monthly-ai],[data-overall-ai]')?.scrollIntoView({behavior:reduced() ? 'auto' : 'smooth', block:'start'});
      run.click();
    });
}
/** To another period: drawn again, the address replaced (no new history entry). */
function go(v, p) {
  v.period = p;
  if (ROUTE_TABS.includes(v.page)) V.growthPeriod?.set(p.kind);
  try { history.replaceState(null, '', hashOf(p, v.page)); } catch {}
  paint(v);
}
function paintWord(v) {
  const old = v.host.querySelector('[data-gm-section="word"]');
  if (!old || !v.o) return;
  const wrap = document.createElement('div'); wrap.innerHTML = wordHtml(v);
  const next = wrap.firstElementChild; old.replaceWith(next); bindWord(v, next);
}
function bindWord(v, box) {
  box.querySelector('[data-gm-suggest]')?.addEventListener('click', ev => {
    const it = v.next?.items?.find(x => x.id === ev.currentTarget.dataset.gmSuggest);
    if (it && V.nextPractice?.addGoal(it)) paintNext(v);
  });
}
const DISCLAIMER = '<p class="small muted growth-disclaimer">수치는 음성 측정에 기반한 참고 정보예요. 분석하지 않은 녹음에는 결과를 만들어 넣지 않고, 연습 시간은 직접 적은 시간만 더해요.</p>';
function paint(v) {
  if (!v.host.isConnected) return;
  const k = v.period.kind, key = k + ':' + v.period.from;
  let html = barHtml(v), kept = null;
  if (v.page === 'report') {
    // The report of the same period, already mounted (it reads the list itself): kept as it is, so a redraw (the list
    // loaded, a record added) never drops what is open or running in it.
    kept = v.reportKey === key ? v.host.querySelector('[data-gm-report]') : null;
    // 한 것 (이번 달에 한 것 …) is on 연습 시간 (#/practice-stats): one quiet link instead of the tiles.
    html += (k === 'week' ? '<p class="growth-flow-note" data-gm-week-ai><i class="ph ph-info" aria-hidden="true"></i><span>주간 AI 종합은 없어요. 월·전체 탭에서 AI 월간 종합 · AI 전체 종합을 받을 수 있어요.</span></p>' : '') +
      '<div class="gm-report ' + (k === 'week' ? 'ws-page' : 'growth-page') + '" data-gm-report="' + k + '"' + (k === 'week' ? ' data-weekly-summary' : ' data-growth') + '></div>' +
      moreLink('#/practice-stats', '이 기간에 한 것 · 연습 시간', ' data-gm-practice-stats');
  } else {
    try { v.o = ME ? overview(v) : null; } catch (error) { console.error(error); v.o = null; }
    if (v.page === 'summary') {
      v.next = v.ready ? nextModel(v) : undefined;
      const fresh = !!V.newAccount?.();
      html += firstChangeHtml(v) + (v.o ? wordHtml(v) + changedHtml(v) + (fresh ? '' : nextHtml(v)) + tilesHtml(v) : '') + levelHtml() + issuesHtml() + DISCLAIMER;
    } else {
      html += (v.o ? metricsHtml(v) + whereHtml(v) + rangeHtml(v) : '') +
        '<p class="gm-foot" data-gm-foot>숫자는 측정값이에요. 선생님 평가가 아니에요. <a href="#/growth-basis" data-gm-basis-link>분석 기준 ' + chevS + '</a></p>';
    }
  }
  v.host.innerHTML = html;
  paintPill(v); paintTabs(v);
  v.host.querySelectorAll('[data-gm-period]').forEach(b => b.onclick = () => {
    if (b.dataset.gmPeriod === v.period.kind) return;
    go(v, periodAt(b.dataset.gmPeriod));
    v.host.querySelector('[data-gm-period="' + v.period.kind + '"]')?.focus();
  });
  v.host.querySelectorAll('[data-gm-move]').forEach(b => b.onclick = () => {
    if (b.disabled) return;
    const p = v.period, dir = Number(b.dataset.gmMove);
    go(v, periodAt(p.kind, p.kind === 'week' ? shiftDay(p.from, 7 * dir) : dir < 0 ? shiftDay(p.from, -1) : shiftDay(p.to, 1)));
    (v.host.querySelector('[data-gm-move="' + dir + '"]:not([disabled])') || v.host.querySelector('[data-gm-move]:not([disabled])'))?.focus();
  });
  const word = v.host.querySelector('[data-gm-section="word"]');
  if (word) bindWord(v, word);
  const next = v.host.querySelector('[data-gm-section="next"]');
  if (next) bindNext(v, next);
  v.host.querySelectorAll('[data-gm-metric]').forEach(b => b.onclick = () => {
    chosenMetric = b.dataset.gmMetric;
    v.host.querySelectorAll('[data-gm-metric]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    const old = v.host.querySelector('[data-gm-mx-flow]'), wrap = document.createElement('div');
    wrap.innerHTML = flowHtml(v); old?.replaceWith(wrap.firstElementChild);
    paintWhere(v);   // 어느 곡에서 변했나 follows the chosen tile
  });
  const where = v.host.querySelector('[data-gm-section="where"]');
  if (where) bindWhere(v, where);
  if (v.page === 'report') {
    if (kept) v.host.querySelector('[data-gm-report]')?.replaceWith(kept);
    else { v.reportKey = key; mountReport(v); }
  }
}
/** The 발성 정밀 측정 results of this account (read-only, this device), for 다음 연습; null when there is no store. */
async function readPrecision() {
  if (!window.VzipPrecisionStore) return null;
  const owner = window.vzipCloudUserId?.() || window.VzipAccountScope?.owner || 'local';
  try { return (await window.VzipPrecisionStore.list(owner)).map(r => r.result).filter(Boolean); } catch { return null; }
}
/** page: summary | metrics | report; ask: {kind, at, focus, ai} from the address; without it, this device's period, now. */
async function mount(host, page, ask = null) {
  const my = ++request;
  const kept = view?.page === page ? view : null;
  const period = ask ? periodAt(ask.kind, ask.at) : kept ? kept.period : periodAt(V.growthPeriod?.get() || 'month');
  let song = load(SONG_KEY);
  if (song && !V.song(song)) song = '';
  const cached = M.cached?.() || [];
  view = {host, page, items:cached, period, practice:load(PRACTICE_KEY) === '1', song, results:null, next:undefined, ready:false,
    periodOpen:!!kept?.periodOpen && ROUTE_TABS.includes(page), focus:ask?.focus || '', whereOpen:!!ask?.focus || !!kept?.whereOpen, askAi:!!ask?.ai, first:firstDay(cached)};
  if (ask?.ai) try { history.replaceState(null, '', hashOf(period, page)); } catch {}
  if (cached.length) paint(view); else host.innerHTML = (window.VZ.loadingRows?.() ?? '<p class="muted" role="status">불러오는 중…</p>');
  let items;
  try { items = await M.list(); } catch (error) { items = cached; if (!cached.length && my === request && host.isConnected) host.insertAdjacentHTML('afterbegin', '<p class="growth-hub-note" role="status">녹음 목록을 불러오지 못해 녹음·변화 항목은 빠졌을 수 있어요.</p>'); }
  if (my !== request || !host.isConnected) return;
  // 월별 리포트 keeps last months' reports by itself when 성장 opens (app/monthly-growth.js); 다음 연습 reads the latest one.
  if (page === 'summary') { try { V.growthReport?.archive?.(items); } catch (error) { console.error(error); } view.ready = true; }
  if (items !== cached || !cached.length || page === 'summary') { view.items = items; view.first = firstDay(items); paint(view); }
  if (page !== 'summary') return;
  const results = await readPrecision();
  if (my !== request || !host.isConnected || !Array.isArray(results)) return;
  view.results = results; paintNext(view);
}
const isDay = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
const KINDS = ['week', 'month', 'all'];
/** The period an address names: ?period= (&week= | &month=). */
function askOf(q) {
  const kind = q?.get('period'), month = q?.get('month') || '', week = q?.get('week') || '';
  if (!KINDS.includes(kind)) return null;
  return {kind, at:kind === 'week' && isDay(week) ? week : kind === 'month' && /^\d{4}-\d{2}$/.test(month) ? month + '-01' : ''};
}
const header = withPeriod => V.growthHub?.header?.(withPeriod) || '';
for (const page of ROUTE_TABS) V.route(ROUTE[page], {title:'성장', tab:'growth', noAutoRefresh:true, noSettings:true,
  render:() => (V.growthTabs?.(page) || '') + '<div class="gm" data-growth-month data-gm-page="' + page + '"></div>',
  actions:() => header(true),
  mount(main, r) {
    // Older addresses lead to where their content is now (one history entry, replaced).
    if (page === 'summary') {
      // #/vocal-growth/training (the former 보컬 트레이닝): practice is on 오늘 › 연습하기 now.
      if (r?.params?.[0] === 'training') { V.homeShow?.('practice'); location.replace('#/home'); return; }
      if (r?.params?.[0] === 'analysis') { location.replace('#/vocal-analysis'); return; }
      const q = r?.query, gc = q?.get('gc') || '';
      // ?mode=monthly (결과 리포트 월별) is the month of 요약.
      if (q?.get('mode') === 'monthly') { location.replace('#/vocal-growth?period=month'); return; }
      // ?changes=1 and ?gc= (무엇이 달라졌나 of a song) were 곡마다 자세히: it is 지표 › 어느 곡에서 변했나 now.
      if (gc || q?.get('changes') === '1') { location.replace(metricsHash(q, gc)); return; }
    }
    let ask = askOf(r?.query);
    // 지표 &gc=<songId>: 곡별로 달라진 것 opened at that song (전체 when the address names no period).
    const gc = page === 'metrics' ? r?.query?.get('gc') || '' : '';
    if (gc) ask = {...(ask || {kind:'all', at:''}), focus:gc};
    if (ask) V.growthPeriod?.set(ask.kind);
    mount(main.querySelector('[data-growth-month]'), page, ask);
  },
  leave() { request++; }
});
/** 지표 at the period an old 곡마다 자세히 address named (gc: that song's line, 전체 when no period was named). */
function metricsHash(q, gc = '') {
  const a = askOf(q) || {kind:gc ? 'all' : V.growthPeriod?.get() || 'month', at:''};
  return hashOf(periodAt(a.kind, a.at), 'metrics') + (gc ? '&gc=' + encodeURIComponent(gc) : '');
}
/** 곡마다 자세히 (#/growth-changes) went into 지표 › 어느 곡에서 변했나 (성장 하위 화면 합치기 2번): its address leads there. */
V.route('growth-changes', {title:'지표', tab:'growth', noAutoRefresh:true, render:() => '',
  mount(main, r) { location.replace(metricsHash(r?.query, r?.query?.get('gc') || '')); }
});
/** A period's report page (#/growth-report/<kind>[/<at>]): the route is the 리포트 screen's (app/growth-lab.js), which
 * hands an address with a period here. */
V.growthPeriodPage = {
  ask(r) {
    const [kind, at = ''] = r?.params || [];
    if (!KINDS.includes(kind)) return null;
    return {kind, at:kind === 'week' && isDay(at) ? at : kind === 'month' && /^\d{4}-\d{2}$/.test(at) ? at + '-01' : '', ai:r?.query?.get('ai') === '1'};
  },
  title(r) { return V.growthPeriodPage.ask(r) ? reportTitle() : '리포트'; },
  render:() => '<div class="gm gm-sub" data-growth-month data-gm-page="report"></div>',
  mount(main, r) { mount(main.querySelector('[data-growth-month]'), 'report', V.growthPeriodPage.ask(r)); },
  leave() { request++; V.growthReport?.leave?.(); V.weeklySummary?.leave?.(); }
};
/** 연습 구성 (곡 · 기본기 · 녹음한 길이) of a span, for 연습 시간 자세히 (#/practice-stats, app/views-more.js). */
V.growthMixHtml = (items, span, title = '연습 구성') => {
  if (!ME) return '';
  const gone = goneMedia();
  let x = null;
  try { x = ME.mix(V.db, (items || []).filter(m => m && !gone.has(String(m.id))).map(m => ({date:V.growthDataset.dateOf(m), seconds:m.durationSeconds})), span); } catch (error) { console.error(error); }
  const time = n => GM.minutesText(Math.round(n));
  // 합계 = 곡 + 기본기, the practice minutes every screen shows (P4). 녹음한 길이 is its own reference line, outside it.
  const bars = x && x.total > 0 ? [['song', '곡', x.song], ['basic', '기본기', x.basic]].map(([key, label, n]) => {
    const pct = Math.round(n / x.total * 100);
    return '<div class="gm-mix-row" data-gm-mix="' + key + '"><div class="gm-mix-bar"><i style="width:' + pct + '%"></i><span' + (pct >= 30 ? ' class="on"' : '') + '>' + label + ' · ' + pct + '%</span></div><b>' + time(n) + '</b></div>';
  }).join('') : '';
  const rec = x && x.rec > 0 ? '<p class="gm-mix-ref" data-gm-mix-ref>녹음한 길이 ' + time(x.rec) + ' (참고 · 합계에 넣지 않아요)</p>' : '';
  const body = bars || rec ? bars + rec : '<p class="gm-empty" data-gm-mix-empty>이 기간에 적은 연습 시간이나 녹음이 아직 없어요.</p>';
  return '<section class="gm-card gm-mix" data-gm-section="mix" aria-labelledby="gm-mix-title"><header class="gm-card-head"><h2 id="gm-mix-title">' + e(title) + '</h2>' +
    (x && x.total > 0 ? '<span data-gm-mix-total>합계 ' + time(x.total) + '</span>' : '') + '</header>' + body +
    '<p class="gm-mix-note">곡·기본기는 직접 적은 연습 시간이에요. 곡 녹음만 하고 시간을 적지 않은 날은 그 곡 녹음 길이로 세요. 아래 ‘녹음한 길이’는 참고라 합계에 더하지 않아요.</p></section>';
};
const here = () => document.querySelector('[data-growth-month]') && view?.host?.isConnected ? view : null;
// A recording added or analysed meanwhile: everything again, at the same period.
for (const name of ['vzip:analysis-saved', 'vzip:v6-media']) window.addEventListener(name, () => { const v = here(); if (v) mount(v.host, v.page, {kind:v.period.kind, at:v.period.from}); });
window.addEventListener('vzip:data-changed', () => {
  const v = here();
  if (!v) return;
  const swap = (sel, html) => { const old = v.host.querySelector(sel); if (!old || !html) return; const wrap = document.createElement('div'); wrap.innerHTML = html; if (wrap.firstElementChild) old.replaceWith(wrap.firstElementChild); };
  // 연습량 · 목 상태 · 다음 연습 · 단계 read the records: drawn again in place (a report stays as it is).
  if (v.page !== 'summary') return;
  try { if (ME) v.o = overview(v); } catch (error) { console.error(error); }
  if (v.o) swap('[data-gm-section="tiles"]', tilesHtml(v));
  swap('[data-gm-section="level"]', levelHtml());
  // 레슨 지적 (app/issues.js): a card that was not there yet (the first problem made elsewhere) waits for the next draw.
  swap('[data-gm-section="lesson-issues"]', issuesHtml());
  paintNext(v);
});
})();
