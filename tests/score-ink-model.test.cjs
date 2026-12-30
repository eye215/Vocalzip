const {test}=require('node:test'),assert=require('node:assert/strict');
const Ink=require('../app/score-ink-model.js'),Merge=require('../data-merge.js');
const owner='alice',hash='a'.repeat(64),binding={ownerId:owner,songId:'song',scoreId:'score',r2Key:'u/alice/score/original.pdf',pdfHash:hash};
const stroke=(id='line',extra={})=>({version:1,id,...binding,page:1,tool:'pen',color:'#7a32f5',width:0.004,points:[[.1,.1,.5],[.5,.3,.7]],createdAt:1,...extra});
function fixture(){
 let identity={owner,session:'session-a'},data={categories:[],songs:[{id:'song',title:'Song',scores:[{id:'score',r2Key:binding.r2Key}]}],lessons:[{id:'lesson',note:'keep'}],practices:[{id:'practice',minutes:12}],assignments:[]};
 const memory=new Map(),hooks={};
 const storage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>{hooks.write?.();memory.set(k,v);}};
 const options={storage,identity:()=>identity,getData:()=>data,change:fn=>{if(hooks.failChange)return false;const next=structuredClone(data);fn(next);for(const s of next.scoreAnnotations||[])s.updatedAt=99;data=next;return true;}};
 return {memory,hooks,options,store:Ink.create(options),get data(){return data},identity:x=>identity=x,setData:x=>data=x};
}
test('normalized points, aspect-aware paths and eraser hit tests remain aligned at different zoom sizes',()=>{
 assert.deepEqual(Ink.point(-1,2,.25),[0,1,.25]);const s=stroke();
 assert.match(Ink.path(s,2),/M100.00 200.00 L500.00 600.00/);assert.equal(Ink.hit(s,[.3,.2],2),true);assert.equal(Ink.hit(s,[.8,.8],2),false);
});
test('stroke validation refuses invalid scope, positions, pages, tools and excessive input',()=>{
 for(const bad of [{ownerId:'bob'},{r2Key:'u/alice/score/../other.pdf'},{page:0},{page:2001},{points:[[2,0,.5]]},{tool:'script'},{width:.5},{points:Array(Ink.MAX_POINTS+1).fill([.2,.2,.5])}]){
  assert.equal(Ink.valid(stroke('line',bad)),false);
 }
 assert.equal(Ink.valid(stroke()),true);
});
test('private strokes save without changing PDF metadata, lesson or practice records and survive a new store',()=>{
 const f=fixture(),before=structuredClone(f.data);
 assert.equal(f.store.commit({add:[stroke()]}),true);
 assert.deepEqual(f.data.songs,before.songs);assert.deepEqual(f.data.lessons,before.lessons);assert.deepEqual(f.data.practices,before.practices);
 assert.equal(Ink.create(f.options).list(binding,1).length,1);assert.equal(f.store.list(binding,2).length,0);
});
test('different PDF hash, score, page and owner never share an overlay',()=>{
 const f=fixture();f.store.commit({add:[stroke()]});
 for(const b of [{...binding,pdfHash:'b'.repeat(64)},{...binding,scoreId:'other'},{...binding,ownerId:'bob'}])assert.deepEqual(f.store.list(b,1),[]);
 assert.deepEqual(f.store.list(binding,2),[]);
});
test('same ID can be replayed after root stamping but cannot overwrite different ink',()=>{
 const f=fixture();f.store.commit({add:[stroke()]});assert.equal(f.store.commit({add:[stroke()]}),true);
 assert.throws(()=>f.store.commit({add:[stroke('line',{color:'#ff0000'})]}),{code:'conflict'});assert.equal(f.data.scoreAnnotations[0].color,'#7a32f5');
});
test('failed root write is recovered from the durable account ledger after reload',()=>{
 const f=fixture();f.hooks.failChange=true;assert.equal(f.store.commit({add:[stroke()]}),false);assert.equal(f.data.scoreAnnotations,undefined);
 f.hooks.failChange=false;const next=Ink.create(f.options);assert.equal(next.restore(),true);assert.equal(f.data.scoreAnnotations[0].id,'line');
});
test('a full device still saves to the shared root; when that fails too nothing changes',()=>{
 const f=fixture();f.store.commit({add:[stroke()]});const before=structuredClone(f.data);
 f.hooks.write=()=>{throw Object.assign(Error('full'),{name:'QuotaExceededError'});};
 // The shared root still takes it (it is the copy that syncs).
 assert.equal(f.store.commit({add:[stroke('second')]}),true);
 assert.deepEqual(f.data.scoreAnnotations.map(s=>s.id).sort(),[stroke().id,stroke('second').id].sort());
 // Both full: false, the root is as it was, and the recovery copy too.
 const g=fixture();g.store.commit({add:[stroke()]});const raw=[...g.memory.values()][0],root=structuredClone(g.data);
 g.hooks.write=()=>{throw Object.assign(Error('full'),{name:'QuotaExceededError'});};g.hooks.failChange=true;
 assert.equal(g.store.commit({add:[stroke('second')]}),false);
 assert.deepEqual(g.data,root);assert.equal([...g.memory.values()][0],raw);
 // Another storage error still stops the save.
 const h=fixture();h.hooks.write=()=>{throw Object.assign(Error('denied'),{name:'SecurityError'});};
 assert.throws(()=>h.store.commit({add:[stroke('third')]}),{name:'SecurityError'});
});
const copyOf=f=>{const t=f.memory.get(f.store.key);return t?JSON.parse(t):{records:[],deleted:[]};};
test('the recovery copy keeps only what the shared root does not hold yet',()=>{
 const f=fixture();f.store.commit({add:[stroke('a'),stroke('b')]});
 // Saved to the root: nothing is left in the copy (it used to keep every stroke a second time).
 assert.deepEqual(copyOf(f).records,[]);
 // The root write failed: the copy keeps the stroke, and the next open puts it back into the root and prunes.
 f.hooks.failChange=true;assert.equal(f.store.commit({add:[stroke('c')]}),false);
 assert.deepEqual(copyOf(f).records.map(s=>s.id),['c']);
 f.hooks.failChange=false;assert.equal(f.store.restore(),true);
 assert.ok(f.data.scoreAnnotations.some(s=>s.id==='c'));assert.deepEqual(copyOf(f).records,[]);
 // An erasure saved to the root is not kept in the copy either.
 assert.equal(f.store.commit({remove:['a']}),true);assert.deepEqual(copyOf(f).deleted,[]);
 assert.ok(f.data.deleted.scoreAnnotations.includes('a'));assert.equal(f.store.list(binding).some(s=>s.id==='a'),false);
 // The root failed to record an erasure: the copy keeps it, so the stroke stays erased.
 f.hooks.failChange=true;assert.equal(f.store.commit({remove:['b']}),false);assert.ok(copyOf(f).deleted.includes('b'));
 assert.equal(f.store.list(binding).some(s=>s.id==='b'),false);
});
test('an old recovery copy full of strokes the root already holds is pruned on open; one with its own removeItem is removed',()=>{
 const f=fixture();f.store.commit({add:[stroke('a')]});
 f.memory.set(f.store.key,JSON.stringify({version:1,owner,records:f.data.scoreAnnotations.map(s=>structuredClone(s)),deleted:[]}));
 assert.equal(f.store.restore(),true);assert.deepEqual(copyOf(f).records,[]);assert.equal(f.store.list(binding).length,1);
 const g=fixture();g.options.storage.removeItem=k=>g.memory.delete(k);const store=Ink.create(g.options);store.commit({add:[stroke('x')]});
 assert.equal(g.memory.has(store.key),false);
});
test('two devices merge independent strokes even if song metadata was edited on the other device',()=>{
 const a=fixture(),b=fixture();a.store.commit({add:[stroke('a')]});b.store.commit({add:[stroke('b')]});b.data.songs[0].title='new title';b.data.songs[0].updatedAt=200;
 const merged=Merge.merge(a.data,b.data).data;assert.deepEqual(merged.scoreAnnotations.map(s=>s.id),['a','b']);assert.equal(merged.songs[0].title,'new title');
 assert.deepEqual(merged.lessons,a.data.lessons);assert.deepEqual(merged.practices,a.data.practices);
});
test('erase tombstones prevent resurrection from stale device data or recovery copies',()=>{
 const a=fixture(),b=fixture();a.store.commit({add:[stroke()]});b.store.commit({add:[stroke()]});a.store.commit({remove:['line']});
 const merged=Merge.merge(a.data,b.data).data;assert.deepEqual(merged.scoreAnnotations,[]);
 b.setData(merged);b.store.restore();assert.deepEqual(b.store.list(binding),[]);assert.deepEqual(JSON.parse([...b.memory.values()][0]).records,[]);
 assert.throws(()=>b.store.commit({add:[stroke()]}),{code:'binding'});
});
test('session and account changes stop old store writes; another account cannot read the ledger',()=>{
 const f=fixture();f.store.commit({add:[stroke()]});
 f.identity({owner,session:'session-b'});assert.throws(()=>f.store.list(binding),{code:'identity'});assert.throws(()=>f.store.commit({remove:['line']}),{code:'identity'});
 f.identity({owner:'bob',session:'session-b'});assert.deepEqual(Ink.create(f.options).list({...binding,ownerId:'bob'}),[]);
});
test('invalid or future journals are preserved instead of reset',()=>{
 for(const text of ['not JSON',JSON.stringify({version:2}),JSON.stringify({version:1,owner:'bob',records:[],deleted:[]})]){
  const f=fixture();f.memory.set(f.store.key,text);assert.throws(()=>f.store.restore(),{code:'corrupt'});assert.equal(f.memory.get(f.store.key),text);
 }
});
test('removed scores are not recreated by recovery and cannot receive new strokes',()=>{
 const f=fixture();f.hooks.failChange=true;f.store.commit({add:[stroke()]});f.hooks.failChange=false;f.data.songs[0].scores=[];
 f.store.restore();assert.equal(f.data.scoreAnnotations,undefined);assert.deepEqual(f.data.songs[0].scores,[]);
 assert.throws(()=>f.store.commit({add:[stroke('new')]}),{code:'binding'});
});
test('foreign originals and unsupported root formats fail without writes',()=>{
 const f=fixture();assert.throws(()=>f.store.commit({add:[stroke('other',{ownerId:'bob'})]}),{code:'binding'});
 f.data.scoreAnnotations={};assert.throws(()=>f.store.list(binding),{code:'corrupt'});assert.equal(f.memory.size,0);
});

