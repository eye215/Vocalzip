/* 처음 안내 (onboarding, A안 "녹음 먼저") · 오늘 › 처음 일주일 · 탭 첫 방문 한 줄 — docs/planner/12-처음안내-사용법-사양.md
 * parts A and B. The model (what is kept, when it opens) is app/onboarding-model.js.
 *
 *   It opens by itself on 오늘 for a new account only: after the first cloud check (vzip:cloud-synced, or
 *   vzip:cloud-checked for a brand-new account) and only when the recording list loaded without a cloud error. A flow left
 *   part-way resumes at its step while the account is still empty. 설정 › 처음 안내 다시 보기 opens #/onboarding?again=1.
 *   A full-screen layer over the app (the header and the bottom nav are inert under it). "나중에" closes it for this visit
 *   and writes nothing.
 *
 *   Writing: only after a tap, only through VZ.change, each change tried on a copy first so a refused one says why and
 *   writes nothing. Opening a screen writes nothing. window.VZIP_ONBOARDING_ENABLED === false turns all of this off
 *   (tests of older screens with small accounts).
 *
 *   VZ.onboarding.attachHome(host)   the 처음 일주일 card in the 오늘 home (shadow root), with the 길잡이 (VZ.spotlight)
 *   VZ.newAccount()                  새 계정 화면 정리 applies (records started less than 14 days ago)
 *   VZ.fewRecordings()               내 곡 keeps its extra tools hidden (5 recordings or fewer)
 * 앱 사용법 (part C) is another file: it is reached only through VZ.tutorial?.open(chapter). */
