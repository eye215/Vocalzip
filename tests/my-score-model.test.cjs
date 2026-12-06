// 악보 내 버전 (app/my-score-model.js): the person's own version of a converted score — a few measures replaced — read,
// applied to a VzipScoreNotes part, written, and the 연습키 transpose. Every score and row here is invented.
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const V = require('../app/my-score-model.js');
const N = require('../app/score-notes-model.js');
const {parseXml} = require('./helpers/score-song.cjs');

const STEPS = ['C', 'C', 'D', 'D', 'E', 'F', 'F', 'G', 'G', 'A', 'A', 'B'], ALTER = [0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0];
const pitch = m => '<pitch><step>' + STEPS[m % 12] + '</step>' + (ALTER[m % 12] ? '<alter>1</alter>' : '') + '<octave>' + (Math.floor(m / 12) - 1) + '</octave></pitch>';
let k = 0;
/** measures [[midi, beats], …] in 4/4, divisions 2, with lyrics. */
const xml = measures => '<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list><part id="P1">' +
  measures.map((bar, i) => '<measure number="' + (i + 1) + '">' + (i ? '' : '<attributes><divisions>2</divisions><key><fifths>-3</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes><direction><sound tempo="120"/></direction>') +
    bar.map(([m, b]) => '<note>' + pitch(m) + '<duration>' + b * 2 + '</duration><voice>1</voice><lyric><syllabic>single</syllabic><text>w' + (k++) + '</text></lyric></note>').join('') + '</measure>').join('') + '</part></score-partwise>';
const PART = N.read(xml([[[60, 1], [62, 1], [63, 2]], [[65, 2], [67, 2]], [[68, 1], [68, 1], [70, 2]]]), {parse:parseXml}).part;
const row = (measures, more = {}) => ({id:'scorever:sc1', kind:'score-version', songId:'s1', scoreId:'sc1', measures, updatedAt:5, ...more});
const db = (plans, songs = [{id:'s1', title:'곡'}]) => ({songs, practicePlans:plans});
const short = e => [e.midi, e.start, e.dur, e.measure];

test('versionOf: the row of (song, score); bad rows and bad notes are ignored; nothing edited is null', () => {
  assert.equal(V.versionOf(db([]), 's1', 'sc1'), null);
  assert.equal(V.versionOf({}, 's1', 'sc1'), null);
  assert.equal(V.versionOf(db([row({})]), 's1', 'sc1'), null, 'an emptied row is no version');
  const v = V.versionOf(db([row({2:[{midi:66, start:0, dur:4}]})]), 's1', 'sc1');
  assert.deepEqual(v, {id:'scorever:sc1', songId:'s1', scoreId:'sc1', measures:{2:[{midi:66, start:0, dur:4}]}, updatedAt:5});
  // Other kinds, other songs, garbage.
  assert.equal(V.versionOf(db([row({2:[]}, {kind:'week'})]), 's1', 'sc1'), null);
  assert.equal(V.versionOf(db([row({2:[]}, {songId:'s9'})]), 's1', 'sc1'), null);
  assert.equal(V.versionOf(db([null, 7, 'x', row('nope')]), 's1', 'sc1'), null);
  assert.equal(V.versionOf(db([row({2:[]})]), 's1', ''), null);
  // Bad notes inside a measure are dropped; a measure that is not a list is dropped; an empty list stays (all notes out).
  const w = V.versionOf(db([row({1:[{midi:60.5, start:0, dur:1}, {midi:62, start:-1, dur:1}, {midi:64, start:1, dur:0}, {midi:200, start:0, dur:1}, null, {midi:65, start:2, dur:1, lyric:'  la '}], 2:'x', 3:[], '':[{midi:60, start:0, dur:1}]})]), 's1', 'sc1');
  assert.deepEqual(w.measures, {1:[{midi:65, start:2, dur:1, lyric:'la'}], 3:[]});
});

