// T1-10 최소 앱 버전 (D4), in the real app: the cloud copy asks for a newer app (appFloor) than this one.
// Owner's protection cases (2026-11-30), each checked here with fake data:
//  (a) a payload edit made while blocked stays on this device, 0 payload uploads; after the update it merges and
//      uploads, and the newer app's tombstone and this device's tombstone both hold;
//  (b) an open, unsaved lesson-feedback draft survives the block, a reload and the update;
//  (c) a recording made while blocked is stored in IndexedDB `recordings`, and its file upload is not held back by the
//      floor (it writes its own vocal_media row, not the payload) — it stays on the device until the upload succeeds;
//  (d) the banner says the records are kept on this device and offers no discard action;
//  (e) warn-only (kill switch) uploads as usual.
// The "update" is the same page reloaded with sync/app-floor.js at a higher CLIENT_LEVEL.
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test);
const fs = require('node:fs'), path = require('node:path');
const KEY = 'vocal-zip_mvp_v1', USER = 'ui-test-user';
// A fake vocal_data row kept in this tab (localStorage __remote); payload writes are counted in sessionStorage.
const stub = `(() => {
const ss = sessionStorage, count = k => Number(ss.getItem(k) || 0);
function run(q) {
  if (q.table !== 'vocal_data') {
    if (q.method !== 'read') ss.setItem('__other_writes', String(count('__other_writes') + 1));
    return {data:q.method === 'read' ? (q.single ? null : []) : [{id:'x'}], error:null};
  }
  if (q.method === 'read') return {data:JSON.parse(localStorage.getItem('__remote') || 'null'), error:null};
  ss.setItem('__vd_writes', String(count('__vd_writes') + 1));
  localStorage.setItem('__remote', JSON.stringify({payload:q.body.payload, updated_at:q.body.updated_at}));
  return {data:[{user_id:'${USER}'}], error:null};
}
window.supabase = {createClient:() => ({
  auth:{getUser:async () => ({data:{user:{id:'${USER}', email:'test@example.invalid'}}}), onAuthStateChange:() => ({data:{subscription:{unsubscribe() {}}}}), getSession:async () => ({data:{session:{access_token:'t'}}})},
  rpc:async () => ({data:true, error:null}),
  storage:{from:() => ({createSignedUrl:async () => ({data:{signedUrl:'/x.wav'}, error:null}), upload:async () => ({error:null}), remove:async () => ({error:null})})},
  from:table => { const q = {table, method:'read'}, c = {};
    for (const m of ['select', 'order', 'range', 'in', 'limit', 'eq', 'is', 'neq']) c[m] = () => c;
    c.maybeSingle = c.single = () => { q.single = true; return c; };
    for (const m of ['upsert', 'insert', 'update', 'delete']) c[m] = body => { q.method = m; q.body = body; return c; };
    c.then = (res, rej) => Promise.resolve(run(q)).then(res, rej); return c; }
})};
})();`;
const base = () => ({categories:[], assignments:[], practices:[], comparisonReports:[]});
const local = () => ({...base(), songs:[{id:'shared', title:'On My Own', updatedAt:10}, {id:'deleted-on-new', title:'지운 곡', updatedAt:5}],
  lessons:[{id:'L1', date:'2026-11-10', startTime:'15:00', teacher:'김선생', songIds:['shared'], songId:'shared', status:'done', feedback:'저장된 피드백', memo:'', songFeedback:{}, recordings:[], prepMemo:'', created:1, updatedAt:10}]});
const remote = (floor = {planner:3, at:20}) => ({payload:{...base(), songs:[{id:'shared', title:'On My Own', updatedAt:10}, {id:'cloud-only', title:'Stars', updatedAt:10}],
  lessons:local().lessons, deleted:{songs:['deleted-on-new']}, ...(floor ? {appFloor:floor} : {})}, updated_at:'2026-11-30T00:00:00.000Z'});
const floorSource = fs.readFileSync(path.join(__dirname, '..', 'sync', 'app-floor.js'), 'utf8');

