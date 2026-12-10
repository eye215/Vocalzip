/* 레슨 받아요? · 레슨비 기록해요? (owner 2026-12-06, "레슨 탭이랑 처음 설정 질문도 만들어줘") — pure model: no DOM, storage
 * or network; also loaded by the Node tests (tests/lesson-profile-model.test.cjs). The screens are app/lesson-tab.js
 * (the 레슨 tab, the dock, the 설정 switches) and app/onboarding.js (the four first-run questions).
 *
 * WHERE THE ANSWER IS KEPT — one synced practicePlans row per account, written only on a tap (inside VZ.change):
 *   practicePlans {id:'lesson-profile', kind:'lesson-profile', v:1, lessons, fees, since?, decidedAt, updatedAt}
 *     lessons / fees  true | false — 레슨 받아요 · 레슨비 기록 (the 설정 switches write the same row)
 *     since           'YYYY-MM' — 레슨은 언제부터 (optional)
 *     decidedAt       ms of the tap; updatedAt is stamped by app/core.js
 *   Why not `settings`: data-merge.js merges `settings` as one whole object (the device's copy wins), so a switch turned on
 *   one device could be undone by the other device's older copy. practicePlans rows merge by id and updatedAt (the newer
 *   row wins), like practice-basis and planner-prefs. Unknown fields of the row are kept. An older app keeps the row (it
 *   merges every practicePlans row by id) and never reads it: no screen of it looks at kind 'lesson-profile'.
 *
 * INFERRED, NOT WRITTEN: without a stored answer, an account that has lessons or a billing ledger counts as lessons = yes
 * and fees = yes; an account with neither is asked (first run only). Reading never writes.
 *
 * THE DOCK: 오늘 · 내 곡 · 레슨 · 성장 (lessons yes, or not decided yet), 오늘 · 내 곡 · 성장 (lessons no). 기록 left the dock
 * (D1 changed 2026-12-06): its routes are owned by 레슨, 성장 and 내 곡 (ROUTE_TAB). Old routes keep working.
 *
 * FIRST-RUN BILLING (step 4): setupPlan() maps the answers to what 레슨비 정산 (billing/) supports today — one 레슨권 (count,
 * amount), one payment, and the "already used" count as one usage adjustment (unitsDelta −n, amountDelta 0). billing/
 * writes it with its own reducer (billing/core.js 'setup.create'), never this file. */
(function (root, factory) { const api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else root.VzipLessonProfile = api; })(typeof self !== 'undefined' ? self : globalThis, () => {
'use strict';
const ID = 'lesson-profile', KIND = 'lesson-profile', V = 1;
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const isMonth = s => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(s || ''));
const isTime = s => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s || ''));
const fail = m => { throw Error(m); };
const list = v => Array.isArray(v) ? v : [];
const gone = (data, k) => new Set(list(data?.deleted?.[k]).map(String));
const live = (data, k) => { const dead = gone(data, k); return list(data?.[k]).filter(x => isObj(x) && x.id != null && !dead.has(String(x.id))); };
const pad = n => String(n).padStart(2, '0');

/* ---------- the answer ---------- */
/** The stored row (the newest copy), or null. */
function row(data) {
  return live(data, 'practicePlans').filter(p => String(p.id) === ID).sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))[0] || null;
}
const answered = r => isObj(r) && typeof r.lessons === 'boolean';
/** Has this account any lesson row (any status)? */
const hasLessons = data => live(data, 'lessons').length > 0;
/** Does a billing ledger document hold anything (an active pass, payment, deduction or adjustment)? null: not known. */
function ledgerUsed(doc) {
  if (doc == null) return false;
  const any = k => list(doc[k]).some(r => isObj(r) && !r.voidedAt);
  return any('passes') || any('payments') || any('deductions') || any('adjustments');
}
/**
 * The person's choice. billing: true (a ledger with records) | false (none) | null (not known yet).
 * → {lessons, fees, since, source:'answer'|'inferred'|'unknown', ask}
 *   lessons/fees: true | false | null (unknown). ask: the first-run questions may be offered (no answer, no lessons, and
 *   billing known to be empty).
 */
