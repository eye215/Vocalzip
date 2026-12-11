/* 피아노 멜로디 (song page › 음원 tab, beside MR 반주): the sung part of the song's converted score (app/score-omr.js →
 * omr.mxl, read through VZ.vocalRangeLoadScore) played on the piano (app/piano.js), like any track in a playlist.
 * - Shown only when the song has a converted score the app can read; a song with score files that are not converted
 *   gets one line pointing to 악보 › 음표로 변환; a song without score files shows nothing.
 * - Made on this device: VzipScoreNotes (app/score-notes-model.js) → VzipPiano.render (OfflineAudioContext, mono
 *   22.05 kHz) → a WAV blob kept in memory only (a few at most). Never in vocalzip_media_v1, the cloud, R2 or the
 *   payload; not a recording, no media row, not counted, nothing written to the user's data.
 * - 키 (semitones) and 속도 (0.5–1.25×) render again; 반복 loops a measure range; 마디로 이동 jumps; 멜로디만 /
 *   멜로디 + 피아노 반주 (the second only when the score has a piano part).
 * - Plays through an <audio> element (keeps going with the screen off), with Media Session metadata
 *   "<곡> · 피아노 멜로디". 이어 듣기 queues the piano melodies of the songs sung most in the last 14 days
 *   (app/piano-queue-model.js); the lock screen's ⏮ ⏭ move through it, and the next one is made while one plays.
 * - Leaving the song pages pauses it (a recording or a practice should not start over a playing melody).
 *   VZ.renderSongPiano(host, song) */
