// Realistic synthetic material for the MR-alignment bench (8 kHz mono, deterministic). No real recordings.
// song(): a several-minute accompaniment (chord pads with changing harmony, bass line, drum machine, a lead pluck),
//   structured intro / verse / pre / chorus ×4 (repeated, with small differences) / bridge / outro, rendered per bar
//   like a DAW (a repeated bar is the same samples).
// voice(): a singer: sustained notes with scoops and vibrato, consonant bursts, breaths, phrase gaps.
// take(): a phone take: a stretch of the song played through a phone speaker (band-pass, soft clipping) in a small
//   room, at a slightly different speed, under a much louder voice, with mic noise and an AAC-like low-pass.
const SR = 8000;
function rng(seed) { let s = (seed >>> 0) || 1; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
const midiHz = m => 440 * 2 ** ((m - 69) / 12);

/* ---------- filters ---------- */
function biquad(x, type, f0, q = 0.7071) {
  const w = 2 * Math.PI * f0 / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q);
  let b0, b1, b2; const a0 = 1 + al, a1 = -2 * c, a2 = 1 - al;
  if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = (1 - c) / 2; } else { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2; }
  const out = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const y = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = x[i]; y2 = y1; y1 = y; out[i] = y; }
  return out;
}
/* small FFT for convolution (independent of the module under test) */
function fft(re, im, inv) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = 2 * Math.PI / len * (inv ? 1 : -1), wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let k = 0; k < len / 2; k++) {
      const a = i + k, b = a + len / 2, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
      re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } }
  }
  if (inv) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}
function convolve(x, h) {
  const B = 8192, size = 16384, hr = new Float64Array(size), hi = new Float64Array(size), out = new Float32Array(x.length);
  // h must be shorter than size - B
  hr.set(h.subarray(0, Math.min(h.length, size - B))); fft(hr, hi, false);
  const xr = new Float64Array(size), xi = new Float64Array(size);
  for (let s = 0; s < x.length; s += B) {
    xr.fill(0); xi.fill(0); xr.set(x.subarray(s, Math.min(x.length, s + B))); fft(xr, xi, false);
    for (let k = 0; k < size; k++) { const r = xr[k] * hr[k] - xi[k] * hi[k], i = xr[k] * hi[k] + xi[k] * hr[k]; xr[k] = r; xi[k] = i; }
    fft(xr, xi, true);
    for (let i = 0; i < size && s + i < x.length; i++) out[s + i] += xr[i];
  }
  return out;
}
/** Small-room impulse response: direct sound, a few early reflections, an exponential noise tail (RT60 seconds). */
function roomIr(rt60 = 0.35, seed = 11) {
  const r = rng(seed), n = Math.round(Math.min(0.9, rt60 * 1.6) * SR), h = new Float32Array(n);
  h[0] = 1;
  for (const [ms, g] of [[3.1, .5], [5.7, .35], [8.9, .28], [13.4, .2], [17.2, .15]]) h[Math.round(ms * SR / 1000)] += g * (r() < .5 ? -1 : 1);
  const decay = 6.91 / (rt60 * SR);
  for (let i = Math.round(0.02 * SR); i < n; i++) h[i] += (r() * 2 - 1) * 0.12 * Math.exp(-decay * i);
  return h;
}
const rms = a => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * a[i]; return Math.sqrt(s / Math.max(1, a.length)); };

/* ---------- the accompaniment ---------- */
const CHORDS = {
  Am:[57, 60, 64], F:[53, 57, 60], C:[48, 52, 55, 60], G:[55, 59, 62], Dm:[50, 53, 57], Em:[52, 55, 59], E:[52, 56, 59], Bb:[46, 50, 53]
};
const SECTIONS = {
  intro:{chords:['Am', 'F', 'C', 'G'], drums:0},
  verse:{chords:['Am', 'F', 'C', 'G', 'Am', 'F', 'C', 'E'], drums:1},
  pre:{chords:['Dm', 'Em', 'F', 'G'], drums:1},
  chorus:{chords:['F', 'G', 'Em', 'Am', 'F', 'G', 'C', 'C'], drums:2, lead:true},
  bridge:{chords:['Dm', 'Am', 'Bb', 'E'], drums:0},
  outro:{chords:['F', 'G', 'Am', 'Am'], drums:0}
};
/** Structure: [section, variation] per block. Variation adds small layers so repeats are not sample-identical. */
const FORM = [['intro', 0], ['verse', 0], ['verse', 0], ['pre', 0], ['chorus', 0], ['verse', 1], ['verse', 1], ['pre', 0], ['chorus', 1],
  ['bridge', 0], ['bridge', 1], ['chorus', 2], ['chorus', 3], ['outro', 0]];

