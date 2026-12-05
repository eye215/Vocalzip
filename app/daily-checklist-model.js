/* 하루 체크리스트 (Phase 2 part of T2-15 · FR-J-12/13/14 · 07 §2.1). Pure: no DOM, storage or network; also loaded by
 * Node tests. ONE list for a day, built every time from what is already stored — the list itself is never saved:
 *   1 숙제   the day's goals with source 'homework' (the title is read from the homework, so renaming it shows at once)
 *   2 반복   the day's routine goals (app/goal-routines.js makes them day by day)
 *   3 오늘 목표  the other goals of the day
 *   5 내 메모  the small items of that day's journal (app/journal-model.js), 나쁜 날 items among them (tag 'condition')
 * (4, the derived 이번 주 집중 rows, needs the week plan fields of Phase 3–4 and is not built yet.)
 * A recording or a practice record linked to a goal shows as a chip ("녹음 연결됨" / "기록 연결됨"); it never ticks the
 * goal (FR-J-13). A check lives in one place: the goal's `completed` or the item's `done` (FR-J-14 ⑤). */
(function(root,factory){const api=factory();root.VzipDailyChecklist=api;if(typeof module==='object'&&module.exports)module.exports=api;})(typeof window==='object'?window:globalThis,function(){
'use strict';
const node=typeof module==='object'&&module.exports;
const Journal=()=>node?require('./journal-model.js'):globalThis.VzipJournal;
const list=v=>Array.isArray(v)?v:[];
// The same rule as app/goal-routines.js routineOf.
const routineOf=g=>g?(g.routineId||(g.routine===true&&typeof g.sourceId==='string'&&g.sourceId.startsWith('routine:')?g.sourceId:'')):'';
const gone=(db,key)=>new Set(list(db?.deleted?.[key]).map(String));
const order=(a,b)=>(Number(a.order)||0)-(Number(b.order)||0)||(Number(a.created)||0)-(Number(b.created)||0);
/** {date, items:[{kind:'homework'|'routine'|'goal'|'note', id, title, done, chips:[…], …}], counts}. Writes nothing. */
function build(db,date){
 const goneGoals=gone(db,'dailyGoals'),goneTasks=gone(db,'assignments'),gonePractices=gone(db,'practices');
 const goals=list(db?.dailyGoals).filter(g=>g&&g.date===date&&!goneGoals.has(String(g.id))).sort(order);
 const rows=list(db?.practices).filter(p=>p&&p.date===date&&!gonePractices.has(String(p.id)));
 const tasks=new Map(list(db?.assignments).filter(t=>t&&!goneTasks.has(String(t.id))).map(t=>[String(t.id),t]));
 const item=g=>{
  const homework=g.source==='homework',routine=!!routineOf(g),task=homework?tasks.get(String(g.sourceId||'')):null;
  const chips=[];
  if(list(g.performance?.mediaIds).length)chips.push('recording');
  if(rows.some(p=>String(p.id)==='goal:'+g.id||p.goalId===g.id))chips.push('record');
  const state=homework&&g.sourceId&&!task?'deleted':task&&task.status==='done'?'finished':'';
  return {kind:homework?'homework':routine?'routine':'goal',id:String(g.id),goalId:String(g.id),
   title:String((task?.title)||g.title||'목표').trim(),done:g.completed===true,chips,state,songId:g.songId||''};
 };
 const all=goals.map(item);
 const by=kind=>all.filter(x=>x.kind===kind);
 const journal=Journal().get(db,date);
 const notes=list(journal?.checklist).map(c=>({kind:'note',id:String(c.id),title:String(c.text||''),done:c.done===true,chips:[],tag:c.tag==='condition'?'condition':''}));
 const items=[...by('homework'),...by('routine'),...by('goal'),...notes];
 return {date,items,counts:{done:items.filter(x=>x.done).length,total:items.length}};
}
return {build,routineOf};
});
