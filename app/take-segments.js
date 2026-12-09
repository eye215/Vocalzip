/* 녹음에서 디렉션마다 그 마디 구간 찾아 붙이기 (owner 2026-12-08: "레슨 곡녹음한거중에도 대표 선택해가지고 어떤구간 지적한거
 * … 자동으로 못들어가나 녹음?", "아니 구간별로 붙여야지 녹음도", "레슨이든 연습이든 녹음에서 마디별로 지적구간따기",
 * "전후개념 없애자"). VZ.takeSegments.
 *   findSheet({lesson})     레슨 정리 → "녹음에서 마디 구간 찾아 붙이기": the lesson's song recordings (VZ.lessonRecMatches
 *                           and the recordings linked to the lesson, by song) and the song's other recordings (practice,
 *                           other lessons) → the person picks ONE → one sheet with every 디렉션 of that song from that
 *                           lesson (earlier open ones behind a switch, off), each with the section found in that
 *                           recording, ▶ 들어 보기, a confidence mark, [다른 곳] and [직접 정하기] → [붙이기 (n)] adds the
 *                           ticked ones to each 디렉션's 녹음 기록 (one list by time; no 전·후) with their sections.
 *   line(host, {...})       the attach sheet's "구간" line (app/issue-takes.js attachSheet): 전체 or a section, found the
 *                           same way when the 디렉션 has measures and the score is converted, else set by hand.
 *   play(host, item, sec)   a player that plays only the section (from start to end, then stops — or loops).
 * A song whose MR file is synced to the score (반주 싱크) is found by the MR first (owner 2026-12-09 "Mr로 맞춰바 그럼"):
 * where in the MR each moment of the recording is, then the sync's measures there (mrFor; the MR is read from R2 like a
 * recording, to this device only). The other searches answer for what the MR does not place.
 * The search (app/take-segment-model.js) runs in app/take-segment-worker.js on this device: the recording is read and
 * decoded here, nothing is uploaded or sent anywhere. Finding writes nothing ("AI 매칭 결과는 사용자 확인 후 확정한다":
 * the same for this automatic search); only [붙이기 (n)] / 붙이기 writes, through app/issue-model.js, inside VZ.change.
 * The recording itself is never cut, copied, re-encoded, moved or deleted: a take only remembers start / end seconds. */
