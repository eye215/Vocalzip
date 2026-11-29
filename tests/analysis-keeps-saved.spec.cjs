// 녹음 분석 (merge 6, 2026-11-29: the former #/analysis/:id screen is now the 녹음 화면's 자세히, #/take/:id?detail=1):
// opening it never replaces a current saved result (the server's included). It analyses on the device for display only;
// saving happens when no current result exists or when the person presses 다시 분석해서 저장. Leaving the screen stops
// the on-device analysis worker. Every old #/analysis address redirects (last tests).
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test);
const {synth} = require('./synth-vocal.cjs');
const KEY = 'vocal-zip_mvp_v1';
const stub = `window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:'ui-test-user',email:'test@example.invalid'}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{access_token:'t'}}})},
 storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:'/x.wav'},error:null}),upload:async()=>({error:null}),remove:async()=>({error:null})})},
 from:()=>{const c={};for(const m of ['select','eq','is','order','range','upsert','update','delete','maybeSingle'])c[m]=()=>c;c.then=r=>r({data:[],error:null});return c}})};`;
const wavOf = ({samples, sr}) => { const b = Buffer.alloc(44 + samples.length * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + samples.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(samples.length * 2, 40); samples.forEach((s, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s)) * 32767), 44 + i * 2)); return b; };
const SONG = wavOf(synth({sr:22050}));
// A current server result (v2 with the detail rows) that already replaced an older v1 result.
const SERVER = {v:2, at:1111, by:'server', seconds:20, metrics:{voicedSeconds:15, intonation:{meanAbsCents:9, within20:90, notes:9},
  phrases:{v:1, rows:[[1, 3, 64, 9, 5]]}, pitchBands:{v:1, rows:[[64, 4, .6, 1, 3, 6]]}}, confidence:{pitchConfidence:.95, voiceOverMrDb:12},
  history:[{v:1, at:5, metrics:{voicedSeconds:15}}], scope:{kind:'whole-recording', cut:false}};
// v2 saved before the detail rows existed: not current, analysed and saved again like before.
const STALE = {v:2, at:2222, by:'server', seconds:20, metrics:{voicedSeconds:15, intonation:{meanAbsCents:9, within20:90, notes:9}}, confidence:{pitchConfidence:.95}};

async function boot(page, analyses) {
  page.__errors = [];
  page.on('pageerror', e => page.__errors.push(e.message));
  await page.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:stub}));
  await page.route('**/r2-config.js*', r => r.fulfill({contentType:'application/javascript', body:"window.VZIP_R2_ENDPOINT='';"}));
  await page.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await page.route('**/*.supabase.co/**', r => r.abort());
  await page.route('**/__song.wav', r => r.fulfill({contentType:'audio/wav', body:SONG}));
  // Count the analysis workers and whether they were stopped.
  await page.addInitScript(() => {
    const Real = window.Worker; window.__workers = [];
    window.Worker = class extends Real {
      constructor(url, ...rest) { super(url, ...rest); this.__row = {url:String(url), stopped:false}; window.__workers.push(this.__row); }
      terminate() { this.__row.stopped = true; super.terminate(); }
    };
  });
  const seed = {categories:[], lessons:[], assignments:[], practices:[], comparisonReports:[], songs:[{id:'s1', title:'This Is Me'}]};
  await page.addInitScript(([k, s]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, s); sessionStorage.setItem('seeded', '1'); } }, [KEY, JSON.stringify(seed)]);
  await page.goto('/#/home');
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await page.evaluate(async list => {
    window.vzipCloudSignedIn = () => false;
    const blob = await (await fetch('/__song.wav')).blob();
    for (const [id] of list) await window.vzipStorePracticeMedia({id, name:'녹음 ' + id, created:Date.now(), type:'audio/wav', source:'practice', songId:'s1', blob, durationSeconds:20});
    for (const m of await VZ.media.list(true)) { const a = list.find(x => x[0] === m.id)?.[1]; if (a) await VZ.media.update(m, {analysis:a}, {quiet:true}); }
    VZ.media.invalidate();
  }, analyses);
}
const stored = (page, id) => page.evaluate(async id => (await window.vzipReadMedia()).find(x => x.id === id).analysis, id);
test.afterEach(async ({page}) => expect(page.__errors || []).toEqual([]));

