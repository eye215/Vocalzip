/* 오늘의 연습 — today's ONE set, built for the day (pure model: no DOM, storage or network; also loaded by Node tests).
 * It evolves 오늘 연습 세트 (app/practice-set-model.js): the session, the clock, the time rules and the goal rows are
 * that model's; this file decides WHAT is in today's set and how its result is kept.
 *
 * Order of a day's set (owner 2026-12-01: "레슨 지적은 몸풀고 목풀고 해야지", "기본기 뒤에 … 레슨지적 다음 노래"):
 *   0. ① 보이스 체크 (below), when it is in the set.
 *   1. One exercise from each built-in group the person keeps on, in GROUPS order (목 풀기 → 호흡 → 발성 → 음감 → 리듬; a
 *      group is added by adding it to GROUPS and its exercises to CATALOG). Inside a group the exercises left ON
 *      rotate by the date: the same day always gives the same one, and none repeats until the list is through.
 *      기본기 추천: the exercise of today's 기본기 focus (app/levels-model.js focus — the area one more day from its
 *      next step, else one not measured yet, else the one measured longest ago) takes its group's place today
 *      (step.focus says why), when it is on. options.focus (내 로드맵, app/roadmap-model.js — what the recordings
 *      show to fix) takes its place when given: each of its exercises first in its own group.
 *      An own step tagged for a group (prefs.replace) takes that group's place instead.
 *   2. 내 목표: the person's own steps from 오늘 연습 세트 (today's goals — one about a song too —, 반복 목표, what a saved
 *      요일/기본 세트 holds, the automatic warm-up when 목 풀기·호흡·발성 all rest).
 *   3. 숙제 · 놓친 레슨 지적 from 다음 연습 (app/growth-next-model.js), at most NEXT_MAX in total. A homework that is
 *      already one of today's goals is that goal's step moved here (so finishing it checks the goal). With every
 *      기본기 group resting and no own step, they follow ① 보이스 체크.
 *   4. 곡 (the group SONG, on unless turned off in 고르기), as 오늘 연습 세트 always ended: ONE automatic step
 *      "곡에 적용하기 · <곡>" — the running monthly plan's song, else the latest practised song; left out when a
 *      homework of today's set already covers a song — and then the optional 녹음 step (of the last song of the set).
 *      songWhy() is the line that says why a song is there.
 *      The step carries ONE 가사·표현 task of the former 노래 연습실 (APPLY_TASKS, step.roomTask): the 5 tasks take turns by
 *      the date like a group's exercises; a performance (나의 공연) within PERFORMANCE_DAYS gives 공연 연습 instead; a
 *      rest day (today's 보이스 체크 목 상태 ≤ 2, or a 노래 연습실 submission of today that says rest) gives the task
 *      done without singing. No step (곡 off, or covered), no task. Nothing of the room is written: no practiceRoom row.
 *   Today's edits (편집, app/practice-set.js; this device, today only): options.own is today's list in the person's order —
 *   내 목표, 숙제 · 레슨 지적 (moved or retimed) and the 곡 part (곡에 적용하기 with another song: setApplySong) — and
 *   options.skip the 숙제 · 레슨 지적 taken out for today (leadKey; the homework or the point itself stays).
 *   Optional: a 30-second take before the first and after the last step (prefs.recording).
 *   Step ① 보이스 체크 30초 (2026-11-26, VOICE; options.voiceCheck): when no 매일 보이스 체크 is saved today and it is on in 고르기 (groupsOff
 *   ['voice-check'], default on), the full set starts with a LINK step (kind 'voice-check'): it opens the check
 *   (app/voice-check.js) and is done when the check saves. The check writes its own practice row with its own minutes;
 *   the set's clock never runs on this step and its item keeps seconds 0 / minutes 0, so the time counts once. Its
 *   목 상태 (1–2) feeds restToday, so 곡에 적용하기 of the same set becomes the task done without singing. 따라 하기
 *   (a set of one step) never has it.
 *
 * WHERE THINGS ARE KEPT — no new list, only rows of lists that already sync:
 *   practicePlans  {id:'daily-set-prefs', kind:'daily-set-prefs', off, groupsOff, replace, recording, recordSongId,
 *                   phrase, comfort}                       what 오늘의 연습 고르기 holds
 *   practices      {id:'practice-set:<sessionId>', practiceSetId, practiceTimeSource:'practice-set', dailySet:{v, minutes,
 *                   items, recording}}                     ONE row per finished set: real active minutes and, per item,
 *                                                          done/skipped, seconds, hold seconds and accuracy, the
 *                                                          wobble (sd, cent) of each held note, and `measures`
 *                                                          ([{area, kind, value, unit, …}]) for 기본기 단계; the 녹음
 *                                                          step's item may carry aiCoach / aiCoachAt (AI 청취 코멘트,
 *                                                          asked for after a confirm; optional, see setCoach)
 *   A finished goal step still writes that goal's single row 'goal:<goalId>' and a song section its own song row
 *   (app/practice-set-model.js save), so time is never counted twice and a song keeps its minutes.
 * 따라 하기 (2026-11-26) is a set of ONE step (kind 'next', step.guide, mode 'guide'; app/guided-practice.js): saved as this
 *   same run row — a homework step puts the assignment in completed / assignmentReps (one practice, 'N회'; never done) —
 *   and its done step checks today's goal made from it; with a song it is that song's row (songId, practiceMode 'song').
 *   Its step id 'guide:<key>' tells such a run (isGuideRun).
 * Time: only seconds the runner was active on a step (or minutes typed for an own step); a recording's length never. */
