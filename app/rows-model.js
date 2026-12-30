/* VOCAL.zip — 앱 기록 줄이기 (row storage), the pure part. No storage, no network: rules only, so Node tests can check them.
 *
 * In-memory `db.<kind>` never changes shape: every screen reads it as before. Only where a kind's rows are kept changes:
 *   local   IndexedDB vocalzip_rows_v1[_account_<owner>] (app/row-store.js), one record per (kind, id)
 *   cloud   public.vocal_rows (user_id, kind, id, data, version, deleted …), one row per record (sync/row-sync.js)
 * and, per kind, a stage kept in the synced record itself: db.rowsMoved[kind] = {state:'copy'|'moved', at, by}.
 *   copy    (default, automatic) rows are copied to both row stores; localStorage and vocal_data.payload keep everything.
 *   moved   (the owner tapped 옮기기 마치기 after both devices matched) the payload and localStorage keep only the rows
 *           that have not reached a row store yet ("in transit"); the rest live in the row stores. 되돌리기 → copy.
 * A row leaves the payload only when the cloud row table holds that exact version (cloud ack), and leaves localStorage
 * only when IndexedDB holds that exact version (local ack). Until then it stays where it was. A row without an id is never
 * moved. Tombstones (deleted[kind], deletedAt[kind]) always stay in the payload, and also become deleted=true rows.
 *
 * Merge per row is the payload merge (data-merge.js) for one kind: the newer updatedAt wins; a tombstone always wins
 * (practices and scoreAnnotations follow the permanent-deletion policy); unknown fields are carried untouched (the row is
 * kept whole). On an exactly equal updatedAt with different content the server copy wins, so devices converge. */
