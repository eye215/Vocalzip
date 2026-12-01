/* 곡 녹음 → 연습 시간 (owner's choice, 2026-11-22): a song's practice recordings count as that day's practice time for
 * the song, unless time for that song on that day was entered (typed, or timed on a screen) — then only that counts.
 * Pure: no DOM, storage or network; also loaded by Node tests. app/recording-time.js runs it when the recordings change.
 *
 * Which recordings: linked to a song, kind 연습 (not 레슨 · 공연), category 곡 녹음 (not 연습실 · 트레이닝), not a take of
 * 오늘의 연습, with a length and a day — the caller passes them as [{id, songId, date, seconds}].
 *
 * plan(db, recordings) → {rows:[practice rows to put (by id)], remove:[ids]} — nothing else is touched:
 *   per song and day (a "group"),
 *   · time entered for it (a practice row with that song and day, minutes > 0, kept by the person or a screen):
 *       the group adds nothing; an automatic row of it goes; an imported row it counted goes back to 시간 미입력
 *   · otherwise: an imported row of these recordings (시간 미입력) counts its own recordings' length
 *       (practiceTimeSource 'recording', fromUnconfirmed); the recordings no row holds make ONE automatic row
 *       'rec-time:<day>:<song>' with their total length (rounded up to the minute).
 *   An automatic row whose recordings are all gone goes. A row the person edited (its source is no longer
 *   'recording') is theirs and is never touched again; one they deleted is not made again.
 *   A recording that time entered on its day lists (mediaIds) — for another song or for 트레이닝, e.g. 녹음 길이로
 *   채우기 in a 트레이닝 record, or a 목표 수행 기록 with its time — is that time already: it adds nothing on its own.
 *
 * 기계가 지운 행은 사람이 지운 행이 아니다 (hotfix 2026-11-30). This engine never removes a row any more: a removal is a
 * tombstone (VZ.change), and a tombstone reads as "the person deleted it" — the row could never come back once the
 * recordings were visible again (a partial list, another device, a song or date edit, typed time later removed). An
 * automatic row that has nothing to count is RETIRED instead: kept, with minutes 0, manualMinutes 0, no recordings,
 * practiceTimeSource 'auto-removed' and autoRemoved true; the next plan() revives it when its recordings are free again.
 * Old apps count it 0 (manualMinutes ?? minutes) and, as its source is not 'recording', their engine never touches it.
 * Lists and the day view hide it (VZ.practiceHidden). A row the PERSON deleted (its id tombstoned) stays deleted.
 *
 * 지난 녹음 복구 (restore): groups whose automatic row id was tombstoned before this fix (by the old engine, or by the
 * person — the two cannot be told apart in old data; the owner asked for every existing take) get ONE row
 * 'rec-time-r:<day>:<song>' (source 'recording', restored true, restoredRun) with their free recordings' length, by the
 * same rules (typed time wins, a recording held or taken elsewhere is not counted again). The id does not start with
 * 'rec-time:' so old engines, which remove every 'rec-time:' 'recording' row they did not make, leave it alone; plan()
 * then keeps it in step like an automatic row. undoRestore(run) retires that run's rows with restoreUndone: they are
 * never revived nor restored again, on any device (the mark is in the synced row). */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.VzipRecordingTime=api;})(typeof self!=='undefined'?self:globalThis,()=>{
'use strict';
const list=v=>Array.isArray(v)?v:[];
const PREFIX='rec-time:',RESTORE_PREFIX='rec-time-r:',SOURCE='recording',RETIRED='auto-removed';
const minutesOf=seconds=>Math.min(600,Math.max(1,Math.ceil((Number(seconds)||0)/60)));
const live=db=>{const gone=new Set(list(db?.deleted?.practices).map(String));return list(db?.practices).filter(p=>p&&typeof p==='object'&&!gone.has(String(p.id)));};
const entered=p=>!['unconfirmed',SOURCE,RETIRED].includes(p.practiceTimeSource)&&(Number(p.manualMinutes??p.minutes)||0)>0;
const autoId=(date,songId)=>PREFIX+date+':'+songId;
const restoreId=(date,songId)=>RESTORE_PREFIX+date+':'+songId;
const ownId=id=>String(id).startsWith(PREFIX)||String(id).startsWith(RESTORE_PREFIX);
/** A row this engine keeps (counting, or retired): never one the person edited. */
const retired=p=>!!p&&p.autoRemoved===true&&p.practiceTimeSource===RETIRED;
const engineRow=p=>!!p&&ownId(p.id)&&(p.practiceTimeSource===SOURCE||retired(p));
/** An automatic or restored row counting a recording's length (not a link to the recording). */
const isAuto=p=>!!p&&ownId(p.id)&&p.practiceTimeSource===SOURCE;
/** The retired form of an engine row: kept, counting 0, holding nothing. */
function retire(p,now=Date.now()){
  return {...p,minutes:0,manualMinutes:0,mediaIds:[],practiceTimeSource:RETIRED,autoRemoved:true,updatedAt:now};
}
function groupsOf(recordings){
  const groups=new Map();
  for(const r of list(recordings)){
    if(!r||!r.id||!r.songId||!/^\d{4}-\d{2}-\d{2}$/.test(r.date||'')||!(Number(r.seconds)>0))continue;
    const k=r.date+'|'+r.songId;if(!groups.has(k))groups.set(k,{date:r.date,songId:r.songId,recs:[]});groups.get(k).recs.push(r);
  }
  return groups;
}
/**
 * plan(db, recordings, {now, restore}) → {rows:[rows to put by id], remove:[] (kept for callers; always empty now)}.
 * restore: a run id — also make the 'rec-time-r:' row of each group whose automatic row id was tombstoned (see above).
 */
function plan(db={},recordings=[],{now=Date.now(),restore=''}={}){
  const ps=live(db),rows=[],byId=new Map(ps.map(p=>[p.id,p])),deleted=new Set(list(db?.deleted?.practices).map(String));
  const put=r=>rows.push(r);
  const retireIfOn=p=>{if(p&&p.practiceTimeSource===SOURCE&&engineRow(p))put(retire(p,now));};
  // day|recording listed by time entered that day (any song or 트레이닝): counted there, not again here.
  const taken=new Set();for(const p of ps)if(entered(p))for(const m of list(p.mediaIds))taken.add(p.date+'|'+m);
  const seen=new Set();
  for(const g of groupsOf(recordings).values()){
    const base=autoId(g.date,g.songId),rid=restoreId(g.date,g.songId);
    seen.add(base);seen.add(rid);
    // The automatic row of the group: its own id; once that id is tombstoned, the restored row (when there is one, or
    // when restoring). A tombstoned restored row was deleted by the person: nothing more for this group.
    let id=base;
    if(deleted.has(base)){
      if(deleted.has(rid))continue;
      if(!byId.has(rid)&&!restore)continue;
      id=rid;
    }
    const auto=byId.get(id),restoring=id===rid&&!auto;
    if(auto?.restoreUndone)continue; // the person undid that restore: it stays off
    const mine=ps.filter(p=>p.date===g.date&&p.songId===g.songId&&p.practiceMode!=='training');
    const revert=p=>p.fromUnconfirmed&&p.practiceTimeSource===SOURCE?{...p,practiceTimeSource:'unconfirmed',minutes:0,manualMinutes:0,fromUnconfirmed:undefined,updatedAt:now}:null;
    if(mine.some(entered)){
      if(!restoring)retireIfOn(auto);
      for(const p of mine){const r=revert(p);if(r){delete r.fromUnconfirmed;put(r);}}
      continue;
    }
    const secs=new Map(g.recs.map(r=>[r.id,Number(r.seconds)])),held=new Set();
    // An imported row (시간 미입력, or counted before) counts its own recordings of this group.
    for(const p of mine){
      if(ownId(p.id))continue;
      if(!(p.practiceTimeSource==='unconfirmed'||(p.fromUnconfirmed&&p.practiceTimeSource===SOURCE)))continue;
      const ids=list(p.mediaIds).filter(m=>secs.has(m)&&!taken.has(g.date+'|'+m));ids.forEach(m=>held.add(m));
      if(!ids.length){const r=list(p.mediaIds).some(m=>taken.has(g.date+'|'+m))&&revert(p);if(r){delete r.fromUnconfirmed;put(r);}continue;}
      const minutes=minutesOf(ids.reduce((n,m)=>n+secs.get(m),0));
      if(p.practiceTimeSource!==SOURCE||Number(p.minutes)!==minutes)put({...p,practiceTimeSource:SOURCE,fromUnconfirmed:true,minutes,manualMinutes:minutes,updatedAt:now});
    }
    for(const p of mine)if(p.id!==id&&!engineRow(p))for(const m of list(p.mediaIds))held.add(m);
    for(const r of g.recs)if(taken.has(g.date+'|'+r.id))held.add(r.id);
    const free=g.recs.filter(r=>!held.has(r.id));
    if(!free.length){if(!restoring)retireIfOn(auto);continue;}
    if(auto&&!engineRow(auto))continue; // edited by the person: theirs
    const minutes=minutesOf(free.reduce((n,r)=>n+Number(r.seconds),0)),mediaIds=free.map(r=>r.id).sort();
    if(auto&&auto.practiceTimeSource===SOURCE&&Number(auto.minutes)===minutes&&JSON.stringify(list(auto.mediaIds).slice().sort())===JSON.stringify(mediaIds))continue;
    const row={...(auto||{created:now}),id,date:g.date,songId:g.songId,minutes,manualMinutes:minutes,practiceTimeSource:SOURCE,practiceMode:'song',
      mediaIds,technique:auto?.technique||[],memo:auto?.memo||'',categoryLabel:'곡 녹음',updatedAt:now};
    delete row.autoRemoved;
    if(restoring)Object.assign(row,{restored:true,restoredRun:String(restore)});
    put(row);
  }
  // Engine rows whose recordings are all gone (or not in this list): retired, never removed.
  for(const p of ps)if(p.practiceTimeSource===SOURCE&&engineRow(p)&&!seen.has(p.id))put(retire(p,now));
  return {rows,remove:[]};
}
/** The restore pass: only the NEW 'rec-time-r:' rows of plan(…, {restore:run}) (nothing else is written by it). */
function restorePlan(db={},recordings=[],{now=Date.now(),run}={}){
  if(!run)throw Error('restore run id is needed');
  const have=new Set(list(db?.practices).map(p=>String(p?.id)));
  return plan(db,recordings,{now,restore:run}).rows.filter(r=>String(r.id).startsWith(RESTORE_PREFIX)&&!have.has(String(r.id)));
}
/** Undo of one restore run (inside VZ.change): its rows are retired with restoreUndone — kept, counting 0, never made or
 * revived again (no tombstone, so it never reads as a deletion). → the ids. */
function undoRestore(db,run,{now=Date.now()}={}){
  const out=[];
  for(const p of live(db))if(String(p.id).startsWith(RESTORE_PREFIX)&&p.restoredRun===String(run)&&!p.restoreUndone){
    Object.assign(p,retire(p,now),{restoreUndone:true});out.push(String(p.id));
  }
  return out;
}
/** Apply a plan to db (inside VZ.change): rows replace by id or are added; removed ids leave the list. */
function apply(db,{rows=[],remove=[]}={}){
  db.practices||=[];
  const gone=new Set(remove);
  if(gone.size)db.practices=db.practices.filter(p=>!gone.has(p?.id));
  for(const r of rows){const at=db.practices.findIndex(p=>p?.id===r.id);if(at<0)db.practices.push(r);else db.practices[at]=r;}
  return rows.length+gone.size;
}
return {PREFIX,RESTORE_PREFIX,SOURCE,RETIRED,minutesOf,plan,restorePlan,undoRestore,apply,retire,retired,isAuto,engineRow,autoId,restoreId};
});
