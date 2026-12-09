/* 손글씨 인식 돕기 in the score viewer (app/ink-vision.js, app/ink-words-model.js, app/score-ink.js): the selection is
 * split into separate memos sent as separate PNG pictures with hints (레슨 단어, 내 단어장, the lyrics near the
 * measures), the question says "필기 그림 n장" and whether lyrics words go too, the result offers corrections to tap
 * (혹시 '롱톤'?) and other readings, and corrected words are learned into 내 단어장 only on 저장.
 * The server function is stubbed at the client's boundary, window.vzipCloudScoreVision (cloud-sync.js), with the
 * old reply {text, confidence} and the new one {text, confidence, alternatives}. All data here is invented.
 * Score fixture: tests/helpers/score-pdf-fixture.cjs (measures 4–5 on the second line of page 1). */
const {test,expect}=require('@playwright/test');
require('./legacy-session-mode.cjs')(test);
const F=require('./helpers/score-pdf-fixture.cjs');

/** The conversion with lyrics: measure 3 "노래", 4 "하늘", 5 "바람", 7 "멀리" (too far to be near 4–5). */
function lyricXml(){
 const lyric={3:'노래',4:'하늘',5:'바람',7:'멀리'};
 return F.musicxml().replace(/<measure number="(\d+)"([^>]*)>([\s\S]*?)<\/measure>/g,(all,n,attrs,body)=>lyric[n]?
  '<measure number="'+n+'"'+attrs+'>'+body.replace('</note>','<lyric number="1"><syllabic>single</syllabic><text>'+lyric[n]+'</text></lyric></note>')+'</measure>':all);
}
/** A memo of `letters` strokes, each 0.015 wide and 0.02 of the page high, side by side from x at y (page fractions). */
function memo(prefix,x,y,letters=4){
 return Array.from({length:letters},(_,i)=>({id:prefix+i,page:1,tool:'pen',color:'#2f54eb',width:.0012,points:[[x+i*.022,y,.5],[x+i*.022+.008,y+.02,.5],[x+i*.022+.015,y+.004,.5]]}));
}
// Memo A over measure 4 (left half of the second line), memo B over measure 5 (right half).
const ROWS=[...memo('a',.16,.505),...memo('b',.62,.505)];

/** replies: what the function answers, in the order it is asked ('fail' throws). */
async function setup(page,{conversion=lyricXml(),replies=[],words=null}={}){
 await F.setup(page,{conversion,rows:ROWS});
 if(words)await page.evaluate(w=>window.VZ.change(d=>{d.practicePlans.push({id:'ink-words',kind:'ink-words',v:1,words:w,updatedAt:10,future:{keep:true}});},{silent:true}),words);
 await page.evaluate(replies=>{window.__vision=[];window.vzipCloudScoreVision=async(mode,image,signal,hints)=>{
  if(!mode)return {available:true};
  const i=window.__vision.length;window.__vision.push({mode,type:String(image).slice(0,String(image).indexOf(',')+1),bytes:Math.floor((String(image).length-22)*3/4),hints});
  const r=replies[i]||{text:'',confidence:'low'};if(r==='fail')throw Error('손글씨 인식 요청에 실패했어요.');return r;
 };},replies);
}
async function open(page){
 const dialog=await F.open(page);
 await expect(dialog.locator('[data-ink-measure-sync]')).toHaveCount(1,{timeout:15000});
 await expect(dialog.locator('[data-stroke]')).toHaveCount(ROWS.length);
 return dialog;
}
/** The 선택 tool and a box from (x0, y0) to (x1, y1) in page fractions. */
async function select(page,dialog,[x0,y0],[x1,y1],count){
 await dialog.getByRole('button',{name:'선택',exact:true}).click();
 const r=await dialog.locator('[data-ink-svg]').boundingBox();
 await page.mouse.move(r.x+r.width*x0,r.y+r.height*y0);await page.mouse.down();
 await page.mouse.move(r.x+r.width*x1,r.y+r.height*y1,{steps:8});await page.mouse.up();
 await expect(dialog.locator('[data-ink-selection-count]')).toHaveText(count+'개 선택');
}
const ask=page=>page.getByRole('dialog',{name:'선택 영역 인식',exact:true});
const panel=dialog=>dialog.locator('[data-ink-vision-result]');
const inkWords=page=>page.evaluate(()=>(window.VZ.db.practicePlans||[]).find(p=>p.id==='ink-words')||null);
const shots=process.env.VZ_SHOTS;
if(shots)test.use({deviceScaleFactor:2}); // screenshots for the owner at the phone's real sharpness
test.afterEach(async({page})=>expect(page.__errors||[]).toEqual([]));