(function (root, factory) { const api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else root.VzipRowsModel = api; })(typeof window === 'object' ? window : globalThis, function () {
'use strict';
/** Kinds the row store knows. ENABLED: the kinds copied into rows in this release. */
const KINDS = Object.freeze(['practices', 'scoreAnnotations']);
const ENABLED = Object.freeze(['practices']);
const LABEL = Object.freeze({practices:'연습 기록', scoreAnnotations:'악보 표시'});
/** 이 기기 기록 공간 줄이기 (2026-12-30): kinds whose 필기 rows may leave THIS DEVICE's localStorage copy of the record.
 * Nothing about the cloud changes for them: vocal_data.payload keeps every row and no stage is involved. A row leaves the
 * stored text only when IndexedDB holds that exact version AND the cloud payload was seen to hold it (app/rows.js). */
const HOLD = Object.freeze(['scoreAnnotations']);
/** Which rows of a HOLD kind: ink records only (strokes and memos, app/score-ink-model.js) — they are never changed in
 * place (an edit removes the record and adds a copy with a new id) and they are what fills the record: one handwritten
 * stroke is about 1,300 characters. 지적 (score-point), runs and marker presets have a `kind` and always stay in the text. */
function holdable(kind, row) {
  return kind === 'scoreAnnotations' && isObj(row) && row.id != null && row.kind === undefined && row.version === 1
    && typeof row.pdfHash === 'string' && (Array.isArray(row.points) || row.tool === 'note');
}
/** For telling whether two records say the same thing: where a holdable row sits in its list means nothing (ink is drawn
 * by createdAt) and differs between devices once rows are joined from IndexedDB, so they are put after the other rows,
 * by id. Every other row keeps its place. Returns the same object when there is nothing to sort. */
function holdSorted(data) {
  if (!isObj(data)) return data;
  let out = data;
  for (const k of HOLD) {
    const list = data[k]; if (!Array.isArray(list)) continue;
    const rest = [], ink = [];
    for (const x of list) (holdable(k, x) ? ink : rest).push(x);
    if (!ink.length) continue;
    ink.sort((x, y) => { const a = String(x.id), b = String(y.id); return a < b ? -1 : a > b ? 1 : num(x.updatedAt) - num(y.updatedAt); });
    out = {...out, [k]:[...rest, ...ink]};
  }
  return out;
}
/** The app level that understands moved kinds (sync/app-floor.js CLIENT_LEVEL). Written as appFloor.rows on finish. */
const ROWS_LEVEL = 2;
const REPORT_KIND = 'report';
/** Pull re-reads this much before the cursor: a write that committed late is never skipped (merging twice is harmless). */
const OVERLAP_MS = 2 * 60 * 1000;
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const num = v => Number(v) || 0;

/* ---------- canonical text and hash ---------- */
/** JSON with object keys sorted at every level (jsonb on the server does not keep key order). */
function canon(v) {
  if (v === null || typeof v !== 'object') { const t = JSON.stringify(v); return t === undefined ? 'null' : t; }
  if (typeof v.toJSON === 'function') return canon(v.toJSON());
  if (Array.isArray(v)) return '[' + v.map(x => x === undefined || typeof x === 'function' ? 'null' : canon(x)).join(',') + ']';
  const parts = [];
  for (const k of Object.keys(v).sort()) { const x = v[k]; if (x === undefined || typeof x === 'function' || typeof x === 'symbol') continue; parts.push(JSON.stringify(k) + ':' + canon(x)); }
  return '{' + parts.join(',') + '}';
}
/** 64-bit non-cryptographic hash as 16 hex characters (equality check only). */
function hash(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}
const rowHash = row => hash(canon(row));
/** One row per id (as merge() reads one side: the newest updatedAt, on a tie the later copy), tombstoned ids left out. */
function live(list, gone = []) {
  const dead = new Set([...(gone || [])].map(String)), map = new Map();
  for (const x of Array.isArray(list) ? list : []) {
    if (!x || x.id == null) continue;
    const id = String(x.id); if (dead.has(id)) continue;
    const y = map.get(id); if (!y || num(x.updatedAt) >= num(y.updatedAt)) map.set(id, x);
  }
  return map;
}
/** {count, hash, noId} of a kind's live rows: the same records give the same hash wherever they are kept. */
function summary(list, gone = []) {
  const map = live(list, gone), ids = [...map.keys()].sort();
  const noId = (Array.isArray(list) ? list : []).filter(x => !x || x.id == null).length;
  return {count:ids.length, hash:hash(ids.map(id => canon(map.get(id))).join('\n')), noId};
}

/* ---------- rows ⇄ server ---------- */
/** The server row for a live record or a tombstone. version = the record's updatedAt (ms), the LWW clock. */
function toServer(kind, row) { return {kind, id:String(row.id), data:row, version:num(row.updatedAt), deleted:false}; }
function toServerDeleted(kind, id, info) { return {kind, id:String(id), data:null, version:num(info?.seen), deleted:true, deleted_at:num(info?.at) || null, seen:num(info?.seen) || null}; }
/** A server row as {id, row|null, deleted, version, deletedAt?}. A live row's data carries its id. */
function fromServer(r) {
  if (!r || r.id == null) return null;
  const id = String(r.id);
  if (r.deleted) return {id, row:null, deleted:true, version:num(r.version), deletedAt:r.deleted_at || r.seen ? {at:num(r.deleted_at), seen:num(r.seen)} : null};
  const row = isObj(r.data) ? r.data : null;
  if (!row || String(row.id) !== id) return null; // not a record this app wrote: ignored, never applied
  return {id, row, deleted:false, version:num(r.version)};
}

/* ---------- merge per row ---------- */
/**
 * Apply server rows to one kind of a local record: {list, gone:[ids], deletedAt:{id:{at,seen}}}.
 * Returns {list, gone, deletedAt, added, updated, removed} — new arrays, inputs untouched.
 * A tombstone wins (local or server). A live server row replaces the local one only when it is newer; on an equal
 * updatedAt with different content the server's wins (see the top). Local order is kept; new rows are appended.
 */
function applyServer(local, serverRows) {
  const list = Array.isArray(local?.list) ? local.list.slice() : [];
  const gone = new Set((local?.gone || []).map(String));
  const deletedAt = {...(isObj(local?.deletedAt) ? local.deletedAt : {})};
  let added = 0, updated = 0, removed = 0;
  const index = new Map(); list.forEach((x, i) => { if (x && x.id != null) { const id = String(x.id), j = index.get(id); if (j === undefined || num(x.updatedAt) >= num(list[j].updatedAt)) index.set(id, i); } });
  for (const raw of serverRows || []) {
    const r = raw && 'row' in raw ? raw : fromServer(raw); if (!r) continue;
    if (r.deleted) {
      if (!gone.has(r.id)) { gone.add(r.id); if (r.deletedAt && !deletedAt[r.id]) deletedAt[r.id] = r.deletedAt; }
      continue;
    }
    if (gone.has(r.id)) continue;
    const i = index.get(r.id);
    if (i === undefined) { index.set(r.id, list.length); list.push(r.row); added++; continue; }
    const mine = list[i], a = num(mine.updatedAt), b = num(r.row.updatedAt);
    if (b > a || (b === a && canon(mine) !== canon(r.row))) { list[i] = r.row; updated++; }
  }
  const before = list.length;
  const out = list.filter(x => !(x && x.id != null && gone.has(String(x.id))));
  removed = before - out.length;
  return {list:out, gone:[...gone], deletedAt, added, updated, removed};
}
/** LWW between two versions of one record (null = none). Deleted wins. Ties keep `a`. */
function newer(a, b) {
  if (!a) return b; if (!b) return a;
  if (a.deleted) return a; if (b.deleted) return b;
  return num(b.row?.updatedAt) > num(a.row?.updatedAt) ? b : a;
}

/**
 * The in-memory list of a moved kind: the row store's live rows (in their saved order, `seq`) joined with the rows still
 * kept in the record text (`stored`: in transit, or written by an app that did not know the move). One row per id —
 * the newer updatedAt; on a tie the stored one (it is the later write on this device). Tombstoned ids are left out.
 * Rows without an id (only ever in `stored`) are kept as they are. cacheRows: [{row, seq}].
 */
function combine(cacheRows, stored, gone = []) {
  const dead = new Set((gone || []).map(String)), pos = new Map(), out = [];
  const sorted = (cacheRows || []).filter(c => c && c.row && c.row.id != null && !dead.has(String(c.row.id))).sort((a, b) => num(a.seq) - num(b.seq) || num(a.row.updatedAt) - num(b.row.updatedAt));
  for (const c of sorted) { const id = String(c.row.id); if (pos.has(id)) continue; pos.set(id, out.length); out.push(c.row); }
  for (const x of Array.isArray(stored) ? stored : []) {
    if (!x || x.id == null) { out.push(x); continue; }
    const id = String(x.id); if (dead.has(id)) continue;
    const i = pos.get(id);
    if (i === undefined) { pos.set(id, out.length); out.push(x); }
    else if (num(x.updatedAt) >= num(out[i].updatedAt)) out[i] = x;
  }
  return out;
}

/**
 * The in-memory list of a kind still in the copy stage: the record's own list in its own order, with what only the row
 * store has added (rows pulled from vocal_rows, newer versions) and its tombstones applied — the same as a payload merge
 * would bring a moment later. cache: Map id → {version, deleted, parse()}; parse() returns the stored record.
 * Returns the same array when nothing changes.
 */
function overlay(list, cache, gone = []) {
  const dead = new Set((gone || []).map(String)), have = new Map();
  const src = Array.isArray(list) ? list : [];
  src.forEach((x, i) => { if (x && x.id != null) { const id = String(x.id), j = have.get(id); if (j === undefined || num(x.updatedAt) >= num(src[j].updatedAt)) have.set(id, i); } });
  let out = null; const extra = [];
  for (const [id, c] of cache || []) {
    if (c.deleted) { if (have.has(id)) dead.add(id); continue; }
    if (dead.has(id)) continue;
    const i = have.get(id);
    if (i === undefined) extra.push(c);
    else if (num(c.version) > num(src[i].updatedAt)) { out ||= src.slice(); out[i] = c.parse(); }
  }
  const removing = src.some(x => x && x.id != null && dead.has(String(x.id)));
  if (!out && !extra.length && !removing) return src;
  out ||= src.slice();
  extra.sort((a, b) => num(a.seq) - num(b.seq));
  for (const c of extra) out.push(c.parse());
  return removing ? out.filter(x => !(x && x.id != null && dead.has(String(x.id)))) : out;
}

/* ---------- what stays in localStorage / the payload ---------- */
/** The rows of a moved kind that must stay where they are: not acked by the row store (acked(row) false), or without an id. */
const inTransit = (list, acked) => (Array.isArray(list) ? list : []).filter(x => !(x && x.id != null && acked(x)));
/** Rows to keep in a payload about to be uploaded: its own rows not acked by the cloud, plus local rows not acked by
 * the cloud (dirty) that it does not carry yet. Never adds a tombstoned id. */
function outboundRows(list, {cloudAcked, dirtyRows = [], gone = []}) {
  const dead = new Set((gone || []).map(String));
  const keep = inTransit(list, cloudAcked), have = new Set(keep.filter(x => x && x.id != null).map(x => String(x.id)));
  for (const r of dirtyRows) if (r && r.id != null && !have.has(String(r.id)) && !dead.has(String(r.id)) && !cloudAcked(r)) { keep.push(r); have.add(String(r.id)); }
  return keep;
}

/* ---------- stage (marker) ---------- */
const STATES = ['copy', 'moved'];
function markerOf(data, kind) { const m = isObj(data?.rowsMoved) ? data.rowsMoved[kind] : null; return isObj(m) && STATES.includes(m.state) ? m : null; }
const stageOf = (data, kind) => markerOf(data, kind)?.state === 'moved' ? 'moved' : 'copy';
const movedKinds = data => KINDS.filter(k => stageOf(data, k) === 'moved');
/** Per kind, the newer `at` wins (on a tie: the first argument, the device). Unknown kinds and fields are kept. */
function mergeMarkers(a, b) {
  if (!isObj(a) && !isObj(b)) return undefined;
  if (!isObj(a)) return b; if (!isObj(b)) return a;
  const out = {...b, ...a};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[k], y = b[k];
    if (isObj(x) && isObj(y)) out[k] = num(y.at) > num(x.at) ? y : x;
  }
  return out;
}
/** appFloor merged field by field: the higher level wins (a floor is only ever raised). Non-object floors: device wins. */
function mergeFloor(a, b) {
  if (!isObj(a) || !isObj(b)) return a !== undefined ? a : b;
  const out = {...b, ...a};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (k === 'mode') continue;
    const x = Number(a[k]), y = Number(b[k]);
    if (Number.isFinite(x) && Number.isFinite(y)) out[k] = Math.max(x, y);
  }
  return out;
}

