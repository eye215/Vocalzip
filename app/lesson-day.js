/* 레슨 날 흐름 (owner 2026-12-06: "ㅇ 그렇게 해", "근데 레슨 중에 정리해", "ㅇ 둘다 해"). VZ.lessonDay.
 * The person sees a 레슨 지적 as "디렉션" (app/point-word.js, N below); data names stay (score-point, issues).
 *   오늘 home            the 홈 레슨 카드, only around a scheduled lesson (app/lesson-day-model.js card()):
 *                        전  "오늘 20:00 레슨 · 곡 2" · [레슨 준비] (#/lesson-prep/<id>, the same name everywhere, 2026-12-10) [악보 열기]
 *                        중  [악보 열기] [레슨 정리], the same size
 *                        후  "레슨 정리하기 · 3개 중 n개 했어요" (a reminder while the lesson is still 예정, up to 2 days)
 *   #/lesson-wrap/<id>   레슨 정리, used DURING the lesson (iPad, one hand): + 한 줄 디렉션 first (text, measures optional),
 *                        this lesson's 디렉션 in measure order with ● 녹음, [올리기] (an icon button, owner 2026-12-08
 *                        "다 업로드 가능하게": app/issue-takes.js addSheet) and a quiet "같은 디렉션?" mark, 악보에 적은
 *                        디렉션 offered (one tap each), 악보 필기 가져오기 · AI로 같은 디렉션 찾기. Each 디렉션 has a one-tap
 *                        "이번 주" (owner 2026-12-06 "화면에서는 숙제 지적 문제 합치자": on screen they are one thing; the data
 *                        stays: an active `assignments` row linked to the lesson, with pointId — on: add or reactivate it, off:
 *                        asked, then the row goes as the existing delete does; a 디렉션 written for the latest lesson is in
 *                        already, owner 2026-12-08, app/direction-homework-model.js) with [지켰어요 n/3] (3 taps finish it;
 *                        no other homework check), "또 나옴 · n번째" when the same 디렉션 came in other lessons, and + 할 일
 *                        디렉션 (a row without pointId, [했어요 n/3]); "이 레슨 시간에 녹음한 게 n개 있어요 · 연결" when VZ.lessonRecMatches
 *                        exists (opens the 녹음 연결 sheet; nothing links without its 연결 저장); then 레슨비 (what completing deducts · 정산 열기) and [레슨 완료]
 *                        (VZ.resolveLesson: the existing billing question — the ONLY place a deduction can start).
 *   VZ.directionWeek     for other screens (the lesson tab's 이번 주): rows(lessonId) · isOn(pointId, lessonId) ·
 *                        of(pointId, lessonId) · todos(lessonId) · word(row) — read only, from app/lesson-day-model.js.
 *   score viewer         [디렉션 n] in the sheet head (더보기 in fullscreen) → this song's 디렉션 (this lesson's first) with [● 이 디렉션 녹음] (the MR
 *                        starts one measure before it when the MR is matched to the measures, app/score-sync.js; else
 *                        녹음 alone), [녹음 올리기] (owner 2026-12-08 "녹음된거 올릴수도 잇게": 이 디렉션에 녹음 붙이기 —
 *                        a recording in the app or a file, app/issue-takes.js addSheet), [▶ 듣기], [악보에서 보기];
 *                        [레슨 정리] while a lesson of this song is happening (중).
 *   디렉션별 녹음         the saved take is attached to the point's group (made on that tap when it has none) as 전 in a
 *                        lesson-day context (its lesson's day, or from 레슨 정리), else 후 — always said, one tap to change.
 *   같은 디렉션?          after a point is added: "지난번이랑 같은 디렉션이에요?" (same song + overlapping measures, then alike
 *                        words, at most 3), except during the lesson: then only the quiet mark. Nothing links without 같아요.
 * Opening any of these writes nothing. Every write follows a tap, inside VZ.change; issues / discoveries only through
 * app/issue-model.js. The recording files are never changed, moved or cut. */
