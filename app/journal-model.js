/* 하루 일지 (Phase 2, T2-01 · FR-J-01/02/07/08/10/14 · 05 §3.7). Pure: no DOM, storage or network; also loaded by Node tests.
 *
 * One journal per day: {id:'journal:<YYYY-MM-DD>', date, satisfaction?, memo?, nextGoal?, links?, checklist?, created}.
 * It holds only what no other record can: the day's satisfaction, a memo, the next goal, links and small checklist items.
 * It stores NO session list, no minutes, no recording id and no analysis (00 §2, P1, P3, P4): the day's practices,
 * recordings, goals and lessons are READ by day() from where they already are.
 *
 * Writes happen only in save / remove / checklist / tomorrowGoal, called inside VZ.change after a tap. Each one keeps
 * fields this model does not know (a newer app's) on the existing row.
 *
 * Deterministic id and permanent deletion: a deleted journal leaves a tombstone that wins every merge (data-merge.js, not
 * EDIT_BEATS_DELETE). Writing that day again under the same id would vanish at the next sync, so a day whose base id is
 * tombstoned gets a new row 'journal:<date>:<time36><rand4>'. A day's journal is its newest live row with that date. */
(function(root,factory){const api=factory();root.VzipJournal=api;if(typeof module==='object'&&module.exports)module.exports=api;})(typeof window==='object'?window:globalThis,function(){
'use strict';
const node=typeof module==='object'&&module.exports;
const Time=()=>node?require('./practice-time-model.js'):globalThis.VzipPracticeTime;
const KEY='journals';
const LIMITS=Object.freeze({memo:2000,nextGoal:200,links:5,url:500,label:40,checklist:20,item:80});
const FIELDS=['satisfaction','memo','nextGoal','links','checklist'];
// 하루 만족도 (FR-J-08): its own scale, never copied from or to a practice's rating or a recording's rating.
const SATISFACTION=Object.freeze(['별로였어요','아쉬워요','보통이에요','좋았어요','아주 좋았어요']);
const list=v=>Array.isArray(v)?v:[];
const isDay=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&!Number.isNaN(Date.parse(d+'T12:00:00Z'));
const pad=n=>String(n).padStart(2,'0');
const shift=(date,n)=>{const [y,m,d]=date.split('-').map(Number),at=new Date(Date.UTC(y,m-1,d,12));at.setUTCDate(at.getUTCDate()+n);return at.getUTCFullYear()+'-'+pad(at.getUTCMonth()+1)+'-'+pad(at.getUTCDate());};
const idOf=date=>'journal:'+date;
const has=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
/** live(list): one row per id (newest updatedAt), without the ids in deleted[key]. */
function live(db,key){
 const gone=new Set(list(db?.deleted?.[key]).map(String)),out=[],at=new Map();
 for(const x of list(db?.[key])){
  if(!x||typeof x!=='object'||x.id==null)continue;
  const id=String(x.id);if(gone.has(id))continue;
  if(!at.has(id)){at.set(id,out.length);out.push(x);}
  else if((Number(x.updatedAt)||0)>(Number(out[at.get(id)].updatedAt)||0))out[at.get(id)]=x;
 }
 return out;
}
const mine=(x,date)=>x&&x.date===date&&(String(x.id)===idOf(date)||String(x.id).startsWith(idOf(date)+':'));
const newest=(a,b)=>(Number(b.updatedAt)||Number(b.created)||0)-(Number(a.updatedAt)||Number(a.created)||0);
/** The day's journal (the newest live row of that date), or null. Reading it writes nothing. */
function get(db,date){
 if(!isDay(date))return null;
 return live(db,KEY).filter(x=>mine(x,date)).sort(newest)[0]||null;
}
/** Every live journal, newest date first. */
function all(db){
 const byDay=new Map();
 for(const x of live(db,KEY)){if(!isDay(x.date)||!mine(x,x.date))continue;const y=byDay.get(x.date);if(!y||newest(y,x)>0)byDay.set(x.date,x);}
 return [...byDay.values()].sort((a,b)=>b.date.localeCompare(a.date));
}
const text=v=>typeof v==='string'?v:v==null?'':String(v);
const norm=s=>text(s).normalize('NFKC').replace(/\s+/g,' ').trim().toLowerCase();
/** Check and clean what the journal screen sends. Never cuts text: a field over its limit is an error (05 §6.3).
 * {value, errors:[{field, message}]}; value has only the fields that hold something (an empty field has no key). */
function normalize(input={}){
 const value={},errors=[],err=(field,message)=>errors.push({field,message});
 if(input.satisfaction!=null&&input.satisfaction!==''){
  const n=Number(input.satisfaction);
  if(Number.isInteger(n)&&n>=1&&n<=5)value.satisfaction=n;else err('satisfaction','만족도는 1–5 중에서 골라 주세요.');
 }
 const memo=text(input.memo).replace(/\s+$/,'');
 if(memo.trim()){if(memo.length>LIMITS.memo)err('memo','메모는 '+LIMITS.memo.toLocaleString('en-US')+'자까지 쓸 수 있어요.');else value.memo=memo;}
 const next=text(input.nextGoal).trim();
 if(next){if(next.length>LIMITS.nextGoal)err('nextGoal','다음 목표는 '+LIMITS.nextGoal+'자까지 쓸 수 있어요.');else value.nextGoal=next;}
 const links=list(input.links).map(l=>typeof l==='string'?{url:l}:l).filter(l=>l&&text(l.url).trim());
 if(links.length>LIMITS.links)err('links','링크는 '+LIMITS.links+'개까지 남길 수 있어요.');
 else if(links.length){
  const out=[];
  for(const l of links){
   const url=text(l.url).trim(),label=text(l.label).trim();
   let ok=false;try{ok=new URL(url).protocol==='https:';}catch{ok=false;}
   if(!ok||url.length>LIMITS.url){err('links','링크는 https:// 로 시작하는 주소만 남길 수 있어요.');break;}
   if(label.length>LIMITS.label){err('links','링크 이름은 '+LIMITS.label+'자까지예요.');break;}
   out.push(label?{url,label}:{url});
  }
  if(out.length===links.length)value.links=out;
 }
 const items=list(input.checklist).filter(c=>c&&text(c.text).trim());
 if(items.length>LIMITS.checklist)err('checklist','내 메모 항목은 '+LIMITS.checklist+'개까지예요.');
 else if(items.length){
  const out=[],ids=new Set();
  for(const c of items){
   const t=text(c.text).trim();
   if(t.length>LIMITS.item){err('checklist','항목은 '+LIMITS.item+'자까지 쓸 수 있어요.');break;}
   let id=text(c.id).trim()||'c'+out.length;while(ids.has(id))id+='x';ids.add(id);
   out.push({id,text:t,done:c.done===true,...(c.tag==='condition'?{tag:'condition'}:{})});
  }
  if(out.length===items.length)value.checklist=out;
 }
 return {value,errors};
}
const isEmpty=value=>!FIELDS.some(k=>has(value||{},k));
/** A fresh id for a day whose base id is tombstoned (see the header). */
function freshId(db,date,{now=Date.now(),rand=Math.random}={}){
 const gone=new Set(list(db?.deleted?.[KEY]).map(String)),base=idOf(date);
 if(!gone.has(base))return base;
 let id;do{id=base+':'+Math.floor(now).toString(36)+Math.floor(rand()*36**4).toString(36).padStart(4,'0');}while(gone.has(id));
 return id;
}
/** Write the day's journal (call inside VZ.change). input: the screen's fields. Returns the row.
 * Throws when a field is invalid, or {code:'empty'} when every field is empty (the screen asks to delete instead). */
function save(db,date,input,{now=Date.now(),rand}={}){
 if(!isDay(date))throw Error('날짜를 확인해 주세요.');
 const {value,errors}=normalize(input);
 if(errors.length)throw Error(errors[0].message);
 if(isEmpty(value)){const e=Error('비어 있는 일지는 저장하지 않아요.');e.code='empty';throw e;}
 db[KEY]=list(db[KEY]);
 const row=get(db,date);
 if(row){
  // Same row, same id: the screen's fields replace the old ones, a field left empty loses its key, and any field
  // this model does not know stays as it was.
  for(const k of FIELDS)if(has(value,k))row[k]=value[k];else delete row[k];
  return row;
 }
 const fresh={id:freshId(db,date,{now,rand}),date,...value,created:now};
 db[KEY].push(fresh);return fresh;
}
/** Delete the day's journal (all of its live rows). Practices, recordings, conditions and goals are not touched (FR-J-10).
 * The removed rows become tombstones in core.js (deleted / deletedAt). Returns how many rows were removed. */
function remove(db,date){
 if(!isDay(date))return 0;
 const before=list(db[KEY]).length;
 db[KEY]=list(db[KEY]).filter(x=>!mine(x,date));
 return before-db[KEY].length;
}
/** The day's goals (live dailyGoals of that date). */
function goalsOn(db,date){
 const gone=new Set(list(db?.deleted?.dailyGoals).map(String));
 return list(db?.dailyGoals).filter(g=>g&&g.date===date&&!gone.has(String(g.id)));
}
/** Add a 내 메모 item (FR-J-14 ④: an item with the same words as one of the day's goals is refused). Call in VZ.change. */
function addItem(db,date,words,{now=Date.now(),rand=Math.random,tag}={}){
 const t=text(words).trim();
 if(!t)throw Error('항목을 적어 주세요.');
 if(t.length>LIMITS.item)throw Error('항목은 '+LIMITS.item+'자까지 쓸 수 있어요.');
 if(goalsOn(db,date).some(g=>norm(g.title)===norm(t))){const e=Error('이미 오늘 목표에 있어요.');e.code='duplicate-goal';throw e;}
 const row=get(db,date),items=list(row?.checklist);
 if(items.some(c=>norm(c.text)===norm(t))){const e=Error('이미 있는 항목이에요.');e.code='duplicate';throw e;}
 if(items.length>=LIMITS.checklist)throw Error('내 메모 항목은 '+LIMITS.checklist+'개까지예요.');
 const id='c'+Math.floor(now).toString(36)+Math.floor(rand()*36**3).toString(36);
 const next=[...items,{id,text:t,done:false,...(tag==='condition'?{tag}:{})}];
 if(row){row.checklist=next;return row;}
 return save(db,date,{checklist:next},{now,rand});
}
/** Tick or untick a 내 메모 item. The check lives here and nowhere else (FR-J-14 ⑤). */
function setItem(db,date,itemId,done){
 const row=get(db,date),item=list(row?.checklist).find(c=>c.id===itemId);
 if(!item)return false;
 item.done=done===true;return true;
}
/** Remove one 내 메모 item. An item-only journal that becomes empty is removed with it (nothing else was in it). */
function removeItem(db,date,itemId){
 const row=get(db,date);if(!row)return false;
 const next=list(row.checklist).filter(c=>c.id!==itemId);
 if(next.length===list(row.checklist).length)return false;
 if(next.length)row.checklist=next;else delete row.checklist;
 if(isEmpty(row))remove(db,date);
 return true;
}
/** 나쁜 날 체크리스트 (FR-C-05): one tap on a suggestion keeps it as a 내 메모 item tagged 'condition' (ticked). A
 * second tap unticks it. The condition record has no check field. key: a stable key of the suggestion. */
function toggleCare(db,date,{key,text:words},{now=Date.now(),rand}={}){
 const id='care-'+key,row=get(db,date),item=list(row?.checklist).find(c=>c.id===id);
 if(item){item.done=!item.done;return item.done;}
 const t=text(words).trim();if(!t)return false;
 const items=list(row?.checklist);
 if(items.length>=LIMITS.checklist)throw Error('내 메모 항목은 '+LIMITS.checklist+'개까지예요.');
 const next=[...items,{id,text:t,done:true,tag:'condition'}];
 if(row)row.checklist=next;else save(db,date,{checklist:next},{now,rand});
 return true;
}
/** 내일 목표로 담기 (FR-J-07): the next goal becomes ONE goal of the next day (source personal, sourceId journal:<d>).
 * A second tap finds it and adds nothing. Returns {goal, added}. Never called without a tap. */
function tomorrowGoal(db,date,{uid}={}){
 const row=get(db,date),title=text(row?.nextGoal).trim();
 if(!title)throw Error('다음 연습 목표를 먼저 적어 주세요.');
 const day=shift(date,1),sourceId=idOf(date);
 const found=goalsOn(db,day).find(g=>g.sourceId===sourceId&&g.source==='personal');
 if(found)return {goal:found,added:false};
 db.dailyGoals=list(db.dailyGoals);
 const order=Math.max(-1,...goalsOn(db,day).map(g=>Number(g.order)||0))+1;
 const goal={id:typeof uid==='function'?uid():'goal-'+Date.now().toString(36),date:day,title,source:'personal',sourceId,completed:false,order};
 db.dailyGoals.push(goal);return {goal,added:true};
}
/** Everything the day shows, read from where it already is (FR-J-01). Writes nothing.
 * options: {media:[recordings], dateOf(m) → YYYY-MM-DD, deletedMedia:[ids]}.
 * {date, practices, minutes T(d), count N(d), recordings, loose (recordings no practice or lesson of the day holds),
 *  lessons, goals, journal, empty}. */
function day(db,date,{media=[],dateOf=m=>m?.recordedDate||'',deletedMedia}={}){
 const T=Time();
 const practices=T.live(db).filter(p=>p&&p.date===date&&!p.deleted);
 const minutes=practices.reduce((n,p)=>n+T.actualMinutes(p),0),count=T.practiceCount(practices);
 const gone=new Set(list(deletedMedia??db?.deleted?.media).map(String));
 const recordings=list(media).filter(m=>m&&m.id!=null&&!gone.has(String(m.id))&&dateOf(m)===date);
 const goneLessons=new Set(list(db?.deleted?.lessons).map(String));
 const lessons=list(db?.lessons).filter(l=>l&&l.date===date&&!goneLessons.has(String(l.id)));
 const held=new Set([...practices.flatMap(p=>list(p.mediaIds)),...lessons.flatMap(l=>list(l.recordings).map(r=>r?.id))].filter(Boolean).map(String));
 const loose=recordings.filter(m=>!held.has(String(m.id)));
 const goals=goalsOn(db,date),journal=get(db,date);
 return {date,practices,minutes,count,recordings,loose,lessons,goals,journal,
  empty:!practices.length&&!recordings.length&&!lessons.length&&!goals.length&&!journal};
}
/* ---------- 한 해 돌아보기 (성장 › 리포트, 2026-12-15) ----------
 * ONE row per year in this same list: {id:'year:<YYYY>', kind:'year-review', year, concernIds?, concerns?, confident?,
 * nextSongs?, nextText?, plan?, note?, created}. Only what the person writes or picks: what the 리포트 counts (연습 시간,
 * 무대, 레슨, 녹음, 성장) is read from where it is kept and never copied here. It has no date, so all() and get() (a day's
 * journal) never see it. A tombstoned base id gets a fresh one ('year:<YYYY>:<time36><rand4>'), as days do. */
const YEAR_KIND='year-review';
const YEAR_LIMITS=Object.freeze({text:2000,line:500,songs:5,concerns:10});
const YEAR_TEXT=['concerns','nextText','plan','note'],YEAR_LISTS=['concernIds','confident','nextSongs'];
const YEAR_FIELDS=[...YEAR_LISTS,...YEAR_TEXT];
const isYear=y=>Number.isInteger(y)&&y>=2000&&y<=2100;
const yearId=y=>'year:'+y;
const yearMine=(x,y)=>x&&x.kind===YEAR_KIND&&x.year===y&&(String(x.id)===yearId(y)||String(x.id).startsWith(yearId(y)+':'));
/** The year's review row (newest live one), or null. */
function yearReview(db,year){
 if(!isYear(year))return null;
 return live(db,KEY).filter(x=>yearMine(x,year)).sort(newest)[0]||null;
}
/** Check what the 돌아보기 screen sends. Never cuts text: over the limit is an error. Empty fields have no key. */
function normalizeYear(input={}){
 const value={},errors=[],err=(field,message)=>errors.push({field,message});
 const LIMIT={concernIds:YEAR_LIMITS.concerns,confident:YEAR_LIMITS.songs,nextSongs:YEAR_LIMITS.songs};
 for(const k of YEAR_LISTS){
  const ids=[...new Set(list(input[k]).map(v=>text(v).trim()).filter(Boolean))];
  if(ids.length>LIMIT[k])err(k,(k==='concernIds'?'고민은 ':'곡은 ')+LIMIT[k]+'개까지 고를 수 있어요.');
  else if(ids.some(id=>id.length>200))err(k,'항목을 다시 골라 주세요.');
  else if(ids.length)value[k]=ids;
 }
 for(const k of YEAR_TEXT){
  const t=text(input[k]).replace(/\s+$/,''),max=k==='nextText'?YEAR_LIMITS.line:YEAR_LIMITS.text;
  if(!t.trim())continue;
  if(t.length>max)err(k,max.toLocaleString('en-US')+'자까지 쓸 수 있어요.');else value[k]=t;
 }
 return {value,errors};
}
/** Write the year's review (call inside VZ.change). Returns the row, or null when everything is empty and nothing was
 * written before (nothing to keep). An existing row keeps fields this model does not know; an emptied field loses its key. */
function saveYear(db,year,input,{now=Date.now(),rand=Math.random}={}){
 if(!isYear(year))throw Error('연도를 확인해 주세요.');
 const {value,errors}=normalizeYear(input);
 if(errors.length)throw Error(errors[0].message);
 db[KEY]=list(db[KEY]);
 const row=yearReview(db,year);
 if(row){for(const k of YEAR_FIELDS)if(has(value,k))row[k]=value[k];else delete row[k];return row;}
 if(!YEAR_FIELDS.some(k=>has(value,k)))return null;
 const gone=new Set(list(db?.deleted?.[KEY]).map(String));
 let id=yearId(year);
 while(gone.has(id))id=yearId(year)+':'+Math.floor(now).toString(36)+Math.floor(rand()*36**4).toString(36).padStart(4,'0');
 const fresh={id,kind:YEAR_KIND,year,...value,created:now};
 db[KEY].push(fresh);return fresh;
}
return {KEY,LIMITS,FIELDS,SATISFACTION,idOf,isDay,shift,live,get,all,normalize,isEmpty,freshId,save,remove,goalsOn,addItem,setItem,removeItem,toggleCare,tomorrowGoal,day,YEAR_KIND,YEAR_LIMITS,YEAR_FIELDS,yearId,yearReview,normalizeYear,saveYear};
});
