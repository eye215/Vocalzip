# 피아노 소리 (piano samples)

These 22 short MP3 files are the piano voice of VOCAL.zip (`app/piano.js`): the reference notes (기준음) and the
피아노 멜로디 track. They are app assets, not user audio.

## Source

- **Salamander Grand Piano V3** (Yamaha C5) by **Alexander Holm**
- License: **Creative Commons Attribution 3.0** (CC BY 3.0) — <http://creativecommons.org/licenses/by/3.0/>
  (the license line in the sample set's own README: "Licence: CC-by http://creativecommons.org/licenses/by/3.0/ ·
  Author: Alexander Holm")
- Downloaded from the MP3 copy kept with Tone.js:
  `https://raw.githubusercontent.com/Tonejs/audio/master/salamander/<note>.mp3`
  (the folder's README is `https://raw.githubusercontent.com/Tonejs/audio/master/salamander/README`), 2026-12-06.

## What was changed

Changes are allowed by CC BY 3.0 and are listed here as it asks:

- Notes kept: every minor third from A1 to C7 (A1, C2, D#2, F#2, A2, … F#6, A6, C7). The notes in between are played
  by pitch-shifting the nearest file.
- Mixed down to mono, the silence before the hammer cut to 3 ms, each note levelled to the same loudness over its
  first 0.6 s, cut to 4 s with a 0.8 s fade-out, and encoded as 44.1 kHz mono MP3 at 80 kbps with no tags.
- File names: `A1.mp3`, `C2.mp3`, `Ds2.mp3` (D#2), `Fs2.mp3` (F#2) … as in the source.

Total size: about 0.9 MB.

## Attribution shown in the app

설정 › 앱 정보 line: "피아노 소리: Salamander Grand Piano · Alexander Holm · CC BY 3.0".
