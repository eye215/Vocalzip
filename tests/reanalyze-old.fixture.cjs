// Fake data for 옛 분석 다시 하기 (tests/reanalyze-old.spec.cjs): three songs, recordings analysed the old way (v1), with v2
// without the detail rows, and current ones; a deleted one, a song-less one and a video kept only on this device.
// Invented values only; nothing leaves the browser (Supabase and R2 are stubbed).
const {expect} = require('@playwright/test');
const KEY = 'vocal-zip_mvp_v1';
const stub = `window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:'ui-test-user',email:'test@example.invalid'}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{access_token:'t'}}})},
 storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:'/x.wav'},error:null}),upload:async()=>({error:null}),remove:async()=>({error:null})})},
 from:()=>{const c={};for(const m of ['select','eq','is','order','range','upsert','update','delete','maybeSingle'])c[m]=()=>c;c.then=r=>r({data:[],error:null});return c}})};`;
const pad = n => String(n).padStart(2, '0');
const ago = days => { const d = new Date(Date.now() - days * 864e5); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const base = into => ({voicedSeconds:60, intonation:{meanAbsCents:into, within20:70, notes:40}, stability:{wobbleCents:10, notes:15}, breath:{phrases:5, medianPhrase:3.4}});
const detail = {phrases:{v:1, rows:[[10, 3, 64, 12, 9], [15, 2.5, 67, 12, 9], [20, 3.5, 69, 12, 9]]}, pitchBands:{v:1, rows:[[60, 4, .6, 1, 3, 6], [64, 5, .7, 1.2, 4, 7], [67, 4, .6, 1, 3, 6]]}};
const range = {validHigh:{note:'G5', cents:7900}, stableHigh:{note:'F5', cents:7700}, main:{low:'C4', high:'D5', lowCents:6000, highCents:7400}};
const V1 = into => ({v:1, at:1700000000000, seconds:120, metrics:base(into), confidence:{pitchConfidence:.9, voiceOverMrDb:12}});
const BARE = into => ({v:2, at:1700000000000, seconds:120, metrics:{...base(into), range}, confidence:{pitchConfidence:.95, voiceOverMrDb:12}});
const FULL = into => ({v:2, at:1700000000000, seconds:120, metrics:{...base(into), range, ...detail}, confidence:{pitchConfidence:.95, voiceOverMrDb:12}});
// [id, songId, days ago, analysis, extra]
const OLD = [['a1', 's1', 40, V1(20), {memo:'첫 고음 연습'}], ['a2', 's1', 20, BARE(16), {}], ['a3', 's1', 5, FULL(12), {}],
  ['b1', 's2', 30, V1(18), {rating:4}], ['b2', 's2', 3, FULL(14), {}],
  ['d1', 's1', 10, V1(22), {}],                                  // in the deleted list
  ['n1', '', 12, V1(19), {}],                                    // no song: not a growth take
  ['x1', 's2', 8, V1(17), {type:'video/quicktime'}]];            // a video only on this device: listed, not run
const CURRENT = [['a3', 's1', 5, FULL(12), {}], ['b2', 's2', 3, FULL(14), {}], ['c1', 's3', 2, null, {}]];
const seed = () => ({categories:[], lessons:[], practices:[], assignments:[], deleted:{media:['d1']},
  songs:[{id:'s1', title:'Defying Gravity'}, {id:'s2', title:'On My Own'}, {id:'s3', title:'새 곡'}]});
async function boot(page, takes = OLD, db = seed()) {
  page.__errors = [];
  page.on('pageerror', e => page.__errors.push(e.message));
  await page.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:stub}));
  await page.route('**/r2-config.js*', r => r.fulfill({contentType:'application/javascript', body:"window.VZIP_R2_ENDPOINT='';"}));
  await page.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await page.route('**/*.supabase.co/**', r => r.abort());
  await page.addInitScript(([k, s]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, s); sessionStorage.setItem('seeded', '1'); } }, [KEY, JSON.stringify(db)]);
  await page.goto('/#/home');
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  await page.evaluate(async takes => {
    window.vzipCloudSignedIn = () => false;
    const sr = 8000, n = sr, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf), w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
    const day = n => { const d = new Date(Date.now() - n * 864e5); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
    for (const [id, songId, n, analysis, extra] of takes) {
      const date = day(n), type = extra.type || 'audio/wav';
      await window.vzipStorePracticeMedia({id, name:'연습 ' + id + ' ' + date, created:new Date(date + 'T20:00:00').getTime(), recordedDate:date, dateSource:'metadata', type, source:'practice', songId, song:'',
        blob:new Blob([buf], {type}), durationSeconds:120, ...extra, ...(analysis ? {analysis} : {})});
    }
    VZ.media.invalidate();
    window.dispatchEvent(new Event('vzip:media-updated'));
  }, takes);
  await page.waitForTimeout(200);
}
/** VZ.analyzeRecording stand-in: the app's own save path (VZ.analysisSummary → VZ.media.update → 'vzip:analysis-saved'),
 * with a detailed v2 result. window.__reana: {calls, delays:{id:ms}, fail:[ids]}. Abortable like the real one. */
const stubAnalysis = page => page.evaluate(() => {
  window.__reana = {calls:[], delays:{}, fail:[], started:[]};
  VZ.analyzeRecording = async (item, {save = true, signal} = {}) => {
    const s = window.__reana; s.calls.push({id:item.id, save}); s.started.push(item.id);
    await new Promise((resolve, reject) => {
      const t = setTimeout(resolve, s.delays[item.id] ?? 40);
      signal?.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('분석 중단', 'AbortError')); }, {once:true});
    });
    if (s.fail.includes(item.id)) throw Error('파일을 열지 못했어요');
    const metrics = {voicedSeconds:61, intonation:{meanAbsCents:11, within20:72, notes:41}, stability:{wobbleCents:9, notes:16}, breath:{phrases:5, medianPhrase:3.5},
      range:{validHigh:{note:'G5', cents:7900}, stableHigh:{note:'F5', cents:7700}, main:{low:'C4', high:'D5', lowCents:6000, highCents:7400}},
      phrases:{v:1, rows:[[10, 3, 64, 11, 9]]}, pitchBands:{v:1, rows:[[60, 4, .6, 1, 3, 6]]}};
    const result = {version:2, seconds:120, metrics, confidence:{pitchConfidence:.96, voiceOverMrDb:12}, curve:[], notes:[], fps:20};
    result.summary = VZ.analysisSummary(result, item.analysis);
    if (save) { await VZ.media.update(item, {analysis:result.summary}, {quiet:true}); window.dispatchEvent(new CustomEvent('vzip:analysis-saved', {detail:{id:item.id, analysis:result.summary}})); }
    return result;
  };
});
/** What is stored on this device for each recording (IndexedDB), the file as its size and type. */
const stored = page => page.evaluate(async () => Object.fromEntries((await window.vzipReadMedia()).map(x => {
  const {blob, bytes, ...rest} = x; return [x.id, {...rest, file:blob ? [blob.size, blob.type] : bytes ? [bytes.byteLength] : null}];
})));
// WebKit reloads on goto() to the URL it is already on and the in-page fixtures would be gone: addresses change in the page.
const to = (page, hash) => page.evaluate(h => { location.hash = h; }, hash);
const overflow = page => page.evaluate(() => {
  const all = [...document.querySelectorAll('#view *')];
  return {wide:document.documentElement.scrollWidth > innerWidth + 1, over:all.filter(e => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 1; }).length};
});
module.exports = {boot, stubAnalysis, stored, to, overflow, OLD, CURRENT, seed, ago};
