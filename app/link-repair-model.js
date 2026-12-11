/* 끊긴 연결 고치기 (owner approval 2026-12-06: dangling references only, no record is deleted). Pure: no storage, no DOM.
 * It works on the same broken links that 기록 연결 점검 counts (app/link-audit-model.js) and fixes only the ones that can
 * be unlinked without changing anything a screen counts:
 *  homework.practices   practices[].completed[] ids naming a removed 숙제 → moved, in order, to completedGone[] on the
 *                       same row. Minutes, date, mode, song, assignmentReps / assignmentNotes stay as they are.
 *  homework.goals       dailyGoals with source 'homework' and a removed sourceId → {source, sourceId} moved to
 *                       sourceGone, source becomes 'personal' (what a plain goal of one's own uses). Title, date, check,
 *                       routineId and order stay. The goal is never removed: deleting a 숙제 or a lesson keeps its goals.
 *  planGoals.goals      future, not completed daily goals of a 곡별 집중 연습 계획 that is no longer there at all →
 *                       sourceId moved to sourceGone. Goals of an ended (archived) plan are only shown: that plan's own
 *                       screen still counts them.
 * Only shown, never fixed: 곡 (songs / lessons are never touched, and a song that comes back links again) and 지운 녹음
 * (results about that recording; most of them live on songs). Same-id duplicates are left alone (which copy is meant is
 * not known). A row that is itself tombstoned is ignored, like the audit. Unknown fields are kept; a fix is idempotent:
 * once moved, nothing is left to move. A *Gone field is a deliberate record, never a broken link. */