test('opening the analysis screen shows the curve but leaves a current saved (server) result untouched', async ({page}) => {
  test.setTimeout(120000);
  await boot(page, [['kept', SERVER]]);
  let saves = 0;
  await page.evaluate(() => window.addEventListener('vzip:analysis-saved', () => { window.__saves = (window.__saves || 0) + 1; }));
  await page.goto('/#/take/kept?detail=1');
  const out = page.locator('[data-out]');
  await expect(out.locator('.ana-grid')).toBeVisible({timeout:60000});
  // The screen keeps its content: curve, notes and the measurement cards computed on this device.
  await expect(out.locator('svg path.curve')).toHaveCount(1);
  await expect(out).toContainText('음정 정확도');
  await expect(out.locator('[data-saved]')).toContainText('그대로 두었어요');
  await expect(out.locator('[data-ana-reanalyze]')).toBeVisible();
  if (process.env.VZ_SHOTS) { await out.locator('[data-ana-reanalyze]').scrollIntoViewIfNeeded(); await page.screenshot({path:process.env.VZ_SHOTS + '/analysis-kept.png'}); }
  await page.waitForTimeout(500);
  expect(await stored(page, 'kept')).toEqual(SERVER); // same at, by:'server', same history
  saves = await page.evaluate(() => window.__saves || 0);
  expect(saves).toBe(0);
  // Opening it again still writes nothing.
  await page.goto('/#/home'); await page.goto('/#/take/kept?detail=1');
  await expect(page.locator('[data-out] .ana-grid')).toBeVisible({timeout:60000});
  await page.waitForTimeout(300);
  expect(await stored(page, 'kept')).toEqual(SERVER);

  // The explicit action saves the device result once and keeps the previous one in history.
  const button = page.locator('[data-out] [data-ana-reanalyze]');
  const box = await button.boundingBox();
  expect(box.height).toBeGreaterThanOrEqual(44);
  await button.click();
  await expect(page.locator('[data-out] [data-saved]')).toContainText('저장했어요');
  await expect(page.locator('[data-out] [data-ana-reanalyze]')).toHaveCount(0);
  const after = await stored(page, 'kept');
  expect(after.by).toBeUndefined();
  expect(after.at).toBeGreaterThan(SERVER.at);
  expect(after.metrics.phrases.rows.length).toBeGreaterThan(0);
  expect(after.history.map(h => [h.v, h.at, h.by])).toEqual([[1, 5, undefined], [2, 1111, 'server']]);
  expect(await page.evaluate(() => window.__saves)).toBe(1);
});

test('a recording without a current result is still analysed and saved on opening', async ({page}) => {
  test.setTimeout(120000);
  await boot(page, [['none', null], ['stale', STALE]]);
  await page.goto('/#/take/none?detail=1');
  await expect(page.locator('[data-out] [data-saved]')).toContainText('저장했어요', {timeout:60000});
  await expect(page.locator('[data-out] [data-ana-reanalyze]')).toHaveCount(0);
  const fresh = await stored(page, 'none');
  expect(fresh.v).toBe(2); expect(fresh.metrics.phrases.rows.length).toBeGreaterThan(0); expect(fresh.history).toBeUndefined();
  await page.goto('/#/home'); await page.goto('/#/take/stale?detail=1');
  await expect(page.locator('[data-out] [data-saved]')).toContainText('저장했어요', {timeout:60000});
  const redone = await stored(page, 'stale');
  expect(redone.at).toBeGreaterThan(STALE.at);
  expect(redone.metrics.phrases.rows.length).toBeGreaterThan(0);
  expect(redone.history.map(h => h.at)).toEqual([2222]); // the detail-less result is kept in history
});

