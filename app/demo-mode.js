/* 체험 모드 (docs/planner/12-처음안내-사용법-사양.md, Part C): the app shown with an example student's three months of
 * invented records (app/demo-data.js), under a yellow "체험 모드 · 저장 안 됨" band that is always on.
 *
 * Isolation design (the full reasoning is in app/demo-sandbox.js): the demo is a SECOND copy of the app in a full-screen
 * iframe whose storage, network, workers and sync are replaced before any app script runs. This file has two halves:
 *
 *   In the person's own app (the parent):
 *     VZ.demo.enter()  puts the band and the frame over the app; the app underneath is made inert, nothing of it is
 *                      read into the frame or changed (its records stay in its own memory and storage as they were)
 *     VZ.demo.exit()   removes the frame: the person's app is exactly where it was. A reload does the same (the frame is
 *                      not part of the address), so a reload in 체험 모드 always comes back to the person's own data.
 *     VZ.demo.lost()   the frame started to leave its page: removed at once, before another page can load in it
 *   In the frame (window.VZIP_DEMO_SANDBOX, set only by app/demo-sandbox.js):
 *     · the example records are completed with what the app's own models write (problems, earned 기본기 steps) — in the
 *       frame's in-memory store only;
 *     · VZ.change saves nothing: "체험 모드에서는 저장되지 않아요";
 *     · the recordings list is the example's metadata (no audio exists); saving, importing or deleting a file is refused;
 *     · screens that use the microphone, files on the device, or the cloud are not opened (BLOCKED below), with a line
 *       that says so. Everything else is the real screen with the example records.
 * Loaded after every screen module and before app/app.js (the first render). */
