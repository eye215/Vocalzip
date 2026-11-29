/* 음높이 선 (pitch lane) — where the voice is against the notes to sing, on the dark doing screen of 오늘의 연습
 * (app/daily-set-run.js: 롱톤 · 음 따라 부르기 · 스케일 · 사이렌 · 비브라토 · 화음) and, frozen, on its result screen.
 * Two parts in one file:
 *   VzipPitchLane  pure helpers (no DOM; also loaded by Node tests, tests/pitch-lane.test.cjs): the octave fold, the
 *                  note rows and their spacing, the mic level as a 0–1 bar, the note plan of 화음 넣어 부르기 and the
 *                  plain "여기를 고쳐 봐요" lines read from the per-note results the engines already produce.
 *   VZ.pitchLane(host, options) → lane   the canvas (DPR-aware, drawn at most once a frame): note rows with their
 *                  names, the target bars (rounded pills, filled once passed or held), 들리는 멜로디 in faint gray, my
 *                  pitch as a white line with a soft purple glow, the "now" line with a dot at the pitch, a circled
 *                  spot to fix, and a small mic pill (top right) with the level.
 * The canvas is aria-hidden: the word and the line under it on the doing screen stay the accessible output. Nothing
 * here is kept: the line drawn is held in memory by the screen that draws it and goes with it. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;else root.VzipPitchLane=api;
})(typeof self!=='undefined'?self:globalThis,()=>{
'use strict';
const fin=Number.isFinite;
const NAMES=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
const MAJOR=[0,2,4,5,7,9,11];
const noteName=m=>NAMES[((Math.round(m)%12)+12)%12]+(Math.floor(Math.round(m)/12)-1);
const letter=m=>NAMES[((Math.round(m)%12)+12)%12];
/** A frequency (Hz) as a MIDI number with its fraction; null without one. */
const midiOf=hz=>hz&&fin(hz)&&hz>0?69+12*Math.log2(hz/440):null;
/** A pitch moved by whole octaves to sit nearest the target: the rule "한 옥타브 위나 아래로 불러도 맞은 것으로 쳐요". */
const foldTo=(m,target)=>m==null||!fin(m)||!fin(target)?null:m+12*Math.round((target-m)/12);
/** Signed cents as written on the screen: +12, −32 (a real minus sign), 0. */
const signed=c=>{const n=Math.round(Number(c)||0);return n>0?'+'+n:n<0?'−'+Math.abs(n):'0';};
/**
 * The note rows of a lane from low to high (MIDI, inclusive): the notes of the major key of `key` (else the white
 * keys) plus every target, lowest first. Rows are evenly spaced on the screen, as on a staff.
 */
function rowsFor(low,high,{key=null,targets=[]}={}){
  const lo=Math.round(Math.min(low,high)),hi=Math.round(Math.max(low,high)),pcs=new Set(MAJOR.map(o=>((o+(fin(key)?key:0))%12+12)%12)),out=new Set();
  for(let m=lo;m<=hi;m++)if(pcs.has(((m%12)+12)%12))out.add(m);
  for(const t of targets)if(fin(t))out.add(Math.round(t));
  const rows=[...out].sort((a,b)=>a-b);
  // A lane needs two rows to have a scale.
  if(rows.length<2)return rows.length?[rows[0]-1,rows[0],rows[0]+1]:[60,62];
  return rows;
}
/** The rows around one note held on its own (롱톤 · 비브라토): the white key under it, the note, the white key over it
 * (D4 → C4 D4 E4, D#4 → D4 D#4 E4), so the note sits in the middle row. */
function rowsAround(n){
  const white=m=>MAJOR.includes(((m%12)+12)%12);
  let lo=n-1;while(!white(lo))lo--;let hi=n+1;while(!white(hi))hi++;
  return [lo,Math.round(n),hi];
}
/** Where a pitch sits among the rows, as a fractional row index (0 = the lowest row): linear between two rows,
 * continued past the ends with the spacing of the end rows. */
