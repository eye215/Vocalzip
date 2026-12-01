// 성장 데이터 구조 정리 (step 1) — characterization: every number and verdict text the growth screens show for one
// rich, fake data set, pinned in tests/growth-characterization.snapshot.json. The snapshot was taken on main BEFORE
// app/growth-dataset.js existed; the refactor has to leave every value as it was. Screens covered: 전체 분석 (model
// and screen), 월별 분석 (every month, plans and plan outcomes, the archived month reports), 주간 요약 (six weeks and
// the 홈 row), 보컬 분석 탭, 보컬 트레이닝 탭, 곡별 "보컬 측정 변화" 카드.
// Two time zones: Korea (the owner's) and UTC. Step 2 (part B) changed two rules on purpose, and only the values
// below moved in the snapshot:
//  - a recording whose id is in the deleted list (g1) is counted by no growth screen (before: only 주간 요약 left it out);
//  - a recording without a recorded date (b4) has its Korea day on every screen (before: the device's day everywhere
//    but 주간 요약), so the UTC run now shows what the Korea run shows.
// Part C changed the 보컬 분석 tab only: videos count in its song rows (새 곡: 녹음 2개 · 분석 전 → 녹음 4개 (영상 2개
// 포함) · 분석 2개 · 비교 가능), and rows with 연습실·트레이닝 연습 recordings say so (Home: "(연습 2개 포함)", one note line).
// 2026-11-15 (꺾은선 · 파사지오): no number of any measure moved. Wording only — 월별 측정 흐름 ("막대" → "점", the
// 낮을수록 좋아요 mark and the 달별 값 보기 table with the same three values), and every 파사지오 line: one recording's
// zone ("D5 부근에서…") became what recurs over the recordings ("최근 7개 중 7개에서 D5 근처 …") or 판정 보류 with the
// count, the card's sub line and method text, "이 녹음에서만 본 참고값" in the two-recording table; overallModel gained
// `recurring` beside each passaggio entry.
// 판정 기준 재검토 (2026-11-15) changed one rule on purpose: a wobble / high-note wobble change between an AI-separated
// take and one as recorded is 변화 관찰 (state changed, judged kept, note ai-mixed) instead of being judged; only the
// fixture's one mixed song moved (비슷함 → 변화 관찰, its 비슷 counts −1).
// 측정 근거 표시 (2026-11-17) only added text: 결과 리포트 says how the counted takes were measured (측정 방식 · 녹음
// 그대로 N · MR 빼고 N · AI 분리 후 N) under the coverage bar and in each measure's 분석 방법·곡별 근거, and the model
// gained `methods`. No number or verdict moved.
// 지표 목표 (2026-11-17) only added text: 월별 측정 흐름 gained a target row (목표를 정하면… · 목표 정하기). No number
// or verdict moved.
// 월별 분석 › 전체 · 곡별 (2026-11-19) only added text: the two scope chips (전체 · 곡별) under the month picker. No
// number or verdict of the whole month moved.
// 성장 개편 안 B, phase 2 (2026-11-19) moved screens only, no text: 전체 · 월별 분석 and 주간 요약 are the sub-page 지난
// 흐름 (#/growth-flow?period=all|month|week) under the new 이번 달 tab, 보컬 트레이닝 is part of 연구소 (#/growth-lab). This
// spec reads them at their new addresses; the snapshot file is byte-for-byte what it was.
// 성장 v2 B (2026-11-23): the 곡 tab rows became cards; only analysisTab moved, and only by added lines: under each song's
// word, one line of what changed ("좋아진 지표: …", "처음과 최근이 비슷해요", or why it is not compared) and, when the song has
// a first and a latest analysed take, their two play buttons ("처음 · 9월 20일", "최근 · 11월 11일"). No number moved.
// 성장 개편 안 B, phase 4 (2026-11-19): no number or verdict moved. What changed in the snapshot, all of it:
//  - labels renamed to ONE name, "다음 연습": 전체 분석 "다음에 연습할 것" → "다음 연습"; 월별 분석 (each month) "추천 연습" →
//    "다음 연습", its jump "추천·계획" → "다음 연습", and "실측 변화에 기반한 규칙형 추천입니다. …" → "실측 변화에 기반해
//    규칙으로 고른 연습이에요. …";
//  - the 매일 보이스 체크 entry line at the top of 지난 흐름 (전체 · 월별: "매일 보이스 체크", "오늘 아직 · 30초 · 연속 3일")
//    left the screen — practice is started from 오늘 › 연습하기;
//  - the 보컬 트레이닝 content of 연구소 is gone (same reason): its section `trainingTab` left the snapshot, and the
//    numbers it showed stay pinned as `practiceNumbers` — the two measured exercises with their values (±11 cent · 8분,
//    ±14.5 cent · 10분), 연습실 submissions 1, 보이스 체크 records 3, the practice set line, the seven 트레이닝 recordings:
//    the same values as before;
//  - new: `labStates`, the state words of the 연구소 rows.
// 성장 개편 안 B, phase 3 (2026-11-19) changed the 곡 tab on purpose, and only its two entries moved (analysisTab,
// analysisRows; tests/growth-b1-models.test.cjs pins the rest of the file by hash): a song row says ONE word from the
// verdict 이번 달 shows (좋아진 방향 · 아쉬운 방향 · 엇갈림 · 비슷함 · 판정 보류 · 녹음 하나 — before: 비교 가능 / 판정 보류 / 분석 전
// from the 결과 리포트 model) and counts the analysed takes of the "늘었나" rule ("분석한 녹음 4개 · 연습 2개는 빼고 봐요" —
// before: every recording, "녹음 6개 (연습 2개 포함) · 분석 6개"); songs with an analysed take come first, by their latest
// analysed take. Defying Gravity: 비교 가능 → 판정 보류 (its latest take was measured another way than the earlier ones:
// 무엇이 달라졌나 never pairs those).
// 노래 연습실 → 오늘의 연습 (2026-11-26): only the 전체 분석 link "연습실에서 시작하기" left overallScreen (both zones).
// 다음 연습 하나로 (2026-11-27): no number or verdict moved. 전체 · 월별 분석's 다음 연습 lead with the first three of the
// ONE list (VZ.nextPractice, [data-np-top]: left out here, it has its own spec) and fold the report's own picks under
// "이 리포트 측정으로 고른 연습 n개" / "이 달 측정으로 고른 연습 n개" (added); 월별's link "노래 연습실에서 연습하기" left.
// #560 (오늘의 연습 AI 청취 · ① 보이스 체크): the listening-evidence line says "…녹음이나 오늘의 연습 녹음에…" and practiceSet is one step more (8개 · 약 29분).
// 큰 정리 3번 (2026-11-27) moved screens only, no number: 전체 · 월별 리포트 and 주간 요약 are the report of 성장 › 나 under
// its period switch (주 · 월 · 전체 with ‹ ›), at #/vocal-growth?period=all | month&month= | week&week=. Read there, the
// report has no page head, period tabs, month picker or week arrows of its own (나's switch is above it): those
// strings — the first 7 of 전체 (VOCAL.zip · GROWTH … 주간 요약), the first 10 + one per month of 월별 (… 분석 월, the
// month options) and the first 6 of 주간 (기간 … the week and its badge) — are cut from the pinned values when comparing,
// and nothing else. labStates is compared by key: 기록's groups are in the order 지난 리포트 · 소리 깊이 보기 · 기준 now.
// The snapshot file is byte-for-byte what it was.
// 성장 구조 정리 (2026-11-29) moved screens only, no number: the report of a period is its own page under 성장 › 리포트
// (#/growth-report/all | month/<YYYY-MM> | week/<monday>) and 기록 is the 리포트 screen (#/growth-report) with the same
// state words. This spec reads them at those addresses; the snapshot file is byte-for-byte what it was.
// To take the snapshot again on purpose: UPDATE_GROWTH_SNAPSHOT=1 npx playwright test tests/growth-characterization.spec.cjs --project=chromium-mobile --workers=1
const {test, expect} = require('@playwright/test');
const fs = require('node:fs'), path = require('node:path');
require('./legacy-session-mode.cjs')(test);
const KEY = 'vocal-zip_mvp_v1', FILE = path.join(__dirname, 'growth-characterization.snapshot.json');
const stub = `window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:'ui-test-user',email:'test@example.invalid'}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{access_token:'t'}}})},
 storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:'/x.wav'},error:null}),upload:async()=>({error:null}),remove:async()=>({error:null})})},
 from:()=>{const c={};for(const m of ['select','eq','is','order','range','upsert','update','delete','maybeSingle'])c[m]=()=>c;c.then=r=>r({data:[],error:null});return c}})};`;
