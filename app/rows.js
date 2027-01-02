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
 * 기기 보관 (2027-01-02, R.LOCAL): the record text in localStorage reached the browser's limit (about 5MB) and no save went
 * through. For the kinds in R.LOCAL this device keeps the rows in the row store and leaves them out of the stored text as
 * soon as IndexedDB holds that exact version — the same write-ahead rule as a moved kind, but with no owner step and
 * nothing different in the cloud: cloud-sync.js reads the device record with these rows joined (joined), writes a merge
 * back without the rows held here (localText) and puts large incoming rows into the row store first (absorb). These
 * kinds are never pushed to vocal_rows. The in-memory list is always the row store joined with the stored text (one row
 * per id, tombstones applied), so a text written by anything that did not know — an older tab, a merge — only adds.
 * window.VZIP_ROWS_SPILL === false: rows are still read from the row store, and every save writes them all back to the text. */
(() => {
'use strict';
const R = window.VzipRowsModel, S = window.VzipRowStore;
const storage = window.VzipAccountScope?.storage || window.localStorage;
const KEY = 'vocal-zip_mvp_v1';
const off = !!window.VZIP_DEMO || !R || !S || !window.indexedDB;
const kinds = off ? [] : R.ENABLED.slice();
/** 기기 보관: kinds kept in this device's row store only (never in `kinds`' cloud steps unless also enabled there). */
const local = off ? [] : (R.LOCAL || []).slice();
const all = [...new Set([...kinds, ...local])];
const spillOn = local.length > 0 && window.VZIP_ROWS_SPILL !== false;
/** Set (in this account's storage) once the stored text may lack rows kept here: the first screen then waits for the row store. */
const SPILL_FLAG = 'vzip_rows_spill_v1';
const cache = {}, ack = {}, dirty = {}, cursor = {};
for (const k of all) { cache[k] = new Map(); ack[k] = {}; dirty[k] = {}; cursor[k] = null; }
/** Is the in-memory list of this kind the row store joined with the stored text? (moved in the cloud, or kept on this device) */
const joinedKind = (data, k) => local.includes(k) || R.stageOf(data, k) === 'moved';
/** May rows of this kind that IndexedDB holds leave the stored text? */
const leaves = (data, k) => (spillOn && local.includes(k)) || (kinds.includes(k) && R.stageOf(data, k) === 'moved');
let hydrated = false, failed = null, lastError = null;
const num = v => Number(v) || 0;
const parseRec = rec => JSON.parse(rec.text);
const listeners = new Set();
const emit = () => { for (const fn of listeners) { try { fn(); } catch { /* a screen's own problem */ } } };

/* ---------- reading ---------- */
function compose(data) {
  if (off || !hydrated || !data || typeof data !== 'object') return data;
  for (const k of all) {
    const m = cache[k]; if (!m.size) continue;
    const gone = Array.isArray(data.deleted?.[k]) ? data.deleted[k] : [];
    if (joinedKind(data, k)) {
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
  if (off || !all.includes(kind) || !leaves(data, kind) || !hydrated) return texts;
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
  const plan = all.map(k => [k, changes(data, k, textsByKind?.get?.(k) && Array.isArray(data[k]) && textsByKind.get(k).length === data[k].length ? textsByKind.get(k) : null)]).filter(([, items]) => items.length);
  // A moved kind whose stored text still holds rows IndexedDB has (the marker came with a cloud merge, or an app that did
  // not know the move sent them again): drop them from the stored text.
  if (!plan.length) return all.some(k => leaves(data, k)) ? queue(async () => { compact(); }) : Promise.resolve();
  return queue(async () => {
    let wrote = 0, cloud = 0;
    for (const [k, items] of plan) { const n = (await save(k, items, 'local')).length; wrote += n; if (kinds.includes(k)) cloud += n; }
    // Also when nothing was written: the rows may already be held (absorb) and only have to leave the stored text.
    compact();
    if (cloud) window.dispatchEvent(new Event('vzip:rows-dirty'));
    if (wrote) emit();
  });
}
const afterWrite = (data, texts) => { observe(data, texts); };
/** Drop from the stored text the rows of moved kinds that IndexedDB now holds. Only ever removes held rows; no event. */
function compact() {
  if (off || !hydrated) return 0;
  let text = null; try { text = storage.getItem(KEY); } catch { return 0; }
  if (!text) return 0;
  let data; try { data = JSON.parse(text); } catch { return 0; }
  let removed = 0, spilled = false;
  for (const k of all) {
    if (!leaves(data, k) || !Array.isArray(data[k])) continue;
    const keep = data[k].filter(x => !held(k, x, JSON.stringify(x) ?? 'null'));
    if (keep.length !== data[k].length && local.includes(k)) spilled = true;
    removed += data[k].length - keep.length; data[k] = keep;
  }
  if (removed) {
    // The flag first; when the storage is too full even for that, right after the smaller text has made room.
    const flagged = !spilled || markSpill();
    try { storage.setItem(KEY, JSON.stringify(data)); } catch { return 0; }
    if (!flagged) markSpill();
  }
  return removed;
}

function markSpill() { try { if (storage.getItem(SPILL_FLAG) !== '1') storage.setItem(SPILL_FLAG, '1'); return true; } catch { return false; } }
const spillMarked = () => { try { return storage.getItem(SPILL_FLAG) === '1'; } catch { return false; } };

/* ---------- 기기 보관: for cloud-sync.js ---------- */
/** The device record as the app holds it: the rows of R.LOCAL kinds kept in the row store joined in. A new object when
 * anything is joined; the same one otherwise (also before the row store is read: then the text is all there is). */
function joined(data) {
  if (off || !hydrated || !data || typeof data !== 'object') return data;
  let out = data;
  for (const k of local) {
    const m = cache[k]; if (!m.size) continue;
    const dead = Array.isArray(data.deleted?.[k]) ? data.deleted[k].slice() : [], rows = [];
    for (const rec of m.values()) { if (rec.deleted) dead.push(rec.id); else rows.push({row:parseRec(rec), seq:rec.seq}); }
    if (out === data) out = {...data};
    out[k] = R.combine(rows, data[k], dead);
  }
  return out;
}
/** The text to store for a whole record (a cloud merge): rows of R.LOCAL kinds that IndexedDB holds in that exact version
 * are left out; everything else is JSON.stringify(data). */
function localText(data) {
  if (off || !hydrated || !spillOn || !data || typeof data !== 'object') return JSON.stringify(data);
  let out = data, spilled = false;
  for (const k of local) {
    if (!Array.isArray(data[k]) || !data[k].length) continue;
    const keep = data[k].filter(x => !held(k, x, JSON.stringify(x) ?? 'null'));
    if (keep.length === data[k].length) continue;
    if (out === data) out = {...data};
    out[k] = keep; spilled = true;
  }
  if (spilled) markSpill();
  return JSON.stringify(out);
}
/** Before a record from the server is merged into the device record: its rows of R.LOCAL kinds go to the row store, so
 * the merged text does not have to carry them (a new device could not store a large record at all). Rows this device
 * deleted are skipped; an older version never replaces a newer one (app/row-store.js). Never throws. */
function absorb(data) {
  if (off || !hydrated || !spillOn || !data || typeof data !== 'object') return Promise.resolve(0);
  let mine = null; try { mine = JSON.parse(storage.getItem(KEY) || 'null'); } catch { mine = null; }
  const plan = [];
  for (const k of local) {
    if (!Array.isArray(data[k]) || !data[k].length) continue;
    const dead = new Set([...(Array.isArray(data.deleted?.[k]) ? data.deleted[k] : []), ...(Array.isArray(mine?.deleted?.[k]) ? mine.deleted[k] : [])].map(String));
    // Only rows newer than what the device record holds in its text: those are decided by the merge itself.
    const here = R.live(mine?.[k], []), items = [];
    for (const [id, x] of R.live(data[k], [...dead])) {
      const rec = cache[k].get(id), own = here.get(id);
      if (rec && (rec.deleted || num(x.updatedAt) <= rec.version)) continue;
      if (own && num(own.updatedAt) >= num(x.updatedAt)) continue;
      items.push({id, row:x});
    }
    if (items.length) plan.push([k, items]);
  }
  if (!plan.length) return Promise.resolve(0);
  return queue(async () => {
    let n = 0; for (const [k, items] of plan) n += (await save(k, items, 'local')).length;
    // What was taken in is shown now; the merge that follows finds it already there.
    if (n) { window.VZ?.rowsRecompose?.(); emit(); }
    return n;
  }).catch(() => 0);
}

/* ---------- start ---------- */
async function hydrate() {
  for (const k of all) {
    const got = await S.load(k), m = new Map();
    for (const rec of got.rows) m.set(rec.id, rec);
    cache[k] = m; ack[k] = got.ack || {}; dirty[k] = got.dirty || {}; cursor[k] = got.cursor || null;
  }
  hydrated = true;
}
const ready = off ? Promise.resolve(false) : hydrate().then(() => true, e => { failed = e; console.warn('rows: ' + (e?.message || e)); return false; });
ready.then(ok => {
  if (!ok) {
    // The stored text may lack rows kept in the row store, and it could not be read: say so (nothing is deleted or sent).
    if (local.length && spillMarked()) {
      const say = () => { try { window.VZ?.toast?.('이 기기의 기록 저장소를 열지 못해 악보 필기·리포트 일부가 잠시 안 보일 수 있어요. 앱을 닫았다가 다시 열어 주세요. 기록은 지워지지 않았어요.', 'error'); } catch { /* no screen */ } };
      // Once the first screen is up (the boot cover is gone), or after 15 seconds at the latest.
      let tries = 0; const timer = setInterval(() => { if (++tries < 50 && (!window.VZ?.toast || document.getElementById('vzip-boot-cover'))) return; clearInterval(timer); say(); }, 300);
    }
    return;
  }
  // The in-memory record is read again with the row store joined, then what it holds is copied in (first run: every row).
  window.VZ?.rowsRecompose?.();
  if (window.VZ?.db) observe(window.VZ.db);
  emit();
});
/* Another tab of this app saved: its rows are in IndexedDB, and (for a kind kept there) no longer in the text this tab
 * just read. Read the row store again, after this tab's own queued writes, and join it. Writes nothing. */
let refreshing = 0;
window.addEventListener('storage', event => {
  const own = window.VzipAccountScope?.key ? window.VzipAccountScope.key(KEY) : KEY;
  if (off || !hydrated || event.key !== own || !(local.length || kinds.some(k => R.stageOf(window.VZ?.db, k) === 'moved'))) return;
  clearTimeout(refreshing);
  refreshing = setTimeout(() => { queue(hydrate).then(() => { window.VZ?.rowsRecompose?.(); emit(); }, () => {}); }, 250);
});
/** True when the stored record says a kind lives in rows: the first screen waits for the row store then. */
function waitFirst() {
  if (off || hydrated) return null;
  if (local.length && spillMarked()) return ready;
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

window.VzipRows = {kinds, stores:all, local, spillOn, joined, localText, absorb, off, get hydrated() { return hydrated; }, ready, waitFirst, compose, stored, afterWrite, observe, compact, outbound,
  pending, applyServer, afterPush, setCursor, cursorOf:k => cursor[k], ackOf:k => ack[k], status, localSummary, backup, deviceId, settled,
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }};
})();
