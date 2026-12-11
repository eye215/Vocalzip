/* 한쪽 귀로만 들리는 지난 녹음 고치기 (owner, 2026-11-30). Takes recorded on iPhone before the mono mix (#589) can be
 * 2-channel files with the voice on one side only. Approved method: keep the original file byte for byte and make a
 * second, lossless file that plays in both ears.
 *   check(item)   decode the take (read only) and ask VzipMicChannels.choose which side holds the sound
 *   fix(item)     decode the original at its own sample rate, keep the live side at full level (never averaged with
 *                 the silent side), write it as 16/24-bit mono PCM, encode it to FLAC (flac-encode.js, the same encoder as
 *                 WAV → FLAC imports) and decode the FLAC again to compare every sample — or, where this browser cannot
 *                 play FLAC (iPhone Safari, 2026-12-01), write a WAV copy instead (16-bit PCM or 32-bit float, see
 *                 one-side-model.js wavCopy) and read it back to compare every sample; then load the copy in a hidden
 *                 <audio> and keep it only if this browser can play it; then save it: on this device in
 *                 the take's own record (playbackBlob) and, for a take in the cloud, in R2 under <id>-both with the
 *                 reference in vocal_media.metadata.playback (M.uploadPlayback / M.savePlayback, app/media.js).
 *                 Nothing is uploaded without the tap on 양쪽으로 고치기 (or 모두 양쪽으로 고치기 after a confirmation).
 *                 Date, song, type, practice links, practice time and analysis are not touched; it stays one recording.
 *   undo(item)    play the original again (the copy is kept; 양쪽으로 고치기 then switches back at once)
 * Never hidden without a word (2026-12-01): a take that can be read is always offered the check (it only reads); a
 * one-sided take that cannot be fixed here shows why in place of the fix button; a take that cannot even be read (a
 * video, over 12 minutes, no file) says so in place of the check. The row also says which format this device uses
 * (이 기기 재생 형식: FLAC 가능 / WAV 사용).
 * Screens: 녹음 화면 (app/recording-detail.js: the row under the player and the quiet 한쪽 귀로만 들리면 check under
 * 자세히) and 녹음 정리 (app/library-tidy.js: 한쪽 귀로만 들리는 녹음 찾기 → scan one by one → 모두 양쪽으로 고치기).
 * Pure parts: app/one-side-model.js. */
