const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

function setup({assignments=[],feedback=[],tips=[],categories=[]}={}){
  const db={assignments,categories,videoFeedback:feedback};
  const V={db,media:{list:async()=>[]},esc:s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),today:()=> '2026-11-10',
    uid:()=>`new-${db.categories.length}`,taskInPeriod:t=>t.status!=='done',taskLessons:t=>t.lessonId?[t.lessonId]:[],taskSongId:t=>t.songId||'',dateLabel:s=>s,
    practiceTips:()=>({tips}),route:()=>{}};
  const window={VZ:V,addEventListener:()=>{}};
  vm.runInNewContext(fs.readFileSync('app/guided-practice.js','utf8'),{window,document:{addEventListener:()=>{}},location:{},setInterval,clearInterval}, {filename:'app/guided-practice.js'});
  return V;
}
test('lesson homework comes first, repeated measurements fill only three cards',async()=>{
  const V=setup({assignments:[{id:'plain',title:'호흡 연습',status:'active',created:2},{id:'lesson',lessonId:'l1',title:'긴 음 유지',status:'active',created:1}],
    tips:[{key:'wob',name:'롱톤',frequency:4,score:.7,metric:'흔들림',value:'±18 cent',steps:['아'],minutes:8},
      {key:'into',name:'기준음',frequency:3,score:.9,metric:'음정',value:'±19 cent',steps:['도'],minutes:10}]});
  const rows=await V.guidedRecommendations();
  assert.equal(rows.map(x=>x.key).join(','),'homework:lesson,homework:plain,analysis:into');
  assert.equal(rows[0].video.id,'Kl85hKuMP5Y');
  assert.equal(rows[1].video,null);
});
test('rejected video is suppressed only for the same exercise',async()=>{
  const tips=[{key:'wob',name:'롱톤',frequency:4,score:1,metric:'흔들림',value:'±18 cent',steps:['아'],minutes:8}];
  const V=setup({feedback:[{id:'analysis:wob:Kl85hKuMP5Y',exerciseKey:'analysis:wob',videoId:'Kl85hKuMP5Y',verdict:'bad'}],tips});
  const rows=await V.guidedRecommendations();
  assert.equal(rows[0].video,null);
  V.db.assignments.push({id:'another',title:'롱톤 5초',lessonId:'l1',status:'active'});
  const next=await V.guidedRecommendations();
  assert.equal(next[0].video.id,'Kl85hKuMP5Y');
});
test('isolated weak observation is not recommended',async()=>{
  const V=setup({tips:[{key:'wob',name:'롱톤',frequency:1,score:1,metric:'흔들림',value:'±18 cent'}]});
  assert.equal((await V.guidedRecommendations()).length,0);
});
test('guided recommendation reuses a suitable category or creates a missing one',()=>{
  const V=setup({categories:[{id:'breath',name:'호흡',items:['복식호흡']} ]});
  const existing=V.guidedCategory(V.db,{title:'호흡을 길게 유지하기',kind:'homework'});
  assert.equal(existing.categoryId,'breath');
  assert.equal(existing.detail,'호흡을 길게 유지하기');
  assert.deepEqual(V.db.categories[0].items,['복식호흡','호흡을 길게 유지하기']);
  V.guidedCategory(V.db,{title:'호흡을 길게 유지하기',kind:'homework'});
  assert.equal(V.db.categories[0].items.length,2);
  const newCategory=V.guidedCategory(V.db,{title:'음정 안정성 (롱톤) 연습',tipKey:'wob'});
  assert.equal(newCategory.categoryLabel,'발성');
  assert.equal(V.db.categories.length,2);
  const fallback=V.guidedCategory(V.db,{title:'어깨 힘 풀기'});
  assert.equal(fallback.categoryLabel,'보컬 트레이닝');
  assert.equal(V.db.categories.length,3);
});
test('intonation range stays metadata and the three-step exercise includes a live tuner',()=>{
 const db={practices:[]},VZ={db,media:{dateOf:()=> '2026-11-10'},esc:s=>String(s),analysisReliable:()=>true};
 const window={VZ};
 vm.runInNewContext(fs.readFileSync('app/practice-tips.js','utf8'),{window}, {filename:'app/practice-tips.js'});
 const analysis={v:1,metrics:{intonation:{meanAbsCents:25},range:{lowCents:4600,highCents:8100}}};
 const tip=VZ.practiceTips([1,2,3].map(created=>({created,analysis}))).tips.find(t=>t.key==='into');
 assert.equal(tip.range,'A#2~A5');
 assert.equal(tip.steps.length,3);
 assert.match(tip.steps[2],/튜너가 가운데/);
 assert.ok(tip.steps.every(step=>!step.includes('A#2~A5')));
});
test('live pitch detection finds a sung note and rejects silence',()=>{
 const V=setup(),sampleRate=48000,frame=Float32Array.from({length:4096},(_,i)=>.25*Math.sin(2*Math.PI*440*i/sampleRate));
 assert.ok(Math.abs(V.guidedDetectPitch(frame,sampleRate)-440)<2);
 assert.equal(V.guidedDetectPitch(new Float32Array(4096),sampleRate),null);
 // A note sung at arm's length (no automatic gain): about −41 dBFS (RMS .009) is read; the old floor (.012) refused it.
 const far=Float32Array.from({length:4096},(_,i)=>.0127*Math.sin(2*Math.PI*330*i/sampleRate)+.0035*Math.sin(2*Math.PI*660*i/sampleRate));
 assert.ok(Math.abs(V.guidedDetectPitch(far,sampleRate)-330)<2);
 // A quiet room (RMS ≈ .002) stays silent; louder noise without a period is not a note either.
 let seed=7;const noise=a=>Float32Array.from({length:4096},()=>{seed=(seed*16807)%2147483647;return (seed/2147483647-.5)*a;});
 assert.equal(V.guidedDetectPitch(noise(.007),sampleRate),null);
 assert.equal(V.guidedDetectPitch(noise(.2),sampleRate),null);
});
test('live pitch reader hears B1 up to the whistle register (D#7) at 44.1 and 48 kHz within ±10 cent, without octave errors',()=>{
 const V=setup();
 // A plain sine and two voice-like sounds: a sawtooth-like stack of harmonics, and one whose fundamental is weak (a
 // low voice's 2nd harmonic is often louder than its 1st) — the case where a reader jumps an octave up.
 const stack=(f,sr,i,amps)=>{let s=0;amps.forEach((a,k)=>{if((k+1)*f<sr/2)s+=a*Math.sin(2*Math.PI*(k+1)*f*i/sr+k*.7);});return .1*s;};
 const SAW=Array.from({length:30},(_,k)=>1/(k+1));
 const voices={sine:(f,sr,i)=>.2*Math.sin(2*Math.PI*f*i/sr),saw:(f,sr,i)=>stack(f,sr,i,SAW),weakF0:(f,sr,i)=>stack(f,sr,i,[.05,1,.6,.4,.3])};
 const LOW_TO_HIGH=[62,73,87,98,196,440,880,1175],WHISTLE=[1568,2093,2489];
 const check=(kind,f,sampleRate,n)=>{
  const hz=V.guidedDetectPitch(Float32Array.from({length:n},(_,i)=>voices[kind](f,sampleRate,i)),sampleRate);
  assert.ok(hz,`${kind} ${f} Hz @${sampleRate}/${n}: not heard`);
  const cents=1200*Math.log2(hz/f);
  assert.ok(Math.abs(cents)<=10,`${kind} ${f} Hz @${sampleRate}/${n}: ${cents.toFixed(1)} cent`);
 };
 for(const sampleRate of [44100,48000])for(const n of [4096,2048]){
  for(const kind of ['sine','saw','weakF0'])for(const f of LOW_TO_HIGH)check(kind,f,sampleRate,n);
  // Whistle notes are nearly pure; a harmonic-rich one is read too.
  for(const kind of ['sine','saw'])for(const f of WHISTLE)check(kind,f,sampleRate,n);
 }
 // A voice with a strong formant (+15 dB around 1.5 or 2.5 kHz) is read at its own pitch, not at the formant.
 for(const sampleRate of [44100,48000])for(const f of [62,87,110,220,330])for(const fc of [1500,2500]){
  const amps=Array.from({length:60},(_,k)=>(1+5*Math.exp(-((((k+1)*f-fc)/250)**2)))/(k+1));
  const hz=V.guidedDetectPitch(Float32Array.from({length:2048},(_,i)=>stack(f,sampleRate,i,amps)/4),sampleRate);
  assert.ok(hz&&Math.abs(1200*Math.log2(hz/f))<=10,`formant ${fc} on ${f} Hz @${sampleRate}: ${hz}`);
 }
 // Outside the range nothing is read — never the octave under a very high sound, nor the edge of the range.
 for(const sampleRate of [44100,48000])for(const f of [45,3000,3500]){
  const frame=Float32Array.from({length:4096},(_,i)=>voices.saw(f,sampleRate,i));
  assert.equal(V.guidedDetectPitch(frame,sampleRate),null,`${f} Hz @${sampleRate}`);
 }
 // Noise is not a note, at either frame length: white noise, and hiss-like noise (“스” · “츠”: noise filtered to a band
 // of a few kHz, which has no period but could look like a very short one).
 let seed=11;const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647-.5;};
 const white=(n,a)=>Float32Array.from({length:n},()=>rnd()*a);
 const hiss=(n,a,fc,sampleRate,q)=>{
  const w=2*Math.PI*fc/sampleRate,r=1-w/(2*q),b1=2*r*Math.cos(w),b2=-r*r,out=new Float32Array(n);let y1=0,y2=0,peak=0;
  for(let i=0;i<n;i++){const y=rnd()+b1*y1+b2*y2;y2=y1;y1=y;out[i]=y;peak=Math.max(peak,Math.abs(y));}
  return out.map(v=>v*a/peak);
 };
 for(const sampleRate of [44100,48000])for(const n of [4096,2048]){
  for(const a of [.007,.05,.2])assert.equal(V.guidedDetectPitch(white(n,a),sampleRate),null,`white ${a} @${sampleRate}/${n}`);
  for(const fc of [2500,4000,6000,8000])for(const q of [2,4,8])for(let k=0;k<5;k++)assert.equal(V.guidedDetectPitch(hiss(n,.3,fc,sampleRate,q),sampleRate),null,`hiss ${fc} Hz q${q} @${sampleRate}/${n}`);
 }
 assert.deepEqual([V.guidedDetectPitch.FMIN,V.guidedDetectPitch.FMAX],[55,2500]);
});
test('solfege text becomes scale intervals inside the observed range',()=>{
 const V=setup(),range={low:46,high:81};
 const full=V.guidedScaleFromText('도레미파솔라시도',range);
 assert.deepEqual(Array.from(full.offsets),[0,2,4,5,7,9,11,12]);
 assert.equal(full.initial,58);
 const five=V.guidedScaleFromText('5음계 상행·하행 (도레미파솔파미레도) 3회',range);
 assert.deepEqual(Array.from(five.offsets),[0,2,4,5,7,5,4,2,0]);
 assert.equal(V.guidedScaleFromText('도레미파솔라시도',{low:60,high:65}),null);
});
