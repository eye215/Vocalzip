/* VOCAL.zip — 앱 기록 줄이기: row sync with public.vocal_rows (supabase/migrations/20261206_vocal_rows.sql).
 *
 * After every cloud sync (cloud-sync.js), when the network comes back, and shortly after a local change:
 *   push  the dirty set (IndexedDB meta dirty:<kind>: every row written here and not yet confirmed by the server) in
 *         batches of 200 through vocal_rows_put, which applies the merge rules on the server. An id leaves the dirty set
 *         only for the version that was pushed. A row the server did not take (it holds a newer version, an equal one or
 *         a tombstone) is read back by id and merged here. Killed or offline half way: the dirty set is in IndexedDB, so
 *         the next run pushes the rest again (the server ignores what it already has).
 *   pull  rows changed since the cursor (server updated_at, re-read with a 2-minute overlap), in pages of 500, merged per
 *         row (newer wins, tombstones win), then the cursor moves.
 * When the table is not there yet (migration not applied) this stays off for the page's life and nothing else changes:
 * the payload sync goes on exactly as before. Device reports for the 연습 기록 옮기기 check are rows of kind 'report'. */
(() => {
'use strict';
const R = window.VzipRowsModel;
const rows = () => window.VzipRows;
let table = 'unknown', running = null, again = false, lastRun = 0, lastError = '', timer = null;
const listeners = new Set();
const emit = () => { for (const fn of listeners) { try { fn(); } catch { /* screen */ } } };
const missing = e => {
  const c = String(e?.code || ''), m = String(e?.message || '');
  return ['42P01', 'PGRST205', 'PGRST202', '42883'].includes(c) || Number(e?.status) === 404 || (/vocal_rows/.test(m) && /(does not exist|could not find|schema cache)/i.test(m));
};
const ctx = () => window.vzipRowsCloud?.() || null;
const SELECT = 'id,data,version,deleted,deleted_at,seen,updated_at';

async function byIds(c, kind, ids) {
  const out = [];
  for (const part of R.chunk(ids, 100)) {
    const {data, error} = await c.client.from('vocal_rows').select(SELECT).eq('user_id', c.owner).eq('kind', kind).in('id', part);
    if (error) throw error; c.check(); out.push(...(data || []));
  }
  return out;
}
async function push(c, kind) {
  const V = rows(); let n = 0;
  for (const part of R.chunk(V.pending(kind), 200)) {
    const body = part.map(rec => { const s = rec.deleted ? R.toServerDeleted(kind, rec.id, rec.deletedAt || {seen:rec.version}) : R.toServer(kind, rec.row); delete s.kind; return s; });
    const {data, error} = await c.client.rpc('vocal_rows_put', {p_kind:kind, p_rows:body});
    if (error) throw error; c.check();
    const back = new Map((Array.isArray(data) ? data : []).map(r => [String(r.id), r]));
    const sent = {}, applied = {}, other = [];
    for (const rec of part) {
      const r = back.get(rec.id); if (!r) continue; // no answer for it: it stays dirty
      sent[rec.id] = rec.hash;
      if (r.applied) { if (!rec.deleted) applied[rec.id] = rec.hash; }
      else if (!(rec.deleted && r.deleted)) other.push(rec.id);
    }
    // The server kept another version: read it and merge it here before the id leaves the dirty set.
    if (other.length) await V.applyServer(kind, await byIds(c, kind, other));
    await V.afterPush(kind, sent, applied); n += Object.keys(sent).length;
  }
  return n;
}
async function pull(c, kind) {
  const V = rows(), from = R.pullFrom(V.cursorOf(kind)); let cursor = V.cursorOf(kind), n = 0;
  for (let page = 0; page < 400; page++) {
    let q = c.client.from('vocal_rows').select(SELECT).eq('user_id', c.owner).eq('kind', kind);
    if (from) q = q.gte('updated_at', from);
    const {data, error} = await q.order('updated_at', {ascending:true}).order('id', {ascending:true}).range(page * 500, page * 500 + 499);
    if (error) throw error; c.check();
    const list = Array.isArray(data) ? data : [];
    if (list.length) { n += await V.applyServer(kind, list); cursor = R.nextCursor(cursor, list); }
    if (list.length < 500) break;
  }
  if (cursor !== V.cursorOf(kind)) await V.setCursor(kind, cursor);
  return n;
}
/** One push + pull of every kind. Safe to call any time; a call while one runs asks for one more run after it. */
function run() {
  const V = rows();
  if (!V || V.off || !V.kinds.length) return Promise.resolve(null);
  if (running) { again = true; return running; }
  running = (async () => {
    await V.ready; if (!V.hydrated) return null;
    const c = ctx(); if (!c || table === 'missing') return null;
    if (navigator.onLine === false) return null;
    try {
      const out = {};
      for (const kind of V.kinds) out[kind] = {pushed:await push(c, kind), pulled:await pull(c, kind)};
      table = 'ok'; lastError = ''; lastRun = Date.now();
      return out;
    } catch (e) {
      if (missing(e)) { table = 'missing'; lastError = ''; } else lastError = String(e?.message || e);
      return null;
    }
  })().finally(() => { running = null; emit(); if (again) { again = false; setTimeout(run, 400); } });
  return running;
}
const soon = () => { clearTimeout(timer); timer = setTimeout(run, 1500); };
window.addEventListener('vzip:rows-dirty', soon);
window.addEventListener('online', soon);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') soon(); });

/** Every row of a kind on the server (live and deleted), for the check. null when the table is missing. */
async function fetchAll(kind) {
  const c = ctx(); if (!c) throw Error('로그인한 뒤 확인할 수 있어요.');
  const out = [];
  for (let page = 0; page < 400; page++) {
    const {data, error} = await c.client.from('vocal_rows').select(SELECT).eq('user_id', c.owner).eq('kind', kind).order('id', {ascending:true}).range(page * 1000, page * 1000 + 999);
    if (error) { if (missing(error)) { table = 'missing'; emit(); return null; } throw error; }
    c.check(); out.push(...(data || [])); if (!data || data.length < 1000) break;
  }
  table = 'ok';
  const live = [], gone = [];
  for (const s of out) { const r = R.fromServer(s); if (!r) continue; if (r.deleted) gone.push(r.id); else live.push(r.row); }
  return R.summary(live, gone);
}
async function reports(kind) {
  const c = ctx(); if (!c) return [];
  const {data, error} = await c.client.from('vocal_rows').select('id,data,updated_at').eq('user_id', c.owner).eq('kind', R.REPORT_KIND);
  if (error) { if (missing(error)) { table = 'missing'; emit(); } return []; }
  return (data || []).map(r => r.data).filter(d => d && d.kind === kind && d.device);
}
async function report(kind, sum, {stage = 'copy', name = ''} = {}) {
  const c = ctx(); if (!c) throw Error('로그인한 뒤 확인할 수 있어요.');
  const device = rows().deviceId(), at = Date.now(), id = device + ':' + kind;
  const data = {id, kind, device, name, count:sum.count, hash:sum.hash, stage, at, updatedAt:at};
  const {error} = await c.client.rpc('vocal_rows_put', {p_kind:R.REPORT_KIND, p_rows:[{id, data, version:at, deleted:false}]});
  if (error) { if (missing(error)) { table = 'missing'; emit(); } throw error; }
  return data;
}
window.VzipRowSync = {run, fetchAll, reports, report, get table() { return table; }, get lastRun() { return lastRun; }, get lastError() { return lastError; },
  get running() { return !!running; }, retry() { table = 'unknown'; return run(); }, onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }};
})();
