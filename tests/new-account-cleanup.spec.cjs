// 새 계정 화면 정리 (docs/planner/12-처음안내-사용법-사양.md part B; app/onboarding.js, app/views-more.js,
// app/growth-month.js, app/growth-hub.js, design-system/practice-card-html.js). A rich account must look exactly as
// before: 내 곡, 성장 and 오늘 are drawn with the change on and off and compared as DOM text. A new account (records
// started less than two weeks ago, five recordings or fewer) gets the simpler screens and one first-visit line per tab.
// Every value is invented.
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test, {approvedHome:true, onboarding:info => !/\[off\]/.test(info.title)});
const F = require('./helpers/planner-fixture.cjs');
const KEY = 'vocal-zip_mvp_v1';
const stub = "window.__up=[];window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:'ui-test-user',email:'test@example.invalid'}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{access_token:'t'}}})},\n storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:'/x.wav'},error:null}),upload:async()=>({error:null}),remove:async()=>({error:null})})},\n rpc:async()=>({data:null,error:null}),from:()=>{const c={};for(const m of ['select','eq','is','in','order','range','limit','upsert','update','delete','maybeSingle'])c[m]=(...a)=>{if(m==='upsert')window.__up.push(a[0]);return c};c.then=r=>r({data:[],error:null});return c}})};";
test.use({timezoneId:'Asia/Seoul', locale:'ko-KR'});

async function boot(page, {seed, files, hash = '#/home', time}) {
  await page.clock.install({time:new Date(time)});
  await page.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:stub}));
  await page.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await page.route('**/*.supabase.co/**', r => r.abort());
  await page.addInitScript(([k, s]) => { if (!sessionStorage.getItem('seed')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('seed', '1'); } }, [KEY, seed]);
  await page.addInitScript(files => { window.__files = files; }, files);
  await page.goto('/' + hash);
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await page.evaluate(() => { const M = VZ.media; M.cached = () => window.__files; M.list = async () => window.__files; M.cloudError = () => ''; VZ.render(); });
}
const go = (page, hash) => page.evaluate(h => { location.hash = h; }, hash);
const stored = async page => JSON.parse(await page.evaluate(k => localStorage.getItem(k), KEY));
const plan = async (page, id) => ((await stored(page)).practicePlans || []).find(p => p.id === id) || null;

/* ---------- a rich account: exactly as before ---------- */
const rich = () => { const {db, media} = F.build(); return {seed:db, files:media.filter(m => !db.deleted.media.includes(m.id)), time:'2026-11-29T20:00:00+09:00'}; };
/** The drawn screen as text: #view and the 오늘 home's shadow root. */
async function fingerprint(page, hash) {
  await go(page, hash);
  await page.waitForTimeout(900);
  return page.evaluate(() => {
    const home = document.querySelector('.vz-student-home')?.shadowRoot;
    // The ring's gradient id is random on every drawing (design-system): the only part set aside.
    return ((home ? home.innerHTML : '') + '\n---\n' + document.getElementById('view').innerHTML).replace(/vz-ring-grad-[a-z0-9]+/g, 'vz-ring-grad-*');
  });
}
const SCREENS = [['오늘', '#/home'], ['내 곡', '#/songs'], ['내 곡 › 녹음', '#/library'], ['성장', '#/vocal-growth'], ['기록', '#/calendar']];
test('rich account: 오늘, 내 곡, 성장 and 기록 are exactly what they are with the change off', async ({page}) => {
  await boot(page, rich());
  // The app's own automatic rows (녹음 시간 rows a few seconds after the recordings list is read, app/recording-time.js;
  // the level state, app/levels.js) are written on their own clock. Let them land first: one pass over the screens, then
  // the stored record unchanged for 3 seconds. What is compared below is only what the switch itself changes.
  for (const [, hash] of SCREENS) await go(page, hash);
  let before = await page.evaluate(k => localStorage.getItem(k), KEY);
  for (let i = 0; i < 20; i++) { await page.waitForTimeout(3000); const now = await page.evaluate(k => localStorage.getItem(k), KEY); if (now === before) break; before = now; }
  const on = {}, off = {};
  for (const [name, hash] of SCREENS) on[name] = await fingerprint(page, hash);
  expect(await page.evaluate(() => [!!document.querySelector('[data-onboarding]'), !!document.querySelector('[data-onb-tip]'), !!document.querySelector('[data-onb-few]'), VZ.newAccount(), VZ.fewRecordings()])).toEqual([false, false, false, false, false]);
  // The same page with the change switched off (every part of it reads the switch when it draws).
  await page.evaluate(() => { window.VZIP_ONBOARDING_ENABLED = false; });
  await go(page, '#/settings');
  for (const [name, hash] of SCREENS) off[name] = await fingerprint(page, hash);
  if (process.env.ONB_DEBUG) for (const [name] of SCREENS) if (on[name] !== off[name]) { let i = 0; while (on[name][i] === off[name][i]) i++; console.log(name, '\nON :', on[name].slice(i - 200, i + 300), '\nOFF:', off[name].slice(i - 200, i + 300)); }
  for (const [name] of SCREENS) { expect(on[name].length, name).toBeGreaterThan(500); expect(on[name], name).toBe(off[name]); }
  expect(await page.evaluate(k => localStorage.getItem(k), KEY)).toBe(before);
});