function state(data, {billing = null} = {}) {
  const r = row(data);
  if (answered(r)) return {lessons:r.lessons, fees:r.fees === true, since:isMonth(r.since) ? r.since : '', source:'answer', ask:false};
  if (hasLessons(data) || billing === true) return {lessons:true, fees:true, since:'', source:'inferred', ask:false};
  return {lessons:null, fees:null, since:'', source:'unknown', ask:billing === false};
}
/** The 레슨 tab shows unless the person said no. */
const lessonsOn = st => st?.lessons !== false;
/** Money (레슨권 bar, receipt button) only when the person said yes or it is inferred. */
const feesOn = st => st?.lessons !== false && st?.fees === true;
/**
 * Write the answer (inside VZ.change, after a tap). patch: {lessons?, fees?, since?}. A field not given keeps the stored
 * value, else the current state's (so turning one switch never flips the other). Unknown fields of the row are kept;
 * nothing else is touched. → the row.
 */
function write(d, patch = {}, {now = Date.now(), base = null} = {}) {
  if ('lessons' in patch && typeof patch.lessons !== 'boolean') fail('레슨 받는지 골라 주세요.');
  if ('fees' in patch && typeof patch.fees !== 'boolean') fail('레슨비 기록을 골라 주세요.');
  if ('since' in patch && patch.since !== '' && !isMonth(patch.since)) fail('시작한 달을 확인해 주세요.');
  if (!Array.isArray(d.practicePlans)) d.practicePlans = [];
  const cur = base || state(d), at = d.practicePlans.findIndex(p => isObj(p) && String(p.id) === ID);
  const old = at >= 0 ? d.practicePlans[at] : {id:ID};
  const lessons = 'lessons' in patch ? patch.lessons : typeof old.lessons === 'boolean' ? old.lessons : cur.lessons !== false;
  const fees = 'fees' in patch ? patch.fees : typeof old.fees === 'boolean' ? old.fees : cur.fees === true;
  const next = {...old, id:ID, kind:KIND, v:V, lessons, fees, decidedAt:now};
  if ('since' in patch) { if (patch.since) next.since = patch.since; else delete next.since; }
  if (at >= 0) d.practicePlans[at] = next; else d.practicePlans.push(next);
  return next;
}

/* ---------- the dock and who owns a route ---------- */
const DOCK = Object.freeze([
  Object.freeze({key:'home', label:'오늘', href:'#/home', icon:'house', glyph:''}),
  Object.freeze({key:'songs', label:'내 곡', href:'#/songs', icon:'music-notes', glyph:''}),
  Object.freeze({key:'lesson', label:'레슨', href:'#/lesson-home', icon:'chalkboard-teacher', glyph:''}),
  Object.freeze({key:'growth', label:'성장', href:'#/vocal-growth', icon:'chart-bar', glyph:''})]);
/** The dock items for a state: four, or three without 레슨. */
const dock = st => DOCK.filter(x => x.key !== 'lesson' || lessonsOn(st));
/** The routes that used to light 기록 (tab key 'calendar') and their owner now. Routes not listed keep their own key. */
const ROUTE_TAB = Object.freeze({
  'lesson-home':'lesson', lessons:'lesson', lesson:'lesson', 'lesson-ai':'lesson', homework:'lesson', 'lesson-prep':'lesson', 'lesson-wrap':'lesson', issues:'lesson', issue:'lesson',
  calendar:'growth', practices:'growth', plan:'growth', journal:'growth', condition:'growth',
  performances:'songs', show:'songs'});
/**
 * The tab key a route lights. name: the route; own: its own `tab` (def.tab). A 레슨 route while lessons are off: 'keep'
 * (the dock stays on the tab the person came from — the screens still open, nothing is hidden or deleted). Any other
 * route still saying 'calendar' goes to 성장 (the calendar's owner).
 */
function tabOf(name, own, st = null) {
  const key = ROUTE_TAB[name] || (own === 'calendar' ? 'growth' : own);
  return key === 'lesson' && !lessonsOn(st) ? 'keep' : key;
}

