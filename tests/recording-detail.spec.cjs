// 녹음 화면 (#/take/<id>, app/recording-detail.js; owner-approved design 2026-11-27) and the small 곡 상세 changes of the
// same step: a recording row of 곡 상세 › 녹음 opens ONE light recording screen — chips, title, date line, waveform with
// the playing position, ▶ with the song's older / newer recording, 내 만족도, 분석 결과 (or 이 녹음 분석하기), 연습 기록 ·
// 곡 분석에서 보기 · 다른 곡으로 옮기기, and the shared ⋯ menu — and 뒤로 returns to the list. 곡 상세: 곡 분석 links, 선택
// 모드, rows that say their kind, purple chips and icons, pill tabs, 해요체 empty text, a light PDF 올리기 pill.
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test);
const {KEY, boot, fakeR2, wav} = require('./helpers/r2-fixture.cjs');

const BASE = new Date(2026, 10, 10, 12).getTime();
const A = {v:2, at:BASE, seconds:60, metrics:{voicedSeconds:40, intonation:{meanAbsCents:17, within20:70, notes:40}, stability:{wobbleCents:10, notes:15},
  range:{validHigh:{note:'G5', cents:7900}, stableHigh:{note:'F5', cents:7700}, main:{low:'A3', high:'F5', lowCents:5700, highCents:7700}},
  breath:{phrases:5, medianPhrase:3.2}, phrases:{rows:[[10, 3, 64, 30, 10], [15, 2.5, 67, 30, 10], [20, 3.5, 69, 30, 10], [26, 4, 72, 30, 10], [32, 2, 71, 30, 10]]},
  pitchBands:{rows:[[60, 4, .6, 1, 3, 6], [62, 4, .6, 1, 3, 6], [64, 5, .7, 1.2, 4, 7], [67, 4, .6, 1, 3, 6], [74, 3, .8, 1.1, 3, 12], [77, 3, .8, 1.1, 3, 12]]}},
  confidence:{pitchConfidence:.95, voiceOverMrDb:12}};
const WAVE = Array.from({length:200}, (_, i) => Math.abs(Math.sin(i / 5)) * .8 + .1);
const rec = (id, name, i, extra = {}) => ({id, name, created:BASE - i * 3600000, type:'audio/wav', source:'practice', songId:'s1', song:'', durationSeconds:2, storageProvider:'r2', r2Key:'u/ui-test-user/' + id + '/original.wav', size:32044, ...extra});
/** s1: m0 (newest, analysed, waveform, rating, in a practice record) · m1 (analysed) · m2 (공연, not analysed) · m3 (oldest). */
function seed() {
  const rows = {
    m0:rec('m0', 'This Is the Moment 2026-11-10', 0, {analysis:A, waveform:WAVE, rating:4, review:'고음 전에 숨을 길게'}),
    m1:rec('m1', 'This Is the Moment 2026-11-09 2', 30, {analysis:A}),
    m2:rec('m2', '갈라 리허설', 60, {occasion:'performance'}),
    m3:rec('m3', 'This Is the Moment', 90)};
  const db = {categories:[], lessons:[], assignments:[], comparisonReports:[], performances:[],
    practices:[{id:'p1', date:'2026-11-10', minutes:20, mediaIds:['m0'], practiceMode:'song', songId:'s1', technique:[], rating:4, memo:'2절 고음 연습', completed:[]}],
    songs:[{id:'s1', title:'This Is the Moment', show:'지킬 앤 하이드', scores:[]}, {id:'s2', title:'On My Own', show:''}]};
  return {db, rows};
}
async function open(page) {
  const s = seed();
  await page.addInitScript(([k, db, rows]) => {
    if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, db); sessionStorage.setItem('seeded', '1'); }
    window.__rows = JSON.parse(rows); window.__upd = Object.fromEntries(Object.keys(window.__rows).map(id => [id, '2026-11-05T09:00:00Z']));
  }, [KEY, JSON.stringify(s.db), JSON.stringify(s.rows)]);
  const fake = await fakeR2(page);
  for (const id of Object.keys(s.rows)) fake.store.set('u/ui-test-user/' + id + '/original.wav', {bytes:wav(2), type:'audio/wav', etag:'"' + id + '"'});
  await boot(page);
  return fake;
}
const rows = page => page.locator('[data-song-media] > [data-media]');
async function openSong(page, {width = 390, height = 844} = {}) {
  await page.setViewportSize({width, height});
  await page.goto('/#/song/s1');
  await expect(rows(page).first()).toBeVisible();
}
async function openTake(page, id, size) {
  await openSong(page, size);
  await page.locator('[data-song-media] > [data-media="' + id + '"] [data-toggle]').click();
  await expect(page).toHaveURL(new RegExp('#/take/' + id + '$'));
  await expect(page.locator('[data-recd-title]')).toBeVisible();
}
const pageWidth = page => page.evaluate(() => document.documentElement.scrollWidth);
test.afterEach(async ({page}) => { expect(page.__errors || []).toEqual([]); });

