// 지난 녹음 묶기 (app/past-link-model.js): which past takes are proposed, to which record of the same day and song, and
// the rule that cannot bend — practice time per day and song is the same before and after (and after 되돌리기).
// Node only; invented data.
const test = require('node:test'), assert = require('node:assert/strict');
const P = require('../app/past-link-model.js'), R = require('../app/goal-routines.js'), T = require('../app/recording-time-model.js');
const TODAY = '2026-11-29', D = '2026-10-03', E = '2026-10-04';
const take = (id, songId, extra = {}) => ({id, songId, date:D, seconds:90, created:Number(id.replace(/\D/g, '')) || 1, name:id, lesson:false, performance:false, timeEligible:!!songId, ...extra});
const recsOf = items => items.filter(m => m.timeEligible).map(m => ({id:m.id, songId:m.songId, date:m.date, seconds:m.seconds}));
// The app's state: the automatic recording time has caught up.
const ready = (db, items) => P.settle(db, recsOf(items), 1);
const timeOf = db => Object.fromEntries([...P.totals(db)].sort());
const after = (db, items, list) => { const c = JSON.parse(JSON.stringify(db)); const r = P.apply(c, list, {now:7}); P.settle(c, recsOf(items), 7); return {db:c, r}; };

test('past takes with a song that no record holds: that day\'s goal for the song first, else its practice row, else left as is', () => {
  const items = [take('t1', 's1'), take('t2', 's2'), take('t3', 's3'), take('t4', ''), take('t5', 's1', {lesson:true}), take('t6', 's1', {performance:true}),
    take('t7', 's1', {date:TODAY}), take('t8', 's1'), take('t9', 's1'), take('t10', 's1', {date:E})];
  const db = ready({dailyGoals:[{id:'g1', date:D, songId:'s1', title:'고음 연습', completed:false}],
    practices:[{id:'p2', date:D, songId:'s2', minutes:20, manualMinutes:20, practiceMode:'song'}, {id:'p8', date:D, songId:'s9', minutes:5, practiceMode:'song', mediaIds:['t8']}],
    lessons:[{id:'l1', recordings:[{id:'t9'}]}], deleted:{media:['t10']}}, items);
  const p = P.plan(db, items, {today:TODAY});
  assert.deepEqual(p.ready.map(t => [t.id, t.target.kind, t.target.goalId || t.target.practiceId]), [['t1', 'goal', 'g1'], ['t2', 'practice', 'p2']]);
  assert.equal(p.ready[0].target.title, '고음 연습');
  assert.deepEqual(p.skipped.map(t => [t.id, t.reason]), [['t3', 'none']]);
  assert.deepEqual(p.counts, {songless:1, linked:2, lessonOrStage:2});
  const before = JSON.parse(JSON.stringify(db)), {db:out, r} = after(db, items, p.ready);
  assert.deepEqual(r.missed, []);
  // The goal: linked, not completed, no minutes; the row: one more id; time per day and song unchanged.
  const g = out.dailyGoals[0];
  assert.deepEqual([g.completed, g.performance.minutes, g.performance.mediaIds], [false, null, ['t1']]);
  assert.deepEqual(out.practices.find(x => x.id === 'p2').mediaIds, ['t2']);
  assert.deepEqual(timeOf(out), timeOf(before));
  assert.deepEqual(Object.keys(out).sort(), Object.keys(before).sort());
  for (const id of ['t1', 't2']) assert.ok(P.linkedIds(out).has(id));
  assert.equal(P.linkedIds(out).has('t3'), false);
  // Asked again: nothing left to link but t3 (no record that day).
  const again = P.plan(out, items, {today:TODAY});
  assert.deepEqual([again.ready.length, again.skipped.map(t => t.id)], [0, ['t3']]);
});

