/* 처음 안내 (onboarding, A안 "녹음 먼저") and 새 계정 화면 정리 — pure model: no DOM, storage or network; also loaded by
 * Node tests (tests/onboarding-model.test.cjs). docs/planner/12-처음안내-사용법-사양.md parts A and B.
 *
 * WHERE THINGS ARE KEPT — rows of lists that already sync, written only inside VZ.change after a tap:
 *   practicePlans {id:'onboarding', kind:'onboarding', v:1, step, startedAt (ms), doneAt?, mediaId?, first?, weekClosedAt?,
 *                  goal?, tips?, reviewAt?}
 *        step: the last screen reached (0–6); first: the 먼저 해 볼 것 {exercise, area, title, date} (오늘의 연습 puts it
 *        first in its group on that date only, app/practice-set.js); goal: what is being prepared {kind, title?, date?,
 *        songIds?, performanceId?}; tips: {songs|calendar|growth: ms} the first-visit lines closed; reviewAt: 주간 돌아보기
 *        opened from 처음 일주일 (there is no record of having read a week); mediaId / mediaFrom ('record' | 'voice-check'):
 *        the 첫 녹음; firstSongId: the song typed at 5단계.
 *   practicePlans {id:'identity', kind:'identity', why, dreamRoles:[{show, role}], teacherName}
 *   practicePlans {id:'year:<YYYY>', kind:'year-goal', year, goals:[{id:'onboarding:<key>', title}]}
 *   practicePlans {id:'week:<monday>', period:'week', date, targetMinutes:days×minutes, targetCount:days}  (fields added
 *        to the existing row; its other fields are kept)
 *   settings.dailyTargetMinutes
 *   performances  the EXISTING 나의 공연 row (app/repertoire-model.js performance(): start is required) with kind
 *        'performance' | 'audition' | 'exam'. Decision: a stage is written to 나의 공연 only once its date is known. Without
 *        a date ("날짜는 아직 몰라요") it stays in onboarding.goal alone, and 처음 일주일 shows no D-day; adding the date later
 *        in 나의 공연 (or 처음 안내 다시 보기) makes the row.
 *   songs         the songs to sing, matched by title (an existing song is reused, never renamed).
 * Unknown fields on every existing row are kept. Nothing is deleted. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.VzipOnboarding=api;})(typeof self!=='undefined'?self:globalThis,()=>{
'use strict';
const list=v=>Array.isArray(v)?v:[];
const isObj=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const isDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v+'T12:00:00Z'));
const text=v=>String(v??'').trim().replace(/\s+/g,' ');
const DAY=864e5;
const dayNum=d=>Math.round(Date.parse(d+'T00:00:00Z')/DAY);
const shift=(d,n)=>new Date((dayNum(d)+n)*DAY).toISOString().slice(0,10);
const monday=d=>shift(d,-((new Date(d+'T12:00:00Z').getUTCDay()+6)%7));
const ID='onboarding',KIND='onboarding',IDENTITY='identity',YEAR_KIND='year-goal',V=1,STEPS=7;
const yearId=y=>'year:'+y;
const live=(db,key)=>{const gone=new Set(list(db?.deleted?.[key]).map(String));return list(db?.[key]).filter(x=>isObj(x)&&x.id!=null&&!gone.has(String(x.id)));};
const plan=(db,id)=>live(db,'practicePlans').filter(p=>String(p.id)===id).sort((a,b)=>(Number(b.updatedAt)||0)-(Number(a.updatedAt)||0))[0]||null;

/** What 0단계 offers. hobby goes straight to 환영; the other three open 준비하는 무대. */
const GOALS=Object.freeze([
 {key:'performance',title:'공연',sub:'무대에 올릴 작품을 연습해요',stage:true},
 {key:'audition',title:'오디션',sub:'지정곡·자유곡을 준비해요',stage:true},
 {key:'exam',title:'입시·콩쿠르',sub:'정해진 날까지 곡을 완성해요',stage:true},
 {key:'hobby',title:'실력 늘리기·취미',sub:'꾸준히 연습하며 늘고 싶어요',stage:false}]);
