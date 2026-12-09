// 곡 맞춤 오늘의 연습 (app/song-fit-model.js): what a song's score gives the set (range, key, leaps, long notes, the
// longest phrase, 4/4 rhythm levels), the basis switch (기초 / 레슨 곡 / 공연 곡 / 고른 곡), the step rules that keep every
// note near the comfortable range, and 기초 staying exactly main's set. Every score and record here is invented.
'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const F=require('../app/song-fit-model.js'),D=require('../app/daily-set-model.js'),M=require('../app/daily-measure-model.js');
const N=require('../app/score-notes-model.js'),L=require('../app/levels-model.js');
const MAIN=require('./helpers/daily-set-model-main.cjs');
const {parseXml}=require('./helpers/score-song.cjs');

/* ---------- a tiny hand-written score ---------- */
const pitch=(step,octave,alter)=>'<pitch><step>'+step+'</step>'+(alter?'<alter>'+alter+'</alter>':'')+'<octave>'+octave+'</octave></pitch>';
/** note('C4', dur in 16ths (divisions 4 = a quarter), {lyric, syl, rest}) */
function note(name,dur,o={}){
  if(o.rest)return '<note><rest/><duration>'+dur+'</duration><voice>1</voice></note>';
  const [,step,acc,oct]=/^([A-G])(#|b)?(\d)$/.exec(name);
  return '<note>'+pitch(step,oct,acc==='#'?1:acc==='b'?-1:0)+'<duration>'+dur+'</duration><voice>1</voice>'+
    (o.lyric?'<lyric number="1"><syllabic>'+(o.syl||'single')+'</syllabic><text>'+o.lyric+'</text></lyric>':'')+'</note>';
}
const attrs=(time,key)=>'<attributes><divisions>4</divisions>'+(key||'')+'<time><beats>'+time.split('/')[0]+'</beats><beat-type>'+time.split('/')[1]+'</beat-type></time></attributes>';
const key=(fifths,mode)=>'<key><fifths>'+fifths+'</fifths>'+(mode?'<mode>'+mode+'</mode>':'')+'</key>';
const measure=(no,body)=>'<measure number="'+no+'">'+body+'</measure>';
const tempo=bpm=>'<direction placement="above"><sound tempo="'+bpm+'"/></direction>';
const xmlOf=(measures,{id='P1'}={})=>'<?xml version="1.0" encoding="UTF-8"?><score-partwise version="3.1"><part-list><score-part id="'+id+'"><part-name>Voice</part-name></score-part></part-list><part id="'+id+'">'+measures.join('')+'</part></score-partwise>';
/** G major, ♩=60 (a beat is a second):
 *  1 (4/4) G4 A4 B4 C5 quarters                         → level 1
 *  2 (4/4) G4 A4 eighths, B4 half ‘de-fy-ing’, a rest     → level 2 · B4 2 s long · the rest ends phrase 1 (7 s)
 *  3 (4/4) D4 G4 16ths (a 4th up), A4 eighth, B4 quarter, D5 half → level 3 · D5 2 s long
 *  4 (3/4) E5 G4 G4                                     → left out (3/4) · E5→G4 a 9-semitone leap down
 *  5 (4/4) C5 eighth, D5 quarter across the beat, C5 eighth, B4 half → level 3 (syncopation) · G4→C5 a 4th up · phrase 2 = 11 s
 *  (C5→G4 from 1 to 2 is a 4th down too: three 4ths in all) */
const SONG=xmlOf([
  measure(1,attrs('4/4',key(1,'major'))+tempo(60)+note('G4',4,{lyric:'la'})+note('A4',4)+note('B4',4)+note('C5',4)),
  measure(2,note('G4',2,{lyric:'de',syl:'begin'})+note('A4',2,{lyric:'fy',syl:'middle'})+note('B4',8,{lyric:'ing',syl:'end'})+note('',4,{rest:true})),
  measure(3,note('D4',1)+note('G4',1)+note('A4',2)+note('B4',4)+note('D5',8)),
  measure(4,attrs('3/4')+note('E5',4)+note('G4',4)+note('G4',4)),
  measure(5,attrs('4/4')+note('C5',2)+note('D5',4)+note('C5',2)+note('B4',8))
]);
const partOf=xml=>N.read(xml,{parse:parseXml}).part;

test('analyse: range, key (with the 연습키), leaps of a 4th or more inside a phrase, long notes with measure and whole word',()=>{
  const p=partOf(SONG);
  assert.deepEqual(p.keySig,{fifths:1,mode:'major'});
  const a=F.analyse(p);
  assert.deepEqual(a.range,{low:62,high:76});
  assert.deepEqual([a.key.pc,a.key.minor,a.key.name,a.key.word,a.key.flats],[7,false,'G','G 장조',false]);
  assert.deepEqual(a.leaps.map(x=>[x.size,x.count]),[[5,3],[9,1]]);
  assert.deepEqual(a.leaps[0].example,{from:62,to:67,measure:'3'});
  assert.deepEqual(a.longNotes.map(x=>[x.midi,x.seconds,x.measure,x.lyric]),[[71,2,'2','de-fy-ing'],[74,2,'3',''],[71,2,'5','']]);
  assert.equal(a.bpm,60);
  // 연습키 −2: every note and the key move; the shape stays.
  const t=F.analyse(p,{transpose:-2});
  assert.deepEqual(t.range,{low:60,high:74});assert.equal(t.key.name,'F');assert.equal(t.longNotes[0].midi,69);
  assert.equal(F.analyse({events:[]}),null);
});

test('analyse: the longest phrase is broken by a rest of a beat or more, in seconds at the score tempo',()=>{
  const a=F.analyse(partOf(SONG));
  assert.deepEqual(a.phrase,{seconds:11,from:'3',to:'5'});
  // At ♩=120 the same phrase is half as long.
  const fast=F.analyse(partOf(SONG.replace('tempo="60"','tempo="120"')));
  assert.equal(fast.phrase.seconds,5.5);
  assert.deepEqual(fast.longNotes,[]); // 1 s each: under 1.5 s
});

test('analyse: every measure in its own meter with its level — on the beat 1, split or rests 2, 16ths / triplets / syncopation 3',()=>{
  const a=F.analyse(partOf(SONG));
  assert.deepEqual(a.rhythm.map(m=>[m.no,m.sig,m.level]),[['1','4/4',1],['2','4/4',2],['3','4/4',3],['4','3/4',1],['5','4/4',3]]); // 4 is 3/4
  assert.deepEqual(a.rhythm[0].onsets,[0,1,2,3]);
  assert.deepEqual(a.rhythm[2].onsets,[0,.25,.5,1,2]);
  assert.deepEqual(a.rhythm[3].onsets,[0,1,2]);assert.deepEqual(a.rhythm[3].meter.beats,3);
  assert.deepEqual(a.rhythm[4].onsets,[0,.5,1.5,2]);
  assert.deepEqual(a.rhythm[1].lyrics.map(l=>l.text),['de-','fy-','ing']);
  assert.ok(a.rhythm.every(m=>m.notes.every(n=>Number.isInteger(n.midi)&&n.dur>0)));
  // The level rules on their own.
  assert.equal(F.levelOf([{at:0,dur:1},{at:1,dur:1},{at:2,dur:1},{at:3,dur:1}]),1);
  assert.equal(F.levelOf([{at:0,dur:2},{at:2,dur:1},{at:3,dur:1}]),2);           // a half note: a beat left out
  assert.equal(F.levelOf([{at:0,dur:.5},{at:.5,dur:.5},{at:1,dur:1},{at:2,dur:2}]),2);
  assert.equal(F.levelOf([{at:0,dur:1/3},{at:1/3,dur:1/3},{at:2/3,dur:1/3},{at:1,dur:3}]),3); // triplet
  assert.equal(F.levelOf([{at:0,dur:.5},{at:.5,dur:1},{at:1.5,dur:.5},{at:2,dur:2}]),3);    // syncopation
  // A score all in 3/4: its measures in 3/4 (a single dotted half cannot be measured).
  const waltz=xmlOf([measure(1,attrs('3/4',key(0))+tempo(90)+note('C4',4)+note('E4',4)+note('G4',4)),measure(2,note('C5',12))]);
  assert.deepEqual(F.analyse(partOf(waltz)).rhythm.map(m=>[m.no,m.sig,m.level,m.meter.beats]),[['1','3/4',1,3]]);
});

test('keys: <fifths>/<mode> to a tonic name, minor keys too, ♭ or ♯ as the key spells it',()=>{
  assert.equal(F.keyOf({fifths:-3,mode:'minor'}).name,'Cm');
  assert.equal(F.keyOf({fifths:-3,mode:'minor'}).flats,true);
  assert.equal(F.keyOf({fifths:3,mode:'minor'}).name,'F♯m');
  assert.equal(F.keyOf({fifths:-4,mode:'major'}).word,'A♭ 장조');
  assert.equal(F.keyOf({fifths:0,mode:''}).name,'C');
  assert.equal(F.keyOf(null),null);
  assert.equal(F.noteName(61,true),'D♭4');assert.equal(F.noteName(61),'C♯4');
  // The score reader keeps the first key only and nothing for a score without one.
  assert.equal(partOf(xmlOf([measure(1,attrs('4/4')+note('C4',16))])).keySig,null);
});

/* ---------- the step rules ---------- */
const comforts=[];for(let low=48;low<=64;low+=3)for(let w=5;w<=19;w+=4)comforts.push({low,high:low+w});
test('사이렌: the song range inside the comfortable range widened by 2 semitones at most (D.sirenNotes), else the step width',()=>{
  const c={low:60,high:72};
  assert.deepEqual(F.sirenFor({low:62,high:76},c),{low:62,high:74,song:true,clamped:true});
  assert.deepEqual(F.sirenFor({low:63,high:70},c),{low:63,high:70,song:true,clamped:false});
  const narrow=F.sirenFor({low:80,high:84},c);assert.equal(narrow.song,false);assert.deepEqual({low:narrow.low,high:narrow.high},{low:D.sirenNotes(c,0).low,high:D.sirenNotes(c,0).high});
  for(const c of comforts)for(let lo=45;lo<=70;lo+=2)for(let w=3;w<=24;w+=3){
    const s=F.sirenFor({low:lo,high:lo+w},c,10);
    assert.ok(s.low>=c.low-2&&s.high<=c.high+2,JSON.stringify({c,lo,w,s}));
  }
});

test('스케일: in the song key with its leap, every note inside the step window; without room the leap goes, then the song scale',()=>{
  const a=F.analyse(partOf(SONG)),c={low:60,high:72};
  const s=F.scaleFor(a.key,a.leaps[0],c,a.range);
  assert.deepEqual(s.offsets,[0,2,4,5,7,5,4,2,0,5,0]);assert.equal(s.base,67);assert.equal(s.leap,5);assert.equal(s.top,4);
  assert.deepEqual(F.scalePlan(s,s.base).map(n=>n.midi),[67,69,71,72,74,72,71,69,67,72,67]);
  assert.equal(F.scalePlan(s,s.base).filter(n=>n.top).length,1);
  // A window too narrow for G–D: the same key around its tonic (D–E–F♯–G–A), still inside the window.
  const around=F.scaleFor(a.key,a.leaps[0],{low:58,high:69},a.range);
  assert.equal(around.around,true);assert.equal(around.base,67);assert.deepEqual(around.offsets.slice(0,5),[-5,-3,-1,0,2]);
  assert.ok(around.offsets.every(o=>around.base+o>=56&&around.base+o<=71));
  const minor=F.scaleFor(F.keyOf({fifths:-3,mode:'minor'}),{size:7},c,{low:60,high:70});
  assert.deepEqual(minor.offsets.slice(0,5),[0,2,3,5,7]);assert.equal(minor.base%12,0);
  for(const c of comforts)for(let pc=0;pc<12;pc++)for(const size of [0,5,7,9,12]){
    const k={pc,minor:pc%2===1,name:'',word:'',flats:false},s=F.scaleFor(k,size?{size}:null,c,{low:c.low,high:c.high});
    if(!s)continue;
    const notes=s.offsets.map(o=>s.base+o);
    assert.ok(Math.min(...notes)>=c.low-2&&Math.max(...notes)<=c.high+2,JSON.stringify({c,pc,size,s}));
    assert.equal(((s.base%12)+12)%12,pc);
  }
});

test('지속음 · 호흡: the long notes inside the comfortable range (레슨 디렉션 measures first); the breath target is the longest phrase',()=>{
  const a=F.analyse(partOf(SONG)),c={low:60,high:72};
  const h=F.holdsFor(a.longNotes,c);
  assert.deepEqual(h.map(x=>[x.midi,x.song,x.measure,x.lyric]),[[71,71,'2','de-fy-ing'],[72,74,'3','']]);
  assert.ok(h.every(x=>x.midi>=c.low&&x.midi<=c.high));
  assert.deepEqual(F.holdsFor(a.longNotes,c,{first:['3']}).map(x=>[x.measure,x.lesson||false]),[['3',true],['2',false]]);
  const e=F.apply({...D.exercise('voice-mum')},{kind:'hold',notes:a.longNotes,first:[]},{comfort:c});
  assert.deepEqual(e.fixed,[71,72]);assert.deepEqual(e.labels,['2마디 ‘de-fy-ing’ B4','3마디 D5→C5']);
  assert.deepEqual(D.notesFor(e,c),[71,72]);
  // Breath: 11 s → 12 s at most, in breathOuts' 2-second steps; never past what the person's record allows.
  assert.deepEqual(F.breathFor(11,[8,8,10,10,12,12,14,14,16]),[6,6,8,8,10,10,12,12,12]);
  assert.equal(F.breathFor(30,[8,8,10,10,12,12,14,14,16]).at(-1),16);
  assert.equal(F.breathFor(30,D.breathOuts(24)).at(-1),D.breathOuts(24).at(-1));
  assert.equal(F.breathFor(3,null).at(-1),8);
  const b=F.apply(D.exercise('breath-s'),{kind:'breath',phrase:a.phrase,bpm:60},{});
  assert.match(b.fitNote,/3–5마디, ♩=60로 11초/);
});

test('곡 리듬: song measures matched to the 리듬 plan levels (else the nearest lower), 레슨 디렉션 first, the onsets as patterns',()=>{
  const a=F.analyse(partOf(SONG)),plan=M.rhythmPlan(0);
  const r=F.rhythmRounds(a.rhythm,plan);
  assert.deepEqual(r.map(x=>[x.level,x.song,x.measures.map(m=>m.no).join(',')]),[[1,true,'1,1,1,1'],[2,true,'2,2,2,2'],[3,true,'3,5,3,5']]);
  assert.deepEqual(r[2].patterns[1],[0,.5,1.5,2]);
  assert.deepEqual(F.rhythmRounds(a.rhythm,plan,{first:['5']})[2].measures[0].no,'5');
  // Only level-1 measures: the harder rounds use them (the nearest lower level), so nothing is harder than the song.
  const easy=F.rhythmRounds(a.rhythm.filter(m=>m.level===1),plan);
  assert.deepEqual(easy.map(x=>x.level),[1,1,1]);
  assert.deepEqual(F.rhythmRounds([],plan).map(x=>x.song),[false,false,false]);
  // A song round runs on the drill's own timeline with the song patterns; the listen bars play the measure notes.
  const tl=M.roundTimeline({level:3,bpm:80,patterns:r[2].patterns});
  assert.deepEqual(tl.patterns,r[2].patterns);
  const notes=F.listenNotes(r[2],tl),listen=tl.bars.filter(b=>b.kind==='listen');
  assert.equal(notes.length,listen.reduce((n,b)=>n+r[2].measures[b.pair%4].notes.length,0));
  assert.ok(notes.every(n=>n.t>=0&&n.dur>0&&Number.isInteger(n.midi)));
  // The drill's own rounds are untouched without patterns.
  assert.deepEqual(M.roundTimeline({level:2,bpm:80}),M.roundTimeline({level:2,bpm:80,patterns:null}));
  assert.equal(M.roundTimeline({level:2,bpm:80}).patterns,undefined);
});

/* ---------- the basis ---------- */
const TODAY='2026-12-06';
const db0=()=>({songs:[{id:'s1',title:'Defying Gravity'},{id:'s2',title:'This Is the Moment'},{id:'s3',title:'Memory'},{id:'s9',title:'old',archived:true}],
  lessons:[],performances:[],practices:[],practicePlans:[],dailyGoals:[],assignments:[],categories:[],scoreAnnotations:[],deleted:{}});
test('basis: 기초 without a row; the row is written only by saveBasis, merged by id, unknown fields kept',()=>{
  const db=db0();
  assert.deepEqual(F.basis(db),{mode:'basic',songId:'',pickSongId:'',listen:'',updatedAt:0});
  assert.equal(F.resolve(db,TODAY).mode,'basic');
  assert.equal(db.practicePlans.length,0); // reading writes nothing
  F.saveBasis(db,{mode:'pick',songId:'s2'},{now:5});
  assert.deepEqual(db.practicePlans,[{id:'practice-basis',kind:'practice-basis',v:1,mode:'pick',songId:'s2',pickSongId:'s2',updatedAt:5}]);
  db.practicePlans[0].futureField='keep';
  F.saveBasis(db,{listen:'ta'},{now:6});
  assert.deepEqual(db.practicePlans,[{id:'practice-basis',kind:'practice-basis',v:1,mode:'pick',songId:'s2',pickSongId:'s2',listen:'ta',updatedAt:6,futureField:'keep'}]);
  F.saveBasis(db,{mode:'basic'},{now:7});
  assert.deepEqual([db.practicePlans[0].mode,db.practicePlans[0].songId,db.practicePlans[0].pickSongId,db.practicePlans[0].listen],['basic','','s2','ta']); // the 고른 곡 is remembered
  assert.equal(db.practicePlans.length,1);
  // A tombstoned row reads as none.
  db.deleted.practicePlans=['practice-basis'];assert.equal(F.basis(db).mode,'basic');
});

test('레슨 곡: the newest lesson up to today first (songIds, else songId); a newer lesson moves the chosen song on',()=>{
  const db=db0();
  db.lessons.push({id:'l1',date:'2026-11-20',songIds:['s2']},{id:'l2',date:'2026-11-28',songIds:['s1','s3'],updatedAt:100},
    {id:'l3',date:'2026-12-20',songIds:['s3']},{id:'l4',date:'2026-12-01',songId:'s9'},{id:'l5',date:'2026-12-02',songIds:['s2'],status:'cancelled'});
  assert.deepEqual(F.lessonSongs(db,TODAY).map(x=>x.songId),['s1','s3','s2']); // future, archived, cancelled left out
  F.saveBasis(db,{mode:'lesson',songId:'s3'},{now:200});
  assert.equal(F.resolve(db,TODAY).songId,'s3');          // 바꾸기 within the mode stays
  F.saveBasis(db,{mode:'lesson',songId:'s2'},{now:300});
  assert.equal(F.resolve(db,TODAY).songId,'s2');
  db.lessons.push({id:'l6',date:'2026-12-05',songIds:['s3'],updatedAt:400}); // a lesson after the choice
  assert.equal(F.resolve(db,TODAY).songId,'s3');
  assert.deepEqual(F.choicesOf(db,TODAY,'lesson'),['s3','s1','s2']);
  // No lesson song: the mode falls back to 기초 (nothing written).
  const none=db0();F.saveBasis(none,{mode:'lesson',songId:'s1'});assert.equal(F.resolve(none,TODAY).mode,'basic');
});

test('공연 곡: the first song of the nearest 나의 공연 · 오디션 in preparation; none → no tab, 기초',()=>{
  const db=db0();
  db.performances.push({id:'p0',title:'지난 공연',kind:'performance',status:'preparing',start:'2026-11-01',songLinks:[{songId:'s2'}]},
    {id:'p1',title:'연말 공연',kind:'performance',status:'preparing',start:'2026-12-27',songLinks:[{songId:'s3'},{songId:'s1'}]},
    {id:'p2',title:'위키드 오디션',kind:'audition',status:'preparing',start:'2026-12-01',sessions:[{date:'2026-12-30'},{date:'2026-12-18'}],songLinks:[{songId:'s1'}]},
    {id:'p3',title:'끝난 공연',kind:'performance',status:'completed',start:'2026-12-10',songLinks:[{songId:'s2'}]},
    {id:'p4',title:'수업',kind:'class',status:'preparing',start:'2026-12-08',songLinks:[{songId:'s2'}]});
  const p=F.performanceOf(db,TODAY);
  assert.deepEqual([p.id,p.date,p.days,p.songIds],['p2','2026-12-18',12,['s1']]);
  F.saveBasis(db,{mode:'performance',songId:'s3'});
  assert.equal(F.resolve(db,TODAY).songId,'s1'); // not a song of that performance → its first
  db.performances[2].status='completed';
  assert.deepEqual(F.resolve(db,TODAY).performance.songIds,['s3','s1']);
  assert.equal(F.resolve(db,TODAY).songId,'s3');
  const none=db0();F.saveBasis(none,{mode:'performance',songId:'s1'});
  assert.equal(F.performanceOf(none,TODAY),null);assert.equal(F.resolve(none,TODAY).mode,'basic');
});

test('고른 곡: the stored song while it exists; else it asks (songId empty)',()=>{
  const db=db0();F.saveBasis(db,{mode:'pick',songId:'s3'});
  assert.deepEqual([F.resolve(db,TODAY).mode,F.resolve(db,TODAY).songId],['pick','s3']);
  db.deleted.songs=['s3'];assert.deepEqual([F.resolve(db,TODAY).mode,F.resolve(db,TODAY).songId],['pick','']);
  assert.ok(!F.choicesOf(db,TODAY,'pick').includes('s9'));
});

/* ---------- 기초 stays main's set ---------- */
const sets=()=>{
  const out=[];
  const plain=db0();out.push(['empty',plain,{today:TODAY}]);
  const rich=db0();
  rich.categories=[{id:'c-voice',name:'발성',items:['립트릴']}];
  rich.assignments=[{id:'a1',title:'호흡을 길게 유지하기',status:'active',startDate:'2026-12-01',dueDate:'2026-12-08',songId:'s1'}];
  rich.dailyGoals=[{id:'g1',date:TODAY,title:'호흡을 길게 유지하기',source:'homework',sourceId:'a1',completed:false,order:0},{id:'g2',date:TODAY,title:'가사 외우기',source:'personal',completed:false,order:1}];
  rich.performances=[{id:'p1',title:'연말 공연',kind:'performance',status:'preparing',start:'2026-12-20',songLinks:[{songId:'s2'}]}];
  rich.practicePlans=[{id:D.PREFS_ID,kind:D.PREFS_KIND,off:{'loosen-neck':true},groupsOff:{},recording:true,recordSongId:'s1',phrase:'후렴'}];
  out.push(['rich',rich,{today:TODAY,voiceCheck:true,recentSongId:'s2'}]);
  // The basis row of a song mode left in practicePlans (the 기초 tab tapped later, or synced from another device).
  const withRow=JSON.parse(JSON.stringify(rich));F.saveBasis(withRow,{mode:'lesson',songId:'s1',listen:'piano'},{now:9});
  out.push(['with a basis row',withRow,{today:TODAY,voiceCheck:true,recentSongId:'s2'}]);
  for(let d=0;d<7;d++){const db=db0();out.push(['day '+d,db,{today:'2026-12-0'+(d+1),recentSongId:'s3'}]);}
  return out;
};
test('기초: D.build makes exactly the set the main branch made, with or without a practice-basis row',()=>{
  for(const [name,db,o] of sets()){
    const now=D.build(JSON.parse(JSON.stringify(db)),o),main=MAIN.build(JSON.parse(JSON.stringify(db)),o);
    assert.deepEqual(now,main,name);
  }
  // A basis row next to the prefs row changes nothing the set reads.
  const [, a, o]=sets()[1],[, b]=sets()[2];
  assert.deepEqual(D.build(a,o),D.build(b,o));
});

/* ---------- the song set ---------- */
const comfortOf=()=>({low:60,high:72});
function songSet(db,mode='pick',o={}){
  const fit={...F.analyse(partOf(SONG)),songId:'s1',version:o.version||''};
  return F.build(db,{today:TODAY,...o.options},{basis:{mode,songId:'s1'},fit,title:'Defying Gravity',comfort:o.comfort,first:o.first});
}
test('a song set: 목 풀기 + 사이렌, 호흡, 발성, 음감, 리듬 from the song, then 곡에 적용하기 · that song; every song step says why',()=>{
  const db=db0(),b=songSet(db,'pick',{comfort:comfortOf()});
  assert.deepEqual(b.steps.map(s=>s.exercise||s.kind),[b.steps[0].exercise,'loosen-siren','breath-s','voice-mum','ear-scale','rhythm-ta','song','record']);
  assert.equal(D.exercise(b.steps[0].exercise).mode,'timed');
  assert.deepEqual(b.basis,{mode:'pick',songId:'s1'});
  const song=b.steps.find(s=>s.kind==='song');
  assert.deepEqual([song.songId,song.title,song.apply,song.songBasis],['s1','곡에 적용하기 · Defying Gravity',true,'pick']);
  assert.equal(D.songWhy(song,b.steps),'오늘 고른 곡이에요');
  for(const s of b.steps.filter(s=>s.fit)){assert.ok(s.fit.why,s.exercise+' has a why');}
  assert.deepEqual(b.steps.filter(s=>s.fit?.tag==='song').map(s=>s.exercise),['loosen-siren','voice-mum','ear-scale','rhythm-ta']);
  assert.equal(b.steps.find(s=>s.exercise==='breath-s').fit.tag,undefined); // the same measurement: it counts
  assert.equal(b.steps.find(s=>s.exercise==='voice-mum').title,'지속음 · B4 · C5'); // D5 is over the comfortable C5: sung there
  assert.equal(songSet(db0(),'pick').steps.find(s=>s.exercise==='voice-mum').title,'지속음 · B4 · D5'); // range unknown: the song's notes
  assert.equal(b.steps.find(s=>s.exercise==='ear-scale').title,'스케일 · G 장조');
  assert.match(b.steps.find(s=>s.exercise==='loosen-siren').fit.why,/최저음 D4 ↔ 최고음 E5/);
  assert.ok(b.steps.length<=D.MAX_STEPS);
  // Nothing was written by building.
  assert.equal(db.practicePlans.length,0);assert.equal(db.practices.length,0);
});

test('a song set keeps 고르기: a group off rests, an exercise off gives way to the group pick unchanged; 레슨 곡 puts lesson measures first',()=>{
  const db=db0();D.savePrefs(db,{groupsOff:{rhythm:true},off:{'ear-scale':true,'voice-mum':true}});
  const b=songSet(db,'lesson',{comfort:comfortOf(),first:['5','3']});
  assert.ok(!b.steps.some(s=>s.group==='rhythm'));
  const ear=b.steps.find(s=>s.group==='ear');assert.ok(ear.exercise!=='ear-scale');assert.deepEqual([ear.fit.kind,ear.fit.tag,ear.fit.why],['basic',undefined,'이 곡에서 맞출 게 없어서 기초 연습 그대로 해요']);
  const hold=b.steps.find(s=>s.group==='voice');assert.equal(hold.exercise,'voice-hum');assert.equal(hold.title,'지속음 · C5 · B4');
  assert.equal(D.songWhy(b.steps.find(s=>s.kind==='song'),b.steps),'최근 레슨 곡이라 넣었어요');
  const r=songSet(db0(),'lesson',{first:['5']}).steps.find(s=>s.exercise==='rhythm-ta');
  assert.equal(r.title,'리듬 · 5마디');assert.match(r.fit.why,/^레슨 디렉션 마디부터/);
});

test('a song known only by its range: 목 풀기 and 사이렌 over it, the other groups as 기초 picks them',()=>{
  const fit={...F.rangeOnly({low:57,high:69}),songId:'s1'};
  const b=F.build(db0(),{today:TODAY},{basis:{mode:'pick',songId:'s1'},fit,title:'Memory'});
  assert.ok(b.steps.find(s=>s.exercise==='loosen-siren').fit);
  assert.ok(b.steps.filter(s=>['breath','voice','ear','rhythm'].includes(s.group)).every(s=>s.fit.kind==='basic'&&!s.fit.tag));
  assert.equal(F.rangeOnly({low:60,high:61}),null);assert.equal(F.rangeOnly(null),null);
});

test('saving: the run row keeps basis {mode, songId}; song-changed measures carry basis:song and never reach 기본기 단계',()=>{
  const db=db0(),b=songSet(db,'performance',{comfort:comfortOf()});
  const steps=b.steps.map(s=>({...s,done:true,elapsed:60,mediaIds:[]}));
  const rhythm=steps.find(s=>s.exercise==='rhythm-ta'),breath=steps.find(s=>s.exercise==='breath-s');
  rhythm.result={mode:'rhythm',measures:[{area:'rhythm',kind:'onset',value:82,unit:'%'}]};
  breath.result={mode:'breath',measures:[{area:'breath',kind:'out',value:12,unit:'s'}]};
  const s={id:'sess1',date:TODAY,steps,basis:b.basis};
  D.save(db,s,[],{now:10});
  const row=db.practices.find(p=>p.id==='practice-set:sess1');
  assert.deepEqual(row.basis,{mode:'performance',songId:'s1'});
  const items=row.dailySet.items;
  assert.deepEqual(items.find(x=>x.exercise==='rhythm-ta').measures,[{area:'rhythm',kind:'onset',value:82,unit:'%',basis:'song'}]);
  assert.equal(items.find(x=>x.exercise==='rhythm-ta').fit.tag,'song');
  assert.deepEqual(items.find(x=>x.exercise==='breath-s').measures,[{area:'breath',kind:'out',value:12,unit:'s'}]);
  const ms=L.measurements(db);
  assert.ok(!ms.some(m=>m.area==='rhythm'),'the song rhythm is not counted');
  assert.ok(ms.some(m=>m.area==='breath'),'the unchanged breath is counted');
  // A second basis the same day is its own session, so its own row; 기초 rows keep no basis.
  D.save(db,{id:'sess2',date:TODAY,steps:D.build(db,{today:TODAY}).steps.map(x=>({...x,done:true,elapsed:30,mediaIds:[]}))},[],{now:11});
  assert.equal(db.practices.filter(p=>p.date===TODAY&&p.dailySet).length,2);
  assert.equal(db.practices.find(p=>p.id==='practice-set:sess2').basis,undefined);
  assert.equal(D.basisOf({basis:{mode:'basic',songId:''}}),null);
});

/* ---------- every meter (2026-12-06: "뮤지컬 곡은 3/4, 6/8, 12/8, 2/4 …") ---------- */
const MM=require('./helpers/daily-measure-model-main.cjs'),RHYTHM_LEAD=M.RHYTHM.lead;
const n8=(name,eighths,o)=>note(name,eighths*2,o);   // in eighths (divisions 4 = a quarter)
const levels=xml=>F.analyse(partOf(xml)).rhythm.map(m=>[m.no,m.sig,m.level]);
test('meters: 6/8 — dotted quarters 1, quarter-eighth or six eighths 2, 16ths / duplets / syncopation 3; the grid in eighths or 16ths',()=>{
  const xml=xmlOf([
    measure(1,attrs('6/8',key(0))+tempo(60)+n8('C4',3,{lyric:'row'})+n8('D4',3,{lyric:'row'})),
    measure(2,n8('E4',2)+n8('F4',1)+n8('G4',2)+n8('A4',1)),
    measure(3,n8('C5',1)+n8('B4',1)+n8('A4',1)+n8('G4',1)+n8('F4',1)+n8('E4',1)),
    measure(4,note('D4',1)+note('E4',1)+n8('F4',1)+n8('G4',1)+n8('A4',3)),
    measure(5,n8('C4',1)+n8('D4',3)+n8('E4',2)),       // an eighth, then a note held over the big beat: syncopation
    measure(6,note('C4',3)+note('D4',3)+n8('E4',3))     // two dotted eighths over the first big beat: a duplet
  ]);
  assert.deepEqual(levels(xml),[['1','6/8',1],['2','6/8',2],['3','6/8',2],['4','6/8',3],['5','6/8',3],['6','6/8',3]]);
  const r=F.analyse(partOf(xml)).rhythm;
  assert.deepEqual(r[0].meter,{sig:'6/8',beats:3,unit:1.5,compound:true,cell:.5});
  assert.equal(r[3].meter.cell,.25);assert.deepEqual(r[1].onsets,[0,1,1.5,2.5]);
  assert.deepEqual(r[0].lyrics.map(l=>l.at),[0,1.5]);
});
test('meters: 3/4, 2/4, 2/2, 3/8, 12/8 and 7/8 each by its own beat',()=>{
  assert.deepEqual(levels(xmlOf([measure(1,attrs('3/4',key(0))+note('C4',4)+note('D4',4)+note('E4',4)),measure(2,note('C4',2)+note('D4',2)+note('E4',8)),
    measure(3,note('C4',4)+note('D4',2)+note('E4',4)+note('F4',2))])),[['1','3/4',1],['2','3/4',2],['3','3/4',3]]);
  assert.deepEqual(levels(xmlOf([measure(1,attrs('2/4',key(0))+note('C4',4)+note('D4',4)),measure(2,note('C4',2)+note('D4',2)+note('E4',4))])),[['1','2/4',1],['2','2/4',2]]);
  // 2/2: the half note is the beat; quarters split it; an eighth is finer; a quarter held over beat 2 is syncopation.
  assert.deepEqual(levels(xmlOf([measure(1,attrs('2/2',key(0))+note('C4',8)+note('D4',8)),measure(2,note('C4',4)+note('D4',4)+note('E4',4)+note('F4',4)),
    measure(3,note('C4',4)+note('D4',8)+note('E4',4)),measure(4,note('C4',2)+note('D4',2)+note('E4',4)+note('F4',8))])),[['1','2/2',1],['2','2/2',2],['3','2/2',3],['4','2/2',3]]);
  assert.deepEqual(levels(xmlOf([measure(1,attrs('3/8',key(0))+n8('C4',1)+n8('D4',1)+n8('E4',1)),measure(2,n8('C4',2)+n8('D4',1))])),[['1','3/8',1],['2','3/8',2]]);
  assert.deepEqual(levels(xmlOf([measure(1,attrs('12/8',key(0))+n8('C4',3)+n8('D4',3)+n8('E4',3)+n8('F4',3)),measure(2,n8('C4',2)+n8('D4',1)+n8('E4',2)+n8('F4',1)+n8('G4',6))])),[['1','12/8',1],['2','12/8',2]]);
  assert.deepEqual(levels(xmlOf([measure(1,attrs('7/8',key(0))+n8('C4',2)+n8('D4',2)+n8('E4',3))])),[['1','7/8',2]]);
  // A meter the drill does not count (x/16): left out.
  assert.deepEqual(levels(xmlOf([measure(1,attrs('7/16',key(0))+note('C4',1)+note('D4',1)+note('E4',5))])),[]);
});
test('meters: a song changing meter keeps each measure’s own; a round takes ONE meter (its first measure’s)',()=>{
  const xml=xmlOf([measure(1,attrs('4/4',key(0))+tempo(80)+note('C4',4)+note('D4',4)+note('E4',4)+note('F4',4)),
    measure(2,attrs('3/4')+note('C4',4)+note('D4',4)+note('E4',4)),measure(3,attrs('2/4')+note('C4',4)+note('D4',4)),
    measure(4,attrs('3/4')+note('C4',4)+note('E4',4)+note('G4',4)),measure(5,attrs('4/4')+note('C4',2)+note('D4',2)+note('E4',4)+note('F4',8))]);
  const a=F.analyse(partOf(xml));
  assert.deepEqual(a.rhythm.map(m=>[m.no,m.sig,m.level]),[['1','4/4',1],['2','3/4',1],['3','2/4',1],['4','3/4',1],['5','4/4',2]]);
  const r=F.rhythmRounds(a.rhythm,M.rhythmPlan(0),{first:['2']});
  assert.deepEqual(r[0].measures.map(m=>m.no+' '+m.sig),['2 3/4','4 3/4','2 3/4','4 3/4']);
  assert.equal(r[0].sig,'3/4');assert.ok(r[0].meters.every(m=>m.beats===3&&m.unit===1));
  assert.deepEqual(r[1].measures.map(m=>m.sig),['4/4','4/4','4/4','4/4']);
  const e=F.apply(D.exercise('rhythm-ta'),{kind:'rhythm',measures:a.rhythm,first:['2']},{step:0});
  assert.match(e.fitNote,/4분의 3박자·4분의 4박자/);
});
test('pickup: a short first measure is padded at its start (its notes lead into the downbeat); a short last one at its end; a short middle one is left out',()=>{
  const xml=xmlOf([measure(0,attrs('4/4',key(0))+tempo(80)+note('G3',2,{lyric:'and'})+note('A3',2)+note('B3',2)),
    measure(1,note('C4',4)+note('D4',4)+note('E4',4)+note('F4',4)),measure(2,note('C4',4)+note('D4',4)),measure(3,note('C4',4)+note('D4',4)+note('E4',4)+note('F4',4)),
    measure(4,note('E4',4)+note('D4',4)+note('C4',4))]);
  const r=F.analyse(partOf(xml)).rhythm;
  assert.deepEqual(r.map(m=>[m.no,m.pickup||'',m.onsets,m.level]),[['0','start',[2.5,3,3.5],2],['1','',[0,1,2,3],1],['3','',[0,1,2,3],1],['4','end',[0,1,2],2]]);
  assert.deepEqual(r[0].lyrics,[{at:2.5,text:'and'}]);
});
test('the generalized bar: 6/8 and 12/8 click the dotted quarter (accent on 1), 3/4 every quarter; the 4/4 drill is main’s exactly; the score is the same math',()=>{
  for(const level of [1,2,3])for(const bpm of [80,104])assert.deepEqual(M.roundTimeline({level,bpm}),MM.roundTimeline({level,bpm}));
  const six=M.meterOf('6/8'),tl=M.roundTimeline({level:2,bpm:80,patterns:[[0,1,1.5,2.5]],meters:[six]}),beat=60/80;
  assert.deepEqual([tl.beat,tl.bar,tl.countIn.length],[beat,3*beat,2]);
  const listen=tl.bars.find(b=>b.kind==='listen'&&b.pair===0);
  assert.deepEqual(tl.clicks.filter(c=>c.t>=listen.from-1e-9&&c.t<listen.to-1e-9).map(c=>[Math.round((c.t-listen.from)*1000),c.accent]),[[0,true],[1125,false]]);
  assert.equal(tl.bars.filter(b=>b.kind!=='count').length,8);assert.equal(tl.expect.length,16);
  assert.ok(Math.abs(tl.end-(RHYTHM_LEAD+9*3*beat))<1e-9);
  const twelve=M.roundTimeline({level:1,bpm:80,patterns:[[0,1.5,3,4.5]],meters:[M.meterOf('12/8')]});
  assert.equal(twelve.clicks.filter(c=>c.t<twelve.bars[1].from-1e-9).length,4);
  const three=M.roundTimeline({level:1,bpm:80,patterns:[[0,1,2]],meters:[M.meterOf('3/4')]});
  assert.deepEqual(three.countIn.map(t=>Math.round((t-three.countIn[0])*1000)),[0,750,1500]);
  // A 4/4 meter given explicitly lands on the drill's own times.
  const same=M.roundTimeline({level:2,bpm:80,meters:[M.meterOf('4/4')]}),plain=M.roundTimeline({level:2,bpm:80});
  assert.ok(same.expect.every((t,i)=>Math.abs(t-plain.expect[i])<1e-9)&&same.clicks.length===plain.clicks.length);
  // Scoring: “타” 30 ms late everywhere is taken as the person's own lag; 10 ms jitter is what is left.
  const heard=tl.expect.map((t,i)=>t+.03+(i%2?.01:-.01));
  const sc=M.rhythmScore(tl.expect,heard,{windows:tl.bars.filter(b=>b.kind==='say').map(b=>[b.from,b.to])});
  assert.deepEqual([sc.matched,sc.n,sc.hit,sc.value],[16,16,100,10]);
  // The whole round from level frames: onsets where the “타” are, in the 6/8 bars.
  const frames=[];for(let t=0;t<tl.end+.5;t+=.005){const on=heard.some(h=>t>=h&&t<h+.06);frames.push({t:Math.round(t*1000)/1000,rms:on?.2:.001});}
  const rr=M.rhythmRound(frames,tl);
  assert.equal(rr.matched,16);assert.ok(rr.value<=15,'value '+rr.value);
});