test('a take counted by the automatic recording time: linked to the goal, the 곡 녹음 time stays (the goal adds nothing)', () => {
  const items = [take('t1', 's1', {seconds:130}), take('t2', 's1', {seconds:50})];
  const db = ready({dailyGoals:[{id:'g1', date:D, songId:'s1', title:'g', completed:true}], practices:[]}, items);
  assert.equal(db.practices.find(x => x.id === 'rec-time:' + D + ':s1').minutes, 3);
  const p = P.plan(db, items, {today:TODAY});
  assert.deepEqual(p.ready.map(t => t.target.goalId), ['g1', 'g1']);
  const {db:out} = after(db, items, p.ready);
  assert.equal(out.practices.find(x => x.id === 'rec-time:' + D + ':s1').minutes, 3);
  assert.deepEqual(timeOf(out), timeOf(db));
  assert.equal(out.dailyGoals[0].completed, true);
});

test('time would move: a row of the song with no time would take the take\'s length out of the automatic time — left with a reason', () => {
  const items = [take('t1', 's1', {seconds:300})];
  const db = ready({practices:[{id:'m0', date:D, songId:'s1', minutes:0, manualMinutes:0, practiceMode:'song', memo:'메모만'}]}, items);
  assert.equal(P.totals(db).get(D + '|s1'), 5);
  const p = P.plan(db, items, {today:TODAY});
  assert.deepEqual(p.ready, []);
  assert.deepEqual(p.skipped.map(t => [t.id, t.reason]), [['t1', 'time']]);
  // Linking it anyway (what the check prevents) would have changed the day's time.
  const naive = JSON.parse(JSON.stringify(db));
  P.link(naive, 't1', {kind:'practice', practiceId:'m0'});P.settle(naive, recsOf(items));
  assert.notDeepEqual(timeOf(naive), timeOf(db));
  // A goal of that day with a 0-minute row (perform without time) is the same: skipped, the next record is tried.
  const db2 = ready({dailyGoals:[{id:'g1', date:D, songId:'s1', title:'g', completed:true, performance:{minutes:null, mediaIds:[], at:1}}],
    practices:[{id:'goal:g1', date:D, songId:'s1', minutes:0, manualMinutes:0, practiceTimeSource:'goal', practiceMode:'song', mediaIds:[]},
      {id:'m1', date:D, songId:'s1', minutes:0, manualMinutes:0, practiceMode:'song'}]}, items);
  const p2 = P.plan(db2, items, {today:TODAY});
  assert.deepEqual(p2.skipped.map(t => t.reason), ['time']);
});

test('an imported row (시간 미입력) is not used: the automatic time would recount it and not give the minutes back on 되돌리기', () => {
  const imp = (id, ids, extra = {}) => ({id, date:D, songId:'s1', minutes:0, manualMinutes:0, practiceTimeSource:'unconfirmed', practiceMode:'song', mediaIds:ids, ...extra});
  const items = [take('a1', 's1', {seconds:60}), take('b2', 's1', {seconds:60})];
  const db = ready({practices:[imp('imp', ['a1']), imp('imp2', [], {practiceTimeSource:'recording', fromUnconfirmed:true})]}, items), p = P.plan(db, items, {today:TODAY});
  assert.deepEqual([p.ready.length, p.skipped.map(t => [t.id, t.reason])], [0, [['b2', 'none']]]);
  // What it would do: the row counts the take, and after the take leaves it keeps those minutes.
  const naive = JSON.parse(JSON.stringify(db));
  P.link(naive, 'b2', {kind:'practice', practiceId:'imp2'});P.settle(naive, recsOf(items));
  P.undo(naive, [{mediaId:'b2', kind:'practice', practiceId:'imp2'}]);P.settle(naive, recsOf(items));
  assert.notDeepEqual(timeOf(naive), timeOf(db));
});

test('a goal holding 20 recordings, or whose row lists one the goal does not, is passed over (no link is ever dropped)', () => {
  const ids = Array.from({length:20}, (_, i) => 'x' + i);
  const items = [take('t1', 's1')];
  const db = ready({dailyGoals:[{id:'g1', date:D, songId:'s1', title:'full', performance:{minutes:null, mediaIds:ids, at:1}},
    {id:'g2', date:D, songId:'s1', title:'odd', performance:{minutes:null, mediaIds:[], at:1}}],
    practices:[{id:'goal:g2', date:D, songId:'s1', minutes:10, manualMinutes:10, practiceTimeSource:'goal', practiceMode:'song', mediaIds:['y']},
      {id:'p1', date:D, songId:'s1', minutes:10, manualMinutes:10, practiceMode:'song'}]}, items);
  const p = P.plan(db, items, {today:TODAY});
  assert.deepEqual(p.ready.map(t => t.target), [{kind:'practice', practiceId:'p1'}]);
  const {db:out} = after(db, items, p.ready);
  assert.deepEqual(out.dailyGoals[0].performance.mediaIds, ids);
  assert.deepEqual(out.practices.find(x => x.id === 'goal:g2').mediaIds, ['y']);
});