const STAGE_WORD=Object.freeze({performance:'공연',audition:'오디션',exam:'입시·콩쿠르'});
/** 올해 목표 chips (4단계); 기타 is typed. */
const YEAR_GOALS=Object.freeze([
 {key:'high',title:'고음을 편하게'},{key:'breath',title:'호흡 길게'},{key:'pitch',title:'음정 정확하게'},
 {key:'song',title:'한 곡 완성하기'},{key:'stage',title:'무대에 서기'},{key:'habit',title:'매일 연습 습관'}]);
/** 측정값 읽는 기준 — the numbers of app/metric-help.js (into: ±10 매우 정확 / ±20 맞게 들림 / ±25 뜨거나 처짐; wob: ±5~8
 * 안정 / ±12 흔들림). tests/onboarding-model.test.cjs checks they are still the ones written there. */
const THRESHOLDS=Object.freeze({into:{great:10,ok:20,off:25},wob:{stable:8,shaky:12}});
/** 처음 일주일 item → 앱 사용법 chapter (part C, VZ.tutorial.open). */
const CHAPTERS=Object.freeze({record:1,set:2,again:4,score:4,journal:6,review:6,lesson:5,'stage-take':8,'stage-score':8});

/* ---------- reading ---------- */
function row(db){return plan(db,ID);}
function identity(db){return plan(db,IDENTITY);}
function yearGoals(db,year){return plan(db,yearId(year));}
/** Recordings that count: the merged list (device + cloud), the deleted ones left out. */
function liveMedia(db,media){const gone=new Set(list(db?.deleted?.media).map(String));return list(media).filter(m=>isObj(m)&&m.id!=null&&!gone.has(String(m.id)));}
/** A new account: no song, no practice and no recording (the merged list). r (the onboarding row): what this flow made
 * itself (its stage songs, first song, its recording and that recording's 보이스 체크) does not count, so a flow left
 * part-way still resumes. */
function isEmpty(db,media,r=null){
 const songs=new Set([...list(r?.goal?.songIds),r?.firstSongId].filter(Boolean).map(String)),mediaId=r?.mediaId?String(r.mediaId):'';
 return !live(db,'songs').some(s=>!songs.has(String(s.id)))&&
  !live(db,'practices').some(p=>!(mediaId&&String(p.id)==='voice-check:'+mediaId))&&
  !liveMedia(db,media).some(m=>String(m.id)!==mediaId);
}
/**
 * Whether the flow opens by itself on 오늘, and at which screen. Only after the first cloud check (checked) and only when
 * the recording list loaded (mediaOk: a failed list never counts as "no recordings"). Done (doneAt) never opens again by
 * itself; a flow left part-way on a still-empty account resumes where it was.
 * → {step} | null.
 */
function shouldOpen({db,media,mediaOk,checked}={}){
 if(!checked||!mediaOk)return null;
 const r=row(db);
 if(r?.doneAt)return null;
 if(!isEmpty(db,media,r))return null;
 const step=Number.isInteger(r?.step)?Math.max(0,Math.min(STEPS-1,r.step)):0;
 return {step};
}
/** The day the first record was made (practices, recordings, lessons), or ''. */
function firstDay(db,media,dateOf=m=>m?.recordedDate||''){
 let first='';
 const see=d=>{if(isDate(d)&&(!first||d<first))first=d;};
 for(const p of live(db,'practices'))see(String(p.date||'').slice(0,10));
 for(const l of live(db,'lessons'))if((l.status||'done')!=='scheduled')see(l.date);
 for(const m of liveMedia(db,media))see(dateOf(m));
 return first;
}
/** 새 계정 화면 정리 (B): the account's records started less than two weeks ago (or there is none yet). An account with
 * older records looks exactly as before. */