async function boot(page, {updated, cloud = remote()} = {}) {
  page.__errors = [];
  page.on('pageerror', e => page.__errors.push(e.message));
  await page.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:stub}));
  await page.route('**/r2-config.js*', r => r.fulfill({contentType:'application/javascript', body:"window.VZIP_R2_ENDPOINT='';"}));
  await page.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await page.route('**/*.supabase.co/**', r => r.abort());
  // The app version: this release, or (after "update") the same file with a higher level.
  await page.route('**/sync/app-floor.js*', r => r.fulfill({contentType:'application/javascript',
    body:updated.value ? floorSource.replace(/const CLIENT_LEVEL = \d+;/, 'const CLIENT_LEVEL = 3;') : floorSource}));
  await page.addInitScript(([k, s, r, user]) => {
    if (sessionStorage.getItem('seeded')) return;
    localStorage.setItem(k, s); localStorage.setItem('__remote', r); localStorage.setItem('vzip_cloud_linked_user', user);
    sessionStorage.setItem('seeded', '1');
  }, [KEY, JSON.stringify(local()), JSON.stringify(cloud), USER]);
}
const go = async (page, hash) => { await page.goto('/' + hash); await expect(page.locator('#vzip-boot-cover')).toHaveCount(0); };
const counts = page => page.evaluate(() => ({payload:Number(sessionStorage.getItem('__vd_writes') || 0), other:Number(sessionStorage.getItem('__other_writes') || 0)}));
const stored = page => page.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY);
const cloud = page => page.evaluate(() => JSON.parse(localStorage.getItem('__remote')).payload);
const status = page => page.evaluate(() => document.querySelector('#cloud-status')?.textContent || '');
const openFeedback = async page => { await go(page, '#/lesson/L1'); await page.locator('[data-fb],[data-fb2]').first().click(); return page.locator('#fb-form'); };
test.afterEach(async ({page}) => expect(page.__errors || []).toEqual([]));

