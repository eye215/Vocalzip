/* Lossless merge of two VOCAL.zip data snapshots (device ↔ cloud, or a recovery copy).
 * Records are matched by id. Nothing present on either side is dropped unless it was deleted
 * on purpose (a tombstone in `deleted`). When both sides changed a record, the newer
 * `updatedAt` wins; without timestamps the first argument (this device) wins.
 * A tombstone written by core.js also records `deletedAt[kind][id] = {at, seen}`: when it was made and which
 * version (updatedAt) of the row the deleting device saw. A version edited elsewhere that the deletion never saw
 * (updatedAt > seen) wins: the record comes back and the tombstone is dropped. So a goal checked on another device
 * survives a routine ended here, whichever happened first. Only for day-planning records (EDIT_BEATS_DELETE): lessons, songs, media and the rest follow
 * the permanent-deletion policy and their deletion always wins. A tombstone without a time (older data) always wins. */
((root) => {
'use strict';
const COLLECTIONS = ['categories', 'songs', 'lessons', 'assignments', 'practices', 'comparisonReports', 'performances', 'dailyGoals', 'practicePlans', 'videoFeedback', 'scoreAnnotations', 'monthlyGrowthReports', 'monthlyAiReports', 'overallAiReports', 'vocalPlanReports',
  // Planner collections (T1-08 등록 릴리스): known here first so their tombstones survive every merge before any screen
  // writes them. Deletion wins (not in EDIT_BEATS_DELETE) — the permanent-deletion policy.
  'journals', 'conditions', 'discoveries', 'skillRatings', 'issues'];
const EDIT_BEATS_DELETE = new Set(['dailyGoals', 'practicePlans']);
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
function valid(data) { return isObj(data) && ['lessons', 'practices', 'assignments', 'categories', 'songs'].every(k => Array.isArray(data[k])); }
function count(data) { return valid(data) ? (data.songs.length + data.lessons.length + data.practices.length + data.assignments.length) : 0; }
function merge(primary, secondary) {
  const a = isObj(primary) ? primary : {}, b = isObj(secondary) ? secondary : {};
  const out = {...b, ...a}, deleted = {}, deletedAt = {}, added = {};
  for (const k of COLLECTIONS) {
    const gone = new Set([...(a.deleted?.[k] || []), ...(b.deleted?.[k] || [])].map(String));
    const ta = isObj(a.deletedAt?.[k]) ? a.deletedAt[k] : {}, tb = isObj(b.deletedAt?.[k]) ? b.deletedAt[k] : {};
    // {at, seen}; the better-informed tombstone (higher seen) decides.
    const info = v => isObj(v) ? {at:Number(v.at) || 0, seen:Number(v.seen) || 0} : null;
    const when = id => { const x = info(ta[id]), y = info(tb[id]); return x && y ? {at:Math.max(x.at, y.at), seen:Math.max(x.seen, y.seen)} : x || y; };
    const map = new Map();
    for (const x of Array.isArray(b[k]) ? b[k] : []) if (x && x.id != null) map.set(String(x.id), x);
    let fromSecondary = 0;
    const seenA = new Set();
    for (const x of Array.isArray(a[k]) ? a[k] : []) {
      if (!x || x.id == null) continue;
      const id = String(x.id), other = map.get(id); seenA.add(id);
      if (!other) { map.set(id, x); continue; }
      const ta = Number(x.updatedAt) || 0, tb = Number(other.updatedAt) || 0;
      map.set(id, tb > ta ? other : x);
    }
    // An edit made after a timed deletion keeps the record.
    if (EDIT_BEATS_DELETE.has(k)) for (const id of [...gone]) { const t = when(id), x = map.get(id); if (t && x && (Number(x.updatedAt) || 0) > t.seen) gone.delete(id); }
    for (const id of map.keys()) if (!seenA.has(id) && !gone.has(id)) fromSecondary++;
    // Keep the device's order first, then records that only the other side had.
    const order = [...(Array.isArray(a[k]) ? a[k] : []).map(x => String(x?.id)), ...(Array.isArray(b[k]) ? b[k] : []).map(x => String(x?.id))];
    const seen = new Set();
    out[k] = order.filter(id => id !== 'undefined' && !seen.has(id) && seen.add(id) && map.has(id) && !gone.has(id)).map(id => map.get(id));
    if (!Array.isArray(a[k]) && !Array.isArray(b[k])) delete out[k];
    if (gone.size) deleted[k] = [...gone];
    const times = {}; for (const id of gone) { const t = when(id); if (t) times[id] = t; }
    if (Object.keys(times).length) deletedAt[k] = times;
    added[k] = fromSecondary;
  }
  const media = [...new Set([...(a.deleted?.media || []), ...(b.deleted?.media || [])])];
  if (media.length) deleted.media = media;
  const billingLinks=[...new Set([...(a.deleted?.billingLessonLinks||[]),...(b.deleted?.billingLessonLinks||[])])];
  if(billingLinks.length)deleted.billingLessonLinks=billingLinks;
  out.deleted = deleted;
  if (Object.keys(deletedAt).length) out.deletedAt = deletedAt; else delete out.deletedAt;
  unlinkMedia(out, media);
  unlinkLessons(out, out.deleted.lessons || []);
  const removedSongs = new Set(out.deleted.songs || []);
  if (out.performances) out.performances = out.performances.map(p => ({...p, songLinks:(p.songLinks || []).map(l => removedSongs.has(l.songId) ? {...l,songId:'',unlinked:true} : l)}));
  return {data:out, added};
}
/** File deletion removes links, never lesson/practice text, minutes or comparison snapshots. */
function unlinkMedia(data, ids) {
  if (!ids.length) return data;
  const gone = new Set(ids);
  if (data.songs) data.songs = data.songs.map(s => gone.has(s.repertoire?.takeId) ? {...s,repertoire:{...s.repertoire,takeId:''}} : s);
  if (data.practices) data.practices = data.practices.map(p => p.mediaIds || p.practiceRoom?.audioIds ? {
    ...p,
    ...(p.mediaIds ? {mediaIds:p.mediaIds.filter(id => !gone.has(id))} : {}),
    ...(p.practiceRoom?.audioIds ? {practiceRoom:{...p.practiceRoom,audioIds:p.practiceRoom.audioIds.filter(a => !gone.has(a.id))}} : {})
  } : p);
  if (data.lessons) data.lessons = data.lessons.map(l => l.recordings ? {...l, recordings:l.recordings.filter(r => !gone.has(r.id))} : l);
  if (data.practicePlans) data.practicePlans = data.practicePlans.map(p =>
    gone.has(p.reviewRecordingId) ? {...p, reviewRecordingId:''} : p);
  if (data.vocalPlanReports) data.vocalPlanReports = data.vocalPlanReports.map(r => {
    const m=r.measurement;
    if (!m || !Array.isArray(m.beforeIds) && !Array.isArray(m.afterIds)) return r;
    const beforeIds=Array.isArray(m.beforeIds)?m.beforeIds.filter(id=>!gone.has(id)):m.beforeIds;
    const afterIds=Array.isArray(m.afterIds)?m.afterIds.filter(id=>!gone.has(id)):m.afterIds;
    return {...r,measurement:{...m,beforeIds,afterIds}};
  });
  if (data.comparisonReports) data.comparisonReports = data.comparisonReports.map(original => {
    const r = {...original};
    for (const key of ['firstId', 'secondId']) if (gone.has(r[key])) r[key] = '';
    return r;
  });
  return data;
}
function deleteMedia(data, id) {
  data.deleted ||= {};
  data.deleted.media = [...new Set([...(data.deleted.media || []), id])];
  return unlinkMedia(data, [id]);
}
function unlinkLessons(data,ids){
 const gone=new Set(ids);
 if(data.assignments)data.assignments=data.assignments.map(t=>{
  const linked=[...new Set([...(Array.isArray(t.lessonIds)?t.lessonIds:[]),t.lessonId].filter(Boolean))];
  if(!linked.some(id=>gone.has(id)))return t;
  const keep=linked.filter(id=>!gone.has(id));return {...t,lessonIds:keep,lessonId:keep[0]||''};
 });
 return data;
}
function deleteLesson(data,id,billingId=''){
 const linked=billingId||(data.lessons||[]).find(l=>l.id===id)?.billingDeductionId;
 data.deleted||={};if(linked)data.deleted.billingLessonLinks=[...new Set([...(data.deleted.billingLessonLinks||[]),linked])];data.deleted.lessons=[...new Set([...(data.deleted.lessons||[]),id])];
 if(data.lessons)data.lessons=data.lessons.filter(l=>l.id!==id);
 return unlinkLessons(data,[id]);
}
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
/* merge() can return the same records in a different text: keys in the other side's order, the `deleted` it always
 * writes (`{}` when nothing was deleted, kinds in a fixed order), and `songLinks: []` on a performance without links.
 * unchanged() tells that case from a real difference, so sync does not store and redraw a copy that says the same
 * thing (cloud-sync.js). Anything else — a record, a field, a tombstone, the order of a list — is a difference. */
const sorted = v => Array.isArray(v) ? v.map(sorted) : isObj(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v;
function plain(data) {
  if (!isObj(data)) return data;
  const out = {...data}, deleted = {}, deletedAt = {};
  for (const [k, ids] of Object.entries(isObj(data.deleted) ? data.deleted : {})) {
    if (!Array.isArray(ids)) deleted[k] = ids;
    else if (ids.length) deleted[k] = COLLECTIONS.includes(k) ? [...new Set(ids.map(String))] : ids;
  }
  for (const [k, times] of Object.entries(isObj(data.deletedAt) ? data.deletedAt : {})) if (!isObj(times) || Object.keys(times).length) deletedAt[k] = times;
  if (data.deleted === undefined || isObj(data.deleted)) out.deleted = deleted;
  if (data.deletedAt === undefined || isObj(data.deletedAt)) out.deletedAt = deletedAt;
  if (Array.isArray(data.performances)) out.performances = data.performances.map(p => isObj(p) && !p.songLinks ? {...p, songLinks:[]} : p);
  return out;
}
const unchanged = (local, merged) => same(local, merged) || same(sorted(plain(local)), sorted(plain(merged)));
const api = {COLLECTIONS, merge, valid, count, same, unchanged, deleteMedia, deleteLesson};
root.VzipDataMerge = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
