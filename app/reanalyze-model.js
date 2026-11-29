/* 옛 분석 다시 하기 — which recordings to analyse again, for every song at once (the screen is app/reanalyze-old.js).
 * Pure (no DOM, no storage, nothing saved): give it the media list and the records (db), read the answer.
 *
 * The rule is 곡 분석's own (app/vocal-lab.js, 이전 방식으로 분석된 녹음 … 다시 분석): a recording with a measured analysis
 * (analysis.metrics) that is not detailed (VzipGrowthMetrics.hasDetail false). Two reasons, the words of 분석 기준:
 *   'v1'      이전 분석 (v1) — analysis.v below 2 (growth-metrics-model's reason 'v1')
 *   'detail'  세부 측정 없음 — v2 without the phrase / pitch-band rows (reason 'reanalyze')
 * Which recordings: the takes the "늘었나" verdicts count (VzipGrowthDataset.verdictRule({practice}) — song recordings,
 * with the 연습 녹음 포함 switch also 연습실 · 트레이닝 takes). A recording in the deleted list never counts.
 * A recording this device cannot analyse is not dropped: it is listed with why (WHY), as 'MR로 다시 분석' does:
 *   'no-file'      neither a file on this device nor a cloud copy
 *   'video-local'  a video kept only on this device (the analysis does not read it)
 *   'too-big'      over 250MB (app/analysis.js refuses larger files)
 *
 *   VzipReanalyze.plan(media, db, {practice, dataset, isVideo, title}) →
 *     {items, runnable, blocked, total, byReason:{v1, detail}, bySong:[{songId, title, total, v1, detail, blocked}], seconds}
 *   item = {m, id, songId, reason, why}   (why '' = can run here)
 *   VzipReanalyze.eligible(m) / reasonOf(m) / whyNot(m, {isVideo}) / estimate(list) / minutes(seconds) */
(function(root,factory){
'use strict';
const node=typeof module==='object'&&module.exports;
const api=factory(()=>root.VzipGrowthMetrics||(node?require('./growth-metrics-model.js'):null),()=>root.VzipGrowthDataset||(node?require('./growth-dataset.js'):null));
if(node)module.exports=api;else root.VzipReanalyze=api;
})(typeof self!=='undefined'?self:globalThis,(metrics,dataset)=>{
'use strict';
const MAX_BYTES=250*1024*1024;
const REASONS={v1:'이전 분석 (v1)',detail:'세부 측정 없음'};
const WHY={'no-file':'이 기기에도 클라우드에도 파일이 없어요','video-local':'이 기기에만 있는 영상은 분석이 읽지 못해요','too-big':'250MB가 넘는 파일이에요'};
/** 곡 분석's analysis(m): the saved summary when it has measurements. */
const analysis=m=>m?.analysis?.metrics?m.analysis:null;
/** 곡 분석's predicate: analysed, and not with the detail the growth rules need. */
const eligible=m=>{const a=analysis(m);return !!a&&!metrics().hasDetail(a);};
const reasonOf=m=>!(analysis(m)?.v>=2)?'v1':'detail';
/** A file on this device (the bytes kept in IndexedDB), as VZ.media.blobOf finds one. */
const onDevice=m=>!!m&&((m.blob!=null&&typeof m.blob==='object')||(m.bytes!=null&&typeof m.bytes==='object'));
const videoOf=m=>String(m?.type||'').startsWith('video/');
/** '' when this device can analyse the recording, else the reason (WHY). The rule of 'MR로 다시 분석' (skipWhy). */
function whyNot(m,{isVideo=videoOf}={}){
 if(!onDevice(m)&&!m?.cloud)return 'no-file';
 if(isVideo(m)&&!m.cloud)return 'video-local';
 if((Number(m.size)||0)>MAX_BYTES)return 'too-big';
 return '';
}
/* Rough time on a phone: decoding + the analysis worker grow with the length; a cloud file is downloaded first.
 * (MR로 다시 분석 measured about 1.6 s + 0.018 s per second of recording on a computer; a phone is slower.) */
const lengthOf=m=>Math.min(900,Number(m?.durationSeconds)||Number(m?.analysis?.seconds)||180);
const estimate=list=>Math.round((list||[]).reduce((s,m)=>s+3+0.03*lengthOf(m)+(onDevice(m)?0:4),0));
const minutes=s=>s<50?'1분 안쪽':'약 '+Math.max(1,Math.round(s/60))+'분';
const dayOf=m=>/^\d{4}-\d{2}-\d{2}$/.test(m?.recordedDate||'')?m.recordedDate:'';
function plan(media,db={},env={}){
 const D=dataset();
 const ds=env.dataset||D.build(media||[],db||{},{reliable:()=>true,...(env.isVideo?{isVideo:env.isVideo}:{}),...(env.song?{song:env.song}:{})});
 const rows=ds.pick(D.verdictRule({practice:env.practice===true})).filter(r=>!r.deleted&&eligible(r.m));
 const title=env.title||(id=>(db?.songs||[]).find(s=>s.id===id)?.title||'');
 const songs=new Map();
 for(const r of rows){
  const item={m:r.m,id:r.m.id,songId:r.songId,reason:reasonOf(r.m),why:whyNot(r.m,env),date:r.date||dayOf(r.m),created:Number(r.m.created)||0};
  let s=songs.get(r.songId);
  if(!s)songs.set(r.songId,s={songId:r.songId,title:title(r.songId)||'',total:0,v1:0,detail:0,blocked:0,items:[]});
  s.total++;s[item.reason]++;if(item.why)s.blocked++;s.items.push(item);
 }
 // Songs with the most first (then by title); in a song, oldest first — the order the run goes in.
 const bySong=[...songs.values()].sort((a,b)=>b.total-a.total||a.title.localeCompare(b.title,'ko')||String(a.songId).localeCompare(String(b.songId)));
 for(const s of bySong)s.items.sort((a,b)=>String(a.date).localeCompare(String(b.date))||a.created-b.created||String(a.id).localeCompare(String(b.id)));
 const items=bySong.flatMap(s=>s.items),runnable=items.filter(x=>!x.why),blocked=items.filter(x=>x.why);
 return {items,runnable,blocked,total:items.length,
  byReason:{v1:items.filter(x=>x.reason==='v1').length,detail:items.filter(x=>x.reason==='detail').length},
  bySong:bySong.map(({items:_,...s})=>s),seconds:estimate(runnable.map(x=>x.m))};
}
return {MAX_BYTES,REASONS,WHY,analysis,eligible,reasonOf,whyNot,onDevice,estimate,minutes,plan};
});
