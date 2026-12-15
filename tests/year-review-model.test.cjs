// 한 해 돌아보기: the counted sections (app/year-review-model.js) and the year row (app/journal-model.js). Fake data only.
const test = require('node:test');
const assert = require('node:assert/strict');
const Y = require('../app/year-review-model.js');
const J = require('../app/journal-model.js');

test('practice time and lessons count the year only, by month', () => {
  const p = Y.practice([{date:'2026-03-02', minutes:60}, {date:'2026-03-02', minutes:15}, {date:'2026-11-30', minutes:40}, {date:'2025-12-31', minutes:500}, {date:'2026-05-01', minutes:0}], 2026);
  assert.deepEqual([p.minutes, p.days, p.topMonth, p.byMonth[2], p.byMonth[10]], [115, 2, 3, 75, 40]);
  assert.equal(Y.hours(115), '1시간 55분'); assert.equal(Y.hours(120), '2시간'); assert.equal(Y.hours(0), '0분');
  const l = Y.lessons([{date:'2026-01-10', status:'done'}, {date:'2026-01-20'}, {date:'2026-02-01', status:'scheduled'}, {date:'2026-03-01', status:'cancelled'}, {date:'2025-01-10'}], 2026);
  assert.deepEqual([l.count, l.byMonth[0], l.byMonth[1]], [2, 2, 0]);
  assert.equal(Y.practice([], 2026).topMonth, null);
});

test('month labels are hours with one decimal; lessons count their time when it is written', () => {
  assert.deepEqual([204, 120, 786, 59, 2, 0].map(Y.hoursDecimal), ['3.4', '2', '13.1', '1', '0.1', '']);
  const W = require('../app/record-week-model.js');
  const l = Y.lessons([{date:'2026-01-10', startTime:'18:30', endTime:'19:30'}, {date:'2026-01-20'}, {date:'2026-03-05', startTime:'10:00', endTime:'11:30'},
    {date:'2026-04-01', startTime:'00:00', endTime:'01:00', importedFrom:'billing'}, {date:'2026-05-01', startTime:'10:00', endTime:'11:00', status:'cancelled'}], 2026, W.lessonMinutes);
  assert.deepEqual([l.count, l.timed, l.minutes, l.minutesByMonth[0], l.minutesByMonth[2], l.minutesByMonth[3]], [4, 2, 150, 60, 90, 0]);
  const bare = Y.lessons([{date:'2026-01-10'}], 2026);
  assert.deepEqual([bare.count, bare.minutes, bare.timed], [1, 0, 0]);
  assert.equal(Y.lessons([{date:'2026-01-10'}], 2026, () => { throw Error('x'); }).minutes, 0);
});

test('stages: sessions I appeared in, else the start day; cancelled ones and other years are left out', () => {
  const s = Y.stages([
    {id:'a', title:'공연', status:'done', sessions:[{date:'2026-10-23'}, {date:'2026-10-24', appeared:false}, {date:'2026-10-25', status:'cancelled'}], songLinks:[{songId:'x'}]},
    {id:'b', title:'오디션', kind:'audition', role:'엘파바', start:'2026-06-01'},
    {id:'c', title:'취소', status:'cancelled', start:'2026-07-01'},
    {id:'d', title:'작년', start:'2025-06-01'}], 2026, id => ({x:'곡 X'})[id] || '');
  assert.equal(s.count, 2); assert.equal(s.shows, 2);
  assert.deepEqual(s.items.map(x => [x.id, x.dates, x.kind, x.role, x.songs]), [['b', ['2026-06-01'], '오디션', '엘파바', []], ['a', ['2026-10-23'], '', '', ['곡 X']]]);
});

test('liked takes are 4–5 stars of the year, best first; growth lists judged, compared measures only', () => {
  const l = Y.liked([{id:1, date:'2026-02-01', rating:4}, {id:2, date:'2026-03-01', rating:5}, {id:3, date:'2026-04-01', rating:3}, {id:4, date:'2025-04-01', rating:5}], 2026);
  assert.deepEqual(l.items.map(x => x.id), ['2', '1']);
  const g = Y.growth([{id:'intonation', title:'음정 정확도', judged:true, compared:3, better:2, worse:1, similar:0},
    {id:'stability', title:'음정 안정성', judged:true, compared:3, better:0, worse:2, similar:1}, {id:'range', title:'음역', judged:false, compared:3, changed:3},
    {id:'phrase', title:'호흡 유지', judged:true, compared:0}]);
  assert.deepEqual(g.rows.map(x => x.id), ['intonation', 'stability']);
  assert.equal(g.top.id, 'intonation');
  assert.equal(Y.growth([{id:'stability', title:'음정 안정성', judged:true, compared:2, better:0, worse:2}]).top, null);
});

test('songs to pick: most takes of the year first; concerns: problems not 안정화', () => {
  const s = Y.songChoices([{id:'a', title:'가'}, {id:'b', title:'나'}, {id:'c', title:'다'}], [{songId:'b', date:'2026-01-01'}, {songId:'b', date:'2026-02-01'}, {songId:'c', date:'2026-03-01'}, {songId:'a', date:'2025-03-01'}], 2026);
  assert.deepEqual(s.map(x => [x.id, x.takes]), [['b', 2], ['c', 1], ['a', 0]]);
  assert.deepEqual(Y.concerns([{id:'1', title:'a', status:'open'}, {id:'2', title:'b', status:'stable'}, {id:'3', title:'c', status:'relapsed'}]).map(x => x.id), ['1', '3']);
});

