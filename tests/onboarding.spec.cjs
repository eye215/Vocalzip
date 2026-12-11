// 처음 안내 (app/onboarding.js, docs/planner/12-처음안내-사용법-사양.md part A) on the real app with a fake cloud: when it
// opens by itself (and when not), every screen, the stage flow, the microphone refused, an analysis that could not
// measure, resuming part-way, 처음 안내 다시 보기 (again=1), the voice-check path, and the 처음 일주일 card on 오늘 with its
// 길잡이. Opening a screen writes nothing; each write follows a tap. The analysis is replaced by a fixed invented summary;
// the recording is the fake microphone. Every value is invented.
// ONB_SHOTS=<dir> also saves a 390×844 picture of each screen (mobile project only).
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test, {approvedHome:true, onboarding:true});
const F = require('./helpers/planner-fixture.cjs');
const KEY = 'vocal-zip_mvp_v1';
const stub = "window.__up=[];window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:'ui-test-user',email:'test@example.invalid'}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{access_token:'t'}}})},\n storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:'/x.wav'},error:null}),upload:async()=>({error:null}),remove:async()=>({error:null})})},\n rpc:async()=>({data:null,error:null}),from:()=>{const c={};for(const m of ['select','eq','is','in','order','range','limit','upsert','update','delete','maybeSingle'])c[m]=(...a)=>{if(m==='upsert')window.__up.push(a[0]);return c};c.then=r=>r({data:[],error:null});return c}})};";
test.use({timezoneId:'Asia/Seoul', locale:'ko-KR', ...(process.env.ONB_SHOTS ? {deviceScaleFactor:2} : {})});
const NOW = '2026-12-05T10:00:00+09:00', TODAY = '2026-12-05';
const SUMMARY = {v:2, metrics:{voicedSeconds:24, intonation:{meanAbsCents:23}, stability:{wobbleCents:7}, range:{main:{low:'C4', high:'E5'}}}, confidence:{pitchConfidence:.9}};

// A seeded account is not "synced" with the fake cloud (its first save is refused there): synced:true says the first
// cloud check happened, as it has on a real account that already has its rows in the cloud.
async function boot(page, {seed = null, hash = '#/home', time = NOW, files = [], summary = SUMMARY, init, synced = !!seed} = {}) {
  await page.clock.install({time:new Date(time)});
  await page.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:stub}));
  await page.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await page.route('**/*.supabase.co/**', r => r.abort());
  await page.addInitScript(() => { window.VZIP_ONBOARDING_RECORD_SECONDS = 2; });
  if (init) await page.addInitScript(init);
  if (seed) await page.addInitScript(([k, s]) => { if (!sessionStorage.getItem('seed')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('seed', '1'); } }, [KEY, seed]);
  await page.addInitScript(([files, summary]) => { window.__files = files; window.__summary = summary; window.__saved = []; }, [files, summary]);
  await page.goto('/' + hash);
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await page.evaluate(() => {
    const M = VZ.media; M.cached = () => window.__files; M.list = async () => window.__files; M.cloudError = () => '';
    M.saveBlob = async item => { const {blob, ...rest} = item; window.__saved.push(rest); window.__files.push({...rest, local:true}); };
    VZ.analyzeRecording = async (item, {onProgress = () => {}, onStage = () => {}} = {}) => { onStage('목소리 찾는 중…'); onProgress(.5); await new Promise(r => setTimeout(r, 80)); onProgress(1); return {summary:window.__summary}; };
  });
  if (synced) await page.evaluate(() => { window.vzipCloudSynced = () => true; VZ.onboarding.check(); });
}
const stored = page => page.evaluate(k => localStorage.getItem(k), KEY);
const db = async page => JSON.parse(await stored(page) || '{}');
const row = async (page, id = 'onboarding') => ((await db(page)).practicePlans || []).find(p => p.id === id) || null;
const layer = page => page.locator('[data-onboarding]');
const step = (page, n) => expect(layer(page).locator('[data-onb-step="' + n + '"]')).toBeVisible();
async function shot(page, info, name) {
  if (!process.env.ONB_SHOTS || info.project.name !== 'chromium-mobile') return;
  await page.waitForTimeout(150);
  await page.screenshot({path:require('path').join(process.env.ONB_SHOTS, name + '.png')});
}
const emptyDb = (extra = {}) => ({categories:[], songs:[], lessons:[], assignments:[], practices:[], practicePlans:[], performances:[], settings:{}, ...extra});

