/* Read-only monthly practice summary (기록 › 📊). No media/storage mutations.
 * The big numbers are the home's (owner decision D2, 2026-11-30; app/practice-time-model.js period):
 *   연습 시간  every practice record's actual minutes (곡 · 트레이닝 · 보이스 체크 …), one row per id, deleted rows out,
 *             days up to today — the same minutes 오늘 and 성장 add up;
 *   연습 n회   the records with at least 1 minute (shorter ones stay in every list, they only do not count);
 *   곡 연습    the song part of that time, its own line;
 *   녹음 n개   the month's recordings (not deleted), its own line — a recording is no longer one 회.
 * The ranking lists songs: their minutes, counted sessions and recordings. */
(function(root,factory){
 const api=factory(typeof module==='object'&&module.exports?require('./practice-time-model.js'):root.VzipPracticeTime);
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.VZ.calendarSummary=api;
})(globalThis,Time=>{
'use strict';
const positive=n=>Number.isFinite(Number(n))&&Number(n)>0?Number(n):0;
const isDay=d=>/^\d{4}-\d{2}-\d{2}$/.test(d||'');
// An automatic recording-time row with nothing to count (kept, not removed: app/recording-time-model.js) is not a 회,
// nor a song row of its own (hotfix 2026-11-30).
const retired=p=>p&&p.autoRemoved===true&&p.practiceTimeSource==='auto-removed'&&!(Time.actualMinutes(p)>0);
/** month 'YYYY-MM'; today 'YYYY-MM-DD' (records after it are not counted yet, as on 오늘 and 성장; '' = no limit). */
function summarize(db,media,month,dateOf,today=''){
 const from=month+'-01',to=month+'-31',span=Time.period(db,{from,to,today});
 const practices=Time.live(db).filter(p=>isDay(p.date)&&p.date.slice(0,7)===month&&(!today||p.date<=today));
 const rows=new Map(),row=id=>{if(!rows.has(id))rows.set(id,{id,minutes:0,count:0,recordings:0});return rows.get(id);};
 let songMinutes=0,unknown=0;
 for(const p of practices){
  if(p.practiceMode==='training'||retired(p))continue;
  const n=Time.actualMinutes(p);
  // (not an empty 오늘의 연습 step row: the calendar hides those, VZ.practiceHidden)
  if(!n&&p.practiceSetId&&!(p.mediaIds||[]).length)continue;
  const r=row(p.songId||'');r.minutes+=n;if(Time.counts(p))r.count++;songMinutes+=n;
  if(p.practiceTimeSource==='unconfirmed')unknown++;
 }
 const goneMedia=new Set(((db.deleted||{}).media||[]).map(String)),seen=new Set();
 const lessonFiles=new Set((db.lessons||[]).flatMap(l=>(l&&l.recordings||[]).map(r=>String(r&&r.id))));
 let recordings=0;
 for(const m of media||[]){
  if(!m||m.id==null||goneMedia.has(String(m.id))||seen.has(String(m.id)))continue;
  const d=dateOf(m);if(!isDay(d)||d.slice(0,7)!==month||today&&d>today)continue;
  seen.add(String(m.id));recordings++;
  // Lesson and stage recordings count as recordings but sit in no song's practice row.
  if(lessonFiles.has(String(m.id))||m.source==='lesson'||m.occasion==='lesson'||m.occasion==='performance')continue;
  row(m.songId||'').recordings++;
 }
 return {minutes:span.minutes,count:span.count,songMinutes,recordings,unknown,rows:[...rows.values()]};
}
function ranked(summary,metric='minutes'){
 const other=metric==='count'?'minutes':'count';
 const rows=summary.rows.slice().sort((a,b)=>b[metric]-a[metric]||b[other]-a[other]||b.recordings-a.recordings||String(a.id).localeCompare(String(b.id)));
 // Songs with a name lead; records without a song (곡 미지정) always close the list.
 const none=rows.filter(row=>!row.id);
 return rows.filter(row=>row.id).slice(0,5-none.length).concat(none);
}
function duration(value){
 const seconds=Math.round(positive(value)*60),hours=Math.floor(seconds/3600),minutes=Math.floor(seconds%3600/60);
 return hours?hours+'시간'+(minutes?' '+minutes+'분':''):minutes?minutes+'분':seconds?seconds+'초':'0분';
}
function render(host,{db,media,month,dateOf,titleOf,esc,error='',today=''}){
 if(host._csTimer)clearInterval(host._csTimer);
 const summary=summarize(db,media,month,dateOf,today),[year,mo]=month.split('-');
 const lists={minutes:ranked(summary,'minutes'),count:ranked(summary,'count')};
 const help='<details class="cs-help"><summary>집계 기준</summary><p>오늘 화면과 같은 연습 시간이에요: 곡·기본기 연습 기록에 적은 시간을 더해요. 시간을 적지 않은 날의 곡 녹음은 녹음 길이로 세요. 1분 이상인 연습 기록 1건을 1회로 세요. 1분 미만 기록도 목록에는 그대로 남아요. 녹음은 따로 세요.'+
 (summary.unknown?' 연습 시간이 미입력된 '+summary.unknown+'건은 시간과 횟수에 들어가지 않아요.':'')+'</p></details>';
 host.innerHTML='<section class="card calendar-summary" aria-label="월별 노래 연습 요약">'+
 '<div class="cs-heading"><div class="cs-title"><h2>'+Number(mo)+'월 연습 <small>'+year+'</small></h2>'+help+'</div>'+
 '<div class="cs-totals" aria-live="polite"><strong data-month-minutes>'+duration(summary.minutes)+'</strong><span>·</span><strong data-month-count>'+summary.count+'회</strong></div></div>'+
 '<p class="cs-sub" data-month-sub><span data-month-song-minutes>곡 연습 '+duration(summary.songMinutes)+'</span> · <span data-month-recordings>녹음 '+summary.recordings+'개</span></p>'+
 (lists.minutes.length?'<button type="button" class="cs-spotlight" data-cs-spotlight aria-expanded="false" aria-controls="cs-rank-panel" aria-label="연습곡 순위 펼치기, 좌우로 밀어 시간별 횟수별 전환"><span class="cs-rank" data-cs-rank></span><span class="cs-name" data-cs-name></span><span class="cs-values" data-cs-values></span><i class="ph ph-caret-down" aria-hidden="true"></i></button><div class="cs-rank-panel" id="cs-rank-panel" aria-hidden="true" inert><div class="cs-rank-list" data-cs-list></div></div>':'<p class="cs-empty">이 달의 곡 연습 기록이 없어요.</p>')+

 (error?'<p class="cs-error" role="status">'+esc(error)+' 표시된 합계는 일부 기록만 포함할 수 있어요.</p>':'')+'</section>';
 const ticker=host.querySelector('[data-cs-spotlight]');if(!ticker)return;
 const panel=host.querySelector('[data-cs-rank-panel],#cs-rank-panel'),list=host.querySelector('[data-cs-list]');
 let metric='minutes',index=0,opened=false,touchX=0,touchY=0,swiped=false;
 // Once the strip is tapped or swiped it stays where the user left it (no more auto-rotation in this visit).
 const used=()=>{host._csUsed=true;if(host._csTimer){clearInterval(host._csTimer);host._csTimer=null}};
 const label=()=>metric==='minutes'?'시간별':'횟수별';
 const values=row=>duration(row.minutes)+' · '+row.count+'회'+(row.recordings?' · 녹음 '+row.recordings+'개':'');
 const show=()=>{
  const rows=lists[metric],row=rows[index];if(!row)return;
  ticker.dataset.csSong=row.id;
  const name=row.id?titleOf(row.id)||'곡 미지정':'곡 미지정';
  ticker.querySelector('[data-cs-rank]').textContent=label()+' '+(index+1)+'위';
  ticker.querySelector('[data-cs-name]').textContent=name;
  ticker.querySelector('[data-cs-name]').title=name;
  ticker.querySelector('[data-cs-values]').textContent=values(row);
  list.replaceChildren();
  rows.forEach((entry,i)=>{
   const button=document.createElement('button');button.type='button';button.className='cs-rank-row'+(i===index?' active':'');
   const title=entry.id?titleOf(entry.id)||'곡 미지정':'곡 미지정',value=values(entry),prefix=label();
   button.setAttribute('aria-label',prefix+' '+(i+1)+'위 '+title+', '+value);
   button.innerHTML='<span class="cs-rank-number"></span><span class="cs-name"></span><span class="cs-values"></span>';
   button.querySelector('.cs-rank-number').textContent=prefix+' '+(i+1)+'위';button.querySelector('.cs-name').textContent=title;button.querySelector('.cs-values').textContent=value;
   button.onclick=()=>{if(swiped)return;used();index=i;show();close();ticker.focus()};list.append(button);
  });
 };
 const close=()=>{opened=false;panel.classList.remove('open');panel.setAttribute('aria-hidden','true');panel.inert=true;ticker.setAttribute('aria-expanded','false')};
 const setMetric=next=>{if(metric===next)return;metric=next;index=0;show()};
 ticker.onclick=()=>{used();if(swiped){swiped=false;return}opened=!opened;panel.classList.toggle('open',opened);panel.setAttribute('aria-hidden',String(!opened));panel.inert=!opened;ticker.setAttribute('aria-expanded',String(opened))};
 for(const target of [ticker,panel]){
  target.addEventListener('touchstart',e=>{used();touchX=e.touches[0].clientX;touchY=e.touches[0].clientY;swiped=false},{passive:true});
  target.addEventListener('touchend',e=>{const dx=e.changedTouches[0].clientX-touchX,dy=e.changedTouches[0].clientY-touchY;if(Math.abs(dx)>35&&Math.abs(dx)>Math.abs(dy)){swiped=true;setMetric(dx>0?'minutes':'count');setTimeout(()=>swiped=false,500)}},{passive:true});
 }
 show();
 if(host._csUsed||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 host._csTimer=setInterval(()=>{
  if(!host.isConnected){clearInterval(host._csTimer);host._csTimer=null;return}
  if(opened||document.hidden)return;
  if(index<lists[metric].length-1)index++;else{metric=metric==='minutes'?'count':'minutes';index=0}show();
 },3500);
}
return {summarize,ranked,duration,render};
});