test('explicit PDF deletion atomically removes its ink and recovery vectors while preserving other records',()=>{
 const f=fixture();f.store.commit({add:[stroke()]});const oldLessons=structuredClone(f.data.lessons),oldPractices=structuredClone(f.data.practices);
 assert.equal(f.store.removeScore(binding),true);assert.deepEqual(f.data.songs[0].scores,[]);assert.deepEqual(f.data.scoreAnnotations,[]);
 assert.deepEqual(JSON.parse([...f.memory.values()][0]).records,[]);assert.ok(f.data.deleted.scoreAnnotations.includes('line'));
 assert.deepEqual(f.data.lessons,oldLessons);assert.deepEqual(f.data.practices,oldPractices);
});

test('opacity remains backward compatible and is included in immutable stroke identity',()=>{
 const f=fixture(),old=stroke('old',{tool:'highlighter'});assert.equal(Ink.opacity(old),.28);assert.equal(Ink.opacity(stroke()),1);
 f.store.commit({add:[old,stroke('new',{opacity:.4})]});assert.equal(Ink.opacity(f.store.list(binding).find(s=>s.id==='new')),.4);
 assert.throws(()=>f.store.commit({add:[stroke('new',{opacity:.8})]}),{code:'conflict'});
 for(const opacity of [0,1.1,-1,NaN,'0.5'])assert.equal(Ink.valid(stroke('bad',{opacity})),false);
 assert.equal(Ink.valid(stroke('good',{opacity:.05})),true);
});

