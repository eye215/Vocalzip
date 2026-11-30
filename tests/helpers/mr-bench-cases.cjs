// The MR-alignment bench: case families of synthetic phone takes (tests/helpers/mr-bench-synth.cjs) and a runner that
// scores a mr-cancel implementation on them. Success: ok, lag within ±5 ms, speed within 0.05 %. A false positive is
// any accepted removal on a pair that does not match, or an accepted removal at a wrong lag.
const S = require('./mr-bench-synth.cjs');
const SR = S.SR, TOL_LAG = 0.005 * SR, TOL_SPEED = 0.0005;
let songs = null;
const lib = () => songs || (songs = {main:S.song('main'), other:S.song('other'), key2:S.song('key2'), unrelated:S.song('unrelated')});
const SPEEDS = [0.997, 0.9985, 1, 1.001, 1.003, 0.998, 1.002];
const pick = (r, list) => list[Math.floor(r() * list.length)];
const span = (r, a, b) => a + r() * (b - a);
/** Case descriptors; make() builds the take. n per family. */
function cases(n = 8) {
  const main = () => lib().main, out = [];
  const secs = () => main().sections, total = () => main().seconds - 1;
  const family = (name, make) => { const r = S.rng(name.length * 977 + 13); for (let i = 0; i < n; i++) { const seed = 100 + i * 17 + name.length; out.push({family:name, i, ...make(r, seed)}); } };
  family('typical', (r, seed) => { const length = span(r, 25, 40); return {opts:{offset:span(r, 5, total() - length - 2), length, speed:pick(r, SPEEDS), voiceDb:span(r, 6, 12), seed}}; });
  family('loud-voice', (r, seed) => { const length = span(r, 25, 40); return {opts:{offset:span(r, 5, total() - length - 2), length, speed:pick(r, SPEEDS), voiceDb:span(r, 14, 20), seed}}; });
  family('pre-roll', (r, seed) => { const pre = span(r, 2, 12); return {opts:{offset:-pre, length:span(r, 30, 40), speed:pick(r, SPEEDS), voiceDb:span(r, 8, 14), seed, chatter:r() < .5 ? pre * 0.8 : 0}}; });
  family('short', (r, seed) => { const length = span(r, 15, 20); return {opts:{offset:span(r, 5, total() - length - 2), length, speed:pick(r, SPEEDS), voiceDb:span(r, 8, 14), seed}}; });
  family('quiet-mr', (r, seed) => { const length = span(r, 25, 35); return {opts:{offset:span(r, 5, total() - length - 2), length, speed:pick(r, SPEEDS), voiceDb:25, seed}}; });
  family('sustained-sparse', (r, seed) => {
    const sparse = secs().filter(s => s.name === 'intro' || s.name === 'bridge' || s.name === 'outro'), s = pick(r, sparse);
    const length = span(r, 18, 28), offset = Math.max(0.5, Math.min(total() - length - 1, s.start + span(r, -2, 4)));
    return {opts:{offset, length, speed:pick(r, SPEEDS), voiceDb:span(r, 10, 14), seed, sustained:true}};
  });
  family('chorus-repeat', (r, seed) => {
    const ch = secs().filter(s => s.name === 'chorus' && s.variation > 0), s = pick(r, ch);
    return {opts:{offset:s.start + 2 * Math.floor(span(r, 2, 6)) + span(r, 0, 1.5), length:span(r, 15, 25), speed:pick(r, SPEEDS), voiceDb:span(r, 8, 12), seed}};
  });
  return out;
}
/** Pairs that must never be accepted: the take against another version of the song, another key, another song; and a
 * voice alone / noise alone against the right MR. */
function negatives(n = 3) {
  const out = [], r = S.rng(4242);
  for (let i = 0; i < n; i++) {
    const length = span(r, 20, 35), offset = span(r, 5, lib().main.seconds - length - 3), seed = 700 + i * 3;
    for (const mr of ['other', 'key2', 'unrelated']) out.push({family:'neg-' + mr, i, mr, opts:{offset, length, speed:pick(r, SPEEDS), voiceDb:span(r, 6, 14), seed}});
    out.push({family:'neg-voice-only', i, mr:'main', opts:{offset, length, voiceDb:10, seed, withMr:false}});
  }
  out.push({family:'neg-noise', i:0, mr:'main', opts:{offset:20, length:25, seed:9, withMr:false, voiceOn:false, noiseDb:0}});
  return out;
}
/** The take is always made from the song's own MR; negatives are then compared with another file. */
function build(c) { return S.take(lib().main.x, c.opts); }
/** Whether the MR under two alignments is the same signal over the take (within -30 dB). */
function sameMr(mr, n, a, b) {
  let d = 0, e = 0;
  for (let i = 0; i < n; i += 2) {
    const at = (line, k = line.lag + i * line.ratio) => { const j = Math.floor(k), f = k - j; return j >= 0 && j + 1 < mr.length ? mr[j] * (1 - f) + mr[j + 1] * f : 0; };
    const x = at(a), y = at(b); d += (x - y) ** 2; e += x * x;
  }
  return e > 0 && d / e < 1e-3;
}
/** Score one case with an implementation C ({cancel}). */
function score(C, c, take = build(c)) {
  // CPU time of this process (wall time is unreliable on a shared machine).
  const t0 = process.cpuUsage(), out = C.cancel(take.x, lib()[c.mr || 'main'].x), u = process.cpuUsage(t0), ms = (u.user + u.system) / 1000;
  const negative = !!c.mr && c.mr !== 'main' || c.opts.withMr === false;
  const lag = out.ok ? out.report.offsetSeconds * SR : null, speed = out.ok ? out.report.speed : null;
  let right = out.ok && !negative && Math.abs(lag - take.truth.lag) <= TOL_LAG && Math.abs(speed - take.truth.ratio) <= TOL_SPEED, equivalent = false;
  // A repeated, sample-identical passage of the MR is an equally right place to subtract from.
  if (out.ok && !negative && !right) equivalent = right = sameMr(lib().main.x, take.x.length, take.truth, {lag, ratio:speed});
  const falsePositive = out.ok && (negative || !right);
  return {family:c.family, i:c.i, ok:out.ok, right, equivalent, falsePositive, negative, ms, why:out.why || out.reason || '', report:out.report || null,
    truth:take.truth, lagError:out.ok ? (lag - take.truth.lag) / SR : null};
}
module.exports = {cases, negatives, build, score, lib, TOL_LAG, TOL_SPEED};
