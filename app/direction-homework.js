/* 디렉션 = 숙제 on screen (owner 2026-12-08; the rules are app/direction-homework-model.js). VZ.homework:
 *   keepButton(t)        [지켰어요 1/3] (a 디렉션's homework) or [했어요 1/3] (a 할 일 디렉션), or "✓ 숙제 끝 3/3" once done —
 *                        the only way a homework is finished now (no separate check box anywhere).
 *   keepTap(id)          one tap, inside VZ.change; a toast with 되돌리기 (takes that one tap back). Every such button on
 *                        the screen is redrawn in place, so it works in sheets as on pages.
 *   repeatOf(point)      the lessons this 디렉션 (its group when the person grouped it) was given in → model repeats()
 *   repeatHtml(r, opts)  "또 나옴 · 3번째 (11/14 · 11/21 · 11/28)" and "숙제 끝낸 뒤 또 나옴 (11/28)"; '' when given once
 *   weekTaskOfGroup(g, lessonId) / taskOfPoint(p, lessonId)  the homework row a 디렉션 shows its button for
 * Nothing here writes except keepTap / its 되돌리기. Grouping (같은 디렉션) stays the person's own answer. */
(() => {
'use strict';
const VZ = window.VZ, H = window.VzipDirectionHomework;
if (!VZ || !H) return;
const esc = VZ.esc, IM = () => window.VzipIssueModel;
const dayOf = ms => VZ.dayOfMs ? VZ.dayOfMs(ms) : VZ.ymd(new Date(Number(ms)));
const task = id => (VZ.db.assignments || []).find(t => t && String(t.id) === String(id) && !(VZ.db.deleted?.assignments || []).includes(t.id)) || null;
const live = () => { const dead = new Set((VZ.db.deleted?.assignments || []).map(String)); return (VZ.db.assignments || []).filter(t => t && t.id != null && !dead.has(String(t.id))); };
const lessonIdsOf = t => H.lessonIdsOf(t);

/** One word on every such button (owner 2026-12-10 "합쳐"): a 할 일 디렉션 said [했어요] before. */
const WORD = '지켰어요';
/** The button (or the done line) of one homework row. */
function keepButton(t) {
  if (!t) return '';
  const {n, target, done} = H.progress(t), word = WORD;
  if (done) return '<span class="hw-done" data-hw-done="' + esc(t.id) + '"><span aria-hidden="true">✓</span> 끝' + (Array.isArray(t.kept) || t.doneBy === 'kept' ? ' <b>' + Math.max(n, target) + '/' + target + '</b>' : '') + '</span>';
  return '<button type="button" class="hw-keep" data-hw-keep="' + esc(t.id) + '" aria-label="' + esc((t.title || '') + ' · ' + word + ', 이번 주 ' + n + '/' + target) + '">' + word + ' <b>' + n + '/' + target + '</b></button>';
}
const refresh = id => { const t = task(id); document.querySelectorAll('[data-hw-keep="' + CSS.escape(String(id)) + '"],[data-hw-done="' + CSS.escape(String(id)) + '"]').forEach(el => { el.outerHTML = keepButton(t); }); };
/** A toast with 되돌리기 (the pattern of app/score-points.js). */
const UNDO_MS = 6000;
function undoToast(message, undo) {
  document.querySelector('.toast')?.remove();
  const el = document.createElement('div');
  el.className = 'toast hw-toast'; el.setAttribute('role', 'status'); el.dataset.hwToast = '';
  el.innerHTML = '<span>' + esc(message) + '</span><button type="button" data-hw-undo>되돌리기</button>';
  (document.fullscreenElement || document.body).append(el);
  const timer = setTimeout(() => el.remove(), UNDO_MS);
  el.querySelector('[data-hw-undo]').onclick = () => { clearTimeout(timer); el.remove(); undo(); };
}
function keepTap(id) {
  const t = task(id); if (!t || t.status === 'done') return false;
  let res = null, err = null;
  const ok = VZ.change(d => { try { res = H.keep(d, id, {now:Date.now()}); } catch (e) { err = e; } }, {silent:true});
  if (err) { VZ.toast(err.message, 'error'); return false; }
  if (!ok || !res) return false;
  refresh(id);
  window.dispatchEvent(new CustomEvent('vzip:homework', {detail:{id, ...res}}));
  const word = WORD;
  undoToast(res.finished ? '끝! ' + res.n + '/' + res.target + ' ' + word : word + ' · 이번 주 ' + res.n + '/' + res.target, () => {
    if (VZ.change(d => { H.unkeep(d, id, res.at); }, {silent:true})) { refresh(id); window.dispatchEvent(new CustomEvent('vzip:homework', {detail:{id, undo:true}})); if (res.finished) VZ.render(); /* back among the active rows */ VZ.toast('되돌렸어요.'); }
  });
  if (res.finished) VZ.render();
  return true;
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-hw-keep]'); if (!b) return;
  e.preventDefault(); e.stopPropagation();
  keepTap(b.dataset.hwKeep);
}, true);