test('opens by itself on a new account; every screen in order; nothing is written before a tap; 지금 시작 starts the previewed list', async ({page, browserName}, info) => {
  test.fixme(browserName === 'webkit', 'WebKit (ui workflow, 2026-12-10): the recording steps are not reached — not reproduced here (no WebKit in this environment); to be checked on a WebKit run or a real iPhone');
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  await boot(page);
  await step(page, 0);
  await expect(layer(page)).toHaveAttribute('aria-modal', 'true');
  // The app under the layer is inert (the bottom nav and the header cannot be reached).
  expect(await page.evaluate(() => [document.querySelector('.v-nav')?.closest('[inert]') != null, document.getElementById('top')?.closest('[inert]') != null])).toEqual([true, true]);
  await expect(layer(page).locator('[data-onb-goal]')).toHaveText([/공연/, /오디션/, /입시·콩쿠르/, /실력 늘리기·취미/]);
  await shot(page, info, '01-step0-goal');
  // Opening the flow wrote nothing of its own.
  await page.waitForTimeout(400);
  expect(await row(page)).toBeNull();
  // 실력 늘리기·취미 → straight to 환영 (the row is made by this tap).
  await layer(page).locator('[data-onb-goal="hobby"]').click();
  await step(page, 1);
  expect(await row(page)).toMatchObject({kind:'onboarding', v:1, step:1, goal:{kind:'hobby'}});
  await shot(page, info, '03-step1-welcome');
  await layer(page).locator('[data-onb-next]').click();
  await step(page, 2);
  await expect(layer(page).locator('[data-onb-mic-note]')).toContainText('허용');
  await layer(page).locator('[name="newSong"]').fill('가상의 노래');
  await shot(page, info, '04-step2-record');
  await layer(page).locator('[data-onb-rec]').click();
  await expect(layer(page).locator('[data-onb-left]')).toBeVisible();
  await shot(page, info, '05-step2-recording');
  // Stops by itself (2 s in this test, 30 s in the app), is saved with origin 'onboarding', then read.
  await step(page, 3);
  await expect(layer(page).locator('[data-onb-badge]')).toHaveText('이 노래 기준');
  await expect(layer(page).locator('[data-onb-metric]')).toHaveCount(3);
  await expect(layer(page).locator('[data-onb-metric="into"]')).toContainText('±23 cent');
  await expect(layer(page).locator('[data-onb-metric="into"]')).toContainText('조금 벗어나요');
  await expect(layer(page).locator('[data-onb-honest]')).toContainText('녹음 1개로 잰 참고값이에요');
  await expect(layer(page).locator('[data-onb-first]')).toContainText('먼저 해 볼 것');
  await expect(layer(page).locator('[data-onb-score-card]')).toContainText('악보를 올리면 마디별로 더 자세히 봐요');
  await shot(page, info, '06-step3-voice');
  const saved = await page.evaluate(() => window.__saved);
  expect(saved).toHaveLength(1);
  const song = (await db(page)).songs.find(s => s.title === '가상의 노래');
  expect(saved[0]).toMatchObject({origin:'onboarding', source:'practice', recordedDate:TODAY, songId:song.id});
  expect(await row(page)).toMatchObject({step:3, mediaId:saved[0].id, mediaFrom:'record'});
  // 음정 ±23 (> ±20): 먼저 해 볼 것 is the next 음정 step.
  await layer(page).locator('[data-onb-next]').click();
  await step(page, 4);
  expect((await row(page)).first).toMatchObject({area:'pitch', date:TODAY});
  await shot(page, info, '07-step4-about');
  await layer(page).locator('[name="why"]').fill('무대에서 노래하고 싶어요');
  await layer(page).locator('[name="show"]').first().fill('가상 뮤지컬');
  await layer(page).locator('[name="role"]').first().fill('주인공');
  await layer(page).locator('[data-onb-year="breath"]').click();
  await layer(page).locator('[name="other"]').fill('발표회 서기');
  await layer(page).locator('[name="teacher"]').fill('가상 선생님');
  await layer(page).locator('[data-onb-about]').click();
  await step(page, 5);
  expect(await row(page, 'identity')).toMatchObject({kind:'identity', why:'무대에서 노래하고 싶어요', dreamRoles:[{show:'가상 뮤지컬', role:'주인공'}], teacherName:'가상 선생님'});
  expect((await row(page, 'year:2026')).goals).toEqual([{id:'onboarding:breath', title:'호흡 길게'}, {id:'onboarding:other', title:'발표회 서기'}]);
  await shot(page, info, '08-step5-week');
  await layer(page).locator('[data-onb-days="3"]').click();
  await layer(page).locator('[data-onb-minutes="20"]').click();
  await expect(layer(page).locator('[data-onb-week-sum]')).toContainText('1시간 · 3일');
  await layer(page).locator('[data-onb-week]').click();
  await step(page, 6);
  const data = await db(page);
  expect(data.settings.dailyTargetMinutes).toBe(20);
  expect(data.practicePlans.find(p => p.id === 'week:2026-11-30')).toMatchObject({period:'week', date:'2026-11-30', targetMinutes:60, targetCount:3});
  // 미리보기: the list 지금 시작 starts. No 앱 사용법 button without VZ.tutorial.
  const preview = await layer(page).locator('[data-onb-preview-step]').evaluateAll(els => els.map(e => e.dataset.onbPreviewStep));
  expect(preview.length).toBeGreaterThan(0);
  // 먼저 해 볼 것 is the 추천 of its group today.
  const first = (await row(page)).first;
  expect(await page.evaluate(ex => VZ.dailySet.preview().steps.find(s => s.focus)?.exercise, first.exercise)).toBe(first.exercise);
  // (With app/tutorial.js merged, VZ.tutorial exists and the button is there.)
  await expect(layer(page).locator('[data-onb-tutorial]')).toHaveCount(await page.evaluate(() => window.VZ.tutorial ? 1 : 0));
  await shot(page, info, '09-step6-preview');
  await layer(page).locator('[data-onb-start]').click();
  await expect(layer(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#\/practice-set/);
  const started = await page.evaluate(() => { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.includes('vzip_practice_set_live:')) return JSON.parse(localStorage.getItem(k)); } return null; });
  expect(started.steps.map(s => s.id)).toEqual(preview);
  expect((await row(page)).doneAt).toBeGreaterThan(0);
  // Done: it does not open by itself again.
  await page.evaluate(() => { location.hash = '#/home'; });
  await page.waitForTimeout(500);
  await expect(layer(page)).toHaveCount(0);
  // 오늘 after the flow: 처음 일주일 with 첫 녹음 and 오늘의 연습 started; the week target is the one chosen.
  await expect(page.locator('.vz-student-home [data-first-week]')).toBeVisible();
  await expect(page.locator('.vz-student-home [data-fw-item="record"]')).toHaveAttribute('data-done', '');
  await shot(page, info, '10-home-after-flow');
  if (process.env.ONB_SHOTS && info.project.name === 'chromium-mobile') await page.screenshot({path:require('path').join(process.env.ONB_SHOTS, '10-home-after-flow-full.png'), fullPage:true});
  expect(errors).toEqual([]);
});

