// 한쪽 귀로만 들리는 지난 녹음 고치기 (owner, 2026-11-30; app/one-side.js, app/one-side-model.js, M.playSrc / M.savePlayback in
// app/media.js): an existing 2-channel take with the voice on one side gets a lossless mono FLAC copy that every player uses;
// the original file stays byte for byte, the take stays one recording, and undo plays the original again.
// The takes are invented WAV files made in the page (a tone on one side, digital silence on the other). Chromium decodes
// and plays FLAC here; what an iPhone's Safari does with the FLAC copy is NOT tested here.
const {test, expect} = require('@playwright/test');
require('./legacy-session-mode.cjs')(test);
const crypto = require('node:crypto');
const {boot, fakeR2} = require('./helpers/r2-fixture.cjs');
const S = require('../app/one-side-model.js');
const F = require('../flac-encode.js');

const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const KEY_OF = id => 'u/ui-test-user/' + id + '/original.wav';
const COPY_OF = id => 'u/ui-test-user/' + id + '-both/original.flac';
const BASE = new Date(2026, 10, 10, 12).getTime();

/** Page helpers: an invented 2-channel WAV and a log of every source given to an <audio>/<video>. */
function pageHelpers() {
  window.__wav = (kind, seconds = 1.5, rate = 44100) => {
    const n = Math.round(seconds * rate), v = new DataView(new ArrayBuffer(44 + n * 4));
    const tag = (o, s) => { for (let i = 0; i < 4; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    tag(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); tag(8, 'WAVE'); tag(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
    v.setUint16(22, 2, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); tag(36, 'data'); v.setUint32(40, n * 4, true);
    for (let i = 0; i < n; i++) {
      const env = Math.min(1, i / 2000, (n - i) / 2000), a = Math.round(Math.sin(2 * Math.PI * 220 * i / rate) * .5 * env * 32767), b = Math.round(Math.sin(2 * Math.PI * 330 * i / rate) * .4 * env * 32767);
      const [l, r] = kind === 'left' ? [a, 0] : kind === 'right' ? [0, a] : kind === 'same' ? [a, a] : [a, b];
      v.setInt16(44 + i * 4, l, true); v.setInt16(46 + i * 4, r, true);
    }
    return new Blob([v.buffer], {type:'audio/wav'});
  };
  window.__b64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(s); };
  window.__srcs = [];
  const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src');
  Object.defineProperty(HTMLMediaElement.prototype, 'src', {configurable:true, get() { return d.get.call(this); }, set(v) { if (v && !String(v).startsWith('data:')) window.__srcs.push(String(v)); d.set.call(this, v); }});
  window.__head = async url => { const r = await fetch(url); const b = new Uint8Array(await r.arrayBuffer()); return String.fromCharCode(...b.subarray(0, 4)); };
}
async function start(page) {
  await page.addInitScript(pageHelpers);
  const fake = await fakeR2(page);
  await boot(page);
  return fake;
}
/** One take: on this device (local) and/or in the cloud (R2 + a vocal_media row). Returns the original's bytes. */
async function seed(page, fake, id, kind, {local = true, cloud = true, meta = {}} = {}) {
  const b64 = await page.evaluate(async ([id, kind, local, cloud, meta, created]) => {
    const blob = window.__wav(kind), bytes = new Uint8Array(await blob.arrayBuffer());
    const base = {id, name:'Defying Gravity 2026.11.10 ' + id, created, type:'audio/wav', source:'record', songId:'s1', song:'', durationSeconds:1.5, recordedDate:'2026-11-10', dateSource:'manual', size:bytes.length, ...meta};
    if (local) await window.vzipStorePracticeMedia({...base, blob});
    if (cloud) { window.__rows[id] = {...base, storageProvider:'r2', r2Key:'u/ui-test-user/' + id + '/original.wav'}; window.__upd[id] = '2026-11-05T09:00:00.000Z'; }
    window.VZ.media.invalidate();
    return window.__b64(bytes);
  }, [id, kind, local, cloud, meta, BASE - Object.keys(fake.store).length * 1000]);
  const bytes = Buffer.from(b64, 'base64');
  if (cloud) fake.store.set(KEY_OF(id), {bytes, type:'audio/wav', etag:'"' + id + '"'});
  return bytes;
}
/** The take's IndexedDB record: the original's bytes (hash) and every field but the copy's. */
const localRecord = (page, id) => page.evaluate(async id => {
  const r = (await window.vzipReadMedia()).find(x => x.id === id); if (!r) return null;
  const blob = r.blob || new Blob([r.bytes]), bytes = new Uint8Array(await blob.arrayBuffer());
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
  const fields = Object.fromEntries(Object.entries(r).filter(([k]) => !['blob', 'bytes', 'playback', 'playbackBlob', 'playbackBytes'].includes(k)));
  return {hash, type:blob.type, fields, playback:r.playback || null, copySize:r.playbackBlob?.size ?? null};
}, id);
/** Decode a blob (the copy) and the original's left/right, and compare. */
const decodeCopy = (page, id) => page.evaluate(async id => {
  const r = (await window.vzipReadMedia()).find(x => x.id === id);
  const ctx = new OfflineAudioContext(1, 1, 44100);
  const copy = await ctx.decodeAudioData(await r.playbackBlob.arrayBuffer()), orig = await ctx.decodeAudioData(await r.blob.arrayBuffer());
  const side = r.playback.side === 'right' ? 1 : 0, a = copy.getChannelData(0), b = orig.getChannelData(side);
  let peak = 0, origPeak = 0, diff = 0; for (let i = 0; i < a.length; i++) { peak = Math.max(peak, Math.abs(a[i])); origPeak = Math.max(origPeak, Math.abs(b[i])); diff = Math.max(diff, Math.abs(a[i] - b[i])); }
  const head = String.fromCharCode(...new Uint8Array(await r.playbackBlob.slice(0, 4).arrayBuffer()));
  return {channels:copy.numberOfChannels, rate:copy.sampleRate, frames:copy.length, origFrames:orig.length, origChannels:orig.numberOfChannels, peak, origPeak, diff, head, type:r.playbackBlob.type};
}, id);
const lastSrc = page => page.evaluate(() => window.__srcs[window.__srcs.length - 1] || '');
/** A 44px target (polled: a redraw after a save can replace the element for a moment). */
const tall = loc => expect.poll(async () => (await loc.boundingBox())?.height || 0).toBeGreaterThanOrEqual(44);
const noOverflow = async page => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
test.afterEach(async ({page}) => { expect(page.__errors || []).toEqual([]); });

test('detection: a left-only or right-only take is one-sided; mono-identical and two-sound takes are not', async ({page}) => {
  const fake = await start(page);
  for (const [id, kind] of [['dl', 'left'], ['dr', 'right'], ['ds', 'same'], ['db', 'both']]) await seed(page, fake, id, kind, {cloud:id !== 'dl'});
  const got = await page.evaluate(async () => {
    const list = await window.VZ.media.list(true), out = {};
    for (const id of ['dl', 'dr', 'ds', 'db']) { const v = await window.VZ.oneSide.check(list.find(m => m.id === id)); out[id] = [v.oneSided, v.side, v.choice]; }
    return out;
  });
  expect(got).toEqual({dl:[true, 'left', 'take-left'], dr:[true, 'right', 'take-right'], ds:[false, null, 'mono-ok'], db:[false, null, 'average']});
  // dr was read from the cloud (R2) only: reading never writes anything.
  expect([...fake.store.keys()].filter(k => k.includes('-both'))).toEqual([]);
});

test('녹음 화면: check → fix (copy is mono FLAC at full level, original byte for byte) → plays the copy → undo → fix again; one recording', async ({page}) => {
  const fake = await start(page);
  const original = await seed(page, fake, 't1', 'left');
  await seed(page, fake, 't2', 'both');
  const before = await localRecord(page, 't1'), rowBefore = await page.evaluate(() => JSON.parse(JSON.stringify(window.__rows.t1)));
  // 곡 녹음 → 연습 시간 (app/recording-time.js) writes its automatic practice row from the list: let it settle first.
  const settledDb = () => page.evaluate(async () => { await window.VZ.media.list(true); await window.VZ.recordingTime?.run(); return JSON.stringify(window.VZ.db); });
  await expect.poll(settledDb, {timeout:10000}).toContain('rec-time:2026-11-10:s1');
  const dbBefore = await settledDb();
  const countBefore = await page.evaluate(async () => { const l = await window.VZ.media.list(true); const g = window.VZ.storageGroups(l); return {n:l.length, ids:l.map(m => m.id).sort(), device:g.device.length, r2:g.r2.length}; });
  await page.goto('/#/take/t1');
  await expect(page.locator('[data-recd-title]')).toBeVisible();
  // Not known yet: no row, a quiet check under 자세히.
  await expect(page.locator('[data-recd-side]')).toBeHidden();
  const quiet = page.locator('[data-recd-sidecheck] [data-oneside-check]');
  await expect(quiet).toHaveText('한쪽 귀로만 들리면 · 확인하기');
  await page.locator('[data-recd-play]').click();
  await expect.poll(() => lastSrc(page)).toMatch(/^blob:/);
  expect(await page.evaluate(src => window.__head(src), await lastSrc(page))).toBe('RIFF'); // the original before the fix
  await page.locator('[data-recd-play]').click();
  await quiet.click();
  await expect(page.locator('[data-recd-side] [data-oneside-status]')).toHaveText('왼쪽만 소리가 있어요. 한쪽 귀로만 들려요');
  await expect(page.locator('[data-recd-sidecheck]')).toBeHidden();
  // The fix asks first and says where the copy is saved.
  await page.locator('[data-oneside-fix]').click();
  const sheet = page.locator('.sheet, [role=dialog]').filter({hasText:'양쪽으로 고치기'}).last();
  await expect(sheet).toContainText('원본 파일은 그대로 두고');
  await expect(sheet).toContainText('이 기기와 클라우드에 저장돼요');
  await sheet.locator('button.btn[data-close]').click();
  expect(fake.store.has(COPY_OF('t1'))).toBe(false); // cancelled: nothing uploaded
  await page.locator('[data-oneside-fix]').click();
  await page.locator('[data-ok]').click();
  await expect(page.locator('[data-recd-side] [data-oneside-status]')).toHaveText('양쪽 귀로 고친 파일로 들어요', {timeout:20000});
  await expect(page.locator('[data-oneside-undo]')).toHaveText('원본으로 듣기');

  // The copy: one channel, the same rate and length, the live side's samples at full level (not halved), FLAC.
  const c = await decodeCopy(page, 't1');
  expect([c.channels, c.rate, c.frames, c.origChannels, c.head, c.type]).toEqual([1, 44100, c.origFrames, 2, 'fLaC', 'audio/flac']);
  expect(c.diff).toBeLessThan(.5 / 32768); // every 16-bit sample the same (the decoders' float scaling may differ by 2^-24)
  expect(Math.abs(c.peak - c.origPeak)).toBeLessThan(1e-6);
  expect(c.peak).toBeGreaterThan(.45);
  // The original, byte for byte: on this device and in R2. Its record keeps every other field.
  const after = await localRecord(page, 't1');
  expect(after.hash).toBe(before.hash);
  expect(after.type).toBe(before.type);
  expect(after.fields).toEqual(before.fields);
  expect(sha(fake.store.get(KEY_OF('t1')).bytes)).toBe(sha(original));
  // The copy in R2 under its own id, the same bytes as on this device; the cloud row keeps every field and gains `playback`.
  const copy = fake.store.get(COPY_OF('t1'));
  expect(copy.bytes.subarray(0, 4).toString()).toBe('fLaC');
  expect(copy.bytes.length).toBe(after.copySize);
  const row = await page.evaluate(() => window.__rows.t1);
  const {playback, ...rest} = row;
  expect(rest).toEqual(rowBefore);
  expect(playback).toMatchObject({v:1, on:true, kind:'both-ears', side:'left', type:'audio/flac', channels:1, rate:44100, size:copy.bytes.length, storageProvider:'r2', r2Key:COPY_OF('t1')});
  expect(after.playback).toEqual(playback);
  expect([16, 24]).toContain(playback.bits); // 16 only when the decoder gives exact 16-bit values

  // The player now plays the copy (same screen, no reload).
  await page.locator('[data-recd-play]').click();
  await expect.poll(async () => page.evaluate(src => window.__head(src), await lastSrc(page))).toBe('fLaC');
  await page.locator('[data-recd-play]').click();

  // Still one recording: list, ids, storage groups, the app record (practice time, links) unchanged.
  const countAfter = await page.evaluate(async () => { const l = await window.VZ.media.list(true); const g = window.VZ.storageGroups(l); return {n:l.length, ids:l.map(m => m.id).sort(), device:g.device.length, r2:g.r2.length}; });
  expect(countAfter).toEqual(countBefore);
  expect(await settledDb()).toBe(dbBefore); // the same practice row, minutes and links

  // Undo: the original plays again; the copy is kept, so fixing again needs no new upload.
  await page.locator('[data-oneside-undo]').click();
  await expect(page.locator('[data-recd-side] [data-oneside-status]')).toHaveText('한쪽 귀로만 들려요');
  expect(await page.evaluate(() => window.__rows.t1.playback.on)).toBe(false);
  await page.locator('[data-recd-play]').click();
  await expect.poll(async () => page.evaluate(src => window.__head(src), await lastSrc(page))).toBe('RIFF');
  await page.locator('[data-recd-play]').click();
  const uploads = fake.calls.filter(x => x.startsWith('POST /v1/uploads')).length;
  await page.locator('[data-oneside-fix]').click();
  await page.locator('[data-ok]').click();
  await expect(page.locator('[data-recd-side] [data-oneside-status]')).toHaveText('양쪽 귀로 고친 파일로 들어요');
  expect(fake.calls.filter(x => x.startsWith('POST /v1/uploads')).length).toBe(uploads);
  expect(sha(fake.store.get(KEY_OF('t1')).bytes)).toBe(sha(original));
  expect((await localRecord(page, 't1')).hash).toBe(before.hash);

  // A take with sound on both sides is not offered a fix.
  await page.goto('/#/take/t2');
  await page.locator('[data-oneside-check]').click();
  await expect(page.locator('[data-recd-side] [data-oneside-status]')).toHaveText('양쪽 모두 소리가 있어요');
  await expect(page.locator('[data-oneside-fix]')).toHaveCount(0);
});

test('another device: a cloud-only take whose copy is on plays the copy in the 녹음 화면, mini players and 듣고 고르기 sources; fails back to the original', async ({page}) => {
  const fake = await start(page);
  await seed(page, fake, 't9', 'left', {local:false});
  // The copy as the fixing device left it (made here in Node with the same model and encoder).
  const rate = 44100, n = Math.round(1.5 * rate), mono = new Float32Array(n);
  const orig = fake.store.get(KEY_OF('t9')).bytes; for (let i = 0; i < n; i++) mono[i] = orig.readInt16LE(44 + i * 4) / 32768;
  const wav = new Blob([S.pcmWav(mono, rate, S.bitsFor(mono))]), out = await F.encodeWav(wav), flac = Buffer.from(await out.blob.arrayBuffer());
  fake.store.set(COPY_OF('t9'), {bytes:flac, type:'audio/flac', etag:'"c9"'});
  await page.evaluate(([key, size]) => { window.__rows.t9 = {...window.__rows.t9, playback:{v:1, on:true, kind:'both-ears', side:'left', type:'audio/flac', channels:1, rate:44100, bits:16, frames:66150, size, at:1, storageProvider:'r2', r2Key:key}}; window.VZ.media.invalidate(); }, [COPY_OF('t9'), flac.length]);
  await page.goto('/#/take/t9');
  await expect(page.locator('[data-recd-side] [data-oneside-status]')).toHaveText('양쪽 귀로 고친 파일로 들어요');
  await page.locator('[data-recd-play]').click();
  await expect.poll(() => lastSrc(page)).toContain('t9-both');
  await page.locator('[data-recd-play]').click();
  // The mini player of every list (VZ.mediaMini + VZ.wireMedia) and the source 듣고 고르기 uses (M.playSrc).
  const mini = await page.evaluate(async () => {
    const item = (await window.VZ.media.list(true)).find(m => m.id === 't9'), host = document.createElement('div');
    host.innerHTML = window.VZ.mediaMini(item); document.querySelector('#view').append(host); window.VZ.wireMedia(host, [item]);
    window.__srcs.length = 0; host.querySelector('[data-toggle]').click();
    await new Promise(r => setTimeout(r, 400));
    const src = window.__srcs.slice(-1)[0] || '', listen = await window.VZ.media.playSrc(item), analysis = await window.VZ.media.src(item);
    host.querySelector('[data-toggle]').click(); host.remove();
    return {src, listen:[listen.copy, listen.url.includes('t9-both')], analysis:analysis.url.includes('t9-both')};
  });
  expect(mini.src).toContain('t9-both');
  expect(mini.listen).toEqual([true, true]);
  expect(mini.analysis).toBe(false); // analysis, download and export still read the original
  // A copy that cannot be fetched: the player falls back to the original by itself.
  fake.store.delete(COPY_OF('t9'));
  await page.goto('/#/home'); await page.goto('/#/take/t9');
  await page.locator('[data-recd-play]').click();
  await expect.poll(() => lastSrc(page), {timeout:10000}).toContain('/t9/original.wav');
});

test('녹음 정리: search on a tap (app-recorded takes only), list with size, confirm (cancel changes nothing), fix all; stop a search', async ({page}) => {
  const fake = await start(page);
  await seed(page, fake, 'a1', 'left');
  await seed(page, fake, 'a2', 'right', {local:false});
  await seed(page, fake, 'a3', 'both');
  await seed(page, fake, 'a4', 'left', {meta:{source:'import', originalFilename:'picked.wav'}}); // picked file: not searched
  const originals = Object.fromEntries(['a1', 'a2', 'a3', 'a4'].map(id => [id, sha(fake.store.get(KEY_OF(id)).bytes)]));
  const reads = () => fake.calls.filter(x => x.startsWith('GET /v1/media/')).length;
  await page.goto('/#/library-tidy');
  const find = page.locator('[data-oneside-find]');
  await expect(find).toContainText('한쪽 귀로만 들리는 녹음 찾기');
  await expect(find).toContainText('앱에서 녹음한 3개');
  // Nothing is read before the tap.
  await page.waitForTimeout(300);
  const readsBefore = reads();
  for (const w of [320, 390, 430]) { await page.setViewportSize({width:w, height:800}); await noOverflow(page); }
  await page.setViewportSize({width:390, height:844});
  expect(reads()).toBe(readsBefore);
  await find.click();
  await expect(page.locator('[data-oneside-summary]')).toHaveText('한쪽 귀로만 들리는 녹음 2개를 찾았어요.', {timeout:20000});
  await expect(page.locator('[data-oneside-row]')).toHaveCount(2);
  await expect(page.locator('[data-oneside-row="a1"] .tidy-why')).toHaveText('왼쪽만 소리 · 약 0.2MB');
  await expect(page.locator('[data-oneside-row="a2"] .tidy-why')).toHaveText('오른쪽만 소리 · 약 0.2MB');
  const all = page.locator('[data-oneside-all]');
  await expect(all).toHaveText('모두 양쪽으로 고치기 (2개 · 약 0.3MB 더 써요)');
  for (const w of [320, 390, 430]) { await page.setViewportSize({width:w, height:800}); await noOverflow(page); await tall(all); }
  await page.setViewportSize({width:390, height:844});
  // Confirm first; cancel changes nothing.
  await all.click();
  const sheet = page.locator('.sheet, [role=dialog]').filter({hasText:'모두 양쪽으로 고치기'}).last();
  await expect(sheet).toContainText('녹음 2개를 양쪽 귀로 들리게 고칠까요?');
  await expect(sheet).toContainText('이 기기와 클라우드에 저장해요');
  await sheet.locator('button.btn[data-close]').click();
  expect([...fake.store.keys()].filter(k => k.includes('-both'))).toEqual([]);
  await all.click();
  await page.locator('[data-ok]').click();
  await expect(page.locator('[data-oneside-summary]')).toContainText('양쪽으로 고친 녹음 2개', {timeout:30000});
  await expect(page.locator('[data-oneside-row]')).toHaveCount(0);
  expect([...fake.store.keys()].filter(k => k.includes('-both')).sort()).toEqual([COPY_OF('a1'), COPY_OF('a2')]);
  const rows = await page.evaluate(() => Object.fromEntries(['a1', 'a2', 'a3', 'a4'].map(id => [id, window.__rows[id].playback || null])));
  expect([rows.a1?.on, rows.a1?.side, rows.a2?.on, rows.a2?.side, rows.a3, rows.a4]).toEqual([true, 'left', true, 'right', null, null]);
  for (const [id, h] of Object.entries(originals)) expect(sha(fake.store.get(KEY_OF(id)).bytes)).toBe(h);
  // a2 is only in the cloud: no device record was made for it.
  expect(await localRecord(page, 'a2')).toBe(null);
  // Still four recordings everywhere, and the found-list count went down (the fixed ones are counted as fixed).
  expect(await page.evaluate(async () => (await window.VZ.media.list(true)).length)).toBe(4);
  await page.locator('[data-oneside-again]').click();
  await expect(page.locator('[data-oneside-summary]')).toHaveText('한쪽 귀로만 들리는 녹음이 없어요.', {timeout:20000});

  // Stop a search half way: slow cloud reads, then 멈추기.
  for (const id of ['b1', 'b2', 'b3', 'b4']) await seed(page, fake, id, 'left', {local:false});
  fake.reject.beforeRead = () => new Promise(r => setTimeout(r, 700));
  await page.goto('/#/home'); await page.goto('/#/library-tidy');
  await page.locator('[data-oneside-find]').click();
  await expect(page.locator('[data-oneside-progress]')).toBeVisible();
  await page.locator('[data-oneside-cancel]').click();
  await expect(page.locator('[data-oneside-summary]')).toContainText('중간에 멈췄어요.');
  expect(await page.locator('[data-oneside-row]').count()).toBeLessThan(4);
  fake.reject.beforeRead = null;
  expect([...fake.store.keys()].filter(k => /\/b\d-both\//.test(k))).toEqual([]);
});

test('녹음 화면 at 320/390/430: the row and its 44px buttons fit; deleting the file removes its copy too, never only the original', async ({page}) => {
  const fake = await start(page);
  await seed(page, fake, 'w1', 'left');
  await page.goto('/#/take/w1');
  await page.locator('[data-oneside-check]').click();
  await expect(page.locator('[data-oneside-fix]')).toBeVisible();
  for (const w of [320, 390, 430]) {
    await page.setViewportSize({width:w, height:800}); await noOverflow(page);
    await tall(page.locator('[data-oneside-fix]'));
  }
  await page.locator('[data-oneside-fix]').click(); await page.locator('[data-ok]').click();
  await expect(page.locator('[data-oneside-undo]')).toBeVisible({timeout:20000});
  for (const w of [320, 390, 430]) {
    await page.setViewportSize({width:w, height:800}); await noOverflow(page);
    await tall(page.locator('[data-oneside-undo]'));
  }
  expect(fake.store.has(COPY_OF('w1'))).toBe(true);
  // The ordinary permanent file delete (its own confirmation) takes the copy with the original.
  await page.evaluate(async () => { const item = (await window.VZ.media.list(true)).find(m => m.id === 'w1'); await window.VZ.media.remove(item); });
  expect([fake.store.has(KEY_OF('w1')), fake.store.has(COPY_OF('w1'))]).toEqual([false, false]);
  expect(await localRecord(page, 'w1')).toBe(null);
});

test('a take only on this device: the copy stays here until the background backup sends the original, then follows it', async ({page}) => {
  const fake = await start(page);
  // Hold the background backup until the fix is saved.
  await page.evaluate(() => window.VZ.media.holdBackup(true));
  const original = await seed(page, fake, 'L1', 'left', {cloud:false});
  await page.evaluate(async () => { const item = (await window.VZ.media.list(true)).find(m => m.id === 'L1'); await window.VZ.oneSide.fix(item); });
  const rec = await localRecord(page, 'L1');
  expect([rec.playback.on, rec.playback.r2Key || '', rec.copySize > 0]).toEqual([true, '', true]);
  expect([...fake.store.keys()].filter(k => k.includes('L1'))).toEqual([]); // nothing uploaded yet
  await page.evaluate(() => { window.VZ.media.holdBackup(false); return window.VZ.media.backupLocal(); });
  await expect.poll(() => page.evaluate(() => window.__rows.L1?.playback?.r2Key || ''), {timeout:20000}).toBe(COPY_OF('L1'));
  expect(fake.store.get(COPY_OF('L1')).bytes.subarray(0, 4).toString()).toBe('fLaC');
  expect(sha(fake.store.get(KEY_OF('L1')).bytes)).toBe(sha(original));
  expect((await localRecord(page, 'L1')).hash).toBe(rec.hash);
  // The cloud row is the original's (no extra recording) with the copy's reference.
  expect(await page.evaluate(() => Object.keys(window.__rows).filter(k => k.startsWith('L1')))).toEqual(['L1']);
});
