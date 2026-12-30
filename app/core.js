/* VOCAL.zip v6 core: data store (same localStorage schema as v5), helpers, sheet/toast, router. */
(() => {
'use strict';
const localStorage = window.VzipAccountScope?.storage || window.localStorage;

const KEY = 'vocal-zip_mvp_v1';
// The last five are the planner's (T1-08 등록 릴리스): read as empty lists, stamped and tombstoned like the rest. journals and conditions are written by app/journal-model.js · app/condition-model.js (Phase 2); the other three by nothing yet.
const ARRAYS = ['categories', 'songs', 'lessons', 'assignments', 'practices', 'comparisonReports', 'performances', 'dailyGoals', 'practicePlans', 'videoFeedback', 'scoreAnnotations', 'monthlyGrowthReports', 'monthlyAiReports', 'overallAiReports', 'vocalPlanReports', 'journals', 'conditions', 'discoveries', 'skillRatings', 'issues'];
const DEFAULTS = {categories:[{id:'c1',name:'발성',items:['립트릴','허밍','패사지오']},{id:'c2',name:'호흡',items:['복식호흡','호흡 유지']},{id:'c3',name:'곡 연습',items:['음정 교정','프레이징','감정 표현']}],songs:[],lessons:[],assignments:[],practices:[],comparisonReports:[]};
const VZ = window.VZ = {version:'6.0'};

/* ---------- data ---------- */
function read() {
  let data = null;
  try { data = JSON.parse(localStorage.getItem(KEY)); } catch { data = null; }
  if (!data || typeof data !== 'object') data = structuredClone(DEFAULTS);
  for (const k of ARRAYS) if (!Array.isArray(data[k])) data[k] = k === 'categories' && !data[k] ? structuredClone(DEFAULTS.categories) : [];
  // 앱 기록 줄이기 (app/rows.js): a kind kept in the row store is joined in here, so every screen reads VZ.db as before.
  try { window.VzipRows?.compose?.(data); } catch (error) { console.warn(error); }
  return data;
}
let db = read();
Object.defineProperty(VZ, 'db', {get: () => db});
let writing = false;
let accountFrozen=false;
window.VzipAccountScope?.beforeLeave(()=>{accountFrozen=true;});
/** Apply a mutation; on storage failure restore the previous state and report false. */
/** Mark changed records with updatedAt and remember deliberately removed ids, so a cloud
 * merge (data-merge.js) never brings back what the user deleted nor drops what they added. */
const TRACKED = new Set(ARRAYS);
const text = value => JSON.stringify(value);
/* One save reads every record as JSON text once before the change and once after it. Those texts tell which records
 * changed (updatedAt) and which were removed (deleted / deletedAt), make up the stored text — the same characters
 * JSON.stringify(db) writes — and rebuild the previous state only when a save fails. Before this, every save cloned
 * the whole store and turned it into text three times. */
/** The store as texts, in key order: tracked lists row by row (with each row's id), everything else whole.
 * A row is written the way JSON.stringify writes an array item: a hole, undefined or a function is null. */
function snapshot(data) {
  return Object.keys(data).map(key => {
    const list = data[key];
    if (!TRACKED.has(key) || !Array.isArray(list)) return {key, whole:text(list)};
    const rows = new Array(list.length), ids = new Array(list.length);
    // By index, not map(): map() skips holes and would leave them without a text or an id.
    for (let i = 0; i < list.length; i++) { const x = list[i]; rows[i] = text(x) ?? 'null'; ids[i] = x && x.id != null ? String(x.id) : null; }
    return {key, rows, ids};
  });
}
// A key whose value has no JSON text (undefined, a function) is left out, as JSON.stringify leaves it out.
const storeText = parts => '{' + parts.filter(p => p.rows || p.whole !== undefined).map(p => text(p.key) + ':' + (p.rows ? '[' + p.rows.join(',') + ']' : p.whole)).join(',') + '}';
/** Stamp changed records, remember removed ids, and return the text to store. `before` is snapshot(db) taken before the change. */
function stampedText(before, after) {
  const now = Date.now(), parts = new Map();
  const beforeRows = new Map(before.filter(p => p.rows).map(p => [p.key, p]));
  for (const k of ARRAYS) {
    // id → texts of the record before the change, in list order. Older data can hold one id twice, and screens edit
    // the first copy they find: each copy is compared with its own previous version (the nth copy of an id with the
    // nth copy before) and stamped only when that copy itself changed. An untouched copy is never stamped (stamping a
    // stale copy on every save made it win the next merge); an edited copy is, whichever it is, so the edit wins.
    // Copies are never removed here.
    const old = new Map(), was = beforeRows.get(k);
    if (was) for (let i = 0; i < was.ids.length; i++) { const id = was.ids[i]; if (id === null) continue; if (!old.has(id)) old.set(id, []); old.get(id).push(was.rows[i]); }
    const ids = new Set(), list = after[k];
    if (Array.isArray(list)) {
      const rows = new Array(list.length), nth = new Map();
      for (let i = 0; i < list.length; i++) {
        const x = list[i];
        let row = text(x) ?? 'null';
        if (x && x.id != null) {
          const id = String(x.id), n = nth.get(id) || 0;
          nth.set(id, n + 1); ids.add(id);
          if (old.get(id)?.[n] !== row) { x.updatedAt = now; row = text(x) ?? 'null'; }
        }
        rows[i] = row;
      }
      parts.set(k, rows);
    } else { const nth = new Map(); for (const x of list || []) {
      if (!x || x.id == null) continue;
      const id = String(x.id), n = nth.get(id) || 0; nth.set(id, n + 1); ids.add(id);
      if (old.get(id)?.[n] !== text(x)) x.updatedAt = now;
    } }
    const removed = [...old.keys()].filter(id => !ids.has(id));
    if (removed.length) {
      after.deleted ||= {}; after.deleted[k] = [...new Set([...(after.deleted[k] || []), ...removed])];
      // Each tombstone also records when it was made and which version of the row this device saw (its updatedAt):
      // an edit made on another device that this deletion never saw wins the merge (data-merge.js). Kept beside
      // the id list so older app versions still read deleted[k] unchanged.
      after.deletedAt ||= {}; const at = after.deletedAt[k] = {...(after.deletedAt[k] || {})};
      // seen: the newest version of the row this device had (the highest updatedAt among its copies).
      // A song brought back earlier (songsRestored): deleting it again is later than that, whatever this device's clock says.
      const back = k === 'songs' && after.songsRestored || {};
      for (const id of removed) at[id] = {at:Math.max(now, (Number(back[id]) || 0) + 1), seen:Math.max(0, ...old.get(id).map(row => Number(JSON.parse(row)?.updatedAt) || 0))};
    }
  }
  // 앱 기록 줄이기 (app/rows.js): the rows of a kind kept in the row store leave the stored text only once IndexedDB holds
  // that exact version; until then they stay here. lastParts keeps every row's text for the copy into IndexedDB.
  lastParts = new Map(parts);
  const Rows = globalThis.VzipRows;
  if (Rows?.kinds) for (const k of Rows.kinds) if (parts.has(k)) parts.set(k, Rows.stored(after, k, after[k], parts.get(k)));
  // Everything else (settings, deleted, deletedAt …) is read after stamping, which may have just changed it.
  return storeText(Object.keys(after).map(key => parts.has(key) ? {key, rows:parts.get(key)} : {key, whole:text(after[key])}));
}
let lastParts = null;
const quotaError = error => error?.name === 'QuotaExceededError' || error?.code === 22 || /quota|exceeded/i.test(error?.message || '');
const write = stored => { rev++; if(window.VzipAccountScope)localStorage.setItem('vzip_account_dirty','1'); localStorage.setItem(KEY, stored); };
VZ.change = (mutate, {silent, homework = true} = {}) => {
  if(accountFrozen)return false;
  let before = null, stored;
  try {
    before = snapshot(db);
    // 디렉션 = 숙제 (app/direction-homework-model.js): which 디렉션 / 체크 rows exist before, so a new 디렉션 gets its
    // homework in this same change (and an undo that removes it takes that untouched homework too). {homework:false}: a
    // merge of rows made elsewhere (a backup) — those are not new 디렉션 or 체크 of this moment, so nothing is added.
    const H = homework ? window.VzipDirectionHomework : null; let hw = null;
    try { hw = H?.pre ? H.pre(db) : null; } catch { hw = null; }
    mutate(db);
    VZ.homeworkLast = null;
    if (hw) try { VZ.homeworkLast = H.post(db, hw, {today:VZ.today(), now:Date.now(), uid:VZ.uid, due:VZ.taskDefaultDue?.() || ''}); } catch (error) { console.warn(error); }
    window.VzipArchive?.reconcile(db);
    stored = stampedText(before, db);
    write(stored);
  } catch (error) {
    /* Storage full (T1-03, 2026-11-30). Synchronous, so this call's answer is the real one: copies that are not the record
     * and whose IndexedDB copy was already checked (app/device-store.js keeps their list) are removed, and the write is
     * tried once more, now. Otherwise — or if that fails too — the existing error, and the move to IndexedDB starts in
     * the background so a later save has room. The change itself is never written later on its own. */
    let failure = error;
    if (stored !== undefined && quotaError(error)) {
      let freed = 0; try { freed = window.VzipDeviceStore?.releaseVerified?.() || 0; } catch { freed = 0; }
      if (freed > 0) { try { write(stored); failure = null; } catch (again) { failure = again; } }
    }
    if (failure) {
      // Back to the state before the change, rebuilt from its text (the store is JSON: this is what a reload would read).
      if (before) { db = JSON.parse(storeText(before)); rev++; }
      saveFailed(failure, {silent});
      if (quotaError(failure)) window.VzipDeviceStore?.migrate?.('quota').catch(() => {});
      return false;
    }
  }
  try { window.VzipRows?.afterWrite?.(db, lastParts); } catch (error) { console.warn(error); }
  lastParts = null;
  writing = true;
  try { window.dispatchEvent(new CustomEvent('vzip:data-changed', {detail:{source:'v6'}})); } finally { writing = false; }
  if (!silent) VZ.render();
  return true;
};
/** Counts every write of the record (and every revert): with the identity of db (a new object on each read), a result worked
 *  out from db can be kept until either changes. Declared here, after VZ.change: write() only runs once this file has loaded. */
let rev = 0;
VZ.dataRev = () => rev;
/** The row store changed (loaded, or rows pulled from the cloud): read the record again with it joined. Writes nothing. */
VZ.rowsRecompose = () => {
  db = read();
  writing = true;
  try { window.dispatchEvent(new CustomEvent('vzip:data-changed', {detail:{source:'cloud-merge'}})); } finally { writing = false; }
  // Before the first screen is drawn, the screens are not all registered yet (app.js draws the first one with this record).
  if (shown) VZ.softRender();
};
/** 저장 실패 안내 (2026-11-25: "저장하지 못했어요" kept coming back on 내 곡 with no way to tell why). Says which of the
 * two it is — this device's app storage is full (with how much the app keeps here and its largest part), or the change
 * itself failed (with the error) — and says it once a minute, not on every automatic save. Nothing is deleted or sent. */
VZ.storageReport = () => {
  const store = window.localStorage, rows = [];
  try { for (let i = 0; i < store.length; i++) { const k = store.key(i), v = store.getItem(k) || ''; rows.push({key:k, bytes:(k.length + v.length) * 2}); } } catch { /* unreadable: report nothing */ }
  rows.sort((a, b) => b.bytes - a.bytes);
  return {bytes:rows.reduce((n, r) => n + r.bytes, 0), rows};
};
const mb = bytes => (bytes / 1048576).toFixed(1) + 'MB';
let lastSaveNote = {text:'', at:0};
function saveFailed(error, {silent} = {}) {
  console.error(error);
  const full = error?.name === 'QuotaExceededError' || error?.code === 22 || /quota|exceeded/i.test(error?.message || '');
  let text;
  if (full) {
    const r = VZ.storageReport();
    text = '이 기기의 앱 저장 공간이 가득 차서 저장하지 못했어요 (' + mb(r.bytes) + '). 지금까지 저장된 기록은 그대로예요. 설정 › 저장 공간에서 무엇이 큰지 볼 수 있어요.';
  } else text = '저장하지 못했어요 (' + String(error?.name || 'Error') + ': ' + String(error?.message || error).slice(0, 80) + '). 지금까지 저장된 기록은 그대로예요.';
  const now = Date.now();
  if (silent && lastSaveNote.text === text && now - lastSaveNote.at < 60000) return;
  lastSaveNote = {text, at:now};
  VZ.toast(text, 'error');
}
function reload() { db = read(); try { window.VzipRows?.observe?.(db); } catch (error) { console.warn(error); } VZ.softRender(); }
window.addEventListener('vzip:data-changed', () => { if (!writing) reload(); });
window.addEventListener('storage', e => { if (e.key === (window.VzipAccountScope?.key(KEY)||KEY)) reload(); });

/* ---------- helpers ---------- */
VZ.uid = () => crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2);
VZ.esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad = n => String(n).padStart(2, '0');
VZ.ymd = (d = new Date()) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
// "Today" is the day in the person's time zone: settings.timeZone when set, else the device's (app/local-day.js).
// It moves only what today and the period boundaries are; stored dates are never recomputed from it.
window.VzipLocalDay?.useSettings(() => db?.settings?.timeZone);
VZ.today = () => window.VzipLocalDay ? window.VzipLocalDay.today() : VZ.ymd(new Date());
/** The day shown for a record that has only a timestamp (display only — never written back). */
VZ.dayOfMs = ms => window.VzipLocalDay ? window.VzipLocalDay.dayOf(ms) : Number(ms) > 0 ? VZ.ymd(new Date(Number(ms))) : '';
VZ.parseYmd = s => { const [y, m, d] = String(s || '').split('-').map(Number); return y ? new Date(y, (m || 1) - 1, d || 1) : null; };
const DOW = ['일','월','화','수','목','금','토'];
VZ.dateLabel = (s, withYear) => { const d = VZ.parseYmd(s); if (!d) return '날짜 미상'; return (withYear || d.getFullYear() !== new Date().getFullYear() ? d.getFullYear() + '년 ' : '') + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + DOW[d.getDay()] + ')'; };
VZ.msLabel = ms => Number.isFinite(ms) && ms > 0 ? VZ.dateLabel(VZ.dayOfMs(ms)) : '날짜 미상';
VZ.daysBetween = (a, b) => Math.round((VZ.parseYmd(b) - VZ.parseYmd(a)) / 86400000);
VZ.relDay = s => { const n = VZ.daysBetween(VZ.today(), s); if (!Number.isFinite(n)) return ''; return n === 0 ? '오늘' : n === 1 ? '내일' : n === -1 ? '어제' : n > 0 ? n + '일 후' : -n + '일 전'; };
VZ.dday = s => { const n = VZ.daysBetween(VZ.today(), s); return n === 0 ? 'D-DAY' : n > 0 ? 'D-' + n : 'D+' + -n; };
VZ.clock = sec => { sec = Math.max(0, Math.round(sec || 0)); const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60; return (h ? h + ':' + pad(m) : m) + ':' + pad(s); };
// One set of one-tap practice-time chips (minutes) for every "얼마나 연습했나요?" place: the goal time sheet,
// the saved-take card and the practice-log sheet. A preselected time that is not a chip shows in the number field.
VZ.PRACTICE_MINUTE_CHIPS = Object.freeze([5, 10, 20, 30, 60]);
VZ.minutes = min => { min = Math.round(min || 0); return min >= 60 ? Math.floor(min / 60) + '시간' + (min % 60 ? ' ' + min % 60 + '분' : '') : min + '분'; };
VZ.size = b => b > 1048576 ? (b / 1048576).toFixed(b > 104857600 ? 0 : 1) + 'MB' : Math.max(1, Math.round(b / 1024)) + 'KB';
// A lesson brought in from 레슨비 정산 has no real time: its 00:00 start is a placeholder (shown as 시간 미정).
VZ.timeRange = l => l.importedFrom === 'billing' && l.startTime === '00:00' ? '' : [l.startTime, l.endTime].filter(Boolean).join(' – ');

/* ---------- domain ---------- */
VZ.song = id => db.songs.find(s => s.id === id);
VZ.songTitle = id => { const s = VZ.song(id); return s ? s.title : ''; };
/** Newest registered first: by created time when known, otherwise by save order (new songs are appended). */
VZ.songsNewest = () => db.songs.map((s, i) => [s, i]).sort((a, b) => (b[0].created || 0) - (a[0].created || 0) || b[1] - a[1]).map(x => x[0]);
VZ.songLabel = s => s ? s.title + (s.show ? ' — ' + s.show : '') : '';
/** Legacy lessons were written after the lesson happened, so a missing status means completed. */
VZ.lessonStatus = l => l.status || 'done';
VZ.lessonSongIds = l => [...new Set([...(l.songIds || []), l.songId].filter(Boolean))];
VZ.statusLabel = {scheduled:'예정', done:'완료', cancelled:'취소'};
VZ.statusBadge = st => '<span class="badge ' + ({scheduled:'accent', done:'ok', cancelled:'danger'}[st] || '') + '">' + VZ.statusLabel[st] + '</span>';
VZ.lessonSort = (a, b) => (a.date || '').localeCompare(b.date || '') || (a.startTime || '').localeCompare(b.startTime || '');
VZ.nextLesson = () => db.lessons.filter(l => VZ.lessonStatus(l) === 'scheduled' && (l.date || '') >= VZ.today()).sort(VZ.lessonSort)[0];
VZ.taskLessons = t => t.lessonIds || (t.lessonId ? [t.lessonId] : []);
VZ.taskSongId = t => t.songId || VZ.taskLessons(t).map(id => db.lessons.find(l => l.id === id)?.songId).find(Boolean) || '';
// Recording length is evidence, not performed practice time. Legacy stored minutes remain a fallback.
VZ.practiceMinutes = p => window.VzipPracticeTime.actualMinutes(p);
// live(practices): one row per id, deleted ids left out — the one definition every time total and count uses.
// Worked out once per version of the record (홈 asked for it many times per drawing); each caller gets its own array.
let entriesMemo = null;
VZ.timeEntries = (_media = []) => {
  if (!entriesMemo || entriesMemo.db !== db || entriesMemo.rev !== rev) entriesMemo = {db, rev, rows:window.VzipPracticeTime.entries(window.VzipPracticeTime.live(db))};
  return entriesMemo.rows.slice();
};
/** Practice count (D2): deduped practice records with at least 1 minute of actual practice. */
VZ.practiceCount = rows => window.VzipPracticeTime.practiceCount(rows);
/** One wording for a reference whose record is gone (display only; the reference itself is kept). */
VZ.MISSING = Object.freeze({homework:'삭제된 디렉션', lesson:'삭제된 레슨', song:'곡 미지정'});
VZ.songName = id => VZ.songTitle(id) || VZ.MISSING.song;
VZ.sumMinutes = entries => entries.reduce((a, e) => a + e.minutes, 0);
VZ.addSong = (title, show = '') => {
  title = String(title || '').trim();
  if (!title) return null;
  const existing = db.songs.find(s => s.title.trim().toLowerCase() === title.toLowerCase() && (s.show || '') === show);
  if (existing) return existing;
  const song = {id: VZ.uid(), title, show: String(show || '').trim(), created: Date.now()};
  return VZ.change(d => d.songs.push(song), {silent:true}) ? song : null;
};
/** Last activity per song id across practices, recordings and lessons. */
VZ.songActivity = (media = []) => {
  const map = new Map();
  const today = VZ.today();
  const bump = (id, date) => { if (!id || !date || date > today) return; if (!map.has(id) || map.get(id) < date) map.set(id, date); };
  db.practices.forEach(p => bump(p.songId, p.date));
  db.lessons.filter(l => VZ.lessonStatus(l) === 'done').forEach(l => VZ.lessonSongIds(l).forEach(id => bump(id, l.date)));
  media.forEach(m => bump(m.songId, VZ.media?.dateOf(m) || ''));
  return map;
};

/* ---------- UI primitives ---------- */
let toastTimer;
VZ.toast = (message, kind = '') => {
  document.querySelector('.toast')?.remove();
  const el = document.createElement('div');
  el.className = 'toast ' + kind; el.setAttribute('role', kind === 'error' ? 'alert' : 'status'); el.textContent = message;
  document.body.append(el); clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), kind === 'error' ? 5000 : 2600);
};
window.vzipNotice = m => VZ.toast(m);
window.vzipSetPracticeBusy = () => {};