test('텍스트로 변환: two memos → two PNG pictures with hints; corrections offered, applied on a tap; learned only on 저장',async({page})=>{
 await setup(page,{replies:[{text:'롱돈 길게',confidence:'medium'},{text:'하놀 끝음',confidence:'high'}]});
 const dialog=await open(page);
 await select(page,dialog,[.12,.47],[.78,.56],8);
 await dialog.locator('[data-ink-selection-bar] [data-ink-recognize]').click();
 // The question says what goes: two pictures, the words, and the lyrics words near measures 4–5.
 await expect(ask(page)).toContainText('선택한 손글씨 획만 필기 그림 2장으로 Gemini·NVIDIA API에 보내 인식할까요?');
 await expect(ask(page)).toContainText('레슨 단어와 내 단어장, 이 마디 근처 가사 단어도 함께 보내요.');
 await expect(ask(page)).toContainText('결과는 확인 후 저장할 수 있어요.');
 expect(await page.evaluate(()=>window.__vision.length)).toBe(0);
 if(shots)await page.screenshot({path:shots+'/confirm.png'});
 await ask(page).getByRole('button',{name:'인식하기',exact:true}).click();
 const result=panel(dialog);await expect(result).toBeVisible();
 const sent=await page.evaluate(()=>window.__vision);
 expect(sent.map(v=>v.mode+':'+v.type)).toEqual(['handwriting:data:image/png;base64,','handwriting:data:image/png;base64,']);
 for(const v of sent){
  expect(v.bytes).toBeLessThan(440000);
  expect(v.hints.lyrics).toBe('노래 하늘 바람');               // measures 3–6: one either side of 4–5
  expect(v.hints.words.slice(0,3)).toEqual(['노래','하늘','바람']);
  expect(v.hints.words).toContain('롱톤');expect(v.hints.words.length).toBeLessThanOrEqual(60);
 }
 // The pictures: writing drawn large (each memo 4 letters ≈ 0.08 page wide → several hundred px).
 const sizes=await result.locator('[data-ink-words-pic]').evaluateAll(imgs=>imgs.map(i=>[i.naturalWidth,i.naturalHeight]));
 expect(sizes).toHaveLength(2);for(const [w,h] of sizes){expect(w).toBeGreaterThan(200);expect(h).toBeGreaterThanOrEqual(64);}
 const text=result.locator('[data-ink-vision-text]');
 await expect(text).toHaveValue('롱돈 길게\n하놀 끝음');
 // Unsure (medium): the doubtful words are marked; corrections from the vocal words and the lyrics.
 await expect(result.locator('[data-ink-words-marked] mark')).toHaveText(['롱돈','하놀']);
 const chips=result.locator('[data-ink-words-chips] button');
 await expect(chips).toHaveText(['혹시 ‘롱톤’?','혹시 ‘하늘’?']);
 expect(await inkWords(page)).toBe(null); // opening, recognising and showing write nothing
 if(shots){await result.scrollIntoViewIfNeeded();await page.screenshot({path:shots+'/result-chips.png'});}
 // A marked word: one tap selects it in the field to fix it.
 await result.locator('[data-ink-word-at]',{hasText:'하놀'}).click();
 await expect(text).toBeFocused();
 expect(await text.evaluate(t=>t.value.slice(t.selectionStart,t.selectionEnd))).toBe('하놀');
 // Never replaced by itself: only the tapped chip changes the text.
 await chips.filter({hasText:'롱톤'}).click();
 await expect(text).toHaveValue('롱톤 길게\n하놀 끝음');
 await expect(chips).toHaveText(['혹시 ‘하늘’?']);
 // The person corrects the rest by hand and adds a word of their own.
 await text.fill('롱톤 길게\n하늘 끝음 비성');
 await expect(chips).toHaveCount(0);
 expect(await inkWords(page)).toBe(null);
 await result.getByRole('button',{name:'텍스트 메모 저장',exact:true}).click();
 await expect(result).toBeHidden();
 // 롱톤 is a vocal word (not kept); 하늘 and 비성 were corrected by the person.
 expect(await inkWords(page)).toMatchObject({id:'ink-words',kind:'ink-words',v:1,words:['하늘','비성']});
});