test('leaving the analysis screen stops the on-device analysis worker', async ({page}) => {
  // A worker that reports progress and never finishes: only leaving the screen can stop it.
  await page.route('**/app/vocal-analysis.js*', r => r.fulfill({contentType:'application/javascript', body:'onmessage=()=>{postMessage({progress:.1})};'}));
  await boot(page, [['slow', null]]);
  await page.goto('/#/take/slow?detail=1');
  const mine = () => page.evaluate(() => window.__workers.filter(w => w.url.includes('vocal-analysis')));
  await expect.poll(async () => (await mine()).length, {timeout:20000}).toBe(1);
  expect((await mine())[0].stopped).toBe(false);
  await page.goto('/#/home');
  await expect.poll(async () => (await mine())[0].stopped).toBe(true);
  expect(await stored(page, 'slow')).toBeFalsy(); // nothing was saved
});

// 측정 방식별 비교: a server result measured after AI separation, with the held original (recording as is) before it.
const AISEP = {v:2, at:3333, by:'server', seconds:20, metrics:{voicedSeconds:14, intonation:{meanAbsCents:11, within20:85, notes:8},
  stability:{wobbleCents:14, notes:5}, range:{validHigh:{note:'A4'}}, phrases:{v:1, rows:[[1, 3, 64, 9, 5]]}},
  confidence:{pitchConfidence:.86, aiSeparated:{model:'htdemucs'}},
  history:[{v:2, at:3000, metrics:{voicedSeconds:6, intonation:{meanAbsCents:31, within20:40, notes:3}, phrases:{v:1, rows:[]}}, confidence:{pitchConfidence:.52, voiceOverMrDb:1}}],
  scope:{kind:'whole-recording', cut:false, separationTried:true, separationResult:'separated'}};
test('측정 방식별 비교: this device, the saved AI-separated result and the held one before it side by side; nothing is written', async ({page}) => {
  test.setTimeout(120000);
  await boot(page, [['sep', AISEP]]);
  await page.goto('/#/take/sep?detail=1');
  const cmp = page.locator('[data-out] [data-ana-compare]');
  await expect(cmp).toBeVisible({timeout:60000});
  await cmp.locator('summary').click();
  await expect(cmp.locator('thead th')).toHaveText(['', '지금 이 기기', '저장된 결과', '그 전 결과']);
  const row = name => cmp.locator('tbody tr', {has:page.locator('th', {hasText:name})}).locator('td');
  await expect(row('측정 방식')).toHaveText(['녹음 그대로', 'AI 분리 후', '녹음 그대로']);
  await expect(row('성장 판정').nth(1)).toHaveText('판정');
  await expect(row('성장 판정').nth(2)).toHaveText('보류');
  await expect(row('피치 신뢰도').nth(1)).toHaveText('86%');
  await expect(row('음정 정확도').nth(2)).toHaveText('31 cent');
  await expect(row('유효 최고음').nth(1)).toHaveText('A4');
  if (process.env.VZ_SHOTS) { await cmp.scrollIntoViewIfNeeded(); await page.screenshot({path:process.env.VZ_SHOTS + '/analysis-compare.png'}); }
  await page.waitForTimeout(300);
  expect(await stored(page, 'sep')).toEqual(AISEP);
});
test('no comparison when nothing was saved before', async ({page}) => {
  test.setTimeout(120000);
  await boot(page, [['first', null]]);
  await page.goto('/#/take/first?detail=1');
  await expect(page.locator('[data-out] [data-saved]')).toContainText('저장했어요', {timeout:60000});
  await expect(page.locator('[data-out] [data-ana-compare]')).toHaveCount(0);
});