const sheets = [];
/* 시트 뒤 화면 막기 (1.0 점검 P2 #8): while a sheet is open, everything else on the page is inert — not read by a screen
 * reader, not reachable with Tab, not tappable — so "곡 추가" behind the sheet is not a second "곡 추가". Only the top
 * sheet is live; a sheet under another one is inert too. Toasts stay live (they are announced). Only what this code made
 * inert is made live again: something inert for its own reason (account-scope's boot cover) is left as it is. */
const syncInert = () => {
  const top = sheets.at(-1)?.back || null;
  for (const child of document.body.children) {
    if (/^(SCRIPT|STYLE|LINK|TEMPLATE)$/.test(child.tagName)) continue;
    const off = !!top && child !== top && !child.classList.contains('toast');
    if (off && !child.inert) { child.inert = true; child.dataset.vzSheetInert = '1'; }
    else if (!off && child.dataset.vzSheetInert) { child.inert = false; delete child.dataset.vzSheetInert; }
  }
};
/* iOS Safari scrolls the page behind a sheet unless the body is pinned; the scroll position comes back on close.
 * The on-screen keyboard shrinks the visual viewport: sheets get that much bottom room (--kb) so fields stay visible. */
let lockedY = 0;
const lockPage = () => {
  if (document.body.classList.contains('sheet-lock')) return;
  lockedY = scrollY; document.body.style.top = -lockedY + 'px'; document.body.classList.add('sheet-lock');
};
const unlockPage = () => {
  if (!document.body.classList.contains('sheet-lock')) return;
  document.body.classList.remove('sheet-lock'); document.body.style.top = ''; scrollTo(0, lockedY);
};
const vv = window.visualViewport;
if (vv) {
  // The keyboard is only up while a text field has focus. Without that check a viewport value left over from the
  // keyboard (iOS does not always report the close) kept full pages shrunk with the save button hidden.
  const typing = () => { const a = document.activeElement; return !!a && (a.isContentEditable || /^(TEXTAREA|SELECT)$/.test(a.tagName) || (a.tagName === 'INPUT' && !/^(button|checkbox|radio|range|submit|reset|file|color|image)$/i.test(a.type))); };
  const kb = () => {
    const h = typing() ? Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop)) : 0;
    document.documentElement.style.setProperty('--kb', h > 80 ? h + 'px' : '0px');
    document.documentElement.classList.toggle('vz-keyboard-open', h > 80);
    document.documentElement.style.setProperty('--vv-top', Math.round(vv.offsetTop) + 'px');
    document.documentElement.style.setProperty('--vv-height', Math.round(vv.height) + 'px');
    // The page itself stays put; bring the field being typed into above the keyboard inside the page's own scroll.
    if (h > 80) {
      const field = document.activeElement, body = field?.closest?.('.sheet-page .sheet-body');
      if (body) requestAnimationFrame(() => {
        const r = field.getBoundingClientRect(), b = body.getBoundingClientRect(), limit = Math.min(b.bottom, innerHeight - h) - 16;
        if (r.bottom > limit) body.scrollTop += Math.min(r.bottom - limit, Math.max(0, r.top - b.top - 16));
        else if (r.top < b.top) body.scrollTop -= b.top - r.top + 16;
      });
    }
  };
  vv.addEventListener('resize', kb); vv.addEventListener('scroll', kb);
  addEventListener('resize', kb); addEventListener('focusin', kb);
  // iOS reports the keyboard closing late (or not at all): check again after a field lets go.
  addEventListener('focusout', () => { for (const ms of [0, 250, 600]) setTimeout(kb, ms); });
  kb();
}
/** Full-page workflow by default; short action menus and confirmations are explicit variants. */
/** A page sheet with a form and a save button asks before X / backdrop / Escape / back throws away edits
 * (confirmClose:false, or setting VZ.setGuard while mounting, for sheets that ask themselves; dirtyState() adds state kept outside form fields). */
