/* 지난 녹음 묶기 (#/past-link, owner 2026-11-30: "지난 녹음이 연습 기록에 안 묶인 게 너무 많아"). The takes of earlier
 * days that no record holds, each with the one record of its day and song it would join (app/past-link-model.js), by
 * month → day → song. Every group is ticked; one 묶기 asks once ("녹음은 그대로고 연결만 생겨요. 연습 시간은 바뀌지
 * 않아요."), checks again on the data as it is now, and links them in one VZ.change with the existing links (a goal's
 * 수행 기록 via R.linkRecording, or a practice row's mediaIds). 되돌리기 (this session) takes exactly those links out.
 * Reached from 녹음 정리 (app/library-tidy.js) and from a past day in 기록 (app/views-lessons.js). */
(()=>{
'use strict';
const V=window.VZ,M=V?.media,P=window.VzipPastLink;
if(!V||!M||!P)return;
const esc=V.esc;
const DOW='일월화수목금토';
const dayShort=date=>{const d=V.parseYmd(date);return d?(d.getMonth()+1)+'월 '+d.getDate()+'일':date;};
const dayLong=date=>{const d=V.parseYmd(date);return d?(d.getMonth()+1)+'월 '+d.getDate()+'일 '+DOW[d.getDay()]+'요일':date;};
const monthLabel=month=>{const [y,m]=month.split('-').map(Number);return y+'년 '+m+'월';};
const clock=s=>{s=Math.round(Number(s)||0);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};
let last=null,busy=false; // the last batch linked in this session (for 되돌리기)

/** The recordings as the model reads them. */
function items(list){
  const eligible=V.recordingTime?.eligible||(()=>false);
  return (Array.isArray(list)?list:[]).filter(m=>m&&m.id!=null).map(m=>{
    let lesson=m.source==='lesson',performance=false;
    try{lesson=M.occasion(m)==='lesson'||M.recordingCategory(m)==='lesson';performance=!!M.isPerformance?.(m);}catch{}
    return {id:String(m.id),songId:m.songId?String(m.songId):'',date:M.dateOf(m),seconds:Number(m.durationSeconds)||0,created:Number(m.created)||0,
      name:M.label(m),lesson,performance,timeEligible:!!eligible(m)};
  });
}
const plan=(list,only)=>P.plan(V.db,items(list),{today:V.today(),only});
// The ways in ask on every draw (기록 asks for each day picked): one proposal per list, day and data version.
let version=0,memo=null;
window.addEventListener('vzip:data-changed',()=>{version++;});
const proposal=list=>{
  const today=V.today();
  if(memo&&memo.list===list&&memo.version===version&&memo.today===today&&memo.db===V.db)return memo.p;
  const p=plan(list);memo={list,version,today,db:V.db,p};return p;
};
/** For the ways in (녹음 정리, 기록): how many past takes can be linked now (on one day when asked). */
V.pastLink={
  plan,
  count(list){try{return proposal(list).ready.length;}catch(error){console.error(error);return 0;}},
  countOn(list,date){try{return proposal(list).ready.filter(t=>t.date===date).length;}catch(error){console.error(error);return 0;}}
};

const targetText=g=>g.target.kind==='goal'?dayShort(g.date)+" '"+g.target.title+"' 목표에":dayShort(g.date)+' 연습 기록에';

V.route('past-link',{title:'지난 녹음 묶기',back:true,tab:'keep',noAutoRefresh:true,
  render(){return '<div class="plk" data-plink data-no-media-select>'+(V.loadingRows?.(4)||'<p class="muted">불러오는 중…</p>')+'</div>';},
  async mount(main,r){await draw(main.querySelector('[data-plink]'),{focus:r?.query?.get('day')||''});}
});

async function draw(host,{focus='',note=''}={}){
  if(!host)return;
  let list;
  try{list=await M.list();}catch(error){
    if(!host.isConnected)return;
    host.innerHTML=V.errorBox?.('녹음 목록을 불러오지 못했어요.','data-plink-retry')||'';
    host.querySelector('[data-plink-retry]')?.addEventListener('click',()=>draw(host,{focus}));return;
  }
  if(!host.isConnected)return;
  const p=plan(list),months=P.groups(p.ready),byId=new Map(list.map(m=>[String(m.id),m]));
  const none=p.skipped.filter(t=>t.reason==='none').length,time=p.skipped.filter(t=>t.reason==='time').length;
  const days=new Set(p.ready.map(t=>t.date)).size,shown=[];
  const result=last?'<div class="plk-result" data-plink-result role="status"><i class="ph ph-check-circle" aria-hidden="true"></i><span>'+esc(last.text)+'</span><button type="button" class="plk-undo" data-plink-undo>되돌리기</button></div>':
    note?'<div class="plk-result" data-plink-result role="status"><span>'+esc(note)+'</span></div>':'';
  const side=[];
  if(none)side.push('<li class="plk-side" data-plink-none><span class="plk-side-main"><b>묶을 기록이 없어요 '+none+'개</b><small>그날 그 곡의 목표·연습 기록이 없어요. 새 기록은 만들지 않아요.</small></span></li>');
  if(time)side.push('<li class="plk-side" data-plink-time><span class="plk-side-main"><b>연습 시간이 바뀌어서 그대로 둔 녹음 '+time+'개</b><small>묶으면 그날 연습 시간이 달라지는 녹음이에요.</small></span></li>');
  if(p.counts.songless)side.push('<li><a class="plk-side" href="#/song-suggest" data-plink-songless><span class="plk-side-main"><b>곡이 정해지지 않은 녹음 '+p.counts.songless+'개</b><small>곡 확인에서 곡을 정하면 묶을 수 있어요</small></span><i class="ph ph-caret-right" aria-hidden="true"></i></a></li>');
  const take=t=>{const m=byId.get(t.id);if(m){shown.push(m);return V.mediaMini(m);}return '<div class="plk-take-plain">'+esc(t.name||'녹음')+(t.seconds?' · '+clock(t.seconds):'')+'</div>';};
  const group=g=>{
    const title=V.songTitle(g.songId)||'곡';
    return '<div class="plk-group" data-plink-group="'+esc(g.key)+'"><label class="plk-pick"><input type="checkbox" checked data-plink-key="'+esc(g.key)+'" aria-label="'+esc(title+' 녹음 '+g.takes.length+'개를 '+targetText(g)+' 묶기')+'">'+
      '<span class="plk-pick-text"><span class="plk-song">'+esc(title)+'</span><span class="plk-target" data-plink-target>'+esc(targetText(g))+' · '+g.takes.length+'개</span></span></label>'+
      '<div class="plk-takes">'+g.takes.map(take).join('')+'</div></div>';
  };
  const body=months.map(mo=>'<section class="plk-month" data-plink-month="'+esc(mo.month)+'"><h2 class="plk-month-title">'+esc(monthLabel(mo.month))+'</h2>'+
    mo.days.map(d=>'<div class="plk-day" data-plink-day="'+esc(d.date)+'"><h3 class="plk-day-title">'+esc(dayLong(d.date))+'</h3>'+d.groups.map(group).join('')+'</div>').join('')+'</section>').join('');
  host.innerHTML='<div class="plk-intro"><p>지난 녹음 중 아무 기록에도 안 묶인 걸 <b>그날 같은 곡의 목표나 연습 기록</b>에 묶어요.</p><p class="plk-intro-sub">녹음은 그대로고 연결만 생겨요. 연습 시간은 바뀌지 않아요.</p></div>'+result+
    (p.ready.length?'<p class="plk-summary" data-plink-summary><b>묶을 녹음 '+p.ready.length+'개</b> · '+days+'일</p>':'')+
    (side.length?'<ul class="plk-sides">'+side.join('')+'</ul>':'')+
    (p.ready.length?body+'<div class="plk-foot" data-plink-foot><button type="button" class="btn block plk-apply" data-plink-apply>묶기</button></div>':
      (V.empty?.('check-circle','지금 묶을 지난 녹음이 없어요.')||'<p>지금 묶을 지난 녹음이 없어요.</p>'));
  if(shown.length){V.wireMedia?.(host,shown);host.classList.remove('vz-media-select-enabled');}
  const groupsByKey=new Map(months.flatMap(mo=>mo.days.flatMap(d=>d.groups)).map(g=>[g.key,g]));
  const picked=()=>[...host.querySelectorAll('[data-plink-key]:checked')].flatMap(i=>groupsByKey.get(i.dataset.plinkKey)?.takes||[]);
  const btn=host.querySelector('[data-plink-apply]');
  const sync=()=>{if(!btn)return;const n=picked().length;btn.disabled=busy||!n;btn.textContent=n?'묶기 ('+n+'개)':'묶을 녹음을 골라 주세요';};
  host.onchange=e=>{if(e.target.closest('[data-plink-key]'))sync();};
  host.querySelector('[data-plink-undo]')?.addEventListener('click',()=>undo(host));
  if(btn)btn.onclick=()=>apply(host,picked());
  sync();
  if(focus){const day=host.querySelector('[data-plink-day="'+CSS.escape(focus)+'"]');if(day){day.classList.add('is-focus');day.scrollIntoView({block:'start'});}}
}

async function apply(host,takes){
  if(busy||!takes.length)return;
  const n=takes.length;
  const ok=await V.confirm('지난 녹음 묶기','고른 녹음 '+n+'개를 그날 목표·연습 기록에 묶을까요?\n\n녹음은 그대로고 연결만 생겨요. 연습 시간은 바뀌지 않아요.',{ok:n+'개 묶기'});
  if(!ok)return;
  busy=true;
  try{
    // Again on the data as it is now (a sync or another screen may have changed it), for just the ticked takes.
    const list=await M.list(),all=items(list),fresh=P.plan(V.db,all,{today:V.today(),only:new Set(takes.map(t=>t.id))});
    if(!fresh.ready.length){busy=false;V.toast('그새 바뀌어서 묶을 녹음이 없어요.');await draw(host);return;}
    if(!P.keepsTime(V.db,all,fresh.ready)){busy=false;V.toast('연습 시간이 바뀔 수 있어서 묶지 않았어요.','error');await draw(host);return;}
    let res=null;
    const saved=V.change(db=>{res=P.apply(db,fresh.ready);},{silent:true});
    busy=false;
    if(!saved||!res){await draw(host);return;}
    const skipped=n-res.done.length;
    last=res.done.length?{done:res.done,text:'녹음 '+res.done.length+'개를 묶었어요. 연습 시간은 그대로예요.'+(skipped?' '+skipped+'개는 그대로 뒀어요.':'')}:null;
    await draw(host,{note:last?'':'그새 바뀌어서 묶지 않았어요.'});
  }catch(error){busy=false;console.error(error);V.toast('묶지 못했어요: '+(error?.message||'다시 시도해 주세요.'),'error');await draw(host);}
}

async function undo(host){
  if(busy||!last)return;
  const batch=last;let n=0;
  if(!V.change(db=>{n=P.undo(db,batch.done);},{silent:true}))return;
  last=null;
  await draw(host,{note:'묶은 녹음 '+n+'개를 다시 풀었어요. 녹음과 연습 시간은 그대로예요.'});
}
})();
