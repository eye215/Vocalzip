/* VOCAL.zip — 앱 기록 줄이기: the local row store (IndexedDB). Rules: app/rows-model.js. Glue: app/rows.js.
 *
 * Database vocalzip_rows_v1 (vocalzip_rows_v1_account_<owner> when the account boundary is on), version 1:
 *   rows     key [kind, id]   {kind, id, row (the record, whole) | null, deleted, version (its updatedAt), text (the
 *                             record's JSON text, as app/core.js writes it), hash (canonical hash), seq (saved order),
 *                             deletedAt? {at, seen}, cloud? (HOLD kinds: the hash vocal_data.payload was seen to hold)}
 *   meta     key `key`        dirty:<kind> {id: hash waiting to be pushed}, ack:<kind> {id: hash the server holds},
 *                             cursor:<kind> (server updated_at), seq:<kind> (next order number)
 *   backups  key `id`         {id, kind, at, count, text (the record's rows as they were before 옮기기 마치기)}
 * One store keyed by (kind, id) so another kind needs no new database version.
 * Every write is one transaction that decides per record, inside the transaction, against what is stored: a tombstone
 * stays; a newer version replaces; an equal version with other content replaces (a local write is this device's latest,
 * a server row is the server's tie-break); anything else is skipped. So a write made before the cache was loaded, or a
 * late write, can never put an older version over a newer one. Nothing here deletes a record or a backup. */
(() => {
'use strict';
const R = window.VzipRowsModel;
const scope = window.VzipAccountScope;
const NAME = 'vocalzip_rows_v1' + (scope ? '_account_' + encodeURIComponent(scope.owner || 'unclaimed') : '');
let opening = null;
function open() {
  if (opening) return opening;
  opening = new Promise((resolve, reject) => {
    if (!window.indexedDB) { reject(Error('IndexedDB를 쓸 수 없어요.')); return; }
    const req = indexedDB.open(NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('rows')) db.createObjectStore('rows', {keyPath:['kind', 'id']}).createIndex('kind', 'kind');
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', {keyPath:'key'});
      if (!db.objectStoreNames.contains('backups')) db.createObjectStore('backups', {keyPath:'id'});
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(Error('다른 탭이 기록 저장소를 쓰고 있어요.'));
    req.onsuccess = () => { const db = req.result; db.onversionchange = () => { db.close(); opening = null; }; resolve(db); };
  }).catch(e => { opening = null; throw e; });
  return opening;
}
const done = tx => new Promise((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error || Error('저장이 취소됐어요.')); });
/** Read meta values one after another inside a transaction, then call back with them (in order). */
function readMeta(meta, keys, then, fail) {
  const out = []; let i = 0;
  const step = () => { if (i >= keys.length) { then(out); return; } const req = meta.get(keys[i++]); req.onerror = () => fail(req.error); req.onsuccess = () => { out.push(req.result?.value); step(); }; };
  step();
}
const ask = req => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });

async function load(kind) {
  const db = await open(), tx = db.transaction(['rows', 'meta'], 'readonly');
  const rows = ask(tx.objectStore('rows').index('kind').getAll(kind));
  const meta = Promise.all(['dirty', 'ack', 'cursor'].map(k => ask(tx.objectStore('meta').get(k + ':' + kind))));
  const [list, [dirty, ack, cursor]] = await Promise.all([rows, meta]);
  return {rows:list || [], dirty:dirty?.value || {}, ack:ack?.value || {}, cursor:cursor?.value || null};
}
/**
 * Write records of one kind. items: [{id, row|null, deleted, deletedAt?, text?}]. source 'local' marks what was written
 * as waiting to be pushed (dirty); source 'server' marks it as held by the server (ack) and no longer waiting.
 * HOLD kinds (rows-model.js) are not sent to vocal_rows, so their two sources touch neither list: 'hold' is this
 * device's own write; 'cloud' is a row read from (or just written to) vocal_data.payload — it is marked `cloud` with its
 * hash, also when the stored version is already that one, and on an equal updatedAt with other content the device's
 * version stays (as data-merge.js decides a tie).
 * Returns the records as stored after the write, for the ones written: [{...record}].
 */
