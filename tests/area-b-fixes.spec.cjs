// 내 곡 · 악보 · 녹음 화면 전수 점검 (2026-12-11)에서 고친 동작: 어두운 곡 고르기 목록이 읽히는지, 곡 화면의 디렉션
// 수가 한 가지인지, 없는 공연 주소, 전체 녹음 필터의 파일 형식, 긴 작품 이름, 악보 줄의 설명 줄, 악보 뷰어의 버튼.
// Fake data only (tests/helpers/issues-fixture.cjs, score-pdf-fixture.cjs); no live account, media or network.
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test, {approvedHome:true});
const {rich, boot, at} = require('./helpers/issues-fixture.cjs');
const SP = require('./helpers/score-pdf-fixture.cjs');

const LONG = {id:'s3', title:'아주 아주 긴 제목의 노래 — 끝없이 이어지는 밤의 세레나데 (리프라이즈)', show:'아주 긴 작품 이름이 여기에 들어가는 뮤지컬 오리지널 캐스트 레코딩'};
const data = () => { const d = rich();
  d.assignments.push({id:'t1', lessonId:'L4', lessonIds:['L4'], title:'후렴 숨 위치 표시하기', status:'active', songId:'s1', created:at('2026-11-28'), updatedAt:at('2026-11-28')});
  d.scoreAnnotations.push({id:'point:x1', kind:'score-point', songId:'s1', measures:{from:20, to:21}, text:'20마디 모음 길게', lessonId:'L4', created:at('2026-11-28') + 7, updated:at('2026-11-28') + 7});
  d.songs.push(LONG);
  return d; };
const go = async (page, hash) => { await page.evaluate(h => { location.hash = h; }, hash); await expect.poll(() => page.evaluate(() => location.hash)).toBe(hash); };
test.afterEach(async ({page}) => { expect(page.__errors || []).toEqual([]); });

test('곡 화면: one 디렉션 card whose number is the number of rows the 디렉션 list has for the song; 활동 기록 says the same', async ({page}) => {
  await boot(page, data(), {hash:'#/song/s1'});
  const card = page.locator('[data-pts-card]');
  await expect(card).toHaveCount(1);
  await expect(page.locator('[data-song-issues] [data-iss-song]')).toHaveCount(0); // not a second card beside it
  const n = await page.evaluate(() => window.VzipLessonProfile.directionRows(VZ.db, {IM:window.VzipIssueModel, today:'2026-12-05', dayOf:VZ.dayOf})
    .filter(r => r.kind === 'issue' ? (r.songIds || []).includes('s1') : r.songId === 's1').length);
  expect(n).toBe(3); // 같은 디렉션 묶음 하나 + 할 일 디렉션 하나 + 마디에 적은 디렉션 하나
  await expect(card.locator('[data-pts-card-count]')).toHaveText('이 곡 디렉션 3개');
  await expect(card.locator('[data-pts-all]')).toHaveAttribute('href', '#/homework');
  await expect(card.locator('[data-pts-card-groups] [data-iss-song-row], [data-pts-card-row]')).toHaveCount(3);
  await expect(card).not.toContainText(/체크|숙제|과제|지적/);
  // Nothing in the card runs off a narrow phone, and each button is a full tap target.
  const view = page.viewportSize();
  for (const width of [320, 390]) {
    await page.setViewportSize({width, height:view.height});
    expect(await card.evaluate(el => [...el.querySelectorAll('a, button, strong, small')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < -1); }).length), width + 'px').toBe(0);
    expect(await card.locator('.vz-pts-card-actions button, [data-pts-all]').evaluateAll(els => els.filter(e => e.getBoundingClientRect().height < 43.5).length), width + 'px').toBe(0);
  }
  await page.setViewportSize(view);
  await page.getByRole('tab', {name:'활동 기록', exact:true}).click();
  await expect(page.locator('[data-song-direction-count]')).toHaveText('3');
  await expect(page.locator('[data-song-directions]')).toHaveAttribute('href', '#/homework');
  await expect(page.locator('[data-song-lesson-count]')).toHaveText('4 · 예정 1');
  // A song with none: the card still offers 디렉션 추가, and the number is 0 in both places.
  await go(page, '#/song/s3');
  await expect(page.locator('[data-pts-card] [data-pts-add]')).toBeVisible();
  await expect(page.locator('[data-pts-card-count]')).toHaveText('이 곡 디렉션');
  await page.getByRole('tab', {name:'활동 기록', exact:true}).click();
  await expect(page.locator('[data-song-direction-count]')).toHaveText('0');
});

test('곡 화면: a long 작품 name ends before the 곡 분석 pill, and no text runs off the card', async ({page}) => {
  await boot(page, data(), {hash:'#/song/s3'});
  const sub = page.locator('[data-song-show]'), pill = page.locator('[data-song-hero-growth]');
  await expect(sub).toBeVisible(); await expect(pill).toBeVisible();
  const [textRight, pillLeft] = await page.evaluate(() => { const s = document.querySelector('[data-song-show]'), r = s.getBoundingClientRect();
    return [r.right - parseFloat(getComputedStyle(s).paddingRight), document.querySelector('[data-song-hero-growth]').getBoundingClientRect().left]; });
  expect(textRight).toBeLessThanOrEqual(pillLeft);
});

