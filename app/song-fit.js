/* 곡 맞춤 오늘의 연습 — the browser half (VZ.songFit). The model, the basis row and the rules are app/song-fit-model.js
 * (window.VzipSongFit); app/practice-set.js shows the switch at the top of 오늘의 연습 and builds the set with it.
 *   VZ.songFit.peek(songId)   → the song read for the set (VzipSongFit.analyse / rangeOnly with songId, version, transpose),
 *                               {none:true} (nothing to go by: 기초 is used), or undefined while it is being read
 *   VZ.songFit.load(songId)   → Promise of the same (read once and kept in memory for this page; nothing is stored)
 *   VZ.songFit.barHtml(r, state) / bind(host, r, {onPick}) — the switch: 기초 · 레슨 곡 · 공연 곡 · 고른 곡, the song card, 바꾸기
 * What is read (never written): the song's converted score (song.scores[] with r2Key → VZ.vocalRangeLoadScore, the sung
 * part VzipScoreNotes picks, or the part the 악보 기준 음역 confirmed), moved by 내 버전 / 연습키 when app/my-score.js is
 * there (window.VzipMyScore.partFor / transposeOf — called only when present); without a converted score the song's
 * 악보 기준 음역 (song.vocalRange), else the main range of my recordings of it (VzipGrowthRange.read, the middle of them).
 * Writes: only VzipSongFit.saveBasis, inside VZ.change, on a tap (a tab, 바꾸기, a picked song, 들을 소리). */
