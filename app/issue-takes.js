/* 디렉션별 녹음 기록 (owner 2026-12-06: "레슨받고 특정구간(지적?)에 녹음한거 저장할 수 잇엇으면"; the owner records short
 * clips during a lesson, "중간중간 필요한부분만 녹음"; 2026-12-08 "전후개념 없애자": no 전·후 — a 디렉션's recordings,
 * lesson or practice, whole or one section, are ONE list by time). VZ.issueTakes. A recording gets a label "a try of this
 * 디렉션" (or "예시"); the recording itself is never moved, changed or deleted here.
 *   레슨 화면 녹음 rows      the 디렉션 it is on (chips) and 바꾸기 / 디렉션에 붙이기 → the attach sheet
 *   recorder (lesson/issue) after 저장했어요, the attach sheet once (나중에 할게요 writes nothing)
 *   #/issue/<id>            the 녹음 기록 card: the list by time with ▶ (inline), 이 구간 녹음, 녹음 붙이기, 두 개 비교 듣기
 *   이 디렉션에 녹음 붙이기   (owner 2026-12-08 "녹음된거 올릴수도 잇게") the 녹음 붙이기 of that card and [녹음 올리기] in the
 *                           score viewer's 디렉션 panel (app/lesson-day.js): 앱에 있는 녹음에서 고르기 (pickSheet) or 파일에서
 *                           가져오기 (the existing one-file import, VZ.importSheet), then the same attach sheet
 *   #/issue/<id>/compare    one player, two takes chosen from the list (the oldest and the newest first), A / B toggles at
 *                           the same relative position, 반복 · 속도, the reference value from SAVED analysis only (never
 *                           analysed here, nothing sent anywhere)
 * Every row is read and written through app/issue-model.js (VzipIssueModel: the one file touching `discoveries`). Opening
 * a screen writes nothing; each write follows a tap, inside VZ.change. The issue's status is never changed here. */
