/* 레슨 녹음 추천: which recordings were made during one lesson, for the 기존 녹음 연결 sheet (app/views-lessons.js) and
 * the 레슨 정리 screen (through VZ.lessonRecMatches). Pure: reads only what it is given, writes nothing, links nothing.
 * It only suggests; a link is made when the person ticks a row and taps 연결 저장.
 *
 * The window is app/recording-kind.js lessonAt's: from 60 minutes before the lesson starts to 60 minutes after it ends;
 * with no end time the end is the start plus 90 minutes. Both edges count.
 *
 * Trusted time of day (owner rule: "촬영일·녹음일을 업로드 날짜로 임의 대체하지 않는다" — an upload or import time is
 * never a recording time). Only these items are matched by time:
 *   - dateSource 'recorded'  recorded in this app: created = when recording started (app/views-main.js) or was saved
 *                            (practice set, voice check, score audio, onboarding, precision measurement).
 *   - dateSource 'metadata'  a date read from the file's own tags (media-date.js pick) WITH a time. A tag that holds only
 *                            a day is parsed to local 12:00:00.000 exactly; that exact noon is read as "day only".
 *   - dateSource 'filename' with dateTag 'name'  a yyyy-MM-dd_HH-mm-ss file name (media-date.js fromName), which the app
 *                            already treats as the recording time. Date-only names ('name-date', 'name-month-day', or a
 *                            'filename' day whose time came from the file) are day only.
 *   In every case the time must fall on the item's own recording day (dateOf); otherwise it is day only.
 * Known day, no trusted time → only "같은 날 녹음 · 시각 모름" (sameDay):
 *   - dateSource 'manual'    the person picked the day; the time was kept from the file, so it is not trusted.
 *   - the day-only cases above.
 * No known recording day → never suggested: dateSource 'file-modified', 'upload-time', 'unconfirmed', none at all
 *   (cloud rows without one are stored as 'file-modified' by cloud-sync.js), or no date.
 *
 * Never suggested: deleted items (deleted ids or item.deleted), items already linked to this lesson (the sheet shows them
 * ticked), items linked to another lesson, performance recordings (occasion 'performance').
 * A cancelled lesson or a lesson without a date gets nothing; a lesson without a start time gets sameDay only.
 *
 * match(lesson, media, {lessons, dateOf, deleted, zone})
 *   lesson   the lesson ({id, date, startTime 'HH:MM', endTime?, status, recordings:[{id}]})
 *   media    recordings ({id, created, recordedDate, dateSource, dateTag, occasion, deleted?})
 *   lessons  every lesson (for links to other lessons)
 *   dateOf   item → 'YYYY-MM-DD' (the app passes VZ.media.dateOf)
 *   deleted  ids of deleted recordings (db.deleted.media)
 *   zone     IANA zone for the time of day (the app passes VzipLocalDay.zone()); the device's zone when absent
 * → {inTime:[{id, at:'HH:MM', why}], sameDay:[{id, why}]}; inTime ordered by closeness to the lesson start. */
