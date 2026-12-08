/* 디렉션 쓰기 on the score (app/score-ink.js → VZ.scorePoints.quickAdd): two ways.
 *  · 글자 칸: a tap opens a small box at the measure tapped; the words typed (on iPad: Apple Pencil 손글씨 입력) and
 *    저장 make one 디렉션 and a 글자 메모 there. Nothing is sent anywhere.
 *  · 펜으로 쓰고 읽기: the pen writes on the score (the strokes stay); when it rests the new strokes are read (asked
 *    once on this device) and the box shows the words and the measures under them.
 * Nothing is saved before 저장. The recognition is stubbed at window.vzipCloudScoreVision; all data here is made up.
 * The PDF / conversion fixtures are those of tests/score-ink-points.spec.cjs (12 measures, 5–8 on page 1's 2nd line). */
const {test,expect}=require('@playwright/test');
require('./legacy-session-mode.cjs')(test);
const {boot,fakeR2,R2}=require('./helpers/r2-fixture.cjs');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const PDFROOT=process.env.VZ_PDFJS_ROOT||'/tmp/vzip-score-pdfjs/node_modules/pdfjs-dist';
const PW=300,PH=400,UNIT=.4,STAFF=16,OWNER='ui-test-user',SCORE='score-pts',PDFKEY='u/'+OWNER+'/'+SCORE+'/original.pdf',MXL='u/'+OWNER+'/'+SCORE+'/omr.mxl';
const SYSTEMS=[
 {page:1,y:80,x0:30,x1:270,measures:[[1,250],[2,250],[3,250],[4,250]]},
 {page:1,y:200,x0:30,x1:270,measures:[[5,250],[6,250],[7,250],[8,250]]},
 {page:2,y:100,x0:30,x1:270,measures:[[9,250],[10,250],[11,250],[12,250]]}
];
function pdf(){
 const stream=text=>'<< /Length '+Buffer.byteLength(text)+' >>\nstream\n'+text+'\nendstream';
 const content=n=>'BT /F1 10 Tf 20 380 Td (VOCAL.zip Score '+n+') Tj ET\n0 0 0 RG 1 w\n'+SYSTEMS.filter(s=>s.page===n).map(s=>[0,1,2,3,4].map(l=>s.x0+' '+(PH-s.y-l*4)+' m '+s.x1+' '+(PH-s.y-l*4)+' l S').join('\n')).join('\n');
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>'];
 for(let n=1;n<=2;n++)objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+PW+' '+PH+'] /Resources << /Font << /F1 7 0 R >> >> /Contents '+(2+n*2)+' 0 R >>',stream(content(n)));
 objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
 let out='%PDF-1.4\n',offsets=[0];
 objects.forEach((o,i)=>{offsets.push(Buffer.byteLength(out));out+=(i+1)+' 0 obj\n'+o+'\nendobj\n';});
 const offset=Buffer.byteLength(out);out+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+offset+'\n%%EOF';
 return Buffer.from(out);
}
function musicxml(){
 let last=null,body='';
 for(const s of SYSTEMS){
  const first=!last||last.page!==s.page,gap=first?'<top-system-distance>'+s.y/UNIT+'</top-system-distance>':'<system-distance>'+(s.y-last.y-STAFF)/UNIT+'</system-distance>';
  s.measures.forEach(([number,width],i)=>{
   body+='<measure number="'+number+'" width="'+width+'">'+(i?'':'<print'+(!last?'':first?' new-page="yes"':' new-system="yes"')+'><system-layout><system-margins><left-margin>'+s.x0/UNIT+'</left-margin><right-margin>'+(PW-s.x1)/UNIT+'</right-margin></system-margins>'+gap+'</system-layout></print>')+
    (number===1?'<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>':'')+
    '<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note></measure>';
  });
  last=s;
 }
 return '<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><identification><encoding><software>Audiveris 5.11.0</software></encoding><miscellaneous>'+
  '<miscellaneous-field name="source-sheet-1">1</miscellaneous-field><miscellaneous-field name="source-sheet-2">1</miscellaneous-field></miscellaneous></identification>'+
  '<defaults><page-layout><page-height>'+(PH/UNIT+160)+'</page-height><page-width>'+(PW/UNIT+160)+'</page-width><page-margins type="both"><left-margin>80</left-margin><right-margin>80</right-margin><top-margin>80</top-margin><bottom-margin>80</bottom-margin></page-margins></page-layout></defaults>'+
  '<part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list><part id="P1">'+body+'</part></score-partwise>';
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
const LESSONS=[{id:'l-old',date:'2026-10-20',songIds:['s1'],status:'done',songFeedback:{s1:'호흡이 짧아요'}},{id:'l-new',date:'2026-11-10',songIds:['s1'],status:'done',songFeedback:{s1:'5마디 숨 미리'}}];
/** Two handwritten strokes on page 1: one over measures 5–6 (the one selected), one over measure 1. */
const STROKES=[['stroke-a',[[.14,.515,.5],[.30,.52,.5],[.46,.525,.5]]],['stroke-b',[[.15,.21,.5],[.25,.22,.5]]]];
const RECOGNIZED='여기서 숨 미리 쉬기';

/** Song s1 with lessons, the score PDF and two strokes; conversion: with the measure conversion (default) or none.
 * vision: 'ok' (recognized text), 'fail' (the server says no) or 'off' (not available: not the owner / signed out). */
async function setup(page,{conversion=true,vision='ok'}={}){
 const r2=await fakeR2(page);
 const bytes=pdf();r2.store.set(PDFKEY,{bytes,type:'application/pdf',etag:'"pdf"'});
 let job=null;
 if(conversion){const file=mxl(musicxml());r2.store.set(MXL,{bytes:file,type:'application/vnd.recordare.musicxml',etag:'"mxl"'});job={id:'1'.repeat(24),scoreId:SCORE,status:'done',created:1,finished:2,error:null,resultKey:MXL,resultSize:file.length,movements:1};}
 await page.route(R2+'/v1/omr**',route=>route.fulfill({json:{job},headers:{'access-control-allow-origin':'*'}}));
 await page.context().route('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/**',route=>{
  const suffix=new URL(route.request().url()).pathname.split('pdfjs-dist@4.10.38/')[1],f=path.join(PDFROOT,suffix);
  if(!suffix||suffix.includes('..')||!fs.existsSync(f))return route.abort();
  return route.fulfill({path:f,contentType:f.endsWith('.mjs')?'text/javascript':'application/octet-stream',headers:{'access-control-allow-origin':'*'}});
 });
 await boot(page);
 const hash=crypto.createHash('sha256').update(bytes).digest('hex');
 const inked=STROKES.map(([id,points],i)=>({version:1,id,ownerId:OWNER,songId:'s1',scoreId:SCORE,r2Key:PDFKEY,pdfHash:hash,page:1,tool:'pen',color:'#101828',width:.004,points,createdAt:1700000000000+i}));
 await page.evaluate(([lessons,rows,size])=>window.VZ.change(d=>{
  d.lessons=lessons;d.scoreAnnotations=rows;
  d.songs[0].scores=[{id:'score-pts',songId:'s1',title:'연습 악보',r2Key:'u/ui-test-user/score-pts/original.pdf',size,uploadedAt:Date.now()}];
 },{silent:true}),[LESSONS,inked,bytes.length]);
 // vzip-score-vision as cloud-sync.js calls it: no mode asks whether it can be used, 'handwriting' gets {text, confidence}.
 await page.evaluate(vision=>{window.__vision=[];window.vzipCloudScoreVision=async(mode,image)=>{
  if(!mode)return {available:vision!=='off'};
  window.__vision.push({mode,image:String(image).slice(0,String(image).indexOf(',')+1)});
  if(vision==='fail')throw Error('손글씨 인식 요청에 실패했어요.');
  return {text:'여기서 숨 미리 쉬기',confidence:'high'};
 };},vision);
}
async function open(page,{conversion=true}={}){
 await page.goto('/#/song/s1');await page.getByRole('tab',{name:'악보',exact:true}).click();
 await page.getByRole('button',{name:'연습 악보 열기',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'악보 개인 필기'});
 await expect(dialog.locator('[data-ink-save-state]')).toContainText('필기 준비됨',{timeout:20000});
 if(conversion)await expect(dialog.locator('[data-ink-measure-sync]')).toHaveCount(1,{timeout:15000});
 await expect(dialog.locator('[data-stroke]')).toHaveCount(2);
 return dialog;
}

const rows=(page,kind)=>page.evaluate(k=>(window.VZ.db.scoreAnnotations||[]).filter(r=>r.kind===k),kind);
const memos=page=>page.evaluate(()=>(window.VZ.db.scoreAnnotations||[]).filter(r=>r.tool==='note'));
const strokes=page=>page.evaluate(()=>(window.VZ.db.scoreAnnotations||[]).filter(r=>r.ownerId&&r.points).length);
const box=dialog=>dialog.page().locator('[data-ink-write-box]');
async function targets(scope,min=44){for(const b of await scope.locator('button,input,select,textarea').all()){if(!await b.isVisible())continue;const r=await b.boundingBox();expect(r.height,await b.evaluate(e=>e.outerHTML.slice(0,80))).toBeGreaterThanOrEqual(min-.5);}}
const inView=(page,loc)=>loc.evaluate(e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth+.5&&r.bottom<=innerHeight+.5;});
/** A point of page 1 (page fractions) on the screen. */
async function at(dialog,x,y){const r=await dialog.locator('[data-ink-svg]').boundingBox();return [r.x+r.width*x,r.y+r.height*y];}
async function tool(page,dialog){await dialog.getByRole('button',{name:'디렉션 쓰기',exact:true}).click();}
test.afterEach(async({page})=>expect(page.__errors||[]).toEqual([]));

