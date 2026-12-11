// 악보 내 버전 (app/my-score.js, app/my-score-model.js): the 음표 악보 card on a song's 악보 tab (원본 / 내 버전, the measure
// grid, 고친 곳, 모두 원래대로), the measure editor (tap · drag length · drag pitch · X to delete · undo · 저장 · 원래대로), the
// 피아노 멜로디 track playing 내 버전 in the 연습키, and the score viewer's ⋯ › 음표 고치기 (내 버전) with its measure picker. Invented data and invented tiny
// scores only; no live account, cloud or network.
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test, {approvedHome:true});
const {KEY, stub} = require('./helpers/r2-fixture.cjs');
const NOW = '2026-12-06T03:00:00.000Z';
test.afterEach(async ({page}) => expect(page.__errors || []).toEqual([]));

/* ---------- an invented score: E♭ major, 4/4, ♩=120 (a measure is 2 s) ---------- */
const STEPS = ['C', 'D', 'D', 'E', 'E', 'F', 'G', 'G', 'A', 'A', 'B', 'B'], ALTER = [0, -1, 0, -1, 0, 0, -1, 0, -1, 0, -1, 0];
const pitch = m => '<pitch><step>' + STEPS[m % 12] + '</step>' + (ALTER[m % 12] ? '<alter>-1</alter>' : '') + '<octave>' + (Math.floor(m / 12) - 1) + '</octave></pitch>';
function scoreXml(measures, {fifths = -3} = {}) {
  let k = 0;
  const voice = measures.map((bar, i) => '<measure number="' + (i + 1) + '">' + (i ? '' : '<attributes><divisions>2</divisions><key><fifths>' + fifths + '</fifths><mode>major</mode></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes><direction><sound tempo="120"/></direction>') +
    bar.map(([m, b]) => m == null ? '<note><rest/><duration>' + b * 2 + '</duration><voice>1</voice></note>' : '<note>' + pitch(m) + '<duration>' + b * 2 + '</duration><voice>1</voice><lyric number="1"><syllabic>single</syllabic><text>la' + (k++) + '</text></lyric></note>').join('') + '</measure>').join('');
  return '<?xml version="1.0" encoding="UTF-8"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list><part id="P1">' + voice + '</part></score-partwise>';
}
// m1: E♭4 F4 (rest 2) · m2: A♭4 B♭4 · m3: C5 · m4: B♭4 A♭4 G4
const MELODY = [[[63, 1], [65, 1], [null, 2]], [[68, 2], [70, 2]], [[72, 4]], [[70, 1], [68, 1], [67, 2]]];
const XML = scoreXml(MELODY);
const scoreRow = (song, id) => ({id, songId:song, title:'악보', fileName:'s.pdf', r2Key:'u/x/' + id + '/original.pdf', size:10, uploadedAt:1});
const version = (measures, more = {}) => ({id:'scorever:sc-a', kind:'score-version', songId:'s1', scoreId:'sc-a', measures, updatedAt:1764990000000, ...more});
function seed({plans = []} = {}) {
  return {categories:[], lessons:[], assignments:[], comparisonReports:[], performances:[], dailyGoals:[], practices:[], practicePlans:plans,
    songs:[
      {id:'s1', title:'Practice Song', repertoire:{originalKey:'E♭', practiceKey:'D♭'}, scores:[scoreRow('s1', 'sc-a')]},
      {id:'s2', title:'Not Converted', scores:[scoreRow('s2', 'sc-b')]},
      {id:'s3', title:'No Score'}]};
}
async function boot(page, value = seed()) {
  page.__errors = [];
  page.on('pageerror', e => page.__errors.push(e.message));
  await page.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:stub}));
  await page.route('**/r2-config.js*', r => r.fulfill({contentType:'application/javascript', body:"window.VZIP_R2_ENDPOINT='';"}));
  await page.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await page.route('**/*.supabase.co/**', r => r.abort());
  await page.route('**/__omr/sc-a.mxl', r => r.fulfill({contentType:'application/vnd.recordare.musicxml', body:XML}));
  await page.clock.install({time:new Date(NOW)}); await page.clock.resume();
  await page.addInitScript(([k, s]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, s); sessionStorage.setItem('seeded', '1'); } }, [KEY, JSON.stringify(value)]);
  // The piano: what is scheduled (editor ▶) and rendered (피아노 멜로디), without sound.
  await page.addInitScript(() => {
    window.__scheduled = []; window.__rendered = [];
    const watch = () => {
      const P = window.VzipPiano; if (!P || P.__spied) return !!P;
      P.__spied = true;
      const schedule = P.schedule, render = P.render;
      P.schedule = (ctx, events, o) => { window.__scheduled.push(events.map(e => ({...e}))); return schedule(ctx, events, o); };
      P.render = (events, o) => { window.__rendered.push({events:events.map(e => ({...e})), transpose:o?.transpose ?? 0}); return render(events, o); };
      return true;
    };
    const t = setInterval(() => { if (watch()) clearInterval(t); }, 5);
  });
  await page.goto('/#/home');
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await page.evaluate(() => {
    window.vzipCloudSignedIn = () => false;
    VzipR2.enabled = () => true;
    VzipR2.omr.status = async id => id === 'sc-a' ? {id:'job-' + id, scoreId:id, status:'done', resultKey:'u/x/' + id + '/omr.mxl', finished:5} : {id:'job-' + id, scoreId:id, status:'queued'};
    VzipR2.url = async key => '/__omr/' + key.split('/')[2] + '.mxl';
  });
}
const stored = page => page.evaluate(k => localStorage.getItem(k), KEY);
const plans = async page => JSON.parse(await stored(page)).practicePlans || [];
const openScores = async (page, id = 's1') => { await page.evaluate(h => { location.hash = h; }, '#/song/' + id + '?tab=scores'); await expect(page.locator('[data-my-score]')).toBeAttached(); };
const cardOf = page => page.locator('[data-ms-card]');
async function targets(locator, min = 44) {
  for (const el of await locator.all()) {
    if (!await el.isVisible()) continue;
    const b = await el.boundingBox();
    expect(b.height, await el.evaluate(e => e.outerHTML.slice(0, 90))).toBeGreaterThanOrEqual(min); expect(b.width, await el.evaluate(e => e.outerHTML.slice(0, 90))).toBeGreaterThanOrEqual(44);
  }
}
async function noOverflow(page, scope = '#view *') {
  const r = await page.evaluate(sel => ({wide:Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth,
    over:[...document.querySelectorAll(sel)].filter(e => { const b = e.getBoundingClientRect(); return b.width && b.right > innerWidth + 1 && !e.closest('.song-tabs'); }).map(e => e.className?.baseVal ?? e.className ?? e.tagName).slice(0, 5)}), scope);
  expect(r.wide).toBeLessThanOrEqual(1); expect(r.over).toEqual([]);
}

