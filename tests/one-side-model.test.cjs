// 한쪽 귀로만 들리는 지난 녹음 (app/one-side-model.js): detection and the mono copy's samples. Node only; invented signals.
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../app/one-side-model.js');
const F = require('../flac-encode.js');

const tone = (n, amp = .3, f = 440, rate = 48000) => Float32Array.from({length:n}, (_, i) => amp * Math.sin(2 * Math.PI * f * i / rate));
const silent = n => new Float32Array(n);

test('one-sided: voice on one side, silence (or a faint leak) on the other', () => {
  const v = tone(4800);
  assert.deepEqual([S.verdict([v, silent(4800)]).choice, S.verdict([v, silent(4800)]).side, S.verdict([v, silent(4800)]).oneSided], ['take-left', 'left', true]);
  assert.equal(S.verdict([silent(4800), v]).side, 'right');
  assert.equal(S.verdict([v, tone(4800, .003)]).side, 'left'); // 40 dB down: the other side is dead
});

test('nothing to fix: one channel, two identical sides, two sides with sound, or silence', () => {
  const v = tone(4800);
  assert.deepEqual([S.verdict([v]).oneSided, S.verdict([v]).choice], [false, 'mono-ok']);
  assert.deepEqual([S.verdict([v, Float32Array.from(v)]).oneSided, S.verdict([v, Float32Array.from(v)]).choice], [false, 'mono-ok']);
  assert.deepEqual([S.verdict([v, tone(4800, .2, 330)]).oneSided, S.verdict([v, tone(4800, .2, 330)]).choice], [false, 'average']);
  assert.equal(S.verdict([silent(4800), silent(4800)]).oneSided, false);
  assert.equal(S.verdict([]).oneSided, false);
  assert.equal(S.verdict(null).oneSided, false);
});

test('the copy is the live side at full level, never the average with the silent side', () => {
  const v = tone(1000, .5), copy = S.liveSide([v, silent(1000)], 'left');
  assert.equal(copy.length, 1000);
  assert.deepEqual([...copy], [...v]);
  assert.notEqual(copy, v); // a copy: the decoded buffer can be dropped
  assert.deepEqual([...S.liveSide([silent(1000), v], 'right')], [...v]);
  assert.throws(() => S.liveSide([v], 'right'));
});

test('bit depth: 16 only when every sample is an exact 16-bit value', () => {
  assert.equal(S.bitsFor(Float32Array.from([0, 1 / 32768, -1, 12345 / 32768])), 16);
  assert.equal(S.bitsFor(Float32Array.from([0, 1e-6])), 24);
  assert.equal(S.bitsFor(Float32Array.from([1])), 24); // +1.0 does not fit 16-bit
});

test('mono WAV → FLAC keeps every sample (lossless) at the same rate and level', async () => {
  const rate = 44100, v = tone(rate, .8, 220, rate);
  for (const bits of [16, 24]) {
    const wav = new Blob([S.pcmWav(v, rate, bits)]), info = await F.wavInfo(wav);
    assert.deepEqual([info.channels, info.rate, info.bits, info.frames], [1, rate, bits, rate]);
    const out = await F.encodeWav(wav);
    await F.verify(out.blob, wav, out.info); // throws on any differing sample
    // Full level: the peak in the WAV is the peak of the live side.
    let peak = 0; for await (const chunk of F.pcmChunks(wav, info)) for (const s of chunk) peak = Math.max(peak, Math.abs(s));
    assert.ok(Math.abs(peak / 2 ** (bits - 1) - .8) < .001, 'peak ' + peak);
  }
  // Overshoot beyond ±1 is held at full scale instead of wrapping around.
  const w = new DataView(S.pcmWav(Float32Array.from([1.5, -1.5]), 8000, 16).buffer);
  assert.deepEqual([w.getInt16(44, true), w.getInt16(46, true)], [32767, -32768]);
});

test('the file\'s own sample rate from its header', () => {
  const wavBytes = S.pcmWav(silent(10), 44100, 16);
  assert.equal(S.nativeRate(wavBytes), 44100);
  // MP4 AudioSampleEntry: [size]['mp4a'][6 reserved][2 ref][8 version/vendor][2 ch][2 bits][4][rate 16.16]
  const mp4 = new Uint8Array(64); mp4.set([...'ftypM4A '].map(c => c.charCodeAt(0)), 4);
  const p = 20; mp4.set([...'mp4a'].map(c => c.charCodeAt(0)), p); mp4[p + 21] = 2; mp4[p + 28] = 48000 >> 8; mp4[p + 29] = 48000 & 255;
  assert.equal(S.nativeRate(mp4), 48000);
  assert.equal(S.nativeRate(Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0])), 48000);
  const flac = new Uint8Array(42); flac.set([...'fLaC'].map(c => c.charCodeAt(0))); const r = 32000; flac[18] = r >> 12; flac[19] = (r >> 4) & 255; flac[20] = (r & 15) << 4;
  assert.equal(S.nativeRate(flac), 32000);
  assert.equal(S.nativeRate(new Uint8Array(30)), 0);
  assert.equal(S.nativeRate(null), 0);
});

