/* 오늘의 연습 — the doing screen (dark), ONE pattern for every step of a set: a top bar with the set's progress, the
 * step's name small, one big line saying what to do now, one line of why, the answer as a WORD first ("그대로 유지!")
 * with the number small, one big button, and 다시 / 건너뛰기 under it.
 * What is in a set and how its result is kept: app/daily-set-model.js. The session, its clock and its storage belong to
 * app/practice-set.js, which mounts this screen for the step in hand and gets back done / skipped with what was
 * measured:  VZ.dailySetRunner.mount(host, ctx) → {destroy()}.
 * Modes (VzipDailySet.modeOf): timed (목 풀기) · breath (호흡) · follow (the app plays a pattern, then your turn) ·
 * hold (reference note + the 연습 따라 하기 pitch reader VZ.guidedDetectPitch + hold time; a timer when the mic is not
 * available) · take (연습 전후 30초 녹음, VZ.media.capture) · free (the person's own step on the set's wall clock) ·
 * voice (① 보이스 체크 30초: a link to the 30-second check, app/voice-check.js; the set's clock never runs on it) ·
 * guide (따라 하기, a set of one step: a hand-reviewed video with the mic off and the clock only while it plays, then
 * 혼자 해 보기 on a timer with the tuner where the exercise has one; the metronome where its text names a beat).
 * The measuring exercises of 기본기 단계 (app/daily-measure-model.js has their numbers): hiss (“스~” 길게: the length of
 * one “스~”, on a stopwatch the person stops with the big button, with or without the mic; the mic, when allowed, only
 * adds how evenly it went) · rhythm (“타” 따라 하기: listen to a bar, say it back on the next; the distance from the beat) ·
 * vibrato (롱톤 비브라토: 8 seconds, straight then vibrato on the cue) · scale (스케일 따라 부르기: hear it, sing it back
 * to the beat; the key rises a round at a time) · siren (사이렌: a glide up and back down). Each ends on its own result screen (word first,
 * numbers small, 다음으로) and puts its `measures` in its result; without the mic (all but hiss, which still keeps its
 * time) they run on a timer and measure nothing.
 * harmony (화음 넣어 부르기, 3도 위: a second voice over a short melody; judged like the scale, NO measures).
 * The note modes (hold · scale · siren · vibrato · harmony) draw the 음높이 선 (app/pitch-lane.js): the target bars, my pitch
 * (folded to the note's octave where the reading folds) and a mic pill; above it 이렇게 불러요 with the syllable big
 * and the note to sing. Their result screens show the line again (결과 다시 보기) with "여기를 고쳐 봐요" — held in
 * memory on this screen only, never in a result, its measures or anything saved.
 * 곡 맞춤 (app/song-fit-model.js, 2026-12-06): a step made from a song carries `fit`; VzipSongFit.apply makes the exercise
 * to it once the comfortable range is known (사이렌 fitRange · 지속음 fixed/labels · 스케일 fitScale · 호흡 outs · 리듬
 * fitRhythm) and says why in a green line. Its measures are the song's (fit.tag 'song'): no 기준 통과 word on them.
 * Nothing here is analysed later or uploaded: the mic is only read live on this screen, and no audio is kept. */
(()=>{
'use strict';
const V=window.VZ,D=window.VzipDailySet,L=window.VzipLevels,M=window.VzipDailyMeasure,SF=window.VzipSongFit||null;
if(!V||!D||typeof document==='undefined')return;
const esc=V.esc;
const hz=midi=>440*2**((midi-69)/12);
const audioSession=type=>{try{if(navigator.audioSession)navigator.audioSession.type=type;}catch{}};
const mmss=sec=>{sec=Math.max(0,Math.floor(sec));return Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0');};
const countdown=left=>(left<0?'+':'')+mmss(Math.abs(left<0?Math.floor(-left):Math.ceil(left)));
const text=(node,value)=>{if(node&&node.textContent!==value)node.textContent=value;};
const TRY_SECONDS=20,LISTEN=1.2,CHEER=.9;
/** The modes that listen through the mic (asked once, a timer without it). hiss (“스~” 길게) is a stopwatch either way:
 * the mic only adds how evenly it was breathed out. */
const MIC_MODES=['hold','hiss','rhythm','vibrato','scale','siren','harmony'];
/** How long a voice can stay unheard (or very quiet) on the singer's turn before the one hint line says why (s). */
const HUSH=1.5;

/* ---------- sound: reference notes and small cues (created inside the tap, for iPhone Safari) ---------- */
/* 기준음 소리 (설정 › 연습): the piano (app/piano.js, the default) or 맑은 소리 — this sine, exactly as before. The piano
 * gets the same note, time, length and level; until its files are decoded it plays this sine itself. `pure` keeps a
 * small cue (r.cue) a sine either way, like the metronome clicks and the “타” of 리듬. */
const PIANO=window.VzipPiano||null;
function tones(){
  const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)return null;
  let ctx;try{ctx=new Audio();}catch{return null;}
  const sources=new Set();PIANO?.warm();
  return {ctx,
    play(midi,delay,dur,level=.16,pure=false){
      try{
        if(!pure&&PIANO?.usePiano()){const n=PIANO.play(ctx,midi,{when:ctx.currentTime+delay,dur,level});sources.add(n);PIANO.onEnd(n,()=>sources.delete(n));return;}
        const at=ctx.currentTime+delay,o=ctx.createOscillator(),g=ctx.createGain();o.type='sine';o.frequency.value=hz(midi);
        g.gain.setValueAtTime(0,at);g.gain.linearRampToValueAtTime(level,at+.03);g.gain.setValueAtTime(level,Math.max(at+.03,at+dur-.08));g.gain.linearRampToValueAtTime(0,at+dur);
        o.connect(g).connect(ctx.destination);sources.add(o);o.onended=()=>{sources.delete(o);try{o.disconnect();g.disconnect();}catch{}};o.start(at);o.stop(at+dur+.02);
      }catch{}
    },
    /** A short sound at an absolute time of this context (the clicks and “타” of 리듬). */
    at(time,freq,dur,level=.14,type='sine'){
      try{
        const o=ctx.createOscillator(),g=ctx.createGain();o.type=type;o.frequency.value=freq;
        g.gain.setValueAtTime(0,time);g.gain.linearRampToValueAtTime(level,time+.004);g.gain.linearRampToValueAtTime(0,time+dur);
        o.connect(g).connect(ctx.destination);sources.add(o);o.onended=()=>{sources.delete(o);try{o.disconnect();g.disconnect();}catch{}};o.start(time);o.stop(time+dur+.02);
      }catch{}
    },
    stop(){for(const o of sources){try{o.stop();}catch{}}sources.clear();},
    close(){this.stop();try{ctx.close().catch(()=>{});}catch{}}
  };
}
/* ---------- mic: the pitch reader of 연습 따라 하기 ---------- */
async function openMic(){
  const md=navigator.mediaDevices;
  if(!md?.getUserMedia||!V.guidedDetectPitch)throw Object.assign(Error('이 브라우저에서는 마이크를 쓸 수 없어요.'),{name:'NotSupportedError'});
  let stream,ctx;
  try{
    try{stream=await md.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});}
    catch(error){if(error.name!=='OverconstrainedError'&&error.name!=='TypeError')throw error;stream=await md.getUserMedia({audio:true});}
    const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)throw Error('소리를 읽을 수 없어요.');
    ctx=new Audio();await ctx.resume();
    const source=ctx.createMediaStreamSource(stream),analyser=ctx.createAnalyser();analyser.fftSize=4096;source.connect(analyser);
    const data=new Float32Array(analyser.fftSize),grab=()=>{analyser.getFloatTimeDomainData(data);return ctx.currentTime;};
    let lastIdx=null;
    return {ctx,
      read(){grab();return V.guidedDetectPitch(data,ctx.sampleRate);},
      /** The level (RMS) of the window read last (`fresh`: read a new window first, for the mic pill): why a note was
       * not heard (too quiet, or nothing at all). */
      level(fresh=false){if(fresh)grab();let q=0;for(let i=0;i<data.length;i++)q+=data[i]*data[i];return Math.sqrt(q/data.length);},
      /** The pitch of the last ~43 ms with its time on this context's clock: {t, hz|null} (비브라토 needs a short window).
       * 2048 samples, unless half of that is shorter than the lowest period looked for (a high sample rate): then the
       * whole window, so a low note is still heard. The time is the middle of the samples read. */
      pitch(){const end=grab(),sr=ctx.sampleRate,low=V.guidedDetectPitch.FMIN||55,n=Math.min(data.length,2*(Math.ceil(sr/low)+2)<=2048?2048:data.length);return {t:end-n/2/sr,hz:V.guidedDetectPitch(data.subarray(data.length-n),sr)||null};},
      /** The level of every 5 ms since the last call: [{t (its end, s), rms, d}] (호흡 · 리듬). */
      frames(){
        const end=grab(),sr=ctx.sampleRate,N=data.length,hop=Math.max(1,Math.round(sr*(M?.RHYTHM.frame||.005))),endIdx=Math.round(end*sr),startIdx=endIdx-N,out=[];
        let e=Math.ceil((startIdx+hop)/hop)*hop;if(lastIdx!=null)e=Math.max(e,lastIdx+hop);
        for(;e<=endIdx;e+=hop){let q=0;const a=e-hop-startIdx;for(let i=a;i<a+hop;i++)q+=data[i]*data[i];out.push({t:e/sr,rms:Math.sqrt(q/hop),d:hop/sr});lastIdx=e;}
        return out;
      },
      close(){stream.getTracks().forEach(t=>t.stop());try{source.disconnect();analyser.disconnect();}catch{}try{ctx.close().catch(()=>{});}catch{}}};
  }catch(error){stream?.getTracks().forEach(t=>t.stop());try{ctx?.close().catch(()=>{});}catch{}throw error;}
}
/** Cents from the target, folded to the nearest octave: the same note an octave apart counts as that note. */
const centsFrom=(frequency,midi)=>{if(!frequency)return null;const c=1200*Math.log2(frequency/hz(midi));return Math.round(((c+600)%1200+1200)%1200-600);};
/** Which octave the note was really sung in (0 = as played, −1 = an octave under): kept with a held note, so 음역 in
 * 기본기 단계 counts the note that was sung, not the folded one. */
const octaveFrom=(frequency,midi)=>frequency?Math.round(Math.log2(frequency/hz(midi))):0;
/** A frequency as a MIDI number with its fraction (사이렌 · 스케일 keep the pitch as sung, not folded). */
const midiOf=frequency=>frequency?Math.round((69+12*Math.log2(frequency/440))*100)/100:null;

/* ---------- the pitch lane (app/pitch-lane.js) and the block above it ---------- */
const PL=window.VzipPitchLane||null;
/** The syllable as it is shown big (“아~” → 아). */
const sungAs=v=>String(v||'').replace(/~+$/,'').trim();
/** 이렇게 불러요 with the syllable big, the note to sing big on the right with where it is (2 / 5). `note` is HTML.
 * Left out for an exercise without a syllable. */
const singHead=({syllable='',note='',of=''})=>!syllable?'':'<div class="dset-sing" data-run-sing><p class="dset-sing-say"><small>이렇게 불러요</small><strong data-run-syllable>'+esc(syllable)+'</strong></p>'+
  '<p class="dset-sing-note"><strong data-run-note>'+note+'</strong><small data-run-of>'+esc(of)+'</small></p></div>';
const againChip='<button type="button" class="dset-chip dset-lane-chip" data-run-again><i class="ph ph-speaker-high" aria-hidden="true"></i>음 다시 듣기</button>';
const enoughChip='<button type="button" class="dset-chip dset-lane-chip" data-run-enough><i class="ph ph-hand" aria-hidden="true"></i>여기까지 할게요</button>';

/* ---------- engines: what happens inside one step ---------- */
const dots=(n,at,done)=>'<ol class="dset-dots" data-run-dots aria-hidden="true">'+Array.from({length:n},(_,i)=>'<li class="'+(i<done?'is-done':i===at?'is-now':'')+'"></li>').join('')+'</ol>';
const ring='<div class="dset-ring"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="dset-ring-bg" cx="60" cy="60" r="52"/><circle class="dset-ring-fg" data-run-ring cx="60" cy="60" r="52" pathLength="100" stroke-dasharray="100" stroke-dashoffset="100"/></svg><strong data-run-count></strong></div>';
function setRing(r,part){const c=r.q('[data-run-ring]');if(c)c.style.strokeDashoffset=String(Math.max(0,Math.min(100,100-part*100)));}
function setDots(r,at,done){r.host.querySelectorAll('[data-run-dots] li').forEach((li,i)=>{li.className=i<done?'is-done':i===at?'is-now':'';});}

