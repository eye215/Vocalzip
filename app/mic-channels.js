/* 녹음이 한쪽 귀로만 들리는 문제 (owner, 2026-11-30: "녹음한 게 왼쪽 스피커로만 들려"). With voice processing off,
 * an iPhone's built-in mic can arrive as a 2-channel track with the voice only in channel 0, and MediaRecorder then
 * saves a stereo file whose right side is silent. app/media.js M.capture measures both sides for the first ~300 ms
 * and records one mono channel through Web Audio; this file is the pure choice it makes (tests/mic-channels.test.cjs).
 * Existing files are never changed. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.VzipMicChannels=api;})(typeof self!=='undefined'?self:globalThis,()=>{
'use strict';
/** Below this RMS (≈ −80 dBFS) a side carries nothing: a live mic's own noise is louder. */
const SILENT=1e-4;
/** One side 26 dB (or more) below the other: that side is dead, keep the live one at full level. */
const QUIET_RATIO=.05;
/** left−right 40 dB (or more) below the signal: both sides are the same sound. */
const SAME_RATIO=.01;
const num=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:null;
/** From per-channel RMS {left, right, diff?} (diff = RMS of left−right, optional) → which sound to record:
 * 'mono-ok' (one channel, or two identical ones), 'take-left' / 'take-right' (the other side is near silent),
 * 'average' (both sides carry sound — or neither does yet: averaging never drops a side that may hold the voice). */
function choose(rms={}){
  const l=num(rms.left),r=num(rms.right),d=num(rms.diff);
  if(l===null||r===null)return 'mono-ok';
  const loud=Math.max(l,r);
  if(loud<SILENT)return 'average';
  if(Math.min(l,r)<loud*QUIET_RATIO)return l>=r?'take-left':'take-right';
  if(d!==null&&d<=loud*SAME_RATIO)return 'mono-ok';
  return 'average';
}
/** Whether the measurement heard enough to make the choice final (some sound on at least one side). */
const heard=(rms={})=>Math.max(num(rms.left)||0,num(rms.right)||0)>=SILENT;
/** Gain of [left, right] into the mono mix for a choice. */
const gains=choice=>choice==='take-left'?[1,0]:choice==='take-right'?[0,1]:[.5,.5];
return {choose,heard,gains,SILENT,QUIET_RATIO,SAME_RATIO};
});