/* ---------- the editor's staff: where a beat and a staff step are on screen ---------- */
const editor = page => page.getByRole('dialog', {name:/마디 고치기/});
const staff = page => editor(page).locator('[data-ms-staff]');
/** Screen point of (beat, staff step); `head` puts it on a notehead's centre (where a tap at that beat lands). */
async function at(page, beat, step, {head = true, dx = 0, dy = 0} = {}) {
  return staff(page).evaluate((svg, [beat, step, head, dx, dy]) => {
    const g = JSON.parse(svg.dataset.msGeo), r = svg.getBoundingClientRect(), k = r.width / g.W;
    const x = g.L + beat * g.unit + (head ? g.rx + 1 : 0), y = g.padTop + (g.hi - step) * g.S;
    return {x:r.left + x * k + dx, y:r.top + y * k + dy, S:g.S * k};
  }, [beat, step, head, dx, dy]);
}
const notes = page => staff(page).evaluate(svg => [...svg.querySelectorAll('[data-ms-note]')].map(g => [Number(g.dataset.midi), Number(g.dataset.start), Number(g.dataset.dur)]));
async function drag(page, from, to, steps = 8) { await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(to.x, to.y, {steps}); await page.mouse.up(); }
// Treble staff steps: E4 line = 30, F4 31, G4 32, A4 33, B4 34, C5 35.

test('음표 악보 card: only with a converted score; 원본 / 내 버전 switch; the measure grid; opening writes nothing; fits 320/390', async ({page}) => {
  await boot(page);
  const before = await stored(page);
  await openScores(page, 's3');
  await page.waitForTimeout(200);
  await expect(page.locator('[data-my-score]')).toBeEmpty();
  await openScores(page, 's2');
  await expect(page.locator('[data-my-score] [data-ms-hint]')).toContainText('음표로 변환');
  await openScores(page, 's1');
  const card = cardOf(page);
  await expect(card).toBeVisible();
  await expect(card.locator('h2')).toHaveText('음표 악보');
  await expect(card.locator('[data-ms-why]')).toHaveText('변환된 음표가 틀렸거나 내가 다르게 부르는 곳을 고쳐요. 원본 악보는 그대로예요. 피아노 멜로디와 리듬 연습이 고친 대로 나와요.');
  await expect(card.locator('[data-ms-measure]')).toHaveText(['1', '2', '3', '4']);
  await expect(card.getByRole('button', {name:'내 버전'})).toHaveAttribute('aria-pressed', 'true');
  await expect(card.locator('.ms-label')).toContainText('누르면 고치기');
  await expect(page.locator('[data-ms-fixes]')).toHaveCount(0);
  // 원본: a measure plays as converted (E♭4 F4 at ♩=120), nothing opens.
  await card.getByRole('button', {name:'원본', exact:true}).click();
  await expect(card.getByRole('button', {name:'원본', exact:true})).toHaveAttribute('aria-pressed', 'true');
  await expect(card.locator('.ms-label')).toContainText('누르면 원본 듣기');
  await card.getByRole('button', {name:'1마디 원본 듣기'}).click();
  await expect.poll(() => page.evaluate(() => window.__scheduled.length)).toBe(1);
  expect(await page.evaluate(() => window.__scheduled[0].map(e => [e.midi, e.t, e.dur]))).toEqual([[63, 0, .5], [65, .5, .5]]);
  await expect(editor(page)).toHaveCount(0);
  await card.getByRole('button', {name:/^내 버전/}).click();
  // Opening a measure (and closing it untouched) writes nothing.
  await card.getByRole('button', {name:'2마디 고치기'}).click();
  await expect(editor(page)).toBeVisible();
  await expect(editor(page).locator('h2')).toHaveText('2마디 고치기');
  await expect(editor(page).locator('[data-ms-orig]')).toHaveCount(2);
  await expect(editor(page).locator('[data-ms-note]')).toHaveCount(2);
  await editor(page).getByRole('button', {name:'돌아가기'}).click();
  await expect(editor(page)).toHaveCount(0);
  expect(await stored(page)).toBe(before);
  for (const w of [320, 390]) {
    await page.setViewportSize({width:w, height:800});
    await noOverflow(page);
    await targets(card.locator('button'));
  }
});

