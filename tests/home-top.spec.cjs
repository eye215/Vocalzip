// 오늘 위쪽 A안 (2026-12-05): the header (date · bell · gear), the summary card (a 64px ring of today's %, 오늘 n분 / 목표,
// one line with what is left and this week's time, this week's days Monday first) and the 단계 block (Lv chip, 오늘 기본기,
// the eight 기본기 as a 4×2 grid of small bars). Everything from 오늘의 연습 down is checked against main by a fingerprint.
// Fake data and a fixed clock only (tests/helpers/levels-fixture.cjs): no live account, media or network.
const {test, expect} = require('@playwright/test');
const crypto = require('crypto');
require('./legacy-session-mode.cjs')(test, {approvedHome:true});
const {TODAY, day, setRow, seed, rich, boot} = require('./helpers/levels-fixture.cjs');

test.afterEach(async ({page}) => expect(page.__errors || []).toEqual([]));
const db = page => page.evaluate(() => JSON.parse(JSON.stringify(VZ.db)));
const home = page => page.locator('.vz-student-home');

/** The rest of the home as it is drawn: 오늘의 연습 (main) and everything after it, as HTML and the look of each element. */
async function below(page) {
  return home(page).evaluate(host => {
    const root = host.shadowRoot.querySelector('#vocalzip-refined-preview'), main = root.querySelector('main'), parts = [main];
    for (let node = main; node && node !== root; node = node.parentElement) for (let e = node.nextElementSibling; e; e = e.nextElementSibling) parts.push(e);
    // Moving parts (the mic wave, the sparkles) are read at rest.
    // Blocks added later on purpose are left out (hidden while measuring, cut from the HTML): the 다이어리 빠른 실행
    // ([data-home-quick], app/journal.js) and the 레슨 지적 rows ([data-home-issues], app/issues.js).
    // + 다음 레슨 한 줄 (app/lesson-tab.js, 2026-12-06) + 보이스 체크 한 줄 in 오늘의 연습 once today's check is saved
    // ([data-vc-again], design-system/practice-card-html.js, 2026-12-19; these records have a check today).
    const ADDED = '[data-home-quick],[data-home-issues],[data-lesson-row],[data-vc-again]';
    const still = document.createElement('style'); still.textContent = '*,*::before,*::after{animation:none!important;transition:none!important}' + ADDED + '{display:none!important}'; host.shadowRoot.append(still);
    const html = e => { const c = e.cloneNode(true); c.querySelectorAll(ADDED).forEach(x => x.remove()); return c.matches?.(ADDED) ? '' : c.outerHTML; };
    const shown = e => !e.closest(ADDED);
    const props = ['display', 'position', 'font-size', 'font-weight', 'line-height', 'color', 'background-color', 'background-image', 'margin', 'padding', 'border', 'border-radius', 'box-shadow', 'gap', 'opacity', 'visibility'];
    const look = e => [e.tagName, e.getAttribute('class') || '', ...props.map(p => getComputedStyle(e).getPropertyValue(p)),
      Math.round(e.getBoundingClientRect().width), Math.round(e.getBoundingClientRect().height)].join('|');
    const out = parts.filter(shown).map(e => html(e) + '\n' + [e, ...e.querySelectorAll('*')].filter(shown).map(look).join('\n')).join('\n----\n');
    still.remove(); return out;
  });
}
/** Rows for the fingerprint: a mid-week account with goals, a lesson, homework, songs and 기본기 records. */
function belowSeed() {
  const value = rich();
  value.lessons = [{id:'l1', date:day(24), startTime:'18:30', status:'scheduled', teacher:'김선생', place:'연습실'}];
  value.assignments = [{id:'a1', lessonId:'l1', title:'호흡을 길게 유지하기', status:'active', startDate:day(16), dueDate:day(24)}];
  value.dailyGoals = [{id:'g1', date:TODAY, title:'호흡을 길게 유지하기', source:'homework', sourceId:'a1', completed:false, order:0},
    {id:'g2', date:TODAY, title:'후렴 가사 읽기', source:'personal', completed:true, order:1}];
  return value;
}
/** fingerprints of main (design-system/student-home-*.js before the A안 top), per project, for belowSeed() on TODAY. */
// 2026-12-06 (레슨 탭): the only difference from before is 다가오는 일 without its lesson date card — the next lesson is
// the one compact row above (app/lesson-tab.js, left out as ADDED). Was mobile 6caf30d9…, desktop a85950d5….
// A fingerprint holds for one browser build (computed styles and rounded sizes differ by build), so each project lists
// two: the build the pins were made on (Chrome for Testing 158) and the one the ui workflow runs
// (mcr.microsoft.com/playwright:v1.56.1). 2026-12-10: the second ones are what that workflow drew, the same on four runs
// from 12-09 to 12-10, while the first build drew the pin commit (7f11db4d) and this branch the same.
// 2026-12-11 (전체 화면 정리): the card says 오늘의 목표 / + 목표 (was 필수 미션 / + 미션), its goal boxes stand 12px apart
// (were 4px, with tap areas over each other) and the bell is named 확인할 것. The first pin of each project is this branch
// on Chrome for Testing 158 (was mobile e25f1daa…, desktop 57ee2940…); the second (the ui workflow's build) is still the
// old drawing and must be pinned again from that workflow's own run.
const MAIN_BELOW = {
  'chromium-mobile': ['513b0e773ec47d235a4db9ce52938d971c2e238201351df25aee416807129247', 'ca6dd24868a10c728ab26a5173eb14d4450db1fede8897e4901adaaf10d54eb2'],
  'chromium-desktop': ['df897d8bc6aa1a4fbb97b844034dedd7c05d3cf225385a2f0e9188d6a6b16ac6', '04a47035a4ccd5b2b4b7fd8077cd537608c145b75d3b9dc4f312697764c0cf6c'],
  'webkit-mobile': ['03dc8751713eeb197f12b1cd654c442820490e7cf563a8b70ebaff269f86ece4']
};
test('everything from 오늘의 연습 down is the same as on main for the same records', async ({page}, info) => {
  await boot(page, belowSeed());
  await expect(home(page)).toBeVisible();
  // Settle: the recordings list, the bell and the picks arrive after the first draw. Phones: at 320, 390 and 430 px.
  const settled = async () => { let last = '', now = await below(page); for (let i = 0; i < 20 && now !== last; i++) { await page.waitForTimeout(250); last = now; now = await below(page); } return now; };
  let now = '';
  for (const width of info.project.name === 'chromium-mobile' ? [320, 390, 430] : [1280]) {
    await page.setViewportSize({width, height:width === 1280 ? 900 : 844});
    now += '\n==== ' + width + '\n' + await settled();
  }
  const hash = crypto.createHash('sha256').update(now).digest('hex');
  if (process.env.HOME_TOP_PRINT) console.log('BELOW', info.project.name, hash, now.length);
  const pins = MAIN_BELOW[info.project.name] || [];
  if (!pins.includes(hash)) require('fs').writeFileSync(info.outputPath('below.txt'), now);
  expect(pins).toContain(hash);
});