test('new reply with alternatives (low): 다른 읽기 on a tap; 내 단어장 shows, removes and adds words; 닫기 writes nothing',async({page})=>{
 await setup(page,{words:['쥬발장','바람'],replies:[{text:'쥬발상 길게',confidence:'low',alternatives:['쥬발장 길게','주발장 길게']}]});
 const dialog=await open(page);
 await select(page,dialog,[.12,.47],[.3,.56],4);
 await dialog.locator('[data-ink-selection-bar] [data-ink-recognize]').click();
 await expect(ask(page)).toContainText('필기 그림 1장으로');
 await ask(page).getByRole('button',{name:'인식하기',exact:true}).click();
 const result=panel(dialog),text=result.locator('[data-ink-vision-text]');
 await expect(text).toHaveValue('쥬발상 길게');
 await expect(result.locator('[data-ink-vision-explanation]')).toContainText('인식이 불확실해요');
 await expect(result.locator('[data-ink-words-pic]')).toHaveCount(1);
 const chips=result.locator('[data-ink-words-chips] button');
 await expect(chips).toHaveText(['혹시 ‘쥬발장’?','다른 읽기: 쥬발장 길게','다른 읽기: 주발장 길게']);
 await chips.filter({hasText:'다른 읽기: 쥬발장 길게'}).click();
 await expect(text).toHaveValue('쥬발장 길게');
 // The reading it replaced is offered back.
 await expect(chips.filter({hasText:'다른 읽기: 쥬발상 길게'})).toHaveCount(1);
 // 내 단어장: shown on a tap, words removed and added one by one; the row keeps its unknown fields.
 const before=await inkWords(page);
 const openList=result.getByRole('button',{name:'내 단어장 보기 · 지우기 (2)'});
 await openList.click();
 const list=result.locator('[data-ink-words-list]');await expect(list).toBeVisible();
 await expect(list.locator('li span')).toHaveText(['쥬발장','바람']);
 expect(await inkWords(page)).toEqual(before); // opening the list writes nothing
 if(shots){await list.scrollIntoViewIfNeeded();await page.screenshot({path:shots+'/my-words.png'});}
 await list.getByRole('button',{name:'‘바람’ 지우기'}).click();
 await expect(list.locator('li span')).toHaveText(['쥬발장']);
 await list.getByLabel('내 단어장에 넣을 단어').fill('비성');await list.getByRole('button',{name:'넣기',exact:true}).click();
 await expect(list.locator('li span')).toHaveText(['비성','쥬발장']);
 const row=await inkWords(page);
 expect(row).toMatchObject({words:['비성','쥬발장'],future:{keep:true}});expect(row.updatedAt).toBeGreaterThan(10);
 // A word that is not 2–10 letters is not taken.
 await list.getByLabel('내 단어장에 넣을 단어').fill('1');await list.getByRole('button',{name:'넣기',exact:true}).click();
 expect((await inkWords(page)).words).toEqual(['비성','쥬발장']);
 // 닫기: the alternative chosen is not learned (nothing saved).
 await result.getByRole('button',{name:'닫기',exact:true}).click();await expect(result).toBeHidden();
 expect(await inkWords(page)).toEqual(row);
});

