/* 레슨 지적 누적 추적 screens (docs/planner/07 §8–§11; 04 FR-L, FR-I): VZ.lessonIssues.
 *   기록 · 레슨 화면 (#/lesson/<id>, app/views-lessons.js) — 레슨 정리: the lesson's points in order with severity,
 *         each linked to a problem (suggested, the person confirms), solutions, and the trials since. The hub.
 *   #/issue/<id>   지적 상세 (an issue group; the person sees only 지적, owner 2026-12-06) — ONE screen every tab opens (오늘 · 내 곡 · 기록 · 성장); 뒤로 goes back where it came from.
 *   #/issues       지적 목록 with a status filter, focus suggestions and the points not grouped yet.
 *   #/lesson-prep/<lessonId>  다음 레슨 준비 — the same list the lesson sheet's 준비 메모 offers (app/views-lessons.js).
 *   Cards (read only): 오늘 rows (design-system/student-home-app.js), 내 곡 song page, 성장 요약 status counts.
 * Every number comes from app/issue-model.js (VzipIssueModel), the one file that touches the stored lists: no screen
 * keeps a copy. Opening a screen writes nothing; each write follows a tap, inside VZ.change.
 * A 악보 필기 point (scoreAnnotations score-point with fromMark) is a lesson point like any other: it is shown,
 * ranked and grouped here, never copied. */