(()=>{
'use strict';
const V=window.VZ,F=window.VzipSongFit,N=window.VzipScoreNotes;
if(!V||!F||typeof document==='undefined')return;
const esc=V.esc,list=v=>Array.isArray(v)?v:[];
const cache=new Map();
const songOf=id=>V.song?.(id)||list(V.db?.songs).find(s=>s&&s.id===id)||null;
const titleOf=id=>songOf(id)?.title||'곡';
const scoreFiles=song=>list(song?.scores).filter(s=>s&&s.id&&s.r2Key);
const cloudReady=()=>!!(window.VzipR2?.enabled?.()&&window.VzipR2.omr&&V.vocalRangeLoadScore);
const median=xs=>{const q=xs.filter(Number.isFinite).sort((a,b)=>a-b);return q.length?q[Math.floor((q.length-1)/2)]:null;};
/** The main range of my recordings of this song (the middle of each end), or null. */
function recordedRange(songId){
  try{
    const R=window.VzipGrowthRange;if(!R||!V.growthDataset)return null;
    const takes=list(V.growthDataset(V.media?.cached?.()||[]).forRange()?.takes).filter(t=>t&&t.songId===songId);
    const rows=takes.map(t=>R.read(t.a)).filter(x=>x&&x.mainLow!=null&&x.mainHigh!=null);
    return rows.length?{low:median(rows.map(x=>x.mainLow)),high:median(rows.map(x=>x.mainHigh))}:null;
  }catch(error){console.error(error);return null;}
}
// The cloud coming up later (sign-in) reads the song again: a song read while it was off is not kept as 'no score'.
const sigOf=song=>[cloudReady()?'c':'',song.id,scoreFiles(song).map(s=>s.id).join(','),song.vocalRange?.scoreId||'',song.vocalRange?.partId||'',song.vocalRange?.lowMidi||'',song.vocalRange?.highMidi||'',
  window.VzipMyScore?(()=>{try{return String(window.VzipMyScore.transposeOf(V.db,song.id)||0);}catch{return '';}})():''].join('|');
/** Read one song for the set. */
async function read(song){
  const My=window.VzipMyScore,ref=song.vocalRange?.source==='score'?song.vocalRange:null;
  if(scoreFiles(song).length&&cloudReady()&&N){
    const ordered=[...scoreFiles(song)].sort((a,b)=>(b.id===ref?.scoreId)-(a.id===ref?.scoreId));
    for(const score of ordered.slice(0,4)){
      try{
        const loaded=await V.vocalRangeLoadScore(score);if(!loaded?.xml)continue;
        const r=N.read(loaded.xml,{partId:ref?.scoreId===score.id?ref.partId||'':''});if(!r?.part?.events?.length)continue;
        // 내 버전 · 연습키 (app/my-score.js, when it is there): the part as I sing it, moved to my key.
        const part=My?My.partFor(V.db,song.id,score.id,r.part):r.part,shift=My?Number(My.transposeOf(V.db,song.id))||0:0;
        const a=F.analyse(part||r.part,{transpose:shift});if(!a)continue;
        return {...a,songId:song.id,scoreId:score.id,version:part&&part!==r.part?'mine':'',transposeName:shift?(shift>0?'+':'−')+Math.abs(shift):''};
      }catch(error){console.error(error);}
    }
  }
  const vr=song.vocalRange,typed=vr&&Number.isFinite(vr.lowMidi)&&Number.isFinite(vr.highMidi)?F.rangeOnly({low:vr.lowMidi,high:vr.highMidi},'score-range'):null;
  if(typed)return {...typed,songId:song.id};
  const rec=F.rangeOnly(recordedRange(song.id),'recordings');
  if(rec)return {...rec,songId:song.id};
  return {none:true,songId:song.id,why:scoreFiles(song).length?(cloudReady()?'not-converted':'offline'):'no-score'};
}
function load(songId){
  const song=songOf(songId);if(!song)return Promise.resolve({none:true,songId,why:'no-song'});
  const sig=sigOf(song),hit=cache.get(songId);
  if(hit&&hit.sig===sig)return hit.promise;
  const entry={sig,value:undefined,promise:null};
  entry.promise=read(song).catch(error=>{console.error(error);return {none:true,songId,why:'error'};}).then(v=>{entry.value=v;return v;});
  cache.set(songId,entry);
  return entry.promise;
}
function peek(songId){const song=songOf(songId);const hit=song&&cache.get(songId);return hit&&hit.sig===sigOf(song)?hit.value:undefined;}

/* ---------- the switch ---------- */
const MODE_ICON={basic:'ph-barbell',lesson:'ph-chalkboard-teacher',performance:'ph-microphone-stage',pick:'ph-music-notes'};
/** r: VzipSongFit.resolve(db, today). state: {loading, fallback (the song had nothing to go by), fit}. */
function barHtml(r,{loading=false,fallback=false,fit=null}={}){
  const modes=F.MODES.filter(m=>m!=='performance'||r.performance);
  const songFor=m=>m==='lesson'?(r.mode==='lesson'?r.songId:r.lesson[0]?.songId):m==='performance'?(r.mode==='performance'?r.songId:r.performance?.songIds[0]):m==='pick'?(r.mode==='pick'?r.songId:songOf(F.basis(V.db).pickSongId)?F.basis(V.db).pickSongId:''):'';
  const tab=m=>{const id=songFor(m),on=r.mode===m,sub=m==='basic'?'기본기 그대로':id?titleOf(id):m==='pick'?'곡 고르기':m==='lesson'?'레슨 곡 없음':'';
    return '<button type="button" class="sfit-tab" role="tab" data-basis="'+m+'" aria-selected="'+on+'"'+(m==='lesson'&&!r.lesson.length?' data-empty':'')+'><i class="ph '+MODE_ICON[m]+'" aria-hidden="true"></i><b>'+esc(F.MODE_TITLE[m])+'</b><small>'+esc(sub)+'</small></button>';};
  let card='';
  if(r.mode!=='basic'&&r.songId){
    const line=fit&&!fit.none?F.cardLine(r,fit,{transposeName:fit.transposeName||''}):F.cardLine(r,null);
    const said=loading?'악보를 읽고 있어요…':fallback?'이 곡은 악보가 없어서 기초로 해요':fit?.rangeOnly?'악보가 없어서 이 곡 음역으로 목 풀기·사이렌만 맞춰요':'이 곡에 맞춰 음역·조성·긴 음·리듬을 골랐어요';
    card='<div class="sfit-card'+(fallback?' is-fallback':'')+'" data-basis-card data-mode="'+r.mode+'"><div class="sfit-card-copy"><small>'+esc(F.MODE_TITLE[r.mode])+(line?' · '+esc(line):'')+'</small><strong data-basis-song>'+esc(titleOf(r.songId))+'</strong>'+
      '<p class="sfit-card-note" data-basis-note'+(loading?' role="status"':'')+'>'+esc(said)+'</p></div>'+
      (F.choicesOf(V.db,V.today(),r.mode).length>1||r.mode==='pick'?'<button type="button" class="pset-chip sfit-change" data-basis-change>바꾸기</button>':'')+'</div>';
  }else if(r.mode==='pick')card='<div class="sfit-card" data-basis-card data-mode="pick"><div class="sfit-card-copy"><strong>어떤 곡에 맞출까요?</strong><p class="sfit-card-note">곡을 고르면 그 곡에 맞춰 오늘의 연습을 만들어요.</p></div><button type="button" class="pset-chip sfit-change" data-basis-change>곡 고르기</button></div>';
  return '<div class="sfit" data-basis-bar><p class="sfit-head">무엇에 맞춰 연습할까요?</p><div class="sfit-tabs" role="tablist" aria-label="연습 기준">'+modes.map(tab).join('')+'</div>'+card+'</div>';
}
/** Write the choice (on a tap only). false when it could not be saved. */
function save(fields){
  if(!V.change(db=>{F.saveBasis(db,fields);},{silent:true})){V.toast('저장하지 못했어요. 다시 시도해 주세요.','error');return false;}
  return true;
}
/** The 바꾸기 sheet: the songs of the mode (고른 곡: every song) — the choice is kept when one is pressed. */
function pickSheet(mode,current,done){
  const ids=F.choicesOf(V.db,V.today(),mode);
  if(!ids.length){V.toast(mode==='pick'?'곡을 먼저 추가해 주세요.':'고를 곡이 없어요.');return;}
  const r=F.resolve(V.db,V.today());
  const sub=id=>{
    if(mode==='lesson'){const l=r.lesson.find(x=>x.songId===id);return l?'레슨 '+Number(l.date.slice(5,7))+'.'+Number(l.date.slice(8,10)):'';}
    if(mode==='performance')return r.performance?.title||'';
    return '';
  };
  V.sheet({title:mode==='pick'?'맞출 곡 고르기':F.MODE_TITLE[mode]+' 바꾸기',variant:'page',
    body:'<div class="sfit-pick" role="list" data-basis-pick>'+ids.map(id=>'<button type="button" class="sfit-pick-row" role="listitem" data-pick-song="'+esc(id)+'" aria-pressed="'+(id===current)+'"><span><strong>'+esc(titleOf(id))+'</strong>'+(sub(id)?'<small>'+esc(sub(id))+'</small>':'')+'</span>'+(id===current?'<i class="ph ph-check" aria-hidden="true"></i>':'<i class="ph ph-caret-right" aria-hidden="true"></i>')+'</button>').join('')+'</div>',
    onMount:(el,close)=>{
      el.querySelectorAll('[data-pick-song]').forEach(b=>b.onclick=()=>{if(save({mode,songId:b.dataset.pickSong})){close();done?.();}});
    }});
}
/** Wire the switch. done(): the set is built again (after a choice was kept). */
function bind(host,r,done){
  host.querySelectorAll('[data-basis]').forEach(b=>b.onclick=()=>{
    const m=b.dataset.basis;
    if(m===r.mode&&m!=='pick')return;
    if(m==='basic'){if(save({mode:'basic'}))done();return;}
    if(m==='lesson'){if(!r.lesson.length)return V.toast('레슨 기록에 곡이 없어요. 레슨에 곡을 적으면 고를 수 있어요.');if(save({mode:'lesson',songId:r.lesson[0].songId}))done();return;}
    if(m==='performance'){if(!r.performance)return;if(save({mode:'performance',songId:r.performance.songIds[0]}))done();return;}
    // 고른 곡: the song picked before, else the list (nothing is kept until a song is pressed).
    const before=F.basis(V.db).pickSongId,known=before&&songOf(before)&&!songOf(before).archived;
    if(m==='pick'&&r.mode!=='pick'&&known){if(save({mode:'pick',songId:before}))done();return;}
    pickSheet('pick',r.mode==='pick'?r.songId:'',done);
  });
  host.querySelector('[data-basis-change]')?.addEventListener('click',()=>pickSheet(r.mode,r.songId,done));
}
V.songFit={peek,load,barHtml,bind,save,titleOf};
})();
