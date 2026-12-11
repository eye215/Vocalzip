/* 레슨 탭 (owner 2026-12-06, "레슨 탭이랑 처음 설정 질문도 만들어줘"; D1 changed: the dock is 오늘 · 내 곡 · 레슨 · 성장).
 *   #/lesson-home   the 레슨 tab: the next lesson (and 레슨권 left when fees = yes), 지난 레슨 → 다음 레슨, the 디렉션 list.
 *   VZ.lessonProfile  the person's answer (app/lesson-profile-model.js): state() reads, set() writes after a tap only.
 *   VZ.lessonSettingsRows / VZ.lessonSettingsMount  설정 › 연습: 레슨 받아요 · 레슨비 기록 switches, 레슨 질문 다시 보기.
 *   VZ.lessonHomeRow  오늘: ONE compact row (next lesson · progress · 레슨권 n회), replaced by the lesson-day card
 *                     (app/lesson-day.js) on the day before and the day of a lesson.
 * Reading never writes: the billing ledger is only read (VZ.billingLedger), the 디렉션 come from app/issue-model.js and
 * the repeat rule from app/lesson-repeat-model.js.
 * 디렉션 (owner 2026-12-06, "화면에서는 숙제 지적 문제 합치자"): on screen 숙제 · 지적 · 문제 are one list. The groups
 * (issues) and the assignment-only rows (assignments without a grouped point) share the row style; "이번 주" is
 * app/lesson-day-model.js's (an active assignments row linked to the lesson). #/homework shows the same list on 이번 주
 * (VZ.lessonDirections, app/views-lessons.js). Data unchanged: a row's 하는 중 ↔ 몸에 붙음 is the assignment's status /
 * doneAt, written as the 숙제 check always did. Colours: the accent family and greys only (owner 2026-12-06); the
 * warning colours only when the 레슨권 are used up. */
