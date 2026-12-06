// 레슨 녹음 추천 in the 기존 녹음 연결 sheet (app/views-lessons.js + app/lesson-rec-match-model.js): recordings made in the
// lesson's time (trusted times only) and same-day recordings without a trusted time come first, with a reason, nothing
// ticked; "추천 n개 모두 고르기" ticks exactly the in-time rows; 연결 저장 writes exactly those links and keeps the existing
// links and notes; opening the sheet writes nothing. Fixed clock, Seoul time, invented data: no live account, media or network.
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test, {approvedHome:true});
const {KEY, base, lesson, boot} = require('./helpers/issues-fixture.cjs');

test.use({timezoneId:'Asia/Seoul'});
test.afterEach(async ({page}) => expect(page.__errors || []).toEqual([]));
const kst = s => Date.parse(s + '+09:00');
const DAY = '2026-12-01'; // Tuesday; the lesson is 19:00–20:00

function seed() {
  const L1 = {...lesson('L1', DAY), recordings:[{id:'m-linked', note:'첫 소절'}, {id:'m-elsewhere', note:'다른 기기에만 있는 녹음'}]};
  const L0 = {...lesson('L0', '2026-11-24'), recordings:[{id:'m-other-lesson', note:''}]};
  return base({lessons:[L0, L1]});
}
// Invented recordings, as VZ.media.list() returns them.
const MEDIA = [
  {id:'m-in1', name:'레슨 중 녹음', songId:'s1', created:kst(DAY + 'T19:12:00'), recordedDate:DAY, dateSource:'recorded', source:'lesson'},
  {id:'m-in2', name:'레슨 전 발성.m4a', songId:'', created:kst(DAY + 'T18:20:05'), recordedDate:DAY, dateSource:'metadata', dateTag:'com.apple.quicktime.creationdate', source:'import'},
  {id:'m-in3', name:'2026-12-01_20-30-00', songId:'s2', created:kst(DAY + 'T20:30:00'), recordedDate:DAY, dateSource:'filename', dateTag:'name', source:'import'},
  {id:'m-same', name:'레슨 날 메모', songId:'s1', created:kst(DAY + 'T09:00:00'), recordedDate:DAY, dateSource:'manual', source:'import'},
  {id:'m-upload', name:'올린 시각만 있는 파일', songId:'', created:kst(DAY + 'T19:10:00'), recordedDate:DAY, dateSource:'upload-time', source:'import', importedAt:kst(DAY + 'T19:10:00')},
  {id:'m-linked', name:'이미 연결한 녹음', songId:'s1', created:kst(DAY + 'T19:30:00'), recordedDate:DAY, dateSource:'recorded', source:'lesson'},
  {id:'m-other-lesson', name:'다른 레슨 녹음', songId:'s1', created:kst(DAY + 'T19:40:00'), recordedDate:DAY, dateSource:'recorded', source:'lesson'},
  {id:'m-stage', name:'공연 녹음', songId:'s2', created:kst(DAY + 'T19:20:00'), recordedDate:DAY, dateSource:'recorded', occasion:'performance'},
  {id:'m-old', name:'지난주 연습', songId:'s2', created:kst('2026-11-28T15:00:00'), recordedDate:'2026-11-28', dateSource:'recorded', source:'practice'},
].map(m => ({type:'audio/mp4', durationSeconds:300, ...m}));

const stored = page => page.evaluate(k => (window.VzipAccountScope?.storage || localStorage).getItem(k), KEY);
const sheet = page => page.getByRole('dialog', {name:'녹음 연결'});
async function open(page) {
  await boot(page, seed(), {hash:'#/home'});
  await page.evaluate(files => { VZ.media.list = async () => files.map(m => ({...m})); location.hash = '#/lesson/L1'; }, MEDIA);
  await expect(page.locator('[data-link-media]')).toBeVisible();
  const before = await stored(page);
  await page.locator('[data-link-media]').click();
  await expect(sheet(page)).toBeVisible();
  return before;
}
const values = loc => loc.locator('input[type=checkbox]').evaluateAll(list => list.map(i => i.value));
const ticked = loc => loc.locator('input[type=checkbox]').evaluateAll(list => list.filter(i => i.checked).map(i => i.value));

