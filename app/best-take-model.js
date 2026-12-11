/* 베스트 테이크 후보 (owner, 2026-11-26; 2026-11-30 more signals): of one song's recordings, the ones most worth hearing
 * first — so 대표 테이크 is chosen by ear from three, not from a list of hundreds. Pure (tests/best-take-model.test.cjs).
 * It only SUGGESTS; the person listens and picks (nothing here is saved).
 *
 * Who takes part: takes with a reliable analysis (the caller's `reliable`), an 음정 value and at least 10 s of voice
 * (analysis.metrics.voicedSeconds). Lesson and performance takes are candidates like any other.
 *
 * Score (lower is better), one take against the others of the same song:
 *   측정       the mean rank (0 = best … 1 = worst) on 음정 오차 (intonation.meanAbsCents), 지속음 흔들림
 *             (stability.wobbleCents) and 프레이즈 길이 (breath.medianPhrase, longer is better) — each measure only when
 *             two or more takes have it.
 *   내 만족도   the take's own rating (1–5, the 녹음 screen's 내 만족도 = media.rating): (3 − rating) × 0.08.
 *   듣고 고르기  listening verdicts (comparisonReports kind 'listen-verdict', overall first|second; 비슷함 counts for
 *             neither): −0.15 per pair the take won, +0.15 per pair it lost, at most ±0.45 in all.
 *   최근       up to 0.02 off for the newest take, so near-ties go to the newer one (exact ties too).
 * Each pick says why in plain words: what it measured best at, how often it won when heard, its rating (4–5 only). */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.VzipBestTake=api;})(typeof self!=='undefined'?self:globalThis,()=>{
'use strict';
const num=v=>Number.isFinite(Number(v))&&v!==null&&v!==''?Number(v):null;
const MIN_VOICED=10,RATING_STEP=.08,VERDICT_STEP=.15,VERDICT_CAP=.45,RECENT=.02;
const MEASURES=[
  {id:'intonation',get:a=>num(a?.metrics?.intonation?.meanAbsCents),dir:-1,best:'가까운 반음에 가장 가까워요',show:v=>'음정 오차 ±'+(Math.round(v*10)/10)+' cent'},
  {id:'stability',get:a=>num(a?.metrics?.stability?.wobbleCents),dir:-1,best:'소리가 가장 덜 흔들려요',show:v=>'흔들림 ±'+(Math.round(v*10)/10)+' cent'},
  {id:'phrase',get:a=>num(a?.metrics?.breath?.medianPhrase),dir:1,best:'프레이즈를 가장 길게 이어요',show:v=>'프레이즈 '+(Math.round(v*10)/10)+'초'}];
/** The takes that can be recommended at all (see the header). */
function eligible(takes,{reliable=()=>true}={}){
  return (Array.isArray(takes)?takes:[]).filter(m=>{try{
    if(!m||!m.analysis||!reliable(m)||MEASURES[0].get(m.analysis)==null)return false;
    const voiced=num(m.analysis.metrics?.voicedSeconds);return voiced!=null&&voiced>=MIN_VOICED;
  }catch{return false;}});
}
/** A take's own 만족도, 1–5, or 0. */
const ratingOf=m=>{const r=Math.round(Number(m?.rating));return r>=1&&r<=5?r:0;};
/** Pairs won and lost per take id, from listening verdicts (any judge; deleted rows are the caller's to leave out). */
function tally(verdicts){
  const out=new Map(),add=(id,k)=>{const t=out.get(id)||{wins:0,losses:0};t[k]++;out.set(id,t);};
  for(const v of Array.isArray(verdicts)?verdicts:[]){
    if(!v||(v.kind&&v.kind!=='listen-verdict')||!v.firstId||!v.secondId||v.firstId===v.secondId)continue;
    if(v.overall==='first'){add(v.firstId,'wins');add(v.secondId,'losses');}
    else if(v.overall==='second'){add(v.secondId,'wins');add(v.firstId,'losses');}
  }
  return out;
}
/** takes: [{id, created, rating, analysis, …}] of ONE song; verdicts: that song's listen-verdict rows.
 * → [{take, score, reasons:[…], values:'…', wins, losses, rating}] best first (max `limit`; none under two takes). */
function pick(takes,{reliable=()=>true,limit=3,verdicts=[]}={}){
  const pool=eligible(takes,{reliable});
  if(pool.length<2)return [];
  const ranks=new Map(pool.map(m=>[m.id,[]])),bestOf=new Map(pool.map(m=>[m.id,[]]));
  for(const d of MEASURES){
    const has=pool.map(m=>({m,v:d.get(m.analysis)})).filter(x=>x.v!=null);
    if(has.length<2)continue;
    const sorted=has.slice().sort((a,b)=>d.dir*(b.v-a.v));               // best first
    sorted.forEach(x=>{
      const same=sorted.map((y,i)=>y.v===x.v?i:-1).filter(i=>i>=0),r=same.reduce((a,b)=>a+b,0)/same.length;
      ranks.get(x.m.id).push(r/(sorted.length-1));
      if(x.v===sorted[0].v)bestOf.get(x.m.id).push(d.best);
    });
  }
  const heard=tally(verdicts),when=m=>Number(m.created)||0;
  const oldest=Math.min(...pool.map(when)),span=Math.max(...pool.map(when))-oldest;
  return pool.map(m=>{
    const r=ranks.get(m.id),measured=r.length?r.reduce((a,b)=>a+b,0)/r.length:1;
    const rating=ratingOf(m),{wins=0,losses=0}=heard.get(m.id)||{};
    const score=measured+(rating?(3-rating)*RATING_STEP:0)+Math.max(-VERDICT_CAP,Math.min(VERDICT_CAP,(losses-wins)*VERDICT_STEP))-(span?(when(m)-oldest)/span*RECENT:0);
    const reasons=[...bestOf.get(m.id)];
    if(wins)reasons.push('듣고 고르기에서 '+wins+'번 이겼어요'+(losses?' ('+losses+'번 짐)':''));
    if(rating>=4)reasons.push('내 만족도 '+rating);
    return {take:m,score,reasons,wins,losses,rating,values:MEASURES.map(d=>{const v=d.get(m.analysis);return v==null?'':d.show(v);}).filter(Boolean).join(' · ')};
  }).sort((a,b)=>a.score-b.score||when(b.take)-when(a.take)).slice(0,limit);
}
return {pick,eligible,tally,MEASURES,MIN_VOICED};
});