test('디렉션으로: the corrected words are learned when the 디렉션 is saved; 취소 on the question sends and writes nothing',async({page})=>{
 await setup(page,{replies:[{text:'롱돈 길게',confidence:'high'}]});
 const dialog=await open(page);
 await select(page,dialog,[.12,.47],[.3,.56],4);
 const bar=dialog.locator('[data-ink-selection-bar]');
 await bar.getByRole('button',{name:'디렉션으로',exact:true}).click();
 await expect(ask(page)).toContainText('필기 그림 1장으로');await expect(ask(page)).toContainText('이 마디 근처 가사 단어');
 await ask(page).getByRole('button',{name:'취소',exact:true}).click();
 let sheet=page.getByRole('dialog',{name:'디렉션 추가',exact:true});await expect(sheet).toBeVisible();
 expect(await page.evaluate(()=>window.__vision.length)).toBe(0);
 await sheet.locator('textarea[name=text]').fill('직접 쓴 쥬발장');await sheet.getByRole('button',{name:'저장'}).click();await expect(sheet).toHaveCount(0);
 expect(await inkWords(page)).toBe(null); // nothing was recognised: nothing to learn
 await bar.getByRole('button',{name:'디렉션으로',exact:true}).click();
 await ask(page).getByRole('button',{name:'인식하기',exact:true}).click();
 sheet=page.getByRole('dialog',{name:'디렉션 추가',exact:true});await expect(sheet).toBeVisible();
 await expect(sheet.locator('textarea[name=text]')).toHaveValue('롱돈 길게');
 await expect(sheet.getByLabel('시작 마디')).toHaveValue('4');
 expect(await inkWords(page)).toBe(null);
 await sheet.locator('textarea[name=text]').fill('롱톤 길게 쥬발장');
 await sheet.getByRole('button',{name:'저장'}).click();await expect(sheet).toHaveCount(0);
 expect((await inkWords(page)).words).toEqual(['쥬발장']);
});

test('no conversion: no lyrics go and the question does not mention them; a failed picture is said, the rest is shown',async({page})=>{
 await setup(page,{conversion:null,replies:['fail',{text:'하늘 끝음',confidence:'high'}]});
 const dialog=await F.open(page);await expect(dialog.locator('[data-stroke]')).toHaveCount(ROWS.length);
 await select(page,dialog,[.12,.47],[.78,.56],8);
 await dialog.locator('[data-ink-selection-bar] [data-ink-recognize]').click();
 await expect(ask(page)).toContainText('필기 그림 2장으로');
 await expect(ask(page)).toContainText('레슨 단어와 내 단어장도 함께 보내요.');
 await expect(ask(page)).not.toContainText('가사');
 await ask(page).getByRole('button',{name:'인식하기',exact:true}).click();
 const result=panel(dialog);await expect(result).toBeVisible();
 const sent=await page.evaluate(()=>window.__vision);
 expect(sent).toHaveLength(2);for(const v of sent){expect(v.hints.lyrics).toBeUndefined();expect(v.hints.words).toContain('롱톤');}
 await expect(result.locator('[data-ink-vision-text]')).toHaveValue('하늘 끝음');
 await expect(result.locator('[data-ink-words-failed]')).toHaveText('필기 그림 2장 중 1장은 인식하지 못했어요. 직접 적어 주세요.');
});

test('the song\'s typed lyrics help the corrections on the device (not sent); 44 px targets, no sideways scroll',async({page})=>{
 await setup(page,{conversion:null,replies:[{text:'푸른 하놀',confidence:'medium'}]});
 await page.evaluate(()=>window.VZ.change(d=>{d.songs[0].lyrics='푸른 하늘 아래\n노래해';},{silent:true}));
 const dialog=await F.open(page);await expect(dialog.locator('[data-stroke]')).toHaveCount(ROWS.length);
 await select(page,dialog,[.12,.47],[.3,.56],4);
 await dialog.locator('[data-ink-selection-bar] [data-ink-recognize]').click();
 await ask(page).getByRole('button',{name:'인식하기',exact:true}).click();
 const result=panel(dialog);await expect(result).toBeVisible();
 expect((await page.evaluate(()=>window.__vision))[0].hints.lyrics).toBeUndefined();
 expect(JSON.stringify((await page.evaluate(()=>window.__vision))[0].hints)).not.toContain('하늘');
 await expect(result.locator('[data-ink-words-chips] button')).toHaveText(['혹시 ‘하늘’?']);
 await result.getByRole('button',{name:/내 단어장 보기/}).click();
 for(const width of [375,390,820]){
  await page.setViewportSize({width,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  for(const b of await result.locator('.ink-chip,.ink-words-open,.ink-words-list button,.ink-words-add input').all()){if(!await b.isVisible())continue;const r=await b.boundingBox();expect(r.height).toBeGreaterThanOrEqual(43.5);}
 }
});
