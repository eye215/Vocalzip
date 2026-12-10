/* 마디 위치 보기 · 표시한 마디 (악보 뷰어 ⋯ 메뉴). The measure numbers come from the score's conversion
 * (.mxl, app/score-omr.js) through app/score-measure-model.js each time the viewer opens: nothing is saved, so a new
 * conversion simply replaces them. Both items appear only when the conversion's pages are the PDF's pages one to one.
 * - 마디 위치 보기: light numbered boxes under the handwriting (not interactive, scale with the page, never in 무대용
 *   보기 or an exported PDF). The boxes are laid onto the staff lines seen in the rendered page when those can be
 *   found, otherwise drawn where the file says with a little room around. On/off is kept on this device.
 * - 표시한 마디: what is on the score (표기, 스티커 메모, 형광펜, 펜 필기) by page and measure; a row goes to its place.
 * - 마디와 MR 맞추기 (app/score-sync.js) hangs on the same conversion: its menu items, the measure that sounds now
 *   (drawn in this layer), ▶ on the list rows and the press-and-hold menu of a measure box.
 * - 표기의 기능 (app/score-mark-model.js): a 시작점 · 반복 · 컷 mark is listed over the measures its function uses, and
 *   every time the marks are read they are handed to the sync, which gives them their actions.
 * - 마디 골라서 지적·음표 고치기 (app/my-score.js): one quiet ⋯ menu item, only for a converted score. It opens "어느 마디요?"
 *   with the measures of the page shown (✏️ on those with pen writing), a range by a second tap and 마디 번호로 찾기; then
 *   지적 적기 (the 지적 추가 form, from/to filled in), 음표 고치기 (내 버전) (with a crop of the pen writing for reference)
 *   or 필기를 글로 바꿔 지적으로 (the ⋯ menu's own 필기를 지적으로 가져오기, which asks before sending). Nothing is shown on
 *   the score itself (owner, on a real iPhone: per-measure chips over lesson ink were noise); the writing is never changed.
 * - 마디 선택 (a way of placing 표기, app/score-ink.js): while such a marker is in hand the boxes show lightly even
 *   with 마디 위치 보기 off (peek), and the viewer asks which measure lies under a point and what the mark draws.
 *   window.VzipScoreMeasuresUI.mount(viewer) → {load, shown, changed, ready, peek, measureAt, measuresIn, measuresOn, marks, pieces, count, destroy}
 *   — called by app/score-ink.js */
