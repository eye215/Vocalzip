/* VOCAL.zip — 저장 공간 관리 (Media PRD step C).
 * Shows where each file lives (this device / previous cloud storage / R2), and moves files to R2
 * only when the user starts it. A moved file keeps its id, so lessons, practices and songs stay
 * linked. The old copies are removed only by a separate, confirmed action after the move. */
(() => {
'use strict';
const VZ = window.VZ, M = VZ.media, esc = VZ.esc;
const R2 = () => window.VzipR2;
let run = null; // {total, done, failed:[], current, stop}

const sizeOf = m => Number(m.size || m.savedSize || m.blob?.size || m.bytes?.byteLength || 0);
const where = m => m.storageProvider === 'r2' ? 'r2' : m.cloud ? 'supabase' : 'device';
const mb = n => n >= 1024 ** 3 ? (n / 1024 ** 3).toFixed(2) + 'GB' : (n / 1024 ** 2).toFixed(1) + 'MB';
VZ.storageGroups = list => {
  const g = {device:[], supabase:[], r2:[], legacy:[]};
  for (const m of list) { g[where(m)].push(m); if (m.storageProvider === 'r2' && m.legacyStorage) g.legacy.push(m); }
  return g;
};

/** Move one file to R2 keeping its id; verifies the stored size before switching the record over. */
async function moveOne(item, signal) {
  // The cloud copy is what other devices play (videos there are already audio-only), so it wins over a local copy.
  let blob = item.cloud ? await window.vzipCloudMediaBlob(item, signal) : M.blobOf(item), prepared = null;
  if (!blob || !blob.size) throw Error('원본 파일을 읽지 못했어요.');
  try {
    let type = item.cloud ? (blob.type && blob.type !== 'application/octet-stream' ? blob.type : M.typeOf(item)) : M.typeOf(item);
    if (type.startsWith('video/')) { // keep storing audio only, as everywhere else
      prepared = await window.vzipPrepareMedia(new File([blob], item.name || 'video', {type}), {signal});
      blob = prepared.file; type = blob.type || 'audio/mp4';
    }
    const up = await R2().upload(new File([blob], (item.name || item.id) + '.' + R2().extOf({name:''}, type), {type}), {mediaId:item.id, type, signal});
    if (up.size !== blob.size) throw Error('옮긴 파일 크기가 원본과 달라요.');
    await window.vzipCloudR2Attach(item, {key:up.key, size:up.size, type});
  } finally { await prepared?.dispose?.(); }
}

/* 앱 기록 공간 (2026-11-26, after "저장하지 못했어요" kept showing on an iPad): what this app keeps in the browser's
 * small storage (localStorage — about 5MB on iPhone/iPad Safari, separate from the recordings), key by key, and inside
 * the records themselves section by section. Read only: nothing here deletes or changes anything. */
const DB_KEY = 'vocal-zip_mvp_v1';
const SECTION = {songs:'곡', lessons:'레슨', assignments:'디렉션', practices:'연습 기록', comparisonReports:'비교·듣고 고르기',
  performances:'공연', dailyGoals:'오늘의 목표', practicePlans:'연습 계획·설정', scoreAnnotations:'악보 표시', videoFeedback:'영상 피드백',
  monthlyGrowthReports:'월별 리포트', monthlyAiReports:'AI 월간 리포트', overallAiReports:'AI 전체 리포트', categories:'트레이닝 항목',
  journals:'연습 일지', conditions:'컨디션', discoveries:'발성 감각', skillRatings:'역량 평가', issues:'레슨 디렉션',
  settings:'설정', deleted:'지운 기록 목록', deletedAt:'지운 기록 시각'};
const kb = n => n >= 1048576 ? (n / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(n / 1024)) + 'KB';
const nameOf = key => { const k = String(key).replace(/^vzip_account_v1:[^:]*:/, ''); return k === DB_KEY ? '앱 기록 (곡·레슨·연습 등)' : k; };
VZ.appStorageHtml = () => {
  const r = VZ.storageReport?.(); if (!r) return '';
  const rows = r.rows.slice(0, 8), db = r.rows.find(x => nameOf(x.key).startsWith('앱 기록'));
  let parts = [];
  try { const data = JSON.parse(localStorage.getItem(db?.key || DB_KEY) || '{}'); parts = Object.entries(data).map(([k, v]) => ({k, bytes:(JSON.stringify(v) || '').length * 2, n:Array.isArray(v) ? v.length : v && typeof v === 'object' ? Object.keys(v).length : null})).sort((a, b) => b.bytes - a.bytes).slice(0, 8); } catch { /* unreadable: no breakdown */ }
  const line = (title, bytes, sub = '') => '<div class="item" data-app-storage-row><span class="item-main"><span class="item-title">' + esc(title) + '</span>' + (sub ? '<span class="item-sub">' + esc(sub) + '</span>' : '') + '</span><span class="small" style="font-weight:600">' + kb(bytes) + '</span></div>';
  return '<h2 class="sec" style="margin-top:4px">앱 기록 공간</h2><div class="card stack" data-app-storage>' +
    '<p class="small muted" style="margin:0">녹음 파일과 따로, 앱이 이 기기 브라우저에 두는 기록이에요. 아이폰·아이패드 Safari에서는 보통 5MB쯤이 한도라서, 가득 차면 "저장하지 못했어요"가 떠요. 이 화면은 보기만 해요.</p>' +
    '<p style="margin:0"><strong data-app-storage-total>' + kb(r.bytes) + '</strong> <span class="small muted">사용 중</span></p>' +
    '<div class="list" data-app-storage-keys>' + rows.map(x => line(nameOf(x.key), x.bytes)).join('') + '</div>' +
    (parts.length ? '<h3 class="small" style="margin:8px 0 0">앱 기록 안에서 큰 것</h3><div class="list" data-app-storage-parts>' + parts.map(p => line(SECTION[p.k] || p.k, p.bytes, p.n != null ? p.n + '개' : '')).join('') + '</div>' : '') +
    budgetHtml(r, db) +
    '<p class="small muted" style="margin:0" data-device-estimate></p><p class="small muted" style="margin:0" data-device-copies></p></div>';
};
/* 저장 예산 (T1-07, 00 §6): notes only — nothing here deletes or changes anything. */
const MBt = n => (n / 1048576).toFixed(1) + 'MB';
function budgetHtml(r, db) {
  const B = window.VzipStorageBudget; if (!B) return '';
  let text = null; try { text = localStorage.getItem(db?.key || DB_KEY); } catch { /* unreadable */ }
  const b = B.budget({storageBytes:r.bytes, payload:text}), L = B.LIMITS;
  const say = n => n.kind === 'storage' ? '기기 기록 공간이 ' + MBt(L.storage) + '를 넘었어요 (' + MBt(b.storageBytes) + '). 5MB쯤에서 저장이 실패할 수 있어요.'
    : n.kind === 'payload' ? (n.level === 'review' ? '앱 기록이 ' + MBt(L.payloadReview) + '를 넘었어요 (' + MBt(b.payloadBytes) + ') · 검토: 기록을 행 단위 저장으로 옮길 때예요.' : '앱 기록이 ' + MBt(L.payloadWarn) + '를 넘었어요 (' + MBt(b.payloadBytes) + ').')
    : (SECTION[n.key] || n.key) + '이(가) 앱 기록의 ' + Math.round(n.share * 100) + '%예요 · 검토: 30%를 넘었어요.';
  return '<div class="stack" data-storage-budget style="gap:4px">' +
    (b.notes.length ? b.notes.map(n => '<p class="small" style="margin:0;color:' + (n.level === 'review' ? 'var(--danger)' : 'var(--warn, #b26a00)') + '" data-budget-note="' + esc(n.kind) + '">' + esc(say(n)) + '</p>').join('')
      : '<p class="small muted" style="margin:0" data-budget-note="ok">저장 예산 안이에요 (기기 기록 ' + MBt(L.storage) + ' · 앱 기록 ' + MBt(L.payloadWarn) + ' 아래).</p>') +
    '<p class="small muted" style="margin:0" data-budget-planner>플래너 기록: ' + b.planner.map(p => esc(p.label) + ' ' + (p.bytes ? kb(p.bytes) : '0KB')).join(' · ') + '</p></div>';
}
const STORE_NAME = {cloud:'동기화 전 사본', import:'불러오기 전 사본', songAssign:'곡 지정 되돌리기 사본', ink:'필기 복구 사본', suggest:'곡 추천 캐시', segment:'구간 인식 캐시'};
const fillCopies = async host => {
  const el = host?.querySelector('[data-device-copies]'), store = window.VzipDeviceStore; if (!el || !store) return;
  try {
    const s = await store.stats(), list = bag => Object.entries(bag).map(([k, v]) => (STORE_NAME[k] || k) + ' ' + v.count + '개 ' + kb(v.bytes));
    const idb = list(s.idb), ls = list(s.ls);
    if (el.isConnected) el.textContent = (idb.length ? 'IndexedDB로 옮긴 사본: ' + idb.join(' · ') : 'IndexedDB로 옮긴 사본 없음') + (ls.length ? ' · 아직 기기 기록 공간에 남은 것: ' + ls.join(' · ') : '') + (s.failed ? ' · IndexedDB를 쓸 수 없어 기기 기록 공간에 그대로 둬요' : '');
  } catch { /* not available */ }
};
const fillEstimate = async host => {
  const el = host?.querySelector('[data-device-estimate]'); if (!el || !navigator.storage?.estimate) return;
  try { const e = await navigator.storage.estimate(); if (el.isConnected && e?.usage != null) el.textContent = '이 기기에서 앱 전체(기기에 둔 녹음 포함) ' + mb(e.usage) + (e.quota ? ' · 브라우저가 허락한 최대 ' + mb(e.quota) : ''); } catch { /* not available */ }
};
const fillPlain = async host => {
  const el = host?.querySelector('[data-plain-estimate]'); if (!el || !navigator.storage?.estimate) return;
  try { const e = await navigator.storage.estimate(); if (el.isConnected && e?.usage != null) el.textContent = '이 기기에서 앱이 쓰는 공간 (기기에 둔 녹음 포함) ' + mb(e.usage) + (e.quota ? ' · 쓸 수 있는 최대 ' + mb(e.quota) : ''); } catch { /* not available */ }
};
/* 이 기기 기록 공간 줄이기 (app/rows.js, 2026-12-30): how many 필기 rows are kept in IndexedDB instead of the small app
 * record space, and how many still wait for the cloud (those stay in the app record space until it has them). */
const fillHeld = async host => {
  const el = host?.querySelector('[data-plain-held]'), Rows = window.VzipRows; if (!el || !Rows?.holdStatus) return;
  try {
    await Rows.ready;
    const st = Rows.holdStatus(), k = st.kinds.find(x => x.kind === 'scoreAnnotations');
    if (!el.isConnected || !k || (!k.away && !k.waiting)) return;
    el.textContent = (k.away ? '악보 필기 ' + k.away + '개 (' + kb(k.bytes) + ')는 이 기기의 큰 저장 칸에 따로 두고 있어요. 클라우드에도 같은 필기가 있어요.' : '') +
      (k.waiting ? (k.away ? ' · ' : '') + '클라우드로 가는 중인 필기 ' + k.waiting + '개' : '') + (st.on ? '' : ' · 따로 두기 꺼짐');
    el.hidden = false;
  } catch { /* not available */ }
};
/* 기록 연결 점검 (T1-02, app/link-audit-model.js) and the app level (T1-10, sync/app-floor.js): one read-only line each. */
const checkHtml = () => {
  let audit = '';
  try { const A = window.VzipLinkAudit; if (A) audit = A.line(A.audit(VZ.db, {today:VZ.today()})); } catch { audit = ''; }
  // The line opens 끊긴 연결 (#/link-repair, app/link-repair.js): the list, 고치기 and 되돌리기.
  return audit ? '<div class="card stack" data-link-check style="margin-top:12px"><a class="item" href="#/link-repair" data-link-open style="padding:0;min-height:44px"><span class="item-main"><span class="small" style="margin:0" data-link-audit>' + esc(audit) + '</span></span><i class="ph ph-caret-right chev"></i></a></div>' : '';
};
const levelHtml = () => '<p class="small muted" style="margin:8px 0 0" data-app-level>앱 버전 ' + esc(VZ.version || '') + ' · 플래너 레벨 ' + esc(window.VzipAppFloor?.CLIENT_LEVEL ?? '-') + '</p>';
/* What the person sees first (2026-12-10): how much the app uses, in plain words. Storage keys, the two cloud stores,
 * the move to the new store and the row-by-row move are a helper's tools: folded under "지원용 자세한 정보". */
const plainHtml = () => {
  const r = VZ.storageReport?.();
  return '<div class="card stack" data-storage-plain><p style="margin:0"><strong data-plain-app>' + (r ? kb(r.bytes) : '-') + '</strong> <span class="small muted">앱 기록 (곡·레슨·연습 같은 글 기록)</span></p>' +
    '<p class="small muted" style="margin:0" data-plain-estimate></p>' +
    '<p class="small muted" style="margin:0" data-plain-held hidden></p>' +
    '<p class="small muted" style="margin:0">이 화면은 보기만 해요. 여기서 지워지는 것은 없어요.</p></div>' +
    '<div data-storage-files><p class="muted">녹음 파일을 세는 중…</p></div>';
};
VZ.route('storage', {title:'저장 공간', back:true, tab:'keep', noAutoRefresh:true,
  render() {
    return plainHtml() + checkHtml() + (VZ.historyPurge?.html() || '') +
      '<details class="card vz-storage-support" data-storage-support style="margin-top:12px"><summary style="min-height:44px;display:flex;align-items:center;justify-content:space-between;cursor:pointer;font-weight:600">지원용 자세한 정보<i class="ph ph-caret-down" aria-hidden="true"></i></summary>' +
      '<p class="small muted" style="margin:0 0 12px">도움을 요청했을 때 함께 보는 내용이에요. 평소에는 열지 않아도 돼요.</p>' +
      VZ.appStorageHtml() + levelHtml() + (VZ.rowsMoveHtml?.() || '') + '<div data-storage><p class="muted">불러오는 중…</p></div>' +
      '<a class="card item" href="#/upload-check" data-upload-check-open style="margin-top:12px;text-decoration:none"><span class="avatar"><i class="ph ph-stethoscope"></i></span><span class="item-main"><span class="item-title">' + esc(VZ.routeTitle?.('upload-check') || '녹음 파일 점검') + '</span><span class="item-sub">이 기기·전체 녹음·클라우드의 파일을 맞춰 보기 (읽기 전용)</span></span><i class="ph ph-caret-right chev"></i></a></details>';
  },
  async mount(main) {
    fillEstimate(main); fillPlain(main); fillHeld(main); fillCopies(main); VZ.historyPurge?.mount(main).catch(() => {}); VZ.rowsMoveMount?.(main);
    VZ.setGuard(() => run && !run.finished ? '파일을 옮기는 중이에요. 나가면 남은 파일은 다음에 이어서 옮길 수 있어요. 나갈까요?' : '');
    await draw(main);
  },
  leave() { run?.stop?.abort(); }
});
async function draw(main = document.getElementById('view')) {
  const host = main?.querySelector('[data-storage]'); if (!host) return;
  const list = await M.list(true), g = VZ.storageGroups(list), signed = !!window.vzipCloudSignedIn?.();
  const configured = !!R2()?.configured(), health = configured ? await R2().health() : {ok:false};
  const accepted = configured && health.ok && signed && await R2().ready();
  let usage = null; if (accepted) { try { usage = await R2().usage(); } catch {} }
  const row = (icon, title, items, note) => '<div class="item"><i class="ph ph-' + icon + '"></i><span class="item-main"><span class="item-title">' + title + '</span><span class="item-sub">' + items.length + '개 · ' + mb(items.reduce((s, m) => s + sizeOf(m), 0)) + (note ? ' · ' + note : '') + '</span></span></div>';
  const todo = [...g.device, ...g.supabase];
  const files = main.querySelector('[data-storage-files]');
  if (files) files.innerHTML = '<h2 class="sec">녹음 파일</h2><div class="list icons" data-plain-files>' +
    row('device-mobile', '이 기기에만 있음', g.device, g.device.length ? '기기를 바꾸거나 브라우저 데이터를 지우면 사라질 수 있어요' + (signed ? '' : ' · 로그인하면 클라우드에 백업돼요') : '') +
    row('cloud', '클라우드에 있음', [...g.supabase, ...g.r2], signed ? '다른 기기에서도 들을 수 있어요' : '') + '</div>';
  host.innerHTML =
    '<h2 class="sec" style="margin-top:4px">클라우드 저장소별 파일</h2><div class="list icons">' +
      row('cloud', '기존 클라우드 (Supabase)', g.supabase) +
      row('hard-drives', 'R2 저장소', g.r2, usage ? '서버 기준 ' + usage.objects + '개 · ' + mb(usage.bytes) : '') + '</div>' +
    '<h2 class="sec">R2 저장소</h2><div class="card stack">' +
      (!configured ? '<p class="small muted" style="margin:0">아직 R2가 설정되지 않았어요. 설정 전까지는 지금처럼 기존 저장소를 그대로 써요. Cloudflare에서 저장소를 만든 뒤 주소를 연결하면 여기서 옮길 수 있어요.</p>'
        : !health.ok ? '<p class="small" style="margin:0;color:var(--danger)">R2 저장소에 연결하지 못했어요: ' + esc(health.reason || '') + '</p>'
        : !signed ? '<p class="small muted" style="margin:0">로그인하면 R2로 옮길 수 있어요.</p>'
        : !accepted ? '<p class="small" style="margin:0;color:var(--danger)">' + (R2().lastCheck().reason === 'auth' ? 'R2 저장소가 이 로그인을 확인하지 못했어요. Worker에 Supabase JWT 설정(SUPABASE_JWT_SECRET)이 필요할 수 있어요.' : 'R2 저장소에 연결하지 못했어요 (' + esc(R2().lastCheck().reason) + ').') + ' 그동안 새 파일은 기존 저장소에 안전하게 저장돼요.</p>'
        : '<p class="small muted" style="margin:0">R2 연결됨. 새로 가져오는 파일은 R2에 저장돼요. 기존 파일은 아래 버튼을 눌러야 옮겨져요. 옮겨도 파일 이름·날짜·곡·레슨·연습 연결은 그대로예요.</p>' +
          (run && !run.finished ? '<p class="small" data-run style="margin:0">' + esc(runText()) + '</p><button type="button" class="btn ghost" data-stop>멈추기</button>'
            : todo.length ? '<button type="button" class="btn" data-move>남은 ' + todo.length + '개 파일 R2로 옮기기</button>' : '<p class="small" style="margin:0">✓ 모든 파일이 R2에 있어요.</p>') +
          (run?.finished ? '<p class="small" style="margin:0">' + esc(runText()) + '</p>' : '') +
          (g.legacy.length ? '<hr style="border:0;border-top:1px solid var(--line);width:100%"><p class="small muted" style="margin:0">R2로 옮긴 ' + g.legacy.length + '개 파일의 예전 클라우드 사본이 남아 있어요 (' + mb(g.legacy.reduce((s, m) => s + sizeOf(m), 0)) + '). 재생을 확인한 뒤 정리할 수 있어요. 이 기기에 저장된 사본은 지우지 않아요.</p><button type="button" class="btn ghost" data-cleanup>예전 클라우드 사본 정리…</button>' : '')) +
    '</div>';
  host.querySelector('[data-move]')?.addEventListener('click', () => start(todo));
  host.querySelector('[data-stop]')?.addEventListener('click', () => run?.stop.abort());
  host.querySelector('[data-cleanup]')?.addEventListener('click', () => cleanup(g.legacy));
}
function runText() {
  if (!run) return '';
  return (run.finished ? (run.stop.signal.aborted ? '멈춤' : '완료') + ' · ' : '옮기는 중 ' + (run.done + run.failed.length + 1) + '/' + run.total + ' · ') + '성공 ' + run.done + '개' + (run.failed.length ? ' · 실패 ' + run.failed.length + '개 (' + run.failed.slice(0, 3).map(f => f.name + ': ' + f.error).join(', ') + ')' : '');
}
async function start(items) {
  run = {total:items.length, done:0, failed:[], stop:new AbortController(), finished:false};
  await draw();
  for (const item of items) {
    if (run.stop.signal.aborted) break;
    const p = document.querySelector('[data-run]'); if (p) p.textContent = runText() + ' · ' + M.label(item);
    try { await moveOne(item, run.stop.signal); run.done++; }
    catch (e) { if (e.name === 'AbortError') break; run.failed.push({name:M.label(item), error:e.message}); }
  }
  run.finished = true; M.invalidate();
  VZ.toast('R2로 ' + run.done + '개 옮겼어요.' + (run.failed.length ? ' ' + run.failed.length + '개는 다시 시도해 주세요.' : ''), run.failed.length ? 'error' : undefined);
  await draw();
}
async function cleanup(items) {
  if (!await VZ.confirm('예전 사본 삭제', 'R2로 옮긴 ' + items.length + '개 파일의 예전 클라우드(Supabase) 사본을 삭제할까요?\n\nR2에 같은 크기로 저장된 것을 다시 확인한 파일만 지워요. 되돌릴 수 없어요.', {ok:'삭제', danger:true})) return;
  let ok = 0, failed = 0;
  for (const item of items) { try { await window.vzipCloudLegacyCleanup(item); ok++; } catch { failed++; } }
  M.invalidate();
  VZ.toast('예전 사본 ' + ok + '개를 정리했어요.' + (failed ? ' ' + failed + '개는 확인하지 못해 남겨 뒀어요.' : ''), failed ? 'error' : undefined);
  await draw();
}
})();