(() => {
'use strict';
const VZ = window.VZ, D = window.VzipLessonDay, IM = window.VzipIssueModel;
if (!VZ || !D || !IM) return;
const esc = VZ.esc, P = () => window.VzipScorePointsModel;
const PW = window.VzipPointWord || {NOUN:'디렉션', of:pair => '디렉션' + pair.split('/')[0]}, N = PW.NOUN;
/** The particle after a quoted word: ‘숨 미리’를. */
const particle = (word, pair) => PW.josa ? PW.josa(word, pair).slice(String(word).length) : pair.split('/')[1];
const L = () => VZ.lessonIssues;
const HW = () => VZ.homework; // app/direction-homework.js: 지켰어요 n/3, 또 나옴
const zone = () => window.VzipLocalDay?.zone?.() || '';
const clockNow = () => D.clock(Date.now(), zone());
const dayOf = ms => VZ.dayOfMs(ms);
const lessonById = id => id ? (VZ.db.lessons || []).find(l => l && l.id === id) || null : null;
const songsOf = l => VZ.lessonSongIds(l).filter(id => VZ.song(id));
const scoresOf = id => (VZ.song(id)?.scores || []).filter(s => s && !s.deleted && s.r2Key);
const save = (fn, message, opts) => L()?.save ? L().save(fn, message, opts) : (VZ.change(fn) ? true : null);
const stateOf = l => D.stateOf(l, clockNow());
const addDays = (ymd, n) => { const d = VZ.parseYmd(ymd); if (!d) return ''; d.setDate(d.getDate() + n); return VZ.ymd(d); };
/** 오늘 / 내일 / 어제 / the date. */
const dayWord = ymd => { const t = clockNow().date; return ymd === t ? '오늘' : ymd === addDays(t, 1) ? '내일' : ymd === addDays(t, -1) ? '어제' : VZ.dateLabel(ymd); };
const measureText = m => m ? (m.from === m.to ? m.from + '마디' : m.from + '–' + m.to + '마디') : '';
const md = ymd => { const d = VZ.parseYmd(ymd); return d ? (d.getMonth() + 1) + '월 ' + d.getDate() + '일' : ''; };
/** The lesson of this song happening now, else today's (scheduled): where a point made on the score belongs. */
const lessonFor = songId => D.during(VZ.db, songId, {now:Date.now(), zone:zone()});
/** The lesson of this song happening right now (중), else null: the viewer's [레슨 정리] and the add sheet's tick. */
const lessonNow = songId => D.onNow(VZ.db, songId, {now:Date.now(), zone:zone()});
const groupOf = (db, p) => p?.issueId && IM.issue(db, p.issueId) ? IM.resolve(db, p.issueId) : '';
const songPoints = songId => IM.occurrences(VZ.db).filter(p => p.songId === songId && !p.retired);
const aiOn = () => !!(window.vzipCloudCoach && window.vzipCloudSignedIn?.());

// ---------- 같은 지적? (a quiet mark; [아니에요] hides it for this app session, nothing is written) ----------
const notSame = new Set();
/** The mark is offered for a point not grouped with others yet that sameAs() finds candidates for. */
function sameMark(db, p) {
  if (notSame.has(p.id)) return false;
  const g = groupOf(db, p);
  if (g && IM.pointsOf(db, g, dayOf).length > 1) return false;
  return IM.sameAs(db, p.id, {dayOf}).length > 0;
}
function askSame(pointId, redraw) { L()?.sameSheet(pointId, {onNo:() => { notSame.add(pointId); redraw?.(); }}); }
/** After a 지적 was added on the score (app/score-points.js): "지난번이랑 같은 지적이에요?" — not during the lesson. */
function offerSame(pointId) {
  const db = VZ.db, p = IM.point(db, pointId); if (!p) return;
  if (D.sameAsk(db, p, {now:Date.now(), zone:zone()}) === 'mark') return; // 레슨 중: no popup, the quiet mark in 레슨 정리
  const choices = IM.sameAs(db, pointId, {dayOf});
  if (choices.length) setTimeout(() => L()?.sameSheet(pointId, {choices, onNo:() => notSame.add(pointId)}), 0);
}

// ---------- 이 레슨 지적으로 (the score's 지적 추가 sheet, app/score-points.js) ----------
const lessonLine = l => [VZ.dateLabel(l.date), l.startTime || ''].filter(Boolean).join(' ') + ' 레슨';
const lessonCheck = l => '<label class="ld-check" data-ld-lesson-check><input type="checkbox" name="ldThisLesson" checked><span>이 레슨 ' + esc(PW.of('으로/로')) + '<small>' + esc(lessonLine(l)) + '</small></span></label>';
function wireLessonCheck(form, l) {
  const box = form.querySelector('[name=ldThisLesson]'), sel = form.elements.lessonId; if (!box || !sel) return;
  box.onchange = () => { sel.value = box.checked ? l.id : ''; };
  sel.addEventListener('change', () => { box.checked = sel.value === l.id; });
}

// ---------- 지적별 녹음: attach the take, say where, 바꾸기 ----------
/** The lesson a 지적별 녹음 belongs to: the 지적's lesson (or today's lesson of its song) on its day, or from 레슨 정리.
 * No 전·후 (owner 2026-12-08 "전후개념 없애자"): the recording just joins the 디렉션's list by time. */
function lessonOfTake(p, fromWrap) {
  const today = clockNow().date, own = lessonById(p.lessonId), on = p.songId ? lessonFor(p.songId) : null;
  const lesson = [own, on].find(l => D.isLessonDay(l, today)) || own;
  return D.isLessonDay(lesson, today) || fromWrap ? lesson : null;
}
/** "‘…’에 붙였어요 · 바꾸기": 바꾸기 opens the attach sheet on that take (another 디렉션, 예시, 구간, 떼기). */
function takeToast(take) {
  document.querySelector('.toast')?.remove();
  const el = document.createElement('div');
  el.className = 'toast ld-toast'; el.setAttribute('role', 'status'); el.dataset.ldTakeToast = take.id;
  const title = IM.issue(VZ.db, IM.resolve(VZ.db, take.issueId))?.title || N;
  el.innerHTML = '<span data-ld-take-words>' + esc('‘' + title + '’에 붙였어요') + '</span><button type="button" data-ld-take-change>바꾸기</button>';
  document.body.append(el);
  const timer = setTimeout(() => el.remove(), 9000);
  el.querySelector('button').onclick = async () => {
    clearTimeout(timer); el.remove();
    const t = IM.take(VZ.db, take.id); if (!t) return;
    const media = await VZ.media.list().catch(() => VZ.media.cached()), m = media.find(x => x.id === t.mediaId);
    if (m) VZ.issueTakes?.attachSheet({media:m, take:t, lessonId:t.lessonId && lessonById(t.lessonId) ? t.lessonId : '', silent:true});
  };
}
/** The take of a 지적: {mediaId, date, lessonId, issueId | pointId}. The group is made on this tap when needed. */
function attachTake({mediaId, issueId = '', pointId = '', date = '', lessonId = ''} = {}) {
  let take = null;
  const ok = save(d => {
    const id = issueId ? IM.resolve(d, issueId) : IM.issueFor(d, pointId, {now:Date.now(), uid:VZ.uid()});
    take = IM.attachTake(d, {issueId:id, mediaId, role:'take', date:date || VZ.today(), lessonId:lessonById(lessonId) ? lessonId : ''}, {now:Date.now()});
  }, '', {silent:true});
  // After the recorder's own "저장했어요" toast (same task), so this one stays.
  if (ok && take) setTimeout(() => takeToast(take), 60);
  return ok ? take : null;
}
/** ● 이 지적 녹음 in the viewer: armed until the take is saved (vzip:score-take-saved) or thrown away. */
let armed = null;
window.addEventListener('vzip:score-take-saved', e => {
  const x = e.detail || {}, a = armed;
  if (!a || a.songId !== x.songId || !x.id || Date.now() - a.at > 2 * 3600e3) return;
  armed = null;
  const p = IM.point(VZ.db, a.pointId); if (!p) return;
  const lesson = lessonOfTake(p, a.fromWrap);
  attachTake({mediaId:x.id, pointId:p.id, date:VZ.today(), lessonId:lesson?.id || ''});
});

// ---------- the score: pick one of the lesson's songs' scores ----------
let panelWanted = null;
async function openScore(lesson, {songId = '', fromWrap = false, ink = false} = {}) {
  const songs = songId ? [songId] : songsOf(lesson);
  const list = songs.flatMap(id => scoresOf(id).map(score => ({songId:id, score})));
  if (!list.length || !VZ.openScoreInk) {
    VZ.toast(songs.length ? '이 곡에 올린 PDF 악보가 없어요. 악보 탭에서 올릴 수 있어요.' : '레슨 곡이 없어요. 레슨 일정에서 곡을 골라 주세요.');
    if (songs.length === 1) VZ.nav('#/song/' + encodeURIComponent(songs[0]) + '?tab=scores');
    return;
  }
  let pick = list[0];
  if (list.length > 1) {
    const v = await VZ.pickSheet({title:'악보 선택', value:null, options:list.map((x, i) => ({value:String(i), label:(VZ.songTitle(x.songId) || '곡') + ' · ' + (x.score.title || x.score.fileName || '악보')}))});
    if (v == null || v === '') return;
    pick = list[Number(v)];
  }
  panelWanted = {songId:pick.songId, lessonId:lesson?.id || '', fromWrap, ink, at:Date.now()};
  VZ.openScoreInk(pick.songId, pick.score.id);
}

// ---------- the score viewer: [지적 n] · [레슨 정리] and the 지적 panel ----------
function viewer(c) {
  const root = c.el?.querySelector ? c.el : null;
  if (!root) return null;
  let alive = true, chips = null, items = null;
  const tap = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.ldPoints != null) { if (b.closest('[data-ink-full-actions]')) root.querySelector('[data-ink-more]')?.click(); panel(c, {}); }
    else if (b.dataset.ldWrap) VZ.nav('#/lesson-wrap/' + encodeURIComponent(b.dataset.ldWrap));
  };
  // The viewer is always compact (app/score-ink.js compactLayout): its old header row is hidden and 다른 악보 sits in the
  // sheet head, so the chips go there, just before it. In fullscreen the head hides too: the same two live in 더보기.
  const paint = () => {
    if (!alive || !root.isConnected) return;
    const lesson = lessonNow(c.songId), n = songPoints(c.songId).length;
    if (!chips || !chips.isConnected) {
      chips = document.createElement('div'); chips.className = 'ld-viewer-chips'; chips.dataset.ldViewer = ''; chips.onclick = tap;
      const other = root.querySelector('[data-ink-other-scores]'), head = root.querySelector('.sheet-head');
      if (other) other.before(chips); else if (head) head.append(chips); else root.querySelector('.score-ink-header')?.append(chips);
    }
    chips.innerHTML = '<button type="button" class="ld-chip" data-ld-points aria-label="' + esc('이 곡 ' + N + ' ' + n + '개') + '"><i class="ph ph-chat-circle-text" aria-hidden="true"></i>' + esc(N) + ' ' + n + '</button>' +
      (lesson ? '<button type="button" class="ld-chip accent" data-ld-wrap="' + esc(lesson.id) + '">레슨 정리</button>' : '');
    if (items) menuItems(lesson, n);
  };
  const item = (attr, icon, text) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'icon-btn'; b.setAttribute(attr, ''); b.innerHTML = '<i class="ph ph-' + icon + '" aria-hidden="true"></i><span class="score-ink-menu-label">' + esc(text) + '</span>'; b.setAttribute('aria-label', text); b.title = text; b.onclick = tap; return b; };
  const menuItems = (lesson, n) => {
    const [pts, wrapB] = items;
    pts.querySelector('.score-ink-menu-label').textContent = '이 곡 ' + N + ' ' + n + '개'; pts.setAttribute('aria-label', '이 곡 ' + N + ' ' + n + '개');
    wrapB.hidden = !lesson; if (lesson) wrapB.dataset.ldWrap = lesson.id;
  };
  paint();
  const onData = () => paint(), timer = setInterval(paint, 60000);
  window.addEventListener('vzip:data-changed', onData);
  // A take thrown away (버리기) after ● 이 지적 녹음: nothing to attach any more.
  let saw = false;
  const offMode = c.audio?.()?.onChange?.(mode => {
    if (!armed || armed.songId !== c.songId) { saw = false; return; }
    if (['rec', 'mrrec', 'paused', 'review'].includes(mode)) saw = true;
    else if (mode === 'idle' && saw && !c.audio?.()?.busy?.()) { armed = null; saw = false; }
  }) || null;
  // Opened from the lesson-day [악보 열기]: the panel once, when the song has 지적.
  const want = panelWanted;
  if (want && want.songId === c.songId && Date.now() - want.at < 120000) {
    panelWanted = null;
    if (want.ink) setTimeout(() => inkGuide(c), 600);
    else if (songPoints(c.songId).length) setTimeout(() => { if (alive) panel(c, {lessonId:want.lessonId, fromWrap:want.fromWrap}); }, 400);
  }
  return {
    /** The viewer's 더보기 (app/score-points.js passes it on): 이 곡 디렉션 and, during the lesson, 레슨 정리. */
    menu(actions, after) {
      if (!actions) { items?.forEach(b => b.remove()); items = null; return; }
      if (!items) items = [item('data-ld-points', 'chat-circle-text', '이 곡 ' + N), item('data-ld-wrap', 'check-square', '레슨 정리')];
      const [pts, wrapB] = items;
      if (!pts.isConnected) { if (after?.isConnected) after.after(pts, wrapB); else actions.append(pts, wrapB); }
      menuItems(lessonNow(c.songId), songPoints(c.songId).length);
    },
    destroy() { alive = false; clearInterval(timer); window.removeEventListener('vzip:data-changed', onData); offMode?.(); chips?.remove(); chips = null; items?.forEach(b => b.remove()); items = null; }
  };
}
/** 필기를 지적으로 가져오기 lives in the viewer's 더보기 (app/score-ink-points-bulk.js, which asks before sending): open it. */
function inkGuide(c, tries = 0) {
  const el = c.el, b = el?.querySelector('[data-ink-bulk-points]');
  if (!el?.isConnected) return;
  if (!b) { if (tries < 20) setTimeout(() => inkGuide(c, tries + 1), 500); return; }
  if (el.dataset.inkMoreOpen !== 'true') el.querySelector('[data-ink-more]')?.click();
  b.classList.add('ld-flash'); setTimeout(() => b.classList.remove('ld-flash'), 2400);
  const name = b.getAttribute('aria-label') || b.title || '필기 가져오기';
  VZ.toast('더보기의 ‘' + name + '’를 눌러요. 보내기 전에 한 번 물어봐요.');
}
const takeBits = (db, p) => { const g = groupOf(db, p); return g ? IM.takeCounts(db, g) : {takes:0, example:0}; };
/** 녹음 올리기 (owner 2026-12-08 "다 업로드 가능하게"): words in the panel, a calm icon button "올리기" in 레슨 정리. */
const upButton = (p, icon) => icon
  ? '<button type="button" class="ld-act ld-up icon" data-ld-up="' + esc(p.id) + '" aria-label="' + esc('녹음 올리기 · ' + p.text) + '" title="녹음 올리기"><i class="ph ph-upload-simple" aria-hidden="true"></i><span>올리기</span></button>'
  : '<button type="button" class="ld-act ld-up" data-ld-up="' + esc(p.id) + '">녹음 올리기</button>';
