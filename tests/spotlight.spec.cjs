// 길잡이 스포트라이트 (app/spotlight.js): the lit rectangle is the target's own rectangle and follows scroll and resize,
// the bubble stays on screen from 320 to 430 px, ✕ / the dim / Escape close it once, a selector is found inside a
// shadow root and when it appears late, the lit thing stays tappable, and nothing is written anywhere.
const {test, expect} = require('@playwright/test');
const path = require('path');
const SRC = path.join(__dirname, '..', 'app', 'spotlight.js');

async function page0(page, width = 390) {
  await page.setViewportSize({width, height:700});
  await page.goto('/manifest.webmanifest');
  await page.setContent('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;font:16px system-ui">' +
    '<div style="height:400px"></div><button id="t" style="margin-left:20px;width:120px;height:40px">악보</button>' +
    '<div id="scroller" style="height:120px;overflow:auto"><div style="height:600px"><button id="inner" style="margin-top:300px">안쪽</button></div></div>' +
    '<div style="height:1400px"></div><button id="edge-left" style="position:fixed;left:0;top:10px;width:30px;height:30px">L</button>' +
    '<button id="edge-right" style="position:fixed;right:0;bottom:10px;width:30px;height:30px">R</button><div id="host"></div></body></html>');
  await page.addScriptTag({path:SRC});
}
const rects = page => page.evaluate(() => {
  const r = e => { const b = e.getBoundingClientRect(); return {top:b.top, left:b.left, right:b.right, bottom:b.bottom, width:b.width, height:b.height}; };
  const ring = document.querySelector('[data-spot-ring]'), bubble = document.querySelector('[data-spot-bubble]'), t = window.__spotTarget || document.getElementById('t');
  return {ring:ring && !ring.hidden ? r(ring) : null, bubble:r(bubble), target:r(t), W:innerWidth, H:innerHeight};
});

test('lights the target rectangle, follows scroll and resize, closes once on ✕', async ({page}) => {
  await page0(page);
  await page.evaluate(() => { window.__closed = 0; window.__spot = VZ.spotlight.show({target:'#t', text:'여기를 눌러 악보를 올려요', onClose:() => window.__closed++}); });
  let x = await rects(page);
  expect(x.ring).not.toBeNull();
  // The hole is the target plus a 6 px margin, measured by JS from getBoundingClientRect.
  expect(Math.abs(x.ring.left - (x.target.left - 6))).toBeLessThan(1.5);
  expect(Math.abs(x.ring.top - (x.target.top - 6))).toBeLessThan(1.5);
  expect(Math.abs(x.ring.width - (x.target.width + 12))).toBeLessThan(1.5);
  await page.evaluate(() => window.scrollBy(0, 150)); // (not mouse.wheel: mobile WebKit has none)
  await page.waitForTimeout(150);
  x = await rects(page);
  expect(Math.abs(x.ring.top - (x.target.top - 6))).toBeLessThan(1.5);
  await page.setViewportSize({width:320, height:600});
  await page.waitForTimeout(150);
  x = await rects(page);
  expect(Math.abs(x.ring.left - (x.target.left - 6))).toBeLessThan(1.5);
  expect(x.bubble.left).toBeGreaterThanOrEqual(12); expect(x.bubble.right).toBeLessThanOrEqual(x.W - 12);
  await page.locator('[data-spot-close]').click();
  await expect(page.locator('[data-spotlight]')).toHaveCount(0);
  await page.evaluate(() => window.__spot.close());
  expect(await page.evaluate(() => window.__closed)).toBe(1);
});

