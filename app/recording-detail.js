/* 녹음 화면 (#/take/<id>; owner-approved design, 2026-11-27): what a recording row of 곡 상세 › 녹음 opens. One light page,
 * 뒤로 returns to the song's list at the same place (app/views-main.js keeps it). It only reads and calls existing actions:
 *   카드 1   녹음 유형 · 공연 · 연습/레슨 기록 연결됨 chips, the song title, "11월 10일 화요일 · 1:00 · 클라우드", the saved
 *            waveform (or a plain track) with the playing position, ▶ (M.player underneath: the same loading, iPhone tap rule
 *            and messages as every list), ‹ › the song's older / newer recording, 내 만족도 (the recording's own rating, else
 *            the linked practice's, read-only; tap → 정보 수정), 감상 메모, and the goal it is linked to (빼기 · 시간·녹음)
 *            or the 오늘의 연습 / practice record that holds it (named only).
 *   분석 결과 up to six values of this recording's saved analysis (음정 · 안정성 · 최고음 · 음역 · 호흡 · 고음, as
 *            VzipGrowthMetrics.single reads them), 처음 녹음과 비교 (곡 분석 › 두 녹음 비교 with the song's first take and this
 *            one) and 구간 자세히 (곡 분석 with this take open: 이 녹음 자세히). Not analysed: one line + 이 녹음 분석하기
 *            (VZ.openAnalysisSelection, the ⋯ menu's 보컬 분석).
 *   자세히   (merge 6, 2026-11-29: the former 녹음 분석 screen #/analysis/<id>, which now redirects here with ?detail=1)
 *            a fold under 분석 결과: opened, VZ.recordingAnalysisDetail (app/analysis.js) analyses the whole recording on
 *            this device as that screen did — pitch curve (tap to play there), MR / AI separation / confidence notes,
 *            measurement cards with 들어 보기 moments, 측정 방식별 비교, the same saving rule and 다시 분석해서 저장. Closed
 *            by default (nothing heavy runs on an ordinary visit); ?detail=1 opens it. ?from=growth: reached from 성장, so
 *            the bottom nav lights 성장 instead of 내 곡.
 *   rows     연습 기록 (VZ.practiceDetail: edit / delete) or 레슨 기록 (#/lesson/<id>) when one holds this recording,
 *            곡 분석에서 보기 (#/growth-song/<songId>), 다른 곡으로 옮기기 (the ⋯ menu's 곡 지정 flow).
 *   ⋯        the shared recording menu (app/recording-menu.js): 재생 · 정보 수정 · 곡 지정 · 녹음 유형 · 공유 · 보컬 분석 ·
 *            다운로드 · 파일 삭제 (its own confirmation; then back to the list).
 *   잠금화면  (2026-11-30) the iPhone lock screen / 제어 센터 / Apple Watch 지금 재생 (Media Session): "곡 · 11월 16일",
 *            "VOCAL.zip · 곡 녹음", ▶/❚❚, 10초 뒤로·앞으로, 위치 이동, and ‹ › = this screen's ‹ › (none there: greyed). The
 *            player is M.player's plain <audio> element, so it keeps playing with the screen off. The lock screen is
 *            shared with 듣고 고르기 (app/listen-session.js) through VZ.mediaSessionOwner: a running session there is
 *            not taken over by just opening this screen (only by playing here), and leaving clears only what is ours.
 *   양쪽 귀  (2026-11-30, app/one-side.js) a take known to play in one ear only shows "한쪽 귀로만 들려요 · 양쪽으로
 *            고치기" under the player; a fixed one "양쪽 귀로 고친 파일로 들어요 · 원본으로 듣기". Not known yet: a quiet
 *            "한쪽 귀로만 들리면 · 확인하기" under 자세히 (reads the file only).
 * Every change goes through VZ.editMedia, VZ.recordingMenu, VZ.saveRecordingSong, M.remove, and (양쪽 귀) the take's own
 * `playback` reference through M.savePlayback; the original file is never changed. */
