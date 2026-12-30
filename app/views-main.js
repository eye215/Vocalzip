/* VOCAL.zip v6 views: shared components, 홈, 녹음, 내 곡, 곡 상세, 연습 기록. */
(() => {
'use strict';
const VZ = window.VZ, M = VZ.media, esc = VZ.esc;

/* ---------- shared: media list ---------- */
// Day · length · kind first (they get cut last); the song only when the title doesn't already say it.
// The kind is the 녹음 유형 (the same words as the 전체 녹음 tabs); 공연 is a tag after it.
const typeSub = m => M.recordingTypeName(M.recordingCategory(m)) + (m.source === 'import' ? '·가져옴' : '') + (M.isPerformance(m) ? ' · 공연' : '');
const mediaSub = m => { const song = VZ.songTitle(m.songId) || '', label = M.label(m); return [VZ.dateLabel(M.dateOf(m)), m.durationSeconds ? VZ.clock(m.durationSeconds) : '', typeSub(m), m.rating ? '★' + m.rating : '', song && !label.includes(song) ? song : '', m.cloud && !m.local ? '클라우드' : '', m.songSource === 'ai' ? 'AI 곡 지정' : '', !m.songId && VZ.serverReview?.(m.id) ? '곡 확인 필요' : ''].filter(Boolean).join(' · '); };
const librarySub = m => { const song = VZ.songTitle(m.songId) || '', label = M.label(m); return [VZ.dateLabel(M.dateOf(m)), typeSub(m), m.durationSeconds ? VZ.clock(m.durationSeconds) : '', m.rating ? '★' + m.rating : '', song && !label.includes(song) ? song : '', m.cloud && !m.local ? '클라우드' : '', m.songSource === 'ai' ? 'AI 곡 지정' : '', !m.songId && VZ.serverReview?.(m.id) ? '곡 확인 필요' : ''].filter(Boolean).join(' · '); };
VZ.mediaRow = (m, {library = false} = {}) => '<div data-media="' + esc(m.id) + '" class="vz-record' + (library ? ' lib-record' : '') + '">' + (library ? '<div class="lib-row"><button type="button" class="lib-pick" data-lib-pick aria-label="' + esc(M.label(m)) + ' 선택" aria-pressed="false"><span aria-hidden="true"></span></button>' : '') + '<button type="button" class="item" data-toggle aria-expanded="false"><span class="avatar"><i class="ph ph-waveform"></i></span><span class="item-main"><span class="item-title"><span class="vz-record-name">' + esc(M.label(m)) + '</span></span><span class="item-sub">' + esc(library ? librarySub(m) : mediaSub(m)) + '</span></span><i class="ph ph-caret-down chev"></i></button>' + (library ? '</div>' : '') + '<div class="media-open" hidden style="padding:0 16px 14px"></div></div>';
/** A slim recording line (▶ title · length) for lists where the recording sits under its record; same tap-to-open player. */
VZ.mediaMini = m => '<div data-media="' + esc(m.id) + '" class="mini vz-record"><button type="button" class="mini-row" data-toggle aria-expanded="false"><span class="avatar"><i class="ph ph-waveform"></i></span><span class="item-main"><span class="item-title"><span class="vz-record-name">' + esc(M.label(m)) + '</span></span><span class="item-sub">' + esc(librarySub(m)) + '</span></span><i class="ph ph-caret-down chev"></i></button><div class="media-open" hidden style="padding:0 16px 14px"></div></div>';
/** Wire tap-to-play rows inside host. */
VZ.wireMedia = (host, items) => {
  // Sign ahead the files shown here (one request), and the one a finger lands on, so the tap can play at once.
  const shown = () => { const ids = new Set([...host.querySelectorAll('[data-media]')].map(r => r.dataset.media)); return items.filter(m => ids.has(m.id)); };
  M.prefetch(shown());
  host.addEventListener('pointerdown', e => { const row = e.target.closest('[data-media]'); const item = row && items.find(x => x.id === row.dataset.media); if (item) M.prefetch([item]); }, {passive:true});
  host.vzPrefetch = () => M.prefetch(shown());
  host.addEventListener('click', async e => {
    const row = e.target.closest('[data-media]'); if (!row || !host.contains(row)) return;
    const item = items.find(x => x.id === row.dataset.media); if (!item) return;
    if (e.target.closest('[data-toggle]')) {
      const panel = row.querySelector('.media-open'), btn = row.querySelector('[data-toggle]');
      const open = panel.hidden;
      host.querySelectorAll('.media-open:not([hidden])').forEach(p => { if (p !== panel) { p.hidden = true; p.closest('[data-media]')?.querySelector('[data-toggle]')?.setAttribute('aria-expanded', 'false'); p._player?.destroy(); } });
      panel.hidden = !open; btn.setAttribute('aria-expanded', String(open));
      if (open) {
        panel.innerHTML = '<div data-p></div>' + (item.review ? '<p class="small muted" style="white-space:pre-wrap">' + esc(item.review) + '</p>' : '');
        panel._player = M.player(panel.querySelector('[data-p]'), item, {});
        if (row.classList.contains('lib-record')) panel.querySelector('.player-row')?.insertAdjacentHTML('beforeend', '<button type="button" class="lib-row-more" data-lib-row-more aria-label="' + esc(M.label(item)) + ' 더보기"><i class="ph ph-dots-three"></i></button>');
        else panel.querySelector('.player-row')?.insertAdjacentHTML('beforeend', '<button type="button" class="vz-row-more" data-media-more aria-label="' + esc(M.label(item)) + ' 더보기"><i class="ph ph-dots-three"></i></button>');
        panel._player.play();
        const moreButton = panel.querySelector('[data-media-more]');
        // The shared ⋯ menu (app/recording-menu.js): same items and order as 전체 녹음 and 곡 확인, opened at this button.
        if (moreButton) moreButton.onclick = () => VZ.recordingMenu(item, {anchor:moreButton, player:() => panel._player, changed:() => VZ.softRender(),
          analyze:() => { panel._player?.destroy(); VZ.openAnalysisSelection([item]); },
          remove:async () => { try { if (!await M.confirmRemove(item)) return; await M.remove(item); row.remove(); VZ.toast('파일을 삭제했어요. 연습·레슨 기록은 남아 있어요.'); } catch(err) { VZ.toast('삭제를 완료하지 못했어요: ' + err.message, 'error'); } }});
      } else panel._player?.destroy();
    }
    if (e.target.closest('[data-edit]')) VZ.editMedia(item);
    if (e.target.closest('[data-analyze]')) { row.querySelector('.media-open')._player?.destroy(); VZ.nav('#/take/' + encodeURIComponent(item.id) + '?detail=1'); }
    if (e.target.closest('[data-download]')) M.download(item).catch(err => VZ.toast('저장하지 못했어요: ' + err.message, 'error'));
    if (e.target.closest('[data-delete]')) {
      const button = e.target.closest('[data-delete]');
      if (button.disabled) return;
      button.disabled = true;
      try {
        if (!await M.confirmRemove(item)) return;
        await M.remove(item); row.remove(); VZ.toast('파일을 삭제했어요. 연습·레슨 기록은 남아 있어요.');
      } catch (err) { VZ.toast('삭제를 완료하지 못했어요: ' + err.message + ' 다시 시도해 주세요.', 'error'); }
      finally { button.disabled = false; }
    }
  });
};
VZ.editMedia = item => {
  const created = M.dateOf(item), type = M.recordingCategory(item);
  const stars = [1, 2, 3, 4, 5].map(n => '<button type="button" data-star="' + n + '" aria-label="만족도 ' + n + '" aria-pressed="' + (item.rating >= n) + '">★</button>').join('');
  VZ.sheet({title:'녹음 정보 수정', body:'<form id="media-edit"><label class="field"><span>제목</span><input type="text" name="name" readonly value="' + esc(M.label(item)) + '"><span class="small muted">곡과 날짜를 지정하면 제목이 자동으로 바뀌고, 이전 제목은 기존 감상 메모 아래에 추가돼요.</span></label>' + VZ.songSelect('song', item.songId || '') +
    VZ.recordingType.field(VZ.recordingType.kinds([item]), type, M.isPerformance(item)) +
    '<label class="field"><span>녹음 날짜</span><input type="date" name="date" value="' + created + '"><span class="small muted">' + ({metadata:'파일 속 촬영·녹음 날짜예요.', 'file-modified':'날짜 정보가 없어 파일 수정일을 썼어요.', manual:'직접 지정한 날짜예요.'}[item.dateSource] || '') + '</span></label><fieldset class="field" style="border:0;padding:0;margin:0 0 14px"><legend>만족도</legend><div class="stars">' + stars + '</div></fieldset><label class="field"><span>감상 메모</span><textarea name="review" maxlength="3000" placeholder="잘된 점, 고칠 점">' + esc(item.review || '') + '</textarea></label></form>',
    foot:'<button type="submit" form="media-edit" class="btn block">저장</button>',
    onMount:(el, close) => {
      let rating = item.rating || null;
      const chosen = VZ.recordingType.bindField(el, type);
      el.querySelectorAll('[data-star]').forEach(b => b.onclick = () => { const n = +b.dataset.star; rating = rating === n ? null : n; el.querySelectorAll('[data-star]').forEach(x => x.setAttribute('aria-pressed', String(rating >= +x.dataset.star))); });
      const form = el.querySelector('form');
      let known = M.cached();
      M.list().then(all => { known = all; rename(); }).catch(() => {});
      // The title shown is the one that will be saved: it moves only when the song or the date is changed here.
      const moved = () => form.song.value !== (item.songId || '') || (!!form.date.value && form.date.value !== created);
      const rename = () => {
        const sel = form.song.value, title = sel === '__new' ? form.song__new.value.trim() : VZ.songTitle(sel);
        form.name.value = title && moved() ? M.autoName(title, form.date.value || M.dateOf(item), item.id, known) : M.label(item);
      };
      rename();
      form.song.addEventListener('change', rename);
      form.song__new.addEventListener('input', rename);
      form.date.addEventListener('change', rename);
      form.onsubmit = async e => {
        e.preventDefault();
        const songId = VZ.readSong(form, 'song'); if (songId === null) return;
        const date = form.date.value, keep = item.created ? new Date(item.created) : new Date();
        const d = VZ.parseYmd(date);
        const preview=form.name.value;
        // Only what was changed here is saved: a rating or memo edit leaves the title, memo, song and date as they are.
        // A song or date change renames the title as before (media-naming.js keeps the old one under the memo).
        const changes = {}, songChanged = songId !== (item.songId || ''), dateChanged = !!d && date !== created;
        if (songChanged) Object.assign(changes, {songId, song:VZ.songLabel(VZ.song(songId)), songSource:'user'}); // the server never changes a user's choice
        if (rating !== (item.rating || null)) changes.rating = rating;
        if (form.review.value !== form.review.defaultValue) changes.review = form.review.value;
        // 녹음 유형 · 공연: written only when changed here (app/recording-kind-menu.js maps them onto the stored fields).
        const kind = chosen.kind();
        Object.assign(changes, VZ.recordingType.changes(item, kind, chosen.performance()));
        if (dateChanged) Object.assign(changes, {created:new Date(d.getFullYear(), d.getMonth(), d.getDate(), keep.getHours(), keep.getMinutes()).getTime(), recordedDate:date, dateSource:'manual'});
        if ((songChanged || dateChanged) && songId && preview) Object.assign(changes, {normalizeTitle:true, name:preview, nameMode:'auto', autoName:preview});
        if (!Object.keys(changes).length) { close(); return; }
        const btn = el.parentNode.querySelector('.sheet-foot .btn'); btn.disabled = true;
        try {
          const updated = await M.update(item, changes); if(updated?.name)M.reserveName(updated.name); Object.assign(item, updated || changes); close(); VZ.toast('저장했어요.');
          // Newly 레슨 녹음: the same question as in the ⋯ menu — link it to that day's lesson? Nothing is linked unasked.
          if (kind === 'lesson' && kind !== type) VZ.recordingType.offerLessonLink([item]);
        }
        catch (err) { btn.disabled = false; VZ.toast('저장하지 못했어요: ' + err.message + ' · 입력은 유지돼요.', 'error'); }
      };
    }});
};

/* ---------- shared: practice log sheet ---------- */
/** 짧은 녹음 안내: '' unless a song take is under 10 seconds (the analysis needs 10 s of singing to judge growth). */
VZ.SHORT_TAKE_SECONDS = 10;
VZ.shortTakeNote = (seconds, songId) => songId && Number.isFinite(Number(seconds)) && Number(seconds) > 0 && Number(seconds) < VZ.SHORT_TAKE_SECONDS
  ? '<p class="ana-note warn" data-short-take><i class="ph ph-timer" aria-hidden="true"></i><span>' + Math.round(Number(seconds)) + '초 녹음이에요. 성장 분석은 노래한 시간이 10초 이상이어야 판정해요. 이대로 저장하면 판정 보류로 남아요. 한 프레이즈 더 불러도 좋아요.</span></p>' : '';
/** 녹음 저장 화면 › 오늘 이 곡 연습 (owner, 2026-11-23): after a song's practice take is saved, that day's practice for the
 * song is shown and set in one tap — no sheet to fill. The take's length already counts (app/recording-time.js, 곡 녹음 →
 * 연습 시간); a chip writes the time actually practised as the person's own row for the song and day (practiceTimeSource
 * 'manual', with the take), and then only that counts — the same rule as the 연습 기록 sheet. More than one row of their
 * own that day: shown, changed in the sheet. 자세히 opens the sheet (their row, or a new one with the take). */
VZ.recPracticeBlock = (card, {songId, date, mediaId}) => {
  if (!card || !songId) return;
  const host = document.createElement('div');host.className = 'rec-practice';host.dataset.recPractice = '';
  card.querySelector('.btn-row')?.before(host);
  const gone = () => new Set((VZ.db.deleted?.practices || []).map(String));
  const rows = () => (VZ.db.practices || []).filter(p => p && p.date === date && p.songId === songId && p.practiceMode !== 'training' && !gone().has(String(p.id)));
  const own = () => rows().filter(p => !['unconfirmed', 'recording'].includes(p.practiceTimeSource) && VZ.practiceMinutes(p) > 0);
  const paint = () => {
    if (!host.isConnected) { window.removeEventListener('vzip:data-changed', paint); return; }
    const mine = own(), auto = rows().find(p => p.practiceTimeSource === 'recording');
    const minutes = mine.length ? mine.reduce((n, p) => n + VZ.practiceMinutes(p), 0) : auto ? VZ.practiceMinutes(auto) : 0;
    const when = date === VZ.today() ? '오늘' : VZ.dateLabel(date);
    const line = minutes ? when + ' 이 곡 연습 <b data-rec-practice-min>' + esc(VZ.minutes(minutes)) + '</b>' : when + ' 이 곡 연습 시간';
    const sub = mine.length ? '직접 적은 시간이에요' : auto ? '녹음 길이로 넣었어요. 실제로 연습한 시간을 누르면 그걸로 바꿔요.' : '실제로 연습한 시간을 누르면 연습 기록에 들어가요.';
    const cur = mine.length === 1 ? VZ.practiceMinutes(mine[0]) : 0;
    host.innerHTML = '<p class="rec-practice-line"><i class="ph ph-timer" aria-hidden="true"></i><span>' + line + '</span></p><p class="rec-practice-sub">' + esc(sub) + '</p>' +
      (mine.length > 1 ? '' : '<div class="rec-practice-chips" role="group" aria-label="실제로 연습한 시간">' + VZ.PRACTICE_MINUTE_CHIPS.map(n => '<button type="button" data-rec-min="' + n + '" aria-pressed="' + (cur === n) + '">' + n + '분</button>').join('') + '</div>') +
      '<button type="button" class="rec-practice-more" data-log>' + (mine.length ? '연습 기록 고치기' : '자세히 적기') + ' <i class="ph ph-caret-right" aria-hidden="true"></i></button>';
    host.querySelectorAll('[data-rec-min]').forEach(b => b.onclick = () => set(Number(b.dataset.recMin)));
    host.querySelector('[data-log]').onclick = () => VZ.practiceSheet({songId, date, mediaIds:[mediaId], practice:own().length === 1 ? own()[0] : null});
  };
  const set = n => {
    const target = own().length === 1 ? own()[0].id : '';
    const ok = VZ.change(d => {
      const e = target && d.practices.find(p => p.id === target);
      if (e) Object.assign(e, {minutes:n, manualMinutes:n, practiceTimeSource:'manual', mediaIds:[...new Set([...(e.mediaIds || []), mediaId])], updatedAt:Date.now()});
      else d.practices.push({id:VZ.uid(), date, minutes:n, manualMinutes:n, practiceTimeSource:'manual', mediaSeconds:0, mediaIds:[mediaId], practiceMode:'song', technique:[], songId, categoryId:'', categoryLabel:'', detail:'', detail2:'', rating:0, memo:'', completed:[], assignmentReps:{}, assignmentNotes:{}, created:Date.now()});
      // The take's automatic row (app/recording-time-model.js) gives way in the same change: time entered for the song
      // that day is the only time that counts. Left to recording-time.js alone, it stayed until the recordings list was
      // read in full (never, while the cloud list failed) and the song showed both (1.0 walkthrough, 2026-11-24).
      // Kept as a 0-minute retired row, never removed: a removal is a tombstone and reads as the person's own deletion,
      // so the row could not come back (hotfix 2026-11-30, app/recording-time-model.js).
      const RT = window.VzipRecordingTime, autos = [RT?.autoId?.(date, songId) || 'rec-time:' + date + ':' + songId, RT?.restoreId?.(date, songId)].filter(Boolean);
      d.practices = d.practices.map(p => p && autos.includes(p.id) && p.practiceTimeSource === 'recording' && RT?.retire ? RT.retire(p) : p);
    }, {silent:true});   // silent: a render would replace this saved-take card
    if (!ok) return;
    VZ.recordingTime?.run?.();   // the take's automatic row gives way to the time written now
    VZ.toast((date === VZ.today() ? '오늘' : VZ.dateLabel(date)) + ' 이 곡 연습 ' + VZ.minutes(n) + '으로 적었어요.');
    paint();
  };
  window.addEventListener('vzip:data-changed', paint);
  paint();
  // The take's length counts as soon as the list has it (app/recording-time.js runs after a list read).
  Promise.resolve(M.list?.()).catch(() => {}).then(() => VZ.recordingTime?.run?.()).then(paint, paint);
};
VZ.practiceSheet = ({date = VZ.today(), songId = '', mediaIds = [], practice = null, preset = null, homeworkId = '', unknownTime = false} = {}) => {
  const db = VZ.db, p = practice;
  // 숙제 › 연습 기록 (1.0 점검): opened from a homework row, the sheet starts on that homework's song (or its training)
  // with "했어요" already chosen for it.
  const task = homeworkId ? db.assignments.find(t => t.id === homeworkId) : null, taskSong = task ? VZ.taskSongId(task) || '' : '';
  if (task && !p && !songId) songId = taskSong;
  const mode = p?.practiceMode || (task && !p && !taskSong ? 'training' : songId || !p ? 'song' : 'training');
  // 숙제 체크: homework whose period covers the practice date (plus any this record already has) is asked about.
  const tasksFor = day => db.assignments.filter(t => p?.completed?.includes(t.id) || t.id === task?.id || VZ.taskInPeriod?.(t, day));
  const hw = new Map((p?.completed || []).map(id => [id, {did:true, reps:Number(p.assignmentReps?.[id]) || 1, note:p.assignmentNotes?.[id] || ''}]));
  if (task && !hw.has(task.id)) hw.set(task.id, {did:true, reps:1, note:''});
  const cats = db.categories;
  const catOpts = '<option value="">분류 선택</option>' + cats.map(c => '<option value="' + esc(c.id) + '"' + (p?.categoryId === c.id ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('') + '<option value="__new">+ 새 분류 추가</option>';
  // 트레이닝 분류 3단계: 분류 › 세부 항목 › 세부 항목 2. Each level can add a new entry that is kept for next time.
  const level = (label, name, opts, placeholder) => '<label class="field"><span>' + label + '</span><select name="' + name + '" data-level>' + opts + '</select><input type="text" name="' + name + '__new" maxlength="40" placeholder="' + placeholder + '" hidden style="margin-top:8px"></label>';
  const initialMinutes = p ? VZ.practiceMinutes(p) : preset?.minutes || 30;
  /* 다이어리 (Phase 2, FR-J-03 · FR-J-04): opened from a journal (unknownTime), a session may be saved with 시간 모름 —
   * 0 minutes of its own, so time total and count stay as they were. 구간 (마디) and a small checklist are optional fields
   * of the same record; left empty they are not written, and a record without them is unchanged. */
  const savedUnknown = !!(p && p.practiceTimeSource === 'manual' && Number(p.manualMinutes) === 0), timeUnknown = !!unknownTime || savedUnknown;
  const seg = p?.segment?.measures || {}, checks = Array.isArray(p?.checklist) ? p.checklist : [];
  const extraOpen = !!(seg.from || checks.length);
  const quick = VZ.PRACTICE_MINUTE_CHIPS.map(n => '<button type="button" data-min="' + n + '" aria-pressed="' + (Number(initialMinutes) === n) + '">' + n + '분</button>').join('');
  const stars = [1, 2, 3, 4, 5].map(n => '<button type="button" data-star="' + n + '" aria-label="만족도 ' + n + '" aria-pressed="' + ((p?.rating || 0) >= n) + '"><i class="' + ((p?.rating || 0) >= n ? 'ph-fill' : 'ph') + ' ph-star" aria-hidden="true"></i></button>').join('');
  let draft = null;
  VZ.sheet({title:p ? '연습 기록 수정' : '연습 기록', onClose:() => draft?.discard(), body:'<form id="practice-log">' +
    '<div class="vz-library-tabs vz-practice-tabs"><div class="lib-seg" role="group" aria-label="연습 종류"><button type="button" data-mode="song" aria-pressed="' + (mode === 'song') + '">곡 연습</button><button type="button" data-mode="training" aria-pressed="' + (mode === 'training') + '">보컬 트레이닝</button></div></div>' +
    '<div data-song-part>' + VZ.songSelect('song', p?.songId || songId) + '<div class="vz-practice-same" data-same-day hidden></div></div>' +
    '<div data-train-part><label class="field"><span>훈련 내용</span><select name="recommendation" data-recommendation><option value="">다음 연습 또는 직접 입력 선택</option><option value="__custom">직접 입력</option></select></label><div class="vz-practice-recommendation" data-recommendation-info hidden></div><div data-custom-training hidden>' + level('분류', 'category', catOpts, '새 분류 이름 (예: 고음)') + level('세부 항목', 'detail', '', '새 세부 항목 (예: 립트릴)') + level('세부 항목 2 <span class="small muted">(선택)</span>', 'detail2', '', '새 항목 (예: 저음 5도)') + '</div></div>' +
    '<label class="field vz-practice-date"><span>기록 날짜 <span class="req">*</span></span><input type="date" name="date" required value="' + esc(p?.date || date) + '"></label>' +
    '<div class="vz-practice-time"><label for="vz-practice-minutes">연습 시간 <span class="req">*</span></label><div class="vz-practice-time-value"><button type="button" data-minute-step="-5" aria-label="연습 시간 5분 줄이기"><i class="ph ph-minus" aria-hidden="true"></i></button><div><input id="vz-practice-minutes" type="number" name="minutes" inputmode="numeric" min="1" max="1440" required value="' + initialMinutes + '" aria-label="연습 시간(분)"><span>분</span></div><button type="button" data-minute-step="5" aria-label="연습 시간 5분 늘리기"><i class="ph ph-plus" aria-hidden="true"></i></button></div><div class="vz-practice-minutes" role="group" aria-label="연습 시간 빠른 선택">' + quick + '</div>' + (timeUnknown ? '<label class="vz-practice-unknown"><input type="checkbox" name="timeUnknown"' + (savedUnknown ? ' checked' : '') + '> 시간 모름 <span class="small muted">(합계·횟수에 들어가지 않아요)</span></label>' : '') + '</div>' +
    '<fieldset class="vz-practice-rating"><legend>만족도</legend><div class="stars">' + stars + '</div></fieldset>' +
    '<label class="field"><span>메모 <span class="small muted">(선택)</span></span><textarea name="memo" maxlength="5000" placeholder="오늘 연습에서 느낀 점">' + esc(p?.memo || preset?.memo || '') + '</textarea></label>' +
    '<details class="vz-practice-extra" data-practice-extra' + (extraOpen ? ' open' : '') + '><summary>구간·체크리스트 <span class="small muted">(선택)</span></summary>' +
      '<div class="vz-practice-measures" data-measures><span>마디</span><input type="number" name="measureFrom" inputmode="numeric" min="1" max="9999" value="' + esc(seg.from || '') + '" aria-label="시작 마디"><span>–</span><input type="number" name="measureTo" inputmode="numeric" min="1" max="9999" value="' + esc(seg.to || '') + '" aria-label="끝 마디"></div>' +
      '<label class="field"><span>체크리스트 <span class="small muted">(한 줄에 하나, 10개까지)</span></span><textarea name="checklist" rows="3" maxlength="900" placeholder="예: 후렴 숨 위치">' + esc(checks.map(c => c.text).join('\n')) + '</textarea></label></details>' +
    '<div data-hw-host></div><div data-media-pick></div></form>',
    foot:'<button type="submit" form="practice-log" class="btn block">' + (p ? '수정 저장' : '연습 기록 저장') + '</button>',
    onMount:async (el, close) => {
      const form = el.querySelector('form');
      // 05-A: the memo is kept on this device until saved.
      draft = VZ.fieldDraft?.wire(form, 'practice:' + (p?.id || 'new'), [{name:'memo', saved:form.elements.memo.defaultValue}]);
      let current = mode, rating = p?.rating || null;
      const setMode = m => { current = m; el.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === m))); el.querySelector('[data-song-part]').hidden = m !== 'song'; el.querySelector('[data-train-part]').hidden = m !== 'training'; };
      el.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => setMode(b.dataset.mode)); setMode(mode);
      const opt = (v, t, sel) => '<option value="' + esc(v) + '"' + (sel ? ' selected' : '') + '>' + esc(t) + '</option>';
      const showNew = sel => { const input = form.elements[sel.name + '__new']; input.hidden = sel.value !== '__new'; if (!input.hidden && document.activeElement === sel) input.focus(); };
      const fillDetail2 = () => {
        const c = cats.find(x => x.id === form.category.value), mine = p?.categoryId === c?.id && p?.detail === form.detail.value;
        const list = [...new Set([...(c?.sub?.[form.detail.value] || []), ...(mine && p?.detail2 ? [p.detail2] : [])])];
        form.detail2.innerHTML = opt('', '선택 안 함') + list.map(i => opt(i, i, mine && p?.detail2 === i)).join('') + opt('__new', '+ 새 항목 추가');
        showNew(form.detail2);
      };
      const fillDetail = () => {
        const c = cats.find(x => x.id === form.category.value), items = [...new Set([...(c?.items || []), ...(p?.detail && p?.categoryId === c?.id ? [p.detail] : [])])];
        form.detail.innerHTML = (items.length ? '' : opt('', '선택 안 함')) + items.map(i => opt(i, i, p?.detail === i && p?.categoryId === c?.id)).join('') + opt('__new', '+ 새 세부 항목 추가');
        showNew(form.detail); fillDetail2();
      };
      form.category.onchange = () => { showNew(form.category); fillDetail(); };
      form.detail.onchange = () => { showNew(form.detail); fillDetail2(); };
      form.detail2.onchange = () => showNew(form.detail2);
      if (!cats.length) form.category.value = '__new';
      showNew(form.category); fillDetail();
      const recSelect = form.elements.recommendation, recInfo = el.querySelector('[data-recommendation-info]');
      const customTraining = el.querySelector('[data-custom-training]');
      let recommendations = [], chosenRecommendation = null;
      const classify = (title, key = '', assignedCategory = '') => {
        const name = String(title || '').trim();
        const group = assignedCategory || (key === 'phr' || /호흡|프레이즈|숨/.test(name) ? '호흡' :
          key === 'into' || key === 'wob' || /음정|기준음|롱톤/.test(name) ? '음정' :
          key === 'vib' || /발성|립트릴|허밍|비브라토/.test(name) ? '발성' : '기타 훈련');
        return {category:group, detail:name};
      };
      const applyRecommendation = item => {
        chosenRecommendation = item || null;
        customTraining.hidden = !!item;
        recInfo.hidden = !item;
        if (!item) return;
        const mapped = classify(item.title, item.key, item.category), existing = cats.find(c => c.name === mapped.category);
        form.category.value = existing?.id || '__new';
        form.elements.category__new.value = existing ? '' : mapped.category;
        showNew(form.category); fillDetail();
        form.detail.value = existing?.items?.includes(mapped.detail) ? mapped.detail : '__new';
        form.elements.detail__new.value = form.detail.value === '__new' ? mapped.detail : '';
        showNew(form.detail); fillDetail2(); form.detail2.value = '';
        recInfo.innerHTML = '<strong>' + esc(item.title) + '</strong><span>' + esc(item.source === 'lesson' ? '레슨 디렉션' : '분석 추천') + ' · ' + esc(mapped.category) + '으로 자동 분류</span>' + (item.description ? '<small>' + esc(item.description) + '</small>' : '');
      };
      recSelect.onchange = () => {
        if (recSelect.value === '__custom' && chosenRecommendation) {
          form.category.value = ''; form.elements.category__new.value = '';
          showNew(form.category); fillDetail();
          form.elements.detail__new.value = '';
        }
        applyRecommendation(recommendations.find(x => x.id === recSelect.value));
      };
      const drawRecommendations = async () => {
        const day = form.date.value;
        const homework = tasksFor(day).filter(t => t.status !== 'done').map(t => ({id:'lesson:' + t.id, key:'', title:t.title, category:t.categoryLabel || t.category || '', source:'lesson', description:VZ.taskPeriod?.(t) ? '기간 ' + VZ.taskPeriod(t) : '', sourceId:t.id}));
        let analysis = [];
        try {
          const media = await M.list();
          const result = VZ.practiceTips?.(media.filter(m => !M.dateOf(m) || M.dateOf(m) <= day));
          analysis = (result?.tips || []).map(t => ({id:'analysis:' + t.key, key:t.key, title:t.name, category:t.category, source:'analysis', description:t.reason}));
        } catch (_) { /* Recommendations are optional; manual entry remains available. */ }
        recommendations = [...homework, ...analysis.filter(t => !homework.some(h => h.title === t.title))].slice(0, 3);
        const previous = recSelect.value;
        recSelect.innerHTML = '<option value="">다음 연습 또는 직접 입력 선택</option>' + recommendations.map(t => '<option value="' + esc(t.id) + '">' + esc(t.title) + ' · ' + (t.source === 'lesson' ? '레슨 디렉션' : '분석 추천') + '</option>').join('') + '<option value="__custom">직접 입력</option>';
        const savedId = p?.recommendationSource && p?.recommendationSourceId ? p.recommendationSource + ':' + p.recommendationSourceId : '';
        const wanted = task && !taskSong ? 'lesson:' + task.id : '';
        recSelect.value = previous === '__custom' || recommendations.some(t => t.id === previous) ? previous : recommendations.some(t => t.id === savedId) ? savedId : recommendations.some(t => t.id === wanted) ? wanted : p ? '__custom' : '';
        if (!recommendations.length && !p) recSelect.value = '__custom';
        applyRecommendation(recommendations.find(x => x.id === recSelect.value));
        if (recSelect.value === '__custom') customTraining.hidden = false;
      };
      drawRecommendations();
      const hwHost = el.querySelector('[data-hw-host]');
      const drawHw = () => {
        // No question about 디렉션 on a new record (owner 2026-12-11: [지켰어요] is the one answer). Only what this record
        // already carries, or the 디렉션 whose [기록] opened the sheet, is shown — so an edit keeps what was stored.
        const list = db.assignments.filter(t => p?.completed?.includes(t.id) || t.id === task?.id);
        if (!list.length) { hwHost.innerHTML = ''; return; }
        hwHost.innerHTML = '<fieldset class="field hw-ask" style="border:0;padding:0"><legend>이 연습에 붙인 디렉션</legend><div class="list">' + list.map(t => {
          const st = hw.get(t.id), tally = VZ.taskTally?.(t, p?.id) || {reps:0}, period = VZ.taskPeriod?.(t);
          return '<div class="hw-item" data-hw-id="' + esc(t.id) + '"><div class="row" style="gap:10px;align-items:flex-start"><div class="grow" style="min-width:0"><strong style="display:block">' + esc(t.title) + '</strong><span class="small muted">' + esc([period ? '기간 ' + period : '', VZ.songTitle(VZ.taskSongId(t)), tally.reps ? '지금까지 ' + tally.reps + '회' : '아직 기록 없음'].filter(Boolean).join(' · ')) + '</span></div>' +
            '<div class="seg hw-seg" role="group" aria-label="' + esc(t.title) + ' 이 연습에 붙이기"><button type="button" data-hw-did="1" aria-pressed="' + !!st?.did + '">붙여요</button><button type="button" data-hw-did="0" aria-pressed="' + (st?.did === false) + '">빼요</button></div></div>' +
            '<div class="hw-more" data-hw-more' + (st?.did ? '' : ' hidden') + '><div class="row" style="gap:8px;margin:10px 0 8px"><span class="small" style="font-weight:600">횟수</span><button type="button" class="icon-btn sm" data-hw-step="-1" aria-label="횟수 줄이기"><i class="ph ph-minus"></i></button><input type="number" inputmode="numeric" min="1" max="99" data-hw-reps value="' + (st?.reps || 1) + '" aria-label="' + esc(t.title) + ' 횟수" style="width:64px;text-align:center"><button type="button" class="icon-btn sm" data-hw-step="1" aria-label="횟수 늘리기"><i class="ph ph-plus"></i></button><span class="small muted">회</span></div>' +
            '<input type="text" maxlength="300" data-hw-note value="' + esc(st?.note || '') + '" placeholder="어땠어요? (예: 고음에서 힘이 덜 들어감)" aria-label="' + esc(t.title) + ' 메모"></div></div>';
        }).join('') + '</div></fieldset>';
      };
      hwHost.addEventListener('click', e => {
        const item = e.target.closest('[data-hw-id]'); if (!item) return;
        const id = item.dataset.hwId, st = hw.get(id) || {did:null, reps:1, note:''};
        const did = e.target.closest('[data-hw-did]'), step = e.target.closest('[data-hw-step]');
        if (did) {
          st.did = did.dataset.hwDid === '1'; hw.set(id, st);
          item.querySelectorAll('[data-hw-did]').forEach(b => b.setAttribute('aria-pressed', String(b === did)));
          item.querySelector('[data-hw-more]').hidden = !st.did;
          if (st.did && !st.note) item.querySelector('[data-hw-note]').focus();
        } else if (step) {
          const input = item.querySelector('[data-hw-reps]');
          st.reps = Math.min(99, Math.max(1, (Number(input.value) || 1) + Number(step.dataset.hwStep))); input.value = st.reps; hw.set(id, st);
        }
      });
      hwHost.addEventListener('input', e => {
        const item = e.target.closest('[data-hw-id]'); if (!item) return;
        const st = hw.get(item.dataset.hwId) || {did:true, reps:1, note:''};
        if (e.target.matches('[data-hw-reps]')) st.reps = Math.min(99, Math.max(1, Number(e.target.value) || 1));
        if (e.target.matches('[data-hw-note]')) st.note = e.target.value;
        hw.set(item.dataset.hwId, st);
      });
      form.date.addEventListener('change', () => { drawHw(); drawRecommendations(); }); drawHw();
      // 같은 날 같은 곡 (1.0 점검: 20분 + 15분이 한 번의 연습이었을 수 있어요): a new record for a song that already has time
      // that day says so, and one tap opens that record instead (with this homework answered "했어요") — nothing is merged
      // or changed unasked; saving here still adds a separate record.
      const sameHost = el.querySelector('[data-same-day]');
      const drawSame = () => {
        const sid = current === 'song' ? form.elements.song?.value || '' : '';
        const gone = new Set((VZ.db.deleted?.practices || []).map(String));
        const rows = p || !sid || sid === '__new' ? [] : (VZ.db.practices || []).filter(x => x && x.date === form.date.value && x.songId === sid && x.practiceMode !== 'training' && x.practiceTimeSource !== 'unconfirmed' && !gone.has(String(x.id)) && VZ.practiceMinutes(x) > 0);
        const mine = rows.filter(x => x.practiceTimeSource !== 'recording'), use = mine.length ? mine : rows;
        sameHost.hidden = !use.length;
        if (!use.length) { sameHost.innerHTML = ''; return; }
        const when = form.date.value === VZ.today() ? '오늘' : VZ.dateLabel(form.date.value);
        const total = use.reduce((n, x) => n + VZ.practiceMinutes(x), 0);
        sameHost.innerHTML = '<p><i class="ph ph-info" aria-hidden="true"></i><span>' + esc(when + ' 이 곡 연습이 이미 ' + VZ.minutes(total) + (mine.length ? '' : ' (녹음 길이로)') + ' 기록돼 있어요. 같은 연습이면 새로 적지 말고 그 기록을 고쳐요.') + '</span></p>' +
          (use.length === 1 ? '<button type="button" class="chip" data-same-open>그 기록 고치기' + (task ? ' · 디렉션 함께' : '') + '</button>' : '');
        sameHost.querySelector('[data-same-open]')?.addEventListener('click', () => { close(); VZ.practiceSheet({practice:use[0], homeworkId:task?.id || ''}); });
      };
      form.elements.song?.addEventListener('change', drawSame); form.date.addEventListener('change', drawSame);
      el.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', drawSame)); drawSame();
      const syncMinutes = () => el.querySelectorAll('[data-min]').forEach(b => b.setAttribute('aria-pressed', String(Number(form.minutes.value) === Number(b.dataset.min))));
      el.querySelectorAll('[data-min]').forEach(b => b.onclick = () => { form.minutes.value = b.dataset.min; syncMinutes(); });
      el.querySelectorAll('[data-minute-step]').forEach(b => b.onclick = () => { form.minutes.value = Math.max(1, Math.min(1440, (Number(form.minutes.value) || 0) + Number(b.dataset.minuteStep))); syncMinutes(); });
      form.minutes.addEventListener('input', syncMinutes);
      const unknownBox = form.elements.timeUnknown;
      const syncUnknown = () => { if (!unknownBox) return; const off = unknownBox.checked; form.minutes.disabled = off; form.minutes.required = !off; el.querySelectorAll('[data-min],[data-minute-step]').forEach(b => b.disabled = off); };
      unknownBox?.addEventListener('change', syncUnknown); syncUnknown();
      el.querySelectorAll('[data-star]').forEach(b => b.onclick = () => { const n = +b.dataset.star; rating = rating === n ? null : n; el.querySelectorAll('[data-star]').forEach(x => { const active = rating >= +x.dataset.star; x.setAttribute('aria-pressed', String(active)); x.querySelector('i').className = (active ? 'ph-fill' : 'ph') + ' ph-star'; }); });
      // Offer recordings from the same day to link (recordings never add to practice time).
      const pickHost = el.querySelector('[data-media-pick]');
      const selected = new Set(p?.mediaIds || mediaIds);
      const drawPick = async () => {
        const all = await M.list(); const day = form.date.value;
        const linked = all.filter(m => selected.has(m.id)), known = new Set(all.map(m => m.id));
        const items = [...linked, ...all.filter(m => !selected.has(m.id) && M.dateOf(m) === day).slice(0, 12)];
        // Links whose file is gone (deleted, or only on another device) can be removed here.
        const missing = [...selected].filter(id => !known.has(id));
        const box = (id, title, sub) => '<label class="item"><input type="checkbox" name="media" value="' + esc(id) + '"' + (selected.has(id) ? ' checked' : '') + ' style="width:22px;height:22px;accent-color:var(--accent)"><span class="item-main"><span class="item-title">' + esc(title) + '</span><span class="item-sub">' + esc(sub) + '</span></span></label>';
        pickHost.innerHTML = items.length || missing.length ? '<fieldset class="field" style="border:0;padding:0"><legend>연결할 녹음 <span class="small muted">(체크를 풀면 연결만 해제돼요 · 시간은 합산하지 않아요)</span></legend><div class="list">' + items.map(m => box(m.id, M.label(m), mediaSub(m))).join('') + missing.map(id => box(id, '찾을 수 없는 녹음', '삭제됐거나 다른 기기에만 있어요')).join('') + '</div></fieldset>' : '';
        const fill = () => {
          const seconds = all.filter(m => selected.has(m.id)).reduce((a, m) => a + (Number(m.durationSeconds) || 0), 0), btn = pickHost.querySelector('[data-fill-min]');
          if (btn) { btn.hidden = seconds < 30; btn.dataset.minutes = Math.max(1, Math.round(seconds / 60)); btn.textContent = '선택한 녹음 길이로 연습 시간 채우기 (' + VZ.minutes(Math.max(1, Math.round(seconds / 60))) + ')'; }
        };
        if (pickHost.innerHTML) { pickHost.insertAdjacentHTML('beforeend', '<button type="button" class="chip" data-fill-min hidden style="margin:-6px 0 14px"></button>'); pickHost.querySelector('[data-fill-min]').onclick = e => { form.minutes.value = e.currentTarget.dataset.minutes; }; }
        pickHost.querySelectorAll('input').forEach(i => i.onchange = () => { i.checked ? selected.add(i.value) : selected.delete(i.value); fill(); });
        fill();
      };
      form.date.addEventListener('change', drawPick); drawPick();
      form.onsubmit = e => {
        e.preventDefault();
        const unknown = !!form.elements.timeUnknown?.checked;
        const minutes = unknown ? 0 : Number(form.minutes.value);
        // 구간·체크리스트 (FR-J-04): checked before anything is written.
        const from = Number(form.measureFrom.value) || 0, to = Number(form.measureTo.value) || 0;
        if ((from || to) && !(from >= 1 && (!to || to >= from))) { VZ.toast('마디는 시작 마디가 끝 마디보다 작거나 같아야 해요.', 'error'); form.measureFrom.focus(); return; }
        const checkLines = form.checklist.value.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
        if (checkLines.length > 10) { VZ.toast('체크리스트는 10개까지예요.', 'error'); form.checklist.focus(); return; }
        if (checkLines.some(x => x.length > 80)) { VZ.toast('체크리스트 한 줄은 80자까지예요.', 'error'); form.checklist.focus(); return; }
        if (!unknown && !(minutes > 0)) { VZ.toast('연습 시간을 1분 이상 입력해 주세요.', 'error'); form.minutes.focus(); return; }
        if (current === 'training' && !recSelect.value) { VZ.toast('훈련 내용을 선택해 주세요.', 'error'); recSelect.focus(); return; }
        let sid = '';
        if (current === 'song') { sid = VZ.readSong(form, 'song'); if (sid === null) return; }
        // New 분류 / 세부 항목 typed here are added to the lists (reusing an existing one with the same name).
        const typed = name => form.elements[name].value === '__new' ? form.elements[name + '__new'].value.trim() : null;
        const newCat = current === 'training' ? typed('category') : null, newDetail = current === 'training' ? typed('detail') : null, newDetail2 = current === 'training' ? typed('detail2') : null;
        for (const [v, name, what] of [[newCat, 'category', '분류'], [newDetail, 'detail', '세부 항목'], [newDetail2, 'detail2', '세부 항목 2']]) if (v === '') { VZ.toast('새 ' + what + ' 이름을 입력해 주세요.', 'error'); form.elements[name + '__new'].focus(); return; }
        let catId = current === 'training' ? form.category.value : '';
        if (newCat !== null) catId = cats.find(c => c.name === newCat)?.id || VZ.uid();
        const detail = current === 'training' ? (newDetail ?? form.detail.value) : '', detail2 = current === 'training' && detail ? (newDetail2 ?? form.detail2.value) : '';
        if (current === 'training' && (!catId || !detail)) { VZ.toast('분류와 훈련 내용을 입력해 주세요.', 'error'); (catId ? form.detail : form.category).focus(); return; }
        const catName = newCat ?? cats.find(c => c.id === catId)?.name ?? '';
        // Only homework answered "했어요" is recorded, with its 횟수 and 메모.
        const shown = new Set([...hwHost.querySelectorAll('[data-hw-id]')].map(x => x.dataset.hwId));
        const completed = [...hw].filter(([id, st]) => st.did && shown.has(id)).map(([id]) => id);
        const assignmentReps = Object.fromEntries(completed.map(id => [id, hw.get(id).reps || 1]));
        const assignmentNotes = Object.fromEntries(completed.filter(id => hw.get(id).note.trim()).map(id => [id, hw.get(id).note.trim()]));
        const training = current === 'training';
        const fields = {date:form.date.value, minutes, mode:current, songId:sid, catId:training ? catId : '', catName:training ? catName : '', detail, detail2,
          recommendation:training ? chosenRecommendation : null, rating, memo:form.memo.value, completed, assignmentReps, assignmentNotes,
          mediaIds:[...selected], mediaSeconds:p?.mediaSeconds || 0,
          segment:from ? {...(p?.segment || {}), measures:{from, to:to || from}} : p?.segment?.measures ? (({measures, ...rest}) => Object.keys(rest).length ? rest : null)(p.segment) : p?.segment || null,
          checklist:checkLines.map((text, i) => { const was = checks.find(c => c.text === text); return {id:was?.id || 'c' + (i + 1) + '-' + Date.now().toString(36), text, done:was?.done === true}; })};
        const ok = VZ.change(d => { VZ.writePractice(d, fields, p); });
        if (ok) { draft?.clear(); close(); VZ.toast(p ? '연습 기록을 수정했어요.' : '연습 기록을 저장했어요.'); window.dispatchEvent(new Event('vzip:practice-saved')); }
      };
    }});
};
/** One practice record exactly as 연습 기록 시트 writes it — also the free timer's 멈추기 (오늘의 연습 card's timer,
 * app/free-timer.js), so there is one shape and one save code.
 * Call inside VZ.change. fields: {date, minutes, mode ('song'|'training'), songId, catId, catName, detail, detail2,
 * recommendation ({source, sourceId|key}), rating, memo, completed, assignmentReps, assignmentNotes, mediaIds, mediaSeconds}.
 * A new 분류 / 세부 항목 is added to the lists (as the sheet always did). existing: the record to update, or null for a
 * new one; extra: {id, created} for a new record only. Returns the record's id. */
