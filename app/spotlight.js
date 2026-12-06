/* 길잡이 스포트라이트 (처음 안내 · 앱 사용법, 2026-12-05): dim the page, light ONE thing to press and say one short line.
 *
 *   VZ.spotlight.show({target, text, root, onClose}) → {close(), el}
 *     target   a CSS selector or an element. A selector is looked for again until it appears (a screen that is still
 *              being drawn), for a few seconds; then the line is shown alone in the middle.
 *     root     optional shadow host (e.g. the 오늘 home): the selector is looked for inside its shadowRoot.
 *     text     the one line in the bubble.
 *     onClose  called once, however it closes (✕, a tap on the dim, Escape, a tap on the lit thing, close()).
 *
 * The lit rectangle is the target's getBoundingClientRect(), measured again on scroll (any scroller), resize, the iOS
 * visual viewport and the target's own size changes. The dim is four plain boxes around the hole, so the lit thing
 * itself stays tappable (and the tap closes the spotlight after it has gone through). The bubble sits under the hole,
 * or above it when there is no room, and never leaves the screen from 320 to 430 px wide (16 px gutters).
 * It writes nothing: no record, no localStorage, no cloud. One spotlight at a time: a new one closes the old one. */
(() => {
'use strict';
const VZ = window.VZ || (window.VZ = {});
const GUTTER = 12, GAP = 10, PAD = 6, WAIT_MS = 4000;
const CSS = `
.vz-spot{position:fixed;inset:0;z-index:75;pointer-events:none;font-family:-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Pretendard",system-ui,sans-serif}
.vz-spot-dim{position:fixed;background:rgba(20,16,40,.58);pointer-events:auto;touch-action:none}
.vz-spot-ring{position:fixed;border-radius:14px;box-shadow:0 0 0 3px #C9AEFB,0 0 0 7px rgba(122,50,245,.35);pointer-events:none;transition:top .12s,left .12s,width .12s,height .12s}
.vz-spot-ring[hidden]{display:none}
.vz-spot-bubble{position:fixed;box-sizing:border-box;max-width:calc(100vw - 24px);width:max-content;min-width:180px;padding:12px 40px 12px 14px;border-radius:16px;background:#fff;color:#1e1b2e;box-shadow:0 10px 30px rgba(20,16,40,.28);pointer-events:auto;font-size:15px;line-height:1.45;font-weight:600;letter-spacing:-.01em;word-break:keep-all;overflow-wrap:anywhere}
.vz-spot-bubble p{margin:0}
.vz-spot-close{position:absolute;top:4px;right:4px;width:36px;height:36px;display:grid;place-items:center;border:0;border-radius:50%;background:none;color:#5B1FC2;font-size:20px;line-height:1;cursor:pointer}
.vz-spot-close:focus-visible{outline:2px solid #7A32F5;outline-offset:1px}
@media (prefers-reduced-motion:reduce){.vz-spot-ring{transition:none}}
`;
let current = null;

function ensureStyle() {
  if (document.getElementById('vz-spot-style')) return;
  const style = document.createElement('style'); style.id = 'vz-spot-style'; style.textContent = CSS;
  document.head.append(style);
}
/** The element for a target: an element as it is, a selector inside root's shadow root (or root itself, or the page). */
function find(target, root) {
  if (target && typeof target === 'object' && target.nodeType === 1) return target.isConnected ? target : null;
  if (typeof target !== 'string' || !target) return null;
  try {
    const scope = root?.shadowRoot || (root && root.nodeType === 1 ? root : null) || document;
    return scope.querySelector(target);
  } catch { return null; }
}
const visible = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };

function show({target, text = '', root = null, onClose} = {}) {
  current?.close();
  ensureStyle();
  const layer = document.createElement('div');
  layer.className = 'vz-spot'; layer.dataset.spotlight = '';
  const dims = ['top', 'right', 'bottom', 'left'].map(side => { const d = document.createElement('div'); d.className = 'vz-spot-dim'; d.dataset.spotDim = side; return d; });
  const ring = document.createElement('div'); ring.className = 'vz-spot-ring'; ring.dataset.spotRing = '';
  const bubble = document.createElement('div'); bubble.className = 'vz-spot-bubble'; bubble.dataset.spotBubble = '';
  bubble.setAttribute('role', 'dialog'); bubble.setAttribute('aria-label', '길잡이');
  const line = document.createElement('p'); line.textContent = String(text || ''); line.setAttribute('role', 'status');
  const x = document.createElement('button'); x.type = 'button'; x.className = 'vz-spot-close'; x.dataset.spotClose = ''; x.setAttribute('aria-label', '길잡이 닫기'); x.textContent = '✕';
  bubble.append(line, x);
  layer.append(...dims, ring, bubble);
  document.body.append(layer);

  let el = null, closed = false, raf = 0, timer = 0, observer = null;
  const started = Date.now();
  const place = () => {
    raf = 0; if (closed) return;
    const W = window.innerWidth, H = window.innerHeight;
    if (el && !el.isConnected) el = null;
    if (!el) { const found = find(target, root); if (found && visible(found)) el = found; if (el) { observer?.observe(el); if (!seen(el)) el.scrollIntoView?.({block:'center', inline:'nearest'}); } }
    let hole = null;
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) hole = {top:Math.max(0, r.top - PAD), left:Math.max(0, r.left - PAD), right:Math.min(W, r.right + PAD), bottom:Math.min(H, r.bottom + PAD)};
    }
    const box = (d, t, l, w, h) => Object.assign(d.style, {top:t + 'px', left:l + 'px', width:Math.max(0, w) + 'px', height:Math.max(0, h) + 'px'});
    if (hole) {
      box(dims[0], 0, 0, W, hole.top);
      box(dims[2], hole.bottom, 0, W, H - hole.bottom);
      box(dims[3], hole.top, 0, hole.left, hole.bottom - hole.top);
      box(dims[1], hole.top, hole.right, W - hole.right, hole.bottom - hole.top);
      ring.hidden = false; box(ring, hole.top, hole.left, hole.right - hole.left, hole.bottom - hole.top);
    } else {
      box(dims[0], 0, 0, W, H); for (const d of dims.slice(1)) box(d, 0, 0, 0, 0);
      ring.hidden = true;
    }
    // The bubble: as wide as its words allow, inside the screen; under the hole, else above it, else in the middle.
    bubble.style.maxWidth = Math.max(160, Math.min(360, W - GUTTER * 2)) + 'px';
    const b = bubble.getBoundingClientRect(), bw = b.width, bh = b.height;
    let top, left;
    if (hole) {
      const centre = (hole.left + hole.right) / 2;
      left = centre - bw / 2;
      if (hole.bottom + GAP + bh <= H - GUTTER) top = hole.bottom + GAP;
      else if (hole.top - GAP - bh >= GUTTER) top = hole.top - GAP - bh;
      else top = Math.max(GUTTER, Math.min(H - GUTTER - bh, H / 2 - bh / 2));
    } else { left = W / 2 - bw / 2; top = H / 2 - bh / 2; }
    left = Math.max(GUTTER, Math.min(W - GUTTER - bw, left));
    top = Math.max(GUTTER, Math.min(H - GUTTER - bh, top));
    bubble.style.left = Math.round(left) + 'px'; bubble.style.top = Math.round(top) + 'px';
    layer.dataset.found = String(!!hole);
    // Still being drawn: look again for a few seconds.
    if (!el && Date.now() - started < WAIT_MS) timer = setTimeout(schedule, 120);
  };
  const seen = node => { const r = node.getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth; };
  const schedule = () => { if (!raf && !closed) raf = requestAnimationFrame(place); };
  observer = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null;
  const vv = window.visualViewport;
  const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
  // A tap on the lit thing goes through to it; the spotlight closes right after (its job is done).
  const onTap = e => { if (!el) return; const path = e.composedPath?.() || []; if (path.includes(el)) setTimeout(close, 0); };
  function close() {
    if (closed) return; closed = true;
    cancelAnimationFrame(raf); clearTimeout(timer); observer?.disconnect();
    window.removeEventListener('scroll', schedule, true); window.removeEventListener('resize', schedule);
    vv?.removeEventListener('resize', schedule); vv?.removeEventListener('scroll', schedule);
    document.removeEventListener('keydown', onKey, true); document.removeEventListener('click', onTap, true);
    layer.remove();
    if (current === api) current = null;
    try { onClose?.(); } catch (error) { console.error(error); }
  }
  window.addEventListener('scroll', schedule, true); window.addEventListener('resize', schedule);
  vv?.addEventListener('resize', schedule); vv?.addEventListener('scroll', schedule);
  document.addEventListener('keydown', onKey, true); document.addEventListener('click', onTap, true);
  for (const d of dims) d.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); close(); });
  x.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); close(); });
  const api = {close, el:layer, get target() { return el; }};
  current = api;
  place();
  x.focus({preventScroll:true});
  return api;
}
VZ.spotlight = {show, close:() => current?.close(), get open() { return !!current; }};
})();