function drumKit(seed, style, pitch = 1) {
  const r = rng(seed), kick = new Float32Array(1200), snare = new Float32Array(1600), hat = new Float32Array(400);
  let ph = 0;
  for (let i = 0; i < kick.length; i++) { const f = ((style ? 70 : 50) + (style ? 90 : 110) * Math.exp(-i / 300)) * pitch; ph += 2 * Math.PI * f / SR; kick[i] = Math.sin(ph) * Math.exp(-i / (style ? 260 : 400)); }
  let lp = 0;
  for (let i = 0; i < snare.length; i++) { const n = r() * 2 - 1; lp = lp * (style ? .2 : .5) + n * (style ? .8 : .5); snare[i] = (lp * .7 + Math.sin(2 * Math.PI * (style ? 240 : 190) * i / SR) * .4) * Math.exp(-i / (style ? 380 : 520)); }
  let prev = 0;
  for (let i = 0; i < hat.length; i++) { const n = r() * 2 - 1; hat[i] = (n - prev) * .5 * Math.exp(-i / (style ? 60 : 110)); prev = n; }
  return {kick, snare, hat};
}
function add(dst, at, src, gain) { for (let i = 0; i < src.length && at + i < dst.length; i++) if (at + i >= 0) dst[at + i] += src[i] * gain; }
/** Renders one bar (2 s at 120 BPM, or 60/bpm*4 s) into dst at position at. */
function renderBar(dst, at, chordName, sec, variation, barInSection, timbre, kit) {
  const beat = Math.round(60 / timbre.bpm * SR), bar = beat * 4, chord = CHORDS[chordName].map(m => m + timbre.key);
  const def = SECTIONS[sec], r = rng(1000 + barInSection * 31 + variation * 7 + timbre.seed * 101 + sec.length * 13);
  // Pad: chord tones with detuned partials, slow attack within the bar.
  // Each arrangement has its own oscillator phases and detune (another version never shares the waveform).
  for (const m of chord) for (const det of [-timbre.detune, timbre.detune]) {
    const f = midiHz(m + det);
    for (let h = 1; h <= timbre.padHarm; h++) {
      const a = timbre.pad * (h % 2 || !timbre.odd ? 1 : 0.3) / h, w = 2 * Math.PI * f * h / SR, p0 = h * timbre.phase + m * 0.37 + det * 11;
      if (f * h > 3800) break;
      for (let i = 0; i < bar; i++) dst[at + i] += Math.sin(w * i + p0) * a * Math.min(1, i / (0.08 * SR)) * (0.85 + 0.15 * Math.cos(2 * Math.PI * i / bar));
    }
  }
  // Bass: root, an 8th-note pattern.
  const root = midiHz(chord[0] - 24), pattern = timbre.bassPattern;
  for (let k = 0; k < 8; k++) {
    if (!pattern[k]) continue;
    const s = at + k * beat / 2, len = Math.round(beat / 2 * 0.9), f = root * (pattern[k] === 2 ? 2 : 1);
    for (let i = 0; i < len; i++) { let v = 0; for (let h = 1; h <= 4; h++) v += Math.sin(2 * Math.PI * f * h * i / SR + h * timbre.phase) / h ** 1.5; dst[s + i] += v * timbre.bass * Math.exp(-i / (0.18 * SR)) * Math.min(1, i / 60); }
  }
  // Drums.
  if (def.drums) {
    for (let b = 0; b < 4; b++) {
      if (b % 2 === 0 || def.drums > 1 && b === 3 && barInSection % 2) add(dst, at + b * beat, kit.kick, timbre.drum);
      if (b % 2 === 1) add(dst, at + b * beat, kit.snare, timbre.drum * 0.8);
    }
    const sub = def.drums > 1 && variation === 2 ? 4 : 2;
    for (let k = 0; k < 4 * sub; k++) add(dst, at + Math.round(k * beat / sub), kit.hat, timbre.drum * (0.25 + 0.15 * r()));
    if (variation === 3 && barInSection === 0) add(dst, at, kit.snare, timbre.drum * 1.2);  // crash-like hit
  }
  // Lead pluck in the chorus: 16th-note arpeggio of chord tones.
  if (def.lead || (sec === 'verse' && variation === 1)) {
    const gain = def.lead ? timbre.lead : timbre.lead * 0.6;
    for (let k = 0; k < 16; k++) {
      if (!def.lead && k % 2) continue;
      const m = chord[k % chord.length] + 12, f = midiHz(m), s = at + Math.round(k * beat / 4), len = Math.round(beat / 4);
      for (let i = 0; i < len; i++) { let v = 0; for (let h = 1; h <= 3; h++) v += Math.sin(2 * Math.PI * f * h * i / SR + h * timbre.phase * 2) * (h === 1 ? 1 : .3); dst[s + i] += v * gain * Math.exp(-i / 500) * Math.min(1, i / 40); }
    }
  }
  // Counter-melody (chorus variations 1 and 3; bridge variation 1): a quiet sustained sine line.
  if ((sec === 'chorus' && (variation === 1 || variation === 3)) || (sec === 'bridge' && variation === 1)) {
    const f = midiHz(chord[2] + 12 + (barInSection % 2 ? 2 : 0));
    for (let i = 0; i < bar; i++) dst[at + i] += Math.sin(2 * Math.PI * f * i / SR + timbre.phase + 2 * Math.sin(2 * Math.PI * 5 * i / SR) * 0.02) * timbre.counter * Math.min(1, i / 800);
  }
}
const TIMBRES = {
  main:{seed:1, phase:1, detune:0.04, key:0, bpm:120, pad:0.05, padHarm:6, odd:false, bass:0.22, drum:0.55, lead:0.08, counter:0.035, bassPattern:[1, 0, 1, 1, 0, 1, 2, 0], kit:0},
  // Another version of the same song: same chords, form and tempo; different sounds, bass line and drum kit.
  other:{seed:2, phase:2.3, detune:0.07, key:0, bpm:120, pad:0.06, padHarm:9, odd:true, bass:0.18, drum:0.5, lead:0.06, counter:0.03, bassPattern:[1, 1, 0, 1, 1, 0, 1, 1], kit:1},
  // A karaoke version a tone higher (the whole track pitch-shifted, drums included).
  key2:{seed:3, phase:1, detune:0.04, key:2, bpm:120, pad:0.05, padHarm:6, odd:false, bass:0.22, drum:0.55, lead:0.08, counter:0.035, bassPattern:[1, 0, 1, 1, 0, 1, 2, 0], kit:0},
  // An unrelated song: other tempo and key.
  unrelated:{seed:4, phase:0.4, detune:0.05, key:-3, bpm:100, pad:0.055, padHarm:5, odd:false, bass:0.2, drum:0.5, lead:0.07, counter:0.03, bassPattern:[1, 0, 0, 1, 1, 0, 1, 0], kit:1}
};
const FORMS = {main:FORM, unrelated:[['intro', 0], ['verse', 1], ['chorus', 0], ['bridge', 0], ['verse', 0], ['chorus', 3], ['pre', 0], ['chorus', 2], ['outro', 0]]};
/** {x, sections:[{name, variation, start, end}] (seconds)} */
function song(kind = 'main') {
  const timbre = TIMBRES[kind], form = FORMS[kind] || FORM, kit = drumKit(70 + timbre.seed * 7, timbre.kit, 2 ** (timbre.key / 12)), bar = Math.round(60 / timbre.bpm * SR) * 4;
  const bars = form.reduce((n, [s]) => n + SECTIONS[s].chords.length, 0), x = new Float32Array(bars * bar + SR), sections = [];
  let at = 0;
  for (const [sec, variation] of form) {
    const start = at;
    SECTIONS[sec].chords.forEach((c, i) => { renderBar(x, at, c, sec, variation, i, timbre, kit); at += bar; });
    sections.push({name:sec, variation, start:start / SR, end:at / SR});
  }
  return {x, sections, seconds:x.length / SR};
}

