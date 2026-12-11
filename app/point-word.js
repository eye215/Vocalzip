/* The one word the person sees for a 레슨 지적 (data: score-point / issues): 디렉션 (owner 2026-12-06, final; it replaces
 * "문제", "지적" and the interim "챌린지" on the screens of the lesson-day work; the older "지적" strings elsewhere in the
 * app are renamed later, in their own pass). Every string of those screens (홈 레슨 카드, 레슨 정리, 같은 디렉션 추천,
 * the issue screens, the role toast) takes the noun from here, so a rename is one line: NOUN below. Korean particles
 * follow the noun's last syllable: 디렉션 ends in ㄴ, so of('이/가') → '디렉션이', of('으로/로') → '디렉션으로'.
 * Older strings of the app that write "지적" directly are left as they are (listed in the lesson-day report).
 * Also loaded by the Node tests (tests/lesson-day-model.test.cjs). */
(function (root, factory) { const api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else root.VzipPointWord = api; })(typeof self !== 'undefined' ? self : globalThis, () => {
'use strict';
const NOUN = '디렉션';
/** The last letter's 받침: 0 none (or not Hangul), 8 ㄹ, other numbers another consonant. */
const final = w => { const c = String(w).trim().charCodeAt(String(w).trim().length - 1); return c >= 0xAC00 && c <= 0xD7A3 ? (c - 0xAC00) % 28 : 0; };
/** word + the particle that fits it. pair: '이/가' · '을/를' · '은/는' · '과/와' · '으로/로' · '이에요/예요' · '이랑/랑'. */
function josa(word, pair) {
  const [a, b] = String(pair).split('/'), f = final(word);
  return word + (pair === '으로/로' ? (f && f !== 8 ? a : b) : f ? a : b);
}
/** The noun with a particle: of('을/를') → '디렉션을'. */
const of = pair => josa(NOUN, pair);
/* 문제 · 방법 (owner 2026-12-09 "문제:방법 나눠서"): a 디렉션 says what to fix (문제: `text`) and how (방법: `how`, optional,
 * a field the app before this keeps untouched: both its editors keep the fields they do not know). `text` stays the one
 * line every screen shows (and the app before this); a 디렉션 written with a 방법 only keeps it in both (text === how), and
 * is read as 방법 only. */
const HOW_MAX = 80;
const clean = v => typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';
/** {problem, how} of a stored 디렉션 ('' when it has none). */
function parts(p) {
  const how = clean(p?.how), text = clean(p?.text);
  return {problem:how && text === how ? '' : text, how};
}
/** The fields to store from the form's two lines: {text, how} (how '' = none). Throws (with the words to show) when both
 * are empty or one is too long. */
function fromForm(problem, how, max = HOW_MAX) {
  const a = clean(problem), b = clean(how);
  if (!a && !b) throw Error('고칠 것이나 방법 중 하나는 적어 주세요.');
  if ([...a].length > max) throw Error('고칠 것은 ' + max + '자까지 적을 수 있어요.');
  if ([...b].length > HOW_MAX) throw Error('방법은 ' + HOW_MAX + '자까지 적을 수 있어요.');
  return {text:a || b, how:b};
}
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
/** The two lines of a 디렉션's form: 문제 (name text) and 방법 (name how); one of them is enough. */
function fields({problem = '', how = ''} = {}, max = HOW_MAX, {placeholder = '예: 고음에서 턱이 들려요', focus = true} = {}) {
  return '<label class="field"><span>고칠 것 <small class="muted">무엇을 고쳐요?</small></span><textarea name="text" rows="2" maxlength="' + max + '"' + (how.trim() ? '' : ' required') + (focus ? ' autofocus' : '') + ' placeholder="' + esc(placeholder) + '">' + esc(problem) + '</textarea></label>' +
    '<label class="field"><span>방법 <small class="muted">어떻게 해요?</small></span><textarea name="how" rows="2" maxlength="' + HOW_MAX + '" placeholder="예: 하품하듯 목 열고 턱 아래 손가락 대고 롱톤">' + esc(how) + '</textarea></label>' +
    '<p class="small muted pw-how-hint">둘 중 하나만 적어도 돼요.</p>';
}
/** A 디렉션's words on a list: 문제 (strong) and 방법 under it ("방법 · …"), or the 방법 alone. cls: the class of the
 * 문제 element (each list keeps its own). */
function lines(p, {cls = 'pw-problem'} = {}) {
  const {problem, how} = parts(p);
  return (problem ? '<span class="' + esc(cls) + '">' + esc(problem) + '</span>' : '') + (how ? '<span class="pw-how"><b>방법</b> ' + esc(how) + '</span>' : '');
}
/** In a mounted form of fields(): 문제 is required only while 방법 is empty (the sheet's 저장 follows [required]). */
function wire(form) {
  if (!form?.elements?.text || !form.elements.how) return;
  const sync = () => { const need = !form.elements.how.value.trim(); if (form.elements.text.required !== need) { form.elements.text.required = need; form.dispatchEvent(new Event('change', {bubbles:true})); } };
  form.elements.how.addEventListener('input', sync); sync();
}
return {NOUN, josa, of, final, HOW_MAX, parts, fromForm, fields, lines, wire};
});
