/* 손글씨 인식 돕기 — the browser half (window.VzipInkVision). The rules and numbers are app/ink-words-model.js.
 * Used by the score viewer (app/score-ink.js: 텍스트로 변환, 지적으로) and 필기를 지적으로 가져오기
 * (app/score-ink-points-bulk.js); they still ask before anything is sent, with confirmText().
 *  crop(rows, aspect)       one memo drawn black on white for recognition → {image, rect, width, height, glyphPx}
 *  pieces(rows, aspect)     the selection split into memos, each cropped → [{rows, image, rect, …}]
 *  prepare({songId, score, measures, pieces}) → {hints, lyrics: whether lyrics words go too, words: vocabulary}
 *  recognize(pieces, {hints, signal}) → {text, confidence, alternatives, parts:[{text, confidence, alternatives, image}], failed}
 *  decorate(panel, result, {songId}) the result sheet's extras: corrections to tap (혹시 '롱톤'?), other readings, the
 *                           pictures sent (when unsure), and 내 단어장 보기 · 지우기
 *  learn(before, after)     on save of an edited recognition: the corrected words into 내 단어장 (one VZ.change)
 * Nothing here writes on its own: learn and the 내 단어장 buttons run only from a tap. */
(() => {
'use strict';
const VZ = window.VZ, W = window.VzipInkWords, Ink = window.VzipScoreInk;
if (!VZ || !W || !Ink) return;
const esc = VZ.esc || (s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[c]));
const LYRICS_WAIT = 2500;

/* ---------- pictures ---------- */
function draw(rows, aspect, p) {
  const out = document.createElement('canvas'); out.width = p.width; out.height = p.height;
  const ctx = out.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, out.width, out.height);
  ctx.save(); ctx.scale(p.scale / 1000, p.scale / 1000); ctx.translate(-p.origin.x * 1000, -p.origin.y * 1000);
  ctx.strokeStyle = '#000'; ctx.globalAlpha = 1; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const s of W.drawable(rows)) {
    ctx.lineWidth = W.lineWidth(s, p) * 1000 / p.scale;
    ctx.stroke(new Path2D(s.smooth && Ink.smoothPath ? Ink.smoothPath(s.points, aspect) : Ink.path(s, aspect)));
  }
  ctx.restore();
  return out;
}
/** One memo as the picture that is sent: PNG, or JPEG when the PNG is too big; smaller when even that is too big. */
function crop(rows, aspect = 1.414) {
  for (const shrink of [1, 0.8, 0.64, 0.5]) {
    const p = W.plan(rows, aspect, {shrink});
    if (!p) throw Error('선택한 필기를 확인해 주세요.');
    const canvas = draw(rows, aspect, p), image = W.pick((type, q) => canvas.toDataURL(type, q));
    if (image) return {image, rect:p.rect, width:p.width, height:p.height, glyphPx:p.glyphPx};
  }
  throw Error('선택 영역이 너무 커요. 조금 작게 선택해 주세요.');
}
/** The selection as separate memos, each with its picture, in reading order. */
function pieces(rows, aspect = 1.414) {
  const memos = W.split(rows, aspect);
  if (!memos.length) throw Error('선택한 필기를 확인해 주세요.');
  return memos.map(m => ({rows:m.rows, ...crop(m.rows, aspect)}));
}

/* ---------- words and hints ---------- */
/** The sung lyrics of the converted score, per score (this app session): [{measure (printed number), lyric}].
 * A score without them is asked again after a minute (it may be converted meanwhile). */
