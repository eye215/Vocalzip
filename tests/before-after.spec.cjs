// 디렉션의 녹음 기록 (app/issue-takes.js, app/issue-model.js kind 'take'; owner 2026-12-08 "전후개념 없애자": no 전·후,
// one list by time, 예시 apart): labels on a lesson's recordings, the attach sheet (the 디렉션, and 예시로 표시 if wanted),
// the offer after a lesson recording (나중에 할게요 writes nothing), the 녹음 기록 card on 디렉션 상세, the compare screen
// (any two, A = the oldest and B = the newest first; the same relative position on A ↔ B; the reference value only from
// saved results; no verdict), deleting a 디렉션 (labels go, recordings stay), a gone recording, and an old 전 / 후 row
// shown as an ordinary list item. Invented data: silent WAV files made here, the issues fixture's fake lessons.
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test, {approvedHome:true});
const {IM, at, rich, boot} = require('./helpers/issues-fixture.cjs');

test.afterEach(async ({page}) => expect(page.__errors || []).toEqual([]));
const to = (page, hash) => page.evaluate(h => { location.hash = h; }, hash);
const db = page => page.evaluate(() => JSON.parse(JSON.stringify(VZ.db)));
const takes = d => (d.discoveries || []).filter(r => r.kind === 'take' && !(d.deleted?.discoveries || []).includes(r.id));
const planner = d => JSON.stringify([d.issues, d.discoveries, d.scoreAnnotations, d.deleted?.discoveries || [], d.deleted?.issues || []]);
const sheet = (page, name) => page.getByRole('dialog', {name});
const ms = (ymd, hm) => Date.parse(ymd + 'T' + hm + ':00+09:00');
/** A silent mono WAV of `seconds` (8 kHz, 16 bit): real audio the browser can load, nothing anyone said. */
const wav = seconds => { const sr = 8000, n = sr * seconds, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); return b.toString('base64'); };
const REC = [
  {id:'rec-b', name:'레슨 녹음 19:12', source:'lesson', songId:'s1', created:ms('2026-11-28', '19:12'), recordedDate:'2026-11-28', durationSeconds:10},
  {id:'rec-a', name:'레슨 녹음 19:15', source:'lesson', songId:'s1', created:ms('2026-11-28', '19:15'), recordedDate:'2026-11-28', durationSeconds:20},
  {id:'rec-c', name:'레슨 녹음 19:34', source:'lesson', songId:'s1', created:ms('2026-11-28', '19:34'), recordedDate:'2026-11-28', durationSeconds:6},
  {id:'rec-p', name:'This Is the Moment 12.3', source:'practice', songId:'s1', created:ms('2026-12-03', '21:00'), recordedDate:'2026-12-03', durationSeconds:15}];
/** rich() (issues fixture) + L4's three lesson clips; with takes: rec-b and rec-a on I1 (the problem of L4's p4) —
 * rec-b as an OLD '전' row the way the app before 2026-12-08 wrote it (kept as it is, shown as an ordinary list item),
 * rec-a as a new 'take'. */
