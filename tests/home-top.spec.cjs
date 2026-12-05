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
    const still = document.createElement('style'); still.textContent = '*,*::before,*::after{animation:none!important;transition:none!important}'; host.shadowRoot.append(still);
    const props = ['display', 'position', 'font-size', 'font-weight', 'line-height', 'color', 'background-color', 'background-image', 'margin', 'padding', 'border', 'border-radius', 'box-shadow', 'gap', 'opacity', 'visibility'];
    const look = e => [e.tagName, e.getAttribute('class') || '', ...props.map(p => getComputedStyle(e).getPropertyValue(p)),
      Math.round(e.getBoundingClientRect().width), Math.round(e.getBoundingClientRect().height)].join('|');
    const out = parts.map(e => e.outerHTML + '\n' + [e, ...e.querySelectorAll('*')].map(look).join('\n')).join('\n----\n');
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
const MAIN_BELOW = {
  'chromium-mobile': '6caf30d9d2f00a8178e7e4ce25cbf86e6a49ec45a1810608add35b5d4b1041e8',
  'chromium-desktop': 'a85950d5fc6753e3ba0f8a87a39e1a4187067034a318615db36997b1a52016ac'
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
  if (hash !== MAIN_BELOW[info.project.name]) require('fs').writeFileSync(info.outputPath('below.txt'), now);
  expect(hash).toBe(MAIN_BELOW[info.project.name]);
});
