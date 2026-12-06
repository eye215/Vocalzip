/* 체험 모드 샌드박스 (docs/planner/12-처음안내-사용법-사양.md, Part C). THE FIRST SCRIPT OF index.html: it must run before
 * anything else reads storage.
 *
 * DESIGN (why an iframe): 체험 모드 is the whole app loaded a second time in a full-screen <iframe> made by app/demo-mode.js,
 * at index.html?vzdemo=1. The person's own app stays loaded underneath, untouched: its in-memory records, its storage
 * and its sync are never swapped, so nothing can be mixed, and leaving = removing the frame. A reload of the page
 * reloads the person's own app (the frame is gone).
 * Inside that frame, before any app script runs, this file replaces every way the app can keep or send something:
 *   localStorage / sessionStorage  → in-memory stores of this frame (the iframe would otherwise share the real ones)
 *   indexedDB                      → every open fails as in a private window (nothing read, nothing created)
 *   caches (Cache Storage)         → none
 *   fetch / XMLHttpRequest         → only GET of this site's own files; everything else is refused
 *   WebSocket, EventSource, sendBeacon, Worker, SharedWorker, BroadcastChannel, Web Locks, service worker,
 *   notifications, window.open     → off or inert stubs
 *   window.supabase                → a stub that cannot connect (the CDN copy cannot replace it)
 *   VZIP_DEVICE_SESSIONS_ENABLED   → false (no account boundary to read), and cloud-sync.js returns at once (VZIP_DEMO)
 *   leaving the page               → links to other pages are blocked; if the frame still starts to unload, the parent
 *                                    removes it before another page can load in it
 * If any step fails, the frame stops loading here and shows a line instead: the app never runs half-sandboxed.
 * The example records are app/demo-data.js; the frame's own behaviour (no saving, blocked screens) is app/demo-mode.js.
 *
 * Anywhere else (the normal app, or ?vzdemo=1 opened directly in a tab) this file does nothing except dropping the
 * vzdemo parameter, so a reload or a shared address always opens the person's own app. */