(() => {
'use strict';
const VZ = window.VZ, IM = window.VzipIssueModel, TM = window.VzipTakeSegmentModel;
if (!VZ || !IM || !TM || !VZ.media) return;
const esc = VZ.esc, M = VZ.media;
const PW = window.VzipPointWord || {NOUN:'디렉션', of:pair => '디렉션' + pair.split('/')[0], josa:(w, p) => w + p.split('/')[0]}, N = PW.NOUN;
const OTHERS_MAX = 40;
const WORKER = 'app/take-segment-worker.js?v=mr1-20261209';
/** A clip shorter than this is attached whole by default; a longer one to a 디렉션 with measures gets a section. */
const SHORT = 40, MAX_SECONDS = 45 * 60, MAX_BYTES = 300 * 1024 * 1024, NUDGE = 1;
const L = () => VZ.lessonIssues;
const save = (fn, message, opts) => L()?.save ? L().save(fn, message, opts) : (VZ.change(fn) ? true : null);
const clock = TM.clock;
const fine = s => { const v = Math.max(0, Number(s) || 0), m = Math.floor(v / 60), r = v - m * 60; return m + ':' + (r < 10 ? '0' : '') + r.toFixed(1); };
const measureText = m => m ? (m.from === m.to ? String(m.from) : m.from + '–' + m.to) : '';
const hm = ms => { const d = new Date(Number(ms)); return Number(ms) > 0 ? String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') : ''; };
const lessonById = id => id ? (VZ.db.lessons || []).find(l => l && l.id === id) || null : null;
const groupOf = (db, p) => p?.issueId && IM.issue(db, p.issueId) ? IM.resolve(db, p.issueId) : '';
const alive = m => m && !(VZ.db.deleted?.media || []).includes(m.id);
const lengthOf = m => Number(m?.durationSeconds) > 0 ? Number(m.durationSeconds) : null;
const secText = s => s ? clock(s.start) + '–' + clock(s.end) : '';

// ---------- playing a section ----------
/** M.player for `item`, kept to `sec` ({start, end}) when given: it starts at start and stops at end (or, with
 * setLoop(true), goes back to start). Without a section it is the plain player (the whole recording). */
function play(host, item, sec = null, {loop = false} = {}) {
  const p = M.player(host, item, {});
  const s = sec && Number.isFinite(sec.start) && Number.isFinite(sec.end) && sec.end > sec.start ? {start:sec.start, end:sec.end} : null;
  p.section = s; p.loopSection = !!loop; host.tsPlayer = p;
  p.setLoop = v => { p.loopSection = !!v; if (!s) p.el.loop = !!v; };
  if (!s) { p.el.loop = !!loop; return p; }
  const el = p.el;
  el.loop = false;
  const toStart = () => { try { el.currentTime = s.start; } catch {} };
  if (el.readyState >= 1) toStart(); else el.addEventListener('loadedmetadata', () => { if (el.currentTime < s.start - .05 || el.currentTime > s.end) toStart(); }, {once:true});
  let timer = 0;
  const watch = () => {
    if (el.currentTime < s.end - .02) return;
    if (p.loopSection) { toStart(); return; }
    el.pause(); clearInterval(timer); timer = 0;
  };
  el.addEventListener('play', () => { if (el.currentTime < s.start - .3 || el.currentTime >= s.end - .05) toStart(); clearInterval(timer); timer = setInterval(watch, 30); });
  el.addEventListener('pause', () => { clearInterval(timer); timer = 0; });
  el.addEventListener('timeupdate', watch);
  const destroy = p.destroy; p.destroy = () => { clearInterval(timer); destroy(); };
  return p;
}

// ---------- the converted score of a song ----------
const kept = new Map();
/** The converted MusicXML of one score (as app/score-measures.js reads it), or null when it is not converted. */
async function conversion(score) {
  const R2 = window.VzipR2, R = window.VzipScoreRange;
  if (!R2?.omr || !R2.enabled?.() || !R?.unzip) return null;
  const job = await R2.omr.status(score.id);
  if (!job || job.status !== 'done' || !job.resultKey) return null;
  const stamp = [job.id, job.finished, job.resultKey, job.resultSize].join(':'), old = kept.get(score.id);
  if (old?.stamp === stamp) return old.xml;
  const res = await fetch(await R2.url(job.resultKey), {cache:'no-store'});
  if (!res.ok) throw Error('변환된 악보를 받지 못했어요 (' + res.status + ').');
  const xml = await R.unzip(await res.arrayBuffer());
  kept.set(score.id, {stamp, xml});
  for (const id of [...kept.keys()].slice(0, Math.max(0, kept.size - 4))) kept.delete(id);
  return xml;
}
const scoreCache = new Map();
/** The song's converted score, ready for the search: {seq, acc, all} (timelines: the accompaniment; with the sung part)
 * or {why:'score'} (no score / not converted) / {why:'read'} (could not be read). */
async function scoreFor(songId) {
  const scores = (VZ.song(songId)?.scores || []).filter(s => s && !s.deleted && s.r2Key);
  if (!scores.length) return {why:'score'};
  const AS = window.VzipScoreAutoSync, MM = window.VzipScoreMeasures, NN = window.VzipScoreNotes, R = window.VzipScoreRange;
  if (!AS || !MM || !NN || !R) return {why:'score'};
  for (const score of scores) {
    let xml = null; try { xml = await api.conversion(score); } catch { xml = null; }
    if (!xml) continue;
    const key = score.id + ':' + xml.length;
    if (scoreCache.has(key)) return scoreCache.get(key);
    try {
      const doc = new DOMParser().parseFromString(xml, 'application/xml');
      const pick = AS.scoreParts(doc, {range:R, notes:NN});
      // The measures as the score viewer numbers them (the conversion's printed layout); a conversion without one: the
      // measures of its first part in written order (the same numbers, from the file).
      let seq = []; try { seq = MM.sequence(MM.read(xml)); } catch { seq = []; }
      if (!seq.length && pick?.parts[0]?.measures?.length) seq = pick.parts[0].measures.map((m, i) => ({ord:i, index:i, number:m.no, beats:m.beats > 0 ? m.beats : 4, page:1, system:0, first:i === 0}));
      if (!seq.length || !pick?.parts.length) continue;
      const order = AS.playOrder(seq, AS.form(doc));
      const acc = AS.timeline({parts:pick.parts, seq, order});
      // With the sung part too: a voice + piano lesson recording has both (a lead sheet: its melody at full weight).
      // The sung part alone too (mel): where in the song a voice recording is, by the voice's own pitch.
      let all = null, mel = null;
      if (pick.lead) all = AS.timeline({parts:pick.parts.map(p => ({...p, weight:1})), seq, order});
      else if (pick.voice.length) {
        const voice = pick.voice.map(id => { try { return NN.extract(doc, id, {mode:'all'}); } catch { return null; } }).filter(p => p?.events?.length);
        if (voice.length) { all = AS.timeline({parts:[...pick.parts, ...voice], seq, order}); mel = AS.timeline({parts:voice, seq, order}); }
      }
      const out = {seq, acc, all, mel, scoreId:score.id};
      scoreCache.set(key, out); return out;
    } catch { continue; }
  }
  return {why:'score'};
}
/** The search item of one 디렉션: {id, variants} or {id, why:'measures'|'score'|'notfound'}. */
function itemFor(sc, p) {
  if (!p?.measures) return {id:p?.id, why:'measures'};
  if (!sc?.seq) return {id:p.id, why:'score'};
  const P = window.VzipScorePointsModel, ordOf = P?.ordOf || ((seq, n, after = 0) => seq.findIndex((x, i) => i >= after && Number(x.number) === n));
  const from = ordOf(sc.seq, p.measures.from); if (from < 0) return {id:p.id, why:'notfound'};
  let to = ordOf(sc.seq, p.measures.to, from); if (to < 0) to = from;
  const variants = [TM.excerpt(sc.acc, {from, to}), sc.all ? TM.excerpt(sc.all, {from, to}) : null].filter(Boolean);
  // ords: the measures for the whole-song alignment (app/take-segment-model.js run), which is tried first.
  return variants.length ? {id:p.id, variants, ords:{from, to}} : {id:p.id, why:'notfound'};
}

/** The song's MR file synced to this converted score (반주 싱크, app/score-sync-model.js): {track, B (the measures'
 * times in it), duration} or null (no MR file, not synced, or synced to another version of the score). */
function mrFor(songId, sc) {
  const S = window.VzipScoreSyncModel, song = VZ.song(songId);
  if (!S || !song || !sc?.seq?.length || !TM.mrRanges) return null;
  const score = (song.scores || []).find(x => x && x.id === sc.scoreId);
  if (!score?.mrSync) return null;
  for (const track of (song.mrTracks || []).filter(t => t && !t.deleted && S.fileTrack(t))) {
    const st = S.status(score.mrSync, track, {count:sc.seq.length, tracks:song.mrTracks || []});
    if (st.state !== 'ok') continue;
    const B = S.build(sc.seq, st.data.anchors, {offset:st.data.offset});
    if (B) return {track, B, duration:st.data.duration};
  }
  return null;
}
/** The MR file as a recording item (it is in R2: VzipAudioFile reads it the same way). */
const mrItem = t => ({id:t.id, name:t.title || 'MR', type:t.type || 'audio/mp4', cloud:true, storageProvider:'r2', r2Key:t.r2Key});
const mrCache = new Map();
/** The MR decoded (kept for this visit: the same MR is heard again for every recording of the song). */
async function mrPcm(track, {signal, onProgress} = {}) {
  const key = track.id + ':' + (track.size || '') + ':' + track.r2Key;
  if (mrCache.has(key)) return mrCache.get(key);
  const pcm = await decode(mrItem(track), {signal, onProgress});
  mrCache.clear(); mrCache.set(key, pcm);
  return pcm;
}

// ---------- hearing the recording (this device only) ----------
const aborted = () => new DOMException('그만했어요', 'AbortError');
/** The recording as mono samples at a low rate (8 kHz is enough for the pitch classes; 30 minutes ≈ 58 MB). */
async function decode(item, {signal, onProgress = () => {}} = {}) {
  const F = window.VzipAudioFile;
  if (!F) throw Error('녹음을 읽을 수 없어요. 새로고침해 주세요.');
  const bytes = await F.read({source:F.recordingSource(M, item), signal, maxBytes:MAX_BYTES, onProgress:p => onProgress(p == null ? null : p)});
  if (signal?.aborted) throw aborted();
  const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!Ctx) throw Error('이 브라우저는 녹음을 읽지 못해요.');
  let ctx = null; for (const rate of [8000, 11025, 22050, 44100]) { try { ctx = new Ctx(1, rate, rate); break; } catch {} }
  if (!ctx) throw Error('이 브라우저는 녹음을 읽지 못해요.');
  let buf;
  try { buf = await new Promise((resolve, reject) => { const q = ctx.decodeAudioData(bytes, resolve, reject); if (q?.then) q.then(resolve, reject); }); }
  catch { throw Error('녹음을 이 기기에서 읽지 못했어요.'); }
  if (signal?.aborted) throw aborted();
  const n = Math.min(buf.length, Math.floor(MAX_SECONDS * buf.sampleRate)), mono = new Float32Array(n);
  for (let ch = 0; ch < buf.numberOfChannels; ch++) { const d = buf.getChannelData(ch); for (let i = 0; i < n; i++) mono[i] += d[i] / buf.numberOfChannels; }
  return {samples:mono, sampleRate:buf.sampleRate};
}
/** The search in a Worker (in this thread only when a Worker cannot start). */
function inWorker(pcm, items, {signal, onProgress = () => {}, scores = []} = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(aborted()); return; }
    let w = null; try { w = new Worker(WORKER); } catch { w = null; }
    if (!w) { setTimeout(() => { if (signal?.aborted) { reject(aborted()); return; } try { resolve(TM.run(pcm.samples, pcm.sampleRate, items, {onProgress, scores})); } catch (e) { reject(e); } }, 30); return; }
    const end = () => { signal?.removeEventListener('abort', stop); w.terminate(); }, stop = () => { end(); reject(aborted()); };
    signal?.addEventListener('abort', stop, {once:true});
    w.onmessage = e => { const d = e.data || {}; if (d.progress != null) { onProgress(d.progress); return; } end(); if (d.error) reject(Error(d.error)); else resolve(d.result); };
    w.onerror = e => { end(); reject(Error(e?.message || '구간을 찾다가 멈췄어요.')); };
    w.postMessage({samples:pcm.samples, sampleRate:pcm.sampleRate, items, scores}, [pcm.samples.buffer]);
  });
}
/**
 * find(item, points, {signal, onProgress}) → Map(pointId → {status:'good'|'check'|'none'|'hand', candidates, why})
 *   why (no automatic section): 'measures' (the 디렉션 has none) · 'score' (no converted score) · 'notfound' (the score
 *   lacks the measure) · 'outside' (the song in order puts it outside the recording). onProgress(text, 0–1). Nothing
 *   is written.
 */
