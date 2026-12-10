// 앱 사용법 9장 (app/tutorial-model.js): course data, numbers in step with the app's models, progress row, 직접 해 보기 check.
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../app/tutorial-model.js');
const {HELP} = require('../app/metric-help.js');
const L = require('../app/levels-model.js');
const D = require('../app/daily-set-model.js');
const I = require('../app/issue-model.js');
const HW = require('../app/direction-homework-model.js');
const C = require('../app/condition-model.js');

const clone = v => JSON.parse(JSON.stringify(v));
const textOf = card => [card.title, ...card.lines, JSON.stringify(card.art)].join('\n');
const allText = ch => [ch.title, ch.lead, ...ch.cards.map(textOf), ch.try.label, ch.try.text].join('\n');
// A copy of a frozen model with some values replaced (functions keep reading the copy where they read `this` values).
const withLevels = patch => ({...L, ...patch, POINTS:{...L.POINTS, ...(patch.POINTS || {})}, RULES:{...L.RULES, ...(patch.RULES || {})}});

test('nine chapters, each with cards and one real 직접 해 보기', () => {
  const course = T.build();
  assert.equal(course.length, 9);
  assert.deepEqual(course.map(c => c.n), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(new Set(course.map(c => c.id)).size, 9);
  assert.equal(course.reduce((s, c) => s + c.minutes, 0), 14);
  const kinds = new Set(['media', 'set', 'route', 'record']);
  for (const ch of course) {
    assert.ok(ch.cards.length >= 3, ch.n + '장 카드 3장 이상');
    for (const c of ch.cards) { assert.ok(c.title && c.lines.length, ch.n + '장 카드 내용'); assert.ok(c.art?.kind, ch.n + '장 카드 그림'); }
    assert.ok(ch.try.label && ch.try.text && ch.try.go && ch.try.target.sel, ch.n + '장 직접 해 보기');
    assert.ok(kinds.has(ch.try.done.kind), ch.n + '장 완료 조건');
    assert.match(ch.try.text, new RegExp(ch.n + '장이 끝나요'));
  }
  // The chapters this branch has: lesson issues (5장), 다이어리 / 컨디션 (6장), 기본기 기준 맞추기 (3장).
  assert.match(allText(course[4]), /레슨 화면 › 디렉션/);
  assert.match(allText(course[5]), /일지/);
  assert.equal(course[5].try.done.key, 'conditions');
  assert.match(allText(course[2]), /기준 맞추기/);
  // 2장 says the general rule only.
  assert.match(allText(course[1]), /연습 난이도는 기록과 단계에 맞춰 바뀌어요/);
});

test('every number on a card is one the card read from a model', () => {
  for (const ch of T.build()) for (const c of ch.cards) {
    const allowed = new Set(c.vals);
    for (const n of T.numbersIn(textOf(c))) assert.ok(allowed.has(n), ch.n + '장 “' + c.title + '”의 ' + n + '은(는) 모델에서 읽은 값이 아니에요');
  }
});

test('the numbers are the models’ own values', () => {
  const course = T.build(), [c1, c2, c3, , c5, c6, , c8] = course;
  const t1 = allText(c1), t3 = allText(c3);
  // 음정 / 흔들림 lines of the ⓘ sheets, and the reliable length.
  for (const line of [...HELP.into.read, ...HELP.wob.read]) assert.ok(t1.includes(line), line);
  assert.deepEqual(c1.cards[2].art.marks.map(m => m.v), HELP.into.read.map(l => Math.max(...T.numbersIn(l.split(':')[0]).map(Number))));
  assert.ok(t1.includes(HELP.reliable.what.match(/(\d+)초 이상/)[1] + '초'));
  // Points, levels, rules.
  const table = Object.fromEntries(c3.cards[0].art.rows);
  assert.equal(table['세트 끝까지'], L.POINTS.set); assert.equal(table['하루 최대'], L.POINTS.dayCap); assert.equal(table['보이스 체크'], L.POINTS.voiceCheck);
  assert.deepEqual(c3.cards[1].art.rows, L.LEVELS.slice(0, 4).map(x => ['Lv' + x.n, L.levelStart(x.n)]));
  assert.ok(t3.includes('처음 ' + L.RULES.calibrationTimes + '번'));
  assert.ok(t3.includes(L.RULES.days + '일') && t3.includes(L.RULES.keepDays + '일') && t3.includes(L.RULES.comfortSeconds + '초'));
  assert.ok(t3.includes(L.SKILLS.length + '가지') && t3.includes(L.STEPS + '단계'));
  assert.equal(c3.cards[3].art.n, L.RULES.calibrationTimes);
  // 오늘의 연습: groups and the mic exercises.
  assert.ok(allText(c2).includes('기본기 ' + D.GROUPS.length + '갈래'));
  assert.ok(allText(c2).includes('최대 ' + D.NEXT_MAX + '개'));
  assert.ok(allText(c2).includes(D.CATALOG.filter(e => (e.measure || []).length).length + '가지'));
  // Issues, faces, stage.
  // 레슨 + 디렉션 (owner 2026-12-09): [지켰어요] n번 = 끝, from the homework model.
  assert.deepEqual(c5.cards[1].art.items, [...Array(HW.TARGET).fill('지켰어요'), '끝']);
  assert.ok(allText(c5).includes(HW.TARGET + '번이면 끝'));
  for (const w of ['해결책', '안정화', '묶']) assert.ok(!allText(c5).includes(w), '5장에 ' + w + ' 없음');
  assert.deepEqual(c6.cards[3].art.items, C.FACES);
  assert.ok(allText(c8).includes(D.PERFORMANCE_DAYS + '일'));
});

test('changing a model changes the cards (no number is typed in the course)', () => {
  const base = T.build();
  // Levels: a set worth 31, three days, four calibration measurements.
  const lv = withLevels({POINTS:{set:31, dayCap:61}, RULES:{calibrationTimes:4, days:3}});
  const c3 = T.build({levels:lv})[2];
  assert.ok(allText(c3).includes('세트 끝까지 31점') && allText(c3).includes('하루 최대 61점'));
  assert.ok(!allText(c3).includes('세트 끝까지 ' + L.POINTS.set + '점'));
  assert.ok(allText(c3).includes('처음 4번') && allText(c3).includes('서로 다른 3일'));
  assert.equal(c3.cards[3].art.n, 4);
  assert.match(T.build({levels:lv})[2].try.text, /3장이 끝나요/);
  // ⓘ sheet: new thresholds and a new reliable length.
  const help = clone(HELP);
  help.into.read = help.into.read.map(l => l.replace('±10', '±9').replace('±25', '±30'));
  help.reliable.what = help.reliable.what.replace(/\d+초 이상/, '12초 이상');
  const c1 = T.build({help})[0];
  assert.deepEqual(c1.cards[2].art.marks.map(m => m.v).filter(v => v === 9 || v === 30), [9, 30]);
  assert.ok(allText(c1).includes('12초'));
  assert.ok(!allText(c1).includes(base[0].cards[1].vals[0] + '초보다'));
  // 컨디션 faces and issue statuses.
  const cond = {...C, FACES:['나쁨', '보통', '좋음']};
  assert.match(allText(T.build({condition:cond})[5]), /얼굴 3개\(나쁨 · 보통 · 좋음\)/);
  const hw = {...HW, TARGET:4};
  assert.ok(allText(T.build({homework:hw})[4]).includes('4번이면 끝'));
  // 오늘의 연습: one more 곡 step day.
  const daily = {...D, PERFORMANCE_DAYS:21};
  assert.ok(allText(T.build({daily})[7]).includes('21일'));
  // A model whose wording moved makes the build fail loudly instead of showing an old number.
  const broken = clone(HELP); broken.reliable.what = '충분히 길게 부른 녹음';
  assert.throws(() => T.build({help:broken}), /측정 신뢰도/);
});

test('progress: one practicePlans row, kept fields, no earlier date moved', () => {
  const db = {practicePlans:[{id:'plan-1', kind:'goal'}], deleted:{practicePlans:['tutorial']}};
  assert.deepEqual(T.progress(db), {done:0, total:9, chapters:{}});
  assert.equal(T.markDone(db, 3, '2026-12-05T01:00:00.000Z'), true);
  const row = db.practicePlans.find(p => p.id === 'tutorial');
  assert.deepEqual(row, {id:'tutorial', kind:'tutorial', done:{3:'2026-12-05T01:00:00.000Z'}});
  assert.deepEqual(db.deleted.practicePlans, []);
  assert.equal(T.markDone(db, 3, '2026-12-06T01:00:00.000Z'), false);
  assert.equal(row.done[3], '2026-12-05T01:00:00.000Z');
  row.future = {x:1};
  T.markDone(db, 1, '2026-12-06T01:00:00.000Z');
  assert.deepEqual(row.future, {x:1});
  assert.equal(db.practicePlans.length, 2);
  assert.deepEqual(T.progress(db), {done:2, total:9, chapters:{1:'2026-12-06T01:00:00.000Z', 3:'2026-12-05T01:00:00.000Z'}});
  assert.throws(() => T.markDone(db, 10), /장 번호/);
  // A deleted row does not count.
  assert.equal(T.progress({practicePlans:[row], deleted:{practicePlans:['tutorial']}}).done, 0);
});

test('직접 해 보기 counts only a real action after the chapter was opened', () => {
  const [c1, c2, c3, c4, c5, c6, , , c9] = T.build(), since = 1_000_000;
  // Nothing before opening, nothing without a since.
  assert.equal(T.check(c1.try.done, {since:0, media:[{id:'m', created:since + 1}]}), false);
  assert.equal(T.check(c1.try.done, {since, media:[{id:'old', created:since - 1}]}), false);
  assert.equal(T.check(c1.try.done, {since, media:[{id:'new', created:since + 5}]}), true);
  assert.equal(T.check(c1.try.done, {since, media:[], saved:[{id:'x', source:'record', at:since + 5}]}), true);
  assert.equal(T.check(c1.try.done, {since, media:[{id:'new', created:since + 5}], db:{deleted:{media:['new']}}}), false);
  // 4장: on a song; 9장: imported.
  assert.equal(T.check(c4.try.done, {since, media:[{id:'a', created:since + 5}]}), false);
  assert.equal(T.check(c4.try.done, {since, media:[{id:'a', created:since + 5, songId:'s1'}]}), true);
  assert.equal(T.check(c9.try.done, {since, media:[{id:'a', created:since + 5, source:'record'}]}), false);
  assert.equal(T.check(c9.try.done, {since, saved:[{id:'b', source:'import', at:since + 9}]}), true);
  // 2장: the set started after opening (stored session or a saved run).
  assert.equal(T.check(c2.try.done, {since, session:{startedAt:since - 10}}), false);
  assert.equal(T.check(c2.try.done, {since, session:{startedAt:since + 10}}), true);
  assert.equal(T.check(c2.try.done, {since, db:{practices:[{id:'p', dailySet:{}, created:since + 3}]}}), true);
  assert.equal(T.check(c2.try.done, {since, db:{practices:[{id:'p', created:since + 3}]}}), false);
  // 3장: the route itself.
  assert.equal(T.check(c3.try.done, {since, route:'growth'}), false);
  assert.equal(T.check(c3.try.done, {since, route:'levels'}), true);
  // 5장 / 6장: the record kind, made after opening.
  assert.equal(T.check(c5.try.done, {since, db:{scoreAnnotations:[{id:'n', kind:'score-note', created:since + 1}]}}), false);
  assert.equal(T.check(c5.try.done, {since, db:{scoreAnnotations:[{id:'p', kind:'score-point', created:since - 1, updatedAt:since - 1}]}}), false);
  assert.equal(T.check(c5.try.done, {since, db:{scoreAnnotations:[{id:'p', kind:'score-point', created:since + 1}]}}), true);
  assert.equal(T.check(c6.try.done, {since, db:{conditions:[{id:'c', updatedAt:since + 1}]}}), true);
  assert.equal(T.check(c6.try.done, {since, db:{conditions:[{id:'c', updatedAt:since + 1}], deleted:{conditions:['c']}}}), false);
});

test('1장 내 최근 숫자: read with the ⓘ sheet lines', () => {
  assert.equal(T.latestNumbers([]), null);
  const media = [
    {id:'a', created:1, analysis:{v:2, metrics:{intonation:{meanAbsCents:30}, stability:{wobbleCents:4}}}},
    {id:'b', created:2, recordedDate:'2026-12-04', songId:'s', analysis:{v:2, metrics:{intonation:{meanAbsCents:9.6}, stability:{wobbleCents:13}, range:{main:{low:'A3', high:'E5'}}}}},
    {id:'c', created:3, analysis:{v:1, metrics:{}}}];
  const x = T.latestNumbers(media, {songTitle:id => id === 's' ? '노래' : ''});
  assert.equal(x.id, 'b'); assert.equal(x.song, '노래');
  assert.equal(x.into.value, 10); assert.equal(x.into.rate.text, T.scale(HELP, 'into')[0].text);
  assert.equal(x.wob.rate.text, T.scale(HELP, 'wob').at(-1).text);
  assert.deepEqual(x.range, {low:'A3', high:'E5'});
});

test('5장: the 녹음 기록 card has no 전·후 and no verdict (owner 2026-12-08 "전후개념 없애자")', () => {
  const c = T.build()[4].cards.at(-1), t = textOf(c);
  assert.equal(c.title, '디렉션마다 녹음 기록');
  assert.ok(t.includes('녹음한 때 순서로') && t.includes('예시'));
  for (const w of ['전 ↔ 후', '고친 뒤', '좋아졌어요', '내 귀로']) assert.ok(!t.includes(w), w);
  assert.deepEqual(c.art.items, ['디렉션에 녹음 붙이기', '시간 순 녹음 기록', '두 개 비교 듣기']);
});
