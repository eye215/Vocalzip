/* 앱 사용법 (docs/planner/12-처음안내-사용법-사양.md, Part C): nine short chapters, each a row of cards and one "직접 해 보기".
 *
 *   #/guide        목차: the nine chapters with what is done (n / 9), and the way into 체험 모드 (app/demo-mode.js)
 *   #/guide/<n>    a chapter: its cards (app/tutorial-model.js — every number on them is read from the app's models),
 *                  then "직접 해 보기", which opens the real screen and lights the one thing to press (VZ.spotlight)
 *   VZ.tutorial.open(n?)   opens the 목차, or chapter n (처음 안내 calls it)
 *   설정 › 도움말 › 앱 사용법   a row of its own, with the progress
 *
 * A chapter is done only when the person really does its 직접 해 보기 after opening the chapter: a recording saved, the
 * set started, a 지적 or a 컨디션 or a 공연 saved, the 단계 or the month report opened. Reading cards is not doing.
 * The chapter opened is remembered for this tab only (sessionStorage 'vz_tutorial_armed', {<n>: ms}); nothing is written
 * when a screen opens. When the action happens, ONE practicePlans row is written through VZ.change:
 *   {id:'tutorial', kind:'tutorial', done:{<n>: ISO}}     (VzipTutorial.markDone keeps every other field)
 * In 체험 모드 (the demo frame) nothing is armed and nothing is written. */
(() => {
'use strict';
const VZ = window.VZ, T = window.VzipTutorial;
if (!VZ || !T || typeof document === 'undefined') return;
const esc = VZ.esc;
const ARM_KEY = 'vz_tutorial_armed', ARM_HOURS = 12;
const inDemo = () => window.VZIP_DEMO === true;

let course = null, courseError = '';
const chapters = () => {
  if (course) return course;
  try { course = T.build(); } catch (error) { courseError = error.message || String(error); course = []; }
  return course;
};
const chapter = n => chapters().find(c => c.n === Number(n)) || null;

/* ---------- which chapters are waiting for their action (this tab only) ---------- */
const readArmed = () => {
  let a = {}; try { a = JSON.parse(sessionStorage.getItem(ARM_KEY) || '{}') || {}; } catch { a = {}; }
  const out = {}, cutoff = Date.now() - ARM_HOURS * 3600e3;
  for (const [n, t] of Object.entries(a)) if (/^[1-9]$/.test(n) && Number(t) > cutoff) out[n] = Number(t);
  return out;
};
const writeArmed = a => { try { sessionStorage.setItem(ARM_KEY, JSON.stringify(a)); } catch {} };
const arm = n => { if (inDemo()) return; const a = readArmed(); if (!a[n]) { a[n] = Date.now(); writeArmed(a); } };
const disarm = n => { const a = readArmed(); if (a[n]) { delete a[n]; writeArmed(a); } };
// Recordings saved in this page (vzip:media-saved): the list can be late to show them.
const saved = [];
window.addEventListener('vzip:media-saved', e => { if (e.detail?.id != null) { saved.push({id:String(e.detail.id), source:e.detail.source || '', at:Date.now()}); later(); } });

const owner = () => window.vzipCloudUserId?.() || window.VzipAccountScope?.owner || 'local';
/** The 오늘의 연습 in hand, read as app/practice-set.js stores it (read only). */
const liveSet = () => { try { return JSON.parse((window.VzipAccountScope?.storage || window.localStorage).getItem('vzip_practice_set_live:' + owner()) || 'null'); } catch { return null; } };
const mediaNow = () => { try { return VZ.media?.cached?.() || []; } catch { return []; } };

function checkAll() {
  if (inDemo()) return;
  const armed = readArmed(), ns = Object.keys(armed);
  if (!ns.length) return;
  const db = VZ.db, done = T.doneOf(db);
  const ctx = {db, media:mediaNow(), route:document.body.dataset.vzRoute || '', session:liveSet(), saved};
  for (const n of ns) {
    if (done[n]) { disarm(n); continue; }
    const ch = chapter(n);
    if (ch && T.check(ch.try.done, {...ctx, since:armed[n]})) complete(Number(n));
  }
}
let timer = 0;
const later = (ms = 120) => { clearTimeout(timer); timer = setTimeout(checkAll, ms); };
for (const name of ['vzip:data-changed', 'vzip:v6-media', 'vzip:media-imported', 'storage']) window.addEventListener(name, () => later());
window.addEventListener('hashchange', () => { later(60); setTimeout(checkAll, 900); setTimeout(checkAll, 2500); });
document.addEventListener('click', () => { if (Object.keys(readArmed()).length) setTimeout(checkAll, 700); }, true);

function complete(n) {
  const ok = VZ.change(d => { T.markDone(d, n); }, {silent:true});
  if (ok === false) return;
  disarm(n);
  const p = T.progress(VZ.db);
  VZ.toast(n + '장을 끝냈어요 · 앱 사용법 ' + p.done + ' / ' + p.total);
  document.querySelectorAll('[data-guide-state="' + n + '"]').forEach(el => { el.outerHTML = stateChip(n); });
}

/* ---------- 직접 해 보기 ---------- */
let spot = null, spotHash = '';
// The line belongs to the screen it lights: leaving that screen closes it.
window.addEventListener('hashchange', () => { if (spot && location.hash.split('?')[0] !== spotHash) { spot.close?.(); spot = null; } });
const wait = (fn, ms = 4000) => new Promise(resolve => {
  const end = Date.now() + ms;
  const tick = () => { let v = null; try { v = fn(); } catch { v = null; } if (v || Date.now() > end) resolve(v || null); else setTimeout(tick, 80); };
  setTimeout(tick, 60);
});
const live = key => { const gone = new Set((VZ.db.deleted?.[key] || []).map(String)); return (VZ.db[key] || []).filter(x => x && !gone.has(String(x.id))); };
const newest = rows => rows.slice().sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))[0] || null;
/** Where the action happens for this person: {hash, sel, root, text}. A chapter whose screen needs a song or a lesson first
 * says so and lights the button that makes one. */
