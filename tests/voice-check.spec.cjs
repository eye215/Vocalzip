// 매일 보이스 체크: injected 30-second recording (synthesized steady check), saved as a training recording with its tag,
// analysed on the device, kept out of song growth; the 오늘 › 연습하기 row says today's state (오늘 아직 → 오늘 완료);
// trend renders at 320px.
const {test,expect}=require('@playwright/test');
require('./legacy-session-mode.cjs')(test,{approvedHome:true});
const {boot}=require('./helpers/r2-fixture.cjs');
const {synth}=require('./synth-vocal.cjs');
const VC=require('../app/voice-check-model.js');

function checkWav(ref,high){
 const P=VC.PROTOCOL.parts,f=k=>P.find(p=>p.key===k),s=f('scale');
 const notes=[[f('sustain').start+.1,5.8,ref,0,true],...s.offsets.map((o,i)=>[s.start+i*s.step+.05,s.step-.15,ref+o,0,false]),[f('high').start+.1,6,high,0,true]];
 const {samples,sr}=synth({sr:16000,withMr:false,dur:30,notes});
 const b=Buffer.alloc(44+samples.length*2);
 b.write('RIFF',0);b.writeUInt32LE(36+samples.length*2,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(sr,24);b.writeUInt32LE(sr*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(samples.length*2,40);
 for(let i=0;i<samples.length;i++)b.writeInt16LE(Math.max(-32767,Math.min(32767,Math.round(samples[i]*20000))),44+i*2);
 return b.toString('base64');
}
const WAV=checkWav(57,66); // 테너: 기준음 A3, 고음 F#4
// 30 seconds of silence: a take that does not come out right (nothing to read).
const SILENT=(()=>{const n=16000*30,b=Buffer.alloc(44+n*2);b.write('RIFF',0);b.writeUInt32LE(36+n*2,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(16000,24);b.writeUInt32LE(32000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);return b.toString('base64');})();

async function fakeMic(page,wav=WAV){
 await page.evaluate(b64=>{
  window.VZIP_VOICE_CHECK_SPEED=15; // the guide runs 15× faster; the injected take is a real-time 30-second check
  const bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
  window.__captures=0;
  window.VZ.media.capture=async({onLevel}={})=>{
   window.__captures++;let t0=0,stopped=false;
   return {start(){t0=performance.now();},seconds:()=>t0?(performance.now()-t0)/1000:0,get state(){return stopped?'inactive':'recording';},
    async stop(){stopped=true;onLevel?.(0);return {blob:new Blob([bytes],{type:'audio/wav'}),type:'audio/wav',durationSeconds:30,waveform:[.2,.4,.3],releaseProtection(){}};},
    cancel(){stopped=true;}};
  };
 },wav);
}
async function runCheck(page,{type='테너',rating=4,tag='피곤',shots=false}={}){
 await expect(page.getByRole('heading',{name:'같은 루틴으로 목 상태를 기록해요'})).toBeVisible();
 await expect(page.getByRole('button',{name:'30초 체크 시작'})).toBeDisabled();
 await page.getByRole('button',{name:type,exact:true}).click();
 await expect(page.locator('[data-vc-ref]')).toHaveValue('57');
 if(shots)await page.screenshot({path:test.info().outputPath('intro.png'),fullPage:true});
 await page.getByRole('button',{name:'30초 체크 시작'}).click();
 await expect(page.locator('.vc-recording')).toBeVisible();
 if(shots)await page.screenshot({path:test.info().outputPath('rec.png')});
 await expect(page.getByRole('heading',{name:'지금 목 상태는 어때요?'})).toBeVisible({timeout:15000});
 await page.locator('[data-vc-rate="'+rating+'"]').click();
 if(tag)await page.getByRole('button',{name:tag,exact:true}).click();
 await page.getByRole('button',{name:'결과 보기'}).click();
 await expect(page.locator('.vc-done .vc-result')).toBeVisible({timeout:30000});
}

test('daily check: 오늘 › 오늘의 연습 step ① → 30-second check saved as training with its tag, analysed; then the step is done',async({page})=>{
 test.setTimeout(90000);
 await boot(page);
 await fakeMic(page);
 // Not a row or a card of its own any more (home step 2): step ① of 오늘의 연습 whenever no check is saved today.
 const card=page.locator('.vz-student-home [data-home-practice] .vz-pc-tile[data-step="voice-check"]');
 await expect(card).toBeVisible();
 await expect(page.locator('.vz-student-home [data-row="voice-check"]')).toHaveCount(0);
 await expect(page.locator('.vz-student-home [data-voice-check-card]')).toHaveCount(0);
 await expect(card).toContainText('보이스 체크 30초');await expect(card).toHaveAttribute('data-look','now');
 expect((await card.boundingBox()).height).toBeGreaterThanOrEqual(44);
 await page.screenshot({path:test.info().outputPath('home.png')});
 await card.click();
 await expect(page.locator('[data-pset-run]')).toBeVisible();
 await page.locator('[data-pset-run] [data-run-primary]').click();
 await expect(page).toHaveURL(/#\/voice-check\/run$/);
 await runCheck(page,{shots:true});
 await expect(page.locator('.vc-done')).toContainText('지속음 흔들림');
 await page.screenshot({path:test.info().outputPath('done.png'),fullPage:true});
 await expect(page.locator('.vc-done')).toContainText('평소 기준을 만드는 중');
 const saved=await page.evaluate(async()=>{
  const p=window.VZ.db.practices.find(x=>x.voiceCheck);
  const stored=(await window.vzipReadMedia()).find(m=>m.id===p.voiceCheck.mediaId);
  const merged=(await window.VZ.media.list(true)).find(m=>m.id===p.voiceCheck.mediaId);
  // Read the same file as playback: WebKit may store raw bytes after IndexedDB rejects a Blob.
  const blob=window.vzipMediaBlob(stored),bytes=await blob.arrayBuffer();
  const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  return {p,stored:{...stored,blob:undefined,bytes:undefined,size:blob.size,type:stored.type},sha256,category:window.VZ.media.recordingCategory(merged),songSearch:window.VZ.media.songSearchEligible(merged),
   activity:[...window.VZ.songActivity([merged]).keys()],entries:window.VZ.timeEntries().filter(e=>e.ref.id===p.id).map(e=>({training:e.training,songId:e.songId})),prefs:window.VZ.db.settings.voiceCheck};
 });
 expect(saved.p).toMatchObject({practiceMode:'training',songId:'',practiceTimeSource:'voice-check',mediaIds:[saved.p.voiceCheck.mediaId],
  voiceCheck:{v:1,protocol:'vc30-v1',refNote:57,highNote:66,selfRating:4,tags:['tired'],error:''}});
 const m=saved.p.voiceCheck.metrics;
 expect(m.reliable).toBe(true);
 expect(m.sustainWobble).toBeLessThan(8);expect(m.scaleCents).toBeLessThan(8);expect(m.highHold).toBeGreaterThan(4);
 expect(saved.stored).toMatchObject({recordingCategory:'training',songId:'',origin:'voice-check',type:'audio/wav',voiceCheck:{v:1,protocol:'vc30-v1',refNote:57,highNote:66}});
 expect(saved.stored.size).toBe(44+16000*30*2); // the original take, byte for byte (no re-encode)
 expect(saved.sha256).toBe(require('node:crypto').createHash('sha256').update(Buffer.from(WAV,'base64')).digest('hex'));
 expect(saved.stored.analysis.v).toBe(2);
 expect(saved.category).toBe('training');expect(saved.songSearch).toBe(false);expect(saved.activity).toEqual([]);
 expect(saved.entries).toEqual([{training:true,songId:''}]);
 expect(saved.prefs).toMatchObject({voiceType:'tenor',refNote:57,highNote:66,tones:true});
 // 성장 no longer has an entry to the check (지난 흐름 is for results); the bottom menu stayed on 오늘 during the check.
 await expect(page.locator('.v-nav a[data-nav="home"]')).toHaveAttribute('aria-current','page');
 await page.evaluate(()=>window.VZ.nav('#/growth-flow?period=all'));
 await expect(page.locator('[data-overall-body]')).toBeVisible();
 await expect(page.locator('.vc-entry')).toHaveCount(0);
 // 오늘: back in the set the step is done, so it leaves the row of tiles; the check's own page has today's result.
 await page.evaluate(()=>window.VZ.nav('#/practice-set'));
 await expect(page.locator('[data-pset-run]')).toBeVisible();
 await page.evaluate(()=>window.VZ.nav('#/home'));
 await expect(page.locator('.vz-student-home [data-home-ring]')).toBeVisible();
 await expect(page.locator('.vz-student-home [data-set-bar] > i[data-seg="voice-check"]')).toHaveAttribute('data-state','done');
 await expect(card).toHaveCount(0);
 // …and one small line keeps the way to the check's page (기록 · 다시 하기).
 const line=page.locator('.vz-student-home [data-home-practice] [data-vc-again]');
 await expect(line).toContainText('보이스 체크 · 오늘 완료');await expect(line).toHaveAttribute('data-tone','ok');
 expect((await line.boundingBox()).height).toBeGreaterThanOrEqual(44);
 await line.click();
 await expect(page).toHaveURL(/#\/voice-check$/);
 await expect(page.locator('.vc-today-state')).toHaveText('완료');
 await expect(page.locator('.v-nav a[data-nav="home"]')).toHaveAttribute('aria-current','page');
 await page.locator('[data-back]').click();
 await expect(page).toHaveURL(/#\/home$/);
 expect(page.__errors).toEqual([]);
});

test('exported hook: VZ.voiceCheck.open({onDone}) returns the result to the caller',async({page})=>{
 test.setTimeout(90000);
 await boot(page);
 await fakeMic(page);
 await page.evaluate(()=>{window.__done=null;window.VZ.voiceCheck.open({onDone:r=>{window.__done=r;window.VZ.nav('#/home');}});});
 await runCheck(page,{rating:2,tag:'쉰 소리'});
 await expect(page.locator('.vc-done .vc-flag[data-tone="rest"]')).toContainText('쉬어');
 await page.getByRole('button',{name:'다음으로'}).click();
 await expect(page).toHaveURL(/#\/home$/);
 const done=await page.evaluate(()=>window.__done);
 expect(done).toMatchObject({selfRating:2,tags:['hoarse'],state:{level:'rest'}});
 expect(done.metrics.reliable).toBe(true);
 expect(page.__errors).toEqual([]);
});

test('voice check page: baseline, gentle flag and 30-day trend fit a 320px screen',async({page})=>{
 await page.setViewportSize({width:320,height:720});
 await boot(page);
 await page.evaluate(()=>{
  const V=window.VZ,day=n=>{const d=new Date();d.setDate(d.getDate()-n);return V.ymd(d);};
  V.change(d=>{
   for(let n=20;n>=0;n--)d.practices.push({id:'voice-check:t'+n,date:day(n),minutes:.5,manualMinutes:.5,practiceMode:'training',songId:'',practiceTimeSource:'voice-check',mediaIds:['t'+n],created:Date.now()-n*864e5,
    voiceCheck:{v:1,protocol:'vc30-v1',refNote:57,highNote:66,mediaId:'t'+n,at:Date.now()-n*864e5,selfRating:n?4:3,tags:[],
     metrics:{reliable:true,sustainWobble:n?4+(n%3):14,scaleCents:6+(n%2),highHold:6-(n%2)*.5,highWobble:5,voicedPct:90,scaleBias:-2}}});
  },{silent:true});
  V.nav('#/voice-check');
 });
 await expect(page.locator('.vc-result')).toContainText('평소보다 흔들림이 커요 — 무리하지 마세요.');
 await expect(page.locator('.vc-stats')).toContainText('21');
 await expect(page.locator('.vc-chart svg')).toHaveCount(5);
 await expect(page.getByRole('button',{name:'한 번 더 체크하기'})).toBeVisible();
 const layout=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,charts:[...document.querySelectorAll('.vc-chart')].map(c=>c.getBoundingClientRect().right)}));
 expect(layout.scroll).toBeLessThanOrEqual(320);
 for(const right of layout.charts)expect(right).toBeLessThanOrEqual(320);
 const chart=page.locator('.vc-chart[data-metric="sustainWobble"]');
 await expect(chart.locator('[data-vc-readout]')).toHaveText(/±14 cent/);
 const box=await chart.locator('svg').boundingBox();
 await chart.locator('svg').click({position:{x:box.width*.3,y:box.height/2}});
 await expect(chart.locator('[data-vc-readout]')).not.toHaveText(/±14 cent/);
 await expect(chart.locator('.vc-cross')).toHaveClass(/\bon\b/);
 await page.locator('.vc-history summary').click();
 await expect(page.locator('.vc-history tbody tr')).toHaveCount(21);
 await page.screenshot({path:test.info().outputPath('voice-check-320.png'),fullPage:true});
 expect(page.__errors).toEqual([]);
});

test('recording screen says itself: 초 남음, 목표 note for 지속음·고음, 소리 크기 that turns into a hint when almost nothing is heard; recording unchanged',async({page})=>{
 await boot(page);
 // A held clock (window.__t, the check's seconds) and a level the test sets through the recorder's own onLevel.
 await page.evaluate(()=>{window.__t=0;window.__stops=0;window.VZ.media.capture=async({onLevel}={})=>{window.__level=onLevel;
  return {start(){},seconds:()=>window.__t,state:'recording',async stop(){window.__stops++;return new Promise(()=>{});},cancel(){}};};
  window.VZ.change(d=>{d.settings||={};d.settings.voiceCheck={voiceType:'alto',refNote:60,highNote:69,tones:false};},{silent:true});window.VZ.voiceCheck.open();});
 await page.getByRole('button',{name:'30초 체크 시작'}).click();
 const stage=page.locator('.vc-recording .vc-stage'),goal=stage.locator('[data-vc-goal]'),label=stage.locator('[data-vc-level-label]'),row=stage.locator('[data-vc-level-row]');
 const at=async(t,level)=>page.evaluate(([t,level])=>{window.__t=t;window.__level(level);},[t,level]);
 const before=await page.evaluate(()=>window.VZ.db.practices.length);
 // 지속음 (1.5–7.5초): the target note on its own line, the big number with 초 남음, the bar named with a mic icon.
 await at(3,.3);
 await expect(stage.locator('[data-vc-part]')).toHaveText('기준음에서 편안하게 “아—”');
 await expect(goal).toBeVisible();await expect(goal).toHaveText('목표 C4');
 await expect(stage.locator('[data-vc-count]')).toHaveText('5');await expect(stage.locator('.vc-left small')).toHaveText('초 남음');
 await expect(row.locator('.ph-microphone')).toHaveCount(1);await expect(label).toHaveText('소리 크기');
 // Almost silent while singing is expected: not at once, then after about 1.5 s the hint.
 await at(3.5,.01);
 await page.waitForTimeout(700);await expect(label).toHaveText('소리 크기');
 await expect(label).toHaveText('휴대폰을 조금 더 가까이',{timeout:3000});await expect(row).toHaveAttribute('data-quiet','');
 // Heard again: back to 소리 크기.
 await at(4,.3);await expect(label).toHaveText('소리 크기');await expect(row).not.toHaveAttribute('data-quiet','');
 // A cue (listening, nothing to sing): silence is no reason for the hint; no 목표 line.
 await at(8,.01);await expect(stage.locator('[data-vc-part]')).toContainText('다음:');await expect(goal).toBeHidden();
 await page.waitForTimeout(2200);await expect(label).toHaveText('소리 크기');
 // 음계: no 목표 line (its start note is said above); 고음: 목표 A4.
 await at(10,.3);await expect(stage.locator('[data-vc-scale]')).toBeVisible();await expect(goal).toBeHidden();
 await at(22,.3);await expect(goal).toHaveText('목표 A4');await expect(stage.locator('[data-vc-target]')).toHaveText('힘들면 바로 멈춰도 괜찮아요');
 await expect(stage.locator('[data-vc-count]')).toHaveText('7');
 for(const width of [320,390,430]){
  await page.setViewportSize({width,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  const box=await stage.boundingBox();expect(box.x+box.width).toBeLessThanOrEqual(width);
 }
 // The recording is untouched: still running (not stopped early), nothing stored while it runs.
 expect(await page.evaluate(()=>window.__stops)).toBe(0);
 expect(await page.evaluate(()=>window.VZ.db.practices.length)).toBe(before);
 await expect(page.locator('.vc-recording')).toBeVisible();
 expect(page.__errors||[]).toEqual([]);
});

// 다시 하기 (2026-12-19): a take that did not come out right says so and puts 다시 하기 first, on the result and on the
// check's page; 다시 하기 starts a new take here; every take stays saved (nothing removed).
async function againTake(page,rating=3){
 await expect(page.getByRole('heading',{name:'같은 루틴으로 목 상태를 기록해요'})).toBeVisible();
 await page.getByRole('button',{name:'30초 체크 시작'}).click();
 await expect(page.getByRole('heading',{name:'지금 목 상태는 어때요?'})).toBeVisible({timeout:15000});
 await page.locator('[data-vc-rate="'+rating+'"]').click();
 await page.getByRole('button',{name:'결과 보기'}).click();
 await expect(page.locator('.vc-done .vc-result')).toBeVisible({timeout:30000});
}
test('다시 하기: a take that did not come out right says so, 다시 하기 starts a new take, and every take is kept',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:320,height:720});
 await boot(page);
 await fakeMic(page,SILENT);
 await page.evaluate(()=>window.VZ.nav('#/voice-check/run'));
 await runCheck(page,{rating:3,tag:''});
 const done=page.locator('.vc-done'),redo=done.locator('[data-vc-redo]');
 await expect(done.locator('.vc-actions > button').first()).toHaveAttribute('data-vc-redo','');
 await expect(redo).toHaveClass(/vc-primary/);await expect(redo).toHaveText('다시 하기');
 await expect(done.locator('.vc-redo-note')).toHaveText('이번 녹음이 제대로 안 된 것 같아요. 다시 하면 새로 저장되고, 이번 기록도 그대로 남아요.');
 await expect(done.locator('[data-vc-history]')).toHaveClass(/vc-secondary/);
 expect((await redo.boundingBox()).height).toBeGreaterThanOrEqual(44);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
 await page.screenshot({path:test.info().outputPath('redo-bad.png'),fullPage:true});
 // 다시 하기 → the start of the check, the setup kept.
 await redo.click();
 await expect(page).toHaveURL(/#\/voice-check\/run$/);
 await expect(page.getByRole('button',{name:'30초 체크 시작'})).toBeEnabled();
 await againTake(page);
 await expect(page.locator('.vc-done [data-vc-redo]')).toHaveClass(/vc-primary/);
 // 오늘: the line says today's check did not come out right and leads to the check's page.
 await page.evaluate(()=>window.VZ.nav('#/home'));
 const line=page.locator('.vz-student-home [data-home-practice] [data-vc-again]');
 await expect(line).toContainText('보이스 체크 · 제대로 안 됐어요');await expect(line).toHaveAttribute('data-tone','warn');
 await line.scrollIntoViewIfNeeded();
 await page.screenshot({path:test.info().outputPath('home-line.png')});
 await line.click();
 // The check's page: today's latest did not come out right → 다시 하기 · 30초 first.
 await expect(page).toHaveURL(/#\/voice-check$/);
 const start=page.locator('[data-vc-start]');
 await expect(start).toHaveText('다시 하기 · 30초');await expect(start).toHaveClass(/vc-primary/);
 await expect(page.locator('.vc-page .vc-redo-note')).toContainText('앞의 기록도 그대로 남아요');
 await fakeMic(page,WAV);
 await start.click();
 await expect(page).toHaveURL(/#\/voice-check\/run$/);
 await againTake(page,4);
 // A good take: 다시 하기 is the last, quiet button.
 await expect(done.locator('.vc-actions > button').last()).toHaveAttribute('data-vc-redo','');
 await expect(redo).toHaveClass(/vc-secondary/);
 await expect(done.locator('.vc-redo-note')).toHaveText('제대로 안 됐으면 다시 해도 돼요. 이번 기록도 그대로 남아요.');
 await expect(done.locator('[data-vc-history]')).toHaveClass(/vc-primary/);
 await page.screenshot({path:test.info().outputPath('redo-good.png'),fullPage:true});
 const kept=await page.evaluate(async()=>{
  const rows=window.VZ.db.practices.filter(p=>p.voiceCheck),ids=rows.map(p=>p.voiceCheck.mediaId),media=await window.vzipReadMedia();
  return {n:rows.length,distinct:new Set(ids).size,stored:ids.filter(id=>media.some(m=>m.id===id)).length,reliable:rows.map(p=>p.voiceCheck.metrics?.reliable??null),ratings:rows.map(p=>p.voiceCheck.selfRating)};
 });
 expect(kept).toMatchObject({n:3,distinct:3,stored:3,ratings:[3,3,4]});
 expect(kept.reliable[2]).toBe(true);expect(kept.reliable.slice(0,2)).not.toContain(true);
 await page.evaluate(()=>window.VZ.nav('#/voice-check'));
 await expect(start).toHaveText('한 번 더 체크하기');await expect(start).toHaveClass(/vc-secondary/);
 await expect(page.locator('.vc-page .vc-redo-note')).toHaveCount(0);
 // WebKit (ui workflow, 2026-12-19) reported the test media server's /v1/me request "due to access control checks" on this
 // longer run (three saves), as tests/media-publication.spec.cjs and tests/lesson-tab.spec.cjs note; only that is set aside.
 const fake=/r2\.vocalzip\.test\/.* due to access control checks/;
 expect((page.__errors||[]).filter(m=>!(test.info().project.name.startsWith('webkit')&&fake.test(m)))).toEqual([]);
});
