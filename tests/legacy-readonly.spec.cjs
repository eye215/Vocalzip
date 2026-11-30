// T1-23 legacy.html 읽기 전용 (D6: the page stays). Owner's protection cases (2026-11-30), fake data only:
//  - opening the page never changes vocal-zip_mvp_v1 or the recordings database: byte-identical before and after,
//    also after trying to save, and after a reload;
//  - the one unsaved thing this page kept — the lesson wizard draft (vocalzip_lesson_draft_v1) — is neither
//    overwritten nor cleared, and is shown read only with a file to keep;
//  - the record can be taken as a file, and the banner points to the app;
//  - in production (device sessions on) the page still goes to the app and the pre-account record stays as it was.
const {test, expect} = require('@playwright/test');
const KEY = 'vocal-zip_mvp_v1', DRAFT = 'vocalzip_lesson_draft_v1';
const seed = {categories:[{id:'c1', name:'발성', items:['립트릴']}], songs:[{id:'s1', title:'On My Own', show:'레미제라블'}],
  lessons:[{id:'l1', date:'2026-11-07', songId:'s1', feedback:'호흡 길게', memo:'', recordings:[]}], assignments:[],
  practices:[{id:'p1', date:'2026-11-08', minutes:20, songId:'s1', memo:'고음'}], comparisonReports:[]};
const draft = {date:'2026-11-29', feedback:'저장하지 않은 레슨 메모 — 2절 호흡', song:'s1'};
const signedOut = 'window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:null}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:null}})},from:()=>{const c={};for(const m of ["select","eq","is","order","range","in","maybeSingle","upsert","insert","update","delete"])c[m]=()=>c;c.then=r=>r({data:null,error:null});return c},storage:{from:()=>({})}})};';