VZ.sheet = ({title, body, foot = '', onMount, onClose, label, variant = 'page', anchor, confirmClose = true, dirtyState, closeNote}) => {
  const previous = document.activeElement;
  const back = document.createElement('div');
  back.className = 'sheet-back sheet-' + variant;
  back.innerHTML = '<section class="sheet" role="dialog" aria-modal="true" aria-label="' + VZ.esc(label || title) + '"><div class="sheet-grab"></div><header class="sheet-head"><button type="button" class="icon-btn" data-close aria-label="돌아가기"><i class="ph ph-arrow-left"></i></button><h2>' + VZ.esc(title) + '</h2><span aria-hidden="true"></span></header><div class="sheet-body">' + body + '</div>' + (foot ? '<footer class="sheet-foot">' + foot + '</footer>' : '') + '</section>';
  const el = back.querySelector('.sheet');
  // Focus once, synchronously below. A queued native autofocus in WebKit can otherwise
  // steal focus after the user has already moved to a different field in this sheet.
  const autofocus = el.querySelector('[autofocus]');
  el.querySelectorAll('[autofocus]').forEach(field => field.removeAttribute('autofocus'));
  let closed = false;
  const close = () => {
    if (closed) return; closed = true; back.remove();
    sheets.splice(sheets.indexOf(api), 1);
    syncInert();
    if (!sheets.length) unlockPage();
    onClose?.(); if (previous?.isConnected) previous.focus();
    // A refresh that waited for this sheet runs now — unless the caller already redrew the screen meanwhile (save
    // sheets do, right after closing). A second redraw 50 ms later replaced the buttons under a finger: a press that
    // started before it and ended after it was dropped.
    if (!sheets.length && VZ.pendingRender) setTimeout(() => { if (VZ.pendingRender) VZ.softRender(); }, 50);
  };
  // Unsaved edits: something in the sheet was used and its fields no longer match what they were when it opened.
  let baseline = null, touched = false;
  const signature = () => JSON.stringify([...el.querySelectorAll('.sheet-body input,.sheet-body textarea,.sheet-body select')]
    .filter(f => !f.matches('[type=search],[type=button],[type=submit],[type=reset],[data-q],[data-search]'))
    .map(f => f.type === 'checkbox' || f.type === 'radio' ? f.checked : f.type === 'file' ? f.files.length : f.value)) + '|' + (dirtyState?.() ?? '');
  const dirty = () => { try { return !closed && baseline !== null && touched && signature() !== baseline; } catch { return false; } };
  const dismiss = () => {
    if (closed) return;
    if (!dirty()) { close(); if (variant === 'page') VZ.toast('취소했어요.'); return; }
    if (!discardAsking) VZ.confirmDiscard(note()).then(ok => { if (ok) { close(); VZ.toast('취소했어요.'); } });
  };
  const note = () => { try { return (typeof closeNote === 'function' ? closeNote() : closeNote) || ''; } catch { return ''; } };
  const api = {el, back, close, dirty, closeNote:note};
  back.addEventListener('click', e => { if (e.target === back || e.target.closest('[data-close]')) dismiss(); });
  back.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); dismiss(); }
    if (e.key === 'Tab') {
      const nodes = [...el.querySelectorAll('button,input,select,textarea,a[href],[tabindex]:not([tabindex="-1"])')].filter(n => !n.disabled && n.offsetParent);
      if (!nodes.length) return;
      if (e.shiftKey && document.activeElement === nodes[0]) { e.preventDefault(); nodes.at(-1).focus(); }
      else if (!e.shiftKey && document.activeElement === nodes.at(-1)) { e.preventDefault(); nodes[0].focus(); }
    }
  });
  document.body.append(back); if (variant !== 'menu') lockPage();
  sheets.push(api); syncInert();
  // A sheet that sets its own leave question while mounting (VZ.setGuard) asks by itself: no second question here.
  const guardBefore = guard;
  onMount?.(el, close);
  if (guard !== guardBefore) confirmClose = false;
  if (variant === 'page' && !foot) {
    const form = el.querySelector('.sheet-body form');
    const submit = form?.querySelector('button[type="submit"],input[type="submit"]');
    if (submit && !form.matches('[data-add-cat],[data-add-item]')) {
      if (!form.id) form.id = 'vz-page-form-' + Math.random().toString(36).slice(2);
      submit.setAttribute('form', form.id);
      const footer = document.createElement('footer'); footer.className = 'sheet-foot';
      footer.append(submit); el.append(footer);
    }
  }
  if (variant === 'page') {
    const form = el.querySelector('.sheet-body form:not([data-add-cat]):not([data-add-item])');
    const submit = el.querySelector('.sheet-foot button[type="submit"],.sheet-foot input[type="submit"]');
    if (form && submit) {
      el.classList.add('sheet-form-page');
      const sync = () => {
        if (submit.disabled && !submit.dataset.vzRequiredDisabled) return;
        const missing = [...form.querySelectorAll('[required]')].some(field => !field.disabled && (!field.checkValidity() || ((field.matches('input[type="text"],input[type="search"],textarea')) && !field.value.trim())));
        submit.disabled = missing;
        if (missing) submit.dataset.vzRequiredDisabled = 'true'; else delete submit.dataset.vzRequiredDisabled;
      };
      form.addEventListener('input',sync); form.addEventListener('change',sync); sync();
    }
  }
  if (variant === 'page' && confirmClose && el.classList.contains('sheet-form-page')) {
    for (const type of ['input', 'change', 'click']) el.querySelector('.sheet-body').addEventListener(type, () => { touched = true; });
    baseline = signature();
  }
  if (variant === 'menu') {
    const target = anchor || previous;
    const rect = target?.getBoundingClientRect?.();
    const width = Math.min(304, innerWidth - 28), height = el.getBoundingClientRect().height;
    const left = Math.max(14, Math.min(innerWidth - width - 14, (rect?.right || innerWidth - 14) - width));
    const below = (rect?.bottom || 0) + 8;
    const top = below + height <= innerHeight - 12 ? below : Math.max(12, (rect?.top || innerHeight) - height - 8);
    el.style.width = width + 'px'; el.style.left = left + 'px'; el.style.top = top + 'px';
  }
  // Keep a focused field above the iOS keyboard.
  // Do not force-scroll focused fields. iOS/browser handles keyboard visibility natively.
  (autofocus || el.querySelector('[data-close]') || el.querySelector('button'))?.focus({preventScroll:true});
  return api;
};
VZ.menu = options => VZ.sheet({...options, variant:'menu'});
VZ.closeSheets = () => [...sheets].forEach(s => s.close());
VZ.confirm = (title, message, {ok = '확인', cancel = '취소', danger} = {}) => new Promise(resolve => {
  let result = false;
  VZ.sheet({title, label:title, variant:'alert', body:'<p class="muted" style="white-space:pre-line">' + VZ.esc(message) + '</p>',
    foot:'<div class="btn-row"><button type="button" class="btn ghost" data-close>' + VZ.esc(cancel) + '</button><button type="button" class="btn ' + (danger ? 'danger' : '') + '" data-ok>' + VZ.esc(ok) + '</button></div>',
    onMount:(el, close) => el.parentNode.querySelector('[data-ok]').onclick = () => { result = true; close(); },
    onClose:() => resolve(result)});
});
/** One question for every "close with unsaved edits" case. */
let discardAsking = false;
VZ.confirmDiscard = (note = '') => {
  discardAsking = true;
  // note: a sheet that keeps part of its text (e.g. a new lesson's 준비 메모) says so instead of "nothing is kept".
  return VZ.confirm('작성 중인 내용이 있어요', note || '닫으면 입력한 내용이 저장되지 않아요. 닫을까요?', {ok:'닫기', cancel:'계속 작성', danger:true}).finally(() => { discardAsking = false; });
};
/** v5 loading (docs/design/VOCALZIP_DESIGN_SYSTEM_V5_2026-11-20.md): the list's own shape in #F2EFF7 blocks, no spinner.
 * The words stay for screen readers (role=status). */
