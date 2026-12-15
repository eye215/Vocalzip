/* 한 해 돌아보기 (#/year-review/<YYYY>, 성장 › 리포트, owner 2026-12-15 "성장에 리포트 형식으로"): the year's numbers from the
 * records (app/year-review-model.js) and the person's own lines, kept by app/journal-model.js (saveYear) inside VZ.change
 * when 저장하기 is pressed. Reading the screen writes nothing. Nothing is sent anywhere. */
(() => {
'use strict';
const V = window.VZ, M = V?.media, Y = window.VzipYearReview, J = window.VzipJournal;
if (!V || !M || !Y || !J?.saveYear) return;
const e = V.esc;
const owner = () => window.vzipCloudUserId?.() || (() => { try { return localStorage.getItem('vzip_cloud_linked_user') || ''; } catch { return ''; } })();
const gone = (k, id) => (V.db.deleted?.[k] || []).includes(id);
const thisYear = () => Number(V.today().slice(0, 4));
/** The year the 리포트 row opens: last year in January and February (the review is written after the year ends), else this year. */
V.yearReviewYear = () => { const t = V.today(); return Number(t.slice(5, 7)) <= 2 ? Number(t.slice(0, 4)) - 1 : Number(t.slice(0, 4)); };
const yearOf = r => { const y = Number(r?.params?.[0]); return Number.isInteger(y) && y >= 2000 && y <= thisYear() ? y : V.yearReviewYear(); };
let request = 0, dirty = false;

/* ---------- reading ---------- */
function problems() {
  const I = window.VzipIssueModel;
  if (!I?.tops || !I.current) return [];
  try { return I.tops(V.db).map(x => { const st = I.current(V.db, x.id).status; return {id:String(x.id), title:String(x.title || ''), status:st, statusName:I.statusName(st)}; }); }
  catch (error) { console.error(error); return []; }
}
/** 5: 연초 (1–3월) against 연말 (10–12월): each song's verdict made from those takes only, kept when its pair really is
 * 연초 → 연말. Returns the measures (VzipGrowthMetrics.aggregate) and the songs compared. */
function growthRows(items, year) {
  const G = window.VzipGrowthMetrics, none = {rows:[], songs:[]};
  if (!G?.aggregate || !V.growthSong?.verdicts) return none;
  try {
    const day = m => String((window.VzipGrowthDataset?.dateOf(m) ?? M.dateOf(m)) || '');
    const ends = items.filter(m => !gone('media', m.id) && Y.season(day(m), year));
    const dates = new Map(ends.map(m => [m.id, day(m)]));
    const all = [...V.growthSong.verdicts(ends)].map(([songId, x]) => ({songId, title:x.args?.title || V.songTitle?.(songId) || '', report:x.now?.report,
      firstDate:dates.get(x.now?.firstId) || '', lastDate:dates.get(x.now?.lastId) || ''})).filter(r => r.report);
    const kept = Y.yearEnds(all, year);
    return {rows:kept.length ? G.aggregate(kept) : [], songs:kept.map(r => ({songId:r.songId, title:r.title || '곡', first:r.firstDate.slice(0, 10), last:r.lastDate.slice(0, 10)}))};
  } catch (error) { console.error(error); return none; }
}
/** 3: per song, the 1순위 of that year's takes (the same pick as 곡 › 측정으로 고른 후보). */
function bestTakes(items, year) {
  const B = window.VzipBestTake;
  if (!B?.pick) return [];
  const ok = V.growthDataset?.ok || (() => true);
  const verdicts = id => { try { return window.VzipListenVerdict?.list(V.db, {songId:id}) || []; } catch { return []; } };
  return Y.bestOfYear(items.filter(m => !gone('media', m.id)), {year, dateOf:m => String(M.dateOf(m) || ''), title:id => V.songTitle?.(id) || '',
    pick:list => B.pick(list, {reliable:ok, verdicts:verdicts(list[0]?.songId), limit:1})});
}
function data(items, year) {
  const media = items.filter(m => !gone('media', m.id)).map(m => ({id:m.id, songId:m.songId, date:String(M.dateOf(m) || ''), rating:m.rating, title:V.songTitle?.(m.songId) || m.name || '녹음'}));
  return Y.build({year, entries:V.timeEntries(), lessons:(V.db.lessons || []).filter(l => !gone('lessons', l.id)),
    shows:(V.db.performances || []).filter(p => p.ownerId === owner() && !!owner() && !gone('performances', p.id)),
    media, lessonMinutes:window.VzipRecordWeek?.lessonMinutes, best:bestTakes(items, year), ends:growthRows(items, year), problems:problems(), songs:(V.db.songs || []).filter(s => !gone('songs', s.id)), songTitle:id => V.songTitle?.(id) || ''});
}

/* ---------- drawing ---------- */
const section = (n, key, title, body, side = '') => '<section class="gr-card yr-card" data-yr="' + key + '" aria-labelledby="yr-' + key + '"><header class="gr-head"><h2 id="yr-' + key + '"><span class="yr-n">' + n + '</span>' + e(title) + '</h2>' + (side ? '<span>' + e(side) + '</span>' : '') + '</header>' + body + '</section>';
const empty = text => '<p class="gr-text yr-empty">' + e(text) + '</p>';
const big = (value, sub = '') => '<p class="yr-big"><strong>' + e(value) + '</strong>' + (sub ? '<span>' + e(sub) + '</span>' : '') + '</p>';
const md = d => Number(d.slice(5, 7)) + '/' + Number(d.slice(8, 10));
/** Twelve bars; under each the month and a short value (hours as "3.4", the unit written once above), words for screen readers. */
function months(values, word, unit, show, say) {
  const max = Math.max(1, ...values);
  return '<p class="yr-unit" aria-hidden="true">단위: ' + e(unit) + '</p><ol class="yr-months" aria-label="월별 ' + e(word) + '">' + values.map((v, i) => '<li><span class="yr-bar" style="--h:' + Math.round(v / max * 100) + '%"></span><b>' + (i + 1) + '</b><span class="yr-v">' + e(v ? show(v) : '') + '</span><span class="sr-only">' + (i + 1) + '월 ' + e(say(v)) + '</span></li>').join('') + '</ol>';
}
const hourBars = (values, word) => months(values, word, '시간', Y.hoursDecimal, Y.hours);
/** 4 레슨: 번 and, when lessons have start–end times, 시간 too (owner 2026-12-15 "레슨도 시간기준도 볼수있게"). */
function lessonBody(ls, year) {
  if (!ls.count) return empty(year + '년에 마친 레슨 기록이 없어요.');
  const count = months(ls.byMonth, '레슨 횟수', '번', String, v => v + '번');
  if (!ls.minutes) return big(ls.count + '번', '마친 레슨') + count + '<p class="small muted">레슨에 시작·끝 시간을 적으면 시간으로도 볼 수 있어요.</p>';
  return big(ls.count + '번', '마친 레슨 · ' + Y.hours(ls.minutes)) +
    '<div class="yr-switch" role="group" aria-label="레슨 보기"><button type="button" data-yr-lesson-view="count" aria-pressed="true">횟수</button><button type="button" data-yr-lesson-view="time" aria-pressed="false">시간</button></div>' +
    '<div data-yr-lesson="count">' + count + '</div><div data-yr-lesson="time" hidden>' + hourBars(ls.minutesByMonth, '레슨 시간') +
    (ls.timed < ls.count ? '<p class="small muted">시작·끝 시간이 적힌 레슨 ' + ls.timed + '번만 시간에 셌어요.</p>' : '') + '</div>';
}
const chip = (attr, id, title, on, sub = '') => '<button type="button" class="yr-chip" ' + attr + '="' + e(id) + '" aria-pressed="' + on + '">' + e(title) + (sub ? '<small>' + e(sub) + '</small>' : '') + '</button>';
function songPicker(key, picked, songs) {
  const ids = new Set(picked), shown = songs.filter((s, i) => i < 12 || ids.has(s.id));
  const more = songs.length > shown.length ? '<details class="yr-more"><summary>곡 더 보기 (' + (songs.length - shown.length) + ')</summary><div class="yr-chips">' + songs.filter(s => !shown.includes(s)).map(s => chip('data-yr-song', s.id, s.title, ids.has(s.id), s.takes ? '녹음 ' + s.takes : '')).join('') + '</div></details>' : '';
  return '<div class="yr-pick" data-yr-pick="' + key + '"><div class="yr-chips">' + shown.map(s => chip('data-yr-song', s.id, s.title, ids.has(s.id), s.takes ? '녹음 ' + s.takes : '')).join('') + '</div>' + more + '<p class="yr-count small muted" data-yr-left></p></div>';
}
const area = (key, value, label, rows = 3) => '<label class="yr-field"><span class="sr-only">' + e(label) + '</span><textarea data-yr-text="' + key + '" rows="' + rows + '" placeholder="' + e(label) + '">' + e(value || '') + '</textarea></label>';

function html(d, saved) {
  const p = d.practice, st = d.stages, lk = d.liked, ls = d.lessons, g = d.growth, s = saved || {};
  const top = p.topMonth ? '가장 많이 한 달 ' + p.topMonth + '월' : '';
  const out = [];
  out.push('<header class="yr-hero"><h2>' + d.year + '년 돌아보기</h2><p>숫자는 이 앱에 남은 기록으로 셌어요. 아래 칸은 직접 쓰고 고르는 곳이에요.</p></header>');
  out.push(section(1, 'practice', '연습 시간', p.minutes ? big(Y.hours(p.minutes), '연습한 날 ' + p.days + '일' + (top ? ' · ' + top : '')) + hourBars(p.byMonth, '연습 시간') : empty(d.year + '년에 남은 연습 기록이 없어요.')));
  out.push(section(2, 'stages', '무대', st.count ? big(st.count + '번', '공연·오디션 ' + st.shows + '개') + '<ul class="yr-list">' + st.items.map(x =>
    '<li><a href="#/show/' + encodeURIComponent(x.id) + '"><strong>' + e(x.title) + '</strong><span>' + e([x.dates.map(md).join(', '), x.kind, x.role ? '배역 ' + x.role : '', x.venue].filter(Boolean).join(' · ')) + '</span>' + (x.songs.length ? '<span>' + e(x.songs.join(' · ')) + '</span>' : '') + '</a></li>').join('') + '</ul>' : empty('이 해에 기록된 무대가 없어요. 레슨 › 나의 공연에 적으면 여기에 나와요.')));
  const best = d.best || [];
  const likedList = lk.count ? '<ul class="yr-list">' + lk.items.map(x =>
    '<li><a href="#/take/' + encodeURIComponent(x.id) + '"><strong>' + e(x.title) + '</strong><span>' + e(md(x.date) + ' · ' + '★'.repeat(x.rating)) + '</span></a></li>').join('') + '</ul>' : '';
  out.push(section(3, 'liked', '가장 좋았던 녹음', (best.length ? big(best.length + '곡', '곡마다 분석으로 고른 1순위') + '<ul class="yr-list" data-yr-best>' + best.map(x =>
    '<li><a href="#/take/' + encodeURIComponent(x.id) + '"><strong>' + e(x.title) + '</strong><span>' + e([md(x.date), x.values].filter(Boolean).join(' · ')) + '</span>' + (x.reasons.length ? '<span>' + e(x.reasons.join(' · ')) + '</span>' : '') + '</a></li>').join('') + '</ul>' +
    '<p class="small muted">같은 곡의 ' + d.year + '년 녹음끼리 음정·흔들림·프레이즈를 견줘 골랐어요. 곡마다 어렵기가 달라서 다른 곡끼리는 견주지 않아요. 참고값이에요.</p>'
    : empty('같은 곡을 ' + d.year + '년에 두 번 넘게 분석한 녹음이 없어서 고르지 못했어요.')) +
    (lk.count ? (best.length ? '<details class="yr-more" data-yr-liked><summary>내가 별점 4개 이상 준 녹음 ' + lk.count + '개</summary>' + likedList + '</details>' : '<p class="gr-text">내가 별점 4개 이상 준 녹음 ' + lk.count + '개</p>' + likedList) : ''), '녹음 기준'));
  out.push(section(4, 'lessons', '레슨', lessonBody(ls, d.year)));
  const pairs = g.pairs || [];
  out.push(section(5, 'growth', '많이 는 것', g.rows.length ? (g.top ? big(g.top.title, '좋아진 곡 ' + g.top.better + '개 · 아쉬운 곡 ' + g.top.worse + '개') : big('비슷해요', '좋아진 곡과 아쉬운 곡이 비슷해요')) +
    '<ul class="yr-list yr-metrics">' + g.rows.map(x => '<li><strong>' + e(x.title) + '</strong><span>좋아짐 ' + x.better + ' · 비슷함 ' + x.similar + ' · 아쉬움 ' + x.worse + '</span></li>').join('') + '</ul>' +
    '<details class="yr-more" data-yr-pairs><summary>견준 곡 ' + pairs.length + '개</summary><ul class="yr-list">' + pairs.map(x => '<li><a href="#/growth-song/' + encodeURIComponent(x.songId) + '"><strong>' + e(x.title) + '</strong><span>' + e(md(x.first) + ' → ' + md(x.last)) + '</span></a></li>').join('') + '</ul></details>' +
    '<p class="small muted">' + d.year + '년 연초(1~3월) 녹음과 연말(10~12월) 녹음을 같은 곡끼리, 같은 방법으로 잰 결과예요. 두 때 모두 부른 곡만 셌어요. 참고값이에요.</p>'
    : empty('연초(1~3월)와 연말(10~12월)에 같은 곡을 같은 방법으로 잰 녹음이 없어서 비교하지 못했어요.'), '1~3월 → 10~12월'));
  const cs = new Set(s.concernIds || []);
  out.push(section(6, 'concerns', '아직 못 푼 고민', (d.concerns.length ? '<p class="gr-text">디렉션 기록에서 아직 ‘안정화’가 아닌 것이에요. 골라도 되고, 직접 써도 돼요.</p><div class="yr-chips" data-yr-concerns>' +
    d.concerns.map(x => chip('data-yr-concern', x.id, x.title, cs.has(x.id), x.statusName)).join('') + '</div>' : '') + area('concerns', s.concerns, '직접 적기 (예: 고음에서 턱에 힘이 들어가요)')));
  out.push(section(7, 'confident', '가장 자신 있는 곡', songPicker('confident', s.confident || [], d.songs), '5곡까지'));
  out.push(section(8, 'next', (d.year + 1) + '년에 하고 싶은 곡', songPicker('nextSongs', s.nextSongs || [], d.songs) + area('nextText', s.nextText, '목록에 없는 곡은 여기에 적어요', 2), '5곡까지'));
  out.push(section(9, 'plan', (d.year + 1) + '년 실천 계획', area('plan', s.plan, '위 기록을 보고 내년에 할 것', 4)));
  out.push(section(10, 'note', '나에게 해주고 싶은 말', area('note', s.note, '한 해 수고한 나에게', 3)));
  out.push('<div class="yr-save"><p class="yr-error" role="alert" data-yr-error></p><button type="button" class="btn block" data-yr-save>저장하기</button><p class="small muted">쓴 내용은 이 계정의 기록에 저장돼요. 다른 곳으로 보내지 않아요.</p></div>');
  return out.join('');
}

/* ---------- writing ---------- */
const MAX = J.YEAR_LIMITS || {songs:5, concerns:10};
function picked(host, key) { return [...host.querySelectorAll('[data-yr-pick="' + key + '"] [data-yr-song][aria-pressed="true"]')].map(b => b.dataset.yrSong); }
function paintLeft(host) {
  for (const box of host.querySelectorAll('[data-yr-pick]')) {
    const n = picked(host, box.dataset.yrPick).length;
    box.querySelector('[data-yr-left]').textContent = n ? n + '곡 골랐어요' + (n >= MAX.songs ? ' · 다 골랐어요' : '') : '';
  }
}
function input(host) {
  const out = {concernIds:[...host.querySelectorAll('[data-yr-concern][aria-pressed="true"]')].map(b => b.dataset.yrConcern), confident:picked(host, 'confident'), nextSongs:picked(host, 'nextSongs')};
  for (const t of host.querySelectorAll('[data-yr-text]')) out[t.dataset.yrText] = t.value;
  return out;
}
const touch = main => { dirty = true; main.dataset.dirty = '1'; };
function wire(main, host, year) {
  host.addEventListener('input', ev => { if (ev.target.matches('[data-yr-text]')) touch(main); });
  host.addEventListener('click', ev => {
    const view = ev.target.closest('[data-yr-lesson-view]');
    if (view) {
      const want = view.dataset.yrLessonView;
      host.querySelectorAll('[data-yr-lesson-view]').forEach(x => x.setAttribute('aria-pressed', String(x === view)));
      host.querySelectorAll('[data-yr-lesson]').forEach(x => { x.hidden = x.dataset.yrLesson !== want; });
      return;
    }
    const b = ev.target.closest('[data-yr-song],[data-yr-concern]');
    if (b) {
      const on = b.getAttribute('aria-pressed') === 'true', box = b.closest('[data-yr-pick]');
      const err = host.querySelector('[data-yr-error]');
      if (!on && box && picked(host, box.dataset.yrPick).length >= MAX.songs) { V.toast('곡은 ' + MAX.songs + '개까지 고를 수 있어요.'); return; }
      if (!on && b.dataset.yrConcern != null && host.querySelectorAll('[data-yr-concern][aria-pressed="true"]').length >= MAX.concerns) { V.toast('고민은 ' + MAX.concerns + '개까지 고를 수 있어요.'); return; }
      // The same song can be in two places on one list (shown and 더 보기): both follow.
      const sel = b.dataset.yrSong != null ? '[data-yr-song="' + CSS.escape(b.dataset.yrSong) + '"]' : '[data-yr-concern="' + CSS.escape(b.dataset.yrConcern) + '"]';
      (box || host).querySelectorAll(sel).forEach(x => x.setAttribute('aria-pressed', String(!on)));
      if (err) err.textContent = '';
      paintLeft(host); touch(main); return;
    }
    if (ev.target.closest('[data-yr-save]')) {
      const button = ev.target.closest('[data-yr-save]'), err = host.querySelector('[data-yr-error]');
      button.disabled = true; err.textContent = '';
      try {
        const values = input(host);
        J.normalizeYear(values).errors.forEach(x => { throw Error(x.message); });
        const ok = V.change(db => { J.saveYear(db, year, values); }, {silent:true});
        if (!ok) throw Error('저장하지 못했어요. 쓴 내용은 그대로 있어요. 다시 시도해 주세요.');
        dirty = false; delete main.dataset.dirty; V.toast('저장했어요.');
      } catch (error) { err.textContent = error.message; }
      finally { button.disabled = false; }
    }
  });
  paintLeft(host);
}
V.route('year-review', {title:r => yearOf(r) + ' 돌아보기', back:true, tab:'growth', noAutoRefresh:true,
  render:() => '<div class="gr yr" data-year-review><p class="muted">기록을 모으는 중…</p></div>',
  async mount(main, r) {
    const my = ++request, year = yearOf(r), host = main.querySelector('[data-year-review]');
    dirty = false;
    V.setGuard(() => dirty ? '저장하지 않은 내용이 있어요. 나갈까요?' : '');
    const items = await M.list().catch(() => M.cached?.() || []);
    if (my !== request || !host.isConnected) return;
    try { host.innerHTML = html(data(items, year), J.yearReview(V.db, year)); }
    catch (error) { console.error(error); host.innerHTML = '<p role="alert">돌아보기를 만들지 못했어요. 기록은 그대로예요.</p>'; return; }
    wire(main, host, year);
  },
  leave() { request++; dirty = false; V.setGuard(null); }
});
})();
