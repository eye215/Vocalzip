// 베스트 테이크 후보 on the song (app/best-take-card.js; ranking app/best-take-model.js): 곡 상세 › 녹음 card (대표 테이크,
// up to three candidates with reasons and 1순위, 대표 테이크로 = the repertoire's existing takeId save, 듣고 고르기로 비교),
// 곡 분석 › 흐름 row, the empty state, no sideways overflow. Invented data only.
const {test,expect}=require('@playwright/test');
require('./legacy-session-mode.cjs')(test);
const KEY='vocal-zip_mvp_v1';
const initial=()=>({categories:[],songs:[{id:'song1',title:'This Is the Moment',show:'지킬 앤 하이드',lyrics:'보존할 가사'},{id:'song2',title:'On My Own',show:'레미제라블'}],lessons:[{id:'lesson1',date:'2026-11-01',songId:'song1',feedback:'기존 피드백'}],practices:[{id:'practice1',date:'2026-11-01',songId:'song1',minutes:30,memo:'기존 연습'}],assignments:[],comparisonReports:[]});
const sdk="window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:'archive-user',email:'test@example.invalid'}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{access_token:'test-token'}}})},from:table=>{const c={};let method='select';for(const k of ['select','eq','is','order','range','limit','in','upsert','update','delete','maybeSingle'])c[k]=()=>c;for(const k of ['upsert','update'])c[k]=v=>{method=k;if(table==='vocal_data'){(window.__archiveWrites||=[]).push(v.payload);window.__archiveRemote=v.payload}return c};c.then=r=>r({data:table==='vocal_data'&&method==='select'&&window.__archiveRemote?{payload:window.__archiveRemote,updated_at:null}:['update','upsert'].includes(method)?[{user_id:'archive-user'}]:[],error:null});return c},storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:'/file.wav'}})})}})};";
async function boot(page,{seed=initial()}={}){
 const errors=[];page.on('pageerror',e=>errors.push(e.message));page._errors=errors;
 await page.route('**/supabase.min.js',r=>r.fulfill({contentType:'application/javascript',body:sdk}));
 await page.route('**/r2-config.js*',r=>r.fulfill({contentType:'application/javascript',body:"window.VZIP_R2_ENDPOINT='';"}));
 await page.route('**/tus.min.js',r=>r.fulfill({contentType:'application/javascript',body:'window.tus={}'}));await page.route('**/*.supabase.co/**',r=>r.abort());
 await page.addInitScript(([key,data])=>{if(!sessionStorage.getItem('bestSeed')){localStorage.setItem(key,JSON.stringify(data));sessionStorage.setItem('bestSeed','1')}},[KEY,seed]);
 await page.goto('/#/songs');await expect(page.locator('#vzip-auth-screen')).toBeHidden();
 await expect(page.getByRole('link',{name:/^나의 공연/})).toBeVisible();
}
const db=page=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)),KEY);
/** Five takes of song1: four analysed (one with too little voice), one not analysed; t-pitch rated 5 by the person. */
async function takes(page,{analysed=true}={}){
 await page.evaluate(async analysed=>{
  const a=(into,wob,phrase,voiced=30)=>({v:2,metrics:{voicedSeconds:voiced,intonation:{meanAbsCents:into,notes:20},stability:{wobbleCents:wob,notes:10},breath:{medianPhrase:phrase}},confidence:{pitchConfidence:.95}});
  const put=(id,name,an,day,extra={})=>window.vzipStorePracticeMedia({id,name,songId:'song1',type:'audio/wav',durationSeconds:40,created:Date.UTC(2026,10,day,3),blob:new Blob(['x'],{type:'audio/wav'}),analysis:an,...extra});
  if(analysed){await put('t-ok','보통 테이크',a(20,10,3),12);await put('t-best','좋은 테이크',a(15,6,5),16);await put('t-pitch','음정 좋은 테이크',a(12,8,4),20,{rating:5});await put('t-weak','아쉬운 테이크',a(30,20,2),22);await put('t-short','짧은 테이크',a(1,1,9,6),24);}
  else await put('t-one','하나뿐인 테이크',a(12,8,4),20);
  await put('t-none','분석 전',null,25);
  VZ.media.invalidate();
 },analysed);
}
const card=page=>page.locator('[data-best-card]');
test.afterEach(async({page})=>expect(page._errors||[]).toEqual([]));

