/* VOCAL.zip — device copies and caches kept out of localStorage (Phase 1 T1-03 ~ T1-06, FR-X-03).
 *
 * localStorage is small (about 5MB on iPhone/iPad Safari) and the app record (vocal-zip_mvp_v1) must always fit in it.
 * Copies and caches that are not the record are kept in IndexedDB instead (05 §7):
 *   vzip_device_backups_v1[_account_<owner>]  cloud       vzip_before_cloud_<ts>     record before a cloud merge, newest 2
 *                                             import      vzip_before_import_<ts>    record before 기록 불러오기, newest 1
 *                                             ink         vzip_score_ink_v1:<owner>  필기 복구 사본 (caps: score-ink-model.js)
 *   vzip_device_backups_v1                    songAssign  vzip_song_assignment_backup:…  older 곡 지정 copies, newest 3
 *                                                         (the one 되돌리기 reads, named by vzip_song_assignment_last, stays)
 *   vzip_text_cache_v1                        suggest     vzip_song_suggest_v2:… (+v1)  LRU 200
 *                                             segment     vzip_song_segment_v1:…        LRU 200
 *                                             (a paid transcript not yet confirmed on the server is pinned: never evicted)
 *   localStorage vzip_device_moved_v1: copies already checked in IndexedDB, for a synchronous clean-up when a save
 *                                      finds localStorage full (VZ.change)
 * A database has the _account_ suffix when its keys lived in the account's localStorage namespace (app/account-scope.js);
 * keys that lived outside it (the song caches, which carry their owner in the key, and copies from before the account
 * split) go to the database without it. Every row is {key: the localStorage key it had, text: the same text, at}.
 *
 * Moving is: copy → read the copy back and compare → only then remove the localStorage key, and only if it still holds
 * the text that was copied. A failure anywhere leaves the localStorage copy where it is. It is idempotent: a move cut off
 * between the copy and the removal finds its copy next time and only removes. When IndexedDB cannot be used (private
 * mode, its own quota, a failed check) everything keeps working in localStorage as before. The record itself,
 * recordings, upload queues and drafts are never touched here. Logs counts and sizes only, never contents. */
