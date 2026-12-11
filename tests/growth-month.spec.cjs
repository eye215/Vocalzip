// 성장 (app/growth-month.js, 성장 구조 정리 2026-11-29) in the real app with the invented data set of
// tests/growth-characterization.fixture.cjs (Friday 2026-11-13, Korea) plus a homework and a 레슨 지적 체크:
//   요약 (n월 한마디 · 달라진 것 · 다음 연습 · 연습량 · 목 상태 · 단계), 지표 (지표 6가지 · 어느 곡에서 변했나 · 음역), a period's
//   report page (한 것 and 주간 요약 · 월별 리포트 · 전체 리포트), 곡마다 자세히 (전체 · 곡별, 연습 녹음 포함), the period switch
//   (주 · 월 · 전체, kept on the device) with ‹ ›, the old addresses (#/growth-flow, #/growth-changes, #/weekly-summary …)
//   leading to where their content is now, 뒤로, phone and iPad.
// The switch OFF must show 결과 리포트's numbers: the 월 report is compared with the pinned snapshot
// (tests/growth-characterization.snapshot.json).
const {test, expect} = require('@playwright/test');
const fs = require('node:fs'), path = require('node:path');
require('./legacy-session-mode.cjs')(test);
const {period, move, openReport} = require('./growth-me-helpers.cjs');
const KEY = 'vocal-zip_mvp_v1';
const SHOTS = process.env.GROWTH_MONTH_SHOTS || '';
const stub = `window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:'ui-test-user',email:'test@example.invalid'}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{access_token:'t'}}})},
 storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:'/x.wav'},error:null}),upload:async()=>({error:null}),remove:async()=>({error:null})})},
 from:()=>{const c={};for(const m of ['select','eq','is','order','range','upsert','update','delete','maybeSingle'])c[m]=()=>c;c.then=r=>r({data:[],error:null});return c}})};`;
const {NOW, MEDIA, DB} = require('./growth-characterization.fixture.cjs');
const SNAPSHOT = JSON.parse(fs.readFileSync(path.join(__dirname, 'growth-characterization.snapshot.json'), 'utf8'))['Asia/Seoul'];
const SEED = {...DB,
  assignments:[{id:'hw1', title:'후렴 호흡 자리 표시하고 부르기', songId:'s1', status:'active', startDate:'2026-11-10', dueDate:'2026-11-16'}],
  scoreAnnotations:[
    {id:'point:p1', kind:'score-point', songId:'s2', measures:{from:12, to:13}, text:'첫 음 미리 준비', created:1},
    {id:'point-run:r1', kind:'score-point-run', songId:'s2', date:'2026-11-05', at:2, results:{'point:p1':'kept'}},
    {id:'point-run:r2', kind:'score-point-run', songId:'s2', date:'2026-11-12', at:3, results:{'point:p1':'missed'}}
  ]};