async function find(item, points, {signal, onProgress = () => {}, runThrough = false} = {}) {
  const out = new Map(), bySong = new Map();
  for (const p of points) { const k = p.songId || item.songId || ''; if (!bySong.has(k)) bySong.set(k, []); bySong.get(k).push(p); }
  const items = [], scores = [], mrs = [];
  for (const [songId, list] of bySong) {
    const sc = songId ? await scoreFor(songId) : {why:'score'};
    if (signal?.aborted) throw aborted();
    const at = sc?.acc ? scores.push({acc:sc.acc, all:sc.all || null, mel:sc.mel || null, runThrough}) - 1 : -1;
    // The song's synced MR (owner 2026-12-09 "Mr로 맞춰바 그럼"): where its measures are in it, heard first.
    const mr = at >= 0 ? mrFor(songId, sc) : null;
    if (mr) mrs.push({at, track:mr.track});
    for (const p of list) {
      const it = itemFor(sc, p);
      if (!it.variants) { out.set(p.id, {status:'hand', candidates:[], why:it.why}); continue; }
      items.push(at >= 0 ? {...it, score:at, ...(mr ? {mr:TM.mrRanges(mr.B, sc.seq, it.ords, mr.duration)} : {})} : it);
    }
  }
  if (!items.length) return out;
  onProgress('녹음 불러오는 중…', 0);
  const pcm = await decode(item, {signal, onProgress:p => onProgress('녹음 불러오는 중…', p == null ? null : p * .15)});
  // The MR: a song whose MR cannot be read now (offline, …) is searched without it, as before.
  for (const {at, track} of mrs) {
    onProgress('반주(MR) 불러오는 중…', .15);
    try { const m = await mrPcm(track, {signal}); scores[at].mr = {samples:m.samples, sampleRate:m.sampleRate}; }
    catch (e) { if (signal?.aborted) throw aborted(); }
  }
  onProgress('녹음 듣는 중…', .15);
  const res = await api.run(pcm, items, {signal, scores, onProgress:p => onProgress('녹음 듣는 중…', .15 + p * .85)});
  for (const r of res.results || []) out.set(r.id, {status:r.status, candidates:r.candidates || [], why:r.why || ''});
  out.wholes = res.wholes || [];
  return out;
}

// ---------- 직접 정하기: listen, 시작 / 끝 here, ±1 s ----------
/** An editor in `host`: the whole recording with its position, 시작·끝 with [지금 위치] and −1초 / +1초, ▶ 구간 듣기,
 * [이 구간으로] → onDone({start, end}). Writes nothing. */
