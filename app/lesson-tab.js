/* 레슨 탭 (owner 2026-12-06, "레슨 탭이랑 처음 설정 질문도 만들어줘"; D1 changed: the dock is 오늘 · 내 곡 · 레슨 · 성장).
 *   #/lesson-home   the 레슨 tab: the next lesson (and 레슨권 left when fees = yes), 지난 레슨 → 다음 레슨, the 디렉션 list.
 *   VZ.lessonProfile  the person's answer (app/lesson-profile-model.js): state() reads, set() writes after a tap only.
 *   VZ.lessonSettingsRows / VZ.lessonSettingsMount  설정 › 연습: 레슨 받아요 · 레슨비 기록 switches, 레슨 질문 다시 보기.
 *   VZ.lessonHomeRow  오늘: ONE compact row (next lesson · progress · 레슨권 n회), replaced by the lesson-day card
 *                     (app/lesson-day.js) on the day before and the day of a lesson.
 * Reading never writes: the billing ledger is only read (VZ.billingLedger), the 디렉션 come from app/issue-model.js and
 * the repeat rule from app/lesson-repeat-model.js. Colours: the accent family and greys only (owner 2026-12-06); the
 * warning colours only when the 레슨권 are used up. */
(() => {
'use strict';
const VZ = window.VZ, P = window.VzipLessonProfile;
if (!VZ || !P) return;
const esc = VZ.esc, IM = () => window.VzipIssueModel, R = () => window.VzipLessonRepeat, T = () => window.VzipPracticeTime;
const PW = () => window.VzipPointWord || {NOUN:'디렉션'};
const noun = () => PW().NOUN || '디렉션';
/** The noun with its particle ('이/가' → 디렉션이 / 챌린지가), from app/point-word.js when it can say it. */
const nounJ = pair => { try { if (PW().of) return PW().of(pair); } catch {} return noun() + pair.split('/')[0]; };
const DOW = '일월화수목금토';
const md = ymd => { const d = VZ.parseYmd(ymd); return d ? (d.getMonth() + 1) + '/' + d.getDate() : ''; };
const dow = ymd => { const d = VZ.parseYmd(ymd); return d ? DOW[d.getDay()] : ''; };
const count = units => String(Math.round(Number(units) || 0) / 100);
const dayOf = ms => VZ.dayOfMs(ms);

/* ---------- the answer ---------- */
// The billing ledger, as far as it matters for the answer: true (has records) | false (none) | null (not read / failed).
let billing = null, billingRead = null;
function readBilling() {
  if (billingRead) return billingRead;
  billingRead = (VZ.billingDeletionLedger ? VZ.billingDeletionLedger() : Promise.resolve(null))
    .then(doc => { billing = P.ledgerUsed(doc); return billing; }, () => { billing = null; return null; })
    .finally(() => { setTimeout(() => { billingRead = null; }, 30000); });
  return billingRead;
}
VZ.lessonProfile = {
  /** {lessons, fees, since, source, ask} — reading writes nothing. */
  state:() => P.state(VZ.db, {billing}),
  /** Reads the ledger once (≤ every 30 s) and resolves to the state with it. A failed read leaves billing unknown. */
  async load() { await readBilling(); return P.state(VZ.db, {billing}); },
  /** After a tap: writes the answer row through VZ.change. patch {lessons?, fees?, since?}. */
  set(patch) {
    try { P.write(structuredClone(VZ.db), patch); } catch (error) { VZ.toast(error.message, 'error'); return false; }
    return VZ.change(d => { P.write(d, patch, {now:Date.now(), base:P.state(d, {billing})}); });
  },
  billingKnown:() => billing
};
const feesOn = () => P.feesOn(VZ.lessonProfile.state());

/* ---------- pieces shared by the tab and 오늘 ---------- */
/** "내일 화 19:00" / "12/15 화 19:00" / "오늘 19:00". */
function whenText(l) {
  const n = VZ.daysBetween(VZ.today(), l.date), day = n === 0 ? '오늘' : n === 1 ? '내일 ' + dow(l.date) : md(l.date) + ' ' + dow(l.date);
  return [day, l.startTime || ''].filter(Boolean).join(' ');
}
/** "3일 뒤" (오늘 row). */
const afterText = l => { const n = VZ.daysBetween(VZ.today(), l.date); return n === 0 ? '오늘' : n === 1 ? '내일' : n > 1 ? n + '일 뒤' : ''; };
/** {left, total, level} in 1/100 회 from the ledger, or null (no pass, or not read). Read only. */
async function passInfo() {
  const doc = await VZ.billingLedger?.().catch(() => null);
  if (!doc) return null;
  return P.passes(doc, VZ.billingRemaining?.(doc) ?? null);
}
/** The summary's counts and its lines. → {kicker, title, sub} or null. */
function summary(next, last) {
  const p = P.progress(VZ.db, {IM:IM(), T:T(), last, today:VZ.today(), dayOf});
  if (!p) return null;
  const parts = [];
  if (p.homework) parts.push('숙제 ' + p.homework.done + '/' + p.homework.total);
  if (p.practices) parts.push('연습 ' + p.practices + '번');
  if (p.takes) parts.push('전·후 녹음 ' + p.takes + '개');
  const title = p.directions ? noun() + ' ' + p.directions.total + '개 중 ' + p.directions.tried + '개 해 봤어요'
    : parts.length ? '지난 레슨 뒤로 한 것' : '지난 레슨 뒤로 아직 남긴 기록이 없어요';
  return {kicker:md(last.date) + ' 레슨 → ' + (next ? md(next.date) + ' 레슨' : '오늘'), title, sub:parts.join(' · '), p};
}

/* ---------- #/lesson-home ---------- */
let segment = 'doing';
const STATUS_ICON = {relapsed:'arrow-counter-clockwise', stable:'check'};
function lessonCard(next, info) {
  const fee = feesOn(), level = fee && info ? info.level : '';
  const rep = next ? P.repeatDates(VZ.db, next, R()) : {every:0, dates:[]};
  const head = next
    ? '<a class="lt-next" href="#/lessons" data-lt-next aria-label="' + esc('다음 레슨, ' + whenText(next) + (next.teacher ? ', ' + next.teacher : '') + ', 레슨 목록 보기') + '"><span class="lt-ico" aria-hidden="true"><i class="ph ph-chalkboard-teacher"></i></span><span class="lt-next-words"><small>' + esc(['다음 레슨', next.teacher].filter(Boolean).join(' · ')) + '</small><strong>' + esc(whenText(next)) + '</strong></span><i class="ph ph-caret-right chev" aria-hidden="true"></i></a>'
    : '<a class="lt-next" href="#/lessons" data-lt-next><span class="lt-ico" aria-hidden="true"><i class="ph ph-chalkboard-teacher"></i></span><span class="lt-next-words"><small>다음 레슨</small><strong>아직 정하지 않았어요</strong></span><i class="ph ph-caret-right chev" aria-hidden="true"></i></a>';
  if (level === 'empty') {
    return '<section class="card lt-card" data-lt-lesson data-level="empty"><div class="lt-next lt-empty-head"><span class="lt-ico" aria-hidden="true"><i class="ph ph-receipt"></i></span><span class="lt-next-words"><small>' + esc(next ? '다음 레슨 · ' + whenText(next) : '레슨권') + '</small><strong>레슨권을 다 썼어요</strong></span></div>' +
      '<p class="lt-empty-text">새로 낸 레슨비를 적으면 남은 횟수가 다시 보여요.</p><a class="btn block" href="billing/?open=payment" data-lt-pay>결제 등록</a></section>';
  }
  const bar = fee && info ? '<div class="lt-pass" data-lt-pass data-level="' + info.level + '"><div class="lt-pass-line"><span>레슨권</span><span><b>' + (info.level === 'low' ? count(info.left) + '회 남음 · 곧 소진' : count(info.left) + '회 남음') + '</b> / ' + count(info.total) + '회</span></div>' +
    '<div class="lt-bar" role="progressbar" aria-label="남은 레슨권" aria-valuemin="0" aria-valuemax="' + count(info.total) + '" aria-valuenow="' + count(info.left) + '"><span style="width:' + Math.max(0, Math.min(100, info.total ? info.left / info.total * 100 : 0)).toFixed(1) + '%"></span></div></div>' : '';
  const chips = rep.every ? '<div class="lt-chips" data-lt-repeat="' + rep.every + '">' + rep.dates.map((d, i) => '<span class="lt-chip' + (i ? '' : ' on') + '">' + esc(md(d) + ' ' + dow(d)) + '</span>').join('') + '<span class="lt-chip"><i class="ph ph-repeat" aria-hidden="true"></i>' + (rep.every === 14 ? '2주마다' : '매주') + '</span></div>' : '';
  return '<section class="card lt-card" data-lt-lesson data-level="' + (level || 'none') + '">' + head + bar + chips + '</section>';
}
function directionsHtml() {
  const M = IM(); if (!M) return '';
  const today = VZ.today(), all = M.tops(VZ.db).map(r => M.summary(VZ.db, r.id, {today, dayOf})).filter(Boolean).sort((a, b) => String(b.last).localeCompare(String(a.last)));
  if (!all.length) return '<section class="lt-dir" data-lt-directions><h2 class="sec">' + esc(noun()) + '</h2>' + VZ.empty('target', '아직 ' + nounJ('이/가') + ' 없어요. 레슨에서 받은 말을 레슨 화면이나 악보에 적으면 여기 모여요.') + '</section>';
  const n = k => all.filter(x => P.inSegment(k, x.status)).length, shown = all.filter(x => P.inSegment(segment, x.status));
  const row = x => {
    const song = x.songIds?.[0] ? VZ.songTitle(x.songIds[0]) : '';
    const sub = [song, x.trials ? '해 봄 ' + x.trials + '번' : x.count > 1 ? x.count + '번 받음' : ''].filter(Boolean).join(' · ') || '내가 찾은 ' + noun();
    return '<a class="item lt-dir-row" href="#/issue/' + encodeURIComponent(x.issueId) + '" data-lt-direction="' + esc(x.issueId) + '" data-status="' + esc(x.status) + '"><span class="lt-row-ico" aria-hidden="true"><i class="ph ph-' + (STATUS_ICON[x.status] || 'target') + '"></i></span><span class="item-main"><span class="item-title">' + esc(x.title) + '</span><span class="item-sub">' + esc(sub) + '</span></span><span class="lt-st" data-status="' + esc(x.status) + '">' + esc(M.statusName(x.status)) + '</span></a>';
  };
  return '<section class="lt-dir" data-lt-directions aria-label="' + esc(noun()) + '"><div class="seg lt-seg" role="group" aria-label="' + esc(noun()) + ' 나눠 보기">' + P.SEGMENTS.map(([k, label]) => '<button type="button" data-lt-seg="' + k + '" aria-pressed="' + (segment === k) + '">' + label + ' ' + n(k) + '</button>').join('') + '</div>' +
    (shown.length ? '<div class="list lt-dir-list">' + shown.map(row).join('') + '</div>' : '<p class="small muted lt-dir-none">' + (segment === 'stable' ? '아직 몸에 붙은 ' + nounJ('이/가') + ' 없어요. 상태를 안정화로 바꾸면 여기 모여요.' : '지금 하는 중인 ' + nounJ('이/가') + ' 없어요.') + '</p>') + '</section>';
}
function render() {
  const db = VZ.db, today = VZ.today(), next = P.nextLesson(db, today), last = P.lastLesson(db, today);
  const any = P.hasLessons(db), s = last ? summary(next, last) : null;
  const card = !any && !feesOn() ? VZ.empty('chalkboard-teacher', '아직 레슨 일정이 없어요. 다음 레슨 날을 적어 두면 여기서 준비하고 정리해요.', '<button type="button" class="btn sm" data-lt-add-empty>레슨 일정 추가</button>') : lessonCard(next, null);
  const sum = s ? '<section class="lt-sum" data-lt-summary><small>' + esc(s.kicker) + '</small><strong>' + esc(s.title) + '</strong>' + (s.sub ? '<span>' + esc(s.sub) + '</span>' : '') +
    '<div class="lt-sum-btns">' + (VZ.lessonDay ? '<a class="lt-sum-btn on" href="#/lesson-wrap/' + encodeURIComponent(last.id) + '" data-lt-wrap>레슨 정리</a>' : '') + (next ? '<a class="lt-sum-btn" href="#/lesson-prep/' + encodeURIComponent(next.id) + '" data-lt-prep>물어볼 것</a>' : '') + '</div></section>' : '';
  const past = any ? '<div class="list lt-past"><a class="item" href="#/lessons" data-lt-past><span class="lt-row-ico" aria-hidden="true"><i class="ph ph-list-bullets"></i></span><span class="item-main"><span class="item-title">지난 레슨</span><span class="item-sub">' + esc(last ? '마지막 ' + VZ.dateLabel(last.date) : '레슨 목록') + '</span></span><i class="ph ph-caret-right chev" aria-hidden="true"></i></a></div>' : '';
  return '<div class="lt" data-lesson-home><div data-lt-card-host>' + card + '</div>' + sum + directionsHtml() + past + '</div>';
}
VZ.route('lesson-home', {title:'레슨', tab:'lesson', noSettings:true,
  actions:() => (feesOn() ? '<a class="icon-btn" href="billing/" aria-label="레슨비 정산" data-lt-billing><i class="ph ph-receipt"></i></a>' : '') + '<button type="button" class="icon-btn" data-lt-add aria-label="레슨 일정 추가"><i class="ph ph-plus"></i></button>',
  render, mount(main) {
    const add = () => VZ.lessonSheet?.({});
    document.getElementById('top')?.querySelector('[data-lt-add]')?.addEventListener('click', add);
    main.querySelector('[data-lt-add-empty]')?.addEventListener('click', add);
    main.querySelectorAll('[data-lt-seg]').forEach(b => b.onclick = () => { segment = b.dataset.ltSeg; VZ.render(); });
    const host = main.querySelector('[data-lt-card-host]');
    // 레슨권 (read only) once the ledger is read; the billing answer too (an account with only a ledger counts as fees = yes).
    const was = feesOn();
    Promise.all([readBilling(), passInfo()]).then(([, info]) => {
      if (!host.isConnected) return;
      if (feesOn() !== was) { VZ.render(); return; }
      if (!feesOn() || !host.querySelector('[data-lt-lesson]')) return;
      const today = VZ.today();
      host.innerHTML = lessonCard(P.nextLesson(VZ.db, today), info);
    }).catch(() => {});
  }});

/* ---------- 설정 › 연습 ---------- */
VZ.lessonSettingsRows = () => {
  const st = VZ.lessonProfile.state(), on = P.lessonsOn(st), fee = P.feesOn(st);
  const sw = (key, label, value, disabled) => '<button type="button" class="switch lt-switch" role="switch" aria-checked="' + value + '" aria-label="' + label + '" data-lt-switch="' + key + '"' + (disabled ? ' disabled' : '') + '><span></span></button>';
  return '<div class="item" data-lt-setting="lessons"><i class="ph ph-chalkboard-teacher"></i><span class="item-main"><span class="item-title">레슨 받아요</span><span class="item-sub lt-help">끄면 하단 메뉴에서 레슨만 숨겨요. 레슨 기록은 지우지 않아요.</span></span>' + sw('lessons', '레슨 받아요', on, false) + '</div>' +
    '<div class="item" data-lt-setting="fees"><i class="ph ph-receipt"></i><span class="item-main"><span class="item-title">레슨비 기록</span><span class="item-sub lt-help">레슨권 남은 횟수와 레슨비 정산 버튼을 보여 줘요. 꺼도 정산 기록은 그대로예요.</span></span>' + sw('fees', '레슨비 기록', fee, !on) + '</div>' +
    (VZ.onboarding && window.VZIP_ONBOARDING_ENABLED !== false ? '<a class="item" href="#/onboarding?lesson=1" data-lt-ask-again><i class="ph ph-question"></i><span class="item-main"><span class="item-title">레슨 질문 다시 보기</span><span class="item-sub">레슨 · 다음 레슨 · 레슨비</span></span><i class="ph ph-caret-right chev"></i></a>' : '');
};
VZ.lessonSettingsMount = main => {
  main.querySelectorAll('[data-lt-switch]').forEach(b => b.onclick = () => {
    const key = b.dataset.ltSwitch, value = b.getAttribute('aria-checked') !== 'true';
    if (VZ.lessonProfile.set({[key]:value})) VZ.toast(key === 'lessons' ? (value ? '하단 메뉴에 레슨을 다시 보여요.' : '하단 메뉴에서 레슨을 숨겼어요. 기록은 그대로예요.') : (value ? '레슨권 남은 횟수를 보여요.' : '레슨비는 숨겼어요. 정산 기록은 그대로예요.'));
  });
};

/* ---------- 오늘: one compact row ---------- */
/** {title, line, chip, aria} for the row, or null (lessons off, no next lesson, or the lesson-day card is showing). */
function homeRowModel(info) {
  const st = VZ.lessonProfile.state(); if (!P.lessonsOn(st)) return null;
  const today = VZ.today(), next = P.nextLesson(VZ.db, today); if (!next) return null;
  try { const D = window.VzipLessonDay; if (D?.card && D.card(VZ.db, {now:Date.now(), zone:window.VzipLocalDay?.zone?.() || ''})) return null; } catch {}
  const title = ['다음 레슨', [dow(next.date), next.startTime].filter(Boolean).join(' '), afterText(next)].filter(Boolean).join(' · ');
  const last = P.lastLesson(VZ.db, today), p = last ? P.progress(VZ.db, {IM:IM(), T:T(), last, today, dayOf}) : null;
  const line = p?.directions ? noun() + ' ' + p.directions.total + '개 중 ' + p.directions.tried + '개 해 봤어요'
    : p?.homework ? '숙제 ' + p.homework.done + '/' + p.homework.total : p?.practices ? '지난 레슨 뒤로 연습 ' + p.practices + '번' : '';
  const chip = P.feesOn(st) && info ? (info.left <= 0 ? '레슨권 0회' : '레슨권 ' + count(info.left) + '회') : '';
  return {title, line, chip, level:info?.level || '', aria:[title, line, chip, '레슨 탭 열기'].filter(Boolean).join(', ')};
}
const HOME_CSS = '.lt-home{display:block;box-sizing:border-box;min-width:0;margin:0 4px 12px}.lt-home[hidden]{display:none}' +
  '.lt-home-row{display:flex;align-items:center;gap:12px;box-sizing:border-box;width:100%;min-height:64px;margin:0;padding:12px 14px 12px 12px;border:0;border-radius:var(--vz-radius-card,20px);background:var(--vz-color-surface,#fff);box-shadow:0 1px 2px rgba(59,15,140,.04),0 4px 12px rgba(59,15,140,.06);color:var(--vz-color-ink,#101828);font:inherit;text-align:left;cursor:pointer;-webkit-tap-highlight-color:transparent}' +
  '.lt-home-row:focus-visible{outline:2px solid #DCC4FF;outline-offset:2px}.lt-home-row:active{transform:scale(.98)}@media(prefers-reduced-motion:reduce){.lt-home-row:active{transform:none}}' +
  '.lt-home-ico{display:grid;flex:none;place-items:center;width:36px;height:36px;border-radius:var(--vz-list-icon-radius,12px);background:var(--vz-color-accent-soft,#F3ECFF);color:var(--vz-color-accent,#7A32F5);font-size:20px}' +
  '.lt-home-words{display:grid;flex:1;min-width:0}.lt-home-words b{overflow:hidden;font-size:15px;line-height:21px;font-weight:600;text-overflow:ellipsis;white-space:nowrap}.lt-home-words small{overflow:hidden;font-size:12px;line-height:18px;color:var(--vz-color-ink-muted,#667085);text-overflow:ellipsis;white-space:nowrap}' +
  '.lt-home-chip{flex:none;padding:3px 9px;border-radius:999px;background:var(--vz-color-accent-soft,#F3ECFF);color:var(--vz-color-accent,#7A32F5);font-size:12px;line-height:18px;font-weight:700;white-space:nowrap}' +
  '.lt-home-chev{flex:none;color:#98A2B3;font-size:16px}';
/** 오늘 (design-system/student-home-app.js): puts the row in the home shadow root, where the lesson-day card goes. */
VZ.lessonHomeRow = host => {
  const shadow = host?.shadowRoot; if (!shadow) return null;
  let el = shadow.querySelector('[data-lesson-row]'), info = null, gen = 0;
  const place = () => {
    if (el?.isConnected) return true;
    const anchor = shadow.querySelector('[data-first-week]') || shadow.querySelector('[data-home-quick]') || shadow.querySelector('.vz-col-main');
    if (!anchor) return false;
    el = document.createElement('section'); el.className = 'lt-home'; el.dataset.lessonRow = ''; el.setAttribute('aria-label', '다음 레슨');
    anchor.before(el); return true;
  };
  const paint = () => {
    if (!host.isConnected) { window.removeEventListener('vzip:data-changed', update); return; }
    const m = homeRowModel(info);
    if (!m) { el?.remove(); el = null; return; }
    if (!place()) return;
    el.innerHTML = '<style>' + HOME_CSS + '</style><button type="button" class="lt-home-row" data-lesson-row-open aria-label="' + esc(m.aria) + '"><span class="lt-home-ico" aria-hidden="true"><i class="ph ph-chalkboard-teacher"></i></span><span class="lt-home-words"><b>' + esc(m.title) + '</b>' + (m.line ? '<small>' + esc(m.line) + '</small>' : '') + '</span>' +
      (m.chip ? '<span class="lt-home-chip" data-lesson-row-chip>' + esc(m.chip) + '</span>' : '') + '<i class="ph ph-caret-right lt-home-chev" aria-hidden="true"></i></button>';
    el.querySelector('[data-lesson-row-open]').onclick = () => VZ.nav('#/lesson-home');
  };
  function update() {
    paint();
    const mine = ++gen;
    Promise.all([readBilling(), passInfo()]).then(([, i]) => { if (mine !== gen) return; info = i; paint(); }).catch(() => {});
  }
  update();
  window.addEventListener('vzip:data-changed', update);
  return {update};
};
})();