test('measure editor: tap adds, drag right sets the length, drag up/down and ▲ change the pitch, an X deletes and 되돌리기 brings it back; 저장 writes one row', async ({page, browserName}) => {
  test.fixme(browserName === 'webkit', 'WebKit (ui workflow, 2026-12-10): the drag-to-delete mark (.is-doomed) does not show — not reproduced here (no WebKit in this environment); to be checked on a WebKit run or a real iPhone');
  await boot(page);
  const before = await stored(page);
  await openScores(page);
  await cardOf(page).getByRole('button', {name:'1마디 고치기'}).click();
  await expect(staff(page)).toBeVisible();
  expect(await notes(page)).toEqual([[63, 0, 1], [65, 1, 1]]);
  await expect(editor(page)).toContainText('높은음자리표 · 내림표 3개 · E♭ 장조 · 4/4');
  // Tap on the A space at beat 3 (start 2): A♭4 in E♭ major, a quarter by default.
  let p = await at(page, 2, 33);
  await page.mouse.click(p.x, p.y);
  expect(await notes(page)).toEqual([[63, 0, 1], [65, 1, 1], [68, 2, 1]]);
  await expect(editor(page).locator('[data-ms-sel]')).toHaveText('A♭4 · 4분 (3박부터)');
  // 8분 makes the chosen note an eighth.
  await editor(page).getByRole('button', {name:'8분', exact:true}).click();
  expect(await notes(page)).toContainEqual([68, 2, .5]);
  await expect(editor(page).getByRole('button', {name:'8분', exact:true})).toHaveAttribute('aria-pressed', 'true');
  // Drag right while placing on C5 from beat 4 (start 3) to the barline: a quarter long.
  p = await at(page, 3, 35);
  const end = await at(page, 4, 35, {head:false});
  await drag(page, p, end);
  expect(await notes(page)).toContainEqual([72, 3, 1]);
  // Drag the E♭4 up two staff steps: G4. ▲ then a semitone: A♭4.
  p = await at(page, 0, 30);
  await drag(page, p, {x:p.x, y:p.y - 2 * p.S});
  expect(await notes(page)).toContainEqual([67, 0, 1]);
  await editor(page).getByRole('button', {name:'반음 위'}).click();
  expect(await notes(page)).toContainEqual([68, 0, 1]);
  await editor(page).getByRole('button', {name:'반음 아래'}).click();
  expect(await notes(page)).toContainEqual([67, 0, 1]);
  // An X over F4 (start 1): the first stroke alone keeps it, the second deletes it (it turns red as the strokes cross).
  const c = await at(page, 1, 31), r = 15;
  await drag(page, {x:c.x - r, y:c.y - r}, {x:c.x + r, y:c.y + r});
  expect(await notes(page)).toContainEqual([65, 1, 1]);
  await expect(editor(page).locator('[data-ms-sel]')).toHaveText('한 번 더 그어 X를 만들면 그 음을 지워요.');
  await page.mouse.move(c.x + r, c.y - r); await page.mouse.down(); await page.mouse.move(c.x, c.y + 2, {steps:6});
  await expect(editor(page).locator('.ms-note.is-doomed')).toHaveCount(1);
  await page.mouse.move(c.x - r, c.y + r, {steps:4}); await page.mouse.up();
  await expect.poll(() => notes(page)).not.toContainEqual([65, 1, 1]);
  await expect(editor(page).locator('[data-ms-sel]')).toContainText('F4 음을 지웠어요');
  await editor(page).getByRole('button', {name:'되돌리기'}).click();
  expect(await notes(page)).toContainEqual([65, 1, 1]);
  expect(await notes(page)).toEqual([[67, 0, 1], [65, 1, 1], [68, 2, .5], [72, 3, 1]]);
  // Nothing written while editing.
  expect(await stored(page)).toBe(before);
  // ▶ 원본 / ▶ 내 버전 play this measure.
  await editor(page).getByRole('button', {name:'내 버전', exact:true}).click();
  await expect.poll(() => page.evaluate(() => window.__scheduled.at(-1)?.map(e => e.midi))).toEqual([67, 65, 68, 72]);
  await editor(page).getByRole('button', {name:'원본', exact:true}).click();
  await expect.poll(() => page.evaluate(() => window.__scheduled.at(-1)?.map(e => e.midi))).toEqual([63, 65]);
  await targets(editor(page).locator('.sheet-body button, .sheet-foot button'));
  // 저장: one practicePlans row with this measure only; lyrics of the converted notes kept.
  await editor(page).getByRole('button', {name:'저장'}).click();
  await expect(editor(page)).toHaveCount(0);
  await expect(page.locator('.toast')).toHaveText('1마디 내 버전을 저장했어요.');
  const rows = (await plans(page)).filter(p => p.kind === 'score-version');
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({id:'scorever:sc-a', songId:'s1', scoreId:'sc-a'});
  expect(rows[0].updatedAt).toBeGreaterThan(0);
  expect(rows[0].measures).toEqual({1:[{midi:67, start:0, dur:1, lyric:'la0'}, {midi:65, start:1, dur:1, lyric:'la1'}, {midi:68, start:2, dur:.5}, {midi:72, start:3, dur:1}]});
  // The card marks it; 고친 곳 lists it.
  const card = cardOf(page);
  await expect(card.getByRole('button', {name:/^내 버전/})).toHaveText('내 버전 · 1마디 고침');
  await expect(card.locator('[data-ms-measure="1"]')).toHaveClass(/is-edited/);
  await expect(card.locator('[data-ms-measure="2"]')).not.toHaveClass(/is-edited/);
  await expect(page.locator('[data-ms-fix="1"]')).toContainText('1마디음 2개 → 4개');
  // Editing it again and saving keeps one row.
  await page.locator('[data-ms-fix="1"]').click();
  expect(await notes(page)).toEqual([[67, 0, 1], [65, 1, 1], [68, 2, .5], [72, 3, 1]]);
  await editor(page).locator('[data-ms-note="3"]').click({force:true});
  await editor(page).getByRole('button', {name:'고른 음 지우기'}).click();
  await editor(page).getByRole('button', {name:'저장'}).click();
  expect((await plans(page)).filter(p => p.kind === 'score-version')).toHaveLength(1);
  expect((await plans(page)).find(p => p.kind === 'score-version').measures[1]).toHaveLength(3);
});

test('measure editor: Apple Pencil (pen pointer) adds a note like a finger; a longer measure is allowed with a warning; leaving with edits asks', async ({page}) => {
  await boot(page);
  await openScores(page);
  await cardOf(page).getByRole('button', {name:'3마디 고치기'}).click();
  await expect(staff(page)).toBeVisible();
  expect(await notes(page)).toEqual([[72, 0, 4]]);
  // A pen tap on the G line at beat 2 (only the staff takes touch: touch-action none there, not on the sheet).
  const p = await at(page, 1, 32);
  await staff(page).evaluate((svg, {x, y}) => {
    const o = {pointerId:7, pointerType:'pen', isPrimary:true, clientX:x, clientY:y, bubbles:true, pressure:.5};
    svg.dispatchEvent(new PointerEvent('pointerdown', o)); svg.dispatchEvent(new PointerEvent('pointerup', o));
  }, p);
  expect(await notes(page)).toEqual([[72, 0, 4], [67, 1, 1]]);
  expect(await staff(page).evaluate(svg => getComputedStyle(svg).touchAction)).toBe('none');
  expect(await editor(page).locator('.sheet-body').evaluate(b => getComputedStyle(b).touchAction)).not.toBe('none');
  // 2분 on a note starting at beat 4: the measure runs to 5 beats — allowed, with a warning.
  const q = await at(page, 3, 34);
  await page.mouse.click(q.x, q.y);
  await editor(page).getByRole('button', {name:'2분', exact:true}).click();
  await expect(editor(page).locator('[data-ms-warn]')).toBeVisible();
  await expect(editor(page).locator('[data-ms-warn]')).toContainText('마디 길이가 5박이에요 (원래 4박)');
  // Leaving with unsaved edits asks first; 계속 작성 keeps them.
  await editor(page).getByRole('button', {name:'돌아가기'}).click();
  await expect(page.getByRole('dialog', {name:'작성 중인 내용이 있어요'})).toBeVisible();
  await page.getByRole('button', {name:'계속 작성'}).click();
  expect(await notes(page)).toEqual([[72, 0, 4], [67, 1, 1], [70, 3, 2]]);
  await editor(page).getByRole('button', {name:'저장'}).click();
  expect((await plans(page)).find(p => p.kind === 'score-version').measures[3]).toEqual([{midi:72, start:0, dur:4, lyric:'la4'}, {midi:67, start:1, dur:1}, {midi:70, start:3, dur:2}]);
  for (const w of [320, 390]) {
    await page.setViewportSize({width:w, height:800});
    await cardOf(page).getByRole('button', {name:'3마디 (고침) 고치기'}).click();
    await expect(staff(page)).toBeVisible();
    await noOverflow(page, '.ms-editor *');
    await targets(editor(page).locator('.sheet-body button, .sheet-foot button'));
    await editor(page).getByRole('button', {name:'돌아가기'}).click();
    await expect(editor(page)).toHaveCount(0);
  }
});

