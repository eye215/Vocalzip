/* Phase 07-C: client-rendered PDF and private vector ink. Original R2 bytes never change. */
(() => {
'use strict';
const VZ=window.VZ,Ink=window.VzipScoreInk,Settings=window.VzipScoreInkSettings,Export=window.VzipScoreInkExport;
if(!VZ||!Ink||!Settings)return;
const PDFJS='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/',MAX=50*1024*1024;
let pdfLibrary;
async function library(){
 if(!Promise.withResolvers)Promise.withResolvers=function(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
 if(!pdfLibrary)pdfLibrary=import(PDFJS+'legacy/build/pdf.min.mjs').then(pdf=>{pdf.GlobalWorkerOptions.workerSrc=PDFJS+'legacy/build/pdf.worker.min.mjs';return pdf;}).catch(e=>{pdfLibrary=null;throw e;});
 return pdfLibrary;
}
// Opening the score list is a good time to warm the viewer without fetching private PDF bytes.
VZ.preloadScoreInk=()=>{library().catch(()=>{});};
async function readPDF(response,size,signal,onProgress){
 if(!response.ok)throw Error('악보를 불러오지 못했어요 ('+response.status+').');
 if(!Number.isSafeInteger(size)||size<=0||size>MAX)throw Error('50MB 이하 PDF를 사용해 주세요.');
 if(!response.body?.getReader)throw Error('이 브라우저에서 PDF 다운로드를 시작하지 못했어요.');
 const out=new Uint8Array(size),reader=response.body.getReader();let offset=0;
 try{for(;;){if(signal.aborted)throw new DOMException('닫힘','AbortError');const chunk=await deadline(reader.read(),20000,'PDF 다운로드가 멈췄어요.');if(chunk.done)break;if(offset+chunk.value.length>size)throw Error('PDF 원본 크기가 바뀌었어요. 악보를 다시 열어 주세요.');out.set(chunk.value,offset);offset+=chunk.value.length;onProgress?.(offset/size);}}
 finally{await reader.cancel().catch(()=>{});}
 if(offset!==size||!new TextDecoder().decode(out.subarray(0,1024)).includes('%PDF-'))throw Error('PDF 원본을 확인하지 못했어요.');
 return out;
}
function deadline(promise,ms,message){let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(message)),ms);})]).finally(()=>clearTimeout(timer));}
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
/* Opened PDFs are kept on this device (Cache Storage, per account + R2 key + size + upload time) with their verified
 * SHA-256, so reopening a score skips the download and the hash. A replaced PDF has a new key/time and is fetched
 * again; deleting a score drops its copy. Only the last 12 scores are kept. */
const PDF_CACHE='vzip-score-pdf-v1',PDF_KEEP=12;
const pdfKey=(owner,score)=>'https://vzip-score.invalid/'+encodeURIComponent(owner)+'/'+encodeURIComponent(score.r2Key)+'?size='+score.size+'&v='+encodeURIComponent(score.updatedAt||score.uploadedAt||'');
const pdfCache={
 async get(owner,score){
  if(!window.caches)return null;
  const response=await (await caches.open(PDF_CACHE)).match(pdfKey(owner,score));if(!response)return null;
  const digest=response.headers.get('x-vzip-pdf-hash')||'',bytes=new Uint8Array(await response.arrayBuffer());
  if(!/^[0-9a-f]{64}$/.test(digest)||bytes.length!==score.size||!new TextDecoder().decode(bytes.subarray(0,1024)).includes('%PDF-'))return null;
  return {bytes,hash:digest,etag:response.headers.get('x-vzip-pdf-etag')||''};
 },
 /** The device copy is used only while the stored original is still the same (size and ETag, one 1-byte request).
  * Offline, the device copy is used as is. */
 async fresh(owner,score){
  const kept=await this.get(owner,score);if(!kept)return null;
  let now;try{now=await deadline(window.VzipR2.stat(score.r2Key),5000,'확인 지연');}catch{return kept;}
  if(!now||now.size!==score.size||(now.etag||kept.etag)&&now.etag!==kept.etag){await this.drop(score.r2Key);return null;}
  return kept;
 },
 async put(owner,score,bytes,digest){
  if(!window.caches)return;
  const cache=await caches.open(PDF_CACHE),key=pdfKey(owner,score);
  // The ETag is read after the hash, so a copy is only ever labelled with the original it was verified against.
  const etag=(await window.VzipR2.stat(score.r2Key).catch(()=>null))?.etag||'';
  await cache.delete(key);await cache.put(key,new Response(bytes,{headers:{'content-type':'application/pdf','x-vzip-pdf-hash':digest,'x-vzip-pdf-etag':etag}}));
  const keys=await cache.keys();for(const old of keys.slice(0,Math.max(0,keys.length-PDF_KEEP)))await cache.delete(old);
 },
 async drop(r2Key){
  if(!window.caches)return;
  const cache=await caches.open(PDF_CACHE),part='/'+encodeURIComponent(r2Key)+'?';
  for(const key of await cache.keys())if(key.url.includes(part))await cache.delete(key);
 }
};
/* 그림 붙여넣기: the PNG is kept on this device as soon as it is pasted, so it shows at once and offline; the device
 * that pasted it uploads it to R2 when it can. Other devices fetch it once through a signed address and keep a copy.
 * Nothing here is ever removed from R2 or from this device.
 * Kept in IndexedDB (vzip_score_pictures_v1, by its R2 key) — in the WebKit test build a Cache Storage copy was gone
 * after a reload (2026-11-22), so Cache Storage is now only a second copy and where pictures kept before are read from
 * (moved into IndexedDB when found there). */
const PICTURE_CACHE='vzip-score-picture-v1',pictureAddress=key=>'https://vzip-score.invalid/picture/'+encodeURIComponent(key);
const PICTURE_DB='vzip_score_pictures_v1',PICTURE_STORE='pictures';
let pictureDbOpen=null;
const pictureDb=()=>pictureDbOpen||=new Promise((resolve,reject)=>{
 if(!window.indexedDB){reject(Error('no IndexedDB'));return;}
 const req=indexedDB.open(PICTURE_DB,1);
 req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(PICTURE_STORE))req.result.createObjectStore(PICTURE_STORE);};
 req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error||Error('IndexedDB'));req.onblocked=()=>reject(Error('IndexedDB blocked'));
}).catch(error=>{pictureDbOpen=null;throw error;});
const idb=(mode,fn)=>pictureDb().then(db=>new Promise((resolve,reject)=>{
 const tx=db.transaction(PICTURE_STORE,mode),store=tx.objectStore(PICTURE_STORE),req=fn(store);let out;
 req.onsuccess=()=>{out=req.result;};tx.oncomplete=()=>resolve(out);tx.onerror=tx.onabort=()=>reject(tx.error||Error('IndexedDB'));
}));
const pictureCache={
 async get(key){
  const kept=await idb('readonly',s=>s.get(key)).catch(()=>null);
  if(kept instanceof Blob)return kept;
  if(kept?.bytes)return new Blob([kept.bytes],{type:'image/png'});
  if(!window.caches)return null;
  const r=await (await caches.open(PICTURE_CACHE)).match(pictureAddress(key)).catch(()=>null);if(!r)return null;
  const blob=new Blob([await r.blob()],{type:'image/png'});
  blob.arrayBuffer().then(bytes=>idb('readwrite',s=>s.put({type:'image/png',bytes},key))).catch(()=>{}); // a picture kept before: into IndexedDB too
  return blob;
 },
 async put(key,blob){
  const png=new Blob([blob],{type:'image/png'});
  // The bytes, not the Blob: WebKit in a private window (and its test build) does not keep Blobs in IndexedDB.
  const bytes=await png.arrayBuffer();
  const [a,b]=await Promise.allSettled([idb('readwrite',s=>s.put({type:'image/png',bytes},key)),
   window.caches?caches.open(PICTURE_CACHE).then(c=>c.put(pictureAddress(key),new Response(png,{headers:{'content-type':'image/png'}}))):Promise.reject(Error('no Cache Storage'))]);
  if(a.status!=='fulfilled'&&b.status!=='fulfilled')throw Error('이 브라우저는 그림을 기기에 보관할 수 없어요.');
 }
};
/** Strokes attached to the PDF (vocalzip-ink.json), bound to this account and this exact PDF. Anything malformed is
 * left out as a whole file rather than shown half; the PDF itself still opens. */
const INK_ATTACHMENT='vocalzip-ink.json',INK_ATTACHMENT_MAX=30*1024*1024;
async function attachedInk(doc,binding){
 let files;try{files=await doc.getAttachments();}catch{return [];}
 const file=Object.values(files||{}).find(f=>(f?.filename||f?.rawFilename)===INK_ATTACHMENT);
 if(!file?.content||file.content.length>INK_ATTACHMENT_MAX)return [];
 try{
  const data=JSON.parse(new TextDecoder().decode(file.content));
  if(data?.format!=='vocalzip-ink'||data.version!==1||!Array.isArray(data.strokes)||data.strokes.length>200000)return [];
  const rows=data.strokes.map(s=>({version:1,id:String(s?.id||''),ownerId:binding.ownerId,songId:binding.songId,scoreId:binding.scoreId,r2Key:binding.r2Key,pdfHash:binding.pdfHash,
   page:s?.page,tool:s?.tool,color:s?.color,...(s?.opacity===undefined?{}:{opacity:s.opacity}),width:s?.width,points:s?.points,...Object.fromEntries(['note','rect','mode','text','mark','glyph','size','role','measures','group'].filter(k=>s?.[k]!==undefined).map(k=>[k,s[k]])),createdAt:s?.createdAt}));
  if(!rows.every(Ink.valid)||rows.some(s=>s.page>doc.numPages)||new Set(rows.map(s=>s.id)).size!==rows.length)return [];
  return rows;
 }catch{return [];}
}
/* The 필기 복구 사본 lives in IndexedDB (app/device-store.js, T1-06): the model reads and writes it through this storage,
   with the same caps (score-ink-model.js). A copy still in localStorage is read with it until it has been moved. */