VZ.practiceEntry = f => {
  const minutes = f.minutes, detail = f.detail || '', detail2 = f.detail2 || '', rec = f.recommendation || null;
  return {date:f.date, minutes, manualMinutes:minutes, practiceTimeSource:'manual', mediaSeconds:f.mediaSeconds || 0, mediaIds:[...(f.mediaIds || [])], practiceMode:f.mode,
    technique:detail ? [{name:[detail, detail2].filter(Boolean).join(' · '), minutes}] : [], songId:f.songId || '',
    categoryId:f.catId || '', categoryLabel:f.catName || '', detail, detail2,
    recommendationSource:rec?.source || '', recommendationSourceId:rec?.sourceId || rec?.key || '',
    rating:f.rating || 0, memo:f.memo || '', completed:f.completed || [], assignmentReps:f.assignmentReps || {}, assignmentNotes:f.assignmentNotes || {}};
};
VZ.writePractice = (d, f, existing = null, extra = {}) => {
  const catId = f.catId || '', detail = f.detail || '', detail2 = f.detail2 || '';
  if (catId) {
    d.categories ||= [];
    let c = d.categories.find(x => x.id === catId);
    if (!c) { c = {id:catId, name:f.catName || '', items:[]}; d.categories.push(c); }
    c.items ||= []; if (detail && !c.items.includes(detail)) c.items.push(detail);
    if (detail && detail2) { c.sub ||= {}; c.sub[detail] ||= []; if (!c.sub[detail].includes(detail2)) c.sub[detail].push(detail2); }
  }
  const entry = VZ.practiceEntry(f);
  // Optional fields (FR-J-03 · FR-J-04): set when given, removed when given empty, untouched when the caller has none of
  // them (the free timer, older callers).
  const optional = {};
  if ('segment' in f) optional.segment = f.segment && Object.keys(f.segment).length ? f.segment : undefined;
  if ('checklist' in f) optional.checklist = f.checklist?.length ? f.checklist : undefined;
  const apply = row => { Object.assign(row, entry); for (const [k, v] of Object.entries(optional)) { if (v === undefined) delete row[k]; else row[k] = v; } return row; };
  d.practices ||= [];
  if (existing) { const row = d.practices.find(x => x.id === existing.id); if (row) apply(row); return existing.id; }
  const id = extra.id || VZ.uid();
  d.practices.push(apply({id, ...entry, ...(extra.created ? {created:extra.created} : {})}));
  return id;
};
/* Practice rows made by a practice screen start their memo with a tag ("[오늘의 연습] 롱톤"). The tag is a source, not the
 * person's words: show it as "where it was recorded" and keep only the memo the person wrote. Display only; the stored
 * memo is never changed. */
