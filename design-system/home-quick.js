/* 오늘 › 빠른 실행 (Phase 2 다이어리, T2-09 · FR-H-02 · 07 §1 blocks 1–2 · §4.1): ONE self-contained block for the 오늘 home —
 * three buttons (연습 녹음 · 일지 쓰기 · 오늘의 컨디션) and the five faces of today's 목 상태, where one tap is the save.
 * Markup and style only: the app gives the numbers (model) and the actions (app/journal.js VZ.diary.attachHome), and
 * puts the block inside the approved home's shadow root. Nothing here reads or writes records.
 * Its own file so the redesign of the top of 오늘 (design-system/student-home-*.js) and this block do not touch the same
 * lines; the home adapter only calls attachHome once it has drawn home. */
(() => {
'use strict';
const CSS = `
.vz-hq{grid-column:1/-1;box-sizing:border-box;display:grid;gap:12px;margin:0 4px 12px;padding:16px;border-radius:20px;background:#fff;box-shadow:0 1px 2px rgba(59,15,140,.04),0 8px 24px rgba(59,15,140,.06);color:var(--vz-color-ink,#101828);font-family:inherit}
@media (min-width:768px){.vz-hq{margin:0 0 16px}}
.vz-hq *{box-sizing:border-box}
.vz-hq-actions{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.vz-hq-act{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;min-width:0;min-height:64px;padding:8px 4px;border:0;border-radius:16px;background:#F4EFFC;color:#3B1A85;font:inherit;font-size:13px;line-height:1.2;font-weight:700;letter-spacing:-.02em;text-align:center;word-break:keep-all;cursor:pointer;-webkit-tap-highlight-color:transparent}
.vz-hq-act svg{width:22px;height:22px;flex:none;stroke:#7A32F5}
.vz-hq-act[aria-expanded="true"]{background:#EDE1FF}
.vz-hq-act:focus-visible,.vz-hq-face:focus-visible,.vz-hq-link:focus-visible{outline:2px solid #DCC4FF;outline-offset:2px}
.vz-hq-faces{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px;margin:0;padding:0;border:0}
.vz-hq-faces[hidden]{display:none}
.vz-hq-faces legend{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.vz-hq-face{display:flex;flex-direction:column;align-items:center;gap:4px;min-width:0;min-height:68px;padding:4px 0 2px;border:0;background:none;color:#475467;font:inherit;font-size:12px;line-height:1.2;font-weight:600;letter-spacing:-.03em;word-break:keep-all;text-align:center;cursor:pointer;-webkit-tap-highlight-color:transparent}
.vz-hq-face i{display:grid;place-items:center;width:48px;height:48px;border-radius:50%;background:#F2EFF7;border:2px solid transparent}
.vz-hq-face svg{width:30px;height:30px;stroke:#5B1FC2}
.vz-hq-face[aria-pressed="true"]{color:#3B1A85;font-weight:800}
.vz-hq-face[aria-pressed="true"] i{background:#EDE1FF;border-color:#7A32F5}
.vz-hq-face[data-suggested="true"] i{border:2px dashed #B38CF5;background:#F7F2FF}
.vz-hq-face:disabled{cursor:not-allowed;opacity:.55}
.vz-hq-note{display:flex;flex-wrap:wrap;align-items:center;gap:2px 8px;margin:0;font-size:13px;line-height:1.45;color:#667085;word-break:keep-all}
.vz-hq-note[hidden]{display:none}
.vz-hq-note b{color:#3B1A85;font-weight:700}
.vz-hq-note[data-tone="low"] b{color:#B42318}
.vz-hq .vz-hq-link{display:inline-flex;align-items:center;min-height:44px;margin:-10px 0;padding:0 2px;border:0;background:none;color:#5B1FC2 !important;font:inherit;font-size:13px;font-weight:700;cursor:pointer}
.vz-hq .vz-hq-chip{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;background:#F2EFF7;color:#475467;font-size:12px;font-weight:600}
`;
const svg = body => '<svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + body + '</svg>';
const ICON = {
  mic:'<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
  note:'<path d="M6 3h9l3 3v15H6z"/><path d="M9 9h6M9 13h6M9 17h4"/>',
  face:'<circle cx="12" cy="12" r="9"/><path d="M9 10h.01M15 10h.01M8.5 14.5c1.8 2 5.2 2 7 0"/>'
};
// Five faces, from 많이 지침 to 아주 좋음: the mouth goes from a deep frown to a wide smile.
const MOUTH = ['M8 17c2-3 6-3 8 0', 'M8.5 16.2c1.8-1.4 5.2-1.4 7 0', 'M8.5 15.5h7', 'M8.5 14.6c1.8 1.6 5.2 1.6 7 0', 'M7.5 13.8c2 3.4 7 3.4 9 0'];
const face = i => svg('<circle cx="12" cy="12" r="9"/><path d="M9 9.8h.01M15 9.8h.01"/><path d="' + MOUTH[i] + '"/>');
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));

