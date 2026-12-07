/* VOCAL.zip v6 boot: service worker, share inbox, first render, offline fallback for the login gate. */
(() => {
'use strict';
const VZ = window.VZ;
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register(new URL('share-worker.js', location.href), {scope:new URL('./', location.href).pathname}).catch(() => {});
  // Keep the app's own files for an offline launch (the worker skips what it already has).
  addEventListener('load', () => navigator.serviceWorker.ready.then(r => r.active?.postMessage({type:'vzip-shell-warm'})).catch(() => {}));
}
if (!location.hash) history.replaceState(null, '', location.pathname + location.search + '#/home');
// 앱 기록 줄이기 (app/rows.js): when a kind lives in the row store, the first screen waits for it (never shows zero counts).
const rowsWait = window.VzipRows?.waitFirst?.();
if (rowsWait) {
  const view = document.getElementById('view'); if (view) view.innerHTML = VZ.loadingRows(4);
  Promise.race([rowsWait, new Promise(r => setTimeout(r, 8000))]).finally(() => VZ.render());
} else VZ.render();
VZ.receiveShared?.();
// Restore songs an old overwrite-style cloud import may have dropped (once the file list is known).
VZ.recoverSongs?.();
VZ.media.list().then(media => VZ.recoverSongs(media)).catch(() => {});
window.addEventListener('vzip:auth-changed', () => setTimeout(() => VZ.media.list().then(media => VZ.recoverSongs(media)).catch(() => {}), 1500));
// If the auth library never loads, do not leave the user behind a permanent cover.
setTimeout(() => {
  const cover = document.getElementById('vzip-boot-cover');
  if (cover && !window.supabase?.createClient) { cover.remove(); VZ.toast('클라우드에 연결하지 못했어요. 이 기기의 기록으로 계속 사용할 수 있어요.', 'error'); }
}, 8000);
window.addEventListener('vzip:auth-changed', () => { VZ.media.invalidate(); });
})();
