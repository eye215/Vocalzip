/* 마디와 MR 자동으로 맞추기: the heavy part (MR features + alignment, app/score-autosync-model.js) off the screen's
 * thread, so the sheet keeps answering while a 5-minute MR is heard. Nothing leaves the device.
 * In:  {samples: Float32Array (transferred), sampleRate, timeline}
 * Out: {progress: 0–1} now and then, then {result} or {error}. */
'use strict';
importScripts('score-autosync-model.js?v=mrauto1-20261207');
self.onmessage = e => {
  const {samples, sampleRate, timeline} = e.data || {};
  let last = -1;
  try {
    const result = self.VzipScoreAutoSync.run(samples, sampleRate, timeline, {onProgress:p => { const v = Math.round(p * 100); if (v !== last) { last = v; self.postMessage({progress:p}); } }});
    self.postMessage({result});
  } catch (err) { self.postMessage({error:String(err?.message || err || 'error')}); }
};
