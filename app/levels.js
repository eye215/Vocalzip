/* 단계 (#/levels, #/levels/<area>) — the viewing screens (light) of app/levels-model.js, and what the rest of the app
 * asks of it (VZ.levels). Since the 성장 merge (합치기 1 · 7, 2026-11-29) it is also 내 로드맵 (#/roadmap leads here; the
 * plan itself is app/roadmap-model.js via VZ.roadmap) and, under 소리 길, the way into 소리 길 흔적 (#/voice-path).
 * Others ask it for the chips on 오늘 (design-system/student-home-app.js) and the step-up / level-up notice on the
 * completion summary of 오늘의 연습 (app/practice-set.js).
 *   큰 단계 (Lv + 이름)  꾸준함 only; points are derived from the records each time, nothing about them is stored
 *   기본기 단계          8 areas × 5 steps from what the voice-only exercises of 오늘의 연습 measured
 *   선생님 지적 배지      레슨 지적 retired as 이제 됐어요 / 몸에 붙었어요
 *   기준표               the whole table and the person's numbers as plain text, with 복사
 * WRITES (rows of practicePlans, see the model): the reached level / first-measured days when the 단계 page or 오늘
 * opens and a level was passed, and — only when a set is saved — the earned steps. So a step-up is always told on a
 * completion summary, once, never in the middle of practice. Observations, not verdicts: "3번 유지했어요". */
