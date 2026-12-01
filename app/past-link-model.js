/* 지난 녹음 묶기 (owner 2026-11-30: "지난 녹음이 연습 기록에 안 묶인 게 너무 많아"). New takes are linked as they are
 * saved (녹음 자동으로 묶기, app/goal-routines.js); this finds the takes of earlier days that never were, and proposes ONE
 * record of the same day and song for each — shown first, linked only when the person says so (app/past-link.js).
 * Pure: no DOM, storage or network (tests/past-link-model.test.cjs).
 *
 * Which takes: made before today, with a song, not a 레슨 or 공연 recording, not deleted, and linked to no record yet
 * (R.linkedRecordings: a goal's 수행 기록 or a practice row other than the automatic 곡 녹음 → 연습 시간 row; or a lesson's
 * recordings). Takes without a song are only counted (곡 지정 first).
 * Which record, in this order:
 *   (a) that day's goal for the song — linked with R.linkRecording (never completes it, never adds minutes);
 *   (b) that day's practice row for the song that the person keeps (not the automatic 'rec-time:' row, not a goal's own
 *       row, not 오늘의 연습 / 연습실 / 트레이닝 / 보이스 체크 rows, so the take's 녹음 유형 stays 곡 녹음, and not an imported
 *       row of 시간 미입력, whose time the automatic recording time would recount) — the take's id is
 *       added to its mediaIds;
 *   (c) none: the take stays as it is. No practice row is ever made.
 * The rule that cannot bend: practice time per day and per song — as every screen counts it (VzipPracticeTime, after the
 * automatic recording time has caught up: VzipRecordingTime.plan) — is the same before and after. Each link is tried on a
 * copy of that day and kept only when that day's totals do not move; otherwise the next record is tried, and a take no
 * record can take that way is left with a reason ('time'). A goal already holding 20 recordings (linkRecording keeps the
 * last 20) or whose own row lists a recording the goal does not, is not used (a link there could drop another one). */
