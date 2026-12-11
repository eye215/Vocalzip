/* 끊긴 연결 (#/link-repair), opened from the 기록 연결 점검 line on 저장 공간 관리. Owner approval 2026-12-06: dangling
 * references only; no record is deleted (rules: app/link-repair-model.js).
 *  Opening the screen writes nothing: it reads the record and, when it already exists, this device's repair copy.
 *  고치기 (one confirm that says what changes): 1) every row it will change is saved, exactly as it is, in this device's
 *  own IndexedDB (vocalzip_repair_v1, never the media store or the record) and read back; 2) the plan is made again and
 *  compared with that copy, synchronously; 3) all changes are written in ONE VZ.change (which stamps updatedAt, so they
 *  sync like any edit). 되돌리기 writes the saved rows back (a row changed since is left alone) and stays until the next
 *  repair. 백업 파일 받기 downloads those rows as JSON. */
(() => {
'use strict';
const VZ = window.VZ, R = window.VzipLinkRepair, esc = VZ.esc;
if (!R) return;
const scope = window.VzipAccountScope;
const DB_NAME = 'vocalzip_repair_v1' + (scope ? '_account_' + encodeURIComponent(scope.owner || 'unclaimed') : '');
const STORE = 'repairs';

/* ---------- this device's repair copies ---------- */
const req = r => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
function openDb() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE, {keyPath:'id'}); };
    r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); r.onblocked = () => reject(Error('blocked'));
  });
}
/** Does the database exist? Asked without opening it, so a first visit creates nothing. */
async function exists() {
  if (!window.indexedDB) return false;
  if (typeof indexedDB.databases !== 'function') return true;
  try { return (await indexedDB.databases()).some(d => d.name === DB_NAME); } catch { return true; }
}
async function put(rec) {
  const db = await openDb();
  try { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).put(rec); await new Promise((ok, no) => { tx.oncomplete = ok; tx.onerror = () => no(tx.error); tx.onabort = () => no(tx.error || Error('abort')); }); }
  finally { db.close(); }
}
async function get(id) { const db = await openDb(); try { return await req(db.transaction(STORE).objectStore(STORE).get(id)); } finally { db.close(); } }
/** The newest repair on this device (an attempt that wrote nothing is not one), or null. Never creates the database. */
async function latest() {
  if (!await exists()) return null;
  const db = await openDb();
  try { const all = await req(db.transaction(STORE).objectStore(STORE).getAll()); return all.filter(r => r && r.state !== 'failed').sort((a, b) => (b.at || 0) - (a.at || 0))[0] || null; }
  finally { db.close(); }
}