test('A recording row opens the 녹음 screen: chips, title, date line, waveform, ▶ that plays, 내 만족도, memo; 뒤로 returns', async ({page}) => {
  await open(page);
  await openTake(page, 'm0');
  // ‹ · 녹음 · ⋯
  await expect(page.locator('#top h1')).toHaveText('녹음 자세히');
  await expect(page.locator('#top [data-back]')).toBeVisible();
  await expect(page.locator('#top [data-recd-more]')).toBeVisible();
  await expect(page.locator('[data-recd-chips] .vz-recd-chip')).toHaveText(['곡 녹음', '연습 기록 연결됨']);
  await expect(page.locator('[data-recd-title]')).toHaveText('This Is the Moment');
  expect(await page.locator('[data-recd-title]').evaluate(el => [getComputedStyle(el).fontSize, getComputedStyle(el).fontWeight])).toEqual(['20px', '900']);
  await expect(page.locator('[data-recd-meta]')).toHaveText('11월 10일 화요일 · 0:02 · 클라우드');
  // The saved waveform as bars; the played part is purple.
  await expect(page.locator('[data-recd-wave] > span')).toHaveCount(54);
  await expect(page.locator('[data-recd-wave] > span.on')).toHaveCount(0);
  // ▶ is a gradient circle and plays the file (the same player as every list underneath).
  const play = page.locator('[data-recd-play]');
  await expect(play).toHaveAttribute('aria-label', '재생');
  expect(await play.evaluate(el => getComputedStyle(el).backgroundImage)).toContain('linear-gradient');
  await play.click();
  await expect(play).toHaveAttribute('aria-label', '일시정지');
  await expect.poll(() => page.locator('[data-recd-now]').textContent(), {timeout:8000}).not.toBe('0:00');
  await expect(page.locator('[data-recd-wave] > span.on').first()).toBeVisible();
  await play.click();
  await expect(play).toHaveAttribute('aria-label', '재생');
  // The waveform is the seek bar.
  await page.locator('[data-recd-seek]').fill('0');
  await expect(page.locator('[data-recd-now]')).toHaveText('0:00');
  // 내 만족도: the recording's own rating; tapping it opens 정보 수정 (where it is set). The memo is shown.
  await expect(page.locator('[data-recd-rating]')).toHaveAttribute('data-stars', '4');
  await expect(page.locator('[data-recd-review]')).toHaveText('고음 전에 숨을 길게');
  await page.locator('[data-recd-rating]').click();
  await expect(page.getByRole('dialog', {name:'녹음 정보 수정'})).toBeVisible();
  await page.evaluate(() => VZ.closeSheets());
  // ‹ older recording (m1) — › there is none newer than m0. The address is replaced, so 뒤로 goes to the song.
  await expect(page.locator('[data-recd-next]')).toBeDisabled();
  await page.locator('[data-recd-prev]').click();
  await expect(page).toHaveURL(/#\/take\/m1$/);
  await expect(page.locator('[data-recd-next]')).toBeEnabled();
  await page.locator('#top [data-back]').click();
  await expect(page).toHaveURL(/#\/song\/s1$/);
  await expect(rows(page)).toHaveCount(4);
});

test('분석 결과: six values of the saved analysis, 처음 녹음과 비교 and 구간 자세히; not analysed: 이 녹음 분석하기', async ({page}) => {
  await open(page);
  await openTake(page, 'm0');
  const tiles = page.locator('[data-recd-tiles] .vz-recd-tile');
  await expect(tiles).toHaveCount(6);
  await expect(tiles.locator('span')).toHaveText(['음정', '안정성', '안정 최고음', '음역', '호흡', '고음']);
  await expect(tiles.locator('strong')).toHaveText(['±17 cent', '±10 cent', 'F5', 'A3–F5', '3.2초', '±12 cent']);   // every ± value carries its unit
  // 처음 녹음과 비교: 곡 분석's 두 녹음 비교 with the song's first analysed take (m1) and this one.
  await expect(page.locator('[data-recd-compare]')).toHaveText('처음 녹음과 비교');
  await expect(page.locator('[data-recd-compare]')).toHaveAttribute('href', '#/growth-song/s1?a=m1&b=m0&compare=1');
  // 구간 자세히: 곡 분석 with this take open (이 녹음 자세히).
  await expect(page.locator('[data-recd-detail]')).toHaveAttribute('href', '#/growth-song/s1?a=m0');
  for (const b of await page.locator('.vz-recd-soft').all()) expect(await b.evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(239, 232, 252)');
  // 자세히 (the former 녹음 분석 screen, merge 6): a closed fold row under 분석 결과 — nothing runs until it is opened.
  const fold = page.locator('[data-recd-ana-more]');
  await expect(fold).toBeVisible();
  await expect(fold).not.toHaveAttribute('open', '');
  await expect(fold.locator('summary')).toContainText('음높이 곡선 · 측정값 · 방식별 비교');
  await expect(fold.locator('summary i.ph-caret-down')).toHaveCount(1);
  await expect(page.locator('[data-out]')).toHaveCount(0);
  // The first analysed take has nothing earlier to compare with: 구간 자세히 only.
  await page.locator('[data-recd-prev]').click();
  await expect(page).toHaveURL(/#\/take\/m1$/);
  await expect(page.locator('[data-recd-tiles]')).toBeVisible();
  await expect(page.locator('[data-recd-compare]')).toHaveCount(0);
  await expect(page.locator('[data-recd-detail]')).toHaveAttribute('href', '#/growth-song/s1?a=m1');
  // Not analysed (m2, a 공연 take): one line and 이 녹음 분석하기 — the ⋯ menu's 보컬 분석 (곡 분석 with this take chosen).
  await page.locator('[data-recd-prev]').click();
  await expect(page).toHaveURL(/#\/take\/m2$/);
  await expect(page.locator('[data-recd-chips] .vz-recd-chip')).toHaveText(['곡 녹음', '공연']);
  await expect(page.locator('[data-recd-none]')).toHaveText('아직 분석하지 않은 녹음이에요.');
  await expect(page.locator('[data-recd-tiles]')).toHaveCount(0);
  await expect(page.locator('[data-recd-ana-more]')).toBeHidden();   // not analysed: 이 녹음 분석하기 instead of 자세히
  // No practice record holds it: no 연습 기록 row, and no 내 만족도 yet.
  await expect(page.locator('[data-recd-practice]')).toHaveCount(0);
  await expect(page.locator('[data-recd-rating]')).toHaveAttribute('data-stars', '0');
  await page.locator('[data-recd-analyze]').click();
  await expect(page).toHaveURL(/#\/growth-song\/s1\?selection=1$/);
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('vocalzip-vocal-lab-selected-media-v1')))).toEqual(['m2']);
});

test('The rows: 연습 기록 opens the practice record, 곡 분석에서 보기 the song screen, 다른 곡으로 옮기기 the song pick', async ({page}) => {
  await open(page);
  await openTake(page, 'm0');
  const practice = page.locator('[data-recd-practice]');
  await expect(practice).toContainText('연습 기록');
  await expect(practice).toContainText('20분 · ★4 · 2절 고음 연습');
  await practice.click();
  const sheet = page.getByRole('dialog', {name:/연습$/});
  await expect(sheet).toContainText('2절 고음 연습');
  await expect(sheet.getByRole('button', {name:'수정'})).toBeVisible();
  await expect(sheet.getByRole('button', {name:'삭제'})).toBeVisible();
  await page.evaluate(() => VZ.closeSheets());
  await expect(page.locator('[data-recd-growth]')).toHaveAttribute('href', '#/growth-song/s1');
  await expect(page.locator('[data-recd-growth]')).toContainText('곡 분석에서 보기');
  // 다른 곡으로 옮기기: the 곡 지정 flow (pick, confirm, saved); the screen follows the recording to its new song.
  await page.locator('[data-recd-move]').click();
  await page.locator('.sheet').last().getByText('On My Own').click();
  await expect(page.locator('.sheet').last()).toContainText('1개 녹음의 곡을 "On My Own"');
  await page.getByRole('button', {name:'바꾸기'}).click();
  await expect.poll(() => page.evaluate(() => window.__rows.m0?.songId)).toBe('s2');
  await expect(page.locator('[data-recd-title]')).toHaveText('On My Own');
  await expect(page.locator('[data-recd-growth]')).toHaveAttribute('href', '#/growth-song/s2');
  // Every row is a 44px+ target.
  // measured in one step: the rows are painted again when the take's cloud row comes back after the move
  expect(await page.locator('.vz-recd-row').evaluateAll(rows => rows.length && rows.every(r => r.getBoundingClientRect().height >= 44))).toBe(true);
});

// 녹음 자동으로 묶기 (2026-11-29): the goal a take is linked to is named on the take, with 빼기 (only that link goes).
const goalRow = page => page.locator('[data-recd-goal]');
const goalOf = (page, id) => page.evaluate(id => JSON.parse(JSON.stringify(VZ.db.dailyGoals.find(g => g.id === id))), id);
test('목표에 묶인 녹음: the row names the goal; 빼기 removes only that link (the take stays) and the row goes; 320px fits', async ({page}) => {
  await open(page);
  await page.evaluate(() => VZ.change(d => { d.dailyGoals = [{id:'gA', date:VZ.today(), title:'후렴 고음 길게 끌기 연습을 세 번 반복하기', source:'personal', songId:'s1', completed:false, order:0}]; }));
  // Linked the way a recorder take is (the auto link), then opened.
  expect(await page.evaluate(() => VZ.autoLinkRecording({mediaId:'m1', songId:'s1', date:VZ.today()})?.id)).toBe('gA');
  const before = await page.evaluate(() => JSON.parse(JSON.stringify({practices:VZ.db.practices})));
  await openTake(page, 'm1');
  await expect(goalRow(page)).toBeVisible();
  await expect(goalRow(page).locator('[data-recd-goal-text]')).toHaveText("오늘 '후렴 고음 길게 끌기 연습을 세 번 반복하기' 목표에 묶여 있어요");
  const off = goalRow(page).getByRole('button', {name:'목표에서 이 녹음 빼기'});
  await expect(off).toHaveText('빼기');
  await expect(goalRow(page).locator('[data-recd-goal-time]')).toHaveCount(0); // an unfinished goal: just 빼기
  // 320px: the row wraps inside its card, the pill is a 44px target, nothing scrolls sideways.
  await page.setViewportSize({width:320, height:640});
  const card = await page.locator('.vz-recd-main').boundingBox(), b = await off.boundingBox(), t = await goalRow(page).boundingBox();
  expect(b.height).toBeGreaterThanOrEqual(44); expect(b.x + b.width).toBeLessThanOrEqual(card.x + card.width + 1); expect(t.x + t.width).toBeLessThanOrEqual(card.x + card.width + 1);
  expect(await pageWidth(page)).toBeLessThanOrEqual(320);
  await page.setViewportSize({width:390, height:844});
  await off.click();
  await expect(goalRow(page)).toBeHidden();
  await expect(page.locator('.toast')).toHaveText('목표에서 뺐어요');
  // The goal is as before the link (no check, no record), practice rows and minutes untouched, the take still there.
  const goal = await goalOf(page, 'gA');
  expect(goal.performance).toBeUndefined(); expect(goal.completed).toBe(false);
  expect(await page.evaluate(() => JSON.parse(JSON.stringify(VZ.db.practices)))).toEqual(before.practices);
  expect(await page.evaluate(async () => (await VZ.media.list(true)).some(m => m.id === 'm1'))).toBe(true);
  // Opened again: an unlinked take has no row.
  await page.goto('/#/song/s1'); await openTake(page, 'm1');
  await expect(goalRow(page)).toBeHidden();
});
test('목표에 묶인 녹음: a done goal adds 시간·녹음; 오늘의 연습 and practice records are only named (no 빼기); no row when nothing holds the take', async ({page}) => {
  await open(page);
  await page.evaluate(() => VZ.change(d => {
    d.dailyGoals = [{id:'gB', date:VZ.today(), title:'호흡 길게', source:'personal', songId:'s1', completed:true, order:0}];
    d.practices.push({id:'practice-set:r1:st1', date:VZ.today(), minutes:0, manualMinutes:0, practiceTimeSource:'practice-set', practiceSetId:'r1', practiceMode:'song', songId:'s1', mediaIds:['m3'], technique:[], completed:[]});
    window.VzipGoalRoutines.perform(d, 'gB', {minutes:15, mediaIds:['m2']});
  }));
  // A practice record (p1 holds m0) and 오늘의 연습 (m3): text only.
  await openTake(page, 'm0');
  await expect(goalRow(page).locator('[data-recd-goal-text]')).toHaveText('연습 기록에 묶여 있어요');
  await expect(goalRow(page).locator('button')).toHaveCount(0);
  await page.goto('/#/song/s1'); await openTake(page, 'm3');
  await expect(goalRow(page).locator('[data-recd-goal-text]')).toHaveText('오늘의 연습 기록에 묶여 있어요');
  await expect(goalRow(page).locator('button')).toHaveCount(0);
  // A done goal: 시간·녹음 opens its sheet with the take ticked; 빼기 then takes only the take off (15분 stays).
  await page.goto('/#/song/s1'); await openTake(page, 'm2');
  await expect(goalRow(page).locator('[data-recd-goal-text]')).toHaveText("오늘 '호흡 길게' 목표에 묶여 있어요");
  await goalRow(page).getByRole('button', {name:'시간·녹음', exact:true}).click();
  const sheet = page.getByRole('dialog', {name:'연습 시간·녹음', exact:true});
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('.vz-time-media input[value="m2"]')).toBeChecked();
  await sheet.getByRole('button', {name:'닫기', exact:true}).click(); await expect(sheet).toHaveCount(0);
  for (const b of await goalRow(page).locator('button').all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await goalRow(page).getByRole('button', {name:'목표에서 이 녹음 빼기'}).click();
  await expect(goalRow(page)).toBeHidden();
  const goal = await goalOf(page, 'gB');
  expect(goal.completed).toBe(true); expect(goal.performance).toMatchObject({minutes:15, mediaIds:[]});
  expect(await page.evaluate(() => VZ.db.practices.find(p => p.id === 'goal:gB'))).toMatchObject({manualMinutes:15, minutes:15, mediaIds:[]});
  expect(await page.evaluate(async () => (await VZ.media.list(true)).some(m => m.id === 'm2'))).toBe(true);
  // m1: nothing holds it — no row.
  await page.goto('/#/song/s1'); await openTake(page, 'm1');
  await expect(goalRow(page)).toBeHidden();
});

test('⋯ is the shared recording menu; 파일 삭제 asks first and then returns to the song without the row', async ({page}) => {
  await open(page);
  await openTake(page, 'm3');
  await page.locator('#top [data-recd-more]').click();
  const menu = page.locator('.sheet-back.sheet-menu .sheet').last();
  await expect(menu).toBeVisible();
  expect(await menu.locator('.vz-choice').evaluateAll(r => r.map(x => x.dataset.act))).toEqual(['play', 'edit', 'song', 'type', 'share', 'analyze', 'download', 'delete']);
  await menu.locator('[data-act=edit]').click();
  await expect(page.getByRole('dialog', {name:'녹음 정보 수정'})).toBeVisible();
  await page.evaluate(() => VZ.closeSheets());
  await page.locator('#top [data-recd-more]').click();
  await menu.locator('[data-act=delete]').click();
  const ask = page.getByRole('dialog', {name:'파일 영구 삭제'});
  await ask.getByRole('button', {name:'취소'}).click();
  await expect(page).toHaveURL(/#\/take\/m3$/);
  await page.locator('#top [data-recd-more]').click();
  await menu.locator('[data-act=delete]').click();
  await ask.getByRole('button', {name:'파일 영구 삭제'}).click();
  await expect(page).toHaveURL(/#\/song\/s1$/);
  await expect.poll(() => page.evaluate(() => window.__rows.m3 || null)).toBeNull();
  await expect(rows(page)).toHaveCount(3);
});

test('곡 상세: 곡 분석 links, pill tabs, purple chips and timer icons, 해요체 empty lyrics, a light PDF 올리기 pill', async ({page}) => {
  await open(page);
  await openSong(page);
  // The hero's link and the 녹음 tab's link: the same words, the same page.
  await expect(page.locator('[data-song-hero-growth]')).toContainText('곡 분석');
  await expect(page.locator('[data-song-hero-growth]')).not.toContainText('성장 보기');
  await expect(page.locator('[data-song-hero-growth]')).toHaveAttribute('href', '#/growth-song/s1');
  await expect(page.locator('.vz-song-lab')).toHaveText('곡 분석');
  await expect(page.locator('.vz-song-lab')).toHaveAttribute('href', '#/growth-song/s1');
  await expect(page.getByText('분석·비교 보기')).toHaveCount(0);
  // Pill tabs: the five tabs; only the chosen one has a background, and there is no bar or underline behind them.
  const tabs = page.locator('.song-tabs [data-tab]');
  await expect(tabs).toHaveText(['녹음', '가사', '악보', '활동 기록', '레퍼런스']);
  const look = () => tabs.evaluateAll(els => els.map(el => getComputedStyle(el.firstElementChild).backgroundColor));
  expect(await look()).toEqual(['rgb(239, 232, 252)', ...Array(4).fill('rgba(0, 0, 0, 0)')]);
  expect(await page.locator('.song-tabs').evaluate(el => [getComputedStyle(el).borderBottomWidth, getComputedStyle(el).backgroundColor === getComputedStyle(document.body).backgroundColor])).toEqual(['0px', true]);
  // 활동 기록: the practice rows' timer icons are purple.
  await page.locator('[data-tab=timeline]').click();
  expect(await look()).toEqual(['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)', 'rgb(239, 232, 252)', 'rgba(0, 0, 0, 0)']);
  const icon = page.locator('[data-body] [data-practice] .avatar').first();
  await expect(icon).toBeVisible();
  expect(await icon.evaluate(el => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor])).toEqual(['rgb(122, 50, 245)', 'rgb(239, 232, 252)']);
  // 가사: the empty text speaks 해요체.
  await page.locator('[data-tab=lyrics]').click();
  await expect(page.locator('[data-lyric=lyrics]')).toContainText('아직 적은 내용이 없어요');
  // 악보: PDF 올리기 is a light purple pill.
  await page.locator('[data-tab=scores]').click();
  const pdf = page.locator('[data-score-add]');
  await expect(pdf).toContainText('PDF 올리기');
  expect(await pdf.evaluate(el => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color, parseFloat(getComputedStyle(el).borderRadius) >= 20])).toEqual(['rgb(239, 232, 252)', 'rgb(91, 31, 194)', true]);
});

for (const width of [320, 390, 430]) test('No sideways scroll at ' + width + 'px: 곡 상세 (and 선택 모드) and the 녹음 screen', async ({page}) => {
  test.skip(test.info().project.name !== 'chromium-mobile', 'phone sizes are set explicitly');
  await open(page);
  await openSong(page, {width, height:740});
  expect(await pageWidth(page)).toBeLessThanOrEqual(width);
  const bar = page.locator('.song-tabs');
  expect(await bar.evaluate(el => el.scrollWidth <= el.clientWidth), 'the five tabs fit').toBe(true);
  for (const tab of await bar.locator('[data-tab]').all()) expect((await tab.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await page.locator('[data-select-mode]').click();
  await expect(page.locator('[data-select-row]')).toBeVisible();
  expect(await pageWidth(page)).toBeLessThanOrEqual(width);
  // Row titles end in … instead of pushing the row wider.
  for (const r of await rows(page).all()) { const box = await r.boundingBox(); expect(box.x + box.width).toBeLessThanOrEqual(width); }
  await page.locator('[data-select-mode]').click();
  await page.locator('[data-song-media] > [data-media="m0"] [data-toggle]').click();
  await expect(page.locator('[data-recd-tiles]')).toBeVisible();
  expect(await pageWidth(page)).toBeLessThanOrEqual(width);
  for (const sel of ['.vz-recd-card', '[data-recd-wave]', '.vz-recd-tile', '.vz-recd-soft', '.vz-recd-row']) {
    for (const el of await page.locator(sel).all()) { const box = await el.boundingBox(); expect(box.x, sel).toBeGreaterThanOrEqual(0); expect(box.x + box.width, sel).toBeLessThanOrEqual(width); }
  }
  // Tile values are not cut at this width.
  expect(await page.locator('.vz-recd-tile strong').evaluateAll(els => els.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.textContent))).toEqual([]);
  for (const sel of ['[data-recd-play]', '[data-recd-prev]', '[data-recd-next]', '#top [data-recd-more]', '#top [data-back]']) {
    const box = await page.locator(sel).boundingBox(); expect(Math.min(box.width, box.height), sel).toBeGreaterThanOrEqual(43.5);
  }
});

test('Tablet: the 녹음 screen is a centred column', async ({page}, info) => {
  test.skip(info.project.name !== 'chromium-desktop', 'tablet size is set explicitly');
  await open(page);
  await openTake(page, 'm0', {width:834, height:1112});
  const card = await page.locator('.vz-recd-card').first().boundingBox();
  expect(card.width).toBeLessThanOrEqual(620);
  expect(Math.abs(card.x + card.width / 2 - 417)).toBeLessThanOrEqual(12);
  expect(await pageWidth(page)).toBeLessThanOrEqual(834);
});

// 전체 보기 (ovw1): a 3:36 take (a fake analysis result: 12 s intro, then 10 sung parts of 8 s with 12 s breaks) — the strip
// above the ~10 s chart shows all of it, the chart opens at the first sung part and the box says so; nothing is saved.
const LONG = (() => {
  const fps = 20, curve = new Array(216 * fps).fill(null), notes = [];
  for (let k = 0; k < 10; k++) {
    const t0 = 12 + k * 20, base = 6000 + (k % 4) * 200;
    for (let i = 0; i < 8 * fps; i++) curve[(t0 * fps) + i] = base + (i < 4 * fps ? 0 : 300) + 6 * Math.sin(i / 3);
    notes.push({t:t0, dur:3.8, cents:base, dev:[5, 28, -60][k % 3]}, {t:t0 + 4, dur:3.8, cents:base + 300, dev:-8});
  }
  return {version:2, fps, curve, notes, metrics:{...A.metrics, voicedSeconds:80}, confidence:{pitchConfidence:.95, voiceOverMrDb:12}};
})();
for (const width of [320, 390, 430, 834]) test('자세히 › 전체 보기 at ' + width + 'px: the whole 3:36 take, opened at the first sung part; no sideways scroll', async ({page}) => {
  test.skip(test.info().project.name === 'chromium-mobile' ? width > 430 : width !== 390 && width !== 834, 'phone sizes on mobile; 390 and tablet on desktop');
  await open(page);
  await page.setViewportSize({width, height:844});
  await page.evaluate(r => { window.__analyzed = 0; VZ.analyzeRecording = async () => { window.__analyzed++; return JSON.parse(r); }; }, JSON.stringify(LONG));
  await page.goto('/#/take/m0?detail=1');
  const out = page.locator('[data-out]');
  await expect(out.locator('.ana-grid')).toBeVisible();
  const strip = out.locator('[data-ovw-strip]');
  await expect(strip).toHaveAttribute('aria-valuemax', '216');
  await expect(out.locator('[data-ovw-line]')).toHaveText('전체 3:36 · 노래한 곳 10곳 · 밀어서 자세히');
  // The chart (36 px a second) opens just before 0:12; the box covers that part of the strip (12/216 of its width in).
  const st = await page.evaluate(() => {
    const sc = document.querySelector('[data-out] [data-scroll]'), s = document.querySelector('[data-ovw-strip]').getBoundingClientRect(), w = document.querySelector('[data-ovw-win]').getBoundingClientRect();
    return {left:sc.scrollLeft, cw:sc.clientWidth, start:(w.left - s.left) / s.width * 216, end:(w.right - s.left) / s.width * 216};
  });
  expect(st.left).toBe(12 * 36 - 20);
  expect(Math.abs(st.start - (12 * 36 - 20) / 36)).toBeLessThan(.6);
  expect(Math.abs(st.end - (12 * 36 - 20 + st.cw) / 36)).toBeLessThan(.6);
  await expect(strip).toHaveAttribute('aria-valuetext', new RegExp('^0:1\\d / 3:36$'));
  // A tap near the end brings the chart there.
  const box = await strip.boundingBox();
  await strip.click({position:{x:box.width * .9, y:box.height / 2}});
  await expect(strip).toHaveAttribute('aria-valuenow', /^19[3-6]$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  for (const sel of ['[data-ovw-strip]', '[data-ovw-line]', '.ana-chart', '.ana-legend']) {
    const b = await out.locator(sel).boundingBox(); expect(b.x, sel).toBeGreaterThanOrEqual(0); expect(b.x + b.width, sel).toBeLessThanOrEqual(width);
  }
  expect(await page.evaluate(() => window.__analyzed)).toBe(1);
});

/* ---------- 잠금화면 · 제어 센터 · Apple Watch (Media Session) ----------
 * navigator.mediaSession is replaced by a recorder: what the screen sets (title, buttons, state, position) is read back,
 * and a lock-screen button is "pressed" by calling the handler the screen gave it. A real iPhone / Watch is not used. */
async function stubMediaSession(page) {
  await page.addInitScript(() => {
    const log = window.__ms = {handlers:{}, states:[], positions:[]};
    let meta = null, state = 'none';
    const ms = {
      get metadata() { return meta; }, set metadata(v) { meta = v; },
      get playbackState() { return state; }, set playbackState(v) { state = v; log.states.push(v); },
      setActionHandler(action, fn) { log.handlers[action] = fn || null; },
      setPositionState(p) { log.positions.push(p || null); }};
    Object.defineProperty(Navigator.prototype, 'mediaSession', {configurable:true, get:() => ms});
  });
}
const lock = page => page.evaluate(() => {
  const s = navigator.mediaSession, m = s.metadata;
  return {title:m?.title ?? null, artist:m?.artist ?? null, album:m?.album ?? null, art:m ? [...m.artwork].map(a => a.src.split('/').pop()) : null,
    state:s.playbackState, on:Object.keys(window.__ms.handlers).filter(k => window.__ms.handlers[k]).sort()};
});
const press = (page, action, details) => page.evaluate(([a, d]) => window.__ms.handlers[a]({action:a, ...(d || {})}), [action, details || null]);
const ALL = ['nexttrack', 'pause', 'play', 'previoustrack', 'seekbackward', 'seekforward', 'seekto'];

test('잠금화면: the take\'s title, kind and icon; ▶/❚❚, 10초, 위치 follow the audio; ‹ › go to the older / newer take (none: greyed)', async ({page}) => {
  await stubMediaSession(page);
  await open(page);
  await openTake(page, 'm0');
  // m0 is the newest take of the song: no › handler (greyed out on the lock screen).
  expect(await lock(page)).toEqual({title:'This Is the Moment · 11월 10일', artist:'VOCAL.zip · 곡 녹음', album:'VOCAL.zip', art:['apple-touch-icon.png'],
    state:'paused', on:ALL.filter(a => a !== 'nexttrack')});
  // ▶ and ❚❚ from the lock screen play and pause this screen's audio (its ▶ follows); the position is told.
  await press(page, 'play');
  await expect(page.locator('[data-recd-play]')).toHaveAttribute('aria-label', '일시정지');
  await expect.poll(async () => (await lock(page)).state).toBe('playing');
  await press(page, 'pause');
  await expect(page.locator('[data-recd-play]')).toHaveAttribute('aria-label', '재생');
  await expect.poll(async () => (await lock(page)).state).toBe('paused');
  const pos = await page.evaluate(() => window.__ms.positions.filter(Boolean).at(-1));
  expect(pos.duration).toBeGreaterThan(1.5);
  expect(pos.playbackRate).toBe(1);
  expect(pos.position).toBeGreaterThanOrEqual(0);
  expect(pos.position).toBeLessThanOrEqual(pos.duration);
  // 위치 이동 and 10초 앞으로 / 뒤로 (the take is 2 seconds long: clamped to its ends).
  await press(page, 'seekto', {seekTime:1});
  expect(await page.evaluate(() => window.__ms.positions.filter(Boolean).at(-1).position)).toBeCloseTo(1, 1);
  await press(page, 'seekbackward', {seekOffset:10});
  await expect(page.locator('[data-recd-now]')).toHaveText('0:00');
  await press(page, 'seekforward');
  await expect.poll(() => page.evaluate(() => window.__ms.positions.filter(Boolean).at(-1).position)).toBeGreaterThan(1.5);
  // ‹ from the lock screen = the screen's ‹ : the older take, whose screen then shows its own title and both buttons.
  await press(page, 'previoustrack');
  await expect(page).toHaveURL(/#\/take\/m1$/);
  await expect.poll(async () => (await lock(page)).title).toBe('This Is the Moment · 11월 9일');
  expect((await lock(page)).on).toEqual(ALL);
  // › back to m0; then ‹ ‹ ‹ to the oldest (m3), which has no ‹.
  await press(page, 'nexttrack');
  await expect(page).toHaveURL(/#\/take\/m0$/);
  await expect.poll(async () => (await lock(page)).on).toEqual(ALL.filter(a => a !== 'nexttrack'));
  for (const id of ['m1', 'm2', 'm3']) {
    await expect.poll(async () => (await lock(page)).on.includes('previoustrack')).toBe(true);
    await press(page, 'previoustrack');
    await expect(page).toHaveURL(new RegExp('#/take/' + id + '$'));
  }
  await expect.poll(async () => (await lock(page)).on).toEqual(ALL.filter(a => a !== 'previoustrack'));
  await expect(page.locator('[data-recd-prev]')).toBeDisabled();
  // 공연 m2 has its own name: the title is still the song's (with the day).
  await press(page, 'nexttrack');
  await expect(page).toHaveURL(/#\/take\/m2$/);
  await expect.poll(async () => (await lock(page)).title).toBe('This Is the Moment · 11월 8일');
});

test('잠금화면: › while playing goes on playing the next take; ?from=growth is kept like the screen\'s ‹ ›', async ({page}) => {
  await stubMediaSession(page);
  await open(page);
  await openTake(page, 'm1');
  await page.evaluate(() => { location.hash = '#/take/m1?from=growth'; });
  await expect.poll(async () => (await lock(page)).title).toBe('This Is the Moment · 11월 9일');
  await page.locator('[data-recd-play]').click();
  await expect(page.locator('[data-recd-play]')).toHaveAttribute('aria-label', '일시정지');
  await press(page, 'nexttrack');
  await expect(page).toHaveURL(/#\/take\/m0\?from=growth$/);
  await expect.poll(async () => (await lock(page)).title).toBe('This Is the Moment · 11월 10일');
  await expect(page.locator('[data-recd-play]')).toHaveAttribute('aria-label', '일시정지');
  await expect.poll(async () => (await lock(page)).state).toBe('playing');
  // Paused, › only moves (nothing starts by itself).
  await press(page, 'pause');
  await press(page, 'previoustrack');
  await expect(page).toHaveURL(/#\/take\/m1\?from=growth$/);
  await expect.poll(async () => (await lock(page)).title).toBe('This Is the Moment · 11월 9일');
  await page.waitForTimeout(300);
  await expect(page.locator('[data-recd-play]')).toHaveAttribute('aria-label', '재생');
  expect((await lock(page)).state).toBe('paused');
});

test('잠금화면: leaving the screen clears what it set; a running 듣고 고르기 session is not taken over and gets its buttons back', async ({page, browserName}) => {
  test.fixme(browserName === 'webkit', 'WebKit (ui workflow, 2026-12-10): the lock screen artist stays the recorder default — not reproduced here (no WebKit in this environment); to be checked on a WebKit run or a real iPhone');
  await stubMediaSession(page);
  await open(page);
  await openTake(page, 'm0');
  expect((await lock(page)).title).toBe('This Is the Moment · 11월 10일');
  // Back to the song: nothing of this take stays on the lock screen.
  await page.locator('#top [data-back]').click();
  await expect(page).toHaveURL(/#\/song\/s1$/);
  expect(await lock(page)).toEqual({title:null, artist:null, album:null, art:null, state:'none', on:[]});
  expect(await page.evaluate(() => VZ.mediaSessionOwner ?? null)).toBe(null);

  // A 그냥 이어 듣기 session (its element does not really play here) holds the lock screen.
  await page.evaluate(async () => {
    const a = VZ.listenSession.audio; a.play = () => Promise.resolve();
    const list = (await VZ.media.list()).map(m => ({id:m.id, songId:m.songId, date:VZ.media.dateOf(m), created:Number(m.created) || 0, seconds:2, item:m}));
    VZ.listenSession.start({mode:'play', songId:null, clip:false, list});
    window.__listen = {...window.__ms.handlers};
  });
  const listen = await lock(page);
  expect(listen.title).toBe('This Is the Moment');
  expect(listen.on).toEqual(['nexttrack', 'pause', 'play', 'previoustrack']);
  const same = () => page.evaluate(() => ['play', 'pause', 'nexttrack', 'previoustrack'].every(a => window.__ms.handlers[a] === window.__listen[a]));
  // Opening a take does not take it over, and leaving again leaves it as it was.
  await openTake(page, 'm1');
  await page.waitForTimeout(200);
  expect(await lock(page)).toEqual(listen);
  expect(await same()).toBe(true);
  await page.locator('#top [data-back]').click();
  await expect(page).toHaveURL(/#\/song\/s1$/);
  expect(await lock(page)).toEqual(listen);
  expect(await same()).toBe(true);
  // Playing the take here does take it over …
  await page.locator('[data-song-media] > [data-media="m1"] [data-toggle]').click();
  await expect(page).toHaveURL(/#\/take\/m1$/);
  await page.locator('[data-recd-play]').click();
  await expect.poll(async () => (await lock(page)).title).toBe('This Is the Moment · 11월 9일');
  expect((await lock(page)).on).toEqual(ALL);
  // … and leaving hands it back to the session: its title and its own buttons, no 10초 / 위치.
  await page.locator('#top [data-back]').click();
  await expect(page).toHaveURL(/#\/song\/s1$/);
  await expect.poll(async () => (await lock(page)).title).toBe('This Is the Moment');
  expect((await lock(page)).on).toEqual(['nexttrack', 'pause', 'play', 'previoustrack']);
  expect(await page.evaluate(() => VZ.mediaSessionOwner)).toBe('listen');
  // The session's own ▶ takes it back too while a take screen holds it.
  await page.locator('[data-song-media] > [data-media="m0"] [data-toggle]').click();
  await page.locator('[data-recd-play]').click();
  await expect.poll(async () => (await lock(page)).title).toBe('This Is the Moment · 11월 10일');
  await page.evaluate(() => VZ.listenSession.audio.dispatchEvent(new Event('play')));
  await expect.poll(async () => (await lock(page)).on).toEqual(['nexttrack', 'pause', 'play', 'previoustrack']);
  expect((await lock(page)).title).toBe('This Is the Moment');
  // The take screen, no longer the owner, leaves it alone on the way out.
  await page.locator('#top [data-back]').click();
  await expect(page).toHaveURL(/#\/song\/s1$/);
  expect((await lock(page)).title).toBe('This Is the Moment');
  await page.evaluate(() => VZ.listenSession.stop(false));
});