(() => {
'use strict';
const scope = window.VzipAccountScope, raw = window.localStorage;
const suffix = scope ? '_account_' + encodeURIComponent(scope.owner || 'unclaimed') : '';
const BACKUPS = 'vzip_device_backups_v1', TEXTS = 'vzip_text_cache_v1';
const STORES = {[BACKUPS]:['cloud', 'import', 'songAssign', 'ink'], [TEXTS]:['suggest', 'segment']};
const KEEP = {cloud:2, import:1, songAssign:3}, LRU = 200, LS_CLOUD_KEEP = 5;
const RULES = [
  {store:'cloud', db:BACKUPS, test:k => /^vzip_before_cloud_\d+$/.test(k)},
  {store:'import', db:BACKUPS, test:k => /^vzip_before_import_\d+$/.test(k)},
  {store:'songAssign', db:BACKUPS, test:k => k.startsWith('vzip_song_assignment_backup:')},
  {store:'ink', db:BACKUPS, test:k => k.startsWith('vzip_score_ink_v1:')},
  {store:'suggest', db:TEXTS, test:k => /^vzip_song_suggest_v[12]:/.test(k)},
  {store:'segment', db:TEXTS, test:k => k.startsWith('vzip_song_segment_v1:')}
];
const ruleOf = key => RULES.find(r => r.test(key));
const stamp = key => Number(/(\d+)$/.exec(key)?.[1]) || 0;
const INK = 'vzip_score_ink_v1:', isInk = k => String(k).startsWith(INK);
/* Where keys live. With the account boundary on, the account's own namespace holds the record's copies and the ink
 * copy; the plain namespace holds the song caches and copies from before the split. */
const own = {storage:scope?.storage || raw, prefix:scope ? scope.key('') : '', suffix, stores:scope ? ['cloud', 'import', 'ink'] : RULES.map(r => r.store)};
const plain = scope ? {storage:raw, prefix:'', suffix:'', stores:['cloud', 'import', 'songAssign', 'suggest', 'segment']} : own;
const SPACES = scope ? [own, plain] : [own];
function keysOf(sp) {
  const out = [];
  try {
    for (let i = 0; i < raw.length; i++) {
      const k = raw.key(i); if (k == null) continue;
      if (sp.prefix) { if (k.startsWith(sp.prefix)) out.push(k.slice(sp.prefix.length)); }
      else if (!k.startsWith('vzip_account_v1:')) out.push(k);
    }
  } catch { /* unreadable: nothing to move */ }
  return out;
}

/* ---------- IndexedDB ---------- */
const dbs = new Map();
let broken = null; // the error that made IndexedDB unusable for the rest of this page's life
function fail(error) {
  if (!broken) { broken = error || Error('IndexedDB 실패'); console.warn('[VOCAL.zip] 기기 사본을 IndexedDB에 두지 못해 localStorage에 그대로 둬요:', String(broken?.name || 'Error')); }
}
function open(name) {
  if (!dbs.has(name)) dbs.set(name, new Promise((resolve, reject) => {
    if (!window.indexedDB) throw Error('IndexedDB를 쓸 수 없어요.');
    const stores = STORES[name.replace(/_account_.*$/, '')], r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => { for (const s of stores) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, {keyPath:'key'}); };
    r.onsuccess = () => { const db = r.result; db.onversionchange = () => { db.close(); dbs.delete(name); }; resolve(db); };
    r.onerror = () => reject(r.error || Error('IndexedDB 열기 실패'));
    r.onblocked = () => reject(Error('IndexedDB 열기 대기'));
  }).catch(e => { dbs.delete(name); throw e; }));
  return dbs.get(name);
}
function tx(name, store, mode, work) {
  return open(name).then(db => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode), s = t.objectStore(store);
    let req;
    try { req = work(s); } catch (e) { try { t.abort(); } catch { /* already done */ } reject(e); return; }
    t.oncomplete = () => resolve(req?.result);
    t.onerror = t.onabort = () => reject(t.error || req?.error || Error('IndexedDB 실패'));
  }));
}
/** Writes a row, reads it back in a new transaction and compares the text. Throws unless the copy is exact. */
async function putVerified(name, store, row) {
  await tx(name, store, 'readwrite', s => s.put(row));
  const back = await tx(name, store, 'readonly', s => s.get(row.key));
  if (back?.text !== row.text) throw Error('IndexedDB 사본 확인 실패');
}
async function prune(name, store, keep) {
  const rows = await tx(name, store, 'readonly', s => s.getAll()) || [];
  if (rows.length <= keep) return 0;
  const drop = rows.sort((a, b) => (b.at || 0) - (a.at || 0)).slice(keep).map(r => r.key);
  await tx(name, store, 'readwrite', s => { for (const k of drop) s.delete(k); });
  return drop.length;
}
/* One line of work at a time: snapshots, moves and cache writes never interleave. */
let chain = Promise.resolve();
const queue = job => { const run = chain.then(job); chain = run.catch(() => {}); return run; };

/* ---------- in-memory mirrors (the song caches and the ink copy are read synchronously) ---------- */
const mirror = {suggest:new Map(), segment:new Map(), ink:new Map()};
let loading = null, loaded = false;
function ready() {
  return loading ||= (async () => {
    try {
      for (const store of ['suggest', 'segment']) for (const r of await tx(TEXTS, store, 'readonly', s => s.getAll()) || []) if (!mirror[store].has(r.key)) mirror[store].set(r.key, {text:r.text, at:r.at || 0, pinned:!!r.pinned});
      for (const r of await tx(BACKUPS + suffix, 'ink', 'readonly', s => s.getAll()) || []) if (!mirror.ink.has(r.key)) mirror.ink.set(r.key, r.text);
    } catch (e) { fail(e); }
    loaded = true;
  })();
}

/** Two 필기 복구 copies of one owner as one: every record either has (records never change in place, so the same id is
 *  the same stroke) and every erased id either has. Throws when they cannot be read as the same owner's copy. */