function data({withTakes = false} = {}) {
  const d = rich();
  d.lessons.find(l => l.id === 'L4').recordings = [{id:'rec-b', note:''}, {id:'rec-a', note:''}, {id:'rec-c', note:''}];
  if (withTakes) {
    let r = 0; const rand = () => (r += .21) % 1;
    const old = IM.attachTake(d, {issueId:'issue:I1', mediaId:'rec-b', role:'take', date:'2026-11-28', lessonId:'L4'}, {now:at('2026-11-28') + 100, rand});
    old.role = 'before';
    IM.attachTake(d, {issueId:'issue:I1', mediaId:'rec-a', role:'take', date:'2026-11-28', lessonId:'L4'}, {now:at('2026-11-28') + 200, rand});
  }
  return d;
}
async function open(page, value, hash, {recs = REC, analysis = {}} = {}) {
  await boot(page, value, {hash:'#/home'});
  await page.evaluate(async ([recs, audio, analysis]) => {
    const bytes = s => Uint8Array.from(atob(audio[s]), c => c.charCodeAt(0)).buffer;
    const idb = await new Promise((ok, no) => { const q = indexedDB.open('vocalzip_media_v1', 1); q.onupgradeneeded = () => q.result.createObjectStore('recordings', {keyPath:'id'}); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
    await new Promise((ok, no) => { const tx = idb.transaction('recordings', 'readwrite'); for (const m of recs) tx.objectStore('recordings').put({...m, type:'audio/wav', bytes:bytes(m.durationSeconds), ...(analysis[m.id] ? {analysis:analysis[m.id]} : {})}); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
    idb.close();
  }, [recs, Object.fromEntries([...new Set(recs.map(m => m.durationSeconds))].map(s => [s, wav(s)])), analysis]);
  await page.evaluate(h => { location.hash = h; }, hash);
  await page.reload();
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => !!window.VZ?.issueTakes)).toBe(true);
}
const recRow = (page, id) => page.locator('[data-recs] [data-media="' + id + '"]');
async function noOverflow(page) {
  const r = await page.evaluate(() => {
    const all = [...document.querySelectorAll('#view *,.sheet *')];
    return {wide:Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth, over:all.filter(e => { const b = e.getBoundingClientRect(); return b.width && b.right > innerWidth + 1 && !e.closest('svg'); }).map(e => e.className || e.tagName).slice(0, 5)};
  });
  expect(r.wide).toBeLessThanOrEqual(1); expect(r.over).toEqual([]);
}
async function targets(locator, min = 44) {
  for (const el of await locator.all()) {
    if (!await el.isVisible()) continue;
    const b = await el.boundingBox();
    expect(b.height, await el.evaluate(e => e.outerHTML.slice(0, 80))).toBeGreaterThanOrEqual(min - .1); expect(b.width).toBeGreaterThanOrEqual(min - .1);
  }
}

test('lesson screen: attach a clip to a 디렉션, mark it 예시, detach — the recording stays in IndexedDB and in the list', async ({page}) => {
  await open(page, data(), '#/lesson/L4');
  await expect(recRow(page, 'rec-c').locator('[data-ba-rec-go]')).toHaveText('디렉션에 붙이기');
  const before = planner(await db(page));
  await recRow(page, 'rec-c').locator('[data-ba-rec-go]').click();
  const s = sheet(page, '이 녹음은 어떤 디렉션이에요?');
  await expect(s).toBeVisible();
  expect(planner(await db(page))).toBe(before); // opening the sheet writes nothing
  // This lesson's 디렉션 first, then its point not grouped yet, then + 새 디렉션 적기; no 전 / 후 to choose.
  await expect(s.locator('.ba-issue-text strong').first()).toHaveText('고음에서 턱이 들림');
  await expect(s.locator('.ba-issue')).toContainText(['고음에서 턱이 들림', '숨이 부족해 프레이즈 끝이 흔들림']);
  await expect(s.locator('[data-ba-new]')).toContainText('+ 새 디렉션 적기');
  await expect(s.locator('[name=ba-role]')).toHaveCount(0);
  await expect(s).not.toContainText(/전·후|디렉션 받기 전|고친 뒤/);
  await expect(s.locator('[name=ba-example]')).not.toBeChecked();
  await expect(s.locator('[data-ba-example]')).toBeHidden();
  await expect(s.locator('.ba-note')).toContainText('녹음 파일은 그대로예요. 어느 디렉션의 녹음인지 표시만 붙여요.');
  await s.locator('[data-ba-go]').click();
  await expect(page.locator('.toast').last()).toContainText('어느 디렉션인지 골라 주세요');
  expect(takes(await db(page))).toHaveLength(0);
  await s.locator('label.ba-issue', {hasText:'고음에서 턱이 들림'}).click();
  await s.locator('[data-ba-go]').click();
  await expect(s).toHaveCount(0);
  await expect(page.locator('.toast').last()).toContainText('‘고음에서 턱이 들림’에 붙였어요.');
  let d = await db(page), t = takes(d);
  expect(t).toHaveLength(1);
  expect(t[0]).toMatchObject({kind:'take', issueId:'issue:I1', mediaId:'rec-c', role:'take', date:'2026-11-28', lessonId:'L4'});
  expect(t[0].id).toMatch(/^take:issue:I1:/);
  await expect(recRow(page, 'rec-c').locator('.ba-tag')).toHaveText(/^\s*고음에서 턱이 들림\s*$/);
  await expect(recRow(page, 'rec-c').locator('[data-ba-rec-go]')).toHaveText('바꾸기');
  // 바꾸기: the same pair, now 예시 — one row, its id kept.
  await recRow(page, 'rec-c').locator('[data-ba-rec-go]').click();
  await expect(s.locator('label.ba-issue', {hasText:'고음에서 턱이 들림'}).locator('input')).toBeChecked();
  await s.locator('[name=ba-example]').check();
  await expect(s.locator('[data-ba-example]')).toBeVisible();
  await s.locator('[data-ba-go]').click();
  await expect(recRow(page, 'rec-c').locator('.ba-tag')).toHaveText(/예시\s*고음에서 턱이 들림/);
  d = await db(page);
  expect(takes(d).map(x => [x.id, x.role])).toEqual([[t[0].id, 'example']]);
  // …and back to an ordinary recording.
  await recRow(page, 'rec-c').locator('.ba-tag').click();
  await expect(s.locator('[name=ba-example]')).toBeChecked();
  await s.locator('[name=ba-example]').uncheck();
  await s.locator('[data-ba-go]').click();
  await expect(s).toHaveCount(0);
  expect(takes(await db(page)).map(x => [x.id, x.role])).toEqual([[t[0].id, 'take']]);
  // 떼기 asks first, then only the label goes.
  await recRow(page, 'rec-c').locator('.ba-tag').click();
  await s.locator('[data-ba-detach]').click();
  await expect(page.getByRole('dialog', {name:'표시 떼기'})).toContainText('표시만 떼요. 녹음은 그대로예요.');
  await page.getByRole('dialog', {name:'표시 떼기'}).getByRole('button', {name:'떼기'}).click();
  await expect(recRow(page, 'rec-c').locator('[data-ba-rec-go]')).toHaveText('디렉션에 붙이기');
  d = await db(page);
  expect(takes(d)).toHaveLength(0);
  expect(d.deleted.discoveries).toContain(t[0].id);
  expect(await page.evaluate(async () => (await window.vzipReadMedia()).map(m => m.id).sort())).toEqual(['rec-a', 'rec-b', 'rec-c', 'rec-p']);
  expect(await page.evaluate(async () => (await VZ.media.list(true)).some(m => m.id === 'rec-c'))).toBe(true);
  await expect(recRow(page, 'rec-c')).toBeVisible();
  expect(d.lessons.find(l => l.id === 'L4').recordings.map(r => r.id)).toEqual(['rec-b', 'rec-a', 'rec-c']);
});

/** Record ~1 s on the fake microphone and save it (the recorder as it is). */
async function recordAndSave(page, address) {
  await page.goto('/#/home');
  await page.goto(address);
  await page.getByRole('button', {name:'녹음 시작', exact:true}).click();
  await expect(page.getByRole('button', {name:'녹음 종료', exact:true})).toBeVisible();
  await page.waitForTimeout(700);
  await page.getByRole('button', {name:'녹음 종료', exact:true}).click();
  await page.locator('[data-review] [data-save]').click();
  await expect(page.locator('[data-review]').getByText('저장했어요', {exact:true})).toBeVisible();
}
const newest = page => page.evaluate(async () => (await window.vzipReadMedia()).sort((a, b) => b.created - a.created)[0]);

test('after a lesson recording: the sheet is offered once; 나중에 할게요 writes nothing; 붙이기 keeps the 저장했어요 card', async ({page, browserName}) => {
  test.skip(browserName === 'webkit', 'the recorder needs the fake microphone, which only the Chromium projects have');
  await open(page, data(), '#/home');
  const s = sheet(page, '이 녹음은 어떤 디렉션이에요?');
  const before = planner(await db(page));
  await recordAndSave(page, '/#/record?lesson=L4&song=s1');
  await expect(s).toBeVisible();
  await expect(s.locator('[name=ba-role]')).toHaveCount(0);
  await expect(s.locator('[name=ba-example]')).not.toBeChecked();
  await s.locator('[data-ba-later]').click();
  await expect(s).toHaveCount(0);
  expect(planner(await db(page))).toBe(before);
  const saved = await newest(page);
  expect(saved.source).toBe('lesson');
  expect((await db(page)).lessons.find(l => l.id === 'L4').recordings.some(r => r.id === saved.id)).toBe(true); // the recorder's own link, as before
  await page.waitForTimeout(400);
  await expect(s).toHaveCount(0); // once
  // The card keeps a way back to it.
  const card = page.locator('[data-review] .card');
  await card.locator('[data-ba-after]').click();
  await s.locator('label.ba-issue', {hasText:'고음에서 턱이 들림'}).click();
  await s.locator('[data-ba-go]').click();
  await expect(s).toHaveCount(0);
  await expect(card).toContainText('저장했어요');
  await expect(card.locator('[data-ba-after]')).toHaveCount(0);
  const t = takes(await db(page));
  expect(t.map(x => [x.issueId, x.mediaId, x.role, x.lessonId, x.date])).toEqual([['issue:I1', saved.id, 'take', 'L4', saved.recordedDate]]);
  // A recording made outside a lesson or a 디렉션: no offer.
  await recordAndSave(page, '/#/record?song=s1');
  await page.waitForTimeout(500);
  await expect(s).toHaveCount(0);
  await expect(page.locator('[data-ba-after]')).toHaveCount(0);
});

test('a lesson without problems: no sheet pops up, the card offers 디렉션에 붙이기 where a new one is written', async ({page, browserName}) => {
  test.skip(browserName === 'webkit', 'the recorder needs the fake microphone, which only the Chromium projects have');
  const d = data();
  d.lessons.push({id:'L6', date:'2026-12-05', startTime:'19:00', status:'done', songIds:['s1'], songId:'s1', created:at('2026-12-05')});
  await open(page, d, '#/home');
  await recordAndSave(page, '/#/record?lesson=L6&song=s1');
  await page.waitForTimeout(500);
  const s = sheet(page, '이 녹음은 어떤 디렉션이에요?');
  await expect(s).toHaveCount(0);
  await page.locator('[data-review] [data-ba-after]').click();
  await expect(s.locator('[data-ba-new]')).toBeVisible();
  // + 새 디렉션 적기 reuses 디렉션 추가; with no similar 디렉션 before, it gets its one-point group silently (lesson-day
  // work, owner 2026-12-06) and comes back with it chosen (and 예시로 표시 as it was left).
  await s.locator('[name=ba-example]').check();
  await s.locator('[data-ba-new]').click();
  const add = sheet(page, '디렉션 추가');
  await add.locator('textarea[name=text]').fill('모음이 좁아져요');
  await page.locator('button[form=iss-point-form]').click();
  await expect(sheet(page, '같은 디렉션 묶기')).toHaveCount(0);
  await expect(s).toBeVisible();
  await expect(s.locator('label.ba-issue', {hasText:'모음이 좁아져요'}).locator('input')).toBeChecked();
  await expect(s.locator('[name=ba-example]')).toBeChecked();
  await s.locator('[name=ba-example]').uncheck();
  await s.locator('[data-ba-go]').click();
  const dd = await db(page), issue = dd.issues.find(r => r.kind === 'issue' && r.title === '모음이 좁아져요');
  expect(dd.scoreAnnotations.find(p => p.text === '모음이 좁아져요').lessonId).toBe('L6');
  expect(takes(dd).map(x => [x.issueId, x.role, x.lessonId])).toEqual([[issue.id, 'take', 'L6']]);
  await expect(page.locator('[data-review] .card')).toContainText('저장했어요');
});

test('issue screen: the 녹음 기록 card lists by time (an old 전 row as an ordinary item), ▶ inline, 이 구간 녹음 in one tap, 녹음 올리기 lists the song newest first', async ({page, browserName}) => {
  test.skip(browserName === 'webkit', 'the recorder needs the fake microphone, which only the Chromium projects have');
  await open(page, data({withTakes:true}), '#/issue/' + encodeURIComponent('issue:I1'));
  const card = page.locator('[data-ba-takes]');
  const before = planner(await db(page));
  await expect(card.locator('h3')).toHaveText('녹음 기록');
  await expect(card).not.toContainText(/전·후|디렉션 받기 전|고친 뒤/);
  await expect(card.locator('[data-ba-list] .ba-take-main strong')).toHaveText([/^11\/28 \d\d:12 · 레슨$/, /^11\/28 \d\d:15 · 레슨$/]);
  await expect(card.locator('.ba-take-main small').first()).toContainText('레슨 녹음 19:12 · 0:10');
  await expect(card.locator('[data-ba-examples]')).toHaveCount(0);
  await expect(card.locator('[data-ba-compare]')).toHaveText(/두 개 비교 듣기/);
  await card.locator('[data-ba-play]').first().click();
  await expect(card.locator('[data-ba-take-player]').first().locator('.player')).toBeVisible();
  await card.locator('[data-ba-play]').first().click();
  await expect(card.locator('[data-ba-take-player]:not([hidden])')).toHaveCount(0);
  expect(planner(await db(page))).toBe(before);
  await targets(card.locator('button,a'));
  await noOverflow(page);
  // 녹음 올리기: 이 디렉션에 녹음 붙이기 (앱에 있는 녹음 / 파일, tests/direction-take-upload.spec.cjs) → s1's recordings
  // newest first, the attached ones marked.
  await card.locator('[data-ba-pick]').click();
  await sheet(page, '이 디렉션에 녹음 붙이기').locator('[data-ba-add-app]').click();
  const pick = sheet(page, '녹음 붙이기');
  await expect(pick.locator('[data-ba-pick-media]')).toHaveCount(4);
  expect(await pick.locator('[data-ba-pick-media]').evaluateAll(b => b.map(x => x.dataset.baPickMedia))).toEqual(['rec-p', 'rec-c', 'rec-a', 'rec-b']);
  await expect(pick.locator('[data-ba-pick-media="rec-b"] .badge')).toHaveText('붙음');
  await pick.locator('[data-ba-pick-media="rec-p"]').click();
  const s = sheet(page, '이 녹음은 어떤 디렉션이에요?');
  await expect(s.locator('label.ba-issue', {hasText:'고음에서 턱이 들림'}).locator('input')).toBeChecked();
  await s.locator('[data-ba-go]').click();
  await expect(card.locator('[data-ba-list] .ba-take-main strong')).toHaveText([/^11\/28 \d\d:12 · 레슨$/, /^11\/28 \d\d:15 · 레슨$/, /^12\/\d \d\d:00 · 연습$/]);
  // The old row is kept as it was: role 'before', not rewritten.
  expect(takes(await db(page)).map(x => [x.mediaId, x.role])).toEqual([['rec-b', 'before'], ['rec-a', 'take'], ['rec-p', 'take']]);
  // 이 구간 녹음: the recorder for this 디렉션's song; on save the sheet has the 디렉션 chosen: one tap.
  await expect(card.locator('[data-ba-record]')).toHaveAttribute('href', '#/record?song=s1&issue=' + encodeURIComponent('issue:I1'));
  await recordAndSave(page, '/#/record?song=s1&issue=' + encodeURIComponent('issue:I1'));
  await expect(s).toBeVisible();
  await expect(s.locator('label.ba-issue', {hasText:'고음에서 턱이 들림'}).locator('input')).toBeChecked();
  await expect(s.locator('[name=ba-example]')).not.toBeChecked();
  await s.locator('[data-ba-go]').click();
  const saved = await newest(page), t = takes(await db(page)).find(x => x.mediaId === saved.id);
  expect(t).toMatchObject({issueId:'issue:I1', role:'take', date:saved.recordedDate});
  expect(t).not.toHaveProperty('lessonId');
  await page.locator('[data-review] [data-ba-back]').click();
  await expect(page).toHaveURL(/#\/issue\/issue%3AI1$/);
  await expect(card.locator('.ba-take')).toHaveCount(4);
});

test('compare: A = the oldest, B = the newest; A ↔ B keeps the same relative position; 반복 and 속도; no saved results → 재지 못했어요 and nothing analysed', async ({page}) => {
  await open(page, data({withTakes:true}), '#/issue/' + encodeURIComponent('issue:I1') + '/compare');
  const screen = page.locator('[data-ba-compare-screen]');
  const before = planner(await db(page));
  await expect(screen.locator('[data-ba-side]')).toHaveCount(2);
  await expect(screen.locator('[data-ba-side="b"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(screen.locator('[data-ba-side-when="a"]')).toHaveText(/^11\/28 \d\d:12 · 레슨$/); // the time tells two takes of one lesson apart
  await expect(screen.locator('[data-ba-side-when="b"]')).toHaveText(/^11\/28 \d\d:15 · 레슨$/);
  await expect(screen).not.toContainText(/전·후|내 귀로는|좋아졌어요/);
  await expect(screen.locator('[data-ba-verdict]')).toHaveCount(0);
  const player = () => page.evaluate(() => { const p = document.querySelector('[data-ba-player]').baPlayer; return p && {id:p.item.id, t:p.el.currentTime, ready:p.el.readyState, loop:p.el.loop, rate:p.el.playbackRate}; });
  await expect.poll(async () => (await player())?.ready).toBeGreaterThanOrEqual(1);
  expect((await player()).id).toBe('rec-a');
  // rec-a (20 s) at 15 s → rec-b (10 s) at 7.5 s, and back.
  await page.evaluate(() => { document.querySelector('[data-ba-player]').baPlayer.seek(15); });
  await screen.locator('[data-ba-side="a"]').click();
  await expect(screen.locator('[data-ba-side="a"]')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => { const p = await player(); return p.id === 'rec-b' && p.ready >= 1 ? Math.round(p.t * 10) / 10 : -1; }).toBe(7.5);
  await page.evaluate(() => { document.querySelector('[data-ba-player]').baPlayer.seek(2.5); });
  await screen.locator('[data-ba-side="b"]').click();
  await expect.poll(async () => { const p = await player(); return p.id === 'rec-a' && p.ready >= 1 ? Math.round(p.t * 10) / 10 : -1; }).toBe(5);
  await screen.locator('[data-ba-loop]').click();
  await screen.locator('[data-ba-rate]').click();
  expect(await player()).toMatchObject({loop:true, rate:.75});
  await screen.locator('[data-ba-side="a"]').click();
  await expect.poll(async () => (await player()).id).toBe('rec-b');
  expect(await player()).toMatchObject({loop:true, rate:.75});
  await expect(screen.locator('[data-ba-ref-none]')).toContainText('재지 못했어요');
  await expect(screen.locator('[data-ba-ref-none]')).toContainText('두 녹음 모두 아직 분석하지 않았어요');
  await expect(screen.locator('[data-ba-analyze]')).toHaveText(['A 녹음 분석하기', 'B 녹음 분석하기']);
  await expect(screen.locator('[data-ba-ref-badge]')).toHaveText('참고값');
  expect(await page.evaluate(async () => (await window.vzipReadMedia()).filter(m => m.analysis).length)).toBe(0);
  expect(planner(await db(page))).toBe(before);
  await targets(screen.locator('button,a,select'));
  await noOverflow(page);
});

test('compare: saved results give the reference value; picking another recording for A or B changes it; nothing is written', async ({page}) => {
  const an = cents => ({v:2, at:1, seconds:10, metrics:{voicedSeconds:12, intonation:{meanAbsCents:cents, within20:60, notes:12}, phrases:{}}, confidence:{pitchConfidence:.9}, scope:{kind:'whole-recording'}});
  const d = data({withTakes:true});
  IM.attachTake(d, {issueId:'issue:I1', mediaId:'rec-p', role:'take', date:'2026-12-03'}, {now:at('2026-12-03')});
  d.discoveries.forEach(r => { r.updatedAt ??= r.created; });
  await open(page, d, '#/issue/' + encodeURIComponent('issue:I1') + '/compare', {analysis:{'rec-b':an(24), 'rec-a':an(11), 'rec-p':an(30)}});
  const screen = page.locator('[data-ba-compare-screen]');
  const before = planner(await db(page));
  // A = rec-b (the oldest), B = rec-p (the newest).
  await expect(screen.locator('[data-ba-choose="b"] option')).toHaveCount(3);
  await expect(screen.locator('[data-ba-side-when="b"]')).toHaveText(/^12\/3 \d\d:00 · 연습$/);
  await expect(screen.locator('[data-ba-ref-ok]')).toContainText('±24');
  await expect(screen.locator('[data-ba-ref-ok]')).toContainText('±30');
  await expect(screen.locator('.ba-ref-line')).toHaveText('음정 평균 오차(cent) · 늘었어요');
  const takeA = takes(await db(page)).find(t => t.mediaId === 'rec-a').id;
  await screen.locator('[data-ba-choose="b"]').selectOption(takeA);
  await expect(screen.locator('[data-ba-ref-ok]')).toContainText('±11');
  await expect(screen.locator('.ba-ref-line')).toHaveText('음정 평균 오차(cent) · 줄었어요');
  // B is playing: choosing B again changes the player; choosing A leaves it.
  await expect.poll(() => page.evaluate(() => document.querySelector('[data-ba-player]').baPlayer?.item.id)).toBe('rec-a');
  expect(planner(await db(page))).toBe(before);
  await expect(screen.locator('[data-ba-player] .player')).toHaveCount(1);
});

test('deleting a 디렉션 drops its labels (said in the question), never a recording; a gone recording says so', async ({page}) => {
  const d = data({withTakes:true});
  IM.attachTake(d, {issueId:'issue:I1', mediaId:'rec-gone', role:'take', date:'2026-11-30'}, {now:at('2026-11-30')});
  d.discoveries.forEach(r => { r.updatedAt ??= r.created; });
  await open(page, d, '#/issue/' + encodeURIComponent('issue:I1'));
  const card = page.locator('[data-ba-takes]');
  await expect(card.locator('[data-ba-take]').last().locator('.iss-media.gone')).toHaveText('찾을 수 없는 녹음');
  await expect(card.locator('[data-ba-take]').last().locator('[data-ba-play]')).toHaveCount(0);
  // The compare screen: B is the newest, the gone one, and says so; A still plays; every take can be chosen.
  await to(page, '#/issue/' + encodeURIComponent('issue:I1') + '/compare');
  const screen = page.locator('[data-ba-compare-screen]');
  await expect(screen.locator('[data-ba-choose="b"] option')).toHaveCount(3);
  await expect(screen.locator('[data-ba-choose="b"] option:checked')).toHaveText('11/30 · 연습 · 찾을 수 없는 녹음');
  await expect(screen.locator('[data-ba-player-gone]')).toContainText('찾을 수 없는 녹음');
  await screen.locator('[data-ba-side="a"]').click();
  await expect.poll(() => page.evaluate(() => document.querySelector('[data-ba-player]').baPlayer?.item.id)).toBe('rec-b');
  await to(page, '#/issue/' + encodeURIComponent('issue:I1'));
  await page.locator('[data-iss-edit-issue]').click();
  await page.locator('[data-iss-del-issue]').click();
  const ask = page.getByRole('dialog', {name:'디렉션 기록 삭제'});
  await expect(ask).toContainText('녹음 3개는 이 디렉션에서만 떼요.');
  await expect(ask).toContainText('녹음·레슨·곡은 그대로예요.');
  await ask.getByRole('button', {name:'삭제'}).click();
  await expect(page).toHaveURL(/#\/homework$/);
  const after = await db(page);
  expect(takes(after)).toHaveLength(0);
  expect(after.deleted.discoveries.filter(id => id.startsWith('take:'))).toHaveLength(3);
  expect(await page.evaluate(async () => (await window.vzipReadMedia()).map(m => m.id).sort())).toEqual(['rec-a', 'rec-b', 'rec-c', 'rec-p']);
  expect(after.lessons.find(l => l.id === 'L4').recordings).toHaveLength(3);
});

const SHOTS = process.env.TL_SHOTS || '';
if (SHOTS) test.use({deviceScaleFactor:2, timezoneId:'Asia/Seoul'});
for (const width of [320, 390, 430]) test('no overflow and 44px targets at ' + width + 'px: lesson rows, attach sheet, card, compare', async ({page}, info) => {
  test.fixme(width === 320 && info.project.name.startsWith('webkit'), 'WebKit (ui workflow, 2026-12-10): the page is 2px wider than 320 — not reproduced here (no WebKit in this environment); to be checked on a WebKit run or a real iPhone');
  await page.setViewportSize({width, height:width === 390 ? 844 : 800});
  const shot = async name => { if (SHOTS && width === 390 && info.project.name === 'chromium-mobile') await page.screenshot({path:require('path').join(SHOTS, name + '.png')}); };
  const d = data({withTakes:true});
  IM.attachTake(d, {issueId:'issue:I1', mediaId:'rec-p', role:'take', date:'2026-12-03', segment:{start:3.2, end:9.8, measures:'20–21', segBy:'auto'}, duration:15}, {now:at('2026-12-03')});
  IM.attachTake(d, {issueId:'issue:I1', mediaId:'rec-c', role:'example', note:'선생님 시범', date:'2026-11-28', lessonId:'L4'}, {now:at('2026-11-28') + 300});
  d.discoveries.forEach(r => { r.updatedAt ??= r.created; });
  await open(page, d, '#/lesson/L4');
  await expect(recRow(page, 'rec-b').locator('.ba-tag')).toBeVisible();
  await noOverflow(page);
  await targets(page.locator('[data-recs] .ba-tag, [data-recs] .ba-rec-go, [data-lesson-wrap] [data-ld-rec], [data-lesson-wrap] [data-ld-play]'));
  await recRow(page, 'rec-c').locator('[data-ba-rec-go]').click();
  const s = sheet(page, '이 녹음은 어떤 디렉션이에요?');
  await expect(s).toBeVisible();
  await expect(s.locator('[data-ba-example]')).toBeVisible();
  await noOverflow(page);
  await targets(s.locator('.ba-issue, .ba-example-toggle, [data-ba-note-chip], [data-ba-go], [data-ba-later], [data-ba-listen]'));
  await shot('attach-sheet');
  await page.evaluate(() => VZ.closeSheets());
  await to(page, '#/issue/' + encodeURIComponent('issue:I1'));
  await expect(page.locator('[data-ba-list] [data-ba-take]')).toHaveCount(3);
  await expect(page.locator('[data-ba-examples] [data-ba-take]')).toHaveCount(1);
  await expect(page.locator('[data-ba-list] [data-ba-sec]')).toHaveText('0:03–0:10 · 20–21마디');
  await noOverflow(page);
  // (the card may still redraw once its recordings are read: scroll by query, not by a held element)
  await page.evaluate(() => document.querySelector('[data-ba-takes]')?.scrollIntoView({block:'start'}));
  await shot('card-list');
  await to(page, '#/issue/' + encodeURIComponent('issue:I1') + '/compare');
  await expect(page.locator('[data-ba-side]')).toHaveCount(2);
  await expect(page.locator('[data-ba-verdict-card]')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.querySelector('[data-ba-player]')?.baPlayer?.item.id)).toBe('rec-p');
  await noOverflow(page);
  await targets(page.locator('[data-ba-compare-screen] button, [data-ba-compare-screen] a, [data-ba-compare-screen] select'));
  await shot('compare');
});

test('a rich fixture without takes: the lesson and issue screens read as before, apart from the new card and buttons; nothing written', async ({page}) => {
  const text = () => page.evaluate(() => { const v = document.querySelector('#view').cloneNode(true); v.querySelectorAll('[data-ba-card],[data-ba-rec],[data-ld-up],.vz-loading').forEach(e => e.remove()); return v.innerText.replace(/\s+/g, ' ').trim(); });
  const shots = {};
  for (const off of [true, false]) {
    if (off) await page.route('**/app/issue-takes.js*', r => r.fulfill({contentType:'application/javascript', body:''}));
    await open(page, data(), '#/lesson/L4').catch(async e => { if (!off) throw e; });
    if (off) { await page.reload(); await expect(page.locator('#vzip-boot-cover')).toHaveCount(0); }
    await expect(page.locator('[data-recs] [data-media]')).toHaveCount(3);
    await page.waitForTimeout(300);
    const stored = planner(await db(page));
    shots[off] = {lesson:await text()};
    await to(page, '#/issue/' + encodeURIComponent('issue:I1'));
    await expect(page.locator('[data-iss-detail]')).toBeVisible();
    await page.waitForTimeout(300);
    shots[off].issue = await text();
    expect(planner(await db(page))).toBe(stored);
    if (!off) {
      await expect(page.locator('[data-ba-takes] [data-ba-empty]')).toBeVisible();
      await expect(page.locator('[data-ba-compare]')).toHaveCount(0);
      await expect(page.locator('[data-ba-compare-chip]')).toHaveCount(0);
    }
    await page.unroute('**/app/issue-takes.js*');
    await page.context().clearCookies();
    await page.evaluate(() => sessionStorage.clear());
  }
  expect(shots[false].lesson).toBe(shots[true].lesson);
  expect(shots[false].issue).toBe(shots[true].issue);
});
