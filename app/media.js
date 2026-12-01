/* VOCAL.zip v6 media: IndexedDB store (v5-compatible), cloud merge, player, recorder engine. */
(() => {
'use strict';
const VZ = window.VZ;
const LOCAL_LIMIT = 25 * 1024 * 1024;

/* ---------- storage (same DB / record shape as v5) ---------- */
const typeOf = file => {
  if (file?.type?.startsWith('audio/') || file?.type?.startsWith('video/')) return file.type;
  return ({mov:'video/quicktime',mp4:'video/mp4',m4v:'video/mp4',m4a:'audio/mp4',mp3:'audio/mpeg',wav:'audio/wav',aac:'audio/aac',ogg:'audio/ogg',webm:'video/webm',flac:'audio/flac',caf:'audio/x-caf'})[String(file?.name || '').split('.').pop().toLowerCase()] || 'application/octet-stream';
};
const blobOf = item => item.blob instanceof Blob ? (item.blob.type === typeOf(item) ? item.blob : new Blob([item.blob], {type:typeOf(item)}))
  : item.bytes instanceof ArrayBuffer || ArrayBuffer.isView(item.bytes) ? new Blob([item.bytes], {type:typeOf(item)}) : null;
async function tx(mode, action, onResult) {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open(window.VzipAccountScope?.mediaDb()||'vocalzip_media_v1', 1);
    let blocked = false;
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains('recordings')) req.result.createObjectStore('recordings', {keyPath:'id'}); };
    req.onsuccess = () => { if (blocked) req.result.close(); else resolve(req.result); };
    req.onerror = () => reject(req.error);
    req.onblocked = () => { blocked = true; reject(Error('다른 VOCAL.zip 탭을 닫고 다시 시도해 주세요.')); };
  });
  try {
    return await new Promise((resolve, reject) => {
      const t = db.transaction('recordings', mode), r = action(t.objectStore('recordings'));
      let result; r.onsuccess = () => { result = r.result; if(onResult)try{onResult(result,t);}catch(error){t.abort();reject(error);} }; r.onerror = () => reject(r.error);
      t.oncomplete = () => resolve(result); t.onabort = t.onerror = () => reject(t.error || Error('파일 저장이 중단됐어요.'));
    });
  } finally { db.close(); }
}
const quota = e => e?.name === 'QuotaExceededError' || /quota|space/i.test(e?.message || '') ? Error('기기 저장 공간이 부족해요. 공간을 확보하거나 클라우드에 저장해 주세요.') : e;
/** Globals relied on by cloud-sync.js. */
window.vzipStorePracticeMedia = async item => {
  item={...item,localRevision:globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2)};
  if(window.VzipAccountScope){
    if(item.accountOwner&&item.accountOwner!==window.VzipAccountScope.owner)throw Error('다른 계정의 녹음은 저장할 수 없어요.');
    item={...item,accountOwner:window.VzipAccountScope.owner};
  }
  try {
    if (item.blob.size > LOCAL_LIMIT) { await tx('readwrite', s => s.put(item)); return; }
    const bytes = await item.blob.arrayBuffer();
    const local = {...item, blob:new Blob([bytes], {type:typeOf(item)})};
    try { await tx('readwrite', s => s.put(local)); }
    catch (error) {
      if (error.name !== 'DataCloneError' && !/Blob|File data/i.test(error.message || '')) throw error;
      const fallback = {...local, bytes}; delete fallback.blob;
      await tx('readwrite', s => s.put(fallback));
    }
  } catch (e) { throw quota(e); }
};
window.vzipReadMedia = () => tx('readonly', s => s.getAll());
window.vzipMediaBlob = blobOf; window.vzipMediaType = typeOf;

const M = VZ.media = {typeOf, blobOf, LOCAL_LIMIT};
let cache = null, loading = null, generation = 0, cloudError = '';
window.VzipAccountScope?.beforeLeave(()=>{M.invalidate();document.querySelectorAll('audio,video').forEach(el=>{el.pause();el.removeAttribute('src');el.load();});});
M.cloudError = () => cloudError;
/** Any change (login, upload, edit) starts a new generation; results of older reads are never cached. */
M.typeOf = typeOf;
M.invalidate = () => { cache = null; generation++; };
/** Local + cloud items merged by id, newest first. */
M.list = async (force) => {
  if (cache && !force) return cache;
  const mine = generation;
  if (loading && loading.generation === mine) return loading.promise;
  const promise = (async () => {
    const map = new Map();
    let failed = '';
    try { (await window.vzipReadMedia()).forEach(x => map.set(x.id, {...x, local:true})); } catch (e) { console.error(e); failed = '이 기기의 파일을 읽지 못했어요.'; }
    if (window.vzipCloudSignedIn?.()) {
      try { mergeCloud(map, await window.vzipCloudMediaList()); }
      catch (e) { failed = '클라우드 목록을 불러오지 못했어요: ' + e.message; }
    }
    const list = sortList(map);
    // A read that started before a login/change, or that missed a source, is shown but not kept.
    if (generation === mine && !window.VzipAccountScope?.leaving) { cloudError = failed; if (!failed) cache = list; }
    if(window.VzipAccountScope?.leaving)return [];
    return list;
  })();
  loading = {generation:mine, promise};
  try { return await promise; } finally { if (loading?.promise === promise) loading = null; }
};
M.cached = () => cache || [];
function mergeCloud(map, items) {
 // The cloud is authoritative for song/metadata. A stale device copy must not hide a
 // song that was already assigned on another device. Keep the device-only media bytes.
 items.forEach(remote=>{
  const local=map.get(remote.id);
  map.set(remote.id,{
   ...local,...remote,cloud:true,local:!!local,
   ...(local?.blob?{blob:local.blob}:{}),
   ...(local?.bytes?{bytes:local.bytes}:{})
  });
 });
}
// Newest recording day first (the file's own date), then newest saved.
const sortList = map => [...map.values()].sort((a, b) => (M.dateOf(b) || '').localeCompare(M.dateOf(a) || '') || (b.created || 0) - (a.created || 0));
/** The list as last kept on this device (no network), to draw a screen at once while M.list() refreshes. Null if none. */
M.peek = async () => {
  if (cache) return cache;
  if (!window.vzipCloudSignedIn?.()) return null;
  let cloud = null; try { cloud = await window.vzipCloudMediaCached?.(); } catch {}
  if (!cloud) return null;
  const map = new Map(); try { (await window.vzipReadMedia()).forEach(x => map.set(x.id, {...x, local:true})); } catch {}
  mergeCloud(map, cloud); return sortList(map);
};
/** Sign ahead the R2 files about to be shown, so a tap can play at once (one request per 100 files). */
M.prefetch = items => {
  const keys = items.filter(m => m.storageProvider === 'r2' && m.r2Key && !blobOf(m)).map(m => m.r2Key);
  // A take fixed to play in both ears (M.playSrc) plays its copy: sign that one too.
  for (const m of items) { const p = M.playbackOf?.(m); if (p?.r2Key && !M.playbackBlob(m)) keys.push(p.r2Key); }
  if (keys.length) window.VzipR2?.prefetch?.(keys).catch?.(() => {});
};
/** A source that is ready without waiting (device file, or an R2 link already here), else null. */
M.srcNow = item => {
  const blob = blobOf(item); if (blob) return {url:URL.createObjectURL(blob), revoke:true};
  const link = item.cloud && item.storageProvider === 'r2' && item.r2Key ? window.VzipR2?.cachedUrl?.(item.r2Key) : '';
  return link ? {url:link, revoke:false} : null;
};
/** File name from song + recording day ("곡 2026.11.02"); numbered when that name is taken. */
const usedNames = new Set();
M.autoName = (songTitle, ymd, exceptId = '', list = cache || []) => {
  const base = (String(songTitle || '').trim() || '녹음') + (ymd ? ' ' + ymd.replace(/-/g, '.') : '');
  const taken = new Set([...list.filter(m => m.id !== exceptId).map(m => M.label(m)), ...usedNames]);
  let name = base, n = 2;
  while (taken.has(name)) name = base + ' ' + n++;
  return name;
};
M.reserveName = name => { usedNames.add(name); };
/** Calendar day of a recording: explicit recordedDate (metadata or manual) wins over the timestamp. */
M.dateOf = item => /^\d{4}-\d{2}-\d{2}$/.test(item?.recordedDate || '') ? item.recordedDate : Number(item?.created) > 0 ? VZ.dayOfMs(Number(item.created)) : '';
M.isVideo = item => typeOf(item).startsWith('video/');
M.label = item => item.name || '이름 없는 녹음';
M.sourceLabel = s => ({practice:'연습', record:'연습', lesson:'레슨', import:'가져옴'})[s] || '연습';
/** Recordings belong to a lesson or a practice: the record they are linked to, else their origin.
 * Files not linked anywhere count as practice (like their time does). */