test('글자 칸: a tap on measure 6 opens the box there; 저장 makes one 디렉션 and a 글자 메모; nothing is sent',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await setup(page);const dialog=await open(page);
 await page.evaluate(()=>localStorage.setItem('vzip-score-write-mode','box'));
 await tool(page,dialog);
 await expect(page.getByRole('dialog',{name:'펜으로 쓰고 읽기'})).toHaveCount(0); // no question: nothing goes out
 const modes=dialog.locator('[data-ink-write-modes]');await expect(modes).toBeVisible();
 await expect(modes.getByRole('button',{name:'글자 칸'})).toHaveAttribute('aria-pressed','true');
 const [x,y]=await at(dialog,.40,.50);await page.mouse.click(x,y);
 const b=box(dialog);await expect(b).toBeVisible();
 await expect(b.getByLabel('시작 마디')).toHaveValue('6');await expect(b.getByLabel('끝 마디 (한 마디면 비워 두기)')).toHaveValue('');
 await expect(b.getByLabel('디렉션',{exact:true})).toBeFocused();
 await expect(b.getByLabel('레슨')).toHaveValue('l-new');
 await expect(b).toContainText('저장하면 이 자리에 글자 메모도 붙어요');
 expect(await inView(page,b)).toBe(true);await targets(b);
 // Another tap while words are in the box keeps them (no second box).
 await b.getByLabel('디렉션',{exact:true}).fill('숨 미리 쉬기');
 const [x2,y2]=await at(dialog,.70,.20);await page.mouse.click(x2,y2);
 await expect(box(dialog)).toHaveCount(1);await expect(b.getByLabel('디렉션',{exact:true})).toHaveValue('숨 미리 쉬기');await expect(b.getByLabel('시작 마디')).toHaveValue('6');
 expect(await rows(page,'score-point')).toEqual([]);expect(await memos(page)).toEqual([]);
 if(process.env.VZ_SHOTS)await page.screenshot({path:process.env.VZ_SHOTS+'/write-box-390.png'});
 await b.getByRole('button',{name:'저장',exact:true}).click();await expect(box(dialog)).toHaveCount(0);
 const saved=await rows(page,'score-point');expect(saved).toHaveLength(1);
 expect(saved[0]).toMatchObject({kind:'score-point',songId:'s1',scoreId:SCORE,measures:{from:6,to:6},text:'숨 미리 쉬기',lessonId:'l-new'});
 await expect(page.locator('[data-pts-undo-toast]')).toContainText('디렉션을 넣었어요');
 const m=await memos(page);expect(m).toHaveLength(1);
 expect(m[0]).toMatchObject({tool:'note',mode:'text',text:'숨 미리 쉬기',page:1,scoreId:SCORE});
 expect(Math.abs(m[0].rect[0]-.40)).toBeLessThan(.01);expect(Math.abs(m[0].rect[1]-.50)).toBeLessThan(.01);
 expect(m[0].rect[0]+m[0].rect[2]).toBeLessThanOrEqual(1);expect(m[0].rect[1]+m[0].rect[3]).toBeLessThanOrEqual(1);
 expect(await strokes(page)).toBe(2);
 expect(await page.evaluate(()=>window.__vision.length)).toBe(0);
 // 되돌리기 removes the 디렉션 again (the memo is the score's own: its 되돌리기 is the ink undo).
 await page.locator('[data-pts-undo]').click();expect(await rows(page,'score-point')).toEqual([]);
});