test('되돌리기: exactly the links of the batch go — goals as they were (a record made by the link goes), rows as they were', () => {
  const items = [take('t1', 's1'), take('t2', 's1'), take('t3', 's2'), take('t4', 's3')];
  const db = ready({dailyGoals:[{id:'g1', date:D, songId:'s1', title:'g'}, {id:'g3', date:D, songId:'s3', title:'h', performance:{minutes:null, mediaIds:['old'], at:1}}],
    practices:[{id:'p2', date:D, songId:'s2', minutes:15, manualMinutes:15, practiceMode:'song'}]}, items);
  const before = JSON.parse(JSON.stringify(db));
  const p = P.plan(db, items, {today:TODAY}), out = JSON.parse(JSON.stringify(db)), {done} = P.apply(out, p.ready, {now:9});
  assert.equal(done.length, 4);
  assert.equal(P.undo(out, done, {now:10}), 4);
  P.settle(out, recsOf(items), 10);
  assert.equal('performance' in out.dailyGoals[0], false);
  assert.deepEqual(out.dailyGoals[1].performance.mediaIds, ['old']);
  assert.equal('mediaIds' in out.practices.find(x => x.id === 'p2'), false);
  assert.deepEqual([...P.linkedIds(out)].sort(), [...P.linkedIds(before)].sort());
  assert.deepEqual(timeOf(out), timeOf(before));
  // Undo again: nothing left to undo.
  assert.equal(P.undo(out, done), 0);
});

test('apply checks each take again: one linked meanwhile, or a record gone, is missed, not linked twice', () => {
  const items = [take('t1', 's1'), take('t2', 's2')];
  const db = ready({dailyGoals:[{id:'g1', date:D, songId:'s1', title:'g'}], practices:[{id:'p2', date:D, songId:'s2', minutes:15, manualMinutes:15, practiceMode:'song'}]}, items);
  const p = P.plan(db, items, {today:TODAY});
  R.linkRecording(db, 'g1', 't1');db.practices = [];
  const r = P.apply(db, p.ready);
  assert.deepEqual([r.done.length, r.missed], [0, ['t1', 't2']]);
  assert.deepEqual(db.dailyGoals[0].performance.mediaIds, ['t1']);
});

test('groups: month → day → song and record, newest first', () => {
  const items = [take('t1', 's1'), take('t2', 's1'), take('t3', 's1', {date:E}), take('t4', 's2', {date:'2026-09-30'})];
  const db = ready({dailyGoals:[{id:'g1', date:D, songId:'s1', title:'g'}, {id:'g3', date:E, songId:'s1', title:'h'}],
    practices:[{id:'p4', date:'2026-09-30', songId:'s2', minutes:10, manualMinutes:10, practiceMode:'song'}]}, items);
  const g = P.groups(P.plan(db, items, {today:TODAY}).ready);
  assert.deepEqual(g.map(m => [m.month, m.days.map(d => [d.date, d.groups.map(x => [x.songId, x.takes.map(t => t.id).join()])])]), [
    ['2026-10', [[E, [['s1', 't3']]], [D, [['s1', 't1,t2']]]]], ['2026-09', [['2026-09-30', [['s2', 't4']]]]]]);
  // only: just the ticked takes are proposed, the rest still count for the time.
  assert.deepEqual(P.plan(db, items, {today:TODAY, only:new Set(['t2'])}).ready.map(t => t.id), ['t2']);
});