const PRACTICE_SOURCES = ['오늘의 연습', '보이스 체크', '따라 하기', '노래 연습실', '목표', '추천 연습'];
// A row of 오늘의 연습 stores the same words as its category and its detail: say them once.
VZ.practiceTitle = p => p.practiceMode === 'training' ? [p.categoryLabel, p.detail, p.detail2].filter((x, i, a) => x && a.indexOf(x) === i).join(' · ') || '보컬 트레이닝' : VZ.songTitle(p.songId) || (p.songId ? VZ.MISSING.song : p.practiceMode === 'song' ? '곡 연습' : [p.categoryLabel, p.detail, p.detail2].filter(Boolean).join(' · ') || '연습');
VZ.practiceSource = p => {
  const raw = String(p?.memo || ''), m = raw.match(/^\[([^\]]+)\]\s*/), tag = m && PRACTICE_SOURCES.includes(m[1]) ? m[1] : '';
  let memo = tag ? raw.slice(m[0].length) : raw;
  // A screen that wrote only "[tag] <step name>" repeats the title: nothing of the person's own is left.
  const title = VZ.practiceTitle(p);
  if (tag && memo && (title.includes(memo.trim()) || memo.trim() === String(p.detail || '').trim())) memo = '';
  return {label:tag, memo};
};
/** A step of 오늘의 연습 whose time moved into its goal's record when the goal was ticked: it holds nothing of its own
 * (0 minutes, no recording) and only repeats a row shown elsewhere. Lists leave it out; the stored row stays. */
VZ.practiceHidden = p => window.VzipRecordingTime?.retired?.(p) && !(VZ.practiceMinutes(p) > 0) ||
  // An automatic recording-time row with nothing to count (retired, app/recording-time-model.js): machine bookkeeping.
  !!p?.practiceSetId && !(VZ.practiceMinutes(p) > 0) && !(p.mediaIds || []).length &&
  // A set's run row that keeps an AI 청취 코멘트 is shown: the comment is read in its detail.
  !(Array.isArray(p.dailySet?.items) && p.dailySet.items.some(x => x && typeof x.aiCoach === 'string' && x.aiCoach.trim()));
