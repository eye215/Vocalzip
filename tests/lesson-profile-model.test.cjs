// 레슨 받아요? · 레슨비 기록해요? (app/lesson-profile-model.js): inference without an answer, the answer row and its merge,
// the dock and who owns each route, step 2's lesson, and step 4's billing plan run through billing's own reducer
// (billing/core.js 'setup.create') — idempotent. Invented data only.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const P = require('../app/lesson-profile-model.js');
const M = require('../data-merge.js');
const C = require('../billing/core.js');
const R = require('../app/lesson-repeat-model.js');
const base = (extra = {}) => ({categories:[], songs:[], lessons:[], assignments:[], practices:[], practicePlans:[], settings:{}, ...extra});
const lesson = (id, date, status = 'done', extra = {}) => ({id, date, startTime:'19:00', endTime:'20:00', teacher:'가상 선생', status, ...extra});

test('inference: no answer + lessons → yes; no answer + billing only → yes; empty account → ask; reading writes nothing', () => {
  const withLessons = base({lessons:[lesson('l1', '2026-11-28')]}), frozen = JSON.stringify(withLessons);
  assert.deepEqual(P.state(withLessons, {billing:false}), {lessons:true, fees:true, since:'', source:'inferred', ask:false});
  assert.equal(JSON.stringify(withLessons), frozen);
  assert.deepEqual(P.state(base(), {billing:true}), {lessons:true, fees:true, since:'', source:'inferred', ask:false});
  assert.deepEqual(P.state(base(), {billing:false}), {lessons:null, fees:null, since:'', source:'unknown', ask:true});
  // A billing read that failed or has not happened: not asked (the questions are only for a known-empty account).
  assert.equal(P.state(base(), {billing:null}).ask, false);
  // A deleted lesson does not count; an answer always wins over inference.
  assert.equal(P.state(base({lessons:[lesson('l1', '2026-11-28')], deleted:{lessons:['l1']}}), {billing:false}).ask, true);
  const no = base({lessons:[lesson('l1', '2026-11-28')]}); P.write(no, {lessons:false, fees:false}, {now:5});
  assert.deepEqual(P.state(no, {billing:true}), {lessons:false, fees:false, since:'', source:'answer', ask:false});
  // The ledger: void rows do not count.
  assert.equal(P.ledgerUsed(null), false);
  assert.equal(P.ledgerUsed({passes:[{id:'p', voidedAt:'x'}], payments:[], deductions:[], adjustments:[]}), false);
  assert.equal(P.ledgerUsed({passes:[{id:'p'}]}), true);
});

test('the answer row: one practicePlans row, unknown fields kept, a switch never flips the other answer', () => {
  const d = base({practicePlans:[{id:'week:2026-11-30', targetCount:5}]});
  const r = P.write(d, {lessons:true, fees:true, since:'2025-03'}, {now:100});
  assert.deepEqual(r, {id:'lesson-profile', kind:'lesson-profile', v:1, lessons:true, fees:true, decidedAt:100, since:'2025-03'});
  d.practicePlans[1].fromNewerApp = 'keep me';
  P.write(d, {fees:false}, {now:200});
  assert.deepEqual(d.practicePlans[1], {id:'lesson-profile', kind:'lesson-profile', v:1, lessons:true, fees:false, decidedAt:200, since:'2025-03', fromNewerApp:'keep me'});
  assert.equal(d.practicePlans.length, 2);
  // The first write without the fees answer takes the current (inferred) state.
  const e = base({lessons:[lesson('l1', '2026-11-28')]}); P.write(e, {lessons:false}, {now:1});
  assert.equal(P.row(e).fees, true);
  assert.throws(() => P.write(base(), {lessons:'yes'}), /레슨 받는지/);
  assert.throws(() => P.write(base(), {since:'2025-13'}), /시작한 달/);
  assert.equal(P.feesOn({lessons:false, fees:true}), false);
  assert.equal(P.lessonsOn({lessons:null}), true);
});

