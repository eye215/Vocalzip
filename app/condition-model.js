/* 컨디션 (Phase 2, T2-02 · FR-C-01…06, FR-C-09 · 05 §3.8). Pure: no DOM, storage or network; also loaded by Node tests.
 *
 * Up to three rows a day: {id:'condition:<YYYY-MM-DD>:<pre|post|day>', date, phase, throat?, sleepHours?, …, memo?, created}.
 *  · 빠른 입력 (얼굴 5개) writes only `throat` on the day row; one tap is the save, a second tap changes the value.
 *  · 자세히 writes the fields of one phase. An empty field has no key (false and "no record" are different).
 *  · Fields this model does not know (a newer app's) stay on the row.
 *
 * 보이스 체크 (D5): its 목 상태 (practices[].voiceCheck.selfRating) is READ as a suggestion — with its own date, time and
 * source — and never copied into a condition row; a condition row never changes the 보이스 체크 row. When both exist the
 * condition row is the day's value and the 보이스 체크 value is shown beside it. They are never forced to be equal.
 *
 * Guidance (FR-C-06) is computed, never stored, and only suggests: rest, lighter work, or talking with a professional
 * when it keeps going. It names no illness, cause or treatment (tests/condition-model.test.cjs checks the words).
 *
 * Deterministic ids and permanent deletion: as journals (app/journal-model.js), a phase whose base id is tombstoned gets
 * a new row 'condition:<date>:<phase>:<time36><rand4>', so writing again after a delete survives the next sync. */