/* ---------- check (stage 2) and finish (stage 3) ---------- */
/**
 * Where a kind stands, for #/storage. Inputs are summaries ({count, hash}): payload = what this device's record holds,
 * local = IndexedDB rows, cloud = vocal_rows (null: not read / no table). reports: other devices' last reports
 * [{device, name, hash, count, at}]. self: this device id.
 */
function check({stage = 'copy', payload, local, cloud, reports = [], self = '', cloudOn = false} = {}) {
  const reasons = [];
  const same = (x, y) => !!x && !!y && x.hash === y.hash && x.count === y.count;
  if (!cloudOn) reasons.push('server');
  if (stage === 'copy' && !same(payload, local)) reasons.push('local');
  if (cloudOn && !same(local, cloud)) reasons.push('cloud');
  const others = (reports || []).filter(r => r && r.device && r.device !== self).sort((x, y) => num(y.at) - num(x.at));
  const peer = others[0] || null;
  const peerSame = !!peer && !!local && peer.hash === local.hash && num(peer.count) === local.count;
  if (!peer) reasons.push('peer-missing'); else if (!peerSame) reasons.push('peer-differs');
  if (payload?.noId && stage === 'copy') reasons.push('no-id');
  return {green:!reasons.length, here:!reasons.some(r => r === 'local' || r === 'cloud' || r === 'server'), peer, peerSame, reasons};
}
/** Finish may run only when the check is green here, the app knows the rows level, nothing is waiting to reach the
 * server, and a backup is saved. */