const lyricCache = new Map();
function lyricEntry(score, songId) {
  const N = window.VzipScoreNotes, load = VZ.vocalRangeLoadScore;
  if (!score?.id || !N?.read || !load) return null;
  if (lyricCache.has(score.id)) return lyricCache.get(score.id);
  const ref = VZ.song?.(songId)?.vocalRange, partId = ref?.source === 'score' && ref.scoreId === score.id ? ref.partId || '' : '';
  const entry = {done:false, slow:false};
  entry.p = Promise.resolve().then(() => load(score)).then(r => {
    if (!r?.xml) return null;
    const events = N.read(r.xml, {partId})?.part?.events || [];
    return events.filter(e => e && e.lyric).map(e => ({measure:parseInt(e.measure, 10), lyric:String(e.lyric)}));
  }).catch(() => null).then(v => {
    entry.done = true;
    if (v === null) setTimeout(() => { if (lyricCache.get(score.id) === entry) lyricCache.delete(score.id); }, 60000);
    return v;
  });
  lyricCache.set(score.id, entry);
  while (lyricCache.size > 4) lyricCache.delete(lyricCache.keys().next().value);
  return entry;
}
/** The lyrics around measures {from, to} (one measure either side), ≤ the hint limit; '' without them. It waits
 * LYRICS_WAIT once per score for the file; when that was too slow, later questions do not wait for it again. */
async function nearLyrics(score, songId, m) {
  const from = Number(m?.from), to = Number(m?.to ?? m?.from);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return '';
  const entry = lyricEntry(score, songId);
  if (!entry || entry.slow && !entry.done) return '';
  let timer;
  const events = await Promise.race([entry.p, new Promise(r => { timer = setTimeout(() => { entry.slow = true; r(null); }, LYRICS_WAIT); })]).finally(() => clearTimeout(timer));
  if (!events?.length) return '';
  const lo = Math.min(from, to) - 1, hi = Math.max(from, to) + 1;
  const syl = events.filter(e => e.measure >= lo && e.measure <= hi).map(e => e.lyric);
  return syl.join(' ').replace(/-\s+/g, '').replace(/-$/, '').slice(0, W.T.HINT_LYRICS);
}
/** The vocabulary corrections are looked up in: 내 단어장, the lyrics near the measures and the song's typed lyrics
 * (on this device only), the vocal words. */
function vocabulary(songId, near = '') {
  const typed = String(VZ.song?.(songId)?.lyrics || '');
  return W.vocabulary({mine:W.words(VZ.db), lyrics:[...W.lyricWords(near), ...W.lyricWords(typed)]});
}
/** Before the question: what goes with the pictures. measures: {from, to} under the strokes, or empty. */
async function prepare({songId, score, measures} = {}) {
  let lyrics = '';
  try { lyrics = await nearLyrics(score, songId, measures); } catch { lyrics = ''; }
  const hints = W.hints({lyrics, mine:W.words(VZ.db)});
  return {hints, lyrics:!!hints.lyrics, near:lyrics};
}
/** The question before sending (텍스트로 변환 / 지적으로). */
function confirmText({pictures = 1, lyrics = false, marks = false} = {}) {
  return '선택한 손글씨 획만 필기 그림 ' + pictures + '장으로 Gemini·NVIDIA API에 보내 인식할까요? 글자를 맞히는 데 쓰도록 레슨 단어와 내 단어장' +
    (lyrics ? ', 이 마디 근처 가사 단어' : '') + '도 함께 보내요. 결과는 확인 후 저장할 수 있어요.' + (marks ? ' 악보 표기는 보내지 않아요.' : '');
}
/** The same for 필기를 지적으로 가져오기 (one picture per place). */
function bulkConfirmText({count, lyrics = false}) {
  return '손글씨 ' + count + '곳을 필기 그림 ' + count + '장으로 Gemini·NVIDIA API에 보내 인식할까요? 글자를 맞히는 데 쓰도록 레슨 단어와 내 단어장' +
    (lyrics ? ', 그 마디 근처 가사 단어' : '') + '도 함께 보내요. 결과는 확인 후 저장할 수 있어요.';
}

/* ---------- recognition ---------- */
/** Sends each memo (two at a time, as 필기를 지적으로 가져오기 does) and joins the answers in reading order. A memo
 * that fails is left out and counted; when all fail the first error is thrown. */
