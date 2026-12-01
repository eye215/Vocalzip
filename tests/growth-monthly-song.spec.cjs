// 성장 › 월별 리포트 › 전체 · 곡별: the song chooser with its statuses; a song chosen opens its own screen (곡 하나,
// #/growth-song/<id>?month=, 큰 정리 2번) at that month's chip, with one song's month by the same rules as the whole month
// (same song, same analysis version, 판정 보류 shown as such), a month without the song said as such, and no sideways
// scroll at 390 px. Fake data only.
const {test, expect} = require('@playwright/test');
// The app counts days in the device's time zone (설정 › 시간대, default the device); this spec's months are Korea months.
test.use({timezoneId:'Asia/Seoul', locale:'ko-KR'});
require('./legacy-session-mode.cjs')(test);
const KEY = 'vocal-zip_mvp_v1';
const stub = `window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:'ui-test-user',email:'test@example.invalid'}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{access_token:'t'}}})},
 storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:'/x.wav'},error:null}),upload:async()=>({error:null}),remove:async()=>({error:null})})},
 from:()=>{const c={};for(const m of ['select','eq','is','order','range','upsert','update','delete','maybeSingle'])c[m]=()=>c;c.then=r=>r({data:[],error:null});return c}})};`;
const pad = n => String(n).padStart(2, '0');
// Last month (P) and the month before (PP), from the Korea day the app uses.
const kst = new Date(Date.now() + 9 * 36e5);
const monthKey = back => { const d = new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth() - back, 1)); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1); };
const P = monthKey(1), PP = monthKey(2);
const v2 = ({into, wob = 10, conf = .95}) => ({v:2, at:Date.now(), seconds:120, metrics:{voicedSeconds:60,
  intonation:{meanAbsCents:into + 3, within20:70, notes:40}, stability:{wobbleCents:wob + 1, notes:15}, vibrato:{share:20, notes:10, rateHz:5.5, extentCents:40, regularity:.9},
  range:{validHigh:{note:'G5', cents:7900}, stableHigh:{note:'F5', cents:7700}, instantaneous:{note:'C7', cents:9600, t:30}, main:{low:'C4', high:'D5', lowCents:6000, highCents:7400}},
  breath:{phrases:5, medianPhrase:3.4},
  phrases:{v:1, rows:[[10, 3, 64, into, wob], [15, 2.5, 67, into, wob], [20, 3.5, 69, into, wob], [26, 4, 72, into, wob], [32, 2, 71, into, wob]]},
  pitchBands:{v:1, rows:[[60, 4, .6, 1, 3, 6], [62, 4, .6, 1, 3, 6], [64, 5, .7, 1.2, 4, 7], [67, 4, .6, 1, 3, 6], [74, 3, .8, 1.1, 3, 12]]}},
  confidence:{pitchConfidence:conf, voiceOverMrDb:12}});
// [id, songId, date, analysis]. A and B: both months (A has two takes last month). C: last month only.
// D: last month analysed, the month before without an analysis → 판정 보류.
const TAKES = [
  ['a0', 'sA', PP + '-06', v2({into:30})], ['a1', 'sA', P + '-05', v2({into:16})], ['a2', 'sA', P + '-12', v2({into:13})],
  ['b0', 'sB', PP + '-07', v2({into:12})], ['b1', 'sB', P + '-10', v2({into:40})],
  ['c1', 'sC', P + '-08', v2({into:20})],
  ['d0', 'sD', PP + '-05', null], ['d1', 'sD', P + '-09', v2({into:18})]
];
const SONGS = [{id:'sA', title:'Defying Gravity'}, {id:'sB', title:'On My Own'}, {id:'sC', title:'Memory'}, {id:'sD', title:'Home'}];
async function boot(page) {
  page.__errors = [];
  page.on('pageerror', e => page.__errors.push(e.message));
  await page.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:stub}));
  await page.route('**/r2-config.js*', r => r.fulfill({contentType:'application/javascript', body:"window.VZIP_R2_ENDPOINT='';"}));
  await page.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await page.route('**/*.supabase.co/**', r => r.abort());
  await page.route('**/*youtube*/**', r => r.abort());
  await page.addInitScript(([k, s]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, s); sessionStorage.setItem('seeded', '1'); } },
    [KEY, JSON.stringify({categories:[], lessons:[], assignments:[], practices:[], comparisonReports:[], songs:SONGS})]);
  await page.goto('/#/home');
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await page.evaluate(async takes => {
    window.vzipCloudSignedIn = () => false;
    const sr = 8000, n = sr, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf), w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
    for (const [id, songId, date] of takes) await window.vzipStorePracticeMedia({id, name:'연습 ' + date, created:new Date(date + 'T20:00:00').getTime(), recordedDate:date, dateSource:'metadata', type:'audio/wav', source:'practice', songId, song:'', blob:new Blob([buf], {type:'audio/wav'}), durationSeconds:120});
    for (const m of await VZ.media.list(true)) { const t = takes.find(x => x[0] === m.id); if (t?.[3]) await VZ.media.update(m, {analysis:t[3]}, {quiet:true}); }
    VZ.media.invalidate();
    window.dispatchEvent(new Event('vzip:media-updated'));
  }, TAKES);
  await page.waitForTimeout(300);
  await page.goto('/#/growth-report/month');   // 성장 › 리포트 › this month: 월별 리포트
  await expect(page.locator('[data-gm-report="month"] [data-mbs-scope="song"]')).toBeVisible();
}
/** The report of that month (what ‹ › leads to). */
const month = async (page, key) => { await page.evaluate(h => { location.hash = h; }, '#/growth-report/month/' + key);
  await expect(page.locator('[data-gm-label]')).toContainText(key.slice(0, 4) + '년 ' + Number(key.slice(5)) + '월');
  await expect(page.locator('[data-gm-report="month"] [data-mbs-scope="song"]')).toBeVisible(); };