function canFinish({check:c, level = 0, dirty = 0, backup = false, signedIn = false, stage = 'copy'} = {}) {
  const reasons = [];
  if (stage !== 'copy') reasons.push('stage');
  if (!signedIn) reasons.push('signed-out');
  if (!c?.green) reasons.push('check');
  if (level < ROWS_LEVEL) reasons.push('level');
  if (dirty > 0) reasons.push('dirty');
  if (!backup) reasons.push('backup');
  return {ok:!reasons.length, reasons};
}
/** The stage machine. events: finish, undo. Anything else leaves the state as it is. */
function transition(state, event) {
  if (state === 'copy' && event === 'finish') return 'moved';
  if (state === 'moved' && event === 'undo') return 'copy';
  return state;
}

/* ---------- dirty set and cursor ---------- */
/** dirty: {id: hash of the version waiting to be pushed}. After a push, an id leaves only if it still waits for that same version. */
function ackDirty(dirty, pushed) {
  const out = {...(dirty || {})};
  for (const [id, h] of Object.entries(pushed || {})) if (out[id] === h) delete out[id];
  return out;
}
/** The cursor after a pull page: the largest server updated_at seen (ISO). */
function nextCursor(cursor, rows) {
  let best = cursor ? Date.parse(cursor) || 0 : 0, text = cursor || null;
  for (const r of rows || []) { const t = Date.parse(r?.updated_at) || 0; if (t > best) { best = t; text = r.updated_at; } }
  return text;
}
/** Where a pull starts: OVERLAP_MS before the cursor (null: from the beginning). */
const pullFrom = (cursor, overlap = OVERLAP_MS) => cursor && Date.parse(cursor) ? new Date(Date.parse(cursor) - overlap).toISOString() : null;
const chunk = (list, n) => { const out = []; for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n)); return out; };

