/* 같은 연습 겹침 → 합치기 제안 (FR-X-08, T1-18). The person decides; nothing is merged by itself.
 * Where it is asked: a small dismissible line in home's 오늘의 연습 card (today), a line at the bottom of the 기록 day card
 * (that day), and once right after the free timer stops when its record overlaps a song recording of the day. No other
 * screen changes. The pairs come from app/practice-overlap-model.js (reading only).
 * 합치기: ONE VZ.change — the kept row stays, every other row keeps its record with manualMinutes 0, mergedInto and
 * mergedFrom (its original values). Rows are never deleted. 되돌리기 (the toast, or the day's line) puts them back.
 * 따로 한 연습이에요: the pair is kept on this device (localStorage vzip_overlap_ok_v1:<owner>, ≤200 pairs) and not asked
 * again. Asked by itself (after the timer) at most once a day; ✕ on home hides the line for the rest of the day. */
(()=>{
'use strict';
const V=window.VZ,O=window.VzipPracticeOverlap;
if(!V||!O||typeof document==='undefined')return;
const esc=V.esc;
const owner=()=>window.vzipCloudUserId?.()||window.VzipAccountScope?.owner||'local';
const store=()=>window.VzipAccountScope?.storage||window.localStorage;
const KEY=()=>O.STORE_PREFIX+owner();
const marks=()=>{try{return O.readMarks(store().getItem(KEY()));}catch{return O.readMarks(null);}};
const keepMarks=m=>{try{store().setItem(KEY(),O.writeMarks(m));}catch{}};
const mins=n=>V.minutes?V.minutes(Math.round(Number(n)||0)):Math.round(Number(n)||0)+'분';
const time=v=>{const n=typeof v==='number'?v:Date.parse(v);return Number.isFinite(n)?n:0;};
/** Recording times for the timer check (the list the app already read; never read again here). */
const recordings=()=>{try{return (V.media?.cached?.()||[]).map(m=>({id:m.id,created:time(m.created)}));}catch{return [];}};
/** Undismissed suggestions of a day. Reading only. */
function list(date){
  if(!date)return [];
  try{const ok=new Set(marks().ok);return O.suggest(V.db,{date,recordings:recordings()}).filter(s=>!s.keys.every(k=>ok.has(k)));}
  catch(error){console.error(error);return [];}
}
const row=id=>(V.db.practices||[]).find(p=>p&&String(p.id)===String(id));
const SOURCE={goal:'목표 기록',recording:'녹음으로 셈',import:'가져온 녹음 · 시간 미입력',timer:'타이머',typed:'직접 적음'};
const title=id=>{const p=row(id);if(!p)return '연습';const t=V.practiceTitle?V.practiceTitle(p):'';return t||'연습';};
function question(s){
  const keep=s.rows.find(r=>r.id===s.keepId),others=s.rows.filter(r=>r.id!==s.keepId);
  if(s.kind==='import')return {title:'가져온 녹음을 연결할까요?',text:'가져온 녹음 '+others.length+'개를 이 날 '+title(keep.id)+' 연습 기록('+mins(keep.minutes)+')에 연결할까요? 합계는 '+mins(s.before)+' 그대로예요. 녹음 길이는 더하지 않아요.',ok:'연결',no:'따로 둘게요'};
  if(s.kind==='timer'){const rec=others.reduce((n,r)=>n+r.minutes,0);
    return {title:'같은 시간이었나요?',text:'타이머 '+mins(keep.minutes)+' 동안 '+others.map(r=>title(r.id)).join(', ')+' 녹음('+mins(rec)+')도 했나요?',ok:'같은 연습',no:'따로 한 연습'};}
  return {title:'같은 연습인가요?',text:'같은 곡 연습이 두 번 적혔을 수 있어요.',ok:'합치기',no:'따로 한 연습이에요'};
}
/** A toast with 되돌리기 (as app/goal-routines.js does). */
function undoToast(message,undo){
  document.querySelector('.toast')?.remove();
  const el=document.createElement('div');
  el.className='toast vz-overlap-toast';el.setAttribute('role','status');el.dataset.overlapToast='';
  el.innerHTML='<span>'+esc(message)+'</span><button type="button" data-overlap-undo-toast>되돌리기</button>';
  (document.fullscreenElement||document.body).append(el);
  const timer=setTimeout(()=>el.remove(),8000);
  el.querySelector('[data-overlap-undo-toast]').onclick=()=>{clearTimeout(timer);el.remove();undo();};
}
/** Undo of these rows (one VZ.change). */
function undo(ids){
  const now=Date.now();
  try{O.undo(structuredClone(V.db),{ids,now});}catch(e){V.toast(e.message,'error');return false;}
  if(!V.change(db=>{O.undo(db,{ids,now});},{silent:true}))return false;
  V.softRender?.();V.toast('합치기 전으로 되돌렸어요.');return true;
}
function dismiss(s){const m=marks();m.ok.push(...s.keys);keepMarks(m);}
/** The question for one suggestion (or the first of a day). */
function open(target){
  const s=typeof target==='string'?list(target)[0]:target;if(!s)return null;
  const q=question(s),pick=s.kind!=='import';
  let keep=s.keepId,done=false;
  const preview=()=>'합치면 이 날 합계가 '+mins(s.before)+' → '+mins(O.after(s,keep))+'이 돼요.';
  const rowsHtml=()=>s.rows.map(r=>'<button type="button" class="vz-overlap-row" data-overlap-keep="'+esc(r.id)+'" aria-pressed="'+(r.id===keep)+'"><span class="vz-overlap-check" aria-hidden="true"></span>'+
    '<span class="vz-overlap-row-main"><b>'+esc(title(r.id))+'</b><small>'+esc(mins(r.minutes)+' · '+(SOURCE[r.source]||'기록'))+'</small></span></button>').join('');
  return V.sheet({title:q.title,variant:'compact',
    body:'<div class="vz-overlap" data-overlap-sheet data-kind="'+esc(s.kind)+'"><p class="vz-overlap-text">'+esc(q.text)+'</p>'+
      (s.kind==='import'?'':'<p class="vz-overlap-preview" data-overlap-preview>'+esc(preview())+'</p>')+
      (pick?'<p class="vz-overlap-label" id="vz-overlap-keep">남길 기록</p><div class="vz-overlap-rows" role="group" aria-labelledby="vz-overlap-keep" data-overlap-rows>'+rowsHtml()+'</div>':'')+
      '<p class="vz-overlap-help">다른 기록은 지우지 않고 0분으로 남겨요. 언제든 되돌릴 수 있어요.</p><p role="alert" data-overlap-error></p></div>',
    foot:'<div class="vz-overlap-actions"><button type="button" class="btn secondary" data-overlap-separate>'+esc(q.no)+'</button><button type="button" class="btn" data-overlap-merge>'+esc(q.ok)+'</button></div>',
    onMount:(el,close)=>{
      const error=el.querySelector('[data-overlap-error]'),foot=el.parentNode.querySelector('.sheet-foot');
      el.querySelectorAll('[data-overlap-keep]').forEach(b=>{b.onclick=()=>{keep=b.dataset.overlapKeep;
        el.querySelectorAll('[data-overlap-keep]').forEach(x=>x.setAttribute('aria-pressed',String(x.dataset.overlapKeep===keep)));
        const p=el.querySelector('[data-overlap-preview]');if(p)p.textContent=preview();};});
      foot.querySelector('[data-overlap-separate]').onclick=()=>{dismiss(s);done=true;close();V.softRender?.();V.toast('따로 한 연습으로 둘게요. 다시 묻지 않아요.');};
      foot.querySelector('[data-overlap-merge]').onclick=()=>{
        if(done)return;
        const now=Date.now(),args={ids:s.ids,keepId:keep,now};let merged=[];
        try{merged=O.merge(structuredClone(V.db),args);}catch(e){error.textContent=e.message;return;}
        if(!V.change(db=>{O.merge(db,args);},{silent:true})){error.textContent='저장하지 못했어요. 다시 시도해 주세요.';return;}
        done=true;close();V.softRender?.();
        undoToast((s.kind==='import'?'녹음을 기록에 연결했어요':'기록을 합쳤어요')+' · 이 날 '+mins(O.dayTotal(V.db,s.date)),()=>undo(merged));
      };
    }});
}
/** Home's line: {count, text} for today, or null (none, or ✕ pressed today). */
function homeBand(date){
  if(marks().snoozed===date)return null;
  const n=list(date).length;
  return n?{count:n,text:'겹친 기록 '+n+'건 · 같은 연습인지 확인'}:null;
}
function snooze(date){const m=marks();m.snoozed=date;keepMarks(m);}
/** Right after the free timer saved row id: asked once a day when it overlaps a song recording of that day. */
function afterTimerStop({id,date}={}){
  if(!id||!date)return null;
  const s=list(date).find(x=>x.kind==='timer'&&x.ids.includes(String(id)));
  if(!s)return null;
  const m=marks();if(m.asked===date)return null;
  m.asked=date;keepMarks(m);
  return open(s);
}
/** The 기록 day card's line: the day's suggestions, and its merged rows with 되돌리기. */
function mountDay(host,date){
  if(!host)return;
  const sugg=list(date),merged=(()=>{try{return O.mergedRows(V.db,{date});}catch{return [];}})();
  if(!sugg.length&&!merged.length){host.hidden=true;host.innerHTML='';return;}
  host.hidden=false;
  host.innerHTML=(sugg.length?'<button type="button" class="vz-overlap-line" data-overlap-open><span>겹친 기록 '+sugg.length+'건 · 같은 연습인지 확인</span><i class="ph ph-caret-right" aria-hidden="true"></i></button>':'')+
    (merged.length?'<div class="vz-overlap-line is-merged" data-overlap-merged><span>합친 기록 '+merged.length+'건 · 원래 '+mins(merged.reduce((n,r)=>n+r.minutes,0))+'</span><button type="button" data-overlap-undo>되돌리기</button></div>':'');
  host.querySelector('[data-overlap-open]')?.addEventListener('click',()=>open(date));
  host.querySelector('[data-overlap-undo]')?.addEventListener('click',async()=>{
    const ok=await (V.confirm?V.confirm('합치기 되돌리기','합친 기록 '+merged.length+'건을 원래 시간으로 되돌릴까요?',{ok:'되돌리기'}):Promise.resolve(true));
    if(ok)undo(merged.map(r=>r.id));
  });
}
V.overlap={list,open,homeBand,snooze,afterTimerStop,mountDay,undo};
})();
