// T1-12 (owner decision 2026-11-30): one time zone for "today", week / month bounds and the day shown for a
// timestamp-only record — settings.timeZone, else the device's. Stored dates never change. app/local-day.js.
const test = require('node:test'), assert = require('node:assert/strict');
const L = require('../app/local-day.js');

test('dayOf follows the zone; the default is the device zone', () => {
  const t = Date.parse('2026-11-29T15:30:00Z'); // Mon 00:30 in Seoul, Sun 07:30 in Los Angeles
  assert.equal(L.dayOf(t, 'Asia/Seoul'), '2026-11-30');
  assert.equal(L.dayOf(t, 'America/Los_Angeles'), '2026-11-29');
  assert.equal(L.dayOf(0), ''); assert.equal(L.dayOf(''), ''); assert.equal(L.dayOf(null), ''); assert.equal(L.dayOf('x'), '');
  assert.equal(L.zone(), L.deviceZone());
  assert.equal(L.dayOf(t), L.dayOf(t, L.deviceZone()));
});

test('the setting wins over the device; an unknown name is ignored; a fixed zone wins over both', () => {
  let setting = 'America/Los_Angeles';
  L.useSettings(() => setting);
  try {
    assert.equal(L.zone(), 'America/Los_Angeles');
    assert.equal(L.today(Date.parse('2026-11-29T15:30:00Z')), '2026-11-29');
    setting = 'Mars/Olympus'; assert.equal(L.zone(), L.deviceZone());
    setting = undefined; assert.equal(L.zone(), L.deviceZone());
    setting = 'Asia/Seoul'; L.setZone('UTC'); assert.equal(L.zone(), 'UTC');
    L.setZone(null); assert.equal(L.zone(), 'Asia/Seoul');
    assert.equal(L.today(Date.parse('2026-11-29T15:30:00Z')), '2026-11-30');
  } finally { L.useSettings(null); L.setZone(null); }
  assert.equal(L.valid('Asia/Seoul'), true); assert.equal(L.valid(''), false); assert.equal(L.valid(42), false);
});