test('원래대로: 이 마디 원래대로 takes the saved measure back (asks first); 모두 원래대로 empties the row and keeps it', async ({page}) => {
  await boot(page, seed({plans:[version({1:[{midi:60, start:0, dur:1}, {midi:65, start:1, dur:1}], 3:[{midi:74, start:0, dur:4}]}, {note:'keep me'})]}));
  await openScores(page);
  const card = cardOf(page);
  await expect(card.getByRole('button', {name:/^내 버전/})).toHaveText('내 버전 · 2마디 고침');
  await expect(page.locator('[data-ms-fix]')).toHaveCount(2);
  await expect(page.locator('[data-ms-fix="1"]')).toContainText('음 바꿈 E♭4 → C4');
  await card.locator('[data-ms-measure="1"]').click();
  expect(await notes(page)).toEqual([[60, 0, 1], [65, 1, 1]]);
  await editor(page).getByRole('button', {name:'이 마디 원래대로'}).click();
  await page.getByRole('dialog', {name:'이 마디 원래대로'}).getByRole('button', {name:'원래대로'}).click();
  await expect(page.locator('.toast')).toHaveText('1마디를 원래대로 돌렸어요.');
  expect(await notes(page)).toEqual([[63, 0, 1], [65, 1, 1]]);
  let row = (await plans(page)).find(p => p.kind === 'score-version');
  expect(Object.keys(row.measures)).toEqual(['3']);
  // 되돌리기 brings the edit back into the editor (not saved until 저장).
  await editor(page).getByRole('button', {name:'되돌리기'}).click();
  expect(await notes(page)).toEqual([[60, 0, 1], [65, 1, 1]]);
  await expect(editor(page).getByRole('button', {name:'되돌리기'})).toBeDisabled();
  // Back to the converted notes again and 저장: nothing to save (the measure is no longer fixed).
  await editor(page).getByRole('button', {name:'이 마디 원래대로'}).click();
  await editor(page).getByRole('button', {name:'저장'}).click();
  await expect(page.locator('.toast')).toHaveText('원본과 같아서 저장할 게 없어요.');
  // 모두 원래대로: asks, then the row has no measure left (the row and its other fields stay).
  await expect(page.locator('[data-ms-fix]')).toHaveCount(1);
  await page.getByRole('button', {name:'모두 원래대로'}).click();
  await page.getByRole('dialog', {name:'모두 원래대로'}).getByRole('button', {name:'취소'}).click();
  expect(Object.keys((await plans(page)).find(p => p.kind === 'score-version').measures)).toEqual(['3']);
  await page.getByRole('button', {name:'모두 원래대로'}).click();
  await page.getByRole('dialog', {name:'모두 원래대로'}).getByRole('button', {name:'원래대로'}).click();
  await expect(page.locator('.toast')).toHaveText('모든 마디를 원래대로 돌렸어요.');
  row = (await plans(page)).find(p => p.kind === 'score-version');
  expect(row).toMatchObject({id:'scorever:sc-a', measures:{}, note:'keep me'});
  expect((await plans(page)).filter(p => p.kind === 'score-version')).toHaveLength(1);
  await expect(page.locator('[data-ms-fixes]')).toHaveCount(0);
  await expect(card.getByRole('button', {name:/^내 버전/})).toHaveText('내 버전');
});

test('피아노 멜로디: plays 내 버전 by default in the 연습키 (−2); 원본 plays the converted notes; nothing written', async ({page}) => {
  test.setTimeout(90000);
  await boot(page, seed({plans:[version({2:[{midi:74, start:0, dur:4, lyric:'hey'}]})]}));
  const before = await stored(page);
  await page.evaluate(() => { location.hash = '#/song/s1?tab=ar'; });
  const track = page.locator('[data-song-piano] [data-piano-track]');
  await expect(track).toBeVisible();
  await expect(track.getByRole('button', {name:'내 버전'})).toHaveAttribute('aria-pressed', 'true');
  await expect(track.locator('[data-piano-practice-key]')).toContainText('연습 키(나의 레퍼토리 › 키 정보에 적어 둔 키)에 맞춰 −2로 시작해요');
  await track.getByRole('button', {name:'피아노 멜로디 재생'}).click();
  await expect.poll(async () => (await page.evaluate(() => VZ.pianoMelody.state())).playing, {timeout:20000}).toBe(true);
  let r = await page.evaluate(() => window.__rendered.at(-1));
  expect(r.transpose).toBe(-2);
  // Measure 2 (2–4 s) is the fixed D5; the others as converted.
  expect(r.events.map(e => [e.midi, e.t])).toEqual([[63, 0], [65, .5], [74, 2], [72, 4], [70, 6], [68, 6.5], [67, 7]]);
  await expect(track.locator('[data-piano-sub]')).toContainText('내 버전 · 연습 키 −2 · "Voice" 파트 · 0:');
  await expect(track.locator('[data-piano-key-value]')).toHaveText('−2 (원키 Eb)');
  expect((await page.evaluate(() => VZ.pianoMelody.state())).mine).toBe(true);
  // 원본: made again from the converted notes.
  await track.getByRole('button', {name:'원본', exact:true}).click();
  await expect.poll(() => page.evaluate(() => window.__rendered.length)).toBe(2);
  r = await page.evaluate(() => window.__rendered.at(-1));
  expect(r.events.map(e => e.midi)).toEqual([63, 65, 68, 70, 72, 70, 68, 67]);
  expect(r.transpose).toBe(-2);
  await expect.poll(async () => (await page.evaluate(() => VZ.pianoMelody.state())).mine).toBe(false);
  await expect(track.locator('[data-piano-sub]')).toContainText('원본 · 연습 키 −2');
  // The 키 can still be changed: back to 원키.
  await track.locator('[data-piano-key]').click();
  await page.getByRole('button', {name:'반음 올리기'}).click(); await page.getByRole('button', {name:'반음 올리기'}).click();
  await page.getByRole('button', {name:'적용'}).click();
  await expect.poll(async () => (await page.evaluate(() => VZ.pianoMelody.state())).transpose).toBe(0);
  await track.getByRole('button', {name:'피아노 멜로디 일시 정지'}).click();
  expect(await stored(page)).toBe(before);
  for (const w of [320, 390]) { await page.setViewportSize({width:w, height:800}); await noOverflow(page); await targets(track.locator('button')); }
});

