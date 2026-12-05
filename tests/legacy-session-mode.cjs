// Legacy fixtures keep their original UI/auth contract; dedicated home/session suites enable the new flows.
// 처음 안내 and 새 계정 화면 정리 (app/onboarding.js) stay off unless a suite asks for them ({onboarding:true}): older
// suites use small invented accounts that would otherwise count as new.
module.exports=(test,{approvedHome=false,onboarding=false}={})=>test.beforeEach(async({context},info)=>{
 const home=typeof approvedHome==='function'?approvedHome(info):approvedHome;
 const onb=typeof onboarding==='function'?onboarding(info):onboarding;
 await context.addInitScript(([home,onb])=>{window.VZIP_DEVICE_SESSIONS_ENABLED=false;window.VZIP_APPROVED_HOME_ENABLED=home;window.VZIP_ONBOARDING_ENABLED=onb===true;},[home,onb]);
 // The import worker loads the pinned Mediabunny parser from the CDN for every file it inspects. With VZ_MEDIABUNNY
 // (CI sets it) every spec gets the local copy instead, so no test waits on a third-party server: one stalled CDN
 // request held "파일 확인 중 1/10" for the worker's whole 30-second limit and failed the bulk upload test.
 if(process.env.VZ_MEDIABUNNY)await context.route('**/mediabunny@1.65.1/dist/bundles/mediabunny.min.mjs',route=>route.fulfill({path:process.env.VZ_MEDIABUNNY,contentType:'text/javascript'}));
});