/* ---------- a new account ---------- */
const NOW = '2026-12-05T10:00:00+09:00', started = Date.parse('2026-12-03T10:00:00+09:00');
function fresh(n = 2) {
  const seed = {categories:[], lessons:[], assignments:[], performances:[], settings:{dailyTargetMinutes:20},
    songs:[{id:'s-new', title:'가상의 노래', created:started}],
    practices:[{id:'p-new-1', date:'2026-12-03', songId:'s-new', minutes:20, manualMinutes:20, practiceTimeSource:'manual', practiceMode:'song', mediaIds:[], created:started},
      {id:'p-new-2', date:'2026-12-04', songId:'s-new', minutes:25, manualMinutes:25, practiceTimeSource:'manual', practiceMode:'song', mediaIds:[], created:started + 864e5}],
    practicePlans:[{id:'onboarding', kind:'onboarding', v:1, step:6, startedAt:started, doneAt:started, goal:{kind:'hobby'}},
      {id:'identity', kind:'identity', why:'', dreamRoles:[], teacherName:'가상 선생님'}]};
  const files = Array.from({length:n}, (_, i) => ({id:'m-new-' + i, name:'가상의 노래 ' + i, songId:'s-new', recordedDate:i ? '2026-12-04' : '2026-12-03', created:started + i * 3600e3, durationSeconds:40, type:'audio/mp4', local:true}));
  return {seed, files, time:NOW};
}

test('내 곡 › 녹음: five recordings or fewer hide the type tabs, 찾기, 기기에만 있는 파일, 처리 내역 and 선택; six show them', async ({page}) => {
  await boot(page, {...fresh(2), hash:'#/library'});
  const view = page.locator('#view');
  await expect(view.locator('[data-l] .lib-month')).toHaveCount(1);
  for (const sel of ['.vz-library-tabs', '.vz-review-fallback', '[data-backup]', '.lib-summary a[href="#/processing-log"]', '.lib-selection-tools']) {
    await expect(view.locator(sel), sel).toHaveAttribute('data-onb-few', '');
    await expect(view.locator(sel), sel).toBeHidden();
  }
  await expect(view.locator('[data-library-search]')).toBeVisible();
  await page.evaluate(() => { for (let i = 2; i < 6; i++) window.__files.push({id:'m-new-' + i, name:'가상 ' + i, songId:'s-new', recordedDate:'2026-12-04', created:Date.now() - i * 1000, durationSeconds:30, type:'audio/mp4', local:true}); VZ.render(); });
  await expect(view.locator('.vz-library-tabs')).toBeVisible();
  await expect(view.locator('[data-onb-few]')).toHaveCount(0);
});

