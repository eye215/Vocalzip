/* 악보 내 버전 고치기 (app/my-score-model.js holds the data and the rules). Owner, 2026-12-06: "악보를 나한테 맞게 수정하기도
 * 하는데" → "음·리듬 몇 군데", "악보에서 그려서 고칠수잇겐 못해?", "X인건 해당 음삭제".
 * - Song › 악보 tab › 음표 악보 card (VZ.renderMyScore): shown only for a song whose score is converted (.mxl). 원본 / 내 버전
 *   switch (a view, nothing saved: 원본 plays a measure as converted, 내 버전 opens it to fix), the measure grid with fixed
 *   measures in orange, 고친 곳 with 모두 원래대로 (asks first).
 * - Measure editor (VZ.myScore.open): one measure on a staff, the converted notes dashed, 내 버전 solid.
 *   Tap a line or space: a note (pitch by staff step in the key signature, time on the nearest 16th). Drag right while
 *   placing: its length. Drag a note up/down: its pitch by staff step; ▲▼ a semitone. Two crossing strokes over a note
 *   (an X): that note goes — it turns red while the second stroke crosses, and 되돌리기 brings it back (several steps).
 *   Length buttons with words (16분 · 8분 · 4분 · 점4분 · 2분); ▶ 원본 / ▶ 내 버전 play the measure on the piano;
 *   이 마디 원래대로; 저장. Pen (Apple Pencil) and finger work alike; only the staff takes touch (touch-action:none there).
 *   Free-hand ink is not read as notes (handwriting recognition is unreliable); a crop of it is shown for reference.
 * - Writes only on 저장, 이 마디 원래대로 (when that measure was saved) and 모두 원래대로, through VZ.change. Opening writes
 *   nothing. The PDF and the .mxl are never changed or uploaded again.
 * - Score viewer ⋯ › 마디 골라서 지적·음표 고치기 → 어느 마디요? (VZ.myScore.pick): the measures of the page shown (✏️ on those
 *   with pen writing), a range by a second tap, 마디 번호로 찾기; then 지적 적기 or 음표 고치기 (내 버전). No chips on the score.
 *   VZ.renderMyScore(host, song) · VZ.myScore.open(song, {scoreId, no, ink, side, onDone}) · VZ.myScore.pick(song, {...})
 *   · VZ.myScore.measures(song, scoreId) */