(function(root,factory){
  const node=typeof module==='object'&&module.exports;
  const api=factory(node?require('./goal-routines.js'):root.VzipGoalRoutines,node?require('./recording-time-model.js'):root.VzipRecordingTime,node?require('./practice-time-model.js'):root.VzipPracticeTime);
  if(node)module.exports=api;else root.VzipPastLink=api;
})(typeof self!=='undefined'?self:globalThis,(R,T,Time)=>{
'use strict';
const list=v=>Array.isArray(v)?v:[];
const strs=v=>list(v).map(String);
const isDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v);
const clone=v=>JSON.parse(JSON.stringify(v));
const MAX_GOAL=20;
// The automatic rows (and restored ones, 'rec-time-r:'), counting or retired (0 minutes, kept): never a record to join.
const autoRow=p=>T.isAuto?(T.isAuto(p)||T.engineRow(p)):String(p?.id||'').startsWith(T.PREFIX)&&p.practiceTimeSource===T.SOURCE;
// An imported row (시간 미입력, or counting its own recordings' length): the automatic time would recount it with the take
// and does not give the minutes back when the take leaves again (되돌리기) — not used.
const imported=p=>p?.practiceTimeSource==='unconfirmed'||!!p?.fromUnconfirmed;
const entered=p=>!['unconfirmed',T.SOURCE].includes(p?.practiceTimeSource)&&Time.actualMinutes(p)>0;
const liveGoals=db=>{const gone=new Set(strs(db?.deleted?.dailyGoals));return list(db?.dailyGoals).filter(g=>g&&typeof g.id==='string'&&g.deleted!==true&&!gone.has(g.id));};
const livePractices=db=>{const gone=new Set(strs(db?.deleted?.practices));return list(db?.practices).filter(p=>p&&typeof p==='object'&&p.id!=null&&!gone.has(String(p.id)));};

/** Every recording id a record holds: R.linkedRecordings plus the recordings of lessons. */
function linkedIds(db){
  const out=R.linkedRecordings(db);
  for(const l of list(db?.lessons))for(const r of list(l?.recordings))if(r?.id!=null)out.add(String(r.id));
  return out;
}

/** Practice minutes per day and song as the app counts them: 'date|songId' ('date|#training' for 트레이닝), read once
 * with VzipPracticeTime.records (one row per id, as 성장·홈 read them) and once row by row (as 기록·연습 시간 read them). */
function totals(db){
  const out=new Map(),add=(key,n)=>{if(n>0)out.set(key,(out.get(key)||0)+n);};
  for(const e of Time.entries(db?.practices))add(e.date+'|'+(e.training?'#training':e.songId),e.minutes);
  for(const p of list(db?.practices))if(p&&typeof p==='object')add('row:'+p.date+'|'+(p.practiceMode==='training'?'#training':p.songId||''),Time.actualMinutes(p));
  return out;
}
function sameTotals(a,b){
  if(a.size!==b.size)return false;
  for(const [k,v] of a)if(Math.abs((b.get(k)||0)-v)>1e-9)return false;
  return true;
}
/** The automatic recording time caught up, as the app does after every change (app/recording-time.js). Mutates db. */
function settle(db,recs,now=0){
  for(let i=0;i<6;i++){const p=T.plan(db,recs,{now});if(!p.rows.length&&!p.remove.length)break;T.apply(db,p);}
  return db;
}

/** One link. goal: R.linkRecording; practice: the id joins the row's mediaIds. → the undo record, or null when the
 * record cannot take it (gone, full, or its row lists what the goal does not). */
function link(db,mediaId,target,now=Date.now()){
  const id=String(mediaId);
  if(target?.kind==='goal'){
    const goal=liveGoals(db).find(g=>g.id===target.goalId);if(!goal)return null;
    const had=strs(goal.performance?.mediaIds);if(had.includes(id))return null;
    if(had.length>=MAX_GOAL)return null;
    const row=list(db.practices).find(p=>p?.id===R.practiceId(goal));
    if(row&&strs(row.mediaIds).some(x=>!had.includes(x)))return null;
    const drop=!goal.performance;
    R.linkRecording(db,goal.id,id,now);
    return {mediaId:id,kind:'goal',goalId:goal.id,drop};
  }
  if(target?.kind==='practice'){
    const row=livePractices(db).find(p=>String(p.id)===String(target.practiceId));if(!row)return null;
    if(strs(row.mediaIds).includes(id))return null;
    const fresh=!Array.isArray(row.mediaIds);
    row.mediaIds=[...list(row.mediaIds),id];row.updatedAt=now;
    return {mediaId:id,kind:'practice',practiceId:row.id,fresh};
  }
  return null;
}
/** Undo of link() records (one batch), newest first: exactly those links go; the recordings and the time stay. */
function undo(db,done,{now=Date.now()}={}){
  let n=0;
  for(const u of list(done).slice().reverse()){
    if(u?.kind==='goal'){if(R.unlinkRecording(db,u.goalId,u.mediaId,{now,drop:!!u.drop}))n++;continue;}
    if(u?.kind!=='practice')continue;
    const row=list(db.practices).find(p=>p&&String(p.id)===String(u.practiceId));
    if(!row||!strs(row.mediaIds).includes(String(u.mediaId)))continue;
    row.mediaIds=row.mediaIds.filter(x=>String(x)!==String(u.mediaId));
    if(u.fresh&&!row.mediaIds.length)delete row.mediaIds;
    row.updatedAt=now;n++;
  }
  return n;
}

/** The records of a day a take of `songId` could join, in the order they are tried. */
function targets(db,date,songId){
  const goals=liveGoals(db).map((g,i)=>({g,i})).filter(({g})=>g.date===date&&String(g.songId||'')===songId);
  const open=goals.filter(x=>x.g.completed!==true).sort((a,b)=>(Number(a.g.order)||0)-(Number(b.g.order)||0)||a.i-b.i);
  const done=goals.filter(x=>x.g.completed===true).sort((a,b)=>(Number(b.g.created)||0)-(Number(a.g.created)||0)||b.i-a.i);
  const out=[...open,...done].map(({g})=>({kind:'goal',goalId:g.id,title:String(g.title||'').trim()||'목표'}));
  const goalIds=new Set(liveGoals(db).map(g=>g.id));
  const rows=livePractices(db).filter(p=>p.date===date&&String(p.songId||'')===songId&&p.practiceMode!=='training'&&!autoRow(p)&&
    !p.practiceSetId&&!p.practiceRoom&&!p.voiceCheck&&!imported(p)&&!(String(p.id).startsWith('goal:')&&goalIds.has(String(p.id).slice(5))));
  // Rows with time entered first: a take joining them leaves the day's time as it is by the app's own rule.
  for(const p of [...rows.filter(entered),...rows.filter(p=>!entered(p))])out.push({kind:'practice',practiceId:p.id});
  return out;
}
/** The day's part of db (its goals and practice rows, and the tombstones), copied: everything a link and the automatic
 * time of that day read. */
function dayPart(db,date){
  const goals=list(db?.dailyGoals).filter(g=>g&&g.date===date),rowIds=new Set(goals.map(g=>'goal:'+g.id));
  return clone({dailyGoals:goals,practices:list(db?.practices).filter(p=>p&&(p.date===date||rowIds.has(String(p.id)))),
    deleted:{practices:strs(db?.deleted?.practices),dailyGoals:strs(db?.deleted?.dailyGoals)}});
}
/** Recordings as the automatic recording time sees them (only those app/recording-time.js counts). */
const timeRecs=(items,gone)=>list(items).filter(m=>m&&m.timeEligible&&!gone.has(String(m.id))).map(m=>({id:String(m.id),songId:String(m.songId||''),date:m.date,seconds:Number(m.seconds)||0}));

/** The proposal. items: [{id, songId, date (the take's day), seconds, created, name, lesson, performance, timeEligible}].
 * only: a Set of ids to propose (the ticked ones); the others still count for the time. → {ready:[take + target],
 * skipped:[take + reason 'none'|'time'], counts:{songless, linked, lessonOrStage}}. */
function plan(db,items,{today,only=null,now=Date.now()}={}){
  const linked=linkedIds(db),gone=new Set(strs(db?.deleted?.media)),recs=timeRecs(items,gone);
  const counts={songless:0,linked:0,lessonOrStage:0},byDay=new Map(),seen=new Set();
  for(const m of list(items)){
    if(!m||m.id==null)continue;const id=String(m.id);
    if(seen.has(id)||gone.has(id)||!isDate(m.date)||!isDate(today)||m.date>=today)continue;seen.add(id);
    if(m.lesson||m.performance){counts.lessonOrStage++;continue;}
    if(linked.has(id)){counts.linked++;continue;}
    if(!m.songId){counts.songless++;continue;}
    if(only&&!only.has(id))continue;
    if(!byDay.has(m.date))byDay.set(m.date,[]);
    byDay.get(m.date).push({id,songId:String(m.songId),date:m.date,seconds:Number(m.seconds)||0,created:Number(m.created)||0,name:m.name||''});
  }
  const ready=[],skipped=[];
  for(const [date,takes] of byDay){
    const dayRecs=recs.filter(r=>r.date===date),part=dayPart(db,date);
    const base=totals(settle(clone(part),dayRecs,now));
    let work=part;
    takes.sort((a,b)=>a.created-b.created||a.id.localeCompare(b.id));
    for(const take of takes){
      const options=targets(work,date,take.songId);
      if(!options.length){skipped.push({...take,reason:'none'});continue;}
      let chosen=null;
      for(const t of options){
        const trial=clone(work);if(!link(trial,take.id,t,now))continue;
        if(sameTotals(totals(settle(clone(trial),dayRecs,now)),base)){work=trial;chosen=t;break;}
      }
      if(chosen)ready.push({...take,target:chosen});else skipped.push({...take,reason:'time'});
    }
  }
  const order=(a,b)=>b.date.localeCompare(a.date)||a.created-b.created||a.id.localeCompare(b.id);
  return {ready:ready.sort(order),skipped:skipped.sort(order),counts};
}
/** Link the proposed takes (inside VZ.change). Each is checked again on db as it is now (still unlinked, record still
 * there). → {done:[undo records], missed:[ids]}. */
function apply(db,ready,{now=Date.now()}={}){
  const done=[],missed=[];
  for(const take of list(ready)){
    const id=String(take.id);
    if(linkedIds(db).has(id)){missed.push(id);continue;}
    const u=link(db,id,take.target,now);
    if(u)done.push(u);else missed.push(id);
  }
  return {done,missed};
}
/** True when linking `ready` leaves every day's and song's practice time as it is (the whole db, after the automatic
 * recording time caught up). The screen checks this once more right before it writes. */
function keepsTime(db,items,ready,now=Date.now()){
  const recs=timeRecs(items,new Set(strs(db?.deleted?.media)));
  const before=settle(clone(db),recs,now),after=clone(db);
  apply(after,ready,{now});settle(after,recs,now);
  return sameTotals(totals(before),totals(after));
}
/** Month → day → (song, record) groups, newest first, for the screen. */
function groups(ready){
  const months=new Map();
  for(const t of list(ready)){
    const mk=t.date.slice(0,7);if(!months.has(mk))months.set(mk,new Map());
    const days=months.get(mk);if(!days.has(t.date))days.set(t.date,new Map());
    const key=t.date+'|'+t.songId+'|'+(t.target.kind==='goal'?'g:'+t.target.goalId:'p:'+t.target.practiceId),songs=days.get(t.date);
    if(!songs.has(key))songs.set(key,{key,date:t.date,songId:t.songId,target:t.target,takes:[]});
    songs.get(key).takes.push(t);
  }
  return [...months].sort((a,b)=>b[0].localeCompare(a[0])).map(([month,days])=>({month,
    days:[...days].sort((a,b)=>b[0].localeCompare(a[0])).map(([date,songs])=>({date,groups:[...songs.values()]}))}));
}
return {MAX_GOAL,linkedIds,totals,sameTotals,settle,link,undo,targets,plan,apply,keepsTime,groups};
});
