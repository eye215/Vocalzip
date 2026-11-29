const {test,expect}=require('@playwright/test'),fs=require('node:fs');
require('./legacy-session-mode.cjs')(test);
const {boot,wav}=require('./helpers/r2-fixture.cjs');
async function go(page){await boot(page);await page.evaluate(()=>VZ.nav('#/precision-report'));await expect(page.locator('[data-precision-report]')).toContainText('원본을 보존');}
const combined=fs.existsSync(require('node:path').join(__dirname,'../app/precision-acoustics.js'));
test('a four-minute recording analyzes only the explicitly chosen interval through the real decoder and engines',async({page})=>{
 test.setTimeout(90000);await go(page);
 const audio=wav(248,8000).toString('base64');
 const out=await page.evaluate(async audio=>{
  const source=Uint8Array.from(atob(audio),c=>c.charCodeAt(0)),url=URL.createObjectURL(new Blob([source],{type:'audio/wav'}));
  const before=JSON.stringify(VZ.db);VZ.media.srcNow=()=>({url,revoke:false});VZ.media.src=async()=>({url,revoke:false});
  const result=await VZ.precisionAnalyze({id:'synthetic-four-minutes',durationSeconds:248,recordedDate:'2026-11-01'},{start:120,end:122,context:{source:'clean',task:'sustain'}});
  URL.revokeObjectURL(url);return {scope:result.scope,frames:result.frames.length,first:result.frames[0].t,last:result.frames.at(-1).t,before,after:JSON.stringify(VZ.db)};
 },audio);
 expect(out.scope.start).toBe(120);expect(out.scope.end).toBe(122);expect(out.frames).toBeLessThan(100);expect(out.first).toBeGreaterThanOrEqual(120);expect(out.last).toBeLessThan(122);expect(out.after).toBe(out.before);expect(page.__errors).toEqual([]);
});
test('precision navigation stays in the analysis hub and lab, outside the saved report archive',async({page})=>{
 await boot(page);
 await page.evaluate(()=>{VZ.db.comparisonReports=[{id:'fixture-saved-report',kind:'vocal-lab',songId:'s1',song:'가짜 곡',mediaIds:['fixture-take'],created:Date.now()}];VZ.nav('#/lab-reports');});
 await expect(page.locator('.vl-reports .vl-report')).toHaveCount(1);
 await expect(page.locator('[data-precision-lab-entry]')).toHaveCount(0);
 await page.evaluate(()=>VZ.nav('#/vocal-lab/s1'));
 await expect(page.locator('[data-lab] [data-precision-lab-entry]')).toHaveCount(1);
 // 곡 하나 (성장 개편 phase 3): the link is a row of 깊이 보기 (folded until opened).
 // No analysed take here: the empty screen's 깊이 보기 row opens 녹음별 with the fold open.
 await page.locator('[data-sa-deep]').click();
 await page.locator('[data-precision-lab-entry]').click();await expect(page.locator('[data-precision-report]')).toBeVisible();
 await page.evaluate(()=>VZ.nav('#/vocal-analysis'));
 const link=page.locator('[data-precision-report-entry]');await expect(link).toHaveCount(1);await expect(link).toHaveAttribute('href','#/precision-report');
 expect(await link.evaluate(el=>!!el.parentElement.querySelector('[data-hub-reports]'))).toBe(true);
 expect(page.__errors).toEqual([]);
});
test('empty report and independent module failure never invent results or change existing data',async({page})=>{
 await go(page);const before=await page.evaluate(()=>JSON.stringify(VZ.db));await expect(page.locator('[data-pr-result]')).toContainText('아직 측정 없음');
 await expect(page.locator('[data-pr-tab]')).toHaveCount(0);expect(await page.evaluate(()=>JSON.stringify(VZ.db))).toBe(before);expect(page.__errors).toEqual([]);
});
test('account partition, append-only results, charts and null gaps work at 320/375, unsafe AI response is refused',async({page},info)=>{
 await go(page);const before=await page.evaluate(()=>JSON.stringify(VZ.db));
 await page.evaluate(async()=>{
  const owner=window.vzipCloudUserId(),result={engineVersion:'pa-1.0.0',analyzedAt:'2026-11-01T12:00:00Z',recordedDate:'2026-11-01',source:{id:'synthetic',revision:'synthetic-r1',sampleRate:16000},context:{owner,source:'clean',task:'sustain',vowel:'a',environment:'fixture-mic',loudness:'normal'},parameters:{hopSeconds:.05},scope:{start:0,end:5},metrics:{f0:{value:220,unit:'Hz',confidence:'medium'},rms:{value:-20,unit:'dBFS',confidence:'medium'},hnr:{value:20,unit:'dB',confidence:'medium'},cpp:{value:null,unit:'log-amplitude cepstral units',confidence:'withheld'}},quality:{state:'high'},algorithms:{hnr:'fixture'},limitations:['synthetic-only'],frames:Array.from({length:20},(_,i)=>({t:i*.05,f0:220,rms:i===10?null:-20+i*.1,hnr:20+i*.1,tilt:-8+i*.1,spectralSlice:[1,2,3,4]})),resonance:{f1f2:[{f1:600,f2:1200,vowel:'a'}],rows:[],zones:[]},transitions:{candidates:[]}};
  await VzipPrecisionStore.append({id:'fixture-report',owner,key:'synthetic-key',result});
  await VzipPrecisionStore.append({id:'other-owner',owner:'unrelated',key:'other',result});
  window.__partitionCount=(await VzipPrecisionStore.list(owner)).length;
 });
 await page.reload();await expect(page.locator('[data-pr-result]')).toHaveValue('fixture-report');expect(await page.evaluate(()=>window.__partitionCount)).toBeUndefined();
 expect(await page.evaluate(async()=> (await VzipPrecisionStore.list(vzipCloudUserId())).length)).toBe(1);
 for(const [width,height] of [[320,640],[375,812]]){
  await page.setViewportSize({width,height});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
  for(const tab of ['resonance','stability','comparison']){await page.locator('[data-pr-tab='+tab+']').click();await expect(page.locator('[data-precision-report]')).toContainText('측정');}
  await page.locator('[data-pr-tab=resonance]').click();await expect(page.locator('svg')).not.toHaveCount(0);
  await page.screenshot({path:info.outputPath('precision-report-'+width+'.png'),fullPage:true});
 }
 await page.evaluate(()=>{window.VZIP_PRECISION_COACH_ENABLED=true;window.vzipCloudAccessToken=async()=> 'fixture-token';});
 await page.route('**/functions/v1/vzip-precision-coach',route=>route.fulfill({contentType:'application/json',body:JSON.stringify({sections:[{section:'overview',text:'성대 접촉률 90%',evidence:['hnr']}]})}));
 const sheet=page.locator('.sheet');
 await page.locator('[data-pr-ai]').click();await expect(sheet).toContainText('측정 수치로 AI 해석 받기');await expect(sheet).toContainText('음원·파일명은 보내지 않아요');await sheet.locator('[data-ok]').click();
 await expect(page.locator('[data-pr-ai-status]')).toContainText('unsafe AI claim');await expect(page.locator('[data-pr-ai-output]')).toBeEmpty();
 expect(await page.evaluate(()=>JSON.stringify(VZ.db))).toBe(before);expect(page.__errors).toEqual([]);
});
test('manual interval links remain visible with an existing report and never substitute a missing recording',async({page})=>{
 await go(page);
 await page.evaluate(async()=>{
  const owner=vzipCloudUserId(),result={engineVersion:'pa-1.0.0',recordedDate:'2026-11-01',source:{id:'synthetic',revision:'r1'},context:{owner,task:'song'},metrics:{},limitations:[],frames:[],scope:{start:0,end:2}};
  await VzipPrecisionStore.append({id:'existing',owner,key:'existing',result});
  VZ.nav('#/precision-report?media=missing-recording&start=120&end=122');
 });
 const form=page.locator('[data-pr-analyze]');await expect(form).toBeVisible();
 await expect(form.locator('[name=media]')).toHaveValue('');await expect(form.locator('[name=media]')).toContainText('녹음을 다시 골라 주세요');
 await expect(form.locator('[name=start]')).toHaveValue('120');await expect(form.locator('[name=end]')).toHaveValue('122');
 expect(await form.locator('[name=clean]').isChecked()).toBe(false);
 await form.locator('[name=start]').fill('121');await page.locator('[data-pr-tab=stability]').click();
 await expect(page.locator('[data-pr-analyze] [name=start]')).toHaveValue('121');
 expect(page.__errors).toEqual([]);
});

