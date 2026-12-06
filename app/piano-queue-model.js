/* 피아노 멜로디 이어 듣기 (pure, Node-tested): which songs to queue — the songs sung most in the last 14 days
 * (recordings + practice records of the song), the song on screen first. Whether a song has a converted score is
 * checked by the caller (app/piano-melody.js), which keeps the order given here. Reads only; stores nothing.
 *   rank({songs, practices, media, today, days, dateOf, current}) → [{songId, count}] (songs with a score file only) */
(function (root, factory) { const api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else root.VzipPianoQueue = api; })(globalThis, () => {
'use strict';
const DAY = 864e5;
const ymdUtc = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN; };
/** Whole days from `date` to `today` (both YYYY-MM-DD); NaN when either is not a date. */
const ago = (date, today) => Math.round((ymdUtc(today) - ymdUtc(date)) / DAY);
const hasScoreFile = song => (song?.scores || []).some(s => s && s.id && s.r2Key);
function rank({songs = [], practices = [], media = [], today, days = 14, dateOf = m => m.date, current = ''} = {}) {
  const counts = new Map(), live = new Map();
  for (const s of songs) if (s && s.id && !s.deleted && hasScoreFile(s)) live.set(s.id, s);
  const recent = d => { const n = ago(d, today); return n >= 0 && n < days; };
  for (const p of practices) if (p && live.has(p.songId) && recent(p.date)) counts.set(p.songId, (counts.get(p.songId) || 0) + 1);
  for (const m of media) { const id = m?.songId; if (id && live.has(id) && recent(dateOf(m))) counts.set(id, (counts.get(id) || 0) + 1); }
  const order = [...live.keys()].map((songId, i) => ({songId, count:counts.get(songId) || 0, i}))
    .filter(x => x.count > 0 || x.songId === current)
    .sort((a, b) => (b.songId === current) - (a.songId === current) || b.count - a.count || a.i - b.i);
  return order.map(({songId, count}) => ({songId, count}));
}
return {rank, ago, hasScoreFile};
});
