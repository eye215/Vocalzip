/* VOCAL.zip v6 views: 레슨 일정·피드백, 숙제, 캘린더. No payment/ticket logic by design. */
(() => {
'use strict';
const VZ = window.VZ, M = VZ.media, esc = VZ.esc, RP = window.VzipLessonRepeat;
/** A lesson completed or cancelled (inside VZ.change): the next one of a repeating lesson is made once (app/lesson-repeat-model.js). */
const repeatNext = (d, id) => RP ? RP.ensureNext(d, id, {now:Date.now()}) : null;
const nextSaid = row => row ? ' 다음 레슨(' + VZ.dateLabel(row.date) + ')도 일정에 넣었어요.' : '';

/* ---------- 숙제 ---------- */
/* 숙제 기간: startDate ~ dueDate (둘 다 선택). 기간 안의 연습마다 "숙제 했나요?"를 묻고, 횟수(assignmentReps)와 메모(assignmentNotes)를 남겨요. */
const md = ymd => { const d = VZ.parseYmd(ymd); return d ? (d.getMonth() + 1) + '/' + d.getDate() : ''; };
VZ.taskPeriod = t => t.startDate || t.dueDate ? (t.startDate ? md(t.startDate) : '') + ' ~ ' + (t.dueDate ? md(t.dueDate) : '') : '';
VZ.taskInPeriod = (t, date) => t.status !== 'done' && (!t.startDate || !date || date >= t.startDate) && (!t.dueDate || !date || date <= t.dueDate);
VZ.taskOverdue = t => t.status !== 'done' && !!t.dueDate && t.dueDate < VZ.today();
/** How often the homework was done: {sessions, reps, last} over practice records (excluding one record if given). */
VZ.taskTally = (t, exceptId) => window.VzipPracticeTime.homeworkProgress(VZ.db, t.id, exceptId);
VZ.taskRow = t => {
  const done = t.status === 'done';
  const lesson = VZ.taskLessons(t).map(id => VZ.db.lessons.find(l => l.id === id)).filter(Boolean)[0];
  const period = VZ.taskPeriod(t), late = VZ.taskOverdue(t);
  // No check box (owner 2026-12-08 "숙제 체크 버튼은 따로 없어요"): [지켰어요 n/3] / [했어요 n/3] (app/direction-homework.js) at the end.
  return '<div class="item ' + (done ? 'done' : '') + '"><button type="button" class="item-main" data-task="' + esc(t.id) + '" style="border:0;background:none;text-align:left;padding:0;min-height:44px"><span class="item-title" style="display:block">' + esc(t.title) + '</span><span class="item-sub" style="display:flex;align-items:center;gap:6px"><span class="ellipsis" style="min-width:0">' + esc([period ? '기간 ' + period : '', VZ.taskSongId(t) ? VZ.songName(VZ.taskSongId(t)) : '', t.source==='ai-candidate'?'AI 후보에서 직접 추가':'', !period && lesson ? VZ.dateLabel(lesson.date) + ' 레슨' : !period && VZ.taskLessons(t).length ? VZ.MISSING.lesson : ''].filter(Boolean).join(' · ') || '연결 없음') + '</span>' + (late ? '<span class="badge warn" style="flex:none">기간 지남</span>' : '') + '</span></button>' + (VZ.homework ? VZ.homework.keepButton(t) : '') + (done ? '' : '<button type="button" class="vz-task-start vz-task-log" data-task-log="' + esc(t.id) + '" aria-label="' + esc(t.title) + ' 연습 기록">기록</button><a class="vz-task-start" href="' + esc(VZ.guideHref ? VZ.guideHref('homework:' + t.id) : '#/practice-set?guide=' + encodeURIComponent('homework:' + t.id)) + '" aria-label="' + esc(t.title) + ' 따라 하기">따라 하기</a>') + '</div>';
};
document.addEventListener('click', e => {
  // 디렉션 › 기록: the practice sheet with this 디렉션's song, and the 디렉션 attached to the record (said, not asked).
  const log = e.target.closest('[data-task-log]');
  if (log) { VZ.practiceSheet({homeworkId:log.dataset.taskLog}); return; }
  const b = e.target.closest('[data-task]');
  if (b) { const t = VZ.db.assignments.find(x => x.id === b.dataset.task); if (t) VZ.taskSheet({task:t}); }
});
/** Default 마감일: the next scheduled lesson after today (homework is usually due then), else a week from today. */
function defaultDue() {
  const today = VZ.today(), next = VZ.db.lessons.filter(l => VZ.lessonStatus(l) === 'scheduled' && (l.date || '') > today).sort(VZ.lessonSort)[0];
  if (next) return next.date;
  const d = new Date(); d.setDate(d.getDate() + 7); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
VZ.taskDefaultDue = defaultDue;
/** A new 숙제, as 숙제 추가 saves it. Call inside VZ.change. */
VZ.addTask = (d, {title, songId = '', lessonId = '', startDate = '', dueDate = '', pointId = ''}) => {
  const task = {id:VZ.uid(), lessonId, lessonIds:lessonId ? [lessonId] : [], title, status:'active', songId, startDate, dueDate, created:Date.now()};
  if (pointId) task.pointId = pointId; // 레슨 지적에서 만든 숙제 (app/issues.js): the point it came from
  d.assignments.push(task); return task;
};
VZ.taskSheet = ({task, songId = '', lessonId = '', title = '', pointId = ''} = {}) => {
  const db = VZ.db, t = task;
  const lessons = [...db.lessons].sort((a, b) => VZ.lessonSort(b, a)).slice(0, 40);
  const linked = t ? VZ.taskLessons(t)[0] || '' : lessonId;
  const practices = t ? window.VzipPracticeTime.homeworkRows(db, t.id).sort((a, b) => (b.date || '').localeCompare(a.date || '')) : [];
  // One 할 일 디렉션 sheet (owner 2026-12-11): 무엇을 · 곡 first; 기간 · 레슨 · 몇 번 folded, with what a new one gets
  // (today → the next lesson, the lesson it was opened for, 3번) already in them.
  const N = window.VzipPointWord?.NOUN || '디렉션', target = window.VzipDirectionHomework?.targetOf(t) || 3;
  VZ.sheet({title:(t ? t.pointId : pointId) ? '이번 주 ' + N : t ? '할 일 ' + N + ' 고치기' : '할 일 ' + N, body:'<form id="task-form"><label class="field"><span>무엇을 할까요 <span class="req">*</span></span><textarea name="title" rows="2" maxlength="500" required autofocus style="min-height:64px" placeholder="예: 후렴 숨 위치 표시하기">' + esc(t?.title || title) + '</textarea></label>' +
    VZ.songSelect('song', t ? t.songId || VZ.taskSongId(t) : songId, {label:'곡', none:'곡 없음'}) +
    (t && VZ.homework || t?.status === 'done' ? '<div class="field hw-target">' + (t && VZ.homework ? VZ.homework.keepButton(t) : '') + (t?.status === 'done' ? '<button type="button" class="btn ghost sm" data-task-again>다시 하기</button>' : '') + '</div>' : '') +
    '<details class="task-more" data-task-more><summary>기간 · 레슨 · 몇 번</summary>' +
    '<div class="two"><label class="field"><span>시작일</span><input type="date" name="startDate" value="' + esc(t ? t.startDate || '' : VZ.today()) + '"></label><label class="field"><span>마감일</span><input type="date" name="dueDate" value="' + esc(t ? t.dueDate || '' : defaultDue(lessonId)) + '"></label></div>' +
    '<label class="field"><span>레슨</span><select name="lesson"><option value="">레슨 없음</option>' + lessons.map(l => '<option value="' + esc(l.id) + '"' + (l.id === linked ? ' selected' : '') + '>' + esc(VZ.dateLabel(l.date) + ' ' + (VZ.timeRange(l) || '') + ' · ' + VZ.statusLabel[VZ.lessonStatus(l)]) + '</option>').join('') + '</select></label>' +
    // 몇 번 지키면 끝나는지 (app/direction-homework-model.js); the row finishes only by its [지켰어요] taps.
    '<div class="field hw-target"><label for="task-target">몇 번 지키면 끝낼까요</label><select id="task-target" name="target">' + Array.from({length:10}, (_, i) => i + 1).map(n => '<option value="' + n + '"' + (n === target ? ' selected' : '') + '>' + n + '번</option>').join('') + '</select></div>' +
    '<p class="small muted" style="margin:0 4px 14px">[지켰어요]를 그만큼 누르면 끝나요. 연습 기록과 녹음은 세지 않아요.</p></details>' +
    (practices.length ? '<h2 class="sec" style="margin-top:4px">한 기록 <span class="small muted">연습 ' + practices.length + '번 · ' + VZ.taskTally(t).reps + '회</span></h2><div class="list" style="margin-bottom:14px">' + practices.map(p => '<button type="button" class="item" data-practice="' + esc(p.id) + '"><span class="avatar" style="background:var(--ok-soft);color:var(--ok);font-size:13px;font-weight:750">' + window.VzipPracticeTime.homeworkRepetitions(p, t.id) + '회</span><span class="item-main"><span class="item-title">' + esc(VZ.dateLabel(p.date)) + '</span><span class="item-sub">' + esc(p.assignmentNotes?.[t.id] || '메모 없음') + '</span></span><i class="ph ph-caret-right chev"></i></button>').join('') + '</div>' : '') + '</form>',
    foot:'<div class="btn-row">' + (t ? '<button type="button" class="btn danger" data-del>삭제</button>' : '') + '<button type="submit" form="task-form" class="btn" style="flex:2">저장</button></div>',
    onMount:(el, close) => {
      const form = el.querySelector('form');
      // 다시 하기: a finished homework counts again from now (its old taps stay).
      el.querySelector('[data-task-again]')?.addEventListener('click', () => { if (VZ.change(d => { window.VzipDirectionHomework?.again(d, t.id); })) { close(); VZ.toast('다시 하는 중으로 바꿨어요.'); } });
      el.parentNode.querySelector('[data-del]')?.addEventListener('click', async () => {
        // A lesson's 디렉션 only leaves 이번 주 (its words stay on the lesson); a 할 일 디렉션 is this row itself.
        if (!await VZ.confirm(t.pointId ? '이번 주 디렉션 삭제' : '할 일 디렉션 삭제', t.pointId ? '이번 주 디렉션에서 삭제할까요? 레슨에 적은 디렉션과 연습 기록은 그대로 남아요.' : '이 할 일 디렉션을 삭제할까요? 연습 기록은 그대로 남아요.', {ok:'삭제', danger:true})) return;
        if (VZ.change(d => { d.assignments = d.assignments.filter(a => a.id !== t.id); })) { close(); VZ.toast(t.pointId ? '이번 주 디렉션에서 삭제했어요.' : '할 일 디렉션을 삭제했어요.'); }
      });
      form.onsubmit = e => {
        e.preventDefault();
        const title = form.title.value.trim(); if (!title) return;
        const sid = VZ.readSong(form, 'song'); if (sid === null) return;
        const lid = form.lesson.value, startDate = form.startDate.value, dueDate = form.dueDate.value;
        if (startDate && dueDate && dueDate < startDate) { VZ.toast('마감일이 시작일보다 빨라요.', 'error'); form.dueDate.focus(); return; }
        const ok = VZ.change(d => {
          if (t) {
            const x = d.assignments.find(a => a.id === t.id); if (!x) return;
            x.title = title; x.songId = sid; x.startDate = startDate; x.dueDate = dueDate;
            // Keep carried-over lesson links; only change the primary one.
            const ids = VZ.taskLessons(x).filter(id => id !== VZ.taskLessons(t)[0]);
            x.lessonIds = lid ? [lid, ...ids.filter(id => id !== lid)] : ids; x.lessonId = x.lessonIds[0] || '';
            window.VzipDirectionHomework?.setTarget(d, x.id, Number(form.target?.value || 3));
          } else { const x = VZ.addTask(d, {title, songId:sid, lessonId:lid, startDate, dueDate, pointId}); window.VzipDirectionHomework?.setTarget(d, x.id, Number(form.target?.value || 3)); }
        });
        if (ok) { close(); VZ.toast(t ? '저장했어요.' : lid && lid === (VZ.lessonDirections?.lessonId() || lid) ? '이번 주 ' + N + '에 넣었어요.' : '할 일 ' + N + '을 적었어요.'); }
      };
    }});
};
let hwTab = 'active';
// #/homework (owner 2026-12-06, "화면에서는 숙제 지적 문제 합치자"): the 레슨 tab's 디렉션 list on 이번 주 (app/lesson-tab.js
// VZ.lessonDirections), with the 레슨 highlight. + 할 일 디렉션 makes an assignments row as 숙제 추가 always did (linked to the
// lesson 이번 주 is read for, which the sheet can change). Without app/lesson-tab.js (an old cached script) the 숙제 list below.
VZ.route('homework', {title:'디렉션', back:true, tab:'lesson',
  leave() { VZ.lessonDirections?.leave?.(); },
  actions:() => VZ.lessonDirections ? '<button type="button" class="lt-head-add" data-add-task aria-label="할 일 디렉션 적기"><i class="ph ph-plus" aria-hidden="true"></i>할 일 디렉션</button>' : '<button type="button" class="icon-btn" data-add-task aria-label="디렉션 추가"><i class="ph ph-plus"></i></button>', render() {
  if (VZ.lessonDirections) return '<div class="lt" data-homework-directions>' + VZ.lessonDirections.html() + '</div>';
  const all = VZ.db.assignments, active = all.filter(t => t.status !== 'done'), done = all.filter(t => t.status === 'done').sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  const list = hwTab === 'active' ? active : done;
  return '<div class="seg lesson-tabs" style="margin-bottom:12px"><button type="button" data-hw="active" aria-pressed="' + (hwTab === 'active') + '">진행 중 ' + active.length + '</button><button type="button" data-hw="done" aria-pressed="' + (hwTab === 'done') + '">완료 ' + done.length + '</button></div>' +
    (list.length ? '<div class="list">' + list.map(VZ.taskRow).join('') + '</div>' : VZ.empty('check-square', hwTab === 'active' ? '하는 중인 디렉션이 없어요.' : '끝낸 디렉션이 없어요.', hwTab === 'active' ? '<button type="button" class="btn sm" data-add-task2>디렉션 추가</button>' : '')) +
    '<p class="small muted" style="margin:12px 4px">[지켰어요]를 3번 누르면 끝나요. 연습 기록과 녹음은 세지 않아요.</p>';
}, mount(main) {
  const add = () => VZ.lessonDirections ? VZ.taskSheet({lessonId:VZ.lessonDirections.lessonId()}) : VZ.taskSheet();
  document.querySelector('[data-add-task]').onclick = add;
  if (VZ.lessonDirections) { VZ.lessonDirections.mount(main); VZ.lessonDay?.aiOnList?.(main); return; }
  main.querySelector('[data-add-task2]')?.addEventListener('click', add);
  main.querySelectorAll('[data-hw]').forEach(b => b.onclick = () => { hwTab = b.dataset.hw; VZ.render(); });
}});

/* ---------- 레슨 일정 ---------- */
VZ.lessonSheet = ({lesson, date, songId} = {}) => {
  const l = lesson, db = VZ.db, selected = new Set(l ? VZ.lessonSongIds(l) : songId && VZ.song(songId) ? [songId] : []);
  const last = [...db.lessons].filter(x => x.place || x.teacher).sort((a, b) => VZ.lessonSort(b, a))[0];
  // Status (예정/완료/취소) is not edited here: the lesson page's 레슨 완료·레슨 취소·예정으로 되돌리기 buttons, 피드백과 함께
  // 완료 and 지난 레슨 결과 change it (owner, 2026-11-26). Saving this sheet never touches status; a new lesson starts 예정.
  // Picked songs are not form fields: count them as edits when closing.
  let draft = null;
  // A NEW lesson's 준비 메모 stays when the sheet is closed without saving (owner, 2026-11-23): it is offered again the next
  // time 레슨 일정 추가 opens (with 저장된 내용으로 되돌리기 to drop it). An existing lesson's draft goes on close, as before.
  VZ.sheet({title:l ? '레슨 일정 수정' : '레슨 일정 추가', onClose:() => { if (l) draft?.discard(); },
    closeNote:() => !l && document.querySelector('#lesson-form [name=prep]')?.value.trim() ? '날짜·시간 같은 입력은 저장되지 않아요. 준비 메모는 이 기기에 남아서 다음에 레슨을 추가할 때 다시 보여 드려요. 닫을까요?' : '', dirtyState:() => [...selected].join(','), body:'<form id="lesson-form">' +
    '<label class="field"><span>레슨 날짜 <span class="req">*</span></span><input type="date" name="date" required value="' + esc(l?.date || date || VZ.today()) + '"></label>' +
    '<div class="two"><label class="field"><span>시작 시간' + (l ? '' : ' <span class="req">*</span>') + '</span><input type="time" name="start" ' + (l ? '' : 'required') + ' value="' + esc(l?.startTime || '') + '"></label><label class="field"><span>종료 시간</span><input type="time" name="end" value="' + esc(l?.endTime || '') + '"></label></div>' +
    '<div class="two"><label class="field"><span>장소</span><input type="text" name="place" maxlength="100" value="' + esc(l ? l.place || '' : last?.place || '') + '"></label><label class="field"><span>선생님</span><input type="text" name="teacher" maxlength="60" value="' + esc(l ? l.teacher || '' : last?.teacher || window.VzipOnboarding?.identity?.(db)?.teacherName || '') + '"></label></div>' +
    '<fieldset class="field" style="border:0;padding:0"><legend>연습 곡</legend><div class="lesson-song-picker" data-songs></div></fieldset>' +
    // 반복 (app/lesson-repeat-model.js): a new or 예정 lesson only. The day and time are this lesson's own.
    (RP && (!l || VZ.lessonStatus(l) === 'scheduled') ? '<label class="field"><span>반복</span><select name="repeat" data-lesson-repeat>' + RP.REPEATS.map(([n, w]) => '<option value="' + n + '"' + (n === (l ? RP.everyOf(l) : 0) ? ' selected' : '') + '>' + w + '</option>').join('') + '</select>' +
      '<small class="muted" data-lesson-repeat-note style="display:block;margin-top:4px"' + (l && RP.everyOf(l) ? '' : ' hidden') + '>' + (l && RP.everyOf(l) ? '이 레슨을 끝내거나 쉬면 다음 레슨을 한 번 만들어요. 여기서 고친 날짜·시간은 이번만 바뀌어요.' : '레슨을 끝내거나 쉬면 같은 요일·시간으로 다음 레슨을 만들어요.') + '</small></label>' : '') +
    '<label class="field"><span>준비 메모</span><textarea name="prep" rows="2" maxlength="2000" placeholder="레슨 전에 준비할 것, 질문할 것" style="min-height:64px">' + esc(l?.prepMemo || '') + '</textarea></label>' +
    '</form>',
    foot:'<button type="submit" form="lesson-form" class="btn block">' + (l ? '저장' : '일정 추가') + '</button>',
    onMount:(el, close) => {
      const form = el.querySelector('form'), songsHost = el.querySelector('[data-songs]');
      // 반복 안 함: nothing is made later, so the note about the next lesson is not said.
      const rep = form.querySelector('[data-lesson-repeat]'), repNote = form.querySelector('[data-lesson-repeat-note]');
      if (rep && repNote) rep.addEventListener('change', () => { repNote.hidden = !Number(rep.value); });
      draft = VZ.fieldDraft?.wire(form, l ? 'lesson:' + l.id + ':prep' : 'lesson:new:prep', [{name:'prep', saved:l?.prepMemo || ''}]) || null;
      if (!l || VZ.lessonStatus(l) === 'scheduled') VZ.lessonIssues?.prepPanel(form); // 다음 레슨 준비 (app/issues.js), read only
      const drawSongs = () => {
        songsHost.innerHTML = '<select aria-label="레슨 곡 추가" data-lesson-song data-pick="song"><option value="">곡을 선택해 추가하세요</option>' +
          VZ.songsNewest().filter(s => !selected.has(s.id)).map(s => '<option value="' + esc(s.id) + '">' + esc(VZ.songLabel(s)) + '</option>').join('') +
          '<option value="__new">+ 새 곡 추가</option></select><div class="lesson-song-selected" aria-label="선택한 곡">' +
          [...selected].map(id => '<button type="button" class="chip" data-remove-song="' + esc(id) + '" aria-label="' + esc(VZ.songTitle(id) || '이전에 연결된 곡') + ' 선택 해제">' + esc(VZ.songTitle(id) || '이전에 연결된 곡') + ' ×</button>').join('') + '</div>';
      };
      songsHost.onchange = e => {
        const pick = e.target.closest('[data-lesson-song]'); if (!pick?.value) return;
        if (pick.value === '__new') { pick.value = ''; VZ.songSheet(null, id => { selected.add(id); drawSongs(); }); return; }
        selected.add(pick.value); drawSongs(); songsHost.querySelector('select').focus();
      };
      songsHost.onclick = e => {
        const button = e.target.closest('[data-remove-song]'); if (!button) return;
        selected.delete(button.dataset.removeSong); drawSongs(); songsHost.querySelector('select').focus();
      };
      drawSongs();
      form.onsubmit = e => {
        e.preventDefault();
        if (!form.date.value) return;
        if (form.end.value && form.start.value && form.end.value <= form.start.value) { VZ.toast('종료 시간은 시작 시간보다 늦어야 해요.', 'error'); return; }
        const songIds = [...selected];
        const fields = {date:form.date.value, startTime:form.start.value, endTime:form.end.value, place:form.place.value.trim(), teacher:form.teacher.value.trim(), songIds, songId:songIds[0] || '', prepMemo:form.prep.value};
        // A legacy lesson keeps having no status (billing asks the user before deducting lessons that have none).
        let id = l?.id;
        const every = form.repeat ? Number(form.repeat.value) || 0 : null, seriesUid = VZ.uid();
        const ok = VZ.change(d => {
          if (l) { const x = d.lessons.find(y => y.id === l.id); if (x) { Object.assign(x, fields); if (!songIds.length && l.songId && !(l.songIds || []).length) x.songId = ''; } }
          else { id = VZ.uid(); d.lessons.push({id, ...fields, status:'scheduled', feedback:'', memo:'', recordings:[], created:Date.now()}); }
          // 반복: written only when it changed (안 함 on a lesson that repeats = 반복 그만, from the latest lesson).
          if (RP && every !== null && every !== (l ? RP.everyOf(l) : 0)) RP.setRepeat(d, id, every, {uid:seriesUid});
        });
        if (ok) { draft?.clear(); close(); VZ.toast(l ? '레슨 일정을 저장했어요.' : '레슨 일정을 추가했어요.'); if (!l) VZ.nav('#/lesson/' + id); }
      };
    }});
};
/** Scheduled lessons whose date has passed: their result (완료/취소) was never recorded. */
VZ.overdueLessons = () => VZ.db.lessons.filter(l => VZ.lessonStatus(l) === 'scheduled' && l.date && l.date < VZ.today()).sort(VZ.lessonSort);
/** Card that lets the user record those results in one tap (완료 → 레슨비 정산 자동 차감도 따라와요). */
VZ.overdueCard = (max = 3) => {
  const list = VZ.overdueLessons(); if (!list.length) return '';
  return '<div class="card stack overdue-card" data-overdue><div class="row" style="gap:8px"><i class="ph ph-warning-circle" style="font-size:20px;color:var(--warn)"></i><strong class="grow">지난 레슨 결과를 기록해 주세요</strong>' + (list.length > max ? '<a class="small" href="#/lessons">전체 ' + list.length + '</a>' : '') + '</div>' +
    list.slice(0, max).map(l => { const songs = VZ.lessonSongIds(l).map(VZ.songTitle).filter(Boolean); return '<div class="row overdue-row" style="gap:8px"><a class="grow" href="#/lesson/' + esc(l.id) + '" style="color:inherit;text-decoration:none;min-width:0"><span style="display:block;font-weight:650">' + esc(VZ.dateLabel(l.date)) + (l.startTime ? ' ' + esc(VZ.timeRange(l)) : '') + '</span><span class="small muted ellipsis" style="display:block">' + esc([songs.join(', '), l.place, l.teacher].filter(Boolean).join(' · ') || '레슨') + '</span></a><button type="button" class="btn sm" data-resolve="done" data-id="' + esc(l.id) + '">완료</button><button type="button" class="btn sm ghost" data-resolve="cancelled" data-id="' + esc(l.id) + '">취소</button></div>'; }).join('') + '</div>';
};
let resolving = false;
document.addEventListener('click', e => {
  const b = e.target.closest('[data-resolve]'); if (!b) return;
  VZ.resolveLesson(b.dataset.id, b.dataset.resolve);
});
/** 완료 / 취소 of a lesson with the billing question first (the one completion path with it: the overdue card and
 * 레슨 정리 › 레슨 완료, app/lesson-day.js). → true when saved. */
/** Completing a lesson can deduct the lesson fee by itself: say what will be deducted and ask first. → false when the
 * person said no (or another question is open). The lesson screen's [레슨 완료] asks through this too (2026-12-10). */
async function askFee(id) {
  if (resolving) return false;
  resolving = true;
  try {
    const l = VZ.db.lessons.find(y => y.id === id), fee = l ? await VZ.billingAutoPreview?.(l).catch(() => null) : null;
    return !fee || await VZ.confirm('레슨 완료', VZ.dateLabel(l.date) + ' 레슨을 완료로 기록할까요?\n레슨비 정산에서 레슨권 ' + fee.text + '가 차감돼요.', {ok:'완료로 기록'});
  } finally { resolving = false; }
}
VZ.resolveLesson = async (id, to) => {
  if (resolving) return false;
  if (to === 'done' && !await askFee(id)) return false;
  let made = null;
  if (!VZ.change(d => { const x = d.lessons.find(y => y.id === id); if (!x) return; x.status = to; if (to === 'done') x.completedAt = Date.now(); made = repeatNext(d, id); })) return false;
  VZ.toast((to === 'done' ? '레슨을 완료로 기록했어요.' : '레슨을 취소로 기록했어요.') + nextSaid(made));
  return true;
};
const lessonFeedbackLabel = l => l.feedback?.trim() || VZ.lessonSongIds(l).some(id => l.songFeedback?.[id]?.trim()) ? '피드백 작성' : '피드백 미작성';
const lessonNoteIcon = '<svg class="vz-lesson-note-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.4 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7.4"/><path d="M2 6h4"/><path d="M2 10h4"/><path d="M2 14h4"/><path d="M2 18h4"/><path d="M21.378 5.626a1 1 0 1 0-3.004-3.004l-5.01 5.012a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506z"/></svg>';
const lessonRecordTitle = l => [VZ.dateLabel(l.date),VZ.timeRange(l)||'시간 미정'].filter(Boolean).join(' · ');
const lessonRecordSub = l => [l.place,VZ.lessonSongIds(l).map(VZ.songTitle).filter(Boolean).join(', ')||VZ.MISSING.song,lessonFeedbackLabel(l)].filter(Boolean).join(' · ');
VZ.lessonRow = l => {
  const st=VZ.lessonStatus(l),late=st==='scheduled'&&l.date&&l.date<VZ.today();
  return '<a class="item" href="#/lesson/'+esc(l.id)+'"><span class="avatar">'+lessonNoteIcon+'</span><span class="item-main"><span class="item-title">'+esc(lessonRecordTitle(l))+'</span><span class="item-sub">'+esc(lessonRecordSub(l))+'</span></span>'+(late?'<span class="badge warn">결과 미기록</span>':VZ.statusBadge(st))+'<i class="ph ph-caret-right chev"></i></a>';
};
let lessonTab = 'upcoming', lessonTabFrom = '';
VZ.route('lessons', {title:'레슨 목록', back:true, tab:'calendar', leave() { lessonTabFrom = ''; }, actions:() => '<a class="icon-btn" href="billing/" aria-label="레슨비 정산"><i class="ph ph-receipt"></i></a><button type="button" class="icon-btn" data-add-lesson aria-label="레슨 일정 추가"><i class="ph ph-plus"></i></button>', render(r) {
  // #/lessons?tab=past (the 레슨 tab's 지난 레슨): that tab once on arriving; the taps here choose after that.
  const want = r?.query?.get('tab') || '';
  if (['upcoming', 'past', 'cancelled'].includes(want) && lessonTabFrom !== location.hash) { lessonTab = want; lessonTabFrom = location.hash; }
  const all = VZ.db.lessons, today = VZ.today();
  const groups = {
    upcoming:all.filter(l => VZ.lessonStatus(l) === 'scheduled').sort(VZ.lessonSort),
    past:all.filter(l => VZ.lessonStatus(l) === 'done').sort((a, b) => VZ.lessonSort(b, a)),
    cancelled:all.filter(l => VZ.lessonStatus(l) === 'cancelled').sort((a, b) => VZ.lessonSort(b, a))
  };
  const overdue = groups.upcoming.filter(l => l.date < today).length;
  const list = groups[lessonTab];
  return (VZ.lessonDeletion?.pendingButton() || '') + '<div class="seg lesson-tabs" style="margin-bottom:14px"><button type="button" data-lt="upcoming" aria-pressed="' + (lessonTab === 'upcoming') + '">예정 ' + groups.upcoming.length + '</button><button type="button" data-lt="past" aria-pressed="' + (lessonTab === 'past') + '">완료 ' + groups.past.length + '</button><button type="button" data-lt="cancelled" aria-pressed="' + (lessonTab === 'cancelled') + '">취소 ' + groups.cancelled.length + '</button></div>' +
    (lessonTab === 'upcoming' && overdue ? '<div style="margin-bottom:12px">' + VZ.overdueCard(5) + '</div>' : '') +
    (list.length ? '<div class="list">' + list.map(VZ.lessonRow).join('') + '</div>' : VZ.empty('calendar-blank', {upcoming:'예정된 레슨이 없어요.', past:'완료한 레슨이 없어요.', cancelled:'취소한 레슨이 없어요.'}[lessonTab], lessonTab === 'upcoming' ? '<button type="button" class="btn sm" data-add-lesson2>레슨 일정 추가</button>' : '')) +
    (VZ.lessonIssues?.listLink() || '');
}, mount(main) {
  document.querySelector('[data-add-lesson]').onclick = () => VZ.lessonSheet();
  main.querySelector('[data-add-lesson2]')?.addEventListener('click', () => VZ.lessonSheet());
  main.querySelectorAll('[data-lt]').forEach(b => b.onclick = () => { lessonTab = b.dataset.lt; VZ.render(); });
  VZ.billingImportLessons?.().catch(() => {});
  VZ.billingDecorateLessons?.(main);
}});

/* ---------- 레슨 상세 ---------- */
VZ.route('lesson', {title:'레슨', back:true, tab:'calendar',
  actions:r => VZ.db.lessons.some(l => l.id === r.params[0]) ? '<button type="button" class="icon-btn" data-edit-lesson aria-label="일정 수정"><i class="ph ph-pencil-simple"></i></button>' : '',
  render(r) {
    const l = VZ.db.lessons.find(x => x.id === r.params[0]);
    if (!l) return VZ.empty('calendar-x', '레슨을 찾을 수 없어요.', '<a class="btn sm" href="#/lessons">레슨 목록</a>');
    const st = VZ.lessonStatus(l), songIds = VZ.lessonSongIds(l);
    // 디렉션 is one section (owner 2026-12-10): the lesson's 디렉션 with their [지켰어요] (app/issues.js lessonSection), then
    // the 할 일 디렉션 and any row whose 디렉션 is not this lesson's own (so nothing is listed twice).
    const own = new Set((window.VzipIssueModel?.lessonPoints(VZ.db, l.id) || []).map(p => p.id));
    const tasks = VZ.db.assignments.filter(t => VZ.taskLessons(t).includes(l.id) && !(VZ.lessonIssues && t.pointId && own.has(t.pointId)));
    const statusActions = st === 'scheduled' ? '<div class="btn-row"><button type="button" class="btn" data-set="done"><i class="ph ph-check"></i>레슨 완료</button><button type="button" class="btn ghost" data-set="cancelled">' + (RP && RP.everyOf(l) ? (RP.everyOf(l) === 7 ? '이번 주 쉬기' : '이번엔 쉬기') : '레슨 취소') + '</button></div>' + '<p class="small muted" data-ld-complete-note hidden></p>'
      : '<button type="button" class="btn ghost block" data-set="scheduled">' + (st === 'done' ? '예정으로 되돌리기' : '취소 철회 (예정으로)') + '</button>';
    const perSong = songIds.some(id => l.songFeedback?.[id]);
    // One lesson screen (owner 2026-12-10): 레슨 정리 is this screen's 디렉션 part (app/lesson-day.js section) — the
    // songs with [악보 열기] in the head card, then 디렉션 before 피드백 (+ 한 줄 디렉션 is what a lesson is opened for).
    const LD = st !== 'cancelled' && VZ.lessonDay?.section ? VZ.lessonDay : null, songList = LD ? LD.songs(l) : '';
    const more = '<div class="lesson-dir-more" data-lesson-dir-more>' + (LD ? '' : '<button type="button" class="btn ghost sm" data-add-task><i class="ph ph-plus" aria-hidden="true"></i>할 일 디렉션</button>') + '<a class="btn ghost sm" href="#/lesson-ai/'+encodeURIComponent(l.id)+'"><i class="ph ph-sparkle" aria-hidden="true"></i>피드백에서 디렉션 찾기</a></div>';
    const directions = LD ? LD.section(l) + more
      : '<div data-lesson-issues></div>' + (tasks.length ? '<div class="list" data-lesson-tasks style="margin-top:10px">' + tasks.map(VZ.taskRow).join('') + '</div>' : VZ.lessonIssues ? '' : '<p class="small muted" style="margin:0 4px">이 레슨의 디렉션이 없어요.</p>') + more;
    return '<div class="card stack" style="margin-bottom:12px"><div class="row between"><strong style="font-size:19px">' + esc(VZ.dateLabel(l.date)) + '</strong>' + VZ.statusBadge(st) + '</div>' +
      '<div class="small muted" style="display:grid;gap:4px">' + [VZ.timeRange(l) && '<span><i class="ph ph-clock"></i> ' + esc(VZ.timeRange(l)) + '</span>', l.place && '<span><i class="ph ph-map-pin"></i> ' + esc(l.place) + '</span>', l.teacher && '<span><i class="ph ph-user"></i> ' + esc(l.teacher) + '</span>', songIds.length && !songList && '<span><i class="ph ph-music-note"></i> ' + songIds.map(id => '<a href="#/song/' + esc(id) + '">' + esc(VZ.songTitle(id) || '삭제된 곡') + '</a>').join(', ') + '</span>', RP && RP.ruleOf(VZ.db, l) && st === 'scheduled' && '<span data-lesson-repeat-line><i class="ph ph-repeat"></i> ' + esc(RP.repeatName(RP.ruleOf(VZ.db, l))) + ' 반복</span>', l.categoryLabel && '<span><i class="ph ph-tag"></i> ' + esc([l.categoryLabel, l.detail].filter(Boolean).join(' · ')) + '</span>'].filter(Boolean).join('') + '</div>' +
      songList +
      (l.prepMemo ? '<div class="small" style="white-space:pre-wrap;background:var(--surface-2);padding:10px 12px;border-radius:10px">준비: ' + esc(l.prepMemo) + '</div>' : '') +
      (st === 'scheduled' && VZ.lessonIssues ? '<a class="btn ghost block" href="#/lesson-prep/' + encodeURIComponent(l.id) + '" data-lesson-prep><i class="ph ph-list-checks"></i>레슨 준비</a>' : '') +
      statusActions + '<div data-billing-status></div></div>' +
      (st === 'cancelled' ? '' : directions +
      '<h2 class="sec">피드백' + (l.feedback || l.memo || perSong ? ' <button type="button" data-fb>수정</button>' : '') + '</h2>' +
      (l.feedback || l.memo || perSong ? '<div class="card stack">' + (l.feedback ? '<div style="white-space:pre-wrap">' + esc(l.feedback) + '</div>' : '') + songIds.filter(id => l.songFeedback?.[id]).map(id => '<div><div class="small" style="font-weight:700;color:var(--accent)">' + esc(VZ.songTitle(id)) + '</div><div style="white-space:pre-wrap">' + esc(l.songFeedback[id]) + '</div></div>').join('') + (l.memo ? '<div class="small muted" style="white-space:pre-wrap">메모: ' + esc(l.memo) + '</div>' : '') + '</div>'
        : '<div class="empty compact"><span class="muted">' + (st === 'done' ? '선생님 피드백을 기록해 두세요.' : '레슨 후 피드백을 기록할 수 있어요.') + '</span><button type="button" class="btn sm secondary" data-fb data-fb2>작성</button></div>') +
      '<h2 class="sec">녹음 <span class="row" style="gap:12px"><button type="button" data-link-media>기존 녹음 연결</button><a href="#/record?lesson=' + esc(l.id) + (songIds[0] ? '&song=' + esc(songIds[0]) : '') + '">+ 녹음</a></span></h2><div data-recs></div>') +
      '<button type="button" class="btn ghost block" data-del-lesson style="margin-top:24px;color:var(--danger)"><i class="ph ph-trash"></i>레슨 삭제</button>';
  },
  async mount(main, r) {
    const id = r.params[0], l = VZ.db.lessons.find(x => x.id === id); if (!l) return;
    document.querySelector('[data-edit-lesson]').onclick = () => VZ.lessonSheet({lesson:l});
    main.querySelectorAll('[data-set]').forEach(b => b.onclick = async () => {
      const to = b.dataset.set;
      // 레슨 완료 can deduct a 레슨권: the same question as everywhere else, before anything is saved.
      if (to === 'done') { b.disabled = true; try { if (!await askFee(id)) return; } finally { if (b.isConnected) b.disabled = false; } }
      // 예정으로 되돌리기 · 레슨 취소 on a lesson whose 레슨권 was deducted: one question — the deduction too? (Before
      // 2026-12-11 the lesson went back to 예정 and the deduction stayed, unasked.) Only 레슨비 정산 changes the ledger.
      // Asked only when leaving 완료 (a deduction belongs to a finished lesson): 취소 ↔ 예정 stays one plain tap.
      let undo = '', kept = false;
      if (to !== 'done' && VZ.db.lessons.find(y => y.id === id)?.status === 'done') {
        b.disabled = true;
        try {
          const doc = await VZ.billingLedger?.().catch(() => null), fee = doc ? VZ.billingStatusOf(doc, VZ.db.lessons.find(y => y.id === id)) : null;
          if (fee?.kind === 'deducted') {
            if (await VZ.confirm('레슨비 차감', '이 레슨은 레슨비 정산에서 레슨권 ' + (Number(fee.deduction.units) || 0) / 100 + '회가 차감돼 있어요.\n차감도 취소할까요?', {ok:'차감도 취소', cancel:'차감은 그대로'})) undo = fee.deduction.id; else kept = true;
          }
        } finally { if (b.isConnected) b.disabled = false; }
      }
      let made = null;
      const cur = VZ.db.lessons.find(y => y.id === id), hasFb = !!(cur && (cur.feedback?.trim() || cur.memo?.trim() || VZ.lessonSongIds(cur).some(s => cur.songFeedback?.[s]?.trim())));
      if (!VZ.change(d => { const x = d.lessons.find(y => y.id === id); x.status = to; if (to === 'done') x.completedAt = Date.now(); if (to !== 'scheduled') made = repeatNext(d, id); })) return;
      VZ.toast({done:'레슨을 완료로 표시했어요.' + (hasFb ? '' : ' 피드백을 남겨 보세요.'), cancelled:'레슨을 취소로 표시했어요.', scheduled:'예정으로 되돌렸어요.'}[to] + (kept ? ' 레슨비 차감은 그대로 뒀어요.' : '') + nextSaid(made));
      if (undo) { const r = await VZ.billingLessonAction('void', undo); VZ.toast(r.message, r.ok ? undefined : 'error'); }
    });
    VZ.billingLessonCard?.(main.querySelector('[data-billing-status]'), l);
    main.querySelectorAll('[data-fb],[data-fb2]').forEach(b => b.onclick = () => feedbackSheet(l));
    VZ.scorePoints?.lessonEntry(main, l); // 마디별 지적으로 적기 (app/score-points.js)
    VZ.lessonIssues?.lessonSection(main.querySelector('[data-lesson-issues]'), l); // only without app/lesson-day.js
    VZ.lessonDay?.mount?.(main, l); // the 디렉션 part and 악보 열기 (app/lesson-day.js)
    const feeNote = main.querySelector('[data-ld-complete-note]');
    if (feeNote) VZ.billingAutoPreview?.(l).then(fee => { if (fee && feeNote.isConnected) { feeNote.textContent = '완료로 기록할 때 레슨권 ' + fee.text + ' 차감을 먼저 물어봐요.'; feeNote.hidden = false; } }).catch(() => {});
    main.querySelector('[data-add-task]')?.addEventListener('click', () => VZ.taskSheet({lessonId:id, songId:VZ.lessonSongIds(l)[0] || ''}));
    main.querySelector('[data-del-lesson]').onclick = () => VZ.lessonDeletion.open(id);
    const query=new URLSearchParams(location.hash.split('?')[1]||''),deductionId=query.get('settlementDelete');
    if(deductionId){
      const expectedVersion=Number(query.get('version'));
      history.replaceState(null,'',location.pathname+location.search+'#/lesson/'+encodeURIComponent(id));
      if(Number.isSafeInteger(expectedVersion)&&expectedVersion>0)
        void VZ.lessonDeletion.open(id,{deductionId,expectedVersion,returnTo:'billing'});
      else VZ.toast('정산 삭제 대상을 다시 확인해 주세요.','error');
    }
    const host = main.querySelector('[data-recs]'); if (!host) return;
    const recs = l.recordings || [];
    main.querySelector('[data-link-media]').onclick = () => linkMediaSheet(l);
    if (!recs.length) { host.innerHTML = '<p class="small muted" style="margin:0 4px">연결된 녹음이 없어요.</p>'; return; }
    host.innerHTML = '' + (VZ.loadingRows?.() ?? '<p class="muted" role="status">불러오는 중…</p>') + '';
    const media = await M.list().catch(() => []);
    if (!host.isConnected) return;
    const items = recs.map(x => media.find(m => m.id === x.id)).filter(Boolean);
    host.innerHTML = '<div class="list">' + recs.map(x => { const m = media.find(y => y.id === x.id); return m ? VZ.mediaRow(m).replace('<div class="media-open"', (x.note ? '<p class="small muted" style="margin:-6px 16px 10px 68px;white-space:pre-wrap">' + esc(x.note) + '</p>' : '') + '<div class="media-open"') : '<div class="item small muted">찾을 수 없는 녹음 (삭제됐거나 다른 기기에만 있어요)</div>'; }).join('') + '</div>';
    VZ.wireMedia(host.firstChild, items);
    VZ.issueTakes?.lessonRecs(host.firstChild, l, media); // the 디렉션 chips and 디렉션에 붙이기 (app/issue-takes.js)
    // 선생님 평가 남기기: two takes of a song heard and judged by the teacher (app/listen-verdict.js).
    VZ.listenLesson?.(host, l, media);
  }});
function feedbackSheet(l) {
  const songIds = VZ.lessonSongIds(l);
  let draft = null;
  VZ.sheet({title:'레슨 피드백', onClose:() => draft?.discard(), body:'<form id="fb-form"><label class="field"><span>전체 피드백</span><textarea name="feedback" rows="5" maxlength="10000" placeholder="선생님이 말씀하신 내용">' + esc(l.feedback || '') + '</textarea></label>' +
    songIds.map(id => '<label class="field"><span>' + esc(VZ.songTitle(id) || '곡') + ' 피드백</span><textarea name="song_' + esc(id) + '" rows="3" maxlength="5000" style="min-height:72px">' + esc(l.songFeedback?.[id] || '') + '</textarea></label>').join('') +
    '<label class="field"><span>내 메모</span><textarea name="memo" rows="3" maxlength="5000" style="min-height:72px">' + esc(l.memo || '') + '</textarea></label>' +
    (VZ.lessonStatus(l) === 'scheduled' && l.date <= VZ.today() ? '<label class="item" style="padding:0 0 8px"><input type="checkbox" name="complete" style="width:22px;height:22px;accent-color:var(--accent)"><span class="item-main">레슨 완료로 표시</span></label><p class="small muted" data-complete-note hidden style="margin:0 0 8px"></p>' : '') + '</form>',
    foot:'<button type="submit" form="fb-form" class="btn block">피드백 저장</button>',
    onMount:(el, close) => {
      const form = el.querySelector('form');
      // 05-A: typing is kept on this device until saved (closing, reload or the app being killed loses nothing).
      draft = VZ.fieldDraft?.wire(form, 'lesson:' + l.id + ':feedback', [{name:'feedback', saved:l.feedback || ''}, {name:'memo', saved:l.memo || ''},
        ...songIds.map(id => ({name:'song_' + id, saved:l.songFeedback?.[id] || ''}))]);
      // Saving feedback does not complete the lesson unless the box is ticked; ticking it says what completing deducts.
      const box = form.complete, note = el.querySelector('[data-complete-note]');
      if (box) {
        let fee = null;
        const show = () => { note.hidden = !(box.checked && fee); };
        box.onchange = show;
        VZ.billingAutoPreview?.(l).then(p => { if (!p) return; fee = p; note.textContent = '완료로 저장하면 레슨비 정산에서 레슨권 ' + p.text + '가 차감돼요.'; show(); }).catch(() => {});
      }
      form.onsubmit = e => {
        e.preventDefault();
        let made = null;
        const ok = VZ.change(d => {
          const x = d.lessons.find(y => y.id === l.id); if (!x) return;
          x.feedback = form.feedback.value; x.memo = form.memo.value;
          const sf = {...(x.songFeedback || {})};
          songIds.forEach(id => { const v = form.elements['song_' + id].value; if (v.trim()) sf[id] = v; else delete sf[id]; });
          x.songFeedback = sf;
          if (form.complete?.checked) { x.status = 'done'; x.completedAt = Date.now(); made = repeatNext(d, l.id); }
        });
        if (ok) { draft?.clear(); close(); VZ.toast('피드백을 저장했어요.' + nextSaid(made)); }
      };
    }});
}
/** 레슨 녹음 추천 (app/lesson-rec-match-model.js): recordings made in this lesson's time (trusted times only) and
 * same-day recordings without a trusted time. Reads only; nothing is linked until 연결 저장. */
const recMatches = (l, media) => window.VzipLessonRecMatch && l ? window.VzipLessonRecMatch.match(l, media, {lessons:VZ.db.lessons, dateOf:M.dateOf,
  deleted:VZ.db.deleted?.media || [], zone:window.VzipLocalDay?.zone?.()}) : {inTime:[], sameDay:[]};
/** For other screens (e.g. 레슨 정리): the suggestions for a lesson (object or id), {inTime:[{id, at, why}], sameDay:[{id, why}]}. */
VZ.lessonRecMatches = async lesson => {
  const l = typeof lesson === 'string' ? VZ.db.lessons.find(x => x.id === lesson) : lesson;
  return recMatches(l, await M.list().catch(() => []));
};
/** 레슨 정리's "이 레슨 시간에 녹음한 게 n개 있어요 · 연결" opens this same sheet (lesson object or id). */
VZ.linkMediaSheet = lesson => { const l = typeof lesson === 'string' ? VZ.db.lessons.find(x => x.id === lesson) : lesson; if (l) return linkMediaSheet(l); };
async function linkMediaSheet(l) {
  const media = await M.list().catch(() => []);
  const linked = new Set((l.recordings || []).map(x => x.id));
  const songIds = VZ.lessonSongIds(l);
  // Suggestions first (레슨 시간에 녹음한 것, then 같은 날 녹음), nothing ticked; the usual list follows without them.
  const byId = new Map(media.map(m => [m.id, m])), sug = recMatches(l, media);
  const inTime = sug.inTime.filter(s => byId.has(s.id)), sameDay = sug.sameDay.filter(s => byId.has(s.id));
  const above = new Set([...inTime, ...sameDay].map(s => s.id));
  const sorted = [...media].filter(m => !above.has(m.id)).sort((a, b) => {
    const near = m => Math.abs(VZ.daysBetween(l.date, M.dateOf(m) || '1970-01-01')) - (songIds.includes(m.songId) ? 3 : 0);
    return near(a) - near(b);
  }).slice(0, 60);
  const row = (m, why) => '<label class="item"><input type="checkbox" value="' + esc(m.id) + '"' + (linked.has(m.id) ? ' checked' : '') + ' style="width:22px;height:22px;accent-color:var(--accent)"><span class="item-main"><span class="item-title">' + esc(M.label(m)) + '</span><span class="item-sub">' + esc(VZ.dateLabel(M.dateOf(m)) + ' · ' + (VZ.songTitle(m.songId) || '곡 미지정')) + '</span>' +
    (why ? '<span class="item-sub" data-rec-why style="white-space:normal;color:var(--accent)">' + esc(why) + '</span>' : '') + '</span></label>';
  const head = (text, first) => '<h3 class="vz-section-label" style="margin:' + (first ? '0' : '18px') + ' 4px 8px">' + text + '</h3>';
  const top = (inTime.length ? head('레슨 시간에 녹음한 것', true) + '<div class="list" data-rec-in-time>' + inTime.map(s => row(byId.get(s.id), s.why)).join('') + '</div>' +
      '<button type="button" class="btn secondary block" data-rec-pick-all style="margin-top:10px">추천 ' + inTime.length + '개 모두 고르기</button>' : '') +
    (sameDay.length ? head('같은 날 녹음 (시각 모름)', !inTime.length) + '<div class="list" data-rec-same-day>' + sameDay.map(s => row(byId.get(s.id), s.why)).join('') + '</div>' : '');
  const any = sorted.length || above.size;
  VZ.sheet({title:'녹음 연결', body:any ? top + (sorted.length ? (top ? head('다른 녹음') : '') + '<p class="small muted" style="margin-top:0">레슨 날짜와 가까운 녹음부터 보여요.</p><div class="list" data-rec-other>' + sorted.map(m => row(m)).join('') + '</div>' : '') : VZ.empty('waveform', '아직 녹음이 없어요.'),
    foot:any ? '<button type="button" class="btn block" data-save>연결 저장</button>' : '',
    onMount:(el, close) => {
      el.querySelector('[data-rec-pick-all]')?.addEventListener('click', () => {
        el.querySelectorAll('[data-rec-in-time] input[type=checkbox]').forEach(i => { i.checked = true; });
      });
      el.parentNode.querySelector('[data-save]')?.addEventListener('click', () => {
        const ids = [...el.querySelectorAll('input:checked')].map(i => i.value);
        const ok = VZ.change(d => {
          const x = d.lessons.find(y => y.id === l.id); if (!x) return;
          const notes = new Map((x.recordings || []).map(r => [r.id, r.note || '']));
          // Keep links to files not shown in this list (e.g. other device only).
          const shown = new Set([...sorted.map(m => m.id), ...above]);
          x.recordings = [...(x.recordings || []).filter(r => !shown.has(r.id)), ...ids.map(id => ({id, note:notes.get(id) || ''}))];
        });
        if (ok) { close(); VZ.toast('녹음 연결을 저장했어요.'); }
      });
    }});
}

/* ---------- 캘린더 (기록 탭, rec1 2026-11-27) ----------
 * Header: 기록 · 📊 (this month's practice summary, folded) · + 직접 적기 (the 기록 추가 menu).
 * A row of ways in (레슨 · 숙제 · 연습 기록 · 나의 공연), then a WEEK strip (‹ 11월 첫째 주 ›) that opens to the month
 * (한 달 보기). A ring around a day = its practice time against the daily target; a dot = a lesson or a stage.
 * The chosen day: its title, one gray summary line, and ONE card with the day's records grouped 레슨 · 무대 · 연습 ·
 * 따로 남긴 녹음. Every action is one that existed here before (open/edit/delete a record, play a recording and its ⋯
 * menu, link a recording, choose its song, add a record): this screen only reads and calls them. */
const W = window.VzipRecordWeek;
let calMonth = null, calDay = null, calSetOn = null, calPicked = false, calView = 'week', calSummaryOpen = false;
const rtIcon = {
  lesson:'<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/></svg>',
  stage:'<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/></svg>',
  mic:'<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>',
  play:'<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg>',
  star:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.5c.6 5.4 3.1 9.9 10.5 10.5-7.4.6-9.9 5.1-10.5 10.5C11.4 17.1 8.9 12.6 1.5 12 8.9 11.4 11.4 6.9 12 1.5z" fill="currentColor"/></svg>'
};
const RING_C = 2 * Math.PI * 16.3;
// 성장 › 달력 (레슨 탭, 2026-12-06: 기록 left the dock): the same calendar under the 성장 tabs; its own buttons stay.
VZ.route('calendar', {title:'성장', tab:'growth', noSettings:true,
  actions:() => '<button type="button" class="rt-head-btn rt-chart" data-cal-chart aria-label="이번 달 연습 요약" aria-expanded="' + calSummaryOpen + '" aria-controls="vz-cal-summary"><i class="ph ph-chart-bar" aria-hidden="true"></i></button>' +
    '<button type="button" class="rt-head-btn rt-add" data-add aria-label="기록 추가"><i class="ph ph-plus" aria-hidden="true"></i><span>직접 적기</span></button>',
  render(route) {
  const today = VZ.today();
  const requested=route?.query?.get('date'),date=VZ.parseYmd(requested);
  // The day kept from an earlier date (e.g. the app stayed open past midnight) gives way to today, unless a day was picked in this visit.
  if (calSetOn !== today && !calPicked) { calDay = today; calMonth = today.slice(0, 7); }
  calSetOn = today;
  if(date&&VZ.ymd(date)===requested){calDay=requested;calMonth=requested.slice(0,7);}
  // 기록 holds lessons, homework, practices and performances (V4 IA): one small row of ways in.
  const links = '<nav class="vz-record-links rt-links" aria-label="기록 바로가기">' + [['lessons', 'pencil-simple', '레슨'], ['homework', 'check', '디렉션'], ['practices', 'timer', '연습 기록'], ['performances', 'music-notes', '나의 공연']]
    .map(([route, icon, label]) => '<a href="#/' + route + '"><i class="ph ph-' + icon + '" aria-hidden="true"></i><span>' + label + '</span></a>').join('') + '</nav>';
  return (VZ.growthTabs ? VZ.growthTabs('calendar') : '') + links + '<div class="rt-summary" id="vz-cal-summary" data-calendar-summary' + (calSummaryOpen ? '' : ' hidden') + '></div>' +
    '<section class="card vz-calendar-month rt-cal" aria-label="달력"><div class="rt-cal-head"><button type="button" class="rt-cal-mv" data-mv="-1"><i class="ph ph-caret-left" aria-hidden="true"></i></button><strong data-title aria-live="polite"></strong><button type="button" class="rt-cal-mv" data-mv="1"><i class="ph ph-caret-right" aria-hidden="true"></i></button></div>' +
    '<div class="rt-grid" data-grid></div><div class="rt-cal-foot"><button type="button" class="rt-cal-link" data-today>오늘</button><button type="button" class="rt-cal-link rt-cal-view" data-cal-view aria-expanded="false"><span></span><i class="ph ph-caret-down" aria-hidden="true"></i></button></div></section><div class="rt-day" data-day></div>';
}, leave() { calPicked = false; }, async mount(main) {
  const grid = main.querySelector('[data-grid]'), dayHost = main.querySelector('[data-day]'), summaryHost = main.querySelector('[data-calendar-summary]');
  const top = document.getElementById('top'), chart = top?.querySelector('[data-cal-chart]');
  let media = M.cached();
  const byDay = () => {
    const map = new Map(), add = (d, k, x) => { if (!d) return; if (!map.has(d)) map.set(d, {l:[], p:[], rl:[], rp:[], rs:[], ps:[]}); map.get(d)[k].push(x); };
    // Registered productions (나의 공연) stand on their session days, or their run when no session is entered.
    for (const [d, list] of perfDays()) list.forEach(p => add(d, 'ps', p));
    VZ.db.lessons.forEach(l => add(l.date, 'l', l));
    // live(practices): one row per id (a record saved twice shows and counts once) and no deleted rows — the day's
    // ring and total are the same minutes 오늘 and 성장 add up (app/practice-time-model.js).
    window.VzipPracticeTime.live(VZ.db).forEach(p => add(p.date, 'p', p));
    // Only recordings that are not inside a lesson/practice record stand on their own day (as lesson or practice recordings).
    media.forEach(m => { const o = M.owner(m); if (!o.lesson && !o.practice) add(M.dateOf(m), {performance:'rs', lesson:'rl'}[M.occasion(m)] || 'rp', m); });
    return map;
  };
  const perfDays = () => {
    const out = new Map(); if (!VZ.repertoire?.showsOn) return out;
    const [y, m] = calMonth.split('-').map(Number);
    for (let i = -7; i < 45; i++) { const k = VZ.ymd(new Date(y, m - 1, 1 + i)), list = VZ.repertoire.showsOn(k); if (list.length) out.set(k, list); }
    if (!out.has(calDay)) { const list = VZ.repertoire.showsOn(calDay); if (list.length) out.set(calDay, list); }
    return out;
  };
  const target = () => Number(VZ.dailyTargetMinutes?.() ?? VZ.db.settings?.dailyTargetMinutes ?? 30);
  const thisYear = new Date().getFullYear();
  /** One day of the strip or the month: a ring for practice (time against the daily target), a dot for a lesson or stage. */
  const dayButton = (key, e, {out = false} = {}) => {
    const d = VZ.parseYmd(key), today = VZ.today(), selected = key === calDay;
    const lessons = (e?.l || []).filter(l => VZ.lessonStatus(l) !== 'cancelled').length + (e?.rl.length || 0), stages = (e?.ps.length || 0) + (e?.rs.length || 0);
    // The ring marks a practice day (D2: a session of at least 1 minute) or takes waiting on their own; a day with only a
    // 30-second 보이스 체크 has no ring — its record is still in the day below.
    const practices = (e?.p || []).filter(p => !VZ.practiceHidden?.(p)), practiced = practices.filter(window.VzipPracticeTime.counts).length + (e?.rp.length || 0);
    const minutes = practices.reduce((n, p) => n + (VZ.practiceMinutes(p) || 0), 0), ratio = W.ring(minutes, target());
    const has = [lessons ? 'lesson' : '', stages ? 'stage' : '', practiced ? 'practice' : ''].filter(Boolean);
    const label = [VZ.dateLabel(key), lessons ? '레슨' : '', stages ? '무대' : '', practiced ? '연습' + (minutes > 0 ? ' ' + W.duration(minutes) : '') : '', key === today ? '오늘' : ''].filter(Boolean).join(', ');
    const ring = practiced && !selected ? '<svg class="rt-ring" viewBox="0 0 38 38" aria-hidden="true"><circle cx="19" cy="19" r="16.3" class="rt-ring-track"/><circle cx="19" cy="19" r="16.3" class="rt-ring-bar" stroke-dasharray="' + RING_C.toFixed(1) + '" stroke-dashoffset="' + (RING_C * (1 - ratio)).toFixed(1) + '" transform="rotate(-90 19 19)"/></svg>' : '';
    const stars = selected ? '<span class="rt-tw" style="left:28px;top:-6px;width:8px;height:8px;animation-duration:2.4s">' + rtIcon.star + '</span><span class="rt-tw" style="left:-6px;top:22px;width:6px;height:6px;animation-delay:1s;animation-duration:2.2s">' + rtIcon.star + '</span><span class="rt-tw" style="left:31px;top:30px;width:5px;height:5px;animation-delay:1.7s;animation-duration:2.6s">' + rtIcon.star + '</span>' : '';
    return '<button type="button" class="rt-dayb' + (out ? ' out' : '') + (key === today ? ' today' : '') + (practiced ? ' has-ring' : '') + (has.length ? ' has-any' : '') + '" data-d="' + key + '" data-has="' + has.join(' ') + '" aria-pressed="' + selected + '"' + (key === today ? ' aria-current="date"' : '') + ' aria-label="' + esc(label) + '"><span class="rt-circle">' + ring + '<b>' + d.getDate() + '</b>' + stars + '</span><i class="rt-dot' + (lessons || stages ? ' on' : '') + '" aria-hidden="true"></i></button>';
  };
  const drawGrid = map => {
    const month = calView === 'month';
    main.querySelector('.rt-cal').dataset.view = calView;
    main.querySelector('[data-title]').textContent = month ? calMonth.replace(/^(\d+)-0?(\d+)$/, '$1년 $2월') : W.weekLabel(calDay, thisYear);
    main.querySelectorAll('[data-mv]').forEach(b => b.setAttribute('aria-label', (b.dataset.mv === '-1' ? '이전 ' : '다음 ') + (month ? '달' : '주')));
    const view = main.querySelector('[data-cal-view]');
    view.setAttribute('aria-expanded', String(month)); view.querySelector('span').textContent = month ? '한 주 보기' : '한 달 보기';
    // 오늘 only when today is not already the chosen day in view.
    main.querySelector('[data-today]').hidden = calDay === VZ.today();
    // Weeks run Monday–Sunday, in the strip and in the month (D2: the same week as 오늘 and 성장).
    let html = '<div class="rt-dows" aria-hidden="true">' + W.WEEK_DOW.split('').map(d => '<span>' + d + '</span>').join('') + '</div><div class="rt-days">';
    if (month) { for (const key of W.monthDays(calMonth)) html += dayButton(key, map.get(key), {out:key.slice(0, 7) !== calMonth}); }
    else for (const key of W.weekDays(calDay)) html += dayButton(key, map.get(key));
    grid.innerHTML = html + '</div>';
  };
  const chip = (inner, attrs = '') => '<button type="button" class="rt-chip"' + attrs + '>' + inner + '</button>';
  /** A recording as a ▶ chip; tapping opens the same player (and its ⋯ menu) under the chips. */
  const mediaChip = (m, label) => '<div class="rt-media" data-media="' + esc(m.id) + '">' + chip(rtIcon.play + '<span>' + esc(label) + '</span>', ' data-toggle aria-expanded="false" aria-label="' + esc(M.label(m)) + ' 듣기"') + '<div class="media-open rt-player" hidden></div></div>';
  const chips = list => list.length ? '<div class="rt-chips">' + list.join('') + '</div>' : '';
  const section = (key, label, total, body) => body ? '<section class="rt-sec" data-section="' + key + '"><h3 class="rt-sec-head"><span>' + label + '</span>' + (total ? '<span class="rt-sec-total">' + esc(total) + '</span>' : '') + '</h3>' + body + '</section>' : '';
  const top2 = (title, right) => '<span class="rt-top"><span class="rt-title">' + esc(title) + '</span>' + (right ? '<span class="rt-right">' + esc(right) + '</span>' : '') + '</span>';
  const sub = text => text ? '<span class="rt-sub">' + esc(text) + '</span>' : '';
  const vcTags = Object.fromEntries(window.VzipVoiceCheckModel?.TAGS || [['tired', '피곤'], ['hoarse', '쉰 소리'], ['good', '좋음']]);
  const drawDay = map => {
    const e = map.get(calDay) || {l:[], p:[], rl:[], rp:[], rs:[], ps:[]}, all = new Map(media.map(m => [m.id, m])), wired = [], shownIds = new Set();
    const files = ids => ids.map(id => all.get(id)).filter(Boolean).filter(m => !shownIds.has(m.id) && shownIds.add(m.id));
    const use = list => { wired.push(...list); return list; };
    /* 레슨 */
    const gone = new Set(VZ.db.deleted?.assignments || []);
    const lessons = e.l.sort(VZ.lessonSort), activeLessons = lessons.filter(l => VZ.lessonStatus(l) !== 'cancelled');
    const lessonItem = l => {
      const st = VZ.lessonStatus(l), songs = VZ.lessonSongIds(l).map(VZ.songTitle).filter(Boolean).join(', '), mins = W.lessonMinutes(l);
      const line = [VZ.timeRange(l) ? l.startTime : '시간 미정', songs || VZ.MISSING.song, st === 'done' ? '' : VZ.statusLabel[st]].filter(Boolean).join(' · ');
      const note = (l.feedback || '').trim().split('\n')[0] || lessonFeedbackLabel(l);
      const recs = use(files((l.recordings || []).map(r => r.id))), work = (VZ.db.assignments || []).filter(t => t && !gone.has(t.id) && VZ.taskLessons(t).includes(l.id)).length;
      return '<div class="rt-item rt-big" data-kind="lesson" data-status="' + esc(st) + '"><span class="rt-badge">' + rtIcon.lesson + '</span><div class="rt-body"><a class="rt-main" href="#/lesson/' + esc(l.id) + '">' + top2([l.teacher, l.place].filter(Boolean).join(' · ') || '레슨', mins ? VZ.minutes(mins) : '') + sub(line) + '<span class="rt-note">' + esc(note.slice(0, 80)) + '</span></a>' +
        chips([...recs.map((m, i) => mediaChip(m, '레슨 녹음' + (recs.length > 1 ? ' ' + (i + 1) : ''))), ...(work ? ['<a class="rt-chip" href="#/homework">디렉션 ' + work + '</a>'] : [])]) + '</div></div>';
    };
    const looseItem = (m, kind, line, extra = []) => '<div class="rt-item rt-rec" data-kind="' + kind + '" data-media="' + esc(m.id) + '"><span class="rt-mic">' + rtIcon.mic + '</span><div class="rt-body">' + top2(M.label(m), m.durationSeconds ? VZ.clock(m.durationSeconds) : '') + sub(line) +
      '<div class="rt-chips">' + chip(rtIcon.play + '<span>듣기</span>', ' data-toggle aria-expanded="false" aria-label="' + esc(M.label(m)) + ' 듣기"') + extra.join('') + '</div><div class="media-open rt-player" hidden></div></div></div>';
    const looseLessons = use(e.rl.filter(m => !shownIds.has(m.id)));
    const lessonHtml = lessons.map(lessonItem).join('') + looseLessons.map(m => looseItem(m, 'lesson', '레슨 녹음 · 레슨 기록에 아직 안 묶임', activeLessons.length === 1 ? [chip('레슨에 묶기', ' data-rt-lesson="' + esc(activeLessons[0].id) + '"')] : [])).join('');
    /* 무대 */
    const stageItem = p => {
      const s = (p.sessions || []).find(x => x.date === calDay);
      return '<div class="rt-item rt-big" data-kind="stage"><span class="rt-badge">' + rtIcon.stage + '</span><div class="rt-body"><a class="rt-main" href="#/show/' + esc(p.id) + '">' + top2(p.title || '공연', s?.time || '') + sub([s?.number, p.role ? '배역 ' + p.role : '', p.venue].filter(Boolean).join(' · ') || '나의 공연') + '</a></div></div>';
    };
    const stageFiles = use(e.rs.filter(m => !shownIds.has(m.id)));
    const stageHtml = e.ps.map(stageItem).join('') + stageFiles.map(m => looseItem(m, 'stage', '공연 녹음·영상')).join('');
    /* 연습 */
    // A song's recording with no record of its own goes under that day's record of the same song (owner, 2026-11-23:
    // "얘네 왜 the river에 안 들어가?" — time typed for the song wins, so its takes made no record of their own). Display only:
    // nothing is written; the record's time stays what it was.
    const shownPractices = e.p.filter(p => !VZ.practiceHidden?.(p)), sameSong = new Map(), looseRp = [];
    for (const m of e.rp) {
      const p = m.songId && shownPractices.find(x => x.songId === m.songId && x.practiceMode !== 'training');
      if (p) { if (!sameSong.has(p.id)) sameSong.set(p.id, []); sameSong.get(p.id).push(m.id); } else looseRp.push(m);
    }
    const practiceSub = p => {
      const src = VZ.practiceSource(p), vc = p.voiceCheck;
      if (vc) return [Number.isInteger(vc.selfRating) ? '목 상태 ' + vc.selfRating : '', ...(vc.tags || []).map(t => vcTags[t] || '')].filter(Boolean).join(' · ') || '30초 체크';
      return [p.practiceMode === 'training' ? src.label || '보컬 트레이닝' : VZ.songTitle(p.songId) ? '곡 연습' : src.label, p.practiceTimeSource === 'recording' ? '녹음으로 셈' : '', p.mergedInto && !(VZ.practiceMinutes(p) > 0) ? '합친 기록' : '', p.rating ? '★' + p.rating : '', src.memo ? src.memo.slice(0, 40) : ''].filter(Boolean).join(' · ');
    };
    const coach = p => Array.isArray(p.dailySet?.items) && p.dailySet.items.some(x => x && typeof x.aiCoach === 'string' && x.aiCoach.trim());
    const practiceItem = p => {
      const recs = use(files([...(p.mediaIds || []), ...(sameSong.get(p.id) || [])]));
      return '<div class="rt-item rt-line" data-kind="practice"><span class="rt-node" aria-hidden="true"></span><div class="rt-body"><button type="button" class="rt-main" data-practice="' + esc(p.id) + '">' + top2(p.voiceCheck ? '보이스 체크' : VZ.practiceTitle(p), p.practiceTimeSource === 'unconfirmed' ? '시간 미입력' : W.duration(VZ.practiceMinutes(p))) + sub(practiceSub(p)) + '</button>' +
        chips([...recs.map(m => mediaChip(m, '녹음' + (m.durationSeconds ? ' ' + VZ.clock(m.durationSeconds) : ''))), ...(coach(p) ? [chip('AI 코멘트', ' data-practice="' + esc(p.id) + '"')] : [])]) + '</div></div>';
    };
    // 오늘의 목표 of that day with no practice row of their own (a ticked goal's time is in its row, shown above): 계획.
    const goneGoals = new Set(VZ.db.deleted?.dailyGoals || []), seenGoal = new Set();
    const goals = (VZ.db.dailyGoals || []).filter(g => g && g.date === calDay && !goneGoals.has(g.id) && String(g.title || '').trim() && !shownPractices.some(p => p.id === 'goal:' + g.id))
      .filter(g => { const k = String(g.title).trim(); if (seenGoal.has(k)) return false; seenGoal.add(k); return true; });
    // A goal's linked recordings (녹음 자동으로 묶기 · 지난 녹음 묶기) stand under it, not under 따로 남긴 녹음.
    const goalItem = g => { const recs = use(files((g.performance?.mediaIds || []).map(String)));
      return '<div class="rt-item rt-line is-plan" data-kind="goal"><span class="rt-node" aria-hidden="true"></span><div class="rt-body"><div class="rt-main">' + top2(g.title, g.completed === true ? '완료' : '') + sub('계획') + '</div>' +
        chips(recs.map(m => mediaChip(m, '녹음' + (m.durationSeconds ? ' ' + VZ.clock(m.durationSeconds) : '')))) + '</div></div>'; };
    const practiceMinutes = shownPractices.reduce((n, p) => n + (VZ.practiceMinutes(p) || 0), 0);
    const practiceHtml = shownPractices.map(practiceItem).join('') + goals.map(goalItem).join('');
    /* 따로 남긴 녹음 */
    const loose = use(looseRp.filter(m => !shownIds.has(m.id)));
    const looseHtml = loose.map(m => {
      const song = VZ.songTitle(m.songId), at = m.created ? new Date(m.created) : null;
      const line = song ? M.recordingTypeName(M.recordingCategory(m)) + ' · 연습 기록에 아직 안 묶임' : at && !isNaN(at) && VZ.ymd(at) === calDay ? String(at.getHours()).padStart(2, '0') + ':' + String(at.getMinutes()).padStart(2, '0') + '에 남김' : M.recordingTypeName?.(M.recordingCategory(m)) || '녹음';
      const extra = song ? [chip('연습에 묶기', ' data-rt-practice')] : M.songSearchEligible?.(m) ? [chip('곡 고르기', ' data-rt-song')] : [];
      return looseItem(m, 'loose', line, extra);
    }).join('');
    const recordings = wired.length;
    const sumLine = W.summary({lessons:activeLessons.length, stages:e.ps.length, voiceCheck:shownPractices.some(p => p.voiceCheck), practices:shownPractices.length, practiceMinutes, recordings});
    const body = section('lesson', '레슨', '', lessonHtml) + section('stage', '무대', '', stageHtml) + section('practice', '연습', practiceMinutes > 0 ? W.duration(practiceMinutes) : '', practiceHtml) + section('loose', '따로 남긴 녹음', loose.length ? String(loose.length) : '', looseHtml);
    // 지난 녹음 묶기 (app/past-link.js): a past day with takes that can join its records — the way in, under its card.
    const linkable = body && calDay < VZ.today() ? VZ.pastLink?.countOn(media, calDay) || 0 : 0;
    const pastLink = linkable ? '<a class="rt-pastlink" href="#/past-link?day=' + esc(calDay) + '" data-rt-pastlink><span>이 날 녹음 ' + linkable + '개를 기록에 묶을 수 있어요</span><i class="ph ph-caret-right" aria-hidden="true"></i></a>' : '';
    dayHost.innerHTML = '<div class="vz-calendar-day-head rt-day-head"><h2>' + esc(W.dayTitle(calDay, thisYear)) + '</h2>' + (sumLine ? '<p class="rt-day-sum" data-day-summary>' + esc(sumLine) + '</p>' : '') + (calDay <= VZ.today() ? '<a class="rt-day-open" href="#/plan/day/' + esc(calDay) + '" data-day-open>이 날 보기 · 일지</a>' : '') + '</div>' +
      (body ? '<div class="rt-card" data-no-media-select>' + body + pastLink + '<div class="vz-overlap-day" data-overlap-day></div></div>' : '<p class="rt-empty">이 날 기록이 없어요.</p>');
    // 같은 연습 겹침 (app/practice-overlap.js): a line at the bottom of the card only when the day has one; nothing else changes.
    VZ.overlap?.mountDay?.(dayHost.querySelector('[data-overlap-day]'), calDay);
    const card = dayHost.querySelector('.rt-card');
    if (!card) return;
    VZ.wireMedia(card, wired);
    // The actions a loose recording had (its own ⋯ menu stays in the player): link it to a record, or pick its song.
    card.addEventListener('click', async ev => {
      const row = ev.target.closest('[data-media]'), m = row && wired.find(x => x.id === row.dataset.media);
      if (!m) return;
      if (ev.target.closest('[data-rt-practice]')) {
        const own = (VZ.db.practices || []).filter(p => p.date === calDay && p.songId === m.songId && p.practiceMode !== 'training' && !['unconfirmed', 'recording'].includes(p.practiceTimeSource) && VZ.practiceMinutes(p) > 0);
        VZ.practiceSheet({songId:m.songId, date:calDay, mediaIds:[m.id], practice:own.length === 1 ? own[0] : null});
      }
      if (ev.target.closest('[data-rt-lesson]')) { const l = VZ.db.lessons.find(x => x.id === ev.target.closest('[data-rt-lesson]').dataset.rtLesson); if (l) linkMediaSheet(l); }
      if (ev.target.closest('[data-rt-song]')) {
        const v = await VZ.pickRecordingSong?.([m]); if (v == null) return;
        try { await VZ.saveRecordingSong(m, v); M.invalidate?.(); VZ.toast('곡을 바꿨어요: 1개'); media = await M.list().catch(() => media); if (grid.isConnected) draw(); }
        catch (err) { VZ.toast('곡을 바꾸지 못했어요: ' + err.message, 'error'); }
      }
    });
  };
  const drawSummary = () => {
    summaryHost.hidden = !calSummaryOpen; chart?.setAttribute('aria-expanded', String(calSummaryOpen));
    if (!calSummaryOpen) { if (summaryHost._csTimer) { clearInterval(summaryHost._csTimer); summaryHost._csTimer = null; } summaryHost.replaceChildren(); return; }
    VZ.calendarSummary.render(summaryHost, {db:VZ.db, media, month:calMonth, dateOf:M.dateOf, titleOf:VZ.songTitle, esc, error:M.cloudError(), today:VZ.today()});
  };
  const draw = () => { const map = byDay(); drawSummary(); drawGrid(map); drawDay(map); };
  const pick = key => { calPicked = true; calDay = key; calMonth = key.slice(0, 7); draw(); };
  grid.onclick = e => { const b = e.target.closest('[data-d]'); if (b) pick(b.dataset.d); };
  main.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => {
    const step = Number(b.dataset.mv);
    if (calView === 'month') { const next = W.moveMonth(calMonth, step, VZ.today()); calPicked = true; calMonth = next.month; calDay = next.day; draw(); }
    else pick(W.moveWeek(calDay, step, VZ.today()));
  });
  main.querySelector('[data-today]').onclick = () => { calPicked = false; calDay = VZ.today(); calMonth = calDay.slice(0, 7); draw(); };
  main.querySelector('[data-cal-view]').onclick = () => { calView = calView === 'month' ? 'week' : 'month'; calMonth = calDay.slice(0, 7); draw(); };
  if (chart) chart.onclick = () => { calSummaryOpen = !calSummaryOpen; drawSummary(); };
  const add = top?.querySelector('[data-add]');
  if (add) add.onclick = () => VZ.menu({title:'기록 추가', anchor:add, body:'<div class="vz-choice-list"><button type="button" class="vz-choice" data-calendar-add="stage">나의 공연<i class="ph ph-caret-right"></i></button><button type="button" class="vz-choice" data-calendar-add="lesson">레슨 일정<i class="ph ph-caret-right"></i></button><button type="button" class="vz-choice" data-calendar-add="practice">연습 기록<i class="ph ph-caret-right"></i></button><button type="button" class="vz-choice" data-calendar-add="homework">디렉션<i class="ph ph-caret-right"></i></button></div>',
    onMount:(sheet, close) => sheet.querySelectorAll('[data-calendar-add]').forEach(b => b.onclick = () => { close(); if (b.dataset.calendarAdd === 'stage') VZ.nav('#/performances'); if (b.dataset.calendarAdd === 'lesson') VZ.lessonSheet({date:calDay}); if (b.dataset.calendarAdd === 'practice') VZ.practiceSheet({date:calDay}); if (b.dataset.calendarAdd === 'homework') VZ.taskSheet(); })});
  // Horizontal swipe on the days: a week (or a month) back or forward.
  let sx = null; grid.addEventListener('touchstart', e => { sx = e.touches[0].clientX; }, {passive:true});
  grid.addEventListener('touchend', e => { if (sx == null) return; const dx = e.changedTouches[0].clientX - sx; sx = null; if (Math.abs(dx) > 60) main.querySelector('[data-mv="' + (dx < 0 ? 1 : -1) + '"]').click(); });
  draw();
  media = await M.list().catch(() => []); if (grid.isConnected) draw();
}});
})();
