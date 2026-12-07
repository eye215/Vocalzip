// TEMPORARY diagnosis (owner 2026-12-07: "오늘에서 내곡 안눌려" on iPhone). Invented fixture data only. Not for merge.
const {test} = require('@playwright/test');
const {rich, boot} = require('./helpers/issues-fixture.cjs');
require('./legacy-session-mode.cjs')(test, {approvedHome:true});
test.use({timezoneId:'Asia/Seoul'});
const probe = page => page.evaluate(() => {
  const host = document.querySelector('[data-approved-home-host] > *'), sr = host?.shadowRoot;
  const items = sr ? [...sr.querySelectorAll('.vz-nav-item')].map(a => { const r = a.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
    const d = document.elementFromPoint(x, y), s = sr.elementFromPoint(x, y);
    return {nav:a.dataset.nav, box:[r.x, r.y, r.width, r.height].map(Math.round), doc:d ? d.tagName + '.' + String(d.className).slice(0, 40) + (d.id ? '#' + d.id : '') : null, shadow:s ? s.tagName + '.' + String(s.className).slice(0, 40) : null, hit:s?.closest?.('.vz-nav-item') === a}; }) : null;
  return {hash:location.hash, h1:document.querySelector('#top h1')?.textContent || '', bodyRoute:document.body.dataset.vzRoute || '', vw:innerWidth, vh:innerHeight, items};
});
for (const n of ['songs', 'lesson-home', 'vocal-growth']) test('DIAG home dock tap ' + n, async ({page}, info) => {
  const logs = []; page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') logs.push(m.type() + ': ' + m.text().slice(0, 300)); });
  await boot(page, rich(), {hash:'#/home', time:'2026-12-07T06:30:00.000Z'});
  await page.waitForTimeout(1500);
  const before = await probe(page);
  const item = page.locator('[data-approved-home-host] > *').locator(`.vz-nav-item[data-nav="${n}"]`);
  let how = 'tap';
  try { if (info.project.use.hasTouch) await item.tap({timeout:4000}); else await item.click({timeout:4000}); } catch (e) { how = 'FAILED: ' + e.message.split('\n').slice(0, 3).join(' | '); }
  await page.waitForTimeout(1500);
  const after = await probe(page);
  console.log('DIAG ' + JSON.stringify({project:info.project.name, n, how, before, after, errors:page.__errors, logs}));
});
