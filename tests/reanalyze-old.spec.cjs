// 옛 분석 다시 하기 (#/reanalyze-old, app/reanalyze-old.js; model app/reanalyze-model.js, node tests in
// tests/reanalyze-model.test.cjs): every song's outdated analyses (이전 분석 v1 · 세부 측정 없음) counted and analysed again
// one at a time through VZ.analyzeRecording(m, {save:true}) — stubbed here with the app's own save path. Only `analysis`
// changes; everything else stored stays; 멈추기 / leaving stop; failures are listed; coming back counts again.
// The entry row is drawn under 분석 기준 (#/growth-basis). Fake data only (tests/reanalyze-old.fixture.cjs).
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test, {approvedHome:true});
const {boot, stubAnalysis, stored, to, overflow, CURRENT} = require('./reanalyze-old.fixture.cjs');
test.use({viewport:{width:390, height:844}});
test.afterEach(async ({page}) => expect(page.__errors || []).toEqual([]));

const view = page => page.locator('[data-reana]');
const ready = page => expect(view(page)).toHaveAttribute('data-reana-view', 'ready');
const calls = page => page.evaluate(() => window.__reana.calls);
const start = async page => { await page.locator('[data-reana-start]').click(); await expect(page.locator('.sheet [data-ok]')).toBeVisible(); await page.locator('.sheet [data-ok]').click(); };
const without = (row, ...keys) => { const out = {...row}; for (const k of keys) delete out[k]; return out; };

