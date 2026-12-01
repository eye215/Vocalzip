/* 같은 연습 겹침 → 합치기 제안 (FR-X-08, FR-X-09; T1-17). Pure: no DOM, storage or network; also loaded by Node tests.
 *
 * Detection (suggest) only READS. It never deletes, rewrites or merges anything by itself: it lists pairs of practice rows
 * of the same day that look like ONE practice entered twice, and the person decides (app/practice-overlap.js).
 *   'goal'   (a, G2) typed time for a song + that song's goal record ('goal:<id>' / practiceTimeSource 'goal'), both > 0.
 *   'timer'  (b, G1) a free-timer row (트레이닝, no recording, > 0) + that day's automatic song-recording row 'rec-time:…'
 *            (or its restored 'rec-time-r:…' row)
 *            whose recordings fit inside the timer's run (when their times are known) and are not longer than it.
 *   'import' (c)     an imported row (시간 미입력 'unconfirmed', or counted from it) + another row of the same song that
 *            holds the same recording or has time entered.
 *   'media'          any other two rows of the same song, both > 0, that hold the same recording.
 * Ordinary data gives no suggestion: one row per practice, rows of different songs, a set's own rows, an automatic row
 * the engine already gave way, imported rows alone.
 *
 * merge() / undo() are the only writers. They run only from the person's tap, inside VZ.change, and never delete a row:
 * every other row of the pair keeps its record with manualMinutes 0, practiceTimeSource 'manual', mergedInto (the kept
 * row) and mergedFrom (its original manualMinutes, minutes, practiceTimeSource, at, and the recording ids it moved to the
 * kept row). manualMinutes 0 is what makes the row count 0 everywhere — also in old apps, which read
 * `manualMinutes ?? minutes` and know nothing of mergedInto. undo() puts the original values back (from the row itself,
 * so any device can) and takes the moved recording ids off the kept row again. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.VzipPracticeOverlap=api;})(typeof self!=='undefined'?self:globalThis,()=>{
'use strict';
const node=typeof module==='object'&&module.exports;
const Time=node?require('./practice-time-model.js'):globalThis.VzipPracticeTime;
const list=v=>Array.isArray(v)?v:[];
const strs=v=>list(v).map(String);
const isDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v);
const STORE_PREFIX='vzip_overlap_ok_v1:',MAX_KEPT=200,SLACK_MS=10*60*1000;
const A=p=>Time.actualMinutes(p);
/** Live practice rows (one per id, newest kept), not removed; of one day when date is given. */
function live(db,date){
  const gone=new Set(strs(db?.deleted?.practices));
  return Time.records(db?.practices).filter(p=>p&&p.id!=null&&!gone.has(String(p.id))&&p.deleted!==true&&(!date||p.date===date));
}
const merged=p=>!!p.mergedInto&&!(A(p)>0);
const goalRow=p=>String(p.id).startsWith('goal:')||p.practiceTimeSource==='goal';
const setRow=p=>!!(p.practiceSetId||p.dailySet);
// The automatic rows and the restored ones of 지난 녹음 복구 ('rec-time-r:', app/recording-time-model.js) alike.
const autoRow=p=>/^rec-time(-r)?:/.test(String(p.id))&&p.practiceTimeSource==='recording';
// A retired automatic row (kept at 0 minutes, 'auto-removed'; restoreUndone too) is machine bookkeeping that
// VZ.practiceHidden leaves out of every list: never one side of a pair.
const retiredRow=p=>p.autoRemoved===true&&p.practiceTimeSource==='auto-removed'&&!(A(p)>0);
const importRow=p=>p.practiceTimeSource==='unconfirmed'||(p.fromUnconfirmed===true&&p.practiceTimeSource==='recording');
const songOf=p=>p.practiceMode==='training'?'':String(p.songId||'');
/** Time the person typed (연습 기록 시트, 오늘 이 곡 연습 n분, the free timer): not a screen's own row, not automatic. */
const typed=p=>!goalRow(p)&&!setRow(p)&&!p.voiceCheck&&!['recording','unconfirmed','goal','practice-set','voice-check'].includes(p.practiceTimeSource);
/** A free-timer row (app/free-timer.js): marked freeTimer, or — before the mark — a 트레이닝 row with nothing chosen. */
const timerRow=p=>p.practiceMode==='training'&&typed(p)&&!list(p.mediaIds).length&&A(p)>0&&
  (p.freeTimer===true||!p.categoryId&&!p.categoryLabel&&!p.detail&&!p.recommendationSource&&!list(p.technique).length);
