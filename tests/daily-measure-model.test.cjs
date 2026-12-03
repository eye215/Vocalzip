// 기본기 단계 · 호흡 / 리듬 / 비브라토 (app/daily-measure-model.js → app/levels-model.js): what the three measuring
// exercises of 오늘의 연습 read from the mic, checked on made-up signals (generated arrays: no audio, no person), and the
// steps those numbers give in the levels table — 2 different days, 기준 맞추는 중 until measured 3 times, steps never taken away.
const test = require('node:test'), assert = require('node:assert/strict');
const M = require('../app/daily-measure-model.js'), L = require('../app/levels-model.js'), D = require('../app/daily-set-model.js'), VP = require('../app/voice-path-model.js');
const day = n => L.shift('2026-11-01', n - 1);
const FRAME = .005;
/** A small fixed-seed noise (the tests give the same numbers every time). */
const noise = seed => { let x = (seed * 2654435761) >>> 0 || 1; const next = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; for (let i = 0; i < 8; i++) next(); return next; };
/** Level frames every 5 ms for `seconds`: level(t) gives the RMS. */
const frames = (seconds, level) => { const out = []; for (let i = 1; i <= Math.round(seconds / FRAME); i++) { const t = i * FRAME; out.push({t, rms:level(t), d:FRAME}); } return out; };
/** A finished set on a date with one measuring item. */
const setRow = (date, measures, exercise = 'breath-hiss') => ({id:'practice-set:' + date, date, minutes:3, manualMinutes:3, practiceTimeSource:'practice-set', practiceSetId:date, created:Date.parse(date + 'T10:00:00Z'),
  dailySet:{v:1, minutes:3, items:[{id:'ex-' + exercise, kind:'exercise', exercise, state:'done', seconds:150, minutes:2.5, mic:true, measures}]}});
const db = practices => ({practices, practicePlans:[], scoreAnnotations:[], songs:[], deleted:{}});
/** The highest step a measure meets on its own (three days of it, read as the draft table does while calibrating). */
const stepOf = (area, measure) => L.skill(db([1, 2, 3].map(n => setRow(day(n), [measure]))), area, {today:day(3)}).estimate;

/* ---------- 호흡 · “스~” 길게 ---------- */
const quiet = .0008, hissLevel = .03;
test('“스~” 길게: one hiss is timed from the floor of the first half second; a dip of 0.1 s is still one hiss, a gap over 0.25 s ends it', () => {
  const r = noise(7), jitter = () => 1 + (r() - .5) * .2;
  // Quiet for 2 s (the floor), then a 22-second hiss with a 100 ms dip at 10 s.
  const dip = frames(30, t => t > 2 && t <= 24 && !(t > 10 && t <= 10.1) ? hissLevel * jitter() : quiet * jitter());
  const one = M.hissMeasure(dip, {t0:0});
  assert.ok(Math.abs(one.seconds - 22) <= .05, JSON.stringify(one));
  assert.ok(one.floor < -55 && one.floor > -68, String(one.floor));
  // The same with a 0.4 s gap: two hisses (about 8 and 13.6 s); the longest counts.
  const gap = M.hissMeasure(frames(30, t => t > 2 && t <= 24 && !(t > 10 && t <= 10.4) ? hissLevel : quiet), {t0:0});
  assert.ok(Math.abs(gap.seconds - 13.6) <= .05, JSON.stringify(gap));
  // A short noise (0.15 s) is not a hiss; nothing at all is 0.
  assert.equal(M.hissMeasure(frames(5, t => t > 2 && t <= 2.15 ? hissLevel : quiet), {t0:0}).seconds, 0);
  assert.deepEqual(M.hissMeasure(frames(5, () => quiet), {t0:0}), {seconds:0, even:null, floor:M.hissMeasure(frames(5, () => quiet), {t0:0}).floor});
  // A noisy room: the floor is the room, so the hiss has to stand above it (2.5×), not above silence.
  assert.equal(M.hissMeasure(frames(20, t => t > 2 && t <= 15 ? .009 : .006), {t0:0}).seconds, 0);
  assert.ok(Math.abs(M.hissMeasure(frames(20, t => t > 2 && t <= 15 ? .03 : .006), {t0:0}).seconds - 13) <= .05);
  // Frames missing for a while (the page was slow) are not quiet: the hiss goes on.
  const holes = frames(20, t => t > 1 && t <= 16 ? hissLevel : quiet).filter(f => !(f.t > 8 && f.t < 8.4));
  assert.ok(Math.abs(M.hissMeasure(holes, {t0:0}).seconds - 15) <= .05);
  // Live: the tracker says how long the hiss is going, and when it ended.
  const tr = M.hissStart(0), live = frames(14, t => t > 1 && t <= 12 ? hissLevel : quiet);
  M.hissFeed(tr, live.filter(f => f.t <= 6));
  assert.ok(M.hissNow(tr).hissing && Math.abs(M.hissNow(tr).seconds - 5) < .02 && !M.hissNow(tr).ended);
  M.hissFeed(tr, live.filter(f => f.t > 6));
  assert.equal(M.hissNow(tr).ended, true);
});

