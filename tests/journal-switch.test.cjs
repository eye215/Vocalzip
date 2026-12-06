// T2-03: the 일지·컨디션 쓰기 switch in account-config.js — on unless a deploy sets it to false before the file runs.
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'account-config.js'), 'utf8');
const run = (window = {}) => { vm.runInNewContext(src, {window}); return window; };

test('default: journal and condition writes are on', () => {
  assert.equal(run().VZIP_JOURNAL_WRITES_ENABLED, true);
});
test('a value set before the file runs is kept (false = writes stop)', () => {
  assert.equal(run({VZIP_JOURNAL_WRITES_ENABLED:false}).VZIP_JOURNAL_WRITES_ENABLED, false);
});
test('the screens read the switch as "on unless false" and every write goes through one guard', () => {
  const screen = fs.readFileSync(path.join(__dirname, '..', 'app', 'journal.js'), 'utf8');
  assert.match(screen, /const writesOn = \(\) => window\.VZIP_JOURNAL_WRITES_ENABLED !== false;/);
  // Every VZ.change in the diary screens is inside write(), which checks the switch first.
  assert.equal((screen.match(/VZ\.change\(/g) || []).length, 1);
  assert.match(screen, /if \(journal && !writesOn\(\)\) \{ VZ\.toast\(OFF, 'error'\); return undefined; \}/);
});
