/* 무엇이 달라졌나 — the top of 성장 › 결과 리포트: only changes that are comparable, each with its basis and a way to
 * listen. Pure (no DOM, no storage; also loaded by the Node tests). The card is app/growth-changes-ui.js.
 *
 *   1. 들어 본 평가     the listening verdicts (app/listen-verdict-model.js), newest first, quoted as the person's judgement.
 *   2. 같은 곡 같은 방법  per song, the first and the latest reliable take MEASURED THE SAME WAY — both 녹음 그대로, both MR
 *                      빼고 (analysis.confidence.mrRemoved) or both AI 분리 (confidence.aiSeparated), the way
 *                      app/overall-growth-model.js methodOf reads it — and of the same analysis version, on different days.
 *                      The method is the one of the song's latest reliable take; earlier takes measured another way are
 *                      never paired with it (the song is listed under 비교할 수 없어 뺀 것 with the two methods and the take
 *                      to measure again with the MR removed: remeasure). The pair
 *                      is compared by app/growth-metrics-model.js comparePair (the 결과 리포트 rules, 판정 보류 included).
 *   3. 같은 연습        발성 정밀 측정 results (app/precision-session-model.js tasks): per task · vowel · loudness, the latest
 *                      result and the earliest result of an earlier day that app/precision-report-model.js compare calls
 *                      comparable. Without any result: an invitation instead.
 *   4. 음역            처음·지금 of app/growth-range-model.js, only when both windows hold enough recordings.
 * Numbers are observations ("흔들림이 줄었어요"), never a verdict on skill.
 * A period ({from, to}, build/songChange/taskChanges) turns 처음·최근 into 지난 기간·이번 기간: the latest take of the
 * period against the latest comparable take before it, same song, same method and version; verdicts of the period only. */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const api = factory(node ? require('./growth-metrics-model.js') : root.VzipGrowthMetrics,
    node ? require('./overall-growth-model.js') : root.VzipOverallGrowth, node ? require('./listen-verdict-model.js') : root.VzipListenVerdict);
  if (node) module.exports = api; else root.VzipGrowthChanges = api;
})(typeof self !== 'undefined' ? self : globalThis, (G, O, L) => {
'use strict';
const methodOf = a => O?.methodOf ? O.methodOf(a) : a?.confidence?.aiSeparated ? 'aiSeparated' : a?.confidence?.mrRemoved ? 'mrRemoved' : 'asRecorded';
/** How a take was measured, as said after it: "MR 빼고 잰 녹음". */
const METHOD = {asRecorded:'녹음 그대로', mrRemoved:'MR 빼고', aiSeparated:'AI 분리 후'};
const measured = m => METHOD[m] + ' 잰';
/** What each method means, said where a pair measured two ways is left out and one of them is AI 분리 후. */
const METHOD_HELP = {asRecorded:'녹음 그대로: 반주가 섞인 녹음을 그대로 잰 것', mrRemoved:'MR 빼고: 곡에 올린 MR 파일로 반주를 빼고 잰 것',
  aiSeparated:'AI 분리 후: AI가 목소리만 따로 떼어 낸 뒤 잰 것'};
/**
 * Two takes measured different ways ({id, method, label}): the one to measure again with the song's MR removed — the
 * one that is not MR 빼고 (MR removal is the method the person controls: an MR file on the song). null when neither
 * is MR 빼고 (녹음 그대로 vs AI 분리 후) or both are measured the same way.
 */
function remeasure(x, y) {
  if (!x?.id || !y?.id || x.method === y.method) return null;
  return x.method === 'mrRemoved' ? y : y.method === 'mrRemoved' ? x : null;
}
/** Said in a basis when a take not measured with the MR removed is compared through its second measurement. */
const VIA_ALT = '(MR 빼고 따로 잰 결과로 견줌)';
/**
 * Two takes measured differently where the one that is not MR 빼고 has a trusted second measurement with the MR
 * removed (analysis.mrAlt, app/mr-reanalyze.js; given on the take as `alt` by the screen, which checks it with the
 * growth `ok` rule) of the other's analysis version: the pair with that measurement in its place — for this pair only.
 * → [x', y', 'first' | 'second'] or null.
 */
function viaAlt(x, y) {
  const mx = methodOf(x.a), my = methodOf(y.a), v = t => t.a?.v ?? null;
  if (mx === my) return null;
  if (my === 'mrRemoved' && x.alt?.metrics && (x.alt.v ?? null) === v(y)) return [{...x, a:x.alt}, y, 'first'];
  if (mx === 'mrRemoved' && y.alt?.metrics && (y.alt.v ?? null) === v(x)) return [x, {...y, a:y.alt}, 'second'];
  return null;
}
const ARROW = ' → ';

/* ---------- 2. 같은 곡 같은 방법 ---------- */
/** One measure's change in plain words. [decreased, increased, similar] per measure; range is said as notes. */
const OBS = {
  intonation:['가까운 반음과의 차이가 줄었어요', '가까운 반음과의 차이가 커졌어요', '가까운 반음과의 차이는 비슷해요'],
  stability:['지속음 흔들림이 줄었어요', '지속음 흔들림이 커졌어요', '지속음 흔들림은 비슷해요'],
  phrase:['같은 프레이즈를 더 짧게 이어 불렀어요', '같은 프레이즈를 더 길게 이어 불렀어요', '같은 프레이즈 길이는 비슷해요'],
  high:['고음 구간 흔들림이 줄었어요', '고음 구간 흔들림이 커졌어요', '고음 구간 흔들림은 비슷해요']
};
const SHOWN = ['intonation', 'stability', 'phrase', 'high', 'range'];
/** What each measure is called in a "비슷해요" line that gathers the unchanged ones. */
const NAME = {intonation:'가까운 반음과의 차이', stability:'지속음 흔들림', phrase:'같은 프레이즈 길이', high:'고음 구간 흔들림', range:'안정 최고음'};
function observation(x) {
  if (x.id === 'range') return {id:'range', name:NAME.range, text:x.delta ? '안정 최고음 ' + x.before + ARROW + x.after : '안정 최고음은 같아요 (' + x.after + ')', numbers:x.delta ? '' : x.after, similar:!x.delta};
  const words = OBS[x.id];
  if (!words) return null;
  const numbers = x.id === 'high' ? x.zone + ' · ' + G.fmt('high', x.before) + ARROW + G.fmt('high', x.after) : G.fmt(x.id, x.before) + ARROW + G.fmt(x.id, x.after);
  if (x.state === 'mixed') return {id:x.id, name:NAME[x.id], text:x.id === 'high' ? '고음 구간의 흔들림과 유지 시간이 서로 다르게 변했어요' : '구간마다 다르게 변했어요', numbers, similar:false};
  const similar = x.state === 'similar' || (x.state === 'changed' && x.judged === 'similar') || !x.delta;
  // 'changed' (one side measured with the MR removed or after AI separation): the direction is shown as a reference only.
  return {id:x.id, name:NAME[x.id], text:(similar ? words[2] : words[x.delta < 0 ? 0 : 1]) + (x.state === 'changed' ? ' (참고)' : ''), numbers, similar,
    basis:x.basis === 'phrases' && x.matched ? '같은 프레이즈 ' + x.matched + '개' : x.basis === 'whole' ? '녹음 전체' : ''};
}
/**
 * A period {from, to} ('YYYY-MM-DD', both included; `to` may be left open) or null when none is given. Without `from`
 * there is no "before the period", so no period applies.
 */
const periodOf = p => p && /^\d{4}-\d{2}-\d{2}$/.test(String(p.from || '')) ? {from:p.from, to:/^\d{4}-\d{2}-\d{2}$/.test(String(p.to || '')) ? p.to : ''} : null;
const within = (d, p) => !!d && d >= p.from && (!p.to || d <= p.to);
/** Said where a song has a take in the period but none measured before it. */
const NO_PREVIOUS = '이 기간 전에 분석한 같은 곡 녹음이 없어요 · 지난 기간 녹음과 견줘요';
/**
 * One song. takes: the song's analysed takes [{id, a, date, created, ok}] (app/growth-dataset.js take shape, verdict rule).
 * → {item} with the pair and its observations, or {excluded} with the reason. null when nothing was measured.
 *
 * period {from, to} (optional): the pair is the latest reliable take IN the period and the latest take BEFORE `from`
 * (the previous period) measured the same way and with the same analysis version — or, as without a period, one that
 * pairs through a measurement with the MR removed (viaAlt). null when the song has no measured take in the period.
 * Without a period: the first and the latest (처음·최근), as it always was.
 */
function songChange({songId, title = '', takes = [], reference = null, period = null}) {
  const p = periodOf(period);
  const measuredTakes = takes.filter(t => t?.a?.metrics);
  if (p && !measuredTakes.some(t => within(t.date, p))) return null;
  if (!measuredTakes.length) return null;
  const reliableTakes = measuredTakes.filter(t => t.ok && t.date).slice().sort(G.takeOrder);
  const list = p ? reliableTakes.filter(t => within(t.date, p)) : reliableTakes;
  const out = reason => ({excluded:{kind:'song', songId, title, ...reason, ...(p ? {period:p} : {})}});
  if (!list.length) return out({reason:'confidence', text:G.holdText('confidence')});
  const last = list.at(-1), method = methodOf(last.a);
  // Candidates for the earlier take: without a period every earlier day, earliest first (처음); with one, the takes of
  // the previous period, LATEST first (the take just before the period).
  const earlier = p ? reliableTakes.filter(t => t.date < p.from).reverse() : list.filter(t => t.date < last.date);
  const same = earlier.filter(t => methodOf(t.a) === method);
  if (!earlier.length) {
    if (p) return out({reason:'no-previous', text:NO_PREVIOUS});
    // A measured take of another day that is not trusted is why there is no pair: the reason every screen gives
    // (pickPair, app/growth-metrics-model.js) — never "다른 날 다시 부른 녹음이 필요해요" beside it (2026-12-11).
    const why = measuredTakes.some(t => !t.ok && t.date && t.date !== last.date) ? 'confidence' : list.length > 1 ? 'same-day' : 'no-pair';
    return out({reason:why, text:G.holdText(why)});
  }
  let alt = null;
  if (!same.length) {
    // The first candidate that pairs with the latest through a measurement with the MR removed kept next to one.
    for (const t of earlier) if ((alt = viaAlt(t, last))) break;
  }
  if (!same.length && !alt) {
    const other = methodOf(earlier[0].a), [l1, l2] = L.dayLabels(earlier[0].date, last.date);
    return out({reason:'method-mixed', method, other,
      remeasure:remeasure({id:earlier[0].id, method:other, label:l1}, {id:last.id, method, label:l2}),
      text:'최근 녹음은 ' + METHOD[method] + ', 그 전 녹음은 ' + METHOD[other] + ' 잰 것이라 비교하지 않아요 · 같은 방법으로 잰 녹음끼리만 비교해요'});
  }
  const first = alt ? alt[0] : same.find(t => t.a.v === last.a.v), latest = alt ? alt[1] : last, pairMethod = alt ? 'mrRemoved' : method;
  if (!first) return out({reason:'version-mixed', text:G.holdText('version-mixed')});
  const report = G.comparePair(first, latest, {reference});
  const changes = SHOWN.map(id => report[id]).filter(x => x && x.state !== 'hold').map(observation).filter(Boolean);
  if (!changes.length) {
    const held = SHOWN.map(id => report[id]).find(x => x?.state === 'hold');
    return out({reason:'held', text:G.holdText(held?.reason)});
  }
  const [from, to] = L.dayLabels(first.date, last.date);
  if (p) {
    // How many takes of the period were measured this way (with this version): the latest of them is compared.
    const count = alt ? 1 : list.filter(t => methodOf(t.a) === method && t.a.v === last.a.v).length;
    return {item:{kind:'song', songId, title, method:pairMethod, count, firstId:first.id, lastId:last.id, firstDate:first.date, lastDate:last.date, changes,
      period:p, ...(alt ? {viaAlt:alt[2]} : {}),
      basis:'같은 곡 ' + title + ' · ' + measured(pairMethod) + ' 녹음 · 지난 기간 마지막 녹음과 이번 기간 ' + (count > 1 ? '녹음 ' + count + '개 중 ' : '') + '마지막 녹음' +
        (alt ? ' ' + VIA_ALT : '') + ' · ' + from + ARROW + to}};
  }
  const count = alt ? 2 : list.filter(t => methodOf(t.a) === method && t.a.v === last.a.v).length;
  return {item:{kind:'song', songId, title, method:pairMethod, count, firstId:first.id, lastId:last.id, firstDate:first.date, lastDate:last.date, changes,
    ...(alt ? {viaAlt:alt[2]} : {}),
    basis:'같은 곡 ' + title + ' · ' + measured(pairMethod) + ' 녹음 ' + (count > 2 ? count + '개 중 처음·최근' : '2개') + (alt ? ' ' + VIA_ALT : '') + ' · ' + from + ARROW + to}};
}

/* ---------- 3. 같은 연습 (발성 정밀 측정) ---------- */
const PRECISION_REASON = {
  'version-mismatch':'분석 버전이 달라요', 'task-mismatch-or-missing':'연습이 달라요', 'vowel-mismatch-or-missing':'모음이 달라요',
  'environment-mismatch-or-missing':'녹음 환경이 달라요', 'loudness-mismatch-or-missing':'음량 단계가 달라요', 'owner-mismatch-or-missing':'다른 계정의 결과예요',
  'source-not-clean':'반주 없는 목소리인지 확인되지 않았어요', 'parameters-mismatch':'측정 설정이 달라요', 'scope-mismatch':'잰 구간 길이가 달라요',
  'pitch-mismatch-or-missing':'부른 음높이가 반음 넘게 달라요', 'level-mismatch-or-missing':'소리 크기가 달라요'
};
// The order in which a task's measured changes are shown (at most two per task).
const PRECISION_ORDER = ['stability', 'sustainDuration', 'drift', 'loudnessConsistency', 'hnr', 'cpp', 'jitter', 'shimmer', 'tilt', 'centroid', 'rolloff', 'alpha', 'h1h2'];   // f0 and rms are what makes two results comparable, not a change
const NAMES = {a:'아', e:'에', i:'이', o:'오', u:'우', soft:'여리게', normal:'보통', loud:'조금 강하게'};
const pdate = r => /^\d{4}-\d{2}-\d{2}$/.test(r?.recordedDate || '') ? r.recordedDate : String(r?.analyzedAt || '').slice(0, 10);
const round = v => Number(Number(v).toPrecision(3));
/**
 * results: 발성 정밀 측정 result objects (record.result). compare: VzipPrecisionReport.compare; labels: its LABELS;
 * groups: VzipPrecisionSession.GROUPS (task titles). → {items, excluded}.
 * period {from, to} (optional): the latest result IN the period against the latest comparable result before `from`;
 * a task not measured in the period is left out without a word. Without a period: the earliest comparable of an
 * earlier day against the latest, as it always was.
 */
function taskChanges(results, {compare, labels = {}, groups = []} = {}, period = null) {
  const items = [], excluded = [], p = periodOf(period);
  if (typeof compare !== 'function') return {items, excluded};
  const byKey = new Map();
  for (const r of results || []) {
    const c = r?.context;
    if (!c?.task || c.task === 'song' || c.task === 'unknown' || !r.metrics || !pdate(r)) continue;
    const key = [c.task, c.vowel || '', c.loudness || ''].join('|'), rows = byKey.get(key) || [];
    rows.push(r); byKey.set(key, rows);
  }
  for (const [key, rows] of byKey) {
    const [task, vowel, loudness] = key.split('|'), g = groups.find(x => x.task === task);
    const title = (g?.title || task) + (task === 'vowel' && NAMES[vowel] ? ' · ' + NAMES[vowel] : '') + (task === 'level' && NAMES[loudness] ? ' · ' + NAMES[loudness] : '');
    const all = rows.slice().sort((x, y) => pdate(x).localeCompare(pdate(y)) || String(x.analyzedAt || '').localeCompare(String(y.analyzedAt || '')));
    const sorted = p ? all.filter(r => within(pdate(r), p)) : all;
    if (!sorted.length) continue;
    const last = sorted.at(-1), earlier = p ? all.filter(r => pdate(r) < p.from).reverse() : sorted.filter(r => pdate(r) < pdate(last));
    if (!earlier.length) { excluded.push({kind:'task', key, title, reason:p ? 'no-previous' : 'one-day', text:p ? '이 기간 전에 잰 같은 연습이 없어요' : '다른 날 잰 같은 연습이 아직 없어요'}); continue; }
    const first = earlier.find(r => compare(r, last).state === 'comparable');
    if (!first) {
      const why = [...new Set(compare(earlier[0], last).reasons || [])].map(x => PRECISION_REASON[x]).filter(Boolean);
      excluded.push({kind:'task', key, title, reason:'withheld', text:(why.length ? why.slice(0, 2).join(' · ') : '조건이 같은지 확인할 수 없어요') + ' · 조건이 같은 측정끼리만 비교해요'});
      continue;
    }
    const pair = compare(first, last);
    const changes = PRECISION_ORDER.map(k => [k, pair.metrics?.[k]]).filter(([, m]) => m && m.state === 'measured' && Number.isFinite(m.delta)).slice(0, 2)
      .map(([k, m]) => ({key:k, label:labels[k] || k, text:(labels[k] || k) + ' ' + round(m.before) + ARROW + round(m.after) + (m.unit ? ' ' + m.unit : '')}));
    if (!changes.length) { excluded.push({kind:'task', key, title, reason:'no-metric', text:'두 측정에 함께 잰 값이 없어요'}); continue; }
    const [from, to] = L.dayLabels(pdate(first), pdate(last));
    items.push({kind:'task', key, title, firstDate:pdate(first), lastDate:pdate(last), changes,
      basis:'같은 연습 ' + title + ' · 같은 모음·음량·환경 · ' + from + ARROW + to});
  }
  return {items, excluded};
}

/* ---------- 4. 음역 ---------- */
/** compare: VzipGrowthRange.build(…).compare; text: VzipGrowthRange.compareText. Shown only with both windows enough. */
function rangeChange(compare, text = () => '') {
  if (!compare || compare.state === 'none') return {item:null, excluded:null};
  const ok = compare.state === 'ok' && compare.first?.enough && compare.now?.enough;
  if (ok) return {item:{kind:'range', text:text(compare),
    basis:'음역 처음·지금 · 처음 ' + compare.first.period + ' 녹음 ' + compare.first.n + '개 · 지금 ' + compare.now.period + ' 녹음 ' + compare.now.n + '개'}, excluded:null};
  return {item:null, excluded:{kind:'range', title:'음역 처음·지금', reason:compare.state === 'ok' ? 'small' : 'short',
    text:compare.state === 'ok' ? '한쪽 기간의 녹음이 3개보다 적어요' : text(compare)}};
}

/* ---------- the card ---------- */
/**
 * A listening verdict belongs to a period when it was made in it (judgedDate) or its later take is from it
 * (secondDate). Every verdict belongs when there is no period.
 */
function verdictInPeriod(v, period) {
  const p = periodOf(period);
  return !p || within(String(v?.judgedDate || '').slice(0, 10), p) || within(String(v?.secondDate || '').slice(0, 10), p);
}
/**
 * verdicts: VzipListenVerdict.list(db); songs: [{songId, title, takes, reference}]; precision: null (not read) or the
 * result objects; range: {compare, text}. → {verdicts, songs, tasks, invite, range, excluded}.
 * period {from, to} (optional): songs and tasks compare the latest of the period with the previous period (songChange,
 * taskChanges) and only the verdicts of the period are listed (verdictInPeriod). 음역 (range) is not narrowed: it is
 * always 처음·지금. Without a period everything is as it always was.
 */
function build({verdicts = [], songs = [], precision = null, precisionApi = {}, range = null, titleOf = () => '', period = null} = {}) {
  const excluded = [], p = periodOf(period);
  const songItems = [];
  for (const s of songs) { const r = songChange(p ? {...s, period:p} : s); if (!r) continue; if (r.item) songItems.push(r.item); else excluded.push(r.excluded); }
  // Most recently sung first.
  songItems.sort((a, b) => b.lastDate.localeCompare(a.lastDate) || a.title.localeCompare(b.title));
  const t = Array.isArray(precision) ? taskChanges(precision, precisionApi, p) : {items:[], excluded:[]};
  excluded.push(...t.excluded);
  const r = range ? rangeChange(range.compare, range.text) : {item:null, excluded:null};
  if (r.excluded) excluded.push(r.excluded);
  const verdictItems = verdicts.filter(v => verdictInPeriod(v, p)).map(v => ({kind:'verdict', id:v.id, songId:v.songId, title:titleOf(v.songId) || '삭제된 곡', who:L.who(v), judge:v.judge,
    overall:L.overallText(v), tags:L.tagsText(v), memo:v.memo || '', firstId:v.firstId || '', secondId:v.secondId || '', firstDate:v.firstDate, secondDate:v.secondDate, verdict:v}));
  return {verdicts:verdictItems, songs:songItems, tasks:t.items, invite:Array.isArray(precision) && !precision.length, range:r.item, excluded,
    ...(p ? {period:p} : {})};
}
return {METHOD, METHOD_HELP, VIA_ALT, NO_PREVIOUS, remeasure, viaAlt, OBS, NAME, PRECISION_REASON, methodOf, observation, periodOf, verdictInPeriod,
  songChange, taskChanges, rangeChange, build};
});