function where(ch) {
  const t = ch.try, base = {hash:t.go, sel:t.target.sel, alt:t.target.alt || '', root:t.target.root || '', text:t.text};
  if (t.go === 'song') {
    const song = newest(live('songs'));
    return song ? {...base, hash:'#/song/' + encodeURIComponent(song.id)} : {hash:'#/songs', sel:'[data-add-song]', root:'', text:'먼저 곡을 하나 추가해 보세요. 그 곡 화면의 “녹음 시작”으로 녹음하면 ' + ch.n + '장이 끝나요.'};
  }
  if (t.go === 'lesson') {
    const today = VZ.today?.() || '';
    const lessons = live('lessons').filter(l => VZ.lessonStatus?.(l) !== 'cancelled' && (!l.date || !today || String(l.date) <= today));
    const lesson = lessons.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0];
    return lesson ? {...base, hash:'#/lesson/' + encodeURIComponent(lesson.id)} : {hash:'#/lessons', sel:'[data-add-lesson]', root:'', text:'먼저 받은 레슨을 하나 적어 보세요. 그 레슨 화면에서 디렉션을 남기면 ' + ch.n + '장이 끝나요.'};
  }
  return base;
}
async function tryIt(n) {
  const ch = chapter(n); if (!ch) return;
  if (inDemo()) { VZ.toast('체험 모드에서는 직접 해 보기를 하지 않아요. 나가서 내 기록으로 해 보세요.'); return; }
  arm(n);
  const w = where(ch);
  spot?.close?.(); spot = null;
  VZ.nav(w.hash);
  // The thing to light, or its alternative when it is closed right now (오늘's faces open from 오늘의 컨디션).
  let root = null, sel = w.sel;
  const found = scope => scope?.querySelector(w.sel) ? w.sel : w.alt && scope?.querySelector(w.alt) ? w.alt : '';
  if (w.root === 'home') root = await wait(() => { const h = document.querySelector('.vz-student-home'); const s = found(h?.shadowRoot); if (s) sel = s; return s ? h : null; });
  else await wait(() => { const s = found(document); if (s) sel = s; return s; });
  if (location.hash.split('?')[0] !== w.hash.split('?')[0]) return; // the person went somewhere else meanwhile
  if (!VZ.spotlight?.show) { VZ.toast(w.text); return; }
  spotHash = location.hash.split('?')[0];
  spot = VZ.spotlight.show({target:sel, root, text:w.text, onClose:() => { spot = null; later(400); }});
}

