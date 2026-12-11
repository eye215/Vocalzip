const {test,expect}=require('@playwright/test');
require('./legacy-session-mode.cjs')(test);
const KEY='vocal-zip_mvp_v1';
const initial=()=>({categories:[],songs:[{id:'song1',title:'This Is the Moment',show:'지킬 앤 하이드',lyrics:'보존할 가사'},{id:'song2',title:'On My Own',show:'레미제라블'}],lessons:[{id:'lesson1',date:'2026-11-01',songId:'song1',feedback:'기존 피드백'}],practices:[{id:'practice1',date:'2026-11-01',songId:'song1',minutes:30,memo:'기존 연습'}],assignments:[],comparisonReports:[]});
const sdk="window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:'archive-user',email:'test@example.invalid'}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{access_token:'test-token'}}})},from:table=>{const c={};let method='select';for(const k of ['select','eq','is','order','range','limit','in','upsert','update','delete','maybeSingle'])c[k]=()=>c;for(const k of ['upsert','update'])c[k]=v=>{method=k;if(table==='vocal_data'){(window.__archiveWrites||=[]).push(v.payload);window.__archiveRemote=v.payload}return c};c.then=r=>r({data:table==='vocal_data'&&method==='select'&&window.__archiveRemote?{payload:window.__archiveRemote,updated_at:null}:['update','upsert'].includes(method)?[{user_id:'archive-user'}]:[],error:null});return c},storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:'/file.wav'}})})}})};";
async function boot(page,{seed=initial(),remote=null}={}){
 const errors=[];page.on('pageerror',e=>errors.push(e.message));page._archiveErrors=errors;
 await page.route('**/supabase.min.js',r=>r.fulfill({contentType:'application/javascript',body:sdk}));
 await page.route('**/r2-config.js*',r=>r.fulfill({contentType:'application/javascript',body:"window.VZIP_R2_ENDPOINT='';"}));
 await page.route('**/tus.min.js',r=>r.fulfill({contentType:'application/javascript',body:'window.tus={}'}));await page.route('**/*.supabase.co/**',r=>r.abort());
 await page.addInitScript(([key,data,remote])=>{window.__archiveRemote=remote;if(!sessionStorage.getItem('archiveSeed')){localStorage.setItem(key,JSON.stringify(data));sessionStorage.setItem('archiveSeed','1')}},[KEY,seed,remote]);
 await page.goto('/#/songs');await expect(page.locator('#vzip-auth-screen')).toBeHidden();
 await expect(page.getByRole('link',{name:/^나의 공연/})).toBeVisible(); // 내 곡's 나의 공연 row (예정 · 지난 counts after the name)
}
const db=page=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)),KEY);
const dialog=page=>page.locator('.archive-sheet');
async function save(page){await dialog(page).getByRole('button',{name:'저장',exact:true}).click();await expect(dialog(page)).toHaveCount(0)}
async function newShow(page,title='지킬 앤 하이드'){
 await page.goto('/#/performances');await page.locator('[data-new-show]').click();
 await dialog(page).getByLabel('작품명',{exact:true}).fill(title);await dialog(page).getByLabel('공연 시작일',{exact:true}).fill('2026-11-01');await dialog(page).getByLabel('배역',{exact:true}).fill('지킬');
 await save(page);await expect(page.locator('[data-add-session]')).toBeVisible();return (await db(page)).performances.at(-1).id;
}
async function addSession(page,time,number){
 await page.locator('[data-add-session]').click();await dialog(page).getByLabel('시작 시간',{exact:true}).fill(time);await dialog(page).getByLabel('공연 회차',{exact:true}).fill(number);await dialog(page).getByLabel('해당 회차 출연',{exact:true}).selectOption('yes');await save(page);
}
test.afterEach(async({page})=>expect(page._archiveErrors||[]).toEqual([]));
test('A song keeps multiple AR links, including repeated URLs, across edit and reload',async({page})=>{
 await boot(page);await page.goto('/#/song/song1');
 await page.locator('[data-tab=ar]').click();
 // + opens the small AR link sheet (one link at a time), not the whole 곡 수정 sheet.
 for(const label of ['연습용','공연용']){
  await page.locator('[data-add-song-ar]').click();
  const link=page.locator('#song-ar-link');await expect(page.locator('#song-form')).toHaveCount(0);
  await link.getByLabel('이름 (선택)').fill(label);await link.locator('[name=url]').fill('https://example.com/ar');
  await page.locator('.sheet [form="song-ar-link"]').click();await expect(link).toHaveCount(0);
 }
 let form;
 await expect(page.locator('.vz-ar-list a')).toHaveCount(2);
 expect((await db(page)).songs[0].arLinks.map(x=>x.label)).toEqual(['연습용','공연용']);
 await page.reload();await page.locator('[data-tab=ar]').click();await expect(page.locator('.vz-ar-list a')).toHaveCount(2);
 await page.locator('[data-song-menu]').click();await page.locator('[data-e]').click();
 form=page.locator('#song-form');await form.locator('[data-ar-row]').first().locator('[data-remove-ar]').click();
 await expect(form.getByLabel('작품 / 아티스트')).toBeVisible();await form.getByLabel('작품 / 아티스트').fill('맘마미아');
 await page.locator('.sheet [form="song-form"]').click();
 await expect(page.locator('.vz-ar-list a')).toHaveCount(1);
 expect((await db(page)).songs[0].arLinks[0].label).toBe('공연용');
 expect((await db(page)).songs[0].show).toBe('맘마미아');
});
test('Song action menu keeps its dark surface and readable choices in a narrow web window',async({page})=>{
 await page.setViewportSize({width:500,height:890});
 await boot(page);
 await page.goto('/#/song/song1');
 await page.locator('[data-song-menu]').click();
 const menu=page.locator('.sheet-menu .sheet');
 const list=menu.locator('.list');
 await expect(menu).toBeVisible();
 await expect(list.getByRole('button',{name:'곡 정보 수정'})).toBeVisible();
 expect(await list.evaluate(el=>getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
 expect(await menu.evaluate(el=>getComputedStyle(el).backgroundColor)).toBe('rgba(54, 51, 59, 0.92)');
 await expect(menu).toContainText('나의 레퍼토리 설정');
 await expect(menu).toContainText('곡 삭제');
});
test('Library places filter and search above review, and keeps selection separate',async({page})=>{
 await boot(page);await page.goto('/#/library');
 await expect(page.locator('[data-kind]')).toBeHidden();await expect(page.locator('[data-song]')).toBeHidden();
 await expect(page.locator('.lib-tools [data-library-filter]')).toHaveAttribute('aria-pressed','false');
 await expect(page.locator('.lib-tools [data-library-search]')).toBeVisible();
 await page.locator('[data-library-filter]').click();await expect(page.locator('[data-filter-kind]')).toHaveCount(0); // 파일 형식: only when a stored recording is a video file
 await page.locator('[data-filter-song]').click();await page.locator('[data-choice=song1]').click();
 await expect(page.locator('[data-library-filter]')).toHaveAttribute('aria-pressed','true');
 await page.locator('[data-library-search]').click();await expect(page.getByRole('searchbox',{name:'전체 녹음 검색'})).toBeFocused();
 await expect(page.locator('[data-collection-search] button')).toHaveCount(0);
 // Set the keyboard height and measure in one step: the app re-reads the real (closed) keyboard after focus moves.
 expect(await page.locator('[data-collection-search]').evaluate(form=>{document.documentElement.style.setProperty('--kb','280px');return Math.round(innerHeight-form.getBoundingClientRect().bottom)})).toBe(290);
 await page.evaluate(()=>document.documentElement.style.removeProperty('--kb'));
 await page.getByRole('searchbox',{name:'전체 녹음 검색'}).fill('테스트');await expect(page.locator('[data-q]')).toHaveValue('');await page.getByRole('searchbox',{name:'전체 녹음 검색'}).press('Enter');
 await expect(page.locator('[data-q]')).toHaveValue('테스트');
 await expect(page.locator('[data-library-search]')).toHaveAttribute('aria-pressed','true');
 // v4: an applied search turns the icon itself purple — no dot.
 await expect(page.locator('[data-library-search]')).toHaveCSS('color','rgb(122, 50, 245)');
 expect(await page.locator('[data-library-search]').evaluate(el=>getComputedStyle(el,'::after').content)).toBe('none');
 await expect(page.locator('[data-library-filter]')).toHaveCSS('color','rgb(122, 50, 245)');
 await expect(page.locator('[data-library-filter] i')).toHaveClass(/ph-funnel/);
 await page.locator('[data-library-search]').click();await page.getByRole('searchbox',{name:'전체 녹음 검색'}).fill('');await page.getByRole('searchbox',{name:'전체 녹음 검색'}).press('Enter');
 await expect(page.locator('[data-library-search]')).toHaveAttribute('aria-pressed','false');
 expect(await page.locator('[data-library-search]').evaluate(el=>getComputedStyle(el,'::after').content)).toBe('none');
 await expect(page.locator('[data-library-search]')).toHaveCSS('color','rgb(102, 112, 133)'); // back to #667085
 await expect(page.locator('[data-select-mode]')).toBeVisible();
 await page.locator('[data-select-mode]').click();await page.locator('[data-lib-select-all]').click();
 await expect(page.locator('[data-lib-selected-count]')).toContainText('0개 선택');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
test('Lyrics cards preview saved text and edit each field on a form page',async({page})=>{
 const seed=initial();seed.songs[0].lyrics='첫 줄 가사\n둘째 줄 가사';seed.songs[0].translation='한글 해석이 길어질 때 카드의 오른쪽을 넘어가지 않고 말줄임으로 표시되는지 확인하는 문장입니다. '.repeat(4);
 await boot(page,{seed});await page.goto('/#/song/song1');await page.locator('[data-tab=lyrics]').click();
 await expect(page.locator('[data-lyric=lyrics]')).toContainText('첫 줄 가사 둘째 줄 가사');
 await expect(page.locator('[data-lyric=translation]')).toContainText('한글 해석이 길어질 때');
 expect(await page.locator('[data-lyric=translation]').evaluate(card=>{const preview=card.querySelector('.vz-lyric-preview'),box=card.getBoundingClientRect();return getComputedStyle(preview).textOverflow==='ellipsis'&&getComputedStyle(preview).whiteSpace==='nowrap'&&preview.scrollWidth>preview.clientWidth&&box.right<=innerWidth})).toBe(true);
 await expect(page.locator('[data-lyric=lyricNotes]')).toContainText('아직 적은 내용이 없어요');
 await page.locator('[data-lyric=lyricNotes]').click();await page.getByRole('textbox',{name:'발음 / 호흡 / 감정 메모'}).fill('후렴 전에 숨쉬기');
 await page.getByRole('dialog',{name:'발음 / 호흡 / 감정 메모'}).getByRole('button',{name:'저장'}).click();await expect(page.locator('[data-lyric=lyricNotes]')).toContainText('후렴 전에 숨쉬기');
 expect((await db(page)).songs[0].lyrics).toBe('첫 줄 가사\n둘째 줄 가사');expect((await db(page)).songs[0].lyricNotes).toBe('후렴 전에 숨쉬기');
});
test('a lyrics form page stays full screen while the keyboard is up and after it closes, whatever viewport values iOS leaves',async({page})=>{
 const seed=initial();seed.songs[0].lyrics='첫 줄 가사\n둘째 줄 가사';
 await boot(page,{seed});await page.goto('/#/song/song1');await page.locator('[data-tab=lyrics]').click();
 await page.locator('[data-lyric=lyrics]').click();
 const form=page.getByRole('dialog',{name:'가사 원문'}),field=page.getByRole('textbox',{name:'가사 원문'});
 await expect(field).toBeVisible();await field.focus();
 // Keyboard up (340px, with the viewport values iOS reports): the page neither moves nor shrinks; its body makes room.
 const open=await page.evaluate(()=>{const r=document.documentElement;r.style.setProperty('--vv-height','420px');r.style.setProperty('--vv-top','90px');r.style.setProperty('--kb','340px');r.classList.add('vz-keyboard-open');
  const back=document.querySelector('.sheet-back.sheet-page').getBoundingClientRect(),body=document.querySelector('.sheet-page .sheet-body');
  return {top:Math.round(back.top),height:Math.round(back.height),pad:parseFloat(getComputedStyle(body).paddingBottom)};});
 expect(open.top).toBe(0);expect(open.height).toBe(page.viewportSize().height);expect(open.pad).toBeGreaterThanOrEqual(340);
 // iOS sometimes never reports the keyboard closing: the values it left behind say "keyboard up, page is short".
 await page.evaluate(()=>{const r=document.documentElement;r.style.setProperty('--vv-height','420px');r.style.setProperty('--vv-top','90px');r.style.setProperty('--kb','340px');r.classList.add('vz-keyboard-open');});
 await field.blur();
 await expect(page.locator('html')).not.toHaveClass(/vz-keyboard-open/);
 const box=await page.locator('.sheet-back.sheet-page').boundingBox(),vh=page.viewportSize().height;
 expect(Math.round(box.y)).toBe(0);expect(Math.round(box.height)).toBe(vh); // the song page behind never shows above or below
 await expect(form.getByRole('button',{name:'저장'})).toBeVisible();
});
test('Repertoire persists metadata ratings keys and filters without rewriting original records',async({page})=>{
 await boot(page);await page.goto('/#/song/song1');await expect(page.locator('[data-repertoire]')).toContainText('나의 레퍼토리');
 // The panel is one summary card; its rows (상태 · 숙련도 · 키 정보 · 메모) open under it and stay open while saving.
 await expect(page.locator('[data-repertoire] .archive-song-row').first()).toBeHidden();await page.locator('[data-rep-toggle]').click();
 expect(await page.locator('[data-repertoire] .archive-song-row').count()).toBe(4);await expect(page.locator('[data-repertoire] .archive-song-take')).toBeVisible();await expect(page.locator('[data-repertoire]')).not.toContainText('공연 이력');await page.locator('[data-rep=status]').click();await dialog(page).getByLabel('상태',{exact:true}).selectOption('ready');await save(page);
 await page.locator('[data-rep=skills]').click();await dialog(page).getByLabel('가사 암보',{exact:true}).selectOption('5');await dialog(page).getByLabel('전체 완성도',{exact:true}).selectOption('4');await save(page);
 await page.locator('[data-rep=keys]').click();await dialog(page).getByLabel('원키',{exact:true}).fill('Db');await dialog(page).getByLabel('연습 키',{exact:true}).fill('C');await save(page);
 await page.reload();await expect(page.locator('[data-repertoire]')).toContainText('4.5/5');await expect(page.locator('[data-repertoire]')).toContainText('원키 Db');
 const data=await db(page);expect(data.songs[0].id).toBe('song1');expect(data.songs[0].lyrics).toBe('보존할 가사');expect(data.practices).toEqual(initial().practices);expect(data.lessons).toEqual(initial().lessons);
 await page.goto('/#/songs');await page.locator('[data-song-filter]').click();await page.locator('[data-filter-status]').click();await page.locator('[data-choice=ready]').click();await expect(page.locator('[data-l] a')).toHaveCount(1);await expect(page.locator('[data-song-filter]')).toHaveAttribute('aria-pressed','true');
 await page.locator('[data-song-search]').click();await expect(page.getByRole('searchbox',{name:'곡 검색',exact:true})).toBeFocused();await page.getByRole('searchbox',{name:'곡 검색',exact:true}).fill('지킬');await expect(page.locator('[data-l] a')).toHaveCount(1);await page.getByRole('searchbox',{name:'곡 검색',exact:true}).press('Enter');await expect(page.locator('[data-l]')).toContainText('This Is the Moment');await expect(page.locator('[data-song-search]')).toHaveCSS('color','rgb(122, 50, 245)');expect(await page.locator('[data-song-search]').evaluate(el=>getComputedStyle(el,'::after').content)).toBe('none');await expect(page.locator('[data-song-filter]')).toHaveCSS('color','rgb(122, 50, 245)');
 await page.locator('[data-song-filter]').click();await page.locator('[data-filter-sort]').click();await page.getByRole('button',{name:'숙련도순',exact:true}).click();await expect(page.locator('[data-l]')).toContainText('공연 가능');
});
// A press that starts before a redraw of the screen and ends after it is dropped (the button under the finger is
// replaced), which is how "회차 추가" right after 저장 now and then did nothing in WebKit. The refresh that waited for
// an open sheet therefore runs once: not again 50 ms later when the caller already redrew after closing.
test('A refresh that waited for a sheet runs once after it closes, not again when the caller already redrew',async({page})=>{
 await boot(page);await page.goto('/#/performances');await expect(page.locator('[data-new-show]')).toBeVisible();
 const draws=await page.evaluate(async()=>{
  let n=0;const render=VZ.render;VZ.render=function(){n++;return render.apply(this,arguments)};
  // The waiting refresh is a 50 ms timer in VZ.sheet's close: give it four times that before counting.
  const settled=async()=>{await new Promise(r=>setTimeout(r,200));const count=n;n=0;return count};
  try{
   let sheet=VZ.sheet({title:'확인',body:'<p>내용</p>'});VZ.softRender();const whileOpen=n;   // waits for the sheet
   sheet.close();const alone=await settled();                                               // nobody else redraws: once
   sheet=VZ.sheet({title:'확인',body:'<p>내용</p>'});VZ.softRender();sheet.close();VZ.softRender(); // a save sheet: close, then redraw
   return {whileOpen,alone,withCaller:await settled()};
  }finally{VZ.render=render}
 });
 expect(draws).toEqual({whileOpen:0,alone:1,withCaller:1});
});
test('Performance CRUD, distinct sessions, bidirectional song links and safe deletion',async({page})=>{
 await boot(page);const id=await newShow(page);await addSession(page,'14:00','1');await addSession(page,'19:00','2');
 await page.locator('[data-edit-session]').first().click();await dialog(page).getByLabel('시작 시간',{exact:true}).fill('15:00');await save(page);expect((await db(page)).performances[0].sessions.some(s=>s.time==='15:00')).toBe(true);
 await page.locator('[data-link-songs]').click();await dialog(page).getByRole('searchbox',{name:'공연곡 검색'}).fill('moment');await dialog(page).getByLabel('연결할 기존 곡',{exact:true}).selectOption('song1');await dialog(page).getByLabel('공연 당시 키',{exact:true}).fill('D');await save(page);
 await page.reload();expect((await db(page)).performances[0].sessions).toHaveLength(2);
 await page.goto('/#/song/song1');await expect(page.locator('[data-repertoire]')).not.toContainText('공연 이력');await page.locator('[data-tab=timeline]').click();await expect(page.locator('[data-body]')).toContainText('지킬 앤 하이드');
 const id2=await newShow(page,'두 번째 공연');await page.locator('[data-link-songs]').click();await dialog(page).getByLabel('연결할 기존 곡',{exact:true}).selectOption('song1');await save(page);
 expect((await db(page)).songs).toHaveLength(2);
 await page.goto('/#/show/'+id);await page.locator('[data-edit-show]').click();await dialog(page).getByLabel('공연 후기·개인 메모',{exact:true}).fill('첫 무대');await save(page);
 await page.goto('/#/performances');await expect(page.locator('.archive-performance-stats')).toContainText('2 출연');
 await page.goto('/#/show/'+id2);await page.locator('[data-delete-show]').click();await page.locator('.sheet [data-ok]').click();await expect(page.locator('[data-new-show]')).toBeVisible();
 const state=await db(page);expect(state.performances).toHaveLength(1);expect(state.songs).toHaveLength(2);expect(state.lessons).toEqual(initial().lessons);
 await page.goto('/#/song/song1');await page.locator('[data-song-menu]').click();await page.locator('[data-d]').click();await page.locator('.sheet [data-ok]').click();
 await page.goto('/#/show/'+id);await expect(page.locator('.archive-page')).toContainText('This Is the Moment (연결 해제됨)');expect((await db(page)).practices).toEqual(initial().practices);
});
test('Representative take references the original file and deletion clears only its reference',async({page})=>{
 await boot(page);await page.evaluate(async()=>{
  const bytes=new Uint8Array(44+16000*2*3),view=new DataView(bytes.buffer),write=(at,value)=>{for(let i=0;i<value.length;i++)bytes[at+i]=value.charCodeAt(i)};
  write(0,'RIFF');view.setUint32(4,bytes.length-8,true);write(8,'WAVE');write(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,16000,true);view.setUint32(28,32000,true);view.setUint16(32,2,true);view.setUint16(34,16,true);write(36,'data');view.setUint32(40,bytes.length-44,true);
  await window.vzipStorePracticeMedia({id:'take1',name:'대표 녹음',songId:'song1',type:'audio/wav',durationSeconds:3,created:Date.now(),blob:new Blob([bytes],{type:'audio/wav'})});VZ.media.invalidate();
 });
 await page.goto('/#/song/song1');await page.locator('[data-rep-toggle]').click();await page.locator('[data-take]').click();await dialog(page).getByLabel('기존 녹음',{exact:true}).selectOption('take1');
 // A background refresh can drop the kept list while the sheet is open (seen intermittently on WebKit): the take must still show.
 await page.evaluate(()=>VZ.media.invalidate());await save(page);
 await expect(page.locator('[data-take-player]')).toContainText('대표 녹음');expect((await page.evaluate(()=>vzipReadMedia())).length).toBe(1);
 await page.locator('[data-take-player] [data-toggle]').click();
 await expect.poll(()=>page.locator('[data-take-player] .media-open').evaluate(el=>el._player?.el?.currentTime||0)).toBeGreaterThan(0);
 await page.locator('[data-take-player] [data-toggle]').click();
 await page.evaluate(()=>VZ.change(d=>VzipDataMerge.deleteMedia(d,'take1')));
 expect((await db(page)).songs[0].repertoire.takeId).toBe('');expect((await db(page)).songs[0].lyrics).toBe('보존할 가사');
});
test('Performance upload retries preserve video bytes and isolate metadata from recordings',async({page})=>{
 await boot(page);const id=await newShow(page);await page.evaluate(()=>{
  window.__archiveUploads=[];let attempt=0;
  window.VzipR2={configured:()=>true,ready:async()=>true,upload:async(file,opts)=>{window.__archiveUploads.push({name:file.name,type:opts.type,purpose:opts.purpose,size:file.size});if(++attempt===1)throw Error('테스트 네트워크 중단');return {key:'u/archive-user/'+opts.mediaId+'/original.mp4',size:file.size}},remove:async()=>{},url:async()=>'/test-poster'};
 });
 await page.getByRole('button',{name:'자료 업로드',exact:true}).click();await dialog(page).locator('[data-files]').setInputFiles({name:'공연.mp4',mimeType:'video/mp4',buffer:Buffer.from('original video bytes')});
 await dialog(page).locator('[data-upload]').click();await expect(dialog(page)).toContainText('네트워크 중단');await dialog(page).locator('[data-upload]').click();await expect(dialog(page)).toContainText('저장 완료');
 await dialog(page).getByRole('button',{name:'돌아가기',exact:true}).click();await expect(page.locator('[data-show-assets]')).toContainText('공연.mp4');
 const data=await db(page);expect(data.performances[0].assets[0].type).toBe('video/mp4');expect(await page.evaluate(()=>vzipReadMedia())).toHaveLength(0);
 expect(await page.evaluate(()=>window.__archiveUploads.at(-1))).toMatchObject({type:'video/mp4',purpose:'performance',size:20});
 await page.getByRole('button',{name:'자료 삭제',exact:true}).click();await page.locator('.sheet [data-ok]').click();await expect(page.locator('.archive-asset')).toHaveCount(0);
 await page.evaluate(()=>{window.vzipCloudUserId=()=> 'another-user';VZ.render()});await expect(page.locator('#view')).toContainText('로그인 계정을 확인');expect((await db(page)).performances[0].id).toBe(id);
});
test('Archive sheets preserve unsaved inputs and fit phone width',async({page})=>{
 await boot(page);await page.goto('/#/performances');await page.locator('[data-new-show]').click();await dialog(page).getByLabel('작품명',{exact:true}).fill('저장 전 제목');
 // The question comes in the app's own popup (no native confirm).
 const ask=page.getByRole('dialog',{name:'작성 중인 내용이 있어요',exact:true});let native=0;page.on('dialog',d=>{native++;d.dismiss()});
 await dialog(page).getByRole('button',{name:'돌아가기',exact:true}).click();await ask.getByRole('button',{name:'계속 작성',exact:true}).click();await expect(ask).toHaveCount(0);await expect(dialog(page).getByLabel('작품명',{exact:true})).toHaveValue('저장 전 제목');
 for(const width of [320,390]){await page.setViewportSize({width,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);expect(await dialog(page).evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true)}
 await dialog(page).getByRole('button',{name:'돌아가기',exact:true}).click();await expect(ask).toHaveCount(1);await ask.getByRole('button',{name:'닫기',exact:true}).click();await expect(dialog(page)).toHaveCount(0);expect((await db(page)).performances||[]).toHaveLength(0);expect(native).toBe(0);
});

test('Changing account while deletion confirmation is open preserves the original session',async({page})=>{
 await boot(page);await newShow(page);await addSession(page,'14:00','1');
 await page.locator('[data-delete-session]').click();
 await page.evaluate(()=>{window.vzipCloudUserId=()=> 'another-user'});
 await page.locator('.sheet [data-ok]').click();
 expect((await db(page)).performances[0].sessions).toHaveLength(1);
});

test('Cloud writes exclude another account archive while preserving its unsynced device copy',async({page})=>{
 const seed=initial(),remote=initial();
 seed.performances=[{id:'foreign-show',ownerId:'another-user',title:'비공개 미동기화 공연',start:'2026-10-01',sessions:[],songLinks:[],assets:[]}];
 seed.songs[0].repertoire={ownerId:'another-user',status:'ready',memo:'기기 보관'};
 remote.performances=[{id:'remote-show',ownerId:'archive-user',title:'원격 공연',start:'2026-11-01',sessions:[],songLinks:[],assets:[]}];
 await boot(page,{seed,remote});
 await expect.poll(()=>page.evaluate(()=>window.__archiveWrites?.length||0)).toBeGreaterThan(0);
 const local=await db(page),out=await page.evaluate(()=>window.__archiveWrites.at(-1));
 expect(local.performances.map(p=>p.id).sort()).toEqual(['foreign-show','remote-show']);
 expect(local.songs[0].repertoire.memo).toBe('기기 보관');
 expect(out.performances.map(p=>p.id)).toEqual(['remote-show']);expect(out.songs[0].repertoire).toBeUndefined();
 await page.goto('/#/performances');await expect(page.locator('#view')).toContainText('원격 공연');await expect(page.locator('#view')).not.toContainText('비공개 미동기화 공연');
});
test('A production connects to the rest of the app: its day on the calendar, 공연 recordings of that day, their songs, the song page, and before sign-in is confirmed',async({page})=>{
 await boot(page);const id=await newShow(page,'맘마미아');await addSession(page,'19:00','1');
 await page.evaluate(async()=>{window.vzipCloudSignedIn=()=>false;
  await window.vzipStorePracticeMedia({id:'stage1',name:'Dancing Queen 공연',type:'audio/wav',blob:new Blob(['x'],{type:'audio/wav'}),created:new Date('2026-11-01T20:00:00').getTime(),recordedDate:'2026-11-01',dateSource:'manual',source:'import',occasion:'performance',songId:'song2',song:'On My Own'});
  window.VZ.media.invalidate?.();window.dispatchEvent(new Event('vzip:media-updated'))});
 await page.goto('/#/show/'+id);
 const rec=page.locator('[data-show-media]');await expect(rec).toContainText('Dancing Queen 공연');
 await rec.getByRole('button',{name:/곡 1개를 공연곡으로 연결/}).click();
 await expect.poll(async()=>(await db(page)).performances.find(p=>p.id===id).songLinks.map(l=>l.songId)).toEqual(['song2']);
 await page.goto('/#/calendar?date=2026-11-01');await expect(page.locator('[data-d="2026-11-01"]')).toHaveAttribute('aria-pressed','true');
 await expect(page.locator('[data-day] [data-section=stage]')).toContainText('맘마미아');
 await expect(page.locator('[data-d="2026-11-01"]')).toHaveAttribute('data-has',/stage/);
 await page.goto('/#/song/song2');await page.getByRole('tab',{name:'활동 기록'}).click();await expect(page.locator('[data-body]')).toContainText('맘마미아');
 // App just opened / offline: the account this device last synced with still sees its productions.
 await page.evaluate(()=>{localStorage.setItem('vzip_cloud_linked_user','archive-user');window.vzipCloudUserId=()=>''});
 await page.goto('/#/performances');await expect(page.locator('.archive-page')).toContainText('맘마미아');
});


 test('Approved collections show live songs, filter sheets, recorder preselection and 내 곡 › 전체 녹음 tab',async({page})=>{
 await boot(page);await expect(page.locator('.vz-song-list a')).toHaveCount(2);await expect(page.locator('[data-song-filter]')).toHaveAttribute('aria-pressed','false');
 await page.locator('[data-song-filter]').click();await page.locator('[data-filter-sort]').click();await expect(page.locator('[data-choice=name]')).toBeVisible();await page.locator('[data-choice=name]').click();await expect(page.locator('[data-song-filter]')).toHaveAttribute('aria-pressed','true');
 // 최근 연습곡 left 내 곡 (home has 오늘 부를 곡); a song in the list opens it, and the song page's mic starts a recording with that song chosen.
 await expect(page.locator('.vz-recent-song')).toHaveCount(0);await page.locator('.vz-song-list a[href="#/song/song1"]').click();await expect(page.locator('.vz-song-detail-title')).toHaveText('This Is the Moment');
 await expect(page.locator('.vz-collection-record')).toHaveAttribute('href','#/record?song=song1');await page.locator('.vz-collection-record').click();await expect(page.locator('[data-song-name]')).toHaveText('This Is the Moment');
 await page.goto('/#/library');await expect(page.locator('.v-nav [data-nav=library]')).toHaveCount(0);await expect(page.locator('.v-nav [data-nav=songs]')).toHaveAttribute('aria-current','page');await expect(page.getByRole('navigation',{name:'내 곡 보기'}).getByRole('link',{name:'전체 녹음'})).toHaveAttribute('aria-current','page');await expect(page.locator('#top [data-back]')).toHaveCount(0);await expect(page.locator('[data-library-search]')).toBeVisible();
 await page.locator('[data-library-search]').click();await expect(page.getByRole('searchbox',{name:'전체 녹음 검색'})).toBeVisible();
 });

test('대표 테이크 선택 shows the three best-measured takes first; 대표로 정하기 saves that one',async({page})=>{
 await boot(page);await page.evaluate(async()=>{
  const a=(into,wob,phrase)=>({v:2,metrics:{voicedSeconds:30,intonation:{meanAbsCents:into,notes:20},stability:{wobbleCents:wob,notes:10},breath:{medianPhrase:phrase}},confidence:{pitchConfidence:.95}});
  const put=(id,name,an,at)=>window.vzipStorePracticeMedia({id,name,songId:'song1',type:'audio/wav',durationSeconds:40,created:Date.now()-at*864e5,blob:new Blob(['x'],{type:'audio/wav'}),analysis:an});
  await put('t-ok','보통 테이크',a(20,10,3),4);await put('t-best','좋은 테이크',a(15,6,5),3);await put('t-pitch','음정 좋은 테이크',a(12,8,4),2);await put('t-weak','아쉬운 테이크',a(30,20,2),1);await put('t-none','분석 전',null,0);
  VZ.media.invalidate();
 });
 await page.goto('/#/song/song1');await page.locator('[data-rep-toggle]').click();await page.locator('[data-take]').click();
 const best=dialog(page).locator('[data-best-takes]');
 await expect(best).toContainText('측정으로 고른 후보');
 await expect(best.locator('[data-best-row]')).toHaveCount(3);
 expect(await best.locator('[data-best-row]').evaluateAll(rows=>rows.map(r=>r.dataset.bestRow))).toEqual(['t-best','t-pitch','t-ok']);
 await expect(best.locator('[data-best-row]').first()).toContainText('1순위');
 await expect(best.locator('[data-best-row]').first()).toContainText('소리가 가장 덜 흔들려요');
 await expect(best.locator('.vz-media-select')).toHaveCount(0);           // no second tick next to the rows
 await best.locator('[data-best-take="t-pitch"]').click();
 await expect(dialog(page)).toHaveCount(0);
 expect((await db(page)).songs[0].repertoire.takeId).toBe('t-pitch');
 await expect(page.locator('[data-take-player]')).toContainText('음정 좋은 테이크');
});