const ENGINES={
  /* 목 풀기: a line to follow and a countdown, step by step. */
  timed(r){
    const steps=r.e.steps;let i=0,left=steps[0].seconds,done=0;
    const paint=()=>{text(r.q('[data-run-count]'),String(Math.max(0,Math.ceil(left))));setRing(r,1-left/steps[i].seconds);setDots(r,i,done);
      r.sub((i+1)+' / '+steps.length+' · '+Math.max(0,Math.ceil(left))+'초 남았어요');};
    return {say:()=>steps[i].text,stage:()=>ring+dots(steps.length,0,0),
      ready(){text(r.q('[data-run-count]'),String(steps[0].seconds));r.word('준비되면 시작해요','wait');r.sub(steps.length+'가지를 차례로 해요');},
      start(){i=0;left=steps[0].seconds;done=0;r.say(steps[0].text);r.word('천천히 따라 해요','go');paint();},
      tick(dt){
        left-=dt;
        if(left<=0){done++;i++;
          if(i>=steps.length){i=steps.length-1;left=0;paint();return r.complete({mode:'timed',parts:done});}
          left=steps[i].seconds;r.say(steps[i].text);r.cue();
        }
        paint();
      },
      result:()=>({mode:'timed',parts:done})};
  },
  /* 호흡: in for `inhale`, out on "스~" for a longer count each round. Paced, not measured: the measured “스~” is the
   * hiss mode below (“스~” 길게). */
  breath(r){
    const e=r.e,outs=e.outs;let k=0,phase='in',left=e.inhale,done=0,longest=0;
    const length=()=>phase==='in'?e.inhale:phase==='out'?outs[k]:e.rest;
    const line=()=>phase==='in'?'코로 천천히 들이쉬어요':phase==='out'?'“'+e.sound+'” 고르게 내쉬어요':'편하게 쉬어요';
    const paint=()=>{
      const part=1-left/length(),size=phase==='in'?.55+.45*part:phase==='out'?1-.45*part:.55,orb=r.q('[data-run-orb]');
      if(orb){orb.style.transform=r.reduced?'':'scale('+size.toFixed(3)+')';orb.dataset.phase=phase;}
      const bar=r.q('[data-run-breath]');if(bar)bar.style.width=Math.round((phase==='in'?part:phase==='out'?1-part:0)*100)+'%';
      text(r.q('[data-run-count]'),String(Math.max(0,Math.ceil(left))));
      r.word(phase==='in'?'들이쉬기':phase==='out'?'내쉬기':'쉬기',phase==='out'?'go':'wait');
      r.sub((k+1)+' / '+outs.length+'번째 · 이번에는 '+outs[k]+'초 내쉬어요');
    };
    return {say:line,stage:()=>'<div class="dset-breath"><div class="dset-orb-box"><i class="dset-orb" data-run-orb data-phase="in" aria-hidden="true"></i><strong data-run-count></strong></div><div class="dset-breath-bar" aria-hidden="true"><i data-run-breath></i></div></div>',
      ready(){text(r.q('[data-run-count]'),String(e.inhale));r.word('준비되면 시작해요','wait');r.sub(e.inhale+'초 들이쉬고 '+outs[0]+'초부터 '+outs.at(-1)+'초까지 늘려 가요');},
      start(){k=0;phase='in';left=e.inhale;done=0;longest=0;r.say(line());paint();},
      tick(dt){
        left-=dt;
        if(left<=0){
          if(phase==='in')phase='out';
          else if(phase==='out'){done++;longest=Math.max(longest,outs[k]);if(k>=outs.length-1){left=0;paint();return r.complete({mode:'breath',rounds:done,longestOut:longest});}phase='rest';}
          else{phase='in';k++;}
          left=length();r.say(line());r.cue(phase==='out'?1:0);
        }
        paint();
      },
      result:()=>({mode:'breath',rounds:done,...(longest?{longestOut:longest}:{})})};
  },
  /* 립트릴 5음: the app plays the pattern, then it is your turn; the key moves a semitone each time. */
  follow(r){
    const e=r.e,base=Math.min(D.baseNote(r.comfort),r.comfort.high-7),listen=e.pattern.length*e.beat+.3;let k=0,phase='listen',left=listen,done=0;
    const play=()=>{e.pattern.forEach((o,i)=>r.tone(base+e.keys[k]+o,.05+i*e.beat,e.beat*.9));};
    const paint=()=>{
      text(r.q('[data-run-count]'),phase==='listen'?'♪':String(Math.max(0,Math.ceil(left))));setRing(r,1-left/(phase==='listen'?listen:e.sing));setDots(r,k,done);
      r.word(phase==='listen'?'들어 보세요':'따라 해요',phase==='listen'?'wait':'go');
      r.sub((k+1)+' / '+e.keys.length+' · '+D.noteName(base+e.keys[k])+'에서 시작해요');
    };
    return {say:()=>e.text,stage:()=>ring+dots(e.keys.length,0,0),
      ready(){text(r.q('[data-run-count]'),'♪');r.word('준비되면 시작해요','wait');r.sub('한 번 들려 드리고, 이어서 따라 해요');},
      start(){k=0;done=0;phase='listen';left=listen;play();paint();},
      resume(){phase='listen';left=listen;play();paint();},
      tick(dt){
        left-=dt;
        if(left<=0){
          if(phase==='listen'){phase='sing';left=e.sing;}
          else{done++;if(k>=e.keys.length-1){left=0;paint();return r.complete({mode:'follow',parts:done});}k++;phase='listen';left=listen;play();}
        }
        paint();
      },
      result:()=>({mode:'follow',parts:done})};
  },
  /* 발성 롱톤 · 음 따라 부르기: hear a note, then hold it inside the tolerance for `hold` seconds. Without a mic the
   * same notes run on a timer and nothing is measured (result.timer).
   * With the mic each note keeps {ok, held, accuracy, cents, sd (how much the pitch moved during the hold, cent),
   * octave?}, and the step's result carries `measures` for 기본기 단계 (VzipLevels.fromHold: 음정 · 지속음 · 음역).
   * The pitch lane shows the note as a bar that fills while it is held, the voice folded to the note's octave; the
   * result screen shows each note's line again (kept in memory on this screen only). */
  hold(r){
    const e=r.e,notes=D.notesFor(e,r.comfort,r.ctx.session.date),need=e.hold,tol=e.tolerance,out=[],takes=[];
    let i=0,phase='listen',left=LISTEN,h=D.holdStart(),tried=0,lt=0,end=null;
    const mic=()=>!!r.mic||(r.state==='result'&&!!r.wasMic);
    const play=()=>r.tone(notes[i],.05,LISTEN-.1);
    const rowsOf=k=>PL?PL.rowsAround(notes[k]):[];
    /** The note in hand as a bar on the lane: from the singer's turn, as long as is still needed; full once held. */
    const bar=()=>{
      const t={midi:notes[i],from:LISTEN,kind:'target'};
      if(end!=null)return {...t,to:Math.max(LISTEN+.5,end),state:'done'};
      if(!r.mic)return {...t,to:LISTEN+need+2,fillTo:phase==='sing'?lt:-1};
      return {...t,to:Math.max(LISTEN+need+.5,lt+Math.max(0,need-h.held)+.3),fillFrom:lt-h.held,fillTo:h.held>0?lt:-1};
    };
    const lane=(m=null)=>{r.lane?.set({targets:[bar()]});r.lane?.now(lt,m);};
    const next=()=>{
      const tags=D.noteTags?.(e,i)||{},res=r.mic?{midi:notes[i],...tags,...D.holdResult(h)}:{midi:notes[i],...tags};
      out.push(res);
      if(r.mic)takes.push({label:D.noteName(notes[i]),rows:rowsOf(i),targets:[{midi:notes[i],from:LISTEN,to:Math.max(LISTEN+.5,end??lt),kind:'target',state:res.ok?'done':'miss'}],trail:r.lane?.trail()||[]});
      if(i>=notes.length-1)return finish();
      i++;h=D.holdStart();tried=0;phase='listen';left=LISTEN;lt=0;end=null;r.lane?.clear().set({rows:rowsOf(i)});play();
    };
    const result=()=>{
      const sung=out.reduce((n,x)=>n+(x.sung||0),0),inside=out.reduce((n,x)=>n+(x.sung||0)*(x.accuracy||0)/100,0);
      const measures=mic()&&L?.fromHold?L.fromHold(e,out):[];
      return {mode:'hold',...(mic()?{}:{timer:true}),parts:out.length,notes:out.slice(),...(mic()?{holdSeconds:Math.round(out.reduce((n,x)=>n+Math.min(need,x.held||0),0)*10)/10,
        accuracy:sung>0?Math.round(inside/sung*100):null}:{}),...(measures.length?{measures}:{})};
    };
    /** With the mic: the notes held on a result screen with each note's line again; without it the step just ends. */
    const finish=()=>{
      if(!mic())return r.complete(result());
      const res=result(),ok=out.filter(x=>x.ok).length,heard=out.some(x=>x.sung>0),fix=PL?PL.fixHold(out,{need,name:D.noteName}):{lines:[],worst:-1};
      const v=heard?verdict(e.measure?.[0],res.measures):null;
      r.say('한 음을 '+need+'초씩 흔들림 없이 이은 음');
      if(v)sayVerdict(r,v);
      else r.word(!heard?'소리가 들리지 않았어요':ok===out.length?'모두 이었어요':ok+' / '+out.length+'음 이었어요',heard&&ok/out.length>=.8?'exact':'wait');
      r.sub(heard?'':'휴대폰을 입에서 한 뼘쯤 두고 다시 해 봐요');
      const shown=takes.map((t,k)=>{const n=out[k],w=PL&&Number.isFinite(n?.sd)&&n.sd>=8?PL.worstPoint(t.trail,n.midi,{from:LISTEN}):null;return {...t,spot:w?{...w,text:'흔들림 ±'+Math.round(n.sd)+' cent'}:null};});
      r.showResult(resultHtml({big:ok+' / '+out.length,unit:'음',close:v,lines:res.accuracy!=null?['맞은 시간 '+res.accuracy+'% · 이은 시간 '+res.holdSeconds+'초']:[],
        note:'한 옥타브 위나 아래로 불러도 맞은 것으로 쳐요. 소리는 이 화면에서만 듣고, 녹음하거나 저장하지 않아요.'}),{takes:shown,pick:fix.worst>=0?fix.worst:shown.length-1,fix:fix.lines});
    };
    const paint=(cents,hint='',m=null)=>{
      text(r.q('[data-run-note]'),D.noteName(notes[i]));text(r.q('[data-run-of]'),(i+1)+' / '+notes.length);text(r.q('[data-run-syllable]'),sungAs(D.syllableOf(e,i)));
      lane(m);
      if(phase==='listen'){r.word('들어 보세요','wait');r.sub((i+1)+' / '+notes.length+' · '+(e.labels?.[i]||D.noteName(notes[i]))+(e.vowels?' · “'+D.syllableOf(e,i)+'”':''));return;}
      if(phase==='cheer'){r.word(r.mic?'좋아요!':'다음 음으로 가요','exact');return;}
      if(!r.mic){r.word('“'+(D.syllableOf?.(e,i)||e.syllable)+'” 이어요','go');r.sub((i+1)+' / '+notes.length+' · '+Math.max(0,Math.ceil(left))+'초 · 마이크 없이 타이머로 해요');return;}
      const w=D.word(cents,tol);r.word(w.text,w.key);
      r.sub(hint||(cents==null?'':(cents>0?'+':'')+cents+' cent · ')+h.held.toFixed(1)+' / '+need+'초');
    };
    const reset=()=>{h=D.holdStart();tried=0;phase='listen';left=LISTEN;lt=0;end=null;r.lane?.clear().set({rows:rowsOf(i)});};
    return {say:()=>e.text,
      head:()=>singHead({syllable:sungAs(D.syllableOf(e,0)),note:esc(D.noteName(notes[0])),of:'1 / '+notes.length}),
      stage:()=>'<div class="dset-pitch"><div data-run-lane></div>'+
        // A stated rule, not a silent one: the reading is folded to the nearest octave (centsFrom).
        '<p class="dset-rule" data-run-rule'+(['denied','off'].includes(r.ctx.mic())?' hidden':'')+'>한 옥타브 위나 아래로 불러도 맞은 것으로 쳐요</p></div>',
      micWhy:'음이 맞는지 바로 알려 드리려고 소리를 들어요. 이 화면에서만 듣고, 녹음하거나 저장하지 않아요.',
      ready(){r.word('준비되면 시작해요','wait');r.sub('음 '+notes.length+'개 · 한 음에 '+need+'초씩'+(r.ctx.mic()==='denied'||r.ctx.mic()==='off'?' · 마이크 없이 타이머로 해요':''));},
      bind(){
        r.mountLane({rows:rowsOf(0),targets:[bar()],mode:'follow',span:6,nowAt:.45,tools:againChip});
        r.q('[data-run-again]')?.addEventListener('click',()=>{if(r.state==='doing'||r.state==='ready'){r.audio('playback');r.tone(notes[i],.05,LISTEN-.1);}});
        lane();
      },
      start(){i=0;out.length=0;takes.length=0;reset();const rule=r.q('[data-run-rule]');if(rule)rule.hidden=!r.mic;play();paint(null);},
      resume(){reset();play();paint(null);},
      tick(dt){
        lt+=dt;
        if(phase==='listen'){left-=dt;if(left<=0){phase='sing';left=need+2;r.quietFor=0;}return paint(null);}
        if(phase==='cheer'){left-=dt;if(left<=0)return next();return paint(0);}
        if(!r.mic){left-=dt;if(left<=0){phase='cheer';end=lt;left=CHEER;r.cue(1);}return paint(null);}
        const heard=r.mic.read(),cents=centsFrom(heard,notes[i]),hint=r.hush(heard,dt),m=heard&&PL?PL.foldTo(PL.midiOf(heard),notes[i]):null;
        r.lane?.push(lt,m);
        D.holdTick(h,cents,dt,{tolerance:tol,need,octave:octaveFrom(heard,notes[i])});tried+=dt;
        if(h.ok){phase='cheer';end=lt;left=CHEER;r.cue(1);return paint(0);}
        if(tried>=TRY_SECONDS){end=lt;return next();}
        paint(cents,hint,m);
      },
      result};
  },
  /* 연습 전후 30초 녹음: the ordinary recorder engine; saved by the set screen as a practice recording. */
  take(r){
    const st=r.st,song=V.song?.(st.songId),limit=D.TAKE_SECONDS;let capture=null,saving=false;
    const level=v=>{const el=r.q('[data-run-level]');if(el)el.style.width=Math.round(Math.min(1,v*1.6)*100)+'%';};
    const finish=async()=>{
      if(!capture||saving)return;saving=true;const c=capture;capture=null;r.stopLoop();
      r.word('녹음을 저장하는 중이에요','wait');r.primary.disabled=true;
      try{const res=await c.stop();const id=await r.ctx.saveTake(st,res);if(r.dead)return;st.mediaIds=[id];r.complete({mode:'take',seconds:res.durationSeconds});}
      catch(error){saving=false;if(r.dead)return;r.primary.disabled=false;r.state='ready';r.paintState();r.word('녹음을 저장하지 못했어요','low');r.sub(String(error.message||'다시 해 보거나 건너뛰어 주세요.'));}
    };
    return {custom:true,say:()=>(song?song.title+' ':'')+'한 구절을 '+limit+'초 안으로 불러요',
      stage:()=>'<div class="dset-take"><strong class="dset-take-time" data-run-count>0:'+limit+'</strong><div class="dset-holdbar" aria-hidden="true"><i data-run-level></i></div></div>',
      ready(){r.word(st.slot==='after'?'처음과 같은 구절을 불러요':'준비되면 녹음해요','wait');r.sub((st.phrase?'부를 곳 · '+st.phrase+' · ':'')+'녹음 길이는 연습 시간에 더하지 않아요');},
      primaryText:state=>state==='doing'?'녹음 끝내기':'녹음 시작',
      async begin(){
        r.primary.disabled=true;r.audio('play-and-record');
        try{capture=await V.media.capture({onLevel:level});}
        catch(error){
          r.primary.disabled=false;if(r.dead)return;
          if(error.code==='denied')r.ctx.setMic('denied');
          r.audio('auto');r.word(error.code==='denied'?'마이크를 쓸 수 없어요':'녹음을 시작하지 못했어요','low');r.sub((error.message||'')+' 건너뛰고 연습을 이어 갈 수 있어요.');return;
        }
        if(r.dead||r.state!=='ready'){capture.cancel();capture=null;return;}
        r.primary.disabled=false;capture.start();r.state='doing';r.paintState();r.word('녹음하고 있어요','go');r.startLoop();
      },
      press(){if(capture&&capture.seconds()>=1)finish();},
      tick(){if(!capture)return;const sec=capture.seconds();text(r.q('[data-run-count]'),mmss(Math.max(0,limit-sec)));r.sub('최대 '+limit+'초 · 다 부르면 끝내기를 눌러요');if(sec>=limit)finish();},
      cancel(){if(capture){const c=capture;capture=null;try{c.cancel();}catch{}}},
      result:()=>({mode:'take'})};
  },
  /* ① 보이스 체크 30초: one button opens the check (ctx.voiceCheck); it comes back here when the check saves (then the
   * step is done, app/practice-set.js) or is left. The set's clock is never started here: the check keeps its own time. */
  voice(r){
    return {custom:true,say:()=>'30초 보이스 체크로 오늘 목 상태를 남겨요',
      stage:()=>'<div class="dset-voice" data-run-voice><p class="dset-rule">이 단계는 오늘의 연습 시간에 넣지 않아요. 보이스 체크 시간은 보이스 체크 기록에만 들어가요.</p></div>',
      ready(){r.word('준비되면 시작해요','wait');r.sub('목 상태가 1–2점이면 오늘 곡 과제를 소리 없이 하는 것으로 바꿔요');},
      primaryText:()=>'보이스 체크 시작',
      begin(){r.ctx.voiceCheck?.();},
      press(){},
      result:()=>({mode:'voice-check'})};
  },
  /* The person's own step (a goal, a song section, a homework): the set's wall clock against the planned minutes. */
  free(r){
    const st=r.st;
    const paint=()=>{
      const target=st.minutes*60,sec=r.ctx.elapsed(),left=target-sec,over=left<0;
      text(r.q('[data-clock]'),countdown(left));
      text(r.q('[data-clock-sub]'),over?'목표 '+st.minutes+'분 지남 · 연습 '+mmss(sec):'남음 · 목표 '+st.minutes+'분');
      r.q('.dset-clock')?.classList.toggle('is-over',over);setRing(r,Math.min(1,sec/Math.max(1,target)));
    };
    // 곡에 적용하기 says its 가사·표현 task (app/daily-set-model.js APPLY_TASKS); the song is in the name line above.
    return {wall:true,say:()=>D.applyInfo?.(st)?.name||D.shortTitle(st),
      stage:()=>'<div class="dset-ring dset-clock" role="timer" aria-label="단계 타이머"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="dset-ring-bg" cx="60" cy="60" r="52"/><circle class="dset-ring-fg" data-run-ring cx="60" cy="60" r="52" pathLength="100" stroke-dasharray="100" stroke-dashoffset="100"/></svg><strong data-clock>0:00</strong></div>'+
        '<p class="dset-clock-sub" data-clock-sub></p><div class="dset-helper" data-run-helper>'+(r.ctx.helper?.(st)||'')+'</div>',
      bind(){r.ctx.bindHelper?.(r.host,st);},
      ready(){paint();r.word(r.ctx.elapsed()>0?'이어서 해요':'준비되면 시작해요','wait');r.sub('');},
      start(){r.word('하고 있어요','go');paint();},resume(){r.word('하고 있어요','go');paint();},
      primaryText:state=>state==='doing'?'다 했어요':state==='paused'?'계속하기':'시작하기',
      tick:paint,paint,result:()=>({mode:'free'})};
  }
};

/* ---------- the measuring exercises of 기본기 단계: 호흡 · 리듬 · 비브라토 ---------- */
/** The result screen of a measuring exercise: a number with its unit, small lines, one plain note. With `close` (a
 * verdict(), 2026-11-30) the word above it (기준 통과! · 거의 다 왔어요 · 조금 더) is the big line and the number is
 * small, followed by how close the best of today (and so far) is to the next step. */
function resultHtml({big='',unit='',lines=[],note='',close=null}){
  return '<div class="dset-result" data-run-result'+(close?' data-verdict="'+esc(close.key)+'"':'')+'><strong class="dset-result-big" data-result-big>'+esc(big)+(unit?'<small>'+esc(unit)+'</small>':'')+'</strong>'+
    (close?'<p class="dset-result-close" data-result-close="'+esc(close.key)+'"><span data-close-line>'+esc(close.line)+'</span>'+(close.bestLine?'<small data-close-best>'+esc(close.bestLine)+'</small>':'')+'</p>':'')+
    (lines.length?'<ul class="dset-result-lines" data-result-lines>'+lines.map(l=>'<li>'+esc(l)+'</li>').join('')+'</ul>':'')+
    (note?'<p class="dset-rule" data-result-note>'+esc(note)+'</p>':'')+
    (songStep?'<p class="dset-rule dset-song-rule" data-result-song>곡 기준으로 쟀어요 · 기본기 단계에는 세지 않아요</p>':'')+'</div>';
}
/** The 기본기 area as it is now (its step and the next criterion), or null. */
const areaNow=id=>{try{return L?.skill?.(V.db,id,{today:V.today()})||null;}catch{return null;}};
/** The number the next step of an area asks of `field` (e.g. the seconds of 호흡), or null. */
function nextNeed(id,field){
  const a=areaNow(id),step=a?.next&&L.SKILLS.find(x=>x.id===id)?.steps[a.next.step-1],c=step?.conds.find(x=>x.field===field);
  return c?{step:a.next.step,min:c.min,max:c.max,say:step.say}:null;
}
/** 기준 통과! · 거의 다 왔어요 · 조금 더 (VzipLevels.closeness, its word from VzipLevels.stepWord): the measures just
 * made (not saved yet) against the next step of `area`, or null when none of them is of that step's kind. */
/** The step in hand changed by its song (fit.tag 'song'): its measures are not 기본기 단계's, so no verdict is said. */
let songStep=false;
function verdict(area,measures){
  if(songStep)return null;
  try{const v=L?.closeness?.(V.db,area,{today:V.today()},measures||[]);return v&&v.fresh?v:null;}catch(error){console.error(error);return null;}
}
const VERDICT_TONE={pass:'exact',near:'hold',more:'go'};
/** The word first: the big line of the result screen. */
const sayVerdict=(r,v)=>r.word(v.word,VERDICT_TONE[v.key]||'go');
const secText=n=>(Math.round(n*10)/10).toFixed(1);
const stepNote=area=>songStep?'':'기준을 서로 다른 '+(L?.RULES?.days||2)+'일에 채우면 '+area+' 단계가 올라가요.';