/* ---------- drawing ---------- */
const stateChip = n => {
  const at = T.doneOf(VZ.db)[n];
  return at ? '<span class="vt-state is-done" data-guide-state="' + n + '"><i class="ph-fill ph-check-circle" aria-hidden="true"></i>완료 · ' + esc(VZ.msLabel ? VZ.msLabel(Date.parse(at)) : String(at).slice(0, 10)) + '</span>'
    : '<span class="vt-state" data-guide-state="' + n + '">아직 안 함</span>';
};
const FACE_ICONS = ['smiley-x-eyes', 'smiley-sad', 'smiley-meh', 'smiley', 'smiley-wink'];
function art(a) {
  if (!a) return '';
  const k = a.kind;
  if (k === 'icon') return '<div class="vt-art vt-art-icon"><i class="ph ph-' + esc(a.icon) + '" aria-hidden="true"></i></div>';
  if (k === 'ruler') {
    const max = Math.max(...a.marks.map(m => m.v)) * 1.3;
    return '<div class="vt-art vt-ruler" aria-hidden="true"><div class="vt-ruler-bar">' + a.marks.map((m, i) => '<span class="vt-ruler-mark lv' + i + '" style="left:' + (m.v / max * 100).toFixed(1) + '%"><b>±' + esc(m.v) + '</b></span>').join('') +
      '</div><ul class="vt-ruler-key">' + a.marks.map((m, i) => '<li class="lv' + i + '"><b>±' + esc(m.v) + ' ' + esc(a.unit) + '</b> ' + esc(m.text) + '</li>').join('') + '</ul></div>';
  }
  if (k === 'steps') return '<ol class="vt-art vt-steps">' + a.items.map((x, i) => '<li><span>' + (i + 1) + '</span>' + esc(x) + '</li>').join('') + '</ol>';
  if (k === 'chain') return '<ol class="vt-art vt-chain">' + a.items.map(x => '<li>' + esc(x) + '</li>').join('') + '</ol>';
  if (k === 'table') return '<table class="vt-art vt-table"><tbody>' + a.rows.map(([l, v]) => '<tr><th scope="row">' + esc(l) + '</th><td>' + esc(v) + '점</td></tr>').join('') + '</tbody></table>';
  if (k === 'levels') {
    const top = Math.max(...a.rows.map(r => Number(r[1]) || 0)) || 1;
    return '<div class="vt-art vt-levels" aria-hidden="true">' + a.rows.map(([l, v]) => '<div class="vt-level"><span class="vt-level-bar" style="height:' + (18 + (Number(v) || 0) / top * 62).toFixed(0) + 'px"></span><b>' + esc(l) + '</b><small>' + esc(v) + '점</small></div>').join('') + '</div>';
  }
  if (k === 'grid') return '<ul class="vt-art vt-grid">' + a.items.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>';
  if (k === 'dots') return '<div class="vt-art vt-dots-art" aria-hidden="true">' + Array.from({length:a.n}, (_, i) => '<span><i class="ph ph-check" aria-hidden="true"></i>' + (i + 1) + '번째</span>').join('') + '</div>';
  if (k === 'faces') return '<ul class="vt-art vt-faces">' + a.items.map((x, i) => '<li><i class="ph ph-' + (FACE_ICONS[i] || 'smiley') + '" aria-hidden="true"></i><span>' + esc(x) + '</span></li>').join('') + '</ul>';
  return '';
}
const cardHtml = (c, i, total) => '<article class="vt-card" data-guide-card="' + i + '" aria-label="' + (i + 1) + ' / ' + total + ' ' + esc(c.title) + '">' + art(c.art) +
  '<h3>' + esc(c.title) + '</h3>' + c.lines.map(l => '<p>' + esc(l) + '</p>').join('') + '<span class="vt-count">' + (i + 1) + ' / ' + total + '</span></article>';