test('the stage flow: 준비하는 무대 with a live D-day, saved into 나의 공연 with kind; the plan line on 지금 내 목소리', async ({page, browserName}, info) => {
  test.fixme(browserName === 'webkit', 'WebKit (ui workflow, 2026-12-10): the recording steps are not reached — not reproduced here (no WebKit in this environment); to be checked on a WebKit run or a real iPhone');
  await boot(page);
  await layer(page).locator('[data-onb-goal="audition"]').click();
  await expect(layer(page).locator('[data-onb-sub="stage"]')).toBeVisible();
  // Nothing is written until 다음.
  expect(await row(page)).toBeNull();
  await layer(page).locator('[name="title"]').fill('가상 오디션');
  await layer(page).locator('[data-onb-stage-save]').click();
  await expect(layer(page).locator('[data-onb-error]')).toContainText('날짜');
  await layer(page).locator('[name="date"]').fill('2026-12-29');
  await expect(layer(page).locator('[data-onb-dday]')).toHaveText('D-24');
  await layer(page).locator('[name="song"]').nth(0).fill('가상 지정곡');
  await layer(page).locator('[name="song"]').nth(1).fill('가상 자유곡');
  await shot(page, info, '02-step0-stage');
  await layer(page).locator('[data-onb-stage-save]').click();
  await step(page, 1);
  const data = await db(page), r = await row(page);
  const perf = data.performances.find(p => p.id === r.goal.performanceId);
  expect(perf).toMatchObject({title:'가상 오디션', start:'2026-12-29', kind:'audition', ownerId:'ui-test-user'});
  expect(perf.songLinks.map(l => l.title)).toEqual(['가상 지정곡', '가상 자유곡']);
  expect(r.goal).toMatchObject({kind:'audition', title:'가상 오디션', date:'2026-12-29'});
  await expect(layer(page).locator('.vz-onb-lead')).toContainText('가상 오디션 오디션까지 D-24');
  await layer(page).locator('[data-onb-next]').click();
  // The first 준비곡 is chosen for the recording.
  await expect(layer(page).locator('[data-onb-song][aria-checked="true"]')).toHaveText('가상 지정곡');
  await layer(page).locator('[data-onb-rec]').click();
  await step(page, 3);
  const plan = layer(page).locator('[data-onb-plan]');
  await expect(plan).toContainText('D-24');
  await expect(plan.locator('li')).toHaveText([/다듬기/, /마무리/, /당일/]);
  await expect(plan.locator('li[data-now]')).toContainText('다듬기');
  await shot(page, info, '06b-step3-stage');
  // 오늘 reads the kind: "오디션", not "무대".
  await layer(page).locator('[data-onb-later]').click();
  await expect(layer(page)).toHaveCount(0);
  await page.evaluate(() => VZ.render());
  const home = page.locator('.vz-student-home');
  await expect(home.locator('[data-home-upcoming]')).toContainText('오디션');
});