// Property: random days, songs, rows, goals and takes. Whatever is proposed — all of it, a random part, or undone —
// every day's and song's practice time is the same as before, the links appear and disappear exactly, and nothing
// but the target records changes.
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function fixture(seed) {
  const r = rng(seed), pick = a => a[Math.floor(r() * a.length)], chance = p => r() < p;
  const days = ['2026-10-01', '2026-10-02', '2026-11-03', '2026-11-28', TODAY], songs = ['s1', 's2', 's3'];
  const items = [];
  for (let i = 0, n = 2 + Math.floor(r() * 14); i < n; i++) {
    const songId = chance(.12) ? '' : pick(songs), lesson = chance(.08), performance = chance(.05), seconds = chance(.1) ? 0 : Math.floor(r() * 420) + 5;
    items.push({id:'m' + i, songId, date:pick(days), seconds, created:i + 1, name:'m' + i, lesson, performance, timeEligible:!!songId && seconds > 0 && !lesson && !performance && chance(.88)});
  }
  const ofDay = (d, s) => items.filter(m => m.date === d && m.songId === s).map(m => m.id);
  const some = ids => ids.filter(() => chance(.4));
  const db = {songs:songs.map(id => ({id})), dailyGoals:[], practices:[], lessons:[], deleted:{practices:[], dailyGoals:[], media:[]}};
  for (let i = 0, n = Math.floor(r() * 5); i < n; i++) {
    const d = pick(days), s = pick(songs), g = {id:'g' + i, date:d, songId:s, title:'목표 ' + i, completed:chance(.5), order:Math.floor(r() * 3), created:i};
    if (chance(.5)) g.performance = {minutes:chance(.5) ? Math.floor(r() * 30) + 1 : null, mediaIds:some(ofDay(d, s)), at:1};
    if (g.performance && chance(.6)) db.practices.push({id:'goal:' + g.id, date:d, songId:s, minutes:g.performance.minutes || 0, manualMinutes:g.performance.minutes || 0, practiceTimeSource:'goal', practiceMode:'song', mediaIds:g.performance.mediaIds.slice(), goalId:g.id});
    if (chance(.1)) db.deleted.dailyGoals.push(g.id);
    db.dailyGoals.push(g);
  }
  for (let i = 0, n = Math.floor(r() * 7); i < n; i++) {
    const d = pick(days), s = pick(songs), kind = pick(['entered', 'entered', 'zero', 'import', 'training', 'set', 'room', 'blankTime']);
    const row = {id:'p' + i, date:d, songId:s, practiceMode:'song'};
    if (kind === 'entered') Object.assign(row, {minutes:Math.floor(r() * 50) + 1, manualMinutes:Math.floor(r() * 50) + 1, practiceTimeSource:chance(.5) ? 'manual' : undefined}, chance(.5) ? {mediaIds:some(ofDay(d, s))} : {});
    if (kind === 'zero') Object.assign(row, {minutes:0, manualMinutes:0}, chance(.5) ? {mediaIds:some(ofDay(d, s))} : {});
    if (kind === 'blankTime') Object.assign(row, {minutes:'', manualMinutes:null});
    if (kind === 'import') Object.assign(row, {minutes:0, manualMinutes:0, practiceTimeSource:'unconfirmed', mediaIds:some(ofDay(d, s))});
    if (kind === 'training') Object.assign(row, {songId:'', practiceMode:'training', minutes:Math.floor(r() * 20) + 1, mediaIds:some(items.filter(m => m.date === d).map(m => m.id))});
    if (kind === 'set') Object.assign(row, {practiceSetId:'set1', minutes:Math.floor(r() * 10), mediaIds:some(ofDay(d, s))});
    if (kind === 'room') Object.assign(row, {practiceRoom:true, minutes:5, manualMinutes:5});
    if (chance(.08)) db.deleted.practices.push(row.id);
    db.practices.push(row);
  }
  if (chance(.3)) db.lessons.push({id:'l1', recordings:some(items.map(m => m.id)).map(id => ({id}))});
  if (chance(.2)) db.deleted.media.push(pick(items).id);
  // An automatic row the person edited, now theirs.
  if (chance(.15)) db.practices.push({id:'rec-time:' + days[0] + ':s1', date:days[0], songId:'s1', minutes:9, manualMinutes:9, practiceTimeSource:'manual', practiceMode:'song', mediaIds:ofDay(days[0], 's1').slice(0, 1)});
  return {db:P.settle(db, recsOf(items.filter(m => !db.deleted.media.includes(m.id))), 1), items, r};
}
const strip = x => JSON.parse(JSON.stringify(x, (k, v) => ['updatedAt', 'performedAt', 'at'].includes(k) ? undefined : v));

