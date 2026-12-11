/* VOCAL.zip v6 views: 보관함, 가져오기, 비교, 성장, 설정. */
(() => {
'use strict';
const localStorage = window.VzipAccountScope?.storage || window.localStorage;

const VZ = window.VZ, M = VZ.media, esc = VZ.esc;

/* ---------- 가져오기 ---------- */
let importRunning = false;
/* onSaved(items): called once, after an import run that saved files and left none failed; the sheet closes first
 * (app/issue-takes.js: 이 디렉션에 녹음 붙이기 → 파일에서 가져오기 hands the saved recording to its attach sheet). */
// minSeconds: the shortest file taken (25 s for ordinary imports; a 디렉션's 녹음 올리기 takes short clips such as a
// teacher's demonstration, so it passes 1).
VZ.importSheet = ({songId = '', files:initialFiles = null, onSaved = null, minSeconds = 25} = {}) => {
  const MIN = Math.max(1, Number(minSeconds) || 25), SHORT = MIN >= 25 ? '25초 미만' : MIN + '초 미만';
  if (importRunning) { VZ.toast('이미 파일을 가져오는 중이에요.', 'error'); return; }
  const signed = !!window.vzipCloudSignedIn?.();
  VZ.sheet({title:'파일 가져오기', body:'<div data-step1><label class="btn block" style="cursor:pointer"><i class="ph ph-image"></i>사진 보관함<input type="file" multiple accept="video/*" class="sr-only" data-file></label><label class="btn ghost block" style="cursor:pointer;margin-top:8px"><i class="ph ph-video-camera"></i>비디오 촬영<input type="file" accept="video/*" capture="environment" class="sr-only" data-file></label><label class="btn ghost block" style="cursor:pointer;margin-top:8px"><i class="ph ph-folder-open"></i>파일 선택<input type="file" multiple accept="audio/*,video/*,.m4a,.mp3,.wav,.aac,.mov,.mp4,.m4v,.webm,.ogg,.flac" class="sr-only" data-file></label><p class="small muted">여러 파일을 한 번에 고를 수 있어요. 파일당 최대 1GB · 원본 음질 그대로 저장해요. 영상 파일은 음성만 추출해 음원으로 저장해요.' + (signed ? '' : '<br>로그인하지 않으면 25MB 이하 파일만 이 기기에 저장돼요.') + '</p></div><div data-step2 hidden></div>',
    foot:'<div data-foot hidden class="btn-row"><button type="button" class="btn ghost" data-cancel>취소</button><button type="button" class="btn" data-start style="flex:2">가져오기</button></div>',
    onClose:() => { if (importRunning) abort?.abort(); },
    onMount:(el, close) => {
      const wrap = el.parentNode, step2 = el.querySelector('[data-step2]'), foot = wrap.querySelector('[data-foot]');
      let rows = [];
      const songOpts = v => '<option value="">곡 미지정</option>' + VZ.songsNewest().map(s => '<option value="' + esc(s.id) + '"' + (s.id === v ? ' selected' : '') + '>' + esc(VZ.songLabel(s)) + '</option>').join('');
      el.querySelectorAll('[data-file]').forEach(input => input.onchange = async e => {
        // Only audio and video files are taken (text, images, documents, hidden system files are left out quietly).
        const picked = [...e.target.files]; e.target.value = '';
        const files = picked.filter(f => /^(audio|video)\//.test(M.typeOf(f)) && !/^\./.test(f.name)), skipped = picked.length - files.length;
        const note = skipped ? ' (음성·영상이 아닌 파일 ' + skipped + '개는 뺐어요)' : '';
        if (!files.length) { if (picked.length) VZ.toast('고른 파일 중에 음성·영상 파일이 없어요.', 'error'); return; }
        // Many files go to the bulk uploader: one at a time, server-confirmed, resumable, no device copies.
        if (files.length > 20) { close(); VZ.toast(files.length + '개 파일은 대량 업로드 화면에서 하나씩 확인하며 올려요.' + note); VZ.openImportHub({files}); return; }
        if (skipped) VZ.toast('음성·영상이 아닌 파일 ' + skipped + '개는 뺐어요.');
        rows = files.map(file => {
          const type = M.typeOf(file);
          let error = '';
          if (!/^(audio|video)\//.test(type)) error = '지원하지 않는 형식이에요.';
          else if (!file.size) error = '빈 파일이에요.';
          else if (file.size > (window.VzipChunks?.MAX_SIZE || 1073741824)) error = '1GB를 넘는 파일은 가져올 수 없어요.';
          else if (file.size > M.LOCAL_LIMIT && !window.vzipCloudSignedIn?.()) error = '25MB 초과 파일은 로그인이 필요해요.';
          const candidates = VZ.suggestSongs?.(file.name) || [];
          const autoSongId = candidates[0]?.score >= 0.95 && (!candidates[1] || candidates[1].score < 0.95) ? candidates[0].id : '';
          const namedDate = window.VzipMediaDates?.fromName?.(file.name) || null;
          return {file, id:VZ.uid(), state:error ? 'invalid' : 'ready', error, songId:songId || autoSongId, namedDate, video:type.startsWith('video/')};
        });
        for (const r of rows.filter(r => r.state === 'ready')) {
          try {
            const info = await window.vzipInspectMedia(r.file);
            r.duration = info.duration ?? await M.measure({blob:r.file, type:M.typeOf(r.file), name:r.file.name}, 8000);
            if (!(Number(r.duration) >= MIN)) { r.state = 'invalid'; r.error = r.duration > 0 ? SHORT + ' 파일은 가져오지 않아요.' : '길이를 확인할 수 없어 가져오지 않아요.'; }
          } catch { r.state = 'invalid'; r.error = '길이를 확인할 수 없어 가져오지 않아요.'; }
        }
        const excluded = rows.filter(r => r.state === 'invalid').length;
        if (excluded) VZ.toast(excluded + '개 파일을 가져오기 목록에서 제외했어요. 원본 파일은 그대로예요.');
        el.querySelector('[data-step1]').hidden = true; step2.hidden = false; foot.hidden = false;
        step2.innerHTML = '<fieldset class="field vz-type-field" style="border:0;padding:0"><legend>녹음 유형 (모든 파일)</legend><div class="seg" role="radiogroup" aria-label="가져올 파일의 녹음 유형">' + [['practice', 'song'], ['lesson', 'lesson'], ['training', 'training'], ['room', 'room']].map(([k, kind]) => '<button type="button" role="radio" data-occ="' + k + '" aria-pressed="' + (k === occasion) + '" aria-checked="' + (k === occasion) + '">' + M.recordingTypeName(kind) + '</button>').join('') + '</div><label class="vz-type-performance"><input type="checkbox" data-performance><span>공연 녹음 <small>공연·오디션에서 부른 곡 녹음이에요</small></span></label></fieldset>' + (rows.length > 1 ? '<label class="field"><span>모든 파일의 곡 한 번에 지정</span><select data-bulk data-pick="song"><option value="">선택…</option>' + songOpts('').replace('<option value="">곡 미지정</option>', '<option value="__none">곡 미지정</option>') + '</select></label>' : '') +
          '<p class="up-done" data-done role="status" hidden></p><div class="list up-saved" data-saved hidden></div><p class="small muted" style="margin-top:0">' + SHORT + ' 파일은 제외해요. 파일명 날짜·곡 제목을 먼저 인식하고, 인식되지 않은 날짜는 파일 속 촬영·녹음 날짜(없으면 수정일)를 사용해요.</p><div class="stack" data-rows>' + rows.map((r, i) =>
          '<div class="up-row' + (r.state === 'invalid' ? ' failed' : '') + '" data-i="' + i + '"><div class="up-head"><strong title="' + esc(r.file.name) + '">' + esc(r.file.name) + '</strong><span class="small muted">' + VZ.size(r.file.size) + '</span></div>' +
          (r.state === 'invalid' ? '<div class="small" style="color:var(--danger)">' + esc(r.error) + ' (건너뜀)</div>' :
          (r.video ? '<span class="badge accent" style="justify-self:start">영상 → 음성만 저장</span>' : /\.wav$/i.test(r.file.name) || /wav/.test(r.file.type) ? '<span class="badge accent" style="justify-self:start">WAV → FLAC 무손실 압축</span>' : '') + '<select aria-label="' + esc(r.file.name) + ' 곡" data-song data-pick="song">' + songOpts(r.songId) + '</select><label class="up-date"><span>녹음 날짜 <em>' + (r.namedDate ? '파일명에서 인식' : '비우면 자동') + '</em></span><input type="date" aria-label="' + esc(r.file.name) + ' 날짜" data-date value="' + esc(r.namedDate?.recordedDate || '') + '"></label>' + (r.namedDate && !r.namedDate.timeless ? '<span class="small muted">파일명 시각 ' + esc(new Date(r.namedDate.created).toLocaleTimeString('ko-KR', {hour:'2-digit', minute:'2-digit', second:'2-digit'})) + ' 적용</span>' : '') + '<div class="bar-mini"><i></i></div><div class="row between"><span class="small muted" data-st>대기 중</span><button type="button" class="btn sm ghost" data-retry hidden>다시 시도</button></div>') + '</div>').join('') + '</div><p class="small muted" data-summary role="status"></p>';
        // Every type (the same choices as the bulk review: VZ.recordingType.importChoices). 공연 is a tag on a 곡 녹음:
        // with another type chosen it is off.
        const performance = step2.querySelector('[data-performance]');
        step2.querySelectorAll('[data-occ]').forEach(b => b.onclick = () => { occasion = b.dataset.occ; performance.disabled = occasion !== 'practice'; if (performance.disabled) performance.checked = false; step2.querySelectorAll('[data-occ]').forEach(x => { x.setAttribute('aria-pressed', String(x === b)); x.setAttribute('aria-checked', String(x === b)); }); });
        step2.querySelector('[data-bulk]')?.addEventListener('change', ev => { const v = ev.target.value === '__none' ? '' : ev.target.value; if (!ev.target.value) return; step2.querySelectorAll('[data-song]').forEach(s => { s.value = v; }); });
        step2.querySelectorAll('[data-retry]').forEach(b => b.onclick = () => run([rows[+b.closest('[data-i]').dataset.i]]));
        wrap.querySelector('[data-start]').disabled = !rows.some(r => r.state === 'ready');
      });
      let abort = null, occasion = 'practice'; const savedItems = [];
      const ui = r => step2.querySelector('[data-i="' + rows.indexOf(r) + '"]');
      const setRow = (r, text, pct) => { const u = ui(r); u.querySelector('[data-st]').textContent = text; if (pct != null) u.querySelector('.bar-mini i').style.width = pct + '%'; u.classList.toggle('failed', r.state === 'failed' || r.state === 'cancelled'); u.classList.toggle('done', r.state === 'done'); u.querySelector('[data-retry]').hidden = !['failed', 'cancelled'].includes(r.state); };
      const run = async list => {
        if (importRunning) return;
        importRunning = true; abort = new AbortController(); M.keepAwake(true);
        const start = wrap.querySelector('[data-start]'), cancel = wrap.querySelector('[data-cancel]');
        start.disabled = true; cancel.textContent = '업로드 중지';
        step2.querySelectorAll('[data-song],[data-date],[data-bulk],[data-retry],[data-occ],[data-performance]').forEach(x => { x.disabled = true; });
        try {
          for (const r of list) {
            if (abort.signal.aborted) { r.state = 'cancelled'; setRow(r, '취소됨'); continue; }
            const u = ui(r), sid = u.querySelector('[data-song]').value, date = u.querySelector('[data-date]').value;
            if (!(Number(r.duration) >= MIN)) { r.state = 'invalid'; setRow(r, SHORT + ' 또는 길이 미확인 파일은 제외돼요.'); continue; }
            r.state = 'uploading'; setRow(r, '준비 중…', 2);
            try {
              // The original name and a content fingerprint go with the file, so a later bulk upload can skip it.
              const fileHash = await M.fingerprint(r.file).catch(() => '');
              const saved = await M.importFile(r.file, {id:r.id, songId:sid, song:VZ.songLabel(VZ.song(sid)), date, extra:{...VZ.recordingType.importFields(step2.querySelector('[data-performance]').checked ? 'performance' : occasion), originalFilename:r.file.name, fileHash, importedAt:Date.now()}}, p => typeof p === 'number' ? setRow(r, '업로드 ' + p + '%', p) : setRow(r, String(p)), abort.signal);
              r.state = 'done'; r.file = null;
              r.savedDate = VZ.dateLabel(M.dateOf(saved)) + ({metadata:' (파일 속 날짜)', 'file-modified':' (파일 수정일)', manual:' (직접 지정)'}[saved.dateSource] || '');
              // Finished files leave the list; one line keeps the count and dates.
              ui(r).hidden = true;
              const doneRows = rows.filter(x => x.state === 'done'), dates = [...new Set(doneRows.map(x => x.savedDate))];
              const line = step2.querySelector('[data-done]'); line.hidden = false;
              const waiting = savedItems.concat(saved).some(x => x.pendingUpload);
              line.textContent = (waiting ? '✓ 이 기기에 저장 ' : '✓ 저장 완료 ') + doneRows.length + '개' + (waiting ? ' (클라우드 업로드는 이어서 진행돼요)' : '') + ' · ' + dates.slice(0, 3).join(', ') + (dates.length > 3 ? ' 외' : '');
              // Saved files can be played right here (tap to open a player).
              savedItems.push(saved);
              const list = step2.querySelector('[data-saved]'); list.hidden = false;
              list.insertAdjacentHTML('beforeend', VZ.mediaRow(saved));
              if (!list.dataset.wired) { list.dataset.wired = '1'; VZ.wireMedia(list, savedItems); }
            } catch (e) {
              r.state = e.name === 'AbortError' ? 'cancelled' : 'failed';
              setRow(r, r.state === 'cancelled' ? '취소됨' : '실패: ' + (e.message || '알 수 없는 오류'));
            }
          }
        } finally {
          importRunning = false; M.keepAwake(false); cancel.textContent = '닫기';
          step2.querySelectorAll('[data-song],[data-date],[data-bulk],[data-retry],[data-occ],[data-performance]').forEach(x => { x.disabled = false; });
          step2.querySelector('[data-performance]').disabled = occasion !== 'practice';
          const done = rows.filter(r => r.state === 'done').length, bad = rows.filter(r => ['failed', 'cancelled'].includes(r.state)).length;
          step2.querySelector('[data-summary]').textContent = '저장 ' + done + '개' + (bad ? ' · 실패/취소 ' + bad + '개 — 실패한 파일만 다시 시도할 수 있어요.' : '');
          if (savedItems.some(x => x.pendingUpload)) step2.querySelector('[data-summary]').textContent += ' · 이 기기에 먼저 저장했어요. 클라우드 업로드는 자동으로 이어져요(다른 앱을 쓰다 와도 이어서 올라가요).';
          start.hidden = true;
          if (done) M.invalidate();
          if (!bad && done) VZ.toast(savedItems.some(x => x.pendingUpload) ? done + '개 파일을 이 기기에 저장했어요. 클라우드 업로드는 위쪽 표시줄에서 확인할 수 있어요.' : done + '개 파일을 전체 녹음에 저장했어요.');
        }
        if (onSaved && !handed && savedItems.length && !rows.some(r => ['failed', 'cancelled'].includes(r.state))) { handed = true; close(); onSaved(savedItems.slice()); }
      };
      let handed = false;
      wrap.querySelector('[data-start]').onclick = () => run(rows.filter(r => r.state === 'ready'));
      wrap.querySelector('[data-cancel]').onclick = () => { if (importRunning) abort.abort(); else close(); };
      if (initialFiles?.length) el.querySelector('[data-file]').onchange({target:{files:initialFiles, value:''}});
    }});
};

/* ---------- 보관함 ---------- */
const lib = {kind:'all', category:'all', song:'', month:'', q:''};
const monthTitle = ym => ym ? Number(ym.slice(0, 4)) + '년 ' + Number(ym.slice(5, 7)) + '월' : '날짜 미상';
const libSongOptions = () => '<option value="">곡 전체</option><option value="__none"' + (lib.song === '__none' ? ' selected' : '') + '>곡 미지정</option>' + VZ.songsNewest().map(s => '<option value="' + esc(s.id) + '"' + (lib.song === s.id ? ' selected' : '') + '>' + esc(s.title) + '</option>').join('');
/** Set while 보관함 is mounted: updates the list where it is (VZ.softRender uses it instead of drawing the screen again). */
let libRefresh = null;
VZ.route('library', {title:'내 곡', tab:'songs', noSettings:true, actions:() => '<button type="button" class="icon-btn" data-imp aria-label="파일 가져오기"><i class="ph ph-plus"></i></button>', render() {
  const seg = (k, opts, label) => '<div class="seg lib-seg" role="group" aria-label="' + label + '">' + opts.map(([v, t]) => '<button type="button" data-f="' + k + '" data-v="' + v + '" aria-pressed="' + (lib[k] === v) + '">' + t + '</button>').join('') + '</div>';
  return VZ.songsSwitch('library') + '<div hidden class="search" style="margin-bottom:10px"><i class="ph ph-magnifying-glass"></i><input type="search" placeholder="제목·곡·메모 검색" aria-label="전체 녹음 검색" data-q value="' + esc(lib.q) + '"></div>' +
    '<div class="vz-library-tabs">'+seg('category', [['all', '전체'], ...M.RECORDING_CATEGORIES], '녹음 유형별 보기')+'</div>' +
    '<div data-server-analysis data-compact></div>' + '<a class="vz-review-fallback" href="#/song-suggest">곡 녹음·레슨 녹음 찾기 <i class="ph ph-caret-right"></i></a><div data-name-dates></div><div class="lib-tools"><div class="lib-summary"><p data-count></p><p class="small muted" data-backup></p><a href="#/processing-log" class="small" style="color:var(--accent)">처리 내역 · 분석 상태 보기 ›</a></div><button type="button" class="icon-btn vz-filter-icon" data-library-filter aria-label="전체 녹음 필터" aria-pressed="false"><i class="ph ph-funnel"></i></button><button type="button" class="icon-btn" data-library-search aria-label="전체 녹음 검색"><i class="ph ph-magnifying-glass"></i></button></div><div class="lib-selects" hidden><select aria-label="형식 필터" data-kind><option value="all"' + (lib.kind === 'all' ? ' selected' : '') + '>파일 형식 전체</option><option value="audio"' + (lib.kind === 'audio' ? ' selected' : '') + '>음성만</option><option value="video"' + (lib.kind === 'video' ? ' selected' : '') + '>영상만</option></select><select aria-label="곡 필터" data-song>' + libSongOptions() + '</select></div><div class="lib-selection-tools" aria-label="녹음 선택"><button type="button" class="lib-select-start" data-select-mode>선택</button><span class="lib-selection-total" data-lib-total-count>총 0개</span><div class="lib-selection-left" hidden><button type="button" class="lib-select-all" data-lib-select-all aria-pressed="false"><span class="lib-check" aria-hidden="true"></span>전체 선택</button><button type="button" class="lib-select-cancel" data-lib-select-cancel hidden>취소</button></div><div class="lib-selection-meta" hidden><strong data-lib-selected-count>0개 선택</strong><button type="button" class="lib-bulk-more" data-lib-bulk-more aria-label="선택한 녹음 더보기" disabled><i class="ph ph-dots-three"></i></button></div></div><div data-l>' + (VZ.loadingRows?.() ?? '<p class="muted" role="status">불러오는 중…</p>') + '</div>';
}, softRefresh() { if (libRefresh) libRefresh(); else VZ.render(); }, async mount(main) {
  VZ.serverAnalysisCard?.(main.querySelector('[data-server-analysis]')); // app/server-analysis.js
  // + opens 가져오기 (화면 지도 정리, 2026-11-26): the files are picked there, after the source and its conditions, so
  // duplicates and song suggestions are checked the same way as every other import.
  document.querySelector('[data-imp]').onclick = () => { if (VZ.openImportHub) VZ.openImportHub(); else VZ.nav('#/import-hub'); };
  main.querySelector('[data-library-search]').onclick=()=>VZ.collectionSearch('전체 녹음 검색','제목·곡·메모 검색',lib.q,value=>{const input=main.querySelector('[data-q]');input.value=value;input.dispatchEvent(new Event('input'));});
  const libraryFilter=main.querySelector('[data-library-filter]');
  libraryFilter.onclick=()=>{const kind=main.querySelector('[data-kind]'),song=main.querySelector('[data-song]'),ym=VZ.today().slice(0,7),months=[...new Set(media.map(m=>(M.dateOf(m)||'').slice(0,7)).filter(Boolean))].sort().reverse(),monthLabel=lib.month===''?'전체 기간':lib.month==='this'?'이번 달':monthTitle(lib.month);VZ.sheet({title:'전체 녹음 필터',body:'<div class="vz-choice-list">'+(media.some(M.isVideo)?'<button type="button" class="vz-choice" data-filter-kind>파일 형식 <span>'+esc(kind.selectedOptions[0]?.text||'파일 형식 전체')+' ›</span></button>':'')+'<button type="button" class="vz-choice" data-filter-song>곡 <span>'+esc(song.selectedOptions[0]?.text||'곡 전체')+' ›</span></button><button type="button" class="vz-choice" data-filter-month>기간 <span>'+esc(monthLabel)+' ›</span></button><button type="button" class="vz-choice" data-filter-reset>필터 초기화</button></div>',onMount:(sheet,close)=>{
    // 파일 형식 (음성만 · 영상만) is offered only while a stored file is a video (files of older versions can be): recordings are audio.
    const kindRow=sheet.querySelector('[data-filter-kind]');if(kindRow)kindRow.onclick=()=>{close();VZ.collectionChoice('파일 형식',[...kind.options].map(o=>[o.value,o.text]),kind.value,value=>{kind.value=value;kind.dispatchEvent(new Event('change'));});};
    sheet.querySelector('[data-filter-song]').onclick=()=>{close();VZ.collectionChoice('곡 선택',[...song.options].map(o=>[o.value,o.text]),song.value,value=>{song.value=value;song.dispatchEvent(new Event('change'));});};
    sheet.querySelector('[data-filter-month]').onclick=()=>{close();VZ.collectionChoice('기간 선택',[['','전체 기간'],['this','이번 달'],...months.filter(m=>m!==ym).map(m=>[m,monthTitle(m)])],lib.month,value=>{lib.month=value;M.stopAll();draw();});};
    sheet.querySelector('[data-filter-reset]').onclick=()=>{kind.value='all';song.value='';lib.kind='all';lib.song='';lib.month='';M.stopAll();close();draw();};
  }});};
  // Type tabs: when they do not all fit, the row scrolls sideways — the faded right edge says there is more.
  const tabs = main.querySelector('.vz-library-tabs');
  const tabsEdge = () => { if (!tabs.isConnected) { removeEventListener('resize', tabsEdge); return; } tabs.classList.toggle('vz-more-right', tabs.scrollWidth - tabs.clientWidth - tabs.scrollLeft > 4); };
  tabs.addEventListener('scroll', tabsEdge, {passive:true}); addEventListener('resize', tabsEdge); document.fonts?.ready?.then(tabsEdge); tabsEdge();
  tabs.querySelector('[aria-pressed=true]')?.scrollIntoView?.({block:'nearest', inline:'nearest'});
  const l = main.querySelector('[data-l]');
  let media = [], drawn = [], shownRows = 0, drawnFrom = null, drawnSig = '';
  const sig = list => list.map(m => [m.id, m.name, M.dateOf(m), m.durationSeconds, m.songId, m.occasion, m.recordingCategory, m.cloud ? 1 : 0].join(':')).join('|');
  /** Count and cloud-backup line above the list (also updated alone while a backup runs, without touching the rows). */
  const status = () => {
    const list = drawn, local = M.localOnly(media).length, b = M.backupStatus();
    const seconds = list.reduce((a, m) => a + (Number(m.durationSeconds) || 0), 0);
    main.querySelector('[data-count]').innerHTML = '<b>' + list.length + '개</b>' + (list.length !== media.length ? ' <span class="muted">/ 전체 ' + media.length + '개</span>' : '') + (seconds >= 60 ? ' · 총 ' + VZ.minutes(seconds / 60) : '');
    main.querySelector('[data-backup]').textContent = [M.cloudError(), b.running ? '클라우드 백업 중 ' + (b.done + b.failed) + '/' + b.total : local ? '기기에만 있는 파일 ' + local + '개' + (window.vzipCloudSignedIn?.() ? ' · 곧 자동 백업' : ' · 로그인하면 클라우드에 자동 백업돼요') : window.vzipCloudSignedIn?.() && media.length ? '모두 클라우드에 백업됨' : ''].filter(Boolean).join(' · ');
  };
  /** keep: a refresh of the same view — the rows already drawn and the scroll position stay as they are. */
  const draw = ({keep = false} = {}) => {
    const keepRows = keep ? shownRows : 0, keepY = window.scrollY;
    shownRows = 0;
    if (media !== drawnFrom) { drawnFrom = media; drawnSig = sig(media); }
    // No video among the files: the 파일 형식 choice is not offered, and a left-over choice of it is dropped.
    if (lib.kind !== 'all' && !media.some(M.isVideo)) { lib.kind = 'all'; const k = main.querySelector('[data-kind]'); if (k) k.value = 'all'; }
    libraryFilter.setAttribute('aria-pressed',String(lib.kind!=='all'||!!lib.song||!!lib.month));
    // 새 계정 화면 정리 (app/onboarding.js): 5 recordings or fewer — the type tabs, 찾기, 기기에만 있는 파일, 처리 내역 and
    // 선택 wait. An account with more looks exactly as before (nothing is set on it).
    const few = !!VZ.fewRecordings?.();
    for (const el of main.querySelectorAll('.vz-library-tabs,.vz-review-fallback,[data-backup],.lib-summary a[href="#/processing-log"],.lib-selection-tools')) if (few || el.hasAttribute('data-onb-few')) el.toggleAttribute('data-onb-few', few);
    main.querySelector('[data-library-search]').setAttribute('aria-pressed',String(!!lib.q.trim()));
    const q = lib.q.trim().toLowerCase();
    const list = media.filter(m => (lib.kind === 'all' || (lib.kind === 'video') === M.isVideo(m)) && (lib.category === 'all' || M.recordingCategory(m) === lib.category) &&
      (!lib.song || (lib.song === '__none' ? !VZ.song(m.songId) : m.songId === lib.song)) && (!lib.month || (M.dateOf(m)||'').slice(0,7)===(lib.month==='this'?VZ.ymd(new Date()).slice(0,7):lib.month)) && (!q || (M.label(m) + ' ' + (m.review || '') + ' ' + VZ.songTitle(m.songId)).toLowerCase().includes(q)));
    drawn = list;
    VZ.collectionCount?.('녹음 ' + media.length,'개'); // next to the 내 곡 heading: say what is counted (1.0 점검: '내 곡 1개' read as one song)
    status();
    if (!list.length) { l.innerHTML = VZ.empty('waveform', media.length ? '조건에 맞는 파일이 없어요.' : '아직 저장된 녹음이 없어요.', media.length ? '<button type="button" class="btn sm secondary" data-reset>필터 초기화</button>' : '<a class="btn sm" href="#/record">녹음하기</a>'); l.querySelector('[data-reset]')?.addEventListener('click', () => { Object.assign(lib, {kind:'all', category:'all', song:'', month:'', q:''}); VZ.render(); }); return; }
    // Newest recording month first; each month shows how many files and how long.
    const groups = new Map();
    for (const m of list) { const k = (M.dateOf(m) || '').slice(0, 7); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(m); }
    // Rows are drawn 60 at a time as the list scrolls: 1,000+ files stay light on a phone (month headers keep full counts).
    const head = k => { const items = groups.get(k), sec = items.reduce((a, m) => a + (Number(m.durationSeconds) || 0), 0); return '<section class="lib-month" data-month="' + (k || 'none') + '"><h3><span>' + monthTitle(k) + '</span><span class="small muted">' + items.length + '개' + (sec >= 60 ? ' · ' + VZ.minutes(sec / 60) : '') + '</span></h3><div class="list"></div></section>'; };
    const order = [...groups].flatMap(([k, items]) => items.map(m => [k, m]));
    l.innerHTML = '<div class="lib-groups"></div><div class="lib-more" data-more aria-hidden="true"></div>';
    const root = l.firstChild; let shown = 0, lastKey = null;
    VZ.wireMedia(root, list);
    const more = n => {
      const end = Math.min(order.length, shown + n);
      while (shown < end) {
        const k = order[shown][0]; let html = '';
        if (k !== lastKey) { root.insertAdjacentHTML('beforeend', head(k)); lastKey = k; }
        while (shown < end && order[shown][0] === k) html += VZ.mediaRow(order[shown++][1], {library:true});
        root.lastElementChild.querySelector('.list').insertAdjacentHTML('beforeend', html);
      }
      root.vzPrefetch?.(); shownRows = shown;
      if (shown >= order.length) { io?.disconnect(); l.querySelector('[data-more]')?.remove(); }
    };
    l._io?.disconnect();
    const io = l._io = window.IntersectionObserver ? new IntersectionObserver(es => { if (es.some(x => x.isIntersecting)) more(120); }, {rootMargin:'800px'}) : null;
    more(Math.max(60, keepRows));
    if (shown < order.length) { if (io) io.observe(l.querySelector('[data-more]')); else more(order.length); }
    drawn = list;
    if (keep) window.scrollTo(0, keepY);
  };
  /* Background refresh (a media event, the device backup, a sync from another device): the list is updated where it
   * is — scroll position, the number of rows drawn and the ticked rows stay — and nothing is redrawn when nothing
   * shown has changed. An open player is never closed: the refresh waits for the next event. */
  let dataChanged = false, refreshing = false, refreshAgain = false, nameFix = null;
  const onData = () => { if (!l.isConnected) { window.removeEventListener('vzip:data-changed', onData); window.removeEventListener('storage', onData); return; } dataChanged = true; };
  window.addEventListener('vzip:data-changed', onData); window.addEventListener('storage', onData);
  const refresh = async () => {
    if (!l.isConnected) return;
    if (refreshing) { refreshAgain = true; return; }
    refreshing = true;
    try {
      do {
        refreshAgain = false;
        const fresh = await M.list().catch(() => media);
        if (!l.isConnected) return;
        const changed = dataChanged || (fresh !== drawnFrom && sig(fresh) !== drawnSig);
        media = fresh;
        if (!changed) { status(); continue; }
        if (l.querySelector('.media-open:not([hidden])')) { VZ.pendingRender = true; continue; }
        if (dataChanged) { dataChanged = false; const song = main.querySelector('[data-song]'); if (song) song.innerHTML = libSongOptions(); }
        draw({keep:true}); nameFix?.();
      } while (refreshAgain);
    } finally { refreshing = false; }
  };
  libRefresh = refresh;
  let selectionControl=null;
  main.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { lib[b.dataset.f] = b.dataset.v; main.querySelectorAll('[data-f="' + b.dataset.f + '"]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); selectionControl?.clear(); M.stopAll(); draw(); selectionControl?.refresh(); b.scrollIntoView?.({block:'nearest', inline:'nearest'}); });
  main.querySelector('[data-kind]').onchange = e => { lib.kind = e.target.value; M.stopAll(); draw(); };
  main.querySelector('[data-song]').onchange = e => { lib.song = e.target.value; M.stopAll(); draw(); };
  main.querySelector('[data-q]').oninput = e => { lib.q = e.target.value; draw(); };
  // 선택 모드 (app/library-select.js): the ticked rows are among what the filters show now.
  selectionControl=VZ.librarySelect?.(main, {list:() => drawn, all:() => media, done:async () => { media = await M.list().catch(() => media); if (l.isConnected) draw({keep:true}); }});
  // The list kept on this device is drawn at once; the fresh one replaces it only if something changed and no player is open.
  const peek = await M.peek().catch(() => null);
  if (peek?.length && l.isConnected) { media = peek; draw(); }
  const fresh = await M.list().catch(() => media);
  if (l.isConnected && (!peek?.length || sig(fresh) !== drawnSig) && !l.querySelector('.media-open:not([hidden])')) { media = fresh; draw({keep:!!peek?.length}); } else media = fresh;
  // Recordings named yyyy-MM-dd_HH-mm-ss that sit on another date (imported before names were read): one tap moves them.
  const nameHost = main.querySelector('[data-name-dates]');
  const drawNameFix = () => {
    const off = media.map(m => ({m, named:window.VzipMediaDates?.fromName?.(m.originalFilename || m.name)}))
      .filter(({m, named}) => named && m.dateSource !== 'manual' && (M.dateOf(m) !== named.recordedDate || (!named.timeless && Math.abs((Number(m.created) || 0) - named.created) > 60000)));
    if (!off.length) { nameHost.innerHTML = ''; return; }
    nameHost.innerHTML = '<div class="card row" style="gap:10px;margin-bottom:12px"><i class="ph ph-calendar-check" style="font-size:22px;color:var(--accent)"></i><span class="grow small">파일 이름에 녹음 날짜가 있는 녹음 <strong>' + off.length + '개</strong>가 다른 날짜로 들어가 있어요.</span><button type="button" class="btn sm" data-name-fix>이름대로 맞추기</button></div>';
    nameHost.querySelector('[data-name-fix]').onclick = async e => {
      const sample = off.slice(0, 3).map(({m, named}) => '· ' + M.label(m) + ': ' + (M.dateOf(m) || '날짜 없음') + ' → ' + named.recordedDate).join('\n');
      if (!await VZ.confirm('파일 이름 날짜로 맞추기', off.length + '개 녹음의 날짜를 파일 이름대로 바꿔요 (2025-08-08_22-09-00 → 그 시각, 2025-10-19 #21 → 그날, 11-5 #10 → 가장 최근 11월 5일). 파일과 곡·메모는 그대로예요. 직접 고친 날짜는 건드리지 않아요.\n\n' + sample + (off.length > 3 ? '\n…' : ''), {ok:'맞추기'})) return;
      e.target.disabled = true; let n = 0, failed = 0;
      for (const {m, named} of off) {
        // A month-day name gives only the day: keep the recording's own time of day.
        const keep = new Date(Number(m.created) || named.created), d = new Date(named.created);
        const created = named.timeless ? new Date(d.getFullYear(), d.getMonth(), d.getDate(), keep.getHours(), keep.getMinutes(), keep.getSeconds()).getTime() : named.created;
        const changes = {created, recordedDate:named.recordedDate, dateSource:'filename'};
        try { const updated=await M.update(m, changes, {quiet:true}); Object.assign(m, updated || changes); n++; } catch { failed++; }
      }
      window.dispatchEvent(new CustomEvent('vzip:media-updated', {detail:{}}));
      VZ.toast(n + '개 녹음을 파일 이름 날짜로 옮겼어요.' + (failed ? ' ' + failed + '개는 실패했어요. 다시 시도해 주세요.' : ''), failed ? 'error' : undefined);
      if (l.isConnected) { draw(); drawNameFix(); }
    };
  };
  nameFix = () => { if (l.isConnected) drawNameFix(); };
  nameFix();
  // Backup progress only changes the status line; when the backup ends the list is refreshed where it is.
  const onBackup = () => { if (!l.isConnected) { window.removeEventListener('vzip:v6-backup', onBackup); return; } if (M.backupStatus().running) status(); else refresh(); };
  window.addEventListener('vzip:v6-backup', onBackup);
  if (M.localOnly(media).length) M.scheduleBackup(500);
  // Show filled lengths, but never close a player the user has open.
  if (await M.fillDurations(drawn.slice(0, 60)) && l.isConnected && !l.querySelector('.media-open:not([hidden])')) draw();
}});

/* Legacy comparison links now open the same-song comparison in 곡 분석. */
VZ.route('compare', {title:'곡 분석', back:true, tab:'songs', render:()=>'<p class="muted">곡 분석으로 이동하는 중…</p>', async mount(main,r){
  const media=await M.list().catch(()=>M.cached());if(!main.isConnected)return;
  const a=media.find(m=>m.id===r.query.get('a')), b=media.find(m=>m.id===r.query.get('b'));
  const songId=r.query.get('song')||a?.songId||b?.songId;
  if(a&&b&&a.songId!==b.songId){VZ.toast('같은 곡의 녹음만 비교할 수 있어요.','error');VZ.nav('#/vocal-lab');return}
  VZ.nav('#/vocal-lab'+(songId?'/'+encodeURIComponent(songId):'')+(a||b?'?a='+encodeURIComponent(a?.id||'')+'&b='+encodeURIComponent(b?.id||'')+'&compare=1':''));
}});
VZ.anonKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNoeG5idGl5dXloaXl3emVzaGlzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTM2MDA0ODcsImV4cCI6MjEwOTE3NjQ4N30.65LSQMuaq8MQOpFUjCSyRT4ZITtNxKF3c_xa_ZVEi_E';

/* ---------- 연습 통계 (the first 성장 screen) ---------- */
// 성장 개편 안 B: #/growth leads to 성장 › 요약. This older page (이번 주 · 28일 · 전체 · 월별, 연습 구성, 날짜별 막대,
// 곡별 연습량) is 연습 시간 자세히 at #/practice-stats, opened from 요약's 연습량, a period report's 한 것 and 리포트.
VZ.route('growth', {title:'성장', tab:'growth', render:() => '', mount() { location.replace('#/vocal-growth'); }});
let period = 'week', growthMonth = VZ.today().slice(0, 7), songMetric = 'minutes', songsOpen = false;
VZ.route('practice-stats', {title:'연습 시간', back:true, tab:'growth', render() {
  return '<div class="growth-shell"><div class="seg growth-period" role="group" aria-label="통계 기간">' + [['week', '이번 주'], ['28', '최근 28일'], ['all', '전체'], ['month', '월별']].map(([k, v]) => '<button type="button" data-pd="' + k + '" aria-pressed="' + (period === k) + '">' + v + '</button>').join('') + '</div><div data-month-controls class="growth-month-picker"' + (period === 'month' ? '' : ' hidden') + '><button type="button" class="btn sm secondary" data-month-prev aria-label="이전 달 통계">←</button><label class="field"><span>조회 월</span><select aria-label="조회 월" data-growth-month></select></label><button type="button" class="btn sm secondary" data-month-next aria-label="다음 달 통계">→</button></div><div data-g></div></div>';
}, async mount(main) {
  main.querySelectorAll('[data-pd]').forEach(b => b.onclick = () => { period = b.dataset.pd; VZ.render(); });
  const host = main.querySelector('[data-g]');
  const draw = media => {
    const db = VZ.db, t = VZ.today(), today = VZ.parseYmd(t); // today in the person's time zone
    const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7));
    const from = period === 'week' ? VZ.ymd(monday) : period === '28' ? VZ.ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 27)) : '';
    const inP = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && (period === 'month' ? d.slice(0, 7) === growthMonth : (!from || d >= from)) && d <= t;
    const monthSelect = main.querySelector('[data-growth-month]');
    const oldest = [...db.practices.map(p => p.date), ...media.map(M.dateOf)].filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && d.slice(0, 7) <= t.slice(0, 7)).sort()[0]?.slice(0, 7) || t.slice(0, 7);
    const first = [oldest, growthMonth].sort()[0], monthOptions = [];
    for (let y = today.getFullYear(), m = today.getMonth(); y >= 1900; m--) { if (m < 0) { y--; m = 11; } const value = y + '-' + String(m + 1).padStart(2, '0'); if (value < first) break; monthOptions.push('<option value="' + value + '"' + (value === growthMonth ? ' selected' : '') + '>' + y + '년 ' + (m + 1) + '월</option>'); }
    monthSelect.innerHTML = monthOptions.join('');
    monthSelect.onchange = e => { growthMonth = e.target.value; draw(media); };
    const moveMonth = delta => { const [y, m] = growthMonth.split('-').map(Number); growthMonth = VZ.ymd(new Date(y, m - 1 + delta, 1)).slice(0, 7); draw(media); };
    main.querySelector('[data-month-prev]').onclick = () => moveMonth(-1);
    main.querySelector('[data-month-prev]').disabled = growthMonth <= '1900-01';
    main.querySelector('[data-month-next]').onclick = () => moveMonth(1);
    main.querySelector('[data-month-next]').disabled = growthMonth >= t.slice(0, 7);
    // live(practices): one row per id, deleted rows out (the rows every time total reads);
    // a retired automatic recording-time row is not a practice (hotfix 2026-11-30).
    const ps = window.VzipPracticeTime.live(db).filter(p => inP(p.date) && !window.VzipRecordingTime?.retired?.(p)), count = VZ.practiceCount(ps);
    // Only performed practice time; file counts and file durations stay separate.
    const all = VZ.timeEntries(media), es = all.filter(e => inP(e.date));
    const total = VZ.sumMinutes(es), fileTotal = VZ.sumMinutes(es.filter(e => e.kind === 'recording'));
    const days = window.VzipPracticeTime.practiceDays(ps).length; // 연습한 날 (D2): a counted session that day
    // Recordings in the deleted list are not counted (as every 성장 screen counts them, VzipGrowthMonth.done).
    const goneMedia = new Set((db.deleted?.media || []).map(String));
    const recs = [...new Map(media.filter(m => !goneMedia.has(String(m.id)) && inP(M.dateOf(m))).map(m => [m.id, m])).values()];
    const doneTasks = db.assignments.filter(x => x.status === 'done' && (period === 'all' || (x.doneAt && inP(VZ.ymd(new Date(x.doneAt))))));
    const rated = ps.filter(p => p.rating > 0), avg = rated.length ? (rated.reduce((a, p) => a + p.rating, 0) / rated.length).toFixed(1) : '–';
    const allTotal = VZ.sumMinutes(all);
    // The same-length period just before this one, for a "vs last time" line.
    let prevFrom = '', prevTo = '', prevLabel = '';
    // A week or month still in progress is compared with the same number of days before it.
    if (period === 'week') { prevFrom = VZ.ymd(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 7)); prevTo = VZ.ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 7)); prevLabel = '지난주 같은 요일까지'; }
    else if (period === '28') { prevFrom = VZ.ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 55)); prevTo = VZ.ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 28)); prevLabel = '이전 28일'; }
    else if (period === 'month') { const [y, m] = growthMonth.split('-').map(Number), pm = VZ.ymd(new Date(y, m - 2, 1)).slice(0, 7), running = growthMonth === t.slice(0, 7); prevFrom = pm + '-01'; prevTo = pm + '-' + (running ? t.slice(8) : '31'); prevLabel = running ? '지난달 같은 날까지' : '지난달'; }
    const prevTotal = prevFrom ? VZ.sumMinutes(all.filter(e => e.date >= prevFrom && e.date <= prevTo)) : null;
    const diff = prevTotal === null ? null : Math.round(total) - Math.round(prevTotal);
    const compare = diff === null ? '' : '<span class="growth-delta ' + (diff > 0 ? 'up' : diff < 0 ? 'down' : '') + '">' + prevLabel + ' ' + VZ.minutes(prevTotal) + (diff ? ' · ' + (diff > 0 ? '+' : '−') + VZ.minutes(Math.abs(diff)) : ' · 같아요') + '</span>';
    // per-song minutes
    const songMin = new Map(); es.forEach(e => { const k = e.training ? '__train' : e.songId || '__none'; songMin.set(k, (songMin.get(k) || 0) + e.minutes); });
    const fileCounts = new Map(); recs.forEach(m => { const k = m.songId || '__none'; fileCounts.set(k, (fileCounts.get(k) || 0) + 1); });
    const songRows = [...(songMetric === 'files' ? fileCounts : songMin).entries()].sort((a, b) => b[1] - a[1]);
    const max = Math.max(1, ...songRows.map(x => x[1]));
    // Keep every bar inside the selected period and use an explicit column count.
    const cols = [];
    let chartTitle;
    if (period === 'week') {
      chartTitle = '요일별 연습';
      for (let i = 0; i < 7; i++) { const d = VZ.ymd(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i)); cols.push([['월', '화', '수', '목', '금', '토', '일'][i], VZ.sumMinutes(es.filter(e => e.date === d)), '', d === t]); }
    } else if (period === 'month') {
      chartTitle = '선택한 달의 주간 연습';
      const [year, month] = growthMonth.split('-').map(Number), last = new Date(year, month, 0).getDate();
      for (let day = 1; day <= last; day += 7) { const end = Math.min(last, day + 6); cols.push([day + '–' + end + '일', VZ.sumMinutes(es.filter(e => { const d = Number(e.date.slice(8)); return d >= day && d <= end; }))]); }
    } else if (period === '28') {
      chartTitle = '최근 28일 · 7일 단위';
      for (let i = 0; i < 4; i++) { const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 27 + i * 7), end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6), a = VZ.ymd(start), b = VZ.ymd(end); cols.push([(start.getMonth() + 1) + '/' + start.getDate(), VZ.sumMinutes(es.filter(e => e.date >= a && e.date <= b))]); }
    } else {
      chartTitle = '전체 주별 연습';
      const firstDate = es.map(e => e.date).sort()[0] || VZ.ymd(monday);
      const earliest = VZ.parseYmd(firstDate) || monday;
      const cursor = new Date(earliest.getFullYear(), earliest.getMonth(), earliest.getDate() - ((earliest.getDay() + 6) % 7));
      const sums = new Map();
      es.forEach(entry => { const d = VZ.parseYmd(entry.date); if (!d) return; const key = VZ.ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7))); sums.set(key, (sums.get(key) || 0) + entry.minutes); });
      while (cursor <= monday) { const key = VZ.ymd(cursor); cols.push([(cursor.getMonth() + 1) + '/' + cursor.getDate(), sums.get(key) || 0, key]); cursor.setDate(cursor.getDate() + 7); }

    }
    const cmax = Math.max(1, ...cols.map(c => c[1]));
    const trend = ps.filter(p => p.rating > 0).sort((a, b) => a.date.localeCompare(b.date)).slice(-14);
    const label = period === 'month' ? growthMonth.replace('-', '년 ') + '월' : {week:'이번 주', '28':'최근 28일', all:'전체'}[period];
    const previousChart = host.querySelector('[data-chart-scroll]');
    const previousScroll = previousChart && previousChart.scrollWidth > previousChart.clientWidth && previousChart.scrollLeft < previousChart.scrollWidth - previousChart.clientWidth - 2 ? previousChart.scrollLeft : undefined;
    // 연습 구성 (곡 · 기본기 · 녹음한 길이) of this period, the card 성장 › 나 had (app/growth-month.js VZ.growthMixHtml).
    const mixSpan = period === 'month' ? {from:growthMonth + '-01', to:VZ.ymd(new Date(Number(growthMonth.slice(0, 4)), Number(growthMonth.slice(5, 7)), 0)), today:t}
      : {from:from || [...all.map(e => e.date), ...media.map(M.dateOf)].filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d || '')).sort()[0] || t, to:t, today:t};
    const mix = VZ.growthMixHtml?.(media, mixSpan, label + ' 연습 구성') || '';
    // 레슨 · 레슨 지적 체크 · 보이스 체크 of this period (what 성장's period reports showed as 한 것; VzipGrowthMonth.done,
    // the same rules: lessons not cancelled up to today, 부르면서 체크 runs, days with a 보이스 체크 recording).
    let did = null;
    try { did = window.VzipGrowthMonth?.done(db, media, {from:period === 'month' ? growthMonth + '-01' : from, to:period === 'month' ? mixSpan.to : t, prev:null, today:t}) || null; } catch (error) { console.error(error); }
    const didHtml = did ? '<div class="stats stats-mini" data-ps-done><div class="stat" data-ps-done-item="lessons"><b>' + did.lessons + '번</b><span>레슨</span></div>' +
      '<div class="stat" data-ps-done-item="points"><b>' + did.points.runs + '번</b><span>레슨 디렉션 체크' + (did.points.runs ? '<small>지켰어요 ' + did.points.kept + ' · 놓쳤어요 ' + did.points.missed + '</small>' : '') + '</span></div>' +
      '<div class="stat" data-ps-done-item="voice-check"><b>' + did.voiceCheckDays + '일</b><span>보이스 체크</span></div></div>' : '';
    host.innerHTML = mix + '<div class="stat stat-hero"><span class="stat-label">' + label + ' 연습 시간</span><b>' + VZ.minutes(total) + '</b><span class="small muted"><span data-ps-count>연습 ' + count + '회</span> · ' + days + '일 연습' + (fileTotal ? '<span data-file-time> · 녹음·파일 ' + VZ.minutes(fileTotal) + ' 포함</span>' : '') + '</span>' + compare + '</div>' +
      '<div class="stats stats-mini"><div class="stat"><b>' + recs.length + '개</b><span>녹음</span></div><div class="stat"><b>' + doneTasks.length + '개</b><span>끝난 디렉션</span></div><div class="stat"><b>' + (avg === '–' ? '–' : '★' + avg) + '</b><span>평균 만족도</span></div><div class="stat"><b>' + VZ.minutes(allTotal) + '</b><span>누적 연습 시간</span></div></div>' + didHtml +
      '<h2 class="sec">' + chartTitle + ' <span class="small muted" style="font-weight:500">단위: 분</span></h2>' + (period === 'all' ? '<div class="growth-chart-nav"><button type="button" class="btn sm secondary" data-chart-prev aria-label="이전 주 보기">←</button><span class="small muted">좌우로 밀어 모든 주 보기</span><button type="button" class="btn sm secondary" data-chart-next aria-label="다음 주 보기">→</button></div>' : '') + '<div class="card growth-week-chart"><div class="growth-chart-scroll" data-chart-scroll tabindex="0" role="region" aria-label="주별 연습 그래프"><div class="week" data-growth-chart style="grid-template-columns:repeat(' + cols.length + ',minmax(0,1fr));' + (period === 'all' ? 'min-width:' + Math.max(1, cols.length) * 48 + 'px' : '') + '">' + cols.map(([k, v, date, now]) => '<div title="' + esc((date ? date + ' 주 · ' : '') + VZ.minutes(v)) + '"' + (now ? ' class="today"' : '') + '><span style="font-size:10px">' + (v ? Math.round(v) : '') + '</span><span class="col' + (v ? '' : ' zero') + '" style="height:' + Math.max(3, Math.round(v / cmax * 80)) + 'px"></span>' + k + '</div>').join('') + '</div></div></div>' +
      '<h2 class="sec">곡별 연습량</h2><div class="seg growth-song-metric" role="group" aria-label="곡별 연습량 기준"><button type="button" data-song-metric="minutes" aria-pressed="' + (songMetric === 'minutes') + '">분</button><button type="button" data-song-metric="files" aria-pressed="' + (songMetric === 'files') + '">녹음 수</button></div><p class="small muted">' + (songMetric === 'files' ? '저장된 녹음 파일의 개수예요. 연습 횟수와는 따로 세요. 레슨·연습에 연결된 파일도 한 번만 세어요.' : '적어 둔 연습 시간을 더해요. 시간을 적지 않은 날의 곡 녹음은 녹음 길이로 세요.') + '</p>' + (songRows.length ? '<div class="card bars">' + songRows.map(([k, v], i) => '<' + (VZ.song(k) ? 'a href="#/song/' + encodeURIComponent(k) + '"' : 'div') + ' class="bar' + (i >= 8 && !songsOpen ? ' more-hidden' : '') + '" data-song-stat="' + esc(k) + '"><span class="ellipsis" title="' + esc(k === '__train' ? '기본기' : k === '__none' ? '곡 미지정' : VZ.songName(k)) + '">' + esc(k === '__train' ? '기본기' : k === '__none' ? '곡 미지정' : VZ.songName(k)) + '</span><span class="track"><span class="fill" style="width:' + Math.round(v / max * 100) + '%;display:block"></span></span><span>' + (songMetric === 'files' ? v + '개' : v < 0.5 ? '1분 미만' : VZ.minutes(v)) + '</span></' + (VZ.song(k) ? 'a' : 'div') + '>').join('') + (songRows.length > 8 ? '<button type="button" class="btn ghost sm block" data-songs-more>' + (songsOpen ? '접기' : '나머지 ' + (songRows.length - 8) + '곡 더 보기') + '</button>' : '') + '</div>' : VZ.empty('chart-bar', label + ' 연습 기록이 없어요.', '<button type="button" class="btn sm" data-log>연습 기록하기</button>')) +
      '<h2 class="sec">만족도 추이 <span class="small muted" style="font-weight:500">연습 별점 · 최근 ' + trend.length + '개</span></h2>' + (trend.length >= 2 ? '<div class="card"><div class="week rating-trend" style="grid-template-columns:repeat(' + trend.length + ',minmax(0,1fr))">' + trend.map(p => '<div title="' + esc(p.date) + ' ★' + p.rating + '"><span class="rating-val">★' + p.rating + '</span><span class="col" style="height:' + p.rating * 14 + 'px"></span>' + Number(p.date.slice(5, 7)) + '/' + Number(p.date.slice(8)) + '</div>').join('') + '</div></div>' : '<p class="small muted" style="margin:0 4px">만족도를 기록한 연습이 2개 이상이면 추이를 보여 드려요.</p>') +
      '<h2 class="sec">기록 요약</h2><div class="card small" style="display:grid;gap:6px">' + summary(ps, recs, doneTasks, label, es, count) + '</div>' +
      '<div class="btn-row" style="margin-top:16px"><a class="btn secondary" href="#/vocal-lab"><i class="ph ph-waveform"></i>곡 분석</a><a class="btn secondary" href="#/library"><i class="ph ph-waveform"></i>전체 녹음</a></div>';
    const scroll = host.querySelector('[data-chart-scroll]');
    if (period === 'all') scroll.scrollLeft = previousScroll ?? scroll.scrollWidth;
    host.querySelector('[data-chart-prev]')?.addEventListener('click', () => scroll.scrollBy({left:-Math.max(144, scroll.clientWidth * .8), behavior:'smooth'}));
    host.querySelector('[data-chart-next]')?.addEventListener('click', () => scroll.scrollBy({left:Math.max(144, scroll.clientWidth * .8), behavior:'smooth'}));
    host.querySelectorAll('[data-song-metric]').forEach(button => button.onclick = () => { songMetric = button.dataset.songMetric; draw(media); });
    host.querySelector('[data-songs-more]')?.addEventListener('click', () => { songsOpen = !songsOpen; draw(media); });
    host.querySelector('[data-log]')?.addEventListener('click', () => VZ.practiceSheet());
  };
  function summary(ps, recs, tasks, label, es, count) {
    if (!ps.length && !recs.length) return '<span class="muted">' + label + ' 기록이 아직 없어요. 녹음하거나 연습을 기록하면 요약이 생겨요.</span>';
    const lines = [];
    const train = ps.filter(p => p.practiceMode === 'training').reduce((a, p) => a + VZ.practiceMinutes(p), 0), song = ps.filter(p => p.practiceMode !== 'training').reduce((a, p) => a + VZ.practiceMinutes(p), 0);
    // 연습 n회 = records with at least 1 minute (D2); shorter ones are listed but not counted.
    if (ps.length) lines.push(label + ' ' + count + '번 연습했어요 (곡 연습 ' + VZ.minutes(song) + ', 기본기 ' + VZ.minutes(train) + ').');

    const top = [...es.reduce((m, e) => e.songId ? m.set(e.songId, (m.get(e.songId) || 0) + e.minutes) : m, new Map())].sort((a, b) => b[1] - a[1])[0];
    if (top && VZ.songTitle(top[0])) lines.push('가장 많이 연습한 곡은 “' + VZ.songTitle(top[0]) + '”이에요.');
    if (recs.length) lines.push('녹음 ' + recs.length + '개를 남겼어요. 시간을 적지 않은 날의 곡 녹음만 녹음 길이로 세요.');
    const open = VZ.db.assignments.filter(x => x.status !== 'done').length;
    lines.push('끝난 디렉션 ' + tasks.length + '개 · 남은 디렉션 ' + open + '개.');
    lines.push('<span class="muted">기록과 메모를 집계한 요약이에요. 음정·호흡·발성은 평가하지 않아요.</span>');
    return lines.map(x => '<div>' + (x.startsWith('<') ? x : esc(x)) + '</div>').join('');
  }
  draw(M.cached());
  const media = await M.list().catch(() => []); if (host.isConnected) draw(media);
  if (await M.fillDurations(media) && host.isConnected) draw(media);
}});