VZ.loadingRows = (n = 3) => '<div class="list vz-loading" role="status" aria-live="polite"><span class="sr-only">불러오는 중…</span>' + '<div class="item" aria-hidden="true"><span class="vz-skel vz-skel-icon"></span><span class="item-main"><span class="vz-skel vz-skel-title"></span><span class="vz-skel vz-skel-sub"></span></span></div>'.repeat(n) + '</div>';
/** v5 empty state: one line that says what is missing (first sentence, 14/20/600), any further sentences as a quiet
 * helper line, and at most one action. The words are unchanged; a space keeps them readable as one text. */
VZ.empty = (icon, text, action = '') => {
  const s = String(text ?? ''), cut = s.search(/[.?!]\s/), head = cut < 0 ? s : s.slice(0, cut + 1), rest = cut < 0 ? '' : s.slice(cut + 2);
  return '<div class="empty"><i class="ph ph-' + icon + '"></i><div class="vz-empty-title">' + VZ.esc(head) + '</div>' + (rest ? ' <p class="vz-empty-sub">' + VZ.esc(rest) + '</p>' : '') + action + '</div>';
};
/** v5 error state: danger-soft box, one plain sentence, a retry button carrying `attr`. No technical words on screen. */
VZ.errorBox = (text, attr) => '<div class="empty vz-error" role="alert"><i class="ph ph-warning-circle"></i><div class="vz-empty-title">' + VZ.esc(text) + '</div><button type="button" class="btn sm secondary" ' + attr + '>다시 시도</button></div>';