/* ---------- the singer ---------- */
const SCALE = [57, 59, 60, 62, 64, 65, 67, 69, 71, 72];
/** A singing voice of `seconds`. sustained: long notes (2–5 s). Returns Float32Array. */
function voice(seconds, {seed = 5, sustained = false, chatter = 0} = {}) {
  const r = rng(seed), n = Math.round(seconds * SR), x = new Float32Array(n);
  let t = chatter, phase = 0, deg = 4;
  // Talking before the song (chatter seconds): short noisy formant bursts.
  for (let s = 0.3; s < chatter - 0.4; s += 0.25 + r() * 0.3) {
    const at = Math.round(s * SR), len = Math.round((0.08 + r() * 0.15) * SR), f = 120 + r() * 60; let ph = 0;
    for (let i = 0; i < len && at + i < n; i++) { ph += 2 * Math.PI * f / SR; let v = 0; for (let h = 1; h <= 10; h++) v += Math.sin(ph * h) / h; x[at + i] += (v * .25 + (r() - .5) * .1) * Math.sin(Math.PI * i / len) * 0.5; }
  }
  const formants = [[700, 1200, 2600], [400, 2000, 2800], [300, 900, 2400], [500, 1500, 2500]];
  while (t < seconds) {
    const phraseNotes = 3 + Math.floor(r() * 5);
    for (let k = 0; k < phraseNotes && t < seconds; k++) {
      deg = Math.max(0, Math.min(SCALE.length - 1, deg + Math.round((r() - 0.5) * 4)));
      const dur = sustained ? 2 + r() * 3 : 0.3 + r() * 1.4, m = SCALE[deg], start = Math.round(t * SR), len = Math.round(dur * SR);
      const fm = formants[Math.floor(r() * formants.length)], depth = 25 + r() * 30, rate = 5 + r() * 1.5, amp = 0.5 + r() * 0.5;
      // consonant burst
      if (r() < 0.6) for (let i = 0; i < 300 && start - 300 + i >= 0 && start - 300 + i < n; i++) x[start - 300 + i] += (r() * 2 - 1) * 0.12 * amp * Math.sin(Math.PI * i / 300);
      for (let i = 0; i < len && start + i < n; i++) {
        const tt = i / SR, scoop = -80 * Math.exp(-tt / 0.06), vib = tt > 0.25 ? depth * Math.sin(2 * Math.PI * rate * tt) * Math.min(1, (tt - 0.25) / 0.3) : 0;
        const f = midiHz(m + (scoop + vib) / 100);
        phase += 2 * Math.PI * f / SR;
        let v = 0;
        for (let h = 1; h <= 14; h++) { const fh = f * h; if (fh > 3900) break; let g = 0; for (const F of fm) g += 1 / (1 + ((fh - F) / 140) ** 2); v += Math.sin(phase * h) * (0.25 / h + g * 0.35); }
        const env = Math.min(1, tt / 0.05) * Math.min(1, (dur - tt) / 0.08);
        x[start + i] += v * env * amp * 0.35;
      }
      t += dur + 0.03;
    }
    // breath + phrase gap
    const gap = 0.5 + r() * 1.5, b0 = Math.round(t * SR) + Math.round(gap * 0.4 * SR);
    for (let i = 0; i < 0.3 * SR && b0 + i < n; i++) x[b0 + i] += (r() * 2 - 1) * 0.02 * Math.sin(Math.PI * i / (0.3 * SR));
    t += gap;
  }
  return x;
}