(() => {
'use strict';
const V = window.VZ, M = V?.media, S = window.VzipOneSide;
if (!V || !M || !S) return;
const esc = V.esc;
const MB = 1024 * 1024;
const mb = n => n >= 100 * MB ? Math.round(n / MB) + 'MB' : (Math.round(n / MB * 10) / 10) + 'MB';
const sideText = side => side === 'right' ? '오른쪽' : '왼쪽';
const fmtName = type => type === S.WAV ? 'WAV' : 'FLAC';
/** Which format a copy made here takes (diagnostics line). */
const formatText = () => '이 기기 재생 형식: ' + (M.copyType() === S.FLAC ? 'FLAC 가능' : 'WAV 사용');
/* Not shown on screen (2026-12-11: it reads as developer text): written once to the console for diagnostics. */
let formatLogged = false;
const formatHtml = () => { if (!formatLogged) { formatLogged = true; try { console.debug('[one-side] ' + formatText()); } catch {} } return ''; };

/* ---------- engine ---------- */
/** What check() found for each take this visit (id|size → verdict). Memory only: nothing is stored. */
const known = new Map();
const sizeOf = item => Number(item.size || item.savedSize || M.blobOf(item)?.size) || 0;
const keyOf = item => String(item.id) + '|' + sizeOf(item);
const remember = (item, v) => { known.set(keyOf(item), v); return v; };
const fixable = item => !!item && !M.isVideo(item) && /^audio\//.test(M.typeOf(item)) && !!(M.blobOf(item) || item.cloud);
/** Recorded in this app (not a picked file): what the 녹음 정리 search looks at. */
const recordedHere = m => fixable(m) && m.source !== 'import' && !m.originalFilename && !m.sourceType;
const tooLong = m => Number(m.durationSeconds) > S.MAX_SECONDS;
/** Why check() cannot even read this take here, or '' (then the check is always offered). */
function unreadable(item) {
  if (!item) return '녹음을 찾지 못했어요.';
  if (M.isVideo(item)) return '영상 파일은 한쪽 귀 확인·고치기를 하지 못해요.';
  if (!/^audio\//.test(M.typeOf(item))) return '음성 파일만 확인하고 고칠 수 있어요.';
  if (!M.blobOf(item) && !item.cloud) return '이 기기와 클라우드에 파일이 없어 확인하지 못해요.';
  if (tooLong(item)) return '12분이 넘는 녹음은 이 기기에서 확인하거나 고치지 못해요.';
  return '';
}
const stop = () => new DOMException('멈췄어요.', 'AbortError');
const busy = new Set();

async function readBytes(item, signal) {
  const blob = M.blobOf(item);
  if (blob) return blob.arrayBuffer();
  const F = window.VzipAudioFile;
  if (!F) throw Error('파일을 읽는 모듈을 불러오지 못했어요. 새로고침해 주세요.');
  return F.read({source:F.recordingSource(M, item), signal, maxBytes:250 * MB});
}
async function decode(bytes, rate, signal) {
  const C = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!C) throw Error('이 브라우저는 소리를 읽을 수 없어요.');
  const work = () => new Promise((resolve, reject) => {
    const ctx = new C(1, 1, rate), p = ctx.decodeAudioData(bytes, resolve, reject); if (p?.then) p.then(resolve, reject);
  });
  const F = window.VzipAudioFile;
  try { return F?.task ? await F.task(work, {signal, ms:180000}) : await work(); }
  catch (e) { if (e?.name === 'AbortError') throw e; throw Error('소리를 읽지 못했어요. 파일 형식을 이 기기가 읽지 못할 수 있어요.'); }
}
/** Load `src` in a hidden <audio> (never attached, muted) and wait for its metadata: whether this browser can play it.
 * `probe` is an element made inside the user's tap (iPhone Safari lets an element touched in a tap load later). */
function playable(src, {probe = null, signal, ms = 15000} = {}) {
  return new Promise((resolve, reject) => {
    const el = probe || document.createElement('audio'); let done = false, timer = 0;
    const off = () => { for (const [k, f] of on) el.removeEventListener(k, f); signal?.removeEventListener('abort', abort); };
    const end = error => {
      if (done) return; done = true; clearTimeout(timer); off();
      try { el.removeAttribute('src'); el.load(); } catch {}
      error ? reject(error) : resolve();
    };
    const fail = text => end(Object.assign(Error(text), {code:'not-playable'}));
    const abort = () => end(stop());
    const on = [['loadedmetadata', () => end()], ['canplay', () => end()], ['error', () => fail('만든 파일을 이 기기에서 재생하지 못해서 원본으로 들어요.')]];
    for (const [k, f] of on) el.addEventListener(k, f);
    signal?.addEventListener('abort', abort);
    timer = setTimeout(() => fail('만든 파일이 이 기기에서 재생되는지 확인하지 못해서 원본으로 들어요.'), ms);
    el.muted = true; el.preload = 'auto';
    el.src = src; try { el.load(); } catch {}
  });
}
async function playableBlob(blob, opts) { const url = URL.createObjectURL(blob); try { await playable(url, opts); } finally { URL.revokeObjectURL(url); } }
/** An <audio> element touched inside a tap, for playable() later in that fix. */
const primeProbe = () => { try { const el = document.createElement('audio'); el.muted = true; el.load(); return el; } catch { return null; } };
/** Every sample of the WAV copy as made from `mono` (16-bit: the rounded integers; float: the same bits). */
function sameWav(bytes, mono, bits, rate) {
  const back = S.readWav(bytes);
  if (back.channels !== 1 || back.rate !== rate || back.samples.length !== mono.length) throw Error('만든 WAV 파일의 길이가 원본과 달라요.');
  if (bits === 16) { for (let i = 0; i < mono.length; i++) if (back.samples[i] !== Math.max(-32768, Math.min(32767, Math.round(mono[i] * 32768)))) throw Error('만든 WAV 파일이 원본과 달라요.'); }
  else { const a = new Uint32Array(back.samples.buffer, back.samples.byteOffset, mono.length), b = new Uint32Array(mono.buffer, mono.byteOffset, mono.length); for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) throw Error('만든 WAV 파일이 원본과 달라요.'); }
}
const channelsOf = buf => Array.from({length:buf.numberOfChannels}, (_, i) => buf.getChannelData(i));
let flacLoading = null;
const flac = () => window.VzipFlac ? Promise.resolve(window.VzipFlac) : flacLoading ||= new Promise((resolve, reject) => {
  const s = document.createElement('script'); s.src = 'flac-encode.js?v=oneside1-20261130';
  s.onload = () => window.VzipFlac ? resolve(window.VzipFlac) : reject(Error('FLAC 모듈을 불러오지 못했어요.'));
  s.onerror = () => { flacLoading = null; s.remove(); reject(Error('FLAC 모듈을 불러오지 못했어요. 연결을 확인해 주세요.')); };
  document.head.append(s);
});

/** Read only: which side holds the sound. → {oneSided, side, choice, channels} */
async function check(item, {signal} = {}) {
  if (!fixable(item)) return remember(item, {oneSided:false, choice:'not-audio', channels:0});
  if (tooLong(item)) throw Object.assign(Error('12분이 넘는 녹음은 이 기기에서 확인하지 못해요.'), {code:'long'});
  const bytes = await readBytes(item, signal);
  if (signal?.aborted) throw stop();
  // A low rate is enough to hear which side is live, and keeps the decoded samples small.
  const rate = S.nativeRate(new Uint8Array(bytes)); // read before decodeAudioData takes the buffer (for the size estimate)
  const buf = await decode(bytes, 22050, signal);
  if (buf.duration > S.MAX_SECONDS + 1) throw Object.assign(Error('12분이 넘는 녹음은 이 기기에서 확인하지 못해요.'), {code:'long'});
  return remember(item, {...S.verdict(channelsOf(buf)), rate});
}
/** The verdict found this visit, else what the take's own copy says (a copy that was turned off: it was one-sided). */
function knownOf(item) {
  const v = known.get(keyOf(item)); if (v) return v;
  const p = item?.playback;
  if (S.valid(p) && p.on !== true) return {oneSided:true, side:p.side, choice:p.side === 'right' ? 'take-right' : 'take-left', channels:2};
  return null;
}
/** The copy made before (switched off) can simply be switched on again here: its bytes are reachable and playable. */
const reusable = item => { const p = item?.playback; return S.valid(p) && M.canPlayCopy(p.type) && !!(M.playbackBlob(item) || (p.r2Key && item.cloud)); };
/** Why fix() cannot run for this take here, or ''. (No longer "this browser cannot play FLAC": a WAV copy is made.) */
function blocked(item) {
  const cant = unreadable(item); if (cant) return cant;
  const p = item.playback;
  // A FLAC copy made on another device sits in the cloud; a second copy would leave it behind in storage.
  if (S.valid(p) && p.r2Key && !M.canPlayCopy(p.type)) return '다른 기기에서 FLAC으로 고친 파일이 있는데, 이 기기의 브라우저는 FLAC을 재생하지 못해요. 그 기기에서 들어 주세요.';
  if (item.cloud && !window.vzipCloudSignedIn?.()) return '로그인해야 고칠 수 있어요.';
  if (item.cloud && window.VZIP_SNAPSHOT_REVISION_ENABLED === true) return '지금 클라우드 저장 방식에서는 아직 고칠 수 없어요.';
  if (item.cloud && !window.VzipR2?.configured?.()) return '클라우드 저장소(R2)가 없어 고칠 수 없어요.';
  return '';
}
/** Make (or switch back on) the both-ears copy. onStep(stage, fraction) for progress. Throws when nothing changed. */
async function fix(item, {signal, onStep = () => {}, probe = null} = {}) {
  const why = blocked(item); if (why) throw Error(why);
  if (busy.has(item.id)) throw Error('이미 고치는 중이에요.');
  busy.add(item.id); M.holdBackup(true);
  const step = (stage, x = null) => { try { onStep(stage, x); } catch {} };
  try {
    // Made before and switched off: on again (its bytes are already here or in the cloud), once it plays here.
    const old = item.playback;
    if (reusable(item)) {
      let next = {...old, on:true};
      step('playable');
      const here = M.playbackBlob(item);
      if (here) await playableBlob(here, {probe, signal}); else await playable(await window.VzipR2.url(old.r2Key), {probe, signal});
      if (item.cloud && !old.r2Key) { step('upload', 0); const up = await M.uploadPlayback(item, M.playbackBlob(item), {signal, onProgress:p => step('upload', p / 100)}); next = {...next, storageProvider:'r2', r2Key:up.key}; }
      step('save'); return await M.savePlayback(item, next);
    }
    step('read');
    const bytes = await readBytes(item, signal);
    if (signal?.aborted) throw stop();
    const rate = S.nativeRate(new Uint8Array(bytes)) || 48000;
    step('decode');
    let buf = await decode(bytes, rate, signal);
    const v = remember(item, S.verdict(channelsOf(buf)));
    if (!v.oneSided) throw Object.assign(Error(v.channels < 2 ? '한 채널 녹음이라 이미 양쪽으로 들려요.' : '양쪽 모두 소리가 있어서 고치지 않았어요.'), {code:'not-one-sided'});
    const mono = S.liveSide(channelsOf(buf), v.side); buf = null;
    const bits = S.bitsFor(mono), type = M.copyType(), check = () => { if (signal?.aborted) throw stop(); };
    let copy, info;
    if (type === S.FLAC) {
      const wav = new Blob([S.pcmWav(mono, rate, bits)], {type:'audio/wav'}), F = await flac();
      step('encode', 0);
      const out = await F.encodeWav(wav, {check, onProgress:x => step('encode', x)});
      if (!out) throw Error('FLAC 파일을 만들지 못했어요.');
      // Decode the FLAC again and compare every sample before keeping it (the same proof as WAV → FLAC imports).
      step('verify');
      await F.verify(out.blob, wav, out.info, {check});
      copy = new Blob([out.blob], {type:S.FLAC}); info = {bits, frames:out.info.frames};
    } else {
      // This browser cannot play FLAC (iPhone Safari): a WAV copy, 16-bit PCM or 32-bit float (one-side-model.js).
      step('encode', 0);
      const wavBits = bits === 16 ? 16 : 32, bytes = S.wavCopy(mono, rate, wavBits);
      check(); step('verify');
      sameWav(bytes, mono, wavBits, rate);
      copy = new Blob([bytes], {type:S.WAV}); info = {bits:wavBits, frames:mono.length};
    }
    // Played here before anything is saved or uploaded: a copy this browser cannot play is not kept (the original plays).
    check(); step('playable');
    await playableBlob(copy, {probe, signal});
    let next = S.copyInfo({side:v.side, rate, ...info, size:copy.size, type});
    if (item.cloud) {
      step('upload', 0);
      const up = await M.uploadPlayback(item, copy, {signal, onProgress:p => step('upload', p / 100)});
      next = {...next, storageProvider:'r2', r2Key:up.key};
    }
    check(); step('save');
    // A take only on this device keeps the copy here; the background backup sends it after the original.
    return await M.savePlayback(item, next, {blob:item.local ? copy : null});
  } finally { busy.delete(item.id); M.holdBackup(false); }
}
async function undo(item) {
  if (!S.valid(item.playback)) return null;
  if (item.cloud && !window.vzipCloudSignedIn?.()) throw Error('로그인해야 바꿀 수 있어요.');
  return M.savePlayback(item, {...item.playback, on:false});
}
const stepText = (stage, x) => ({read:'파일 읽는 중', decode:'소리 읽는 중', encode:fmtName(M.copyType()) + ' 만드는 중', verify:'원본과 같은지 확인 중', playable:'이 기기에서 재생되는지 확인 중', upload:'클라우드에 올리는 중', save:'저장하는 중'})[stage] + (x != null && x > 0 ? ' ' + Math.round(x * 100) + '%' : '') + '…';
/** Extra bytes the fix will take, in the format this device makes (0 when the earlier copy is just switched on again).
 * The take's own sample rate when the check read it (else 48 kHz); a WAV copy is counted as float (the usual case). */
const estimate = item => reusable(item) ? 0 : S.estimateBytes(Number(item.durationSeconds) || 0, knownOf(item)?.rate || 48000, undefined, M.copyType());
const cloudWord = item => item.cloud || window.vzipCloudSignedIn?.() ? '이 기기와 클라우드에 저장돼요' : '이 기기에 저장돼요 (로그인하면 클라우드에도 올라가요)';
const confirmOne = item => V.confirm('양쪽으로 고치기',
  (reusable(item) ? '전에 만든 양쪽 귀 파일로 다시 바꿔요. 원본 파일은 그대로예요.\n\n' : '원본 파일은 그대로 두고, 양쪽 귀로 들리는 무손실 파일(' + fmtName(M.copyType()) + ')을 하나 더 만들어요.\n\n') +
  cloudWord(item) + (estimate(item) ? ' · 약 ' + mb(estimate(item)) + ' 더 써요.' : '.') +
  '\n날짜·곡·연습 기록·분석은 그대로예요. 언제든 원본으로 되돌릴 수 있어요.', {ok:'고치기'});

/* ---------- 녹음 화면: the row under the player and the quiet check under 자세히 ---------- */
/** host: {row, quiet} elements of app/recording-detail.js; get() → the current item; reload(item) after a change. */
function wireTake({row, quiet, get, reread}) {
  let state = '', note = '', ctl = null;
  const paint = () => {
    if (!row.isConnected) return;
    const item = get(), p = item.playback, on = S.active(p), v = knownOf(item), why = blocked(item), cant = unreadable(item);
    row.className = 'vz-oneside'; quiet.hidden = true; quiet.innerHTML = '';
    if (state === 'fixing' || state === 'checking') {
      row.hidden = false;
      row.innerHTML = '<i class="ph ph-headphones" aria-hidden="true"></i><span class="vz-oneside-text" role="status" data-oneside-status>' + esc(note) + '</span>' +
        '<button type="button" class="vz-oneside-btn" data-oneside-stop>멈추기</button>';
      row.querySelector('[data-oneside-stop]').onclick = () => ctl?.abort();
      return;
    }
    if (on && !M.canPlayCopy(p.type)) {
      // Fixed on a device that plays FLAC; this browser does not, so the original plays here (the player falls back).
      row.hidden = false;
      row.innerHTML = '<i class="ph ph-ear" aria-hidden="true"></i><span class="vz-oneside-text" data-oneside-status>양쪽 귀로 고친 파일(' + fmtName(p.type) + ')은 이 기기에서 재생하지 못해 원본으로 들어요</span>' + formatHtml();
      return;
    }
    if (on) {
      row.hidden = false; row.classList.add('is-fixed');
      row.innerHTML = '<i class="ph ph-headphones" aria-hidden="true"></i><span class="vz-oneside-text" data-oneside-status>양쪽 귀로 고친 파일로 들어요</span>' +
        '<button type="button" class="vz-oneside-btn" data-oneside-undo>원본으로 듣기</button>' + formatHtml();
      row.querySelector('[data-oneside-undo]').onclick = runUndo;
      return;
    }
    if (v?.oneSided) {
      // One-sided: the fix button, or (when the fix cannot run here) the reason in its place. Never nothing.
      row.hidden = false;
      row.innerHTML = '<i class="ph ph-ear" aria-hidden="true"></i><span class="vz-oneside-text" data-oneside-status>' + esc(note || '한쪽 귀로만 들려요') + '</span>' +
        (why ? '<span class="vz-oneside-why" data-oneside-why>' + esc(why) + '</span>' : '<button type="button" class="vz-oneside-btn" data-oneside-fix>양쪽으로 고치기</button>') + formatHtml();
      row.querySelector('[data-oneside-fix]')?.addEventListener('click', runFix);
      return;
    }
    row.hidden = !note; row.innerHTML = note ? '<i class="ph ph-headphones" aria-hidden="true"></i><span class="vz-oneside-text" data-oneside-status>' + esc(note) + '</span>' + (v ? formatHtml() : '') : '';
    if (v) return;
    // Not known yet: the quiet check for every take this device can read (checking only reads, whatever the fix
    // needs); a take it cannot read says why instead.
    quiet.hidden = false;
    quiet.innerHTML = cant ? '<p class="vz-oneside-why is-quiet" data-oneside-why>' + esc(cant) + '</p>'
      : '<button type="button" class="vz-oneside-check" data-oneside-check>한쪽 귀로만 들리면 <span>· 확인하기</span></button>';
    quiet.querySelector('[data-oneside-check]')?.addEventListener('click', runCheck);
  };
  async function runCheck() {
    const item = get(); ctl = new AbortController(); state = 'checking'; note = '양쪽 소리를 확인하는 중…'; paint();
    try {
      const v = await check(item, {signal:ctl.signal});
      note = v.oneSided ? sideText(v.side) + '만 소리가 있어요. 한쪽 귀로만 들려요' : v.channels < 2 ? '한 채널 녹음이라 양쪽으로 들려요' : '양쪽 모두 소리가 있어요';
    } catch (e) { note = e.name === 'AbortError' ? '' : '확인하지 못했어요: ' + e.message; }
    state = ''; ctl = null; paint();
  }
  async function runFix() {
    const item = get(), probe = primeProbe(); // inside the tap (see playable)
    if (!await confirmOne(item)) return;
    ctl = new AbortController(); state = 'fixing'; note = '고치는 중…'; paint();
    try {
      await fix(item, {signal:ctl.signal, probe, onStep:(s, x) => { note = stepText(s, x); const el = row.querySelector('[data-oneside-status]'); if (el) el.textContent = note; }});
      state = ''; note = ''; V.toast('양쪽 귀로 들리게 고쳤어요. 원본은 그대로 있어요.');
      await reread();
    } catch (e) {
      state = ''; note = e.name === 'AbortError' ? '' : '고치지 못했어요. 원본으로 들어요: ' + e.message;
      if (e.code === 'not-one-sided' || e.code === 'not-playable') note = e.message;
      paint();
    } finally { ctl = null; }
  }
  async function runUndo() {
    const item = get(); row.querySelector('[data-oneside-undo]').disabled = true;
    try { await undo(item); note = ''; V.toast('원본으로 들어요. 고친 파일은 남겨 둬서 다시 바꿀 수 있어요.'); await reread(); }
    catch (e) { V.toast('바꾸지 못했어요: ' + e.message, 'error'); paint(); }
  }
  paint();
  return {paint, stop:() => ctl?.abort()};
}

/* ---------- 녹음 정리: find the one-sided takes, then fix them all after one confirmation ---------- */
let scan = null; // {state:'scanning'|'done'|'fixing', done, total, found:[item], skipped, failed:[], fixed, ctl}
function mountTidy(host, list) {
  if (!host) return;
  const candidates = () => list.filter(m => recordedHere(m) && !S.active(m.playback));
  const fixedCount = list.filter(m => S.active(m.playback)).length;
  const draw = () => {
    if (!host.isConnected) return;
    const head = '<div class="tidy-head"><h2 class="sec">양쪽 귀로 듣기</h2></div>';
    if (!scan) {
      const n = candidates().length;
      host.innerHTML = head + '<button type="button" class="card item vz-oneside-find" data-oneside-find' + (n ? '' : ' disabled') + '><span class="avatar"><i class="ph ph-headphones" aria-hidden="true"></i></span><span class="item-main"><span class="item-title">한쪽 귀로만 들리는 녹음 찾기</span>' +
        '<span class="item-sub">' + (n ? '앱에서 녹음한 ' + n + '개를 하나씩 확인해요 · 확인만 하고 바꾸지 않아요' : '확인할 녹음이 없어요') + (fixedCount ? ' · 고친 녹음 ' + fixedCount + '개' : '') + '</span></span><i class="ph ph-caret-right chev" aria-hidden="true"></i></button>';
      host.querySelector('[data-oneside-find]').onclick = startScan;
      return;
    }
    // The same rule as the 녹음 화면: a take that cannot be fixed here says why in its row and is not counted.
    const ready = scan.found.filter(m => !blocked(m)), total = ready.reduce((s, m) => s + estimate(m), 0);
    const working = scan.state === 'scanning' || scan.state === 'fixing';
    const pct = scan.total ? Math.round(scan.done / scan.total * 100) : 0;
    host.innerHTML = head + '<div class="card vz-oneside-card">' +
      (working ? '<p class="small vz-oneside-progress" role="status" data-oneside-progress>' + esc(scan.state === 'scanning' ? '확인하는 중 ' + Math.min(scan.total, scan.done + 1) + ' / ' + scan.total : '고치는 중 ' + Math.min(scan.total, scan.done + 1) + ' / ' + scan.total + (scan.step ? ' · ' + scan.step : '')) + '</p>' +
        '<div class="vz-oneside-bar" aria-hidden="true"><span style="width:' + pct + '%"></span></div><button type="button" class="btn ghost block" data-oneside-cancel>멈추기</button>'
        : '<p class="small" style="margin:0" data-oneside-summary>' + esc(scan.found.length ? '한쪽 귀로만 들리는 녹음 ' + scan.found.length + '개를 찾았어요.' : scan.fixed ? '' : '한쪽 귀로만 들리는 녹음이 없어요.') +
          (scan.fixed ? ' ' + esc('양쪽으로 고친 녹음 ' + scan.fixed + '개') : '') + (scan.stopped ? ' ' + esc('중간에 멈췄어요.') : '') + '</p>' +
          (scan.skipped ? '<p class="small muted" style="margin:0" data-oneside-skipped>' + esc('길거나 읽지 못한 녹음 ' + scan.skipped + '개는 건너뛰었어요.') + '</p>' : '') +
          (scan.failed.length ? '<p class="small vz-oneside-fail" style="margin:0" data-oneside-failed>' + esc(scan.failed.length + '개는 고치지 못해 원본으로 들어요: ' + scan.failed[0]) + '</p>' : '')) +
      '</div>' +
      (scan.found.length ? '<div class="vz-oneside-list" data-oneside-list>' + scan.found.map(m => '<div class="tidy-row" data-oneside-row="' + esc(m.id) + '"><div class="tidy-main">' + V.mediaMini(m) +
        '<p class="small muted tidy-why">' + esc(sideText(knownOf(m)?.side) + '만 소리 · ' + (blocked(m) || (estimate(m) ? '약 ' + mb(estimate(m)) : '전에 만든 파일로 다시 바꿔요'))) + '</p></div></div>').join('') + '</div>' +
        (working ? '' : ready.length ? '<button type="button" class="btn block vz-oneside-all" data-oneside-all>' + esc('모두 양쪽으로 고치기 (' + ready.length + '개 · 약 ' + mb(total) + ' 더 써요)') + '</button>'
          : '<p class="small vz-oneside-why" data-oneside-why>' + esc('이 기기에서는 고칠 수 없어요: ' + blocked(scan.found[0])) + '</p>') : '') +
      (scan.state === 'scanning' || !scan.total ? '' : formatHtml()) +
      (working ? '' : '<button type="button" class="vz-oneside-again" data-oneside-again>다시 찾기</button>');
    host.querySelector('[data-oneside-cancel]')?.addEventListener('click', () => scan?.ctl?.abort());
    host.querySelector('[data-oneside-all]')?.addEventListener('click', fixAll);
    host.querySelector('[data-oneside-again]')?.addEventListener('click', () => { scan = null; startScan(); });
    const rows = host.querySelector('[data-oneside-list]');
    if (rows) { V.wireMedia?.(rows, scan.found); rows.addEventListener('click', e => e.stopPropagation()); } // the tidy screen's own rows are wired by it
  };
  const progress = () => {
    const p = host.querySelector('[data-oneside-progress]'), bar = host.querySelector('.vz-oneside-bar span');
    if (!p) return draw();
    p.textContent = scan.state === 'scanning' ? '확인하는 중 ' + Math.min(scan.total, scan.done + 1) + ' / ' + scan.total : '고치는 중 ' + Math.min(scan.total, scan.done + 1) + ' / ' + scan.total + (scan.step ? ' · ' + scan.step : '');
    if (bar) bar.style.width = (scan.total ? Math.round(scan.done / scan.total * 100) : 0) + '%';
  };
  async function startScan() {
    const items = candidates(); if (!items.length) return;
    scan = {state:'scanning', done:0, total:items.length, found:[], skipped:0, failed:[], fixed:0, ctl:new AbortController()};
    V.setGuard(() => scan?.state === 'scanning' ? '녹음을 확인하는 중이에요. 나가면 확인을 멈춰요. 나갈까요?' : '');
    draw();
    for (const m of items) {
      if (scan.ctl.signal.aborted || !host.isConnected) { scan.stopped = true; break; }
      progress();
      try { const v = knownOf(m) || await check(m, {signal:scan.ctl.signal}); if (v.oneSided) scan.found.push(m); }
      catch (e) { if (e.name === 'AbortError') { scan.stopped = true; break; } scan.skipped++; }
      scan.done++;
    }
    if (!host.isConnected) scan.ctl.abort();
    scan.state = 'done'; scan.ctl = null; V.setGuard(null); draw();
  }
  async function fixAll() {
    const items = scan.found.filter(m => !blocked(m)), total = items.reduce((s, m) => s + estimate(m), 0);
    const why = scan.found.length && !items.length ? blocked(scan.found[0]) : '';
    if (why) { V.toast(why, 'error'); return; }
    const probe = primeProbe(); // inside the tap (see playable)
    const ok = await V.confirm('모두 양쪽으로 고치기', '녹음 ' + items.length + '개를 양쪽 귀로 들리게 고칠까요?\n\n원본 파일은 그대로 두고, 무손실 파일(' + fmtName(M.copyType()) + ')을 하나씩 더 만들어 ' +
      (window.vzipCloudSignedIn?.() ? '이 기기와 클라우드에 저장해요' : '이 기기에 저장해요') + ' · 약 ' + mb(total) + ' 더 써요.\n날짜·곡·연습 기록·분석은 그대로예요. 녹음 화면에서 언제든 원본으로 되돌릴 수 있어요.', {ok:items.length + '개 고치기'});
    if (!ok || !host.isConnected) return;
    Object.assign(scan, {state:'fixing', done:0, total:items.length, failed:[], fixed:0, stopped:false, step:'', ctl:new AbortController()});
    V.setGuard(() => scan?.state === 'fixing' ? '고치는 중이에요. 나가면 남은 녹음은 고치지 않아요 (원본은 그대로예요). 나갈까요?' : '');
    draw();
    const done = new Set();
    for (const m of items) {
      if (scan.ctl.signal.aborted || !host.isConnected) { scan.stopped = true; break; }
      scan.step = ''; progress();
      try { await fix(m, {signal:scan.ctl.signal, probe, onStep:(s, x) => { scan.step = stepText(s, x); progress(); }}); scan.fixed++; done.add(m.id); }
      catch (e) { if (e.name === 'AbortError') { scan.stopped = true; break; } scan.failed.push(M.label(m) + ': ' + e.message); }
      scan.done++;
    }
    if (!host.isConnected) scan.ctl.abort();
    scan.found = scan.found.filter(m => !done.has(m.id));
    scan.state = 'done'; scan.ctl = null; scan.step = ''; V.setGuard(null);
    V.toast(scan.fixed + '개를 양쪽으로 고쳤어요.' + (scan.failed.length ? ' ' + scan.failed.length + '개는 원본으로 들어요.' : ''), scan.failed.length ? 'error' : undefined);
    M.invalidate();
    try { list = await M.list(); } catch {}
    draw();
  }
  // A scan or fix still running from an earlier visit is shown (the loop stops when the screen goes; see above).
  if (scan && (scan.state === 'scanning' || scan.state === 'fixing')) scan.ctl?.abort();
  if (scan) scan.found = scan.found.map(m => list.find(x => String(x.id) === String(m.id))).filter(m => m && !S.active(m.playback));
  // Coming back: takes still waiting for a fix stay listed; otherwise the search starts again from its button.
  if (scan && !scan.found.length) scan = null;
  draw();
}

V.oneSide = {check, fix, undo, knownOf, blocked, unreadable, formatText, wireTake, mountTidy, recordedHere, reset:() => { scan = null; known.clear(); }};
})();