test('combined: real synthetic PCM -> legacy F0 -> spectral/LPC/change modules -> archive, cache and cancellation',async({page})=>{
 test.skip(!combined,'PR1–3 dependencies are tested together in the integration worktree');
 await go(page);const audio=wav(3,16000).toString('base64');
 const result=await page.evaluate(async audio=>{
  const bytes=Uint8Array.from(atob(audio),c=>c.charCodeAt(0)),url=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'})),item={id:'synthetic-integration',created:Date.now(),durationSeconds:3,recordedDate:'2026-11-01',songId:''},before=JSON.stringify(VZ.db);
  VZ.media.src=async()=>({url,revoke:false});
  const context={source:'clean',task:'sustain',vowel:'a',environment:'fixture',loudness:'normal'};
  const a=await VZ.precisionAnalyze(item,{context}),b=await VZ.precisionAnalyze(item,{context});
  const controller=new AbortController();controller.abort();let aborted=false;try{await VZ.precisionAnalyze(item,{context,signal:controller.signal});}catch(e){aborted=e.name==='AbortError';}
  const during=new AbortController(),pending=VZ.precisionAnalyze(item,{context,force:true,signal:during.signal});setTimeout(()=>during.abort(),1);let midAbort=false;try{await pending;}catch(e){midAbort=e.name==='AbortError';}
  const segment=await VZ.precisionAnalyze(item,{context,start:1,end:2.5});
  URL.revokeObjectURL(url);return {a,b,aborted,midAbort,segment,before,after:JSON.stringify(VZ.db),stored:(await VzipPrecisionStore.list(vzipCloudUserId())).length};
 },audio);
 expect(result.a.metrics.f0.value).toBeGreaterThan(100);expect(result.a.legacy.version).toBe(2);expect(result.a.resonance.version).toBe('pr-1.0.0');expect(result.a.transitions.version).toBe('pt-1.0.0');
 expect(result.b.fromCache).toBe(true);expect(result.stored).toBe(2);expect(result.aborted).toBe(true);expect(result.midAbort).toBe(true);expect(result.segment.frames[0].t).toBeGreaterThanOrEqual(1);expect(result.after).toBe(result.before);expect(page.__errors).toEqual([]);
});
test('independent: absent engine dependencies fail without saving or modifying original records',async({page})=>{
 test.skip(combined,'The integration worktree has the actual engines');await go(page);const audio=wav(2,16000).toString('base64');
 const result=await page.evaluate(async audio=>{const before=JSON.stringify(VZ.db),url=URL.createObjectURL(new Blob([Uint8Array.from(atob(audio),c=>c.charCodeAt(0))],{type:'audio/wav'}));VZ.media.src=async()=>({url});let failed=false;try{await VZ.precisionAnalyze({id:'missing-engine',durationSeconds:2,recordedDate:'2026-11-01'});}catch{failed=true;}URL.revokeObjectURL(url);return {before,after:JSON.stringify(VZ.db),failed,count:(await VzipPrecisionStore.list(vzipCloudUserId())).length};},audio);
 expect(result.failed).toBe(true);expect(result.count).toBe(0);expect(result.after).toBe(result.before);expect(page.__errors).toEqual([]);
});
// 성장 sub-screen design (2026-11-29): white cards, Phosphor carets instead of ▶/▼, #F2EFF7 inputs, one gradient primary,
// a short intro with the rest under 자세히, an empty-state card; no sideways scroll at phone widths.
test('new design: carets, short intro with 자세히, one gradient primary, empty-state card, no overflow at 320/390/430',async({page})=>{
 await go(page);const before=await page.evaluate(()=>JSON.stringify(VZ.db));const host=page.locator('[data-precision-report]');
 await expect(host).toContainText('생리학적 상태나 질환을 판정하지 않아요');
 const more=host.locator('.pr-more');await expect(more).not.toHaveAttribute('open','');await more.locator('summary').click();await expect(more).toContainText('이 계정의 이 기기에 보관해요');
 // Every fold's summary carries a Phosphor caret and hides the browser's triangle.
 for(const s of await host.locator('details>summary').all()){await expect(s.locator('i.ph-caret-down')).toHaveCount(1);expect(await s.evaluate(el=>getComputedStyle(el).display)).not.toBe('list-item');}
 expect(await host.evaluate(el=>/[▼▾⌄✦▶]/.test(el.innerText))).toBe(false);
 // Selects: appearance none, the caret drawn by an icon, the new input fill.
 const media=host.locator('[name=media]');expect(await media.evaluate(el=>[getComputedStyle(el).appearance,getComputedStyle(el).backgroundColor])).toEqual(['none','rgb(242, 239, 247)']);
 await expect(host.locator('.pr-select i.ph-caret-down')).toHaveCount(4);
 // One gradient primary (이 구간 분석); the other buttons are #EFE8FC.
 const grads=await host.locator('.btn').evaluateAll(els=>els.filter(el=>el.offsetParent&&getComputedStyle(el).backgroundImage.includes('gradient')).map(el=>el.textContent.trim()));expect(grads).toEqual(['이 구간 분석']);
 // Nothing kept: an empty-state card with the one action.
 const empty=host.locator('[data-pr-empty]');await expect(empty).toContainText('아직 보관된 측정이 없어요');await expect(empty.locator('i.ph')).toHaveCount(1);
 await expect(host.locator('a[href="#/precision-measurement"]')).toBeVisible();
 expect(await host.locator('.pr-card').first().evaluate(el=>[getComputedStyle(el).borderTopLeftRadius,getComputedStyle(el).backgroundColor])).toEqual(['22px','rgb(255, 255, 255)']);
 for(const width of [320,390,430]){await page.setViewportSize({width,height:800});expect(await page.evaluate(()=>document.documentElement.scrollWidth),'width '+width).toBeLessThanOrEqual(width);}
 expect(await page.evaluate(()=>JSON.stringify(VZ.db))).toBe(before);expect(page.__errors).toEqual([]);
});
test('new design with a kept result: pill tabs without a track, tiles, 44px targets',async({page})=>{
 await go(page);
 await page.evaluate(async()=>{const owner=vzipCloudUserId(),result={engineVersion:'pa-1.0.0',recordedDate:'2026-11-01',source:{id:'synthetic',revision:'r1'},context:{owner,task:'sustain'},metrics:{f0:{value:220,unit:'Hz',confidence:'medium'}},limitations:[],frames:[],scope:{start:0,end:2}};await VzipPrecisionStore.append({id:'kept',owner,key:'kept',result});});
 await page.reload();await expect(page.locator('[data-pr-result]')).toHaveValue('kept');
 const tabs=page.locator('.pr-tabs');expect(await tabs.evaluate(el=>[getComputedStyle(el).backgroundColor,getComputedStyle(el).borderTopWidth])).toEqual(['rgba(0, 0, 0, 0)','0px']);
 const on=tabs.locator('[aria-selected=true]'),off=tabs.locator('[aria-selected=false]').first();
 expect(await on.evaluate(el=>[getComputedStyle(el).backgroundColor,getComputedStyle(el).color])).toEqual(['rgb(239, 232, 252)','rgb(91, 31, 194)']);
 expect(await off.evaluate(el=>getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
 for(const b of await tabs.locator('button').all())expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
 await expect(page.locator('[data-pr-empty]')).toHaveCount(0);
 for(const width of [320,390,430]){await page.setViewportSize({width,height:800});expect(await page.evaluate(()=>document.documentElement.scrollWidth),'width '+width).toBeLessThanOrEqual(width);}
 expect(page.__errors).toEqual([]);
});
