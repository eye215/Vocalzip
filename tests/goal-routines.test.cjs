// 반복 목표: daily routine contract (future-only edits, typed minutes only, no double counting).
const test=require('node:test'),assert=require('node:assert/strict');
const R=require('../app/goal-routines.js'),Time=require('../app/practice-time-model.js');
let n=0;const uid=()=>'u'+(++n);
const base=()=>({dailyGoals:[{id:'g0',date:'2026-11-10',title:'어제 목표',source:'personal',completed:true}],practicePlans:[],practices:[],assignments:[{id:'a1',title:'립트릴',status:'active'}]});

test('create writes one goal per day with stable ids and leaves other goals alone',()=>{
  const db=base();const [id]=R.create(db,{titles:['립트릴 10분'],days:7,today:'2026-11-11',uid});
  const goals=R.goalsOf(db,id);
  assert.equal(goals.length,7);assert.equal(goals[0].date,'2026-11-11');assert.equal(goals[6].date,'2026-11-17');
  assert.ok(goals.every(g=>g.id===id+':'+g.date&&g.routine&&g.source==='personal'&&!g.completed));
  assert.deepEqual(db.dailyGoals[0],base().dailyGoals[0]);
  assert.equal(db.practicePlans[0].endDate,'2026-11-17');
  assert.throws(()=>R.create(base(),{titles:['x'],days:1,today:'2026-11-11',uid}),/2~60/);
  assert.throws(()=>R.create(base(),{titles:['x'],days:61,today:'2026-11-11',uid}),/2~60/);
  assert.throws(()=>R.create(base(),{titles:['  '],days:3,today:'2026-11-11',uid}),/1~200/);
});

test('rename and end change only today-unfinished and later days; the denominator keeps past days',()=>{
  const db=base();const [id]=R.create(db,{titles:['허밍'],days:5,today:'2026-11-09',uid});
  const g=d=>db.dailyGoals.find(x=>x.id===id+':'+d);
  g('2026-11-09').completed=true;g('2026-11-11').completed=true;
  assert.ok(R.rename(db,id,'허밍 15분','2026-11-11'));
  assert.equal(g('2026-11-09').title,'허밍');assert.equal(g('2026-11-10').title,'허밍');
  assert.equal(g('2026-11-11').title,'허밍','a completed goal keeps the title it was done under');
  assert.equal(g('2026-11-12').title,'허밍 15분');
  assert.deepEqual(R.progress(db,id,'2026-11-11'),{done:2,total:5,elapsed:3,missed:1});
  assert.ok(R.end(db,id,'2026-11-12'));
  assert.deepEqual(R.goalsOf(db,id).map(x=>x.date),['2026-11-09','2026-11-10','2026-11-11']);
  assert.deepEqual(R.progress(db,id,'2026-11-12'),{done:2,total:3,elapsed:3,missed:1});
  assert.equal(R.rename(db,id,'다시','2026-11-12'),false,'an ended routine cannot be edited');
  assert.equal(db.practicePlans[0].archived,true);
});

test('perform counts only typed minutes, once per goal, and links homework without finishing it',()=>{
  const db=base();
  db.dailyGoals.push({id:'h1',date:'2026-11-11',title:'립트릴',source:'homework',sourceId:'a1',completed:true});
  R.perform(db,'h1',{minutes:12,mediaIds:['m1','m1']});
  R.perform(db,'h1',{minutes:15,mediaIds:['m1']});
  assert.equal(db.practices.length,1);
  const p=db.practices[0];
  assert.equal(p.id,'goal:h1');assert.equal(p.manualMinutes,15);assert.deepEqual(p.mediaIds,['m1']);
  assert.deepEqual(p.completed,['a1']);assert.equal(p.goalSource,'homework');
  assert.equal(db.assignments[0].status,'active','homework completion stays the teacher/student decision');
  assert.equal(Time.entries(db.practices).reduce((s,e)=>s+e.minutes,0),15);
  R.perform(db,'h1',{minutes:null,mediaIds:['m2']});
  assert.equal(Time.entries(db.practices).reduce((s,e)=>s+e.minutes,0),0,'clearing the time stops counting it');
  assert.deepEqual(db.dailyGoals.find(g=>g.id==='h1').performance.mediaIds,['m2']);
});