/* ---------- sizes ---------- */
const bytes = v => ((JSON.stringify(v) || '').length) * 2;
/** How big the tombstones are, per kind (ids in deleted[kind], times in deletedAt[kind]). Read only. */
function deletedSizes(data) {
  const out = [], d = isObj(data?.deleted) ? data.deleted : {}, t = isObj(data?.deletedAt) ? data.deletedAt : {};
  for (const k of new Set([...Object.keys(d), ...Object.keys(t)])) out.push({kind:k, ids:Array.isArray(d[k]) ? d[k].length : 0, listBytes:bytes(d[k] ?? null), timesBytes:t[k] === undefined ? 0 : bytes(t[k])});
  return out.sort((x, y) => (y.listBytes + y.timesBytes) - (x.listBytes + x.timesBytes));
}

return {KINDS, ENABLED, HOLD, holdable, holdSorted, LABEL, ROWS_LEVEL, REPORT_KIND, OVERLAP_MS, canon, hash, rowHash, live, summary, toServer, toServerDeleted, fromServer,
  applyServer, newer, combine, overlay, inTransit, outboundRows, markerOf, stageOf, movedKinds, mergeMarkers, mergeFloor, check, canFinish, transition,
  ackDirty, nextCursor, pullFrom, chunk, bytes, deletedSizes};
});
