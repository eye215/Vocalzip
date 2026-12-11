/* 곡 맞춤 오늘의 연습 (window.VzipSongFit) — pure model: no DOM, storage or network; also loaded by the Node tests.
 * Owner, 2026-12-06: "기초, 지금레슨받는노래/공연연습중인노래 등 뭐 그렇게 따로 할 수 있게해줘", "아니 지금 부르는 노래에
 * 맞게 말이야", "기초 리듬 이런것도 내가 최근에 주로 부른 노래에서 리듬따와서 연습시키면", "그리고 피아노음 들려주는것도".
 *
 * 1. WHAT TO PRACTISE FOR (the switch at the top of 오늘의 연습):
 *      basic        기초 — exactly the set app/daily-set-model.js build() makes (this file never touches it)
 *      lesson       레슨 곡 — the song of the most recent lesson (lessons[].songIds, newest first)
 *      performance  공연 곡 — the first 공연곡 of the next 나의 공연 in preparation (performances[], kind performance |
 *                   audition); no tab without one
 *      pick         고른 곡 — any song the person picks
 *    The last choice is ONE row per account (synced, merged by id like every practicePlans row), written only on a tap:
 *      practicePlans {id:'practice-basis', kind:'practice-basis', v:1, mode, songId, pickSongId?, listen?, updatedAt}
 *      pickSongId: the song last picked for 고른 곡 (the tab goes back to it after another mode).
 *      listen: 'piano' | 'ta' — what the listen bar of 곡 리듬 plays (피아노 멜로디 / “타” 소리만).
 *    A finished set keeps the basis on its own run row (app/daily-set-model.js save: basis {mode, songId}); a 기초 set
 *    keeps none, as before. Several bases a day are several sessions, so several rows — never merged.
 *
 * 2. WHAT A SONG GIVES (analyse(part) — the sung part of its converted score as VzipScoreNotes reads it, after
 *    VzipMyScore.partFor (내 버전) and moved by VzipMyScore.transposeOf (연습키) when that module is there):
 *      range          the lowest and highest note
 *      key            from <key><fifths>/<mode> (VzipScoreNotes keySig), moved with the 연습키
 *      leaps          the frequent intervals of LEAP (5) semitones or more, inside a phrase
 *      longNotes      notes of LONG (1.5) s or more at the score's tempo, with measure and lyric (the whole word)
 *      phrase         the longest stretch between rests of a beat or more, in seconds at the score's tempo
 *      rhythm         every measure in a meter VzipDailyMeasure.meterOf knows (2/4 3/4 4/4 5/4 2/2 3/8 6/8 9/8 12/8, and
 *                     irregular x/8), each in its own time signature, as onsets in quarter notes with a level:
 *                     1 only notes on the beat (the denominator's note; the dotted quarter in 6/8 9/8 12/8), one on each
 *                     2 the beat split once (in two; in three in compound meters) or a beat left out (a rest, a long note)
 *                     3 finer (16ths in x/4, triplets in a simple meter, duplets in a compound one), or syncopation: a
 *                       note starting off the beat and held (tied) over the next beat
 *                     A pickup (the first measure, shorter than its meter) is padded to a full bar: its notes sit at the
 *                     end, after a rest, as they lead into the next downbeat; a short last measure is padded at its end.
 *                     Other short or overlong measures are left out.
 *    A song without a converted score gives only a range when the app measured one (rangeOnly).
 *
 * 3. THE SET (build): ① 보이스 체크 and the 30-second takes as 기초 has them, then per group the person keeps on:
 *      목 풀기  today's 목 풀기 (not 사이렌) with the song's range said, then 사이렌 over the song's range
 *      호흡    “스~” 길게 내쉬기 to the longest phrase (clamped by breathOuts' rules)
 *      발성    “멈” 롱톤 (else 허밍 롱톤) on the song's long notes
 *      음감    스케일 따라 부르기 in the song's key with its most frequent leap
 *      리듬    “타” 따라 하기 on the song's measures at the person's 리듬 step
 *    then 곡에 적용하기 · <곡> (with today's 가사·표현 task — 공연 연습 within 30 days of D-day, as 기초) and its 녹음.
 *    An exercise turned off in 고르기 gives way to the group's 기초 pick, unchanged. 내 목표 and 숙제 · 레슨 지적 stay in 기초.
 *    Safety: every note stays inside the comfortable range, widened only by the 2 semitones D.sirenNotes allows
 *    (sustained notes: inside the comfortable range). The comfortable range is only known on the doing screen, so
 *    apply(e, fit, {comfort}) places the notes there; build() says what it can without it.
 *    레슨 곡: measures with 레슨 지적 (scoreAnnotations score-point, active) come first for 리듬 and 지속음.
 *
 * 4. 기본기 단계: what the song changed (사이렌 폭 · 지속음 음 · 스케일 · 리듬 마디) is not the measurement the steps were
 *    made for, so those measures are kept with basis:'song' and never counted (fit.tag 'song'). An exercise the song did
 *    not change (“스~” 길게, 맨 위 음 …) is the same measurement and counts as always. */