/** One 지적 row (the panel and 레슨 정리). opts: {rec label, up (녹음 올리기: 'text' | 'icon'), see (악보에서 보기), meta}. */
function pointRow(db, p, {recLabel = '● 녹음', up = '', see = false, meta = '', week = null, weekMark = null} = {}) {
  const t = takeBits(db, p), mark = sameMark(db, p);
  const row = week ? D.weekOf(db, p.id, week.id) : weekMark ? D.weekOf(db, p.id, weekMark.id) : null, on = !!row && row.status !== 'done';
  if (weekMark && on) meta = [meta, '이번 주'].filter(Boolean).join(' · ');
  return '<li class="ld-pt" data-ld-pt="' + esc(p.id) + '"><div class="ld-pt-main">' + (p.measures ? '<span class="ld-pt-m">' + esc(measureText(p.measures)) + '</span>' : '') +
    '<button type="button" class="ld-pt-text" data-ld-edit="' + esc(p.id) + '">' + (PW.lines ? PW.lines(p) : esc(p.text)) + '</button>' +
    '<small class="ld-pt-meta">' + esc([meta, t.takes ? '녹음 ' + t.takes : '', t.example ? '예시 ' + t.example : ''].filter(Boolean).join(' · ')) + '</small>' +
    (mark ? '<button type="button" class="ld-same" data-ld-same="' + esc(p.id) + '">같은 ' + esc(N) + '일 수 있어요 · 확인</button>' : '') +
    // 또 나옴 (owner 2026-12-08 "레슨에서 이거 또 지적으로 나왔는지도 표기"; app/direction-homework.js).
    (HW() ? '<span class="hw-agains">' + HW().repeatHtml(HW().repeatOf(p), {lessonId:p.lessonId || ''}) + '</span>' : '') + '</div>' +
    '<div class="ld-pt-acts"><button type="button" class="ld-rec" data-ld-rec="' + esc(p.id) + '"><span aria-hidden="true">●</span> ' + esc(recLabel.replace(/^● /, '')) + '</button>' +
    (up ? upButton(p, up === 'icon') : '') +
    (t.takes + t.example ? '<button type="button" class="ld-act" data-ld-play="' + esc(p.id) + '" aria-expanded="false">▶ 듣기</button>' : '') +
    (see && p.measures ? '<button type="button" class="ld-act" data-ld-see="' + esc(p.id) + '">악보에서 보기</button>' : '') +
    (week ? weekButton(p, on, row) : row && HW() ? HW().keepButton(row) : '') + '</div><div class="ld-player" data-ld-player hidden></div></li>';
}
/** "이번 주": one tap (app/lesson-day-model.js weekPlan) puts it in or (asking first) takes it out. A 디렉션 written for the
 * latest lesson is in already (app/direction-homework-model.js). While it is in: [지켰어요 n/3] — 3 taps finish it
 * ("숙제 체크 버튼은 따로 없어요", owner 2026-12-08); once finished: ✓ 숙제 끝 (이번 주 again starts a new count). */
const weekButton = (p, on, row) => (row && !on && HW() ? HW().keepButton(row) : '') +
  '<button type="button" class="ld-week" data-ld-week="' + esc(p.id) + '" aria-pressed="' + on + '">' + (on ? '<span aria-hidden="true">✓</span> ' : '') + '이번 주</button>' +
  (on && HW() ? HW().keepButton(row) : '');
