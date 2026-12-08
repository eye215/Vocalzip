/* 레슨 날 흐름 (owner 2026-12-06): pure helpers for the 홈 레슨 카드, 레슨 정리 and the 지적별 녹음, also loaded by the Node
 * tests (tests/lesson-day-model.test.cjs). The screens are app/lesson-day.js. Nothing here writes.
 *
 * Times: a lesson's date / startTime / endTime are the person's wall clock. "Now" is read in the person's time zone
 * (app/local-day.js: settings.timeZone, else the device's), so a lesson at 20:00 is 20:00 wherever the phone thinks it is.
 *   clock(now, zone)            {date:'YYYY-MM-DD', min} — the day and the minute of the day in that zone
 *   card(data, {now, zone})     the 홈 레슨 카드: null, or {state:'before'|'during'|'after', lesson, day:'today'|'tomorrow'|...}
 *                               전: the day before, and that day before the start · 중: start → end · 후: after the end, up to
 *                               two days, while the lesson is still 예정 (not completed or cancelled). One lesson: the one
 *                               happening now, else today's coming one, else the one waiting to be wrapped up, else tomorrow's.
 *   during(data, songId, ...)   a lesson for this song that is happening now (중), else today's (전 · 후 today), else null
 *   onNow(data, songId, ...)    only the lesson of this song happening now (중), else null
 *   sameAsk(data, point, ...)   'mark' (no popup during the lesson) or 'ask' ("지난번이랑 같은 디렉션이에요?")
 *   wrap(data, lesson, ...)     레슨 정리: which of its three parts were touched — {points, billing, homework, done, total:3}
 *   이번 주 (owner 2026-12-06: on screen 숙제 · 지적 · 문제 are one thing, 디렉션; the data stays as it is). A 디렉션 is
 *   "이번 주" for a lesson when an active `assignments` row is linked to that lesson (lessonId / lessonIds): with
 *   `pointId` it marks that 디렉션, without it is a 할 일 디렉션 of its own. No new storage.
 *   weekRows(data, lessonId)    the lesson's 이번 주 rows (active, not deleted), in the order they were made
 *   weekOf(data, pointId, lid)  that 디렉션's row for the lesson (any status), or null · isWeek(...) it and active
 *   weekPlan(data, pointId, lid) what one tap on "이번 주" does: {action:'add'} · {action:'reactivate', id} · {action:'remove', id}
 *   todoRows(data, lessonId)    the lesson's 할 일 디렉션 (rows without pointId, any status)
 *   taskWord(t)                 하는 중 (active) · 숙제 끝 (done: 3 taps of [지켰어요], app/direction-homework-model.js)
 *   takeRole({...})             the role a 지적별 녹음 gets: 'before' (전) when recorded in a lesson-day context, else 'after'
 *   inLesson(media, lesson, …)  recordings whose time falls inside the lesson time and that the lesson does not list yet */