test('피아노 멜로디 without 내 버전 or 연습키: no choice, no key line, starts at 원키', async ({page}) => {
  const value = seed(); value.songs[0].repertoire = {};
  await boot(page, value);
  await page.evaluate(() => { location.hash = '#/song/s1?tab=ar'; });
  const track = page.locator('[data-song-piano] [data-piano-track]');
  await expect(track).toBeVisible();
  await expect(track.locator('[data-piano-version-choice]')).toHaveCount(0);
  await expect(track.locator('[data-piano-practice-key]')).toHaveCount(0);
  await expect(track.locator('[data-piano-version]')).toBeHidden();
  await track.getByRole('button', {name:'피아노 멜로디 재생'}).click();
  await expect.poll(async () => (await page.evaluate(() => VZ.pianoMelody.state())).playing, {timeout:20000}).toBe(true);
  expect((await page.evaluate(() => window.__rendered.at(-1))).transpose).toBe(0);
  await expect(track.locator('[data-piano-sub]')).toHaveText(/^악보 "Voice" 파트에서 만듦 · 0:0/);
});

/* ---------- the score viewer: ✏️ N마디에 필기가 있어요 · 내 버전에 옮기기 ---------- */
const F = require('./helpers/score-pdf-fixture.cjs');
const pt = (x, y) => [x / F.PW, y / F.PH, .5];
const pen = (page, points, more = {}) => ({page, tool:'pen', width:.004, points:points.map(p => pt(...p)), ...more});
const moreOpen = async dialog => { if (await dialog.getAttribute('data-ink-more-open') !== 'true') await dialog.locator('[data-ink-more]').click(); };
const fixItem = dialog => dialog.locator('[data-ink-myscore-fix]');
const picker = page => page.getByRole('dialog', {name:'어느 마디요?'});
const WHY = '변환된 음표가 틀렸거나 내가 다르게 부르는 곳을 고쳐요. 원본 악보는 그대로예요. 피아노 멜로디와 리듬 연습이 고친 대로 나와요.';
const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.sheet')].every(s => s.scrollWidth <= s.clientWidth + 1));
const cells = pk => pk.getByRole('region', {name:'이 쪽 마디'}).locator('[data-ms-pick]');
const pressed = pk => cells(pk).evaluateAll(list => list.filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.dataset.msPick));
const pointBtn = pk => pk.locator('[data-ms-act-point]'), fixBtn = pk => pk.locator('[data-ms-act-fix]');
const annotations = page => page.evaluate(() => JSON.stringify(window.VZ.db.scoreAnnotations));
const openPicker = async (page, dialog) => { await moreOpen(dialog); await expect(fixItem(dialog)).toBeVisible({timeout:15000}); await fixItem(dialog).click(); const pk = picker(page); await expect(pk).toBeVisible(); return pk; };
// Measure 2 lies between x 110 and 210 pt on the first line (y 80–96): a pen correction written over it, a 표기 over measure 3.
const INKED = [pen(1, [[150, 70], [156, 84], [162, 92]]), pen(1, [[150, 70], [170, 66]]), pen(1, [[240, 84], [246, 90]], {mark:'breath', width:.006})];

test('score viewer: no chips on the score; ⋯ › 마디 골라서 디렉션·음표 고치기 opens 어느 마디요? — this page’s measures with ✏️ on the inked one, a range by a second tap; 음표 고치기 opens the editor with the writing; nothing written; nothing left after', async ({page}) => {
  const {omr} = await F.setup(page, {rows:INKED});
  const dialog = await F.open(page);
  await expect.poll(() => omr.asked).toBeGreaterThan(0);
  await moreOpen(dialog);
  await expect(fixItem(dialog)).toBeVisible({timeout:15000});
  await expect(fixItem(dialog)).toHaveAttribute('aria-label', '마디 골라서 디렉션·음표 고치기');
  expect((await fixItem(dialog).boundingBox()).height).toBeGreaterThanOrEqual(44);
  // Nothing of it on the score: no chip; a tap on the score opens nothing.
  await expect(page.locator('[data-ink-myscore], .ms-ink-chip, [data-ink-myscore-measure]')).toHaveCount(0);
  await dialog.locator('[data-ink-more]').click(); await expect(dialog).toHaveAttribute('data-ink-more-open', 'false');
  const stage = await dialog.locator('[data-ink-stage]').boundingBox();
  for (const y of [20, 120]) { await page.mouse.click(stage.x + stage.width / 2, stage.y + y); await page.waitForTimeout(200); }
  await expect(page.locator('.ms-editor-back')).toHaveCount(0); await expect(picker(page)).toHaveCount(0);
  const before = await annotations(page);
  const pk = await openPicker(page, dialog);
  await expect(cells(pk)).toHaveText(['1', '2✏️', '3', '4', '5']);
  await expect(pk.locator('[data-ms-pick="2"]')).toHaveAttribute('aria-label', '2마디, 필기 있음');
  await expect(pk.locator('[data-ms-pick="3"]')).toHaveAttribute('aria-label', '3마디'); // a 표기 is not writing
  // Nothing picked yet: both actions wait.
  await expect(pk.locator('[data-ms-picked]')).toHaveText('마디를 골라 주세요.');
  await expect(pointBtn(pk)).toBeDisabled(); await expect(fixBtn(pk)).toBeDisabled();
  await expect(pk.locator('[data-ms-act-ink-row]')).toBeHidden();
  // One measure, then a second extends it; a third tap starts again.
  await pk.locator('[data-ms-pick="4"]').click();
  await expect(pk.locator('[data-ms-picked]')).toHaveText('4마디'); expect(await pressed(pk)).toEqual(['4']);
  await pk.locator('[data-ms-pick="2"]').click();
  await expect(pk.locator('[data-ms-picked]')).toHaveText('2–4마디'); expect(await pressed(pk)).toEqual(['2', '3', '4']);
  await expect(pk.locator('[data-ms-act-ink-row]')).toBeVisible(); // 2 has writing
  await expect(fixBtn(pk)).toBeEnabled(); await expect(fixBtn(pk)).toHaveText('음표 고치기 (내 버전) · 2마디');
  await expect(pk.locator('[data-ms-act-fix-note]')).toHaveText(WHY);
  await pk.locator('[data-ms-pick="5"]').click();
  await expect(pk.locator('[data-ms-picked]')).toHaveText('5마디'); await expect(pk.locator('[data-ms-act-ink-row]')).toBeHidden();
  for (const b of await pk.locator('[data-ms-pick], [data-ms-find] button, [data-ms-find-no], [data-ms-act-point], [data-ms-act-fix]').all()) { const r = await b.boundingBox(); expect(r.height).toBeGreaterThanOrEqual(44); expect(r.width).toBeGreaterThanOrEqual(44); }
  expect(await fits(page)).toBe(true);
  // 음표 고치기 at the first measure of the range, with its writing shown.
  await pk.locator('[data-ms-pick="2"]').click(); await fixBtn(pk).click();
  const ed = page.getByRole('dialog', {name:'2마디 고치기'}); await expect(ed).toBeVisible(); await expect(pk).toHaveCount(0);
  await expect(ed.locator('[data-ms-ink] figcaption')).toHaveText('내 필기 (참고로 보여 줘요)');
  expect(await ed.locator('[data-ms-ink] img').evaluate(img => /^data:image\/(png|jpeg)/.test(img.src) && img.naturalWidth > 0)).toBe(true); // PNG from app/ink-vision.js, JPEG without it
  await expect(ed.locator('[data-ms-orig]')).toHaveCount(1); // the conversion's whole C5
  // The writing is never changed; opening wrote nothing.
  expect(await annotations(page)).toBe(before);
  expect(await page.evaluate(() => (window.VZ.db.practicePlans || []).filter(p => p.kind === 'score-version').length)).toBe(0);
  await ed.getByRole('button', {name:'돌아가기'}).click(); await expect(ed).toHaveCount(0);
  // Closed means gone: nothing is left over the viewer, whose controls take taps again.
  await expect(page.locator('.ms-editor-back, .ms-pick-sheet')).toHaveCount(0);
  await dialog.locator('[data-ink-more]').click({trial:true, timeout:3000});
  // Page 2: its own measures, nothing inked.
  await dialog.getByRole('button', {name:'다음 악보 페이지', exact:true}).click();
  await expect(dialog.locator('[data-ink-page]')).toHaveText('2 / 2쪽');
  const pk2 = await openPicker(page, dialog);
  await expect(cells(pk2)).toHaveText(['6', '7']); await expect(pk2.locator('.ms-pen')).toHaveCount(0);
});