/** Song <select> with "새 곡 추가" option; returns html. Use VZ.readSong(form, name) to resolve. */
VZ.songSelect = (name, value = '', {label = '곡', none = '곡 미지정'} = {}) => {
  const opts = VZ.songsNewest().map(s => '<option value="' + VZ.esc(s.id) + '"' + (s.id === value ? ' selected' : '') + '>' + VZ.esc(VZ.songLabel(s)) + '</option>').join('');
  const orphan = value && !VZ.song(value) ? '<option value="' + VZ.esc(value) + '" selected>이전에 연결된 곡</option>' : '';
  return '<label class="field"><span>' + VZ.esc(label) + '</span><select name="' + name + '" data-song-select><option value="">' + VZ.esc(none) + '</option>' + opts + orphan + '<option value="__new">+ 새 곡 추가</option></select><input type="text" name="' + name + '__new" placeholder="새 곡 제목" maxlength="150" hidden></label>';
};
document.addEventListener('change', e => {
  const sel = e.target.closest('[data-song-select]'); if (!sel) return;
  const input = sel.parentNode.querySelector('input[name="' + sel.name + '__new"]');
  if (input) { input.hidden = sel.value !== '__new'; if (!input.hidden) input.focus(); }
});
/** Resolve a song select to an id, creating a new song if requested. Returns null on invalid input. */
VZ.readSong = (form, name) => {
  const v = form.elements[name]?.value || '';
  if (v !== '__new') return v;
  const title = form.elements[name + '__new']?.value.trim();
  if (!title) { VZ.toast('새 곡 제목을 입력해 주세요.', 'error'); return null; }
  return VZ.addSong(title)?.id ?? null;
};