/** 1장 마지막 카드: the person's own newest measured recording, read with the same lines as the cards. */
function mineCard(i, total) {
  const song = id => (VZ.db.songs || []).find(s => s.id === id)?.title || '';
  let x = null; try { x = T.latestNumbers(mediaNow(), {songTitle:song}); } catch { x = null; }
  const body = x ? '<p class="small muted">' + esc([x.date ? x.date.slice(5).replace('-', '.') : '', x.song].filter(Boolean).join(' · ') || '가장 최근 녹음') + '</p><dl class="vt-mine">' +
      (x.into ? '<div><dt>음정 오차</dt><dd><b>±' + esc(x.into.value) + ' cent</b>' + esc(x.into.rate?.text || '') + '</dd></div>' : '') +
      (x.wob ? '<div><dt>흔들림</dt><dd><b>±' + esc(x.wob.value) + ' cent</b>' + esc(x.wob.rate?.text || '') + '</dd></div>' : '') +
      (x.range ? '<div><dt>주로 쓴 음역</dt><dd><b>' + esc(x.range.low) + ' ~ ' + esc(x.range.high) + '</b></dd></div>' : '') + '</dl>' +
      '<a class="btn sm secondary" href="#/recording/' + encodeURIComponent(x.id) + '">이 녹음 보기</a>'
    : '<p>아직 분석이 끝난 녹음이 없어요. 녹음하고 분석이 끝나면 여기에서 내 숫자를 위 기준으로 읽어 줘요.</p>';
  return '<article class="vt-card vt-card-mine" data-guide-card="' + i + '" data-guide-mine aria-label="' + (i + 1) + ' / ' + total + ' 내 최근 숫자"><div class="vt-art vt-art-icon"><i class="ph ph-user-sound" aria-hidden="true"></i></div><h3>내 최근 숫자</h3>' + body + '<span class="vt-count">' + (i + 1) + ' / ' + total + '</span></article>';
}