(() => {
'use strict';
const VZ = window.VZ, IM = window.VzipIssueModel;
if (!VZ || !IM) return;
const esc = VZ.esc, M = VZ.media;
// The word the person sees for a 지적 (app/point-word.js): strings added by the lesson-day work take it from there.
const PW = window.VzipPointWord || {NOUN:'디렉션', of:pair => '디렉션' + pair.split('/')[0]}, N = PW.NOUN;
const today = () => VZ.today(), dayOf = ms => VZ.dayOfMs(ms), opts = () => ({today:today(), dayOf});
const md = ymd => { const d = VZ.parseYmd(ymd); return d ? (d.getMonth() + 1) + '월 ' + d.getDate() + '일' : '날짜 미상'; };
const hash = id => '#/issue/' + encodeURIComponent(id);
// A delete confirm's line about the server backup (T2-11, app/history-purge.js); nothing when that is not on the server.
const backup = (sep = ' ') => { const t = VZ.historyPurge?.line('') || ''; return t ? sep + t : ''; };
const lessonOf = id => VZ.db.lessons.find(l => l.id === id) || null;
const lessonName = id => { if (!id) return ''; const l = lessonOf(id); return l ? md(l.date) + ' 레슨' : VZ.MISSING.lesson; };
const STATUS_TONE = {open:'', understanding:'accent', practicing:'accent', improving:'ok', stable:'ok', relapsed:'warn'};
const RESULT_ICON = {works:['check-circle', 'ok'], partial:['circle-half', 'accent'], 'not-yet':['question', 'warn'], no:['x-circle', 'danger']};
// 상태 6개 are not shown (owner 2026-12-09: 레슨 + 디렉션 only, [지켰어요] 3번 = 끝); the rows stay in the data.
// 심각도 (내 평가 1~5) is not on screen either (owner 2026-12-10, left to the app: 레슨 + 디렉션 only — [지켰어요] and 또 나옴
// say how it goes). The saved values stay; a form keeps the value it had.
const SHOW_SEVERITY = false;
const SHOW_STATUS = false, LIST = '#/homework' /* the one 디렉션 list; '#/issues' with SHOW_STATUS */;
const statusChip = (k, attrs = '') => '<span class="badge iss-status ' + (STATUS_TONE[k] || '') + '" data-status="' + esc(k) + '"' + attrs + '>' + esc(IM.statusName(k)) + '</span>';
const resultChip = k => k ? '<span class="iss-result ' + RESULT_ICON[k][1] + '" data-result="' + esc(k) + '"><i class="ph-fill ph-' + RESULT_ICON[k][0] + '" aria-hidden="true"></i>' + esc(IM.resultName(k)) + '</span>' : '';
const SELF = '<span class="badge iss-src" data-src="self">내 평가</span>';
const sourceName = s => s.source === 'self' ? '내가 찾은 방법' : (lessonOf(s.lessonId)?.teacher ? lessonOf(s.lessonId).teacher + ' 선생님' : '선생님');
/** A recording chip (title · date, no waveform or decoding: 07 §0.3). */
const mediaChip = id => {
  if (!id) return '';
  const m = (M?.cached?.() || []).find(x => x.id === id);
  return m ? '<a class="iss-media" href="#/take/' + encodeURIComponent(id) + '" data-iss-media="' + esc(id) + '"><i class="ph ph-waveform" aria-hidden="true"></i>' + esc(M.label(m)) + (M.dateOf(m) ? ' · ' + esc(md(M.dateOf(m))) : '') + '</a>'
    : '<span class="iss-media gone" data-iss-media="' + esc(id) + '">찾을 수 없는 녹음</span>';
};
/** Runs a write on a copy first, so a refused input says why in plain words instead of failing the save.
 * silent: no redraw (the 녹음 붙이기 sheet opened over the recorder keeps its 저장했어요 card: app/issue-takes.js). */
function save(fn, message, {silent = false} = {}) {
  try { fn(structuredClone(VZ.db)); } catch (error) { VZ.toast(error.message, 'error'); return null; }
  let out = null;
  if (!VZ.change(d => { out = fn(d); }, {silent})) return null;
  if (message) VZ.toast(message);
  return out ?? true;
}
/** "같은 디렉션 3번 받았어요" (owner 2026-12-06: the noun is app/point-word.js; never 문제). */
// One rule on every screen (owner 2026-12-11): how often a 디렉션 came up = the lessons it was given in, as the lesson
// screen's "또 나옴 · n번째" counts (app/direction-homework.js). Without a lesson on any of its points: the times written.
const heard = n => n > 1 ? '또 나옴 · ' + n + '번' : '한 번 받았어요';
const heardOf = (id, count) => heard(VZ.homework?.repeatOfGroup(id)?.n || count);
const pointMeta = p => [p.songId ? VZ.songName(p.songId) : '', p.measures ? (p.measures.from === p.measures.to ? p.measures.from + '마디' : p.measures.from + '–' + p.measures.to + '마디') : '',
  p.fromMark ? '악보 필기' : '', IM.TAGS.find(t => t[0] === p.tag)?.[1] || ''].filter(Boolean).join(' · ');

// ---------- 레슨 정리 (the lesson screen) ----------
/** The recordings of a problem on its point row: "녹음 n개 · 예시 n개" (zero parts left out; no 전·후 since 2026-12-08)
 * and 듣기 (the compare screen), only when it has takes. */
function takesChip(db, issueId) {
  const c = IM.takeCounts(db, issueId), text = IM.takeCountText(c); if (!text) return '';
  return '<a class="iss-chip ba-chip" href="' + hash(issueId) + '/compare" data-ba-compare-chip="' + esc(issueId) + '" aria-label="' + esc('녹음 듣기, ' + text) + '"><i class="ph ph-arrows-left-right" aria-hidden="true"></i><span>듣기 · ' + esc(text) + '</span></a>';
}
function sevButtons(p) {
  return '<div class="iss-sev" role="group" aria-label="심각도, 내 평가">' + [1, 2, 3, 4, 5].map(n => '<button type="button" data-iss-sev="' + n + '" data-point="' + esc(p.id) + '" aria-pressed="' + (p.severity >= n) + '" aria-label="심각도 ' + n + '"><i aria-hidden="true"></i></button>').join('') + '</div>';
}
function pointRow(p, i, all) {
  const db = VZ.db, linked = p.issueId && IM.issue(db, p.issueId) ? IM.summary(db, p.issueId, opts()) : null;
  // 묶음·상태·해결책 are not shown (owner 2026-12-09: 레슨 + 디렉션 only); a same 디렉션 is offered, never linked by itself.
  const same = linked ? [] : IM.sameAs(db, p.id, {dayOf});
  const again = VZ.homework ? VZ.homework.repeatOf(p) : null;
  const hw = IM.homeworkOf(db, [p.id]);
  return '<li class="iss-point" data-iss-point="' + esc(p.id) + '"><div class="iss-point-top"><span class="iss-rank" aria-label="' + (i + 1) + '번째">' + (i + 1) + '</span>' +
    '<button type="button" class="iss-point-text" data-iss-edit-point="' + esc(p.id) + '">' + (PW.lines ? PW.lines(p) : esc(p.text)) + '</button></div>' +
    (pointMeta(p) ? '<div class="iss-point-meta small muted">' + esc(pointMeta(p)) + '</div>' : '') +
    (SHOW_SEVERITY ? '<div class="iss-point-sev">' + sevButtons(p) + SELF + '</div>' : '') + '<div class="iss-point-actions">' +
    (linked ? '<a class="iss-chip" href="' + hash(linked.issueId) + '" data-iss-issue-chip="' + esc(linked.issueId) + '"><i class="ph ph-clock-counter-clockwise" aria-hidden="true"></i><span>' + (again && again.n > 1 ? '또 나옴 · ' + again.n + '번' : '지난 기록') + '</span></a>' + takesChip(db, linked.issueId)
      : same.length ? '<button type="button" class="iss-chip iss-chip-ask" data-iss-same="' + esc(p.id) + '"><i class="ph ph-question" aria-hidden="true"></i><span>지난번에도 나왔어요? · 확인</span></button>' : '') +
    // Its homework: [지켰어요 n/3] (3 taps finish it; no check box, owner 2026-12-08), else 숙제로.
    (hw.length ? hw.map(t => VZ.homework ? VZ.homework.keepButton(t) : '<button type="button" class="iss-chip" data-task="' + esc(t.id) + '"><i class="ph ph-check-square" aria-hidden="true"></i><span>' + (t.status === 'done' ? '끝' : '지켰어요') + '</span></button>').join('')
      : '<button type="button" class="iss-chip" data-iss-homework="' + esc(p.id) + '"><i class="ph ph-plus" aria-hidden="true"></i><span>이번 주에 하기</span></button>') +
    '<span class="iss-move"><button type="button" class="icon-btn" data-iss-move="-1" data-point="' + esc(p.id) + '" aria-label="위로"' + (i ? '' : ' disabled') + '><i class="ph ph-caret-up"></i></button>' +
    '<button type="button" class="icon-btn" data-iss-move="1" data-point="' + esc(p.id) + '" aria-label="아래로"' + (i < all.length - 1 ? '' : ' disabled') + '><i class="ph ph-caret-down"></i></button></span></div></li>';
}
function solutionRow(s, {lessonId = '', readOnly = !SHOW_STATUS} = {}) {
  const r = s.rep;
  if (readOnly) return '<li class="iss-sol" data-iss-sol="' + esc(s.id) + '"><span class="iss-sol-text">' + esc(s.text) + '</span></li>'; // the words only: no 효과 verdict (owner 2026-12-10)
  return '<li class="iss-sol" data-iss-sol="' + esc(s.id) + '"><div class="iss-sol-head"><span class="badge ' + (s.source === 'self' ? '' : 'accent') + '" data-src="' + esc(s.source) + '">' + esc(sourceName(s)) + '</span>' +
    (s.from ? '<span class="badge">합친 ' + N + '에서</span>' : '') + (s.lessonId && s.lessonId !== lessonId ? '<span class="small muted">' + esc(lessonName(s.lessonId)) + '</span>' : '') + '</div>' +
    '<button type="button" class="iss-sol-text" data-iss-edit-sol="' + esc(s.id) + '">' + esc(s.text) + '</button>' +
    '<div class="iss-sol-rate"><span data-iss-rate>' + esc(IM.rateText(r)) + '</span>' + (r.n ? '<span class="small muted" data-iss-counts>효과 있음 ' + r.works + ' · 조금 ' + r.partial + ' · 아직 모르겠음 ' + r.notYet + ' · 효과 없음 ' + r.no + '</span>' : '') + SELF + '</div>' +
    (r.list.length ? '<ul class="iss-trials">' + r.list.slice().reverse().map(t => '<li data-iss-trial="' + esc(t.id) + '"><span class="iss-trial-date">' + esc(md(t.date)) + '</span>' + resultChip(t.result) + mediaChip(t.mediaId) +
      (t.note ? '<span class="small muted iss-trial-note">' + esc(t.note) + '</span>' : '') + '<button type="button" class="iss-link" data-iss-edit-trial="' + esc(t.id) + '" aria-label="' + esc(md(t.date)) + ' 시도 고치기">고치기</button></li>').join('') + '</ul>' : '') +
    '<button type="button" class="btn sm secondary" data-iss-try="' + esc(s.id) + '"><i class="ph ph-hand-tap" aria-hidden="true"></i>해봤어요</button></li>';
}
/** 레슨 정리 on the lesson screen: host is [data-lesson-issues]. */
function lessonSection(host, lesson) {
  if (!host || !lesson) return;
  if (VZ.lessonStatus(lesson) === 'cancelled') { host.innerHTML = ''; return; }
  const db = VZ.db, pts = IM.lessonPoints(db, lesson.id);
  host.innerHTML = '<section class="iss-lesson" data-iss-lesson aria-labelledby="iss-lesson-title"><h2 class="sec" id="iss-lesson-title">' + N + ' <button type="button" data-iss-add-point>+ 추가</button></h2>' +
    (pts.length ? '<p class="small muted iss-hint">많이 들은 순서대로 정리해요. 악보에 적은 ' + N + '도 여기 모여요.</p><ol class="iss-points">' + pts.map(pointRow).join('') + '</ol>'
      : VZ.empty('chat-circle-text', '이 레슨에서 들은 ' + PW.of('을/를') + ' 적어 볼까요?', '<button type="button" class="btn sm" data-iss-add-point>' + N + ' 추가</button>')) + '</section>';
  host.querySelectorAll('[data-iss-add-point]').forEach(b => b.onclick = () => pointSheet({lesson}));
}

// ---------- sheets ----------
const radios = (name, items, value) => '<div class="iss-radios" role="radiogroup">' + items.map(([k, label, sub]) => '<label class="iss-radio"><input type="radio" name="' + name + '" value="' + esc(k) + '"' + (String(value) === String(k) ? ' checked' : '') + '><span>' + esc(label) + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span></label>').join('') + '</div>';
/** Lines of the lesson's feedback short enough to be a point (picking one saves typing it again: T3-06). */
const feedbackLines = l => [...new Set([l.feedback, ...Object.values(l.songFeedback || {})].join('\n').split(/\n+|(?<=[.!?。])\s+/).map(s => s.replace(/^[-•·*\d.)\s]+/, '').trim()).filter(s => s && [...s].length <= IM.POINT_MAX))].slice(0, 12);
const songField = songs => '<label class="field"><span>곡 (선택)</span><select name="song"><option value="">곡 없이</option>' + songs.map(id => '<option value="' + esc(id) + '"' + (songs.length === 1 ? ' selected' : '') + '>' + esc(VZ.songTitle(id)) + '</option>').join('') + '</select></label>';
const tagField = p => '<fieldset class="field iss-fieldset"><legend>분류 (선택)</legend>' + radios('tag', [['', '없음'], ...IM.TAGS], p?.tag || '') + '</fieldset>';
/** onDone(issueId): after the new point is grouped (the 녹음 붙이기 sheet goes on with that problem). */
function pointSheet({lesson, point:p, onDone, silent = false} = {}) {
  const l = lesson || lessonOf(p?.lessonId), songs = l ? VZ.lessonSongIds(l).filter(id => VZ.song(id)) : [], lines = !p && l ? feedbackLines(l) : [];
  // 문제 · 방법 (owner 2026-12-09 "문제:방법 나눠서"): one of the two is enough (app/point-word.js).
  const pp = PW.parts ? PW.parts(p) : {problem:p?.text || '', how:''};
  VZ.sheet({title:p ? N + ' 고치기' : N + ' 추가', body:'<form id="iss-point-form" novalidate>' + PW.fields(pp, IM.POINT_MAX) +
    (lines.length ? '<div class="iss-pick" aria-label="피드백에서 고르기"><span class="small muted">피드백에서 고르기 · 고른 줄은 지금 적는 칸에 들어가요</span>' + lines.map(s => '<button type="button" class="chip" data-iss-line>' + esc(s) + '</button>').join('') + '</div>' : '') +
    (SHOW_SEVERITY ? '<fieldset class="field iss-fieldset"><legend>심각도 <span class="badge">내 평가</span></legend>' + radios('severity', [['', '모름'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5']], p?.severity || '') + '</fieldset>'
      : '<input type="hidden" name="severity" value="' + esc(p?.severity || '') + '">') +
    // 글만 적어도 돼요 (owner 2026-12-10 "다 해"): 곡 · 마디 · 분류 are folded under one line, so the sheet opens as two
    // lines to write and 저장. A lesson with several songs keeps the song choice in sight (it changes what is saved).
    (!p ? (songs.length > 1 ? songField(songs) : '') +
      '<details class="iss-more" data-iss-more><summary>' + (songs.length > 1 ? '마디 · 분류' : songs.length === 1 ? esc(VZ.songTitle(songs[0])) + ' · 마디 · 분류' : '곡 · 마디 · 분류') + ' <small class="muted">선택</small></summary>' + (songs.length > 1 ? '' : songField(songs)) +
      '<div class="two"><label class="field"><span>시작 마디 (선택)</span><input type="number" name="from" min="1" max="9999" inputmode="numeric"></label><label class="field"><span>끝 마디</span><input type="number" name="to" min="1" max="9999" inputmode="numeric"></label></div>' + tagField(p) + '</details>'
      : (pointMeta(p) ? '<p class="small muted">' + esc(pointMeta(p)) + ' · 곡과 마디는 악보에서 고쳐요.</p>' : '') +
        '<details class="iss-more" data-iss-more' + (p.tag ? ' open' : '') + '><summary>분류 <small class="muted">선택</small></summary>' + tagField(p) + '</details>') +
    samePick(p, songs) + '</form>',
    foot:'<div class="btn-row">' + (p ? '<button type="button" class="btn danger" data-iss-del-point>삭제</button>' : '') + '<button type="submit" form="iss-point-form" class="btn" style="flex:2">저장</button></div>',
    onMount:(el, close) => {
      const form = el.querySelector('form');
      PW.wire?.(form);
      let last = form.text; form.text.addEventListener('focus', () => { last = form.text; }); form.how.addEventListener('focus', () => { last = form.how; });
      el.querySelectorAll('[data-iss-line]').forEach(b => b.onclick = () => { last.value = b.textContent; last.dispatchEvent(new Event('input', {bubbles:true})); });
      el.parentNode.querySelector('[data-iss-del-point]')?.addEventListener('click', async () => {
        const hw = IM.homeworkOf(VZ.db, [p.id]).length;
        if (!await VZ.confirm(N + ' 삭제', '이 ' + PW.of('을/를') + ' 삭제할까요?' + (p.issueId ? ' 같은 ' + N + ' 횟수에서 빠져요.' : '') + (hw ? ' [지켰어요] 기록은 남아요.' : '') + (p.fromMark ? ' 악보 필기는 그대로 남아요.' : ''), {ok:'삭제', danger:true})) return;
        if (save(d => IM.removePoint(d, p.id), PW.of('을/를') + ' 삭제했어요.')) close();
      });
      form.onsubmit = e => {
        e.preventDefault();
        const sev = form.severity.value, tag = form.tag.value;
        // 예전 지적이랑 같아요 (picked by hand in this sheet): linked in the same save.
        const same = form.querySelector('[name=same]:checked')?.value || '', link = (d, id) => same ? IM.confirmSame(d, id, {kind:'issue', issueId:same}, {now:Date.now(), uid:VZ.uid()}) : null;
        const words = () => PW.fromForm ? PW.fromForm(form.text.value, form.how.value, IM.POINT_MAX) : {text:form.text.value, how:form.how.value};
        if (p) { if (save(d => { IM.editPoint(d, p.id, {...words(), severity:sev, tag}); link(d, p.id); }, same ? '같은 ' + PW.of('으로/로') + ' 묶었어요.' : PW.of('을/를') + ' 저장했어요.')) close(); return; }
        const songId = form.song?.value || '', from = form.from?.value, to = form.to?.value, uid = VZ.uid(), now = Date.now();
        const row = save(d => { const r = IM.addPoint(d, {...words(), lessonId:l?.id || '', songId, severity:sev, tag, measures:from ? {from, to} : null}, {now, uid}); link(d, r.id); return r; }, same ? PW.of('을/를') + ' 추가하고 같은 ' + PW.of('으로/로') + ' 묶었어요.' : PW.of('을/를') + ' 추가했어요.', {silent});
        if (!row) return;
        close();
        if (same) { askRelapse(same, row.id, {silent}).then(() => onDone?.(IM.resolve(VZ.db, same))); return; }
        afterAdd(row.id, {lesson:l, onDone, silent});
      };
    }});
}
/** 예전 지적이랑 같아요 in the 지적 sheet: recent 지적 (this song's first), one to pick; nothing is linked unless picked. */
function samePick(p, songs) {
  const db = VZ.db, own = p?.issueId && IM.issue(db, p.issueId) ? IM.resolve(db, p.issueId) : '';
  if (own && IM.pointsOf(db, own, dayOf).length > 1) return ''; // already one 지적 with others
  const list = IM.recentGroups(db, {songId:p?.songId || (songs.length === 1 ? songs[0] : ''), exclude:own, dayOf, max:20});
  if (!list.length) return '';
  return '<details class="iss-same-pick" data-iss-same-pick><summary>예전 ' + PW.of('이랑/랑') + ' 같아요</summary><p class="small muted">고른 ' + PW.of('과/와') + ' 같은 ' + PW.of('으로/로') + ' 묶여요. 이 곡 ' + PW.of('이/가') + ' 먼저 보여요.</p><div class="iss-radios">' +
    list.map(g => '<label class="iss-radio"><input type="radio" name="same" value="' + esc(g.issueId) + '"><span>' + esc(g.title) + '<small>' + esc([g.last ? md(g.last) : '', heardOf(g.issueId, g.count)].filter(Boolean).join(' · ')) + '</small></span></label>').join('') +
    '<label class="iss-radio"><input type="radio" name="same" value="" checked><span>고르지 않음</span></label></div></details>';
}
/** After a 지적 was added: "지난번이랑 같은 지적이에요?" when IM.sameAs finds one (not during the lesson). onDone(issueId)
 * (the 녹음 붙이기 sheet needs a group): the one chosen, or a one-point group made silently. Nothing else is written. */
function afterAdd(pointId, {lesson = null, onDone, silent = false} = {}) {
  // 레슨 중 (its lesson, or a lesson of its song, is happening): no question pops up; 레슨 정리 shows a quiet "같은 디렉션?" mark.
  const p = IM.point(VZ.db, pointId), quiet = !!p && VZ.lessonDay?.sameAsk?.(p) === 'mark';
  const choices = quiet ? [] : IM.sameAs(VZ.db, pointId, {dayOf});
  if (choices.length) { sameSheet(pointId, {choices, onDone, silent}); return; }
  if (onDone) { const id = save(d => IM.issueFor(d, pointId, {now:Date.now(), uid:VZ.uid()}), '', {silent}); if (id) onDone(id); }
}
/** "지난번이랑 같은 지적이에요?" — [같아요] links (or merges, both having groups) through IM.confirmSame; [아니에요] writes
 * nothing (onNo: the caller hides its mark). choices: IM.sameAs() rows (at most 3). */
function sameSheet(pointId, {choices = null, onDone, onNo, silent = false} = {}) {
  const db = VZ.db, p = IM.point(db, pointId); if (!p) return;
  const list = (choices || IM.sameAs(db, pointId, {dayOf})).slice(0, 3);
  if (!list.length) { VZ.toast('비슷한 지난 ' + PW.of('이/가') + ' 없어요.'); return; }
  const sub = c => [c.last ? md(c.last) : '', c.why === 'measures' ? '같은 마디' : c.why === 'ai' ? 'AI 추천' : '', c.kind === 'issue' && c.title !== c.text ? '‘' + c.title + '’' : '', c.kind === 'issue' && c.count > 1 ? heardOf(c.issueId, c.count) : '', c.reason || ''].filter(Boolean).join(' · ');
  VZ.sheet({title:'지난번이랑 같은 ' + PW.of('이에요/예요') + '?', confirmClose:false,
    body:'<p class="iss-quote" data-iss-quote>“' + esc(p.text) + '”' + (pointMeta(p) ? '<small class="muted"> ' + esc(pointMeta(p)) + '</small>' : '') + '</p><div class="iss-same" data-iss-same>' +
      list.map((c, i) => '<div class="iss-same-row" data-iss-same-row="' + i + '" data-iss-same-id="' + esc(c.kind === 'issue' ? c.issueId : c.pointId) + '"><span class="iss-same-text"><strong>“' + esc(c.text || c.title) + '”</strong><small class="muted">' + esc(sub(c)) + '</small></span><button type="button" class="btn sm" data-iss-same-yes="' + i + '">같아요</button></div>').join('') +
      '</div><p class="small muted">추천이에요. 같아요를 누른 것만 ‘또 나옴’으로 이어져요.</p>',
    foot:'<button type="button" class="btn ghost block" data-iss-same-no>아니에요</button>',
    onMount:(el, close) => {
      el.querySelectorAll('[data-iss-same-yes]').forEach(b => b.onclick = () => {
        const c = list[Number(b.dataset.issSameYes)], id = save(d => IM.confirmSame(d, pointId, c, {now:Date.now(), uid:VZ.uid()}), '또 나온 ' + PW.of('으로/로') + ' 이었어요.', {silent});
        if (!id) return;
        // 재발일까요? (the one status the app proposes) when the group it joined was settled; then the caller goes on.
        close(); askRelapse(id, pointId, {silent}).then(() => onDone?.(IM.resolve(VZ.db, id)));
      });
      (el.parentNode.querySelector('[data-iss-same-no]') || el.querySelector('[data-iss-same-no]')).onclick = () => {
        close(); onNo?.();
        if (onDone) { const id = save(d => IM.issueFor(d, pointId, {now:Date.now(), uid:VZ.uid()}), '', {silent}); if (id) onDone(id); }
      };
    }});
}
/** 같은 지적 묶기 (a group is shown as 지적): suggestions (nothing saved), 같은 지적이에요 / 새 지적으로 정리 / 나중에 (writes nothing). */
function groupSheet(pointId, {onDone, silent = false} = {}) {
  const db = VZ.db, p = IM.point(db, pointId); if (!p) return;
  const cur = p.issueId && IM.issue(db, p.issueId) ? IM.resolve(db, p.issueId) : '';
  const sug = IM.suggest(db, {text:p.text, tag:p.tag, songId:p.songId}, {...opts(), exclude:cur});
  const others = IM.tops(db).filter(r => r.id !== cur && !sug.some(s => s.issueId === r.id));
  const row = (id, sub, attr) => '<button type="button" class="item" ' + attr + '="' + esc(id) + '"><span class="item-main"><span class="item-title">' + esc(IM.issue(db, id).title) + '</span><span class="item-sub">' + esc(sub) + '</span></span><span class="iss-pick-go">같은 ' + PW.of('이에요/예요') + '</span></button>';
  const sumLine = id => { const s = IM.summary(db, id, opts()); return IM.statusName(s.status) + ' · ' + heardOf(id, s.count) + (s.last ? ' · 최근 ' + md(s.last) : ''); };
  const skill = IM.TAG_SKILL[p.tag] || '';
  VZ.sheet({title:'같은 ' + N + ' 묶기', confirmClose:false, body:'<p class="iss-quote" data-iss-quote>“' + esc(p.text) + '”</p>' +
    (cur ? '<div class="card flat iss-current"><span class="small muted">지금 같은 ' + PW.of('으로/로') + ' 묶인 것</span><strong>' + esc(IM.issue(db, cur).title) + '</strong><button type="button" class="btn sm ghost" data-iss-unlink>묶음 풀기</button></div>' : '') +
    '<h3 class="iss-h3">비슷한 지난 ' + N + '</h3>' + (sug.length ? '<div class="list" data-iss-suggest>' + sug.map(s => row(s.issueId, sumLine(s.issueId), 'data-iss-link')).join('') + '</div><p class="small muted">추천이에요. 고른 것만 묶여요.</p>' : '<p class="small muted" data-iss-no-suggest>비슷한 지난 ' + PW.of('이/가') + ' 없어요.</p>') +
    (others.length ? '<details class="iss-others"><summary>다른 ' + N + ' 고르기 (' + others.length + ')</summary><div class="list">' + others.map(r => row(r.id, sumLine(r.id), 'data-iss-link')).join('') + '</div></details>' : '') +
    '<h3 class="iss-h3">새 ' + PW.of('으로/로') + ' 정리</h3><form id="iss-new-form"><label class="field"><span>' + N + ' 이름</span><input type="text" name="title" maxlength="' + IM.TITLE_MAX + '" value="' + esc(p.text) + '" required></label>' +
    '<fieldset class="field iss-fieldset"><legend>역량 (선택)</legend><div class="iss-radios">' + IM.SKILLS.map(([k, n]) => '<label class="iss-radio"><input type="checkbox" name="skill" value="' + k + '"' + (k === skill ? ' checked' : '') + '><span>' + esc(n) + '</span></label>').join('') + '</div></fieldset>' +
    '<button type="submit" class="btn secondary block" data-iss-new>새 ' + PW.of('으로/로') + ' 정리하기</button></form>',
    foot:'<button type="button" class="btn ghost block" data-close data-iss-later>나중에</button>',
    onMount:(el, close) => {
      el.querySelector('[data-iss-unlink]')?.addEventListener('click', () => { if (save(d => IM.unlink(d, pointId), '묶음을 풀었어요.')) close(); });
      el.querySelectorAll('[data-iss-link]').forEach(b => b.onclick = () => {
        const id = b.dataset.issLink;
        if (!save(d => IM.link(d, pointId, id), '같은 ' + PW.of('으로/로') + ' 묶었어요.', {silent})) return;
        close(); const next = askRelapse(id, pointId, {silent}); if (onDone) next.then(() => onDone(IM.resolve(VZ.db, id)));
      });
      const form = el.querySelector('#iss-new-form');
      form.onsubmit = e => {
        e.preventDefault();
        const uid = VZ.uid(), now = Date.now(), skillKeys = [...form.querySelectorAll('[name=skill]:checked')].map(x => x.value);
        const row = save(d => IM.createIssue(d, {title:form.title.value, skillKeys, songIds:p.songId ? [p.songId] : [], pointIds:[pointId]}, {now, uid}), '새 ' + PW.of('으로/로') + ' 정리했어요.', {silent});
        if (row) { close(); onDone?.(row.id); }
      };
    }});
}
/** "재발일까요?" — the only change the app proposes; nothing is written unless the person says so. */
async function askRelapse(issueId, pointId, {silent = false} = {}) {
  if (!SHOW_STATUS) return;
  const db = VZ.db, top = IM.resolve(db, issueId), ask = IM.proposals(db, top, {dayOf}).find(x => x.kind === 'relapsed' && (!pointId || x.pointId === pointId));
  if (!ask) return;
  const was = IM.statusName(IM.current(db, top).status);
  if (await VZ.confirm('재발일까요?', '이 ' + PW.of('은/는') + ' ‘' + was + '’였어요. 새 ' + PW.of('이/가') + ' 묶였어요. 재발로 기록할까요?', {ok:'재발로 기록', cancel:'아니요'}))
    save(d => IM.setStatus(d, top, 'relapsed', {now:Date.now()}), '재발로 기록했어요.', {silent});
}
function statusSheet(issueId) {
  const db = VZ.db, cur = IM.current(db, issueId);
  VZ.sheet({title:'상태 고르기', variant:'page', confirmClose:false, body:'<p class="small muted">상태는 내가 골라요. 앱은 ' + PW.of('이/가') + ' 없었다고 해결됐다고 보지 않아요.</p><div class="list iss-status-list">' +
    IM.STATUSES.map(([k, n, sub]) => '<button type="button" class="item" data-iss-set-status="' + k + '" aria-pressed="' + (cur.status === k) + '"><span class="item-main"><span class="item-title">' + esc(n) + '</span><span class="item-sub">' + esc(sub) + '</span></span>' + (cur.status === k ? '<i class="ph-bold ph-check" aria-label="지금 상태"></i>' : '') + '</button>').join('') + '</div>' +
    '<label class="field" style="margin-top:12px"><span>메모 (선택)</span><input type="text" name="note" maxlength="' + IM.NOTE_MAX + '" data-iss-status-note></label>' +
    (cur.history.length ? '<h3 class="iss-h3">상태 기록</h3><ul class="iss-history">' + cur.history.slice().reverse().map(r => '<li>' + esc(md(dayOf(r.at))) + ' · ' + esc(IM.statusName(r.status)) + (r.issueId !== issueId ? ' <span class="badge">합친 ' + N + '</span>' : '') + (r.note ? ' <span class="muted">' + esc(r.note) + '</span>' : '') + '</li>').join('') + '</ul>' : ''),
    onMount:(el, close) => el.querySelectorAll('[data-iss-set-status]').forEach(b => b.onclick = () => {
      const note = el.querySelector('[data-iss-status-note]').value;
      if (save(d => IM.setStatus(d, issueId, b.dataset.issSetStatus, {now:Date.now(), note}), '상태를 ‘' + IM.statusName(b.dataset.issSetStatus) + '’로 기록했어요.')) close();
    })});
}
function solutionSheet({issueId, lessonId = '', solution:s = null} = {}) {
  const lessons = [...VZ.db.lessons].filter(l => VZ.lessonStatus(l) !== 'cancelled').sort((a, b) => VZ.lessonSort(b, a)).slice(0, 30);
  VZ.sheet({title:s ? '해결책 고치기' : '해결책 추가', body:'<form id="iss-sol-form"><label class="field"><span>해결책 <span class="req">*</span></span><textarea name="text" rows="3" maxlength="' + IM.TEXT_MAX + '" required autofocus placeholder="예: 턱 아래 손가락 대고 롱톤">' + esc(s?.text || '') + '</textarea></label>' +
    '<fieldset class="field iss-fieldset"><legend>누구의 방법인가요?</legend>' + radios('source', IM.SOURCES, s?.source || (lessonId ? 'teacher' : 'self')) + '</fieldset>' +
    (!s ? '<label class="field"><span>레슨 (선택)</span><select name="lesson"><option value="">레슨 없이</option>' + lessons.map(l => '<option value="' + esc(l.id) + '"' + (l.id === lessonId ? ' selected' : '') + '>' + esc(VZ.dateLabel(l.date)) + '</option>').join('') + '</select></label>' : '') +
    '<p class="small muted">선생님 이름은 기록일 뿐이에요. 계정이나 권한과는 상관없어요.</p></form>',
    foot:'<div class="btn-row">' + (s ? '<button type="button" class="btn danger" data-iss-del-sol>삭제</button>' : '') + '<button type="submit" form="iss-sol-form" class="btn" style="flex:2">저장</button></div>',
    onMount:(el, close) => {
      const form = el.querySelector('form');
      el.parentNode.querySelector('[data-iss-del-sol]')?.addEventListener('click', async () => {
        const n = IM.trialsOf(VZ.db, s.id).length;
        if (!await VZ.confirm('해결책 삭제', '이 해결책' + (n ? '과 시도 ' + n + '개' : '') + '를 삭제할까요? 녹음은 지우지 않아요.' + backup(), {ok:'삭제', danger:true})) return;
        if (save(d => IM.removeSolution(d, s.id), '해결책을 삭제했어요.')) close();
      });
      form.onsubmit = e => {
        e.preventDefault();
        const source = form.source.value;
        if (s) { if (save(d => IM.editSolution(d, s.id, {text:form.text.value, source}), '해결책을 저장했어요.')) close(); return; }
        const uid = VZ.uid(), now = Date.now();
        if (save(d => IM.addSolution(d, {issueId, source, lessonId:form.lesson.value, text:form.text.value}, {now, uid}), '해결책을 추가했어요.')) close();
      };
    }});
}
/** 해봤어요: one tap for the result, a recording of today offered (not chosen) when there is one. */
function trialSheet({solutionId, trial:t = null} = {}) {
  const db = VZ.db, s = IM.solution(db, solutionId || t?.target); if (!s) return;
  const iss = IM.summary(db, s.issueId, opts()), date = t?.date || today();
  const takes = t ? [] : (M?.cached?.() || []).filter(m => M.dateOf(m) === date && (!iss?.songIds.length || iss.songIds.includes(m.songId))).slice(0, 4);
  VZ.sheet({title:t ? '시도 고치기' : '해봤어요', body:'<form id="iss-trial-form"><p class="iss-quote">“' + esc(s.text) + '”</p><p class="small muted">' + esc(md(date)) + '</p>' +
    '<fieldset class="field iss-fieldset"><legend>해 보니 어땠나요? <span class="badge">내 평가</span></legend>' + radios('result', IM.RESULTS, t?.result || '') + '</fieldset>' +
    (takes.length ? '<fieldset class="field iss-fieldset"><legend>오늘 녹음 연결 (선택)</legend>' + radios('media', [['', '연결 안 함'], ...takes.map(m => [m.id, M.label(m)])], '') + '</fieldset>' : '') +
    '<label class="field"><span>메모 (선택)</span><input type="text" name="note" maxlength="' + IM.NOTE_MAX + '" value="' + esc(t?.note || '') + '" placeholder="예: 쌤 방법 + 숨을 반 박 일찍"></label></form>',
    foot:'<div class="btn-row">' + (t ? '<button type="button" class="btn danger" data-iss-del-trial>삭제</button>' : '') + '<button type="submit" form="iss-trial-form" class="btn" style="flex:2">저장</button></div>',
    onMount:(el, close) => {
      const form = el.querySelector('form');
      el.parentNode.querySelector('[data-iss-del-trial]')?.addEventListener('click', async () => {
        if (!await VZ.confirm('시도 삭제', '이 시도 기록을 삭제할까요? 녹음은 지우지 않아요.' + backup(), {ok:'삭제', danger:true})) return;
        if (save(d => IM.removeTrial(d, t.id), '시도 기록을 삭제했어요.')) close();
      });
      form.onsubmit = e => {
        e.preventDefault();
        const result = form.querySelector('[name=result]:checked')?.value; if (!result) { VZ.toast('결과를 골라 주세요.', 'error'); return; }
        if (t) { if (save(d => IM.editTrial(d, t.id, {result, note:form.note.value}), '시도를 저장했어요.')) close(); return; }
        const mediaId = form.querySelector('[name=media]:checked')?.value || '', songId = (M?.cached?.() || []).find(m => m.id === mediaId)?.songId || '';
        const now = Date.now();
        if (save(d => IM.addTrial(d, {target:s.id, result, date, mediaId, songId, note:form.note.value}, {now}), '시도를 기록했어요.')) close();
      };
    }});
}
function mergeSheet(issueId) {
  const db = VZ.db, me = IM.issue(db, issueId), s = IM.summary(db, issueId, opts());
  const sug = IM.suggest(db, {text:me.title}, {...opts(), exclude:issueId}).map(x => x.issueId);
  const list = [...sug, ...IM.tops(db).map(r => r.id).filter(id => id !== issueId && !sug.includes(id))].filter(id => !IM.members(db, issueId).includes(id));
  VZ.sheet({title:'다른 ' + PW.of('과/와') + ' 합치기', confirmClose:false, body:'<p class="small muted">‘' + esc(me.title) + '’를 어느 ' + N + '에 합칠까요? 아무것도 지우지 않고, 언제든 되돌릴 수 있어요.</p>' +
    (list.length ? '<div class="list">' + list.map(id => '<button type="button" class="item" data-iss-merge-into="' + esc(id) + '"><span class="item-main"><span class="item-title">' + esc(IM.issue(db, id).title) + '</span><span class="item-sub">' + heardOf(id, IM.stats(db, id).count) + (sug.includes(id) ? ' · 추천' : '') + '</span></span><i class="ph ph-caret-right chev"></i></button>').join('') + '</div>' : '<p class="muted">합칠 수 있는 다른 ' + PW.of('이/가') + ' 없어요.</p>'),
    onMount:(el, close) => el.querySelectorAll('[data-iss-merge-into]').forEach(b => b.onclick = async () => {
      const into = b.dataset.issMergeInto;
      close();
      if (!await VZ.confirm(N + ' 합치기', '‘' + me.title + '’를 ‘' + IM.issue(VZ.db, into).title + '’에 합칠까요?\n' + N + ' ' + s.count + '회, 해결책 ' + s.solutions + '개, 시도 ' + s.trials + '회가 함께 보여요. 아무것도 지우지 않고, 언제든 되돌릴 수 있어요.', {ok:'합치기'})) return;
      if (save(d => IM.merge(d, issueId, into), PW.of('을/를') + ' 합쳤어요.')) VZ.nav(hash(into));
    })});
}
function splitSheet(issueId) {
  const db = VZ.db, pts = IM.pointsOf(db, issueId, dayOf);
  VZ.sheet({title:N + ' 나누기', body:'<form id="iss-split-form"><p class="small muted">따로 떼어 낼 ' + PW.of('을/를') + ' 골라요. 해결책은 옮기지 않아요.</p><div class="list">' +
    pts.map(p => '<label class="item"><input type="checkbox" name="pt" value="' + esc(p.id) + '"><span class="item-main"><span class="item-title">' + esc(p.text) + '</span><span class="item-sub">' + esc(md(IM.occDate(db, p, dayOf)) + (IM.lessonGone(db, p) ? ' · ' + VZ.MISSING.lesson : '')) + '</span></span></label>').join('') + '</div>' +
    '<label class="field" style="margin-top:12px"><span>떼어 낸 ' + N + ' 이름 (비우면 첫 ' + N + ')</span><input type="text" name="title" maxlength="' + IM.TITLE_MAX + '"></label></form>',
    foot:'<button type="submit" form="iss-split-form" class="btn block">나누기</button>',
    onMount:(el, close) => {
      const form = el.querySelector('form');
      form.onsubmit = e => {
        e.preventDefault();
        const ids = [...form.querySelectorAll('[name=pt]:checked')].map(x => x.value);
        if (!ids.length) { VZ.toast('옮길 ' + PW.of('을/를') + ' 골라 주세요.', 'error'); return; }
        if (ids.length === pts.length) { VZ.toast('모든 ' + PW.of('을/를') + ' 옮길 수는 없어요. 하나는 남겨 주세요.', 'error'); return; }
        const uid = VZ.uid(), now = Date.now();
        const row = save(d => IM.split(d, issueId, ids, {title:form.title.value.trim(), now, uid}), PW.of('을/를') + ' 나눴어요.');
        if (row) { close(); VZ.nav(hash(row.id)); }
      };
    }});
}
function editIssueSheet(issueId) {
  const r = IM.issue(VZ.db, issueId), songs = VZ.songsNewest();
  VZ.sheet({title:N + ' 고치기', body:'<form id="iss-edit-form"><label class="field"><span>' + N + ' 이름 <span class="req">*</span></span><input type="text" name="title" maxlength="' + IM.TITLE_MAX + '" required value="' + esc(r.title) + '"></label>' +
    '<fieldset class="field iss-fieldset"><legend>역량 (최대 3)</legend><div class="iss-radios">' + IM.SKILLS.map(([k, n]) => '<label class="iss-radio"><input type="checkbox" name="skill" value="' + k + '"' + ((r.skillKeys || []).includes(k) ? ' checked' : '') + '><span>' + esc(n) + '</span></label>').join('') + '</div></fieldset>' +
    (songs.length ? '<fieldset class="field iss-fieldset"><legend>관련 곡</legend><div class="iss-radios">' + songs.slice(0, 30).map(s => '<label class="iss-radio"><input type="checkbox" name="song" value="' + esc(s.id) + '"' + ((r.songIds || []).includes(s.id) ? ' checked' : '') + '><span>' + esc(s.title) + '</span></label>').join('') + '</div></fieldset>' : '') + '</form>',
    foot:'<div class="btn-row"><button type="button" class="btn danger" data-iss-del-issue>' + N + ' 기록 삭제</button><button type="submit" form="iss-edit-form" class="btn" style="flex:2">저장</button></div>',
    onMount:(el, close) => {
      const form = el.querySelector('form');
      el.parentNode.querySelector('[data-iss-del-issue]').onclick = async () => {
        const plan = IM.deletePlan(VZ.db, issueId);
        if (!await VZ.confirm(N + ' 기록 삭제', '‘' + r.title + '’ 기록을 삭제할까요?\n레슨에 적은 ' + N + ' ' + plan.points.length + '개는 남기고, 같은 ' + N + '으로 이어 둔 것만 풀어요.' + ((n => n ? '\n여기에만 남긴 기록 ' + n + '개는 지워져요.' : '')(plan.solutions.length + plan.statuses.length + plan.trials.length)) + (plan.takes.length ? '\n녹음 ' + plan.takes.length + '개는 이 ' + N + '에서만 떼요.' : '') + '\n녹음·레슨·곡은 그대로예요.' + (plan.unmerge.length ? '\n여기에 합친 ' + N + ' ' + plan.unmerge.length + '개는 다시 따로 보여요.' : '') + backup('\n'), {ok:'삭제', danger:true})) return;
        if (save(d => IM.removeIssue(d, issueId), N + ' 기록을 삭제했어요.')) { close(); location.replace(SHOW_STATUS ? '#/issues' : LIST); }
      };
      form.onsubmit = e => {
        e.preventDefault();
        const skillKeys = [...form.querySelectorAll('[name=skill]:checked')].map(x => x.value), songIds = [...form.querySelectorAll('[name=song]:checked')].map(x => x.value);
        if (skillKeys.length > 3) { VZ.toast('역량은 3개까지 고를 수 있어요.', 'error'); return; }
        if (save(d => IM.editIssue(d, issueId, {title:form.title.value, skillKeys, ...(form.querySelector('[name=song]') ? {songIds} : {})}), PW.of('을/를') + ' 저장했어요.')) close();
      };
    }});
}

// ---------- shared clicks ----------
document.addEventListener('click', e => {
  const t = e.target.closest?.('[data-iss-sev],[data-iss-move],[data-iss-edit-point],[data-iss-group],[data-iss-same],[data-iss-homework],[data-iss-try],[data-iss-edit-sol],[data-iss-edit-trial],[data-iss-add-sol],[data-iss-sol-point],[data-iss-focus]');
  if (!t) return;
  const d = t.dataset, db = VZ.db;
  if (d.issSev) {
    const p = IM.point(db, d.point); if (!p) return;
    const n = Number(d.issSev), next = p.severity === n ? '' : n; // tapping the chosen dot again clears it
    save(x => IM.editPoint(x, p.id, {severity:next}));
  } else if (d.issMove) {
    const p = IM.point(db, d.point); if (!p?.lessonId) return;
    const ids = IM.lessonPoints(db, p.lessonId).map(x => x.id), i = ids.indexOf(p.id), j = i + Number(d.issMove);
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    if (save(x => IM.reorder(x, ids))) requestAnimationFrame(() => document.querySelector('[data-iss-move="' + d.issMove + '"][data-point="' + CSS.escape(p.id) + '"]:not([disabled])')?.focus());
  } else if (d.issEditPoint) { const p = IM.point(db, d.issEditPoint); if (p) pointSheet({point:p}); }
  else if (d.issGroup) groupSheet(d.issGroup);
  else if (d.issSame) sameSheet(d.issSame);
  else if (d.issHomework) {
    const p = IM.point(db, d.issHomework); if (!p) return;
    // One tap, as [이번 주] on the lesson screen (owner 2026-12-11): into the lesson 이번 주 is read for. Without a lesson
    // to put it in, the sheet (where a lesson can be chosen).
    const l = (db.lessons || []).find(x => x && x.id === (VZ.lessonDirections?.lessonId() || p.lessonId));
    if (l && VZ.lessonDay?.weekTap) VZ.lessonDay.weekTap(l, p);
    else VZ.taskSheet({lessonId:p.lessonId || '', songId:p.songId || '', title:p.text, pointId:p.id});
  } else if (d.issTry) trialSheet({solutionId:d.issTry});
  else if (d.issEditSol) { const s = IM.solution(db, d.issEditSol); if (s) solutionSheet({issueId:s.issueId, solution:s}); }
  else if (d.issEditTrial) { const tr = IM.trialRows(db).find(x => x.id === d.issEditTrial); if (tr) trialSheet({trial:tr}); }
  else if (d.issAddSol) solutionSheet({issueId:d.issAddSol, lessonId:d.lesson || ''});
  else if (d.issSolPoint) {
    const p = IM.point(db, d.issSolPoint); if (!p) return;
    const id = save(x => IM.issueFor(x, p.id, {now:Date.now(), uid:VZ.uid()}));
    if (id) solutionSheet({issueId:id, lessonId:p.lessonId || ''});
  }
  else if (d.issFocus) {
    const [period, id] = [d.issFocus, d.issue], plan = period === 'month' ? 'month:' + today().slice(0, 7) : 'week:' + monday(today());
    save(x => IM.setFocus(x, plan, id, 2), period === 'month' ? '이번 달 집중 ' + PW.of('으로/로') + ' 담았어요.' : '이번 주 집중 ' + PW.of('으로/로') + ' 담았어요.');
  }
});
const monday = ymd => { const d = VZ.parseYmd(ymd); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return VZ.ymd(d); };
const weekRow = () => VZ.db.practicePlans?.find(p => p && p.id === 'week:' + monday(today())) || null;
const monthRow = () => VZ.db.practicePlans?.find(p => p && p.id === 'month:' + today().slice(0, 7)) || null;

// ---------- 지적 상세 #/issue/<id> (a group, shown as one 지적) ----------
function sevSvg(line) {
  if (!line.length) return '';
  const W = 300, H = 120, x = i => line.length === 1 ? W / 2 : 24 + i * (W - 48) / (line.length - 1), y = v => 14 + (5 - v) / 4 * 80;
  const pts = line.map((p, i) => [x(i), y(p.severity)]);
  return '<svg class="iss-sev-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc('레슨별 심각도, 내 평가: ' + line.map(p => md(p.date) + ' ' + p.severity).join(', ')) + '">' +
    [1, 3, 5].map(v => '<line x1="16" x2="' + (W - 8) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="#EAECF0"/><text x="2" y="' + (y(v) + 4) + '" font-size="10" fill="#98A2B3">' + v + '</text>').join('') +
    (pts.length > 1 ? '<polyline points="' + pts.map(p => p.join(',')).join(' ') + '" fill="none" stroke="#7A32F5" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>' : '') +
    pts.map((p, i) => '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="5" fill="#fff" stroke="#7A32F5" stroke-width="2.5"/><text x="' + p[0] + '" y="' + (H - 4) + '" font-size="10" text-anchor="middle" fill="#667085">' + esc(md(line[i].date).replace(/월 /, '/').replace('일', '')) + '</text>').join('') + '</svg>';
}
function timeline(db, id, st, hw = []) {
  const sols = SHOW_STATUS ? IM.solutionsOf(db, id) : [], statusRows = SHOW_STATUS ? IM.current(db, id).history : [], ev = [];
  // 상태·해결책·해봤어요 are not shown (owner 2026-12-09): the lessons it was given in, and the days of [지켰어요].
  if (!SHOW_STATUS) {
    const days = new Map();
    for (const t of hw) for (const ms of Array.isArray(t.kept) ? t.kept : []) if (Number(ms) > 0) { const d = dayOf(Number(ms)); days.set(d, (days.get(d) || 0) + 1); }
    for (const [d, n] of days) ev.push({date:d, order:1, html:'<div class="iss-tl-row" data-iss-tl-kept><span class="small muted">' + esc(md(d)) + '</span> 지켰어요' + (n > 1 ? ' ' + n + '번' : '') + '</div>'});
    for (const t of hw) if (t.status === 'done' && Number(t.doneAt) > 0) ev.push({date:dayOf(Number(t.doneAt)), order:2, html:'<div class="iss-tl-row" data-iss-tl-done><span class="small muted">' + esc(md(dayOf(Number(t.doneAt)))) + '</span> <span class="badge ok">끝</span></div>'});
  }
  for (const g of st.lessons) ev.push({date:g.date, order:0, html:'<div class="iss-tl-lesson"><strong>' + esc(md(g.date)) + ' ' + (g.deleted ? '<span class="badge">' + VZ.MISSING.lesson + '</span>' : g.lessonId ? '<a href="#/lesson/' + encodeURIComponent(g.lessonId) + '">레슨</a>' : '레슨 없이') + '</strong>' +
    '<ul>' + g.points.map(p => '<li data-iss-tl-point="' + esc(p.id) + '">' + esc(p.text) + (SHOW_SEVERITY && p.severity ? ' <span class="small muted">심각도 ' + p.severity + '</span>' : '') + (p.fromMark ? ' <span class="badge">악보 필기</span>' : '') + '</li>').join('') + '</ul>' +
    sols.filter(s => g.lessonId && s.lessonId === g.lessonId).map(s => '<p class="small">해결책: ' + esc(s.text) + '</p>').join('') + '</div>'});
  for (const s of sols) for (const t of s.rep.list) ev.push({date:t.date, order:1, html:'<div class="iss-tl-row"><span class="small muted">' + esc(md(t.date)) + '</span> 시도 · ' + esc(s.text) + ' ' + resultChip(t.result) + mediaChip(t.mediaId) + '</div>'});
  let prev = '';
  for (const r of statusRows) { ev.push({date:dayOf(r.at), order:2, html:'<div class="iss-tl-row"><span class="small muted">' + esc(md(dayOf(r.at))) + '</span> 상태: ' + (prev ? esc(IM.statusName(prev)) + ' → ' : '') + esc(IM.statusName(r.status)) + '</div>'}); prev = r.status; }
  return ev.sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.order - b.order).map(x => x.html).join('');
}
function detail(r) {
  const db = VZ.db, id = r.params[0], row = IM.issue(db, id);
  if (!row) return VZ.empty('stack', PW.of('을/를') + ' 찾을 수 없어요.', '<a class="btn sm" href="' + (SHOW_STATUS ? '#/issues' : LIST) + '">' + N + ' 목록</a>');
  const top = IM.resolve(db, id);
  if (top !== id) return '<div class="card iss-merged" data-iss-merged><p>이 ' + PW.of('은/는') + ' ‘' + esc(IM.issue(db, top).title) + '’에 합쳐졌어요.</p><div class="btn-row"><a class="btn sm" href="' + hash(top) + '" data-iss-go-top>그 ' + PW.of('으로/로') + ' 가기</a><button type="button" class="btn sm ghost" data-iss-unmerge="' + esc(id) + '">되돌리기</button></div></div>';
  const st = IM.stats(db, id, opts()), cur = IM.current(db, id), sols = IM.solutionsOf(db, id), ask = IM.proposals(db, id, {dayOf});
  const pts = IM.pointsOf(db, id, dayOf), hw = IM.homeworkOf(db, pts.map(p => p.id)), merged = IM.issueRows(db).filter(x => x.mergedInto === id);
  const songIds = [...new Set([...(row.songIds || []), ...pts.map(p => p.songId).filter(Boolean)])].filter(s => VZ.song(s));
  const trials = sols.reduce((n, s) => n + s.rep.n, 0);
  const takes = [...new Set(sols.flatMap(s => s.rep.list.map(t => t.mediaId)).filter(Boolean))];
  return '<section class="iss-detail" data-iss-detail="' + esc(id) + '"><div class="card iss-head"><div class="iss-head-row"><h2 class="iss-title" data-iss-title>' + esc(row.title) + '</h2><button type="button" class="icon-btn" data-iss-edit-issue aria-label="' + N + ' 고치기"><i class="ph ph-pencil-simple"></i></button></div>' +
    '<div class="iss-chips">' + (SHOW_STATUS ? '<button type="button" class="iss-status-btn" data-iss-status aria-label="상태 ' + esc(IM.statusName(cur.status)) + ', 바꾸기">' + statusChip(cur.status) + '<i class="ph ph-caret-down" aria-hidden="true"></i></button>' : '') +
    (row.skillKeys || []).map(k => '<span class="badge">' + esc(IM.SKILLS.find(s => s[0] === k)?.[1] || k) + '</span>').join('') + songIds.map(s => '<a class="badge accent" href="#/song/' + encodeURIComponent(s) + '">' + esc(VZ.songTitle(s)) + '</a>').join('') + '</div>' +
    '<p class="iss-numbers" data-iss-numbers><strong>' + heardOf(id, st.count) + '</strong>' + (st.first ? ' · 처음 ' + esc(md(st.first)) + ' · 최근 ' + esc(md(st.last)) : '') + (SHOW_STATUS ? ' · 해결책 ' + sols.length + '가지 · 시도 ' + trials + '회' : '') + '</p>' +
    (st.silent ? '<p class="small muted" data-iss-silent>최근 ' + st.silent + '번 레슨에서 언급 없음</p>' : '') +
    // "지켰는데 또 나옴" (app/direction-homework.js). How often it came up is said once, in the line above.
    (VZ.homework ? (r => r?.afterDone ? '<p class="hw-agains" data-iss-again>' + VZ.homework.repeatHtml({...r, n:0}) + '</p>' : '')(VZ.homework.repeatOfGroup(id)) : '') + '</div>' +
    (SHOW_STATUS && ask.length ? '<div class="card iss-ask" data-iss-relapse role="status"><p>이 ' + PW.of('은/는') + ' ‘' + esc(IM.statusName(cur.status)) + '’였는데 새 ' + PW.of('이/가') + ' 묶였어요. 재발일까요?</p><div class="btn-row"><button type="button" class="btn sm" data-iss-relapse-yes>재발로 기록</button><button type="button" class="btn sm ghost" data-iss-relapse-no>아니요</button></div></div>' : '') +
    // 이번 주: its [지켰어요 n/3] rows, or the way to put it into 이번 주 (the newest time it was given).
    '<div class="card iss-week" data-iss-week>' + (hw.length ? '<p class="small muted">[지켰어요] 3번이면 끝나요. 녹음은 세지 않아요.</p><div class="list" data-iss-hw>' + hw.map(VZ.taskRow).join('') + '</div>'
      : '<p class="small muted">아직 이번 주에 넣지 않았어요.</p>' + (pts.length ? '<button type="button" class="btn secondary block" data-iss-homework="' + esc(pts.at(-1).id) + '"><i class="ph ph-plus" aria-hidden="true"></i>이번 주에 하기</button>' : '')) + '</div>' +
    '<div data-ba-card="' + esc(id) + '"></div>' +
    (!SHOW_SEVERITY ? '' : '<h3 class="iss-h3">레슨별 심각도 ' + SELF + '</h3><div class="card iss-sev-card">' + (st.line.length ? sevSvg(st.line) + (st.line.length < 2 ? '<p class="small muted">레슨이 더 쌓이면 흐름이 보여요.</p>' : '') : '<p class="small muted">심각도를 매긴 ' + PW.of('이/가') + ' 아직 없어요. 레슨 정리에서 점을 눌러 매겨요.</p>') +
    '<p class="small muted">심각도는 내가 느낀 값이에요. 녹음으로 잰 값과 섞지 않아요.</p></div>') +
    (SHOW_STATUS ? '<h3 class="iss-h3">해결책 <button type="button" class="iss-link" data-iss-add-sol="' + esc(id) + '">+ 추가</button></h3>' +
      (sols.length ? '<ul class="iss-sols card">' + sols.slice(0, 20).map(s => solutionRow(s)).join('') + '</ul>' : VZ.empty('lightbulb', '아직 해결책이 없어요.', '<button type="button" class="btn sm" data-iss-add-sol="' + esc(id) + '">해결책 추가</button>'))
      // 해결책 written before stay readable (nothing is deleted); no new ones.
      : sols.length ? '<h3 class="iss-h3">예전에 적은 방법</h3><ul class="iss-sols card" data-iss-old-sols>' + sols.slice(0, 20).map(s => solutionRow(s)).join('') + '</ul>' : '') +
    '<h3 class="iss-h3">레슨별 변화</h3><div class="card iss-timeline">' + timeline(db, id, st, hw) + '</div>' +
    ((takes.length || songIds.length) ? '<h3 class="iss-h3">연결</h3><div class="card iss-links">' : '<div hidden>') +
    (takes.length ? '<p class="small muted">예전에 붙인 녹음</p><div class="iss-media-row">' + takes.map(mediaChip).join('') + '</div>' : '') +
    (songIds.length ? '<p class="small muted">녹음으로 잰 값(측정)은 곡 분석에서 따로 봐요.</p><div class="iss-media-row">' + songIds.map(s => '<a class="iss-media" href="#/growth-song/' + encodeURIComponent(s) + '" data-iss-analysis><i class="ph ph-chart-line-up" aria-hidden="true"></i>' + esc(VZ.songTitle(s)) + ' 곡 분석 <span class="badge">측정</span></a>').join('') + '</div>' : '') + '</div>' +
    (merged.length ? '<h3 class="iss-h3">합친 ' + N + '</h3><div class="list">' + merged.map(m => '<div class="item"><span class="item-main"><span class="item-title">' + esc(m.title) + '</span></span><button type="button" class="btn sm ghost" data-iss-unmerge="' + esc(m.id) + '">되돌리기</button></div>').join('') + '</div>' : '') +
    (SHOW_STATUS ? '<div class="iss-manage"><button type="button" class="btn ghost" data-iss-merge><i class="ph ph-arrows-merge" aria-hidden="true"></i>다른 ' + PW.of('과/와') + ' 합치기</button>' + (pts.length > 1 ? '<button type="button" class="btn ghost" data-iss-split><i class="ph ph-arrows-split" aria-hidden="true"></i>나누기</button>' : '') + '</div>' : '') + '</section>';
}
// #/issue/<id>/compare: 전 ↔ 후 비교 듣기 (app/issue-takes.js) — the same route, so 뒤로 and the tab rules stay as they are.
const compare = r => r.params[1] === 'compare' && VZ.issueTakes;
VZ.route(IM.ROUTES.detail, {title:r => compare(r) ? '녹음 비교' : N, back:true, tab:'calendar', tabFrom:['home', 'songs', 'growth'],
  render:r => compare(r) ? VZ.issueTakes.compareView(r) : detail(r), mount(main, r) {
  if (compare(r)) { VZ.issueTakes.compareMount(main, r); return; }
  const id = r.params[0];
  main.querySelectorAll('[data-iss-unmerge]').forEach(b => b.onclick = () => save(d => IM.unmerge(d, b.dataset.issUnmerge), '합치기를 되돌렸어요.'));
  if (!main.querySelector('[data-iss-detail]')) return;
  main.querySelector('[data-iss-edit-issue]').onclick = () => editIssueSheet(id);
  main.querySelector('[data-iss-status]')?.addEventListener('click', () => statusSheet(id));
  main.querySelector('[data-iss-merge]')?.addEventListener('click', () => mergeSheet(id));
  main.querySelector('[data-iss-split]')?.addEventListener('click', () => splitSheet(id));
  main.querySelector('[data-iss-relapse-yes]')?.addEventListener('click', () => save(d => IM.setStatus(d, id, 'relapsed', {now:Date.now()}), '재발로 기록했어요.'));
  main.querySelector('[data-iss-relapse-no]')?.addEventListener('click', () => main.querySelector('[data-iss-relapse]')?.remove());
  VZ.issueTakes?.card(main.querySelector('[data-ba-card]'), id); // 녹음 기록 (app/issue-takes.js)
}, leave() { VZ.issueTakes?.leave(); }});

// ---------- 지적 목록 #/issues ----------
// 목록은 하나 (owner 2026-12-10): with 상태 off, #/issues opens the one 디렉션 list (#/homework, app/lesson-tab.js
// VZ.lessonDirections), where a 한 번 나온 디렉션 is listed too. The old list below stays for SHOW_STATUS.
let listStatus = 'all', listSort = 'recent', showMerged = false;
function listView(r) {
  const db = VZ.db, song = r.query?.get('song') || '';
  const all = IM.tops(db).map(x => IM.summary(db, x.id, opts())).filter(x => x && (!song || x.songIds.includes(song)));
  const counts = IM.counts(db), shown = all.filter(x => !SHOW_STATUS || listStatus === 'all' || x.status === listStatus);
  const sev = id => { const l = IM.stats(db, id).line; return l.length ? l.at(-1).severity : 0; };
  shown.sort(listSort === 'count' ? (a, b) => b.count - a.count || b.last.localeCompare(a.last) : listSort === 'severity' ? (a, b) => sev(b.issueId) - sev(a.issueId) || b.last.localeCompare(a.last) : (a, b) => b.last.localeCompare(a.last) || b.count - a.count);
  const merged = IM.issueRows(db).filter(x => IM.resolve(db, x.id) !== x.id);
  const focus = IM.focus(db, opts()), week = weekRow(), month = monthRow();
  const chosen = (row, id) => (row?.issueTargets || []).some(t => t?.issueId === id);
  const loose = IM.unlinked(db).sort((a, b) => IM.occDate(db, b, dayOf).localeCompare(IM.occDate(db, a, dayOf)));
  return (song ? '<p class="small muted">' + esc(VZ.songName(song)) + '의 ' + N + '만 보여요. <a href="#/issues">전체 보기</a></p>' : '') +
    (focus.length ? '<div class="card iss-focus" data-iss-focus-card><strong>집중해 볼 ' + N + '</strong><p class="small muted">최근 4번 레슨에서 2번 이상 나온 ' + PW.of('이에요/예요') + '. 담을지는 내가 골라요.</p>' +
      focus.map(f => '<div class="iss-focus-row" data-iss-focus-row="' + esc(f.issueId) + '"><a href="' + hash(f.issueId) + '">' + esc(f.title) + ' · 최근 4번 중 ' + f.count + '번</a><div class="btn-row">' +
        (chosen(week, f.issueId) ? '<span class="badge ok">이번 주 집중</span>' : '<button type="button" class="btn sm secondary" data-iss-focus="week" data-issue="' + esc(f.issueId) + '">이번 주</button>') +
        (chosen(month, f.issueId) ? '<span class="badge ok">이번 달 집중</span>' : '<button type="button" class="btn sm ghost" data-iss-focus="month" data-issue="' + esc(f.issueId) + '">이번 달</button>') + '</div></div>').join('') + '</div>' : '') +
    (SHOW_STATUS ? '<div class="iss-filter" role="group" aria-label="상태로 거르기">' + [['all', '전체', all.length], ...IM.STATUSES.map(([k, n]) => [k, n, counts[k]])].map(([k, n, c]) => '<button type="button" class="chip" data-iss-filter="' + k + '" aria-pressed="' + (listStatus === k) + '">' + esc(n) + ' ' + c + '</button>').join('') + '</div>' : '') +
    '<div class="seg iss-sort" role="group" aria-label="정렬">' + [['recent', '최근 ' + N + '순'], ['count', '많이 들은 순'], ['severity', '심각도 높은 순']].map(([k, n]) => '<button type="button" data-iss-sort="' + k + '" aria-pressed="' + (listSort === k) + '">' + n + '</button>').join('') + '</div>' +
    (shown.length ? '<div class="list iss-list">' + shown.map(x => '<a class="item iss-row" href="' + hash(x.issueId) + '" data-iss-row="' + esc(x.issueId) + '"><span class="item-main"><span class="item-title">' + esc(x.title) + '</span><span class="item-sub">' + esc(heardOf(x.issueId, x.count) + (x.last ? ' · 최근 ' + md(x.last) : '') + (SHOW_STATUS ? ' · 해결책 ' + x.solutions : '')) + '</span>' +
      (x.silent ? '<span class="item-sub iss-silent" data-iss-silent>최근 ' + x.silent + '번 레슨에서 언급 없음</span>' : '') + '</span>' + (SHOW_STATUS ? '<span class="iss-row-tags">' + statusChip(x.status) + (x.lastResult ? resultChip(x.lastResult) : '') + '</span>' : '') + '<i class="ph ph-caret-right chev"></i></a>').join('') + '</div>'
      : VZ.empty('stack', all.length ? '이 상태의 ' + PW.of('이/가') + ' 없어요.' : '아직 또 나온 ' + PW.of('이/가') + ' 없어요. 레슨 화면에서 ' + PW.of('을/를') + ' 적으면 여기 모여요.')) +
    (merged.length ? '<button type="button" class="btn ghost block iss-merged-toggle" data-iss-show-merged aria-expanded="' + showMerged + '">합쳐진 ' + N + ' ' + merged.length + '개 ' + (showMerged ? '숨기기' : '보기') + '</button>' +
      (showMerged ? '<div class="list">' + merged.map(x => '<a class="item" href="' + hash(x.id) + '"><span class="item-main"><span class="item-title">' + esc(x.title) + '</span><span class="item-sub">→ ' + esc(IM.issue(db, IM.resolve(db, x.id)).title) + '</span></span></a>').join('') + '</div>' : '') : '') +
    (loose.length ? '<h2 class="sec">한 번 나온 ' + N + ' <span class="small muted">' + loose.length + '개</span></h2><p class="small muted">악보에 적은 ' + N + '도 레슨 ' + PW.of('이에요/예요') + '. 지난번에도 나온 ' + PW.of('이면/면') + ' 확인을 눌러 이어 주세요.</p><div class="list" data-iss-loose>' +
      loose.slice(0, 30).map(p => '<div class="item"><span class="item-main"><span class="item-title">' + esc(p.text) + '</span><span class="item-sub">' + esc([md(IM.occDate(db, p, dayOf)), p.lessonId ? lessonName(p.lessonId) : '레슨 없이', pointMeta(p)].filter(Boolean).join(' · ')) + '</span></span>' + (SHOW_STATUS ? '<button type="button" class="btn sm secondary" data-iss-group="' + esc(p.id) + '">묶기</button>' : IM.sameAs(db, p.id, {dayOf}).length ? '<button type="button" class="btn sm secondary" data-iss-same="' + esc(p.id) + '">확인</button>' : '') + '</div>').join('') + '</div>' : '');
}
VZ.route(IM.ROUTES.list, {title:'레슨 ' + N, back:true, tab:'calendar', tabFrom:['growth'], render:r => SHOW_STATUS ? listView(r) : '', mount(main) {
  if (!SHOW_STATUS) { location.replace(LIST); return; }
  main.querySelectorAll('[data-iss-filter]').forEach(b => b.onclick = () => { listStatus = b.dataset.issFilter; VZ.render(); });
  main.querySelectorAll('[data-iss-sort]').forEach(b => b.onclick = () => { listSort = b.dataset.issSort; VZ.render(); });
  main.querySelector('[data-iss-show-merged]')?.addEventListener('click', () => { showMerged = !showMerged; VZ.render(); });
  VZ.lessonDay?.aiOnList?.(main); // AI로 같은 디렉션 찾기 (app/lesson-day.js), only when the AI can be used
}});

// ---------- 다음 레슨 준비 ----------
function prepData() {
  const db = VZ.db, T = window.VzipPracticeTime, H = VZ.homework, DM = window.VzipDirectionHomework;
  const homework = db.assignments.filter(t => t.status !== 'done' && (!(db.deleted?.assignments || []).includes(t.id))).map(t => ({id:t.id, title:t.title, sessions:T ? T.homeworkProgress(db, t.id).sessions : 0,
    // the same words as its button (owner 2026-12-10): "지켰어요 1/3"
    said:DM ? (pr => '지켰어요 ' + pr.n + '/' + pr.target)(DM.progress(t)) : ''}));
  if (SHOW_STATUS) return IM.prep(db, {...opts(), homework});
  // 지켰는데 또 나온 디렉션 (owner 2026-12-09): finished with [지켰어요], then given again in a later lesson — what to ask about.
  const again = H ? IM.tops(db).map(r => ({r, rep:H.repeatOfGroup(r.id)})).filter(x => x.rep?.afterDone)
    .map(x => ({issueId:x.r.id, title:x.r.title, date:x.rep.afterDone.date, n:x.rep.n, text:DM ? DM.afterDoneText(x.rep) : ''}))
    .sort((a, b) => b.date.localeCompare(a.date)) : [];
  return {again, homework, questions:[], problems:[], works:[]};
}
/** The list with checkboxes (all ticked); `prepPick(el)` reads what is ticked. Nothing here is stored. */
function prepList(p) {
  const box = (k, id, html) => '<label class="iss-prep-item"><input type="checkbox" data-iss-prep="' + k + '" value="' + esc(id) + '" checked><span>' + html + '</span></label>';
  const groups = SHOW_STATUS ? [
    ['questions', '이번에 물어볼 것', p.questions.map(q => box('questions', q.solutionId, '‘' + esc(q.text) + '’가 아직 잘 안 돼요. 다른 방법이 있을까요? <small class="muted">' + esc(q.title) + '</small>'))],
    ['problems', '아직 안정화 안 된 ' + N, p.problems.map(i => box('problems', i.issueId, esc(i.title) + ' ' + statusChip(i.status) + ' <small class="muted">' + heardOf(i.issueId, i.count) + (i.silent ? ' · 최근 ' + i.silent + '번 레슨 언급 없음' : '') + '</small>'))],
    ['works', '효과 있던 해결책 · 보여 드리기', p.works.map(w => box('works', w.solutionId, esc(w.text) + ' <small class="muted">' + (w.rate == null ? '시도 ' + w.n + '회' : '효과 있음 ' + w.rate + '%') + '</small>'))],
    ['homework', '디렉션 진행', p.homework.map(h => box('homework', h.id, esc(h.title) + ' <small class="muted">' + h.sessions + '번 했어요</small>'))]] : [
    ['again', '지켰는데 또 나온 ' + N, (p.again || []).map(x => box('again', x.issueId, esc(x.title) + ' <small class="muted">' + esc(x.text) + '</small>'))],
    ['homework', '아직 안 끝난 ' + N, p.homework.map(h => box('homework', h.id, esc(h.title) + ' <small class="muted">' + esc(h.said || h.sessions + '번 했어요') + '</small>'))]];
  const any = groups.some(g => g[2].length);
  return any ? groups.filter(g => g[2].length).map(([k, t, rows]) => '<div class="iss-prep-group" data-iss-prep-group="' + k + '"><strong>' + t + '</strong>' + rows.join('') + '</div>').join('') : '<p class="small muted" data-iss-prep-empty>아직 모을 내용이 없어요.</p>';
}
const prepPick = el => { const pick = {questions:[], problems:[], works:[], homework:[], again:[]}; el.querySelectorAll('[data-iss-prep]:checked').forEach(x => pick[x.dataset.issPrep].push(x.value)); return pick; };
const prepEmpty = p => !(p.again || []).length && !p.questions.length && !p.problems.length && !p.works.length && !p.homework.length;
/** The 준비 메모 lines of what is ticked. */
function prepText(p, pick) {
  if (SHOW_STATUS) return IM.prepText(p, pick);
  const on = (k, id) => !pick || (pick[k] || []).includes(id), lines = [];
  for (const x of p.again || []) if (on('again', x.issueId)) lines.push('- 질문: ‘' + x.title + '’ 지켰는데 또 나왔어요 (' + md(x.date) + ')');
  for (const h of p.homework) if (on('homework', h.id)) lines.push('- ' + N + ': ' + h.title + ' · ' + (h.said || (h.sessions || 0) + '번 했어요'));
  return lines.join('\n');
}
/** Puts the chosen lines into a 준비 메모 field (the sheet saves it): appended under what is there, never replacing it. */
async function fillMemo(field, text) {
  if (!text) { VZ.toast('넣을 항목을 골라 주세요.', 'error'); return; }
  const old = field.value.trim();
  if (old && !await VZ.confirm('준비 메모', '이미 쓴 준비 메모가 있어요. 그 아래에 붙일까요?', {ok:'아래에 붙이기'})) return;
  field.value = old ? old + '\n' + text : text;
  field.dispatchEvent(new Event('input', {bubbles:true}));
  VZ.toast('준비 메모에 넣었어요. 저장해야 남아요.');
}
/** In the lesson sheet (app/views-lessons.js): a folded 다음 레슨 준비 above the 준비 메모 field. */
function prepPanel(form) {
  const field = form?.querySelector('[name=prep]'); if (!field) return;
  const p = prepData(), empty = prepEmpty(p);
  if (empty) return;
  const panel = document.createElement('details');
  panel.className = 'iss-prep-panel'; panel.dataset.issPrepPanel = '';
  panel.innerHTML = '<summary>레슨 준비 · 자동으로 모은 것</summary><div class="iss-prep">' + prepList(p) + '<button type="button" class="btn sm secondary block" data-iss-prep-fill>고른 것을 준비 메모에 넣기</button></div>';
  field.closest('.field').before(panel);
  panel.querySelector('[data-iss-prep-fill]').onclick = () => fillMemo(field, prepText(p, prepPick(panel)));
}
VZ.route(IM.ROUTES.prep, {title:'레슨 준비', back:true, tab:'calendar', tabFrom:['home'], render(r) {
  const l = lessonOf(r.params[0]);
  if (!l) return VZ.empty('calendar-x', '레슨을 찾을 수 없어요.', '<a class="btn sm" href="#/lessons">레슨 목록</a>');
  const done = VZ.lessonStatus(l) !== 'scheduled';
  return '<div class="card iss-prep-head"><strong>' + esc(VZ.dateLabel(l.date)) + ' 레슨</strong>' + (done ? '<p class="small muted">이 레슨은 끝났어요. 읽기만 해요.</p>' : '<p class="small muted">자동으로 모은 목록이에요. 저장하지 않아요. 고른 것만 준비 메모에 넣고 저장해요.</p>') + '</div>' +
    '<div class="card iss-prep" data-iss-prep-page>' + prepList(prepData()) + '</div>' +
    (done ? (l.prepMemo ? '<div class="card small" style="white-space:pre-wrap">' + esc(l.prepMemo) + '</div>' : '') :
      '<form id="iss-prep-form" class="card"><button type="button" class="btn sm secondary block" data-iss-prep-fill>고른 것을 준비 메모에 넣기</button><label class="field" style="margin-top:12px"><span>준비 메모</span><textarea name="prep" rows="6" maxlength="2000">' + esc(l.prepMemo || '') + '</textarea></label><button type="submit" class="btn block">준비 메모 저장</button></form>');
}, mount(main, r) {
  const form = main.querySelector('#iss-prep-form'); if (!form) return;
  const id = r.params[0];
  main.querySelector('[data-iss-prep-fill]').onclick = () => fillMemo(form.prep, prepText(prepData(), prepPick(main)));
  form.onsubmit = e => {
    e.preventDefault();
    const value = form.prep.value;
    if (VZ.change(d => { const x = d.lessons.find(y => y.id === id); if (x) x.prepMemo = value; })) VZ.toast('준비 메모를 저장했어요.');
  };
}});

// ---------- small cards (read only) ----------
/** 오늘: up to three rows {id, title, line, aria, action} (design-system/student-home-app.js draws them).
 * Only what is 이번 주 and not 끝 (owner 2026-12-10 "다 해": 오늘 showed every open 디렉션, 이번 주 or not) — the rows of the
 * 이번 주 segment (app/lesson-tab.js), each with how often it was kept. None this week: no rows. Read only. */
function homeRows() {
  const db = VZ.db, rows = VZ.lessonDirections?.weekRows?.() || [];
  return rows.slice(0, 3).map(x => {
    const group = x.kind === 'issue', wl = VZ.lessonDirections.lessonId();
    const t = group ? VZ.homework?.weekTaskOfGroup?.(x.id, wl) : (db.assignments || []).find(a => a && String(a.id) === x.id);
    const pr = t && VZ.homework?.progress ? VZ.homework.progress(t) : null;
    const line = ['이번 주 ' + N, pr ? '지켰어요 ' + pr.n + '/' + pr.target : ''].filter(Boolean).join(' · '); // short: the row is one line wide
    return {id:group ? x.id : 'task:' + x.id, title:x.title, focus:false, line, aria:[x.title, line, '자세히 보기'].join(', '), action:() => VZ.nav(group ? hash(x.id) : LIST)};
  });
}
/** 내 곡 › 곡 상세: this song's problems (not hidden when 안정화, shown last), up to five. */
function songCard(host, songId) {
  if (!host) return;
  if (!host.dataset.issWired) { // the song screen is not re-rendered on sync or on a save elsewhere: redraw in place
    host.dataset.issWired = '1';
    const again = () => { if (!host.isConnected) { window.removeEventListener('vzip:data-changed', again); return; } songCard(host, songId); };
    window.addEventListener('vzip:data-changed', again);
  }
  const list = IM.ofSong(VZ.db, songId, opts());
  if (!list.length) { host.innerHTML = ''; return; }
  host.innerHTML = '<section class="card iss-song" data-iss-song aria-labelledby="iss-song-title"><div class="iss-card-head"><h2 id="iss-song-title">이 곡에서 받은 ' + N + '</h2>' + (list.length > 5 ? '<a href="' + (SHOW_STATUS ? '#/issues?song=' + encodeURIComponent(songId) : LIST) + '">모두 ' + list.length + '</a>' : '') + '</div>' +
    '<div class="iss-card-rows">' + list.slice(0, 5).map(x => '<a class="iss-card-row" href="' + hash(x.issueId) + '" data-iss-song-row="' + esc(x.issueId) + '"><span><strong>' + esc(x.title) + '</strong><small>' + esc(heardOf(x.issueId, x.count) + (SHOW_STATUS && x.best ? ' · 효과 있던 방법: ' + x.best.text : '')) + '</small></span>' + (SHOW_STATUS ? statusChip(x.status) : '') + '</a>').join('') + '</div></section>';
}
/** 성장 › 요약: how many problems are in each status, and the way to the list. */
function growthCard() {
  const db = VZ.db; if (!IM.tops(db).length) return '';
  const c = IM.counts(db);
  return '<section class="gm-card iss-growth" data-gm-section="lesson-issues" data-iss-growth aria-labelledby="iss-growth-title"><header class="gm-card-head"><h2 id="iss-growth-title">레슨 ' + N + '</h2><a class="gm-link" href="' + (SHOW_STATUS ? '#/issues' : LIST) + '" data-iss-growth-all>' + N + '별 보기</a></header>' +
    (SHOW_STATUS ? '<ul class="iss-counts">' + IM.STATUSES.map(([k, n]) => '<li data-iss-count="' + k + '"><strong>' + c[k] + '</strong><span>' + esc(n) + '</span></li>').join('') + '</ul>' +
      '<p class="gm-basis">상태는 내가 고른 것이에요. ' + PW.of('이/가') + ' 없었다고 해결로 보지 않아요.</p>'
      // 또 나온 디렉션: the ones given in two or more lessons, from the lessons themselves (app/direction-homework-model.js).
      : (() => { const tops = IM.tops(db), again = VZ.homework ? tops.filter(r => (VZ.homework.repeatOfGroup(r.id)?.n || 0) > 1) : [];
        return '<ul class="iss-counts"><li data-iss-count="all"><strong>' + (tops.length + IM.unlinked(db).length) + '</strong><span>' + N + '</span></li><li data-iss-count="again"><strong>' + again.length + '</strong><span>또 나옴</span></li></ul>' +
          '<p class="gm-basis">같은 ' + N + '인지는 내가 확인한 것만 세요.</p>'; })()) + '</section>';
}
/** 기록 › 레슨 목록: the way to the problems. */
const listLink = () => IM.tops(VZ.db).length || IM.unlinked(VZ.db).length ? '<a class="btn ghost block iss-list-link" href="' + (SHOW_STATUS ? '#/issues' : LIST) + '" data-iss-list-link><i class="ph ph-stack" aria-hidden="true"></i>' + N + ' 전체 ' + (VZ.lessonDirections?.total ? VZ.lessonDirections.total() : IM.tops(VZ.db).length + IM.unlinked(VZ.db).length) + '개</a>' : '';
/** The lesson delete sheet (D8): the lesson's points stay. */
const deleteNote = lessonId => { const n = IM.lessonPoints(VZ.db, lessonId).length; return n ? '<p class="muted" data-iss-delete-note>이 레슨의 ' + N + ' ' + n + '건은 지우지 않고 남겨요. ' + N + ' 기록에서는 ‘' + VZ.MISSING.lesson + '’으로 보여요.</p>' : ''; };

VZ.lessonIssues = {lessonSection, pointSheet, sameSheet, askRelapse, groupSheet, statusSheet, solutionSheet, trialSheet, prepPanel, homeRows, songCard, growthCard, listLink, deleteNote, mediaChip, save};
})();