/** A 할 일 디렉션 (an assignments row of the lesson without pointId): [했어요 n/3] — 3 taps finish it. */
const todoRow = t => {
  const song = t.songId ? VZ.songTitle(t.songId) : '';
  return '<li class="ld-pt ld-todo" data-ld-todo="' + esc(t.id) + '"><div class="ld-pt-main"><span class="ld-pt-m">할 일</span>' +
    '<button type="button" class="ld-pt-text" data-ld-todo-edit="' + esc(t.id) + '">' + esc(t.title) + '</button>' + (song ? '<small class="ld-pt-meta">' + esc(song) + '</small>' : '') + '</div>' +
    '<div class="ld-pt-acts">' + (HW() ? HW().keepButton(t) : '') + '</div></li>';
};
/** ▶ 듣기: the latest take of the 지적's group, inline. */
let player = null;
async function playLatest(host, b, p) {
  const box = host.querySelector('[data-ld-pt="' + CSS.escape(p.id) + '"] [data-ld-player]');
  const open = !box.hidden;
  player?.destroy?.(); player = null;
  host.querySelectorAll('[data-ld-player]').forEach(x => { x.hidden = true; x.innerHTML = ''; });
  host.querySelectorAll('[data-ld-play]').forEach(x => x.setAttribute('aria-expanded', 'false'));
  if (open) return;
  // The latest of the person's own takes (the list is by time); a 예시 only when there is nothing else.
  const list = groupOf(VZ.db, p) ? IM.takesOf(VZ.db, groupOf(VZ.db, p)) : [], take = list.filter(t => t.role !== 'example').at(-1) || list.at(-1); if (!take) return;
  const media = await VZ.media.list().catch(() => VZ.media.cached());
  const m = media.find(x => x.id === take.mediaId);
  if (!m) { VZ.toast('이 녹음은 이 기기에 없어요.'); return; }
  box.hidden = false; b.setAttribute('aria-expanded', 'true');
  // A take with a section (app/take-segments.js) plays only that part.
  player = VZ.takeSegments?.play && IM.section ? VZ.takeSegments.play(box, m, IM.section(take)) : VZ.media.player(box, m, {}); player.play?.();
}
/** The 지적 panel over the score: this lesson's first (measure order), then the song's others (latest first). */
async function panel(c, {lessonId = '', fromWrap = false} = {}) {
  await Promise.resolve(c.outside?.()).catch(() => {});
  const lesson = lessonById(lessonId) || lessonFor(c.songId);
  let api = null;
  const body = () => {
    const db = VZ.db, all = songPoints(c.songId);
    const mine = lesson ? all.filter(p => p.lessonId === lesson.id).sort(D.byMeasure) : [];
    const rest = all.filter(p => !mine.includes(p)).sort((a, b) => IM.occDate(db, b, dayOf).localeCompare(IM.occDate(db, a, dayOf)) || D.byMeasure(a, b));
    const row = p => pointRow(db, p, {recLabel:'● 이 ' + N + ' 녹음', up:VZ.issueTakes?.addSheet ? 'text' : '', see:!!c.reveal, weekMark:lesson, meta:p.lessonId ? md(lessonById(p.lessonId)?.date || '') + ' 레슨' : md(IM.occDate(db, p, dayOf))});
    return '<div class="ld-panel" data-ld-panel><button type="button" class="btn secondary block" data-ld-panel-add>+ ' + esc(N) + '</button>' +
      (mine.length ? '<h3 class="ld-h3">' + esc(lessonLine(lesson)) + '</h3><ol class="ld-pts" data-ld-mine>' + mine.map(row).join('') + '</ol>' : '') +
      (rest.length ? '<h3 class="ld-h3">' + (mine.length ? '이 곡의 다른 ' + esc(N) : '이 곡 ' + esc(N)) + '</h3><ol class="ld-pts" data-ld-rest>' + rest.map(row).join('') + '</ol>' : '') +
      (!all.length ? '<p class="small muted">아직 이 곡에 적은 ' + esc(PW.of('이/가')) + ' 없어요.</p>' : '') +
      '<p class="small muted ld-note">● 녹음은 ' + (c.timing?.()?.model ? 'MR을 그 마디 한 마디 앞부터 틀고 녹음해요.' : '바로 녹음해요. MR과 마디를 맞추면 그 마디 앞부터 MR이 나와요.') + ' 저장하면 이 ' + esc(N) + '의 녹음 기록에 붙어요.</p></div>';
  };
  api = VZ.sheet({title:'이 곡 ' + N, confirmClose:false, onClose:() => { player?.destroy?.(); player = null; }, body:body(), onMount:(el, close) => {
    el.classList.add('ld-panel-sheet');
    const redraw = () => { const host = el.querySelector('[data-ld-panel]'); if (host) { host.outerHTML = body(); } };
    el.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b || !el.contains(b)) return;
      const d = b.dataset, p = IM.point(VZ.db, d.ldRec || d.ldUp || d.ldSee || d.ldPlay || d.ldEdit || d.ldSame || '');
      if (d.ldPanelAdd != null) { close(); VZ.scorePoints?.editor(c.songId, {scoreId:c.scoreId}); return; }
      if (!p) return;
      if (d.ldRec) {
        // Inside the tap (iPhone Safari starts the MR and the microphone only here).
        const a = c.audio?.(); if (!a?.recordFrom) { VZ.toast('이 악보에서는 녹음할 수 없어요.', 'error'); return; }
        let time = null;
        const t = c.timingNow?.() || c.timing?.(), M = P();
        if (p.measures && t?.model && M) { const w = M.timeline([p], t.seq, t.model)[0]; if (w) time = Math.max(0, w.start - (w.lead > 0 ? w.lead : 0)); }
        armed = {pointId:p.id, songId:c.songId, fromWrap, at:Date.now()};
        const go = a.recordFrom(time);
        close();
        Promise.resolve(go).catch(err => { armed = null; if (err?.code !== 'cancelled') VZ.toast(err?.message || '녹음을 시작하지 못했어요.', 'error'); });
        VZ.toast(time != null ? VZ.clock(time) + '부터 MR과 함께 녹음해요 · ' + measureText(p.measures) : '녹음해요 · 저장하면 이 ' + N + '에 붙어요');
      } else if (d.ldUp) {
        // 녹음 올리기: 이 디렉션에 녹음 붙이기 over the panel (which stays and shows the new 녹음 count); silent, so the
        // song screen under the score is not redrawn. Nothing is written before 가져오기 / 붙이기.
        VZ.issueTakes?.addSheet({target:groupOf(VZ.db, p) || p.id, songId:p.songId || c.songId, silent:true});
      } else if (d.ldSee) {
        close();
        setTimeout(() => { if (!c.reveal?.(p.measures.from, p.measures.to)) VZ.toast('이 악보는 마디 위치를 아직 몰라요. 악보를 변환하면 보여 줄 수 있어요.'); }, 60);
      } else if (d.ldPlay) playLatest(el, b, p);
      else if (d.ldEdit) { close(); VZ.scorePoints?.editor && p.measures ? VZ.scorePoints.editor(c.songId, {point:p}) : L()?.pointSheet({point:p}); }
      else if (d.ldSame) { close(); askSame(p.id); }
    });
    const onData = () => { if (!el.isConnected) { window.removeEventListener('vzip:data-changed', onData); return; } redraw(); };
    window.addEventListener('vzip:data-changed', onData);
  }});
  return api;
}