const shares=(a,b)=>{const s=new Set(strs(a.mediaIds));return strs(b.mediaIds).some(id=>s.has(id));};
const keyOf=ids=>ids.map(String).sort().join('|');
/** Does the automatic row's recording fit in the timer's run? Unknown times: yes (the person decides). */
function fits(timer,auto,recordings){
  if(A(auto)>A(timer)+1)return false;
  const end=Number(timer.created)||0;if(!end||!recordings)return true;
  const at=new Map(list(recordings).filter(r=>r&&r.id!=null).map(r=>[String(r.id),Number(r.created)||0]));
  const times=strs(auto.mediaIds).map(id=>at.get(id)).filter(t=>t>0);
  if(!times.length)return true;
  const start=end-A(timer)*60000;
  return times.some(t=>t>=start-SLACK_MS&&t<=end+SLACK_MS);
}
/** Day total with the app's one rule (VzipPracticeTime.actualMinutes, deduped by id). */
function dayTotal(db,date){return live(db,date).reduce((n,p)=>n+A(p),0);}
/** The row a merge keeps by default: the timer for 'timer', the non-imported row for 'import', else the row with a goal
 * or recordings (then the longer, then the earlier). */
function defaultKeep(kind,a,b){
  if(kind==='timer')return timerRow(a)?a.id:b.id;
  if(kind==='import')return importRow(a)&&!importRow(b)?b.id:a.id;
  const score=p=>(goalRow(p)||p.goalId?2:0)+(list(p.mediaIds).length?1:0);
  return score(a)!==score(b)?(score(a)>score(b)?a.id:b.id):A(a)!==A(b)?(A(a)>A(b)?a.id:b.id):(Number(a.created)||0)<=(Number(b.created)||0)?a.id:b.id;
}
function pairsOf(rows,recordings){
  const out=[],seen=new Set(),open=rows.filter(p=>!merged(p)&&!retiredRow(p));
  const add=(kind,a,b)=>{const key=keyOf([a.id,b.id]);if(seen.has(key))return;seen.add(key);out.push({kind,a,b,key});};
  for(let i=0;i<open.length;i++)for(let j=i+1;j<open.length;j++){
    const a=open[i],b=open[j],song=songOf(a);
    // (b) G1: a free timer + the automatic row of a song recorded that day.
    if(timerRow(a)&&autoRow(b)&&A(b)>0&&fits(a,b,recordings)){add('timer',a,b);continue;}
    if(timerRow(b)&&autoRow(a)&&A(a)>0&&fits(b,a,recordings)){add('timer',b,a);continue;}
    if(!song||song!==songOf(b))continue;
    // (c) an imported row + another row of the song with the same recording or with time entered.
    if(importRow(a)!==importRow(b)){
      const imp=importRow(a)?a:b,other=imp===a?b:a;
      if(!autoRow(other)&&(shares(imp,other)||A(other)>0&&typed(other)||A(other)>0&&goalRow(other)))add('import',other,imp);
      continue;
    }
    if(importRow(a)||autoRow(a)||autoRow(b)||!(A(a)>0&&A(b)>0))continue;
    // (a) G2: typed time + the goal record of the same song.
    if(goalRow(a)!==goalRow(b)&&(typed(a)||typed(b))){add('goal',goalRow(a)?a:b,goalRow(a)?b:a);continue;}
    // Same recording in two rows (not two rows of one 오늘의 연습 run).
    if(shares(a,b)&&!(a.practiceSetId&&a.practiceSetId===b.practiceSetId))add('media',a,b);
  }
  return out;
}
/**
 * Suggestions for one day (date) or all days. options {date, dismissed (keys or Set), recordings [{id, created}]}.
 * → [{key, keys (the pairs asked about), kind, date, songId, ids, keepId, before, rows:[{id, minutes, source}]}]. Reading only.
 * Pairs of an imported row (or an automatic row) with the same typed row (or timer) are one suggestion.
 */
function suggest(db={},{date,dismissed=[],recordings}={}){
  const skip=dismissed instanceof Set?dismissed:new Set(strs(dismissed));
  const days=new Map();
  for(const p of live(db,isDate(date)?date:''))if(isDate(p.date)){if(!days.has(p.date))days.set(p.date,[]);days.get(p.date).push(p);}
  const out=[];
  for(const [day,rows] of [...days].sort(([a],[b])=>a.localeCompare(b))){
    const before=rows.reduce((n,p)=>n+A(p),0);
    // An imported row or an automatic row joins the same anchor (the typed row / the timer) as ONE question.
    const groups=new Map();
    for(const {kind,a,b,key} of pairsOf(rows,recordings)){
      if(skip.has(key))continue;
      const g=kind==='import'||kind==='timer'?kind+'\u0001'+a.id:key;
      if(!groups.has(g))groups.set(g,{kind,a,members:[a],keys:[]});
      const x=groups.get(g);x.keys.push(key);if(!x.members.includes(b))x.members.push(b);
    }
    for(const {kind,a,members,keys} of groups.values()){
      const keep=kind==='import'||kind==='timer'?String(a.id):String(defaultKeep(kind,members[0],members[1]));
      out.push({key:keyOf(members.map(p=>p.id)),keys,kind,date:day,songId:members.map(songOf).find(Boolean)||'',ids:members.map(p=>String(p.id)),keepId:keep,before,
        rows:members.map(p=>({id:String(p.id),minutes:A(p),source:goalRow(p)?'goal':autoRow(p)?'recording':importRow(p)?'import':timerRow(p)?'timer':'typed'}))});
    }
  }
  return out;
}
/** Day total after keeping keepId of the suggestion (the other row counts 0). */
function after(suggestion,keepId=suggestion?.keepId){
  if(!suggestion)return 0;
  return suggestion.before-suggestion.rows.filter(r=>r.id!==String(keepId)).reduce((n,r)=>n+r.minutes,0);
}
/** Merge (inside VZ.change, from the person's tap): keepId stays as it is (plus the other rows' recordings); every other
 * id gets manualMinutes 0, practiceTimeSource 'manual', mergedInto, mergedFrom. No row is removed. → the merged ids. */