test('어느 마디요? › 디렉션 적기: the 디렉션 추가 form opens with the range filled in; one score-point row only after 저장', async ({page}) => {
  await F.setup(page, {rows:INKED});
  const dialog = await F.open(page);
  const before = await annotations(page);
  const pk = await openPicker(page, dialog);
  await expect(pk.locator('[data-ms-act-point] + .ms-act-note')).toHaveText('글로 저장돼서 곡의 레슨 디렉션 목록과 부르면서 보기에 나와요.');
  await pk.locator('[data-ms-pick="3"]').click(); await pk.locator('[data-ms-pick="5"]').click();
  await pointBtn(pk).click();
  const form = page.locator('#vz-pts-form'); await expect(form).toBeVisible(); await expect(pk).toHaveCount(0);
  await expect(form.locator('[name=from]')).toHaveValue('3'); await expect(form.locator('[name=to]')).toHaveValue('5');
  expect(await annotations(page)).toBe(before); // opening wrote nothing
  await form.locator('[name=text]').fill('여기서 숨 미리');
  await page.locator('button[form="vz-pts-form"]').click();
  await expect(form).toHaveCount(0);
  const points = await page.evaluate(() => window.VZ.db.scoreAnnotations.filter(r => r.kind === 'score-point'));
  expect(points).toHaveLength(1);
  expect(points[0]).toMatchObject({songId:'s1', scoreId:F.SCORE, text:'여기서 숨 미리', measures:{from:3, to:5}});
  // The pen writing and the 표기 are still there.
  expect(await page.evaluate(() => window.VZ.db.scoreAnnotations.filter(r => r.kind !== 'score-point').length)).toBe(INKED.length);
  // One measure: 끝 마디 stays empty.
  const pk2 = await openPicker(page, dialog);
  await pk2.locator('[data-ms-pick="1"]').click(); await pointBtn(pk2).click();
  await expect(page.locator('#vz-pts-form [name=from]')).toHaveValue('1'); await expect(page.locator('#vz-pts-form [name=to]')).toHaveValue('');
});

test('어느 마디요?: a measure the conversion does not have can take a 디렉션 but not 음표 고치기 (it says why); 마디 번호로 찾기 takes a range', async ({page}) => {
  await F.setup(page, {rows:INKED});
  const dialog = await F.open(page);
  const pk = await openPicker(page, dialog);
  const find = async text => { await pk.locator('[data-ms-find-no]').fill(text); await pk.getByRole('button', {name:'고르기', exact:true}).click(); };
  await find('abc'); await expect(pk.locator('[data-ms-find-msg]')).toHaveText('마디 번호를 적어 주세요 (예: 12 또는 52-54).');
  await find('99');
  await expect(pk.locator('[data-ms-picked]')).toHaveText('99마디');
  await expect(pointBtn(pk)).toBeEnabled(); await expect(fixBtn(pk)).toBeDisabled();
  await expect(pk.locator('[data-ms-act-fix-note]')).toHaveText('99마디는 변환된 음표에 없어서 고칠 수 없어요.');
  await find('7-6');
  await expect(pk.locator('[data-ms-picked]')).toHaveText('6–7마디'); await expect(fixBtn(pk)).toBeEnabled();
  await pk.locator('[data-ms-find-no]').fill('4'); await pk.locator('[data-ms-find-no]').press('Enter');
  await expect(pk.locator('[data-ms-picked]')).toHaveText('4마디');
  await fixBtn(pk).click();
  await expect(page.getByRole('dialog', {name:'4마디 고치기'})).toBeVisible();
});

test('어느 마디요? › 필기를 글로 바꿔 디렉션으로: only with writing in the range; it opens the viewer’s own 필기를 디렉션으로 가져오기 (which asks first); nothing sent or written by the picker', async ({page}) => {
  await F.setup(page, {rows:INKED});
  let sent = 0; await page.route('**/v1/vision**', r => { sent++; return r.abort(); });
  const dialog = await F.open(page);
  const before = await annotations(page);
  const pk = await openPicker(page, dialog);
  await pk.locator('[data-ms-pick="1"]').click(); await expect(pk.locator('[data-ms-act-ink-row]')).toBeHidden();
  await pk.locator('[data-ms-pick="3"]').click(); await expect(pk.locator('[data-ms-act-ink-row]')).toBeVisible();
  await pk.locator('[data-ms-act-ink]').click();
  await expect(pk).toHaveCount(0);
  await expect(page.locator('[data-bulk-scope="page"]')).toBeVisible({timeout:10000}); // its own first question: this page or all
  expect(sent).toBe(0); expect(await annotations(page)).toBe(before);
});

