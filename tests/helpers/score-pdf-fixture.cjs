/* The invented score PDF + its conversion (.mxl) of tests/score-measures.spec.cjs, as a helper for other specs (the 악보 내 버전
 * ink hint, tests/my-score.spec.cjs). A 300 × 400 pt page where one tenth of the conversion is 0.4 pt. Nothing real. */
const {expect}=require('@playwright/test');
const {boot,fakeR2,R2}=require('./r2-fixture.cjs');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const PDFROOT=process.env.VZ_PDFJS_ROOT||'/tmp/vzip-score-pdfjs/node_modules/pdfjs-dist';
const PW=300,PH=400,UNIT=.4,STAFF=16; // pt
/* Systems as the conversion describes them (pt on the page): staff top y, left/right x, measures [number, width in tenths]. */
const SYSTEMS=[
 {page:1,y:80,x0:30,x1:270,measures:[[1,200],[2,250],[3,150]]},
 {page:1,y:200,x0:30,x1:270,measures:[[4,300],[5,300]]},
 {page:2,y:100,x0:40,x1:280,measures:[[6,320],[7,280]]}
];
/** A PDF with the staves of `systems` drawn where `place` puts them (identity: exactly where the conversion says). */
function pdf(systems=SYSTEMS,place=s=>s,pages=2){
 const stream=text=>'<< /Length '+Buffer.byteLength(text)+' >>\nstream\n'+text+'\nendstream';
 const content=n=>'BT /F1 10 Tf 20 380 Td (VOCAL.zip Score '+n+') Tj ET\n0 0 0 RG 1 w\n'+systems.filter(s=>s.page===n).map(place).map(s=>
  [0,1,2,3,4].map(l=>s.x0+' '+(PH-s.y-l*(s.step||4))+' m '+s.x1+' '+(PH-s.y-l*(s.step||4))+' l S').join('\n')).join('\n');
 const kids=Array.from({length:pages},(_,i)=>(3+i*2)+' 0 R').join(' '),font=3+pages*2;
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids ['+kids+'] /Count '+pages+' >>'];
 for(let n=1;n<=pages;n++)objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+PW+' '+PH+'] /Resources << /Font << /F1 '+font+' 0 R >> >> /Contents '+(2+n*2)+' 0 R >>',stream(content(n)));
 objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
 let out='%PDF-1.4\n',offsets=[0];
 objects.forEach((o,i)=>{offsets.push(Buffer.byteLength(out));out+=(i+1)+' 0 obj\n'+o+'\nendobj\n';});
 const offset=Buffer.byteLength(out);out+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+offset+'\n%%EOF';
 return Buffer.from(out);
}
/** The conversion of those systems as Audiveris writes it: positions from the top-left of the page it read, in
 * tenths, and a page size that adds its fixed 80-tenth margin on every side. */