test('rectangle selection uses segment intersection and thickness, not only bounding boxes',()=>{
 const diagonal=stroke('a',{points:[[.1,.1,.3],[.9,.9,.8]]});
 assert.equal(Ink.inRect([diagonal],{x:.45,y:.45,w:.1,h:.1},2).length,1);
 assert.equal(Ink.inRect([diagonal],{x:.1,y:.8,w:.1,h:.1},2).length,0);
 assert.equal(Ink.inRect([diagonal],{x:.55,y:.55,w:-.1,h:-.1},2).length,1);
 assert.equal(Ink.inRect([stroke('dot',{points:[[.2,.2,.5]],width:.04})],{x:.21,y:.2,w:.01,h:.01},2).length,1);
});
test('group transforms preserve pressure, opacity, scope and inputs while translating and scaling uniformly',()=>{
 const rows=[stroke('a',{opacity:.6}),stroke('b',{tool:'highlighter',width:.02,points:[[.2,.4,.2],[.6,.5,.9]]})],before=structuredClone(rows),b=Ink.bounds(rows,2);
 const moved=Ink.transform(rows,{dx:.1,dy:.2},2);
 assert.deepEqual(rows,before);
 rows.forEach((s,i)=>{assert.equal(moved[i].ownerId,s.ownerId);assert.equal(moved[i].r2Key,s.r2Key);assert.equal(moved[i].opacity,s.opacity);assert.equal(moved[i].width,s.width);assert.equal(moved[i].points[0][2],s.points[0][2]);assert.ok(Math.abs(moved[i].points[0][0]-s.points[0][0]-.1)<.00001);});
 const scaled=Ink.transform(rows,{scale:1.5},2),bb=Ink.bounds(scaled,2);
 assert.ok(Math.abs(bb.w/b.w-1.5)<.0001);assert.ok(Math.abs(bb.h/b.h-1.5)<.0001);
 scaled.forEach((s,i)=>assert.ok(Math.abs(s.width/rows[i].width-1.5)<.0001));
});
test('transform bounds prevent leaving the page or invalid thickness, including dots and page edges',()=>{
 for(const rows of [[stroke()], [stroke('dot',{points:[[0,1,.5]]})], [stroke('wide',{width:.06,points:[[.05,.05,.5],[.95,.95,.5]]})]]){
  for(const options of [{dx:100,dy:-100},{scale:.00001},{scale:100}]){
   const result=Ink.transform(rows,options,1.333),b=Ink.bounds(result,1.333);
   assert.ok(result.every(Ink.valid));assert.ok(b.x>=-.00001&&b.y>=-.00001);assert.ok(b.x+b.w<=1.00001&&b.y+b.h<=1.00001);
  }
 }
 assert.throws(()=>Ink.transform([stroke()],{scale:NaN}),{code:'geometry'});
});
test('transformed immutable replacements recover atomically after root failure and keep unrelated records',()=>{
 const f=fixture(),original=stroke(),other=stroke('other',{page:2});f.store.commit({add:[original,other]});
 const replacement={...Ink.transform([original],{dx:.1},2)[0],id:'replacement'};
 f.hooks.failChange=true;assert.equal(f.store.commit({add:[replacement],remove:[original.id]}),false);
 assert.deepEqual(f.store.list(binding,1).map(s=>s.id),['replacement']);
 f.hooks.failChange=false;assert.equal(Ink.create(f.options).restore(),true);
 assert.deepEqual(f.store.list(binding).map(s=>s.id).sort(),['other','replacement']);
 assert.equal(f.data.lessons[0].note,'keep');assert.equal(f.data.practices[0].minutes,12);
});
/* 스티커 메모: one more record in the same list. */
const memo=(id='memo',extra={})=>({version:1,id,...binding,page:1,tool:'note',color:'#fbe88c',rect:[.1,.1,.235,.18],mode:'pen',createdAt:1,...extra});
test('a memo is a valid record; a bad rect, colour, mode, text or link key is refused and stroke rules are unchanged',()=>{
 assert.equal(Ink.valid(memo()),true);assert.equal(Ink.valid(memo('m',{mode:'text',text:'가'.repeat(Ink.NOTE_TEXT_MAX),note:'m'})),true);
 assert.equal(Ink.valid(stroke('on',{note:'memo'})),true);assert.equal(Ink.valid(stroke()),true);
 for(const bad of [{rect:[.1,.1,.2]},{rect:[.9,.1,.235,.18]},{rect:[.1,.9,.235,.18]},{rect:[-.01,.1,.2,.2]},{rect:[.1,.1,0,.2]},{rect:[.1,.1,.2,NaN]},{rect:'x'},{rect:undefined},
  {color:'yellow'},{color:'#ff'},{mode:'draw'},{mode:undefined},{text:1},{text:'x'.repeat(Ink.NOTE_TEXT_MAX+1)},{note:''},{note:{}},{page:0},{ownerId:'mallory'},{pdfHash:'bad'}])
  assert.equal(Ink.valid(memo('bad',bad)),false,JSON.stringify(bad));
 // A memo needs no width/points; a stroke still does, and a stroke cannot borrow the memo shape.
 for(const bad of [{width:undefined},{points:undefined},{note:''},{tool:'note'},{tool:'marker'}])assert.equal(Ink.valid(stroke('bad',bad)),false,JSON.stringify(bad));
 assert.equal(Ink.same(memo(),memo()),true);for(const change of [{text:'a'},{rect:[.1,.1,.2,.18]},{mode:'text'},{note:'k'},{color:'#fbcfe0'}])assert.equal(Ink.same(memo(),memo('memo',change)),false);
 assert.equal(Ink.same(stroke(),stroke('line',{note:'memo'})),false);assert.equal(Ink.opacity(memo()),1);
});
test('the eraser and the stroke selection never take a memo; a memo is found by its rect and its strokes by its key',()=>{
 const m=memo(),on=stroke('on',{note:'memo',points:[[.15,.15,.5],[.2,.2,.5]]}),off=stroke('off',{points:[[.6,.6,.5],[.7,.7,.5]]});
 assert.equal(Ink.hit(m,[.15,.15]),false);assert.deepEqual(Ink.inRect([m,on,off],{x:0,y:0,w:1,h:1}).map(s=>s.id),['on','off']);
 assert.equal(Ink.noteAt([m,on,off],[.2,.2]).id,'memo');assert.equal(Ink.noteAt([m,on,off],[.6,.6]),undefined);
 assert.equal(Ink.noteAt([m,memo('top',{rect:[.15,.15,.2,.2]})],[.2,.2]).id,'top');
 assert.deepEqual(Ink.linked([m,on,off],m).map(s=>s.id),['on']);
 // A moved copy keeps the key; a memo without `note` is linked by its id (the importer's shape).
 assert.deepEqual(Ink.linked([memo('copy',{note:'memo'}),on],memo('copy',{note:'memo'})).map(s=>s.id),['on']);
 // Two copies with one key (edited on two devices): neither takes the handwriting with it. Other pages are left alone.
 assert.deepEqual(Ink.linked([m,memo('twin',{note:'memo'}),on],m),[]);assert.deepEqual(Ink.linked([m,stroke('p2',{note:'memo',page:2})],m),[]);
});
test('a memo moves with the strokes written on it, stays inside the page and keeps its size; resizing has a smallest size',()=>{
 const m=memo(),on=stroke('on',{note:'memo',points:[[.15,.15,.5],[.2,.2,.5]]}),[a,b]=Ink.transform([m,on],{dx:.2,dy:.3},1.3);
 assert.deepEqual(a.rect,[.3,.4,.235,.18]);assert.deepEqual(b.points,[[.35,.45,.5],[.4,.5,.5]]);assert.equal(b.note,'memo');assert.ok(Ink.valid(a)&&Ink.valid(b));
 const [edge,carried]=Ink.transform([m,on],{dx:5,dy:5},1.3);
 assert.deepEqual(edge.rect,[.765,.82,.235,.18]);assert.ok(Math.abs(carried.points[0][0]-edge.rect[0]-.05)<1e-9);assert.ok(Ink.valid(edge));
 const box=Ink.bounds([m],1.3);assert.deepEqual([box.x,box.y,+box.w.toFixed(9),+box.h.toFixed(9)],[.1,.1,.235,.18]);
 assert.deepEqual(Ink.noteRect(.5,.5,.01,.01,2),[.5,.5,Ink.NOTE_SMALLEST,Ink.NOTE_SMALLEST/2]);
 assert.deepEqual(Ink.noteRect(.95,.95,.235,.18,1.3),[.765,.82,.235,.18]);assert.deepEqual(Ink.noteRect(-1,-1,3,3,1),[0,0,1,1]);
 for(const r of [Ink.noteRect(.5,.5,.01,.01,2),Ink.noteRect(.99999,.99999,.3,.3,1.41),Ink.noteRect(.123456789,.2,.333333333,.4444444,1.3)])assert.ok(Ink.valid(memo('r',{rect:r})),JSON.stringify(r));
});
test('memo text wraps at spaces where it can and anywhere otherwise, and stops at the line limit',()=>{
 const measure=t=>t.length;
 assert.deepEqual(Ink.noteLines('hello world this is\n가나다라마바사',5,measure),['hello','world','this','is','가나다라마','바사']);
 assert.deepEqual(Ink.noteLines('a\n\nb',5,measure),['a','','b']);assert.deepEqual(Ink.noteLines('',5,measure),['']);
 assert.equal(Ink.noteLines('x'.repeat(1000),5,measure,3).length,3);
 const layout=Ink.noteLayout(memo('t',{mode:'text',text:'가나다'}),1000,1300,{measureText:t=>({width:t.length*100})});
 assert.deepEqual([layout.x,layout.y,layout.w,layout.h],[100,130,235,234]);assert.equal(layout.lines.length,1);assert.equal(layout.lines[0].text,'가나다');
 assert.deepEqual(Ink.noteLayout(memo(),1000,1300,null).lines,[]);
});
test('memos are saved, listed, synced, tombstoned and restored like strokes; an edit is a new record',()=>{
 const a=fixture(),b=fixture(),m=memo(),on=stroke('on',{note:'memo',createdAt:2});
 assert.equal(a.store.commit({add:[m,on]}),true);
 assert.deepEqual(a.store.list(binding,1).map(s=>s.id),['memo','on']);assert.deepEqual(a.store.list(binding,1)[0].rect,m.rect);
 assert.deepEqual(JSON.parse([...a.memory.values()][0]).records,[]); // saved to the root: not kept a second time
 assert.throws(()=>a.store.commit({add:[memo('memo',{text:'changed'})]}),{code:'conflict'}); // never overwritten in place
 assert.throws(()=>a.store.commit({add:[memo('bad',{rect:[.9,.9,.5,.5]})]}),{code:'binding'});
 const edited=memo('memo-2',{note:'memo',mode:'text',text:'숨'});a.store.commit({add:[edited],remove:['memo']});
 b.store.commit({add:[stroke('b')]});
 const merged=Merge.merge(a.data,b.data).data;
 assert.deepEqual(merged.scoreAnnotations.map(s=>s.id).sort(),['b','memo-2','on']);assert.ok(merged.deleted.scoreAnnotations.includes('memo'));
 assert.deepEqual(merged.scoreAnnotations.find(s=>s.id==='memo-2').rect,m.rect);assert.equal(merged.scoreAnnotations.find(s=>s.id==='memo-2').text,'숨');
 b.setData(merged);assert.equal(b.store.restore(),true);
 assert.deepEqual(b.store.list(binding).map(s=>s.id).sort(),['b','memo-2','on']);
 assert.deepEqual(Ink.linked(b.store.list(binding),b.store.list(binding).find(Ink.isNote)).map(s=>s.id),['on']);
 // A reopened device restores the memo from its recovery copy when the shared save had failed.
 const c=fixture();c.hooks.failChange=true;assert.equal(c.store.commit({add:[m]}),false);c.hooks.failChange=false;
 assert.equal(Ink.create(c.options).restore(),true);assert.deepEqual(c.data.scoreAnnotations.map(s=>s.tool),['note']);
});
/* 악보 표기 (marks): strokes laid out from a preset, carrying their own look and what they are. */
const look=(extra={})=>({form:'symbol',shape:'v',color:'#7a32f5',width:.006,type:'pen',...extra});
const mark=(id,l,a,b,extra={})=>({version:1,id,...binding,page:1,...Ink.markStroke(l,a,b,4/3),mark:'breath',createdAt:1,...extra});
test('the four built-in looks lay out exactly as before: 숨표 V, 시작점 circle, 컷 band, 반복 bracket',()=>{
 const a=[.5,.5,.5],b=[.8,.6,.5],h=.017/(4/3),r=n=>Math.round(n*100000)/100000;
 assert.deepEqual(Ink.markStroke(look(),a,null,4/3),{tool:'pen',color:'#7a32f5',opacity:1,width:.006,points:[[.484,r(.5-h),.5],[.5,r(.5+h),.5],[.516,r(.5-h),.5]]});
 const circle=Ink.markStroke(look({shape:'circle'}),a,null,4/3);
 assert.equal(circle.points.length,21);assert.deepEqual(circle.points[0],[.518,.5,.5]);assert.deepEqual(circle.points[20],circle.points[0]);
 assert.deepEqual(Ink.markStroke(look({form:'cover',type:'highlighter',width:.04}),a,b,4/3),{tool:'highlighter',color:'#7a32f5',opacity:.25,width:.04,points:[[.5,.5,.5],[.8,.6,.5]]});
 assert.deepEqual(Ink.markStroke(look({form:'cover',type:'highlighter',width:.04}),a,null,4/3).points,[[.5,.5,.5],[.57,.5,.5]]); // a tap: the standard length
 const k=.023/(4/3);
 assert.deepEqual(Ink.markStroke(look({form:'bracket'}),a,b,4/3).points,[[.5,r(.5-k),.5],[.5,r(.5+k),.5],[.8,r(.6+k),.5],[.8,r(.6-k),.5]]);
});
test('every form is a valid ordinary stroke inside the page, so a client that knows nothing of marks draws it as it is',()=>{
 const forms=[look({shape:'comma'}),look({shape:'check'}),look({shape:'dot'}),look({shape:'triangle'}),look({shape:'star'}),look({shape:'diamond'}),look({shape:'circle'}),
  look({form:'line'}),look({form:'wave'}),look({form:'box'}),look({form:'cover',type:'highlighter',width:.04}),look({form:'bracket'})];
 for(const l of forms)for(const [a,b] of [[[.3,.4,.5],[.7,.45,.5]],[[.999,.001,.5],[0,1,.5]],[[.5,.5,.5],null]]){
  const row=mark('m',l,a,b),{mark:_,...plain}=row;
  assert.ok(Ink.valid(row),JSON.stringify([l,a,b]));assert.ok(Ink.valid(plain));
  assert.ok(['pen','highlighter'].includes(row.tool));assert.equal(row.glyph,undefined);assert.ok(row.points.every(p=>p.every(n=>n>=0&&n<=1)));
 }
 assert.equal(Ink.markStroke(look({form:'box'}),[.2,.2,.5],[.6,.5,.5],1).points.length,5);
 const wave=Ink.markStroke(look({form:'wave'}),[.2,.5,.5],[.5,.5,.5],1).points;
 assert.equal(wave.length,81);assert.deepEqual([wave[0],wave.at(-1)],[[.2,.5,.5],[.5,.5,.5]]);assert.ok(wave.some(p=>p[1]>.506)&&wave.some(p=>p[1]<.494));
 assert.ok(Ink.markStroke(look({form:'wave'}),[0,0,.5],[1,1,.5],1.4).points.length<=Ink.MAX_POINTS);
 // 점: one point whose thickness is its size; a see-through mark is a highlighter stroke.
 assert.deepEqual(Ink.markStroke(look({shape:'dot'}),[.5,.5,.5],null,1),{tool:'pen',color:'#7a32f5',opacity:1,width:.024,points:[[.5,.5,.5]]});
 assert.equal(Ink.opacity(mark('h',look({type:'highlighter'}),[.5,.5,.5],null)),.25);
});
test('typed characters are a one-point stroke with glyph and size: validated, measured, moved and scaled with the rest',()=>{
 const g=mark('g',look({shape:'text',text:'mf'}),[.5,.5,.5],null,{mark:'m-1'});
 assert.deepEqual([g.glyph,g.size,g.points,g.tool],['mf',.04,[[.5,.5,.5]],'pen']);assert.ok(Ink.valid(g));
 for(const bad of [{glyph:''},{glyph:'12345'},{glyph:'a b'},{glyph:5},{size:undefined},{size:.5},{size:0},{points:[[.1,.1,.5],[.2,.2,.5]]},{mark:''},{mark:7}])assert.equal(Ink.valid({...g,...bad}),false,JSON.stringify(bad));
 assert.equal(Ink.valid({...stroke('s'),size:.04}),false); // size only belongs to a glyph
 assert.ok(Ink.valid({...g,glyph:'가나다라'}));assert.ok(Ink.valid({...g,glyph:'𝆑𝆏'})); // counted in characters
 assert.equal(Ink.same(g,{...g}),true);assert.equal(Ink.same(g,{...g,glyph:'mp'}),false);assert.equal(Ink.same(g,{...g,mark:'start'}),false);assert.equal(Ink.same(g,{...g,size:.05}),false);
 // The letters, not the single point, are what the eraser and the selection find.
 assert.equal(Ink.hit(g,[.53,.5,.5],1,.001),true);assert.equal(Ink.hit(g,[.6,.5,.5],1,.001),false);
 assert.deepEqual(Ink.inRect([g],{x:.52,y:.49,w:.2,h:.02},1).map(s=>s.id),['g']);assert.deepEqual(Ink.inRect([g],{x:.56,y:.49,w:.2,h:.02},1),[]);
 const b=Ink.bounds([g],1);assert.ok(b.w>.07&&b.h>.04);
 const moved=Ink.transform([g],{dx:.1,dy:-.2},1)[0];assert.deepEqual([moved.points[0][0],moved.points[0][1],moved.size,moved.glyph,moved.mark],[.6,.3,.04,'mf','m-1']);
 assert.equal(Ink.transform([g],{scale:2},1)[0].size,.08);assert.equal(Ink.transform([g],{scale:100},1)[0].size<=Ink.GLYPH_MAX,true);assert.equal(Ink.transform([g],{scale:.01},1)[0].size,Ink.GLYPH_MIN);
 assert.deepEqual(Ink.glyphLayout(g,1000,1300),{text:'mf',x:500,y:650+40*.36,size:40,bold:1.5});
});
test('marks are saved, synced and restored like any stroke, with what they are',()=>{
 const a=fixture(),b=fixture(),rows=[mark('v',look(),[.3,.3,.5],null),mark('t',look({shape:'text',text:'A1'}),[.6,.6,.5],null,{mark:'m-9',createdAt:2})];
 assert.equal(a.store.commit({add:rows}),true);b.store.commit({add:[stroke('b')]});
 const merged=Merge.merge(a.data,b.data).data;b.setData(merged);assert.equal(b.store.restore(),true);
 assert.deepEqual(b.store.list(binding).map(s=>[s.id,s.mark,s.glyph]),[['b',undefined,undefined],['v','breath',undefined],['t','m-9','A1']]);
 assert.throws(()=>a.store.commit({add:[{...rows[0],mark:'cut'}]}),{code:'conflict'}); // never changed in place
});
/* 목표로 넣기: a memo's text as a list. */
test('memo lines become a list: one per line break, bullets, numbers and tick boxes stripped, blanks and repeats left out',()=>{
 assert.deepEqual(Ink.noteGoalLines('- 2절 숨 크게\n1. 박자  주의\n\n• [ ] 고음 힘 빼기\n(3) 끝음 길게\r\n2) 호흡\n2절 숨 크게\n   \n*\n① 가사 외우기\n- - 3번 반복'),
  ['2절 숨 크게','박자 주의','고음 힘 빼기','끝음 길게','호흡','가사 외우기','3번 반복']);
 // Numbers that belong to the sentence stay.
 assert.deepEqual(Ink.noteGoalLines('-5도 올리기\n1.5배 빠르게\n3번 반복\n2절부터'),['-5도 올리기','1.5배 빠르게','3번 반복','2절부터']);
 assert.deepEqual(Ink.noteGoalLines('-박자\n2.호흡'),['박자','호흡']);
 assert.deepEqual(Ink.noteGoalLines(''),[]);assert.deepEqual(Ink.noteGoalLines(undefined),[]);assert.deepEqual(Ink.noteGoalLines('\n \n-\n'),[]);
});
test('필기감: smooth and pressure strokes validate, draw as curves or a filled shape, and older strokes draw as before',()=>{
 const old=stroke('old',{points:[[.1,.1,.5],[.2,.3,.5],[.4,.2,.5]]});
 assert.deepEqual(Ink.strokeShape(old,1.5),{d:Ink.path(old,1.5),fill:false});
 const smooth={...old,id:'smooth',smooth:true},pressure={...old,id:'pressure',smooth:true,pressure:true};
 assert.equal(Ink.valid(smooth),true);assert.equal(Ink.valid(pressure),true);
 for(const bad of [{smooth:1},{smooth:false},{pressure:'yes'}])assert.equal(Ink.valid({...old,...bad}),false);
 assert.match(Ink.strokeShape(smooth,1).d,/^M100\.00 100\.00 L150\.00 200\.00 Q200\.00 300\.00 300\.00 250\.00 L400\.00 200\.00$/);
 const shape=Ink.strokeShape(pressure,1);assert.equal(shape.fill,true);assert.match(shape.d,/ A[\d.]+ [\d.]+ 0 0 0 /);
 // A copy that differs only in the flags is a different record.
 assert.equal(Ink.same(smooth,old),false);assert.equal(Ink.same(smooth,{...smooth}),true);
 // Harder pressure, wider line; one point is a dot.
 assert.ok(Ink.pressureWidth(.9)>Ink.pressureWidth(.33)&&Ink.pressureWidth(.33)>Ink.pressureWidth(.05));
 assert.match(Ink.outlinePath([[.5,.5,.5]],.004,1),/^M[\d. ]+a/);
});
test('필기감: a finished stroke keeps only the points that change it visibly, within the tolerance',()=>{
 const raw=Array.from({length:600},(_,i)=>{const t=i/599;return [.1+.8*t,.4+.05*Math.sin(t*12),.3+.4*t];});
 const kept=Ink.simplifyStroke(raw,{aspect:1.3,width:.004,pressure:true});
 assert.ok(kept.length<120&&kept.length>10,String(kept.length));assert.deepEqual(kept[0],raw[0]);assert.deepEqual(kept.at(-1),raw.at(-1));
 const straight=Array.from({length:50},(_,i)=>[i/49*.5,.2,.5]);assert.equal(Ink.simplifyStroke(straight).length,2);
 assert.equal(Ink.valid(stroke('s',{points:kept,smooth:true,pressure:true})),true);
});
test('a device full of duplicated strokes opens: duplicates are dropped first, then the root is saved',()=>{
 // One storage for the recovery copy and the root, with a size limit like Safari's.
 const memory=new Map(),limit={max:Infinity},used=()=>[...memory.values()].reduce((n,v)=>n+v.length,0);
 const storage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>{const before=memory.get(k);memory.set(k,v);if(used()>limit.max){before==null?memory.delete(k):memory.set(k,before);throw Object.assign(Error('full'),{name:'QuotaExceededError'});}},removeItem:k=>memory.delete(k)};
 let data={categories:[],songs:[{id:'song',title:'Song',scores:[{id:'score',r2Key:binding.r2Key}]}],lessons:[],practices:[],assignments:[]};
 const change=fn=>{const next=structuredClone(data);fn(next);try{storage.setItem('root',JSON.stringify(next));}catch{return false;}data=next;return true;};
 const store=Ink.create({storage,identity:()=>({owner,session:'s'}),getData:()=>data,change});
 const many=Array.from({length:40},(_,i)=>stroke('s'+i,{points:Array.from({length:60},(_,j)=>[j/60,i/40,.5])}));
 assert.equal(store.commit({add:many}),true);
 // An older version left every stroke in the recovery copy as well, and one more stroke the root never got.
 const extra=stroke('late');memory.set(store.key,JSON.stringify({version:1,owner,records:[...data.scoreAnnotations.map(s=>structuredClone(s)),extra],deleted:[]}));
 // The device is now full: saving the root with one more stroke does not fit while the duplicates are there.
 limit.max=used()+200;
 assert.equal(store.restore(),true);
 assert.ok(data.scoreAnnotations.some(s=>s.id==='late'));
 assert.deepEqual(JSON.parse(memory.get(store.key)||'{"records":[]}').records,[]);
});
test('붙여넣은 그림: a memo carries only the R2 key and size of its picture, never its bytes',()=>{
 const memo={version:1,id:'pic',...binding,page:1,tool:'note',color:'#ffffff',rect:[.1,.1,.3,.1],mode:'pen',note:'pic',createdAt:1};
 const pic={...memo,imageKey:Ink.pictureKey(owner,'scorepic-1'),imageW:400,imageH:200,imageBytes:5000};
 assert.equal(pic.imageKey,'u/alice/scorepic-1/original.png');assert.equal(Ink.valid(pic),true);assert.equal(Ink.isNote(pic),true);
 for(const bad of [{imageKey:'u/bob/scorepic-1/original.png'},{imageKey:'u/alice/score/original.pdf'},{imageKey:'u/alice/scorepic-1/original.jpg'},{imageKey:'data:image/png;base64,AAAA'},{imageW:Ink.PICTURE_SIDE+1},{imageH:0},{imageW:1.5},{imageBytes:Ink.PICTURE_BYTES+1},{imageBytes:undefined}])
  assert.equal(Ink.valid({...pic,...bad}),false,JSON.stringify(bad));
 assert.equal(Ink.valid({...memo,imageW:400}),false); // size without a picture
 assert.equal(Ink.same(pic,{...pic,imageKey:Ink.pictureKey(owner,'scorepic-2')}),false);
 // Moved or resized together with other rows it keeps its key, size and proportions.
 const [moved]=Ink.transform([pic],{dx:.1,dy:.1,scale:1.5},4/3);
 assert.equal(Ink.valid(moved),true);assert.equal(moved.imageKey,pic.imageKey);assert.ok(Math.abs(moved.rect[2]/moved.rect[3]-3)<1e-3);
 // Bytes never fit in the record: the R2 worker allows a scorepic PNG of at most 8 MB, the app keeps it at 4 MB.
 assert.ok(Ink.PICTURE_BYTES<=8*1024*1024);
});
test('an account with more than 10,000 erased strokes still saves ink: the recovery copy carries only erasures the root has not recorded',()=>{
 const f=fixture(),dead=Array.from({length:10050},(_,i)=>'erased-'+i),key='vzip_score_ink_v1:'+owner;
 const left=()=>{const c=JSON.parse(f.memory.get(key)||'{"records":[],"deleted":[]}');return [c.records.length,c.deleted.length];};
 f.setData({...f.data,deleted:{scoreAnnotations:dead}});
 // Before: every save copied the root's whole list into the recovery copy and was refused ('capacity') past 10,000.
 assert.equal(f.store.commit({add:[stroke('a')]}),true);
 assert.equal(f.store.commit({add:[stroke('b')],remove:['a']}),true);
 assert.deepEqual(f.data.scoreAnnotations.map(s=>s.id),['b']);
 assert.equal(f.data.deleted.scoreAnnotations.length,10051);assert.ok(f.data.deleted.scoreAnnotations.includes('a'));
 assert.deepEqual(left(),[0,0],'nothing left to recover once the root holds it');
 // The root cannot be saved: the copy keeps this device's new stroke and its new erasure, and none of the root's 10,051.
 f.hooks.failChange=true;
 assert.equal(f.store.commit({add:[stroke('c')],remove:['b']}),false);
 const copy=JSON.parse(f.memory.get(key));
 assert.deepEqual(copy.records.map(s=>s.id),['c']);assert.deepEqual(copy.deleted,['b']);
 assert.deepEqual(f.store.list(binding,1).map(s=>s.id),['c'],'an erased stroke stays erased, a root tombstone still hides its id');
 assert.equal(f.store.gone().has('erased-7'),true);assert.equal(f.store.gone().has('b'),true);
 // Next time the root can be saved, both reach it and the copy is emptied again.
 f.hooks.failChange=false;const next=Ink.create(f.options);
 assert.equal(next.restore(),true);
 assert.deepEqual(f.data.scoreAnnotations.map(s=>s.id),['c']);assert.ok(f.data.deleted.scoreAnnotations.includes('b'));
 assert.deepEqual(left(),[0,0]);
});