VZ.practiceRow = (p, opts) => {
  const day = !!opts?.day; // inside a day view: no date, recordings are listed underneath
  const title = VZ.practiceTitle(p), src = VZ.practiceSource(p);
  return '<button type="button" class="item" data-practice="' + esc(p.id) + '"><span class="avatar" style="background:var(--ok-soft);color:var(--ok)"><i class="ph ph-timer"></i></span><span class="item-main"><span class="item-title">' + esc(title) + '</span><span class="item-sub">' + esc([day ? '' : VZ.dateLabel(p.date), p.practiceTimeSource === 'unconfirmed' ? '시간 미입력' : VZ.minutes(VZ.practiceMinutes(p)) + (p.practiceTimeSource === 'recording' ? ' · 녹음으로 셈' : ''), src.label === title ? '' : src.label, p.rating ? '★' + p.rating : '', !day && (p.mediaIds || []).length ? '녹음 ' + p.mediaIds.length : '', src.memo ? src.memo.slice(0, 40) : ''].filter(Boolean).join(' · ')) + '</span></span><i class="ph ph-caret-right chev"></i></button>';
};
VZ.practiceDetail = id => {
  const p = VZ.db.practices.find(x => x.id === id); if (!p) return;
  // A homework that was deleted keeps its line as 삭제된 숙제 (the link in the record is kept; display only).
  // completedGone: removed 숙제 moved aside by 끊긴 연결 고치기 (app/link-repair-model.js), shown as before.
  const all = {...p, completed:[...(Array.isArray(p.completed) ? p.completed : []), ...(Array.isArray(p.completedGone) ? p.completedGone : [])]};
  const tasks = all.completed.map(id => { const t = VZ.db.assignments.find(a => a.id === id); return [(t ? t.title : VZ.MISSING.homework) + ' ' + window.VzipPracticeTime.homeworkRepetitions(all, id) + '회', p.assignmentNotes?.[id] || ''].filter(Boolean).join(' — '); });
  const src = VZ.practiceSource(p);
  // 오늘의 연습: the AI 청취 코멘트 kept on a step of the set (app/practice-set.js, its 녹음 step), shown with the step's name.
  const coach = (Array.isArray(p.dailySet?.items) ? p.dailySet.items : []).filter(x => x && typeof x.aiCoach === 'string' && x.aiCoach.trim());
  const coachHtml = coach.length ? '<div class="small" style="margin-top:8px" data-practice-coach><strong>AI 청취 코멘트</strong>' + coach.map(x => '<div class="muted" style="margin-top:4px">' + esc(x.title || '') + '</div><p style="white-space:pre-wrap;margin:2px 0 0">' + esc(x.aiCoach.trim()) + '</p>').join('') + '<p class="muted" style="margin:4px 0 0">AI 답변은 진단이 아닌 연습 참고용이에요.</p></div>' : '';
  VZ.sheet({title:VZ.dateLabel(p.date) + ' 연습', body:'<div class="stack"><div class="card flat"><div class="row between"><strong>' + esc(VZ.practiceTitle(p)) + '</strong><span class="badge">' + (p.practiceTimeSource === 'unconfirmed' ? '시간 미입력' : VZ.minutes(VZ.practiceMinutes(p))) + '</span></div>' + (p.practiceTimeSource === 'recording' ? '<p class="small muted" style="margin:4px 0 0" data-practice-recording-time>이 곡 녹음 길이로 셌어요. 수정에서 시간을 적으면 그 시간만 세요.</p>' : '') + (src.label ? '<p class="small muted" style="margin:4px 0 0" data-practice-source>' + esc(src.label) + '에서 기록</p>' : '') + (p.rating ? '<p class="small muted">만족도 ' + '★'.repeat(p.rating) + '</p>' : '') + (src.memo ? '<p style="white-space:pre-wrap;margin:8px 0 0">' + esc(src.memo) + '</p>' : '') + (tasks.length ? '<div class="small" style="margin-top:8px"><strong>한 디렉션</strong>' + tasks.map(x => '<div class="muted">· ' + esc(x) + '</div>').join('') + '</div>' : '') + coachHtml + '</div><div class="list" data-list></div></div>',
    foot:'<div class="btn-row"><button type="button" class="btn danger" data-del>삭제</button><button type="button" class="btn secondary" data-edit>수정</button></div>',
    onMount:async (el, close) => {
      const wrap = el.parentNode;
      wrap.querySelector('[data-edit]').onclick = () => { close(); VZ.practiceSheet({practice:p}); };
      wrap.querySelector('[data-del]').onclick = async () => {
        if (!await VZ.confirm('연습 기록 삭제', '이 연습 기록을 삭제할까요? 연결된 녹음 파일은 전체 녹음에 그대로 남아요.', {ok:'삭제', danger:true})) return;
        if (VZ.change(d => { d.practices = d.practices.filter(x => x.id !== p.id); })) { close(); VZ.toast('삭제했어요. 녹음은 전체 녹음에 남아 있어요.'); }
      };
      const items = (await M.list()).filter(m => (p.mediaIds || []).includes(m.id));
      const host = el.querySelector('[data-list]');
      const missing = (p.mediaIds || []).length - items.length;
      host.innerHTML = items.map(VZ.mediaRow).join('') + (missing > 0 ? '<div class="item small"><span class="item-main muted">찾을 수 없는 녹음 ' + missing + '개 (삭제됐거나 다른 기기에만 있어요)</span><button type="button" class="btn sm ghost" data-unlink-missing>연결 해제</button></div>' : '');
      if (!host.innerHTML) { host.remove(); return; }
      VZ.wireMedia(host, items);
      host.querySelector('[data-unlink-missing]')?.addEventListener('click', async () => {
        if (!await VZ.confirm('연결 해제', '찾을 수 없는 녹음 ' + missing + '개를 이 연습 기록에서 빼요. 연습 시간과 메모는 그대로예요.', {ok:'연결 해제'})) return;
        const keep = new Set(items.map(m => m.id));
        if (VZ.change(d => { const x = d.practices.find(y => y.id === p.id); if (x) x.mediaIds = (x.mediaIds || []).filter(mid => keep.has(mid)); })) { close(); VZ.toast('찾을 수 없는 녹음 연결을 해제했어요.'); }
      });
    }});
};
document.addEventListener('click', e => { const b = e.target.closest('[data-practice]'); if (b) VZ.practiceDetail(b.dataset.practice); });

/* ---------- 홈 ---------- */
VZ.route('home', {title:'홈', render() {
  const db = VZ.db, next = VZ.nextLesson();
  const songs = (next ? VZ.lessonSongIds(next) : []).map(VZ.songTitle).filter(Boolean);
  const nextHtml = next ? '<a class="card accent lesson-hero" href="#/lesson/' + esc(next.id) + '" style="text-decoration:none"><div class="row between"><span class="small" style="font-weight:700;opacity:.9">다음 레슨</span><span class="dday">' + VZ.dday(next.date) + '</span></div><div class="when">' + esc(VZ.dateLabel(next.date)) + (next.startTime ? ' ' + esc(VZ.timeRange(next)) : '') + '</div><div class="meta muted">' + (next.place ? '<span><i class="ph ph-map-pin"></i>' + esc(next.place) + '</span>' : '') + (next.teacher ? '<span><i class="ph ph-user"></i>' + esc(next.teacher) + '</span>' : '') + (songs.length ? '<span><i class="ph ph-music-note"></i>' + esc(songs.join(', ')) + '</span>' : '') + '</div>' + (next.prepMemo ? '<div class="small muted ellipsis">준비: ' + esc(next.prepMemo) + '</div>' : '') + '<div data-billing-left></div></a>'
    : '<div class="empty compact"><span>예정된 레슨이 없어요</span><button type="button" class="btn sm secondary" data-add-lesson>일정 추가</button></div>';
  const tasks = db.assignments.filter(t => t.status !== 'done');
  const taskHtml = tasks.length ? '<h2 class="sec">해야 할 디렉션 <a href="#/homework">전체 ' + tasks.length + '</a></h2><div class="list">' + tasks.slice(0, 4).map(VZ.taskRow).join('') + '</div>' : '<p class="small muted" style="margin:16px 4px 0"><i class="ph ph-check-circle"></i> 남은 디렉션이 없어요 · <a href="#/homework">디렉션 관리</a></p>';
  return '<div class="quick" style="grid-template-columns:repeat(4,1fr)"><a href="#/record"><i class="ph-fill ph-microphone"></i>녹음</a><button type="button" data-log><i class="ph ph-timer"></i>연습 기록</button><button type="button" data-add-lesson><i class="ph ph-calendar-plus"></i>레슨 일정</button><button type="button" data-import><i class="ph ph-upload-simple"></i>가져오기</button></div>' +
    '<div data-tip style="margin-top:16px"></div>' +
    (VZ.overdueLessons?.().length ? '<div style="margin-top:16px">' + VZ.overdueCard() + '</div>' : '') +
    '<h2 class="sec">다음 레슨 <a href="#/calendar">캘린더</a></h2>' + nextHtml + taskHtml +
    '<h2 class="sec">최근 연습한 곡 <a href="#/songs">내 곡</a></h2><div data-recent>' + (VZ.loadingRows?.() ?? '<p class="muted" role="status">불러오는 중…</p>') + '</div>';
}, async mount(main) {
  main.querySelectorAll('[data-add-lesson]').forEach(b => b.onclick = () => VZ.lessonSheet());
  main.querySelector('[data-log]').onclick = () => VZ.practiceSheet();
  VZ.renderTips?.(main.querySelector('[data-tip]'), {limit:1}); // app/practice-tips.js
  main.querySelector('[data-import]').onclick = () => VZ.openImportHub();
  VZ.billingLeftChip?.(main.querySelector('[data-billing-left]'));
  const media = await M.list().catch(() => []);
  const host = main.querySelector('[data-recent]'); if (!host?.isConnected) return;
  const act = VZ.songActivity(media);
  const recent = [...act.entries()].filter(([id]) => VZ.song(id)).sort((a, b) => b[1].localeCompare(a[1])).slice(0, 3);
  host.innerHTML = recent.length ? '<div class="list">' + recent.map(([id, date]) => '<div class="item"><a href="#/song/' + esc(id) + '" class="item-main" style="color:inherit;text-decoration:none"><span class="item-title">' + esc(VZ.songTitle(id)) + '</span><span class="item-sub">' + esc(['마지막 연습 ' + VZ.relDay(date), (n => n ? '녹음 ' + n + '개' : '')(media.filter(m => m.songId === id).length)].filter(Boolean).join(' · ')) + '</span></a><a class="btn sm secondary" href="#/record?song=' + esc(id) + '" aria-label="' + esc(VZ.songTitle(id)) + ' 이어서 연습"><i class="ph-fill ph-microphone"></i>이어서</a></div>').join('') + '</div>'
    : VZ.empty('music-notes', '아직 연습한 곡이 없어요.', '<a class="btn sm" href="#/songs?add=1">곡 추가하기</a>');
}});

/* ---------- 녹음 ---------- */
let rec = null; // {session, state, result, video}
VZ.isBusy = () => !!(rec?.session || (rec?.result && !rec.saved));
/** ?lesson=<id> of #/record, only while that lesson is still there: a link to a lesson that was deleted records an
 * ordinary take (no "레슨 녹음 · 삭제된 레슨" badge, nothing saved as a lesson recording of nothing). */
