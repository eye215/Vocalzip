/* 지워진 곡 되살리기 — the rules (no screen, no network; tests/song-restore-model.test.cjs). The screen is app/song-restore.js.
 *
 * find(): songs that are in a kept version of the record but not in the record now, each with its newest kept copy.
 *   Versions are large (the whole record), so only a few are read: a deleted song's copy is looked for from the time it was
 *   deleted, in growing steps back, then narrowed to the newest version that still has it.
 * restore(): puts that copy back under its own id, so recordings, lessons and practices that name the id show it again.
 *   songsRestored[id] tells every device that this is later than the deletion (data-merge.js). */
((root) => {
'use strict';
const list = v => Array.isArray(v) ? v : [];
const LOADS = 40, SLACK = 2 * 60e3;
const goneIds = db => { const live = new Set(list(db?.songs).map(s => String(s?.id))); return [...new Set(list(db?.deleted?.songs).map(String))].filter(id => !live.has(id)); };
const deletedAt = (db, id) => Number(db?.deletedAt?.songs?.[id]?.at) || 0;

/** versions: [{at, read}] newest first; read() → {songs, performances} (throws when it cannot be read).
 * Resolves to {items:[{song, deletedAt, copyAt, performances}], unknown: deleted ids without any copy, failed, partial}. */
async function find(db, versions, {loads = LOADS} = {}) {
  const live = new Set(list(db?.songs).map(s => String(s?.id))), deleted = goneIds(db), seen = new Map();
  let failed = 0, used = 0, skipped = false;
  /** The missing songs of version i: Map id → song. null when it cannot be read (or enough was read). */
  const at = async i => {
    if (seen.has(i)) return seen.get(i);
    if (used >= loads) { skipped = true; return null; }
    used++;
    let out = null;
    try {
      const v = await versions[i].read(); out = new Map();
      for (const s of list(v?.songs)) if (s?.id != null && String(s.title || '').trim() && !live.has(String(s.id))) {
        const id = String(s.id);
        out.set(id, {song:s, links:list(v.performances).flatMap(p => list(p?.songLinks).filter(l => l?.id != null && String(l.songId) === id).map(l => ({performance:p.id, link:l.id})))});
      }
    } catch { failed++; }
    seen.set(i, out); return out;
  };
  const n = versions.length, time = i => Date.parse(versions[i].at) || Number(versions[i].at) || 0;
  const narrow = async (id, start) => {
    let no = start - 1, yes = -1;
    for (let i = start, step = 1; i < n; i += step, step *= 2) { if ((await at(i))?.has(id)) { yes = i; break; } no = i; }
    if (yes < 0 && n && (await at(n - 1))?.has(id)) yes = n - 1;
    while (yes - no > 1) { const mid = (yes + no) >> 1; if ((await at(mid))?.has(id)) yes = mid; else no = mid; }
  };
  // Songs that went missing without a deletion mark: seen in the newest version, then further and further back.
  for (let i = 0, step = 1; i < n; i += step, step *= 2) await at(i);
  if (n) await at(n - 1);
  const ids = new Set(deleted); for (const v of seen.values()) for (const id of v?.keys() || []) ids.add(id);
  for (const id of [...ids].sort((a, b) => deletedAt(db, b) - deletedAt(db, a))) {
    const t = deletedAt(db, id); let start = 0;
    if (t) { while (start < n && time(start) > t + SLACK) start++; if (start >= n) start = 0; }
    await narrow(id, start);
  }
  const items = [], unknown = [];
  for (const id of ids) {
    let best = -1; for (const [i, v] of seen) if (v?.has(id) && (best < 0 || i < best)) best = i;
    if (best < 0) { unknown.push(id); continue; }
    const {song, links} = seen.get(best).get(id);
    items.push({id, song, links, deletedAt:deletedAt(db, id), marked:deleted.includes(id), copyAt:time(best)});
  }
  items.sort((a, b) => (b.deletedAt || b.copyAt) - (a.deletedAt || a.copyAt));
  return {items, unknown, failed, partial:skipped};
}

/** Changes db (inside VZ.change). false when the song is already there. */
function restore(db, item, now = Date.now()) {
  const id = String(item.id);
  if (list(db.songs).some(s => String(s?.id) === id)) return false;
  const at = Math.max(now, deletedAt(db, id) + 1);
  (db.songs ||= []).push(JSON.parse(JSON.stringify(item.song)));
  if (db.deleted?.songs) db.deleted.songs = db.deleted.songs.filter(x => String(x) !== id);
  if (db.deletedAt?.songs) delete db.deletedAt.songs[id];
  db.songsRestored = {...(db.songsRestored || {}), [id]:at};
  // 공연 whose link to the song was cut by the deletion (songId '' + unlinked). A link chosen again since is left alone.
  for (const {performance, link} of list(item.links)) {
    const l = list(list(db.performances).find(p => p?.id === performance)?.songLinks).find(x => x?.id === link);
    if (l && !l.songId && l.unlinked) { l.songId = item.song.id; delete l.unlinked; }
  }
  return true;
}
const api = {find, restore, goneIds};
root.VzipSongRestore = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