/**
 * actions: {onRecord(), onJournal(), onFace(n 1–5), onDetail(), onCare()}.
 * update(model): {faces:[5 words], value (1–5|null), source ('condition'|'voice-check'|null), suggestion ({label, time}|null:
 *   보이스 체크 value shown beside), note ({tone:'low'|'ok'|'', text}|null), guide (text|''), off (true: saving is switched off),
 *   offText, open (faces shown)}.
 */
function create(actions = {}) {
  const root = el('section', 'vz-hq'); root.dataset.homeQuick = ''; root.setAttribute('aria-label', '오늘 남기기');
  const style = el('style', null); style.textContent = CSS; style.dataset.homeQuickStyle = '';
  const row = el('div', 'vz-hq-actions');
  const act = (key, icon, label, fn) => { const b = el('button', 'vz-hq-act', svg(ICON[icon]) + '<span>' + label + '</span>'); b.type = 'button'; b.dataset.hq = key; b.onclick = () => fn?.(); row.append(b); return b; };
  act('record', 'mic', '연습 녹음', actions.onRecord);
  act('journal', 'note', '일지 쓰기', actions.onJournal);
  // 오늘의 컨디션 shows the faces and goes to them. It never only hides them (2026-12-11: a tap that made the row vanish
  // looked broken); once opened here they stay open while home is on screen.
  let opened = false;
  const toggle = act('condition', 'face', '오늘의 컨디션', () => {
    opened = true; faces.hidden = false; toggle.setAttribute('aria-expanded', 'true');
    const to = faces.querySelector('[aria-pressed="true"]') || faces.querySelector('button');
    faces.scrollIntoView?.({block:'nearest'}); to?.focus({preventScroll:true});
  });
  toggle.setAttribute('aria-controls', 'vz-hq-faces');
  const faces = el('fieldset', 'vz-hq-faces'); faces.id = 'vz-hq-faces'; faces.dataset.hqFaces = '';
  faces.append(el('legend', null, '오늘 목 상태'));
  const buttons = [];
  for (let i = 0; i < 5; i++) {
    const b = el('button', 'vz-hq-face'); b.type = 'button'; b.dataset.face = String(i + 1);
    b.innerHTML = '<i>' + face(i) + '</i><span></span>';
    b.onclick = () => actions.onFace?.(i + 1);
    buttons.push(b); faces.append(b);
  }
  const note = el('p', 'vz-hq-note'); note.dataset.hqNote = ''; note.setAttribute('role', 'status');
  root.append(style, row, faces, note);
  function update(m = {}) {
    const words = Array.isArray(m.faces) && m.faces.length === 5 ? m.faces : ['1', '2', '3', '4', '5'];
    faces.hidden = m.open === false && !opened; toggle.setAttribute('aria-expanded', String(!faces.hidden));
    buttons.forEach((b, i) => {
      const n = i + 1, chosen = m.source === 'condition' && m.value === n, suggested = m.source === 'voice-check' && m.value === n;
      b.querySelector('span').textContent = words[i];
      b.setAttribute('aria-pressed', String(chosen));
      b.dataset.suggested = String(suggested);
      b.disabled = !!m.off;
      b.setAttribute('aria-label', words[i] + (chosen ? ', 오늘 기록' : suggested ? ', 보이스 체크 값' : ''));
    });
    const parts = [];
    if (m.off) parts.push('<span>' + esc(m.offText || '') + '</span>');
    else if (m.source === 'voice-check' && m.suggestion) parts.push('<span class="vz-hq-chip">보이스 체크 · ' + esc(m.suggestion.label) + (m.suggestion.time ? ' · ' + esc(m.suggestion.time) : '') + '</span><span>맞으면 얼굴을 눌러 남겨요</span>');
    else if (m.note) {
      parts.push('<b>' + esc(m.note.text) + '</b>');
      parts.push(m.note.tone === 'low' ? '<button type="button" class="vz-hq-link" data-hq-care>체크리스트 보기</button>' : '<button type="button" class="vz-hq-link" data-hq-detail>자세히</button>');
      if (m.suggestion) parts.push('<span class="vz-hq-chip" data-hq-vc>보이스 체크 · ' + esc(m.suggestion.label) + (m.suggestion.time ? ' · ' + esc(m.suggestion.time) : '') + '</span>');
    }
    if (!m.off && m.guide) parts.push('<span data-hq-guide>' + esc(m.guide) + '</span>');
    note.innerHTML = parts.join('');
    note.dataset.tone = m.note?.tone || '';
    note.hidden = !parts.length;
    note.querySelector('[data-hq-care]')?.addEventListener('click', () => actions.onCare?.());
    note.querySelector('[data-hq-detail]')?.addEventListener('click', () => actions.onDetail?.());
  }
  return {el:root, update};
}
window.VzipHomeQuick = {create, CSS};
})();