(() => {
'use strict';
const VZ = window.VZ, P = window.VzipLessonProfile;
if (!VZ || !P) return;
const esc = VZ.esc, IM = () => window.VzipIssueModel, R = () => window.VzipLessonRepeat, T = () => window.VzipPracticeTime;
// 이번 주 through feat-lesson-day's read-only helper (app/lesson-day.js VZ.directionWeek, on VzipLessonDay.weekRows / taskWord),
// in the shape app/lesson-profile-model.js takes; the bare model only if the screen file is not loaded.
const D = () => VZ.directionWeek ? {weekRows:(db, lessonId) => VZ.directionWeek.rows(lessonId, db), taskWord:VZ.directionWeek.word} : window.VzipLessonDay;
const HW = () => VZ.homework; // app/direction-homework.js: [지켰어요 n/3], 또 나옴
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
/** "이번 주 디렉션 3개 중 1개 지켰어요" ('' without 이번 주 rows): [지켰어요] taps only — a recording or a practice
 * record does not count (app/lesson-profile-model.js progress). */
const weekLine = p => p?.week ? '이번 주 ' + noun() + ' ' + p.week.total + '개 중 ' + p.week.tried + '개 지켰어요' : '';
const progressOf = last => P.progress(VZ.db, {IM:IM(), T:T(), D:D(), last, today:VZ.today(), dayOf});
function summary(next, last) {
  const p = progressOf(last);
  if (!p) return null;
  const parts = [];
  if (p.practices) parts.push('연습 ' + p.practices + '번');
  if (p.takes) parts.push(noun() + ' 녹음 ' + p.takes + '개');
  const title = weekLine(p) || (p.directions ? noun() + ' ' + p.directions.total + '개 중 ' + p.directions.tried + '개 녹음했어요'
    : parts.length ? '지난 레슨 뒤로 한 것' : '지난 레슨 뒤로 아직 남긴 기록이 없어요');
  return {kicker:md(last.date) + ' 레슨 → ' + (next ? md(next.date) + ' 레슨' : '오늘'), title, sub:parts.join(' · '), p};
}

/* ---------- #/lesson-home ---------- */
// The 디렉션 segment of each screen that shows the list (null: chosen on the next visit — 이번 주 when it has rows).
const segments = {home:null, homework:null};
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
/** The rows and the lesson 이번 주 is read for. */
function directionData() {
  const db = VZ.db, today = VZ.today(), wl = P.weekLesson(db, today);
  return {wl, rows:P.directionRows(db, {IM:IM(), D:D(), lessonId:wl?.id || '', today, dayOf})};
}
const WEEK_CHIP = '<span class="lt-wk" data-lt-week>이번 주</span>';
/** The words under an assignment-only row: its period or lesson (삭제된 레슨 when that lesson is gone), song. */
function taskSub(x, t) {
  const md2 = ymd => { const d = VZ.parseYmd(ymd); return d ? (d.getMonth() + 1) + '/' + d.getDate() : ''; };
  const period = t && (t.startDate || t.dueDate) ? '기간 ' + (t.startDate ? md2(t.startDate) : '') + ' ~ ' + (t.dueDate ? md2(t.dueDate) : '') : '';
  const lids = t ? VZ.taskLessons(t) : [], lesson = lids.map(id => (VZ.db.lessons || []).find(l => l && l.id === id)).filter(Boolean)[0];
  // No "연습 n회" beside [지켰어요 n/3] (owner 2026-12-11: one count on a row).
  const song = x.songId && VZ.song?.(x.songId) ? VZ.songTitle(x.songId) : '';
  return [period, song, !period && lesson ? VZ.dateLabel(lesson.date) + ' 레슨' : !period && lids.length ? VZ.MISSING?.lesson || '' : ''].filter(Boolean).join(' · ') || '할 일';
}
/** A row of the list. actions (#/homework): an active assignment-only row keeps its 기록 · 따라 하기 (the 숙제 row's own). */
function directionRow(x, {actions = false, chip = true} = {}) {
  const WEEK = chip ? WEEK_CHIP : ''; // on the 이번 주 segment every row is 이번 주: the chip only takes the title's room
  if (x.kind === 'point') {
    // 한 번 나온 디렉션: not yet 이번 주. The words open its own sheet, the button puts it into 이번 주 (app/issues.js).
    const p = IM()?.point(VZ.db, x.id), parts = p && PW().parts ? PW().parts(p) : null, title = parts?.problem || x.title, how = parts?.how || '';
    const lesson = x.lessonId ? (VZ.db.lessons || []).find(l => l && l.id === x.lessonId) : null;
    const sub = [lesson ? VZ.dateLabel(lesson.date) + ' 레슨' : '', x.songId && VZ.song?.(x.songId) ? VZ.songTitle(x.songId) : ''].filter(Boolean).join(' · ') || '한 번 나온 ' + noun();
    return '<div class="item lt-dir-row lt-dir-point" data-lt-point="' + esc(x.id) + '" data-status="doing"><span class="lt-row-ico" aria-hidden="true"><i class="ph ph-target"></i></span>' +
      '<span class="lt-task-body"><button type="button" class="item-main lt-task-main" data-iss-edit-point="' + esc(x.id) + '"><span class="item-title">' + esc(title) + '</span>' + (how && how !== title ? '<span class="pw-how"><b>방법</b> ' + esc(how) + '</span>' : '') + '<span class="item-sub lt-task-sub"><span class="ellipsis">' + esc(sub) + '</span></span></button></span>' +
      '<button type="button" class="hw-keep lt-week-add" data-iss-homework="' + esc(x.id) + '" aria-label="' + esc(title + ' · 이번 주에 하기') + '"><i class="ph ph-plus" aria-hidden="true"></i> 이번 주</button></div>';
  }
  if (x.kind === 'task') {
    const t = (VZ.db.assignments || []).find(a => a && String(a.id) === x.id) || null;
    const done = x.status === 'done', word = D()?.taskWord ? D().taskWord({status:x.status}) : done ? '끝' : '하는 중';
    const late = !!t && !done && !!t.dueDate && t.dueDate < VZ.today();
    const acts = actions && !done ? '<span class="lt-task-acts"><button type="button" class="vz-task-start vz-task-log" data-task-log="' + esc(x.id) + '" aria-label="' + esc(x.title) + ' 연습 기록">기록</button><a class="vz-task-start" href="' + esc(VZ.guideHref ? VZ.guideHref('homework:' + x.id) : '#/practice-set?guide=' + encodeURIComponent('homework:' + x.id)) + '" aria-label="' + esc(x.title) + ' 따라 하기">따라 하기</a></span>' : '';
    // No check box (owner 2026-12-08 "숙제 체크 버튼은 따로 없어요"): [지켰어요 n/3] / [했어요 n/3] finishes it at 3.
    const again = x.pointId && HW() ? HW().repeatHtml(HW().repeatOf(IM()?.point(VZ.db, x.pointId))) : '';
    // 방법 (app/point-word.js): the 디렉션's own, under its words.
    const how = x.pointId && PW().parts ? PW().parts(IM()?.point(VZ.db, x.pointId)).how : '';
    return '<div class="item lt-dir-row' + (acts ? ' lt-has-acts' : '') + '" data-lt-task="' + esc(x.id) + '" data-status="' + (done ? 'stable' : 'doing') + '"><span class="lt-row-ico" aria-hidden="true"><i class="ph ph-' + (done ? 'check' : 'target') + '"></i></span>' +
      '<span class="lt-task-body"><button type="button" class="item-main lt-task-main" data-task="' + esc(x.id) + '"><span class="item-title">' + esc(x.title) + '</span>' + (how && how !== x.title ? '<span class="pw-how"><b>방법</b> ' + esc(how) + '</span>' : '') + '<span class="item-sub lt-task-sub"><span class="ellipsis">' + esc(taskSub(x, t)) + '</span>' + (late ? '<span class="lt-late">기간 지남</span>' : '') + '</span></button>' + (again ? '<span class="hw-agains">' + again + '</span>' : '') + '</span>' +
      (x.week ? WEEK : '') + (t && HW() ? HW().keepButton(t) : '<span class="lt-st" data-status="' + (done ? 'stable' : 'doing') + '">' + esc(word) + '</span>') + acts + '</div>';
  }
  const song = x.songIds?.[0] ? VZ.songTitle(x.songIds[0]) : '';
  // 또 나옴 (owner 2026-12-08): the lessons the 디렉션 was given in, from its points — "n번 받음" before.
  // Short here ("또 나옴 · 3번": the lessons, the one rule — owner 2026-12-11); the days are on the 디렉션's own page.
  const rep = HW() ? HW().repeatOfGroup(x.id) : null, repText = rep && rep.n > 1 ? '또 나옴 · ' + rep.n + '번' : '';
  const sub = [song, repText].filter(Boolean).join(' · ') || '내가 찾은 ' + noun();
  const after = rep && HW() ? window.VzipDirectionHomework.afterDoneText(rep) : '';
  // This week's homework of the 디렉션: its [지켰어요 n/3] beside the link (a button cannot sit inside the link).
  const wt = x.week && HW() ? HW().weekTaskOfGroup(x.id, directionData().wl?.id || '') : null;
  const inner = '<span class="lt-row-ico" aria-hidden="true"><i class="ph ph-' + (P.settled(x) ? 'check' : 'target') + '"></i></span><span class="item-main"><span class="item-title">' + esc(x.title) + '</span><span class="item-sub">' + esc(sub) + '</span>' + (after ? '<span class="hw-agains"><span class="hw-again hw-after" data-hw-after-done>' + esc(after) + '</span></span>' : '') + '</span>' + (x.week ? WEEK : '') + (P.settled(x) ? '<span class="lt-st" data-status="stable">끝</span>' : '');
  // Not 이번 주 and nothing of it being done: + 이번 주 (its newest time), as a 한 번 나온 디렉션 has.
  if (!wt && !x.week && !P.settled(x) && IM()?.pointsOf) {
    const pts = IM().pointsOf(VZ.db, x.id, dayOf), busy = IM().homeworkOf(VZ.db, pts.map(p => p.id)).some(t => t.status !== 'done');
    if (pts.length && !busy) return '<div class="item lt-dir-row lt-dir-hw" data-lt-direction="' + esc(x.id) + '" data-status="doing"><a class="lt-dir-link" href="#/issue/' + encodeURIComponent(x.id) + '">' + inner + '</a>' +
      '<button type="button" class="hw-keep lt-week-add" data-iss-homework="' + esc(pts.at(-1).id) + '" aria-label="' + esc(x.title + ' · 이번 주에 하기') + '"><i class="ph ph-plus" aria-hidden="true"></i> 이번 주</button></div>';
  }
  if (wt) return '<div class="item lt-dir-row lt-dir-hw" data-lt-direction="' + esc(x.id) + '" data-status="' + (P.settled(x) ? 'stable' : 'doing') + '"><a class="lt-dir-link" href="#/issue/' + encodeURIComponent(x.id) + '">' + inner + '</a>' + HW().keepButton(wt) + '</div>';
  return '<a class="item lt-dir-row" href="#/issue/' + encodeURIComponent(x.id) + '" data-lt-direction="' + esc(x.id) + '" data-status="' + (P.settled(x) ? 'stable' : 'doing') + '">' + inner + '</a>';
}
const NONE = {week:() => '이번 주 ' + nounJ('이/가') + ' 없어요. 레슨 화면에서 [이번 주]를 누르거나 할 일 ' + nounJ('을/를') + ' 적으면 여기 모여요.',
  doing:() => '남은 ' + nounJ('이/가') + ' 없어요.', stable:() => '아직 끝난 ' + nounJ('이/가') + ' 없어요. [지켰어요]를 다 채우면 여기 모여요.', all:() => '아직 ' + nounJ('이/가') + ' 없어요.'};
const NOTHING = () => '아직 ' + nounJ('이/가') + ' 없어요. 레슨에서 받은 말을 레슨 화면이나 악보에 적으면 여기 모여요.';
/** The 디렉션 section. The 레슨 tab ('home', owner 2026-12-11 "목록은 하나"): only the 이번 주 rows and one row to the list —
 * #/homework ('homework') is the one list, with the segments, + 할 일 디렉션 and AI. */
function directionsHtml(key = 'home') {
  if (!IM()) return '';
  const {rows} = directionData();
  if (key === 'home' && rows.length) {
    const week = rows.filter(x => P.inSegment('week', x));
    return '<section class="lt-dir" data-lt-directions aria-label="' + esc('이번 주 ' + noun()) + '"><h2 class="sec">' + esc('이번 주 ' + noun()) + '</h2>' +
      (week.length ? '<div class="list lt-dir-list">' + week.map(x => directionRow(x, {chip:false})).join('') + '</div>' : '<p class="small muted lt-dir-none">' + esc(NONE.week()) + '</p>') +
      '<div class="list lt-all"><a class="item" href="#/homework" data-lt-all data-count="' + rows.length + '"><span class="lt-row-ico" aria-hidden="true"><i class="ph ph-stack"></i></span><span class="item-main"><span class="item-title">' + esc(noun() + ' 전체 ' + rows.length + '개') + '</span></span><i class="ph ph-caret-right chev" aria-hidden="true"></i></a></div></section>';
  }
  if (!rows.length && key === 'homework') return '<section class="lt-dir" data-lt-directions>' + VZ.empty('target', NOTHING()) + '</section>';
  if (!rows.length && key === 'home') return '<section class="lt-dir" data-lt-directions><h2 class="sec">' + esc(noun()) + '</h2>' + VZ.empty('target', NOTHING()) + '</section>';
  const n = k => rows.filter(x => P.inSegment(k, x)).length;
  if (!segments[key]) segments[key] = n('week') ? 'week' : 'doing'; // 이번 주 when it has rows, else 남은 것
  const seg = segments[key], shown = rows.filter(x => P.inSegment(seg, x));
  return '<section class="lt-dir" data-lt-directions aria-label="' + esc(noun()) + '"><div class="seg lesson-tabs lt-seg" role="group" aria-label="' + esc(noun()) + ' 나눠 보기">' + P.SEGMENTS.map(([k, label]) => '<button type="button" data-lt-seg="' + k + '" aria-pressed="' + (seg === k) + '">' + label + ' ' + n(k) + '</button>').join('') + '</div>' +
    (shown.length ? '<div class="list lt-dir-list">' + shown.map(x => directionRow(x, {actions:key === 'homework', chip:seg !== 'week'})).join('') + '</div>' : '<p class="small muted lt-dir-none">' + esc((NONE[seg] || NONE.all)()) + '</p>') + '</section>';
}
function mountDirections(main, key) {
  main.querySelectorAll('[data-lt-seg]').forEach(b => b.onclick = () => { segments[key] = b.dataset.ltSeg; VZ.render(); });
  // 디렉션 전체 n개 ›: the list opens on 전체, the number the row said.
  main.querySelector('[data-lt-all]')?.addEventListener('click', () => { segments.homework = 'all'; });
  // The words open the 숙제 sheet and 기록 the practice sheet through app/views-lessons.js's own [data-task] / [data-task-log].
}
/** #/homework (app/views-lessons.js): the same list, on 이번 주; + 할 일 디렉션 makes an assignments row as before. */
VZ.lessonDirections = {
  html:() => directionsHtml('homework'),
  mount:main => mountDirections(main, 'homework'),
  leave:() => { segments.homework = null; },
  /** 오늘 (app/issues.js homeRows): the rows that are 이번 주 and not 끝, as the 이번 주 segment lists them. Read only. */
  weekRows:() => directionData().rows.filter(x => x.week && !P.settled(x)),
  /** How many 디렉션 the list has (its 전체): the number every link to the list says. */
  total:() => IM() ? directionData().rows.length : 0,
  /** The lesson a new 할 일 디렉션 is linked to by default (so it is 이번 주), or ''. */
  lessonId:() => P.weekLesson(VZ.db, VZ.today())?.id || ''
};
/** Today's lesson that has begun or ended and is still 예정 (app/lesson-day-model.js's clock), or null. */
function startedToday(db, today) {
  const LD = window.VzipLessonDay; if (!LD?.stateOf || !LD.clock) return null;
  const c = LD.clock(Date.now(), window.VzipLocalDay?.zone?.() || ''), dead = new Set((db.deleted?.lessons || []).map(String));
  return (db.lessons || []).filter(l => l && !dead.has(String(l.id)) && l.date === today && ['during', 'after'].includes(LD.stateOf(l, c)))
    .sort((a, b) => String(a.startTime || '').localeCompare(String(b.startTime || ''))).map(l => ({lesson:l, state:LD.stateOf(l, c)})).at(-1) || null;
}
function render() {
  const db = VZ.db, today = VZ.today(), next = P.nextLesson(db, today), last = P.lastLesson(db, today);
  const any = P.hasLessons(db), s = last ? summary(next, last) : null;
  // Today's lesson once it has begun (owner 2026-12-11): the button goes to it, and 레슨 준비 is for the lesson after it.
  const now = startedToday(db, today), prep = now ? P.nextLesson({...db, lessons:(db.lessons || []).filter(l => l && l.id !== now.lesson.id)}, today) : next;
  const card = !any && !feesOn() ? VZ.empty('chalkboard-teacher', '아직 레슨 일정이 없어요. 다음 레슨 날을 적어 두면 여기서 준비하고 ' + nounJ('을/를') + ' 적어요.', '<button type="button" class="btn sm" data-lt-add-empty>레슨 일정 추가</button>') : lessonCard(next, null);
  const to = now?.lesson || last;
  const btns = '<div class="lt-sum-btns">' + (VZ.lessonDay && to ? '<a class="lt-sum-btn on" href="' + esc(VZ.lessonDay.hash ? VZ.lessonDay.hash(to.id) : '#/lesson/' + encodeURIComponent(to.id)) + '" data-lt-wrap data-lesson="' + esc(to.id) + '">' + esc((now ? '오늘 레슨 ' : '') + noun() + ' 적기') + '</a>' : '') + (prep ? '<a class="lt-sum-btn" href="#/lesson-prep/' + encodeURIComponent(prep.id) + '" data-lt-prep>레슨 준비</a>' : '') + '</div>';
  const sum = s ? '<section class="lt-sum" data-lt-summary><small>' + esc(s.kicker) + '</small><strong>' + esc(s.title) + '</strong>' + (s.sub ? '<span>' + esc(s.sub) + '</span>' : '') + btns + '</section>'
    : now ? '<section class="lt-sum" data-lt-summary data-lt-today><small>오늘 레슨</small><strong>' + (now.state === 'during' ? '지금 레슨 중이에요' : '오늘 레슨이 끝났어요') + '</strong>' + btns + '</section>' : '';
  const past = any ? '<div class="list lt-past"><a class="item" href="#/lessons?tab=past" data-lt-past><span class="lt-row-ico" aria-hidden="true"><i class="ph ph-list-bullets"></i></span><span class="item-main"><span class="item-title">지난 레슨</span><span class="item-sub">' + esc(last ? '마지막 ' + VZ.dateLabel(last.date) : '레슨 목록') + '</span></span><i class="ph ph-caret-right chev" aria-hidden="true"></i></a></div>' : '';
  return '<div class="lt" data-lesson-home><div data-lt-card-host>' + card + '</div>' + sum + directionsHtml() + past + '</div>';
}
VZ.route('lesson-home', {title:'레슨', tab:'lesson', noSettings:true, leave() { segments.home = null; },
  actions:() => (feesOn() ? '<a class="icon-btn" href="billing/" aria-label="레슨비 정산" data-lt-billing><i class="ph ph-receipt"></i></a>' : '') + '<button type="button" class="icon-btn" data-lt-add aria-label="레슨 일정 추가"><i class="ph ph-plus"></i></button>',
  render, mount(main) {
    const add = () => VZ.lessonSheet?.({});
    document.getElementById('top')?.querySelector('[data-lt-add]')?.addEventListener('click', add);
    main.querySelector('[data-lt-add-empty]')?.addEventListener('click', add);
    mountDirections(main, 'home');
    // A [지켰어요] / [했어요] tap redraws only its button (app/direction-homework.js): the summary's count follows here.
    const onTap = () => {
      const line = main.querySelector('[data-lt-summary]:not([data-lt-today]) strong');
      if (!line?.isConnected) { window.removeEventListener('vzip:homework', onTap); return; }
      const today = VZ.today(), last = P.lastLesson(VZ.db, today), s = last ? summary(P.nextLesson(VZ.db, today), last) : null;
      if (s) line.textContent = s.title;
    };
    window.addEventListener('vzip:homework', onTap);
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
  const last = P.lastLesson(VZ.db, today), p = last ? progressOf(last) : null;
  const line = weekLine(p) || (p?.directions ? noun() + ' ' + p.directions.total + '개 중 ' + p.directions.tried + '개 녹음했어요'
    : p?.practices ? '지난 레슨 뒤로 연습 ' + p.practices + '번' : '');
  const chip = P.feesOn(st) && info ? (info.left <= 0 ? '레슨권 0회' : '레슨권 ' + count(info.left) + '회') : '';
  return {title, line, chip, level:info?.level || '', aria:[title, line, chip, '레슨 탭 열기'].filter(Boolean).join(', ')};
}
const HOME_CSS = '.lt-home{display:block;box-sizing:border-box;min-width:0;margin:0 4px 12px}.lt-home[hidden]{display:none}' +
  '.lt-home-row{display:flex;align-items:center;gap:12px;box-sizing:border-box;width:100%;min-height:64px;margin:0;padding:12px 14px 12px 12px;border:0;border-radius:var(--vz-radius-card,20px);background:var(--vz-color-surface,#fff);box-shadow:0 1px 2px rgba(59,15,140,.04),0 4px 12px rgba(59,15,140,.06);color:var(--vz-color-ink,#101828);font:inherit;text-align:left;cursor:pointer;-webkit-tap-highlight-color:transparent}' +
  '.lt-home-row:focus-visible{outline:2px solid #DCC4FF;outline-offset:2px}.lt-home-row:active{transform:scale(.98)}@media(prefers-reduced-motion:reduce){.lt-home-row:active{transform:none}}' +
  '.lt-home-ico{display:grid;flex:none;place-items:center;width:36px;height:36px;border-radius:var(--vz-list-icon-radius,12px);background:var(--vz-color-accent-soft,#F3ECFF);color:var(--vz-color-accent,#7A32F5);font-size:20px}' +
  '.lt-home-words{display:grid;flex:1;min-width:0}.lt-home-words b{overflow:hidden;font-size:15px;line-height:21px;font-weight:600;text-overflow:ellipsis;white-space:nowrap}.lt-home-words small{overflow:hidden;font-size:12px;line-height:18px;color:var(--vz-color-ink-muted,#667085);text-overflow:ellipsis;white-space:nowrap}' +
  '.lt-home-chip{flex:none;padding:3px 9px;border-radius:999px;background:var(--vz-color-accent-soft,#F3ECFF);color:var(--vz-color-accent,#7A32F5);font-size:12px;line-height:18px;font-weight:700;white-space:nowrap}' +
  '.lt-home-chev{flex:none;color:#98A2B3;font-size:16px}' +
  // The home's own button reset (#vocalzip-refined-preview button) is more specific than a class: the card look wins here.
  '#vocalzip-refined-preview .lt-home-row{background:var(--vz-color-surface,#fff);box-shadow:0 1px 2px rgba(59,15,140,.04),0 4px 12px rgba(59,15,140,.06);border-radius:var(--vz-radius-card,20px);padding:12px 14px 12px 12px}' +
  // The home is a shadow root: Phosphor's classes do not reach it, its font does (as the dock's glyphs use it).
  '.lt-home-g{display:block;font-family:"Phosphor";font-style:normal;font-weight:400;line-height:1;speak:never}';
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
    el.innerHTML = '<style>' + HOME_CSS + '</style><button type="button" class="lt-home-row" data-lesson-row-open aria-label="' + esc(m.aria) + '"><span class="lt-home-ico" aria-hidden="true"><i class="lt-home-g">\ue600</i></span><span class="lt-home-words"><b>' + esc(m.title) + '</b>' + (m.line ? '<small>' + esc(m.line) + '</small>' : '') + '</span>' +
      (m.chip ? '<span class="lt-home-chip" data-lesson-row-chip>' + esc(m.chip) + '</span>' : '') + '<i class="lt-home-g lt-home-chev" aria-hidden="true">\ue13a</i></button>';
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