test('perform without time adds no practice; unchecked goals and bad minutes are refused',()=>{
  const db=base();db.dailyGoals.push({id:'p1',date:'2026-11-11',title:'가사 읽기',source:'personal',completed:true},{id:'p2',date:'2026-11-11',title:'x',completed:false});
  R.perform(db,'p1',{minutes:'',mediaIds:['m9']});
  assert.equal(db.practices.length,0);assert.deepEqual(db.dailyGoals.find(g=>g.id==='p1').performance.mediaIds,['m9']);
  assert.throws(()=>R.perform(db,'p2',{minutes:5}),/완료한 목표/);
  assert.throws(()=>R.perform(db,'p1',{minutes:0}),/1~600/);
  assert.throws(()=>R.perform(db,'p1',{minutes:601}),/1~600/);
  assert.throws(()=>R.perform(db,'nope',{minutes:5}),/변경/);
});

test('otherMinutes shows time already saved by guided practice for the same homework',()=>{
  const db=base();const goal={id:'h1',date:'2026-11-11',sourceId:'a1'};
  db.practices.push({id:'guided:x',date:'2026-11-11',manualMinutes:4,completed:['a1']},{id:'other',date:'2026-11-10',manualMinutes:9,completed:['a1']});
  assert.equal(R.otherMinutes(db,goal),4);
});

// 완료 직후 시간 묻기 (2026-11-13): what the sheet opens with, and the time shown on the goal row.
test('titleMinutes reads only a duration that ends the goal text',()=>{
  for(const [text,minutes] of [['립트릴 (8분)',8],['허밍 5분',5],['고음 1시간 30분',90],['발성 (1시간)',60],['호흡 (8분) ',8],
    ['3분 지점부터 다시',null],['10분씩 3일',null],['가사 읽기',null],['쉬기 0분',null],['너무 긴 999분',null],['',null],[null,null]])
    assert.equal(R.titleMinutes(text),minutes,String(text));
});

test('suggestMinutes prefers the saved time, then the goal itself, then the last time for the same goal',()=>{
  const db=base();
  db.dailyGoals.push(
    {id:'r:10',date:'2026-11-10',title:'가사 읽기',source:'personal',sourceId:'routine:r',routineId:'routine:r',routine:true,completed:true},
    {id:'r:11',date:'2026-11-11',title:'가사 읽기',source:'personal',sourceId:'routine:r',routineId:'routine:r',routine:true,completed:true},
    {id:'h0',date:'2026-11-09',title:'립트릴',source:'homework',sourceId:'a1',completed:true},
    {id:'h1',date:'2026-11-11',title:'립트릴 다시',source:'homework',sourceId:'a1',completed:true},
    {id:'t1',date:'2026-11-11',title:'호흡 (8분)',source:'personal',completed:true},
    {id:'rec',date:'2026-11-11',title:'후렴 · 힘 빼기 · 10분씩 3일',source:'recommendation',sourceId:'rec:1',recommendation:{minutes:10},completed:true},
    {id:'new',date:'2026-11-11',title:'처음 하는 목표',source:'personal',completed:true});
  const goal=id=>db.dailyGoals.find(g=>g.id===id);
  assert.deepEqual(R.suggestMinutes(db,goal('new')),{minutes:null,from:''});
  assert.deepEqual(R.suggestMinutes(db,goal('t1')),{minutes:8,from:'goal'});
  assert.deepEqual(R.suggestMinutes(db,goal('rec')),{minutes:10,from:'goal'});
  assert.deepEqual(R.suggestMinutes(db,goal('r:11')),{minutes:null,from:''});
  // The same routine yesterday and the same homework two days ago were saved with a time.
  R.perform(db,'r:10',{minutes:7},1);R.perform(db,'h0',{minutes:25},2);
  assert.deepEqual(R.suggestMinutes(db,goal('r:11')),{minutes:7,from:'last'});
  assert.deepEqual(R.suggestMinutes(db,goal('h1')),{minutes:25,from:'last'});
  assert.deepEqual(R.suggestMinutes(db,goal('new')),{minutes:null,from:''},'another goal is never guessed from');
  // Its own saved time always wins, and a suggestion alone never creates practice time.
  const before=JSON.stringify(db);
  R.suggestMinutes(db,goal('t1'));assert.equal(JSON.stringify(db),before);
  R.perform(db,'t1',{minutes:12},3);
  assert.deepEqual(R.suggestMinutes(db,goal('t1')),{minutes:12,from:'saved'});
  assert.equal(R.savedMinutes(db,goal('t1')),12);assert.equal(R.savedMinutes(db,goal('new')),null);
  R.perform(db,'t1',{minutes:null},4);
  assert.equal(R.savedMinutes(db,goal('t1')),null,'a cleared time is not shown as saved');
  assert.deepEqual(R.suggestMinutes(db,goal('t1')),{minutes:8,from:'goal'});
});