test('글자 칸: 취소, Escape and the ✕ write nothing; outside the measures the number is asked',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await setup(page);const dialog=await open(page);
 await page.evaluate(()=>localStorage.setItem('vzip-score-write-mode','box'));
 await tool(page,dialog);
 const before=await page.evaluate(()=>JSON.stringify(window.VZ.db.scoreAnnotations));
 for(const close of ['취소','닫기','Escape']){
  const [x,y]=await at(dialog,.40,.50);await page.mouse.click(x,y);
  const b=box(dialog);await expect(b).toBeVisible();await b.getByLabel('디렉션',{exact:true}).fill('지우지 마세요');
  if(close==='Escape')await page.keyboard.press('Escape');else await b.getByRole('button',{name:close,exact:true}).click();
  await expect(box(dialog)).toHaveCount(0);
 }
 await expect(dialog).toBeVisible(); // Escape closed the box, not the score
 expect(await page.evaluate(()=>JSON.stringify(window.VZ.db.scoreAnnotations))).toBe(before);
 // Without the conversion there are no measure boxes: the number is typed.
});

test('글자 칸 without the conversion: the measure is typed; an empty 디렉션 or measure is refused, nothing saved',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await setup(page,{conversion:false});const dialog=await open(page,{conversion:false});
 await page.evaluate(()=>localStorage.setItem('vzip-score-write-mode','box'));
 await tool(page,dialog);
 const [x,y]=await at(dialog,.40,.50);await page.mouse.click(x,y);
 const b=box(dialog);await expect(b.getByLabel('시작 마디')).toHaveValue('');await expect(b.getByLabel('시작 마디')).toBeFocused();
 await b.getByRole('button',{name:'저장',exact:true}).click();
 await expect(b.locator('[data-ink-write-error]')).not.toBeEmpty();expect(await rows(page,'score-point')).toEqual([]);
 await b.getByLabel('시작 마디').fill('7');await b.getByLabel('디렉션',{exact:true}).fill('턱 내리기');
 await b.getByRole('button',{name:'저장',exact:true}).click();await expect(box(dialog)).toHaveCount(0);
 expect((await rows(page,'score-point'))[0]).toMatchObject({measures:{from:7,to:7},text:'턱 내리기'});
});

