// 앱 사용법 (app/tutorial.js): 목차 with progress, a chapter's cards with the models' numbers, 직접 해 보기 lighting the real
// button (VZ.spotlight) and completing ONLY on the real action after the chapter was opened, progress kept across a
// reload, the 설정 row, VZ.tutorial.open. Invented data (tests/helpers/issues-fixture.cjs); no account, media or network.
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test, {approvedHome:true});
const F = require('./helpers/issues-fixture.cjs');

const row = page => page.evaluate(() => (window.VZ.db.practicePlans || []).find(p => p.id === 'tutorial') || null);
const stored = page => page.evaluate(key => localStorage.getItem(key), F.KEY);

test('목차: nine chapters with progress, 설정 row, VZ.tutorial.open', async ({page}) => {
  await F.boot(page, F.rich(), {hash:'#/guide'});
  const toc = page.locator('[data-guide-toc]');
  await expect(toc.locator('[data-guide-open]')).toHaveCount(9);
  await expect(toc.locator('[data-guide-progress]')).toContainText('0 / 9장 끝냄');
  await expect(toc.locator('[data-guide-open="5"]')).toContainText('레슨 뽕뽑기');
  await expect(toc.locator('[data-demo-enter]')).toBeVisible();
  await expect(page.locator('.v-nav')).toBeVisible();
  // 설정 › 도움말 › 앱 사용법, its own row.
  await page.goto('/#/settings');
  const group = page.locator('[data-settings-group="guide"]');
  await expect(group.locator('[data-guide-settings]')).toContainText('9장 중 0장 끝냄');
  await group.locator('[data-guide-settings]').click();
  await expect(page).toHaveURL(/#\/guide$/);
  await page.evaluate(() => window.VZ.tutorial.open(4));
  await expect(page).toHaveURL(/#\/guide\/4$/);
  await expect(page.locator('#top h1')).toHaveText('곡 하나 키우기');
  expect(page.__errors).toEqual([]);
});

test('a chapter: cards carry the models’ numbers; reading every chapter writes nothing', async ({page}) => {
  await F.boot(page, F.rich(), {hash:'#/guide/3'});
  const before = await stored(page);
  const m = await page.evaluate(() => ({set:VzipLevels.POINTS.set, cap:VzipLevels.POINTS.dayCap, cal:VzipLevels.RULES.calibrationTimes, lv2:VzipLevels.levelStart(2), skills:VzipLevels.SKILLS.length}));
  const cards = page.locator('[data-guide-card]');
  await expect(cards).toHaveCount(5);
  await expect(cards.nth(0)).toContainText('세트 끝까지 ' + m.set + '점');
  await expect(cards.nth(0)).toContainText('하루 최대 ' + m.cap + '점');
  await expect(cards.nth(1)).toContainText('Lv2는 ' + m.lv2 + '점');
  await expect(cards.nth(3)).toContainText('처음 ' + m.cal + '번');
  await expect(page.locator('#top h1')).toHaveText('큰 단계와 기본기 ' + m.skills + '가지');
  // Next card moves the row.
  await page.locator('[data-guide-step="1"]').click();
  await expect.poll(() => page.locator('[data-guide-cards]').evaluate(el => el.scrollLeft)).toBeGreaterThan(100);
  // 1장: the ⓘ sheet lines and the person's own card.
  await page.goto('/#/guide/1');
  const into = await page.evaluate(() => VzipMetricHelp.HELP.into.read[0]);
  await expect(page.locator('[data-guide-card="2"]')).toContainText(into);
  await expect(page.locator('[data-guide-mine]')).toContainText('내 최근 숫자');
  for (let n = 1; n <= 9; n++) { await page.goto('/#/guide/' + n); await expect(page.locator('[data-guide-try]')).toBeVisible(); }
  expect(await stored(page)).toBe(before);
  expect(await row(page)).toBeNull();
});

test('직접 해 보기: the spotlight lights the real button; only the real action completes the chapter; kept after reload', async ({page}) => {
  await F.boot(page, F.rich(), {hash:'#/home'});
  // The action WITHOUT the chapter opened first does not count.
  await page.locator('.vz-student-home [data-home-level]').click();
  await expect(page).toHaveURL(/#\/levels/);
  await page.waitForTimeout(1200);
  expect(await row(page)).toBeNull();
  // Opening chapter 3 and going somewhere else does not count either.
  await page.goto('/#/guide/3');
  await expect(page.locator('[data-guide-state="3"]')).toContainText('아직 안 함');
  await page.goto('/#/vocal-growth');
  await page.waitForTimeout(1200);
  expect(await row(page)).toBeNull();
  // 직접 해 보기 → 오늘, the Lv chip lit, one line; tapping the lit chip opens 단계 and completes chapter 3.
  await page.goto('/#/guide/3');
  await page.locator('[data-guide-try-go]').click();
  await expect(page).toHaveURL(/#\/home/);
  const bubble = page.locator('[data-spot-bubble]');
  await expect(bubble).toBeVisible();
  await expect(bubble).toContainText('Lv 칩을 눌러');
  await expect(page.locator('[data-spot-ring]')).toBeVisible();
  const chip = await page.locator('.vz-student-home [data-home-level]').boundingBox(), ring = await page.locator('[data-spot-ring]').boundingBox();
  expect(Math.abs(ring.x - (chip.x - 6))).toBeLessThan(2);
  expect(Math.abs(ring.y - (chip.y - 6))).toBeLessThan(2);
  await page.locator('.vz-student-home [data-home-level]').click();
  await expect(page).toHaveURL(/#\/levels/);
  await expect.poll(() => row(page).then(r => Object.keys(r?.done || {}))).toEqual(['3']);
  await expect(page.locator('.toast')).toContainText('3장을 끝냈어요');
  const r = await row(page);
  expect(r).toMatchObject({id:'tutorial', kind:'tutorial'});
  expect(Date.parse(r.done[3])).toBeGreaterThan(0);
  // Chapter 6: open, then a real 컨디션 face on 오늘.
  await page.goto('/#/guide/6');
  await page.locator('[data-guide-try-go]').click();
  await expect(page.locator('[data-spot-bubble]')).toContainText('얼굴 하나를');
  await page.locator('.vz-student-home [data-face="4"]').click();
  await expect.poll(() => row(page).then(x => Object.keys(x?.done || {}).sort())).toEqual(['3', '6']);
  // Kept: after a reload the 목차 and 설정 read it back.
  await page.reload();
  await page.goto('/#/guide');
  await expect(page.locator('[data-guide-progress]')).toContainText('2 / 9장 끝냄');
  await expect(page.locator('[data-guide-open="3"] .vt-num.is-done')).toHaveCount(1);
  await page.goto('/#/guide/3');
  await expect(page.locator('[data-guide-state="3"]')).toContainText('끝냄');
  await page.goto('/#/settings');
  await expect(page.locator('[data-guide-settings]')).toContainText('9장 중 2장 끝냄');
  expect(page.__errors).toEqual([]);
});

test('직접 해 보기 for 5장 opens the latest lesson with “+ 한 줄 디렉션” lit', async ({page}) => {
  await F.boot(page, F.rich(), {hash:'#/guide/5'});
  await page.locator('[data-guide-try-go]').click();
  await expect(page).toHaveURL(/#\/lesson\/L4/);
  await expect(page.locator('[data-spot-bubble]')).toContainText('한 줄 디렉션');
  // The light is on the button itself (the lesson screen's own add button since the two lesson screens became one).
  await expect(page.locator('[data-spot-ring]')).toBeVisible();
  const lit = await page.evaluate(() => { const r = document.querySelector('[data-spot-ring]').getBoundingClientRect(), b = document.querySelector('[data-ld-add]').getBoundingClientRect(); return Math.abs(r.left - (b.left - 6)) < 2 && Math.abs(r.top - (b.top - 6)) < 2; });
  expect(lit).toBe(true);
  await page.locator('[data-spot-close]').click();
  await expect(page.locator('[data-spotlight]')).toHaveCount(0);
  // Leaving the lit screen takes the line away with it.
  await page.evaluate(() => { location.hash = '#/guide/5'; });
  await page.locator('[data-guide-try-go]').click();
  await expect(page.locator('[data-spot-bubble]')).toBeVisible();
  await page.evaluate(() => { location.hash = '#/guide'; });
  await expect(page.locator('[data-spotlight]')).toHaveCount(0);
  expect(await row(page)).toBeNull();
});