(() => {
'use strict';
const WHY = '변환된 음표가 틀렸거나 내가 다르게 부르는 곳을 고쳐요. 원본 악보는 그대로예요. 피아노 멜로디와 리듬 연습이 고친 대로 나와요.';
const VZ = window.VZ, V = window.VzipMyScore, N = window.VzipScoreNotes, R = window.VzipScoreRange;
if (!VZ || !V || !N || !R) return;
const esc = VZ.esc;
const NS = 'http://www.w3.org/2000/svg';
const LENGTHS = [['16분', .25], ['8분', .5], ['4분', 1], ['점4분', 1.5], ['2분', 2]];
const LENGTH_NAMES = {.25:'16분', .5:'8분', .75:'점8분', 1:'4분', 1.5:'점4분', 2:'2분', 3:'점2분', 4:'온음표'};
const GRID_SHOWN = 28;
const songOf = id => VZ.song?.(id) || null;

/* ---------- the converted score of a song (read once per conversion, kept in memory) ---------- */
const cloudReady = () => !!(window.VzipR2?.enabled?.() && window.VzipR2.omr && VZ.vocalRangeLoadScore);
const scoreFiles = song => (song?.scores || []).filter(s => s && s.id && s.r2Key && !s.deleted);
const kept = new Map(); // score id → {stamp, promise}
function readScore(song, score, job) {
  const ref = song.vocalRange?.source === 'score' && song.vocalRange.scoreId === score.id ? song.vocalRange.partId || '' : '';
  const stamp = [job.id, job.finished, job.resultKey, ref].join('|'), hit = kept.get(score.id);
  if (hit?.stamp === stamp) return hit.promise;
  const promise = (async () => {
    const out = await VZ.vocalRangeLoadScore(score);
    if (!out?.xml) throw Error('악보가 음표로 변환되지 않았어요.');
    const r = N.read(out.xml, {partId:ref});
    if (!r.part || !r.part.events.length) throw Error('악보에서 노래 파트의 음표를 찾지 못했어요.');
    let key = null; try { key = R.readKey(out.xml); } catch {}
    return {score, part:r.part, partName:r.part.part, fifths:Number(key?.fifths) || 0, key};
  })();
  kept.set(score.id, {stamp, promise});
  promise.catch(() => kept.delete(score.id));
  return promise;
}
/** {state:'none'} no score file · 'offline' · 'not-converted' · {state:'ready', score, part, fifths, key}. The score of
 * 악보 기준 음역 first (as the 피아노 멜로디 track picks it), or the one asked for. */
async function find(song, scoreId = '') {
  let files = scoreFiles(song);
  if (scoreId) files = files.filter(s => s.id === scoreId);
  if (!files.length) return {state:'none'};
  if (!cloudReady()) return {state:'offline'};
  const refId = song.vocalRange?.source === 'score' ? song.vocalRange.scoreId : '';
  const ordered = [...files].sort((a, b) => (b.id === refId) - (a.id === refId));
  for (const score of ordered.slice(0, 4)) {
    const job = await window.VzipR2.omr.status(score.id).catch(() => null);
    if (job && job.status === 'done' && job.resultKey) return {state:'ready', ...(await readScore(song, score, job))};
  }
  return {state:'not-converted'};
}
const measureOf = (part, no) => (part.measures || []).find(m => String(m.no) === String(no)) || null;
const bpmAt = (part, beat) => { let bpm = part.tempo?.[0]?.bpm || N.DEFAULT_BPM || 100; for (const t of part.tempo || []) if (t.at <= beat + 1e-9) bpm = t.bpm; return bpm; };
/** Treble for most voices; bass when the part sits low (median below A3). */
function clefOf(part) {
  const m = (part.events || []).map(e => e.midi).sort((a, b) => a - b), mid = m[Math.floor(m.length / 2)] ?? 67;
  return mid < 57 ? {name:'낮은음자리표', bottom:18} : {name:'높은음자리표', bottom:30}; // G2 / E4 on the bottom line
}
function keyText(fifths, key) {
  const sig = !fifths ? '조표 없음' : fifths > 0 ? '올림표 ' + fifths + '개' : '내림표 ' + -fifths + '개';
  if (!key) return sig;
  const minor = key.likely === 'minor', names = String(minor ? key.minor : key.major).replace(/m$/, '').split('/');
  return sig + ' · ' + names[fifths < 0 ? names.length - 1 : 0].replace('b', '♭').replace('#', '♯') + (minor ? ' 단조' : ' 장조');
}
const lengthName = d => LENGTH_NAMES[d] || V.beatsText(d) + '박';
function placeText(start) {
  const whole = Math.floor(start + 1e-9), frac = Math.round((start - whole) * 100) / 100;
  return (whole + 1) + '박' + ({0:'', .25:' ¼', .5:' 반', .75:' ¾'}[frac] ?? ' ' + V.beatsText(frac));
}

/* ---------- playing one measure ---------- */
let audio = null;
function stopSound() { try { audio?.handle?.stop(); } catch {} if (audio) audio.handle = null; }
/** Plays notes (beats from the measure's start) at the score's tempo there. Called from a tap: the context starts now. */
function playNotes(part, m, notes) {
  stopSound();
  const P = window.VzipPiano, Ctx = window.AudioContext || window.webkitAudioContext;
  if (!P || !Ctx || !notes.length) return false;
  let ctx = audio?.ctx;
  try { if (!ctx || ctx.state === 'closed') ctx = new Ctx(); ctx.resume?.()?.catch?.(() => {}); } catch { return false; }
  audio = {ctx, handle:null};
  const k = 60 / bpmAt(part, m.start), events = notes.map(e => ({midi:e.midi, t:e.start * k, dur:e.dur * k}));
  const mine = audio, go = () => { if (audio !== mine) return; try { mine.handle = P.schedule(ctx, events, {}); } catch {} };
  // The piano files load once; until then (at most a moment) the notes wait, then the sine stands in.
  if (P.loaded?.()) go(); else Promise.race([P.ready?.() || Promise.resolve(false), new Promise(r => setTimeout(r, 1500))]).then(go, go);
  return true;
}

/* ---------- song › 악보 › 음표 악보 card ---------- */
const views = new Map(); // song id → 'orig' | 'mine' (this visit only)
VZ.renderMyScore = (host, song) => {
  if (!host || !song) return;
  host.innerHTML = ''; host.dataset.songId = song.id;
  if (!scoreFiles(song).length) return;
  const seq = (host._msSeq = (host._msSeq || 0) + 1);
  find(song).then(d => {
    if (!host.isConnected || host._msSeq !== seq) return;
    if (d.state === 'not-converted') { host.innerHTML = '<p class="ms-line" data-ms-hint><i class="ph ph-music-notes" aria-hidden="true"></i>악보를 <b>음표로 변환</b>하면 내 버전으로 몇 마디 고칠 수 있어요.</p>'; return; }
    if (d.state !== 'ready') return;
    card(host, songOf(song.id) || song, d);
  }).catch(() => { if (host.isConnected && host._msSeq === seq) host.innerHTML = '<p class="ms-line" data-ms-hint>변환된 악보를 읽지 못했어요. 다시 열면 한 번 더 읽어요.</p>'; });
};
function card(host, song, d) {
  const version = V.versionOf(VZ.db, song.id, d.score.id), edited = version ? Object.keys(version.measures) : [];
  const view = views.get(song.id) || 'mine', open = host._msAll === true;
  const ms = d.part.measures, shown = open ? ms : ms.slice(0, GRID_SHOWN);
  const extra = !open ? ms.slice(GRID_SHOWN).filter(m => edited.includes(String(m.no))) : [];
  const cell = m => { const on = view === 'mine' && edited.includes(String(m.no)); return '<button type="button" class="ms-cell' + (on ? ' is-edited' : '') + '" data-ms-measure="' + esc(m.no) + '" aria-label="' + esc(m.no) + '마디' + (on ? ' (고침)' : '') + (view === 'mine' ? ' 고치기' : ' 원본 듣기') + '">' + esc(m.no) + '</button>'; };
  const rows = view === 'mine' ? edited.map(no => ({no, text:V.describe(V.notesOf(d.part, no), version.measures[no], d.fifths), known:!!measureOf(d.part, no)})) : [];
  host.innerHTML = '<section class="ms-card" aria-label="음표 악보" data-ms-card data-score-id="' + esc(d.score.id) + '">' +
    '<h2>음표 악보</h2><p class="ms-sub">PDF에서 변환한 악보' + (d.partName ? ' · "' + esc(d.partName) + '" 파트' : '') + '</p>' +
    '<p class="ms-why" data-ms-why>' + WHY + '</p>' +
    '<div class="seg ms-seg" role="group" aria-label="볼 악보"><button type="button" data-ms-view="orig" aria-pressed="' + (view === 'orig') + '">원본</button><button type="button" data-ms-view="mine" aria-pressed="' + (view === 'mine') + '">내 버전' + (edited.length ? ' · ' + edited.length + '마디 고침' : '') + '</button></div>' +
    '<p class="ms-label"><b>마디</b> · ' + (view === 'mine' ? '누르면 고치기' : '누르면 원본 듣기') + '</p>' +
    '<div class="ms-grid" data-ms-grid>' + shown.map(cell).join('') + (extra.length ? '<span class="ms-gap" aria-hidden="true">…</span>' + extra.map(cell).join('') : '') + '</div>' +
    (ms.length > GRID_SHOWN ? '<button type="button" class="ms-more" data-ms-all>' + (open ? '접기' : '전체 ' + ms.length + '마디 보기') + '</button>' : '') +
    '<p class="ms-note">' + (view === 'mine' ? '피아노 멜로디는 내 버전으로 쳐요. 변환이 틀린 음도 여기서 고치면 돼요.' : '변환한 그대로예요. 고치려면 내 버전을 눌러요.') + '</p>' +
    '</section>' +
    (view === 'mine' && rows.length ? '<section class="ms-card ms-fixes" aria-label="고친 곳" data-ms-fixes><div class="ms-fixes-head"><h2>고친 곳</h2><button type="button" class="ms-reset-all" data-ms-reset-all>모두 원래대로</button></div>' +
      '<div class="ms-fix-list">' + rows.map(r => '<button type="button" class="ms-fix" data-ms-fix="' + esc(r.no) + '"' + (r.known ? '' : ' disabled') + '><b>' + esc(r.no) + '마디</b><span>' + esc(r.known ? r.text : '변환된 악보에 없는 마디예요') + '</span><i class="ph ph-caret-right" aria-hidden="true"></i></button>').join('') + '</div>' +
      '<p class="ms-foot">원본 악보 파일(PDF·변환본)은 바뀌지 않아요. 음표 단위 비교와 악보 기준 음역은 원본으로 해요.</p></section>' : '');
  const redraw = () => card(host, songOf(song.id) || song, d);
  host.querySelectorAll('[data-ms-view]').forEach(b => b.onclick = () => { if (views.get(song.id) === b.dataset.msView || (!views.has(song.id) && b.dataset.msView === 'mine')) return; views.set(song.id, b.dataset.msView); redraw(); });
  host.querySelector('[data-ms-all]')?.addEventListener('click', () => { host._msAll = !open; redraw(); });
  const edit = no => openEditor(song, d, no, {onDone:redraw});
  host.querySelectorAll('[data-ms-measure]').forEach(b => b.onclick = () => {
    const no = b.dataset.msMeasure;
    if (view === 'mine') { edit(no); return; }
    const m = measureOf(d.part, no); if (m) playNotes(d.part, m, V.notesOf(d.part, no));
  });
  host.querySelectorAll('[data-ms-fix]').forEach(b => b.onclick = () => edit(b.dataset.msFix));
  host.querySelector('[data-ms-reset-all]')?.addEventListener('click', async () => {
    if (!await VZ.confirm('모두 원래대로', '고친 ' + edited.length + '마디를 모두 변환한 원본대로 돌릴까요? 원본 악보 파일은 그대로예요.', {ok:'원래대로', danger:true})) return;
    const ok = VZ.change(db => { V.clearAll(db, {songId:song.id, scoreId:d.score.id}); }, {silent:true});
    if (ok) { VZ.toast('모든 마디를 원래대로 돌렸어요.'); redraw(); }
  });
}

/* ---------- the measure editor ---------- */
function openEditor(song, d, no, {ink = '', side = false, onDone} = {}) {
  const m = measureOf(d.part, no);
  if (!m) { VZ.toast('이 마디를 변환된 악보에서 찾지 못했어요.', 'error'); return null; }
  const orig = V.notesOf(d.part, no), stored = V.versionOf(VZ.db, song.id, d.score.id)?.measures?.[String(no)];
  const clef = clefOf(d.part), fifths = d.fifths;
  const st = {saved:stored ? stored.map(e => ({...e})) : orig.map(e => ({...e})), work:null, sel:null, len:1, undo:[], strokes:[], doomed:null, preview:null, msg:''};
  st.work = st.saved.map(e => ({...e}));
  const copy = list => list.map(e => ({...e}));
  const body = '<form class="ms-editor" data-ms-editor novalidate>' +
    (ink ? '<figure class="ms-ink" data-ms-ink><figcaption>내 필기 (참고로 보여 줘요)</figcaption><img src="' + esc(ink) + '" alt="' + esc(no) + '마디 필기"></figure>' : '') +
    '<div class="ms-play"><button type="button" class="ms-play-btn" data-ms-play="orig"><i class="ph-fill ph-play" aria-hidden="true"></i>원본</button><button type="button" class="ms-play-btn is-mine" data-ms-play="mine"><i class="ph-fill ph-play" aria-hidden="true"></i>내 버전</button></div>' +
    '<p class="ms-staff-cap"><span>' + clef.name + ' · ' + esc(keyText(fifths, d.key)) + ' · ' + esc(m.timeSig || '') + '</span><span data-ms-legend>점선 = 원본 · 보라 = 내 버전</span></p>' +
    '<div class="ms-staff-wrap" data-ms-wrap><svg class="ms-staff" data-ms-staff role="img" aria-label="' + esc(no) + '마디 오선. 톡 찍으면 음이 들어가요."></svg></div>' +
    '<p class="ms-sel" data-ms-sel aria-live="polite"></p>' +
    '<p class="ms-warn" data-ms-warn hidden></p>' +
    '<div class="ms-tools"><button type="button" data-ms-up aria-label="반음 위"><i class="ph-fill ph-caret-up" aria-hidden="true"></i><span>반음 위</span></button><button type="button" data-ms-down aria-label="반음 아래"><i class="ph-fill ph-caret-down" aria-hidden="true"></i><span>반음 아래</span></button>' +
      '<button type="button" data-ms-delete aria-label="고른 음 지우기"><i class="ph ph-trash" aria-hidden="true"></i><span>지우기</span></button><button type="button" data-ms-undo aria-label="되돌리기"><i class="ph ph-arrow-counter-clockwise" aria-hidden="true"></i><span>되돌리기</span></button></div>' +
    '<p class="ms-len-label">길이</p><div class="ms-len" role="group" aria-label="길이">' + LENGTHS.map(([t, v]) => '<button type="button" data-ms-len="' + v + '" aria-pressed="false">' + t + '</button>').join('') + '</div>' +
    '<p class="ms-help">오선을 톡: 음 넣기 · 넣으면서 오른쪽으로 끌기: 길이 · 음을 위아래로 끌기: 높이 · 음 위에 X: 지우기</p>' +
    '<button type="button" class="btn secondary block ms-reset" data-ms-reset>이 마디 원래대로</button>' +
    '<button type="submit" class="btn block" data-ms-save>저장</button></form>';
  let svg, wrap, form, sheetApi, closed = false;
  const api = VZ.sheet({title:no + '마디 고치기', label:no + '마디 고치기', body,
    dirtyState:() => V.same(st.work, st.saved) ? '' : JSON.stringify(st.work),
    onClose:() => { closed = true; stopSound(); removeEventListener('resize', onResize); },
    onMount:(el, close) => {
      el.classList.add('ms-editor-sheet');
      el.parentElement.classList.add('ms-editor-back');
      if (side) el.parentElement.classList.add('ms-side');
      form = el.querySelector('[data-ms-editor]'); svg = el.querySelector('[data-ms-staff]'); wrap = el.querySelector('[data-ms-wrap]');
      sheetApi = {el, close};
      wire(el);
    }});
  const onResize = () => { if (!closed) draw(); };
  addEventListener('resize', onResize);
  requestAnimationFrame(() => { if (!closed) draw(); });

  /* ----- editing ----- */
  const touched = () => form?.dispatchEvent(new Event('change', {bubbles:true})); // the sheet asks before closing with unsaved edits
  function edit(fn) {
    st.undo.push({work:copy(st.work), sel:st.sel});
    if (st.undo.length > 60) st.undo.shift();
    fn(); touched(); draw();
  }
  function undo() {
    const last = st.undo.pop(); if (!last) return;
    st.work = last.work; st.sel = last.sel != null && last.sel < st.work.length ? last.sel : null; st.msg = '되돌렸어요.'; touched(); draw();
  }
  const sortWork = keep => { const target = keep != null ? st.work[keep] : null; st.work.sort((a, b) => a.start - b.start || a.midi - b.midi); return target ? st.work.indexOf(target) : null; };
  function addNote(midi, start, dur) {
    if (st.work.some(e => e.midi === midi && Math.abs(e.start - start) < 1e-6)) { st.sel = st.work.findIndex(e => e.midi === midi && Math.abs(e.start - start) < 1e-6); st.msg = ''; draw(); return; }
    if (st.work.length >= 32) { st.msg = '한 마디에 음은 32개까지 넣을 수 있어요.'; draw(); return; }
    edit(() => { st.work.push({midi, start, dur}); st.sel = sortWork(st.work.length - 1); st.msg = ''; });
  }
  function remove(i) {
    const e = st.work[i]; if (!e) return;
    edit(() => { st.work.splice(i, 1); st.sel = null; st.msg = V.noteName(e.midi, fifths) + ' 음을 지웠어요. 되돌리기로 살릴 수 있어요.'; });
  }
  const shift = n => { if (st.sel == null) return; edit(() => { const e = st.work[st.sel]; e.midi = Math.max(21, Math.min(108, e.midi + n)); st.msg = ''; }); };
  function setLength(v) {
    st.len = v;
    if (st.sel != null && st.work[st.sel] && st.work[st.sel].dur !== v) edit(() => { st.work[st.sel].dur = v; st.msg = ''; });
    else draw();
  }

  /* ----- geometry ----- */
  let G = null;
  function geometry() {
    const W = Math.max(280, Math.round(wrap?.clientWidth || 340)), S = W >= 640 ? 14 : 11;
    const bottom = clef.bottom, top = bottom + 8, lo = bottom - 5, hi = top + 5; // two ledger lines and a bit each way
    const grid = Math.max(m.beats || 4, Math.ceil(Math.max(V.endOf(st.work), V.endOf(orig), st.preview ? st.preview.start + st.preview.dur : 0) * 4 - 1e-9) / 4);
    const L = 34, Rm = 14, padTop = 14, staffH = (hi - lo) * S, H = padTop + staffH + 34;
    const rx = Math.max(7, S * .95), ry = Math.max(5.5, S * .72);
    const unit = (W - L - Rm) / grid;
    return {W, H, S, bottom, top, lo, hi, grid, L, Rm, padTop, rx, ry, unit,
      x:b => L + b * unit, y:step => padTop + (hi - Math.max(lo, Math.min(hi, step))) * S,
      lyricY:padTop + staffH + 22, beats:m.beats || 4};
  }
  const stepOf = e => V.spell(e.midi, fifths).step;
  const headOf = (e, g = G) => { const cx = g.x(e.start) + g.rx + 1, cy = g.y(stepOf(e)); return {cx, cy, x0:cx - g.rx - 5, x1:cx + g.rx + 5, y0:cy - Math.max(g.ry + 4, 12), y1:cy + Math.max(g.ry + 4, 12)}; };
  const snapStart = (x, g = G) => Math.max(0, Math.min(g.grid - .25, Math.round((x - g.L - g.rx) / g.unit * 4) / 4));
  const snapEnd = (x, g = G) => Math.max(.25, Math.min(g.grid + 4, Math.round((x - g.L) / g.unit * 4) / 4));
  const stepAt = (y, g = G) => Math.max(g.lo, Math.min(g.hi, g.hi - Math.round((y - g.padTop) / g.S)));

  /* ----- drawing ----- */
  const n = (tag, attrs, parent) => { const x = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) x.setAttribute(k, v); parent?.append(x); return x; };
  function accidental(kind, x, y, S, parent, cls) {
    const d = kind === 'sharp' ? `M${x - 2} ${y - S * 1.3}v${S * 2.6}M${x + 2} ${y - S * 1.5}v${S * 2.6}M${x - 5} ${y - S * .25}l10 -3M${x - 5} ${y + S * .7}l10 -3`
      : kind === 'flat' ? `M${x - 3} ${y - S * 1.8}V${y + S * .7}M${x - 3} ${y + S * .7}Q${x + 6} ${y - S * .1} ${x - 3} ${y - S * .35}`
      : `M${x - 3} ${y - S * 1.3}V${y + S * .55}M${x + 3} ${y - S * .55}V${y + S * 1.3}M${x - 3} ${y - S * .25}L${x + 3} ${y - S * .55}M${x - 3} ${y + S * .55}L${x + 3} ${y + S * .25}`;
    n('path', {d, class:'ms-acc ' + cls}, parent);
  }
  function noteShape(e, g, parent, {cls, data}) {
    const sp = V.spell(e.midi, fifths), h = headOf(e, g), grp = n('g', {class:cls, ...data}, parent);
    // Ledger lines below / above the staff.
    for (let s = g.bottom - 2; s >= sp.step; s -= 2) n('line', {x1:h.cx - g.rx - 5, x2:h.cx + g.rx + 5, y1:g.y(s), y2:g.y(s), class:'ms-ledger'}, grp);
    for (let s = g.top + 2; s <= sp.step; s += 2) n('line', {x1:h.cx - g.rx - 5, x2:h.cx + g.rx + 5, y1:g.y(s), y2:g.y(s), class:'ms-ledger'}, grp);
    const x0 = g.x(e.start), x1 = Math.max(x0 + 4, g.x(e.start + e.dur) - 2);
    n('rect', {x:x0.toFixed(1), y:(h.cy - g.S * .55).toFixed(1), width:(x1 - x0).toFixed(1), height:(g.S * 1.1).toFixed(1), rx:g.S * .55, class:'ms-bar'}, grp);
    n('ellipse', {cx:h.cx.toFixed(1), cy:h.cy.toFixed(1), rx:g.rx.toFixed(1), ry:g.ry.toFixed(1), class:'ms-head', transform:`rotate(-18 ${h.cx.toFixed(1)} ${h.cy.toFixed(1)})`}, grp);
    if (sp.accidental) accidental(sp.accidental, h.cx - g.rx - 9, h.cy, g.S, grp, '');
    return grp;
  }
  function draw() {
    if (!svg || closed) return;
    G = geometry(); const g = G;
    svg.setAttribute('viewBox', `0 0 ${g.W} ${g.H}`); svg.setAttribute('width', g.W); svg.setAttribute('height', g.H);
    svg.replaceChildren();
    svg.dataset.msGeo = JSON.stringify({W:g.W, H:g.H, L:g.L, unit:g.unit, rx:g.rx, S:g.S, padTop:g.padTop, hi:g.hi, grid:g.grid}); // where things are (tests, screen readers do not need it)
    // The beat grid: beats, eighths, sixteenths; the measure's own end.
    for (let q = 0; q <= g.grid * 4 + 1e-9; q++) {
      const b = q / 4, x = g.x(b).toFixed(1), kind = q % 4 === 0 ? 'beat' : q % 2 === 0 ? 'half' : 'quarter';
      n('line', {x1:x, x2:x, y1:g.padTop - 6, y2:g.y(g.lo) + 2, class:'ms-grid-' + kind}, svg);
      if (q % 4 === 0 && b < g.grid) { const t = n('text', {x:(g.x(b) + 3).toFixed(1), y:g.padTop - 2, class:'ms-beat-no'}, svg); t.textContent = String(b + 1); }
    }
    for (let s = g.bottom; s <= g.top; s += 2) n('line', {x1:g.L - 8, x2:g.W - g.Rm + 4, y1:g.y(s), y2:g.y(s), class:'ms-staff-line'}, svg);
    n('line', {x1:g.x(g.beats).toFixed(1), x2:g.x(g.beats).toFixed(1), y1:g.y(g.top), y2:g.y(g.bottom), class:'ms-barline'}, svg);
    const clefLabel = n('text', {x:4, y:(g.y(g.bottom + 2) + 4).toFixed(1), class:'ms-clef'}, svg); clefLabel.textContent = clef.bottom === 30 ? 'G' : 'F';
    // The converted notes, dashed, under mine.
    const origLayer = n('g', {class:'ms-orig-layer'}, svg);
    orig.forEach((e, i) => noteShape(e, g, origLayer, {cls:'ms-orig', data:{'data-ms-orig':i, 'data-midi':e.midi, 'data-start':e.start, 'data-dur':e.dur}}));
    const mineLayer = n('g', {class:'ms-mine-layer'}, svg);
    st.work.forEach((e, i) => {
      const grp = noteShape(e, g, mineLayer, {cls:'ms-note' + (i === st.sel ? ' is-sel' : '') + (i === st.doomed ? ' is-doomed' : ''), data:{'data-ms-note':i, 'data-midi':e.midi, 'data-start':e.start, 'data-dur':e.dur}});
      if (e.lyric) { const t = n('text', {x:(headOf(e, g).cx).toFixed(1), y:g.lyricY, class:'ms-lyric'}, grp); t.textContent = e.lyric; }
    });
    if (st.preview) noteShape(st.preview, g, svg, {cls:'ms-note is-preview', data:{'data-ms-preview':''}});
    for (const s of st.strokes) n('polyline', {points:s.path.map(p => p.x.toFixed(1) + ',' + p.y.toFixed(1)).join(' '), class:'ms-stroke'}, svg);
    if (gesture?.mode === 'stroke') n('polyline', {points:gesture.path.map(p => p.x.toFixed(1) + ',' + p.y.toFixed(1)).join(' '), class:'ms-stroke'}, svg);
    paintPanel();
  }
  function paintPanel() {
    const el = sheetApi?.el; if (!el) return;
    const e = st.sel != null ? st.work[st.sel] : null;
    el.querySelector('[data-ms-sel]').textContent = st.msg || (e ? V.noteName(e.midi, fifths) + ' · ' + lengthName(e.dur) + ' (' + placeText(e.start) + '부터)' + (e.lyric ? ' · ' + e.lyric : '') : st.work.length ? '음을 눌러 고르거나, 빈 곳을 톡 찍어 넣어요.' : '오선을 톡 찍으면 음이 들어가요.');
    const end = V.endOf(st.work), warn = el.querySelector('[data-ms-warn]'), over = end > (m.beats || 4) + 1e-6;
    warn.hidden = !over;
    if (over) warn.textContent = '마디 길이가 ' + V.beatsText(end) + '박이에요 (원래 ' + V.beatsText(m.beats || 4) + '박). 그대로 저장할 수 있지만 다음 마디와 겹쳐 들려요.';
    el.querySelector('[data-ms-up]').disabled = !e; el.querySelector('[data-ms-down]').disabled = !e; el.querySelector('[data-ms-delete]').disabled = !e;
    el.querySelector('[data-ms-undo]').disabled = !st.undo.length;
    const cur = e ? e.dur : st.len;
    el.querySelectorAll('[data-ms-len]').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.msLen) === cur)));
    el.querySelector('[data-ms-play="mine"]').disabled = !st.work.length;
    el.querySelector('[data-ms-play="orig"]').disabled = !orig.length;
  }

  /* ----- touch, pen and mouse on the staff ----- */
  let gesture = null;
  const point = ev => { const r = svg.getBoundingClientRect(); return {x:(ev.clientX - r.left) * G.W / r.width, y:(ev.clientY - r.top) * G.H / r.height}; };
  function noteAt(p) {
    for (let i = st.work.length - 1; i >= 0; i--) { const h = headOf(st.work[i]); if (p.x >= h.x0 && p.x <= h.x1 && p.y >= h.y0 && p.y <= h.y1) return i; }
    for (let i = st.work.length - 1; i >= 0; i--) { const e = st.work[i], h = headOf(e); if (p.x >= G.x(e.start) && p.x <= G.x(e.start + e.dur) && Math.abs(p.y - h.cy) <= G.S * .7) return i; }
    return null;
  }
  const boxOf = path => { const xs = path.map(p => p.x), ys = path.map(p => p.y); return {x0:Math.min(...xs), x1:Math.max(...xs), y0:Math.min(...ys), y1:Math.max(...ys)}; };
  const overlap = (a, b) => a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1;
  function crosses(p, q) {
    const seg = (a, b, c, d) => { const o = (p1, p2, p3) => Math.sign((p2.x - p1.x) * (p3.y - p1.y) - (p2.y - p1.y) * (p3.x - p1.x)); return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b); };
    const thin = list => list.filter((_, i) => i % Math.max(1, Math.floor(list.length / 40)) === 0 || i === list.length - 1);
    const A = thin(p), B = thin(q);
    for (let i = 1; i < A.length; i++) for (let j = 1; j < B.length; j++) if (seg(A[i - 1], A[i], B[j - 1], B[j])) return true;
    return false;
  }
  /** The note an X of two strokes (boxes a, b) lands on: its head overlaps both, nearest the crossing. */
  function doomedBy(a, b) {
    if (!overlap(a, b)) return null;
    const cx = (Math.max(a.x0, b.x0) + Math.min(a.x1, b.x1)) / 2, cy = (Math.max(a.y0, b.y0) + Math.min(a.y1, b.y1)) / 2;
    let best = null, dist = Infinity;
    st.work.forEach((e, i) => { const h = headOf(e); if (!overlap(h, a) || !overlap(h, b)) return; const dd = (h.cx - cx) ** 2 + (h.cy - cy) ** 2; if (dd < dist) { dist = dd; best = i; } });
    return best;
  }
  const recent = () => { const now = Date.now(); st.strokes = st.strokes.filter(s => now - s.t < 2500); return st.strokes[st.strokes.length - 1] || null; };
  let strokeTimer = 0;
  function down(ev) {
    if (gesture || closed || (ev.pointerType === 'mouse' && ev.button !== 0)) return;
    G ||= geometry();
    const p = point(ev);
    gesture = {id:ev.pointerId, start:p, path:[p], on:noteAt(p), mode:null};
    try { svg.setPointerCapture(ev.pointerId); } catch {}
  }
  function move(ev) {
    const g = gesture; if (!g || ev.pointerId !== g.id) return;
    const p = point(ev); g.path.push(p);
    const dx = p.x - g.start.x, dy = p.y - g.start.y;
    if (!g.mode) {
      if (Math.hypot(dx, dy) < 9) return;
      if (g.on != null && Math.abs(dy) > 1.6 * Math.abs(dx)) { g.mode = 'pitch'; g.before = {work:copy(st.work), sel:st.sel}; g.step = stepOf(st.work[g.on]); g.midi = st.work[g.on].midi; st.sel = g.on; }
      else if (g.on == null && dx > 0 && Math.abs(dx) > 1.6 * Math.abs(dy)) { g.mode = 'place'; const s = snapStart(g.start.x); st.preview = {midi:V.stepMidi(stepAt(g.start.y), fifths), start:s, dur:st.len}; }
      else g.mode = 'stroke';
    }
    if (g.mode === 'pitch') {
      const steps = Math.round((g.start.y - p.y) / G.S), e = st.work[g.on];
      e.midi = steps ? Math.max(21, Math.min(108, V.stepMidi(g.step + steps, fifths))) : g.midi;
      st.msg = ''; draw();
    } else if (g.mode === 'place') {
      st.preview.dur = Math.max(.25, snapEnd(p.x) - st.preview.start); draw();
    } else {
      const prev = recent();
      st.doomed = prev && crosses(prev.path, g.path) ? doomedBy(prev.box, boxOf(g.path)) : null;
      draw();
    }
  }
  function up(ev) {
    const g = gesture; if (!g || ev.pointerId !== g.id) return;
    gesture = null;
    try { svg.releasePointerCapture(ev.pointerId); } catch {}
    if (ev.type === 'pointercancel') {
      if (g.mode === 'pitch') { st.work = g.before.work; st.sel = g.before.sel; }
      st.preview = null; st.doomed = null; draw(); return;
    }
    if (!g.mode) { // a tap
      if (g.on != null) { st.sel = g.on; st.msg = ''; draw(); return; }
      addNote(V.stepMidi(stepAt(g.start.y), fifths), snapStart(g.start.x), st.len);
      return;
    }
    if (g.mode === 'pitch') {
      const changed = st.work[g.on].midi !== g.midi;
      if (changed) { st.undo.push(g.before); touched(); }
      draw(); return;
    }
    if (g.mode === 'place') {
      const pv = st.preview; st.preview = null;
      addNote(pv.midi, pv.start, pv.dur);
      return;
    }
    // A stroke: with a recent one crossing it over a note, that note goes.
    const box = boxOf(g.path), prev = recent();
    if (prev && crosses(prev.path, g.path)) {
      const i = doomedBy(prev.box, box);
      if (i != null) {
        st.strokes = []; st.doomed = i; draw();
        setTimeout(() => { if (closed) return; st.doomed = null; remove(i); }, 260);
        return;
      }
    }
    st.doomed = null;
    st.strokes.push({path:g.path, box, t:Date.now()});
    const under = st.work.some(e => overlap(headOf(e), box));
    st.msg = under ? '한 번 더 그어 X를 만들면 그 음을 지워요.' : '';
    draw();
    clearTimeout(strokeTimer);
    strokeTimer = setTimeout(() => { if (closed) return; recent(); if (!st.strokes.length) { if (st.msg.startsWith('한 번 더')) st.msg = ''; draw(); } }, 2600);
  }

  /* ----- buttons ----- */
  function wire(el) {
    svg.addEventListener('pointerdown', down);
    svg.addEventListener('pointermove', move);
    svg.addEventListener('pointerup', up);
    svg.addEventListener('pointercancel', up);
    el.querySelector('[data-ms-up]').onclick = () => shift(1);
    el.querySelector('[data-ms-down]').onclick = () => shift(-1);
    el.querySelector('[data-ms-delete]').onclick = () => { if (st.sel != null) remove(st.sel); };
    el.querySelector('[data-ms-undo]').onclick = undo;
    el.querySelectorAll('[data-ms-len]').forEach(b => b.onclick = () => setLength(Number(b.dataset.msLen)));
    el.querySelector('[data-ms-play="orig"]').onclick = () => playNotes(d.part, m, orig);
    el.querySelector('[data-ms-play="mine"]').onclick = () => playNotes(d.part, m, st.work);
    el.querySelector('[data-ms-reset]').onclick = async () => {
      const savedEdit = !!V.versionOf(VZ.db, song.id, d.score.id)?.measures?.[String(no)];
      if (savedEdit) {
        if (!await VZ.confirm('이 마디 원래대로', no + '마디를 변환한 원본대로 돌릴까요?', {ok:'원래대로'})) return;
        if (!VZ.change(db => { V.write(db, {songId:song.id, scoreId:d.score.id, no, notes:null}); }, {silent:true})) return;
        st.saved = copy(orig);
        VZ.toast(no + '마디를 원래대로 돌렸어요.');
        onDone?.();
      }
      if (V.same(st.work, orig)) { st.msg = '원본과 같아요.'; draw(); return; }
      edit(() => { st.work = copy(orig); st.sel = null; st.msg = '원본으로 바꿨어요.'; });
    };
    form.onsubmit = ev => {
      ev.preventDefault();
      const notes = st.work.map(e => ({midi:e.midi, start:e.start, dur:e.dur, ...(e.lyric ? {lyric:e.lyric} : {})}));
      const asOriginal = V.same(notes, orig);
      const had = !!V.versionOf(VZ.db, song.id, d.score.id)?.measures?.[String(no)];
      if (asOriginal && !had) { sheetApi.close(); VZ.toast('원본과 같아서 저장할 게 없어요.'); return; }
      const ok = VZ.change(db => { V.write(db, {songId:song.id, scoreId:d.score.id, no, notes:asOriginal ? null : notes}); }, {silent:true});
      if (!ok) return;
      st.saved = copy(st.work);
      sheetApi.close();
      VZ.toast(asOriginal ? no + '마디를 원래대로 돌렸어요.' : no + '마디 내 버전을 저장했어요.');
      onDone?.();
    };
  }
  return api;
}