async function routes(page) {
  page.__errors = [];
  page.on('pageerror', e => page.__errors.push(e.message));
  page.on('dialog', d => d.accept());
  await page.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:signedOut}));
  await page.route('**/r2-config.js*', r => r.fulfill({contentType:'application/javascript', body:"window.VZIP_R2_ENDPOINT='';"}));
  await page.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await page.route('**/*.supabase.co/**', r => r.abort());
}
async function seedDevice(page) {
  // Written once from a blank page of the same origin, before the legacy page ever opens.
  await page.goto('/manifest.webmanifest');
  await page.evaluate(async ([k, s, dk, d]) => {
    localStorage.setItem(k, s); localStorage.setItem(dk, d);
    const db = await new Promise((resolve, reject) => { const r = indexedDB.open('vocalzip_media_v1', 1); r.onupgradeneeded = () => r.result.createObjectStore('recordings', {keyPath:'id'}); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    await new Promise((resolve, reject) => { const t = db.transaction('recordings', 'readwrite'); t.objectStore('recordings').put({id:'old-take', name:'예전 녹음', type:'audio/wav', created:1, bytes:new TextEncoder().encode('original bytes').buffer}); t.oncomplete = resolve; t.onerror = () => reject(t.error); });
    db.close();
  }, [KEY, JSON.stringify(seed), DRAFT, JSON.stringify(draft)]);
}
// Exact text of both keys and of every recording (bytes included), read without changing anything.
const fingerprint = page => page.evaluate(async ([k, dk]) => {
  const db = await new Promise((resolve, reject) => { const r = indexedDB.open('vocalzip_media_v1'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  let rows = [];
  if (db.objectStoreNames.contains('recordings')) rows = await new Promise((resolve, reject) => { const q = db.transaction('recordings').objectStore('recordings').getAll(); q.onsuccess = () => resolve(q.result); q.onerror = () => reject(q.error); });
  db.close();
  const files = await Promise.all(rows.map(async x => ({...x, blob:undefined, bytes:Array.from(new Uint8Array(x.bytes || (x.blob ? await x.blob.arrayBuffer() : new ArrayBuffer(0))))})));
  return {record:localStorage.getItem(k), draft:localStorage.getItem(dk), files:JSON.stringify(files)};
}, [KEY, DRAFT]);

test.describe('legacy page in the old local mode (device sessions off)', () => {
  test.beforeEach(async ({context}) => { await context.addInitScript(() => { window.VZIP_DEVICE_SESSIONS_ENABLED = false; }); });

  test('opening, trying to save and reloading change no byte of the record, the draft or the recordings', async ({page}) => {
    await routes(page); await seedDevice(page);
    const before = await fingerprint(page);
    await page.goto('/legacy.html');
    const banner = page.locator('#vzip-legacy-readonly');
    await expect(banner).toContainText('읽기 전용 화면이에요');
    await expect(banner).toContainText('아무것도 바뀌거나 지워지지 않아요');
    await expect(banner.locator('[data-legacy-app]')).toHaveAttribute('href', 'index.html');
    // The record is still read: the old screen shows the seeded song.
    await expect(page.getByText('On My Own').first()).toBeAttached();
    // The unsaved lesson draft is kept and shown read only.
    await banner.locator('[data-legacy-draft] summary').click();
    await expect(banner.locator('[data-legacy-draft] pre')).toContainText('저장하지 않은 레슨 메모');
    await expect(banner).not.toContainText(/버리기|초기화|discard/i);

    // Every write path is refused: a form save, a direct write, a draft clear, a recording write.
    const tried = await page.evaluate(async ([k, dk]) => {
      const out = {};
      const form = document.querySelector('form'); if (form) { form.requestSubmit?.(); out.form = true; }
      for (const [name, fn] of [['set', () => localStorage.setItem(k, '{}')], ['remove', () => localStorage.removeItem(dk)], ['clear', () => localStorage.clear()]]) {
        try { fn(); out[name] = 'written'; } catch (e) { out[name] = e.name; }
      }
      out.media = await new Promise(resolve => {
        const r = indexedDB.open('vocalzip_media_v1');
        r.onsuccess = () => { const db = r.result; try { db.transaction('recordings', 'readwrite').objectStore('recordings').put({id:'new', bytes:new ArrayBuffer(1)}); resolve('written'); } catch (e) { resolve(e.name); } finally { db.close(); } };
        r.onerror = () => resolve('open failed');
      });
      try { indexedDB.deleteDatabase('vocalzip_media_v1'); out.drop = 'written'; } catch (e) { out.drop = e.name; }
      out.other = (() => { try { localStorage.setItem('vzip_legacy_pref_probe', '1'); localStorage.removeItem('vzip_legacy_pref_probe'); return 'ok'; } catch (e) { return e.name; } })();
      return out;
    }, [KEY, DRAFT]);
    expect(tried).toMatchObject({set:'NotAllowedError', remove:'NotAllowedError', clear:'NotAllowedError', media:'NotAllowedError', drop:'NotAllowedError', other:'ok'});
    await page.waitForTimeout(1200); // the old screen's own timers (draft autosave, migrations) have had their turn
    expect(await fingerprint(page)).toEqual(before);
    expect(await page.evaluate(() => window.__legacyBlockedWrites)).toBeGreaterThan(0);

    await page.reload();
    await expect(page.locator('#vzip-legacy-readonly')).toBeVisible();
    await page.waitForTimeout(1200);
    expect(await fingerprint(page)).toEqual(before);

    // The record and the draft can be taken as files, exactly as stored.
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-legacy-export]').click()]);
    expect(require('node:fs').readFileSync(await download.path(), 'utf8')).toBe(before.record);
    const [draftFile] = await Promise.all([page.waitForEvent('download'), page.locator('[data-legacy-draft-export]').click()]);
    expect(require('node:fs').readFileSync(await draftFile.path(), 'utf8')).toBe(before.draft);
    expect(await fingerprint(page)).toEqual(before);
    expect(page.__errors.filter(e => !/supabase|tus/i.test(e))).toEqual([]);
  });
});

test('production mode: the legacy address still opens the app and the pre-account record stays byte for byte', async ({page}) => {
  await routes(page); await seedDevice(page);
  const before = await fingerprint(page);
  await page.goto('/legacy.html');
  await expect(page).toHaveURL(/index\.html/);
  await page.waitForTimeout(1500);
  expect(await fingerprint(page)).toEqual(before);
});