((root) => {
'use strict';
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const arr = v => Array.isArray(v) ? v : [];
const gone = (db, k) => new Set(arr(isObj(db?.deleted) ? db.deleted[k] : null).map(String));
/** Live rows of a list (not tombstoned), as the audit reads them. */
const live = (db, k) => { const g = gone(db, k); return arr(db?.[k]).filter(x => isObj(x) && !(x.id != null && g.has(String(x.id)))); };
/** id → how many live rows carry it. */
const counted = rows => { const m = new Map(); for (const x of rows) if (x.id != null) m.set(String(x.id), (m.get(String(x.id)) || 0) + 1); return m; };
const copy = v => JSON.parse(JSON.stringify(v));
const SONG_LISTS = ['lessons', 'practices', 'assignments', 'dailyGoals', 'practicePlans', 'scoreAnnotations', 'comparisonReports', 'performances', 'videoFeedback'];

/* The fixes, one row at a time, on a copy. null: nothing to do on this row. */
const dangling = (p, tasks) => arr(p.completed).filter(id => id != null && !tasks.has(String(id)));
function fixPractice(p, tasks) {
  const out = dangling(p, tasks);
  if (!out.length) return null;
  if (p.completedGone !== undefined && !Array.isArray(p.completedGone)) return {skip:'odd'};
  const next = copy(p), drop = new Set(out);
  next.completed = arr(p.completed).filter(id => !drop.has(id));
  next.completedGone = [...arr(p.completedGone), ...out];
  return {row:next, ids:out};
}
const homeworkGoal = (g, tasks) => g.source === 'homework' && g.sourceId && !tasks.has(String(g.sourceId));
function fixGoal(g, source) {
  if (g.sourceGone !== undefined) return {skip:'odd'};
  const next = copy(g);
  next.sourceGone = {source:g.source, sourceId:g.sourceId};
  next.source = source;
  delete next.sourceId;
  return {row:next, ids:[g.sourceId]};
}
const planGoal = (g, today) => typeof g.sourceId === 'string' && g.sourceId.startsWith('monthly-plan:') && !g.completed && String(g.date || '') > String(today);

/** What is broken, what a fix would change, and the counts.
 * @returns {{items:Array, changes:Array, counts:Object}}
 *  items:   {group, id, date, title, n, fix:'fix'|'show', why?}  (why: 'duplicate' | 'odd' | 'ended-plan' | 'song' | 'recording')
 *  changes: {list, id, before, after, ids}  before/after: whole rows (copies); `after` has no new updatedAt (VZ.change stamps it)
 *  counts:  {homework, planGoals, songs, recordings, total, fixable, shown} — total and the four kinds match the audit */
function plan(db, {today = ''} = {}) {
  const items = [], changes = [];
  const tasks = new Set(live(db, 'assignments').map(t => String(t.id)));
  const practices = live(db, 'practices'), goals = live(db, 'dailyGoals');
  const pIds = counted(practices), gIds = counted(goals);
  const take = (list, row, group, fixed, title, n, dupes) => {
    const base = {group, id:String(row.id ?? ''), date:String(row.date || ''), title, n};
    if (row.id == null || row.id === '') { items.push({...base, fix:'show', why:'noid'}); return; }
    if (dupes.get(String(row.id)) > 1) { items.push({...base, fix:'show', why:'duplicate'}); return; }
    if (fixed.skip) { items.push({...base, fix:'show', why:fixed.skip}); return; }
    items.push({...base, fix:'fix'});
    changes.push({list, id:String(row.id), before:copy(row), after:fixed.row, ids:fixed.ids});
  };
  let homework = 0, planGoals = 0;
  for (const p of practices) {
    const n = dangling(p, tasks).length; if (!n) continue;
    homework += n;
    take('practices', p, 'homework.practices', fixPractice(p, tasks), '', n, pIds);
  }
  for (const g of goals) if (homeworkGoal(g, tasks)) {
    homework++;
    take('dailyGoals', g, 'homework.goals', fixGoal(g, 'personal'), String(g.title || ''), 1, gIds);
  }
  const plans = new Map(live(db, 'practicePlans').filter(p => p.kind === 'monthly-vocal').map(p => [String(p.id), p]));
  for (const g of goals) {
    if (!planGoal(g, today) || homeworkGoal(g, tasks)) continue;
    const p = plans.get(g.sourceId);
    if (p && !p.archived) continue;
    planGoals++;
    if (p) items.push({group:'planGoals.goals', id:String(g.id ?? ''), date:String(g.date || ''), title:String(g.title || ''), n:1, fix:'show', why:'ended-plan'});
    else take('dailyGoals', g, 'planGoals.goals', fixGoal(g, g.source), String(g.title || ''), 1, gIds);
  }
  // Shown only. The same reads as the audit, row by row.
  const songs = new Set(live(db, 'songs').map(s => String(s.id)));
  let songRefs = 0;
  for (const k of SONG_LISTS) for (const x of live(db, k)) {
    const ids = [...new Set([x.songId, ...arr(x.songIds)].filter(v => v != null && v !== '').map(String))];
    const n = ids.filter(id => !songs.has(id)).length;
    if (n) { songRefs += n; items.push({group:'songs.' + k, id:String(x.id ?? ''), date:String(x.date || ''), title:String(x.title || ''), n, fix:'show', why:'song'}); }
  }
  const media = gone(db, 'media');
  let recordings = 0;
  const rec = (k, x, ids) => { const n = ids.filter(id => id != null && id !== '' && media.has(String(id))).length; if (n) { recordings += n; items.push({group:'recordings.' + k, id:String(x.id ?? ''), date:String(x.date || ''), title:String(x.title || ''), n, fix:'show', why:'recording'}); } };
  for (const p of live(db, 'practicePlans')) if (p.period === 'ai-exercise') rec('practicePlans', p, [p.mediaId]);
  for (const r of live(db, 'scoreAnnotations')) if (r.kind === 'score-point-run') rec('scoreAnnotations', r, [r.recordingId]);
  for (const s of live(db, 'songs')) if (isObj(s.noteCompare?.takes)) rec('songs', s, Object.keys(s.noteCompare.takes));
  for (const r of live(db, 'comparisonReports')) if (r.kind === 'vocal-lab') rec('comparisonReports', r, [...arr(r.mediaIds), ...arr(r.snapshots).map(x => x?.id)]);
  const fixable = changes.reduce((n, c) => n + c.ids.length, 0), total = homework + planGoals + songRefs + recordings;
  return {items, changes, counts:{homework, planGoals, songs:songRefs, recordings, total, fixable, shown:total - fixable}};
}

const canon = v => Array.isArray(v) ? v.map(canon) : isObj(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])])) : v;
/** Same row, updatedAt and key order aside. */
const same = (a, b) => { const x = {...a}, y = {...b}; delete x.updatedAt; delete y.updatedAt; return JSON.stringify(canon(x)) === JSON.stringify(canon(y)); };
/** The one live row with this id, or null when there is none or more than one. */
function rowOf(db, list, id) {
  const g = gone(db, list), rows = arr(db?.[list]);
  const hits = []; for (let i = 0; i < rows.length; i++) if (isObj(rows[i]) && String(rows[i].id) === id && !g.has(id)) hits.push(i);
  return hits.length === 1 ? hits[0] : -1;
}
/** Write `rows` over the live rows they name, in place (call inside VZ.change). Each row is replaced only while it still
 * reads exactly as `expect` (updatedAt aside); otherwise it is left as it is and reported in `stale`.
 * apply(db, changes) writes the fix (expects `before`, writes `after`); undo(db, changes) writes `before` back over `after`. */
