/* 반복 레슨 일정 (owner 2026-12-06, "ㅇ 그렇게 해"): a lesson can say it repeats 매주 or 2주마다. Pure helpers, also loaded
 * by the Node tests (tests/lesson-repeat-model.test.cjs). The screens are app/views-lessons.js (the lesson sheet's 반복 and
 * the completion / cancel taps).
 *
 * Stored on the lesson row only, as optional fields (an old app keeps them untouched and simply never makes the next one):
 *   repeat   {every: 7 | 14, slot?: 'YYYY-MM-DD', start?: 'HH:MM', end?: 'HH:MM'}
 *            the rule. Only the LATEST lesson of a series carries the rule that is used. slot / start / end are the
 *            lesson's own date and time when the rule was chosen (or the regular date a made lesson stands for), so
 *            이번만 바꾸기 — moving this one lesson's date or time in its sheet — does not move the lessons after it.
 *   seriesId '<uid>'          — the lessons made from one another share it; it stays when the rule is stopped.
 * The day and time come from the lesson itself: the next one is `slot + every` (no slot: `date + every`; never on or
 * before this lesson's date), at the rule's start / end (none: this lesson's startTime / endTime).
 *
 * The next lesson is made ONCE, when the person completes or cancels (이번 주 쉬기) the latest lesson of a series — never
 * when a screen opens. Its id is deterministic (`rep-<seriesId>-<YYYYMMDD>`), so two devices that both complete the lesson
 * offline make the same row and the merge (by id) keeps one. It is not made again when that id exists or was deleted
 * (a tombstone: the person removed it), when a later lesson of the series exists, or when another lesson is already on
 * that day. It copies teacher, place, time and songs; never billingDeductionId, notes, feedback, recordings or results.
 * 이번만 바꾸기 = the normal edit of that one lesson. 반복 그만 = the rule comes off the latest lesson; past lessons are never
 * changed. Writers take the store `d` (inside VZ.change) and change it in place. */