/* ---------- 어느 마디요? (score viewer ⋯ › 마디 골라서 지적·음표 고치기) ---------- */
/** Owner, 2026-12-06: "걍 마디 선택하고 지적 입력하는 것도 있었으면… 그럼 글로도 써주는 거지". One measure, or a range
 * (a second tap extends it), from the page shown or by number; then 지적 적기 (the 지적 추가 form of app/score-points.js,
 * from/to filled in: saved as text, it shows in 레슨 지적 and 부르면서 체크), 음표 고치기 (내 버전) (the first measure,
 * only when the converted notes have it), and — with pen writing in the range — 필기를 글로 바꿔 지적으로 (the viewer's own
 * 필기를 지적으로 가져오기, which asks before anything is sent). Opening writes nothing.
 * here: the measure numbers on the page shown; inked: those with pen writing (✏️); ink(no): a crop of that writing;
 * bulk: runs 필기를 지적으로 가져오기 (or null). */
const PICK_TITLE = '어느 마디요?';
const rangeText = (a, b) => a === b ? a + '마디' : a + '–' + b + '마디';
async function pick(songArg, {scoreId = '', page = 0, here = [], known, inked = new Set(), ink = () => '', side = false, bulk = null} = {}) {
  const song = songOf(songArg?.id || songArg) || songArg;
  if (!song?.id) return null;
  if (known === undefined) known = await VZ.myScore.measures(song, scoreId);
  known = known || new Set();
  const version = V.versionOf(VZ.db, song.id, scoreId), edited = new Set(version ? Object.keys(version.measures) : []);
  const list = [...new Set(here.map(String))].filter(no => /^\d{1,4}$/.test(no));
  const cell = no => '<button type="button" class="ms-cell' + (edited.has(no) ? ' is-edited' : '') + '" data-ms-pick="' + esc(no) + '" aria-pressed="false" aria-label="' + esc(no) + '마디' + (inked.has(no) ? ', 필기 있음' : '') + (edited.has(no) ? ', 내 버전으로 고침' : '') + '">' + esc(no) + (inked.has(no) ? '<span class="ms-pen" aria-hidden="true">✏️</span>' : '') + '</button>';
  const body = '<div class="ms-pick" data-ms-picker>' +
    '<section aria-label="이 쪽 마디"><p class="ms-label"><b>이 쪽 마디</b>' + (page ? ' · ' + page + '쪽' : '') + ' · 한 번 더 누르면 거기까지' + (list.some(no => inked.has(no)) ? ' · ✏️ 필기' : '') + '</p>' +
    (list.length ? '<div class="ms-grid" data-ms-pick-here>' + list.map(cell).join('') + '</div>' : '<p class="ms-note" data-ms-pick-none>이 쪽에서는 마디 번호를 찾지 못했어요. 번호로 찾아 주세요.</p>') + '</section>' +
    '<div class="ms-find" data-ms-find role="group" aria-labelledby="ms-find-label"><label id="ms-find-label" for="ms-find-no">마디 번호로 찾기</label><div class="ms-find-row">' +
    '<input id="ms-find-no" type="text" inputmode="numeric" autocomplete="off" maxlength="9" enterkeyhint="go" placeholder="예: 12 또는 52-54" data-ms-find-no>' +
    '<button type="button" class="btn secondary" data-ms-find-go>고르기</button></div><p class="ms-find-msg" data-ms-find-msg role="status" aria-live="polite"></p></div>' +
    '<p class="ms-picked" data-ms-picked aria-live="polite">마디를 골라 주세요.</p>' +
    '<div class="ms-pick-acts">' +
    '<div class="ms-pick-act"><button type="button" class="btn block" data-ms-act-point disabled><i class="ph ph-note-pencil" aria-hidden="true"></i>디렉션 적기</button>' +
    '<p class="ms-act-note">글로 저장돼서 곡의 레슨 디렉션 목록과 부르면서 보기에 나와요.</p></div>' +
    '<div class="ms-pick-act"><button type="button" class="btn secondary block" data-ms-act-fix disabled><i class="ph ph-music-notes-simple" aria-hidden="true"></i>음표 고치기 (내 버전)</button>' +
    '<p class="ms-act-note" data-ms-act-fix-note>' + WHY + '</p></div>' +
    (bulk ? '<div class="ms-pick-act" data-ms-act-ink-row hidden><button type="button" class="ms-act-small" data-ms-act-ink><i class="ph ph-text-aa" aria-hidden="true"></i>필기를 글로 바꿔 디렉션으로</button>' +
      '<p class="ms-act-note">필기를 디렉션으로 가져오기를 열어요: 이 쪽 필기를 읽고, 보내기 전에 한 번 물어봐요.</p></div>' : '') +
    '</div></div>';
  return VZ.sheet({title:PICK_TITLE, label:PICK_TITLE, body, onMount:(el, close) => {
    el.classList.add('ms-pick-sheet');
    let sel = null; // {from, to} as numbers
    const q = s => el.querySelector(s), picked = q('[data-ms-picked]'), pointBtn = q('[data-ms-act-point]'), fixBtn = q('[data-ms-act-fix]'), fixNote = q('[data-ms-act-fix-note]');
    const input = q('[data-ms-find-no]'), msg = q('[data-ms-find-msg]'), inkRow = q('[data-ms-act-ink-row]');
    const inRange = no => sel && Number(no) >= sel.from && Number(no) <= sel.to;
    const paint = () => {
      el.querySelectorAll('[data-ms-pick]').forEach(b => { const on = inRange(b.dataset.msPick); b.classList.toggle('is-picked', !!on); b.setAttribute('aria-pressed', String(!!on)); });
      picked.textContent = sel ? rangeText(sel.from, sel.to) : '마디를 골라 주세요.'; picked.classList.toggle('is-on', !!sel);
      pointBtn.disabled = !sel;
      const first = sel ? String(sel.from) : '', can = !!sel && known.has(first);
      fixBtn.disabled = !can;
      fixBtn.innerHTML = '<i class="ph ph-music-notes-simple" aria-hidden="true"></i>음표 고치기 (내 버전)' + (sel && can && sel.to !== sel.from ? ' · ' + first + '마디' : '');
      fixNote.textContent = !sel || can ? WHY : !known.size ? '이 악보는 아직 음표로 변환되지 않아서 음표는 고칠 수 없어요.' : first + '마디는 변환된 음표에 없어서 고칠 수 없어요.';
      fixNote.classList.toggle('is-why-not', !!sel && !can);
      if (inkRow) inkRow.hidden = !(sel && list.some(no => inked.has(no) && inRange(no)));
    };
    el.querySelectorAll('[data-ms-pick]').forEach(b => b.onclick = () => {
      const n = Number(b.dataset.msPick); msg.textContent = '';
      sel = sel && sel.from === sel.to && n !== sel.from ? {from:Math.min(sel.from, n), to:Math.max(sel.from, n)} : {from:n, to:n};
      paint();
    });
    const find = () => {
      const m = String(input.value || '').trim().match(/^(\d{1,4})(?:\s*[-–~]\s*(\d{1,4}))?$/);
      if (!m) { msg.textContent = '마디 번호를 적어 주세요 (예: 12 또는 52-54).'; input.focus(); return; }
      const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
      if (!(a >= 1 && b >= 1)) { msg.textContent = '마디 번호는 1부터예요.'; input.select(); return; }
      msg.textContent = ''; sel = {from:Math.min(a, b), to:Math.max(a, b)}; paint();
    };
    input.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); find(); } };
    q('[data-ms-find-go]').onclick = find;
    pointBtn.onclick = () => { if (!sel) return; const r = sel; close(); VZ.scorePoints?.editor(song.id, {from:r.from, to:r.to !== r.from ? r.to : '', scoreId}); };
    fixBtn.onclick = () => { if (fixBtn.disabled) return; const no = String(sel.from), crop = inked.has(no) ? ink(no) || '' : ''; close(); VZ.myScore.open(song, {scoreId, no, ink:crop, side}); };
    q('[data-ms-act-ink]')?.addEventListener('click', () => { close(); bulk(); });
    if (!VZ.scorePoints?.editor) pointBtn.hidden = true;
    paint();
  }});
}