(function(root,factory){const api=factory();root.VzipCondition=api;if(typeof module==='object'&&module.exports)module.exports=api;})(typeof window==='object'?window:globalThis,function(){
'use strict';
const node=typeof module==='object'&&module.exports;
const Time=()=>node?require('./practice-time-model.js'):globalThis.VzipPracticeTime;
const KEY='conditions';
const PHASES=Object.freeze(['pre','post','day']);
const PHASE_LABEL=Object.freeze({pre:'연습 전',post:'연습 후',day:'하루'});
// The same words as 보이스 체크 (app/voice-check.js RATINGS), 1 … 5.
const FACES=Object.freeze(['많이 지침','조금 불편','보통','좋음','아주 좋음']);
const MEMO_MAX=300;
const scale=(min,max,step=1)=>({type:'number',min,max,step});
const choice=values=>({type:'choice',values});
/* 05 §3.8, every field optional. */
const SPEC=Object.freeze({
 throat:scale(1,5),sleepHours:scale(0,24,.5),sleepQuality:scale(1,5),
 meal:choice(['none','light','normal','heavy']),mealHoursBefore:scale(0,12,.5),water:scale(0,20),
 stress:scale(1,5),fatigue:scale(1,5),dryness:scale(1,5),voiceFatigue:scale(1,5),
 tension:{type:'tension',parts:['neck','jaw','tongue','shoulder'],min:0,max:3},
 voiceUseYesterday:choice(['low','normal','high']),exerciseYesterdayMin:scale(0,600),
 humidity:scale(0,100),warmup:scale(0,120),stretch:{type:'boolean'},rest:{type:'boolean'},
 keyFit:choice(['low','ok','high']),memo:{type:'text',max:MEMO_MAX}
});
const FIELDS=Object.freeze(Object.keys(SPEC));
/* FR-C-03: after practice only 키 맞음 · 목소리 피로 · 메모. 키 맞음 is asked after practice only. */
const PHASE_FIELDS=Object.freeze({day:FIELDS.filter(k=>k!=='keyFit'),pre:FIELDS.filter(k=>k!=='keyFit'),post:['keyFit','voiceFatigue','memo']});
/* 나쁜 날 체크리스트 (FR-C-05). A tap keeps the item in that day's journal checklist (tag 'condition'). */
const CARE=Object.freeze([
 {key:'water',text:'물 마시기'},{key:'humid',text:'가습'},{key:'hum',text:'허밍·립트릴만 5분'},
 {key:'soft',text:'고음·큰 소리 줄이기'},{key:'short',text:'오늘은 짧게(15분)'}]);
/* Every guidance sentence this model can say (FR-C-06, 07 §4.3). Suggestions only. */
const TEXT=Object.freeze({
 rest:'오늘은 쉬거나 가볍게만 해요. 쉬어 가도 좋아요.',
 light:'오늘은 강도를 낮춰 보세요.',
 longer:'불편이 계속되면 전문가와 상의해 보세요.',
 afterLow:'오늘은 가볍게 해도 괜찮아요',
 afterOk:'기록했어요',
 reasons:{lowTwice:'목 상태가 이틀 이어서 낮아요',tiredFive:'목소리 피로 5',low:'목 상태가 낮아요',sleep:'잠이 5시간보다 적어요',tired:'목소리 피로가 높아요'}
});
const list=v=>Array.isArray(v)?v:[];
const has=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const isDay=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&!Number.isNaN(Date.parse(d+'T12:00:00Z'));
const pad=n=>String(n).padStart(2,'0');
const shift=(date,n)=>{const [y,m,d]=date.split('-').map(Number),at=new Date(Date.UTC(y,m-1,d,12));at.setUTCDate(at.getUTCDate()+n);return at.getUTCFullYear()+'-'+pad(at.getUTCMonth()+1)+'-'+pad(at.getUTCDate());};
const idOf=(date,phase)=>'condition:'+date+':'+phase;
function live(db,key){
 const gone=new Set(list(db?.deleted?.[key]).map(String)),out=[],at=new Map();
 for(const x of list(db?.[key])){
  if(!x||typeof x!=='object'||x.id==null)continue;
  const id=String(x.id);if(gone.has(id))continue;
  if(!at.has(id)){at.set(id,out.length);out.push(x);}
  else if((Number(x.updatedAt)||0)>(Number(out[at.get(id)].updatedAt)||0))out[at.get(id)]=x;
 }
 return out;
}
const mine=(x,date,phase)=>x&&x.date===date&&x.phase===phase&&(String(x.id)===idOf(date,phase)||String(x.id).startsWith(idOf(date,phase)+':'));
const newest=(a,b)=>(Number(b.updatedAt)||Number(b.created)||0)-(Number(a.updatedAt)||Number(a.created)||0);
/** One phase of one day (the newest live row), or null. */
function get(db,date,phase){
 if(!isDay(date)||!PHASES.includes(phase))return null;
 return live(db,KEY).filter(x=>mine(x,date,phase)).sort(newest)[0]||null;
}
/** {pre, post, day}: the day's rows (null when none). */
function ofDay(db,date){return {pre:get(db,date,'pre'),post:get(db,date,'post'),day:get(db,date,'day')};}
/** Check and clean one phase's fields. Never cuts text. {value, errors:[{field, message}]}; empty fields have no key. */
function normalize(input={},phase='day'){
 const value={},errors=[],allowed=PHASE_FIELDS[phase]||PHASE_FIELDS.day;
 for(const k of allowed){
  if(!has(input,k))continue;
  const v=input[k],s=SPEC[k];
  if(v==null||v==='')continue;
  if(s.type==='number'){
   const n=Number(v);
   if(!Number.isFinite(n)||n<s.min||n>s.max||Math.abs(n/s.step-Math.round(n/s.step))>1e-9){errors.push({field:k,message:'값을 확인해 주세요 ('+s.min+'–'+s.max+')'});continue;}
   value[k]=n;
  }else if(s.type==='choice'){
   if(!s.values.includes(v)){errors.push({field:k,message:'고를 수 있는 값이 아니에요.'});continue;}
   value[k]=v;
  }else if(s.type==='boolean'){
   if(typeof v!=='boolean'){errors.push({field:k,message:'했어요 / 안 했어요 중에서 골라 주세요.'});continue;}
   value[k]=v;
  }else if(s.type==='tension'){
   if(!v||typeof v!=='object')continue;
   const t={};
   for(const part of s.parts){
    if(v[part]==null||v[part]==='')continue;
    const n=Number(v[part]);
    if(!Number.isInteger(n)||n<s.min||n>s.max){errors.push({field:k,message:'긴장은 0–3 중에서 골라 주세요.'});continue;}
    t[part]=n;
   }
   if(Object.keys(t).length)value[k]=t;
  }else if(s.type==='text'){
   const t=String(v).trim();
   if(!t)continue;
   if(t.length>s.max){errors.push({field:k,message:'메모는 '+s.max+'자까지 쓸 수 있어요.'});continue;}
   value[k]=t;
  }
 }
 return {value,errors};
}
const isEmpty=value=>!FIELDS.some(k=>has(value||{},k));
function freshId(db,date,phase,{now=Date.now(),rand=Math.random}={}){
 const gone=new Set(list(db?.deleted?.[KEY]).map(String)),base=idOf(date,phase);
 if(!gone.has(base))return base;
 let id;do{id=base+':'+Math.floor(now).toString(36)+Math.floor(rand()*36**4).toString(36).padStart(4,'0');}while(gone.has(id));
 return id;
}
const check=(date,phase)=>{if(!isDay(date))throw Error('날짜를 확인해 주세요.');if(!PHASES.includes(phase))throw Error('연습 전 · 연습 후 · 하루 중에서 골라 주세요.');};
/** 빠른 입력 (FR-C-01): the face tap. Writes `throat` on the day row and nothing else. Call inside VZ.change. */
function quick(db,date,throat,{now=Date.now(),rand}={}){
 check(date,'day');
 const n=Number(throat);
 if(!Number.isInteger(n)||n<1||n>5)throw Error('목 상태는 1–5 중에서 골라 주세요.');
 db[KEY]=list(db[KEY]);
 const row=get(db,date,'day');
 if(row){row.throat=n;return row;}
 const fresh={id:freshId(db,date,'day',{now,rand}),date,phase:'day',throat:n,created:now};
 db[KEY].push(fresh);return fresh;
}
/** 자세히 (FR-C-02/03): the phase's fields replace the old ones; an empty field loses its key; unknown fields stay.
 * Throws when a field is invalid, or {code:'empty'} when there is nothing to keep and no row yet. Call inside VZ.change. */
function save(db,date,phase,input,{now=Date.now(),rand}={}){
 check(date,phase);
 const {value,errors}=normalize(input,phase);
 if(errors.length)throw Error(errors[0].message);
 db[KEY]=list(db[KEY]);
 const row=get(db,date,phase);
 if(row){for(const k of PHASE_FIELDS[phase])if(has(value,k))row[k]=value[k];else delete row[k];return row;}
 if(isEmpty(value)){const e=Error('적은 값이 없어요.');e.code='empty';throw e;}
 const fresh={id:freshId(db,date,phase,{now,rand}),date,phase,...value,created:now};
 db[KEY].push(fresh);return fresh;
}
/** Delete one phase of one day (FR-C-08). Nothing else changes (보이스 체크 rows stay). Returns rows removed. */
function remove(db,date,phase){
 const before=list(db[KEY]).length;
 db[KEY]=list(db[KEY]).filter(x=>!mine(x,date,phase));
 return before-db[KEY].length;
}
/** The day's latest 보이스 체크 목 상태: {rating, label, at, practiceId, source:'voice-check'} or null. Reads only. */
function voiceCheck(db,date){
 const rows=Time().live(db).filter(p=>p&&p.date===date&&p.voiceCheck&&typeof p.voiceCheck==='object'&&Number.isInteger(p.voiceCheck.selfRating)&&p.voiceCheck.selfRating>=1&&p.voiceCheck.selfRating<=5)
  .sort((a,b)=>(Number(a.voiceCheck.at)||Number(a.created)||0)-(Number(b.voiceCheck.at)||Number(b.created)||0));
 const p=rows.at(-1);if(!p)return null;
 const rating=p.voiceCheck.selfRating;
 return {rating,label:FACES[rating-1],at:Number(p.voiceCheck.at)||Number(p.created)||null,date:p.date,practiceId:String(p.id),source:'voice-check'};
}
/** The day's 목 상태 (D5): the condition rows first (day → pre), else the 보이스 체크 value as a suggestion.
 * {value, source:'condition'|'voice-check'|null, phase, voiceCheck}. voiceCheck is always given when there is one, so
 * the screen shows it beside a condition value that differs. Nothing is written. */
function throat(db,date){
 const rows=ofDay(db,date),vc=voiceCheck(db,date);
 for(const phase of ['day','pre'])if(Number.isInteger(rows[phase]?.throat))return {value:rows[phase].throat,source:'condition',phase,voiceCheck:vc};
 return vc?{value:vc.rating,source:'voice-check',phase:null,voiceCheck:vc}:{value:null,source:null,phase:null,voiceCheck:null};
}
/** A field of the day: day → pre → post, the first value there is (FR-C-09). */
function field(db,date,key){
 const rows=ofDay(db,date);
 for(const phase of ['day','pre','post'])if(rows[phase]&&has(rows[phase],key))return rows[phase][key];
 return undefined;
}
const maxOf=(db,date,key)=>{const r=ofDay(db,date),v=['day','pre','post'].map(p=>r[p]?.[key]).filter(Number.isFinite);return v.length?Math.max(...v):null;};
/** 나쁜 날 (FR-C-05): 목 상태 ≤ 2, or 목 건조 / 목소리 피로 ≥ 4. */
function badDay(db,date){
 const t=throat(db,date).value,dry=maxOf(db,date,'dryness'),tired=maxOf(db,date,'voiceFatigue');
 return (t!=null&&t<=2)||(dry!=null&&dry>=4)||(tired!=null&&tired>=4);
}
/** One day's level and reasons, from that day and the day before. */
function levelOf(db,date){
 const t=throat(db,date).value,before=throat(db,shift(date,-1)).value,tired=maxOf(db,date,'voiceFatigue'),sleep=field(db,date,'sleepHours');
 const reasons=[];
 if(t!=null&&t<=2&&before!=null&&before<=2)reasons.push('lowTwice');
 if(tired===5)reasons.push('tiredFive');
 if(reasons.length)return {level:'rest',reasons};
 if(t!=null&&t<=2)reasons.push('low');
 if(Number.isFinite(sleep)&&sleep<5)reasons.push('sleep');
 if(tired!=null&&tired>=4)reasons.push('tired');
 return {level:reasons.length?'light':'normal',reasons};
}
/** 휴식·강도 안내 (FR-C-06): {level:'rest'|'light'|'normal', text, longer, reasons:[words], restDays}. Computed only.
 * restDays: how many days in a row up to this one are 'rest'; from 3 the one line about a professional is added. */
function guidance(db,date){
 if(!isDay(date))return {level:'normal',text:'',longer:'',reasons:[],restDays:0};
 const now=levelOf(db,date);
 let restDays=0;if(now.level==='rest'){restDays=1;for(let d=shift(date,-1);restDays<30&&levelOf(db,d).level==='rest';d=shift(d,-1))restDays++;}
 return {level:now.level,text:now.level==='normal'?'':TEXT[now.level],longer:restDays>=3?TEXT.longer:'',reasons:now.reasons.map(r=>TEXT.reasons[r]),restDays};
}
/** 최근 연습·휴식 (FR-C-02, shown, never stored): the three days before the date — minutes T and days without a counted
 * session. {minutes, restDays, from, to}. */
function recent(db,date){
 const T=Time(),from=shift(date,-3),to=shift(date,-1),rows=T.live(db).filter(p=>p&&p.date>=from&&p.date<=to);
 const minutes=rows.reduce((n,p)=>n+T.actualMinutes(p),0),days=new Set(T.practiceDays(rows));
 let restDays=0;for(let d=from;d<=to;d=shift(d,1))if(!days.has(d))restDays++;
 return {minutes,restDays,from,to};
}
/** 지난번과 같게: the fields of the latest earlier row of the same phase (a copy for the form; nothing is written). */
function last(db,date,phase){
 const row=live(db,KEY).filter(x=>x&&x.phase===phase&&isDay(x.date)&&x.date<date&&String(x.id).startsWith('condition:'))
  .sort((a,b)=>b.date.localeCompare(a.date)||newest(a,b))[0];
 if(!row)return null;
 const out={};for(const k of PHASE_FIELDS[phase]||[])if(has(row,k)&&k!=='memo')out[k]=JSON.parse(JSON.stringify(row[k]));
 return {date:row.date,fields:out};
}
/** The short line after a face tap (07 §4.1). */
const after=value=>value!=null&&value<=2?{low:true,text:TEXT.afterLow}:{low:false,text:TEXT.afterOk};
return {KEY,PHASES,PHASE_LABEL,FACES,MEMO_MAX,SPEC,FIELDS,PHASE_FIELDS,CARE,TEXT,idOf,isDay,shift,live,get,ofDay,normalize,isEmpty,freshId,quick,save,remove,voiceCheck,throat,field,badDay,guidance,recent,last,after};
});