test('어두운 곡 고르기 목록: the names are light on dark and stay inside the list', async ({page}) => {
  await boot(page, data(), {hash:'#/record'});
  await page.locator('[data-pick-song]').click();
  await page.locator('.sheet-page .pick-btn').first().click();
  const menu = page.locator('.sheet-menu');
  await expect(menu.locator('.pick-row').first()).toBeVisible();
  const rows = await menu.locator('.pick-row').evaluateAll(els => { const box = els[0].closest('.sheet-menu').getBoundingClientRect();
    const lum = c => { const [r, g, b] = c.match(/[\d.]+/g).map(Number); return (r * 299 + g * 587 + b * 114) / 1000; };
    return els.map(e => { const t = e.querySelector('.item-title'), r = e.getBoundingClientRect(), tr = t.getBoundingClientRect();
      return {light:lum(getComputedStyle(t).color) > 200, inside:r.left >= box.left - 1 && r.right <= box.right + 1 && tr.right <= box.right + 1}; }); });
  expect(rows.length).toBeGreaterThan(2);
  expect(rows.every(r => r.light && r.inside)).toBe(true);
});

test('없는 공연 주소: says so and leads back to 나의 공연', async ({page}) => {
  await boot(page, data(), {hash:'#/show/nope'});
  await expect(page.locator('#view')).toContainText('공연을 찾을 수 없어요');
  const back = page.locator('[data-show-missing-back]');
  await expect(back).toHaveAttribute('href', '#/performances');
  await back.click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/performances');
});

test('전체 녹음 필터: 파일 형식 is offered only when a stored recording is a video file', async ({page}) => {
  await boot(page, data(), {hash:'#/home'});
  const add = (id, type) => page.evaluate(async ([id, type]) => { await window.vzipStorePracticeMedia({id, name:'가짜 ' + id, type, source:'import', created:Date.now(), durationSeconds:5, blob:new Blob(['fixture'], {type})}); VZ.media.invalidate(); }, [id, type]);
  await add('a1', 'audio/wav');
  await go(page, '#/library');
  await expect(page.locator('[data-media]')).toHaveCount(1);
  await page.locator('[data-library-filter]').click();
  await expect(page.locator('[data-filter-song]')).toBeVisible();
  await expect(page.locator('[data-filter-kind]')).toHaveCount(0);
  await page.locator('[data-filter-reset]').click();
  await go(page, '#/home');
  await add('v1', 'video/mp4'); // an old row from before recordings were sound only: still found
  await go(page, '#/library');
  await expect(page.locator('[data-media]')).toHaveCount(2);
  await page.locator('[data-library-filter]').click();
  await page.locator('[data-filter-kind]').click();
  await page.locator('[data-choice=video]').click();
  await expect(page.locator('[data-media]')).toHaveCount(1);
  await expect(page.locator('[data-media="v1"]')).toBeVisible();
});

test('악보: the row detail line is not cut, a clean page says there is nothing to erase, 전체화면 has its own 종료 button, and every tool is on the screen', async ({page}) => {
  test.setTimeout(120000);
  await SP.setup(page, {});
  await page.goto('/#/song/s1');
  await page.getByRole('tab', {name:'악보', exact:true}).click();
  const meta = page.locator('.score-row [data-score-open] .item-sub').first();
  await expect(meta).toBeVisible();
  expect(await meta.evaluate(e => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  await page.getByRole('button', {name:'연습 악보 열기', exact:true}).click();
  const dialog = page.getByRole('dialog', {name:'악보 개인 필기'});
  await expect(dialog.locator('[data-ink-box]')).toBeVisible({timeout:20000});
  // Every control is a full tap target and on the screen; a tool row that scrolls sideways (no scrollbar) says so with a
  // fade on its right edge whenever something is waiting there (data-ink-cut), and loses it at the end.
  const outside = () => dialog.locator('button:visible, select:visible').evaluateAll(els => els.filter(e => !e.closest('[data-ink-stage]')).map(e => { const r = e.getBoundingClientRect(); return {r, row:!!e.closest('.score-ink-tools, [data-ink-row-left]'), name:(e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 20)}; })
    .filter(x => x.r.width && ((!x.row && (x.r.left < -1 || x.r.right > innerWidth + 1)) || x.r.width < 39.5 || x.r.height < 43.5)).map(x => x.name + ' ' + Math.round(x.r.width) + 'x' + Math.round(x.r.height) + '@' + Math.round(x.r.left)));
  const cut = () => dialog.locator('.score-ink-tools, [data-ink-row-left]').evaluateAll(rows => rows.filter(r => r.getClientRects().length).every(r => r.hasAttribute('data-ink-cut') === (r.scrollWidth - r.clientWidth - r.scrollLeft > 4)));
  await expect.poll(cut).toBe(true);
  await page.setViewportSize({width:320, height:844});
  await expect.poll(cut).toBe(true);
  const tools = dialog.locator('.score-ink-tools');
  await expect(tools).toHaveAttribute('data-ink-cut', ''); // at 320px some tools wait on the right
  await tools.evaluate(r => { r.scrollLeft = r.scrollWidth; });
  await expect(tools).not.toHaveAttribute('data-ink-cut', '');
  expect(await outside()).toEqual([]);
  await page.setViewportSize({width:390, height:844});
  expect(await outside()).toEqual([]);
  // The tap does nothing while the page is still being drawn after the resize, so it is tried again until it answers.
  await expect(async () => {
    const clear = dialog.locator('[data-ink-clear]');
    if (!await clear.isVisible()) await dialog.locator('[data-ink-more]').click();
    await clear.click();
    await expect(page.locator('.toast').last()).toHaveText('이 페이지에는 지울 필기가 없어요.', {timeout:1500});
  }).toPass({timeout:15000});
  const exit = dialog.locator('[data-ink-full-exit]');
  await expect(exit).toBeHidden();
  await dialog.locator('[data-ink-more]').click(); // on a phone 전체화면 is in ⋯
  await dialog.locator('[data-ink-fullscreen]').click();
  await expect(exit).toBeVisible();
  expect(await outside()).toEqual([]);
  await exit.click();
  await expect(exit).toBeHidden();
});
