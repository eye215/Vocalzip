/* VOCAL.zip — 앱 기록 줄이기: where a kind's rows are kept on this device. Rules: app/rows-model.js. IndexedDB:
 * app/row-store.js. Cloud: sync/row-sync.js. Screen: app/rows-move.js (#/storage).
 *
 * app/core.js keeps the whole record in memory (VZ.db) exactly as before and asks this file three things:
 *   compose(data)        on every read of the stored text: the kind's in-memory list = the stored list joined with the
 *                        row store (moved: the row store is the list; copy: only newer rows / rows only the store has,
 *                        and its tombstones, are added — what the next cloud merge would bring anyway).
 *   stored(data, k, …)   while writing: which rows of a moved kind stay in the stored text (those IndexedDB does not hold
 *                        in that exact version yet, and rows without an id). In the copy stage: all of them.
 *   afterWrite(data)     after a save: changed rows and new tombstones go to IndexedDB (and wait to be pushed).
 * Nothing leaves the stored text before IndexedDB has confirmed it (the stored text is the write-ahead copy), and nothing
 * leaves the cloud payload before vocal_rows holds it (outbound, used by cloud-sync.js). Off in 체험 모드 and without
 * IndexedDB: then everything stays exactly as it was.
 *
 * 이 기기 기록 공간 줄이기 (2026-12-30, HOLD kinds: the ink rows of scoreAnnotations — rows-model.js holdable). The record
 * lives in localStorage, about 5MB on iPhone/iPad Safari, and one handwritten stroke is about 2.5KB of it: a few
 * thousand strokes filled it and nothing could be saved any more. For these rows only where THIS DEVICE keeps them
 * changes; the cloud payload keeps every one of them and no stage or server table is involved:
 *   · every ink row is copied to IndexedDB as it is written (source 'hold');
 *   · a row leaves the stored text only when IndexedDB holds that exact version AND the cloud payload was seen to hold
 *     it (cloudHas: the payload just read from the cloud, and the one just written to it). So a row that is not in
 *     localStorage is always in two other places; one that has not reached the cloud yet stays in localStorage;
 *   · rows the cloud brings go straight to IndexedDB (they never pass through localStorage);
 *   · compose / held join them back in, so VZ.db and cloud-sync.js see the whole list as before.
 * Needs the account boundary (the row store is then one database per account). VZIP_ROWS_HOLD_ENABLED = false
 * (account-config.js) stops rows leaving the text; what already left is still joined in. Off with the revision bridge. */