Object.assign(ENGINES,{
  /* 호흡 · “스~” 길게: a stopwatch the person drives, and the mic listens when it is allowed (owner, 2026-11-30: "측정은
   * 하되 수음 안 되도 그냥 타이머 작동되게"). Each try: (with the mic) a quiet moment for the room's level, a deep breath
   * in (a countdown of `inhale` seconds), a cue, then “스~” with the stopwatch running from the cue until the big button
   * (다 내쉬었어요) is pressed; a short rest; the next try. Two tries; the longest counts.
   * The time of a try is ALWAYS the stopwatch's: a press under MIN_SECONDS is not a measured try (a stray tap); a try is
   * never longer than the cap (M.HISS.cap, 90 s): it ends there with that time. The mic never ends a try, and no mic (not
   * allowed, refused, quiet) never holds the stopwatch: it only reads level frames inside the stopwatch time for `even`
   * (M.hissTimed — the evenness of the hiss heard, left out when it heard too little of it). The measure is the one it
   * always was: M.breathMeasure of the tries — {area:'breath', kind:'hiss', value, unit:'초', tries}, with `even` only
   * when one was heard. */
  hiss(r){
    const e=r.e,tries=e.tries||2,inhale=e.inhale||3,out=[],need=nextNeed('breath','value'),evenNeed=nextNeed('breath','even');
    const QUIET=.6,REST=2.2,GO=1.5,MIN_SECONDS=1,CAP=M?.HISS?.cap||90,EVEN_MIN=M?.HISS?.evenMinSeconds||6;
    let k=0,phase='in',left=inhale,t0=0,tr=null,cueAt=0;
    const clock=()=>(typeof performance!=='undefined'&&performance.now?performance.now():Date.now())/1000;
    const sec=()=>Math.min(CAP,Math.max(0,clock()-t0));
    const fin=v=>typeof v==='number'&&Number.isFinite(v);
    const best=()=>out.reduce((n,x)=>Math.max(n,x.seconds||0),0);
    /** The mic of this try (a tracker started), or nothing: without it the try is the stopwatch alone. */
    const listening=()=>!!M&&!!r.mic&&!!tr;
    /** Feed what the mic heard since the last read: in the quiet moment the room's level only; after the cue the frames
     * inside the stopwatch time (up to `until` on the mic's clock). Breathing in is never fed. */
    const hear=(until=Infinity)=>{
      if(!listening())return;
      const f=r.mic.frames();
      M.hissFeed(tr,phase==='quiet'?f.filter(x=>x.t<tr.t0+M.HISS.calibrate):f.filter(x=>x.t>cueAt&&x.t<=until));
    };
    const orb=(size,ph)=>{const o=r.q('[data-run-orb]');if(o){o.style.transform=r.reduced?'':'scale('+size.toFixed(3)+')';o.dataset.phase=ph;}};
    const barTo=part=>{const b=r.q('[data-run-breath]');if(b)b.style.width=Math.round(Math.max(0,Math.min(1,part))*100)+'%';};
    const paint=()=>{
      setDots(r,k,out.length);r.host.dataset.phase=phase;
      if(phase==='quiet'){orb(.55,'in');text(r.q('[data-run-count]'),'…');barTo(0);r.word('잠깐 조용히 해 주세요','wait');r.sub((k+1)+' / '+tries+'번째 · 방 소리를 맞추고 있어요');return;}
      if(phase==='in'){const part=1-left/inhale;orb(.55+.45*part,'in');text(r.q('[data-run-count]'),String(Math.max(0,Math.ceil(left))));barTo(0);r.word('크게 들이쉬어요','wait');r.sub((k+1)+' / '+tries+'번째');return;}
      if(phase==='out'){
        const s=sec(),goal=need?.min||30,past=need&&s>=need.min;
        orb(Math.max(.55,1-.45*Math.min(1,s/Math.max(goal,1))),'out');text(r.q('[data-run-count]'),secText(s));barTo(s/goal);
        if(s<GO)r.word('“스~” 시작!','go');
        else r.word(past?'기준을 넘었어요, 계속!':'좋아요, 그대로 이어요',past?'exact':'go');
        r.sub((need?'다음 단계 기준 '+need.min+'초':'한 번에 최대한 길게')+(out.length&&best()>0?' · 가장 긴 스 '+secText(best())+'초':'')+' · 다 내쉬면 아래 버튼');
        return;
      }
      if(phase==='rest'){orb(.55,'rest');barTo(0);}
    };
    const startTry=()=>{
      if(M&&r.mic){r.mic.frames();tr=M.hissStart(r.mic.ctx.currentTime);phase='quiet';left=QUIET;}
      else{tr=null;phase='in';left=inhale;}
      r.say(e.text);paint();r.paintState();
    };
    const result=()=>{const m=M?.breathMeasure?M.breathMeasure(out):null;return {mode:'hiss',parts:out.length,...(m?{longestOut:m.value,measures:[m]}:{})};};
    const finish=()=>{
      phase='done';r.primary.disabled=false;delete r.host.dataset.finish;
      // The word first (VzipLevels.closeness: the time and, for 4–5단계, the evenness heard — as the criterion asks).
      const b=best(),m=M?.breathMeasure?M.breathMeasure(out):null,met=need&&b>=need.min&&(!evenNeed||(fin(m?.even)&&m.even<=evenNeed.max));
      const v=b>0&&m?verdict('breath',[m]):null;
      if(v)sayVerdict(r,v);
      else r.word(b>0?(met?'다음 단계 기준을 채웠어요':'“스~”를 '+secText(b)+'초 이었어요'):'이번에는 재지 못했어요',b>0?(met?'exact':'hold'):'wait');
      r.sub(b>0?'':'“스~”를 다 내쉬었을 때 큰 버튼을 눌러요');
      r.say('“스~”를 한 번에 가장 길게 이은 시간');
      // 세기: per try when the mic heard it; said plainly when the mic was on and did not hear enough (the time counts).
      const timed=out.filter(x=>x.seconds>0),even=timed.filter(x=>fin(x.even)),missed=out.map((x,i)=>({...x,n:i+1})).filter(x=>x.mic&&x.seconds>=EVEN_MIN&&!fin(x.even));
      const evenLines=[...(even.length?['세기 흔들림은 작을수록 고르게 내쉰 거예요']:[]),
        ...(missed.length?[even.length?missed.map(x=>x.n).join(' · ')+'번째는 소리가 잘 안 들려 세기를 재지 못했어요':'세기는 소리가 잘 안 들려 재지 못했어요']:
          !even.length&&timed.some(x=>x.mic)?['세기는 “스~”를 '+EVEN_MIN+'초 넘게 이어야 재요']:[])];
      r.showResult(resultHtml({big:secText(b),unit:'초',close:v,lines:[...out.map((x,i)=>(i+1)+'번째 · '+(x.seconds>0?secText(x.seconds)+'초'+(fin(x.even)?' · 세기 흔들림 '+x.even+' dB':''):MIN_SECONDS+'초가 안 돼서 세지 않았어요')),
        ...evenLines,...(need?['다음 '+need.step+'단계 · '+need.say]:[])],
        note:'시간은 신호가 울린 때부터 멈춤을 누른 때까지 쟀어요. 세기는 마이크에 “스~”가 들릴 때 재요. '+stepNote('호흡')}));
    };
    /** One try is over: pressed (or the cap). Its time is the stopwatch's; the mic (if it listened) only adds `even`. */
    const endTry=s=>{
      const seconds=s>=MIN_SECONDS?Math.round(s*10)/10:0,mic=listening();
      if(mic)hear(cueAt+s);
      const x=M?.hissTimed?M.hissTimed(seconds,mic?tr:null):{seconds,even:null};
      out.push({seconds:x.seconds,even:x.even,mic});tr=null;phase='rest';left=REST;r.cue(0);
      r.word(seconds>0?secText(seconds)+'초 이었어요':'너무 빨리 눌렀어요',seconds>0?'hold':'wait');
      r.sub(seconds>=CAP?CAP+'초에서 멈췄어요':k<tries-1?'편하게 숨을 쉬고 한 번 더 해요':'');
      paint();r.paintState();
    };
    return {fast:true,say:()=>e.text,
      stage:()=>'<div class="dset-breath"><div class="dset-orb-box"><i class="dset-orb" data-run-orb data-phase="in" aria-hidden="true"></i><strong data-run-count></strong></div><div class="dset-breath-bar" aria-hidden="true"><i data-run-breath></i></div></div>'+dots(tries,0,0),
      micWhy:'“스~”가 고른 세기로 이어지는지 재려고 소리를 들어요. 시간은 마이크 없이도 재요. 이 화면에서만 듣고, 녹음하거나 저장하지 않아요.',
      ready(){text(r.q('[data-run-count]'),String(inhale));r.word('준비되면 시작해요','wait');r.sub(tries+'번 해요 · 다 내쉬면 큰 버튼을 눌러요'+(need?' · 다음 단계 기준 '+need.min+'초':''));},
      // The big button: 다 내쉬었어요 while the stopwatch runs (pressed without looking: it is big and stays put); while
      // quiet, breathing in or resting it waits. 잠깐 멈춤 is the small button under it.
      primaryText(state){
        const live=state==='doing'&&phase==='out';
        r.primary.disabled=state==='doing'&&!live;r.host.dataset.finish=live?'1':'';
        return state==='doing'?(phase==='out'?'다 내쉬었어요':phase==='rest'?'잠깐 쉬어요':phase==='quiet'?'잠깐 조용히':'숨을 들이쉬는 중'):state==='paused'?'계속하기':'시작하기';
      },
      pausable:()=>true,
      tap(){if(phase==='out')endTry(sec());},
      start(){k=0;out.length=0;startTry();},resume(){startTry();},
      pause(){r.primary.disabled=false;tr=null;},
      tick(dt){
        if(phase==='rest'){left-=dt;if(left<=0){k++;if(k>=tries)return finish();startTry();}return;}
        if(phase==='quiet'){hear();left-=dt;if(left<=0){phase='in';left=inhale;r.cue(0);r.paintState();}return paint();}
        if(phase==='in'){left-=dt;if(left<=0){phase='out';t0=clock();if(listening()){r.mic.frames();cueAt=r.mic.ctx.currentTime;}r.cue(1);r.paintState();}return paint();}
        if(phase==='out'){if(clock()-t0>=CAP)return endTry(CAP);hear();paint();}
      },
      result};
  },
  /* 리듬 · “타” 따라 하기: a count-in, then a bar of “타” to listen to and a bar to say it back, four times a round;
   * the rounds follow the 리듬 step reached (M.rhythmPlan). The sounds are scheduled on the sound context, the level
   * frames come from the mic context: both are read at the same moment when a round starts. */
  rhythm(r){
    // 곡 리듬 (e.fitRhythm, app/song-fit-model.js rhythmRounds): the rounds of the plan on the song's measures; the listen
    // bar plays the measure's melody on the piano (or the “타” as before: 들을 소리), the say-back stays “타”.
    const fr=r.e.fitRhythm&&M&&SF?r.e.fitRhythm:null;let listen=fr?(r.ctx.listen?.()==='ta'?'ta':'piano'):'ta',piano=null;
    // A song round is in ONE meter (its measures', SF.rhythmRounds): the timeline counts, clicks and lays out that bar.
    const plan=fr?fr.rounds.map(x=>({level:x.level,bpm:x.bpm,...(x.song?{patterns:x.patterns,...(Array.isArray(x.meters)&&x.meters.length?{meters:x.meters}:{})}:{})})):M?M.rhythmPlan(areaNow('rhythm')?.step||0):[{level:1,bpm:80}],out=[],mic=()=>!!M&&(!!r.mic||(r.state==='result'&&!!r.wasMic));
    // 잘 맞췄어요 means what the next 리듬 step asks (nextNeed, as the result screen's 다음 단계 line): 1·2단계 0.12 / 0.09초
    // and 70 % of the “타”; 80 ms · 80 % when no step is ahead or 기본기 is not loaded.
    const need={value:nextNeed('rhythm','value')?.max??80,hit:nextNeed('rhythm','hit')?.min??80},good=x=>x.value!=null&&x.value<=need.value&&x.hit>=need.hit;
    let k=0,phase='round',left=0,tl=null,t0=0,clock=0,frames=[],pair=-2,told=-1,feedback=null;
    const timeline=x=>M?M.roundTimeline(x):{level:x.level,bpm:x.bpm,beat:.75,bar:3,clicks:[],tas:[],expect:[],bars:[],end:27};
    const pos=()=>mic()?r.mic.ctx.currentTime-t0:clock;
    // 박자 of a plan round or of a bar (the count bar is the first pair's): {sig, beats, unit, compound, clicks, count,
    // words} from M.meterOf, or null for the 4/4 drill (기초 draws, counts and says exactly what it did).
    const meterAt=(x,pair=0)=>{const m=x?.meters?.[Math.max(0,pair)%Math.max(1,x.meters.length)];return m?.sig&&M?.meterOf?M.meterOf(m.sig):null;};
    const NUM={2:'둘',3:'셋',4:'넷',5:'다섯',6:'여섯',7:'일곱',8:'여덟',9:'아홉',10:'열',11:'열하나',12:'열둘'};
    const countWord=m=>!m?'넷을 세요':(m.compound?'큰 박 ':'')+(NUM[m.clicks]||m.clicks)+'을 세요 · '+m.count;
    const tempoWord=(x,m)=>!m?'1분에 '+x.bpm+'박':'1분에 '+(m.compound?'큰 박 '+Math.round(x.bpm/m.unit)+'번':Math.round(x.bpm/m.unit)+'박');
    const levelWord=(x,song)=>(song&&SF?.LEVEL_WORDS?.[x.level])||M?.LEVEL_WORDS?.[x.level]||'';
    const meterLine=m=>m?m.words+' · '+m.count:'';
    // A round as the result lists it: the drill's own words (기초 unchanged), a song round with its meter and big-beat tempo.
    const roundWord=(x,i)=>{const p=plan[i]||x,song=!!fr&&!!p.patterns,mt=meterAt(p);
      return levelWord(x,song)+(mt&&mt.sig!=='4/4'?' · '+mt.sig:'')+' · '+(mt?tempoWord(x,mt).replace('1분에 ',''):x.bpm+'박');};
    // The grid of a song bar: a line on every beat the metronome clicks (the first of the bar and, in 6/8 · 9/8 · 12/8,
    // each big beat stronger), a faint one on every cell (8ths or 16ths, as the measure needs), the notes, the lyric.
    // Positions are fractions of the bar (--x), so 3/4, 6/8 or 12/8 fill the same width; long bars draw smaller notes.
    const fitLines=(m,cell)=>{
      const n=Math.max(1,Math.round(m.beats/cell)),per=Math.max(1,Math.round(m.unit/cell)),out=[];
      for(let c=0;c<n;c++){const x=c*cell/m.beats;
        out.push(c%per===0?'<b class="dset-beatline'+(c===0?' is-first':'')+'" style="--x:'+x+'"></b>':'<b class="dset-cellline" style="--x:'+x+'"></b>');}
      return out.join('');
    };
    const grid=b=>{
      const g=r.q('[data-run-grid]');if(!g)return;
      const pats=tl.patterns||M.PATTERNS[tl.level],p=b&&b.pair>=0?pats[b.pair%pats.length]:[];
      const round=fr?.rounds[k],m=round?.song&&b&&b.pair>=0?round.measures[b.pair%round.measures.length]:null,ly=r.q('[data-run-lyrics]');
      const meter=meterAt(tl,b?.pair??0);
      g.querySelectorAll('.dset-note').forEach(n=>n.remove());
      if(meter){
        // The song's bar in its own meter (the count bar too: its beats, no notes).
        const cell=m?.meter?.cell||(meter.d===8?.5:.25),cells=Math.round(meter.beats/cell);
        g.querySelectorAll('.dset-beatline,.dset-cellline').forEach(n=>n.remove());
        g.insertAdjacentHTML('afterbegin',fitLines(meter,cell));
        // The notes are as wide as the closest two of them allow (22 px at most): 16ths in 12/8 at 320 px still part.
        const at=p.slice().sort((x,y)=>x-y),gap=Math.max(cell,Math.min(meter.beats,...at.map((x,i)=>(i+1<at.length?at[i+1]:meter.beats)-x).filter(x=>x>1e-9)));
        g.style.setProperty('--slots',String(Math.round(meter.beats/gap*100)/100));
        g.classList.add('is-fit');g.classList.toggle('is-dense',cells>12);g.dataset.cells=String(cells);g.dataset.sig=meter.sig;
        for(const x of p){const n=document.createElement('i');n.className='dset-note';n.style.setProperty('--x',String(x/meter.beats));n.dataset.at=String(x);g.append(n);}
        const meterEl=r.q('[data-run-meter]');if(meterEl)text(meterEl,meterLine(meter));
      }
      else{
        if(g.classList.contains('is-fit')){
          // A drill round after a song round: back to the drill's four beat lines.
          g.querySelectorAll('.dset-beatline,.dset-cellline').forEach(n=>n.remove());
          g.insertAdjacentHTML('afterbegin',[0,1,2,3].map(i=>'<b class="dset-beatline" style="left:'+(i*25)+'%"></b>').join(''));
          g.classList.remove('is-fit','is-dense');delete g.dataset.cells;delete g.dataset.sig;
        }
        for(const x of p){const n=document.createElement('i');n.className='dset-note';n.style.left=(x/4*100)+'%';n.dataset.at=String(x);g.append(n);}
        const meterEl=r.q('[data-run-meter]');if(meterEl)text(meterEl,'');
      }
      // The song measure of this pair: its number and its lyric under the grid, each word up to the next one.
      if(ly){
        const beats=meter?.beats||4,ls=m?m.lyrics:[];
        ly.classList.toggle('is-fit',!!meter);ly.classList.toggle('is-dense',!!g.classList.contains('is-dense'));
        ly.innerHTML=ls.map((l,i)=>{const x=l.at/beats,next=i+1<ls.length?ls[i+1].at/beats:1;
          return meter?'<span style="--x:'+x+';--w:'+Math.max(.04,next-x)+'">'+esc(l.text)+'</span>':'<span style="left:'+(x*100)+'%">'+esc(l.text)+'</span>';}).join('');
      }
      text(r.q('[data-run-measure]'),m?m.no+'마디'+(m.pickup?' · 못갖춘마디':''):'');
    };
    const paint=()=>{
      setDots(r,k,out.length);
      if(phase==='gap')return;
      const t=pos(),b=tl.bars.find(x=>t>=x.from&&t<x.to)||null,label=r.q('[data-run-bar]');
      if(b&&b.pair!==pair){pair=b.pair;grid(b);}
      r.host.dataset.bar=b?b.kind:'wait';
      if(label)text(label,b?b.kind==='count'?countWord(meterAt(tl,0)):b.kind==='listen'?'들어요':'따라 해요':'준비');
      const head=r.q('[data-run-head]'),at=b?Math.max(0,Math.min(1,(t-b.from)/(b.to-b.from))):0;
      if(head){if(tl.meters&&meterAt(tl,0))head.style.setProperty('--x',String(at));else head.style.left=at*100+'%';}
      if(b){const beat=(t-b.from)/tl.beat;r.q('[data-run-grid]')?.querySelectorAll('.dset-note').forEach(n=>n.classList.toggle('is-on',Number(n.dataset.at)<=beat+.02));}
      if(feedback&&b?.kind!=='say'){r.word(feedback.word,feedback.key);r.sub(feedback.sub);}
      else r.word(!b||b.kind==='count'?'박자를 들어요':b.kind==='listen'?'들어 보세요':'“타”로 따라 해요',b?.kind==='say'?'go':'wait');
      if(!feedback||b?.kind==='say'){const mt=meterAt(tl,b?.pair??0);
        r.sub(levelWord(tl,!!tl.patterns&&!!fr)+(mt&&mt.sig!=='4/4'?' · '+mt.sig:'')+' · '+tempoWord(tl,mt)+' · '+(k+1)+' / '+plan.length+'라운드'+(mic()?'':' · 마이크 없이 해요'));}
    };
    const startRound=()=>{
      tl=timeline(plan[k]);frames=[];clock=0;pair=-2;told=-1;feedback=null;phase='round';
      const T=r.tones,lead=.15;
      if(mic()){r.mic.frames();t0=r.mic.ctx.currentTime+lead;}
      if(T){const base=T.ctx.currentTime+lead,round=fr?.rounds[k];
        for(const c of tl.clicks)T.at(base+c.t,c.accent?1760:1320,.03,c.soft?.05:c.accent?.2:.12,'square');
        piano?.stop();piano=null;
        if(round?.song&&listen==='piano'){
          // The measure's melody (기준음 소리: the piano, or 맑은 소리 — the sine — when that is chosen).
          const notes=SF.listenNotes(round,tl);
          if(PIANO?.usePiano())piano=PIANO.schedule(T.ctx,notes,{at:lead,level:.2});else for(const n of notes)T.play(n.midi,lead+n.t,n.dur,.16,true);
        }
        else for(const t of tl.tas)T.at(base+t,392,.09,.24,'triangle');}
      r.say(r.e.text);paint();
    };
    /** After each say-it-back bar: how the “타” of the bars so far landed, as a word. */
    const tell=b=>{
      if(!mic())return;
      const part={...tl,expect:tl.expect.filter(t=>t<b.to),bars:tl.bars.filter(x=>x.to<=b.to+1e-9)},x=M.rhythmRound(frames,part);
      feedback=x.value==null?{word:'“타”가 잘 안 들려요',key:'wait',sub:'조금 더 또렷하게 “타”'}:
        {word:x.value<=Math.min(40,need.value)?'딱 맞아요':x.value<=need.value?'잘 맞아요':'조금 흔들려요',key:x.value<=need.value?'exact':'go',sub:'박자와 '+x.value+' ms · '+x.matched+' / '+x.n+'개'};
    };
    const methodNote=()=>{
      const ok=out.filter(x=>x&&x.value!=null),echo=ok.find(x=>x.method==='echo'),med=ok.find(x=>x.method==='median');
      if(echo)return '이어폰 없이 했어요. 박자 소리가 마이크로 돌아오는 시간('+(echo.rt||echo.offset)+' ms)을 재서 뺐어요. 늘 늦거나 빠른 것도 그대로 재요.';
      if(med)return '기기에서 소리가 늦게 나는 정도를 알 수 없어서, 내 “타”의 평균 위치(박자보다 '+med.offset+' ms)를 기준으로 고르기만 쟀어요.';
      return '';
    };
    const finish=()=>{
      if(!mic())return r.complete(result());
      const ok=out.filter(x=>x&&x.value!=null),passed=ok.some(good),hard=ok.slice().sort((a,b)=>b.level-a.level||a.value-b.value)[0];
      r.say(hard?levelWord(hard,!!fr&&!!plan[out.indexOf(hard)]?.patterns)+'에서 “타”가 박자와 떨어진 정도':'“타”가 박자와 떨어진 정도');
      const v=ok.length?verdict('rhythm',result().measures):null;
      if(v)sayVerdict(r,v);
      else r.word(!ok.length?'“타”가 잘 안 들렸어요':passed?'박자에 맞췄어요':'조금씩 맞춰 가요',!ok.length?'wait':passed?'exact':'hold');
      r.sub(hard?'':'휴대폰을 앞에 두고 또렷하게 “타”');
      const need=nextNeed('rhythm','value');
      r.showResult(resultHtml({big:hard?String(hard.value):'–',unit:hard?'ms':'',close:v,
        lines:[...out.map((x,i)=>roundWord(x,i)+' · '+(x.value!=null?'박자와 '+x.value+' ms · '+x.matched+' / '+x.n+'개':'“타”가 잘 안 들렸어요')),...(need?['다음 '+need.step+'단계 · '+need.say]:[])],
        note:[methodNote(),stepNote('리듬')].filter(Boolean).join(' ')}));
    };
    const result=()=>{const ms=mic()?M.rhythmMeasures(out):[];return {mode:'rhythm',...(mic()?{}:{timer:true}),parts:out.length,...(ms.length?{measures:ms}:{})};};
    const listenHtml=()=>fr&&fr.rounds.some(x=>x.song)?'<div class="dset-listen" role="group" aria-label="들을 소리" data-run-listen><span>들을 소리</span>'+
      [['piano','피아노 멜로디'],['ta','“타” 소리만']].map(([k,t])=>'<button type="button" class="dset-chip" data-listen="'+k+'" aria-pressed="'+(listen===k)+'">'+t+'</button>').join('')+'</div>':'';
    return {fast:true,say:()=>r.e.text,
      stage:()=>{const m0=meterAt(plan[0]);
        return '<div class="dset-rhythm"><p class="dset-rhythm-bar" data-run-bar>준비</p><div class="dset-grid'+(m0?' is-fit':'')+'" data-run-grid aria-hidden="true">'+
        (m0?fitLines(m0,m0.d===8?.5:.25):[0,1,2,3].map(b=>'<b class="dset-beatline" style="left:'+(b*25)+'%"></b>').join(''))+'<span class="dset-head" data-run-head></span></div>'+
        (fr?'<div class="dset-lyrics" data-run-lyrics aria-hidden="true"></div><p class="dset-rule dset-song-measure" data-run-song-measure><b data-run-measure></b> 곡에서 고른 마디 · '+(fr.version==='mine'?'내 버전':'악보 원본')+'</p>'+
          (fr.rounds.some(x=>x.song)?'<p class="dset-rule dset-meter" data-run-meter>'+esc(meterLine(m0))+'</p>':''):'')+
        listenHtml()+'<p class="dset-rule">이어폰을 끼면 더 정확해요 · '+(m0&&m0.sig!=='4/4'?'처음 한 마디는 박만 들어요':'처음 네 번은 듣기만 해요')+'</p></div>'+dots(plan.length,0,0);},
      bind(){
        r.host.querySelectorAll('[data-listen]').forEach(b=>b.onclick=()=>{
          // Remembered on a tap only (the practice-basis row); a round already playing keeps its sound.
          listen=b.dataset.listen;r.host.querySelectorAll('[data-listen]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));
          r.ctx.saveListen?.(listen);
        });
      },
      pause(){piano?.stop();piano=null;},cancel(){piano?.stop();piano=null;},
      micWhy:'“타”가 박자에 맞는지 재려고 소리를 들어요. 이 화면에서만 듣고, 녹음하거나 저장하지 않아요.',
      ready(){r.word('준비되면 시작해요','wait');r.sub(plan.length+'라운드 · '+plan.map(x=>levelWord(x,!!fr&&!!x.patterns)+(meterAt(x)&&meterAt(x).sig!=='4/4'?'('+meterAt(x).sig+')':'')).join(' → ')+(['denied','off'].includes(r.ctx.mic())?' · 마이크 없이 해요':''));},
      start(){k=0;out.length=0;startRound();},resume(){startRound();},
      tick(dt){
        if(phase==='gap'){left-=dt;if(left<=0){k++;if(k>=plan.length)return finish();startRound();}return;}
        clock+=dt;
        if(mic())for(const f of r.mic.frames())frames.push({t:f.t-t0,rms:f.rms});
        const t=pos(),done=tl.bars.filter(b=>b.kind==='say'&&t>=b.to+.35&&b.pair>told);
        for(const b of done){told=b.pair;tell(b);}
        if(t>=tl.end+.4){
          const x=mic()?M.rhythmRound(frames,tl):{level:tl.level,bpm:tl.bpm,value:null,timer:true};
          out.push(x);phase='gap';left=1.6;r.cue(1);
          r.word(x.value==null?(mic()?'“타”가 잘 안 들렸어요':'한 라운드 했어요'):good(x)?'잘 맞췄어요':'조금씩 맞춰 가요',x.value!=null&&x.value<=need.value?'exact':'wait');
          r.sub(x.value!=null?'박자와 '+x.value+' ms · '+x.matched+' / '+x.n+'개':'');setDots(r,k+1,out.length);return;
        }
        paint();
      },
      result};
  },
  /* 음정 · 음역 · 스케일 따라 부르기: the app plays the scale (the arpeggio from 음정 4단계), counts in two beats, and
   * the person sings it back alone while the lane walks the beat (the notes come in from the right while it plays and
   * counts in). The key rises a semitone a round; it stops at the first top note not held comfortably above the
   * comfortable range (M.scaleGoOn) or on 여기까지 할게요. The voice is drawn folded to the note's octave. */
  scale(r){
    // 곡 맞춤 (e.fitScale): the song's key with its leap, the same key each round (VzipSongFit.scaleFor placed it).
    const e=r.e,fs=e.fitScale&&SF?e.fitScale:null,kind=M?M.scaleKind(areaNow('pitch')?.step||0):'scale5',keys=fs?fs.keys.slice():M?M.scaleKeys(kind,r.comfort):[],out=[],takes=[],mic=()=>!!M&&(!!r.mic||(r.state==='result'&&!!r.wasMic));
    const pat=fs?{offsets:fs.offsets,top:fs.top,words:fs.words}:M?.SCALE_PATTERNS?.[kind]||{offsets:[0,2,4,5,7,5,4,2,0],top:4,words:'5음 스케일'},beat=M?.SCALE?.beat||.6,COUNT=2,REVIEW=1.5;
    let k=0,phase='listen',left=0,plan=[],samples=[],t0=0,clock=0,stopped=false,lt=0;
    const total=()=>plan.length?plan.at(-1).at+plan.at(-1).dur:0;
    const now=()=>mic()?r.mic.ctx.currentTime-t0:clock;
    const keyName=()=>D.noteName(keys[k]);
    const rowsOf=()=>PL&&keys.length?PL.rowsFor(keys[k]+Math.min(0,...pat.offsets),keys[k]+pat.offsets[pat.top]+2,{key:keys[k],targets:plan.map(n=>n.midi)}):[];
    const bars=(marks=null)=>plan.map((n,j)=>({midi:n.midi,from:n.at,to:n.at+n.dur,kind:'target',state:marks?(marks[j]?.ok?'done':'miss'):lt>=n.at+n.dur?'done':''}));
    const setPlan=()=>{plan=fs?SF.scalePlan(fs,keys[k],{beat,top:M?.SCALE?.top||2.8}):M?M.scalePlan(kind,keys[k]):pat.offsets.map((o,i)=>({at:i*beat,dur:beat,midi:keys[k]+o,top:i===pat.top}));r.lane?.clear().set({rows:rowsOf(),targets:bars()});};
    const playPlan=()=>{for(const n of plan)r.tone(n.midi,.05+n.at,n.dur*.92);};
    const at=t=>plan.findIndex(n=>t>=n.at&&t<n.at+n.dur);
    const startRound=()=>{setPlan();samples=[];clock=0;phase='listen';left=total()+.4;lt=-(left+COUNT*beat);playPlan();r.say(e.text);paint(null);};
    const paint=(cents,m=null,hint='')=>{
      r.host.dataset.phase=phase;
      text(r.q('[data-run-note]'),keyName()+' 조');text(r.q('[data-run-of]'),(k+1)+' / '+keys.length);
      if(r.lane){r.lane.set({targets:bars()});r.lane.now(lt,m);}
      if(phase==='listen'){r.word('들어 보세요','wait');r.sub((k+1)+'번째 조 · '+keyName()+'에서 시작해요');return;}
      if(phase==='count'){r.word(left>beat?'하나':'둘','wait');r.sub('다음 박부터 “'+e.syllable+'”로 불러요');return;}
      if(phase==='review')return;
      const i=at(lt);
      const n=plan[i];
      if(!n){r.word('잘했어요','exact');return;}
      r.word(n.top?'맨 위 음, 편하게 이어요':D.noteName(n.midi).replace(/\d+$/,''),n.top?'hold':'go');
      r.sub(hint||((k+1)+'번째 조'+(mic()&&cents!=null?' · '+(cents>0?'+':'')+cents+' cent':'')+(mic()?'':' · 마이크 없이 해요')));
    };
    const endRound=()=>{
      const x=mic()?{key:keys[k],...M.scaleRound(samples,plan)}:{key:keys[k],timer:true,sung:false,n:plan.length,right:0};
      out.push(x);phase='review';left=REVIEW;r.host.dataset.phase=phase;r.cue(1);
      if(mic()&&PL){const fix=PL.fixScale(x,plan);takes.push({label:keyName()+' 조',rows:rowsOf(),targets:bars(x.notes),trail:r.lane?.trail()||[],fix:fix.lines,spot:fix.spot});r.lane?.set({targets:bars(x.notes)});}
      if(!mic()){r.word('한 조 했어요','wait');r.sub('');return;}
      r.word(!x.sung?'소리가 들리지 않았어요':x.right===x.n?'모두 맞았어요':x.right+' / '+x.n+'음 맞았어요',x.sung&&x.right/x.n>=.8?'exact':'wait');
      r.sub(x.top?.ok?'맨 위 '+D.noteName(x.top.sung)+'을 편하게 2초 넘게 이었어요':x.sung?'맨 위 음은 편할 만큼만 이어요':'');
    };
    const goOn=()=>k<keys.length-1&&!stopped&&(!mic()||M.scaleGoOn(out,r.comfort));
    const finish=()=>{
      if(!mic())return r.complete(result());
      // The next 음정 step this exercise measures (1·2단계 are the held notes of 음 따라 부르기).
      const ms=M.scaleMeasures(out,kind),p=ms.find(m=>m.area==='pitch'),g=ms.find(m=>m.area==='range'),reached=areaNow('pitch')?.step||0;
      const at=L?.SKILLS?.find(a=>a.id==='pitch')?.steps.findIndex((x,i)=>i>=reached&&x.kind===(kind==='arpeggio'?'arpeggio':'scale5'))??-1;
      const need=at>=0?{step:at+1,say:L.SKILLS.find(a=>a.id==='pitch').steps[at].say}:null;
      r.say((kind==='arpeggio'?'아르페지오':'스케일')+'에서 맞게 부른 음');
      const v=p?verdict('pitch',ms):null;
      if(v)sayVerdict(r,v);
      else r.word(!p?'소리가 들리지 않았어요':p.value>=90?'아주 정확해요':p.value>=80?'잘 맞췄어요':'조금씩 맞춰 가요',p&&p.value>=80?'exact':'wait');
      r.sub(p?'':'휴대폰을 입에서 한 뼘쯤 두고 다시 해 봐요');
      r.showResult(resultHtml({big:p?String(p.value):'0',unit:'%',close:v,lines:[...(p?['맞은 음 '+p.right+' / '+p.of+' · '+p.rounds+'개 조']:[]),
        ...(g?['편하게 2초 넘게 이은 맨 위 음 · '+(g.low===g.high?D.noteName(g.high):D.noteName(g.low)+'–'+D.noteName(g.high))]:[]),
        ...(stopped?['여기까지 하기로 했어요']:out.length&&!out.at(-1).top?.ok?['맨 위 음이 힘들어진 곳에서 멈췄어요']:[]),
        ...(need?['다음 '+need.step+'단계 · '+need.say]:[])],
        note:'음 높이는 박자의 가운데에서 재요. 한 옥타브 위나 아래로 불러도 맞은 것으로 쳐요. 맨 위 음은 2초 넘게 고르게 이었을 때만 음역에 세요. '+stepNote('음정')}),{takes,pick:takes.length-1});
    };
    const result=()=>{const ms=mic()?M.scaleMeasures(out,kind):[];return {mode:'scale',...(mic()?{}:{timer:true}),parts:out.length,kind,...(ms.length?{measures:ms}:{})};};
    return {fast:true,say:()=>e.text,
      head:()=>singHead({syllable:sungAs(e.syllable),note:esc((keys.length?D.noteName(keys[0]):'')+' 조'),of:'1 / '+keys.length}),
      stage:()=>'<div class="dset-pitch"><div data-run-lane></div><p class="dset-rule">'+(fs?'곡의 조로 '+keys.length+'번 해요':'한 조마다 반음씩 올라가요')+' · 맨 위 음이 힘들면 거기서 멈춰요</p></div>',
      micWhy:'스케일의 음 높이를 재려고 소리를 들어요. 이 화면에서만 듣고, 녹음하거나 저장하지 않아요.',
      ready(){setPlan();r.word('준비되면 시작해요','wait');r.sub(pat.words+' · 최대 '+keys.length+'개 조 · 한 조에 '+Math.round(total()*2+2)+'초쯤'+(['denied','off'].includes(r.ctx.mic())?' · 마이크 없이 해요':''));},
      bind(){
        setPlan();
        r.mountLane({rows:rowsOf(),targets:bars(),mode:'follow',span:6.5,nowAt:.62,tools:enoughChip});
        lt=-(total()+.4+COUNT*beat);r.lane?.now(lt);
        r.q('[data-run-enough]')?.addEventListener('click',()=>{if(r.state!=='doing')return;stopped=true;if(phase==='sing'||phase==='count'){if(phase==='sing')endRound();}finish();});
      },
      start(){k=0;out.length=0;takes.length=0;stopped=false;startRound();},resume(){startRound();},
      tick(dt){
        if(phase==='listen'){left-=dt;lt=-(Math.max(0,left)+COUNT*beat);if(left<=0){phase='count';left=COUNT*beat;r.cue(0);}return paint(null);}
        if(phase==='count'){const before=left;left-=dt;lt=-Math.max(0,left);if(before>beat&&left<=beat)r.cue(0);if(left<=0){phase='sing';clock=0;lt=0;r.quietFor=0;if(mic()){r.mic.pitch();t0=r.mic.ctx.currentTime;}}return paint(null);}
        if(phase==='review'){left-=dt;if(left<=0){if(goOn()){k++;startRound();}else finish();}return;}
        clock+=dt;let cents=null,m=null,hint='';
        if(mic()){
          const p=r.mic.pitch(),t=p.t-t0,raw=midiOf(p.hz);samples.push({t,midi:raw});const i=at(t);
          // The needle forgives a voice a moment late: the nearer of this note and the one before.
          if(i>=0&&raw!=null){const off=j=>Math.round(((raw-plan[j].midi)*100%1200+1800)%1200-600),a=off(i),b=i>0?off(i-1):a;cents=Math.abs(b)<Math.abs(a)&&t-plan[i].at<.35?b:a;}
          const target=plan[i>=0?i:t<0?0:plan.length-1]?.midi;
          m=raw!=null&&PL?PL.foldTo(raw,target):null;r.lane?.push(t,m);hint=r.hush(p.hz,dt);
        }
        lt=now();
        if(lt>=total()+.2)return endRound();
        paint(cents,m,hint);
      },
      result};
  },
  /* 소리 길 · 사이렌: hear the bottom and the top note, then one glide up and back down on “우~” (up to 10 s from the
   * first sound; over after 0.8 s of silence once it has gone up). Three tries; the best counts (M.sirenMeasure).
   * The lane shows the real pitch (not folded) between the two notes, with a faint up-and-down path to follow. */
  siren(r){
    const e=r.e,tries=e.tries||M?.SIREN?.tries||3,hold=e.hold||M?.SIREN?.hold||10,c=r.comfort||{low:52,high:64},out=[],takes=[],mic=()=>!!M&&(!!r.mic||(r.state==='result'&&!!r.wasMic));
    // The width grows with 소리 길's step (D.adapt → e.span); D.sirenNotes places it around the comfortable range.
    const {low:lowNote,high:highNote}=e.fitRange?e.fitRange:D.sirenNotes?D.sirenNotes(c,e.span):{low:Math.min(c.high-7,c.low+1),high:Math.max(Math.min(c.high-7,c.low+1)+7,c.high-1)},WAIT=6,REVIEW=1.8,END=M?.SIREN?.end||.8;
    let k=0,phase='listen',left=0,samples=[],v0=null,wait=0,clock=0,quiet=0,lo=null,hi=null,lt=0;
    const rows=PL?PL.rowsFor(lowNote-2,highNote+2,{targets:[lowNote,highNote]}):[];
    const guide=[{kind:'glide',points:[{t:0,m:lowNote},{t:hold*.45,m:highNote},{t:hold*.9,m:lowNote}]},{kind:'row',midi:lowNote},{kind:'row',midi:highNote}];
    const tryLine=(x,i)=>(i+1)+'번째 · '+(!x.voiced?'소리가 들리지 않았어요':x.value+'반음'+(x.breaks?' · 끊김 '+x.breaks+'번':' · 끊김 없이')+(x.flips?' · 뒤집힘 '+x.flips+'번':'')+(x.both?' · 올라갔다 내려옴':''));
    const paint=(m,hint='')=>{
      r.host.dataset.phase=phase;text(r.q('[data-run-of]'),(k+1)+' / '+tries);
      r.lane?.now(lt,m);
      if(phase==='listen'){r.word('들어 보세요','wait');r.sub(D.noteName(lowNote)+'에서 '+D.noteName(highNote)+'까지');return;}
      if(phase==='wait'){r.word('“'+e.syllable+'” 시작해요','go');r.sub(hint||'낮은 음에서 천천히 올라가요');return;}
      if(phase==='review')return;
      const t=mic()?(samples.length?samples.at(-1).t:0):clock;
      if(!mic()){r.word(t<hold/2?'천천히 올라가요':'천천히 내려와요','go');r.sub((k+1)+' / '+tries+'번째 · '+Math.max(0,Math.ceil(hold-t))+'초 · 마이크 없이 해요');return;}
      r.word(m==null?(quiet>.15?'이어서 내요':'…'):hi!=null&&m<hi-2?'내려오고 있어요':'올라가요',m==null?'wait':'go');
      r.sub(hint||(k+1)+' / '+tries+'번째'+(hi!=null&&lo!=null?' · '+Math.round(hi-lo)+'반음':''));
    };
    const startTry=()=>{phase='listen';left=2.8;samples=[];v0=null;wait=0;clock=0;quiet=0;lo=hi=null;lt=0;r.lane?.clear();r.tone(lowNote,.05,1.1);r.tone(highNote,1.35,1.1);r.say(e.text);paint(null);};
    const endTry=x=>{
      out.push(x);phase='review';left=REVIEW;r.host.dataset.phase=phase;r.cue(1);r.lane?.now(lt,null);
      if(mic()&&PL&&x.voiced){const trail=r.lane?.trail()||[],gap=x.breaks?PL.gapSpot(trail):null;takes.push({label:out.length+'번째',rows,targets:guide,trail,spot:gap?{...gap,text:'끊김'}:null});}
      r.word(!mic()?'한 번 했어요':!x.voiced?'소리가 들리지 않았어요':!x.breaks&&!x.flips?'끊김 없이 이었어요':!x.breaks?'끊기지 않았어요':'중간에 끊겼어요',mic()&&x.voiced&&!x.breaks?'exact':'wait');
      r.sub(mic()&&x.voiced?tryLine(x,out.length-1):'');
    };
    const finish=()=>{
      if(!mic())return r.complete(result());
      const m=M.sirenMeasure(out),need=areaNow('path')?.next;
      r.say('사이렌으로 끊김 없이 이은 폭');
      const v=m?verdict('path',[m]):null;
      if(v)sayVerdict(r,v);
      else r.word(!m?'소리가 들리지 않았어요':!m.breaks&&!m.flips&&m.both?'끊김 없이 올라갔다 내려왔어요':!m.breaks?'끊기지 않고 이었어요':'조금씩 이어 가요',m&&!m.breaks?'exact':'wait');
      r.sub(m?'':'휴대폰을 입에서 한 뼘쯤 두고 다시 해 봐요');
      // The try shown first: the one with a break (to see where), else the widest.
      const shown=takes.findIndex(t=>t.spot),best=out.reduce((b,x,i)=>x.voiced&&(b<0||x.value>out[b].value)?i:b,-1);
      r.showResult(resultHtml({big:m?String(m.value):'0',unit:'반음',close:v,lines:[...out.map(tryLine),...(need?['다음 '+need.step+'단계 · '+need.say]:[])],
        note:'0.15초 넘게 소리가 끊기면 끊김, 음이 한 번에 크게 튀어 그대로 머물면 뒤집힘으로 세요. 크게 낸 소리나 가장 높은 한 음은 세지 않아요. '+stepNote('소리 길')}),
        {takes,pick:shown>=0?shown:best>=0?best:takes.length-1,fix:PL?PL.fixSiren(out).lines:[]});
    };
    const result=()=>{const m=mic()?M.sirenMeasure(out):null;return {mode:'siren',...(mic()?{}:{timer:true}),parts:out.length,...(m?{measures:[m]}:{})};};
    return {fast:true,say:()=>e.text,
      head:()=>singHead({syllable:sungAs(e.syllable),note:'<span class="dset-glide-low">'+esc(D.noteName(lowNote))+'</span>–<span class="dset-glide-top">'+esc(D.noteName(highNote))+'</span>',of:'1 / '+tries}),
      stage:()=>'<div class="dset-pitch"><div data-run-lane></div><p class="dset-rule">끊기지 않게 천천히 · 목이 조이면 거기서 돌아와요</p></div>',
      micWhy:'음 높이가 끊김 없이 이어지는지 재려고 소리를 들어요. 이 화면에서만 듣고, 녹음하거나 저장하지 않아요.',
      ready(){r.word('준비되면 시작해요','wait');r.sub(tries+'번 해요 · 한 번에 '+hold+'초까지'+(['denied','off'].includes(r.ctx.mic())?' · 마이크 없이 해요':''));},
      bind(){r.mountLane({rows,targets:guide,mode:'sweep',from:-.3,span:hold+.6});r.lane?.now(0);},
      start(){k=0;out.length=0;takes.length=0;startTry();},resume(){startTry();},
      tick(dt){
        if(phase==='listen'){left-=dt;if(left<=0){phase=mic()?'wait':'sing';wait=0;clock=0;r.quietFor=0;r.cue(0);}return paint(null);}
        if(phase==='review'){left-=dt;if(left<=0){k++;if(k>=tries)return finish();startTry();}return;}
        if(!mic()){clock+=dt;lt=clock;if(clock>=hold)return endTry({value:0,breaks:0,flips:0,both:0,voiced:0,timer:true});return paint(null);}
        const p=r.mic.pitch(),m=midiOf(p.hz),hint=r.hush(p.hz,dt);
        if(phase==='wait'){wait+=dt;if(m!=null){phase='sing';v0=p.t;samples=[{t:0,midi:m}];lo=hi=m;r.lane?.push(0,m);}else if(wait>=WAIT)return endTry({value:0,breaks:0,flips:0,both:0,voiced:0});return paint(m,hint);}
        const t=p.t-v0;if(!samples.length||t>samples.at(-1).t){samples.push({t,midi:m});r.lane?.push(t,m);}lt=Math.max(lt,t);
        if(m!=null){quiet=0;lo=Math.min(lo,m);hi=Math.max(hi,m);}else quiet+=dt;
        if(t>=hold||(quiet>=END&&hi-lo>=3&&t>=2))return endTry(M.sirenTry(samples));
        paint(m,hint);
      },
      result};
  },
  /* 비브라토 · 롱톤: hear the note, then 8 seconds from the moment the voice starts — straight, and on the cue at 4 s
   * the vibrato. Two pitches. The pitch is read every tick from a short window (M.vibratoRound needs ≥ 9 Hz).
   * The lane sweeps the 8 seconds once (the cue marked), the voice folded to the note's octave. */
  vibrato(r){
    const e=r.e,notes=D.notesFor(e,r.comfort,r.ctx.session.date),hold=e.hold||8,cue=e.cue||4,out=[],takes=[],mic=()=>!!M&&(!!r.mic||(r.state==='result'&&!!r.wasMic));
    const WAIT=6,REVIEW=1.8;
    let i=0,phase='listen',left=LISTEN,samples=[],v0=null,wait=0,clock=0,cued=false,lt=0;
    const play=()=>r.tone(notes[i],.05,LISTEN-.1);
    const rowsOf=k=>PL?PL.rowsAround(notes[k]):[];
    const bars=(state='')=>[{midi:notes[i],from:0,to:hold,kind:'target',state,fillTo:state?-1:lt},{kind:'cue',from:cue,tag:'신호'}];
    const roundWord=x=>!x.voiced?'소리가 들리지 않았어요':x.cued?'신호에 맞춰 떨었어요':x.regular&&x.seconds>=3?'고르게 떨었어요':x.tail?'끝에 비브라토가 나왔어요':x.seconds>0?'떨림이 조금 보였어요':'곧게 이었어요';
    const roundLine=x=>D.noteName(x.midi)+' · '+(!x.voiced?'소리가 들리지 않았어요':x.seconds>0&&x.rate!=null?'비브라토 '+x.seconds+'초 · 1초에 '+x.rate+'번 · 폭 '+x.extent+' cent'+(x.cued?' · 신호에 맞춤':''):'비브라토가 보이지 않았어요');
    const paint=(cents,m=null,hint='')=>{
      text(r.q('[data-run-note]'),D.noteName(notes[i]));text(r.q('[data-run-of]'),(i+1)+' / '+notes.length);text(r.q('[data-run-syllable]'),sungAs(D.syllableOf(e,i)));r.host.dataset.phase=phase;
      if(r.lane&&phase!=='review'){r.lane.set({targets:bars()});r.lane.now(lt,m);}
      if(phase==='listen'){r.word('들어 보세요','wait');r.sub((i+1)+' / '+notes.length+' · '+D.noteName(notes[i]));return;}
      if(phase==='wait'){r.word('“'+(D.syllableOf?.(e,i)||e.syllable)+'” 시작해요','go');r.sub(hint||'소리가 나면 8초를 세요');return;}
      if(phase==='review')return;
      const t=mic()?samples.length?samples.at(-1).t:0:clock,after=t>=cue;
      if(!mic()){r.word(after?'이제 떨어요':'곧게 이어요','go');r.sub((i+1)+' / '+notes.length+' · '+Math.max(0,Math.ceil(hold-t))+'초 · 마이크 없이 타이머로 해요');return;}
      const w=M.vibratoWindows(samples,{from:Math.max(0,t-1),to:t}).at(-1)||null,word=t<1?{key:cents==null?'wait':'exact',text:cents==null?'소리를 내 보세요':'곧게 이어요'}:M.vibratoWord(w,{afterCue:after});
      r.word(word.text,word.key);
      r.sub(hint||(after?'떨기':'곧게')+' · '+secText(Math.min(t,hold))+' / '+hold+'초'+(w&&w.voiced&&w.vib?' · 1초에 '+w.hz+'번 · 폭 '+Math.round(w.amp)+' cent':''));
    };
    const reset=()=>{phase='listen';left=LISTEN;samples=[];v0=null;wait=0;clock=0;cued=false;lt=0;r.lane?.clear().set({rows:rowsOf(i),targets:bars()});};
    const next=()=>{
      if(i>=notes.length-1)return finish();
      i++;reset();play();paint(null);
    };
    const endRound=x=>{
      out.push({midi:notes[i],...(e.vowels?{vowel:String(D.syllableOf(e,i)).replace(/~$/,'')}:{}),...x});phase='review';left=REVIEW;r.cue(1);r.lane?.set({targets:bars('done')}).now(lt,null);
      if(mic())takes.push({label:D.noteName(notes[i]),rows:rowsOf(i),targets:bars(x.voiced?'done':'miss'),trail:r.lane?.trail()||[]});
      r.word(mic()?roundWord(x):'다음 음으로 가요',mic()&&(x.cued||x.tail||x.seconds>0)?'exact':'wait');r.sub(mic()?roundLine(out.at(-1)):'');
    };
    const finish=()=>{
      if(!mic())return r.complete(result());
      const m=M.vibratoMeasure(out),word=!m?'소리가 들리지 않았어요':m.variants>=2?'두 높이 모두 신호에 맞췄어요':roundWord(out.find(x=>x.seconds===m.value&&x.cued===m.cued)||out[0]);
      r.say('비브라토가 고르게 이어진 시간');
      const v=m?verdict('vibrato',[m]):null;
      if(v)sayVerdict(r,v);
      else r.word(word,m&&(m.cued||m.tail||m.value>0)?'exact':'wait');
      r.sub(m&&m.value>0?'':'곧게 낸 소리도 좋은 연습이에요');
      const need=areaNow('vibrato')?.next;
      r.showResult(resultHtml({big:m?String(m.value):'0',unit:'초',close:v,lines:[...out.map(roundLine),...(need?['다음 '+need.step+'단계 · '+need.say]:[])],
        note:'1초에 '+M.VIBRATO.minHz+'~'+M.VIBRATO.maxHz+'번, 폭 '+M.VIBRATO.extent+' cent 넘게 고르게 떨릴 때만 비브라토로 세요. '+stepNote('비브라토')}),
        {takes,pick:takes.length-1,fix:PL?PL.fixVibrato(out,{minHz:M.VIBRATO.minHz,maxHz:M.VIBRATO.maxHz,extent:M.VIBRATO.extent,name:D.noteName}).lines:[]});
    };
    const result=()=>{const m=mic()?M.vibratoMeasure(out):null;return {mode:'vibrato',...(mic()?{}:{timer:true}),parts:out.length,...(m?{measures:[m]}:{})};};
    return {fast:true,say:()=>e.text,
      head:()=>singHead({syllable:sungAs(D.syllableOf(e,0)),note:esc(D.noteName(notes[0])),of:'1 / '+notes.length}),
      stage:()=>'<div class="dset-pitch"><div data-run-lane></div><p class="dset-rule">곧게 '+cue+'초 · 신호 뒤 떨기</p></div>',
      micWhy:'떨림의 빠르기와 폭을 재려고 소리를 들어요. 이 화면에서만 듣고, 녹음하거나 저장하지 않아요.',
      ready(){r.word('준비되면 시작해요','wait');r.sub('음 '+notes.length+'개 · 한 음에 '+hold+'초 · '+cue+'초에 신호'+(['denied','off'].includes(r.ctx.mic())?' · 마이크 없이 타이머로 해요':''));},
      bind(){
        r.mountLane({rows:rowsOf(0),targets:bars(),mode:'sweep',from:-.4,span:hold+.8,tools:againChip});r.lane?.now(0);
        r.q('[data-run-again]')?.addEventListener('click',()=>{if(r.state==='doing'||r.state==='ready'){r.audio('playback');r.tone(notes[i],.05,LISTEN-.1);}});
      },
      start(){i=0;out.length=0;takes.length=0;reset();play();paint(null);},
      resume(){reset();play();paint(null);},
      tick(dt){
        if(phase==='listen'){left-=dt;if(left<=0){phase=mic()?'wait':'sing';wait=0;clock=0;r.quietFor=0;}return paint(null);}
        if(phase==='review'){left-=dt;if(left<=0)return next();return;}
        if(!mic()){
          clock+=dt;lt=clock;if(clock>=cue&&!cued){cued=true;r.cue(1);}
          if(clock>=hold)return endRound({seconds:0,voiced:0,timer:true});
          return paint(null);
        }
        const p=r.mic.pitch(),cents=p.hz?centsFrom(p.hz,notes[i]):null,m=cents!=null?notes[i]+cents/100:null,hint=r.hush(p.hz,dt);
        if(phase==='wait'){
          wait+=dt;
          if(cents!=null){phase='sing';v0=p.t;samples=[{t:0,cents}];r.lane?.push(0,m);}
          else if(wait>=WAIT)return endRound({seconds:0,rate:null,extent:null,regularity:null,regular:0,tail:0,straight:0,cued:0,voiced:0});
          return paint(cents,m,hint);
        }
        const t=p.t-v0;
        if(t>samples.at(-1).t){samples.push({t,cents});r.lane?.push(t,m);}
        lt=Math.max(lt,t);
        if(t>=cue&&!cued){cued=true;r.cue(1);}
        if(t>=hold)return endRound(M.vibratoRound(samples,{hold,cue}));
        paint(cents,m,hint);
      },
      result};
  }
});

/* ---------- 화음 넣어 부르기 (3도 위): a second voice over a short melody — not a 기본기 단계 measurement ---------- */
Object.assign(ENGINES,{
  /* A short melody in the comfortable range (scale steps 1-2-3-2-1, the last note longer) and the line a third above
   * it (3-4-5-4-3, app/pitch-lane.js harmonyPlan). Each round: the app plays the melody, then the harmony line once,
   * counts in two beats, and the person sings the harmony while the melody plays softly. Each harmony note is judged
   * like a scale note (the median in the middle of the note, within SCALE.tolerance; an octave apart counts). Three
   * rounds, a semitone up each. The result: % of the harmony notes right, with each round's line again. No measures. */
  harmony(r){
    const keys=PL?PL.harmonyKeys(r.comfort):[],out=[],takes=[],mic=()=>!!M&&(!!r.mic||(r.state==='result'&&!!r.wasMic));
    const beat=PL?.HARMONY?.beat||.8,gap=PL?.HARMONY?.gap||.5,COUNT=2,REVIEW=1.6,SOFT=.05;
    let k=0,phase='listen',left=0,plan={melody:[],harmony:[],total:0},samples=[],t0=0,clock=0,lt=0,told=-1,marks=[],said=null,stopped=false;
    const keyName=()=>D.noteName(keys[k]);
    const listen=()=>plan.total*2+gap+.4;
    const rowsOf=()=>PL&&keys.length?PL.rowsFor(keys[k]-2,keys[k]+8,{key:keys[k],targets:plan.harmony.map(n=>n.midi)}):[];
    const letter=m=>D.noteName(m).replace(/-?\d+$/,'');
    const bars=()=>[...plan.melody.map(n=>({midi:n.midi,from:n.at,to:n.at+n.dur,kind:'melody'})),
      ...plan.harmony.map((n,j)=>({midi:n.midi,from:n.at,to:n.at+n.dur,kind:'target',tag:letter(n.midi),state:marks[j]?(marks[j].ok===false?'miss':'done'):''}))];
    const at=t=>plan.harmony.findIndex(n=>t>=n.at&&t<n.at+n.dur);
    const startRound=()=>{
      plan=PL?PL.harmonyPlan(keys[k]):plan;samples=[];clock=0;phase='listen';left=listen();lt=-(left+COUNT*beat);told=-1;marks=[];said=null;
      r.lane?.clear().set({rows:rowsOf(),targets:bars()});
      for(const n of plan.melody)r.tone(n.midi,.05+n.at,n.dur*.92);
      for(const n of plan.harmony)r.tone(n.midi,.05+plan.total+gap+n.at,n.dur*.92);
      r.say(r.e.text);paint(null);
    };
    /** One harmony note once it has passed: right or not, and by how much (the scale's reading of one note). */
    const judge=j=>{
      if(!mic()){marks[j]={ok:null};return;}
      const x=M.scaleRound(samples,[plan.harmony[j]]).notes[0]||{ok:false,cents:null,voiced:0};
      marks[j]=x;said={j,x};
    };
    const paint=(cents,m=null,hint='')=>{
      r.host.dataset.phase=phase;
      if(r.lane){r.lane.set({targets:bars()});r.lane.now(lt,m);}
      if(phase==='listen'){const second=left<=plan.total+.4;r.word(second?'이제 화음을 들어요':'멜로디를 들어요','wait');r.sub((k+1)+'번째 조 · '+keyName()+' 멜로디 위로 3도');return;}
      if(phase==='count'){r.word(left>beat?'하나':'둘','wait');r.sub('다음 박부터 화음을 불러요');return;}
      if(phase==='review')return;
      const i=at(lt),n=plan.harmony[i];
      if(said&&mic()){
        const x=said.x,name=letter(plan.harmony[said.j].midi);
        r.word(!(x.voiced>0)||x.cents==null?name+', 안 들렸어요':x.ok?name+', 좋아요':name+(Math.abs(x.cents)>100?', 많이':', 조금')+(x.cents<0?' 낮아요':' 높아요'),!(x.voiced>0)||x.cents==null?'wait':x.ok?'exact':x.cents<0?'low':'high');
        r.sub(hint||(said.j+1)+' / '+plan.harmony.length+'음'+(x.cents!=null?' · '+(x.cents>0?'+':'')+x.cents+' cent':''));return;
      }
      if(!n){r.word('잘했어요','exact');return;}
      r.word(letter(n.midi),'go');
      r.sub(hint||(i+1)+' / '+plan.harmony.length+'음'+(mic()&&cents!=null?' · '+(cents>0?'+':'')+cents+' cent':'')+(mic()?'':' · 마이크 없이 해요'));
    };
    const endRound=()=>{
      for(let j=told+1;j<plan.harmony.length;j++)if(lt>=plan.harmony[j].at+plan.harmony[j].dur*.6){told=j;judge(j);}
      const x=mic()?{key:keys[k],...M.scaleRound(samples,plan.harmony)}:{key:keys[k],timer:true,sung:false,n:plan.harmony.length,right:0};
      out.push(x);phase='review';left=REVIEW;r.host.dataset.phase=phase;r.cue(1);r.tones?.stop();
      if(mic()){
        marks=x.notes.slice();r.lane?.set({targets:bars()}).now(lt,null);
        const fix=PL?PL.fixScale(x,plan.harmony,{word:'화음',melody:plan.harmony.map(n=>n.melody)}):{lines:[],spot:null};
        takes.push({label:keyName()+' 조',rows:rowsOf(),targets:bars(),trail:r.lane?.trail()||[],fix:fix.lines,spot:fix.spot});
      }
      if(!mic()){r.word('한 조 했어요','wait');r.sub('');return;}
      r.word(!x.sung?'소리가 들리지 않았어요':x.right===x.n?'모두 맞았어요':x.right+' / '+x.n+'음 맞았어요',x.sung&&x.right/x.n>=.8?'exact':'wait');
      r.sub(x.sung?'멜로디 위로 3도를 불렀어요':'이어폰을 끼거나 휴대폰을 입 가까이 두고 다시 해 봐요');
    };
    const pct=()=>{const rs=out.filter(x=>x.sung),n=rs.reduce((a,x)=>a+x.n,0);return n?Math.round(rs.reduce((a,x)=>a+x.right,0)/n*100):null;};
    const finish=()=>{
      if(!mic())return r.complete(result());
      const p=pct();
      r.say('화음으로 맞게 부른 음');
      r.word(p==null?'소리가 들리지 않았어요':p>=90?'아주 잘 어울려요':p>=70?'잘 맞췄어요':'조금씩 맞춰 가요',p!=null&&p>=70?'exact':'wait');
      r.sub(p!=null?'':'이어폰을 끼거나 휴대폰을 입 가까이 두고 다시 해 봐요');
      r.showResult(resultHtml({big:p!=null?String(p):'0',unit:'%',lines:[...out.map(x=>D.noteName(x.key)+' 조 · '+(x.sung?x.right+' / '+x.n+'음 맞았어요':'소리가 들리지 않았어요')),...(stopped?['여기까지 하기로 했어요']:[])],
        note:'음 높이는 박자의 가운데에서 재요. 한 옥타브 위나 아래로 불러도 맞은 것으로 쳐요. 이 연습은 기본기 단계에 세지 않고, 소리는 남기지 않아요.'}),{takes,pick:takes.length-1});
    };
    // No `measures`: 화음 is practice, not a 기본기 단계 measurement. The % right rides on `accuracy` like a hold's.
    const result=()=>{const p=mic()?pct():null;return {mode:'harmony',...(mic()?{}:{timer:true}),parts:out.length,...(p!=null?{accuracy:p}:{})};};
    return {fast:true,say:()=>r.e.text,
      stage:()=>'<div class="dset-pitch"><p class="dset-legend" aria-hidden="true"><span><i class="is-mine"></i>내 화음</span><span><i class="is-melody"></i>들리는 멜로디</span></p>'+
        '<div data-run-lane></div><p class="dset-rule" data-run-earphone>이어폰을 끼면 더 정확해요 · 스피커 멜로디가 마이크로 들어갈 수 있어요</p></div>',
      micWhy:'화음의 음 높이를 재려고 소리를 들어요. 이 화면에서만 듣고, 녹음하거나 저장하지 않아요.',
      ready(){r.word('준비되면 시작해요','wait');r.sub(keys.length+'개 조 · 멜로디와 화음을 듣고, 화음을 불러요'+(['denied','off'].includes(r.ctx.mic())?' · 마이크 없이 해요':''));},
      bind(){
        plan=PL&&keys.length?PL.harmonyPlan(keys[0]):plan;
        r.mountLane({rows:rowsOf(),targets:bars(),mode:'follow',span:6,nowAt:.5,tools:enoughChip});
        r.lane?.now(-(listen()+COUNT*beat));
        r.q('[data-run-enough]')?.addEventListener('click',()=>{if(r.state!=='doing')return;stopped=true;if(phase==='sing')endRound();finish();});
      },
      start(){k=0;out.length=0;takes.length=0;stopped=false;startRound();},resume(){startRound();},
      tick(dt){
        if(phase==='listen'){left-=dt;lt=-(Math.max(0,left)+COUNT*beat);if(left<=0){phase='count';left=COUNT*beat;r.cue(0);}return paint(null);}
        if(phase==='count'){
          const before=left;left-=dt;lt=-Math.max(0,left);if(before>beat&&left<=beat)r.cue(0);
          if(left<=0){
            phase='sing';clock=0;lt=0;r.quietFor=0;if(mic()){r.mic.pitch();t0=r.mic.ctx.currentTime;}
            // The melody under the singing, softly (the harmony is the person's).
            for(const n of plan.melody)r.tone(n.midi,n.at,n.dur*.92,SOFT);
          }
          return paint(null);
        }
        if(phase==='review'){left-=dt;if(left<=0){if(k<keys.length-1&&!stopped){k++;startRound();}else finish();}return;}
        clock+=dt;let cents=null,m=null,hint='';
        if(mic()){
          const p=r.mic.pitch(),t=p.t-t0,raw=midiOf(p.hz),i=at(t),target=plan.harmony[i>=0?i:t<0?0:plan.harmony.length-1]?.midi;
          samples.push({t,midi:raw});m=raw!=null&&PL?PL.foldTo(raw,target):null;r.lane?.push(t,m);
          if(i>=0&&m!=null)cents=Math.round((m-plan.harmony[i].midi)*100);
          hint=r.hush(p.hz,dt);lt=t;
        }else lt=clock;
        for(let j=told+1;j<plan.harmony.length&&lt>=plan.harmony[j].at+plan.harmony[j].dur+.05;j++){told=j;judge(j);}
        if(lt>=plan.total+.25)return endRound();
        paint(cents,m,hint);
      },
      result};
  }
});

/* ---------- 따라 하기: a set of ONE step (app/guided-practice.js VZ.guidedStepFor, step.guide) ---------- */
const YT_STATE={ENDED:0,PLAYING:1,PAUSED:2,BUFFERING:3},WATCH=.8;
/** The YouTube IFrame API, loaded once. */
function youtube(ready){
  if(window.YT?.Player)return ready();
  const before=window.onYouTubeIframeAPIReady;
  window.onYouTubeIframeAPIReady=()=>{try{before?.();}catch{}ready();};
  if(!document.querySelector('script[data-yt-api]')){const s=document.createElement('script');s.src='https://www.youtube.com/iframe_api';s.async=true;s.dataset.ytApi='';document.head.append(s);}
}
Object.assign(ENGINES,{
  /* With a hand-reviewed video the step is done one of two ways:
   *   영상 보며 하기 — the MIC IS OFF (no tuner, no recording, nothing measured). The step's clock runs only while the
   *     video really plays: pausing, buffering, a hidden page or leaving the screen stop it. Only seconds played in
   *     order are "watched" (a jump forward is not), and 80 % watched lets the step be finished. After the video the
   *     same step goes on as 혼자 해 보기: the timer, with the tuner where the exercise has one.
   *   타이머로 하기 (also 영상이 재생되지 않나요? and 맞지 않아요) — the timer; the step can be finished.
   * Without a video it is the timer. Reference notes, 음계 듣기 and the metronome never count time. What changed on the
   * step (seconds watched, 타이머로 하기) is kept in the running session (ctx.save) so leaving and coming back goes on. */
  guide(r){
    const st=r.st,g=st.guide||(st.guide={}),ctx=r.ctx;
    const seen=new Set((Array.isArray(g.seen)?g.seen:[]).filter(Number.isInteger));
    let part=g.video&&!g.timer&&!g.after?'video':'solo',player=null,loaded=false,last=null,clockOn=false,opening=false,h=D.holdStart();
    let note=g.reference?(g.reference.notes.includes(g.note)?g.note:g.reference.initial):null;
    let metro=null,metroPending=false,bpm=g.metronome?.bpm||75,beats=g.metronome?.beats||4;
    const S=()=>window.YT?.PlayerState||YT_STATE;
    const duration=()=>Number(g.duration)||0;
    const watched=()=>{const d=Math.floor(duration());return d>0?Math.min(1,seen.size/d):0;};
    const canFinish=()=>!g.video||!!g.timer||!!g.after||watched()>=WATCH;
    const keep=()=>{g.seen=[...seen].sort((a,b)=>a-b);if(note!=null)g.note=note;ctx.save?.();};
    /** The set's clock for this step: on only while the video plays (or the timer runs). */
    const clock=on=>{if(on===clockOn)return;clockOn=on;if(on)ctx.start();else ctx.pause();};
    const poll=()=>{
      if(!player||!loaded)return;
      let t;try{t=Number(player.getCurrentTime?.())||0;}catch{return;}
      if(clockOn&&last!=null&&t>=last&&t-last<2.5)for(let k=Math.floor(last);k<Math.floor(t);k++)seen.add(k);
      last=clockOn?t:null;
    };
    const dropPlayer=()=>{const p=player;player=null;loaded=false;last=null;if(p)setTimeout(()=>{try{p.destroy?.();}catch{}},0);};
    const show=()=>{
      text(r.q('[data-guide-time]'),'연습 시간 '+mmss(ctx.elapsed()));
      if(part!=='video')return;
      const d=duration();text(r.q('[data-guide-watch]'),'영상 '+mmss(seen.size)+' / '+(d?mmss(d):'—'));
      const bar=r.q('[data-guide-watchbar]');if(bar)bar.style.width=Math.round(watched()*100)+'%';
    };
    const words=()=>{
      if(part==='video'){
        const left=canFinish()?'다 봤으면 끝내도 돼요':'영상을 80% 넘게 보면 끝낼 수 있어요 · 지금 '+Math.round(watched()*100)+'%';
        if(!loaded){r.word('영상을 불러오고 있어요','wait');r.sub('영상이 재생되는 동안만 연습 시간을 세요');return;}
        if(r.state==='doing'){r.word(clockOn?'영상을 보며 따라 해요':'영상을 기다리고 있어요',clockOn?'go':'wait');r.sub(left);return;}
        r.word(seen.size?'이어서 볼 수 있어요':'준비되면 영상을 틀어요','wait');r.sub(seen.size?left:'영상이 재생되는 동안만 연습 시간을 세요');return;
      }
      if(r.state==='doing'){if(!r.mic){r.word('하고 있어요','go');r.sub(g.tuner&&!opening?'음정 바늘 없이 타이머로 해요':'');}return;}
      r.word(g.after&&!g.solo?'이제 혼자 해 봐요':ctx.elapsed()>0?'이어서 해요':'준비되면 시작해요','wait');
      r.sub(g.tuner?'시작하면 음정 바늘이 켜져요 · 이 화면에서만 듣고 녹음하지 않아요':'시작한 동안만 연습 시간을 세요');
    };
    const timeRow=line=>'<p class="dset-guide-time"><b data-guide-time>연습 시간 '+mmss(ctx.elapsed())+'</b><span>'+esc(line)+'</span></p>';
    const seg=()=>g.video?'<div class="dset-seg" role="group" aria-label="연습 방법"><button type="button" data-guide-part="video" aria-pressed="'+(part==='video')+'">영상 보며 하기</button>'+
      '<button type="button" data-guide-part="solo" aria-pressed="'+(part==='solo')+'">'+(g.after||watched()>=WATCH?'혼자 해 보기':'타이머로 하기')+'</button></div>':'';
    const feedback=()=>{
      const good=(V.db.videoFeedback||[]).some(f=>f.exerciseKey===g.key&&f.videoId===g.video.id&&f.verdict==='good');
      return '<div class="dset-guide-feedback" data-guide-feedbacks><span>이 영상이 이 연습에 맞았나요?</span><span class="dset-guide-pair"><button type="button" class="dset-chip" data-guide-feedback="good" aria-pressed="'+good+'">맞아요</button>'+
        '<button type="button" class="dset-chip" data-guide-feedback="bad" aria-pressed="false">맞지 않아요</button></span></div>';
    };
    const videoHtml=()=>'<div class="dset-video"><div id="dset-youtube"></div></div>'+
      '<p class="dset-video-meta"><span>연습 영상 · '+esc(g.video.title)+'</span><small data-guide-watch></small></p><div class="dset-holdbar dset-watchbar" aria-hidden="true"><i data-guide-watchbar></i></div>'+
      timeRow('영상이 재생되는 동안만 세요')+
      '<div class="dset-guide-note" data-guide-mic-off><p><strong>마이크 꺼짐</strong><span>영상 소리가 섞이지 않게</span></p><small>영상이 나오는 동안은 재지도, 녹음하지도 않아요.'+(g.tuner?' 영상이 끝나면 ‘혼자 해 보기’에서 음정 바늘을 켜요.':'')+'</small></div>'+
      '<p class="dset-guide-next">다음: 혼자 해 보기'+(g.tuner?' · 음정 바늘 켜짐':'')+'</p>'+feedback()+
      '<button type="button" class="dset-quiet dset-guide-fallback" data-guide-fallback>영상이 재생되지 않나요? 타이머로 연습하기</button>';
    const refHtml=()=>{
      const ref=g.reference;if(!ref)return '';
      return '<div class="dset-guide-ref"><label><span>기준음 높이</span><select data-guide-note aria-label="기준음 높이">'+ref.notes.map((n,i)=>'<option value="'+n+'"'+(n===note?' selected':'')+'>'+['낮게','보통','높게'][i]+' · '+D.noteName(n)+'</option>').join('')+'</select></label>'+
        '<span class="dset-guide-pair"><button type="button" class="dset-chip" data-guide-ref><i class="ph ph-speaker-high" aria-hidden="true"></i>기준음 듣기</button>'+
        (g.scale?'<button type="button" class="dset-chip" data-guide-scale><i class="ph ph-music-notes" aria-hidden="true"></i>음계 듣기</button>':'')+'</span>'+
        '<small>'+(g.scale?'음계는 고른 높이에서 '+esc(g.scale.names.join(' '))+' 순서로 들려줘요. ':'')+'먼저 듣고 편한 높이에서 따라 불러요. 소리를 들어도 연습 시간은 세지 않아요.</small></div>';
    };
    const tunerHtml=()=>g.tuner?'<div class="dset-tuner" data-guide-tuner><div class="dset-track" aria-hidden="true"><i class="dset-zone"></i><i class="dset-needle" data-run-needle></i></div>'+
      '<div class="dset-track-labels" aria-hidden="true"><span>낮음</span><span>맞음</span><span>높음</span></div><div class="dset-holdbar" aria-hidden="true"><i data-run-hold></i></div>'+
      '<p class="dset-rule" data-guide-hold>목표음 4초 유지 · 0.0초</p></div>':'';
    const soloHtml=()=>timeRow('시작한 동안만 세요')+(g.lines?.length?'<ol class="dset-guide-lines">'+g.lines.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ol>':'')+refHtml()+tunerHtml();
    const beatsHtml=()=>Array.from({length:beats},(_,i)=>'<i data-beat="'+i+'"></i>').join('');
    const metroHtml=()=>!metro?'':'<section class="dset-metro" aria-label="메트로놈"><div class="dset-metro-row">'+
      '<button type="button" class="dset-chip" data-bpm-step="-5" aria-label="BPM 5 낮추기">−</button><label class="dset-metro-bpm"><input type="number" data-bpm min="40" max="240" step="1" value="'+bpm+'" aria-label="메트로놈 BPM"><span>BPM</span></label>'+
      '<button type="button" class="dset-chip" data-bpm-step="5" aria-label="BPM 5 높이기">+</button><label class="dset-metro-meter">박자<select data-meter aria-label="메트로놈 박자">'+[2,3,4,6].map(n=>'<option value="'+n+'"'+(n===beats?' selected':'')+'>'+n+'박</option>').join('')+'</select></label></div>'+
      '<div class="dset-beats" aria-hidden="true">'+beatsHtml()+'</div><button type="button" class="dset-chip" data-metronome aria-pressed="'+!!metro.running+'">'+(metro.running?'메트로놈 끄기':'메트로놈 켜기')+'</button>'+
      '<p class="dset-rule">첫 박은 높은 소리로 알려줘요. 메트로놈만 켜면 연습 시간은 세지 않아요.</p><p class="dset-rule" role="status" data-metro-status></p></section>';
    if(g.metronome&&!g.nonVocal&&window.VzipMetronome)metro=window.VzipMetronome.create({Audio:window.AudioContext||window.webkitAudioContext,
      onBeat:i=>{if(!r.dead)r.host.querySelectorAll('[data-beat]').forEach(d=>d.classList.toggle('active',Number(d.dataset.beat)===i));},
      onState:on=>{if(r.dead)return;const b=r.q('[data-metronome]');if(b){b.textContent=on?'메트로놈 끄기':'메트로놈 켜기';b.setAttribute('aria-pressed',String(on));}if(!on)r.host.querySelectorAll('[data-beat]').forEach(d=>d.classList.remove('active'));}});
    const bindMetro=()=>{
      if(!metro)return;const input=r.q('[data-bpm]'),meter=r.q('[data-meter]'),status=()=>r.q('[data-metro-status]');
      const configure=()=>{const n=Number(input.value);if(!Number.isInteger(n)||n<40||n>240){text(status(),'BPM을 40~240 사이로 입력해 주세요.');input.value=bpm;return;}
        bpm=n;beats=Number(meter.value);metro.configure(bpm,beats);const box=r.q('.dset-beats');if(box)box.innerHTML=beatsHtml();text(status(),'');};
      input.onchange=configure;meter.onchange=configure;
      r.host.querySelectorAll('[data-bpm-step]').forEach(b=>b.onclick=()=>{input.value=Math.min(240,Math.max(40,bpm+Number(b.dataset.bpmStep)));configure();});
      r.q('[data-metronome]').onclick=async()=>{
        if(metro.running){metro.stop();return;}if(metroPending)return;metroPending=true;
        try{configure();r.tones?.stop();audioSession('playback');await metro.start(bpm,beats);}catch(e){if(!r.dead)text(status(),e.message);}finally{metroPending=false;}
      };
    };
    const draw=()=>{const box=r.q('[data-run-stage]');if(!box||r.dead)return;box.innerHTML=api.stage();api.bind();r.say(api.say());words();show();r.paintState();};
    const afterVideo=()=>{
      r.stopLoop();r.state=ctx.elapsed()>0?'paused':'ready';
      if(watched()>=WATCH){g.after=true;keep();dropPlayer();part='solo';draw();r.word('영상을 다 봤어요','exact');return;}
      keep();words();show();r.paintState();V.toast('영상을 80% 넘게 봐야 끝낼 수 있어요. 다시 보거나 타이머로 해요.');
    };
    const videoState=data=>{
      const s=S();poll();
      if(data===s.PLAYING){
        // Playing without being asked (the page came back, the system resumed it): it waits for the button.
        if(r.state!=='doing'){try{player.pauseVideo();}catch{}return;}
        clock(true);try{last=Number(player.getCurrentTime())||0;}catch{last=0;}
      }else{
        clock(false);last=null;
        if(data===s.ENDED)return afterVideo();
        if(data===s.PAUSED&&r.state==='doing')return r.pauseRun();
      }
      words();show();r.paintState();
    };
    const attach=()=>{
      if(part!=='video'||!g.video)return;
      youtube(()=>{
        if(r.dead||part!=='video'||player||!document.getElementById('dset-youtube')||!window.YT?.Player)return;
        let mine=null;
        mine=player=new window.YT.Player('dset-youtube',{videoId:g.video.id,playerVars:{playsinline:1,controls:0,disablekb:1,fs:0,rel:0,origin:location.origin},events:{
          onReady:e=>{if(r.dead||player!==mine)return;loaded=true;try{e.target.getIframe?.()?.setAttribute('tabindex','-1');}catch{}
            const d=Number(e.target.getDuration?.())||0;if(d>0)g.duration=d;words();show();r.paintState();},
          onStateChange:e=>{if(!r.dead&&player===mine)videoState(e.data);}}});
      });
    };
    const switchTo=next=>{
      if(next===part||r.dead)return;
      if(r.state==='doing')r.pauseRun();
      poll();clock(false);dropPlayer();
      // 타이머로 하기 lets the step be finished without the video (as its own screen did).
      if(next==='solo'&&!g.after)g.timer=true;
      part=next;keep();r.stopLoop();r.state=ctx.elapsed()>0?'paused':'ready';draw();
    };
    const openTuner=async()=>{
      if(opening||r.mic)return;opening=true;r.primary.disabled=true;audioSession('play-and-record');
      try{
        const mic=await openMic();
        if(r.dead||r.state!=='doing'||part!=='solo'){mic.close();return;}
        r.mic=mic;ctx.setMic('granted');h=D.holdStart();r.quietFor=0;
      }catch{ctx.setMic('denied');audioSession('playback');if(!r.dead)r.notice?.('마이크를 쓸 수 없어서 음정 바늘 없이 타이머로 해요.');}
      finally{opening=false;if(!r.dead){r.primary.disabled=false;words();}}
    };
    const result=()=>({mode:'guide',...(g.video&&!g.timer?{}:{timer:true})});
    const api={custom:true,say:()=>D.shortTitle(st),
      stage:()=>'<div class="dset-guide" data-guide data-part="'+part+'">'+seg()+(part==='video'?videoHtml():soloHtml())+
        '<button type="button" class="dset-chip dset-guide-finish" data-guide-finish'+(canFinish()&&r.state!=='doing'&&ctx.elapsed()>0?'':' hidden')+'><i class="ph ph-check" aria-hidden="true"></i>다 했어요</button>'+metroHtml()+'</div>',
      bind(){
        r.host.querySelectorAll('[data-guide-part]').forEach(b=>b.onclick=()=>switchTo(b.dataset.guidePart));
        r.q('[data-guide-fallback]')?.addEventListener('click',()=>switchTo('solo'));
        r.host.querySelectorAll('[data-guide-feedback]').forEach(b=>b.onclick=()=>{
          if(!g.video||r.dead)return;const verdict=b.dataset.guideFeedback;
          if(!V.guidedVideoFeedback?.(g.key,g.video.id,verdict))return V.toast('저장하지 못했어요. 다시 시도해 주세요.','error');
          if(verdict!=='bad'){b.setAttribute('aria-pressed','true');V.toast('영상 평가를 저장했어요.');return;}
          // 맞지 않아요: this video is not offered for this exercise again, and the step goes on with the timer.
          if(r.state==='doing')r.pauseRun();
          poll();clock(false);dropPlayer();g.video=null;part='solo';keep();r.stopLoop();r.state=ctx.elapsed()>0?'paused':'ready';draw();
          V.toast('이 연습에서는 해당 영상을 다시 추천하지 않을게요.');
        });
        r.q('[data-guide-finish]')?.addEventListener('click',()=>{if(!r.dead&&canFinish())r.complete(result());});
        const select=r.q('[data-guide-note]');
        if(select)select.onchange=()=>{r.tones?.stop();note=Number(select.value);h=D.holdStart();keep();};
        const listen=play=>()=>{if(r.dead||r.state==='doing'||note==null)return;metro?.stop();audioSession('playback');r.tones?.stop();play();};
        r.q('[data-guide-ref]')?.addEventListener('click',listen(()=>r.tone(note,.05,1.05)));
        r.q('[data-guide-scale]')?.addEventListener('click',listen(()=>{
          const start=g.scale.notes.reduce((a,b)=>Math.abs(b-note)<Math.abs(a-note)?b:a);
          g.scale.offsets.forEach((o,i)=>r.tone(start+o,.05+i*.42,.37));
        }));
        bindMetro();attach();
      },
      ready:words,
      primaryText(state){
        r.primary.disabled=part==='video'&&!loaded&&state!=='doing';
        // The big button is 다 했어요 while doing once the step can be finished (bright), else 잠깐 멈춤 (quiet).
        r.host.dataset.finish=state==='doing'&&canFinish()?'1':'';
        if(state==='doing')return canFinish()?'다 했어요':'잠깐 멈춤';
        if(part==='video')return !loaded?'영상 불러오는 중…':seen.size?'영상 이어 보기':'영상 재생';
        return g.after&&!g.solo?'혼자 해 보기':ctx.elapsed()>0?'계속하기':'시작하기';
      },
      pausable:()=>canFinish(),
      begin(){
        if(r.dead||r.state==='doing')return;
        if(part==='video'){
          if(!loaded||!player)return;
          audioSession('playback');
          try{if(player.getPlayerState?.()===S().ENDED)player.seekTo?.(0,true);}catch{}
          r.state='doing';r.paintState();r.startLoop();words();
          try{player.playVideo();}catch{}
          return;
        }
        r.tones?.stop();g.solo=true;
        r.state='doing';clock(true);h=D.holdStart();keep();
        const finish=r.q('[data-guide-finish]');if(finish)finish.hidden=true;
        r.paintState();r.startLoop();words();show();
        if(g.tuner&&ctx.mic()!=='off')openTuner();
      },
      press(){if(canFinish())return r.complete(result());r.pauseRun();},
      /* The runner's 잠깐 멈춤 (and a hidden page): the video pauses, the clock stops; the mic is closed by the runner. */
      pause(){
        if(part==='video'){poll();try{const s=player?.getPlayerState?.();if(s===S().PLAYING||s===S().BUFFERING)player.pauseVideo();}catch{}}
        clock(false);last=null;keep();
        const finish=r.q('[data-guide-finish]');if(finish)finish.hidden=!(canFinish()&&ctx.elapsed()>0);
      },
      hide(){metro?.stop();},
      paint:()=>{show();r.q('[data-guide-part="solo"]')&&text(r.q('[data-guide-part="solo"]'),g.after||watched()>=WATCH?'혼자 해 보기':'타이머로 하기');},
      tick(dt){
        if(part==='video'){
          poll();
          // The clock follows the player itself: buffering or a stall is not playing.
          try{if(clockOn&&player?.getPlayerState?.()!==S().PLAYING){clock(false);last=null;}}catch{}
          words();show();r.paintState();return;
        }
        show();
        if(!r.mic||note==null)return;
        const heard=r.mic.read(),cents=centsFrom(heard,note),hint=r.hush(heard,dt);
        D.holdTick(h,cents,dt,{tolerance:25,need:4});
        const w=D.word(cents,25);r.word(w.text,w.key);
        const needle=r.q('[data-run-needle]');if(needle){needle.style.left=(50+Math.max(-45,Math.min(45,(cents||0)*.9)))+'%';needle.dataset.on=cents==null?'':'1';}
        const bar=r.q('[data-run-hold]');if(bar)bar.style.width=Math.round(Math.min(1,h.held/4)*100)+'%';
        text(r.q('[data-guide-hold]'),'목표음 '+D.noteName(note)+' 4초 유지 · '+Math.min(4,h.best).toFixed(1)+'초');
        r.q('[data-guide-tuner]')?.classList.toggle('is-on',h.ok);
        r.sub(hint||(cents==null?'':(cents>0?'+':'')+cents+' cent'));
      },
      cancel(){poll();clock(false);last=null;keep();const p=player;player=null;loaded=false;try{p?.destroy?.();}catch{}try{metro?.destroy();}catch{}metro=null;},
      result};
    return api;
  }
});

/* ---------- the screen ---------- */
function mount(host,ctx){
  PIANO?.warm(); // the piano files load while the step is read (nothing is written)
  const s=ctx.session,st=s.steps[s.index],mode=D.modeOf(st),e=st.exercise?D.exercise(st.exercise):null;
  delete host.dataset.phase;delete host.dataset.bar;
  const r={host,ctx,st,mode,e,state:'ready',dead:false,timer:0,last:0,mic:null,tones:null,comfort:null,gate:'',
    reduced:!!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,q:sel=>host.querySelector(sel)};
  const needsRange=['hold','follow','vibrato','scale','siren','harmony'].includes(mode);
  // The exercise as it is done at the step reached (“멈” 롱톤 8초 · 높은 음, 비브라토 “오~”).
  if(r.e&&D.adapt)r.e=D.adapt(r.e,area=>areaNow(area)?.step||0,areaNow);
  r.comfort=needsRange?ctx.comfort():null;
  // 곡 맞춤 (st.fit): the exercise made to the song — again once the comfortable range is known (build()).
  const plainE=r.e;songStep=!!(st.fit&&st.fit.tag==='song');
  const fitE=()=>{if(plainE&&st.fit&&SF)r.e=SF.apply(plainE,st.fit,{comfort:r.comfort,step:areaNow('rhythm')?.step||0});};
  const fitWhy=()=>r.e?.fitNote||st.fit?.why||'';
  r.say=value=>text(r.q('[data-run-say]'),value);
  r.word=(value,key)=>{const el=r.q('[data-run-word]');if(el){text(el,value);el.dataset.tone=key||'';}};
  r.sub=value=>text(r.q('[data-run-sub]'),value);
  /** 소리 안내 (2026-11-25: a measure that heard nothing just ran out) — the ONE hint system of the singer's turn:
   * after HUSH seconds with no note heard, say why — nothing reaches the mic, the voice is very quiet (then also the
   * mic pill on the lane says so: 휴대폰을 입에서 한 뼘쯤 가까이), or it is there but not one clear note. '' while a
   * note is heard. Call with the reading (null = none) every tick of the singing part; r.quietFor=0 when it starts. */
  r.quietFor=0;
  r.hush=(heard,dt)=>{
    if(heard){r.quietFor=0;r.lane?.hint(false);return '';}
    r.quietFor+=dt;if(r.quietFor<HUSH||!r.mic)return '';
    const level=r.mic.level?.()||0;r.lane?.hint(level<.004);
    return level<.0015?'소리가 안 들려요 · 폰 아래쪽 마이크를 막지 않았는지 봐 주세요':level<.004?'소리가 작게 들려요 · 휴대폰을 입에서 한 뼘쯤 가까이':'음이 또렷하게 안 잡혀요 · “음~”처럼 한 음으로 길게 내 보세요';
  };
  /** The lane of the step in hand (app/pitch-lane.js), in the stage's [data-run-lane]. */
  r.mountLane=opts=>{r.lane?.destroy();r.lane=null;const el=r.q('[data-run-lane]');if(el&&V.pitchLane)r.lane=V.pitchLane(el,{reduced:r.reduced,...opts});return r.lane;};
  const dropLanes=()=>{r.lane?.destroy();r.lane=null;r.replayLane?.destroy();r.replayLane=null;};
  r.audio=audioSession;
  r.tone=(midi,delay,dur,level)=>{r.tones||=tones();const t=r.tones;if(!t)return;if(t.ctx.state==='running')t.play(midi,delay,dur,level);else t.ctx.resume?.().then(()=>{if(r.tones===t&&!r.dead)t.play(midi,delay,dur,level);}).catch(()=>{});};
  r.cue=(high=0)=>{try{navigator.vibrate?.(60);}catch{}if(r.tones?.ctx.state==='running')r.tones.play(high?84:79,0,.12,.07,true);};
  r.startLoop=()=>{clearInterval(r.timer);r.last=Date.now();r.timer=setInterval(()=>{
    if(r.dead||!host.isConnected){r.destroy();return;}
    const now=Date.now(),dt=Math.min(.5,Math.max(0,(now-r.last)/1000));r.last=now;
    if(r.state==='doing')r.engine.tick(dt);
    // The mic pill on the lane: the level of a fresh window, while listening (hidden without the mic).
    if(r.lane&&r.state==='doing')r.lane.level(r.mic?.level?r.mic.level(true):null);
  },r.engine?.fast?40:100);};
  r.stopLoop=()=>{clearInterval(r.timer);r.timer=0;};
  const release=()=>{r.stopLoop();dropLanes();r.mic?.close();r.mic=null;r.tones?.close();r.tones=null;r.engine?.cancel?.();audioSession('auto');
    document.removeEventListener('visibilitychange',hidden);window.removeEventListener('pagehide',hidden);};
  r.complete=result=>{if(r.dead)return;r.dead=true;release();ctx.finish('done',result);};
  /** A measuring exercise is over: its result on screen (the clock stopped, the mic closed), then 다음으로.
   * replay {takes:[{label, rows, targets, trail, spot?, fix?}], pick, fix}: 결과 다시 보기 — what was just sung on a
   * frozen lane (chips switch between notes / rounds) with "여기를 고쳐 봐요". Held in memory here only: never in the
   * step's result, its measures or anything saved. */
  r.showResult=(html,replay=null)=>{
    if(r.dead)return;r.stopLoop();r.tones?.stop();r.wasMic=!!r.mic;r.mic?.close();r.mic=null;ctx.pause();dropLanes();
    r.state='result';r.q('[data-run-stage]').innerHTML=html;
    if(replay?.takes?.length)showReplay(replay);
    r.paintState();
  };
  function showReplay({takes,pick,fix=[]}){
    const big=r.q('[data-result-big]');if(!big)return;
    let sel=Math.max(0,Math.min(takes.length-1,Number.isInteger(pick)?pick:takes.length-1));
    big.insertAdjacentHTML('afterend','<div class="dset-replay" data-run-replay>'+(takes.length>1?'<div class="dset-replay-chips" role="group" aria-label="다시 볼 곳">'+
      takes.map((t,k)=>'<button type="button" class="dset-rchip" data-replay="'+k+'" aria-pressed="'+(k===sel)+'">'+esc(t.label)+'</button>').join('')+'</div>':'')+
      '<div data-replay-lane></div><section class="dset-fix" data-run-fix aria-label="여기를 고쳐 봐요"><h3>여기를 고쳐 봐요</h3><ul data-fix-lines></ul></section></div>');
    const el=r.q('[data-replay-lane]');
    r.replayLane=V.pitchLane?V.pitchLane(el,{reduced:r.reduced,mode:'fit',rows:takes[sel].rows,targets:takes[sel].targets}):null;
    const show=k=>{
      sel=k;const t=takes[k],lines=t.fix||fix,box=r.q('[data-run-replay]');
      r.replayLane?.set({rows:t.rows,targets:t.targets}).load(t.trail).mark(t.spot||null).freeze();
      const ul=r.q('[data-fix-lines]');if(ul)ul.innerHTML=lines.map(l=>'<li>'+esc(l)+'</li>').join('');
      const card=r.q('[data-run-fix]');if(card)card.hidden=!lines.length;
      r.host.querySelectorAll('[data-replay]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.replay)===k)));
      if(box)box.dataset.pick=String(k);
    };
    r.host.querySelectorAll('[data-replay]').forEach(b=>b.onclick=()=>show(Number(b.dataset.replay)));
    show(sel);
  }

  const songWhy=D.songWhy?.(st,s.steps)||'';
  const tl=D.timeline(s.steps,s),label=D.labelOf(st),last=ctx.lastLine?.()||'',lastSkipped=!!s.steps[s.index-1]?.skipped,task=D.applyInfo?.(st)||null;
  // Before the comfortable range is known a note exercise only says what it is; the range is asked at 시작하기.
  // Its line is the exercise as it is done at the step reached (r.e: 음 따라 부르기 3초 under 음정 2단계), not the catalogue's.
  const waiting=()=>({say:()=>r.e.text,stage:()=>'',ready(){r.word('준비되면 시작해요','wait');r.sub('처음 한 번만, 편한 음 높이를 물어봐요');},result:()=>({})});
  const build=()=>{fitE();r.engine=needsRange&&!r.comfort?waiting():ENGINES[mode](r);const f=r.q('[data-run-fit] span');if(f)text(f,fitWhy());};
  const html=()=>'<header class="dset-top"><button type="button" class="dset-x" data-run-exit aria-label="나가기 · 오늘 안에 이어서 할 수 있어요"><i class="ph ph-x" aria-hidden="true"></i></button>'+
    '<ol class="dset-bar" aria-hidden="true">'+tl.map(x=>'<li class="is-'+x.state+'"></li>').join('')+'</ol><span class="dset-count"><span data-run-count-all>'+(s.index+1)+' / '+s.steps.length+'</span></span></header>'+
    (last?'<p class="dset-last" data-run-last'+(lastSkipped?' data-skipped':'')+'><i class="ph ph-'+(lastSkipped?'skip-forward':'check')+'" aria-hidden="true"></i>'+esc(last)+'</p>':'')+
    '<p class="dset-name" data-run-name><b>'+esc(label)+'</b>'+((mode==='free'&&!task)||mode==='guide'||mode==='voice'?'':'<span>'+esc(D.shortTitle(st))+'</span>')+(st.optional?'<span>선택</span>':'')+
      (st.mic?'<span class="dset-badge"><i class="ph ph-microphone" aria-hidden="true"></i>마이크</span>':'')+'<span class="dset-badge">'+(mode==='voice'?'30초 · 시간은 따로':'약 '+st.minutes+'분')+'</span></p>'+
    '<h2 class="dset-say" id="pset-step-title" data-run-say></h2>'+
    '<div class="dset-singbox" data-run-singbox></div>'+
    '<p class="dset-why" data-run-why>'+esc(ctx.why?.(st)||st.why||'')+'</p>'+
    // Made to the person's record or step (D.adapt: “스~” 길이 · 사이렌 폭): one green line that says so.
    (r.e?.adaptNote?'<p class="dset-adapt" data-run-adapt><i class="ph ph-sliders-horizontal" aria-hidden="true"></i>'+esc(r.e.adaptNote)+'</p>':'')+
    // 곡 맞춤: why this exercise is like this today (the song's range, key, long notes, measures …).
    (fitWhy()?'<p class="dset-adapt dset-fit" data-run-fit><i class="ph ph-music-notes" aria-hidden="true"></i><b>왜</b> <span>'+esc(fitWhy())+'</span></p>':'')+
    (task?'<p class="dset-task-why" data-run-task="'+esc(task.key)+'">'+esc(task.why)+'</p>':'')+
    // Why this song is in the set (곡에 적용하기 · 녹음 · a goal about a song): one short line.
    (songWhy?'<p class="dset-task-why" data-run-song-why>'+esc(songWhy)+'</p>':'')+
    '<div class="dset-stage" data-run-stage></div>'+
    '<p class="dset-word" data-run-word role="status" aria-live="polite"></p><p class="dset-sub" data-run-sub></p>'+
    (ctx.note?.(st)||'')+
    '<div class="dset-actions"><button type="button" class="dset-primary" data-run-primary></button>'+
      '<div class="dset-second"><button type="button" data-run-redo>다시</button><button type="button" data-run-pause hidden>잠깐 멈춤</button><button type="button" data-run-skip>건너뛰기</button></div>'+
      '<button type="button" class="dset-quiet" data-run-stop>여기까지 하고 마치기</button>'+
      // 순서 바꾸기: before a step is started, the steps still to do can be reordered, retimed or taken out (app/practice-set.js).
      (ctx.edit?'<button type="button" class="dset-quiet" data-run-edit hidden><i class="ph ph-list-numbers" aria-hidden="true"></i> 순서 바꾸기</button>':'')+'</div>';
  const drawStage=()=>{
    dropLanes();
    const head=r.engine.head?.()||'';r.q('[data-run-singbox]').innerHTML=head;host.dataset.sing=head?'1':'';
    r.q('[data-run-stage]').innerHTML=r.engine.stage();host.dataset.lane=r.q('[data-run-lane]')?'1':'';
    r.say(r.engine.say());r.engine.bind?.();r.engine.ready?.();
  };

  r.paintState=()=>{
    host.dataset.state=r.state;host.dataset.mode=mode;
    const p=r.primary,redo=r.q('[data-run-redo]'),pauseB=r.q('[data-run-pause]');
    const label=r.gate?'':r.state==='result'?'다음으로':r.engine.primaryText?.(r.state)||(r.state==='doing'?'잠깐 멈춤':r.state==='paused'?'계속하기':'시작하기');
    if(!r.gate)text(p,label);
    // 다시: once something was started. The person's own step pauses with a small button (its big one is 다 했어요).
    redo.hidden=r.state==='ready'||mode==='take'||mode==='guide'||mode==='voice'||r.engine.wall;
    pauseB.hidden=!((r.engine.wall||r.engine.pausable?.())&&r.state==='doing');pauseB.setAttribute('aria-label','일시정지');
    const edit=r.q('[data-run-edit]');if(edit)edit.hidden=!(r.state==='ready'&&!r.gate&&!(ctx.elapsed?.()>0));
  };

  /* Gates before the first start of a step: the comfortable range (once ever) and the mic (once, with why). */
  function askRange(){
    r.gate='range';host.dataset.gate='range';
    const types=window.VzipVoiceCheckModel?.VOICE_TYPES||[{key:'low',label:'낮은 목소리',ref:53},{key:'mid',label:'중간 목소리',ref:60},{key:'high',label:'높은 목소리',ref:65}];
    let chosen=null;
    r.say('편한 음 높이를 한 번만 알려 주세요');
    r.q('[data-run-stage]').innerHTML='<div class="dset-ask" data-run-ask="range" role="group" aria-label="편한 음 높이">'+types.map(t=>'<button type="button" class="dset-choice" data-range="'+t.ref+'" aria-pressed="false"><strong>'+esc(t.label)+'</strong><small>'+esc(D.noteName(t.ref))+' 근처</small></button>').join('')+'</div>';
    r.word('눌러서 들어 보세요','wait');r.sub('말할 때처럼 편하게 낼 수 있는 높이를 골라요. 녹음이 쌓이면 잰 음역으로 바뀌어요.');
    text(r.primary,'이 높이로 할게요');r.primary.disabled=true;
    host.querySelectorAll('[data-range]').forEach(b=>b.onclick=()=>{
      chosen=Number(b.dataset.range);host.querySelectorAll('[data-range]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));
      audioSession('playback');r.tones?.stop();r.tone(chosen,.05,.9);r.primary.disabled=false;
    });
    r.gateDone=()=>{
      if(chosen==null)return;
      const c=ctx.saveComfort({low:chosen-2,high:chosen+7});if(!c)return;
      r.comfort=c;r.gate='';delete host.dataset.gate;build();drawStage();begin();
    };
  }
  function askMic(){
    r.gate='mic';host.dataset.gate='mic';
    r.say('마이크를 켜도 될까요?');
    r.q('[data-run-stage]').innerHTML='<div class="dset-ask" data-run-ask="mic"><p>'+esc(r.engine.micWhy||'음이 맞는지 바로 알려 드리려고 소리를 들어요. 이 화면에서만 듣고, 녹음하거나 저장하지 않아요.')+'</p>'+
      '<button type="button" class="dset-chip" data-mic-off>마이크 없이 타이머로 하기</button></div>';
    r.word('','');r.sub('');text(r.primary,'마이크 켜기');
    r.q('[data-mic-off]').onclick=()=>{ctx.setMic('off');r.gate='';delete host.dataset.gate;drawStage();begin();};
    r.gateDone=async()=>{
      r.primary.disabled=true;
      const ok=await connectMic();
      if(r.dead)return;
      r.primary.disabled=false;r.gate='';delete host.dataset.gate;drawStage();
      if(!ok)notice(noMicText());
      begin();
    };
  }
  const noMicText=()=>mode==='hiss'?'마이크를 쓸 수 없어서 시간만 재요. 세기는 재지 않아요.':mode==='hold'||mode==='harmony'?'마이크를 쓸 수 없어서 타이머로 진행해요. 기기 설정에서 마이크를 허용하면 음정을 바로 알려 드려요.':
    '마이크를 쓸 수 없어서 타이머로 진행해요. 이번에는 재지 않아요. 기기 설정에서 마이크를 허용하면 기본기 단계를 잴 수 있어요.';
  const notice=r.notice=message=>{const el=r.q('[data-run-notice]')||Object.assign(document.createElement('p'),{className:'dset-notice'});el.dataset.runNotice='';el.setAttribute('role','status');el.textContent=message;r.q('[data-run-stage]').after(el);};
  async function connectMic(){
    audioSession('play-and-record');
    try{const mic=await openMic();if(r.dead){mic.close();return false;}r.mic=mic;ctx.setMic('granted');return true;}
    catch(error){ctx.setMic('denied');audioSession('playback');return false;}
  }
  async function begin(){
    if(r.dead||r.state==='doing')return;
    if(r.engine.custom)return r.engine.begin();
    if(needsRange&&!r.comfort)return askRange();
    // “스~” 길게 asks too when a set made before 2026-11-30 kept it without the mic (its time never needs it).
    if(MIC_MODES.includes(mode)&&(st.mic||mode==='hiss')){
      const known=ctx.mic();
      if(!known)return askMic();
      if(known==='granted'&&!r.mic){
        r.primary.disabled=true;const ok=await connectMic();if(r.dead)return;r.primary.disabled=false;
        if(!ok)notice(noMicText());
      }else if(known!=='granted'&&mode!=='hiss'&&!r.q('[data-run-notice]'))notice(mode==='hold'||mode==='harmony'?'마이크 없이 타이머로 진행해요.':'마이크 없이 타이머로 진행해요. 이번에는 재지 않아요.');
    }
    if(!r.mic)audioSession('playback');
    // The cue and reference sounds are unlocked inside this tap.
    r.tones||=tones();try{await Promise.race([r.tones?.ctx.resume?.(),new Promise(done=>setTimeout(done,250))]);}catch{}
    if(r.dead)return;
    const again=r.state==='paused';
    r.state='doing';ctx.start();
    if(again&&r.engine.resume)r.engine.resume();else if(!again)r.engine.start();
    r.paintState();r.startLoop();
  }
  function pauseRun(){
    if(r.state!=='doing')return;
    r.state='paused';r.engine.pause?.();ctx.pause();r.stopLoop();r.tones?.stop();r.mic?.close();r.mic=null;r.lane?.level(null);
    r.engine.paint?.();r.paintState();r.word('잠깐 멈췄어요','wait');
  }
  r.destroy=()=>{
    if(r.dead)return;r.dead=true;
    const active=r.state==='doing';release();
    // Away from the screen, an exercise cannot go on: its clock stops. The person's own step keeps the set's wall clock.
    if(active&&!r.engine.wall&&!r.engine.custom)ctx.pause();
  };
  function hidden(ev){
    if(r.dead||(ev.type==='visibilitychange'&&!document.hidden))return;
    if(r.engine.hide){r.engine.hide();pauseRun();return;}
    if(r.engine.custom){if(r.state==='doing'){r.engine.cancel();r.stopLoop();r.state='ready';r.paintState();r.engine.ready();r.word('화면을 벗어나서 녹음을 멈췄어요','low');}return;}
    if(!r.engine.wall)pauseRun();
  }

  build();host.innerHTML=html();r.primary=r.q('[data-run-primary]');
  drawStage();
  // A person's own step that is still running (the set's wall clock went on elsewhere) comes back running.
  // Paused with time on it (the pause button, or an answer about a long stretch away): it waits to be carried on.
  if(r.engine.wall&&s.running){r.state='doing';r.engine.resume();r.startLoop();}
  else if(r.engine.wall&&st.elapsed>0)r.state='paused';
  r.paintState();
  r.primary.onclick=()=>{
    if(r.gate)return r.gateDone();
    if(r.state==='result')return r.complete(r.engine.result());
    if(r.engine.custom)return r.state==='doing'?r.engine.press():begin();
    if(r.engine.wall&&r.state==='doing')return r.complete(r.engine.result());
    // An exercise whose big button does something while it runs (“스~” 길게: 다 내쉬었어요); its pause is the small button.
    if(r.state==='doing'&&r.engine.tap)return r.engine.tap();
    if(r.state==='doing')return pauseRun();
    begin();
  };
  r.q('[data-run-pause]').onclick=()=>pauseRun();
  r.q('[data-run-redo]').onclick=()=>{if(r.dead)return;const was=r.state;r.stopLoop();r.tones?.stop();r.engine?.cancel?.();r.mic?.close();r.mic=null;if(was==='doing')ctx.pause();r.state='ready';build();drawStage();r.paintState();ctx.redo?.();};
  r.q('[data-run-skip]').onclick=()=>{if(r.dead)return;const result=r.engine.result?.()||{};r.dead=true;release();ctx.finish('skipped',result);};
  r.q('[data-run-stop]').onclick=()=>{if(r.dead)return;r.dead=true;release();ctx.stop();};
  r.q('[data-run-exit]').onclick=()=>ctx.exit();
  r.q('[data-run-edit]')?.addEventListener('click',()=>{if(r.dead||r.state!=='ready')return;r.dead=true;release();ctx.edit();});
  document.addEventListener('visibilitychange',hidden);window.addEventListener('pagehide',hidden);
  r.begin=begin;r.pauseRun=pauseRun;
  return r;
}
V.dailySetRunner={mount};
})();
