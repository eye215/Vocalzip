// MR 위치 찾기 (mralign1) on the 녹음 화면 › 자세히: when the song's MR file cannot be lined up with a take, one plain line
// says why, and "MR 시작 위치 직접 맞추기" lets the person tap where the MR starts; the analysis then runs with that start
// for this view only (nothing saved, the position not kept). Real analyser and real MR subtraction, synthetic audio only
// (tests/helpers/mr-bench-synth.cjs: a phone take that starts 3 s before the MR, over its sparse intro).
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test);
const S = require('./helpers/mr-bench-synth.cjs');
const KEY = 'vocal-zip_mvp_v1';
const stub = `window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:'ui-test-user',email:'test@example.invalid'}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{access_token:'t'}}})},
 storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:'/x.wav'},error:null}),upload:async()=>({error:null}),remove:async()=>({error:null})})},
 from:()=>{const c={};for(const m of ['select','eq','is','order','range','upsert','update','delete','maybeSingle'])c[m]=()=>c;c.then=r=>r({data:[],error:null});return c}})};`;
const wav = x => { const b = Buffer.alloc(44 + x.length * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40); let peak = 0; for (const v of x) peak = Math.max(peak, Math.abs(v)); for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.round(x[i] / (peak || 1) * 0.9 * 32767), 44 + i * 2); return b; };
let files = null;
const fixture = () => {
  if (files) return files;
  const song = S.song('main').x, take = S.take(song, {offset:-3, length:12.5, voiceDb:2, seed:33, speed:1}).x;
  // 6 s: too short to line up.
  const short = S.take(song, {offset:20, length:6, voiceDb:2, seed:34, speed:1}).x;
  return files = {mr:wav(song.subarray(0, 60 * 8000)), take:wav(take), short:wav(short)};
};