(() => {
'use strict';
const R = window.VzipRowsModel, S = window.VzipRowStore;
const storage = window.VzipAccountScope?.storage || window.localStorage;
const KEY = 'vocal-zip_mvp_v1';
const off = !!window.VZIP_DEMO || !R || !S || !window.indexedDB;
const kinds = off ? [] : R.ENABLED.slice();
/* HOLD kinds are read whenever they may have rows in IndexedDB; rows leave the text (and are copied in) only while on. */
const holds = off || !window.VzipAccountScope ? [] : (R.HOLD || []).filter(k => !kinds.includes(k));
const holdOn = holds.length > 0 && window.VZIP_ROWS_HOLD_ENABLED !== false && window.VZIP_SNAPSHOT_REVISION_ENABLED !== true;
const HOLD_MARK = 'vzip_rows_hold_v1'; // '1' once a row has left the stored text: the first screen then waits for IndexedDB
const cache = {}, ack = {}, dirty = {}, cursor = {};
for (const k of [...kinds, ...holds]) { cache[k] = new Map(); ack[k] = {}; dirty[k] = {}; cursor[k] = null; }
let hydrated = false, failed = null, lastError = null;
const num = v => Number(v) || 0;
const parseRec = rec => JSON.parse(rec.text);
const listeners = new Set();
const emit = () => { for (const fn of listeners) { try { fn(); } catch { /* a screen's own problem */ } } };

/* ---------- reading ---------- */
function compose(data) {
  if (off || !hydrated || !data || typeof data !== 'object') return data;
  for (const k of kinds) {
    const m = cache[k]; if (!m.size) continue;
    const gone = Array.isArray(data.deleted?.[k]) ? data.deleted[k] : [];
    if (R.stageOf(data, k) === 'moved') {
      const dead = [...gone], rows = [];
      for (const rec of m.values()) { if (rec.deleted) dead.push(rec.id); else rows.push({row:parseRec(rec), seq:rec.seq}); }
      data[k] = R.combine(rows, data[k], dead);
    } else {
      const view = new Map(); for (const [id, rec] of m) view.set(id, {deleted:rec.deleted, version:rec.version, seq:rec.seq, parse:() => parseRec(rec)});
      data[k] = R.overlay(data[k], view, gone);
    }
  }
  return held(data);
}
/** The HOLD kinds joined in: the stored list as it is, then the rows only IndexedDB has (they left the text), in the
 * order they were saved. A row still in the text is the one used. Tombstoned ids (the record's own list) are left out. */
function held(data) {
  if (!holds.length || !hydrated || !data || typeof data !== 'object') return data;
  for (const k of holds) {
    const m = cache[k]; if (!m.size) continue;
    const src = Array.isArray(data[k]) ? data[k] : [], have = new Set(), extra = [];
    for (const x of src) if (x && x.id != null) have.add(String(x.id));
    const dead = new Set((Array.isArray(data.deleted?.[k]) ? data.deleted[k] : []).map(String));
    for (const rec of m.values()) if (!rec.deleted && !have.has(rec.id) && !dead.has(rec.id)) extra.push(rec);
    if (!extra.length) continue;
    extra.sort((a, b) => num(a.seq) - num(b.seq));
    data[k] = src.concat(extra.map(parseRec));
  }
  return data;
}
/** May this row be left out of the stored text? Only an ink row whose exact version IndexedDB holds and the cloud
 * payload was seen to hold. */
function leaves(kind, row, text) {
  if (!holdOn || !row || row.id == null) return false;
  const rec = cache[kind].get(String(row.id));
  if (!rec || rec.deleted || rec.cloud !== rec.hash || rec.version !== num(row.updatedAt) || !R.holdable(kind, row)) return false;
  if (rec.text === (text ?? JSON.stringify(row))) return true;
  try { return rec.hash === R.rowHash(row); } catch { return false; }
}
let marked = false;
/** Written before the first text without a held row is. */
function mark() { if (marked) return; try { if (storage.getItem(HOLD_MARK) !== '1') storage.setItem(HOLD_MARK, '1'); marked = true; } catch { /* full: tried again with the next row */ } }
const without = (kind, list) => { const keep = list.filter(x => !leaves(kind, x)); if (keep.length !== list.length) mark(); return keep; };
/** Is this exact row held by IndexedDB? (text first; the same record in another key order counts too) */
function has(kind, row, text) {
  const rec = row && row.id != null ? cache[kind]?.get(String(row.id)) : null;
  if (!rec || rec.deleted) return false;
  if (rec.text === text) return true;
  try { return rec.hash === R.rowHash(row); } catch { return false; }
}
function stored(data, kind, list, texts) {
  if (off || !hydrated) return texts;
  if (holds.includes(kind)) {
    if (!holdOn) return texts;
    let out = null;
    for (let i = 0; i < texts.length; i++) { if (leaves(kind, list[i], texts[i])) out ||= texts.slice(0, i); else if (out) out.push(texts[i]); }
    if (out) mark();
    return out || texts;
  }
  if (!kinds.includes(kind) || R.stageOf(data, kind) !== 'moved') return texts;
  const out = [];
  for (let i = 0; i < texts.length; i++) if (!has(kind, list[i], texts[i])) out.push(texts[i]);
  return out;
}
/** The text to store for a record that did not come through VZ.change (a cloud merge, cloud-sync.js).
 * adopt: the record is the cloud's copy taken as it is (this device had nothing unsent) — see forget. */
function text(data, {adopt = false} = {}) {
  if (!holds.length || !hydrated || !data || typeof data !== 'object') return JSON.stringify(data);
  let out = data;
  for (const k of holds) {
    const list = Array.isArray(data[k]) ? data[k] : [];
    if (adopt) forget(k, list, data.deleted?.[k]);
    if (!holdOn || !list.length) continue;
    const keep = without(k, list); if (keep.length !== list.length) out = {...out, [k]:keep};
  }
  return JSON.stringify(out);
}
/** The device takes the cloud's copy as it is when it has nothing unsent: a row that copy does not have is then gone from
 * the record here too, tombstone or not (the cloud copy was put back to an earlier one). For rows kept in IndexedDB that
 * has to be said — otherwise held() would join them back in for ever: they become tombstones in IndexedDB (their content
 * is dropped, and that id stays in the stored text if it ever returns). cloud-sync.js keeps the record as it was before
 * this, as before every merge that changes it (동기화 전 사본, app/device-store.js). A merge never comes here with a row
 * missing: it keeps every row either side has. */
function forget(kind, list, gone) {
  const m = cache[kind]; if (!m.size) return;
  const ids = new Set(); for (const x of list) if (x && x.id != null) ids.add(String(x.id));
  const dead = new Set((Array.isArray(gone) ? gone : []).map(String)), drop = [];
  for (const [id, rec] of m) if (!rec.deleted && !ids.has(id) && !dead.has(id)) drop.push(id);
  if (!drop.length) return;
  for (const id of drop) m.set(id, {...m.get(id), deleted:true, text:null, hash:'deleted', cloud:undefined});
  queue(() => save(kind, drop.map(id => ({id, deleted:true})), 'hold'));
}

/* ---------- writing to IndexedDB ---------- */
let chain = Promise.resolve();
const queue = fn => { const run = chain.then(fn); chain = run.catch(e => { lastError = e; console.warn('rows: ' + (e?.message || e)); }); return run; };
/** Rows of `data` this store does not hold yet (newer or new), and tombstones it has not recorded. */
function changes(data, kind, texts) {
  const list = Array.isArray(data?.[kind]) ? data[kind] : [], m = cache[kind], best = new Map(), items = [];
  list.forEach((x, i) => { if (!x || x.id == null) return; const id = String(x.id), b = best.get(id); if (!b || num(x.updatedAt) >= num(b.x.updatedAt)) best.set(id, {x, i}); });
  const times = data?.deletedAt?.[kind] && typeof data.deletedAt[kind] === 'object' ? data.deletedAt[kind] : {};
  const dead = new Set((Array.isArray(data?.deleted?.[kind]) ? data.deleted[kind] : []).map(String));
  for (const [id, {x, i}] of best) {
    if (dead.has(id)) continue;
    const t = texts?.[i] ?? JSON.stringify(x), rec = m.get(id);
    if (rec && (rec.deleted || rec.text === t || num(x.updatedAt) < rec.version)) continue;
    if (rec && num(x.updatedAt) === rec.version && rec.hash === R.rowHash(x)) continue;
    items.push({id, row:JSON.parse(t), text:t});
  }
  for (const id of dead) {
    if (m.get(id)?.deleted) continue;
    const t = times[id];
    items.push({id, deleted:true, ...(t && typeof t === 'object' ? {deletedAt:{at:num(t.at), seen:num(t.seen)}} : {})});
  }
  return items;
}
/** HOLD rows are joined from their text: the record itself is not kept in memory a second time. */
const lite = rec => { const {row, ...rest} = rec; return rest; };
async function save(kind, items, source) {
  if (!items.length) return [];
  const written = await S.put(kind, items, {source});
  for (const rec of written) {
    if (source === 'hold' || source === 'cloud') { cache[kind].set(rec.id, lite(rec)); continue; }
    cache[kind].set(rec.id, rec);
    if (source === 'server') { ack[kind][rec.id] = rec.hash; delete dirty[kind][rec.id]; } else dirty[kind][rec.id] = rec.hash;
  }
  return written;
}
/** Ink rows of `data` IndexedDB does not hold in that version, and held rows the record has since tombstoned (their
 * content is dropped from IndexedDB; ids it never held get no record). */
function holdChanges(data, kind, texts) {
  const list = Array.isArray(data?.[kind]) ? data[kind] : [], m = cache[kind], items = [];
  const dead = new Set((Array.isArray(data?.deleted?.[kind]) ? data.deleted[kind] : []).map(String));
  for (let i = 0; i < list.length; i++) {
    const x = list[i]; if (!R.holdable(kind, x)) continue;
    const id = String(x.id); if (dead.has(id)) continue;
    const rec = m.get(id);
    if (rec && (rec.deleted || num(x.updatedAt) < rec.version)) continue;
    const t = texts?.[i] ?? JSON.stringify(x);
    if (rec && (rec.text === t || (num(x.updatedAt) === rec.version && rec.hash === R.rowHash(x)))) continue;
    items.push({id, row:JSON.parse(t), text:t});
  }
  if (dead.size) for (const [id, rec] of m) if (!rec.deleted && dead.has(id)) items.push({id, deleted:true});
  return items;
}
/** After a save (or a cloud merge): what changed goes to IndexedDB; then a moved kind's stored text drops what is held. */
function observe(data, textsByKind) {
  if (off || !hydrated || !data) return Promise.resolve();
  const textsOf = k => textsByKind?.get?.(k) && Array.isArray(data[k]) && textsByKind.get(k).length === data[k].length ? textsByKind.get(k) : null;
  const plan = kinds.map(k => [k, changes(data, k, textsOf(k))]).filter(([, items]) => items.length);
  const holdPlan = holdOn ? holds.map(k => [k, holdChanges(data, k, textsOf(k))]).filter(([, items]) => items.length) : [];
  // A moved kind whose stored text still holds rows IndexedDB has (the marker came with a cloud merge, or an app that did
  // not know the move sent them again): drop them from the stored text.
  // (An ink row leaves the text when the cloud is seen to hold it — cloudHas — or with the next save: nothing to do here.)
  if (!plan.length && !holdPlan.length) return kinds.some(k => R.stageOf(data, k) === 'moved') ? queue(async () => { compact(); }) : Promise.resolve();
  return queue(async () => {
    let wrote = 0, kept = 0;
    for (const [k, items] of plan) wrote += (await save(k, items, 'local')).length;
    for (const [k, items] of holdPlan) kept += (await save(k, items, 'hold')).length;
    if (wrote) { compact(); window.dispatchEvent(new Event('vzip:rows-dirty')); }
    if (wrote || kept) emit();
  });
}
const afterWrite = (data, texts) => { observe(data, texts); };
/** Drop from the stored text the rows of moved kinds that IndexedDB now holds. Only ever removes held rows; no event. */
function compact() {
  if (off || !hydrated) return 0;
  let text = null; try { text = storage.getItem(KEY); } catch { return 0; }
  if (!text) return 0;
  let data; try { data = JSON.parse(text); } catch { return 0; }
  let removed = 0;
  for (const k of kinds) {
    if (R.stageOf(data, k) !== 'moved' || !Array.isArray(data[k])) continue;
    const keep = data[k].filter(x => !has(k, x, JSON.stringify(x) ?? 'null'));
    removed += data[k].length - keep.length; data[k] = keep;
  }
  if (holdOn) for (const k of holds) {
    if (!Array.isArray(data[k])) continue;
    const keep = without(k, data[k]);
    removed += data[k].length - keep.length; data[k] = keep;
  }
  if (removed) { try { storage.setItem(KEY, JSON.stringify(data)); } catch { return 0; } }
  return removed;
}

/* ---------- HOLD kinds and the cloud payload ---------- */
/**
 * `payload` is in the cloud (vocal_data.payload as just read, or as just written): its ink rows are copied to IndexedDB
 * when it does not hold them (or holds an older version), and marked as held by the cloud. Rows the stored text has in
 * that same version then leave it. Rows tombstoned here or there are skipped. Resolves with how many rows IndexedDB
 * gained or took in a newer version — the in-memory record has to be read again then (VZ.rowsRecompose).
 */
function cloudHas(payload) {
  if (!holdOn || !payload || typeof payload !== 'object') return Promise.resolve(0);
  return ready.then(ok => !ok || !hydrated ? 0 : queue(async () => {
    const local = payloadOf(); let fresh = 0, any = 0;
    for (const k of holds) {
      if (!Array.isArray(payload[k]) || !payload[k].length) continue;
      const gone = [...(Array.isArray(payload.deleted?.[k]) ? payload.deleted[k] : []), ...(Array.isArray(local?.deleted?.[k]) ? local.deleted[k] : [])];
      const m = cache[k], items = [], was = new Map();
      for (const [id, x] of R.live(payload[k], gone)) {
        if (!R.holdable(k, x)) continue;
        const rec = m.get(id);
        if (rec && (rec.deleted || num(x.updatedAt) < rec.version || (rec.cloud === rec.hash && rec.version === num(x.updatedAt)))) continue;
        was.set(id, rec?.hash); items.push({id, row:x});
      }
      const written = await save(k, items, 'cloud');
      any += written.length; for (const rec of written) if (was.get(rec.id) !== rec.hash) fresh++;
    }
    if (any) { compact(); emit(); }
    return fresh;
  }));
}
/** Another tab wrote the record (it may have copied rows to IndexedDB and left them out of the text): read the HOLD
 * rows again, then the record. */
let refreshing = null, refreshTimer = null;
function refresh() {
  if (!holds.length || !hydrated) return Promise.resolve();
  return refreshing ||= queue(async () => {
    for (const k of holds) { const got = await S.load(k), m = new Map(); for (const rec of got.rows) m.set(rec.id, lite(rec)); cache[k] = m; }
  }).then(() => { window.VZ?.rowsRecompose?.(); emit(); }, e => { lastError = e; }).finally(() => { refreshing = null; });
}
if (holds.length) window.addEventListener('storage', e => {
  if (e.key !== (window.VzipAccountScope?.key(KEY) || KEY)) return;
  clearTimeout(refreshTimer); refreshTimer = setTimeout(refresh, 250);
});
/** For #/storage: how many ink rows are out of the stored text, and how many still wait for the cloud. */
function holdStatus() {
  const stored = payloadOf(), out = {on:holdOn, hydrated, failed:failed ? String(failed.message || failed) : '', kinds:[]};
  for (const k of holds) {
    const inText = new Set((Array.isArray(stored?.[k]) ? stored[k] : []).filter(x => x && x.id != null).map(x => String(x.id)));
    const dead = new Set((Array.isArray(stored?.deleted?.[k]) ? stored.deleted[k] : []).map(String));
    let away = 0, bytes = 0, waiting = 0;
    for (const rec of cache[k].values()) {
      if (rec.deleted || dead.has(rec.id)) continue;
      if (!inText.has(rec.id)) { away++; bytes += (rec.text || '').length * 2; } else if (rec.cloud !== rec.hash) waiting++;
    }
    out.kinds.push({kind:k, away, bytes, waiting});
  }
  return out;
}

/* ---------- start ---------- */
async function hydrate() {
  for (const k of kinds) {
    const got = await S.load(k), m = new Map();
    for (const rec of got.rows) m.set(rec.id, rec);
    cache[k] = m; ack[k] = got.ack || {}; dirty[k] = got.dirty || {}; cursor[k] = got.cursor || null;
  }
  for (const k of holds) { const got = await S.load(k), m = new Map(); for (const rec of got.rows) m.set(rec.id, lite(rec)); cache[k] = m; }
  hydrated = true;
}
const ready = off ? Promise.resolve(false) : hydrate().then(() => true, e => { failed = e; console.warn('rows: ' + (e?.message || e)); return false; });
ready.then(ok => {
  if (!ok) return;
  // The in-memory record is read again with the row store joined, then what it holds is copied in (first run: every row).
  window.VZ?.rowsRecompose?.();
  if (window.VZ?.db) observe(window.VZ.db);
  emit();
});
/** True when the stored record says a kind lives in rows: the first screen waits for the row store then. */
function waitFirst() {
  if (off || hydrated) return null;
  // Ink rows that left the stored text are only in IndexedDB on this device: the scores wait for them too.
  try { if (holds.length && storage.getItem(HOLD_MARK) === '1') return ready; } catch { /* unreadable: decided by the record below */ }
  try { const d = JSON.parse(storage.getItem(KEY) || 'null'); if (!d || !kinds.some(k => R.stageOf(d, k) === 'moved')) return null; } catch { return null; }
  return ready;
}

/* ---------- cloud payload ---------- */
/** The payload to upload: a moved kind keeps only rows vocal_rows does not hold yet (its own, and dirty local ones). */
function outbound(payload) {
  if (off || !hydrated || !payload || typeof payload !== 'object') return payload;
  let out = payload;
  for (const k of kinds) {
    if (R.stageOf(payload, k) !== 'moved' || !Array.isArray(payload[k])) continue;
    const a = ack[k], dirtyRows = [];
    for (const id of Object.keys(dirty[k])) { const rec = cache[k].get(id); if (rec && !rec.deleted) dirtyRows.push(parseRec(rec)); }
    const rows = R.outboundRows(payload[k], {cloudAcked:row => { try { return a[String(row.id)] === R.rowHash(row); } catch { return false; } }, dirtyRows, gone:payload.deleted?.[k] || []});
    if (rows.length !== payload[k].length || rows.some((r, i) => r !== payload[k][i])) out = {...out, [k]:rows};
  }
  return out;
}

/* ---------- for sync/row-sync.js ---------- */
const pending = kind => { const out = []; for (const id of Object.keys(dirty[kind] || {})) { const rec = cache[kind].get(id); if (rec) out.push(rec); } return out; };
async function applyServer(kind, serverRows) {
  const items = [];
  for (const s of serverRows) { const r = R.fromServer(s); if (!r) continue; items.push(r.deleted ? {id:r.id, deleted:true, ...(r.deletedAt ? {deletedAt:r.deletedAt} : {})} : {id:r.id, row:r.row}); }
  const written = await queue(() => save(kind, items, 'server'));
  if (written.length) { window.VZ?.rowsRecompose?.(); emit(); }
  return written.length;
}
async function afterPush(kind, sent, applied) {
  return queue(async () => {
    const got = await S.pushed(kind, sent, applied);
    dirty[kind] = got.dirty; ack[kind] = got.ack; emit();
  });
}
async function setCursor(kind, value) { cursor[kind] = value; await S.setMeta('cursor:' + kind, value); }

/* ---------- status, backup ---------- */
function payloadOf() { try { return JSON.parse(storage.getItem(KEY) || 'null'); } catch { return null; } }
function localSummary(kind) {
  const rows = [], gone = [];
  for (const rec of cache[kind]?.values() || []) { if (rec.deleted) gone.push(rec.id); else rows.push(parseRec(rec)); }
  return R.summary(rows, gone);
}
function status(kind) {
  const stored = payloadOf();
  return {kind, on:!off && kinds.includes(kind), hydrated, failed:failed ? String(failed.message || failed) : '', stage:R.stageOf(window.VZ?.db || stored, kind),
    payload:stored ? R.summary(stored[kind], stored.deleted?.[kind]) : null, memory:window.VZ?.db ? R.summary(window.VZ.db[kind], window.VZ.db.deleted?.[kind]) : null,
    local:hydrated ? localSummary(kind) : null, dirty:Object.keys(dirty[kind] || {}).length, cursor:cursor[kind], lastError:lastError ? String(lastError.message || lastError) : ''};
}
/** A full copy of the kind's rows as this device's record holds them now (whole records, tombstones beside). */
async function backup(kind) {
  const db = window.VZ?.db; if (!db) throw Error('기록을 아직 불러오지 못했어요.');
  const rows = Array.isArray(db[kind]) ? db[kind] : [];
  const text = JSON.stringify({app:'VOCAL.zip', kind, at:new Date().toISOString(), rows, deleted:db.deleted?.[kind] || [], deletedAt:db.deletedAt?.[kind] || {}});
  const id = await S.saveBackup({kind, text, count:rows.length});
  return {id, text, count:rows.length};
}
function deviceId() {
  try { const f = window.VZ?.recordHandoff?.deviceId; if (f) return f(); } catch { /* fall through */ }
  try { let id = window.localStorage.getItem('vzip_device_id'); if (!id) { id = (crypto.randomUUID?.() || String(Date.now()) + Math.random().toString(16).slice(2)); window.localStorage.setItem('vzip_device_id', id); } return id; } catch { return 'device'; }
}
/** Wait until IndexedDB has every write queued so far. */
const settled = () => chain.then(() => undefined);

window.VzipRows = {kinds, holds, storedKinds:[...kinds, ...holds], holdOn, off, get hydrated() { return hydrated; }, ready, waitFirst, compose, held, text, cloudHas, refresh, holdStatus,
  same:(a, b, eq) => eq(a, b) || (holds.length > 0 && eq(R.holdSorted(a), R.holdSorted(b))), stored, afterWrite, observe, compact, outbound,
  pending, applyServer, afterPush, setCursor, cursorOf:k => cursor[k], ackOf:k => ack[k], status, localSummary, backup, deviceId, settled,
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }};
})();