test('곡 상세 › 녹음: 베스트 테이크 후보 shows three takes with reasons; 대표 테이크로 saves the existing 대표 테이크',async({page})=>{
 await boot(page);await takes(page);
 await page.goto('/#/song/song1');
 const c=card(page);
 await expect(c).toBeVisible();
 await expect(c.locator('h2')).toHaveText('베스트 테이크 후보');
 // The card sits at the top of the 녹음 tab, above the list's own header.
 expect(await page.evaluate(()=>!!(document.querySelector('[data-best-card]').compareDocumentPosition(document.querySelector('.vz-song-section'))&Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
 const rows=c.locator('[data-best-row]');
 await expect(rows).toHaveCount(3);
 // t-pitch: best 음정 and 내 만족도 5 → 1순위. The short take (6 s of voice) and the unanalysed one are not suggested.
 expect(await rows.evaluateAll(r=>r.map(x=>x.dataset.bestRow))).toEqual(['t-pitch','t-best','t-ok']);
 // Only 1순위 is in view; the others wait under 후보 n개 더 보기, so the 녹음 list stays close.
 await expect(rows.first()).toBeVisible();await expect(rows.nth(1)).toBeHidden();
 await c.locator('[data-best-more] summary').click();
 await expect(c.locator('[data-best-more] summary')).toHaveText('후보 2개 더 보기');
 await expect(rows.nth(1)).toBeVisible();
 await expect(rows.first().locator('.vz-best-chip')).toHaveText('1순위');
 await expect(rows.first()).toContainText('11월 20일');
 await expect(rows.first().locator('.vz-best-why')).toHaveText('가까운 반음에 가장 가까워요 · 내 만족도 5');
 await expect(rows.nth(1).locator('.vz-best-why')).toContainText('소리가 가장 덜 흔들려요');
 await expect(c.locator('[data-best-rep]')).toHaveCount(0);
 await expect(c.locator('.vz-media-select')).toHaveCount(0);
 await expect(c.locator('[data-best-listen]')).toHaveAttribute('href','#/listen?song=song1');
 // The mini player opens in place (it does not leave for the 녹음 screen).
 await rows.first().locator('[data-toggle]').click();
 await expect(rows.first().locator('.media-open')).toBeVisible();
 await expect(page).toHaveURL(/#\/song\/song1$/);
 await rows.first().locator('[data-toggle]').click();
 // 대표 테이크로 → songs[].repertoire.takeId, the field the repertoire sheet saves. Nothing else is added.
 const before=await db(page);
 await c.locator('[data-best-set="t-best"]').click();
 await expect.poll(async()=>(await db(page)).songs[0].repertoire?.takeId).toBe('t-best');
 const after=await db(page);
 expect(Object.keys(after.songs[0]).sort()).toEqual([...new Set([...Object.keys(before.songs[0]),'repertoire','updatedAt'])].sort());   // VZ.change stamps updatedAt
 expect(after.songs[0].lyrics).toBe('보존할 가사');expect(after.practices).toEqual(before.practices);expect(after.comparisonReports).toEqual([]);
 // Now the 대표 테이크 is on top with its chip, the other candidates below.
 const rep=c.locator('[data-best-rep]');
 await expect(rep).toHaveAttribute('data-best-row','t-best');
 await expect(rep.locator('.vz-best-chip.is-rep')).toHaveText('대표');
 await expect(rep.locator('[data-best-set]')).toHaveCount(0);
 expect(await c.locator('[data-best-list] [data-best-row]').evaluateAll(r=>r.map(x=>x.dataset.bestRow))).toEqual(['t-pitch','t-ok','t-weak']);
 // The repertoire card above says the same take.
 await page.locator('[data-rep-toggle]').click();
 await expect(page.locator('[data-take-player]')).toContainText('좋은 테이크');
});

test('듣고 고르기 wins move a take up and are given as the reason; the repertoire sheet uses the same ranking',async({page})=>{
 const seed=initial();
 const v=(firstId,secondId,overall,n)=>({id:'listen:'+n,kind:'listen-verdict',v:1,songId:'song1',firstId,secondId,firstDate:'',secondDate:'',overall,tags:{},memo:'',judge:'me',blind:true,judgedDate:'2026-11-26',created:n});
 // Without verdicts t-pitch is first (see above); t-best heard better than it twice goes first.
 seed.comparisonReports=[v('t-best','t-pitch','first',1),v('t-best','t-pitch','first',2),v('t-ok','t-best','same',3)];
 await boot(page,{seed});await takes(page);
 await page.goto('/#/song/song1');
 const rows=card(page).locator('[data-best-row]');
 await expect(rows).toHaveCount(3);
 expect(await rows.evaluateAll(r=>r.map(x=>x.dataset.bestRow))).toEqual(['t-best','t-pitch','t-ok']);
 await expect(rows.first().locator('.vz-best-why')).toContainText('듣고 고르기에서 2번 이겼어요');
 await page.locator('[data-rep-toggle]').click();await page.locator('[data-take]').click();
 const sheet=page.locator('.archive-sheet [data-best-takes]');
 await expect(sheet.locator('[data-best-row]').first()).toHaveAttribute('data-best-row','t-best');
});

test('곡 분석 › 흐름: one row to the first candidate\'s 녹음 screen',async({page})=>{
 await boot(page);await takes(page);
 await page.goto('/#/growth-song/song1');
 const row=page.locator('[data-sa-panel="flow"] [data-sa-best]');
 await expect(row).toBeVisible();
 await expect(row).toContainText('베스트 후보 1순위 · 11월 20일');
 await expect(row).toContainText('가까운 반음에 가장 가까워요');
 await row.click();
 await expect(page).toHaveURL(/#\/take\/t-pitch$/);
});

test('fewer than two analysed takes: the card says when it will suggest, with 녹음 n개 분석하기',async({page})=>{
 await boot(page);await takes(page,{analysed:false});
 await page.goto('/#/song/song1');
 const c=card(page);
 await expect(c.locator('[data-best-empty]')).toContainText('분석한 녹음이 2개 넘게 모이면 추천해요');
 await expect(c.locator('[data-best-analyse]')).toHaveText('녹음 1개 분석하기');
 await expect(c.locator('[data-best-row]')).toHaveCount(0);
 await expect(c.locator('[data-best-listen]')).toHaveCount(0);
 // 곡 분석 shows its own empty card (no row).
 await page.goto('/#/growth-song/song1');
 await expect(page.locator('[data-sa-empty]')).toBeVisible();
 await expect(page.locator('[data-sa-best]')).toHaveCount(0);
 // A song without recordings has no card at all.
 await page.goto('/#/song/song2');
 await expect(page.locator('.vz-song-section')).toBeVisible();
 await expect(card(page)).toHaveCount(0);
});

for(const width of [320,390,430])test('베스트 테이크 후보: no sideways overflow at '+width+'px, 44px targets',async({page})=>{
 await page.setViewportSize({width,height:844});
 await boot(page);await takes(page);
 await page.goto('/#/song/song1');
 await card(page).locator('[data-best-more] summary').click();
 await page.locator('[data-best-set="t-best"]').click();
 await expect(card(page).locator('[data-best-rep]')).toBeVisible();
 await card(page).locator('[data-best-more] summary').click();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 const boxes=await card(page).evaluate(el=>[...el.querySelectorAll('button,a')].map(b=>{const r=b.getBoundingClientRect();return {h:Math.round(r.height),right:r.right}}));
 for(const b of boxes){expect(b.h).toBeGreaterThanOrEqual(44);expect(b.right).toBeLessThanOrEqual(width);}
 await page.goto('/#/growth-song/song1');
 await expect(page.locator('[data-sa-best]')).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
});
