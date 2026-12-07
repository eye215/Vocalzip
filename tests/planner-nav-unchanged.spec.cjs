// T2-13 (D1 확정: 하단 메뉴 유지; D1 changed 2026-12-06: 오늘 · 내 곡 · 레슨 · 성장, 기록's screens under 레슨 / 성장): the bottom menu, the record button, the old-address redirects and the tab that stays lit
// when the new planner addresses open. App code is not changed by this test. Invented data only.
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test, {approvedHome:true});
const F = require('./helpers/planner-fixture.cjs');
const KEY = 'vocal-zip_mvp_v1';
const stub = "window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:'ui-test-user'}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{access_token:'t'}}})},\n storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:'/x.wav'},error:null})})},\n from:()=>{const c={};for(const m of ['select','eq','is','order','range','upsert','update','delete','maybeSingle'])c[m]=()=>c;c.then=r=>r({data:[],error:null});return c}})};";
test.use({timezoneId:'Asia/Seoul', locale:'ko-KR'});

async function boot(page, hash) {
  const {db, media} = F.build();
  await page.clock.install({time:new Date('2026-11-29T20:00:00+09:00')});
  await page.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:stub}));
  await page.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await page.route('**/*.supabase.co/**', r => r.abort());
  await page.addInitScript(([k, s]) => { if (!sessionStorage.getItem('seed')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('seed', '1'); } }, [KEY, db]);
  await page.addInitScript(files => { window.__files = files; }, media.filter(m => !db.deleted.media.includes(m.id)));
  await page.goto('/' + hash);
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await page.evaluate(() => { const files = window.__files; VZ.media.cached = () => files; VZ.media.list = async () => files; VZ.media.cloudError = () => ''; VZ.render(); });
}
const go = (page, hash) => page.evaluate(h => { location.hash = h; }, hash);
const lit = page => page.locator('.v-nav a[aria-current="page"]');

test('the bottom menu is four items (오늘 · 내 곡 · 레슨 · 성장, D1 changed 2026-12-06), labels, addresses and data-nav; the record buttons go to #/record', async ({page}) => {
  await boot(page, '#/songs');
  const items = page.locator('.v-nav a');
  await expect(items).toHaveCount(4);
  expect(await items.evaluateAll(a => a.map(x => [x.textContent.trim(), x.getAttribute('href'), x.dataset.nav]))).toEqual([
    ['오늘', '#/home', 'home'], ['내 곡', '#/songs', 'songs'], ['레슨', '#/lesson-home', 'lesson'], ['성장', '#/vocal-growth', 'growth']]);
  await expect(page.locator('a.vz-collection-record')).toHaveAttribute('href', '#/record');
  // 오늘 draws its own menu (4 items) and its own big record button.
  await go(page, '#/home');
  await expect(page.locator('.vz-student-home')).toBeVisible();
  await expect(page.locator('.vz-nav-item')).toHaveCount(4);
  await expect(page.locator('.vz-nav-item')).toHaveText(['오늘', '내 곡', '레슨', '성장'].map(t => new RegExp(t)));
  await expect(page.locator('.vz-floating-record')).toHaveCount(1);
  // The diary block on 오늘 adds no menu item.
  await expect(page.locator('[data-home-quick]')).toBeVisible();
  await expect(page.locator('[data-home-quick] .vz-nav-item, [data-home-quick] nav')).toHaveCount(0);
});

test('old addresses still go where they went (asis/04 §4.3)', async ({page}) => {
  await boot(page, '#/songs');
  for (const [from, to] of [
    ['#/growth', /#\/vocal-growth$/],
    ['#/roadmap', /#\/levels$/],
    ['#/vocal-growth/analysis', /#\/vocal-analysis$/],
    ['#/weekly-summary?week=2026-11-23', /#\/growth-report\/week\/2026-11-23$/],
    ['#/growth-lab', /#\/growth-report$/],
    ['#/growth-ear', /#\/listen\?ear=1$/]]) {
    await go(page, from);
    await expect(page, from).toHaveURL(to);
  }
  // An unknown name draws 오늘.
  await go(page, '#/no-such-screen');
  await expect(page.locator('.vz-student-home')).toBeVisible();
});

test('the new diary addresses keep the tab they were entered from; opened cold they light 성장 (기록 left the dock 2026-12-06)', async ({page}) => {
  await boot(page, '#/journal/2026-11-24');
  await expect(lit(page)).toHaveAttribute('data-nav', 'growth');
  await go(page, '#/condition/2026-11-24');
  await expect(lit(page)).toHaveAttribute('data-nav', 'growth');
  for (const [tab, start] of [['home', '#/home'], ['songs', '#/songs'], ['growth', '#/vocal-growth']]) {
    await go(page, start);
    await expect(lit(page)).toHaveAttribute('data-nav', tab);
    for (const hash of ['#/plan/day/2026-11-24', '#/journal/2026-11-24', '#/condition/2026-11-24?slot=pre']) {
      await go(page, hash);
      await expect(page.locator('#top h1')).not.toHaveText('');
      await expect(lit(page), start + ' → ' + hash).toHaveAttribute('data-nav', tab);
    }
  }
  // Other #/plan/… addresses (later phases) go to 기록 for now.
  await go(page, '#/plan/week/2026-11-23');
  await expect(page).toHaveURL(/#\/calendar$/);
});