const intonation = page => page.locator('[data-growth-metric="intonation"] .growth-stat-number');
const pick = async (page, title) => {
  await page.locator('[data-mbs-scope="song"]').click();
  await page.locator('.sheet [data-mbs-song]', {hasText:title}).click();
  await expect(page.locator('.sheet')).toHaveCount(0);
};
const overflow = page => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1 ||
  [...document.querySelectorAll('#view *')].some(e => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 1 && !e.closest('.growth-chart,.growth-jumps,.vl-dates,.vl-metrics,.vl-plot-scroll,.vl-carousel'); }));
test.afterEach(async ({page}) => expect(page.__errors || []).toEqual([]));

const detail = (page, key) => page.locator('[data-song-month-detail="' + key + '"]');
const songAt = async (page, id, key) => { await expect(page).toHaveURL(new RegExp('#/growth-song/' + id + '\\?month=' + key + '$')); await expect(page.locator('[data-gsp-hero]')).toBeVisible(); };

test('곡별 lists this month’s songs with their status and opens that song at this month, with one song’s numbers only', async ({page}) => {
  await boot(page);
  await month(page, P);
  await expect(page.locator('[data-mbs-scope="all"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.growth-month-overview strong').first()).toHaveText('5');
  const whole = (await intonation(page).textContent()).trim();
  await page.locator('[data-mbs-scope="song"]').click();
  const rows = page.locator('.sheet [data-mbs-song]');
  // Most takes first; status from last month's takes of the same song.
  await expect(rows).toHaveCount(4);
  await expect(rows.first()).toContainText('Defying Gravity');
  await expect(rows.first()).toContainText('이번 달 2개');
  const status = async id => page.locator('.sheet [data-mbs-song="' + id + '"] [data-mbs-status]').textContent();
  expect(await status('sA')).toBe('지난달과 비교 가능');
  expect(await status('sB')).toBe('지난달과 비교 가능');
  expect(await status('sC')).toBe('이번 달만');
  expect(await status('sD')).toBe('판정 보류');
  for (const b of await rows.all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await page.locator('.sheet [data-mbs-song="sA"]').click();
  // A's own screen at that month (the 지난달 chip): its summary and numbers (A's latest take, not the mean with B).
  await songAt(page, 'sA', P);
  await expect(page.locator('[data-gsp-period="last"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(detail(page, P).locator('h2')).toHaveText('이달의 변화 · Defying Gravity');
  await expect(detail(page, P).locator('[data-mbs-basis]')).toHaveText(PP + ' 대비 · 이 곡의 녹음만 · 같은 분석 버전끼리 비교');
  const own = (await detail(page, P).locator('[data-growth-metric="intonation"] .growth-stat-number').textContent()).trim();
  expect(own).not.toBe(whole);
  expect(own).toBe('±13 cent');
  await expect(detail(page, P).locator('[data-growth-metric="intonation"]')).toContainText('같은 곡 1곡');
  expect(await overflow(page)).toBe(false);
  // 뒤로: the whole month again.
  await page.locator('[data-back]').click();
  await expect(page.locator('[data-gm-report="month"] [data-mbs-scope="song"]')).toBeVisible();
  // 판정 보류 stays 판정 보류 for a song whose earlier month has no analysis.
  await month(page, P);
  await pick(page, 'Home');
  await songAt(page, 'sD', P);
  await expect(detail(page, P).locator('[data-growth-metric="intonation"] .growth-state')).not.toHaveText(/좋아짐|아쉬움|비슷/);
  // A song with this month only.
  await page.locator('[data-back]').click();
  await expect(page.locator('[data-gm-report="month"] [data-mbs-scope="song"]')).toBeVisible();
  await month(page, P);
  await pick(page, 'Memory');
  await songAt(page, 'sC', P);
  await expect(detail(page, P).locator('[data-mbs-basis]')).toHaveText(/지난달과 비교할 녹음이 없어요/);
});

test('a month without the song says so; an older month has its own chip', async ({page}) => {
  await boot(page);
  // This month: no take of A.
  await page.evaluate(h => { location.hash = h; }, '#/growth-song/sA?month=' + monthKey(0));
  await expect(page.locator('[data-gsp-period="month"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-song-month-none]')).toBeVisible();
  await expect(page.locator('[data-song-month-detail]')).toHaveCount(0);
  // The month before last: A has a take, nothing earlier to compare with.
  await page.evaluate(h => { location.hash = h; }, '#/growth-song/sA?month=' + PP);
  await expect(page.locator('[data-gsp-period="' + PP + '"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(detail(page, PP).locator('[data-mbs-basis]')).toHaveText(/지난달과 비교할 녹음이 없어요/);
});

test('label of a long song title stays inside 390 px', async ({page}) => {
  test.skip(test.info().project.name !== 'chromium-mobile', 'phone width');
  await boot(page);
  await page.evaluate(() => VZ.change(db => { db.songs.find(s => s.id === 'sA').title = '아주 아주 긴 곡 제목이 들어가도 화면 밖으로 밀려나지 않아야 해요 Defying Gravity'; }, {silent:true}));
  await page.reload();
  await expect(page.locator('[data-gm-report="month"] [data-mbs-scope="song"]')).toBeVisible();
  await month(page, P);
  await pick(page, '아주 아주 긴');
  await songAt(page, 'sA', P);
  await expect(detail(page, P)).toBeVisible();
  expect(await overflow(page)).toBe(false);
});