/* ---------- router ---------- */
const routes = {};
VZ.route = (name, def) => { routes[name] = def; };
/** A screen's own name (its route title, when that is plain text) — one name per screen wherever it is mentioned. */
VZ.routeTitle = name => { const t = routes[name]?.title; return typeof t === 'string' ? t : ''; };
VZ.nav = hash => { if (location.hash === hash) VZ.render(); else location.hash = hash; };
/** The dock: 오늘 · 내 곡 · 레슨 · 성장, or without 레슨 when the person said they take no lessons (st: VzipLessonProfile.state). */
VZ.syncDock = st => {
  const nav = document.querySelector('.v-nav'), item = nav?.querySelector('[data-dock-lesson]'); if (!item) return;
  const on = !window.VzipLessonProfile || window.VzipLessonProfile.lessonsOn(st);
  item.hidden = !on; nav.dataset.dock = on ? '4' : '3';
};
window.vzipNavigate = tab => VZ.nav('#/' + ({lessons:'lessons', practice:'record', media:'library', archive:'growth', manage:'settings'}[tab] || 'home'));
let current = null, guard = null, lastHash = location.hash, lastTab = 'home', shown = false;
/** A view may block navigation (e.g. while recording). Return a message to confirm. */
VZ.setGuard = fn => { guard = fn; };
function parse() {
  const [path, query = ''] = (location.hash.replace(/^#\/?/, '') || 'home').split('?');
  const [name, ...params] = path.split('/');
  return {name: routes[name] ? name : 'home', params: params.map(decodeURIComponent), query: new URLSearchParams(query)};
}
VZ.render = () => {
  const r = parse(), def = routes[r.name];
  const main = document.getElementById('view');
  // Views register after core; a data event during page load must not render too early.
  if (!main || !def) return;
  const scroll = current && current.name === r.name && current.key === location.hash ? window.scrollY : 0;
  if (current?.def.leave && current.key !== location.hash) current.def.leave();
  current = {name:r.name, def, key:location.hash};
  document.body.dataset.vzRoute = r.name;
  document.querySelectorAll('.v-nav a').forEach(a => a.toggleAttribute('aria-current', false));
  // tab:'keep' (설정 and its pages): the bottom tab stays on the screen the user came from.
  // tabFrom:[tabs] (성장's 단계 · 다음 연습 · 소리 길 흔적): the screen's own tab, except when it is entered from a screen
  // of one of those tabs (오늘's 단계 chips) — then that tab stays lit. A cold load (nothing shown before) is its own tab.
  // Who owns the route (app/lesson-profile-model.js, D1 changed 2026-12-06): 기록 left the dock; its routes light 레슨,
  // 성장 or 내 곡. A 레슨 route while lessons are off keeps the tab the person came from. The dock shows 레슨 unless the
  // person said no (VZ.syncDock).
  const P = window.VzipLessonProfile, st = P ? P.state(db) : null, own = P ? P.tabOf(r.name, def.tab, st) : def.tab;
  VZ.syncDock?.(st);
  const kept = own === 'keep' || (shown && Array.isArray(def.tabFrom) && def.tabFrom.includes(lastTab));
  const tab = lastTab = kept ? lastTab : own || r.name;
  shown = true;
  document.querySelector('.v-nav a[data-nav="' + tab + '"]')?.setAttribute('aria-current', 'page');
  const title = typeof def.title === 'function' ? def.title(r) : def.title;
  const back = def.back ? '<button type="button" class="icon-btn" data-back aria-label="뒤로"><i class="ph ph-caret-left"></i></button>' : '';
  const heading = r.name === 'home' ? '<h1>VOCAL<span class="logo-dot">.</span>zip</h1>' : '<h1>' + VZ.esc(title) + '</h1>';
  const titleAddon = def.titleAddon ? def.titleAddon(r) : '';
  const actions = (def.actions ? def.actions(r) : '') + (r.name === 'settings' || def.back || def.noSettings ? '' : '<a class="icon-btn" href="#/settings" aria-label="설정"><i class="ph ph-gear-six"></i></a>');
  document.getElementById('top').innerHTML = '<div class="v-top-left">' + back + heading + titleAddon + '</div><div class="v-top-actions">' + actions + '</div>';
  document.title = (r.name === 'home' ? '' : title + ' · ') + 'VOCAL.zip';
  const cloud = document.getElementById('vzip-cloud-root');
  if (cloud && main.contains(cloud)) document.getElementById('vzip-park')?.append(cloud);
  delete main.dataset.dirty;
  document.body.classList.toggle('vz-collection', ['songs','library'].includes(r.name));
  document.body.classList.toggle('vz-calendar-mode', r.name === 'calendar');
  document.body.classList.toggle('vz-record-mode', r.name === 'record');
  main.dataset.collection = r.name;
  main.innerHTML = def.render(r);
  def.mount?.(main, r);
  window.scrollTo(0, scroll);
};
// Where this screen sits in the browser history, when the browser tells (Navigation API): lets a refused "back" be undone exactly.
const navIndex = () => { try { return window.navigation?.currentEntry?.index ?? null; } catch { return null; } };
let lastIndex = navIndex(), restoring = false, restoreTimer;
window.addEventListener('hashchange', () => {
  if (restoring) { restoring = false; clearTimeout(restoreTimer); return; }
  // Back / swipe-back with unsaved edits in an open sheet: stay, ask once, then go on.
  if (location.hash !== lastHash && sheets.some(s => s.dirty())) {
    const target = location.hash, index = navIndex(), delta = index !== null && lastIndex !== null ? lastIndex - index : 0;
    if (delta) { restoring = true; clearTimeout(restoreTimer); restoreTimer = setTimeout(() => { restoring = false; }, 1500); history.go(delta); }
    else history.replaceState(null, '', lastHash || '#/home');
    if (!discardAsking) VZ.confirmDiscard(sheets.find(s => s.dirty())?.closeNote?.()).then(ok => {
      if (!ok) return;
      VZ.closeSheets(); restoring = false; clearTimeout(restoreTimer);
      if (delta) history.go(-delta); else location.hash = target;
    });
    return;
  }
  if (guard) {
    const message = guard();
    if (message) {
      // Stay on this screen and ask in the app's own popup; leaving clears the guard and goes on.
      const target = location.hash; history.replaceState(null, '', lastHash || '#/home');
      VZ.confirm('나가기', message, {ok:'나가기', danger:true}).then(ok => { if (ok) { guard = null; location.hash = target; } });
      return;
    }
  }
  fixUnknownHash();
  guard = null; lastHash = location.hash; lastIndex = navIndex(); VZ.closeSheets(); VZ.render();
});
/* An address the app does not know (a typo, an old bookmark) shows 오늘 — and the address bar says so too, so a reload
 * or a shared link does not keep the wrong address. Old alias routes are registered, so they never get here. Runs only
 * once every screen file has registered its routes (the page has finished loading). */
function fixUnknownHash() {
  if (document.readyState === 'loading' || !routes.home) return false;
  // Only the app's own "#/…" addresses: a login return (#access_token=…, #error=…) or an in-page anchor is not ours to rewrite.
  if (!/^#\//.test(location.hash)) return false;
  const name = location.hash.replace(/^#\/?/, '').split('?')[0].split('/')[0];
  if (!name || routes[name]) return false;
  history.replaceState(history.state, '', location.pathname + location.search + '#/home');
  if (current?.name === 'home') current.key = location.hash;
  lastHash = location.hash;
  return true;
}
document.addEventListener('DOMContentLoaded', fixUnknownHash);
document.addEventListener('click', e => {
  if (e.target.closest('[data-back]')) { history.length > 1 ? history.back() : VZ.nav('#/home'); }
});
VZ.rerender = () => VZ.render();
/** Background refresh: never wipe what the user is typing or interrupt playback. */
VZ.softRender = () => {
  const main = document.getElementById('view');
  const typing = main?.contains(document.activeElement) && document.activeElement.matches('input,textarea,select');
  // A route with softRefresh (보관함) updates itself where it is: scroll position, drawn rows and ticked rows stay.
  // Without it, rows being ticked (lib-selection-active) are never wiped by a background refresh.
  const inPlace = current?.def.softRefresh && current.key === location.hash;
  if (VZ.isBusy?.() || (!inPlace && main?.classList.contains('lib-selection-active')) || document.querySelector('.sheet-back') || main?.dataset.dirty || typing || main?.querySelector('.media-open:not([hidden])') || VZ.media?.playing?.() || current?.def.noAutoRefresh) { VZ.pendingRender = true; return; }
  VZ.pendingRender = false;
  if (inPlace) current.def.softRefresh(main); else VZ.render();
};
document.addEventListener('input', e => { const main = document.getElementById('view'); if (main?.contains(e.target) && !e.target.matches('[type=search],[data-q]')) main.dataset.dirty = '1'; });
// Icon fonts render private-use glyphs; keep them out of accessible names.
const hideIcons = root => root.querySelectorAll?.('i[class*="ph"]:not([aria-hidden])').forEach(i => i.setAttribute('aria-hidden', 'true'));
new MutationObserver(list => list.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1) { if (n.matches('i[class*="ph"]')) n.setAttribute('aria-hidden', 'true'); hideIcons(n); } }))).observe(document.documentElement, {childList:true, subtree:true});
document.addEventListener('DOMContentLoaded', () => hideIcons(document));
})();

