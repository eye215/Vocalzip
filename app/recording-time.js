/* 곡 녹음 → 연습 시간: keeps the automatic practice rows of app/recording-time-model.js in step with the recordings —
 * after the recordings change (saved, imported, edited, deleted, synced) and after practice records change (time
 * entered for a song that day takes over). Each run is idempotent: nothing to change, nothing written. */
(()=>{
'use strict';
const V=window.VZ,M=V?.media,T=window.VzipRecordingTime;
if(!V||!M||!T||typeof window==='undefined')return;
/** A song's practice recording: linked to a song, kind 연습, category 곡 녹음, not a take of 오늘의 연습, with a length. */
const eligible=item=>{
  try{
    if(!item?.songId||!(Number(item.durationSeconds)>0))return false;
    if(M.occasion(item)!=='practice'||M.isPerformance?.(item)||M.recordingCategory(item)!=='song')return false;
    return !M.owner?.(item)?.practice?.practiceSetId;
  }catch{return false;}
};
let timer=0,running=false,restoredFor='';
/* 지난 녹음 복구 (owner 2026-11-30: "기존에 있던 녹음들도 연습 자동으로 묶어"). Once per page and account, when the list is
 * the whole list (read in full from the cloud, no error) and the records have been merged with the cloud: the takes of
 * days whose automatic row was tombstoned before the hotfix get their length back as ONE row per day and song
 * (VzipRecordingTime.restorePlan: typed time wins, each take counted once), in one VZ.change, with one notice and
 * 되돌리기 for the whole run (undoRestore: kept at 0 minutes, never restored again on any device). Never on a partial,
 * signed-out or offline list. */
function restoreReady(items){
  try{return !!items.length&&!!window.vzipCloudSignedIn?.()&&!!window.vzipCloudSynced?.()&&!M.cloudError?.()&&!window.VzipAccountScope?.leaving;}catch{return false;}
}
function restoreNotice(n,run){
  document.querySelector('[data-rectime-restore]')?.remove();
  const el=document.createElement('div');
  // Not a .toast: another toast must not take its 되돌리기 away. It looks like one, a little higher.
  el.className='vz-rectime-toast';el.setAttribute('role','status');el.dataset.rectimeRestore='';
  const b='style="flex:none;min-width:44px;min-height:44px;padding:0 8px;border:0;background:none;color:inherit;font:inherit;font-weight:800;cursor:pointer"';
  el.style.cssText='position:fixed;left:50%;bottom:calc(var(--nav-h,64px) + var(--safe-b,0px) + 70px);translate:-50% 0;z-index:var(--vz-z-toast,1000);width:max-content;max-width:calc(100% - 32px);display:flex;align-items:center;gap:4px;padding:4px 4px 4px 16px;border-radius:14px;background:var(--ink,#1D1B26);color:var(--bg,#fff);font-size:14px;font-weight:600;box-shadow:0 8px 24px rgba(0,0,0,.2)';
  el.innerHTML='<span style="flex:1;min-width:0">지난 녹음 '+n+'개를 연습 시간에 넣었어요</span><button type="button" data-rectime-undo '+b+'>되돌리기</button><button type="button" data-rectime-close aria-label="닫기" '+b+'>✕</button>';
  document.body.append(el);
  const timer=setTimeout(()=>el.remove(),15000);
  el.querySelector('[data-rectime-close]').onclick=()=>{clearTimeout(timer);el.remove();};
  el.querySelector('[data-rectime-undo]').onclick=()=>{
    clearTimeout(timer);el.remove();
    if(V.change(db=>{T.undoRestore(db,run);},{silent:true})){V.softRender?.();V.toast('지난 녹음을 연습 시간에서 다시 뺐어요. 녹음은 그대로예요.');}
  };
}
function restore(items,recs){
  const owner=window.vzipCloudUserId?.()||'';
  if(!owner||restoredFor===owner||!restoreReady(items))return;
  restoredFor=owner;
  const run='r'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
  const rows=T.restorePlan(V.db,recs,{run});
  if(!rows.length)return;
  let wrote=[];
  if(!V.change(db=>{
    // Again on the records as they are now; still none of these ids may exist.
    const fresh=T.restorePlan(db,recs,{run});wrote=fresh;T.apply(db,{rows:fresh});
  },{silent:true})||!wrote.length)return;
  V.softRender?.();
  restoreNotice(wrote.reduce((n,r)=>n+(Array.isArray(r.mediaIds)?r.mediaIds.length:0),0),run);
}
/** Works on the list the app already read (it never reads the recordings again itself). An empty list is "not read
 *  yet" — nothing is removed then. */
let quiet=null;
async function run(){
  if(running||window.VzipAccountScope?.leaving)return;running=true;
  try{
    const items=M.cached?.()||[];if(!items.length)return;
    const recs=items.filter(eligible).map(m=>({id:m.id,songId:m.songId,date:M.dateOf(m),seconds:Number(m.durationSeconds)}));
    // The same recordings (ids, songs, dates, lengths) and the same record as the last pass that had nothing to do: the
    // plan would be empty again, so it is not worked out again (it went through every recording each time the list was read).
    const sig=V.dataRev?JSON.stringify(recs):'';
    const same=!!sig&&quiet&&quiet.db===V.db&&quiet.rev===V.dataRev()&&quiet.sig===sig;
    if(!same){
     const p=T.plan(V.db,recs);
     if((p.rows.length||p.remove.length)&&V.change(db=>{T.apply(db,p);},{silent:true}))V.softRender?.();
     quiet=!p.rows.length&&!p.remove.length&&V.dataRev?{db:V.db,rev:V.dataRev(),sig}:null;
    }
    const idle=window.requestIdleCallback||(fn=>setTimeout(fn,200));
    if(restoredFor!==(window.vzipCloudUserId?.()||'')&&restoreReady(items))idle(()=>{try{const now=M.cached?.()||[];if(now===items)restore(items,recs);else soon(500);}catch(error){console.error(error);}});
  }catch(error){console.error(error);}
  finally{running=false;}
}
const soon=(ms=2500)=>{clearTimeout(timer);timer=setTimeout(run,ms);};
V.recordingTime={run,eligible};
// After the app reads the list (any screen), and after practice records change.
const list=M.list;if(typeof list==='function')M.list=async(...args)=>{const out=await list.apply(M,args);soon();return out;};
window.addEventListener('vzip:data-changed',()=>soon());
// The records merged with the cloud (the first sync of this page): 지난 녹음 복구 may run now.
window.addEventListener('vzip:cloud-synced',()=>soon(1000));
window.VzipAccountScope?.beforeLeave?.(()=>{restoredFor='';});
soon(4000);
})();
