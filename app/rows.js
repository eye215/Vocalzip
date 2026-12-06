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
 * IndexedDB: then everything stays exactly as it was. */
(() => {
'use strict';
const R = window.VzipRowsModel, S = window.VzipRowStore;
const storage = window.VzipAccountScope?.storage || window.localStorage;
const KEY = 'vocal-zip_mvp_v1';
const off = !!window.VZIP_DEMO || !R || !S || !window.indexedDB;
const kinds = off ? [] : R.ENABLED.slice();
const cache = {}, ack = {}, dirty = {}, cursor = {};
for (const k of kinds) { cache[k] = new Map(); ack[k] = {}; dirty[k] = {}; cursor[k] = null; }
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
  return data;
}
/** Is this exact row held by IndexedDB? (text first; the same record in another key order counts too) */
function held(kind, row, text) {
  const rec = row && row.id != null ? cache[kind]?.get(String(row.id)) : null;
  if (!rec || rec.deleted) return false;
  if (rec.text === text) return true;
  try { return rec.hash === R.rowHash(row); } catch { return false; }
}
function stored(data, kind, list, texts) {
  if (off || !kinds.includes(kind) || R.stageOf(data, kind) !== 'moved' || !hydrated) return texts;
  const out = [];
  for (let i = 0; i < texts.length; i++) if (!held(kind, list[i], texts[i])) out.push(texts[i]);
  return out;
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
async function save(kind, items, source) {
  if (!items.length) return [];
  const written = await S.put(kind, items, {source});
  for (const rec of written) {
    cache[kind].set(rec.id, rec);
    if (source === 'server') { ack[kind][rec.id] = rec.hash; delete dirty[kind][rec.id]; } else dirty[kind][rec.id] = rec.hash;
  }
  return written;
}
/** After a save (or a cloud merge): what changed goes to IndexedDB; then a moved kind's stored text drops what is held. */
function observe(data, textsByKind) {
  if (off || !hydrated || !data) return Promise.resolve();
  const plan = kinds.map(k => [k, changes(data, k, textsByKind?.get?.(k) && Array.isArray(data[k]) && textsByKind.get(k).length === data[k].length ? textsByKind.get(k) : null)]).filter(([, items]) => items.length);
  // A moved kind whose stored text still holds rows IndexedDB has (the marker came with a cloud merge, or an app that did
  // not know the move sent them again): drop them from the stored text.
  if (!plan.length) return kinds.some(k => R.stageOf(data, k) === 'moved') ? queue(async () => { compact(); }) : Promise.resolve();
  return queue(async () => {
    let wrote = 0;
    for (const [k, items] of plan) wrote += (await save(k, items, 'local')).length;
    if (wrote) { compact(); window.dispatchEvent(new Event('vzip:rows-dirty')); emit(); }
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
    const keep = data[k].filter(x => !held(k, x, JSON.stringify(x) ?? 'null'));
    removed += data[k].length - keep.length; data[k] = keep;
  }
  if (removed) { try { storage.setItem(KEY, JSON.stringify(data)); } catch { return 0; } }
  return removed;
}

/* ---------- start ---------- */
async function hydrate() {
  for (const k of kinds) {
    const got = await S.load(k), m = new Map();
    for (const rec of got.rows) m.set(rec.id, rec);
    cache[k] = m; ack[k] = got.ack || {}; dirty[k] = got.dirty || {}; cursor[k] = got.cursor || null;
  }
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

window.VzipRows = {kinds, off, get hydrated() { return hydrated; }, ready, waitFirst, compose, stored, afterWrite, observe, compact, outbound,
  pending, applyServer, afterPush, setCursor, cursorOf:k => cursor[k], ackOf:k => ack[k], status, localSummary, backup, deviceId, settled,
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }};
})();