function yIndex(m,rows){
  if(!fin(m)||!rows||rows.length<2)return 0;
  const n=rows.length;
  if(m<=rows[0])return (m-rows[0])/(rows[1]-rows[0]);
  if(m>=rows[n-1])return n-1+(m-rows[n-1])/(rows[n-1]-rows[n-2]);
  let k=0;while(k<n-2&&m>rows[k+1])k++;
  return k+(m-rows[k])/(rows[k+1]-rows[k]);
}
/** The mic level (RMS of the last window) as the share of the pill's bar: −60 dBFS empty, −15 dBFS full. */
const levelPart=rms=>{if(!fin(rms)||rms<=0)return 0;const db=20*Math.log10(rms);return Math.max(0,Math.min(1,(db+60)/45));};

/* ---------- 화음 넣어 부르기 (3도 위) ---------- */
const HARMONY={beat:.8,last:1.6,degrees:[0,1,2,1,0],rounds:3,gap:.5};
/** The major scale step `deg` (0 = 도) of `key`, in semitones from it (an octave on for 7 and up). */
const stepOf=deg=>MAJOR[((deg%7)+7)%7]+12*Math.floor(deg/7);
/**
 * One round of 화음: the melody (scale steps 1-2-3-2-1 of `key`, the last note longer) and the harmony line a
 * diatonic third above each note (3-4-5-4-3). {melody:[{at, dur, midi}], harmony:[{at, dur, midi, melody}], total}.
 */
function harmonyPlan(key,{beat=HARMONY.beat,last=HARMONY.last,degrees=HARMONY.degrees}={}){
  const melody=[],harmony=[];let at=0;
  degrees.forEach((d,i)=>{
    const dur=i===degrees.length-1?last:beat,m=key+stepOf(d),h=key+stepOf(d+2);
    melody.push({at:Math.round(at*100)/100,dur,midi:m});harmony.push({at:Math.round(at*100)/100,dur,midi:h,melody:m});at+=dur;
  });
  return {melody,harmony,total:Math.round(at*100)/100};
}
/** The keys of the rounds (a semitone up each): the harmony's top (the 5th) stays inside the comfortable range,
 * the melody's bottom never under it. */
function harmonyKeys(comfort,rounds=HARMONY.rounds){
  const c=comfort||{};if(!Number.isInteger(c.low)||!Number.isInteger(c.high))return [];
  const first=Math.max(c.low,c.high-7-(rounds-1)),out=[];
  for(let k=0;k<rounds;k++)out.push(first+k);
  return out;
}

/* ---------- what to fix: plain lines from the results the engines already keep ---------- */
/** The reading of the trail farthest from the target (folded), after the first `skip` seconds of it:
 * {t, m, cents} | null. */
function worstPoint(trail,target,{from=-Infinity,to=Infinity,skip=.3}={}){
  const pts=(trail||[]).filter(p=>p&&fin(p.m)&&p.t>=from&&p.t<=to);if(!pts.length)return null;
  const start=pts[0].t+skip;let best=null;
  for(const p of pts){if(p.t<start&&pts.at(-1).t>start)continue;const c=(p.m-target)*100;if(!best||Math.abs(c)>Math.abs(best.cents))best={t:p.t,m:p.m,cents:Math.round(c)};}
  return best;
}
/** The longest silence inside a voiced trail (a break of 사이렌): {t (its middle), m (the pitch before it), seconds} | null. */
function gapSpot(trail,min=.15){
  const pts=(trail||[]).filter(p=>p&&fin(p.t));let best=null,last=null,from=null;
  for(const p of pts){
    if(fin(p.m)){if(from!=null&&last&&p.t-from>=min&&(!best||p.t-from>best.seconds))best={t:(from+p.t)/2,m:(last.m+p.m)/2,seconds:Math.round((p.t-from)*100)/100};last=p;from=null;}
    else if(last&&from==null)from=p.t;
  }
  return best;
}
/**
 * 스케일 (and 화음, the same per-note reading): the note most off in one round, said plainly, and the top note.
 * round: M.scaleRound(...) {notes:[{midi, ok, cents, voiced, top?, held?, sd?}], top}; plan: [{at, dur, midi}].
 * {lines:[…1–2], spot:{i, t, m, text}|null}.
 */