async function boot(page) {
  page.__errors = [];
  page.on('pageerror', e => page.__errors.push(e.message));
  const f = fixture();
  await page.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:stub}));
  await page.route('**/r2-config.js*', r => r.fulfill({contentType:'application/javascript', body:"window.VZIP_R2_ENDPOINT='';"}));
  await page.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await page.route('**/*.supabase.co/**', r => r.abort());
  await page.route('**/__mrfile.wav', r => r.fulfill({contentType:'audio/wav', body:f.mr}));
  await page.route('**/__take.wav', r => r.fulfill({contentType:'audio/wav', body:f.take}));
  await page.route('**/__short.wav', r => r.fulfill({contentType:'audio/wav', body:f.short}));
  const seed = {categories:[], lessons:[], assignments:[], practices:[], comparisonReports:[], songs:[{id:'s1', title:'This Is Me',
    mrTracks:[{id:'mr-1', kind:'file', title:'연습 MR', r2Key:'u/test/mr-1.wav', type:'audio/wav', created:5000}]}]};
  await page.addInitScript(([k, s]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, s); sessionStorage.setItem('seeded', '1'); } }, [KEY, JSON.stringify(seed)]);
  await page.goto('/#/home');
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await page.evaluate(async () => {
    window.vzipCloudSignedIn = () => false;
    // The song's MR is an uploaded file (storage stubbed: this checks the alignment, not the storage).
    window.VzipR2 = {enabled:() => true, prefetch:async () => {}, url:async () => '/__mrfile.wav', upload:async () => ({key:'x'}), remove:async () => {}};
    for (const [id, url, secs] of [['take', '/__take.wav', 12.5], ['short', '/__short.wav', 6]])
      await window.vzipStorePracticeMedia({id, name:id === 'take' ? 'MR 앞부분 녹음' : '짧은 녹음', created:Date.now(), recordedDate:'2026-11-20', type:'audio/wav', source:'practice', songId:'s1',
        blob:await (await fetch(url)).blob(), durationSeconds:secs});
    VZ.media.invalidate();
  });
}
const stored = (page, id) => page.evaluate(async id => (await window.vzipReadMedia()).find(x => x.id === id)?.analysis || null, id);
const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test('자세히: an MR that cannot be placed says so in one line; the person sets its start and the take is measured with it removed, not saved', async ({page}) => {
  test.setTimeout(180000);
  await boot(page);
  await page.goto('/#/take/take?detail=1');
  const out = page.locator('[data-out]');
  await expect(out.locator('.ana-grid')).toBeVisible({timeout:120000});
  // The take starts 3 s before the MR, over its sparse intro: the automatic search does not place it.
  await expect(out.locator('[data-mr-why]')).toHaveText('MR 위치를 못 찾았어요');
  await expect(out.locator('[data-mr-why]')).toHaveAttribute('data-mr-why', 'not-found');
  await expect(out.locator('[data-mr-removed]')).toHaveCount(0);
  const saved = await stored(page, 'take');
  // 직접 맞추기: closed until asked; nothing to run before a start is set.
  const fix = out.locator('[data-mr-fix]');
  await expect(fix.locator('[data-mr-fix-panel]')).toBeHidden();
  await fix.locator('[data-mr-fix-open]').click();
  await expect(fix.locator('[data-mr-fix-open]')).toHaveAttribute('aria-expanded', 'true');
  await expect(fix.locator('[data-mr-fix-panel]')).toBeVisible();
  await expect(fix.locator('[data-mr-fix-run]')).toBeDisabled();
  for (const width of [320, 390, 430]) { await page.setViewportSize({width, height:844}); expect(await noOverflow(page)).toBe(true); }
  for (const b of await fix.locator('button').all()) { const box = await b.boundingBox(); expect(box.height).toBeGreaterThanOrEqual(44); }
  // Listening, the person taps 여기서 MR 시작 a little late (3.2 s), then moves it back 0.2 s.
  // (the 녹음 화면's own position slider moves playback there: 256/1000 of 12.5 s)
  await expect.poll(async () => {
    await page.locator('[data-recd-seek]').fill('256');
    await fix.locator('[data-mr-fix-mark]').click();
    return fix.locator('[data-mr-fix-at]').textContent();
  }, {timeout:20000}).toBe('MR 시작 0:03.2');
  await fix.locator('[data-mr-fix-nudge="-0.1"]').click();
  await fix.locator('[data-mr-fix-nudge="-0.1"]').click();
  await expect(fix.locator('[data-mr-fix-at]')).toHaveText('MR 시작 0:03.0');
  await fix.locator('[data-mr-fix-run]').click();
  const note = out.locator('[data-mr-removed]');
  await expect(note).toContainText('직접 맞춘 MR 시작 위치로 반주를 줄인 소리로 측정했어요', {timeout:120000});
  await expect(note).toContainText('MR보다 0:03 먼저 시작');
  await expect(out.locator('[data-mr-why]')).toHaveCount(0);
  await expect(out.locator('[data-saved]')).toHaveText('직접 맞춘 MR 위치로 이번에만 잰 결과예요. 저장된 분석 결과는 그대로 두었어요.');
  await expect(out.locator('[data-ana-reanalyze]')).toHaveCount(0);
  // Nothing saved, the position not kept anywhere.
  expect(await stored(page, 'take')).toEqual(saved);
  expect(JSON.stringify(await page.evaluate(k => localStorage.getItem(k), KEY))).not.toContain('offsetSeconds');
  // Opening the recording again searches on its own: the line is back.
  await page.goto('/#/home');
  await page.goto('/#/take/take?detail=1');
  await expect(page.locator('[data-out] [data-mr-why]')).toHaveText('MR 위치를 못 찾았어요', {timeout:120000});
  expect(page.__errors).toEqual([]);
});

test('자세히: a take too short to line up says so (the manual start is still offered)', async ({page}) => {
  test.setTimeout(120000);
  await boot(page);
  await page.goto('/#/take/short?detail=1');
  const out = page.locator('[data-out]');
  await expect(out.locator('[data-mr-why]')).toHaveText('녹음이 너무 짧아 맞추지 못했어요', {timeout:90000});
  await expect(out.locator('[data-mr-fix]')).toHaveCount(1);
  expect(page.__errors).toEqual([]);
});