const NEW_DAYS=14;
function isNew(db,media,today,dateOf){
 const first=firstDay(db,media,dateOf);
 return !first||dayNum(today)-dayNum(first)<NEW_DAYS;
}
/** 내 곡 (B1): the extra tools wait until there are more than five recordings. */
const FEW_RECORDINGS=5;
function fewRecordings(db,media){return liveMedia(db,media).length<=FEW_RECORDINGS;}
/** 성장 (B2) "첫 변화까지 녹음 n/3": the most takes of one song (3 lets 처음 ↔ 최근 say something). → {count, need, songId}. */
function firstChange(db,media){
 const songs=new Set(live(db,'songs').map(s=>String(s.id))),by=new Map();
 for(const m of liveMedia(db,media)){const id=String(m.songId||'');if(!id||!songs.has(id)||m.voiceCheck||m.recordingCategory==='training')continue;by.set(id,(by.get(id)||0)+1);}
 let best=null;for(const [id,n] of by)if(!best||n>best.n)best={id,n};
 return {count:Math.min(3,best?.n||0),need:3,songId:best?.id||''};
}

/* ---------- 3단계: 지금 내 목소리 ---------- */
const sign=n=>'±'+Math.round(Math.abs(n));
/**
 * The three numbers of a saved analysis summary ({metrics, confidence}), read with THRESHOLDS. source 'voice-check' → badge
 * "보이스 체크 기준", else "이 노래 기준" (a song's notes set what is comfortable). error: the analysis did not run.
 * → {measured, reason, badge, items:[{key, label, value, word, tone}]}. Never a verdict on the voice; values only.
 */
function measure(summary,{source='song',error=''}={}){
 const badge=source==='voice-check'?'보이스 체크 기준':'이 노래 기준';
 if(error)return {measured:false,reason:'녹음을 읽지 못했어요 ('+String(error).slice(0,60)+')',badge,items:[]};
 const m=summary?.metrics||null,voiced=Number(m?.voicedSeconds)||0;
 if(!m||voiced<3)return {measured:false,reason:voiced>0?'노래한 소리가 '+Math.round(voiced)+'초뿐이라 재지 못했어요':'목소리를 찾지 못했어요. 휴대폰을 입 가까이 두고 불러 주세요',badge,items:[]};
 const items=[],T=THRESHOLDS;
 const into=Number(m.intonation?.meanAbsCents);
 if(Number.isFinite(into))items.push({key:'into',label:'음정',value:sign(into)+' cent',word:into<=T.into.great?'매우 정확해요':into<=T.into.ok?'맞게 들려요':into<T.into.off?'조금 벗어나요':'뜨거나 처지게 들릴 수 있어요',tone:into<=T.into.ok?'good':into<T.into.off?'mid':'low'});
 const wob=Number(m.stability?.wobbleCents);
 if(Number.isFinite(wob))items.push({key:'wob',label:'흔들림',value:sign(wob)+' cent',word:wob<=T.wob.stable?'안정적이에요':wob<T.wob.shaky?'조금 흔들려요':'흔들려요',tone:wob<=T.wob.stable?'good':wob<T.wob.shaky?'mid':'low'});
 const main=m.range?.main;
 if(main?.low&&main?.high)items.push({key:'range',label:'편한 음역',value:main.low+'–'+main.high,word:source==='voice-check'?'보이스 체크로 낸 음 기준':'이 노래에서 낸 음 기준',tone:'info'});
 if(!items.length)return {measured:false,reason:'길게 낸 음이 적어서 재지 못했어요',badge,items:[]};
 return {measured:true,reason:'',badge,items};
}
/**
 * 먼저 해 볼 것: ONE exercise from the next 기본기 step. 음정 off (> ±20) → 음정's next step; 흔들림 ≥ ±12 → 지속음's; else
 * today's 기본기 focus (levels focus). levels: {focus:{area,title,exercise,step}|null, next(area) → {step,title,exercise}|null}.
 * → {exercise, area, title, step, why} | null.
 */
function firstPick(summary,levels={}){
 const m=summary?.metrics||{},into=Number(m.intonation?.meanAbsCents),wob=Number(m.stability?.wobbleCents),T=THRESHOLDS;
 const by=(area,why)=>{const n=levels.next?.(area);return n&&n.exercise?{exercise:n.exercise,area,title:n.title||'',step:n.step||1,why}:null;};
 return (Number.isFinite(into)&&into>T.into.ok&&by('pitch','음정이 '+sign(into)+' cent 벗어났어요'))||
  (Number.isFinite(wob)&&wob>=T.wob.shaky&&by('sustain','긴 음이 '+sign(wob)+' cent 흔들렸어요'))||
  (levels.focus?.exercise?{exercise:levels.focus.exercise,area:levels.focus.area,title:levels.focus.title||'',step:levels.focus.step||1,why:levels.focus.why||'다음 기본기 단계예요'}:null);
}
/** The first in its group on its own day only; a focus from the recordings (내 로드맵 from:'recording') still wins, the
 * 기본기 fallback (from:'skill') does not. → focus list | null. */