function handEditor(host, item, sec, {onDone, onCancel} = {}) {
  const len = lengthOf(item) || Math.max(10, (sec?.end || 0) + 5);
  let s = {start:sec ? sec.start : 0, end:sec ? sec.end : Math.min(len, 10)}, whole = null, part = null;
  host.innerHTML = '<div class="ts-edit" data-ts-editor><p class="small muted">녹음을 들으며 시작과 끝에서 ‘지금 위치’를 눌러요. ±1초로 조금씩 옮길 수 있어요.</p><div class="ts-edit-player" data-ts-whole></div>' +
    ['start', 'end'].map(k => '<div class="ts-edit-row" data-ts-edge="' + k + '"><span class="ts-edit-name">' + (k === 'start' ? '시작' : '끝') + ' <b data-ts-at="' + k + '"></b></span>' +
      '<button type="button" class="ts-nudge" data-ts-nudge="' + k + ':-1" aria-label="' + (k === 'start' ? '시작' : '끝') + ' 1초 앞으로">−1초</button><button type="button" class="ts-here" data-ts-here="' + k + '">지금 위치</button><button type="button" class="ts-nudge" data-ts-nudge="' + k + ':1" aria-label="' + (k === 'start' ? '시작' : '끝') + ' 1초 뒤로">+1초</button></div>').join('') +
    '<div class="ts-part-player" data-ts-part hidden></div><p class="small ts-edit-say" role="status" data-ts-edit-say></p>' +
    '<div class="ts-edit-btns"><button type="button" class="btn secondary" data-ts-edit-play>▶ 구간 듣기</button><button type="button" class="btn" data-ts-edit-ok>이 구간으로</button><button type="button" class="btn ghost" data-ts-edit-cancel>취소</button></div></div>';
  const say = t => { host.querySelector('[data-ts-edit-say]').textContent = t; };
  const paint = () => { host.querySelector('[data-ts-at=start]').textContent = fine(s.start); host.querySelector('[data-ts-at=end]').textContent = fine(s.end); };
  whole = M.player(host.querySelector('[data-ts-whole]'), item, {});
  const seekWhole = () => { try { whole.el.currentTime = s.start; } catch {} };
  if (whole.el.readyState >= 1) seekWhole(); else whole.el.addEventListener('loadedmetadata', seekWhole, {once:true});
  const stopPart = () => { part?.destroy(); part = null; const b = host.querySelector('[data-ts-part]'); b.hidden = true; b.innerHTML = ''; };
  const fix = () => { s.start = Math.max(0, Math.round(s.start * 10) / 10); s.end = Math.min(len, Math.round(s.end * 10) / 10); paint(); };
  host.querySelector('[data-ts-editor]').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.tsHere) { const t = whole.el.currentTime || 0; s[d.tsHere] = t; if (s.end <= s.start) { if (d.tsHere === 'start') s.end = Math.min(len, s.start + 5); else s.start = Math.max(0, s.end - 5); } fix(); say(''); stopPart(); }
    else if (d.tsNudge) { const [k, by] = d.tsNudge.split(':'); s[k] += Number(by) * NUDGE; if (s.end - s.start < .5) s[k] -= Number(by) * NUDGE; fix(); stopPart(); }
    else if (d.tsEditPlay != null) { whole.pause(); stopPart(); const box = host.querySelector('[data-ts-part]'); box.hidden = false; part = play(box, item, s); part.play(); }
    else if (d.tsEditOk != null) { if (!(s.end - s.start >= .5)) { say('끝이 시작보다 뒤여야 해요.'); return; } stopPart(); whole.destroy(); onDone?.({start:s.start, end:s.end}); }
    else if (d.tsEditCancel != null) { stopPart(); whole.destroy(); onCancel?.(); }
  });
  paint();
  return {destroy() { stopPart(); whole?.destroy(); }};
}

// ---------- the confidence mark ----------
// Owner 2026-12-09 ("엉뚱한 곳을 짚음"): an automatic section is a guess until the person has listened — never "잘 맞아요".
const MARK = {mr:['good', 'MR로 맞춤 · 들어 보고 골라요'], mrPart:['check', 'MR로 맞춤 · 일부만 있거나 헷갈려요'], whole:['good', '곡 순서로 맞춤 · 들어 보고 골라요'], good:['good', '추측 · 들어 보고 골라요'], check:['check', '추측 · 자신 없어요'], none:['check', '추측 · 자신 없어요'], hand:['hand', '직접 정함'], need:['need', '구간을 직접 정해 주세요']};
const markHtml = k => { const [cls, words] = MARK[k] || MARK.need; return '<span class="ts-mark ts-' + cls + '" data-ts-mark="' + k + '"><i aria-hidden="true"></i>' + esc(words) + '</span>'; };

// ---------- 레슨 정리: 녹음에서 마디 구간 찾아 붙이기 ----------
/** The lesson's song recordings: suggested by time (VZ.lessonRecMatches) and linked to the lesson, alive, by song.
 * → [{songId, recs:[item]}] for the lesson's songs (a recording without a song goes under each of them). */