test('the year row: one per year, never a day journal; emptied fields lose their key; limits are errors, never cuts', () => {
  const db = {journals:[{id:'journal:2026-12-01', date:'2026-12-01', memo:'일지', created:1}]};
  assert.equal(J.saveYear({journals:[]}, 2026, {plan:'  '}), null);
  const row = J.saveYear(db, 2026, {plan:'계획', confident:['a', 'a', 'b'], nextText:'새 곡', future:'x'}, {now:10});
  assert.deepEqual(row, {id:'year:2026', kind:'year-review', year:2026, confident:['a', 'b'], nextText:'새 곡', plan:'계획', created:10});
  assert.deepEqual(J.all(db).map(x => x.id), ['journal:2026-12-01']);
  assert.equal(J.get(db, '2026-12-01').memo, '일지');
  row.extra = 'kept';
  J.saveYear(db, 2026, {note:'수고했어'});
  assert.deepEqual(J.yearReview(db, 2026), {id:'year:2026', kind:'year-review', year:2026, note:'수고했어', created:10, extra:'kept'});
  assert.equal(db.journals.length, 2);
  assert.throws(() => J.saveYear(db, 2026, {nextSongs:['1', '2', '3', '4', '5', '6']}), /5개까지/);
  assert.throws(() => J.saveYear(db, 2026, {plan:'가'.repeat(2001)}), /2,000자/);
  assert.throws(() => J.saveYear(db, 1999, {plan:'x'}), /연도/);
  assert.equal(J.yearReview(db, 2025), null);
  // A tombstoned year id is never written again (it would vanish at the next sync): a fresh id instead.
  const t = {journals:[], deleted:{journals:['year:2026']}};
  assert.match(J.saveYear(t, 2026, {plan:'다시'}, {now:36, rand:() => 0}).id, /^year:2026:100000$/);
  assert.equal(J.yearReview(t, 2026).plan, '다시');
});

test("best of the year: one 1순위 per song from that year's takes, songs with more measured takes first, at most five", () => {
  const media = [{id:'a1', songId:'a', date:'2026-01-01', analysis:{}}, {id:'a2', songId:'a', date:'2026-02-01', analysis:{}}, {id:'a0', songId:'a', date:'2025-02-01', analysis:{}},
    {id:'b1', songId:'b', date:'2026-03-01', analysis:{}}, {id:'b2', songId:'b', date:'2026-04-01', analysis:{}}, {id:'b3', songId:'b', date:'2026-05-01', analysis:{}},
    {id:'c1', songId:'c', date:'2026-03-01', analysis:{}}, {id:'x', date:'2026-03-01', analysis:{}}];
  const seen = [];
  const pick = list => { seen.push(list.map(m => m.id)); return list.length < 2 ? [] : [{take:list[list.length - 1], values:'음정 오차 ±9 cent', reasons:['소리가 가장 덜 흔들려요']}]; };
  const out = Y.bestOfYear(media, {year:2026, pick, title:id => ({a:'가', b:'나'})[id]});
  assert.deepEqual(out.map(x => [x.songId, x.id, x.takes]), [['b', 'b3', 3], ['a', 'a2', 2]]);
  assert.deepEqual(seen.find(x => x.includes('a1')), ['a1', 'a2']);
  assert.equal(out[0].title, '나'); assert.deepEqual(out[0].reasons, ['소리가 가장 덜 흔들려요']);
  assert.deepEqual(Y.bestOfYear(media, {year:2026}), []);
  assert.deepEqual(Y.bestOfYear(media, {year:2026, pick:() => { throw Error('x'); }}), []);
});

test('많이 는 것: 연초 (1–3월) against 연말 (10–12월) only, the pair really across the year', () => {
  assert.deepEqual(['2026-01-01', '2026-03-31', '2026-04-01', '2026-09-30', '2026-10-01', '2026-12-31', '2025-12-31', ''].map(d => Y.season(d, 2026)),
    ['early', 'early', '', '', 'late', 'late', '', '']);
  const kept = Y.yearEnds([{songId:'a', firstDate:'2026-02-01', lastDate:'2026-11-01'}, {songId:'b', firstDate:'2026-11-01', lastDate:'2026-12-01'},
    {songId:'c', firstDate:'2026-01-01', lastDate:'2026-03-01'}, {songId:'d', firstDate:'2025-02-01', lastDate:'2026-11-01'}, {songId:'e'}], 2026);
  assert.deepEqual(kept.map(x => x.songId), ['a']);
  const d = Y.build({year:2026, ends:{rows:[], songs:[{songId:'a', title:'A', first:'2026-02-01', last:'2026-11-01'}]}});
  assert.deepEqual([d.growth.rows.length, d.growth.pairs.length], [0, 1]);
  assert.deepEqual(Y.build({year:2026}).growth.pairs, []);
});
