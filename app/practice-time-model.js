/* Actual practice time only. Legacy records are read without rewriting them. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.VzipPracticeTime=api;})(globalThis,()=>{
'use strict';
function number(value){
 if(!['number','string'].includes(typeof value)||typeof value==='string'&&!value.trim())return null;
 const n=Number(value);return Number.isFinite(n)&&n>=0?n:null;
}
function actualMinutes(record){
 if(!record||record.practiceTimeSource==='unconfirmed')return 0;
 return number(record.manualMinutes)??number(record.minutes)??0;
}
function records(input){
 const out=[],positions=new Map();
 for(const p of Array.isArray(input)?input:[]){
  if(!p||typeof p!=='object'||Array.isArray(p))continue;
  if(p.id==null||p.id===''){out.push(p);continue;}
  const key=String(p.id);
  if(!positions.has(key)){positions.set(key,out.length);out.push(p);}
  else{const index=positions.get(key);if((number(p.updatedAt)||0)>(number(out[index].updatedAt)||0))out[index]=p;}
 }
 return out;
}
/** live(practices): one row per id (records) without the rows whose id is in the deleted list (db.deleted.practices). */
function live(db){
 const gone=new Set((Array.isArray(db?.deleted?.practices)?db.deleted.practices:[]).map(String));
 return records(db?.practices).filter(p=>p.id==null||p.id===''||!gone.has(String(p.id)));
}
/* Practice count (owner decision D2, 2026-11-30): a practice session counts once it has at least 1 minute of actual
 * practice (actualMinutes, after dedup by id). Shorter records (a 30-second 보이스 체크, a 0-minute imported row) stay in
 * every list; they only do not add to the count. */
const COUNT_MIN_MINUTES=1;
function counts(record){return actualMinutes(record)>=COUNT_MIN_MINUTES;}
/** How many practice sessions count among these rows (deduped by id first). */
function practiceCount(input){return records(input).filter(counts).length;}
/** 연습한 날 (D2, 2026-11-30): the days that hold at least one counted session (deduped, >= 1 minute), sorted. A day
 *  with only a 30-second 보이스 체크 is not a practice day; its record still shows in every list and day view. */
function practiceDays(input){return [...new Set(records(input).filter(counts).map(p=>p.date).filter(d=>typeof d==='string'&&d))].sort();}
const isDay=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d);
/** T / N / 연습한 날 of a span (FRD 0.5): {minutes, count, days} over live(practices) with from <= date <= to
 *  ('' = open) and date <= today when today is given. days = practiceDays (a counted session that day). */
function period(db,{from='',to='',today=''}={}){
 const rows=live(db).filter(p=>isDay(p.date)&&(!from||p.date>=from)&&(!to||p.date<=to)&&(!today||p.date<=today));
 const minutes=rows.reduce((n,p)=>n+actualMinutes(p),0);
 return {minutes,count:rows.filter(counts).length,days:practiceDays(rows).length};
}
function entries(input){
 return records(input).map(p=>({date:p.date,minutes:actualMinutes(p),songId:p.practiceMode==='training'?'':p.songId||'',training:p.practiceMode==='training',kind:'practice',ref:p})).filter(e=>e.minutes>0);
}
// Homework completion is a session link, never an automatic global task completion.
function homeworkRows(db,taskId,exceptId){
 return records(db?.practices).filter(p=>p.id!==exceptId&&Array.isArray(p.completed)&&p.completed.includes(taskId));
}
function homeworkRepetitions(p,taskId){
 if(!Array.isArray(p?.completed)||!p.completed.includes(taskId))return 0;
 // Old completed links had no repetition field; keep their historical one-repetition meaning.
 if(!p.assignmentReps||!Object.prototype.hasOwnProperty.call(p.assignmentReps,taskId))return 1;
 const n=number(p.assignmentReps[taskId]);return n!==null&&Number.isSafeInteger(n)?n:0;
}
function homeworkProgress(db,taskId,exceptId){
 const rows=homeworkRows(db,taskId,exceptId);
 return {sessions:rows.length,reps:rows.reduce((sum,p)=>sum+homeworkRepetitions(p,taskId),0),
  last:rows.map(p=>typeof p.date==='string'?p.date:'').sort().at(-1)||''};
}
return {number,actualMinutes,records,live,COUNT_MIN_MINUTES,counts,practiceCount,practiceDays,period,entries,homeworkRows,homeworkRepetitions,homeworkProgress};
});
