/* 디렉션 = 숙제 (owner 2026-12-08): "지적사항 등록했을 때 자동으로 숙제에 들어가고", "3번 지켰을 때 한 걸로, 녹음한 걸로는
 * 숙제 했다고 안 침", "숙제 체크 버튼은 따로 없어요", "레슨에서 이거 또 지적으로 나왔는지도 표기". Pure helpers, also loaded by
 * the Node tests (tests/direction-homework-model.test.cjs). The screens are app/direction-homework.js; the one write hook is
 * called by VZ.change (app/core.js) around every local change.
 *
 * WHERE IT IS KEPT — the existing `assignments` rows (숙제), nothing new elsewhere:
 *   kept?   [ms…]  each [지켰어요] tap (also a 'kept' result of a 부르면서 체크 run, app/score-points.js: the same word),
 *                  ascending, at most KEPT_MAX. A recording never adds one.
 *   target? 1…10   taps that finish the homework; missing = TARGET (3).
 *   since?  ms     the homework was put back to 이번 주 after it was done: only taps from then count (old taps stay).
 *   auto?   true   made by the app when its 디렉션 was written (see post); made by a person: no field.
 *   doneBy? 'kept' the target was reached (status 'done' + doneAt written then, so the app before this change also
 *                  shows it done); a 되돌리기 of that tap puts it back to active only when doneBy is 'kept'.
 * Compatibility: the deployed app keeps unknown fields of an assignments row — it edits rows in place (views-lessons.js
 * taskSheet, lesson-day.js, lesson-tab.js set status / doneAt only) and the account merge takes the whole newer row
 * (data-merge.js merge(): `map.set(id, tb > ta ? other : x)`), so the fields ride along untouched. An old row has none:
 * 0 taps, target 3; an old done row stays done.
 *
 * post(data, pre, …) — the one place a new 디렉션 becomes homework, run by VZ.change after the edit and before it is
 * stored (the same change, so an undo that removes the 디렉션 sees its homework too):
 *   · a score-point row that did not exist before the change (pre(data) = the ids before) gets an `assignments` row
 *     linked to its lesson — only when that lesson is not cancelled and no other non-cancelled lesson is dated after it
 *     up to today (isLatest: no flood when old lessons are filled in later) and the 디렉션 has no row for it yet.
 *     Existing 디렉션 never get one afterwards (the hook only sees rows new in that change).
 *   · a score-point row removed in the change takes away only the homework the app made for it that nobody touched
 *     (auto, no taps, active). Every other homework stays (its pointId then points to nothing, as before).
 *   · a new 부르면서 체크 run adds one tap (at the run's time) to the active homework of each 디렉션 it marked 'kept'. */