function musicxml(systems=SYSTEMS,{layout=true}={}){
 let last=null,body='';
 for(const s of systems){
  const first=!last||last.page!==s.page,gap=first?'<top-system-distance>'+s.y/UNIT+'</top-system-distance>':'<system-distance>'+(s.y-last.y-STAFF)/UNIT+'</system-distance>';
  s.measures.forEach(([number,width],i)=>{
   body+='<measure number="'+number+'" width="'+width+'">'+(i?'':'<print'+(!last?'':first?' new-page="yes"':' new-system="yes"')+'>'+(layout?'<system-layout><system-margins><left-margin>'+s.x0/UNIT+'</left-margin><right-margin>'+(PW-s.x1)/UNIT+'</right-margin></system-margins>'+gap+'</system-layout>':'')+'</print>')+
    (number===1?'<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>':'')+
    '<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note></measure>';
  });
  last=s;
 }
 const pages=new Set(systems.map(s=>s.page)).size;
 return '<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><identification><encoding><software>Audiveris 5.11.0</software></encoding><miscellaneous>'+
  Array.from({length:pages},(_,i)=>'<miscellaneous-field name="source-sheet-'+(i+1)+'">1</miscellaneous-field>').join('')+'</miscellaneous></identification>'+
  '<defaults><page-layout><page-height>'+(PH/UNIT+160)+'</page-height><page-width>'+(PW/UNIT+160)+'</page-width><page-margins type="both"><left-margin>80</left-margin><right-margin>80</right-margin><top-margin>80</top-margin><bottom-margin>80</bottom-margin></page-margins></page-layout></defaults>'+
  '<part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list><part id="P1">'+body+'</part></score-partwise>';
}
/** A compressed MusicXML (.mxl = zip of META-INF/container.xml + the score); stored entries are enough. */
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
const OWNER='ui-test-user',SCORE='score-meas',KEY='u/'+OWNER+'/'+SCORE+'/original.pdf',MXL='u/'+OWNER+'/'+SCORE+'/omr.mxl',PREF='vzip_score_measures_v1:'+OWNER,NOTE='자동 인식 기준이라 어긋날 수 있어요.';
/** conversion: MusicXML text, or null for a score that was never converted; status: the job's state. */
async function setup(page,{bytes=pdf(),conversion=musicxml(),status='done',rows=[]}={}){
 const r2=await fakeR2(page);r2.store.set(KEY,{bytes,type:'application/pdf',etag:'"pdf"'});
 const omr={job:null,asked:0,
  /** Stores a conversion result the way the worker does: the same key, a new job. */
  put(xml,n=1){const file=mxl(xml);r2.store.set(MXL,{bytes:file,type:'application/vnd.recordare.musicxml',etag:'"mxl'+n+'"'});
   omr.job={id:String(n).repeat(24),scoreId:SCORE,status,created:n,finished:n+1,error:null,resultKey:status==='done'?MXL:null,resultSize:file.length,movements:1};}};
 if(conversion!==null)omr.put(conversion);
 await page.route(R2+'/v1/omr**',route=>{omr.asked++;return route.fulfill({json:{job:omr.job},headers:{'access-control-allow-origin':'*'}});});
 await page.context().route('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/**',route=>{
  const suffix=new URL(route.request().url()).pathname.split('pdfjs-dist@4.10.38/')[1],file=path.join(PDFROOT,suffix);
  if(!suffix||suffix.includes('..')||!fs.existsSync(file))return route.abort();
  return route.fulfill({path:file,contentType:file.endsWith('.mjs')?'text/javascript':'application/octet-stream',headers:{'access-control-allow-origin':'*'}});
 });
 await boot(page);
 const hash=crypto.createHash('sha256').update(bytes).digest('hex');
 const records=rows.map((r,i)=>({version:1,id:'row-'+i,ownerId:OWNER,songId:'s1',scoreId:SCORE,r2Key:KEY,pdfHash:hash,color:'#7a32f5',createdAt:1700000000000+i,...r}));
 await page.evaluate(([key,size,records])=>window.VZ.change(d=>{
  d.songs[0].scores=[{id:'score-meas',songId:'s1',title:'연습 악보',r2Key:key,size,uploadedAt:Date.now()}];
  d.scoreAnnotations=records;
 }),[KEY,bytes.length,records]);
 return {r2,omr};
}
async function open(page){
 await page.goto('/#/song/s1');await page.getByRole('tab',{name:'악보',exact:true}).click();
 await page.getByRole('button',{name:'연습 악보 열기',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'악보 개인 필기'});
 await expect(dialog.locator('[data-ink-box]')).toBeVisible({timeout:20000});
 await expect(dialog.locator('[data-ink-save-state]')).toContainText('필기 준비됨',{timeout:20000});
 return dialog;
}
module.exports={PW,PH,UNIT,STAFF,SYSTEMS,pdf,musicxml,mxl,OWNER,SCORE,KEY,MXL,setup,open};
