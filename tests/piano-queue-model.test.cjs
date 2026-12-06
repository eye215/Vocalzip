// 피아노 멜로디 이어 듣기 (app/piano-queue-model.js): the songs sung most in the last 14 days, the song on screen first.
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const Q = require('../app/piano-queue-model.js');
const sc = id => ({scores:[{id:'sc-' + id, r2Key:'u/x/sc-' + id + '/original.pdf'}]});

test('ranks by recordings + practices of the last 14 days; songs without a score file are left out', () => {
  const songs = [{id:'a', ...sc('a')}, {id:'b', ...sc('b')}, {id:'c', ...sc('c')}, {id:'d'}, {id:'e', ...sc('e'), deleted:true}];
  const practices = [{songId:'a', date:'2026-11-20'}, {songId:'b', date:'2026-11-19'}, {songId:'b', date:'2026-11-07'}, {songId:'c', date:'2026-11-06'}, {songId:'d', date:'2026-11-20'}, {songId:'e', date:'2026-11-20'}];
  const media = [{songId:'a', date:'2026-11-18'}, {songId:'a', date:'2026-11-17'}, {songId:'b', date:'2026-12-01'}];
  const r = Q.rank({songs, practices, media, today:'2026-11-20'});
  // a: 1 + 2 = 3; b: 2 (07 is day 13, still in); c: day 14 is out; d: no score; e: deleted; a future date is not counted.
  assert.deepEqual(r, [{songId:'a', count:3}, {songId:'b', count:2}]);
});

test('the song on screen comes first even when it was not sung lately; ties keep the song list order', () => {
  const songs = [{id:'a', ...sc('a')}, {id:'b', ...sc('b')}, {id:'c', ...sc('c')}];
  const practices = [{songId:'b', date:'2026-11-20'}, {songId:'a', date:'2026-11-20'}];
  assert.deepEqual(Q.rank({songs, practices, today:'2026-11-20', current:'c'}).map(x => x.songId), ['c', 'a', 'b']);
  assert.deepEqual(Q.rank({songs, practices, today:'2026-11-20', current:'b'}).map(x => x.songId), ['b', 'a']);
  assert.deepEqual(Q.rank({songs, media:[{songId:'c', created:'x'}], today:'2026-11-20', dateOf:() => '2026-11-19'}).map(x => x.songId), ['c']);
  assert.equal(Q.ago('2026-11-01', '2026-11-20'), 19);
});
