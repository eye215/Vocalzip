/* 최소 앱 버전 (D4 · T1-10 · FR-X-02): an old app must not send its older-shaped copy of the records over data written
 * by a newer app.
 *
 * A newer app may one day put `appFloor` at the top of the synced payload (vocal_data.payload): the lowest app level
 * that may still upload the records. Shapes read here: a number, or {planner:<level>, at:<ms>} (05 §3.12) — any other
 * numeric field than `at` counts as a level too, so a later area (say `lessons:3`) needs no reader change.
 * This file only READS it. Only 연습 기록 옮기기 마치기 (app/rows-move.js) writes it: appFloor.rows = 2.
 *
 * When this app's CLIENT_LEVEL is below the floor, cloud-sync.js (sync()) stops before it changes anything:
 *  - no payload upload, and the device copy is not rewritten with a merge made by this older merge();
 *  - every local change stays where it already is (localStorage `vocal-zip_mvp_v1`, the account's dirty mark),
 *    and so do drafts (vzip_field_draft_v1:*) and recordings (IndexedDB `recordings`, uploaded as before — a file
 *    upload writes its own vocal_media row, never the payload);
 *  - a banner says the records are kept on this device and asks for a reload. It offers no way to discard anything.
 * After the reload the newer app (level ≥ floor) syncs as usual: merge() unions the kept local changes with the cloud,
 * tombstones included, and uploads.
 *
 * Kill switch (block → warn only: banner, sync as usual), any one of:
 *  - window.VZIP_APP_FLOOR_MODE = 'warn' (account-config.js — a deploy),
 *  - payload.appFloor.mode = 'warn' (written by whoever set the floor — reaches old apps without a deploy),
 *  - this device's localStorage 'vzip_app_floor_mode_v1' = 'warn' (support on one device). */
((root) => {
'use strict';
// Raise by one in the release that first understands data an older app must not upload over (with the floor write).
// 2 (2026-12-06, 앱 기록 줄이기): understands kinds moved to row storage (app/rows.js). 연습 기록 옮기기 마치기 writes
// appFloor.rows = 2, so an older app cannot send its full copy of the moved rows back into the payload.
const CLIENT_LEVEL = 2;
const MODE_KEY = 'vzip_app_floor_mode_v1', SEEN_KEY = 'vzip_app_floor_seen_v1';
const num = v => typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
/** The level a payload asks for (0 when it asks for none or the value is not readable). */
function floorOf(payload) {
  const f = payload && typeof payload === 'object' ? payload.appFloor : undefined;
  if (f == null) return 0;
  if (typeof f !== 'object') { const n = num(f); return Number.isFinite(n) && n > 0 ? n : 0; }
  if (Array.isArray(f)) return 0;
  let level = 0;
  for (const [k, v] of Object.entries(f)) { if (k === 'at' || k === 'mode') continue; const n = num(v); if (Number.isFinite(n) && n > level) level = n; }
  return level;
}
const warnOnly = ({payload, flag, device} = {}) => flag === 'warn' || device === 'warn' || payload?.appFloor?.mode === 'warn';
/** {state:'ok'|'block'|'warn', floor, level}. Only 'block' stops uploads. */
function decide({floor = 0, level = CLIENT_LEVEL, warn = false} = {}) {
  return {floor, level, state:floor > level ? (warn ? 'warn' : 'block') : 'ok'};
}
const safe = fn => { try { return fn(); } catch { return null; } };
/**
 * The decision for a payload just read from the cloud (remembered on this device for the banner), or — payload
 * undefined — for the floor seen last time. `storage` is the account-scoped localStorage.
 */
function check(payload, {storage, flag} = {}) {
  let floor;
  if (payload === undefined) floor = Number(safe(() => storage?.getItem(SEEN_KEY))) || 0;
  else {
    floor = floorOf(payload);
    safe(() => floor ? storage?.setItem(SEEN_KEY, String(floor)) : storage?.removeItem(SEEN_KEY));
  }
  const device = safe(() => storage?.getItem(MODE_KEY));
  return decide({floor, warn:warnOnly({payload, flag, device})});
}

/* ---------- banner (browser only) ---------- */
const TEXT = {
  block:['앱을 새로 고쳐 주세요', '다른 기기에서 더 새로운 VOCAL.zip이 기록을 저장했어요. 이 기기의 앱은 이전 버전이라, 기록이 섞이지 않도록 서버로 보내는 것만 잠시 멈췄어요. 이 기기에서 쓴 기록·임시 저장 글·녹음은 모두 이 기기에 그대로 보관돼요. 새로 고치면 자동으로 합쳐서 저장해요.'],
  warn:['새 버전이 있어요', '다른 기기에서 더 새로운 VOCAL.zip을 쓰고 있어요. 새로 고쳐 주세요. 기록은 지금처럼 저장되고 있어요.']
};
function show(result) {
  if (typeof document === 'undefined' || !document.body) return;
  let el = document.getElementById('vzip-app-floor-banner');
  if (!result || result.state === 'ok') { el?.remove(); return; }
  if (!el) {
    el = document.createElement('div');
    el.id = 'vzip-app-floor-banner'; el.setAttribute('role', 'alert');
    el.style.cssText = 'position:fixed;left:12px;right:12px;top:calc(env(safe-area-inset-top) + 8px);z-index:100000;max-width:560px;margin:0 auto;padding:12px 14px;border-radius:14px;background:#fff6e5;color:#4a3200;border:1px solid #f0c36d;box-shadow:0 6px 24px rgba(0,0,0,.18);font:14px/1.45 system-ui,-apple-system,sans-serif';
    el.innerHTML = '<strong data-app-floor-title style="display:block;margin-bottom:4px"></strong><span data-app-floor-text></span>' +
      '<div style="margin-top:8px"><button type="button" data-app-floor-reload style="font:inherit;font-weight:700;border:0;border-radius:10px;padding:8px 14px;background:#7665bc;color:#fff">새로 고치기</button></div>';
    el.querySelector('[data-app-floor-reload]').onclick = () => location.reload();
    document.body.appendChild(el);
  }
  el.dataset.state = result.state;
  el.querySelector('[data-app-floor-title]').textContent = TEXT[result.state][0];
  el.querySelector('[data-app-floor-text]').textContent = TEXT[result.state][1];
}

const api = {CLIENT_LEVEL, MODE_KEY, SEEN_KEY, floorOf, decide, check, show};
root.VzipAppFloor = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