(() => {
'use strict';
const VZ = window.VZ, P = window.VzipPiano, N = window.VzipScoreNotes, R = window.VzipScoreRange, Q = window.VzipPianoQueue;
/** 악보 내 버전 (app/my-score-model.js), read when used: the fixed measures and the 연습키. */
const MY = () => window.VzipMyScore || null;
if (!VZ || !P || !N || !R) return;
const esc = VZ.esc;
const clock = t => VZ.clock ? VZ.clock(t) : Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
const SPEEDS = [.5, .6, .75, .9, 1, 1.1, 1.25];
const KEY_MIN = -6, KEY_MAX = 6;
const KEY_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const keyLabel = n => n ? (n > 0 ? '+' : '−') + Math.abs(n) : '원키';
const speedLabel = s => (Math.round(s * 100) / 100) + '×';
const songOf = id => VZ.song?.(id) || null;

/* ---------- what is kept, in memory only ---------- */
const tracks = new Map(); // render key → {url, duration}; at most KEEP, the oldest let go
const KEEP = 4;
const scores = new Map(); // song id → Promise<found>
const notes = new Map(); // score id|job → Promise<{r, key}>
const opts = new Map(); // song id → {transpose, speed, accomp, loop, mine, practiceKey}
/** 키 starts at the song's 연습키 (연습키 − 원키, VzipMyScore.transposeOf) and can still be changed; 내 버전 is used when the
 * song has one (mine:false = 원본). */
const optsOf = id => {
  if (!opts.has(id)) {
    let t = 0; try { t = MY()?.transposeOf(VZ.db, id) || 0; } catch {}
    t = Math.max(KEY_MIN, Math.min(KEY_MAX, Math.round(t)));
    opts.set(id, {transpose:t, speed:1, accomp:false, loop:null, mine:true, practiceKey:t});
  }
  return opts.get(id);
};
const versionFor = (song, scoreId) => { try { return MY()?.versionOf(VZ.db, song.id, scoreId) || null; } catch { return null; } };
function remember(key, entry) {
  tracks.set(key, entry);
  for (const [k, v] of [...tracks]) {
    if (tracks.size <= KEEP) break;
    if (v.url === player.entry?.url || k === key) continue; // never the one playing or the one just made
    tracks.delete(k); try { URL.revokeObjectURL(v.url); } catch {}
  }
}

/* ---------- the converted score of a song ---------- */
const cloudReady = () => !!(window.VzipR2?.enabled?.() && window.VzipR2.omr && VZ.vocalRangeLoadScore);
const scoreFiles = song => (song?.scores || []).filter(s => s && s.id && s.r2Key);
/** {state:'none'} no score file · {state:'offline'} files but no cloud · {state:'not-converted'} · {state:'ready', score, job, partId} */
function findScore(song) {
  const files = scoreFiles(song);
  if (!files.length) return Promise.resolve({state:'none'});
  if (!cloudReady()) return Promise.resolve({state:'offline'});
  const sig = song.id + '|' + files.map(s => s.id).join(',') + '|' + (song.vocalRange?.scoreId || '') + (song.vocalRange?.partId || '');
  const hit = scores.get(song.id);
  if (hit && hit.sig === sig && Date.now() - hit.at < 60000) return hit.promise;
  const ref = song.vocalRange?.source === 'score' ? song.vocalRange : null;
  const promise = (async () => {
    const ordered = [...files].sort((a, b) => (b.id === ref?.scoreId) - (a.id === ref?.scoreId));
    for (const score of ordered.slice(0, 4)) {
      const job = await window.VzipR2.omr.status(score.id).catch(() => null);
      if (job && job.status === 'done' && job.resultKey) return {state:'ready', score, job, partId:ref?.scoreId === score.id ? ref.partId || '' : ''};
    }
    return {state:'not-converted'};
  })();
  scores.set(song.id, {sig, at:Date.now(), promise});
  promise.catch(() => scores.delete(song.id));
  return promise;
}
function readNotes(found) {
  const key = found.score.id + '|' + (found.job.id || '') + '|' + (found.job.finished || '') + '|' + found.partId;
  if (!notes.has(key)) {
    const p = (async () => {
      const loaded = await VZ.vocalRangeLoadScore(found.score);
      if (!loaded.xml) throw Error('악보가 음표로 변환되지 않았어요.');
      const r = N.read(loaded.xml, {partId:found.partId, accompaniment:true});
      if (!r.part || !r.part.events.length) throw Error('악보에서 노래 파트의 음표를 찾지 못했어요.');
      let key0 = null; try { key0 = R.readKey(loaded.xml); } catch {}
      return {r, key, scoreKey:key0};
    })();
    notes.set(key, p); p.catch(() => notes.delete(key));
  }
  return notes.get(key);
}
/** The track for a song with its current options: {url, duration, model, ...}; made when not kept yet. */
async function build(song, onProgress) {
  const found = await findScore(song);
  if (found.state !== 'ready') throw Error(found.state === 'offline' ? '로그인하고 클라우드에 올라간 악보에서 만들 수 있어요.' : '악보가 음표로 변환되지 않았어요.');
  const {r, key, scoreKey} = await readNotes(found), o = optsOf(song.id);
  const accomp = !!(o.accomp && r.accompaniment);
  // 내 버전: the fixed measures replace the converted ones (the converted file itself is never changed).
  const version = versionFor(song, found.score.id), mine = !!(o.mine && version);
  const model = mine ? MY().apply(r.part, version) : r.part;
  const k = [key, r.pick, o.transpose, o.speed, accomp ? 1 : 0, mine ? 'v' + version.updatedAt + ':' + Object.keys(version.measures).length : 'o'].join('|');
  const base = {songId:song.id, model, hasAccompaniment:!!r.hasAccompaniment, partName:r.part.part, scoreKey, transpose:o.transpose, speed:o.speed, accomp, guessed:!!r.guessed, mine, hasVersion:!!version};
  if (tracks.has(k)) return {...base, ...tracks.get(k), k};
  let events = N.seconds(model).map(e => ({midi:e.midi, t:e.t, dur:e.dur}));
  if (accomp) events = events.concat(N.seconds({...r.accompaniment, tempo:r.part.tempo}).map(e => ({midi:e.midi, t:e.t, dur:e.dur, vel:.5})));
  const buffer = await P.render(events, {sampleRate:22050, tempoScale:o.speed, transpose:o.transpose, onProgress});
  const url = URL.createObjectURL(P.wav(buffer)), entry = {url, duration:buffer.duration};
  remember(k, entry);
  return {...base, ...entry, k};
}

/* ---------- the one player ---------- */
const player = {audio:null, entry:null, queue:[], qi:-1, token:{}, host:null, busy:false, error:''};
const SILENT = (() => { try { return URL.createObjectURL(P.wav({sampleRate:8000, getChannelData:() => new Float32Array(80)})); } catch { return ''; } })();
function audioEl() {
  if (player.audio) return player.audio;
  const a = player.audio = document.createElement('audio');
  a.preload = 'auto'; a.setAttribute('playsinline', ''); a.dataset.pianoAudio = '';
  a.addEventListener('timeupdate', onTime);
  a.addEventListener('play', () => { claim(); paint(); });
  a.addEventListener('pause', () => { lockState(); paint(); });
  a.addEventListener('ended', () => { lockState(); paint(); if (player.queue.length && player.qi < player.queue.length - 1) go(player.qi + 1); });
  a.addEventListener('loadedmetadata', () => lockPosition());
  return a;
}
const playing = () => !!(player.audio && player.entry && !player.audio.paused);
/** A tap that will play after an await: start the element now on a silent clip (iPhone Safari lets it play later). */
function unlock() { const a = audioEl(); if (a.src || !SILENT) return; try { a.src = SILENT; const p = a.play(); p?.then?.(() => { if (!player.entry) a.pause(); }).catch(() => {}); } catch {} }
const loopRange = entry => {
  const l = optsOf(entry.songId).loop; if (!l) return null;
  const m = entry.model, from = N.measureStart(m, l.from), next = m.measures[m.measures.findIndex(x => x.no === String(l.to)) + 1];
  if (from == null) return null;
  const k = {tempoScale:entry.speed};
  return {from:N.timeAt(m, from, k), to:next ? N.timeAt(m, next.start, k) : entry.duration};
};
function onTime() {
  const a = player.audio, e = player.entry; if (!a || !e) return;
  const loop = loopRange(e);
  if (loop && !a.paused && a.currentTime >= loop.to - .03) a.currentTime = loop.from;
  lockPosition(); paintTime();
}
/** Plays `entry` from `at` seconds (its own time). */
function start(entry, at = 0, autoplay = true) {
  const a = audioEl();
  const wasSame = player.entry && player.entry.url === entry.url;
  player.entry = entry;
  if (!wasSame) { a.src = entry.url; }
  const seek = () => { try { a.currentTime = Math.max(0, Math.min(entry.duration - .05, at)); } catch {} };
  if (a.readyState >= 1) seek(); else a.addEventListener('loadedmetadata', seek, {once:true});
  if (autoplay) { const p = a.play(); p?.catch?.(error => { player.error = error?.name === 'NotAllowedError' ? '재생 버튼을 한 번 더 눌러 주세요.' : '재생하지 못했어요.'; paint(); }); }
  else a.pause();
  paint(); preloadNext();
}
async function playSong(song, {at = null, keepBeat = false, autoplay = true} = {}) {
  if (player.busy) return;
  const before = player.entry && player.entry.songId === song.id ? player.entry : null;
  const beat = keepBeat && before ? N.beatAt(before.model, player.audio.currentTime, {tempoScale:before.speed}) : null;
  player.busy = true; player.busySong = song.id; player.error = ''; player.progress = null; paint();
  const slow = setTimeout(() => { player.progress = player.progress ?? 0; paint(); }, 500);
  try {
    const entry = await build(song, p => { player.progress = p; paintProgress(); });
    const from = beat != null ? N.timeAt(entry.model, beat, {tempoScale:entry.speed}) : at ?? (before && before.k === entry.k ? player.audio.currentTime : 0);
    player.busy = false;
    start(entry, from, autoplay);
  } catch (error) { player.busy = false; player.error = error?.message || String(error); paint(); }
  finally { clearTimeout(slow); player.progress = null; paintProgress(); }
}
function toggle(song) {
  const a = audioEl();
  if (player.entry && player.entry.songId === song.id) {
    if (!a.paused) { a.pause(); return; }
    const o = optsOf(song.id), k = player.entry;
    if (k.transpose === o.transpose && k.speed === o.speed && k.accomp === !!(o.accomp && k.hasAccompaniment) && k.mine === !!(o.mine && versionFor(song, host()?.dataset.scoreId || '')) && !versionChanged(song, k)) { a.play().catch(() => {}); return; }
  }
  if (!player.queue.some(x => x === song.id)) { player.queue = []; player.qi = -1; }
  unlock(); playSong(song);
}
const host = () => view();
/** The 내 버전 was saved again since this track was made. */
const versionChanged = (song, entry) => { const v = versionFor(song, host()?.dataset.scoreId || ''); return !!(entry.mine && v && !entry.k.includes('v' + v.updatedAt + ':')); };
/** After a 키 / 속도 / 반주 / 원본·내 버전 change: make it again and carry on from the same place in the music. */
function changed(song) {
  if (player.entry?.songId !== song.id) { paint(); return; }
  const was = playing();
  if (was) unlock();
  playSong(song, {keepBeat:true, autoplay:was});
}

/* ---------- 이어 듣기 ---------- */
async function queueFor(song) {
  if (!Q) return [song.id];
  const M = VZ.media;
  const ranked = Q.rank({songs:VZ.db.songs || [], practices:VZ.db.practices || [], media:M?.cached?.() || [], today:VZ.today(), days:14, dateOf:m => M?.dateOf?.(m) || '', current:song.id});
  const out = [];
  for (const {songId} of ranked.slice(0, 8)) {
    const s = songOf(songId); if (!s) continue;
    const found = await findScore(s).catch(() => ({state:'error'}));
    if (found.state === 'ready') out.push(songId);
    if (out.length >= 5) break;
  }
  if (!out.includes(song.id)) out.unshift(song.id);
  return out;
}
async function startQueue(song) {
  unlock();
  player.queueBusy = true; paint();
  try { player.queue = await queueFor(song); } finally { player.queueBusy = false; }
  player.qi = Math.max(0, player.queue.indexOf(song.id));
  go(player.qi);
}
function go(i) {
  if (i < 0 || i >= player.queue.length) return;
  player.qi = i;
  const s = songOf(player.queue[i]); if (!s) return;
  playSong(s, {at:0});
}
function preloadNext() {
  const id = player.queue[player.qi + 1]; if (!id) return;
  const s = songOf(id); if (s) setTimeout(() => build(s).catch(() => {}), 1500);
}

/* ---------- lock screen · 제어 센터 (Media Session, shared through VZ.mediaSessionOwner) ---------- */
const ms = navigator.mediaSession || null;
const ours = () => !!ms && VZ.mediaSessionOwner === player.token;
const on = (action, fn) => { try { ms.setActionHandler(action, fn); } catch {} };
function claim() {
  if (!ms || !player.entry) return;
  VZ.mediaSessionOwner = player.token;
  const song = songOf(player.entry.songId);
  try { ms.metadata = new MediaMetadata({title:(song?.title || '곡') + ' · 피아노 멜로디', artist:'VOCAL.zip', album:'VOCAL.zip', artwork:[{src:'apple-touch-icon.png', sizes:'180x180', type:'image/png'}]}); } catch {}
  on('play', () => player.audio?.play().catch(() => {}));
  on('pause', () => player.audio?.pause());
  on('seekto', d => { if (Number.isFinite(d?.seekTime) && player.audio) player.audio.currentTime = d.seekTime; });
  on('previoustrack', player.qi > 0 ? () => go(player.qi - 1) : null);
  on('nexttrack', player.qi >= 0 && player.qi < player.queue.length - 1 ? () => go(player.qi + 1) : null);
  lockState(); lockPosition();
}
function lockState() { if (ours()) try { ms.playbackState = player.audio?.paused ? 'paused' : 'playing'; } catch {} }
function lockPosition() {
  if (!ours() || typeof ms.setPositionState !== 'function' || !player.audio) return;
  const d = player.audio.duration; if (!(d > 0) || !Number.isFinite(d)) return;
  try { ms.setPositionState({duration:d, position:Math.max(0, Math.min(d, player.audio.currentTime || 0)), playbackRate:1}); } catch {}
}
function release() {
  if (!ours()) return;
  VZ.mediaSessionOwner = null;
  try { ms.metadata = null; ms.playbackState = 'none'; } catch {}
  for (const a of ['play', 'pause', 'seekto', 'previoustrack', 'nexttrack']) on(a, null);
}
// Leaving the song pages pauses the melody (a recording or a practice may start next).
window.addEventListener('hashchange', () => { if (!/^#\/song\//.test(location.hash) && player.audio && !player.audio.paused) { player.audio.pause(); release(); } });

/* ---------- drawing ---------- */
const view = () => player.host?.isConnected ? player.host : null;
function rowHtml(song, found) {
  return '<section class="vz-piano" aria-label="피아노 멜로디" data-piano-track>' +
    '<div class="vz-piano-row"><button type="button" class="vz-piano-play" data-piano-play aria-label="피아노 멜로디 재생"><i class="ph-fill ph-play" aria-hidden="true"></i></button>' +
    '<div class="vz-piano-name"><strong><i class="ph ph-piano-keys" aria-hidden="true"></i>피아노 멜로디</strong><small data-piano-sub>악보 노래 파트에서 만들어요</small></div>' +
    '<button type="button" class="icon-btn vz-piano-queue-btn" data-piano-queue aria-label="피아노 멜로디 이어 듣기"><i class="ph ph-playlist" aria-hidden="true"></i></button></div>' +
    '<div class="vz-piano-version-box" data-piano-version hidden></div>' +
    '<div class="vz-piano-panel" data-piano-panel hidden>' +
      '<div class="vz-piano-bar"><input type="range" data-piano-seek min="0" max="1" step="0.1" value="0" aria-label="재생 위치"><span class="vz-piano-band" data-piano-band hidden></span></div>' +
      '<div class="vz-piano-times"><span data-piano-now>0:00</span><span data-piano-loop-label></span><span data-piano-dur>0:00</span></div>' +
      '<div class="vz-piano-controls">' +
        '<button type="button" data-piano-key><b>키</b><small data-piano-key-value>원키</small></button>' +
        '<button type="button" data-piano-speed><b>속도</b><small data-piano-speed-value>1×</small></button>' +
        '<button type="button" data-piano-loop><b>반복</b><small data-piano-loop-value>끔</small></button>' +
        '<button type="button" data-piano-jump><b>마디로</b><small>이동</small></button></div>' +
      '<div data-piano-mix></div>' +
      '<p class="vz-piano-hint" data-piano-tempo-note hidden>악보에 빠르기가 없어 ♩=100으로 쳐요.</p>' +
    '</div>' +
    '<div class="vz-piano-queue" data-piano-queue-card hidden></div>' +
    '<p class="vz-piano-foot">이 기기에서 악보로 만든 소리예요. 클라우드에 올리지 않고 녹음 개수·용량에도 안 들어가요. 악보가 바뀌면 다시 만들어요.</p>' +
    '</section>';
}
function paintProgress() {
  const host = view(); if (!host) return;
  const sub = host.querySelector('[data-piano-sub]'); if (!sub) return;
  if (player.busy && player.busySong === host.dataset.songId && player.progress != null) sub.textContent = '피아노 소리 만드는 중 ' + Math.round(player.progress * 100) + '%';
}
function paintTime() {
  const host = view(), e = player.entry; if (!host || !e || e.songId !== host.dataset.songId) return;
  const a = player.audio, t = a?.currentTime || 0, seek = host.querySelector('[data-piano-seek]');
  const m = N.measureAt(e.model, N.beatAt(e.model, t, {tempoScale:e.speed}));
  host.querySelector('[data-piano-now]').textContent = clock(t) + (m ? ' · ' + m.no + '마디' : '');
  if (seek && document.activeElement !== seek) { seek.max = String(Math.max(.1, e.duration)); seek.value = String(t); }
}
function paint() {
  const host = view(); if (!host) return;
  const song = songOf(host.dataset.songId); if (!song) return;
  const mine = player.entry && player.entry.songId === song.id, o = optsOf(song.id), e = mine ? player.entry : null;
  const isPlaying = mine && playing();
  const btn = host.querySelector('[data-piano-play]');
  if (!btn) return;
  btn.innerHTML = player.busy && player.busySong === song.id ? '<i class="ph ph-spinner-gap vz-piano-spin" aria-hidden="true"></i>' : '<i class="ph-fill ph-' + (isPlaying ? 'pause' : 'play') + '" aria-hidden="true"></i>';
  btn.setAttribute('aria-label', isPlaying ? '피아노 멜로디 일시 정지' : '피아노 멜로디 재생');
  btn.setAttribute('aria-pressed', String(isPlaying));
  host.querySelector('[data-piano-track]').classList.toggle('is-playing', !!isPlaying);
  const sub = host.querySelector('[data-piano-sub]');
  if (player.error && (!player.entry || mine)) sub.textContent = player.error;
  else if (player.busy && player.busySong === song.id) sub.textContent = player.progress != null ? '피아노 소리 만드는 중 ' + Math.round(player.progress * 100) + '%' : '피아노 소리 만드는 중…';
  else if (e) {
    const lead = [e.hasVersion ? (e.mine ? '내 버전' : '원본') : '', e.transpose && e.transpose === o.practiceKey ? '연습 키 ' + keyLabel(e.transpose) : ''].filter(Boolean);
    // With 내 버전 / 연습키 in front the line stays short enough for a phone.
    sub.textContent = lead.length ? [...lead, (e.partName ? '"' + e.partName + '"' : '노래') + ' 파트', clock(e.duration)].join(' · ') : '악보 ' + (e.partName ? '"' + e.partName + '" ' : '노래 ') + '파트에서 만듦 · ' + clock(e.duration);
  }
  else sub.textContent = '악보 노래 파트에서 만들어요';
  paintVersion(host, song, o);
  const panel = host.querySelector('[data-piano-panel]');
  panel.hidden = !e;
  if (e) {
    host.querySelector('[data-piano-dur]').textContent = clock(e.duration);
    const names = e.scoreKey ? String(e.scoreKey.likely === 'minor' ? e.scoreKey.minor : e.scoreKey.major).split('/') : [], orig = names.length ? names[e.scoreKey.fifths < 0 ? names.length - 1 : 0] : ''; // E♭ major reads Eb, not D#
    host.querySelector('[data-piano-key-value]').textContent = keyLabel(o.transpose) + (orig ? ' (원키 ' + orig + ')' : '');
    host.querySelector('[data-piano-speed-value]').textContent = speedLabel(o.speed);
    host.querySelector('[data-piano-loop-value]').textContent = o.loop ? o.loop.from + (o.loop.to !== o.loop.from ? '–' + o.loop.to : '') + '마디' : '끔';
    host.querySelector('[data-piano-loop-label]').textContent = o.loop ? '반복 ' + o.loop.from + (o.loop.to !== o.loop.from ? '–' + o.loop.to : '') + '마디' : '';
    const band = host.querySelector('[data-piano-band]'), lr = loopRange(e);
    band.hidden = !lr;
    if (lr) { band.style.left = (lr.from / e.duration * 100) + '%'; band.style.width = Math.max(1, (lr.to - lr.from) / e.duration * 100) + '%'; }
    host.querySelector('[data-piano-tempo-note]').hidden = !e.model.tempoDefault;
    const mix = host.querySelector('[data-piano-mix]');
    mix.innerHTML = e.hasAccompaniment
      ? '<div class="seg vz-piano-mix" role="group" aria-label="들을 소리"><button type="button" data-piano-mix-choice="melody" aria-pressed="' + !o.accomp + '">멜로디만</button><button type="button" data-piano-mix-choice="accomp" aria-pressed="' + !!o.accomp + '">멜로디 + 피아노 반주</button></div>'
      : '<p class="vz-piano-hint">악보에 피아노 파트가 있을 때만 반주도 같이 쳐요.</p>';
    mix.querySelectorAll('[data-piano-mix-choice]').forEach(b => b.onclick = () => { const want = b.dataset.pianoMixChoice === 'accomp'; if (o.accomp === want) return; o.accomp = want; changed(song); });
    paintTime();
  }
  paintQueue(host, song);
}
/** 원본 / 내 버전 (only when the song's score has a 내 버전) and the line about the 연습키. */
function paintVersion(host, song, o) {
  const box = host.querySelector('[data-piano-version]'); if (!box) return;
  const has = !!versionFor(song, host.dataset.scoreId || '');
  const keyNote = o.practiceKey ? '<p class="vz-piano-hint" data-piano-practice-key>키는 연습 키(나의 레퍼토리 › 키 정보에 적어 둔 키)에 맞춰 ' + keyLabel(o.practiceKey) + '로 시작해요. 키 버튼으로 바꿀 수 있어요.</p>' : '';
  box.hidden = !has && !keyNote;
  box.innerHTML = (has ? '<div class="seg vz-piano-mix vz-piano-version" role="group" aria-label="칠 악보"><button type="button" data-piano-version-choice="orig" aria-pressed="' + !o.mine + '">원본</button><button type="button" data-piano-version-choice="mine" aria-pressed="' + !!o.mine + '">내 버전</button></div>' : '') + keyNote;
  box.querySelectorAll('[data-piano-version-choice]').forEach(b => b.onclick = () => { const want = b.dataset.pianoVersionChoice === 'mine'; if (o.mine === want) return; o.mine = want; changed(song); });
}
function paintQueue(host, song) {
  const card = host.querySelector('[data-piano-queue-card]');
  const inQueue = player.queue.length > 1 && player.queue.includes(song.id);
  if (player.queueBusy) { card.hidden = false; card.innerHTML = '<p class="vz-piano-hint" role="status">이어 들을 곡을 고르는 중…</p>'; return; }
  card.hidden = !inQueue;
  if (!inQueue) { card.innerHTML = ''; return; }
  card.innerHTML = '<strong>이어 듣기</strong><p class="vz-piano-hint">최근 14일 동안 많이 부른 곡의 피아노 멜로디를 차례로 들어요 (⏭ 다음 곡).</p><div class="vz-piano-chips">' +
    player.queue.map((id, i) => '<button type="button" class="vz-piano-chip" data-piano-q="' + i + '" aria-pressed="' + (i === player.qi) + '">' + esc(songOf(id)?.title || '곡') + '</button>').join('') +
    '</div><button type="button" class="vz-piano-next" data-piano-next' + (player.qi >= player.queue.length - 1 ? ' disabled' : '') + '><i class="ph-fill ph-skip-forward" aria-hidden="true"></i>다음 곡</button>';
  card.querySelectorAll('[data-piano-q]').forEach(b => b.onclick = () => go(Number(b.dataset.pianoQ)));
  card.querySelector('[data-piano-next]').onclick = () => go(player.qi + 1);
}

/* ---------- sheets ---------- */
function keySheet(song) {
  const o = optsOf(song.id);
  VZ.sheet({variant:'compact', title:'키', body:'<div class="vz-piano-sheet"><div class="vz-mr-key-capsule vz-piano-capsule" role="group" aria-label="키"><button type="button" data-k="-1" aria-label="반음 내리기"><i class="ph ph-minus" aria-hidden="true"></i></button><output data-k-value>' + keyLabel(o.transpose) + '</output><button type="button" data-k="1" aria-label="반음 올리기"><i class="ph ph-plus" aria-hidden="true"></i></button></div><p class="vz-piano-hint">반음 단위로 피아노를 다시 만들어요. 원키로 돌아가려면 0이 될 때까지 눌러요.</p><button type="button" class="btn block" data-k-done>적용</button></div>',
    onMount:(el, close) => {
      let n = o.transpose;
      const paintK = () => { el.querySelector('[data-k-value]').textContent = keyLabel(n); el.querySelector('[data-k="-1"]').disabled = n <= KEY_MIN; el.querySelector('[data-k="1"]').disabled = n >= KEY_MAX; };
      el.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { n = Math.max(KEY_MIN, Math.min(KEY_MAX, n + Number(b.dataset.k))); paintK(); });
      el.querySelector('[data-k-done]').onclick = () => { close(); if (n !== o.transpose) { o.transpose = n; changed(song); } };
      paintK();
    }});
}
function speedSheet(song) {
  const o = optsOf(song.id);
  VZ.menu({title:'속도', body:'<div class="list">' + SPEEDS.map(s => '<button type="button" class="item" data-s="' + s + '" aria-pressed="' + (s === o.speed) + '"><span class="item-main">' + speedLabel(s) + (s === 1 ? ' (악보 빠르기)' : '') + '</span>' + (s === o.speed ? '<i class="ph ph-check" aria-hidden="true"></i>' : '') + '</button>').join('') + '</div>',
    onMount:(el, close) => el.querySelectorAll('[data-s]').forEach(b => b.onclick = () => { close(); const s = Number(b.dataset.s); if (s !== o.speed) { o.speed = s; changed(song); } })});
}
const measureOptions = (e, selected) => e.model.measures.map(m => '<option value="' + esc(m.no) + '"' + (m.no === String(selected) ? ' selected' : '') + '>' + esc(m.no) + '마디</option>').join('');
function loopSheet(song) {
  const o = optsOf(song.id), e = player.entry; if (!e) return;
  const cur = N.measureAt(e.model, N.beatAt(e.model, player.audio?.currentTime || 0, {tempoScale:e.speed}))?.no || e.model.measures[0]?.no;
  const from = o.loop?.from ?? cur, idx = e.model.measures.findIndex(m => m.no === String(from)), to = o.loop?.to ?? e.model.measures[Math.min(e.model.measures.length - 1, idx + 3)]?.no;
  VZ.sheet({variant:'compact', title:'반복', body:'<form class="vz-piano-sheet" data-loop-form><div class="vz-piano-pair"><label class="field"><span>시작</span><select name="from">' + measureOptions(e, from) + '</select></label><label class="field"><span>끝</span><select name="to">' + measureOptions(e, to) + '</select></label></div><p class="vz-piano-hint" data-loop-msg role="alert"></p><button type="submit" class="btn block">이 마디 반복</button>' + (o.loop ? '<button type="button" class="btn secondary block" data-loop-off>반복 끄기</button>' : '') + '</form>',
    onMount:(el, close) => {
      const form = el.querySelector('form');
      form.onsubmit = ev => {
        ev.preventDefault();
        const a = form.elements.from.value, b = form.elements.to.value, ia = e.model.measures.findIndex(m => m.no === a), ib = e.model.measures.findIndex(m => m.no === b);
        if (ib < ia) { el.querySelector('[data-loop-msg]').textContent = '끝 마디를 시작 마디와 같거나 뒤로 골라 주세요.'; return; }
        o.loop = {from:a, to:b}; close();
        const lr = loopRange(e); if (lr && player.audio && (player.audio.currentTime < lr.from || player.audio.currentTime > lr.to)) player.audio.currentTime = lr.from;
        paint();
      };
      el.querySelector('[data-loop-off]')?.addEventListener('click', () => { o.loop = null; close(); paint(); });
    }});
}
function jumpSheet(song) {
  const e = player.entry; if (!e) return;
  const cur = N.measureAt(e.model, N.beatAt(e.model, player.audio?.currentTime || 0, {tempoScale:e.speed}))?.no;
  VZ.sheet({variant:'compact', title:'마디로 이동', body:'<form class="vz-piano-sheet"><label class="field"><span>몇 마디부터 들을까요?</span><select name="m">' + measureOptions(e, cur) + '</select></label><button type="submit" class="btn block">이동</button></form>',
    onMount:(el, close) => {
      el.querySelector('form').onsubmit = ev => {
        ev.preventDefault(); close();
        const start = N.measureStart(e.model, ev.target.elements.m.value); if (start == null || !player.audio) return;
        const to = N.timeAt(e.model, start, {tempoScale:e.speed}), lr = loopRange(e), o = optsOf(song.id);
        // A jump out of the repeated measures ends the repeat (it would pull straight back otherwise).
        if (lr && (to < lr.from - .01 || to >= lr.to - .03)) { o.loop = null; VZ.toast('반복을 끄고 ' + ev.target.elements.m.value + '마디로 갔어요.'); paint(); }
        player.audio.currentTime = to;
        if (player.audio.paused) player.audio.play().catch(() => {});
        paintTime();
      };
    }});
}

/* ---------- the row on the song page ---------- */
VZ.renderSongPiano = (host, song) => {
  if (!host || !song) return;
  host.innerHTML = ''; host.dataset.songId = song.id;
  const files = scoreFiles(song);
  if (!files.length) return; // no score: nothing
  const seq = (host._pianoSeq = (host._pianoSeq || 0) + 1);
  findScore(song).then(found => {
    if (!host.isConnected || host._pianoSeq !== seq) return;
    if (found.state === 'offline') { host.innerHTML = '<p class="vz-piano-line" data-piano-hint>로그인하면 변환된 악보로 피아노 멜로디를 들을 수 있어요.</p>'; return; }
    if (found.state !== 'ready') { host.innerHTML = '<p class="vz-piano-line" data-piano-hint><i class="ph ph-piano-keys" aria-hidden="true"></i>악보 탭에서 <b>음표로 변환</b>하면 피아노 멜로디로 들을 수 있어요.</p>'; return; }
    host.innerHTML = rowHtml(song, found);
    host.dataset.scoreId = found.score.id;
    player.host = host;
    const current = () => songOf(song.id) || song;
    host.querySelector('[data-piano-play]').onclick = () => toggle(current());
    host.querySelector('[data-piano-queue]').onclick = () => startQueue(current());
    host.querySelector('[data-piano-key]').onclick = () => keySheet(current());
    host.querySelector('[data-piano-speed]').onclick = () => speedSheet(current());
    host.querySelector('[data-piano-loop]').onclick = () => loopSheet(current());
    host.querySelector('[data-piano-jump]').onclick = () => jumpSheet(current());
    const seek = host.querySelector('[data-piano-seek]');
    seek.addEventListener('input', () => { if (player.audio && player.entry?.songId === song.id) player.audio.currentTime = Number(seek.value); });
    paint();
  }).catch(() => { if (host.isConnected && host._pianoSeq === seq) host.innerHTML = ''; });
};
/** For tests and the rhythm drill: what is playing, read-only. */
VZ.pianoMelody = {state:() => ({songId:player.entry?.songId || null, playing:playing(), queue:[...player.queue], qi:player.qi, duration:player.entry?.duration || 0,
  transpose:player.entry?.transpose ?? null, speed:player.entry?.speed ?? null, accomp:player.entry?.accomp ?? null, mine:player.entry?.mine ?? null, time:player.audio?.currentTime || 0, busy:player.busy, error:player.error}),
  audio:() => player.audio};
})();
