// 오늘의 연습 › 편집 on a phone with touch (owner 2026-12-01: "오늘의 연습 왜 편집 안 됨", "레슨 지적은 몸풀고 목풀고 해야지",
// "뒤쪽에 노래 두 개는 무슨 기준으로 하는 거임?"): the order 보이스 체크 → 기본기 → 내 목표 → 숙제 · 레슨 지적 → 곡;
// 숙제 · 레슨 지적 moved, retimed and taken out for today; why each song is there; another song for 곡에 적용하기; the
// edits kept across a reload; 편집 (and 순서 바꾸기) on a set already started. Fake data and a fake clock only.
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test, {approvedHome:true});
const KEY = 'vocal-zip_mvp_v1', TODAY = '2026-11-04', NOW = '2026-11-04T12:00:00.000Z';
const stub = `window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:'ui-test-user',email:'test@example.invalid'}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{access_token:'t'}}})},
 storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:'/x.wav'},error:null}),upload:async()=>({error:null}),remove:async()=>({error:null})})},
 from:()=>{const c={};for(const m of ['select','eq','is','order','range','upsert','update','delete','maybeSingle','in','limit'])c[m]=()=>c;c.then=r=>r({data:[],error:null});return c}})};`;
/** One exercise per group (리듬 rests), so the set is the same on any date; ① 보이스 체크 stays on. */
const PINNED = {id:'daily-set-prefs', kind:'daily-set-prefs', v:1, off:{'loosen-liptrill':true, 'loosen-hum':true, 'breath-pulse':true, 'breath-hiss':true, 'voice-liptrill5':true, 'voice-mum':true, 'voice-vibrato':true, 'voice-high':true, 'loosen-siren':true, 'ear-scale':true}, groupsOff:{rhythm:true}, replace:{}};
const seed = () => ({categories:[], lessons:[], performances:[], comparisonReports:[],
  songs:[{id:'s1', title:'The River'}, {id:'s2', title:'Memory'}],
  assignments:[{id:'hw1', title:'립트릴로 고음 연결하기', status:'active', startDate:'2026-11-01', dueDate:'2026-11-08'}],
  practices:[{id:'p0', date:'2026-11-03', minutes:10, manualMinutes:10, songId:'s1', practiceMode:'song'}],
  scoreAnnotations:[{id:'point:pt1', kind:'score-point', songId:'s1', text:'호흡을 끊지 않기', measures:{from:3, to:4}, created:1},
    {id:'point-run:r1', kind:'score-point-run', songId:'s1', date:'2026-11-03', at:2, results:{'point:pt1':'missed'}}],
  dailyGoals:[{id:'g1', date:TODAY, title:'후렴 가사 읽기', source:'personal', completed:false, order:0}],
  practicePlans:[{...PINNED}], settings:{voiceCheck:{voiceType:'alto', refNote:60, highNote:69, tones:true}}});
async function boot(page) {
  page.__errors = [];
  page.on('pageerror', e => page.__errors.push(e.message));
  await page.clock.install({time:new Date(NOW)});
  await page.addInitScript(([key, value]) => { if (!sessionStorage.getItem('dset-seeded')) { localStorage.setItem(key, value); sessionStorage.setItem('dset-seeded', '1'); } }, [KEY, JSON.stringify(seed())]);
  await page.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:stub}));
  await page.route('**/r2-config.js*', r => r.fulfill({contentType:'application/javascript', body:"window.VZIP_R2_ENDPOINT='';"}));
  await page.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await page.route('**/*.supabase.co/**', r => r.abort());
  await page.goto('/#/home');
  await ready(page);
}
async function ready(page) {
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => !!window.VZ?.db && !!window.VZ.dailySet)).toBe(true);
}
test.afterEach(async ({page}) => expect(page.__errors || []).toEqual([]));
const db = page => page.evaluate(() => JSON.parse(JSON.stringify(VZ.db)));
const card = page => page.locator('.vz-student-home [data-home-practice] [data-row="practice-set"]');
const plan = page => page.locator('.pset-plan');
const rows = page => plan(page).locator('.pset-row');
const kinds = page => rows(page).evaluateAll(els => els.map(e => e.dataset.kind));
const row = (page, text) => rows(page).filter({hasText:text});
const sheet = page => page.locator('[data-own-sheet]');
const run = page => page.locator('[data-pset-run]');

