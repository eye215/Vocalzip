/* 한쪽 귀로만 들리는 지난 녹음 (owner, 2026-11-30: "예전 녹음도 고쳐 줘"). Takes recorded on iPhone before the mono mix
 * (app/media.js M.capture, app/mic-channels.js) can be 2-channel files with the voice on one side and silence on the other.
 * The original file is never changed: a fixed take gets a second, lossless file (mono, the live side at full level, the
 * same sample rate) that the players use instead: FLAC where this browser plays FLAC, else WAV (2026-12-01: iPhone Safari
 * may say it cannot play FLAC, and WAV plays everywhere). This file is the pure part (tests/one-side-model.test.cjs):
 *   measure(channels)        per-side RMS {left, right, diff} of decoded samples (Float32Array per channel)
 *   verdict(channels)        VzipMicChannels.choose on that → {choice, side, oneSided, channels}
 *   liveSide(channels, side) the live side's samples, untouched (never averaged with the silent side: the level stays)
 *   bitsFor(samples)         16 when every sample is an exact 16-bit value (a 16-bit original), else 24
 *   pcmWav(samples, rate, b) a mono PCM WAV (the input of flac-encode.js, which keeps every integer sample)
 *   wavCopy(samples, rate, b) the WAV copy itself: 16-bit PCM when bitsFor says 16, else 32-bit float (see below)
 *   readWav(bytes)           the samples back out of such a WAV (to prove the copy before it is kept)
 *   nativeRate(bytes)        the file's own sample rate (MP4 / WAV / FLAC / WebM header), 0 when unknown
 *   estimateBytes(seconds, rate, bits, type)  about how big the copy will be (for "약 xx MB 더 써요")
 *   copyInfo / active        the `playback` object kept with the media item (and in vocal_media.metadata)
 * No DOM, storage or network here. */
(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./mic-channels.js'):root.VzipMicChannels);if(typeof module==='object'&&module.exports)module.exports=api;else root.VzipOneSide=api;})(typeof self!=='undefined'?self:globalThis,C=>{
'use strict';
/** Longest take this checks or fixes on a phone: the decoded samples of longer files do not fit in its memory. */
const MAX_SECONDS=12*60;
/** FLAC of decoded speech/singing: about this share of the raw PCM (measured on a voice-like test signal: 0.56 at
 * 16-bit, 0.71 at 24-bit; a little extra so the estimate does not come out low). */
const RATIO={16:.62,24:.75};
const FLAC='audio/flac',WAV='audio/wav';

/** Per-side RMS of decoded channels. diff = RMS of left−right (tells two copies of one sound from two sounds). */
function measure(channels){
  const L=channels?.[0],R=channels?.[1];
  if(!L||!L.length)return {left:0,right:0,diff:0};
  if(!R)return {left:rms(L)};
  const n=Math.min(L.length,R.length);let l=0,r=0,d=0;
  for(let i=0;i<n;i++){const a=L[i],b=R[i];l+=a*a;r+=b*b;d+=(a-b)*(a-b);}
  return {left:Math.sqrt(l/n),right:Math.sqrt(r/n),diff:Math.sqrt(d/n)};
}
const rms=x=>{let s=0;for(let i=0;i<x.length;i++)s+=x[i]*x[i];return Math.sqrt(s/x.length);};
/** Which side holds the sound. One channel, two equal sides or two sides with sound: nothing to fix. */
function verdict(channels){
  const count=Array.isArray(channels)?channels.length:0;
  if(count<2)return {choice:'mono-ok',side:null,oneSided:false,channels:count};
  const m=measure(channels),choice=C.choose(m);
  const side=choice==='take-left'?'left':choice==='take-right'?'right':null;
  return {choice,side,oneSided:!!side,channels:count,rms:{left:round(m.left),right:round(m.right)}};
}
const round=v=>Math.round(v*1e6)/1e6;
/** The live side's samples as they are (a copy, so the decoded buffer can go). */
function liveSide(channels,side){
  const x=channels?.[side==='right'?1:0];
  if(!x)throw Error('no such side');
  return Float32Array.from(x);
}
/** 16 when every sample is an exact 16-bit value (×32768 is a whole number), else 24. */
function bitsFor(samples){
  for(let i=0;i<samples.length;i++){const v=samples[i]*32768;if(v!==Math.round(v)||v>32767||v<-32768)return 24;}
  return 16;
}
/** Mono PCM WAV bytes. Samples beyond ±1 (rare decoder overshoot) are held at full scale. */
function pcmWav(samples,rate,bits=24){
  const n=samples.length,bp=bits/8,size=44+n*bp,out=new Uint8Array(size),v=new DataView(out.buffer);
  const tag=(o,s)=>{for(let i=0;i<4;i++)out[o+i]=s.charCodeAt(i);};
  tag(0,'RIFF');v.setUint32(4,size-8,true);tag(8,'WAVE');tag(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);
  v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*bp,true);v.setUint16(32,bp,true);v.setUint16(34,bits,true);
  tag(36,'data');v.setUint32(40,n*bp,true);
  if(bits===16){for(let i=0,o=44;i<n;i++,o+=2)v.setInt16(o,Math.max(-32768,Math.min(32767,Math.round(samples[i]*32768))),true);}
  else for(let i=0,o=44;i<n;i++,o+=3){const s=Math.max(-8388608,Math.min(8388607,Math.round(samples[i]*8388608)));out[o]=s&255;out[o+1]=(s>>8)&255;out[o+2]=(s>>16)&255;}
  return out;
}
/** The WAV copy. 16-bit PCM when every sample is an exact 16-bit value; otherwise 32-bit IEEE float
 * (WAVE_FORMAT_IEEE_FLOAT, `bits` 32), not 24-bit PCM: 24-bit WAV is a format some Safari versions have refused, while
 * float WAV is what Core Audio itself uses and Safari plays; and float keeps the decoded samples bit for bit (no
 * rounding at all), so the copy is lossless against the decoded sound. It costs a third more than 24-bit would.
 * Float layout as libsndfile writes it: fmt of 18 bytes (cbSize 0) and a `fact` chunk with the frame count. */