function firstFocus(db,today,roadmapFocus){
 if(list(roadmapFocus).some(f=>f?.from==='recording'))return null;
 const f=row(db)?.first;
 if(!isObj(f)||f.date!==today||!f.exercise)return null;
 return [{exercise:f.exercise,area:f.area||'',title:f.title||'',step:Number(f.step)||1,why:f.why||'처음 안내에서 고른 첫 연습이에요',from:'onboarding'}];
}
/** 무대가 있을 때 계획 한 줄: D-day and where today is among 다듬기 (~D-8) · 마무리 (마지막 7일) · 당일. */
function stagePlan(goal,today){
 if(!isObj(goal)||!isDate(goal.date)||!isDate(today))return null;
 const n=dayNum(goal.date)-dayNum(today);
 if(n<0)return null;
 const word=STAGE_WORD[goal.kind]||'무대',name=text(goal.title);
 const phases=[{key:'polish',when:'~ D-8',say:'다듬기',text:'약한 곳을 매일 조금씩'},{key:'finish',when:'마지막 7일',say:'마무리',text:'통으로 부르기, 목 아끼기'},{key:'day',when:'당일',say:'당일',text:'몸풀기만'}];
 const now=n===0?'day':n<=7?'finish':'polish';
 return {dday:n===0?'D-DAY':'D-'+n,days:n,line:(name?name+' ':'')+word+'까지 '+(n===0?'D-DAY':'D-'+n),phases,now};
}

/* ---------- writing (call inside VZ.change; tap-driven only) ---------- */
function upsertPlan(db,id,fields){
 db.practicePlans=list(db.practicePlans);
 const at=db.practicePlans.findIndex(p=>isObj(p)&&String(p.id)===id);
 if(at<0){const r={id,...fields};db.practicePlans.push(r);return r;}
 Object.assign(db.practicePlans[at],fields);return db.practicePlans[at];
}
/** Reach a step (the row is made on the first tap). Keeps startedAt, doneAt and every other field. */
function reach(db,step,{now=Date.now(),again=false}={}){
 const old=row(db),fields={kind:KIND,v:V};
 if(!again||!old)fields.step=Math.max(0,Math.min(STEPS-1,Number(step)||0));
 if(!old?.startedAt)fields.startedAt=now;
 return upsertPlan(db,ID,fields);
}
function finish(db,{now=Date.now()}={}){const r=row(db);return upsertPlan(db,ID,{kind:KIND,v:V,...(r?.startedAt?{}:{startedAt:now}),step:STEPS-1,doneAt:r?.doneAt||now});}
function setFields(db,fields,{now=Date.now()}={}){const r=row(db);return upsertPlan(db,ID,{kind:KIND,v:V,...(r?.startedAt||fields.startedAt?{}:{startedAt:now}),...fields});}
function closeTip(db,tab,{now=Date.now()}={}){const r=row(db);return upsertPlan(db,ID,{kind:KIND,v:V,tips:{...(isObj(r?.tips)?r.tips:{}),[tab]:now}});}
const tipOpen=(db,tab)=>!(isObj(row(db)?.tips)&&row(db).tips[tab]);
/** A song for a title: the existing one (same title, any 작품) or a new row. → id. */
function songFor(db,title,{uid,now=Date.now()}){
 const t=text(title);if(!t)return '';
 db.songs=list(db.songs);
 const gone=new Set(list(db.deleted?.songs).map(String));
 const found=db.songs.find(s=>isObj(s)&&!gone.has(String(s.id))&&text(s.title).toLowerCase()===t.toLowerCase());
 if(found)return String(found.id);
 const song={id:uid(),title:t.slice(0,150),show:'',created:now};db.songs.push(song);return song.id;
}
/**
 * 준비하는 무대: {kind, title, date ('' = 아직 몰라요), songs:[titles]}. performance(values, old, owner) is
 * app/repertoire-model.js's (VzipArchive.performance). With a date the 나의 공연 row is made (or the one made earlier by
 * this flow updated) with kind; without one only onboarding.goal keeps it. → goal.
 */