function fixScale(round,plan,{word='음',melody=null}={}){
  const notes=(round&&round.notes)||[],lines=[];let spot=null;
  const plain=notes.map((n,i)=>({...n,i})).filter(n=>!n.top);
  const silent=plain.find(n=>!(n.voiced>0)||n.cents==null);
  const off=plain.filter(n=>n.cents!=null&&n.voiced>0).sort((a,b)=>Math.abs(b.cents)-Math.abs(a.cents))[0];
  const at=i=>plan&&plan[i]?plan[i]:null;
  if(off&&melody&&melody[off.i]!=null&&Math.abs(off.cents+(plan[off.i].midi-melody[off.i])*100)<=50&&!off.ok){
    // A harmony note sung on the melody's note: the usual slip of a second voice.
    lines.push(off.i+1+'번째는 멜로디 음('+letter(melody[off.i])+')을 따라 불렀어요 · 한 칸 위를 떠올려 봐요');
    const p=at(off.i);if(p)spot={i:off.i,t:p.at+p.dur/2,m:melody[off.i],text:off.i+1+'번째 멜로디 따라감'};
  }else if(off&&(Math.abs(off.cents)>=15||!off.ok)){
    // Inside the tolerance it still counted as right: say it as a lean, not a miss, so a 100% round never reads as wrong.
    const low=off.cents<0;
    lines.push(off.ok?'맞았지만 '+(off.i+1)+'번째 '+word+'('+letter(off.midi)+')이 조금 '+(low?'낮은':'높은')+' 편이었어요 ('+signed(off.cents)+' cent)'
      :off.i+1+'번째 '+word+'('+letter(off.midi)+')이 평균 '+signed(off.cents)+' cent '+(low?'낮았어요':'높았어요'));
    const p=at(off.i);if(p)spot={i:off.i,t:p.at+p.dur/2,m:off.midi+off.cents/100,text:off.i+1+'번째 '+word+' '+(off.ok?'조금 ':'')+(low?'낮음':'높음')};
  }else if(silent){
    lines.push(silent.i+1+'번째 '+word+'('+letter(silent.midi)+')이 잘 안 들렸어요');
    const p=at(silent.i);if(p)spot={i:silent.i,t:p.at+p.dur/2,m:silent.midi,text:'안 들림'};
  }
  const top=round&&round.top;
  if(top&&fin(top.held)){
    lines.push(top.ok?'맨 위 '+word+'('+letter(top.midi)+')은 '+top.held.toFixed(1)+'초 고르게 이었어요':top.held>0?'맨 위 '+word+'('+letter(top.midi)+')은 '+top.held.toFixed(1)+'초 이었어요 · 편하게 2초를 목표로 해요':'맨 위 '+word+'('+letter(top.midi)+')은 편할 만큼만 이어요');
  }
  if(!lines.length)lines.push(notes.length&&notes.every(n=>n.ok)?'모든 '+word+'을 박자 안에서 잘 맞췄어요':'소리가 들리면 여기에 고칠 곳을 알려 드려요');
  return {lines:lines.slice(0,2),spot};
}
/**
 * 롱톤 · 음 따라 부르기: the note that moved most while held (sd, cent), a note leaning high or low, a note not held.
 * notes: [{midi, ok, held, cents, sd?}] (D.holdResult of each note). {lines, worst (index)|-1}.
 */
function fixHold(notes,{need=4,name=noteName}={}){
  const ns=(notes||[]).map((n,i)=>({...n,i})),lines=[];let worst=-1;
  const wob=ns.filter(n=>fin(n.sd)&&n.sd>=8).sort((a,b)=>b.sd-a.sd)[0];
  const missed=ns.find(n=>!n.ok&&n.sung>0),silent=ns.find(n=>!(n.sung>0));
  const lean=ns.filter(n=>fin(n.cents)&&Math.abs(n.cents)>=12).sort((a,b)=>Math.abs(b.cents)-Math.abs(a.cents))[0];
  if(wob){lines.push(name(wob.midi)+'에서 흔들림이 컸어요 (±'+Math.round(wob.sd)+' cent)');worst=wob.i;}
  if(missed&&lines.length<2){lines.push(name(missed.midi)+'에서는 '+need+'초를 한 번에 잇지 못했어요');if(worst<0)worst=missed.i;}
  if(lean&&lines.length<2&&lean.i!==worst){lines.push(name(lean.midi)+'에서 평균 '+signed(lean.cents)+' cent '+(lean.cents<0?'낮았어요':'높았어요'));if(worst<0)worst=lean.i;}
  if(silent&&lines.length<2){lines.push(name(silent.midi)+'에서는 소리가 들리지 않았어요');if(worst<0)worst=silent.i;}
  if(!lines.length)lines.push(ns.length?'모든 음을 흔들림 없이 이었어요':'소리가 들리면 여기에 고칠 곳을 알려 드려요');
  return {lines:lines.slice(0,2),worst};
}
/** 비브라토: per pitch, whether it showed and how fast and wide; one hint when it was too fast or too narrow.
 * rounds: [{midi, seconds, rate, extent, voiced, cued}]; limits: {minHz, maxHz, extent} (M.VIBRATO). */