test('suggestMinutes preselects nothing when another flow already recorded this goal\'s time; savedMinutes follows the practice row',()=>{
  const db=base();
  db.dailyGoals.push({id:'h1',date:'2026-11-11',title:'립트릴 (8분)',source:'homework',sourceId:'a1',completed:true});
  db.practices.push({id:'guided:x',date:'2026-11-11',manualMinutes:4,completed:['a1']});
  assert.deepEqual(R.suggestMinutes(db,db.dailyGoals.at(-1)),{minutes:null,from:''});
  // The counted time is the practice row 'goal:<id>' (one rule with practice-time-model): an unconfirmed row counts as none.
  db.practices.push({id:'goal:h1',date:'2026-11-11',manualMinutes:9,practiceTimeSource:'unconfirmed'});
  assert.equal(R.savedMinutes(db,db.dailyGoals.at(-1)),null);
  db.practices.at(-1).practiceTimeSource='goal';
  assert.equal(R.savedMinutes(db,db.dailyGoals.at(-1)),9);
});

// 목표에서 녹음 (2026-11-13): a recording is linked to the goal's record; time is written only by perform().
test('linkRecording links a take once without completing the goal or adding time; perform then keeps it',()=>{
  const db=base();
  db.dailyGoals.push({id:'h1',date:'2026-11-11',title:'립트릴',source:'homework',sourceId:'a1',completed:false});
  R.linkRecording(db,'h1','m1',1);R.linkRecording(db,'h1','m1',2);
  const goal=db.dailyGoals.at(-1);
  assert.deepEqual(goal.performance,{minutes:null,mediaIds:['m1'],at:2});
  assert.equal(goal.completed,false);assert.equal(db.practices.length,0,'no practice row, so no minutes and no homework repetition');
  assert.equal(Time.homeworkProgress(db,'a1').reps,0);
  assert.throws(()=>R.perform(db,'h1',{minutes:3,mediaIds:['m1']}),/완료한 목표/,'time needs the goal to be completed');
  // Completed with the take: one practice row with the minutes, the take once and one homework repetition.
  goal.completed=true;R.perform(db,'h1',{minutes:3,mediaIds:goal.performance.mediaIds},3);R.perform(db,'h1',{minutes:3,mediaIds:goal.performance.mediaIds},4);
  assert.deepEqual(db.practices.map(p=>[p.id,p.manualMinutes,p.mediaIds,p.completed]),[['goal:h1',3,['m1'],['a1']]]);
  assert.equal(Time.homeworkProgress(db,'a1').reps,1);
  // A later take for the same goal joins both the record and its practice row; the time stays as typed.
  R.linkRecording(db,'h1','m2',5);
  assert.deepEqual(goal.performance,{minutes:3,mediaIds:['m1','m2'],at:5});
  assert.deepEqual(db.practices[0].mediaIds,['m1','m2']);assert.equal(db.practices[0].manualMinutes,3);
  assert.equal(Time.entries(db.practices).reduce((s,e)=>s+e.minutes,0),3);assert.equal(Time.homeworkProgress(db,'a1').reps,1);
  assert.throws(()=>R.linkRecording(db,'nope','m1'),/변경/);assert.throws(()=>R.linkRecording(db,'h1',''),/녹음/);
});