/* One id → lesson / practice lookup for all recordings instead of scanning every lesson and practice per recording
 * (a 2,000-file list asks this for each row). Dropped when the data changes and at the end of the current task, so an
 * edit is never answered from an old lookup. First lesson / practice in saved order wins, as before. */
let ownerIndex = null;
const dropOwnerIndex = () => { ownerIndex = null; };
window.addEventListener('vzip:data-changed', dropOwnerIndex);
const owners = () => {
  const db = VZ.db;
  if (ownerIndex?.db === db) return ownerIndex;
  const lessons = new Map(), practices = new Map();
  for (const l of db.lessons) for (const r of l.recordings || []) if (r && !lessons.has(r.id)) lessons.set(r.id, l);
  for (const p of db.practices) for (const id of p.mediaIds || []) if (!practices.has(id)) practices.set(id, p);
  ownerIndex = {db, lessons, practices};
  queueMicrotask(dropOwnerIndex);
  return ownerIndex;
};
M.owner = item => {
  const index = owners(), id = item.id;
  const lesson = index.lessons.get(id), practice = index.practices.get(id);
  if (lesson) return {kind:'lesson', lesson, practice};
  if (practice) return {kind:'practice', practice};
  return {kind:item.source === 'lesson' ? 'lesson' : 'practice'};
};
/** 공연 / 레슨 / 연습: the user's own choice wins; otherwise where the file is linked or came from. */
M.OCCASIONS = [['performance', '공연'], ['lesson', '레슨'], ['practice', '연습']];
M.occasion = item => ['performance', 'lesson', 'practice'].includes(item?.occasion) ? item.occasion : M.owner(item).kind;
M.occasionLabel = k => ({performance:'공연', lesson:'레슨', practice:'연습'})[k] || '연습';
/** Recording purpose, independent of its song link and lesson/practice ownership.
 * Older untagged recordings remain in song search unless positively identified as room exercises. */
M.RECORDING_CATEGORIES=[['song','곡 녹음'],['lesson','레슨 녹음'],['training','트레이닝'],['room','연습실']];
M.recordingCategory=item=>{
 const explicit=String(item?.recordingCategory||'');
 if(['song','lesson','training','room'].includes(explicit))return explicit;
 if(item?.source==='practice-room'||(item?.source==='practice'&&/^[a-zA-Z0-9-]{8,80}-[01]$/.test(String(item?.id||''))))return 'room';
 if(M.occasion(item)==='lesson')return 'lesson';
 const owner=M.owner(item),practice=owner.practice;
 if(practice?.practiceRoom)return 'room';
 if(practice?.practiceMode==='training')return 'training';
 return 'song';
};
M.songSearchEligible=item=>['song','lesson'].includes(M.recordingCategory(item));
/** 녹음 유형 as it is written everywhere (tabs, rows, sheets, menus): the category's name. 공연 is a tag on a recording
 * (occasion 'performance'), not another type. app/recording-kind-menu.js changes them. */
M.recordingTypeName=kind=>(M.RECORDING_CATEGORIES.find(([key])=>key===kind)||M.RECORDING_CATEGORIES[0])[1];
M.isPerformance=item=>item?.occasion==='performance';
M.recordingTypeText=item=>M.recordingTypeName(M.recordingCategory(item))+(M.isPerformance(item)?' · 공연':'');

const changed = () => { M.invalidate(); window.dispatchEvent(new Event('vzip:v6-media')); };
['vzip:cloud-media-changed', 'vzip:media-saved', 'vzip:media-updated', 'vzip:auth-changed'].forEach(n => window.addEventListener(n, changed));

/** Save a freshly captured or imported blob. Large blobs go to the cloud when signed in. */
M.saveBlob = async (item, onProgress, signal) => {
  if(window.VzipAccountScope?.leaving)throw Error('계정이 변경되고 있어요. 녹음은 원래 계정 공간에 보존돼요.');
  let saved = item;
  if (item.blob.size > LOCAL_LIMIT) {
    if (!window.vzipCloudSignedIn?.()) throw Error('25MB 초과 파일은 로그인 후 클라우드에 저장할 수 있어요.');
    const type = item.type.split(';')[0], ext = (item.name.match(/\.(\w+)$/) || [])[1] || (type.includes('mp4') ? 'mp4' : type.includes('quicktime') ? 'mov' : 'webm');
    const file = new File([item.blob], item.name.replace(/\.\w+$/, '') + '.' + ext, {type:item.type, lastModified:item.created || Date.now()});
    saved = await window.vzipCloudImport(file, {...item, blob:undefined, name:item.name.replace(/\.\w+$/, '')}, onProgress, {signal});
  } else {
    await window.vzipStorePracticeMedia(item);
  }
  window.dispatchEvent(new CustomEvent('vzip:media-saved', {detail:{id:saved.id, source:item.source, durationSeconds:item.durationSeconds}}));
  return saved;
};
/** Import a picked File. Videos become their original audio (vzipPrepareMedia, from main);
 * the capture date comes from file metadata unless the user picked one (choice.date). */