// ---------- 홈 레슨 카드 ----------
const HOME_CSS = `
.ld-home{margin:0 0 14px;padding:14px 14px 12px;border-radius:20px;background:#fff;border:1px solid #ECE4FB;box-shadow:0 6px 18px rgba(91,31,194,.06);font-family:inherit;color:#1e1b2e}
.ld-home[data-state=during]{border-color:#7A32F5;box-shadow:0 6px 22px rgba(122,50,245,.16)}
.ld-home-head{display:flex;align-items:center;gap:8px;margin:0}
.ld-home-dot{width:10px;height:10px;border-radius:50%;background:#C9BCEB;flex:none}
.ld-home[data-state=during] .ld-home-dot{background:#7A32F5;box-shadow:0 0 0 4px #EFE7FE}
.ld-home[data-state=after] .ld-home-dot{background:#B48CF8}
.ld-home h2{margin:0;font-size:16px;font-weight:800;letter-spacing:-.02em}
.ld-home p{margin:4px 0 0 18px;color:#6B6680;font-size:13px;font-weight:600}
.ld-home-btns{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px}
.ld-home-btns.one{grid-template-columns:1fr}
/* :not(#_) lifts these over the home shadow root's own reset (#vocalzip-refined-preview button{background:none;border:0}). */
.ld-home-btn:not(#_){min-height:48px;border-radius:14px;border:1px solid #E4DAF8;background:#FAF7FF;color:#5B1FC2;font:inherit;font-size:15px;font-weight:800;cursor:pointer}
.ld-home-btn.main:not(#_){background:#7A32F5;border-color:#7A32F5;color:#fff}
.ld-home[data-state=during] .ld-home-btn:not(#_){min-height:56px;font-size:16px}
.ld-home-btn:focus-visible{outline:2px solid #7A32F5;outline-offset:2px}
.ld-home-steps{display:flex;gap:6px;margin:8px 0 0 18px;padding:0;list-style:none}
.ld-home-steps li{font-size:12px;font-weight:700;color:#6B6680;padding:3px 8px;border-radius:99px;background:#F2F0F6}
.ld-home-steps li[data-done]{background:var(--vz-color-success-soft,#E3F4EC);color:var(--vz-color-success,#23855C)}
`;
const timeOf = l => l.startTime || '';
function cardHtml(c, done) {
  const l = c.lesson, songs = songsOf(l), when = dayWord(l.date), time = timeOf(l);
  const titles = songs.map(id => VZ.songTitle(id)).filter(Boolean).join(', ');
  const sub = [titles, l.teacher ? l.teacher + ' 선생님' : '', l.place].filter(Boolean).join(' · ');
  const btn = (go, text, main) => '<button type="button" class="ld-home-btn' + (main ? ' main' : '') + '" data-ld-go="' + go + '">' + esc(text) + '</button>';
  if (c.state === 'during') return '<div class="ld-home-head"><span class="ld-home-dot" aria-hidden="true"></span><h2 id="ld-home-title">레슨 중' + (l.endTime ? ' · ' + esc(l.endTime) + '까지' : '') + '</h2></div>' + (sub ? '<p>' + esc(sub) + '</p>' : '') +
    '<div class="ld-home-btns">' + btn('score', '악보 열기', true) + btn('wrap', '레슨 정리', true) + '</div>';
  if (c.state === 'after') {
    const w = done || D.wrap(VZ.db, l);
    return '<div class="ld-home-head"><span class="ld-home-dot" aria-hidden="true"></span><h2 id="ld-home-title" data-ld-count="' + w.done + '">레슨 정리하기 · 3개 중 ' + w.done + '개 했어요</h2></div><p>' + esc([when + (time ? ' ' + time : '') + ' 레슨', titles].filter(Boolean).join(' · ')) + '</p>' +
      '<ul class="ld-home-steps" aria-label="레슨 정리">' + [['points', N], ['homework', '이번 주'], ['billing', '레슨비']].map(([k, n]) => '<li' + (w[k] ? ' data-done' : '') + '>' + (w[k] ? '✓ ' : '') + esc(n) + '</li>').join('') + '</ul>' +
      '<div class="ld-home-btns one">' + btn('wrap', '레슨 정리', true) + '</div>';
  }
  return '<div class="ld-home-head"><span class="ld-home-dot" aria-hidden="true"></span><h2 id="ld-home-title">' + esc(when + (time ? ' ' + time : '') + ' 레슨 · 곡 ' + songs.length) + '</h2></div>' + (sub ? '<p>' + esc(sub) + '</p>' : '') +
    '<div class="ld-home-btns">' + btn('prep', '레슨 준비') + btn('score', '악보 열기', true) + '</div>';
}
/** 레슨비 counts as done when it was deducted already, or when 레슨비 정산 is not used (nothing to settle). */
async function billingDone(l) {
  if (l.billingDeductionId) return true;
  const doc = await VZ.billingLedger?.().catch(() => null) ?? null;
  if (!doc) return true;
  return VZ.billingStatusOf?.(doc, l)?.kind === 'deducted';
}
function attachHome(host) {
  const shadow = host?.shadowRoot;
  if (!shadow || shadow.querySelector('[data-lesson-day]')) return null;
  let el = null, timer = 0, billed = new Map();
  const stop = () => { clearInterval(timer); window.removeEventListener('vzip:data-changed', update); };
  const tap = e => {
    const b = e.target.closest('[data-ld-go]'); if (!b) return;
    const l = lessonById(el?.dataset.lesson); if (!l) return;
    const go = b.dataset.ldGo;
    if (go === 'prep') VZ.nav('#/lesson-prep/' + encodeURIComponent(l.id));
    else if (go === 'wrap') VZ.nav('#/lesson-wrap/' + encodeURIComponent(l.id));
    else if (go === 'score') openScore(l, {});
  };
  function update() {
    if (!host.isConnected) { stop(); return; }
    let c = null; try { c = D.card(VZ.db, {now:Date.now(), zone:zone()}); } catch (error) { console.error(error); }
    if (!c) { el?.remove(); el = null; return; }
    if (!el) {
      const anchor = shadow.querySelector('[data-first-week]') || shadow.querySelector('[data-home-quick]') || shadow.querySelector('.vz-col-main');
      if (!anchor) return;
      el = document.createElement('section'); el.className = 'ld-home'; el.dataset.lessonDay = ''; el.setAttribute('aria-labelledby', 'ld-home-title');
      el.addEventListener('click', tap); anchor.before(el);
    }
    el.dataset.state = c.state; el.dataset.lesson = c.lesson.id;
    const known = billed.get(c.lesson.id);
    el.innerHTML = '<style>' + HOME_CSS + '</style>' + cardHtml(c, c.state === 'after' ? D.wrap(VZ.db, c.lesson, {deducted:!!known}) : null);
    if (c.state === 'after' && known === undefined) {
      billed.set(c.lesson.id, false);
      billingDone(c.lesson).then(v => { billed.set(c.lesson.id, v); if (v && el?.isConnected) update(); }).catch(() => {});
    }
  }
  update();
  timer = setInterval(update, 30000);
  window.addEventListener('vzip:data-changed', update);
  return {update};
}

// ---------- 이번 주 · 할 일 디렉션 (assignments, as the existing 할 일 code writes them) ----------
/** One tap on "이번 주": add the row (title, song, this lesson, today → the next lesson, pointId), or make a finished row
 * active again, or — after asking — take it off (the row goes, as the existing delete does; practice records stay). */
async function weekTap(l, p) {
  const plan = D.weekPlan(VZ.db, p.id, l.id);
  if (plan.action === 'remove') {
    if (!await VZ.confirm('이번 주에서 빼기', '‘' + p.text + '’' + particle(p.text, '을/를') + ' 이번 주에서 뺄까요? 연습한 기록은 그대로 남아요.', {ok:'빼기'})) return;
    if (VZ.change(d => { d.assignments = (d.assignments || []).filter(t => t.id !== plan.id); })) VZ.toast('이번 주에서 뺐어요.');
    return;
  }
  const ok = VZ.change(d => {
    d.assignments ||= [];
    if (plan.action === 'reactivate') { const t = d.assignments.find(x => x.id === plan.id); if (!t) return; if (window.VzipDirectionHomework) window.VzipDirectionHomework.again(d, t.id); else { t.status = 'active'; delete t.doneAt; } /* a new count; old taps stay */ }
    else VZ.addTask(d, {title:p.text, songId:p.songId || '', lessonId:l.id, startDate:VZ.today(), dueDate:VZ.taskDefaultDue?.() || '', pointId:p.id});
  });
  if (ok) VZ.toast('이번 주에 넣었어요 · 오늘의 연습에 들어가요');
}
/** + 할 일 디렉션 (and editing one): words, and a song of the lesson when it has several. 지우기 asks first. */
function todoSheet(l, t = null) {
  const songs = songsOf(l), song = t ? t.songId || '' : songs.length === 1 ? songs[0] : '';
  const title = t ? '할 일 ' + N : '+ 할 일 ' + N;
  VZ.sheet({title, body:'<form id="ld-todo-form"><label class="field"><span>무엇을 할까요 <span class="req">*</span></span><textarea name="title" rows="2" maxlength="500" required autofocus placeholder="예: 후렴 숨 위치 표시하기">' + esc(t?.title || '') + '</textarea></label>' +
      (songs.length ? '<label class="field"><span>곡</span><select name="song"><option value="">곡 없음</option>' + songs.map(id => '<option value="' + esc(id) + '"' + (id === song ? ' selected' : '') + '>' + esc(VZ.songTitle(id)) + '</option>').join('') + '</select></label>' : '') +
      '<p class="small muted">이 레슨의 이번 주에 들어가고, 오늘의 연습에서 할 수 있어요.</p></form>',
    foot:'<div class="btn-row">' + (t ? '<button type="button" class="btn ghost" data-ld-todo-del>지우기</button>' : '') + '<button type="submit" form="ld-todo-form" class="btn" style="flex:2">저장</button></div>',
    onMount:(el, close) => {
      const form = el.querySelector('form');
      el.parentNode.querySelector('[data-ld-todo-del]')?.addEventListener('click', async () => {
        if (!await VZ.confirm('할 일 ' + N + ' 지우기', '‘' + t.title + '’ 할 일을 지울까요? 연습한 기록은 그대로 남아요.', {ok:'지우기', danger:true})) return;
        if (VZ.change(d => { d.assignments = (d.assignments || []).filter(a => a.id !== t.id); })) { close(); VZ.toast('지웠어요.'); }
      });
      form.onsubmit = e => {
        e.preventDefault();
        const text = form.title.value.trim(); if (!text) return;
        const sid = form.song ? form.song.value : song;
        const ok = VZ.change(d => {
          d.assignments ||= [];
          if (t) { const x = d.assignments.find(a => a.id === t.id); if (!x) return; x.title = text; x.songId = sid; }
          else VZ.addTask(d, {title:text, songId:sid, lessonId:l.id, startDate:VZ.today(), dueDate:VZ.taskDefaultDue?.() || ''});
        });
        if (ok) { close(); VZ.toast(t ? '고쳤어요.' : '할 일 ' + PW.of('을/를') + ' 추가했어요.'); }
      };
    }});
}

