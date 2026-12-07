// 레슨 녹음 추천 (app/lesson-rec-match-model.js): recordings made during one lesson, matched by time only when the time
// is trusted (recorded in the app, a file tag with a time, a yyyy-MM-dd_HH-mm-ss name). Invented data only.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const R = require('../app/lesson-rec-match-model.js');

const DAY = '2026-12-01'; // a Tuesday
const at = (hh, mm, day = DAY) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d, hh, mm, 0, 0).getTime(); };
const app = (id, hh, mm, extra = {}) => ({id, created:at(hh, mm), recordedDate:DAY, dateSource:'recorded', ...extra});
const lesson = (extra = {}) => ({id:'L1', date:DAY, startTime:'19:00', endTime:'20:00', status:'done', recordings:[], ...extra});
const ids = rows => rows.map(r => r.id);
const run = (l, media, opts = {}) => R.match(l, media, {lessons:[l], ...opts});

test('window edges: exactly 60 minutes before the start and after the end are in, one minute more is out', () => {
  const media = [app('before-edge', 18, 0), app('before-out', 17, 59), app('after-edge', 21, 0), app('after-out', 21, 1), app('inside', 19, 12)];
  const out = run(lesson(), media);
  assert.deepEqual(ids(out.inTime), ['inside', 'before-edge', 'after-edge']);
  assert.deepEqual(out.sameDay, []);
  assert.deepEqual(out.inTime[0], {id:'inside', at:'19:12', why:'화 19:12 녹음 · 레슨 시간 안'});
  assert.equal(out.inTime[1].why, '화 18:00 녹음 · 레슨 시작 60분 전');
  assert.equal(out.inTime[2].why, '화 21:00 녹음 · 레슨 끝나고 60분 뒤');
});

test('no end time: the end is the start plus 90 minutes (as recording-kind lessonAt)', () => {
  const l = lesson({endTime:''});
  const out = run(l, [app('end-edge', 21, 30), app('end-out', 21, 31), app('start', 19, 0)]);
  assert.deepEqual(ids(out.inTime), ['start', 'end-edge']);
  assert.equal(out.inTime[1].why, '화 21:30 녹음 · 레슨 끝나고 60분 뒤');
});

test('ordered by closeness to the lesson start', () => {
  const out = run(lesson(), [app('a', 20, 40), app('b', 18, 50), app('c', 19, 5), app('d', 19, 40)]);
  assert.deepEqual(ids(out.inTime), ['c', 'b', 'd', 'a']);
});

test('no start time: same-day recordings only, never in time', () => {
  const out = run(lesson({startTime:'', endTime:''}), [app('a', 19, 12), {id:'m', created:at(19, 0), recordedDate:DAY, dateSource:'manual'}]);
  assert.deepEqual(out.inTime, []);
  assert.deepEqual(out.sameDay, [{id:'a', why:'같은 날 19:12 녹음 · 레슨 시각이 없어요'}, {id:'m', why:'같은 날 녹음 · 시각 모름'}]);
});

test('an untrusted time (import, upload or file-modified time) is never in time', () => {
  const media = [
    {id:'upload', created:at(19, 10), recordedDate:DAY, dateSource:'upload-time', dateTag:'uploadedAt', importedAt:at(19, 10)},
    {id:'modified', created:at(19, 10), recordedDate:DAY, dateSource:'file-modified', dateTag:'lastModified'},
    {id:'unconfirmed', created:at(19, 10), recordedDate:DAY, dateSource:'unconfirmed'},
    {id:'none', created:at(19, 10), recordedDate:DAY},
    {id:'imported-only', created:at(19, 10), source:'import', importedAt:at(19, 10)},
  ];
  const out = run(lesson(), media);
  assert.deepEqual(out, {inTime:[], sameDay:[]}); // no known recording day either: not suggested at all
});