/* ---------- the phone take ---------- */
/**
 * A take of `length` seconds. The MR (song samples) is heard from `offset` seconds (negative: the take starts before
 * the MR), at `speed` (mr index = offset·SR + n·speed), through a phone speaker in a room, `voiceDb` dB under the voice.
 * Returns {x, truth:{lag (samples), ratio}}.
 */
function take(mr, {offset, length, speed = 1, voiceDb = 10, seed = 9, sustained = false, chatter = 0, drive = 2.5, rt60 = 0.35, noiseDb = -50, withMr = true, voiceOn = true} = {}) {
  const n = Math.round(length * SR), heard = new Float32Array(n);
  for (let i = 0; i < n; i++) { const p = offset * SR + i * speed, k = Math.floor(p), f = p - k; if (k >= 0 && k + 1 < mr.length) heard[i] = mr[k] * (1 - f) + mr[k + 1] * f; }
  // phone speaker: band-pass ~250–3600 Hz, a little bass-heavy resonance cut, soft clipping
  let s = biquad(biquad(heard, 'hp', 250, 0.9), 'hp', 250, 0.6);
  s = biquad(s, 'lp', 3600, 0.8);
  const peak = s.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1;
  for (let i = 0; i < n; i++) { const v = s[i] / peak * drive; s[i] = Math.tanh(v) / Math.tanh(drive); }
  const room = convolve(s, roomIr(rt60, seed + 1));
  const v = voiceOn ? voice(length, {seed, sustained, chatter}) : new Float32Array(n);
  const vRoom = convolve(v, roomIr(0.25, seed + 2).map((h, i) => i ? h * 0.3 : 1));
  const r = rng(seed + 3), vr = rms(vRoom) || rms(room) || 1, g = withMr ? vr / (rms(room) || 1) * 10 ** (-voiceDb / 20) : 0;
  const noise = vr * 10 ** (noiseDb / 20) * Math.sqrt(3);
  let x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = vRoom[i] + room[i] * g + (r() * 2 - 1) * noise;
  x = biquad(biquad(x, 'lp', 3400, 0.7), 'lp', 3400, 0.7);  // AAC-like low-pass
  const top = x.reduce((m, q) => Math.max(m, Math.abs(q)), 0) || 1;
  for (let i = 0; i < n; i++) x[i] *= 0.7 / top;
  return {x, truth:{lag:offset * SR, ratio:speed}};
}
module.exports = {SR, song, voice, take, rng, rms, SECTIONS, FORM};