(function(root,factory){
  const node=typeof module==='object'&&module.exports;
  const req=(path,name)=>node?require(path):root[name];
  const api=factory({set:()=>req('./practice-set-model.js','VzipPracticeSet'),next:()=>req('./growth-next-model.js','VzipGrowthNext'),
    routines:()=>req('./goal-routines.js','VzipGoalRoutines'),levels:()=>req('./levels-model.js','VzipLevels'),
    room:()=>req('./practice-room-model.js','VocalzipPracticeRoomModel')});
  if(node)module.exports=api;else root.VzipDailySet=api;
})(typeof self!=='undefined'?self:globalThis,dep=>{
'use strict';
const list=v=>Array.isArray(v)?v:[];
const isDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v);
const live=(db,key)=>{const gone=new Set(list(db?.deleted?.[key]).map(String));return list(db?.[key]).filter(x=>x&&typeof x==='object'&&!gone.has(String(x.id)));};
const dayNumber=date=>Math.round(Date.UTC(+date.slice(0,4),+date.slice(5,7)-1,+date.slice(8,10))/86400000);
const round3=n=>Math.round(n*1000)/1000;
const NEXT_MAX=2,NEXT_MINUTES=3,TAKE_SECONDS=30,MAX_STEPS=12;
const PREFS_ID='daily-set-prefs',PREFS_KIND='daily-set-prefs';

/** Built-in groups, in the order of a set. A group is one more line here plus its exercises below (리듬 came that way). */
const GROUPS=[
  {id:'loosen',title:'목 풀기',line:'몸과 목의 힘을 풀어요'},
  {id:'breath',title:'호흡',line:'숨을 고르게 길게 써요'},
  {id:'voice',title:'발성',line:'편한 소리를 길게 이어요'},
  {id:'ear',title:'음감',line:'들은 음을 그대로 내요'},
  {id:'rhythm',title:'리듬',line:'박자에 맞춰 소리를 내요'}
];
/** Built-in exercises as data: {id, group, title, why (one line), minutes (planned), mic, mode, …mode fields}.
 * mode 'timed'  steps:[{text, seconds}]                         a line to follow and a countdown
 *      'breath' inhale, outs:[seconds…], rest, sound           paced breathing; `measure` is the hook for the measured
 *                                                              "스" length of a later version (null = not measured)
 *      'follow' pattern (semitones from 도), keys, beat, sing   the app plays the pattern, then it is your turn
 *      'hold'   offsets | count (notes from the comfortable range), hold (s), tolerance (cent), syllable
 *                                                              the app plays a note; hold it inside the tolerance
 *               measure:[area…]                                the 기본기 areas its result is a measure of
 *                                                              (app/levels-model.js fromHold; needs the mic)
 * The measuring exercises of 호흡 · 리듬 · 비브라토 (the numbers: app/daily-measure-model.js; all but 'hiss' need the
 * mic, a timer without it, then nothing is measured):
 *      'hiss'    tries, inhale                                  one “스~” as long as possible on a stopwatch the person
 *                                                              stops: its length always; its evenness when the mic
 *                                                              (asked like the others, 2026-11-30) hears it
 *      'rhythm'  (rounds from the 리듬 step reached)            listen to a bar of “타”, say it back on the next bar
 *      'vibrato' offsets, hold, cue, syllable                   an 8-second tone: straight, then vibrato on the cue
 *      'scale'   syllable                                       a scale (or the arpeggio from 음정 4단계) sung back to the
 *                                                              beat, the key rising a semitone a round (음정 · 음역)
 *      'siren'   tries, hold, syllable                          a glide up and back down (소리 길)
 *      'harmony' (keys and notes: app/pitch-lane.js harmonyPlan)  화음 넣어 부르기: hear a short melody and the line a
 *                                                              third above it, then sing that line while the melody plays
 *                                                              softly. Judged note by note like the scale; NO measures
 *                                                              (not a 기본기 단계 measurement).
 * optIn: true — an exercise that is OFF until the person turns it on in 고르기 (so adding it changes no existing set).
 *   고르기 keeps it on as off[id] === false (the same map of booleans; an absent entry means the default, off).
 * 'hold' with tops:[semitones from the top of the comfortable range…] and vowels:[…] is 고음 (맨 위 음 유지).
 * adapt: 'sustain' | 'vibrato' | 'breath' | 'path' — the exercise grows with the area's step or record (adapt() below). */
const CATALOG=[
  {id:'loosen-neck',group:'loosen',title:'목·어깨 풀기',why:'목과 어깨 힘이 풀리면 소리가 훨씬 편하게 나와요',minutes:3,mic:false,mode:'timed',
    steps:[{text:'어깨를 귀까지 올렸다가 툭 떨어뜨려요',seconds:55},{text:'고개를 천천히 좌우로 기울여요',seconds:55},{text:'입을 크게 벌려 하품하듯 목 안을 열어요',seconds:55}]},
  {id:'loosen-liptrill',group:'loosen',title:'립트릴',why:'입술을 떨면 목에 힘을 주지 않고 숨을 흘려보낼 수 있어요',minutes:3,mic:false,mode:'timed',
    steps:[{text:'입술을 가볍게 붙이고 “부르르” 떨어요',seconds:55},{text:'떨면서 낮은 음에서 높은 음으로 천천히 올라가요',seconds:55},{text:'높은 음에서 낮은 음으로 미끄러지듯 내려와요',seconds:55}]},
  {id:'loosen-siren',group:'loosen',title:'사이렌',why:'낮은 음에서 높은 음까지 미끄러지듯 이으면 소리 길이 부드럽게 열려요',minutes:3,mic:true,mode:'siren',
    tries:3,hold:10,syllable:'우~',text:'“우~”로 낮은 음에서 높은 음까지 미끄러지듯 올라갔다 내려와요',measure:['path'],adapt:'path'},
  {id:'loosen-hum',group:'loosen',title:'허밍',why:'작은 허밍은 목을 부드럽게 깨워 줘요',minutes:3,mic:false,mode:'timed',
    steps:[{text:'입을 다물고 편한 음으로 “음~” 해요',seconds:55},{text:'코와 입술이 간질간질 울리는지 느껴 봐요',seconds:55},{text:'“음~”으로 아는 노래 한 줄을 흥얼거려요',seconds:55}]},
  {id:'breath-s',group:'breath',title:'“스~” 길게 내쉬기',why:'숨을 고르게 오래 내쉴수록 긴 소절이 편해져요',minutes:3,mic:false,mode:'breath',
    inhale:4,outs:[8,8,10,10,12,12,14,14,16],rest:2,sound:'스~',measure:null,adapt:'breath'},
  {id:'breath-pulse',group:'breath',title:'“스, 스, 스” 끊어 내쉬기',why:'배로 숨을 끊어 쓰는 힘이 리듬 있는 노래를 받쳐 줘요',minutes:3,mic:false,mode:'timed',
    steps:[{text:'4초 들이쉬고 “스, 스, 스” 짧게 세 번 내쉬어요',seconds:50},{text:'배가 톡톡 들어가는지 손을 대고 느껴 봐요',seconds:50},{text:'“스, 스, 스, 스~” 마지막은 길게 내쉬어요',seconds:50}]},
  {id:'voice-liptrill5',group:'voice',title:'립트릴 5음',why:'입술을 떨며 음을 오르내리면 목에 힘이 덜 들어가요',minutes:3,mic:false,mode:'follow',
    pattern:[0,2,4,5,7,5,4,2,0],keys:[0,1,2,3,4,5,4,3,2,1,0],beat:.42,sing:8,text:'들은 다섯 음을 립트릴로 따라 해요'},
  {id:'voice-hum',group:'voice',title:'허밍 롱톤',why:'입을 다문 소리는 음을 맞추는 데만 집중하기 좋아요',minutes:3,mic:true,mode:'hold',
    offsets:[0,2,4,2,0],hold:4,tolerance:25,syllable:'음~',text:'들린 음을 “음~”으로 4초 동안 이어요',measure:['sustain','range']},
  {id:'voice-mum',group:'voice',title:'“멈” 롱톤',why:'“ㅁ”으로 시작하면 소리가 앞으로 모여서 편해져요',minutes:3,mic:true,mode:'hold',
    offsets:[0,3,5],hold:6,tolerance:25,syllable:'멈~',text:'들린 음을 “멈~”으로 6초 동안 이어요',measure:['sustain','range'],adapt:'sustain'},
  {id:'ear-follow',group:'ear',title:'음 따라 부르기',why:'듣고 바로 같은 음을 내는 힘이 음정의 바탕이에요',minutes:3,mic:true,mode:'hold',
    count:5,hold:4,tolerance:25,syllable:'아~',text:'들린 음을 “아~”로 4초 동안 이어요',measure:['pitch','range']},
  {id:'breath-hiss',group:'breath',title:'“스~” 길게',why:'한 번에 길고 고르게 내쉬는 숨이 긴 소절을 받쳐 줘요',minutes:2,mic:true,mode:'hiss',
    tries:2,inhale:3,text:'크게 들이쉬고 “스~”를 한 번에 최대한 길게 내쉬어요',measure:['breath']},
  {id:'voice-vibrato',group:'voice',title:'롱톤 비브라토',why:'곧게 내다가 원할 때 떨 수 있으면 긴 음 끝이 자연스러워져요',minutes:3,mic:true,mode:'vibrato',
    offsets:[0,4],hold:8,cue:4,syllable:'아~',text:'들린 음을 8초 동안 이어요. 처음엔 곧게, 신호가 울리면 떨어요',measure:['vibrato'],adapt:'vibrato'},
  {id:'voice-high',group:'voice',title:'맨 위 음 유지',why:'편한 음역 맨 위를 힘주지 않고 내는 연습이 고음을 편하게 해 줘요',minutes:2,mic:true,mode:'hold',
    tops:[-3,-1,0,0,0],vowels:['아~','아~','아~','에~','이~'],hold:2,tolerance:25,syllable:'아~',text:'들린 음을 힘주지 않고 2초 동안 이어요. 목이 불편하면 건너뛰어요',measure:['high','range']},
  {id:'ear-scale',group:'ear',title:'스케일 따라 부르기',why:'음을 차례로 정확히 짚는 힘이 멜로디를 바르게 만들어요',minutes:3,mic:true,mode:'scale',
    syllable:'아',text:'들은 스케일을 화면의 박자에 맞춰 “아”로 따라 불러요',measure:['pitch','range']},
  {id:'rhythm-ta',group:'rhythm',title:'“타” 따라 하기',why:'박자를 듣고 제때 소리 내는 힘이 노래의 리듬을 살려요',minutes:3,mic:true,mode:'rhythm',
    text:'한 마디를 듣고, 다음 마디에 같은 리듬을 “타”로 따라 해요',measure:['rhythm']},
  {id:'ear-harmony',group:'ear',title:'화음 넣어 부르기',why:'들리는 멜로디보다 한 칸 위 음을 불러요',minutes:3,mic:true,mode:'harmony',optIn:true,
    text:'멜로디 위로 3도'}
];
/** 곡: not a rotation of exercises but the automatic end of a set (곡에 적용하기, then the optional 녹음). */
const SONG={id:'song',title:'곡',line:'오늘 연습을 곡에 적용하고, 원하면 녹음해요'};
/** 보이스 체크: step ① of the full set (a link to the 30-second check, no clock of its own). */
const VOICE={id:'voice-check',title:'보이스 체크',line:'30초로 오늘 목 상태를 남겨요'};
/** A 매일 보이스 체크 saved on a date (its own practice row, app/voice-check.js). */
const voiceDone=(db,today)=>live(db,'practices').some(p=>p.date===today&&(p.voiceCheck&&typeof p.voiceCheck==='object'||p.practiceTimeSource==='voice-check'));
const voiceStep=()=>({kind:'voice-check',id:'voice-check',title:'보이스 체크 30초',minutes:1,mic:true,
  why:'같은 30초 루틴으로 오늘 목 상태를 남겨요. 이 시간은 보이스 체크 기록에만 세요.'});
/** The 가사·표현 tasks of the former 노래 연습실 (practice-room/app.js TASKS: the same keys, names and `goal` line — a
 * test keeps the words the same). ROTATION takes turns; performance and the no-voice reflection come by rule. */
const APPLY_TASKS={
  connect:{name:'두 구절 연결하기',text:'나누어 연습한 구절을 이어 부르고 두 녹음을 비교해요.',vocal:true},
  reflection:{name:'가사의 상대와 목적 정하기',text:'누구에게, 무엇을 전하고 싶은지 구체적으로 적어봐요.',vocal:false},
  delivery:{name:'가사를 말로 전하기',text:'가사를 말하듯 읽고 누구에게 전하는지 들어봐요.',vocal:true},
  expressive:{name:'표현을 담은 한 구절',text:'좋아하는 한 구절을 부르고 의도한 표현을 기록해요.',vocal:true},
  scene:{name:'상황 속 한 구절',text:'장면의 상황과 상대를 떠올리며 한 구절을 불러봐요.',vocal:true},
  performance:{name:'공연 연습 녹음과 회고',text:'현재 준비한 노래를 녹음하고 다음 개선점 하나를 정해요.',vocal:true}
};
const ROTATION=['connect','reflection','delivery','expressive','scene'],PERFORMANCE_DAYS=30;
/** Why a task is today's: the small line under it on the doing screen. */
const APPLY_WHY={rotation:'가사·표현 연습 5개가 돌아가며 나와요 · 원래 노래 연습실에 있던 연습',rest:'직접 남긴 불편함이나 목 상태를 우선했어요 · 소리 없이 해요',
  performance:'공연이 30일 안에 있어서 공연 연습을 해요'};
const daysBetween=(a,b)=>dayNumber(b)-dayNumber(a);
/** Days to the next performance (나의 공연 still in preparation: its next session not cancelled or done, else its
 * start) from today; null without one. The same reading as app/song-pick-model.js. */
function nextPerformance(db,today){
  let best=null;
  for(const p of live(db,'performances')){
    if((p.status||'preparing')!=='preparing')continue;
    const dates=[...list(p.sessions).filter(x=>x&&isDate(x.date)&&x.date>=today&&!['cancelled','completed'].includes(x.status)).map(x=>x.date),...(isDate(p.start)&&p.start>=today?[p.start]:[])];
    for(const d of dates){const n=daysBetween(today,d);if(best==null||n<best)best=n;}
  }
  return best;
}
/** Today's condition as the set can see it: 'rest' when the latest 보이스 체크 of today says 목 상태 1–2, or a 노래 연습실
 * submission of today says rest (app/practice-room-model.js conditionFor); '' otherwise. Only today's: an old
 * submission would keep every later day silent. */
function restToday(db,today){
  const checks=live(db,'practices').filter(p=>p.date===today&&p.voiceCheck&&typeof p.voiceCheck==='object')
    .sort((a,b)=>(Number(a.voiceCheck.at)||Number(a.created)||0)-(Number(b.voiceCheck.at)||Number(b.created)||0));
  const rating=checks.map(p=>p.voiceCheck.selfRating).filter(Number.isInteger).at(-1);
  if(rating!=null&&rating<=2)return 'rest';
  const R=dep.room();
  if(R?.conditionFor)for(const p of live(db,'practices'))if(p.date===today&&p.practiceRoom&&!p.practiceRoom.demo){try{if(R.conditionFor(p.practiceRoom)==='rest')return 'rest';}catch{}}
  return '';
}
/** The 가사·표현 task of 곡에 적용하기 on a date: {key, name, text, vocal, why ('rest' | 'performance' | 'rotation')}. */
function applyTask(db,today){
  if(!isDate(today))return null;
  const info=key=>({key,...APPLY_TASKS[key]});
  if(restToday(db,today)==='rest')return {...info('reflection'),why:'rest'};
  const d=nextPerformance(db,today);
  if(d!=null&&d>=0&&d<=PERFORMANCE_DAYS)return {...info('performance'),why:'performance'};
  return {...info(ROTATION[((dayNumber(today)%ROTATION.length)+ROTATION.length)%ROTATION.length]),why:'rotation'};
}
/** The words of a step's task (name, text, the why line), null for a step without one. */
function applyInfo(st){
  const t=st&&APPLY_TASKS[st.roomTask];
  return t?{key:st.roomTask,name:t.name,text:t.text,vocal:t.vocal,why:APPLY_WHY[st.roomWhy]||APPLY_WHY.rotation}:null;
}
const withTask=(s,t)=>t?{...s,roomTask:t.key,roomWhy:t.why}:s;
const groupIds=()=>GROUPS.map(g=>g.id);
const groupOf=id=>GROUPS.find(g=>g.id===id)||(id===SONG.id?SONG:id===VOICE.id?VOICE:null);
const exercise=id=>CATALOG.find(e=>e.id===id)||null;
const exercisesOf=group=>CATALOG.filter(e=>e.group===group);

/* ---------- 고르기 (prefs) ---------- */
const validComfort=c=>c&&Number.isInteger(c.low)&&Number.isInteger(c.high)&&c.low>=36&&c.high<=88&&c.high-c.low>=4?{low:c.low,high:c.high}:null;
function cleanPrefs(raw){
  const row=raw&&typeof raw==='object'?raw:{},off={},groupsOff={},replace={};
  for(const e of CATALOG){if(e.optIn)off[e.id]=row.off?.[e.id]!==false;else if(row.off?.[e.id]===true)off[e.id]=true;}
  for(const g of [...GROUPS,SONG,VOICE])if(row.groupsOff?.[g.id]===true)groupsOff[g.id]=true;
  // A group always keeps one exercise on (a whole group is turned off with groupsOff).
  for(const g of GROUPS){const ex=exercisesOf(g.id);if(ex.length&&ex.every(e=>off[e.id]))delete off[ex[0].id];}
  for(const [key,group] of Object.entries(row.replace&&typeof row.replace==='object'?row.replace:{}))if(groupIds().includes(group)&&key.length<=200)replace[key]=group;
  return {off,groupsOff,replace,recording:row.recording===true,recordSongId:String(row.recordSongId||''),phrase:String(row.phrase||'').trim().slice(0,80),comfort:validComfort(row.comfort)};
}
/** What 고르기 holds (defaults: everything on, no recording). */
const prefs=db=>cleanPrefs(live(db,'practicePlans').find(p=>p.id===PREFS_ID&&p.kind===PREFS_KIND));
/** `off` with one exercise turned on or off (an optIn exercise is kept on as false; any other is on when absent). */
function offWith(off,id,on){
  const next={...off},e=exercise(id);
  if(on){if(e?.optIn)next[id]=false;else delete next[id];}else next[id]=true;
  return next;
}
/** `off` as it is written: an optIn exercise at its default (off) is left out, so 고르기's row only grows by a choice. */
const storedOff=off=>Object.fromEntries(Object.entries(off||{}).filter(([id,v])=>!(exercise(id)?.optIn&&v===true)));
/** Turn one exercise on or off. Throws when it would leave its group (still on) with none. */
function setExercise(pf,id,on){
  const e=exercise(id);if(!e)throw Error('연습을 찾지 못했어요.');
  let off={...pf.off};
  if(on)off=offWith(off,id,true);else{
    if(exercisesOf(e.group).every(x=>x.id===id||off[x.id]))throw Error('그룹마다 하나는 켜 두어야 해요. 그룹을 통째로 쉬려면 그룹 스위치를 꺼 주세요.');
    off[id]=true;
  }
  return {...pf,off};
}
function setGroup(pf,group,on){
  if(!groupOf(group))throw Error('그룹을 찾지 못했어요.');
  const groupsOff={...pf.groupsOff};if(on)delete groupsOff[group];else groupsOff[group]=true;
  return {...pf,groupsOff};
}
/** Write 고르기 (call inside VZ.change). `next` is a whole prefs object; {} is 처음대로. */
function savePrefs(db,next){
  const clean=cleanPrefs(next);
  db.practicePlans||=[];
  const at=db.practicePlans.findIndex(p=>p&&p.id===PREFS_ID),row={...(at<0?{}:db.practicePlans[at]),id:PREFS_ID,kind:PREFS_KIND,v:1,...clean,off:storedOff(clean.off)};
  if(at<0)db.practicePlans.push(row);else db.practicePlans[at]=row;
  return clean;
}
/** 처음대로: everything on again. The comfortable range, the recording choice and tags are the person's own answers and stay. */
const resetPrefs=pf=>({...pf,off:{},groupsOff:{}});
/** The exercises of a group that are in rotation. */
const rotation=(pf,group)=>exercisesOf(group).filter(e=>!pf.off[e.id]);
/** The exercise of a group on a date: the ON list, one step per day. */
function pick(pf,group,date){
  const on=rotation(pf,group);
  return on.length?on[((dayNumber(date)%on.length)+on.length)%on.length]:null;
}

/* ---------- today's set ---------- */
/** A stable name for one of the person's own steps (what a 그룹 대신 tag is kept under), '' when it has none. */
function ownKey(db,step){
  if(step.planId)return 'plan:'+step.planId;
  if(step.added&&step.songId)return 'song:'+step.songId+':'+(step.segmentStart??'')+'-'+(step.segmentEnd??'');
  if(step.goalId){
    const goal=live(db,'dailyGoals').find(g=>g.id===step.goalId),routine=goal&&dep.routines()?.routineOf?.(goal);
    if(routine)return 'routine:'+routine;
  }
  return '';
}
const exerciseStep=e=>({kind:'exercise',id:'ex-'+e.id,exercise:e.id,group:e.group,title:e.title,why:e.why,minutes:e.minutes,mic:!!e.mic});
/** Today's 기본기 focus (app/levels-model.js focus), among the exercises the person keeps on. null without one. */
function focusOf(db,today,pf=prefs(db)){
  const L=dep.levels();if(!L?.focus)return null;
  try{return L.focus(db,{today},{isOn:id=>{const e=exercise(id);return !!e&&!pf.off[id]&&!pf.groupsOff[e.group];}});}catch{return null;}
}
/** 숙제 and 놓친 레슨 지적 for today: one of each first, then more of either, NEXT_MAX in all. */
function nextItems(db,today){
  const N=dep.next();if(!N)return [];
  let homework=[],points=[];
  try{homework=N.fromHomework(db,{today});}catch{}
  try{points=N.fromLessonPoints(db,{today});}catch{}
  const out=[homework[0],points[0]].filter(Boolean);
  for(const x of [...homework.slice(1),...points.slice(1)])if(out.length<NEXT_MAX)out.push(x);
  return out.slice(0,NEXT_MAX);
}
const APPLY='곡에 적용하기 · ';
/** The automatic song step of 오늘 연습 세트 (not a section the person added). */
const autoSong=s=>s.kind==='song'&&!s.added;
/** The person's own steps of 오늘 연습 세트 that stay in 오늘의 연습: everything, with two rules. The automatic warm-up
 * gives way to the built-in groups (it stays when 목 풀기·호흡·발성 all rest). The automatic song step is named
 * "곡에 적용하기 · <곡>"; it and the 녹음 step leave when 곡 is turned off in 고르기. */
function ownSteps(set,pf){
  const warm=['loosen','breath','voice'].some(g=>!pf.groupsOff[g]);
  return set.steps.filter(s=>{
    if(s.kind==='warmup'&&!s.first)return !warm;
    if(pf.groupsOff[SONG.id]&&(s.kind==='record'||autoSong(s)))return false;
    return true;
  }).map(applyStep);
}
const applyStep=s=>autoSong(s)&&String(s.title).startsWith('곡 구간 · ')?{...s,apply:true,title:APPLY+String(s.title).slice(7)}:s;
/** The key a 숙제 · 레슨 지적 step keeps across a day ('hw:<assignmentId>' | 'lp:<pointId>'): what an edit of today's
 * list (options.own, options.skip) names it by, whether it came as a 'next' step or as today's homework goal. */
const leadKey=s=>!s||typeof s!=='object'?'':s.source==='homework'&&s.assignmentId?'hw:'+s.assignmentId:s.pointId?'lp:'+s.pointId:'';
/** A step of the 곡 part at the end: 곡에 적용하기 and a 녹음 step. */
const songPart=s=>autoSong(s)||s.kind==='record';
/** Why a song is in the set, said under the step (and in 편집): '' for a step that is not about a song.
 * steps: the whole list (a 녹음 step says whether it follows 곡에 적용하기). */
function songWhy(st,steps=[]){
  if(!st||!st.songId)return '';
  if(st.apply&&st.songBasis)return ({lesson:'최근 레슨 곡이라 넣었어요',performance:'다가오는 공연 곡이라 넣었어요',pick:'오늘 고른 곡이에요'})[st.songBasis]||'오늘 고른 곡이에요'; // 곡 맞춤 (app/song-fit-model.js)
  if(st.apply)return st.picked?'오늘 고른 곡이에요':st.planId?'이번 달 집중곡이라 넣었어요':'최근에 연습한 곡이라 넣었어요';
  if(st.kind==='record')return list(steps).some(s=>s.apply&&s.songId===st.songId)?'곡에 적용한 걸 녹음해요':'오늘 연습한 곡을 녹음해요';
  if(st.lead)return ''; // 숙제 · 레슨 지적 say why already (step.why)
  if(st.kind==='goal')return st.routine?'매일 반복 목표라 넣었어요':'오늘 목표라 넣었어요';
  if(st.added)return '직접 넣은 곡 구간이에요';
  return '';
}
/** 곡에 적용하기 with another song for today (its 녹음 follows it). Returns today's edited own list. */
function setApplySong(own,songId,title){
  const from=list(own).find(s=>s.apply);if(!from||!songId)return list(own).map(s=>({...s}));
  return list(own).map(s=>{
    // A new id from the new song (P.normalize gives it): the old one named the old song.
    if(s.apply){const {segmentStart,segmentEnd,planId,id,...rest}=s;return {...rest,songId,title:APPLY+title,picked:true};}
    if(s.kind==='record'&&s.songId===from.songId){const {segmentStart,segmentEnd,id,...rest}=s;return {...rest,songId,title:'녹음 · '+title};}
    return {...s};
  });
}
/**
 * Today's set. options: {today, recentSongId?, template?}. Returns {steps, own (the steps the set editor manages: the
 * person's own, 숙제 · 레슨 지적 and the 곡 part, in the set's order), base (오늘 연습 세트 defaults, for the editor),
 * template, prefs, minutes}.
 * options.own: today's list as edited on the set screen (used instead of today's defaults, in its order). A 숙제 · 레슨
 *   지적 step in it keeps its place and minutes while it is still one of today's; a new one goes before the 곡 part.
 * options.skip: leadKey()s taken out for today only (오늘은 빼기; the homework or the lesson point itself stays).
 * options.voiceCheck: true where the 30-second check can be opened (the app, app/voice-check.js): then ① 보이스 체크.
 */
function build(db={},options={}){
  const P=dep.set(),{today}=options;
  if(!isDate(today))throw Error('오늘 날짜를 확인해 주세요.');
  const pf=prefs(db),set=P.build(db,options),edited=Array.isArray(options.own),skip=new Set(list(options.skip).map(String));
  let own=edited?options.own.filter(s=>s&&typeof s==='object').map(s=>({...s})):ownSteps(set,pf);
  const lead=[],keys=new Set();
  for(const x of nextItems(db,today)){
    const homework=x.source==='homework',a=x.action,key=homework?'hw:'+a.assignmentId:'lp:'+a.pointId;
    // 오늘은 빼기: not in today's set (a homework goal leaves with it, so it does not come back as a step of its own).
    if(skip.has(key)){if(homework)own=own.filter(s=>!(s.kind==='goal'&&leadKey(s)===key));continue;}
    keys.add(key);
    const at=own.findIndex(s=>leadKey(s)===key&&(s.kind==='next'||s.kind==='goal'));
    const goal=homework?own.find(s=>s.kind==='goal'&&s.assignmentId===a.assignmentId):null;
    const step=goal?{...goal,lead:true,why:x.why}:homework?{kind:'next',source:'homework',id:'next-hw-'+a.assignmentId,assignmentId:a.assignmentId,title:x.title,why:x.why,minutes:NEXT_MINUTES,lead:true,...(x.songId?{songId:x.songId}:{})}:
      {kind:'next',source:'lesson-point',id:'next-lp-'+a.pointId,pointId:a.pointId,title:x.title,why:x.why,minutes:NEXT_MINUTES,lead:true,...(a.songId?{songId:a.songId}:{}),...(a.href?{href:a.href}:{})};
    // An edited list keeps the step where the person put it, with the minutes they gave it.
    if(edited&&at>=0){
      const placed={...step,id:own[at].id||step.id,minutes:own[at].minutes||step.minutes};
      own=own.map((s,i)=>i===at?placed:s).filter((s,i)=>i===at||!(leadKey(s)===key&&(s.kind==='next'||s.kind==='goal')));
      continue;
    }
    if(goal)own=own.filter(s=>s!==goal);
    lead.push(step);
  }
  // A 숙제 · 레슨 지적 step of an edited list that is no longer today's leaves (a goal stays as a goal).
  own=own.filter(s=>s.kind!=='next'||keys.has(leadKey(s))).map(s=>{if(!s.lead||keys.has(leadKey(s)))return s;const {lead:_,why,...rest}=s;return rest;});
  const leads=()=>[...lead,...own.filter(s=>s.lead)];
  // A homework of today's set that is about a song already covers "곡에 적용하기"; a 녹음 step left without its song goes too.
  if(leads().some(s=>s.source==='homework'&&s.songId)){
    own=own.filter(s=>!autoSong(s));
    const songs=new Set([...leads(),...own.filter(s=>s.kind!=='record')].map(s=>s.songId).filter(Boolean));
    own=own.filter(s=>s.kind!=='record'||songs.has(s.songId));
  }
  // 곡에 적용하기 carries today's 가사·표현 task (an edited list too: the task is today's, not the list's).
  if(own.some(s=>s.apply)){const t=applyTask(db,today);own=own.map(s=>s.apply?withTask(s,t):s);}
  // 내 로드맵's focus (options.focus, from the recordings — app/roadmap-model.js) else the 기본기 focus: one per group.
  const focusList=(Array.isArray(options.focus)&&options.focus.length?options.focus:[focusOf(db,today,pf)]).filter(x=>{const e=x&&exercise(x.exercise);return !!e&&!pf.off[e.id]&&!pf.groupsOff[e.group];});
  const groups=[];
  for(const g of GROUPS){
    if(pf.groupsOff[g.id])continue;
    const tagged=own.filter(s=>pf.replace[ownKey(db,s)]===g.id);
    if(tagged.length){own=own.filter(s=>!tagged.includes(s));groups.push(...tagged.map(s=>({...s,group:g.id,replaces:g.id})));continue;}
    const f=focusList.find(x=>exercise(x.exercise).group===g.id);
    if(f){groups.push({...exerciseStep(exercise(f.exercise)),focus:{area:f.area,title:f.title,step:f.step,why:f.why,...(f.from?{from:f.from}:{})}});continue;}
    const e=pick(pf,g.id,today);
    if(e)groups.push(exerciseStep(e));
  }
  // Today's defaults: 내 목표, then the 곡 part — 곡에 적용하기, its 녹음, any other 녹음 last. An edited list keeps its order.
  if(!edited){
    const rest=own.filter(s=>!songPart(s)),apply=own.filter(autoSong),songs=new Set(apply.map(s=>s.songId)),rec=own.filter(s=>s.kind==='record');
    own=[...rest,...apply,...rec.filter(s=>songs.has(s.songId)),...rec.filter(s=>!songs.has(s.songId))];
  }
  // 숙제 · 레슨 지적 not placed by the person: after 내 목표, before the 곡 part.
  const cut=own.findIndex(songPart),after=cut<0?own.length:cut;
  const takes=pf.recording?[{kind:'take',id:'take-before',slot:'before',title:'연습 전 30초 녹음',minutes:1,mic:true,optional:true,songId:pf.recordSongId,phrase:pf.phrase},
    {kind:'take',id:'take-after',slot:'after',title:'연습 후 30초 녹음',minutes:1,mic:true,optional:true,songId:pf.recordSongId,phrase:pf.phrase}]:[];
  // ① 보이스 체크 30초 when none is saved today (and it is on): before everything, the 30-second take too.
  const voice=options.voiceCheck===true&&!pf.groupsOff[VOICE.id]&&!voiceDone(db,today)?P.normalize([voiceStep()]):[];
  // MAX_STEPS: 숙제 · 레슨 지적 are kept first, then the groups, then the rest in order.
  const room=MAX_STEPS-takes.length-voice.length,keepLead=lead.slice(0,room),keepGroups=groups.slice(0,Math.max(0,room-keepLead.length));
  const tail=[...own.slice(0,after),...keepLead,...own.slice(after)],ownRoom=Math.max(0,room-keepLead.length-keepGroups.length);
  let n=0;const kept=tail.filter(s=>lead.includes(s)||n++<ownRoom);
  const body=P.normalize([...keepGroups,...kept]);
  const steps=[...voice,...(takes.length?[...P.normalize([takes[0]]),...body,...P.normalize([takes[1]])]:body)];
  return {steps,own:body.filter(s=>isOwn(s)||s.lead),base:set.base,template:set.template,prefs:pf,minutes:totalMinutes(steps)};
}
/** A step the person manages on the set screen (minutes, remove, order) — not one 고르기 or 다음 연습 puts in. */
const isOwn=s=>!['exercise','next','take','voice-check'].includes(s.kind);
const totalMinutes=steps=>list(steps).reduce((n,s)=>n+(Number(s.minutes)||0),0);
/** How a step is run: its exercise's mode, 'take' for the 30-second recording, 'guide' for 따라 하기 (a set of one
 * step: app/guided-practice.js VZ.guidedStepFor), 'free' (a plain timer) otherwise. */
const modeOf=s=>s.guide&&typeof s.guide==='object'?'guide':s.kind==='exercise'?exercise(s.exercise)?.mode||'free':s.kind==='take'?'take':s.kind==='voice-check'?'voice':'free';
/** A run row that is a 따라 하기 (a set of one step), not today's set: 오늘's 오늘의 연습 card does not read it as done. */
const isGuideRun=row=>{const items=list(row?.dailySet?.items);return items.length===1&&String(items[0]?.id||'').startsWith('guide:');};
const SOURCE={homework:'디렉션',personal:'개인',recommendation:'추천','lesson-point':'레슨 디렉션'};
const KIND={warmup:'웜업',goal:'오늘의 목표',song:'곡 구간',record:'녹음',take:'녹음'};
/** The small word in front of a step: its group, where it came from, or its kind. */
function labelOf(s){
  if(s.kind==='exercise'||s.replaces)return groupOf(s.group)?.title||'연습';
  if(s.apply)return SONG.title;
  if(s.kind==='voice-check')return VOICE.title;
  if(s.kind==='next')return SOURCE[s.source]||'다음 연습';
  if(s.first)return '시작 체크';
  if(s.kind==='goal')return s.routine?(s.source==='homework'?'디렉션 · 매일 반복':'매일 반복'):SOURCE[s.source]||'목표';
  return KIND[s.kind]||'연습';
}
/** "곡 구간 · X" reads as "X" next to its label. */
const shortTitle=s=>{const k=KIND[s.kind];return k&&String(s.title).startsWith(k+' · ')?String(s.title).slice(k.length+3):String(s.title);};
/**
 * The vertical timeline of a set. steps: a built set's steps, or a session's (then `session` gives the states):
 * state 'done' | 'skipped' | 'next' (the one to do now) | 'left'. kind / group / goalId (when the step has them) say what
 * the step is and which of today's goals it is (오늘's 오늘의 연습 card: its icon and 오늘의 목표 flag); nothing more is read.
 */
function timeline(steps,session=null){
  const run=!!session&&session.phase!=='summary';
  return list(steps).map((s,i)=>({id:s.id,kind:s.kind||'',...(s.group?{group:s.group}:{}),...(s.goalId?{goalId:s.goalId}:{}),title:shortTitle(s),label:labelOf(s)+(s.focus?' · 추천':''),minutes:Number(s.minutes)||0,mic:!!s.mic,optional:!!s.optional,
    state:!session?(i===0?'next':'left'):s.skipped?'skipped':s.done?'done':run&&i===session.index?'next':'left'}));
}
const progress=session=>{const n=session.steps.filter(s=>s.done||s.skipped).length;return {done:n,total:session.steps.length};};

/* ---------- running ---------- */
/**
 * Close the current step and move on (or to the summary after the last one). state 'done' | 'skipped'; result: what
 * the runner measured ({parts, holdSeconds, accuracy, notes, rounds…}). The clock stops: the next step starts it again.
 */
function finishItem(s,{state='done',result=null,now=Date.now()}={}){
  const P=dep.set(),st=s.steps[s.index];
  P.pause(s,now);
  st.result={...(st.result||{}),...(result||{}),state:state==='skipped'?'skipped':'done'};
  if(s.index===s.steps.length-1)P.end(s,now);else P.go(s,s.index+1,now);
  st.done=state!=='skipped';st.skipped=state==='skipped';
  return s;
}

/** Stop here and go to the summary: the clock stops and the step in hand is NOT marked done. */
function stop(s,now=Date.now()){dep.set().pause(s,now);s.phase='summary';delete s.overAway;return s;}

/* ---------- words and measures for the runner ---------- */
/** The word shown first for a pitch reading (cents from the target; null = no voice yet). */
function word(cents,tolerance=25){
  if(cents==null||!Number.isFinite(cents))return {key:'wait',text:'소리를 내 보세요'};
  const a=Math.abs(cents);
  if(a<=tolerance*.4)return {key:'exact',text:'딱 맞아요'};
  if(a<=tolerance)return {key:'hold',text:'그대로 유지!'};
  if(a<=100)return {key:cents>0?'high':'low',text:cents>0?'조금 높아요':'조금 낮아요'};
  return {key:cents>0?'high':'low',text:cents>0?'많이 높아요':'많이 낮아요'};
}
const GRACE=.3;
/** A fresh hold meter for one note. */
const holdStart=()=>({held:0,best:0,sung:0,inside:0,gap:0,sum:0,ok:false,run:{t:0,c:0,q:0,o:0},sd:null,octave:0});
/**
 * Add one reading to a hold meter: dt seconds at `cents` from the target (null = silence). Inside the tolerance the
 * held time grows; a slip shorter than GRACE seconds is forgiven, a longer one starts the hold again.
 * `need` seconds in one go sets ok. accuracy = time inside the tolerance / time sung.
 * For 기본기 단계 the meter also keeps, for the longest hold, how much the pitch moved in it (sd: the standard
 * deviation of its readings in cent, a forgiven slip included) and the octave it was sung in (`octave`: 0 = as
 * played, −1 = an octave under — the reading itself is folded to the nearest octave).
 */
function holdTick(h,cents,dt,{tolerance=25,need=4,octave=0}={}){
  const voiced=cents!=null&&Number.isFinite(cents),inside=voiced&&Math.abs(cents)<=tolerance,run=h.run||(h.run={t:0,c:0,q:0,o:0});
  if(voiced){h.sung+=dt;h.sum+=cents*dt;}
  if(inside){h.inside+=dt;h.held+=dt;h.gap=0;}
  else{h.gap+=dt;if(h.gap>GRACE){h.held=0;run.t=run.c=run.q=run.o=0;}}
  if(voiced&&(inside||h.held>0)){run.t+=dt;run.c+=cents*dt;run.q+=cents*cents*dt;run.o+=(Number(octave)||0)*dt;}
  if(h.held>0&&h.held>=h.best&&run.t>0){const mean=run.c/run.t;h.sd=Math.sqrt(Math.max(0,run.q/run.t-mean*mean));h.octave=Math.round(run.o/run.t);}
  h.best=Math.max(h.best,h.held);
  if(h.held>=need)h.ok=true;
  return h;
}
const holdResult=h=>({ok:h.ok,held:round3(Math.min(h.best,600)),sung:round3(h.sung),accuracy:h.sung>0?Math.round(h.inside/h.sung*100):null,cents:h.sung>0?Math.round(h.sum/h.sung):null,
  ...(h.best>0&&Number.isFinite(h.sd)?{sd:Math.round(h.sd*10)/10}:{}),...(h.best>0&&h.octave?{octave:h.octave}:{})});
/** Where the comfortable range comes from, in this order: measured (the usual range of the recordings) → the 보이스
 * 체크 reference notes → the answer given once in a set. null: ask. Each: {low, high} (MIDI). */
function comfort({measured=null,voiceCheck=null,asked=null}={}){
  const m=validComfort(measured);if(m)return {...m,source:'measured'};
  if(voiceCheck&&Number.isInteger(voiceCheck.refNote)){
    const high=Number.isInteger(voiceCheck.highNote)?voiceCheck.highNote:voiceCheck.refNote+7;
    const v=validComfort({low:voiceCheck.refNote-2,high:Math.max(voiceCheck.refNote+5,Math.min(high,voiceCheck.refNote+9))});
    if(v)return {...v,source:'voice-check'};
  }
  const a=validComfort(asked);
  return a?{...a,source:'asked'}:null;
}
/** The note a 발성 exercise starts from: a little under the middle of the comfortable range. */
const baseNote=c=>Math.round(c.low+(c.high-c.low)*.35);
/** Small deterministic generator for a day's notes. */
function seeded(seed){let x=(seed*2654435761)>>>0||1;return ()=>{x^=x<<13;x>>>=0;x^=x>>>17;x^=x<<5;x>>>=0;return x/4294967296;};}
/** The target notes (MIDI) of a hold exercise on a date. */
function notesFor(e,c,date){
  if(!e||!['hold','vibrato'].includes(e.mode)||!c)return [];
  // 곡 맞춤 (app/song-fit-model.js apply): the song's own notes, already placed in the comfortable range.
  if(Array.isArray(e.fixed)&&e.fixed.length)return e.fixed.filter(Number.isInteger).slice(0,8);
  if(Array.isArray(e.tops))return e.tops.map(t=>Math.max(c.low,c.high+t));
  if(Array.isArray(e.offsets)){const base=Math.min(baseNote(c),c.high-Math.max(...e.offsets));return [...e.offsets.map(o=>Math.max(c.low,base)+o),...(Number.isInteger(e.highNote)?[Math.max(c.low,c.high+e.highNote)]:[])];}
  const low=c.low+1,high=Math.max(low+3,c.high-2),rand=seeded(dayNumber(date)+e.id.length),out=[];
  while(out.length<(e.count||5)){
    const n=low+Math.floor(rand()*(high-low+1));
    if(out.length&&(n===out.at(-1)||Math.abs(n-out.at(-1))>7))continue;
    out.push(n);
  }
  return out;
}
/** What a hold exercise's note i carries into its result: fromTop / vowel (고음), top (the 4단계 high note of 롱톤). */
function noteTags(e,i){
  if(!e)return {};
  if(Array.isArray(e.tops))return {fromTop:e.tops[i],...(e.vowels?.[i]?{vowel:String(e.vowels[i]).replace(/~$/,'')}:{})};
  if(Number.isInteger(e.highNote)&&Array.isArray(e.offsets)&&i===e.offsets.length)return {top:true};
  return {};
}
/** The syllable of note / round i. */
const syllableOf=(e,i)=>e?.vowels?.[i]||e?.syllable||'';
/**
 * An exercise as it is done at the step reached in its area (stepOf(area) → 0–5): the same id, so rotation, 고르기 and
 * the run row do not change — only what is asked grows.
 *   'sustain' (“멈” 롱톤)  6 s; 8 s once 지속음 2단계 is earned (3·4단계 ask for 8 s); and from 4단계 a last note
 *                          2 semitones under the top of the comfortable range (5단계: 높은 음에서도)
 *   'vibrato'              from 비브라토 4단계 the second round is sung on “오~” (5단계: 모음을 바꿔도)
 *   'breath' (“스~” 길게 내쉬기, owner 2026-12-05: "스 사이렌 이거도 난이도, 기록에 따라서")  the out-breaths follow
 *                          the person's own “스~” 길게 record (the best of the recent 호흡 measures, areaOf('breath')
 *                          .recent): breathOuts() below. No record yet: the catalog's 8 → 16 s.
 *   'path' (사이렌)        the glide's target width grows with 소리 길's step: under 2단계 as before (the comfortable
 *                          range, 7 semitones at least); from 2단계 an octave and a semitone (3·4단계 ask an octave);
 *                          from 4단계 19 semitones (5단계 asks an octave and a half). sirenNotes() places it.
 * and every hold exercise, under 2단계 of the area it measures first: the easier numbers of ease() below.
 * areaOf(area) (optional) → the 기본기 area as app/levels-model.js skill() gives it (only `recent` is read).
 */
function adapt(e,stepOf,areaOf){
  return ease(grow(e,stepOf,areaOf),stepOf);
}
const ADAPT_AREA={sustain:'sustain',vibrato:'vibrato',breath:'breath',path:'path'};
/** The 9 out-breaths of “스~” 길게 내쉬기 for a best “스~” of `best` seconds: up to 80 % of it (even seconds, 8–24 s),
 * from 8 s under that (6 s at least), in 2-second steps, each length twice. null without a usable record. */
function breathOuts(best){
  const b=Number(best);if(!Number.isFinite(b)||b<4)return null;
  const top=Math.min(24,Math.max(8,Math.floor(b*.8/2)*2)),start=Math.max(6,top-8);
  return Array.from({length:9},(_,i)=>Math.min(top,start+2*Math.floor(i/2)));
}
/** 사이렌's bottom and top notes for a target width `span` (semitones) in the comfortable range c {low, high}: as
 * before (just inside the range, 7 semitones at least); a wider target first goes down to 2 under the range's
 * bottom, then up to 2 over its top — never further, so the width can stay under the target in a narrow range. */
function sirenNotes(c,span=0){
  let low=Math.min(c.high-7,c.low+1),high=Math.max(low+7,c.high-1);
  let need=Math.max(0,Math.round(Number(span)||0)-(high-low));
  const down=Math.min(need,Math.max(0,low-(c.low-2)));low-=down;need-=down;
  high+=Math.min(need,Math.max(0,(c.high+2)-high));
  return {low,high};
}
const SIREN_SPAN=[{step:4,span:19,hold:14,say:'한 옥타브 반'},{step:2,span:13,hold:12,say:'한 옥타브'}];
function grow(e,stepOf,areaOf){
  if(!e||!e.adapt)return e;
  const area=ADAPT_AREA[e.adapt]||'vibrato';
  if(e.adapt==='breath'){
    const a=typeof areaOf==='function'?areaOf(area):null;
    const best=Math.max(0,...list(a?.recent).map(x=>Number(x?.value)).filter(Number.isFinite));
    const outs=breathOuts(best);if(!outs)return e;
    const sec=Math.round(best*10)/10;
    return {...e,outs,adaptNote:'내 “스~” 기록 '+sec+'초에 맞춰 '+outs[0]+'초에서 '+outs.at(-1)+'초까지 2초씩 늘려요',adaptFrom:{area,best:sec}};
  }
  const step=Number(typeof stepOf==='function'?stepOf(area):0)||0;
  if(e.adapt==='path'){
    const s=SIREN_SPAN.find(x=>step>=x.step);if(!s)return e;
    return {...e,span:s.span,hold:Math.max(e.hold||0,s.hold),adaptNote:'지금 단계에 맞춰 '+s.say+' 넘게 올라갔다 내려와요'};
  }
  if(e.adapt==='sustain'){
    const hold=step>=2?8:e.hold,high=step>=4;
    if(hold===e.hold&&!high)return e;
    return {...e,hold,...(high?{highNote:-2}:{}),text:'들린 음을 “'+e.syllable+'”으로 '+hold+'초 동안 이어요'+(high?'. 마지막은 높은 음이에요':'')};
  }
  if(e.adapt==='vibrato'&&step>=4)return {...e,vowels:['아~','오~'],text:'들린 음을 8초 동안 이어요. 처음엔 곧게, 신호가 울리면 떨어요. 두 번째는 “오~”로 해요'};
  return e;
}
/** 기본기 1·2단계 are easier (2026-11-30): while the area a hold exercise measures first is under EASE.below
 * (app/levels-model.js), the hold is done at that area's easier numbers (음정 ±35 cent for 3 s; 지속음 · 고음 ±35
 * cent) — the meter only keeps a note inside its tolerance, so the easier criterion could not show otherwise. */
function ease(e,stepOf){
  if(!e||e.mode!=='hold')return e;
  const E=dep.levels()?.EASE,area=list(e.measure)[0],x=E?.[area];
  if(!x||typeof x!=='object')return e;
  const step=Number(typeof stepOf==='function'?stepOf(area):0)||0;
  if(step>=E.below)return e;
  const hold=x.hold??e.hold,tolerance=x.tolerance??e.tolerance;
  if(hold===e.hold&&tolerance===e.tolerance)return e;
  return {...e,hold,tolerance,text:String(e.text||'').replace(/\d+초 동안/,hold+'초 동안')};
}
const NOTE_NAMES=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
const noteName=n=>NOTE_NAMES[((n%12)+12)%12]+(Math.floor(n/12)-1);

/* ---------- result ---------- */
const rowId=s=>'practice-set:'+s.id;
/** A step that keeps its own practice row (a finished goal, a song section): app/practice-set-model.js writes it. */
const ownRow=(st,done)=>!!(st.goalId&&done)||(['song','record'].includes(st.kind)&&!!st.songId);
/** What a step measured for 기본기 단계 (app/levels-model.js), as the run row keeps it: [{area, kind?, value, unit, …}].
 * Generic on purpose: an exercise added later only has to put its measures in its result. */
const measuresOf=r=>list(r?.measures).filter(m=>m&&typeof m==='object'&&typeof m.area==='string'&&Number.isFinite(m.value)).slice(0,12).map(m=>({...m}));
/** One item of the run row. */
function itemOf(st,minutes){
  const r=st.result||{};
  // ① 보이스 체크: its time is in its own row only; this row says 0 whatever happened on the step.
  if(st.kind==='voice-check'){st={...st,elapsed:0};minutes=0;}
  return {id:st.id,kind:st.kind,...(st.exercise?{exercise:st.exercise}:{}),...(st.group?{group:st.group}:{}),...(st.source?{source:st.source}:{}),
    ...(st.assignmentId?{assignmentId:st.assignmentId}:{}),...(st.pointId?{pointId:st.pointId}:{}),...(st.goalId?{goalId:st.goalId}:{}),
    title:st.title,state:st.skipped?'skipped':st.done?'done':'left',seconds:Math.round(Number(st.elapsed)||0),minutes,
    ...(r.mode?{mode:r.mode}:{}),...(r.timer?{timer:true}:{}),...(r.parts!=null?{parts:r.parts}:{}),...(r.holdSeconds!=null?{holdSeconds:r.holdSeconds}:{}),
    ...(r.accuracy!=null?{accuracy:r.accuracy}:{}),...(Array.isArray(r.notes)?{notes:r.notes}:{}),...(r.rounds!=null?{rounds:r.rounds}:{}),
    ...(r.longestOut!=null?{longestOut:r.longestOut}:{}),...(measuresOf(r).length?{measures:songTagged(st,measuresOf(r))}:{}),...(st.mic?{mic:true}:{}),...(st.apply?{apply:true}:{}),
    ...(st.roomTask&&APPLY_TASKS[st.roomTask]?{roomTask:st.roomTask}:{}),...coachFields(st),...fitFields(st)};
}
/* 곡 맞춤 오늘의 연습 (app/song-fit-model.js): a step made from a song's score carries `fit` ({kind, tag, why, …}).
 * When the song changed what the exercise asks (tag 'song': 사이렌 폭 · 지속음 음 · 스케일 · 리듬 마디), its measures are
 * kept with basis:'song' — shown on the result, never counted for 기본기 단계 (app/levels-model.js cleanMeasure). An
 * exercise the song did not change (“스~” 길게 …) keeps plain measures. The item keeps {kind, tag, why} only. */
const songTagged=(st,ms)=>st?.fit&&st.fit.tag==='song'?ms.map(m=>({...m,basis:'song'})):ms;
function fitFields(st){
  const f=st?.fit;if(!f||typeof f!=='object'||typeof f.kind!=='string')return {};
  return {fit:{kind:f.kind.slice(0,20),...(f.tag==='song'?{tag:'song'}:{}),...(typeof f.why==='string'&&f.why?{why:f.why.slice(0,160)}:{})}};
}
/** The basis a set was made for (곡 맞춤): {mode, songId} for a song basis, null for 기초 (old rows have none). */
const BASIS_MODES=['lesson','performance','pick'];
const basisOf=s=>{const b=s?.basis;return b&&typeof b==='object'&&BASIS_MODES.includes(b.mode)&&typeof b.songId==='string'&&b.songId?{mode:b.mode,songId:b.songId.slice(0,200)}:null;};
/* ---------- AI 청취 코멘트 (2026-11-26) ----------
 * The one optional field a run-row item may carry: aiCoach (the comment text, as the 노래 연습실 kept it, at most
 * COACH_MAX characters) with aiCoachAt (when it came). Only the 녹음 step asks for it (app/practice-set.js, after a
 * confirm that says what is sent); a row without it stays as it was. */
const COACH_MAX=1100;
const coachText=v=>typeof v==='string'?v.trim().slice(0,COACH_MAX):'';
function coachFields(st){
  const note=coachText(st?.aiCoach);if(!note)return {};
  const at=Number(st.aiCoachAt);
  return {aiCoach:note,...(Number.isFinite(at)&&at>0?{aiCoachAt:at}:{})};
}
/** Put a comment that came after the set was saved on its item of the run row, in place (call inside VZ.change).
 * Nothing else of the row changes. false when the row or the item is gone (then nothing is written). */
function setCoach(db,runId,itemId,note,at=Date.now()){
  const row=live(db,'practices').find(p=>p.id===runId&&p.dailySet&&Array.isArray(p.dailySet.items)),text=coachText(note);
  const item=row&&row.dailySet.items.find(x=>x&&x.id===itemId);
  if(!item||!text)return false;
  item.aiCoach=text;item.aiCoachAt=Number(at)||Date.now();
  return true;
}
/** The comments kept on the sets' run rows, newest first: [{runId, date, itemId, title, note, at, songId}]. songId is the
 * song of the step's own row (a 녹음 step keeps one, app/practice-set-model.js save), else the run row's. */
function coachNotes(db){
  const rows=live(db,'practices'),out=[];
  for(const p of rows){
    if(!p.dailySet||!Array.isArray(p.dailySet.items))continue;
    for(const x of p.dailySet.items){
      const note=coachText(x?.aiCoach);if(!note)continue;
      const own=x.row?rows.find(r=>r.id===x.row):null;
      out.push({runId:p.id,date:String(p.date||''),itemId:String(x.id||''),title:shortTitle(x),note,at:Number(x.aiCoachAt)||Number(p.created)||0,songId:String(own?.songId||p.songId||'')});
    }
  }
  return out.sort((a,b)=>b.date.localeCompare(a.date)||b.at-a.at);
}
/** Summary lines of a session: every step with its state and seconds (minutes rounded, as typed fields start). */
function summary(s){
  return s.steps.map(st=>({id:st.id,kind:st.kind,title:shortTitle(st),label:labelOf(st),goalId:st.goalId||'',state:st.skipped?'skipped':st.done?'done':'left',
    done:st.done===true,seconds:st.kind==='voice-check'?0:Math.round(Number(st.elapsed)||0),minutes:st.kind==='voice-check'?0:Math.min(600,Math.round((Number(st.elapsed)||0)/60)),measured:!isOwn(st),
    mediaIds:list(st.mediaIds).slice(),result:st.result||null}));
}
/**
 * Save a finished (or stopped) set into db (call inside VZ.change). rows: [{id, minutes?, done?}] for the person's own
 * steps as edited on the summary. Idempotent per session: saving again replaces the same rows.
 * Returns {minutes (whole set), goals (checked), rows (written), runId}.
 */
function save(db,s,rows,{now=Date.now(),category=null}={}){
  const P=dep.set();
  if(!s||!Array.isArray(s.steps))throw Error('오늘의 연습을 찾지 못했어요.');
  const edits=new Map(list(rows).map(r=>[r.id,r]));
  for(const r of edits.values())if(r.minutes!=null){const n=Number(r.minutes);if(!(Number.isFinite(n)&&n>=0&&n<=600))throw Error('연습 시간은 0~600분으로 적어 주세요.');}
  const doneOf=st=>(edits.get(st.id)?.done??st.done)===true;
  const mine=s.steps.filter(st=>ownRow(st,doneOf(st))),rest=s.steps.filter(st=>!mine.includes(st));
  const part=mine.length?P.save(db,{...s,steps:mine},mine.map(st=>({id:st.id,minutes:edits.get(st.id)?.minutes??Math.round(st.elapsed/60),done:doneOf(st)})),{now,category}):{minutes:0,goals:0,rows:0};
  db.practices||=[];
  const id=rowId(s),at=db.practices.findIndex(p=>p&&p.id===id),old=at<0?null:db.practices[at];
  // Every step is listed; one whose minutes live in its own row (a finished goal, a song section) names that row
  // and adds nothing to this row's time.
  const items=s.steps.map(st=>{
    const e=edits.get(st.id);
    if(mine.includes(st))return {...itemOf({...st,done:doneOf(st)},Number(e?.minutes??Math.round(st.elapsed/60))),row:st.goalId&&doneOf(st)?'goal:'+st.goalId:P.rowId(s,st)};
    return itemOf(st,round3(e?.minutes!=null&&isOwn(st)?Number(e.minutes):(Number(st.elapsed)||0)/60));
  });
  const minutes=round3(items.reduce((n,x)=>n+(x.row?0:x.minutes),0)),media=[...new Set(rest.flatMap(st=>list(st.mediaIds).map(String)))];
  const homework=[...new Set(rest.filter(st=>st.assignmentId&&st.done&&!st.skipped).map(st=>st.assignmentId))];
  const takes=Object.fromEntries(rest.filter(st=>st.kind==='take'&&list(st.mediaIds).length).map(st=>[st.slot,String(st.mediaIds.at(-1))]));
  const did=items.filter(x=>x.state==='done').length,whole=round3(minutes+part.minutes);
  if(!(minutes>0||media.length||did||old))return {minutes:part.minutes,goals:part.goals,rows:part.rows,runId:''};
  // 따라 하기 checks the goal made from it, as its own screen did (a homework goal by the assignment, a recommendation
  // by the exercise's key). Its time stays in this row only: the goal gets no row of its own, so nothing counts twice.
  let checked=0;
  for(const st of rest)if(st.guide&&st.done&&!st.skipped){
    const source=st.assignmentId||st.guide.key;
    for(const g of live(db,'dailyGoals'))if(source&&g.date===s.date&&g.sourceId===source&&g.completed!==true){g.completed=true;checked++;}
  }
  // 따라 하기 of a song (a homework with a song, a song's tip): the one row is that song's practice, as the old screen's
  // row was, so 곡별 연습량 counts it. Its step keeps no row of its own (kind 'next'), so the minutes stay in this row only.
  const guideSong=s.steps.length===1&&s.steps[0].guide&&s.steps[0].songId?String(s.steps[0].songId):'';
  const take=rest.find(st=>st.kind==='take');
  const row={...old,id,date:s.date,minutes,manualMinutes:minutes,practiceTimeSource:'practice-set',practiceMode:guideSong?'song':'training',songId:guideSong,
    categoryLabel:'오늘의 연습',detail:'오늘의 연습',technique:items.filter(x=>!x.row&&x.minutes>0).map(x=>({name:x.title,minutes:x.minutes})),
    memo:'[오늘의 연습] '+items.length+'개 중 '+did+'개',mediaIds:media,completed:homework,assignmentReps:Object.fromEntries(homework.map(h=>[h,1])),
    assignmentNotes:old?.assignmentNotes||{},practiceSetId:s.id,
    dailySet:{v:1,minutes:whole,items,...(Object.keys(takes).length?{recording:{songId:take?.songId||'',phrase:take?.phrase||'',beforeId:takes.before||'',afterId:takes.after||''}}:{})},
    ...(basisOf(s)?{basis:basisOf(s)}:{}),created:old?.created||now};
  if(at<0)db.practices.push(row);else db.practices[at]=row;
  return {minutes:whole,goals:part.goals+checked,rows:part.rows+1,runId:id};
}
/** The sets finished on a date (newest last): the run rows. */
const runsOn=(db,date)=>live(db,'practices').filter(p=>p.dailySet&&p.date===date).sort((a,b)=>(Number(a.created)||0)-(Number(b.created)||0));

return {GROUPS,SONG,VOICE,voiceDone,CATALOG,APPLY_TASKS,ROTATION,PERFORMANCE_DAYS,applyTask,applyInfo,restToday,nextPerformance,NEXT_MAX,NEXT_MINUTES,TAKE_SECONDS,MAX_STEPS,PREFS_ID,PREFS_KIND,groupOf,exercise,exercisesOf,
  prefs,cleanPrefs,offWith,storedOff,setExercise,setGroup,savePrefs,resetPrefs,rotation,pick,dayNumber,
  ownKey,nextItems,focusOf,ownSteps,build,leadKey,songPart,songWhy,setApplySong,isOwn,totalMinutes,modeOf,isGuideRun,labelOf,shortTitle,timeline,progress,finishItem,stop,
  word,holdStart,holdTick,holdResult,comfort,baseNote,notesFor,noteTags,syllableOf,adapt,breathOuts,sirenNotes,noteName,
  rowId,measuresOf,summary,save,runsOn,COACH_MAX,setCoach,coachNotes,basisOf};
});
