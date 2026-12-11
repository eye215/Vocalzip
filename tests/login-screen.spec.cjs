const {test,expect}=require('@playwright/test');

test('Login and separate signup screen keep account actions usable',async({page})=>{
  await page.route('**/supabase.min.js',route=>route.fulfill({contentType:'application/javascript',body:`window.__signupCalls=[];window.__oauthCalls=[];window.__resendCalls=[];window.__resetCalls=[];window.__authCallbacks=[];window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:null}}),getSession:async()=>({data:{session:null}}),onAuthStateChange:callback=>{window.__authCallbacks.push(callback);return {data:{subscription:{unsubscribe(){}}}}},signInWithPassword:async()=>({error:{message:'Invalid login credentials'}}),signInWithOAuth:async(args)=>{window.__oauthCalls.push(args);return {error:null}},signUp:async(args)=>{window.__signupCalls.push(args);return {data:{session:null},error:null}},resend:async(args)=>{window.__resendCalls.push(args);return {error:null}},resetPasswordForEmail:async(...args)=>{window.__resetCalls.push(args);return {error:null}},updateUser:async()=>({error:null})}})}` }));
  await page.route('**/r2-config.js*',route=>route.fulfill({contentType:'application/javascript',body:"window.VZIP_R2_ENDPOINT='';"}));
  await page.goto('/#/home');
  const screen=page.locator('#vzip-auth-screen');
  await expect(screen).toBeVisible();
  await expect(screen.locator('.vzip-auth-logo')).toHaveText('VOCAL.zip ♫');
  await expect(screen.locator('.vzip-auth-login-card h3')).toHaveText('로그인');
  await expect(screen.locator('.vzip-auth-signup-card')).toBeHidden();
  await expect(screen.locator('label[for=cloud-email]')).toHaveCSS('width','1px');
  await expect(screen.locator('label[for=cloud-password]')).toHaveCSS('width','1px');
  await expect(screen.locator('#cloud-password')).toHaveAttribute('placeholder','비밀번호 8자 이상 입력');
  await expect(screen.getByRole('button',{name:'로그인',exact:true})).toBeVisible();
  await expect(screen.getByRole('button',{name:'비밀번호를 잊으셨나요?'})).toBeVisible();
  await expect(screen.locator('#cloud-signup')).toBeVisible();
  const layout=await screen.evaluate(root=>{const bounds=sel=>root.querySelector(sel).getBoundingClientRect();return {gap:bounds('#cloud-password').top-bounds('#cloud-email').bottom,resetBelow:bounds('#cloud-reset').top>bounds('#cloud-login').bottom}});
  expect(layout.gap).toBeLessThanOrEqual(12);expect(layout.resetBelow).toBe(true);
  if(process.env.VZ_QA_OUTPUT)await page.screenshot({path:process.env.VZ_QA_OUTPUT+'/login-screen.png'});
  await screen.locator('#cloud-email').fill('test@example.com');
  await screen.locator('#cloud-password').fill('password123');
  await screen.getByRole('button',{name:'로그인',exact:true}).click();
  await expect(screen.locator('#vzip-auth-message')).toContainText('이메일 또는 비밀번호가 맞지 않아요');
  // The message is inside the card, right above its main button (2026-12-10) — and on screen on a small phone too.
  const placed=()=>screen.evaluate(root=>{const m=root.querySelector('#vzip-auth-message'),card=[...root.querySelectorAll('.vzip-auth-card')].find(c=>!c.hidden),r=m.getBoundingClientRect(),main=card.querySelector('.cloud-actions,.vzip-auth-submit').getBoundingClientRect();return {inCard:card.contains(m),above:r.bottom<=main.top+1,shown:!m.hidden&&r.height>0,onScreen:r.top>=0&&r.bottom<=innerHeight};});
  expect(await placed()).toEqual({inCard:true,above:true,shown:true,onScreen:true});
  const size=page.viewportSize();
  await page.setViewportSize({width:320,height:568});
  await screen.getByRole('button',{name:'로그인',exact:true}).click();
  await expect(screen.locator('#vzip-auth-message')).toContainText('이메일 또는 비밀번호가 맞지 않아요');
  expect(await placed()).toEqual({inCard:true,above:true,shown:true,onScreen:true});
  await page.setViewportSize(size);
  // Small text buttons are full-size targets.
  for(const sel of ['#cloud-reset','#cloud-signup']){const box=await screen.locator(sel).boundingBox();expect(Math.min(box.width,box.height)).toBeGreaterThanOrEqual(44);}
  await screen.getByRole('button',{name:'비밀번호를 잊으셨나요?'}).click();
  await expect(screen.locator('.vzip-auth-recovery-card')).toBeVisible();
  await expect(screen.locator('#cloud-recovery-email')).toHaveValue('test@example.com');
  expect(await page.evaluate(()=>window.__resetCalls.length)).toBe(0);
  await screen.locator('#cloud-recovery-send').click();
  await expect(screen.locator('#vzip-auth-message')).toContainText('재설정 메일을 확인');
  await expect(screen.locator('.vzip-auth-recovery-sent-card')).toBeVisible();
  expect(await page.evaluate(()=>window.__resetCalls.length)).toBe(1);
  await screen.locator('#cloud-recovery-resend').click();
  expect(await page.evaluate(()=>window.__resetCalls.length)).toBe(2);
  await screen.locator('.vzip-auth-recovery-sent-card [data-auth-login]').click();
  await screen.locator('.vzip-auth-login-card [data-kakao]').click();
  expect(await page.evaluate(()=>window.__oauthCalls[0].provider)).toBe('kakao');
  await screen.locator('#cloud-signup').click();
  await expect(screen.locator('.vzip-auth-login-card')).toBeHidden();
  await expect(screen.locator('.vzip-auth-signup-card')).toBeVisible();
  if(process.env.VZ_QA_OUTPUT)await page.screenshot({path:process.env.VZ_QA_OUTPUT+'/signup-screen.png'});
  await expect(screen.locator('#cloud-signup-email')).toHaveValue('test@example.com');
  await screen.locator('.vzip-auth-signup-card [data-kakao]').click();
  expect(await page.evaluate(()=>window.__oauthCalls.length)).toBe(2);
  expect(await page.evaluate(()=>window.__signupCalls.length)).toBe(0);
  // Optional since 처음 안내 (2026-12-05): empty means 30 and sends nothing.
  await expect(screen.getByLabel('하루 연습 목표 시간(분)')).toHaveValue('');
  await expect(screen.getByLabel('하루 연습 목표 시간(분)')).toHaveAttribute('placeholder', '30');
  await screen.locator('#cloud-signup-password').fill('password123');
  await screen.locator('#cloud-signup-confirm').fill('different123');
  await screen.locator('#cloud-signup-submit').click();
  await expect(screen.locator('#vzip-auth-message')).toContainText('일치하지 않아요');
  expect(await placed()).toMatchObject({inCard:true,above:true,shown:true});
  {const box=await screen.locator('#cloud-signup-login').boundingBox();expect(Math.min(box.width,box.height)).toBeGreaterThanOrEqual(44);}
  expect(await page.evaluate(()=>window.__signupCalls.length)).toBe(0);
  await screen.locator('#cloud-signup-confirm').fill('password123');
  await screen.locator('#cloud-signup-submit').click();
  await expect(screen.locator('#vzip-auth-message')).toContainText('확인 메일을 보냈어요');
  // Left empty: no metadata is sent (the app reads 30 when none is set).
  expect(await page.evaluate(()=>window.__signupCalls[0].options.data)).toBeUndefined();
  await expect(screen.locator('.vzip-auth-verify-card')).toBeVisible();
  await expect(screen.locator('#cloud-verify-email')).toHaveText('test@example.com');
  await screen.locator('#cloud-resend-signup').click();
  expect(await page.evaluate(()=>window.__resendCalls[0].type)).toBe('signup');
  expect(await page.evaluate(()=>window.__signupCalls.length)).toBe(1);
  await screen.locator('.vzip-auth-verify-card [data-auth-login]').click();
  await expect(screen.locator('.vzip-auth-login-card')).toBeVisible();
  await page.evaluate(()=>window.__authCallbacks.forEach(callback=>callback('PASSWORD_RECOVERY',null)));
  await expect(screen.locator('.vzip-auth-new-password-card')).toBeVisible();
  await screen.locator('#cloud-new-password').fill('newpassword123');
  await screen.locator('#cloud-new-password-confirm').fill('newpassword123');
  await screen.locator('#cloud-new-password-submit').click();
  await expect(screen.locator('.vzip-auth-new-password-card')).toBeHidden();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

// A failed social login returns with the reason in the address; it is shown on the login screen and then removed
// from the address (only the error fields). Fixture values only; nothing is signed in.
test('A Kakao login that comes back with an error shows the reason on the login screen',async({page})=>{
  await page.route('**/supabase.min.js',route=>route.fulfill({contentType:'application/javascript',body:`window.__signupCalls=[];window.__oauthCalls=[];window.__resendCalls=[];window.__resetCalls=[];window.__authCallbacks=[];window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:null}}),getSession:async()=>({data:{session:null}}),onAuthStateChange:callback=>{window.__authCallbacks.push(callback);return {data:{subscription:{unsubscribe(){}}}}},signInWithPassword:async()=>({error:{message:'Invalid login credentials'}}),signInWithOAuth:async(args)=>{window.__oauthCalls.push(args);return {error:null}},signUp:async(args)=>{window.__signupCalls.push(args);return {data:{session:null},error:null}},resend:async(args)=>{window.__resendCalls.push(args);return {error:null}},resetPasswordForEmail:async(...args)=>{window.__resetCalls.push(args);return {error:null}},updateUser:async()=>({error:null})}})}` }));
  await page.route('**/r2-config.js*',route=>route.fulfill({contentType:'application/javascript',body:"window.VZIP_R2_ENDPOINT='';"}));
  await page.goto('/?error=server_error&error_code=unexpected_failure&error_description=Error+getting+user+email+from+external+provider#/home');
  const screen=page.locator('#vzip-auth-screen');await expect(screen).toBeVisible();
  const alert=screen.locator('[data-auth-return-error]');
  await expect(alert).toHaveText(/카카오 계정 이메일을 받지 못해/);await expect(alert).toHaveAttribute('role','alert');
  if(process.env.VZ_QA_OUTPUT)await page.screenshot({path:process.env.VZ_QA_OUTPUT+'/login-oauth-error.png'});
  await expect.poll(()=>page.evaluate(()=>location.search)).toBe('');
  expect(await page.evaluate(()=>location.hash)).toBe('#/home');
  // Signing in by email still works on the same screen (the line does not block anything).
  await expect(screen.getByRole('button',{name:'로그인',exact:true})).toBeEnabled();
  // The same reason in the hash (implicit flow), and a cancelled consent.
  await page.goto('/#error=access_denied&error_description=User+denied');await page.reload();
  await expect(page.locator('[data-auth-return-error]')).toHaveText(/카카오 로그인을 취소했어요/);
  await expect.poll(()=>page.evaluate(()=>location.hash)).toBe('#/home');
  // A normal visit shows nothing.
  await page.goto('/#/home');await page.reload();await expect(page.locator('#vzip-auth-screen')).toBeVisible();
  await expect(page.locator('[data-auth-return-error]')).toHaveCount(0);
});
