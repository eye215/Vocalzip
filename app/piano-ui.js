/* 설정 › 연습 › 기준음 소리 (피아노 / 맑은 소리) and the piano's credit line under the app version.
 * settings.toneSound: 'piano' | 'pure'. Unset means piano (the owner's default); it is written only when a choice is
 * tapped, through VZ.change. Opening 설정 writes nothing. The sound itself: app/piano.js.
 *   VZ.toneSoundRow()        — the row (HTML) for the 연습 list
 *   VZ.toneSoundPlaces()     — the 피아노가 들리는 곳 section (HTML)
 *   VZ.toneSoundBind(main)   — wires the row
 *   VZ.pianoCredit()         — the credit line (HTML) */
(() => {
'use strict';
const VZ = window.VZ, P = window.VzipPiano;
if (!VZ || !P) return;
const esc = VZ.esc;
const current = () => VZ.db.settings?.toneSound === 'pure' ? 'pure' : 'piano';
const CHOICES = [['piano', '피아노'], ['pure', '맑은 소리']];

VZ.toneSoundRow = () => '<div class="item vz-tone-row" data-tone-sound><i class="ph ph-piano-keys" aria-hidden="true"></i><span class="item-main"><span class="item-title" id="vz-tone-title">기준음 소리</span><span class="item-sub">보이스 체크 · 지속음 · 스케일 · 사이렌 · 화음</span></span>' +
  '<div class="seg vz-tone-seg" role="group" aria-labelledby="vz-tone-title">' + CHOICES.map(([v, label]) => '<button type="button" data-tone-choice="' + v + '" aria-pressed="' + (current() === v) + '">' + label + '</button>').join('') + '</div></div>';

VZ.toneSoundPlaces = () => '<section class="vz-settings-section vz-tone-places" data-settings-group="piano" aria-label="피아노가 들리는 곳"><h2>피아노가 들리는 곳</h2><div class="vz-tone-card"><ul>' +
  [['microphone', '보이스 체크', '시작 음'], ['music-note', '지속음 · 스케일 · 사이렌', '부를 음을 먼저 들려줘요'], ['music-notes-plus', '화음 넣어 부르기', '멜로디와 화음'], ['piano-keys', '내 곡 · 피아노 멜로디', '변환된 악보의 노래 파트']]
    .map(([icon, what, how]) => '<li><i class="ph ph-' + icon + '" aria-hidden="true"></i><span><b>' + what + '</b> · ' + how + '</span></li>').join('') +
  '</ul><p>피아노 소리 파일은 앱 안에 들어 있어서 한 번 들은 뒤에는 인터넷이 없어도 돼요. 스피커로 들으면 녹음에 소리가 섞일 수 있어요(이어폰 권장).</p></div></section>';

VZ.pianoCredit = () => '<p class="vz-settings-version vz-piano-credit" data-piano-credit>피아노 소리: Salamander Grand Piano · Alexander Holm · <a href="sounds/piano/LICENSE.md" target="_blank" rel="noopener">CC BY 3.0</a></p>';

/** A short sample of the chosen sound, inside the tap (iPhone Safari). Plays the piano only once it is decoded. */
let preview = null;
async function hear(kind) {
  const Audio = window.AudioContext || window.webkitAudioContext; if (!Audio) return;
  try { preview?.close?.(); } catch {}
  let ctx; try { ctx = preview = new Audio(); } catch { return; }
  try { await ctx.resume(); } catch {}
  if (kind === 'piano') await Promise.race([P.ready(), new Promise(done => setTimeout(done, 1500))]);
  if (preview !== ctx) return;
  const notes = [60, 64, 67], hz = m => 440 * 2 ** ((m - 69) / 12);
  notes.forEach((m, i) => {
    const at = ctx.currentTime + .05 + i * .32;
    if (kind === 'piano') { P.play(ctx, m, {when:at, dur:.28, level:.16}); return; }
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = hz(m);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(.16, at + .03); g.gain.setValueAtTime(.16, at + .2); g.gain.linearRampToValueAtTime(0, at + .28);
    o.connect(g).connect(ctx.destination); o.start(at); o.stop(at + .3);
  });
  setTimeout(() => { if (preview === ctx) { preview = null; ctx.close?.().catch?.(() => {}); } }, 1800);
}

VZ.toneSoundBind = main => {
  const row = main?.querySelector('[data-tone-sound]'); if (!row) return;
  row.querySelectorAll('[data-tone-choice]').forEach(button => button.onclick = () => {
    const value = button.dataset.toneChoice;
    if (value !== current()) {
      if (!VZ.change(db => { db.settings ||= {}; db.settings.toneSound = value; }, {silent:true})) return;
      VZ.toast(value === 'piano' ? '기준음을 피아노로 들려줄게요.' : '기준음을 맑은 소리로 들려줄게요.');
    }
    row.querySelectorAll('[data-tone-choice]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.toneChoice === current())));
    hear(current());
  });
};
})();