// merge 6: the old addresses and the fold itself.
test('every #/analysis address opens the 녹음 화면 with 자세히 open (성장 lit); none or unknown → 전체 녹음', async ({page}) => {
  test.setTimeout(120000);
  await boot(page, [['kept', SERVER], ['other', SERVER]]);
  await page.goto('/#/analysis/kept');
  await expect(page).toHaveURL(/#\/take\/kept\?detail=1&from=growth$/);
  await expect(page.locator('#top h1')).toHaveText('녹음');
  await expect(page.locator('.v-nav a[data-nav="growth"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('[data-recd-ana-more]')).toHaveAttribute('open', '');
  await expect(page.locator('[data-out] .ana-grid')).toBeVisible({timeout:60000});
  // 뒤로 skips the old address (location.replace).
  await page.goto('/#/home'); await page.goto('/#/analysis/kept?selected=kept,other');
  await expect(page).toHaveURL(/#\/take\/kept\?detail=1&selected=kept%2Cother&from=growth$/);
  const pick = page.locator('.vz-analysis-selected-scroll a');
  await expect(pick).toHaveCount(2);
  await expect(pick.filter({hasText:'녹음 kept'})).toHaveAttribute('aria-current', 'true');
  await expect(pick.filter({hasText:'녹음 other'})).toHaveAttribute('aria-current', 'false');
  await expect(pick.filter({hasText:'녹음 other'})).toHaveAttribute('href', /^#\/take\/other\?detail=1&selected=.+&from=growth$/);
  await page.goto('/#/home'); await page.goto('/#/analysis');
  await expect(page).toHaveURL(/#\/library$/);
  await page.goto('/#/home'); await page.goto('/#/analysis/no-such-take');
  await expect(page).toHaveURL(/#\/library$/);
  // Opened from 내 곡 (no from=growth): the bottom nav stays on 내 곡.
  await page.goto('/#/home'); await page.goto('/#/take/kept');
  await expect(page.locator('.v-nav a[data-nav="songs"]')).toHaveAttribute('aria-current', 'page');
});
test('an ordinary visit leaves 자세히 closed and runs nothing; opening it runs the same analysis without writing over the saved result', async ({page}) => {
  test.setTimeout(120000);
  await boot(page, [['kept', SERVER]]);
  await page.goto('/#/take/kept');
  const fold = page.locator('[data-recd-ana-more]');
  await expect(fold).toBeVisible();
  await expect(fold).not.toHaveAttribute('open', '');
  await expect(fold.locator('summary')).toContainText('자세히');
  expect((await fold.locator('summary').boundingBox()).height).toBeGreaterThanOrEqual(44);
  await expect(fold.locator('summary i.ph-caret-down')).toHaveCount(1);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.__workers.filter(w => w.url.includes('vocal-analysis')).length)).toBe(0);
  await fold.locator('summary').click();
  await expect(page.locator('[data-out] .ana-grid')).toBeVisible({timeout:60000});
  await expect(page.locator('[data-out] [data-saved]')).toContainText('그대로 두었어요');
  // Purple only: the notes and the redo button carry no green/orange.
  const colors = await page.locator('[data-out] .ana-note, [data-out] [data-ana-reanalyze]').evaluateAll(els => els.map(el => getComputedStyle(el).backgroundColor + ' ' + getComputedStyle(el).color));
  expect(colors.length).toBeGreaterThan(0);
  // Purple family and neutral grays have blue ≥ green; green and orange do not.
  for (const c of colors) for (const [, r, g, b] of c.matchAll(/rgba?\((\d+), (\d+), (\d+)/g)) expect(+b, c).toBeGreaterThanOrEqual(+g);
  expect(await stored(page, 'kept')).toEqual(SERVER);
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({width, height:800});
    expect(await page.evaluate(() => document.documentElement.scrollWidth), 'width ' + width).toBeLessThanOrEqual(width);
  }
});