(() => {
'use strict';
const VZ = window.VZ, M = VZ?.media;
if (!VZ || !M) return;
const esc = VZ.esc;
const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
const BARS = 54;
let player = null, cleanup = [];
let carryPlay = null;   // a take reached with ‹ › from the lock screen while playing: it starts playing when its screen opens
const LOCK_ACTIONS = ['play', 'pause', 'seekbackward', 'seekforward', 'seekto', 'previoustrack', 'nexttrack'];
const stop = () => { player?.destroy(); player = null; cleanup.splice(0).forEach(fn => { try { fn(); } catch {} }); };

/** "11월 10일 화요일" */
const longDay = ymd => { const d = VZ.parseYmd(ymd); if (!d) return '날짜 미상'; return (d.getFullYear() !== new Date().getFullYear() ? d.getFullYear() + '년 ' : '') + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + DAYS[d.getDay()] + '요일'; };
/** The song's recordings in time order (oldest first), as 곡 상세 lists them the other way round. */
const order = (a, b) => String(M.dateOf(a) || '').localeCompare(String(M.dateOf(b) || '')) || (Number(a.created) || 0) - (Number(b.created) || 0) || String(a.id).localeCompare(String(b.id));
const songOf = item => item?.songId && VZ.song(item.songId) && !(VZ.db.deleted?.songs || []).map(String).includes(String(item.songId)) ? VZ.song(item.songId) : null;
/** The lesson or practice record that holds this recording, if any (the same rule as 곡 상세's chip). */
function linkedRecord(item) {
  const lesson = (VZ.db.lessons || []).find(l => (l.recordings || []).some(x => x.id === item.id));
  if (lesson) return {kind:'lesson', record:lesson};
  const practice = (VZ.db.practices || []).find(p => (p.mediaIds || []).includes(item.id));
  return practice ? {kind:'practice', record:practice} : null;
}
const canAnalyze = item => M.songSearchEligible(item) && !!songOf(item);
const analysisOf = item => item?.analysis?.metrics ? item.analysis : null;
const fromGrowth = () => /[?&]from=growth(&|$)/.test(location.hash);

/** Up to six measured values of one analysis: [label, value]. Nothing is made up; a value that is not there is left out. */
function tiles(a, song) {
  const m = a.metrics, out = [], G = window.VzipGrowthMetrics;
  const num = v => typeof v === 'number' && Number.isFinite(v) ? v : null;
  const into = num(m.intonation?.meanAbsCents), wob = num(m.stability?.wobbleCents), phrase = num(m.breath?.medianPhrase);
  if (into != null) out.push(['음정', '±' + into + ' cent', 'intonation']);
  if (wob != null) out.push(['안정성', '±' + wob + ' cent', 'stability']);
  // The ONE 최고음 rule (G.topNote, also 곡 분석 › 녹음별), named for what it is.
  const high = G?.topNote ? G.topNote(a) : a.v >= 2 && m.range?.stableHigh?.note ? {note:m.range.stableHigh.note, label:'안정 최고음'} : null;
  if (high) out.push([high.label, high.note, 'high-note']);
  const main = m.range?.main, low = main?.low || m.range?.low, top = main?.high || m.range?.high;
  if (low && top) out.push(['음역', low + '–' + top, 'range']);
  if (phrase != null) out.push(['호흡', phrase + '초', 'phrase']);
  try {
    const ref = song?.vocalRange && Number.isFinite(song.vocalRange.highMidi) ? song.vocalRange : null;
    const h = G?.single?.(a, {reference:ref})?.high;
    if (h?.state === 'reference' && num(h.wobble) != null) out.push(['고음', '±' + h.wobble + ' cent', 'high']);
  } catch {}
  return out.slice(0, 6);
}

VZ.route('take', {title:'녹음 자세히', get tab() { return fromGrowth() ? 'growth' : 'songs'; }, back:true, noAutoRefresh:true,
  actions:() => '<button type="button" class="icon-btn" data-recd-more aria-label="녹음 더보기"><i class="ph ph-dots-three-outline"></i></button>',
  render:() => '<div class="vz-recd" data-recd><p class="vz-recd-loading" role="status">녹음을 불러오는 중…</p></div>',
  leave() {
    stop();
    // Going anywhere but back to the song's list (or to its next recording): the list starts at the top next time.
    if (!/^#\/(song|take)\//.test(location.hash)) VZ.songListReturn?.clear();
  },
  async mount(main, r) {
    stop();
    const id = r.params[0], host = main.querySelector('[data-recd]');
    let list = await M.list().catch(() => M.cached());
    if (!host.isConnected) return;
    let item = list.find(m => String(m.id) === String(id));
    if (!item) { host.innerHTML = VZ.empty('waveform', '녹음을 찾을 수 없어요. 삭제됐을 수 있어요.', '<a class="btn sm" href="#/library">전체 녹음으로</a>'); document.querySelector('[data-recd-more]')?.remove(); return; }
    const wave = Array.isArray(item.waveform) ? item.waveform.filter(v => Number.isFinite(Number(v))) : [];
    const bars = [];
    if (wave.length) { const step = wave.length / BARS; for (let i = 0; i < BARS; i++) { const part = wave.slice(Math.floor(i * step), Math.max(Math.floor(i * step) + 1, Math.floor((i + 1) * step))).map(Number); bars.push(part.length ? Math.max(...part) : 0); } }
    const peak = Math.max(.01, ...bars);
    host.innerHTML =
      '<section class="vz-recd-card vz-recd-main" aria-labelledby="vz-recd-title">' +
        '<div class="vz-recd-chips" data-recd-chips></div>' +
        '<h2 class="vz-recd-title" id="vz-recd-title" data-recd-title></h2>' +
        '<p class="vz-recd-meta" data-recd-meta></p>' +
        '<div class="vz-recd-wave' + (bars.length ? '' : ' is-track') + '" data-recd-wave>' +
          (bars.length ? bars.map(v => '<span style="height:' + Math.max(14, Math.round(v / peak * 100)) + '%"></span>').join('') : '<span class="vz-recd-track"><span data-recd-fill></span></span>') +
          '<input type="range" min="0" max="1000" step="1" value="0" data-recd-seek aria-label="재생 위치">' +
        '</div>' +
        '<div class="vz-recd-times"><span data-recd-now>0:00</span><span data-recd-total>' + esc(VZ.clock(item.durationSeconds)) + '</span></div>' +
        '<div class="vz-recd-controls">' +
          '<button type="button" class="vz-recd-skip" data-recd-prev aria-label="이전 녹음"><i class="ph ph-caret-left" aria-hidden="true"></i></button>' +
          '<button type="button" class="vz-recd-play" data-recd-play aria-label="재생"><i class="ph-fill ph-play" aria-hidden="true"></i></button>' +
          '<button type="button" class="vz-recd-skip" data-recd-next aria-label="다음 녹음"><i class="ph ph-caret-right" aria-hidden="true"></i></button>' +
        '</div>' +
        '<div class="vz-recd-engine" data-recd-engine></div>' +
        '<div class="vz-oneside" data-recd-side hidden></div>' +
        '<button type="button" class="vz-recd-rating" data-recd-rating></button>' +
        '<p class="vz-recd-review" data-recd-review hidden></p>' +
        '<div class="vz-recd-goal" data-recd-goal hidden></div>' +
      '</section>' +
      '<section class="vz-recd-card" data-recd-analysis aria-labelledby="vz-recd-analysis-title"><div data-recd-analysis-body></div>' +
        '<details class="vz-recd-more" data-recd-ana-more hidden><summary class="vz-recd-more-row"><span><strong>자세히</strong><small>음높이 곡선 · 측정값 · 방식별 비교</small></span><i class="ph ph-caret-down" aria-hidden="true"></i></summary>' +
          '<div class="vz-recd-ana" data-recd-ana></div></details>' +
        '<div class="vz-oneside-quiet" data-recd-sidecheck hidden></div>' +
      '</section>' +
      '<nav class="vz-recd-card vz-recd-rows" data-recd-rows aria-label="이 녹음과 연결된 곳"></nav>';
    const $ = s => host.querySelector(s);

    /* ----- player: M.player does the loading and playing; this card is its face ----- */
    player = M.player($('[data-recd-engine]'), item, {});
    const el = player.el, playBtn = $('[data-recd-play]'), seek = $('[data-recd-seek]');
    const duration = () => Number.isFinite(el.duration) && el.duration > 0 ? el.duration : Number(item.durationSeconds) || 0;
    const paintTime = () => {
      const d = duration(), p = d ? Math.min(1, (el.currentTime || 0) / d) : 0;
      $('[data-recd-now]').textContent = VZ.clock(el.currentTime || 0);
      $('[data-recd-total]').textContent = VZ.clock(d);
      if (!seek.matches(':active')) seek.value = String(Math.round(p * 1000));
      seek.setAttribute('aria-valuetext', VZ.clock(el.currentTime || 0) + ' / ' + VZ.clock(d));
      const on = Math.round(p * BARS);
      host.querySelectorAll('[data-recd-wave] > span:not(.vz-recd-track)').forEach((b, i) => b.classList.toggle('on', i < on));
      const fill = $('[data-recd-fill]'); if (fill) fill.style.width = (p * 100).toFixed(1) + '%';
    };
    const paintPlay = () => {
      const playing = !el.paused;
      playBtn.innerHTML = '<i class="ph-fill ph-' + (playing ? 'pause' : 'play') + '" aria-hidden="true"></i>';
      playBtn.setAttribute('aria-label', playing ? '일시정지' : '재생');
    };
    for (const [type, fn] of [['timeupdate', paintTime], ['loadedmetadata', paintTime], ['durationchange', paintTime], ['play', paintPlay], ['pause', paintPlay], ['ended', paintPlay]]) el.addEventListener(type, fn);
    playBtn.onclick = () => el.paused ? player.play() : player.pause();
    seek.oninput = () => { const d = duration(); if (d) player.seek(seek.value / 1000 * d); paintTime(); };

    /* ----- the parts that follow the data (redrawn after an edit, a move, an analysis) ----- */
    const neighbours = () => {
      const song = songOf(item); if (!song) return [null, null];
      const same = list.filter(m => m.songId === item.songId).sort(order), at = same.findIndex(m => String(m.id) === String(item.id));
      return [at > 0 ? same[at - 1] : null, at >= 0 && at < same.length - 1 ? same[at + 1] : null];
    };
    const go = other => { if (other) location.replace('#/take/' + encodeURIComponent(other.id) + (fromGrowth() ? '?from=growth' : '')); };
    $('[data-recd-prev]').onclick = () => go(neighbours()[0]);
    $('[data-recd-next]').onclick = () => go(neighbours()[1]);

    /* ----- lock screen · 제어 센터 · Apple Watch (Media Session; see the header) ----- */
    const ms = navigator.mediaSession || null, token = {}, own = player;
    const ours = () => !!ms && VZ.mediaSessionOwner === token;
    const on = (action, fn) => { try { ms.setActionHandler(action, fn); } catch {} };
    const lockMeta = () => {
      const song = songOf(item), d = VZ.parseYmd(M.dateOf(item));
      try {
        ms.metadata = new MediaMetadata({
          title:[song ? song.title : M.label(item), d ? (d.getMonth() + 1) + '월 ' + d.getDate() + '일' : ''].filter(Boolean).join(' · '),
          artist:'VOCAL.zip · ' + M.recordingTypeName(M.recordingCategory(item)),
          album:'VOCAL.zip',
          artwork:[{src:'apple-touch-icon.png', sizes:'180x180', type:'image/png'}]});
      } catch {}
    };
    let positionAt = 0;
    const lockPosition = force => {
      if (!ours() || typeof ms.setPositionState !== 'function') return;
      const now = Date.now(); if (!force && now - positionAt < 1000) return;
      const d = duration(); if (!(d > 0)) return;
      positionAt = now;
      try { ms.setPositionState({duration:d, position:Math.max(0, Math.min(d, el.currentTime || 0)), playbackRate:el.playbackRate || 1}); } catch {}
    };
    const lockState = () => { if (ours()) try { ms.playbackState = el.paused ? 'paused' : 'playing'; } catch {} };
    const lockGo = other => { if (!el.paused) carryPlay = String(other.id); go(other); };
    const skip = by => { own.seek((el.currentTime || 0) + by); lockPosition(true); };
    const lockHandlers = () => {
      const [prev, next] = neighbours();
      on('play', () => own.play());
      on('pause', () => own.pause());
      on('seekbackward', d => skip(-(Number(d?.seekOffset) || 10)));
      on('seekforward', d => skip(Number(d?.seekOffset) || 10));
      on('seekto', d => {
        if (!Number.isFinite(d?.seekTime)) return;
        if (d.fastSeek && typeof el.fastSeek === 'function') el.fastSeek(d.seekTime); else own.seek(d.seekTime);
        lockPosition(true);
      });
      // No older / newer take: no handler, so the lock screen greys the button out.
      on('previoustrack', prev ? () => lockGo(prev) : null);
      on('nexttrack', next ? () => lockGo(next) : null);
    };
    const claim = () => { if (!ms) return; VZ.mediaSessionOwner = token; lockMeta(); lockHandlers(); lockState(); lockPosition(true); };
    cleanup.push(() => {
      if (!ours()) return;   // 듣고 고르기 (or the next take's screen) holds it now: left as it is
      VZ.mediaSessionOwner = null;
      try { ms.metadata = null; } catch {}
      LOCK_ACTIONS.forEach(a => on(a, null));
      try { ms.playbackState = 'none'; } catch {}
      try { ms.setPositionState?.(); } catch {}
      // A 듣고 고르기 session still running gets its title and buttons back.
      const ls = VZ.listenSession?.state?.(); if (ls && !ls.over) VZ.listenSession.claim?.();
    });
    el.addEventListener('play', claim);
    for (const type of ['pause', 'ended']) el.addEventListener(type, () => { lockState(); lockPosition(true); });
    for (const type of ['loadedmetadata', 'durationchange', 'ratechange', 'seeked']) el.addEventListener(type, () => lockPosition(true));
    el.addEventListener('timeupdate', () => lockPosition(false));

    const paintMain = () => {
      const song = songOf(item), link = linkedRecord(item), kind = M.recordingCategory(item);
      $('[data-recd-chips]').innerHTML = '<span class="vz-recd-chip is-kind">' + esc(M.recordingTypeName(kind)) + '</span>' +
        (M.isPerformance(item) ? '<span class="vz-recd-chip">공연</span>' : '') +
        (link ? '<span class="vz-recd-chip" data-recd-linked>' + (link.kind === 'lesson' ? '레슨 기록 연결됨' : '연습 기록 연결됨') + '</span>' : '');
      const title = $('[data-recd-title]');
      title.textContent = song ? song.title : M.label(item);
      title.title = M.label(item);
      $('[data-recd-meta]').textContent = [longDay(M.dateOf(item)), item.durationSeconds ? VZ.clock(item.durationSeconds) : '', item.cloud ? '클라우드' : '기기', song && M.label(item) !== song.title && !M.label(item).startsWith(song.title + ' ') ? M.label(item) : ''].filter(Boolean).join(' · ');
      const [prev, next] = neighbours();
      $('[data-recd-prev]').disabled = !prev; $('[data-recd-next]').disabled = !next;
      host.querySelector('.vz-recd-controls').classList.toggle('is-single', !prev && !next);
      // 내 만족도: the recording's own rating; without one, the linked practice's (read-only). Tap: 정보 수정, where it is set.
      const own = Number(item.rating) || 0, fromPractice = !own && link?.kind === 'practice' ? Number(link.record.rating) || 0 : 0, stars = own || fromPractice;
      const rating = $('[data-recd-rating]');
      rating.innerHTML = '<span class="vz-recd-rating-label">내 만족도' + (fromPractice ? ' <small>연습 기록</small>' : '') + '</span>' +
        (stars ? '<span class="vz-recd-stars" aria-hidden="true">' + '★'.repeat(stars) + '<span class="off">' + '★'.repeat(5 - stars) + '</span></span>' : '<span class="vz-recd-stars-empty">아직 없어요</span>');
      rating.setAttribute('aria-label', '내 만족도 ' + (stars ? stars + '점' + (fromPractice ? ' (연습 기록)' : '') : '없음') + ' · 정보 수정 열기');
      rating.dataset.stars = String(stars);
      const review = $('[data-recd-review]'), text = String(item.review || '').trim();
      review.hidden = !text; review.textContent = text;
    };
    /* 목표에 묶임 (녹음 자동으로 묶기, 2026-11-29): the goal this take is linked to, with 빼기 (only that link goes, through
     * VzipGoalRoutines.unlinkRecording; the take and every minute stay) and, for a done goal, its 시간·녹음 sheet. A take
     * linked by 오늘의 연습 or a practice record is only named here (its record is edited where it is). */
    const paintGoal = () => {
      const box = $('[data-recd-goal]'), R = window.VzipGoalRoutines, link = R?.recordingLink?.(VZ.db, item.id);
      if (!link) { box.hidden = true; box.innerHTML = ''; return; }
      const icon = '<i class="ph ph-target" aria-hidden="true"></i>';
      if (link.kind !== 'goal') {
        box.innerHTML = icon + '<span class="vz-recd-goal-text" data-recd-goal-text>' + (link.kind === 'practice-set' ? '오늘의 연습 기록에 묶여 있어요' : '연습 기록에 묶여 있어요') + '</span>';
        box.hidden = false; return;
      }
      const g = link.goal, when = g.date === VZ.today() ? '오늘' : VZ.dateLabel(g.date), done = g.completed === true;
      box.innerHTML = icon + '<span class="vz-recd-goal-text" data-recd-goal-text>' + esc(when + " '" + (g.title || '목표') + "' 목표에 묶여 있어요") + '</span>' +
        '<span class="vz-recd-goal-actions">' + (done && VZ.goalPerformanceSheet ? '<button type="button" class="vz-recd-goal-btn" data-recd-goal-time>시간·녹음</button>' : '') +
        '<button type="button" class="vz-recd-goal-btn" data-recd-goal-off aria-label="목표에서 이 녹음 빼기">빼기</button></span>';
      box.hidden = false;
      box.querySelector('[data-recd-goal-time]')?.addEventListener('click', () => VZ.goalPerformanceSheet(g.id));
      box.querySelector('[data-recd-goal-off]').onclick = () => {
        // An unfinished goal's record only holds links: emptied, it goes, so the goal is as before. A done goal keeps it.
        const opts = {drop:g.completed !== true};
        try { if (!R.unlinkRecording(structuredClone(VZ.db), g.id, item.id, opts)) { paint(); return; } } catch (e) { VZ.toast(e.message, 'error'); return; }
        if (!VZ.change(db => { R.unlinkRecording(db, g.id, item.id, opts); }, {silent:true})) return;
        paint(); VZ.toast('목표에서 뺐어요');
      };
    };
    /* 자세히: the former 녹음 분석 screen, run once when first opened (the address's ?detail=1 opens it right away). */
    const query = new URLSearchParams(location.hash.split('?')[1] || ''), wantDetail = query.get('detail') === '1';
    const fold = $('[data-recd-ana-more]'), ctl = typeof AbortController === 'function' ? new AbortController() : null;
    let detailStarted = false;
    cleanup.push(() => ctl?.abort());
    const runDetail = () => {
      if (detailStarted) return; detailStarted = true;
      VZ.recordingAnalysisDetail?.($('[data-recd-ana]'), item, {player, signal:ctl?.signal, from:fromGrowth() ? 'growth' : '',
        selected:(query.get('selected') || '').split(',').filter(Boolean)}).catch(() => {});
    };
    fold.addEventListener('toggle', () => { if (fold.open) runDetail(); });
    const openDetail = () => { fold.hidden = false; fold.open = true; runDetail(); fold.scrollIntoView?.({block:'start', behavior:'smooth'}); };
    const paintAnalysis = () => {
      const box = $('[data-recd-analysis-body]'), a = analysisOf(item), song = songOf(item), shown = a ? tiles(a, song) : [];
      fold.hidden = !(a || wantDetail || detailStarted);
      const head = '<h2 class="vz-recd-h" id="vz-recd-analysis-title">분석 결과</h2>';
      if (!a || !shown.length) {
        const line = !a ? (canAnalyze(item) ? '아직 분석하지 않은 녹음이에요.' : song ? '곡 녹음 · 레슨 녹음만 분석할 수 있어요.' : '곡을 지정하면 분석할 수 있어요.') : '이 녹음에서 잰 값이 없어요. 목소리가 짧거나 반주가 컸을 수 있어요.';
        box.innerHTML = head + '<p class="vz-recd-line" data-recd-none>' + esc(line) + '</p>' + (canAnalyze(item) ? '<button type="button" class="vz-recd-soft is-block" data-recd-analyze>' + (a ? '다시 분석하기' : '이 녹음 분석하기') + '</button>' : '');
        box.querySelector('[data-recd-analyze]')?.addEventListener('click', analyze);
        return;
      }
      // 처음 녹음과 비교: the song's first analysed take before this one (곡 분석 › 두 녹음 비교, this take as the second).
      const same = song ? list.filter(m => m.songId === item.songId && String(m.id) !== String(item.id) && analysisOf(m) && order(m, item) < 0).sort(order) : [];
      const first = same[0];
      const reliable = VZ.analysisReliable ? VZ.analysisReliable(a) : true;
      box.innerHTML = head + '<div class="vz-recd-tiles" data-recd-tiles>' + shown.map(([k, v, key]) => '<div class="vz-recd-tile" data-tile="' + key + '"><span>' + esc(k) + '</span><strong>' + esc(v) + '</strong></div>').join('') + '</div>' +
        (reliable ? '' : '<p class="vz-recd-note">' + esc(window.VzipGrowthMetrics?.holdText?.('confidence') || '측정 신뢰도가 낮아요') + ' · 참고로만 봐 주세요.</p>') +
        '<div class="vz-recd-buttons">' +
          (first ? '<a class="vz-recd-soft" data-recd-compare href="#/growth-song/' + encodeURIComponent(item.songId) + '?a=' + encodeURIComponent(first.id) + '&b=' + encodeURIComponent(item.id) + '&compare=1">처음 녹음과 비교</a>' : '') +
          (song ? '<a class="vz-recd-soft" data-recd-detail href="#/growth-song/' + encodeURIComponent(item.songId) + '?a=' + encodeURIComponent(item.id) + '">구간 자세히</a>'
            : '<button type="button" class="vz-recd-soft" data-recd-detail>구간 자세히</button>') +
        '</div>';
      box.querySelector('button[data-recd-detail]')?.addEventListener('click', openDetail);
    };
    const paintRows = () => {
      const song = songOf(item), link = linkedRecord(item), rows = [];
      const row = (attrs, title, sub) => '<' + (attrs.startsWith('href') ? 'a ' : 'button type="button" ') + attrs + ' class="vz-recd-row"><strong>' + esc(title) + '</strong>' + (sub ? '<span>' + esc(sub) + '</span>' : '') + '<i class="ph ph-caret-right" aria-hidden="true"></i></' + (attrs.startsWith('href') ? 'a' : 'button') + '>';
      if (link?.kind === 'practice') {
        const p = link.record, memo = VZ.practiceSource ? VZ.practiceSource(p).memo : p.memo;
        rows.push(row('data-recd-practice="' + esc(p.id) + '"', '연습 기록', [p.practiceTimeSource === 'unconfirmed' ? '시간 미입력' : VZ.minutes(VZ.practiceMinutes(p)), p.rating ? '★' + p.rating : '', String(memo || '').trim().replace(/\s+/g, ' ').slice(0, 40)].filter(Boolean).join(' · ')));
      } else if (link?.kind === 'lesson') {
        const l = link.record, fb = l.songFeedback?.[item.songId] || l.feedback || '';
        rows.push(row('href="#/lesson/' + esc(encodeURIComponent(l.id)) + '" data-recd-lesson', '레슨 기록', [VZ.dateLabel(l.date), String(fb).trim().replace(/\s+/g, ' ').slice(0, 30)].filter(Boolean).join(' · ')));
      }
      if (song) rows.push(row('href="#/growth-song/' + esc(encodeURIComponent(song.id)) + '" data-recd-growth', '곡 분석에서 보기', '이 곡의 흐름'));
      // 이 날 일지 (다이어리, T2-06): the journal of the day the take was recorded. The take itself is not changed.
      const takeDay = M.dateOf(item);
      if (takeDay && window.VzipJournal) { const j = window.VzipJournal.get(VZ.db, takeDay); rows.push(row('href="#/journal/' + esc(takeDay) + '" data-recd-journal', '이 날 일지', j ? [VZ.dateLabel(takeDay), String(j.memo || '').trim().replace(/\s+/g, ' ').slice(0, 30)].filter(Boolean).join(' · ') : VZ.dateLabel(takeDay) + ' · 아직 없어요')); }
      if (M.songSearchEligible(item)) rows.push(row('data-recd-move', song ? '다른 곡으로 옮기기' : '곡 지정하기', ''));
      const box = $('[data-recd-rows]');
      box.innerHTML = rows.join(''); box.hidden = !rows.length;
      box.querySelector('[data-recd-practice]')?.addEventListener('click', e => VZ.practiceDetail(e.currentTarget.dataset.recdPractice));
      box.querySelector('[data-recd-move]')?.addEventListener('click', move);
    };
    let side = null;   // 한쪽 귀로만 들려요 · 양쪽으로 고치기 (app/one-side.js)
    const paint = () => { if (!host.isConnected) return; paintMain(); paintGoal(); paintAnalysis(); paintRows(); paintTime(); paintPlay(); side?.paint(); if (ours()) { lockMeta(); lockHandlers(); } };
    /** After an edit made here or elsewhere: read the recording again and redraw (the player keeps playing; when the
     * take's both-ears copy was switched on or off, it goes on from the same point with the other file). */
    const reread = async () => {
      list = await M.list().catch(() => list);
      if (!host.isConnected) return;
      const fresh = list.find(m => String(m.id) === String(item.id)), was = JSON.stringify(item.playback || null);
      if (fresh) item = fresh;
      if (JSON.stringify(item.playback || null) !== was) player?.reload?.(item);
      paint();
    };
    side = VZ.oneSide?.wireTake({row:$('[data-recd-side]'), quiet:$('[data-recd-sidecheck]'), get:() => item, reread}) || null;
    cleanup.push(() => side?.stop());

    /* ----- actions (all existing) ----- */
    async function analyze() {
      if (!canAnalyze(item)) return;
      player?.pause();
      VZ.openAnalysisSelection?.([item]);
    }
    async function move() {
      const v = await VZ.pickRecordingSong([item]); if (v == null) return;
      try { await VZ.saveRecordingSong(item, v); M.invalidate?.(); VZ.toast('곡을 바꿨어요: 1개'); await reread(); }
      catch (e) { VZ.toast('곡을 바꾸지 못했어요: ' + e.message, 'error'); }
    }
    $('[data-recd-rating]').onclick = () => VZ.editMedia(item);
    const more = document.querySelector('[data-recd-more]');
    if (more) more.onclick = () => VZ.recordingMenu(item, {anchor:more, player:() => player, changed:reread,
      analyze:() => { player?.pause(); VZ.openAnalysisSelection([item]); },
      remove:async () => {
        try {
          if (!await M.confirmRemove(item)) return;
          await M.remove(item); VZ.toast('파일을 삭제했어요. 연습·레슨 기록은 남아 있어요.');
          if (host.isConnected) { if (history.length > 1) history.back(); else VZ.nav(item.songId ? '#/song/' + encodeURIComponent(item.songId) : '#/library'); }
        } catch (err) { VZ.toast('삭제를 완료하지 못했어요: ' + err.message, 'error'); }
      }});

    // Edits from 정보 수정 / the ⋯ menu / another device, a saved analysis, a practice record edited from here.
    const onMedia = e => { if (!host.isConnected) return; if (!e?.detail?.id || String(e.detail.id) === String(item.id)) setTimeout(reread, 60); };
    const onData = () => { if (host.isConnected) paint(); };
    window.addEventListener('vzip:media-updated', onMedia);
    window.addEventListener('vzip:v6-media', onMedia);
    window.addEventListener('vzip:analysis-saved', onMedia);
    window.addEventListener('vzip:data-changed', onData);
    cleanup.push(() => { window.removeEventListener('vzip:media-updated', onMedia); window.removeEventListener('vzip:v6-media', onMedia); window.removeEventListener('vzip:analysis-saved', onMedia); window.removeEventListener('vzip:data-changed', onData); });
    paint();
    // The lock screen shows this take — unless a 듣고 고르기 session is running (it is taken over only by playing here).
    const listening = VZ.listenSession?.state?.();
    if (!(listening && !listening.over)) claim();
    if (carryPlay === String(item.id)) own.play();
    carryPlay = null;
    if (wantDetail) { fold.hidden = false; fold.open = true; runDetail(); }
  }});
})();
