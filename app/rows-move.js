/* VOCAL.zip — 연습 기록 옮기기 (앱 기록 줄이기), the card on #/storage. Rules: app/rows-model.js. Device: app/rows.js.
 * Cloud: sync/row-sync.js. Owner steps: docs/ops/2026-12-06-vocal-rows.md.
 *   1단계 복사   automatic: the rows are copied to this device's row store and to the server's row table.
 *   2단계 확인   the owner taps 두 기기 확인하기 on each device: counts and content hashes of the app record, this device's
 *                row store and the server; this device's result is saved as a small report row; green only when the
 *                other device's last report has the same hash.
 *   3단계 마치기  the owner taps 옮기기 마치기 and confirms: a full backup goes to IndexedDB first (and can be downloaded),
 *                then the marker and the app level go into the record; the rows the row stores hold leave the app record.
 *   되돌리기     puts every row back into the app record (from this device's row store) and clears the marker.
 * Opening the screen writes nothing: only the buttons do. */
(() => {
'use strict';
const VZ = window.VZ, R = window.VzipRowsModel;
if (!VZ || !R) return;
const esc = s => VZ.esc(s);
const KIND = 'practices';
const storage = window.VzipAccountScope?.storage || window.localStorage;
const KEY = 'vocal-zip_mvp_v1';
const kb = b => b >= 1048576 ? (b / 1048576).toFixed(1) + 'MB' : Math.max(0, Math.round(b / 1024)) + 'KB';
const short = h => h ? String(h).slice(0, 6) : '-';
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const recordBytes = () => { try { return (storage.getItem(KEY) || '').length * 2; } catch { return 0; } };
const state = {checking:false, result:null, cloud:null, reports:[], error:'', busy:false, sizes:null, backup:null};
const level = () => Number(window.VzipAppFloor?.CLIENT_LEVEL) || 0;
const signed = () => !!window.vzipCloudSignedIn?.();

const REASON = {
  server:'서버에 연습 기록 칸이 아직 없어요. 안내 문서의 SQL을 먼저 적용해 주세요.',
  local:'이 기기의 앱 기록과 기기 저장소가 아직 달라요. 잠시 뒤 다시 확인해 주세요.',
  cloud:'이 기기와 서버가 아직 달라요. 동기화가 끝난 뒤 다시 확인해 주세요.',
  'peer-missing':'다른 기기에서 아직 확인하지 않았어요. 다른 기기에서도 앱을 새로 고친 뒤 "두 기기 확인하기"를 눌러 주세요.',
  'peer-differs':'다른 기기가 마지막으로 확인한 내용과 달라요. 두 기기 모두 동기화한 뒤 양쪽에서 다시 확인해 주세요.',
  'no-id':'번호가 없는 연습 기록이 있어요. 그 기록은 옮기지 않고 앱 기록에 그대로 둬요.'
};
const BLOCK = {
  'signed-out':'로그인해야 마칠 수 있어요.', check:'두 기기 확인이 먼저 초록색이어야 해요.', level:'이 앱이 아직 새 저장 방식을 몰라요. 새로 고쳐 주세요.',
  dirty:'아직 서버로 안 간 연습 기록이 있어요. 동기화가 끝난 뒤 다시 눌러 주세요.', backup:'백업을 먼저 저장해야 해요.', stage:'이미 옮겼어요.'
};

function stageLabel(st) { return st.stage === 'moved' ? '3단계 · 옮기기 마침' : state.result?.green ? '2단계 · 두 기기 같아요' : '1단계 · 복사 중'; }
function serverLabel() {
  const S = window.VzipRowSync;
  if (!signed()) return '로그인하면 서버에도 복사해요.';
  if (!S) return '서버 연결을 불러오지 못했어요.';
  if (S.table === 'missing') return '서버 준비 전이에요 (SQL 적용 전). 지금은 예전처럼 앱 기록으로만 저장해요.';
  if (S.lastError) return '서버 복사가 잠시 멈췄어요: ' + S.lastError + ' · 기록은 이 기기에 그대로 있어요.';
  if (S.table === 'ok') return '서버 연습 기록 칸에 연결됐어요.';
  return '서버 연결을 확인하고 있어요…';
}
function html() {
  const Rows = window.VzipRows;
  if (!Rows || Rows.off) return '';
  const st = Rows.status(KIND), moved = st.stage === 'moved', marker = R.markerOf(VZ.db, KIND);
  const line = (label, sum, attr) => '<div class="item" ' + attr + '><span class="item-main"><span class="item-title">' + esc(label) + '</span><span class="item-sub">' + (sum ? sum.count + '개 · 확인값 ' + esc(short(sum.hash)) : '아직 확인 전') + '</span></span></div>';
  const r = state.result;
  const sizes = state.sizes || (marker?.bytesBefore ? {before:marker.bytesBefore, after:marker.bytesAfter} : null);
  const deleted = R.deletedSizes(VZ.db).filter(x => x.kind === KIND)[0];
  return '<h2 class="sec">연습 기록 옮기기</h2><div class="card stack" data-rows-move data-stage="' + esc(st.stage) + '"' + (r ? ' data-check="' + (r.green ? 'green' : 'not-yet') + '"' : '') + '>' +
    '<p class="small muted" style="margin:0">앱 기록이 커지지 않도록 연습 기록을 한 줄씩 따로 저장하는 곳으로 옮겨요. 옮기는 동안에도 화면의 숫자는 그대로이고, 어느 단계에서도 지우는 기록은 없어요.</p>' +
    '<p style="margin:0"><strong data-rows-stage>' + esc(stageLabel(st)) + '</strong></p>' +
    '<p class="small muted" style="margin:0" data-rows-server>' + esc(serverLabel()) + '</p>' +
    (st.failed ? '<p class="small" style="margin:0;color:var(--danger)" data-rows-failed>이 기기 저장소를 열지 못했어요: ' + esc(st.failed) + ' · 예전처럼 앱 기록으로만 저장해요.</p>' : '') +
    '<div class="list" data-rows-counts>' +
      line(moved ? '앱 기록 안 (서버로 가는 중인 것만)' : '앱 기록 안', st.payload, 'data-rows-payload') +
      line('이 기기 저장소', st.local, 'data-rows-local') +
      line('서버', state.cloud, 'data-rows-cloud') + '</div>' +
    '<p class="small muted" style="margin:0" data-rows-dirty>' + (st.dirty ? '서버로 보낼 차례를 기다리는 것 ' + st.dirty + '개' : '서버로 보낼 것 없음') + '</p>' +
    (deleted ? '<p class="small muted" style="margin:0" data-rows-deleted>지운 연습 기록 표시 ' + deleted.ids + '개 · ' + kb(deleted.listBytes + deleted.timesBytes) + ' (이 표시는 옮기지 않고 그대로 둬요)</p>' : '') +
    (r ? '<div data-rows-result>' + (r.green ? '<p style="margin:0;color:var(--ok,#1f8a4c)"><strong>✓ 두 기기 모두 같아요</strong></p><p class="small muted" style="margin:0">' + esc(r.peer?.name || '다른 기기') + '에서 확인한 내용과 같아요.</p>'
      : '<p style="margin:0"><strong>아직 옮길 수 없어요</strong></p>' + r.reasons.map(x => '<p class="small" style="margin:0" data-rows-reason="' + esc(x) + '">· ' + esc(REASON[x] || x) + '</p>').join('')) + '</div>' : '') +
    (state.error ? '<p class="small" style="margin:0;color:var(--danger)" role="alert" data-rows-error>' + esc(state.error) + '</p>' : '') +
    (sizes ? '<p class="small" style="margin:0" data-rows-sizes>앱 기록 ' + kb(sizes.before) + ' → ' + kb(sizes.after) + '</p>' : '') +
    (moved
      ? '<button type="button" class="btn secondary" data-rows-undo' + (state.busy ? ' disabled' : '') + '>되돌리기 (앱 기록으로 다시 넣기)</button>'
      : '<button type="button" class="btn secondary" data-rows-check' + (state.checking || state.busy ? ' disabled' : '') + '>' + (state.checking ? '확인하는 중…' : '두 기기 확인하기') + '</button>' +
        (r?.green ? '<button type="button" class="btn" data-rows-finish' + (state.busy ? ' disabled' : '') + '>옮기기 마치기…</button>' : '')) +
    (state.backup ? '<button type="button" class="btn ghost" data-rows-download>백업 파일 받기 (' + state.backup.count + '개)</button>' : '') +
    '</div>';
}
function paint() {
  const el = document.querySelector('[data-rows-move-host]'); if (!el) return;
  el.innerHTML = html(); bind(el);
}
function bind(el) {
  el.querySelector('[data-rows-check]')?.addEventListener('click', () => check().catch(e => { state.error = e.message; }).finally(paint));
  el.querySelector('[data-rows-finish]')?.addEventListener('click', () => confirmFinish());
  el.querySelector('[data-rows-undo]')?.addEventListener('click', () => confirmUndo());
  el.querySelector('[data-rows-download]')?.addEventListener('click', () => download());
}
/** 2단계: read the server, save this device's report, compare with the other device's. */
async function check() {
  const Rows = window.VzipRows, S = window.VzipRowSync;
  state.checking = true; state.error = ''; paint();
  try {
    if (!Rows?.hydrated) throw Error('이 기기 저장소를 아직 불러오지 못했어요.');
    if (!signed()) throw Error('로그인한 뒤 확인할 수 있어요.');
    await S.run(); await Rows.settled();
    const st = Rows.status(KIND);
    state.cloud = await S.fetchAll(KIND);
    const cloudOn = S.table === 'ok' && !!state.cloud;
    if (cloudOn) await S.report(KIND, st.local, {stage:st.stage, name:deviceName()});
    state.reports = cloudOn ? await S.reports(KIND) : [];
    state.result = R.check({stage:st.stage, payload:st.payload, local:st.local, cloud:state.cloud, reports:state.reports, self:Rows.deviceId(), cloudOn});
  } finally { state.checking = false; }
}
function deviceName() {
  const ua = navigator.userAgent;
  return /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : '컴퓨터';
}
function download() {
  if (!state.backup) return;
  const blob = new Blob([state.backup.text], {type:'application/json'}), url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = 'vocalzip-practices-backup-' + VZ.today() + '.json'; a.rel = 'noopener'; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function confirmFinish() {
  const Rows = window.VzipRows, st = Rows.status(KIND);
  VZ.sheet({title:'옮기기 마치기', label:'옮기기 마치기', variant:'alert', confirmClose:false,
    body:'<div class="stack" data-rows-confirm><p class="small" style="margin:0">연습 기록 ' + (st.local?.count ?? 0) + '개를 앱 기록에서 빼고, 이 기기 저장소와 서버의 연습 기록 칸에만 둬요.</p>' +
      '<p class="small muted" style="margin:0">· 먼저 지금 연습 기록 전체를 이 기기에 백업해요. 백업 파일도 받을 수 있어요.<br>· 화면의 연습 숫자는 그대로예요.<br>· 다른 기기의 이전 버전 앱은 새로 고칠 때까지 서버로 보내는 것만 멈춰요.<br>· 언제든 "되돌리기"로 앱 기록에 다시 넣을 수 있어요.</p></div>',
    foot:'<div class="btn-row"><button type="button" class="btn ghost" data-close>취소</button><button type="button" class="btn" data-rows-go>백업하고 마치기</button></div>',
    onMount:(el, close) => { el.parentNode.querySelector('[data-rows-go]').onclick = () => { close(); finish().catch(e => { state.error = e.message; }).finally(() => { state.busy = false; paint(); }); }; }});
}
/** 3단계. Every condition is checked again right here; any failure changes nothing. */
async function finish() {
  const Rows = window.VzipRows, S = window.VzipRowSync;
  state.busy = true; state.error = ''; paint();
  await check();
  if (!state.result?.green) throw Error('두 기기 확인이 초록색이 아니라 마치지 않았어요. 기록은 그대로예요.');
  await S.run(); await Rows.settled();
  const st = Rows.status(KIND);
  state.backup = await Rows.backup(KIND);
  const gate = R.canFinish({check:state.result, level:level(), dirty:st.dirty, backup:!!state.backup, signedIn:signed(), stage:st.stage});
  if (!gate.ok) throw Error(gate.reasons.map(x => BLOCK[x] || x).join(' '));
  const before = recordBytes(), at = Date.now(), by = Rows.deviceId();
  const ok = VZ.change(d => {
    d.rowsMoved = {...(isObj(d.rowsMoved) ? d.rowsMoved : {}), [KIND]:{state:'moved', at, by, bytesBefore:before}};
    const f = isObj(d.appFloor) ? d.appFloor : typeof d.appFloor === 'number' ? {level:d.appFloor} : {};
    d.appFloor = {...f, rows:Math.max(Number(f.rows) || 0, R.ROWS_LEVEL), at};
  }, {silent:true});
  if (!ok) throw Error('저장하지 못했어요. 기록은 그대로예요.');
  const after = recordBytes();
  VZ.change(d => { if (isObj(d.rowsMoved?.[KIND])) d.rowsMoved[KIND] = {...d.rowsMoved[KIND], bytesAfter:after}; }, {silent:true});
  state.sizes = {before, after: recordBytes()}; state.result = null;
  VZ.toast('연습 기록을 옮겼어요. 앱 기록 ' + kb(state.sizes.before) + ' → ' + kb(state.sizes.after));
}
function confirmUndo() {
  VZ.confirm('되돌리기', '연습 기록을 이 기기 저장소에서 앱 기록으로 다시 넣어요. 앱 기록이 다시 커지고, 지우는 기록은 없어요.', {ok:'되돌리기'}).then(yes => {
    if (!yes) return;
    undo().catch(e => { state.error = e.message; }).finally(() => { state.busy = false; paint(); });
  });
}
async function undo() {
  const Rows = window.VzipRows;
  state.busy = true; state.error = ''; paint();
  if (!Rows?.hydrated) throw Error('이 기기 저장소를 아직 불러오지 못해서 되돌리지 않았어요. 기록은 그대로예요.');
  await window.VzipRowSync?.run(); await Rows.settled();
  const before = recordBytes(), at = Date.now();
  const ok = VZ.change(d => { d.rowsMoved = {...(isObj(d.rowsMoved) ? d.rowsMoved : {}), [KIND]:{state:'copy', at, by:Rows.deviceId()}}; }, {silent:true});
  if (!ok) throw Error('저장하지 못했어요. 기록은 그대로예요.');
  state.sizes = {before, after:recordBytes()}; state.result = null; state.cloud = null;
  VZ.toast('연습 기록을 앱 기록에 다시 넣었어요.');
}
VZ.rowsMoveHtml = () => '<div data-rows-move-host>' + html() + '</div>';
VZ.rowsMoveMount = main => { const el = main.querySelector('[data-rows-move-host]'); if (el) bind(el); };
const repaint = () => { if (document.querySelector('[data-rows-move-host]') && !state.checking && !state.busy) paint(); };
window.VzipRows?.onChange?.(repaint); window.VzipRowSync?.onChange?.(repaint);
window.VzipRowsMove = {check, finish, undo, state};
})();
