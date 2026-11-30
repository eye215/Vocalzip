// 녹음이 한쪽 귀로만 들리던 문제 (app/mic-channels.js): which channel(s) of a 2-channel mic the recorder keeps. Node only; invented levels.
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../app/mic-channels.js');

test('one live side and one silent side: keep the live side at full level', () => {
  // The iPhone case: voice in channel 0, digital silence in channel 1.
  assert.equal(C.choose({left:.12, right:0}), 'take-left');
  assert.equal(C.choose({left:0, right:.12}), 'take-right');
  // Near silence (a faint leak, 30 dB down) counts as silent; the noise of a quiet room on one side too.
  assert.equal(C.choose({left:.1, right:.003}), 'take-left');
  assert.equal(C.choose({left:.0004, right:0}), 'take-left');
  assert.deepEqual(C.gains('take-left'), [1, 0]);
  assert.deepEqual(C.gains('take-right'), [0, 1]);
});

test('two sides with sound: average them; two identical sides: mono already', () => {
  assert.equal(C.choose({left:.1, right:.08}), 'average');
  assert.equal(C.choose({left:.1, right:.01}), 'average'); // 20 dB apart: both carry sound
  assert.equal(C.choose({left:.1, right:.1, diff:.04}), 'average'); // same level, different sound
  assert.equal(C.choose({left:.1, right:.1, diff:0}), 'mono-ok');
  assert.equal(C.choose({left:.1, right:.1005, diff:.0005}), 'mono-ok');
  assert.deepEqual(C.gains('average'), [.5, .5]);
  assert.deepEqual(C.gains('mono-ok'), [.5, .5]); // ½ L + ½ R of two equal sides is that same sound
});

test('one channel, nothing heard yet or bad input: never drop a side', () => {
  assert.equal(C.choose({left:.1}), 'mono-ok');
  assert.equal(C.choose({}), 'mono-ok');
  assert.equal(C.choose(), 'mono-ok');
  // Both silent: no way to tell yet, so both sides stay in.
  assert.equal(C.choose({left:0, right:0}), 'average');
  assert.equal(C.choose({left:5e-5, right:0}), 'average');
  assert.equal(C.heard({left:5e-5, right:0}), false);
  assert.equal(C.heard({left:0, right:.01}), true);
  assert.equal(C.choose({left:NaN, right:.1}), 'mono-ok');
  assert.equal(C.choose({left:-1, right:.1}), 'mono-ok');
  assert.deepEqual(C.gains('anything else'), [.5, .5]);
});
