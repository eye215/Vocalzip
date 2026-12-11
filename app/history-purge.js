/* 서버 백업 기록 정리 (T2-11, D3 · D9). The rules are in app/history-purge-model.js; this file only connects them.
 *
 *  · A delete the person taps (일지, 컨디션, 시도, 해결책, 문제 — anything that leaves a tombstone in those four lists through
 *    VZ.change) is remembered in a small queue in this app's local storage. Nothing else is written, and the delete
 *    itself never waits for this.
 *  · When signed in, the queue asks the server (window.vzipCloudHistoryPurge in cloud-sync.js) to drop those rows from
 *    the server's 복구용 백업 기록 (vocal_history), a page at a time. The server does it only for ids its own copy of the
 *    record already marks deleted, so the first try waits a few seconds for the normal sync; ids not there yet are asked
 *    again later. If the server function is not installed yet, nothing is said and the queue simply waits.
 *  · VZ.historyPurge.line(fallback): the one line a delete confirm says about the backup.
 *  · #/storage shows one card, only when the server function is there and some deletes from before this release are
 *    still in the backup: "지운 일지·컨디션을 백업 기록에서도 지우기" (asks first).
 * Off in 체험 모드 (no account there). */
(() => {
'use strict';
const VZ = window.VZ, M = window.VzipHistoryPurge;
if (!VZ || !M || window.VZIP_DEMO) return;
const store = () => window.VzipAccountScope?.storage || window.localStorage;
const load = () => { try { return M.parse(store().getItem(M.KEY)); } catch { return M.empty(); } };
const keep = s => { try { store().setItem(M.KEY, M.serialize(s)); } catch { /* full or blocked: the queue is only a helper */ } };
const owner = () => window.vzipCloudUserId?.() || '';
const signedIn = () => !!window.vzipCloudSignedIn?.();
const RECHECK = 6 * 3600e3, key = it => it.kind + '\n' + it.id;

let seen = M.tombstones(VZ.db), running = null, timer = 0;
/** Ids deleted on this device just now (a tap → VZ.change). Changes that came from another device are only noted. */
window.addEventListener('vzip:data-changed', e => {
  const now = M.tombstones(VZ.db), fresh = e.detail?.source === 'v6' ? M.added(seen, now) : [];
  seen = now;
  if (!fresh.length) return;
  const s = load(); if (M.enqueue(s, fresh, {owner:owner()})) { keep(s); later(6000); }
});

const stillDeleted = () => { const t = M.tombstones(VZ.db); return (kind, id) => !!t[kind]?.has(id); };
/** Is the server function there? Asked at most every few hours (and on the storage screen); false/null = not now. */
async function ready(force = false) {
  const s = load();
  if (!signedIn()) return null;
  if (!force && s.available !== null && Date.now() - s.checkedAt < RECHECK) return s.available;
  const ok = await window.vzipCloudHistoryPurgeReady?.().catch(() => null);
  if (ok === true || ok === false) { const t = load(); t.available = ok; t.checkedAt = Date.now(); keep(t); }
  return ok ?? null;
}
/** Work the queue now (one run at a time). Resolves to the model's result, or null when nothing could be tried. */
function work() {
  if (running) return running;
  running = (async () => {
    if (!signedIn() || !window.vzipCloudHistoryPurge) return null;
    // Asked first even with an empty queue, so the delete confirm knows which line is true.
    if (await ready() !== true) return null;
    const me = owner(), s = load();
    if (!M.pendingCount(s, me)) return null;
    const at = new Set(s.items.map(key));
    // Kept after every page (page size, where the pass is), so closing the app mid-way loses nothing. A delete made
    // while the server answered is in the stored queue: it is kept beside this run's results.
    const save = () => { const kept = new Set(s.items.map(key)); const copy = {...s, items:[...s.items]};
      for (const it of load().items) if (!at.has(key(it)) && !kept.has(key(it))) copy.items.push(it);
      keep(copy); };
    const r = await M.run(s, {rpc:window.vzipCloudHistoryPurge, owner:me, isDeleted:stillDeleted(), onPage:save});
    save();
    return r;
  })().catch(() => null).then(r => { running = null; plan(r); return r; });
  return running;
}
/** The next try: soon after a delete; after a run, when the earliest waiting item is due (at most an hour ahead).
 * Nothing tried (signed out, no server function, empty queue): wait for a sign-in, a sync, the network or a delete. */
function later(ms) { clearTimeout(timer); timer = setTimeout(work, Math.max(1000, ms)); }
function plan(r) {
  if (!r || r.stopped === 'session' || r.stopped === 'missing') return;
  if (r.stopped === 'budget') { later(2000); return; }
  if (r.stopped === 'sync') { later(60e3); return; }
  const at = M.nextAt(load(), owner());
  if (at !== Infinity) later(Math.min(3600e3, Math.max(5000, at - Date.now())));
}
window.addEventListener('vzip:cloud-synced', () => later(3000));
window.addEventListener('online', () => later(5000));
window.addEventListener('vzip:auth-changed', () => { seen = M.tombstones(VZ.db); later(8000); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') later(5000); });
later(10000);

/* ---------- the words ---------- */
const LINE = '서버 백업 기록에서도 지워요.';
/** The confirm's line about the backup: LINE when the server function is there for this login, else `fallback`. */
function line(fallback = '') { const s = load(); return signedIn() && s.available === true ? LINE : fallback; }

/* ---------- #/storage: the one-time catch-up ---------- */
const BUTTON = '지운 일지·컨디션을 백업 기록에서도 지우기';
const html = () => '<div data-history-purge></div>';
async function mount(main) {
  const host = main?.querySelector('[data-history-purge]'); if (!host) return;
  const draw = (body = '') => {
    if (!host.isConnected) return;
    const n = M.backlog(load(), VZ.db).length;
    if (!n && !body) { host.innerHTML = ''; return; }
    host.innerHTML = '<h2 class="sec">지운 기록의 백업</h2><div class="card stack" data-history-purge-card>' +
      (n ? '<p class="small muted" style="margin:0" data-history-purge-note>예전에 지운 일지·컨디션·발성 감각·디렉션 기록 ' + n + '개가 서버의 복구용 백업 기록에 남아 있을 수 있어요. 녹음·곡·연습·레슨은 건드리지 않아요.</p>' +
        '<button type="button" class="btn ghost" data-history-purge-run>' + BUTTON + '</button>' : '') + body + '</div>';
    host.querySelector('[data-history-purge-run]')?.addEventListener('click', () => start(n));
  };
  const start = async n => {
    if (!await VZ.confirm('백업 기록에서도 지우기', '이미 지운 일지·컨디션·발성 감각·디렉션 기록 ' + n + '개를 서버의 복구용 백업 기록에서도 지울까요?\n지금 앱에 있는 기록·녹음·곡·연습·레슨은 그대로예요.\n백업에서 지운 내용은 되돌릴 수 없어요.', {ok:'지우기', danger:true})) return;
    const s = load(); M.enqueue(s, M.backlog(s, VZ.db), {owner:owner()}); keep(s);
    draw('<p class="small" style="margin:0" data-history-purge-status>백업 기록을 정리하는 중이에요…</p>');
    if (running) await running; // a run that started before the tap did not see these: run again
    const r = await work(), left = M.pendingCount(load(), owner());
    const rest = left ? ' ' + left + '개는 아직 서버에 반영되지 않아 나중에 다시 해요.' : '';
    const said = !r ? '지금은 서버에 연결하지 못했어요. 나중에 다시 해요.'
      : r.stopped === 'budget' ? '정리하는 중이에요. 남은 것은 잠시 뒤에 이어서 해요.'
      : r.stopped === 'timeout' ? (r.cleaned ? r.cleaned + '개를 지웠어요. ' : '') + '백업 기록이 커서 조금씩 정리하고 있어요. 앱을 열 때마다 이어서 해요.'
      : r.cleaned ? r.cleaned + '개를 백업 기록에서 지웠어요.' + rest
      : r.stopped ? '지금은 서버에서 정리하지 못했어요. 나중에 다시 해요.'
      : left ? '아직 서버에 반영되지 않은 기록이에요. 동기화된 뒤 다시 해요.' : '백업 기록에 지울 것이 없었어요.';
    VZ.toast(said, r && !r.stopped && !left ? undefined : 'error');
    draw('<p class="small" style="margin:0" data-history-purge-status>' + VZ.esc(said) + '</p>');
  };
  if (!M.backlog(load(), VZ.db).length) return;
  if (await ready(true) !== true) return;
  draw();
}

VZ.historyPurge = {line, html, mount, run:work, ready};
})();