test('the answer row merges across devices by updatedAt (the newer tap wins), unlike the whole-object settings', () => {
  const phone = base(), pad = base();
  P.write(phone, {lessons:true, fees:true}, {now:1}); phone.practicePlans[0].updatedAt = 100;
  P.write(pad, {lessons:false, fees:false}, {now:2}); pad.practicePlans[0].updatedAt = 200;
  const a = M.merge(phone, pad).data, b = M.merge(pad, phone).data;
  assert.equal(P.row(a).lessons, false);
  assert.equal(P.row(b).lessons, false);
  assert.equal(a.practicePlans.filter(p => p.id === 'lesson-profile').length, 1);
  // An older app that never heard of the row keeps it as it is (it merges every practicePlans row by id).
  const old = base({practicePlans:[{id:'practice-basis', v:1, updatedAt:50}]});
  const kept = M.merge(old, pad).data;
  assert.deepEqual(kept.practicePlans.find(p => p.id === 'lesson-profile'), pad.practicePlans[0]);
});

test('the dock: four items, or three without 레슨 when the answer is no', () => {
  assert.deepEqual(P.dock(P.state(base(), {billing:false})).map(x => x.label), ['오늘', '내 곡', '레슨', '성장']);
  assert.deepEqual(P.dock({lessons:true, fees:false}).map(x => x.href), ['#/home', '#/songs', '#/lesson-home', '#/vocal-growth']);
  assert.deepEqual(P.dock({lessons:false, fees:false}).map(x => x.key), ['home', 'songs', 'growth']);
});