async function lessonRecordings(l, {found} = {}) {
  const media = await M.list().catch(() => M.cached());
  const ids = new Set((l.recordings || []).map(r => r?.id).filter(Boolean));
  // found: VZ.lessonRecMatches(l) already asked by the caller (레슨 정리 asks it once for both of its lines).
  try { const f = found !== undefined ? found : await VZ.lessonRecMatches?.(l); for (const x of f?.inTime || []) ids.add(x.id); } catch {}
  const recs = media.filter(m => ids.has(m.id) && alive(m)).sort((a, b) => (Number(a.created) || 0) - (Number(b.created) || 0));
  const songs = VZ.lessonSongIds(l).filter(id => VZ.song(id));
  // others (owner 2026-12-08 "레슨이든 연습이든 녹음에서 마디별로 지적구간따기"): the song's other recordings — practice,
  // other lessons — newest first, so a 디렉션's measures can be cut from any of them too.
  const newest = (a, b) => (M.dateOf(b) || '').localeCompare(M.dateOf(a) || '') || (Number(b.created) || 0) - (Number(a.created) || 0);
  return songs.map(songId => ({songId, recs:recs.filter(m => m.songId === songId || !m.songId),
    others:media.filter(m => m.songId === songId && !ids.has(m.id) && alive(m)).sort(newest).slice(0, OTHERS_MAX)})).filter(g => g.recs.length || g.others.length);
}
/** The 디렉션 of a song in a lesson (measure order), and the song's earlier open ones (not 안정화). */
function pointsFor(l, songId) {
  const db = VZ.db, D = window.VzipLessonDay, by = D?.byMeasure || ((a, b) => (a.measures?.from ?? 1e6) - (b.measures?.from ?? 1e6));
  const mine = IM.lessonPoints(db, l.id).filter(p => !p.retired && p.songId === songId).sort(by);
  const earlier = IM.occurrences(db).filter(p => !p.retired && p.songId === songId && p.lessonId !== l.id && !mine.includes(p) && (() => { const g = groupOf(db, p); return !g || IM.current(db, g).status !== 'stable'; })())
    .sort(by);
  return {mine, earlier};
}
/** Step 1: which song and which recording (lesson or practice). Opening and closing write nothing. */
async function findSheet({lesson:l0} = {}) {
  const l = lessonById(l0?.id) || l0; if (!l) return null;
  const groups = await lessonRecordings(l);
  if (!groups.length) { VZ.toast('이 곡의 녹음이 없어요.'); return null; }
  let songId = groups.find(g => pointsFor(l, g.songId).mine.length)?.songId || groups[0].songId, chosen = '', runThrough = false;
  let player = null;
  const all = () => groups.flatMap(x => [...x.recs, ...x.others]);
  const inLesson = id => groups.some(x => x.recs.some(m => m.id === id));
  const recRow = m => '<label class="ts-rec"><input type="radio" name="ts-rec" value="' + esc(m.id) + '"' + (m.id === chosen ? ' checked' : '') + '><span class="ts-dot" aria-hidden="true"></span><span class="ts-rec-text"><strong>' + esc(M.label(m)) + '</strong><small>' + esc([inLesson(m.id) ? hm(m.created) : VZ.dateLabel(M.dateOf(m)) + ' ' + hm(m.created), lengthOf(m) ? VZ.clock(lengthOf(m)) : '', m.songId ? '' : '곡 미정'].filter(Boolean).join(' · ')) + '</small></span>' +
    '<button type="button" class="ts-listen" data-ts-listen="' + esc(m.id) + '" aria-label="' + esc(M.label(m) + ' 듣기') + '"><i class="ph-fill ph-play" aria-hidden="true"></i></button></label><div class="ts-rec-player" data-ts-rec-player="' + esc(m.id) + '" hidden></div>';
  const body = () => {
    const g = groups.find(x => x.songId === songId);
    if (!g.others.length && g.recs.length === 1) chosen = g.recs[0].id; else if (![...g.recs, ...g.others].some(m => m.id === chosen)) chosen = '';
    const n = pointsFor(l, songId).mine.length;
    return '<div class="ts-pick" data-ts-pick><p class="ts-lead">녹음 하나를 고르면, 이 레슨 ' + esc(N) + '마다 그 녹음에서 해당 마디 구간을 찾아요. 레슨 녹음도 연습 녹음도 돼요. 녹음 파일은 그대로예요.</p>' +
      (groups.length > 1 ? '<div class="ts-songs" role="group" aria-label="곡">' + groups.map(x => '<button type="button" class="chip" data-ts-song="' + esc(x.songId) + '" aria-pressed="' + (x.songId === songId) + '">' + esc(VZ.songTitle(x.songId)) + '</button>').join('') + '</div>' : '<p class="ts-song"><strong>' + esc(VZ.songTitle(songId)) + '</strong></p>') +
      '<p class="small muted" data-ts-count="' + n + '">이 레슨에서 이 곡 ' + esc(N) + ' ' + n + '개</p>' +
      '<div class="ts-recs" role="radiogroup" aria-label="녹음">' +
        (g.recs.length ? '<p class="ts-recs-head" data-ts-head="lesson">이 레슨에서 녹음</p>' + g.recs.map(recRow).join('') : '') +
        (g.others.length ? '<p class="ts-recs-head" data-ts-head="others">이 곡의 다른 녹음 <small>연습 · 다른 레슨</small></p>' + g.others.map(recRow).join('') : '') + '</div>' +
      // Owner 2026-12-09 ("반복이 많은데 이 노래"): a run-through is aligned with the whole song in order.
      '<label class="ts-run"><input type="checkbox" data-ts-run' + (runThrough ? ' checked' : '') + '><span><strong>곡을 순서대로 쭉 부른 녹음이에요</strong><small>노래 멜로디를 곡 순서대로 맞춰서 찾아요. 중간부터 시작하거나 중간에 끝나도 돼요. 반복이 많은 곡도 헷갈리지 않아요.</small></span></label></div>';
  };
  return VZ.sheet({title:'녹음에서 구간 찾기', confirmClose:false, onClose:() => player?.destroy(),
    body:body(), foot:'<button type="button" class="btn block" data-ts-go disabled>구간 찾기</button>',
    onMount(el, close) {
      const foot = el.parentNode.querySelector('.sheet-foot') || el, go = foot.querySelector('[data-ts-go]');
      const sync = () => { go.disabled = !chosen || !pointsFor(l, songId).mine.length; };
      el.addEventListener('change', e => { if (e.target.name === 'ts-rec') { chosen = e.target.value; sync(); } else if (e.target.dataset.tsRun != null) runThrough = e.target.checked; });
      el.addEventListener('click', e => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.tsSong) { songId = b.dataset.tsSong; player?.destroy(); player = null; el.querySelector('[data-ts-pick]').outerHTML = body(); sync(); }
        else if (b.dataset.tsListen) {
          e.preventDefault();
          const box = el.querySelector('[data-ts-rec-player="' + CSS.escape(b.dataset.tsListen) + '"]'), open = !box.hidden;
          player?.destroy(); player = null; el.querySelectorAll('[data-ts-rec-player]').forEach(x => { x.hidden = true; x.innerHTML = ''; });
          if (open) return;
          const m = all().find(x => x.id === b.dataset.tsListen); if (!m) return;
          box.hidden = false; player = M.player(box, m, {}); player.play();
        }
      });
      go.onclick = () => {
        const m = all().find(x => x.id === chosen); if (!m) return;
        close(); rowsSheet({lesson:l, songId, item:m, fromLesson:inLesson(m.id), runThrough});
      };
      sync();
    }});
}
/** Step 2: every 디렉션 with the section of the chosen recording (the earliest good window first); nothing written
 * before [붙이기 (n)]. fromLesson: the recording was made in this lesson (the take then names the lesson; a practice
 * recording does not). Each ticked one goes into that 디렉션's 녹음 기록 (role 'take'); another section of a recording that
 * is already on the 디렉션 is a new item of the list, the same place updates the one there. */