/* ---------- words ---------- */
const GROUPS = [
  ['homework.practices', '디렉션 · 연습 기록', '고치면 지운 디렉션을 ‘지켰어요’ 표시에서 빼서 같은 기록의 ‘지운 디렉션 보관’으로 옮겨요. 연습 시간·날짜·횟수는 그대로예요.'],
  ['homework.goals', '디렉션 · 오늘의 목표', '고치면 디렉션 연결만 풀고 내 목표로 남겨요. 제목·날짜·끝낸 표시는 그대로예요.'],
  ['planGoals', '끝난 계획의 남은 목표', '지워진 계획의 목표는 연결만 풀고 남겨요. 끝난 계획의 목표는 그 계획 화면이 세고 있어서 그대로 둬요.'],
  ['songs', '곡', '보기만 해요. 곡이 다시 돌아오면 저절로 이어져요.'],
  ['recordings', '지운 녹음', '보기만 해요. 그 녹음에 대한 결과라서 그대로 둬요.']
];
const groupOf = it => it.group.startsWith('songs.') ? 'songs' : it.group.startsWith('recordings.') ? 'recordings' : it.group.startsWith('planGoals.') ? 'planGoals' : it.group;
const time = ms => { const d = new Date(ms); return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
/** What 고치기 will change, in plain words (the confirm). */
function confirmText(changes) {
  const practices = changes.filter(c => c.list === 'practices'), hw = changes.filter(c => c.list === 'dailyGoals' && c.before.source === 'homework'), plans = changes.filter(c => c.list === 'dailyGoals' && c.before.source !== 'homework');
  const lines = [];
  if (practices.length) lines.push('· 연습 기록 ' + practices.length + '개: 지운 디렉션 ' + practices.reduce((n, c) => n + c.ids.length, 0) + '개를 ‘지켰어요’ 표시에서 빼서 같은 기록의 ‘지운 디렉션 보관’에 옮겨요. 연습 시간·날짜·횟수는 그대로예요.');
  if (hw.length) lines.push('· 오늘의 목표 ' + hw.length + '개: 지운 디렉션과의 연결을 풀고 내 목표로 남겨요. 제목·날짜·끝낸 표시는 그대로예요.');
  if (plans.length) lines.push('· 목표 ' + plans.length + '개: 지워진 집중 연습 계획과의 연결을 풀어요. 제목·날짜는 그대로예요.');
  return lines.join('\n') + '\n\n지우는 기록은 없어요. 곡·녹음·레슨·파일은 건드리지 않아요. 바꾸기 전 모습을 이 기기에 보관해서 되돌릴 수 있어요.';
}
function syncNote() {
  if (!window.vzipCloudSignedIn?.()) return '';
  let dirty = false; try { dirty = !!(scope?.storage || localStorage).getItem('vzip_account_dirty'); } catch { dirty = false; }
  const offline = navigator.onLine === false, pending = offline || dirty || window.vzipCloudSynced?.() === false;
  return pending ? (offline ? '지금 오프라인이에요. ' : '아직 클라우드에 올라가지 않은 변경이 있어요. ') + '그래도 고칠 수 있어요: 고친 내용은 다른 수정처럼 이 기기에 먼저 저장되고, 연결되면 함께 올라가요.'
    : '로그인 중이에요. 고친 내용은 다른 수정처럼 클라우드로 올라가서 다른 기기에도 반영돼요.';
}
function download(rows, at) {
  const day = VZ.ymd(new Date(at));
  const text = JSON.stringify({app:'VOCAL.zip', kind:'link-repair-backup', version:1, at, rows:rows.map(c => ({list:c.list, id:c.id, row:c.before}))}, null, 2);
  const url = URL.createObjectURL(new Blob([text], {type:'application/json'})), a = document.createElement('a');
  a.href = url; a.download = 'vocalzip-link-backup-' + day + '.json'; a.rel = 'noopener'; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 120000);
}