(function (root, factory) { const api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else root.VzipLessonRecMatch = api; })(typeof self !== 'undefined' ? self : globalThis, () => {
'use strict';
const WINDOW = 60, NO_END = 90;
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const hm = t => { const m = /^(\d{1,2}):(\d{2})/.exec(String(t || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const pad = n => String(n).padStart(2, '0');
const clock = m => pad(Math.floor(m / 60)) + ':' + pad(m % 60);
const cancelled = l => l?.status === 'cancelled' || l?.status === 'canceled';
const local = ms => { const d = new Date(ms); return {day:d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()), minutes:d.getHours() * 60 + d.getMinutes()}; };
const formats = new Map();
function inZone(ms, zone) {
  if (!zone) return local(ms);
  try {
    if (!formats.has(zone)) formats.set(zone, new Intl.DateTimeFormat('en-CA', {timeZone:zone, year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23'}));
    const p = {}; for (const x of formats.get(zone).formatToParts(new Date(ms))) p[x.type] = x.value;
    return {day:p.year + '-' + p.month + '-' + p.day, minutes:(Number(p.hour) % 24) * 60 + Number(p.minute)};
  } catch { return local(ms); }
}
/** A date-only tag is parsed to local noon exactly (media-date.js): that is a day, not a time. */
const dayOnlyNoon = ms => { const d = new Date(ms); return d.getHours() === 12 && d.getMinutes() === 0 && d.getSeconds() === 0 && d.getMilliseconds() === 0; };
/** Where the item's time of day comes from, or '' when it is not trusted. */
function timeSource(item) {
  const created = Number(item?.created);
  if (!(created > 0)) return '';
  if (item.dateSource === 'recorded') return 'app';
  if (item.dateSource === 'metadata') return dayOnlyNoon(created) ? '' : 'metadata';
  if (item.dateSource === 'filename' && item.dateTag === 'name') return 'filename';
  return '';
}
/** The item's recording day when it is known (never an upload, import or file-modified day). */
function knownDay(item, dateOf) {
  if (!['recorded', 'metadata', 'filename', 'manual'].includes(item?.dateSource)) return '';
  const day = dateOf(item);
  return isDay(day) ? day : '';
}
/** {day, minutes, source} when the item has a trusted time of day on its own recording day; else null. */
function trustedTime(item, {dateOf = defaultDateOf, zone} = {}) {
  const source = timeSource(item), day = knownDay(item, dateOf);
  if (!source || !day) return null;
  const t = inZone(Number(item.created), zone);
  return t.day === day ? {day, minutes:t.minutes, source} : null;
}
const defaultDateOf = item => isDay(item?.recordedDate) ? item.recordedDate : Number(item?.created) > 0 ? local(Number(item.created)).day : '';
const SOURCE = {app:'', metadata:' (파일 속 시각)', filename:' (파일 이름 시각)'};
function relation(at, start, end) {
  if (at < start) return '레슨 시작 ' + (start - at) + '분 전';
  if (at > end) return '레슨 끝나고 ' + (at - end) + '분 뒤';
  return '레슨 시간 안';
}
function match(lesson, media, {lessons = [], dateOf = defaultDateOf, deleted = [], zone} = {}) {
  const out = {inTime:[], sameDay:[]};
  if (!lesson || !isDay(lesson.date) || cancelled(lesson)) return out;
  const gone = new Set((deleted || []).map(String));
  const mine = new Set((lesson.recordings || []).map(r => r && String(r.id)));
  const elsewhere = new Set();
  for (const l of lessons || []) if (l && l.id !== lesson.id) for (const r of l.recordings || []) if (r) elsewhere.add(String(r.id));
  const start = hm(lesson.startTime), end = start == null ? null : hm(lesson.endTime) ?? start + NO_END;
  const dow = DOW[new Date(lesson.date + 'T12:00:00').getDay()];
  const seen = new Set(), inTime = [];
  for (const item of media || []) {
    const id = item && item.id != null ? String(item.id) : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    if (gone.has(id) || item.deleted === true || mine.has(id) || elsewhere.has(id) || item.occasion === 'performance') continue;
    if (knownDay(item, dateOf) !== lesson.date) continue;
    const t = trustedTime(item, {dateOf, zone});
    if (t && start != null) {
      if (t.minutes >= start - WINDOW && t.minutes <= end + WINDOW)
        inTime.push({id, at:clock(t.minutes), why:dow + ' ' + clock(t.minutes) + ' 녹음' + SOURCE[t.source] + ' · ' + relation(t.minutes, start, end), gap:Math.abs(t.minutes - start)});
      continue; // a trusted time outside the window: not made in the lesson
    }
    out.sameDay.push({id, why:t ? '같은 날 ' + clock(t.minutes) + ' 녹음 · 레슨 시각이 없어요' : '같은 날 녹음 · 시각 모름'});
  }
  out.inTime = inTime.sort((a, b) => a.gap - b.gap || a.at.localeCompare(b.at)).map(({gap, ...row}) => row);
  return out;
}
return {match, trustedTime, knownDay, WINDOW, NO_END};
});