/** Every text fragment under the element, as tests/growth-characterization.spec.cjs reads a screen. */
const texts = () => (root => { const out = [], w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { if (n.parentElement.closest('script,style,[data-range-flow],[data-precision-entry],[data-precision-report-entry],[data-growth-changes]')) continue; const t = n.nodeValue.replace(/\s+/g, ' ').trim(); if (t) out.push(t); } return out; });
async function boot(page, {hash = '#/vocal-growth', seed = SEED} = {}) {
  page.__errors = [];
  page.on('pageerror', e => page.__errors.push(e.message));
  await page.clock.setFixedTime(new Date(NOW));
  await page.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:stub}));
  await page.route('**/r2-config.js*', r => r.fulfill({contentType:'application/javascript', body:"window.VZIP_R2_ENDPOINT='';"}));
  await page.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await page.route('**/*.supabase.co/**', r => r.abort());
  await page.addInitScript(([k, s]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, s); sessionStorage.setItem('seeded', '1'); } }, [KEY, JSON.stringify(seed)]);
  // The media list comes straight from the fixture (no files), on every load.
  await page.addInitScript(rows => { window.__rows = rows; }, MEDIA);
  await page.goto('/#/home');
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await page.evaluate(() => { window.vzipCloudSignedIn = () => false; window.vzipReadMedia = async () => window.__rows.map(r => ({...r})); VZ.media.invalidate(); });
  if (hash) { await page.evaluate(h => { location.hash = h; }, hash); }
}
/** After a reload: the fixture list again (the device store of the test browser is empty). */
async function reload(page) {
  await page.reload();
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await page.evaluate(() => { window.vzipReadMedia = async () => window.__rows.map(r => ({...r})); VZ.media.invalidate(); const h = location.hash; location.hash = '#/home'; location.hash = h; });
}
const section = (page, key) => page.locator('[data-gm-section="' + key + '"]');
const tile = (page, key) => page.locator('[data-gm-tile="' + key + '"] strong');
const lines = page => page.locator('[data-growth-changes] [data-gc-song]').evaluateAll(els => els.map(e => e.dataset.gcSong));
const overflow = page => page.evaluate(() => ({wide:document.documentElement.scrollWidth > innerWidth + 1,
  over:[...document.querySelectorAll('#view *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 1 && !e.closest('.growth-chart,.growth-jumps'); }).length}));
test.use({timezoneId:'Asia/Seoul', locale:'ko-KR'});
test.afterEach(async ({page}) => expect(page.__errors || []).toEqual([]));

const to = (page, hash) => page.evaluate(h => { location.hash = h; }, hash);
const word = page => page.locator('[data-gm-section="word"]');

test('요약 for 월 (the default): 11월 한마디, 달라진 것, 다음 연습 (three), 연습량 · 목 상태, 단계 — and nothing of the old rows', async ({page}) => {
  await boot(page);
  await expect(page.locator('.growth-top-tabs a')).toHaveText(['요약', '달력', '지표', '곡']); // 달력 added 2026-12-06 (기록 left the dock)
  await expect(page.locator('#top [data-gm-period-open]')).toHaveText('이번 달 · 11월');
  // 11월 한마디: the sentence, what it compares, how many analysed recordings it read, 측정값 기반 참고.
  await expect(word(page).locator('h2')).toHaveText('11월 한마디');
  await expect(page.locator('[data-gm-word]')).toHaveText(/\S.*요\.$/);
  const analysed = await page.evaluate(async () => VZ.growthDataset(await VZ.media.list()).rows.filter(r => !r.deleted && r.analysed && r.date >= '2026-11-01' && r.date <= '2026-11-30').length);
  await expect(page.locator('[data-gm-word-basis]')).toHaveText('지난달과 비교 · 분석한 녹음 ' + analysed + '개 · 측정값 기반 참고');
  expect(await word(page).evaluate(n => getComputedStyle(n).backgroundImage)).toMatch(/^linear-gradient/);
  await expect(page.locator('[data-gm-ai]')).toHaveAttribute('href', '#/growth-report/month/2026-11?ai=1');
  await expect(page.locator('[data-gm-period-report]')).toHaveAttribute('href', '#/growth-report/month/2026-11');
  await expect(page.locator('[data-gm-period-report]')).toHaveText('11월 리포트');
  // 달라진 것: the month's measures that got better / worse, before → after as the month report says them.
  const want = await page.evaluate(async () => (VZ.monthlyGrowthDetail(await VZ.media.list(), {month:'2026-11'}).rows || []).filter(r => r.d.judged && !r.d.reference && r.agg.compared && r.agg.before != null && ['better', 'worse'].includes(r.agg.state))
    .map(r => [r.d.id, r.agg.state, r.agg.before, r.agg.after]));
  expect(want.length).toBeGreaterThan(0);
  const changed = page.locator('[data-gm-section="changed"]');
  await expect(changed.locator('h2')).toHaveText('달라진 것');
  await expect(changed.locator('.gm-card-head > span')).toHaveText('지난달 → 이번 달');
  const better = want.filter(w => w[1] === 'better').slice(0, 2), worse = want.filter(w => w[1] === 'worse').slice(0, 2);
  expect(await changed.locator('[data-gm-changed]').evaluateAll(els => els.map(e => e.dataset.gmChanged))).toEqual([...better, ...worse].map(w => w[0]));
  const first = changed.locator('[data-gm-changed]').first();
  await expect(first.locator('.gm-word-chip')).toHaveText(want[0][1] === 'better' ? '좋아짐' : '아쉬움');
  await expect(first.locator('.gm-changed-vals')).toHaveText('±' + want[0][2] + '→±' + want[0][3] + ' cent');   // the unit once, on the later value
  expect(await first.locator('.gm-word-chip').evaluate(n => getComputedStyle(n).backgroundColor)).toBe('rgb(239, 232, 252)');
  await expect(changed.locator('[data-gm-to-metrics]')).toHaveAttribute('href', '#/growth-metrics');
  // 다음 연습: the first three of the ONE list (숙제 first, then the missed lesson point, 기본기), and the whole list.
  const next = page.locator('[data-gm-section="next"]'), items = next.locator('.gm-next-item');
  await expect(items).toHaveCount(3);
  const all = await page.evaluate(() => VZ.nextPractice({media:VZ.media.cached()}).items.filter(x => !x.doneToday).length);
  await expect(next.locator('[data-gm-next-sub]')).toHaveText('오늘 할 것 ' + all + '개');
  await expect(next.locator('[data-gm-next-all]')).toHaveText('전체 ' + all + '개 보기');
  await expect(next.locator('[data-gm-next-all]')).toHaveAttribute('href', '#/next-practice');
  await expect(items.nth(0).locator('[data-gm-chip]').first()).toHaveText('디렉션');
  await expect(items.nth(0)).toContainText('후렴 호흡 자리 표시하고 부르기');
  await expect(items.nth(1).locator('[data-gm-chip]').first()).toHaveText('레슨 디렉션');
  await expect(items.nth(1)).toContainText('12–13마디 · 첫 음 미리 준비');
  await expect(items.nth(2).locator('[data-gm-chip]').first()).toHaveText('기본기');
  // 목표에 담기 (the homework): today's goal as every screen makes it (VZ.nextPractice.addGoal), then 담김; once.
  await items.nth(0).locator('[data-gm-np-add]').click();
  await expect(items.nth(0).locator('[data-gm-np-added]')).toHaveText('담김');
  expect(await page.evaluate(() => VZ.db.dailyGoals.filter(g => g.date === VZ.today() && g.source === 'homework' && g.sourceId === 'hw1').length)).toBe(1);
  // The 한마디's own 목표에 담기 (the first measured item): the same goal 전체 분석's 목표 담기 makes, once.
  const suggest = page.locator('[data-gm-suggest]');
  await expect(suggest).toContainText('목표에 담기');
  expect(await suggest.evaluate(n => getComputedStyle(n).backgroundColor)).toBe('rgb(255, 255, 255)');
  await suggest.click();
  await expect(page.locator('[data-gm-suggest]')).toBeDisabled();
  await expect(page.locator('[data-gm-suggest]')).toContainText('담김');
  const goals = await page.evaluate(() => VZ.db.dailyGoals.filter(g => g.date === VZ.today() && g.sourceId === 'overall-growth').map(g => g.id));
  expect(goals).toHaveLength(1);
  expect(goals[0]).toMatch(/^overall-growth:2026-11-13:/);
  // 연습량 · 목 상태 (one dot a day of November; 보이스 체크 on 10–12, no rating yet).
  const prac = page.locator('[data-gm-tile2="practice"]');
  await expect(prac).toHaveAttribute('href', '#/practice-stats');
  await expect(prac.locator('.gm-tile2-num')).toHaveText(/^\d+ 분\/일$/);
  await expect(prac.locator('.gm-tile2-foot')).toHaveText(/^(늘었어요↗ 지난달보다 \+\d+분|줄었어요↘ 지난달보다 −\d+분|비슷해요→ 지난달과 같아요)$/);
  const cond = page.locator('[data-gm-tile2="condition"]');
  await expect(cond).toHaveAttribute('href', '#/voice-check');
  await expect(cond.locator('.gm-dots i')).toHaveCount(30);
  await expect(cond.locator('[data-dot="later"]')).toHaveCount(17);
  await expect(cond.locator('[data-dot="checked"]')).toHaveCount(3);
  await expect(cond.locator('.gm-tile2-foot')).toHaveText('점수 없음기록 3일');
  // A rating given meanwhile shows without leaving (the record changed: the tiles are drawn again in place).
  await page.evaluate(() => VZ.change(db => { db.practices.find(p => p.id === 'voice-check:vc3').voiceCheck.selfRating = 4; }));
  await expect(cond.locator('.gm-tile2-num')).toHaveText('4.0 /5 평균');
  await expect(cond.locator('.gm-tile2-foot')).toHaveText('좋음기록 3일');
  // 단계: the level chip as 오늘 shows it and the eight 기본기 chips with five segments, each opening its own page.
  const lv = await page.evaluate(() => { const x = VZ.levels.now(); return {level:x.level, name:x.name, toNext:x.toNext, areas:VZ.levels.areas().map(a => a.id)}; });
  await expect(page.locator('[data-gme-lv]')).toHaveText('Lv ' + lv.level + ' ' + lv.name);
  await expect(page.locator('[data-gme-lv]')).toHaveAttribute('href', '#/levels');
  await expect(page.locator('[data-gme-lv-text]')).toHaveText(lv.toNext == null ? '가장 높은 단계예요' : '다음 단계까지 ' + lv.toNext + '점');
  expect(await page.locator('[data-gme-area]').evaluateAll(els => els.map(e => e.dataset.gmeArea))).toEqual(lv.areas);
  await expect(page.locator('[data-gme-area] .gme-seg').first().locator('i')).toHaveCount(5);
  await expect(page.locator('[data-gme-area]').first()).toHaveAttribute('href', '#/levels/' + lv.areas[0]);
  // The old parts of 나 live elsewhere now: no 연습 구성, rows, report fold or 지표 here.
  for (const sel of ['[data-gm-section="mix"]', '[data-gm-section="rows"]', '[data-gm-fold]', '[data-gm-report]', '[data-gm-metric]', '[data-gm-section="done"]']) await expect(page.locator(sel), sel).toHaveCount(0);
  await page.locator('[data-gme-lv]').click();
  await expect(page).toHaveURL(/#\/levels$/);
  await expect(page.locator('.lv-tile')).toHaveCount(8);
  await page.locator('[data-back]').click();
  await expect(page).toHaveURL(/#\/vocal-growth$/);
});

test('period switch 주 · 월 · 전체 and ‹ › on 요약: the address says it, the tabs and links follow, and it is kept', async ({page}) => {
  await boot(page);
  await expect(page.locator('[data-gm-period-panel]')).toBeHidden();
  await period(page, 'week');
  await expect(page.locator('[data-gm-period]')).toHaveText(['주', '월', '전체']);
  await expect(page).toHaveURL(/#\/vocal-growth\?period=week$/);       // replaced, not added to the history
  await expect(page.locator('[data-gm-label]')).toHaveText('2026년 11월 9일 – 15일 이번 주');
  await expect(word(page).locator('h2')).toHaveText('이번 주 한마디');
  await expect(page.locator('[data-gm-word-basis]')).toHaveText(/^지난주와 비교 · /);
  await expect(page.locator('[data-gm-ai]')).toHaveCount(0);                 // no 주간 AI 종합
  // 달라진 것 of a week reads its month's numbers, and says so beside the header (the hero compares the week).
  await expect(page.locator('[data-gm-section="changed"] .gm-card-head > span')).toHaveText('11월 기준 · 지난달 → 이번 달');
  await expect(page.locator('[data-gm-period-report]')).toHaveText('주간 요약');
  await expect(page.locator('[data-gm-move="1"]')).toBeDisabled();
  await move(page, -1);
  await expect(page).toHaveURL(/#\/vocal-growth\?period=week&week=2026-11-02$/);
  await expect(page.locator('[data-gm-label]')).toHaveText('2026년 11월 2일 – 8일');
  await expect(page.locator('#top [data-gm-pill-text]')).toHaveText('11월 2일 주');
  await expect(word(page).locator('h2')).toHaveText('11월 2일 주 한마디');
  await expect(page.locator('[data-gm-period-report]')).toHaveAttribute('href', '#/growth-report/week/2026-11-02');
  await expect(page.locator('.growth-top-tabs a[data-growth-tab="metrics"]')).toHaveAttribute('href', '#/growth-metrics?period=week&week=2026-11-02');
  await move(page, 1);
  await expect(page.locator('[data-gm-label]')).toHaveText('2026년 11월 9일 – 15일 이번 주');
  await expect(page.locator('.growth-top-tabs a[data-growth-tab="metrics"]')).toHaveAttribute('href', '#/growth-metrics');
  await period(page, 'month');
  await expect(page).toHaveURL(/#\/vocal-growth\?period=month$/);
  await move(page, -1);
  await expect(page).toHaveURL(/#\/vocal-growth\?period=month&month=2026-10$/);
  await expect(page.locator('[data-gm-label]')).toHaveText('2026년 10월');
  await expect(word(page).locator('h2')).toHaveText('10월 한마디');
  await expect(page.locator('[data-gm-section="changed"] .gm-card-head > span')).toHaveText('지난달 → 10월');
  // 지표 keeps the past month (the tab carries it) and 요약 again.
  await page.locator('.growth-top-tabs a[data-growth-tab="metrics"]').click();
  await expect(page).toHaveURL(/#\/growth-metrics\?period=month&month=2026-10$/);
  await expect(page.locator('#top [data-gm-pill-text]')).toHaveText('10월');
  await page.locator('.growth-top-tabs a[data-growth-tab="summary"]').click();
  await expect(page).toHaveURL(/#\/vocal-growth\?period=month&month=2026-10$/);
  await period(page, 'all');
  await expect(page).toHaveURL(/#\/vocal-growth\?period=all$/);
  await expect(page.locator('[data-gm-move]')).toHaveCount(0);
  await expect(page.locator('[data-gm-label]')).toHaveText('지금까지 전체');
  await expect(word(page).locator('h2')).toHaveText('지금까지 한마디');
  await expect(page.locator('[data-gm-section="changed"] .gm-card-head > span')).toHaveText('처음 → 최근');
  await expect(page.locator('[data-gm-ai]')).toHaveAttribute('href', '#/growth-report/all?ai=1');
  await expect(page.locator('[data-gm-ai]')).toHaveText('AI 전체 종합');
  // Kept on the device: a reload opens 전체 again, and so does the bare address.
  await reload(page);
  await expect(page.locator('[data-gm-period="all"]')).toHaveAttribute('aria-pressed', 'true');
  await to(page, '#/home'); await to(page, '#/vocal-growth');
  await expect(page.locator('#top [data-gm-pill-text]')).toHaveText('전체');
});

test('기간 리포트: ONE page, 주 · 월 · 전체 pill tabs and ‹ ›, that period\'s report with the same numbers as pinned (한 것 is on 연습 시간)', async ({page}) => {
  await boot(page, {hash:'#/growth-report/week/2026-11-09'});
  await expect(page.locator('#top h1')).toHaveText('기간 리포트');
  await expect(page.locator('[data-gm-period-panel]')).toBeVisible();          // no pill here: the control is on the page
  await expect(page.locator('.gm-rp-tab')).toHaveText(['주', '월', '전체']);
  await expect(page.locator('[data-gm-period="week"]')).toHaveAttribute('aria-pressed', 'true');
  // Pill tabs without a track: only the chosen one has a background.
  expect(await page.locator('.gm-rp-tabs').evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  expect(await page.locator('[data-gm-period="month"]').evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  expect(await page.locator('[data-gm-period="week"]').evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(239, 232, 252)');
  // 이번 주에 한 것 went to 연습 시간 (성장 하위 화면 합치기 8번): one quiet link instead.
  await expect(section(page, 'done')).toHaveCount(0);
  await expect(page.locator('[data-gm-practice-stats]')).toHaveAttribute('href', '#/practice-stats');
  // The same numbers as 주간 요약 of that week (pinned in the snapshot: 연습 시간 52분).
  const week = SNAPSHOT.weekly['2026-11-09'];
  expect(week.slice(week.indexOf('연습 시간'), week.indexOf('연습 시간') + 2)).toEqual(['연습 시간', '52분']);
  const weekly = page.locator('[data-gm-report="week"]');
  await expect(weekly).toHaveAttribute('data-week', '2026-11-09');
  await expect(weekly.locator('[data-ws-minutes]')).toHaveText('52분');
  await expect(weekly.locator('.ws-week, [data-ws-tab]')).toHaveCount(0);      // the page's switch and ‹ › are its controls
  await expect(page.locator('[data-gm-week-ai]')).toContainText('주간 AI 종합은 없어요. 월·전체 탭에서 AI 월간 종합 · AI 전체 종합을 받을 수 있어요.');
  await expect(page.locator('[data-monthly-ai], [data-overall-ai]')).toHaveCount(0);
  await move(page, -1);
  await expect(page).toHaveURL(/#\/growth-report\/week\/2026-11-02$/);
  await expect(page.locator('[data-gm-label]')).toHaveText('2026년 11월 2일 – 8일');
  await expect(weekly).toHaveAttribute('data-week', '2026-11-02');
  const before = SNAPSHOT.weekly['2026-11-02'];
  await expect(weekly.locator('[data-ws-minutes]')).toHaveText(before[before.indexOf('연습 시간') + 1]);
  // 월: November — 한 것 of the month, then 월별 리포트 as it was (이달의 변화 · 6가지 지표 · AI 월간 종합 · 다음 연습 · 지난 기록).
  await period(page, 'month');
  await expect(page).toHaveURL(/#\/growth-report\/month\/2026-11$/);
  await expect(page.locator('#top h1')).toHaveText('기간 리포트');
  await expect(page.locator('[data-gm-label]')).toHaveText('2026년 11월 이번 달');
  await expect(section(page, 'done')).toHaveCount(0);
  const report = page.locator('[data-gm-report="month"]');
  await expect(report.locator('[data-month-section="results"] .growth-metric')).toHaveCount(6);
  await expect(report.locator('[data-monthly-ai]')).toBeVisible();
  await expect(report.locator('[data-month-section="practice"] h2').first()).toHaveText('다음 연습');
  await expect(report.locator('[data-month-section="practice"] [data-np-all]')).toHaveAttribute('href', '#/next-practice');
  await expect(page.locator('[data-gm-flow], [data-growth-select], .growth-page-header')).toHaveCount(0);
  await move(page, -1);
  await expect(page).toHaveURL(/#\/growth-report\/month\/2026-10$/);
  await expect(page.locator('[data-gm-label]')).toHaveText('2026년 10월');
  await expect(page.locator('#top h1')).toHaveText('기간 리포트');
  const pinned = SNAPSHOT.monthly['2026-10'], from = pinned.indexOf('이달의 변화'), to_ = pinned.indexOf('AI 월간 종합', from);
  const results = page.locator('[data-gm-report="month"] [data-month-section="results"]');
  await expect(results).toBeVisible();
  expect(await results.evaluate(texts())).toEqual(pinned.slice(from, to_));
  // 지난 기록's month buttons move the page to that month.
  await page.locator('[data-gm-report="month"] [data-month-section="history"] > summary').click();
  await page.locator('[data-gm-report="month"] [data-month="2026-09"]').click();
  await expect(page).toHaveURL(/#\/growth-report\/month\/2026-09$/);
  await expect(page.locator('[data-gm-label]')).toHaveText('2026년 9월');
  // 전체: no arrows; 전체 리포트.
  await period(page, 'all');
  await expect(page).toHaveURL(/#\/growth-report\/all$/);
  await expect(page.locator('#top h1')).toHaveText('기간 리포트');
  await expect(page.locator('[data-gm-move]')).toHaveCount(0);
  await expect(page.locator('[data-gm-label]')).toHaveText('처음부터 지금까지');
  await expect(section(page, 'done')).toHaveCount(0);
  // 지금까지의 목소리 is a light card now (it was near-black).
  expect(await page.locator('[data-gm-report="all"] .growth-hero').evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(255, 255, 255)');
  await expect(page.locator('[data-gm-report="all"] [data-overall-body] .growth-stats-grid .growth-stat')).toHaveCount(6);
  await expect(page.locator('[data-gm-report="all"] [data-overall-ai]')).toBeVisible();
  await expect(page.locator('[data-gm-week-ai]')).toHaveCount(0);
  // 요약's link opens the period it is at.
  await to(page, '#/vocal-growth?period=month&month=2026-10');
  await openReport(page);
  await expect(page).toHaveURL(/#\/growth-report\/month\/2026-10$/);
  await page.locator('[data-back]').click();
  await expect(page).toHaveURL(/#\/vocal-growth\?period=month&month=2026-10$/);
});

test('지표: 지표 6가지 with the flow, 어느 곡에서 변했나 for the chosen measure (each row → its 곡 분석), 음역, 분석 기준', async ({page}, info) => {
  await boot(page, {hash:'#/growth-metrics'});
  await expect(page.locator('.growth-top-tabs a[aria-current="page"]')).toHaveText('지표');
  // 지표 6가지: the month report's numbers; the chosen tile's flow with the month line, the glow and a few stars.
  const tiles = page.locator('[data-gm-metric]');
  await expect(tiles.locator('span')).toHaveText(['음정 정확도', '음정 안정성', '호흡 유지', '고음 안정성', '안정 최고음', '파사지오']);
  await expect(tiles.first()).toHaveAttribute('aria-pressed', 'true');
  const card = await page.evaluate(async () => { const r = VZ.monthlyGrowthDetail(await VZ.media.list(), {month:'2026-11'}).rows.find(x => x.d.id === 'intonation'); return window.VzipGrowthMetrics.fmt('intonation', r.agg.compared && r.agg.after != null ? r.agg.after : r.agg.current); });
  expect((await tiles.first().locator('b').textContent()).replace(/\s*[↗↘→↕]$/, '').trim()).toBe(card);
  const flow = page.locator('[data-gm-mx-flow]');
  await expect(flow.locator('.gm-mx-name')).toHaveText('음정 정확도');
  await expect(flow.locator('.gm-mx-big')).toHaveText(card);
  await expect(flow.locator('[data-gm-mx-graph="intonation"] polyline')).toHaveCount(1);
  await expect(flow.locator('[data-gm-mx-divider]')).toHaveCount(1);
  await expect(flow.locator('svg text').filter({hasText:'11월'})).toHaveCount(1);
  await expect(flow.locator('[data-gm-mx-glow]')).toHaveCount(1);
  await expect(flow.locator('.gm-stars i')).toHaveCount(3);
  await expect(flow.locator('[data-gm-mx-stats]')).toHaveText(/^처음 .+평균 .+최고 .+녹음 \d+개$/);
  // The big number and the row under the chart are counted differently: said once, with the row's unit (2026-12-11).
  await expect(flow.locator('[data-gm-mx-basis]')).toHaveText(/^위 큰 숫자는 월별 리포트가 견준 곡의 평균이에요\. 처음·평균·최고는 그래프에 그린 녹음 \d+개로 냈어요 · 단위 cent\.$/);
  // A tile's value is never cut: the unit is a small part of it and the value may wrap.
  expect(await page.locator('[data-gm-metric="intonation"] b').evaluate(b => [getComputedStyle(b).textOverflow, !!b.querySelector('small.gm-u'), b.scrollWidth <= b.clientWidth + 1])).toEqual(['clip', true, true]);
  await expect(flow.locator('[data-gm-mx-unit]')).toHaveText('점 하나 = 주 평균');
  // 어느 곡에서 변했나: the month report's own per-song rows of that measure, before → after with the word.
  const per = id => page.evaluate(async id => VZ.monthlyGrowthDetail(await VZ.media.list(), {month:'2026-11'}).rows.find(x => x.d.id === id).agg.rows
    .filter(x => ['better', 'worse', 'mixed', 'changed', 'similar'].includes(x.state) && x.before != null && x.after != null).map(x => [x.songId, x.state, x.before, x.after]), id);
  const where = page.locator('[data-gm-section="where"]');
  await expect(where.locator('h2')).toHaveText('어느 곡에서 변했나');
  await expect(where.locator('[data-gm-where-metric]')).toHaveText('음정 정확도');
  const rows = await per('intonation');
  expect(rows.length).toBeGreaterThan(0);
  expect((await where.locator('[data-gm-where]').evaluateAll(els => els.map(e => e.dataset.gmWhere))).sort()).toEqual(rows.map(r => r[0]).sort());
  for (const [songId, state, b, a] of rows) {
    const row = where.locator('[data-gm-where="' + songId + '"]');
    await expect(row).toHaveAttribute('data-state', state);
    await expect(row.locator('.gm-where-vals')).toHaveText('±' + b + '→±' + a + ' cent');
    await expect(row).toHaveAttribute('href', '#/growth-song/' + songId + '?month=2026-11');
  }
  // Another measure: the flow and the songs follow it.
  await tiles.nth(1).click();
  await expect(tiles.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-gm-mx-flow] .gm-mx-name')).toHaveText('음정 안정성');
  await expect(where.locator('[data-gm-where-metric]')).toHaveText('음정 안정성');
  expect(await where.locator('[data-gm-where]').count()).toBe((await per('stability')).length);
  await tiles.nth(5).click();
  await expect(page.locator('[data-gm-mx-flow]')).toContainText('파사지오는 참고로만 봐요');
  await expect(page.locator('[data-gm-mx-flow] svg')).toHaveCount(0);
  await expect(page.locator('[data-gm-where-empty]')).toContainText('파사지오는 곡끼리 견주지 않고');
  // 음역 (the 음역 model's month rows) and the footnote.
  await expect(page.locator('[data-gm-section="range"] h2')).toHaveText('음역');
  await expect(page.locator('[data-gm-section="range"] :is([data-gm-range-line],[data-gm-range-empty])')).toBeVisible();
  await expect(page.locator('[data-gm-range-more]')).toHaveAttribute('href', '#/growth-report/all');
  await expect(page.locator('[data-gm-foot]')).toHaveText(/^숫자는 측정값이에요\. 선생님 평가가 아니에요\. 분석 기준/);
  await expect(page.locator('[data-gm-basis-link]')).toHaveAttribute('href', '#/growth-basis');
  // A row opens its 곡 분석 at that month; 뒤로 comes back with the measure still chosen.
  await tiles.first().click();
  await where.locator('[data-gm-where]').first().click();
  await expect(page).toHaveURL(/#\/growth-song\/\w+\?month=2026-11$/);
  await page.locator('[data-back]').click();
  await expect(page).toHaveURL(/#\/growth-metrics$/);
  await expect(page.locator('[data-gm-metric="intonation"]')).toHaveAttribute('aria-pressed', 'true');
  // 곡마다 자세히 is no page of its own any more: it is folded under 어느 곡에서 변했나 (성장 하위 화면 합치기 2번).
  await expect(page.locator('[data-gm-to-changes]')).toHaveCount(0);
  await expect(where.locator('[data-gm-where-more]')).not.toHaveAttribute('open', '');
  await expect(where.locator('[data-gm-practice]')).toBeVisible();
  // 주: the numbers stay the month's (said), the flow draws that week only.
  await period(page, 'week');
  await expect(page.locator('[data-gm-mx-month]')).toContainText('11월 기준');
  await expect(page.locator('[data-gm-mx-unit]')).toContainText('하루 평균');
});

/** 지표 › 어느 곡에서 변했나 › 곡별로 달라진 것 opened (what the 곡마다 자세히 page had). */
async function openWhereMore(page) {
  // The page is drawn again once the whole list is read: a tap that lands on the first drawing is tried again.
  await expect(async () => {
    const fold = page.locator('[data-gm-where-more]');
    if (await fold.getAttribute('open') === null) await fold.locator('> summary').click();
    await expect(page.locator('[data-growth-changes] [data-gc-song]').first()).toBeVisible({timeout:3000});
  }).toPass({timeout:20000});
}
test('어느 곡에서 변했나 carries 곡마다 자세히: 연습 녹음 포함 (off by default; the report keeps 결과 리포트 numbers, as pinned), the one line, every song\'s lines with 두 녹음 듣기, kept', async ({page}) => {
  // The old address leads to 지표 (replaced).
  await boot(page, {hash:'#/growth-changes'});
  await expect(page).toHaveURL(/#\/growth-metrics\?period=month$/);
  await expect(page.locator('#top h1')).toHaveText('성장');
  const where = page.locator('[data-gm-section="where"]');
  await expect(where.locator('[data-gm-where-metric]')).toHaveText('음정 정확도');
  await openWhereMore(page);
  await expect(page.locator('[data-gm-basis="changes"]')).toHaveText('지난달과 비교 · 같은 곡을 같은 방법·같은 분석 버전으로 잰 녹음끼리');
  // ONE line of what changed on top, with the two takes one tap away.
  await expect(page.locator('[data-gme-line]')).toHaveText(/^\S.* · \S/);
  await expect(page.locator('[data-gme-listen]')).toHaveAttribute('href', /^#\/growth-song\//);
  expect(await lines(page)).toEqual(['s2', 's5', 's3']);
  await expect(page.locator('[data-growth-changes] [data-gc-song="s2"] .gc-basis')).toContainText('지난 기간 마지막 녹음과 이번 기간');
  await expect(page.locator('[data-growth-changes] .gc-head')).toHaveCount(0);
  // 들어 본 평가 and 귀와 숫자 are on 듣고 고르기 now, not here.
  await expect(page.locator('[data-growth-changes] [data-gc-group="verdicts"], [data-growth-ear]')).toHaveCount(0);
  const s2 = page.locator('[data-growth-changes] [data-gc-song="s2"]');
  await expect(s2.locator('[data-gc-play]')).toHaveCount(2);
  await expect(s2.locator('[data-listen-open]')).toHaveText('들어 보고 평가');
  await expect(s2.locator('[data-gc-between] summary')).toContainText('그 사이에 한 것');
  const toggle = page.locator('[data-gm-practice]');
  await expect(toggle).not.toBeChecked();
  await expect(page.locator('[data-gm-practice-note]')).toHaveText('곡 녹음만 견줘요. 켜면 연습실·트레이닝 연습 녹음도 넣어요.');
  await expect(page.locator('[data-gm-detail]')).toHaveCount(0);
  const offLines = await lines(page), offRows = await where.locator('[data-gm-where]').count();
  await toggle.check();
  await expect(page.locator('[data-gm-practice-note]')).toContainText('연습실·트레이닝 연습 녹음도 넣어 견줘요');
  // The rows follow the switch (the month's comparison with 연습 takes in), and the fold stays open.
  const pracRows = await page.evaluate(async () => VZ.monthlyGrowthDetail(await VZ.media.list(), {month:'2026-11', practice:true}).rows.find(x => x.d.id === 'intonation').agg.rows
    .filter(x => ['better', 'worse', 'mixed', 'changed', 'similar'].includes(x.state) && x.before != null && x.after != null).length);
  await expect(where.locator('[data-gm-where]')).toHaveCount(pracRows);
  expect(typeof offRows).toBe('number');
  await expect(page.locator('[data-gm-where-more]')).toHaveAttribute('open', '');
  // Home (s5) gets its 연습실 (er) and 트레이닝 (et) takes of November: 지표 자세히 · 연습 녹음 포함 says the month with them;
  // the month report stays 결과 리포트's.
  const pinned = SNAPSHOT.monthly['2026-11'], from = pinned.indexOf('이달의 변화'), to_ = pinned.indexOf('AI 월간 종합', from);
  await page.locator('[data-gm-detail] > summary').click();
  const on = await page.locator('[data-gm-detail] .gm-detail-body').evaluate(texts());
  expect(on).not.toEqual(pinned.slice(from, to_));
  expect(await page.evaluate(() => localStorage.getItem('vzip:growth-practice'))).toBe('1');
  await to(page, '#/growth-report/month/2026-11');
  const results = page.locator('[data-gm-report="month"] [data-month-section="results"]');
  await expect(results).toBeVisible();
  expect(await results.evaluate(texts())).toEqual(pinned.slice(from, to_));
  await to(page, '#/growth-metrics');
  await reload(page);
  await expect(page.locator('[data-gm-practice]')).toBeChecked();
  await page.locator('[data-gm-practice]').uncheck();
  await openWhereMore(page);
  await expect.poll(() => lines(page)).toEqual(offLines);   // the list is drawn again after the switch: read until it settles
  await expect(where.locator('[data-gm-where]')).toHaveCount(offRows);
  await expect(page.locator('[data-gm-detail]')).toHaveCount(0);
  // Another measure keeps the fold where it was.
  await page.locator('[data-gm-metric="stability"]').click();
  await expect(where.locator('[data-gm-where-metric]')).toHaveText('음정 안정성');
  await expect(page.locator('[data-gm-where-more]')).toHaveAttribute('open', '');
  // &gc=<song> (the old 무엇이 달라졌나 link of a song): 지표 at 전체, the fold open at that song's line.
  await to(page, '#/growth-changes?period=all&gc=s3');
  await expect(page).toHaveURL(/#\/growth-metrics\?period=all$/);
  await expect(page.locator('[data-gm-where-more]')).toHaveAttribute('open', '');
  await expect(page.locator('[data-growth-changes] [data-gc-song="s3"]')).toBeInViewport();
});

test('곡 골라 보기 opens the chosen song on its own screen, at this month for 월별', async ({page}) => {
  await boot(page, {hash:'#/growth-metrics?period=month'});
  await openWhereMore(page);
  await page.locator('[data-gm-scope="song"]').click();
  await expect(page.locator('.sheet [data-gm-song-state]').first()).toBeVisible();
  await expect(page.locator('.sheet [data-mbs-song="s5"]')).toContainText('지난달 녹음과 견줄 수 있어요');
  await page.locator('.sheet [data-mbs-song="s5"]').click();
  await expect(page).toHaveURL(/#\/growth-song\/s5\?month=2026-11$/);
  await expect(page.locator('[data-gsp-period="month"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-song-fold="detail"] [data-growth-changes] [data-gc-song]')).toHaveCount(1);
  await expect(page.locator('[data-song-month-detail] .growth-section h2')).toHaveText('이달의 변화 · Home');
  await page.locator('[data-back]').click();
  await expect(page).toHaveURL(/#\/growth-metrics\?period=month$/);
  await expect(page.locator('[data-gm-where-more]')).toHaveAttribute('open', '');
  await expect(page.locator('[data-growth-changes] [data-gc-song]')).toHaveCount(3);
});

test('AI 종합 (월 · 전체) asks first and says what is sent: no request before 보내기, none after 취소', async ({page}) => {
  await boot(page);
  await page.evaluate(() => { window.__calls = []; window.vzipCloudSignedIn = () => true; window.vzipCloudUserId = () => 'u'; window.vzipCloudSessionId = () => 's';
    window.vzipCloudCoach = async input => { window.__calls.push(input.mode + ':' + input.month); return {mode:input.mode, month:input.month, note:'요약: ' + input.mode + ' 결과예요.\n좋아진 점: 음정\n보완할 점: 호흡\n다음 연습: 롱톤'}; }; });
  const calls = () => page.evaluate(() => window.__calls.slice());
  const sheet = page.locator('.sheet');
  // 11월 한마디's AI 종합 opens 11월 리포트 and presses its own button: it asks first, and 취소 sends nothing.
  // The chip carries the request's own name (2026-12-11: both said "AI 종합" and opened different things).
  await expect(page.locator('[data-gm-ai]')).toHaveText('AI 월간 종합');
  await page.locator('[data-gm-ai]').click();
  await expect(sheet).toContainText('AI 월간 종합 받기');
  await expect(page).toHaveURL(/#\/growth-report\/month\/2026-11$/);      // ?ai=1 is not kept in the address
  await sheet.locator('[data-close]').first().click();
  await expect(sheet).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(await calls()).toEqual([]);
  // 월: 취소 sends nothing.
  const month = page.locator('[data-gm-report="month"] [data-monthly-ai-run]');
  await month.click();
  await expect(sheet).toContainText('AI 월간 종합 받기');
  await expect(sheet).toContainText('2026년 11월 측정 요약 — 곡 녹음 14개, 분석 가능 11개');
  await expect(sheet).toContainText('저장된 AI 청취 코멘트');
  await expect(sheet).toContainText('원본 음원은 보내지 않으며');
  expect(await calls()).toEqual([]);
  await sheet.locator('[data-close]').first().click();
  await expect(sheet).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(await calls()).toEqual([]);
  // …보내기 sends it once; the saved result shows.
  await month.click();
  await sheet.locator('[data-ok]').click();
  await expect.poll(calls).toEqual(['monthly:2026-11']);
  await expect(page.locator('[data-gm-report="month"] [data-monthly-ai]')).toContainText('monthly 결과예요');
  // 전체: the same, from 리포트's AI 종합 받기.
  await to(page, '#/growth-report');
  await page.locator('[data-gr-ai]').click();
  await expect(sheet).toContainText('AI 전체 종합 받기');
  await expect(page).toHaveURL(/#\/growth-report\/all$/);
  await expect(sheet).toContainText('음역·최고음·고음·파사지오 값은 보내지 않아요');
  await expect(sheet).toContainText('기존 AI 청취 코멘트');
  await sheet.locator('[data-close]').first().click();
  await page.waitForTimeout(300);
  expect(await calls()).toEqual(['monthly:2026-11']);
  const all = page.locator('[data-gm-report="all"] [data-overall-ai-run]');
  await all.click();
  await sheet.locator('[data-ok]').click();
  await expect.poll(calls).toEqual(['monthly:2026-11', 'overall:all']);
  await expect(page.locator('[data-gm-report="all"] [data-overall-ai]')).toContainText('overall 결과예요');
  await to(page, '#/growth-report');
  await expect(page.locator('[data-gr-ai-last]')).toHaveText('마지막: 11월 13일');
  await page.evaluate(() => { window.vzipCloudSignedIn = () => false; });
});

/** To 오늘 without a document load: WebKit reloads on goto() to the URL it is already on, and the in-page fixtures would be gone. */
const toHome = async page => { await page.evaluate(() => { if (location.hash !== '#/home') location.hash = '#/home'; }); await expect(page).toHaveURL(/#\/home$/); };
test('older addresses lead to where their content is now, and 뒤로 is what it was', async ({page}) => {
  await boot(page, {hash:''});
  for (const [from, to_] of [['#/vocal-growth?mode=monthly', /#\/vocal-growth\?period=month$/], ['#/weekly-summary?week=2026-11-02', /#\/growth-report\/week\/2026-11-02$/],
    ['#/weekly-summary', /#\/growth-report\/week$/], ['#/growth', /#\/vocal-growth$/], ['#/vocal-training', /#\/home$/], ['#/vocal-growth/training', /#\/home$/],   // practice is on 오늘 › 연습하기
    ['#/growth-flow?period=week&week=2026-11-02', /#\/growth-report\/week\/2026-11-02$/], ['#/growth-flow?period=month', /#\/growth-report\/month$/],
    ['#/growth-flow?period=month&month=2026-10', /#\/growth-report\/month\/2026-10$/], ['#/growth-flow?period=all', /#\/growth-report\/all$/],
    ['#/growth-flow', /#\/growth-report\/all$/], ['#/vocal-growth?changes=1', /#\/growth-metrics\?period=month$/], ['#/growth-changes', /#\/growth-metrics\?period=month$/],
    ['#/vocal-growth?period=week&changes=1', /#\/growth-metrics\?period=week$/], ['#/growth-changes?period=week', /#\/growth-metrics\?period=week$/], ['#/growth-ear', /#\/listen\?ear=1$/],
    ['#/vocal-growth/analysis', /#\/vocal-analysis$/], ['#/vocal-growth?gc=s2', /#\/growth-metrics\?period=all(&gc=s2)?$/], ['#/growth-flow?period=all&gc=s2', /#\/growth-metrics\?period=all(&gc=s2)?$/],
    ['#/growth-lab', /#\/growth-report$/]]) {
    await toHome(page);
    await to(page, from);
    await expect(page, from).toHaveURL(to_);
    await page.goBack();                                              // replaced: 뒤로 does not bounce back into it
    await expect(page, from).toHaveURL(/#\/home$/);
  }
  // Each lands on its period: the week, the month, 전체; ?period= keeps opening 요약 at that period.
  await toHome(page); await to(page, '#/weekly-summary?week=2026-11-02');
  await expect(page.locator('[data-gm-period="week"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-gm-label]')).toHaveText('2026년 11월 2일 – 8일');
  await expect(page.locator('[data-gm-report="week"]')).toHaveAttribute('data-week', '2026-11-02');
  await toHome(page); await to(page, '#/growth-flow?period=month&month=2026-10');
  await expect(page.locator('[data-gm-label]')).toHaveText('2026년 10월');
  await expect(page.locator('[data-gm-report="month"] [data-month-section="results"]')).toBeVisible();
  await toHome(page); await to(page, '#/growth-flow?period=all');
  await expect(page.locator('[data-gm-report="all"] [data-overall-body]')).toBeVisible();
  await toHome(page); await to(page, '#/vocal-growth?period=week&week=2026-11-02');
  await expect(page.locator('[data-gm-section="word"] h2')).toHaveText('11월 2일 주 한마디');
  await toHome(page); await to(page, '#/vocal-growth?gc=s2');
  try { await expect(page.locator('[data-gc-song="s2"]').first()).toBeInViewport({timeout:15000}); }
  catch (e) { // say what the screen showed instead (CI artifacts cannot be read)
    const seen = await page.evaluate(() => ({hash:location.hash, songs:[...document.querySelectorAll('[data-gc-song]')].map(x => x.dataset.gcSong), top:scrollY, main:(document.querySelector('main')?.innerText || '').replace(/\s+/g, ' ').slice(0, 700)}));
    throw Error('gc line not in view: ' + JSON.stringify(seen) + ' · page errors: ' + JSON.stringify(page.__errors || []));
  }
  // #/lab-reports is 보관함 (월간 · 비교), a row of 리포트.
  await toHome(page); await to(page, '#/growth-report');
  await page.locator('[data-lab-tool="reports"]').click();
  await expect(page.locator('#top h1')).toHaveText('보관함');
  await page.locator('[data-back]').click();
  await expect(page).toHaveURL(/#\/growth-report$/);
  // The old practice-time page is 연습 시간 자세히: the 연습량 tile and 리포트 open it, with 연습 구성 on top; 성장 lit, 뒤로 returns.
  await toHome(page); await to(page, '#/vocal-growth');
  await expect(page.locator('[data-gm-tile2="practice"]')).toHaveAttribute('href', '#/practice-stats');
  await page.locator('[data-gm-tile2="practice"]').click();
  await expect(page).toHaveURL(/#\/practice-stats$/);
  await expect(page.locator('#top h1')).toHaveText('연습 시간');
  await expect(page.locator('[data-pd="week"]')).toBeVisible();
  await expect(page.locator('.v-nav a[data-nav="growth"]')).toHaveAttribute('aria-current', 'page');
  await page.locator('[data-back]').click();
  await expect(page).toHaveURL(/#\/vocal-growth$/);
  // Tabs and periods replace the address; 요약 → 주 → ‹ → 지표 → 곡 → 요약 → 뒤로 leaves 성장 in one step.
  await toHome(page); await to(page, '#/vocal-growth');
  await period(page, 'week');
  await move(page, -1);
  await expect(page).toHaveURL(/#\/vocal-growth\?period=week&week=2026-11-02$/);
  await page.locator('.growth-top-tabs a').nth(2).click();
  await expect(page).toHaveURL(/#\/growth-metrics\?period=week&week=2026-11-02$/);
  await page.locator('.growth-top-tabs a').nth(3).click();
  await expect(page).toHaveURL(/#\/vocal-analysis$/);
  await page.locator('.growth-top-tabs a').nth(0).click();
  await expect(page).toHaveURL(/#\/vocal-growth$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/home$/);
});

// 2026-11-30 (Phase 1, T1-15): 합계 is practice minutes only (곡 + 기본기); 녹음한 길이 is a reference line outside it.
test('연습 시간 자세히 starts with 연습 구성 (곡 · 기본기, 녹음한 길이 as a reference), said as what each is, for its own period', async ({page}) => {
  await boot(page, {hash:'#/practice-stats'});
  const mix = page.locator('[data-gm-section="mix"]');
  await expect(mix.locator('h2')).toHaveText('이번 주 연습 구성');
  await expect(mix.locator('[data-gm-mix] .gm-mix-bar span')).toHaveText([/^곡 · \d+%$/, /^기본기 · \d+%$/]);
  await expect(mix.locator('[data-gm-mix-total]')).toHaveText(/^합계 /);
  await expect(mix.locator('[data-gm-mix-ref]')).toHaveText(/^녹음한 길이 .+ \(참고 · 합계에 넣지 않아요\)$/);
  await expect(mix).toContainText('곡 녹음만 하고 시간을 적지 않은 날은 그 곡 녹음 길이로 세요. 아래 ‘녹음한 길이’는 참고라 합계에 더하지 않아요');
  // 합계 = the hero's 연습 시간 (the same minutes)
  expect(await mix.locator('[data-gm-mix-total]').textContent()).toBe('합계 ' + (await page.locator('.stat-hero b').textContent()));
  expect(await page.evaluate(() => { const m = document.querySelector('[data-gm-section="mix"]'), h = document.querySelector('.stat-hero'); return !!(m.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING); })).toBe(true);
  await page.locator('[data-pd="month"]').click();
  await expect(page.locator('[data-gm-section="mix"] h2')).toHaveText('2026년 11월 연습 구성');
  // What the month report's "이번 달에 한 것" showed lives here now (성장 하위 화면 합치기 8번): 연습 시간 · 연습한 날 · 녹음
  // above, and 레슨 · 레슨 지적 체크 · 보이스 체크 — the same numbers (VzipGrowthMonth.done).
  const done = await page.evaluate(async () => window.VzipGrowthMonth.done(VZ.db, await VZ.media.list(), {from:'2026-11-01', to:'2026-11-30', prev:null, today:VZ.today()}));
  expect(Math.round(done.minutes)).toBe(87);
  // 연습한 날 (D2, 2026-11-30): days with a session of at least 1 minute — 7 → 5 (two days hold only a 30-second 보이스 체크).
  expect(done).toMatchObject({days:5, recordings:24, voiceCheckDays:3, lessons:0, points:{runs:2, kept:1, missed:1}});
  await expect(page.locator('.stat-hero b')).toHaveText('1시간 27분');
  await expect(page.locator('.stat-hero')).toContainText('5일 연습');
  await expect(page.locator('.stats-mini .stat').first().locator('b')).toHaveText('24개');
  await expect(page.locator('[data-ps-done-item="lessons"] b')).toHaveText('0번');
  await expect(page.locator('[data-ps-done-item="points"] b')).toHaveText('2번');
  await expect(page.locator('[data-ps-done-item="points"]')).toContainText('지켰어요 1 · 놓쳤어요 1');
  await expect(page.locator('[data-ps-done-item="voice-check"] b')).toHaveText('3일');
  expect(await overflow(page)).toEqual({wide:false, over:0});
});

test('phone 390 × 844: one column, 44px targets, nothing wider than the screen (요약 · 지표 · a report · 리포트)', async ({page}, info) => {
  test.skip(info.project.name !== 'chromium-mobile', 'phone size');
  await page.setViewportSize({width:390, height:844});
  await boot(page);
  await expect(section(page, 'word')).toBeVisible();
  await expect(section(page, 'next').locator('.gm-next-item').first()).toBeVisible();
  const column = () => page.evaluate(() => [...document.querySelectorAll('.gm > :is([data-gm-section], .gm-period-panel, .gm-report)')].filter(e => e.getBoundingClientRect().width).map(e => Math.round(e.getBoundingClientRect().left)));
  let col = await column();
  expect(col.length).toBeGreaterThan(4);
  expect(new Set(col).size).toBe(1);
  expect(await overflow(page)).toEqual({wide:false, over:0});
  for (const sel of ['[data-gm-period-open]', '[data-growth-report-link]', '[data-gm-suggest]', '[data-gm-ai]', '[data-gm-period-report]', '[data-gm-tile2]', '[data-gm-np-add]', '.gm-link', '[data-gme-lv]', '[data-gme-area]', '.growth-top-tabs a']) {
    for (const el of await page.locator(sel).all()) { const b = await el.boundingBox(); if (b && b.height) expect(b.height, sel).toBeGreaterThanOrEqual(44); }
  }
  await page.locator('.growth-top-tabs a').nth(2).click();
  await expect(page.locator('[data-gm-section="where"]')).toBeVisible();
  col = await column();
  expect(new Set(col).size).toBe(1);
  expect(await overflow(page)).toEqual({wide:false, over:0});
  for (const sel of ['[data-gm-metric]', '[data-gm-where]', '.gm-link', '[data-gm-basis-link]', '.gm-switch', '[data-gm-where-more] > summary']) {
    for (const el of await page.locator(sel).all()) { const b = await el.boundingBox(); if (b && b.height) expect(b.height, sel).toBeGreaterThanOrEqual(44); }
  }
  for (const kind of ['week', 'month', 'all']) {
    await to(page, '#/growth-report/' + kind);
    await expect(page.locator('[data-gm-report="' + kind + '"] > *').first()).toBeVisible();
    expect(await overflow(page), kind).toEqual({wide:false, over:0});
    for (const el of await page.locator('[data-gm-period], [data-gm-move]').all()) { const b = await el.boundingBox(); if (b && b.height) expect(b.height).toBeGreaterThanOrEqual(44); }
  }
  if (SHOTS) await page.screenshot({path:path.join(SHOTS, 'growth-month-390x844.png'), fullPage:false});
});

test('iPad 820 × 1180: 요약 and 지표 in two columns, nothing wider than the screen', async ({page}, info) => {
  test.skip(info.project.name !== 'chromium-desktop', 'sizes are set explicitly');
  await page.setViewportSize({width:820, height:1180});
  await boot(page);
  await expect(section(page, 'next').locator('.gm-next-item').first()).toBeVisible();
  const box = sel => page.locator(sel).evaluate(e => e.getBoundingClientRect().toJSON());
  // 다음 연습 is drawn again when its list is ready (paintNext swaps the section): a box read from the swapped-out one is all 0, so read until it settles.
  await expect.poll(async () => (await box('[data-gm-section="next"]')).left - (await box('[data-gm-section="changed"]')).right).toBeGreaterThan(0);
  expect((await box('[data-gme-lv]')).height).toBeGreaterThanOrEqual(44);
  expect(await overflow(page)).toEqual({wide:false, over:0});
  await to(page, '#/growth-metrics');
  await expect(page.locator('[data-gm-section="where"]')).toBeVisible();
  expect((await box('[data-gm-section="where"]')).left).toBeGreaterThan((await box('[data-gm-section="metrics"]')).right);
  expect(await overflow(page)).toEqual({wide:false, over:0});
  if (SHOTS) await page.screenshot({path:path.join(SHOTS, 'growth-month-820x1180.png'), fullPage:false});
});

test('요약 (새 디자인): 리포트 and the period pill in the header, tab pills without a track, the pill opens and closes the control', async ({page}, info) => {
  test.skip(info.project.name !== 'chromium-mobile', 'phone layout');
  await boot(page);
  await expect(page.locator('#top h1')).toHaveText('성장');
  await expect(page.locator('#top [data-growth-report-link]')).toHaveText('리포트');
  await expect(page.locator('#top [data-growth-report-link] svg')).toHaveCount(1);
  await expect(page.locator('#top [data-growth-archive], #top a[aria-label="설정"]')).toHaveCount(0);
  const pills = await page.locator('.growth-top-tabs a').evaluateAll(els => els.map(a => getComputedStyle(a, '::before').backgroundColor + '|' + getComputedStyle(a, '::before').content));
  expect(pills[0]).toBe('rgb(239, 232, 252)|""');
  expect(pills.slice(1).every(x => x.endsWith('|none'))).toBe(true);
  expect(await page.locator('.growth-top-tabs').evaluate(n => getComputedStyle(n).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  const pill = page.locator('#top [data-gm-period-open]');
  await expect(pill).toHaveText('이번 달 · 11월');
  await expect(pill.locator('svg')).toHaveCount(1);
  await expect(page.locator('[data-gm-period-panel]')).toBeHidden();
  await pill.click();
  await expect(pill).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('[data-gm-period-panel] [data-gm-period]')).toHaveText(['주', '월', '전체']);
  await pill.click();
  await expect(page.locator('[data-gm-period-panel]')).toBeHidden();
  // Purple only: the 아쉬움 word is gray, the better one light purple.
  const chips = await page.locator('.gm-word-chip').evaluateAll(els => els.map(e => [e.dataset.state, getComputedStyle(e).backgroundColor, getComputedStyle(e).color]));
  for (const [state, bg, fg] of chips) expect(state === 'worse' ? [bg, fg] : [bg, fg]).toEqual(state === 'worse' ? ['rgb(242, 244, 247)', 'rgb(102, 112, 133)'] : ['rgb(239, 232, 252)', 'rgb(91, 31, 194)']);
});

for (const width of [320, 390, 430]) test('성장 at ' + width + 'px: nothing wider than the screen on 요약, 지표 (곡별로 달라진 것 open), 기간 리포트 주 · 월 · 전체, 리포트, 보관함, 연습 시간, 분석 기준', async ({page}, info) => {
  test.skip(info.project.name !== 'chromium-mobile', 'phone sizes');
  await page.setViewportSize({width, height:844});
  await boot(page);
  await expect(section(page, 'word')).toBeVisible();
  await page.locator('[data-gm-period-open]').click();
  await expect(section(page, 'next').locator('.gm-next-item').first()).toBeVisible();
  expect(await overflow(page), '요약').toEqual({wide:false, over:0});
  expect(await page.locator('#top').evaluate(t => t.scrollWidth <= t.clientWidth + 1)).toBe(true);
  await to(page, '#/growth-metrics');
  await expect(page.locator('[data-gm-section="where"]')).toBeVisible();
  for (const id of ['intonation', 'stability', 'phrase', 'high', 'range']) { await page.locator('[data-gm-metric="' + id + '"]').click(); expect(await overflow(page), id).toEqual({wide:false, over:0}); }
  await openWhereMore(page);
  expect(await overflow(page), '곡별로 달라진 것').toEqual({wide:false, over:0});
  for (const kind of ['week/2026-11-09', 'month/2026-11', 'all']) {
    await to(page, '#/growth-report/' + kind);
    await expect(page.locator('[data-gm-report] > *').first()).toBeVisible();
    expect(await overflow(page), 'report ' + kind).toEqual({wide:false, over:0});
  }
  await to(page, '#/growth-report');
  await expect(page.locator('[data-lab-tool="reports"]')).toBeVisible();
  expect(await overflow(page), '리포트').toEqual({wide:false, over:0});
  await to(page, '#/lab-reports');
  await expect(page.locator('[data-lr-filter="all"]')).toBeVisible();
  expect(await overflow(page), '보관함').toEqual({wide:false, over:0});
  await to(page, '#/practice-stats');
  await page.locator('[data-pd="month"]').click();
  await expect(page.locator('[data-ps-done]')).toBeVisible();
  expect(await overflow(page), '연습 시간').toEqual({wide:false, over:0});
  await to(page, '#/growth-basis');
  await expect(page.locator('[data-lab-basis]')).toBeVisible();
  expect(await overflow(page), '분석 기준').toEqual({wide:false, over:0});
});

test('the stars twinkle softly (한마디 and the latest point of the flow), and rest with reduced motion', async ({page}, info) => {
  test.skip(info.project.name !== 'chromium-mobile', 'phone layout');
  await boot(page);
  const word = page.locator('.gm-word-stars');
  await expect(word).toBeAttached();
  // 한마디 is drawn again when 다음 연습 is ready (paintWord): stars read from the swapped-out drawing have no animation, so read until it settles.
  const read = () => word.locator('i').evaluateAll(els => els.map(i => [getComputedStyle(i).animationName, getComputedStyle(i).animationDuration]));
  await expect.poll(async () => (await read()).every(a => a[0] === 'gmTwinkle')).toBe(true);
  const w = await read();
  expect(w.length).toBeLessThanOrEqual(4);
  await to(page, '#/growth-metrics');
  const stars = page.locator('[data-gm-mx-flow] .gm-stars');
  await expect(stars).toBeAttached();
  const anim = await stars.locator('i').evaluateAll(els => els.map(i => [getComputedStyle(i).animationName, getComputedStyle(i).animationDuration]));
  expect(anim.map(a => a[0])).toEqual(['gmTwinkle', 'gmTwinkle', 'gmTwinkle']);
  expect(new Set(anim.map(a => a[1])).size).toBe(3);
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(stars).toBeHidden();
  await to(page, '#/vocal-growth');
  await expect(page.locator('.gm-word-stars')).toBeHidden();
});