function saveStage(db,input,{uid,now=Date.now(),owner,performance}){
 const kind=input?.kind;if(!STAGE_WORD[kind])throw Error('무엇을 준비하는지 골라 주세요.');
 const title=text(input.title).slice(0,100);if(!title)throw Error('작품이나 무대 이름을 적어 주세요.');
 const date=text(input.date);if(date&&!isDate(date))throw Error('날짜를 확인해 주세요.');
 const songIds=[...new Set(list(input.songs).map(t=>songFor(db,t,{uid,now})).filter(Boolean))];
 const old=row(db)?.goal,goal={kind,title,...(date?{date}:{}),songIds};
 if(date){
  if(!owner||typeof performance!=='function')throw Error('로그인 후 무대를 저장할 수 있어요.');
  db.performances=list(db.performances);
  const gone=new Set(list(db.deleted?.performances).map(String));
  const at=old?.performanceId?db.performances.findIndex(p=>isObj(p)&&p.id===old.performanceId&&!gone.has(String(p.id))&&p.ownerId===owner):-1;
  const before=at>=0?db.performances[at]:{};
  const p=performance({title,start:date,kind,status:before.status||'preparing'},before,owner);
  p.id=before.id||uid();
  const songs=list(db.songs);
  for(const id of songIds)if(!p.songLinks.some(l=>l.songId===id)){const s=songs.find(x=>x.id===id);p.songLinks=[...p.songLinks,{id:uid(),songId:id,title:s?.title||'',show:s?.show||'',kind:'solo',key:''}];}
  if(at>=0)db.performances[at]=p;else db.performances.push(p);
  goal.performanceId=p.id;
 }
 setFields(db,{goal},{now});
 return goal;
}
function saveHobby(db,{now=Date.now()}={}){const g=row(db)?.goal;return setFields(db,{goal:{...(isObj(g)&&g.kind==='hobby'?g:{}),kind:'hobby'}},{now});}
/** 나에 대해: identity + this year's goals (the onboarding ones are replaced, any other goal of the year is kept). */
function saveAbout(db,{why='',dreamRoles=[],teacherName='',year,goalKeys=[],other=''}){
 const roles=list(dreamRoles).map(r=>({show:text(r?.show).slice(0,80),role:text(r?.role).slice(0,60)})).filter(r=>r.show||r.role).slice(0,5);
 const fields={kind:IDENTITY,why:text(why).slice(0,300),dreamRoles:roles,teacherName:text(teacherName).slice(0,60)};
 upsertPlan(db,IDENTITY,fields);
 if(year){
  const keys=new Set(list(goalKeys)),goals=YEAR_GOALS.filter(g=>keys.has(g.key)).map(g=>({id:'onboarding:'+g.key,title:g.title}));
  if(text(other))goals.push({id:'onboarding:other',title:text(other).slice(0,80)});
  const old=yearGoals(db,year),kept=list(old?.goals).filter(g=>!String(g?.id||'').startsWith('onboarding:'));
  upsertPlan(db,yearId(year),{kind:YEAR_KIND,year:Number(year),goals:[...kept,...goals]});
 }
}
/** 첫 곡과 주간 목표: settings.dailyTargetMinutes and this week's row (its other fields kept). */
function saveWeek(db,{today,days,minutes}){
 const d=Math.round(Number(days)),m=Math.round(Number(minutes));
 if(!(d>=1&&d<=7))throw Error('주에 며칠 연습할지 골라 주세요.');
 if(!(m>=5&&m<=600))throw Error('하루 연습 시간을 확인해 주세요.');
 db.settings=isObj(db.settings)?db.settings:{};db.settings.dailyTargetMinutes=m;
 const date=monday(today);
 return upsertPlan(db,'week:'+date,{period:'week',date,targetMinutes:d*m,targetCount:d});
}