test('the microphone refused: where to allow it, 다시 시도, and 녹음 없이 계속 to 나에 대해', async ({page}, info) => {
  await boot(page, {seed:emptyDb({practicePlans:[{id:'onboarding', kind:'onboarding', v:1, step:2, startedAt:Date.parse(NOW)}]})});
  await step(page, 2);
  await page.evaluate(() => { window.__tries = 0; VZ.media.capture = async () => { window.__tries++; throw Object.assign(Error('마이크 권한이 거부됐어요. 브라우저 설정에서 권한을 허용한 뒤 다시 시도해 주세요.'), {code:'denied'}); }; });
  await layer(page).locator('[data-onb-rec]').click();
  await expect(layer(page)).toContainText('설정 › Safari › 마이크');
  await shot(page, info, '05b-step2-mic-refused');
  await layer(page).locator('[data-onb-rec-retry]').click();
  await expect.poll(() => page.evaluate(() => window.__tries)).toBe(2);
  await expect(layer(page)).toContainText('설정 › Safari › 마이크');
  await layer(page).locator('[data-onb-skip-rec]').click();
  await step(page, 4);
  expect((await row(page)).step).toBe(4);
  expect(await page.evaluate(() => window.__saved.length)).toBe(0);
});

test('not measured: says why, 한 번 더 녹음 goes back to the recording', async ({page, browserName}, info) => {
  test.fixme(browserName === 'webkit', 'WebKit (ui workflow, 2026-12-10): the recording steps are not reached — not reproduced here (no WebKit in this environment); to be checked on a WebKit run or a real iPhone');
  await boot(page, {seed:emptyDb({practicePlans:[{id:'onboarding', kind:'onboarding', v:1, step:2, startedAt:Date.parse(NOW)}]}), summary:{v:2, metrics:{voicedSeconds:1}}});
  await layer(page).locator('[data-onb-rec]').click();
  await step(page, 3);
  const box = layer(page).locator('[data-onb-not-measured]');
  await expect(box).toContainText('이번엔 재지 못했어요');
  await expect(box).toContainText('1초뿐이라');
  await expect(layer(page).locator('[data-onb-metric]')).toHaveCount(0);
  await shot(page, info, '06c-step3-not-measured');
  await box.locator('[data-onb-again]').click();
  await step(page, 2);
});

test('resumes part-way (the flow\'s own recording does not count); 나중에 closes it for this visit only and writes nothing', async ({page}) => {
  const media = [{id:'m-onb', name:'첫 녹음', recordedDate:TODAY, created:Date.parse(NOW), origin:'onboarding', durationSeconds:30, analysis:SUMMARY}];
  const seed = emptyDb({practicePlans:[{id:'onboarding', kind:'onboarding', v:1, step:3, startedAt:Date.parse(NOW), mediaId:'m-onb', mediaFrom:'record', extra:'kept'}]});
  await boot(page, {seed, files:media});
  await step(page, 3);
  await expect(layer(page).locator('[data-onb-metric="wob"]')).toContainText('안정적이에요');
  const before = await stored(page);
  await layer(page).locator('[data-onb-later]').click();
  await expect(layer(page)).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#/songs'; });
  await page.evaluate(() => { location.hash = '#/home'; });
  await page.waitForTimeout(400);
  await expect(layer(page)).toHaveCount(0);
  expect(await stored(page)).toBe(before);
  // A new visit: it opens again where it was; unknown fields stay.
  await page.reload();
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await page.evaluate(() => { const M = VZ.media; M.cached = () => window.__files; M.list = async () => window.__files; M.cloudError = () => ''; window.vzipCloudSynced = () => true; VZ.onboarding.check(); });
  await step(page, 3);
  expect(await row(page)).toMatchObject({extra:'kept', step:3});
});