(function (root, factory) { const api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else root.VzipDirectionHomework = api; })(typeof self !== 'undefined' ? self : globalThis, () => {
'use strict';
const TARGET = 3, TARGET_MAX = 10, KEPT_MAX = 200;
const POINT = 'score-point', RUN = 'score-point-run';
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const gone = (data, k) => new Set((data?.deleted?.[k] || []).map(String));
const list = (data, k) => { const dead = gone(data, k); return (Array.isArray(data?.[k]) ? data[k] : []).filter(r => isObj(r) && r.id != null && !dead.has(String(r.id))); };
const lessonIdsOf = t => Array.isArray(t?.lessonIds) && t.lessonIds.length ? t.lessonIds : t?.lessonId ? [t.lessonId] : [];
const isPoint = r => isObj(r) && r.kind === POINT && typeof r.id === 'string' && r.id.startsWith('point:') && typeof r.text === 'string';
const isRun = r => isObj(r) && r.kind === RUN && typeof r.id === 'string' && isObj(r.results);
const status = l => l?.status === 'cancelled' ? 'cancelled' : l?.status === 'done' ? 'done' : 'scheduled';

// ---------- taps ----------
const targetOf = t => { const n = Number(t?.target); return Number.isInteger(n) && n >= 1 && n <= TARGET_MAX ? n : TARGET; };
/** Every tap of the row, ascending (bad entries left out). */
const allKept = t => (Array.isArray(t?.kept) ? t.kept : []).map(Number).filter(n => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
/** The taps that count now (from `since` on). */
const keptOf = t => { const since = Number(t?.since) || 0; return allKept(t).filter(n => n >= since); };
const isDone = t => t?.status === 'done';
/** {n, target, done, left}: done is the row's own status (an old row finished by hand stays finished). */
function progress(t) {
  const n = keptOf(t).length, target = targetOf(t), done = isDone(t);
  return {n:Math.min(n, target), target, done, left:Math.max(0, target - n)};
}
const findTask = (d, id) => (Array.isArray(d?.assignments) ? d.assignments : []).find(t => isObj(t) && String(t.id) === String(id)) || null;
/** One [지켰어요] (or 했어요) tap at `now`. At the target the row becomes done (status, doneAt, doneBy:'kept').
 * → {at, n, target, finished}. Throws when the row is gone or already done. */
function keep(d, id, {now = Date.now()} = {}) {
  const t = findTask(d, id);
  if (!t || gone(d, 'assignments').has(String(t.id))) throw new Error('숙제를 찾을 수 없어요.');
  if (isDone(t)) throw new Error('이미 끝낸 숙제예요.');
  let at = Math.round(Number(now)) || Date.now();
  const had = allKept(t); while (had.includes(at)) at++;
  t.kept = [...had, at].slice(-KEPT_MAX);
  const {n, target} = progress(t), finished = n >= target;
  if (finished) { t.status = 'done'; t.doneAt = at; t.doneBy = 'kept'; }
  return {at, n, target, finished};
}
/** Takes back the tap made at `at` (되돌리기). A row that the tap finished is active again. → true when it changed. */
function unkeep(d, id, at) {
  const t = findTask(d, id); if (!t) return false;
  const had = allKept(t), i = had.indexOf(Number(at)); if (i < 0) return false;
  had.splice(i, 1);
  if (had.length) t.kept = had; else delete t.kept;
  if (isDone(t) && t.doneBy === 'kept' && keptOf(t).length < targetOf(t)) { t.status = 'active'; delete t.doneAt; delete t.doneBy; }
  return true;
}
/** The target of a row (1…10), saved by the person. Lowered to what was already kept: the row finishes then. */
function setTarget(d, id, n, {now = Date.now()} = {}) {
  const t = findTask(d, id), v = Number(n); if (!t) return false;
  if (!Number.isInteger(v) || v < 1 || v > TARGET_MAX) throw new Error('횟수는 1~' + TARGET_MAX + '번으로 정해 주세요.');
  if (v === TARGET) delete t.target; else t.target = v;
  if (!isDone(t) && keptOf(t).length >= v) { t.status = 'done'; t.doneAt = now; t.doneBy = 'kept'; }
  return true;
}
/** 다시 하기: a finished row is active again with a new count from now (its old taps stay). */
function again(d, id, {now = Date.now()} = {}) {
  const t = findTask(d, id); if (!t || !isDone(t)) return false;
  t.status = 'active'; delete t.doneAt; delete t.doneBy; t.since = now;
  return true;
}

// ---------- the automatic homework of a new 디렉션 ----------
/** Is this lesson the most recent one up to `today` (no other non-cancelled lesson dated after it, up to today)? A lesson
 * dated after today counts as recent too (its 디렉션 are written ahead or on its day). */
function isLatest(data, lesson, today) {
  if (!isObj(lesson) || status(lesson) === 'cancelled' || !isDay(lesson.date)) return false;
  if (gone(data, 'lessons').has(String(lesson.id))) return false;
  return !list(data, 'lessons').some(l => l.id !== lesson.id && status(l) !== 'cancelled' && isDay(l.date) && l.date > lesson.date && (!isDay(today) || l.date <= today));
}
/** The homework row a new 디렉션 would get, or null (no lesson, not the latest lesson, or it has one already). */
function autoFor(data, point, {today = '', now = Date.now(), uid, due = ''} = {}) {
  if (!isPoint(point) || point.retired || !point.lessonId) return null;
  const lesson = list(data, 'lessons').find(l => l.id === point.lessonId);
  if (!lesson || !isLatest(data, lesson, today)) return null;
  if (list(data, 'assignments').some(t => t.pointId === point.id && lessonIdsOf(t).includes(lesson.id))) return null;
  const id = typeof uid === 'function' ? uid() : String(uid || '');
  if (!id) return null;
  const row = {id, lessonId:lesson.id, lessonIds:[lesson.id], title:String(point.text).slice(0, 500), status:'active', songId:typeof point.songId === 'string' ? point.songId : '',
    startDate:isDay(today) ? today : lesson.date, dueDate:isDay(due) ? due : '', created:now, pointId:point.id, auto:true};
  return row;
}
/** Before a change: the live 디렉션 and run ids. */
function pre(data) {
  const ids = new Set(), runs = new Set();
  for (const r of Array.isArray(data?.scoreAnnotations) ? data.scoreAnnotations : []) {
    if (isPoint(r)) ids.add(r.id); else if (isRun(r)) runs.add(r.id);
  }
  return {ids, runs};
}
/** After a change (see the header). Mutates data; → {added:[assignment ids], removed:[assignment ids], kept:[{id, at, n, target, finished}]}. */
function post(data, before, {today = '', now = Date.now(), uid, due = ''} = {}) {
  const out = {added:[], removed:[], kept:[]};
  if (!before || !isObj(data)) return out;
  const dead = gone(data, 'scoreAnnotations'), rows = (Array.isArray(data.scoreAnnotations) ? data.scoreAnnotations : []).filter(r => isObj(r) && !dead.has(String(r.id)));
  const nowPoints = new Set(rows.filter(isPoint).map(r => r.id));
  for (const p of rows) {
    if (!isPoint(p) || before.ids.has(p.id)) continue;
    const row = autoFor(data, p, {today, now, uid, due});
    if (row) { if (!Array.isArray(data.assignments)) data.assignments = []; data.assignments.push(row); out.added.push(row.id); }
  }
  for (const id of before.ids) {
    if (nowPoints.has(id) || !Array.isArray(data.assignments)) continue;
    const drop = data.assignments.filter(t => isObj(t) && t.auto === true && t.pointId === id && !isDone(t) && !allKept(t).length);
    if (drop.length) { data.assignments = data.assignments.filter(t => !drop.includes(t)); out.removed.push(...drop.map(t => String(t.id))); }
  }
  for (const r of rows) {
    if (!isRun(r) || before.runs.has(r.id)) continue;
    const at = Number(r.at) > 0 ? Number(r.at) : now;
    for (const [pid, v] of Object.entries(r.results)) {
      if (v !== 'kept') continue;
      for (const t of list(data, 'assignments').filter(t => t.pointId === pid && !isDone(t))) out.kept.push({id:String(t.id), ...keep(data, t.id, {now:at})});
    }
  }
  return out;
}

// ---------- 레슨에서 또 나왔어요 ----------
/** The lessons a 디렉션 (the points of its group, or the one point) was given in: points → [{id, date}] by date, distinct,
 * not cancelled. points: score-point rows; data gives the lessons and the homework. → {lessons, n, afterDone:{date}|null}
 * afterDone: a later lesson gave it again after a homework of these points was finished (by taps or by hand). */
function repeats(data, points, {dayOf} = {}) {
  const ls = new Map(list(data, 'lessons').filter(l => status(l) !== 'cancelled' && isDay(l.date)).map(l => [l.id, l]));
  const seen = new Map();
  for (const p of points || []) { const l = p?.lessonId ? ls.get(p.lessonId) : null; if (l && !seen.has(l.id)) seen.set(l.id, {id:l.id, date:l.date}); }
  const lessons = [...seen.values()].sort((a, b) => a.date.localeCompare(b.date) || (a.id < b.id ? -1 : 1));
  const ids = new Set((points || []).map(p => p?.id).filter(Boolean));
  const doneDays = list(data, 'assignments').filter(t => t.pointId && ids.has(t.pointId) && isDone(t) && Number(t.doneAt) > 0).map(t => typeof dayOf === 'function' ? dayOf(Number(t.doneAt)) : new Date(Number(t.doneAt)).toISOString().slice(0, 10)).filter(isDay).sort();
  let afterDone = null;
  if (doneDays.length) { const later = lessons.filter(l => l.date > doneDays[0]); if (later.length) afterDone = {date:later.at(-1).date, doneDate:doneDays[0]}; }
  return {lessons, n:lessons.length, afterDone};
}
const md = ymd => { const [, m, d] = String(ymd).split('-').map(Number); return m && d ? m + '/' + d : ''; };
/** "또 나옴 · 3번째 (11/14 · 11/21 · 11/28)" (n ≥ 2), with the place of `lessonId` among them when given, else the count. */
function repeatText(r, {lessonId = ''} = {}) {
  if (!r || r.n < 2) return '';
  const i = lessonId ? r.lessons.findIndex(l => l.id === lessonId) : -1;
  const shown = r.lessons.slice(-4).map(l => md(l.date)).join(' · ');
  return '또 나옴 · ' + (i >= 0 ? (i + 1) + '번째' : r.n + '번') + ' (' + (r.lessons.length > 4 ? '… ' : '') + shown + ')';
}
const afterDoneText = r => r?.afterDone ? '숙제 끝낸 뒤 또 나옴 (' + md(r.afterDone.date) + ')' : '';

return {TARGET, TARGET_MAX, KEPT_MAX, targetOf, allKept, keptOf, progress, keep, unkeep, setTarget, again, isLatest, autoFor, pre, post, repeats, repeatText, afterDoneText, lessonIdsOf};
});