function merge(db,{ids,keepId,now=Date.now()}={}){
  const rows=live(db),byId=new Map(rows.map(p=>[String(p.id),p])),keep=byId.get(String(keepId));
  if(!keep||keep.mergedInto)throw Error('남길 기록을 찾지 못했어요. 화면을 새로 열어 주세요.');
  const others=[...new Set(strs(ids))].filter(id=>id!==String(keepId));
  if(!others.length)throw Error('합칠 기록을 골라 주세요.');
  const done=[];
  for(const id of others){
    const p=byId.get(id);
    if(!p||p.date!==keep.date)throw Error('합칠 기록이 바뀌었어요. 화면을 새로 열어 주세요.');
    if(p.mergedInto)throw Error('이미 합친 기록이에요.');
    const have=new Set(strs(keep.mediaIds)),moved=strs(p.mediaIds).filter(m=>!have.has(m));
    const from={at:now};
    for(const k of ['manualMinutes','minutes','practiceTimeSource'])if(p[k]!==undefined)from[k]=p[k];
    if(moved.length)from.linkedMediaIds=moved;
    Object.assign(p,{manualMinutes:0,practiceTimeSource:'manual',mergedInto:String(keep.id),mergedFrom:from,updatedAt:now});
    if(moved.length)keep.mediaIds=[...list(keep.mediaIds),...moved];
    done.push(id);
  }
  keep.updatedAt=now;
  return done;
}
/** Undo (inside VZ.change): rows of ids — or every row merged into keepId — get their original values back and lose
 * mergedInto / mergedFrom; the recordings a merge moved leave the kept row. A row whose time was typed again since the
 * merge keeps that time (the person's latest word). → the restored ids. */
function undo(db,{ids,keepId,now=Date.now()}={}){
  const rows=live(db),want=ids?new Set(strs(ids)):null;
  const targets=rows.filter(p=>p.mergedInto&&(want?want.has(String(p.id)):String(p.mergedInto)===String(keepId)));
  const out=[];
  for(const p of targets){
    const from=p.mergedFrom&&typeof p.mergedFrom==='object'?p.mergedFrom:{},into=String(p.mergedInto);
    if(!(A(p)>0)){
      for(const k of ['manualMinutes','minutes','practiceTimeSource']){if(from[k]===undefined)delete p[k];else p[k]=from[k];}
    }
    const moved=strs(from.linkedMediaIds);
    delete p.mergedInto;delete p.mergedFrom;p.updatedAt=now;out.push(String(p.id));
    const keep=rows.find(x=>String(x.id)===into);
    if(keep&&moved.length){
      // Still moved there by another merged row: stays.
      const still=new Set(rows.filter(x=>x!==p&&String(x.mergedInto||'')===into).flatMap(x=>strs(x.mergedFrom?.linkedMediaIds)));
      const drop=new Set(moved.filter(m=>!still.has(m)));
      if(drop.size){keep.mediaIds=list(keep.mediaIds).filter(m=>!drop.has(String(m)));keep.updatedAt=now;}
    }
  }
  return out;
}
/** Rows merged on a day (or all days): [{id, into, orphan (the kept row is gone), minutes (its original time)}]. */
function mergedRows(db,{date}={}){
  const rows=live(db,isDate(date)?date:''),all=new Set(live(db).map(p=>String(p.id)));
  return rows.filter(p=>p.mergedInto&&!(A(p)>0)).map(p=>({id:String(p.id),into:String(p.mergedInto),orphan:!all.has(String(p.mergedInto)),
    minutes:Time.number(p.mergedFrom?.manualMinutes)??Time.number(p.mergedFrom?.minutes)??0}));
}
/* Device-local "따로 한 연습이에요" marks (localStorage vzip_overlap_ok_v1:<owner>; ≤200 pairs) and the day the person was
 * last asked without being asked for it (once a day). Pure helpers over the stored text. */
function readMarks(text){
  let v=null;try{v=JSON.parse(text||'null');}catch{v=null;}
  return {ok:strs(v?.ok).slice(-MAX_KEPT),asked:isDate(v?.asked)?v.asked:'',snoozed:isDate(v?.snoozed)?v.snoozed:''};
}
function writeMarks(marks){
  const ok=[...new Set(strs(marks?.ok))].slice(-MAX_KEPT);
  return JSON.stringify({ok,asked:isDate(marks?.asked)?marks.asked:'',snoozed:isDate(marks?.snoozed)?marks.snoozed:''});
}
return {STORE_PREFIX,MAX_KEPT,live,dayTotal,suggest,after,merge,undo,mergedRows,readMarks,writeMarks,keyOf,timerRow,importRow};
});