(() => {
'use strict';
const VZ = window.VZ;
if (!VZ) return;
const esc = VZ.esc;
const BAND = '체험 모드 · 저장 안 됨', NOSAVE = '체험 모드에서는 저장되지 않아요';

/* ===================== in the frame ===================== */
if (window.VZIP_DEMO === true) {
  if (window.VZIP_DEMO_SANDBOX !== true) { document.documentElement.innerHTML = ''; throw Error('체험 모드 샌드박스가 없어요'); }
  // Taps decide whether a refused save says so (a background save of a screen that just opened does not).
  let lastTap = 0;
  for (const t of ['pointerdown', 'keydown']) document.addEventListener(t, () => { lastTap = Date.now(); }, true);
  let lastToast = 0;
  const refused = ({silent} = {}) => {
    if (silent && Date.now() - lastTap > 2500) return;
    if (Date.now() - lastToast < 800) return;
    lastToast = Date.now(); VZ.toast(NOSAVE);
  };
  VZ.change = (mutate, options = {}) => { refused(options); return false; };
  VZ.demo = Object.freeze({active:() => true, inside:true, exit:() => { try { window.parent.VZ?.demo?.exit(); } catch {} }});

  // The example's records: complete them with the rows the app's own models write, in this frame's memory only.
  try {
    const D = window.VzipDemoData, db = VZ.db;
    if (D && db && !db.practicePlans.some(p => p?.id === 'level-state')) {
      D.enrich(db, {IM:window.VzipIssueModel, L:window.VzipLevels, JM:window.VzipJournal, CM:window.VzipCondition, today:VZ.today()});
      window.localStorage.setItem(D.KEY, JSON.stringify(db)); // the frame's in-memory store (app/demo-sandbox.js)
    }
  } catch (error) { console.error(error); }

  // Recordings: the example's metadata. No file exists: nothing plays, nothing is saved, imported or removed.
  const M = VZ.media, files = () => window.__vzDemoMedia || window.VzipDemoData?.build({today:VZ.today()}).media || [];
  if (M) {
    const no = async () => { refused(); throw Error(NOSAVE); };
    Object.assign(M, {list:async () => files(), cached:() => files(), peek:async () => files(), cloudError:() => '', fillDurations:async () => false, prefetch:() => {},
      saveBlob:no, importFile:no, update:no, assignSongSafe:no, remove:no, uploadPlayback:no, savePlayback:no, download:no, backupLocal:async () => M.backupStatus?.(), scheduleBackup:() => {},
      src:async () => { throw Error('체험 모드의 녹음은 예시라 들을 수 없어요.'); }, srcNow:() => null, playSrcNow:() => null,
      playSrc:async () => { throw Error('체험 모드의 녹음은 예시라 들을 수 없어요.'); }, playbackBlob:() => null,
      capture:async () => { refused(); throw Object.assign(Error('체험 모드에서는 녹음하지 않아요.'), {code:'demo'}); }, canRecord:() => false});
  }
  window.vzipStorePracticeMedia = async () => { throw Error(NOSAVE); };
  window.vzipReadMedia = async () => [];

  // Screens kept out of 체험 모드: they use the microphone, files on this device or the cloud. Opening one says so.
  // The names are the screens' own titles (VZ.routeTitle, read before they are replaced), so a locked screen is called
  // what its row and its title call it everywhere else.
  const BLOCKED = {
    record:'녹음', 'voice-check':'보이스 체크', 'practice-set':'오늘의 연습 하기', 'practice-room':'노래 연습실', 'guided-practice':'따라 하기', 'precision-measurement':'정밀 측정',
    'import-hub':'기존 자료 가져오기', 'upload-check':'녹음 파일 점검', 'bt-test':'블루투스 소리 확인', 'library-tidy':'녹음 정리', 'data-export':'내 데이터 내보내기', shares:'공유 중인 링크', storage:'저장 공간', 'processing-log':'처리 내역'
  };
  for (const [name, fallback] of Object.entries(BLOCKED)) {
    const title = VZ.routeTitle?.(name) || fallback;
    VZ.route(name, {title, back:true, tab:'keep', render:() => '<div class="vz-demo-blocked" data-demo-blocked="' + esc(name) + '">' + VZ.empty('lock-simple', '체험 모드에서는 ' + title + ' 화면을 열지 않아요. 마이크나 이 기기의 파일, 클라우드를 쓰는 화면이라서예요.',
      '<a class="btn sm" href="#/home">오늘로 가기</a>') + '</div>'});
  }
  // Rows and buttons that only lead to a locked screen are not drawn here (2026-12-10): 설정's file, share and support
  // rows, the account card with its sync line (the example has no account) and the round 녹음 button.
  const hidden = [...Object.keys(BLOCKED).map(name => '.vz-settings-list a.item[href^="#/' + name + '"]'), '.vz-settings-list a.item[href="recover.html"]',
    '.vz-settings-section:is([data-settings-group="files"],[data-settings-group="more"],[data-settings-group="support"],[data-settings-group="notify"])', '.vz-settings-account', '.vz-collection-record'];
  const frameStyle = document.createElement('style'); frameStyle.id = 'vz-demo-frame-style'; frameStyle.textContent = hidden.join(',') + '{display:none!important}';
  document.head.append(frameStyle);
  // 설정 in the frame: the example has no account; the band's 나가기 is the way out.
  return;
}

/* ===================== in the person's own app ===================== */
let host = null, frame = null, inertMarks = [];
const css = '#vz-demo{position:fixed;inset:0;z-index:99990;display:flex;flex-direction:column;background:var(--bg,#f8f6fd)}' +
  '#vz-demo .vz-demo-band{flex:none;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:calc(8px + env(safe-area-inset-top)) 16px 8px;background:#FFE58A;color:#3D2E00;font:700 14px/20px var(--font,system-ui,sans-serif);box-shadow:0 1px 0 #E8C94A}' +
  '#vz-demo .vz-demo-band span{display:flex;align-items:center;gap:6px}#vz-demo .vz-demo-band button{min-height:44px;padding:0 16px;border:0;border-radius:999px;background:#3D2E00;color:#FFE58A;font:700 13px var(--font,system-ui,sans-serif)}' +
  '#vz-demo iframe{flex:1;width:100%;border:0;display:block;background:var(--bg,#f8f6fd)}' +
  '#vz-demo .vz-demo-loading{position:absolute;inset:auto 0 50% 0;text-align:center;color:#6b6380;font:500 14px system-ui}';
const style = () => { if (document.getElementById('vz-demo-style')) return; const s = document.createElement('style'); s.id = 'vz-demo-style'; s.textContent = css; document.head.append(s); };
const setInert = on => {
  if (on) {
    inertMarks = [...document.body.children].filter(el => el !== host && !/^(SCRIPT|STYLE|LINK|TEMPLATE)$/.test(el.tagName) && !el.classList.contains('toast') && !el.inert);
    inertMarks.forEach(el => { el.inert = true; });
  } else { inertMarks.forEach(el => { el.inert = false; }); inertMarks = []; }
};
const remove = () => {
  if (!host) return false;
  try { frame?.contentWindow?.stop?.(); } catch {}
  // Cleared before the element goes: removing it unloads the frame, whose pagehide calls lost() at once.
  const gone = host; host = null; frame = null; gone.remove();
  setInert(false); document.body.classList.remove('vz-demo-open');
  return true;
};
VZ.demo = Object.freeze({
  active:() => !!host,
  inside:false,
  /** Open 체험 모드 over the app (from #/guide or 설정). Returns the frame element. */
  enter() {
    if (host) return frame;
    VZ.closeSheets?.(); style();
    host = document.createElement('div'); host.id = 'vz-demo'; host.setAttribute('role', 'dialog'); host.setAttribute('aria-modal', 'true'); host.setAttribute('aria-label', '체험 모드');
    host.innerHTML = '<div class="vz-demo-band" role="status" data-demo-band><span><i class="ph ph-eye" aria-hidden="true"></i>' + esc(BAND) + '</span><button type="button" data-demo-exit>나가기</button></div>' +
      '<p class="vz-demo-loading" data-demo-loading>예시 학생의 기록을 여는 중…</p>';
    frame = document.createElement('iframe');
    frame.title = '체험 모드 · 예시 학생의 기록'; frame.id = 'vz-demo-frame';
    frame.src = location.pathname + '?vzdemo=1#/home';
    frame.addEventListener('load', () => {
      host?.querySelector('[data-demo-loading]')?.remove();
      // Only the sandboxed app may stay in the frame.
      let ok = false; try { ok = frame.contentWindow.VZIP_DEMO_SANDBOX === true; } catch { ok = false; }
      if (!ok && remove()) VZ.toast('체험 모드를 닫았어요.');
    });
    host.append(frame);
    host.querySelector('[data-demo-exit]').onclick = () => VZ.demo.exit();
    document.body.append(host); document.body.classList.add('vz-demo-open'); setInert(true);
    host.querySelector('[data-demo-exit]').focus({preventScroll:true});
    return frame;
  },
  /** Leave 체험 모드: the person's own app, as it was. */
  exit() { if (remove()) VZ.toast('체험 모드를 나왔어요. 내 기록 그대로예요.'); },
  /** The frame is leaving its page: take it away now. */
  lost() { if (remove()) VZ.toast('체험 모드를 닫았어요.'); }
});
})();