// ---------- 레슨 정리 #/lesson-wrap/<id> ----------
const STATE_WORD = {before:'레슨 전', during:'레슨 중', after:'레슨 후'};
function wrapView(r) {
  const l = lessonById(r.params[0]);
  if (!l) return VZ.empty('calendar-x', '레슨을 찾을 수 없어요.', '<a class="btn sm" href="#/lessons">레슨 목록</a>');
  const db = VZ.db, st = VZ.lessonStatus(l), now = st === 'scheduled' ? stateOf(l) : '';
  const word = st === 'done' ? '완료' : st === 'cancelled' ? '취소' : STATE_WORD[now] || (l.date > clockNow().date ? '예정' : '레슨 후');
  const songs = songsOf(l), pts = IM.lessonPoints(db, l.id).filter(p => !p.retired).sort(D.byMeasure);
  const offers = st === 'cancelled' ? [] : D.offerPoints(db, l, {dayOf});
  const w = D.wrap(db, l);
  const hasScore = songs.some(id => scoresOf(id).length);
  const meta = p => [p.songId && songs.length > 1 ? VZ.songTitle(p.songId) : '', p.fromMark ? '악보 필기' : ''].filter(Boolean).join(' · ');
  // 이번 주 (owner 2026-12-06): 디렉션 marked for this lesson that came from another lesson, and the 할 일 디렉션.
  const others = D.weekRows(db, l.id).map(t => t.pointId && !pts.some(p => p.id === t.pointId) ? IM.point(db, t.pointId) : null).filter((p, i, a) => p && !p.retired && a.indexOf(p) === i);
  const todos = D.todoRows(db, l.id), week = D.weekRows(db, l.id).length, open = st !== 'cancelled', upOn = VZ.issueTakes?.addSheet ? 'icon' : '';
  return '<section class="ld-wrap" data-lesson-wrap="' + esc(l.id) + '" data-state="' + esc(now || st) + '">' +
    '<div class="card ld-wrap-head"><div class="ld-wrap-row"><strong>' + esc(dayWord(l.date) + (VZ.timeRange(l) ? ' ' + VZ.timeRange(l) : '')) + '</strong><span class="badge' + (now === 'during' ? ' accent' : '') + '" data-ld-wrap-state>' + esc(word) + '</span></div>' +
      ([l.teacher ? l.teacher + ' 선생님' : '', l.place].filter(Boolean).length ? '<p class="small muted">' + esc([l.teacher ? l.teacher + ' 선생님' : '', l.place].filter(Boolean).join(' · ')) + '</p>' : '') +
      '<p class="ld-progress" data-ld-progress data-done="' + w.done + '">3개 중 ' + w.done + '개 했어요 <small class="muted">· 다 안 해도 돼요</small></p>' +
      (songs.length ? '<ul class="ld-songs">' + songs.map(id => '<li><span>' + esc(VZ.songTitle(id)) + '</span>' + (scoresOf(id).length ? '<button type="button" class="btn sm secondary" data-ld-score="' + esc(id) + '"><i class="ph ph-music-notes" aria-hidden="true"></i>악보 열기</button>' : '<a class="btn sm ghost" href="#/song/' + esc(encodeURIComponent(id)) + '?tab=scores">악보 올리기</a>') + '</li>').join('') + '</ul>' : '') + '</div>' +
    // 1. 지적
    '<section class="ld-part" data-ld-part="points" aria-labelledby="ld-points-title"><h2 class="sec" id="ld-points-title">오늘 받은 ' + esc(N) + (w.points ? ' <span class="ld-tick" aria-label="했어요">✓</span>' : '') + '</h2>' +
      (!open ? '<p class="small muted">취소한 레슨이에요.</p>' : '<div class="ld-adds"><button type="button" class="btn ld-add" data-ld-add><i class="ph ph-plus" aria-hidden="true"></i>한 줄 ' + esc(N) + ' <small>글만 적어도 돼요 · 마디는 선택</small></button>' +
        '<button type="button" class="btn secondary ld-add-todo" data-ld-todo-new><i class="ph ph-plus" aria-hidden="true"></i>할 일 ' + esc(N) + '</button></div>') +
      (pts.length || todos.length || others.length ? '<ol class="ld-pts" data-ld-points>' + pts.map(p => pointRow(db, p, {meta:meta(p), week:open ? l : null, up:upOn})).join('') +
        others.map(p => pointRow(db, p, {meta:[md(lessonById(p.lessonId)?.date || ''), meta(p)].filter(Boolean).join(' · '), week:open ? l : null, up:upOn})).join('') + todos.map(todoRow).join('') + '</ol>' :
        '<p class="small muted" data-ld-empty>아직 이 레슨에 적은 ' + esc(PW.of('이/가')) + ' 없어요.</p>') +
      '<p class="small muted ld-week-note" data-ld-week-count="' + week + '">' + (week ? '<span class="ld-tick" aria-hidden="true">✓</span> 이번 주 ' + week + '개 · 오늘의 연습에 들어가요 · 3번 지키면 끝나요' : (window.VzipDirectionHomework?.isLatest(db, l, VZ.today()) ? '새로 적은 ' + esc(PW.of('은/는')) + ' 이번 주에 들어가요 · 3번 지키면 끝나요' : '‘이번 주’를 누른 ' + esc(PW.of('은/는')) + ' 오늘의 연습에 들어가요')) + '</p>' +
      (offers.length ? '<div class="ld-offer" data-ld-offers><p class="small"><strong>이날 악보에 적은 ' + esc(N) + ' ' + offers.length + '개</strong> · 이 레슨 ' + esc(PW.of('으로/로')) + ' 넣을까요? 누른 것만 옮겨요.</p><ul>' +
        offers.map(p => '<li><span>' + esc((p.measures ? measureText(p.measures) + ' · ' : '') + p.text) + '</span><button type="button" class="btn sm secondary" data-ld-offer="' + esc(p.id) + '">이 레슨 ' + esc(PW.of('으로/로')) + '</button></li>').join('') + '</ul></div>' : '') +
      '<p class="ld-recs" data-ld-recs hidden></p>' +
      // 녹음에서 마디 구간 찾아 붙이기 (owner 2026-12-08): shown by wrapMount when a song with 디렉션 in this lesson has a recording (lesson or practice).
      (open && pts.length && VZ.takeSegments?.findSheet ? '<button type="button" class="btn ghost block ld-segs" data-ld-segs hidden><i class="ph ph-waveform" aria-hidden="true"></i>녹음에서 마디 구간 찾아 붙이기 <small>레슨·연습 녹음 하나 고르기 · 들어 보고 붙여요</small></button>' : '') +
      (hasScore && st !== 'cancelled' ? '<button type="button" class="btn ghost block" data-ld-ink><i class="ph ph-pen-nib" aria-hidden="true"></i>악보 필기 가져오기 <small>악보 더보기에서 · 보내기 전에 물어봐요</small></button>' : '') +
      (aiOn() && pts.length ? '<div class="ld-ai" data-ld-ai><button type="button" class="btn ghost block" data-ld-ai-go><i class="ph ph-sparkle" aria-hidden="true"></i>AI로 같은 ' + esc(N) + ' 찾기</button><p class="small muted">이 레슨 ' + esc(N) + ' 글과 지난 ' + esc(N) + ' 이름만 보내요. 보내기 전에 무엇을 보내는지 먼저 보여 드려요.</p><p class="small" role="status" data-ld-ai-status></p></div>' : '') +
    '</section>' +
    // 2. 레슨비 and 레슨 완료, at the bottom
    '<section class="ld-part" data-ld-part="billing" aria-labelledby="ld-bill-title"><h2 class="sec" id="ld-bill-title">레슨비</h2><p class="small" data-ld-bill>불러오는 중…</p><a class="btn sm ghost" href="billing/" data-ld-bill-open><i class="ph ph-receipt" aria-hidden="true"></i>정산 열기</a></section>' +
    (st === 'scheduled' ? '<div class="ld-finish"><button type="button" class="btn block" data-ld-complete><i class="ph ph-check" aria-hidden="true"></i>레슨 완료</button><p class="small muted" data-ld-complete-note>완료로 기록해요. 레슨비가 차감되면 먼저 물어봐요.</p></div>' :
      '<a class="btn ghost block" href="#/lesson/' + esc(encodeURIComponent(l.id)) + '">레슨 화면으로</a>') +
    '</section>';
}
async function wrapMount(main, r) {
  const l = lessonById(r.params[0]); if (!l) return;
  const host = main.querySelector('[data-lesson-wrap]'); if (!host) return;
  const redraw = () => VZ.render();
  host.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b || !host.contains(b)) return;
    const d = b.dataset, db = VZ.db, p = IM.point(db, d.ldRec || d.ldUp || d.ldEdit || d.ldSame || d.ldPlay || d.ldWeek || d.ldOffer || '');
    if (d.ldAdd != null) L()?.pointSheet({lesson:l});
    else if (d.ldScore) openScore(l, {songId:d.ldScore, fromWrap:true});
    else if (d.ldInk != null) openScore(l, {ink:true});
    else if (d.ldAiGo != null) aiSame(l.id, host.querySelector('[data-ld-ai-status]'));
    else if (d.ldTodoNew != null) todoSheet(l);
    else if (d.ldTodoEdit) { const t = D.todoRows(db, l.id).find(x => x.id === d.ldTodoEdit); if (t) todoSheet(l, t); }
    else if (d.ldSegs != null) VZ.takeSegments?.findSheet({lesson:lessonById(l.id) || l});
    else if (d.ldComplete != null) { b.disabled = true; try { await VZ.resolveLesson?.(l.id, 'done'); } finally { if (b.isConnected) b.disabled = false; } }
    else if (!p) return;
    else if (d.ldEdit) L()?.pointSheet({point:p});
    else if (d.ldSame) askSame(p.id, redraw);
    else if (d.ldPlay) playLatest(host, b, p);
    else if (d.ldWeek) weekTap(l, p);
    else if (d.ldUp) VZ.issueTakes?.addSheet({target:groupOf(db, p) || p.id, songId:p.songId || (songsOf(l).length === 1 ? songsOf(l)[0] : '')});
    else if (d.ldOffer) save(x => IM.editPoint(x, p.id, {lessonId:l.id}, {now:Date.now()}), '이 레슨 ' + PW.of('으로/로') + ' 옮겼어요.');
    else if (d.ldRec) {
      // ● 녹음 from 레슨 정리: the recorder, then the take goes on this 지적's list (said, with 바꾸기). The group is made now.
      const id = save(x => IM.issueFor(x, p.id, {now:Date.now(), uid:VZ.uid()}), '', {silent:true}); if (!id) return;
      VZ.nav('#/record?' + (p.songId ? 'song=' + encodeURIComponent(p.songId) + '&' : '') + 'lesson=' + encodeURIComponent(l.id) + '&issue=' + encodeURIComponent(id) + '&role=take&point=' + encodeURIComponent(p.id));
    }
  });
  // 레슨비: what completing deducts (the existing preview), or what was deducted. Never deducted here.
  const bill = host.querySelector('[data-ld-bill]'), note = host.querySelector('[data-ld-complete-note]');
  (async () => {
    const doc = await VZ.billingLedger?.().catch(() => null) ?? null, st = doc ? VZ.billingStatusOf?.(doc, l) : null;
    const fee = VZ.lessonStatus(l) === 'scheduled' ? await VZ.billingAutoPreview?.(l).catch(() => null) ?? null : null;
    if (!bill.isConnected) return;
    bill.textContent = st?.kind === 'deducted' ? '레슨비 정산에서 이 레슨을 차감했어요.' : fee ? '레슨 완료를 누르면 레슨비 정산에서 레슨권 ' + fee.text + '가 차감돼요.' : doc ? '이 레슨은 자동으로 차감하지 않아요. 필요하면 정산을 열어 주세요.' : '레슨비 정산을 쓰지 않으면 할 일이 없어요.';
    bill.dataset.ldBillState = st?.kind || (fee ? 'preview' : doc ? 'none' : 'unused');
    if (fee && note) note.textContent = '완료로 기록할 때 레슨권 ' + fee.text + ' 차감을 먼저 물어봐요.';
    const done = st?.kind === 'deducted' || !doc || !!l.billingDeductionId;
    const w = D.wrap(VZ.db, l, {deducted:done}), prog = host.querySelector('[data-ld-progress]');
    if (prog) { prog.dataset.done = w.done; prog.firstChild.textContent = '3개 중 ' + w.done + '개 했어요 '; }
  })();
  // "이 레슨 시간에 녹음한 게 n개 있어요 · 연결" (owner-approved, 2026-12-06): only when VZ.lessonRecMatches exists (the
  // recording-suggestion work, app/views-lessons.js on its own branch). The tap opens that lesson's 녹음 연결 sheet
  // (VZ.linkMediaSheet when exported, else the lesson screen, where 기존 녹음 연결 is); nothing is linked here — only that
  // sheet's [연결 저장] links. Without the function nothing shows. Reading only.
  // 녹음에서 마디 구간 찾아 붙이기: only when a song with 디렉션 in this lesson has a recording (made in the lesson —
  // suggested by time or linked — or any other one of that song: practice, another lesson). Reading only; the button opens the sheet, which writes nothing before [붙이기 (n)].
  // VZ.lessonRecMatches is asked once here for both this button and the "녹음한 게 n개" line below.
  const matched = typeof VZ.lessonRecMatches === 'function' ? Promise.resolve().then(() => VZ.lessonRecMatches(l)).catch(() => null) : Promise.resolve(null);
  const segs = host.querySelector('[data-ld-segs]');
  if (segs) (async () => {
    let groups = []; try { groups = await VZ.takeSegments.lessonRecordings(l, {found:await matched}); } catch { groups = []; }
    const songsWith = new Set(IM.lessonPoints(VZ.db, l.id).filter(p => !p.retired && p.songId).map(p => p.songId));
    if (segs.isConnected && groups.some(g => songsWith.has(g.songId))) segs.hidden = false;
  })();
  const recs = host.querySelector('[data-ld-recs]');
  if (recs && typeof VZ.lessonRecMatches === 'function') {
    const found = await matched;
    const n = Array.isArray(found?.inTime) ? found.inTime.length : 0;
    if (n > 0 && recs.isConnected) {
      recs.hidden = false; recs.dataset.ldRecsCount = String(n);
      recs.innerHTML = '<i class="ph ph-waveform" aria-hidden="true"></i> 이 레슨 시간에 녹음한 게 ' + n + '개 있어요 · <button type="button" class="ld-link" data-ld-recs-link>연결</button>';
      recs.querySelector('[data-ld-recs-link]').onclick = () => {
        const cur = lessonById(l.id) || l;
        if (typeof VZ.linkMediaSheet === 'function') VZ.linkMediaSheet(cur); else VZ.nav('#/lesson/' + encodeURIComponent(l.id));
      };
    }
  }
}
VZ.route('lesson-wrap', {title:'레슨 정리', back:true, tab:'calendar', tabFrom:['home'], render:wrapView, mount:wrapMount});