/* ---------- the A안 top itself ---------- */
const top = page => home(page).locator('.vz-hometop');
const ring = page => home(page).locator('[data-home-ring]');
const sumLine = page => home(page).locator('[data-home-sum]');
const say = page => home(page).locator('[data-home-say]');
const strip = page => home(page).locator('[data-home-week]');
const cells = page => home(page).locator('.vz-level-row [data-home-area]');
const settle = async page => { await expect(home(page)).toBeVisible(); await page.waitForTimeout(400); };
/** What the models say for this page (the same calls the home makes). */
const models = page => page.evaluate(() => {
  const M = window.VzipStudentHomeModel, today = VZ.today(), files = VZ.media.cached();
  const week = M.build(VZ.db, {today, defaultDailyTargetMinutes:VZ.dailyTargetMinutes(), timeEntries:VZ.timeEntries(files)}).week;
  return {top:M.top(VZ.todayPractice(), week), focus:VZ.levels.focus(), areas:VZ.levels.areas(), level:VZ.levels.home()};
});
async function noOverflow(page) {
  const r = await home(page).evaluate(host => {
    const s = host.shadowRoot, all = [...s.querySelectorAll('.vz-header,.vz-header *,.vz-hometop,.vz-hometop *')].filter(e => e.getClientRects().length);
    return {wide:Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth,
      out:all.filter(e => { const b = e.getBoundingClientRect(); return b.right > innerWidth + .5 || b.left < -.5; }).map(e => e.className || e.tagName).slice(0, 5),
      clipped:[...s.querySelectorAll('.vz-top-date,.vz-sum-today,.vz-top-say,.vz-area-name,.vz-area-said,.vz-lv-focus,.vz-chip-face')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent)};
  });
  expect(r).toEqual({wide:0, out:[], clipped:[]});
}