test('blocked old app keeps edits, drafts and recordings on the device and syncs them after the update', async ({page, browserName}) => {
  const updated = {value:false};
  await boot(page, {updated});
  await go(page, '#/home');

  // (d) the banner: kept on this device, reload offered, nothing to discard.
  const banner = page.locator('#vzip-app-floor-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toHaveAttribute('data-state', 'block');
  await expect(banner).toContainText('이 기기에 그대로 보관돼요');
  await expect(banner.getByRole('button')).toHaveText(['새로 고치기']);
  await expect(banner).not.toContainText(/버리|삭제|지우|초기화|discard/i);
  await expect.poll(() => status(page)).toContain('새로 고치면');

  // (a) an edit while blocked: a new practice and a removed song (tombstone written by VZ.change).
  await page.evaluate(() => VZ.change(d => { d.practices.push({id:'p-blocked', date:'2026-11-30', minutes:20, manualMinutes:20}); d.songs = d.songs.filter(s => s.id !== 'shared'); }));
  await page.evaluate(() => new Promise(r => setTimeout(r, 1500))); // the automatic upload wait (0.9 s) has passed
  await page.locator('#cloud-upload').evaluate(b => b.click());       // and a manual "지금 동기화"
  await page.evaluate(() => new Promise(r => setTimeout(r, 500)));
  expect((await counts(page)).payload).toBe(0);
  let d = await stored(page);
  expect(d.practices.map(p => p.id)).toEqual(['p-blocked']);
  expect(d.deleted.songs).toEqual(['shared']);
  expect(d.songs.map(s => s.id)).toEqual(['deleted-on-new']); // the cloud's tombstone was not applied by this old app
  expect(d.appFloor).toBeUndefined();
  expect((await cloud(page)).songs.map(s => s.id)).toEqual(['shared', 'cloud-only']);

  // (b) an open, unsaved draft.
  let form = await openFeedback(page);
  await form.locator('[name=feedback]').fill('저장된 피드백\n막힌 동안 쓴 메모');
  await expect(form.locator('[data-field-draft-status]')).toContainText('이 기기에만 임시 저장됨');

  // (c) a recording made while blocked: stored in IndexedDB, and the file upload still runs (not the payload).
  const rec = await page.evaluate(async () => {
    const sr = 8000, n = sr, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf), w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
    await VZ.media.saveBlob({id:'rec-blocked', name:'막힌 동안 녹음', blob:new Blob([buf], {type:'audio/wav'}), type:'audio/wav', created:Date.now(), source:'record', durationSeconds:1, pendingUpload:true});
    const inDb = (await vzipReadMedia()).some(x => x.id === 'rec-blocked');
    window.__imports = [];
    window.vzipCloudImport = async (file, info) => { window.__imports.push({id:info.id, size:file.size}); return {...info, cloud:true, storageProvider:'r2'}; };
    await VZ.media.backupLocal();
    return {inDb, imports:window.__imports.map(x => x.id), stillInDb:(await vzipReadMedia()).some(x => x.id === 'rec-blocked')};
  });
  expect(rec).toEqual({inDb:true, imports:['rec-blocked'], stillInDb:true});
  expect((await counts(page)).payload).toBe(0);

  // Reload, still the old app: everything is still here, still nothing sent.
  await page.reload(); await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await expect(page.locator('#vzip-app-floor-banner')).toHaveAttribute('data-state', 'block');
  form = await openFeedback(page);
  await expect(form.locator('[data-field-draft-restored]')).toBeVisible();
  await expect(form.locator('[name=feedback]')).toHaveValue('저장된 피드백\n막힌 동안 쓴 메모');
  expect((await stored(page)).practices.map(p => p.id)).toEqual(['p-blocked']);
  expect(await page.evaluate(async () => (await vzipReadMedia()).some(x => x.id === 'rec-blocked'))).toBe(true);
  expect((await counts(page)).payload).toBe(0);

  // The update: reload with the newer app. The kept edits merge and upload; both tombstones hold; banner gone.
  updated.value = true;
  await page.reload(); await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await expect.poll(async () => (await counts(page)).payload).toBeGreaterThan(0);
  await expect(page.locator('#vzip-app-floor-banner')).toHaveCount(0);
  const c = await cloud(page);
  expect(c.practices.map(p => p.id)).toEqual(['p-blocked']);
  expect(c.songs.map(s => s.id)).toEqual(['cloud-only']);
  expect([...c.deleted.songs].sort()).toEqual(['deleted-on-new', 'shared']);
  expect(c.appFloor).toEqual({planner:3, at:20});
  d = await stored(page);
  expect(d.songs.map(s => s.id)).toEqual(['cloud-only']);
  expect(d.practices.map(p => p.id)).toEqual(['p-blocked']);
  expect(await page.evaluate(async () => (await vzipReadMedia()).some(x => x.id === 'rec-blocked'))).toBe(true);
  form = await openFeedback(page);
  await expect(form.locator('[name=feedback]')).toHaveValue('저장된 피드백\n막힌 동안 쓴 메모');
  expect((await stored(page)).lessons[0].feedback).toBe('저장된 피드백'); // the draft was never saved behind the person's back
});

test('warn-only mode (kill switch) shows the banner and uploads as usual', async ({page, context}) => {
  await context.addInitScript(() => { window.VZIP_APP_FLOOR_MODE = 'warn'; });
  await boot(page, {updated:{value:false}});
  await go(page, '#/home');
  await expect(page.locator('#vzip-app-floor-banner')).toHaveAttribute('data-state', 'warn');
  await expect(page.locator('#vzip-app-floor-banner')).toContainText('기록은 지금처럼 저장되고 있어요');
  await page.evaluate(() => VZ.change(d => { d.practices.push({id:'p-warn', date:'2026-11-30', minutes:5, manualMinutes:5}); }));
  await expect.poll(async () => (await cloud(page)).practices.map(p => p.id)).toEqual(['p-warn']);
  expect((await counts(page)).payload).toBeGreaterThan(0);
});