(() => {
'use strict';
const VZ = window.VZ, IM = window.VzipIssueModel, S = window.VzipSegmentAB;
if (!VZ || !IM || !VZ.media) return;
const esc = VZ.esc, M = VZ.media;
const PW = window.VzipPointWord || {NOUN:'디렉션', of:pair => '디렉션' + pair.split('/')[0]}, N = PW.NOUN; // app/point-word.js
const md = ymd => { const d = VZ.parseYmd(ymd); return d ? (d.getMonth() + 1) + '/' + d.getDate() : '날짜 미상'; };
const hm = ms => { const d = new Date(Number(ms)); return Number(ms) > 0 ? String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') : ''; };
const issueHash = id => '#/issue/' + encodeURIComponent(id);
const L = () => VZ.lessonIssues;
const save = (fn, message, opts) => L().save(fn, message, opts);
const lessonOf = id => id ? VZ.db.lessons.find(l => l.id === id) || null : null;
const titleOf = id => IM.issue(VZ.db, IM.resolve(VZ.db, id))?.title || '';
const isEx = t => t?.role === 'example';
const mediaList = async () => { try { return await M.list(); } catch { return M.cached(); } };
const alive = (media, id) => !(VZ.db.deleted?.media || []).includes(id) && media.find(m => m.id === id) || null;
/** 레슨 / 연습: the take was made in a lesson (its lesson, or a lesson recording). */
const fromLesson = (t, m) => !!lessonOf(t.lessonId) || (!!m && M.occasion(m) === 'lesson');
/** 구간 (app/take-segments.js): a take with a section plays only that part; without one, the whole recording. */
const TS = () => VZ.takeSegments;
const playTake = (host, m, t, opts) => TS()?.play && IM.section ? TS().play(host, m, IM.section(t), opts) : M.player(host, m, {});
const secLine = t => IM.sectionText ? IM.sectionText(t) : '';
/** The 디렉션 a choice of the attach sheet stands for: its points (a measure range first) and its song. */
function pointsOfChoice(db, value) {
  if (!value) return {points:[], songId:''};
  const p = String(value).startsWith('point:') ? IM.point(db, value) : null;
  const points = p ? [p] : IM.pointsOf(db, value, VZ.dayOfMs).slice().reverse();
  const songId = points.find(x => x.songId)?.songId || (IM.summary(db, value, {today:VZ.today(), dayOf:VZ.dayOfMs})?.songIds || [])[0] || '';
  return {points:[...points.filter(x => x.measures), ...points.filter(x => !x.measures)], songId};
}

/** The 디렉션 a take goes on: its group (followed through merges), or a point not grouped yet — that point's one-point
 * group is made only on 붙이기 (attachSheet). */
function targetOf(db, id) {
  if (!String(id || '').startsWith('point:')) return id ? IM.resolve(db, id) : '';
  const p = IM.point(db, id);
  return p?.issueId && IM.issue(db, p.issueId) ? IM.resolve(db, p.issueId) : p ? p.id : '';
}
const pointSub = p => { const l = lessonOf(p.lessonId); return l ? md(l.date) + ' 레슨에서 받은 ' + N : '한 번 받았어요'; };

// ---------- 붙이기 sheet: "이 녹음은 어떤 지적이에요?" ----------
/** The problems offered, in order: this lesson's (its points' problems, then its points not grouped yet), the songs'
 * other open problems, then every other open problem (folded). [{value, title, sub, group}] */
function choices({lessonId = '', songIds = [], first = []} = {}) {
  const db = VZ.db, seen = new Set(), out = [];
  const line = id => { const s = IM.summary(db, id, {today:VZ.today(), dayOf:VZ.dayOfMs}), c = IM.takeCounts(db, id); return IM.statusName(s.status) + ' · ' + (s.count > 1 ? '같은 ' + N + ' ' + s.count + '번 받았어요' : '한 번 받았어요') + (IM.takeCountText(c) ? ' · ' + IM.takeCountText(c) : ''); };
  const add = (id, group) => { const top = IM.resolve(db, id); if (!IM.issue(db, top) || seen.has(top)) return; seen.add(top); out.push({value:top, title:IM.issue(db, top).title, sub:line(top), group}); };
  // A 디렉션 not grouped yet (from 이 디렉션에 녹음 붙이기) is offered as itself.
  first.forEach(id => { const p = String(id).startsWith('point:') && IM.point(db, id); if (!p) { add(id, 'lesson'); return; } if (!seen.has(p.id)) { seen.add(p.id); out.push({value:p.id, title:p.text, sub:pointSub(p), group:'lesson'}); } });
  if (lessonId) {
    const pts = IM.lessonPoints(db, lessonId);
    pts.forEach(p => { if (p.issueId && IM.issue(db, p.issueId)) add(p.issueId, 'lesson'); });
    pts.filter(p => !(p.issueId && IM.issue(db, p.issueId)) && !seen.has(p.id)).forEach(p => out.push({value:p.id, title:p.text, sub:'이 레슨에서 받은 ' + N, group:'lesson'}));
  }
  for (const sid of songIds) IM.ofSong(db, sid, {today:VZ.today(), dayOf:VZ.dayOfMs}).filter(x => x.status !== 'stable').forEach(x => add(x.issueId, 'song'));
  IM.tops(db).filter(r => IM.current(db, r.id).status !== 'stable').forEach(r => add(r.id, 'other'));
  return out;
}
/**
 * attachSheet({media, lessonId, issueId, role, take, silent, onDone})
 *   media: the recording item; lessonId: the lesson it was made in (its problems first); issueId: chosen already (이 구간
 *   녹음; may be a point not grouped yet); role: 'example' to open with 예시로 표시 on; take: an existing take row (바꾸기:
 *   adds 떼기; another problem moves the label); silent: no redraw (over the recorder or the score); intro: one line above
 *   the recording (where it came from). No 전·후 (owner 2026-12-08): the person picks the 디렉션, and may mark it 예시.
 */
function attachSheet({media:m, lessonId = '', issueId = '', role = '', take = null, silent = false, intro = '', onDone} = {}) {
  if (!m) return null;
  const db = VZ.db, lesson = lessonOf(lessonId);
  const songIds = [...new Set([m.songId, ...(lesson ? VZ.lessonSongIds(lesson) : [])].filter(id => id && VZ.song(id)))];
  const current = take ? IM.resolve(db, take.issueId) : issueId ? targetOf(db, issueId) : '';
  const list = choices({lessonId, songIds, first:current ? [current] : []});
  const exampleOn = take ? isEx(take) : role === 'example';
  const radio = c => '<label class="ba-issue"><input type="radio" name="ba-issue" value="' + esc(c.value) + '"' + (c.value === current ? ' checked' : '') + '><span class="ba-dot" aria-hidden="true"></span><span class="ba-issue-text"><strong>' + esc(c.title) + '</strong><small>' + esc(c.sub) + '</small></span></label>';
  const group = (g, head) => { const rows = list.filter(c => c.group === g); return rows.length ? (head ? '<p class="ba-h">' + head + '</p>' : '') + rows.map(radio).join('') : ''; };
  const others = list.filter(c => c.group === 'other');
  const meta = [hm(m.created), m.durationSeconds ? VZ.clock(m.durationSeconds) : ''].filter(Boolean).join(' · ') || M.label(m);
  let player = null, segLine = null;
  return VZ.sheet({title:'이 녹음은 어떤 ' + PW.of('이에요/예요') + '?', confirmClose:false, onClose:() => { player?.destroy(); segLine?.destroy?.(); },
    body:'<div class="ba-sheet" data-ba-attach="' + esc(m.id) + '">' + (intro ? '<p class="ba-sheet-from" data-ba-intro>' + esc(intro) + '</p>' : '') + '<p class="ba-sheet-rec"><span>' + esc(meta) + '</span><button type="button" class="ba-listen" data-ba-listen aria-expanded="false"><i class="ph-fill ph-play" aria-hidden="true"></i>듣기</button></p><div class="ba-sheet-player" data-ba-sheet-player hidden></div>' +
      '<div class="ba-issues" role="radiogroup" aria-label="어느 ' + N + '의 녹음인가요">' + group('lesson', lesson && list.some(c => c.group === 'lesson' && c.value !== current) ? '이 레슨에서 들은 ' + N : '') + group('song', list.some(c => c.group === 'lesson') ? '이 곡의 다른 ' + N : '') +
      (others.length ? '<details class="ba-others"' + (others.some(c => c.value === current) ? ' open' : '') + '><summary>다른 ' + N + ' ' + others.length + '개</summary>' + others.map(radio).join('') + '</details>' : '') +
      '<button type="button" class="ba-issue ba-new" data-ba-new><span class="ba-dot dashed" aria-hidden="true"></span><span class="ba-issue-text"><strong>+ 새 ' + N + ' 적기</strong></span></button></div>' +
      // 예시 (owner 2026-12-08): a teacher demonstration or a model take, with one optional line kept on the take row.
      '<div class="ba-example-pick"><label class="ba-example-toggle"><input type="checkbox" name="ba-example"' + (exampleOn ? ' checked' : '') + '><span><strong>예시로 표시</strong><small>선생님 시범·본보기 — 내 녹음 목록과 따로 보여요</small></span></label>' +
        '<div class="ba-example" data-ba-example' + (exampleOn ? '' : ' hidden') + '><div class="ba-example-chips" role="group" aria-label="예시 메모 빠른 선택">' + (IM.EXAMPLE_NOTES || []).map(w => '<button type="button" class="ba-example-chip" data-ba-note-chip="' + esc(w) + '" aria-pressed="' + (take?.note === w) + '">' + esc(w) + '</button>').join('') + '</div>' +
        '<label class="field ba-example-note"><span>한 줄 메모 (선택)</span><input type="text" name="ba-note" maxlength="' + (IM.TAKE_NOTE_MAX || 80) + '" value="' + esc(take?.note || '') + '" placeholder="예: 선생님 시범, 고음 턱 내리고"></label></div></div>' +
      (TS()?.line ? '<div class="ba-seg-line" data-ba-seg-line></div>' : '') +
      '<p class="ba-note">녹음 파일은 그대로예요. 어느 ' + N + '의 녹음인지 표시만 붙여요. 표시는 언제든 바꾸거나 뗄 수 있어요.</p></div>',
    foot:'<div class="ba-foot">' + (take ? '<button type="button" class="btn ghost ba-detach" data-ba-detach>떼기</button>' : '') + '<button type="button" class="btn block" data-ba-go>붙이기</button></div><button type="button" class="btn ghost block ba-later" data-ba-later>나중에 할게요</button>',
    onMount(el, close) {
      const foot = el.parentNode.querySelector('.sheet-foot') || el;
      const q = s => el.querySelector(s) || foot.querySelector(s);
      q('[data-ba-later]').onclick = () => close();
      q('[data-ba-listen]').onclick = ev => {
        const host = el.querySelector('[data-ba-sheet-player]'), b = ev.currentTarget;
        if (!host.hidden) { player?.destroy(); player = null; host.hidden = true; host.innerHTML = ''; b.setAttribute('aria-expanded', 'false'); return; }
        host.hidden = false; b.setAttribute('aria-expanded', 'true');
        player = playTake(host, m, take); player.play();
      };
      // 구간 (owner 2026-12-08 "구간별로 붙여야지 녹음도"): 전체 or only the part of this recording for the chosen 디렉션.
      const pickedIssue = () => el.querySelector('[name=ba-issue]:checked')?.value || '';
      const segHost = el.querySelector('[data-ba-seg-line]');
      if (segHost) {
        segLine = TS().line(segHost, {media:m, take, target:() => pointsOfChoice(VZ.db, pickedIssue())});
        el.addEventListener('change', e => { if (e.target.name === 'ba-issue') segLine.retarget?.(); });
      }
      const pickedRole = () => el.querySelector('[name=ba-example]')?.checked ? 'example' : 'take';
      const ex = el.querySelector('[data-ba-example]'), noteBox = el.querySelector('[name=ba-note]');
      const paintChips = () => ex.querySelectorAll('[data-ba-note-chip]').forEach(b => b.setAttribute('aria-pressed', String(noteBox.value.trim() === b.dataset.baNoteChip)));
      el.querySelector('[name=ba-example]').addEventListener('change', () => { ex.hidden = pickedRole() !== 'example'; });
      ex.querySelectorAll('[data-ba-note-chip]').forEach(b => b.onclick = () => { noteBox.value = noteBox.value.trim() === b.dataset.baNoteChip ? '' : b.dataset.baNoteChip; paintChips(); });
      noteBox.addEventListener('input', paintChips);
      /** The note is written with a 예시 only; another role leaves a note that is there as it is (hidden, not deleted). */
      const noteFor = r => r === 'example' ? noteBox.value.trim() : undefined;
      const date = M.dateOf(m) || lesson?.date || '';
      const lid = lessonId || take?.lessonId || M.owner?.(m)?.lesson?.id || '';
      const duration = Number(m.durationSeconds) > 0 ? Number(m.durationSeconds) : null;
      const attach = (id, r, segment) => {
        let row;
        const note = noteFor(r), noted = (d, t) => note !== undefined && IM.setTakeNote ? IM.setTakeNote(d, t.id, note, {now:Date.now()}) : t;
        const cut = (d, t) => segment !== undefined && IM.setTakeSegment ? IM.setTakeSegment(d, t.id, segment, {now:Date.now(), duration}) : t;
        const seg = segment === undefined ? {} : {segment, duration};
        // The same 디렉션: only what changed (예시 or not, the note, the section); an old 전 / 후 row stays as it was.
        if (take && (IM.resolve(VZ.db, take.issueId) === id || take.issueId === id)) row = save(d => cut(d, noted(d, IM.setTakeRole(d, take.id, r, {now:Date.now()}))), '바꿨어요.', {silent});
        else if (take) row = save(d => { IM.detachTake(d, take.id); return IM.attachTake(d, {issueId:id, mediaId:m.id, role:r, date, lessonId:lid, note, ...seg}, {now:Date.now()}); }, '‘' + titleOf(id) + '’에 ' + (r === 'example' ? '예시로 ' : '') + '옮겨 붙였어요.', {silent});
        // A new label: the whole recording unless a section was chosen (segment null), so it never takes over another
        // section row of the same recording on this 디렉션.
        else row = save(d => IM.attachTake(d, {issueId:id, mediaId:m.id, role:r, date, lessonId:lid, note, ...(segment === undefined ? {segment:null} : seg)}, {now:Date.now()}), '‘' + titleOf(id) + '’에 ' + (r === 'example' ? '예시로 ' : '') + '붙였어요.', {silent});
        if (row) onDone?.(row);
        return row;
      };
      q('[data-ba-go]').onclick = () => {
        const pick = el.querySelector('[name=ba-issue]:checked')?.value || '', r = pickedRole();
        if (!pick) { VZ.toast('어느 ' + N + '인지' + ' 골라 주세요.', 'error'); return; }
        const segment = segLine ? segLine.segment() : undefined;
        if (segment === false) { VZ.toast('구간을 정하거나 ‘전체’를 골라 주세요.', 'error'); segHost?.scrollIntoView?.({block:'nearest'}); return; }
        // A 지적 without a group yet gets its one-point group now, silently (this tap needs it; the person sees only 지적).
        if (pick.startsWith('point:')) { const id = save(d => IM.issueFor(d, pick, {now:Date.now(), uid:VZ.uid()}), '', {silent}); if (id && attach(id, r, segment)) close(); return; }
        if (attach(pick, r, segment)) close();
      };
      // + 새 지적 적기: the 지적 추가 sheet of 레슨 정리 (then 같은 지적? or a one-point group), then back here with it chosen.
      q('[data-ba-new]').onclick = () => {
        const r = pickedRole(); close();
        L().pointSheet({lesson, silent, onDone:id => attachSheet({media:m, lessonId, issueId:id, role:r, take, silent, intro, onDone})});
      };
      q('[data-ba-detach]')?.addEventListener('click', async () => {
        if (!await VZ.confirm('표시 떼기', '표시만 떼요. 녹음은 그대로예요.', {ok:'떼기'})) return;
        if (save(d => IM.detachTake(d, take.id), '표시를 뗐어요. 녹음은 그대로예요.', {silent})) { close(); onDone?.(null); }
      });
    }});
}

// ---------- 레슨 화면: the 녹음 rows ----------
/** The 디렉션 each linked recording is on (a chip each, its section when it has one) and a 바꾸기 / 디렉션에 붙이기 button under each linked recording (host: the lesson's [data-recs]). */
function lessonRecs(host, lesson, media) {
  if (!host || !lesson) return;
  const db = VZ.db;
  host.querySelectorAll('[data-media]').forEach(row => {
    const m = media.find(x => x.id === row.dataset.media); if (!m || row.querySelector('[data-ba-rec]')) return;
    const takes = IM.takesOfMedia(db, m.id);
    const box = document.createElement('div');
    box.className = 'ba-rec'; box.dataset.baRec = m.id;
    box.innerHTML = (takes.length ? '<span class="ba-rec-tags">' + takes.map(t => '<button type="button" class="ba-tag" data-ba-tag="' + esc(t.id) + '" aria-label="' + esc((isEx(t) ? '예시 · ' : '') + titleOf(t.top) + (IM.sectionText(t) ? ' · ' + IM.sectionText(t) : '') + ', 바꾸기') + '">' + (isEx(t) ? '<b class="ba-role example" aria-hidden="true">예시</b>' : '') + '<span>' + esc(titleOf(t.top)) + '</span>' + (IM.section(t) ? '<small class="ba-tag-sec">' + esc(IM.sectionText(t).split(' · ')[0]) + '</small>' : '') + '</button>').join('') + '</span>' : '') +
      '<button type="button" class="ba-rec-go" data-ba-rec-go="' + esc(m.id) + '">' + (takes.length ? '바꾸기' : N + '에 붙이기') + '</button>';
    const open = row.querySelector('.media-open');
    if (open) open.before(box); else row.append(box);
  });
  if (host.dataset.baWired) return;
  host.dataset.baWired = '1';
  host.addEventListener('click', e => {
    const b = e.target.closest('[data-ba-tag],[data-ba-rec-go]'); if (!b || !host.contains(b)) return;
    const id = b.closest('[data-ba-rec]').dataset.baRec, m = media.find(x => x.id === id); if (!m) return;
    const take = b.dataset.baTag ? IM.take(VZ.db, b.dataset.baTag) : IM.takesOfMedia(VZ.db, id)[0] || null;
    attachSheet({media:m, lessonId:lesson.id, take});
  });
}

// ---------- after a recording is saved (app/views-main.js 녹음) ----------
/** #/record?lesson=<id>: the sheet once when the lesson has problems (else a 지적에 붙이기 button on the card, where a
 * new one can be written); #/record?issue=<id>: the sheet with that problem already chosen, one tap to attach.
 * Other recordings: nothing. The recording is already saved either way. */
function recorded({item, lessonId = '', issueId = '', card = null, role = '', point = ''} = {}) {
  if (!item?.id || !card?.isConnected) return;
  const db = VZ.db, issue = issueId && IM.issue(db, issueId) ? IM.resolve(db, issueId) : '';
  if (!issue && !lessonOf(lessonId)) return;
  // ● 녹음 of a 지적 in 레슨 정리 (#/record?…&issue=&role=take&point=; an older link may still say before / after):
  // attached at once, said in a toast with 바꾸기 (app/lesson-day.js).
  if (issue && role && role !== 'example' && VZ.lessonDay?.attachTake) { VZ.lessonDay.attachTake({mediaId:item.id, issueId:issue, lessonId, date:M.dateOf(item) || VZ.today(), pointId:point}); return; }
  const done = () => { const b = card.querySelector('[data-ba-after]'); if (b) b.remove(); };
  const offer = () => attachSheet({media:item, lessonId:lessonOf(lessonId) ? lessonId : '', issueId:issue, silent:true, onDone:done});
  const row = document.createElement('div');
  row.className = 'btn-row ba-after-row';
  row.innerHTML = '<button type="button" class="btn secondary" data-ba-after><i class="ph ph-arrows-left-right" aria-hidden="true"></i>' + N + '에 붙이기</button>' + (issue ? '<a class="btn ghost" href="' + issueHash(issue) + '" data-ba-back>' + PW.of('으로/로') + ' 돌아가기</a>' : '');
  card.append(row);
  row.querySelector('[data-ba-after]').onclick = offer;
  const lessonHas = lessonId && IM.lessonPoints(db, lessonId).some(p => p.issueId && IM.issue(db, p.issueId));
  if (issue || lessonHas) offer();
}

// ---------- 지적 상세: the 녹음 기록 card ----------
let cardPlayer = null;
const stopCard = () => { cardPlayer?.destroy(); cardPlayer = null; };
async function card(host, issueId) {
  if (!host) return;
  stopCard();
  const db = VZ.db, list = IM.takesOf(db, issueId), sum = IM.summary(db, issueId, {today:VZ.today(), dayOf:VZ.dayOfMs});
  const song = (sum?.songIds || []).find(id => VZ.song(id)) || '';
  const own = list.filter(t => !isEx(t)), examples = list.filter(isEx);
  host.innerHTML = '<section class="card ba-card" data-ba-takes aria-labelledby="ba-card-title"><h3 id="ba-card-title">녹음 기록</h3><p class="small muted ba-card-sub">레슨·연습에서 이 ' + N + '에 붙인 녹음이에요. 녹음한 때 순서예요.</p>' +
    (list.length ? '<div data-ba-rows>' + (VZ.loadingRows?.(Math.min(list.length, 3)) || '') + '</div>' : '<p class="small muted" data-ba-empty>아직 붙인 녹음이 없어요. 이 ' + N + ' 부분을 녹음해 붙이면 시간에 따라 어떻게 바뀌는지 들어 볼 수 있어요.</p>') +
    '<div class="ba-card-btns"><a class="btn" href="#/record?' + (song ? 'song=' + encodeURIComponent(song) + '&' : '') + 'issue=' + encodeURIComponent(issueId) + '" data-ba-record><i class="ph-fill ph-microphone" aria-hidden="true"></i>이 구간 녹음</a><button type="button" class="btn secondary" data-ba-pick><i class="ph ph-upload-simple" aria-hidden="true"></i>녹음 올리기</button></div>' +
    (list.length > 1 ? '<a class="btn ghost block ba-compare-link" href="' + issueHash(issueId) + '/compare" data-ba-compare>두 개 비교 듣기 <i class="ph ph-caret-right" aria-hidden="true"></i></a>' : '') + '</section>';
  host.querySelector('[data-ba-pick]').onclick = () => addSheet({target:issueId, songId:song});
  if (!list.length) return;
  const media = await mediaList();
  const rows = host.querySelector('[data-ba-rows]'); if (!rows?.isConnected) return;
  const row = t => {
    const m = alive(media, t.mediaId), where = fromLesson(t, m) ? '레슨' : '연습', ex = isEx(t), at = m ? hm(m.created) : '';
    // A 예시 row leads with its note (선생님 시범 · 잘 된 예 · 피할 예 or the person's words), then the day.
    const head = ex ? (t.note || '예시') + ' · ' + md(t.date) + ' ' + where : md(t.date) + (at ? ' ' + at : '') + ' · ' + where;
    return '<li class="ba-take' + (ex ? ' example' : '') + '" data-ba-take="' + esc(t.id) + '">' +
      '<button type="button" class="ba-take-main" data-ba-edit="' + esc(t.id) + '" aria-label="' + esc((ex ? '예시 · ' + (t.note ? t.note + ' · ' : '') : '') + md(t.date) + ' ' + where + (secLine(t) ? ' · ' + secLine(t) : '') + ', 바꾸기') + '"><strong' + (ex ? ' data-ba-note' : '') + '>' + esc(head) + '</strong>' +
      (secLine(t) ? '<small class="ba-take-sec" data-ba-sec>' + esc(secLine(t)) + '</small>' : '') +
      (m ? '<small>' + esc([M.label(m), secLine(t) ? '' : m.durationSeconds ? VZ.clock(m.durationSeconds) : '', t.from ? '합친 ' + N + '에서' : ''].filter(Boolean).join(' · ')) + '</small>' : '') + '</button>' +
      (m ? '<button type="button" class="ba-play" data-ba-play="' + esc(t.id) + '" aria-label="' + esc(md(t.date) + ' ' + where + ' 녹음 듣기') + '"><i class="ph-fill ph-play" aria-hidden="true"></i></button>' : L().mediaChip(t.mediaId)) +
      '<div class="ba-take-player" data-ba-take-player hidden></div></li>';
  };
  // One list by time (owner 2026-12-08 "전후개념 없애자"); 예시 takes are their own small group under it.
  rows.innerHTML = (own.length ? '<ol class="ba-takes" data-ba-list>' + own.map(row).join('') + '</ol>' : '') +
    (examples.length ? '<p class="ba-sub" data-ba-example-head>예시 <small>시범·본보기</small></p><ul class="ba-takes ba-examples" data-ba-examples>' + examples.map(row).join('') + '</ul>' : '');
  rows.onclick = async e => {
    const play = e.target.closest('[data-ba-play]'), edit = e.target.closest('[data-ba-edit]');
    if (play) {
      const li = play.closest('[data-ba-take]'), t = list.find(x => x.id === li.dataset.baTake), m = alive(media, t.mediaId), box = li.querySelector('[data-ba-take-player]');
      const wasOpen = !box.hidden;
      rows.querySelectorAll('[data-ba-take-player]').forEach(x => { x.hidden = true; x.innerHTML = ''; });
      rows.querySelectorAll('[data-ba-play]').forEach(x => x.setAttribute('aria-expanded', 'false'));
      stopCard();
      if (wasOpen || !m) return;
      box.hidden = false; play.setAttribute('aria-expanded', 'true');
      cardPlayer = playTake(box, m, t); cardPlayer.play();
    } else if (edit) {
      const t = IM.take(VZ.db, edit.dataset.baEdit); if (!t) return;
      const m = alive(media, t.mediaId);
      if (!m) {
        if (await VZ.confirm('찾을 수 없는 녹음', '이 녹음은 지워졌거나 다른 기기에만 있어요. 표시를 뗄까요? 다른 기록은 그대로예요.', {ok:'표시 떼기'})) save(d => IM.detachTake(d, t.id), '표시를 뗐어요.');
        return;
      }
      attachSheet({media:m, take:t, lessonId:t.lessonId && lessonOf(t.lessonId) ? t.lessonId : ''});
    }
  };
}
/** 녹음 붙이기: this song's recordings, newest first (every recording when the problem has no song). issueId: a group or
 * a point not grouped yet; silent: the attach sheet does not redraw the screen under it (the score viewer). */
async function pickSheet(issueId, songId, {silent = false, role = ''} = {}) {
  const media = await mediaList(), on = new Map(IM.takesOf(VZ.db, issueId).map(t => [t.mediaId, t.role]));
  const ordered = media.filter(m => !songId || m.songId === songId).sort((a, b) => (M.dateOf(b) || '').localeCompare(M.dateOf(a) || '') || (Number(b.created) || 0) - (Number(a.created) || 0)).slice(0, 80);
  VZ.sheet({title:'녹음 붙이기', confirmClose:false, body:(songId ? '<p class="small muted">' + esc(VZ.songTitle(songId)) + ' 녹음이에요. 최근 것부터 보여요.</p>' : '<p class="small muted">최근 녹음부터 보여요.</p>') +
    (ordered.length ? '<div class="list" data-ba-pick-list>' + ordered.map(m => '<button type="button" class="item" data-ba-pick-media="' + esc(m.id) + '"><span class="item-main"><span class="item-title">' + esc(M.label(m)) + '</span><span class="item-sub">' + esc([VZ.dateLabel(M.dateOf(m)), m.durationSeconds ? VZ.clock(m.durationSeconds) : '', M.recordingTypeText?.(m) || ''].filter(Boolean).join(' · ')) + '</span></span>' +
      (on.has(m.id) ? '<span class="badge accent">' + (on.get(m.id) === 'example' ? '예시로 ' : '') + '붙음</span>' : '') + '<i class="ph ph-caret-right chev" aria-hidden="true"></i></button>').join('') + '</div>' : VZ.empty('waveform', songId ? '이 곡의 녹음이 아직 없어요.' : '아직 녹음이 없어요.')),
    onMount:(el, close) => el.querySelectorAll('[data-ba-pick-media]').forEach(b => b.onclick = () => {
      const m = ordered.find(x => x.id === b.dataset.baPickMedia); close();
      const take = IM.takesOf(VZ.db, issueId).find(t => t.mediaId === m.id) || null;
      attachSheet({media:m, issueId, take, role, lessonId:M.owner?.(m)?.lesson?.id || '', silent});
    })});
}

// ---------- 이 디렉션에 녹음 붙이기: 앱에 있는 녹음 / 파일에서 가져오기 ----------
/** The phone's picker: audio and video (a video keeps only its sound, as every import does). */
const FILE_ACCEPT = 'audio/*,video/*,.m4a,.mp3,.wav,.aac,.caf,.mov,.mp4';
const DATE_FROM = {metadata:'파일 속 날짜', filename:'파일 이름의 날짜', 'file-modified':'파일 수정일', manual:'직접 고른 날짜'};
/**
 * addSheet({target, songId, role, silent}) — "이 디렉션에 녹음 붙이기", two ways to the same attach sheet, pre-filled with
 * this 디렉션 (target: its group or a point not grouped yet); role 'example' opens it with 예시로 표시 on (the person can
 * still change it):
 *   앱에 있는 녹음에서 고르기 → pickSheet (this song's recordings first, newest first) → attachSheet
 *   파일에서 가져오기 → the phone's file picker → VZ.importSheet (app/views-more.js, the existing one-file import: this
 *     song set, the date from the file's own date or its name — never the upload time, a WAV kept lossless, a video
 *     turned into its sound, the 25-second minimum, nothing saved before 가져오기) → attachSheet
 * Opening, choosing and closing write nothing. Only 가져오기 saves the recording (a normal recording of this song) and
 * only 붙이기 writes the label; a cancelled or failed import attaches nothing. The recording is never moved or changed.
 */
function addSheet({target, songId = '', role = '', silent = false} = {}) {
  if (role && !IM.ROLES.some(r => r[0] === role)) role = '';
  const db = VZ.db, id = targetOf(db, target);
  const p = String(id).startsWith('point:') ? IM.point(db, id) : null, title = p ? p.text : IM.issue(db, id)?.title || '';
  if (!id || !title) { VZ.toast(PW.of('을/를') + ' 찾을 수 없어요.', 'error'); return null; }
  const song = songId && VZ.song(songId) ? songId : '', songName = song ? VZ.songTitle(song) : '';
  const choice = (icon, head, sub) => '<i class="ph ph-' + icon + ' ba-choice-icon" aria-hidden="true"></i><span class="ba-choice-text"><strong>' + esc(head) + '</strong><small>' + esc(sub) + '</small></span><i class="ph ph-caret-right ba-choice-chev" aria-hidden="true"></i>';
  return VZ.sheet({title:'이 ' + N + '에 녹음 붙이기', confirmClose:false,
    body:'<div class="ba-add" data-ba-add="' + esc(id) + '"' + (role ? ' data-ba-add-role="' + esc(role) + '"' : '') + '><p class="ba-add-for"><strong>‘' + esc(title) + '’</strong>' + (songName ? '<small>' + esc(songName) + '</small>' : '') + '</p>' +
      '<button type="button" class="ba-choice" data-ba-add-app>' + choice('waveform', '앱에 있는 녹음에서 고르기', songName ? '이 곡 녹음, 최근 것부터' : '최근 녹음부터') + '</button>' +
      '<label class="ba-choice" data-ba-add-file-row>' + choice('folder-open', '파일에서 가져오기', '음성 메모·파일 앱·사진의 영상') + '<input type="file" accept="' + FILE_ACCEPT + '" class="sr-only" data-ba-add-file aria-label="파일에서 가져오기"></label>' +
      '<p class="ba-note">가져온 파일은 ' + (songName ? '이 곡의 ' : '') + '녹음으로 저장돼요. 날짜는 파일 속 날짜나 파일 이름에서 가져오고, 영상은 소리만 저장해요. 그다음 이 ' + N + '에 붙여요.</p></div>',
    onMount(el, close) {
      el.querySelector('[data-ba-add-app]').onclick = () => { close(); pickSheet(id, song, {silent, role}); };
      const input = el.querySelector('[data-ba-add-file]');
      input.onchange = () => { const file = input.files?.[0]; input.value = ''; if (!file) return; close(); fromFile(file, {id, song, role, silent}); };
    }});
}
/** The picked file through the existing import sheet; its saved recording goes to the attach sheet for this 디렉션. */
function fromFile(file, {id, song = '', role = '', silent = false}) {
  if (!VZ.importSheet) { VZ.toast('가져오기를 열 수 없어요. 새로고침해 주세요.', 'error'); return; }
  VZ.importSheet({songId:song, files:[file], minSeconds:1, onSaved:items => {
    const m = items[0]; if (!m?.id) return;
    const intro = '가져온 녹음 · ' + [VZ.dateLabel(M.dateOf(m)), DATE_FROM[m.dateSource] ? '(' + DATE_FROM[m.dateSource] + ')' : ''].filter(Boolean).join(' ');
    attachSheet({media:m, issueId:targetOf(VZ.db, id) || id, role, silent, intro});
  }});
}

// ---------- #/issue/<id>/compare ----------
/** Two takes of the list, A and B (owner 2026-12-08: no 전·후 — any two; the oldest and the newest first). */
const cmp = {issueId:'', a:'', b:'', side:'b', loop:false, rate:1};
const RATES = [1, .75, .5, 1.25];
let cmpPlayer = null;
const stopCmp = () => { cmpPlayer?.destroy(); cmpPlayer = null; };
function compareView(r) {
  const id = r.params[0], row = IM.issue(VZ.db, id);
  if (!row) return VZ.empty('stack', PW.of('을/를') + ' 찾을 수 없어요.', '<a class="btn sm" href="#/issues">' + N + ' 목록</a>');
  return '<div class="ba-compare" data-ba-compare-screen="' + esc(id) + '">' + (VZ.loadingRows?.(2) || '') + '</div>';
}
async function compareMount(main, r) {
  const id = IM.resolve(VZ.db, r.params[0]), host = main.querySelector('[data-ba-compare-screen]'); if (!host) return;
  const media = await mediaList(); if (!host.isConnected) return;
  const db = VZ.db, row = IM.issue(db, id), list = IM.takesOf(db, id), own = list.filter(t => !isEx(t));
  const sum = IM.summary(db, id, {today:VZ.today(), dayOf:VZ.dayOfMs}), song = (sum?.songIds || []).find(s => VZ.song(s)) || '';
  const head = '<p class="small muted ba-cmp-title">' + esc([row.title, song ? VZ.songTitle(song) : ''].filter(Boolean).join(' · ')) + '</p>';
  if (list.length < 2) {
    host.innerHTML = '<section class="card ba-cmp-card">' + head + '<p data-ba-cmp-missing>비교하려면 녹음이 두 개 있어야 해요. 지금은 ' + list.length + '개예요.</p>' +
      '<div class="ba-cmp-up"><button type="button" class="btn secondary" data-ba-cmp-up><i class="ph ph-upload-simple" aria-hidden="true"></i>녹음 올리기</button></div>' +
      '<a class="btn ghost block" href="' + issueHash(id) + '">' + PW.of('으로/로') + ' 가서 녹음 붙이기</a></section>';
    host.querySelector('[data-ba-cmp-up]').onclick = () => addSheet({target:id, songId:song});
    return;
  }
  // The oldest and the newest of the person's own (예시 only when there are not two of them).
  const pool = own.length >= 2 ? own : list;
  if (cmp.issueId !== id) Object.assign(cmp, {issueId:id, a:'', b:'', side:'b'});
  if (!list.some(t => t.id === cmp.a)) cmp.a = pool[0].id;
  if (!list.some(t => t.id === cmp.b) || cmp.b === cmp.a) cmp.b = (pool.at(-1).id !== cmp.a ? pool.at(-1) : list.find(t => t.id !== cmp.a)).id;
  const takeOf = side => list.find(t => t.id === cmp[side]);
  const mediaOf = side => alive(media, takeOf(side)?.mediaId);
  // The time too (as on the card): two takes of one lesson differ only by it.
  const when = t => { if (!t) return ''; const m = alive(media, t.mediaId), at = m ? hm(m.created) : ''; return (isEx(t) ? '예시 · ' + (t.note ? t.note + ' · ' : '') : '') + md(t.date) + (at ? ' ' + at : '') + ' · ' + (t.date === VZ.today() ? '오늘' : fromLesson(t, m) ? '레슨' : '연습') + (secLine(t) ? ' · ' + secLine(t) : ''); };
  const select = side => '<label class="field ba-cmp-choose"><span>' + side.toUpperCase() + ' 녹음</span><select data-ba-choose="' + side + '">' + list.map(t => '<option value="' + esc(t.id) + '"' + (t.id === cmp[side] ? ' selected' : '') + '>' + esc(when(t) + (alive(media, t.mediaId) ? '' : ' · 찾을 수 없는 녹음')) + '</option>').join('') + '</select></label>';
  host.innerHTML = '<section class="card ba-cmp-card">' + head +
    '<div class="ba-toggles" role="group" aria-label="A B 고르기" data-ba-sides="2">' + ['a', 'b'].map(side => '<button type="button" class="ba-toggle ' + side + '" data-ba-side="' + side + '" aria-pressed="' + (cmp.side === side) + '"><strong>' + side.toUpperCase() + '</strong><small data-ba-side-when="' + side + '">' + esc(when(takeOf(side))) + '</small></button>').join('') + '</div>' +
    '<div class="ba-cmp-chooses">' + select('a') + select('b') + '</div>' +
    '<div class="ba-cmp-player" data-ba-player></div>' +
    '<div class="ba-cmp-tools"><button type="button" class="chip" data-ba-loop aria-pressed="' + cmp.loop + '">반복</button><button type="button" class="chip" data-ba-rate>속도 ' + cmp.rate + '×</button></div>' +
    '<p class="small muted">듣는 중에 A·B를 누르면 같은 위치에서 바뀌어요.</p></section>' +
    '<section class="card ba-ref" data-ba-ref></section>';
  const playerHost = host.querySelector('[data-ba-player]');
  const len = p => Number.isFinite(p?.el?.duration) && p.el.duration > 0 ? p.el.duration : Number(p?.item?.durationSeconds) || null;
  const mount = ({at = 0, play = false} = {}) => {
    stopCmp();
    const m = mediaOf(cmp.side);
    if (!m) { playerHost.innerHTML = '<p class="small muted" data-ba-player-gone>찾을 수 없는 녹음이에요. 지워졌거나 다른 기기에만 있어요.</p>'; playerHost.baPlayer = null; return; }
    // A take with a section plays only that part (반복 loops inside it); the other side starts at the same place in it.
    const p = cmpPlayer = playerHost.baPlayer = playTake(playerHost, m, takeOf(cmp.side), {loop:cmp.loop});
    if (!p.section) p.el.loop = cmp.loop;
    p.el.defaultPlaybackRate = cmp.rate; p.el.playbackRate = cmp.rate;
    p.el.addEventListener('loadedmetadata', () => { p.el.playbackRate = cmp.rate; if (at) p.seek(at); }, {once:true});
    if (at && p.el.readyState >= 1) p.seek(at);
    if (play) p.play();
  };
  const paint = () => {
    host.querySelectorAll('[data-ba-side]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.baSide === cmp.side)));
    for (const side of ['a', 'b']) host.querySelector('[data-ba-side-when="' + side + '"]').textContent = when(takeOf(side));
    paintRef();
  };
  const paintRef = () => {
    const a = mediaOf('a'), b = mediaOf('b'), ref = IM.takeReference(a?.analysis || null, b?.analysis || null, {S, ok:x => !!VZ.analysisReliable?.(x)});
    const box = host.querySelector('[data-ba-ref]');
    const word = {lower:'줄었어요', higher:'늘었어요', similar:'비슷해요'};
    const analyze = [['a', a], ['b', b]].filter(([, m], i, all) => m && !m.analysis && all.findIndex(x => x[1] === m) === i).map(([side, m]) => '<a class="btn sm secondary" href="#/take/' + encodeURIComponent(m.id) + '?detail=1" data-ba-analyze="' + side + '">' + side.toUpperCase() + ' 녹음 분석하기</a>').join('');
    box.innerHTML = '<h3>녹음으로 잰 참고값 <span class="badge" data-ba-ref-badge>참고값</span></h3>' +
      (ref.status === 'ok' ? '<div class="ba-ref-nums" data-ba-ref-ok><div><small>A</small><strong>±' + esc(ref.before) + '</strong></div><span aria-hidden="true">→</span><div class="after"><small>B</small><strong>±' + esc(ref.after) + '</strong></div></div><p class="ba-ref-line">음정 평균 오차(cent) · ' + word[ref.trend] + '</p>'
        : '<p class="ba-ref-none" data-ba-ref-none><strong>재지 못했어요</strong> · ' + esc(String(ref.reason).replace(/^앞 /, 'A ').replace(/^뒤 /, 'B ')) + '</p>' + (analyze ? '<div class="btn-row ba-ref-analyze">' + analyze + '</div>' : '')) +
      '<p class="small muted">이미 저장된 분석 결과로만 보여요. 녹음 전체를 잰 값이라 고른 구간만의 값은 아니에요. 이 화면은 분석하거나 어디로 보내지 않아요. 반주가 크게 섞인 레슨 녹음은 재지 못할 수 있어요. 숫자는 참고만 하고, 내 귀로 들은 느낌이 먼저예요.</p>';
  };
  mount(); paint();
  host.querySelectorAll('[data-ba-side]').forEach(b => b.onclick = () => {
    const side = b.dataset.baSide;
    if (side === cmp.side) { if (cmpPlayer) cmpPlayer.el.paused ? cmpPlayer.play() : cmpPlayer.pause(); return; }
    const from = cmpPlayer, playing = !!from && !from.el.paused, toItem = mediaOf(side);
    const range = t => { const sec = IM.section ? IM.section(t) : null; return sec ? {start:sec.start, end:sec.end} : {start:0, end:null}; };
    const at = from && toItem ? S.mapPosition(from.el.currentTime, range(takeOf(cmp.side)), range(takeOf(side)), {fromLength:len(from), toLength:Number(toItem.durationSeconds) || null}) : 0;
    cmp.side = side; mount({at, play:playing}); paint();
  });
  host.querySelectorAll('[data-ba-choose]').forEach(sel => sel.onchange = () => {
    cmp[sel.dataset.baChoose] = sel.value;
    if (cmp.side === sel.dataset.baChoose) mount();
    paint();
  });
  host.querySelector('[data-ba-loop]').onclick = ev => { cmp.loop = !cmp.loop; ev.currentTarget.setAttribute('aria-pressed', String(cmp.loop)); if (cmpPlayer) { if (cmpPlayer.setLoop) cmpPlayer.setLoop(cmp.loop); else cmpPlayer.el.loop = cmp.loop; } };
  host.querySelector('[data-ba-rate]').onclick = ev => { cmp.rate = RATES[(RATES.indexOf(cmp.rate) + 1) % RATES.length]; ev.currentTarget.textContent = '속도 ' + cmp.rate + '×'; if (cmpPlayer) { cmpPlayer.el.defaultPlaybackRate = cmp.rate; cmpPlayer.el.playbackRate = cmp.rate; } };
}

VZ.issueTakes = {attachSheet, lessonRecs, recorded, card, pickSheet, addSheet, compareView, compareMount, leave:() => { stopCmp(); stopCard(); }};
window.addEventListener('hashchange', () => { stopCmp(); stopCard(); });
})();