test('펜으로 쓰고 읽기: asked once; the pen writes on the score, rests, the box shows the words and 5–6; 저장 keeps the ink',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await setup(page);const dialog=await open(page);
 await tool(page,dialog);
 const ask=page.getByRole('dialog',{name:'펜으로 쓰고 읽기'});await expect(ask).toBeVisible();
 await expect(ask).toContainText('Gemini API(안 되면 NVIDIA API)로 보내');await expect(ask).toContainText('필기는 악보에 그대로 남고');
 await ask.getByRole('button',{name:'켜기',exact:true}).click();await expect(ask).toHaveCount(0);
 await expect(dialog.locator('[data-ink-write-modes]').getByRole('button',{name:'펜으로 쓰고 읽기'})).toHaveAttribute('aria-pressed','true');
 // Slow reading: the box says 읽는 중… meanwhile.
 await page.evaluate(()=>{const real=window.vzipCloudScoreVision;window.__release=null;window.vzipCloudScoreVision=async(mode,image)=>{if(!mode)return real();await new Promise(r=>{window.__release=r;});return real(mode,image);};});
 const [x0,y0]=await at(dialog,.16,.52),[x1,y1]=await at(dialog,.46,.53);
 await page.mouse.move(x0,y0);await page.mouse.down();await page.mouse.move(x1,y1,{steps:10});await page.mouse.up();
 await expect.poll(()=>strokes(page)).toBe(3); // the handwriting is on the score at once
 expect(await page.evaluate(()=>window.__vision.length)).toBe(0); // not before the pen rests
 const b=box(dialog);await expect(b).toBeVisible({timeout:5000});
 await expect(b.locator('[data-ink-write-status]')).toHaveText('읽는 중…');
 await expect(b).toContainText('글씨 그림만 Gemini·NVIDIA API로 보내 읽어요 · 필기는 악보에 남아요');
 await page.evaluate(()=>window.__release());
 await expect(b.getByLabel('디렉션',{exact:true})).toHaveValue(RECOGNIZED);
 await expect(b.locator('[data-ink-write-status]')).toHaveText('읽었어요. 확인하고 저장해 주세요.');
 await expect(b.getByLabel('시작 마디')).toHaveValue('5');await expect(b.getByLabel('끝 마디 (한 마디면 비워 두기)')).toHaveValue('6');
 expect(await page.evaluate(()=>window.__vision.map(v=>v.mode+':'+v.image))).toEqual(['handwriting:data:image/png;base64,']);
 expect(await rows(page,'score-point')).toEqual([]);
 expect(await inView(page,b)).toBe(true);await targets(b);
 if(process.env.VZ_SHOTS)await page.screenshot({path:process.env.VZ_SHOTS+'/write-ink-390.png'});
 await b.getByRole('button',{name:'저장',exact:true}).click();await expect(box(dialog)).toHaveCount(0);
 expect((await rows(page,'score-point'))[0]).toMatchObject({measures:{from:5,to:6},text:RECOGNIZED,scoreId:SCORE,lessonId:'l-new'});
 expect(await strokes(page)).toBe(3);expect(await memos(page)).toEqual([]);
 // Asked once: the next time the tool is picked there is no question.
 await dialog.getByRole('button',{name:'이동',exact:true}).click();await tool(page,dialog);
 await expect(page.getByRole('dialog',{name:'펜으로 쓰고 읽기'})).toHaveCount(0);
});