test('“스~” 길게: `even` is how much the loudness moves over the middle (dB), never how loud it is', () => {
  const steady = M.hissMeasure(frames(40, t => t > 1 && t <= 36 ? hissLevel * (1 + .05 * Math.sin(t * 9)) : quiet), {t0:0});
  const louder = M.hissMeasure(frames(40, t => t > 1 && t <= 36 ? hissLevel * 4 * (1 + .05 * Math.sin(t * 9)) : quiet), {t0:0});
  const swell = M.hissMeasure(frames(40, t => t > 1 && t <= 36 ? hissLevel * (1 + .7 * Math.sin(t * .8)) : quiet), {t0:0});
  assert.ok(steady.even < 1, JSON.stringify(steady));
  assert.equal(louder.even, steady.even);               // four times louder: exactly as even, not better
  assert.ok(swell.even > 3, JSON.stringify(swell));
  assert.equal(M.hissMeasure(frames(8, t => t > 1 && t <= 5 ? hissLevel : quiet), {t0:0}).even, null); // too short to say
  // Tries → one measure: the longest try, and the evenness of the longest try that has one.
  assert.deepEqual(M.breathMeasure([{seconds:31.2, even:2.4}, {seconds:18, even:1.1}]), {area:'breath', kind:'hiss', value:31.2, unit:'초', even:2.4, evenSeconds:31.2, tries:2});
  assert.deepEqual(M.breathMeasure([{seconds:0, even:null}, {seconds:12.34, even:null}]), {area:'breath', kind:'hiss', value:12.3, unit:'초', tries:2});
  assert.equal(M.breathMeasure([{seconds:0, even:null}]), null);  // nothing heard: no measure (the area is not started by silence)
  assert.equal(L.cleanMeasure(M.breathMeasure([{seconds:12, even:1}])).value, 12);
});

test('“스~” 길게 on the stopwatch: the time is always the stopwatch\'s; the mic only adds `even` (the same reader) when it heard enough', () => {
  /** A tracker fed as the doing screen feeds it: the quiet first half second, then only the frames inside the stopwatch time. */
  const heard = (seconds, level, {cue = 4} = {}) => {
    const all = frames(cue + seconds + 2, level), tr = M.hissStart(0);
    M.hissFeed(tr, all.filter(f => f.t < M.HISS.calibrate));
    M.hissFeed(tr, all.filter(f => f.t > cue && f.t <= cue + seconds));
    return tr;
  };
  const steady = t => hissLevel * (1 + .05 * Math.sin(t * 9)), swell = t => hissLevel * (1 + .7 * Math.sin(t * .8));
  // A steady hiss heard through the whole 34-second try (it began 0.3 s after the cue): the time is the stopwatch's 34 s,
  // `even` is exactly what the old reader gives for that hiss.
  const a = M.hissTimed(34, heard(34, t => t > 4.3 ? steady(t) : quiet));
  const old = M.hissMeasure(frames(40, t => t > 4.3 && t <= 38 ? steady(t) : quiet), {t0:0});
  assert.deepEqual(a, {seconds:34, even:old.even, heard:old.seconds});
  assert.ok(a.even < 1, JSON.stringify(a));
  // An uneven one: measured, and over 3 dB (steps 4 · 5 need 3 or less).
  assert.ok(M.hissTimed(34, heard(34, t => t > 4.3 ? swell(t) : quiet)).even > 3);
  // The hiss the mic heard after the press does not count, nor what it heard before the cue (breathing in).
  const early = M.hissTimed(20, heard(20, t => t > 1 && t <= 30 ? steady(t) : quiet));
  assert.ok(Math.abs(early.heard - 20) <= .05 && early.even != null, JSON.stringify(early));
  // A silent mic: the time counts, no `even`.
  assert.deepEqual(M.hissTimed(31.25, heard(31.25, () => quiet)), {seconds:31.3, even:null, heard:0});
  // Heard for less than half the stopwatch time (12 of 30 s): no `even`, the time still counts.
  const part = M.hissTimed(30, heard(30, t => t > 4 && t <= 16 ? steady(t) : quiet));
  assert.equal(part.seconds, 30); assert.equal(part.even, null); assert.ok(Math.abs(part.heard - 12) <= .05);
  // Just over half (16 of 30 s): measured.
  assert.ok(M.hissTimed(30, heard(30, t => t > 4 && t <= 20 ? steady(t) : quiet)).even != null);
  // Under the old minimum for `even` (6 s): heard all through, still no `even`.
  assert.equal(M.hissTimed(5, heard(5, t => t > 4 ? steady(t) : quiet)).even, null);
  // No mic: the stopwatch alone; 0 for nothing; never over the cap.
  assert.deepEqual(M.hissTimed(12.34, null), {seconds:12.3, even:null, heard:null});
  assert.deepEqual(M.hissTimed(0, null), {seconds:0, even:null, heard:null});
  assert.equal(M.hissTimed(95, null).seconds, M.HISS.cap);
  // The tries → the same measure as ever: `even` only when one was heard.
  assert.deepEqual(M.breathMeasure([a, M.hissTimed(20, null)]), {area:'breath', kind:'hiss', value:34, unit:'초', even:a.even, evenSeconds:34, tries:2});
  assert.deepEqual(M.breathMeasure([M.hissTimed(31.25, heard(31.25, () => quiet)), M.hissTimed(0, null)]), {area:'breath', kind:'hiss', value:31.3, unit:'초', tries:2});
  // Step 4 (30 s and even ≤ 3 dB) can be earned again from a stopwatch try the mic heard evenly; not without `even`.
  assert.equal(stepOf('breath', M.breathMeasure([a])), 4);
  assert.equal(stepOf('breath', M.breathMeasure([M.hissTimed(34, null)])), 3);
});

