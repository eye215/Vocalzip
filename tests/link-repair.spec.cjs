// 끊긴 연결 고치기 (#/link-repair, app/link-repair.js): 40 broken 숙제 links like the owner's iPhone, on invented data only.
// No live Supabase, no media, no account writes.
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test);
const KEY = 'vocal-zip_mvp_v1';
const NOW = '2026-12-06T03:00:00.000Z'; // Sunday 12:00 in Korea
test.use({timezoneId:'Asia/Seoul', locale:'ko-KR'});
const USER = 'lr-test-user';
// A fake signed-in account with one vocal_data row kept in this tab (localStorage __remote); payload writes are counted.
const stub = `(() => {
const ss = sessionStorage, count = k => Number(ss.getItem(k) || 0);
function run(q) {
  if (q.table !== 'vocal_data') return {data:q.method === 'read' ? (q.single ? null : []) : [{id:'x'}], error:null};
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
const DAY = 864e5, shift = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);

/** 31 practice rows hold 34 removed-숙제 ids, 6 goals name a removed 숙제: 40 broken links, all 숙제. */
function seed() {
  const practices = [], dailyGoals = [];
  for (let i = 0; i < 31; i++) {
    const date = shift('2026-11-06', i), two = i >= 28, gone = 'hw-gone-' + (i % 4);
    practices.push({id:'p-' + i, date, practiceMode:i % 3 ? 'song' : 'training', songId:i % 3 ? 's-oom' : '', categoryLabel:i % 3 ? '' : '롱톤', minutes:10 + (i % 5) * 5, manualMinutes:10 + (i % 5) * 5,
      practiceTimeSource:'manual', mediaIds:[], memo:'', rating:i % 5, completed:i < 5 ? ['hw-live', gone] : two ? ['hw-gone-1', 'hw-gone-2'] : [gone],
      assignmentReps:{[gone]:2, 'hw-live':1}, assignmentNotes:i === 3 ? {[gone]:'가짜 메모'} : {}, futureField:{kept:i}, created:Date.parse(date + 'T11:00:00Z'), updatedAt:1000 + i});
  }
  practices.push({id:'p-plain', date:'2026-12-05', practiceMode:'song', songId:'s-oom', minutes:30, manualMinutes:30, practiceTimeSource:'manual', completed:[], updatedAt:5});
  for (let i = 0; i < 6; i++) dailyGoals.push({id:'g-gone-' + i, date:shift('2026-12-03', i), title:'지운 디렉션 목표 ' + i, source:'homework', sourceId:'hw-gone-' + (i % 3), completed:i < 3, order:0, created:1, updatedAt:2000 + i});
  dailyGoals.push({id:'g-live', date:'2026-12-06', title:'립트릴 3분', source:'homework', sourceId:'hw-live', completed:false, order:1, updatedAt:3});
  dailyGoals.push({id:'g-own', date:'2026-12-06', title:'1절 녹음', source:'personal', completed:false, order:2, updatedAt:3});
  return {categories:[{id:'c1', name:'발성', items:['롱톤']}], songs:[{id:'s-oom', title:'On My Own', created:1}], lessons:[{id:'les-1', date:'2026-11-28', status:'done', songIds:['s-oom']}],
    assignments:[{id:'hw-live', lessonId:'les-1', lessonIds:['les-1'], title:'립트릴 3분', status:'active', startDate:'2026-11-28', dueDate:'2026-12-12', created:1}, {id:'hw-gone-3', title:'지운 표시가 남은 디렉션', created:1}],
    practices, dailyGoals, comparisonReports:[], performances:[], practicePlans:[], deleted:{assignments:['hw-gone-3']}, settings:{}};
}
async function boot(page, {pending = false} = {}) {
  page.__errors = [];
  page.on('pageerror', e => page.__errors.push(e.message));
  await page.addInitScript(({key, value, now, user}) => {
    const NativeDate = Date;
    window.Date = class extends NativeDate { constructor(...args) { super(...(args.length ? args : [now])); } static now() { return new NativeDate(now).getTime(); } };
    if (!sessionStorage.getItem('lr-seeded')) {
      localStorage.setItem(key, JSON.stringify(value)); localStorage.setItem('vzip_cloud_linked_user', user);
      localStorage.setItem('__remote', JSON.stringify({payload:value, updated_at:'2026-12-06T02:00:00.000Z'}));
      sessionStorage.setItem('lr-seeded', '1');
    }
  }, {key:KEY, value:seed(), now:NOW, user:USER});
  await page.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:stub}));
  await page.route('**/r2-config.js*', r => r.fulfill({contentType:'application/javascript', body:"window.VZIP_R2_ENDPOINT='';"}));
  await page.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await page.route('**/*.supabase.co/**', r => r.abort());
  await page.goto('/#/settings');
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => !!window.VZ?.db && !!window.VzipLinkRepair && !!VZ.linkRepair && window.vzipCloudSynced?.() === true)).toBe(true);
  await page.evaluate(() => { const M = VZ.media; M.list = async () => []; M.cached = () => []; });
  if (pending) await page.evaluate(() => { window.vzipCloudSynced = () => false; });
}
const writes = page => page.evaluate(() => Number(sessionStorage.getItem('__vd_writes') || 0));
const go = (page, hash) => page.evaluate(h => { location.hash = h; }, hash);
const stored = page => page.evaluate(k => localStorage.getItem(k), KEY);
const repairDbs = page => page.evaluate(async () => (await indexedDB.databases()).map(d => d.name).filter(n => n.startsWith('vocalzip_repair')));
/** The screen's text once it stops changing. */
async function screenText(page, hash, ready) {
  await go(page, hash);
  await expect(page.locator(ready).first()).toBeVisible();
  let last = '';
  await expect.poll(async () => { const now = await page.locator('#view').innerText(); const same = now === last; last = now; return same; }, {intervals:[300, 300, 300, 500]}).toBe(true);
  return last;
}
const SCREENS = [['#/calendar', '#view'], ['#/practice-stats', '[data-g] *'], ['#/weekly-summary', '[data-weekly-summary]'], ['#/homework', '#view .item']];
async function numbers(page) {
  const out = {};
  for (const [hash, ready] of SCREENS) out[hash] = await screenText(page, hash, ready);
  // 연습 상세 (한 숙제: 삭제된 숙제 n회) for rows with one and with two removed 숙제.
  for (const id of ['p-3', 'p-29']) {
    await page.evaluate(id => VZ.practiceDetail(id), id);
    out[id] = await page.locator('.sheet').last().innerText();
    await page.evaluate(() => VZ.closeSheets());
  }
  out.model = await page.evaluate(() => {
    const T = window.VzipPracticeTime, db = VZ.db;
    return {minutes:T.entries(db.practices).reduce((n, e) => n + e.minutes, 0), rows:db.practices.length, goals:db.dailyGoals.length,
      done:db.dailyGoals.filter(g => g.completed).length, live:T.homeworkProgress(db, 'hw-live'),
      week:JSON.stringify(window.VzipWeeklySummary.build(db, [], {today:'2026-12-06'}).goals)};
  });
  return out;
}

test('the storage line opens the list: 40 디렉션 links, grouped with counts; opening writes nothing', async ({page}) => {
  await boot(page);
  const before = await stored(page), sent = await writes(page);
  await go(page, '#/storage');
  await expect(page.locator('[data-link-audit]')).toHaveText('기록 연결 점검: 끊긴 연결 40건 (디렉션 40건). 눌러서 하나씩 보고 고칠 수 있어요.');
  await page.locator('[data-link-open]').click();
  await expect(page).toHaveURL(/#\/link-repair$/);
  await expect(page.locator('[data-link-total]')).toHaveText('끊긴 연결 40건');
  await expect(page.locator('[data-link-split]')).toHaveText('고칠 수 있는 것 40건');
  await expect(page.locator('[data-link-group="homework.practices"] [data-link-group-count]')).toHaveText('34건');
  await expect(page.locator('[data-link-group="homework.goals"] [data-link-group-count]')).toHaveText('6건');
  await expect(page.locator('[data-link-group="homework.practices"] [data-link-item]')).toHaveCount(31);
  await expect(page.locator('[data-link-group="homework.goals"] [data-link-item]')).toHaveCount(6);
  await expect(page.locator('[data-link-item]').first()).toHaveText('11월 6일 연습 · 지워진 디렉션 1개를 ‘지켰어요’로 가리켜요');
  await expect(page.locator('[data-link-group="homework.practices"] [data-link-item]').last()).toHaveText('12월 6일 연습 · 지워진 디렉션 2개를 ‘지켰어요’로 가리켜요');
  await expect(page.locator('[data-link-group="homework.goals"] [data-link-item]').first()).toHaveText('12월 3일 목표 ‘지운 디렉션 목표 0’ · 지워진 디렉션을 가리켜요');
  await expect(page.locator('[data-link-sync]')).toHaveText('로그인 중이에요. 고친 내용은 다른 수정처럼 클라우드로 올라가서 다른 기기에도 반영돼요.');
  await page.waitForTimeout(1500);
  expect(await stored(page)).toBe(before);
  expect(await writes(page)).toBe(sent);
  expect(await repairDbs(page)).toEqual([]);
  expect(page.__errors).toEqual([]);
});

test('고치기: one confirm, 40 → 0, minutes and every screen number unchanged, backup file, idempotent, 되돌리기 restores the exact rows', async ({page}) => {
  test.setTimeout(120000);
  await boot(page);
  const original = JSON.parse(await stored(page));
  const shown = await numbers(page);
  expect(shown['p-29']).toContain('삭제된 디렉션 2회');
  await go(page, '#/link-repair');
  // Backup before fixing: the rows as they are now.
  const [pre] = await Promise.all([page.waitForEvent('download'), page.locator('[data-link-backup]').click()]);
  expect(pre.suggestedFilename()).toBe('vocalzip-link-backup-2026-12-06.json');
  const preJson = JSON.parse(require('node:fs').readFileSync(await pre.path(), 'utf8'));
  expect(preJson.kind).toBe('link-repair-backup');
  expect(preJson.rows.length).toBe(37);
  for (const r of preJson.rows) expect(r.row).toEqual(original[r.list].find(x => x.id === r.id));
  // The confirm says exactly what changes.
  await page.locator('[data-link-fix]').click();
  const sheet = page.locator('.sheet').last();
  await expect(sheet).toContainText('연습 기록 31개: 지운 디렉션 34개를 ‘지켰어요’ 표시에서 빼서 같은 기록의 ‘지운 디렉션 보관’에 옮겨요. 연습 시간·날짜·횟수는 그대로예요.');
  await expect(sheet).toContainText('오늘의 목표 6개: 지운 디렉션과의 연결을 풀고 내 목표로 남겨요. 제목·날짜·끝낸 표시는 그대로예요.');
  await expect(sheet).toContainText('지우는 기록은 없어요. 곡·녹음·레슨·파일은 건드리지 않아요.');
  await sheet.locator('[data-ok]').click();
  await expect(page.locator('[data-link-result-title]')).toHaveText('고쳤어요 · 끊긴 연결 40건 → 0건');
  await expect(page.locator('[data-link-total]')).toHaveText('끊긴 연결이 없어요');
  await expect(page.locator('[data-link-fix]')).toHaveCount(0);
  expect(await repairDbs(page)).toEqual(['vocalzip_repair_v1']);
  // What was written: only the dangling ids moved / the homework link set aside, in one save.
  const fixed = JSON.parse(await stored(page));
  for (const p of original.practices) {
    const q = fixed.practices.find(x => x.id === p.id), rest = o => { const x = {...o}; delete x.completed; delete x.completedGone; delete x.updatedAt; return x; };
    expect(rest(q)).toEqual(rest(p));
    if (p.id === 'p-plain') { expect(q).toEqual(p); continue; }
    expect(q.completed).toEqual(p.completed.filter(id => id === 'hw-live'));
    expect(q.completedGone).toEqual(p.completed.filter(id => id !== 'hw-live'));
    expect(q.updatedAt).toBeGreaterThan(p.updatedAt);
  }
  const stamps = new Set([...fixed.practices, ...fixed.dailyGoals].filter(x => x.completedGone || x.sourceGone).map(x => x.updatedAt));
  expect(stamps.size).toBe(1); // one VZ.change
  for (const g of original.dailyGoals) {
    const h = fixed.dailyGoals.find(x => x.id === g.id);
    if (g.source !== 'homework' || g.sourceId === 'hw-live') { expect(h).toEqual(g); continue; }
    const {source, sourceId, updatedAt, ...keep} = g;
    expect(h).toEqual({...keep, source:'personal', sourceGone:{source, sourceId}, updatedAt:h.updatedAt});
  }
  expect(fixed.assignments).toEqual(original.assignments); expect(fixed.songs).toEqual(original.songs); expect(fixed.lessons).toEqual(original.lessons);
  expect(fixed.deleted).toEqual(original.deleted);
  // It syncs like any edit: the cloud copy gets the fixed rows.
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('__remote')).payload.practices.find(p => p.id === 'p-0').completedGone)).toEqual(['hw-gone-0']);
  // Every number a screen shows reads the same.
  expect(await numbers(page)).toEqual(shown);
  await go(page, '#/storage');
  await expect(page.locator('[data-link-audit]')).toHaveText('기록 연결 점검: 끊긴 연결이 없어요.');
  // Idempotent: nothing left to change.
  expect(await page.evaluate(() => VZ.linkRepair.plan().changes.length)).toBe(0);
  // The result (with 되돌리기) is still there when the screen is opened again; its backup is the saved rows.
  await page.locator('[data-link-open]').click();
  await expect(page.locator('[data-link-result-title]')).toHaveText('고쳤어요 · 끊긴 연결 40건 → 0건');
  const [post] = await Promise.all([page.waitForEvent('download'), page.locator('[data-link-result-backup]').click()]);
  expect(JSON.parse(require('node:fs').readFileSync(await post.path(), 'utf8')).rows).toEqual(preJson.rows);
  // 되돌리기: the exact rows come back, each with a new updatedAt so the change syncs.
  await page.locator('[data-link-undo]').click();
  await page.locator('.sheet').last().locator('[data-ok]').click();
  await expect(page.locator('[data-link-result-title]')).toHaveText('되돌렸어요');
  await expect(page.locator('[data-link-total]')).toHaveText('끊긴 연결 40건');
  await expect(page.locator('[data-link-undo]')).toHaveCount(0);
  const back = JSON.parse(await stored(page));
  for (const k of ['practices', 'dailyGoals']) for (const [i, row] of original[k].entries()) {
    const now = back[k][i], changed = preJson.rows.some(r => r.list === k && r.id === row.id);
    expect(Object.keys(now)).toEqual(Object.keys(row));
    expect({...now, updatedAt:0}).toEqual({...row, updatedAt:0});
    if (changed) expect(now.updatedAt).toBeGreaterThan(fixed[k][i].updatedAt - 1); else expect(now.updatedAt).toBe(row.updatedAt);
  }
  expect(page.__errors).toEqual([]);
});

test('signed in with changes not yet sent: the screen says so and still fixes', async ({page}) => {
  await boot(page, {pending:true});
  await go(page, '#/link-repair');
  await expect(page.locator('[data-link-sync]')).toHaveText('아직 클라우드에 올라가지 않은 변경이 있어요. 그래도 고칠 수 있어요: 고친 내용은 다른 수정처럼 이 기기에 먼저 저장되고, 연결되면 함께 올라가요.');
  await page.locator('[data-link-fix]').click();
  await page.locator('.sheet').last().locator('[data-ok]').click();
  await expect(page.locator('[data-link-result-title]')).toHaveText('고쳤어요 · 끊긴 연결 40건 → 0건');
});

test('곡 · 끝난 계획 links are listed but left as they are; the goal of a removed plan is unlinked', async ({page}) => {
  await boot(page);
  await page.evaluate(() => VZ.change(d => {
    d.lessons.push({id:'les-x', date:'2026-11-20', status:'done', songId:'s-gone'});
    d.practicePlans.push({id:'monthly-plan:ended', kind:'monthly-vocal', archived:true});
    d.dailyGoals.push({id:'monthly-plan:ended:2026-12-10', date:'2026-12-10', title:'끝난 계획 목표', source:'personal', sourceId:'monthly-plan:ended', completed:false},
      {id:'monthly-plan:gone:2026-12-11', date:'2026-12-11', title:'지운 계획 목표', source:'personal', sourceId:'monthly-plan:gone', completed:false});
  }, {silent:true}));
  await go(page, '#/link-repair');
  await expect(page.locator('[data-link-total]')).toHaveText('끊긴 연결 43건');
  await expect(page.locator('[data-link-split]')).toHaveText('고칠 수 있는 것 41건 · 그대로 두는 것 2건');
  await expect(page.locator('[data-link-group="songs"] [data-link-item="show"]')).toHaveText('11월 20일 레슨 · 없는 곡 1개를 가리켜요곡이 다시 돌아오면 저절로 이어져서 그대로 둬요');
  await expect(page.locator('[data-link-group="planGoals"] [data-link-item="show"]')).toContainText('끝난 계획의 기록에 들어 있어서 그대로 둬요');
  await page.locator('[data-link-fix]').click();
  await expect(page.locator('.sheet').last()).toContainText('목표 1개: 지워진 집중 연습 계획과의 연결을 풀어요.');
  await page.locator('.sheet').last().locator('[data-ok]').click();
  await expect(page.locator('[data-link-result-title]')).toHaveText('고쳤어요 · 끊긴 연결 43건 → 2건');
  const db = JSON.parse(await stored(page));
  expect(db.lessons.find(l => l.id === 'les-x').songId).toBe('s-gone');
  expect(db.dailyGoals.find(g => g.id === 'monthly-plan:ended:2026-12-10').sourceId).toBe('monthly-plan:ended');
  const gone = db.dailyGoals.find(g => g.id === 'monthly-plan:gone:2026-12-11');
  expect([gone.source, gone.sourceId, gone.sourceGone]).toEqual(['personal', undefined, {source:'personal', sourceId:'monthly-plan:gone'}]);
});

test('a record that changes while the confirm is open stops the fix: nothing is written', async ({page}) => {
  await boot(page);
  await go(page, '#/link-repair');
  await page.locator('[data-link-fix]').click();
  await page.evaluate(() => VZ.change(d => { d.practices.find(p => p.id === 'p-plain').completed = ['hw-new-gone']; }, {silent:true}));
  const before = await stored(page);
  await page.locator('.sheet').last().locator('[data-ok]').click();
  await expect(page.locator('[data-link-total]')).toHaveText('끊긴 연결 41건');
  await expect(page.locator('[data-link-result-title]')).toHaveCount(0);
  expect(await stored(page)).toBe(before);
});

for (const width of [320, 390]) test('fits ' + width + ' px wide, and every button is at least 44 px tall', async ({page}) => {
  await page.setViewportSize({width, height:800});
  await boot(page);
  for (const hash of ['#/storage', '#/link-repair']) {
    await go(page, hash);
    await expect(page.locator(hash === '#/storage' ? '[data-link-open]' : '[data-link-fix]')).toBeVisible();
    expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth)).toBeLessThanOrEqual(1);
    const small = await page.evaluate(() => [...document.querySelectorAll('#view button, #view a[href], [data-link-open]')].filter(e => e.offsetParent).map(e => ({t:e.textContent.trim().slice(0, 30), h:e.getBoundingClientRect().height})).filter(x => x.h < 44));
    expect(small).toEqual([]);
  }
  await page.locator('[data-link-fix]').click();
  const ok = page.locator('.sheet').last().locator('[data-ok]');
  expect((await ok.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await ok.click();
  for (const sel of ['[data-link-undo]', '[data-link-result-backup]']) expect((await page.locator(sel).boundingBox()).height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth)).toBeLessThanOrEqual(1);
});