(()=>{
'use strict';
const V=window.VZ,L=window.VzipLevels;
if(!V||!L||typeof document==='undefined')return;
const esc=V.esc;
const DOW='일월화수목금토';
const day=date=>{const d=V.parseYmd(date);return d?(d.getMonth()+1)+'.'+d.getDate()+' ('+DOW[d.getDay()]+')':'';};
/** Today and the days of the song recordings (media is not in the record: only its dates are read, never its length). */
function env(){
  const M=V.media,gone=new Set(V.db.deleted?.media||[]),dates=[];
  for(const m of M?.cached?.()||[]){
    if(!m||gone.has(m.id))continue;
    try{if(M.recordingCategory(m)==='song'){const d=M.dateOf(m);if(d)dates.push(d);}}catch{}
  }
  return {today:V.today(),recordingDates:dates};
}
const now=()=>L.level(V.db,env());
/** 이/가 after a Korean word (by its last syllable's final consonant). */
const subject=word=>{const c=String(word).trim().charCodeAt(String(word).trim().length-1)-0xAC00;return c>=0&&c<11172&&c%28===0?'가':'이';};
const areaName=a=>a.title+(a.sub?' · '+a.sub:'');
const bar=(percent,label)=>'<div class="lv-bar" role="progressbar" aria-label="'+esc(label)+'" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+percent+'"><i style="width:'+percent+'%"></i></div>';

/* ---------- what other screens ask ---------- */
V.levels={
  now,
  /** The line on 오늘: {level, name, percent, toNext, label}. Reading it writes nothing. */
  home(){
    try{const x=now();return {level:x.level,name:x.name,percent:x.percent,toNext:x.toNext,
      label:'큰 단계 Lv '+x.level+', '+x.name+(x.next==null?'':', 다음 단계까지 '+x.toNext+'점')+', 단계 보기'};}
    catch(error){console.error(error);return null;}
  },
  /** The eight 기본기 for the bars on 오늘, as 단계 shows them: [{id, title, sub, state, step, estimate, day, times,
   * timesNeed (기준 맞추는 중: RULES.calibrationTimes), next:{step, count, need}|null}]. Reading them writes nothing. */
  areas(){
    try{return L.skills(V.db,env()).map(a=>({id:a.id,title:a.title,sub:a.sub,state:a.state,step:a.step,estimate:a.estimate,day:a.day,
      times:a.times,timesNeed:L.RULES.calibrationTimes,next:a.next?{step:a.next.step,count:a.next.count,need:a.next.need}:null}));}
    catch(error){console.error(error);return null;}
  },
  /** Today's 기본기 focus as 오늘의 연습 picks it (app/daily-set-model.js focusOf: levels-model focus among the exercises
   * kept on in 고르기): {area, title, step, why} | null. Reading it writes nothing. */
  focus(){
    try{const D=window.VzipDailySet,f=D?.focusOf?D.focusOf(V.db,V.today()):L.focus(V.db,env());return f?{area:f.area,title:f.title,step:f.step,why:f.why}:null;}
    catch(error){console.error(error);return null;}
  },
  /** A level was passed since it was last kept: keep it, so the level shown never drops when a record is deleted. */
  keepReached(){
    try{const e=env();if(L.nextState(V.db,e).raised)V.change(db=>{L.keep(db,e);},{silent:true});}catch(error){console.error(error);}
  },
  /** Around saving a set (app/practice-set.js): the level before, then — inside the same change — award and keep.
   * Returns what is new: {level:{n,name}|null, steps:[{area,title,step}]}. */
  beforeSave(){try{return now().level;}catch{return 0;}},
  afterSave(db,before){
    const e=env(),steps=L.award(db,e).map(x=>({area:x.area,title:x.title,step:x.step}));
    L.keep(db,e);
    const lv=L.level(db,e);
    return {level:before&&lv.level>before?{n:lv.level,name:lv.name}:null,steps};
  },
  /** The notice on the completion summary (empty when nothing is new). */
  newsHtml(news){
    if(!news||(!news.level&&!news.steps?.length))return '';
    return '<div class="lv-news" data-level-news role="status"><span class="lv-news-mark" aria-hidden="true"><i class="ph ph-arrow-fat-line-up"></i></span><div class="lv-news-copy">'+
      (news.level?'<p data-news="level"><strong>Lv '+news.level.n+' · '+esc(news.level.name)+'</strong>'+subject(news.level.name)+' 됐어요</p>':'')+
      (news.steps||[]).map(s=>'<p data-news="step" data-area="'+esc(s.area)+'"><strong>'+esc(s.title)+' '+s.step+'단계</strong> · 기준을 서로 다른 '+L.RULES.days+'일에 채웠어요</p>').join('')+
      '</div><a class="lv-news-link" href="#/levels">단계 보기</a></div>';
  }
};

/* ---------- 단계 ---------- */
// 성장 합치기 1 (2026-11-29): 단계 is also 내 로드맵 (its "지금 손볼 곳" and each area's state from the recordings) and the
// home of the eight 기본기. Light cards; the Lv mark is the gradient pill of 요약's 단계 card; 5 segments per area.
const chev='<i class="ph ph-caret-right lv-chev" aria-hidden="true"></i>';
const segs=(n,ghost=0,cls='')=>'<span class="lv-pips'+cls+'" aria-hidden="true">'+Array.from({length:L.STEPS},(_,i)=>'<i class="'+(i<n?'is-on':i<ghost?'is-ghost':'')+'"></i>').join('')+'</span>';
const roadmap=()=>{try{return V.roadmap?.()||null;}catch(error){console.error(error);return null;}};
const RM_WORD=()=>V.roadmapState||{fix:'손볼 곳',ok:'괜찮아요',skill:'기본기',unknown:'아직 몰라요'};
function levelCard(x){
  const t=x.today;
  return '<section class="lv-card lv-level" data-lv-level aria-labelledby="lv-level-title">'+
    '<header class="lv-head"><p class="lv-eyebrow">큰 단계 · 꾸준히 한 만큼</p></header>'+
    '<h2 id="lv-level-title" class="lv-now"><span class="lv-pill"><span class="lv-num" data-lv-num>Lv '+x.level+'</span><span class="lv-dot" aria-hidden="true">·</span><span class="lv-name" data-lv-name>'+esc(x.name)+'</span></span></h2>'+
    bar(x.percent,'다음 단계까지')+
    '<p class="lv-sub" data-lv-points>'+x.points+'점'+(x.next==null?' · 가장 높은 단계예요':' · 다음 Lv '+(x.level+1)+' '+esc(x.nextName)+'까지 '+x.toNext+'점')+'</p>'+
    (x.held?'<p class="lv-note" data-lv-held>기록이 줄어 점수는 내려갔지만, 한 번 오른 단계는 그대로예요.</p>':'')+
    '<div class="lv-today" data-lv-today><h3>오늘 받은 점수 <b>'+t.points+'점</b></h3>'+
      (t.parts.length?'<ul class="lv-parts">'+t.parts.map(p=>'<li data-part="'+p.key+'"><span>'+esc(p.text)+'</span><b>+'+p.points+'</b></li>').join('')+'</ul>'+
        (t.capped?'<p class="lv-note">하루에 받는 점수는 '+L.POINTS.dayCap+'점까지예요.</p>':''):
        '<p class="lv-quiet">오늘은 아직 없어요. 오늘의 연습을 하면 점수가 쌓여요.</p>')+'</div>'+
    '<details class="lv-how lv-fold" data-lv-how><summary><span>점수는 이렇게 쌓여요</span><i class="ph ph-caret-down" aria-hidden="true"></i></summary><ul class="lv-parts">'+L.HOW.map(([what,points])=>'<li><span>'+esc(what)+'</span><b>'+esc(points)+'</b></li>').join('')+'</ul>'+
      '<p class="lv-note">하루 최대 '+L.POINTS.dayCap+'점이에요. 연습 시간과 녹음 길이는 점수가 아니에요. 기록을 지우면 점수도 그만큼 줄지만, 한 번 오른 단계는 내려가지 않아요.</p></details>'+
    '</section>';
}
/** 지금 손볼 곳 (내 로드맵): the top two with what they practise; ONE 오늘의 연습 하기 for both (they go first in the set). */
function focusHtml(f,i){
  const D=window.VzipDailySet,e=D?.exercise?.(f.exercise),on=V.roadmapIsOn?V.roadmapIsOn(f.exercise):true;
  return '<li class="rm-focus" data-rm-focus="'+esc(f.area)+'"><div class="rm-focus-head"><span class="rm-num" aria-hidden="true">'+(i+1)+'</span><strong>'+esc(f.title)+'</strong>'+
    '<span class="rm-from">'+(f.from==='recording'?'녹음에서':'기본기에서')+'</span></div>'+
    '<p class="rm-why" data-rm-why>'+esc(f.why)+'</p>'+
    (f.goal?'<p class="rm-goal"><b>목표</b> '+esc(f.goal)+'</p>':'')+
    '<p class="rm-ex" data-rm-ex><i class="ph ph-barbell" aria-hidden="true"></i><span>'+esc(e?.title||f.exercise)+(f.step?' · 기본기 '+f.step+'단계 도전':'')+'</span><small>'+(on?'오늘의 연습에 먼저 들어가요':'오늘의 연습 편집에서 꺼 두었어요')+'</small></p>'+
    '<a class="lv-btn2" href="#/levels/'+encodeURIComponent(f.area)+'" data-rm-area-link>기본기 보기'+chev+'</a></li>';
}
function focusCard(r){
  if(!r)return '';
  const b=r.basis;
  const basis='<p class="lv-basis" data-rm-basis>'+(b.enough?'최근 분석된 녹음 '+b.count+'개'+(b.range?' · 음역 '+esc(b.range):'')+'를 보고 정했어요. 새 녹음이 분석되면 바로 다시 정해요.':
    '분석된 녹음이 3개를 넘으면 녹음을 보고 정해요'+(b.count?' (지금 '+b.count+'개)':'')+'. 그 전에는 기본기 기록으로 정해요.')+'</p>';
  const record='<a class="lv-row" href="#/record" data-rm-record><span class="lv-row-main"><strong>곡 녹음하기</strong><small>먼저 볼 기본기는 녹음(음정·지속음·비브라토·호흡)을 보고 정해요. 단계는 오늘의 연습에서만 올라요</small></span>'+chev+'</a>';
  const body=r.focus.length?'<ol class="rm-focus-list">'+r.focus.map(focusHtml).join('')+'</ol>'+
      '<a class="lv-btn1" href="#/practice-set" data-rm-go><i class="ph ph-play" aria-hidden="true"></i>오늘의 연습 하기</a>'+record:
    '<div class="lv-emptycard" data-rm-empty><span class="lv-empty-ico" aria-hidden="true"><i class="ph ph-compass"></i></span><strong>아직 손볼 곳을 정할 기록이 없어요</strong>'+
      '<p>곡을 녹음하거나 오늘의 연습을 해 보세요.</p><a class="lv-btn2" href="#/record"><i class="ph ph-microphone" aria-hidden="true"></i>곡 녹음하기</a></div>';
  return '<section class="lv-card lv-focus" data-roadmap aria-labelledby="lv-focus-title"><header class="lv-head"><h2 id="lv-focus-title">지금 손볼 곳</h2></header>'+basis+body+
    '<p class="lv-note rm-note">녹음의 숫자로 고르는 연습 안내예요. 목소리를 평가하거나 진단하는 것이 아니에요. 목이 아프면 쉬어 주세요.</p></section>';
}
function tile(a,rm){
  let big,small,ghost=0;
  if(a.state==='step'){big='<strong>'+a.step+' / '+L.STEPS+'<small>단계</small></strong>';
    small=a.next?.due?'다음 연습을 마치면 '+a.next.step+'단계':a.step?(a.keeping?'요즘도 유지 중':'최근 '+L.RULES.keepDays+'일엔 기록이 없어요'):'아직 1단계 전이에요';}
  else if(a.state==='calibrating'){big='<strong class="is-word">기준 맞추는 중</strong>';small=a.times+'/'+L.RULES.calibrationTimes+'번 쟀어요'+(a.estimate?' · 지금은 '+a.estimate+'단계쯤':'');ghost=a.estimate;}
  // Not measured yet: one quiet word (UI 정리 2차) — the card's line above already says where it is measured.
  else if(a.state==='ready'){big='<strong class="is-word">아직</strong>';small='';}
  else{big='<strong class="is-word">준비 중</strong>';small='재는 연습을 준비 중이에요';}
  const said=a.state==='step'?a.step+'단계'+(a.keeping?', 요즘도 유지 중':''):a.state==='calibrating'?'기준 맞추는 중, '+L.RULES.calibrationTimes+'번 중 '+a.times+'번 쟀어요':a.state==='ready'?'아직 재지 않았어요':'재는 연습을 준비 중이에요';
  // 내 로드맵's word for the area, when the recordings say something about it (손볼 곳 · 괜찮아요).
  const rs=rm?.state||'',word=['fix','ok'].includes(rs)?RM_WORD()[rs]:'';
  return '<li><a class="lv-tile" href="#/levels/'+a.id+'" data-area="'+a.id+'" data-state="'+a.state+'"'+(rs?' data-rm-area="'+esc(a.id)+'" data-rm-state="'+esc(rs)+'"':'')+(a.keeping?' data-keeping':'')+
    ' aria-label="'+esc(areaName(a)+', '+said+(word?', 녹음에서 '+word:'')+', 자세히 보기')+'">'+
    '<span class="lv-tile-name">'+esc(a.title)+(a.sub?'<small>'+esc(a.sub)+'</small>':'')+(a.keeping?'<i class="ph ph-check-circle lv-keep" aria-hidden="true"></i>':'')+'</span>'+
    big+segs(a.step,ghost)+'<span class="lv-tile-sub" data-tile-sub>'+esc(small)+'</span>'+(word?'<span class="lv-rm-chip" data-rm-chip="'+esc(rs)+'">'+esc(word)+'</span>':'')+'</a></li>';
}
function badgesCard(){
  const rows=L.badges(V.db);
  return '<section class="lv-card" data-lv-badges aria-labelledby="lv-badges-title"><header class="lv-head"><h2 id="lv-badges-title">선생님 디렉션 배지</h2>'+(rows.length?'<span>'+rows.length+'개</span>':'')+'</header>'+
    '<p class="lv-basis">레슨 디렉션 가운데 몸에 붙어서 그만 보기로 한 것들이에요. 숫자와는 따로 모아요.</p>'+
    (rows.length?'<ul class="lv-badges">'+rows.map(b=>'<li class="lv-badge" data-badge><span class="lv-badge-mark" aria-hidden="true"><i class="ph ph-seal-check"></i></span><span class="lv-badge-copy"><strong>'+esc(b.text)+'</strong>'+
      '<small>'+esc([b.song,b.date?day(b.date)+' 몸에 붙었어요':''].filter(Boolean).join(' · '))+'</small></span></li>').join('')+'</ul>':
      '<p class="lv-empty">아직 없어요. 곡 화면의 레슨 디렉션에서 몸에 붙은 디렉션을 그만 보기로 하면 여기에 모여요.</p>')+'</section>';
}
function moreCard(){
  const rooms=(V.db.practices||[]).filter(p=>p?.practiceRoom&&!p.practiceRoom.demo&&!(V.db.deleted?.practices||[]).includes(p.id)).length;
  return '<section class="lv-card lv-more" data-lv-more aria-label="더 보기">'+
    '<button type="button" class="lv-row" data-lv-sheet><span class="lv-row-main"><strong>기준표 보기</strong><small>모든 단계의 기준과 내 숫자를 글로 봐요</small></span>'+chev+'</button>'+
    (rooms?'<a class="lv-row" href="#/practice-room" data-rm-room><span class="lv-row-main"><strong>지난 노래 연습실 제출 '+rooms+'개 보기</strong><small>예전 노래 연습실에 낸 것들이에요</small></span>'+chev+'</a>':'')+'</section>';
}
function pageHtml(){
  const x=now(),areas=L.skills(V.db,env()),r=roadmap(),rm=new Map((r?.areas||[]).map(a=>[a.id,a]));
  return levelCard(x)+focusCard(r)+
    '<section class="lv-card" data-lv-skills aria-labelledby="lv-skills-title"><header class="lv-head"><h2 id="lv-skills-title">기본기</h2><span>'+areas.length+'가지</span></header>'+
      '<p class="lv-basis">오늘의 연습을 마이크를 켜고 하면 재요. 호흡은 시간은 타이머로, 세기는 마이크가 들릴 때 재요. 서로 다른 '+L.RULES.days+'일에 기준을 채우면 한 단계 올라가고, 내려가지 않아요.</p>'+
      '<ul class="lv-tiles">'+areas.map(a=>tile(a,rm.get(a.id))).join('')+'</ul></section>'+
    badgesCard()+moreCard();
}
async function copyText(text){
  try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(text);return true;}}catch{}
  const ta=document.createElement('textarea');ta.value=text;ta.setAttribute('readonly','');ta.style.cssText='position:fixed;top:0;left:0;width:1px;height:1px;opacity:0';
  document.body.append(ta);ta.select();let ok=false;try{ok=document.execCommand('copy');}catch{}ta.remove();return ok;
}
function sheet(){
  const text=L.sheetText(V.db,env());
  V.sheet({title:'기준표',confirmClose:false,
    body:'<div class="lv-sheet"><p class="lv-basis">첫 초안이에요. 처음 두 주 동안 잰 기록을 보고 숫자를 맞춰 가요. 이름이나 곡은 들어 있지 않아요.</p><pre class="lv-sheet-text" data-lv-sheet-text tabindex="0">'+esc(text)+'</pre></div>',
    foot:'<button type="button" class="btn block" data-lv-copy><i class="ph ph-copy" aria-hidden="true"></i><span>복사</span></button>',
    onMount:el=>{
      const button=el.parentNode.querySelector('[data-lv-copy]');
      button.onclick=async()=>{
        const ok=await copyText(text);
        button.querySelector('span').textContent=ok?'복사했어요':'복사하지 못했어요';
        V.toast(ok?'기준표를 복사했어요.':'복사하지 못했어요. 글을 길게 눌러 복사해 주세요.',ok?undefined:'error');
      };
    }});
}

