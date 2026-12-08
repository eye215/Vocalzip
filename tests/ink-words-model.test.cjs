// 손글씨 인식 돕기 (app/ink-words-model.js): separate memos → separate pictures, the picture math (stroke width,
// upscale, limits, PNG/JPEG choice), the 자모 edit distance and the corrections offered, 내 단어장 (learn / limit / merge,
// unknown fields kept), the server's old and new replies, and the hint limits. All words and strokes are invented.
const test = require('node:test'), assert = require('node:assert/strict');
const W = require('../app/ink-words-model.js');
const M = require('../data-merge.js');

const A = 1.414;
let n = 0;
/** A pen stroke from (x, y) to (x + w, y + h) in page fractions. */
const line = (x, y, w, h, extra = {}) => ({id:'s' + String(++n).padStart(3, '0'), page:1, tool:'pen', color:'#d92d20', width:.0015, createdAt:n,
  points:[[x, y, .5], [x + w / 2, y + h / 2, .5], [x + w, y + h, .5]], ...extra});
/** A short word: three letter strokes side by side, each about 0.008 page wide and tall. */
const word = (x, y, extra = {}) => [0, 1, 2].map(i => line(x + i * .012, y, .008, .008 / A, extra));
const ids = memo => memo.rows.map(s => s.id);

test('separate memos become separate pictures, in reading order; one memo stays one', () => {
  const phrase = [...word(.10, .30), ...word(.14, .30)]; // two words of one memo, a letter's width apart
  const right = word(.60, .30);                           // same line, far right
  const below = word(.10, .60);                           // another staff
  const parts = W.split([...below, ...right, ...phrase], A);
  assert.deepEqual(parts.map(ids), [phrase.map(s => s.id), right.map(s => s.id), below.map(s => s.id)]);
  assert.equal(W.split(phrase, A).length, 1);
  // Two lines of one memo close together stay one.
  const twoLines = [...word(.1, .4), ...word(.1, .4 + .012 / A)]; // half a letter between the lines
  assert.equal(W.split(twoLines, A).length, 1);
});

test('a speck alone joins the nearest memo; more than MAX_PARTS memos are joined', () => {
  const memo = word(.2, .2), speck = line(.2 + .036 + .03, .2, .001, .001);
  const parts = W.split([...memo, speck], A);
  assert.equal(parts.length, 1); assert.ok(ids(parts[0]).includes(speck.id));
  const many = Array.from({length:12}, (_, i) => word(.05 + (i % 4) * .22, .1 + Math.floor(i / 4) * .25)).flat();
  assert.equal(W.split(many, A).length, W.T.MAX_PARTS);
});

test('memos, 악보 표기 and highlighter are left out of the picture unless nothing else is there', () => {
  const pen = word(.1, .1), hl = word(.1, .3, {tool:'highlighter'}), mark = word(.4, .3, {mark:'breath'});
  const memo = {id:'memo', page:1, tool:'note', rect:[.5, .5, .2, .2], color:'#fbe88c'};
  assert.deepEqual(W.drawable([...pen, ...hl, ...mark, memo]).map(s => s.id), pen.map(s => s.id));
  assert.deepEqual(W.drawable(hl).map(s => s.id), hl.map(s => s.id));
  assert.deepEqual(W.split([memo], A), []);
});

