/* 마디와 MR 자동으로 맞추기 (app/score-sync.js → app/score-autosync-worker.js → app/score-autosync-model.js): the
 * [자동으로 맞추기] button of the 맞추기 sheet. The PDF, its conversion (an invented melody + piano score with the printed
 * layout, 12 measures on two pages) and the MRs (WAVs rendered from those notes, or from another invented song) are
 * written here; nothing real. The MR is really decoded and heard in the browser's Worker; the clock is fixed.
 * Checks: when the button shows, that the result fills 확인 without writing anything, that 저장 writes one mrSync entry in
 * the existing format (other MRs' syncs kept), and that a different song says so plainly and saves nothing. */
const {test,expect}=require('@playwright/test');
require('./legacy-session-mode.cjs')(test);
const {boot,fakeR2,R2,KEY:STORE}=require('./helpers/r2-fixture.cjs');
const F=require('./helpers/autosync-fixture.cjs');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const PDFROOT=process.env.VZ_PDFJS_ROOT||'/tmp/vzip-score-pdfjs/node_modules/pdfjs-dist';
const PW=300,PH=400,UNIT=.4,STAFF=16;
const SYSTEMS=[
 {page:1,y:80,x0:30,x1:270,measures:[1,2,3,4]},
 {page:1,y:200,x0:30,x1:270,measures:[5,6,7,8]},
 {page:2,y:100,x0:30,x1:270,measures:[9,10,11,12]}
];
function pdf(){
 const stream=text=>'<< /Length '+Buffer.byteLength(text)+' >>\nstream\n'+text+'\nendstream';
 const content=n=>'BT /F1 10 Tf 20 380 Td (VOCAL.zip Score '+n+') Tj ET\n0 0 0 RG 1 w\n'+SYSTEMS.filter(s=>s.page===n).map(s=>[0,1,2,3,4].map(l=>s.x0+' '+(PH-s.y-l*4)+' m '+s.x1+' '+(PH-s.y-l*4)+' l S').join('\n')).join('\n');
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>'];
 for(let n=1;n<=2;n++)objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+PW+' '+PH+'] /Resources << /Font << /F1 7 0 R >> >> /Contents '+(2+n*2)+' 0 R >>',stream(content(n)));
 objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
 let out='%PDF-1.4\n';const offsets=[0];
 objects.forEach((o,i)=>{offsets.push(Buffer.byteLength(out));out+=(i+1)+' 0 obj\n'+o+'\nendobj\n';});
 const offset=Buffer.byteLength(out);out+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+offset+'\n%%EOF';
 return Buffer.from(out);
}
/** The invented song's MusicXML (from the fixture) with the printed layout an Audiveris conversion carries. */
function conversion(song){
 let text=F.xml(song,{bpm:96});
 let last=null;
 for(const s of SYSTEMS)s.measures.forEach((no,i)=>{
  const first=!last||last.page!==s.page,gap=first?'<top-system-distance>'+s.y/UNIT+'</top-system-distance>':'<system-distance>'+(s.y-last.y-STAFF)/UNIT+'</system-distance>';
  const print=i?'':'<print'+(!last?'':first?' new-page="yes"':' new-system="yes"')+'><system-layout><system-margins><left-margin>'+s.x0/UNIT+'</left-margin><right-margin>'+(PW-s.x1)/UNIT+'</right-margin></system-margins>'+gap+'</system-layout></print>';
  if(i===s.measures.length-1)last=s;
  // Only the voice part carries widths (the piano part is not drawn on this PDF).
  text=text.replace('<part id="P1">','<part id="P1">').replace(new RegExp('(<part id="P1">[\\s\\S]*?)<measure number="'+no+'">'),'$1<measure number="'+no+'" width="250">'+print);
 });
 return text.replace('<score-partwise version="4.0">','<score-partwise version="4.0"><identification><encoding><software>Audiveris 5.11.0</software></encoding><miscellaneous><miscellaneous-field name="source-sheet-1">1</miscellaneous-field><miscellaneous-field name="source-sheet-2">1</miscellaneous-field></miscellaneous></identification>'+
  '<defaults><page-layout><page-height>'+(PH/UNIT+160)+'</page-height><page-width>'+(PW/UNIT+160)+'</page-width><page-margins type="both"><left-margin>80</left-margin><right-margin>80</right-margin><top-margin>80</top-margin><bottom-margin>80</bottom-margin></page-margins></page-layout></defaults>');
}
function mxl(score){
 const table=Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
 const crc32=b=>{let c=0xffffffff;for(const x of b)c=table[(c^x)&0xff]^(c>>>8);return (c^0xffffffff)>>>0;};
 const container='<?xml version="1.0" encoding="UTF-8"?><container><rootfiles><rootfile full-path="score.xml" media-type="application/vnd.recordare.musicxml+xml"/></rootfiles></container>';
 const files=[['META-INF/container.xml',container],['score.xml',score]].map(([name,text])=>({name:Buffer.from(name),data:Buffer.from(text)}));
 const local=[],central=[];let offset=0;
 for(const f of files){
  const crc=crc32(f.data),head=Buffer.alloc(30),dir=Buffer.alloc(46);
  head.writeUInt32LE(0x04034b50,0);head.writeUInt16LE(20,4);head.writeUInt32LE(crc,14);head.writeUInt32LE(f.data.length,18);head.writeUInt32LE(f.data.length,22);head.writeUInt16LE(f.name.length,26);
  dir.writeUInt32LE(0x02014b50,0);dir.writeUInt16LE(20,4);dir.writeUInt16LE(20,6);dir.writeUInt32LE(crc,16);dir.writeUInt32LE(f.data.length,20);dir.writeUInt32LE(f.data.length,24);dir.writeUInt16LE(f.name.length,28);dir.writeUInt32LE(offset,42);
  local.push(head,f.name,f.data);central.push(dir,f.name);offset+=30+f.name.length+f.data.length;
 }
 const dirBytes=Buffer.concat(central),end=Buffer.alloc(22);
 end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(files.length,8);end.writeUInt16LE(files.length,10);end.writeUInt32LE(dirBytes.length,12);end.writeUInt32LE(offset,16);
 return Buffer.concat([...local,dirBytes,end]);
}
const OWNER='ui-test-user',SCORE='score-auto',PDFKEY='u/'+OWNER+'/'+SCORE+'/original.pdf',MXL='u/'+OWNER+'/'+SCORE+'/omr.mxl',BOXES='vzip_score_measures_v1:'+OWNER;
const mrKey=id=>'u/'+OWNER+'/'+id+'/original.wav';
const SONG=F.song({measures:12,seed:21}),OTHER=F.song({measures:12,seed:77});
const XML=conversion(SONG);
/** The MRs: the song with a 2 s count-in, 10% slower than written; another invented song. */
const IN=F.inputs(XML),MR=F.render(IN.timeline,{intro:2,warp:t=>t*1.1,tail:2});
const MR_BYTES=F.wav(MR.samples,MR.rate),OTHER_BYTES=(()=>{const o=F.render(F.inputs(F.xml(OTHER)).timeline,{intro:2,warp:t=>t*1.1,tail:2});return F.wav(o.samples,o.rate);})();
const FILE={id:'mr-1',kind:'file',title:'연습 MR',fileName:'mr.wav',type:'audio/wav',r2Key:mrKey('mr-1'),created:1};
const WRONG={id:'mr-2',kind:'file',title:'다른 곡 MR',fileName:'other.wav',type:'audio/wav',r2Key:mrKey('mr-2'),created:2};
const TUBE={id:'mr-tube',kind:'youtube',title:'유튜브 반주',videoId:'abcdefghijk',url:'https://www.youtube.com/watch?v=abcdefghijk',created:3};
const NOW=new Date('2026-12-07T10:00:00+09:00');