(() => {
'use strict';
const VZ = window.VZ, M = window.VzipScoreMeasures, K = window.VzipScoreMarks || null;
if (!VZ || !M) return;
const esc = VZ.esc, NS = 'http://www.w3.org/2000/svg', ACCENT = '#7a32f5';
const NOTE = '자동 인식 기준이라 어긋날 수 있어요.';
const node = (tag, attrs = {}) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };

/* One conversion per score; a new one has a new job id / finish time, so it is read again. */
const kept = new Map();
async function conversion(score) {
  const R2 = window.VzipR2, R = window.VzipScoreRange;
  if (!R2?.omr || !R2.enabled?.() || !R?.unzip) return null;
  const job = await R2.omr.status(score.id);
  if (!job || job.status !== 'done' || !job.resultKey) return null;
  const stamp = [job.id, job.finished, job.resultKey, job.resultSize].join(':'), old = kept.get(score.id);
  if (old?.stamp === stamp) return old.layout;
  const res = await fetch(await R2.url(job.resultKey), {cache:'no-store'});
  if (!res.ok) throw Error('변환된 악보를 받지 못했어요 (' + res.status + ').');
  const xml = await R.unzip(await res.arrayBuffer()), layout = M.read(xml);
  // The MusicXML text stays with it for 자동으로 맞추기 (app/score-sync.js reads its notes).
  kept.set(score.id, {stamp, layout, xml});
  for (const id of [...kept.keys()].slice(0, Math.max(0, kept.size - 6))) kept.delete(id);
  return layout;
}

function mount(v) {
  const {el, box, canvas, stage, score, owner, storage} = v;
  const key = 'vzip_score_measures_v1:' + owner;
  let peeking = false; // 마디 선택 is placing: the boxes show without 마디 위치 보기
  let alive = true, layout = null, shownPage = 0, timer = 0, lookTimer = 0, flashTimer = 0, flashed = null, sheet = null, generation = 0;
  let prefs = {on:false, noted:false};
  try { const p = JSON.parse(storage.getItem(key) || 'null'); if (p && typeof p === 'object') prefs = {on:p.on === true, noted:p.noted === true}; } catch {}
  const remember = () => { try { storage.setItem(key, JSON.stringify(prefs)); } catch {} };
  const aspects = new Map(), plain = new Map(), seen = new Map(); // page → aspect, geometry from the file, geometry on the seen staves
  const layer = node('svg', {'data-ink-measures':'', 'aria-hidden':'true'});
  layer.setAttribute('hidden', ''); canvas.after(layer);
  let toggle = null, list = null, sync = null;
  let fix = null, fixKnown; // 마디 골라서 지적·음표 고치기: the menu item, and the converted measure numbers (Set) once read
  const FIX = '마디 골라서 디렉션·음표 고치기';

  /** Geometry of a page: on the staves seen in its picture when it was shown, else from the file. */
  const geometry = n => {
    if (!layout) return null;
    if (seen.has(n)) return seen.get(n);
    if (!plain.has(n) && aspects.has(n)) plain.set(n, M.page(layout, n, aspects.get(n)));
    return plain.get(n) || null;
  };
  /** A rendered page as pixels, at most 1000 wide (enough to tell staff lines apart, cheap to scan). */
  function pixels(source) {
    if (!(source.width > 160 && source.height > 160)) return null;
    const k = Math.min(1, 1000 / source.width), small = document.createElement('canvas');
    small.width = Math.round(source.width * k); small.height = Math.round(source.height * k);
    const ctx = small.getContext('2d', {willReadFrequently:true});
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, small.width, small.height); ctx.drawImage(source, 0, 0, small.width, small.height);
    const data = ctx.getImageData(0, 0, small.width, small.height); small.width = small.height = 0;
    return data;
  }
  /** Reads the staves of page n once from a picture of it (the viewer's page, or the 맞추기 screen's), and lays its
   * measures onto them. */
  function see(n, source, aspect) {
    if (!layout || !n || seen.has(n)) return;
    aspects.set(n, aspect); plain.delete(n);
    const base = geometry(n); if (!base) return;
    let out = base;
    try { const image = pixels(source); if (image) out = M.snap(base, M.findStaves(image)); } catch {}
    seen.set(n, out);
  }
  function look(n) { if (n === v.page() && n === shownPage) see(n, canvas, v.aspect()); }
  /** Room drawn around a system's staff lines: little on staves that were seen, more when placed from the file alone. */
  const room = pg => pg.staff * (pg.snapped ? .25 : .6);
  /** The measure box under a point of the screen on the page now shown, or null. */
  function boxAt(x, y) {
    const n = v.page(), pg = shownPage === n ? geometry(n) : null, r = box.getBoundingClientRect();
    if (!pg || !(r.width > 0 && r.height > 0)) return null;
    const fx = (x - r.left) / r.width, fy = (y - r.top) / r.height, pad = room(pg);
    for (const sys of pg.systems) if (fy >= sys.top - pad && fy <= sys.bottom + pad) for (const m of sys.measures) if (fx >= m.x0 && fx < m.x1) return {page:n, index:m.index};
    return null;
  }
  /** Brings a measure of the page now shown into view when its line is not fully on screen. */
  function show(index) {
    const pg = shownPage === v.page() ? geometry(shownPage) : null, sys = pg?.systems.find(s => s.measures.some(m => m.index === index));
    if (!sys) return;
    const pad = room(pg) + .02, top = box.offsetTop + (sys.top - pad) * box.clientHeight, bottom = box.offsetTop + (sys.bottom + pad) * box.clientHeight;
    if (top >= stage.scrollTop && bottom <= stage.scrollTop + stage.clientHeight) return;
    stage.scrollTo({top:Math.max(0, top - stage.clientHeight * .25), behavior:'smooth'});
  }
  /** A mark is named after its preset; one made on another device with a preset this device lacks, after its function. */
  const markName = (id, s) => (v.markers() || []).find(m => m.id === id)?.name || window.VzipScoreInkSettings?.MARKERS?.find(m => m.id === id)?.name || K?.ROLE_NAMES[K.roleOf(s)] || '';
  /** Page sizes of every page that carries something, so those pages can be read without being shown. */
  async function sizes(rows) {
    for (const n of new Set(rows.map(s => s.page))) if (!aspects.has(n) && Number.isInteger(n) && n >= 1 && n <= v.pages()) { try { aspects.set(n, await v.pageAspect(n)); } catch {} if (!alive) return; }
  }
  const summarize = (rows, name = markName) => M.summary(geometry, rows, {markName:name, ...(K ? {roleOf:K.roleOf, spanOf:(pg, s, role) => K.span(pg, s, role, layout?.measures), fixedOf:(pg, s) => K.fixed(pg, s, layout?.measures)} : {})});

  function paintLayer() {
    const n = v.page(), pg = shownPage === n ? geometry(n) : null, aspect = v.aspect(), H = 1000 * aspect;
    layer.replaceChildren();
    const picking = !!sync?.picking?.(), boxes = (prefs.on || peeking || picking) && !!pg, flash = flashed?.page === n && pg ? flashed : null, live = pg ? sync?.now(n) ?? null : null;
    layer.toggleAttribute('hidden', !boxes && !flash && live === null);
    layer.dataset.on = String(boxes); layer.dataset.snapped = String(!!pg?.snapped); layer.dataset.peek = String(boxes && !prefs.on); layer.dataset.picking = String(picking);
    if (!boxes && !flash && live === null) return;
    layer.setAttribute('viewBox', '0 0 1000 ' + H);
    // Seen staff lines: one staff space around. From the file alone: more room, as the place is less exact.
    const pad = room(pg), size = Math.max(24, Math.min(34, pg.staff * H * .9));
    pg.systems.forEach((sys, si) => {
      const y = Math.max(0, sys.top - pad) * H, h = Math.min(1, sys.bottom + pad) * H - y;
      sys.measures.forEach((m, mi) => {
        const x = m.x0 * 1000, w = Math.max(0, m.x1 - m.x0) * 1000, hit = flash?.measures.includes(m.index);
        if (boxes) {
          layer.append(node('rect', {class:'score-measure-box', 'data-measure':m.index, 'data-number':m.number, 'data-system':si, x:x.toFixed(2), y:y.toFixed(2), width:w.toFixed(2), height:h.toFixed(2), rx:6, 'data-tone':(m.index % 2) ? 'b' : 'a'}));
          const label = node('text', {class:'score-measure-number', x:(x + 8).toFixed(2), y:Math.max(size, y - size * .3).toFixed(2), 'font-size':size.toFixed(1)});
          label.textContent = m.last ? m.number + '–' + m.last : m.number; layer.append(label);
        }
        // 구간 반복 being chosen (app/score-sync.js): the first and last measure and the ones between, in purple.
        const pk = picking ? sync.picked(m.index) : '';
        if (pk) layer.append(node('rect', {class:'score-measure-pick', 'data-pick':pk, 'data-number':m.number, x:x.toFixed(2), y:y.toFixed(2), width:w.toFixed(2), height:h.toFixed(2), rx:6}));
        if (hit) layer.append(node('rect', {class:'score-measure-flash', 'data-flash':m.index, x:x.toFixed(2), y:y.toFixed(2), width:w.toFixed(2), height:h.toFixed(2), rx:6}));
        // 재생 위치 따라가기: the measure sounding now, lightly.
        if (m.index === live) layer.append(node('rect', {class:'score-measure-now', 'data-now':m.index, 'data-number':m.number, x:x.toFixed(2), y:y.toFixed(2), width:w.toFixed(2), height:h.toFixed(2), rx:6}));
      });
    });
  }
  function syncMenu(count) {
    const ok = !!layout;
    if (!ok) { toggle?.remove(); list?.remove(); toggle = list = null; sync?.menu(null); return; }
    const actions = el.querySelector('.score-ink-actions'); if (!actions) return;
    if (!toggle) {
      const make = (name, icon) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'icon-btn'; b.setAttribute('data-ink-' + name, ''); b.innerHTML = '<i class="ph ph-' + icon + '" aria-hidden="true"></i><span class="score-ink-menu-label"></span>'; return b; };
      toggle = make('measure-boxes', 'columns'); list = make('measure-list', 'list-numbers');
      toggle.onclick = () => setOn(!prefs.on); list.onclick = openList;
      actions.append(toggle, list);
      if (fix) actions.append(fix); // 음표 고치기 stays after these two
    }
    const label = (b, t) => { b.setAttribute('aria-label', t); b.title = t; b.querySelector('.score-ink-menu-label').textContent = t; };
    label(toggle, '마디 위치 보기'); toggle.setAttribute('aria-pressed', String(prefs.on));
    if (count !== undefined) list.dataset.count = String(count);
    label(list, '표시한 마디' + (Number(list.dataset.count) > 0 ? ' ' + list.dataset.count : ''));
    sync?.menu(actions);
  }
  /** 마디 골라서 지적·음표 고치기 in the ⋯ menu: for a converted score — with measure boxes, or converted notes without
   * them (then the picker has only 마디 번호로 찾기). Never removed while the viewer is open. */
  function syncFix() {
    if (fix || !alive || !window.VZ?.myScore || !v.songId) return;
    const actions = el.querySelector('.score-ink-actions'); if (!actions) return;
    const b = fix = document.createElement('button'); b.type = 'button'; b.className = 'icon-btn'; b.setAttribute('data-ink-myscore-fix', ''); b.hidden = true;
    b.innerHTML = '<i class="ph ph-hand-pointing" aria-hidden="true"></i><span class="score-ink-menu-label">' + FIX + '</span>';
    b.setAttribute('aria-label', FIX); b.title = FIX; b.onclick = openFix;
    actions.append(b);
    if (layout) b.hidden = false;
    Promise.resolve(window.VZ.myScore.measures(v.songId, score.id)).then(known => {
      if (!alive || fix !== b) return;
      fixKnown = known || new Set(); if (known?.size) b.hidden = false;
    }).catch(() => {});
  }
  function setOn(next) {
    prefs.on = !!next;
    if (prefs.on && !prefs.noted) { prefs.noted = true; VZ.toast(NOTE); }
    remember(); look(v.page()); syncMenu(); paintLayer();
  }
  /** Pen writing (not 표기, glyphs or memo writing) of the page shown, by measure number: Map(no → strokes). */
  function penByMeasure(n) {
    const pg = layout && shownPage === n ? geometry(n) : null, out = new Map();
    if (!pg?.systems?.length) return out;
    for (const s of v.rows()) {
      if (!s || s.page !== n || s.tool !== 'pen' || s.mark !== undefined || s.glyph !== undefined || s.note) continue;
      const b = M.strokeBox(s); if (!b) continue;
      for (const h of M.measuresIn(pg, b)) { const no = String(h.number); (out.get(no) || out.set(no, []).get(no)).push(s); }
    }
    return out;
  }
  /** The printed number of a measure box of the page shown ('' when unknown). */
  function numberOf(hit) {
    for (const sys of geometry(hit.page)?.systems || []) for (const m of sys.measures) if (m.index === hit.index) return String(m.number);
    return '';
  }
  /** 이 마디 음표 고치기 (내 버전) for a measure box, when the converted notes have that number (else null). */
  function fixFor(hit) {
    const no = hit ? numberOf(hit) : '';
    if (!no || !fixKnown?.has(no) || !window.VZ?.myScore) return null;
    return {no, run:() => {
      let ink = '';
      try { const pens = penByMeasure(v.page()); ink = pens.has(no) && v.crop ? v.crop(pens.get(no), v.aspect()) : ''; } catch { ink = ''; }
      window.VZ.myScore.open(v.songId, {scoreId:score.id, no, ink, side:innerWidth >= 900});
    }};
  }
  /** The measure menu without the MR sync's: a measure box (지적 추가 · 음표 고치기), or no box under the finger —
   * then the number is typed (지적 추가) or picked (마디 고르기…). */
  async function quickMenu(x, y, hit) {
    try { await v.outside?.(); } catch {}
    if (!alive) return;
    const no = hit ? numberOf(hit) : '', fix = hit ? fixFor(hit) : null, P = window.VZ?.scorePoints;
    const title = no ? no + '마디' : '마디', choice = (name, icon, text) => '<button type="button" class="vz-choice" data-hold-' + name + '><i class="ph ph-' + icon + '" aria-hidden="true"></i> ' + text + '</button>';
    const body = '<p class="score-sync-menu-title">' + esc(title) + '</p>' + (no
      ? '<div class="vz-choice-list">' + (P?.editor ? choice('point', 'plus', '이 마디에 디렉션 추가') : '') + (fix ? choice('fix', 'music-notes-simple', '이 마디 음표 고치기 (내 버전)') : '') + '</div>'
      : '<p class="small muted score-sync-menu-text" data-hold-why>' + (layout ? '여기는 마디 밖이에요. 번호를 직접 적거나 마디를 골라 주세요.' : '이 악보는 마디 위치를 아직 몰라서 번호를 직접 적어요.') + '</p>' +
        '<div class="vz-choice-list">' + (P?.editor ? choice('point', 'plus', '디렉션 추가 (마디 번호 직접 입력)') : '') + (window.VZ?.myScore ? choice('pick', 'hand-pointing', '마디 고르기…') : '') + '</div>');
    const n = Number(no);
    VZ.menu({title, label:title + ' 메뉴', anchor:{getBoundingClientRect:() => ({left:x, right:x, top:y, bottom:y, width:0, height:0})}, body, onMount:(host, close) => {
      host.classList.add('score-sync-menu');
      const on = (what, fn) => { const b = host.querySelector('[data-hold-' + what + ']'); if (b) b.onclick = () => { close(); fn(); }; };
      on('point', () => P.editor(v.songId, {from:no && Number.isFinite(n) ? n : '', to:'', scoreId:score.id}));
      on('fix', () => fix.run()); on('pick', () => openFix());
    }});
  }
  /** 어느 마디요?: the measures of the page shown (✏️ where there is pen writing), or by number. */
  async function openFix() {
    if (!alive || !window.VZ?.myScore) return;
    try { await v.outside?.(); } catch {}
    if (!alive) return;
    const n = v.page();
    let here = [], pens = new Map();
    if (layout) try {
      look(n);
      const pg = shownPage === n ? geometry(n) : null;
      here = [...new Set((pg?.systems || []).flatMap(sys => sys.measures.map(m => String(m.number))))];
      pens = penByMeasure(n);
    } catch { here = []; pens = new Map(); }
    window.VZ.myScore.pick(v.songId, {scoreId:score.id, page:n, here, known:fixKnown, inked:new Set(pens.keys()),
      ink:no => { try { return pens.has(no) && v.crop ? v.crop(pens.get(no), v.aspect()) : ''; } catch { return ''; } },
      side:innerWidth >= 900,
      bulk:el.querySelector('[data-ink-bulk-points]') ? () => el.querySelector('[data-ink-bulk-points]')?.click() : null});
  }
  async function count() {
    if (!layout || !alive) return;
    try {
      const mine = ++generation, rows = v.rows();
      await sizes(rows); if (!alive || mine !== generation || !layout) return;
      const data = summarize(rows);
      syncMenu(data.measures); sync?.marked?.(data.items);
    } catch {}
  }
  /** Shows the measures of a list row: goes to the page, brings them into view and marks them for a moment. */
  async function reveal(item) {
    try { if (!alive || !await v.go(item.page) || !alive) return; } catch { return; }
    look(item.page);
    const pg = geometry(item.page), hits = (pg?.systems || []).flatMap(s => s.measures.filter(m => item.measures.includes(m.index)).map(m => ({m, s})));
    if (!hits.length) return;
    const top = Math.min(...hits.map(h => h.s.top)), left = Math.min(...hits.map(h => h.m.x0));
    stage.scrollTo({top:Math.max(0, box.offsetTop + top * box.clientHeight - stage.clientHeight * .3), left:stage.scrollWidth - stage.clientWidth > 8 ? Math.max(0, box.offsetLeft + left * box.clientWidth - 24) : stage.scrollLeft});
    clearTimeout(flashTimer); flashed = {page:item.page, measures:item.measures}; paintLayer();
    flashTimer = setTimeout(() => { flashed = null; if (alive) paintLayer(); }, 2200);
  }
  async function openList() {
    if (!layout || !alive || sheet) return;
    let data;
    try {
      await v.outside(); if (!alive) return;
      const rows = v.rows(); await sizes(rows); if (!alive || !layout || sheet) return;
      data = summarize(rows); syncMenu(data.measures); sync?.marked?.(data.items);
    } catch { VZ.toast('표시한 마디를 불러오지 못했어요. 다시 시도해 주세요.', 'error'); return; }
    const pages = [...new Set(data.items.map(i => i.page))];
    // With the MR matched to the measures (app/score-sync.js) a row also gets ▶ 이 마디 반복; without it one line says so.
    const extra = data.items.length ? sync?.list(data.items) || null : null;
    const row = (it, i) => '<button type="button" class="score-measure-row" data-measure-row="' + i + '" data-kind="' + it.kind + '"><span class="score-measure-where">' + esc(it.where) + '</span>' +
      '<span class="score-measure-what"><strong>' + esc(it.label) + (it.count > 1 ? ' ' + it.count + '개' : '') + '</strong>' + (it.detail ? '<small>' + esc(it.detail) + '</small>' : '') + '</span>' + (extra?.rows ? '' : '<i class="ph ph-caret-right" aria-hidden="true"></i>') + '</button>';
    const body = '<div class="score-measure-list" data-measure-list><p class="score-measure-note"><i class="ph ph-info" aria-hidden="true"></i><span>변환된 악보의 마디 번호로 모았어요. ' + NOTE + '</span></p>' + (extra?.head || '') +
      (data.items.length ? pages.map(n => '<section aria-label="' + n + '쪽"><h3>' + n + '쪽</h3><div class="score-measure-rows">' + data.items.map((it, i) => it.page !== n ? '' :
        extra?.rows ? '<div class="score-measure-line">' + row(it, i) + extra.rows[i] + '</div>' : row(it, i)).join('') + '</div></section>').join('')
        : '<p class="score-measure-empty" data-measure-empty>아직 표시한 마디가 없어요.<br>악보에 표기·형광펜·메모를 남기면 마디 번호로 여기에 모여요.</p>') + '</div>';
    sheet = VZ.sheet({title:'표시한 마디', body, onClose:() => { sheet = null; }, onMount:(host, close) => {
      host.classList.add('score-measure-sheet');
      host.querySelectorAll('[data-measure-row]').forEach(b => b.onclick = () => { const item = data.items[Number(b.dataset.measureRow)]; close(); reveal(item); });
      extra?.wire(host, close);
    }});
  }

  try { sync = window.VzipScoreSync?.attach({v, layout:() => layout, geometry, see, reveal, repaint:paintLayer, show, boxAt, boxes:() => prefs.on && !!layout, menu:() => syncMenu(), fix:fixFor, xml:() => layout ? kept.get(score.id)?.xml || null : null}) || null; } catch { sync = null; }
  return {
    /** Reads the conversion once the first page is on screen. Quiet when there is none or it does not fit. */
    async load() {
      let next = null;
      try { next = await conversion(score); } catch { next = null; }
      if (!alive) return;
      try {
        layout = M.fits(next, v.pages()) ? next : null;
        plain.clear(); seen.clear();
        if (layout && shownPage === v.page()) look(shownPage);
        sync?.refresh(); syncMenu(0); paintLayer(); count();
      } catch { layout = null; }
      try { syncFix(); } catch {} // also without measure boxes: it asks app/my-score.js whether there are converted notes
    },
    /** 손으로 꾸욱 / right-click at a screen point (app/score-ink.js): the measure menu there, whatever the tool and with
     * or without 마디 위치 보기 — the MR sync's menu on a measure box, else a small one (지적 추가 · 마디 고르기…). */
    hold(x, y) {
      if (!alive) return false;
      const n = v.page(); let hit = null;
      if (layout && shownPage === n) { try { look(n); hit = boxAt(x, y); } catch { hit = null; } }
      if (hit && sync?.holdMenu?.(hit, x, y)) return true;
      quickMenu(x, y, hit);
      return true;
    },
    /** The viewer drew page n. */
    shown(n) {
      if (!alive) return;
      shownPage = n; clearTimeout(lookTimer);
      // With the boxes on the staves are read before they are drawn; otherwise a moment later, off the page turn.
      try { if (prefs.on || peeking || flashed || sync?.picking?.() || sync?.now(n) != null) look(n); else if (layout) lookTimer = setTimeout(() => { if (alive) try { look(n); } catch {} }, 400); paintLayer(); } catch {}
    },
    // ---- 마디 선택 (app/score-ink.js) ----
    /** Whether this score has measure boxes to place marks on. */
    ready:() => alive && !!layout,
    /** Shows the measure boxes lightly while a marker placed by 마디 선택 is in hand. */
    peek(on) { on = !!on; if (!alive || peeking === on) return; peeking = on; try { if (on) look(v.page()); paintLayer(); } catch {} },
    /** The measure (file index) a point of the page now shown belongs to (page fractions), or null. */
    measureAt(x, y) { const n = v.page(); if (!layout || shownPage !== n) return null; look(n); return M.measureAt(geometry(n), x, y)?.index ?? null; },
    /** Every measure a box {x, y, w, h} (page fractions) of the page now shown overlaps, with its printed numbers
     * (레슨 지적 from handwriting, app/score-ink.js). [] without the conversion. */
    measuresIn(b) { const n = v.page(); if (!layout || shownPage !== n || !b) return []; look(n); return M.measuresIn(geometry(n), b); },
    /** 필기를 지적으로 가져오기 (app/score-ink-points-bulk.js): the measures a box (page fractions) of page n overlaps —
     * any page, not only the one shown. [] without the conversion. */
    async measuresOn(n, b) {
      if (!layout || !alive || !b || !Number.isInteger(n)) return [];
      if (n === v.page() && shownPage === n) look(n);
      else if (!seen.has(n) && !aspects.has(n)) { try { aspects.set(n, await v.pageAspect(n)); } catch { return []; } }
      const pg = alive && layout ? geometry(n) : null;
      return pg ? M.measuresIn(pg, b) : [];
    },
    /** The 악보 표기 among `rows` as the 표시한 마디 list gathers them (items of kind 'mark'); a text symbol's letters
     * follow its name. [] without the conversion. */
    async marks(rows) {
      if (!layout || !alive) return [];
      await sizes(rows); if (!alive || !layout) return [];
      const name = (id, s) => { const n = markName(id, s) || ''; return s?.glyph && !n.includes(s.glyph) ? (n ? n + ' ' : '') + s.glyph : n; };
      return summarize(rows, name).items.filter(i => i.kind === 'mark');
    },
    /** What a mark over the measures a..b (file indexes) of the page now shown draws: one shape per line of music. */
    pieces(preset, a, b) { const n = v.page(); return K && layout && shownPage === n ? K.pieces(geometry(n), preset, a, b, v.aspect()) : []; },
    /** How many measure boxes the conversion has (stored with a mark, so a later conversion is told apart). */
    count:() => layout?.measures || 0,
    /** Handwriting changed (or was repainted): the count follows shortly. */
    changed() { if (!alive || !layout || timer) return; timer = setTimeout(() => { timer = 0; count(); }, 300); },
    destroy() { fix?.remove(); alive = false; clearTimeout(timer); clearTimeout(lookTimer); clearTimeout(flashTimer); try { sheet?.close(); } catch {} try { sync?.destroy(); } catch {} layer.remove(); toggle?.remove(); list?.remove(); }
  };
}
window.VzipScoreMeasuresUI = {mount};
})();
