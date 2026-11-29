// 성장 (app/growth-month.js, 성장 구조 정리 2026-11-29) for the browser specs: the period controls (주 · 월 · 전체, ‹ ›)
// sit behind the period pill in the header of 요약 · 지표 and are always shown on a period's report page
// (#/growth-report/<kind>/…) and on 곡마다 자세히 (#/growth-changes). The period's report, 한 것 and 곡마다 자세히 are
// their own pages now; these helpers reach them the way a person does (a tap) where there is a way to tap.
'use strict';
const {expect} = require('@playwright/test');
/** The period controls shown (the header pill opened on 요약 · 지표; already shown on the other pages). */
async function openPeriods(page) {
  const panel = page.locator('[data-gm-period-panel]');
  await expect(panel).toBeAttached();
  const pill = page.locator('[data-gm-period-open]');
  if (await pill.count() && await pill.getAttribute('aria-expanded') !== 'true') await pill.click();
  await expect(panel).toBeVisible();
}
/** 주 · 월 · 전체 through the pill. */
async function period(page, kind) { await openPeriods(page); await page.locator('[data-gm-period="' + kind + '"]').click(); }
/** ‹ (−1) or › (1) through the pill. */
async function move(page, dir) { await openPeriods(page); await page.locator('[data-gm-move="' + dir + '"]').click(); }
/** The period's report page, from 요약 (its 한마디's "n월 리포트 ›" link) — or already there. */
async function openReport(page) {
  if (await page.locator('[data-gm-page="report"]').count()) return;
  const link = page.locator('[data-gm-period-report]');
  await expect(link).toBeVisible();
  await link.click();
  await expect(page.locator('[data-gm-report]')).toBeAttached();
}
/** 곡마다 자세히 of the period on screen: from 지표 its own link; from 요약 the same address. */
async function openChanges(page) {
  if (await page.locator('[data-gm-page="changes"]').count()) return;
  const link = page.locator('[data-gm-to-changes]');
  if (await link.count()) await link.click();
  else await page.evaluate(() => { const q = location.hash.split('?')[1] || ''; location.hash = '#/growth-changes' + (/period=/.test(q) ? '?' + q : ''); });
  await expect(page.locator('[data-gm-section="changes"]')).toBeVisible();
}
/** The old folded rows of 나, where they are now: 'report' and 'done' → the period's report page; 'changes' →
 * 곡마다 자세히; 'next' → 요약's 다음 연습 card (always open). */
async function openFold(page, key) {
  if (key === 'report' || key === 'done') return openReport(page);
  if (key === 'changes') return openChanges(page);
  await expect(page.locator('[data-gm-section="' + key + '"]')).toBeVisible();
}
module.exports = {openPeriods, period, move, openFold, openReport, openChanges};
