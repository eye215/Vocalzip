/* 서버 백업 기록 정리 (T2-11, D3 · D9): the queue of permanently deleted planner rows whose copies the server history
 * (vocal_history) should drop. Pure: no DOM, storage or network; also loaded by the Node tests
 * (tests/history-purge.test.cjs). The browser part is app/history-purge.js; the server function is
 * supabase/migrations/20261206_planner_permanent_delete.sql (vzip_purge_history_entries).
 *
 * What goes in: only ids this device's own delete turned into tombstones (deleted[kind]) in the four kinds D9 names —
 * 일지 journals, 컨디션 conditions, 발성 감각·시도 discoveries, 문제·해결책·상태 issues. 녹음 표시 rows (takes) ('take:…') are
 * labels on a recording with no words of their own: they are left alone (the recording side is protected by D9).
 * The local delete never waits for this: the queue only remembers ids and asks the server later.
 *
 * The queue lives in app-owned local storage (vzip_history_purge_v1), never in the records:
 *   {v:1, items:[{kind, id, owner, at, tries, next}], done:{kind:[ids]}, available:true|false|null, checkedAt,
 *    page (the last page size that worked), resume:{kind, ids, after}|null (where an unfinished pass goes on)}
 * Page size adapts (the owner's record is about 2.8 MB, so 50 history copies can be ~140 MB of jsonb): it starts at 10,
 * halves after a timeout down to 1 and retries the same page, doubles back after 3 good pages up to 50. A timeout even at
 * 1 stops the run; the queue waits as for skipped ids. An unfinished pass goes on from `resume` next time.
 * The server checks again that each id is tombstoned in the account's own record; ids it does not accept yet come back
 * as `skipped` and are asked again later, a few times, then let go. This model only READS the planner lists. */