async function recognize(list, {hints, signal} = {}) {
  const parts = list.map(p => ({image:p.image, rect:p.rect, text:'', confidence:'low', alternatives:[]}));
  let next = 0, first = null;
  const worker = async () => {
    while (next < parts.length) {
      const i = next++;
      if (signal?.aborted) throw new DOMException('멈췄어요.', 'AbortError');
      try { Object.assign(parts[i], W.parse(await window.VzipR2.scoreVision('handwriting', parts[i].image, signal, hints))); }
      catch (e) { if (e?.name === 'AbortError' || signal?.aborted) throw e; parts[i].error = String(e?.message || e || '오류'); first ||= e; }
    }
  };
  await Promise.all(Array.from({length:Math.max(1, Math.min(W.T.CONCURRENCY, parts.length))}, worker));
  const failed = parts.filter(p => p.error).length;
  if (failed === parts.length) throw first || Error('인식하지 못했어요.');
  return {...W.combine(parts), parts, failed};
}

/* ---------- 내 단어장 ---------- */
function change(fn) { let out; const ok = VZ.change(db => { out = fn(db); }, {silent:true}); return ok === false ? undefined : out; }
/** On save (a tap): the words the person corrected go into 내 단어장. Returns the words added. */
function learn(before, after) {
  if (typeof before !== 'string' || typeof after !== 'string' || !W.corrected(before, after).length) return [];
  try { return change(db => W.learn(db, before, after)) || []; } catch { return []; }
}