test('route → tab: the old 기록 routes have owners; no route still lights the removed 기록 key', () => {
  const on = {lessons:true}, off = {lessons:false};
  const table = {'lesson-home':'lesson', lessons:'lesson', lesson:'lesson', 'lesson-ai':'lesson', homework:'lesson', 'lesson-prep':'lesson', 'lesson-wrap':'lesson', issues:'lesson', issue:'lesson',
    calendar:'growth', practices:'growth', plan:'growth', journal:'growth', condition:'growth', performances:'songs', show:'songs'};
  for (const [name, tab] of Object.entries(table)) assert.equal(P.tabOf(name, 'calendar', on), tab, name);
  assert.equal(P.tabOf('lessons', 'calendar', off), 'keep');
  assert.equal(P.tabOf('calendar', 'calendar', off), 'growth');
  assert.equal(P.tabOf('songs', 'songs', on), 'songs');
  assert.equal(P.tabOf('settings', 'keep', on), 'keep');
  // Every route registered with tab:'calendar' anywhere in the app maps to a key that is in the dock (or keep).
  const keys = new Set(P.DOCK.map(x => x.key)), found = [];
  const walk = dir => { for (const f of fs.readdirSync(dir)) { const p = path.join(dir, f); if (fs.statSync(p).isDirectory()) { if (!/node_modules|tests|vendor|\.git/.test(f)) walk(p); } else if (/\.js$/.test(f)) found.push(p); } };
  walk(path.join(__dirname, '..'));
  const routes = [];
  for (const file of found) {
    const src = fs.readFileSync(file, 'utf8'), re = /\broute\(\s*(?:'([^']+)'|"([^"]+)"|IM\.ROUTES\.(\w+))\s*,\s*\{[^]*?\btab\s*:\s*'([^']+)'/g;
    for (let m; (m = re.exec(src));) {
      const name = m[1] || m[2] || ({list:'issues', detail:'issue', prep:'lesson-prep'})[m[3]];
      if (!name || m[0].length > 600) continue;
      routes.push([name, m[4], path.basename(file)]);
    }
  }
  assert.ok(routes.some(r => r[1] === 'calendar'), 'the scan finds the routes that still say calendar');
  for (const [name, own, file] of routes) {
    const key = P.tabOf(name, own, on);
    assert.ok(key === 'keep' || keys.has(key) || !['calendar'].includes(key), name + ' (' + file + ') lights ' + key);
    assert.notEqual(key, 'calendar', name + ' (' + file + ') still lights 기록');
  }
});

test('step 2: the next weekday lesson, made once, with the repeat rule from lesson-repeat-model', () => {
  // 2026-12-05 is a Saturday; 화 19:00 → Tuesday 12-08.
  assert.equal(P.nextDate({today:'2026-12-05', weekday:2, time:'19:00'}), '2026-12-08');
  assert.equal(P.nextDate({today:'2026-12-05', weekday:6, time:'19:00', nowMin:20 * 60}), '2026-12-12'); // today's time passed
  assert.equal(P.nextDate({today:'2026-12-05', weekday:6, time:'19:00', nowMin:10 * 60}), '2026-12-05');
  assert.equal(P.setupLesson({weekday:null}, {today:'2026-12-05'}), null);
  const d = base(), input = {weekday:2, time:'19:00', teacher:'가상 선생', every:14};
  const row = P.addSetupLesson(d, input, {today:'2026-12-05', now:9, uid:'u', R});
  const {repeat, seriesId, ...plain} = row; // the repeat fields are lesson-repeat-model's own
  assert.deepEqual(plain, {id:'lesson-setup-20261208', date:'2026-12-08', startTime:'19:00', endTime:'20:00', place:'', teacher:'가상 선생', songIds:[], songId:'',
    prepMemo:'', status:'scheduled', feedback:'', memo:'', recordings:[], created:9, origin:'lesson-setup'});
  assert.equal(R.ruleOf(d, d.lessons[0]), 14);
  // Twice (a second tap, or after it was deleted): nothing more.
  assert.equal(P.addSetupLesson(d, input, {today:'2026-12-05', R}), null);
  const gone = base({deleted:{lessons:['lesson-setup-20261208']}});
  assert.equal(P.addSetupLesson(gone, input, {today:'2026-12-05', R}), null);
  // Another lesson on that day: not doubled.
  const busy = base({lessons:[lesson('mine', '2026-12-08', 'scheduled')]});
  assert.equal(P.addSetupLesson(busy, input, {today:'2026-12-05', R}), null);
  assert.throws(() => P.setupLesson({weekday:2, time:'25:00'}, {today:'2026-12-05'}), /시간/);
});

test('step 4: the three modes map to one pass, one payment and one adjustment; no payment date says so in the memo', () => {
  const pack = P.setupPlan({mode:'pack', count:'4', amount:'280,000', used:'1', paidDate:''}, {today:'2026-12-05', teacher:'가상 선생'});
  assert.deepEqual(pack, {reference:'vzip-setup-1', pass:{name:'레슨권 4회', totalUnits:400, amount:280000, teacher:'가상 선생', memo:'처음 설정'},
    payment:{date:'2026-12-05', kind:'payment', amount:280000, memo:'날짜 모름 · 처음 설정', reference:'vzip-setup-1'},
    adjustment:{date:'2026-12-05', unitsDelta:-100, amountDelta:0, memo:'처음 설정 · 이 앱을 쓰기 전에 한 레슨 1회'}, left:3});
  const once = P.setupPlan({mode:'once', amount:'70000', paidDate:'2026-12-01'}, {today:'2026-12-05'});
  assert.deepEqual([once.pass.name, once.pass.totalUnits, once.payment.date, once.payment.memo, once.adjustment, once.left], ['레슨 1회', 100, '2026-12-01', '처음 설정', null, 1]);
  const month = P.setupPlan({mode:'month', count:'4', amount:'300000', used:'2', paidDate:'2026-11-30'}, {today:'2026-12-05'});
  assert.deepEqual([month.pass.name, month.pass.totalUnits, month.left], ['11월 레슨비 4회', 400, 2]);
  assert.equal(P.leftOf({mode:'pack', count:'4', used:'1'}), 3);
  assert.equal(P.leftOf({mode:'pack', count:'', used:'1'}), null);
  assert.throws(() => P.readFees({mode:'pack', count:'4', amount:'', used:'0'}), /레슨비/);
  assert.throws(() => P.readFees({mode:'pack', count:'4', amount:'1', used:'5'}), /많아요/);
  assert.throws(() => P.readFees({mode:'pack', count:'4', amount:'1', used:'4'}), /남은 레슨이 없어요/);
});

test('step 4 through billing/core.js setup.create: all at once, never twice, and the remaining count is right', () => {
  let n = 0; const ctx = {uid:() => 'id' + (n++), now:'2026-12-05T01:00:00.000Z'};
  const plan = P.setupPlan({mode:'pack', count:'4', amount:'280000', used:'1'}, {today:'2026-12-05', teacher:'가상 선생'});
  const empty = C.empty('device');
  const a = C.reduce(empty, {type:'setup.create', payload:plan}, ctx);
  assert.deepEqual([a.passes.length, a.payments.length, a.adjustments.length, a.deductions.length], [1, 1, 1, 0]);
  const t = C.totals(a).total;
  assert.deepEqual([t.chargedUnits, t.remainingUnits, t.amount, t.paid, t.unpaid], [300, 300, 280000, 280000, 0]);
  assert.equal(a.payments[0].passId, a.passes[0].id); assert.equal(a.adjustments[0].passId, a.passes[0].id);
  assert.equal(a.revision, empty.revision + 1);
  // Again (a second tap, another device after sync): unchanged.
  const b = C.reduce(a, {type:'setup.create', payload:plan}, ctx);
  assert.deepEqual(b, a);
  // A ledger that already has a pass: left as it is.
  const other = C.reduce(empty, {type:'pass.save', payload:{name:'내 레슨권', totalUnits:1000, amount:1}}, ctx);
  assert.deepEqual(C.reduce(other, {type:'setup.create', payload:plan}, ctx), other);
  // A refused part refuses the whole (nothing half-made).
  assert.throws(() => C.reduce(empty, {type:'setup.create', payload:{...plan, payment:{...plan.payment, date:'not a date'}}}, ctx));
  assert.throws(() => C.reduce(empty, {type:'setup.create', payload:{...plan, adjustment:{...plan.adjustment, unitsDelta:-400}}}, ctx), /적어야/);
  // passes(): what the 레슨 tab shows from that ledger.
  const doc = a, left = C.totals(doc).total.remainingUnits;
  assert.deepEqual(P.passes(doc, left), {left:300, total:400, level:'ok'});
  assert.deepEqual(P.passes(doc, 100), {left:100, total:400, level:'low'});
  assert.deepEqual(P.passes(doc, 0).level, 'empty');
  assert.equal(P.passes(C.empty('device'), null), null);
});

test('the 레슨 tab reads: next and last lesson, the repeat chips, and the summary counts from what exists', () => {
  const d = base({lessons:[lesson('a', '2026-11-21'), lesson('b', '2026-11-28', 'scheduled'), lesson('c', '2026-12-12', 'scheduled'), lesson('x', '2026-12-01', 'cancelled')],
    assignments:[{id:'h1', lessonIds:['b'], status:'done'}, {id:'h2', lessonId:'b', status:'active'}, {id:'h3', lessonIds:['a'], status:'active'}],
    practices:[{id:'p1', date:'2026-11-30', minutes:20}, {id:'p2', date:'2026-11-28', minutes:20}, {id:'p3', date:'2026-12-02', durationSeconds:20}]});
  assert.equal(P.nextLesson(d, '2026-12-05').id, 'c');
  assert.equal(P.lastLesson(d, '2026-12-05').id, 'b'); // past and still "scheduled": it took place
  R.setRepeat(d, 'c', 7, {uid:'r'});
  assert.deepEqual(P.repeatDates(d, P.nextLesson(d, '2026-12-05'), R), {every:7, dates:['2026-12-12', '2026-12-19', '2026-12-26']});
  const T = require('../app/practice-time-model.js');
  const D = require('../app/lesson-day-model.js');
  // No 숙제 count any more: 이번 주 디렉션 (b's active rows: h2) and whether each was tried since b's day.
  let p = P.progress(d, {T, D, last:P.lastLesson(d, '2026-12-05'), today:'2026-12-05'});
  assert.deepEqual(p, {from:'2026-11-28', directions:null, week:{tried:0, total:1}, practices:1, takes:0});
  // 지켰어요 counts taps only: a practice record that did the row is not a tap, a [지켰어요] tap is.
  d.practices.push({id:'p4', date:'2026-12-03', minutes:10, completed:['h2']});
  p = P.progress(d, {T, D, last:P.lastLesson(d, '2026-12-05'), today:'2026-12-05'});
  assert.deepEqual(p.week, {tried:0, total:1});
  d.assignments.find(t => t.id === 'h2').kept = [Date.UTC(2026, 11, 3)];
  p = P.progress(d, {T, D, last:P.lastLesson(d, '2026-12-05'), today:'2026-12-05'});
  assert.deepEqual(p.week, {tried:1, total:1});
  assert.equal(P.progress(d, {T, last:P.lastLesson(d, '2026-12-05'), today:'2026-12-05'}).week, null); // without the lesson-day model: nothing made up
  assert.equal(P.progress(d, {last:null}), null);
  assert.deepEqual(P.SEGMENTS.map(s => s[1]), ['이번 주', '남은 것', '끝', '전체']);
  assert.equal(P.inSegment('doing', 'relapsed'), true); assert.equal(P.inSegment('stable', 'relapsed'), false); assert.equal(P.inSegment('all', 'stable'), true);
});

test('디렉션 on screen: groups and assignment-only rows in one list, 이번 주 from lesson-day-model, data untouched', () => {
  const IM = require('../app/issue-model.js'), D = require('../app/lesson-day-model.js');
  const made = Date.parse('2026-11-28T12:00:00Z'), dayOf = ms => new Date(ms).toISOString().slice(0, 10);
  const d = base({lessons:[lesson('a', '2026-11-21'), lesson('b', '2026-11-28'), lesson('c', '2026-12-12', 'scheduled')],
    issues:[{kind:'issue', id:'issue:g1', title:'숨 미리 쉬기', created:made}],
    scoreAnnotations:[{kind:'score-point', id:'point:1', text:'숨 미리', created:made, lessonId:'b', issueId:'issue:g1'}, {kind:'score-point', id:'point:2', text:'모음 열기', created:made, lessonId:'b'}],
    assignments:[{id:'w1', pointId:'point:1', lessonId:'b', lessonIds:['b'], title:'숨 미리', status:'active', created:made},
      {id:'w2', pointId:'point:2', lessonId:'b', lessonIds:['b'], title:'모음 열기', status:'active', created:made},
      {id:'t1', lessonId:'b', lessonIds:['b'], title:'2절 가사 외우기', status:'active', created:made},
      {id:'t2', title:'예전 디렉션', status:'done', doneAt:made, created:made - 864e5 * 30},
      {id:'t3', lessonId:'a', lessonIds:['a'], title:'지난 디렉션', status:'active', created:made - 864e5 * 7}],
    deleted:{assignments:['gone']}});
  d.assignments.push({id:'gone', lessonId:'b', title:'지운 것', status:'active'});
  const before = JSON.stringify(d), today = '2026-12-05';
  assert.equal(P.weekLesson(d, today).id, 'b');
  const rows = P.directionRows(d, {IM, D, lessonId:'b', today, dayOf});
  assert.deepEqual(rows.map(r => [r.kind, r.id, r.status, r.week]).sort(), [
    ['issue', 'issue:g1', 'open', true], ['task', 't1', 'active', true], ['task', 't2', 'done', false], ['task', 't3', 'active', false], ['task', 'w2', 'active', true]]);
  const by = id => rows.find(r => r.id === id);
  assert.equal(rows.length, 5);                                       // w1 marks its group (not listed again); 'gone' is deleted
  assert.equal(by('issue:g1').week, true); assert.equal(by('w2').week, true); assert.equal(by('t1').week, true);
  assert.equal(by('t2').week, false); assert.equal(by('t3').week, false);
  assert.deepEqual(rows.slice(0, 3).map(r => r.week), [true, true, true]); // 이번 주 first
  const count = seg => rows.filter(r => P.inSegment(seg, r)).map(r => r.id).sort();
  assert.deepEqual(count('week'), ['issue:g1', 't1', 'w2']);
  assert.deepEqual(count('doing'), ['issue:g1', 't1', 't3', 'w2']);
  assert.deepEqual(count('stable'), ['t2']);                          // a done assignment-only row is 몸에 붙음
  assert.equal(count('all').length, 5);
  // A group at 안정화 is 몸에 붙음 too; an assignment-only row is never 재발.
  assert.equal(P.inSegment('stable', {kind:'issue', status:'stable'}), true);
  assert.equal(P.inSegment('doing', {kind:'task', status:'active'}), true);
  // The summary: 이번 주 디렉션 counted once per group (w1 → g1) and per own row (w2, t1).
  const p = P.progress(d, {IM, D, T:require('../app/practice-time-model.js'), last:P.lastLesson(d, today), today, dayOf});
  assert.deepEqual(p.week, {tried:0, total:3});
  // 했어요 = a [지켰어요] / [했어요] tap that counts now (one before `since` does not).
  const k = structuredClone(d); k.assignments.find(t => t.id === 'w1').kept = [made + 1000];
  Object.assign(k.assignments.find(t => t.id === 't1'), {kept:[made + 1000], since:made + 5000});
  assert.deepEqual(P.progress(k, {IM, D, last:P.lastLesson(k, today), today, dayOf}).week, {tried:1, total:3});
  // 한 번 나온 디렉션: a point in no group and with no row yet is listed too (not 이번 주, never 끝), newest first after 이번 주.
  const q = structuredClone(d); q.scoreAnnotations.push({kind:'score-point', id:'point:3', text:'턱 내리기', created:made + 5, lessonId:'b', songId:'s1'});
  const more = P.directionRows(q, {IM, D, lessonId:'b', today, dayOf}), loose = more.find(r => r.id === 'point:3');
  assert.equal(more.length, 6);
  assert.deepEqual([loose.kind, loose.title, loose.status, loose.week, loose.lessonId], ['point', '턱 내리기', 'open', false, 'b']);
  assert.equal(P.settled(loose), false); assert.equal(P.inSegment('doing', loose), true); assert.equal(P.inSegment('week', loose), false);
  assert.deepEqual(more.slice(0, 3).map(r => r.week), [true, true, true]);
  // A done row leaves 이번 주 (lesson-day-model: 이번 주 is an active row), as on 레슨 정리.
  const e = structuredClone(d); e.assignments.find(t => t.id === 't1').status = 'done';
  assert.deepEqual(P.progress(e, {IM, D, last:P.lastLesson(e, today), today, dayOf}).week, {tried:0, total:2});
  // Today's lesson becomes the 이번 주 lesson once 레슨 정리 linked a row to it.
  const f = structuredClone(d); f.lessons.push(lesson('t', today, 'scheduled')); assert.equal(P.weekLesson(f, today).id, 'b');
  f.assignments.push({id:'n1', lessonId:'t', lessonIds:['t'], title:'새 할 일', status:'active'}); assert.equal(P.weekLesson(f, today).id, 't');
  assert.equal(JSON.stringify(d), before);                            // reading writes nothing
});