// ---------- AI로 같은 지적 찾기 ----------
const aiFound = new Map(); // lessonId → [{newPointId, groupId, reason}] still waiting for 같아요 / 아니에요 (this app session)
/** What is sent, shown first; true on 보내기. */
function confirmSend(ask, lesson) {
  return new Promise(resolve => {
    let answered = false;
    const finish = v => { if (!answered) { answered = true; resolve(v); } };
    VZ.sheet({title:'AI로 같은 ' + N + ' 찾기', confirmClose:false, onClose:() => finish(false),
      body:'<div class="ld-ai-send" data-ld-ai-send><p>보내기 전에 무엇을 보내는지 먼저 보여 드려요. 아래 글만 AI(NVIDIA)에 보내요.</p>' +
        '<h3 class="ld-h3">' + esc(lessonLine(lesson)) + '의 ' + esc(N) + ' ' + ask.points.length + '개</h3><ul data-ld-ai-points>' + ask.points.map(p => '<li>' + esc(p.text) + '</li>').join('') + '</ul>' +
        '<h3 class="ld-h3">지난 ' + esc(N) + ' 이름 ' + ask.groups.length + '개</h3><ul data-ld-ai-groups class="ld-ai-groups">' + ask.groups.map(g => '<li>' + esc(g.title) + '</li>').join('') + '</ul>' +
        '<p class="small muted">곡 이름, 마디, 날짜, 녹음, 악보, 필기, 피드백 원문과 다른 메모는 보내지 않아요. 받은 답은 추천이에요. 같아요를 누른 것만 ‘또 나옴’으로 이어져요.</p></div>',
      foot:'<div class="btn-row"><button type="button" class="btn ghost" data-ld-ai-cancel>취소</button><button type="button" class="btn" data-ld-ai-send-go style="flex:2">보내기</button></div>',
      onMount:(el, close) => {
        const q = s => el.querySelector(s) || el.parentNode.querySelector(s);
        q('[data-ld-ai-cancel]').onclick = () => { finish(false); close(); };
        q('[data-ld-ai-send-go]').onclick = () => { finish(true); close(); };
      }});
  });
}
const AI_TASK = '새 레슨 디렉션(디렉션)과 같은 내용의 지난 디렉션 찾기';
const AI_SUMMARY = 'answers[0]의 points(이번 레슨 디렉션, id p1…)마다 groups(지난 디렉션 이름, id g1…) 중 같은 내용을 말하는 것이 있으면 짝지어 주세요. 확실한 것만, 한 디렉션에 하나만. ' +
  '주어진 id만 쓰세요. 다른 말 없이 JSON 배열만 출력하세요: [{"newPointId":"p1","groupId":"g1","reason":"20자 안의 이유"}]. 같은 것이 없으면 [].';