(()=>{
'use strict';
const V=window.VZ,O=window.VzipOnboarding;
if(!V||!O)return;
const esc=V.esc,M=()=>V.media;
const enabled=()=>window.VZIP_ONBOARDING_ENABLED!==false;
const today=()=>V.today();
const owner=()=>window.vzipCloudUserId?.()||(()=>{try{return localStorage.getItem('vzip_cloud_linked_user')||'';}catch{return '';}})();
const recordSeconds=()=>Math.max(1,Number(window.VZIP_ONBOARDING_RECORD_SECONDS)||30);
const routeName=()=>(location.hash.replace(/^#\/?/,'')||'home').split('?')[0].split('/')[0]||'home';
const tutorial=()=>window.VZ?.tutorial;
const mediaNow=()=>{try{return M()?.cached?.()||[];}catch{return [];}};
const dateOf=m=>{try{return M()?.dateOf?.(m)||'';}catch{return '';}};
const live=key=>{const gone=new Set((V.db.deleted?.[key]||[]).map(String));return (V.db[key]||[]).filter(x=>x&&x.id!=null&&!gone.has(String(x.id)));};
const songsNow=()=>live('songs');
const exTitle=id=>{try{return window.VzipDailySet?.exercise?.(id)?.title||'';}catch{return '';}};

/* ---------- writing ---------- */
/** Tried on a copy first (a refused change is said, nothing written), then the real VZ.change. → {ok, out} | {error}. */
function write(fn){
 try{fn(structuredClone(V.db));}catch(error){return {error:error?.message||'저장하지 못했어요.'};}
 let out;const ok=V.change(db=>{out=fn(db);},{silent:true});
 return ok===false?{error:'저장하지 못했어요. 다시 시도해 주세요.'}:{ok:true,out};
}

/* ---------- 새 계정 (B) ---------- */
function newAccount(){
 if(!enabled())return false;
 try{return O.isNew(V.db,mediaNow(),today(),dateOf);}catch(error){console.error(error);return false;}
}
function fewRecordings(){
 if(!enabled())return false;
 try{return O.isNew(V.db,mediaNow(),today(),dateOf)&&O.fewRecordings(V.db,mediaNow());}catch(error){console.error(error);return false;}
}

/* ---------- the layer ---------- */
let st=null,layer=null,dismissed=false,checking=false;
const STEP_NAMES=['무엇을 준비하나요?','환영','첫 녹음 30초','지금 내 목소리','나에 대해','첫 곡과 주간 목표','오늘의 연습 미리보기'];
const DAY_CHIPS=[2,3,4,5,6,7],MINUTE_CHIPS=[10,20,30,45,60];

function mount(){
 if(layer)return;
 layer=document.createElement('div');
 layer.className='vz-onb';layer.dataset.onboarding='';
 layer.setAttribute('role','dialog');layer.setAttribute('aria-modal','true');layer.setAttribute('aria-label','처음 안내');
 document.body.append(layer);
 inert(true);
 layer.addEventListener('click',onClick);
 layer.addEventListener('input',onInput);
 layer.addEventListener('change',onInput);
 document.documentElement.classList.add('vz-onb-open');
}
/** The other children of body are inert while the layer shows; only the ones this layer made inert are given back. */
function inert(on){
 if(on){for(const c of document.body.children){if(c===layer||c.matches('script,style,[data-spotlight],.toast,.sheet-back'))continue;if(!c.inert){c.inert=true;c.dataset.vzOnbInert='';}}}
 else for(const c of document.querySelectorAll('[data-vz-onb-inert]')){c.inert=false;delete c.dataset.vzOnbInert;}
}
function unmount(){
 if(!layer)return;
 inert(false);layer.remove();layer=null;
 document.documentElement.classList.remove('vz-onb-open');
}
function hideLayer(){if(layer){inert(false);layer.hidden=true;}}
function showLayer(){if(layer){layer.hidden=false;inert(true);}}

/** lesson: ask the four 레슨 questions first (a new account with no answer, no lessons, no billing ledger; see check());
 * lessonOnly: only those questions (설정 › 레슨 질문 다시 보기, #/onboarding?lesson=1). */
function open({step=0,again=false,lesson=false,lessonOnly=false}={}){
 if(!enabled())return;
 if(st){showLayer();return;}
 const r=O.row(V.db),goal=r?.goal||null;
 st={step:Math.max(0,Math.min(O.STEPS-1,Number(step)||0)),again,sub:'',msg:'',lq:(lesson||lessonOnly)&&LP()?1:0,lonly:!!lessonOnly&&!!LP(),lesson:lessonFrom(),
  stage:{kind:goal&&O.STAGE_WORD[goal.kind]?goal.kind:'',title:goal?.title||'',date:goal?.date||'',noDate:!!(goal&&O.STAGE_WORD[goal.kind]&&!goal.date),songs:stageSongTitles(goal)},
  rec:{phase:'idle',secs:0,level:0,msg:'',songId:'',newSong:''},ana:null,pick:null,planned:null,
  about:aboutFrom(),week:weekFrom()};
 st.rec.songId=defaultSong();
 mount();paint();
 if(st.step===3)resumeAnalysis();
}
function close({home=false,to=''}={}){
 if(!st&&!layer)return;
 stopCapture();
 st=null;unmount();V.setGuard(null);
 if(to)V.nav(to);else if(home||routeName()==='onboarding')V.nav('#/home');
}
function later(){dismissed=true;close();}
function stageSongTitles(goal){
 const ids=Array.isArray(goal?.songIds)?goal.songIds:[];
 const titles=ids.map(id=>V.song(id)?.title||'').filter(Boolean);
 return titles.length?titles:['',''];
}
function aboutFrom(){
 const id=O.identity(V.db)||{},y=O.yearGoals(V.db,today().slice(0,4)),keys=new Set();let other='';
 for(const g of y?.goals||[]){const k=String(g?.id||'');if(!k.startsWith('onboarding:'))continue;const key=k.slice(11);if(key==='other')other=g.title||'';else keys.add(key);}
 const roles=Array.isArray(id.dreamRoles)&&id.dreamRoles.length?id.dreamRoles.map(r=>({show:r.show||'',role:r.role||''})):[{show:'',role:''}];
 return {why:id.why||'',roles,teacherName:id.teacherName||'',keys,other};
}
function weekFrom(){
 const w=(V.db.practicePlans||[]).find(p=>p&&p.id==='week:'+O.monday(today()));
 const minutes=Number(V.db.settings?.dailyTargetMinutes)||30;
 const days=Number(w?.targetCount)||5;
 return {days:DAY_CHIPS.includes(days)?days:5,minutes:MINUTE_CHIPS.includes(minutes)?minutes:30,song:''};
}
function defaultSong(){
 const g=O.row(V.db)?.goal,ids=Array.isArray(g?.songIds)?g.songIds:[];
 return ids.find(id=>V.song(id))||'';
}

/* ---------- painting ---------- */
function frame(body,{back=true,next=''}={}){
 const n=st.step,dots=Array.from({length:O.STEPS},(_,i)=>'<i'+(i<=n?' data-on':'')+'></i>').join('');
 const busy=st.rec.phase==='rec'||st.rec.phase==='saving'||st.ana?.phase==='run';
 return '<div class="vz-onb-top"><button type="button" class="vz-onb-back" data-onb-back aria-label="이전 단계"'+(n>0&&back&&!busy?'':' hidden')+'>‹</button>'+
  '<div class="vz-onb-dots" role="progressbar" aria-label="처음 안내 '+(n+1)+' / '+O.STEPS+'단계, '+esc(STEP_NAMES[n])+'" aria-valuemin="1" aria-valuemax="'+O.STEPS+'" aria-valuenow="'+(n+1)+'">'+dots+'</div>'+
  '<button type="button" class="vz-onb-later" data-onb-later'+(busy?' disabled':'')+'>나중에</button></div>'+
  '<div class="vz-onb-body" data-onb-step="'+n+'"'+(st.sub?' data-onb-sub="'+esc(st.sub)+'"':'')+'>'+body+'</div>'+
  (next?'<div class="vz-onb-foot">'+next+'</div>':'');
}
function paint(){
 if(!st||!layer)return;
 const html=st.lq?lessonStep():[step0,step1,step2,step3,step4,step5,step6][st.step]();
 layer.innerHTML=html;
 layer.querySelector('.vz-onb-body')?.scrollTo?.(0,0);
 (layer.querySelector('[data-onb-focus]')||layer.querySelector('h2'))?.focus?.({preventScroll:true});
}
const err=()=>'<p class="vz-onb-error" role="alert" data-onb-error>'+esc(st.msg||'')+'</p>';
const btn=(attr,label,kind='primary',extra='')=>'<button type="button" class="vz-onb-btn" data-kind="'+kind+'" '+attr+extra+'>'+label+'</button>';

/* 0 · 무엇을 준비하나요? / 준비하는 무대 */
function step0(){
 if(st.sub==='stage')return stageForm();
 return frame('<h2 tabindex="-1">무엇을 준비하나요?</h2><p class="vz-onb-lead">고르면 거기에 맞춰 안내해요.</p>'+
  '<div class="vz-onb-choices" role="group" aria-label="준비하는 것">'+O.GOALS.map(g=>'<button type="button" class="vz-onb-choice" data-onb-goal="'+g.key+'"><strong>'+esc(g.title)+'</strong><span>'+esc(g.sub)+'</span></button>').join('')+'</div>'+err(),{back:false});
}
function stageForm(){
 const s=st.stage,word=O.STAGE_WORD[s.kind]||'무대';
 const hints=s.kind==='audition'?['지정곡','자유곡']:['첫 곡','다음 곡'];
 const songs=s.songs.map((t,i)=>'<input class="vz-onb-input" name="song" data-i="'+i+'" value="'+esc(t)+'" maxlength="150" placeholder="'+esc(hints[i]||'곡 이름')+'" aria-label="부를 곡 '+(i+1)+'">').join('');
 return frame('<h2 tabindex="-1">준비하는 무대</h2><p class="vz-onb-lead">'+esc(word)+' 준비를 도와요. 배역·회차·자료는 나중에 ‘나의 공연’에서 채워요.</p>'+
  '<label class="vz-onb-field"><span>이름</span><input class="vz-onb-input" name="title" value="'+esc(s.title)+'" maxlength="100" placeholder="예: 위키드 '+esc(word)+'" data-onb-focus></label>'+
  '<div class="vz-onb-field"><label for="vz-onb-date">날짜</label><div class="vz-onb-date"><input id="vz-onb-date" class="vz-onb-input" type="date" name="date" value="'+esc(s.date)+'"'+(s.noDate?' disabled':'')+'><b data-onb-dday aria-live="polite">'+esc(ddayText())+'</b></div>'+
  '<label class="vz-onb-check"><input type="checkbox" name="nodate"'+(s.noDate?' checked':'')+'> 날짜는 아직 몰라요</label></div>'+
  '<fieldset class="vz-onb-field"><legend>부를 곡</legend><div class="vz-onb-songs" data-onb-songs>'+songs+'</div>'+
  (s.songs.length<5?'<button type="button" class="vz-onb-link" data-onb-song-add>+ 곡 더 넣기</button>':'')+'</fieldset>'+err(),
  {next:btn('data-onb-stage-save','다음')});
}
function ddayText(){
 const s=st.stage;if(s.noDate||!s.date)return '';
 const p=O.stagePlan({kind:s.kind,date:s.date},today());
 return p?p.dday:'지난 날짜예요';
}
/* 1 · 환영 */
function step1(){
 const g=O.row(V.db)?.goal,plan=O.stagePlan(g,today());
 return frame('<h2 tabindex="-1">반가워요!</h2><p class="vz-onb-lead">'+(plan?esc(plan.line)+'. 지금 목소리부터 같이 볼게요.':'지금 목소리부터 같이 볼게요.')+'</p>'+
  '<ol class="vz-onb-how"><li><b>30초만 불러요</b><span>아무 노래나, ‘아~’ 길게도 좋아요</span></li><li><b>지금 내 목소리를 봐요</b><span>음정 · 흔들림 · 편한 음역</span></li><li><b>오늘의 연습을 받아요</b><span>매일 할 연습을 골라 드려요</span></li></ol>',
  {next:btn('data-onb-next','30초 불러 볼게요')});
}
/* 2 · 첫 녹음 30초 */
function step2(){
 const r=st.rec,secs=recordSeconds();
 if(r.phase==='denied')return frame('<h2 tabindex="-1">마이크를 쓸 수 없어요</h2>'+
  '<p class="vz-onb-lead">설정 › Safari › 마이크에서 ‘허용’으로 바꾼 뒤 다시 시도해 주세요.</p>'+
  '<p class="vz-onb-muted">다른 브라우저라면 주소창 옆 자물쇠 › 마이크에서 바꿀 수 있어요.</p>'+err(),
  {next:btn('data-onb-rec-retry','다시 시도')+btn('data-onb-skip-rec','녹음 없이 계속','quiet')});
 if(r.phase==='rec'||r.phase==='saving'){
  const left=Math.max(0,Math.ceil(secs-r.secs));
  return frame('<h2 tabindex="-1">듣고 있어요</h2><p class="vz-onb-lead">편하게 불러 주세요. '+secs+'초가 되면 저절로 멈춰요.</p>'+
   '<div class="vz-onb-clock" aria-live="off"><b data-onb-left>'+left+'</b><span>초 남았어요</span></div>'+
   '<div class="vz-onb-level" aria-hidden="true"><i data-onb-level style="width:'+Math.round(Math.min(1,r.level*1.6)*100)+'%"></i></div>'+
   (r.phase==='saving'?'<p class="vz-onb-muted" role="status">저장하는 중…</p>':'')+err(),
   {back:false,next:btn('data-onb-rec-stop','다 불렀어요','primary',r.phase==='saving'||r.secs<3?' disabled':'')+btn('data-onb-rec-cancel','그만두기','quiet',r.phase==='saving'?' disabled':'')});
 }
 const songs=songsNow().slice(0,6),pick=r.songId;
 return frame('<h2 tabindex="-1">첫 녹음 30초</h2><p class="vz-onb-lead">아무 노래나 30초 불러 주세요. 곡은 골라도 되고 안 골라도 돼요.</p>'+
  '<div class="vz-onb-field"><span class="vz-onb-label">곡 (골라도 돼요)</span><div class="vz-onb-chips" role="radiogroup" aria-label="부를 곡">'+
  '<button type="button" class="vz-onb-chip" role="radio" data-onb-song="" aria-checked="'+(!pick&&!r.newSong)+'">곡 없이</button>'+
  songs.map(s=>'<button type="button" class="vz-onb-chip" role="radio" data-onb-song="'+esc(s.id)+'" aria-checked="'+(pick===s.id)+'">'+esc(s.title)+'</button>').join('')+'</div>'+
  '<input class="vz-onb-input" name="newSong" value="'+esc(r.newSong)+'" maxlength="150" placeholder="다른 곡 이름 (선택)" aria-label="다른 곡 이름"></div>'+
  '<p class="vz-onb-note" data-onb-mic-note>처음 누르면 마이크를 써도 되는지 물어요. iPhone에서는 ‘허용’을 눌러 주세요.</p>'+err()+
  '<button type="button" class="vz-onb-vc" data-onb-vc>노래 대신 ‘아~’ 길게 낼래요 <small>보이스 체크 30초</small></button>',
  {next:btn('data-onb-rec','녹음 시작')});
}
/* 3 · 지금 내 목소리 */
function step3(){
 const a=st.ana;
 if(!a||a.phase==='run'){
  const p=Math.round((a?.progress||0)*100);
  return frame('<h2 tabindex="-1">지금 내 목소리</h2><p class="vz-onb-lead" role="status">'+esc(a?.stage||'녹음을 읽는 중이에요…')+'</p>'+
   '<div class="vz-onb-progress" role="progressbar" aria-label="분석 진행" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+p+'"><i data-onb-progress style="width:'+p+'%"></i></div>'+
   '<p class="vz-onb-muted">이 기기에서 읽어요. 녹음은 밖으로 보내지 않아요.</p>',{back:false});
 }
 const m=a.m,goal=O.row(V.db)?.goal,plan=O.stagePlan(goal,today()),songId=a.songId||'';
 let body='<h2 tabindex="-1">지금 내 목소리</h2>';
 if(!m.measured){
  body+='<div class="vz-onb-card" data-onb-not-measured><strong>이번엔 재지 못했어요</strong><p>'+esc(m.reason)+'</p>'+btn('data-onb-again','한 번 더 녹음','soft')+'</div>';
 }else{
  body+='<p class="vz-onb-badge" data-onb-badge>'+esc(m.badge)+'</p><ul class="vz-onb-metrics">'+m.items.map(x=>'<li data-onb-metric="'+x.key+'" data-tone="'+x.tone+'"><span>'+esc(x.label)+'</span><b>'+esc(x.value)+'</b><small>'+esc(x.word)+'</small></li>').join('')+'</ul>'+
   '<p class="vz-onb-muted" data-onb-honest>녹음 1개로 잰 참고값이에요. 녹음이 쌓이면 더 정확해져요.</p>';
 }
 if(plan)body+='<div class="vz-onb-card vz-onb-plan" data-onb-plan><strong>'+esc(plan.line)+'</strong><ol>'+plan.phases.map(x=>'<li'+(x.key===plan.now?' data-now':'')+'><b>'+esc(x.when)+' '+esc(x.say)+'</b><span>'+esc(x.text)+'</span></li>').join('')+'</ol></div>';
 const pick=st.pick;
 if(pick)body+='<div class="vz-onb-card vz-onb-first" data-onb-first><span class="vz-onb-label">먼저 해 볼 것</span><strong>'+esc((exTitle(pick.exercise)||pick.title))+'</strong><p>'+esc(pick.title+' '+pick.step+'단계 · '+pick.why)+'</p><small>오늘의 연습에 추천으로 표시해 둘게요</small></div>';
 if(songId&&V.scoreUploadSheet)body+='<div class="vz-onb-card" data-onb-score-card><p>악보를 올리면 마디별로 더 자세히 봐요</p>'+btn('data-onb-score','악보 올리기','soft')+'</div>';
 return frame(body+err(),{next:btn('data-onb-next','다음')});
}
/* 4 · 나에 대해 */
function step4(){
 const a=st.about,year=today().slice(0,4);
 return frame('<h2 tabindex="-1">나에 대해</h2><p class="vz-onb-lead">적고 싶은 것만 적어요. 나중에 바꿀 수 있어요.</p>'+
  '<label class="vz-onb-field"><span>노래하는 이유</span><textarea class="vz-onb-input" name="why" rows="2" maxlength="300" placeholder="예: 무대에서 내 노래를 들려주고 싶어요">'+esc(a.why)+'</textarea></label>'+
  '<fieldset class="vz-onb-field"><legend>꿈의 배역 (작품 · 배역)</legend><div data-onb-roles>'+a.roles.map((r,i)=>'<div class="vz-onb-pair"><input class="vz-onb-input" name="show" data-i="'+i+'" value="'+esc(r.show)+'" maxlength="80" placeholder="작품" aria-label="작품 '+(i+1)+'"><input class="vz-onb-input" name="role" data-i="'+i+'" value="'+esc(r.role)+'" maxlength="60" placeholder="배역" aria-label="배역 '+(i+1)+'"></div>').join('')+'</div>'+
  (a.roles.length<3?'<button type="button" class="vz-onb-link" data-onb-role-add>+ 하나 더</button>':'')+'</fieldset>'+
  '<fieldset class="vz-onb-field"><legend>'+year+'년 목표</legend><div class="vz-onb-chips" role="group" aria-label="올해 목표">'+O.YEAR_GOALS.map(g=>'<button type="button" class="vz-onb-chip" data-onb-year="'+g.key+'" aria-pressed="'+a.keys.has(g.key)+'">'+esc(g.title)+'</button>').join('')+'</div>'+
  '<input class="vz-onb-input" name="other" value="'+esc(a.other)+'" maxlength="80" placeholder="기타 (직접 적기)" aria-label="기타 목표"></fieldset>'+
  '<label class="vz-onb-field"><span>선생님 이름</span><input class="vz-onb-input" name="teacher" value="'+esc(a.teacherName)+'" maxlength="60" placeholder="레슨을 받는다면 적어요" autocomplete="off"></label>'+
  '<p class="vz-onb-muted">이름만 적어 둬요. 선생님 계정과 이어지지는 않아요.</p>'+err(),
  {next:btn('data-onb-about','다음')+btn('data-onb-skip','건너뛰기','quiet')});
}
/* 5 · 첫 곡과 주간 목표 */
function step5(){
 const w=st.week,songs=songsNow();
 return frame('<h2 tabindex="-1">첫 곡과 주간 목표</h2><p class="vz-onb-lead">이번 주에 얼마나 연습할지 정해요. 오늘 화면의 주간 목표가 이걸로 채워져요.</p>'+
  (songs.length?'<p class="vz-onb-muted" data-onb-songs-line>연습할 곡: '+esc(songs.slice(0,3).map(s=>s.title).join(', '))+(songs.length>3?' 외 '+(songs.length-3)+'곡':'')+'</p>':
   '<label class="vz-onb-field"><span>연습할 첫 곡 (선택)</span><input class="vz-onb-input" name="firstSong" value="'+esc(w.song)+'" maxlength="150" placeholder="곡 이름"></label>')+
  '<div class="vz-onb-field"><span class="vz-onb-label">주에 며칠</span><div class="vz-onb-chips" role="radiogroup" aria-label="주에 며칠">'+DAY_CHIPS.map(d=>'<button type="button" class="vz-onb-chip" role="radio" data-onb-days="'+d+'" aria-checked="'+(w.days===d)+'">'+d+'일</button>').join('')+'</div></div>'+
  '<div class="vz-onb-field"><span class="vz-onb-label">하루에</span><div class="vz-onb-chips" role="radiogroup" aria-label="하루 연습 시간">'+MINUTE_CHIPS.map(m=>'<button type="button" class="vz-onb-chip" role="radio" data-onb-minutes="'+m+'" aria-checked="'+(w.minutes===m)+'">'+m+'분</button>').join('')+'</div></div>'+
  '<p class="vz-onb-sum" data-onb-week-sum>이번 주 목표 '+esc(V.minutes(w.days*w.minutes))+' · '+w.days+'일</p>'+err(),
  {next:btn('data-onb-week','다음')});
}
/* 6 · 오늘의 연습 미리보기 — the list 지금 시작 starts (V.dailySet.preview → go(planned)). */
function step6(){
 let planned=null;try{planned=V.dailySet?.preview?.()||null;}catch(error){console.error(error);}
 st.planned=planned;
 const D=window.VzipDailySet,steps=planned?.steps||[];
 const total=D?.totalMinutes?D.totalMinutes(steps):steps.reduce((n,s)=>n+(Number(s.minutes)||0),0);
 const list=steps.length?'<ol class="vz-onb-steps" data-onb-preview>'+steps.map(s=>'<li data-onb-preview-step="'+esc(s.id)+'"><span>'+esc(D?.labelOf?D.labelOf(s):'')+'</span><b>'+esc(D?.shortTitle?D.shortTitle(s):s.title||'')+'</b><small>'+esc(V.minutes(Number(s.minutes)||0))+'</small>'+(s.focus?'<em>추천</em>':'')+'</li>').join('')+'</ol>':
  '<p class="vz-onb-muted" data-onb-preview-empty>'+(planned?'오늘 할 연습이 비어 있어요. 오늘 화면의 편집에서 넣을 수 있어요.':'오늘의 연습이 이미 진행 중이에요. 오늘 화면에서 이어서 할 수 있어요.')+'</p>';
 const t=tutorial();
 return frame('<h2 tabindex="-1">오늘의 연습</h2><p class="vz-onb-lead">'+(steps.length?steps.length+'개 · 약 '+esc(V.minutes(total))+'. 매일 이렇게 골라 드려요.':'매일 할 연습을 골라 드려요.')+'</p>'+list+err(),
  {next:(steps.length?btn('data-onb-start','지금 시작'):'')+btn('data-onb-home','오늘로',steps.length?'quiet':'primary')+(t?btn('data-onb-tutorial','앱 사용법 보기','quiet'):'')});
}

/* ---------- 레슨 질문 (레슨 탭, owner 2026-12-06): four questions before 0단계, or alone from 설정 ----------
 * Q1 레슨 받고 있어요? · Q2 레슨은 언제부터 받았어요? · Q3 레슨비도 여기서 기록할래요? · Q4 지금 레슨비를 알려 주세요.
 * Nothing is written until the last tap of the path (Q1 아니요, Q3 아니요, Q4 시작하기 or 건너뛰기): then the answer row
 * (practicePlans 'lesson-profile') and, when Q2 named a weekday, one scheduled lesson; Q4 시작하기 first asks 레슨비 정산
 * (billing/, VZ.billingSetup) to make the pass, the payment and the "already used" adjustment, and writes only after it
 * answered yes. "아니요" never deletes anything. */
const LP=()=>window.VzipLessonProfile;
const lessonSetupOn=()=>window.VZIP_LESSON_SETUP_ENABLED!==false&&!!LP()&&!!V.lessonProfile;
function lessonFrom(){
 const P=LP(),cur=P?P.state(V.db):null;
 return {take:cur?.lessons===false?false:cur?.lessons===true?true:null,since:cur?.since||'',teacher:'',weekday:'',time:'',every:7,
  fees:cur?.fees===false&&cur?.source==='answer'?false:cur?.fees===true?true:null,mode:'pack',count:'',amount:'',paidDate:'',used:'',busy:false};
}
const LESSON_NAMES=['레슨 받아요?','레슨은 언제부터','레슨비 기록','지금 레슨비'];
function lframe(kicker,body,next){
 const n=st.lq,dots=[1,2,3,4].map(i=>'<i'+(i<=n?' data-on':'')+'></i>').join(''),busy=st.lesson.busy;
 return '<div class="vz-onb-top"><button type="button" class="vz-onb-back" data-onb-back aria-label="이전 질문"'+(n>1&&!busy?'':' hidden')+'>‹</button>'+
  '<div class="vz-onb-dots" role="progressbar" aria-label="레슨 질문 '+n+' / 4, '+esc(LESSON_NAMES[n-1])+'" aria-valuemin="1" aria-valuemax="4" aria-valuenow="'+n+'">'+dots+'</div>'+
  '<button type="button" class="vz-onb-later" data-onb-later'+(busy?' disabled':'')+'>나중에</button></div>'+
  '<div class="vz-onb-body vz-onb-lesson" data-onb-lesson="'+n+'"><p class="vz-onb-kicker">'+esc(kicker)+'</p>'+body+err()+'</div><div class="vz-onb-foot">'+next+'</div>';
}
const lchoice=(attr,on,icon,title,sub)=>'<button type="button" class="vz-onb-choice vz-onb-pick" role="radio" aria-checked="'+on+'" '+attr+'><span class="vz-onb-pick-ico" aria-hidden="true"><i class="ph ph-'+icon+'"></i></span><span class="vz-onb-pick-words"><strong>'+esc(title)+'</strong><span>'+esc(sub)+'</span></span></button>';
function monthOptions(value){
 const [y,m]=today().split('-').map(Number),out=['<option value="">잘 모르겠어요</option>'];
 for(let i=0;i<120;i++){const d=new Date(y,m-1-i,1),k=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');out.push('<option value="'+k+'"'+(k===value?' selected':'')+'>'+d.getFullYear()+'년 '+(d.getMonth()+1)+'월</option>');}
 return out.join('');
}
function lessonStep(){
 const L=st.lesson,P=LP();
 if(st.lq===1)return lframe('처음 설정','<h2 tabindex="-1">레슨 받고 있어요?</h2><p class="vz-onb-lead">레슨에 맞는 메뉴를 보여 드려요. 나중에 설정에서 바꿀 수 있어요.</p>'+
  '<div class="vz-onb-choices" role="radiogroup" aria-label="레슨 받는지">'+lchoice('data-onb-lq-take="1"',L.take===true,'chalkboard-teacher','네, 레슨 받아요','레슨 날짜·선생님 말씀·레슨비를 같이 적어요')+lchoice('data-onb-lq-take="0"',L.take===false,'user','아니요, 혼자 연습해요','레슨 메뉴 없이 시작해요')+'</div>',
  btn('data-onb-lq-next','다음','primary',L.take==null?' disabled':''));
 if(st.lq===2){
  const days=P.DAYS.map((d,i)=>'<option value="'+i+'"'+(String(L.weekday)===String(i)?' selected':'')+'>'+d+'요일</option>').join('');
  return lframe('레슨','<h2 tabindex="-1">레슨은 언제부터 받았어요?</h2><p class="vz-onb-lead">대충이면 돼요. 적지 않아도 돼요.</p>'+
   '<label class="vz-onb-field"><span>시작한 달</span><select class="vz-onb-input" name="lqSince">'+monthOptions(L.since)+'</select></label>'+
   '<label class="vz-onb-field"><span>선생님 이름 <small>(선택)</small></span><input class="vz-onb-input" name="lqTeacher" value="'+esc(L.teacher)+'" maxlength="60" placeholder="예: 김선생님" autocomplete="off"></label>'+
   '<div class="vz-onb-field"><span class="vz-onb-label">다음 레슨 <small>(선택)</small></span><div class="vz-onb-pair"><select class="vz-onb-input" name="lqWeekday" aria-label="요일"><option value="">요일</option>'+days+'</select><input class="vz-onb-input" type="time" name="lqTime" value="'+esc(L.time)+'" aria-label="시간"></div>'+
   '<div class="vz-onb-seg" role="radiogroup" aria-label="반복">'+P.REPEATS.map(([k,w])=>'<button type="button" role="radio" data-onb-lq-every="'+k+'" aria-checked="'+(L.every===k)+'">'+w+'</button>').join('')+'</div></div>'+
   '<p class="vz-onb-muted">선생님 이름은 적어 두기만 해요. 선생님 계정과 이어지지는 않아요.</p>',
   btn('data-onb-lq-next','다음')+btn('data-onb-lq-skip','건너뛰기','quiet'));
 }
 if(st.lq===3)return lframe('레슨비','<h2 tabindex="-1">레슨비도 여기서 기록할래요?</h2><p class="vz-onb-lead">몇 번 남았는지 알려 드리고, 레슨이 끝나면 한 번씩 빼 드려요.</p>'+
  '<div class="vz-onb-choices" role="radiogroup" aria-label="레슨비 기록">'+lchoice('data-onb-lq-fees="1"',L.fees===true,'receipt','네, 기록할래요','남은 횟수 알림 · 다 쓰면 알려 드려요')+lchoice('data-onb-lq-fees="0"',L.fees===false,'x','아니요, 안 할래요','레슨 날짜와 선생님 말씀만 적어요')+'</div>',
  btn('data-onb-lq-next','다음','primary',L.fees==null||L.busy?' disabled':''));
 const once=L.mode==='once',left=P.leftOf(L);
 return lframe('레슨비','<h2 tabindex="-1">지금 레슨비를 알려 주세요</h2><p class="vz-onb-lead">가장 최근에 낸 것 하나만 적으면 돼요.</p>'+
  '<div class="vz-onb-field"><span class="vz-onb-label">내는 방식</span><div class="vz-onb-seg" role="radiogroup" aria-label="내는 방식">'+P.MODES.map(([k,w])=>'<button type="button" role="radio" data-onb-lq-mode="'+k+'" aria-checked="'+(L.mode===k)+'">'+w+'</button>').join('')+'</div></div>'+
  '<div class="vz-onb-pair'+(once?' vz-onb-one':'')+'">'+(once?'':'<label class="vz-onb-unit"><input class="vz-onb-input" name="lqCount" inputmode="numeric" value="'+esc(L.count)+'" placeholder="'+(L.mode==='month'?'한 달에':'몇')+'" aria-label="'+(L.mode==='month'?'한 달에 몇 회':'몇 회')+'"><span>회</span></label>')+
  '<label class="vz-onb-unit"><input class="vz-onb-input" name="lqAmount" inputmode="numeric" value="'+esc(L.amount)+'" placeholder="금액" aria-label="낸 금액"><span>원</span></label></div>'+
  '<label class="vz-onb-field"><span>낸 날 <small>(몰라도 돼요)</small></span><input class="vz-onb-input" type="date" name="lqPaid" value="'+esc(L.paidDate)+'" max="'+today()+'"></label>'+
  '<p class="vz-onb-muted vz-onb-tight">날짜를 모르면 오늘 날짜로 적고 메모를 남겨요.</p>'+
  (once?'':'<label class="vz-onb-field"><span>그 뒤로 레슨 몇 번 했어요?</span><span class="vz-onb-unit"><input class="vz-onb-input" name="lqUsed" inputmode="numeric" value="'+esc(L.used)+'" placeholder="0" aria-label="그 뒤로 한 레슨"><span>번</span></span></label>')+
  '<div class="vz-onb-left" data-onb-lq-left'+(left==null?' hidden':'')+'><span>남은 레슨</span><b>'+(left==null?'':left+'회')+'</b></div>'+
  (L.busy?'<p class="vz-onb-muted" role="status" data-onb-lq-busy>레슨비 정산에 적는 중이에요…</p>':''),
  btn('data-onb-lq-start','시작하기','primary',L.busy?' disabled':'')+btn('data-onb-lq-skip','건너뛰기','quiet',L.busy?' disabled':''));
}
function readLesson(){
 const L=st.lesson,q=n=>layer.querySelector('[name="'+n+'"]');
 if(q('lqSince'))L.since=q('lqSince').value;if(q('lqTeacher'))L.teacher=q('lqTeacher').value;
 if(q('lqWeekday'))L.weekday=q('lqWeekday').value;if(q('lqTime'))L.time=q('lqTime').value;
 if(q('lqCount'))L.count=q('lqCount').value;if(q('lqAmount'))L.amount=q('lqAmount').value;
 if(q('lqPaid'))L.paidDate=q('lqPaid').value;if(q('lqUsed'))L.used=q('lqUsed').value;
}
function lessonInput(){
 readLesson();
 if(st.lq!==4)return;
 const left=LP().leftOf(st.lesson),box=layer.querySelector('[data-onb-lq-left]');
 if(box){box.hidden=left==null;box.querySelector('b').textContent=left==null?'':left+'회';}
}
const lgo=n=>{st.lq=n;st.msg='';paint();};
/** The last tap of a path: the answer and step 2's lesson, written together (tried on a copy first). */
function lessonWrite(fees){
 const P=LP(),L=st.lesson,now=Date.now(),d=new Date(),uid=V.uid();
 const input={weekday:L.weekday===''?null:Number(L.weekday),time:L.time,teacher:L.teacher,every:L.every};
 return write(db=>{
  P.write(db,{lessons:true,fees,since:L.since||''},{now});
  P.addSetupLesson(db,input,{today:today(),nowMin:d.getHours()*60+d.getMinutes(),now,uid,R:window.VzipLessonRepeat});
 });
}
function lessonDone(message){
 if(message)V.toast(message);
 if(st.lonly){close({to:'#/settings'});return;}
 st.lq=0;st.msg='';paint(); // on to 0단계 of 처음 안내
}
async function lessonClick(t,d){
 const L=st.lesson,P=LP();
 if('onbBack' in d){readLesson();return lgo(st.lq===3&&L.take===true?2:Math.max(1,st.lq-1));}
 if('onbLqTake' in d){L.take=d.onbLqTake==='1';paint();return;}
 if('onbLqFees' in d){L.fees=d.onbLqFees==='1';paint();return;}
 if('onbLqEvery' in d){readLesson();L.every=Number(d.onbLqEvery)||0;paint();return;}
 if('onbLqMode' in d){readLesson();L.mode=d.onbLqMode;if(L.mode==='once'){L.count='';L.used='';}paint();return;}
 if('onbLqSkip' in d){
  readLesson();
  if(st.lq===2){L.since='';L.teacher='';L.weekday='';L.time='';return lgo(3);}
  if(st.lq===4){const r=lessonWrite(true);if(r.error)return say(r.error);return lessonDone('레슨비는 나중에 레슨비 정산에서 적어요.');}
 }
 if('onbLqNext' in d){
  readLesson();
  if(st.lq===1){
   if(L.take===false){const r=write(db=>{P.write(db,{lessons:false,fees:false},{now:Date.now()});});if(r.error)return say(r.error);return lessonDone('');}
   return lgo(2);
  }
  if(st.lq===2){
   try{if(L.weekday!=='')P.setupLesson({weekday:Number(L.weekday),time:L.time,teacher:L.teacher,every:L.every},{today:today()});}catch(error){return say(error.message);}
   return lgo(3);
  }
  if(st.lq===3){
   if(L.fees===true)return lgo(4);
   const r=lessonWrite(false);if(r.error)return say(r.error);return lessonDone('');
  }
 }
 if('onbLqStart' in d){
  readLesson();
  let plan;try{plan=P.setupPlan(L,{today:today(),teacher:L.teacher});}catch(error){return say(error.message);}
  if(!V.billingSetup)return say('레슨비 정산을 열 수 없어요. 건너뛰고 나중에 적어 주세요.');
  L.busy=true;paint();
  let res;try{res=await V.billingSetup(plan);}catch(error){res={ok:false,message:error?.message||'레슨비 정산에 적지 못했어요.'};}
  if(!st||st.lesson!==L)return;
  L.busy=false;
  if(!res?.ok){paint();return say(res?.message||'레슨비 정산에 적지 못했어요. 다시 시도하거나 건너뛰어 주세요.');}
  const r=lessonWrite(true);if(r.error){paint();return say(r.error);}
  return lessonDone(res.created?'남은 레슨 '+plan.left+'회로 레슨비 정산에 적었어요.':res.message||'');
 }
}

/* ---------- reading the form (only on a tap) ---------- */
function readStage(){
 const q=n=>layer.querySelector('[name="'+n+'"]'),s=st.stage;
 s.title=q('title')?.value||'';s.date=q('date')?.value||'';s.noDate=!!q('nodate')?.checked;
 s.songs=[...layer.querySelectorAll('[name="song"]')].map(x=>x.value);
}
function readAbout(){
 const a=st.about,q=n=>layer.querySelector('[name="'+n+'"]');
 a.why=q('why')?.value||'';a.teacherName=q('teacher')?.value||'';a.other=q('other')?.value||'';
 const shows=[...layer.querySelectorAll('[name="show"]')],roles=[...layer.querySelectorAll('[name="role"]')];
 a.roles=shows.map((x,i)=>({show:x.value,role:roles[i]?.value||''}));
}
function onInput(e){
 if(!st)return;
 const t=e.target;
 if(st.msg)say('');
 if(st.lq)return lessonInput(t);
 if(st.step===0&&st.sub==='stage'){
  if(t.name==='date'||t.name==='nodate'){readStage();const d=layer.querySelector('[name="date"]');if(d)d.disabled=st.stage.noDate;const b=layer.querySelector('[data-onb-dday]');if(b)b.textContent=ddayText();}
 }
 if(st.step===2&&t.name==='newSong'){st.rec.newSong=t.value;if(t.value.trim())st.rec.songId='';layer.querySelectorAll('[data-onb-song]').forEach(c=>c.setAttribute('aria-checked',String(!t.value.trim()&&c.dataset.onbSong===st.rec.songId)));}
 if(st.step===5&&t.name==='firstSong')st.week.song=t.value;
}
function say(text){if(!st)return;st.msg=text||'';const p=layer?.querySelector('[data-onb-error]');if(p)p.textContent=st.msg;}
function go(step){st.step=step;st.sub='';st.msg='';paint();}
/** Reach a step: written on a tap. */
function reach(step,extra){
 const r=write(db=>{if(extra)O.setFields(db,extra);O.reach(db,step,{again:st.again});});
 if(r.error){say(r.error);return false;}
 go(step);return true;
}

/* ---------- taps ---------- */
function onClick(e){
 if(!st)return;
 const t=e.target.closest('button');if(!t||t.disabled)return;
 const d=t.dataset;
 if('onbLater' in d){if(st.lq&&st.lesson.busy)return;return st.lonly?(dismissed=true,close({to:'#/settings'})):later();}
 if(st.lq)return lessonClick(t,d);
 if('onbBack' in d){if(st.step===0&&st.sub){st.sub='';st.msg='';paint();return;}if(st.step===4&&!O.row(V.db)?.mediaId){go(2);return;}return go(Math.max(0,st.step-1));}
 if('onbGoal' in d){
  const key=d.onbGoal;
  if(key==='hobby'){const r=write(db=>{O.saveHobby(db);O.reach(db,1,{again:st.again});});if(r.error)return say(r.error);return go(1);}
  if(st.stage.kind!==key){st.stage.kind=key;}
  st.sub='stage';st.msg='';paint();return;
 }
 if('onbSongAdd' in d){readStage();st.stage.songs.push('');paint();layer.querySelectorAll('[name="song"]')[st.stage.songs.length-1]?.focus();return;}
 if('onbStageSave' in d){
  readStage();const s=st.stage;
  if(!s.noDate&&!s.date)return say('날짜를 고르거나 ‘날짜는 아직 몰라요’를 눌러 주세요.');
  const input={kind:s.kind,title:s.title,date:s.noDate?'':s.date,songs:s.songs};
  const r=write(db=>{O.saveStage(db,input,{uid:V.uid,owner:owner(),performance:window.VzipArchive?.performance});O.reach(db,1,{again:st.again});});
  if(r.error)return say(r.error);
  st.rec.songId=defaultSong();
  return go(1);
 }
 if('onbNext' in d){
  if(st.step===1)return reach(2);
  if(st.step===3){const pick=st.pick;return reach(4,pick?{first:{exercise:pick.exercise,area:pick.area,title:pick.title,step:pick.step,why:pick.why,date:today()}}:null);}
 }
 if('onbSong' in d){st.rec.songId=d.onbSong;st.rec.newSong='';const i=layer.querySelector('[name="newSong"]');if(i)i.value='';layer.querySelectorAll('[data-onb-song]').forEach(c=>c.setAttribute('aria-checked',String(c===t)));return;}
 if('onbRec' in d||'onbRecRetry' in d)return startRec();
 if('onbRecStop' in d)return stopRec();
 if('onbRecCancel' in d){stopCapture();st.rec.phase='idle';st.msg='';paint();return;}
 if('onbSkipRec' in d)return reach(4);
 if('onbVc' in d)return voiceCheck();
 if('onbAgain' in d){st.ana=null;st.pick=null;st.rec.phase='idle';return go(2);}
 if('onbScore' in d){const id=st.ana?.songId;if(id)V.scoreUploadSheet?.(id,()=>{});return;}
 if('onbRoleAdd' in d){readAbout();st.about.roles.push({show:'',role:''});paint();return;}
 if('onbYear' in d){const k=d.onbYear,s=st.about.keys;if(s.has(k))s.delete(k);else s.add(k);t.setAttribute('aria-pressed',String(s.has(k)));return;}
 if('onbSkip' in d)return reach(5);
 if('onbAbout' in d){
  readAbout();const a=st.about;
  const r=write(db=>{O.saveAbout(db,{why:a.why,dreamRoles:a.roles,teacherName:a.teacherName,year:Number(today().slice(0,4)),goalKeys:[...a.keys],other:a.other});O.reach(db,5,{again:st.again});});
  if(r.error)return say(r.error);return go(5);
 }
 if('onbDays' in d||'onbMinutes' in d){
  if('onbDays' in d)st.week.days=Number(d.onbDays);else st.week.minutes=Number(d.onbMinutes);
  const attr='onbDays' in d?'[data-onb-days]':'[data-onb-minutes]';
  layer.querySelectorAll(attr).forEach(c=>c.setAttribute('aria-checked',String(c===t)));
  const sum=layer.querySelector('[data-onb-week-sum]');if(sum)sum.textContent='이번 주 목표 '+V.minutes(st.week.days*st.week.minutes)+' · '+st.week.days+'일';
  return;
 }
 if('onbWeek' in d){
  const w=st.week,title=(layer.querySelector('[name="firstSong"]')?.value||'').trim();
  const r=write(db=>{
   O.saveWeek(db,{today:today(),days:w.days,minutes:w.minutes});
   if(title){const id=O.songFor(db,title,{uid:V.uid});O.setFields(db,{firstSongId:id});}
   O.reach(db,6,{again:st.again});
  });
  if(r.error)return say(r.error);return go(6);
 }
 if('onbStart' in d){
  const planned=st.planned;
  const r=write(db=>{O.finish(db);});if(r.error)return say(r.error);
  close();
  try{V.dailySet?.go?.(planned);}catch(error){V.toast(error.message||'오늘의 연습을 시작하지 못했어요.','error');V.nav('#/home');}
  return;
 }
 if('onbHome' in d||'onbTutorial' in d){
  const r=write(db=>{O.finish(db);});if(r.error)return say(r.error);
  close({home:true});
  if('onbTutorial' in d)setTimeout(()=>tutorial()?.open?.(),0);
  return;
 }
}

/* ---------- 2단계: recording ---------- */
const audioSession=type=>{try{if(navigator.audioSession)navigator.audioSession.type=type;}catch{}};
function stopCapture(){
 const r=st?.rec;if(!r)return;
 clearInterval(r.timer);r.timer=0;
 if(r.capture){const c=r.capture;r.capture=null;try{c.cancel();}catch{}}
 audioSession('auto');V.setGuard(null);
}
async function startRec(){
 const r=st.rec;if(r.phase==='rec'||r.phase==='saving'||r.starting)return;
 r.starting=true;st.msg='';
 const typed=(layer.querySelector('[name="newSong"]')?.value||'').trim();r.newSong=typed;
 audioSession('play-and-record');
 try{
  const capture=await M().capture({onLevel:v=>{r.level=v;const el=layer?.querySelector('[data-onb-level]');if(el)el.style.width=Math.round(Math.min(1,v*1.6)*100)+'%';}});
  if(!st||st.rec!==r||st.step!==2){capture.cancel();audioSession('auto');return;}
  r.capture=capture;r.phase='rec';r.secs=0;r.level=0;paint();
  capture.start();
  V.setGuard(()=>r.capture?'녹음 중이에요. 나가면 이번 녹음은 저장되지 않아요. 나갈까요?':'');
  r.timer=setInterval(()=>tick(r),100);
 }catch(error){
  audioSession('auto');
  if(!st)return;
  if(error?.code==='denied'||/권한/.test(String(error?.message||''))){r.phase='denied';st.msg='';paint();return;}
  r.phase='idle';paint();say(error?.message||'마이크를 열지 못했어요.');
 }finally{r.starting=false;}
}
function tick(r){
 if(!st||st.rec!==r||!r.capture)return;
 r.secs=r.capture.seconds?.()||0;
 const left=Math.max(0,Math.ceil(recordSeconds()-r.secs)),el=layer?.querySelector('[data-onb-left]');if(el)el.textContent=String(left);
 const stop=layer?.querySelector('[data-onb-rec-stop]');if(stop&&r.secs>=3)stop.disabled=false;
 if(r.secs>=recordSeconds())stopRec();
}
async function stopRec(){
 const r=st?.rec;if(!r?.capture)return;
 const capture=r.capture;r.capture=null;clearInterval(r.timer);r.timer=0;V.setGuard(null);audioSession('auto');
 r.phase='saving';paint();
 let res;
 try{res=await capture.stop();}catch(error){if(st?.rec===r){r.phase='idle';paint();say(error?.message||'녹음을 마무리하지 못했어요.');}return;}
 if(!st||st.rec!==r)return;
 // The song: a chip, or a typed title (made now, the person tapped 녹음 시작 with it).
 let songId=r.songId&&V.song(r.songId)?r.songId:'';
 if(!songId&&r.newSong){const w=write(db=>O.songFor(db,r.newSong,{uid:V.uid}));if(w.error){r.phase='idle';paint();return say(w.error);}songId=w.out||'';}
 const song=songId?V.song(songId):null,id=V.uid(),d=new Date();
 const item={id,...(window.VzipAccountScope&&res.accountOwner?{accountOwner:res.accountOwner}:{}),
  name:(song?song.title:'첫 녹음')+' '+(d.getMonth()+1)+'.'+d.getDate()+' '+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'),
  created:Date.now(),recordedDate:today(),dateSource:'recorded',type:res.type,source:'practice',origin:'onboarding',
  songId:song?songId:'',song:song?(V.songLabel?.(song)||song.title):'',blob:res.blob,durationSeconds:res.durationSeconds,waveform:res.waveform};
 try{await M().saveBlob(item);res.releaseProtection?.();}
 catch(error){if(st?.rec===r){r.phase='idle';paint();say(error?.message||'녹음을 저장하지 못했어요.');}return;}
 if(!st||st.rec!==r)return;
 r.phase='idle';
 const w=write(db=>{O.setFields(db,{mediaId:id,mediaFrom:'record'});O.reach(db,3,{again:st.again});});
 if(w.error)say(w.error);
 st.step=3;st.msg='';st.ana={phase:'run',progress:0,stage:'',songId:song?songId:''};paint();
 analyse({...item,local:true},'song');
}
async function analyse(item,source){
 const a=st.ana;
 const onProgress=p=>{if(st?.ana!==a)return;a.progress=Math.max(0,Math.min(1,Number(p)||0));const el=layer?.querySelector('[data-onb-progress]');if(el){el.style.width=Math.round(a.progress*100)+'%';el.parentElement.setAttribute('aria-valuenow',String(Math.round(a.progress*100)));}};
 const onStage=t=>{if(st?.ana!==a)return;a.stage=String(t||'');const el=layer?.querySelector('.vz-onb-lead[role="status"]');if(el)el.textContent=a.stage;};
 let summary=null,error='';
 try{const res=await V.analyzeRecording(item,{save:true,onProgress,onStage});summary=res?.summary||null;}
 catch(e){error=e?.message||'분석하지 못했어요';}
 if(st?.ana!==a)return;
 done(a,summary,source,error);
}
function done(a,summary,source,error){
 a.phase='done';a.m=O.measure(summary,{source,error});
 st.pick=a.m.measured?O.firstPick(summary,levelsEnv()):O.firstPick(null,levelsEnv());
 paint();
}
function levelsEnv(){
 let focus=null;try{focus=window.VzipDailySet?.focusOf?.(V.db,today())||null;}catch{}
 return {focus,next:area=>{
  let areas=[];try{areas=V.levels?.areas?.()||[];}catch{}
  const x=areas.find(a=>a.id===area),step=x?.next?.step||(x?.step?x.step+1:1);
  const ex=window.VzipLevels?.exerciseFor?.(area,step)||'';
  return ex?{step,title:x?.title||'',exercise:ex}:null;
 }};
}
/** Resumed at 3단계: the saved recording's analysis (or the recording read again). */
async function resumeAnalysis(){
 const r=O.row(V.db),id=r?.mediaId;
 st.ana={phase:'run',progress:0,stage:'',songId:''};paint();
 const a=st.ana;
 let list=[];try{list=await M().list();}catch{list=mediaNow();}
 if(st?.ana!==a)return;
 const item=list.find(m=>m&&m.id===id),source=r?.mediaFrom==='voice-check'?'voice-check':'song';
 a.songId=item?.songId&&V.song(item.songId)?item.songId:'';
 if(!item)return done(a,null,source,'녹음을 찾지 못했어요');
 if(item.analysis?.metrics)return done(a,item.analysis,source,'');
 analyse(item,source);
}

/* ---------- 2단계 › ‘아~’ 길게 (보이스 체크) ---------- */
function voiceCheck(){
 if(!V.voiceCheck?.open){say('보이스 체크를 열 수 없어요.');return;}
 const from=location.hash||'#/home';
 st.away=true;hideLayer();
 V.voiceCheck.open({
  onDone:res=>{
   if(!st)return;st.away=false;
   const w=write(db=>{O.setFields(db,{mediaId:res?.mediaId||'',mediaFrom:'voice-check'});O.reach(db,3,{again:st.again});});
   if(w.error)st.msg=w.error;
   V.nav(from.startsWith('#/onboarding')?from:'#/home');
   showLayer();
   st.step=3;st.ana={phase:'run',progress:0,stage:'',songId:''};paint();
   const a=st.ana,item=mediaNow().find(m=>m&&m.id===res?.mediaId);
   if(item?.analysis?.metrics)return done(a,item.analysis,'voice-check','');
   // The check's own numbers when the saved summary is not in hand yet (흔들림 = 지속음, 음정 = 음계).
   const x=res?.metrics;
   done(a,x?{metrics:{voicedSeconds:x.voicedPct>=40?30:0,intonation:{meanAbsCents:x.scaleCents},stability:{wobbleCents:x.sustainWobble}}}:null,'voice-check',x?'':'보이스 체크를 읽지 못했어요');
  },
  onCancel:()=>{
   setTimeout(()=>{
    if(!st)return;st.away=false;
    if(['home','onboarding'].includes(routeName())){showLayer();st.rec.phase='idle';paint();}else close();
   },0);
  }
 });
}

/* ---------- opening by itself ---------- */
async function check(){
 if(!enabled()||st||dismissed||checking)return;
 if(routeName()!=='home'||document.querySelector('.sheet-back'))return;
 const checked=!!window.vzipCloudSynced?.()||window.vzipCloudEmpty?.()!=null;
 if(!checked)return;
 // Cheap first: an account with records never gets as far as the recording list.
 if(!O.shouldOpen({db:V.db,media:mediaNow(),mediaOk:true,checked:true}))return;
 checking=true;
 let media=null;
 try{media=await M().list();}catch{media=null;}
 finally{checking=false;}
 if(!media||M().cloudError?.())return;
 if(st||dismissed||routeName()!=='home'||document.querySelector('.sheet-back'))return;
 const s=O.shouldOpen({db:V.db,media,mediaOk:true,checked:true});
 if(!s)return;
 // 레슨 받아요? (app/lesson-profile-model.js): only for an account with no answer, no lessons and an empty (not failed)
 // billing read, and only from the start. The read writes nothing.
 let lesson=false;
 if(s.step===0&&!O.row(V.db)?.step&&lessonSetupOn()){checking=true;try{lesson=!!(await V.lessonProfile.load())?.ask;}catch{lesson=false;}finally{checking=false;}}
 if(st||dismissed||routeName()!=='home'||document.querySelector('.sheet-back'))return;
 open({step:s.step,lesson});
}
const soon=()=>setTimeout(check,0);
window.addEventListener('hashchange',()=>{
 if(st&&!st.away&&!['home','onboarding'].includes(routeName()))close();
 soon();
});
for(const ev of ['vzip:cloud-checked','vzip:cloud-synced','vzip:data-changed','vzip:v6-media'])window.addEventListener(ev,soon);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&st&&layer&&!layer.hidden&&!document.querySelector('.sheet-back,[data-spotlight]')&&st.rec.phase!=='rec'&&st.rec.phase!=='saving'){e.preventDefault();later();}});

V.route('onboarding',{title:'처음 안내',tab:'home',noSettings:true,noAutoRefresh:true,
 render:()=>'<div class="vz-onb-route" data-onb-route></div>',
 mount(main,r){
  if(!enabled()){V.nav('#/home');return;}
  if(st){showLayer();return;}
  if(r.query.get('lesson')==='1'&&lessonSetupOn()){open({lessonOnly:true});return;}
  const again=r.query.get('again')==='1',row=O.row(V.db);
  open({again,step:again?0:(Number.isInteger(row?.step)&&!row?.doneAt?row.step:0)});
 }});

/* ---------- 오늘 › 처음 일주일 ---------- */
const FW_CSS=`
.vz-fw{margin:0 0 14px;padding:14px 14px 10px;border-radius:20px;background:#fff;border:1px solid #ECE4FB;box-shadow:0 6px 18px rgba(91,31,194,.06);font-family:inherit;color:#1e1b2e}
.vz-fw-head{display:flex;align-items:center;gap:8px;margin:0 0 6px}
.vz-fw-head h2{margin:0;font-size:16px;font-weight:800;letter-spacing:-.02em}
.vz-fw-head small{color:#6B6680;font-size:13px;font-weight:600}
.vz-fw-x{margin-left:auto;width:36px;height:36px;border:0;border-radius:50%;background:none;color:#6B6680;font-size:18px;cursor:pointer}
.vz-fw-bar{height:6px;border-radius:99px;background:#F1EBFD;overflow:hidden;margin:0 0 6px}.vz-fw-bar i{display:block;height:100%;background:#7A32F5;border-radius:inherit}
.vz-fw ol{list-style:none;margin:0;padding:0}
.vz-fw li{display:flex;align-items:center;gap:4px;border-top:1px solid #F3EFFA}
.vz-fw li:first-child{border-top:0}
.vz-fw-go{flex:1;display:flex;align-items:center;gap:10px;min-height:44px;padding:6px 0;border:0;background:none;text-align:left;font:inherit;font-size:14px;font-weight:600;color:inherit;cursor:pointer}
.vz-fw-go span{width:22px;height:22px;flex:none;display:grid;place-items:center;border-radius:50%;border:2px solid #D8CCF5;color:#fff;font-size:12px;font-weight:900}
.vz-fw li[data-done] .vz-fw-go span{background:#7A32F5;border-color:#7A32F5}
.vz-fw li[data-done] .vz-fw-go{color:#8A8599;text-decoration:line-through;text-decoration-color:#C9C2D8}
.vz-fw-help{flex:none;min-height:32px;padding:0 10px;border:1px solid #E4DAF8;border-radius:99px;background:#FAF7FF;color:#5B1FC2;font:inherit;font-size:12px;font-weight:700;cursor:pointer}
.vz-fw button:focus-visible{outline:2px solid #7A32F5;outline-offset:2px}
`;
/** Where each item goes, and the one thing lit there (VZ.spotlight). */
function guide(item){
 const songs=songsNow(),media=O.liveMedia(V.db,mediaNow());
 const bySong=new Map();for(const m of media)if(m.songId&&!m.voiceCheck)bySong.set(m.songId,(bySong.get(m.songId)||0)+1);
 const most=[...bySong].sort((a,b)=>b[1]-a[1]).map(x=>x[0]).find(id=>V.song(id))||songs[0]?.id||'';
 const unscored=songs.find(s=>!(s.scores||[]).some(x=>x&&!x.deleted))?.id||songs[0]?.id||'';
 const lesson=live('lessons').sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')))[0];
 const homeRoot=()=>document.querySelector('[data-approved-home-host] > *');
 const song=id=>'#/record?song='+encodeURIComponent(id);
 switch(item.key){
  case 'record':return {hash:songs[0]?song(songs[0].id):'#/record',target:'.rec-main[data-main]',text:'여기를 눌러 녹음을 시작해요'};
  case 'set':return {hash:'#/home',target:'[data-set-go]',root:homeRoot,text:'여기를 눌러 오늘의 연습을 시작해요'};
  case 'again':return most?{hash:song(most),target:'.rec-main[data-main]',text:'같은 곡을 한 번 더 불러요. 처음과 비교할 수 있어요'}:{hash:'#/songs',target:'[data-add-song]',text:'먼저 부를 곡을 넣어요'};
  case 'score':return unscored?{hash:'#/song/'+encodeURIComponent(unscored),target:'[data-tab="scores"]',text:'악보 탭에서 PDF를 올려요'}:{hash:'#/songs',target:'[data-add-song]',text:'먼저 곡을 넣고 악보를 올려요'};
  case 'journal':return {hash:'#/journal/'+today(),target:'textarea[name="memo"]',text:'오늘 한 줄을 적어요'};
  case 'review':return {hash:'#/growth-report/week',target:null,text:'한 주 동안 한 연습이 여기에 모여요'};
  case 'lesson':return lesson?{hash:'#/lesson/'+encodeURIComponent(lesson.id),target:'[data-ld-add]',text:'레슨에서 들은 디렉션을 하나씩 적어요'}:{hash:'#/lessons',target:null,text:'레슨을 적은 뒤 디렉션을 정리해요'};
  case 'stage-take':return {hash:song(item.songId||most),target:'.rec-main[data-main]',text:'준비곡을 처음부터 끝까지 불러요'};
  case 'stage-score':return {hash:'#/song/'+encodeURIComponent(item.songId||unscored),target:'[data-tab="scores"]',text:'악보 탭에서 준비곡 악보를 올려요'};
 }
 return null;
}
function weekModel(){
 if(!enabled())return null;
 let journalToday=false;try{journalToday=!!window.VzipJournal?.get?.(V.db,today());}catch{}
 try{return O.firstWeek(V.db,{now:Date.now(),media:mediaNow(),journalToday});}catch(error){console.error(error);return null;}
}
function attachHome(host){
 const shadow=host?.shadowRoot;
 if(!enabled()||!shadow||shadow.querySelector('[data-first-week]'))return null;
 let el=null;
 const place=()=>{
  const anchor=shadow.querySelector('[data-home-quick]')||shadow.querySelector('.vz-col-main');
  if(!anchor)return false;
  el=document.createElement('section');el.className='vz-fw';el.dataset.firstWeek='';el.setAttribute('aria-labelledby','vz-fw-title');
  el.addEventListener('click',tap);anchor.before(el);return true;
 };
 const update=()=>{
  if(!host.isConnected){stop();return;}
  const w=weekModel();
  // Nothing to show: nothing is in the home at all (an account without the card looks exactly as before).
  if(!w){if(el){el.remove();el=null;}return;}
  if(!el&&!place())return;
  const t=tutorial(),pct=Math.round(w.done/w.total*100);
  el.innerHTML='<style>'+FW_CSS+'</style><div class="vz-fw-head"><h2 id="vz-fw-title">처음 일주일</h2><small data-fw-count>'+w.done+'/'+w.total+' · '+w.daysLeft+'일 남았어요</small>'+
   '<button type="button" class="vz-fw-x" data-fw-close aria-label="처음 일주일 닫기">✕</button></div>'+
   '<div class="vz-fw-bar" role="progressbar" aria-label="처음 일주일 '+w.done+'개 완료, 모두 '+w.total+'개" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+pct+'"><i style="width:'+pct+'%"></i></div>'+
   '<ol>'+w.items.map(x=>'<li data-fw-item="'+esc(x.key)+'"'+(x.done?' data-done':'')+'><button type="button" class="vz-fw-go" data-fw-go="'+esc(x.key)+'" aria-label="'+esc(x.title+(x.done?', 했어요':', 아직'))+'"><span aria-hidden="true">'+(x.done?'✓':'')+'</span>'+esc(x.title)+'</button>'+
    (t&&x.chapter?'<button type="button" class="vz-fw-help" data-fw-help="'+x.chapter+'" aria-label="앱 사용법 '+x.chapter+'장 보기">사용법</button>':'')+'</li>').join('')+'</ol>';
 };
 const tap=e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.fwClose!=null){const r=write(db=>{O.closeWeek(db);});if(r.error)V.toast(r.error,'error');else update();return;}
  if(b.dataset.fwHelp){tutorial()?.open?.(Number(b.dataset.fwHelp));return;}
  const key=b.dataset.fwGo;if(!key)return;
  const item=weekModel()?.items.find(x=>x.key===key)||{key};
  if(key==='review'){const r=write(db=>{O.markReview(db);});if(r.error)V.toast(r.error,'error');}
  const g=guide(item);if(!g)return;
  const lit=()=>V.spotlight?.show({target:g.target||'[data-vz-no-target]',root:typeof g.root==='function'?g.root():g.root||null,text:g.text});
  if(location.hash===g.hash||(g.hash==='#/home'&&routeName()==='home'))setTimeout(lit,0);
  else{V.nav(g.hash);setTimeout(lit,60);}
 };
 const changed=()=>update();
 const stop=()=>{window.removeEventListener('vzip:data-changed',changed);window.removeEventListener('vzip:v6-media',changed);};
 window.addEventListener('vzip:data-changed',changed);window.addEventListener('vzip:v6-media',changed);
 update();
 return {update,get el(){return el;}};
}

