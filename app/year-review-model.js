/* 한 해 돌아보기 (성장 › 리포트 › <YYYY> 돌아보기, owner 2026-12-15): the year in numbers from what the app already keeps,
 * next to what the person writes (app/journal-model.js saveYear keeps that). Pure: no DOM, storage or network; also loaded
 * by Node tests (tests/year-review-model.test.cjs).
 *
 *   1 연습 시간      time entries (VZ.timeEntries: practice records, deduped, deleted left out) of the year
 *   2 무대           my performances: each session I appeared in (not cancelled), else the start day
 *   3 가장 좋았던 녹음 per song, the 1순위 of that year's takes measured against each other (app/best-take-model.js:
 *                   음정 오차 · 흔들림 · 프레이즈, my rating, 듣고 고르기); songs are never ranked against each other.
 *                   Below it the takes I rated 4–5 (the app keeps sound, not video)
 *   4 레슨           done lessons of the year, by month: how many, and how long (start–end times the lesson has)
 *   5 많이 는 것      연초 against 연말 (owner 2026-12-15 "연초 연말로 나누자"): per song, a take of 1–3월 against one of
 *                   10–12월 (the same 성장 verdict, made from those takes only); a song not sung in both is left out (참고값)
 *   6 아직 못 푼 고민 디렉션 기록 problems not 안정화 (picked), or written
 *   7 자신 있는 곡 · 내년에 하고 싶은 곡 (picked from my songs; next year may be written too)
 *   8 2027 실천 계획 · 9 나에게 해주고 싶은 말 (written)
 * Nothing here guesses: a section without records says so. */