const inkStorage=scope=>{const base=scope?.storage||localStorage;return window.VzipDeviceStore?.inkStorage?.(base)||base;};
VZ.deleteScoreWithInk=(songId,score)=>{
 const owner=window.vzipCloudUserId?.(),scope=window.VzipAccountScope;
 const identity=()=>window.vzipCloudSignedIn?.()&&!scope?.leaving&&(!scope||scope.owner===owner)?{owner:window.vzipCloudUserId?.(),session:window.vzipCloudSessionId?.()||'legacy'}:null;
 const store=Ink.create({storage:inkStorage(scope),identity,getData:()=>VZ.db,change:fn=>VZ.change(fn,{silent:true})});
 pdfCache.drop(score.r2Key).catch(()=>{});
 return store.removeScore({ownerId:owner,songId,scoreId:score.id,r2Key:score.r2Key});
};
// The recovery copy is read before the delete is decided: wait for it if the app has only just started.
{const remove=VZ.deleteScoreWithInk;VZ.deleteScoreWithInk=(...args)=>{const store=window.VzipDeviceStore;return !store||store.loaded()?remove(...args):store.ready().then(()=>remove(...args));};}
VZ.openScoreInk=(songId,scoreId)=>{
 const score=VZ.song(songId)?.scores?.find(s=>s.id===scoreId&&!s.deleted),owner=window.vzipCloudUserId?.();
 if(!score||!owner||!window.vzipCloudSignedIn?.()||!score.r2Key?.startsWith('u/'+owner+'/'+scoreId+'/')){VZ.toast('이 계정의 PDF 악보를 먼저 열어 주세요.','error');return;}
 if(!Number.isSafeInteger(score.size)||score.size<=0||score.size>MAX){VZ.toast('50MB 이하 PDF 원본 크기를 확인해 주세요.','error');return;}
 const initialSession=window.vzipCloudSessionId?.()||'legacy',scope=window.VzipAccountScope;
 const identity=()=>window.vzipCloudSignedIn?.()&&!scope?.leaving&&(!scope||scope.owner===owner)?{owner:window.vzipCloudUserId?.(),session:window.vzipCloudSessionId?.()||'legacy'}:null;
 const current=()=>{const i=identity(),s=VZ.song(songId)?.scores?.find(s=>s.id===scoreId&&!s.deleted);if(i?.owner!==owner||i.session!==initialSession||!s||s.r2Key!==score.r2Key)throw Error('계정이나 악보가 바뀌어 필기를 중단했어요.');};
 let store,prefs,profiles,imported=[];
 let visionAsked=null; // the owner-only AI check (scoreVisionAvailable) once it was asked: 필기를 지적으로 가져오기 waits for it
 try{store=Ink.create({storage:inkStorage(scope),identity,getData:()=>VZ.db,change:fn=>VZ.change(fn,{silent:true})});if(!store.restore())VZ.toast('기기 저장 공간이 부족해 일부 필기를 아직 앱 기록에 넣지 못했어요. 필기는 이 기기에 보관돼 있고, 공간이 생기면 다음에 열 때 다시 넣어요.','error');prefs=Settings.create({storage:scope?.storage||localStorage,identity,getData:()=>VZ.db,change:fn=>VZ.change(fn,{silent:true}),defaultPenOnly:/iPad/.test(navigator.userAgent||'')||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1});prefs.migrate();profiles=prefs.read();}
 catch(e){VZ.toast(e.message,'error');return;}
 /* Handwriting imported with the PDF (an attached vocalzip-ink.json, e.g. from GoodNotes) is part of the score file
  * itself: it reaches every device with the PDF. It is shown with the account's own strokes and edited the same way;
  * erasing or moving one records it like any other change (the erased id syncs; a moved copy is a new stroke). */
 {const base=store;store={...base,list:(b,page)=>{
  const rows=base.list(b,page);if(!imported.length)return rows;
  const gone=base.gone(),ids=new Set(rows.map(s=>s.id));
  const extra=imported.filter(s=>(!page||s.page===page)&&s.pdfHash===b.pdfHash&&s.scoreId===b.scoreId&&s.r2Key===b.r2Key&&!gone.has(s.id)&&!ids.has(s.id)).map(s=>({...s}));
  return [...extra,...rows].sort((a,c)=>a.createdAt-c.createdAt||a.id.localeCompare(c.id));
 }};}
 const controller=new AbortController();let quickFolded=false,audioBar=null,doc,loadingTask,renderTask,prepared=new Map(),prepareTask=null,prepareTimer=0,closed=false,binding,ready=false,viewReady=false,busy=false,pageNo=1,zoom=1,aspect=1.414,baseWidth=0,spreadOn=false,spreadBox=null;
 let thumbBatch=0,thumbObserver=null,thumbGeneration=0,thumbTasks=new Set(),selection=null,selectionFrame=0,exportUrl=null,exportStamp='',exportBusy=false,lastSaveMessage='',tool='pan',paintTool='pen',settingsTab='pen',full=false,performance=false,performanceOriginFull=false,performanceTimer=0,hadNative=false,fullGeneration=0,touchPan=null,pageSwipe=null,twoSwipe=null,touchSwipe=null,touchInkStart=null,touchEraser=null,touches=new Map(),pinch=null,pinchDirty=false,markerId='breath',markerEditing=false,markFrame=0,markerStart=null,markerDrag=null,active=null,pending=null,undo=[],redo=[],frame=0,renderNumber=0,cleanupHook=()=>{},resizeObserver,resizeTimer,sheet,el,svg,canvas,box,stage,status,done,visionDrag=null,scoreRect=null,visionBusy=false,visionController=null,visionAvailable=false,notes=[],notesHistory=[],memo=null,memoEdit=null,memoFrame=0,fingerHold=null,heldPointer=null,touchAt=0,penAt=0,swallowClick=0,holdLift=null,holdClick=null,noteCtx=null,noteClip=0,pageMemos=[],measures=null,inkAt=0;
 // 디렉션 쓰기 (below, before the Waits helper)
 const WRITE_REST=1600,WRITE_MODE_KEY='vzip-score-write-mode',WRITE_OK_KEY='vzip-score-write-read-ok';
 let writeTap=null,writeBox=null,writeGroup=null,writeTimer=0,writeAbort=null;
 const writeStore={get:k=>{try{return localStorage.getItem(k)||'';}catch{return '';}},set:(k,v)=>{try{localStorage.setItem(k,v);}catch{}}};
 const viewKey='vzip_score_view_v1:'+owner+':'+scoreId;
 const viewStorage=scope?.storage||localStorage;
 const notesKey='vzip_score_text_v1:'+owner+':'+scoreId;
 let savedView=null;
 try{
  const value=JSON.parse(viewStorage.getItem(viewKey)||'null');
  if(value?.r2Key===score.r2Key&&value.size===score.size&&Number.isInteger(value.page)&&value.page>=1&&value.page<=2000&&Number.isFinite(value.zoom)&&value.zoom>=.75&&value.zoom<=4){
   savedView=value;pageNo=value.page;zoom=value.zoom;
  }
 }catch{}
 function rememberView(){
  if(!binding||!ready)return;
  try{viewStorage.setItem(viewKey,JSON.stringify({r2Key:score.r2Key,size:score.size,pdfHash:binding.pdfHash,page:pageNo,zoom}));}catch{}
 }
 const button=(name,icon,label)=>'<button type="button" class="icon-btn" data-ink-'+name+' aria-label="'+label+'" title="'+label+'"><i class="ph ph-'+icon+'"></i></button>';
 const tools=['pan','pen','highlighter','eraser','select','note','write'];
 const names=['이동','펜','형광펜','지우개','선택','메모','디렉션 쓰기'],icons=['hand','pen','highlighter','eraser','selection','note','text-aa'];
 const body='<div class="score-ink-editor"><div class="score-ink-header"><p class="score-ink-title">'+VZ.esc(score.title||score.fileName||'PDF 악보')+'</p><button type="button" data-ink-other-scores>다른 악보</button></div><div class="score-ink-score-picker" data-ink-score-picker hidden></div>'+
  '<div class="score-ink-save-state" data-ink-save-state role="status">PDF 준비 중</div>'+ 
  '<div class="score-ink-bar"><div class="score-ink-row-main" data-ink-row-main role="toolbar" aria-label="보기 도구" hidden><div class="score-ink-row-left" data-ink-row-left>'+button('pages-open','sidebar-simple','페이지 목록')+
  '<span class="score-ink-row-divider" aria-hidden="true"></span><button type="button" class="icon-btn" data-ink-writing aria-label="필기 모드" title="필기 모드" aria-pressed="true"><i class="ph ph-pen-nib"></i></button>'+
  '<button type="button" class="icon-btn" data-ink-fold aria-label="도구 줄 접기" title="도구 줄 접기" aria-expanded="true"><i class="ph ph-caret-down"></i></button></div><div class="score-ink-row-right" data-ink-row-right>'+button('share','export','내보내기·공유')+button('full-exit','arrows-in','전체화면 종료')+'</div>'+
  '<div class="score-ink-ink-preview" data-ink-ink-preview hidden><button type="button" data-ink-width-quick aria-label="굵기 고르기" title="굵기 고르기" aria-expanded="false"><span></span></button><button type="button" data-ink-color-quick aria-label="색상 고르기" title="색상 고르기" aria-expanded="false"><span></span></button></div></div>'+
  '<div class="score-ink-tools" role="toolbar" aria-label="필기 도구">'+tools.map((t,i)=>'<button type="button" data-ink-tool="'+t+'" aria-label="'+names[i]+'" title="'+names[i]+'" aria-pressed="'+(t===tool)+'"><i class="ph ph-'+icons[i]+'"></i><span>'+names[i]+'</span></button>').join('')+button('marker-mode','bookmark-simple','악보 표시')+
  '</div>'+
  '<div class="score-ink-actions">'+button('undo','arrow-counter-clockwise','필기 되돌리기')+button('redo','arrow-clockwise','필기 다시 실행')+button('paste','clipboard-text','그림 붙여넣기')+button('clear','trash','현재 페이지 필기 삭제')+button('settings','sliders-horizontal','색상·굵기·투명도 설정')+button('performance','eye','무대용 보기')+button('fullscreen','arrows-out','전체화면')+'</div>'+
  '<div class="score-ink-quick" data-ink-quick hidden><div class="score-ink-quick-row" data-ink-quick-color-row><span>색상</span><div class="score-ink-quick-options" data-ink-quick-colors></div></div><div class="score-ink-quick-row" data-ink-quick-size-row><span data-ink-quick-size-label>굵기</span><div class="score-ink-quick-options" data-ink-quick-sizes></div></div></div>'+
  '<div class="score-ink-quick score-ink-write-modes" data-ink-write-modes role="group" aria-label="디렉션 쓰기 방식" hidden><button type="button" data-ink-write-mode="ink" aria-pressed="false"><i class="ph ph-pen-nib" aria-hidden="true"></i>펜으로 쓰고 읽기</button><button type="button" data-ink-write-mode="box" aria-pressed="false"><i class="ph ph-text-aa" aria-hidden="true"></i>글자 칸</button></div>'+
  '<div class="score-ink-full-actions" data-ink-full-actions hidden><button type="button" data-ink-more aria-label="더보기" aria-expanded="false"><i class="ph ph-dots-three"></i><span>더보기</span></button></div>'+
  '<div class="score-ink-marker-palette" data-ink-marker-palette hidden><div class="score-ink-marker-list" data-ink-marker-list role="group" aria-label="악보 표기"></div>'+
  '<div class="score-ink-marker-manage"><button type="button" data-ink-marker-add><i class="ph ph-plus" aria-hidden="true"></i>표기 추가</button><button type="button" data-ink-marker-edit aria-pressed="false"><i class="ph ph-pencil-simple" aria-hidden="true"></i>편집</button></div>'+
  '<p class="score-ink-marker-hint" data-ink-marker-hint hidden>고칠 표기를 눌러 주세요.</p>'+
  '<p class="score-ink-marker-hint" data-ink-marker-measure-note hidden>마디 선택은 음표로 변환한 악보에서 쓸 수 있어요.</p></div>'+
  '<div class="score-ink-vision-tools" data-ink-vision-tools hidden><button type="button" data-ink-notation aria-pressed="false" title="악보 표기 AI 분석"><i class="ph ph-sparkle" aria-hidden="true"></i><span>악보 표기 AI 분석</span></button><button type="button" data-ink-note-undo hidden>메모 되돌리기</button><span>요청할 때만 선택 영역을 AI로 설명해요.</span></div><div class="score-ink-explain-action" data-ink-explain-action hidden><button type="button" data-ink-explain-selection>선택 영역 설명 보기</button></div>'+ 
  '<section class="score-ink-settings" data-ink-settings aria-label="필기 설정" hidden><div class="score-ink-settings-head"><strong data-ink-profile-label>펜 설정</strong>'+button('settings-close','x','필기 설정 닫기')+'</div>'+
  '<div class="score-ink-settings-tabs" role="tablist" aria-label="도구 상세 설정"><button type="button" data-ink-settings-tab="pen" role="tab">펜</button><button type="button" data-ink-settings-tab="highlighter" role="tab">형광펜</button><button type="button" data-ink-settings-tab="eraser" role="tab">지우개</button><button type="button" data-ink-settings-tab="general" role="tab">기타</button></div><div class="score-ink-settings-content" data-ink-draw-settings>'+
  '<div class="score-ink-palette-section"><span>기본 색상</span><div data-ink-palette class="score-ink-swatches" role="group" aria-label="기본 색상"></div></div>'+
  '<div class="score-ink-palette-section"><span>최근 사용</span><div data-ink-recent class="score-ink-swatches" role="group" aria-label="최근 사용 색상"></div></div>'+
  '<div class="score-ink-palette-section"><span>사용자 색상</span><div data-ink-custom class="score-ink-swatches" role="group" aria-label="사용자 색상"></div></div>'+
  '<div class="score-ink-custom-add"><input type="color" data-ink-picker aria-label="사용자 색상 선택" value="#101828"><input type="text" data-ink-hex aria-label="사용자 색상 코드" maxlength="7" placeholder="#RRGGBB" value="#101828" autocapitalize="none" spellcheck="false"><button type="button" data-ink-custom-add>추가</button></div>'+
  '<button type="button" class="score-ink-custom-remove" data-ink-custom-remove>선택한 사용자 색상 삭제</button>'+
  '<label class="score-ink-slider">굵기 <output data-ink-width-label>4</output><input type="range" data-ink-width aria-label="펜 굵기" min="1" max="60" step="1" value="4"></label>'+
  '<label class="score-ink-slider">투명도 <output data-ink-opacity-label>0%</output><input type="range" data-ink-opacity aria-label="필기 투명도" min="0" max="95" step="1" value="0"></label></div>'+
  '<div class="score-ink-settings-content" data-ink-eraser-settings hidden><label class="score-ink-slider">지우개 크기 <output data-ink-eraser-size-label>18</output><input type="range" data-ink-eraser-size aria-label="지우개 크기" min="8" max="60" step="1" value="18"></label></div>'+
  '<div class="score-ink-settings-content" data-ink-general-settings hidden><label class="score-ink-pen-only"><input type="checkbox" aria-label="펜만" data-ink-pen-only>펜만 필기 · 손가락은 스크롤</label>'+
  '<a data-ink-original target="_blank" rel="noopener">원본 PDF 열기</a><button type="button" data-ink-export>필기 PDF 만들기</button><a data-ink-export-save hidden>만든 PDF 저장</a></div></section></div>'+
  '<div class="score-ink-pages">'+button('first','skip-back','첫 악보 페이지')+button('prev','caret-left','이전 악보 페이지')+'<button type="button" class="score-ink-page-jump" data-ink-page aria-label="페이지 미리보기와 바로 이동" aria-expanded="false">불러오는 중</button>'+button('next','caret-right','다음 악보 페이지')+button('last','skip-forward','마지막 악보 페이지')+
  '<select data-ink-zoom aria-label="악보 확대"><option value="1">화면 맞춤</option><option value="1.5">150%</option><option value="2">200%</option></select></div>'+
  '<section class="score-ink-thumbnails" data-ink-thumbnails aria-label="악보 페이지 미리보기" hidden><div class="score-ink-thumbnails-head"><strong>페이지 이동</strong>'+button('thumb-close','x','페이지 미리보기 닫기')+'</div><form data-ink-jump-form><label>페이지 번호 <input type="number" data-ink-jump-input min="1" inputmode="numeric" aria-label="이동할 페이지 번호"></label><button type="submit">이동</button></form><div class="score-ink-thumb-grid" data-ink-thumb-grid></div><div class="score-ink-thumb-nav">'+button('thumb-prev','caret-left','앞 페이지 목록')+'<span data-ink-thumb-range></span>'+button('thumb-next','caret-right','다음 페이지 목록')+'</div></section>'+
  '<div class="score-ink-selection-bar" data-ink-selection-bar role="group" aria-label="선택한 필기" hidden><span data-ink-selection-count></span><button type="button" data-ink-recognize hidden>텍스트로 변환</button><button type="button" data-ink-to-point hidden>디렉션으로</button>'+button('selection-smaller','minus','선택 필기 축소')+button('selection-larger','plus','선택 필기 확대')+button('selection-delete','trash','선택 필기 삭제')+button('selection-clear','x','필기 선택 해제')+'</div>'+
  '<div class="score-ink-memo-bar" data-ink-memo-bar role="group" aria-label="메모" hidden><p data-ink-memo-hint>메모를 붙일 곳을 눌러 주세요.</p><button type="button" data-ink-memo-paste><i class="ph ph-clipboard-text" aria-hidden="true"></i>그림 붙여넣기</button><div class="score-ink-memo-colors" data-ink-memo-colors role="group" aria-label="메모 색"></div>'+
  '<div class="score-ink-memo-modes"><button type="button" data-ink-memo-mode="text" aria-pressed="false"><i class="ph ph-text-aa" aria-hidden="true"></i>글자로 쓰기</button><button type="button" data-ink-memo-mode="pen" aria-pressed="false"><i class="ph ph-pen" aria-hidden="true"></i>펜으로 쓰기</button><button type="button" data-ink-memo-done hidden>완료</button><button type="button" data-ink-memo-goals hidden><i class="ph ph-target" aria-hidden="true"></i>목표로 넣기</button></div>'+
  button('memo-delete','trash','메모 삭제')+button('memo-close','x','메모 선택 해제')+'</div>'+
  '<p class="score-ink-status" data-ink-status role="status" aria-live="polite">PDF를 준비하고 있어요.</p><a class="score-ink-original-quick" data-ink-original-quick target="_blank" rel="noopener" hidden>원본 PDF 열기</a>'+
  '<div class="score-ink-stage" data-ink-stage tabindex="0" aria-label="악보 페이지"><div class="score-ink-page" data-ink-box hidden><canvas data-ink-pdf aria-label="PDF 악보"></canvas><svg xmlns="http://www.w3.org/2000/svg" data-ink-svg role="img" aria-label="개인 필기 영역"></svg><div class="score-ink-text-layer" data-ink-text-layer></div><div class="score-ink-vision-rect" data-ink-vision-rect hidden></div></div></div>'+ 
  '<section class="score-ink-vision-result" data-ink-vision-result aria-label="인식 결과" hidden><strong data-ink-vision-heading></strong><p data-ink-vision-explanation></p><button type="button" class="score-ink-vision-more" data-ink-vision-more aria-expanded="false" hidden>더보기</button><label data-ink-vision-text-label hidden>변환된 글자 확인·수정<textarea data-ink-vision-text rows="3" maxlength="1200"></textarea></label><p class="score-ink-vision-disclosure">선택 영역만 Gemini·NVIDIA API로 전송해 인식해요. 결과는 틀릴 수 있으니 확인해 주세요.</p><div class="score-ink-vision-buttons"><button type="button" data-ink-vision-save hidden>텍스트 메모 저장</button><button type="button" data-ink-vision-replace hidden>저장 후 원래 필기 대체</button><button type="button" data-ink-vision-point hidden>레슨 디렉션으로 저장</button><button type="button" data-ink-vision-delete hidden>메모 삭제</button><button type="button" data-ink-vision-cancel>닫기</button></div></section>'+ 
  '<div class="score-ink-performance-controls" data-ink-performance-controls hidden>'+button('performance-prev','caret-left','이전 페이지')+'<span data-ink-performance-page></span>'+button('performance-next','caret-right','다음 페이지')+'<button type="button" data-ink-performance-exit>편집으로 돌아가기</button></div>'+
  '<p class="score-ink-help">손가락 두 개로 좌우 스와이프해 페이지를 넘겨요. ‘펜만 필기’가 켜져 있으면 한 손가락도 사용할 수 있어요.</p></div>';
 function say(text,error=false){if(!closed){status.textContent=text;status.dataset.error=error?'true':'false';done.textContent=pending?'다시 저장':'완료';el.toggleAttribute('data-ink-save-error',!!pending);}}
 function saveState(text,kind){if(!closed&&el){const badge=el.querySelector('[data-ink-save-state]');badge.textContent=text;badge.dataset.kind=kind||'neutral';}}
 function settingsOpen(open){
  const panel=el.querySelector('section[data-ink-settings]');panel.hidden=!open;panel.inert=!open;
  if(open)setSettingsTab(['pen','highlighter','eraser'].includes(tool)?tool:settingsTab);
  el.querySelector('button[data-ink-settings]').setAttribute('aria-expanded',String(open));
 }
 function setSettingsTab(tab){
  settingsTab=tab;
  if(tab==='pen'||tab==='highlighter')paintTool=tab;
  el.querySelector('[data-ink-profile-label]').textContent=({pen:'펜 설정',highlighter:'형광펜 설정',eraser:'지우개 설정',general:'기타 설정'})[tab];
  el.querySelector('[data-ink-draw-settings]').hidden=!['pen','highlighter'].includes(tab);
  el.querySelector('[data-ink-eraser-settings]').hidden=tab!=='eraser';
  el.querySelector('[data-ink-general-settings]').hidden=tab!=='general';
  el.querySelectorAll('[data-ink-settings-tab]').forEach(button=>button.setAttribute('aria-selected',String(button.dataset.inkSettingsTab===tab)));
  syncSettings();
 }
 function syncQuick(){
  const quick=el.querySelector('[data-ink-quick]'),drawing=tool==='pen'||tool==='highlighter',erasing=tool==='eraser';
  fullBar();
  const modes=el.querySelector('[data-ink-write-modes]');
  if(modes){modes.hidden=tool!=='write'||full&&!toolRowShown();const m=writeMode();modes.querySelectorAll('[data-ink-write-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.inkWriteMode===m)));}
  // Folded after the first stroke so the score gets the room; tapping the active tool opens it again.
  quick.hidden=!(drawing||erasing)||quickFolded||full&&!toolRowShown();
  if(quick.hidden)return;
  // Fullscreen: the 굵기 line opens only the sizes, the colour dot only the colours (quickPart).
  el.querySelector('[data-ink-quick-color-row]').hidden=!drawing||quickPart==='size';
  el.querySelector('[data-ink-quick-size-row]').hidden=quickPart==='color';
  const colors=el.querySelector('[data-ink-quick-colors]');colors.replaceChildren();
  if(drawing)for(const [color,label] of Settings.PALETTES[tool]){
   const b=document.createElement('button');b.type='button';b.className='score-ink-quick-color';b.style.setProperty('--sample-color',color);
   b.setAttribute('aria-label',label+' '+color);b.title=label;b.setAttribute('aria-pressed',String(profiles[tool].color===color));
   b.onclick=()=>{paintTool=tool;updateSettings({color},{recent:true});};colors.append(b);
  }
  const sizes=erasing?[8,12,18,26,40,60]:tool==='pen'?[1,2,4,6,10,16]:[8,16,24,32,44,60];
  el.querySelector('[data-ink-quick-size-label]').textContent=erasing?'크기':'굵기';
  const host=el.querySelector('[data-ink-quick-sizes]');host.replaceChildren();
  for(const size of sizes){
   const b=document.createElement('button');b.type='button';b.className='score-ink-quick-size';
   b.setAttribute('aria-label',(erasing?'지우개 크기 ':'굵기 ')+size);b.title=String(size);
   b.setAttribute('aria-pressed',String(Math.round((erasing?profiles.eraser.size:profiles[tool].width)*1000)===size));
   const dot=document.createElement('span');dot.style.width=dot.style.height=Math.max(3,Math.min(22,erasing?size*.38:size*.7))+'px';b.append(dot);
   b.onclick=()=>{if(erasing)updateEraser(size/1000);else{paintTool=tool;updateSettings({width:size/1000});}};host.append(b);
  }
 }
 function syncSettings(){
  const p=profiles[paintTool];
  const swatches=(name,colors)=>{
   const host=el.querySelector('[data-ink-'+name+']');host.replaceChildren();
   for(const [color,label]of colors){
    const b=document.createElement('button');b.type='button';b.className='score-ink-swatch';b.dataset.inkSwatch=color;
    b.setAttribute('aria-label',label+' '+color);b.title=label+' '+color;b.setAttribute('aria-pressed',String(p.color===color));
    const dot=document.createElement('span');dot.style.background=color;dot.setAttribute('aria-hidden','true');b.append(dot);
    b.onclick=()=>updateSettings({color},{recent:true});host.append(b);
   }
   if(!colors.length){const hint=document.createElement('span');hint.className='score-ink-no-colors';hint.textContent='아직 없어요';host.append(hint);}
  };
  swatches('palette',Settings.PALETTES[paintTool]);
  swatches('recent',p.recent.map(c=>[c,'최근 사용 색상']));
  swatches('custom',p.custom.map(c=>[c,'사용자 색상']));
  el.querySelector('[data-ink-width]').value=String(Math.round(p.width*1000));el.querySelector('[data-ink-width-label]').textContent=String(Math.round(p.width*1000));
  el.querySelector('[data-ink-eraser-size]').value=String(Math.round(profiles.eraser.size*1000));el.querySelector('[data-ink-eraser-size-label]').textContent=String(Math.round(profiles.eraser.size*1000));
  el.querySelector('[data-ink-opacity]').value=String(Math.round((1-p.opacity)*100));el.querySelector('[data-ink-opacity-label]').textContent=Math.round((1-p.opacity)*100)+'%';
  el.querySelector('[data-ink-pen-only]').checked=profiles.penOnly;if(svg)svg.dataset.penOnly=String(profiles.penOnly);
  el.querySelector('[data-ink-picker]').value=p.color;el.querySelector('[data-ink-hex]').value=p.color;
  el.querySelector('[data-ink-custom-add]').disabled=false;el.querySelector('[data-ink-custom-remove]').disabled=!p.custom.includes(p.color);
  el.style.setProperty('--ink-active-color',p.color);
  syncQuick();
 }
 function updateEraser(size){
  finishStroke();
  try{current();profiles=prefs.write('eraser',{size});syncSettings();}
  catch(e){syncSettings();say('지우개 크기를 저장하지 못했어요: '+e.message,true);}
 }
 function updateSettings(patch,options={}){
  finishStroke();
  try{current();profiles=prefs.write(paintTool,patch,options);syncSettings();}
  catch(e){if(patch.width!==undefined||patch.opacity!==undefined)syncSettings();say('도구 설정을 저장하지 못했어요: '+e.message,true);}
 }
 function setMoreOpen(open){
  el.dataset.inkMoreOpen=String(!!open);
  el.querySelector('[data-ink-more]').setAttribute('aria-expanded',String(!!open));
 }
 /* Fullscreen toolbar (2026-11-19, laid out like GoodNotes): two rows.
  *  Row 1: 페이지 목록, 악보 표기 AI 분석, 무대용 보기, 선택 | 필기 모드, 지우개, ▾(도구 줄 접기) … 내보내기·공유, 더보기.
  *  Row 2 (the tool row, while 필기 모드 is on and not folded): 되돌리기, 다시 실행, 펜 ▾(색상·굵기·투명도 설정), 형광펜,
  *  악보 표시, 메모, 이동 … 굵기 line, colour dot.
  * The same buttons move (no copies, so names, hooks and handlers stay); each remembers its place and goes back there
  * when fullscreen ends. While row 2 is hidden, 되돌리기 · 다시 실행 · 설정 are in 더보기 as before. */
 let writing=true,rowFolded=false,quickPart=null;
 const fullHome=new Map(),toolRowShown=()=>full&&writing&&!rowFolded;
 function arrange(host,nodes){
  let prev=null;
  for(const n of nodes){const want=prev?prev.nextSibling:host.firstChild;if(n!==want){if(!fullHome.has(n)){const mark=document.createComment('ink-home');n.before(mark);fullHome.set(n,mark);}host.insertBefore(n,want);}prev=n;}
 }
 function goHome(n){const mark=fullHome.get(n);if(mark){mark.replaceWith(n);fullHome.delete(n);}}
 function fullBar(){
  if(!el)return;
  const q=s=>el.querySelector(s),t=name=>q('[data-ink-tool="'+name+'"]'),row=q('[data-ink-row-main]'),tools=q('.score-ink-tools'),settings=q('button[data-ink-settings]'),preview=q('[data-ink-ink-preview]');
  row.hidden=!full;
  if(!full){[...fullHome.keys()].forEach(goHome);tools.removeAttribute('data-ink-row-hidden');settings.querySelector('i').className='ph ph-sliders-horizontal';return;}
  arrange(q('[data-ink-row-left]'),[q('[data-ink-pages-open]'),q('[data-ink-notation]'),q('[data-ink-performance]'),t('select'),q('.score-ink-row-divider'),q('[data-ink-writing]'),t('eraser'),q('[data-ink-fold]')]);
  arrange(q('[data-ink-row-right]'),[q('[data-ink-share]'),q('[data-ink-full-actions]')]);
  const shown=toolRowShown(),painter=tool==='highlighter'?'highlighter':'pen',undoes=[q('[data-ink-undo]'),q('[data-ink-redo]')];
  tools.toggleAttribute('data-ink-row-hidden',!shown);
  if(shown){arrange(tools,[...undoes,t('pen'),...(painter==='pen'?[settings]:[]),t('highlighter'),...(painter==='highlighter'?[settings]:[]),q('[data-ink-marker-mode]'),t('note'),t('pan'),preview]);settings.querySelector('i').className='ph ph-caret-down';}
  else{arrange(tools,[t('pen'),t('highlighter'),q('[data-ink-marker-mode]'),t('note'),t('pan'),preview]);[...undoes,settings].forEach(goHome);settings.querySelector('i').className='ph ph-sliders-horizontal';}
  const writeButton=q('[data-ink-writing]'),fold=q('[data-ink-fold]'),foldLabel=shown?'도구 줄 접기':'도구 줄 펴기';
  writeButton.setAttribute('aria-pressed',String(writing));
  fold.setAttribute('aria-label',foldLabel);fold.title=foldLabel;fold.setAttribute('aria-expanded',String(shown));fold.querySelector('i').className='ph ph-caret-'+(shown?'down':'up');
  // 굵기 line and colour dot of the tool in hand (the eraser has a size only).
  const drawing=tool==='pen'||tool==='highlighter',erasing=tool==='eraser',open=!quickFolded&&(drawing||erasing);
  preview.hidden=!(drawing||erasing);if(preview.hidden)return;
  const width=q('[data-ink-width-quick]'),color=q('[data-ink-color-quick]'),size=Math.round((erasing?profiles.eraser.size:profiles[tool].width)*1000);
  width.querySelector('span').style.height=Math.max(2,Math.min(16,erasing?size*.3:size*.7))+'px';width.setAttribute('aria-expanded',String(open&&quickPart!=='color'));
  color.hidden=!drawing;color.setAttribute('aria-expanded',String(open&&quickPart!=='size'));
  if(drawing)color.style.setProperty('--sample-color',profiles[tool].color);
 }
 function quickOpen(part){if(!quickFolded&&quickPart===part)quickFolded=true;else{quickFolded=false;quickPart=part;}syncQuick();}
 function writingMode(next){
  if(!next){writing=false;el.querySelector('[data-ink-tool="pan"]').click();return;} // reading: 이동, and the tool row hides
  writing=true;rowFolded=false;
  if(tool==='pan'||tool==='notation')el.querySelector('[data-ink-tool="'+paintTool+'"]').click();else syncQuick();
 }
 /* Compact viewer (both normal and fullscreen): one tool row whose right end is 더보기 (undo/redo/clear/settings/
  * stage view/fullscreen), the song title on top with 다른 악보 as an icon, and the page row fixed at the bottom. */
 function compactLayout(){
  el.classList.add('score-ink-compact');
  const bar=el.querySelector('.score-ink-bar'),actions=el.querySelector('.score-ink-actions'),
   fullActions=el.querySelector('[data-ink-full-actions]'),notation=el.querySelector('[data-ink-notation]'),noteUndo=el.querySelector('[data-ink-note-undo]');
  notation.hidden=!visionAvailable; // shown once the owner-only AI check answers (syncVisionTools)
  bar.append(fullActions);fullActions.insertBefore(notation,el.querySelector('[data-ink-more]'));
  fullActions.append(actions);actions.append(noteUndo);fullActions.hidden=false;
  const head=el.querySelector('.sheet-head'),other=el.querySelector('[data-ink-other-scores]');
  if(head&&other){other.innerHTML='<i class="ph ph-files" aria-hidden="true"></i>';other.setAttribute('aria-label','다른 악보');other.title='다른 악보';other.classList.add('icon-btn');head.querySelector(':scope>span[aria-hidden]')?.replaceWith(other);}
  el.querySelector('.score-ink-editor').append(el.querySelector('.score-ink-pages'));
 }
 function fullLayout(next){
  resetGestures();full=next;el.classList.toggle('score-ink-fullscreen',full);setMoreOpen(false);
  if(full){writing=true;rowFolded=false;}quickPart=null;syncQuick();
  const button=el.querySelector('[data-ink-fullscreen]');
  button.setAttribute('aria-label',full?'전체화면 종료':'전체화면');button.title=full?'전체화면 종료':'전체화면';
  button.querySelector('i').className='ph ph-'+(full?'arrows-in':'arrows-out');
  button.querySelector('.score-ink-menu-label').textContent=full?'전체화면 종료':'전체화면';
 }
 async function fullscreen(next){
  finishStroke();const generation=++fullGeneration;fullLayout(next);
  try{
   if(next&&document.fullscreenEnabled&&el.requestFullscreen&&!document.fullscreenElement)await el.requestFullscreen();
   else if(!next&&document.fullscreenElement===el)await document.exitFullscreen();
  }catch{} // iOS/PWA keep the same viewport-filling layout when native fullscreen is unavailable.
  if(!closed&&generation===fullGeneration)requestAnimationFrame(renderPage);
 }
 function showPerformanceControls(){
  if(!performance||closed)return;
  const controls=el.querySelector('[data-ink-performance-controls]');controls.hidden=false;
  controls.querySelector('[data-ink-performance-page]').textContent=pageNo+' / '+(doc?.numPages||'?')+'쪽';
  controls.querySelector('[data-ink-performance-prev]').disabled=!viewReady||pageNo<=1;
  controls.querySelector('[data-ink-performance-next]').disabled=!viewReady||pageNo>=doc?.numPages;
  clearTimeout(performanceTimer);performanceTimer=setTimeout(()=>{if(!closed&&performance)controls.hidden=true;},4500);
 }
 function performanceMode(next){
  // Stage view only reads the score: it works as soon as a page is on screen, before the ink check finishes.
  if(next&&!viewReady){say('악보 첫 페이지가 보인 뒤에 무대용 보기를 쓸 수 있어요.',true);return;}
  if(next===performance)return;
  memoEnd();finishStroke();markerStart=null;markerDrag=null;markerPalette(false);if(next&&pending){saveState('저장 실패 · 다시 시도','error');say('필기를 먼저 다시 저장해 주세요.',true);return;}
  if(next){performanceOriginFull=full;if(!full)fullLayout(true);}
  performance=next;el.classList.toggle('score-ink-performance',next);
  svg.style.pointerEvents=next?'none':ready?'':'none';
  el.querySelector('[data-ink-performance-controls]').hidden=!next;
  clearTimeout(performanceTimer);
  if(next)showPerformanceControls();else if(!performanceOriginFull)fullLayout(false);
  requestAnimationFrame(()=>{if(!closed)renderPage({keepScroll:true});});
 }
 function nativeFullscreenChanged(){
  if(closed)return;
  const native=document.fullscreenElement===el;
  if(hadNative&&!native&&full){fullLayout(false);requestAnimationFrame(renderPage);}
  hadNative=native;
 }

 function resetGestures(){swipeLock=false;touchPan=null;pageSwipe=null;twoSwipe=null;touchInkStart=null;touchEraser=null;touches.clear();pinch=null;pinchDirty=false;}
 function zoomValue(){
  const select=el.querySelector('[data-ink-zoom]'),value=String(zoom);
  select.querySelector('[data-ink-free-zoom]')?.remove();
  if(![...select.options].some(o=>o.value===value)){const option=new Option(Math.round(zoom*100)+'%',value);option.dataset.inkFreeZoom='';select.add(option);}
  select.value=value;
 }
 /** Where a pinch starts: the fingers' distance, the zoom, and the point between them as a share of the page. */
 function pinchStart(a,b){
  const r=box.getBoundingClientRect(),distance=Math.hypot(a.x-b.x,a.y-b.y);
  return distance<8?null:{distance,zoom,x:((a.x+b.x)/2-r.left)/r.width,y:((a.y+b.y)/2-r.top)/r.height};
 }
 function beginPinch(){const points=[...touches.values()];if(points.length>=2)pinch=pinchStart(points[0],points[1]);}
 /** The page follows two fingers at a and b: sized by CSS only, around the point between them (the PDF is drawn again
  *  once, when the fingers lift). */
 function pinchTo(from,a,b){
  const r=stage.getBoundingClientRect(),distance=Math.hypot(a.x-b.x,a.y-b.y);
  zoom=Math.round(Math.max(.75,Math.min(4,from.zoom*distance/from.distance))*100)/100;zoomValue();
  const width=baseWidth*zoom,height=width*aspect;box.style.width=width+'px';box.style.height=height+'px';box.style.setProperty('--ink-page-w',width+'px');
  stage.scrollLeft=box.offsetLeft+from.x*width-((a.x+b.x)/2-r.left);
  stage.scrollTop=box.offsetTop+from.y*height-((a.y+b.y)/2-r.top);fitMark();
 }
 /** One finger turns pages whenever a finger cannot draw: 펜만 필기, 무대용 보기, or the 이동 tool. With a drawing tool
  *  and no 펜만 필기 a finger writes, so pages turn with two fingers. */
 const fingerTurns=()=>profiles.penOnly||performance||tool==='pan';
 /** A palm, not a finger: Safari reports a touch's width as twice its radius, and a thumb in a pinch is often 60–85px
  *  wide (the old 50px limit dropped it, so the pinch never started). */
 const palm=event=>event.width>120||event.height>120;
 function gestureDown(event){
  if(touches.size>=2||palm(event))return;
  event.preventDefault();touches.set(event.pointerId,{x:event.clientX,y:event.clientY});touchPan={pointer:event.pointerId,x:event.clientX,y:event.clientY};
  if(touches.size===1)pageSwipe={pointer:event.pointerId,x:event.clientX,y:event.clientY,time:Date.now(),atLeft:stage.scrollLeft<=2,atRight:stage.scrollLeft>=stage.scrollWidth-stage.clientWidth-2};
  if(touches.size===2){
   const starts=new Map([...touches].map(([id,p])=>[id,{...p}]));
   twoSwipe={starts,ends:new Map(starts),time:Date.now(),zoom,atLeft:pageSwipe.atLeft,atRight:pageSwipe.atRight,canceled:false};
   beginPinch();
  }
  try{(ready?svg:stage).setPointerCapture(event.pointerId);}catch{}
 }
 function gestureMove(event){
  const old=touches.get(event.pointerId);if(!old)return false;
  event.preventDefault();touches.set(event.pointerId,{x:event.clientX,y:event.clientY});
  if(twoSwipe?.ends.has(event.pointerId))twoSwipe.ends.set(event.pointerId,{x:event.clientX,y:event.clientY});
  if(touches.size===2&&!swipeLock){
   if(!pinch)beginPinch();if(!pinch)return true;
   const [a,b]=[...touches.values()];pinchTo(pinch,a,b);pinchDirty=true;
  }else if(!swipeLock&&touches.size===1&&!touchSwipe?.pinch){
   stage.scrollLeft-=event.clientX-old.x;stage.scrollTop-=event.clientY-old.y;
   touchPan={pointer:event.pointerId,x:event.clientX,y:event.clientY};
  }
  return true;
 }
 function gestureEnd(event){
  if(!touches.has(event.pointerId))return false;
  if(twoSwipe){
   twoSwipe.ends.set(event.pointerId,{x:event.clientX,y:event.clientY});
   if(event.type!=='pointerup')twoSwipe.canceled=true;
  }
  touches.delete(event.pointerId);pinch=null;
  if(!touches.size){
   const swipe=pageSwipe,pair=twoSwipe,redraw=pinchDirty;
   if(pair?.canceled&&touchSwipe)touchSwipe.needsRedraw=redraw;
   let direction=0;
   if(pair&&!pair.canceled&&Date.now()-pair.time<1200){
    const ids=[...pair.starts.keys()],[a,b]=ids.map(id=>pair.starts.get(id)),[c,d]=ids.map(id=>pair.ends.get(id));
    const dx1=c.x-a.x,dx2=d.x-b.x,dy1=c.y-a.y,dy2=d.y-b.y;
    const startDistance=Math.hypot(a.x-b.x,a.y-b.y),endDistance=Math.hypot(c.x-d.x,c.y-d.y);
    if(dx1*dx2>0&&Math.min(Math.abs(dx1),Math.abs(dx2))>56&&Math.max(Math.abs(dy1),Math.abs(dy2))<Math.min(Math.abs(dx1),Math.abs(dx2))*.7&&Math.abs(dx1-dx2)<55&&Math.abs(endDistance-startDistance)<Math.max(25,startDistance*.18))direction=dx1<0?1:-1;
   }else if(fingerTurns()&&event.type==='pointerup'&&swipe?.pointer===event.pointerId&&Date.now()-swipe.time<900){
    const dx=event.clientX-swipe.x,dy=event.clientY-swipe.y;
    if(Math.abs(dx)>56&&Math.abs(dx)>Math.abs(dy)*1.4)direction=dx<0?1:-1;
   }
   const edge=direction===1?(pair||swipe)?.atRight:(pair||swipe)?.atLeft;
   const canTurn=!!pair||stage.scrollWidth-stage.clientWidth<=8||edge;
   const turn=direction&&canTurn&&viewReady&&!busy&&!pending&&pageNo+direction>=1&&pageNo+direction<=doc?.numPages;
   if(pair&&turn){zoom=pair.zoom;zoomValue();}
   resetGestures();
   if(turn)turnTo(pageNo+direction);
   else if(redraw&&!(pair?.canceled&&touchSwipe))renderPage({keepScroll:true});
  }
  return true;
 }

 // Selection snapshots never mutate stored strokes. One transform becomes one undo action.
 function clearSelection(){cancelAnimationFrame(selectionFrame);selectionFrame=0;selection=null;}
 function selectionFresh(){
  if(!selection?.rows?.length)return true;
  const rows=store.list(binding,pageNo);return selection.rows.every(s=>rows.some(r=>r.id===s.id&&Ink.same(r,s)));
 }
 function selected(rows){
  // A mark placed by 마디 선택 over several lines is one thing: any piece of it brings the others.
  if(rows.some(s=>s.group!==undefined)){const all=store.list(binding,pageNo);rows=[...new Map(rows.flatMap(s=>Ink.grouped(all,s)).map(s=>[s.id,s])).values()];}
  selection=rows.length?{rows,page:pageNo,preview:null,drag:null}:null;paint();
  say(rows.length?rows.length+'개 선택됨 · 안쪽을 끌어 이동, 오른쪽 아래 모서리로 크기 조절':'필기를 누르거나 사각형으로 둘러 선택하세요.');
 }
 function commitSelection(rows){
  if(!selectionFresh()){clearSelection();paint();say('선택한 필기가 다른 곳에서 바뀌었어요. 다시 선택해 주세요.',true);return;}
  if(rows.every((s,i)=>s.width===selection.rows[i].width&&JSON.stringify(s.points)===JSON.stringify(selection.rows[i].points))){selection.preview=null;paint();return;}
  const old=selection.rows;clearSelection();
  // Moved or resized by hand, a mark no longer lies on the measures it was placed on: it stops claiming them.
  const add=rows.map(s=>({...Ink.freehand(s),id:VZ.uid()}));
  apply({add,remove:old});if(!pending){selection={rows:add,page:pageNo,preview:null,drag:null};paint();}
 }
 function selectionEnd(commit=true){
  if(!selection?.drag)return;
  const drag=selection.drag,preview=selection.preview;selection.drag=null;selection.preview=null;
  if(drag.kind==='marquee'){
   if(!commit){clearSelection();paint();return;}
   const a=drag.start,b=drag.end||a,r=svg.getBoundingClientRect();
   const rows=store.list(binding,pageNo);
   const distance=Math.hypot((b[0]-a[0])*r.width,(b[1]-a[1])*r.height);
   const matches=distance<6?rows.slice().reverse().filter(s=>Ink.hit(s,b,aspect)).slice(0,1):
    Ink.inRect(rows,{x:a[0],y:a[1],w:b[0]-a[0],h:b[1]-a[1]},aspect);
   selected(matches);
   if(distance>=6){
    scoreRect={x:a[0],y:a[1],w:b[0]-a[0],h:b[1]-a[1]};
    const rect=el.querySelector('[data-ink-vision-rect]');rect.hidden=false;
    rect.style.left=Math.min(a[0],b[0])*100+'%';rect.style.top=Math.min(a[1],b[1])*100+'%';
    rect.style.width=Math.abs(a[0]-b[0])*100+'%';rect.style.height=Math.abs(a[1]-b[1])*100+'%';
    el.querySelector('[data-ink-explain-action]').hidden=false;
    say(matches.length?matches.length+'개 필기 선택됨 · 필요하면 선택 영역 설명 보기':'필기 선택 없음 · 표기 설명이 필요하면 선택 영역 설명 보기');
   }
   return;
  }
  if(commit&&preview)commitSelection(preview);else paint();
 }
 function selectionDown(event,p){
  clearScoreRect();
  if(selection&&!selectionFresh()){clearSelection();say('선택한 필기가 바뀌었어요. 다시 선택해 주세요.',true);}
  const b=selection?.rows.length?Ink.bounds(selection.rows,aspect):null;
  let kind='marquee';
  const inside=b&&p[0]>=b.x&&p[0]<=b.x+b.w&&p[1]>=b.y&&p[1]<=b.y+b.h;
  if(b&&(event.target.closest?.('[data-ink-selection-handle]'))){
   // A selection smaller than the 44px handle (a 숨표, a 기호) would be all handle and could never be moved: inside it a
   // press moves, and the corner dot or the handle's area outside it resizes.
   const r=svg.getBoundingClientRect(),small=b.w*r.width<44||b.h*r.height<44;
   kind=small&&inside&&Math.hypot((p[0]-b.x-b.w)*r.width,(p[1]-b.y-b.h)*r.height)>8?'move':'resize';
  }
  else if(inside)kind='move';
  if(kind==='marquee')selection={rows:[],page:pageNo,preview:null,drag:{kind,start:p,end:p,pointer:event.pointerId}};
  else selection.drag={kind,start:p,end:p,bounds:b,pointer:event.pointerId};
  try{svg.setPointerCapture(event.pointerId);}catch{}paint();
 }
 function selectionMove(event){
  const drag=selection?.drag;if(!drag||drag.pointer!==event.pointerId)return false;
  event.preventDefault();const p=coords(event);drag.end=p;
  if(drag.kind!=='marquee'){
   const r=svg.getBoundingClientRect();
   if(Math.hypot((p[0]-drag.start[0])*r.width,(p[1]-drag.start[1])*r.height)>=3){
    const b=drag.bounds,scale=drag.kind==='resize'?1+((p[0]-drag.start[0])*b.w+(p[1]-drag.start[1])*b.h*aspect*aspect)/(b.w*b.w+b.h*b.h*aspect*aspect):1;
    selection.preview=Ink.transform(selection.rows,drag.kind==='move'?{dx:p[0]-drag.start[0],dy:p[1]-drag.start[1]}:{scale:Math.max(.001,scale)},aspect);
   }else selection.preview=null;
  }
  if(!selectionFrame)selectionFrame=requestAnimationFrame(()=>{selectionFrame=0;paint();});return true;
 }
 function selectionOverlay(){
  const panel=el.querySelector('[data-ink-selection-bar]'),rows=selection?.rows||[];
  panel.hidden=!rows.length||tool!=='select';
  el.querySelector('[data-ink-selection-count]').textContent=rows.length+'개 선택';
  el.querySelector('[data-ink-recognize]').hidden=!visionAvailable||!rows.length;
  panel.querySelectorAll('button').forEach(b=>b.disabled=busy||exportBusy||!!pending||!!selection?.drag);
  const toPoint=el.querySelector('[data-ink-to-point]');toPoint.hidden=!rows.length||!VZ.scorePoints?.editor;toPoint.textContent='busy' in toPoint.dataset?'인식 중…':'디렉션으로';if(visionBusy)toPoint.disabled=true;
  if(!selection||tool!=='select')return;
  const drag=selection.drag,preview=selection.preview||rows;
  let b=preview.length?Ink.bounds(preview,aspect):null;
  if(drag?.kind==='marquee'){const a=drag.start,p=drag.end;b={x:Math.min(a[0],p[0]),y:Math.min(a[1],p[1]),w:Math.abs(p[0]-a[0]),h:Math.abs(p[1]-a[1])};}
  if(!b)return;
  const node=(tag,attrs)=>{const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v]of Object.entries(attrs))n.setAttribute(k,v);return n;};
  const group=node('g',{'data-ink-selection-overlay':'','aria-hidden':'true'});
  group.append(node('rect',{x:b.x*1000,y:b.y*aspect*1000,width:b.w*1000,height:b.h*aspect*1000,class:'score-ink-selection-outline','vector-effect':'non-scaling-stroke'}));
  if(rows.length){
   const pixel=1000/Math.max(1,svg.getBoundingClientRect().width),x=Math.max(22*pixel,Math.min(1000-22*pixel,(b.x+b.w)*1000)),y=Math.max(22*pixel,Math.min(aspect*1000-22*pixel,(b.y+b.h)*aspect*1000));
   group.append(node('rect',{x:x-22*pixel,y:y-22*pixel,width:44*pixel,height:44*pixel,fill:'transparent','data-ink-selection-handle':''}));
   group.append(node('circle',{cx:x,cy:y,r:6*pixel,class:'score-ink-selection-handle','data-ink-selection-handle':'','vector-effect':'non-scaling-stroke'}));
  }
  svg.append(group);
 }
 function resizeSelection(scale){
  if(!selection?.rows.length||selection.drag||busy||exportBusy||pending)return;
  try{current();commitSelection(Ink.transform(selection.rows,{scale},aspect));}catch(e){say(e.message,true);}
 }
 /* 스티커 메모 (tool 'note'): one more record in the stroke list. Records are never changed in place, so every edit
  * is "remove the old one, add a copy with a new id" — one undo step — and the copy keeps the memo's link key in
  * `note`, which the strokes written on it carry too (they move and are deleted with it). 글자 memos are edited in
  * an ordinary text field placed over the memo: the keyboard on a phone, Apple Pencil handwriting (the system's
  * own, no recognition here) on an iPad. */
 const isNote=Ink.isNote,reissue=s=>({...s,id:VZ.uid(),...(isNote(s)&&!s.note?{note:s.id}:{})});
 const svgNode=(tag,attrs)=>{const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v]of Object.entries(attrs))n.setAttribute(k,v);return n;};
 const memoRow=()=>memo?.id&&binding?store.list(binding,memo.page).find(s=>s.id===memo.id&&isNote(s))||null:null;
 function memoClear(){cancelAnimationFrame(memoFrame);memoFrame=0;memo=null;}
 /** VZ.confirm. While this viewer is the browser's own fullscreen element nothing outside it is drawn, so the browser
  *  fullscreen is left first; the viewer keeps its screen-filling layout (the one iPhones always use). */
 async function outside(){if(document.fullscreenElement===el){hadNative=false;try{await document.exitFullscreen();}catch{}}}
 async function ask(title,message,options){await outside();return VZ.confirm(title,message,options);}
 /** Saves an open text field (never discards what was typed), then drops the memo selection or the unplaced memo. */
 function memoEnd(){if(memoEditEnd())memoClear();}
 /* 붙여넣은 그림 on screen: an address for each picture (the copy on this device, or fetched once from R2 and kept),
  * and its <image> element kept between redraws so the picture is not decoded again for every stroke. */
 const pictures=new Map(),pictureNodes=new Map();
 const PICTURE_QUEUE='vzip_score_picture_pending_v1:'+owner;
 const queue={read(){try{const v=JSON.parse(viewStorage.getItem(PICTURE_QUEUE)||'[]');return Array.isArray(v)?v.filter(k=>typeof k==='string'):[];}catch{return [];}},
  write(list){try{if(list.length)viewStorage.setItem(PICTURE_QUEUE,JSON.stringify(list));else viewStorage.removeItem(PICTURE_QUEUE);}catch{}}};
 function pictureUrl(key){
  const known=pictures.get(key);
  if(known?.url)return known.url;
  if(known&&(known.loading||Date.now()-known.failed<30000))return null;
  pictures.set(key,{loading:true});
  (async()=>{
   let blob=await pictureCache.get(key).catch(()=>null);
   if(!blob){
    if(navigator.onLine===false)throw Error('offline');
    const response=await deadline(fetch(await window.VzipR2.url(key)),20000,'그림 받기 지연');
    if(!response.ok)throw Error('picture '+response.status);
    blob=await response.blob();
    if(blob.size>Ink.PICTURE_BYTES||!/^image\/png\b/.test(blob.type||'image/png'))throw Error('picture type');
    blob=new Blob([blob],{type:'image/png'});pictureCache.put(key,blob).catch(()=>{});
   }
   return URL.createObjectURL(blob);
  })().then(url=>{if(closed){URL.revokeObjectURL(url);return;}pictures.set(key,{url});paint();},()=>{if(!closed){pictures.set(key,{failed:Date.now()});paint();}});
  return null;
 }
 function noteNode(n,pageAspect,draft=false){
  const m=Ink.noteLayout(n,1000,1000*pageAspect,noteCtx||=document.createElement('canvas').getContext('2d')),g=svgNode('g',{class:'score-ink-note','data-ink-note':n.id});
  if(draft)g.dataset.draft='';
  if(n.imageKey){
   g.dataset.inkPicture='';const url=pictureUrl(n.imageKey);
   if(!url){
    // Not here yet (another device has not uploaded it, or it is still loading): a light frame where it goes.
    g.dataset.inkPictureState=pictures.get(n.imageKey)?.failed?'missing':'loading';
    g.append(svgNode('rect',{x:m.x,y:m.y,width:m.w,height:m.h,rx:m.radius,class:'score-ink-note-bg score-ink-picture-wait','vector-effect':'non-scaling-stroke'}));
    return g;
   }
   let img=pictureNodes.get(n.id);
   if(!img||img.getAttribute('href')!==url){img=svgNode('image',{href:url,preserveAspectRatio:'xMidYMid meet',class:'score-ink-note-bg score-ink-note-image'});pictureNodes.set(n.id,img);}
   for(const [k,v]of Object.entries({x:m.x,y:m.y,width:m.w,height:m.h}))img.setAttribute(k,v);
   g.append(img);return g;
  }
  // A soft two-step shadow drawn as shapes: CSS filters on SVG children are unreliable in Safari.
  g.append(svgNode('rect',{x:m.x,y:m.y+4,width:m.w,height:m.h,rx:m.radius+2,fill:'#101828',opacity:'.05'}),svgNode('rect',{x:m.x,y:m.y+1.5,width:m.w,height:m.h,rx:m.radius,fill:'#101828',opacity:'.1'}));
  g.append(svgNode('rect',{x:m.x,y:m.y,width:m.w,height:m.h,rx:m.radius,fill:n.color,class:'score-ink-note-bg'}));
  if(m.lines.length){
   const id='vz-ink-note-clip-'+(++noteClip),clip=svgNode('clipPath',{id}),text=svgNode('text',{class:'score-ink-note-text','font-size':m.size,'font-family':Ink.NOTE_FAMILY,fill:Ink.NOTE_INK,'clip-path':'url(#'+id+')'});
   clip.append(svgNode('rect',{x:m.x,y:m.y,width:m.w,height:m.h}));
   for(const line of m.lines){const span=svgNode('tspan',{x:line.x,y:line.y});span.textContent=line.text;text.append(span);}
   g.append(clip,text);
  }
  return g;
 }
 function memoOverlay(rows){
  if(!memo?.id||performance||tool!=='select'&&tool!=='note')return;
  const row=rows.find(s=>s.id===memo.id&&isNote(s));if(!row)return;
  const x=row.rect[0]*1000,y=row.rect[1]*aspect*1000,w=row.rect[2]*1000,h=row.rect[3]*aspect*1000,group=svgNode('g',{'data-ink-note-overlay':'','aria-hidden':'true'});
  group.append(svgNode('rect',{x,y,width:w,height:h,rx:Ink.NOTE_RADIUS*1000,class:'score-ink-note-outline','vector-effect':'non-scaling-stroke'}));
  if(!memoEdit){
   const pixel=1000/Math.max(1,svg.getBoundingClientRect().width),hx=Math.max(22*pixel,Math.min(1000-22*pixel,x+w)),hy=Math.max(22*pixel,Math.min(aspect*1000-22*pixel,y+h));
   group.append(svgNode('rect',{x:hx-22*pixel,y:hy-22*pixel,width:44*pixel,height:44*pixel,fill:'transparent','data-ink-note-handle':''}));
   group.append(svgNode('circle',{cx:hx,cy:hy,r:6*pixel,class:'score-ink-selection-handle','data-ink-note-handle':'','vector-effect':'non-scaling-stroke'}));
  }
  svg.append(group);
 }
 function memoBar(rows){
  const bar=el.querySelector('[data-ink-memo-bar]');
  if(memo?.drag)return; // the row never appears or changes height under a finger that is dragging
  const row=memo?.id&&rows.find(s=>s.id===memo.id&&isNote(s))||null,draft=memo?.draft||null,target=draft||row;
  bar.hidden=!(tool==='note'||target);if(bar.hidden)return;
  bar.dataset.state=memoEdit?'edit':draft?'draft':row?'selected':'hint';
  const locked=busy||exportBusy||!!pending,mode=draft?profiles.memo.mode:row?.mode;
  bar.querySelector('[data-ink-memo-hint]').hidden=!!target;
  const paste=bar.querySelector('[data-ink-memo-paste]');paste.hidden=!!target;paste.disabled=locked;
  const picture=!!row?.imageKey;bar.dataset.picture=String(picture);
  bar.querySelector('[data-ink-memo-colors]').hidden=!target||picture;
  bar.querySelectorAll('[data-ink-memo-color]').forEach(b=>{b.setAttribute('aria-pressed',String(b.dataset.inkMemoColor===target?.color));b.disabled=locked;});
  bar.querySelectorAll('[data-ink-memo-mode]').forEach(b=>{b.hidden=!target||!!memoEdit||picture;b.setAttribute('aria-pressed',String(b.dataset.inkMemoMode===mode));b.disabled=locked;});
  bar.querySelector('[data-ink-memo-done]').hidden=!memoEdit;
  // 목표로 넣기: only a 글자 memo has lines to turn into goals.
  const goals=bar.querySelector('[data-ink-memo-goals]');goals.hidden=!row||row.mode!=='text'||!(row.text||memoEdit);goals.disabled=locked;
  const remove=bar.querySelector('[data-ink-memo-delete]'),close=bar.querySelector('[data-ink-memo-close]');
  remove.hidden=!row;remove.disabled=locked;close.hidden=!target||!!memoEdit;
  close.setAttribute('aria-label',draft?'메모 붙이기 취소':picture?'그림 선택 해제':'메모 선택 해제');close.title=close.getAttribute('aria-label');
  remove.setAttribute('aria-label',picture?'그림 삭제':'메모 삭제');remove.title=remove.getAttribute('aria-label');
 }
 function memoEditOpen(row){
  if(memoEdit||performance||closed)return;
  const node=document.createElement('textarea');node.className='score-ink-memo-input';node.dataset.inkMemoInput='';node.maxLength=Ink.NOTE_TEXT_MAX;node.value=row.text||'';
  node.setAttribute('aria-label','메모 내용');node.setAttribute('autocapitalize','off');node.setAttribute('autocomplete','off');node.spellcheck=false;node.placeholder='내용을 써 주세요';
  for(const [name,value]of [['--mx',row.rect[0]],['--my',row.rect[1]],['--mw',row.rect[2]],['--mh',row.rect[3]]])node.style.setProperty(name,value*100+'%');
  node.style.background=row.color;
  node.onblur=()=>{if(memoEdit?.node===node)memoEditEnd();};
  memoEdit={node,row};box.append(node);
  try{node.focus();node.setSelectionRange(node.value.length,node.value.length);}catch{}
 }
 /** Closes the text field and saves what it holds as one change. False only while an earlier save is still failing
  *  (the field then stays open with the text in it). */
 function memoEditEnd(){
  if(!memoEdit)return true;
  if(pending){say('필기를 먼저 다시 저장해 주세요. 메모 글자는 그대로 있어요.',true);return false;}
  const edit=memoEdit,text=edit.node.value.slice(0,Ink.NOTE_TEXT_MAX);memoEdit=null;edit.node.remove();
  try{
   current();const row=store.list(binding,edit.row.page).find(s=>s.id===edit.row.id)||null,base=row||edit.row;
   // A memo removed on another device meanwhile comes back with the new text rather than losing what was typed.
   if((base.text||'')!==text){const next={...reissue(base),text};if(memo?.id===base.id)memo.id=next.id;apply({add:[next],remove:row?[row]:[]});}
  }catch(e){say('메모를 저장하지 못했어요: '+e.message,true);}
  if(!closed)paint();return true;
 }
 function memoColor(color){
  if(busy||exportBusy||pending)return;
  if(memo?.draft){memo.draft.color=color;paint();return;}
  const editing=!!memoEdit;if(!memoEditEnd())return;
  const row=memoRow();if(!row)return;let next=row;
  if(row.color!==color){next={...reissue(row),color};memo.id=next.id;apply({add:[next],remove:[row]});if(pending)return;}
  if(editing)memoEditOpen(next);paint();
 }
 // 글자: the text field opens on the memo at once. 펜: straight to the pen, so the next touch writes on it.
 function memoGo(row){if(row.mode==='text'){memoEditOpen(row);paint();}else el.querySelector('[data-ink-tool="pen"]').click();}
 function memoMode(mode){
  if(busy||exportBusy||pending)return;
  if(memo?.draft){
   const draft=memo.draft,id=VZ.uid(),row={version:1,id,...binding,page:pageNo,tool:'note',color:draft.color,rect:draft.rect,mode,note:id,createdAt:Date.now()};
   try{current();}catch(e){say(e.message,true);return;}
   memo={id,page:pageNo,draft:null,preview:null,drag:null};apply({add:[row],remove:[]});if(pending)return;
   try{profiles=prefs.write('memo',{mode,color:draft.color});}catch{}
   memoGo(row);return;
  }
  if(!memoEditEnd())return;
  const row=memoRow();if(!row)return;let next=row;
  if(row.mode!==mode){next={...reissue(row),mode};memo.id=next.id;apply({add:[next],remove:[row]});if(pending)return;}
  memoGo(next);
 }
 async function memoDelete(){
  if(busy||exportBusy||pending||!memoEditEnd())return;
  const row=memoRow();if(!row)return;
  const ink=Ink.linked(store.list(binding,row.page),row);
  // A picture's row is tombstoned like any memo; its PNG stays in R2 and on this device (nothing is deleted there).
  if((row.text||ink.length)&&!await ask(row.imageKey?'그림 삭제':'메모 삭제',ink.length?'이 '+(row.imageKey?'그림과':'메모와')+' 그 위에 쓴 필기 '+ink.length+'개를 함께 지울까요?':'이 메모를 지울까요?',{ok:'삭제',danger:true}))return;
  if(closed||pending)return;
  try{
   current();const now=store.list(binding,row.page),fresh=now.find(s=>s.id===row.id&&Ink.same(s,row));
   if(!fresh)throw Error('메모가 다른 곳에서 바뀌었어요. 다시 선택해 주세요.');
   memoClear();apply({add:[],remove:[fresh,...Ink.linked(now,fresh)]});
  }catch(e){memoClear();paint();say(e.message,true);}
 }
 /** A press on the page with the 메모 or 선택 tool. True when the memo layer took it. */
 function memoDown(event,p){
  if(!memoEditEnd())return true;
  const cur=memoRow();let row=null,kind='place';
  if(cur&&event.target.closest?.('[data-ink-note-handle]')){row=cur;kind='resize';}
  else if((row=Ink.noteAt(store.list(binding,pageNo),p)))kind='move';
  else if(tool!=='note'){if(memo){memoClear();paint();}return false;}
  clearSelection();clearScoreRect();
  memo={id:row?.id||null,page:pageNo,draft:row?null:memo?.draft||null,preview:null,
   drag:{kind,row,ink:kind==='move'?Ink.linked(store.list(binding,pageNo),row):[],start:p,end:p,pointer:event.pointerId,moved:false}};
  try{svg.setPointerCapture(event.pointerId);}catch{}paint();return true;
 }
 function memoMove(event){
  const drag=memo?.drag;if(!drag||drag.pointer!==event.pointerId)return false;
  event.preventDefault();const p=coords(event),r=svg.getBoundingClientRect();drag.end=p;
  if(!drag.moved&&Math.hypot((p[0]-drag.start[0])*r.width,(p[1]-drag.start[1])*r.height)>=6)drag.moved=true;
  if(drag.moved&&drag.row){
   const row=drag.row,dx=p[0]-drag.start[0],dy=p[1]-drag.start[1];
   memo.preview=drag.kind==='move'?Ink.transform([row,...drag.ink],{dx,dy},aspect):
    [{...row,rect:row.imageKey?pictureRect(row,dx,dy):Ink.noteRect(row.rect[0],row.rect[1],Math.min(1-row.rect[0],row.rect[2]+dx),Math.min(1-row.rect[1],row.rect[3]+dy),aspect)}];
  }
  if(!memoFrame)memoFrame=requestAnimationFrame(()=>{memoFrame=0;paint();});return true;
 }
 /** A picture resized from its corner: the corner follows the drag, the sides keep the picture's proportions,
  *  and it stays inside the page. */
 function pictureRect(row,dx,dy){
  const [x,y,w0,h0]=row.rect,k=h0/w0,round=n=>Math.round(n*100000)/100000; // k: height (of page height) per width
  const min=Math.max(Ink.NOTE_MIN,Ink.NOTE_MIN/k)*1.001,want=Math.max(w0+dx,(h0+dy)/k);
  const w=Math.max(min,Math.min(want,1-x,(1-y)/k));
  return [x,y,round(Math.min(w,1-x)),round(Math.min(w*k,1-y))];
 }
 function memoUp(commit){
  const drag=memo?.drag;if(!drag)return;
  const preview=memo.preview;memo.drag=null;memo.preview=null;
  if(drag.kind==='place'){
   // A tap puts the memo there (centred on the finger, kept inside the page); the way of writing is asked next.
   if(commit&&!drag.moved){const p=drag.end,w=Ink.NOTE_SIZE,h=Math.min(1,w/aspect);memo.draft={rect:Ink.noteRect(p[0]-w/2,p[1]-h/2,w,h,aspect),color:memo.draft?.color||profiles.memo.color};}
   if(!memo.draft)memo=null;
   paint();return;
  }
  const row=drag.row,old=[row,...drag.ink];
  if(!commit||!drag.moved||!preview){if(commit&&!drag.moved&&row.mode==='text')memoEditOpen(row);paint();return;}
  const now=store.list(binding,pageNo);
  if(!old.every(s=>now.some(r=>r.id===s.id&&Ink.same(r,s)))){memoClear();paint();say('메모가 다른 곳에서 바뀌었어요. 다시 선택해 주세요.',true);return;}
  if(preview.every((s,i)=>Ink.same(s,old[i]))){paint();return;}
  const add=preview.map(reissue);memo.id=add[0].id;apply({add,remove:old});
 }
 /* 그림 붙여넣기: a picture on the clipboard — GoodNotes' lasso → 복사 puts one there (PNG) — goes on the page in view as a
  * picture memo (a 스티커 메모 record with imageKey, see app/score-ink-model.js). The record carries only the key and
  * the size; the PNG (long side at most Ink.PICTURE_SIDE px, PNG so see-through stays see-through) is kept on this
  * device first — it shows at once and offline — and uploaded to R2 by this device (mediaId scorepic-…), now or on a
  * later open or when back online. The clipboard is read only on the user's own paste (더보기 › 그림 붙여넣기, the
  * 메모 row, or ⌘V); the picture goes nowhere but this device and the account's R2. */
 const PASTE_TYPES=['image/png','image/jpeg','image/webp'];
 const pasteReady=()=>ready&&!busy&&!pending&&!exportBusy&&!performance&&!!binding&&!closed;
 const TEXT_ONLY='클립보드에 글자만 있어요. 굿노트에서 올가미로 고른 뒤 ‘복사’를 누르고 다시 붙여넣어 주세요.',NO_PICTURE='클립보드에 붙여넣을 그림이 없어요. 굿노트에서 올가미로 고른 뒤 ‘복사’를 눌러 주세요.',NOT_NOW='악보 준비나 저장이 끝난 뒤 다시 붙여넣어 주세요.';
 function pasteSay(text){say(text,true);VZ.toast(text,'error');}
 async function pasteFromClipboard(){
  if(!pasteReady()){pasteSay(performance?'무대용 보기에서는 붙여넣을 수 없어요. 편집으로 돌아가 주세요.':NOT_NOW);return;}
  if(!navigator.clipboard?.read){pasteSay('이 브라우저는 버튼으로 붙여넣을 수 없어요. 키보드의 ⌘V로 붙여넣어 주세요.');return;}
  let items;
  // Called straight from the tap, so the browser lets it read (Safari shows its own 붙여넣기 button to confirm).
  try{items=await navigator.clipboard.read();}catch(e){pasteSay(e?.name==='NotAllowedError'?'붙여넣기를 허용하지 않아 그림을 가져오지 못했어요.':'클립보드를 읽지 못했어요.');return;}
  for(const item of items||[]){const type=PASTE_TYPES.find(t=>item.types?.includes(t));if(type){let blob;try{blob=await item.getType(type);}catch{pasteSay('클립보드의 그림을 읽지 못했어요.');return;}await pastePicture(blob);return;}}
  pasteSay((items||[]).some(i=>i.types?.some(t=>t.startsWith('text/')))?TEXT_ONLY:NO_PICTURE);
 }
 function pasteEvent(event){
  if(closed||!el?.isConnected||event.defaultPrevented)return;
  if(event.target?.closest?.('input,textarea,[contenteditable]:not([contenteditable=false])'))return; // text fields paste text as usual
  if([...document.querySelectorAll('.sheet-back')].at(-1)!==el.parentNode)return; // another sheet is on top
  const items=[...(event.clipboardData?.items||[])],file=items.find(i=>i.kind==='file'&&PASTE_TYPES.includes(i.type))?.getAsFile();
  if(file){event.preventDefault();if(pasteReady())pastePicture(file);else pasteSay(NOT_NOW);return;}
  if(items.some(i=>i.kind==='string'))pasteSay(TEXT_ONLY);
 }
 /** The picture decoded: createImageBitmap where the browser has it (no <img> to load), else an <img> on a blob: address. */
 async function loadPicture(blob){
  if(window.createImageBitmap){try{const b=await createImageBitmap(blob);return {img:b,W:b.width,H:b.height,done:()=>b.close?.()};}catch{}}
  return new Promise((resolve,reject)=>{const url=URL.createObjectURL(blob),img=new Image();img.onload=()=>{URL.revokeObjectURL(url);resolve({img,W:img.naturalWidth,H:img.naturalHeight,done:()=>{}});};img.onerror=()=>{URL.revokeObjectURL(url);reject(Error('그림을 읽지 못했어요.'));};img.src=url;});
 }
 /** The picture as a PNG at most Ink.PICTURE_SIDE px on its long side and Ink.PICTURE_BYTES long (made smaller step
  *  by step until it fits): {blob, width, height} — the PNG's own pixels. */
 async function pictureData(blob){
  const {img,W,H,done}=await loadPicture(blob);
  try{
  if(!(W>0&&H>0))throw Error('그림 크기를 확인하지 못했어요.');
  for(let side=Math.min(Ink.PICTURE_SIDE,Math.max(W,H));side>=48;side=Math.floor(side*.8)){
   const k=side/Math.max(W,H),c=document.createElement('canvas');c.width=Math.max(1,Math.round(W*k));c.height=Math.max(1,Math.round(H*k));
   const ctx=c.getContext('2d');ctx.imageSmoothingQuality='high';ctx.drawImage(img,0,0,c.width,c.height);
   const png=await new Promise(resolve=>c.toBlob(resolve,'image/png')),size=[c.width,c.height];c.width=c.height=0;
   if(png?.size&&png.size<=Ink.PICTURE_BYTES)return {blob:new Blob([png],{type:'image/png'}),width:size[0],height:size[1]};
  }
  throw Error('그림이 너무 커서 붙여넣지 못했어요. 조금 작게 골라 복사해 주세요.');
  }finally{done();}
 }
 /** Uploads the pictures pasted on this device that are not in R2 yet (oldest first). Quietly waits for the next open
  *  or for the connection when it cannot; a picture whose copy is gone from this device stays listed. */
 let uploading=null;
 function uploadPictures(){
  if(uploading||closed||navigator.onLine===false||!window.VzipR2?.enabled?.())return uploading;
  return uploading=(async()=>{
   for(const key of queue.read()){
    if(closed)break;
    const mediaId=key.split('/')[2];
    if(!key.startsWith('u/'+owner+'/')||!/^scorepic-/.test(mediaId||''))continue;
    const blob=await pictureCache.get(key).catch(()=>null);if(!blob)continue;
    try{
     current();
     const receipt=await window.VzipR2.upload(new File([blob],'picture.png',{type:'image/png'}),{mediaId,type:'image/png'});
     if(receipt?.key!==key)throw Error('업로드한 그림의 위치가 달라요.');
     queue.write(queue.read().filter(k=>k!==key));
    }catch(e){if(!closed&&e.name!=='AbortError')say('그림은 이 기기에 있어요 · 다음에 다시 올릴게요. ('+e.message+')');break;}
   }
  })().finally(()=>{uploading=null;});
 }
 /** Where the page shows on screen now, as page fractions: the middle of it. */
 function visibleMiddle(){
  const page=box.getBoundingClientRect(),view=stage.getBoundingClientRect();
  const left=Math.max(page.left,view.left),right=Math.min(page.right,view.right),top=Math.max(page.top,view.top),bottom=Math.min(page.bottom,view.bottom);
  if(right<=left||bottom<=top||!page.width||!page.height)return [.5,.5];
  return [((left+right)/2-page.left)/page.width,((top+bottom)/2-page.top)/page.height];
 }
 async function pastePicture(blob){
  finishStroke();selectionEnd(false);if(!memoEditEnd())return;
  const atPage=pageNo,bound=binding?.pdfHash;
  saveState('붙여넣는 중…','pending');
  let data,key;
  try{
   data=await pictureData(blob);current();
   // On this device first (shows at once and offline), listed for upload, then the record.
   key=Ink.pictureKey(owner,'scorepic-'+VZ.uid());await pictureCache.put(key,data.blob);
   queue.write([...queue.read().filter(k=>k!==key),key]);pictures.set(key,{url:URL.createObjectURL(data.blob)});
  }catch(e){saveState('이 기기에 저장됨','local');pasteSay(e.message);return;}
  if(closed)return;
  if(!pasteReady()||pageNo!==atPage||binding?.pdfHash!==bound){saveState('이 기기에 저장됨','local');pasteSay('붙여넣는 동안 페이지가 바뀌었어요. 다시 붙여넣어 주세요.');return;}
  // As large on the page as it was on the screen it was copied from (2× pixels), at most 80% of the page.
  const ratio=data.height/data.width,fit=Math.min(.8,.9/(ratio/aspect));
  let w=Math.max(.1,Math.min(fit,data.width/2/Math.max(1,baseWidth||box.getBoundingClientRect().width))),h=w*ratio/aspect;
  if(h<Ink.NOTE_MIN){w=Math.min(1,Ink.NOTE_MIN*aspect/ratio*1.001);h=w*ratio/aspect;}
  if(w>1||h>1){const k=Math.min(1/w,1/h);w*=k;h*=k;}
  const round=n=>Math.round(n*100000)/100000,[cx,cy]=visibleMiddle();
  w=round(w);h=round(h);const x=round(Math.max(0,Math.min(1-w,cx-w/2))),y=round(Math.max(0,Math.min(1-h,cy-h/2)));
  const id=VZ.uid(),row={version:1,id,...binding,page:pageNo,tool:'note',color:'#ffffff',rect:[x,y,Math.min(w,round(1-x)),Math.min(h,round(1-y))],mode:'pen',note:id,imageKey:key,imageW:data.width,imageH:data.height,imageBytes:data.blob.size,createdAt:Date.now()};
  try{current();if(!Ink.valid(row))throw Error('그림을 붙일 자리를 확인하지 못했어요.');}catch(e){saveState('이 기기에 저장됨','local');pasteSay(e.message);return;}
  // Shown selected with the 선택 tool: drag to move it, the corner to resize it, 그림 삭제 in its row.
  if(tool!=='select')el.querySelector('[data-ink-tool="select"]').click();
  apply({add:[row],remove:[]});if(pending)return;
  memo={id,page:pageNo,draft:null,preview:null,drag:null};paint();
  VZ.toast('그림을 붙여넣었어요. 끌어서 옮기고, 모서리로 크기를 바꿀 수 있어요.');
  uploadPictures();
 }
 const exportSignature=rows=>JSON.stringify(rows.map(s=>[s.id,s.page,s.tool,s.color,s.width,Ink.opacity(s),s.points,s.rect,s.mode,s.text,s.glyph,s.size,s.smooth,s.pressure,s.imageKey]));
 function readNotes(){
  try{const saved=JSON.parse(viewStorage.getItem(notesKey)||'null');notes=saved?.pdfHash===binding?.pdfHash&&saved?.r2Key===score.r2Key&&Array.isArray(saved.notes)?saved.notes.filter(n=>n&&n.page>=1&&n.page<=2000&&typeof n.text==='string'&&n.text.length<=1200&&n.x>=0&&n.x<=1&&n.y>=0&&n.y<=1).slice(0,300):[];}catch{notes=[];}
 }
 function saveNotes(next){
  current();if(!binding||!ready)throw Error('악보를 확인한 뒤 저장해 주세요.');
  viewStorage.setItem(notesKey,JSON.stringify({pdfHash:binding.pdfHash,r2Key:score.r2Key,notes:next}));notesHistory.push(notes);if(notesHistory.length>30)notesHistory.shift();notes=next;syncVisionTools();paintNotes();saveState('이 기기에 저장됨','local');say('텍스트 메모를 이 기기에 저장했어요.');
 }
 function syncVisionTools(){
  const host=el.querySelector('[data-ink-vision-tools]');
  host.hidden=!visionAvailable&&!notesHistory.length;
  el.querySelector('[data-ink-notation]').hidden=!visionAvailable;
  el.querySelector('[data-ink-note-undo]').hidden=!notesHistory.length;
  host.querySelector('span').hidden=!visionAvailable;
 }
 function paintNotes(){
  const host=el?.querySelector('[data-ink-text-layer]');if(!host)return;host.replaceChildren();
  for(const note of notes.filter(n=>n.page===pageNo)){
   const b=document.createElement('button');b.type='button';b.className='score-ink-text-note';b.style.left=(note.x*100)+'%';b.style.top=(note.y*100)+'%';b.textContent=note.text;b.title='텍스트 메모 수정';
   b.onclick=()=>{if(performance)return;showVisionResult({mode:'edit',id:note.id,page:note.page,rect:{x:note.x,y:note.y},text:note.text});};host.append(b);
  }
 }
 function visionPanel(open){const panel=el.querySelector('[data-ink-vision-result]');panel.hidden=!open;if(open)panel.scrollIntoView({block:'nearest',behavior:'smooth'});}
 function showVisionResult(result){
  const panel=el.querySelector('[data-ink-vision-result]');panel.dataset.mode=result.mode;panel.dataset.noteId=result.id||'';panel._result=result;
  const isText=result.mode==='handwriting'||result.mode==='edit';
  const label=String(result.label||'');
  el.querySelector('[data-ink-vision-heading]').textContent=result.mode==='notation'?(/[A-Za-z]/.test(label)&&!/[가-힣]/.test(label)?'악보 표기 설명':label||'악보 표기 설명'):'손글씨 → 텍스트 메모';
  const tempo=result.mode==='notation'&&String(result.label||'').match(/[♩♪]\s*=\s*(\d{2,3})/);
  const explanation=result.mode==='notation'&&!/[가-힣]/.test(String(result.explanation||''))
   ?(tempo?'4분음표를 1박으로 하여 1분에 '+tempo[1]+'박의 빠르기로 노래하세요. 일정한 박을 유지해 보세요.':'한국어 설명을 받지 못했어요. 영역을 다시 선택해 분석해 주세요.')
   :result.explanation;
  el.querySelector('[data-ink-vision-explanation]').textContent=result.mode==='notation'?(explanation||'표기를 구별하기 어려워요.'):(result.confidence==='low'?'인식이 불확실해요. 글자를 직접 확인하고 수정해 주세요.':'원래 필기는 그대로 남아요. 결과를 확인하고 수정해 주세요.');
  const more=el.querySelector('[data-ink-vision-more]'),description=el.querySelector('[data-ink-vision-explanation]');panel.dataset.expanded='false';more.hidden=true;more.textContent='더보기';more.setAttribute('aria-expanded','false');
  if(result.mode==='notation')requestAnimationFrame(()=>{if(panel.hidden||panel._result!==result)return;more.hidden=description.scrollHeight<=description.clientHeight+2;});
  el.querySelector('[data-ink-vision-text-label]').hidden=!isText;el.querySelector('[data-ink-vision-text]').value=result.text||'';
  el.querySelector('[data-ink-vision-save]').hidden=!isText;el.querySelector('[data-ink-vision-replace]').hidden=result.mode!=='handwriting';el.querySelector('[data-ink-vision-delete]').hidden=result.mode!=='edit';el.querySelector('[data-ink-vision-point]').hidden=result.mode!=='handwriting'||!VZ.scorePoints?.editor;
  el.querySelector('.score-ink-vision-disclosure').textContent=result.mode==='notation'?'선택한 악보 영역만 NVIDIA AI로 보내 설명해요. 결과는 직접 확인해 주세요.':'선택한 필기만 Gemini·NVIDIA API로 보내 인식해요. 결과는 직접 확인해 주세요.';
  el.querySelector('[data-ink-vision-cancel]').textContent='닫기';
  try{window.VzipInkVision?.decorate(panel,result,{songId});}catch{} // 혹시 '롱톤'? · 내 단어장 (app/ink-vision.js)
  visionPanel(true);
 }
 function cropNotation(rect){
  const x=Math.max(0,Math.min(rect.x,rect.x+rect.w)),y=Math.max(0,Math.min(rect.y,rect.y+rect.h));
  const w=Math.min(1-x,Math.abs(rect.w)),h=Math.min(1-y,Math.abs(rect.h));
  if(w<.018||h<.012)throw Error('표기를 조금 더 넓게 둘러 선택해 주세요.');
  const src={x:Math.floor(x*canvas.width),y:Math.floor(y*canvas.height),w:Math.max(1,Math.floor(w*canvas.width)),h:Math.max(1,Math.floor(h*canvas.height))};
  const scale=Math.min(3,1024/Math.max(src.w,src.h)),out=document.createElement('canvas');out.width=Math.max(1,Math.floor(src.w*scale));out.height=Math.max(1,Math.floor(src.h*scale));
  out.getContext('2d').drawImage(canvas,src.x,src.y,src.w,src.h,0,0,out.width,out.height);return out.toDataURL('image/jpeg',.86);
 }
 /** The selection's place on the page (page fractions, a little around it): where a 텍스트 메모 from it goes. */
 function inkRect(rows,pageAspect=aspect){const bounds=Ink.bounds(rows,pageAspect),pad=.03,x=Math.max(0,bounds.x-pad),y=Math.max(0,bounds.y-pad);return {x,y,w:Math.min(1-x,bounds.w+2*pad),h:Math.min(1-y,bounds.h+2*pad)};}
 /* The picture recognition reads: app/ink-vision.js (black on white, writing ≥ 64 px high, PNG) when it is there. */
 function cropHandwriting(rows,pageAspect=aspect){
  if(window.VzipInkVision)return window.VzipInkVision.crop(rows,pageAspect);
  const bounds=Ink.bounds(rows,pageAspect),pad=.03,x=Math.max(0,bounds.x-pad),y=Math.max(0,bounds.y-pad),w=Math.min(1-x,bounds.w+2*pad),h=Math.min(1-y,bounds.h+2*pad);
  if(w<.008||h<.008)throw Error('선택한 필기를 확인해 주세요.');
  const out=document.createElement('canvas'),scale=Math.min(1024/Math.max(w,h*pageAspect),1800);out.width=Math.max(64,Math.ceil(w*scale));out.height=Math.max(64,Math.ceil(h*pageAspect*scale));const ctx=out.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,out.width,out.height);
  ctx.save();ctx.scale(scale/1000,scale/1000);ctx.translate(-x*1000,-y*pageAspect*1000);
  for(const stroke of rows){ctx.strokeStyle=stroke.color;ctx.globalAlpha=Ink.opacity(stroke);ctx.lineWidth=stroke.width*1000;ctx.lineCap='round';ctx.lineJoin='round';ctx.stroke(new Path2D(Ink.path(stroke,pageAspect)));}ctx.restore();
  return {image:out.toDataURL('image/jpeg',.82),rect:{x,y,w,h}};
 }
 async function recognize(mode,rect,rows){
  if(visionBusy||!ready||busy||pending||performance){say('악보 준비나 저장이 끝난 뒤 다시 시도해 주세요.',true);return;}
  const bound=binding.pdfHash,atPage=pageNo,chosen=rows?.map(s=>({...s}));
  // 손글씨: each separate memo is its own picture (app/ink-vision.js), sent with words that help to read it.
  const H=mode==='handwriting'?window.VzipInkVision:null;let parts=null,prep=null;
  if(H){
   visionBusy=true;
   try{current();parts=H.pieces(chosen,aspect);say('필기 그림을 준비하고 있어요.');prep=await H.prepare({songId,score,measures:pointMeasures(chosen,atPage)});}
   catch(e){say('인식하지 못했어요: '+e.message,true);return;}
   finally{visionBusy=false;}
   if(closed||pageNo!==atPage)return;
  }
  if(mode==='handwriting'&&!await VZ.confirm('선택 영역 인식',H?H.confirmText({pictures:parts.length,lyrics:prep.lyrics}):'선택한 손글씨 획만 Gemini·NVIDIA API로 보내 인식할까요? 결과는 확인 후 저장할 수 있어요.',{ok:'인식하기'})){if(H)say('인식을 취소했어요. 보낸 것은 없어요.');return;}
  visionBusy=true;visionController=new AbortController();saveState('인식 중…','pending');say('선택한 영역을 인식하고 있어요.');
  try{
   current();
   let result;
   if(H){result={...await H.recognize(parts,{hints:prep.hints,signal:visionController.signal}),near:prep.near};}
   else{const image=mode==='notation'?cropNotation(rect):cropHandwriting(chosen).image;
    if(image.length>600000)throw Error('선택 영역이 너무 커요. 조금 작게 선택해 주세요.');
    result=await window.VzipR2.scoreVision(mode,image,visionController.signal);}
   current();if(closed||binding.pdfHash!==bound||pageNo!==atPage)return;
   if(mode==='handwriting'&&!chosen.every(s=>store.list(binding,atPage).some(r=>r.id===s.id&&Ink.same(r,s))))throw Error('인식하는 동안 원래 필기가 바뀌었어요. 다시 선택해 주세요.');
   showVisionResult({mode,...result,page:atPage,rect:mode==='notation'?rect:H?inkRect(chosen):cropHandwriting(chosen).rect,rows:chosen});
   say(mode==='notation'?'표기 설명을 확인해 주세요.':'변환 결과를 확인하고 수정해 주세요.');
  }catch(e){if(e.name!=='AbortError')say('인식하지 못했어요: '+e.message,true);}
  finally{visionBusy=false;visionController=null;if(!closed)saveState('이 기기에 저장됨','local');}
 }
 /* 레슨 지적 (app/score-points.js) from handwriting: the selected strokes' words (recognized, or typed by the person)
  * and the printed measures under them open the 지적 추가 form. Nothing is saved before its 저장, and the strokes stay
  * on the score unless the form is told to remove them. */
 function pointMeasures(rows,page){
  const hits=page===pageNo&&rows?.length?measures?.measuresIn?.(Ink.bounds(rows,aspect))||[]:[],n=hits.flatMap(h=>[parseInt(h.number,10),parseInt(h.last??h.number,10)]).filter(Number.isFinite);
  return n.length?{from:Math.min(...n),to:Math.max(...n)}:{from:'',to:''};
 }
 async function openPoint(rows,page,text,note,{at=pointMeasures(rows,page),fromMark,recognized}={}){
  const bound=binding?.pdfHash;await outside();if(closed)return;
  VZ.scorePoints.editor(songId,{...at,scoreId:score.id,text,note,ink:rows.length>0,...(fromMark?{fromMark}:{})},(row,choice)=>{
   // The words the person corrected in a recognised text go into 내 단어장 (app/ink-vision.js), on this 저장 only.
   if(typeof recognized==='string'&&typeof row?.text==='string')window.VzipInkVision?.learn(recognized,row.text);
   if(!choice?.removeInk)return;
   try{
    if(closed||binding?.pdfHash!==bound)throw Error('악보가 바뀌었어요.');
    current();if(pending||!rows.every(s=>store.list(binding,page).some(r=>r.id===s.id&&Ink.same(r,s))))throw Error('원래 필기가 바뀌었어요.');
    apply({add:[],remove:rows});if(selection?.rows.some(s=>rows.some(r=>r.id===s.id)))clearSelection();paint();
   }catch(e){VZ.toast('디렉션은 저장했고 손글씨는 그대로 두었어요. '+e.message,'error');}
  });
 }
 /* 디렉션 쓰기 (tool 'write'), two ways (the owner 2026-12-08: the words at once, and the handwriting kept — "둘 다"):
  *  · 펜으로 쓰고 읽기 ('ink', the default): the pen writes on the score as the 펜 does and the strokes stay. When the
  *    pen has rested WRITE_REST ms, the strokes written since the box opened are read (app/ink-vision.js: the picture to
  *    Gemini, else NVIDIA — asked on this device when the way is first chosen, and said in the box) and a small box
  *    beside them shows the words and the measures under them.
  *  · 글자 칸 ('box'): a tap opens the box at the measure tapped; Apple Pencil writing in its field becomes letters by
  *    iPad's own 손글씨 입력 (Scribble: on the device, nothing is sent). Its 저장 also puts the words on the score as a
  *    글자 메모 where it was tapped.
  * Either way nothing is saved before the box's 저장 (one 디렉션, VZ.scorePoints.quickAdd, 되돌리기 in its toast), and
  * 취소 keeps the ink. */
 const writeMode=()=>writeStore.get(WRITE_MODE_KEY)==='box'?'box':'ink';
 const writeIPad=()=>/iPad/.test(navigator.userAgent||'')||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1;
 const WRITE_ASK='펜을 멈추면 방금 쓴 글씨의 그림만 Gemini API(안 되면 NVIDIA API)로 보내 글자로 읽어요. 글자를 맞히는 데 쓰도록 레슨 단어, 내 단어장, 그 마디 근처 가사 단어도 함께 보내요. 필기는 악보에 그대로 남고, 읽은 글자는 확인하고 저장할 때만 디렉션이 돼요. 이 기기에서 켤까요?';
 async function writeAsk(){
  if(writeStore.get(WRITE_OK_KEY)==='1')return true;
  if(!await VZ.confirm('펜으로 쓰고 읽기',WRITE_ASK,{ok:'켜기'}))return false;
  writeStore.set(WRITE_OK_KEY,'1');return true;
 }
 async function writeSetMode(mode){
  if(mode==='ink'&&!await writeAsk()){mode='box';say('글자 칸으로 쓸게요. 보낸 것은 없어요.');}
  writeStore.set(WRITE_MODE_KEY,mode);writeReset();syncQuick();if(tool==='write'){writeHint();writeWarm();}
 }
 function writeHint(){say(writeMode()==='ink'?'악보에 펜으로 디렉션을 쓰세요. 펜을 멈추면 읽어서 보여 줘요.':'디렉션을 쓸 마디를 누르세요.'+(writeIPad()?' 칸에 애플펜슬로 쓰면 글자로 바뀌어요.':''));}
 /** The song's lyrics are read once ahead (app/ink-vision.js keeps them), so the first reading does not wait for them. */
 function writeWarm(){if(writeMode()==='ink'&&writeStore.get(WRITE_OK_KEY)==='1')window.VzipInkVision?.prepare({songId,score,measures:{from:'',to:''}}).catch(()=>{});}
 function writeReset(){clearTimeout(writeTimer);writeTimer=0;writeAbort?.abort();writeAbort=null;writeGroup=null;writeTap=null;writeBox?.remove();writeBox=null;}
 function writeCancel(){const ink=writeBox?._kind==='ink';writeReset();say(ink?'디렉션은 저장하지 않았어요. 필기는 그대로예요.':'디렉션은 저장하지 않았어요.');}
 /** The printed measure(s) under a point of the page shown (page fractions), as the 지적 form takes them. */
 function writeMeasureAt(p){
  const hits=measures?.measuresIn?.({x:Math.max(0,p[0]-.002),y:Math.max(0,p[1]-.002),w:.004,h:.004})||[];
  const n=hits.flatMap(h=>[parseInt(h.number,10),parseInt(h.last??h.number,10)]).filter(Number.isFinite);
  return n.length?{from:Math.min(...n),to:Math.max(...n)}:{from:'',to:''};
 }
 /** Where strokes are on the screen: {x (middle), top, bottom}. */
 function writeAnchor(rows){
  const b=Ink.bounds(rows,aspect),r=svg.getBoundingClientRect();
  return {x:r.left+(b.x+b.w/2)*r.width,top:r.top+b.y*r.height,bottom:r.top+(b.y+b.h)*r.height};
 }
 function writeMeasures(box,at){
  if(box._measTyped)return;
  box.elements.from.value=at.from===''?'':String(at.from);box.elements.to.value=at.to===''||at.to===at.from?'':String(at.to);
 }
 function writeStatus(text,warn=false){const n=writeBox?.querySelector('[data-ink-write-status]');if(!n)return;n.textContent=text;n.classList.toggle('is-warn',!!warn);}
 /** The box (one at a time) below the anchor, or above it when there is no room below. */
 function writeOpenBox({at,anchor,kind}){
  if(writeBox&&writeBox._kind===kind){writeMeasures(writeBox,at);return writeBox;}
  writeBox?.remove();writeBox=null; // the strokes being read (writeGroup) stay
  const SP=VZ.scorePoints,PM=window.VzipScorePointsModel,lessons=SP.lessonChoices(songId),esc=VZ.esc,ink=kind==='ink';
  const box=document.createElement('form');box.className='score-ink-write';box.dataset.inkWriteBox=kind;box.noValidate=true;
  box.setAttribute('role','dialog');box.setAttribute('aria-label','디렉션 쓰기');box._kind=kind;
  box.innerHTML='<div class="score-ink-write-head"><label class="score-ink-write-measure"><span>마디</span><input name="from" inputmode="numeric" autocomplete="off" maxlength="4" aria-label="시작 마디"></label><span aria-hidden="true">–</span>'+
   '<label class="score-ink-write-measure"><input name="to" inputmode="numeric" autocomplete="off" maxlength="4" placeholder="끝" aria-label="끝 마디 (한 마디면 비워 두기)"></label>'+
   '<button type="button" class="score-ink-write-x" data-ink-write-cancel aria-label="닫기"><i class="ph ph-x" aria-hidden="true"></i></button></div>'+
   (ink?'<p class="score-ink-write-status" data-ink-write-status aria-live="polite"></p>':'')+
   '<textarea name="text" rows="'+(ink?2:3)+'" maxlength="'+PM.TEXT_MAX+'" aria-label="디렉션" placeholder="'+(ink?'읽은 글자가 여기에 나와요':writeIPad()?'애플펜슬로 여기에 쓰면 글자로 바뀌어요':'디렉션을 적어 주세요')+'"></textarea>'+
   (ink?'<div class="score-ink-write-alts" data-ink-write-alts hidden></div>':'')+
   '<label class="score-ink-write-lesson"><span>레슨</span><select name="lessonId"><option value="">선택 안 함</option>'+lessons.options.map(o=>'<option value="'+esc(o.id)+'"'+(o.id===lessons.selected?' selected':'')+'>'+esc(o.label)+'</option>').join('')+'</select></label>'+
   '<p class="score-ink-write-note">'+(ink?'글씨 그림만 Gemini·NVIDIA API로 보내 읽어요 · 필기는 악보에 남아요':'저장하면 이 자리에 글자 메모도 붙어요'+(writeIPad()?' · 손글씨는 iPad에서 글자로 바뀌어 보내는 것이 없어요':''))+'</p>'+
   '<p class="score-ink-write-error" role="alert" data-ink-write-error></p>'+
   '<div class="score-ink-write-buttons"><button type="button" data-ink-write-cancel>취소</button><button type="submit" data-ink-write-save>저장</button></div>';
  el.append(box);writeBox=box;writeMeasures(box,at);
  box.elements.text.addEventListener('input',()=>{box._typed=true;});
  for(const n of [box.elements.from,box.elements.to])n.addEventListener('input',()=>{box._measTyped=true;});
  box.querySelectorAll('[data-ink-write-cancel]').forEach(b=>b.onclick=writeCancel);
  box.onsubmit=event=>{event.preventDefault();writeSave(box);};
  const vv=window.visualViewport,vw=vv?.width||innerWidth,vh=vv?.height||innerHeight,ox=vv?.offsetLeft||0,oy=vv?.offsetTop||0,w=box.offsetWidth,h=box.offsetHeight,gap=14;
  box.style.left=Math.round(Math.max(ox+8,Math.min(ox+vw-w-8,anchor.x-w/2)))+'px';
  box.style.top=Math.round(anchor.bottom+gap+h<=oy+vh-8?anchor.bottom+gap:Math.max(oy+8,anchor.top-gap-h))+'px';
  return box;
 }
 function writeSave(box){
  const f=box.elements,error=box.querySelector('[data-ink-write-error]');let row;
  try{row=VZ.scorePoints.quickAdd(songId,{from:f.from.value,to:f.to.value,text:f.text.value,lessonId:f.lessonId.value||null,scoreId:score.id});}
  catch(e){error.textContent=e.message;return;}
  // The words the person corrected in what was read go into 내 단어장 (app/ink-vision.js), on this 저장 only.
  if(box._kind==='ink'&&typeof box._recognized==='string')try{window.VzipInkVision?.learn(box._recognized,row.text);}catch{}
  const tap=box._tap;writeReset();
  if(tap)writeMemo(tap,row.text);
 }
 /** 글자 칸: the saved words as a 글자 메모 at the place tapped (one undo step of the score, like any memo). */
 function writeMemo(tap,text){
  try{
   if(closed||binding?.pdfHash!==tap.bound||pageNo!==tap.page)throw Error('악보 쪽이 바뀌었어요.');
   current();
   const r4=v=>Math.round(v*1e4)/1e4,pad=Ink.NOTE_PAD,font=Ink.NOTE_FONT,len=[...text].length;
   const w=Math.min(.4,Math.max(Ink.NOTE_SMALLEST,len*font+2*pad+.01)),lines=Math.max(1,Math.ceil(len*font/(w-2*pad))),h=Math.min(.5,((lines+.4)*font*Ink.NOTE_LINE+2*pad)/aspect);
   const x=r4(Math.max(0,Math.min(1-w,tap.p[0]))),y=r4(Math.max(0,Math.min(1-h,tap.p[1]))),id=VZ.uid();
   const row={version:1,id,...binding,page:pageNo,tool:'note',color:profiles.memo?.color||Ink.NOTE_COLORS?.[0]||'#fbe88c',rect:[x,y,r4(Math.min(w,1-x)),r4(Math.min(h,1-y))],mode:'text',text:text.slice(0,Ink.NOTE_TEXT_MAX),note:id,createdAt:Date.now()};
   apply({add:[row],remove:[]});paint();
  }catch(e){say('디렉션은 저장했고 글자 메모는 붙이지 못했어요. '+e.message,true);}
 }
 /** 글자 칸: a tap on the score. A box with words in it stays (they are not thrown away by a stray tap). */
 function writeTapOpen(t){
  if(!VZ.scorePoints?.quickAdd||!window.VzipScorePointsModel){say('디렉션을 저장할 수 없어요.',true);return;}
  if(writeBox?.elements.text.value.trim()){writeBox.classList.remove('is-nudge');void writeBox.offsetWidth;writeBox.classList.add('is-nudge');say('쓰던 디렉션을 먼저 저장하거나 취소해 주세요.',true);return;}
  writeReset();
  let at={from:'',to:''};try{at=writeMeasureAt(t.p);}catch{}
  const box=writeOpenBox({at,anchor:{x:t.x,top:t.y,bottom:t.y},kind:'box'});box._tap={p:t.p,page:t.page,bound:binding.pdfHash};
  if(at.from==='')say('마디를 찾지 못했어요. 마디 번호를 적어 주세요.');
  // A finger or the mouse puts the cursor in the box; with Apple Pencil the person just writes on the field (Scribble).
  if(t.type!=='pen')(at.from===''?box.elements.from:box.elements.text).focus({preventScroll:true});
 }
 /** 펜으로 쓰고 읽기: a stroke was saved; the reading waits until the pen rests. */
 function writeInked(s){
  if(writeMode()!=='ink')return;
  if(!writeGroup||writeGroup.page!==pageNo||writeGroup.bound!==binding.pdfHash)writeGroup={page:pageNo,bound:binding.pdfHash,ids:[]};
  writeGroup.ids.push(s.id);clearTimeout(writeTimer);writeTimer=setTimeout(writeRead,WRITE_REST);
 }
 async function writeRead(){
  writeTimer=0;const g=writeGroup;
  if(!g||closed||tool!=='write'||active)return;
  if(g.page!==pageNo||binding?.pdfHash!==g.bound){writeReset();return;}
  if(!VZ.scorePoints?.quickAdd||!window.VzipScorePointsModel){say('디렉션을 저장할 수 없어요.',true);return;}
  let rows=[];try{current();rows=store.list(binding,g.page).filter(r=>g.ids.includes(r.id));}catch{rows=[];}
  if(!rows.length){writeReset();return;}
  const at=pointMeasures(rows,g.page),box=writeOpenBox({at,anchor:writeAnchor(rows),kind:'ink'}),H=window.VzipInkVision,n=g.ids.length;
  if(!H){writeStatus('이 기기에서는 읽을 수 없어요. 직접 적어 주세요.',true);return;}
  if(!await writeAsk()){writeStatus('보내지 않았어요. 직접 적어 주세요.',true);return;}
  if(writeBox!==box||writeGroup!==g||g.ids.length!==n)return;
  writeAbort?.abort();const ctl=new AbortController();writeAbort=ctl;
  writeStatus('읽는 중…');box.querySelector('[data-ink-write-alts]').hidden=true;
  try{
   const parts=H.pieces(rows,aspect),prep=await H.prepare({songId,score,measures:at});
   if(ctl.signal.aborted)return;
   const r=await H.recognize(parts,{hints:prep.hints,signal:ctl.signal});
   if(ctl.signal.aborted||writeBox!==box||writeGroup!==g||g.ids.length!==n)return;
   const text=String(r.text||'').replace(/\s+/g,' ').trim();box._recognized=text;
   if(!box._typed)box.elements.text.value=text.slice(0,window.VzipScorePointsModel.TEXT_MAX);
   const alts=(r.alternatives||[]).map(a=>String(a||'').replace(/\s+/g,' ').trim()).filter(a=>a&&a!==text).slice(0,3),host=box.querySelector('[data-ink-write-alts]');
   host.replaceChildren(...alts.map(a=>{const b=document.createElement('button');b.type='button';b.textContent=a;b.onclick=()=>{box.elements.text.value=a.slice(0,window.VzipScorePointsModel.TEXT_MAX);box._typed=true;};return b;}));host.hidden=!alts.length;
   writeStatus(!text?'읽지 못했어요. 직접 적어 주세요.':r.confidence==='low'?'확실하지 않아요. 확인해 주세요.':'읽었어요. 확인하고 저장해 주세요.',!text||r.confidence==='low');
  }catch(e){if(e?.name!=='AbortError'&&!ctl.signal.aborted)writeStatus('읽지 못했어요: '+e.message,true);}
  finally{if(writeAbort===ctl)writeAbort=null;}
 }
 /** Waits (up to 5 s) while the page is being drawn, or the score is still opening. */
 async function settle(){for(let i=0;(busy||!ready)&&!closed&&i<100;i++)await new Promise(r=>setTimeout(r,50));}
 /* 악보 표기 → 지적. A selected mark is never sent anywhere: it is named after its preset (a text symbol with its letters)
  * and stands on the measures the 표시한 마디 list gives it (app/score-measures.js marks; none without the conversion). */
 const isMark=s=>s.mark!==undefined||s.glyph!==undefined||s.group!==undefined||s.measures!==undefined;
 const markName=s=>{const n=(s.mark!==undefined&&(profiles.markers.find(m=>m.id===s.mark)?.name||Settings.MARKERS.find(m=>m.id===s.mark)?.name))||window.VzipScoreMarks?.ROLE_NAMES?.[Ink.markRole(s)]||'표기';return s.glyph&&!n.includes(s.glyph)?n+' '+s.glyph:n;};
 /** The selected marks, one per mark (the strokes of one linked by `group` are one): [{text, measures|null, fromMark}]. */
 async function markItems(rows){
  const out=[],seen=new Set();
  for(const s of rows){
   const key=s.group!==undefined?'g:'+s.group:'s:'+s.id;if(seen.has(key))continue;seen.add(key);
   const list=s.group!==undefined?rows.filter(r=>r.group===s.group):[s];
   let item=null;try{item=(await measures?.marks?.(list))?.[0]||null;}catch{}
   const m=window.VzipScorePointsModel.fromMarkItem(item||{label:markName(s)});out.push({...m,fromMark:s.id});
  }
  return out;
 }
 /** Measures {from, to} that take in all of `list` (each {from, to} or null); empty fields when none has any. */
 const spanOf=list=>{const n=list.filter(Boolean).flatMap(m=>[Number(m.from),Number(m.to)]).filter(Number.isFinite);return n.length?{from:Math.min(...n),to:Math.max(...n)}:{from:'',to:''};};
 /** 부르면서 체크에 넣기 (a preset with it on): the mark just placed is made a 레슨 지적 at once (app/score-points.js
  *  fromMark — not when the song has that point already; 되돌리기 in its toast). It needs the measures under the mark. */
 async function markToPoint(added){
  if(!added.length||!VZ.scorePoints?.fromMark||!window.VzipScorePointsModel)return;
  let item=null;try{item=(await measures?.marks?.(added))?.[0]||null;}catch{}
  if(closed)return;
  const m=window.VzipScorePointsModel.fromMarkItem(item);
  if(!item||!m.measures){const why='표기 아래 마디를 알 수 없어 디렉션으로 넣지 못했어요. 음표로 변환한 악보에서 넣을 수 있어요.';say(why,true);VZ.toast(why,'error');return;}
  const result=VZ.scorePoints.fromMark(songId,{text:m.text,measures:m.measures,fromMark:added[0].id,scoreId:score.id});
  if(result==='duplicate'){say('같은 디렉션이 이미 있어서 새로 넣지 않았어요.');VZ.toast('같은 디렉션이 이미 있어요.');}
  else if(result==='added')say(m.text+' 표기를 '+window.VzipScorePointsModel.label(m.measures)+' 디렉션으로 넣었어요.');
 }
 /** Points made from a mark (`fromMark`) follow it when it comes back under a new id — moved or resized (a copy), or
  *  put back by undo (records are never changed in place). pairs: [old id, new id]. Only that link is changed. */
 function relinkPoints(pairs){
  const map=new Map(pairs.filter(([a,b])=>a&&b&&a!==b));
  if(!map.size||!(VZ.db.scoreAnnotations||[]).some(r=>r?.kind==='score-point'&&map.has(r.fromMark)))return;
  VZ.change(d=>{for(const r of d.scoreAnnotations||[])if(r?.kind==='score-point'&&map.has(r.fromMark))r.fromMark=map.get(r.fromMark);},{silent:true});
 }
 /** 지적으로 (selection bar): recognition of the handwriting, when it can be used, then the form; without it the form
  *  with an empty field. Selected 악보 표기 add their names after the words and their measures — with marks only,
  *  nothing is asked or sent: the form opens at once (one mark: the point keeps its id, fromMark). */
 async function toPoint(){
  const all=selection?.rows?.map(s=>({...s})),page=pageNo,button=el.querySelector('[data-ink-to-point]');
  if(!all?.length||!VZ.scorePoints?.editor)return;
  // The page is being drawn again (the iPad turned, the window or zoom changed): wait for it instead of doing nothing.
  await settle();
  if(closed)return;
  if(visionBusy||!ready||busy||pending||performance){say('악보 준비나 저장이 끝난 뒤 다시 시도해 주세요.',true);return;}
  const rows=all.filter(s=>!isMark(s)),marks=all.filter(isMark);
  const named=marks.length&&window.VzipScorePointsModel?await markItems(marks):[];
  if(closed)return;
  const names=named.length?window.VzipScorePointsModel.markNames(named.map(m=>m.text)):'';
  if(!rows.length){await openPoint([],page,names,'',{at:spanOf(named.map(m=>m.measures)),fromMark:named.length===1?named[0].fromMark:undefined});return;}
  let text='',note='',parts=null,prep=null;
  // The pictures (one per separate memo) and the words sent with them are ready before the question says what goes.
  const H=window.VzipInkVision,online=visionAvailable&&navigator.onLine!==false;
  if(H&&online){
   visionBusy=true;
   try{current();parts=H.pieces(rows,aspect);prep=await H.prepare({songId,score,measures:pointMeasures(rows,page)});}
   catch(e){parts=null;note='손글씨 그림을 만들지 못했어요 ('+e.message+'). 직접 적어 주세요.';}
   finally{visionBusy=false;}
   if(closed)return;
  }
  // The same question as 텍스트로 변환 (recognize) before anything is sent; 취소 opens the form to write by hand.
  const send=online&&(!H||!!parts)&&await VZ.confirm('선택 영역 인식',H?H.confirmText({pictures:parts.length,lyrics:prep.lyrics,marks:marks.length>0}):'선택한 손글씨 획만 Gemini·NVIDIA API로 보내 인식할까요? 결과는 확인 후 저장할 수 있어요.'+(marks.length?' 악보 표기는 보내지 않아요.':''),{ok:'인식하기'});
  if(closed)return;
  if(send){
   visionBusy=true;visionController=new AbortController();button.dataset.busy='';saveState('인식 중…','pending');say('선택한 손글씨를 글자로 바꾸고 있어요.');paint();
   try{
    current();let result;
    if(H)result=await H.recognize(parts,{hints:prep.hints,signal:visionController.signal});
    else{const image=cropHandwriting(rows).image;if(image.length>600000)throw Error('선택 영역이 너무 커요.');result=await window.VzipR2.scoreVision('handwriting',image,visionController.signal);}
    // Separate memos are one line each in the result; a 지적 is one line, so they are joined with commas.
    text=String(result?.text||'').split('\n').map(t=>t.trim()).filter(Boolean).join(', ');
    note=text?(result.confidence==='low'?'손글씨 인식이 불확실해요. 글자를 확인하고 고쳐 주세요.':'손글씨를 글자로 바꿨어요. 맞는지 확인해 주세요.'):'손글씨에서 글자를 찾지 못했어요. 직접 적어 주세요.';
    if(result?.failed)note+=' 필기 그림 '+parts.length+'장 중 '+result.failed+'장은 인식하지 못했어요.';
   }catch(e){if(e.name==='AbortError'||closed)return;note='손글씨를 인식하지 못했어요 ('+e.message+'). 직접 적어 주세요.';}
   finally{visionBusy=false;visionController=null;delete button.dataset.busy;if(!closed){saveState('이 기기에 저장됨','local');say('디렉션 내용을 확인해 주세요.');paint();}}
  }
  else if(visionAvailable&&navigator.onLine===false)note='인터넷에 연결되지 않아 글자 인식은 건너뛰었어요. 직접 적어 주세요.';
  if(closed)return;
  const where=pointMeasures(rows,page),prefilled=[text,names].filter(Boolean).join(', ');
  await openPoint(rows,page,prefilled,note,{...(named.length?{at:spanOf([where.from===''?null:where,...named.map(m=>m.measures)])}:{}),...(text?{recognized:prefilled}:{})});
 }
 function invalidateExport(){
  if(exportUrl)URL.revokeObjectURL(exportUrl);exportUrl=null;exportStamp='';
  const link=el?.querySelector('[data-ink-export-save]');if(link){link.hidden=true;link.removeAttribute('href');}
 }
 async function exportPDF(){
  selectionEnd();finishStroke();memoEnd();if(!doc||!ready||busy||pending||exportBusy||!Export){say('악보와 필기 저장을 확인한 뒤 다시 시도해 주세요.',true);return;}
  const button=el.querySelector('[data-ink-export]'),rows=store.list(binding),stamp=exportSignature(rows);exportBusy=true;button.disabled=true;paint();say('필기 PDF를 만들고 있어요.');
  try{
   const blob=await Export.make({document:doc,binding,annotations:rows,check:()=>{current();if(closed||controller.signal.aborted)throw new DOMException('닫힘','AbortError');},
    picture:async n=>{const url=pictureUrl(n.imageKey)||await new Promise(resolve=>setTimeout(()=>resolve(pictureUrl(n.imageKey)),1500));if(!url)throw Error('붙여넣은 그림을 아직 받지 못했어요. 연결된 뒤 다시 만들어 주세요.');return url;},
    onProgress:(page,total)=>say('필기 PDF 준비 '+page+' / '+total+'쪽')});
   current();if(exportSignature(store.list(binding))!==stamp)throw Error('내보내는 동안 필기가 바뀌었어요. 다시 만들어 주세요.');
   invalidateExport();exportUrl=URL.createObjectURL(blob);exportStamp=stamp;
   const link=el.querySelector('[data-ink-export-save]');link.href=exportUrl;link.download=String(score.title||'악보').replace(/[\\/:*?"<>|]/g,'_')+'_필기.pdf';link.hidden=false;
   say('필기 PDF가 준비됐어요. 만든 PDF 저장을 눌러 주세요.');settingsOpen(true);
  }catch(e){if(!closed&&e.name!=='AbortError')say('내보내지 못했어요: '+e.message+' · 원본과 필기는 유지돼요.',true);}
  finally{exportBusy=false;if(!closed){button.disabled=false;paint();}}
 }

 function strokes(){
  if(!binding)return [];
  let rows=store.list(binding,pageNo);if(pending){rows=rows.filter(s=>!pending.action.remove.some(r=>r.id===s.id));const ids=new Set(rows.map(s=>s.id));rows.push(...pending.action.add.filter(s=>s.page===pageNo&&!ids.has(s.id)));}
  if(selection?.preview){const ids=new Set(selection.rows.map(s=>s.id));rows=rows.map(s=>ids.has(s.id)?selection.preview.find(r=>r.id===s.id):s);}
  if(memo?.preview){const moved=new Map(memo.preview.map(s=>[s.id,s]));rows=rows.map(s=>moved.get(s.id)||s);}
  if(active?.stroke)rows.push(active.stroke);
  // 악보 표기 being placed: the shape under the finger, or the first end of a two-tap mark. Never saved from here.
  if(tool==='marker'&&markerDrag?.previews)rows.push(...markerDrag.previews);
  else if(tool==='marker'&&markerDrag?.preview)rows.push(markerDrag.preview);
  else if(tool==='marker'&&markerStart){const m=markerNow();rows.push({id:'mark-start',...Ink.markStroke(m,markerStart,markerStart,aspect)});}
  return rows;
 }
 /* Records never change in place, so a stroke's drawn shape is kept by what it is (id, size, ends) and not worked out
  * again on every redraw (a pressure shape is the costly one). */
 const shapes=new Map();
 function shapeOf(s,pageAspect){
  if(s.smooth!==true&&s.pressure!==true)return Ink.strokeShape(s,pageAspect);
  const key=[s.id,pageAspect,s.width,s.points.length,s.points[0],s.points.at(-1)].join('|');let shape=shapes.get(key);
  if(!shape){if(shapes.size>3000)shapes.clear();shape=Ink.strokeShape(s,pageAspect);shapes.set(key,shape);}
  return shape;
 }
 /** One stroke as an SVG node: its line, or the characters of a glyph mark. */
 function strokeNode(s,pageAspect){
  if(!s.glyph){
   // 필기감 strokes are curves, a pressure stroke a filled shape (Ink.strokeShape); older strokes are drawn as before.
   const shape=shapeOf(s,pageAspect);
   return svgNode('path',shape.fill?{d:shape.d,fill:s.color,'fill-rule':'nonzero',stroke:'none',opacity:String(Ink.opacity(s))}:{d:shape.d,fill:'none',stroke:s.color,'stroke-width':s.width*1000,'stroke-linecap':'round','stroke-linejoin':'round',opacity:String(Ink.opacity(s))});
  }
  const g=Ink.glyphLayout(s,1000,1000*pageAspect),text=svgNode('text',{class:'score-ink-glyph',x:g.x,y:g.y,'text-anchor':'middle','font-size':g.size,'font-family':Ink.NOTE_FAMILY,'font-weight':'700',fill:s.color,stroke:s.color,'stroke-width':g.bold,'stroke-linejoin':'round',opacity:String(Ink.opacity(s))});
  text.textContent=g.text;return text;
 }
 function paint(){
  if(!svg||!binding||closed)return;
  // 마디 선택: the measure boxes show lightly while such a marker is in hand.
  measures?.peek?.(tool==='marker'&&!performance&&byMeasure());
  svg.replaceChildren();svg.setAttribute('viewBox','0 0 1000 '+(1000*aspect));
  const rows=strokes();pageMemos=rows.filter(isNote);
  // 메모 lie under the handwriting of the page; the one being placed is outlined until its way of writing is chosen.
  for(const s of rows)if(isNote(s))svg.append(noteNode(s,aspect));
  if(memo?.draft&&memo.page===pageNo)svg.append(noteNode({id:'draft',...memo.draft},aspect,true));
  for(const s of rows){
   if(isNote(s))continue;
   const node=strokeNode(s,aspect);node.dataset.stroke=s.id;svg.append(node);
  }
  selectionOverlay();memoOverlay(rows);memoBar(rows);fadeErasing();eraserCursor();
  paintNotes();
  el.querySelector('[data-ink-undo]').disabled=!ready||busy||exportBusy||!!pending||!undo.length;
  el.querySelector('[data-ink-redo]').disabled=!ready||busy||exportBusy||!!pending||!redo.length;
  measures?.changed();
 }
 /* The stroke being written is drawn on its own: only its element changes, once per frame. A pressure stroke is drawn
  * in pieces of LIVE_PIECE points (a filled shape over thousands of points each frame was slow): the pieces before the
  * last stay as they are. Points the browser predicts (getPredictedEvents) are drawn ahead of the pen and never saved. */
 const LIVE_PIECE=48;
 function liveShape(s,points){return Ink.strokeShape({...s,points},aspect);}
 function liveNode(s){
  const fill=s.pressure===true,attrs=fill?{fill:s.color,stroke:'none'}:{fill:'none',stroke:s.color,'stroke-width':s.width*1000,'stroke-linecap':'round','stroke-linejoin':'round'};
  return svgNode('path',{...attrs,'data-ink-live-piece':''});
 }
 function schedule(){
  if(frame)return;
  frame=requestAnimationFrame(()=>{
   frame=0;if(closed||!binding)return;
   try{
    if(!active){paint();return;}
    const s=active.stroke;
    if(!active.node?.isConnected){
     svg.querySelector('[data-stroke="'+s.id+'"]')?.remove();
     // One group per live stroke, so a see-through pen or highlighter never darkens where its pieces overlap.
     active.node=svgNode('g',{'data-stroke':s.id,'data-ink-live':'',opacity:String(Ink.opacity(s))});active.from=0;active.tail=null;
     svg.append(active.node);
    }
    const pts=s.points;
    if(s.pressure===true)while(pts.length-active.from>LIVE_PIECE+2){
     const to=active.from+LIVE_PIECE,piece=active.tail||active.node.appendChild(liveNode(s));
     piece.setAttribute('d',liveShape(s,pts.slice(active.from,to+1)).d);active.tail=null;active.from=to-1;
    }
    if(!active.tail)active.tail=active.node.appendChild(liveNode(s));
    active.tail.setAttribute('d',liveShape(s,[...pts.slice(active.from),...(active.predicted||[])]).d);
   }catch(e){say(e.message,true);}
  });
 }
 function apply(action,kind='normal'){
  pending={action,kind};inkAt=Date.now();saveState('저장 중…','pending');
  try{
   current();
   if(!store.commit({add:action.add,remove:action.remove.map(s=>s.id)}))throw Error('필기 복구 기록은 보존했어요. 저장 공간을 확인하고 다시 저장해 주세요.');
   pending=null;invalidateExport();
   // A record replaced by its copy (moved, resized, or put back by undo): points made from it follow (relinkPoints).
   const copies=action.add.length===action.remove.length?action.remove.map((s,i)=>[s.id,action.add[i]?.id]):[];
   if(kind==='normal'){undo.push(action);redo=[];}
   else{
    // Undo/redo put erased records back under new ids (records are never reused). The other steps still on the two
    // stacks are pointed at those copies, so undoing further back removes the copy rather than the long-gone original.
    const source=kind==='undo'?undo.pop():redo.pop(),fresh=new Map(source.remove.map((s,i)=>[s.id,action.add[i]])),swap=list=>list.map(s=>fresh.get(s.id)||s);
    (kind==='undo'?redo:undo).push(action);
    if(fresh.size)for(const step of [...undo,...redo]){step.add=swap(step.add);step.remove=swap(step.remove);}
    for(const [id,copy] of fresh)copies.push([id,copy?.id]);
   }
   try{relinkPoints(copies);}catch{}
   lastSaveMessage=navigator.onLine===false?'이 기기에 저장됨 · 온라인 연결 후 동기화':'이 기기에 저장됨 · 클라우드는 기존 동기화로 저장';saveState('이 기기에 저장됨','local');say(lastSaveMessage);
  }catch(e){saveState('저장 실패 · 다시 시도','error');say('저장하지 못했어요: '+e.message,true);}
  paint();
 }
 function inverse(action){return {add:action.remove.map(reissue),remove:action.add};}
 function finishStroke(){
  if(!active)return;const s=active.stroke;active=null;
  // The pen gives a point every few milliseconds; the ones that change nothing visible are left out before saving.
  if(s?.smooth)s.points=Ink.simplifyStroke(s.points,{aspect,width:s.width,pressure:s.pressure===true});
  if(s?.points.length){
   // Fold the color/width row once writing has started (after the stroke, so the page never moves under the pen).
   if(s.tool==='pen'||s.tool==='highlighter')quickFolded=true;
   apply({add:[s],remove:[]});
   if(tool==='write'&&!pending&&s.tool==='pen')writeInked(s);
   if(!pending)try{profiles=prefs.write(s.tool,{},{recent:true});syncSettings();}catch{say('필기는 이 기기에 저장됨 · 최근 색상 설정은 저장하지 못했어요.');}
  }
 }
 /* 지우개: a circle shows how far it reaches (profiles.eraser.size of the page width, the radius Ink.hit erases with),
  * at the pen or the mouse while it hovers, and under the pen or finger while erasing. */
 let eraserView=null;
 function eraserCursor(){
  let node=svg.querySelector('[data-ink-eraser-cursor]');
  if(!eraserView||tool!=='eraser'||performance||!ready){node?.remove();return;}
  if(!node)node=svgNode('circle',{class:'score-ink-eraser-cursor','data-ink-eraser-cursor':'','vector-effect':'non-scaling-stroke','aria-hidden':'true'});
  node.setAttribute('cx',eraserView[0]*1000);node.setAttribute('cy',eraserView[1]*aspect*1000);node.setAttribute('r',profiles.eraser.size*1000);
  node.toggleAttribute('data-down',!!touchEraser);
  if(node!==svg.lastElementChild)svg.append(node);
 }
 /** The strokes the eraser touches between two points (checked every half radius), faded until it lifts. */
 function eraseAlong(a,b){
  const size=profiles.eraser.size,rows=strokes(),all=store.list(binding,pageNo),hits=touchEraser.hits;
  const steps=Math.max(1,Math.min(200,Math.ceil(Math.hypot(b[0]-a[0],(b[1]-a[1])*aspect)/(size/2))));
  for(let i=steps===1&&a===b?1:0;i<=steps;i++){
   const t=i/steps,p=[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
   for(const s of rows)if(!hits.has(s.id)&&!(active&&s.id===active.stroke.id)&&Ink.hit(s,p,aspect,size))for(const g of Ink.grouped(all,s))hits.set(g.id,rows.find(r=>r.id===g.id)||g);
  }
  fadeErasing();
 }
 function fadeErasing(){if(touchEraser)for(const id of touchEraser.hits.keys())svg.querySelector('[data-stroke="'+CSS.escape(id)+'"]')?.setAttribute('data-ink-erasing','');}
 /** One more point for the stroke in hand. A very long stroke is thinned (as when it ends) to make room rather than
  *  cut short at Ink.MAX_POINTS. */
 function addPoint(p){
  const pts=active.stroke.points,last=pts.at(-1);
  if(Math.hypot(p[0]-last[0],p[1]-last[1])<=0.0008)return;
  if(pts.length>=Ink.MAX_POINTS&&active.stroke.smooth){active.stroke.points=Ink.simplifyStroke(pts,{aspect,width:active.stroke.width,pressure:active.stroke.pressure===true});active.from=0;active.node?.remove();active.node=null;}
  if(active.stroke.points.length<Ink.MAX_POINTS)active.stroke.points.push(p);
 }
 function coords(event){const r=svg.getBoundingClientRect();return Ink.point((event.clientX-r.left)/r.width,(event.clientY-r.top)/r.height,event.pressure||0.5);}
 function clearScoreRect(){scoreRect=null;const rect=el?.querySelector('[data-ink-vision-rect]');if(rect)rect.hidden=true;const action=el?.querySelector('[data-ink-explain-action]');if(action)action.hidden=true;}
 function visionMove(point){
  if(!visionDrag)return;const a=visionDrag.start,rect=el.querySelector('[data-ink-vision-rect]');rect.hidden=false;
  rect.style.left=Math.min(a[0],point[0])*100+'%';rect.style.top=Math.min(a[1],point[1])*100+'%';
  rect.style.width=Math.abs(a[0]-point[0])*100+'%';rect.style.height=Math.abs(a[1]-point[1])*100+'%';
 }
 function visionEnd(point,complete){
  if(!visionDrag)return;const start=visionDrag.start;visionDrag=null;el.querySelector('[data-ink-vision-rect]').hidden=true;
  if(complete)recognize('notation',{x:start[0],y:start[1],w:point[0]-start[0],h:point[1]-start[1]});
 }
 /* Page turns slide: the page leaves toward the swipe (from wherever a finger dragged it), the next one comes in
  * from the other side. Reduced motion turns instantly. */
 let turning=false,swipeLock=false,turnTarget=0,queuedTurn=0;
 // Where the reader is heading: quick repeated taps add up instead of being lost mid-slide.
 const aim=()=>queuedTurn||(turning?turnTarget:pageNo);
 const pause=ms=>new Promise(r=>setTimeout(r,ms));
 /** Page-turn motion applies to the current page and, in 두 쪽 보기, the side page with it. */
 const pages=new Proxy({},{get:(_,k)=>box.style[k],set:(_,k,v)=>{box.style[k]=v;if(spreadBox&&!spreadBox.hidden)spreadBox.style[k]=v;return true;}});
 async function turnTo(next){
  if(turning&&doc&&next>=1&&next<=doc.numPages){queuedTurn=next===turnTarget?0:next;return;}
  if(!doc||busy||turning||next<1||next>doc.numPages||next===pageNo){springBack();return;}
  const direction=next>pageNo?1:-1;markerStart=null;
  if(matchMedia?.('(prefers-reduced-motion: reduce)').matches){pageNo=next;pages.transform='';return renderPage();}
  turning=true;turnTarget=next;stage.dataset.inkTurning='';
  try{
   pages.transition='transform .14s ease-in,opacity .14s ease-in';pages.transform='translateX('+(-direction*32)+'%)';pages.opacity='0';
   await pause(140);if(closed)return;
   pageNo=next;await renderPage();if(closed)return;
   pages.transition='none';pages.transform='translateX('+(direction*32)+'%)';pages.opacity='0';void box.offsetWidth;
   pages.transition='transform .22s cubic-bezier(.2,.8,.2,1),opacity .18s ease-out';pages.transform='';pages.opacity='';
   await pause(220);
  }finally{turning=false;delete stage.dataset.inkTurning;if(!closed){pages.transition='';pages.transform='';pages.opacity='';}}
  const queued=queuedTurn;queuedTurn=0;if(queued&&!closed)turnTo(queued);
 }
 /* While a sideways swipe is under way the page follows the finger and nothing else moves.
  * Past the first or last page it only gives a little, so the edge is felt. */
 function dragPage(dx){
  if(turning)return;
  const direction=dx<0?1:-1,open=doc&&pageNo+direction>=1&&pageNo+direction<=doc.numPages;
  const shift=open?dx:dx*.25,width=stage.clientWidth||1;
  stage.dataset.inkTurning='';pages.transition='none';pages.transform='translateX('+Math.round(shift)+'px)';
  pages.opacity=String(open?Math.max(.55,1-Math.abs(shift)/width*.6):1);
 }
 function springBack(){
  if(!turning)delete stage.dataset.inkTurning;
  if(turning||!pages.transform)return;
  pages.transition='transform .2s cubic-bezier(.2,.8,.2,1),opacity .2s ease-out';pages.transform='';pages.opacity='';
  setTimeout(()=>{if(!turning)pages.transition='';},220);
 }
 /** 두 쪽 보기: the next page beside the current one, with its handwriting shown but not editable. Tapping it turns
  * to that page (where it can be written on). Uses the prefetched canvas when it matches. */
 async function renderSpread(number,width,pixelScale){
  // Made on first use, so narrow screens keep exactly one page in the viewer.
  if(!spreadBox&&spreadOn){
   spreadBox=document.createElement('button');spreadBox.type='button';spreadBox.className='score-ink-page score-ink-spread';spreadBox.dataset.inkSpread='';spreadBox.hidden=true;
   spreadBox.innerHTML='<canvas aria-hidden="true"></canvas><svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true"></svg>';
   spreadBox.onclick=()=>{if(spreadOn&&viewReady&&!busy)turnTo(pageNo+1);};box.after(spreadBox);
  }
  stage.toggleAttribute('data-ink-two-pages',spreadOn);if(!spreadBox)return;spreadBox.hidden=!spreadOn;if(!spreadOn)return;
  const next=pageNo+1;
  try{
   const page=await doc.getPage(next);if(closed||number!==renderNumber)return;
   const natural=page.getViewport({scale:1}),nextAspect=natural.height/natural.width,cache=prepared.get(next),canvasEl=spreadBox.querySelector('canvas');
   let source=null;
   if(cache?.page===next&&cache.width===width&&cache.zoom===zoom&&cache.pixelScale===pixelScale&&cache.doc===doc)source=cache.canvas;
   else{const viewport=page.getViewport({scale:width/natural.width*pixelScale});source=document.createElement('canvas');source.width=Math.max(1,Math.floor(viewport.width));source.height=Math.max(1,Math.floor(viewport.height));await page.render({canvasContext:source.getContext('2d'),viewport}).promise;if(closed||number!==renderNumber)return;prepared.set(next,{page:next,width,zoom,pixelScale,doc,canvas:source});}
   spreadBox.style.width=width+'px';spreadBox.style.height=width*nextAspect+'px';canvasEl.width=source.width;canvasEl.height=source.height;canvasEl.getContext('2d').drawImage(source,0,0);
   const ink=spreadBox.querySelector('svg');ink.replaceChildren();ink.setAttribute('viewBox','0 0 1000 '+(1000*nextAspect));
   const spreadRows=binding?store.list(binding,next):[];for(const st of spreadRows)if(isNote(st))ink.append(noteNode(st,nextAspect));
   for(const st of spreadRows){if(isNote(st))continue;const node=strokeNode(st,nextAspect);node.dataset.spreadStroke=st.id;ink.append(node);}
   spreadBox.setAttribute('aria-label',next+'쪽 보기 · 누르면 이 쪽으로 넘겨요');spreadBox.dataset.page=String(next);
  }catch(error){if(error?.name!=='RenderingCancelledException'){spreadOn=false;spreadBox.hidden=true;stage.removeAttribute('data-ink-two-pages');}}
 }
/** 화면 맞춤 width. Phones fit the page width (scroll down a long page). From 700px wide (tablets) the whole page fits,
  * and in landscape the next page sits beside it (두 쪽 보기) when both fit. Rows that open and close above the score
  * (pen colours, selection, AI tools, page thumbnails) are counted back in, so picking a tool never resizes the page. */
 const TRANSIENT=['score-ink-quick','score-ink-marker-palette','score-ink-vision-tools','score-ink-thumbnails','score-ink-selection-bar','score-ink-memo-bar','score-ink-original-quick','score-ink-vision-result'];
 function pageFit(pageAspect){
  const roomW=Math.max(240,stage.clientWidth-16),wide=roomW>=700;
  if(!wide)return {width:roomW,spread:false};
  const gap=parseFloat(getComputedStyle(stage.parentElement).rowGap)||0;let extra=0;
  for(const node of stage.parentElement.children)if(node!==stage&&!node.hidden&&TRANSIENT.some(c=>node.classList.contains(c))&&node.offsetHeight)extra+=node.offsetHeight+gap;
  const roomH=Math.max(160,stage.clientHeight+extra-16),landscape=stage.clientWidth>(stage.clientHeight+extra)*1.1;
  const spread=zoom===1&&landscape&&!!doc&&pageNo<doc.numPages&&Math.min((roomW-12)/2,roomH/pageAspect)>=260;
  return {width:Math.min(spread?(roomW-12)/2:roomW,roomH/pageAspect),spread};
 }
 function fitMark(){if(stage.scrollWidth-stage.clientWidth<=8)stage.dataset.inkFit='';else delete stage.dataset.inkFit;}
 async function renderPage({keepScroll=false}={}){
  if(!doc||closed)return;const previousScroll={left:stage.scrollLeft,top:stage.scrollTop};resetGestures();selectionEnd(false);clearScoreRect();if(selection?.page!==pageNo)clearSelection();if(memo?.drag)memoUp(false);if(memo&&memo.page!==pageNo)memoEnd();finishStroke();busy=true;viewReady=false;ready=false;const number=++renderNumber;renderTask?.cancel();clearTimeout(prepareTimer);
  svg.dataset.tool='pan';say('악보 '+pageNo+'쪽을 불러오고 있어요.');
  try{
   current();const page=await doc.getPage(pageNo);if(closed||number!==renderNumber)return;current();
   const natural=page.getViewport({scale:1});aspect=natural.height/natural.width;
   // Phones fit the page width (scroll down a long page). From 700px wide (tablets) 화면 맞춤 shows the whole page, and
   // in landscape the next page sits beside it (두 쪽 보기) when both fit.
   const fit=pageFit(aspect);spreadOn=fit.spread;baseWidth=fit.width;const width=baseWidth*zoom,height=width*aspect;
   const pixelScale=Math.min(devicePixelRatio||1,2,Math.sqrt(4000000/(width*height))),viewport=page.getViewport({scale:width/natural.width*pixelScale});
   const target=document.createElement('canvas'),cache=prepared.get(pageNo);
   if(cache?.page===pageNo&&cache.width===width&&cache.zoom===zoom&&cache.pixelScale===pixelScale&&cache.doc===doc){
    target.width=cache.canvas.width;target.height=cache.canvas.height;target.getContext('2d').drawImage(cache.canvas,0,0);
   }else{
    target.width=Math.max(1,Math.floor(viewport.width));target.height=Math.max(1,Math.floor(viewport.height));
    renderTask=page.render({canvasContext:target.getContext('2d'),viewport});await renderTask.promise;
   }
   if(closed||number!==renderNumber)return;current();
   box.style.width=width+'px';box.style.height=height+'px';box.style.setProperty('--ink-page-w',width+'px');canvas.width=target.width;canvas.height=target.height;canvas.getContext('2d').drawImage(target,0,0);
   el.querySelector('[data-ink-page]').textContent=pageNo+' / '+doc.numPages+'쪽';
   el.querySelector('[data-ink-prev]').disabled=pageNo<=1;el.querySelector('[data-ink-next]').disabled=pageNo>=doc.numPages;
   el.querySelector('[data-ink-first]').disabled=pageNo<=1;el.querySelector('[data-ink-last]').disabled=pageNo>=doc.numPages;
   fitMark();box.hidden=false;viewReady=true;ready=!!binding;stage.dataset.viewOnly=String(!ready);if(ready)rememberView();svg.dataset.tool=ready?tool:'pan';svg.dataset.penOnly=String(profiles.penOnly);svg.style.pointerEvents=ready&&!performance?'':'none';if(performance)showPerformanceControls();if(keepScroll)stage.scrollTo(previousScroll.left,previousScroll.top);else stage.scrollTo(0,0);
   paint();renderSpread(number,width,pixelScale);measures?.shown(pageNo);if(!binding)say('악보를 볼 수 있어요 · 필기를 확인하고 있어요.');else if(pending)say('필기 저장이 끝나지 않았어요. 다시 저장해 주세요.',true);else say(lastSaveMessage||'필기 준비됨 · 한 획씩 이 기기에 자동 저장');
   // Keep this page and pre-render both neighbours, so turning either way needs no new render.
   for(const key of [...prepared.keys()])if(Math.abs(key-pageNo)>1)prepared.delete(key);
   if(!cache)prepared.set(pageNo,{page:pageNo,width,zoom,pixelScale,doc,canvas:target});
   prepareTimer=setTimeout(async()=>{await prepareNext(pageNo+1,number);await prepareNext(pageNo-1,number);},0);
  }catch(e){if(!closed&&number===renderNumber&&e.name!=='RenderingCancelledException')say('악보를 열지 못했어요: '+e.message,true);}
  finally{if(number===renderNumber){busy=false;if(!closed)paint();}}
 }
 async function prepareNext(next,number){
  if(closed||number!==renderNumber||!doc||next<1||next>doc.numPages)return;
  const have=prepared.get(next);if(have&&have.doc===doc&&have.zoom===zoom)return;
  let task;
  try{
   const source=doc,page=await source.getPage(next);if(closed||number!==renderNumber||source!==doc)return;
   const natural=page.getViewport({scale:1}),width=Math.max(240,stage.clientWidth-16)*zoom,height=width*natural.height/natural.width;
   const pixelScale=Math.min(devicePixelRatio||1,2,Math.sqrt(4000000/(width*height))),viewport=page.getViewport({scale:width/natural.width*pixelScale});
   const nextCanvas=document.createElement('canvas');nextCanvas.width=Math.max(1,Math.floor(viewport.width));nextCanvas.height=Math.max(1,Math.floor(viewport.height));
   task=page.render({canvasContext:nextCanvas.getContext('2d'),viewport});prepareTask=task;await task.promise;
   if(!closed&&number===renderNumber&&source===doc)prepared.set(next,{page:next,width,zoom,pixelScale,doc:source,canvas:nextCanvas});
  }catch{}finally{if(prepareTask===task)prepareTask=null;}
 }
 /* 악보 표기. The marker in use is a preset (profiles.markers, kept on this device): its form says how it is placed —
  * one tap, a drag, or two taps — and Ink.markStroke lays the mark out. The mark is saved as one stroke carrying its own
  * look and `mark` (what it is), so changing or deleting the preset later leaves it as it is. A 직접 그리기 preset
  * (a symbol the user drew in the editor) leaves one stroke per stroke of the drawing, linked by `group`: one mark. A user preset with a
  * 기능 also gives the mark its `role` (시작점 · 반복 구간 · 건너뛰기, app/score-mark-model.js). */
 const markerNow=()=>profiles.markers.find(m=>m.id===markerId)||profiles.markers[0];
 /* 마디 선택 (a preset's 찍는 방식): a tap takes the measure under it, a drag every measure from where it began to
  * where it ended, and the mark is drawn over those measure boxes (app/score-mark-model.js pieces) — one record per
  * line of music, linked by `group`, each carrying the range (`measures`). It needs the score's conversion; without
  * one the preset is placed its form's own way. */
 const byMeasure=()=>Settings.markWay(markerNow())==='measure'&&!!measures?.ready?.();
 const MEASURE_NEED='마디 선택은 음표로 변환한 악보에서 쓸 수 있어요';
 function markMeasures(){
  if(!markerDrag||markerDrag.from===undefined)return;
  markerDrag.previews=measures.pieces(markerNow(),markerDrag.from,markerDrag.to).map((shape,i)=>({id:'mark-preview-'+i,...shape}));
  if(!markFrame)markFrame=requestAnimationFrame(()=>{markFrame=0;paint();});
 }
 function placeMeasures(from,to){
  const m=markerNow(),lo=Math.min(from,to),hi=Math.max(from,to),shapes=measures.pieces(m,lo,hi),count=measures.count();
  if(!shapes.length||!count){paint();return;}
  const group=shapes.length>1?VZ.uid():null,now=Date.now();
  const add=shapes.map(shape=>({version:1,id:VZ.uid(),...binding,page:pageNo,...shape,mark:m.id,...(!m.builtin&&m.role?{role:m.role}:{}),measures:[lo,hi,count],...(group?{group}:{}),createdAt:now}));
  apply({add,remove:[]});if(m.check&&!pending)markToPoint(add);
 }
 /** A drag shorter than 8px on screen is a tap: the mark then gets its standard length. */
 const markEnd=(start,end)=>Math.hypot((end[0]-start[0])*box.clientWidth,(end[1]-start[1])*box.clientHeight)<8?null:end;
 function markerCancel(){const shown=!!(markerDrag?.preview||markerDrag?.previews);markerDrag=null;if(shown&&!closed)paint();}
 function markPreview(){
  const m=markerNow();if(Settings.markInput(m.form)!=='drag'||!markerDrag?.end)return;
  const b=markEnd(markerDrag.start,markerDrag.end);
  markerDrag.preview=b?{id:'mark-preview',...Ink.markStroke(m,markerDrag.start,b,aspect)}:null;
  if(!markFrame)markFrame=requestAnimationFrame(()=>{markFrame=0;paint();});
 }
 function placeMarker(start,end){
  const m=markerNow(),input=Settings.markInput(m.form);
  if(input==='two'&&!markerStart){markerStart=start;paint();say('구간의 끝을 눌러 주세요.');return;}
  const first=input==='two'?markerStart:start,last=input==='two'?end:input==='drag'?markEnd(start,end):null;markerStart=null;
  const shapes=Ink.markShapes(m,first,last,aspect);if(!shapes.length)return;
  const group=shapes.length>1?VZ.uid():null,now=Date.now();
  const add=shapes.map(shape=>({version:1,id:VZ.uid(),...binding,page:pageNo,...shape,mark:m.id,...(!m.builtin&&m.role?{role:m.role}:{}),...(group?{group}:{}),createdAt:now}));
  apply({add,remove:[]});if(m.check&&!pending)markToPoint(add);
 }
 /** A small drawing of what a marker leaves, for the palette and the editor (viewBox 64×48, in thousandths of a page). */
 function markerSample(m){
  const at=(x,y)=>[x/1000,y/1000,.5],input=Settings.markInput(m.form);
  const sample=svgNode('svg',{viewBox:'0 0 64 48',class:'score-ink-marker-sample','aria-hidden':'true'});
  // A drawn symbol is shown as it was drawn, small enough for the sample whatever its 크기.
  if(m.form==='draw'){for(const shape of Ink.markStamp({...m,size:'s'},at(32,24),1))sample.append(strokeNode(shape,1));return sample;}
  // A 기호 too is shown at its usual size, whatever its 크기.
  const look=input==='tap'?Ink.markStroke({...m,size:undefined},at(32,24),null,1):m.form==='box'?Ink.markStroke(m,at(10,10),at(54,38),1):m.form==='bracket'?Ink.markStroke(m,at(12,24),at(52,24),1):Ink.markStroke(m,at(8,24),at(56,24),1);
  if(look.glyph)look.size=Math.min(look.size,.058/Math.max(1,[...look.glyph].length*.95));
  sample.append(strokeNode(look,1));return sample;
 }
 function syncMarkers(){
  const host=el.querySelector('[data-ink-marker-list]');host.replaceChildren();
  for(const m of profiles.markers){
   const b=document.createElement('button'),name=document.createElement('span');b.type='button';b.dataset.inkMarker=m.id;name.textContent=m.name;
   b.setAttribute('aria-pressed',String(!markerEditing&&tool==='marker'&&markerId===m.id));
   if(markerEditing){b.setAttribute('aria-label',m.name+' 편집');b.dataset.editing='';}
   b.append(markerSample(m),name);
   b.onclick=()=>markerEditing?markerSheet(m.id):pickMarker(m.id);host.append(b);
  }
  el.querySelector('[data-ink-marker-edit]').setAttribute('aria-pressed',String(markerEditing));
  el.querySelector('[data-ink-marker-hint]').hidden=!markerEditing;
  // Presets placed by 마디 선택 fall back to their own way on a score without measure boxes: the palette says so.
  el.querySelector('[data-ink-marker-measure-note]').hidden=!!measures?.ready?.()||!profiles.markers.some(m=>Settings.markWay(m)==='measure');
 }
 function markerPalette(open){
  const palette=el.querySelector('[data-ink-marker-palette]');palette.hidden=!open;if(!open)markerEditing=false;
  if(open)syncMarkers();
 }
 function pickMarker(id){
  memoEnd();finishStroke();selectionEnd(false);clearSelection();clearScoreRect();markerStart=null;markerDrag=null;resetGestures();
  markerId=id;tool='marker';svg.dataset.tool=tool;stage.dataset.notation='false';el.querySelector('[data-ink-notation]').setAttribute('aria-pressed','false');syncQuick();
  el.querySelectorAll('[data-ink-tool]').forEach(b=>b.setAttribute('aria-pressed','false'));
  el.querySelector('[data-ink-marker-mode]').setAttribute('aria-pressed','true');
  markerPalette(false);paint();
  const m=markerNow(),input=Settings.markInput(m.form),wants=Settings.markWay(m)==='measure';
  say(wants&&byMeasure()?m.name+': 마디를 누르거나, 여러 마디는 끌어서 골라 주세요.':
   (wants?MEASURE_NEED+'. ':'')+(input==='two'?m.name+': 구간의 시작과 끝을 차례로 눌러 주세요.':input==='drag'?m.name+': 표시할 곳을 따라 그어 주세요.':m.name+': 악보에서 표시할 위치를 눌러 주세요.'));
 }
 /** 표기 추가 / 표기 편집: a full-page form with a live preview. Nothing changes until 저장; closing with unsaved
  *  edits asks first (VZ.sheet). Saving changes the preset only — marks already on scores keep their look. */
 async function markerSheet(id){
  finishStroke();memoEnd();markerStart=null;markerCancel();
  if(pending){say('필기를 먼저 다시 저장해 주세요.',true);return;}
  const old=id?profiles.markers.find(m=>m.id===id):null;if(id&&!old)return;
  if(!old&&profiles.markers.filter(m=>!m.builtin).length>=Settings.MARK_USER_MAX){VZ.toast('직접 만든 표기는 '+Settings.MARK_USER_MAX+'개까지예요. 안 쓰는 표기를 먼저 지워 주세요.','error');return;}
  await outside();if(closed)return;
  const from=old||{name:'',color:Settings.MARK_COLORS[0][0],width:.006,type:'pen',form:'symbol',shape:'check',text:''};
  const esc=VZ.esc,known=Settings.MARK_COLORS.some(c=>c[0]===from.color),roleName=id=>Settings.MARK_ROLES.find(r=>r[0]===id)?.[1]||'없음';
  const choice=(name,value,label,checked,extra='')=>'<label><input type="radio" name="'+name+'" value="'+value+'"'+(checked?' checked':'')+(extra?' aria-label="'+esc(label)+'"':'')+'><span data-sample="'+name+':'+value+'">'+(extra?'':esc(label))+'</span></label>';
  const body='<form id="ink-marker-form" class="ink-marker-form">'+
   '<div class="ink-marker-preview"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 110" role="img" aria-label="표기 미리보기" data-marker-preview></svg><p data-marker-input></p></div>'+
   '<label class="field"><span>이름 <span class="req">*</span></span><input type="text" name="name" maxlength="'+Settings.MARK_NAME_MAX+'" required autocomplete="off" placeholder="예: 강세" value="'+esc(from.name)+'"></label>'+
   '<fieldset class="ink-marker-set"><legend>남기는 형태</legend><div class="ink-marker-choices">'+Settings.MARK_FORMS.map(f=>choice('form',f[0],f[1],f[0]===from.form)).join('')+'</div></fieldset>'+
   '<fieldset class="ink-marker-set" data-marker-shapes><legend>기호</legend><div class="ink-marker-choices ink-marker-shapes">'+Settings.MARK_SHAPES.map(f=>choice('shape',f[0],f[1],f[0]===(from.shape||'check'),f[0]==='text'?'':'icon')).join('')+'</div>'+
   '<label class="field" data-marker-text hidden><span>기호로 쓸 글자 <small>1~'+Settings.MARK_TEXT_MAX+'자</small></span><input type="text" name="text" maxlength="'+Settings.MARK_TEXT_MAX*2+'" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="예: mf" value="'+esc(from.text||'')+'"></label></fieldset>'+
   // 직접 그리기: a pad to draw the symbol on (finger or pencil; the light lines are a staff, as a size guide).
   '<fieldset class="ink-marker-set" data-marker-draw hidden><legend>직접 그리기</legend>'+
    '<div class="ink-marker-pad" data-marker-pad role="img" aria-label="표기를 그리는 곳"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" aria-hidden="true"></svg></div>'+
    '<div class="ink-marker-pad-tools"><button type="button" data-marker-pad-undo aria-label="한 획 되돌리기"><i class="ph ph-arrow-counter-clockwise" aria-hidden="true"></i>되돌리기</button><button type="button" data-marker-pad-clear><i class="ph ph-trash" aria-hidden="true"></i>모두 지우기</button></div>'+
    '<p class="ink-marker-role-note" data-marker-pad-note role="status"></p><input type="hidden" name="art" value=""></fieldset>'+
   // 크기 of a 기호 or a drawing: 100% is the usual size (보통).
   '<label class="score-ink-slider ink-marker-size" data-marker-size hidden>크기 <output data-marker-size-label></output><input type="range" name="size" aria-label="표기 크기" min="'+Ink.MARK_SIZE_MIN*100+'" max="'+Ink.MARK_SIZE_MAX*100+'" step="10" value="'+Math.round(Ink.markSize(from)*100)+'"></label>'+
   '<fieldset class="ink-marker-set"><legend>필기구</legend><div class="ink-marker-choices ink-marker-types"><label><input type="radio" name="type" value="pen"'+(from.type==='pen'?' checked':'')+'><span><i class="ph ph-pen" aria-hidden="true"></i>펜<small>또렷하게</small></span></label><label><input type="radio" name="type" value="highlighter"'+(from.type==='highlighter'?' checked':'')+'><span><i class="ph ph-highlighter" aria-hidden="true"></i>형광펜<small>비치게</small></span></label></div></fieldset>'+
   '<fieldset class="ink-marker-set"><legend>색</legend><div class="ink-marker-colors">'+Settings.MARK_COLORS.map(c=>'<label style="--sample-color:'+c[0]+'"><input type="radio" name="color" value="'+c[0]+'" aria-label="'+esc(c[1])+'"'+(c[0]===from.color?' checked':'')+'><span></span></label>').join('')+
   '<label class="ink-marker-custom"><input type="radio" name="color" value="custom" tabindex="-1" aria-hidden="true"'+(known?'':' checked')+'><input type="color" name="custom" aria-label="다른 색 고르기" value="'+esc(from.color)+'"></label></div></fieldset>'+
   '<label class="score-ink-slider ink-marker-width">굵기 <output data-marker-width-label></output><input type="range" name="width" aria-label="표기 굵기" min="1" max="60" step="1" value="'+Math.round(from.width*1000)+'"></label>'+
   // 투명도: as in 색상·굵기·투명도 (0% = 또렷하게); the preview above shows it. A pen starts at 0%.
   '<label class="score-ink-slider ink-marker-opacity">투명도 <output data-marker-opacity-label></output><input type="range" name="opacity" aria-label="표기 투명도" min="0" max="95" step="1" value="'+Math.round((1-Settings.markerOpacity(from))*100)+'"></label>'+
   // 찍는 방식: the form's own way, or 마디 선택 — for the forms that mark a stretch.
   '<fieldset class="ink-marker-set" data-marker-pick hidden><legend>찍는 방식</legend><div class="ink-marker-choices ink-marker-types">'+
    '<label><input type="radio" name="pick" value=""'+(from.pick==='measure'?'':' checked')+'><span><b data-marker-own></b><small>손으로 자리를 정해요</small></span></label>'+
    '<label><input type="radio" name="pick" value="measure"'+(from.pick==='measure'?' checked':'')+'><span><b>마디 선택</b><small>마디를 누르거나 끌어요</small></span></label></div>'+
    '<p class="ink-marker-role-note" data-marker-pick-note></p></fieldset>'+
   // 기능: what the marks do once the score is matched with an MR. Chosen for a user preset, fixed for a built-in one.
   (old?.builtin?'<div class="ink-marker-role-fixed" data-marker-role-fixed><span>기능</span><strong>'+esc(roleName(Settings.markerRole(old)))+'</strong><small>기본 표기의 기능은 바꿀 수 없어요.</small></div>'
    :'<fieldset class="ink-marker-set" data-marker-role><legend>기능 <small>선택</small></legend><div class="ink-marker-choices ink-marker-roles">'+Settings.MARK_ROLES.map(r=>'<label><input type="radio" name="role" value="'+r[0]+'"'+(r[0]===(from.role||'')?' checked':'')+'><span>'+esc(r[1])+(r[0]?'':'<small>기본</small>')+'</span></label>').join('')+'</div>'+
     '<p class="ink-marker-role-note" data-marker-role-note></p></fieldset>')+
   // 부르면서 체크에 넣기: a mark placed with this preset is also a 레슨 지적 at once (off unless turned on).
   '<label class="ink-marker-check" data-marker-check><input type="checkbox" name="check"'+(from.check?' checked':'')+'><span><b>부르면서 보기에 넣기</b><small>이 표기를 찍으면 그 마디의 레슨 디렉션으로 바로 넣어요. 표기를 지워도 디렉션은 남아요.</small></span></label>'+
   '<p class="ink-marker-note">저장한 뒤에 찍는 표기부터 바뀌어요. 악보에 이미 찍은 표기는 그대로예요.</p>'+
   (old?.builtin?'<button type="button" class="btn ghost block" data-marker-reset'+(old.changed?'':' disabled')+'>기본값으로 되돌리기</button>':old?'<button type="button" class="btn danger block" data-marker-delete>이 표기 삭제</button>':'')+
   '<p class="ink-marker-error" role="alert" data-marker-error></p></form>';
  VZ.sheet({title:old?'표기 편집':'표기 추가',label:'악보 표기 편집',body,foot:'<button type="submit" form="ink-marker-form" class="btn block">저장</button>',onMount:(node,close)=>{
   node.classList.add('ink-marker-sheet');
   const form=node.querySelector('form'),error=node.querySelector('[data-marker-error]');
   // The error line sits at the end of a long form, below the fold on a phone or iPad: it is scrolled into view, or a
   // 저장 that failed (a name or drawing to fix, the storage full) looked as if nothing happened.
   const fail=text=>{error.textContent=text;error.scrollIntoView?.({block:'nearest'});};
   // The drawing in hand, in the pad's own units (0–1000 each way): one list of points per stroke.
   const pad=node.querySelector('[data-marker-pad]'),padSvg=pad.querySelector('svg'),padNote=node.querySelector('[data-marker-pad-note]');
   let padLines=Ink.validArt(from.art)?Ink.artLines(from.art,500,500,from.art.a<=1?560:560/from.art.a):[],padActive=null,padSaid='';
   form.elements.art.value=JSON.stringify(Ink.artFrom(padLines));
   const read=()=>{const f=form.elements,shape=f.shape.value;return {name:f.name.value,color:f.color.value==='custom'?f.custom.value:f.color.value,width:Number(f.width.value)/1000,type:f.type.value,opacity:Math.round(100-Number(f.opacity.value))/100,form:f.form.value,...(f.form.value==='symbol'?{shape,...(shape==='text'?{text:f.text.value.trim()}:{})}:{}),...(f.role?{role:f.role.value}:{}),pick:Settings.MARK_PICK_FORMS.includes(f.form.value)?f.pick.value:'',
    ...(f.form.value==='draw'?{art:Ink.artFrom(padLines)}:{}),...(['symbol','draw'].includes(f.form.value)?{size:Number(f.size.value)/100}:{})};};
   const paintPad=color=>{
    padSvg.replaceChildren(...[380,440,500,560,620].map(y=>svgNode('line',{x1:60,x2:940,y1:y,y2:y,stroke:'#e4e0ee','stroke-width':3})));
    for(const line of padLines)padSvg.append(svgNode('path',{'data-pad-stroke':'',d:line.map((p,i)=>(i?'L':'M')+p[0].toFixed(1)+' '+p[1].toFixed(1)).join(' ')+(line.length===1?' l0.01 0':''),fill:'none',stroke:color,'stroke-width':16,'stroke-linecap':'round','stroke-linejoin':'round'}));
    node.querySelector('[data-marker-pad-undo]').disabled=node.querySelector('[data-marker-pad-clear]').disabled=!padLines.length;
    padNote.textContent=padSaid||(padLines.length?'획 '+padLines.length+'개 · '+Ink.ART_STROKES+'개까지 그릴 수 있어요.':'손가락이나 펜슬로 표기를 그려 주세요. 옅은 줄은 오선이에요.');
   };
   /** The drawing changed: the form knows (its unsaved-changes question, the previews). */
   const padChanged=(said='')=>{padSaid=said;form.elements.art.value=JSON.stringify(Ink.artFrom(padLines));form.dispatchEvent(new Event('change',{bubbles:true}));};
   const padPoint=e=>{const r=padSvg.getBoundingClientRect();return [Math.max(0,Math.min(1000,(e.clientX-r.left)/r.width*1000)),Math.max(0,Math.min(1000,(e.clientY-r.top)/r.height*1000))];};
   pad.addEventListener('pointerdown',e=>{
    if(e.button>0||padActive)return; // one stroke at a time: a second finger is not a stroke
    e.preventDefault();error.textContent='';
    if(padLines.length>=Ink.ART_STROKES){padSaid='획은 '+Ink.ART_STROKES+'개까지예요. 되돌리거나 지운 뒤에 그려 주세요.';paintPad(read().color);return;}
    padActive={id:e.pointerId,line:[padPoint(e)]};padLines.push(padActive.line);padSaid='';
    try{pad.setPointerCapture(e.pointerId);}catch{}paintPad(read().color);
   });
   pad.addEventListener('pointermove',e=>{
    if(padActive?.id!==e.pointerId)return;e.preventDefault();
    for(const item of e.getCoalescedEvents?.().length?e.getCoalescedEvents():[e]){const p=padPoint(item),last=padActive.line.at(-1);if(Math.hypot(p[0]-last[0],p[1]-last[1])>=4&&padActive.line.length<4000)padActive.line.push(p);}
    paintPad(read().color);
   });
   for(const type of ['pointerup','pointercancel'])pad.addEventListener(type,e=>{if(padActive?.id!==e.pointerId)return;padActive=null;padChanged();});
   node.querySelector('[data-marker-pad-undo]').onclick=()=>{if(padActive||!padLines.length)return;padLines.pop();padChanged();};
   node.querySelector('[data-marker-pad-clear]').onclick=()=>{if(padActive||!padLines.length)return;padLines=[];padChanged();};
   const draw=()=>{
    const look=read(),input=Settings.markInput(look.form),at=(x,y)=>[x/1000,y/1000,.5],preview=node.querySelector('[data-marker-preview]');
    node.querySelector('[data-marker-shapes]').hidden=look.form!=='symbol';node.querySelector('[data-marker-text]').hidden=look.shape!=='text';
    node.querySelector('[data-marker-draw]').hidden=look.form!=='draw';node.querySelector('[data-marker-size]').hidden=!['symbol','draw'].includes(look.form);
    node.querySelector('[data-marker-size-label]').textContent=form.elements.size.value+'%';
    const art=Ink.artFrom(padLines);paintPad(look.color);
    node.querySelector('[data-marker-width-label]').textContent=String(Math.round(look.width*1000));
    node.querySelector('[data-marker-opacity-label]').textContent=form.elements.opacity.value+'%';
    const own=Settings.MARK_INPUTS[input],way=Settings.markWay(look);
    node.querySelector('[data-marker-input]').textContent='찍는 방식 · '+Settings.MARK_INPUTS[way];
    node.querySelector('[data-marker-pick]').hidden=!Settings.MARK_PICK_FORMS.includes(look.form);node.querySelector('[data-marker-own]').textContent=own;
    node.querySelector('[data-marker-pick-note]').textContent=way==='measure'?'표기가 고른 마디에 딱 맞게 그려져요. 음표로 변환하지 않은 악보에서는 ‘'+own+'’로 찍어요.':'마디 선택은 음표로 변환한 악보에서 쓸 수 있어요.';
    const roleNote=node.querySelector('[data-marker-role-note]');
    if(roleNote)roleNote.textContent=Settings.MARK_ROLES.find(r=>r[0]===(look.role||''))[2]+(look.role?' 마디와 MR을 맞춘 악보에서 써요.':'');
    preview.replaceChildren(...[35,45,55,65,75].map(y=>svgNode('line',{x1:16,x2:284,y1:y,y2:y,stroke:'#d0d5dd','stroke-width':1})));
    const shown={...look,text:look.text||'가'};
    // A drawn symbol: as it will be stamped — its real size against the staff, in its colour, pen and 굵기.
    if(look.form==='draw'){for(const shape of Ink.markStamp(shown,at(150,55),1))preview.append(strokeNode(shape,1));}
    else preview.append(strokeNode(input==='tap'?Ink.markStroke(shown,at(150,55),null,1):look.form==='box'?Ink.markStroke(shown,at(70,24),at(230,86),1):look.form==='bracket'?Ink.markStroke(shown,at(70,55),at(230,55),1):Ink.markStroke(shown,at(60,look.form==='cover'?55:88),at(240,look.form==='cover'?55:88),1),1));
    // The form and symbol choices are drawn in the colour chosen so far, with a plain line so the shape stays clear
    // (the preview above shows the real width and pen type).
    const plain={...shown,width:.005,type:'pen',opacity:undefined,size:undefined};
    for(const span of node.querySelectorAll('[data-sample]')){
     const [name,value]=span.dataset.sample.split(':');if(name==='shape'&&value==='text'){span.textContent='글자';continue;}
     if(value==='draw'){
      // 직접 그리기: the drawing so far, or a pencil until there is one.
      const icon=document.createElement('i');icon.className='ph ph-scribble-loop';icon.setAttribute('aria-hidden','true');
      span.replaceChildren(art?markerSample({...plain,form:'draw',art}):icon,document.createTextNode('직접 그리기'));continue;
     }
     const sample=markerSample(name==='shape'?{...plain,form:'symbol',shape:value}:value==='cover'?{...plain,form:value,width:.04,type:'highlighter'}:{...plain,form:value,shape:look.shape||'check'});
     if(name==='form')span.replaceChildren(sample,document.createTextNode(Settings.MARK_FORMS.find(f=>f[0]===value)[1]));else span.replaceChildren(sample);
    }
   };
   form.addEventListener('input',()=>{error.textContent='';draw();});form.addEventListener('change',draw);
   form.elements.custom.addEventListener('input',()=>{form.querySelector('[name=color][value=custom]').checked=true;draw();});
   form.elements.custom.addEventListener('click',()=>{form.querySelector('[name=color][value=custom]').checked=true;draw();});
   // 구간 덮기 is a see-through band, the other forms a thin line: going to or from it sets the usual pen type and width.
   // 투명도 not moved yet follows the pen type: what a pen or a highlighter mark has by default.
   let formNow=from.form,opacityMoved=Settings.markerOpacity(from)!==Settings.markerOpacity({type:from.type});
   const typeOpacity=()=>{if(!opacityMoved)form.elements.opacity.value=String(Math.round((1-Settings.markerOpacity({type:form.elements.type.value}))*100));};
   form.elements.opacity.addEventListener('input',()=>{opacityMoved=true;});
   form.querySelectorAll('[name=type]').forEach(radio=>radio.addEventListener('change',()=>{typeOpacity();draw();}));
   form.querySelectorAll('[name=form]').forEach(radio=>radio.addEventListener('change',()=>{
    const cover=radio.value==='cover',was=formNow==='cover';formNow=radio.value;if(cover===was)return;
    form.querySelector('[name=type][value='+(cover?'highlighter':'pen')+']').checked=true;form.elements.width.value=cover?'40':'6';typeOpacity();draw();
   }));
   draw();
   form.onsubmit=event=>{
    event.preventDefault();
    let look;try{look=Settings.marker(read());}catch(e){fail(e.message);return;}
    try{current();const next=old?.id||'m-'+VZ.uid();profiles=prefs.write('marker',{id:next,...look,...(form.elements.role?{role:look.role||''}:{}),pick:look.pick||'',check:form.elements.check.checked});close();markerEditing=false;if(old)syncMarkers();else pickMarker(next);VZ.toast(old?'표기를 저장했어요.':'표기를 추가했어요.');}
    catch(e){fail('표기를 저장하지 못했어요: '+e.message);}
   };
   node.querySelector('[data-marker-reset]')?.addEventListener('click',async()=>{
    if(!await VZ.confirm('기본값으로 되돌리기','‘'+old.name+'’ 표기를 처음 모양으로 되돌릴까요? 악보에 이미 찍은 표기는 그대로예요.',{ok:'되돌리기'}))return;
    try{current();profiles=prefs.write('marker',{id:old.id},{reset:true});close();markerEditing=false;syncMarkers();VZ.toast('처음 모양으로 되돌렸어요.');}catch(e){fail('되돌리지 못했어요: '+e.message);}
   });
   node.querySelector('[data-marker-delete]')?.addEventListener('click',async()=>{
    if(!await VZ.confirm('표기 삭제','‘'+old.name+'’ 표기를 지울까요? 악보에 이미 찍은 표기는 그대로 남아요.',{ok:'삭제',danger:true}))return;
    try{current();profiles=prefs.write('marker',{id:old.id},{remove:true});if(markerId===old.id){markerId=profiles.markers[0].id;markerStart=null;}close();markerEditing=false;syncMarkers();paint();VZ.toast('표기를 지웠어요.');}catch(e){fail('지우지 못했어요: '+e.message);}
   });
  }});
 }
 /* 목표로 넣기: the lines of a 글자 memo become goals of this score's song, through the same code a goal made by hand
  * uses — 오늘의 목표 (VzipStudentHomeModel.savePlan, a personal goal for today) or 숙제 (VZ.addTask, period from today
  * to the usual due day). Nothing is saved before 넣기; a line that is already there for this song is not added again. */
 async function memoGoals(){
  if(busy||exportBusy||pending||!memoEditEnd())return;
  const row=memoRow();if(!row||row.mode!=='text')return;
  const lines=Ink.noteGoalLines(row.text),Home=window.VzipStudentHomeModel,LIMIT=500;
  if(!lines.length){VZ.toast('목표로 넣을 내용이 없어요. 메모에 한 줄 이상 적어 주세요.','error');return;}
  if(!Home||!VZ.addTask||!VZ.song(songId)){VZ.toast('목표를 넣을 곡을 찾지 못했어요.','error');return;}
  await outside();if(closed)return;
  const esc=VZ.esc,same=t=>String(t||'').trim().replace(/\s+/g,' '),today=VZ.today(),due=VZ.taskDefaultDue(),md=d=>{const [,m,day]=d.split('-');return Number(m)+'/'+Number(day);};
  const exists={
   today:line=>Home.build(VZ.db,{today}).goals.some(g=>same(g.title)===line&&(!g.songId||g.songId===songId)),
   homework:line=>(VZ.db.assignments||[]).some(t=>t.status!=='done'&&same(t.title)===line&&VZ.taskSongId(t)===songId)
  };
  const help={today:'오늘의 목표에 개인 목표로 들어가요.',homework:'이 곡의 디렉션으로 들어가요. 기간은 오늘부터 '+md(due)+'까지예요.'};
  const body='<form id="ink-goal-form"><p class="vz-plan-intro">메모 한 줄이 목표 하나가 돼요. 넣을 줄을 골라 주세요.</p>'+
   '<fieldset class="vz-plan-section ink-goal-target"><legend>넣을 곳</legend><div class="ink-marker-choices ink-marker-types"><label><input type="radio" name="target" value="today"'+(profiles.goalTarget==='homework'?'':' checked')+'><span>오늘의 목표</span></label><label><input type="radio" name="target" value="homework"'+(profiles.goalTarget==='homework'?' checked':'')+'><span>디렉션</span></label></div>'+
   '<p class="vz-plan-help" data-goal-help></p></fieldset>'+
   '<fieldset class="vz-plan-section"><legend>'+esc(VZ.songTitle?.(songId)||'이 곡')+' <span data-goal-count></span></legend><div class="vz-plan-options">'+lines.map((line,i)=>'<label class="vz-plan-option"><input type="checkbox" name="line" value="'+i+'" checked><span class="vz-plan-check" aria-hidden="true"></span><span class="vz-plan-title">'+esc(line)+'</span><small class="vz-plan-source" data-goal-state hidden></small></label>').join('')+'</div></fieldset>'+
   '<p class="ink-marker-error" role="alert" data-goal-error></p></form>';
  VZ.sheet({title:'목표로 넣기',label:'메모를 목표로 넣기',body,foot:'<button type="submit" form="ink-goal-form" class="btn block" data-goal-save>넣기</button>',onMount:(node,close)=>{
   node.classList.add('vz-plan-sheet','ink-goal-sheet');
   const form=node.querySelector('form'),boxes=[...form.querySelectorAll('[name=line]')],error=node.querySelector('[data-goal-error]'),save=node.parentNode.querySelector('[data-goal-save]'),wanted=new Set(lines.map((_,i)=>i));
   const sync=()=>{
    const target=form.elements.target.value;node.querySelector('[data-goal-help]').textContent=help[target];
    boxes.forEach((box,i)=>{
     const there=exists[target](lines[i]),long=lines[i].length>LIMIT,state=box.parentNode.querySelector('[data-goal-state]');
     box.disabled=there||long;box.checked=!box.disabled&&wanted.has(i);box.parentNode.classList.toggle('is-kept',box.disabled);
     state.hidden=!box.disabled;state.textContent=there?'이미 있어요':long?LIMIT+'자까지 넣을 수 있어요':'';
    });
    const count=boxes.filter(b=>b.checked).length;node.querySelector('[data-goal-count]').textContent=count+'개 선택';
    save.textContent=count?'목표 '+count+'개 넣기':'넣기';save.disabled=!count;
   };
   form.addEventListener('change',event=>{error.textContent='';if(event.target.name==='line'){const i=Number(event.target.value);if(event.target.checked)wanted.add(i);else wanted.delete(i);}sync();});
   sync();
   form.onsubmit=event=>{
    event.preventDefault();
    const target=form.elements.target.value,picked=lines.filter((_,i)=>boxes[i].checked&&!boxes[i].disabled);
    if(!picked.length){error.textContent='넣을 줄을 하나 이상 골라 주세요.';return;}
    let ok=false;
    try{
     current();if(!VZ.song(songId))throw Error('곡을 찾지 못했어요.');
     if(target==='today'){
      const goals=[...Home.build(VZ.db,{today}).goals.map(g=>({...g})),...picked.map(title=>({id:VZ.uid(),title,source:'personal',sourceId:'',songId,completed:false}))];
      Home.savePlan({...VZ.db},{date:today,goals}); // checked on a copy first: VZ.change would hide what is wrong
      ok=VZ.change(db=>{Home.savePlan(db,{date:today,goals});},{silent:true});
     }else ok=VZ.change(db=>{for(const title of picked)VZ.addTask(db,{title,songId,startDate:today,dueDate:due});},{silent:true});
    }catch(e){error.textContent=e.message;return;}
    if(!ok){error.textContent='목표를 넣지 못했어요. 다시 시도해 주세요.';return;}
    try{profiles=prefs.write('goal',{target});}catch{}
    close();VZ.softRender?.();VZ.toast((target==='today'?'오늘의 목표에 ':'디렉션에 ')+picked.length+'개를 넣었어요.');
   };
  }});
 }
 function closeThumbnails(){
  const panel=el?.querySelector('[data-ink-thumbnails]');if(!panel)return;
  panel.hidden=true;el.querySelector('[data-ink-page]').setAttribute('aria-expanded','false');
  ++thumbGeneration;thumbObserver?.disconnect();thumbObserver=null;
  for(const task of thumbTasks)task.cancel();thumbTasks.clear();
 }
 function showThumbnails(){
  if(!doc||!viewReady)return;
  const panel=el.querySelector('[data-ink-thumbnails]');panel.hidden=false;
  el.querySelector('[data-ink-page]').setAttribute('aria-expanded','true');
  thumbBatch=Math.floor((pageNo-1)/24);
  drawThumbnailBatch();
 }
 function drawThumbnailBatch(){
  const grid=el.querySelector('[data-ink-thumb-grid]'),generation=++thumbGeneration;
  thumbObserver?.disconnect();for(const task of thumbTasks)task.cancel();thumbTasks.clear();
  const start=thumbBatch*24+1,end=Math.min(doc.numPages,start+23);
  grid.replaceChildren();el.querySelector('[data-ink-thumb-range]').textContent=start+'–'+end+' / '+doc.numPages+'쪽';
  el.querySelector('[data-ink-thumb-prev]').disabled=thumbBatch===0;
  el.querySelector('[data-ink-thumb-next]').disabled=end>=doc.numPages;
  const render=async button=>{
   let task;
   try{
    const n=Number(button.dataset.inkThumbPage),page=await doc.getPage(n);
    if(closed||generation!==thumbGeneration||!button.isConnected)return;
    const natural=page.getViewport({scale:1}),viewport=page.getViewport({scale:84/natural.width});
    const canvas=button.querySelector('canvas');canvas.width=Math.round(viewport.width);canvas.height=Math.round(viewport.height);
    task=page.render({canvasContext:canvas.getContext('2d'),viewport});thumbTasks.add(task);await task.promise;
   }catch(e){if(e.name!=='RenderingCancelledException')button.dataset.error='true';}
   finally{if(task)thumbTasks.delete(task);}
  };
  if(window.IntersectionObserver)thumbObserver=new IntersectionObserver(entries=>{
   for(const entry of entries)if(entry.isIntersecting){thumbObserver.unobserve(entry.target);render(entry.target);}
  },{root:grid,rootMargin:'60px'});
  for(let n=start;n<=end;n++){
   const item=document.createElement('button');item.type='button';item.dataset.inkThumbPage=n;item.className='score-ink-thumb';item.setAttribute('aria-label',n+'쪽으로 이동');
   if(n===pageNo)item.setAttribute('aria-current','page');
   const canvas=document.createElement('canvas'),label=document.createElement('span');label.textContent=n+'쪽';item.append(canvas,label);
   item.onclick=()=>{pageNo=n;closeThumbnails();renderPage();};
   grid.append(item);if(thumbObserver)thumbObserver.observe(item);else if(n<start+8)render(item);
  }
 }
 function openOtherScores(){
  const picker=el.querySelector('[data-ink-score-picker]');if(!picker.hidden){picker.hidden=true;return;}
  const songs=VZ.db.songs||[],currentSong=VZ.song(songId),lastPractice=new Map();
  for(const practice of VZ.db.practices||[]){
   if(!practice.songId||!/^\d{4}-\d{2}-\d{2}$/.test(practice.date||''))continue;
   const stamp=practice.date+'|'+String(Number(practice.created)||0).padStart(15,'0');
   if(stamp>(lastPractice.get(practice.songId)||''))lastPractice.set(practice.songId,stamp);
  }
  const sameShow=new Set([songId]);
  const showName=(currentSong?.show||'').trim().toLocaleLowerCase();
  for(const song of songs)if(showName&&song.show?.trim().toLocaleLowerCase()===showName)sameShow.add(song.id);
  for(const show of VZ.db.performances||[]){
   if(show.ownerId!==owner||!(show.songLinks||[]).some(link=>link.songId===songId))continue;
   for(const link of show.songLinks||[])if(link.songId)sameShow.add(link.songId);
  }
  const scores=songs.flatMap(song=>(song.scores||[]).filter(item=>!item.deleted&&item.id!==scoreId&&item.r2Key?.startsWith('u/'+owner+'/'+item.id+'/')).map(item=>({song,item})));
  const mostRecent=[...scores].filter(x=>lastPractice.has(x.song.id)).sort((a,b)=>lastPractice.get(b.song.id).localeCompare(lastPractice.get(a.song.id)))[0]?.song.id;
  scores.sort((a,b)=>{
   const rank=x=>x.song.id===mostRecent?0:x.song.id===songId?1:sameShow.has(x.song.id)?2:3;
   return rank(a)-rank(b)||(lastPractice.get(b.song.id)||'').localeCompare(lastPractice.get(a.song.id)||'')||String(a.song.title||'').localeCompare(String(b.song.title||''),'ko')||String(a.item.title||'').localeCompare(String(b.item.title||''),'ko');
  });
  picker.replaceChildren();
  if(!scores.length){const empty=document.createElement('p');empty.textContent='열 수 있는 다른 PDF 악보가 없어요.';picker.append(empty);}
  for(const {song,item} of scores){
   const button=document.createElement('button');button.type='button';
   const title=document.createElement('strong');title.textContent=song.title||'제목 없는 곡';
   const detail=document.createElement('span');detail.textContent=[item.title||item.fileName||'PDF 악보',song.show||''].filter(Boolean).join(' · ');
   const heading=document.createElement('span');heading.className='score-ink-score-heading';heading.append(title);
   const badge=song.id===mostRecent?'최근 연습':sameShow.has(song.id)?'같은 공연':'';
   if(badge){const tag=document.createElement('small');tag.textContent=badge;heading.append(tag);}
   button.append(heading,detail);
   button.onclick=()=>{finishStroke();memoEditEnd();if(pending){say('필기를 먼저 다시 저장해 주세요. 저장되지 않은 획은 이 화면에 남아 있어요.',true);return;}
    try{current();sheet.close();requestAnimationFrame(()=>VZ.openScoreInk(song.id,item.id));}catch(e){say(e.message,true);}
   };
   picker.append(button);
  }
  picker.hidden=false;
 }
 function closeEditor(){
  selectionEnd();finishStroke();memoEditEnd();if(pending){say('필기를 먼저 다시 저장해 주세요. 저장되지 않은 획은 이 화면에 남아 있어요.',true);return;}
  sheet.close();VZ.toast('필기 화면을 닫았어요.');
 }
 function changed(){
  if(closed)return;
  // 악보 표기 presets follow the account: one changed on another device shows once the sync brings it.
  try{current();profiles=prefs.read();if(!el.querySelector('[data-ink-marker-palette]').hidden)syncMarkers();}catch{}
  try{current();store.restore();if(selection&&!selectionFresh()){clearSelection();say('선택한 필기가 다른 곳에서 바뀌었어요. 다시 선택해 주세요.',true);}if(memo?.id&&!memo.drag&&!memoEdit&&!memoRow())memoClear();if(exportUrl&&exportSignature(store.list(binding))!==exportStamp)invalidateExport();paint();}catch{sheet.close();}
 }
 function cleanup(){
  audioBar?.destroy()?.catch?.(()=>{});audioBar=null;measures?.destroy();measures=null;
  closed=true;memoEdit=null;clearTimeout(fingerHold?.timer);fingerHold=null;if(holdLift){window.removeEventListener('pointerup',holdLift);window.removeEventListener('pointercancel',holdLift);}if(holdClick)document.removeEventListener('click',holdClick,true);visionController?.abort();clearTimeout(performanceTimer);clearTimeout(prepareTimer);prepareTask?.cancel();prepared.clear();closeThumbnails();clearSelection();invalidateExport();document.removeEventListener('fullscreenchange',nativeFullscreenChanged);if(document.fullscreenElement===el)document.exitFullscreen?.().catch(()=>{});controller.abort();resizeObserver?.disconnect();clearTimeout(resizeTimer);cancelAnimationFrame(frame);resetGestures();renderTask?.cancel();loadingTask?.destroy()?.catch?.(()=>{});doc?.destroy()?.catch?.(()=>{});
  if(canvas){canvas.width=0;canvas.height=0;}cleanupHook();window.removeEventListener('vzip:auth-changed',changed);window.removeEventListener('vzip:data-changed',changed);
  lightWatch?.disconnect();lightWatch=null;
  if(VZ.scoreInkBeforeOutside===outside)delete VZ.scoreInkBeforeOutside;
  window.removeEventListener('beforeunload',unload);document.removeEventListener('visibilitychange',hidden);document.removeEventListener('paste',pasteEvent);window.removeEventListener('online',uploadPictures);
  for(const p of pictures.values())if(p.url)URL.revokeObjectURL(p.url);pictures.clear();pictureNodes.clear();VZ.setGuard(null);
 }
 let lightWatch=null;
 function lightTheme(){
  if(!document.body.classList.contains('vz-record-mode'))return;
  const mark=()=>{for(const back of document.querySelectorAll('body>.sheet-back:not([data-vz-theme])'))back.dataset.vzTheme='student';};
  mark();lightWatch=new MutationObserver(mark);lightWatch.observe(document.body,{childList:true});
 }
 function unload(event){selectionEnd();finishStroke();memoEditEnd();if(pending){event.preventDefault();event.returnValue='';}}
 function hidden(){if(document.visibilityState==='hidden'){selectionEnd();finishStroke();memoEditEnd();}}
 sheet=VZ.sheet({title:VZ.songTitle?.(songId)||score.title||score.fileName||'악보',label:'악보 개인 필기',body,foot:'<button type="button" class="btn block" data-ink-done>완료</button>',onClose:cleanup,onMount:(node)=>{
  el=node;el.classList.add('score-ink-sheet');
  // 라이트화면 (owner, 2026-12-03: "악보보기 한다고 하면 라이트화면쓰자"): opened from the dark recorder (body.vz-record-mode,
  // 악보 보며 녹음), the viewer and the sheets it opens take the app's light student theme, as everywhere else.
  lightTheme();
  // The recording bar asks the microphone outside the browser's fullscreen (app/score-audio.js micFront).
  VZ.scoreInkBeforeOutside=outside;
  // Quick samples sit below the whole toolbar, independent of fullscreen toolbar layout.
  const toolbar=el.querySelector('.score-ink-bar');
  toolbar.after(el.querySelector('[data-ink-quick]'),el.querySelector('[data-ink-write-modes]'),el.querySelector('[data-ink-full-actions]'),el.querySelector('[data-ink-vision-tools]'));
  // 선택 영역 설명 보기 floats at the top of the score (a zero-height sticky row inside the stage): as a row above the
  // score it appeared after a box selection and vanished on the next touch, shifting the page 50px mid-drag.
  el.querySelector('[data-ink-stage]').prepend(el.querySelector('[data-ink-explain-action]'));
  el.querySelectorAll('.score-ink-actions>button').forEach(button=>{const label=document.createElement('span');label.className='score-ink-menu-label';label.textContent=button.getAttribute('aria-label')||'';button.append(label);});
  svg=el.querySelector('[data-ink-svg]');canvas=el.querySelector('[data-ink-pdf]');box=el.querySelector('[data-ink-box]');stage=el.querySelector('[data-ink-stage]');status=el.querySelector('[data-ink-status]');done=el.querySelector('[data-ink-done]');
  // MR 재생 · 녹음 · MR+녹음 under the score page (app/score-audio.js).
  try{audioBar=window.VzipScoreAudio?.mount(stage,{songId,scoreTitle:score.title||score.fileName||''})||null;}catch{audioBar=null;}
  compactLayout();
  // 마디 위치 보기 · 표시한 마디 (app/score-measures.js): read from the score's conversion, nothing is saved.
  // 마디와 MR 맞추기 (app/score-sync.js) rides on it: the audio bar, whether the user is writing right now (a stroke,
  // a memo or a selection in hand, or handwriting saved in the last 3 s), whether a held pointer is free (it cannot
  // draw: 이동, or a finger with 펜만 필기), and a page drawn into another canvas.
  try{measures=window.VzipScoreMeasuresUI?.mount({el,box,canvas,stage,score,songId,owner,storage:viewStorage,audio:()=>audioBar,
   writing:()=>!!(active||writeBox||writeTimer||memoEdit||memo?.drag||selection?.drag||markerDrag||visionDrag||touchEraser||pending)||Date.now()-inkAt<3000,
   canHold:event=>ready&&!busy&&!performance&&!exportBusy&&!active&&!selection?.drag&&!memo?.drag&&event.isPrimary!==false&&(tool==='pan'||profiles.penOnly&&event.pointerType==='touch'),
   draw:async(n,target,width)=>{if(closed||!doc)throw Error('closed');const page=await doc.getPage(n),natural=page.getViewport({scale:1}),ratio=natural.height/natural.width,viewport=page.getViewport({scale:width/natural.width*Math.min(devicePixelRatio||1,2,Math.sqrt(4000000/(width*width*ratio)))});
    target.width=Math.max(1,Math.floor(viewport.width));target.height=Math.max(1,Math.floor(viewport.height));await page.render({canvasContext:target.getContext('2d'),viewport}).promise;return ratio;},pages:()=>doc?.numPages||0,page:()=>pageNo,aspect:()=>aspect,
   pageAspect:async n=>{const v=(await doc.getPage(n)).getViewport({scale:1});return v.height/v.width;},rows:()=>binding?store.list(binding):[],markers:()=>profiles.markers,outside,crop:(rows,a)=>cropHandwriting(rows,a).image,
   go:async n=>{if(closed||!doc||!viewReady&&!busy||!Number.isInteger(n)||n<1||n>doc.numPages)return false;if(n!==pageNo){pageNo=n;closeThumbnails();await renderPage();}return !closed&&pageNo===n;}})||null;}catch{measures=null;}
  // 더보기 › 필기를 지적으로 가져오기 (app/score-ink-points-bulk.js): reads the strokes and marks, never changes them.
  try{window.VzipScoreInkBulk?.attach({el,menu:el.querySelector('.score-ink-actions'),songId,score,signal:controller.signal,closed:()=>closed,current,outside,say,
   ready:()=>ready&&!busy&&!pending&&!performance&&!visionBusy&&!!binding&&!!doc,settle,visionAsked:()=>visionAsked,vision:()=>visionAvailable,
   why:()=>pending?'필기 저장이 끝나지 않았어요. 완료를 눌러 다시 저장한 뒤 해 주세요.':performance?'무대용 보기에서는 쓸 수 없어요. 편집으로 돌아가 주세요.':visionBusy?'글자 인식이 끝난 뒤 다시 눌러 주세요.':'악보를 아직 그리고 있어요. 잠시 뒤 다시 눌러 주세요.',rows:n=>binding?store.list(binding,n):[],page:()=>pageNo,pages:()=>doc?.numPages||0,
   pageAspect:async n=>{const v=(await doc.getPage(n)).getViewport({scale:1});return v.height/v.width;},crop:(rows,a)=>cropHandwriting(rows,a).image,
   measuresOn:(n,b)=>measures?.measuresOn?.(n,b)||[],marks:rows=>measures?.marks?.(rows)||[],hasMeasures:()=>!!measures?.ready?.()});}catch{}
  // 악보 표기 palette: its own row under the tools (inside the one-line tool row it squeezed the tools away).
  toolbar.after(el.querySelector('[data-ink-marker-palette]'));syncMarkers();
  // Fullscreen: the page row floats over the score and hides after 2.5 s without touch, swipe, scroll or keys.
  el.querySelector('[data-ink-prev]').disabled=true;el.querySelector('[data-ink-next]').disabled=true;
  el.querySelector('[data-ink-first]').disabled=true;el.querySelector('[data-ink-last]').disabled=true;
  const back=el.parentNode;
  back.addEventListener('click',event=>{if(event.target===back||event.target.closest('[data-close]')){event.preventDefault();event.stopImmediatePropagation();closeEditor();}},true);
  back.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();if(el.dataset.inkMoreOpen==='true')setMoreOpen(false);else if(!el.querySelector('section[data-ink-settings]').hidden)settingsOpen(false);else if(writeBox)writeCancel();else if(memoEdit)memoEditEnd();else if(memo){memoClear();paint();}else if(selection){selectionEnd(false);clearSelection();paint();}else if(performance)performanceMode(false);else if(full)fullscreen(false);else closeEditor();}},true);
  done.onclick=()=>{if(pending)apply(pending.action,pending.kind);else closeEditor();};
  el.querySelector('[data-ink-other-scores]').onclick=openOtherScores;
  const settingsButton=el.querySelector('button[data-ink-settings]');
  settingsButton.setAttribute('aria-expanded','false');
  settingsButton.onclick=()=>settingsOpen(el.querySelector('section[data-ink-settings]').hidden);
  el.querySelector('[data-ink-settings-close]').onclick=()=>settingsOpen(false);
  el.querySelector('[data-ink-fullscreen]').onclick=()=>fullscreen(!full);
  el.querySelector('[data-ink-full-exit]').onclick=()=>fullscreen(false); // the visible way out of 전체화면 (the row shows only there)
  // A tool row that scrolls sideways has no scrollbar: mark it while more is waiting on its right (the CSS fades that edge).
  {const rows=[...el.querySelectorAll('.score-ink-tools,[data-ink-row-left]')],mark=()=>rows.forEach(row=>row.toggleAttribute('data-ink-cut',row.scrollWidth-row.clientWidth-row.scrollLeft>4));
   rows.forEach(row=>{row.addEventListener('scroll',mark,{passive:true});});
   if(window.ResizeObserver){const seen=new ResizeObserver(mark);rows.forEach(row=>seen.observe(row));seen.observe(el);}
   el.addEventListener('click',()=>requestAnimationFrame(mark));requestAnimationFrame(mark);}
  el.querySelector('[data-ink-more]').onclick=()=>setMoreOpen(el.dataset.inkMoreOpen!=='true');
  el.addEventListener('click',event=>{if(el.dataset.inkMoreOpen==='true'&&!event.target.closest('[data-ink-more],.score-ink-actions'))setMoreOpen(false);else if(event.target.closest('.score-ink-actions>button'))setMoreOpen(false);});
  el.querySelector('[data-ink-performance]').onclick=()=>performanceMode(true);
  el.querySelector('[data-ink-performance-exit]').onclick=()=>performanceMode(false);
  el.querySelector('[data-ink-performance-prev]').onclick=()=>{if(viewReady||turning)turnTo(aim()-1);};
  el.querySelector('[data-ink-performance-next]').onclick=()=>{if(viewReady||turning)turnTo(aim()+1);};
  stage.onpointerdown=event=>{if((performance||!ready)&&event.pointerType==='touch'&&viewReady&&!busy&&event.target!==svg)gestureDown(event);};
  stage.onpointermove=event=>{if((performance||!ready)&&event.target!==svg)gestureMove(event);};
  stage.onpointerup=stage.onpointercancel=event=>{if((performance||!ready)&&event.target!==svg)gestureEnd(event);};
  // Safari can cancel PointerEvents while scrolling. Track fingers as a fallback
  // so horizontal page swipes still work without interfering with Apple Pencil.
  stage.addEventListener('touchstart',event=>{
   if(tool==='notation'||!viewReady||busy||pending)return;
   if(event.target.closest?.('[data-ink-memo-input]'))return; // a finger in the memo text field selects text, never turns the page
   const fingers=[...event.touches].filter(t=>t.touchType!=='stylus');
   if(fingers.length!==2&&!(fingers.length===1&&fingerTurns()))return;
   if(fingers.length===2){
    if(active&&touchInkStart?.pointer===active.pointer){active=null;cancelAnimationFrame(frame);frame=0;paint();}
    if(touchEraser){touchEraser=null;eraserView=null;paint();}markerCancel();
    if(selection?.drag)selectionEnd(false);
    if(memo?.drag)memoUp(false);
   }
   if(!touchSwipe||touchSwipe.count!==fingers.length){
    touchSwipe={count:fingers.length,start:new Map(fingers.map(t=>[t.identifier,{x:t.clientX,y:t.clientY}])),
     end:new Map(fingers.map(t=>[t.identifier,{x:t.clientX,y:t.clientY}])),page:pageNo,time:Date.now(),
     zoom,atLeft:stage.scrollLeft<=2,atRight:stage.scrollLeft>=stage.scrollWidth-stage.clientWidth-2};
   }
  },{passive:true});
  // Not passive: once a swipe is clearly sideways, the screen stays put and only the page follows the finger.
  // Two fingers never scroll or zoom the whole app; this viewer does its own pinch.
  stage.addEventListener('touchmove',event=>{
   const swipe=touchSwipe;if(!swipe)return;
   for(const t of event.changedTouches)if(swipe.end.has(t.identifier))swipe.end.set(t.identifier,{x:t.clientX,y:t.clientY});
   if(swipe.count===2&&event.cancelable)event.preventDefault();
   if(turning||!viewReady||busy)return;
   const ids=[...swipe.start.keys()],dxs=ids.map(id=>swipe.end.get(id).x-swipe.start.get(id).x),dys=ids.map(id=>swipe.end.get(id).y-swipe.start.get(id).y);
   const dx=dxs.reduce((a,b)=>a+b,0)/ids.length,dy=dys.reduce((a,b)=>a+b,0)/ids.length;
   if(swipe.count===2){
    const [a,b]=ids.map(id=>swipe.start.get(id)),[c,d]=ids.map(id=>swipe.end.get(id)),from=Math.hypot(a.x-b.x,a.y-b.y);
    if(dxs[0]*dxs[1]<0||Math.abs(Math.hypot(c.x-d.x,c.y-d.y)-from)>=Math.max(25,from*.18)){
     if(swipe.locked){swipe.locked=false;swipeLock=false;springBack();}swipe.pinched=true;
     // Fingers the pointer handlers do not follow (one on the grey margin, on a memo, or the select or memo tool with
     // finger writing) still pinch: the zoom follows the touches.
     if(swipe.pinch||touches.size<2&&!pinch){swipe.pinch||=pinchStart(c,d);if(swipe.pinch){pinchTo(swipe.pinch,c,d);swipe.needsRedraw=true;}}
     return;
    }
   }
   if(!swipe.locked&&!swipe.pinched&&Math.abs(dx)>10&&Math.abs(dx)>Math.abs(dy)*1.4){
    const fits=stage.scrollWidth-stage.clientWidth<=8;
    if(swipe.count===2||fits||(dx<0?swipe.atRight:swipe.atLeft))swipe.locked=true;
   }
   if(!swipe.locked)return;
   if(event.cancelable)event.preventDefault();
   swipeLock=true;touchPan=null;dragPage(dx);
  },{passive:false});
  stage.addEventListener('gesturestart',event=>event.preventDefault());
  for(const type of ['touchend','touchcancel'])stage.addEventListener(type,event=>{
   const swipe=touchSwipe;if(!swipe)return;
   for(const t of event.changedTouches)if(swipe.end.has(t.identifier))swipe.end.set(t.identifier,{x:t.clientX,y:t.clientY});
   if(type==='touchcancel'){touchSwipe=null;swipeLock=false;springBack();if(swipe.needsRedraw&&!busy&&pageNo===swipe.page)renderPage({keepScroll:true});return;}
   if([...event.touches].some(t=>swipe.start.has(t.identifier)))return;
   touchSwipe=null;swipeLock=false;
   const restore=()=>{springBack();if(swipe.needsRedraw&&!busy&&pageNo===swipe.page)renderPage({keepScroll:true});};
   if(pageNo!==swipe.page||Date.now()-swipe.time>1200||!viewReady||busy||pending||!doc){restore();return;}
   const ids=[...swipe.start.keys()],dx=ids.map(id=>swipe.end.get(id).x-swipe.start.get(id).x),
    dy=ids.map(id=>swipe.end.get(id).y-swipe.start.get(id).y);
   if(dx.some((v,i)=>Math.abs(v)<56||Math.abs(v)<Math.abs(dy[i])*1.4)){restore();return;}
   if(swipe.count===2){
    const [a,b]=ids.map(id=>swipe.start.get(id)),[c,d]=ids.map(id=>swipe.end.get(id));
    if(dx[0]*dx[1]<=0||Math.abs(dx[0]-dx[1])>=55||Math.abs(Math.hypot(c.x-d.x,c.y-d.y)-Math.hypot(a.x-b.x,a.y-b.y)) >=Math.max(25,Math.hypot(a.x-b.x,a.y-b.y)*.18)){restore();return;}
   }else if(!fingerTurns()||stage.scrollWidth-stage.clientWidth>8&&!(dx[0]<0?swipe.atRight:swipe.atLeft)){restore();return;}
   const direction=dx[0]<0?1:-1;
   if(pageNo+direction<1||pageNo+direction>doc.numPages){restore();return;}
   if(swipe.count===2){zoom=swipe.zoom;zoomValue();}
   resetGestures();turnTo(pageNo+direction);
  },{passive:true});
  stage.addEventListener('touchstart',event=>{
   if(tool!=='notation'||!ready||busy||exportBusy||pending||!box.contains(event.target)||event.touches.length!==1)return;
   const touch=event.changedTouches[0];if(!touch||touch.touchType==='stylus')return;
   event.preventDefault();visionDrag={touch:touch.identifier,start:coords(touch)};visionMove(visionDrag.start);
  },{passive:false});
  stage.addEventListener('touchmove',event=>{
   if(tool!=='notation'||visionDrag?.touch===undefined)return;
   const touch=Array.from(event.changedTouches).find(t=>t.identifier===visionDrag.touch);if(!touch)return;
   event.preventDefault();visionMove(coords(touch));
  },{passive:false});
  for(const type of ['touchend','touchcancel'])stage.addEventListener(type,event=>{
   if(visionDrag?.touch===undefined)return;
   const touch=Array.from(event.changedTouches).find(t=>t.identifier===visionDrag.touch);if(!touch)return;
   event.preventDefault();visionEnd(coords(touch),type==='touchend');
  },{passive:false});
  stage.onclick=event=>{if(performance&&event.target.closest?.('[data-ink-performance-controls]')==null)showPerformanceControls();};
  el.querySelector('[data-ink-export]').onclick=exportPDF;
  el.querySelector('[data-ink-vision-more]').onclick=()=>{const panel=el.querySelector('[data-ink-vision-result]'),more=el.querySelector('[data-ink-vision-more]'),expanded=panel.dataset.expanded!=='true';panel.dataset.expanded=String(expanded);more.setAttribute('aria-expanded',String(expanded));more.textContent=expanded?'접기':'더보기';};
  el.querySelector('[data-ink-vision-cancel]').onclick=()=>visionPanel(false);
  el.querySelector('[data-ink-note-undo]').onclick=()=>{if(!notesHistory.length||!ready)return;try{const previous=notesHistory.at(-1);current();viewStorage.setItem(notesKey,JSON.stringify({pdfHash:binding.pdfHash,r2Key:score.r2Key,notes:previous}));notesHistory.pop();notes=previous;syncVisionTools();paintNotes();say('이전 텍스트 메모로 되돌렸어요.');}catch(e){say(e.message,true);}};
  el.querySelector('[data-ink-vision-delete]').onclick=()=>{const result=el.querySelector('[data-ink-vision-result]')._result;if(result?.mode!=='edit')return;try{saveNotes(notes.filter(n=>n.id!==result.id));visionPanel(false);}catch(e){say(e.message,true);}};
  el.querySelector('[data-ink-vision-save]').onclick=()=>{
   const result=el.querySelector('[data-ink-vision-result]')._result,text=el.querySelector('[data-ink-vision-text]').value.trim();
   if(!text){say('저장할 글자를 입력해 주세요.',true);return;}if(!result||result.page!==pageNo||!ready){say('원래 페이지에서 다시 확인해 주세요.',true);return;}
   try{const note={id:result.id||VZ.uid(),page:pageNo,text:text.slice(0,1200),x:Math.max(0,Math.min(.92,result.rect.x)),y:Math.max(0,Math.min(.95,result.rect.y))};saveNotes([...notes.filter(n=>n.id!==note.id),note]);if(result.mode==='handwriting')window.VzipInkVision?.learn(String(result.text||''),text);visionPanel(false);}catch(e){say('텍스트 메모를 저장하지 못했어요: '+e.message,true);}
  };
  el.querySelector('[data-ink-vision-replace]').onclick=()=>{
   const result=el.querySelector('[data-ink-vision-result]')._result,text=el.querySelector('[data-ink-vision-text]').value.trim();
   if(!text||result?.page!==pageNo||!ready||pending||!result?.rows?.length){say('변환 결과와 원래 필기를 확인해 주세요.',true);return;}
   try{current();if(!result.rows.every(s=>store.list(binding,pageNo).some(r=>r.id===s.id&&Ink.same(r,s))))throw Error('원래 필기가 바뀌었어요. 다시 선택해 주세요.');const note={id:VZ.uid(),page:pageNo,text:text.slice(0,1200),x:Math.max(0,Math.min(.92,result.rect.x)),y:Math.max(0,Math.min(.95,result.rect.y))};saveNotes([...notes,note]);apply({add:[],remove:result.rows});window.VzipInkVision?.learn(String(result.text||''),text);visionPanel(false);clearSelection();}catch(e){say('필기 대체를 완료하지 못했어요: '+e.message,true);}
  };
  el.querySelector('[data-ink-to-point]').onclick=toPoint;
  el.querySelector('[data-ink-vision-point]').onclick=()=>{const result=el.querySelector('[data-ink-vision-result]')._result;if(result?.mode!=='handwriting'||!VZ.scorePoints?.editor)return;visionPanel(false);openPoint(result.rows||[],result.page,el.querySelector('[data-ink-vision-text]').value.trim(),'',{recognized:String(result.text||'')});};
  el.querySelector('[data-ink-recognize]').onclick=()=>{if(selection?.rows.length)recognize('handwriting',null,selection.rows);};
  el.querySelector('[data-ink-explain-selection]').onclick=()=>{if(scoreRect)recognize('notation',scoreRect);};
  el.querySelector('[data-ink-notation]').onclick=()=>{if(tool==='notation'){el.querySelector('[data-ink-tool="pan"]').click();say('악보 표기 AI 분석을 껐어요.');return;}memoEnd();selectionEnd(false);clearSelection();clearScoreRect();finishStroke();resetGestures();markerStart=null;markerDrag=null;markerPalette(false);el.querySelector('[data-ink-marker-mode]').setAttribute('aria-pressed','false');tool='notation';svg.dataset.tool=tool;stage.dataset.notation='true';el.querySelectorAll('[data-ink-tool]').forEach(b=>b.setAttribute('aria-pressed','false'));el.querySelector('[data-ink-notation]').setAttribute('aria-pressed','true');syncQuick();say('궁금한 표기를 손가락으로 사각형으로 둘러 주세요.');};
  el.querySelector('[data-ink-width]').oninput=event=>updateSettings({width:Number(event.target.value)/1000});
  el.querySelector('[data-ink-eraser-size]').oninput=event=>updateEraser(Number(event.target.value)/1000);
  el.querySelectorAll('[data-ink-settings-tab]').forEach(button=>button.onclick=()=>setSettingsTab(button.dataset.inkSettingsTab));
  el.querySelector('[data-ink-opacity]').oninput=event=>updateSettings({opacity:Math.round((100-Number(event.target.value))*1000)/100000});
  el.querySelector('[data-ink-picker]').oninput=event=>{el.querySelector('[data-ink-hex]').value=event.target.value;el.querySelector('[data-ink-custom-add]').disabled=false;};
  el.querySelector('[data-ink-hex]').oninput=event=>{const valid=/^#[0-9a-f]{6}$/i.test(event.target.value);el.querySelector('[data-ink-custom-add]').disabled=!valid;if(valid)el.querySelector('[data-ink-picker]').value=event.target.value;};
  el.querySelector('[data-ink-custom-add]').onclick=()=>updateSettings({color:el.querySelector('[data-ink-hex]').value},{custom:true,recent:true});
  el.querySelector('[data-ink-custom-remove]').onclick=()=>updateSettings({},{removeCustom:true});
  el.querySelector('[data-ink-pen-only]').onchange=event=>{finishStroke();try{profiles=prefs.write('input',{penOnly:event.target.checked});syncSettings();}catch(e){event.target.checked=profiles.penOnly;say(e.message,true);}};
  syncSettings();settingsOpen(false);zoomValue();
  el.querySelector('[data-ink-page]').onclick=()=>{if(el.querySelector('[data-ink-thumbnails]').hidden)showThumbnails();else closeThumbnails();};
  el.querySelector('[data-ink-thumb-close]').onclick=closeThumbnails;
  el.querySelector('[data-ink-thumb-prev]').onclick=()=>{if(thumbBatch>0){thumbBatch--;drawThumbnailBatch();}};
  el.querySelector('[data-ink-thumb-next]').onclick=()=>{if((thumbBatch+1)*24<doc?.numPages){thumbBatch++;drawThumbnailBatch();}};
  el.querySelector('[data-ink-jump-form]').onsubmit=event=>{event.preventDefault();const n=Number(el.querySelector('[data-ink-jump-input]').value);if(!Number.isInteger(n)||n<1||n>doc?.numPages){say('1부터 '+doc.numPages+'쪽 사이 번호를 입력해 주세요.',true);return;}pageNo=n;closeThumbnails();renderPage();};
  el.querySelectorAll('[data-ink-tool]').forEach(button=>button.onclick=()=>{
   // The active tool again toggles its color/width row; another tool shows it.
   quickFolded=tool===button.dataset.inkTool?!quickFolded:false;quickPart=null;if(button.dataset.inkTool!=='pan')writing=true;
   memoEnd();selectionEnd(false);clearSelection();clearScoreRect();finishStroke();resetGestures();markerStart=null;markerDrag=null;markerPalette(false);el.querySelector('[data-ink-marker-mode]').setAttribute('aria-pressed','false');tool=button.dataset.inkTool;svg.dataset.tool=tool;stage.dataset.notation='false';el.querySelector('[data-ink-notation]').setAttribute('aria-pressed','false');if(['pen','highlighter','eraser'].includes(tool))settingsTab=tool;if(['pen','highlighter'].includes(tool))paintTool=tool;syncSettings();
   el.querySelectorAll('[data-ink-tool]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));paint();syncQuick();
   if(tool==='select')say('필기를 누르거나 사각형으로 둘러 선택하세요.');
   if(tool==='note')say('메모를 붙일 곳을 눌러 주세요.');
   clearTimeout(writeTimer);writeTimer=0;if(!writeBox?.elements.text.value.trim())writeReset();
   if(tool==='write'){if(writeMode()==='ink'&&writeStore.get(WRITE_OK_KEY)!=='1')writeSetMode('ink');else{writeHint();writeWarm();}}
  });
  el.querySelector('[data-ink-marker-mode]').onclick=()=>{
   if(tool==='notation')el.querySelector('[data-ink-tool="pan"]').click();
   markerPalette(el.querySelector('[data-ink-marker-palette]').hidden);
  };
  el.querySelector('[data-ink-marker-add]').onclick=()=>markerSheet(null);
  el.querySelectorAll('[data-ink-write-mode]').forEach(b=>b.onclick=()=>{if(b.dataset.inkWriteMode!==writeMode()||b.dataset.inkWriteMode==='ink'&&writeStore.get(WRITE_OK_KEY)!=='1')writeSetMode(b.dataset.inkWriteMode);});
  el.querySelector('[data-ink-pages-open]').onclick=()=>el.querySelector('[data-ink-page]').click();
  el.querySelector('[data-ink-writing]').onclick=()=>writingMode(!writing);
  el.querySelector('[data-ink-fold]').onclick=()=>{if(!writing)writingMode(true);else{rowFolded=!rowFolded;syncQuick();}};
  el.querySelector('[data-ink-share]').onclick=()=>{settingsOpen(true);setSettingsTab('general');};
  el.querySelector('[data-ink-width-quick]').onclick=()=>quickOpen('size');
  el.querySelector('[data-ink-color-quick]').onclick=()=>quickOpen('color');
  el.querySelector('[data-ink-marker-edit]').onclick=()=>{markerEditing=!markerEditing;syncMarkers();};
  el.querySelector('[data-ink-prev]').onclick=()=>{if(viewReady||turning)turnTo(aim()-1);};
  el.querySelector('[data-ink-next]').onclick=()=>{if(viewReady||turning)turnTo(aim()+1);};
  el.querySelector('[data-ink-first]').onclick=()=>{if(viewReady)turnTo(1);};
  el.querySelector('[data-ink-last]').onclick=()=>{if(viewReady&&doc)turnTo(doc.numPages);};
  el.querySelector('[data-ink-zoom]').onchange=event=>{zoom=Number(event.target.value);renderPage();};
  el.querySelector('[data-ink-undo]').onclick=()=>{memoEnd();if(!pending&&undo.length){clearSelection();apply(inverse(undo.at(-1)),'undo');}};
  el.querySelector('[data-ink-paste]').onclick=pasteFromClipboard;
  el.querySelector('[data-ink-redo]').onclick=()=>{memoEnd();if(!pending&&redo.length){clearSelection();apply(inverse(redo.at(-1)),'redo');}};
  {const bar=el.querySelector('[data-ink-memo-bar]'),colors=bar.querySelector('[data-ink-memo-colors]');
   for(const [color,label]of Ink.NOTE_COLORS){const b=document.createElement('button');b.type='button';b.dataset.inkMemoColor=color;b.style.setProperty('--sample-color',color);b.setAttribute('aria-label',label+' 메모');b.title=label;b.setAttribute('aria-pressed','false');b.onclick=()=>memoColor(color);colors.append(b);}
   // Pressing a button in this row keeps the focus (and the keyboard) in the memo text field.
   bar.addEventListener('mousedown',event=>{if(memoEdit)event.preventDefault();});
   bar.querySelectorAll('[data-ink-memo-mode]').forEach(b=>b.onclick=()=>memoMode(b.dataset.inkMemoMode));
   bar.querySelector('[data-ink-memo-done]').onclick=()=>memoEditEnd();
   bar.querySelector('[data-ink-memo-goals]').onclick=memoGoals;
   bar.querySelector('[data-ink-memo-delete]').onclick=memoDelete;
   bar.querySelector('[data-ink-memo-paste]').onclick=pasteFromClipboard;
   bar.querySelector('[data-ink-memo-close]').onclick=()=>{memoEnd();paint();};}
  el.querySelector('[data-ink-selection-smaller]').onclick=()=>resizeSelection(.9);
  el.querySelector('[data-ink-selection-larger]').onclick=()=>resizeSelection(1.1);
  el.querySelector('[data-ink-selection-clear]').onclick=()=>{selectionEnd(false);clearSelection();paint();};
  el.querySelector('[data-ink-selection-delete]').onclick=()=>{
   if(!selection?.rows.length||selection.drag||busy||exportBusy||pending)return;
   try{current();if(!selectionFresh())throw Error('선택한 필기가 바뀌었어요. 다시 선택해 주세요.');const rows=selection.rows;clearSelection();apply({add:[],remove:rows});}
   catch(e){clearSelection();paint();say(e.message,true);}
  };
  el.querySelector('[data-ink-clear]').onclick=async()=>{
   memoEnd();if(!ready||busy||exportBusy||pending)return;
   const rows=store.list(binding,pageNo);if(!rows.length){say('이 페이지에는 지울 필기가 없어요.');VZ.toast('이 페이지에는 지울 필기가 없어요.');return;} // say() is hidden in the compact viewer: the toast answers the tap
   const memos=rows.filter(isNote).length,count=memos?'개인 필기 '+(rows.length-memos)+'개와 메모 '+memos+'개':'개인 필기 '+rows.length+'개';
   if(await ask('페이지 필기 삭제','현재 페이지의 '+count+'를 지울까요? PDF 원본은 그대로예요.',{ok:'필기 삭제',danger:true})){
    try{current();clearSelection();memoClear();apply({add:[],remove:rows});}catch(e){say(e.message,true);}
   }
  };
  /* Writing never selects: iOS would otherwise start a text or block selection (blue boxes, the loupe, the callout)
   * when the pen rests or presses long on the page. Text fields (memo text, page number, colour code) still select. */
  const editable=target=>{const node=target?.nodeType===1?target:target?.parentElement;return !!node?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable=false]),.score-ink-vision-result');};
  el.addEventListener('selectstart',event=>{if(!editable(event.target))event.preventDefault();});
  stage.addEventListener('contextmenu',event=>{
   if(editable(event.target))return;
   event.preventDefault();
   // Right-click (a mouse) opens the measure menu where it points; a finger's own long-press is handled below.
   if(Date.now()-touchAt<1500||event.pointerType&&event.pointerType!=='mouse')return;
   if(!ready||busy||exportBusy||performance||pending||active||touchEraser||selection?.drag||memo?.drag||markerDrag||visionDrag)return;
   if(!event.target?.closest?.('[data-ink-box]'))return;
   try{measures?.hold?.(event.clientX,event.clientY);}catch{}
  });
  /* 손으로 꾸욱 (owner, 2026-12-06: "손으로 꾸욱 눌러도 무조건 나오게!"): a finger held still for HOLD_MS (moving less
   * than HOLD_MOVE px) opens the measure menu (app/score-measures.js), whatever the tool and with or without 마디 위치
   * 보기. What that finger started — a stroke, an erase, a selection, a memo, a 표기, an AI rectangle, a pan — is
   * dropped first: nothing is saved before a finger lifts, so no dot, no erase and no undo step is left. Apple Pencil
   * and the mouse never hold (a slow pencil dot still writes); a second finger, a move or a scroll ends the hold, and a
   * palm or a hand within 2 s of the pencil never starts one. */
  const HOLD_MS=550,HOLD_MOVE=10;
  const holdClear=()=>{if(fingerHold){clearTimeout(fingerHold.timer);fingerHold=null;}};
  const holdFire=()=>{
   const h=fingerHold;fingerHold=null;
   if(!h||closed||!ready||busy||exportBusy||performance||pending)return;
   heldPointer=h.pointer;
   if(active?.pointer===h.pointer){active=null;cancelAnimationFrame(frame);frame=0;}
   if(touchEraser?.pointer===h.pointer){touchEraser=null;eraserView=null;}
   if(markerDrag?.pointer===h.pointer)markerDrag=null;
   if(visionDrag?.pointer===h.pointer){visionDrag=null;el.querySelector('[data-ink-vision-rect]').hidden=true;}
   if(selection?.drag?.pointer===h.pointer)selectionEnd(false);
   if(memo?.drag?.pointer===h.pointer)memoUp(false);
   resetGestures();paint();eraserCursor();
   try{measures?.hold?.(h.x,h.y);}catch{}
  };
  // The click a lifted held finger may still send (iOS) must not close the menu it opened: only a click on a backdrop,
  // right after the lift, is dropped.
  // The menu opens under the finger, so its lift may land on the menu, not on the page: it is caught on the window.
  holdLift=event=>{if(heldPointer===event.pointerId){heldPointer=null;swallowClick=Date.now()+450;}};
  holdClick=event=>{if(Date.now()<swallowClick&&event.target?.classList?.contains('sheet-back')){swallowClick=0;event.preventDefault();event.stopPropagation();}};
  window.addEventListener('pointerup',holdLift);window.addEventListener('pointercancel',holdLift);document.addEventListener('click',holdClick,true);
  stage.addEventListener('touchstart',event=>{if(event.touches.length>1)holdClear();},{passive:true});
  stage.addEventListener('scroll',holdClear,{passive:true});
  svg.addEventListener('touchstart',event=>{
   // With the drawing tools: Apple Pencil always, a finger when it writes (no 펜만 필기). Pointer events still follow.
   // 메모·선택 keep the default, so a tap can still open the memo text field with its keyboard.
   if(!ready||performance||!['pen','highlighter','eraser','marker','pan','write'].includes(tool))return;
   const pencil=[...event.changedTouches].some(t=>t.touchType==='stylus');
   if(event.cancelable&&(pencil||event.touches.length===1&&tool!=='pan'&&!profiles.penOnly))event.preventDefault();
  },{passive:false});
  svg.onpointerdown=event=>{
   if(!ready||busy||exportBusy||pending||event.button>0)return;
   if(event.pointerType==='touch'){
    touchAt=Date.now();
    // A second finger is a pinch or a two-finger swipe, never a hold. A palm, or a hand while Apple Pencil writes or
    // has just written (2 s), never holds either: resting the hand to write must not open a menu.
    if(fingerHold||heldPointer!=null)holdClear();
    else if(event.isPrimary!==false&&!touches.size&&!performance&&!palm(event)&&!(active&&active.pointer!==event.pointerId)&&Date.now()-penAt>2000)fingerHold={pointer:event.pointerId,x:event.clientX,y:event.clientY,timer:setTimeout(holdFire,HOLD_MS)};
   }else if(event.pointerType==='pen'){penAt=Date.now();holdClear();}
   if(!editable(document.activeElement))try{const picked=getSelection();if(picked?.rangeCount)picked.removeAllRanges();}catch{}
   if(tool!=='notation'&&event.pointerType==='touch'&&touchInkStart&&touchInkStart.pointer!==event.pointerId&&!touches.size&&!palm(event)){
    // A second finger, however late: two fingers never write. The first finger's stroke is dropped and both pinch.
    if(active?.pointer===touchInkStart.pointer){active=null;cancelAnimationFrame(frame);frame=0;}
    touchEraser=null;markerDrag=null;
    if(selection?.drag?.pointer===touchInkStart.pointer)selectionEnd(false);
    if(memo?.drag?.pointer===touchInkStart.pointer)memoUp(false);
    paint();
    const first=touchInkStart;touchInkStart=null;
    gestureDown({pointerId:first.pointer,clientX:first.x,clientY:first.y,width:0,height:0,preventDefault(){}});
    gestureDown(event);return;
   }
   if(event.pointerType==='touch'&&tool!=='notation'&&(profiles.penOnly||tool==='pan')){
    if(active||selection?.drag||memo?.drag)return;
    if(!el.querySelector('section[data-ink-settings]').hidden){settingsOpen(false);return;}
    gestureDown(event);return;
   }
   if(tool==='pan'||active||touchEraser||selection?.drag||memo?.drag||event.isPrimary===false)return;
   if(!el.querySelector('section[data-ink-settings]').hidden){settingsOpen(false);return;}
   if(profiles.penOnly&&event.pointerType!=='pen'&&tool!=='notation')return;
   resetGestures();
   if(event.pointerType==='touch'&&tool!=='notation')touchInkStart={pointer:event.pointerId,x:event.clientX,y:event.clientY,time:Date.now()};
   try{
    current();event.preventDefault();const p=coords(event);
    if(tool==='write'){clearTimeout(writeTimer);writeTimer=0;if(writeMode()==='box'){writeTap={pointer:event.pointerId,x:event.clientX,y:event.clientY,type:event.pointerType,p,page:pageNo};try{svg.setPointerCapture?.(event.pointerId);}catch{}return;}}
    if(tool==='select'||tool==='note'){
     // A stroke selection under the pointer keeps the press (move/resize it); otherwise a memo there takes it.
     const b=tool==='select'&&selection?.rows.length?Ink.bounds(selection.rows,aspect):null;
     const held=b&&(event.target.closest?.('[data-ink-selection-handle]')||p[0]>=b.x&&p[0]<=b.x+b.w&&p[1]>=b.y&&p[1]<=b.y+b.h);
     if(!held&&memoDown(event,p))return;
     if(tool==='select')selectionDown(event,p);
     return;
    }
    if(tool==='notation'){visionDrag={pointer:event.pointerId,start:p};try{svg.setPointerCapture?.(event.pointerId);}catch{}return;}
    if(tool==='marker'){
     markerDrag={pointer:event.pointerId,start:p};
     if(byMeasure()){const at=measures.measureAt(p[0],p[1]);if(at===null){markerDrag=null;say('이 쪽에는 고를 마디가 없어요.',true);return;}markerDrag.from=markerDrag.to=at;markMeasures();}
     try{svg.setPointerCapture?.(event.pointerId);}catch{}return;
    }
    if(tool==='eraser'){
     // Everything the circle passes over fades, and is erased (one undo step) when the pen or finger lifts.
     touchEraser={pointer:event.pointerId,point:p,hits:new Map()};eraserView=p;eraseAlong(p,p);eraserCursor();
     try{svg.setPointerCapture?.(event.pointerId);}catch{}return;
    }
    const inkTool=tool==='write'?'pen':tool,config=profiles[inkTool],host=Ink.noteAt(pageMemos,p);
    // A stroke that starts on a memo belongs to it: it moves and is deleted with the memo. Joined by curves (smooth);
    // with Apple Pencil the pen's width follows the pressure (finger and mouse keep one width).
    const stroke={version:1,id:VZ.uid(),...binding,page:pageNo,tool:inkTool,color:config.color,opacity:config.opacity,
     width:config.width,points:[p],...(host?{note:Ink.noteKey(host)}:{}),smooth:true,...(inkTool==='pen'&&event.pointerType==='pen'?{pressure:true}:{}),createdAt:Date.now()};
    active={pointer:event.pointerId,stroke};try{svg.setPointerCapture?.(event.pointerId);}catch{}schedule();
   }catch(e){say(e.message,true);}
  };
  svg.onpointermove=event=>{
   if(heldPointer===event.pointerId){event.preventDefault();return;}
   if(event.pointerType==='pen')penAt=Date.now();
   if(fingerHold?.pointer===event.pointerId&&Math.hypot(event.clientX-fingerHold.x,event.clientY-fingerHold.y)>HOLD_MOVE)holdClear();
   if(touchInkStart?.pointer===event.pointerId){touchInkStart.x=event.clientX;touchInkStart.y=event.clientY;} // where a late pinch starts
   if(visionDrag?.pointer===event.pointerId){event.preventDefault();visionMove(coords(event));return;}
   try{if(memoMove(event))return;}catch(e){memoUp(false);say(e.message,true);return;}
   try{if(selectionMove(event))return;}catch(e){selectionEnd(false);say(e.message,true);return;}
   if(touchEraser?.pointer===event.pointerId){
    event.preventDefault();
    const samples=event.getCoalescedEvents?.(),events=samples?.length?samples:[event];
    for(const item of events){const p=coords(item);eraseAlong(touchEraser.point,p);touchEraser.point=p;}
    eraserView=touchEraser.point;eraserCursor();return;
   }
   // Apple Pencil hover and the mouse show where the eraser would go before it touches.
   if(tool==='eraser'&&!touchEraser&&!event.buttons&&(event.pointerType==='pen'||event.pointerType==='mouse')){eraserView=coords(event);eraserCursor();return;}
   if(!active&&gestureMove(event))return;
   if(markerDrag?.pointer===event.pointerId){
    event.preventDefault();const p=coords(event);
    if(markerDrag.from!==undefined){const at=measures?.measureAt?.(p[0],p[1]);if(at!=null&&at!==markerDrag.to){markerDrag.to=at;markMeasures();}return;}
    markerDrag.end=p;markPreview();return;
   }
   if(active?.pointer!==event.pointerId)return;event.preventDefault();
   // Every point the pen reported since the last event (Apple Pencil: up to 240 a second), not only the last one.
   const samples=event.getCoalescedEvents?.();const events=samples?.length?samples:[event];
   for(const item of events)addPoint(coords(item));
   let ahead=[];try{ahead=(event.getPredictedEvents?.()||[]).slice(0,3).map(coords);}catch{}
   active.predicted=ahead;schedule();
  };
  svg.onpointerleave=()=>{if(!touchEraser&&eraserView){eraserView=null;eraserCursor();}};
  svg.onpointerup=svg.onpointercancel=svg.onlostpointercapture=event=>{
   if(fingerHold?.pointer===event.pointerId)holdClear();
   if(heldPointer===event.pointerId){if(event.type!=='lostpointercapture'){heldPointer=null;swallowClick=Date.now()+450;}return;}
   if(visionDrag?.pointer===event.pointerId){visionEnd(coords(event),event.type==='pointerup');return;}
   if(writeTap?.pointer===event.pointerId){const t=writeTap;writeTap=null;if(event.type==='pointerup'&&Math.hypot(event.clientX-t.x,event.clientY-t.y)<14)writeTapOpen(t);return;}
   if(touchInkStart?.pointer===event.pointerId)touchInkStart=null;
   if(touchEraser?.pointer===event.pointerId){
    const hits=[...touchEraser.hits.values()];touchEraser=null;eraserView=null;
    if(event.type==='pointerup'&&hits.length){try{current();apply({add:[],remove:hits});}catch(e){say(e.message,true);paint();}}else paint();
    return;
   }
   if(memo?.drag?.pointer===event.pointerId){event.preventDefault();try{memoUp(event.type==='pointerup');}catch(e){memoClear();paint();say(e.message,true);}return;}
   if(selection?.drag?.pointer===event.pointerId){event.preventDefault();try{selectionEnd(event.type==='pointerup');}catch(e){selectionEnd(false);say(e.message,true);}return;}
   if(gestureEnd(event))return;
   if(markerDrag?.pointer===event.pointerId){
    const drag=markerDrag,shown=!!(drag.preview||drag.previews);markerDrag=null;
    if(event.type==='pointerup')try{if(drag.from!==undefined)placeMeasures(drag.from,drag.to);else placeMarker(drag.start,coords(event));}catch(e){say(e.message,true);paint();}else if(shown)paint();
    return;
   }
   if(active?.pointer!==event.pointerId)return;
   if(event.type==='pointerup')addPoint(coords(event));
   finishStroke();
  };
 }});
 if(window.ResizeObserver){resizeObserver=new ResizeObserver(()=>{const fit=ready&&!busy?pageFit(aspect):null;if(fit&&(Math.abs(fit.width-baseWidth)>1||fit.spread!==spreadOn)){clearTimeout(resizeTimer);resizeTimer=setTimeout(renderPage,120);}});resizeObserver.observe(stage);}
 cleanupHook=scope?.beforeLeave(()=>{if(active||selection?.drag||memo?.drag||memoEdit||pending)throw Error('악보 필기를 먼저 저장하고 계정을 바꿔 주세요.');sheet.close();})||(()=>{});
 document.addEventListener('fullscreenchange',nativeFullscreenChanged);
 window.addEventListener('vzip:auth-changed',changed);window.addEventListener('vzip:data-changed',changed);
 window.addEventListener('beforeunload',unload);document.addEventListener('visibilitychange',hidden);document.addEventListener('paste',pasteEvent);window.addEventListener('online',uploadPictures);
 VZ.setGuard(()=>{selectionEnd();finishStroke();memoEditEnd();return pending?'필기가 아직 저장되지 않았어요. 먼저 다시 저장해 주세요.':null;});
 (async()=>{
  try{
   say('PDF를 준비하고 있어요.');
   const urlPromise=deadline(window.VzipR2.url(score.r2Key),15000,'PDF 주소 확인이 오래 걸려요.');
   let bytesPromise,knownHash='';
   // Render the first page via PDF.js ranges, then reuse its raw bytes for the
   // original hash. A separate download is only needed if PDF.js cannot provide them.
   // The complete original is fetched in one request as soon as the score opens (not re-collected in 256 KB
   // ranges after the first page): it feeds the ink check and, when it arrives first, the page itself.
   // Its progress is shown while the first page is not on screen yet.
   let fullDone=false,rangeOpened=false;
   const fullBytes=()=>bytesPromise ||= (async()=>{
    const url=await urlPromise;
    const response=await deadline(fetch(url,{signal:controller.signal,cache:'default'}),20000,'PDF 다운로드가 지연되고 있어요.');
    const data=await readPDF(response,score.size,controller.signal,part=>{if(!closed&&box.hidden)say('악보 불러오는 중 '+Math.min(99,Math.round(part*100))+'%');});
    fullDone=true;return data;
   })();
   const options={isEvalSupported:false,enableXfa:false,standardFontDataUrl:PDFJS+'standard_fonts/',cMapUrl:PDFJS+'cmaps/',cMapPacked:true};
   const original=url=>{if(!closed){el.querySelector('[data-ink-original]').href=url;el.querySelector('[data-ink-original-quick]').href=url;}};
   // A PDF opened before on this device opens from the device copy: no download, no second hash.
   const kept=await pdfCache.fresh(owner,score).catch(()=>null);current();
   if(kept){
    urlPromise.then(original,()=>{});
    const pdf=await deadline(library(),20000,'악보 뷰어를 불러오지 못했어요.');current();
    say('첫 페이지를 준비하고 있어요.');
    bytesPromise=Promise.resolve(kept.bytes);knownHash=kept.hash;
    loadingTask=pdf.getDocument({...options,data:kept.bytes.slice()});
    doc=await deadline(loadingTask.promise,30000,'PDF 페이지를 열지 못했어요.');
   }else{
   fullBytes().catch(()=>{});
   const [url,pdf]=await Promise.all([urlPromise,deadline(library(),20000,'악보 뷰어를 불러오지 못했어요.')]);current();
   original(url);
   if(fullDone){
    // The whole PDF is already here: open it once from those bytes.
    loadingTask=pdf.getDocument({...options,data:(await fullBytes()).slice()});
    doc=await deadline(loadingTask.promise,30000,'PDF 페이지를 열지 못했어요.');
   }else{
   rangeOpened=true;
   loadingTask=pdf.getDocument({...options,url,disableAutoFetch:true,disableStream:true,rangeChunkSize:1048576});
   loadingTask.onPassword=()=>{loadingTask.destroy();say('암호가 없는 PDF로 다시 올려 주세요.',true);};
   try{doc=await deadline(loadingTask.promise,30000,'PDF 첫 페이지를 열지 못했어요.');}
   catch(rangeError){
    current();if(closed)return;
    loadingTask?.destroy()?.catch?.(()=>{});
    say('PDF 전체를 확인하고 있어요.');
    const bytes=await fullBytes();current();
    loadingTask=pdf.getDocument({...options,data:new Uint8Array(bytes)});
    doc=await deadline(loadingTask.promise,30000,'PDF 페이지를 열지 못했어요.');
   }
   }
   }
   current();if(closed)return;
   if(doc.numPages>2000)throw Error('2000쪽 이하 PDF를 사용해 주세요.');
   pageNo=Math.min(pageNo,doc.numPages);
   await renderPage();current();if(closed)return;
   if(box.hidden)throw Error('악보 첫 페이지를 표시하지 못했어요.');
   measures?.load();
   // PDF content identity must be verified before annotations can be drawn or edited.
   // The first page is readable while the complete original is being hashed.
   const bytes=await fullBytes();current();if(closed)return;
   const pdfHash=knownHash||await hash(bytes);current();if(closed)return;
   if(!knownHash)pdfCache.put(owner,score,bytes,pdfHash).catch(()=>{});
   // A document opened through ranges fetches each new page over the network. Once the whole PDF is here, page
   // turns use a document opened from those bytes instead (the old one is released after any render on it ends).
   if(rangeOpened){
    try{
     const pdf=await library(),task=pdf.getDocument({...options,data:bytes.slice()}),full=await deadline(task.promise,30000,'PDF 전환 지연');
     if(!closed){const oldTask=loadingTask;doc=full;loadingTask=task;rangeOpened=false;prepared.clear();setTimeout(()=>oldTask?.destroy?.()?.catch?.(()=>{}),10000);if(!busy)prepareTimer=setTimeout(async()=>{const n=renderNumber;await prepareNext(pageNo+1,n);await prepareNext(pageNo-1,n);},0);}
    }catch{}
   }
   binding={ownerId:owner,songId,scoreId,r2Key:score.r2Key,pdfHash};
   imported=await attachedInk(doc,binding);current();if(closed)return;
   readNotes();
   if(savedView?.pdfHash&&savedView.pdfHash!==pdfHash){
    pageNo=1;zoom=1;zoomValue();await renderPage();current();if(closed)return;
   }
   ready=true;stage.dataset.viewOnly='false';uploadPictures();rememberView();saveState('필기 준비됨','local');svg.style.pointerEvents=performance?'none':'';svg.dataset.tool=tool;
   // Memo text is measured to wrap it: once the app font is in, lay it out again with the real widths.
   document.fonts?.load?.('400 16px Pretendard').then(()=>{if(!closed)paint();}).catch(()=>{});
   visionAsked=window.VzipR2.scoreVisionAvailable?.().then(result=>{if(closed)return;visionAvailable=!!result.available;syncVisionTools();paint();}).catch(()=>{if(!closed)syncVisionTools();});
   el.querySelector('[data-ink-prev]').disabled=pageNo<=1;el.querySelector('[data-ink-next]').disabled=pageNo>=doc.numPages;
   el.querySelector('[data-ink-first]').disabled=pageNo<=1;el.querySelector('[data-ink-last]').disabled=pageNo>=doc.numPages;
   paint();
   const old=(VZ.db.scoreAnnotations||[]).some(s=>s.ownerId===owner&&s.scoreId===scoreId&&s.r2Key===score.r2Key&&s.pdfHash!==pdfHash);
   say(old?'PDF 내용이 바뀌어 이전 버전 필기는 겹쳐 표시하지 않아요. 이전 필기 기록은 유지돼요.':'필기 준비됨 · 한 획씩 이 기기에 자동 저장');
  }catch(e){if(!closed&&e.name!=='AbortError'){say('악보를 열지 못했어요: '+e.message+' · 원본 PDF 열기를 눌러 확인해 주세요.',true);el.querySelector('[data-ink-original-quick]').hidden=!el.querySelector('[data-ink-original-quick]').hasAttribute('href');}}
 })();
 return sheet;
};
// The recovery copy is read before anything is drawn: wait for it once (only the first open right after start can).
{const open=VZ.openScoreInk;VZ.openScoreInk=(...args)=>{const store=window.VzipDeviceStore;return !store||store.loaded()?open(...args):store.ready().then(()=>open(...args));};}
})();
