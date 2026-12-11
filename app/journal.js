/* 다이어리 (Phase 2: 하루 일지 + 컨디션, T2-04 · T2-06 · T2-07 · T2-09 · T2-10 · T2-14 · T2-15). Screens only; every record
 * rule is in app/journal-model.js, app/condition-model.js and app/daily-checklist-model.js.
 *
 *   #/plan/day/<YYYY-MM-DD>   기록 › 일: the day on one page, READ from where it already is (practices, recordings, goals,
 *                             lessons, 컨디션, 일지). It writes nothing by being opened.
 *   #/journal[/<YYYY-MM-DD>]  일지 쓰기 (no date, or 'today' = today: a plain address a later onboarding step can link to)
 *   #/condition/<YYYY-MM-DD>?slot=pre|post|day   컨디션 자세히 + 나쁜 날 체크리스트
 *   오늘 home                  VZ.diary.attachHome: 연습 녹음 · 일지 쓰기 · 오늘의 컨디션 (design-system/home-quick.js)
 *
 * Writes only after a tap, only through VZ.change, and only while window.VZIP_JOURNAL_WRITES_ENABLED is not false
 * (account-config.js, T2-03): off, every save says so and nothing is written; reading stays. Long text is kept on this
 * device while it is typed (app/field-draft-local.js) and reaches the records only on 저장 (FR-X-16). Nothing on these
 * screens is sent anywhere else. */