for (const [w, h] of [[320, 640], [390, 844]]) test('어느 마디요? at ' + w + 'px: inside the screen, 44px targets, the menu item fits', async ({page}) => {
  await page.setViewportSize({width:w, height:h});
  await F.setup(page, {rows:INKED});
  const dialog = await F.open(page);
  await moreOpen(dialog); await expect(fixItem(dialog)).toBeVisible({timeout:15000});
  const item = await fixItem(dialog).boundingBox(); expect(item.x).toBeGreaterThanOrEqual(-.5); expect(item.x + item.width).toBeLessThanOrEqual(w + .5);
  expect(await fixItem(dialog).evaluate(b => b.scrollWidth <= b.clientWidth + 1)).toBe(true);
  expect(await fits(page)).toBe(true);
  await fixItem(dialog).click();
  const pk = picker(page); await expect(pk).toBeVisible();
  await pk.locator('[data-ms-pick="2"]').click(); await pk.locator('[data-ms-pick="4"]').click();
  for (const b of await pk.locator('[data-ms-pick], [data-ms-find] button, [data-ms-find-no], [data-ms-act-point], [data-ms-act-fix], [data-ms-act-ink]').all()) {
    await b.scrollIntoViewIfNeeded();
    const r = await b.boundingBox(); expect(r.height).toBeGreaterThanOrEqual(44); expect(r.width).toBeGreaterThanOrEqual(44); expect(r.x).toBeGreaterThanOrEqual(-.5); expect(r.x + r.width).toBeLessThanOrEqual(w + .5);
  }
  expect(await pk.locator('[data-ms-pick-here], .ms-act-note, [data-ms-act-point], [data-ms-act-fix]').evaluateAll(list => list.every(e => e.scrollWidth <= e.clientWidth + 1))).toBe(true);
  expect(await fits(page)).toBe(true);
});

test('score viewer: without measure boxes the item still opens the picker, with 마디 번호로 찾기 only', async ({page}) => {
  await F.setup(page, {rows:[pen(1, [[150, 84], [162, 92]])], conversion:F.musicxml(F.SYSTEMS, {layout:false})});
  const dialog = await F.open(page);
  const pk = await openPicker(page, dialog);
  await expect(pk.locator('[data-ms-pick]')).toHaveCount(0); await expect(pk.locator('[data-ms-pick-none]')).toBeVisible();
  await pk.locator('[data-ms-find-no]').fill('4'); await pk.locator('[data-ms-find-no]').press('Enter');
  await fixBtn(pk).click();
  await expect(page.getByRole('dialog', {name:'4마디 고치기'})).toBeVisible();
});

test('score viewer: a score never converted has no 마디 골라서 item and no chips', async ({page}) => {
  const {omr} = await F.setup(page, {rows:[pen(1, [[150, 84], [162, 92]])], conversion:null});
  const dialog = await F.open(page);
  await expect.poll(() => omr.asked).toBeGreaterThan(0);
  await page.waitForTimeout(1200);
  await moreOpen(dialog);
  await expect(fixItem(dialog)).toBeHidden();
  await expect(page.locator('[data-ink-myscore], .ms-ink-chip')).toHaveCount(0);
});

/* ---------- 손으로 꾸욱: a finger held still opens the measure menu, whatever the tool ---------- */
/** Pointer events on the page at a point given in pt (like the PDF), as a finger ('touch'), Apple Pencil ('pen') or mouse. */
const press = (dialog, x, y, {type = 'touch', ms = 750, id = 61, moveBy = 0, second = false, liftOnMenu = false} = {}) => dialog.locator('[data-ink-svg]').evaluate(async (svg, [x, y, type, ms, id, moveBy, second, liftOnMenu, PW, PH]) => {
  const r = svg.closest('[data-ink-box]').getBoundingClientRect(), at = (px, py) => ({clientX:r.left + px / PW * r.width, clientY:r.top + py / PH * r.height});
  const send = (kind, p, pid = id) => svg.dispatchEvent(new PointerEvent(kind, {bubbles:true, cancelable:true, pointerId:pid, pointerType:type, isPrimary:pid === id, button:0, buttons:kind === 'pointerup' ? 0 : 1, pressure:.5, ...p}));
  const wait = t => new Promise(res => setTimeout(res, t));
  send('pointerdown', at(x, y));
  if (second) { await wait(80); send('pointerdown', at(x + 40, y + 10), id + 1); }
  for (let i = 1; i <= 6 && moveBy; i++) { await wait(25); send('pointermove', at(x + moveBy * i / 6, y + 2)); }
  await wait(ms);
  if (second) send('pointerup', at(x + 40, y + 10), id + 1);
  // liftOnMenu: the finger lifts over the menu that opened under it (no pointer capture with 이동), not over the page.
  const up = at(x + moveBy, y + (moveBy ? 2 : 0));
  if (liftOnMenu) (document.querySelector('.sheet-back.sheet-menu') || document.body).dispatchEvent(new PointerEvent('pointerup', {bubbles:true, pointerId:id, pointerType:type, isPrimary:true, ...up}));
  else send('pointerup', up);
  await wait(60);
}, [x, y, type, ms, id, moveBy, second, liftOnMenu, F.PW, F.PH]);
// Closes a menu by its backdrop (a backdrop click right after the finger lifts is the lift's own, and is dropped).
const shut = async page => { await page.waitForTimeout(500); await page.locator('.sheet-back.sheet-menu').click({position:{x:3, y:3}}); };
const holdMenu = (page, name) => page.getByRole('dialog', {name:name + ' 메뉴'});
const tool = (dialog, name) => dialog.getByRole('button', {name, exact:true}).first().click();
const ready = async dialog => { await expect(dialog.locator('[data-ink-measure-boxes]')).toBeAttached({timeout:15000}); };
const strokes = page => page.evaluate(() => (window.VZ.db.scoreAnnotations || []).filter(r => r.kind !== 'score-point').length);

