/* Student home: pure selectors and explicit plan mutations. No storage, DOM, media or network access. */
(function(root,factory){
  const api=factory();
  root.VzipStudentHomeModel=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window==='object'?window:globalThis,function(){
'use strict';
const Time=typeof module==='object'&&module.exports?require('./practice-time-model.js'):globalThis.VzipPracticeTime;
const list=v=>Array.isArray(v)?v:[];
const copy=v=>v==null?v:JSON.parse(JSON.stringify(v));
const pad=n=>String(n).padStart(2,'0');
const ymd=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const labels=['일','월','화','수','목','금','토'];
const has=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
// A date string is checked once (홈 checks every recording's date on each drawing); each call still gets its own Date.
const checked=new Map();
function parse(date){
  if(typeof date!=='string')return null;
  let t=checked.get(date);
  if(t===undefined){
    t=null;
    if(/^\d{4}-\d{2}-\d{2}$/.test(date)){
      const [y,m,d]=date.split('-').map(Number), value=new Date(0);
      value.setFullYear(y,m-1,d);value.setHours(12,0,0,0);
      if(ymd(value)===date)t=value.getTime();
    }
    if(checked.size>20000)checked.clear();
    checked.set(date,t);
  }
  return t===null?null:new Date(t);
}
function shift(date,n){const d=parse(date);d.setDate(d.getDate()+n);return ymd(d)}
function monday(date){const d=parse(date);return shift(date,-((d.getDay()+6)%7))}
function dayDifference(a,b){
  // Rounding local-noon differences removes the DST hour; dates are never parsed as UTC strings.
  return Math.round((parse(b)-parse(a))/86400000);
}
function minutes(value){
  if(value==null||typeof value==='boolean'||(typeof value==='string'&&!value.trim()))return null;
  const n=Number(value);return Number.isFinite(n)&&n>=0?n:null;
}
function practiceMinutes(p){return Time.actualMinutes(p)}
function unique(records){
  const out=[],index=new Map();
  for(const r of list(records)){
    if(!r||typeof r!=='object')continue;
    if(r.id==null||r.id===''){out.push(r);continue}
    const id=String(r.id);
    if(!index.has(id)){index.set(id,out.length);out.push(r)}
    else if((Number(r.updatedAt)||0)>(Number(out[index.get(id)].updatedAt)||0))out[index.get(id)]=r;
  }
  return out;
}
function practiceRoomGoal(g){return typeof g?.sourceId==='string'&&g.sourceId.startsWith('practice-room:')&&String(g.id||'').endsWith(':next')}
function goalTitle(g){return String(g.title||'').trim().replace(/\s+/g,' ')}
function visibleGoals(records){
  const result=[],byTitle=new Map();
  for(const goal of records){
    if(!practiceRoomGoal(goal)){result.push(goal);continue}
    const key=goal.date+'\0'+goalTitle(goal);
    if(!byTitle.has(key)){byTitle.set(key,result.length);result.push(goal)}
    else if(goal.completed===true)result[byTitle.get(key)].completed=true;
  }
  return result;
}
function target(plans,period,date){
  const p=plans.find(p=>p.id===period+':'+date&&p.period===period&&p.date===date);
  return p?minutes(p.targetMinutes):null;
}
function nextStage(db,today){
  const candidates=[];
  for(const p of unique(db.performances)){
    if((p.status||'preparing')!=='preparing')continue;
    const sessions=list(p.sessions).filter(s=>s&&parse(s.date)&&s.date>=today&&s.status!=='cancelled'&&s.status!=='completed'&&!s.appeared)
      .slice().sort((a,b)=>a.date.localeCompare(b.date)||String(a.time||'').localeCompare(String(b.time||'')));
    const session=sessions[0]||null;
    const date=session?.date||(parse(p.start)&&p.start>=today?p.start:'');
    if(!date)continue;
    const songTitles=list(p.songLinks).map(link=>list(db.songs).find(s=>s.id===link.songId)?.title||link.title||'').filter(Boolean);
    candidates.push({...copy(p),date,time:session?.time||'',session:copy(session),daysUntil:dayDifference(today,date),songTitles});
  }
  return candidates.sort((a,b)=>a.date.localeCompare(b.date)||a.time.localeCompare(b.time))[0]||null;
}
function nextLesson(db,today){
  return copy(unique(db.lessons).filter(l=>(l.status||'done')==='scheduled'&&parse(l.date)&&l.date>=today)
    .sort((a,b)=>a.date.localeCompare(b.date)||String(a.startTime||'').localeCompare(String(b.startTime||'')))[0]||null);
}
function recentSong(db,practices,today){
  const ordered=practices.filter(p=>parse(p.date)&&p.date<=today&&p.songId&&p.practiceMode!=='training')
    .slice().sort((a,b)=>b.date.localeCompare(a.date)||(Number(b.created)||0)-(Number(a.created)||0));
  for(const p of ordered){const song=list(db.songs).find(s=>s&&s.id===p.songId);if(song)return {song:copy(song),practice:copy(p),date:p.date}}
  return null;
}
/** Weeks available in the calendar: real recordings/practices and non-cancelled schedules. */
function weekBounds(db={},options={}){
  const today=options.today||ymd(new Date()),current=monday(today),history=[],schedule=[];
  const add=(to,date)=>{if(parse(date))to.push(date)};
  const live=(key)=>unique(db[key]).filter(r=>!list(db.deleted?.[key]).includes(r.id));
  for(const date of list(options.mediaDates))add(history,date);
  for(const entry of list(options.timeEntries))add(history,entry.date);
  for(const p of live('practices'))add(history,p.date);
  for(const lesson of live('lessons'))if(lesson.status!=='cancelled')add(schedule,lesson.date);
  for(const show of live('performances')){
    if(show.status==='cancelled')continue;
    const sessions=list(show.sessions);
    if(sessions.length){for(const session of sessions)if(session.status!=='cancelled')add(schedule,session.date);}
    else add(schedule,show.start);
  }
  const dates=history.concat(schedule).filter(date=>date<=today).sort();
  const first=dates.length?monday(dates[0]):current;
  const future=schedule.filter(date=>date>today).sort();
  const last=future.length?monday(future[future.length-1]):current;
  return {first,last,current};
}
function build(db={},options={}){
  const today=options.today||ymd(options.now==null?new Date():new Date(options.now));
  if(!parse(today))throw Error('올바른 오늘 날짜가 필요해요.');
  const anchor=options.weekStart||today;
  if(!parse(anchor))throw Error('올바른 주간 날짜가 필요해요.');
  const start=monday(anchor),plans=unique(db.practicePlans),practices=unique(db.practices),allGoals=visibleGoals(unique(db.dailyGoals).map(copy)),totals=new Map();
  // Daily time target from onboarding/settings. Without it the model keeps the 30-minute fallback for past days only.
  const defaultDailyTarget=minutes(options.defaultDailyTargetMinutes);
  // Every view uses performed practice time; standalone recording lengths are never added.
  // Without the app's entries: live(practices) — one row per id, deleted ids left out (app/practice-time-model.js).
  const entries=Array.isArray(options.timeEntries)?options.timeEntries:Time.entries(Time.live(db));
  // practiced: the day holds at least one counted session (D2: >= 1 minute after dedup; app/practice-time-model.js) —
  // the day dot, 연속 and "n일" read it; the minutes still add every entry.
  const practiced=new Set();
  for(const p of entries){if(p.kind==='recording'||!parse(p.date)||p.date>today)continue;const actual=p.ref?practiceMinutes(p.ref):minutes(p.minutes)||0;totals.set(p.date,(totals.get(p.date)||0)+actual);if(actual>=Time.COUNT_MIN_MINUTES)practiced.add(p.date)}
  const days=Array.from({length:7},(_,i)=>{
    const date=shift(start,i),actual=totals.get(date)||0,goal=target(plans,'day',date)??(defaultDailyTarget>0?defaultDailyTarget:date<today?30:null),ratio=goal>0?actual/goal*100:null;
    const state=date>today?'future':!practiced.has(date)?'empty':!(goal>0)?'unplanned':ratio<100?'partial':ratio<=120?'met':'high';
    const dayGoals=allGoals.filter(g=>g.date===date),goalsComplete=dayGoals.length>0&&dayGoals.every(g=>g.completed===true);
    return {date,label:labels[parse(date).getDay()],minutes:actual,practiced:practiced.has(date),targetMinutes:goal,ratio,state,today:date===today,
      goalCount:dayGoals.length,goalsComplete,timeMet:goal>0&&actual>=goal};
  });
  // Where the week target comes from, so the UI can say it: 'week' = this week's own plan, 'daily' = the settings
  // daily target on all seven days, 'days' = a sum that includes day plans (or the past-day fallback), null = none.
  let targetMinutes=target(plans,'week',start),targetSource=targetMinutes!=null?'week':null,targetCount=null;
  // 주에 며칠 (처음 안내, 2026-12-05): a week row may carry targetCount (days a week). A later week with no row of its own
  // keeps the newest earlier row that has one ('count'). Rows without targetCount change nothing.
  const own=plans.find(p=>p.id==='week:'+start&&p.period==='week'&&p.date===start);
  if(targetSource==='week'&&Number(own?.targetCount)>0)targetCount=Number(own.targetCount);
  if(targetMinutes==null&&!own){
    let carried=null;
    for(const p of plans)if(p&&p.period==='week'&&parse(p.date)&&p.date<start&&Number(p.targetCount)>0&&minutes(p.targetMinutes)!=null&&(!carried||p.date>carried.date))carried=p;
    if(carried){targetMinutes=minutes(carried.targetMinutes);targetSource='count';targetCount=Number(carried.targetCount);}
  }
  if(targetMinutes==null&&days.every(d=>d.targetMinutes!=null)){
    targetMinutes=days.reduce((n,d)=>n+d.targetMinutes,0);
    targetSource=defaultDailyTarget>0&&days.every(d=>target(plans,'day',d.date)==null)?'daily':'days';
  }
  const bounds=weekBounds(db,{...options,today});
  const actualMinutes=days.reduce((n,d)=>n+d.minutes,0);
  // The label belongs to the displayed week. Start at its latest practiced day,
  // then count consecutive calendar dates even when the run crosses Monday.
  let cursor=days.slice().reverse().find(d=>d.practiced)?.date,streak=0;
  while(cursor&&practiced.has(cursor)){streak++;cursor=shift(cursor,-1)}
  const goals=visibleGoals(unique(db.dailyGoals).filter(g=>g.date===today).map((g,i)=>({...copy(g),_index:i})))
    .sort((a,b)=>(Number(a.order)||0)-(Number(b.order)||0)||a._index-b._index).map(g=>{delete g._index;return g});
  const completed=goals.filter(g=>g.completed===true).length;
  const recommendationCandidates=unique(db.assignments).filter(t=>t.status!=='done'&&(!t.startDate||today>=t.startDate)&&(!t.dueDate||today<=t.dueDate))
    .map(t=>({title:String(t.title||''),source:'homework',sourceId:t.id}));
  const latestSong=recentSong(db,practices,today)?.song;
  recommendationCandidates.push({title:latestSong?latestSong.title+' 한 번 연습하기':'호흡과 발성 연습하기',source:'recommendation',sourceId:latestSong?'song:'+latestSong.id:'basic:breathing'});
  return {today,goals,goalProgress:{total:goals.length,completed,ratio:goals.length?completed/goals.length*100:null},
    week:{start,end:shift(start,6),current:start===monday(today),firstWeek:bounds.first,lastWeek:bounds.last,canPrevious:start>bounds.first,canNext:start<bounds.last,days,actualMinutes,targetMinutes,targetSource,dailyTargetMinutes:defaultDailyTarget>0?defaultDailyTarget:null,ratio:targetMinutes>0?actualMinutes/targetMinutes*100:null,streak,...(targetCount?{targetCount}:{})},
    stage:nextStage(db,today),lesson:nextLesson(db,today),recent:recentSong(db,practices,today),recommendationCandidates};
}
/** Call mutations inside VZ.change. updatedAt and tombstones belong to core/data-merge. */
function setGoal(db,id,completed){
  if(typeof completed!=='boolean')throw Error('완료 상태를 확인해 주세요.');
  const goal=list(db.dailyGoals).find(g=>g&&g.id===id);
  if(!goal)return false;
  if(practiceRoomGoal(goal)){
    const title=goalTitle(goal);
    for(const same of db.dailyGoals)if(same?.date===goal.date&&practiceRoomGoal(same)&&goalTitle(same)===title)same.completed=completed;
  }else goal.completed=completed;
  return true;
}
function planMinutes(value){const n=minutes(value);if(value==null||value==='')return null;if(n==null)throw Error('목표 시간을 확인해 주세요.');return n}
// Local optimistic guard: compare only the goal editor's day/week inputs.
function planSnapshot(db,date){
  if(!parse(date))throw Error('목표 날짜를 확인해 주세요.');
  const start=monday(date),end=shift(start,6);
  const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?
    Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
  const stable=rows=>rows.map(r=>JSON.stringify(canonical(r))).sort();
  return JSON.stringify({
    goals:stable(list(db.dailyGoals).filter(g=>g?.date===date)),
    plans:stable(list(db.practicePlans).filter(p=>p&&(
      p.period==='day'&&p.date>=start&&p.date<=end||p.period==='week'&&p.date===start)))
  });
}
/** 'done' for a completed goal, 'recorded' for a goal with a 수행 기록 (its record, its practice row 'goal:<id>', or a
 * practice record linked to it by goalId — 오늘 연습's 오늘 기록 연결), '' otherwise. The plan editor never drops these,
 * so a check and its minutes are not left without their goal. */
function keptGoal(db,goal){
  if(!goal)return '';
  if(goal.completed===true)return 'done';
  return goal.performance||list(db?.practices).some(p=>p&&(p.id==='goal:'+goal.id||p.goalId===goal.id))?'recorded':'';
}
function savePlan(db,input){
  const date=input?.date;
  if(!parse(date))throw Error('목표 날짜를 확인해 주세요.');
  if(has(input,'expectedSnapshot')&&input.expectedSnapshot!==planSnapshot(db,date))throw Error('목표나 시간 설정이 변경됐어요. 입력을 확인한 뒤 창을 다시 열어 주세요.');
  let goals=list(db.dailyGoals),plans=list(db.practicePlans);
  if(has(input,'goals')){
    if(!Array.isArray(input.goals))throw Error('목표 목록을 확인해 주세요.');
    const previous=new Map(goals.filter(g=>g.date===date).map(g=>[g.id,g])),seen=new Set();
    const otherIds=new Set(goals.filter(g=>g.date!==date).map(g=>g.id));
    let nextOrder=Math.max(-1,...[...previous.values()].map(g=>Number(g.order)||0))+1;
    const next=input.goals.map(g=>{
      if(!g||typeof g.id!=='string'||!g.id||seen.has(g.id)||otherIds.has(g.id))throw Error('서로 다른 목표 ID가 필요해요.');
      seen.add(g.id);
      const old=previous.get(g.id),title=String(g.title??old?.title??'').trim(),source=g.source||old?.source||'personal';
      if(!title||!['homework','personal','recommendation'].includes(source))throw Error('목표 내용과 출처를 확인해 주세요.');
      // A new goal may name its song (a recommendation always does; a goal made from a score memo does too).
      return {...old,...(!old&&g.recommendation?{songId:String(g.songId||''),recommendation:copy(g.recommendation)}:!old&&g.songId?{songId:String(g.songId)}:{}),id:g.id,date,title,source,sourceId:String(g.sourceId??old?.sourceId??''),
        completed:typeof g.completed==='boolean'?g.completed:old?.completed===true,order:old?Number(old.order)||0:nextOrder++};
    });
    // Leaving a goal out removes it, except completed goals and goals with a 수행 기록: those stay as they are.
    const kept=[...previous.values()].filter(g=>!seen.has(g.id)&&keptGoal(db,g));
    goals=goals.filter(g=>g.date!==date).concat(kept,next);
  }
  for(const [key,period,planDate] of [['targetMinutes','day',date],['weekTargetMinutes','week',monday(date)]]){
    if(!has(input,key))continue;
    const id=period+':'+planDate,old=plans.find(p=>p.id===id);
    const plan={...old,id,period,date:planDate,targetMinutes:planMinutes(input[key])};
    plans=plans.filter(p=>p.id!==id).concat(plan);
  }
  // Validate the complete request before publishing either array.
  if(has(input,'goals'))db.dailyGoals=goals;
  if(has(input,'targetMinutes')||has(input,'weekTargetMinutes'))db.practicePlans=plans;
  return true;
}
/* 오늘 위쪽 A안 (owner, 2026-12-05: "위쪽은 a안"). What the summary card at the top of 오늘 says. Nothing is counted again
 * here: x is today against its target as VzipTodayPractice.compute gives it (VZ.todayPractice — this model's week.days),
 * week is build().week of this week, and a practised day is week.days[].practiced (D2: a session of at least 1 minute,
 * app/practice-time-model.js). Pure. */
const duration=value=>{const n=Math.max(0,Math.round(Number(value)||0));return n>=60?Math.floor(n/60)+'시간'+(n%60?' '+n%60+'분':''):n+'분';};
/** → {minutes, targetMinutes, percent, fill (0–1 of the ring), met, left (minutes still to go), weekMinutes, ring ("55%"),
 *  today ("오늘 35분 / 목표 1시간"), say ("25분 더 하면 오늘 목표 · 이번 주 1시간 21분" | "목표 달성 · 이번 주 …"),
 *  days:[{date, label, today, practiced}] (Monday first)}. */
function top(x,week){
  const minutes=Math.max(0,Number(x?.minutes)||0),target=Number(x?.targetMinutes)>0?Number(x.targetMinutes):null;
  const percent=target?(x.percent!=null&&Number.isFinite(Number(x.percent))?Number(x.percent):Math.round(minutes/target*100)):null;
  // "목표 달성" from the percent the ring shows (100% or more), so the number and the words never disagree.
  const met=target!=null&&percent>=100,left=target&&!met?Math.max(1,Math.round(target-minutes)):0;
  const weekMinutes=Math.max(0,Number(week?.actualMinutes)||0);
  const days=list(week?.days).slice(0,7).map(d=>({date:String(d?.date||''),label:String(d?.label||''),today:d?.today===true,
    practiced:d?.practiced!==false&&(Number(d?.minutes)||0)>=Time.COUNT_MIN_MINUTES}));
  return {minutes,targetMinutes:target,percent,fill:target?Math.min(1,minutes/target):0,met,left,weekMinutes,
    ring:percent==null?'–':percent+'%',
    today:'오늘 '+duration(minutes)+(target?' / 목표 '+duration(target):' · 목표 없음'),
    say:[met?'목표 달성':target?duration(left)+' 더 하면 오늘 목표':'','이번 주 '+duration(weekMinutes)].filter(Boolean).join(' · '),
    days};
}
/** The eight 기본기 of the 단계 block as small bars, from what 단계 shows (VZ.levels.areas(): app/levels-model.js skills).
 * fill = how full the current step is: the days met toward the next step (next.count / next.need; all five earned: full);
 * 기준 맞추는 중: the times measured of timesNeed (RULES.calibrationTimes). focus = the area of today's 기본기 focus.
 * → [{id, title, state ('earned' | 'calibrating' | 'none'), step, fill, short, label, focus}]. Pure. */
function levelBars(areas,{focus=''}={}){
  return list(areas).filter(a=>a&&a.id).map(a=>{
    const step=a.state==='step'?Math.max(0,Math.min(5,Number(a.step)||0)):0,state=step?'earned':a.state==='calibrating'?'calibrating':'none';
    let fill=0,short,said;
    if(a.state==='calibrating'){
      const need=Number(a.timesNeed)>0?Number(a.timesNeed):3,times=Math.max(0,Math.min(need,Number(a.times)||0));
      fill=times/need;short='기준 '+times+'/'+need;said='기준 맞추는 중, '+need+'번 중 '+times+'번 쟀어요';
    }else if(a.state==='step'){
      const need=Number(a.next?.need)||0,count=Math.max(0,Math.min(need,Number(a.next?.count)||0));
      fill=a.next?(need?count/need:0):1;short=step?step+'단계':'1단계 전';
      said=(step?step+'단계':'아직 1단계 전')+(a.next&&count?', '+a.next.step+'단계까지 '+need+'일 중 '+count+'일':'');
    }else if(a.state==='soon'){short=said='준비 중';}
    else short=said='아직';
    const title=String(a.title||'');
    return {id:String(a.id),title,state,step,fill,short,label:title+', '+said+', 자세히 보기',focus:!!focus&&a.id===focus};
  });
}
// nextStage: also read by 내 곡's 무대 곡 card (app/views-main.js), so both say the same next stage.
return {build,weekBounds,setGoal,savePlan,planSnapshot,keptGoal,nextStage,top,levelBars,duration};
});