function fixVibrato(rounds,{minHz=4,maxHz=7.5,extent=20,name=noteName}={}){
  const rs=rounds||[],lines=[];
  const none=rs.find(x=>x.voiced&&!(x.seconds>0)),fast=rs.find(x=>fin(x.rate)&&x.rate>maxHz),slow=rs.find(x=>fin(x.rate)&&x.rate<minHz),narrow=rs.find(x=>fin(x.extent)&&x.extent<extent);
  if(none)lines.push(name(none.midi)+'에서는 떨림이 보이지 않았어요 · 신호 뒤에 소리를 살짝 흔들어 봐요');
  if(fast&&lines.length<2)lines.push(name(fast.midi)+'의 떨림이 빨랐어요 (1초에 '+fast.rate+'번) · 조금 느긋하게');
  if(slow&&lines.length<2)lines.push(name(slow.midi)+'의 떨림이 느렸어요 (1초에 '+slow.rate+'번)');
  if(narrow&&lines.length<2)lines.push(name(narrow.midi)+'의 떨림 폭이 좁았어요 ('+narrow.extent+' cent)');
  if(!lines.length){const best=rs.filter(x=>x.seconds>0).sort((a,b)=>b.seconds-a.seconds)[0];
    lines.push(best?name(best.midi)+'에서 비브라토를 '+best.seconds+'초 고르게 이었어요':'소리가 들리면 여기에 고칠 곳을 알려 드려요');}
  return {lines:lines.slice(0,2)};
}
/** 사이렌: where a glide broke, or how wide it went without a break. tries: [{value, breaks, flips, both, voiced}]. */
function fixSiren(tries){
  const ts=(tries||[]).map((x,i)=>({...x,i})),lines=[];
  const broke=ts.find(x=>x.voiced&&x.breaks>0),flip=ts.find(x=>x.voiced&&x.flips>0),best=ts.filter(x=>x.voiced&&!x.breaks).sort((a,b)=>b.value-a.value)[0];
  if(broke)lines.push(broke.i+1+'번째에 소리가 '+broke.breaks+'번 끊겼어요 · 끊긴 곳에서 숨을 조금 더 실어 봐요');
  if(flip&&lines.length<2)lines.push(flip.i+1+'번째에 음이 한 번 튀었어요 · 그 높이에서는 더 천천히');
  if(best&&lines.length<2)lines.push(best.i+1+'번째에 '+best.value+'반음을 끊김 없이 이었어요');
  if(!lines.length)lines.push('소리가 들리면 여기에 고칠 곳을 알려 드려요');
  return {lines:lines.slice(0,2)};
}

const api={NAMES,MAJOR,HARMONY,noteName,letter,midiOf,foldTo,signed,rowsFor,rowsAround,yIndex,levelPart,stepOf,harmonyPlan,harmonyKeys,worstPoint,gapSpot,fixScale,fixHold,fixVibrato,fixSiren};

