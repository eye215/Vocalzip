// 아이패드로 곡을 띄우고 아이폰으로 녹음 (owner, 2026-12-03): the 🎲 룰렛 (app/song-roulette.js) offers 휴대폰으로 녹음
// (not on a phone) and 악보 보기 / 악보 올리기; the recorder offers 휴대폰으로 녹음 too (not while a take runs); the
// score viewer is light also when opened from the dark recorder, and without an MR its bar offers MR 올리기, which opens
// the song's MR 추가 sheet. Invented fixture data, fake cloud/R2: not iPhone, iPad or cloud verification.
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test);
const {boot, fakeR2} = require('./helpers/r2-fixture.cjs');
const fs = require('node:fs'), path = require('node:path');
const PDFROOT = process.env.VZ_PDFJS_ROOT || '/tmp/vzip-score-pdfjs/node_modules/pdfjs-dist';
const IPAD = {userAgent:'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148', viewport:{width:820, height:1180}, reducedMotion:'reduce'};
const IPHONE = {userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148', viewport:{width:390, height:844}, reducedMotion:'reduce'};
const KEY = 'u/ui-test-user/sc1/original.pdf';
function pdf() {
  const stream = t => '<< /Length ' + Buffer.byteLength(t) + ' >>\nstream\n' + t + '\nendstream';
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    stream('BT /F1 18 Tf 20 360 Td (Sample Score) Tj ET'), '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let out = '%PDF-1.4\n'; const offsets = [0];
  objects.forEach((o, i) => { offsets.push(Buffer.byteLength(out)); out += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
  const at = Buffer.byteLength(out);
  out += 'xref\n0 ' + offsets.length + '\n0000000000 65535 f \n' + offsets.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + at + '\n%%EOF';
  return Buffer.from(out);
}
const BYTES = pdf();
/** Signed in (fake), one song "Defying Gravity" (s1); with a score when asked, and a second song without one. */
async function setup(page, {score = true, mr = false} = {}) {
  const r2 = await fakeR2(page); r2.store.set(KEY, {bytes:BYTES, type:'application/pdf', etag:'"pdf"'});
  await page.context().route('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/**', route => {
    const suffix = new URL(route.request().url()).pathname.split('pdfjs-dist@4.10.38/')[1], file = path.join(PDFROOT, suffix);
    if (!suffix || suffix.includes('..') || !fs.existsSync(file)) return route.abort();
    return route.fulfill({path:file, contentType:file.endsWith('.mjs') ? 'text/javascript' : 'application/octet-stream', headers:{'access-control-allow-origin':'*'}});
  });
  await boot(page);
  await page.evaluate(([key, size, score, mr]) => VZ.change(d => {
    const s = d.songs[0];
    if (score) s.scores = [{id:'sc1', songId:'s1', title:'Defying Gravity 보컬', r2Key:key, size, uploadedAt:Date.now()}];
    if (mr) s.mrTracks = [{id:'mr1', kind:'file', title:'Gravity MR', r2Key:'u/ui-test-user/mr1/original.m4a', type:'audio/mp4', size:1000}];
  }), [KEY, BYTES.length, score, mr]);
}
const roulette = async page => {
  await page.evaluate(() => VZ.songRoulette());
  const wheel = page.getByRole('dialog', {name:'오늘 부를 곡 뽑기'});
  await expect(wheel.locator('[data-roulette-result]')).toHaveText('오늘은 Defying Gravity!');
  return wheel;
};
test.afterEach(async ({page}) => expect(page.__errors || []).toEqual([]));

test.describe('아이패드', () => {
  test.use(IPAD);
  test('룰렛: 휴대폰으로 녹음 sends the landed song to the phone; 악보 보기 opens its score', async ({page}) => {
    await setup(page);
    const before = await page.evaluate(() => JSON.stringify(VZ.db.songs));
    const wheel = await roulette(page);
    await expect(wheel.getByRole('button', {name:'이 곡 부르기'})).toBeEnabled();
    const handoff = wheel.getByRole('button', {name:'휴대폰으로 녹음'});
    await expect(handoff).toBeVisible();
    expect((await handoff.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await handoff.click();
    await expect(page.locator('[data-rh-sheet]')).toContainText('Defying Gravity');
    expect(await page.evaluate(() => VZ.db.practicePlans.filter(p => p.kind === 'record-handoff').map(p => p.songId))).toEqual(['s1']);
    await page.getByRole('button', {name:'확인', exact:true}).click();
    // Still on the roulette: the score next.
    await page.evaluate(() => { window.__opened = []; VZ.openScoreInk = (...a) => window.__opened.push(a); });
    await wheel.getByRole('button', {name:'악보 보기'}).click();
    await expect.poll(() => page.evaluate(() => window.__opened)).toEqual([['s1', 'sc1']]);
    await expect(wheel).toHaveCount(0);
    expect(await page.evaluate(() => JSON.stringify(VZ.db.songs))).toBe(before);
  });

  test('룰렛: a song without a score offers 악보 올리기, which opens the song’s PDF 올리기', async ({page}) => {
    await setup(page, {score:false});
    const wheel = await roulette(page);
    await expect(wheel.getByRole('button', {name:'악보 보기'})).toHaveCount(0);
    await wheel.getByRole('button', {name:'악보 올리기'}).click();
    await expect(page).toHaveURL(/#\/song\/s1$/);
    await expect(page.getByRole('tab', {name:'악보', exact:true})).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('dialog', {name:'악보 올리기'})).toBeVisible();
    await expect(page.getByLabel('PDF 파일')).toBeAttached();
  });

  test('녹음: 휴대폰으로 녹음 for the song set, not without a song nor while a take runs', async ({page, browserName}) => {
    test.skip(browserName === 'webkit', 'the recorder needs the fake microphone, which only the Chromium projects have');
    await setup(page);
    await page.goto('/#/record');
    await expect(page.locator('[data-record-handoff-slot]')).toBeHidden();
    await page.goto('/#/record?song=s1');
    const handoff = page.locator('.vz-record-screen').getByRole('button', {name:'휴대폰으로 녹음'});
    await expect(handoff).toBeVisible();
    expect((await handoff.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await page.getByRole('button', {name:'녹음 시작', exact:true}).click();
    await expect(page.getByRole('button', {name:'녹음 종료', exact:true})).toBeVisible();
    await expect(handoff).toBeHidden();
    await page.locator('[data-cancel]').click();
    await page.getByRole('button', {name:'버리기', exact:true}).click();
    await expect(handoff).toBeVisible();
    await handoff.click();
    await expect(page.locator('[data-rh-sheet]')).toContainText('Defying Gravity');
  });

  test('악보 보며 녹음 from the dark recorder opens the score on the light screen; no MR: MR 올리기 opens the song’s MR 추가', async ({page, browserName}) => {
    test.skip(browserName === 'webkit', 'the recorder needs the fake microphone, which only the Chromium projects have');
    await setup(page);
    await page.goto('/#/record?song=s1');
    await expect(page.locator('body')).toHaveClass(/vz-record-mode/);
    await page.getByRole('button', {name:/악보 보며 녹음/}).click();
    const dialog = page.getByRole('dialog', {name:'악보 개인 필기'});
    await expect(dialog.locator('[data-ink-box]')).toBeVisible({timeout:20000});
    // Light: the student theme on the viewer, its page canvas and its words dark on light.
    await expect(page.locator('.sheet-back:has(.score-ink-sheet)')).toHaveAttribute('data-vz-theme', 'student');
    const look = await dialog.evaluate(el => ({bg:getComputedStyle(el).backgroundColor, ink:getComputedStyle(el.querySelector('.sheet-head h2')).color}));
    const lum = c => { const [r, g, b] = c.match(/\d+/g).map(Number); return (r + g + b) / 3; };
    expect(lum(look.bg)).toBeGreaterThan(200);
    expect(lum(look.ink)).toBeLessThan(80);
    const bar = dialog.locator('[data-score-audio]');
    await expect(bar.getByRole('button', {name:'재생', exact:true})).toHaveCount(0);
    await expect(bar.getByRole('button', {name:'녹음', exact:true})).toBeEnabled();
    await bar.getByRole('button', {name:'MR 올리기', exact:true}).click();
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(/#\/song\/s1$/);
    await expect(page.getByRole('tab', {name:'레퍼런스', exact:true})).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('dialog', {name:'MR 추가'})).toBeVisible();
  });

  test('with an MR the score viewer bar plays it: no MR 올리기', async ({page}) => {
    await setup(page, {mr:true});
    await page.goto('/#/record?song=s1');
    await page.getByRole('button', {name:/악보 보며 녹음/}).click();
    const bar = page.getByRole('dialog', {name:'악보 개인 필기'}).locator('[data-score-audio]');
    await expect(bar.getByRole('button', {name:'재생', exact:true})).toBeEnabled();
    await expect(bar.getByRole('button', {name:'MR 올리기', exact:true})).toHaveCount(0);
  });
});

test.describe('아이폰', () => {
  test.use(IPHONE);
  test('룰렛 and 녹음 never offer 휴대폰으로 녹음 on the phone itself; 악보 보기 stays', async ({page}) => {
    await setup(page);
    const wheel = await roulette(page);
    await expect(wheel.getByRole('button', {name:'악보 보기'})).toBeVisible();
    await expect(wheel.locator('[data-record-handoff]')).toHaveCount(0);
    await wheel.getByRole('button', {name:'이 곡 부르기'}).click();
    await expect(page).toHaveURL(/#\/record\?song=s1$/);
    await expect(page.getByRole('button', {name:/악보 보며 녹음/})).toBeVisible();
    await expect(page.locator('[data-record-handoff]')).toHaveCount(0);
    await expect(page.locator('[data-record-handoff-slot]')).toBeHidden();
  });
});