test('property: over 600 random libraries, linking (all, a part, then undoing) never changes any day\'s or song\'s practice time', () => {
  let linkedTotal = 0, timeSkips = 0, noneSkips = 0, goals = 0, rows = 0;
  for (let seed = 1; seed <= Number(process.env.PL_SEEDS || 600); seed++) {
    const {db, items, r} = fixture(seed), base = timeOf(db), recs = recsOf(items.filter(m => !db.deleted.media.includes(m.id)));
    const was = P.linkedIds(db), p = P.plan(db, items, {today:TODAY});
    for (const t of p.ready) {
      const m = items.find(x => x.id === t.id);
      assert.ok(m.date < TODAY && m.songId && !m.lesson && !m.performance && !was.has(t.id) && !db.deleted.media.includes(t.id), 'seed ' + seed + ': only unlinked past song takes');
      if (t.target.kind === 'goal') goals++; else rows++;
    }
    timeSkips += p.skipped.filter(t => t.reason === 'time').length;noneSkips += p.skipped.filter(t => t.reason === 'none').length;
    assert.equal(P.keepsTime(db, items, p.ready), true, 'seed ' + seed);
    // All of it.
    const all = JSON.parse(JSON.stringify(db)), {done} = P.apply(all, p.ready, {now:5});P.settle(all, recs, 5);
    assert.equal(done.length, p.ready.length, 'seed ' + seed + ': every proposal applies');
    assert.deepEqual(timeOf(all), base, 'seed ' + seed + ': time per day and song');
    for (const t of p.ready) assert.ok(P.linkedIds(all).has(t.id), 'seed ' + seed);
    for (const id of was) assert.ok(P.linkedIds(all).has(id), 'seed ' + seed + ': no link lost');
    // Only the target records changed (the automatic time rows may follow, their minutes do not).
    const touched = new Set(p.ready.flatMap(t => t.target.kind === 'goal' ? [t.target.goalId, 'goal:' + t.target.goalId] : [String(t.target.practiceId)]));
    const keep = list => list.filter(x => !touched.has(String(x.id)) && !String(x.id).startsWith('rec-time:'));
    assert.deepEqual(strip(keep(all.dailyGoals)), strip(keep(db.dailyGoals)), 'seed ' + seed);
    assert.deepEqual(strip(keep(all.practices)), strip(keep(db.practices)), 'seed ' + seed);
    assert.deepEqual(Object.keys(all).sort(), Object.keys(db).sort());
    assert.equal(all.dailyGoals.filter(g => g.completed === true).length, db.dailyGoals.filter(g => g.completed === true).length, 'no goal completed');
    // Undo: links back to exactly what they were, time still the same.
    P.undo(all, done, {now:6});P.settle(all, recs, 6);
    assert.deepEqual([...P.linkedIds(all)].sort(), [...was].sort(), 'seed ' + seed + ': undo');
    assert.deepEqual(timeOf(all), base, 'seed ' + seed + ': time after undo');
    // A random part of it (the ticked groups), proposed again for just those.
    const only = new Set(p.ready.filter(() => r() < .5).map(t => t.id)), part = P.plan(db, items, {today:TODAY, only});
    assert.ok(part.ready.every(t => only.has(t.id)));
    const some = JSON.parse(JSON.stringify(db));P.apply(some, part.ready, {now:8});P.settle(some, recs, 8);
    assert.deepEqual(timeOf(some), base, 'seed ' + seed + ': time with a part ticked');
    linkedTotal += p.ready.length;
  }
  // The fixtures exercise every branch: goals, rows, takes the time rule keeps out, and days with no record.
  assert.ok(linkedTotal > 200 && goals > 50 && rows > 50 && timeSkips > 10 && noneSkips > 100, JSON.stringify({linkedTotal, goals, rows, timeSkips, noneSkips}));
});