(() => {
'use strict';
let params;
try { params = new URLSearchParams(location.search); } catch { return; }
if (params.get('vzdemo') !== '1') return;
let framed = false;
try { framed = window.parent !== window && !!window.parent.VZ && window.parent.location.origin === location.origin; } catch { framed = false; }
if (!framed) {
  // Not inside the app's own frame: open the person's own app, never a demo with real storage.
  params.delete('vzdemo');
  const q = params.toString();
  try { history.replaceState(null, '', location.pathname + (q ? '?' + q : '') + location.hash); } catch {}
  return;
}
const define = (obj, key, value) => Object.defineProperty(obj, key, {configurable:true, enumerable:true, get:() => value, set:() => {}});
try {
  /* ---- storage ---- */
  class MemoryStorage {
    #map = new Map(); #fallback;
    constructor(fallback) { this.#fallback = fallback; }
    get length() { return this.#map.size; }
    key(i) { return [...this.#map.keys()][i] ?? null; }
    getItem(k) { k = String(k); if (!this.#map.has(k) && this.#fallback) { const v = this.#fallback(k); if (v != null) this.#map.set(k, String(v)); } return this.#map.has(k) ? this.#map.get(k) : null; }
    setItem(k, v) { this.#map.set(String(k), String(v)); }
    removeItem(k) { this.#map.delete(String(k)); }
    clear() { this.#map.clear(); }
  }
  // The example student's records appear the first time the app asks for its record (app/demo-data.js, loaded next).
  const KEY = 'vocal-zip_mvp_v1', OWNER = 'demo-student';
  const seeds = {vzip_cloud_linked_user:OWNER};
  const local = new MemoryStorage(k => {
    if (k === KEY) { const D = window.VzipDemoData; if (!D) return null; const built = D.build({}); window.__vzDemoMedia = built.media; return JSON.stringify(built.db); }
    return seeds[k] ?? null;
  });
  const session = new MemoryStorage();
  define(window, 'localStorage', local);
  define(window, 'sessionStorage', session);
  if (window.localStorage !== local || window.sessionStorage !== session) throw Error('storage');

  /* ---- IndexedDB: every open fails, as in a private window ---- */
  const failing = () => {
    const req = {result:undefined, error:null, readyState:'pending', source:null, transaction:null, onsuccess:null, onerror:null, onupgradeneeded:null, onblocked:null, _l:{}};
    req.addEventListener = (t, f) => { (req._l[t] ||= []).push(f); };
    req.removeEventListener = (t, f) => { req._l[t] = (req._l[t] || []).filter(x => x !== f); };
    setTimeout(() => {
      let error; try { error = new DOMException('체험 모드에서는 기기에 저장하지 않아요.', 'InvalidStateError'); } catch { error = Error('체험 모드'); }
      req.readyState = 'done'; req.error = error;
      const ev = {type:'error', target:req, currentTarget:req, preventDefault() {}, stopPropagation() {}};
      try { req.onerror?.(ev); } catch {}
      for (const f of req._l.error || []) { try { f(ev); } catch {} }
    }, 0);
    return req;
  };
  define(window, 'indexedDB', Object.freeze({open:failing, deleteDatabase:failing, databases:() => Promise.resolve([]), cmp:(a, b) => (a < b ? -1 : a > b ? 1 : 0)}));
  if (window.indexedDB.open !== failing) throw Error('indexedDB');

  /* ---- Cache Storage ---- */
  const refuse = () => Promise.reject(new TypeError('체험 모드'));
  define(window, 'caches', Object.freeze({open:refuse, match:() => Promise.resolve(undefined), has:() => Promise.resolve(false), delete:() => Promise.resolve(false), keys:() => Promise.resolve([])}));

  /* ---- network: only GET of this site's own files ---- */
  const own = url => { try { const u = new URL(url, location.href); return u.origin === location.origin; } catch { return false; } };
  const blocked = [];
  window.__vzDemoBlocked = blocked;
  const realFetch = window.fetch.bind(window);
  const fetchStub = (input, init = {}) => {
    const url = typeof input === 'string' ? input : input?.url || String(input);
    const method = String(init?.method || (typeof input === 'object' && input?.method) || 'GET').toUpperCase();
    if (method === 'GET' && own(url)) return realFetch(input, init);
    blocked.push(method + ' ' + url);
    return Promise.reject(new TypeError('체험 모드에서는 인터넷으로 보내지 않아요.'));
  };
  define(window, 'fetch', fetchStub);
  const XHR = window.XMLHttpRequest;
  if (XHR) {
    const open = XHR.prototype.open, send = XHR.prototype.send;
    XHR.prototype.open = function (method, url, ...rest) { this.__vzOk = String(method).toUpperCase() === 'GET' && own(url); this.__vzWhat = method + ' ' + url; return open.call(this, method, this.__vzOk ? url : 'about:blank', ...rest); };
    XHR.prototype.send = function (...a) { if (!this.__vzOk) { blocked.push(this.__vzWhat); throw new DOMException('체험 모드', 'NetworkError'); } return send.apply(this, a); };
  }
  const Refused = function () { throw new DOMException('체험 모드에서는 쓸 수 없어요.', 'SecurityError'); };
  for (const name of ['WebSocket', 'EventSource', 'Worker', 'SharedWorker']) define(window, name, Refused);
  define(window, 'BroadcastChannel', class { constructor(name) { this.name = name; this.onmessage = null; } postMessage() {} close() {} addEventListener() {} removeEventListener() {} });
  try { define(navigator, 'sendBeacon', () => false); } catch {}
  const never = new Promise(() => {});
  const reg = {active:null, installing:null, waiting:null, scope:location.href, pushManager:{getSubscription:() => Promise.resolve(null), subscribe:refuse, permissionState:() => Promise.resolve('denied')},
    update:() => Promise.resolve(), unregister:() => Promise.resolve(false), addEventListener() {}, removeEventListener() {}, showNotification:refuse};
  define(navigator, 'serviceWorker', Object.freeze({controller:null, ready:never, register:() => Promise.resolve(reg), getRegistration:() => Promise.resolve(undefined), getRegistrations:() => Promise.resolve([]),
    addEventListener() {}, removeEventListener() {}, startMessages() {}}));
  define(navigator, 'locks', Object.freeze({request:(name, a, b) => { const fn = typeof a === 'function' ? a : b; return Promise.resolve().then(() => fn({name, mode:'exclusive'})); }, query:() => Promise.resolve({held:[], pending:[]})}));
  try { define(navigator, 'storage', Object.freeze({persist:() => Promise.resolve(false), persisted:() => Promise.resolve(false), estimate:() => Promise.resolve({usage:0, quota:0}), getDirectory:refuse})); } catch {}
  if (window.Notification) define(window, 'Notification', Object.assign(function () { throw new DOMException('체험 모드', 'SecurityError'); }, {permission:'denied', requestPermission:() => Promise.resolve('denied')}));
  define(window, 'open', () => null);
  if (window.fetch !== fetchStub || navigator.serviceWorker.controller !== null) throw Error('network');

  /* ---- the app's own switches ---- */
  const fixed = (k, v) => Object.defineProperty(window, k, {configurable:false, enumerable:true, writable:false, value:v});
  fixed('VZIP_DEMO', true);
  fixed('VZIP_DEVICE_SESSIONS_ENABLED', false);
  fixed('VZIP_SNAPSHOT_REVISION_ENABLED', false);
  // 처음 안내 (app/onboarding.js) is for the person's own new account, not for the example student.
  fixed('VZIP_ONBOARDING_ENABLED', false);
  // No real auth library: the stub cannot connect, and the CDN script cannot put the real one in its place.
  const deadClient = () => { throw Error('체험 모드에서는 로그인하지 않아요.'); };
  Object.defineProperty(window, 'supabase', {configurable:false, enumerable:true, get:() => ({createClient:deadClient}), set:() => {}});
  // The example student is "signed in" only as far as screens that ask whose records these are (나의 공연, 오늘의 연습).
  fixed('vzipCloudUserId', () => OWNER);
  fixed('vzipCloudSignedIn', () => false);

  /* ---- never leave this page inside the frame ---- */
  const here = location.pathname + location.search;
  document.addEventListener('click', e => {
    const a = e.target?.closest?.('a[href]');
    if (!a) return;
    let u; try { u = new URL(a.getAttribute('href'), location.href); } catch { return; }
    if (u.origin === location.origin && u.pathname + u.search === here && !a.target && !a.hasAttribute('download')) return;
    e.preventDefault(); e.stopImmediatePropagation();
    window.VZ?.toast?.('체험 모드에서는 다른 페이지를 열 수 없어요.');
  }, true);
  document.addEventListener('submit', e => { if (!e.target?.closest?.('.sheet')) { e.preventDefault(); } }, true);
  const leaving = () => { try { window.parent.VZ?.demo?.lost?.(); } catch {} };
  window.addEventListener('beforeunload', leaving);
  window.addEventListener('pagehide', leaving);
  document.addEventListener('DOMContentLoaded', () => { document.getElementById('vzip-boot-cover')?.remove(); document.documentElement.classList.add('vz-demo-frame'); });
  fixed('VZIP_DEMO_SANDBOX', true);
} catch (error) {
  // Half a sandbox is no sandbox: stop here, before any app script runs.
  try { window.stop(); } catch {}
  try { document.open(); document.write('<!doctype html><meta charset="utf-8"><p style="font:16px system-ui;padding:24px">체험 모드를 열지 못했어요. 닫고 다시 시도해 주세요.</p>'); document.close(); } catch {}
  throw error;
}
})();
