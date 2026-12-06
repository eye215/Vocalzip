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
return {NOUN, josa, of, final};
});
