// 저장 예산 (T1-07, FR-X-11, 00 §6): which notes #/storage shows. Fake data only; sizes are characters × 2.
const test = require('node:test'), assert = require('node:assert/strict');
const {budget, LIMITS, PLANNER} = require('../app/storage-budget-model.js');
const MB = 1024 * 1024;
const filler = bytes => 'x'.repeat(Math.round(bytes / 2));

test('a small device is inside the budget: no notes, the five planner collections at 0', () => {
  const b = budget({storageBytes:0.8 * MB, payload:JSON.stringify({songs:[{id:'s1', title:'On My Own'}], practices:[], lessons:[]})});
  assert.deepEqual(b.notes, []);
  assert.equal(b.payloadLevel, 'ok');
  assert.deepEqual(b.planner.map(p => [p.key, p.bytes]), PLANNER.map(([k]) => [k, 0]));
  assert.equal(b.plannerBytes, 0);
});

test('localStorage over 2.5MB warns; at 2.5MB exactly it does not', () => {
  assert.deepEqual(budget({storageBytes:LIMITS.storage}).notes, []);
  assert.deepEqual(budget({storageBytes:LIMITS.storage + 2}).notes, [{level:'warn', kind:'storage'}]);
  assert.equal(budget({storageBytes:4.7 * MB}).storageOver, true);
});

test('the app record: 1.5MB is a warning, 2MB is "검토"', () => {
  const at = bytes => budget({payload:JSON.stringify({songs:[], practices:[{id:'p', memo:filler(bytes - 40)}], lessons:[{id:'l', memo:filler(bytes * 0.0)}]})});
  assert.equal(at(1.4 * MB).payloadLevel, 'ok');
  assert.equal(at(1.6 * MB).payloadLevel, 'warn');
  assert.equal(at(2.1 * MB).payloadLevel, 'review');
  assert.ok(at(2.1 * MB).notes.some(n => n.kind === 'payload' && n.level === 'review'));
});

test('one collection over 30% of the record is marked for review; 30% or less is not', () => {
  const big = {songs:[{id:'s', lyrics:filler(700000)}], practices:[{id:'p', memo:filler(200000)}], lessons:[{id:'l', memo:filler(100000)}]};
  const b = budget({payload:big});
  assert.deepEqual(b.heavy.map(c => c.key), ['songs']);
  assert.ok(b.notes.some(n => n.kind === 'collection' && n.key === 'songs' && n.share > 0.3));
  const even = budget({payload:{a:[filler(200000)], b:[filler(200000)], c:[filler(200000)], d:[filler(200000)]}});
  assert.deepEqual(even.heavy, []);
  // A small record: one list is always a large share; not a reason to review.
  assert.deepEqual(budget({payload:{songs:[{id:'s', lyrics:filler(70000)}], practices:[]}}).heavy, []);
});

test('planner collections are measured on their own once they exist (not written in Phase 1)', () => {
  const b = budget({payload:{songs:[], journals:[{id:'journal:2026-11-30', memo:'가짜'}], issues:[]}});
  assert.ok(b.planner.find(p => p.key === 'journals').bytes > 0);
  assert.equal(b.planner.find(p => p.key === 'issues').bytes, 4); // "[]"
  assert.equal(b.planner.find(p => p.key === 'conditions').bytes, 0);
});

test('an unreadable record gives a size and no breakdown, never an error', () => {
  const b = budget({storageBytes:1, payload:'{broken'});
  assert.equal(b.payloadBytes, 14);
  assert.deepEqual(b.collections, []);
});