/* ---------- 영역 ---------- */
function exerciseNames(a){
  const D=window.VzipDailySet;
  return a.by.map(id=>{const e=D?.exercise?.(id);return e?{title:e.title,group:D.groupOf(e.group)?.title||'',mic:!!e.mic,timed:e.mode==='hiss'}:null;}).filter(Boolean);
}
/** A tiny line of the area's last measured days (one value a day, the day's last; app/growth-me-model.js tiles), which
 * was on the 기본기 tiles of 성장 › 나 before those became one row: values only, no axis, the better direction up. */
function sparkRow(a){
  let t=null;try{t=window.VzipGrowthMe?.tiles(V.db,V.today()).find(x=>x.id===a.id)||null;}catch(error){console.error(error);}
  const points=t?.spark||[];
  if(points.length<2)return '';
  const vs=points.map(p=>p.value),lo=Math.min(...vs),hi=Math.max(...vs),span=hi-lo||1,w=72,h=22;
  const xy=points.map((p,i)=>[Math.round(i/(points.length-1)*w),Math.round((t.lower?(p.value-lo)/span:1-(p.value-lo)/span)*(h-4)+2)]);
  return '<p class="lv-spark-row" data-lv-spark="'+points.length+'"><svg class="lv-spark" viewBox="0 0 '+w+' '+h+'" aria-hidden="true"><polyline points="'+xy.map(p=>p.join(',')).join(' ')+'"/>'+
    '<circle cx="'+xy.at(-1)[0]+'" cy="'+xy.at(-1)[1]+'" r="2.4"/></svg><small>최근 '+points.length+'일 흐름 · 위로 갈수록 기준에 가까워요</small></p>';
}
/** 내 로드맵 on an area's page: what the recordings say about it (one line with its word), and — when it is one of the
 * places to fix now — why, the goal and the way to 오늘의 연습. */