/* ---------- 설정 ---------- */
/* 시간대 (owner decision 2026-11-30): which day "today" is, and where weeks and months start and end. Stored as the
 * optional settings.timeZone (an IANA name); without it the device's zone is used. Stored dates of records never change. */
const timeZoneLabel = () => { const L = window.VzipLocalDay, set = L?.valid(VZ.db.settings?.timeZone) ? VZ.db.settings.timeZone : ''; return set ? set : '기기 시간대 (' + (L?.deviceZone() || 'UTC') + ')'; };
const timeZoneSheet = main => {
  const L = window.VzipLocalDay; if (!L) return;
  const current = L.valid(VZ.db.settings?.timeZone) ? VZ.db.settings.timeZone : '', device = L.deviceZone();
  let zones = []; try { zones = Intl.supportedValuesOf?.('timeZone') || []; } catch { zones = []; }
  zones = [...new Set([...zones, 'Asia/Seoul', 'UTC', device, ...(current ? [current] : [])])].filter(z => L.valid(z)).sort();
  VZ.sheet({title:'시간대', body:'<form id="time-zone-form"><label class="field"><span>오늘·이번 주·이번 달을 이 시간대로 셀게요</span><select name="zone" data-time-zone-select><option value="">기기 시간대 (' + VZ.esc(device) + ')</option>' +
    zones.map(z => '<option value="' + VZ.esc(z) + '"' + (z === current ? ' selected' : '') + '>' + VZ.esc(z) + '</option>').join('') + '</select></label><p class="small muted">이미 저장된 기록의 날짜는 바뀌지 않아요.</p></form>',
    foot:'<button type="submit" form="time-zone-form" class="btn block">저장</button>', onMount:(el, close) => {
      el.querySelector('form').onsubmit = e => { e.preventDefault(); const value = e.target.elements.namedItem('zone').value;
        if (value && !L.valid(value)) return;
        const ok = VZ.change(db => { db.settings ||= {}; if (value) db.settings.timeZone = value; else delete db.settings.timeZone; }, {silent:true});
        if (!ok) return; close();
        const sub = main.querySelector('[data-time-zone-label]'); if (sub) sub.textContent = timeZoneLabel();
        VZ.softRender(); VZ.toast('시간대를 저장했어요.'); };
    }});
};
VZ.route('settings', {title:'설정', back:true, tab:'keep', noAutoRefresh:true, render() {
  return '<div class="vz-settings">' +
    '<section class="vz-settings-account" aria-label="로그인 계정"><div class="vz-settings-cloud" data-cloud></div><span class="vz-sync-summary" data-sync-summary aria-hidden="true"></span></section>' +
    '<section class="vz-journey" aria-label="나의 노래 기록"><div class="vz-journey-content" data-journey><strong>기록을 불러오는 중이에요</strong></div></section>' +
    '<section class="vz-settings-section" data-settings-group="practice"><h2>연습</h2><div class="list icons vz-settings-list"><button type="button" class="item" data-daily-target><i class="ph ph-clock"></i><span class="item-main"><span class="item-title">하루 연습 목표 시간</span><span class="item-sub">현재 '+ VZ.esc(VZ.db.settings?.dailyTargetMinutes ?? window.vzipCloudUserDailyTarget?.() ?? 30) +'분 · 언제든 바꿀 수 있어요</span></span><i class="ph ph-caret-right chev"></i></button><button type="button" class="item" data-time-zone><i class="ph ph-globe"></i><span class="item-main"><span class="item-title">시간대</span><span class="item-sub" data-time-zone-label>' + VZ.esc(timeZoneLabel()) + '</span></span><i class="ph ph-caret-right chev"></i></button><button type="button" class="item" data-cats><i class="ph ph-tag"></i><span class="item-main"><span class="item-title">트레이닝 항목</span><span class="item-sub">발성·호흡 연습 분류</span></span><i class="ph ph-caret-right chev"></i></button>' +
      // 기준음 소리 (app/piano-ui.js): 피아노 / 맑은 소리, written only when a choice is tapped.
      (VZ.toneSoundRow ? VZ.toneSoundRow().replace('사이렌 · 화음</span>', '사이렌 · 화음 · 리듬</span>') : '') + // 곡 리듬's 피아노 멜로디 (app/song-fit.js) follows it too
      // 처음 안내 다시 보기 (app/onboarding.js): its own row; nothing is written until a step is tapped there.
      // 레슨 받아요 · 레슨비 기록 (app/lesson-tab.js): switches that write only when tapped; 레슨 질문 다시 보기.
      (VZ.lessonSettingsRows ? VZ.lessonSettingsRows() : '') +
      (window.VZIP_ONBOARDING_ENABLED !== false && VZ.onboarding ? '<a class="item" href="#/onboarding?again=1" data-onboarding-again><i class="ph ph-flag"></i><span class="item-main"><span class="item-title">처음 안내 다시 보기</span><span class="item-sub">준비하는 무대 · 첫 녹음 · 주간 목표</span></span><i class="ph ph-caret-right chev"></i></a>' : '') +
      '</div></section>' + (VZ.toneSoundPlaces ? VZ.toneSoundPlaces() : '') +
    '<section class="vz-settings-section" data-settings-group="analysis"><h2>분석</h2><div class="list icons vz-settings-list" data-auto-analysis></div></section>' +
    '<section class="vz-settings-section" data-settings-group="files"><h2>파일·저장</h2><div class="list icons vz-settings-list"><a class="item" href="#/processing-log" data-file-status-link><i class="ph ph-files"></i><span class="item-main"><span class="item-title">처리 내역</span><span class="item-sub" data-file-status>확인 중…</span></span><i class="ph ph-caret-right chev"></i></a><a class="item" href="#/storage"><i class="ph ph-hard-drives"></i><span class="item-main"><span class="item-title">저장 공간</span><span class="item-sub" data-storage-status>확인 중…</span></span><i class="ph ph-caret-right chev"></i></a><a class="item" href="#/library-tidy" data-tidy-settings><i class="ph ph-broom"></i><span class="item-main"><span class="item-title">녹음 정리</span><span class="item-sub">짧은 것·소리 없는 것·같은 날 여러 번 · 골라서 지우기</span></span><i class="ph ph-caret-right chev"></i></a><a class="item" href="recover.html" data-recover><i class="ph ph-magnifying-glass"></i><span class="item-main"><span class="item-title">녹음 찾기 (이 기기)</span><span class="item-sub">기기에 남은 녹음을 모두 보고 파일로 저장 · 삭제 없음</span></span><i class="ph ph-caret-right chev"></i></a><a class="item" href="#/data-export" data-export-link><i class="ph ph-download-simple"></i><span class="item-main"><span class="item-title">내 데이터 내보내기</span><span class="item-sub">기록과 녹음·악보 원본을 파일로 받기 · 기록 불러오기</span></span><i class="ph ph-caret-right chev"></i></a><a class="item" href="#/import-hub" data-import-hub-link><i class="ph ph-tray-arrow-down"></i><span class="item-main"><span class="item-title">기존 자료 가져오기</span><span class="item-sub">사진 앱·파일·음성 메모에 있던 녹음</span></span><i class="ph ph-caret-right chev"></i></a>' + (VZ.goodnotesScores?.().length ? '<button type="button" class="item" data-clear-goodnotes><i class="ph ph-notebook"></i><span class="item-main"><span class="item-title">굿노트에서 가져온 악보 지우기</span><span class="item-sub">' + VZ.goodnotesScores().length + '개 · 직접 올린 PDF 악보는 그대로</span></span><i class="ph ph-caret-right chev"></i></button>' : '') + '</div></section>' +
    '<section class="vz-settings-section" data-settings-group="more"><h2>공유</h2><div class="list icons vz-settings-list"><a class="item" href="#/shares" data-shares-link><i class="ph ph-link"></i><span class="item-main"><span class="item-title">공유 중인 링크</span><span class="item-sub">녹음 공유 링크 보기·끊기</span></span><i class="ph ph-caret-right chev"></i></a></div></section>' +
    // 지원용 (2026-12-10): screens a helper asks the person to open when something does not work. Same names as the screens.
    '<section class="vz-settings-section" data-settings-group="support"><h2>지원용</h2><div class="list icons vz-settings-list"><a class="item" href="#/bt-test" data-bt-test-link><i class="ph ph-speaker-high"></i><span class="item-main"><span class="item-title">블루투스 소리 확인</span><span class="item-sub">녹음할 때 소리가 어디서 나오는지 확인</span></span><i class="ph ph-caret-right chev"></i></a><a class="item" href="#/upload-check" data-upload-check-link><i class="ph ph-cloud-check"></i><span class="item-main"><span class="item-title">녹음 파일 점검</span><span class="item-sub">이 기기와 클라우드의 녹음 파일을 맞춰 보기 · 바꾸는 것 없음</span></span><i class="ph ph-caret-right chev"></i></a></div></section>' +
    '<p class="vz-settings-version">VOCAL.zip v' + VZ.version + '</p>' +
    (VZ.pianoCredit ? VZ.pianoCredit() : '') +
    '</div>';
}, mount(main) {
  VZ.lessonSettingsMount?.(main);
  // Daily time target: chosen at signup (account metadata), changeable here; stored on this account's records.
  main.querySelector('[data-daily-target]').onclick=()=>VZ.sheet({title:'하루 연습 목표 시간',body:'<form id="daily-target-form"><label class="field"><span>하루에 몇 분 연습할까요?</span><input name="minutes" type="number" min="1" max="1440" required inputmode="numeric" value="'+VZ.esc(VZ.db.settings?.dailyTargetMinutes ?? window.vzipCloudUserDailyTarget?.() ?? 30)+'"></label><p class="small muted">주간 연습에서 매일의 시간 목표로 사용해요.</p><p role="alert" class="small" style="margin:0;color:var(--vz-color-danger,#c93a3a)" data-target-error></p></form>',foot:'<button type="submit" form="daily-target-form" class="btn block">저장</button>',onMount:(el,close)=>{
    const field=el.querySelector('input[name="minutes"]'),hint=el.querySelector('[data-target-error]');
    const check=()=>{const v=Number(field.value);hint.textContent=field.value.trim()===''||(Number.isInteger(v)&&v>=1&&v<=1440)?'':'1분부터 1,440분 사이로 입력해 주세요.';};
    field.addEventListener('input',check);
    el.querySelector('form').onsubmit=e=>{e.preventDefault();const input=e.target.elements.namedItem('minutes'),value=Number(input.value);if(!Number.isInteger(value)||value<1||value>1440){el.querySelector('[data-target-error]').textContent='1분부터 1,440분 사이로 입력해 주세요.';return;}const ok=VZ.change(db=>{db.settings||={};db.settings.dailyTargetMinutes=value;},{silent:true});if(ok){close();
      // 설정 does not redraw by itself (noAutoRefresh): show the saved value in the row right away.
      const sub=main.querySelector('[data-daily-target] .item-sub');if(sub)sub.textContent='현재 '+value+'분 · 언제든 바꿀 수 있어요';
      VZ.softRender();VZ.toast('하루 목표 시간을 저장했어요.');}};
  }});
  main.querySelector('[data-time-zone]').onclick = () => timeZoneSheet(main);
  // A row with a switch: the whole row turns it (the switch itself is 51×31). Rows redraw, so this listens on the page.
  main.querySelector('.vz-settings').addEventListener('click', e => {
    if (e.target.closest('.switch,a,button,input,select,label')) return;
    const sw = e.target.closest('.vz-settings-list .item')?.querySelector(':scope > .switch');
    if (sw && !sw.disabled) sw.click();
  });
  VZ.toneSoundBind?.(main);
  const journey = main.querySelector('[data-journey]');
  const drawJourney = media => {
    if (!journey.isConnected) return;
    const valid = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !!VZ.parseYmd(d) && VZ.ymd(VZ.parseYmd(d)) === d && d <= VZ.today();
    const accountId = window.vzipCloudUserId?.() || localStorage.getItem('vzip_cloud_linked_user') || '';
    const shows = (VZ.db.performances || []).filter(p => accountId && p.ownerId === accountId);
    const dates = [...media.map(M.dateOf), ...VZ.db.lessons.map(l => l.date), ...shows.flatMap(p => [p.start, ...(p.sessions || []).map(x => x.date)])].filter(valid).sort();
    const first = dates[0];
    let duration = '';
    if (first) {
      const a = VZ.parseYmd(first), b = VZ.parseYmd(VZ.today());
      let months = (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth() - (b.getDate() < a.getDate() ? 1 : 0);
      months = Math.max(0, months);
      const years = Math.floor(months / 12), rest = months % 12;
      duration = months ? [years ? years + '년' : '', rest ? rest + '개월' : ''].filter(Boolean).join(' ') : Math.max(1, VZ.daysBetween(first, VZ.today()) + 1) + '일';
    }
    journey.innerHTML =
      (first ? '<strong><span>노래가 쌓인 시간</span><em>' + duration + '</em><small class="vz-journey-date">첫 기록 ' + esc(first.replace(/-/g, '.')) + '</small></strong>' : '<strong><span>노래가 쌓인 시간</span><em>첫 기록을 기다려요</em><small class="vz-journey-date">녹음·레슨·공연을 남겨보세요</small></strong>') +
      '<div class="vz-journey-stats"><div><span>내 곡</span><b>' + VZ.db.songs.length + '</b></div><div><span>녹음</span><b>' + media.length + '</b></div><div><span>레슨</span><b>' + VZ.db.lessons.length + '</b></div></div>';
  };
  drawJourney(M.cached());
  M.list().then(drawJourney).catch(() => {});
  VZ.autoAnalysisSettings?.(main.querySelector('[data-auto-analysis]')); // app/auto-analysis.js
  const root = document.getElementById('vzip-cloud-root');
  if (root) {
    main.querySelector('[data-cloud]').append(root); root.hidden = false;
    // One main action; the manual backup/restore tools stay one tap away.
    const box = root.querySelector('#cloud-signed-in .cloud-actions');
    if (box && !root.querySelector('.cloud-more')) {
      const more = document.createElement('details'); more.className = 'cloud-more';
      more.innerHTML = '<summary>동기화·백업 도구</summary><p class="small muted" data-cloud-detail-status style="margin:6px 0"></p><div class="cloud-actions"></div>';
      for (const id of ['cloud-upload', 'cloud-download', 'cloud-media-upload', 'cloud-media-download', 'vzip-legacy-import']) { const b = root.querySelector('#' + id); if (b) more.lastChild.append(b); }
      // 클라우드 기록 합쳐서 불러오기 is 지금 동기화 plus a page reload (cloud-sync.js: download() = sync({reload:true})), and the
      // app redraws on the merge anyway (vzip:data-changed → app/core.js) — one button is enough. Its handler stays.
      const pull = more.querySelector('#cloud-download'); if (pull) { pull.hidden = true; pull.style.display = 'none'; }
      box.after(more);
      // 로그아웃 is a plain row under the folded tools, not inside them.
      const out = root.querySelector('#cloud-logout'); if (out) more.after(out);
      const who = root.querySelector('#cloud-user');
      if (who && !who.closest('.cloud-account')) { const row = document.createElement('div'); row.className = 'cloud-account'; row.innerHTML = '<i class="ph-fill ph-user-circle"></i><div><small>로그인 계정</small></div>'; who.before(row); row.lastChild.append(who); }
    }
    const statusLine = root.querySelector('#cloud-status'), accountRow = root.querySelector('.cloud-account');
    if (statusLine && accountRow) accountRow.after(statusLine);
    main._vzSyncCleanup?.();
    const summary = main.querySelector('[data-sync-summary]');
    const paintSync = () => {
      if (!summary.isConnected) return;
      const raw = statusLine?.textContent || '', signed = !root.querySelector('#cloud-signed-in')?.hidden;
      // A status line about something else (a device list, a backup of files …) keeps the state shown last.
      const known = !signed ? 'off' : /오류|실패|확인 필요|못했/.test(raw) ? 'error' : /진행 중|합치는 중|연결 확인 중|동기화 중/.test(raw) ? 'busy' : /저장했어요|자동으로 서버에 저장/.test(raw) ? 'ok' : '';
      const state = known || (signed && lastSyncState !== 'off' ? lastSyncState : '') || 'busy';
      lastSyncState = state;
      summary.dataset.state = state;
      summary.textContent = state === 'off' ? '로그인하면 기록을 동기화할 수 있어요' : state === 'error' ? '동기화 확인 필요' : state === 'ok' ? '자동 동기화됨' : '동기화 상태 확인 중';
      const detail = root.querySelector('[data-cloud-detail-status]');
      if (detail) detail.textContent = raw;
    };
    const observer = new MutationObserver(paintSync);
    if (statusLine) observer.observe(statusLine, {childList:true, characterData:true, subtree:true});
    const signedPanel = root.querySelector('#cloud-signed-in');
    if (signedPanel) observer.observe(signedPanel, {attributes:true, attributeFilter:['hidden']});
    window.addEventListener('vzip:auth-changed', paintSync);
    main._vzSyncCleanup = () => { observer.disconnect(); window.removeEventListener('vzip:auth-changed', paintSync); };
    paintSync();
    const syncButton = root.querySelector('#cloud-upload');
    if (syncButton) { syncButton.textContent = '지금 동기화'; syncButton.setAttribute('aria-label', '지금 동기화: 기기와 클라우드 기록 합치기'); }
  }
  // 파일 상태 (v4: Settings hosts the file processing/backup/analysis status): one line from this device's records only —
  // the import journal, the backup queue and the on-device analyser. Details and retries live on 처리 내역.
  const fileStatus = main.querySelector('[data-file-status]');
  const paintFiles = media => {
    if (!fileStatus.isConnected) return;
    const failed = (VZ.processingLog?.read() || []).filter(r => r.state === 'failed').length;
    const local = M.localOnly(media).length, b = M.backupStatus(), analysing = VZ.autoAnalysisStatus?.()?.running, stopped = VZ.stoppedUpload?.state?.()?.left || 0;
    const parts = [failed ? '실패 ' + failed + '개 확인 필요' : '', stopped ? '중단된 업로드 ' + stopped + '개' : '',
      b.running ? '백업 중 ' + (b.done + b.failed) + '/' + b.total : local ? '기기에만 있는 파일 ' + local + '개' : window.vzipCloudSignedIn?.() && media.length ? '모두 백업됨' : '',
      analysing ? '분석 중' : ''].filter(Boolean);
    fileStatus.textContent = parts.join(' · ') || (media.length ? '녹음 ' + media.length + '개' : '처리할 파일이 없어요');
    fileStatus.closest('a').dataset.state = failed || stopped ? 'error' : b.running || local || analysing ? 'busy' : 'ok';
  };
  paintFiles(M.cached());
  M.list().then(paintFiles).catch(() => {});
  const status = main.querySelector('[data-storage-status]');
  (async () => {
    const r2 = window.VzipR2, signed = !!window.vzipCloudSignedIn?.();
    // Plain words (2026-12-10): which cloud store is in use is a helper's detail, on 저장 공간 › 지원용 자세한 정보.
    let ok = true; if (signed && r2?.configured()) { try { ok = await r2.ready(); } catch { ok = false; } }
    const text = !signed ? '로그인하면 클라우드에 백업돼요' : ok ? '앱 기록과 녹음 파일이 쓰는 공간 보기' : '클라우드 저장소 확인 필요 · 새 파일은 안전하게 저장돼요';
    if (status.isConnected) status.textContent = text;
  })();
  main.querySelector('[data-cats]').onclick = categorySheet;
  const clearGoodnotes = main.querySelector('[data-clear-goodnotes]');
  if (clearGoodnotes) clearGoodnotes.onclick = async () => {
    const n = VZ.goodnotesScores().length; if (!n) { VZ.render(); return; }
    if (!await VZ.confirm('굿노트 악보 ' + n + '개 삭제', '굿노트에서 가져온 악보 ' + n + '개와 그 악보의 필기, 음표 변환 결과를 지울까요? 클라우드의 파일도 지워지고 되돌릴 수 없어요.\n직접 올린 PDF 악보, 곡, 녹음, 가사, MR은 그대로예요.', {ok:n + '개 삭제', danger:true})) return;
    const sub = clearGoodnotes.querySelector('.item-sub'); clearGoodnotes.disabled = true;
    try {
      const r = await VZ.clearGoodnotesScores({onProgress:x => { sub.textContent = '지우는 중 ' + (x.removed + x.failed) + ' / ' + x.total; }});
      VZ.toast('굿노트 악보 ' + r.removed + '개를 지웠어요.' + (r.failed ? ' ' + r.failed + '개는 지우지 못해 그대로 남겼어요.' : ''), r.failed ? 'error' : undefined);
    } catch (err) { VZ.toast('지우다가 멈췄어요: ' + err.message, 'error'); }
    VZ.render();
  };
}, leave() {
  document.getElementById('view')?._vzSyncCleanup?.();
  const root = document.getElementById('vzip-cloud-root'), park = document.getElementById('vzip-park');
  if (root && park) { park.append(root); }
}});
let lastSyncState = '';
/* 트레이닝 항목 (설정 › 연습): the person's own groups (분류) and their items (세부 항목) for the practice form.
 * 2026-12-10: a group and an item can be renamed and removed. Removing only takes the name off this list — a practice
 * row keeps its own text (categoryLabel · detail), so past records read as before. Asked first, every time. */
function categorySheet() {
  const icon = (attr, label, ph) => '<button type="button" class="icon-btn" ' + attr + ' aria-label="' + esc(label) + '" title="' + esc(label) + '"><i class="ph ph-' + ph + '" aria-hidden="true"></i></button>';
  const editForm = (attr, value, label, max) => '<form class="row vz-cat-edit" ' + attr + '><input type="text" maxlength="' + max + '" value="' + esc(value) + '" aria-label="' + esc(label) + '" style="min-height:44px;min-width:0;flex:1"><button type="submit" class="btn sm">저장</button><button type="button" class="btn sm ghost" data-edit-cancel>취소</button></form>';
  let editing = null; // {cat, item?} — the one name being changed
  const draw = el => {
    const cats = VZ.db.categories || [];
    el.querySelector('[data-cl]').innerHTML = cats.length ? cats.map(c => {
      const head = editing && editing.cat === c.id && editing.item == null ? editForm('data-rename-cat="' + esc(c.id) + '"', c.name, c.name + ' 분류 이름', 40)
        : '<div class="row between" style="gap:8px"><strong style="min-width:0;overflow-wrap:anywhere">' + esc(c.name) + '</strong><span class="row" style="flex:none;gap:0">' + icon('data-cat-rename="' + esc(c.id) + '"', c.name + ' 분류 이름 바꾸기', 'pencil-simple') + icon('data-cat-del="' + esc(c.id) + '"', c.name + ' 분류 지우기', 'trash') + '</span></div>';
      const items = (c.items || []).map((i, n) => editing && editing.cat === c.id && editing.item === n ? editForm('data-rename-item="' + esc(c.id) + '" data-n="' + n + '"', i, i + ' 이름', 60)
        : '<div class="row between vz-cat-item" data-cat-item style="gap:8px;min-height:44px"><span style="min-width:0;overflow-wrap:anywhere">' + esc(i + (c.sub?.[i]?.length ? ' › ' + c.sub[i].join(', ') : '')) + '</span><span class="row" style="flex:none;gap:0">' + icon('data-item-rename="' + esc(c.id) + '" data-n="' + n + '"', i + ' 이름 바꾸기', 'pencil-simple') + icon('data-item-del="' + esc(c.id) + '" data-n="' + n + '"', i + ' 지우기', 'trash') + '</span></div>').join('');
      return '<div class="card flat" data-cat="' + esc(c.id) + '" style="margin-bottom:8px">' + head + '<div style="margin:4px 0 8px">' + (items || '<p class="small muted" style="margin:8px 0">아직 세부 항목이 없어요.</p>') + '</div><form class="row" data-add-item="' + esc(c.id) + '"><input type="text" maxlength="60" placeholder="세부 항목 추가" aria-label="' + esc(c.name) + ' 세부 항목" style="min-height:44px;min-width:0;flex:1"><button type="submit" class="btn sm secondary" style="flex:none;white-space:nowrap">추가</button></form></div>';
    }).join('') : '<p class="muted" data-cat-empty style="margin:4px 0 12px">아직 분류가 없어요. 아래에서 새 분류를 추가해 보세요.</p>';
    el.querySelector('.vz-cat-edit input')?.focus({preventScroll:true});
  };
  VZ.sheet({title:'트레이닝 항목', body:'<p class="small muted" style="margin:0 0 10px">연습을 기록할 때 고르는 분류와 세부 항목이에요. 이름을 바꾸거나 지워도 지난 연습 기록은 그대로 남아요.</p><div data-cl></div><form class="row" data-add-cat style="margin-top:8px"><input type="text" maxlength="40" placeholder="새 분류 (예: 고음)" aria-label="새 분류" style="min-height:44px;min-width:0;flex:1"><button type="submit" class="btn sm" style="flex:none;white-space:nowrap">분류 추가</button></form>',
    onMount:el => {
      draw(el);
      el.addEventListener('click', async e => {
        const b = e.target.closest('button'); if (!b) return;
        const d = b.dataset, cat = id => (VZ.db.categories || []).find(x => x.id === id);
        if (d.editCancel != null) { editing = null; draw(el); return; }
        if (d.catRename) { editing = {cat:d.catRename}; draw(el); return; }
        if (d.itemRename) { editing = {cat:d.itemRename, item:Number(d.n)}; draw(el); return; }
        if (d.catDel) {
          const c = cat(d.catDel); if (!c) return;
          const n = (c.items || []).length;
          if (!await VZ.confirm('‘' + c.name + '’ 분류 지우기', '이 분류' + (n ? '와 세부 항목 ' + n + '개' : '') + '를 목록에서 지울까요?\n지난 연습 기록은 그대로 남아요.', {ok:'지우기', danger:true})) return;
          if (VZ.change(db => { db.categories = (db.categories || []).filter(x => x.id !== c.id); }, {silent:true})) { editing = null; draw(el); VZ.toast('분류를 지웠어요. 지난 연습 기록은 그대로예요.'); }
          return;
        }
        if (d.itemDel) {
          const c = cat(d.itemDel), name = c?.items?.[Number(d.n)]; if (name == null) return;
          if (!await VZ.confirm('‘' + name + '’ 지우기', '‘' + c.name + '’ 분류에서 이 세부 항목을 지울까요?\n지난 연습 기록은 그대로 남아요.', {ok:'지우기', danger:true})) return;
          if (VZ.change(db => { const x = db.categories.find(y => y.id === c.id); if (!x) return; x.items = (x.items || []).filter(i => i !== name); if (x.sub && name in x.sub) { x.sub = {...x.sub}; delete x.sub[name]; } }, {silent:true})) { editing = null; draw(el); VZ.toast('세부 항목을 지웠어요. 지난 연습 기록은 그대로예요.'); }
        }
      });
      el.addEventListener('submit', e => {
        e.preventDefault();
        const f = e.target, input = f.querySelector('input'), v = input.value.trim(); if (!v) return;
        if (f.dataset.renameCat) {
          if ((VZ.db.categories || []).some(x => x.id !== f.dataset.renameCat && x.name === v)) { VZ.toast('같은 이름의 분류가 이미 있어요.', 'error'); return; }
          if (VZ.change(d => { const c = d.categories.find(x => x.id === f.dataset.renameCat); if (c) c.name = v; }, {silent:true})) { editing = null; draw(el); }
          return;
        }
        if (f.dataset.renameItem) {
          const n = Number(f.dataset.n), c0 = (VZ.db.categories || []).find(x => x.id === f.dataset.renameItem), old = c0?.items?.[n];
          if (old == null) return;
          if (old !== v && c0.items.includes(v)) { VZ.toast('같은 이름의 세부 항목이 이미 있어요.', 'error'); return; }
          if (old === v || VZ.change(d => { const c = d.categories.find(x => x.id === f.dataset.renameItem); if (!c) return; c.items = c.items.map((i, k) => k === n ? v : i); if (c.sub && old in c.sub) { const {[old]:kept, ...rest} = c.sub; c.sub = {...rest, [v]:kept}; } }, {silent:true})) { editing = null; draw(el); }
          return;
        }
        const ok = f.dataset.addItem ? VZ.change(d => { const c = d.categories.find(x => x.id === f.dataset.addItem); c.items ||= []; if (!c.items.includes(v)) c.items.push(v); }, {silent:true})
          : VZ.change(d => { d.categories ||= []; d.categories.push({id:VZ.uid(), name:v, items:[]}); }, {silent:true});
        if (ok) { draw(el); el.querySelector('[data-add-cat] input').value = ''; }
      });
    }});
}

/* ---------- 공유받은 파일 (share target) ---------- */
async function receiveShared() {
  const params = new URLSearchParams(location.search);
  if (params.has('share_error')) { VZ.toast('공유한 파일을 받지 못했어요. 앱에서 직접 가져와 주세요.', 'error'); history.replaceState(null, '', location.pathname + location.hash); return; }
  if (!params.has('shared')) return;
  history.replaceState(null, '', location.pathname + '#/library');
  try {
    const db = await new Promise((res, rej) => { const r = indexedDB.open('vzip_share_inbox_v1', 1); r.onupgradeneeded = () => r.result.createObjectStore('files', {keyPath:'id'}); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const files = await new Promise((res, rej) => { const t = db.transaction('files', 'readonly').objectStore('files').getAll(); t.onsuccess = () => res(t.result || []); t.onerror = () => rej(t.error); });
    let n = 0;
    for (const f of files) {
      const type = M.typeOf({name:f.name, type:f.type});
      await M.importFile(new File([f.blob], f.name || '공유 파일', {type, lastModified:f.lastModified || Date.now()}), {id:f.id, songId:'', song:''});
      await new Promise(res => { const t = db.transaction('files', 'readwrite'); t.objectStore('files').delete(f.id); t.oncomplete = t.onerror = res; });
      n++;
    }
    db.close();
    if (n) VZ.toast('공유한 파일 ' + n + '개를 전체 녹음에 저장했어요.');
  } catch (e) { VZ.toast('공유 파일 저장 실패: ' + e.message, 'error'); }
}
VZ.receiveShared = receiveShared;
})();



