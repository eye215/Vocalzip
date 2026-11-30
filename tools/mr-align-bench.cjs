// MR alignment bench (synthetic only): node tools/mr-align-bench.cjs [module=app/mr-cancel.js] [cases per family=8] [--diag]
// Prints success per case family (lag ±5 ms, speed ±0.05 %), false positives, failure reasons and time per take.
const path = require('node:path');
const B = require('../tests/helpers/mr-bench-cases.cjs');
const args = process.argv.slice(2), diag = args.includes('--diag'), rest = args.filter(a => !a.startsWith('--'));
const C = require(path.resolve(rest[0] || path.join(__dirname, '../app/mr-cancel.js')));
const n = Number(rest[1] || 8), only = (args.find(a => a.startsWith('--family=')) || '').slice(9);
const rows = [];
for (const c of [...B.cases(n), ...B.negatives(Math.max(1, Math.round(n / 3)))]) {
  if (only && !c.family.includes(only)) continue;
  const take = B.build(c), s = B.score(C, c, take);
  let extra = '';
  if (diag && !s.right && !s.negative) {
    // Was the true lag among the coarse candidates? Would fine alignment at the truth verify?
    const co = C.coarse(take.x, B.lib().main.x), rank = co.candidates.findIndex(q => Math.abs(q.lag - take.truth.lag) < 2400);
    const f = C.fine(take.x, B.lib().main.x, Math.round(take.truth.lag));
    extra = ' coarseRank=' + rank + '/' + co.candidates.length + ' top=' + (co.score || 0).toFixed(2) + ' fineAtTruth={pts:' + f.points + ',peak:' + (f.phasePeak || 0).toFixed(2) + ',err:' + (f.errorSamples || 0).toFixed(1) + ',ratio:' + f.ratio.toFixed(5) + '}';
  }
  rows.push(s);
  console.error(`${s.family.padEnd(17)} #${s.i} ${s.right ? 'OK  ' : s.falsePositive ? 'FP! ' : s.negative ? 'ok- ' : 'miss'} ${Math.round(s.ms)}ms why=${s.why} ${s.lagError != null ? 'lagErr=' + s.lagError.toFixed(4) : ''} truth=${(s.truth.lag / 8000).toFixed(2)}s@${s.truth.ratio}${extra}`);
}
const fam = {};
for (const r of rows) { const f = fam[r.family] ||= {n:0, right:0, fp:0, ms:0, why:{}}; f.n++; f.right += r.right; f.fp += r.falsePositive; f.ms += r.ms; if (!r.right && !r.negative) f.why[r.why || 'wrong'] = (f.why[r.why || 'wrong'] || 0) + 1; }
console.log('family            success   FP   ms/take  failures');
for (const [k, f] of Object.entries(fam)) console.log(`${k.padEnd(17)} ${k.startsWith('neg') ? '   —    ' : (f.right + '/' + f.n).padEnd(8)} ${String(f.fp).padStart(3)}  ${String(Math.round(f.ms / f.n)).padStart(7)}  ${JSON.stringify(f.why)}`);