test('펜으로 쓰고 읽기 declined: 글자 칸 instead, nothing sent; 취소 after reading keeps the ink and saves no 디렉션',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await setup(page);const dialog=await open(page);
 await tool(page,dialog);
 const ask=page.getByRole('dialog',{name:'펜으로 쓰고 읽기'});await ask.getByRole('button',{name:'취소',exact:true}).click();
 await expect(dialog.locator('[data-ink-write-modes]').getByRole('button',{name:'글자 칸'})).toHaveAttribute('aria-pressed','true');
 expect(await page.evaluate(()=>window.__vision.length)).toBe(0);
 // Choosing it again asks again; yes this time.
 await dialog.locator('[data-ink-write-modes]').getByRole('button',{name:'펜으로 쓰고 읽기'}).click();
 await page.getByRole('dialog',{name:'펜으로 쓰고 읽기'}).getByRole('button',{name:'켜기',exact:true}).click();
 const [x0,y0]=await at(dialog,.16,.52),[x1,y1]=await at(dialog,.46,.53);
 await page.mouse.move(x0,y0);await page.mouse.down();await page.mouse.move(x1,y1,{steps:10});await page.mouse.up();
 const b=box(dialog);await expect(b.getByLabel('디렉션',{exact:true})).toHaveValue(RECOGNIZED,{timeout:5000});
 await b.getByRole('button',{name:'취소',exact:true}).click();await expect(box(dialog)).toHaveCount(0);
 expect(await rows(page,'score-point')).toEqual([]);expect(await strokes(page)).toBe(3);
});

for(const width of [320,390,430])test('the tools and the box fit at '+width+' with 44 px targets, the tool row stays',async({page})=>{
 await page.setViewportSize({width,height:780});
 await setup(page);const dialog=await open(page);
 await page.evaluate(()=>localStorage.setItem('vzip-score-write-mode','box'));
 await tool(page,dialog);
 const modes=dialog.locator('[data-ink-write-modes]');await expect(modes).toBeVisible();
 expect(await modes.evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true);await targets(modes);
 // The other tools are still there to switch to.
 await expect(dialog.getByRole('button',{name:'이동',exact:true})).toBeVisible();
 const [x,y]=await at(dialog,.40,.50);await page.mouse.click(x,y);
 const b=box(dialog);await expect(b).toBeVisible();
 expect(await inView(page,b)).toBe(true);expect(await b.evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true);await targets(b);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 if(process.env.VZ_SHOTS)await page.screenshot({path:process.env.VZ_SHOTS+'/write-box-'+width+'.png'});
 await b.getByRole('button',{name:'취소',exact:true}).click();
 await dialog.getByRole('button',{name:'이동',exact:true}).click();await expect(modes).toBeHidden();
});