test('apply: an edited measure replaces only its events; lyrics kept; never mutates; empty version is identity', () => {
  const before = JSON.stringify(PART);
  const v = {measures:{2:[{midi:66, start:0, dur:1, lyric:'new'}, {midi:67, start:1, dur:3}]}};
  const out = V.apply(PART, v);
  assert.equal(JSON.stringify(PART), before, 'the part is not changed');
  assert.notEqual(out, PART);
  assert.deepEqual(out.events.map(short), [[60, 0, 1, '1'], [62, 1, 1, '1'], [63, 2, 2, '1'], [66, 4, 1, '2'], [67, 5, 3, '2'], [68, 8, 1, '3'], [68, 9, 1, '3'], [70, 10, 2, '3']]);
  // The other measures' events are the same objects, untouched; lyrics of the original stay, the new note's lyric too.
  assert.equal(out.events[0], PART.events[0]);
  assert.deepEqual(out.events.map(e => e.lyric || ''), ['w0', 'w1', 'w2', 'new', '', 'w5', 'w6', 'w7']);
  assert.deepEqual(out.events[3], {midi:66, start:4, dur:1, measure:'2', mi:1, beat:1, lyric:'new'});
  assert.deepEqual(out.edited, ['2']);
  assert.deepEqual(out.measures, PART.measures);
  assert.equal(out.tempo, PART.tempo);
  // Empty / missing / unknown measures: the same part back.
  assert.equal(V.apply(PART, {measures:{}}), PART);
  assert.equal(V.apply(PART, null), PART);
  assert.equal(V.apply(PART, {measures:{99:[{midi:60, start:0, dur:1}]}}), PART);
  // A measure emptied of notes.
  assert.deepEqual(V.apply(PART, {measures:{1:[]}}).events.map(e => e.measure), ['2', '2', '3', '3', '3']);
  // Seconds follow: measure 2 at ♩=120 starts at 2 s.
  const sec = N.seconds(out);
  assert.deepEqual(sec.slice(3, 5).map(e => [e.midi, e.t, e.dur]), [[66, 2, .5], [67, 2.5, 1.5]]);
});

test('transposeOf: 연습키 − 원키 from the song keys; 0 when unknown', () => {
  const t = repertoire => V.transposeOf(db([], [{id:'s1', repertoire}]), 's1');
  assert.equal(t({originalKey:'E', practiceKey:'D'}), -2);
  assert.equal(t({originalKey:'C', practiceKey:'F'}), 5);
  assert.equal(t({originalKey:'C', practiceKey:'F#'}), 6);
  assert.equal(t({originalKey:'C', practiceKey:'G'}), -5);
  assert.equal(t({practiceKey:'-3'}), -3);
  assert.equal(t({practiceKey:'2키 올림'}), 2);
  assert.equal(t({originalKey:'E'}), 0);
  assert.equal(t({originalKey:'여자 키', practiceKey:'D'}), 0);
  assert.equal(t({}), 0);
  assert.equal(V.transposeOf(db([]), 's1'), 0);
  assert.equal(V.transposeOf(db([], []), 's1'), 0);
  assert.equal(V.transposeOf(null, 's1'), 0);
  // Older data: the keys on a score.
  assert.equal(V.transposeOf(db([], [{id:'s1', scores:[{id:'a', originalKey:'A', practiceKey:'G'}]}]), 's1'), -2);
});

test('partFor: 내 버전 when there is one and it is wanted, else the original', () => {
  const d = db([row({3:[{midi:72, start:0, dur:4}]})]);
  assert.deepEqual(V.partFor(d, 's1', 'sc1', PART).events.filter(e => e.measure === '3').map(short), [[72, 8, 4, '3']]);
  assert.equal(V.partFor(d, 's1', 'sc1', PART, {mine:false}), PART);
  assert.equal(V.partFor(d, 's1', 'other', PART), PART);
  assert.equal(V.partFor(db([]), 's1', 'sc1', PART), PART);
});

