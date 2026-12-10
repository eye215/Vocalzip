/* 레슨 지적 누적 추적 (docs/planner/00-설계결정.md §2.2, §4.1; 04 FR-L-01~07, FR-I-01~11): pure helpers, also loaded by
 * the Node tests (tests/issue-model.test.cjs). The screens are app/issues.js (VZ.lessonIssues).
 *
 * THE ONE PLACE that reads and writes the planner lists `issues` and `discoveries` (kinds 'trial', 'take'): every screen goes
 * through VzipIssueModel, so the T1-08 guard in tests/data-merge.test.cjs allows only this file.
 *
 * Structure: 발생 → 문제 → 해결책 → 시도.
 *   발생 (occurrence) = a 레슨 지적 row that already exists: scoreAnnotations {kind:'score-point', id:'point:<uid>', text,
 *     created, updated, songId?, measures?, lessonId?, tag?, scoreId?, retired?, stay?, fromMark?, …}. A point made from
 *     a 악보 필기 (fromMark) is one too: it is grouped and ranked here, never copied ("핵심은 한 번만 기록").
 *     This feature adds only optional fields to it: rank (1..n in its lesson), severity (1–5, 내 평가), issueId.
 *     songId and measures are optional here (FR-L-02): the older isPoint() just does not show a point without them.
 *   문제   issues {kind:'issue', id:'issue:<uuid>', title ≤80, skillKeys? ≤3, songIds? ≤10, mergedInto?, created}
 *   해결책 issues {kind:'solution', id:'sol:<uuid>', issueId, source:'teacher'|'self', lessonId?, text ≤500, created}
 *   상태   issues {kind:'status', id:'ist:<issueId>:<at>', issueId, at, status, note? ≤200} — added, never changed
 *   시도   discoveries {kind:'trial', id:'trial:<target>:<at base36><rand4>', target, date, at,
 *            result:'works'|'partial'|'not-yet'|'no', songId?, mediaId?, note? ≤200, created} — added; only its
 *            result / note may be changed later. target = a solution id (or, later, a 발성 감각 id: same rate function).
 *   녹음   discoveries {kind:'take', id:'take:<issueId>:<at base36><rand4>', issueId, mediaId, role:'take'|'example'
 *            (old rows: 'before'|'after'), date, created, lessonId?, verdict?:'better'|'same'|'notyet', note? ≤80,
 *            start?, end?, measures?, segBy?, updatedAt} — "this recording (or this part of it) is a try of this problem"
 *            (owner 2026-12-06 "레슨받고 특정구간(지적?)에 녹음한거 저장할 수 잇엇으면"). A problem's recordings are ONE list by
 *            time (owner 2026-12-08 "전후개념 없애자"; "레슨이든 연습이든 녹음에서 마디별로 지적구간따기"): role 'take' for
 *            every row written from now on. Rows written as 'before' / 'after' by the app before are kept exactly as
 *            they are and shown as ordinary items of the list (the app never rewrites them on its own; their verdict
 *            stays, but is no longer asked). 'example' (예시, owner 2026-12-08 "예시칸"): a teacher demonstration, a take
 *            that got it right, one to avoid (`note` says which, one line); its own small group, never counted as a try.
 *            A label only: the recording itself is never touched, moved or deleted here. date = the RECORDING's own day
 *            (never the day it was attached). One row per (problem, recording, place) — see attachTake; one lesson
 *            recording may give several sections to one problem, and a recording may be attached to several problems.
 *            Deleting a take or its problem drops the row only.
 *            구간 (owner 2026-12-08 "아니 구간별로 붙여야지 녹음도"): optional start / end (seconds of the recording,
 *            0 ≤ start < end ≤ its length, rounded to 0.01), measures? (the 디렉션's measures it was found for, "20–21")
 *            and segBy? ('auto': found by app/take-segment-model.js and confirmed by the person; 'hand': set by hand).
 *            The take then plays only that part. The recording itself is never cut, copied, re-encoded or moved.
 *            Compatibility with the app before (main 816d526a): its takeRows keeps only rows whose role it knows
 *            (before / after / example), so it neither shows, counts, changes nor deletes a 'take' row; the row stays in
 *            the store untouched (whole-record merge). Its own before / after / example rows read the same here.
 * Homework is linked on the homework side only: assignments.pointId (the point is never touched for it).
 * Counts, dates, rates, "최근 n번 레슨에서 언급 없음" are computed when read: no copy of them is stored anywhere.
 *
 * Rules that never bend (00 §4.1): the status is chosen by the person. The only change the app ever proposes is
 * "재발일까요?" (relapsed), and only after a new point is linked to a 부분 개선 / 안정화 problem. No code path here
 * returns or suggests 'stable' or "solved" because later lessons did not mention a problem.
 *
 * Writers take the store `d` (inside VZ.change) and change it in place; rows they touch keep every field they do not
 * set. Readers take the store and never change it. */