test('the sheet shows the in-time and same-day suggestions with reasons, nothing ticked, and opening it writes nothing', async ({page}) => {
  const before = await open(page), s = sheet(page);
  const inTime = s.locator('[data-rec-in-time]'), sameDay = s.locator('[data-rec-same-day]'), other = s.locator('[data-rec-other]');
  await expect(s.getByRole('heading', {name:'레슨 시간에 녹음한 것'})).toBeVisible();
  await expect(s.getByRole('heading', {name:'같은 날 녹음 (시각 모름)'})).toBeVisible();
  expect(await values(inTime)).toEqual(['m-in1', 'm-in2', 'm-in3']); // closest to 19:00 first
  await expect(inTime.locator('[data-rec-why]')).toHaveText(['화 19:12 녹음 · 레슨 시간 안', '화 18:20 녹음 (파일 속 시각) · 레슨 시작 40분 전', '화 20:30 녹음 (파일 이름 시각) · 레슨 끝나고 30분 뒤']);
  expect(await values(sameDay)).toEqual(['m-same']);
  await expect(sameDay.locator('[data-rec-why]')).toHaveText(['같은 날 녹음 · 시각 모름']);
  await expect(s.locator('[data-rec-pick-all]')).toHaveText('추천 3개 모두 고르기');
  expect(await ticked(inTime)).toEqual([]); expect(await ticked(sameDay)).toEqual([]);
  // The usual list follows without the rows above: the upload-time file, the performance, another lesson's and the
  // linked recording (ticked, as before) are there, not suggested.
  const rest = await values(other);
  for (const id of ['m-upload', 'm-stage', 'm-other-lesson', 'm-linked', 'm-old']) expect(rest).toContain(id);
  for (const id of ['m-in1', 'm-in2', 'm-in3', 'm-same']) expect(rest).not.toContain(id);
  expect(await ticked(other)).toEqual(['m-linked']);
  await expect(other.locator('[data-rec-why]')).toHaveCount(0);
  // The export other screens use gives the same suggestions.
  const out = await page.evaluate(() => VZ.lessonRecMatches('L1'));
  expect(out.inTime.map(r => r.id)).toEqual(['m-in1', 'm-in2', 'm-in3']); expect(out.sameDay.map(r => r.id)).toEqual(['m-same']);
  await page.evaluate(() => new Promise(r => setTimeout(r, 300)));
  expect(await stored(page)).toBe(before);
  // 레슨 정리 opens the same sheet by lesson id (VZ.linkMediaSheet); still nothing written.
  await page.keyboard.press('Escape'); await expect(sheet(page)).toHaveCount(0);
  await page.evaluate(() => VZ.linkMediaSheet('L1'));
  await expect(sheet(page).locator('[data-rec-in-time] input[type=checkbox]')).toHaveCount(3);
  expect(await stored(page)).toBe(before);
});

test('모두 고르기 ticks exactly the in-time rows; 연결 저장 writes exactly those links and keeps the existing links and notes', async ({page}) => {
  await open(page); const s = sheet(page);
  const before = JSON.parse(await stored(page));
  await s.locator('[data-rec-pick-all]').click();
  expect((await ticked(s)).sort()).toEqual(['m-in1', 'm-in2', 'm-in3', 'm-linked']);
  expect(await ticked(s.locator('[data-rec-same-day]'))).toEqual([]);
  await s.getByRole('button', {name:'연결 저장', exact:true}).click();
  await expect(sheet(page)).toHaveCount(0);
  const after = JSON.parse(await stored(page)), l1 = after.lessons.find(l => l.id === 'L1');
  // The save path is the sheet's own (unchanged): links not shown first, then the ticked rows in screen order.
  expect(l1.recordings).toEqual([{id:'m-elsewhere', note:'다른 기기에만 있는 녹음'}, {id:'m-in1', note:''}, {id:'m-in2', note:''}, {id:'m-in3', note:''}, {id:'m-linked', note:'첫 소절'}]);
  // Nothing else changed: the other lesson, and L1's own fields apart from its links and save stamp.
  expect(after.lessons.find(l => l.id === 'L0')).toEqual(before.lessons.find(l => l.id === 'L0'));
  const strip = ({recordings, updatedAt, ...rest}) => rest;
  expect(strip(l1)).toEqual(strip(before.lessons.find(l => l.id === 'L1')));
});

test('a cancelled lesson gets no suggestions', async ({page}) => {
  const value = seed(); value.lessons[1].status = 'cancelled';
  await boot(page, value, {hash:'#/home'});
  await page.evaluate(files => { VZ.media.list = async () => files.map(m => ({...m})); }, MEDIA);
  expect(await page.evaluate(() => VZ.lessonRecMatches('L1'))).toEqual({inTime:[], sameDay:[]});
});