async function setup(page,{tracks=[FILE],converted=true,sync=null,rows=[],slow=0,bytes={'mr-1':MR_BYTES,'mr-2':OTHER_BYTES}}={}){
 await page.clock.setFixedTime(NOW);
 const r2=await fakeR2(page),file=pdf();r2.store.set(PDFKEY,{bytes:file,type:'application/pdf',etag:'"pdf"'});
 for(const t of tracks)if(t.kind==='file')r2.store.set(t.r2Key,{bytes:bytes[t.id],type:'audio/wav',etag:'"'+t.id+'"'});
 await page.route(R2+'/v1/media/u/'+OWNER+'/mr-*/**',route=>{
  const req=route.request(),o=r2.store.get(decodeURIComponent(new URL(req.url()).pathname.slice(10)));
  if(req.method()!=='GET'||!o)return route.fallback();
  const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers().range||''),head={'access-control-allow-origin':'*','accept-ranges':'bytes',etag:o.etag};
  // The whole file (what 자동으로 맞추기 reads) can be made to arrive late, so 그만하기 is pressed while it runs.
  if(!range)return new Promise(r=>setTimeout(r,slow)).then(()=>route.fulfill({status:200,contentType:o.type,headers:head,body:o.bytes})).catch(()=>{});
  const from=Number(range[1]),to=Math.min(o.bytes.length-1,range[2]?Number(range[2]):o.bytes.length-1);
  return route.fulfill({status:206,contentType:o.type,headers:{...head,'content-range':'bytes '+from+'-'+to+'/'+o.bytes.length},body:o.bytes.subarray(from,to+1)});
 });
 const m=mxl(XML);r2.store.set(MXL,{bytes:m,type:'application/vnd.recordare.musicxml',etag:'"mxl"'});
 const job=converted?{id:'1'.repeat(24),scoreId:SCORE,status:'done',created:1,finished:2,error:null,resultKey:MXL,resultSize:m.length,movements:1}:null;
 await page.route(R2+'/v1/omr**',route=>route.fulfill({json:{job},headers:{'access-control-allow-origin':'*'}}));
 await page.context().route('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/**',route=>{
  const suffix=new URL(route.request().url()).pathname.split('pdfjs-dist@4.10.38/')[1],f=path.join(PDFROOT,suffix);
  if(!suffix||suffix.includes('..')||!fs.existsSync(f))return route.abort();
  return route.fulfill({path:f,contentType:f.endsWith('.mjs')?'text/javascript':'application/octet-stream',headers:{'access-control-allow-origin':'*'}});
 });
 await page.addInitScript(()=>{window.__players=[];const wait=setInterval(()=>{const M=window.VZ?.media;if(!M?.player||M.player.__kept)return;const make=M.player;M.player=(...a)=>{const p=make(...a);window.__players.push(p);return p;};M.player.__kept=true;clearInterval(wait);},5);});
 await boot(page);
 const hash=crypto.createHash('sha256').update(file).digest('hex');
 // Handwriting on the score (a highlighter line over measure 6), so 표시한 마디 has a row.
 const records=rows.map((r,i)=>({version:1,id:'row-'+i,ownerId:OWNER,songId:'s1',scoreId:SCORE,r2Key:PDFKEY,pdfHash:hash,color:'#7a32f5',createdAt:1700000000000+i,...r}));
 await page.evaluate(([key,size,tracks,sync,records])=>window.VZ.change(d=>{
  d.songs[0].scores=[{id:'score-auto',songId:'s1',title:'연습 악보',r2Key:key,size,uploadedAt:1700000000000,...(sync?{mrSync:sync}:{})}];
  d.songs[0].mrTracks=tracks;d.scoreAnnotations=records;
 }),[PDFKEY,file.length,tracks,sync,records]);
 return {r2,hash};
}
async function open(page,{converted=true}={}){
 await page.goto('/#/song/s1');await page.getByRole('tab',{name:'악보',exact:true}).click();
 await page.getByRole('button',{name:'연습 악보 열기',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'악보 개인 필기'});
 await expect(dialog.locator('[data-ink-box]')).toBeVisible({timeout:20000});
 await expect(dialog.locator('[data-ink-save-state]')).toContainText('필기 준비됨',{timeout:20000});
 if(converted)await expect(dialog.locator('[data-ink-measure-sync]')).toHaveCount(1,{timeout:15000});
 return dialog;
}
const more=async dialog=>{if(await dialog.getAttribute('data-ink-more-open')!=='true')await dialog.locator('[data-ink-more]').click();};
const syncSheet=page=>page.getByRole('dialog',{name:'마디와 MR 맞추기'});
async function openSync(page,dialog){await more(dialog);await dialog.locator('[data-ink-measure-sync]').click();const sheet=syncSheet(page);await expect(sheet.locator('[data-sync-page]')).toBeVisible({timeout:15000});await expect(sheet.locator('.score-sync-box').first()).toBeVisible();return sheet;}
const stored=page=>page.evaluate(k=>localStorage.getItem(k),STORE);
const songRecord=page=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).songs[0],STORE);
test.afterEach(async({page})=>expect(page.__errors||[]).toEqual([]));