/* ---------- recovery of songs lost to an old overwrite-style sync ---------- */
(() => {
  const VZ = window.VZ;
  const localStorage=window.VzipAccountScope?.storage||window.localStorage;
  /** Bring back songs that are referenced but missing: from snapshots this browser kept before a
   * cloud import (vzip_before_cloud_*, vzip_before_import_*) and from song names stored on files. */
  VZ.recoverSongs = async (media = []) => {
    // The copies are read from IndexedDB first (app/device-store.js), then from any still in localStorage.
    const texts = [];
    try { for (const row of await window.VzipDeviceStore?.copies?.(['cloud', 'import']) || []) texts.push(row.text); } catch {}
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (/^vzip_before_(cloud|import)_/.test(key || '')) texts.push(localStorage.getItem(key));
      }
    } catch {}
    const db = VZ.db, have = new Set(db.songs.map(s => String(s.id))), gone = new Set(db.deleted?.songs || []);
    const found = new Map();
    for (const text of texts) {
      let snap; try { snap = JSON.parse(text); } catch { continue; }
      for (const s of Array.isArray(snap?.songs) ? snap.songs : []) if (s?.id != null && s.title && !have.has(String(s.id)) && !gone.has(String(s.id)) && !found.has(String(s.id))) found.set(String(s.id), {...s});
    }
    for (const m of media) {
      const id = m.songId && String(m.songId), label = String(m.song || '').trim();
      if (!id || !label || have.has(id) || gone.has(id) || found.has(id)) continue;
      const [title, ...show] = label.split(' — ');
      found.set(id, {id, title:title.trim(), show:show.join(' — ').trim(), restored:true});
    }
    if (!found.size) return 0;
    if (VZ.change(d => { for (const s of found.values()) if (!d.songs.some(x => String(x.id) === String(s.id))) d.songs.push(s); }, {silent:true})) {
      VZ.toast('사라졌던 곡 ' + found.size + '개를 되살렸어요.');
      return found.size;
    }
    return 0;
  };
})();
/* Offline notice (10-6): records keep saving on this device; the cloud copy catches up when the network is back. */
(() => {
  const show = () => {
    let el = document.getElementById('vz-offline');
    if (navigator.onLine !== false) { el?.remove(); return; }
    if (el) return;
    // One line in the page flow right under the top bar (2026-12-10): the floating pill covered the screen title.
    el = document.createElement('div'); el.id = 'vz-offline'; el.setAttribute('role', 'status');
    el.setAttribute('aria-label', '오프라인이에요. 기록은 이 기기에 저장되고, 연결되면 자동으로 올라가요.');
    el.innerHTML = '<i class="ph ph-wifi-slash" aria-hidden="true"></i><span>오프라인 · 기록은 이 기기에 저장돼요</span>';
    const top = document.getElementById('top'); if (top) top.after(el); else document.body.prepend(el);
  };
  addEventListener('online', show); addEventListener('offline', show);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show); else show();
})();