const recordLesson = r => { const id = r.query.get('lesson') || ''; return id && (VZ.db.lessons || []).some(l => l.id === id) ? id : ''; };
VZ.route('record', {title:'녹음', tab:'record', back:true, noSettings:true, noAutoRefresh:true, render(r) {
  const songId = r.query.get('song') || rec?.songId || '';
  const lessonId = recordLesson(r);
  const song=VZ.song(songId),songMeta=[song?.show,song?.role].filter(Boolean).join(' · ');
  // #/record?goal=<id>: the take is for one of today's goals (app/goal-routines.js links it when it is saved).
  const goal = lessonId ? null : VZ.recordGoal?.(r.query.get('goal') || '');
  return '<div class="stack vz-record-screen">' +
    (lessonId ? '<div class="badge accent" style="justify-self:start">레슨 녹음 · ' + esc((l => l ? VZ.dateLabel(l.date) : VZ.MISSING.lesson)(VZ.db.lessons.find(l => l.id === lessonId))) + '</div>' : '') +
    // #/record?issue=<id> (● 녹음 on a 디렉션): the take joins that 디렉션 when it is saved — said before recording.
    ((t => t ? '<div class="badge" style="justify-self:start;max-width:100%;white-space:normal;text-align:left" data-record-direction>' + esc((window.VzipPointWord?.NOUN || '디렉션') + ' · ' + t) + '</div>' : '')(r.query.get('issue') && window.VzipIssueModel?.issue?.(VZ.db, r.query.get('issue')) ? window.VzipIssueModel.issue(VZ.db, window.VzipIssueModel.resolve(VZ.db, r.query.get('issue')))?.title || '' : '')) +
    (goal ? '<div class="vz-record-goal" data-record-goal><i class="ph ph-target" aria-hidden="true"></i><span class="vz-record-goal-text">목표: ' + esc(goal.title || '목표') + '</span><button type="button" class="icon-btn" data-goal-detach aria-label="목표 연결 빼기"><i class="ph ph-x" aria-hidden="true"></i></button></div>' : '') +
    '<button type="button" class="card flat item" data-pick-song><span class="avatar"><i class="ph ph-music-note"></i></span><span class="item-main"><span class="item-sub">연결 곡</span><span class="item-title" data-song-name>' + esc(VZ.songTitle(songId) || '곡 미지정') + '</span><span class="item-sub vz-record-song-meta" data-song-meta>' + esc(songMeta) + '</span></span><i class="ph ph-caret-down chev"></i></button>' +
    '<button type="button" class="vz-record-score" data-record-score hidden><i class="ph ph-music-notes" aria-hidden="true"></i><span>악보 보며 녹음</span><i class="ph ph-caret-right" aria-hidden="true"></i></button>' +
    // 휴대폰으로 녹음 (app/record-handoff.js; not on a phone): a song chosen here on the iPad is recorded on the phone.
    '<div class="vz-record-handoff" data-record-handoff-slot hidden></div>' +
    '<section class="rec-stage" aria-label="녹음기" data-phase="idle"><h2 class="rec-heading">녹음 준비</h2><div class="rec-time" aria-live="off">0:00</div><div class="rec-wave-wrap"><div class="rec-wave-idle" aria-hidden="true"></div><canvas class="rec-wave" aria-hidden="true"></canvas></div>' +
    '<div class="rec-controls"><button type="button" class="rec-side" data-cancel disabled><i class="ph ph-x"></i>취소</button><div class="rec-primary"><button type="button" class="rec-main" data-main aria-label="녹음 시작"><i class="ph ph-microphone"></i></button></div><button type="button" class="rec-side" data-pause disabled><i class="ph ph-pause"></i><span>일시정지</span></button></div>' +
    '<div class="rec-status" role="status" data-status>버튼을 누르면 바로 녹음이 시작돼요.</div></section>' +
    '<div data-review hidden></div></div>';
}, leave() { rec?.result?.releaseProtection?.();if (rec?.session) { rec.session.cancel(); } rec = null; }, mount(main, r) {
  const lessonId = recordLesson(r);
  const state = {songId:r.query.get('song') || '', video:false, session:null, result:null, waveLive:[]};
  rec = state;
  const $ = s => main.querySelector(s);
  state.goalId = $('[data-record-goal]') ? r.query.get('goal') : '';
  // ✕ on the "목표: …" line: this take is no longer for the goal (the address drops it too, so a redraw keeps it off).
  $('[data-goal-detach]')?.addEventListener('click', () => {
    state.goalId = ''; $('[data-record-goal]').remove();
    const query = new URLSearchParams(location.hash.split('?')[1] || ''); query.delete('goal');
    history.replaceState(null, '', '#/record' + (query.toString() ? '?' + query : ''));
    $('[data-pick-song]').focus();
  });
  const status = $('[data-status]'), timeEl = $('.rec-time'), wave = $('.rec-wave');
  $('.rec-wave-idle').innerHTML = Array.from({length:45}, (_, i) => '<i style="--h:' + (9 + i * 13 % 39) + 'px"></i>').join('');
  const mainBtn = $('[data-main]'), pauseBtn = $('[data-pause]'), cancelBtn = $('[data-cancel]'), review = $('[data-review]'), stage=$('.rec-stage'), picker=$('[data-pick-song]');
  // 악보 보며 녹음: the score viewer has its own 재생 / 녹음 / 재생+녹음 bar (app/score-audio.js). Offered only while
  // nothing is being recorded here, so leaving never cuts a take.
  const scoreBtn = $('[data-record-score]');
  const scoresOf = id => (VZ.song(id)?.scores || []).filter(s => !s.deleted && s.r2Key);
  // 휴대폰으로 녹음 for the song set here (owner, 2026-12-03: the 🎲 룰렛 lands on the iPad, the iPhone records): not
  // while a take runs here, and never on a phone (the button is empty there).
  const handoff = $('[data-record-handoff-slot]');
  const paintHandoff = () => {
    const html = state.songId && VZ.song(state.songId) ? VZ.recordHandoffButton?.(state.songId) || '' : '';
    if (handoff.dataset.song !== state.songId) { handoff.innerHTML = html; handoff.dataset.song = state.songId; }
    handoff.hidden = !html || !!state.session;
  };
  const paintScore = () => { scoreBtn.hidden = !VZ.openScoreInk || !scoresOf(state.songId).length; scoreBtn.disabled = !!state.session; paintHandoff(); };
  scoreBtn.onclick = async () => {
    if (state.session) { VZ.toast('녹음을 마친 뒤 악보를 열 수 있어요.'); return; }
    const list = scoresOf(state.songId); if (!list.length) return;
    const pick = list.length === 1 ? list[0].id : await VZ.pickSheet({title:'악보 선택', value:null, options:list.map(s => ({value:s.id, label:s.title || s.fileName || '악보'}))});
    if (pick) VZ.openScoreInk(state.songId, pick);
  };
  paintScore();
  picker.onclick = () => VZ.pickSong(state.songId, id => { state.songId = id; $('[data-song-name]').textContent = VZ.songTitle(id) || '곡 미지정'; const song=VZ.song(id);$('[data-song-meta]').textContent=[song?.show,song?.role].filter(Boolean).join(' · '); paintScore(); state.songChanged?.(); });
  VZ.setGuard(() => state.session ? '녹음 중이에요. 이동하면 이번 녹음이 사라져요. 이동할까요?' : state.result && !state.saved ? '저장하지 않은 녹음이 있어요. 이동하면 사라져요. 이동할까요?' : '');
  M.drawWave(wave, [], '#A65CFF');
  const setUI = phase => {
    const recording = phase === 'recording' || phase === 'paused';
    stage.dataset.phase=phase;
    stage.querySelector('.rec-heading').textContent=phase==='recording'?'녹음 중':phase==='paused'?'일시정지':'녹음 준비';
    picker.disabled=recording; // still open on the review step: the song can be set (or corrected) before saving
    scoreBtn.disabled=recording;
    handoff.hidden=recording||!handoff.innerHTML;
    mainBtn.classList.toggle('recording', recording);
    mainBtn.innerHTML = recording ? '<i class="ph-fill ph-stop"></i>' : '<i class="ph ph-microphone"></i>';
    mainBtn.setAttribute('aria-label', recording ? '녹음 종료' : '녹음 시작');
    pauseBtn.disabled = !recording; cancelBtn.disabled = !recording;
    pauseBtn.innerHTML = phase === 'paused' ? '<i class="ph ph-play"></i><span>계속</span>' : '<i class="ph ph-pause"></i><span>일시정지</span>';
    mainBtn.hidden = phase === 'review';
    main.querySelector('.rec-controls').hidden = phase === 'review';
  };
  const reset = () => { state.result?.releaseProtection?.();state.result = null; state.saved = false; state.savedId = null; review.hidden = true; review.innerHTML = ''; timeEl.textContent = '0:00'; state.waveLive = []; M.drawWave(wave, [], '#A65CFF'); setUI('idle'); status.textContent = '버튼을 누르면 바로 녹음이 시작돼요.'; };
  mainBtn.onclick = async () => {
    if (state.session) return stop();
    mainBtn.disabled = true; status.textContent = '마이크 준비 중…';
    try {
      state.session = await M.capture({onTick:s => { timeEl.textContent = VZ.clock(s); }, onLevel:v => { state.waveLive.push(v); if (state.waveLive.length > 400) state.waveLive.shift(); M.drawWave(wave, state.waveLive, '#A65CFF'); }});
      state.session.start(); state.startedAt = Date.now(); setUI('recording');
      status.innerHTML = '<span class="rec-dot"></span>녹음 중 · 다시 누르면 종료';
    } catch (e) { state.session = null; status.textContent = e.message; VZ.toast(e.message, 'error'); setUI('idle'); }
    finally { mainBtn.disabled = false; }
  };
  pauseBtn.onclick = () => {
    const s = state.session; if (!s) return;
    if (s.state === 'recording') { s.pause(); setUI('paused'); status.textContent = '일시정지됨'; }
    else { s.resume(); setUI('recording'); status.innerHTML = '<span class="rec-dot"></span>녹음 중'; }
  };
  cancelBtn.onclick = async () => {
    if (!await VZ.confirm('녹음 취소', '이번 녹음을 버릴까요?', {ok:'버리기', danger:true})) return;
    state.session?.cancel(); state.session = null; reset();
  };
  async function stop() {
    const s = state.session; state.session = null; mainBtn.disabled = true; status.textContent = '녹음 마무리 중…';
    try { state.result = await s.stop(); } catch (e) { status.textContent = e.message; VZ.toast(e.message, 'error'); reset(); return; }
    finally { mainBtn.disabled = false; }
    showReview();
  }
  /** A song take shorter than the 10 seconds of singing the growth analysis needs is held (판정 보류): say so before
   * saving, so the person can sing one more phrase. Other recordings (lesson, free) are not judged and get no note. */
  function showReview() {
    const res = state.result, now = new Date(state.startedAt || Date.now()); // the take belongs to the moment it started
    const nameFor = () => state.songId ? M.autoName(VZ.songTitle(state.songId), VZ.ymd(now)) : (lessonId ? '레슨 녹음' : '녹음') + ' ' + (now.getMonth() + 1) + '.' + now.getDate() + ' ' + String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    let defName = nameFor();
    setUI('review'); status.textContent = '미리 듣고 저장하세요.';
    M.drawWave(wave, res.waveform, '#A65CFF');
    review.hidden = false;
    review.innerHTML = '<div class="card stack"><div data-p></div><label class="field" style="margin:0"><span>제목</span><input type="text" name="name" maxlength="150" value="' + esc(defName) + '"></label>' + VZ.recordingType.field(VZ.recordingType.kinds([]), lessonId ? 'lesson' : 'song', false) + '<label class="field" style="margin:0"><span>메모 (선택)</span><textarea name="memo" rows="2" maxlength="3000" placeholder="잘된 점, 고칠 점" style="min-height:64px"></textarea></label><div class="btn-row"><button type="button" class="btn ghost" data-redo><i class="ph ph-arrow-counter-clockwise"></i>다시</button><button type="button" class="btn" data-save style="flex:2"><i class="ph ph-check"></i>저장</button></div><div data-fail hidden></div></div>';
    const noteShort = () => { review.querySelector('[data-short-take]')?.remove(); const short = VZ.shortTakeNote?.(res.durationSeconds, state.songId); if (short) review.querySelector('[data-p]')?.insertAdjacentHTML('afterend', short); };
    noteShort();
    // 연결 곡 changed on this step: the title follows while it is still the one suggested here, and so does the short-take note.
    state.songChanged = () => { if (!state.result || state.saved) return; const input = review.querySelector('[name=name]'); if (input && input.value === defName) { defName = nameFor(); input.value = defName; } noteShort(); };
    const tmp = {id:'preview', name:defName, type:res.type, blob:res.blob, durationSeconds:res.durationSeconds};
    const pl = M.player(review.querySelector('[data-p]'), tmp, {});
    review.querySelector('[data-redo]').onclick = async () => { if (await VZ.confirm('다시 녹음', '이번 녹음을 버리고 다시 녹음할까요?', {ok:'다시 녹음', danger:true})) { pl.destroy(); reset(); } };
    // 녹음 유형: every type, the one this recorder makes chosen (곡 녹음, or 레슨 녹음 when opened from a lesson).
    state.type = VZ.recordingType.bindField(review, lessonId ? 'lesson' : 'song');
    review.querySelector('[data-save]').onclick = () => save(pl);
  }
  async function save(pl) {
    const res = state.result, btn = review.querySelector('[data-save]'), fail = review.querySelector('[data-fail]');
    const id = state.savedId ||= VZ.uid();
    const item = {id, ...(window.VzipAccountScope?{accountOwner:res.accountOwner}:{}), name:review.querySelector('[name=name]').value.trim() || '녹음', created:state.startedAt || Date.now(), recordedDate:VZ.ymd(new Date(state.startedAt || Date.now())), dateSource:'recorded', type:res.type, source:lessonId ? 'lesson' : 'practice', songId:state.songId, song:VZ.songLabel(VZ.song(state.songId)), blob:res.blob, durationSeconds:res.durationSeconds, waveform:res.waveform, review:review.querySelector('[name=memo]').value};
    // The type chosen here is saved with the take (nothing is written when it is the one this recorder makes anyway),
    // so it is on the file before the cloud backup and goes up with it.
    const kind = state.type.kind();
    Object.assign(item, VZ.recordingType.changes(item, kind, state.type.performance()));
    btn.disabled = true; btn.textContent = '저장 중…'; fail.hidden = true;
    try {
      await M.saveBlob(item, p => { btn.textContent = '클라우드 저장 ' + p + '%'; });
      if (lessonId) VZ.change(d => { const l = d.lessons.find(x => x.id === lessonId); if (l) { l.recordings ||= []; if (!l.recordings.some(x => x.id === id)) l.recordings.push({id, note:item.review || ''}); } }, {silent:true});
      res.releaseProtection?.();state.saved = true; picker.disabled = true; pl.destroy(); // the take is stored with its song: 새 녹음 opens the picker again
      // A song's practice take: its practice time is shown and set right here (owner, 2026-11-23: "곡 녹음 연습 등록하는게 불편").
      const songPractice = !lessonId && !!state.songId && kind === 'song' && !state.type.performance();
      review.innerHTML = '<div class="card stack"><div class="row"><span class="avatar" style="background:var(--ok-soft);color:var(--ok)"><i class="ph ph-check"></i></span><div class="grow"><strong>저장했어요</strong><div class="small muted">' + esc(item.name) + ' · ' + VZ.clock(item.durationSeconds) + (window.vzipCloudSignedIn?.() ? ' · 클라우드 백업 진행' : '') + '</div></div></div><div class="btn-row">' +
        (songPractice ? '' : lessonId ? '<a class="btn secondary" href="#/lesson/' + esc(lessonId) + '">레슨으로</a>' : '<button type="button" class="btn secondary" data-log>연습 기록</button>') + '<button type="button" class="btn" data-again>새 녹음</button></div>' +
        (state.songId ? '<a class="btn ghost" href="#/song/' + esc(state.songId) + '">' + esc(VZ.songTitle(state.songId)) + ' 곡 보기</a>' : '') + '</div>';
      review.querySelector('[data-again]').onclick = reset;
      review.querySelector('[data-log]')?.addEventListener('click', () => VZ.practiceSheet({songId:state.songId, mediaIds:[id]}));
      if (songPractice) VZ.recPracticeBlock(review.querySelector('.card'), {songId:state.songId, date:item.recordedDate, mediaId:id});
      VZ.toast('녹음을 저장했어요.');
      status.textContent = '';
      // A practice take can belong to one of today's goals (made from its row, linked to today's goal for its song, or
      // picked now): app/goal-routines.js.
      // When the goal was completed with it, the time is already recorded there, so 연습 기록 gives way to 오늘.
      // Saved as 레슨 녹음 outside a lesson: the same question as everywhere — link it to that day's lesson? (asked first)
      if (!lessonId && kind === 'lesson') await VZ.recordingType.offerLessonLink([item]).catch(error => console.error(error));
      const goal = lessonId ? null : VZ.goalRecordingSaved?.({mediaId:id, goalId:state.goalId, songId:state.songId, durationSeconds:item.durationSeconds, date:item.recordedDate, autoLinkable:kind !== 'lesson' && !state.type.performance()});
      goal?.then(done => { if (done?.completed) review.querySelector('[data-log]')?.replaceWith(Object.assign(document.createElement('a'), {className:'btn secondary', href:'#/home', textContent:'오늘로'})); }).catch(error => console.error(error));
      // 디렉션별 녹음 기록 (app/issue-takes.js): from a lesson or a 지적 (#/record?issue=), offered after any goal question.
      Promise.resolve(goal).catch(() => null).then(() => VZ.issueTakes?.recorded({item, lessonId, issueId:r.query.get('issue') || '', card:review.querySelector('.card'), role:r.query.get('role') || '', point:r.query.get('point') || ''}));
    } catch (e) {
      btn.disabled = false; btn.innerHTML = '<i class="ph ph-arrow-clockwise"></i>다시 저장';
      fail.hidden = false;
      fail.innerHTML = '<p class="small" style="color:var(--danger);margin:0 0 8px">저장 실패: ' + esc(e.message) + '<br>녹음 원본은 이 화면에 보관 중이에요. 다시 저장하거나 기기로 내려받으세요.</p><button type="button" class="btn ghost block" data-dl><i class="ph ph-download-simple"></i>기기로 내려받기</button>';
      fail.querySelector('[data-dl]').onclick = () => { const url = URL.createObjectURL(res.blob); const a = document.createElement('a'); a.href = url; a.download = item.name + (res.type.includes('mp4') ? '.m4a' : '.webm'); a.click(); setTimeout(() => URL.revokeObjectURL(url), 4000); };
    }
  }
  if (!M.canRecord()) { status.textContent = '이 브라우저는 녹음을 지원하지 않아요. 전체 녹음에서 파일을 가져올 수 있어요.'; mainBtn.disabled = true; }
}});
VZ.pickSong = (value, onPick) => {
  VZ.sheet({title:'곡 선택', body:'<form id="pick-song-form">' + VZ.songSelect('song', value) + '</form>',
    foot:'<button type="submit" form="pick-song-form" class="btn block">선택 완료</button>',
    onMount:(el, close) => { const form = el.querySelector('form'); form.onsubmit = e => { e.preventDefault(); const id = VZ.readSong(form, 'song'); if (id === null) return; onPick(id); close(); }; }});
};

/* ---------- 내 곡 ---------- */
const songArUrl = value => { try { const url = new URL(String(value || '').trim()); return ['https:', 'http:'].includes(url.protocol) ? url.href : ''; } catch { return ''; } };
const songArRow = (link = {}) => '<div class="vz-ar-edit-row" data-ar-row data-id="' + esc(link.id || '') + '"><label class="field"><span>이름 (선택)</span><input type="text" data-ar-label maxlength="80" placeholder="예: 연습용 반주" value="' + esc(link.label || '') + '"></label><label class="field"><span>링크</span><input type="url" data-ar-url inputmode="url" maxlength="2000" placeholder="https://" value="' + esc(link.url || '') + '"></label><button type="button" class="icon-btn" data-remove-ar aria-label="AR 링크 삭제"><i class="ph ph-x" aria-hidden="true"></i></button></div>';
VZ.songSheet = (song, onSaved) => {
  VZ.sheet({title:song ? '곡 수정' : '곡 추가', body:'<form id="song-form"><label class="field"><span>곡 제목 <span class="req">*</span></span><input type="text" name="title" maxlength="150" required autofocus value="' + esc(song?.title || '') + '"></label><label class="field"><span>작품 / 아티스트</span><input type="text" name="show" maxlength="150" placeholder="예: 레미제라블" value="' + esc(song?.show || '') + '"></label><label class="field"><span>별칭 (쉼표로 구분)</span><input type="text" name="aliases" maxlength="300" placeholder="예: 원데이모어, One Day" value="' + esc((song?.aliases || []).join(', ')) + '"><small class="small muted">파일 이름에 별칭이 들어 있으면 가져올 때 이 곡을 추천해요.</small></label><div class="vz-ar-edit"><div class="row between"><strong>AR 레퍼런스</strong><button type="button" class="btn sm secondary" data-add-ar>+ 링크 추가</button></div><div data-ar-rows>' + (song?.arLinks || []).map(songArRow).join('') + '</div></div></form>',
    foot:'<button type="submit" form="song-form" class="btn block">' + (song ? '저장' : '곡 추가') + '</button>',
    onMount:(el, close) => {
      const form = el.querySelector('form');
      const rows = form.querySelector('[data-ar-rows]');
      const addAr = () => { rows.insertAdjacentHTML('beforeend', songArRow()); rows.lastElementChild.querySelector('[data-ar-url]').focus(); };
      form.querySelector('[data-add-ar]').onclick = addAr;
      rows.onclick = e => { const button = e.target.closest('[data-remove-ar]'); if (button) button.closest('[data-ar-row]').remove(); };
      form.onsubmit = async e => {
        e.preventDefault();
        const title = form.title.value.trim(), show = form.show.value.trim(), aliases = [...new Set(form.aliases.value.split(/[,，]/).map(x => x.trim()).filter(Boolean))].slice(0, 20);
        const arLinks = [];
        for (const row of rows.querySelectorAll('[data-ar-row]')) {
          const label = row.querySelector('[data-ar-label]').value.trim(), input = row.querySelector('[data-ar-url]'), raw = input.value.trim();
          if (!raw && !label) continue;
          const url = songArUrl(raw);
          if (!url) { input.setCustomValidity('http:// 또는 https:// 링크를 입력해 주세요.'); input.reportValidity(); input.addEventListener('input', () => input.setCustomValidity(''), {once:true}); return; }
          arLinks.push({id:row.dataset.id || VZ.uid(), label, url});
        }
        if (!title) return;
        const same = VZ.db.songs.find(s => s.id !== song?.id && s.title.trim().toLowerCase() === title.toLowerCase() && (s.show || '') === show);
        if (!song && same) { VZ.toast('이미 같은 곡이 있어요.', 'error'); return; }
        // Renaming onto another song's title and 작품 is allowed (two versions of one song), but never without saying so.
        if (same && !await VZ.confirm('같은 이름의 곡이 있어요', '"' + VZ.songLabel(same) + '" 곡이 이미 있어요. 그래도 이 이름으로 저장할까요? 두 곡은 따로 남아요.', {ok:'이 이름으로 저장'})) return;
        if (song && !VZ.song(song.id)) { VZ.toast('곡을 찾을 수 없어요. 삭제됐을 수 있어요.', 'error'); return; }
        let id = song?.id;
        const ok = VZ.change(d => { if (song) Object.assign(d.songs.find(s => s.id === song.id), {title, show, aliases, arLinks}); else { id = VZ.uid(); d.songs.push({id, title, show, aliases, arLinks, created:Date.now()}); } });
        if (ok) { close(); VZ.toast(song ? '곡을 수정했어요.' : '곡을 추가했어요.'); onSaved?.(id); }
      };
    }});
};
let songQ = '', songSort = 'recent', songView = 'all'; // opens on 전체 (owner, 2026-12-30); search, sort and tab stay as chosen while the app is open (coming back from a song keeps them)
/* v4 IA: 내 곡 holds two views, 곡별 (#/songs) and 전체 녹음 (#/library, formerly the 보관함 tab). Same routes, no data change.
 * 전체 녹음 keeps this switch; 내 곡 (new design, 2026-11-27) reaches it from the 전체 녹음 row under the song list. */
