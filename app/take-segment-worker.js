/* 레슨 녹음에서 디렉션마다 그 구간 찾기: the heavy part (the recording's chroma + the search, app/take-segment-model.js) off
 * the screen's thread, so the sheet keeps answering while a 30-minute lesson recording is heard. Nothing leaves the device.
 * In:  {samples: Float32Array (transferred), sampleRate, items: [{id, variants:[{notes, length, core}], ords?, score?}],
 *       scores: [{acc, all, mel, runThrough, mr?: {samples, sampleRate}}] (each song's score timelines, for the whole-song
 *       alignment, and its synced MR decoded: items then carry mr, where their measures are in it — heard first)}
 * Out: {progress: 0–1} now and then, then {result} or {error}. */
'use strict';
importScripts('score-autosync-model.js?v=peaks1-20261209', 'take-segment-model.js?v=mr1-20261209');
self.onmessage = e => {
  const {samples, sampleRate, items, scores} = e.data || {};
  let last = -1;
  try {
    const result = self.VzipTakeSegmentModel.run(samples, sampleRate, items || [], {scores:scores || [], onProgress:p => { const v = Math.round(p * 100); if (v !== last) { last = v; self.postMessage({progress:p}); } }});
    self.postMessage({result});
  } catch (err) { self.postMessage({error:String(err?.message || err || 'error')}); }
};