(() => {
'use strict';
const VZ = window.VZ, J = window.VzipJournal, C = window.VzipCondition, K = window.VzipDailyChecklist;
if (!VZ || !J || !C) return;
const esc = VZ.esc, M = () => VZ.media;
const OFF = '지금은 일지·컨디션 저장을 잠시 꺼 두었어요. 지금까지 남긴 기록은 그대로 볼 수 있어요.';
const writesOn = () => window.VZIP_JOURNAL_WRITES_ENABLED !== false;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayOf = value => DAY.test(value || '') && !Number.isNaN(Date.parse(value + 'T12:00:00Z')) ? value : VZ.today();
const shift = (date, n) => J.shift(date, n);
const when = date => VZ.dateLabel(date) + (date === VZ.today() ? ' · 오늘' : '');
// The delete confirm's line about the server backup (T2-11, app/history-purge.js): cleaned too once that is on the server.
const backupLine = () => VZ.historyPurge?.line('서버의 복구용 백업에는 한동안 남아 있을 수 있어요.') || '서버의 복구용 백업에는 한동안 남아 있을 수 있어요.';
const clockOf = ms => { try { return Number(ms) > 0 ? new Date(Number(ms)).toLocaleTimeString('ko-KR', {hour:'numeric', minute:'2-digit'}) : ''; } catch { return ''; } };

/* ---------- writing ---------- */
/** Try a change on a copy first, so a refused change (an item equal to a goal, a field over its limit) is said in plain
 * words and nothing is written; then the real VZ.change. Returns the function's result, or undefined when not saved. */
function write(fn, {journal = true, silent = true} = {}) {
  if (journal && !writesOn()) { VZ.toast(OFF, 'error'); return undefined; }
  const db = VZ.db, copy = {...db, [J.KEY]:structuredClone(db[J.KEY] || []), [C.KEY]:structuredClone(db[C.KEY] || []), dailyGoals:structuredClone(db.dailyGoals || []), deleted:structuredClone(db.deleted || {})};
  try { fn(copy); } catch (error) { VZ.toast(error.message || '저장하지 못했어요.', 'error'); return undefined; }
  let out;
  return VZ.change(d => { out = fn(d); }, {silent}) ? (out === undefined ? true : out) : undefined;
}

/* ---------- shared pieces ---------- */
const FACE_PATH = ['M8 17c2-3 6-3 8 0', 'M8.5 16.2c1.8-1.4 5.2-1.4 7 0', 'M8.5 15.5h7', 'M8.5 14.6c1.8 1.6 5.2 1.6 7 0', 'M7.5 13.8c2 3.4 7 3.4 9 0'];
const faceSvg = i => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9 9.8h.01M15 9.8h.01"/><path d="' + FACE_PATH[i] + '"/></svg>';
/** The day's 목 상태 for a face row: chosen (a condition row), suggested (보이스 체크 only, D5) and the line under it. */
function faceState(date) {
  const t = C.throat(VZ.db, date), vc = t.voiceCheck;
  const suggestion = vc ? {label:vc.label, time:clockOf(vc.at)} : null;
  const note = t.source === 'condition' ? {tone:C.after(t.value).low ? 'low' : 'ok', text:C.after(t.value).text} : null;
  const g = C.guidance(VZ.db, date);
  return {value:t.value, source:t.source, suggestion, note, guide:[g.text, g.longer].filter(Boolean).join(' ')};
}
/** 빠른 입력 (07 §4.1) in the light DOM: 기록 › 일. Home has the same faces in its own block. */
// detail:false — the card around it already has its own 자세히 link (one link, not two).
function faceRow(date, {detail = true} = {}) {
  const s = faceState(date), off = !writesOn();
  const buttons = C.FACES.map((word, i) => {
    const n = i + 1, chosen = s.source === 'condition' && s.value === n, suggested = s.source === 'voice-check' && s.value === n;
    return '<button type="button" class="vz-face" data-face="' + n + '" aria-pressed="' + chosen + '" data-suggested="' + suggested + '"' + (off ? ' disabled' : '') + ' aria-label="' + esc(word + (chosen ? ', 기록됨' : suggested ? ', 보이스 체크 값' : '')) + '"><i>' + faceSvg(i) + '</i><span>' + esc(word) + '</span></button>';
  }).join('');
  const vc = s.suggestion ? '<span class="vz-src" data-vc-chip>보이스 체크 · ' + esc(s.suggestion.label) + (s.suggestion.time ? ' · ' + esc(s.suggestion.time) : '') + '</span>' : '';
  const line = off ? '<p class="vz-jr-muted">' + esc(OFF) + '</p>' :
    s.source === 'voice-check' ? '<p class="vz-face-note">' + vc + ' <span>맞으면 얼굴을 눌러 남겨요</span></p>' :
    s.note ? '<p class="vz-face-note" data-tone="' + s.note.tone + '"><b>' + esc(s.note.text) + '</b> ' + (s.note.tone === 'low' ? '<a href="#/condition/' + date + '?slot=day#care">체크리스트 보기</a>' : detail ? '<a href="#/condition/' + date + '">자세히</a>' : '') + (vc ? ' ' + vc : '') + '</p>' : '';
  return '<fieldset class="vz-faces" data-faces="' + date + '"><legend class="sr-only">목 상태</legend>' + buttons + '</fieldset>' + line + (s.guide && !off ? '<p class="vz-guide" data-guide>' + esc(s.guide) + '</p>' : '');
}
function tapFace(date, n) {
  const ok = write(db => { C.quick(db, date, n); });
  if (ok) VZ.toast('오늘 목 상태: ' + C.FACES[n - 1]);
  return !!ok;
}
/** 하루 체크리스트 (07 §2.1): goals and 내 메모 items of the day. Checking a goal is the goal's own check (as on 오늘). */
function checklistHtml(date, {add = true} = {}) {
  if (!K) return '';
  const list = K.build(VZ.db, date), off = !writesOn();
  const chipWord = {recording:'녹음 연결됨', record:'기록 연결됨'}, kindWord = {homework:'디렉션', routine:'반복', goal:'', note:'내 메모'};
  const rows = list.items.map(x => {
    const state = x.state === 'deleted' ? '삭제된 디렉션' : x.state === 'finished' ? '끝난 디렉션' : '';
    const disabled = x.kind === 'note' && off;
    return '<li class="vz-check' + (x.done ? ' is-done' : '') + (state ? ' is-faded' : '') + '" data-check-kind="' + x.kind + '" data-check="' + esc(x.id) + '">' +
      '<button type="button" class="vz-check-box" role="checkbox" aria-checked="' + x.done + '" data-toggle' + (disabled ? ' disabled' : '') + ' aria-label="' + esc(x.title) + '"><i class="ph ph-check" aria-hidden="true"></i></button>' +
      '<span class="vz-check-text">' + esc(x.title) + '</span>' +
      (kindWord[x.kind] ? '<span class="vz-src">' + kindWord[x.kind] + '</span>' : '') + (state ? '<span class="vz-src">' + state + '</span>' : '') +
      x.chips.map(c => '<span class="vz-src is-link">' + chipWord[c] + '</span>').join('') +
      (x.kind === 'note' && !off ? '<button type="button" class="vz-check-x" data-remove aria-label="' + esc(x.title) + ' 지우기"><i class="ph ph-x" aria-hidden="true"></i></button>' : '') + '</li>';
  }).join('');
  const form = add && !off ? '<form class="vz-check-add" data-check-add><input type="text" name="item" maxlength="' + J.LIMITS.item + '" placeholder="작은 할 일 추가 (예: 스트레칭)" aria-label="내 메모 항목"><button type="submit" class="btn sm secondary">추가</button></form>' : '';
  return (rows ? '<ul class="vz-checks">' + rows + '</ul>' : '<p class="vz-jr-muted">이 날 목표나 메모 항목이 없어요.</p>') + form;
}
function bindChecklist(host, date, redraw) {
  host.querySelectorAll('[data-toggle]').forEach(b => b.onclick = () => {
    const li = b.closest('[data-check]'), id = li.dataset.check, kind = li.dataset.checkKind, done = b.getAttribute('aria-checked') !== 'true';
    const ok = kind === 'note' ? write(db => { if (!J.setItem(db, date, id, done)) throw Error('이 항목이 바뀌었어요. 화면을 새로 열어 주세요.'); })
      : write(db => { if (!window.VzipStudentHomeModel?.setGoal(db, id, done)) throw Error('이 목표가 바뀌었어요. 화면을 새로 열어 주세요.'); }, {journal:false});
    if (ok) redraw();
  });
  host.querySelectorAll('[data-remove]').forEach(b => b.onclick = () => {
    const id = b.closest('[data-check]').dataset.check;
    if (write(db => { J.removeItem(db, date, id); })) redraw();
  });
  const form = host.querySelector('[data-check-add]');
  if (form) form.onsubmit = e => {
    e.preventDefault();
    const text = form.item.value;
    if (!text.trim()) return;
    if (write(db => { J.addItem(db, date, text); })) { form.item.value = ''; redraw(); }
  };
}
/** Recording chips: title and length only — no waveform, no decoding (07 §0.3). */
const recChip = m => '<a class="vz-rec-chip" href="#/take/' + encodeURIComponent(m.id) + '" data-rec="' + esc(m.id) + '"><i class="ph ph-waveform" aria-hidden="true"></i><span>' + esc(M().label(m)) + '</span><small>' + esc(VZ.clock(m.durationSeconds)) + '</small></a>';
const practiceLine = p => '<button type="button" class="vz-jr-row" data-practice="' + esc(p.id) + '"><span>' + esc(VZ.practiceTitle ? VZ.practiceTitle(p) : (VZ.songTitle(p.songId) || '연습')) + '</span><small>' + esc([p.practiceTimeSource === 'unconfirmed' ? '시간 미입력' : VZ.minutes(VZ.practiceMinutes(p)), p.rating ? '만족도 ' + p.rating : ''].filter(Boolean).join(' · ')) + '</small></button>';
const shownPractices = d => d.practices.filter(p => !(VZ.practiceHidden?.(p)));
function bindPractices(host) { host.querySelectorAll('[data-practice]').forEach(b => b.onclick = () => VZ.practiceDetail?.(b.dataset.practice)); }
async function recordings(date) {
  const media = await M().list().catch(() => M().cached());
  return J.day(VZ.db, date, {media, dateOf:M().dateOf});
}
const satisfactionWord = n => n ? n + ' · ' + J.SATISFACTION[n - 1] : '';

/* ---------- 기록 › 일 ---------- */
function dayHtml(date) {
  const today = VZ.today(), future = date > today, d = J.day(VZ.db, date, {media:M().cached(), dateOf:M().dateOf});
  const practices = shownPractices(d), cond = C.ofDay(VZ.db, date), journal = d.journal;
  const nav = '<nav class="vz-day-nav" aria-label="날짜"><a class="icon-btn" href="#/plan/day/' + shift(date, -1) + '" data-day-prev aria-label="전날"><i class="ph ph-caret-left"></i></a><h2 data-day-title>' + esc(when(date)) + '</h2><a class="icon-btn" href="#/plan/day/' + shift(date, 1) + '" data-day-next aria-label="다음 날"><i class="ph ph-caret-right"></i></a></nav>';
  const lessonChips = d.lessons.map(l => '<a class="vz-src is-lesson" href="#/lesson/' + encodeURIComponent(l.id) + '">레슨' + (VZ.timeRange?.(l) ? ' ' + esc(VZ.timeRange(l)) : '') + '</a>').join('');
  const card = (key, title, body, extra = '') => '<section class="card vz-day-card" data-day-block="' + key + '"><div class="vz-day-head"><h3>' + title + '</h3>' + extra + '</div>' + body + '</section>';
  if (d.empty && !Object.values(cond).some(Boolean) && C.throat(VZ.db, date).source == null) {
    return nav + (lessonChips ? '<div class="vz-day-chips">' + lessonChips + '</div>' : '') +
      VZ.empty('notebook', '이 날 기록이 없어요.' + (future ? ' 아직 오지 않은 날이에요.' : ' 녹음이 없어도 일지를 남길 수 있어요.'), future ? '' : '<a class="btn" href="#/journal/' + date + '" data-day-write>일지 쓰기</a>') +
      (future ? '' : card('condition', '컨디션', faceRow(date, {detail:false}), '<a class="vz-day-link" href="#/condition/' + date + '">자세히</a>'));
  }
  const summary = ['pre', 'post'].filter(p => cond[p]).map(p => C.PHASE_LABEL[p] + ' ' + (p === 'post' ? [cond[p].keyFit ? '키 ' + {low:'낮음', ok:'맞음', high:'높음'}[cond[p].keyFit] : '', cond[p].voiceFatigue ? '목소리 피로 ' + cond[p].voiceFatigue : ''].filter(Boolean).join(' · ') || '기록 있음' : [cond[p].throat ? '목 상태 ' + C.FACES[cond[p].throat - 1] : '', Number.isFinite(cond[p].sleepHours) ? '잠 ' + cond[p].sleepHours + '시간' : ''].filter(Boolean).join(' · ') || '기록 있음')).join(' / ');
  const blocks = [];
  if (!future) blocks.push(card('condition', '컨디션', faceRow(date, {detail:false}) + (summary ? '<p class="vz-jr-muted" data-cond-summary>' + esc(summary) + '</p>' : ''), '<a class="vz-day-link" href="#/condition/' + date + '">자세히</a>'));
  blocks.push(card('practice', '한 일', (practices.length ? '<div class="vz-jr-rows">' + practices.map(practiceLine).join('') + '</div>' : '<p class="vz-jr-muted">이 날 연습 기록은 없어요.</p>') +
    '<p class="vz-day-total" data-day-total>합계 ' + esc(VZ.minutes(d.minutes)) + ' · 연습 ' + d.count + '회</p>' +
    '<div class="vz-day-actions">' + (future ? '' : '<button type="button" class="btn sm secondary" data-day-add-practice>연습 추가</button>') + '<a class="btn sm ghost" href="#/practices" data-day-all>연습 기록 전체</a></div>'));
  blocks.push(card('recordings', '녹음', '<div class="vz-rec-chips" data-day-recs>' + (d.recordings.length ? d.recordings.map(recChip).join('') : '<p class="vz-jr-muted">이 날 녹음은 없어요.</p>') + '</div>'));
  blocks.push(card('checklist', '목표 · 할 일', '<div data-day-checklist>' + checklistHtml(date, {add:!future}) + '</div>'));
  if (d.lessons.length) blocks.push(card('lesson', '레슨', d.lessons.map(lessonHtml).join('')));
  if (!future) blocks.push(card('journal', '일지', journalSummary(journal), '<a class="btn sm" href="#/journal/' + date + '" data-day-write>' + (journal ? '일지 고치기' : '일지 쓰기') + '</a>'));
  return nav + (lessonChips ? '<div class="vz-day-chips">' + lessonChips + '</div>' : '') + blocks.join('');
}
/** 그날 레슨 피드백 (FR-J-06): read only; changing it is on the lesson screen. */
function lessonHtml(l) {
  const fb = String(l.feedback || Object.values(l.songFeedback || {}).find(Boolean) || '').trim().replace(/\s+/g, ' ');
  const gone = new Set(VZ.db.deleted?.scoreAnnotations || []);
  const points = (VZ.db.scoreAnnotations || []).filter(a => a && a.kind === 'score-point' && a.lessonId === l.id && !gone.has(a.id));
  return '<a class="vz-jr-row" href="#/lesson/' + encodeURIComponent(l.id) + '" data-day-lesson><span>' + esc([l.teacher ? l.teacher + ' 레슨' : '레슨', VZ.timeRange?.(l) || ''].filter(Boolean).join(' · ')) + '</span><small>' + esc([fb.slice(0, 60), points.length ? '디렉션 ' + points.length + '개' : ''].filter(Boolean).join(' · ') || '피드백 없음') + '</small></a>';
}
function journalSummary(j) {
  if (!j) return '<p class="vz-jr-muted">아직 일지가 없어요.</p>';
  const rows = [];
  if (j.satisfaction) rows.push('<p><span class="vz-src">하루 만족도</span> ' + esc(satisfactionWord(j.satisfaction)) + '</p>');
  if (j.memo) rows.push('<p class="vz-jr-memo" data-day-memo>' + esc(j.memo) + '</p>');
  if (j.nextGoal) rows.push('<p><span class="vz-src">다음 목표</span> ' + esc(j.nextGoal) + '</p>');
  if (j.links?.length) rows.push('<p class="vz-jr-links">' + j.links.map(l => '<a href="' + esc(l.url) + '" target="_blank" rel="noopener noreferrer">' + esc(l.label || l.url) + '</a>').join('') + '</p>');
  return rows.join('') || '<p class="vz-jr-muted">메모 항목만 있어요.</p>';
}
VZ.route('plan', {title:'하루 기록', back:true, tab:'calendar', tabFrom:['home', 'songs', 'growth'],
  render(r) {
    if (r.params[0] !== 'day') return '<p class="muted">기록으로 이동하는 중…</p>';
    return '<div class="vz-day" data-day-page="' + dayOf(r.params[1]) + '">' + dayHtml(dayOf(r.params[1])) + '</div>';
  },
  async mount(main, r) {
    if (r.params[0] !== 'day') { location.replace('#/calendar'); return; }
    const date = dayOf(r.params[1]), host = main.querySelector('[data-day-page]');
    const bind = () => {
      host.querySelectorAll('[data-face]').forEach(b => b.onclick = () => { if (tapFace(date, Number(b.dataset.face))) redraw(); });
      bindPractices(host);
      host.querySelector('[data-day-add-practice]')?.addEventListener('click', () => VZ.practiceSheet({date, unknownTime:true}));
      const list = host.querySelector('[data-day-checklist]');
      const again = () => { list.innerHTML = checklistHtml(date, {add:date <= VZ.today()}); bindChecklist(list, date, again); };
      if (list) bindChecklist(list, date, again);
    };
    const redraw = () => { if (!host.isConnected) return; host.innerHTML = dayHtml(date); bind(); };
    bind();
    // The recordings list (this device and the cloud copy) arrives later: draw the day again with it.
    await recordings(date).catch(() => null);
    if (host.isConnected) redraw();
  }});

/* ---------- 일지 쓰기 ---------- */
const linesOf = text => String(text || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
function journalHtml(date) {
  const j = J.get(VZ.db, date), d = J.day(VZ.db, date, {media:M().cached(), dateOf:M().dateOf}), off = !writesOn(), practices = shownPractices(d);
  const sat = j?.satisfaction || '';
  const done = (practices.length ? '<div class="vz-jr-rows">' + practices.map(practiceLine).join('') + '</div><p class="vz-day-total">합계 ' + esc(VZ.minutes(d.minutes)) + ' · 연습 ' + d.count + '회</p>'
    : '<p class="vz-jr-muted" data-jr-nopractice>' + (date === VZ.today() ? '오늘' : '이 날') + ' 연습 기록은 없어요. 일지만 남길 수 있어요.</p>') +
    '<div class="vz-rec-chips" data-jr-recs>' + d.recordings.map(recChip).join('') + '</div>' +
    '<div class="vz-day-actions"><button type="button" class="btn sm secondary" data-jr-add-practice>연습 추가</button></div>';
  return '<p class="vz-jr-date" data-jr-date>' + esc(when(date)) + '</p>' +
    (off ? '<p class="ana-note warn" data-jr-off>' + esc(OFF) + '</p>' : '') +
    '<details class="card vz-jr-done" open data-jr-block="done"><summary><h3>' + (date === VZ.today() ? '오늘' : '이 날') + ' 한 일</h3><i class="ph ph-caret-down" aria-hidden="true"></i></summary>' + done +
      '<h4 class="vz-jr-sub">목표 · 할 일</h4><div data-jr-checklist>' + checklistHtml(date) + '</div></details>' +
    '<form class="vz-jr-form" data-jr-form novalidate>' +
      '<fieldset class="card vz-jr-sat"><legend>하루 만족도 <small>선택</small></legend><div class="vz-scale" data-sat>' +
        J.SATISFACTION.map((w, i) => '<button type="button" data-v="' + (i + 1) + '" aria-pressed="' + (sat === i + 1) + '"><b>' + (i + 1) + '</b><span>' + esc(w) + '</span></button>').join('') +
        '</div><input type="hidden" name="satisfaction" value="' + esc(sat) + '"><p class="vz-jr-hint">연습·녹음 만족도와는 따로 남는 하루 만족도예요.</p></fieldset>' +
      '<label class="card field vz-jr-field"><span>메모</span><textarea name="memo" rows="6" maxlength="' + J.LIMITS.memo + '" placeholder="오늘 연습은 어땠나요? 녹음이 없어도 괜찮아요.">' + esc(j?.memo || '') + '</textarea><small class="vz-jr-count" data-jr-count></small></label>' +
      '<label class="card field vz-jr-field"><span>다음 연습 목표</span><input type="text" name="nextGoal" maxlength="' + J.LIMITS.nextGoal + '" value="' + esc(j?.nextGoal || '') + '" placeholder="예: 후렴 앞에서 숨 미리 채우기">' +
        (j?.nextGoal && !off ? '<button type="button" class="btn sm secondary vz-jr-tomorrow" data-jr-tomorrow>내일 목표로 담기</button>' : '') + '</label>' +
      '<label class="card field vz-jr-field"><span>링크 <small>선택 · 한 줄에 하나, https 주소만, 5개까지</small></span><textarea name="links" rows="2" placeholder="https://">' + esc((j?.links || []).map(l => l.url).join('\n')) + '</textarea></label>' +
      '<p role="alert" class="vz-jr-error" data-jr-error></p>' +
      '<div class="vz-jr-foot"><button type="submit" class="btn block" data-jr-save' + (off ? ' disabled' : '') + '>저장</button></div>' +
    '</form>' +
    (j && !off ? '<div class="vz-jr-delete"><button type="button" class="btn ghost danger-text" data-jr-delete>일지 지우기</button></div>' : '');
}
VZ.route('journal', {title:'일지 쓰기', back:true, tab:'calendar', tabFrom:['home', 'songs', 'growth'], noAutoRefresh:true,
  render(r) { const date = dayOf(r.params[0] === 'today' ? '' : r.params[0]); return '<div class="vz-jr" data-journal-page="' + date + '">' + journalHtml(date) + '</div>'; },
  async mount(main, r) {
    const date = dayOf(r.params[0] === 'today' ? '' : r.params[0]), host = main.querySelector('[data-journal-page]');
    const form = host.querySelector('[data-jr-form]'), saveBtn = host.querySelector('[data-jr-save]'), errorBox = host.querySelector('[data-jr-error]');
    // The row as it was when the page opened: a save over a row another device changed meanwhile asks first (FR-X-17).
    let openedAt = Number(J.get(VZ.db, date)?.updatedAt) || 0;
    const mineNow = () => { openedAt = Number(J.get(VZ.db, date)?.updatedAt) || 0; };
    const saved = J.get(VZ.db, date);
    const draft = VZ.fieldDraft?.wire(form, 'journal:' + date, [{name:'memo', saved:saved?.memo || ''}, {name:'nextGoal', saved:saved?.nextGoal || ''}, {name:'satisfaction', saved:String(saved?.satisfaction || '')}, {name:'links', saved:(saved?.links || []).map(l => l.url).join('\n')}]);
    const paintSat = () => host.querySelectorAll('[data-sat] [data-v]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === form.satisfaction.value)));
    paintSat();
    const values = () => ({satisfaction:form.satisfaction.value, memo:form.memo.value, nextGoal:form.nextGoal.value, links:linesOf(form.links.value), checklist:J.get(VZ.db, date)?.checklist || []});
    const sync = () => {
      const n = form.memo.value.length, count = host.querySelector('[data-jr-count]');
      count.textContent = n.toLocaleString('en-US') + ' / ' + J.LIMITS.memo.toLocaleString('en-US') + '자';
      count.dataset.full = String(n >= J.LIMITS.memo);
      if (!writesOn()) return;
      const {value} = J.normalize(values());
      saveBtn.disabled = J.isEmpty(value) && !J.get(VZ.db, date);
    };
    host.querySelectorAll('[data-sat] [data-v]').forEach(b => b.onclick = () => {
      form.satisfaction.value = form.satisfaction.value === b.dataset.v ? '' : b.dataset.v;
      form.satisfaction.dispatchEvent(new Event('input', {bubbles:true}));
      paintSat(); sync();
    });
    form.addEventListener('input', sync); sync();
    // 저장된 내용으로 되돌리기 (field-draft-local) puts the saved values back: show them.
    form.addEventListener('click', e => { if (e.target.closest('[data-field-draft-revert]')) setTimeout(() => { paintSat(); sync(); }); });
    const doneHost = host.querySelector('[data-jr-checklist]');
    const redrawChecklist = () => { doneHost.innerHTML = checklistHtml(date); bindChecklist(doneHost, date, () => { mineNow(); redrawChecklist(); sync(); }); };
    bindChecklist(doneHost, date, () => { mineNow(); redrawChecklist(); sync(); });
    bindPractices(host);
    host.querySelector('[data-jr-add-practice]').onclick = () => VZ.practiceSheet({date, unknownTime:true});
    host.querySelector('[data-jr-tomorrow]')?.addEventListener('click', () => {
      const res = write(db => J.tomorrowGoal(db, date, {uid:VZ.uid}), {journal:false});
      if (res) { mineNow(); VZ.toast(res.added ? '내일(' + VZ.dateLabel(res.goal.date) + ') 목표로 담았어요.' : '이미 내일 목표에 있어요.'); }
    });
    const remove = async () => {
      const ok = await VZ.confirm('일지 지우기', VZ.dateLabel(date) + ' 일지(만족도·메모·다음 목표·링크·내 메모 항목)를 지울까요?\n연습 기록·녹음·컨디션·목표는 그대로 남아요.\n휴지통 없이 바로 지워져요. ' + backupLine(), {ok:'지우기', danger:true});
      if (!ok) return;
      if (write(db => { J.remove(db, date); })) { draft?.clear(); delete document.getElementById('view').dataset.dirty; VZ.toast('일지를 지웠어요.'); location.replace('#/plan/day/' + date); }
    };
    host.querySelector('[data-jr-delete]')?.addEventListener('click', remove);
    form.onsubmit = async e => {
      e.preventDefault(); errorBox.textContent = '';
      if (!writesOn()) { VZ.toast(OFF, 'error'); return; }
      const input = values(), {value, errors} = J.normalize(input);
      if (errors.length) { errorBox.textContent = errors[0].message; return; }
      if (J.isEmpty(value)) { if (J.get(VZ.db, date)) await remove(); return; }
      const now = J.get(VZ.db, date);
      if ((Number(now?.updatedAt) || 0) !== openedAt) {
        const other = String(now?.memo || '').replace(/\s+/g, ' ').slice(0, 120);
        const mine = await VZ.confirm('다른 기기에서 고친 일지가 있어요', (now ? '저장된 일지: ' + (other || '(메모 없음)') : '다른 기기에서 이 일지를 지웠어요.') + '\n\n지금 쓴 내용으로 저장할까요? "저장된 일지 보기"를 고르면 쓴 글은 이 기기에 남겨 두고 저장된 일지를 다시 보여 드려요.', {ok:'지금 쓴 내용으로 저장', cancel:'저장된 일지 보기'});
        if (!mine) { delete document.getElementById('view').dataset.dirty; VZ.render(); return; }
      }
      saveBtn.disabled = true;
      const ok = write(db => { J.save(db, date, {...input, checklist:J.get(db, date)?.checklist || []}); });
      if (!ok) { saveBtn.disabled = false; return; }
      draft?.clear(); delete document.getElementById('view').dataset.dirty;
      VZ.toast('일지를 저장했어요.');
      location.replace('#/plan/day/' + date);
    };
    // Recording chips once the list is in.
    const day = await recordings(date).catch(() => null);
    const box = host.querySelector('[data-jr-recs]');
    if (day && box?.isConnected) box.innerHTML = day.recordings.map(recChip).join('');
  }});

/* ---------- 컨디션 자세히 ---------- */
const SLOTS = ['pre', 'post', 'day'];
const scaleRow = (name, n, from, words) => '<div class="vz-scale" data-scale="' + name + '" role="group">' + Array.from({length:n}, (_, i) => '<button type="button" data-v="' + (from + i) + '" aria-pressed="false"><b>' + (from + i) + '</b>' + (words ? '<span>' + esc(words[i]) + '</span>' : '') + '</button>').join('') + '</div><input type="hidden" name="' + name + '">';
const chipsRow = (name, options) => '<div class="vz-scale vz-choice" data-scale="' + name + '" role="group">' + options.map(([v, w]) => '<button type="button" data-v="' + v + '" aria-pressed="false">' + esc(w) + '</button>').join('') + '</div><input type="hidden" name="' + name + '">';
const stepper = (name, unit, step, min, max) => '<div class="vz-step" data-step="' + name + '" data-by="' + step + '" data-min="' + min + '" data-max="' + max + '"><button type="button" data-delta="-1" aria-label="' + unit + ' 줄이기"><i class="ph ph-minus"></i></button><output data-out>—</output><button type="button" data-delta="1" aria-label="' + unit + ' 늘리기"><i class="ph ph-plus"></i></button><button type="button" class="vz-step-clear" data-clear>비우기</button></div><input type="hidden" name="' + name + '">';
const field = (label, body, note = '') => '<div class="vz-cd-field"><span class="vz-cd-label">' + label + (note ? ' <small>' + note + '</small>' : '') + '</span>' + body + '</div>';
const group = (key, title, body, open) => '<details class="card vz-cd-group" data-group="' + key + '"' + (open ? ' open' : '') + '><summary><h3>' + title + '</h3><i class="ph ph-caret-down" aria-hidden="true"></i></summary>' + body + '</details>';
const FIVE = ['아주 낮음', '낮음', '보통', '높음', '아주 높음'];
function conditionHtml(date, slot) {
  const off = !writesOn(), row = C.get(VZ.db, date, slot), vc = C.voiceCheck(VZ.db, date), recent = C.recent(VZ.db, date);
  const yesterday = J.day(VZ.db, shift(date, -1)).minutes;
  const pills = '<div class="seg vz-cd-slots" role="group" aria-label="언제">' + SLOTS.map(s => '<a href="#/condition/' + date + '?slot=' + s + '" data-slot="' + s + '" aria-pressed="' + (s === slot) + '" class="vz-cd-slot">' + C.PHASE_LABEL[s] + '</a>').join('') + '</div>';
  const faces = '<div class="vz-faces" data-scale="throat" role="group" aria-label="목 상태">' + C.FACES.map((w, i) => '<button type="button" class="vz-face" data-v="' + (i + 1) + '" aria-pressed="false" data-suggested="false"><i>' + faceSvg(i) + '</i><span>' + esc(w) + '</span></button>').join('') + '</div><input type="hidden" name="throat">';
  const vcLine = vc ? '<p class="vz-face-note" data-cd-vc><span class="vz-src">보이스 체크 · ' + esc(vc.label) + (clockOf(vc.at) ? ' · ' + esc(clockOf(vc.at)) : '') + '</span> <span>' + (row?.throat ? '보이스 체크 기록은 따로 그대로 남아요' : '오늘 보이스 체크 값을 미리 골라 두었어요. 맞으면 그대로 저장해요') + '</span></p>' : '';
  const body = slot === 'post' ?
    group('post', '연습 후', field('키는 맞았나요?', chipsRow('keyFit', [['low', '낮았어요'], ['ok', '맞았어요'], ['high', '높았어요']]), '그날 부른 곡 기준') + field('목소리 피로', scaleRow('voiceFatigue', 5, 1, FIVE)), true) :
    group('throat', '목 상태', faces + vcLine, true) +
    group('sleep', '잠', field('수면 시간', stepper('sleepHours', '수면 시간', .5, 0, 24), '시간') + field('수면 질', scaleRow('sleepQuality', 5, 1, ['아주 나쁨', '나쁨', '보통', '좋음', '아주 좋음'])), true) +
    group('voice', '목', field('목 건조', scaleRow('dryness', 5, 1, FIVE)) + field('목소리 피로', scaleRow('voiceFatigue', 5, 1, FIVE)), true) +
    group('food', '먹고 마시기', field('식사', chipsRow('meal', [['none', '안 먹음'], ['light', '가볍게'], ['normal', '보통'], ['heavy', '든든히']])) + field('연습 몇 시간 전', stepper('mealHoursBefore', '식사 시간', .5, 0, 12), '시간') + field('물', stepper('water', '물', 1, 0, 20), '잔'), false) +
    group('body', '몸', field('스트레스', scaleRow('stress', 5, 1, FIVE)) + field('피로', scaleRow('fatigue', 5, 1, FIVE)), false) +
    group('tension', '긴장', ['neck', 'jaw', 'tongue', 'shoulder'].map((p, i) => field(['목', '턱', '혀', '어깨'][i], scaleRow('tension.' + p, 4, 0))).join('') + '<p class="vz-jr-hint">0 없음 · 1 조금 · 2 꽤 · 3 많이</p>', false) +
    group('yesterday', '어제', field('어제 목 사용', chipsRow('voiceUseYesterday', [['low', '적게'], ['normal', '보통'], ['high', '많이']])) + field('어제 운동', stepper('exerciseYesterdayMin', '어제 운동', 10, 0, 600), '분') + '<p class="vz-jr-hint" data-cd-yesterday><span class="vz-src">자동</span> 어제 연습 ' + esc(VZ.minutes(yesterday)) + '</p>', false) +
    group('ready', '준비·환경', field('발성 워밍업', stepper('warmup', '워밍업', 5, 0, 120), '분') + field('스트레칭', chipsRow('stretch', [['true', '했어요'], ['false', '안 했어요']])) + field('오늘은 노래를 쉬는 날', chipsRow('rest', [['true', '네, 쉬어요'], ['false', '아니요']])) + field('습도', stepper('humidity', '습도', 5, 0, 100), '%'), false);
  const recentLine = slot === 'post' ? '' : '<p class="card vz-cd-recent" data-cd-recent><span class="vz-src">자동</span> 최근 3일 연습 ' + esc(VZ.minutes(recent.minutes)) + ' · 쉰 날 ' + recent.restDays + '일</p>';
  return '<p class="vz-jr-date">' + esc(when(date)) + '</p>' + pills +
    (off ? '<p class="ana-note warn" data-cd-off>' + esc(OFF) + '</p>' : '') +
    '<form class="vz-cd-form" data-cd-form novalidate>' + body + recentLine +
      '<label class="card field vz-jr-field"><span>메모 <small>선택</small></span><input type="text" name="memo" maxlength="' + C.MEMO_MAX + '" placeholder="몸 상태를 짧게"></label>' +
      '<div class="vz-cd-tools"><button type="button" class="btn sm ghost" data-cd-last>지난번과 같게</button></div>' +
      '<p role="alert" class="vz-jr-error" data-cd-error></p>' +
      '<div class="vz-jr-foot"><button type="submit" class="btn block" data-cd-save' + (off ? ' disabled' : '') + '>저장</button></div>' +
    '</form>' +
    '<section class="card vz-care" id="care" data-care hidden></section>' +
    (row && !off ? '<div class="vz-jr-delete"><button type="button" class="btn ghost danger-text" data-cd-delete>이 기록 지우기</button></div>' : '');
}
/** 나쁜 날 체크리스트 + 안내 (07 §4.3): shown when the day is a bad day or the form says so; a tap keeps the item in that
 * day's journal (tag 'condition'). Suggestions only. */
function careHtml(date, showAll, view = VZ.db) {
  const g = C.guidance(view, date), items = J.get(VZ.db, date)?.checklist || [], off = !writesOn();
  return '<h3>오늘 목을 아끼는 법</h3>' + (g.text ? '<p class="vz-guide" data-guide>' + esc(g.text) + (g.longer ? ' ' + esc(g.longer) : '') + '</p>' : '<p class="vz-jr-hint">' + (showAll ? '오늘은 가볍게 해도 괜찮아요. 필요한 것만 골라 보세요.' : '') + '</p>') +
    '<ul class="vz-checks">' + C.CARE.map(c => { const done = items.some(x => x.id === 'care-' + c.key && x.done); return '<li class="vz-check' + (done ? ' is-done' : '') + '"><button type="button" class="vz-check-box" role="checkbox" aria-checked="' + done + '" data-care-key="' + c.key + '"' + (off ? ' disabled' : '') + ' aria-label="' + esc(c.text) + '"><i class="ph ph-check" aria-hidden="true"></i></button><span class="vz-check-text">' + esc(c.text) + '</span></li>'; }).join('') + '</ul>' +
    '<p class="vz-jr-hint">고른 항목은 이 날 일지의 체크리스트에 남아요.</p>';
}
VZ.route('condition', {title:'컨디션', back:true, tab:'calendar', tabFrom:['home', 'songs', 'growth'], noAutoRefresh:true,
  render(r) { const date = dayOf(r.params[0]), slot = SLOTS.includes(r.query.get('slot')) ? r.query.get('slot') : 'day'; return '<div class="vz-cd" data-condition-page="' + date + '" data-slot="' + slot + '">' + conditionHtml(date, slot) + '</div>'; },
  mount(main, r) {
    const date = dayOf(r.params[0]), slot = SLOTS.includes(r.query.get('slot')) ? r.query.get('slot') : 'day';
    const host = main.querySelector('[data-condition-page]'), form = host.querySelector('[data-cd-form]'), errorBox = host.querySelector('[data-cd-error]');
    const row = C.get(VZ.db, date, slot);
    // Fill the form from the saved row. Never from an earlier day (only 지난번과 같게 does that, on a tap).
    const setValue = (name, v) => { const input = form.elements[name]; if (input) input.value = v == null ? '' : String(v); };
    const fill = rec => {
      for (const k of C.PHASE_FIELDS[slot]) {
        if (k === 'tension') { for (const p of ['neck', 'jaw', 'tongue', 'shoulder']) setValue('tension.' + p, rec?.tension?.[p]); }
        else setValue(k, rec?.[k]);
      }
      paint();
    };
    const paint = () => {
      form.querySelectorAll('[data-scale]').forEach(box => { const v = form.elements[box.dataset.scale]?.value ?? ''; box.querySelectorAll('[data-v]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === v))); });
      form.querySelectorAll('[data-step]').forEach(box => { const v = form.elements[box.dataset.step]?.value ?? ''; box.querySelector('[data-out]').textContent = v === '' ? '—' : v; box.querySelector('[data-clear]').hidden = v === ''; });
    };
    // D5: no row yet and a 보이스 체크 today → its 목 상태 is chosen in the form as a suggestion (saved only on 저장).
    const vc = C.voiceCheck(VZ.db, date);
    fill(row);
    if (slot !== 'post' && !row?.throat && vc) { setValue('throat', vc.rating); paint(); form.querySelector('[data-scale="throat"] [data-v="' + vc.rating + '"]')?.setAttribute('data-suggested', 'true'); }
    const touched = () => { document.getElementById('view').dataset.dirty = '1'; showCare(); };
    form.querySelectorAll('[data-scale]').forEach(box => box.addEventListener('click', e => {
      const b = e.target.closest('[data-v]'); if (!b || !writesOn()) return;
      const input = form.elements[box.dataset.scale]; input.value = input.value === b.dataset.v ? '' : b.dataset.v;
      box.querySelectorAll('[data-suggested]').forEach(x => x.dataset.suggested = 'false');
      paint(); touched();
    }));
    form.querySelectorAll('[data-step]').forEach(box => box.addEventListener('click', e => {
      if (!writesOn()) return;
      const input = form.elements[box.dataset.step], by = Number(box.dataset.by), min = Number(box.dataset.min), max = Number(box.dataset.max);
      if (e.target.closest('[data-clear]')) input.value = '';
      else { const d = e.target.closest('[data-delta]'); if (!d) return; const start = input.value === '' ? ({sleepHours:7, water:4, humidity:40}[box.dataset.step] ?? 0) : Number(input.value) + Number(d.dataset.delta) * by; input.value = String(Math.min(max, Math.max(min, Math.round(start / by) * by))); }
      paint(); touched();
    }));
    const memoDraft = VZ.fieldDraft?.wire(form, 'condition:' + date + ':' + slot, [{name:'memo', saved:row?.memo || ''}]);
    if (!form.elements.memo.value) form.elements.memo.value = row?.memo || '';
    const collect = () => {
      const out = {};
      for (const k of C.PHASE_FIELDS[slot]) {
        if (k === 'tension') { const t = {}; for (const p of ['neck', 'jaw', 'tongue', 'shoulder']) { const v = form.elements['tension.' + p]?.value; if (v !== '' && v != null) t[p] = Number(v); } if (Object.keys(t).length) out.tension = t; continue; }
        const v = form.elements[k]?.value ?? '';
        if (v === '') continue;
        out[k] = C.SPEC[k].type === 'number' ? Number(v) : C.SPEC[k].type === 'boolean' ? v === 'true' : v;
      }
      return out;
    };
    const care = host.querySelector('[data-care]');
    // What the form says now, on a copy (nothing is written): the checklist and the guidance follow the unsaved choice.
    const preview = () => {
      const copy = {...VZ.db, [C.KEY]:structuredClone(VZ.db[C.KEY] || []), deleted:structuredClone(VZ.db.deleted || {})};
      try { const input = collect(); if (!C.isEmpty(C.normalize(input, slot).value)) C.save(copy, date, slot, input); else C.remove(copy, date, slot); } catch { /* an unfinished value: the saved day */ }
      return copy;
    };
    const showCare = () => {
      const view = preview(), bad = C.badDay(view, date);
      const wanted = bad || location.hash.endsWith('#care');
      care.hidden = !wanted;
      if (wanted) { care.innerHTML = careHtml(date, bad, view); bindCare(); }
    };
    const bindCare = () => care.querySelectorAll('[data-care-key]').forEach(b => b.onclick = () => {
      const c = C.CARE.find(x => x.key === b.dataset.careKey);
      if (write(db => { J.toggleCare(db, date, c); })) { care.innerHTML = careHtml(date, true, preview()); bindCare(); }
    });
    showCare();
    if (/#care$/.test(location.hash)) requestAnimationFrame(() => care.scrollIntoView({block:'start'}));
    host.querySelector('[data-cd-last]').onclick = () => {
      const last = C.last(VZ.db, date, slot);
      if (!last) { VZ.toast('이전 기록이 없어요.'); return; }
      fill(last.fields); touched(); VZ.toast(VZ.dateLabel(last.date) + ' 기록과 같게 채웠어요. 저장해야 남아요.');
    };
    host.querySelector('[data-cd-delete]')?.addEventListener('click', async () => {
      const ok = await VZ.confirm('컨디션 지우기', VZ.dateLabel(date) + ' ' + C.PHASE_LABEL[slot] + ' 컨디션을 지울까요?\n보이스 체크·연습 기록·일지는 그대로 남아요.\n휴지통 없이 바로 지워져요. ' + backupLine(), {ok:'지우기', danger:true});
      if (!ok) return;
      if (write(db => { C.remove(db, date, slot); })) { memoDraft?.clear(); delete document.getElementById('view').dataset.dirty; VZ.toast('컨디션을 지웠어요.'); location.replace('#/plan/day/' + date); }
    });
    form.onsubmit = e => {
      e.preventDefault(); errorBox.textContent = '';
      if (!writesOn()) { VZ.toast(OFF, 'error'); return; }
      const input = collect(), {errors, value} = C.normalize(input, slot);
      if (errors.length) { errorBox.textContent = errors[0].message; return; }
      if (C.isEmpty(value) && !C.get(VZ.db, date, slot)) { errorBox.textContent = '적은 값이 없어요. 하나 이상 골라 주세요.'; return; }
      if (!write(db => { C.save(db, date, slot, input); })) return;
      memoDraft?.clear(); delete document.getElementById('view').dataset.dirty;
      VZ.toast('컨디션을 저장했어요.');
      location.replace('#/plan/day/' + date);
    };
  }});

/* ---------- 오늘 home block ---------- */
/** The home adapter (design-system/student-home-app.js) calls this once home is drawn: the 빠른 실행 block goes into
 * the approved home's shadow root, above 오늘의 연습, and follows record changes until home is left. Reads only, except
 * a face tap (one condition row). */
VZ.diary = {
  faceState, tapFace, writesOn,
  attachHome(host) {
    const Q = window.VzipHomeQuick, shadow = host?.shadowRoot;
    if (!Q || !shadow || shadow.querySelector('[data-home-quick]')) return null;
    const date = () => VZ.today();
    // The faces are folded only when today's condition is already written (the line under the buttons says it; 오늘의
    // 컨디션 opens them again). Decided once, when home is drawn: a face tapped now does not fold them under the finger.
    const open = faceState(date()).source !== 'condition';
    const songOfToday = () => {
      const gone = new Set(VZ.db.deleted?.dailyGoals || []);
      return (VZ.db.dailyGoals || []).find(g => g && g.date === date() && !gone.has(g.id) && g.songId && !g.completed && VZ.song(g.songId))?.songId || '';
    };
    const block = Q.create({
      onRecord:() => { const s = songOfToday(); VZ.nav('#/record' + (s ? '?song=' + encodeURIComponent(s) : '')); },
      onJournal:() => VZ.nav('#/journal/' + date()),
      onFace:n => { if (tapFace(date(), n)) update(); },
      onDetail:() => VZ.nav('#/condition/' + date()),
      onCare:() => VZ.nav('#/condition/' + date() + '?slot=day#care')
    });
    const update = () => { if (block.el.isConnected) block.update({...faceState(date()), faces:C.FACES, off:!writesOn(), offText:OFF, open}); };
    // Just before the main column, in home's <main>: on phones it is the block above 오늘의 연습; on tablets it spans both
    // columns (grid-column 1/-1), so the two columns still start side by side.
    const column = shadow.querySelector('.vz-col-main'), target = shadow.querySelector('main') || shadow.firstElementChild;
    if (column) column.before(block.el); else if (target) target.prepend(block.el); else return null;
    update();
    const changed = () => { if (!block.el.isConnected) { window.removeEventListener('vzip:data-changed', changed); return; } update(); };
    window.addEventListener('vzip:data-changed', changed);
    return block;
  }
};
})();