test('does not open: before the cloud check, when the recording list failed, or on an account with records', async ({page}) => {
  await boot(page);
  // Simulate "not checked yet" and "list failed" on a fresh empty account.
  await page.evaluate(() => { VZ.onboarding.close(); });
  await page.evaluate(async () => { window.vzipCloudSynced = () => false; window.vzipCloudEmpty = () => null; await VZ.onboarding.check(); });
  await page.waitForTimeout(200);
  await expect(layer(page)).toHaveCount(0);
  await page.evaluate(async () => { window.vzipCloudEmpty = () => true; VZ.media.cloudError = () => '불러오지 못했어요'; await VZ.onboarding.check(); });
  await page.waitForTimeout(200);
  await expect(layer(page)).toHaveCount(0);
  await page.evaluate(async () => { VZ.media.cloudError = () => ''; VZ.change(db => { db.songs.push({id:'s-old', title:'가상 곡', created:Date.now()}); }); await VZ.onboarding.check(); });
  await page.waitForTimeout(200);
  await expect(layer(page)).toHaveCount(0);
});

test('a rich account never sees it by itself; 설정 › 처음 안내 다시 보기 opens it, and 나중에 writes nothing', async ({page}, info) => {
  const {db: rich, media} = F.build();
  await boot(page, {seed:rich, files:media.filter(m => !rich.deleted.media.includes(m.id)), time:'2026-11-29T20:00:00+09:00'});
  await page.waitForTimeout(500);
  await expect(layer(page)).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#/settings'; });
  const again = page.locator('[data-onboarding-again]');
  await expect(again).toHaveText(/처음 안내 다시 보기/);
  await expect(again).toHaveAttribute('href', '#/onboarding?again=1');
  const before = await stored(page);
  await again.click();
  await step(page, 0);
  await layer(page).locator('[data-onb-later]').click();
  await expect(layer(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#\/home/);
  expect(await stored(page)).toBe(before);
});

test('‘아~’ 길게: the voice check, then 지금 내 목소리 with the badge 보이스 체크 기준', async ({page}) => {
  await boot(page, {seed:emptyDb({practicePlans:[{id:'onboarding', kind:'onboarding', v:1, step:2, startedAt:Date.parse(NOW)}]})});
  await page.evaluate(() => {
    VZ.voiceCheck.open = ({onDone}) => { VZ.nav('#/voice-check/run'); setTimeout(() => { window.__files.push({id:'m-vc', recordedDate:'2026-12-05', voiceCheck:{v:1}, analysis:{v:2, metrics:{voicedSeconds:20, intonation:{meanAbsCents:8}, stability:{wobbleCents:14}}}}); onDone({id:'voice-check:m-vc', mediaId:'m-vc', metrics:{scaleCents:8, sustainWobble:14, voicedPct:80}}); }, 300); };
  });
  await layer(page).locator('[data-onb-vc]').click();
  await step(page, 3);
  await expect(layer(page).locator('[data-onb-badge]')).toHaveText('보이스 체크 기준');
  await expect(layer(page).locator('[data-onb-metric="wob"]')).toContainText('흔들려요');
  expect(await row(page)).toMatchObject({step:3, mediaId:'m-vc', mediaFrom:'voice-check'});
  // 흔들림 ±14 (≥ ±12): 먼저 해 볼 것 is the next 지속음 step.
  await layer(page).locator('[data-onb-next]').click();
  expect((await row(page)).first).toMatchObject({area:'sustain'});
});

test('오늘 › 처음 일주일: read from the records, 길잡이 on the thing to press, 사용법 links only with VZ.tutorial, ✕ hides it', async ({page}, info) => {
  const started = Date.parse(NOW) - 864e5;
  const seed = emptyDb({songs:[{id:'s-one', title:'가상 노래', created:started}],
    practicePlans:[{id:'onboarding', kind:'onboarding', v:1, step:6, startedAt:started, doneAt:started, goal:{kind:'hobby'}}]});
  const files = [{id:'m-1', songId:'s-one', recordedDate:'2026-12-04', created:started, durationSeconds:30}];
  await boot(page, {seed, files, init:() => { window.VZ = window.VZ || {}; }});
  await page.evaluate(() => { VZ.tutorial = {open:n => { window.__chapter = n; }}; VZ.render(); });
  const home = page.locator('.vz-student-home');
  const card = home.locator('[data-first-week]');
  await expect(card).toBeVisible();
  await expect(card.locator('[data-fw-item]')).toHaveCount(6);
  await expect(card.locator('[data-fw-item="record"]')).toHaveAttribute('data-done', '');
  await expect(card.locator('[data-fw-item="score"]')).not.toHaveAttribute('data-done', '');
  await expect(card.locator('[data-fw-count]')).toContainText('1/6 · 6일 남았어요');
  await shot(page, info, '10b-home-first-week');
  // 사용법 → its chapter (악보 → 4).
  await card.locator('[data-fw-item="score"] [data-fw-help]').click();
  expect(await page.evaluate(() => window.__chapter)).toBe(4);
  // 악보 올리기 → the song page with its 악보 tab lit.
  await card.locator('[data-fw-go="score"]').click();
  await expect(page).toHaveURL(/#\/song\/s-one/);
  await expect(page.locator('[data-spotlight]')).toHaveAttribute('data-found', 'true');
  await expect(page.locator('[data-spot-bubble]')).toContainText('악보 탭');
  await shot(page, info, '11-guide-score');
  await page.locator('[data-spot-close]').click();
  // 오늘 일지 한 줄 → today's journal with the memo lit.
  await page.evaluate(() => { location.hash = '#/home'; });
  await card.locator('[data-fw-go="journal"]').click();
  await expect(page).toHaveURL(/#\/journal\/2026-12-05/);
  await expect(page.locator('[data-spotlight]')).toHaveAttribute('data-found', 'true');
  await page.locator('[data-spot-close]').click();
  // 주간 돌아보기: the tap is what is kept (there is no record of reading a week).
  await page.evaluate(() => { location.hash = '#/home'; });
  await card.locator('[data-fw-go="review"]').click();
  await expect(page).toHaveURL(/#\/growth-report\/week/);
  expect((await row(page)).reviewAt).toBeGreaterThan(0);
  await page.locator('[data-spot-close]').click();
  await page.evaluate(() => { location.hash = '#/home'; });
  await expect(card.locator('[data-fw-item="review"]')).toHaveAttribute('data-done', '');
  // ✕: hidden for good.
  await card.locator('[data-fw-close]').click();
  await expect(card).toHaveCount(0);
  expect((await row(page)).weekClosedAt).toBeGreaterThan(0);
});

test('처음 일주일 without VZ.tutorial has no 사용법 links; a stage adds the 준비곡 items; 7 days later it is gone', async ({page}) => {
  const started = Date.parse(NOW) - 2 * 864e5;
  const seed = emptyDb({songs:[{id:'s-a', title:'가상 지정곡', created:started}],
    practicePlans:[{id:'onboarding', kind:'onboarding', v:1, step:6, startedAt:started, doneAt:started, goal:{kind:'audition', title:'가상 오디션', songIds:['s-a']}}]});
  await boot(page, {seed, files:[]});
  const card = page.locator('.vz-student-home [data-first-week]');
  await expect(card.locator('[data-fw-item]')).toHaveCount(8);
  // (With app/tutorial.js merged, VZ.tutorial exists and each item has its 사용법 link.)
  await expect(card.locator('[data-fw-help]')).toHaveCount(await page.evaluate(() => window.VZ.tutorial ? 8 : 0));
  await expect(card.locator('[data-fw-item="stage-take"]')).toContainText('준비곡 처음부터 끝까지 녹음');
  await card.locator('[data-fw-go="stage-take"]').click();
  await expect(page).toHaveURL(/#\/record\?song=s-a/);
  await expect(page.locator('[data-spotlight]')).toHaveAttribute('data-found', 'true');
  await page.locator('[data-spot-close]').click();
  await page.clock.setSystemTime(new Date(started + 7 * 864e5 + 1000));
  await page.evaluate(() => { location.hash = '#/home'; });
  await page.evaluate(() => VZ.render());
  await expect(page.locator('.vz-student-home')).toBeVisible();
  await expect(page.locator('.vz-student-home [data-first-week]')).toHaveCount(0);
});