/** The homework a point shows its button for: its row for `lessonId` (active first), else its newest active row. */
function taskOfPoint(p, lessonId = '') {
  if (!p) return null;
  const rows = live().filter(t => t.pointId === p.id);
  const mine = lessonId ? rows.filter(t => lessonIdsOf(t).includes(lessonId)) : rows;
  return mine.find(t => t.status !== 'done') || (lessonId ? mine.at(-1) : null) || rows.filter(t => t.status !== 'done').at(-1) || null;
}
/** The 이번 주 homework of a 디렉션 group (any of its points) for the lesson. */
function weekTaskOfGroup(groupId, lessonId) {
  const M = IM(); if (!M || !groupId) return null;
  const ids = new Set(M.pointsOf(VZ.db, groupId, dayOf).map(p => p.id));
  const rows = live().filter(t => t.pointId && ids.has(t.pointId) && (!lessonId || lessonIdsOf(t).includes(lessonId)));
  return rows.find(t => t.status !== 'done') || rows.at(-1) || null;
}
/** The points standing for a 디렉션: its group's (when the person grouped it), else the point alone. */
function pointsOf(p) {
  const M = IM(); if (!M || !p) return p ? [p] : [];
  const g = p.issueId && M.issue(VZ.db, p.issueId) ? M.resolve(VZ.db, p.issueId) : '';
  return g ? M.pointsOf(VZ.db, g, dayOf) : [p];
}
/** One rule for "또 나옴 · n번" on every screen (owner 2026-12-11): the lessons the 디렉션 was given in. A lesson deleted
 * since still counts, on the day its 디렉션 was given (D8: deleting a lesson keeps its 디렉션). */
function repeatsOf(points) {
  const r = H.repeats(VZ.db, points, {dayOf}), M = IM();
  if (!M?.lessonGone || !M.occDate) return r;
  const gone = new Map();
  for (const p of points || []) if (p && M.lessonGone(VZ.db, p) && !gone.has(p.lessonId)) { const date = M.occDate(VZ.db, p, dayOf); if (date) gone.set(p.lessonId, {id:p.lessonId, date, deleted:true}); }
  if (!gone.size) return r;
  const lessons = [...r.lessons, ...gone.values()].sort((a, b) => a.date.localeCompare(b.date) || (a.id < b.id ? -1 : 1));
  return {...r, lessons, n:lessons.length};
}
const repeatOf = p => repeatsOf(pointsOf(p));
const repeatOfGroup = g => { const M = IM(); return M && g ? repeatsOf(M.pointsOf(VZ.db, g, dayOf)) : null; };
function repeatHtml(r, {lessonId = ''} = {}) {
  const a = H.repeatText(r, {lessonId}), b = H.afterDoneText(r);
  return (a ? '<span class="hw-again" data-hw-again="' + r.n + '">' + esc(a) + '</span>' : '') + (b ? '<span class="hw-again hw-after" data-hw-after-done>' + esc(b) + '</span>' : '');
}

/** Words for the toast of the change that just ran (VZ.homeworkLast, set by VZ.change): " · 이번 주 숙제로 넣었어요",
 * " · 숙제 지켰어요 2개" / " · 숙제 끝 1개", or ''. */
function said() {
  const x = VZ.homeworkLast; if (!x) return '';
  if (x.added?.length) return ' · 이번 주 디렉션에 넣었어요';
  const fin = (x.kept || []).filter(k => k.finished).length, n = (x.kept || []).length;
  return fin ? ' · 디렉션 끝 ' + fin + '개' : n ? ' · 지켰어요 ' + n + '개' : '';
}
VZ.homework = {said, keepButton, keepTap, refresh, taskOfPoint, weekTaskOfGroup, repeatOf, repeatOfGroup, repeatHtml, progress:H.progress};
})();