test('first-visit lines: once per tab, closed with ✕ and kept on the account (not this device)', async ({page}) => {
  await boot(page, {...fresh(2), hash:'#/songs'});
  const tip = page.locator('#view > [data-onb-tip]');
  await expect(tip).toHaveAttribute('data-onb-tip', 'songs');
  await expect(tip).toContainText('녹음은 여기 다 모여요');
  await go(page, '#/calendar');
  await expect(tip).toContainText('날짜를 누르면 그날 한 게 보여요');
  await go(page, '#/vocal-growth');
  await expect(tip).toHaveAttribute('data-onb-tip', 'growth');
  // Opening them wrote nothing.
  expect((await plan(page, 'onboarding')).tips).toBeUndefined();
  await go(page, '#/library');
  await tip.locator('[data-onb-tip-close]').click();
  await expect(tip).toHaveCount(0);
  expect(Object.keys((await plan(page, 'onboarding')).tips)).toEqual(['songs']);
  await go(page, '#/songs');
  await page.waitForTimeout(300);
  await expect(tip).toHaveCount(0);
});

test('성장 for a new account: 첫 변화까지 녹음 n/3, no 다음 연습 · 목표에 담기, AI 종합 and 리포트 wait, 단계 says what fills it; no "지난달보다"', async ({page}) => {
  await boot(page, {...fresh(2), hash:'#/vocal-growth'});
  const view = page.locator('#view');
  const first = view.locator('[data-gm-section="first-change"]');
  await expect(first).toContainText('첫 변화까지 녹음 2/3');
  await expect(first.locator('[data-gm-first-again]')).toHaveText('같은 곡 다시 부르기');
  await expect(first.locator('[data-gm-first-again]')).toHaveAttribute('href', '#/record?song=s-new');
  await expect(view.locator('[data-gm-section="word"]')).toBeVisible();
  await expect(view.locator('[data-gm-section="next"]')).toHaveCount(0);
  await expect(view.locator('[data-gm-suggest]')).toHaveCount(0);
  await expect(view.locator('[data-gm-ai]')).toHaveCount(0);
  await expect(view.locator('[data-gm-period-report]')).toHaveCount(0);
  await expect(page.locator('[data-growth-report-link]')).toHaveCount(0);
  await expect(view.locator('[data-gme-fresh-note]')).toContainText('칸은 기본기를 하고 잰 만큼 차요');
  await expect(view.locator('[data-gme-fresh-note]')).toContainText('점수는');
  // The first month has nothing to compare with.
  await expect(view.locator('[data-gm-word]')).not.toContainText('지난달보다');
});

test('the first-month line is gone for every account: practice only this month never reads "지난달보다 연습이 늘었어요" [off]', async ({page}) => {
  await boot(page, {...fresh(2), hash:'#/vocal-growth'});
  await expect(page.locator('#view [data-gm-word]')).toBeVisible();
  await expect(page.locator('#view [data-gm-word]')).not.toContainText('지난달보다');
  // With the change off, nothing of part B shows.
  await expect(page.locator('#view [data-gm-section="first-change"]')).toHaveCount(0);
});

test('오늘 for a new account: "n개 · 약 m분 / 편집" instead of 오늘의 목표 없음 · + 목표 · 타이머', async ({page}) => {
  await boot(page, fresh(2));
  const card = page.locator('.vz-student-home [data-home-practice]');
  await expect(card.locator('[data-pc-simple]')).toBeVisible();
  await expect(card.locator('[data-pc-sum]')).toHaveText(/^\d+개 · 약 \d+분$/);
  await expect(card.locator('[data-set-pick]')).toHaveText('편집');
  await expect(card.locator('[data-mission-empty]')).toHaveCount(0);
  await expect(card.locator('[data-today-add-plan]')).toHaveCount(0);
  await expect(card.locator('[data-timer-start]')).toHaveCount(0);
});

test('레슨 일정 추가: the teacher field starts with the name from 나에 대해 (a name only, no account)', async ({page}) => {
  await boot(page, fresh(2));
  await page.evaluate(() => VZ.lessonSheet());
  await expect(page.locator('#lesson-form [name="teacher"]')).toHaveValue('가상 선생님');
});
