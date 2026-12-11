const {test,expect}=require('@playwright/test');const path=require('node:path');
test('weekly draft stays separate from goals until explicit save',async({page})=>{
 await page.goto('/practice-room/lessons.js');await page.setContent('<main></main>');
 await page.evaluate(()=>{window.VZ={db:{practicePlans:[],dailyGoals:[]},esc:s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'),today:()=> '2026-11-11',uid:()=> 'new-goal',media:{list:async()=>[],cached:()=>[]},timeEntries:()=>[],change:fn=>{fn(window.VZ.db);return true},route:(_id,config)=>window.reviewRoute=config,confirm:async(title,text,o)=>{(window.__asked||=[]).push([title,text,o&&o.ok]);return window.__answer!==false;}};window.__calls=0;window.VzipStudentHomeModel={build:()=>({week:{start:'2026-11-09'}})};window.vzipCloudCoach=async()=>(window.__calls++,{note:'기록한 특징: 연습 시간이 적었어요.\n다음 시도: 가사의 목적을 정리해요.'});});
 await page.addScriptTag({path:path.resolve('app/practice-review-model.js')});await page.addScriptTag({path:path.resolve('app/practice-review.js')});
 await page.evaluate(()=>{const main=document.querySelector('main');main.innerHTML=reviewRoute.render();return reviewRoute.mount(main,{query:new URLSearchParams()});});
 // 기록으로 AI 추천받기 asks first (what is sent · 보내기): 취소 sends nothing and keeps no draft.
 await page.evaluate(()=>{window.__answer=false;});
 await page.getByRole('button',{name:'기록으로 AI 추천받기'}).click();
 await expect.poll(()=>page.evaluate(()=>(window.__asked||[]).length)).toBe(1);
 const asked=await page.evaluate(()=>window.__asked[0]);
 expect(asked[0]).toBe('기록으로 AI 추천받기');expect(asked[2]).toBe('보내기');
 expect(asked[1]).toContain('이번 주 연습 기록(연습 시간·메모·오늘의 목표), 진행 중인 디렉션, 다가오는 공연을 AI 서버에 보내');expect(asked[1]).toContain('녹음 파일은 보내지 않아요');expect(asked[1]).not.toContain('NVIDIA');
 await page.waitForTimeout(200);
 expect(await page.evaluate(()=>[window.__calls,VZ.db.practicePlans.length,document.querySelectorAll('[name="action"]').length])).toEqual([0,0,0]);
 await page.evaluate(()=>{window.__answer=true;});
 await page.getByRole('button',{name:'기록으로 AI 추천받기'}).click();await expect(page.locator('[name="action"]')).toHaveValue('가사의 목적을 정리해요.');expect(await page.evaluate(()=>VZ.db.dailyGoals.length)).toBe(0);
 expect(await page.evaluate(()=>window.__calls)).toBe(1);
 await expect(page.locator('[data-status]')).toHaveText('초안이에요. 구간·기간·시간을 확인한 뒤 오늘 목표에 담아 주세요.');
 await page.locator('[name="section"]').fill('후렴 첫 두 줄');await page.getByRole('button',{name:'오늘 목표에 담기',exact:true}).click();await expect(page.locator('[data-status]')).toContainText('오늘 목표에 담았어요');expect(await page.evaluate(()=>VZ.db.dailyGoals[0].recommendation.section)).toBe('후렴 첫 두 줄');await page.locator('[name=action]').fill('새 회고 목표');await page.getByRole('button',{name:'오늘 목표에 담기',exact:true}).click();expect(await page.evaluate(()=>VZ.db.dailyGoals.length)).toBe(1);expect(await page.evaluate(()=>VZ.db.dailyGoals[0].title)).toContain('새 회고 목표');await page.locator('[data-skip]').click();await expect(page.locator('[data-status]')).toContainText('이미 오늘 목표에 담은');
});

test('today recommendation considers homework and preserves it',async({page})=>{
 await page.goto('/practice-room/lessons.js');await page.setContent('<main></main>');
 await page.evaluate(()=>{window.VZ={db:{practicePlans:[],dailyGoals:[],assignments:[{id:"teacher",title:"선생님 원문 디렉션",status:"active"}]},esc:s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'),today:()=> '2026-11-11',uid:()=> 'new-goal',media:{list:async()=>[],cached:()=>[]},timeEntries:()=>[],change:fn=>{fn(window.VZ.db);return true},route:(_id,config)=>window.reviewRoute=config,confirm:async(title,text,o)=>{(window.__asked||=[]).push([title,text,o&&o.ok]);return window.__answer!==false;}};window.__calls=0;window.VzipStudentHomeModel={build:()=>({week:{start:'2026-11-09'}})};window.vzipCloudCoach=async()=>(window.__calls++,{note:'기록한 특징: 연습 시간이 적었어요.\n다음 시도: 가사의 목적을 정리해요.'});});
 await page.addScriptTag({path:path.resolve('app/practice-review-model.js')});await page.addScriptTag({path:path.resolve('app/practice-review.js')});
 await page.evaluate(()=>{const main=document.querySelector('main');main.innerHTML=reviewRoute.render();return reviewRoute.mount(main,{query:new URLSearchParams("mode=today")});});
 await page.getByRole('button',{name:'기록으로 AI 추천받기'}).click();await expect(page.locator('[name="action"]')).toHaveValue('가사의 목적을 정리해요.');expect(await page.evaluate(()=>VZ.db.dailyGoals.length)).toBe(0);
 await expect(page.locator('[data-homework-pick]')).toHaveCount(1);expect(await page.evaluate(()=>VZ.db.assignments[0].title)).toBe('선생님 원문 디렉션');
 await page.locator('[name="section"]').fill('후렴 첫 두 줄');await page.getByRole('button',{name:'오늘 목표에 담기',exact:true}).click();await expect(page.locator('[data-status]')).toContainText('오늘 목표에 담았어요');expect(await page.evaluate(()=>VZ.db.dailyGoals[0].recommendation.section)).toBe('후렴 첫 두 줄');await page.locator('[data-homework-pick]').click();expect(await page.evaluate(()=>VZ.db.dailyGoals[1].sourceId)).toBe('teacher');
});