for (const width of [320, 390, 430]) test('the bubble stays on screen at ' + width + ' px (top, bottom, left and right edges)', async ({page}) => {
  await page0(page, width);
  for (const id of ['edge-left', 'edge-right', 't']) {
    await page.evaluate(id => { window.__spotTarget = document.getElementById(id); VZ.spotlight.show({target:'#' + id, text:'한 줄 안내가 조금 길어도 화면 밖으로 나가지 않아요. 한 번 더 길게 써 봐요.'}); }, id);
    const x = await rects(page);
    expect(x.bubble.left).toBeGreaterThanOrEqual(12);
    expect(x.bubble.right).toBeLessThanOrEqual(x.W - 12 + .5);
    expect(x.bubble.top).toBeGreaterThanOrEqual(12);
    expect(x.bubble.bottom).toBeLessThanOrEqual(x.H - 12 + .5);
    // The bubble never covers the lit thing.
    expect(x.bubble.bottom <= x.ring.top + .5 || x.bubble.top >= x.ring.bottom - .5).toBe(true);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('a tap on the dim or Escape closes it; the lit thing stays tappable and the tap closes it', async ({page}) => {
  await page0(page);
  await page.evaluate(() => { window.__n = 0; VZ.spotlight.show({target:'#t', text:'안내', onClose:() => window.__n++}); });
  await page.mouse.click(5, 5);
  await expect(page.locator('[data-spotlight]')).toHaveCount(0);
  await page.evaluate(() => VZ.spotlight.show({target:'#t', text:'안내', onClose:() => window.__n++}));
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-spotlight]')).toHaveCount(0);
  await page.evaluate(() => { window.__tapped = 0; document.getElementById('t').onclick = () => window.__tapped++; VZ.spotlight.show({target:'#t', text:'안내', onClose:() => window.__n++}); });
  await page.locator('#t').click();
  await expect(page.locator('[data-spotlight]')).toHaveCount(0);
  expect(await page.evaluate(() => [window.__tapped, window.__n])).toEqual([1, 3]);
});

test('finds a selector inside a shadow root, also when it appears late; inner scrollers are followed', async ({page}) => {
  await page0(page);
  await page.evaluate(() => {
    const host = document.getElementById('host'), shadow = host.attachShadow({mode:'open'});
    window.__host = host;
    VZ.spotlight.show({target:'[data-late]', root:host, text:'오늘의 연습'});
    setTimeout(() => { shadow.innerHTML = '<button data-late style="width:100px;height:30px">늦게</button>'; window.__spotTarget = shadow.querySelector('[data-late]'); }, 400);
  });
  await expect(page.locator('[data-spotlight]')).toHaveAttribute('data-found', 'true');
  let x = await rects(page);
  expect(Math.abs(x.ring.top - (x.target.top - 6))).toBeLessThan(1.5);
  await page.evaluate(() => { window.__spotTarget = document.getElementById('inner'); VZ.spotlight.show({target:'#inner', text:'안쪽'}); });
  await page.evaluate(() => { document.getElementById('scroller').scrollTop += 40; });
  await page.waitForTimeout(150);
  x = await rects(page);
  expect(Math.abs(x.ring.top - (x.target.top - 6))).toBeLessThan(1.5);
  // Never found: the line is shown alone in the middle, and it still closes.
  await page.evaluate(() => VZ.spotlight.show({target:'#nothing', text:'없음'}));
  await expect(page.locator('[data-spot-ring]')).toBeHidden();
  await page.locator('[data-spot-close]').click();
  await expect(page.locator('[data-spotlight]')).toHaveCount(0);
});

test('writes nothing: no storage, no IndexedDB, no request', async ({page}) => {
  await page0(page);
  const requests = [];
  page.on('request', r => requests.push(r.url()));
  await page.evaluate(() => {
    window.__writes = [];
    // On the prototype: WebKit keeps a function assigned to localStorage.setItem as a stored item, so the length was 1.
    const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { window.__writes.push(k); return set.call(this, k, v); };
    const open = indexedDB.open.bind(indexedDB); indexedDB.open = (...a) => { window.__writes.push('idb:' + a[0]); return open(...a); };
  });
  await page.evaluate(() => VZ.spotlight.show({target:'#t', text:'안내'}));
  await page.evaluate(() => window.scrollBy(0, 100));
  await page.locator('[data-spot-close]').click();
  expect(await page.evaluate(() => [window.__writes, localStorage.length, sessionStorage.length])).toEqual([[], 0, 0]);
  expect(requests).toEqual([]);
});