(function(root,factory){
  const node=typeof module==='object'&&module.exports;
  const req=(path,name)=>node?require(path):root[name];
  const api=factory({D:()=>req('./daily-set-model.js','VzipDailySet'),M:()=>req('./daily-measure-model.js','VzipDailyMeasure'),
    N:()=>req('./score-notes-model.js','VzipScoreNotes'),P:()=>req('./practice-set-model.js','VzipPracticeSet'),
    points:()=>req('./score-points-model.js','VzipScorePointsModel')});
  if(node)module.exports=api;else root.VzipSongFit=api;
})(typeof self!=='undefined'?self:globalThis,dep=>{
'use strict';
const list=v=>Array.isArray(v)?v:[];
const isObj=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const isDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v);
const live=(db,key)=>{const gone=new Set(list(db?.deleted?.[key]).map(String));return list(db?.[key]).filter(x=>isObj(x)&&!gone.has(String(x.id)));};
const round1=n=>Math.round(n*10)/10;
const EPS=1e-6;
const MODES=['basic','lesson','performance','pick'];
const MODE_TITLE={basic:'기초',lesson:'레슨 곡',performance:'공연 곡',pick:'고른 곡'};
const BASIS_ID='practice-basis',BASIS_KIND='practice-basis';
const LEAP=5,LONG=1.5,REST_BEATS=1,MAX_HOLDS=3,RHYTHM_KEEP=24,PAIRS=4;

/* ---------- names ---------- */
const SHARP=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'],FLAT=['C','D♭','D','E♭','E','F','G♭','G','A♭','A','B♭','B'];
const MAJOR_NAME=['C','D♭','D','E♭','E','F','F♯','G','A♭','A','B♭','B'],MINOR_NAME=['C','C♯','D','E♭','E','F','F♯','G','G♯','A','B♭','B'];
const MAJOR_FLATS=new Set([1,3,5,8,10]),MINOR_FLATS=new Set([0,2,3,5,7,10]);
const pc=n=>((n%12)+12)%12;
/** A note name with ♯ or ♭ (the song's key decides which): 61 → "D♭4" in a flat key, "C♯4" otherwise. */
const noteName=(midi,flats=false)=>(flats?FLAT:SHARP)[pc(midi)]+(Math.floor(midi/12)-1);
/** The key of a part: {pc (tonic), minor, name ("A♭" / "F♯m"), word ("A♭ 장조"), flats} moved by `transpose`, or null. */
function keyOf(keySig,transpose=0){
  if(!isObj(keySig)||!Number.isInteger(keySig.fifths))return null;
  const minor=keySig.mode==='minor',major=pc(keySig.fifths*7),tonic=pc((minor?major+9:major)+Math.round(Number(transpose)||0));
  const name=(minor?MINOR_NAME:MAJOR_NAME)[tonic];
  return {pc:tonic,minor,name:name+(minor?'m':''),word:name+' '+(minor?'단조':'장조'),flats:(minor?MINOR_FLATS:MAJOR_FLATS).has(tonic)};
}

/* ---------- reading a song ---------- */
const frac=x=>x-Math.floor(x+EPS);
const onGrid=(x,step)=>{const r=x/step;return Math.abs(r-Math.round(r))<1e-4;};
const M44={beats:4,unit:1,compound:false};
/** The rhythm level of one measure's notes ([{at, dur}] in quarter notes from the bar's start) in its meter
 * ({beats, unit, compound}: VzipDailyMeasure.meterOf; 4/4 without one). */
function levelOf(notes,meter=M44){
  const u=meter.unit,sub=meter.compound?u/3:u/2,clicks=Math.round(meter.beats/u),at=notes.map(n=>n.at);
  if(at.some(x=>!onGrid(x,sub)))return 3;                                  // finer than the beat split once: 16ths, triplets
  if(notes.some(n=>!onGrid(n.at,u)&&n.at+n.dur>(Math.floor(n.at/u+EPS)+1)*u+EPS))return 3; // off the beat, held over the next one
  if(at.every(x=>onGrid(x,u))&&Array.from({length:clicks},(_,b)=>b*u).every(b=>at.some(x=>Math.abs(x-b)<EPS)))return 1; // one on every beat
  return 2;                                                                  // the beat split, or a beat left out (a rest, a long note)
}
/** The whole word a lyric syllable belongs to ("de-", "fy-", "ing" → "de-fy-ing"); '' without a lyric. */
function wordAt(events,i){
  if(!events[i]?.lyric)return '';
  let a=i,b=i;
  while(a>0&&String(events[a-1].lyric||'').endsWith('-'))a--;
  while(b<events.length-1&&String(events[b].lyric||'').endsWith('-')&&events[b+1].lyric)b++;
  return events.slice(a,b+1).map(e=>String(e.lyric||'').replace(/-$/,'')).filter(Boolean).join('-').slice(0,24);
}
/**
 * What a song's sung part gives the set. part: VzipScoreNotes read().part (events in beats, measures, tempo, keySig).
 * Returns null for a part without notes.
 */
function analyse(part,{transpose=0}={}){
  const N=dep.N();
  const events=list(part?.events).filter(e=>Number.isFinite(e?.midi)&&e.dur>0).slice().sort((a,b)=>a.start-b.start||b.midi-a.midi);
  if(!events.length)return null;
  const t=Math.round(Number(transpose)||0),model={...part,events},secs=N.seconds(model),at=b=>N.timeAt(model,b);
  const midi=events.map(e=>e.midi+t),low=Math.min(...midi),high=Math.max(...midi),key=keyOf(part.keySig,t),flats=!!key?.flats;
  const gap=i=>events[i].start-(events[i-1].start+events[i-1].dur);
  // Leaps inside a phrase, counted by size; an upward one is the example shown when there is one.
  const leaps=new Map();
  for(let i=1;i<events.length;i++){
    if(gap(i)>=REST_BEATS-EPS)continue;
    const d=midi[i]-midi[i-1],size=Math.abs(d);if(size<LEAP)continue;
    const x=leaps.get(size)||{size,count:0,up:0,example:null};x.count++;
    if(d>0)x.up++;
    if(!x.example||(d>0&&x.example.to<x.example.from))x.example={from:midi[i-1],to:midi[i],measure:String(events[i].measure)};
    leaps.set(size,x);
  }
  const longNotes=events.map((e,i)=>({midi:midi[i],seconds:round1(secs[i].dur),measure:String(e.measure),lyric:wordAt(events,i),start:e.start}))
    .filter(x=>x.seconds>=LONG).sort((a,b)=>b.seconds-a.seconds||a.start-b.start).slice(0,12);
  // The longest phrase: rests of a beat or more end one.
  let phrase=null,from=0;
  for(let i=0;i<events.length;i++){
    if(i<events.length-1&&events[i+1].start-(events[i].start+events[i].dur)<REST_BEATS-EPS)continue;
    const seconds=at(events[i].start+events[i].dur)-at(events[from].start);
    if(!phrase||seconds>phrase.seconds+EPS)phrase={seconds:round1(seconds),from:String(events[from].measure),to:String(events[i].measure)};
    from=i+1;
  }
  // Every measure in a meter the drill can count, in its own time signature (the pickup padded, see above). Fewer
  // notes than min(3, beats of the bar) — or than 2 — cannot be measured.
  const rhythm=[],M=dep.M(),bars=list(part.measures);
  bars.forEach((m,mi)=>{
    const meter=M.meterOf(m.timeSig);if(!meter)return;
    const full=meter.beats,len=Number(m.beats);
    let shift=0,pickup='';
    if(Math.abs(len-full)>EPS){
      if(!(len>0&&len<full))return;                                          // longer than its meter: left out
      if(mi===0){shift=full-len;pickup='start';}else if(mi===bars.length-1)pickup='end';else return;
    }
    const inside=events.map((e,i)=>({e,i})).filter(({e})=>e.start>=m.start-EPS&&e.start<m.start+len-EPS);
    const notes=[];
    for(const {e,i} of inside){
      const a=Math.round((e.start-m.start+shift)*48)/48;
      if(notes.some(n=>Math.abs(n.at-a)<EPS))continue;
      notes.push({midi:midi[i],at:a,dur:Math.round(Math.min(e.dur,full-a)*1000)/1000,...(e.lyric?{lyric:String(e.lyric).slice(0,16)}:{})});
    }
    if(notes.length<(meter.clicks>=4?3:2))return;
    // The display grid: 16ths in x/4 and x/2; in x/8 eighths, or 16ths when a note needs them.
    const cell=meter.d===8&&notes.every(n=>onGrid(n.at,.5))?.5:.25;
    rhythm.push({no:String(m.no),level:levelOf(notes,meter),sig:meter.sig,meter:{sig:meter.sig,beats:meter.beats,unit:meter.unit,compound:meter.compound,cell},
      ...(pickup?{pickup}:{}),onsets:notes.map(n=>n.at),notes:notes.map(({lyric,...n})=>n),lyrics:notes.filter(n=>n.lyric).map(n=>({at:n.at,text:n.lyric}))});
  });
  const tempo=list(part.tempo)[0]?.bpm||N.DEFAULT_BPM||100;
  return {source:'score',transpose:t,range:{low,high},key,flats,
    leaps:[...leaps.values()].sort((a,b)=>b.count-a.count||a.size-b.size).slice(0,3),
    longNotes,phrase,rhythm,bpm:Math.round(tempo),tempoDefault:!!part.tempoDefault,notes:events.length};
}
/** A song known only by a measured range (no converted score): {source, rangeOnly, range}. null when there is none. */
function rangeOnly(range,source='recordings'){
  const low=Math.round(Number(range?.low)),high=Math.round(Number(range?.high));
  return Number.isFinite(low)&&Number.isFinite(high)&&high-low>=3&&low>=30&&high<=96?{source,rangeOnly:true,range:{low,high},flats:false,leaps:[],longNotes:[],phrase:null,rhythm:[],key:null}:null;
}

/* ---------- what to practise for: the basis ---------- */
function basisRow(db){return live(db,'practicePlans').find(p=>p.id===BASIS_ID&&p.kind===BASIS_KIND)||null;}
/** The stored choice: {mode, songId, listen, updatedAt}; mode 'basic' without a row. */
function basis(db){
  const r=basisRow(db)||{};
  return {mode:MODES.includes(r.mode)?r.mode:'basic',songId:typeof r.songId==='string'?r.songId:'',pickSongId:typeof r.pickSongId==='string'?r.pickSongId:'',
    listen:r.listen==='piano'||r.listen==='ta'?r.listen:'',updatedAt:Number(r.updatedAt)||0};
}
/** Write the choice (call inside VZ.change, only on a tap). fields: {mode?, songId?, listen?}. Unknown fields stay. */
function saveBasis(db,fields={},{now=Date.now()}={}){
  const cur=basis(db),mode=MODES.includes(fields.mode)?fields.mode:cur.mode;
  const songId=mode==='basic'?'':String(fields.songId!==undefined?fields.songId:cur.songId||'').slice(0,200);
  const listen=fields.listen==='piano'||fields.listen==='ta'?fields.listen:cur.listen;
  db.practicePlans||=[];
  const at=db.practicePlans.findIndex(p=>p&&p.id===BASIS_ID);
  const pick=mode==='pick'&&songId?{pickSongId:songId}:{};
  const row={...(at<0?{}:db.practicePlans[at]),id:BASIS_ID,kind:BASIS_KIND,v:1,mode,songId,...pick,...(listen?{listen}:{}),updatedAt:now};
  if(at<0)db.practicePlans.push(row);else db.practicePlans[at]=row;
  return row;
}
const songOf=(db,id)=>id?live(db,'songs').find(s=>s.id===id&&!s.archived)||null:null;
const stamp=r=>Math.max(Number(r?.updatedAt)||0,Number(r?.created)||0);
/** The songs of the lessons up to today, newest lesson first: [{songId, date, lessonId, at}] (each song once). */
function lessonSongs(db,today){
  const rows=live(db,'lessons').filter(l=>isDate(l.date)&&(!isDate(today)||l.date<=today)&&l.status!=='cancelled')
    .sort((a,b)=>b.date.localeCompare(a.date)||stamp(b)-stamp(a));
  const out=[],seen=new Set();
  for(const l of rows){
    const ids=Array.isArray(l.songIds)&&l.songIds.length?l.songIds:l.songId?[l.songId]:[];
    for(const id of ids){if(typeof id!=='string'||seen.has(id)||!songOf(db,id))continue;seen.add(id);out.push({songId:id,date:l.date,lessonId:String(l.id||''),at:stamp(l)});}
  }
  return out;
}
const dayNumber=date=>Math.round(Date.UTC(+date.slice(0,4),+date.slice(5,7)-1,+date.slice(8,10))/86400000);
/** The next 나의 공연 · 오디션 in preparation that has a song of the person's: {id, title, kind, date, days, songIds}, or null.
 * Its date: the next session not cancelled or done, else its start (the reading of daily-set-model nextPerformance). */
function performanceOf(db,today){
  if(!isDate(today))return null;
  let best=null;
  for(const p of live(db,'performances')){
    if((p.status||'preparing')!=='preparing'||(p.kind&&!['performance','audition'].includes(p.kind)))continue;
    const songIds=[...new Set(list(p.songLinks).map(l=>l?.songId).filter(id=>typeof id==='string'&&songOf(db,id)))];
    if(!songIds.length)continue;
    const dates=[...list(p.sessions).filter(x=>x&&isDate(x.date)&&x.date>=today&&!['cancelled','completed'].includes(x.status)).map(x=>x.date),...(isDate(p.start)&&p.start>=today?[p.start]:[])].sort();
    if(!dates.length)continue;
    const days=dayNumber(dates[0])-dayNumber(today);
    if(!best||days<best.days)best={id:String(p.id||''),title:String(p.title||''),kind:p.kind==='audition'?'audition':'performance',date:dates[0],days,songIds};
  }
  return best;
}
/**
 * The basis in force today: {mode, songId, lesson:[…], performance:{…}|null, listen}. Nothing is written:
 *   레슨 곡   the stored song while it is one of the lesson songs and no newer lesson came since it was chosen, else
 *            the newest lesson's first song; no lesson song → 기초
 *   공연 곡   the stored song while it is one of the next performance's songs, else its first; no performance → 기초
 *   고른 곡   the stored song while it exists, else '' (the screen asks for one)
 */
function resolve(db,today){
  const row=basis(db),lesson=lessonSongs(db,today),performance=performanceOf(db,today);
  let mode=row.mode,songId=row.songId;
  if(mode==='lesson'){
    if(!lesson.length){mode='basic';songId='';}
    else if(!lesson.some(x=>x.songId===songId)||lesson[0].at>row.updatedAt&&lesson[0].songId!==songId&&!lesson.filter(x=>x.lessonId===lesson[0].lessonId).some(x=>x.songId===songId))songId=lesson[0].songId;
  }
  if(mode==='performance'){
    if(!performance){mode='basic';songId='';}
    else if(!performance.songIds.includes(songId))songId=performance.songIds[0];
  }
  if(mode==='pick'&&!songOf(db,songId))songId='';
  if(mode==='basic')songId='';
  return {mode,songId,lesson,performance,listen:row.listen};
}
/** The songs 바꾸기 offers in a mode: [songId…]. */
function choicesOf(db,today,mode){
  if(mode==='lesson')return lessonSongs(db,today).map(x=>x.songId);
  if(mode==='performance'){const p=performanceOf(db,today);return p?p.songIds.slice():[];}
  if(mode==='pick')return live(db,'songs').filter(s=>!s.archived&&typeof s.id==='string').map(s=>s.id);
  return [];
}
/** Measure numbers (strings) of the song's 레슨 지적 still in use (not 이제 됐어요), in measure order. */
function issueMeasures(db,songId){
  const Pm=dep.points();if(!Pm||!songId)return [];
  let rows=[];try{rows=Pm.active(Pm.points(db,songId));}catch{return [];}
  const out=[];
  for(const p of rows){const a=p.measures?.from,b=p.measures?.to;if(!Number.isInteger(a)||!Number.isInteger(b))continue;for(let n=a;n<=Math.min(b,a+31);n++)if(!out.includes(String(n)))out.push(String(n));}
  return out;
}

/* ---------- placing the song in the person's voice ---------- */
/** The widest the step rules allow around the comfortable range c: D.sirenNotes at any width (2 semitones each side). */
const window2=c=>dep.D().sirenNotes(c,99);
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
/** 사이렌: the song's lowest to highest note inside the step rules' window; a song too narrow there keeps sirenNotes. */
function sirenFor(range,c,span=0){
  const D=dep.D();if(!c)return null;
  const w=window2(c);if(!range)return {...D.sirenNotes(c,span),song:false};
  const low=clamp(range.low,w.low,w.high),high=clamp(range.high,w.low,w.high);
  if(high-low<5)return {...D.sirenNotes(c,span),song:false,narrow:true};
  return {low,high,song:true,clamped:low!==range.low||high!==range.high};
}
/** 지속음: up to MAX_HOLDS long notes (레슨 지적 measures first, then the longest), each inside the comfortable range
 * (a note outside it is sung at the nearest pitch that is in it). [{midi (to sing), song (as written), measure, lyric, seconds}] */
function holdsFor(longNotes,c,{first=[]}={}){
  const firsts=new Set(list(first).map(String)),out=[];
  const rows=list(longNotes).slice().sort((a,b)=>(firsts.has(b.measure)?1:0)-(firsts.has(a.measure)?1:0)||b.seconds-a.seconds||(a.start||0)-(b.start||0));
  for(const x of rows){
    const midi=c?clamp(x.midi,c.low,c.high):x.midi;
    if(out.some(o=>o.midi===midi))continue;
    out.push({midi,song:x.midi,measure:x.measure,lyric:x.lyric||'',seconds:x.seconds,...(firsts.has(x.measure)?{lesson:true}:{})});
    if(out.length>=MAX_HOLDS)break;
  }
  return out;
}
/** “스~” 길게 내쉬기 to a phrase of `seconds`: 9 out-breaths in breathOuts' shape (2-second steps, each twice) up to the
 * phrase rounded to even seconds — never under 8 s, never over the top `outs` already allows (the person's record, or
 * the catalogue's 16 s). */
function breathFor(seconds,outs){
  const s=Number(seconds);if(!(s>0))return null;
  const allowed=Math.max(8,Number(list(outs).at(-1))||16),top=clamp(Math.round(s/2)*2,8,allowed),start=Math.max(6,top-8);
  return Array.from({length:9},(_,i)=>Math.min(top,start+2*Math.floor(i/2)));
}
/** 스케일 in the song's key: up to the fifth and back (minor: a minor third), then the most frequent leap and back.
 * The tonic is the one whose notes all fit the step rules' window (without the leap when it does not), nearest the
 * song's own register. A window too narrow for do–sol takes the same key around its tonic (sol–la–ti–do–re and back).
 * {offsets, top, base, leap, keys, around?} or null. */
function scaleFor(key,leap,c,range){
  if(!key)return null;
  const L=Number(leap?.size)>=LEAP&&leap.size<=12?leap.size:0;
  const w=c?window2(c):null,aim=range?range.low:w?w.low+2:60;
  const shapes=[key.minor?[0,2,3,5,7]:[0,2,4,5,7],key.minor?[-5,-4,-2,0,2]:[-5,-3,-1,0,2]];
  for(const [n,up] of shapes.entries())for(const withLeap of L?[true,false]:[false]){
    const down=up.slice(0,-1).reverse(),offsets=[...up,...down,...(withLeap?[L,0]:[])],lo=Math.min(...offsets),hi=Math.max(...offsets);
    let best=null;
    for(let b=aim-18;b<=aim+18;b++){
      if(pc(b)!==key.pc)continue;
      if(w&&(b+lo<w.low||b+hi>w.high))continue;
      if(best==null||Math.abs(b-aim)<Math.abs(best-aim))best=b;
    }
    if(best!=null)return {offsets,top:offsets.indexOf(hi),base:best,leap:withLeap?L:0,keys:[best,best,best],...(n?{around:true}:{})};
  }
  return null;
}
/** One round of the song scale: [{at, dur, midi, top}] (the beat and the held top of VzipDailyMeasure SCALE). */
function scalePlan(fit,base,{beat=.6,top=2.8}={}){
  let at=0;const out=[];
  fit.offsets.forEach((o,i)=>{const isTop=i===fit.top,dur=isTop?top:beat;out.push({at:Math.round(at*100)/100,dur,midi:base+o,top:isTop});at+=dur;});
  return out;
}
/** The rounds of 곡 리듬 for a 리듬 plan ([{level, bpm}], VzipDailyMeasure rhythmPlan): each round takes PAIRS of the
 * song's measures of its level (else the nearest lower level; 레슨 지적 measures first, a measure not yet used before
 * one used), across meters — but ONE meter a round (the first measure picked decides), so its count-in and clicks hold
 * for the whole round; a round with no such measure keeps the drill's own patterns (song:false).
 * → [{level, bpm, song, sig?, patterns?, meters?, measures?:[{no, level, sig, meter, notes, lyrics}]}] */
function rhythmRounds(measures,plan,{first=[]}={}){
  const all=list(measures),firsts=list(first).map(String),used=new Map();
  const order=(a,b)=>(firsts.includes(b.no)?1:0)-(firsts.includes(a.no)?1:0)||(used.get(a.no)||0)-(used.get(b.no)||0)||all.indexOf(a)-all.indexOf(b);
  return list(plan).map(r=>{
    let pool=all.filter(x=>x.level===r.level);
    if(!pool.length){const lower=all.filter(x=>x.level<r.level);const top=Math.max(0,...lower.map(x=>x.level));pool=lower.filter(x=>x.level===top);}
    if(!pool.length)return {level:r.level,bpm:r.bpm,song:false};
    let sorted=pool.slice().sort(order);const sig=sorted[0].sig||'4/4';sorted=sorted.filter(x=>(x.sig||'4/4')===sig);
    const picked=[];
    for(let k=0;k<PAIRS;k++)picked.push(sorted[k%sorted.length]);
    for(const x of picked)used.set(x.no,(used.get(x.no)||0)+1);
    const meterOf=x=>x.meter||{sig:'4/4',...M44,cell:.25};
    return {level:Math.max(...picked.map(x=>x.level)),bpm:r.bpm,song:true,sig,patterns:picked.map(x=>x.onsets.slice()),meters:picked.map(x=>({...meterOf(x)})),
      measures:picked.map(x=>({no:x.no,level:x.level,sig:x.sig||'4/4',meter:{...meterOf(x)},...(x.pickup?{pickup:x.pickup}:{}),notes:x.notes.map(n=>({...n})),lyrics:x.lyrics.map(l=>({...l}))}))};
  });
}
/** The piano notes of a round's listen bars: [{midi, t, dur}] in seconds from the round's start (tl: its timeline). */
function listenNotes(round,tl){
  const out=[];
  list(tl?.bars).filter(b=>b.kind==='listen').forEach(b=>{
    const m=round?.measures?.[b.pair%Math.max(1,round.measures.length)];if(!m)return;
    for(const n of m.notes)out.push({midi:n.midi,t:Math.round((b.from+n.at*tl.beat)*1000)/1000,dur:Math.max(.08,Math.round(n.dur*tl.beat*.92*1000)/1000)});
  });
  return out;
}

/* ---------- the exercise as the song asks it (the doing screen) ---------- */
const range2=(r,f)=>noteName(r.low,f)+'–'+noteName(r.high,f);
/**
 * An exercise (as D.adapt left it) made to the song: the same id and mode, only what is asked changes, and `fitNote`
 * is the green line that says why. fit: the step's `fit`. ctx: {comfort, step (리듬 step reached)}.
 */
function apply(e,fit,{comfort=null,step=0}={}){
  if(!e||!isObj(fit))return e;
  const f=!!fit.flats,c=comfort;
  if(fit.kind==='siren'&&e.mode==='siren'&&fit.range){
    const s=sirenFor(fit.range,c,e.span);if(!s)return {...e,fitNote:'이 곡 최저음 '+noteName(fit.range.low,f)+' ↔ 최고음 '+noteName(fit.range.high,f)};
    if(!s.song)return {...e,fitNote:'이 곡 음역이 좁아서 지금 단계 폭으로 해요'};
    return {...e,fitRange:{low:s.low,high:s.high},fitNote:'이 곡 최저음 '+noteName(fit.range.low,f)+' ↔ 최고음 '+noteName(fit.range.high,f)+
      (s.clamped?' · 편한 음역 밖은 2반음씩만 넓혀서 '+noteName(s.low,f)+'–'+noteName(s.high,f):'')};
  }
  if(fit.kind==='hold'&&e.mode==='hold'&&list(fit.notes).length){
    const holds=holdsFor(fit.notes,c,{first:fit.first});
    return {...e,fixed:holds.map(h=>h.midi),labels:holds.map(h=>holdLabel(h,f)),count:holds.length,
      fitNote:'이 곡의 긴 음('+holds.map(h=>holdLabel(h,f)).join(', ')+')을 '+e.hold+'초씩'};
  }
  if(fit.kind==='breath'&&e.mode==='breath'&&fit.phrase){
    const outs=breathFor(fit.phrase.seconds,e.outs);if(!outs)return e;
    return {...e,outs,fitNote:'이 곡에서 가장 긴 프레이즈('+phraseWhere(fit.phrase)+', ♩='+fit.bpm+'로 '+fit.phrase.seconds+'초)에 맞춰 '+outs.at(-1)+'초까지'};
  }
  if(fit.kind==='hiss'&&fit.phrase)return {...e,fitNote:'이 곡에서 가장 긴 프레이즈는 '+fit.phrase.seconds+'초예요 · 재는 방법은 그대로라 단계에 세요'};
  if(fit.kind==='scale'&&e.mode==='scale'&&fit.key){
    const s=scaleFor(fit.key,fit.leap,c,fit.range);if(!s)return {...e,fitNote:'이 곡 조성('+fit.key.word+')이 편한 음역에 안 맞아서 기본 스케일로 해요'};
    return {...e,fitScale:{...s,words:fit.key.word+' 스케일'+(s.leap?' · '+s.leap+'반음 도약':'')},fitNote:'이 곡 조성('+fit.key.word+')으로'+(s.around?' · 편한 음역에 맞춰 으뜸음 둘레에서':'')+
      (s.leap&&fit.leap?.example?' · 자주 나오는 '+leapWord(s.leap)+' 도약('+noteName(fit.leap.example.from,f)+'→'+noteName(fit.leap.example.to,f)+') 넣어서':'')};
  }
  if(fit.kind==='rhythm'&&e.mode==='rhythm'&&list(fit.measures).length){
    const M=dep.M(),rounds=rhythmRounds(fit.measures,M.rhythmPlan(step),{first:fit.first});
    if(!rounds.some(r=>r.song))return e;
    const nos=[...new Set(rounds.filter(r=>r.song).flatMap(r=>r.measures.map(m=>m.no)))],sigs=[...new Set(rounds.filter(r=>r.song).map(r=>r.sig))];
    return {...e,fitRhythm:{rounds,version:fit.version||'',bpm:fit.bpm},fitNote:(list(fit.first).some(n=>nos.includes(n))?'레슨 디렉션 마디부터 · ':'')+'이 곡 '+nos.slice(0,4).map(n=>n+'마디').join(' · ')+(nos.length>4?' 외':'')+
      ' · '+sigs.map(sigWord).join('·')+(fit.version==='mine'?' · 내 버전':'')};
  }
  if(fit.kind==='basic')return {...e,fitNote:fit.why||'이 곡에서 맞출 게 없어서 기초 연습 그대로 해요'};
  if(fit.kind==='loosen'&&fit.range)return {...e,fitNote:/립트릴|허밍/.test(e.title||'')?'이 곡 음역 '+range2(fit.range,f)+' 안에서 위아래로':'이 곡 부르기 전에 몸과 목부터 풀어요'};
  return e;
}
/** "6/8" → "8분의 6박자". */
const sigWord=sig=>{const [n,d]=String(sig||'4/4').split('/');return d+'분의 '+n+'박자';};
/** The 리듬 levels said for a song (any meter); the drill's own words (LEVEL_WORDS) name 4/4 notes. */
const LEVEL_WORDS={1:'박마다 한 음',2:'쪼갠 박과 쉼표',3:'잘게 쪼갠 음과 당김음'};
const leapWord=n=>({5:'4도',7:'5도',12:'옥타브'})[n]||n+'반음';
const phraseWhere=p=>p.from===p.to?p.from+'마디':p.from+'–'+p.to+'마디';
const holdLabel=(h,f)=>h.measure+'마디'+(h.lyric?' ‘'+h.lyric+'’':'')+' '+noteName(h.song,f)+(h.midi!==h.song?'→'+noteName(h.midi,f):'');

/* ---------- the set ---------- */
const exerciseStep=e=>({kind:'exercise',id:'ex-'+e.id,exercise:e.id,group:e.group,title:e.title,why:e.why,minutes:e.minutes,mic:!!e.mic});
/** The song version of a group's exercises: [{exercise id, fit kind}] in order (all must be on in 고르기). */
const FIT=[
  {group:'loosen',use:[{timed:true,kind:'loosen'},{id:'loosen-siren',kind:'siren',tag:'song'}]},
  {group:'breath',use:[{id:'breath-s',kind:'breath'}]},
  {group:'voice',use:[{id:'voice-mum',kind:'hold',tag:'song',or:'voice-hum'}]},
  {group:'ear',use:[{id:'ear-scale',kind:'scale',tag:'song'}]},
  {group:'rhythm',use:[{id:'rhythm-ta',kind:'rhythm',tag:'song'}]}
];
/** What a step of a group keeps from the song (only what that exercise uses: the session stays small). */
function stepFit(kind,fit,{first,tag}){
  const base={kind,...(tag?{tag}:{}),flats:!!fit.flats,songId:fit.songId||''};
  if(kind==='loosen'||kind==='siren')return fit.range?{...base,range:{...fit.range}}:null;
  if(kind==='breath'||kind==='hiss')return fit.phrase?{...base,phrase:{...fit.phrase},bpm:fit.bpm}:null;
  if(kind==='hold')return fit.longNotes?.length?{...base,notes:fit.longNotes.map(({start,...x})=>({...x,start})),first:first.slice(0,32)}:null;
  if(kind==='scale')return fit.key?{...base,key:{...fit.key},leap:fit.leaps?.[0]?{size:fit.leaps[0].size,example:fit.leaps[0].example}:null,range:fit.range?{...fit.range}:null}:null;
  if(kind==='rhythm'){
    if(!fit.rhythm?.length)return null;
    // The measures kept on the step: 레슨 지적 ones first, then by level so each level has some, at most RHYTHM_KEEP.
    const firsts=new Set(first),byLevel=[1,2,3].map(l=>fit.rhythm.filter(x=>x.level===l&&!firsts.has(x.no)));
    const kept=fit.rhythm.filter(x=>firsts.has(x.no));
    for(let i=0;kept.length<RHYTHM_KEEP&&byLevel.some(l=>l.length>i);i++)for(const l of byLevel)if(l[i]&&kept.length<RHYTHM_KEEP)kept.push(l[i]);
    return {...base,measures:kept,first:first.slice(0,32),bpm:fit.bpm,version:fit.version||''};
  }
  return null;
}
/** The title a song step shows: the notes to be sung (inside the comfortable range when it is known; else the song's). */
function titleOf(e,f,comfort=null){
  const s=f.flats;
  if(f.kind==='hold'){const h=holdsFor(f.notes,comfort,{first:f.first});return '지속음 · '+h.map(x=>noteName(x.midi,s)).join(' · ');}
  if(f.kind==='scale')return '스케일 · '+f.key.word;
  if(f.kind==='rhythm'){const n=list(f.first).find(x=>f.measures.some(m=>m.no===x))||f.measures[0]?.no;const sig=f.measures.find(m=>m.no===n)?.sig;return '리듬 · '+n+'마디'+(sig&&sig!=='4/4'?' · '+sig:'');}
  return e.title;
}
/**
 * The set for a song. db, options: as D.build (today, voiceCheck, recentSongId …). ctx:
 *   {basis:{mode, songId}, fit (analyse or rangeOnly, with songId / version), title (the song's), comfort?, stepOf?, areaOf?, first? (issue measures)}
 * Returns D.build's shape ({steps, own, base, template, prefs, minutes}) plus {basis, fit}. 기초's ① 보이스 체크 and
 * 30-second takes are kept as D.build made them; nothing else of D.build's set is used.
 */
function build(db,options,ctx={}){
  const D=dep.D(),P=dep.P(),fit=ctx.fit,songId=ctx.basis?.songId||fit?.songId||'';
  const built=D.build(db,options),pf=built.prefs,first=list(ctx.first).map(String);
  if(!fit||!songId)return {...built,basis:null,fit:null};
  const f={...fit,songId};
  const voice=built.steps.filter(s=>s.kind==='voice-check'),takes=built.steps.filter(s=>s.kind==='take');
  const adapt=e=>typeof ctx.stepOf==='function'?D.adapt(e,ctx.stepOf,ctx.areaOf):e;
  const groups=[];
  for(const g of FIT){
    if(pf.groupsOff[g.group])continue;
    const on=id=>{const e=D.exercise(id);return e&&!pf.off[id]?e:null;},out=[];
    for(const u of g.use){
      let e=null;
      if(u.timed){const opts=D.rotation(pf,g.group).filter(x=>x.mode==='timed');e=opts.length?opts[((D.dayNumber(options.today)%opts.length)+opts.length)%opts.length]:null;}
      else e=on(u.id)||(u.or?on(u.or):null);
      if(!e)continue;
      const sf=fit.rangeOnly&&!['loosen','siren'].includes(u.kind)?null:stepFit(u.kind,f,{first,tag:u.tag});
      if(!sf)continue;
      const st={...exerciseStep(e),fit:sf};
      st.title=titleOf(e,sf,ctx.comfort||null);
      const shown=apply(adapt(e),sf,{comfort:ctx.comfort||null,step:typeof ctx.stepOf==='function'?Number(ctx.stepOf('rhythm'))||0:0});
      st.fit={...sf,why:shown?.fitNote||''};
      if(u.kind==='breath'&&shown?.outs)st.title='“스~” '+shown.outs.at(-1)+'초';
      out.push(st);
    }
    // Nothing of the song fits this group (an exercise turned off, no long notes …): the group's 기초 pick, as it is.
    if(!out.length){
      const e=D.pick(pf,g.group,options.today);
      if(e){
        const hiss=e.mode==='hiss'&&!fit.rangeOnly?stepFit('hiss',f,{first,tag:''}):null;
        const why=hiss?apply(e,hiss).fitNote:'이 곡에서 맞출 게 없어서 기초 연습 그대로 해요';
        out.push({...exerciseStep(e),fit:{...(hiss||{kind:'basic',flats:!!f.flats,songId}),why}});
      }
    }
    groups.push(...out);
  }
  const title=String(ctx.title||'곡');
  let song=[{kind:'song',songId,title:'곡에 적용하기 · '+title,minutes:10,apply:true,picked:true,songBasis:ctx.basis?.mode||'pick'}];
  const t=D.applyTask(db,options.today);if(t)song=song.map(s=>({...s,roomTask:t.key,roomWhy:t.why}));
  if(!pf.groupsOff[D.SONG.id])song.push({kind:'record',songId,title:'녹음 · '+title,optional:true,minutes:3});
  const room=D.MAX_STEPS-voice.length-takes.length,body=P.normalize([...groups,...song].slice(0,room));
  const steps=[...voice,...(takes.length?[takes[0],...body,takes[1]]:body)];
  return {steps,own:body.filter(s=>D.isOwn(s)),base:built.base,template:built.template,prefs:pf,minutes:D.totalMinutes(steps),basis:{mode:ctx.basis?.mode||'pick',songId},fit:f};
}
/** The line of the song card: "최근 레슨 11.28 · 내 버전 · 연습키 −2", "위키드 오디션 D-24 · 원본" … */
function cardLine(r,fit,{transposeName=''}={}){
  const bits=[];
  if(r.mode==='lesson'){const l=r.lesson.find(x=>x.songId===r.songId);if(l)bits.push('최근 레슨 '+Number(l.date.slice(5,7))+'.'+Number(l.date.slice(8,10)));}
  if(r.mode==='performance'&&r.performance)bits.push((r.performance.title||(r.performance.kind==='audition'?'오디션':'공연'))+' D-'+r.performance.days);
  if(r.mode==='pick')bits.push('내가 고른 곡');
  if(fit&&!fit.rangeOnly)bits.push(fit.version==='mine'?'내 버전':'악보 원본');
  if(fit?.rangeOnly)bits.push(fit.source==='score-range'?'악보 음역만':'녹음으로 잰 음역만');
  if(transposeName)bits.push('연습 키 '+transposeName);
  return bits.join(' · ');
}
return {LEVEL_WORDS,sigWord,MODES,MODE_TITLE,BASIS_ID,BASIS_KIND,LEAP,LONG,PAIRS,FIT,noteName,keyOf,levelOf,wordAt,analyse,rangeOnly,
  basisRow,basis,saveBasis,lessonSongs,performanceOf,resolve,choicesOf,issueMeasures,
  sirenFor,holdsFor,breathFor,scaleFor,scalePlan,rhythmRounds,listenNotes,apply,build,cardLine};
});
