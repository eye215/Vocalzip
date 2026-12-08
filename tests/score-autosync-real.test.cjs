// 마디와 MR 자동으로 맞추기 on MRs like the real ones (bug of 2026-12-08: every real MR the owner tried was called
// "이 MR은 악보와 잘 맞지 않아요"). The owner's scores are voice + piano; an MR is the accompaniment only, played by
// other instruments with drums, echo, noise, a tempo that wanders a little and an intro that is not in the score
// (tests/helpers/autosync-band.cjs; all invented and synthesized). The old verdict (the shuffled-measures check) called
// every one of these 'bad' (numbers in the report of this change); the new one must not, and must still refuse a
// different song.
const test = require('node:test'), assert = require('node:assert/strict');
const A = require('../app/score-autosync-model.js');
const N = require('../app/score-notes-model.js');
const R = require('../app/score-range-model.js');
const B = require('./helpers/autosync-band.cjs');

function inputs(text) {
  const doc = B.parseXml(text), pick = A.scoreParts(doc, {range:R, notes:N});
  const main = pick.parts[0];
  const seq = main.measures.map((m, i) => ({ord:i, index:i, number:m.no, beats:m.beats, page:1, system:Math.floor(i / 4), first:i % 4 === 0}));
  const order = A.playOrder(seq, A.form(doc));
  return {pick, seq, order, timeline:A.timeline({parts:pick.parts, seq, order})};
}
const SONG = B.popSong({measures:40, seed:3});
const MR = B.band(SONG);
const report = {};
/** Share of measure starts within `limit` seconds of where the MR plays them (truth: one per bar of `truth`). */
function within(out, truth, limit = .3) {
  const errors = out.anchors.map((a, i) => Math.abs(a.t - truth[i]));
  return {share:errors.filter(e => e <= limit).length / errors.length, max:Math.max(...errors)};
}
const row = (name, out, extra = {}) => { report[name] = {verdict:out.verdict, confidence:out.confidence, low:out.low, key:out.key, scale:out.scale, ...out.stats, ...extra}; };

