// 체험 모드의 예시 학생 (app/demo-data.js): invented, self-contained, readable by the app's own models.
const test = require('node:test');
const assert = require('node:assert/strict');
const Demo = require('../app/demo-data.js');
const IM = require('../app/issue-model.js');
const L = require('../app/levels-model.js');
const JM = require('../app/journal-model.js');
const CM = require('../app/condition-model.js');

const TODAY = '2026-12-05';
const full = () => { const b = Demo.build({today:TODAY}); Demo.enrich(b.db, {IM, L, JM, CM, today:TODAY}); return b; };
const ids = db => Object.entries(db).filter(([, v]) => Array.isArray(v)).flatMap(([k, v]) => v.map(x => [k, String(x?.id)]));

test('three months of records that end today, the same for the same day', () => {
  assert.deepEqual(Demo.build({today:TODAY}), Demo.build({today:TODAY}));
  const a = full();
  assert.equal(a.db.songs.length, 3);
  const dates = [...a.db.practices.map(p => p.date), ...a.media.map(m => m.recordedDate)].filter(Boolean).sort();
  assert.ok(dates[0] >= Demo.shift(TODAY, -Demo.DAYS), dates[0]);
  assert.ok(dates.at(-1) <= TODAY);
  assert.ok(dates[0] <= Demo.shift(TODAY, -80), 'about three months');
  // Every area the tutorial talks about has something to show.
  for (const k of ['songs', 'lessons', 'assignments', 'practices', 'performances', JM.KEY, CM.KEY, 'dailyGoals']) assert.ok(a.db[k].length > 0, k);
  assert.ok(a.db.practices.some(p => p.dailySet), '오늘의 연습 runs');
  assert.ok(a.db.practices.some(p => p.voiceCheck), '보이스 체크');
  assert.ok(a.db.lessons.some(l => l.status === 'scheduled' && l.date > TODAY), 'a next lesson');
  assert.ok(a.db.performances.every(p => p.ownerId === Demo.OWNER && p.start > TODAY));
});

test('invented and marked: demo ids, no audio, no address, no account', () => {
  const {db, media} = full();
  for (const [k, id] of ids(db)) assert.match(id, /demo|^level-state$|^skill-step:|^journal:\d|^condition:\d|^c\d$/, k + ' ' + id);
  for (const m of media) {
    assert.equal(m.demo, true); assert.match(m.id, /^demo-/);
    for (const k of ['blob', 'url', 'remoteUrl', 'cloudPath', 'storagePath', 'r2Key', 'path']) assert.equal(m[k], undefined, k);
  }
  const text = JSON.stringify({db, media});
  assert.doesNotMatch(text, /@[a-z0-9-]+\.[a-z]/i, 'no e-mail address');
  assert.doesNotMatch(text, /https?:\/\//, 'no link');
  assert.doesNotMatch(text, /supabase|workers\.dev|r2\./i);
  assert.ok(text.length < 400_000, 'small enough for an in-memory store: ' + text.length);
});

test('the app’s own models read it: problems, 기본기 steps, a level', () => {
  const {db, media} = full();
  // Lesson points grouped into the “턱 힘” problem, improving, with solutions and trials.
  const jaw = IM.issue(db, 'issue:demo-jaw');
  assert.ok(jaw, '턱 힘 problem');
  assert.ok(IM.solutionsOf(db, 'issue:demo-jaw').length >= 2);
  assert.ok(db.scoreAnnotations.filter(a => a.kind === 'score-point').length >= 6);
  // Levels: earned steps and a level well above the start.
  const lv = L.level(db, {today:TODAY});
  assert.ok(lv.level >= 5, 'level ' + lv.level);
  assert.ok(db.practicePlans.some(p => p.id === 'level-state'));
  assert.ok(db.practicePlans.filter(p => p.kind === L.STEP_KIND).length >= 8);
  // Measured recordings get better over the three months.
  const m2 = media.filter(m => m.analysis?.v >= 2).sort((a, b) => a.created - b.created);
  assert.ok(m2.length >= 20);
  assert.ok(m2.at(-1).analysis.metrics.intonation.meanAbsCents < m2[0].analysis.metrics.intonation.meanAbsCents);
  // 다이어리 written by its models: a condition most days, a journal every other day, all before today.
  assert.ok(db[JM.KEY].length >= 8 && db[CM.KEY].length >= 12);
  assert.ok([...db[JM.KEY], ...db[CM.KEY]].every(r => r.date < TODAY && r.updatedAt));
  assert.ok(db[CM.KEY].every(r => r.id === CM.idOf(r.date, 'day') && r.throat >= 1 && r.throat <= 5));
  // Each build starts fresh (enrich wrote only into its own copy).
  assert.equal(Demo.build({today:TODAY}).db.practicePlans.length, 0);
});