const {NOW, MEDIA, DB} = require('./growth-characterization.fixture.cjs');
/** Every text fragment under root, in document order (hidden details included): what the screen says.
 * The 전체 음역 흐름 section and its month row (step 2, [data-range-flow]) are new and have their own spec
 * (tests/growth-range.spec.cjs): they are not part of what was pinned, so every older value stays comparable. */
// Precision navigation has separate entry/route tests; keep the original metric snapshot byte-for-byte.
// 무엇이 달라졌나 ([data-growth-changes], app/growth-changes-ui.js) is a new card above 전체 분석 with its own spec
// (tests/growth-listen.spec.cjs): left out here so every pinned value stays comparable.
const texts = () => (root => { const out = [], w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { if (n.parentElement.closest('script,style,[data-range-flow],[data-precision-entry],[data-precision-report-entry],[data-growth-changes],[data-np-top]')) continue; const t = n.nodeValue.replace(/\s+/g, ' ').trim(); if (t) out.push(t); } return out; });
async function boot(page) {
  page.__errors = [];
  page.on('pageerror', e => page.__errors.push(e.message));
  await page.clock.setFixedTime(new Date(NOW));
  await page.route('**/supabase.min.js', r => r.fulfill({contentType:'application/javascript', body:stub}));
  await page.route('**/r2-config.js*', r => r.fulfill({contentType:'application/javascript', body:"window.VZIP_R2_ENDPOINT='';"}));
  await page.route('**/tus.min.js', r => r.fulfill({contentType:'application/javascript', body:'window.tus={}'}));
  await page.route('**/*.supabase.co/**', r => r.abort());
  await page.addInitScript(([k, s]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, s); sessionStorage.setItem('seeded', '1'); } }, [KEY, JSON.stringify(DB)]);
  await page.goto('/#/home');
  await expect(page.locator('#vzip-boot-cover')).toHaveCount(0);
  // The media list comes straight from the fixture (no files): what the device store would hand to VZ.media.list().
  await page.evaluate(rows => { window.vzipCloudSignedIn = () => false; window.vzipReadMedia = async () => rows.map(r => ({...r})); VZ.media.invalidate(); }, MEDIA);
}
const go = async (page, hash, mark) => { await page.evaluate(h => { location.hash = h; }, hash); await expect(page.locator(mark).first()).toBeVisible(); };
async function collect(page, monthKeys) {
  const out = {};
  await boot(page);
  // 전체 리포트 (성장 › 나 › 전체): the report, and the model the 보컬 분석 tab shares.
  await go(page, '#/growth-report/all', '[data-gm-report="all"] [data-overall-body]');
  out.overallScreen = await page.locator('[data-gm-report="all"]').evaluate(texts());
  out.overallModel = await page.evaluate(async () => JSON.parse(JSON.stringify(VZ.growthModel(await VZ.media.list()).overall)));
  out.songTakeIds = await page.evaluate(async () => VZ.growthModel(await VZ.media.list()).songItems.map(m => m.id));
  // 월별 리포트 (성장 › 나 › 월, ‹ › to each month the report used to offer), with the plans and their outcome previews.
  out.monthly = {};
  for (const month of monthKeys) {
    await go(page, '#/growth-report/month/' + month, '[data-gm-report="month"]');
    await expect(page.locator('[data-gm-label]')).toContainText(month.slice(0, 4) + '년 ' + Number(month.slice(5)) + '월');
    await expect(page.locator('[data-gm-report="month"] [data-month-section="history"]')).toBeAttached();
    out.monthly[month] = await page.locator('[data-gm-report="month"]').evaluate(texts());
  }
  out.monthlyArchive = await page.evaluate(() => (VZ.db.monthlyGrowthReports || []).map(r => ({...r, created:undefined, updatedAt:undefined})).sort((a, b) => a.month.localeCompare(b.month)));
  // 계획 결과: the report the app would save for every plan that has ended, from the takes the month view passes on.
  out.planOutcomes = await page.evaluate(async () => {
    const items = VZ.growthModel(await VZ.media.list()).songItems, valid = m => [1, 2].includes(m.analysis?.v) && VZ.analysisReliable(m.analysis);
    return VZ.db.practicePlans.filter(p => p.kind === 'monthly-vocal').map(plan => { try { return window.VzipPlanOutcome.report({plan, goals:VZ.db.dailyGoals, recordings:items, dateOf:VZ.growthDataset.dateOf, valid, asOf:VZ.today()}); } catch (e) { return {planId:plan.id, error:e.message}; } });
  });
  // 주간 요약: six weeks, and the 홈 row.
  out.weekly = {};
  for (const week of ['2026-11-09', '2026-11-02', '2026-10-26', '2026-10-19', '2026-09-28', '2026-08-10']) {
    await go(page, '#/growth-report/week/' + week, '[data-gm-report="week"]');
    await expect(page.locator('[data-gm-report="week"]')).toHaveAttribute('data-week', week);
    out.weekly[week] = await page.locator('[data-gm-report="week"]').evaluate(texts());
  }
  out.weeklyHomeRow = await page.evaluate(() => { const r = VZ.weeklySummaryHomeRow?.(); return r ? {label:r.label, value:r.value, aria:r.aria} : null; });
  // 보컬 분석 · 보컬 트레이닝 tabs.
  await go(page, '#/vocal-analysis', '[data-hub-song]');
  out.analysisTab = await page.locator('[data-growth-analysis]').evaluate(texts());
  out.analysisRows = await page.locator('[data-hub-song]').evaluateAll(els => els.map(e => [e.dataset.hubSong, e.dataset.hubState, e.querySelector('.item-sub').textContent]));
  out.analysisRecent = await page.locator('[data-hub-take]').evaluateAll(els => els.map(e => e.dataset.hubTake));
  // 연구소 (phase 4): the state words of its rows. The former 보컬 트레이닝 content left 성장 (practice is on 오늘 ›
  // 연습하기); the numbers that tab showed are pinned from where they are worked out (practiceNumbers).
  await go(page, '#/growth-report', '[data-lab-tool="reports"]');
  await expect(page.locator('[data-lab-state="basis"]')).toBeVisible();
  out.labStates = await page.locator('[data-lab-state]').evaluateAll(els => els.map(e => [e.dataset.labState, e.textContent, e.dataset.state]));
  out.practiceNumbers = await page.evaluate(async () => {
    const items = await VZ.media.list(), gone = VZ.db.deleted?.practices || [];
    return {tips:VZ.practiceTips(items).tips.slice(0, 2).map(t => [t.name, t.metric + ' ' + t.value + ' · ' + t.basis + ' · 권장 ' + t.minutes + '분']),
      roomSubmissions:VZ.db.practices.filter(p => p?.practiceRoom && !p.practiceRoom.demo && !gone.includes(p.id)).length,
      voiceChecks:VZ.voiceCheck.checks().length, practiceSet:VZ.practiceSetEntry()?.line || '',
      trainingTakes:VZ.growthDataset(items).rows.filter(r => !r.deleted && r.category === 'training').map(r => r.id)};
  });
  // 곡별 "보컬 측정 변화" card, for every song (and the deleted one), from that song's recordings.
  out.songCards = {};
  for (const id of ['s1', 's2', 's3', 's4', 's5', 's6']) {
    out.songCards[id] = await page.evaluate(async ([id, read]) => {
      const host = document.createElement('div'); document.querySelector('#view').append(host);
      VZ.songVocalGrowth(host, VZ.song(id) || {id, title:'삭제된 곡'}, (await VZ.media.list()).filter(m => m.songId === id));
      const out = new Function('return ' + read)()(host); host.remove(); return out;
    }, [id, texts().toString()]);
  }
  expect(page.__errors).toEqual([]);
  return out;
}
// 성장 하위 화면 합치기 (2026-11-29): 리포트 keeps 보관함 · 발성 정밀 측정 · 분석 기준 · 연습 시간. The rows of what moved
// (녹음 하나 분석 → a recording's screen, 소리 길 흔적 → 단계, 발성 정밀 리포트 · MR로 다시 분석 → 곡 분석, 귀와 숫자 →
// 듣고 고르기) are gone from it, and 보관함 counts the kept monthly reports too now: the rows still there with the same
// meaning must say what they said.
// 시간·횟수·주 통일 (Phase 1, 2026-11-30), on purpose: 주간 요약 gained the 연습 n회 stat and its song rows count sessions with
// at least 1 minute (owner decision D2; 보컬 트레이닝 "2분 · 3회" → "2분 · 0회": three 30-second 보이스 체크 rows). The day of a
// timestamp-only recording now follows the person's time zone (settings.timeZone, else the device's — T1-12): the Korea
// run is unchanged apart from the count; the UTC run dates b4 on 11/8 (its UTC day) instead of Korea's 11/9, which moved
// the UTC 월별 comparison line, 주간 요약 weeks and 곡 카드 dates. Only those entries were retaken (head lines kept).
// 연습한 날 · 연속 follow the count's rule (D2, the same day): a day needs a session of at least 1 minute — 주간 요약 11/9 – 15:
// 연습한 날 4 → 2, 연속 6 → 4 (11/11 and 11/12 hold only a 30-second 보이스 체크).
const LAB_KEPT = ['precision', 'basis'];
const leaves = v => v == null || typeof v !== 'object' ? 1 : Object.values(v).reduce((n, x) => n + leaves(x), 0);
for (const [zone, label] of [['Asia/Seoul', 'Korea time'], ['UTC', 'UTC']]) test.describe(label, () => {
  test.use({timezoneId:zone, locale:'ko-KR', viewport:{width:390, height:844}});
  test('every growth number and verdict text is what it was before the data-structure cleanup', async ({page}) => {
    test.setTimeout(120000);
    const stored = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : {};
    const months = Object.keys(stored[zone]?.monthly || {'2026-11':0, '2026-10':0, '2026-09':0, '2026-08':0});
    const got = JSON.parse(JSON.stringify(await collect(page, months)));   // as the snapshot file stores it
    if (process.env.UPDATE_GROWTH_SNAPSHOT) {
      stored[zone] = got;
      fs.writeFileSync(FILE, JSON.stringify(stored, null, 1) + '\n');
      console.log('snapshot written for ' + zone + ': ' + leaves(got) + ' values');
      return;
    }
    expect(stored[zone], 'snapshot for ' + zone).toBeTruthy();
    // Section by section, so a difference names the screen it is on. The reports' own page head, period tabs, month
    // picker and week arrows are 나's period switch now (큰 정리 3번): cut from the pinned values, nothing else is.
    const n = Object.keys(stored[zone].monthly).length, byKey = list => list.slice().sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    const was = {...stored[zone], overallScreen:stored[zone].overallScreen.slice(7),
      monthly:Object.fromEntries(Object.entries(stored[zone].monthly).map(([k, v]) => [k, v.slice(10 + n)])),
      weekly:Object.fromEntries(Object.entries(stored[zone].weekly).map(([k, v]) => [k, v.slice(6)])), labStates:byKey(stored[zone].labStates.filter(([k]) => LAB_KEPT.includes(k)))};
    const now = {...got, labStates:byKey(got.labStates.filter(([k]) => LAB_KEPT.includes(k)))};
    for (const key of Object.keys(was)) expect(now[key], key).toEqual(was[key]);
    expect(Object.keys(got).sort()).toEqual(Object.keys(stored[zone]).sort());
  });
});