(function(root,factory){const api=factory();root.VzipYearReview=api;if(typeof module==='object'&&module.exports)module.exports=api;})(typeof window==='object'?window:globalThis,function(){
'use strict';
const list=v=>Array.isArray(v)?v:[];
const num=v=>{const n=Number(v);return Number.isFinite(n)?n:0;};
const inYear=(date,year)=>typeof date==='string'&&date.slice(0,4)===String(year)&&/^\d{4}-\d{2}-\d{2}/.test(date);
const monthOf=date=>Number(date.slice(5,7))-1;
const KIND={audition:'오디션',performance:'공연'};
/** Minutes as words: "12시간 30분" · "45분" · "0분". */
function hours(minutes){
 const m=Math.round(num(minutes)),h=Math.floor(m/60),r=m%60;
 return h?h+'시간'+(r?' '+r+'분':''):r+'분';
}
/** Minutes as hours with one decimal, for the small month labels (owner 2026-12-15 "3.4시간 이런식으로"): 204 → "3.4",
 * 120 → "2", 0 → "". The unit is written once above the bars. */
function hoursDecimal(minutes){
 const m=Math.round(num(minutes));if(m<=0)return '';
 const h=Math.round(m/6)/10;return h>0?String(h):'0.1';
}
function practice(entries,year){
 const rows=list(entries).filter(e=>e&&inYear(e.date,year)&&num(e.minutes)>0);
 const byMonth=Array(12).fill(0),days=new Set();
 for(const e of rows){byMonth[monthOf(e.date)]+=num(e.minutes);days.add(e.date.slice(0,10));}
 const total=byMonth.reduce((a,b)=>a+b,0),top=total?byMonth.indexOf(Math.max(...byMonth)):-1;
 return {minutes:Math.round(total),days:days.size,byMonth:byMonth.map(Math.round),topMonth:top>=0?top+1:null};
}
/** minutesOf(lesson): its length from its times, 0 when not written (VzipRecordWeek.lessonMinutes). Lessons without
 * times are counted in 번 but not in 시간; `timed` says how many had them, so the screen can say so. */
function lessons(rows,year,minutesOf=()=>0){
 const done=list(rows).filter(l=>l&&(l.status||'done')==='done'&&inYear(l.date,year));
 const byMonth=Array(12).fill(0),minutesByMonth=Array(12).fill(0);let timed=0;
 for(const l of done){
  const i=monthOf(l.date);byMonth[i]++;
  let m=0;try{m=num(minutesOf(l));}catch{m=0;}
  if(m>0){minutesByMonth[i]+=m;timed++;}
 }
 return {count:done.length,byMonth,minutes:Math.round(minutesByMonth.reduce((a,b)=>a+b,0)),minutesByMonth:minutesByMonth.map(Math.round),timed};
}
function stages(shows,year,songTitle=()=>''){
 const items=[];
 for(const p of list(shows)){
  if(!p||p.status==='cancelled')continue;
  const sessions=list(p.sessions);
  const dates=sessions.length?sessions.filter(s=>s&&s.status!=='cancelled'&&s.appeared!==false&&inYear(s.date,year)).map(s=>s.date)
   :inYear(p.start,year)?[p.start]:[];
  if(!dates.length)continue;
  const songs=[...new Set(list(p.songLinks).map(l=>l&&songTitle(l.songId)).concat(list(p.songIds).map(songTitle)).filter(Boolean))];
  items.push({id:String(p.id),title:String(p.title||KIND[p.kind]||'무대'),kind:KIND[p.kind]||'',role:String(p.role||''),venue:String(p.venue||''),dates:[...new Set(dates)].sort(),songs});
 }
 items.sort((a,b)=>a.dates[0].localeCompare(b.dates[0]));
 return {count:items.reduce((n,x)=>n+x.dates.length,0),shows:items.length,items};
}
/** media: [{id, date, rating, title}] of this account (deleted left out by the caller). Rated 4–5, best first. */
function liked(media,year,max=5){
 const rows=list(media).filter(m=>m&&inYear(m.date,year)&&num(m.rating)>=4)
  .sort((a,b)=>num(b.rating)-num(a.rating)||String(b.date).localeCompare(String(a.date)));
 return {count:rows.length,items:rows.slice(0,max).map(m=>({id:String(m.id),date:m.date.slice(0,10),rating:num(m.rating),title:String(m.title||'녹음')}))};
}
/** best: per song, the 1순위 of its takes of the year. media: full recordings; pick(list) → [{take, values, reasons}]
 * (VzipBestTake.pick with limit 1). Songs with the most measured takes first; up to `max`. */
function bestOfYear(media,{year,pick,dateOf=m=>m.date,title=()=>'',max=5}={}){
 if(typeof pick!=='function')return [];
 const bySong=new Map();
 for(const m of list(media)){if(!m||!m.songId||!inYear(String(dateOf(m)||''),year))continue;if(!bySong.has(m.songId))bySong.set(m.songId,[]);bySong.get(m.songId).push(m);}
 const out=[];
 for(const [songId,takes] of bySong){
  let top=null;try{top=pick(takes)[0]||null;}catch{top=null;}
  if(!top||!top.take)continue;
  out.push({songId:String(songId),title:String(title(songId)||'곡'),id:String(top.take.id),date:String(dateOf(top.take)||'').slice(0,10),
   values:String(top.values||''),reasons:list(top.reasons).map(String),takes:takes.filter(t=>t&&t.analysis).length});
 }
 return out.sort((a,b)=>b.takes-a.takes||a.title.localeCompare(b.title,'ko')).slice(0,max);
}
/** 연초 1–3월 · 연말 10–12월 of the year. */
const EARLY=[1,3],LATE=[10,12];
const monthIn=(date,year,[a,b])=>inYear(date,year)&&monthOf(date)+1>=a&&monthOf(date)+1<=b;
/** 'early' · 'late' · '' for a take's day. */
function season(date,year){return monthIn(date,year,EARLY)?'early':monthIn(date,year,LATE)?'late':'';}
/** verdicts: [{songId, firstDate, lastDate, ...}] made from 연초 and 연말 takes only; the ones whose pair really is
 * 연초 → 연말 (both ends can fall in one season when the other season's takes could not be measured the same way). */
function yearEnds(verdicts,year){return list(verdicts).filter(v=>v&&season(String(v.firstDate||''),year)==='early'&&season(String(v.lastDate||''),year)==='late');}
/** aggregate: VzipGrowthMetrics.aggregate rows. Judged measures that were compared, most "좋아진 곡" over "아쉬운 곡" first. */
function growth(aggregate){
 const rows=list(aggregate).filter(x=>x&&x.judged&&num(x.compared)>0)
  .map(x=>({id:x.id,title:x.title,better:num(x.better),worse:num(x.worse),similar:num(x.similar)+num(x.mixed)+num(x.changed),compared:num(x.compared)}))
  .sort((a,b)=>(b.better-b.worse)-(a.better-a.worse)||b.better-a.better);
 const top=rows.find(x=>x.better>x.worse)||null;
 return {rows,top,songs:Math.max(0,...rows.map(x=>x.compared))};
}
/** problems: [{id, title, status, statusName}] — the ones not 안정화 are the candidates. */
const concerns=rows=>list(rows).filter(x=>x&&x.id&&x.title&&x.status!=='stable');
/** songs: [{id, title}] live; media of the year: how many takes each has, most first (then by title). */
function songChoices(songs,media,year){
 const n=new Map();for(const m of list(media))if(m&&m.songId&&inYear(m.date,year))n.set(m.songId,(n.get(m.songId)||0)+1);
 return list(songs).filter(s=>s&&s.id&&s.title).map(s=>({id:String(s.id),title:String(s.title),takes:n.get(s.id)||0}))
  .sort((a,b)=>b.takes-a.takes||a.title.localeCompare(b.title,'ko'));
}
function build(input={}){
 const year=input.year,title=input.songTitle||(()=>'');
 return {year,practice:practice(input.entries,year),stages:stages(input.shows,year,title),liked:liked(input.media,year),best:list(input.best),
  lessons:lessons(input.lessons,year,input.lessonMinutes),growth:{...growth(input.ends?.rows),pairs:list(input.ends?.songs)},concerns:concerns(input.problems),songs:songChoices(input.songs,input.media,year)};
}
return {hours,hoursDecimal,practice,lessons,stages,liked,bestOfYear,season,yearEnds,growth,concerns,songChoices,build};
});