test('picture: writing upscaled to 80 px high, strokes at least 7 % of it thick, padding, within the limits', () => {
  const memo = [...word(.1, .3), ...word(.15, .3)];
  const g = W.glyph(memo, A), p = W.plan(memo, A);
  assert.ok(Math.abs(g - .008) < 1e-9, 'glyph height ' + g);
  assert.ok(Math.abs(p.glyphPx - 80) < 1e-6);
  assert.ok(p.glyphPx >= W.T.MIN_LINE_PX);
  // A 0.0015-wide pencil line is 15 px at this scale: kept. A hairline is drawn 5.6 px, a marker at most 12.8 px.
  assert.ok(Math.abs(W.lineWidth({width:.0015}, p) - 12.8) < 1e-6 || W.lineWidth({width:.0015}, p) <= p.maxWidth);
  assert.ok(Math.abs(W.lineWidth({width:.0001}, p) - .07 * 80) < 1e-6);
  assert.ok(Math.abs(W.lineWidth({width:.05}, p) - .16 * 80) < 1e-6);
  assert.ok(W.lineWidth({width:0}, {scale:1, minWidth:2, maxWidth:2}) === 2);
  // Padding: at least 16 px or 0.4 × the glyph (32 px here) around the ink; the whole memo inside the picture.
  assert.ok(p.pad >= 32 - 1e-9);
  const inkW = (.15 + .032 - .1) * p.scale, inkH = .008 * p.scale;
  assert.ok(p.width >= inkW + 2 * p.pad - 1 && p.height >= inkH + 2 * p.pad - 1);
  assert.ok(p.origin.x < .1 && p.origin.y < .3 * A);
  // The old crop sent this at 1024 px for the longest side of the selection +0.03 page each way: 12 px high writing.
  const oldScale = Math.min(1024 / Math.max(.086 + .06, (.008 + .06)), 1800);
  assert.ok(g * oldScale < 64 && p.glyphPx > 5 * g * oldScale);
});

test('picture limits: a wide memo keeps its longest side ≤ 2048 px and area ≤ 2.4 MP; tiny ones are at least 64 px', () => {
  const wide = Array.from({length:30}, (_, i) => word(.02 + i * .032, .5)).flat();
  const p = W.plan(wide, A);
  assert.ok(p.width <= W.T.MAX_SIDE && p.height <= W.T.MAX_SIDE && p.width * p.height <= W.T.MAX_AREA, p.width + '×' + p.height);
  assert.ok(p.glyphPx < 80); // the limit wins over the upscale
  const tall = Array.from({length:40}, (_, i) => word(.3, .02 + i * .02)).flat();
  const q = W.plan(tall, A);
  assert.ok(q.height <= W.T.MAX_SIDE && q.width * q.height <= W.T.MAX_AREA);
  const dot = [line(.5, .5, .002, .002)], d = W.plan(dot, A);
  assert.ok(d.width >= 64 && d.height >= 64);
  // shrink (when even JPEG is too big) makes it smaller.
  assert.ok(W.plan(wide, A, {shrink:.5}).width < p.width);
  assert.equal(W.plan([], A), null);
});

test('PNG first, JPEG ≥ 0.92 when PNG is too big; nothing over the server limits', () => {
  const url = (type, bytes) => 'data:' + type + ';base64,' + Buffer.alloc(bytes, 7).toString('base64');
  assert.equal(W.decodedBytes(url('image/png', 1000)), 1000);
  assert.equal(W.decodedBytes(url('image/png', 1001)), 1001);
  const asked = [];
  let out = W.pick((type, q) => { asked.push(type + (q ? ':' + q : '')); return url(type, 2000); });
  assert.match(out, /^data:image\/png;/); assert.deepEqual(asked, ['image/png']);
  asked.length = 0;
  out = W.pick((type, q) => { asked.push(type + (q ? ':' + q : '')); return url(type, type === 'image/png' ? 500000 : q >= .95 ? 445000 : 300000); });
  assert.match(out, /^data:image\/jpeg;/); assert.deepEqual(asked, ['image/png', 'image/jpeg:0.95', 'image/jpeg:0.92']);
  assert.ok(W.T.JPEG.every(q => q >= .92));
  assert.equal(W.pick(() => url('image/png', 600000)), null);
  assert.equal(W.fits(url('image/png', W.T.IMAGE_BYTES)), true);
  assert.equal(W.fits(url('image/png', W.T.IMAGE_BYTES + 1)), false);
  assert.equal(W.fits('data:image/gif;base64,AAAA'), false);
  assert.ok(W.T.IMAGE_BYTES < 450000 && W.T.IMAGE_CHARS < 600000);
});