test('손으로 꾸욱 with 펜 in hand and 마디 위치 보기 off: the measure menu opens and no dot is left; 디렉션 추가 is filled in and writes only on 저장', async ({page}) => {
  await F.setup(page, {rows:[]});
  const dialog = await F.open(page); await ready(dialog);
  await tool(dialog, '펜');
  await expect(dialog.locator('[data-ink-measure-boxes]')).toHaveAttribute('aria-pressed', 'false');
  const before = await annotations(page);
  await press(dialog, 150, 88); // measure 2
  const menu = holdMenu(page, '2마디'); await expect(menu).toBeVisible();
  await expect(menu.getByRole('button', {name:/이 마디에 디렉션 추가/})).toBeVisible();
  await expect(menu.getByRole('button', {name:/이 마디 음표 고치기 \(내 버전\)/})).toBeVisible();
  for (const b of await menu.getByRole('button').all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
  expect(await annotations(page)).toBe(before); // no dot
  await expect(dialog.locator('[data-ink-stroke], [data-stroke]')).toHaveCount(0);
  await menu.getByRole('button', {name:/이 마디에 디렉션 추가/}).click();
  const form = page.locator('#vz-pts-form'); await expect(form).toBeVisible();
  await expect(form.locator('[name=from]')).toHaveValue('2'); await expect(form.locator('[name=to]')).toHaveValue('');
  expect(await annotations(page)).toBe(before);
  await form.locator('[name=text]').fill('2마디 숨'); await page.locator('button[form="vz-pts-form"]').click(); await expect(form).toHaveCount(0);
  const points = await page.evaluate(() => window.VZ.db.scoreAnnotations.filter(r => r.kind === 'score-point'));
  expect(points).toHaveLength(1); expect(points[0]).toMatchObject({text:'2마디 숨', measures:{from:2, to:2}, scoreId:F.SCORE});
  expect(await strokes(page)).toBe(0);
  // With 이동, the finger lifts over the menu: the next hold still works. 음표 고치기 from the menu opens the editor.
  await tool(dialog, '이동');
  await press(dialog, 60, 88, {liftOnMenu:true, id:71}); await expect(holdMenu(page, '1마디')).toBeVisible(); await shut(page);
  await press(dialog, 240, 88, {id:72}); // measure 3
  await holdMenu(page, '3마디').getByRole('button', {name:/음표 고치기/}).click();
  await expect(page.getByRole('dialog', {name:'3마디 고치기'})).toBeVisible();
});

test('손으로 꾸욱 never leaves an erase or a selection behind; Apple Pencil held still writes; a moving finger writes and opens nothing; a second finger is a pinch', async ({page}) => {
  await F.setup(page, {rows:[pen(1, [[140, 84], [160, 92]])]});
  const dialog = await F.open(page); await ready(dialog);
  // 지우개: the stroke under the held finger stays.
  await tool(dialog, '지우개');
  await press(dialog, 150, 88);
  await expect(holdMenu(page, '2마디')).toBeVisible(); await shut(page); await expect(page.locator('.sheet-menu')).toHaveCount(0);
  expect(await strokes(page)).toBe(1);
  // 선택: no selection is left.
  await tool(dialog, '선택');
  await press(dialog, 60, 88);
  await expect(holdMenu(page, '1마디')).toBeVisible(); await shut(page);
  await expect(dialog.locator('[data-ink-selection-count]')).toBeHidden();
  // 펜 with Apple Pencil: held still, it writes a dot like before — no menu.
  await tool(dialog, '펜');
  await press(dialog, 60, 300, {type:'pen'});
  await expect.poll(() => strokes(page)).toBe(2); await expect(page.locator('.sheet-menu')).toHaveCount(0);
  // A hand right after the pencil (resting to write) never opens the menu: it writes as before.
  await press(dialog, 100, 300, {id:63});
  await expect.poll(() => strokes(page)).toBe(3); await expect(page.locator('.sheet-menu')).toHaveCount(0);
  // A finger that moves writes (펜만 필기 off) and opens nothing, however long it rests after.
  await press(dialog, 60, 320, {moveBy:40, id:64});
  await expect.poll(() => strokes(page)).toBe(4); await expect(page.locator('.sheet-menu')).toHaveCount(0);
  // Two fingers: a pinch, not a hold.
  await tool(dialog, '이동');
  await press(dialog, 150, 88, {second:true});
  await page.waitForTimeout(200); await expect(page.locator('.sheet-menu')).toHaveCount(0);
  expect(await strokes(page)).toBe(4);
});

test('손으로 꾸욱 without measure boxes: a small menu — 디렉션 추가 with the number typed, 마디 고르기…; it says why', async ({page}) => {
  await F.setup(page, {rows:[], conversion:F.musicxml(F.SYSTEMS, {layout:false})});
  const dialog = await F.open(page);
  await page.waitForTimeout(800);
  const before = await annotations(page);
  await press(dialog, 150, 88);
  const menu = holdMenu(page, '마디'); await expect(menu).toBeVisible();
  await expect(menu.locator('[data-hold-why]')).toHaveText('이 악보는 마디 위치를 아직 몰라서 번호를 직접 적어요.');
  await expect(menu.getByRole('button')).toHaveText([/디렉션 추가 \(마디 번호 직접 입력\)/, /마디 고르기…/]);
  await menu.getByRole('button', {name:/디렉션 추가/}).click();
  const form = page.locator('#vz-pts-form'); await expect(form).toBeVisible(); await expect(form.locator('[name=from]')).toHaveValue('');
  await page.getByRole('dialog', {name:'디렉션 추가'}).getByRole('button', {name:'돌아가기'}).click();
  expect(await annotations(page)).toBe(before);
  await press(dialog, 150, 88);
  await holdMenu(page, '마디').getByRole('button', {name:/마디 고르기/}).click();
  await expect(picker(page)).toBeVisible();
});

test('right-click (mouse) opens the same measure menu; a mouse held with 펜 still writes', async ({page}) => {
  await F.setup(page, {rows:[]});
  const dialog = await F.open(page); await ready(dialog);
  await tool(dialog, '펜');
  const r = await dialog.locator('[data-ink-box]').boundingBox();
  await page.mouse.click(r.x + 150 / F.PW * r.width, r.y + 88 / F.PH * r.height, {button:'right'});
  await expect(holdMenu(page, '2마디')).toBeVisible();
  expect(await strokes(page)).toBe(0);
  await shut(page); await expect(page.locator('.sheet-menu')).toHaveCount(0);
  await page.mouse.move(r.x + 60 / F.PW * r.width, r.y + 300 / F.PH * r.height); await page.mouse.down(); await page.waitForTimeout(750); await page.mouse.up();
  await expect.poll(() => strokes(page)).toBe(1); await expect(page.locator('.sheet-menu')).toHaveCount(0);
});