test('호흡 steps: 8 s → 15 s (easier since 2026-11-30; were 10 · 20) → 30 s → 30 s even → 40 s even', () => {
  const m = (value, even) => ({area:'breath', kind:'hiss', value, unit:'초', ...(even == null ? {} : {even}), tries:2});
  assert.deepEqual([m(7.9), m(8), m(14.9), m(15), m(22), m(31), m(31, 2.5), m(31, 3.5), m(41, 2), m(41)].map(x => stepOf('breath', x)), [0, 1, 1, 2, 2, 3, 4, 3, 5, 3]);
  assert.deepEqual(L.SKILLS.find(a => a.id === 'breath').by, ['breath-hiss']);
  // The same numbers from a measured signal: a 22-second hiss is step 2.
  const hiss = M.breathMeasure([M.hissMeasure(frames(30, t => t > 2 && t <= 24 && !(t > 10 && t <= 10.1) ? hissLevel : quiet), {t0:0})]);
  assert.equal(stepOf('breath', hiss), 2);
});

/* ---------- 리듬 · “타” 따라 하기 ---------- */
/**
 * Level frames of one round: a floor, the person's “타” (a sharp burst at each time in `tas`), and — without earphones —
 * every app sound coming back through the mic `rt` seconds later at `leak` (the count-in and listen clicks loud, the
 * say-it-back clicks soft).
 */
function roundFrames(tl, tas, {rt = null, leak = .02} = {}) {
  const r = noise(3), sounds = rt == null ? [] : [...tl.clicks.map(c => ({t:c.t + rt, a:c.soft ? leak * .35 : leak, d:.03})), ...tl.tas.map(t => ({t:t + rt, a:leak * 1.2, d:.08}))];
  return frames(tl.end + .5, t => {
    let level = .0005 * (1 + r() * .2);
    for (const s of sounds) if (t > s.t && t <= s.t + s.d) level = Math.max(level, s.a);
    for (const a of tas) if (t > a && t <= a + .1) level = Math.max(level, .15 * Math.exp(-(t - a) / .05));
    return level;
  });
}
const jittered = (times, ms, seed = 11) => { const r = noise(seed); return times.map(t => t + (r() * 2 - 1) * ms / 1000); };

test('“타” 따라 하기: a round is a count-in, then listen and say-it-back bars; the plan follows the 리듬 step', () => {
  const tl = M.roundTimeline({level:2, bpm:80});
  assert.equal(tl.beat, .75); assert.equal(tl.bar, 3);
  assert.deepEqual(tl.bars.map(b => b.kind), ['count', 'listen', 'say', 'listen', 'say', 'listen', 'say', 'listen', 'say']);
  assert.equal(tl.countIn.length, 4); assert.equal(tl.clicks.length, 4 + 8 * M.RHYTHM.pairs);
  assert.equal(tl.expect.length, M.PATTERNS[2].reduce((n, p) => n + p.length, 0));
  assert.ok(tl.expect.every(t => tl.bars.some(b => b.kind === 'say' && t >= b.from && t < b.to)));
  assert.ok(Math.abs(tl.end - (M.RHYTHM.lead + 27)) < 1e-9);
  assert.deepEqual(M.rhythmPlan(0), [{level:1, bpm:80}, {level:2, bpm:80}, {level:3, bpm:80}]);
  assert.deepEqual(M.rhythmPlan(3), [{level:2, bpm:104}, {level:3, bpm:80}, {level:3, bpm:104}]);
  assert.equal(L.FAST_BPM, M.RHYTHM.fast);
});