function areaRoadmap(id){
  const r=roadmap();if(!r)return '';
  const a=r.areas.find(x=>x.id===id),f=r.focus.find(x=>x.area===id);
  if(!a)return '';
  // Only what the recordings add: an area they do not measure (or only its 기본기 step) says nothing new here.
  const said=a.state==='fix'||a.state==='ok'||(a.state==='unknown'&&/녹음/.test(a.line));
  return (said?'<div class="lv-rec" data-lv-rec="'+esc(a.state)+'"><span class="lv-rm-chip" data-rm-chip="'+esc(a.state)+'">'+esc(RM_WORD()[a.state]||'')+'</span><span>'+esc(a.line)+'</span></div>':'')+
    (f?'<div class="lv-area-focus" data-lv-focus><p class="rm-why">'+esc(f.why)+'</p>'+(f.goal?'<p class="rm-goal"><b>목표</b> '+esc(f.goal)+'</p>':'')+
      '<a class="lv-btn1" href="#/practice-set" data-rm-go><i class="ph ph-play" aria-hidden="true"></i>오늘의 연습 하기</a></div>':'');
}
/** 소리 길 흔적 (시험판, app/voice-path.js) lives under 소리 길: two takes of a song side by side. */
const voicePathCard=a=>a.id!=='path'||!window.VzipVoicePath?'':'<section class="lv-card lv-vp" data-lv-voice-path aria-labelledby="lv-vp-title"><header class="lv-head"><h3 id="lv-vp-title">녹음에서 보기</h3></header>'+
  '<a class="lv-row" href="#/voice-path" data-lv-voice-path-link><span class="lv-row-main"><strong>소리 길 흔적 <span class="lv-trial">시험판</span></strong><small>같은 곡 두 녹음에서 들리는 흔적을 나란히 봐요</small></span>'+chev+'</a></section>';