async function aiSame(lessonId, status) {
  const lesson = lessonById(lessonId); if (!lesson) return;
  const say = t => { if (status?.isConnected) status.textContent = t; };
  if (!aiOn()) { say('지금은 AI를 쓸 수 없어요. 로그인을 확인해 주세요.'); return; }
  const ask = IM.aiAsk(VZ.db, lessonId, {dayOf});
  if (!ask.points.length) { say('이 레슨에 적은 ' + PW.of('이/가') + ' 없어요.'); return; }
  if (!ask.groups.length) { say('비교할 지난 ' + PW.of('이/가') + ' 없어요.'); return; }
  if (!await confirmSend(ask, lesson)) return;
  say('지난 ' + PW.of('과/와') + ' 비교하고 있어요…');
  let res;
  // Exactly what the confirm showed: the labelled point texts and group titles (IM.aiSend), with the fixed question.
  try { res = await window.vzipCloudCoach({mode:'text', task:AI_TASK, summary:AI_SUMMARY, answers:[JSON.stringify(IM.aiSend(ask))]}); }
  catch (e) { say('AI로 찾지 못했어요: ' + (e?.message || '연결 오류') + ' · 같은 마디 추천과 직접 고르기는 그대로 쓸 수 있어요.'); return; }
  const db = VZ.db, pairs = IM.aiPairs(res, ask)
    .filter(x => { const p = IM.point(db, x.newPointId); return p && IM.issue(db, x.groupId) && groupOf(db, p) !== IM.resolve(db, x.groupId); });
  aiFound.set(lessonId, pairs);
  if (!pairs.length) { say('AI가 같은 ' + PW.of('을/를') + ' 찾지 못했어요.'); return; }
  say('AI가 ' + pairs.length + '개를 찾았어요. 같아요를 누른 것만 ‘또 나옴’으로 이어져요.');
  aiSheet(lessonId);
}
function aiSheet(lessonId) {
  const list = () => aiFound.get(lessonId) || [];
  VZ.sheet({title:'AI가 찾은 같은 ' + N, confirmClose:false, body:'<div data-ld-ai-results></div>', onMount:(el, close) => {
    const host = el.querySelector('[data-ld-ai-results]');
    const paint = () => {
      const db = VZ.db, rows = list();
      if (!rows.length) { close(); return; }
      host.innerHTML = '<p class="small muted">추천이에요. 같아요를 누른 것만 ‘또 나옴’으로 이어져요.</p>' + rows.map((x, i) => {
        const p = IM.point(db, x.newPointId), g = IM.issue(db, x.groupId);
        return '<div class="ld-ai-row" data-ld-ai-row="' + i + '"><p><strong>“' + esc(p?.text || '') + '”</strong></p><p class="small">→ 지난 ' + esc(N) + ' ‘' + esc(g?.title || '') + '’' + (x.reason ? ' <span class="muted">· ' + esc(x.reason) + '</span>' : '') + '</p>' +
          '<div class="btn-row"><button type="button" class="btn sm" data-ld-ai-yes="' + i + '">같아요</button><button type="button" class="btn sm ghost" data-ld-ai-no="' + i + '">아니에요</button></div></div>';
      }).join('');
    };
    host.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      const rows = list(), i = Number(b.dataset.ldAiYes ?? b.dataset.ldAiNo), x = rows[i]; if (!x) return;
      if (b.dataset.ldAiYes != null) {
        const id = save(d => IM.confirmSame(d, x.newPointId, {kind:'issue', issueId:x.groupId}, {now:Date.now(), uid:VZ.uid()}), '또 나온 ' + PW.of('으로/로') + ' 이었어요.', {silent:true});
        if (!id) return;
        L()?.askRelapse?.(id, x.newPointId, {silent:true}); // 재발일까요? when that group was settled
      }
      rows.splice(i, 1); paint();
    });
    paint();
  }});
}
/** The 지적 list (#/issues): the same button for the latest lesson that has 지적 (app/issues.js calls this). */
function aiOnList(main) {
  if (!main || !aiOn() || main.querySelector('[data-ld-ai-list]')) return;
  const db = VZ.db, today = clockNow().date;
  const l = (db.lessons || []).filter(x => x && x.date && x.date <= today && VZ.lessonStatus(x) !== 'cancelled' && IM.lessonPoints(db, x.id).length)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.startTime || '').localeCompare(String(a.startTime || '')))[0];
  if (!l) return;
  const box = document.createElement('section');
  box.className = 'ld-ai ld-ai-list'; box.dataset.ldAiList = '';
  box.innerHTML = '<button type="button" class="btn ghost block" data-ld-ai-go><i class="ph ph-sparkle" aria-hidden="true"></i>AI로 같은 ' + esc(N) + ' 찾기</button><p class="small muted">' + esc(lessonLine(l)) + '의 ' + esc(N) + ' ' + IM.lessonPoints(db, l.id).length + '개를 지난 ' + esc(PW.of('과/와')) + ' 비교해요. 보내기 전에 무엇을 보내는지 먼저 보여 드려요.</p><p class="small" role="status" data-ld-ai-status></p>';
  main.append(box);
  box.querySelector('[data-ld-ai-go]').onclick = () => aiSame(l.id, box.querySelector('[data-ld-ai-status]'));
}

VZ.directionWeek = {rows:(lessonId, db = VZ.db) => D.weekRows(db, lessonId), isOn:(pointId, lessonId, db = VZ.db) => D.isWeek(db, pointId, lessonId),
  of:(pointId, lessonId, db = VZ.db) => D.weekOf(db, pointId, lessonId), todos:(lessonId, db = VZ.db) => D.todoRows(db, lessonId), word:D.taskWord};
VZ.lessonDay = {attachHome, viewer, lessonFor, lessonNow, sameAsk:p => D.sameAsk(VZ.db, p, {now:Date.now(), zone:zone()}), lessonCheck, wireLessonCheck, offerSame, attachTake, takeToast, openScore, aiOnList, aiSame};
})();