/* ---------- the result sheet ---------- */
function host(panel) {
  let el = panel.querySelector('[data-ink-words]');
  if (!el) {
    el = document.createElement('div'); el.className = 'ink-words'; el.dataset.inkWords = '';
    (panel.querySelector('[data-ink-vision-text-label]') || panel.querySelector('textarea'))?.after(el);
  }
  return el;
}
/** The text with the doubtful words marked; each word is a button that selects it in the text field (one tap to fix). */
function marked(text, fixes) {
  const t = String(text || ''), out = [];
  let at = 0;
  for (const k of W.tokens(t)) {
    if (k.start > at) out.push(esc(t.slice(at, k.start)).replace(/\n/g, '<br>'));
    const doubt = fixes.some(f => f.start >= k.start && f.start < k.end);
    out.push('<button type="button" class="ink-word' + (doubt ? ' is-doubt' : '') + '" data-ink-word-at="' + k.start + '" data-ink-word-end="' + k.end + '"' +
      (doubt ? ' aria-label="' + esc('‘' + k.word + '’ 확인 필요 · 눌러서 고치기') + '"' : ' aria-label="' + esc('‘' + k.word + '’ 고치기') + '"') + '>' + (doubt ? '<mark>' + esc(k.word) + '</mark>' : esc(k.word)) + '</button>');
    at = k.end;
  }
  if (at < t.length) out.push(esc(t.slice(at)).replace(/\n/g, '<br>'));
  return out.join('');
}
function decorate(panel, result, {songId} = {}) {
  if (!panel) return;
  const el = host(panel), area = panel.querySelector('[data-ink-vision-text]');
  if (result?.mode !== 'handwriting' || !area) { el.hidden = true; el.replaceChildren(); return; }
  el.hidden = false;
  const unsure = result.confidence !== 'high', parts = Array.isArray(result.parts) ? result.parts : [];
  const vocab = vocabulary(songId, result.near || '');
  let open = false;
  const paint = () => {
    const text = area.value, fixes = W.suggest(text, vocab), mine = W.words(VZ.db);
    const alts = parts.flatMap((p, i) => (p.alternatives || []).map((a, j) => ({part:i, j, text:a, from:p.text}))).slice(0, 6);
    el.innerHTML =
      (unsure && parts.some(p => p.image) ? '<div class="ink-words-compare" data-ink-words-compare><small>보낸 필기 그림과 비교해 보세요</small><div class="ink-words-pics">' +
        parts.map((p, i) => p.image ? '<img src="' + esc(p.image) + '" alt="' + esc('보낸 필기 그림 ' + (i + 1)) + '" data-ink-words-pic>' : '').join('') + '</div></div>' : '') +
      (result.failed ? '<p class="ink-words-note" data-ink-words-failed>필기 그림 ' + parts.length + '장 중 ' + result.failed + '장은 인식하지 못했어요. 직접 적어 주세요.</p>' : '') +
      (unsure && text && fixes.length ? '<p class="ink-words-marked" data-ink-words-marked>' + marked(text, fixes) + '</p>' : '') +
      (fixes.length || alts.length ? '<div class="ink-words-chips" data-ink-words-chips>' +
        fixes.map((f, i) => '<button type="button" class="ink-chip" data-ink-word-fix="' + i + '">혹시 ‘' + esc(f.to) + '’?</button>').join('') +
        alts.map((a, i) => '<button type="button" class="ink-chip is-alt" data-ink-word-alt="' + i + '">다른 읽기: ' + esc(a.text) + '</button>').join('') + '</div>' : '') +
      '<p class="ink-words-note">고친 낱말은 저장할 때 내 단어장에 넣어, 다음 인식에 참고해요.</p>' +
      '<button type="button" class="ink-words-open" data-ink-words-open aria-expanded="' + open + '">내 단어장 보기 · 지우기 (' + mine.length + ')</button>' +
      '<div class="ink-words-list" data-ink-words-list' + (open ? '' : ' hidden') + '>' +
        (mine.length ? '<ul>' + mine.map((w, i) => '<li><span>' + esc(w) + '</span><button type="button" data-ink-words-remove="' + i + '" aria-label="' + esc('‘' + w + '’ 지우기') + '"><i class="ph ph-x" aria-hidden="true"></i></button></li>').join('') + '</ul>'
          : '<p class="ink-words-note">아직 단어가 없어요. 인식 결과를 고쳐서 저장하면 여기에 쌓여요.</p>') +
        '<form class="ink-words-add" data-ink-words-add><input type="text" maxlength="10" autocomplete="off" aria-label="내 단어장에 넣을 단어" placeholder="단어 넣기 (2–10글자)"><button type="submit">넣기</button></form>' +
      '</div>';
    el.querySelectorAll('[data-ink-word-fix]').forEach(b => b.onclick = () => { const f = fixes[Number(b.dataset.inkWordFix)]; if (!f) return; area.value = W.apply(area.value, f); paint(); });
    el.querySelectorAll('[data-ink-word-alt]').forEach(b => b.onclick = () => {
      const a = alts[Number(b.dataset.inkWordAlt)]; if (!a) return;
      const v = area.value;
      if (parts.length === 1) area.value = a.text;
      else if (a.from && v.includes(a.from)) area.value = v.replace(a.from, a.text);
      else area.value = v ? v + '\n' + a.text : a.text;
      // The reading it replaced becomes one of the others, so a second tap can bring it back.
      if (a.from) parts[a.part].alternatives = [...parts[a.part].alternatives.filter(x => x !== a.text), a.from];
      parts[a.part].text = a.text; paint();
    });
    el.querySelectorAll('[data-ink-word-at]').forEach(b => b.onclick = () => { area.focus(); area.setSelectionRange(Number(b.dataset.inkWordAt), Number(b.dataset.inkWordEnd)); });
    el.querySelector('[data-ink-words-open]').onclick = () => { open = !open; paint(); if (open) el.querySelector('[data-ink-words-list]')?.scrollIntoView?.({block:'nearest'}); };
    el.querySelectorAll('[data-ink-words-remove]').forEach(b => b.onclick = () => { const w = mine[Number(b.dataset.inkWordsRemove)]; if (w && change(db => W.removeWord(db, w))) { open = true; paint(); } });
    el.querySelector('[data-ink-words-add]').onsubmit = e => {
      e.preventDefault(); const input = e.target.querySelector('input'), w = W.cleanWord(input.value);
      if (!w) { input.setCustomValidity?.('2–10글자 낱말만 넣을 수 있어요.'); input.reportValidity?.(); return; }
      if (change(db => W.addWord(db, w))) { open = true; paint(); el.querySelector('[data-ink-words-add] input')?.focus(); }
      else { input.value = ''; }
    };
    el.querySelector('[data-ink-words-add] input').oninput = e => e.target.setCustomValidity?.('');
  };
  area.oninput = () => { clearTimeout(area._inkWords); area._inkWords = setTimeout(paint, 250); };
  paint();
}

window.VzipInkVision = {crop, pieces, prepare, confirmText, bulkConfirmText, recognize, vocabulary, decorate, learn, nearLyrics};
})();