/** 거의 다 왔어요 (2026-11-30): how close the best of today (or so far) is to the next step — from the measures that
 * exist (VzipLevels.closeness), nothing stored. The word only when it says something: 기준 통과! · 거의 다 왔어요. */
function closeHtml(a){
  let x=null;try{x=L.closeness?.(V.db,a.id,env())||null;}catch(error){console.error(error);}
  if(!x||x.final)return '';
  return '<div class="lv-close" data-lv-close="'+esc(x.key)+'">'+(x.key!=='more'?'<strong data-lv-close-word>'+esc(x.word)+'</strong>':'')+
    '<span data-lv-close-line>'+esc(x.line)+'</span>'+(x.bestLine?'<small data-lv-close-best>'+esc(x.bestLine)+'</small>':'')+'</div>';
}
function areaHtml(a){
  const head=(()=>{
    if(a.state==='step')return '<p class="lv-state" data-lv-state>'+(a.step?'<strong>'+a.step+'단계</strong>예요':'아직 <strong>1단계 전</strong>이에요')+'</p>'+
      (a.step?'<p class="lv-keepline" data-lv-keeping="'+(a.keeping?'yes':'no')+'">'+(a.keeping?'<i class="ph ph-check-circle" aria-hidden="true"></i>요즘도 유지 중 · 최근 '+L.RULES.keepDays+'일 안에 이 기준을 채웠어요':
        '최근 '+L.RULES.keepDays+'일 안에는 이 기준을 채운 기록이 없어요. 단계는 그대로예요.')+'</p>':'');
    if(a.state==='calibrating')return '<p class="lv-state" data-lv-state><strong>기준 맞추는 중</strong> · '+a.times+'/'+L.RULES.calibrationTimes+'번 쟀어요</p>'+
      '<p class="lv-estimate" data-lv-estimate>'+(a.estimate?'지금 기록으로는 '+a.estimate+'단계쯤이에요':'지금 기록으로는 아직 1단계 전이에요')+'</p>'+
      '<p class="lv-note">처음 '+L.RULES.calibrationTimes+'번은 재기만 하고 단계는 정하지 않아요. '+a.timesLeft+'번 더 재면 단계가 정해져요.</p>';
    if(a.state==='ready')return '<p class="lv-state" data-lv-state>아직 재지 않았어요</p><p class="lv-note">오늘의 연습에서 아래 연습을 '+(exerciseNames(a).some(e=>e.mic&&!e.timed)?'마이크를 켜고 ':'')+'하면 재기 시작해요.</p>';
    return '<p class="lv-state" data-lv-state>재는 연습을 준비 중이에요</p><p class="lv-note">준비 중인 연습 · '+esc(a.soon)+'</p>';
  })();
  const n=a.next,dots=n?'<span class="lv-dots" aria-hidden="true">'+Array.from({length:n.need},(_,i)=>'<i class="'+(i<n.count?'is-on':'')+'"></i>').join('')+'</span>':'';
  const next=!n?'<section class="lv-card" data-lv-next><h3>다음 단계</h3><p class="lv-say">'+L.STEPS+'단계까지 모두 했어요.</p></section>':
    '<section class="lv-card" data-lv-next><h3>다음 · '+n.step+'단계</h3><p class="lv-say" data-lv-say>'+esc(n.say)+'</p>'+
      (n.soon?'<p class="lv-note" data-lv-soon>이 단계를 재는 연습을 준비 중이에요'+(a.state==='soon'?'. 연습이 생기면 그때부터 세요.':' · '+esc(n.soon))+'</p>':
        '<p class="lv-progress" data-lv-progress>'+dots+'<span>'+n.need+'번 중 '+n.count+'번 했어요</span></p>'+
        (n.days.length?'<p class="lv-note" data-lv-days>'+n.days.map(d=>esc(day(d.date))).join(' · ')+'</p>':'')+closeHtml(a)+
        '<p class="lv-note">서로 다른 날에 '+n.need+'번 채우면 돼요.'+(a.state==='calibrating'?' 기준 맞추는 중에는 세기만 하고 단계는 올리지 않아요.':n.due?' 다 채웠어요. 다음 오늘의 연습을 마치면 '+n.step+'단계가 돼요.':'')+'</p>')+'</section>';
  const recent='<section class="lv-card" data-lv-recent><h3>최근 기록</h3>'+(a.recent.length?sparkRow(a)+'<ul class="lv-recent">'+a.recent.map(r=>'<li><span>'+esc(day(r.date))+'</span><b>'+esc(r.text)+'</b></li>').join('')+'</ul>'+
    (a.base?'<p class="lv-note" data-lv-base>처음 음역 · '+esc(L.noteName(a.base.low)+'–'+L.noteName(a.base.high))+(a.base.closed?'':' (첫 주라 아직 재는 중이에요)')+'</p>':''):
    '<p class="lv-empty">'+(a.state==='soon'?'재는 연습이 생기면 여기에 쌓여요.':'아직 기록이 없어요.')+'</p>')+'</section>';
  const steps='<section class="lv-card" data-lv-steps><h3>단계 기준</h3><ol class="lv-steps">'+a.steps.map(s=>'<li data-step="'+s.step+'" data-state="'+s.state+'"><span class="lv-step-n" aria-hidden="true">'+(s.state==='earned'?'<i class="ph ph-check"></i>':s.step)+'</span>'+
    '<span class="lv-step-copy"><strong>'+s.step+'단계'+(s.state==='earned'?' · '+(s.date?esc(day(s.date)):'올랐어요'):s.state==='next'?' · 다음':'')+'</strong><span>'+esc(s.say)+'</span>'+(s.soon?'<small>재는 연습 준비 중</small>':'')+'</span></li>').join('')+'</ol>'+
    '<p class="lv-note">첫 초안이에요. 처음 두 주의 기록을 보고 숫자를 맞춰 가요.</p></section>';
  const names=exerciseNames(a);
  const how='<section class="lv-card" data-lv-exercise><h3>이 연습으로 재요</h3>'+(names.length?'<ul class="lv-ex">'+names.map(e=>'<li><i class="ph ph-'+(e.mic?'microphone':'timer')+'" aria-hidden="true"></i><span><strong>'+esc(e.title)+'</strong><small>'+esc(e.group)+(e.timed?' · 마이크 없이도 시간은 재요':e.mic?' · 마이크를 켜고 할 때만 재요':' · 마이크 없이 타이머로 재요')+'</small></span></li>').join('')+'</ul>'+
      '<button type="button" class="lv-btn2 block" data-lv-pick><i class="ph ph-pencil-simple" aria-hidden="true"></i>오늘의 연습 편집</button>':
      '<p class="lv-say">재는 연습을 준비 중이에요</p><p class="lv-note">'+esc(a.soon)+'</p>')+
    (a.how&&names.length?'<p class="lv-how-to" data-lv-how-to>'+esc(a.how)+'</p>':'')+
    (a.note?'<p class="lv-note" data-lv-guard>'+esc(a.note)+'</p>':'')+'</section>';
  return '<section class="lv-card lv-area-head" data-lv-area="'+a.id+'" data-state="'+a.state+'"><p class="lv-eyebrow">기본기</p><h2>'+esc(a.title)+(a.sub?'<small>'+esc(a.sub)+'</small>':'')+'</h2><p class="lv-basis">'+esc(a.line)+'</p>'+
    segs(a.step,a.state==='calibrating'?a.estimate:0)+head+(a.limit?'<p class="lv-limit" data-lv-limit><i class="ph ph-info" aria-hidden="true"></i><span>'+esc(a.limit)+'</span></p>':'')+areaRoadmap(a.id)+'</section>'+next+recent+voicePathCard(a)+steps+how;
}
let stop=()=>{};
// A 성장 screen: 성장 lit, but 오늘 when it was opened from 오늘 (its 단계 chips) — app/core.js tabFrom.
V.route('levels',{title:r=>L.SKILLS.find(a=>a.id===r.params[0])?.title||'단계',back:true,tab:'growth',tabFrom:['home'],noSettings:true,
  render:()=>'<div class="lv" data-lv-host></div>',
  mount(main,r){
    stop();
    const host=main.querySelector('[data-lv-host]'),area=L.SKILLS.find(a=>a.id===r.params[0])||null;
    const paint=()=>{
      if(!host.isConnected)return;
      try{
        host.dataset.lvView=area?'area':'main';
        // A repaint (the media list arriving) keeps "점수는 이렇게 쌓여요" as the person left it.
        const howOpen=!!host.querySelector('[data-lv-how][open]');
        host.innerHTML=area?areaHtml(L.skill(V.db,area.id,env())):pageHtml();
        if(howOpen)host.querySelector('[data-lv-how]')?.setAttribute('open','');
      }catch(error){console.error(error);host.innerHTML='<p role="alert" class="lv-empty">단계를 불러오지 못했어요. 기록은 그대로 있어요.</p>';return;}
      host.querySelector('[data-lv-sheet]')?.addEventListener('click',sheet);
      host.querySelector('[data-lv-pick]')?.addEventListener('click',()=>{if(V.dailySet?.pick)V.dailySet.pick();else V.nav('#/practice-set');});
    };
    paint();
    // The recordings' dates (곡 녹음 points) arrive with the media list.
    const media=()=>paint();
    window.addEventListener('vzip:v6-media',media);
    stop=()=>{window.removeEventListener('vzip:v6-media',media);stop=()=>{};};
    V.media?.list?.().then(()=>{if(host.isConnected){paint();V.levels.keepReached();}}).catch(()=>{});
    V.levels.keepReached();
  },
  leave(){stop();}});
})();