function rowsSheet({lesson:l, songId, item:m, fromLesson = true, runThrough = false}) {
  const {mine, earlier} = pointsFor(l, songId);
  const ctl = new AbortController();
  const st = {old:false, busy:true, stage:'녹음 불러오는 중…', p:0, rows:new Map(), error:'', note:''};
  const groupTakes = p => { const g = groupOf(VZ.db, p); return g ? IM.takesOf(VZ.db, g).filter(t => !IM.isExample(t)) : []; };
  /** This recording's sections already on the 디렉션 (null = the whole recording). */
  const onIt = p => groupTakes(p).filter(t => t.mediaId === m.id).map(t => IM.section(t));
  const already = (p, sec) => onIt(p).some(x => IM.samePlace(x, sec));
  for (const p of [...mine, ...earlier]) st.rows.set(p.id, {p, status:'wait', candidates:[], idx:-1, sec:null, tick:false, by:'', why:''});
  let player = null, editor = null, host = null, foot = null;
  const len = lengthOf(m);
  const rowOf = id => st.rows.get(id);
  const shown = () => [...mine, ...(st.old ? earlier : [])].map(p => rowOf(p.id));
  const ticked = () => shown().filter(r => r.tick && r.sec);
  const markOf = r => { const c = r.candidates[r.idx]; return r.by === 'hand' ? 'hand' : r.status === 'wait' ? '' : r.sec ? (c?.by === 'mr' ? (c.good ? 'mr' : 'mrPart') : c?.by === 'whole' ? 'whole' : c?.good ? 'good' : 'check') : 'need'; };
  const rowHtml = r => {
    const p = r.p, mark = markOf(r), n = groupTakes(p).length, here = onIt(p);
    const why = r.status === 'wait' ? (st.busy ? '찾는 중…' : '찾지 않았어요') : r.sec ? '' :
      r.why === 'measures' ? '마디가 없어 자동으로 못 찾아요' : r.why === 'score' ? '악보가 변환되지 않아 자동으로 못 찾아요' : r.why === 'notfound' ? '악보에 이 마디가 없어요' : r.why === 'outside' ? '이 녹음에 없는 마디예요' : '녹음에서 찾지 못했어요';
    const meta = [p.measures ? measureText(p.measures) + '마디' : '마디 없음', n ? '녹음 ' + n + '개 있어요' : '', here.length ? '이 녹음이 ' + (here.length > 1 ? here.length + '곳 ' : '') + '붙어 있어요' : ''].filter(Boolean).join(' · ');
    const free = r.candidates.filter((_, i) => i !== r.idx).length;
    return '<li class="ts-row" data-ts-row="' + esc(p.id) + '" data-ts-state="' + esc(mark || 'wait') + '">' +
      '<label class="ts-tick"><input type="checkbox" data-ts-tick="' + esc(p.id) + '"' + (r.tick ? ' checked' : '') + (r.sec ? '' : ' disabled') + ' aria-label="' + esc(p.text + ' 붙이기') + '"></label>' +
      '<div class="ts-main"><strong class="ts-title">' + esc(p.text) + '</strong><small class="ts-meta">' + esc(meta) + '</small>' +
      '<p class="ts-sec"><span class="ts-time" data-ts-sec>' + esc(r.sec ? secText(r.sec) : why) + '</span>' + (mark ? markHtml(mark) : '') + (r.sec && already(p, r.sec) ? '<span class="ts-on" data-ts-on>이미 붙어 있어요</span>' : '') + '</p>' +
      '<div class="ts-acts">' + (st.busy && r.status === 'wait' ? '' : '<button type="button" class="ts-act" data-ts-hand="' + esc(p.id) + '">직접 정하기</button>') +
        (r.sec ? '<button type="button" class="ts-act" data-ts-play="' + esc(p.id) + '" aria-expanded="false">▶ 들어 보기</button>' : '') +
        (free ? '<button type="button" class="ts-act" data-ts-next="' + esc(p.id) + '">다른 곳' + (r.idx >= 0 ? ' <small>' + (r.idx + 1) + '/' + r.candidates.length + '</small>' : '') + '</button>' : '') + '</div>' +
      '<div class="ts-player" data-ts-player="' + esc(p.id) + '" hidden></div><div class="ts-editor" data-ts-edit="' + esc(p.id) + '" hidden></div></div></li>';
  };
  const bodyHtml = () => '<div class="ts-rows" data-ts-rows>' +
    '<p class="ts-from"><strong>' + esc(M.label(m)) + '</strong><small>' + esc([VZ.songTitle(songId), VZ.dateLabel(M.dateOf(m)) + ' ' + hm(m.created), len ? VZ.clock(len) : ''].filter(Boolean).join(' · ')) + '</small></p>' +
    '<div class="ts-progress" data-ts-progress' + (st.busy ? '' : ' hidden') + ' role="status"><span data-ts-stage>' + esc(st.stage) + ' ' + Math.round(st.p * 100) + '%</span><span class="ts-bar"><i style="width:' + Math.round(st.p * 100) + '%"></i></span><button type="button" class="btn ghost sm" data-ts-stop>그만하기</button></div>' +
    (st.error ? '<p class="ts-error" role="alert" data-ts-error>' + esc(st.error) + '</p>' : '') +
    (st.note ? '<p class="ts-error" role="status" data-ts-note>' + esc(st.note) + '</p>' : '') +
    '<ol class="ts-list" data-ts-list>' + shown().map(rowHtml).join('') + '</ol>' +
    (earlier.length ? '<label class="ts-old"><input type="checkbox" data-ts-old' + (st.old ? ' checked' : '') + '><span>지난 레슨의 이 곡 ' + esc(N) + '도 보기 <small>' + earlier.length + '개</small></span></label>' : '') +
    '<p class="small muted ts-note">자동으로 찾은 구간은 추측이라 아직 자주 틀려요. ▶로 들어 보고 맞는 것만 체크하거나, 직접 정해 주세요. 체크한 ' + esc(N) + '의 녹음 기록에 그 구간이 녹음한 때 순서로 쌓여요. 원래 있던 녹음과 메모는 그대로예요.</p></div>';
  const paintFoot = () => { const b = foot?.querySelector('[data-ts-attach]'); if (!b) return; const n = ticked().length; b.textContent = '붙이기 (' + n + ')'; b.disabled = !n || st.busy; };
  const paint = () => { if (!host?.isConnected) return; stopPlay(); editor?.destroy(); editor = null; host.querySelector('[data-ts-rows]').outerHTML = bodyHtml(); paintFoot(); };
  const paintRow = r => { const li = host?.querySelector('[data-ts-row="' + CSS.escape(r.p.id) + '"]'); stopPlay(); editor?.destroy(); editor = null; if (li) li.outerHTML = rowHtml(r); paintFoot(); };
  const paintProgress = () => { const box = host?.querySelector('[data-ts-progress]'); if (!box) return; box.querySelector('[data-ts-stage]').textContent = st.stage + ' ' + Math.round(st.p * 100) + '%'; box.querySelector('.ts-bar i').style.width = Math.round(st.p * 100) + '%'; };
  const stopPlay = () => { player?.destroy(); player = null; host?.querySelectorAll('[data-ts-player]').forEach(x => { x.hidden = true; x.innerHTML = ''; }); host?.querySelectorAll('[data-ts-play]').forEach(x => x.setAttribute('aria-expanded', 'false')); };
  const setIdx = (r, i) => { const c = r.candidates[i]; r.idx = c ? i : -1; r.sec = c ? {start:c.start, end:c.end} : null; r.by = c ? 'auto' : ''; };
  const apply = found => {
    for (const r of st.rows.values()) {
      const f = found.get(r.p.id);
      if (!f) { r.status = 'none'; continue; }
      r.status = f.status; r.why = f.why || ''; r.candidates = f.candidates || [];
      setIdx(r, r.candidates.length ? 0 : -1);
      // Never ticked by the app (owner 2026-12-09: a 1마디 디렉션 was found near the end): the person listens and ticks.
      r.tick = false;
    }
  };
  (async () => {
    try {
      const found = await find(m, [...mine, ...earlier], {signal:ctl.signal, runThrough, onProgress:(text, p) => { st.stage = text; if (p != null) st.p = Math.max(st.p, p); paintProgress(); }});
      if (ctl.signal.aborted) return;
      apply(found);
      // Asked for the song in order but it could not be aligned: say so (the sections are then the per-디렉션 guesses).
      if (runThrough && found.wholes?.length && !found.wholes.some(w => w.ok)) st.note = '곡 순서대로 맞추지 못했어요. 아래는 마디마다 따로 찾은 추측이에요.';
    } catch (e) {
      if (e?.name === 'AbortError') { if (!host?.isConnected) return; }
      else st.error = '구간을 찾지 못했어요. ' + (e?.message || '') + ' 직접 정할 수는 있어요.';
      for (const r of st.rows.values()) if (r.status === 'wait') { r.status = 'none'; r.why = r.why || ''; }
    }
    st.busy = false; paint();
  })();
  return VZ.sheet({title:'디렉션별 구간', confirmClose:false, onClose:() => { ctl.abort(); stopPlay(); editor?.destroy(); },
    body:bodyHtml(), foot:'<button type="button" class="btn block" data-ts-attach disabled>붙이기 (0)</button>',
    onMount(el, close) {
      host = el; foot = el.parentNode.querySelector('.sheet-foot') || el;
      el.classList.add('ts-sheet');
      el.addEventListener('change', e => {
        const t = e.target;
        if (t.dataset.tsTick) { const r = rowOf(t.dataset.tsTick); if (r) r.tick = t.checked; paintFoot(); }
        else if (t.dataset.tsOld != null) { st.old = t.checked; paint(); }
      });
      el.addEventListener('click', e => {
        const b = e.target.closest('button'); if (!b || !el.contains(b)) return;
        const d = b.dataset;
        if (d.tsStop != null) { ctl.abort(); st.busy = false; for (const r of st.rows.values()) if (r.status === 'wait') r.status = 'none'; st.error = '그만했어요. 직접 정할 수는 있어요.'; paint(); return; }
        const id = d.tsPlay || d.tsNext || d.tsHand, r = id ? rowOf(id) : null; if (!r) return;
        if (d.tsPlay) {
          const box = el.querySelector('[data-ts-player="' + CSS.escape(id) + '"]'), open = !box.hidden;
          stopPlay(); if (open) return;
          box.hidden = false; b.setAttribute('aria-expanded', 'true'); player = play(box, m, r.sec); player.play();
        } else if (d.tsNext) {
          setIdx(r, (r.idx + 1) % r.candidates.length);
          if (already(r.p, r.sec)) r.tick = false;
          paintRow(r);
        } else if (d.tsHand) {
          stopPlay(); editor?.destroy();
          const box = el.querySelector('[data-ts-edit="' + CSS.escape(id) + '"]'); box.hidden = false;
          editor = handEditor(box, m, r.sec, {
            onDone:sec => { editor = null; r.sec = sec; r.by = 'hand'; r.idx = -1; r.tick = true; paintRow(r); },
            onCancel:() => { editor = null; box.hidden = true; box.innerHTML = ''; }});
          box.scrollIntoView?.({block:'nearest'});
        }
      });
      foot.querySelector('[data-ts-attach]').onclick = () => {
        const list = ticked(); if (!list.length || st.busy) return;
        const date = M.dateOf(m) || l.date || VZ.today(), now = Date.now();
        const ok = save(d => {
          for (const r of list) {
            const gid = IM.issueFor(d, r.p.id, {now, uid:VZ.uid()});
            IM.attachTake(d, {issueId:gid, mediaId:m.id, role:'take', date, lessonId:fromLesson ? l.id : '', duration:len,
              segment:{start:r.sec.start, end:r.sec.end, measures:measureText(r.p.measures), segBy:r.by === 'hand' ? 'hand' : 'auto'}}, {now});
          }
        }, list.length + '개 ' + N + '에 구간을 붙였어요. 녹음은 그대로예요.');
        if (ok) close();
      };
      paintFoot();
    }});
}