test('recordingMinutes rounds a take up to whole minutes, at least 1',()=>{
  for(const [seconds,minutes] of [[0,1],[1.5,1],[60,1],[61,2],[170,3],[180,3],[3599,60],[99999,600],[undefined,1]])assert.equal(R.recordingMinutes(seconds),minutes,String(seconds));
});

// 녹음 자동으로 묶기 (2026-11-29): which goal a just-saved take of a song joins, and never a take already linked.
const T='2026-11-29';
const autoDb=()=>({dailyGoals:[],practices:[],practicePlans:[],assignments:[]});
const take=(over={})=>({mediaId:'m1',songId:'s1',date:T,today:T,...over});
test('autoLinkGoal: no goal for the song (or no song, or another day) links nothing',()=>{
  const db=autoDb();
  assert.equal(R.autoLinkGoal(db,take()),null,'no goal at all');
  db.dailyGoals.push({id:'g-other',date:T,title:'다른 곡',songId:'s2',completed:false},{id:'g-plain',date:T,title:'곡 없는 목표',completed:false},
    {id:'g-yday',date:'2026-11-28',title:'어제 목표',songId:'s1',completed:false});
  assert.equal(R.autoLinkGoal(db,take()),null,'only goals of another song, without a song, or of another day');
  db.dailyGoals.push({id:'g1',date:T,title:'후렴',songId:'s1',completed:false});
  assert.equal(R.autoLinkGoal(db,take({songId:''})),null,'a take without a song');
  assert.equal(R.autoLinkGoal(db,take({date:'2026-11-28'})),null,'a take of another day');
  assert.equal(R.autoLinkGoal(db,take({today:'2026-11-30',date:'2026-11-30'})),null,'today has no goal for the song');
  assert.equal(R.autoLinkGoal(db,take({mediaId:''})),null,'no recording');
  // A deleted goal (tombstone, or flagged) is not a goal any more.
  db.deleted={dailyGoals:['g1']};assert.equal(R.autoLinkGoal(db,take()),null);
});
test('autoLinkGoal: one goal of the song today is the one; linking it never checks it or adds time',()=>{
  const db=autoDb();db.dailyGoals.push({id:'g1',date:T,title:'후렴',songId:'s1',completed:false,order:0});
  const before=JSON.parse(JSON.stringify(db));
  const goal=R.autoLinkGoal(db,take());assert.equal(goal.id,'g1');
  assert.deepEqual(db,before,'choosing writes nothing');
  R.linkRecording(db,goal.id,'m1',5);
  assert.deepEqual(db.dailyGoals[0],{...before.dailyGoals[0],performance:{minutes:null,mediaIds:['m1'],at:5}});
  assert.equal(db.practices.length,0);assert.equal(Time.entries(db.practices).reduce((s,e)=>s+e.minutes,0),0);
  // Idempotent: the same take is now linked, so a second save (or the score viewer's event) does nothing.
  assert.equal(R.autoLinkGoal(db,take()),null);
});
test('autoLinkGoal: of two goals of the song, the first not done; when all are done, the one created last',()=>{
  const db=autoDb();
  db.dailyGoals.push({id:'a',date:T,title:'A',songId:'s1',completed:true,order:0,created:1},{id:'b',date:T,title:'B',songId:'s1',completed:false,order:2,created:2},
    {id:'c',date:T,title:'C',songId:'s1',completed:false,order:1,created:3});
  assert.equal(R.autoLinkGoal(db,take()).id,'c','the first not done in the goal order');
  db.dailyGoals.forEach(g=>g.completed=true);
  assert.equal(R.autoLinkGoal(db,take()).id,'c','all done: the one created last');
  db.dailyGoals.find(g=>g.id==='a').created=9;assert.equal(R.autoLinkGoal(db,take()).id,'a');
});
test('autoLinkGoal: a take already linked from a goal or by 오늘의 연습 (saved or in hand) stays where it is',()=>{
  const base=()=>{const db=autoDb();db.dailyGoals.push({id:'g1',date:T,title:'후렴',songId:'s1',completed:false});return db;};
  let db=base();db.dailyGoals.push({id:'g0',date:T,title:'다른 목표',completed:false,performance:{minutes:null,mediaIds:['m1'],at:1}});
  assert.equal(R.autoLinkGoal(db,take()),null,'linked to another goal');
  db=base();db.practices.push({id:'goal:g9',date:T,goalId:'g9',manualMinutes:5,mediaIds:['m1']});
  assert.equal(R.autoLinkGoal(db,take()),null,"in a goal's practice row");
  db=base();db.practices.push({id:'practice-set:r1:s3',date:T,practiceTimeSource:'practice-set',practiceSetId:'r1',minutes:0,mediaIds:['m1']});
  assert.equal(R.autoLinkGoal(db,take()),null,'linked by 오늘의 연습');
  db=base();assert.equal(R.autoLinkGoal(db,take({held:['m1']})),null,'held by the running 오늘의 연습');
  db=base();db.practices.push({id:'p1',date:T,practiceTimeSource:'manual',manualMinutes:10,mediaIds:['m1']});
  assert.equal(R.autoLinkGoal(db,take()),null,'in a practice record the person wrote');
  // The automatic 곡 녹음 → 연습 시간 row only counts the take's length: not a link.
  db=base();db.practices.push({id:'rec-time:'+T+':s1',date:T,songId:'s1',practiceTimeSource:'recording',minutes:1,manualMinutes:1,mediaIds:['m1']});
  assert.equal(R.autoLinkGoal(db,take()).id,'g1');
  // A deleted practice row no longer holds it.
  db=base();db.practices.push({id:'p1',date:T,manualMinutes:10,mediaIds:['m1']});db.deleted={practices:['p1']};
  assert.equal(R.autoLinkGoal(db,take()).id,'g1');
});
test('unlinkRecording removes only that link: a record made by the link goes, an earlier record keeps its time',()=>{
  const db=autoDb();db.dailyGoals.push({id:'g1',date:T,title:'후렴',songId:'s1',completed:false});
  const before=JSON.parse(JSON.stringify(db));
  R.linkRecording(db,'g1','m1',5);
  assert.equal(R.unlinkRecording(db,'g1','m1',{now:6,drop:true}),true);
  assert.deepEqual(db,before,'the goal is exactly as before the link');
  assert.equal(R.unlinkRecording(db,'g1','m1',{now:7,drop:true}),false,'nothing to undo twice');
  // A goal completed with time and another take: only this take leaves its record and its practice row.
  const done=autoDb();done.dailyGoals.push({id:'g2',date:T,title:'후렴',songId:'s1',completed:true});
  R.perform(done,'g2',{minutes:10,mediaIds:['m0']},1);R.linkRecording(done,'g2','m1',2);
  assert.equal(R.unlinkRecording(done,'g2','m1',{now:3,drop:false}),true);
  assert.deepEqual(done.dailyGoals[0].performance,{minutes:10,mediaIds:['m0'],at:3});
  assert.deepEqual(done.practices[0].mediaIds,['m0']);assert.equal(done.practices[0].manualMinutes,10);assert.equal(done.dailyGoals[0].completed,true);
  assert.equal(R.unlinkRecording(done,'nope','m0'),false);
});
test('preselectRecordings: today\'s unlinked takes of the goal\'s song made after its record was last saved',()=>{
  const db=autoDb(),goal={id:'g1',date:T,title:'후렴',songId:'s1',completed:true,performance:{minutes:5,mediaIds:['own'],at:100}};
  db.dailyGoals.push(goal,{id:'g2',date:T,title:'다른',completed:false,performance:{minutes:null,mediaIds:['other-goal'],at:1}});
  db.practices.push({id:'practice-set:r:s',date:T,practiceSetId:'r',mediaIds:['in-set']},{id:'rec-time:'+T+':s1',date:T,songId:'s1',practiceTimeSource:'recording',minutes:3,mediaIds:['new','auto']});
  const rec=(id,over={})=>({id,songId:'s1',date:T,created:200,source:'practice',...over});
  const files=[rec('new'),rec('auto'),rec('own'),rec('old',{created:50}),rec('other-goal'),rec('in-set'),rec('held'),rec('other-song',{songId:'s2'}),
    rec('yesterday',{date:'2026-11-28'}),rec('lesson',{source:'lesson'}),rec('lesson-kind',{category:'lesson'}),rec('stage',{occasion:'performance'})];
  assert.deepEqual(R.preselectRecordings(db,goal,files,{today:T,held:['held']}),['new','auto']);
  assert.deepEqual(R.preselectRecordings(db,{...goal,songId:''},files,{today:T}),[],'a goal without a song ticks nothing');
  assert.deepEqual(R.preselectRecordings(db,goal,files,{today:'2026-11-30'}),[],'only for today\'s goal');
});
test('recordingLink names the goal or practice that holds a recording; unlinkRecording also clears a row-only link',()=>{
  const db=autoDb();
  db.dailyGoals.push({id:'g1',date:T,title:'후렴',songId:'s1',completed:false,performance:{minutes:null,mediaIds:['m1'],at:1}},
    {id:'g2',date:T,title:'완료',completed:true});
  db.practices.push({id:'goal:g2',date:T,goalId:'g2',manualMinutes:5,mediaIds:['m2']},{id:'practice-set:r:s',date:T,practiceSetId:'r',mediaIds:['m3']},
    {id:'p1',date:T,practiceTimeSource:'manual',manualMinutes:10,mediaIds:['m4']},{id:'rec-time:'+T+':s1',date:T,songId:'s1',practiceTimeSource:'recording',minutes:1,mediaIds:['m5']});
  assert.equal(R.recordingLink(db,'m1').goal.id,'g1');
  assert.equal(R.recordingLink(db,'m2').goal.id,'g2','through the goal\'s practice row');
  assert.deepEqual([R.recordingLink(db,'m3').kind,R.recordingLink(db,'m3').record.id],['practice-set','practice-set:r:s']);
  assert.equal(R.recordingLink(db,'m4').kind,'practice');
  assert.equal(R.recordingLink(db,'m5'),null,'the automatic time row is not a link');
  assert.equal(R.recordingLink(db,'none'),null);assert.equal(R.recordingLink(db,''),null);
  db.deleted={dailyGoals:['g1']};assert.equal(R.recordingLink(db,'m1'),null,'a deleted goal holds nothing');
  // Only on the goal's row (its record lost the id): 빼기 clears the row; the time stays.
  assert.equal(R.unlinkRecording(db,'g2','m2',{now:9}),true);
  assert.deepEqual(db.practices[0].mediaIds,[]);assert.equal(db.practices[0].manualMinutes,5);assert.equal(db.dailyGoals[1].performance,undefined);
});