function wavCopy(samples,rate,bits){
  if(bits===16)return pcmWav(samples,rate,16);
  const n=samples.length,size=58+n*4,out=new Uint8Array(size),v=new DataView(out.buffer);
  const tag=(o,s)=>{for(let i=0;i<4;i++)out[o+i]=s.charCodeAt(i);};
  tag(0,'RIFF');v.setUint32(4,size-8,true);tag(8,'WAVE');tag(12,'fmt ');v.setUint32(16,18,true);v.setUint16(20,3,true);
  v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*4,true);v.setUint16(32,4,true);v.setUint16(34,32,true);v.setUint16(36,0,true);
  tag(38,'fact');v.setUint32(42,4,true);v.setUint32(46,n,true);tag(50,'data');v.setUint32(54,n*4,true);
  const f=samples instanceof Float32Array?samples:Float32Array.from(samples);
  out.set(new Uint8Array(f.buffer,f.byteOffset,n*4),58); // the float bits as they are (little-endian on every device this runs on)
  return out;
}
/** A mono WAV made by wavCopy / pcmWav, read back: {format:'pcm'|'float', channels, rate, bits, samples} (samples as
 * the integers for PCM, the floats for float). Throws when it is not such a file. */
function readWav(bytes){
  const b=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes),v=new DataView(b.buffer,b.byteOffset,b.byteLength);
  const tag=o=>String.fromCharCode(b[o],b[o+1],b[o+2],b[o+3]);
  if(b.length<44||tag(0)!=='RIFF'||tag(8)!=='WAVE')throw Error('not a WAV');
  let fmt=null,data=null;
  for(let o=12;o+8<=b.length;){const id=tag(o),len=v.getUint32(o+4,true);if(id==='fmt ')fmt=o+8;if(id==='data'){data={at:o+8,len:Math.min(len,b.length-o-8)};break;}o+=8+len+(len&1);}
  if(!fmt||!data)throw Error('not a WAV');
  const code=v.getUint16(fmt,true),channels=v.getUint16(fmt+2,true),rate=v.getUint32(fmt+4,true),bits=v.getUint16(fmt+14,true);
  if(code===3&&bits===32)return {format:'float',channels,rate,bits,samples:new Float32Array(b.slice(data.at,data.at+data.len).buffer)};
  if(code===1&&bits===16){const n=data.len>>1,s=new Int16Array(n);for(let i=0;i<n;i++)s[i]=v.getInt16(data.at+i*2,true);return {format:'pcm',channels,rate,bits,samples:s};}
  throw Error('unsupported WAV');
}
const RATES=[8000,11025,12000,16000,22050,24000,32000,44100,48000,88200,96000];
/** The sample rate the file was saved at, from its header; 0 when it cannot be read (the caller then uses 48 kHz). */
function nativeRate(bytes){
  const b=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes||[]);
  const at=(s,from=0,to=b.length)=>{outer:for(let i=from;i+s.length<=to;i++){for(let k=0;k<s.length;k++)if(b[i+k]!==s.charCodeAt(k))continue outer;return i;}return -1;};
  const u16=o=>(b[o]<<8)|b[o+1],ok=r=>RATES.includes(r)?r:0;
  if(b.length>=28&&at('RIFF',0,4)===0&&at('WAVE',8,12)===8){const f=at('fmt ',12,Math.min(b.length,4096));if(f>0&&f+16<=b.length)return ok(b[f+12]|(b[f+13]<<8)|(b[f+14]<<16)|(b[f+15]*16777216));return 0;}
  if(at('fLaC',0,4)===0&&b.length>=22)return ok((b[18]<<12)|(b[19]<<4)|(b[20]>>4));
  if(b[0]===0x1a&&b[1]===0x45&&b[2]===0xdf&&b[3]===0xa3)return 48000; // WebM (Opus is always 48 kHz)
  // MP4 / M4A: the AudioSampleEntry ('mp4a') carries the rate as 16.16 after 24 bytes of fields.
  for(let p=at('mp4a');p>=0;p=at('mp4a',p+4)){if(p+32<=b.length){const r=ok(u16(p+28));if(r)return r;}}
  return 0;
}
/** About how many bytes the copy of `seconds` of sound will take. FLAC: a share of the raw PCM (24-bit unless told).
 * WAV: exact for the length, as float unless told 16 (a take recorded in the app decodes to float: the usual case). */