(function (root, factory) { const api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else root.VzipLessonDay = api; })(typeof self !== 'undefined' ? self : globalThis, () => {
'use strict';
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const DEFAULT_LENGTH = 60, AFTER_DAYS = 2, DAY = 1440;
const formats = new Map();
function format(zone) {
  const key = zone || '';
  if (!formats.has(key)) {
    let f; try { f = new Intl.DateTimeFormat('en-CA', {timeZone:zone || undefined, year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23'}); }
    catch { f = new Intl.DateTimeFormat('en-CA', {year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23'}); }
    formats.set(key, f);
  }
  return formats.get(key);
}
/** The day and minute of `now` (ms) in `zone` (an IANA name; the device's when empty). */
function clock(now = Date.now(), zone = '') {
  const p = {}; for (const x of format(zone).formatToParts(new Date(Number(now)))) p[x.type] = x.value;
  return {date:p.year + '-' + p.month + '-' + p.day, min:(Number(p.hour) % 24) * 60 + Number(p.minute)};
}
/** 'HH:MM' → minutes, or null. */
const minOf = t => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '')); return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? Number(m[1]) * 60 + Number(m[2]) : null; };
/** Days since 1970-01-01 of a 'YYYY-MM-DD' (no zone involved: a wall-clock date). */
const dayNo = ymd => { const [y, m, d] = String(ymd).split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 864e5); };
const abs = (ymd, min) => dayNo(ymd) * DAY + min;
const lessonsOf = data => { const dead = new Set((data?.deleted?.lessons || []).map(String)); return (Array.isArray(data?.lessons) ? data.lessons : []).filter(l => isObj(l) && l.id != null && !dead.has(String(l.id))); };
/** Start and end of a lesson in absolute minutes; no start time: the whole day (start 00:00, end 24:00, never 중). */
function span(l) {
  const s = minOf(l.startTime), e = minOf(l.endTime);
  if (s == null) return {start:abs(l.date, 0), end:abs(l.date, DAY), timed:false};
  return {start:abs(l.date, s), end:abs(l.date, e != null && e > s ? e : s + DEFAULT_LENGTH), timed:true};
}
/** The state of one scheduled lesson at `c` ({date, min}): 'before' | 'during' | 'after' | ''. */
function stateOf(l, c) {
  if (!isObj(l) || l.status !== 'scheduled' || !isDay(l.date)) return '';
  const now = abs(c.date, c.min), {start, end, timed} = span(l), days = dayNo(l.date) - dayNo(c.date);
  if (timed && now >= start && now < end) return 'during';
  if (now >= end && now < end + AFTER_DAYS * DAY) return 'after';
  if ((days === 1 || days === 0) && now < start) return 'before';
  if (!timed && days === 0) return 'before';
  return '';
}
const RANK = {during:0, 'before-today':1, after:2, 'before-tomorrow':3};
/** The 홈 레슨 카드 (see the top of this file). */
function card(data, {now = Date.now(), zone = ''} = {}) {
  const c = clock(now, zone);
  const rows = lessonsOf(data).map(l => ({l, state:stateOf(l, c)})).filter(x => x.state).map(x => {
    const today = x.l.date === c.date, key = x.state === 'before' ? (today ? 'before-today' : 'before-tomorrow') : x.state;
    return {...x, key, start:span(x.l).start};
  });
  if (!rows.length) return null;
  rows.sort((a, b) => RANK[a.key] - RANK[b.key] || (a.key === 'after' ? b.start - a.start : a.start - b.start));
  const top = rows[0], diff = dayNo(top.l.date) - dayNo(c.date);
  return {state:top.state, lesson:top.l, day:diff === 0 ? 'today' : diff === 1 ? 'tomorrow' : diff === -1 ? 'yesterday' : 'earlier'};
}
const songsOf = l => [...new Set([...(Array.isArray(l?.songIds) ? l.songIds : []), l?.songId].filter(Boolean))];
/** A lesson for `songId` happening now, else today's (scheduled), else null: where a point made on the score belongs. */
function during(data, songId, {now = Date.now(), zone = ''} = {}) {
  const c = clock(now, zone), mine = lessonsOf(data).filter(l => l.status === 'scheduled' && (!songId || songsOf(l).includes(songId)));
  return mine.find(l => stateOf(l, c) === 'during') || mine.filter(l => l.date === c.date).sort((a, b) => span(a).start - span(b).start)[0] || null;
}
/** The lesson of `songId` happening right now (중: start → end), else null. The score viewer's [레슨 정리] and the add sheet's
 * "이 레슨 디렉션으로" (ticked) follow it. */
function onNow(data, songId, {now = Date.now(), zone = ''} = {}) {
  const c = clock(now, zone);
  return lessonsOf(data).find(l => l.status === 'scheduled' && (!songId || songsOf(l).includes(songId)) && stateOf(l, c) === 'during') || null;
}
/** "같은 디렉션?" right after a point was added: 'mark' while its lesson, or a lesson of its song, is happening (no
 * question pops up during the lesson: a quiet mark, resolved later in 레슨 정리), else 'ask'. */
function sameAsk(data, point, {now = Date.now(), zone = ''} = {}) {
  if (!isObj(point)) return 'ask';
  const c = clock(now, zone), own = point.lessonId ? lessonsOf(data).find(l => l.id === point.lessonId) : null;
  if (own && stateOf(own, c) === 'during') return 'mark';
  return point.songId && onNow(data, point.songId, {now, zone}) ? 'mark' : 'ask';
}
/** Is `ymd` a lesson-day context for this lesson (the lesson's day itself)? */
const isLessonDay = (lesson, ymd) => !!lesson && isDay(lesson.date) && lesson.date === ymd;
/** 지적별 녹음: 전 when recorded from 레슨 정리, or on the lesson's day (a lesson-day context); 후 otherwise. */
function takeRole({fromWrap = false, lesson = null, day = ''} = {}) {
  return fromWrap || isLessonDay(lesson, day) ? 'before' : 'after';
}
/** 레슨 정리: which parts were touched. points: the lesson has 지적 · billing: deducted already, or 확인했어요 (billingSeen)
 * · homework: an assignments row (이번 주 · 할 일 디렉션) is linked to it. */
function wrap(data, lesson, {billingSeen = false, deducted = false} = {}) {
  if (!lesson) return {points:false, billing:false, homework:false, done:0, total:3};
  const deadPts = new Set((data?.deleted?.scoreAnnotations || []).map(String));
  const points = (Array.isArray(data?.scoreAnnotations) ? data.scoreAnnotations : []).some(p => isObj(p) && p.kind === 'score-point' && p.lessonId === lesson.id && typeof p.text === 'string' && !deadPts.has(String(p.id)));
  const dead = new Set((data?.deleted?.assignments || []).map(String));
  const homework = (Array.isArray(data?.assignments) ? data.assignments : []).some(t => isObj(t) && !dead.has(String(t.id)) && (t.lessonId === lesson.id || (Array.isArray(t.lessonIds) && t.lessonIds.includes(lesson.id))));
  const billing = !!lesson.billingDeductionId || !!deducted || !!billingSeen;
  return {points, billing, homework, done:[points, billing, homework].filter(Boolean).length, total:3};
}
// ---------- 이번 주 (assignments; read only here) ----------
const liveTasks = data => { const dead = new Set((data?.deleted?.assignments || []).map(String)); return (Array.isArray(data?.assignments) ? data.assignments : []).filter(t => isObj(t) && t.id != null && !dead.has(String(t.id))); };
/** The lessons a row is linked to, as VZ.taskLessons reads them (lessonIds, else lessonId). */
const taskLessons = t => Array.isArray(t?.lessonIds) && t.lessonIds.length ? t.lessonIds : t?.lessonId ? [t.lessonId] : [];
const linked = (t, lessonId) => !!lessonId && taskLessons(t).includes(lessonId);
const isDone = t => t?.status === 'done';
const weekRows = (data, lessonId) => liveTasks(data).filter(t => linked(t, lessonId) && !isDone(t));
function weekOf(data, pointId, lessonId) {
  if (!pointId) return null;
  const rows = liveTasks(data).filter(t => t.pointId === pointId && linked(t, lessonId));
  return rows.find(t => !isDone(t)) || rows[rows.length - 1] || null;
}
const isWeek = (data, pointId, lessonId) => { const t = weekOf(data, pointId, lessonId); return !!t && !isDone(t); };
function weekPlan(data, pointId, lessonId) {
  const t = weekOf(data, pointId, lessonId);
  return !t ? {action:'add'} : isDone(t) ? {action:'reactivate', id:t.id} : {action:'remove', id:t.id};
}
const todoRows = (data, lessonId) => liveTasks(data).filter(t => !t.pointId && linked(t, lessonId));
const taskWord = t => isDone(t) ? '숙제 끝' : '하는 중';
/** Points made on the score on the lesson's day for its songs that belong to no lesson or to another one: offered (one
 * tap) to be this lesson's. dayOf(ms) → 'YYYY-MM-DD' in the person's zone. */
function offerPoints(data, lesson, {dayOf} = {}) {
  if (!lesson || !isDay(lesson.date) || typeof dayOf !== 'function') return [];
  const songs = songsOf(lesson), dead = new Set((data?.deleted?.scoreAnnotations || []).map(String));
  return (Array.isArray(data?.scoreAnnotations) ? data.scoreAnnotations : []).filter(p => isObj(p) && p.kind === 'score-point' && typeof p.text === 'string' && !dead.has(String(p.id)) &&
    p.lessonId !== lesson.id && songs.includes(p.songId) && dayOf(Number(p.created)) === lesson.date && !p.retired);
}
/** Recordings whose time (ms `created`, the moment recording started) falls inside the lesson time, not linked to it yet.
 * media: [{id, created}]. zone as clock(). */
function inLesson(media, lesson, {zone = ''} = {}) {
  if (!lesson || !isDay(lesson.date) || minOf(lesson.startTime) == null) return [];
  const {start, end} = span(lesson), linked = new Set((lesson.recordings || []).map(r => r?.id));
  return (Array.isArray(media) ? media : []).filter(m => {
    if (!m?.id || linked.has(m.id) || !(Number(m.created) > 0)) return false;
    const c = clock(Number(m.created), zone), t = abs(c.date, c.min);
    return t >= start && t < end;
  });
}
/** Points in measure order (no measures last, then by when they were made). */
const byMeasure = (a, b) => (a.measures?.from ?? 1e6) - (b.measures?.from ?? 1e6) || (a.measures?.to ?? 0) - (b.measures?.to ?? 0) || (Number(a.created) || 0) - (Number(b.created) || 0);
return {clock, minOf, span, stateOf, card, during, onNow, sameAsk, weekRows, weekOf, isWeek, weekPlan, todoRows, taskWord, takeRole, isLessonDay, wrap, offerPoints, inLesson, byMeasure, songsOf, DEFAULT_LENGTH, AFTER_DAYS};
});
