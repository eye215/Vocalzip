// 체험 모드 isolation (app/demo-sandbox.js, app/demo-mode.js): the person's localStorage, IndexedDB and in-memory records
// are the same before and after, every tab of the demo was opened and saving was tried; no request left the site except
// the two public libraries the app itself loads; nothing went to Supabase, R2 or an upload; a reload in 체험 모드 opens
// the person's own app. All data here is invented (tests/helpers/issues-fixture.cjs + app/demo-data.js).
const {test, expect} = require('@playwright/test');
const F = require('./helpers/issues-fixture.cjs');

const stub = `window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:'ui-test-user',email:'test@example.invalid'}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{access_token:'t'}}})},
 storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:'/x.wav'},error:null}),upload:async()=>({error:null}),remove:async()=>({error:null})})},
 from:()=>{const c={};for(const m of ['select','eq','is','order','range','upsert','update','delete','maybeSingle','in','limit'])c[m]=()=>c;c.then=r=>r({data:[],error:null});return c}})};`;

/** Boot the person's app (top window only: the demo frame must get nothing from the test). */
async function boot(page, requests) {
  page.__errors = [];
  page.on('pageerror', e => page.__errors.push(e.message));
  page.on('request', r => requests.push({url:r.url(), method:r.method(), frame:r.frame() === page.mainFrame() ? 'main' : 'frame'}));
  await page.clock.install({time:new Date(F.NOW)});
  await page.addInitScript(([key, value]) => {
    if (window.top !== window) return;
    window.VZIP_DEVICE_SESSIONS_ENABLED = false;
    if (!sessionStorage.getItem('demo-seeded')) { localStorage.setItem(key, value); localStorage.setItem('vzip_test_marker', 'mine'); sessionStorage.setItem('demo-seeded', '1'); }
  }, [F.KEY, JSON.stringify(F.rich())]);
  await page.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:stub}));
  await page.route('**/r2-config.js*', r => r.fulfill({contentType:'application/javascript', body:"window.VZIP_R2_ENDPOINT='';"}));
  await page.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await page.route('**/*.supabase.co/**', r => r.abort());
  await page.goto('/#/guide');
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => !!window.VZ?.db && !!window.VZ.demo && !!window.VZ.tutorial)).toBe(true);
  // A fake recording in the person's IndexedDB, so its contents are checked too.
  await page.evaluate(() => new Promise((resolve, reject) => {
    const r = indexedDB.open('vocalzip_media_v1', 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('recordings')) r.result.createObjectStore('recordings', {keyPath:'id'}); };
    r.onsuccess = () => { const tx = r.result.transaction('recordings', 'readwrite'); tx.objectStore('recordings').put({id:'fake-rec-1', name:'가짜 녹음', created:1, songId:'s1'}); tx.oncomplete = () => { r.result.close(); resolve(); }; tx.onerror = () => reject(tx.error); };
    r.onerror = () => reject(r.error);
  }));
  await page.waitForTimeout(800);
}
/** Everything the person has on this device: all localStorage, every IndexedDB database/store/record, the records in memory. */
const snapshot = page => page.evaluate(async () => {
  const local = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); local[k] = localStorage.getItem(k); }
  const idb = {};
  for (const {name, version} of await indexedDB.databases()) {
    idb[name] = await new Promise(resolve => {
      const r = indexedDB.open(name, version);
      r.onsuccess = async () => {
        const db = r.result, out = {};
        for (const store of db.objectStoreNames) out[store] = await new Promise(res => { const q = db.transaction(store).objectStore(store).getAll(); q.onsuccess = () => res(JSON.stringify(q.result.map(v => v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x instanceof Blob ? 'blob:' + x.size : x])) : v))); q.onerror = () => res('error'); });
        db.close(); resolve(out);
      };
      r.onerror = () => resolve('error');
    });
  }
  return {local, idb, memory:JSON.stringify(window.VZ.db), demo:window.VZIP_DEMO === true};
});
const inFrame = (page, fn, arg) => page.evaluate(([src, arg]) => { const w = document.getElementById('vz-demo-frame').contentWindow; return w.eval('(' + src + ')')(arg); }, [fn.toString(), arg]);
async function frameGo(page, hash) {
  await inFrame(page, h => { location.hash = h; }, hash);
  await expect.poll(() => inFrame(page, () => document.body.dataset.vzRoute || ''), {timeout:8000}).toBe(hash.replace(/^#\//, '').split(/[/?]/)[0] || 'home');
  await page.waitForTimeout(350);
}

test('체험 모드 leaves the person’s data exactly as it was and sends nothing', async ({page}) => {
  test.setTimeout(120000);
  const requests = [];
  await boot(page, requests);
  const before = await snapshot(page);
  expect(before.demo).toBe(false);
  expect(Object.keys(before.idb)).toContain('vocalzip_media_v1');
  expect(before.idb.vocalzip_media_v1.recordings).toContain('fake-rec-1');
  const mark = requests.length;

  // Enter from the 목차.
  await page.locator('[data-demo-enter]').click();
  const band = page.locator('#vz-demo [data-demo-band]');
  await expect(band).toBeVisible();
  await expect(band).toContainText('체험 모드 · 저장 안 됨');
  await expect.poll(() => inFrame(page, () => window.VZIP_DEMO_SANDBOX === true && !!window.VZ?.db), {timeout:15000}).toBe(true);
  const f = page.frameLocator('#vz-demo-frame');
  // The example student, not the person.
  const titles = await inFrame(page, () => window.VZ.db.songs.map(s => s.title));
  expect(titles).toContain('On My Own');
  expect(titles).not.toContain('This Is the Moment');
  expect(await page.evaluate(() => window.VZ.db.songs.map(s => s.title))).toContain('This Is the Moment');
  // Storage in the frame is not the person's.
  expect(await inFrame(page, () => localStorage.getItem('vzip_test_marker'))).toBeNull();
  expect(await inFrame(page, () => indexedDB.databases().then(d => d.length))).toBe(0);

  // Every tab and the main screens, the band always there.
  // (오늘 draws its own tab bar in its shadow root; the other screens use .v-nav.)
  for (const [nav, label] of [['songs', '내 곡'], ['lesson', '레슨'], ['growth', '성장'], ['home', '오늘']]) { // 레슨 replaced 기록 (2026-12-06)
    await f.locator('.v-nav a[data-nav="' + nav + '"]:visible, .vz-student-home .vz-nav-item:visible').filter({hasText:label}).first().click();
    await expect.poll(() => inFrame(page, () => document.body.dataset.vzRoute || '')).toMatch(nav === 'growth' ? /growth/ : new RegExp('^' + nav));
    await page.waitForTimeout(400);
    await expect(band).toBeVisible();
  }
  const lesson = await inFrame(page, () => window.VZ.db.lessons.find(l => l.status !== 'scheduled').id);
  for (const hash of ['#/song/demo-s-oom', '#/homework', '#/issue/issue:demo-jaw', '#/lessons', '#/lesson/' + lesson, '#/levels', '#/performances', '#/journal/' + F.TODAY,
    '#/growth-report/month/2026-11', '#/settings', '#/guide', '#/guide/5', '#/homework']) {
    await frameGo(page, hash);
    await expect(band).toBeVisible();
  }
  // 앱 사용법 inside the demo: cards, no 직접 해 보기 button.
  await frameGo(page, '#/guide/5');
  await expect(f.locator('[data-guide-card]').first()).toBeVisible();
  await expect(f.locator('[data-guide-try-go]')).toHaveCount(0);

  // Screens that use the mic, the device's files or the cloud are not opened.
  for (const hash of ['#/record', '#/import-hub', '#/data-export', '#/voice-check', '#/practice-set', '#/bt-test', '#/upload-check']) {
    await inFrame(page, h => { location.hash = h; }, hash);
    await expect(f.locator('[data-demo-blocked]')).toBeVisible();
  }
  // A locked screen is called by its own name (its title in the person's app), here and in the top bar.
  await inFrame(page, h => { location.hash = h; }, '#/import-hub');
  await expect(f.locator('[data-demo-blocked="import-hub"]')).toContainText('체험 모드에서는 기존 자료 가져오기 화면을 열지 않아요');
  await expect(f.locator('#top h1')).toHaveText('기존 자료 가져오기');
  // 설정 in the frame (2026-12-10): no row that only leads to a locked screen, no account card or sync line; the rest stays.
  await frameGo(page, '#/settings');
  await expect(f.locator('[data-settings-group="practice"] [data-daily-target]')).toBeVisible();
  await expect(f.locator('[data-settings-group="guide"]')).toBeVisible();
  for (const sel of ['.vz-settings-account', '[data-sync-summary]', '[data-settings-group="files"]', '[data-settings-group="more"]', '[data-settings-group="support"]',
    '.vz-settings a[href="#/storage"]', '.vz-settings a[href="#/import-hub"]', '.vz-settings a[href="#/bt-test"]', '.vz-settings a[href="recover.html"]']) await expect(f.locator(sel).first()).toBeHidden();
  // No round 녹음 button in the frame (녹음 is a locked screen).
  await frameGo(page, '#/songs');
  await expect(f.locator('.vz-collection-record')).toBeHidden();
  // 나가기 is a full-size target.
  const exit = await page.locator('#vz-demo [data-demo-exit]').boundingBox();
  expect(Math.min(exit.width, exit.height)).toBeGreaterThanOrEqual(44);
  // Try to save: a 컨디션 face on 오늘, a direct VZ.change, a recording, storage written by the frame itself, a cloud call.
  await frameGo(page, '#/home');
  const faces = f.locator('.vz-student-home [data-face]');
  if (await faces.count()) {
    await faces.nth(3).click();
    await expect(f.locator('.toast')).toContainText('체험 모드에서는 저장되지 않아요');
  }
  const tried = await inFrame(page, async () => {
    const out = {};
    out.change = window.VZ.change(d => { d.songs.push({id:'x-new', title:'새 곡'}); });
    out.songs = window.VZ.db.songs.length;
    try { await window.VZ.media.saveBlob(new Blob(['x']), {name:'x'}); out.save = 'saved'; } catch (e) { out.save = 'refused'; }
    try { await fetch('https://chxnbtiyuyhiywzeshis.supabase.co/rest/v1/vocal_data', {method:'POST', body:'{}'}); out.fetch = 'sent'; } catch { out.fetch = 'refused'; }
    try { await fetch('/x-upload', {method:'PUT', body:'x'}); out.put = 'sent'; } catch { out.put = 'refused'; }
    localStorage.setItem('vocal-zip_mvp_v1', '{"songs":[]}'); localStorage.setItem('vzip_test_marker', 'demo');
    try { window.supabase = {createClient:() => ({})}; } catch {}
    out.supabase = (() => { try { window.supabase.createClient('u', 'k'); return 'client'; } catch { return 'refused'; } })();
    out.blocked = window.__vzDemoBlocked.filter(x => /supabase\.co|x-upload/.test(x)).length;
    return out;
  });
  expect(tried).toEqual({change:false, songs:3, save:'refused', fetch:'refused', put:'refused', supabase:'refused', blocked:2});

  // Leave.
  await page.locator('#vz-demo [data-demo-exit]').click();
  await expect(page.locator('#vz-demo')).toHaveCount(0);
  await expect(page.locator('.toast')).toContainText('내 기록 그대로예요');
  expect(await page.evaluate(() => [...document.body.children].some(el => el.inert))).toBe(false);
  await page.waitForTimeout(500);
  const after = await snapshot(page);
  expect(after.local).toEqual(before.local);
  expect(after.idb).toEqual(before.idb);
  expect(after.memory).toBe(before.memory);

  // The network: nothing but this site's own files and the two public libraries the app itself loads, all GET.
  const during = requests.slice(mark);
  const site = new URL(page.url()).origin + '/';
  const libs = new Set(requests.slice(0, mark).filter(r => !r.url.startsWith(site)).map(r => r.url));
  for (const r of during) {
    expect(r.method, r.url).toBe('GET');
    expect(r.url.startsWith(site) || libs.has(r.url), r.url).toBe(true);
    // This site's own files are GETs of files (one of them is named r2-resumable-upload.js); anything else must not be a server.
    if (!r.url.startsWith(site)) expect(r.url).not.toMatch(/supabase\.co|workers\.dev|r2\.|upload|storage\/v1|functions\/v1/);
    else expect(new URL(r.url).pathname, r.url).not.toMatch(/storage\/v1|functions\/v1|\/upload(\/|$)/);
  }
  // The frame's own traffic was seen (its page and scripts), so the checks above covered it.
  expect(during.some(r => r.url.includes('?vzdemo=1'))).toBe(true);
  expect(during.filter(r => r.frame === 'frame').length).toBeGreaterThan(0);
  expect(page.__errors).toEqual([]);
});

test('a reload in 체험 모드 opens the person’s own app; ?vzdemo=1 alone is never a demo', async ({page}) => {
  const requests = [];
  await boot(page, requests);
  const before = await snapshot(page);
  await page.evaluate(() => window.VZ.demo.enter());
  await expect.poll(() => inFrame(page, () => window.VZIP_DEMO_SANDBOX === true && window.VZ?.db?.songs?.length), {timeout:15000}).toBe(3);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!window.VZ?.db)).toBe(true);
  await expect(page.locator('#vz-demo')).toHaveCount(0);
  expect(await page.evaluate(() => window.VZ.db.songs.map(s => s.title))).toContain('This Is the Moment');
  const afterReload = await snapshot(page);
  expect(afterReload.local).toEqual(before.local);
  expect(afterReload.idb).toEqual(before.idb);
  // The demo address opened on its own (a shared link, a bookmark): the person's app, the parameter dropped.
  await page.goto('/?vzdemo=1#/home');
  await expect.poll(() => page.evaluate(() => !!window.VZ?.db)).toBe(true);
  expect(await page.evaluate(() => [window.VZIP_DEMO === true, window.VZIP_DEMO_SANDBOX === true, location.search])).toEqual([false, false, '']);
  expect(await page.evaluate(() => window.VZ.db.songs.map(s => s.title))).toContain('This Is the Moment');
  // (오늘 itself may note that it asked about today's goal; the person's records and the marker are as they were.)
  const direct = await snapshot(page);
  expect(direct.local[F.KEY]).toBe(before.local[F.KEY]);
  expect(direct.local.vzip_test_marker).toBe('mine');
  expect(direct.idb.vocalzip_media_v1).toEqual(before.idb.vocalzip_media_v1);
});

test('설정 › 도움말 opens 체험 모드 too, and the frame has no way into a second demo', async ({page}) => {
  const requests = [];
  await boot(page, requests);
  await page.goto('/#/settings');
  const row = page.locator('[data-settings-group="guide"]');
  await expect(row.locator('[data-guide-settings]')).toContainText('앱 사용법');
  await row.locator('[data-demo-enter]').click();
  await expect(page.locator('#vz-demo [data-demo-band]')).toBeVisible();
  await expect.poll(() => inFrame(page, () => window.VZIP_DEMO_SANDBOX === true && !!window.VZ?.db), {timeout:15000}).toBe(true);
  await frameGo(page, '#/settings');
  const f = page.frameLocator('#vz-demo-frame');
  await expect(f.locator('[data-settings-group="guide"] [data-guide-settings]')).toBeVisible();
  await expect(f.locator('[data-demo-enter]')).toHaveCount(0);
  await frameGo(page, '#/guide');
  await expect(f.locator('[data-demo-enter]')).toHaveCount(0);
  await expect(f.locator('.vt-demo')).toContainText('지금은 체험 모드예요');
  await page.locator('#vz-demo [data-demo-exit]').click();
  await expect(page.locator('#vz-demo')).toHaveCount(0);
});