/* ---------- 탭 첫 방문 한 줄 (B4) ---------- */
const TIPS={songs:'녹음은 여기 다 모여요. 곡을 누르면 그 곡 녹음만 보여요.',library:'녹음은 여기 다 모여요. 곡을 누르면 그 곡 녹음만 보여요.',calendar:'날짜를 누르면 그날 한 게 보여요.','vocal-growth':'같은 곡을 몇 번 녹음하면 달라진 게 여기에 보여요.'};
const TIP_KEY={songs:'songs',library:'songs',calendar:'calendar','vocal-growth':'growth'};
function tip(){
 const view=document.getElementById('view'),name=routeName(),key=TIP_KEY[name];
 if(!view||!key||!enabled())return;
 if(view.querySelector(':scope > [data-onb-tip]'))return;
 if(!newAccount()||!O.tipOpen(V.db,key))return;
 const el=document.createElement('div');el.className='vz-onb-tip';el.dataset.onbTip=key;el.setAttribute('role','note');
 el.innerHTML='<span>'+esc(TIPS[name])+'</span><button type="button" data-onb-tip-close aria-label="안내 닫기">✕</button>';
 el.querySelector('button').addEventListener('click',()=>{const r=write(db=>{O.closeTip(db,key);});if(r.error){V.toast(r.error,'error');return;}el.remove();});
 view.prepend(el);
}
function watchView(){
 const view=document.getElementById('view');if(!view)return false;
 new MutationObserver(()=>tip()).observe(view,{childList:true});
 tip();return true;
}
if(!watchView())document.addEventListener('DOMContentLoaded',watchView,{once:true});

V.onboarding={open,close,attachHome,newAccount,fewRecordings,check,get isOpen(){return !!st;}};
V.newAccount=newAccount;V.fewRecordings=fewRecordings;
setTimeout(check,0);
})();