// ---------- the attach sheet's 구간 line ----------
/**
 * line(host, {media, target:() => {pointIds, songId}, take}) → {segment()} — in app/issue-takes.js attachSheet.
 *   전체 / 구간. 전체 is the default (owner 2026-12-09: a found section is a guess); 구간만 searches when the chosen 디렉션 has measures
 *   (found the same way, the score converted) or is set by hand. segment(): undefined (no change: the line was not used
 *   and the take had nothing), null (전체) or {start, end, measures, segBy}. Nothing is written here.
 */
function line(host, {media:m, target, take = null} = {}) {
  if (!host || !m) return {segment:() => undefined};
  const len = lengthOf(m), had = take ? IM.section(take) : null;
  let mode = had ? 'part' : 'whole', sec = had ? {start:had.start, end:had.end} : null, by = had?.segBy || '', cands = [], idx = 0, ctl = null, player = null, editor = null, forKey = '', status = '', touched = false, missed = '';
  const tgt = () => target?.() || {points:[]};
  const pointOf = () => tgt().points.find(p => p?.measures) || tgt().points[0] || null;
  const html = () => {
    const p = pointOf(), canAuto = !!p?.measures;
    return '<fieldset class="ts-line" data-ts-line><legend>구간</legend><div class="ts-seg"><label class="ts-seg-item"><input type="radio" name="ts-mode" value="whole"' + (mode === 'whole' ? ' checked' : '') + '><span>전체' + (len ? ' · ' + esc(VZ.clock(len)) : '') + '</span></label>' +
      '<label class="ts-seg-item"><input type="radio" name="ts-mode" value="part"' + (mode === 'part' ? ' checked' : '') + '><span>구간만</span></label></div>' +
      (mode === 'whole' && missed ? '<p class="small muted ts-missed" data-ts-missed>' + (missed === 'score' ? '악보가 변환되지 않아 구간을 자동으로 못 찾았어요.' : missed === 'measures' ? '마디가 없어 구간을 자동으로 못 찾았어요.' : missed === 'outside' ? '이 녹음에 없는 마디라 구간을 못 찾았어요.' : '구간을 자동으로 못 찾았어요.') + ' 필요하면 ‘구간만’에서 직접 정해 주세요.</p>' : '') +
      (mode === 'part' ? '<div class="ts-line-body" data-ts-line-body>' +
        (ctl ? '<p class="ts-progress" role="status"><span data-ts-stage>녹음 듣는 중…</span><button type="button" class="btn ghost sm" data-ts-stop>그만하기</button></p>' :
          '<p class="ts-sec"><span class="ts-time" data-ts-sec>' + esc(sec ? secText(sec) + (p?.measures ? ' · ' + measureText(p.measures) + '마디' : '') : canAuto && status !== 'hand' ? (status === 'none' ? '녹음에서 찾지 못했어요' : '아직 정하지 않았어요') : '구간을 직접 정해 주세요') + '</span>' +
          (sec ? markHtml(by === 'hand' ? 'hand' : cands[idx]?.by === 'mr' ? (cands[idx].good ? 'mr' : 'mrPart') : cands[idx]?.by === 'whole' ? 'whole' : cands[idx]?.good ? 'good' : by === 'auto' ? 'check' : 'hand') : '') + '</p>' +
          '<div class="ts-acts"><button type="button" class="ts-act" data-ts-hand>직접 정하기</button>' + (sec ? '<button type="button" class="ts-act" data-ts-play aria-expanded="false">▶ 들어 보기</button>' : '') + (cands.length > 1 ? '<button type="button" class="ts-act" data-ts-next>다른 곳 <small>' + (idx + 1) + '/' + cands.length + '</small></button>' : '') +
          (canAuto && !cands.length ? '<button type="button" class="ts-act" data-ts-find>구간 추측해 보기</button>' : '') + '</div>') +
        '<div class="ts-player" data-ts-player hidden></div><div class="ts-editor" data-ts-edit hidden></div></div>' : '') + '</fieldset>';
  };
  const paint = () => { player?.destroy(); player = null; editor?.destroy(); editor = null; host.innerHTML = html(); };
  const search = async () => {
    const p = pointOf(); if (!p?.measures) { paint(); return; }
    ctl?.abort(); const mine = ctl = new AbortController(); paint();
    let found = null; try { found = (await find(m, [{...p, songId:p.songId || tgt().songId || m.songId || ''}], {signal:mine.signal, onProgress:(t, x) => { const s = host.querySelector('[data-ts-stage]'); if (s && ctl === mine) s.textContent = t + (x != null ? ' ' + Math.round(x * 100) + '%' : ''); }})).get(p.id); } catch { found = null; }
    if (ctl !== mine) return;
    ctl = null;
    cands = found?.candidates || []; idx = 0; status = found?.status || 'none';
    if (cands[0]) { sec = {start:cands[0].start, end:cands[0].end}; by = 'auto'; }
    // Nothing found and the person has not chosen: back to 전체 (as before 구간), saying so; 구간만 → 직접 정하기 stays.
    else if (!touched) { sec = null; mode = 'whole'; missed = found?.why || 'none'; }
    paint();
  };
  /** The chosen 디렉션 changed: a found section belongs to the old one. */
  const retarget = () => {
    const p = pointOf(), key = (p?.id || '') + ':' + (p?.measures ? measureText(p.measures) : '');
    if (key === forKey) return; forKey = key;
    // 전체 by default (owner 2026-12-09): a found section is a guess, so it is never taken without 구간만 being chosen.
    if (!touched && !had) { mode = 'whole'; sec = null; cands = []; by = ''; status = ''; missed = ''; }
    paint();
    if (mode === 'part' && !sec && p?.measures) search();
  };
  host.addEventListener('change', e => { if (e.target.name === 'ts-mode') { mode = e.target.value; touched = true; paint(); if (mode === 'part' && !sec && !cands.length && pointOf()?.measures) search(); } });
  host.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || !host.contains(b)) return;
    const d = b.dataset;
    if (d.tsStop != null) { ctl?.abort(); ctl = null; status = 'none'; paint(); }
    else if (d.tsFind != null) search();
    else if (d.tsPlay != null) { const box = host.querySelector('[data-ts-player]'), open = !box.hidden; player?.destroy(); player = null; box.hidden = true; box.innerHTML = ''; b.setAttribute('aria-expanded', 'false'); if (open) return; box.hidden = false; b.setAttribute('aria-expanded', 'true'); player = play(box, m, sec); player.play(); }
    else if (d.tsNext != null) { idx = (idx + 1) % cands.length; sec = {start:cands[idx].start, end:cands[idx].end}; by = 'auto'; touched = true; paint(); }
    else if (d.tsHand != null) { player?.destroy(); player = null; const box = host.querySelector('[data-ts-edit]'); box.hidden = false; editor = handEditor(box, m, sec, {onDone:s => { editor = null; sec = s; by = 'hand'; touched = true; paint(); }, onCancel:() => { editor = null; box.hidden = true; box.innerHTML = ''; }}); }
  });
  retarget();
  return {
    retarget,
    destroy() { ctl?.abort(); ctl = null; player?.destroy(); editor?.destroy(); },
    /** undefined: leave as it is · null: the whole recording · {start, end, measures?, segBy}. */
    segment() {
      if (mode === 'whole') return had || touched ? null : undefined;
      if (!sec) return false; // 구간만 without a section yet
      const p = pointOf();
      return {start:sec.start, end:sec.end, ...(p?.measures ? {measures:measureText(p.measures)} : {}), segBy:by === 'hand' ? 'hand' : 'auto'};
    }};
}
/** Run the worker over decoded samples (a seam the tests may replace). */
const run = (pcm, items, {signal, onProgress, scores = []} = {}) => inWorker(pcm, items, {signal, onProgress, scores});
const api = {findSheet, rowsSheet, line, play, find, scoreFor, itemFor, conversion, run, lessonRecordings, SHORT};
VZ.takeSegments = api;
})();
