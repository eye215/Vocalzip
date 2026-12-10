/* 기록 연결 점검 (T1-02, FR-X-10) — READ ONLY. Counts references that point at something no longer there; it fixes
 * nothing and writes nothing (the input is never changed). Shown as one line on 저장 공간 관리 (#/storage), which opens
 * 끊긴 연결 (#/link-repair): app/link-repair-model.js lists the same links and fixes the ones that can be unlinked.
 * A fixed link is kept as a deliberate record (practices completedGone[], dailyGoals sourceGone) and is not counted:
 * those fields are never read here.
 *  songs       a record's songId / songIds naming a song that is not in the live song list
 *  homework    practices.completed[] and homework daily goals (source 'homework', sourceId) naming a removed assignment
 *  recordings  a deleted recording (deleted.media) still named by an AI 연습 추천 (practicePlans ai-exercise mediaId),
 *              a 부르면서 체크 run (scoreAnnotations score-point-run recordingId), a note-compare result
 *              (songs[].noteCompare.takes[id]) or a 곡 분석 report (comparisonReports vocal-lab mediaIds / snapshots)
 *  planGoals   future, not completed daily goals left by a 곡별 집중 연습 계획 that was ended or removed
 *  duplicates  extra rows that repeat an id already in the same list (older data). Counted apart from the broken
 *              links (not in total); nothing removes them — a save stamps only the newest copy (app/core.js).
 * A row that is itself tombstoned (deleted[kind] has its id) is not counted. */
((root) => {
'use strict';
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const list = (db, k) => {
  const gone = new Set((isObj(db?.deleted) && Array.isArray(db.deleted[k]) ? db.deleted[k] : []).map(String));
  return (Array.isArray(db?.[k]) ? db[k] : []).filter(x => isObj(x) && !(x.id != null && gone.has(String(x.id))));
};
const LISTS = ['categories', 'songs', 'lessons', 'assignments', 'practices', 'comparisonReports', 'performances', 'dailyGoals', 'practicePlans', 'videoFeedback', 'scoreAnnotations', 'monthlyGrowthReports', 'monthlyAiReports', 'overallAiReports', 'vocalPlanReports', 'journals', 'conditions', 'discoveries', 'skillRatings', 'issues'];
const SONG_LISTS = ['lessons', 'practices', 'assignments', 'dailyGoals', 'practicePlans', 'scoreAnnotations', 'comparisonReports', 'performances', 'videoFeedback'];
/** @returns {{songs:number, homework:number, recordings:number, planGoals:number, total:number, where:Object}} */
function audit(db, {today = ''} = {}) {
  const where = {};
  const add = (key, n = 1) => { where[key] = (where[key] || 0) + n; };
  const songs = new Set(list(db, 'songs').map(s => String(s.id)));
  let songRefs = 0;
  for (const k of SONG_LISTS) for (const x of list(db, k)) {
    const ids = [...new Set([x.songId, ...(Array.isArray(x.songIds) ? x.songIds : [])].filter(v => v != null && v !== '').map(String))];
    const n = ids.filter(id => !songs.has(id)).length;
    if (n) { songRefs += n; add('songs.' + k, n); }
  }
  const tasks = new Set(list(db, 'assignments').map(t => String(t.id)));
  let homework = 0;
  for (const p of list(db, 'practices')) {
    const n = (Array.isArray(p.completed) ? p.completed : []).filter(id => id != null && !tasks.has(String(id))).length;
    if (n) { homework += n; add('homework.practices.completed', n); }
  }
  for (const g of list(db, 'dailyGoals')) if (g.source === 'homework' && g.sourceId && !tasks.has(String(g.sourceId))) { homework++; add('homework.dailyGoals.sourceId'); }
  const media = new Set((isObj(db?.deleted) && Array.isArray(db.deleted.media) ? db.deleted.media : []).map(String));
  let recordings = 0;
  const rec = (key, id) => { if (id != null && id !== '' && media.has(String(id))) { recordings++; add('recordings.' + key); } };
  for (const p of list(db, 'practicePlans')) if (p.period === 'ai-exercise') rec('practicePlans.mediaId', p.mediaId);
  for (const r of list(db, 'scoreAnnotations')) if (r.kind === 'score-point-run') rec('scoreAnnotations.recordingId', r.recordingId);
  for (const s of list(db, 'songs')) if (isObj(s.noteCompare?.takes)) for (const id of Object.keys(s.noteCompare.takes)) rec('songs.noteCompare.takes', id);
  for (const r of list(db, 'comparisonReports')) if (r.kind === 'vocal-lab') {
    for (const id of Array.isArray(r.mediaIds) ? r.mediaIds : []) rec('comparisonReports.mediaIds', id);
    for (const x of Array.isArray(r.snapshots) ? r.snapshots : []) rec('comparisonReports.snapshots', x?.id);
  }
  const plans = new Map(list(db, 'practicePlans').filter(p => p.kind === 'monthly-vocal').map(p => [String(p.id), p]));
  let planGoals = 0;
  for (const g of list(db, 'dailyGoals')) {
    const src = typeof g.sourceId === 'string' && g.sourceId.startsWith('monthly-plan:') ? g.sourceId : '';
    if (!src || g.completed || !(String(g.date || '') > String(today))) continue;
    const plan = plans.get(src);
    if (!plan || plan.archived) { planGoals++; add('planGoals.dailyGoals'); }
  }
  let duplicates = 0;
  for (const k of LISTS) {
    const seen = new Set(); let n = 0;
    for (const x of list(db, k)) { if (x.id == null) continue; const id = String(x.id); if (seen.has(id)) n++; else seen.add(id); }
    if (n) { duplicates += n; add('duplicates.' + k, n); }
  }
  return {songs:songRefs, homework, recordings, planGoals, total:songRefs + homework + recordings + planGoals, duplicates, where};
}
/** One line for 저장 공간 관리. */
function line(r) {
  const dup = r.duplicates ? ' 같은 id 중복 ' + r.duplicates + '건 (보기만 해요).' : '';
  if (!r.total) return '기록 연결 점검: 끊긴 연결이 없어요.' + dup;
  const parts = [['곡', r.songs], ['디렉션', r.homework], ['지운 녹음', r.recordings], ['끝난 계획의 남은 목표', r.planGoals]].filter(([, n]) => n).map(([t, n]) => t + ' ' + n + '건');
  return '기록 연결 점검: 끊긴 연결 ' + r.total + '건 (' + parts.join(' · ') + '). 눌러서 하나씩 보고 고칠 수 있어요.' + dup;
}
const api = {audit, line};
root.VzipLinkAudit = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
