// 베스트 테이크 후보 (app/best-take-model.js): the takes of one song that measured best, with why. Node only; invented data.
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../app/best-take-model.js');
const take = (id, into, wob, phrase, created = 1, extra = {}) => ({id, created, analysis:{v:2, metrics:{voicedSeconds:30, intonation:{meanAbsCents:into}, stability:{wobbleCents:wob}, breath:{medianPhrase:phrase}}}, ...extra});

test('ranked on every measure it has; the best take first with what it does best', () => {
  const out = B.pick([take('a', 20, 10, 3), take('b', 12, 8, 4), take('c', 15, 6, 5), take('d', 30, 20, 2)]);
  assert.deepEqual(out.map(x => x.take.id), ['c', 'b', 'a']);
  assert.deepEqual(out[0].reasons, ['소리가 가장 덜 흔들려요', '프레이즈를 가장 길게 이어요']);
  assert.deepEqual(out[1].reasons, ['가까운 반음에 가장 가까워요']);
  assert.equal(out[0].values, '음정 오차 ±15 cent · 흔들림 ±6 cent · 프레이즈 5초');
});

test('unreliable or unmeasured takes stay out; fewer than two takes give no suggestion; ties go to the newer take', () => {
  const unsure = take('x', 1, 1, 9, 9, {unsure:true});
  assert.deepEqual(B.pick([take('a', 20, 10, 3), unsure, {id:'none', analysis:null}], {reliable:m => !m.unsure}), []);
  const tie = B.pick([take('old', 10, 10, 3, 1), take('new', 10, 10, 3, 5)]);
  assert.deepEqual(tie.map(x => x.take.id), ['new', 'old']);
  // A take without stability or phrase values is ranked on what it has.
  const part = B.pick([{id:'p', created:1, analysis:{metrics:{voicedSeconds:12, intonation:{meanAbsCents:5}}}}, take('q', 9, 4, 4)]);
  assert.equal(part[0].take.id, 'p');
});

// 2026-11-30: 내 만족도, 듣고 고르기, too little voice.
const pair = () => [take('A', 10, 10, 4, 2), take('B', 11, 9, 4, 1), take('C', 20, 20, 2, 3), take('D', 25, 25, 1, 4)];
test('takes with under 10 s of voice (or no voiced value) are left out', () => {
  const short = take('short', 1, 1, 9, 9); short.analysis.metrics.voicedSeconds = 8;
  const none = take('none', 1, 1, 9, 9); delete none.analysis.metrics.voicedSeconds;
  const out = B.pick([short, none, ...pair()]);
  assert.ok(!out.some(x => ['short', 'none'].includes(x.take.id)));
  assert.equal(B.eligible([short, none, ...pair()]).length, 4);
  assert.deepEqual(B.pick([short, take('ok', 10, 10, 3)]), []);   // one usable take: no suggestion
  assert.equal(B.MIN_VOICED, 10);
});
test('measured level: the newer take goes first; a 만족도 of 5 lifts the other one and says so', () => {
  assert.deepEqual(B.pick(pair()).map(x => x.take.id), ['A', 'B', 'C']);
  const rated = pair(); rated[1].rating = 5; rated[0].rating = 2;
  const out = B.pick(rated);
  assert.deepEqual(out.map(x => x.take.id), ['B', 'A', 'C']);
  assert.ok(out[0].reasons.includes('내 만족도 5'));
  assert.ok(!out[1].reasons.some(r => r.startsWith('내 만족도')));   // a low rating is not given as a reason
  assert.equal(out[0].rating, 5);
});
test('듣고 고르기: a won pair is a bonus, a lost one a penalty; 비슷함 and other rows count for neither', () => {
  const v = (firstId, secondId, overall, extra = {}) => ({kind:'listen-verdict', firstId, secondId, overall, ...extra});
  const verdicts = [v('B', 'A', 'first'), v('A', 'B', 'second'), v('A', 'B', 'same'), {kind:'report', firstId:'A', secondId:'B', overall:'first'}];
  const out = B.pick(pair(), {verdicts});
  assert.deepEqual(out.map(x => x.take.id), ['B', 'A', 'C']);
  assert.ok(out[0].reasons.includes('듣고 고르기에서 2번 이겼어요'));
  assert.deepEqual([out[1].wins, out[1].losses], [0, 2]);
  const mixed = B.pick(pair(), {verdicts:[v('B', 'A', 'first'), v('B', 'C', 'second')]});
  assert.ok(mixed.find(x => x.take.id === 'B').reasons.includes('듣고 고르기에서 1번 이겼어요 (1번 짐)'));
  // Wins help, but cannot carry a take that measured worst on everything past the best one.
  const many = Array.from({length:5}, () => v('D', 'C', 'first'));
  assert.equal(B.pick(pair(), {verdicts:many})[0].take.id, 'A');
});
test('tally counts per take id', () => {
  const t = B.tally([{firstId:'x', secondId:'y', overall:'first'}, {firstId:'x', secondId:'y', overall:'same'}, null, {firstId:'x', secondId:'x', overall:'first'}]);
  assert.deepEqual(t.get('x'), {wins:1, losses:0});
  assert.deepEqual(t.get('y'), {wins:0, losses:1});
});