function tocHtml() {
  const list = chapters();
  if (!list.length) return VZ.empty('warning-circle', '앱 사용법을 불러오지 못했어요. ' + courseError);
  const p = T.progress(VZ.db, list.length), minutes = list.reduce((s, c) => s + c.minutes, 0);
  const deg = Math.round(p.done / p.total * 360);
  return '<div class="vt vt-toc" data-guide-toc>' +
    '<section class="vt-hero"><div class="vt-ring" style="--deg:' + deg + 'deg" aria-hidden="true"><b>' + p.done + '</b><small>/ ' + p.total + '</small></div><div><h2>앱 사용법 ' + list.length + '장</h2><p data-guide-progress>' + p.done + ' / ' + p.total + '장 끝냄 · 모두 읽는 데 약 ' + minutes + '분</p><p class="small">각 장 끝의 “직접 해 보기”를 실제로 하면 그 장이 끝나요.</p></div></section>' +
    '<ol class="vt-list">' + list.map(c => '<li><a href="#/guide/' + c.n + '" data-guide-open="' + c.n + '"><span class="vt-num' + (p.chapters[c.n] ? ' is-done' : '') + '">' + (p.chapters[c.n] ? '<i class="ph-bold ph-check" aria-hidden="true"></i><span class="sr-only">' + c.n + '장 완료</span>' : c.n) + '</span>' +
      '<span class="vt-list-main"><b>' + esc(c.title) + '</b><small>약 ' + c.minutes + '분 · 카드 ' + (c.cards.length + (c.mine ? 1 : 0)) + '장 · ' + esc(c.try.label) + '</small></span><i class="ph ph-caret-right" aria-hidden="true"></i></a></li>').join('') + '</ol>' +
    (inDemo() ? '<section class="vt-demo"><i class="ph ph-eye" aria-hidden="true"></i><div><h3>지금은 체험 모드예요</h3><p>예시 학생의 기록이에요. 위 노란 띠의 “나가기”를 누르면 내 기록으로 돌아가요.</p></div></section>'
      : '<section class="vt-demo" data-guide-demo><i class="ph ph-eye" aria-hidden="true"></i><div><h3>체험 모드</h3><p>예시 학생의 3개월 기록으로 앱을 둘러봐요. 무엇을 눌러도 저장되지 않고, 내 기록은 그대로예요.</p><button type="button" class="btn sm" data-demo-enter>체험 모드 열기</button></div></section>') +
    '</div>';
}
function chapterHtml(ch) {
  const total = ch.cards.length + (ch.mine ? 1 : 0);
  const cards = ch.cards.map((c, i) => cardHtml(c, i, total)).join('') + (ch.mine ? mineCard(ch.cards.length, total) : '');
  const prev = chapter(ch.n - 1), next = chapter(ch.n + 1);
  return '<div class="vt vt-chapter" data-guide-chapter="' + ch.n + '">' +
    '<header class="vt-head"><span class="vt-kicker">' + ch.n + '장 · 약 ' + ch.minutes + '분</span>' + stateChip(ch.n) + '<p>' + esc(ch.lead) + '</p></header>' +
    '<div class="vt-carousel"><div class="vt-cards" data-guide-cards tabindex="0" aria-label="' + esc(ch.title) + ' 카드">' + cards + '</div>' +
    '<div class="vt-carousel-nav"><button type="button" class="icon-btn" data-guide-step="-1" aria-label="이전 카드"><i class="ph ph-caret-left" aria-hidden="true"></i></button><div class="vt-dots" aria-hidden="true">' +
    Array.from({length:total}, (_, i) => '<span' + (i ? '' : ' class="on"') + '></span>').join('') + '</div><button type="button" class="icon-btn" data-guide-step="1" aria-label="다음 카드"><i class="ph ph-caret-right" aria-hidden="true"></i></button></div></div>' +
    '<section class="vt-try" data-guide-try aria-labelledby="vt-try-h"><h3 id="vt-try-h"><i class="ph ph-hand-tap" aria-hidden="true"></i>직접 해 보기</h3><p>' + esc(ch.try.text) + '</p>' +
    (inDemo() ? '<p class="small muted">체험 모드에서는 해 볼 수 없어요. 나가서 내 기록으로 해 보세요.</p>' : '<button type="button" class="btn" data-guide-try-go>' + esc(ch.try.label) + '</button>') + '</section>' +
    '<nav class="vt-pager" aria-label="다른 장">' + (prev ? '<a href="#/guide/' + prev.n + '"><i class="ph ph-caret-left" aria-hidden="true"></i>' + prev.n + '장 ' + esc(prev.title) + '</a>' : '<a href="#/guide"><i class="ph ph-list" aria-hidden="true"></i>목차</a>') +
    (next ? '<a href="#/guide/' + next.n + '">' + next.n + '장 ' + esc(next.title) + '<i class="ph ph-caret-right" aria-hidden="true"></i></a>' : '<a href="#/guide">목차<i class="ph ph-list" aria-hidden="true"></i></a>') + '</nav></div>';
}
function mountChapter(main, ch) {
  arm(ch.n);
  if (T.doneOf(VZ.db)[ch.n]) disarm(ch.n);
  const strip = main.querySelector('[data-guide-cards]'), dots = [...main.querySelectorAll('.vt-dots span')];
  const at = () => Math.round(strip.scrollLeft / Math.max(1, strip.firstElementChild?.getBoundingClientRect().width || strip.clientWidth));
  strip.addEventListener('scroll', () => { const i = at(); dots.forEach((d, k) => d.classList.toggle('on', k === i)); }, {passive:true});
  main.querySelectorAll('[data-guide-step]').forEach(b => b.onclick = () => {
    const cards = strip.children, i = Math.max(0, Math.min(cards.length - 1, at() + Number(b.dataset.guideStep)));
    strip.scrollTo({left:cards[i].offsetLeft - strip.firstElementChild.offsetLeft, behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
  });
  main.querySelector('[data-guide-try-go]')?.addEventListener('click', () => tryIt(ch.n));
}

VZ.route('guide', {
  title:r => { const ch = r.params[0] ? chapter(r.params[0]) : null; return ch ? ch.title : '앱 사용법'; },
  back:true, tab:'keep', noAutoRefresh:true,
  render(r) { const ch = r.params[0] ? chapter(r.params[0]) : null; return ch ? chapterHtml(ch) : tocHtml(); },
  mount(main, r) {
    const ch = r.params[0] ? chapter(r.params[0]) : null;
    if (ch) return mountChapter(main, ch);
    main.querySelector('[data-demo-enter]')?.addEventListener('click', () => VZ.demo?.enter?.());
  }
});

/* ---------- 설정 › 도움말 ---------- */
function settingsRow(main) {
  if (!main || main.querySelector('[data-settings-group="guide"]')) return;
  const anchor = main.querySelector('[data-settings-group="practice"]') || main.querySelector('.vz-settings-section');
  if (!anchor) return;
  const p = T.progress(VZ.db, chapters().length || 9);
  anchor.insertAdjacentHTML('beforebegin', '<section class="vz-settings-section" data-settings-group="guide"><h2>도움말</h2><div class="list icons vz-settings-list">' +
    '<a class="item" href="#/guide" data-guide-settings><i class="ph ph-book-open-text"></i><span class="item-main"><span class="item-title">앱 사용법</span><span class="item-sub" data-guide-settings-sub>' + p.total + '장 중 ' + p.done + '장 끝냄 · 장마다 약 1~2분</span></span><i class="ph ph-caret-right chev"></i></a>' +
    (inDemo() ? '' : '<button type="button" class="item" data-demo-enter><i class="ph ph-eye"></i><span class="item-main"><span class="item-title">체험 모드</span><span class="item-sub">예시 학생의 기록으로 둘러보기 · 저장 안 됨</span></span><i class="ph ph-caret-right chev"></i></button>') + '</div></section>');
  main.querySelector('[data-settings-group="guide"] [data-demo-enter]')?.addEventListener('click', () => VZ.demo?.enter?.());
}
// Drawn after 설정 is: the screen is replaced in #view, and the row is added right after (no change to its route).
const view = () => document.getElementById('view');
const onSettings = () => { if (document.body.dataset.vzRoute === 'settings') { try { settingsRow(view()); } catch (error) { console.error(error); } } };
if (view()) new MutationObserver(onSettings).observe(view(), {childList:true});
else document.addEventListener('DOMContentLoaded', () => { if (view()) new MutationObserver(onSettings).observe(view(), {childList:true}); onSettings(); });

VZ.tutorial = Object.freeze({
  /** Open the 목차, or chapter n (1–9). */
  open(n) { const ch = n ? chapter(n) : null; VZ.nav(ch ? '#/guide/' + ch.n : '#/guide'); },
  /** {done, total, chapters:{<n>: ISO}} */
  progress:() => T.progress(VZ.db, chapters().length || 9),
  chapters:() => chapters().map(c => ({n:c.n, id:c.id, title:c.title, minutes:c.minutes}))
});
})();