/* ---------- 오늘 › 처음 일주일 ---------- */
/**
 * The items, read from the records. env: {today, now, media, journalToday (boolean, read through the journal model),
 * dateOf, setRuns (n of finished/started 오늘의 연습 runs)}. Hidden (null) after ✕, when all is done or 7 days after
 * startedAt. → {items:[{key, title, done, chapter, sub?}], done, total, daysLeft} | null.
 */
function firstWeek(db,env={}){
 const r=row(db);if(!r?.startedAt||r.weekClosedAt)return null;
 const now=Number(env.now)||Date.now();
 if(now-Number(r.startedAt)>=7*DAY)return null;
 const media=liveMedia(db,env.media),songs=new Map(live(db,'songs').map(s=>[String(s.id),s]));
 const takes=media.filter(m=>!m.voiceCheck),bySong=new Map();
 for(const m of takes)if(m.songId&&songs.has(String(m.songId)))bySong.set(String(m.songId),(bySong.get(String(m.songId))||0)+1);
 const scored=id=>list(songs.get(String(id))?.scores).some(s=>isObj(s)&&!s.deleted);
 const anyScore=[...songs.keys()].some(scored);
 const lessons=live(db,'lessons');
 const points=live(db,'scoreAnnotations').filter(a=>a.kind==='score-point');
 const sets=live(db,'practices').some(p=>String(p.id).startsWith('practice-set:')&&isObj(p.dailySet));
 const items=[
  {key:'record',title:'첫 녹음',done:media.length>0},
  {key:'set',title:'오늘의 연습 1번',done:sets},
  {key:'again',title:'같은 곡 한 번 더 녹음 → 처음과 비교',done:[...bySong.values()].some(n=>n>=2)},
  {key:'score',title:'악보 올리기',done:anyScore},
  {key:'journal',title:'오늘 일지 한 줄',done:!!env.journalToday},
  {key:'review',title:'주간 돌아보기',done:!!r.reviewAt}];
 if(lessons.length)items.push({key:'lesson',title:'레슨 디렉션 정리',done:points.length>0});
 const goal=r.goal,stageSongs=isObj(goal)&&STAGE_WORD[goal.kind]?list(goal.songIds).filter(id=>songs.has(String(id))):[];
 if(stageSongs.length){
  const long=takes.some(m=>stageSongs.includes(String(m.songId))&&Number(m.durationSeconds)>=60);
  items.push({key:'stage-take',title:'준비곡 처음부터 끝까지 녹음',done:long,songId:stageSongs[0]});
  items.push({key:'stage-score',title:'준비곡 악보 올리기',done:stageSongs.some(scored),songId:stageSongs.find(id=>!scored(id))||stageSongs[0]});
 }
 for(const x of items)x.chapter=CHAPTERS[x.key];
 const done=items.filter(x=>x.done).length;
 if(done===items.length)return null;
 return {items,done,total:items.length,daysLeft:Math.max(1,7-Math.floor((now-Number(r.startedAt))/DAY))};
}
const closeWeek=(db,{now=Date.now()}={})=>setFields(db,{weekClosedAt:now},{now});
const markReview=(db,{now=Date.now()}={})=>{const r=row(db);if(r?.reviewAt)return r;return setFields(db,{reviewAt:now},{now});};

/* ---------- 오늘 week target (student-home-model) ---------- */
/** A later week with no row of its own: the newest earlier week row with a targetCount. → row | null. */
function weekCountRow(plans,weekStart){
 let best=null;
 for(const p of list(plans))if(isObj(p)&&p.period==='week'&&isDate(p.date)&&p.date<weekStart&&Number(p.targetCount)>0&&Number(p.targetMinutes)>=0&&(!best||p.date>best.date))best=p;
 return best;
}

return {ID,KIND,IDENTITY,YEAR_KIND,STEPS,GOALS,STAGE_WORD,YEAR_GOALS,THRESHOLDS,CHAPTERS,NEW_DAYS,FEW_RECORDINGS,
 yearId,monday,shift,row,identity,yearGoals,liveMedia,isEmpty,shouldOpen,firstDay,isNew,fewRecordings,firstChange,
 measure,firstPick,firstFocus,stagePlan,reach,finish,setFields,closeTip,tipOpen,songFor,saveStage,saveHobby,saveAbout,saveWeek,
 firstWeek,closeWeek,markReview,weekCountRow};
});