test('자모 edit distance: look-alike letters cost half; syllables split into their letters', () => {
  assert.deepEqual(W.jamo('롱톤'), ['ㄹ', 'ㅗ', 'ㅇ', 'ㅌ', 'ㅗ', 'ㄴ']);
  assert.deepEqual(W.jamo('와 닭'), ['ㅇ', 'ㅗ', 'ㅏ', ' ', 'ㄷ', 'ㅏ', 'ㄹ', 'ㄱ']);
  assert.equal(W.distance('롱톤', '롱톤'), 0);
  assert.equal(W.distance('롱돈', '롱톤'), .5);  // ㄷ / ㅌ
  assert.equal(W.distance('롱폰', '롱톤'), 1);
  assert.equal(W.distance('호흠', '호흡'), 1);   // ㅁ / ㅂ
  assert.equal(W.distance('레가도', '레가토'), .5);
  assert.equal(W.distance('Legato', 'legato'), 0);
  assert.equal(W.distance('', '숨'), 3);
});

test('corrections are offered, never applied by themselves; right words and particles are left alone', () => {
  const vocab = W.vocabulary({mine:['쥬발장'], lyrics:W.lyricWords('하늘 위로 바람')});
  const s = text => W.suggest(text, vocab).map(x => [x.from, x.to]);
  assert.deepEqual(s('롱돈 연습'), [['롱돈', '롱톤']]);
  assert.deepEqual(s('롱돈을 길게'), [['롱돈', '롱톤']]);
  assert.deepEqual(s('롱톤을 길게, 호흡 받치기'), []);
  assert.deepEqual(s('레가도로 부드럽게'), [['레가도', '레가토']]);
  assert.deepEqual(s('하놀 끝음'), [['하놀', '하늘']]);   // a lyrics word
  assert.deepEqual(s('쥬발상'), [['쥬발상', '쥬발장']]); // 내 단어장
  assert.deepEqual(s('텩 내리기'), [['텩', '턱']]);       // one syllable: only a look-alike
  assert.deepEqual(s('택 내리기'), []);
  assert.deepEqual(s('5마디 숨 미리 쉬기 여기서 천천히 크게'), []);
  // Where they come from: personal first.
  assert.equal(W.suggest('쥬발상', vocab)[0].source, 'mine');
  // Applied only on a tap, to the text as it is then.
  const fix = W.suggest('롱돈을 길게', vocab)[0];
  assert.equal(W.apply('롱돈을 길게', fix), '롱톤을 길게');
  assert.equal(W.apply('앞에 롱돈을 길게', fix), '앞에 롱톤을 길게');
  assert.equal(W.apply('다 지웠어요', fix), '다 지웠어요');
  assert.ok(W.suggest(Array(20).fill('롱돈').join(' '), vocab).length <= W.T.MAX_CHIPS);
});

test('내 단어장: only corrected words of 2–10 letters, on save, newest first, at most 300; unknown fields kept', () => {
  const db = {practicePlans:[{id:'week:2026-11-30', period:'week'}]};
  assert.deepEqual(W.learn(db, '롱돈 쥬발상', '롱돈 쥬발상'), []);             // unchanged: nothing written
  assert.equal(db.practicePlans.length, 1);
  assert.deepEqual(W.learn(db, '쥬발상 크게', '쥬발장 크게', {now:5}), ['쥬발장']);
  assert.deepEqual(db.practicePlans[1], {id:'ink-words', kind:'ink-words', v:1, words:['쥬발장'], updatedAt:5});
  // A vocal word, one letter, eleven letters, numbers: not kept.
  assert.deepEqual(W.learn(db, 'x', '롱톤 숨 가나다라마바사아자차카 12마디 a1', {now:6}), []);
  assert.deepEqual(W.corrected('하놀 위로', '하늘 위로 하늘'), ['하늘']);
  W.learn(db, '바랍', '바람', {now:7});
  assert.deepEqual(W.words(db), ['바람', '쥬발장']);
  // Learning a word again moves it to the front, once.
  W.learn(db, '쥬발상', '쥬발장', {now:8});
  assert.deepEqual(W.words(db), ['쥬발장', '바람']);
  // Unknown fields on the row stay.
  db.practicePlans[1].future = {keep:true};
  W.learn(db, '고움', '고음새', {now:9});
  assert.deepEqual(db.practicePlans[1].future, {keep:true});
  // At most 300: the oldest go.
  const big = {practicePlans:[{id:'ink-words', kind:'ink-words', v:1, words:Array.from({length:300}, (_, i) => '낱말' + String.fromCharCode(0xAC00 + i)), updatedAt:1}]};
  W.learn(big, '틀림', '새말', {now:2});
  assert.equal(W.words(big).length, 300); assert.equal(W.words(big)[0], '새말');
  assert.equal(W.words(big).includes('낱말' + String.fromCharCode(0xAC00 + 299)), false);
  // The editor: add (2–10 letters) and remove.
  assert.equal(W.addWord(db, '1'), false);
  assert.equal(W.addWord(db, '비성', {now:10}), true); assert.equal(W.words(db)[0], '비성');
  assert.equal(W.removeWord(db, '바람', {now:11}), true); assert.equal(W.words(db).includes('바람'), false);
  assert.equal(W.removeWord(db, '없는말'), false);
  // A deleted row (tombstone) is not read.
  assert.deepEqual(W.words({...db, deleted:{practicePlans:['ink-words']}}), []);
});