(function (root, factory) { const api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else root.VzipLessonRepeat = api; })(typeof self !== 'undefined' ? self : globalThis, () => {
'use strict';
/** [every (days), words]: what the sheet offers. */
const REPEATS = Object.freeze([[0, '안 함'], [7, '매주'], [14, '2주마다']]);
const EVERY = [7, 14];
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const validId = s => typeof s === 'string' && s.length > 0 && s.length <= 200;
const pad = n => String(n).padStart(2, '0');
const fail = m => { throw Error(m); };
const gone = data => new Set((Array.isArray(data?.deleted?.lessons) ? data.deleted.lessons : []).map(String));
/** Lessons not tombstoned, one per id. */
function live(data) {
  const dead = gone(data), seen = new Set(), out = [];
  for (const l of Array.isArray(data?.lessons) ? data.lessons : []) { if (!isObj(l) || l.id == null || dead.has(String(l.id)) || seen.has(String(l.id))) continue; seen.add(String(l.id)); out.push(l); }
  return out;
}
const status = l => l?.status || 'done';
/** 7 / 14 for a lesson that repeats, 0 otherwise. */
const everyOf = l => EVERY.includes(Number(l?.repeat?.every)) ? Number(l.repeat.every) : 0;
const repeatName = every => REPEATS.find(r => r[0] === Number(every))?.[1] || '안 함';
function addDays(ymd, n) {
  if (!isDay(ymd)) return '';
  const [y, m, d] = ymd.split('-').map(Number), t = new Date(Date.UTC(y, m - 1, d + n));
  return t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate());
}
/** The rule as stored: every, and the regular date and time it stands for (only the valid parts). */
function ruleFor(every, date, start, end) {
  const r = {every}, hm = t => typeof t === 'string' && /^\d{2}:\d{2}$/.test(t);
  if (isDay(date)) r.slot = date;
  if (hm(start)) { r.start = start; if (hm(end)) r.end = end; }
  return r;
}
const nextId = (seriesId, date) => 'rep-' + seriesId + '-' + String(date).replace(/-/g, '');
const byDate = (a, b) => String(a.date || '').localeCompare(String(b.date || '')) || String(a.startTime || '').localeCompare(String(b.startTime || '')) || (String(a.id) < String(b.id) ? -1 : 1);
/** The lessons of a series, oldest first. */
const series = (data, seriesId) => validId(seriesId) ? live(data).filter(l => l.seriesId === seriesId).sort(byDate) : [];
/** The latest lesson of a series (the one whose rule is used). */
const latest = (data, seriesId) => series(data, seriesId).at(-1) || null;
/** The rule in force for a lesson's series: the latest lesson's every (0 when it stopped). */
const ruleOf = (data, l) => l?.seriesId ? everyOf(latest(data, l.seriesId)) : everyOf(l);

/** What completing or cancelling lesson `id` makes (read only): {id, row} or null with nothing to make. The lesson's own
 * status is not looked at, so the screens can ask before they write. */
function plan(data, id) {
  const l = live(data).find(x => x.id === id);
  if (!l || !everyOf(l) || !validId(l.seriesId) || !isDay(l.date)) return null;
  const last = latest(data, l.seriesId);
  if (!last || last.id !== l.id) return null; // a later lesson of the series exists: it carries on from there
  const every = everyOf(l), rule = l.repeat, slot = isDay(rule.slot) ? rule.slot : l.date;
  let date = addDays(slot, every); while (date <= l.date) date = addDays(date, every);
  const rid = nextId(l.seriesId, date), hm = t => typeof t === 'string' && /^\d{2}:\d{2}$/.test(t);
  const start = hm(rule.start) ? rule.start : typeof l.startTime === 'string' ? l.startTime : '';
  const end = hm(rule.start) ? (hm(rule.end) ? rule.end : '') : typeof l.endTime === 'string' ? l.endTime : '';
  if ((Array.isArray(data?.lessons) && data.lessons.some(x => isObj(x) && x.id === rid)) || gone(data).has(rid)) return null;
  if (live(data).some(x => x.date === date && status(x) !== 'cancelled')) return null; // that day has a lesson already
  const row = {id:rid, date, startTime:start, endTime:end,
    place:typeof l.place === 'string' ? l.place : '', teacher:typeof l.teacher === 'string' ? l.teacher : '',
    songIds:Array.isArray(l.songIds) ? l.songIds.filter(validId) : [], songId:typeof l.songId === 'string' ? l.songId : '',
    prepMemo:'', status:'scheduled', feedback:'', memo:'', recordings:[], repeat:ruleFor(every, date, start, end), seriesId:l.seriesId};
  return {id:rid, row};
}
/** Makes the next lesson after `id` was completed or cancelled (once). → the new row, or null. */
function ensureNext(d, id, {now = Date.now()} = {}) {
  const p = plan(d, id); if (!p) return null;
  const row = {...p.row, created:now};
  if (!Array.isArray(d.lessons)) d.lessons = [];
  d.lessons.push(row);
  return row;
}
/** 반복 on a lesson (the sheet's choice). every 7 / 14 sets the rule on this lesson from its own date and time (a series
 * id is given the first time); 0 is 반복 그만: the rule comes off the latest lesson of its series. Other lessons are not
 * touched. */
function setRepeat(d, id, every, {uid = ''} = {}) {
  const l = (Array.isArray(d.lessons) ? d.lessons : []).find(x => isObj(x) && x.id === id);
  if (!l) fail('레슨을 찾을 수 없어요.');
  const n = Number(every) || 0;
  if (!n) return stop(d, id);
  if (!EVERY.includes(n)) fail('반복을 확인해 주세요.');
  if (!validId(l.seriesId)) { if (!validId(uid)) fail('반복을 확인해 주세요.'); l.seriesId = 'series-' + uid; }
  l.repeat = {...(isObj(l.repeat) ? l.repeat : {}), ...ruleFor(n, l.date, l.startTime, l.endTime)};
  return l;
}
/** 반복 그만: the rule comes off the latest lesson of the series (or the lesson itself without a series). */
function stop(d, id) {
  const l = (Array.isArray(d.lessons) ? d.lessons : []).find(x => isObj(x) && x.id === id);
  if (!l) return null;
  const last = l.seriesId ? latest(d, l.seriesId) : l, row = last && d.lessons.find(x => isObj(x) && x.id === last.id);
  if (row && 'repeat' in row) delete row.repeat;
  return row || null;
}
return {REPEATS, everyOf, repeatName, addDays, nextId, series, latest, ruleOf, plan, ensureNext, setRepeat, stop};
});
