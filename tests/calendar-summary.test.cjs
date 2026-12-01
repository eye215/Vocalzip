// 기록 › 📊 month summary (app/calendar-summary.js). Changed 2026-11-30 (Phase 1, T1-14 · T1-16, owner decision D2):
// the big numbers are now the home's — every practice record's actual minutes (트레이닝 too), deduped by id, deleted
// rows out — and 연습 n회 counts records with at least 1 minute. 곡 연습 time and 녹음 n개 are their own lines; a recording
// is no longer one 회 (before: song rows only, and an unlinked recording added 1회).
const test=require('node:test'),assert=require('node:assert/strict');
const {summarize,ranked,duration}=require('../app/calendar-summary.js');
test('month total is every practice record (training included); song time and recordings are separate lines',()=>{
 const db={practices:[{id:'p',date:'2026-11-01',songId:'a',minutes:10,mediaIds:['linked']},{id:'t',date:'2026-11-01',practiceMode:'training',minutes:100,mediaIds:['train']},{id:'old',date:'2026-10-31',minutes:30,mediaIds:['old']}],lessons:[{recordings:[{id:'lesson'}]}]};
 const media=[{id:'linked',songId:'a',durationSeconds:600},{id:'train',durationSeconds:600},{id:'lesson',songId:'a',durationSeconds:600},{id:'source',source:'lesson',durationSeconds:600},{id:'new',songId:'a',durationSeconds:30},{id:'new',songId:'a',durationSeconds:30},{id:'unknown',songId:'b',durationSeconds:NaN}];
 const before=JSON.stringify({db,media}),s=summarize(db,media,'2026-11',()=> '2026-11-02');
 assert.equal(s.minutes,110);assert.equal(s.count,2);assert.equal(s.songMinutes,10);assert.equal(s.recordings,6);assert.equal(s.unknown,0);
 // Rows are songs: a (its practice + 2 recordings, the lesson take is not a practice take), b (a recording only), 곡 미지정.
 assert.deepEqual(s.rows.map(r=>[r.id,r.minutes,r.count,r.recordings]).sort(),[['',0,0,1],['a',10,1,2],['b',0,0,1]]);
 assert.equal(JSON.stringify({db,media}),before); // read-only
 assert.equal(summarize(db,[], '2026-12',()=> '').count,0);
});
test('rank metric switches, top five is stable, and sub-minute durations are visible',()=>{
 const summary={rows:[{id:'a',minutes:30,count:1,recordings:0},{id:'b',minutes:5,count:4,recordings:0}]};
 assert.equal(ranked(summary,'minutes')[0].id,'a');assert.equal(ranked(summary,'count')[0].id,'b');
 assert.equal(duration(.5),'30초');assert.equal(duration(90),'1시간 30분');
 const six={rows:[1,2,3,4,5,6].map(n=>({id:String(n),minutes:n,count:1,recordings:0}))};
 assert.deepEqual(ranked(six).map(row=>row.id),['6','5','4','3','2']);
});
test('actual minutes only: an unconfirmed row and a recording length add nothing; they are not 회 either',()=>{
 const db={practices:[{id:'p',date:'2026-11-09',minutes:30,manualMinutes:25,songId:'a'},
 {id:'pending',date:'2026-11-09',minutes:80,manualMinutes:80,practiceTimeSource:'unconfirmed',songId:'a'}]};
 const s=summarize(db,[{id:'file',songId:'b',durationSeconds:36000},{id:'stage',occasion:'performance',durationSeconds:36000}],'2026-11',()=> '2026-11-09');
 assert.equal(s.minutes,25);assert.equal(s.count,1);assert.equal(s.unknown,1);assert.equal(s.recordings,2);
});
test('dedup by id, deleted rows out, under-1-minute rows not counted, later days not yet counted',()=>{
 const db={practices:[{id:'x',date:'2026-11-13',songId:'river',minutes:10,updatedAt:1},{id:'x',date:'2026-11-13',songId:'river',minutes:15,updatedAt:2},
  {id:'vc',date:'2026-11-13',practiceMode:'training',minutes:.5,manualMinutes:.5,voiceCheck:{v:1}},{id:'gone',date:'2026-11-13',songId:'river',minutes:60},
  {id:'later',date:'2026-11-20',songId:'river',minutes:20}],deleted:{practices:['gone']}};
 const s=summarize(db,[],'2026-11',()=> '','2026-11-13');
 assert.equal(s.minutes,15.5);assert.equal(s.count,1);assert.equal(s.songMinutes,15);
 assert.deepEqual(s.rows.map(r=>[r.id,r.minutes,r.count]),[['river',15,1]]);
 assert.equal(summarize(db,[],'2026-11',()=> '').minutes,35.5); // no today given: the whole month
});
test('home 40 = month 40 (song 10 on its own line) — the asis/03 §5.3 case',()=>{
 const db={practices:[{id:'s',date:'2026-11-24',songId:'oom',minutes:10},{id:'t',date:'2026-11-24',practiceMode:'training',categoryLabel:'롱톤',minutes:30}]};
 const s=summarize(db,[],'2026-11',()=> '','2026-11-30');
 assert.equal(s.minutes,40);assert.equal(s.songMinutes,10);assert.equal(s.count,2);
});
test('a retired automatic recording-time row (kept at 0 minutes by the 2026-11-30 hotfix) is not a 회, not a song row, and does not hide its day\'s take',()=>{
 const retired={id:'rec-time:2026-11-03:a',date:'2026-11-03',songId:'a',minutes:0,manualMinutes:0,mediaIds:[],practiceTimeSource:'auto-removed',autoRemoved:true};
 const retiredB={id:'rec-time:2026-11-05:b',date:'2026-11-05',songId:'b',minutes:0,manualMinutes:0,mediaIds:[],practiceTimeSource:'auto-removed',autoRemoved:true};
 const restored={id:'rec-time-r:2026-11-04:a',date:'2026-11-04',songId:'a',minutes:3,manualMinutes:3,mediaIds:['t4'],practiceTimeSource:'recording',restored:true};
 const s=summarize({practices:[retired,retiredB,restored]},[{id:'t3',songId:'a'},{id:'t4',songId:'a'}],'2026-11',m=>m.id==='t3'?'2026-11-03':'2026-11-04');
 // D2 (p1-time): a 회 is a practice record of >= 1 minute; recordings are their own line. 11/3's take still counts as a
 // recording of song a; the restored row holds 11/4's take and its 3 minutes; the retired rows add nothing anywhere.
 assert.equal(s.minutes,3);assert.equal(s.count,1);assert.equal(s.recordings,2);assert.equal(s.unknown,0);
 assert.deepEqual(s.rows,[{id:'a',minutes:3,count:1,recordings:2}]);
});