/* ---------- the canvas ---------- */
if(typeof document!=='undefined'&&typeof window!=='undefined'&&window.VZ){
  const C={row:'rgba(255,255,255,.08)',label:'rgba(255,255,255,.4)',labelOn:'#fff',bar:'#ae7aff',barFill:'rgba(174,122,255,.5)',barEdge:'#c9b2f7',melody:'rgba(255,255,255,.13)',
    miss:'rgba(255,194,122,.75)',trail:'#fff',glow:'rgba(174,122,255,.9)',now:'rgba(255,255,255,.32)',tag:'#e3d4ff',spot:'#ffc27a',guide:'rgba(201,178,247,.38)'};
  const FONT='Pretendard,-apple-system,BlinkMacSystemFont,system-ui,sans-serif';
  const raf=f=>(window.requestAnimationFrame||(g=>setTimeout(g,16)))(f);
  /**
   * VZ.pitchLane(host, {rows, targets, mode:'follow'|'sweep'|'fit', span (s shown), nowAt (0–1, follow), from (s, sweep),
   *   tools (html for the top left), reduced}) → {el, set(o), push(t, m), now(t, m), trail(), clear(), level(rms|null),
   *   hint(on), mark(spot|null), freeze(), draw(), destroy()}.
   * targets: [{midi, from, to, kind:'target'|'melody'|'cue'|'glide', state:''|'done'|'miss', fillFrom, fillTo, tag, points}].
   */
  window.VZ.pitchLane=(host,o={})=>{
    const st={rows:[60,62,64],targets:[],mode:'follow',span:6,nowAt:.45,from:0,reduced:false,...o},pts=[];
    let now=0,cur=null,spot=null,lvl=0,shown=-1,pending=0,dead=false,size={w:0,h:0},fit=null,voiced=0;
    host.classList.add('dset-lane');host.dataset.pitchLane='';host.dataset.points='0';host.dataset.on='';host.dataset.mode=st.mode;
    if(st.reduced)host.dataset.reduced='1';
    host.innerHTML='<canvas aria-hidden="true"></canvas>'+(st.tools?'<div class="dset-lane-tools">'+st.tools+'</div>':'')+
      '<span class="dset-lane-mic" data-lane-mic aria-hidden="true" hidden><i class="ph ph-microphone"></i><b><i data-lane-level></i></b></span>';
    const canvas=host.querySelector('canvas'),pill=host.querySelector('[data-lane-mic]'),bar=host.querySelector('[data-lane-level]');
    const measure=()=>{const b=canvas.getBoundingClientRect();size={w:Math.round(b.width),h:Math.round(b.height)};};
    let ro=null;
    if(window.ResizeObserver){ro=new ResizeObserver(es=>{for(const e of es){size={w:Math.round(e.contentRect.width),h:Math.round(e.contentRect.height)};}draw();});ro.observe(canvas);}
    else window.addEventListener('resize',onResize);
    function onResize(){measure();draw();}
    measure();
    function draw(){if(dead||pending)return;pending=raf(()=>{pending=0;paint();});}
    function window_(){
      if(st.mode==='fit'&&fit)return fit;
      if(st.mode==='sweep')return {from:st.from,to:st.from+st.span};
      return {from:now-st.span*st.nowAt,to:now+st.span*(1-st.nowAt)};
    }
    function paint(){
      if(dead)return;
      const w=size.w,h=size.h;if(!w||!h)return;
      const dpr=Math.min(3,window.devicePixelRatio||1),W=Math.round(w*dpr),H=Math.round(h*dpr);
      if(canvas.width!==W||canvas.height!==H){canvas.width=W;canvas.height=H;}
      const g=canvas.getContext('2d');if(!g)return;
      g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,w,h);
      const rows=st.rows,n=rows.length,L=46,R=w-12,T=st.tools||!pill.hidden?56:18,B=h-16,step=(B-T)/n;
      const yOf=m=>Math.max(T+2,Math.min(B-2,B-(yIndex(m,rows)+.5)*step));
      const win=window_(),xOf=t=>L+(t-win.from)/(win.to-win.from)*(R-L);
      const on=new Set(st.targets.filter(t=>t.kind==='target'||t.kind==='row').map(t=>Math.round(t.midi)));
      // Rows and their names (crowded rows name every other one; the targets always).
      g.textBaseline='middle';g.textAlign='left';
      rows.forEach((m,k)=>{
        const y=B-(k+.5)*step;
        g.strokeStyle=C.row;g.lineWidth=1;g.beginPath();g.moveTo(L,Math.round(y)+.5);g.lineTo(w,Math.round(y)+.5);g.stroke();
        if(step<17&&!on.has(m)&&k%2)return;
        g.font=(on.has(m)?'800 ':'700 ')+'12px '+FONT;g.fillStyle=on.has(m)?C.labelOn:C.label;g.fillText(noteName(m),12,y);
      });
      g.save();g.beginPath();g.rect(L-2,0,w-L+2,h);g.clip();
      const ph=Math.max(12,Math.min(28,step*.62));
      const pill_=(x0,x1,y)=>{const r=ph/2,a=Math.min(x0,x1-ph),b=Math.max(x1,a+ph);g.beginPath();g.moveTo(a+r,y-r);g.lineTo(b-r,y-r);g.arc(b-r,y,r,-Math.PI/2,Math.PI/2);g.lineTo(a+r,y+r);g.arc(a+r,y,r,Math.PI/2,Math.PI*1.5);g.closePath();};
      for(const t of st.targets){
        if(t.kind==='glide'&&Array.isArray(t.points)){
          g.save();g.setLineDash([5,5]);g.strokeStyle=C.guide;g.lineWidth=2;g.beginPath();
          t.points.forEach((p,i)=>{const x=xOf(p.t),y=yOf(p.m);if(i)g.lineTo(x,y);else g.moveTo(x,y);});g.stroke();g.restore();continue;
        }
        if(t.kind==='cue'){
          const x=xOf(t.from);if(x<L||x>R)continue;
          g.save();g.setLineDash([3,4]);g.strokeStyle=C.guide;g.lineWidth=1.5;g.beginPath();g.moveTo(x,T-6);g.lineTo(x,B);g.stroke();g.restore();
          if(t.tag){g.font='700 11px '+FONT;g.fillStyle=C.tag;g.textAlign='center';g.fillText(t.tag,Math.min(R-14,x),T-14);g.textAlign='left';}
          continue;
        }
        if(t.kind==='row')continue;
        const x0=xOf(t.from),x1=xOf(t.to);if(x1<L-ph||x0>w+ph)continue;
        const y=yOf(t.midi);
        if(t.kind==='melody'){pill_(x0,x1,y);g.fillStyle=C.melody;g.fill();continue;}
        pill_(x0,x1,y);
        if(t.state==='done'){g.fillStyle=C.barFill;g.fill();}
        else if(fin(t.fillTo)&&t.fillTo>(t.fillFrom??t.from)){
          g.save();pill_(x0,x1,y);g.clip();g.fillStyle=C.barFill;const a=xOf(Math.max(t.from,t.fillFrom??t.from)),b=xOf(Math.min(t.to,t.fillTo));g.fillRect(a,y-ph,Math.max(0,b-a),ph*2);g.restore();pill_(x0,x1,y);
        }
        g.lineWidth=2;g.strokeStyle=t.state==='miss'?C.miss:t.state==='done'?C.barEdge:C.bar;g.stroke();
        if(t.tag){g.font='700 11px '+FONT;g.fillStyle=C.tag;g.textAlign='center';g.fillText(t.tag,Math.max(L+10,Math.min(R-10,(x0+x1)/2)),y-ph/2-9);g.textAlign='left';}
      }
      // My pitch: a white line with a soft purple glow, broken where nothing was heard.
      g.lineJoin='round';g.lineCap='round';g.lineWidth=2.5;g.strokeStyle=C.trail;g.shadowColor=C.glow;g.shadowBlur=10;
      g.beginPath();let open=false;
      for(const p of pts){
        if(p.t<win.from-.2||p.t>win.to+.2||!fin(p.m)){open=false;continue;}
        const x=xOf(p.t),y=yOf(p.m);if(open)g.lineTo(x,y);else{g.moveTo(x,y);open=true;}
      }
      g.stroke();g.shadowBlur=0;
      if(spot&&fin(spot.t)&&fin(spot.m)){
        const x=xOf(spot.t),y=yOf(spot.m);
        g.save();g.setLineDash([3,3]);g.strokeStyle=C.spot;g.lineWidth=1.5;g.beginPath();g.arc(x,y,22,0,Math.PI*2);g.stroke();g.restore();
        if(spot.text){g.font='700 12px '+FONT;g.fillStyle=C.spot;const tw=g.measureText(spot.text).width,tx=Math.max(L,Math.min(R-tw,x-tw/2)),ty=y+36>B?y-34:y+34;g.fillStyle='rgba(16,10,25,.82)';g.beginPath();g.roundRect?g.roundRect(tx-5,ty-10,tw+10,20,6):g.rect(tx-5,ty-10,tw+10,20);g.fill();g.fillStyle=C.spot;g.fillText(spot.text,tx,ty);}
      }
      g.restore();
      if(st.mode!=='fit'){
        const x=xOf(now);
        if(x>=L-1&&x<=R+1){
          g.strokeStyle=C.now;g.lineWidth=1.5;g.beginPath();g.moveTo(Math.round(x)+.5,6);g.lineTo(Math.round(x)+.5,h-6);g.stroke();
          if(cur!=null&&fin(cur)){
            const y=yOf(cur);
            if(!st.reduced){g.fillStyle='rgba(174,122,255,.35)';g.beginPath();g.arc(x,y,11,0,Math.PI*2);g.fill();}
            g.fillStyle='#fff';g.shadowColor=C.glow;g.shadowBlur=st.reduced?0:8;g.beginPath();g.arc(x,y,6,0,Math.PI*2);g.fill();g.shadowBlur=0;
          }
        }
      }
    }
    const lane={el:host,
      set(next){Object.assign(st,next||{});if(next&&'mode' in next)host.dataset.mode=st.mode;draw();return lane;},
      /** One reading: t (s on the lane's clock), m (MIDI with its fraction, already folded where the exercise folds; null = none). */
      push(t,m){const v=m!=null&&fin(m)?m:null;if(pts.length&&t<pts.at(-1).t)return lane;pts.push({t,m:v});if(v!=null){voiced++;host.dataset.points=String(voiced);}if(pts.length>4000)pts.splice(0,1000);return lane;},
      now(t,m=null){now=t;cur=m!=null&&fin(m)?m:null;host.dataset.on=cur!=null?'1':'';draw();return lane;},
      trail:()=>pts.map(p=>({...p})),
      clear(){pts.length=0;voiced=0;cur=null;spot=null;host.dataset.points='0';host.dataset.on='';draw();return lane;},
      load(trail){pts.length=0;voiced=0;for(const p of trail||[]){pts.push({t:p.t,m:p.m});if(p.m!=null)voiced++;}host.dataset.points=String(voiced);draw();return lane;},
      /** The mic pill: the level (smoothed) while the mic is open; null hides it. Writes only when the bar moves. */
      level(rms){
        if(rms==null){if(!pill.hidden){pill.hidden=true;draw();}return lane;}
        if(pill.hidden){pill.hidden=false;draw();}
        lvl=lvl*.7+levelPart(rms)*.3;const part=Math.round(lvl*50)*2;
        if(part!==shown){shown=part;bar.style.width=part+'%';host.dataset.level=String(part);}
        return lane;
      },
      hint(on){pill.dataset.low=on?'1':'';return lane;},
      mark(s){spot=s&&fin(s.t)&&fin(s.m)?s:null;host.dataset.spot=spot?'1':'';draw();return lane;},
      /** Show everything at once (the result screen): the whole time of the targets and the trail, no now line. */
      freeze(){
        const ts=[...st.targets.filter(t=>fin(t.from)).flatMap(t=>[t.from,fin(t.to)?t.to:t.from]),...pts.filter(p=>p.m!=null).map(p=>p.t)];
        const a=ts.length?Math.min(...ts):0,b=ts.length?Math.max(...ts):1;fit={from:a-.25,to:Math.max(a+1,b)+.25};st.mode='fit';host.dataset.mode='fit';cur=null;host.dataset.on='';
        // Frozen: painted now (nothing moves on it, so it does not wait for a frame).
        if(!size.w)measure();paint();return lane;
      },
      draw,
      destroy(){dead=true;ro?.disconnect();window.removeEventListener('resize',onResize);}};
    draw();
    return lane;
  };
}
return api;
});
