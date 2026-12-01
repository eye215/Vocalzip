// No-data-loss check (Phase 1, T1-01). Take a snapshot of an app payload (and the media list) before a change and one
// after it, then compare: every record id, every media id and every tombstone that was there must still be there.
// Generic: any payload shaped like `vocal-zip_mvp_v1` (arrays of records with ids, `deleted` lists), any media list.
//   snapshot(db, media?)        → {collections:{name:{count, ids[]}}, minutes, practiceCount, mediaIds[], tombstones:{name:ids[]}}
//   compare(before, after)      → {ok, lost:{name:ids[]}, lostMedia[], lostTombstones:{name:ids[]}, added:{name:n},
//                                  minutes:{before, after}, practiceCount:{before, after}}
//   assertNoLoss(before, after, {sameTime=false}) throws with the list of what disappeared (and, with sameTime, when the
//                                  time total or count moved)
// Read-only: neither function changes what it is given.
'use strict';
const path = require('node:path');
const Time = require(path.join(__dirname, '..', '..', 'app', 'practice-time-model.js'));

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const sorted = list => [...new Set(list.map(String))].sort();

function snapshot(db = {}, media = []) {
  const collections = {};
  for (const [name, list] of Object.entries(isObj(db) ? db : {})) {
    if (!Array.isArray(list)) continue;
    const ids = list.filter(x => isObj(x) && x.id != null).map(x => x.id);
    collections[name] = {count:list.length, ids:sorted(ids)};
  }
  const tombstones = {};
  for (const [name, ids] of Object.entries(isObj(db?.deleted) ? db.deleted : {})) if (Array.isArray(ids)) tombstones[name] = sorted(ids);
  const totals = Time.period(db, {});
  return {collections, minutes:totals.minutes, practiceCount:totals.count,
    mediaIds:sorted((Array.isArray(media) ? media : []).filter(m => isObj(m) && m.id != null).map(m => m.id)), tombstones};
}

const missing = (a = [], b = []) => { const have = new Set(b); return a.filter(x => !have.has(x)); };

function compare(before, after) {
  const lost = {}, added = {}, lostTombstones = {};
  for (const [name, b] of Object.entries(before.collections)) {
    const gone = missing(b.ids, after.collections[name]?.ids);
    if (gone.length) lost[name] = gone;
  }
  for (const [name, a] of Object.entries(after.collections)) {
    const n = a.ids.length - (before.collections[name]?.ids.length || 0);
    if (n) added[name] = n;
  }
  for (const [name, ids] of Object.entries(before.tombstones)) {
    const gone = missing(ids, after.tombstones[name]);
    if (gone.length) lostTombstones[name] = gone;
  }
  const lostMedia = missing(before.mediaIds, after.mediaIds);
  return {ok:!Object.keys(lost).length && !lostMedia.length && !Object.keys(lostTombstones).length,
    lost, lostMedia, lostTombstones, added,
    minutes:{before:before.minutes, after:after.minutes}, practiceCount:{before:before.practiceCount, after:after.practiceCount}};
}

function assertNoLoss(before, after, {sameTime = false} = {}) {
  const c = compare(before, after), problems = [];
  if (!c.ok) problems.push('lost records ' + JSON.stringify(c.lost) + ', media ' + JSON.stringify(c.lostMedia) + ', tombstones ' + JSON.stringify(c.lostTombstones));
  if (sameTime && (c.minutes.before !== c.minutes.after || c.practiceCount.before !== c.practiceCount.after))
    problems.push('practice time ' + c.minutes.before + ' → ' + c.minutes.after + ' min, count ' + c.practiceCount.before + ' → ' + c.practiceCount.after);
  if (problems.length) throw new Error('data loss check failed: ' + problems.join('; '));
  return c;
}

module.exports = {snapshot, compare, assertNoLoss};