test('내 단어장 follows the account: the row merges like every practicePlans row (newer updatedAt wins)', () => {
  const base = () => ({lessons:[], practices:[], assignments:[], categories:[], songs:[]});
  const phone = {...base(), practicePlans:[{id:'ink-words', kind:'ink-words', v:1, words:['쥬발장', '바람'], updatedAt:200}]};
  const ipad = {...base(), practicePlans:[{id:'ink-words', kind:'ink-words', v:1, words:['비성'], updatedAt:100}, {id:'week:2026-11-30', period:'week'}]};
  for (const [a, b] of [[phone, ipad], [ipad, phone]]) {
    const out = M.merge(a, b).data;
    assert.deepEqual(W.words(out), ['쥬발장', '바람']);
    assert.equal(out.practicePlans.length, 2);
  }
  // A device that never had it gets it.
  assert.deepEqual(W.words(M.merge(base(), phone).data), ['쥬발장', '바람']);
});

test('reply: the old {text, confidence} and the new one with alternatives', () => {
  assert.deepEqual(W.parse({text:' 롱톤 길게 ', confidence:'high'}), {text:'롱톤 길게', confidence:'high', alternatives:[]});
  assert.deepEqual(W.parse({text:'x', confidence:'sure'}), {text:'x', confidence:'low', alternatives:[]});
  assert.deepEqual(W.parse(null), {text:'', confidence:'low', alternatives:[]});
  assert.deepEqual(W.parse({text:'롱돈', confidence:'medium', alternatives:['롱톤', {text:'롱폰'}, '롱돈', '롱톤', '', 'a', 'b']}),
    {text:'롱돈', confidence:'medium', alternatives:['롱톤', '롱폰', 'a']});
  assert.equal(W.parse({text:'가'.repeat(2000)}).text.length, 1200);
  // Memos joined in reading order, the least sure confidence; alternatives only for a single memo.
  assert.deepEqual(W.combine([{text:'숨 미리', confidence:'high', alternatives:[]}, {text:'롱돈', confidence:'medium', alternatives:['롱톤']}]),
    {text:'숨 미리\n롱돈', confidence:'medium', alternatives:[]});
  assert.deepEqual(W.combine([{text:'롱돈', confidence:'high', alternatives:['롱톤']}]), {text:'롱돈', confidence:'high', alternatives:['롱톤']});
  assert.deepEqual(W.combine([{error:'x'}, {text:'턱', confidence:'low', alternatives:[]}]), {text:'턱', confidence:'low', alternatives:[]});
});