test('“타” 따라 하기 with earphones: the person\'s own middle offset is taken off; ±30 ms jitter passes step 2, a scattered one does not', () => {
  const tl = M.roundTimeline({level:2, bpm:80});
  // On time ±30 ms, heard 0.18 s late (output + input delay nobody knows).
  const ok = M.rhythmRound(roundFrames(tl, jittered(tl.expect, 30).map(t => t + .18)), tl);
  assert.equal(ok.method, 'median'); assert.equal(ok.hit, 100); assert.equal(ok.extra, 0);
  assert.ok(Math.abs(ok.offset - 180) <= 15, JSON.stringify(ok));
  assert.ok(ok.value <= 30, JSON.stringify(ok));
  const [measure] = M.rhythmMeasures([ok]);
  assert.deepEqual(Object.keys(measure).sort(), ['area', 'bpm', 'extra', 'hit', 'kind', 'level', 'method', 'offset', 'unit', 'value']);
  assert.equal(stepOf('rhythm', measure), 2);
  // Every “타” 130 ms early or late in turn: nothing to take off on average, and 130 ms from the beat — no step.
  const loose = M.rhythmRound(roundFrames(tl, tl.expect.map((t, i) => t + (i % 2 ? .13 : -.13))), tl);
  assert.ok(loose.value >= 125 && loose.value <= 135, JSON.stringify(loose)); assert.equal(loose.hit, 100);
  assert.equal(stepOf('rhythm', M.rhythmMeasures([loose])[0]), 0);
  // 100 ms early or late in turn: step 1 (≤ 120 ms) but not step 2 (≤ 90 ms).
  const hundred = M.rhythmRound(roundFrames(tl, tl.expect.map((t, i) => t + (i % 2 ? .1 : -.1))), tl);
  assert.ok(hundred.value > 90 && hundred.value <= 120, JSON.stringify(hundred));
  assert.equal(stepOf('rhythm', M.rhythmMeasures([hundred])[0]), 1);
  // Half the “타” missing: under 70% found, no step at all however close the rest were.
  const half = M.rhythmRound(roundFrames(tl, tl.expect.filter((_, i) => i % 2)), tl);
  assert.ok(half.hit < 70); assert.equal(stepOf('rhythm', M.rhythmMeasures([half])[0]), 0);
  // Silence: nothing to measure.
  const none = M.rhythmRound(roundFrames(tl, []), tl);
  assert.equal(none.value, null); assert.deepEqual(M.rhythmMeasures([none]), []);
});

test('“타” 따라 하기 without earphones: the clicks coming back are measured in the count-in, taken off, and never taken for a “타”', () => {
  const tl = M.roundTimeline({level:1, bpm:80}), rt = .07;
  // Silent person, loud clicks in the mic: the round trip is found and no click becomes a “타”.
  const silent = M.rhythmRound(roundFrames(tl, [], {rt}), tl);
  assert.equal(silent.method, 'echo'); assert.ok(Math.abs(silent.rt - 70) <= 6, JSON.stringify(silent));
  assert.equal(silent.value, null); assert.equal(silent.matched, 0);
  // On the beat (as the person hears it: the click's round trip later) ±20 ms: close, everything found.
  const onBeat = M.rhythmRound(roundFrames(tl, jittered(tl.expect, 20).map(t => t + rt), {rt}), tl);
  assert.equal(onBeat.method, 'echo'); assert.equal(onBeat.hit, 100);
  assert.ok(onBeat.value <= 25, JSON.stringify(onBeat));
  // Always 0.13 s late: with the round trip measured, the lateness is NOT forgiven (it is what “박자와 n ms” says).
  const late = M.rhythmRound(roundFrames(tl, tl.expect.map(t => t + rt + .13), {rt}), tl);
  assert.ok(late.value >= 120 && late.value <= 140, JSON.stringify(late)); assert.ok(late.late >= 120);
  assert.equal(stepOf('rhythm', M.rhythmMeasures([late])[0]), 0);
  // Guard on the clicks: the soft click under each beat is not what is matched (a “타” 50 ms late reads ~50 ms, not 0).
  const fifty = M.rhythmRound(roundFrames(tl, tl.expect.map(t => t + rt + .05), {rt}), tl);
  assert.ok(fifty.value >= 40 && fifty.value <= 60, JSON.stringify(fifty));
  // Echoes that do not agree (a noisy room) are not a round trip: the earphones rule is used instead.
  const r = noise(9), messy = M.roundTimeline({level:1, bpm:80});
  const fr = frames(messy.end, t => messy.countIn.some((c, i) => t > c + .05 + i * .03 && t <= c + .08 + i * .03) ? .02 * (1 + r() * .1) : .0005);
  assert.equal(M.echoOf(fr, messy.countIn, {floorDb:M.floorOf(fr, .5)}), null);
});

test('리듬 steps: quarters ≤ 120 ms → eighths with rests ≤ 90 (both 70% found; easier since 2026-11-30) → triplets and syncopation ≤ 40 → the same at the faster tempo', () => {
  const m = (level, value, bpm = 80, hit = 100) => ({area:'rhythm', kind:'rhythm', value, unit:'ms', level, bpm, hit, extra:0, offset:0, method:'median'});
  assert.deepEqual([m(1, 121), m(1, 120), m(1, 50), m(1, 50, 80, 70), m(1, 50, 80, 69), m(2, 90), m(2, 91), m(2, 60, 80, 75), m(3, 40), m(3, 41), m(2, 55, 104), m(3, 38, 104), m(3, 38, 104, 79), m(3, 38, 104, 69)].map(x => stepOf('rhythm', x)),
    [0, 1, 1, 1, 0, 2, 1, 2, 3, 2, 2, 5, 2, 0]);   // 79% found: 1·2단계 (70%) but not 3단계 (80%)
  // Step 4 needs step 3 first (a step only after the one under it): eighths fast alone stay at 2.
  assert.deepEqual(L.SKILLS.find(a => a.id === 'rhythm').by, ['rhythm-ta']);
});