const estimateBytes=(seconds,rate=48000,bits,type=FLAC)=>{
  const s=Number(seconds)>0?Number(seconds):0;if(!s)return 0;
  if(type===WAV)return bits===16?44+Math.round(s*rate)*2:58+Math.round(s*rate)*4;
  const b=bits||24;return Math.round(s*rate*(b/8)*(RATIO[b]||RATIO[24]));
};
/** The `playback` object kept with the media item (also in vocal_media.metadata, so other devices find the copy).
 * Older app versions do not know it and play the original as before. */
/** `type` is the copy's format ('audio/flac' or 'audio/wav'); for a WAV copy `bits` 32 means 32-bit float. */
function copyInfo({side,rate,bits,frames,size,r2Key='',type=FLAC}){
  const p={v:1,on:true,kind:'both-ears',side:side==='right'?'right':'left',type:type===WAV?WAV:FLAC,channels:1,rate,bits,frames,size,at:Date.now()};
  if(r2Key)Object.assign(p,{storageProvider:'r2',r2Key});
  return p;
}
const valid=p=>!!p&&typeof p==='object'&&p.v===1&&p.kind==='both-ears'&&Number(p.size)>0;
/** The copy is the one to play. */
const active=p=>valid(p)&&p.on===true;
return {MAX_SECONDS,FLAC,WAV,measure,verdict,liveSide,bitsFor,pcmWav,wavCopy,readWav,nativeRate,estimateBytes,copyInfo,valid,active};
});