(function (root, factory) { const api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else root.VzipIssueModel = api; })(typeof self !== 'undefined' ? self : globalThis, () => {
'use strict';
// The word the person sees for a 지적 (app/point-word.js; Node: required). Messages added by the lesson-day work use it.
const PW = (typeof globalThis !== 'undefined' && globalThis.VzipPointWord) || (typeof require === 'function' ? require('./point-word.js') : null) || {NOUN:'디렉션', of:pair => '디렉션' + pair.split('/')[0]};
const ISSUES = 'issues', TRIALS = 'discoveries', POINTS = 'scoreAnnotations';
const POINT = 'score-point', ISSUE = 'issue', SOLUTION = 'solution', STATUS = 'status', TRIAL = 'trial', TAKE = 'take';
/** Route names (app/issues.js registers them with these). */
const ROUTES = Object.freeze({list:ISSUES, detail:'issue', prep:'lesson-prep'});
const TITLE_MAX = 80, TEXT_MAX = 500, NOTE_MAX = 200, POINT_MAX = 80, MIN_TRIALS = 3, SUGGEST_MIN = .6, SUGGEST_MAX = 3, MERGE_DEPTH = 10, RECENT_LESSONS = 4, FOCUS_MAX = 3;
/** The six statuses, in the order they are offered: [key, name, one line about it]. */
const STATUSES = Object.freeze([
  ['open', '미해결', '아직 손대지 못했어요'],
  ['understanding', '이해 중', '무엇을 고쳐야 하는지 알아 가는 중'],
  ['practicing', '연습 중', '방법을 알고 연습하는 중'],
  ['improving', '부분 개선', '나아졌지만 아직 흔들려요'],
  ['stable', '안정화', '내가 보기에 자리 잡았어요'],
  ['relapsed', '재발', '괜찮았다가 다시 나타났어요']]);
/** Trial results: [key, name]. */
const RESULTS = Object.freeze([['works', '효과 있음'], ['partial', '조금'], ['not-yet', '아직 모르겠음'], ['no', '효과 없음']]);
const SOURCES = Object.freeze([['teacher', '선생님'], ['self', '내가 찾은 방법']]);
/** Skill keys a problem can carry (00 §2.1), and the listening tags that point to one (04 FR-X-18; a suggestion). */
const SKILLS = Object.freeze([['pitch-stability', '음정 안정'], ['breath-support', '호흡 지지'], ['passaggio', '파사지오'], ['low-range', '저음'], ['vibrato', '비브라토']]);
const TAG_SKILL = Object.freeze({pitch:'pitch-stability', breath:'breath-support', path:'passaggio'});
const TAGS = Object.freeze([['path', '소리 길'], ['pitch', '음정'], ['breath', '호흡'], ['power', '소리 크기·힘'], ['expression', '표현']]);
/** 녹음 기록 roles: [key, short label, words]. */
// 'take' (녹음): every take written from now on (owner 2026-12-08 "전후개념 없애자": a 디렉션's recordings are one list by
// time). 'before' / 'after': rows written before that — read and shown as ordinary list items, never rewritten by the
// app on its own. 'example' (예시): a teacher demonstration or a model take, its own small group.
const ROLES = Object.freeze([['take', '녹음', '녹음 기록'], ['before', '녹음', '녹음 기록'], ['after', '녹음', '녹음 기록'], ['example', '예시', '시범·본보기']]);
/** The roles a take is WRITTEN with now. */
const WRITE_ROLES = Object.freeze(['take', 'example']);
/** The quick words for a 예시 take's note (one tap fills the line; free text too). */
const EXAMPLE_NOTES = Object.freeze(['선생님 시범', '잘 된 예', '피할 예']);
const TAKE_NOTE_MAX = 80;
/** 구간: how a take's section was set, and the longest measure text kept with it. */
const SEG_BY = Object.freeze(['auto', 'hand']), SEG_MEASURES_MAX = 20;
/** 내 귀로는? on a 후 take: [key, words, the trial result it records when a solution is chosen]. */
const VERDICTS = Object.freeze([['better', '좋아졌어요', 'works'], ['same', '비슷해요', 'partial'], ['notyet', '아직이에요', 'not-yet']]);
const STATUS_KEYS = STATUSES.map(s => s[0]), RESULT_KEYS = RESULTS.map(r => r[0]), ROLE_KEYS = ROLES.map(r => r[0]), VERDICT_KEYS = VERDICTS.map(v => v[0]);

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const validId = s => typeof s === 'string' && s.length > 0 && s.length <= 300;
const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const num = v => Number(v) > 0 ? Number(v) : 0;
const pad = n => String(n).padStart(2, '0');
const localDay = ms => { const d = new Date(Number(ms)); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const clean = (t, max) => [...String(t ?? '').trim().replace(/\s+/g, ' ')].slice(0, max).join('');
const fail = m => { throw Error(m); };
const list = (data, k) => Array.isArray(data?.[k]) ? data[k] : [];
const gone = (data, k) => new Set((Array.isArray(data?.deleted?.[k]) ? data.deleted[k] : []).map(String));
/** The rows of a list that are not tombstoned, one per id (the first, as the screens edit the first copy). */
function live(data, k) {
  const out = [], seen = new Set(), dead = gone(data, k);
  for (const r of list(data, k)) { if (!isObj(r) || r.id == null) continue; const id = String(r.id); if (dead.has(id) || seen.has(id)) continue; seen.add(id); out.push(r); }
  return out;
}
const ensure = (d, k) => { if (!Array.isArray(d[k])) d[k] = []; return d[k]; };
const lessonsOf = data => live(data, 'lessons');
const lessonStatus = l => l?.status || 'done';

// ---------- rows ----------
/** A 레슨 지적 (발생): a score-point row with words. Song and measures are not needed (FR-L-02). */
const isOccurrence = r => isObj(r) && r.kind === POINT && validId(r.id) && r.id.startsWith('point:') && typeof r.text === 'string';
const occurrences = data => live(data, POINTS).filter(isOccurrence);
const issueRows = data => live(data, ISSUES).filter(r => r.kind === ISSUE && String(r.id).startsWith('issue:'));
const solutionRows = data => live(data, ISSUES).filter(r => r.kind === SOLUTION && String(r.id).startsWith('sol:') && validId(r.issueId));
const statusRows = data => live(data, ISSUES).filter(r => r.kind === STATUS && String(r.id).startsWith('ist:') && validId(r.issueId) && STATUS_KEYS.includes(r.status));
const trialRows = data => live(data, TRIALS).filter(r => r.kind === TRIAL && String(r.id).startsWith('trial:') && validId(r.target) && RESULT_KEYS.includes(r.result));
const takeRows = data => live(data, TRIALS).filter(r => r.kind === TAKE && String(r.id).startsWith('take:') && validId(r.issueId) && validId(r.mediaId) && ROLE_KEYS.includes(r.role));
const issue = (data, id) => issueRows(data).find(r => r.id === id) || null;
const solution = (data, id) => solutionRows(data).find(r => r.id === id) || null;
const point = (data, id) => occurrences(data).find(r => r.id === id) || null;

// ---------- merge chains (FR-I-03) ----------
/** The problem `id` ends up in: mergedInto followed (at most MERGE_DEPTH steps). A loop or a missing problem stops the
 * walk: a loop gives back the id asked for; a missing target gives the last problem that exists. */
function resolve(data, id) {
  const rows = new Map(issueRows(data).map(r => [r.id, r]));
  if (!rows.has(id)) return id;
  let cur = id; const seen = new Set([id]);
  for (let i = 0; i < MERGE_DEPTH; i++) {
    const next = rows.get(cur)?.mergedInto;
    if (!next || !rows.has(next)) return cur;
    if (seen.has(next)) return id;
    seen.add(next); cur = next;
  }
  return cur;
}
/** The problems shown as `id`: itself and every problem merged into it (through chains). */
const members = (data, id) => issueRows(data).filter(r => resolve(data, r.id) === id).map(r => r.id);
/** The problems a list shows: those not merged into another (a broken or looping chain counts as not merged). */
const tops = data => issueRows(data).filter(r => resolve(data, r.id) === r.id);

// ---------- dates and lessons ----------
/** The day a point was heard: its lesson's date, else (no lesson, or the lesson was deleted — D8) its created day. */
function occDate(data, p, dayOf = localDay) {
  const l = p.lessonId ? lessonsOf(data).find(x => x.id === p.lessonId) : null;
  return l && isDay(l.date) ? l.date : num(p.created) ? dayOf(num(p.created)) : '';
}
const lessonGone = (data, p) => !!p.lessonId && !lessonsOf(data).some(l => l.id === p.lessonId);
/** Points of one problem (merged ones included), oldest first. A point whose problem no longer exists is unlinked. */
function pointsOf(data, id, dayOf = localDay) {
  const ids = new Set(members(data, id));
  return occurrences(data).filter(p => ids.has(p.issueId)).map(p => ({p, date:occDate(data, p, dayOf)}))
    .sort((a, b) => a.date.localeCompare(b.date) || num(a.p.created) - num(b.p.created)).map(x => x.p);
}
/** Lessons that happened (not cancelled, on or before today), newest first. */
const pastLessons = (data, today) => lessonsOf(data).filter(l => lessonStatus(l) !== 'cancelled' && isDay(l.date) && (!today || l.date <= today))
  .sort((a, b) => b.date.localeCompare(a.date) || String(b.startTime || '').localeCompare(String(a.startTime || '')));

// ---------- statistics (FR-I-05) — computed, never stored ----------
const avg = xs => xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length * 10) / 10 : null;
const severityOf = p => Number.isInteger(p.severity) && p.severity >= 1 && p.severity <= 5 ? p.severity : null;
/** {count, first, last, lessons:[{key, lessonId, date, count, severity, deleted, points}], line:[{date, severity, count}], silent}
 * line: lessons with a severity (an average of theirs); silent: lessons after the last one that mentioned it (a fact only). */
function stats(data, id, {today = '', dayOf = localDay} = {}) {
  const pts = pointsOf(data, id, dayOf), groups = new Map();
  for (const p of pts) {
    const date = occDate(data, p, dayOf), deleted = lessonGone(data, p), key = p.lessonId && !deleted ? 'l:' + p.lessonId : 'd:' + date + ':' + (p.lessonId || '');
    if (!groups.has(key)) groups.set(key, {key, lessonId:p.lessonId || '', date, deleted, points:[]});
    groups.get(key).points.push(p);
  }
  const lessons = [...groups.values()].sort((a, b) => a.date.localeCompare(b.date)).map(g => ({...g, count:g.points.length, severity:avg(g.points.map(severityOf).filter(Boolean))}));
  const dates = pts.map(p => occDate(data, p, dayOf)).filter(Boolean).sort();
  const last = dates.at(-1) || '';
  return {count:pts.length, first:dates[0] || '', last, lessons,
    line:lessons.filter(g => g.severity != null).map(g => ({date:g.date, severity:g.severity, count:g.count})),
    silent:silentLessons(data, last, today)};
}
/** How many lessons took place after `last` (not cancelled, up to today). Shown as a fact; it never changes a status. */
const silentLessons = (data, last, today) => last ? pastLessons(data, today).filter(l => l.date > last).length : 0;

// ---------- status (FR-I-07) ----------
/** The current status: the newest status row the person chose for this problem, 'open' when there is none.
 * rows: this problem's own rows (they decide); history: those and the rows of problems merged into it, by time.
 * A merged problem's rows are history only — otherwise the 미해결 row a mistaken "새 문제로" wrote would, once merged,
 * take the status of the problem it joined back to 미해결 without anyone choosing it. Only when the problem has no
 * row of its own does the newest merged row stand in. */
function current(data, id) {
  const ids = new Set(members(data, id)), by = (a, b) => num(a.at) - num(b.at) || (a.id < b.id ? -1 : 1);
  const history = statusRows(data).filter(r => ids.has(r.issueId)).sort(by), rows = history.filter(r => r.issueId === id);
  const top = (rows.length ? rows : history).at(-1);
  return {status:top ? top.status : 'open', at:top ? num(top.at) : 0, rows, history};
}
const statusName = k => STATUSES.find(s => s[0] === k)?.[1] || '미해결';
/** What the app may propose for a problem: [] or [{kind:'relapsed', pointId}] — nothing else exists. A point newer than
 * the last 부분 개선 / 안정화 choice asks "재발일까요?". Lessons without a mention propose nothing. */
function proposals(data, id, {dayOf = localDay} = {}) {
  const cur = current(data, id);
  if (!['stable', 'improving'].includes(cur.status)) return [];
  const day = dayOf(cur.at), newer = pointsOf(data, id, dayOf).filter(p => { const d = occDate(data, p, dayOf); return d > day || d === day && num(p.created) > cur.at; });
  return newer.length ? [{kind:'relapsed', pointId:newer.at(-1).id}] : [];
}

// ---------- trials and rates (FR-I-08; FR-D-06 uses the same function) ----------
const trialsOf = (data, target) => trialRows(data).filter(t => t.target === target).sort((a, b) => String(a.date).localeCompare(String(b.date)) || num(a.at) - num(b.at) || (a.id < b.id ? -1 : 1));
/** Over a list of trials: {n, works, partial, notYet, no, rate (null under MIN_TRIALS), last, list}. Every trial is
 * returned, however few: only the rate waits for MIN_TRIALS. */
function reproduction(trials) {
  const sorted = [...(trials || [])].sort((a, b) => String(a.date).localeCompare(String(b.date)) || num(a.at) - num(b.at));
  const c = k => sorted.filter(t => t.result === k).length, n = sorted.length;
  return {n, works:c('works'), partial:c('partial'), notYet:c('not-yet'), no:c('no'), rate:n >= MIN_TRIALS ? Math.round(c('works') / n * 100) : null, last:sorted.at(-1)?.result || '', list:sorted};
}
const resultName = k => RESULTS.find(r => r[0] === k)?.[1] || '';
/** The words for a rate: "효과 있음 3/4 · 75%" from 3 trials on, else "아직 부족해요 (n/3)". */
const rateText = r => r.rate == null ? '아직 부족해요 (' + r.n + '/' + MIN_TRIALS + ')' : '효과 있음 ' + r.works + '/' + r.n + ' · ' + r.rate + '%';
/** A problem's solutions (merged problems' too, marked `from`), each with its reproduction; by rate, then trials. */
function solutionsOf(data, id) {
  const ids = members(data, id);
  return solutionRows(data).filter(s => ids.includes(s.issueId)).map(s => ({...s, from:s.issueId === id ? '' : s.issueId, rep:reproduction(trialsOf(data, s.id))}))
    .sort((a, b) => (b.rep.rate ?? -1) - (a.rep.rate ?? -1) || b.rep.n - a.rep.n || num(a.created) - num(b.created));
}

// ---------- suggestions (FR-I-01) — returned, never stored ----------
const norm = t => String(t ?? '').normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
const grams = t => { const s = [...norm(t)], out = new Set(); if (s.length === 1) out.add(s[0]); for (let i = 0; i + 1 < s.length; i++) out.add(s[i] + s[i + 1]); return out; };
/** How alike two short sentences are, 0..1: the same normalised words are 1; otherwise the larger of Dice over letter
 * pairs and the share of the shorter one's pairs found in the other (when it has 3 or more pairs — short Korean
 * phrases drop particles: "롱톤 끝에서 음이 처짐" / "롱톤 끝 음 처짐"). */
function likeness(a, b) {
  const na = norm(a), nb = norm(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const A = grams(a), B = grams(b); let both = 0; for (const g of A) if (B.has(g)) both++;
  const dice = 2 * both / (A.size + B.size), small = Math.min(A.size, B.size);
  return Math.max(dice, small >= 3 ? both / small : 0);
}
/** Problems like a point {text, tag, songId}: [{issueId, score, title, count, last}] — score ≥ SUGGEST_MIN, best
 * first, at most SUGGEST_MAX. Words, then the same skill (from the tag), then the same song. Nothing is written. */
function suggest(data, {text, tag = '', songId = ''} = {}, {exclude = '', dayOf = localDay} = {}) {
  const skill = TAG_SKILL[tag] || '';
  return tops(data).filter(r => r.id !== exclude).map(r => {
    const pts = pointsOf(data, r.id, dayOf);
    const words = Math.max(likeness(text, r.title), ...pts.map(p => likeness(text, p.text)));
    const songs = new Set([...(r.songIds || []), ...pts.map(p => p.songId).filter(Boolean)]);
    const score = Math.round((words + (skill && (r.skillKeys || []).includes(skill) ? .2 : 0) + (songId && songs.has(songId) ? .1 : 0)) * 100) / 100;
    const dates = pts.map(p => occDate(data, p, dayOf)).filter(Boolean).sort();
    return {issueId:r.id, score, words, title:r.title, count:pts.length, last:dates.at(-1) || ''};
  }).filter(x => x.score >= SUGGEST_MIN).sort((a, b) => b.score - a.score || b.count - a.count || b.last.localeCompare(a.last)).slice(0, SUGGEST_MAX);
}

// ---------- focus (FR-I-09) and next-lesson prep (FR-I-10) — computed ----------
/** Problems heard twice or more in the last 4 lessons and not 안정화: [{issueId, count, severity, last}], at most 3. */
function focus(data, {today = '', dayOf = localDay} = {}) {
  const recent = new Set(pastLessons(data, today).slice(0, RECENT_LESSONS).map(l => l.id));
  return tops(data).map(r => {
    const pts = pointsOf(data, r.id, dayOf), inRecent = pts.filter(p => recent.has(p.lessonId));
    const dates = pts.map(p => occDate(data, p, dayOf)).filter(Boolean).sort();
    return {issueId:r.id, title:r.title, count:inRecent.length, severity:avg(inRecent.map(severityOf).filter(Boolean)), last:dates.at(-1) || '', status:current(data, r.id).status};
  }).filter(x => x.count >= 2 && x.status !== 'stable')
    .sort((a, b) => b.count - a.count || (b.severity ?? 0) - (a.severity ?? 0) || b.last.localeCompare(a.last)).slice(0, FOCUS_MAX);
}
/** The open problems in the order prep and 오늘 use: the focus order first, then the rest by their latest mention. */
function openOrder(data, {today = '', dayOf = localDay} = {}) {
  const f = focus(data, {today, dayOf}).map(x => x.issueId);
  const rest = tops(data).filter(r => !f.includes(r.id) && current(data, r.id).status !== 'stable')
    .map(r => ({id:r.id, last:stats(data, r.id, {today, dayOf}).last})).sort((a, b) => b.last.localeCompare(a.last) || (a.id < b.id ? -1 : 1)).map(x => x.id);
  return [...f, ...rest];
}
/** 다음 레슨 준비: {questions, problems, works, homework}. homework: [{id, title, sessions}] as the screen counts it
 * (VzipPracticeTime.homeworkProgress). Nothing here is stored; the person writes lessons.prepMemo from it. */
function prep(data, {today = '', dayOf = localDay, homework = []} = {}) {
  const order = openOrder(data, {today, dayOf});
  const problems = order.map(id => { const r = issue(data, id), s = stats(data, id, {today, dayOf}); return {issueId:id, title:r.title, status:current(data, id).status, count:s.count, last:s.last, silent:s.silent}; });
  const works = [], questions = [];
  for (const id of order) for (const s of solutionsOf(data, id)) {
    if (s.rep.works) works.push({solutionId:s.id, issueId:id, text:s.text, rate:s.rep.rate, n:s.rep.n, works:s.rep.works});
    if (s.rep.last === 'not-yet') questions.push({solutionId:s.id, issueId:id, text:s.text, title:issue(data, id).title});
  }
  works.sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1) || b.works - a.works || b.n - a.n);
  return {questions, problems, works, homework:(homework || []).filter(h => h && h.title)};
}
const quote = t => '‘' + t + '’';
/** One line per chosen item of prep() ({questions, problems, works, homework} of ids), for the 준비 메모. */
function prepText(p, pick = null) {
  const on = (k, id) => !pick || (pick[k] || []).includes(id), lines = [];
  for (const q of p.questions) if (on('questions', q.solutionId)) lines.push('- 질문: ' + quote(q.text) + '가 아직 잘 안 돼요. 다른 방법이 있을까요? (' + q.title + ')');
  for (const i of p.problems) if (on('problems', i.issueId)) lines.push('- ' + PW.NOUN + ': ' + i.title + ' · ' + statusName(i.status) + ' · ' + i.count + '번 받았어요');
  for (const w of p.works) if (on('works', w.solutionId)) lines.push('- 보여 드리기: ' + quote(w.text) + (w.rate == null ? ' · 시도 ' + w.n + '회' : ' · 효과 있음 ' + w.rate + '%'));
  for (const h of p.homework) if (on('homework', h.id)) lines.push('- 디렉션: ' + h.title + ' · ' + (h.sessions || 0) + '번 했어요');
  return lines.join('\n');
}

// ---------- cards (read only) ----------
const counts = data => { const out = Object.fromEntries(STATUS_KEYS.map(k => [k, 0])); for (const r of tops(data)) out[current(data, r.id).status]++; return out; };
/** One row a card shows for a problem: title, status, count, last date, the latest trial result of its solutions. */
function summary(data, id, {today = '', dayOf = localDay} = {}) {
  const r = issue(data, resolve(data, id)); if (!r) return null;
  const s = stats(data, r.id, {today, dayOf}), sols = solutionsOf(data, r.id), cur = current(data, r.id);
  const all = sols.flatMap(x => x.rep.list), lastTrial = reproduction(all).list.at(-1) || null;
  return {issueId:r.id, title:r.title, status:cur.status, count:s.count, first:s.first, last:s.last, silent:s.silent, solutions:sols.length, trials:all.length, lastResult:lastTrial?.result || '', lastTrialDate:lastTrial?.date || '',
    best:sols.find(x => x.rep.works) || null, songIds:[...new Set([...(r.songIds || []), ...pointsOf(data, r.id, dayOf).map(p => p.songId).filter(Boolean)])], skillKeys:r.skillKeys || []};
}
/** The problems of a song (a point of the song, or the song on the problem). */
const ofSong = (data, songId, opts = {}) => tops(data).map(r => summary(data, r.id, opts)).filter(x => x && x.songIds.includes(songId))
  .sort((a, b) => (a.status === 'stable') - (b.status === 'stable') || b.last.localeCompare(a.last));
/** 오늘: this week's chosen focus first, then the problems that are not 안정화 (FR-H-05), at most `max`. */
function home(data, {today = '', week = null, dayOf = localDay, max = 3} = {}) {
  const chosen = (Array.isArray(week?.issueTargets) ? week.issueTargets : []).map(t => resolve(data, t?.issueId)).filter(id => issue(data, id));
  const ids = [...new Set([...chosen, ...openOrder(data, {today, dayOf})])].slice(0, max);
  return ids.map(id => ({...summary(data, id, {today, dayOf}), focus:chosen.includes(id)}));
}
/** A lesson's points, in its order: rank first (1..n), unranked ones after by when they were made. */
const lessonPoints = (data, lessonId) => occurrences(data).filter(p => p.lessonId === lessonId)
  .sort((a, b) => (Number.isInteger(a.rank) ? a.rank : 1e6) - (Number.isInteger(b.rank) ? b.rank : 1e6) || num(a.created) - num(b.created) || (a.id < b.id ? -1 : 1));
/** Points not linked to any problem (a problem that no longer exists counts as none). */
const unlinked = data => { const ids = new Set(issueRows(data).map(r => r.id)); return occurrences(data).filter(p => !p.retired && !(p.issueId && ids.has(p.issueId))); };
/** Homework made from points: assignments.pointId (the point itself has no link). */
const homeworkOf = (data, pointIds) => { const ids = new Set(pointIds); return live(data, 'assignments').filter(a => a.pointId && ids.has(a.pointId)); };
/** What deleting a problem touches (FR-I-11), before asking. */
function deletePlan(data, id) {
  const sols = solutionRows(data).filter(s => s.issueId === id).map(s => s.id);
  return {points:occurrences(data).filter(p => p.issueId === id).map(p => p.id), solutions:sols, statuses:statusRows(data).filter(r => r.issueId === id).map(r => r.id),
    trials:trialRows(data).filter(t => sols.includes(t.target)).map(t => t.id), unmerge:issueRows(data).filter(r => r.mergedInto === id).map(r => r.id),
    takes:takeRows(data).filter(t => t.issueId === id).map(t => t.id)};
}

// ---------- 녹음 기록 (takes) — read ----------
const byDay = (a, b) => String(a.date || '').localeCompare(String(b.date || '')) || num(a.created) - num(b.created) || (a.id < b.id ? -1 : 1);
/** The list order: the recording's day, then where in the recording (a section's start; the whole recording first),
 * then when it was attached. */
const byTime = (a, b) => String(a.date || '').localeCompare(String(b.date || '')) || (section(a)?.start ?? -1) - (section(b)?.start ?? -1) || num(a.created) - num(b.created) || (a.id < b.id ? -1 : 1);
const take = (data, id) => takeRows(data).find(t => t.id === id) || null;
/** Is this take a 예시 (not one of the person's own recordings of the 디렉션)? */
const isExample = t => t?.role === 'example';
/** The takes a problem shows: its own and those of problems merged into it (marked `from`, as solutions are). A
 * recording shows from one problem only (its own wins over a merged one's, else the first), with every section row it
 * has there. The recordings first, in time order (byTime; 'before' / 'after' rows of the app before are among them),
 * then the 예시 ones. A take whose problem no longer exists is not shown. */
function takesOf(data, id) {
  const ids = members(data, id), all = takeRows(data).filter(t => ids.includes(t.issueId)).sort(byDay), owner = new Map();
  for (const t of all) { const had = owner.get(t.mediaId); if (!had || (had !== id && t.issueId === id)) owner.set(t.mediaId, t.issueId); }
  const rows = all.filter(t => owner.get(t.mediaId) === t.issueId).map(t => ({...t, from:t.issueId === id ? '' : t.issueId}));
  return [...rows.filter(t => !isExample(t)).sort(byTime), ...rows.filter(isExample).sort(byTime)];
}
/** Where one recording is attached: [{...take, top}] (top = the problem it shows under), by day. */
const takesOfMedia = (data, mediaId) => { const ok = new Set(issueRows(data).map(r => r.id)); return takeRows(data).filter(t => t.mediaId === mediaId && ok.has(t.issueId)).sort(byTime).map(t => ({...t, top:resolve(data, t.issueId)})); };
/** {takes, example}: a problem's recordings and its 예시 (merged ones included). */
const takeCounts = (data, id) => { const t = takesOf(data, id); return {takes:t.filter(x => !isExample(x)).length, example:t.filter(isExample).length}; };
/** "녹음 n개 · 예시 n개", the zero parts left out ('' when none). */
const takeCountText = c => [c?.takes > 0 ? '녹음 ' + c.takes + '개' : '', c?.example > 0 ? '예시 ' + c.example + '개' : ''].filter(Boolean).join(' · ');
const roleName = k => ROLES.find(r => r[0] === k)?.[1] || '';
/** A take's section {start, end, measures?, segBy?} (seconds), or null: none, or one that cannot be read (the whole
 * recording plays). */
function section(t) {
  if (!isObj(t) || typeof t.start !== 'number' || typeof t.end !== 'number' || !Number.isFinite(t.start) || !Number.isFinite(t.end) || t.start < 0 || t.end <= t.start) return null;
  const out = {start:t.start, end:t.end};
  if (typeof t.measures === 'string' && t.measures) out.measures = t.measures;
  if (SEG_BY.includes(t.segBy)) out.segBy = t.segBy;
  return out;
}
const clockText = s => { const v = Math.max(0, Math.round(Number(s) || 0)); return Math.floor(v / 60) + ':' + pad(v % 60); };
/** "1:12–1:24 · 20–21마디" ('' without a section). */
function sectionText(t) {
  const s = section(t); if (!s) return '';
  return clockText(s.start) + '–' + clockText(s.end) + (s.measures ? ' · ' + s.measures + '마디' : '');
}
const verdictName = k => VERDICTS.find(v => v[0] === k)?.[1] || '';
/** 녹음으로 잰 참고값 for two takes (the earlier one a, the later one b; before / after in the result are a / b), from their SAVED analysis only (nothing is analysed here, nothing sent).
 * a, b: the recordings' saved `analysis`. S: VzipSegmentAB. ok: (analysis) => trustworthy (VZ.analysisReliable).
 * Notes kept on both → S.compare over the whole takes. Otherwise both saved whole-recording 음정 평균 오차 values
 * (note-based, the same measure) when both are trustworthy and made the same way. Else {status:'none', reason}. */
function takeReference(a, b, {S = null, ok = () => true} = {}) {
  const say = reason => ({status:'none', reason});
  if (!a || !b) return say(!a && !b ? '두 녹음 모두 아직 분석하지 않았어요.' : (!a ? '앞' : '뒤') + ' 녹음을 아직 분석하지 않았어요.');
  const out = (x, y, source) => { const delta = Math.round((y - x) * 10) / 10; return {status:'ok', before:x, after:y, delta, trend:Math.abs(delta) < 3 ? 'similar' : delta < 0 ? 'lower' : 'higher', source}; };
  if (S && Array.isArray(a.notes) && Array.isArray(b.notes)) {
    const end = r => Number(r.seconds) > 0 ? Number(r.seconds) + 1 : 1e6, r = S.compare(a, b, 0, end(a), 0, end(b));
    if (r.status === 'ok') return out(r.a.meanAbsCents, r.b.meanAbsCents, 'notes');
    return say('길게 낸 음이 부족해서 재지 못했어요.');
  }
  const ia = a.metrics?.intonation, ib = b.metrics?.intonation;
  if (!Number.isFinite(Number(ia?.meanAbsCents)) || !Number.isFinite(Number(ib?.meanAbsCents)) || !(ia.notes >= 2) || !(ib.notes >= 2)) return say('길게 낸 음이 부족해서 재지 못했어요.');
  if (!ok(a) || !ok(b)) return say('반주가 크거나 노래한 시간이 짧아 믿을 수 있는 값이 아니에요.');
  if (Number(a.v || 1) !== Number(b.v || 1)) return say('두 녹음을 다른 방식으로 분석해서 견주지 않아요.');
  return out(Number(ia.meanAbsCents), Number(ib.meanAbsCents), 'saved');
}

// ---------- writers (inside VZ.change) ----------
const findIn = (d, k, id) => ensure(d, k).find(r => r && r.id === id) || null;
const titleOf = t => { const s = clean(t, TITLE_MAX); return s || fail(PW.NOUN + ' 이름을 적어 주세요.'); };
const skillsOf = v => [...new Set((Array.isArray(v) ? v : []).filter(k => SKILLS.some(s => s[0] === k)))].slice(0, 3);
const songsOf = v => [...new Set((Array.isArray(v) ? v : []).filter(validId))].slice(0, 10);
const severityIn = v => v === '' || v == null ? null : Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 5 ? Number(v) : fail('심각도는 1~5 중에서 골라 주세요.');
/** A new 레슨 지적 (발생) from loose input {text, lessonId, songId?, measures?, tag?, severity?, rank?}. */
function addPoint(d, raw, {now = Date.now(), uid = ''} = {}) {
  // 방법 only (no 문제): the 방법 is its line too (app/point-word.js parts).
  const text = clean(raw?.text, POINT_MAX + 1) || clean(raw?.how, POINT_MAX + 1);
  if (!text) fail(PW.NOUN + ' 내용을 적어 주세요.');
  if ([...text].length > POINT_MAX) fail(PW.of('은/는') + ' ' + POINT_MAX + '자까지 적을 수 있어요.');
  if (!validId(uid)) fail(PW.of('을/를') + ' 확인해 주세요.');
  const row = {id:'point:' + uid, kind:POINT, text, created:now, updated:now};
  if (raw.songId) { if (!validId(raw.songId)) fail('곡을 확인해 주세요.'); row.songId = raw.songId; }
  if (raw.measures) {
    const from = Number(raw.measures.from), to = raw.measures.to === '' || raw.measures.to == null ? from : Number(raw.measures.to);
    if (!row.songId) fail('마디를 적으려면 곡을 골라 주세요.');
    if (!Number.isInteger(from) || from < 1 || !Number.isInteger(to) || to < from || to > 9999) fail('마디를 확인해 주세요.');
    row.measures = {from, to};
  }
  if (raw.lessonId) { if (!validId(raw.lessonId)) fail('레슨을 확인해 주세요.'); row.lessonId = raw.lessonId; }
  if (raw.tag) { if (!TAGS.some(t => t[0] === raw.tag)) fail('분류를 확인해 주세요.'); row.tag = raw.tag; }
  const how = howIn(raw.how); if (how) row.how = how;
  const sev = severityIn(raw.severity); if (sev) row.severity = sev;
  if (Number.isInteger(raw.rank) && raw.rank >= 1) row.rank = raw.rank;
  else if (row.lessonId) row.rank = lessonPoints(d, row.lessonId).length + 1;
  ensure(d, POINTS).push(row);
  return row;
}
/** 방법 (how to fix it, optional; app/point-word.js): '' = none. */
const howIn = v => { const h = clean(v, POINT_MAX + 1); if ([...h].length > POINT_MAX) fail('방법은 ' + POINT_MAX + '자까지 적을 수 있어요.'); return h; };
/** Words, 방법, severity, tag of a point; every other field stays. severity / how '' takes it away. */
function editPoint(d, id, patch, {now = Date.now()} = {}) {
  const p = findIn(d, POINTS, id); if (!isOccurrence(p)) fail(PW.of('을/를') + ' 찾을 수 없어요.');
  if ('text' in patch) { const t = clean(patch.text, POINT_MAX + 1); if (!t) fail(PW.NOUN + ' 내용을 적어 주세요.'); if ([...t].length > POINT_MAX) fail(PW.of('은/는') + ' ' + POINT_MAX + '자까지 적을 수 있어요.'); p.text = t; }
  if ('how' in patch) { const h = howIn(patch.how); if (h) p.how = h; else delete p.how; }
  if ('severity' in patch) { const s = severityIn(patch.severity); if (s) p.severity = s; else delete p.severity; }
  if ('tag' in patch) { if (!patch.tag) delete p.tag; else if (TAGS.some(t => t[0] === patch.tag)) p.tag = patch.tag; else fail('분류를 확인해 주세요.'); }
  // 이 레슨 지적으로 (레슨 정리 offers points made on the score that day): the point is said to come from that lesson.
  if ('lessonId' in patch) { if (!validId(patch.lessonId)) fail('레슨을 확인해 주세요.'); if (p.lessonId !== patch.lessonId) { p.lessonId = patch.lessonId; p.rank = lessonPoints(d, patch.lessonId).filter(x => x.id !== p.id).length + 1; } }
  p.updated = now;
  return p;
}
/** A point needs a group (its first status, solution, take or trial; the person tapped one of those): the group it is in,
 * or a new one-point group made now, silently (the person sees only 지적). Only that point is touched; never in bulk.
 * → the issue id. */
function issueFor(d, pointId, {now = Date.now(), uid = ''} = {}) {
  const p = findIn(d, POINTS, pointId); if (!isOccurrence(p)) fail(PW.of('을/를') + ' 찾을 수 없어요.');
  if (p.issueId && issue(d, p.issueId)) return resolve(d, p.issueId);
  return createIssue(d, {title:p.text, songIds:p.songId ? [p.songId] : [], pointIds:[p.id]}, {now, uid}).id;
}
/** "지난번이랑 같은 지적이에요?" for a point: at most `max` (3) choices, nothing written, nothing linked without a tap.
 *  (a) the same song and overlapping measures as an earlier point (another lesson) — even when the words differ;
 *      its group when it has one, else that point. why:'measures'.
 *  (b) alike words: the groups suggest() finds, then earlier points in no group (other lessons). why:'words'.
 * Each: {kind:'issue', issueId, title, text, last, count, why} | {kind:'point', pointId, title, text, last, why} — text is
 * the earlier point's own words and last its lesson day, so the person sees what they are comparing with. */
const overlaps = (a, b) => !!a?.measures && !!b?.measures && a.songId && a.songId === b.songId && a.measures.from <= b.measures.to && b.measures.from <= a.measures.to;
function sameAs(data, pointId, {dayOf = localDay, max = SUGGEST_MAX} = {}) {
  const p = point(data, pointId); if (!p) return [];
  const own = p.issueId && issue(data, p.issueId) ? resolve(data, p.issueId) : '';
  const ids = new Set(issueRows(data).map(r => r.id));
  const earlier = occurrences(data).filter(x => x.id !== p.id && !x.retired && (!p.lessonId || x.lessonId !== p.lessonId) && num(x.created) <= num(p.created));
  const out = [], seen = new Set();
  const put = c => { const k = c.kind === 'issue' ? c.issueId : c.pointId; if (k === own || seen.has(k)) return; seen.add(k); out.push(c); };
  const groupOf = x => x.issueId && ids.has(x.issueId) ? resolve(data, x.issueId) : '';
  // (a) the same place in the same song, newest first.
  for (const x of earlier.filter(x => overlaps(p, x)).sort((a, b) => occDate(data, b, dayOf).localeCompare(occDate(data, a, dayOf)) || num(b.created) - num(a.created))) {
    const g = groupOf(x), last = occDate(data, x, dayOf);
    if (g) { if (g === own) continue; const r = issue(data, g); put({kind:'issue', issueId:g, title:r.title, text:x.text, last, count:pointsOf(data, g, dayOf).length, why:'measures', measures:{...x.measures}}); }
    else put({kind:'point', pointId:x.id, title:x.text, text:x.text, last, why:'measures', measures:{...x.measures}});
  }
  // (b) alike words.
  for (const s of suggest(data, {text:p.text, tag:p.tag, songId:p.songId}, {exclude:own, dayOf})) {
    const near = pointsOf(data, s.issueId, dayOf).filter(x => x.id !== p.id).sort((a, b) => likeness(p.text, b.text) - likeness(p.text, a.text))[0];
    put({kind:'issue', issueId:s.issueId, title:s.title, text:near?.text || s.title, last:s.last, count:s.count, why:'words'});
  }
  earlier.filter(x => !groupOf(x)).map(x => ({x, score:likeness(p.text, x.text) + (p.songId && x.songId === p.songId ? .1 : 0)})).filter(o => o.score >= SUGGEST_MIN)
    .sort((a, b) => b.score - a.score || num(b.x.created) - num(a.x.created))
    .forEach(({x}) => put({kind:'point', pointId:x.id, title:x.text, text:x.text, last:occDate(data, x, dayOf), why:'words'}));
  return out.slice(0, max);
}
/** "예전 지적이랑 같아요" (picked by hand): recent groups, this song's first, then by the last day heard. At most `max`. */
function recentGroups(data, {songId = '', exclude = '', max = 20, dayOf = localDay} = {}) {
  return tops(data).filter(r => r.id !== exclude).map(r => {
    const pts = pointsOf(data, r.id, dayOf), songs = new Set([...(r.songIds || []), ...pts.map(x => x.songId).filter(Boolean)]);
    const last = pts.map(x => occDate(data, x, dayOf)).filter(Boolean).sort().at(-1) || '';
    return {kind:'issue', issueId:r.id, title:r.title, text:r.title, last, count:pts.length, mine:!!songId && songs.has(songId), why:'hand'};
  }).sort((a, b) => (b.mine - a.mine) || b.last.localeCompare(a.last) || (a.issueId < b.issueId ? -1 : 1)).slice(0, max);
}
// ---------- "AI로 같은 디렉션 찾기" (owner 2026-12-06) — what is sent, and the reply checked; nothing written ----------
const AI_GROUPS = 40, AI_REASON = 80;
/** What the AI is sent for a lesson: the TEXT of its points and the TITLES of the existing groups (at most 40, the most
 * recently heard first) — nothing else: no song, measures, recordings, scores, ink, notes, dates or other lessons' words.
 * Each line carries a short label (p1…, g1…) instead of its stored id, so the request holds no app ids; `ids` maps the
 * labels back and stays on the device. → {points:[{id:'p1', text}], groups:[{id:'g1', title}], ids:{p1:'point:…', g1:'issue:…'}}
 * Send exactly aiSend(ask): the confirm shows the same lines. */
function aiAsk(data, lessonId, {dayOf = localDay, max = AI_GROUPS} = {}) {
  const pts = lessonPoints(data, lessonId).filter(p => !p.retired);
  const mine = new Set(pts.map(p => p.issueId && issue(data, p.issueId) ? resolve(data, p.issueId) : '').filter(Boolean));
  // Groups that only hold this lesson's own points are not "earlier" 디렉션.
  const groups = recentGroups(data, {max:1e4, dayOf}).filter(g => !(mine.has(g.issueId) && pointsOf(data, g.issueId, dayOf).every(x => x.lessonId === lessonId)))
    .sort((a, b) => b.last.localeCompare(a.last) || (a.issueId < b.issueId ? -1 : 1)).slice(0, max);
  const ids = {};
  const points = pts.map((p, i) => { ids['p' + (i + 1)] = p.id; return {id:'p' + (i + 1), text:p.text}; });
  return {points, groups:groups.map((g, i) => { ids['g' + (i + 1)] = g.issueId; return {id:'g' + (i + 1), title:g.title}; }), ids};
}
/** The request body's evidence: the labelled point texts and group titles, nothing more. */
const aiSend = ask => ({points:(ask?.points || []).map(p => ({id:p.id, text:p.text})), groups:(ask?.groups || []).map(g => ({id:g.id, title:g.title}))});
/** The AI's reply checked: strict JSON pairs {newPointId, groupId, reason} (an array, or {pairs:[…]}, possibly inside the
 * note text or a ``` fence). Only labels that were sent survive (ask from aiAsk: they are mapped back to the stored ids);
 * one pair per point (the first); a reason is cut to 80 letters. Anything else is dropped. Nothing is written: the
 * screen offers each pair, and only a tap on 같아요 links. → [{newPointId, groupId, reason}] */
function aiPairs(raw, ask = {}) {
  const ids = isObj(ask.ids) ? ask.ids : null;
  const P = new Set(ask.pointIds || (ask.points || []).map(p => p.id)), G = new Set(ask.groupIds || (ask.groups || []).map(g => g.id));
  let v = raw;
  if (isObj(v) && !Array.isArray(v.pairs) && typeof v.note === 'string') v = v.note;
  if (typeof v === 'string') {
    const t = v.replace(/```(?:json)?/gi, '').trim();
    const at = [t.indexOf('['), t.indexOf('{')].filter(i => i >= 0), from = at.length ? Math.min(...at) : -1;
    if (from < 0) return [];
    const close = t[from] === '[' ? ']' : '}', to = t.lastIndexOf(close);
    try { v = JSON.parse(t.slice(from, to + 1)); } catch { return []; }
  }
  const rows = Array.isArray(v) ? v : isObj(v) && Array.isArray(v.pairs) ? v.pairs : [];
  const out = [], done = new Set();
  for (const r of rows) {
    if (!isObj(r) || typeof r.newPointId !== 'string' || typeof r.groupId !== 'string' || !P.has(r.newPointId) || !G.has(r.groupId) || done.has(r.newPointId)) continue;
    done.add(r.newPointId);
    out.push({newPointId:ids ? ids[r.newPointId] : r.newPointId, groupId:ids ? ids[r.groupId] : r.groupId, reason:clean(typeof r.reason === 'string' ? r.reason : '', AI_REASON)});
  }
  return out.filter(x => validId(x.newPointId) && validId(x.groupId));
}
/** [같아요] on a sameAs() choice: a group → the new point is linked to it (or, when the new point has a group of its own,
 * that group is merged into it); an earlier loose point → both go into one new group (named after the earlier one). */
function confirmSame(d, pointId, choice, {now = Date.now(), uid = ''} = {}) {
  const p = findIn(d, POINTS, pointId); if (!isOccurrence(p)) fail(PW.of('을/를') + ' 찾을 수 없어요.');
  if (choice?.kind === 'issue') {
    const into = resolve(d, choice.issueId); if (!issue(d, into)) fail(PW.of('을/를') + ' 찾을 수 없어요.');
    if (p.issueId && issue(d, p.issueId) && resolve(d, p.issueId) !== into) { merge(d, resolve(d, p.issueId), into); return into; }
    link(d, p.id, into); return into;
  }
  if (choice?.kind === 'point') {
    const old = findIn(d, POINTS, choice.pointId); if (!isOccurrence(old)) fail(PW.of('을/를') + ' 찾을 수 없어요.');
    if (old.issueId && issue(d, old.issueId)) { link(d, p.id, resolve(d, old.issueId)); return resolve(d, old.issueId); }
    if (p.issueId && issue(d, p.issueId)) { link(d, old.id, resolve(d, p.issueId)); return resolve(d, p.issueId); }
    return createIssue(d, {title:old.text, songIds:[...new Set([old.songId, p.songId].filter(Boolean))], pointIds:[old.id, p.id]}, {now, uid}).id;
  }
  fail('무엇과 같은지 골라 주세요.');
}
/** Ranks 1..n in the order given (a lesson's points); points not listed keep theirs. */
function reorder(d, ids) { ids.forEach((id, i) => { const p = findIn(d, POINTS, id); if (isOccurrence(p)) p.rank = i + 1; }); }
/** Links a point to a problem (the person confirmed it). Only issueId changes. */
function link(d, pointId, issueId) {
  const p = findIn(d, POINTS, pointId); if (!isOccurrence(p)) fail(PW.of('을/를') + ' 찾을 수 없어요.');
  if (!issue(d, issueId)) fail(PW.of('을/를') + ' 찾을 수 없어요.');
  p.issueId = issueId; return p;
}
function unlink(d, pointId) { const p = findIn(d, POINTS, pointId); if (isOccurrence(p)) delete p.issueId; return p; }
const statusId = (d, issueId, at) => { while (findIn(d, ISSUES, 'ist:' + issueId + ':' + at)) at++; return at; };
/** A new status row (never an edit of an old one). */
function setStatus(d, issueId, status, {now = Date.now(), note = ''} = {}) {
  if (!STATUS_KEYS.includes(status)) fail('상태를 확인해 주세요.');
  if (!issue(d, issueId)) fail(PW.of('을/를') + ' 찾을 수 없어요.');
  const at = statusId(d, issueId, now), row = {id:'ist:' + issueId + ':' + at, kind:STATUS, issueId, at, status};
  const n = clean(note, NOTE_MAX); if (n) row.note = n;
  ensure(d, ISSUES).push(row); return row;
}
/** A new problem {title, skillKeys?, songIds?} with its 미해결 row; points given are linked to it. */
function createIssue(d, {title, skillKeys = [], songIds = [], pointIds = []} = {}, {now = Date.now(), uid = ''} = {}) {
  if (!validId(uid)) fail(PW.of('을/를') + ' 확인해 주세요.');
  const row = {id:'issue:' + uid, kind:ISSUE, title:titleOf(title), created:now};
  const sk = skillsOf(skillKeys), so = songsOf(songIds); if (sk.length) row.skillKeys = sk; if (so.length) row.songIds = so;
  ensure(d, ISSUES).push(row);
  setStatus(d, row.id, 'open', {now});
  for (const id of pointIds) link(d, id, row.id);
  return row;
}
function editIssue(d, id, patch) {
  const r = findIn(d, ISSUES, id); if (!r || r.kind !== ISSUE) fail(PW.of('을/를') + ' 찾을 수 없어요.');
  if ('title' in patch) r.title = titleOf(patch.title);
  for (const [k, f] of [['skillKeys', skillsOf], ['songIds', songsOf]]) if (k in patch) { const v = f(patch[k]); if (v.length) r[k] = v; else delete r[k]; }
  return r;
}
/** Shows `from` as part of `into` (only from.mergedInto is written). A merge that would make a loop is refused. */
function merge(d, from, into) {
  const a = findIn(d, ISSUES, from), b = issue(d, into);
  if (!a || a.kind !== ISSUE || !b) fail(PW.of('을/를') + ' 찾을 수 없어요.');
  if (from === into || resolve(d, into) === from || members(d, from).includes(into)) fail('서로를 가리키게 합칠 수는 없어요.');
  a.mergedInto = into; return a;
}
function unmerge(d, id) { const a = findIn(d, ISSUES, id); if (a && a.kind === ISSUE) delete a.mergedInto; return a; }
/** Moves the chosen points of a problem to a new one (FR-I-04). Solutions stay where they are. */
function split(d, issueId, pointIds, {title, now = Date.now(), uid = ''} = {}) {
  const ids = new Set(members(d, issueId)), pts = pointIds.map(id => point(d, id));
  if (!pts.length || pts.some(p => !p || !ids.has(p.issueId))) fail('나눌 ' + PW.of('을/를') + ' 골라 주세요.');
  const old = issue(d, issueId);
  return createIssue(d, {title:title || pts[0].text, skillKeys:old?.skillKeys, songIds:[...new Set(pts.map(p => p.songId).filter(Boolean))], pointIds}, {now, uid});
}
function addSolution(d, {issueId, source = 'teacher', lessonId = '', text} = {}, {now = Date.now(), uid = ''} = {}) {
  if (!issue(d, issueId)) fail(PW.of('을/를') + ' 찾을 수 없어요.');
  if (!SOURCES.some(s => s[0] === source)) fail('누구의 방법인지 골라 주세요.');
  const t = clean(text, TEXT_MAX + 1); if (!t) fail('해결책을 적어 주세요.'); if ([...t].length > TEXT_MAX) fail('해결책은 ' + TEXT_MAX + '자까지 적을 수 있어요.');
  if (!validId(uid)) fail('해결책을 확인해 주세요.');
  const row = {id:'sol:' + uid, kind:SOLUTION, issueId, source, text:t, created:now};
  if (lessonId) row.lessonId = lessonId;
  ensure(d, ISSUES).push(row); return row;
}
function editSolution(d, id, patch) {
  const s = findIn(d, ISSUES, id); if (!s || s.kind !== SOLUTION) fail('해결책을 찾을 수 없어요.');
  if ('text' in patch) { const t = clean(patch.text, TEXT_MAX + 1); if (!t) fail('해결책을 적어 주세요.'); if ([...t].length > TEXT_MAX) fail('해결책은 ' + TEXT_MAX + '자까지 적을 수 있어요.'); s.text = t; }
  if ('source' in patch) { if (!SOURCES.some(x => x[0] === patch.source)) fail('누구의 방법인지 골라 주세요.'); s.source = patch.source; }
  return s;
}
/** The id of a new trial: the target, the time in base 36 and 4 random letters (two devices never make the same). */
const trialId = (target, at, rand = Math.random) => 'trial:' + target + ':' + Number(at).toString(36) + Array.from({length:4}, () => '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(rand() * 36) % 36]).join('');
function addTrial(d, {target, result, date, songId = '', mediaId = '', note = ''} = {}, {now = Date.now(), rand = Math.random} = {}) {
  if (!validId(target)) fail('해결책을 찾을 수 없어요.');
  if (!RESULT_KEYS.includes(result)) fail('결과를 골라 주세요.');
  if (!isDay(date)) fail('날짜를 확인해 주세요.');
  let id = trialId(target, now, rand); while (findIn(d, TRIALS, id)) id = trialId(target, now, rand);
  const row = {id, kind:TRIAL, target, date, at:now, result, created:now};
  if (songId) row.songId = songId; if (mediaId) row.mediaId = mediaId;
  const n = clean(note, NOTE_MAX); if (n) row.note = n;
  ensure(d, TRIALS).push(row); return row;
}
/** Only a trial's result and note change (it stays the same event). */
function editTrial(d, id, {result, note} = {}) {
  const t = findIn(d, TRIALS, id); if (!t || t.kind !== TRIAL) fail('시도를 찾을 수 없어요.');
  if (result !== undefined) { if (!RESULT_KEYS.includes(result)) fail('결과를 골라 주세요.'); t.result = result; }
  if (note !== undefined) { const n = clean(note, NOTE_MAX); if (n) t.note = n; else delete t.note; }
  return t;
}
const drop = (d, k, ids) => { const set = new Set(ids); if (Array.isArray(d[k])) d[k] = d[k].filter(r => !(r && set.has(r.id))); };
function removeTrial(d, id) { drop(d, TRIALS, [id]); }
/** A solution and its trials (recordings are never touched). */
function removeSolution(d, id) { drop(d, TRIALS, trialRows(d).filter(t => t.target === id).map(t => t.id)); drop(d, ISSUES, [id]); }
/** A problem, its solutions, their trials and its status rows. Its points stay (only issueId goes); problems merged into
 * it come back on their own. */
function removeIssue(d, id) {
  const plan = deletePlan(d, id);
  for (const pid of plan.points) unlink(d, pid);
  for (const mid of plan.unmerge) unmerge(d, mid);
  drop(d, TRIALS, [...plan.trials, ...plan.takes]); drop(d, ISSUES, [...plan.solutions, ...plan.statuses, id]);
  return plan;
}
/** Deleting one point (its own sheet asks first). Homework made from it keeps its pointId; screens read it as gone. */
function removePoint(d, id) { drop(d, POINTS, [id]); }
/** Confirmed focus: issueTargets [{issueId, times}] on the week row (`week:<monday>`) or month row (`month:<YYYY-MM>`). */
function setFocus(d, planId, issueId, times = 2) {
  const m = /^(week|month):(\d{4}-\d{2}(?:-\d{2})?)$/.exec(String(planId)); if (!m) fail('기간을 확인해 주세요.');
  if (!issue(d, issueId)) fail(PW.of('을/를') + ' 찾을 수 없어요.');
  const plans = ensure(d, 'practicePlans');
  let row = plans.find(p => p && p.id === planId);
  if (!row) { row = {id:planId, period:m[1], date:m[1] === 'month' ? m[2] + '-01' : m[2]}; plans.push(row); }
  const n = Math.max(1, Math.min(7, Math.round(Number(times) || 2)));
  const targets = (Array.isArray(row.issueTargets) ? row.issueTargets : []).filter(t => t && t.issueId !== issueId);
  row.issueTargets = [...targets, {issueId, times:n}];
  return row;
}
function clearFocus(d, planId, issueId) {
  const row = ensure(d, 'practicePlans').find(p => p && p.id === planId);
  if (row && Array.isArray(row.issueTargets)) row.issueTargets = row.issueTargets.filter(t => t && t.issueId !== issueId);
}

// ---------- 녹음 기록 (takes) — write ----------
/** The id of a new take: the problem, the time in base 36 and 4 random letters (two devices never make the same). */
const takeId = (issueId, at, rand = Math.random) => 'take:' + issueId + ':' + Number(at).toString(36) + Array.from({length:4}, () => '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(rand() * 36) % 36]).join('');
/** The role a take is written with: 'take' or 'example'; the old 'before' / 'after' (an old screen or link) become 'take'. */
const roleIn = r => r == null || r === '' || r === 'before' || r === 'after' ? 'take' : WRITE_ROLES.includes(r) ? r : fail('녹음인지 예시인지 골라 주세요.');
const noteIn = n => clean(n, TAKE_NOTE_MAX);
const liveTake = (d, id) => { const t = take(d, id); return t ? findIn(d, TRIALS, id) : fail('붙인 녹음을 찾을 수 없어요.'); };
const r2 = v => Math.round(v * 100) / 100;
/** A section to write, checked: {start, end, measures?, segBy?}. duration: the recording's length when known (the end
 * may not pass it). Refuses what is not a number, out of the recording, or not longer than 0.1 s. */
function segmentIn(seg, duration = null) {
  if (!isObj(seg)) fail('구간을 확인해 주세요.');
  const start = r2(seg.start), end = r2(seg.end), len = Number(duration) > 0 ? r2(Number(duration)) : null;
  if (typeof seg.start !== 'number' || typeof seg.end !== 'number' || !Number.isFinite(start) || !Number.isFinite(end)) fail('구간을 확인해 주세요.');
  if (start < 0 || end - start < .1) fail('구간의 시작이 끝보다 앞이어야 해요.');
  if (len != null && end > len + .01) fail('구간이 녹음보다 길어요.');
  const out = {start, end:len != null ? Math.min(end, len) : end};
  const m = clean(seg.measures, SEG_MEASURES_MAX); if (m) out.measures = m;
  if (seg.segBy != null) { if (!SEG_BY.includes(seg.segBy)) fail('구간을 확인해 주세요.'); out.segBy = seg.segBy; }
  return out;
}
/** Writes (or, with null, takes away) the section fields of a row in place. */
function putSegment(row, seg) {
  for (const k of ['start', 'end', 'measures', 'segBy']) delete row[k];
  if (seg) Object.assign(row, seg);
}
/** "This recording (or this part of it) belongs to this problem's list". date: the recording's own day. Nothing about the
 * recording is written. role: 'take' (default) or 'example' (old 'before' / 'after' are written as 'take').
 * segment: undefined leaves a row's section as it is; null makes it the whole recording; {start, end, measures?,
 * segBy?} sets that section (checked by segmentIn, against `duration` when given).
 * One row per (problem, recording, place): a row of this recording on this problem that is the same place — both whole,
 * or sections sharing more than half of the shorter one, or (segment undefined) any row of it — is updated (its role,
 * section, note); another section of the same recording is a new row (one lesson recording may hold several tries of
 * one 디렉션). The row that is updated keeps its old role unless `role` was given. */
function attachTake(d, {issueId, mediaId, role, date, lessonId = '', note, segment, duration = null} = {}, {now = Date.now(), rand = Math.random} = {}) {
  if (!issue(d, issueId)) fail(PW.of('을/를') + ' 찾을 수 없어요.');
  if (!validId(mediaId)) fail('녹음을 찾을 수 없어요.');
  const r = roleIn(role);
  const seg = segment == null ? segment : segmentIn(segment, duration);
  const mine = takeRows(d).filter(t => t.issueId === issueId && t.mediaId === mediaId);
  const same = seg === undefined ? mine[0] : mine.find(t => samePlace(section(t), seg));
  if (same) {
    if (role !== undefined && same.role !== r && !(r === 'take' && !isExample(same))) setTakeRole(d, same.id, r, {now});
    if (seg !== undefined) setTakeSegment(d, same.id, seg, {now});
    return note === undefined ? same : setTakeNote(d, same.id, note, {now});
  }
  if (!isDay(date)) fail('녹음 날짜를 확인해 주세요.');
  let id = takeId(issueId, now, rand); while (findIn(d, TRIALS, id) || gone(d, TRIALS).has(id)) id = takeId(issueId, now, rand);
  const row = {id, kind:TAKE, issueId, mediaId, role:r, date, created:now, updatedAt:now};
  if (lessonId) { if (!validId(lessonId)) fail('레슨을 확인해 주세요.'); row.lessonId = lessonId; }
  if (noteIn(note)) row.note = noteIn(note);
  if (seg) putSegment(row, seg);
  ensure(d, TRIALS).push(row); return row;
}
/** The same place of one recording: both whole, or two sections sharing more than half of the shorter one. */
function samePlace(a, b) {
  if (!a || !b) return !a && !b;
  return Math.min(a.end, b.end) - Math.max(a.start, b.start) > Math.min(a.end - a.start, b.end - b.start) / 2;
}
/** The take's section: {start, end, measures?, segBy?} (checked, against `duration` when given) or null (the whole
 * recording). Only those four fields change. */
function setTakeSegment(d, id, segment, {now = Date.now(), duration = null} = {}) {
  const t = liveTake(d, id), seg = segment == null ? null : segmentIn(segment, duration);
  const before = JSON.stringify(section(t)), next = JSON.stringify(seg);
  if (before === next && (seg || t.start == null && t.end == null)) return t;
  putSegment(t, seg); t.updatedAt = now; return t;
}
/** The take's one-line note (예시: 선생님 시범 · 잘 된 예 · 피할 예 or free words); '' takes it away. Only the note changes. */
function setTakeNote(d, id, note, {now = Date.now()} = {}) {
  const t = liveTake(d, id), v = noteIn(note);
  if ((t.note || '') === v) return t;
  if (v) t.note = v; else delete t.note;
  t.updatedAt = now; return t;
}
/** Only the role changes (every other field stays): 'example' ↔ 'take' (예시로 표시 / 표시 빼기). */
function setTakeRole(d, id, role, {now = Date.now()} = {}) {
  const r = roleIn(role), t = liveTake(d, id);
  if (t.role !== r && !(r === 'take' && !isExample(t))) { t.role = r; t.updatedAt = now; }
  return t;
}
/** Takes the label off: the take row goes (a tombstone), the recording stays exactly as it is. */
function detachTake(d, id) { liveTake(d, id); drop(d, TRIALS, [id]); }
/** 내 귀로는? on a take (no longer offered on screen since 2026-12-08; kept for rows that have one): better / same / notyet; '' or null takes it away. The problem's status is never touched. */
function setVerdict(d, id, verdict, {now = Date.now()} = {}) {
  const t = liveTake(d, id);
  if (verdict === '' || verdict == null) delete t.verdict;
  else if (VERDICT_KEYS.includes(verdict)) t.verdict = verdict;
  else fail('들어 본 느낌을 골라 주세요.');
  t.updatedAt = now; return t;
}
/** The trial a verdict records for a solution that was tried (better → works, same → partial, notyet → not-yet), with
 * the take's recording and day. One trial per (solution, recording): choosing again changes its result. */
function trialFromVerdict(d, {takeId:id, solutionId, songId = ''} = {}, {now = Date.now(), rand = Math.random} = {}) {
  const t = take(d, id); if (!t) fail('붙인 녹음을 찾을 수 없어요.');
  const result = VERDICTS.find(v => v[0] === t.verdict)?.[2]; if (!result) fail('들어 본 느낌을 먼저 골라 주세요.');
  if (!solution(d, solutionId)) fail('해결책을 찾을 수 없어요.');
  const had = trialRows(d).find(x => x.target === solutionId && x.mediaId === t.mediaId);
  if (had) return editTrial(d, had.id, {result});
  return addTrial(d, {target:solutionId, result, date:t.date, mediaId:t.mediaId, songId}, {now, rand});
}

return {ISSUES, TRIALS, ROUTES, TITLE_MAX, TEXT_MAX, NOTE_MAX, POINT_MAX, MIN_TRIALS, SUGGEST_MIN, STATUSES, RESULTS, SOURCES, SKILLS, TAG_SKILL, TAGS, ROLES, VERDICTS,
  WRITE_ROLES, isExample, samePlace, takeRows, take, takesOf, takesOfMedia, takeCounts, takeCountText, roleName, verdictName, takeReference, takeId, attachTake, setTakeRole, setTakeNote, detachTake, setVerdict, trialFromVerdict,
  SEG_BY, section, sectionText, segmentIn, setTakeSegment,
  EXAMPLE_NOTES, TAKE_NOTE_MAX,
  isOccurrence, occurrences, issueRows, solutionRows, statusRows, trialRows, issue, solution, point, resolve, members, tops, occDate, lessonGone, pointsOf, pastLessons,
  stats, silentLessons, current, statusName, proposals, trialsOf, reproduction, resultName, rateText, solutionsOf, norm, likeness, suggest, focus, openOrder, prep, prepText,
  counts, summary, ofSong, home, lessonPoints, unlinked, homeworkOf, deletePlan,
  addPoint, editPoint, issueFor, sameAs, recentGroups, aiAsk, aiSend, aiPairs, confirmSame, reorder, link, unlink, setStatus, createIssue, editIssue, merge, unmerge, split, addSolution, editSolution, trialId, addTrial, editTrial,
  removeTrial, removeSolution, removeIssue, removePoint, setFocus, clearFocus};
});