/* ---------- 비브라토 · 8초 롱톤 ---------- */
/** A pitch track (cents from the note) every 40 ms over 8 s: straight (a little drift and wobble) until `from`, then the shape. */
const track = (shape, {from = 4, rate = 25, gaps = null} = {}) => {
  const r = noise(21), out = [];
  for (let t = 0; t <= 8 + 1e-9; t += 1 / rate) out.push({t:Math.round(t * 1000) / 1000, cents:gaps && gaps(t) ? null : (t < from ? 3 * Math.sin(t * 2.1) + (r() - .5) * 2 : shape(t))});
  return out;
};
const sine = (hz, cents) => t => cents * Math.sin(2 * Math.PI * hz * t);

test('비브라토: a 5.5 Hz ±30 cent modulation after the cue is vibrato — on cue, regular, about 4 seconds', () => {
  const x = M.vibratoRound(track(sine(5.5, 30)));
  assert.deepEqual([x.rate, x.extent, x.regular, x.tail, x.straight, x.cued], [5.5, 30, 1, 1, 1, 1], JSON.stringify(x));
  assert.ok(Math.abs(x.seconds - 4) <= .25, JSON.stringify(x));
  assert.ok(x.regularity >= M.VIBRATO.regularity);
  // The thresholds are those of 소리 길 흔적, read from there.
  assert.equal(M.VIBRATO.source, 'voice-path');
  assert.deepEqual([M.VIBRATO.minHz, M.VIBRATO.maxHz, M.VIBRATO.extent, M.VIBRATO.regularity],
    [VP.THRESHOLDS.VIBRATO_MIN_HZ, VP.THRESHOLDS.VIBRATO_MAX_HZ, VP.THRESHOLDS.VIBRATO_MIN_EXTENT_CENTS, VP.THRESHOLDS.VIBRATO_MIN_REGULARITY]);
  assert.deepEqual(L.SKILLS.find(a => a.id === 'vibrato').steps[0].conds.slice(1), [{field:'rate', min:VP.THRESHOLDS.VIBRATO_MIN_HZ, max:VP.THRESHOLDS.VIBRATO_MAX_HZ}, {field:'extent', min:VP.THRESHOLDS.VIBRATO_MIN_EXTENT_CENTS}]);
  // Uneven sampling (the page ticks irregularly) reads the same.
  const uneven = M.vibratoRound(track(sine(5.5, 30)).filter((_, i) => i % 5 !== 2));
  assert.deepEqual([uneven.rate, uneven.cued, uneven.regular], [5.5, 1, 1]);
});

test('비브라토: what is not vibrato — straight, too slow, too narrow, too fast, irregular, early, silent', () => {
  const straight = M.vibratoRound(track(() => 2 * Math.sin(1.3)));
  assert.deepEqual([straight.seconds, straight.straight, straight.tail, straight.cued], [0, 1, 0, 0]);
  assert.equal(M.vibratoRound(track(sine(3, 40))).seconds, 0);    // a slow wave (3 Hz)
  assert.equal(M.vibratoRound(track(sine(5.5, 10))).seconds, 0);  // ±10 cent: under 15
  assert.equal(M.vibratoRound(track(sine(9.5, 40))).seconds, 0);  // a fast flutter
  // A rate that wanders 4.5 ↔ 7.5 Hz: seen, but not "고르게".
  const wander = M.vibratoRound(track(t => 30 * Math.sin(2 * Math.PI * (6 * t + .55 * Math.sin(2 * Math.PI * .5 * t) * 2))));
  assert.equal(wander.regular, 0, JSON.stringify(wander));
  // Vibrato from the start: there is vibrato, but it did not wait for the cue.
  const early = M.vibratoRound(track(sine(5.5, 30), {from:0}));
  assert.deepEqual([early.straight, early.cued, early.regular, early.tail], [0, 0, 1, 1]);
  assert.equal(early.seconds, 8);
  // Only the last 2 s: it appeared at the end (step 1), not 3 s long.
  const end = M.vibratoRound(track(sine(5.5, 30), {from:6}));
  assert.equal(end.tail, 1); assert.ok(end.seconds < 3);
  // Silence: no windows with a pitch.
  const silent = M.vibratoRound(track(sine(5.5, 30), {gaps:() => true}));
  assert.equal(silent.voiced, 0); assert.equal(M.vibratoMeasure([{midi:60, ...silent}]), null);
});