test('the button shows with a converted score and an MR file; not without a conversion',async({page})=>{
 await setup(page,{tracks:[FILE,TUBE],rows:[{page:1,tool:'highlighter',width:.024,points:[[100/PW,208/PH,.5],[200/PW,208/PH,.5]]}]});const dialog=await open(page);
 const sheet=await openSync(page,dialog);
 await expect(sheet.locator('[data-sync-auto]')).toBeVisible();
 await expect(sheet.locator('[data-sync-auto]')).toContainText('자동으로 맞추기');
 await expect(sheet.locator('[data-sync-auto]')).toContainText('이 기기 안에서만');
 // The places that say matching is needed point to it.
 await sheet.getByRole('button',{name:'취소'}).click();await expect(sheet).toHaveCount(0);
 await more(dialog);await dialog.locator('[data-ink-measure-list]').click();
 await expect(page.getByRole('dialog',{name:'표시한 마디'}).locator('[data-sync-auto-hint]')).toHaveText('‘맞추기’에서 자동으로 맞출 수도 있어요.');
});
test('no button without a converted score (the 맞추기 menu needs the conversion)',async({page})=>{
 await setup(page,{converted:false});const dialog=await open(page,{converted:false});
 await more(dialog);await expect(dialog.locator('[data-ink-measure-sync]')).toHaveCount(0);
 const ok=await page.evaluate(()=>!!window.VzipScoreAutoSync&&typeof window.VzipScoreAutoSync.run==='function');expect(ok).toBe(true);
});
test('자동으로 맞추기 fills 확인 (nothing written), 저장 writes one mrSync entry, other syncs kept',async({page,browserName})=>{
 test.skip(browserName==='webkit','decodes and plays the MR in Chromium');
 test.setTimeout(90000);
 // A saved sync for another MR file of the song that must survive.
 const OLD={id:'mr-old',kind:'file',title:'옛 MR',fileName:'old.wav',type:'audio/wav',r2Key:mrKey('mr-old'),created:0};
 const oldEntry={v:1,n:12,d:3300,a:[-1,100,250,250],at:1690000000000};
 await setup(page,{tracks:[FILE,OLD],sync:{'mr-old':oldEntry},bytes:{'mr-1':MR_BYTES,'mr-old':MR_BYTES}});
 const dialog=await open(page);const sheet=await openSync(page,dialog);
 const before=await stored(page);
 await sheet.locator('[data-sync-auto]').click();
 await expect(sheet.locator('[data-sync-auto-run]')).toBeVisible();
 await expect(sheet.locator('[data-sync-auto-stage]')).toContainText(/MR (불러오는|듣는) 중…/);
 await expect(sheet.locator('[data-sync-auto-cancel]')).toHaveText('그만하기');
 await expect(sheet.locator('[data-sync-auto-done]')).toBeVisible({timeout:60000});
 await expect(sheet.locator('[data-sync-mode=check]')).toHaveAttribute('aria-pressed','true');
 await expect(sheet.locator('[data-sync-count]')).toHaveText('찍은 곳 '+IN.order.length);
 await sheet.locator('[data-sync-auto-done] [data-sync-auto-detail] summary').click();
 await expect(sheet.locator('[data-sync-auto-done] [data-sync-auto-detail]')).toContainText(/맞춤 점수 (0\.\d\d|1\.00) · 키 0 · 템포 0\.(8|9)\d× · 자신 없는 마디 \d+개/);
 await expect(sheet.locator('[data-sync-save]')).toBeEnabled();
 // Nothing is written before 저장.
 expect(await stored(page)).toBe(before);
 // The boxes light up as the MR plays.
 await expect.poll(async()=>sheet.locator('.score-sync-box[data-state=now]').count(),{timeout:15000}).toBe(1);
 expect(await stored(page)).toBe(before);
 await sheet.locator('[data-sync-save]').click();
 await expect(page.locator('.toast')).toHaveText('마디와 MR을 맞췄어요.');
 const song=await songRecord(page),map=song.scores[0].mrSync;
 expect(Object.keys(map).sort()).toEqual(['mr-1','mr-old']);
 expect(map['mr-old']).toEqual(oldEntry);
 const e=map['mr-1'];
 expect(Object.keys(e).sort()).toEqual(['a','at','auto','d','n','v']);
 expect(e.v).toBe(1);expect(e.n).toBe(12);expect(e.at).toBe(NOW.getTime());
 expect(e.auto.v).toBe(1);expect(e.auto.confidence).toBeGreaterThan(.5);expect(e.auto.confidence).toBeLessThanOrEqual(1);
 const read=await page.evaluate(x=>window.VzipScoreSyncModel.read(x),e);
 expect(read.anchors.map(a=>a.m)).toEqual(IN.order);
 read.anchors.forEach((a,i)=>expect(Math.abs(a.t-MR.truth[i]),'measure '+(i+1)).toBeLessThanOrEqual(.15));
 const status=await page.evaluate(([x,t])=>window.VzipScoreSyncModel.status({'mr-1':x},t,{count:12,tracks:[t]}).state,[e,FILE]);
 expect(status).toBe('ok');
});
test('그만하기 stops it and changes nothing; a low-confidence measure is marked grey',async({page,browserName})=>{
 test.skip(browserName==='webkit','decodes the MR in Chromium');
 test.setTimeout(90000);
 await setup(page,{slow:2500});const dialog=await open(page);const sheet=await openSync(page,dialog);
 const before=await stored(page);
 await sheet.locator('[data-sync-auto]').click();
 await expect(sheet.locator('[data-sync-auto-stage]')).toContainText('MR 불러오는 중…');
 await sheet.locator('[data-sync-auto-cancel]').click();
 await expect(sheet.locator('[data-sync-auto-run]')).toHaveCount(0);
 await expect(sheet.locator('[data-sync-auto]')).toBeVisible();
 await expect(sheet.locator('[data-sync-count]')).toHaveText('찍은 곳 0');
 expect(await stored(page)).toBe(before);
 // The marking: a result with one unsure measure, as the model would hand it over.
 // (The Worker's answer is read before the sheet sees it, and measure 6 is made unsure.)
 await page.evaluate(()=>{const W=window.Worker;window.Worker=class extends W{constructor(u,o){super(u,o);this.addEventListener('message',e=>{if(e.data?.result?.sure?.length)e.data.result.sure[5]=.2;});}};});
 await sheet.locator('[data-sync-auto]').click();
 await expect(sheet.locator('[data-sync-auto-done]')).toBeVisible({timeout:60000});
 await expect(sheet.locator('[data-sync-auto-done]')).toContainText('확인이 필요해요');
 await expect(sheet.locator('[data-sync-auto-done] .score-sync-warn')).toHaveCSS('color','rgb(178, 106, 0)');
 const low=sheet.locator('.score-sync-box[data-sure=low]');
 await expect.poll(()=>low.count()).toBeGreaterThan(0);
 await expect(low.first()).toHaveAttribute('data-number','6');
 expect(await stored(page)).toBe(before);
});
test('a different song: the plain message, the manual path stays, nothing saved',async({page,browserName})=>{
 test.skip(browserName==='webkit','decodes the MR in Chromium');
 test.setTimeout(90000);
 await setup(page,{tracks:[WRONG]});const dialog=await open(page);const sheet=await openSync(page,dialog);
 const before=await stored(page);
 await sheet.locator('[data-sync-auto]').click();
 await expect(sheet.locator('[data-sync-auto-note] p')).toHaveText('이 MR은 악보와 잘 맞지 않아요. 직접 찍어 주세요.',{timeout:60000});
 // 자세히: closed, small and grey; open, the numbers that say why (the score part used, the voice left out).
 const more=sheet.locator('[data-sync-auto-note] [data-sync-auto-detail]');
 await expect(more.locator('summary')).toHaveText('자세히');await expect(more).not.toHaveAttribute('open','');
 await more.locator('summary').click();
 await expect(more).toContainText(/맞춤 점수 0\.\d\d · 키 [+−]?\d+ · 템포 \d\.\d\d×/);
 await expect(more).toContainText('맞춘 파트 Piano (노래 Voice 뺌)');
 await expect(more).toContainText(/MR 파일 \d+\.\dkHz · 1채널/);
 expect(await more.evaluate(e=>getComputedStyle(e).color)).toBe('rgb(102, 112, 133)');
 await expect(sheet.locator('[data-sync-mode=tap]')).toHaveAttribute('aria-pressed','true');
 await expect(sheet.locator('[data-sync-count]')).toHaveText('찍은 곳 0');
 await expect(sheet.locator('[data-sync-save]')).toBeDisabled();
 await expect(sheet.locator('[data-sync-tap]')).toBeEnabled();
 expect(await stored(page)).toBe(before);
 expect((await songRecord(page)).scores[0].mrSync).toBeUndefined();
});

