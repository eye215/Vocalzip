/* 앱 사용법 9장 (docs/planner/12-처음안내-사용법-사양.md, Part C) — pure model: no DOM, storage or network; also loaded by
 * the Node tests (tests/tutorial-model.test.cjs). The screens are app/tutorial.js (VZ.tutorial).
 *
 * EVERY NUMBER ON A CARD IS READ FROM THE APP'S OWN CODE, never typed here:
 *   app/metric-help.js   HELP (the ⓘ sheets: 음정 ±10/±20/±25 cent, 흔들림 ±5~8/±12 cent, 측정 신뢰도 10초 …)
 *   app/levels-model.js  POINTS, LEVELS / levelStart, RULES (days, keepDays, calibrationTimes, comfortSeconds), SKILLS,
 *                        STEPS, EASE
 *   app/daily-set-model.js GROUPS, VOICE, SONG, NEXT_MAX, CATALOG, adapt(), restToday(), PERFORMANCE_DAYS, APPLY_TASKS
 *   app/issue-model.js   STATUSES, RESULTS, SOURCES, MIN_TRIALS
 *   app/condition-model.js FACES
 * Each card lists the numbers it uses in `vals`; the test fails when a card shows a number that is not one of them, and
 * builds the course from changed models to prove the words follow the code.
 * The chapters describe the app as it is on this branch (lesson issues, 다이어리, 기본기 기준 맞추기). A thing the app does
 * not do is not on a card.
 *
 * WHERE PROGRESS IS KEPT — no new list: ONE practicePlans row, written only when the person really did a chapter's
 * "직접 해 보기" (the recording, the set, the route … the check of that chapter below):
 *   {id:'tutorial', kind:'tutorial', done:{<chapter n>:<ISO time>}}
 * Other fields of that row (written by a newer app) are kept. Viewing cards writes nothing. */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const req = (path, name) => { try { return node ? require(path) : root[name]; } catch { return null; } };
  const deps = () => ({help:req('./metric-help.js', 'VzipMetricHelp')?.HELP, levels:req('./levels-model.js', 'VzipLevels'),
    daily:req('./daily-set-model.js', 'VzipDailySet'), issue:req('./issue-model.js', 'VzipIssueModel'), condition:req('./condition-model.js', 'VzipCondition'),
    onboarding:req('./onboarding-model.js', 'VzipOnboardingModel')});
  const api = factory(deps);
  if (node) module.exports = api; else root.VzipTutorial = api;
})(typeof self !== 'undefined' ? self : globalThis, deps => {
'use strict';
const ROW_ID = 'tutorial', ROW_KIND = 'tutorial';
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const list = v => Array.isArray(v) ? v : [];
const live = (db, key) => { const gone = new Set(list(db?.deleted?.[key]).map(String)); return list(db?.[key]).filter(x => isObj(x) && !gone.has(String(x.id))); };
const fail = m => { throw Error('앱 사용법: ' + m); };
/** Numbers written in a text, as strings ("±5~8 cent" → ['5', '8']). */
const numbersIn = text => String(text).match(/\d+(?:\.\d+)?/g) || [];
/** The first number a pattern finds in a model's own text (e.g. "10초 이상" in HELP.reliable.what); throws when the model's
 * wording moved, so a test fails instead of a card going quiet. */
const pick = (text, re, what) => { const m = String(text || '').match(re); if (!m) fail(what + '을(를) 모델 문장에서 찾지 못했어요'); return Number(m[1]); };

/** One card: {title, lines:[…], art:{kind, …}, vals:[numbers it may show]}. vals are filled from the model values used. */
const card = (title, lines, art, vals = []) => ({title, lines:lines.filter(Boolean), art, vals:[...new Set(vals.flat(Infinity).map(v => String(v)))]});

/**
 * The nine chapters. src (for tests): {help, levels, daily, issue, condition} — the models; each defaults to the app's.
 * Returns [{n, id, title, minutes, lead, cards, try:{label, text, go, target:{sel, root?}, done:{kind, …}}}].
 */
function build(src = {}) {
  const d = deps(), H = src.help || d.help, L = src.levels || d.levels, D = src.daily || d.daily, I = src.issue || d.issue, C = src.condition || d.condition, O = src.onboarding || d.onboarding;
  if (!H || !L || !D || !I || !C) fail('모델을 불러오지 못했어요');
  const P = L.POINTS, R = L.RULES, S = L.SKILLS, E = L.EASE;

  /* ---- 1. 녹음하고 결과 읽기 ---- */
  const into = H.into.read, wob = H.wob.read, reliableSec = pick(H.reliable.what, /(\d+)초 이상/, '측정 신뢰도 시간');
  const ch1 = {n:1, id:'record', title:'녹음하고 결과 읽기', minutes:2, lead:'녹음 한 번으로 무엇을 재는지, 숫자를 어떻게 읽는지 봐요.',
    cards:[
      card('녹음은 버튼 하나', ['어느 탭에서든 아래 보라색 마이크 버튼을 눌러 녹음해요.', '곡을 고르고 녹음하면 그 곡에 붙어요. 녹음은 먼저 이 기기에 저장돼요.'], {kind:'icon', icon:'microphone'}),
      card('분석은 저절로', ['앱을 켜 두면 아직 재지 않은 녹음을 하나씩 이 기기에서 분석해요. 설정 › 분석에서 끌 수 있어요.',
        '노래한 시간이 ' + reliableSec + '초보다 짧거나 반주에 묻힌 녹음은 흐리게 보이고 비교에서 빠져요.'], {kind:'icon', icon:'waveform'}, [reliableSec]),
      card('음정 오차 읽기', [H.into.what, ...into], {kind:'ruler', unit:'cent', marks:into.map(line => ({v:Math.max(...numbersIn(line.split(':')[0]).map(Number)), text:line.split(':')[1]?.trim() || line}))},
        [H.into.what, ...into].map(numbersIn)),
      card('흔들림 읽기', [H.wob.what, ...wob], {kind:'ruler', unit:'cent', marks:wob.map(line => ({v:Math.max(...numbersIn(line.split(':')[0]).map(Number)), text:line.split(':')[1]?.trim() || line}))},
        [H.wob.what, ...wob].map(numbersIn)),
      card('편한 음역은 “이 노래 기준”', [H.range.note, '그래서 녹음 한 개의 음역은 “이 노래 기준”으로 읽어요. 여러 곡을 녹음할수록 넓어져요.'], {kind:'icon', icon:'arrows-vertical'}, numbersIn(H.range.note))
    ],
    mine:true,
    try:{label:'녹음해 보기', text:'이 버튼을 눌러 한 소절만 불러 보세요. 녹음을 저장하면 1장이 끝나요.', go:'#/home', target:{sel:'.vz-floating-record', root:'home'}, done:{kind:'media'}}};

  /* ---- 2. 오늘의 연습 하는 법 ---- */
  const G = D.GROUPS, mic = D.CATALOG.filter(e => list(e.measure).length), mum = D.exercise('voice-mum');
  // “멈” 롱톤: the hold at each step, from adapt() itself (no number of the rule is typed here).
  const holdAt = s => D.adapt(mum, () => s).hold, growStep = [1, 2, 3, 4, 5].find(s => holdAt(s) !== holdAt(0));
  const follow = D.exercise('ear-follow'), easyTol = D.adapt(follow, () => 0).tolerance, fullTol = D.adapt(follow, () => E.below).tolerance;
  const ch2 = {n:2, id:'daily', title:'오늘의 연습 하는 법', minutes:2, lead:'오늘 화면의 오늘의 연습이 무엇을, 어떤 순서로, 왜 고르는지 봐요.',
    cards:[
      card('순서에는 이유가 있어요', ['① ' + D.VOICE.title + ': ' + D.VOICE.line + '.', '② 기본기 ' + G.length + '갈래: ' + G.map(g => g.title).join(' → ') + '.', '③ 내 목표: 오늘 정한 목표와 반복 목표.',
        '④ 숙제 · 레슨 지적: 몸과 목을 푼 뒤에, 최대 ' + D.NEXT_MAX + '개.', '⑤ ' + D.SONG.title + ': ' + D.SONG.line + '.'],
        {kind:'steps', items:[D.VOICE.title, '기본기 ' + G.length + '갈래', '내 목표', '숙제 · 레슨 지적', D.SONG.title]}, [G.length, D.NEXT_MAX, numbersIn(D.VOICE.line), numbersIn(D.SONG.line)]),
      card('운동이 스스로 재요', ['마이크가 듣는 운동 ' + mic.length + '가지는 끝나면 숫자를 남겨요. 예: ' + mum.title + '은 음이 얼마나 흔들렸는지.', '기본기 칸은 이 숫자로만 차요. 마이크를 쓰지 않으면 시간만 남아요.'],
        {kind:'icon', icon:'gauge'}, [mic.length]),
      card('편집과 고르기', ['편집: 오늘 할 순서를 바꾸거나 오늘만 빼요.', '고르기: 갈래마다 켤 운동을 정해요. 꺼 둔 갈래는 세트에 나오지 않아요.', '시작하면 한 단계씩 안내하고, 끝나면 한 번에 저장해요.'],
        {kind:'icon', icon:'list-checks'}),
      card('매일 고르는 기준은 내 기록', ['갈래마다 켜 둔 운동이 날짜에 따라 돌아가며 나와요.', '기본기 추천: 다음 단계에 가장 가까운 영역, 아직 재지 않은 영역, 가장 오래 재지 않은 영역 순으로 그 운동이 자리를 차지해요.',
        '내 로드맵(녹음이 보여 준 고칠 점)이 있으면 그 운동이 먼저 나와요.'], {kind:'icon', icon:'compass'}),
      card('난이도는 기록과 단계에 맞춰', ['연습 난이도는 기록과 단계에 맞춰 바뀌어요.', '예: ' + mum.title + '은 ' + holdAt(0) + '초에서, 지속음 ' + growStep + '단계부터 ' + holdAt(growStep) + '초가 돼요.',
        '어느 영역이든 ' + E.below + '단계에 오르기 전에는 음을 지키는 운동의 허용 폭이 ±' + easyTol + ' cent로 넉넉하고, 그 뒤로는 ±' + fullTol + ' cent예요.'],
        {kind:'icon', icon:'trend-up'}, [holdAt(0), growStep, holdAt(growStep), E.below, easyTol, fullTol])
    ],
    try:{label:'오늘의 연습 시작해 보기', text:'첫 칸을 눌러 오늘의 연습을 시작해 보세요. 시작하면 2장이 끝나요.', go:'#/home', target:{sel:'[data-set-go]', root:'home'}, done:{kind:'set'}}};

  /* ---- 3. 레벨과 기본기 8가지 ---- */
  const lv = [2, 3].map(n => ({n, at:L.levelStart(n)})), top = L.LEVELS.at(-1);
  const ch3 = {n:3, id:'levels', title:'레벨과 기본기 ' + S.length + '가지', minutes:2, lead:'레벨은 꾸준함, 기본기 칸은 마이크로 잰 실력이에요. 둘은 섞이지 않아요.',
    cards:[
      card('레벨 점수는 꾸준함', ['오늘의 연습 세트 끝까지 ' + P.set + '점, 세트 시작만 ' + P.setStarted + '점.', '레슨 지적 체크 ' + P.pointRun + '점 + 지켰어요 하나에 ' + P.pointKept + '점 (최대 ' + P.pointKeptMax + '점).',
        '직접 남긴 연습 기록 ' + P.record + '점, 보이스 체크 ' + P.voiceCheck + '점, 곡 녹음 ' + P.recording + '점 (몇 개든 하루 한 번).', '하루 최대 ' + P.dayCap + '점. 연습 시간과 녹음 길이는 점수가 아니에요.'],
        {kind:'table', rows:[['세트 끝까지', P.set], ['세트 시작', P.setStarted], ['레슨 지적 체크', P.pointRun + '+'], ['직접 남긴 기록', P.record], ['보이스 체크', P.voiceCheck], ['곡 녹음', P.recording], ['하루 최대', P.dayCap]]},
        [P.set, P.setStarted, P.pointRun, P.pointKept, P.pointKeptMax, P.record, P.voiceCheck, P.recording, P.dayCap]),
      card('레벨은 내려가지 않아요', ['Lv' + lv[0].n + '는 ' + lv[0].at + '점, Lv' + lv[1].n + '은 ' + lv[1].at + '점부터예요. 단계가 오를수록 다음까지 더 많이 모아요.',
        '맨 위는 Lv' + top.n + ' “' + top.name + '”(' + L.levelStart(top.n) + '점).', '점수는 기록에서 다시 세요. 기록을 지워 점수가 줄어도 한 번 오른 레벨은 그대로예요.'],
        {kind:'levels', rows:L.LEVELS.slice(0, 4).map(x => ['Lv' + x.n, L.levelStart(x.n)])}, [lv.map(x => [x.n, x.at]), top.n, L.levelStart(top.n), L.LEVELS.slice(0, 4).map(x => [x.n, L.levelStart(x.n)])]),
      card('기본기 ' + S.length + '가지 × ' + L.STEPS + '단계', [S.map(a => a.title).join(' · ') + '.', '칸은 오늘의 연습에서 마이크로 잰 만큼만 차요. 녹음 길이나 연습 시간으로는 차지 않아요.'],
        {kind:'grid', items:S.map(a => a.title)}, [S.length, L.STEPS]),
      card('처음 ' + R.calibrationTimes + '번은 기준 맞추기', ['한 영역을 처음 ' + R.calibrationTimes + '번 잴 때까지는 “기준 맞추는 중”이라 단계를 정하지 않아요.',
        '그 뒤로는 기준을 서로 다른 ' + R.days + '일에 채우면 그 단계가 돼요. 한 번 된 단계는 내려가지 않아요.', '최근 ' + R.keepDays + '일 안에 한 번 더 채우면 “요즘도 유지 중”이에요.'],
        {kind:'dots', n:R.calibrationTimes}, [R.calibrationTimes, R.days, R.keepDays]),
      card('음역 · 고음은 편한 음만', ['편하게 ' + R.comfortSeconds + '초 넘게 유지한 음만 세요.', '가장 높이 낸 한 음이나 큰 소리는 세지 않아요. 소리 크기로 주는 단계는 없어요.'],
        {kind:'icon', icon:'arrow-fat-lines-up'}, [R.comfortSeconds])
    ],
    try:{label:'내 단계 열어 보기', text:'레벨 칩을 눌러 내 기본기 ' + S.length + '칸을 열어 보세요. 단계 화면이 열리면 3장이 끝나요.', go:'#/home', target:{sel:'[data-home-level]', root:'home'}, done:{kind:'route', route:'levels'}}};

  /* ---- 4. 곡 하나 키우기 ---- */
  const ch4 = {n:4, id:'song', title:'곡 하나 키우기', minutes:2, lead:'곡 화면 하나에 녹음 · 악보 · 지적 · 반주가 모여요.',
    cards:[
      card('녹음을 곡에 붙여요', ['곡 화면의 “녹음 시작”으로 녹음하면 그 곡에 붙어요.', '곡 › 녹음 탭 맨 위에는 대표 테이크와 베스트 테이크 후보가 나와요. 측정 · 내 만족도 · 듣고 고르기로 골라요.'], {kind:'icon', icon:'music-notes'}),
      card('악보를 올리면 마디별로', ['곡 › 악보 탭에 악보를 올려요. 변환한 악보로 마디 위치를 보고, 녹음을 악보의 음표와 비교해요 (시험판).'], {kind:'icon', icon:'file-text'}),
      card('반주 섞인 녹음과 MR', ['곡에 MR 파일을 붙이면 반주가 들리는 녹음을 MR을 빼고 다시 분석할 수 있어요.', 'MR은 키를 바꿔 틀 수 있어요. 저장된 파일은 바뀌지 않아요.'], {kind:'icon', icon:'speaker-high'}),
      card('악보 필기는 레슨 지적으로', ['악보에 적은 지적은 그 레슨의 “레슨 정리”에 함께 모여요. 두 번 적지 않아도 돼요.', '곡 화면의 “레슨 지적 체크”로 부르면서 지켰는지 체크해요.'], {kind:'icon', icon:'pencil-simple-line'}),
      card('아이패드로 틀고 휴대폰으로 녹음', ['곡 화면의 “휴대폰으로 녹음”을 누르면 내 휴대폰에 그 곡 녹음 시작이 떠요. 마이크는 휴대폰에서 한 번 눌러요.'], {kind:'icon', icon:'device-mobile'})
    ],
    try:{label:'곡에 녹음 붙여 보기', text:'“녹음 시작”을 눌러 이 곡으로 한 소절 녹음해 보세요. 곡에 붙은 녹음이 저장되면 4장이 끝나요.', go:'song', target:{sel:'a[href^="#/record?song="]'}, done:{kind:'media', song:true}}};

  /* ---- 5. 레슨 뽕뽑기 ---- */
  const st = I.STATUSES, res = I.RESULTS, srcs = I.SOURCES, roles = I.ROLES || [['before', '전', '지적받기 전'], ['after', '후', '고친 뒤']], verdicts = I.VERDICTS || [['better', '좋아졌어요'], ['same', '비슷해요'], ['notyet', '아직이에요']];
  const ch5 = {n:5, id:'lesson', title:'레슨 뽕뽑기', minutes:2, lead:'예시 하나를 끝까지 따라가요: 선생님께 들은 “고음에서 턱에 힘이 들어가요”.',
    cards:[
      card('들은 지적을 적고 순서 정하기', ['레슨 화면 › 레슨 정리 › + 지적 추가: “고음에서 턱에 힘이 들어가요”.', '많이 들은 순서대로 위아래로 옮기고, 심각도(내 평가)를 골라요. 레슨 피드백에 적은 줄은 골라 넣을 수 있어요.'], {kind:'icon', icon:'chat-circle-text'}),
      card('같은 지적은 문제 하나로', ['다음 레슨에서 또 “턱”을 들으면 “문제로 묶기”로 같은 문제에 모아요. 앱은 비슷한 문제를 추천만 하고, 묶는 건 내가 골라요.', '처음 · 최근 지적일과 누적 횟수는 저절로 보여요.'], {kind:'icon', icon:'stack'}),
      card('해결책을 해 보고 결과 체크', ['해결책은 ' + srcs.map(x => x[1]).join(' 또는 ') + '. 예: “턱 아래 손가락 대고 롱톤”.', '해 본 날 결과를 골라요: ' + res.map(x => x[1]).join(' · ') + '.', '시도가 ' + I.MIN_TRIALS + '번 모이면 효과 비율을 보여 줘요. 그 전에도 하나하나의 결과는 다 보여요.'],
        {kind:'steps', items:res.map(x => x[1])}, [I.MIN_TRIALS]),
      card('상태 ' + st.length + '단계는 내가 골라요', [st.map(x => x[1]).join(' → ') + '.', '레슨에서 말이 없었다고 앱이 “안정화”로 바꾸지 않아요. 앱이 묻는 건 “재발일까요?” 하나뿐이에요.'],
        {kind:'chain', items:st.map(x => x[1])}, [st.length]),
      card('다음 레슨 준비는 자동으로', ['다음 레슨 준비에 안정화되지 않은 문제, 효과 있던 해결책, 아직 모르겠는 해결책이 질문 후보로 모여요.', '고쳐 쓴 준비 메모만 저장돼요.'], {kind:'icon', icon:'clipboard-text'}),
      card('지적받기 전 · 고친 뒤 녹음', ['레슨 화면의 녹음 줄에서 “지적에 붙이기”를 눌러 그 지적의 ' + roles.map(x => x[1] + '(' + x[2] + ')').join(' 또는 ') + ' 표시를 붙여요. 녹음 파일은 그대로예요.', '문제 화면의 “전 ↔ 후 비교 듣기”로 같은 자리를 번갈아 듣고, 내 귀로 ' + verdicts.map(x => x[1]).join(' · ') + ' 중에 골라요. 해결책을 고르면 그 결과가 시도로 남아요.'],
        {kind:'steps', items:[...roles.map(x => x[2]), '전 ↔ 후 비교 듣기']})
    ],
    try:{label:'지적 하나 적어 보기', text:'“+ 지적 추가”를 눌러 이 레슨에서 들은 지적 하나를 적어 보세요. 저장하면 5장이 끝나요.', go:'lesson', target:{sel:'[data-iss-add-point]'}, done:{kind:'record', key:'scoreAnnotations', rowKind:'score-point'}}};

  /* ---- 6. 숙제와 주간 목표 (+ 일지 · 컨디션) ---- */
  const faces = C.FACES;
  const ch6 = {n:6, id:'homework', title:'숙제와 주간 목표', minutes:1, lead:'숙제가 언제 끝나는지, 이번 주를 어떻게 보는지, 하루를 어떻게 남기는지 봐요.',
    cards:[
      card('지적에서 숙제로', ['레슨 정리의 “숙제로”를 누르면 그 지적이 숙제가 돼요.', '숙제는 기간 동안 매일 목표로 들어가요. 오늘의 연습에도 숙제가 나와요.'], {kind:'icon', icon:'notebook'}),
      card('숙제가 끝나는 때', ['연습을 기록할 때마다 숙제를 했는지 묻고 횟수를 세요.', '녹음이 있다고, 목표를 체크했다고 숙제가 끝나지 않아요. 숙제 화면에서 “숙제 완료”를 직접 눌러야 끝나요.'], {kind:'icon', icon:'check-square'}),
      card('이번 주 목표', ['오늘 맨 위 링이 오늘과 이번 주를 목표와 견줘 보여 줘요.', '주 목표는 설정의 하루 연습 목표를 한 주 동안 더한 시간이에요. 이번 주 목표를 따로 정했다면 그 시간이에요.',
        '못 채운 주가 이어지면 하루 목표를 직접 낮춰도 돼요. 앱이 저절로 바꾸지는 않아요.'], {kind:'icon', icon:'target'}),
      card('하루 돌아보기: 일지 · 컨디션', ['오늘 화면의 얼굴 ' + faces.length + '개(' + faces.join(' · ') + ') 중 하나를 누르면 오늘의 컨디션이 남아요.',
        '일지 쓰기는 그날 연습과 녹음을 저절로 불러와요. 메모 · 만족도 · 내일 목표만 적으면 돼요.'], {kind:'faces', items:faces}, [faces.length])
    ],
    try:{label:'오늘 컨디션 남겨 보기', text:'지금 목 상태에 맞는 얼굴 하나를 눌러 보세요. 오늘의 컨디션이 남으면 6장이 끝나요.', go:'#/home', target:{sel:'[data-hq-faces]:not([hidden])', alt:'[data-hq="condition"]', root:'home'}, done:{kind:'record', key:C.KEY}}};

  /* ---- 7. 성장 읽기 ---- */
  const ch7 = {n:7, id:'growth', title:'성장 읽기', minutes:1, lead:'성장 탭은 같은 조건으로 잰 것끼리만 견줘요.',
    cards:[
      card('처음 ↔ 최근', ['성장 › 요약에서 주 · 월 · 전체를 골라요.', '전체는 같은 곡의 처음과 최근 녹음을 같은 방법으로 잰 것끼리 견줘요. 근거가 부족하면 판정을 미뤄요.'], {kind:'icon', icon:'arrows-left-right'}),
      card('월간 리포트', ['그 달의 리포트에서 한 것(연습 시간 · 녹음 · 레슨)과 달라진 것을 한 장으로 봐요.', '기본기와 레슨 지적 문제도 성장 탭에서 이어서 봐요.'], {kind:'icon', icon:'calendar-check'}),
      card('AI 종합은 묻고 보내요', ['AI 종합을 누르면 무엇을 보내는지 먼저 보여 줘요. “보내기”를 눌러야 보내요.', '측정값은 연습을 돕는 참고 자료예요. 목소리의 좋고 나쁨을 판정하지 않아요.'], {kind:'icon', icon:'sparkle'})
    ],
    try:{label:'이번 달 리포트 열어 보기', text:'이 버튼을 눌러 이번 달 리포트를 열어 보세요. 리포트가 열리면 7장이 끝나요.', go:'#/vocal-growth', target:{sel:'[data-gm-period-report]'}, done:{kind:'route', route:'growth-report'}}};

  /* ---- 8. 공연 · 오디션 준비 ---- */
  const perf = D.APPLY_TASKS.performance, refl = D.APPLY_TASKS.reflection;
  // 목 상태 that makes 곡에 적용하기 a task without singing: the highest rating restToday() still reads as rest.
  const restMax = [1, 2, 3, 4, 5].filter(r => D.restToday({practices:[{id:'x', date:'2000-01-01', voiceCheck:{v:1, selfRating:r}}]}, '2000-01-01') === 'rest').at(-1);
  const ch8 = {n:8, id:'stage', title:'공연 · 오디션 준비', minutes:1, lead:'날짜가 정해진 무대가 있으면 오늘의 연습도 그쪽으로 기울어요.',
    cards:[
      card('나의 공연에 적어 두기', ['내 곡 › 나의 공연 › 공연 등록에 이름과 날짜를 적어요. 회차 · 배역 · 자료는 나중에 채워도 돼요.', '오늘 화면 “다가오는 일”에 레슨과 공연이 D-day로 보여요.'], {kind:'icon', icon:'ticket'}),
      card('공연 ' + D.PERFORMANCE_DAYS + '일 전부터 공연 연습', ['공연이 ' + D.PERFORMANCE_DAYS + '일 안에 있으면 오늘의 연습 마지막 곡 단계가 “' + perf.name + '”로 바뀌어요.', perf.text],
        {kind:'icon', icon:'microphone-stage'}, [D.PERFORMANCE_DAYS]),
      // 남은 기간 계획: the phases the 처음 안내 result shows (app/onboarding-model.js stagePlan), read, never retyped.
      ...(() => { const plan = O?.stagePlan?.({kind:'audition', date:'2000-01-31'}, '2000-01-01'); if (!plan) return [];
        return [card('남은 기간 계획', ['처음 안내에서 무대를 적으면 D-day와 함께 이렇게 나눠 보여 줘요.', ...plan.phases.map(x => x.when + ' ' + x.say + ': ' + x.text)],
          {kind:'icon', icon:'calendar-check'}, plan.phases.map(x => numbersIn(x.when + x.text)))]; })(),
      card('목이 안 좋은 날은 소리 없이', ['보이스 체크에서 목 상태를 ' + restMax + ' 이하로 남긴 날은 곡 단계가 “' + refl.name + '”처럼 소리 내지 않는 과제로 바뀌어요.'], {kind:'icon', icon:'heart'}, [restMax])
    ],
    try:{label:'공연 등록해 보기', text:'“공연 등록”을 눌러 준비 중인 무대를 적어 보세요. 저장하면 8장이 끝나요.', go:'#/performances', target:{sel:'[data-new-show]'}, done:{kind:'record', key:'performances'}}};

  /* ---- 9. 예전 녹음과 기기 2대 ---- */
  const ch9 = {n:9, id:'devices', title:'예전 녹음과 기기 2대', minutes:1, lead:'예전 녹음을 들여오고, 아이패드와 아이폰을 함께 쓰는 법이에요.',
    cards:[
      card('파일 · 영상에서 음성 가져오기', ['가져오기에서 사진 앱 영상, iCloud Drive, 음성 메모, 컴퓨터 폴더를 골라요.', '영상은 소리만 뽑아 저장해요. 영상 자체는 보관하지 않아요.', '찍은 날짜를 읽어 그날 기록으로 들어가요.'], {kind:'icon', icon:'upload-simple'}),
      card('아이패드 ↔ 아이폰', ['같은 계정으로 로그인하면 두 기기의 기록이 합쳐져요.', '한쪽에서 일부러 지운 것만 사라지고, 나머지는 어느 쪽에서 적었든 남아요.'], {kind:'icon', icon:'devices'}),
      card('백업', ['설정 › 내 데이터 내보내기로 기록 전체와 녹음 파일을 이 기기에 저장해요.', '로그인하면 녹음 파일을 클라우드에 백업할 수 있어요.'], {kind:'icon', icon:'cloud-arrow-up'})
    ],
    try:{label:'예전 녹음 가져와 보기', text:'가져올 곳을 골라 녹음이나 영상 하나를 가져와 보세요. 가져온 녹음이 저장되면 9장이 끝나요.', go:'#/import-hub', target:{sel:'[data-src]'}, done:{kind:'media', imported:true}}};

  return [ch1, ch2, ch3, ch4, ch5, ch6, ch7, ch8, ch9];
}

/* ---------- progress (one practicePlans row) ---------- */
const row = db => live(db, 'practicePlans').find(p => p.id === ROW_ID) || null;
/** {<n>: ISO} of the chapters done (only valid entries). */
function doneOf(db) {
  const d = row(db)?.done, out = {};
  if (isObj(d)) for (const [k, v] of Object.entries(d)) if (/^[1-9]$/.test(k) && typeof v === 'string' && v) out[k] = v;
  return out;
}
const progress = (db, total = 9) => { const done = doneOf(db); return {done:Object.keys(done).length, total, chapters:done}; };
/** Writer (inside VZ.change): mark chapter n done at `at` (ISO). Keeps every other field of the row; never moves an earlier
 * date. Returns true when something changed. */
function markDone(d, n, at = new Date().toISOString()) {
  if (!/^[1-9]$/.test(String(n))) fail('장 번호가 올바르지 않아요');
  d.practicePlans ||= [];
  let r = d.practicePlans.find(p => p && p.id === ROW_ID);
  if (!r) { r = {id:ROW_ID, kind:ROW_KIND, done:{}}; d.practicePlans.push(r); }
  if (!isObj(r.done)) r.done = {};
  r.kind ||= ROW_KIND;
  if (r.done[n]) return false;
  r.done[n] = at;
  // A tombstone from an earlier delete of this row would hide it again on the next merge.
  const gone = d.deleted?.practicePlans;
  if (Array.isArray(gone) && gone.includes(ROW_ID)) d.deleted.practicePlans = gone.filter(id => id !== ROW_ID);
  return true;
}

/* ---------- "직접 해 보기": did the person really do it? ---------- */
const stamp = x => Math.max(Number(x?.updatedAt) || 0, Number(x?.created) || 0);
/**
 * done: a chapter's try.done. ctx: {db, since (ms, when the chapter was opened), media (list items), route (name of the
 * route now), session (the stored 오늘의 연습 in hand, or null), saved (ids of media saved in this page since, with source)}.
 * True only for a real record or route made after `since`.
 */
function check(done, {db = {}, since = 0, media = [], route = '', session = null, saved = []} = {}) {
  if (!done || !(since > 0)) return false;
  if (done.kind === 'route') return route === done.route;
  if (done.kind === 'set') {
    if (session && Number(session.startedAt) >= since) return true;
    return live(db, 'practices').some(p => isObj(p.dailySet) && stamp(p) >= since);
  }
  if (done.kind === 'record') return live(db, done.key).some(x => (!done.rowKind || x.kind === done.rowKind) && stamp(x) >= since);
  if (done.kind === 'media') {
    const gone = new Set(list(db?.deleted?.media).map(String));
    const fresh = list(media).filter(m => m && !gone.has(String(m.id)) && (Number(m.created) || 0) >= since);
    const byId = new Map(list(media).map(m => [String(m?.id), m]));
    const events = list(saved).filter(e => e && e.at >= since).map(e => ({...(byId.get(String(e.id)) || {}), id:e.id, source:e.source || byId.get(String(e.id))?.source}));
    const all = [...fresh, ...events];
    if (done.imported) return all.some(m => m.source === 'import');
    if (done.song) return all.some(m => !!m.songId);
    return all.length > 0;
  }
  return false;
}

/* ---------- 1장 마지막 카드: the person's own latest numbers ---------- */
/** The thresholds of the 음정 / 흔들림 sheets, read from their lines: [{max, text}] (a line "±5~8" reads as up to 8). */
function scale(help = deps().help, key) {
  return list(help?.[key]?.read).map(line => { const [head, ...rest] = String(line).split(':'); const ns = numbersIn(head).map(Number); return {max:Math.max(...ns), text:rest.join(':').trim(), line}; });
}
/** Where a value sits on a sheet's lines: the line it is within, the last one when it is past it ("이상"), or between two. */
function rate(help, key, value) {
  const s = scale(help, key); if (!s.length || !Number.isFinite(value)) return null;
  const v = Math.abs(value), last = s.at(-1);
  if (v >= last.max) return {text:last.text, level:s.length - 1};
  const i = s.findIndex(x => v <= x.max);
  return i < s.length - 1 ? {text:s[i].text, level:i} : {text:s[i - 1].text + ' ~ ' + last.text, level:i - 0.5};
}
/** The newest recording with a v2 measurement: {id, date, song, into, wob, low, high, into:{value, rate}, …} or null. */
function latestNumbers(media = [], {help = deps().help, songTitle = () => ''} = {}) {
  const ok = list(media).filter(m => m?.analysis?.metrics && Number(m.analysis.v) >= 2).sort((a, b) => (Number(b.created) || 0) - (Number(a.created) || 0));
  const m = ok[0]; if (!m) return null;
  const x = m.analysis.metrics, into = Number(x.intonation?.meanAbsCents), wob = Number(x.stability?.wobbleCents), main = x.range?.main || {};
  return {id:m.id, date:m.recordedDate || '', created:Number(m.created) || 0, song:songTitle(m.songId) || '', songId:m.songId || '',
    into:Number.isFinite(into) ? {value:Math.round(into), rate:rate(help, 'into', into)} : null,
    wob:Number.isFinite(wob) ? {value:Math.round(wob), rate:rate(help, 'wob', wob)} : null,
    range:main.low && main.high ? {low:String(main.low), high:String(main.high)} : null};
}

return {ROW_ID, ROW_KIND, build, doneOf, progress, markDone, check, scale, rate, latestNumbers, numbersIn};
});