test('size estimate and the playback object', () => {
  // 3 minutes at 48 kHz, 24-bit: raw 25.9 MB, FLAC about 19 MB.
  assert.equal(Math.round(S.estimateBytes(180) / 1e6), 19);
  assert.equal(Math.round(S.estimateBytes(180, 48000, 16) / 1e6), 11);
  assert.equal(S.estimateBytes(-1), 0);
  const p = S.copyInfo({side:'left', rate:48000, bits:24, frames:100, size:2000});
  assert.deepEqual({...p, at:0}, {v:1, on:true, kind:'both-ears', side:'left', type:'audio/flac', channels:1, rate:48000, bits:24, frames:100, size:2000, at:0});
  assert.equal(S.active(p), true);
  assert.equal(S.active({...p, on:false}), false);
  assert.equal(S.valid({...p, on:false}), true);
  assert.equal(S.active({...p, v:2}), false);
  assert.equal(S.active(null), false);
  assert.equal(S.copyInfo({side:'right', rate:1, bits:16, frames:1, size:1, r2Key:'u/x/m-both/original.flac'}).r2Key, 'u/x/m-both/original.flac');
});

// 2026-12-01: where the browser cannot play FLAC (iPhone Safari), the copy is a WAV: 16-bit PCM for exact 16-bit samples,
// else 32-bit float, which keeps the decoded samples bit for bit.
test('WAV copy: 16-bit PCM for exact 16-bit samples, else 32-bit float with the same bits; read back exactly', () => {
  const rate = 48000, v = tone(4800, .7, 220, rate);
  assert.equal(S.bitsFor(v), 24);
  const f = S.wavCopy(v, rate, 32), back = S.readWav(f);
  assert.deepEqual([back.format, back.channels, back.rate, back.bits, back.samples.length], ['float', 1, rate, 32, v.length]);
  assert.deepEqual(new Uint32Array(back.samples.buffer), new Uint32Array(v.buffer)); // every sample, bit for bit
  assert.equal(f.length, 58 + v.length * 4);
  // Header: WAVE_FORMAT_IEEE_FLOAT (3), fmt of 18 bytes, a fact chunk with the frame count.
  const d = new DataView(f.buffer);
  assert.deepEqual([d.getUint32(16, true), d.getUint16(20, true), d.getUint16(34, true), String.fromCharCode(...f.subarray(38, 42)), d.getUint32(46, true)], [18, 3, 32, 'fact', v.length]);
  // Full level kept (no halving, no clipping of the float values).
  let peak = 0; for (const s of back.samples) peak = Math.max(peak, Math.abs(s));
  assert.ok(Math.abs(peak - .7) < 1e-3);
  const over = S.readWav(S.wavCopy(Float32Array.from([1.25, -1.5]), 8000, 32)).samples;
  assert.deepEqual([...over], [1.25, -1.5]);
  // 16-bit: the integers themselves.
  const ints = Float32Array.from([0, 1 / 32768, -1, 12345 / 32768]);
  assert.equal(S.bitsFor(ints), 16);
  const p = S.readWav(S.wavCopy(ints, 44100, 16));
  assert.deepEqual([p.format, p.bits, ...p.samples], ['pcm', 16, 0, 1, -32768, 12345]);
  assert.throws(() => S.readWav(new Uint8Array(60)));
});

test('size estimate per format, and the format marker in the playback object', () => {
  // 3 minutes at 48 kHz: WAV float 34.6 MB, WAV 16-bit 17.3 MB, FLAC (24-bit) about 19 MB, FLAC 16-bit about 11 MB.
  assert.equal(S.estimateBytes(180, 48000, undefined, S.WAV), 58 + 180 * 48000 * 4);
  assert.equal(S.estimateBytes(180, 48000, 16, S.WAV), 44 + 180 * 48000 * 2);
  assert.equal(Math.round(S.estimateBytes(180, 48000, undefined, S.FLAC) / 1e6), 19);
  assert.equal(S.estimateBytes(0, 48000, undefined, S.WAV), 0);
  const w = S.copyInfo({side:'left', rate:48000, bits:32, frames:10, size:98, type:S.WAV});
  assert.deepEqual([w.type, w.bits, S.active(w)], ['audio/wav', 32, true]);
  assert.equal(S.copyInfo({side:'left', rate:1, bits:16, frames:1, size:1, type:'text/html'}).type, 'audio/flac');
});