M.importFile = async (file, choice, onProgress, signal) => {
  if(window.VzipAccountScope?.leaving)throw Error('계정이 변경되고 있어요.');
  const type = typeOf(file);
  if (!/^(audio|video)\//.test(type)) throw Error('지원하지 않는 형식이에요.');
  if (!file.size) throw Error('빈 파일은 가져올 수 없어요.');
  if (file.size > (window.VzipChunks?.MAX_SIZE || 1073741824)) throw Error('파일당 최대 1GB까지 가져올 수 있어요.');
  if (!window.vzipPrepareMedia) throw Error('가져오기 모듈을 불러오지 못했어요. 새로고침해 주세요.');
  // Keep the same File identity so trusted parser metadata can be reused after import review.
  const prepared = await window.vzipPrepareMedia(file, {signal, onProgress:msg => onProgress?.(msg)});
  try {
    if(window.VzipAccountScope?.leaving)throw Error('계정이 변경되어 가져오기를 중단했어요.');
    const out = prepared.file, meta = {...prepared.metadata};
    if(out===file&&Number.isFinite(choice.durationSeconds)&&choice.durationSeconds>0)meta.durationSeconds=choice.durationSeconds;
    // Keep the length so practice time can include imported files.
    if (!(Number(meta.durationSeconds) > 0)) meta.durationSeconds = await M.measure({blob:out, type:out.type || typeOf(out), name:out.name}, 8000);
    // A file named yyyy-MM-dd_HH-mm-ss keeps that exact time (also when the chosen date is the same day).
    const named = window.VzipMediaDates?.fromName?.(file.name);
    if (named?.timeless && (!choice.date || choice.date === named.recordedDate)) {
      // Month-day names ("11-5 #10.m4a") give the day; the file's own time is kept when it is on that day.
      if (meta.recordedDate !== named.recordedDate) { const d = VZ.parseYmd(named.recordedDate), keep = new Date(meta.created || file.lastModified || Date.now()); Object.assign(meta, {created:new Date(d.getFullYear(), d.getMonth(), d.getDate(), keep.getHours(), keep.getMinutes()).getTime(), recordedDate:named.recordedDate, dateSource:'filename'}); }
    } else if (named && (!choice.date || choice.date === named.recordedDate)) Object.assign(meta, named);
    else if (choice.date) {
      const d = VZ.parseYmd(choice.date), keep = new Date(meta.created || file.lastModified || Date.now());
      Object.assign(meta, {created:new Date(d.getFullYear(), d.getMonth(), d.getDate(), keep.getHours(), keep.getMinutes()).getTime(), recordedDate:choice.date, dateSource:'manual'});
    }
    // A file given a song is named after the song and its recording day.
    const day = /^\d{4}-\d{2}-\d{2}$/.test(meta.recordedDate || '') ? meta.recordedDate : VZ.ymd(new Date(meta.created || file.lastModified || Date.now()));
    const title = choice.songId ? VZ.songTitle(choice.songId) : '';
    const name = choice.name || (title ? M.autoName(title, day) : file.name.replace(/\.[^.]+$/, ''));
    // choice.extra carries import facts (source type, original file name, hash, imported time) kept with the file.
    const info = {...meta, ...(choice.extra || {}), id:choice.id, name, nameMode:choice.name?'manual':'auto', autoName:choice.name?null:name, originalFilename:choice.extra?.originalFilename||file.name, type:out.type || typeOf(out), songId:choice.songId || '', song:choice.song || '', source:'import'};
    if(title&&!choice.name)info.review=window.VzipMediaNaming?.keepPrevious(info.review,info.originalFilename,name)||info.review||'';
    let saved;
    // Large files, and bulk imports (choice.direct), go straight to the cloud from the picked file: no device copy, so a
    // thousand files never fill Safari's storage. "Done" then means the server confirmed the row (see vzipCloudImport).
    if (window.vzipCloudSignedIn?.() && (out.size > LOCAL_LIMIT || choice.direct)) {
      saved = {...await window.vzipCloudImport(out, info, p => onProgress?.(p), {signal}), cloud:true};
    } else if (window.vzipCloudSignedIn?.()) {
      // Signed in: keep the file on this device first, then the cloud upload runs from that copy.
      // iOS pauses web apps in the background; the upload resumes on return and nothing is lost.
      if (signal?.aborted) throw new DOMException('취소', 'AbortError');
      saved = {...info, blob:out, importedAt:Date.now(), local:true, pendingUpload:true};
      await window.vzipStorePracticeMedia(saved);
      M.uploadFirst(saved.id); // ahead of older device files still waiting for the background backup
      window.dispatchEvent(new CustomEvent('vzip:media-saved', {detail:{id:saved.id, source:'import'}}));
    } else {
      if (out.size > LOCAL_LIMIT) throw Error('25MB 초과 음원은 로그인 후 가져올 수 있어요.');
      if (signal?.aborted) throw new DOMException('취소', 'AbortError');
      saved = {...info, blob:out, importedAt:Date.now(), local:true};
      await window.vzipStorePracticeMedia(saved);
      window.dispatchEvent(new CustomEvent('vzip:media-saved', {detail:{id:saved.id, source:'import'}}));
    }
    // Only a saved file claims its name, so a failed attempt retries under the same name.
    if (title) M.reserveName(name);
    window.dispatchEvent(new CustomEvent('vzip:media-imported', {detail:{id:info.id, date:info.recordedDate}}));
    onProgress?.(100);
    return {...saved, originalSize:file.size, savedSize:out.size, extracted:!!meta.audioExtraction, flac:!!meta.losslessFlac};
  } finally { await prepared.dispose(); }
};
const namePatch=(item,changes)=>window.VzipMediaNaming?.patch(item,changes,id=>VZ.db.songs.find(song=>song.id===id)?.title)||changes;
const nameFields=metadata=>Object.fromEntries(['name','nameMode','autoName','review'].filter(key=>Object.hasOwn(metadata,key)).map(key=>[key,metadata[key]]));
M.update = async (item, changes, {quiet = false} = {}) => {
  changes={...changes};if(changes.name===item.name)delete changes.name;
  const cloud=item.cloud?await window.vzipCloudMediaUpdate(item,changes):null;
  let updated=cloud;
  if(item.local){
    const stored=(await window.vzipReadMedia()).find(x=>x.id===item.id);
    if(stored){updated={...stored,...namePatch(stored,changes),...(cloud?nameFields(cloud):{}),...(cloud?.cloudEditBase?{cloudEditBase:cloud.cloudEditBase}:{})};await tx('readwrite',s=>s.put(updated));}
  }
  if(!quiet)window.dispatchEvent(new CustomEvent('vzip:media-updated',{detail:{id:item.id,changes,cloudDone:!!item.cloud}}));
  return updated;
};
/** Conservative song-only change for bulk suggestions.
 * Cloud metadata is merged under a database compare-and-swap, not overwritten from a list snapshot. */
M.assignSongSafe=async(item,changes,{expectedSongId='',expectedSong='',expectedUpdatedAt=null}={})=>{
 const selected={songId:String(changes.songId||''),song:String(changes.song||'')};
 let existing=null;
 if(item.local){
  existing=(await window.vzipReadMedia()).find(x=>x.id===item.id);
  if(existing&&((existing.songId||'')!==expectedSongId||(existing.song||'')!==expectedSong))
   throw Error('이 기기에서 곡이 변경됐어요. 목록을 새로고침해 주세요.');
 }
 let cloudResult=null;
 if(item.cloud){
  if(!window.vzipCloudMediaAssignSong)throw Error('곡 전용 안전 저장 기능을 확인할 수 없어요.');
  cloudResult=await window.vzipCloudMediaAssignSong(item,selected,{expectedSongId,expectedSong,expectedUpdatedAt});
 }
 if(item.local&&existing)await tx('readwrite',s=>s.put({...existing,...namePatch(existing,selected),...(cloudResult?.metadata?nameFields(cloudResult.metadata):{}),...(cloudResult?.metadata?.cloudEditBase?{cloudEditBase:cloudResult.metadata.cloudEditBase}:{})}));
 // Only the song changed; the cloud row (if any) is already written: the sync layer must not re-send device fields.
 window.dispatchEvent(new CustomEvent('vzip:media-updated',{detail:{id:item.id,changes:selected,cloudDone:!!item.cloud}}));
 return cloudResult||{updatedAt:null};
};
/* ---------- durations ---------- */
/** Read a file's length from its metadata only (no full download/decode). */
M.measure = (item, timeout = 15000) => new Promise(async resolve => {
  let src = null, el = null, timer = null;
  const done = value => { clearTimeout(timer); if (el) { el.removeAttribute('src'); el.load?.(); } if (src?.revoke) URL.revokeObjectURL(src.url); resolve(value); };
  try { src = await M.src(item); } catch { done(0); return; }
  el = document.createElement('audio'); el.preload = 'metadata'; el.muted = true;
  el.onloadedmetadata = () => done(Number.isFinite(el.duration) && el.duration > 0 ? Math.round(el.duration * 10) / 10 : 0);
  el.onerror = () => done(0);
  timer = setTimeout(() => done(0), timeout);
  el.src = src.url;
});
const measured = new Set();
/** Fill missing durations (imports before this change were saved without one). Returns how many were filled. */
M.fillDurations = async (items, {limit = 10} = {}) => {
  // A few at a time: each one reads the start of the file, and hundreds would crowd out playback on a phone.
  let filled = 0, tried = 0;
  for (const item of items) {
    if (Number(item.durationSeconds) > 0 || measured.has(item.id)) continue;
    if (tried++ >= limit) break;
    measured.add(item.id);
    const seconds = await M.measure(item);
    if (!seconds) continue;
    try { await M.update(item, {durationSeconds:seconds}, {quiet:true}); item.durationSeconds = seconds; filled++; } catch {}
  }
  if (filled) { M.invalidate(); window.dispatchEvent(new Event('vzip:v6-media')); }
  return filled;
};
const removing = new Set();
M.confirmRemove = item => VZ.confirm('파일 영구 삭제', '“' + M.label(item) + '” 파일을 삭제할까요?\n\n이 기기와 클라우드의 파일 및 연결을 삭제해요. 연습·레슨 기록, 메모와 연습 시간은 남아요. 다른 기기에 따로 내려받은 사본은 남을 수 있어요. 파일은 복구할 수 없어요.', {ok:'파일 영구 삭제', danger:true});
const deleteLocalToken=row=>{
 if(!row)return null;
 const metadata=Object.fromEntries(Object.keys(row).filter(k=>!['blob','bytes'].includes(k)).sort().map(k=>[k,row[k]]));
 return JSON.stringify({metadata,blob:row.blob?{size:row.blob.size,type:row.blob.type}:null,bytes:row.bytes?.byteLength??null});
};
M.localDeleteInfo=async id=>{
 const owner=window.VzipAccountScope?.owner,row=await tx('readonly',s=>s.get(id));
 if(window.VzipAccountScope&&(window.VzipAccountScope.leaving||window.VzipAccountScope.owner!==owner))throw Error('계정이 변경됐어요.');
 if(row?.accountOwner&&row.accountOwner!==owner)throw Error('다른 계정의 파일은 확인할 수 없어요.');
 return {token:deleteLocalToken(row),name:String(row?.name||''),exists:!!row};
};
M.remove = async (item,{expectedLocal}={}) => {
  const currentOwner=()=>window.VzipAccountScope?window.VzipAccountScope.owner:(window.vzipCloudSignedIn?.()?window.vzipCloudUserId():'device');
  const removalOwner=currentOwner(),removalSession=window.VZIP_SNAPSHOT_REVISION_ENABLED===true?window.vzipCloudSessionId?.():null;
  const guard=()=>{
    if(window.VzipAccountScope?.leaving||currentOwner()!==removalOwner||removalSession&&(window.VZIP_SNAPSHOT_REVISION_ENABLED!==true||window.vzipCloudSessionId?.()!==removalSession))throw Error('계정 또는 세션이 변경되어 파일 삭제를 멈췄어요.');
  };
  guard();
  const bound=window.vzipPendingMediaDeletes?.().find(job=>job.id===item.id&&job.owner===removalOwner&&job.session===removalSession&&job.localStamp);
  if(bound){
    const info=await M.localDeleteInfo(item.id);guard();
    if(bound.object&&bound.phase==='cloud-complete'&&!info.exists){await window.vzipMediaDeleteAcknowledge?.(item.id);guard();changed();return;}
    if(await window.VzipSnapshotTransport.localStamp(info.token)!==bound.localStamp)throw Object.assign(Error('중단 후 이 기기의 파일이 바뀌었어요. 새 파일은 유지돼요.'),{code:'localChanged'});
    if(expectedLocal===undefined)expectedLocal=info.token;
  }
  if(removalSession&&expectedLocal===undefined){expectedLocal=(await M.localDeleteInfo(item.id)).token;guard();}
  guard();if(expectedLocal!==undefined&&(await M.localDeleteInfo(item.id)).token!==expectedLocal)throw Object.assign(Error('확인 후 이 기기의 파일이 바뀌었어요. 새 파일은 유지돼요.'),{code:'localChanged'});
  guard();if(item.accountOwner&&item.accountOwner!==removalOwner)throw Error('다른 계정의 파일은 삭제할 수 없어요.');
  if (removing.has(item.id)) throw Error('이미 삭제 중이에요.');
  if (backup.running) throw Error('자동 백업이 끝난 뒤 삭제해 주세요.');
  removing.add(item.id); M.holdBackup(true);
  try {
    // A list snapshot can predate automatic backup. Resolve the cloud copy again.
    if (item.cloud || window.vzipCloudSignedIn?.()) await window.vzipCloudMediaDelete(item);
    guard();
    // Save the unlink intent before removing local bytes; a failed write remains retryable.
    const unlink=()=>{guard();if (!VZ.change(d => window.VzipDataMerge.deleteMedia(d, item.id), {silent:true})) throw Error('파일 연결 정리를 저장하지 못했어요. 다시 시도해 주세요.');};
    if(window.vzipSnapshotDeleteLocalMedia)await window.vzipSnapshotDeleteLocalMedia(item.id,unlink);else unlink();
    for (const player of players) if (player.item.id === item.id) player.destroy();
    guard();
    if(expectedLocal!==undefined)await tx('readwrite',s=>s.get(item.id),(row,t)=>{
      guard();if(deleteLocalToken(row)!==expectedLocal)throw Object.assign(Error('확인 후 이 기기의 파일이 바뀌었어요. 새 파일은 유지돼요.'),{code:'localChanged'});
      t.objectStore('recordings').delete(item.id);
    });else await tx('readwrite', s => {guard();return s.delete(item.id);});
    guard();
    await window.vzipMediaDeleteAcknowledge?.(item.id);
    changed();
  } finally { removing.delete(item.id); M.holdBackup(false); }
};
/** Resume only the same account and Auth session's already confirmed delete intents. */
M.resumeDeletes=async()=>{
 if(window.VZIP_SNAPSHOT_REVISION_ENABLED!==true||!window.vzipCloudSignedIn?.())return;
 const owner=window.vzipCloudUserId?.(),session=window.vzipCloudSessionId?.(),pending=window.vzipPendingMediaDeletes?.()||[];
 for(const job of pending){
  if(job.owner!==owner||job.session!==session)continue;
  try{await M.remove({id:job.id,cloud:true,accountOwner:owner});}
  catch(error){VZ.toast('미완료 파일 삭제: '+error.message,'error');}
 }
};
M.src = async item => {
  const blob = blobOf(item);
  if (blob) return {url:URL.createObjectURL(blob), revoke:true};
  if (item.cloud) return {url:await window.vzipCloudMediaUrl(item), revoke:false};
  throw Error('이 기기와 클라우드 모두에서 원본을 찾지 못했어요.');
};
/* ---------- 양쪽 귀로 고친 파일 (playback copy; app/one-side.js makes it) ----------
 * A take that plays in one ear only can carry `playback` = {v:1, on, kind:'both-ears', type, size, r2Key?…}
 * (app/one-side-model.js): a lossless mono copy made from its live side, FLAC (type 'audio/flac') where the browser that
 * made it plays FLAC, else WAV (type 'audio/wav'; iPhone Safari). The original (blob / bytes / r2Key / path) is
 * never changed. M.src / M.srcNow stay the original (analysis, download, export, moving files read it); the players use
 * M.playSrc / M.playSrcNow, which give the copy while it is on and reachable, and the original otherwise. The copy's
 * bytes on this device sit in the same IndexedDB record as `playbackBlob` (or `playbackBytes` where Safari cannot store
 * a Blob); they are never sent as metadata. Older app versions do not know these fields and play the original. */
const copyOn = item => { const p = item?.playback; return p && typeof p === 'object' && p.v === 1 && p.kind === 'both-ears' && p.on === true && Number(p.size) > 0 ? p : null; };
M.playbackOf = copyOn;
/** The copy's bytes kept on this device (whether or not it is on), else null. */
M.playbackBlob = item => {
  const p = item?.playback; if (!p || p.v !== 1) return null;
  const raw = item.playbackBlob instanceof Blob ? item.playbackBlob : item.playbackBytes instanceof ArrayBuffer || ArrayBuffer.isView(item.playbackBytes) ? new Blob([item.playbackBytes]) : null;
  if (!raw || (Number(p.size) > 0 && raw.size !== Number(p.size))) return null;
  return raw.type === (p.type || 'audio/flac') ? raw : new Blob([raw], {type:p.type || 'audio/flac'});
};
let flacPlays = null;
const canPlayType = type => { try { return !!document.createElement('audio').canPlayType?.(type); } catch { return false; } };
/** Whether this browser's <audio> plays a copy of this type (default FLAC). WAV plays everywhere. FLAC: iPhone Safari can
 * answer '' for 'audio/flac' and still know 'audio/x-flac'; where neither is known, a FLAC copy is not played here (the
 * original is; nothing is lost) and a new copy is made as WAV (M.copyType). */
M.canPlayCopy = (type = 'audio/flac') => /^audio\/(x-)?wav/.test(String(type)) ? true : flacPlays ??= canPlayType('audio/flac') || canPlayType('audio/x-flac');
/** The format a new both-ears copy is made in on this device. */
M.copyType = () => M.canPlayCopy('audio/flac') ? 'audio/flac' : 'audio/wav';
const copyCloud = p => !!p.r2Key && !!window.vzipCloudSignedIn?.() && !!window.VzipR2?.configured?.();
/** For players: a source ready now — the copy when it is on (null while its cloud link is still coming), else M.srcNow. */
M.playSrcNow = item => {
  const p = copyOn(item);
  if (p && M.canPlayCopy(p.type)) {
    const blob = M.playbackBlob(item); if (blob) return {url:URL.createObjectURL(blob), revoke:true, copy:true};
    if (copyCloud(p)) { const link = window.VzipR2.cachedUrl?.(p.r2Key); return link ? {url:link, revoke:false, copy:true} : null; }
  }
  return M.srcNow(item);
};
/** For players: the copy when it is on and reachable, else the original (M.src). */
M.playSrc = async item => {
  const p = copyOn(item);
  if (p && M.canPlayCopy(p.type)) {
    const blob = M.playbackBlob(item); if (blob) return {url:URL.createObjectURL(blob), revoke:true, copy:true};
    if (copyCloud(p)) { try { return {url:await window.VzipR2.url(p.r2Key), revoke:false, copy:true}; } catch (e) { console.warn('copy link', e?.message); } }
  }
  return M.src(item);
};
const copyMediaId = id => String(id) + '-both';
/** Upload a copy's bytes to R2 next to the original, under its own id (<id>-both), so the original object is never
 * touched. Returns {key, size, etag}. Only called after the user's tap on 양쪽으로 고치기 (or to finish that copy's
 * cloud upload after the original's own backup). */
M.uploadPlayback = async (item, blob, {signal, onProgress} = {}) => {
  const R2 = window.VzipR2;
  if (!window.vzipCloudSignedIn?.() || !R2?.configured?.()) throw Error('클라우드에 로그인해야 올릴 수 있어요.');
  if (window.VZIP_SNAPSHOT_REVISION_ENABLED === true) throw Error('지금 클라우드 저장 방식에서는 아직 고친 파일을 올릴 수 없어요.');
  if (!await R2.ready()) throw Error('클라우드 저장소(R2)에 연결하지 못했어요.');
  const mediaId = copyMediaId(item.id), owner = window.vzipCloudUserId?.() || '';
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(mediaId)) throw Error('이 녹음은 클라우드에 고친 파일을 둘 수 없어요.');
  // FLAC or WAV (the copy's own type): the key is <id>-both/original.flac or .wav.
  const type = blob.type === 'audio/wav' ? 'audio/wav' : 'audio/flac', ext = type === 'audio/wav' ? 'wav' : 'flac';
  const up = await R2.upload(new File([blob], M.label(item).replace(/[\\/:*?"<>|]/g, '_').slice(0, 80) + ' 양쪽.' + ext, {type}), {mediaId, type, signal, onProgress});
  if (!String(up?.key || '').startsWith('u/' + owner + '/' + mediaId + '/')) throw Error('올린 위치를 확인하지 못했어요.');
  if (Number(up.size) !== blob.size) throw Error('올린 파일 크기가 만든 파일과 달라요.');
  return up;
};
/** Save the `playback` object (and, on this device, the copy's bytes) for one take: this device's record first, then
 * the cloud row. The original's bytes are put back exactly as read (same as M.update). If the cloud write fails, this
 * device's record is put back as it was, so the take plays as before everywhere. */
M.savePlayback = async (item, playback, {blob = null} = {}) => {
  const scope = window.VzipAccountScope, owner = scope?.owner;
  const guard = () => { if (scope && (scope.leaving || scope.owner !== owner)) throw Error('계정이 바뀌어 멈췄어요.'); };
  guard();
  if (item.accountOwner && scope && item.accountOwner !== owner) throw Error('다른 계정의 녹음이에요.');
  const next = JSON.parse(JSON.stringify(playback));
  let before = null;
  if (item.local) {
    const buffer = blob && await blob.arrayBuffer();
    const write = useBytes => tx('readwrite', s => s.get(item.id), (row, t) => {
      guard();
      if (!row) return;
      if (row.accountOwner && scope && row.accountOwner !== owner) throw Error('다른 계정의 녹음이에요.');
      before = row;
      const out = {...row, playback:next};
      if (blob) { delete out.playbackBlob; delete out.playbackBytes; if (useBytes) out.playbackBytes = buffer; else out.playbackBlob = new Blob([buffer], {type:next.type || 'audio/flac'}); }
      t.objectStore('recordings').put(out);
    });
    try { await write(false); }
    catch (error) {
      if (!blob || (error?.name !== 'DataCloneError' && !/Blob|File data/i.test(error?.message || ''))) throw quota(error);
      before = null; await write(true).catch(e => { throw quota(e); });
    }
  }
  if (item.cloud) {
    try { guard(); await window.vzipCloudMediaUpdate(item, {playback:next}); }
    catch (error) {
      if (before) await tx('readwrite', s => s.put(before)).catch(e => console.warn('restore copy state', e?.message));
      throw error;
    }
  }
  M.invalidate();
  window.dispatchEvent(new CustomEvent('vzip:media-updated', {detail:{id:item.id, changes:{playback:next}, cloudDone:!!item.cloud}}));
  return next;
};
// A .bin label or generic server MIME is not an audio format. Only trust the explicit M4A brand.
const downloadType=(bytes,fallback)=>bytes.length>=16&&new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(0)>=16&&String.fromCharCode(...bytes.subarray(4,12))==='ftypM4A '?'audio/mp4':fallback;
M.download = async (item, {filename:originalName, guard:checkCurrent=()=>{}}={}) => {
  const identity=()=>[window.vzipCloudUserId?.()||'device',window.vzipCloudSessionId?.()||'',window.VzipAccountScope?.owner||''].join(':');
  const account=identity(),owner=window.VzipAccountScope?.owner||window.vzipCloudUserId?.()||'device';
  const guard=()=>{
    if(identity()!==account||window.VzipAccountScope?.leaving||item.accountOwner&&item.accountOwner!==owner)throw Error('계정이 바뀌어 다운로드를 멈췄어요.');
    checkCurrent();
  };
  guard();
  const filenameFor=mime=>{
    const suffix = {'audio/mp4':'m4a','audio/mpeg':'mp3','audio/wav':'wav','audio/x-wav':'wav','audio/flac':'flac','audio/aac':'aac','audio/ogg':'ogg','audio/webm':'webm','audio/x-caf':'caf','video/mp4':'mp4','video/quicktime':'mov','video/webm':'webm'}[mime.split(';')[0]] || 'bin';
    const safe=String(originalName||M.label(item)).replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g,'_').trim();
    const ext=originalName&&safe.match(/\.[a-z0-9]{1,8}$/i)?.[0]||'.'+suffix;
    const stem=(originalName&&safe.endsWith(ext)?safe.slice(0,-ext.length):safe.replace(/(?:\.(mov|mp4|m4v|wav|mp3|m4a|flac|aac|ogg|webm|caf|bin))+$/i,'')).trim()||'녹음';
    // Keep one useful extension and leave room for UTF-8 filenames on mobile filesystems.
    const encoder=new TextEncoder();let base='',length=encoder.encode(ext).length;
    for(const char of stem){length+=encoder.encode(char).length;if(length>180)break;base+=char;}
    return base.trimEnd()+ext;
  };
  let mime=typeOf(item);const localBlob=blobOf(item);
  if(localBlob)mime=downloadType(new Uint8Array(await localBlob.slice(0,64).arrayBuffer()),mime);
  guard();let filename=filenameFor(mime);
  const {url, revoke} = await M.src(mime===typeOf(item)?item:{...item,type:mime});
  let href=url, local=revoke;
  try {
    guard();
    const remote=!revoke&&/^https?:$/.test(new URL(url,location.href).protocol);
    if(remote){
      // Both storage providers serve attachments. Never navigate to a bare playback URL.
      const signed=new URL(url,location.href);signed.searchParams.set('download',filename);href=signed.href;
      // WebKit can still hand a cross-origin audio attachment to its full-screen player.
      // Use a same-origin download with the actual audio MIME for normal-size files, including legacy rows without size metadata.
      // The shared reader bounds unknown lengths, stalled transfers and retries; large files retain native streaming.
      if((Number(item.savedSize||item.size)||0)<=200*1024*1024){
        try{
          const bytes=await window.VzipAudioFile.read({source:async()=>{guard();return {url:href,revoke:false};},maxBytes:200*1024*1024});
          guard();mime=downloadType(new Uint8Array(bytes,0,Math.min(64,bytes.byteLength)),mime);filename=filenameFor(mime);
          href=URL.createObjectURL(new Blob([bytes],{type:mime}));local=true;
        }catch(error){if(error.diagnostic?.code!=='size')throw error;}
      }
    }
    guard();
    const a = document.createElement('a'); a.href = href; a.download = filename; document.body.append(a); a.click(); a.remove();
  } finally {if(local)setTimeout(() => URL.revokeObjectURL(href), 10000);}
};

/* ---------- automatic cloud backup ---------- */
/* While signed in, copy device-only files to the user's cloud so they survive a cleared browser,
 * another app context (Safari / home-screen app / in-app browser) or a new phone. Additive only:
 * nothing is overwritten or deleted, and an existing cloud copy with the same id is kept. */
const extOf = type => ({'audio/mp4':'m4a','video/mp4':'mp4','video/quicktime':'mov','audio/mpeg':'mp3','audio/wav':'wav','audio/x-wav':'wav','audio/aac':'aac','audio/ogg':'ogg','audio/flac':'flac','audio/webm':'webm','video/webm':'webm'})[String(type || '').split(';')[0]] || 'bin';
const backup = {running:false, total:0, done:0, failed:0, waiting:false};
M.backupStatus = () => ({...backup});
M.localOnly = items => items.filter(m => m.local && !m.cloud && blobOf(m) && !(VZ.db.deleted?.media || []).includes(m.id));
/** A bulk upload holds the single upload slot; the background backup waits until it ends. */
let held = 0;
/** Files just imported go up before older device files: the running backup re-reads its list and puts them first
 * (the file already uploading is finished, never cut off, so nothing is left half-sent). */
const firstUp = [];
M.uploadFirst = id => { if (!id) return; const i = firstUp.indexOf(id); if (i >= 0) firstUp.splice(i, 1); firstUp.push(id); if (firstUp.length > 500) firstUp.shift(); backup.refresh = true; };
const firstOrder = list => { const rank = m => { const i = firstUp.indexOf(m.id); return i < 0 ? Infinity : i; }; return list.map((m, i) => [m, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(x => x[0]); };
M.holdBackup = on => { held = Math.max(0, held + (on ? 1 : -1)); if (!held) M.scheduleBackup(3000); };
M.backupLocal = async () => {
  if (held) return backup;
  if (backup.running || !window.vzipCloudSignedIn?.() || !window.vzipCloudImport) return backup;
  // Only device files can need uploading: with none on this device there is nothing to ask the server (and no list refresh).
  try { if (!(await window.vzipReadMedia()).length) return backup; } catch {}
  if (backup.running) return backup;
  backup.running = true; backup.waiting = false; M.keepAwake(true);
  const notify = () => window.dispatchEvent(new Event('vzip:v6-backup'));
  try {
    backup.refresh = false;
    let queue = firstOrder(M.localOnly(await M.list(true)));
    const tried = new Set();
    Object.assign(backup, {total:queue.length, done:0, failed:0}); notify();
    while (queue.length) {
      if (!window.vzipCloudSignedIn?.() || held) break;
      // A file imported while this run was going is put at the front instead of waiting for the whole run.
      if (backup.refresh) {
        backup.refresh = false;
        try { queue = firstOrder(M.localOnly(await M.list(true)).filter(m => !tried.has(m.id))); } catch {}
        backup.total = tried.size + queue.length; notify();
        if (!queue.length) break;
      }
      const item = queue.shift(); tried.add(item.id);
      let prepared = null;
      try {
        let blob = blobOf(item), info = {...item};
        delete info.blob; delete info.bytes; delete info.local; delete info.cloud; delete info.playbackBlob; delete info.playbackBytes; delete info.playback;
        // The cloud keeps audio only; device videos (older camera recordings) upload their original audio.
        if (M.isVideo(item)) {
          if (!window.vzipPrepareMedia) throw Error('영상 음원 추출을 사용할 수 없어요.');
          prepared = await window.vzipPrepareMedia(new File([blob], M.label(item) + '.' + extOf(item.type), {type:typeOf(item), lastModified:item.created || Date.now()}));
          blob = prepared.file; info = {...info, ...prepared.metadata, created:item.created, recordedDate:item.recordedDate || prepared.metadata.recordedDate, dateSource:item.dateSource || prepared.metadata.dateSource, type:prepared.file.type};
        }
        const type = blob.type || typeOf(item);
        const file = new File([blob], M.label(item) + '.' + extOf(type), {type, lastModified:item.created || Date.now()});
        const meta = await window.vzipCloudImport(file, {...info, id:item.id, name:M.label(item), type, source:item.source || 'practice'});
        // Fields the importer does not carry (rating, review, waveform) follow in one update. So do the 녹음 유형 fields
        // (occasion, recordingCategory): the importer carries them on a new row, but when the row was already there
        // (an upload that was committed and then lost its answer) only this update brings the type chosen on this device.
        const extra = {}; for (const k of ['rating', 'review', 'waveform', 'importedAt', 'occasion', 'recordingCategory']) if (item[k] != null) extra[k] = item[k];
        if (Object.keys(extra).length) await window.vzipCloudMediaUpdate({...meta, id:item.id}, extra);
        // A take fixed to play in both ears on this device before it reached the cloud: its copy follows the original
        // (the tap on 양쪽으로 고치기 said it is saved to the cloud). A failure here leaves the original's backup as done.
        const copyBlob = M.playbackBlob(item);
        if (copyBlob && item.playback?.v === 1 && !item.playback.r2Key) {
          try {
            const up = await M.uploadPlayback(item, copyBlob);
            await M.savePlayback({...item, ...meta, id:item.id, local:true, cloud:true}, {...item.playback, storageProvider:'r2', r2Key:up.key});
          } catch (e) { console.warn('copy backup', item.id, e?.message); }
        }
        backup.done++;
        const first = firstUp.indexOf(item.id); if (first >= 0) firstUp.splice(first, 1);
        VZ.processingLog?.record(item.id,{state:'done',cloud:true,pendingUpload:false,error:''});
      } catch (e) {
        backup.failed++;
        VZ.processingLog?.record(item.id,{state:'waiting',pendingUpload:true,error:'클라우드 백업: '+(e.message||'다시 시도 예정')});
        // Another upload holds the lock: try again shortly instead of counting it lost.
        if (/다른 파일을 업로드/.test(e.message || '')) backup.waiting = true;
        console.warn('backup failed', item.id, e);
      } finally { await prepared?.dispose?.(); notify(); }
    }
  } finally {
    backup.running = false; M.keepAwake(false); M.invalidate(); notify();
    window.dispatchEvent(new Event('vzip:v6-media'));
    if (backup.waiting) setTimeout(() => M.backupLocal(), 15000);
    // Uploads cut off by leaving the app (or a weak connection) are retried with a growing pause.
    else if (backup.failed) { backup.retries = (backup.retries || 0) + 1; M.scheduleBackup(Math.min(600000, 15000 * 2 ** Math.min(backup.retries, 6))); }
    else backup.retries = 0;
  }
  return backup;
};
/** Keep the screen on while files are being saved or uploaded (where the browser allows it). */
let awake = 0, lock = null;
const relock = async () => { if (awake > 0 && !lock && document.visibilityState === 'visible' && navigator.wakeLock) { try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } catch {} } };
M.keepAwake = on => { awake = Math.max(0, awake + (on ? 1 : -1)); if (awake) relock(); else { lock?.release?.().catch(() => {}); lock = null; } };
// Coming back to the app (or getting a connection back) picks up any upload that was left over.
const resume = () => { if (document.visibilityState !== 'visible') return; relock(); if (window.vzipCloudSignedIn?.() && !backup.running) { backup.retries = 0; M.scheduleBackup(800); } };
document.addEventListener('visibilitychange', resume);
window.addEventListener('online', resume);
window.addEventListener('pageshow', resume);
/* Upload indicator on every screen while the cloud upload runs. */
window.addEventListener('vzip:v6-backup', () => {
  let pill = document.getElementById('vz-upload-pill');
  if (!backup.running || !backup.total) { pill?.remove(); return; }
  if (!pill) { pill = document.createElement('a'); pill.id = 'vz-upload-pill'; pill.href = '#/library'; pill.setAttribute('role', 'status'); document.body.append(pill); }
  pill.textContent = '☁ 클라우드 업로드 중 ' + Math.min(backup.total, backup.done + backup.failed + 1) + '/' + backup.total + ' · 다른 앱을 쓰다 와도 이어서 올라가요';
});
let backupTimer = null;
M.scheduleBackup = (delay = 3000) => { clearTimeout(backupTimer); backupTimer = setTimeout(() => M.backupLocal().catch(() => {}), delay); };
window.addEventListener('vzip:auth-changed', () => { if (window.vzipCloudSignedIn?.()) M.scheduleBackup(4000); });
window.addEventListener('vzip:media-saved', () => M.scheduleBackup(2500));

/* ---------- import helpers ---------- */
/** Cheap fingerprint for duplicate checks: size + first/last 256KB (never reads the whole file). */
M.fingerprint = async file => {
  const edge = 256 * 1024, parts = [new TextEncoder().encode(String(file.size)), new Uint8Array(await file.slice(0, edge).arrayBuffer())];
  if (file.size > edge * 2) parts.push(new Uint8Array(await file.slice(file.size - edge).arrayBuffer()));
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; }
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', all)), b => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
};
/* ---------- player ---------- */
const players = new Set();
M.playing = () => [...players].some(p => !p.el.paused);
M.stopAll = except => players.forEach(p => { if (p !== except) p.pause(); });
M.destroyAll = () => [...players].forEach(p => p.destroy());
window.addEventListener('pagehide', () => M.destroyAll());
/** Custom player with seek, speed and A-B loop. opts: {tools:bool, onReady} */
M.player = (host, item, opts = {}) => {
  const video = M.isVideo(item);
  host.innerHTML = '<div class="player"><div class="player-row"><button type="button" class="player-btn" data-play aria-label="재생"><i class="ph-fill ph-play"></i></button><input type="range" min="0" max="1000" value="0" step="1" aria-label="재생 위치" disabled><span class="time">0:00 / ' + VZ.clock(item.durationSeconds) + '</span></div>' +
    (opts.tools ? '<div class="tools">' + (opts.speed === false ? '' : '<button type="button" class="chip" data-speed>속도 1.0×</button>') + '<button type="button" class="chip" data-a>A 지점</button><button type="button" class="chip" data-b disabled>B 지점</button><button type="button" class="chip" data-clear hidden>반복 해제</button></div>' : '') +
    '<p class="small muted" data-msg role="status"></p></div>';
  const root = host.firstChild, btn = root.querySelector('[data-play]'), range = root.querySelector('input'), time = root.querySelector('.time'), msg = root.querySelector('[data-msg]');
  const el = document.createElement(video ? 'video' : 'audio');
  el.preload = 'metadata'; el.playsInline = true; el.setAttribute('playsinline', '');
  if (video) root.prepend(el);
  let url = null, revoke = false, ready = null, loopA = null, loopB = null, dead = false;
  const duration = () => Number.isFinite(el.duration) && el.duration > 0 ? el.duration : Number(item.durationSeconds) || 0;
  const paint = () => {
    const d = duration();
    if (!range.matches(':active')) range.value = d ? Math.round(el.currentTime / d * 1000) : 0;
    time.textContent = VZ.clock(el.currentTime) + ' / ' + VZ.clock(d);
  };
  // A source already here is set right away, so play() runs inside the tap (iPhone Safari blocks it later).
  // A take fixed to play in both ears plays its copy (M.playSrc); if the copy cannot be played, the original is.
  let copy = false, fellBack = false;
  const now = M.playSrcNow(item);
  if (now) { url = now.url; revoke = now.revoke; copy = !!now.copy; el.src = url; range.disabled = false; ready = Promise.resolve(); }
  const load = () => ready ||= M.playSrc(item).then(r => { if (dead) { if (r.revoke) URL.revokeObjectURL(r.url); return; } url = r.url; revoke = r.revoke; copy = !!r.copy; el.src = url; range.disabled = false; })
    .catch(e => { msg.textContent = '재생할 수 없어요: ' + e.message; ready = null; throw e; });
  const original = () => {
    fellBack = true; const at = el.currentTime || 0, wasPlaying = !el.paused;
    return M.src(item).then(r => {
      if (dead) { if (r.revoke) URL.revokeObjectURL(r.url); return; }
      if (url && revoke) URL.revokeObjectURL(url);
      url = r.url; revoke = r.revoke; copy = false; el.src = url;
      if (at) el.addEventListener('loadedmetadata', () => { try { el.currentTime = at; } catch {} }, {once:true});
      if (wasPlaying) el.play().catch(() => {});
    });
  };
  const api = {
    el, item,
    /** true while the both-ears copy is what plays */
    get copy() { return copy; },
    /* iOS Safari only allows play() inside the tap. When the source is ready, call it
     * synchronously; otherwise fetch it first and ask for one more tap if blocked. */
    play() {
      M.stopAll(api);
      const run = () => el.play().then(() => { msg.textContent = ''; }).catch(e => {
        if (e?.name === 'NotAllowedError') msg.textContent = '재생 버튼을 한 번 더 눌러 주세요.';
        else if (e?.name !== 'AbortError' && !msg.textContent) msg.textContent = '재생할 수 없어요. 이 브라우저가 지원하지 않는 형식일 수 있어요.';
      });
      if (url) return run();
      msg.textContent = item.cloud && !blobOf(item) ? '클라우드에서 불러오는 중…' : '';
      return load().then(() => { if (!dead) return run(); }, () => {});
    },
    pause() { el.pause(); },
    seek(t) { el.currentTime = Math.max(0, Math.min(t, duration() || t)); paint(); },
    setRate(r) { el.playbackRate = r; const b = root.querySelector('[data-speed]'); if (b) b.textContent = '속도 ' + r.toFixed(2).replace(/0$/, '') + '×'; },
    /** The same take after its both-ears copy was switched on or off: play the new source from the same point. */
    reload(next) {
      if (dead) return Promise.resolve();
      item = next; api.item = next;
      const at = el.currentTime || 0, wasPlaying = !el.paused;
      el.pause(); if (url && revoke) URL.revokeObjectURL(url);
      url = null; ready = null; copy = false; fellBack = false;
      const set = r => {
        if (dead) { if (r.revoke) URL.revokeObjectURL(r.url); return; }
        url = r.url; revoke = r.revoke; copy = !!r.copy; el.src = url; range.disabled = false;
        if (at) el.addEventListener('loadedmetadata', () => { try { el.currentTime = at; } catch {} }, {once:true});
        if (wasPlaying) el.play().catch(() => {});
      };
      const n = M.playSrcNow(item);
      if (n) { set(n); return ready = Promise.resolve(); }
      return ready = M.playSrc(item).then(set).catch(e => { msg.textContent = '재생할 수 없어요: ' + e.message; ready = null; });
    },
    load,
    destroy() { dead = true; el.pause(); el.removeAttribute('src'); el.load?.(); if (url && revoke) URL.revokeObjectURL(url); players.delete(api); }
  };
  players.add(api);
  btn.onclick = () => el.paused ? api.play() : api.pause();
  el.onplay = () => { btn.innerHTML = '<i class="ph-fill ph-pause"></i>'; btn.setAttribute('aria-label', '일시정지'); };
  el.onpause = el.onended = () => { btn.innerHTML = '<i class="ph-fill ph-play"></i>'; btn.setAttribute('aria-label', '재생'); };
  el.ontimeupdate = () => { if (loopA != null && loopB != null && el.currentTime >= loopB) el.currentTime = loopA; paint(); };
  el.onloadedmetadata = el.ondurationchange = paint;
  el.onerror = () => { if (copy && !fellBack && !dead) { original().catch(() => {}); return; } const t = typeOf(item); msg.textContent = /webm|ogg/.test(t) && /iP(hone|ad)|Safari/.test(navigator.userAgent) && !/Chrome|Android/.test(navigator.userAgent) ? '이 기기의 Safari는 ' + t.split('/')[1].toUpperCase() + ' 형식을 재생하지 못할 수 있어요. 파일을 내려받아 다른 앱에서 열어 주세요.' : '재생할 수 없어요. 형식을 지원하지 않거나 파일이 손상됐을 수 있어요.'; };
  range.oninput = () => { const d = duration(); if (d) el.currentTime = range.value / 1000 * d; paint(); };
  if (opts.tools) {
    const speeds = [1, 1.25, 0.5, 0.75];
    if (root.querySelector('[data-speed]')) root.querySelector('[data-speed]').onclick = () => api.setRate(speeds[(speeds.indexOf(el.playbackRate) + 1) % speeds.length] || 1);
    const a = root.querySelector('[data-a]'), b = root.querySelector('[data-b]'), clear = root.querySelector('[data-clear]');
    a.onclick = () => { loopA = el.currentTime; loopB = null; a.textContent = 'A ' + VZ.clock(loopA); a.setAttribute('aria-pressed', 'true'); b.disabled = false; b.textContent = 'B 지점'; clear.hidden = false; };
    b.onclick = () => { if (el.currentTime <= loopA) { msg.textContent = 'B 지점은 A 지점보다 뒤여야 해요.'; return; } loopB = el.currentTime; b.textContent = 'B ' + VZ.clock(loopB); b.setAttribute('aria-pressed', 'true'); msg.textContent = '구간 반복 중'; el.currentTime = loopA; };
    clear.onclick = () => { loopA = loopB = null; a.textContent = 'A 지점'; b.textContent = 'B 지점'; b.disabled = true; clear.hidden = true; a.removeAttribute('aria-pressed'); b.removeAttribute('aria-pressed'); msg.textContent = ''; };
  }
  // Prefetch so a later tap can start playback synchronously (needed on iOS).
  if (video || opts.prefetch !== false) load().catch(() => {});
  return api;
};

/* ---------- recorder engine ---------- */
const pickMime = video => {
  const list = video ? ['video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'] : ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'];
  return list.find(t => window.MediaRecorder?.isTypeSupported?.(t)) || '';
};
/** The mono mix of a live microphone (녹음이 한쪽 귀로만 들리던 문제): source → split L/R → gain each → one channel →
 * MediaStreamDestination. Both sides start at ½ (= the speakers downmix); after ~300 ms of sound the measured RMS
 * picks the channels (app/mic-channels.js): a near-silent side is dropped and the live one kept at full level.
 * Rejects (→ the caller records the microphone as before) when Web Audio cannot build it or does not run. */
const monoMix = async (ctx, source) => {
  const C = window.VzipMicChannels;
  if (!C || !ctx.createChannelSplitter || !ctx.createMediaStreamDestination) throw Error('no mono mix');
  const split = ctx.createChannelSplitter(2), gains = [ctx.createGain(), ctx.createGain()], meters = [ctx.createAnalyser(), ctx.createAnalyser()];
  const sum = ctx.createGain(), dest = ctx.createMediaStreamDestination();
  sum.channelCount = 1; sum.channelCountMode = 'explicit'; sum.channelInterpretation = 'speakers';
  try { dest.channelCount = 1; dest.channelCountMode = 'explicit'; } catch {}
  const nodes = [split, ...gains, ...meters, sum, dest];
  let poll = 0;
  const wake = () => { if (ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume?.().catch(() => {}); };
  const close = () => {
    clearInterval(poll); ctx.removeEventListener?.('statechange', wake); document.removeEventListener('visibilitychange', wake);
    try { source.disconnect(split); } catch {}
    nodes.forEach(n => { try { n.disconnect(); } catch {} }); dest.stream.getTracks().forEach(t => t.stop());
  };
  try {
    source.connect(split);
    gains.forEach((g, i) => { g.gain.value = .5; split.connect(g, i); g.connect(sum); meters[i].fftSize = 2048; split.connect(meters[i], i); });
    sum.connect(dest);
    // The meter's context, made after the tap: it must actually run, or the take would be silence.
    if (ctx.state !== 'running') await Promise.race([ctx.resume(), new Promise(r => setTimeout(r, 800))]);
    if (ctx.state !== 'running' || !dest.stream.getAudioTracks().length) throw Error('audio not running');
  } catch (e) { close(); throw e; }
  // An interruption (call, Siri, app switch) suspends Web Audio on iOS: start it again so the take keeps sound.
  ctx.addEventListener?.('statechange', wake); document.addEventListener('visibilitychange', wake);
  const mixApi = {stream:dest.stream, choice:'', close};
  const L = new Float32Array(2048), R = new Float32Array(2048), acc = {l:0, r:0, d:0, n:0};
  let heardReads = 0, reads = 0;
  poll = setInterval(() => {
    meters[0].getFloatTimeDomainData(L); meters[1].getFloatTimeDomainData(R);
    let l = 0, r = 0, d = 0; for (let i = 0; i < L.length; i++) { l += L[i] * L[i]; r += R[i] * R[i]; d += (L[i] - R[i]) ** 2; }
    const win = {left:Math.sqrt(l / L.length), right:Math.sqrt(r / R.length)};
    if (C.heard(win)) { acc.l += l; acc.r += r; acc.d += d; acc.n += L.length; heardReads++; }
    // ~300 ms of sound (8 reads of 40 ms), or 15 s of silence on both sides (then the ½ + ½ mix stays).
    if (heardReads < 8 && ++reads < 375) return;
    clearInterval(poll);
    const rms = acc.n ? {left:Math.sqrt(acc.l / acc.n), right:Math.sqrt(acc.r / acc.n), diff:Math.sqrt(acc.d / acc.n)} : {left:0, right:0};
    mixApi.choice = C.choose(rms);
    C.gains(mixApi.choice).forEach((v, i) => { try { gains[i].gain.setTargetAtTime(v, ctx.currentTime, .015); } catch { gains[i].gain.value = v; } });
  }, 40);
  return mixApi;
};
M.canRecord = () => !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
/** Creates a capture session. Callbacks: onLevel(0..1), onTick(seconds). */
M.capture = async ({onLevel, onTick}) => {
  const video = false; // Camera capture was removed in v5.8 (audio-only product decision).
  if (!M.canRecord()) throw Object.assign(Error('이 브라우저는 녹음을 지원하지 않아요. 최신 Safari 또는 Chrome을 사용해 주세요.'), {code:'unsupported'});
  let stream;
  try {
    const md = navigator.mediaDevices, mono = {channelCount:{ideal:1}};
    // Some engines reject raw-voice constraints ("Invalid constraint"); fall back to defaults (still asking for one channel).
    const constraintError = e => e.name === 'OverconstrainedError' || e.name === 'TypeError' || /constraint/i.test(e.message || '');
    try { stream = await md.getUserMedia({audio:{echoCancellation:false, noiseSuppression:false, autoGainControl:false, ...mono}}); }
    catch (first) {
      if (!constraintError(first)) throw first;
      try { stream = await md.getUserMedia({audio:mono}); }
      catch (second) { if (!constraintError(second)) throw second; stream = await md.getUserMedia({audio:true}); }
    }
  } catch (e) {
    const denied = e.name === 'NotAllowedError' || e.name === 'SecurityError';
    throw Object.assign(Error(denied ? (video ? '카메라·마이크' : '마이크') + ' 권한이 거부됐어요. 브라우저 설정에서 권한을 허용한 뒤 다시 시도해 주세요.' : e.name === 'NotFoundError' ? '사용할 수 있는 ' + (video ? '카메라' : '마이크') + '가 없어요.' : '녹음을 시작하지 못했어요: ' + e.message), {code:denied ? 'denied' : 'device'});
  }
  const mime = pickMime(video);
  let ctx, source, analyser, raf, timer, elapsed = 0, startedAt = 0, frame = 0;
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    analyser = ctx.createAnalyser(); analyser.fftSize = 1024;
    source = ctx.createMediaStreamSource(stream); source.connect(analyser);
  } catch { analyser = null; }
  // One mono channel (녹음이 한쪽 귀로만 들리던 문제): a track that is not known to be mono is recorded through the mix.
  let mix = null;
  const channels = stream.getAudioTracks?.()[0]?.getSettings?.().channelCount;
  if (ctx && source && channels !== 1) mix = await monoMix(ctx, source).catch(() => null);
  const chunks = [], peaks = [];
  const makeRecorder = from => { const r = new MediaRecorder(from, mime ? {mimeType:mime} : undefined); r.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); }; return r; };
  const dropMix = () => { mix?.close(); mix = null; };
  let recorder;
  if (mix) { try { recorder = makeRecorder(mix.stream); } catch { dropMix(); } }
  // Never lose a take: anything the mix cannot do records the microphone as before.
  if (!recorder) {
    try { recorder = makeRecorder(stream); }
    catch (e) { stream.getTracks().forEach(t => t.stop()); ctx?.close?.().catch(() => {}); throw Error('녹음 형식을 준비하지 못했어요: ' + e.message); }
  }
  const captureOwner=window.VzipAccountScope?.owner||'',captureId=VZ.uid(),captureCreated=Date.now();
  let stopPromise=null,removeProtection=()=>{};
  const data = analyser ? new Uint8Array(analyser.fftSize) : null;
  const sample = () => {
    if (analyser) {
      analyser.getByteTimeDomainData(data);
      let peak = 0; for (const v of data) peak = Math.max(peak, Math.abs(v - 128) / 128);
      onLevel?.(peak); if (++frame % 6 === 0) peaks.push(+peak.toFixed(3));
    }
    raf = requestAnimationFrame(sample);
  };
  const seconds = () => elapsed + (startedAt ? (performance.now() - startedAt) / 1000 : 0);
  const release = () => { cancelAnimationFrame(raf); clearInterval(timer); mix?.close(); stream.getTracks().forEach(t => t.stop()); ctx?.close().catch(() => {}); };
  const session = {
    stream, mime:recorder.mimeType || mime,
    /** null = the microphone is recorded as it comes; else the mono mix's choice ('measuring' until it has heard ~300 ms). */
    get monoMix() { return mix ? mix.choice || 'measuring' : null; },
    start() {
      try { recorder.start(1000); }
      catch (e) { if (!mix) throw e; dropMix(); recorder = makeRecorder(stream); recorder.start(1000); }
      startedAt = performance.now(); sample(); timer = setInterval(() => onTick?.(seconds()), 200);
    },
    pause() { if (recorder.state !== 'recording') return; recorder.pause(); elapsed = seconds(); startedAt = 0; },
    resume() { if (recorder.state !== 'paused') return; recorder.resume(); startedAt = performance.now(); },
    get state() { return recorder.state; },
    seconds,
    stop() {
      return stopPromise ||= new Promise((resolve, reject) => {
        const total = seconds();
        recorder.onstop = () => {
          release();
          const type = (recorder.mimeType || mime || (video ? 'video/webm' : 'audio/webm')).split(';')[0];
          const blob = new Blob(chunks, {type});
          if (!blob.size) { reject(Error('녹음된 데이터가 없어요. 다시 시도해 주세요.')); return; }
          // Downsample peaks to ≤512 values for the waveform summary.
          const step = Math.max(1, Math.ceil(peaks.length / 512)), wave = [];
          for (let i = 0; i < peaks.length; i += step) wave.push(Math.max(...peaks.slice(i, i + step)));
          resolve({blob, type, durationSeconds:Math.round(total * 10) / 10, waveform:wave, accountOwner:captureOwner, releaseProtection:()=>removeProtection()});
        };
        try { recorder.state === 'inactive' ? recorder.onstop() : recorder.stop(); } catch (e) { release(); reject(e); }
      });
    },
    cancel() { removeProtection();try { recorder.onstop = null; if (recorder.state !== 'inactive') recorder.stop(); } catch {} release(); }
  };
  if(window.VzipAccountScope)removeProtection=window.VzipAccountScope.beforeLeave(async()=>{
    if(recorder.state==='inactive'&&!chunks.length)return;
    const {releaseProtection,...saved}=await session.stop();
    await window.vzipStorePracticeMedia({...saved,id:captureId,accountOwner:captureOwner,name:'계정 전환 전 보호된 녹음',created:captureCreated,source:'record',pendingUpload:true,recovered:true});
  });
  return session;
};
M.drawWave = (canvas, values, color = getComputedStyle(canvas).getPropertyValue('--accent').trim() || '#7A32F5') => {
  const dpr = window.devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== w * dpr) { canvas.width = w * dpr; canvas.height = h * dpr; }
  const g = canvas.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h); g.fillStyle = color;
  const bars = Math.floor(w / 4), slice = values.slice(-bars);
  slice.forEach((v, i) => { const bh = Math.max(2, Math.min(1, v * 1.6) * h); g.fillRect(w - (slice.length - i) * 4, (h - bh) / 2, 2.5, bh); });
};
})();