test('편집 on a phone: the order, 디렉션 · 레슨 디렉션 moved / retimed / out for today, why each song is there, another song; kept after a reload; then the set runs in that order', async ({page}, info) => {
  test.skip(!info.project.use.hasTouch, 'touch: the phone projects');
  await boot(page);
  const before = await db(page);
  // 오늘 › 오늘의 연습 › 편집 (a tap): the list of today's set.
  await card(page).locator('[data-set-pick]').tap();
  await expect(plan(page)).toBeVisible();
  // ① 보이스 체크 → 기본기 (목 풀기 → 호흡 → 발성 → 음감) → 내 목표 → 숙제 · 레슨 지적 → 곡에 적용하기 → 녹음.
  expect(await kinds(page)).toEqual(['voice-check', 'exercise', 'exercise', 'exercise', 'exercise', 'goal', 'next', 'next', 'song', 'record']);
  expect(await rows(page).locator('small').evaluateAll(els => els.map(e => e.firstChild.textContent))).toEqual(['보이스 체크', '목 풀기', '호흡', '발성', '음감', '개인', '디렉션', '레슨 디렉션', '곡', '녹음 · 선택']);
  // Why each song is there, under the step.
  await expect(row(page, '곡에 적용하기').locator('[data-song-why]')).toHaveText('최근에 연습한 곡이라 넣었어요');
  await expect(plan(page).locator('.pset-row[data-kind="record"] [data-song-why]')).toHaveText('곡에 적용한 걸 녹음해요');
  await expect(row(page, '호흡을 끊지 않기').locator('[data-song-why]')).toHaveCount(0); // 숙제 · 레슨 지적 say why already
  // 숙제: its row opens a sheet now (it was "said, not edited") — 위로, then 5분.
  await row(page, '립트릴로 고음 연결하기').locator('[data-edit]').tap();
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page).locator('[data-remove]')).toHaveText('오늘은 빼기');
  await expect(sheet(page)).toContainText('디렉션은 그대로 남아서 다음에 또 나와요');
  await expect(sheet(page).locator('select[name=tag]')).toHaveCount(0);
  await sheet(page).locator('[data-up]').tap();
  await expect(sheet(page)).toHaveCount(0);
  expect(await kinds(page)).toEqual(['voice-check', 'exercise', 'exercise', 'exercise', 'exercise', 'next', 'goal', 'next', 'song', 'record']);
  await row(page, '립트릴로 고음 연결하기').locator('[data-edit]').tap();
  await sheet(page).locator('[data-more]').tap(); await sheet(page).locator('[data-more]').tap();
  await page.locator('.sheet-foot button[type=submit]').tap();
  await expect(row(page, '립트릴로 고음 연결하기').locator('.pset-fixed b')).toHaveText('5분');
  // 레슨 지적 › 오늘은 빼기: out of today's list; 연습 추가 offers it back.
  await row(page, '호흡을 끊지 않기').locator('[data-edit]').tap();
  await sheet(page).locator('[data-remove]').tap();
  await expect(row(page, '호흡을 끊지 않기')).toHaveCount(0);
  await plan(page).locator('[data-add]').tap();
  await expect(page.locator('.pset-add-option[data-key="lead:lp:point:pt1"]')).toContainText('레슨 디렉션 · 다시 넣기');
  await page.locator('.sheet [data-close]').last().tap();
  // 곡에 적용하기 › 오늘 부를 곡: Memory, for today; its 녹음 follows.
  await row(page, '곡에 적용하기').locator('[data-edit]').tap();
  await expect(sheet(page).locator('[data-sheet-why]')).toHaveText('최근에 연습한 곡이라 넣었어요');
  await sheet(page).locator('select[name=applySong]').selectOption('s2');
  await page.locator('.sheet-foot button[type=submit]').tap();
  await expect(row(page, '곡에 적용하기').locator('strong')).toHaveText('곡에 적용하기 · Memory');
  await expect(row(page, '곡에 적용하기').locator('[data-song-why]')).toHaveText('오늘 고른 곡이에요');
  await expect(plan(page).locator('.pset-row[data-kind="record"] strong')).toHaveText('Memory');
  // The homework, the lesson point, the goal and the songs are as they were: only today's list changed.
  const after = await db(page);
  for (const key of ['assignments', 'scoreAnnotations', 'dailyGoals', 'songs', 'practices']) expect(after[key], key).toEqual(before[key]);
  // A reload (iOS reopening the page): the same list.
  const order = ['voice-check', 'exercise', 'exercise', 'exercise', 'exercise', 'next', 'goal', 'song', 'record'];
  await page.reload(); await ready(page);
  await expect(plan(page)).toBeVisible();
  expect(await kinds(page)).toEqual(order);
  await expect(row(page, '립트릴로 고음 연결하기').locator('.pset-fixed b')).toHaveText('5분');
  await expect(row(page, '곡에 적용하기').locator('strong')).toHaveText('곡에 적용하기 · Memory');
  // 오늘's card follows.
  await page.evaluate(() => { location.hash = '#/home'; }); await ready(page);
  // The card's tiles are drawn a moment after the screen itself: wait for them rather than read once.
  await expect.poll(() => card(page).locator('.vz-pc-tile').evaluateAll(els => els.map(e => e.dataset.label)).then(x => x.slice(-4))).toEqual(['디렉션', '개인', '곡', '녹음']);
  // Start: the set runs in that order (each step skipped to see the next).
  await card(page).locator('[data-set-pick]').tap();
  await plan(page).locator('[data-start]').tap();
  await expect(run(page)).toBeVisible();
  const names = [];
  for (let i = 0; i < order.length; i++) {
    await expect(run(page).locator('[data-run-count-all]')).toHaveText((i + 1) + ' / ' + order.length);
    names.push(await run(page).locator('[data-run-name] b').innerText());
    if (i === 7) await expect(run(page).locator('[data-run-song-why]')).toHaveText('오늘 고른 곡이에요');
    await run(page).locator('[data-run-skip]').tap();
  }
  expect(names).toEqual(['보이스 체크', '목 풀기', '호흡', '발성', '음감', '디렉션', '개인', '곡', '녹음']);
  await expect(page.locator('.pset-summary')).toBeVisible();
});