test('an MR file the device cannot read says so (not "does not match"), and nothing is saved',async({page,browserName})=>{
 test.skip(browserName==='webkit','decodes the MR in Chromium');
 test.setTimeout(60000);
 await setup(page,{bytes:{'mr-1':Buffer.from('ID3 this is not audio at all '.repeat(400))}});const dialog=await open(page);const sheet=await openSync(page,dialog);
 const before=await stored(page);
 await sheet.locator('[data-sync-auto]').click();
 const note=sheet.locator('[data-sync-auto-note]');
 await expect(note).toHaveAttribute('data-kind','file',{timeout:60000});
 await expect(note.locator('p')).toHaveText(/^자동으로 맞추지 못했어요\. MR 파일을 이 기기에서 읽지 못했어요( \(\w+\))?\. 직접 찍어 주세요\.$/);
 await note.locator('summary').click();await expect(note.locator('[data-sync-auto-detail]')).toContainText('MR 파일 audio/wav · 0.0MB');
 await expect(note).not.toContainText('잘 맞지 않아요');
 expect(await stored(page)).toBe(before);
});

test('MR files as phones have them: mp3 44.1 kHz stereo and m4a (AAC) 48 kHz stereo decode to sound at the low rate',async({page,browserName},info)=>{
 test.skip(browserName==='webkit'||info.project.name!=='chromium-desktop','decoding is checked once, in Chromium');
 const {execFileSync}=require('node:child_process');
 let ff=true;try{execFileSync('ffmpeg',['-version'],{stdio:'ignore'});}catch{ff=false;}
 test.skip(!ff,'needs ffmpeg to write the files');
 const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'vz-mr-')),src=path.join(dir,'mr.wav');
 // 10 s of the invented song at 44.1 kHz, the left and right channels a little different (as a mix is).
 const tone=F.render(IN.timeline,{rate:44100});const n=44100*10,L=tone.samples.subarray(0,n);
 const b=Buffer.alloc(44+n*4);b.write('RIFF',0);b.writeUInt32LE(36+n*4,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(2,22);b.writeUInt32LE(44100,24);b.writeUInt32LE(44100*4,28);b.writeUInt16LE(4,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*4,40);
 for(let i=0;i<n;i++){b.writeInt16LE(Math.round(Math.max(-1,Math.min(1,L[i]*.9))*32767),44+i*4);b.writeInt16LE(Math.round(Math.max(-1,Math.min(1,(L[i]*.7+(i>0?L[i-1]*.2:0))))*32767),46+i*4);}
 fs.writeFileSync(src,b);
 const files={mp3:['-ar','44100','-ac','2','-c:a','libmp3lame','-b:a','128k'],m4a:['-ar','48000','-ac','2','-c:a','aac','-b:a','128k']};
 await page.goto('/');await page.waitForFunction(()=>!!window.VzipScoreSync?.decodeMono,null,{timeout:20000});
 const results={};
 for(const [ext,args] of Object.entries(files)){
  const out=path.join(dir,'mr.'+ext);
  try{execFileSync('ffmpeg',['-y','-loglevel','error','-i',src,...args,out]);}catch{results[ext]='no encoder';continue;}
  const base64=fs.readFileSync(out).toString('base64');
  results[ext]=await page.evaluate(async b64=>{
   const bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0)).buffer;
   try{const r=await window.VzipScoreSync.decodeMono(bytes);let e=0;for(const v of r.samples)e+=v*v;
    const f=window.VzipScoreAutoSync.features(r.samples,r.sampleRate);let music=0;for(let j=0;j<f.n;j++)if(!f.silent[j])music++;
    return {rate:r.sampleRate,seconds:r.samples.length/r.sampleRate,rms:Math.sqrt(e/r.samples.length),from:r.from,music:music/f.fps};}
   catch(err){return {error:err.message,code:err.code};}
  },base64);
 }
 fs.rmSync(dir,{recursive:true,force:true});
 console.log('decode '+JSON.stringify(results));
 for(const [ext,r] of Object.entries(results)){
  if(r==='no encoder'||r.code==='decode'&&ext==='m4a'){continue;} // this Chromium build may have no AAC decoder (iPhone Safari has)
  expect(r.error,ext).toBeUndefined();
  expect(r.rate,ext).toBeLessThanOrEqual(22050);                  // brought down to the low rate by the browser
  expect(r.from.channels,ext).toBe(2);expect(r.from.rate,ext).toBe(r.rate);
  expect(Math.abs(r.seconds-10),ext).toBeLessThan(.2);           // not cut, not stretched by the resampling
  expect(r.rms,ext).toBeGreaterThan(.02);expect(r.music,ext).toBeGreaterThan(8); // sound, not silence
 }
 expect(typeof results.mp3==='object'&&!results.mp3.error).toBe(true);
});