test('the sung part is found and left out of a voice + piano score, whatever the part names', () => {
  for (const [names, lyrics] of [[['Voice', 'Piano'], true], [['P1', 'Part 2'], true], [['P1', 'Part 2'], false], [['', ''], false], [['Soprano', 'Pno.'], false]]) {
    const inp = inputs(B.popXml(SONG, {names, lyrics}));
    assert.deepEqual(inp.pick.voice, ['P1'], JSON.stringify(names) + ' lyrics ' + lyrics);
    assert.deepEqual(inp.pick.used, ['P2']); assert.equal(inp.pick.lead, false);
    // Only the piano's notes (both staves: bass below C3 and chords above) are matched; none of the melody's.
    const midis = new Set(inp.timeline.notes.map(n => n.midi));
    assert.ok([...midis].some(m => m < 48) && [...midis].some(m => m >= 60), 'both staves');
    assert.equal(inp.timeline.notes.length, SONG.measures.reduce((a, m) => a + m.rh.reduce((x, [ch]) => x + ch.length, 0) + m.lh.length, 0));
  }
  // Unsure guess (two plain lines): the one with lyrics is the voice.
  const list = [{id:'P1', type:'unknown', notes:40, lyrics:0, staves:1}, {id:'P2', type:'unknown', notes:50, lyrics:30, staves:1}, {id:'P3', type:'piano', notes:200, lyrics:0, staves:2}];
  assert.deepEqual(A.roles(list).voice, ['P2']);
  // One part only: a lead sheet (its melody and chord symbols are used).
  assert.deepEqual(A.roles([{id:'P1', type:'vocal', notes:40, lyrics:30}]), {voice:['P1'], used:['P1'], lead:true});
});
test('chord symbols of a lead sheet become the harmony to match (each bar its chord, root in the bass)', () => {
  const inp = inputs(B.popXml(SONG, {layout:'lead'}));
  assert.equal(inp.pick.lead, true); assert.equal(inp.pick.chords > 0, true);
  const doc = B.parseXml(B.popXml(SONG, {layout:'lead'})), part = N.extract(doc, 'P1', {mode:'all'});
  const h = A.harmonyEvents(doc, 'P1', part.measures);
  // Bar 1 is I in C: C2 bass, C E G above; one bar long.
  assert.deepEqual(h.filter(e => e.start === 0).map(e => e.midi), [36, 48, 52, 55]);
  assert.ok(h.filter(e => e.start === 0).every(e => e.dur === 4));
  assert.equal(new Set(h.map(e => e.start)).size, SONG.measures.length);
  assert.equal(inp.timeline.melodyOnly, false);
  assert.ok(inp.timeline.notes.some(n => n.w === .3), 'the melody, lightly');
});
test('a realistic pop MR (40 bars, voice + piano score, band + drums, 8 s intro, drift): not bad, 90% within 0.3 s', () => {
  const inp = inputs(B.popXml(SONG)), out = A.run(MR.samples, MR.rate, inp.timeline), w = within(out, MR.truth);
  row('pop voice+piano', out, {within03:+w.share.toFixed(2), max:+w.max.toFixed(2)});
  assert.notEqual(out.verdict, 'bad', JSON.stringify(out.stats));
  assert.equal(out.anchors.length, 40);
  assert.ok(w.share >= .9, 'within 0.3 s: ' + w.share);
  assert.ok(out.stats.score >= .75, 'score ' + out.stats.score);
  // Generic part names, no lyrics: the same.
  const plain = A.run(MR.samples, MR.rate, inputs(B.popXml(SONG, {names:['P1', 'Part 2'], lyrics:false})).timeline);
  assert.notEqual(plain.verdict, 'bad'); assert.ok(within(plain, MR.truth).share >= .9);
});
test('the same score with OMR errors (15% of notes wrong or missing, one measure dropped): not bad', () => {
  const inp = inputs(B.popXml(B.omrNoise(SONG, {wrong:.15, drop:13}))), out = A.run(MR.samples, MR.rate, inp.timeline);
  const truth = MR.truth.filter((_, i) => i !== 13), w = within(out, truth);
  row('pop OMR errors', out, {within03:+w.share.toFixed(2)});
  assert.notEqual(out.verdict, 'bad', JSON.stringify(out.stats));
  assert.equal(out.anchors.length, 39);
  assert.ok(w.share >= .8, 'within 0.3 s: ' + w.share);
});
test('a lead sheet with chord symbols only, the same MR: not bad, 90% within 0.3 s', () => {
  const inp = inputs(B.popXml(SONG, {layout:'lead'})), out = A.run(MR.samples, MR.rate, inp.timeline), w = within(out, MR.truth);
  row('lead sheet + chords', out, {within03:+w.share.toFixed(2)});
  assert.notEqual(out.verdict, 'bad', JSON.stringify(out.stats));
  assert.ok(w.share >= .9, 'within 0.3 s: ' + w.share);
});
test('a melody-only lead sheet (no chords, no piano): refused with its own reason', () => {
  const out = A.run(MR.samples, MR.rate, inputs(B.popXml(SONG, {layout:'lead', harmony:false})).timeline);
  row('melody only', out);
  assert.equal(out.verdict, 'bad'); assert.equal(out.why, 'melody');
});
test('a truly different song (other progression, other key, same band): bad', () => {
  const other = B.popSong({measures:40, seed:21, key:5, verse:['ii', 'V', 'I', 'vi'], chorus:['I', 'bVII', 'IV', 'I']});
  const mr = B.band(other), out = A.run(mr.samples, mr.rate, inputs(B.popXml(SONG)).timeline);
  row('different song, other key', out);
  assert.equal(out.verdict, 'bad', JSON.stringify(out.stats)); assert.deepEqual(out.anchors, []);
  // Another progression in the same key: at most 'check', with low overall confidence and most measures unsure.
  const same = B.band(B.popSong({measures:40, seed:21, verse:['vi', 'IV', 'I', 'V'], chorus:['ii', 'V', 'I', 'I']}));
  const out2 = A.run(same.samples, same.rate, inputs(B.popXml(SONG)).timeline);
  row('different song, same key', out2);
  assert.notEqual(out2.verdict, 'good');
  if (out2.verdict === 'check') { assert.ok(out2.confidence < .5, 'confidence ' + out2.confidence); assert.ok(out2.low >= 15, 'low ' + out2.low); }
});
test.after(() => { console.log('autosync realistic ' + JSON.stringify(report, null, 1)); });