test('a known day without a trusted time is same-day only: manual day, date-only tag, date-only file name', () => {
  const media = [
    {id:'manual', created:at(19, 10), recordedDate:DAY, dateSource:'manual'},
    {id:'tag-day', created:at(12, 0), recordedDate:DAY, dateSource:'metadata', dateTag:'TDRC'}, // '2026-12-01' → local noon
    {id:'name-day', created:at(19, 10), recordedDate:DAY, dateSource:'filename', dateTag:'lastModified'},
    {id:'name-date', created:at(12, 0), recordedDate:DAY, dateSource:'filename', dateTag:'name-date'},
  ];
  const out = run(lesson({startTime:'11:30', endTime:'12:30'}), media);
  assert.deepEqual(out.inTime, []);
  assert.deepEqual(ids(out.sameDay), ['manual', 'tag-day', 'name-day', 'name-date']);
  assert.ok(out.sameDay.every(r => r.why === '같은 날 녹음 · 시각 모름'));
});

test('trusted: a tag with a time and a yyyy-MM-dd_HH-mm-ss name are matched by time and say where the time came from', () => {
  const media = [
    {id:'tag', created:at(19, 20) + 7000, recordedDate:DAY, dateSource:'metadata', dateTag:'com.apple.quicktime.creationdate'},
    {id:'name', created:at(19, 30), recordedDate:DAY, dateSource:'filename', dateTag:'name'},
  ];
  const out = run(lesson(), media);
  assert.deepEqual(out.inTime.map(r => r.why), ['화 19:20 녹음 (파일 속 시각) · 레슨 시간 안', '화 19:30 녹음 (파일 이름 시각) · 레슨 시간 안']);
});

test('a time that does not fall on the recording day is not trusted', () => {
  const out = run(lesson(), [{id:'x', created:at(19, 10, '2026-11-30'), recordedDate:DAY, dateSource:'metadata', dateTag:'creation_time'}]);
  assert.deepEqual(out.inTime, []);
  assert.deepEqual(ids(out.sameDay), ['x']);
});

test('a trusted time on the lesson day but outside the window is not suggested', () => {
  assert.deepEqual(run(lesson(), [app('morning', 9, 0)]), {inTime:[], sameDay:[]});
});

test('other days are not suggested', () => {
  assert.deepEqual(run(lesson(), [{id:'y', created:at(19, 10, '2026-12-02'), recordedDate:'2026-12-02', dateSource:'recorded'}]), {inTime:[], sameDay:[]});
});

test('linked to another lesson → excluded; linked to this lesson → excluded (shown ticked in the list anyway)', () => {
  const l = lesson({recordings:[{id:'mine', note:'메모'}]}), other = {id:'L0', date:'2026-11-24', recordings:[{id:'theirs'}]};
  const out = R.match(l, [app('mine', 19, 5), app('theirs', 19, 6), app('free', 19, 7)], {lessons:[other, l]});
  assert.deepEqual(ids(out.inTime), ['free']);
});

test('a cancelled lesson or a lesson without a date gets nothing', () => {
  const media = [app('a', 19, 10), {id:'m', created:at(10, 0), recordedDate:DAY, dateSource:'manual'}];
  for (const status of ['cancelled', 'canceled']) assert.deepEqual(run(lesson({status}), media), {inTime:[], sameDay:[]});
  assert.deepEqual(run(lesson({date:''}), media), {inTime:[], sameDay:[]});
  assert.deepEqual(R.match(null, media), {inTime:[], sameDay:[]});
});

test('a deleted item is excluded (deleted ids or a deleted flag); a performance recording is excluded', () => {
  const out = run(lesson(), [app('gone', 19, 10), app('flag', 19, 11, {deleted:true}), app('stage', 19, 12, {occasion:'performance'}), app('ok', 19, 13)], {deleted:['gone']});
  assert.deepEqual(ids(out.inTime), ['ok']);
});

test('a time zone option reads the time of day in that zone', () => {
  const ms = Date.parse('2026-12-01T10:12:00Z'); // 19:12 in Seoul
  const out = run(lesson(), [{id:'z', created:ms, recordedDate:DAY, dateSource:'recorded'}], {zone:'Asia/Seoul'});
  assert.deepEqual(out.inTime, [{id:'z', at:'19:12', why:'화 19:12 녹음 · 레슨 시간 안'}]);
});

test('pure: the inputs are not changed, and the same id twice is suggested once', () => {
  const l = lesson(), media = [app('a', 19, 10), app('a', 19, 10)], copy = JSON.stringify([l, media]);
  assert.deepEqual(ids(run(l, media).inTime), ['a']);
  assert.equal(JSON.stringify([l, media]), copy);
});