async function put(kind, items, {source = 'local'} = {}) {
  if (!items.length) return [];
  const db = await open(), tx = db.transaction(['rows', 'meta'], 'readwrite');
  const rows = tx.objectStore('rows'), meta = tx.objectStore('meta'), written = [], finished = done(tx);
  finished.catch(() => {}); // awaited below; a failure before that is reported by the loop
  let dirty = {}, ack = {}, seq = 0;
  // Reads and writes stay inside this one transaction: each next request is made from the previous one's callback
  // (never after an await, which Safari may let the transaction close across).
  await new Promise((resolve, reject) => {
    let i = 0;
    readMeta(meta, ['dirty:' + kind, 'ack:' + kind, 'seq:' + kind], ([d, a, q]) => { dirty = {...(d || {})}; ack = {...(a || {})}; seq = Number(q) || 0; next(); }, reject);
    const next = () => {
      if (i >= items.length) { meta.put({key:'dirty:' + kind, value:dirty}); meta.put({key:'ack:' + kind, value:ack}); meta.put({key:'seq:' + kind, value:seq}); resolve(); return; }
      const it = items[i++], id = String(it.id), req = rows.get([kind, id]);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const old = req.result;
        const rec = it.deleted
          ? {kind, id, row:null, deleted:true, version:Number(it.deletedAt?.seen) || Number(old?.version) || 0, text:null, hash:'deleted', seq:old?.seq ?? seq++, ...(it.deletedAt ? {deletedAt:it.deletedAt} : {})}
          : {kind, id, row:it.row, deleted:false, version:Number(it.row?.updatedAt) || 0, text:it.text ?? JSON.stringify(it.row), hash:R.rowHash(it.row), seq:old?.seq ?? seq++};
        if (source === 'cloud' && !rec.deleted) rec.cloud = rec.hash;
        let take;
        if (old?.deleted) take = false;
        else if (rec.deleted) take = true;
        else if (!old) take = true;
        else take = rec.version > old.version || (source !== 'cloud' && rec.version === old.version && rec.hash !== old.hash);
        if (!take) {
          if (source === 'cloud' && old && !old.deleted && old.hash === rec.hash && old.cloud !== old.hash) {
            const kept = {...old, cloud:old.hash}; written.push(kept);
            const w = rows.put(kept); w.onerror = () => reject(w.error); w.onsuccess = next; return;
          }
          if (source === 'server' && old && !old.deleted && old.hash === rec.hash) { ack[id] = old.hash; if (dirty[id] === old.hash) delete dirty[id]; }
          if (source === 'server' && old?.deleted && rec.deleted) delete dirty[id];
          next(); return;
        }
        if (source === 'server') { ack[id] = rec.hash; delete dirty[id]; } else if (source === 'local') dirty[id] = rec.hash;
        written.push(rec);
        const w = rows.put(rec); w.onerror = () => reject(w.error); w.onsuccess = next;
      };
    };
  }).catch(e => { try { tx.abort(); } catch { /* already closed */ } throw e; });
  await finished;
  return written;
}
/** After a push: ids leave the dirty set only for the version pushed; the server's acks are kept. */
async function pushed(kind, sent, applied) {
  const db = await open(), tx = db.transaction('meta', 'readwrite'), meta = tx.objectStore('meta'), finished = done(tx);
  let out = null;
  readMeta(meta, ['dirty:' + kind, 'ack:' + kind], ([d, a]) => {
    const dirty = R.ackDirty(d, sent), ack = {...(a || {})};
    for (const [id, h] of Object.entries(applied || {})) ack[id] = h;
    meta.put({key:'dirty:' + kind, value:dirty}); meta.put({key:'ack:' + kind, value:ack});
    out = {dirty, ack};
  }, () => tx.abort());
  await finished;
  return out;
}
async function setMeta(key, value) { const db = await open(), tx = db.transaction('meta', 'readwrite'); tx.objectStore('meta').put({key, value}); await done(tx); }
async function getMeta(key) { const db = await open(); return (await ask(db.transaction('meta', 'readonly').objectStore('meta').get(key)))?.value; }
/** Keep a full copy (never removed by the app). Returns its id once it is stored and read back the same. */
async function saveBackup({kind, text, count}) {
  const db = await open(), id = kind + ':' + Date.now(), tx = db.transaction('backups', 'readwrite');
  tx.objectStore('backups').put({id, kind, at:Date.now(), count, text});
  await done(tx);
  const back = await ask((await open()).transaction('backups', 'readonly').objectStore('backups').get(id));
  if (!back || back.text !== text) throw Error('백업을 확인하지 못했어요.');
  return id;
}
async function backups(kind) {
  const db = await open(), all = await ask(db.transaction('backups', 'readonly').objectStore('backups').getAll());
  return (all || []).filter(b => !kind || b.kind === kind).sort((a, b) => b.at - a.at);
}
window.VzipRowStore = {NAME, open, load, put, pushed, setMeta, getMeta, saveBackup, backups};
})();