test('the count: by reason and by song, the time, the recordings this device cannot do listed apart; 분석 기준 has the row', async ({page}) => {
  await boot(page);
  await to(page, '#/growth-basis');
  const entry = page.locator('[data-lab-basis] [data-reana-entry]');
  await expect(entry).toHaveText('옛 분석 다시 하기 · 4개');          // = 이전 분석(v1) 3 + 다시 분석하면 좋은 녹음 1 shown above it
  await expect(entry).toHaveAttribute('href', '#/reanalyze-old');
  await expect(page.locator('[data-lab-basis] .growth-evidence-grid')).toContainText('이전 분석(v1) 3개');
  await expect(page.locator('[data-reana-entry]')).toHaveCount(1);
  await entry.click();
  await expect(page).toHaveURL(/#\/reanalyze-old$/);
  await ready(page);
  await expect(page.locator('#top h1')).toHaveText('옛 분석 다시 하기');
  await expect(page.locator('#top [data-back]')).toBeVisible();
  await expect(page.locator('.v-nav a[data-nav="growth"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('[data-reana-count]')).toHaveText('3');                    // a1 · a2 · b1 (x1 cannot run here)
  expect(await page.locator('[data-reana-reason]').allTextContents()).toEqual(['이전 분석 (v1) · 2개', '세부 측정 없음 · 1개']);
  await expect(page.locator('[data-reana-eta]')).toContainText(/예상 시간 (1분 안쪽|약 \d+분)/);
  expect(await page.locator('[data-reana-card="why"] .ro-row b').allTextContents()).toEqual(['2개', '1개'])  // what will run, like the chips; the blocked one has its own card;
  expect(await page.locator('[data-reana-song]').evaluateAll(els => els.map(e => [e.dataset.reanaSong, e.querySelector('strong').textContent, e.querySelector('b').textContent])))
    .toEqual([['s1', 'Defying Gravity', '2개'], ['s2', 'On My Own', '2개']]);                     // d1 (deleted) and n1 (no song) are not counted
  await expect(page.locator('[data-reana-blocked-id]')).toHaveCount(1);
  await expect(page.locator('[data-reana-blocked-id="x1"]')).toContainText('이 기기에만 있는 영상은 분석이 읽지 못해요');
  await expect(page.locator('[data-reana-rule]')).toContainText('곡 녹음만 셌어요');
  // One main action, a gradient pill, 44px or more.
  await expect(page.locator('.ro-primary')).toHaveCount(1);
  expect((await page.locator('[data-reana-start]').boundingBox()).height).toBeGreaterThanOrEqual(44);
});

test('confirm in plain words; 취소 runs nothing; 시작 analyses one at a time via analyzeRecording(save) — only `analysis` changes', async ({page}) => {
  await boot(page);
  await stubAnalysis(page);
  await to(page, '#/reanalyze-old');
  await ready(page);
  const before = await stored(page);
  await page.locator('[data-reana-start]').click();
  const sheet = page.locator('.sheet');
  await expect(sheet).toContainText('옛 분석 다시 하기');
  for (const line of ['녹음 3개의 분석 결과만 새로 바꿔요.', '원본 소리, 날짜, 메모, 곡 연결은 그대로예요.', '이전 결과는 클라우드 저장 이력에 남아요.',
    '이 기기에서 분석해요. 끝날 때까지 이 화면을 켜 두세요.', 'AI로 보내지 않고 비용도 없어요.', '언제든 멈출 수 있고, 나중에 이어서 할 수 있어요.']) await expect(sheet).toContainText(line);
  await sheet.locator('.sheet-foot [data-close]').click();
  await expect(page.locator('.sheet')).toHaveCount(0);
  expect(await calls(page)).toEqual([]);
  await start(page);
  await expect(page.locator('[data-reana-done]')).toHaveText('다시 분석 3개 · 실패 0개');
  await expect(page.locator('[data-reana-card="done"] h2')).toHaveText('다 했어요');
  // Song by song, oldest first, always with save:true (the per-song button's call).
  expect(await calls(page)).toEqual([{id:'a1', save:true}, {id:'a2', save:true}, {id:'b1', save:true}]);
  const after = await stored(page);
  expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort());
  for (const id of Object.keys(before)) {
    if (['a1', 'a2', 'b1'].includes(id)) {
      expect(without(after[id], 'analysis'), id).toEqual(without(before[id], 'analysis'));     // file, date, memo, song, rating… unchanged
      expect(after[id].analysis.v).toBe(2);
      expect(after[id].analysis.metrics.phrases.rows.length).toBeGreaterThan(0);
      expect(after[id].analysis.history.at(-1)).toEqual(without(before[id].analysis, 'history'));  // the previous result kept
    } else expect(after[id], id).toEqual(before[id]);                                            // a3 b2 (current) d1 n1 x1 untouched
  }
  expect(after.a1.memo).toBe('첫 고음 연습');
  // Counted again: only the one this device cannot do is left.
  await expect(page.locator('[data-reana-count]')).toHaveText('0');
  await expect(page.locator('[data-reana-none]')).toBeVisible();
  await expect(page.locator('[data-reana-start]')).toHaveCount(0);
  await to(page, '#/growth-basis');
  await expect(page.locator('[data-reana-entry]')).toHaveText('옛 분석 다시 하기 · 1개');
});

test('멈추기 mid-way: the recording being analysed is not saved, the rest wait; coming back counts again and goes on', async ({page}) => {
  await boot(page);
  await stubAnalysis(page);
  await page.evaluate(() => { window.__reana.delays = {a2:60000}; });
  await to(page, '#/reanalyze-old');
  await ready(page);
  const before = await stored(page);
  await start(page);
  await expect(page.locator('[data-reana-progress]')).toContainText('2 / 3');
  await expect(page.locator('[data-reana-now]')).toContainText('연습 a2');
  await expect(page.locator('[data-reana-tally]')).toHaveText('다시 분석 1개 · 실패 0개');
  await page.locator('[data-reana-stop]').click();
  await expect(page.locator('[data-reana-card="done"] h2')).toHaveText('멈췄어요');
  await expect(page.locator('[data-reana-done]')).toHaveText('다시 분석 1개 · 실패 0개');
  await expect(page.locator('[data-reana-left]')).toContainText('남은 2개');
  expect((await calls(page)).map(c => c.id)).toEqual(['a1', 'a2']);
  let after = await stored(page);
  expect(after.a1.analysis.v).toBe(2);
  expect(after.a2).toEqual(before.a2);
  expect(after.b1).toEqual(before.b1);
  await expect(page.locator('[data-reana-count]')).toHaveText('2');
  // Leaving the screen while running stops too. (Songs with the most outdated recordings go first: On My Own, then Defying Gravity.)
  await start(page);
  await expect(page.locator('[data-reana-progress]')).toContainText('2 / 2');
  await expect(page.locator('[data-reana-now]')).toContainText('연습 a2');
  await to(page, '#/growth-basis');
  await expect(page.locator('[data-reana-entry]')).toHaveText('옛 분석 다시 하기 · 2개');   // a2 and x1 (b1 was done)
  await page.waitForTimeout(300);
  expect((await calls(page)).map(c => c.id)).toEqual(['a1', 'a2', 'b1', 'a2']);
  after = await stored(page);
  expect(after.a2).toEqual(before.a2);
  expect(after.b1.analysis.v).toBe(2);
  // Back: the count is fresh, and a run picks up the rest.
  await page.evaluate(() => { window.__reana.delays = {}; });
  await to(page, '#/reanalyze-old');
  await ready(page);
  await expect(page.locator('[data-reana-card="done"]')).toHaveCount(0);
  await expect(page.locator('[data-reana-count]')).toHaveText('1');
  await start(page);
  await expect(page.locator('[data-reana-done]')).toHaveText('다시 분석 1개 · 실패 0개');
  expect((await calls(page)).map(c => c.id)).toEqual(['a1', 'a2', 'b1', 'a2', 'a2']);
  expect((await stored(page)).a2.analysis.v).toBe(2);
});

test('a failure is listed with its reason and counted again afterwards', async ({page}) => {
  await boot(page);
  await stubAnalysis(page);
  await page.evaluate(() => { window.__reana.fail = ['b1']; });
  await to(page, '#/reanalyze-old');
  await ready(page);
  const before = await stored(page);
  await start(page);
  await expect(page.locator('[data-reana-done]')).toHaveText('다시 분석 2개 · 실패 1개');
  await expect(page.locator('[data-reana-failed-id="b1"]')).toContainText('파일을 열지 못했어요');
  await expect(page.locator('[data-reana-failed-id="b1"]')).toContainText('On My Own');
  expect((await stored(page)).b1).toEqual(before.b1);
  await expect(page.locator('[data-reana-count]')).toHaveText('1');
  expect(await page.locator('[data-reana-reason]').allTextContents()).toEqual(['이전 분석 (v1) · 1개']);
});

test('no new recording starts while the page is hidden; it goes on when the page is back', async ({page}) => {
  await boot(page);
  await stubAnalysis(page);
  await page.evaluate(() => { window.__reana.delays = {a1:400}; Object.defineProperty(document, 'visibilityState', {configurable:true, get:() => window.__vis || 'visible'}); });
  await to(page, '#/reanalyze-old');
  await ready(page);
  await start(page);
  await expect.poll(() => page.evaluate(() => window.__reana.started.length)).toBe(1);
  await page.evaluate(() => { window.__vis = 'hidden'; document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(900);
  expect(await page.evaluate(() => window.__reana.started)).toEqual(['a1']);
  await expect(page.locator('[data-reana-tally]')).toHaveText('다시 분석 1개 · 실패 0개');
  await page.evaluate(() => { window.__vis = 'visible'; document.dispatchEvent(new Event('visibilitychange')); });
  await expect(page.locator('[data-reana-done]')).toHaveText('다시 분석 3개 · 실패 0개');
});

test('nothing outdated: an empty card with one action, and no row under 분석 기준', async ({page}) => {
  await boot(page, CURRENT);
  await to(page, '#/growth-basis');
  await expect(page.locator('[data-lab-basis] .growth-evidence-grid')).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.locator('[data-reana-entry]')).toHaveCount(0);
  await to(page, '#/reanalyze-old');
  await expect(view(page)).toHaveAttribute('data-reana-view', 'empty');
  await expect(page.locator('[data-reana-card="empty"]')).toContainText('다시 분석할 옛 분석이 없어요');
  await expect(page.locator('[data-reana-basis]')).toHaveAttribute('href', '#/growth-basis');
  await expect(page.locator('[data-reana-start]')).toHaveCount(0);
});

test('no overflow at 320 / 390 / 430 (and a tablet) in every state; 44px targets', async ({page}) => {
  await boot(page);
  await stubAnalysis(page);
  for (const width of [320, 390, 430, 820]) {
    await page.setViewportSize({width, height:844});
    await to(page, '#/growth-basis');
    await expect(page.locator('[data-reana-entry]')).toBeVisible();
    expect((await page.locator('[data-reana-entry]').boundingBox()).height).toBeGreaterThanOrEqual(44);
    expect(await overflow(page), 'basis ' + width).toEqual({wide:false, over:0});
    await to(page, '#/reanalyze-old');
    await ready(page);
    expect(await overflow(page), 'ready ' + width).toEqual({wide:false, over:0});
  }
  await page.setViewportSize({width:320, height:700});
  await page.evaluate(() => { window.__reana.delays = {a2:60000}; });
  await start(page);
  await expect(page.locator('[data-reana-progress]')).toContainText('2 / 3');
  expect(await overflow(page), 'running').toEqual({wide:false, over:0});
  expect((await page.locator('[data-reana-stop]').boundingBox()).height).toBeGreaterThanOrEqual(44);
  await page.locator('[data-reana-stop]').click();
  await expect(page.locator('[data-reana-done]')).toBeVisible();
  expect(await overflow(page), 'done').toEqual({wide:false, over:0});
});