test('A안 top, new account: the date with the bell and the gear, 0% of today, empty days, Lv 1 and eight empty bars', async ({page}) => {
  await boot(page, seed()); await settle(page);
  const before = await db(page), m = await models(page);
  await expect(home(page).locator('.vz-header .vz-top-date')).toHaveText('11월 20일 금요일');
  await expect(home(page).locator('.vz-logo,.vz-brand')).toHaveCount(0);
  await expect(home(page).locator('.vz-header [data-home-bell]')).toBeVisible(); await expect(home(page).locator('.vz-header [aria-label="설정"]')).toBeVisible();
  await expect(ring(page).locator('.vz-ring-num b')).toHaveText('0%');
  await expect(ring(page)).toHaveAccessibleName('오늘 연습 0분, 오늘 목표 30분, 달성률 0%');
  expect(await ring(page).boundingBox()).toMatchObject({width:64, height:64});
  await expect(sumLine(page)).toHaveText('오늘 0분 / 목표 30분');
  await expect(say(page)).toHaveText('30분 더 하면 오늘 목표 · 이번 주 0분');
  await expect(strip(page).locator('.vz-week-dots small')).toHaveText(['월', '화', '수', '목', '금', '토', '일']);
  await expect(strip(page).locator('[data-practiced=true]')).toHaveCount(0);
  await expect(strip(page).locator('[data-today=true]')).toHaveAttribute('data-date', TODAY);
  await expect(home(page).locator('[data-home-level]')).toHaveText('Lv 1 · 첫 소리');
  await expect(home(page).locator('[data-home-focus]')).toHaveText('오늘 기본기: ' + m.focus.title);
  await expect(cells(page)).toHaveCount(8);
  await expect(cells(page).locator('.vz-area-name')).toHaveText(['호흡', '음정', '지속음', '소리 길', '음역', '고음', '비브라토', '리듬']);
  for (const c of await cells(page).all()) await expect(c).toHaveAttribute('data-fill', '0');
  await expect(cells(page).and(page.locator('[data-focus=true]'))).toHaveAttribute('data-home-area', m.focus.area);
  // The bell and the gear keep their own actions: the 확인할 것 sheet and 설정.
  await home(page).locator('[data-home-bell]').click();
  await expect(page.locator('[data-attention-empty]')).toHaveText('확인할 게 없어요');
  await page.keyboard.press('Escape'); await expect(page.locator('[data-attention-empty]')).toHaveCount(0);
  await home(page).locator('[aria-label="설정"]').click(); await expect(page).toHaveURL(/#\/settings$/);
  expect(await db(page)).toEqual(before);
});

test('A안 top, mid-week: the numbers are the models\', 기준 맞추는 중 says n/3, every part opens its place', async ({page}) => {
  const value = rich(); value.practicePlans.push({id:'day:' + TODAY, period:'day', date:TODAY, targetMinutes:60});
  await boot(page, value); await settle(page);
  const before = await db(page), m = await models(page);
  expect(m.top.met).toBe(false);
  await expect(ring(page).locator('.vz-ring-num b')).toHaveText(m.top.percent + '%');
  await expect(sumLine(page)).toHaveText(m.top.today);
  await expect(say(page)).toHaveText(m.top.say);
  expect(m.top.say).toMatch(/^\d+분 더 하면 오늘 목표 · 이번 주 /);
  await expect(strip(page).locator('.vz-week-dots>span')).toHaveCount(7);
  expect(await strip(page).locator('.vz-week-dots>span').evaluateAll(l => l.map(e => e.dataset.practiced === 'true'))).toEqual(m.top.days.map(d => d.practiced));
  // Monday to Friday each hold a finished set (1 minute or more).
  expect(m.top.days.map(d => d.practiced)).toEqual([true, true, true, true, true, false, false]);
  // 단계: the chip as 단계 says it, 음정 1단계, 지속음 기준 맞추는 중 2/3.
  await expect(home(page).locator('[data-home-level]')).toHaveText('Lv ' + m.level.level + ' · ' + m.level.name);
  await expect(home(page).locator('[data-home-level]')).toHaveAccessibleName(m.level.label);
  const pitch = cells(page).and(page.locator('[data-home-area=pitch]')), sustain = cells(page).and(page.locator('[data-home-area=sustain]'));
  await expect(pitch).toHaveAttribute('data-state', 'earned'); await expect(pitch.locator('.vz-area-said')).toHaveText('1단계');
  await expect(sustain).toHaveAttribute('data-state', 'calibrating'); await expect(sustain.locator('.vz-area-said')).toHaveText('기준 2/3');
  await expect(sustain).toHaveAttribute('data-fill', '67');
  await expect(sustain).toHaveAccessibleName(/^지속음, 기준 맞추는 중, 3번 중 2번 쟀어요, 자세히 보기/);
  const s = m.areas.find(a => a.id === 'sustain'); expect([s.state, s.times, s.timesNeed]).toEqual(['calibrating', 2, 3]);
  // The grid is 4 × 2.
  const rows = await cells(page).evaluateAll(l => l.map(e => Math.round(e.getBoundingClientRect().top)));
  expect(new Set(rows).size).toBe(2); expect(rows.filter(y => y === rows[0]).length).toBe(4);
  // Each part opens its place; reading and opening write nothing.
  await sustain.click(); await expect(page).toHaveURL(/#\/levels\/sustain$/); await expect(page.locator('[data-lv-area=sustain]')).toBeVisible();
  await page.evaluate(() => { location.hash = '#/home'; }); await settle(page);
  await home(page).locator('[data-home-level]').click(); await expect(page).toHaveURL(/#\/levels$/);
  await page.evaluate(() => { location.hash = '#/home'; }); await settle(page);
  await strip(page).click(); await expect(page.getByRole('dialog', {name:'이번 주 연습', exact:true})).toBeVisible();
  expect(await db(page)).toEqual(before);
});

test('A안 top, past 100%: 목표 달성, a full ring and the real percent', async ({page}) => {
  const value = rich(); value.practices.push({id:'more', date:TODAY, minutes:50, manualMinutes:50, practiceTimeSource:'manual', practiceMode:'song', songId:'s2', created:3});
  await boot(page, value); await settle(page);
  const m = await models(page);
  expect(m.top.percent).toBeGreaterThan(100);
  await expect(ring(page).locator('.vz-ring-num b')).toHaveText(m.top.percent + '%');
  await expect(ring(page)).toHaveAttribute('data-met', 'true');
  expect(await ring(page).locator('.vz-ring-bar').getAttribute('stroke-dashoffset')).toBe('0.00');
  await expect(say(page)).toHaveText(m.top.say); expect(m.top.say).toMatch(/^목표 달성 · 이번 주 /);
  await expect(say(page).locator('b')).toHaveText('목표 달성'); await expect(say(page).locator('b')).toHaveCSS('color', 'rgb(91, 31, 194)');
  // A practice saved while home is open: the card follows without drawing home again.
  await page.evaluate(() => VZ.change(d => { d.practices = d.practices.filter(p => p.id !== 'more' && p.date !== VZ.today()); }));
  await expect(ring(page).locator('.vz-ring-num b')).toHaveText('0%'); await expect(say(page)).toHaveText(/^30분 더 하면 오늘 목표 · 이번 주 /);
});

test('A안 top fits 320, 390 and 430 px and a desktop width without sideways scrolling', async ({page}, info) => {
  await boot(page, rich()); await settle(page);
  const widths = info.project.name === 'chromium-mobile' ? [320, 390, 430] : [1280, 820];
  for (const width of widths) {
    await page.setViewportSize({width, height:900}); await page.waitForTimeout(150);
    await noOverflow(page);
    for (const t of [...await cells(page).all(), home(page).locator('[data-home-level]'), strip(page), home(page).locator('[data-home-bell]'), home(page).locator('[aria-label="설정"]')]) {
      const b = await t.boundingBox(); expect(b.height).toBeGreaterThanOrEqual(43.9); expect(b.width).toBeGreaterThanOrEqual(44);
    }
    const box = await home(page).evaluate(h => { const r = h.shadowRoot, b = s => r.querySelector(s).getBoundingClientRect();
      return {sum:b('.vz-sum'), lv:b('.vz-level-row'), main:b('[data-home-today]'), side:b('.vz-col-side'), header:b('.vz-header')}; });
    expect(box.sum.top).toBeGreaterThanOrEqual(box.header.bottom - .5);
    if (width >= 768) {
      // Side by side on the two columns of 오늘의 연습 | 다가오는 일.
      expect(Math.abs(box.sum.top - box.lv.top)).toBeLessThan(1);
      expect(Math.abs(box.sum.left - box.main.left)).toBeLessThan(1.5); expect(Math.abs(box.lv.right - box.side.right)).toBeLessThan(1.5);
    } else {
      expect(box.lv.top).toBeGreaterThan(box.sum.bottom); expect(box.main.top).toBeGreaterThan(box.lv.bottom);
      expect(Math.abs(box.sum.left - box.main.left)).toBeLessThan(5);
    }
  }
});
