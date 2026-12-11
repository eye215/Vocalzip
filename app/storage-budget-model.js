/* VOCAL.zip — 저장 예산 (Phase 1 T1-07, FR-X-11, 00 §6). Pure: reads sizes, decides which notes #/storage shows.
 * Sizes are characters × 2, as VZ.storageReport counts localStorage (app/core.js). Nothing is deleted or changed.
 *   localStorage in all   > 2.5MB          → warn (it fails to save near about 5MB on iPhone/iPad Safari)
 *   the app record        ≥ 1.5MB → warn,  ≥ 2MB → review (moving to row tables is a separate, approved PR)
 *   one collection        > 30% of the app record → review (once the record is 512KB or more: in a small record one
 *                         list is always a large share, and the rule is about the cost of a large record)
 *   planner collections   journals · conditions · discoveries · skillRatings · issues, shown on their own (0 until written) */
(function (root, factory) { const api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else root.VzipStorageBudget = api; })(typeof window === 'object' ? window : globalThis, function () {
'use strict';
const MB = 1024 * 1024;
const LIMITS = {storage:2.5 * MB, payloadWarn:1.5 * MB, payloadReview:2 * MB, share:0.3, shareFrom:0.5 * MB};
const PLANNER = [['journals', '일지'], ['conditions', '컨디션'], ['discoveries', '발성 감각'], ['skillRatings', '자기평가'], ['issues', '디렉션 기록']];
const size = text => (typeof text === 'string' ? text.length : 0) * 2;
/** storageBytes: localStorage in all (VZ.storageReport().bytes). payload: the app record as stored (its text) or as an object. */
function budget({storageBytes = 0, payload = null} = {}) {
  let data = null, text = '';
  if (typeof payload === 'string') { text = payload; try { data = JSON.parse(payload); } catch { data = null; } }
  else if (payload && typeof payload === 'object') { data = payload; text = JSON.stringify(payload) || ''; }
  const payloadBytes = size(text);
  const parts = data && typeof data === 'object' ? Object.keys(data).map(key => ({key, bytes:size(JSON.stringify(data[key]) || '')})) : [];
  const collections = parts.map(p => ({...p, share:payloadBytes ? p.bytes / payloadBytes : 0})).sort((a, b) => b.bytes - a.bytes);
  const heavy = payloadBytes >= LIMITS.shareFrom ? collections.filter(c => c.share > LIMITS.share) : [];
  const planner = PLANNER.map(([key, label]) => ({key, label, bytes:data && data[key] !== undefined ? size(JSON.stringify(data[key]) || '') : 0}));
  const payloadLevel = payloadBytes >= LIMITS.payloadReview ? 'review' : payloadBytes >= LIMITS.payloadWarn ? 'warn' : 'ok';
  const notes = [];
  if (storageBytes > LIMITS.storage) notes.push({level:'warn', kind:'storage'});
  if (payloadLevel !== 'ok') notes.push({level:payloadLevel, kind:'payload'});
  for (const c of heavy) notes.push({level:'review', kind:'collection', key:c.key, share:c.share});
  return {storageBytes, payloadBytes, payloadLevel, storageOver:storageBytes > LIMITS.storage, collections, heavy, planner, plannerBytes:planner.reduce((n, p) => n + p.bytes, 0), notes};
}
return {budget, LIMITS, PLANNER};
});
