(()=>{
'use strict';const V=window.VZ,M=window.VzipPracticeReview;if(!V||!M)return;const esc=V.esc;
V.route('practice-review',{title:'다음 연습 · AI 추천',back:true,tab:'keep',noAutoRefresh:true,
 render:()=>'<section class="card" data-review><h2>기록으로 다음 연습 정하기</h2><p data-summary></p><p class="small muted">작성한 기록과 측정값을 AI 서버에 보내 추천 초안을 만들어요. 보내기 전에 무엇을 보내는지 먼저 보여 드려요. 녹음을 청취하지 않으며 수치만으로 소리나 실력 향상을 단정하지 않아요.</p><button class="btn secondary" data-generate>기록으로 AI 추천받기</button><p role="status" data-status></p><div data-proposal></div></section>',
 async mount(host,r){
  const box=host.querySelector('[data-review]'),status=box.querySelector('[data-status]'),out=box.querySelector('[data-proposal]'),button=box.querySelector('[data-generate]');
  const todayMode=r.query.get('mode')==='today',songId=r.query.get('song')||'';
  const media=await V.media.list().catch(()=>V.media.cached());if(!box.isConnected)return;
  const req=request({todayMode,songId,media}),{today,start,evidence,id,save}=req;
  box.querySelector('[data-summary]').textContent=(songId?evidence.song+' · 이전/최근 녹음 '+evidence.pair.length+'개':'이번 주 '+start+' ~ '+today)+' · 실제 연습 '+evidence.actualMinutes+'분 · 끝낸 목표 '+evidence.goals.filter(g=>g.completed).length+'개';
  if(todayMode){box.querySelector('h2').textContent='오늘 할 일 1~3개';box.querySelector('[data-summary]').textContent+=' · 진행 중 디렉션 '+evidence.homework.length+'개 · 다가오는 공연 '+evidence.performances.length+'개';}
  let draft=V.db.practicePlans.find(p=>p.id===id)?.proposal||null;
  function paint(){if(!draft)return;if(evidence.caution){draft={...draft,...M.proposal({note:draft.note},evidence),days:Math.min(3,draft.days||1)};}out.innerHTML='<p>'+esc(draft.reason)+'</p><form data-plan><label class="field"><span>다음에 할 일</span><input name="action" maxlength="300" '+(evidence.caution?'readonly':'')+' required value="'+esc(draft.action)+'"></label><label class="field"><span>구간</span><input name="section" maxlength="100" required placeholder="예: 후렴 첫 두 줄" value="'+esc(draft.section==='직접 정할 한 구절'?'':draft.section)+'"></label><div class="two"><label class="field"><span>며칠 동안</span><input name="days" type="number" min="1" max="30" required value="'+draft.days+'"></label><label class="field"><span>하루 몇 분</span><input name="minutes" type="number" min="1" max="'+(evidence.caution?5:60)+'" required value="'+draft.minutes+'"></label></div><button class="btn" type="submit">오늘 목표에 담기</button> <button class="btn secondary" type="button" data-skip>이번 추천 건너뛰기</button></form>';
   if(todayMode){const rows=M.todayItems(evidence,draft).filter(x=>x.kind==='homework');const homework=document.createElement('div');homework.innerHTML=rows.map((x,i)=>'<div class="card"><strong>'+esc(x.action)+'</strong><p>'+esc(x.reason)+' → 원문대로 확인 · 약 '+x.minutes+'분</p><button class="btn secondary" type="button" data-homework-pick="'+i+'">이 디렉션을 오늘 목표에 담기</button></div>').join('');out.prepend(homework);homework.querySelectorAll('[data-homework-pick]').forEach(b=>b.onclick=()=>{const item=rows[Number(b.dataset.homeworkPick)];if(V.change(db=>{const task=db.assignments.find(t=>t.id===item.assignmentId);if(!task||task.status==='done'||(db.deleted?.assignments||[]).includes(task.id))throw Error('디렉션이 변경됐어요. 다시 열어주세요.');db.dailyGoals||=[];if(!db.dailyGoals.some(g=>g.date===today&&g.source==='homework'&&g.sourceId===task.id))db.dailyGoals.push({id:V.uid(),date:today,title:task.title,songId:task.songId||'',source:'homework',sourceId:task.id,completed:false,created:Date.now()});},{silent:true})){status.textContent='디렉션 원문을 그대로 오늘 목표에 담았어요.';b.disabled=true;}});}
   out.querySelector('form').onsubmit=e=>{e.preventDefault();const f=e.target;if(!f.reportValidity())return;const p={...draft,action:f.elements.action.value.trim(),section:f.elements.section.value.trim(),days:Number(f.elements.days.value),minutes:Number(f.elements.minutes.value)};if(evidence.caution&&/노래|발성|고음|반복/.test(p.action)&&!/쉬고|쉬기|멈추/.test(p.action)){status.textContent='불편함을 남긴 주에는 소리 없는 회고 목표로 정해주세요.';return;}
    if(V.change(db=>{db.dailyGoals||=[];const existing=db.dailyGoals.find(g=>g.sourceId===id&&g.date===today);const goal={title:(evidence.song?evidence.song+' · ':'')+p.section+' · '+p.action+' · '+p.minutes+'분씩 '+p.days+'일',songId,source:'recommendation',sourceId:id,recommendation:p};if(existing)Object.assign(existing,goal);else db.dailyGoals.push({id:V.uid(),date:today,...goal,completed:false,created:Date.now()});save(db,p,'accepted');},{silent:true})){draft=p;status.textContent='오늘 목표에 담았어요. 이후 날짜의 목표는 자동 생성하지 않아요.';}};
   out.querySelector('[data-skip]').onclick=()=>{if(V.db.dailyGoals.some(g=>g.sourceId===id&&g.date===today)){status.textContent='이미 오늘 목표에 담은 추천이에요. 목표 화면에서 확인해 주세요.';return;}if(V.change(db=>save(db,draft,'skipped'),{silent:true}))status.textContent='건너뛴 추천으로 기록했어요. 다음 돌아보기에 반영해요.';};
  }
  paint();
  // Asked first, like every other AI send (2026-12-11): what goes out, then 보내기. 취소 sends nothing.
  button.onclick=async()=>{
   if(!window.vzipCloudCoach){status.textContent='지금은 AI 추천을 받을 수 없어요.';return;}
   const what=(songId?'이 곡 제목, 이전·최근 녹음의 날짜·측정값·내가 적은 평가, ':'')+'이번 주 연습 기록(연습 시간·메모·오늘의 목표), 진행 중인 디렉션, 다가오는 공연';
   const ok=await V.confirm('기록으로 AI 추천받기',what+'을 AI 서버에 보내 '+(todayMode?'오늘 할 연습':'다음 연습')+' 초안을 하나 만들어요.\n녹음 파일은 보내지 않아요. 녹음을 청취하지 않으며 수치만으로 소리나 실력 향상을 단정하지 않아요.\n받은 초안은 담기 전에 고칠 수 있어요.',{ok:'보내기'});
   if(!ok||!box.isConnected)return;
   button.disabled=true;status.textContent='기록을 정리하고 있어요…';try{const next=await req.ask();if(!box.isConnected)return;draft=next;if(V.change(db=>save(db,draft,'draft'),{silent:true})){paint();status.textContent='초안이에요. 구간·기간·시간을 확인한 뒤 오늘 목표에 담아 주세요.';}}catch(e){if(box.isConnected)status.textContent=e.message||'추천을 가져오지 못했어요.';}finally{button.disabled=false;}};
 }
});
/** One AI 추천 request: the evidence (text records only), where its draft is kept (practicePlans 'ai-review') and ask(),
 * the one call that sends. Used here (기록으로 AI 추천받기) and by 다음 연습's "AI에게 하나 더 받기" (app/next-practice.js),
 * which asks first. Building it sends nothing. */
function request({todayMode=false,songId='',media=[]}={}){
 const today=V.today(),start=window.VzipStudentHomeModel.build(V.db,{today}).week.start;
 const evidence=M.context(V.db,{today,start,songId,media,entries:V.timeEntries(media)});
 const id='ai-review:'+(todayMode?today:start)+':'+(todayMode?'today':songId||'week');
 const save=(db,p,state)=>{db.practicePlans||=[];const entry={id,period:'ai-review',date:today,songId,proposal:p,status:state,updatedAt:Date.now()};const old=db.practicePlans.find(x=>x.id===id);if(old)Object.assign(old,entry);else db.practicePlans.push(entry);};
 const ask=async()=>{const result=await window.vzipCloudCoach({mode:'text',task:todayMode?'선생님 디렉션과 최근 연습 및 다가오는 공연을 함께 고려해 오늘 할 추가 연습 한 가지 제안. 디렉션 원문 변경 금지':songId?'같은 곡의 이전·최근 기록 비교 후 다음 한 구절 제안':'주간 돌아보기 후 다음 주 목표 초안',summary:'기록 기반 추천. 수치만으로 청취 특징이나 숙련을 추측하지 말 것. 완료하지 않은 목표는 건너뛴 추천과 다름.',answers:[JSON.stringify(evidence).slice(0,10000)],comfort:evidence.caution?'불편해':'',memo:evidence.caution?'목 불편함 보고가 있어 소리 없는 회고만 추천':'',song:evidence.song});
  const draft=M.proposal(result,evidence);if(todayMode)draft.days=1;return draft;};
 return {today,start,evidence,id,save,ask};
}
V.practiceReviewRequest=request;
})();