(function (root, factory) { const api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else root.VzipHistoryPurge = api; })(typeof self !== 'undefined' ? self : globalThis, () => {
'use strict';
const KEY = 'vzip_history_purge_v1';
const KINDS = Object.freeze(['journals', 'conditions', 'discoveries', 'issues']);
const PAGE = 10, PAGE_MIN = 1, PAGE_MAX = 50, GROW_AFTER = 3, IDS_PER_CALL = 200, MAX_ITEMS = 2000, MAX_DONE = 1000, MAX_TRIES = 8, MAX_CALLS = 400;
// After a try that could not finish: 30 s, 2 min, 10 min, 1 h, 6 h, then once a day.
const BACKOFF = [30e3, 120e3, 600e3, 3600e3, 21600e3, 86400e3];
const backoff = tries => BACKOFF[Math.min(Math.max(tries, 1), BACKOFF.length) - 1];
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const list = v => Array.isArray(v) ? v : [];
const okId = id => typeof id === 'string' && id.length > 0 && id.length <= 300;
/** A row id this queue may ask about (not a take label). */
const eligible = (kind, id) => KINDS.includes(kind) && okId(id) && !(kind === 'discoveries' && id.startsWith('take:'));

function empty() { return {v:1, items:[], done:{}, available:null, checkedAt:0, page:PAGE, resume:null}; }
/** The stored text → a clean state (anything unreadable → empty: the queue is a helper, never the record). */
function parse(text) {
  let raw = null; try { raw = typeof text === 'string' ? JSON.parse(text) : text; } catch { raw = null; }
  const s = empty(); if (!isObj(raw) || raw.v !== 1) return s;
  const seen = new Set();
  for (const it of list(raw.items)) {
    if (!isObj(it) || !eligible(it.kind, it.id)) continue;
    const k = it.kind + '\n' + it.id; if (seen.has(k)) continue; seen.add(k);
    s.items.push({kind:it.kind, id:it.id, owner:typeof it.owner === 'string' ? it.owner : '', at:Number(it.at) || 0, tries:Math.max(0, Number(it.tries) | 0), next:Number(it.next) || 0});
  }
  if (isObj(raw.done)) for (const k of KINDS) { const d = list(raw.done[k]).filter(okId); if (d.length) s.done[k] = [...new Set(d)].slice(-MAX_DONE); }
  s.available = raw.available === true ? true : raw.available === false ? false : null;
  s.checkedAt = Number(raw.checkedAt) || 0;
  const p = Number(raw.page); s.page = Number.isInteger(p) && p >= PAGE_MIN && p <= PAGE_MAX ? p : PAGE;
  const r = raw.resume;
  if (isObj(r) && KINDS.includes(r.kind) && Array.isArray(r.ids) && r.ids.length && r.ids.every(okId) && Number.isInteger(r.after) && r.after > 0)
    s.resume = {kind:r.kind, ids:[...r.ids], after:r.after};
  return s;
}
const serialize = s => JSON.stringify(s);

/** {kind: Set(ids)}: ids tombstoned in deleted[kind] and not live in db[kind] (a row brought back is not deleted). */
function tombstones(db) {
  const out = {};
  for (const k of KINDS) {
    const live = new Set(list(db?.[k]).filter(isObj).map(r => String(r.id)));
    out[k] = new Set(list(db?.deleted?.[k]).map(String).filter(id => eligible(k, id) && !live.has(id)));
  }
  return out;
}
/** Entries [{kind, id}] tombstoned in `after` that were not in `before` (both from tombstones()). */
function added(before, after) {
  const out = [];
  for (const k of KINDS) for (const id of after[k] || []) if (!before?.[k]?.has(id)) out.push({kind:k, id});
  return out;
}
const has = (s, kind, id) => s.items.some(it => it.kind === kind && it.id === id);
const isDone = (s, kind, id) => list(s.done[kind]).includes(id);
/** Add entries (deduplicated; the oldest go first when the queue is full). Returns how many were new. */
function enqueue(s, entries, {owner = '', now = Date.now()} = {}) {
  let n = 0;
  for (const e of entries) {
    if (!e || !eligible(e.kind, e.id) || has(s, e.kind, e.id)) continue;
    s.items.push({kind:e.kind, id:e.id, owner:owner || '', at:now, tries:0, next:0}); n++;
  }
  if (s.items.length > MAX_ITEMS) s.items.splice(0, s.items.length - MAX_ITEMS);
  return n;
}
/** Ids deleted before this feature (or on another device) that are neither queued nor already cleaned: the catch-up. */
function backlog(s, db) {
  const t = tombstones(db), out = [];
  for (const k of KINDS) for (const id of t[k]) if (!has(s, k, id) && !isDone(s, k, id)) out.push({kind:k, id});
  return out;
}
function markDone(s, kind, ids) {
  if (!ids.length) return;
  const set = new Set(ids);
  s.items = s.items.filter(it => !(it.kind === kind && set.has(it.id)));
  s.done[kind] = [...new Set([...list(s.done[kind]), ...ids])].slice(-MAX_DONE);
}
function retryLater(s, kind, ids, now) {
  const set = new Set(ids);
  s.items = s.items.filter(it => {
    if (it.kind !== kind || !set.has(it.id)) return true;
    it.tries++; it.next = now + backoff(it.tries);
    return it.tries < MAX_TRIES;
  });
}
const pendingCount = (s, owner) => s.items.filter(it => !it.owner || !owner || it.owner === owner).length;

/** What an error from the server means: 'missing' (function not there yet — migration not applied), 'session' (not
 * signed in / another device is the active one), 'sync' (no app record on the server yet), or 'error'. */
function classify(error) {
  const code = String(error?.code || ''), status = Number(error?.status) || 0, msg = String(error?.message || '');
  if (code === 'PGRST202' || code === '42883' || status === 404 || /could not find the function|does not exist/i.test(msg)) return 'missing';
  if (code === '42501' || status === 401 || status === 403) return 'session';
  if (code === 'PT409') return 'sync';
  // Too much work for one call: a statement timeout / cancel, a gateway timeout, or the request given up (abort).
  if (code === '57014' || /statement timeout|canceling statement/i.test(msg) || ((status === 500 || status === 504) && /timeout|timed out/i.test(msg))
    || status === 504 || error?.name === 'AbortError' || /abort/i.test(msg)) return 'timeout';
  return 'error';
}
const sameSet = (a, b) => a.length === b.length && [...a].sort().join('\n') === [...b].sort().join('\n');
const validReply = d => isObj(d) && d.ok === true && typeof d.done === 'boolean' && Number.isFinite(Number(d.next)) && Array.isArray(d.accepted) && Array.isArray(d.skipped);

/** Ask the server to clean the queued ids of `owner`. rpc(kind, ids, after, limit) → {data, error} (Supabase style).
 * Changes `s` in place and returns {purged, cleaned, skipped, calls, limit, stopped:''|'missing'|'session'|'sync'|'error'|
 * 'timeout'|'budget'}. onPage(s) (optional) is called after each answered page, so the caller can keep `s` (page size,
 * resume point) even if the app is closed in the middle.
 * `isDeleted(kind, id)` (optional) says whether the id is still deleted on this device: an id brought back by an edit
 * is dropped from the queue without asking. */
async function run(s, {rpc, owner = '', now = Date.now(), isDeleted, maxCalls = MAX_CALLS, page, onPage} = {}) {
  const out = {purged:0, cleaned:0, skipped:0, calls:0, stopped:''};
  let size = Math.min(PAGE_MAX, Math.max(PAGE_MIN, (page ?? s.page ?? PAGE) | 0)), streak = 0;
  const done = () => { out.limit = size; return out; };
  if (typeof rpc !== 'function') { out.stopped = 'error'; return out; }
  if (isDeleted) s.items = s.items.filter(it => (it.owner && owner && it.owner !== owner) || isDeleted(it.kind, it.id));
  for (const kind of KINDS) {
    const ids = s.items.filter(it => it.kind === kind && it.next <= now && (!it.owner || !owner || it.owner === owner)).map(it => it.id);
    for (let i = 0; i < ids.length; i += IDS_PER_CALL) {
      const chunk = ids.slice(i, i + IDS_PER_CALL);
      const same = s.resume && s.resume.kind === kind && sameSet(s.resume.ids, chunk);
      let after = same ? s.resume.after : 0, reply = null, purged = 0;
      for (;;) {
        if (out.calls >= maxCalls) { out.stopped = 'budget'; return done(); }
        out.calls++;
        let res;
        try { res = await rpc(kind, chunk, after, size); } catch (error) { res = {error}; }
        if (res?.error || !validReply(res?.data)) {
          const why = res?.error ? classify(res.error) : 'error';
          if (why === 'timeout' && size > PAGE_MIN) { size = Math.max(PAGE_MIN, Math.floor(size / 2)); streak = 0; s.page = size; continue; } // same page, smaller
          if (why === 'missing') s.available = false;
          if (why === 'missing' || why === 'session') { out.stopped = why; return done(); }
          retryLater(s, kind, chunk, now); out.stopped = why;
          if (why === 'sync' || why === 'timeout') { onPage?.(s); return done(); } // whole account not there / even 1 copy is too big now
          break;
        }
        s.available = true; reply = res.data; purged += Number(reply.purged) || 0; s.page = size;
        if (++streak >= GROW_AFTER && size < PAGE_MAX) { size = Math.min(PAGE_MAX, size * 2); streak = 0; }
        if (reply.done) { if (s.resume?.kind === kind && sameSet(s.resume.ids, chunk)) s.resume = null; onPage?.(s); break; }
        after = Number(reply.next); s.resume = {kind, ids:[...chunk], after}; onPage?.(s);
      }
      if (!reply?.done) continue;
      const accepted = reply.accepted.filter(id => chunk.includes(id)), skipped = chunk.filter(id => !accepted.includes(id));
      markDone(s, kind, accepted); retryLater(s, kind, skipped, now);
      out.purged += purged; out.cleaned += accepted.length; out.skipped += skipped.length;
    }
  }
  return done();
}
/** The earliest time a queued item of `owner` may be asked again (0 = now, Infinity = nothing queued). */
function nextAt(s, owner) {
  let t = Infinity;
  for (const it of s.items) if (!it.owner || !owner || it.owner === owner) t = Math.min(t, it.next || 0);
  return t;
}

return {KEY, KINDS, PAGE, PAGE_MIN, PAGE_MAX, GROW_AFTER, IDS_PER_CALL, MAX_ITEMS, MAX_TRIES, BACKOFF, eligible, empty, parse, serialize, tombstones, added,
  enqueue, backlog, pendingCount, classify, run, nextAt, backoff};
});