test('a set already started: 편집 on 오늘 and 순서 바꾸기 on the doing screen open the steps still to do', async ({page}, info) => {
  test.skip(!info.project.use.hasTouch, 'touch: the phone projects');
  await boot(page);
  // The owner's case: started (here at ① 보이스 체크, skipped), then 편집 on 오늘. Before 2026-12-01 this opened the
  // doing screen again, with nothing to change.
  await card(page).locator('[data-set-go]').first().tap();
  await expect(run(page)).toBeVisible();
  await run(page).locator('[data-run-skip]').tap();
  await expect(run(page).locator('[data-run-count-all]')).toHaveText('2 / 10');
  await page.evaluate(() => { location.hash = '#/home'; }); await ready(page);
  await card(page).locator('[data-set-pick]').tap();
  const edit = page.locator('[data-pset-edit]');
  await expect(edit).toBeVisible();
  await expect(run(page)).toHaveCount(0);
  const kindsOf = () => edit.locator('.pset-row').evaluateAll(els => els.map(e => e.dataset.kind));
  expect(await kindsOf()).toEqual(['exercise', 'exercise', 'exercise', 'exercise', 'goal', 'next', 'next', 'song', 'record']);
  // 레슨 지적 up above the 숙제, the 숙제 out for today.
  await edit.locator('.pset-row').filter({hasText:'호흡을 끊지 않기'}).locator('[data-edit]').tap();
  await sheet(page).locator('[data-up]').tap();
  await edit.locator('.pset-row').filter({hasText:'립트릴로 고음 연결하기'}).locator('[data-edit]').tap();
  await expect(sheet(page).locator('[data-remove]')).toHaveText('오늘은 빼기');
  await sheet(page).locator('[data-remove]').tap();
  expect(await kindsOf()).toEqual(['exercise', 'exercise', 'exercise', 'exercise', 'goal', 'next', 'song', 'record']);
  await edit.locator('[data-edit-done]').tap();
  await expect(run(page)).toBeVisible();
  await expect(run(page).locator('[data-run-count-all]')).toHaveText('2 / 9');
  // 순서 바꾸기 on the doing screen (its ready state): the same list; 녹음 out for this set.
  await run(page).locator('[data-run-edit]').tap();
  await edit.locator('.pset-row[data-kind="record"] [data-edit]').tap();
  await expect(sheet(page).locator('[data-remove]')).toHaveText('이번에는 빼기');
  await sheet(page).locator('[data-remove]').tap();
  await edit.locator('[data-edit-done]').tap();
  await expect(run(page).locator('[data-run-count-all]')).toHaveText('2 / 8');
  const names = [];
  for (let i = 1; i < 8; i++) { names.push(await run(page).locator('[data-run-name] b').innerText()); await run(page).locator('[data-run-skip]').tap(); }
  expect(names).toEqual(['목 풀기', '호흡', '발성', '음감', '개인', '레슨 디렉션', '곡']);
  // The 숙제 taken out stays out of today's list after the set; the homework itself is still there.
  expect((await db(page)).assignments[0].status).toBe('active');
});