/* ---------- for the score viewer (app/score-measures.js) and others ---------- */
VZ.myScore = {
  find, pick,
  /** Opens the editor of measure `no` of the song's converted score (`scoreId`, else the song's usual one). */
  async open(songArg, {scoreId = '', no, ink = '', side = false, onDone} = {}) {
    const song = songOf(songArg?.id || songArg) || songArg;
    if (!song?.id) return null;
    let d;
    try { d = await find(song, scoreId); } catch (e) { VZ.toast('변환된 악보를 읽지 못했어요: ' + (e?.message || e), 'error'); return null; }
    if (d.state !== 'ready') { VZ.toast(d.state === 'offline' ? '로그인하고 클라우드에 올라간 악보에서 고칠 수 있어요.' : '이 악보는 아직 음표로 변환되지 않았어요.', 'error'); return null; }
    return openEditor(songOf(song.id) || song, d, String(no), {ink, side, onDone:onDone || (() => VZ.softRender?.())});
  },
  /** The measure numbers of a converted score (Set), or null when it cannot be read. */
  async measures(songArg, scoreId) {
    const song = songOf(songArg?.id || songArg) || songArg;
    try { const d = await find(song, scoreId); return d.state === 'ready' ? new Set(d.part.measures.map(m => String(m.no))) : null; } catch { return null; }
  }
};
})();