test('write / clearAll: one row per (song, score), unknown fields kept, a tombstone of it removed, emptied not deleted', () => {
  const d = {songs:[], practicePlans:[{id:'week:2026-11-30', kind:'week'}], deleted:{practicePlans:['scorever:sc1', 'other']}};
  assert.equal(V.write(d, {songId:'s1', scoreId:'sc1', no:'2', notes:[{midi:67, start:1, dur:1}, {midi:66, start:0, dur:1}], now:10}), true);
  assert.equal(d.practicePlans.length, 2);
  assert.deepEqual(d.practicePlans[1], {id:'scorever:sc1', kind:'score-version', songId:'s1', scoreId:'sc1', measures:{2:[{midi:66, start:0, dur:1}, {midi:67, start:1, dur:1}]}, updatedAt:10});
  assert.deepEqual(d.deleted.practicePlans, ['other']);
  d.practicePlans[1].extra = {keep:true};
  V.write(d, {songId:'s1', scoreId:'sc1', no:3, notes:[], now:11});
  assert.equal(d.practicePlans.length, 2, 'still one row for this score');
  assert.deepEqual(Object.keys(d.practicePlans[1].measures), ['2', '3']);
  assert.deepEqual(d.practicePlans[1].extra, {keep:true});
  // Back to the original: the measure goes; nothing to take back is no change.
  assert.equal(V.write(d, {songId:'s1', scoreId:'sc1', no:'3', notes:null, now:12}), true);
  assert.equal(V.write(d, {songId:'s1', scoreId:'sc1', no:'3', notes:null, now:13}), false);
  assert.equal(d.practicePlans[1].updatedAt, 12);
  assert.equal(V.write({practicePlans:[]}, {songId:'s1', scoreId:'sc2', no:'1', notes:null}), false, 'no row made for nothing');
  // 모두 원래대로.
  assert.equal(V.clearAll(d, {songId:'s1', scoreId:'sc1', now:20}), true);
  assert.deepEqual(d.practicePlans[1].measures, {});
  assert.deepEqual(d.practicePlans[1].extra, {keep:true});
  assert.equal(V.clearAll(d, {songId:'s1', scoreId:'sc1', now:21}), false);
  assert.equal(V.versionOf(d, 's1', 'sc1'), null);
  // A row of another kind under the same id is never taken over.
  assert.throws(() => V.write({practicePlans:[{id:'scorever:x', kind:'week'}]}, {songId:'s1', scoreId:'x', no:'1', notes:[]}));
  assert.throws(() => V.write({practicePlans:[]}, {songId:'s1', scoreId:'x', no:'', notes:[]}));
});

test('editor helpers: notes of a measure, same, end, beats text, spelling with the key, describe', () => {
  assert.deepEqual(V.notesOf(PART, '2'), [{midi:65, start:0, dur:2, lyric:'w3'}, {midi:67, start:2, dur:2, lyric:'w4'}]);
  assert.deepEqual(V.notesOf(PART, '9'), []);
  assert.equal(V.same([{midi:60, start:0, dur:1, lyric:'a'}], [{midi:60, start:0, dur:1}]), true);
  assert.equal(V.same([{midi:60, start:0, dur:1}], [{midi:60, start:0, dur:2}]), false);
  assert.equal(V.endOf([{midi:60, start:3, dur:1.5}, {midi:60, start:0, dur:1}]), 4.5);
  assert.deepEqual([3.5, 4, .5, 2.25, 3.75, 1.375].map(V.beatsText), ['3½', '4', '½', '2¼', '3¾', '1.375']);
  // E♭ major (fifths −3): A♭ is in the key, A natural needs a sign; C♯ major-ish spelling in sharp keys.
  assert.equal(V.noteName(68, -3), 'A♭4');
  assert.deepEqual(V.spell(69, -3), {letter:5, octave:4, alter:0, step:33, accidental:'natural'});
  assert.equal(V.spell(68, -3).accidental, '');
  assert.equal(V.noteName(61, 0), 'C♯4');
  assert.equal(V.noteName(61, -1), 'D♭4');
  assert.equal(V.noteName(65, 1), 'F4');
  assert.equal(V.spell(65, 1).accidental, 'natural');
  assert.equal(V.noteName(66, 1), 'F♯4');
  // A staff step in the key: the 3rd space of a treble staff (C5) and the A line in E♭ major (A♭4).
  assert.equal(V.stepMidi(35, 0), 72);
  assert.equal(V.stepMidi(33, -3), 68);
  assert.equal(V.stepMidi(V.spell(70, -3).step + 1, -3), 72);
  assert.equal(V.describe([{midi:68, start:0, dur:4}], [{midi:71, start:0, dur:4}], -3), '음 바꿈 A♭4 → B4');
  assert.equal(V.describe([{midi:60, start:0, dur:2}, {midi:62, start:2, dur:2}], [{midi:60, start:0, dur:1}, {midi:62, start:1, dur:3}]), '리듬 바꿈');
  assert.equal(V.describe([{midi:60, start:0, dur:4}], [{midi:60, start:0, dur:2}, {midi:62, start:2, dur:2}]), '음 1개 → 2개');
  assert.equal(V.describe([{midi:60, start:0, dur:4}], []), '음을 모두 뺐어요');
});