VZ.songsSwitch = active => '<nav class="vz-songs-switch" aria-label="내 곡 보기">' +
  [['songs', '곡별'], ['library', '전체 녹음']].map(([route, label]) => '<a href="#/' + route + '"' + (route === active ? ' aria-current="page"' : '') + '>' + label + '</a>').join('') + '</nav>';
/* 내 곡 (new design, 2026-11-27 · scratchpad SongsShine): 연습 중 · 전체 · 보관 tabs, the stage song as a purple card,
 * one white card of songs (three lines each, no picture) and a card with 전체 녹음 and 나의 공연. It only reads:
 *   tabs     연습 중 = every song not set to 보류 (repertoire status 'paused'), 전체 = all, 보관 = the 보류 songs —
 *            on top of the 필터 sheet (상태 · 정렬 · 초기화) and the search, which work as before
 *   무대 곡   the next 무대 (the home's rule, VzipStudentHomeModel.nextStage, this account's 공연 only) and its first
 *            linked song when that song is in the list; it opens the song like a row does
 *   a row    title · when it was last sung (VZ.songActivity) / 작품 · 배역 · 악보 기준 음역 (song.vocalRange) /
 *            숙제 when open homework is on it, the 성장 verdict of the song (VZ.growthSong, the 성장 › 곡 word) or 첫 녹음 전,
 *            the 레퍼토리 상태 when there is room, then 녹음 n · 이번 주 n번 (days sung since Monday) */
// 부르는 곡 (not '연습 중': that is also a 레퍼토리 상태 in the 필터) · 전체 · 보류 (the status's own word, not '보관').
const SONG_VIEWS = [['active', '부르는 곡'], ['all', '전체'], ['archived', '보류']];
const SONG_SORTS = {recent:'최근 연습순', name:'이름순', created:'최근 등록순', skill:'숙련도순'};
const songSvg = (d, size = 18, width = 2.2) => '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + width + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + d + '</svg>';
const SONG_ICON = {search:songSvg('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>'), plus:songSvg('<path d="M12 5v14M5 12h14"/>'),
  // 🎲 the same die as home's 랜덤 (design-system/student-home-html.js ICON.dice).
  dice:songSvg('<rect x="4" y="4" width="16" height="16" rx="3.5"/><circle cx="9" cy="9" r="1.1" fill="currentColor"/><circle cx="15" cy="15" r="1.1" fill="currentColor"/><circle cx="15" cy="9" r="1.1" fill="currentColor"/><circle cx="9" cy="15" r="1.1" fill="currentColor"/>'),
  down:songSvg('<path d="M6 9l6 6 6-6"/>', 14, 2.4), play:'<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg>'};
const songStar = (x, y, size, delay, duration) => '<span class="vz-st-tw" style="left:' + x + ';top:' + y + 'px;animation-delay:' + delay + 's;animation-duration:' + duration + 's"><svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 1.5c.6 5.4 3.1 9.9 10.5 10.5-7.4.6-9.9 5.1-10.5 10.5C11.4 17.1 8.9 12.6 1.5 12 8.9 11.4 11.4 6.9 12 1.5z" fill="#fff"/></svg></span>';
const songDot = (x, y, size, delay, duration) => '<span class="vz-st-dot" style="left:' + x + ';top:' + y + 'px;width:' + size + 'px;height:' + size + 'px;animation-delay:' + delay + 's;animation-duration:' + duration + 's"></span>';
/** Three stars and three dots on the stage card (decoration only; still under 동작 줄이기, app/songs-tab.css). */
const SONG_SPARKLE = '<span class="vz-st-spark" aria-hidden="true">' + songStar('42%', 14, 8, 0, 2.4) + songStar('58%', 58, 6, .8, 2.1) + songStar('68%', 18, 5, 1.5, 2.6) +
  songDot('32%', 70, 3, .4, 2) + songDot('76%', 74, 2, 1.1, 2.2) + songDot('6%', 16, 2, 1.8, 2.7) + '</span>';