test('no floor in the cloud copy: no banner, sync as before', async ({page}) => {
  await boot(page, {updated:{value:false}, cloud:remote(null)});
  await go(page, '#/home');
  await page.evaluate(() => VZ.change(d => { d.practices.push({id:'p-ok', date:'2026-11-30', minutes:5, manualMinutes:5}); }));
  await expect.poll(async () => (await cloud(page)).practices.map(p => p.id)).toEqual(['p-ok']);
  await expect(page.locator('#vzip-app-floor-banner')).toHaveCount(0);
});

test('저장 공간 관리 shows the read-only link check and the app level, and changes nothing', async ({page}) => {
  await boot(page, {updated:{value:false}, cloud:remote(null)});
  await go(page, '#/home');
  await page.evaluate(() => VZ.change(d => { d.practices.push({id:'p-x', date:'2026-11-30', minutes:5, songId:'song-gone', completed:['task-gone']}); }));
  await expect.poll(async () => (await counts(page)).payload).toBeGreaterThan(0);
  const before = await page.evaluate(k => localStorage.getItem(k), KEY);
  await go(page, '#/storage');
  await expect(page.locator('[data-link-audit]')).toContainText('기록 연결 점검: 끊긴 연결 2건 (곡 1건 · 숙제 1건)');
<<<<<<< HEAD
  await expect(page.locator('[data-link-audit]')).toContainText('눌러서 하나씩 보고 고칠 수 있어요');
  await expect(page.locator('[data-app-level]')).toContainText('플래너 레벨 1');
=======
  await expect(page.locator('[data-link-audit]')).toContainText('보기만 하고 고치지 않아요');
  await expect(page.locator('[data-app-level]')).toContainText('플래너 레벨 2');
>>>>>>> d723d293 (앱 기록 줄이기 3: 연습 기록 행 저장소(IndexedDB)·서버 행 동기화·#/storage 연습 기록 옮기기(복사·확인·마치기·되돌리기), 앱 레벨 2)
  expect(await page.evaluate(k => localStorage.getItem(k), KEY)).toBe(before);
});

test('지난 녹음 복구 (hotfix #599) never runs while the app is write-locked, even after an earlier sync of this page finished', async ({page}) => {
  await boot(page, {updated:{value:false}, cloud:remote(null)});
  await go(page, '#/home');
  // A day whose automatic row the old engine tombstoned: what the restore would answer.
  await page.evaluate(() => VZ.change(d => { d.deleted = {...(d.deleted || {}), practices:['rec-time:2026-11-10:shared']}; }));
  await expect.poll(() => page.evaluate(() => window.vzipCloudSynced?.())).toBe(true);
  // A newer app sets the floor; this page's next sync is blocked.
  await page.evaluate(() => { const r = JSON.parse(localStorage.getItem('__remote')); r.payload.appFloor = {planner:3, at:20}; localStorage.setItem('__remote', JSON.stringify(r)); });
  await page.locator('#cloud-upload').evaluate(b => b.click());
  await expect(page.locator('#vzip-app-floor-banner')).toHaveAttribute('data-state', 'block');
  expect(await page.evaluate(() => window.vzipCloudSynced())).toBe(false);
  // The whole recordings list arrives now: the normal engine may run, the restore must not.
  await page.evaluate(() => {
    const files = [{id:'t-1110', name:'녹음', songId:'shared', recordedDate:'2026-11-10', durationSeconds:150, source:'practice', created:Date.parse('2026-11-10T20:00:00')}];
    VZ.media.cached = () => files; VZ.media.list = async () => files; VZ.media.cloudError = () => '';
    window.dispatchEvent(new Event('vzip:cloud-synced'));
    return VZ.recordingTime.run();
  });
  await page.evaluate(() => new Promise(r => setTimeout(r, 1800)));
  await expect(page.locator('[data-rectime-restore]')).toHaveCount(0);
  expect((await stored(page)).practices.some(p => String(p.id).startsWith('rec-time-r:'))).toBe(false);
});