/* ---------- screen ---------- */
const today = () => VZ.today();
let busy = false;
function render() {
  const p = R.plan(VZ.db, {today:today()}), c = p.counts;
  const by = new Map(GROUPS.map(([k]) => [k, []]));
  for (const it of p.items) by.get(groupOf(it))?.push(it);
  const groups = GROUPS.filter(([k]) => by.get(k).length).map(([k, title, note]) => {
    const items = by.get(k), n = items.reduce((s, x) => s + x.n, 0), shown = items.slice(0, 200);
    return '<section data-link-group="' + esc(k) + '"><h2 class="sec">' + esc(title) + ' <span class="small muted" data-link-group-count>' + n + '건</span></h2>' +
      '<p class="small muted" style="margin:-4px 4px 8px">' + esc(note) + '</p><div class="list" data-link-items>' +
      shown.map(it => '<div class="item" data-link-item="' + esc(it.fix) + '" style="min-height:44px"><span class="item-main"><span class="item-title" style="font-size:15px;font-weight:550">' + esc(R.text(it)) + '</span>' +
        (it.fix === 'show' ? '<span class="item-sub">' + esc(R.WHY[it.why] || '그대로 둬요') + '</span>' : '') + '</span></div>').join('') +
      (items.length > shown.length ? '<p class="small muted" style="margin:8px 16px">외 ' + (items.length - shown.length) + '건</p>' : '') + '</div></section>';
  }).join('');
  const sync = syncNote();
  return '<div class="card stack" data-link-summary>' +
    '<p style="margin:0;font-size:20px;font-weight:700" data-link-total>' + (c.total ? '끊긴 연결 ' + c.total + '건' : '끊긴 연결이 없어요') + '</p>' +
    (c.total ? '<p class="small muted" style="margin:0" data-link-split>고칠 수 있는 것 ' + c.fixable + '건' + (c.shown ? ' · 그대로 두는 것 ' + c.shown + '건' : '') + '</p>' +
      '<p class="small muted" style="margin:0">지운 디렉션이나 계획을 아직 가리키는 기록이에요. 고쳐도 지우는 기록은 없고, 연결만 풀어서 따로 적어 둬요.</p>'
      : '<p class="small muted" style="margin:0">지운 디렉션·계획·곡·녹음을 가리키는 기록이 없어요.</p>') +
    (sync ? '<p class="small" style="margin:0" data-link-sync>' + esc(sync) + '</p>' : '') +
    (c.fixable ? '<div class="btn-row" style="flex-wrap:wrap"><button type="button" class="btn ghost" data-link-backup>백업 파일 받기</button><button type="button" class="btn" data-link-fix>고치기 (' + c.fixable + '건)</button></div>' : '') +
    '</div><div data-link-result></div>' + groups;
}
async function drawResult(main) {
  const host = main.querySelector('[data-link-result]'); if (!host) return;
  let rec = null; try { rec = await latest(); } catch { rec = null; }
  if (!host.isConnected) return;
  if (!rec) { host.innerHTML = ''; return; }
  // A copy saved just before the write (the page closed in between) counts as done when its rows read as fixed.
  const applied = rec.state === 'applied' || (rec.changes || []).some(c => { const row = (VZ.db[c.list] || []).find(x => x && String(x.id) === c.id); return row && R.same(row, c.after); });
  if (!applied) { host.innerHTML = ''; return; }
  const n = (rec.done || rec.changes).length, before = rec.countsBefore?.total ?? 0, after = rec.countsAfter?.total ?? R.plan(VZ.db, {today:today()}).counts.total;
  host.innerHTML = '<div class="card stack" style="margin-top:12px" data-link-done>' +
    (rec.undoneAt ? '<p style="margin:0;font-weight:700" data-link-result-title>되돌렸어요</p><p class="small muted" style="margin:0">' + esc(time(rec.undoneAt)) + ' · 기록 ' + (rec.undone || []).length + '개를 고치기 전 모습으로 돌렸어요.' + ((rec.undoStale || []).length ? ' 그 뒤에 바뀐 ' + rec.undoStale.length + '개는 그대로 뒀어요.' : '') + '</p>'
      : '<p style="margin:0;font-weight:700" data-link-result-title>고쳤어요 · 끊긴 연결 ' + before + '건 → ' + after + '건</p>' +
        '<p class="small muted" style="margin:0" data-link-result-sub>' + esc(time(rec.appliedAt || rec.at)) + ' · 기록 ' + n + '개를 바꿨어요. 바꾸기 전 모습은 이 기기에 있어요. 다음에 고치기를 할 때까지 되돌릴 수 있어요.</p>') +
    '<div class="btn-row" style="flex-wrap:wrap"><button type="button" class="btn ghost" data-link-result-backup>백업 파일 받기</button>' + (rec.undoneAt ? '' : '<button type="button" class="btn secondary" data-link-undo>되돌리기</button>') + '</div></div>';
  host.querySelector('[data-link-result-backup]').onclick = () => download(rec.changes, rec.at);
  host.querySelector('[data-link-undo]')?.addEventListener('click', () => undo(main, rec));
}
function redraw(main) { if (!main.isConnected) return; main.innerHTML = render(); wire(main); }
function wire(main) {
  main.querySelector('[data-link-backup]')?.addEventListener('click', () => download(R.plan(VZ.db, {today:today()}).changes, Date.now()));
  main.querySelector('[data-link-fix]')?.addEventListener('click', () => fix(main));
  drawResult(main);
}
async function fix(main) {
  if (busy) return;
  const first = R.plan(VZ.db, {today:today()});
  if (!first.changes.length) { VZ.toast('고칠 연결이 없어요.'); return; }
  if (!await VZ.confirm('끊긴 연결 고치기', confirmText(first.changes), {ok:'고치기'})) return;
  busy = true;
  try {
    // The rows the person was asked about are the rows written; if anything moved meanwhile, nothing is written.
    const moved = () => { VZ.toast('기록이 방금 바뀌었어요. 목록을 다시 확인해 주세요.', 'error'); redraw(main); };
    const p = R.plan(VZ.db, {today:today()});
    if (JSON.stringify(p.changes) !== JSON.stringify(first.changes)) { moved(); return; }
    const rec = {id:'repair:' + Date.now().toString(36) + ':' + Math.random().toString(36).slice(2, 6), at:Date.now(), version:1, state:'saved', countsBefore:p.counts, changes:p.changes};
    try {
      await put(rec);
      const back = await get(rec.id);
      if (JSON.stringify(back?.changes) !== JSON.stringify(rec.changes)) throw Error('copy');
    } catch {
      VZ.toast('이 기기에 되돌리기용 사본을 저장하지 못해서 고치지 않았어요. 기록은 그대로예요.', 'error'); return;
    }
    // From here to the write nothing waits: the record cannot change in between.
    if (JSON.stringify(R.plan(VZ.db, {today:today()}).changes) !== JSON.stringify(rec.changes)) {
      rec.state = 'failed'; try { await put(rec); } catch { /* an unapplied copy is never offered for 되돌리기 */ }
      moved(); return;
    }
    let res = null;
    const ok = VZ.change(db => { res = R.apply(db, rec.changes); }, {silent:true});
    if (!ok) { rec.state = 'failed'; try { await put(rec); } catch { /* as above */ } redraw(main); return; }
    Object.assign(rec, {state:'applied', appliedAt:Date.now(), done:res.done, stale:res.stale, countsAfter:R.plan(VZ.db, {today:today()}).counts});
    try { await put(rec); } catch { /* the rows are fixed; the screen still finds the saved copy */ }
    VZ.toast('끊긴 연결을 고쳤어요. ' + rec.countsBefore.total + '건 → ' + rec.countsAfter.total + '건');
    redraw(main);
  } finally { busy = false; }
}
async function undo(main, rec) {
  if (busy) return;
  if (!await VZ.confirm('되돌리기', '고치기 전 모습으로 기록 ' + (rec.done || rec.changes).length + '개를 되돌려요. 고친 뒤에 다시 바뀐 기록은 그대로 둬요.', {ok:'되돌리기'})) return;
  busy = true;
  try {
    let res = null;
    if (!VZ.change(db => { res = R.undo(db, rec.changes); }, {silent:true})) return;
    Object.assign(rec, {undoneAt:Date.now(), undone:res.done, undoStale:res.stale});
    try { await put(rec); } catch { /* the rows are back; only the note is missing */ }
    VZ.toast('되돌렸어요.' + (res.stale.length ? ' 그 뒤에 바뀐 ' + res.stale.length + '개는 그대로 뒀어요.' : ''));
    redraw(main);
  } finally { busy = false; }
}
VZ.route('link-repair', {title:'끊긴 연결', back:true, tab:'keep', noAutoRefresh:true,
  render, mount(main) { wire(main); }});
VZ.linkRepair = {latest, plan:() => R.plan(VZ.db, {today:today()}), DB_NAME};
})();