function put(db, changes, from, to) {
  const done = [], stale = [];
  for (const c of changes) {
    const i = rowOf(db, c.list, c.id);
    if (i < 0 || !same(db[c.list][i], c[from])) { stale.push(c.id); continue; }
    // The same object (other code may hold it), rebuilt key by key in the target's order: the row reads exactly as the
    // target. Its updatedAt is the target's old one until VZ.change stamps the changed row with a new one.
    const row = db[c.list][i];
    for (const k of Object.keys(row)) delete row[k];
    Object.assign(row, copy(c[to]));
    done.push(c.id);
  }
  return {done, stale};
}
const apply = (db, changes) => put(db, changes, 'before', 'after');
const undo = (db, changes) => put(db, changes, 'after', 'before');

const md = d => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || '')); return m ? Number(m[2]) + '월 ' + Number(m[3]) + '일' : '날짜 없는'; };
const quote = t => { const s = String(t || '').trim(); return s ? '‘' + (s.length > 24 ? s.slice(0, 24) + '…' : s) + '’' : ''; };
const LIST_NAME = {lessons:'레슨', practices:'연습', assignments:'디렉션', dailyGoals:'목표', practicePlans:'연습 계획', scoreAnnotations:'악보 표시', comparisonReports:'비교 기록', performances:'공연', videoFeedback:'영상 피드백', songs:'곡'};
/** One plain line per item. */
function text(it) {
  const day = md(it.date), kind = it.group.split('.')[1];
  if (it.group === 'homework.practices') return day + ' 연습 · 지워진 디렉션 ' + it.n + '개를 ‘지켰어요’로 가리켜요';
  if (it.group === 'homework.goals') return day + ' 목표 ' + quote(it.title) + ' · 지워진 디렉션을 가리켜요';
  if (it.group === 'planGoals.goals') return day + ' 목표 ' + quote(it.title) + ' · ' + (it.why === 'ended-plan' ? '끝난' : '지워진') + ' 집중 연습 계획을 가리켜요';
  if (it.group.startsWith('songs.')) return (it.date ? day + ' ' : '') + (LIST_NAME[kind] || '기록') + (it.title ? ' ' + quote(it.title) : '') + ' · 없는 곡 ' + it.n + '개를 가리켜요';
  return (it.date ? day + ' ' : '') + (LIST_NAME[kind] || '기록') + (it.title ? ' ' + quote(it.title) : '') + ' · 지운 녹음 ' + it.n + '개를 가리켜요';
}
const WHY = {noid:'기록 id가 없어서 그대로 둬요', duplicate:'같은 id가 두 번 있어서 어느 쪽인지 몰라 그대로 둬요', odd:'예전 보관 표시가 이미 있어서 그대로 둬요',
  'ended-plan':'끝난 계획의 기록에 들어 있어서 그대로 둬요', song:'곡이 다시 돌아오면 저절로 이어져서 그대로 둬요', recording:'그 녹음에 대한 결과라서 그대로 둬요'};
const api = {plan, apply, undo, text, WHY, same};
root.VzipLinkRepair = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