/* ---------- step 2: the next lesson ---------- */
const DAYS = Object.freeze(['일', '월', '화', '수', '목', '금', '토']);
const REPEATS = Object.freeze([[0, '한 번만'], [7, '매주'], [14, '2주마다']]);
function addDays(ymd, n) { const [y, m, d] = ymd.split('-').map(Number), t = new Date(Date.UTC(y, m - 1, d + n)); return t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate()); }
const weekdayOf = ymd => { const [y, m, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
const minOf = t => isTime(t) ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : null;
/** The next day on `weekday` (0 = 일): today when the time is still ahead (or no time), else the coming one. */
function nextDate({today, weekday, time = '', nowMin = 0}) {
  if (!isDay(today) || !(Number.isInteger(weekday) && weekday >= 0 && weekday <= 6)) return '';
  let n = (weekday - weekdayOf(today) + 7) % 7;
  if (n === 0 && minOf(time) != null && minOf(time) <= nowMin) n = 7;
  return addDays(today, n);
}
/** The scheduled lesson row step 2 makes (not stored here): {id, row} or null without a weekday. id is per date. */
function setupLesson({weekday = null, time = '', teacher = '', every = 0} = {}, {today, nowMin = 0, now = Date.now()} = {}) {
  if (weekday === null || weekday === '' || weekday === undefined) return null;
  const wd = Number(weekday); if (!(Number.isInteger(wd) && wd >= 0 && wd <= 6)) fail('요일을 확인해 주세요.');
  if (time && !isTime(time)) fail('시간을 확인해 주세요.');
  if (![0, 7, 14].includes(Number(every) || 0)) fail('반복을 확인해 주세요.');
  const date = nextDate({today, weekday:wd, time, nowMin}), start = minOf(time);
  const end = start == null ? '' : pad(Math.floor(Math.min(start + 60, 1439) / 60)) + ':' + pad(Math.min(start + 60, 1439) % 60);
  const id = 'lesson-setup-' + date.replace(/-/g, '');
  return {id, every:Number(every) || 0, row:{id, date, startTime:time || '', endTime:end, place:'', teacher:String(teacher || '').trim().slice(0, 60), songIds:[], songId:'',
    prepMemo:'', status:'scheduled', feedback:'', memo:'', recordings:[], created:now, origin:'lesson-setup'}};
}
/** Adds step 2's lesson (inside VZ.change) unless that id exists or was deleted, or another lesson is on that day.
 * R: app/lesson-repeat-model.js (the repeat rule). → the row or null. */
function addSetupLesson(d, input, {today, nowMin = 0, now = Date.now(), uid = '', R = null} = {}) {
  const p = setupLesson(input, {today, nowMin, now}); if (!p) return null;
  if (!Array.isArray(d.lessons)) d.lessons = [];
  if (d.lessons.some(l => isObj(l) && l.id === p.id) || gone(d, 'lessons').has(p.id)) return null;
  if (live(d, 'lessons').some(l => l.date === p.row.date && (l.status || 'done') !== 'cancelled')) return null;
  d.lessons.push(p.row);
  if (p.every && R) R.setRepeat(d, p.id, p.every, {uid});
  return p.row;
}

/* ---------- step 4: 레슨비 → 레슨비 정산 ---------- */
const MODES = Object.freeze([['pack', '몇 회 묶음'], ['once', '한 번씩'], ['month', '한 달씩']]);
const REFERENCE = 'vzip-setup-1';
const int = (v, lo, hi) => { const n = Number(String(v ?? '').replace(/[,\s원회번]/g, '')); return Number.isInteger(n) && n >= lo && n <= hi ? n : null; };
/** What the person typed, read: {mode, count, amount, used, paidDate} or an error. count is 1 for 한 번씩. */
function readFees({mode = 'pack', count = '', amount = '', used = '', paidDate = ''} = {}) {
  if (!MODES.some(m => m[0] === mode)) fail('내는 방식을 골라 주세요.');
  const c = mode === 'once' ? 1 : int(count, 1, 100);
  if (c == null) fail(mode === 'month' ? '한 달에 몇 번인지 적어 주세요.' : '몇 회인지 적어 주세요.');
  const a = int(amount, 1, 100000000); if (a == null) fail('레슨비를 원 단위로 적어 주세요.');
  const u = used === '' || used == null ? 0 : int(used, 0, 100); if (u == null) fail('그 뒤로 한 레슨 수를 확인해 주세요.');
  if (u > c) fail('한 레슨이 낸 횟수보다 많아요.');
  // billing keeps no pass whose count is all used up (billing/core.js check: 0 lessons left means 0 won too)
  if (u === c) fail('낸 만큼 다 했으면 남은 레슨이 없어요. 이 단계는 건너뛰고, 다음에 낼 때 레슨비 정산에 적어요.');
  if (paidDate && !isDay(paidDate)) fail('낸 날을 확인해 주세요.');
  return {mode, count:c, amount:a, used:u, paidDate:paidDate || ''};
}
/** Lessons left for the live "남은 레슨 n회" line (count − used; the amount is not needed), or null while unreadable. */
function leftOf({mode = 'pack', count = '', used = ''} = {}) {
  const c = mode === 'once' ? 1 : int(count, 1, 100), u = used === '' || used == null ? 0 : int(used, 0, 100);
  return c == null || u == null || u > c ? null : c - u;
}
/**
 * The ledger records step 4 asks billing to make, all at once: {reference, pass, payment, adjustment|null, left}.
 * Amounts in won, counts in 1/100 회 (billing's units). Without a payment date: the setup day, with the memo saying so.
 */
function setupPlan(input, {today, teacher = ''} = {}) {
  if (!isDay(today)) fail('오늘 날짜를 알 수 없어요.');
  const f = readFees(input), month = Number((f.paidDate || today).slice(5, 7));
  const name = f.mode === 'once' ? '레슨 1회' : f.mode === 'month' ? month + '월 레슨비 ' + f.count + '회' : '레슨권 ' + f.count + '회';
  const memo = f.paidDate ? '처음 설정' : '날짜 모름 · 처음 설정';
  return {reference:REFERENCE,
    pass:{name, totalUnits:f.count * 100, amount:f.amount, teacher:String(teacher || '').trim().slice(0, 60), memo:'처음 설정'},
    payment:{date:f.paidDate || today, kind:'payment', amount:f.amount, memo, reference:REFERENCE},
    adjustment:f.used ? {date:today, unitsDelta:-f.used * 100, amountDelta:0, memo:'처음 설정 · 이 앱을 쓰기 전에 한 레슨 ' + f.used + '회'} : null,
    left:f.count - f.used};
}

/* ---------- the 레슨 tab (read only) ---------- */
const status = l => l?.status || 'done';
const bySchedule = (a, b) => String(a.date || '').localeCompare(String(b.date || '')) || String(a.startTime || '').localeCompare(String(b.startTime || ''));
/** The next scheduled lesson from today on, or null. */
const nextLesson = (data, today) => live(data, 'lessons').filter(l => status(l) === 'scheduled' && isDay(l.date) && l.date >= today).sort(bySchedule)[0] || null;
/** The last lesson that took place, or null: done on or before today, or a past day's lesson still marked scheduled
 * (never a cancelled one, and never today's lesson that has not been marked done). */
const lastLesson = (data, today) => live(data, 'lessons').filter(l => status(l) !== 'cancelled' && isDay(l.date) && (l.date < today || (status(l) === 'done' && l.date <= today))).sort(bySchedule).at(-1) || null;
const lessonIdsOf = t => Array.isArray(t.lessonIds) && t.lessonIds.length ? t.lessonIds : t.lessonId ? [t.lessonId] : [];

/* ---------- 디렉션 = 숙제 · 지적 · 문제 on screen (owner 2026-12-06, "화면에서는 숙제 지적 문제 합치자") ----------
 * The data stays as it is: 숙제 are `assignments`, 디렉션 groups `issues`, points `scoreAnnotations`. "이번 주" is what
 * app/lesson-day-model.js says (D.weekRows): an ACTIVE assignments row linked to the lesson — with pointId it marks that
 * 디렉션 (its group, when the point is in one), without it is a 할 일 디렉션 of its own. An assignment-only row shows
 * 하는 중 (active) or 몸에 붙음 (done), never 재발. */
/** The lesson 이번 주 belongs to: today's lesson once it has rows linked to it (레슨 정리 on the day), else the last lesson. */
function weekLesson(data, today) {
  const last = lastLesson(data, today), tasks = live(data, 'assignments');
  const todays = live(data, 'lessons').filter(l => status(l) !== 'cancelled' && l.date === today && tasks.some(t => lessonIdsOf(t).includes(l.id))).sort(bySchedule).at(-1);
  return todays || last;
}
/** The 디렉션 group a point belongs to (merged groups followed), or ''. */
const groupOf = (data, IM, pointId) => { const p = IM && pointId ? IM.point(data, pointId) : null; return p?.issueId ? IM.resolve(data, p.issueId) : ''; };
/** A row's day for ordering: done day, else start day, else the day it was made. */
const taskDay = (t, dayOf) => Number(t.doneAt) > 0 && dayOf ? dayOf(Number(t.doneAt)) : isDay(t.startDate) ? t.startDate : Number(t.created) > 0 && dayOf ? dayOf(Number(t.created)) : '';
/**
 * The 디렉션 list: the groups (app/issue-model.js) and the assignment-only rows, newest first.
 * IM: app/issue-model.js · D: app/lesson-day-model.js (이번 주) · lessonId: the lesson 이번 주 is read for (weekLesson).
 * → [{kind:'issue', id, title, status, last, songIds, trials, count, week}
 *    | {kind:'task', id, title, status:'active'|'done', last, songId, pointId, week}
 *    | {kind:'point', id, title, status:'open', last, songId, lessonId, week:false}]   (한 번 나온 디렉션, not yet 이번 주)
 * A row with pointId whose point is in a group marks that group (week) and is not listed again; one whose point is in
 * no group is listed as a row of its own.
 */
function directionRows(data, {IM = null, D = null, lessonId = '', today = '', dayOf} = {}) {
  const groups = IM ? IM.tops(data).map(r => IM.summary(data, r.id, {today, dayOf})).filter(Boolean) : [];
  const ids = new Set(groups.map(x => x.issueId)), weekIds = new Set(D && lessonId ? D.weekRows(data, lessonId).map(t => String(t.id)) : []);
  const marked = new Set(), tasks = [], hw = new Map();
  for (const t of live(data, 'assignments')) {
    const g = t.pointId ? groupOf(data, IM, t.pointId) : '';
    if (g && ids.has(g)) { if (weekIds.has(String(t.id))) marked.add(g); hw.set(g, [...(hw.get(g) || []), t.status === 'done']); continue; }
    tasks.push({kind:'task', id:String(t.id), title:String(t.title || ''), status:t.status === 'done' ? 'done' : 'active', last:taskDay(t, dayOf), songId:typeof t.songId === 'string' ? t.songId : '', pointId:t.pointId || '', week:weekIds.has(String(t.id))});
  }
  // done: every [지켰어요] of the group's 디렉션 is finished (owner 2026-12-09: [지켰어요] 3번 = 끝; no status to pick).
  const rows = [...groups.map(x => ({kind:'issue', id:x.issueId, title:x.title, status:x.status, last:x.last || '', songIds:x.songIds || [], trials:x.trials || 0, count:x.count || 0, week:marked.has(x.issueId), done:!!hw.get(x.issueId)?.length && hw.get(x.issueId).every(Boolean)})), ...tasks];
  // 한 번 나온 디렉션 (owner 2026-12-10 "목록은 하나"): a point in no group and with no homework row yet — listed too, so
  // nothing a lesson gave is only on another screen. Its row offers 이번 주에 하기.
  const held = new Set(live(data, 'assignments').map(t => t.pointId).filter(Boolean));
  const points = IM?.unlinked ? IM.unlinked(data).filter(p => !held.has(p.id)).map(p => ({kind:'point', id:String(p.id), title:String(p.text || ''), status:'open', last:IM.occDate ? IM.occDate(data, p, dayOf) || '' : '', songId:typeof p.songId === 'string' ? p.songId : '', lessonId:p.lessonId || '', week:false})) : [];
  return [...rows, ...points].sort((a, b) => b.week - a.week || String(b.last).localeCompare(String(a.last)));
}
/** 끝 for either kind: an assignment-only row done; a group whose [지켰어요] are all finished (or set 안정화 before). */
const settled = r => r.kind === 'point' ? false : r.kind === 'task' ? r.status === 'done' : !!r.done || r.status === 'stable';
/**
 * 지난 레슨 → 다음 레슨 (the summary card): counts from records that exist, after the last lesson's day up to today.
 * IM: app/issue-model.js, T: app/practice-time-model.js, D: app/lesson-day-model.js. Each part is null / 0 when there is
 * nothing to count.
 * → {from, directions:{tried, total}|null, week:{tried, total}|null, practices, takes} or null without a last lesson.
 *   directions: the 디렉션 groups not yet 안정화, and how many got a trial or a take (a recording on it) since;
 *   week: the 이번 주 디렉션 (weekLesson's rows, a group counted once) and how many were tried since that lesson's day —
 *         a trial or 전·후 take of the group, or a practice record that did the row.
 */
function progress(data, {IM = null, T = null, D = null, last = null, today = '', dayOf} = {}) {
  if (!last || !isDay(last.date)) return null;
  const from = last.date, after = d => isDay(d) && d > from && (!today || d <= today);
  let directions = null, takes = 0;
  // A 예시 take (a teacher demonstration, owner 2026-12-08) is not the person's own try: only the person's own takes count.
  const mine = t => t.role !== 'example';
  // 해봤어요 (a solution's trials) is no longer on screen (owner 2026-12-09), so it is not counted: a recording on the 디렉션 is.
  const groupTried = id => IM.takesOf(data, id).some(t => mine(t) && after(t.date));
  if (IM) {
    const rows = IM.tops(data).map(r => IM.summary(data, r.id, {today, dayOf})).filter(x => x && x.status !== 'stable');
    if (rows.length) directions = {tried:rows.filter(x => groupTried(x.issueId)).length, total:rows.length};
    takes = IM.takeRows(data).filter(t => mine(t) && after(t.date)).length;
  }
  let week = null;
  const wl = weekLesson(data, today);
  if (D && wl) {
    const since = d => isDay(d) && d >= wl.date && (!today || d <= today);
    // 했어요: a [지켰어요] / [했어요] tap that counts now (or the row finished), or a practice record that did the row.
    const tapped = t => t.status === 'done' || (Array.isArray(t.kept) ? t.kept : []).some(ms => Number(ms) > 0 && Number(ms) >= (Number(t.since) || 0));
    const done = t => tapped(t) || (T ? T.homeworkRows(data, t.id).some(p => since(p.date)) : false);
    const targets = new Map();
    for (const t of D.weekRows(data, wl.id)) {
      const g = t.pointId ? groupOf(data, IM, t.pointId) : '', key = g && IM?.issue(data, g) ? 'g:' + g : 't:' + t.id;
      targets.set(key, targets.get(key) || done(t) || (key.startsWith('g:') && IM.takesOf(data, g).some(x => x.role !== 'example' && since(x.date))));
    }
    if (targets.size) week = {tried:[...targets.values()].filter(Boolean).length, total:targets.size};
  }
  const practices = T ? T.period(data, {from:addDays(from, 1), to:today, today}).count : 0;
  return {from, directions, week, practices, takes};
}
/** The 디렉션 list's parts: 이번 주 · 남은 것 (not 끝, 이번 주 or not) · 끝 · 전체. */
const SEGMENTS = Object.freeze([['week', '이번 주'], ['doing', '남은 것'], ['stable', '끝'], ['all', '전체']]);
/** r: a directionRows row (or, as before, a status string: a group's status). */
const inSegment = (seg, r) => {
  const row = typeof r === 'string' ? {kind:'issue', status:r, week:false} : r;
  return seg === 'all' || (seg === 'week' ? !!row.week : seg === 'stable' ? settled(row) : !settled(row));
};
/** The chips under the lesson card: the next three dates of a repeating lesson, or [] (R: lesson-repeat-model). */
function repeatDates(data, l, R) {
  const every = l && R ? R.ruleOf(data, l) : 0;
  return every ? {every, dates:[0, 1, 2].map(i => addDays(l.date, every * i))} : {every:0, dates:[]};
}
/**
 * 레슨권 from a billing ledger document: {left, total, level:'ok'|'low'|'empty'} in 1/100 회, or null without a pass.
 * left: the same sum as VZ.billingRemaining (passes + adjustments − deductions; hourly: paid ÷ rate − used). total: the
 * passes that still have lessons left, as bought (their own count: "3회 남음 / 4회"); never less than left.
 */
function passes(doc, remaining) {
  const active = rows => list(rows).filter(r => isObj(r) && !r.voidedAt), ps = active(doc?.passes);
  if (!ps.length || remaining == null || !Number.isFinite(Number(remaining))) return null;
  const left = Number(remaining);
  let total = 0;
  if (!(doc.hourlyRate > 0)) {
    for (const p of ps) {
      const adj = active(doc.adjustments).filter(r => r.passId === p.id).reduce((n, r) => n + (Number(r.unitsDelta) || 0), 0);
      const used = active(doc.deductions).filter(r => r.passId === p.id).reduce((n, r) => n + (Number(r.units) || 0), 0);
      if ((Number(p.totalUnits) || 0) + adj - used > 0) total += Number(p.totalUnits) || 0;
    }
    if (!total) total = Number([...ps].sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || ''))).at(-1)?.totalUnits) || 0;
  }
  total = Math.max(total, left, 0);
  return {left, total, level:left <= 0 ? 'empty' : left <= 100 ? 'low' : 'ok'};
}

return {ID, KIND, V, DOCK, ROUTE_TAB, DAYS, REPEATS, MODES, REFERENCE, row, answered, hasLessons, ledgerUsed, state, lessonsOn, feesOn, write, dock, tabOf,
  nextDate, setupLesson, addSetupLesson, readFees, leftOf, setupPlan, nextLesson, lastLesson, weekLesson, directionRows, settled, progress, SEGMENTS, inSegment, repeatDates, passes, addDays};
});