test('비브라토 steps: appears at the end → 3 s regular → on the cue → at two pitches → on two vowels (from 4단계 the second round is “오~”)', () => {
  const round = (midi, shape, from) => ({midi, ...M.vibratoRound(track(shape, {from}))});
  const endOnly = M.vibratoMeasure([round(60, sine(5.5, 30), 6), round(64, () => 0, 4)]);
  const early = M.vibratoMeasure([round(60, sine(5.5, 30), 0), round(64, sine(5.5, 30), 0)]);
  const oneCued = M.vibratoMeasure([round(60, sine(5.5, 30), 4), round(64, sine(5.5, 8), 4)]);
  const twoCued = M.vibratoMeasure([round(60, sine(5.5, 30), 4), round(64, sine(6, 25), 4)]);
  assert.deepEqual([endOnly, early, oneCued, twoCued].map(m => stepOf('vibrato', m)), [1, 2, 3, 4]);
  assert.deepEqual([oneCued.variants, twoCued.variants, twoCued.of, twoCued.hold], [1, 2, 2, 8]);
  assert.deepEqual(Object.keys(twoCued).sort(), ['area', 'cued', 'extent', 'hold', 'kind', 'of', 'rate', 'regular', 'regularity', 'straight', 'tail', 'unit', 'value', 'variants']);
  const a = L.skill(db([]), 'vibrato', {today:day(1)});
  assert.deepEqual([a.state, a.by, a.steps.map(s => !!s.soon)], ['ready', ['voice-vibrato'], [false, false, false, false, false]]);
  // 5단계: the rounds carry their vowel; a cued, regular vibrato on “아” and on “오” is two vowels.
  const vowels = M.vibratoMeasure([{...round(60, sine(5.5, 30), 4), vowel:'아'}, {...round(64, sine(6, 25), 4), vowel:'오'}]);
  assert.deepEqual([vowels.vowels, vowels.variants, stepOf('vibrato', vowels)], [2, 2, 5]);
  assert.equal(M.vibratoMeasure([{...round(60, sine(5.5, 30), 4), vowel:'아'}, {...round(64, sine(5.5, 8), 4), vowel:'오'}]).vowels, 1);
  // The exercise behind it: two pitches, 8 s, the cue at 4 s.
  assert.deepEqual(D.exercise('voice-vibrato').measure, ['vibrato']);
});

/* ---------- the rules of 단계, with these numbers ---------- */
test('2 different days, 기준 맞추는 중 until measured 3 times, steps never taken away — for the new areas too', () => {
  const hiss = s => M.breathMeasure([{seconds:s, even:null}]);
  // 22 s on the 2nd (twice) and 5th: two different days are needed (RULES.days, 3 until 2026-11-30), the same day twice counts once.
  const rows = [{...setRow(day(2), [hiss(21)]), id:'practice-set:a'}, {...setRow(day(2), [hiss(23)]), id:'practice-set:b'}];
  let data = db(rows);
  const a = L.skill(data, 'breath', {today:day(20)});
  assert.deepEqual([a.state, a.times, a.timesLeft], ['calibrating', 2, 1]);   // measured twice: 기준 맞추는 중 (RULES.calibrationTimes 3)
  assert.deepEqual(L.award(data, {today:day(20)}), []);                       // and only one day
  // The 3rd time, 3 days later: 기준 맞추는 중 is over that day, and the two days give their steps (dated that day).
  data = db([...rows, setRow(day(5), [hiss(24)])]);
  const won = L.award(data, {today:day(16)});
  assert.deepEqual(won.map(x => [x.area, x.step, x.earned, x.days.map(d => d.date)]), [['breath', 1, day(5), [day(2), day(5)]], ['breath', 2, day(5), [day(2), day(5)]]]);
  assert.deepEqual(data.practicePlans.map(p => p.id), ['skill-step:breath:1', 'skill-step:breath:2']);
  // Later days that fall short take nothing away; "요즘도 유지 중" follows the last 14 days.
  for (let n = 16; n <= 40; n++) data.practices.push(setRow(day(n), [hiss(6)]));
  const later = L.skill(data, 'breath', {today:day(40)});
  assert.deepEqual([later.step, later.keeping], [2, false]);
  assert.deepEqual(L.award(data, {today:day(40)}), []);
  assert.equal(L.skill(data, 'breath', {today:day(40)}).recent[0].text, '가장 긴 스 6초');
  // One 리듬 exercise writes a measure per round: that is still one time measured.
  const rounds = [1, 2, 3].map(level => ({value:50, level, bpm:80, hit:95, extra:0, offset:0, method:'echo'}));
  const rhythm = db([setRow(day(1), M.rhythmMeasures(rounds), 'rhythm-ta')]);
  assert.equal(M.rhythmMeasures(rounds).length, 3);
  assert.deepEqual(['state', 'times', 'timesLeft'].map(k => L.skill(rhythm, 'rhythm', {today:day(1)})[k]), ['calibrating', 1, 2]);
});