const songDayMs = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) ? Date.parse(s + 'T12:00:00Z') : NaN;
const songDays = (from, to) => Math.round((songDayMs(to) - songDayMs(from)) / 864e5);
/** "오늘" · "어제" · "3일 전" · "2주 전" · "5개월 전" from the day a song was last sung. */
const songAgo = (date, today) => { const n = songDays(date, today); if (!(n >= 0)) return ''; return n === 0 ? '오늘' : n === 1 ? '어제' : n < 7 ? n + '일 전' : n < 30 ? Math.floor(n / 7) + '주 전' : n < 365 ? Math.floor(n / 30) + '개월 전' : Math.floor(n / 365) + '년 전'; };
/** The stage card's when: "토 14:00 · D-3" this week, "12.5 (금) · D-8" later. */
const songStageWhen = (date, time, today) => {
  const n = songDays(today, date), d = new Date(songDayMs(date));
  if (!(n >= 0)) return '';
  const dow = '일월화수목금토'[d.getUTCDay()], day = n === 0 ? '오늘' : n === 1 ? '내일' : n < 7 ? dow : (d.getUTCMonth() + 1) + '.' + d.getUTCDate() + ' (' + dow + ')';
  return day + (time ? ' ' + time : '') + ' · ' + (n === 0 ? 'D-day' : 'D-' + n);
};
/** A word of the song's 성장 verdict (app/growth-song-model.js): the first measure that moved, else the state itself. */
const SONG_METRIC = {intonation:'음정', stability:'음정 안정', phrase:'호흡', high:'고음'};
const songVerdict = v => {
  const moved = state => SONG_METRIC[Object.keys(SONG_METRIC).find(id => v?.report?.[id]?.state === state)];
  const better = moved('better'), worse = moved('worse');
  switch (v?.state) {
    case 'better': return better ? {chip:better + ' 좋아짐', line:better + '이 좋아졌어요'} : {chip:'좋아진 방향', line:'좋아진 방향이에요'};
    case 'worse': return worse ? {chip:worse + '이 아쉬워요', line:worse + '이 아쉬워요'} : {chip:'아쉬운 방향', line:'아쉬운 방향이에요'};
    case 'mixed': return {chip:'엇갈림', line:'좋아진 곳과 아쉬운 곳이 있어요'};
    case 'similar': return {chip:'비슷함', line:'처음과 비슷해요'};
    case 'hold': return {chip:'판정 보류', line:'판정 보류'};
    default: return null;
  }
};
/** Recordings per song, all recordings, and the days each song was sung this week (Monday to today). Reads only. */
const songStats = (media, today) => {
  const db = VZ.db, gone = new Set((db.deleted?.media || []).map(String)), live = media.filter(m => m && !gone.has(String(m.id)));
  const t = songDayMs(today), monday = Number.isFinite(t) ? new Date(t - ((new Date(t).getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10) : today;
  const count = new Map(), week = new Map();
  const mark = (id, date) => { if (!id || !date || date < monday || date > today) return; if (!week.has(id)) week.set(id, new Set()); week.get(id).add(date); };
  for (const m of live) { if (m.songId) count.set(m.songId, (count.get(m.songId) || 0) + 1); mark(m.songId, VZ.media?.dateOf?.(m) || ''); }
  for (const p of db.practices || []) mark(p?.songId, p?.date);
  for (const l of db.lessons || []) if ((VZ.lessonStatus?.(l) || 'done') === 'done') for (const id of (VZ.lessonSongIds?.(l) || [l.songId])) mark(id, l.date);
  const homework = new Set(), goneTasks = new Set(db.deleted?.assignments || []);
  for (const task of db.assignments || []) if (task && !goneTasks.has(task.id) && (VZ.taskInPeriod ? VZ.taskInPeriod(task, today) : task.status !== 'done')) { const id = VZ.taskSongId?.(task) || task.songId; if (id) homework.add(id); }
  return {total:live.length, count, week, homework};
};
// 🎲 랜덤 (owner, 2026-12-06: "내 곡에도 랜덤 넣어줘"): the same roulette as home's 오늘 부를 곡 랜덤 (app/song-roulette.js),
// always here, since home shows it only on days it has picks. With no songs the roulette itself says to add one.
VZ.route('songs', {title:'내 곡', tab:'songs', noSettings:true, actions:() => '<button type="button" class="icon-btn vz-st-round" data-song-random aria-label="랜덤으로 부를 곡 고르기">' + SONG_ICON.dice + '</button><button type="button" class="icon-btn vz-st-round" data-song-search aria-label="곡 검색" aria-pressed="false">' + SONG_ICON.search + '</button><button type="button" class="icon-btn vz-st-round" data-add-song aria-label="곡 추가">' + SONG_ICON.plus + '</button>', render() {
  return '<div class="vz-st" data-songs-tab><nav class="vz-st-tabs" aria-label="곡 보기">' + SONG_VIEWS.map(([key, label]) => '<button type="button" data-song-view="' + key + '" aria-pressed="' + (key === songView) + '"><span>' + label + '</span></button>').join('') + '</nav>' +
    '<div data-song-stage></div>' +
    '<div class="vz-st-head" data-song-head><h2 data-song-count></h2><div class="vz-st-tools"><button type="button" class="vz-st-tool" data-song-filter aria-label="곡 필터" aria-pressed="false"><span data-song-filter-label>필터</span>' + SONG_ICON.down + '</button><button type="button" class="vz-st-tool" data-song-sort aria-label="정렬 기준"><span data-song-sort-label>' + SONG_SORTS[songSort] + '</span>' + SONG_ICON.down + '</button></div></div>' +
    '<div hidden data-repertoire-filter>' + (VZ.repertoire?.toolbar() || '') + '</div><div data-l></div>' +
    '<nav class="vz-st-more" aria-label="녹음과 공연"><a href="#/library" data-songs-library><span><b>전체 녹음</b> <span class="vz-st-more-meta" data-songs-total></span></span><span class="vz-st-more-go" aria-hidden="true">›</span></a>' +
    '<a href="#/performances" data-songs-performances><span><b>나의 공연</b> <span class="vz-st-more-meta" data-songs-shows></span></span><span class="vz-st-more-go" aria-hidden="true">›</span></a>' +
    (VZ.songRestore ? '<a href="#/deleted-songs" data-songs-deleted><span><b>지워진 곡 되살리기</b></span><span class="vz-st-more-go" aria-hidden="true">›</span></a>' : '') + '</nav></div>';
}, async mount(main, r) {
  const top = sel => document.querySelector('#top ' + sel);
  top('[data-add-song]').onclick = () => VZ.songSheet(null, id => VZ.nav('#/song/' + id));
  const dice = top('[data-song-random]'); if (dice) { dice.hidden = !VZ.songRoulette; dice.onclick = () => VZ.songRoulette?.(); }
  if (r.query.get('add')) { history.replaceState(null, '', '#/songs'); VZ.songSheet(null, id => VZ.nav('#/song/' + id)); }
  let sort = songSort, media = M.cached(), loaded = false, verdicts = new Map();
  // 최근 연습곡 card left 내 곡 (화면 지도 정리, 2026-11-26): home has 오늘 부를 곡 and 지금 할 것 '이어서 연습하기'.
  const l = main.querySelector('[data-l]'), stageHost = main.querySelector('[data-song-stage]'), head = main.querySelector('[data-song-head]');
  const judge = () => { try { verdicts = VZ.growthSong?.verdicts?.(media) || new Map(); } catch (error) { console.error(error); verdicts = new Map(); } };
  const draw = () => {
    const db = VZ.db, today = VZ.today(), act = VZ.songActivity(media), term = songQ.trim().toLowerCase(), stats = songStats(media, today);
    const stateSelect = main.querySelector('[data-rep-filter]');
    const filter = main.querySelector('[data-song-filter]'), filtered = !!stateSelect?.value;
    if (filter) { filter.setAttribute('aria-pressed', String(filtered || sort !== 'recent')); const label = main.querySelector('[data-song-filter-label]'); if (label) label.textContent = filtered ? stateSelect.selectedOptions?.[0]?.text || '필터' : '필터'; }
    const sortLabel = main.querySelector('[data-song-sort-label]'); if (sortLabel) sortLabel.textContent = SONG_SORTS[sort];
    top('[data-song-search]')?.setAttribute('aria-pressed', String(!!term));
    main.querySelectorAll('[data-song-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.songView === songView)));
    // 전체 녹음 n개 · 나의 공연 예정 n · 지난 n
    const total = main.querySelector('[data-songs-total]'); if (total) total.textContent = loaded || media.length ? stats.total + '개' : '';
    const shows = VZ.repertoire?.shows?.() || [], coming = shows.filter(p => (p.status || 'preparing') === 'preparing').length, past = shows.filter(p => p.status === 'completed').length;
    const showsMeta = main.querySelector('[data-songs-shows]'); if (showsMeta) showsMeta.textContent = [coming ? '예정 ' + coming : '', past ? '지난 ' + past : ''].filter(Boolean).join(' · ');
    if (!db.songs.length) {
      head.hidden = true; stageHost.innerHTML = '';
      l.innerHTML = VZ.empty('music-notes', '곡을 추가하면 녹음·레슨·디렉션을 곡별로 모아볼 수 있어요.', '<button class="btn sm" data-add-first>첫 곡 추가</button>'); l.querySelector('[data-add-first]').onclick = () => VZ.songSheet(null, id => VZ.nav('#/song/' + id)); return;
    }
    head.hidden = false;
    const newest = new Map(VZ.songsNewest().map((s, i) => [s.id, i]));
    const archived = s => VZ.repertoire?.status?.(s) === 'paused';
    const list = db.songs.filter(s => (songView === 'all' || (songView === 'archived') === archived(s)) && (!term || (s.title + ' ' + (s.show || '') + ' ' + (VZ.repertoire?.role(s) || '')).toLowerCase().includes(term)) && (!VZ.repertoire || VZ.repertoire.matches(s)));
    list.sort(sort === 'skill' ? (a, b) => (VZ.repertoire?.score(b) || 0) - (VZ.repertoire?.score(a) || 0) : sort === 'created' ? (a, b) => newest.get(a.id) - newest.get(b.id) : sort === 'name' ? (a, b) => a.title.localeCompare(b.title, 'ko') : (a, b) => String(act.get(b.id) || '').localeCompare(String(act.get(a.id) || '')) || a.title.localeCompare(b.title, 'ko'));
    main.querySelector('[data-song-count]').textContent = (SONG_VIEWS.find(([key]) => key === songView)?.[1] || '') + ' ' + list.length + '곡';
    // 무대 곡: the next stage's first linked song, when it is in this list (then it is the card, not a row).
    let stage = null;
    try {
      const next = window.VzipStudentHomeModel?.nextStage?.({songs:db.songs, performances:shows}, today);
      const song = next && (next.songLinks || []).map(link => list.find(s => s.id === link?.songId)).find(Boolean);
      if (song) stage = {song, next};
    } catch (error) { console.error(error); }
    const rows = stage ? list.filter(s => s !== stage.song) : list;
    if (stage) {
      const s = stage.song, v = songVerdict(verdicts.get(s.id)?.now), n = stats.count.get(s.id) || 0;
      const line = v?.line || (loaded && !n ? '아직 녹음이 없어요' : stage.next.title || '');
      stageHost.innerHTML = '<a class="vz-st-stage" href="#/song/' + encodeURIComponent(s.id) + '" data-stage-song="' + esc(s.id) + '">' + SONG_SPARKLE +
        '<span class="vz-st-stage-copy"><span class="vz-st-eyebrow">' + esc(['무대 곡', songStageWhen(stage.next.date, stage.next.time, today)].filter(Boolean).join(' · ')) + '</span><strong class="vz-st-stage-title">' + esc(s.title) + '</strong>' +
        (line ? '<span class="vz-st-stage-line">' + esc(line) + '</span>' : '') + '</span><span class="vz-st-play" aria-hidden="true">' + SONG_ICON.play + '</span></a>';
    } else stageHost.innerHTML = '';
    const row = s => {
      const n = stats.count.get(s.id) || 0, week = stats.week.get(s.id)?.size || 0, v = songVerdict(verdicts.get(s.id)?.now), status = VZ.repertoire?.statusLabel(s) || '';
      const chips = [];
      if (stats.homework.has(s.id)) chips.push('<span class="vz-st-chip is-line">디렉션</span>');
      if (v) chips.push('<span class="vz-st-chip" data-song-verdict>' + esc(v.chip) + '</span>');
      else if (loaded && !n) chips.push('<span class="vz-st-chip">첫 녹음 전</span>');
      // The 레퍼토리 상태 when there is room — not 연습 중 on the 연습 중 tab, which already says it.
      if (status && chips.length < 2 && !(songView === 'active' && VZ.repertoire?.status?.(s) === 'practicing')) chips.push('<span class="vz-st-chip is-line vz-song-status">' + esc(status) + '</span>');
      const range = s.vocalRange?.low && s.vocalRange?.high ? '<span class="vz-st-range">' + esc(s.vocalRange.low + '–' + s.vocalRange.high) + '</span>' : '';
      const sub = [s.show, VZ.repertoire?.role(s)].filter(Boolean).map(esc).concat(range ? [range] : []).join(' · ');
      const counts = loaded || media.length ? '녹음 ' + n + (week ? ' · 이번 주 ' + week + '번' : '') : '';
      return '<a class="item vz-song-row" href="#/song/' + encodeURIComponent(s.id) + '"><span class="vz-st-line1"><span class="item-title">' + esc(s.title) + '</span><span class="vz-st-when">' + esc(songAgo(act.get(s.id), today)) + '</span></span>' +
        (sub ? '<span class="item-sub">' + sub + '</span>' : '') + (chips.length || counts ? '<span class="vz-st-line3">' + chips.join('') + (counts ? '<span class="vz-st-counts">' + counts + '</span>' : '') + '</span>' : '') + '</a>';
    };
    const none = term || stateSelect?.value ? VZ.empty('magnifying-glass', '조건에 맞는 곡이 없어요.')
      : songView === 'archived' ? VZ.empty('archive', '보류한 곡이 없어요. 곡의 레퍼토리 상태를 보류로 두면 여기에 모여요.')
      : VZ.empty('music-notes', '부르는 곡이 없어요. 보류한 곡은 보류 탭에 있어요.');
    l.innerHTML = rows.length ? '<div class="list vz-song-list">' + rows.map(row).join('') + '</div>' : stage ? '' : none;
  };
  VZ.repertoire?.wireList(main, draw);
  main.querySelectorAll('[data-song-view]').forEach(b => { b.onclick = () => { songView = b.dataset.songView; draw(); }; });
  top('[data-song-search]').onclick = () => VZ.collectionSearch('곡 검색', '곡명·작품·배역 검색', songQ, value => { songQ = value; draw(); });
  const pickSort = () => VZ.collectionChoice('정렬 기준', Object.entries(SONG_SORTS), sort, value => { sort = songSort = value; draw(); });
  main.querySelector('[data-song-sort]').onclick = pickSort;
  main.querySelector('[data-song-filter]').onclick = () => {
    const select = main.querySelector('[data-rep-filter]'); if (!select) return;
    VZ.sheet({title:'곡 필터', body:'<div class="vz-choice-list"><button type="button" class="vz-choice" data-filter-status>상태 <span>' + esc(select.selectedOptions[0]?.text || '전체 상태') + ' ›</span></button><button type="button" class="vz-choice" data-filter-sort>정렬 <span>' + esc(SONG_SORTS[sort]) + ' ›</span></button><button type="button" class="vz-choice" data-filter-reset>필터 초기화</button></div>', onMount:(sheet, close) => {
      sheet.querySelector('[data-filter-status]').onclick = () => { close(); VZ.collectionChoice('상태 선택', [...select.options].map(o => [o.value, o.value ? o.text : '전체 상태']), select.value, value => { select.value = value; select.dispatchEvent(new Event('change')); }); };
      sheet.querySelector('[data-filter-sort]').onclick = () => { close(); pickSort(); };
      sheet.querySelector('[data-filter-reset]').onclick = () => { select.value = ''; sort = songSort = 'recent'; select.dispatchEvent(new Event('change')); close(); draw(); };
    }});
  };
  if (media.length) judge();
  draw(); media = await M.list().catch(() => media); loaded = true; judge(); if (l.isConnected) draw();
}});

/* ---------- 곡 상세 ---------- */
let songTab = 'media', songSynced = null, songSelecting = false;
// 녹음 화면 (#/take/<id>, app/recording-detail.js) opened from this list: 뒤로 comes back to the same rows and place.
let songBack = null;
VZ.songListReturn = {take:() => { const b = songBack; songBack = null; return b; }, clear:() => { songBack = null; }};
VZ.route('song', {title:'곡 상세', tab:'songs', back:true, noAutoRefresh:true,
  leave(){ window.removeEventListener('vzip:data-changed', songSynced); songSynced = null; songTab = 'media'; songSelecting = false; VZ.lyricsMemo?.close(); document.querySelector('.vz-collection-record')?.setAttribute('href','#/record'); VZ.mediaSelection?.hideSongAction(); },
  actions:r => VZ.song(r.params[0]) ? (VZ.recordHandoffButton?.(r.params[0]) || '') + '<button type="button" class="icon-btn" data-song-menu aria-label="곡 수정·삭제"><i class="ph ph-dots-three-outline"></i></button>' : '',
  render(r) {
    const s = VZ.song(r.params[0]);
    if (!s) return VZ.empty('music-notes', '곡을 찾을 수 없어요. 삭제됐을 수 있어요.', '<a class="btn sm" href="#/songs">내 곡으로</a>');
    const tabs = [['media', '녹음'], ['lyrics', '가사'], ['scores', '악보'], ['timeline', '활동 기록'], ['ar', '레퍼런스']];
    // #/song/<id>?tab=ar opens on that tab (성장 › 결과 리포트 links to the song's MR files this way).
    const asked = r.query?.get('tab');
    if (asked && tabs.some(([k]) => k === asked)) songTab = asked;
    // The page header already says 곡 상세: the card shows the title, 작품 / 아티스트 and the totals.
    return '<div class="song-head vz-song-detail-hero"><strong class="vz-song-detail-title">' + esc(s.title) + '</strong><span class="vz-song-detail-sub" data-song-show' + (s.show ? '' : ' hidden') + '>' + esc(s.show || '') + '</span><span class="vz-song-detail-summary" data-summary></span>' +
      // UI 정리 3차: how the song is going (성장 › 곡 하나), one tap from the song — in the card's corner, so the tabs stay high.
      // 큰 정리 2번: the song's growth in ONE line — its 한마디 (the verdict every 성장 screen shares) · 곡 분석 › (the song screen;
      // the 녹음 tab's link has the same words and goes to the same page).
      '<a class="vz-song-hero-btn" href="#/growth-song/' + encodeURIComponent(s.id) + '" data-song-hero-growth><i class="ph ph-chart-line-up" aria-hidden="true"></i><span data-song-growth-word hidden></span><span>곡 분석</span><i class="ph ph-caret-right" aria-hidden="true"></i></a></div>' +
      '<div data-repertoire></div><div data-score-points></div><div data-song-issues></div><div class="seg song-tabs" role="tablist">' + tabs.map(([k, v]) => '<button type="button" role="tab" data-tab="' + k + '" aria-pressed="' + (songTab === k) + '" aria-selected="' + (songTab === k) + '"><span>' + v + '</span></button>').join('') + '</div><div data-body></div>';
  },
  async mount(main, r) {
    const s = VZ.song(r.params[0]); if (!s) return;
    // The ?tab= of the address is read once (render): a reload or 뒤로 opens the song as usual afterwards.
    if (r.query?.has('tab')) { try { history.replaceState(history.state, '', '#/song/' + encodeURIComponent(s.id)); } catch {} }
    // &add=score / &add=mr (with ?tab=scores / ?tab=ar): the tab opens with its upload sheet — 악보 올리기 from the 🎲 룰렛
    // (app/song-roulette.js) and MR 올리기 from the score viewer (app/score-audio.js). Once, on arriving.
    let adding = r.query?.get('add') || '';
    document.querySelector('.vz-collection-record')?.setAttribute('href','#/record?song='+encodeURIComponent(s.id));
    // `s` is the song as it was when this screen opened. Synced data replaces VZ.db, so anything shown or saved reads the
    // current song by id; for a song deleted on another device the screen says so instead of writing it back.
    const live = () => VZ.song(s.id) || (VZ.render(), null);
    const head = cur => { main.querySelector('.vz-song-detail-title').textContent = cur.title; const show = main.querySelector('[data-song-show]'); show.textContent = cur.show || ''; show.hidden = !cur.show; };
    const refresh = () => {
      const cur = VZ.song(s.id); if (!cur) { VZ.render(); return; }
      head(cur);
      if (!selectionTouched) { VZ.mediaSelection?.clear(); draw(); } // a selection the user made is kept, as after loading the list
    };
    document.querySelector('[data-song-menu]')?.addEventListener('click', () => VZ.menu({title:(VZ.song(s.id) || s).title, body:'<div class="list"><button type="button" class="item" data-e><i class="ph ph-pencil-simple"></i><span class="item-main">곡 정보 수정</span></button><button type="button" class="item" data-rep-menu><i class="ph ph-music-notes"></i><span class="item-main">나의 레퍼토리 설정</span></button><button type="button" class="item" data-d style="color:var(--danger)"><i class="ph ph-trash"></i><span class="item-main">곡 삭제</span></button></div>',
      onMount:(el, close) => {
        el.querySelector('[data-e]').onclick = () => { close(); const cur = live(); if (cur) VZ.songSheet(cur, refresh); };
        el.querySelector('[data-rep-menu]').onclick = () => { close(); VZ.menu({title:'나의 레퍼토리', body:'<div class="list">' + [['status','상태'],['skills','숙련도'],['keys','키 정보'],['take','대표 테이크'],['memo','메모']].map(([k,label]) => '<button type="button" class="item" data-rep="' + k + '"><span class="item-main">' + label + '</span></button>').join('') + '</div>', onMount:(panel,done) => panel.querySelectorAll('[data-rep]').forEach(button => button.onclick = () => { done(); if (button.dataset.rep === 'take') VZ.repertoire?.chooseTake?.(s.id); else VZ.repertoire?.edit?.(s.id,button.dataset.rep); })}); };
        el.querySelector('[data-d]').onclick = async () => {
          close();
          const cur = live(); if (!cur) return;
          if (!await VZ.confirm('곡 삭제', '"' + cur.title + '" 곡을 목록에서 삭제할까요? 녹음·연습·레슨 기록은 지워지지 않고 "곡 미지정"으로 남아요.', {ok:'삭제', danger:true})) return;
          if (VZ.change(d => { d.songs = d.songs.filter(x => x.id !== s.id); }, {silent:true})) { VZ.toast('곡을 삭제했어요. 기록은 남아 있어요.'); VZ.nav('#/songs'); }
        };
      }}));
    const body = main.querySelector('[data-body]');
    let media = M.cached().filter(m => m.songId === s.id), selectionTouched = false;
    // 녹음 draws 50 rows at a time (더 보기, or scrolling near the end of the list). The list is built once: a redraw that
    // changes nothing that is shown leaves the rows alone, with their selection, open player and scroll position.
    const PAGE = 50, SEP = '\u0002';
    let shown = PAGE, built = '', mediaList = [], syncMedia = null, watcher = null, practices = [], lessons = [];
    // Back from a recording's 녹음 screen: the same rows (as many as were drawn) and the same place.
    const back = VZ.songListReturn.take(), returning = back?.id === s.id && songTab === 'media';
    if (returning) shown = Math.max(PAGE, back.shown || PAGE);
    const fb = l => l.songFeedback?.[s.id] || l.feedback || '';
    /** The lesson or practice record a recording belongs to, if any. */
    const linked = m => {
      const lesson = lessons.find(l => (l.recordings || []).some(x => x.id === m.id));
      if (lesson) return {kind:'lesson', date:lesson.date, summary:fb(lesson) || '피드백 미작성', minutes:'', rating:''};
      const practice = practices.find(p => (p.mediaIds || []).includes(m.id));
      if (practice) return {kind:'practice', date:practice.date, summary:practice.memo || '메모 없음', minutes:VZ.minutes(VZ.practiceMinutes(practice)), rating:practice.rating ? '★'+practice.rating : ''};
      return null;
    };
    /** What the first n rows show: used to tell whether a redraw would change anything on screen. */
    const signature = (list, n) => [(VZ.song(s.id) || s).title, list.length, ...list.slice(0, n).map(m => { const record = linked(m); return VZ.mediaRow(m) + (record ? record.kind + record.date : ''); })].join(SEP);
    const draw = () => {
      const db = VZ.db;
      practices = db.practices.filter(p => p.songId === s.id && !VZ.practiceHidden?.(p)).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      lessons = db.lessons.filter(l => VZ.lessonSongIds(l).includes(s.id) || l.songFeedback?.[s.id]).sort((a, b) => VZ.lessonSort(b, a));
      const tasks = db.assignments.filter(t => VZ.taskSongId(t) === s.id);
      const minutes = VZ.sumMinutes(VZ.timeEntries(media).filter(e => e.songId === s.id && !e.training));
      main.querySelector('[data-summary]').textContent = [minutes ? '연습 ' + VZ.minutes(minutes) : '', practices.length ? '기록 ' + practices.length + '회' : '', media.length ? '녹음 ' + media.length + '개' : '', (n => n ? '레슨 ' + n + '회' : '')(lessons.filter(l => VZ.lessonStatus(l) === 'done').length)].filter(Boolean).join(' · ') || '아직 기록이 없어요';
      VZ.repertoire?.songPanel(main.querySelector('[data-repertoire]'), VZ.song(s.id) || s, media);
      main.querySelectorAll('[data-tab]').forEach(b => { b.setAttribute('aria-pressed', String(b.dataset.tab === songTab)); b.setAttribute('aria-selected', String(b.dataset.tab === songTab)); });
      if (songTab === 'media') {
        const visible = media.slice().sort((a,b) => String(M.dateOf(b) || '').localeCompare(String(M.dateOf(a) || '')) || (b.created || 0) - (a.created || 0));
        shown = Math.max(PAGE, shown);
        const count = Math.min(shown, visible.length), next = signature(visible, count);
        if (next === built && body.querySelector('[data-song-media]')) {
          // Nothing shown has changed: keep the rows, and let them (and the rows still to come) use the fresh list.
          mediaList.splice(0, mediaList.length, ...visible);
          syncMedia?.(); VZ.mediaSelection?.showSongAction();
          VZ.bestTakeCard?.song(body.querySelector('[data-best-take-card]'), VZ.song(s.id) || s, visible);
          return;
        }
        watcher?.disconnect(); watcher = null;
        built = next; shown = count; mediaList = visible;
        // Nothing is ticked to begin with, and there are no boxes until 선택 is pressed (선택 모드: 전체선택, the row boxes
        // and 보컬 분석하기 once recordings are chosen; 완료 leaves it). The 곡 분석 link is always here.
        // 베스트 테이크 후보 (app/best-take-card.js): 대표 테이크 and up to three suggested takes, above the list.
        body.innerHTML = (visible.length ? '<div data-best-take-card></div>' : '') + '<div class="vz-song-section"><div class="vz-song-section-title"><h2>녹음 <span>' + visible.length + '</span></h2>' + (visible.length ? '<button type="button" class="vz-song-select-toggle" data-select-mode aria-pressed="false">선택</button>' : '') + '</div>' + (visible.length ? '<a class="vz-song-lab" href="#/growth-song/' + encodeURIComponent(s.id) + '">곡 분석<i class="ph ph-caret-right" aria-hidden="true"></i></a>' : '') + '</div>' +
          (visible.length ? '<div class="vz-song-select-row" data-select-row hidden><label><input type="checkbox" data-all aria-label="녹음 전체선택"> <span data-all-label>전체선택</span></label><div class="vz-song-selection-actions"><span data-selected-count>선택 0개</span></div></div><div class="vz-song-media-list" data-r data-song-media></div><button type="button" class="btn secondary block vz-song-more-rows" data-more-rows hidden></button>' : VZ.empty('waveform', '이 곡의 녹음이 없어요.', '<a class="btn sm" href="#/record?song=' + encodeURIComponent(s.id) + '">녹음 시작</a>'));
        const host = body.querySelector('[data-song-media]');
        if (host) {
          const all = body.querySelector('[data-all]'), allLabel = body.querySelector('[data-all-label]'), more = body.querySelector('[data-more-rows]');
          const modeButton = body.querySelector('[data-select-mode]'), selectRow = body.querySelector('[data-select-row]');
          const setSelecting = on => {
            songSelecting = on;
            host.toggleAttribute('data-selecting', on); selectRow.hidden = !on;
            modeButton.textContent = on ? '완료' : '선택'; modeButton.setAttribute('aria-pressed', String(on));
            if (!on) { VZ.mediaSelection?.clear(); selectionTouched = false; syncMedia?.(); }
          };
          modeButton.onclick = () => setSelecting(!songSelecting);
          const decorate = (row, item) => {
            // The row says what the recording is (녹음 유형, or 공연) and, after it, its own short name when it has one: on
            // the song's page the song title is not repeated, and a name that is only the date says nothing the line under
            // it does not ("곡 제목 2026-11-01" → "곡 녹음"; "곡 제목 2026-11-09 2" → "곡 녹음 2"; "갈라 리허설" stays).
            const name = row.querySelector('.vz-record-name'), label = M.label(item), title = (VZ.song(s.id) || s).title;
            const rest = (title && label.startsWith(title) ? label.slice(title.length) : label).replace(/^[\s·\-–—_,:]+/, '').trim();
            const dated = rest.match(/^\d{4}[-.]\d{1,2}[-.]\d{1,2}(?:\s+(\d+))?$/);
            const short = dated ? dated[1] || '' : rest === title ? '' : rest;
            const kind = M.recordingCategory(item), record = linked(item), word = M.recordingTypeName(kind);
            name.textContent = word + (short ? (dated ? ' ' : ' · ') + short : ''); name.title = label;
            // The date line keeps the date, length and the rest; the 녹음 유형 is in the title now, 공연 in a chip.
            const sub = row.querySelector('.item-sub');
            if (sub) sub.textContent = sub.textContent.split(' · ').map(part => part === word + '·가져옴' ? '가져옴' : part).filter(part => part !== word && part !== '공연').join(' · ');
            // Chips: 공연 when the recording carries that tag; 연습 기록 · 레슨 기록 only when a record really holds it
            // (the 녹음 screen opens that record).
            const chip = (cls, text) => { const c = document.createElement('span'); c.className = 'vz-song-kind ' + cls; c.textContent = text; row.querySelector('.item-title').append(c); };
            if (M.isPerformance(item)) chip('performance', '공연');
            if (record) chip(record.kind, record.kind === 'lesson' ? '레슨 기록' : '연습 기록');
            const chev = row.querySelector('.chev'); if (chev) chev.className = 'ph ph-caret-right chev';
            row.querySelector('[data-toggle]')?.removeAttribute('aria-expanded');
          };
          const add = items => {
            host.insertAdjacentHTML('beforeend', items.map(VZ.mediaRow).join(''));
            [...host.children].slice(-items.length).forEach((row, i) => decorate(row, items[i]));
          };
          const sync = () => {
            const rows = host.querySelectorAll(':scope > [data-media]').length, picked = VZ.mediaSelection?.count(host) || 0, left = mediaList.length - shown;
            body.querySelector('[data-selected-count]').textContent = '선택 ' + picked + '개';
            all.checked = rows > 0 && picked === rows; all.indeterminate = picked > 0 && picked < rows;
            // 전체선택 ticks the rows that are drawn; with more to come it says so.
            allLabel.textContent = left > 0 ? '보이는 ' + shown + '개 선택' : '전체선택';
            all.setAttribute('aria-label', left > 0 ? '보이는 녹음 ' + shown + '개 선택' : '녹음 전체선택');
            more.hidden = left <= 0; more.textContent = '더 보기 (' + Math.max(0, left).toLocaleString('ko-KR') + '개 남음)';
          };
          const grow = () => {
            // Rows are added under the ones already there: scroll position, ticked rows and an open player stay as they are.
            if (shown >= mediaList.length) return;
            const items = mediaList.slice(shown, shown + PAGE);
            shown += items.length; add(items); built = signature(mediaList, shown);
            M.prefetch(items); sync();
          };
          // A row opens the 녹음 screen (#/take/<id>, app/recording-detail.js: player, 분석 결과, 연습 기록, ⋯ menu); 뒤로 comes
          // back to these rows at the same place. In 선택 모드 a row ticks itself instead.
          host.addEventListener('click', e => {
            const toggle = e.target.closest('[data-toggle]'), row = toggle?.closest('[data-media]');
            if (!toggle || !row || !host.contains(row) || e.target.closest('.vz-media-select')) return;
            e.preventDefault(); e.stopImmediatePropagation();
            if (songSelecting) { row.querySelector('.vz-media-select')?.click(); return; }
            songBack = {id:s.id, shown, y:window.scrollY};
            VZ.nav('#/take/' + encodeURIComponent(row.dataset.media));
          }, true);
          host.addEventListener('click', e => { if (e.target.closest('.vz-media-select, [data-toggle]')) { selectionTouched = true; setTimeout(sync, 0); } }, true);
          add(mediaList.slice(0, shown));
          VZ.wireMedia(host, mediaList);
          all.onchange = () => { selectionTouched = true; VZ.mediaSelection?.selectAll(host, mediaList.slice(0, shown), all.checked); sync(); };
          more.onclick = grow;
          if (window.IntersectionObserver) {
            // Near the end of the list the next rows come by themselves. Watching again after each step asks once more, in case the button is still near.
            const near = new IntersectionObserver(entries => { if (!entries.some(e => e.isIntersecting)) return; grow(); near.unobserve(more); if (shown < mediaList.length) near.observe(more); }, {rootMargin:'600px 0px'});
            near.observe(more); watcher = near;
          }
          syncMedia = sync;
          if (songSelecting) setSelecting(true); // a redraw keeps 선택 모드
          sync();
        } else syncMedia = null;
        VZ.bestTakeCard?.song(body.querySelector('[data-best-take-card]'), VZ.song(s.id) || s, visible);
        VZ.mediaSelection?.showSongAction();
        return;
      }
      if (songTab === 'ar') {
        const current = VZ.song(s.id) || s;
        // MR files, AR links (each with its own sheet and menu: app/song-mr.js) and the original recording for note comparison.
        // 피아노 멜로디 (app/piano-melody.js) sits right under the MRs: only with a converted score, made on this device.
        body.innerHTML = '<div data-song-mr></div><div data-song-piano></div><div data-song-ar-links></div><div data-song-ar-file></div>';
        VZ.renderSongMR?.(body.querySelector('[data-song-mr]'),current,{reanalyze:true,add:adding === 'mr'});
        VZ.renderSongPiano?.(body.querySelector('[data-song-piano]'),current);
        if (adding === 'mr') adding = '';
        VZ.renderSongArLinks?.(body.querySelector('[data-song-ar-links]'),current);
        VZ.renderSongAr?.(body.querySelector('[data-song-ar-file]'),current);
        VZ.mediaSelection?.hideSongAction();
        return;
      }
      if (songTab === 'scores') {
        // The score list keeps its own host; the reference range (악보 기준 음역) sits below it.
        // 음표 악보 (app/my-score.js): 원본 / 내 버전 and the measures fixed, only with a converted score.
        body.innerHTML = '<div data-score-list></div><div data-vocal-range></div><div data-my-score></div>';
        if (VZ.renderScores) VZ.renderScores(body.querySelector('[data-score-list]'), VZ.song(s.id) || s, {add:adding === 'score'});
        if (adding === 'score') adding = '';
        VZ.vocalRangeCard?.(body.querySelector('[data-vocal-range]'), VZ.song(s.id) || s);
        VZ.renderMyScore?.(body.querySelector('[data-my-score]'), VZ.song(s.id) || s);
      }
      else if (songTab === 'lyrics') {
        const current = VZ.song(s.id) || s;
        const fields = [['lyrics','가사 원문',30000,11],['translation','한글 해석 / 번역',30000,8],['lyricNotes','발음 / 호흡 / 감정 메모',12000,7]];
        const preview = value => String(value || '').trim().replace(/\s+/g,' ').slice(0,180) || '아직 적은 내용이 없어요';
        // 가사 외우기 (app/lyrics-memo.js) takes over the tab while open; it only writes songs[].lyricsMemo.
        if (VZ.lyricsMemo?.isOpen(s.id)) { VZ.lyricsMemo.render(body, current, {onClose:draw}); return; }
        const memoEntry = VZ.lyricsMemo ? VZ.lyricsMemo.entry(current) : '', memoFirst = !!(String(current.lyrics || '').trim() || String(current.translation || '').trim());
        body.innerHTML = '<div class="vz-song-section"><h2>가사</h2></div><div class="vz-lyric-list">' + (memoFirst ? memoEntry : '') + fields.map(([key,title]) =>
          '<button type="button" class="vz-lyric-card" data-lyric="'+key+'"><span class="vz-lyric-heading"><strong>'+title+'</strong><i class="ph ph-caret-right" aria-hidden="true"></i></span><span class="vz-lyric-preview" data-lyric-preview="'+key+'">'+esc(preview(current[key]))+'</span></button>').join('') + (memoFirst ? '' : memoEntry) + '</div>';
        body.querySelector('[data-lm-open]:not([disabled])')?.addEventListener('click', () => { VZ.lyricsMemo.open(s.id); draw(); });
        body.querySelectorAll('[data-lyric]').forEach(button => button.onclick = () => {
          const [key,title,max,rows] = fields.find(([name]) => name === button.dataset.lyric);
          VZ.sheet({title, body:'<form class="vz-lyric-form"><label class="field"><span>'+title+'</span><textarea name="content" rows="'+rows+'" maxlength="'+max+'" aria-label="'+title+'"></textarea></label><p class="archive-error" role="alert"></p><button type="submit" class="btn block">저장</button></form>',
            onMount:(sheet,close) => {
              const form=sheet.querySelector('form');form.elements.content.value=(VZ.song(s.id)||s)[key]||'';
              form.onsubmit=e=>{e.preventDefault();const value=form.elements.content.value.trim();try{
                if(!VZ.change(db=>{const song=db.songs.find(x=>x.id===s.id);if(!song)throw Error('곡을 찾을 수 없어요.');song[key]=value},{silent:true}))throw Error('저장하지 못했어요. 다시 시도해 주세요.');
                body.querySelector('[data-lyric-preview="'+key+'"]').textContent=preview(value);close();if(VZ.lyricsMemo&&body.isConnected&&songTab==='lyrics')draw();VZ.toast('저장했어요.');
              }catch(error){form.querySelector('[role=alert]').textContent=error.message||String(error)}};
            }});
        });
      }
      if (songTab !== 'timeline') return;
      {
        const shows = VZ.repertoire?.showsForSong?.(s.id) || [], directions = VZ.scorePoints?.songCount ? VZ.scorePoints.songCount(s.id) : tasks.length;
        const lessonsDone = lessons.filter(l => VZ.lessonStatus(l) === 'done').length, lessonsPlanned = lessons.filter(l => VZ.lessonStatus(l) === 'scheduled').length;
        body.innerHTML =
          '<div class="vz-song-section"><h2>공연·오디션 <span>' + shows.length + '</span></h2><a class="icon-btn" href="#/performances" aria-label="공연 관리"><i class="ph ph-arrow-up-right"></i></a></div>' +
          (shows.length ? '<div class="list">' + shows.map(VZ.repertoire.showCard).join('') + '</div>' : '') +
          (!shows.length ? '<p class="small muted" style="margin:0 4px">연결된 공연·오디션 기록이 없어요.</p>' : '') +
          // The number is the hero's 레슨 n회 (lessons that took place); a planned lesson is listed as 예정 and has no feedback yet.
          '<div class="vz-song-section"><h2>레슨 기록 <span data-song-lesson-count>' + lessonsDone + (lessonsPlanned ? ' · 예정 ' + lessonsPlanned : '') + '</span></h2><button type="button" data-add-lesson-from-activity aria-label="레슨 기록 추가"><i class="ph ph-plus"></i></button></div>' +
          (lessons.length ? '<div class="list">' + lessons.map(l => '<a class="item" href="#/lesson/' + esc(l.id) + '"><span class="item-main"><span class="item-title">' + esc(VZ.dateLabel(l.date)) + ' ' + VZ.statusBadge(VZ.lessonStatus(l)) + '</span><span class="item-sub">' + esc([VZ.timeRange(l), l.place, fb(l) || (VZ.lessonStatus(l) === 'done' ? '피드백 미작성' : '')].filter(Boolean).join(' · ')) + '</span></span><i class="ph ph-caret-right chev"></i></a>').join('') + '</div>' : '<p class="small muted" style="margin:0 4px">연결된 레슨 기록이 없어요.</p>') +
          '<div class="vz-song-section"><h2>연습 기록 <span>' + practices.length + '</span></h2><button type="button" data-log-from-activity aria-label="연습 기록 추가"><i class="ph ph-plus"></i></button></div>' +
          (practices.length ? '<div class="list">' + practices.map(p => VZ.practiceRow(p)).join('') + '</div>' : '<p class="small muted" style="margin:0 4px">이 곡의 연습 기록이 없어요.</p>') +
          // 디렉션: the same number as the card above and the 디렉션 list (VZ.scorePoints.songCount), and the way to that one list.
          '<div class="vz-song-section"><h2>디렉션 <span data-song-direction-count>' + directions + '</span></h2><button type="button" data-add-task aria-label="할 일 디렉션 추가"><i class="ph ph-plus"></i></button></div>' +
          (directions ? '<div class="list"><a class="item" href="#/homework" data-song-directions><span class="item-main"><span class="item-title">디렉션 목록에서 보기</span></span><i class="ph ph-caret-right chev"></i></a></div>' : '<p class="small muted" style="margin:0 4px">이 곡의 디렉션이 없어요.</p>');
        body.querySelector('[data-add-lesson-from-activity]').onclick = () => VZ.lessonSheet({songId:s.id});
        body.querySelector('[data-log-from-activity]').onclick = () => VZ.practiceSheet({songId:s.id});
        body.querySelector('[data-add-task]').onclick = () => VZ.taskSheet({songId:s.id});
      }
    };
    // The tab bar sticks to the top: a tab chosen further down starts its list right under the bar.
    main.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => {
      VZ.mediaSelection?.hideSongAction();
      songTab = b.dataset.tab; selectionTouched = false; songSelecting = false; shown = PAGE; built = ''; watcher?.disconnect(); watcher = null; draw();
      // Keep the user's current scroll position when changing tabs.
    });
    draw();
    if (returning) requestAnimationFrame(() => { if (body.isConnected) window.scrollTo(0, back.y || 0); });
    // 레슨 지적 체크 (app/score-points.js): its card redraws itself.
    VZ.scorePoints?.card(main.querySelector('[data-score-points]'), s.id);
    // One 디렉션 card on this screen (2026-12-11): the card above lists this song's rows of the 디렉션 list itself, so the
    // separate 이 곡에서 받은 디렉션 card (app/issues.js songCard) is shown only where that card is not loaded.
    if (!VZ.scorePoints?.songRows) VZ.lessonIssues?.songCard(main.querySelector('[data-song-issues]'), s.id);
    // Data from another device arrives as vzip:data-changed. This screen is not re-rendered in the background (selection,
    // open tab), so it redraws itself in place, unless that would interrupt typing, an open sheet, a selection or playback:
    // then the title is refreshed now and the list on its next draw.
    window.removeEventListener('vzip:data-changed', songSynced);
    songSynced = e => {
      if (!body.isConnected) { window.removeEventListener('vzip:data-changed', songSynced); return; }
      if (e.detail?.source === 'v6') return; // this app's own save redraws where it was made
      const cur = VZ.song(s.id), active = main.contains(document.activeElement) && document.activeElement.matches('input,textarea,select');
      const held = document.querySelector('.sheet-back') || active || main.dataset.dirty || body.querySelector('.media-open:not([hidden]), audio, video, iframe') || M.playing?.() || VZ.lyricsMemo?.isOpen(s.id);
      if (!held) refresh(); else if (cur) head(cur);
    };
    window.addEventListener('vzip:data-changed', songSynced);
    const all = await M.list().catch(() => []);
    media = all.filter(m => m.songId === s.id);
    // 한마디 of the one-line growth link (read-only, the same verdict as 성장 › 곡).
    try { const word = main.querySelector('[data-song-growth-word]'), v = VZ.growthSong?.of(all, s.id)?.now; if (word && v?.word && v.state !== 'none') { word.textContent = v.word + ' · '; word.dataset.state = v.state; word.hidden = false; const link = word.parentElement, sum = main.querySelector('[data-summary]'); const show = main.querySelector('[data-song-show]'); if (link.offsetWidth) { const pad = (link.offsetWidth + 16) + 'px'; if (sum) sum.style.paddingRight = pad; if (show) show.style.paddingRight = pad; } } } catch (error) { console.error(error); }
    if (body.isConnected && !selectionTouched) { VZ.mediaSelection?.clear(); draw(); }
    if (await M.fillDurations(media) && body.isConnected && !selectionTouched && !body.querySelector('.media-open:not([hidden])')) { VZ.mediaSelection?.clear(); draw(); }
  }});
// Refresh media-driven views when files change.
window.addEventListener('vzip:v6-media', () => { clearTimeout(window.__vzRefresh); window.__vzRefresh = setTimeout(() => { if (!rec?.result) VZ.softRender(); }, 400); });
})();




