// 악보 음표 (app/score-notes-model.js): one part of a MusicXML score as events in beats and seconds, for the 피아노
// 멜로디 track and the rhythm drill. Every score here is a tiny hand-written invented one.
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const N = require('../app/score-notes-model.js');
const {parseXml} = require('./helpers/score-song.cjs');
const S = require('./helpers/score-song.cjs');

const pitch = (step, octave, alter) => '<pitch><step>' + step + '</step>' + (alter ? '<alter>' + alter + '</alter>' : '') + '<octave>' + octave + '</octave></pitch>';
/** note('C4', 4, {lyric, tie:'start'|'stop'|'both', chord, rest, grace, voice, staff}) with divisions 4 (= a quarter). */
function note(name, dur, o = {}) {
  if (o.rest) return '<note><rest/><duration>' + dur + '</duration>' + (o.voice ? '<voice>' + o.voice + '</voice>' : '') + '</note>';
  const [, step, acc, oct] = /^([A-G])(#|b)?(\d)$/.exec(name);
  const ties = o.tie === 'both' ? ['stop', 'start'] : o.tie ? [o.tie] : [];
  return '<note>' + (o.grace ? '<grace/>' : '') + (o.chord ? '<chord/>' : '') + pitch(step, oct, acc === '#' ? 1 : acc === 'b' ? -1 : 0) +
    (o.grace ? '' : '<duration>' + dur + '</duration>') + ties.map(t => '<tie type="' + t + '"/>').join('') + '<voice>' + (o.voice || 1) + '</voice>' + (o.staff ? '<staff>' + o.staff + '</staff>' : '') +
    (o.lyric ? '<lyric number="1"><syllabic>' + (o.syl || 'single') + '</syllabic><text>' + o.lyric + '</text></lyric>' : '') + '</note>';
}
const attrs = (time = '4/4', extra = '') => '<attributes><divisions>4</divisions><time><beats>' + time.split('/')[0] + '</beats><beat-type>' + time.split('/')[1] + '</beat-type></time>' + extra + '</attributes>';
const measure = (no, body) => '<measure number="' + no + '">' + body + '</measure>';
const scorePart = (id, name) => '<score-part id="' + id + '"><part-name>' + name + '</part-name></score-part>';
const score = (parts, bodies) => '<?xml version="1.0" encoding="UTF-8"?><score-partwise version="3.1"><part-list>' + parts.join('') + '</part-list>' + bodies.join('') + '</score-partwise>';
const part = (id, measures) => '<part id="' + id + '">' + measures.join('') + '</part>';
const tempo = bpm => '<direction placement="above"><sound tempo="' + bpm + '"/></direction>';
const metronome = (unit, per, dot) => '<direction placement="above"><direction-type><metronome><beat-unit>' + unit + '</beat-unit>' + (dot ? '<beat-unit-dot/>' : '') + '<per-minute>' + per + '</per-minute></metronome></direction-type></direction>';
const read = (xml, o) => N.read(xml, {parse:parseXml, ...o});
const short = e => [e.midi, e.start, e.dur, e.measure];

test('ties are merged across the barline, rests are gaps, grace notes are ignored', () => {
  const xml = score([scorePart('P1', 'Voice')], [part('P1', [
    measure(1, attrs() + tempo(90) + note('C4', 4, {lyric:'la'}) + note('D4', 1, {grace:true}) + note('D4', 4, {lyric:'li'}) + note('C4', 4, {rest:true}) + note('E4', 4, {tie:'start', lyric:'lo'})),
    measure(2, note('E4', 8, {tie:'both'}) + note('E4', 4, {tie:'stop'}) + note('F4', 4))
  ])]);
  const r = read(xml);
  assert.equal(r.pick, 'P1');
  assert.deepEqual(r.part.events.map(short), [[60, 0, 1, '1'], [62, 1, 1, '1'], [64, 3, 4, '1'], [65, 7, 1, '2']]);
  assert.deepEqual(r.part.events.map(e => e.lyric || ''), ['la', 'li', 'lo', '']);
  assert.deepEqual(r.part.events.map(e => e.beat), [1, 2, 4, 4]);
  assert.deepEqual(r.part.measures.map(m => [m.no, m.start, m.beats, m.timeSig]), [['1', 0, 4, '4/4'], ['2', 4, 4, '4/4']]);
  assert.deepEqual(r.part.tempo, [{at:0, bpm:90}]);
  assert.equal(r.part.tempoDefault, false);
  // Seconds at ♩=90: one beat is 2/3 s.
  const sec = N.seconds(r.part);
  assert.deepEqual(sec.map(e => [e.midi, +e.t.toFixed(3), +e.dur.toFixed(3)]), [[60, 0, .667], [62, .667, .667], [64, 2, 2.667], [65, 4.667, .667]]);
  // Half speed doubles every time.
  assert.equal(+N.seconds(r.part, {tempoScale:.5})[3].t.toFixed(3), 9.333);
});

test('3/4 and 6/8: measure lengths and beats in quarter notes', () => {
  const xml = score([scorePart('P1', 'Soprano')], [part('P1', [
    measure(1, attrs('3/4') + note('G4', 4, {lyric:'a'}) + note('A4', 4, {lyric:'b'}) + note('B4', 4, {lyric:'c'})),
    measure(2, attrs('6/8') + note('C5', 6, {lyric:'d'}) + note('D5', 2, {lyric:'e'}) + note('E5', 4, {lyric:'f'})),
    measure(3, note('F5', 12, {lyric:'g'}))
  ])]);
  const p = read(xml).part;
  assert.deepEqual(p.measures.map(m => [m.no, m.start, m.beats, m.timeSig]), [['1', 0, 3, '3/4'], ['2', 3, 3, '6/8'], ['3', 6, 3, '6/8']]);
  assert.deepEqual(p.events.map(short), [[67, 0, 1, '1'], [69, 1, 1, '1'], [71, 2, 1, '1'], [72, 3, 1.5, '2'], [74, 4.5, .5, '2'], [76, 5, 1, '2'], [77, 6, 3, '3']]);
  assert.deepEqual(p.events.map(e => e.beat), [1, 2, 3, 1, 2.5, 3, 1]);
  assert.equal(N.measureStart(p, 3), 6);
  assert.equal(N.measureAt(p, 4.9).no, '2');
});

test('no tempo in the score: ♩=100 and tempoDefault (the screen says so)', () => {
  const xml = score([scorePart('P1', 'Voice')], [part('P1', [measure(1, attrs() + note('C4', 16, {lyric:'oo'}))])]);
  const p = read(xml).part;
  assert.deepEqual(p.tempo, [{at:0, bpm:100}]);
  assert.equal(p.tempoDefault, true);
  assert.equal(N.seconds(p)[0].dur, 2.4);
});

test('tempo changes: <sound tempo>, a dotted metronome mark, and marks found only on another part', () => {
  const xml = score([scorePart('P1', 'Voice'), scorePart('P2', 'Piano')], [
    part('P1', [measure(1, attrs() + note('C4', 16, {lyric:'a'})), measure(2, note('D4', 16, {lyric:'b'})), measure(3, note('E4', 16, {lyric:'c'}))]),
    part('P2', [measure(1, '<attributes><divisions>4</divisions><staves>2</staves></attributes>' + tempo(120) + note('C3', 16, {staff:2})),
      measure(2, metronome('quarter', 60, true) + note('C3', 16, {staff:2})), measure(3, metronome('half', 30) + note('C3', 16, {staff:2}))])
  ]);
  const r = read(xml);
  assert.equal(r.pick, 'P1');
  assert.deepEqual(r.part.tempo, [{at:0, bpm:120}, {at:4, bpm:90}, {at:8, bpm:60}]);
  const sec = N.seconds(r.part);
  assert.deepEqual(sec.map(e => [+e.t.toFixed(3), +e.dur.toFixed(3)]), [[0, 2], [2, 2.667], [4.667, 4]]);
  assert.equal(+N.timeAt(r.part, 6).toFixed(3), 3.333);
  assert.equal(+N.beatAt(r.part, 3.3333).toFixed(2), 6);
});

test('a chord in the vocal part keeps the top note; lyrics with syllables', () => {
  const xml = score([scorePart('P1', 'Lead Vocal')], [part('P1', [measure(1, attrs() +
    note('E4', 4, {lyric:'Hal', syl:'begin'}) + note('G4', 4, {chord:true}) + note('C4', 4, {chord:true}) +
    note('A4', 4, {lyric:'le', syl:'middle'}) + note('B4', 4, {lyric:'lu', syl:'end'}) + note('C5', 4, {lyric:'jah'}))])]);
  const p = read(xml).part;
  assert.deepEqual(p.events.map(e => [e.midi, e.start, e.lyric]), [[67, 0, 'Hal-'], [69, 1, 'le-'], [71, 2, 'lu'], [72, 3, 'jah']]);
});

test('the piano part is never picked as the sung part; it can be read as 반주 with every chord note', () => {
  const xml = score([scorePart('P1', 'Piano'), scorePart('P2', 'Voice')], [
    part('P1', [measure(1, '<attributes><divisions>4</divisions><staves>2</staves></attributes>' + note('C5', 16, {staff:1}) + note('E5', 16, {staff:1, chord:true}) +
      '<backup><duration>16</duration></backup>' + note('C3', 8, {staff:2, voice:5}) + note('G3', 8, {staff:2, voice:5}))]),
    part('P2', [measure(1, attrs() + note('G4', 16, {lyric:'ah'}))])
  ]);
  const plain = read(xml);
  assert.equal(plain.pick, 'P2'); assert.equal(plain.hasAccompaniment, true); assert.equal(plain.accompaniment, undefined);
  const r = read(xml, {accompaniment:true});
  assert.deepEqual(r.accompaniment.events.map(e => [e.midi, e.start, e.dur]), [[48, 0, 2], [72, 0, 4], [76, 0, 4], [55, 2, 2]]);
  assert.equal(r.accompaniment.partId, 'P1');
});

test('a part is refused when it cannot be the voice, and an explicit partId wins', () => {
  // Two vocal-looking parts: ambiguous; read() still takes the first one and says it guessed.
  const xml = score([scorePart('P1', 'Soprano'), scorePart('P2', 'Alto')], [
    part('P1', [measure(1, attrs() + note('C5', 16))]), part('P2', [measure(1, attrs() + note('A4', 16))])]);
  const r = read(xml);
  assert.equal(r.ambiguous, true); assert.equal(r.guessed, true); assert.equal(r.pick, 'P1');
  const chosen = read(xml, {partId:'P2'});
  assert.equal(chosen.pick, 'P2'); assert.equal(chosen.ambiguous, false); assert.equal(chosen.part.events[0].midi, 69);
  // Only a piano: nothing to sing.
  const piano = score([scorePart('P1', 'Piano')], [part('P1', [measure(1, '<attributes><divisions>4</divisions><staves>2</staves></attributes>' + note('C4', 16, {staff:1}))])]);
  const none = read(piano);
  assert.equal(none.pick, null); assert.equal(none.part, null);
  assert.throws(() => N.extract(parseXml(xml), 'P9'), /파트를 찾지 못했어요/);
  assert.throws(() => N.read('<html/>', {parse:parseXml}), /MusicXML/);
});

test('the shared 32-measure fixture: same notes as score-range-model melody(), plus seconds at ♩=112', () => {
  const R = require('../app/score-range-model.js');
  const s = S.song(), xml = S.xml(s), doc = parseXml(xml);
  const p = N.extract(doc, 'P1'), m = R.melody(doc, 'P1');
  assert.deepEqual(p.events.map(e => [e.midi, e.start, e.dur, e.measure]), m.notes.map(n => [n.midi, n.beat, n.beats, n.measure]));
  assert.equal(p.measures.length, 32); assert.deepEqual(p.tempo, [{at:0, bpm:112}]);
  const sec = N.seconds(p);
  assert.ok(Math.abs(sec.at(-1).t - p.events.at(-1).start * 60 / 112) < 1e-3);
});