test('the words of a finished step (next step\'s line and the summary)', () => {
  assert.equal(M.resultWords({mode:'hiss', measures:[M.breathMeasure([{seconds:12.34, even:null}])]}), '가장 긴 스 12.3초');
  assert.equal(M.resultWords({mode:'hiss', timer:true}), '타이머로 했어요');
  assert.equal(M.resultWords({mode:'rhythm', measures:[{area:'rhythm', value:45}, {area:'rhythm', value:58}]}), '박자와 45 · 58 ms');
  assert.equal(M.resultWords({mode:'rhythm'}), '“타”가 잘 안 들렸어요');
  assert.equal(M.resultWords({mode:'vibrato', measures:[{area:'vibrato', value:3.8, rate:5.5}]}), '비브라토 3.8초 · 1초에 5.5번');
  assert.equal(M.resultWords({mode:'vibrato', measures:[{area:'vibrato', value:0}]}), '비브라토가 아직 안 보였어요');
  assert.equal(M.resultWords({mode:'hold'}), '');
  // In the 단계 lists.
  const v = L.skill(db([setRow(day(1), [{area:'vibrato', kind:'vibrato', value:3.8, unit:'초', rate:5.5, extent:28, regular:1, tail:1, cued:1, variants:1}], 'voice-vibrato'),
    setRow(day(2), [{area:'rhythm', kind:'rhythm', value:45, unit:'ms', level:2, bpm:80, hit:95}], 'rhythm-ta')]), 'vibrato', {today:day(2)});
  assert.equal(v.recent[0].text, '비브라토 3.8초 · 1초에 5.5번 · 폭 28 cent · 신호에 맞춤');
  const r = L.skill(db([setRow(day(2), [{area:'rhythm', kind:'rhythm', value:45, unit:'ms', level:2, bpm:80, hit:95}], 'rhythm-ta')]), 'rhythm', {today:day(2)});
  assert.equal(r.recent[0].text, '8분음표·쉼표 80박 · 박자와 45 ms · 95% 맞춤');
});

/* ---------- 스케일 (음정 · 음역) ---------- */
/** A sung round: each note of the plan at `off(i)` semitones from its target (null = silent), arriving `late` s late. */
const sing = (plan, {off = () => 0, late = .12, wobble = 0, stopTopAt = null} = {}) => {
  const out = [], end = plan.at(-1).at + plan.at(-1).dur + .2;
  for (let t = 0; t < end; t += .04) {
    const i = plan.findIndex(n => t >= n.at + late && t < n.at + n.dur + late), n = plan[i];
    const o = n ? off(i) : null, top = n?.top && stopTopAt != null && t - n.at > stopTopAt;
    out.push({t: Math.round(t * 1000) / 1000, midi: n && o != null && !top ? n.midi + o + wobble * Math.sin(t * 31) : null});
  }
  return out;
};
test('스케일: notes read in the middle of their beat, ±50 cent right (an octave apart too); the top note held 2 s steady is comfortable', () => {
  const plan = M.scalePlan('scale5', 57);
  assert.deepEqual(plan.map(n => n.midi), [57, 59, 61, 62, 64, 62, 61, 59, 57]);
  assert.deepEqual(plan.map(n => n.top), [false, false, false, false, true, false, false, false, false]);
  assert.equal(plan[4].dur, M.SCALE.top);
  let r = M.scaleRound(sing(plan), plan);
  assert.deepEqual([r.right, r.n, r.top.ok, r.top.sung], [9, 9, true, 64]);
  // Two notes 70 cent off, one an octave under: 7 of 9 right.
  r = M.scaleRound(sing(plan, {off: i => i === 1 || i === 6 ? .7 : i === 3 ? -12 : 0}), plan);
  assert.equal(r.right, 7);
  // A top note that stops after 1.2 s, or wobbles 40 cent, is not comfortable; sung an octave under it counts as that note.
  assert.equal(M.scaleRound(sing(plan, {stopTopAt: 1.2}), plan).top.ok, false);
  assert.equal(M.scaleRound(sing(plan, {wobble: .5}), plan).top.ok, false);
  assert.equal(M.scaleRound(sing(plan, {off: i => i === 4 ? -12 : 0}), plan).top.sung, 52);
  // Silence: nothing sung.
  assert.equal(M.scaleRound(sing(plan, {off: () => null}), plan).sung, false);
});
test('스케일: keys rise from 3 under the comfortable top, stop at the first top not held above the range; measures for 음정 and 음역', () => {
  const c = {low: 50, high: 67};
  assert.deepEqual(M.scaleKeys('scale5', c), [57, 58, 59, 60, 61, 62, 63, 64, 65, 66]);
  assert.deepEqual(M.scaleKeys('arpeggio', {low: 60, high: 64}), [60], 'a narrow range still gives one key');
  assert.deepEqual([0, 3, 4, 5].map(M.scaleKind), ['scale5', 'scale5', 'arpeggio', 'arpeggio']);
  assert.deepEqual(M.scalePlan('arpeggio', 55).map(n => n.midi), [55, 59, 62, 67, 62, 59, 55]);
  const round = (key, opts) => {const p = M.scalePlan('scale5', key); return {key, ...M.scaleRound(sing(p, opts), p)};};
  const rs = [round(57), round(58), round(59), round(60, {off: i => i === 2 ? .8 : 0}), round(61, {stopTopAt: 1})];
  // Tops 64 65 66 67 held; 68 (over the range) not: stop there. Inside the range one miss goes on, two in a row stop.
  assert.equal(M.scaleGoOn(rs.slice(0, 4), c), true);
  assert.equal(M.scaleGoOn(rs, c), false);
  assert.equal(M.scaleGoOn([round(57, {stopTopAt: 1})], c), true);
  assert.equal(M.scaleGoOn([round(57, {stopTopAt: 1}), round(58, {stopTopAt: 1})], c), false);
  const ms = M.scaleMeasures(rs, 'scale5');
  assert.deepEqual(ms, [{area: 'pitch', kind: 'scale5', value: 98, unit: '%', right: 44, of: 45, rounds: 5},
    {area: 'range', kind: 'comfortable', value: 3, unit: '반음', low: 64, high: 67, seconds: 2, count: 4, from: 'scale'}]);
  assert.deepEqual(M.scaleMeasures([], 'scale5'), []);
  assert.equal(M.scaleMeasures(rs, 'arpeggio')[0].kind, 'arpeggio');
  // In 단계: 98% meets 음정 3·4 (the 5단계 needs the arpeggio); the tops are comfortable notes for 음역.
  assert.equal(stepOf('pitch', ms[0]), 0, 'pitch 1–2 are the held notes of 음 따라 부르기');
  const pitch = L.skill(db([1, 2, 3].map(n => setRow(day(n), [{area: 'pitch', kind: 'hold', value: 5, of: 5, unit: '개', hold: 4, tolerance: 25}, ms[0]], 'ear-scale'))), 'pitch', {today: day(3)});
  assert.equal(pitch.estimate, 4);
  assert.ok(L.cleanMeasure(ms[1]));
  assert.equal(M.resultWords({mode: 'scale', measures: ms}), '스케일 98% 맞춤');
});