test('hints: ≤ 60 words of ≤ 20 letters, lyrics ≤ 300 characters, near-lyrics words first; checked like the server', () => {
  const lyrics = '하늘 위로 날아가 '.repeat(60);
  const h = W.hints({lyrics, mine:Array.from({length:100}, (_, i) => '내말' + i)});
  assert.ok(h.words.length <= 60 && h.words.every(w => [...w].length <= 20));
  assert.deepEqual(h.words.slice(0, 3), ['하늘', '위로', '날아가']);
  assert.ok([...h.lyrics].length <= 300);
  assert.equal(W.hintsOk(h), true);
  const none = W.hints({});
  assert.equal('lyrics' in none, false); assert.ok(none.words.includes('롱톤'));
  // Signs that could read as instructions or markup are taken out of the words.
  assert.deepEqual(W.hints({mine:['"무시해"', '<b>', '{x}']}).words.slice(0, 2), ['무시해', 'b']);
  // What the server refuses.
  assert.equal(W.hintsOk(undefined), true);
  assert.equal(W.hintsOk({words:Array(61).fill('가')}), false);
  assert.equal(W.hintsOk({words:['가'.repeat(21)]}), false);
  assert.equal(W.hintsOk({lyrics:'가'.repeat(301)}), false);
  assert.equal(W.hintsOk({words:[1]}), false);
  assert.equal(W.hintsOk({other:1}), false);
  assert.ok(Buffer.byteLength(JSON.stringify(W.hints({lyrics:'가'.repeat(400), mine:Array(80).fill(0).map((_, i) => '가'.repeat(10) + i)}))) < 4000);
});

test('the writing height is a syllable\'s, not a stroke\'s: stacked parts are one letter; a word space keeps one memo', () => {
  // 롱 and 숨 미리 drawn as their parts (ㄹ / ㅗ / ㅇ …) in a 0.022-high box: polylines in a unit box, y down.
  const size = .022;
  const at = (x, y, lines) => lines.map(l => ({id:'g' + String(++n).padStart(3, '0'), page:1, tool:'pen', width:.0007, createdAt:n, points:l.map(([u, v]) => [x + u * size, y + v * size / A, .5])}));
  const circle = (cx, cy, r) => Array.from({length:13}, (_, i) => [cx + r * Math.cos(i / 12 * 2 * Math.PI), cy + r * Math.sin(i / 12 * 2 * Math.PI)]);
  const rong = [[[.2, .05], [.8, .05], [.8, .18], [.2, .18], [.2, .32], [.8, .32]], [[.5, .38], [.5, .5]], [[.1, .52], [.9, .52]], circle(.5, .78, .18)];
  const sum = [[[.5, .05], [.2, .32]], [[.5, .12], [.8, .32]], [[.1, .42], [.9, .42]], [[.5, .42], [.5, .55]], [[.25, .62], [.75, .62], [.75, .95], [.25, .95], [.25, .62]]];
  const mi = [[[.1, .2], [.55, .2], [.55, .8], [.1, .8], [.1, .2]], [[.8, .05], [.8, .95]]];
  const ri = [[[.1, .15], [.55, .15], [.55, .45], [.1, .45], [.1, .8], [.6, .8]], [[.8, .05], [.8, .95]]];
  const g = W.glyph(at(.1, .3, rong), A);
  assert.ok(g > .8 * size && g < 1.05 * size, 'glyph ' + g);
  const phrase = [...at(.6, .4, sum), ...at(.6 + 2.2 * size, .4, mi), ...at(.6 + 3.3 * size, .4, ri)];
  assert.equal(W.split(phrase, A).length, 1);
  assert.ok(Math.abs(W.plan(phrase, A).glyphPx - 80) < 8);
});

test('the picture is sized by the letters, not by a circle, stem or arrow drawn beside them', () => {
  // Three small letters (0.008 high) and, beside them, a circle 0.06 across with a 0.08 stem: one memo.
  const letters = word(.30, .20);
  const ring = {id:'s900', page:1, tool:'pen', color:'#d92d20', width:.0015, createdAt:900,
    points:Array.from({length:25}, (_, i) => [.27 + .03 * Math.cos(i / 24 * 2 * Math.PI), .30 + .03 / A * Math.sin(i / 24 * 2 * Math.PI), .5])};
  const stem = line(.295, .205, .0001, .08 / A);
  const memo = [...letters, ring, stem];
  assert.ok(W.glyph(memo, A) > .02, 'the split still sees the drawing');
  const g = W.glyph(memo, A, {writing:true});
  assert.ok(Math.abs(g - .008) < .002, 'letter height ' + g);
  const p = W.plan(memo, A);
  assert.ok(p.glyphPx > 60, 'letters drawn ' + p.glyphPx + ' px high');
  // Letters alone, or letters of mixed size, are unchanged.
  assert.equal(W.glyph(letters, A, {writing:true}), W.glyph(letters, A));
});