function mergeInk(a, b) {
  if (a == null || a === b) return b;
  if (b == null) return a;
  const x = JSON.parse(a), y = JSON.parse(b);
  if (x?.version !== 1 || y?.version !== 1 || x.owner !== y.owner || !Array.isArray(x.records) || !Array.isArray(y.records)) throw Error('필기 복구 사본 형식이 달라요.');
  const ids = new Set(x.records.map(r => r?.id));
  return JSON.stringify({...x, records:[...x.records, ...y.records.filter(r => !ids.has(r?.id))], deleted:[...new Set([...(x.deleted || []), ...(y.deleted || [])])]});
}

/* ---------- the list of copies already checked in IndexedDB ----------
 * A few bytes in localStorage (vzip_device_moved_v1): which record / ink / 곡 지정 copies still in localStorage have an
 * IndexedDB copy that was read back and compared, with the length and a hash of the text that was copied. A save that
 * finds localStorage full (VZ.change) may then remove exactly those, synchronously, and write at once — never a copy
 * whose text changed since, and never one not on this list. A move fills it between copying and removing; a move cut
 * off in between leaves it for the next start (or the next full save). */
const INDEX = 'vzip_device_moved_v1';
const hash = text => { let h = 0x811c9dc5; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
function readIndex() { try { const v = JSON.parse(own.storage.getItem(INDEX) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } }
function writeIndex(list) { try { if (list.length) own.storage.setItem(INDEX, JSON.stringify(list)); else own.storage.removeItem(INDEX); } catch { /* full: the move itself still frees the room */ } }
function indexAdd(sp, entries) {
  const s = SPACES.indexOf(sp), keys = new Set(entries.map(e => e.key));
  writeIndex([...readIndex().filter(e => !(e.s === s && keys.has(e.k))), ...entries.map(e => ({k:e.key, s, n:e.text.length, h:hash(e.text)}))]);
}
function indexDrop(sp, keys) {
  const s = SPACES.indexOf(sp), drop = new Set(keys), list = readIndex(), left = list.filter(e => !(e.s === s && drop.has(e.k)));
  if (left.length !== list.length) writeIndex(left);
}
/** Synchronous: removes the listed copies whose localStorage text is still the one copied. Returns the bytes freed. */
function releaseVerified() {
  let freed = 0;
  for (const e of readIndex()) {
    const sp = SPACES[e.s]; if (!sp) continue;
    try {
      const text = sp.storage.getItem(e.k);
      if (text != null && text.length === e.n && hash(text) === e.h) { sp.storage.removeItem(e.k); freed += (e.k.length + text.length) * 2; }
    } catch { /* left as it is */ }
  }
  writeIndex([]); // what was not removed no longer matches its checked copy
  if (freed) console.info('[VOCAL.zip] 저장 공간 확보: 확인된 사본 정리', Math.round(freed / 1024) + 'KB');
  return freed;
}

/* ---------- moving localStorage keys ---------- */
/** Copies one key to IndexedDB and checks it. Returns the localStorage text that is now safely copied, or null. */
async function copyKey(sp, rule, key) {
  const text = sp.storage.getItem(key); if (text == null) return null;
  const name = rule.db + sp.suffix;
  const have = await tx(name, rule.store, 'readonly', s => s.get(key));
  let row = {key, text, at:stamp(key)};
  if (rule.store === 'ink') {
    // The copy in memory is the newest this page has (its own write may still be queued), then the stored one.
    // A copy that cannot be read as this owner's stays in localStorage as it is (the model reports it when opened).
    try { row = {key, text:mergeInk((sp === own ? mirror.ink.get(key) : null) ?? have?.text, text), at:Date.now()}; } catch { return null; }
  }
  if (have?.text !== row.text) await putVerified(name, rule.store, row);
  if (rule.store === 'ink' && sp === own) mirror.ink.set(key, row.text);
  return text;
}
/** Removes the localStorage keys whose text is still the one copied. Returns the bytes freed. */
function removeCopied(sp, copied) {
  let freed = 0;
  for (const {key, text} of copied) if (sp.storage.getItem(key) === text) { sp.storage.removeItem(key); if (sp.storage.getItem(key) == null) freed += (key.length + text.length) * 2; }
  indexDrop(sp, copied.filter(c => sp.storage.getItem(c.key) == null).map(c => c.key));
  return freed;
}
/** Copy every key (checked), list them as checked, then remove them from localStorage; oldest first. Keys that keep a
 *  newest-n rule are then cut to that in IndexedDB. */
async function moveKeys(sp, rule, keys) {
  const copied = [];
  for (const key of [...keys].sort((a, b) => stamp(a) - stamp(b))) { const text = await copyKey(sp, rule, key); if (text != null) copied.push({key, text}); }
  if (!copied.length) return 0;
  indexAdd(sp, copied);
  const freed = removeCopied(sp, copied);
  if (KEEP[rule.store]) { indexDrop(sp, copied.map(c => c.key)); await prune(rule.db + sp.suffix, rule.store, KEEP[rule.store]); }
  return freed;
}
/** Caches move in one transaction, then each key is checked against what was read back before it is removed. A key
 *  this page already wrote anew (in memory) keeps that newer text; its older localStorage text is only removed. */
async function moveCaches(sp, rule, keys) {
  const m = mirror[rule.store], all = keys.map((key, i) => { const text = sp.storage.getItem(key); return {key, text, at:i + 1, pinned:paid(rule.store, text)}; }).filter(r => r.text != null);
  if (!all.length) return 0;
  const rows = all.filter(r => !m.has(r.key));
  if (rows.length) await tx(TEXTS, rule.store, 'readwrite', s => { for (const r of rows) s.put(r); });
  const back = new Map((await tx(TEXTS, rule.store, 'readonly', s => s.getAll()) || []).map(r => [r.key, r.text]));
  let freed = 0;
  for (const r of all) {
    const newer = m.has(r.key);
    if (newer ? !back.has(r.key) : back.get(r.key) !== r.text) { if (newer) continue; throw Error('IndexedDB 사본 확인 실패'); }
    if (!newer) m.set(r.key, {text:r.text, at:r.at, pinned:r.pinned});
    if (sp.storage.getItem(r.key) === r.text) { sp.storage.removeItem(r.key); freed += (r.key.length + r.text.length) * 2; }
  }
  await pruneText(rule.store);
  return freed;
}
/** Every movable localStorage key of one space, grouped by store. The 곡 지정 copy 되돌리기 reads stays put. */
function groups(sp) {
  const keys = keysOf(sp), by = new Map();
  const pointed = new Set(keys.filter(k => k.startsWith('vzip_song_assignment_last')).map(k => { try { return sp.storage.getItem(k); } catch { return null; } }));
  for (const k of keys) {
    const rule = ruleOf(k);
    if (!rule || !sp.stores.includes(rule.store) || pointed.has(k)) continue;
    if (!by.has(rule.store)) by.set(rule.store, {rule, keys:[]});
    by.get(rule.store).keys.push(k);
  }
  return by;
}
async function moveGroup(sp, store) {
  const g = groups(sp).get(store); if (!g) return 0;
  return g.rule.db === TEXTS ? moveCaches(sp, g.rule, g.keys) : moveKeys(sp, g.rule, g.keys);
}
/** Moves everything movable. Safe to run any number of times, and to be cut off at any point. */
function migrate(reason = 'start') {
  return queue(async () => {
    await ready();
    const counts = {}, result = {freed:0, counts, failed:false};
    if (broken) { result.failed = true; return result; }
    all: for (const sp of SPACES) for (const [store, g] of groups(sp)) {
      try { result.freed += await moveGroup(sp, store); counts[store] = (counts[store] || 0) + g.keys.length; }
      catch (e) { fail(e); result.failed = true; break all; }
    }
    if (Object.keys(counts).length || result.failed) console.info('[VOCAL.zip] 기기 사본 정리 (' + reason + '):', JSON.stringify(counts), Math.round(result.freed / 1024) + 'KB', result.failed ? '· 일부는 localStorage에 남김' : '');
    return result;
  });
}
const movable = () => !broken && SPACES.some(sp => groups(sp).size > 0);

/* ---------- song caches (LRU) ----------
 * A cache entry holding a paid transcript whose server copy (vocal_song_texts) is not confirmed yet is pinned: it is
 * never evicted (it still counts in the sizes shown). app/song-suggestions.js pins what it writes before the server
 * save and unpins it once the server has it. Entries moved from localStorage that look paid (an STT transcript, a
 * non-empty segment text) start pinned and are unpinned when the server list shows them. */
const paid = (store, text) => {
  if (store === 'segment') return typeof text === 'string' && text.trim().length > 0;
  try { const v = JSON.parse(text); return v?.method === 'stt' && typeof v.transcript === 'string' && v.transcript.trim().length > 0; } catch { return false; }
};
async function pruneText(store) {
  const m = mirror[store];
  if (!loaded || m.size <= LRU) return;
  const drop = [...m.entries()].filter(([, e]) => !e.pinned).sort((a, b) => a[1].at - b[1].at).slice(0, m.size - LRU).map(([k]) => k);
  if (!drop.length) return;
  for (const k of drop) m.delete(k);
  await tx(TEXTS, store, 'readwrite', s => { for (const k of drop) s.delete(k); });
}
async function persistText(store, key) {
  const e = mirror[store].get(key); if (!e) return;
  try { await putVerified(TEXTS, store, {key, text:e.text, at:e.at, pinned:!!e.pinned}); }
  catch (err) { fail(err); try { raw.setItem(key, e.text); } catch { /* full: the server copy (vocal_song_texts) is the source */ } return; }
  try { if (raw.getItem(key) != null) raw.removeItem(key); } catch { /* left for the next move */ }
  await pruneText(store).catch(() => {});
}

/* ---------- 필기 복구 사본 ---------- */
async function persistInk(key) {
  let text = mirror.ink.get(key); if (text == null) return;
  let before = null;
  try { before = own.storage.getItem(key); if (before != null) { text = mergeInk(text, before); mirror.ink.set(key, text); } }
  catch { before = undefined; } // a copy that cannot be merged stays in localStorage
  try { await putVerified(BACKUPS + suffix, 'ink', {key, text, at:Date.now()}); }
  catch (err) { fail(err); try { own.storage.setItem(key, mirror.ink.get(key)); mirror.ink.delete(key); } catch { /* kept in memory; the record itself is tried by the caller */ } return; }
  try { if (before != null && own.storage.getItem(key) === before) own.storage.removeItem(key); } catch { /* left for the next move */ }
}
function inkStorage(base) {
  return {
    getItem(k) {
      if (!isInk(k)) return base.getItem(k);
      if (!loaded && !broken) throw Object.assign(Error('필기 복구 기록을 불러오는 중이에요. 잠시 후 다시 열어 주세요.'), {code:'loading'});
      const idb = mirror.ink.get(k), ls = base.getItem(k);
      if (idb == null) return ls;
      try { return mergeInk(idb, ls); } catch { return idb; }
    },
    setItem(k, v) {
      if (!isInk(k) || broken) return base.setItem(k, v);
      mirror.ink.set(k, String(v)); queue(() => persistInk(k));
    },
    removeItem(k) {
      if (!isInk(k)) return base.removeItem(k);
      mirror.ink.delete(k);
      queue(() => tx(BACKUPS + suffix, 'ink', 'readwrite', s => s.delete(k)).catch(fail));
      base.removeItem(k);
    },
    key:i => base.key(i),
    get length() { return base.length; }
  };
}

/* ---------- copies of the record ---------- */
/** Today's behaviour when IndexedDB cannot be used, with the clean-up moved before the write: a full localStorage
 *  frees one old copy first instead of failing the write (and so the clean-up) forever. */
function lsCloudSnapshot(key, text) {
  try {
    const keys = keysOf(own).filter(k => /^vzip_before_cloud_\d+$/.test(k)).sort((a, b) => stamp(a) - stamp(b));
    for (const k of keys.slice(0, Math.max(0, keys.length - (LS_CLOUD_KEEP - 1)))) own.storage.removeItem(k);
    own.storage.setItem(key, text);
  } catch { /* the merge itself never depends on this copy */ }
}
function snapshotCloud(data) {
  if (!data) return Promise.resolve(false);
  let text; try { text = JSON.stringify(data); } catch { return Promise.resolve(false); }
  const key = 'vzip_before_cloud_' + Date.now();
  if (broken) { lsCloudSnapshot(key, text); return Promise.resolve(false); }
  return queue(async () => {
    try {
      await ready(); if (broken) throw broken;
      await moveGroup(own, 'cloud'); // clean-up first: copies still in localStorage go before a new one is written
      await putVerified(BACKUPS + suffix, 'cloud', {key, text, at:stamp(key)});
      await prune(BACKUPS + suffix, 'cloud', KEEP.cloud);
      return true;
    } catch (e) { fail(e); lsCloudSnapshot(key, text); return false; }
  });
}
/** The 기록 불러오기 copy. Resolves true once it is verified in IndexedDB (the older one is then dropped), false when it
 *  is not there — the caller then keeps it in localStorage as before. */
function saveImportCopy(text) {
  const key = 'vzip_before_import_' + Date.now();
  if (broken) return Promise.resolve(false);
  return queue(async () => {
    try {
      await ready(); if (broken) throw broken;
      await moveGroup(own, 'import');
      await putVerified(BACKUPS + suffix, 'import', {key, text, at:stamp(key)});
      await prune(BACKUPS + suffix, 'import', KEEP.import);
      return true;
    } catch (e) { fail(e); return false; }
  });
}
/** This account's record copies in IndexedDB, newest first: [{key, text, at}]. */
async function copies(stores = ['cloud', 'import']) {
  const out = [];
  for (const store of stores) { try { out.push(...(await tx(BACKUPS + suffix, store, 'readonly', s => s.getAll()) || [])); } catch { /* none readable */ } }
  return out.sort((a, b) => (b.at || 0) - (a.at || 0));
}
/** Counts and sizes (characters × 2, as VZ.storageReport counts) of what is in IndexedDB and what is still in localStorage. */
async function stats() {
  const idb = {}, ls = {};
  const add = (bag, store, bytes) => { bag[store] ||= {count:0, bytes:0}; bag[store].count++; bag[store].bytes += bytes; };
  for (const sp of SPACES) {
    for (const [store, g] of groups(sp)) for (const k of g.keys) add(ls, store, (k.length + (sp.storage.getItem(k) || '').length) * 2);
    for (const name of [BACKUPS, TEXTS]) for (const store of STORES[name]) {
      if (!sp.stores.includes(store) || (name === TEXTS && sp.suffix)) continue;
      try { for (const r of await tx(name + (name === TEXTS ? '' : sp.suffix), store, 'readonly', s => s.getAll()) || []) add(idb, store, (r.key.length + (r.text || '').length) * 2); } catch { /* not readable */ }
    }
  }
  return {idb, ls, failed:!!broken};
}

window.VzipDeviceStore = {
  ready, migrate, releaseVerified, movable, loaded:() => loaded, failed:() => !!broken,
  snapshotCloud, saveImportCopy, copies, stats, inkStorage,
  textGet(store, key) { const e = mirror[store]?.get(key); if (!e) return undefined; e.at = Date.now(); return e.text; },
  /** pin: true while the server copy is not confirmed; left out, an entry keeps the pin it had. */
  textSet(store, key, text, {pin} = {}) {
    if (broken || !mirror[store]) return false;
    const was = mirror[store].get(key);
    mirror[store].set(key, {text:String(text), at:Date.now(), pinned:pin ?? !!was?.pinned});
    queue(() => persistText(store, key)); return true;
  },
  textPin(store, key, pinned) {
    const e = mirror[store]?.get(key); if (!e || e.pinned === !!pinned || broken) return false;
    e.pinned = !!pinned; queue(() => persistText(store, key)); return true;
  },
  textPinned(store) { return [...(mirror[store]?.entries() || [])].filter(([, e]) => e.pinned).map(([k]) => k); },
  KEEP, LRU, names:{backups:BACKUPS + suffix, texts:TEXTS}
};
/* The caches and the ink copy are read at once (reading blocks nothing): a screen opened right after start — a score
 * deleted a second after a reload — must not find them still loading. Safari has no requestIdleCallback, and waiting for
 * the move alone left them unloaded for 1.5 seconds there (CI webkit-mobile, r2.spec 악보 delete after reload). */
ready();
/* Existing devices: the move, once, when the app is idle after start. Not blocking, and safe if the app is closed midway. */
const idle = typeof window.requestIdleCallback === 'function' ? fn => window.requestIdleCallback(fn, {timeout:4000}) : fn => setTimeout(fn, 1500);
idle(() => { migrate().catch(() => {}); });
})();