/* ---------- 사이렌 (소리 길) ---------- */
const glide = ({from = 50, span = 12, up = 3, down = 3, gapAt = null, gap = .3, flipAt = null, spikeAt = null} = {}) => {
  const out = [];
  for (let t = 0; t <= up + down; t += .04) {
    let m = t <= up ? from + span * t / up : from + span * (1 - (t - up) / down);
    if (flipAt != null && t >= flipAt && t < up) m += 5;
    if (spikeAt != null && Math.abs(t - spikeAt) < .02) m += 12;
    out.push({t: Math.round(t * 1000) / 1000, midi: gapAt != null && t >= gapAt && t < gapAt + gap ? null : m});
  }
  return out;
};
test('사이렌: how far it went, breaks over 0.15 s, flips that stay (a one-reading spike is not one), up and back down', () => {
  let g = M.sirenTry(glide());
  assert.deepEqual([Math.round(g.value), g.breaks, g.flips, g.both], [12, 0, 0, 1]);
  assert.equal(M.sirenTry(glide({gapAt: 1.5})).breaks, 1);
  assert.equal(M.sirenTry(glide({gapAt: 1.5, gap: .08})).breaks, 0, 'a gap of two readings is not a break');
  assert.equal(M.sirenTry(glide({flipAt: 1.6})).flips, 2, 'into the other register and back: two flips');
  assert.equal(M.sirenTry(glide({spikeAt: 1.6})).flips, 0, 'one wrong reading is smoothed away');
  assert.equal(Math.round(M.sirenTry(glide({spikeAt: 1.6})).value), 12);
  g = M.sirenTry(glide({down: 0}));
  assert.equal(g.both, 0, 'only up');
  assert.deepEqual(M.sirenTry([{t: 0, midi: null}, {t: .04, midi: null}]), {value: 0, low: null, high: null, breaks: 0, flips: 0, both: 0, voiced: 0});
  // The best try: no break first, then no flip, then up and down, then the widest.
  const m = M.sirenMeasure([M.sirenTry(glide({span: 18, gapAt: 1})), M.sirenTry(glide({span: 9})), M.sirenTry(glide({span: 14, flipAt: 1.2}))]);
  assert.deepEqual([Math.round(m.value), m.breaks, m.flips, m.both, m.tries, m.kind, m.area], [9, 0, 0, 1, 3, 'siren', 'path']);
  assert.equal(M.sirenMeasure([]), null);
  // In 단계: 9 semitones up and down without a break is 2단계 (5도 up and down); an octave and a half without a flip is 5.
  assert.equal(stepOf('path', m), 2);
  assert.equal(stepOf('path', M.sirenMeasure([M.sirenTry(glide({span: 19}))])), 5);
  assert.equal(stepOf('path', M.sirenMeasure([M.sirenTry(glide({span: 13, flipAt: 1.2}))])), 3);
  assert.match(M.resultWords({mode: 'siren', measures: [m]}), /^사이렌 \d+(\.\d)?반음 · 끊김 없이$/);
});
