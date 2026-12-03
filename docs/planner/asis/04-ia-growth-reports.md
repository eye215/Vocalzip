# Phase 0 AS-IS 04 — 정보구조(IA)·성장·리포트

작성: 2026-11-30 · 브랜치 `docs-planner-phase0` · **읽기 전용 분석**(코드·데이터 변경 없음)

표기 규칙
- **[코드]** = 이 문서 작성 중 코드에서 직접 확인. **[문서]** = 문서에만 적혀 있고 코드로 확인하지 않음.
- 상태: **구현 완료 / 부분 구현 / 미구현 / 개선 필요**.
- 검증 단계는 분리해서 적는다. **코드 구현**(파일 존재·동작 경로 확인) / **자동 테스트**(아래 Node 모델 테스트 실행 결과) / **실제 운영 검증**(이 작업에서는 **하지 않음**. iPhone·클라우드에서 동작한다고 주장하지 않는다).
- 자동 테스트: 이 작업에서 `node tests/<이름>.test.cjs`로 성장 관련 순수 모델 테스트 13개 파일을 실행했고 **124개 모두 통과**했다(growth-month 3, growth-me-model 9, growth-dataset 7, growth-metrics 15, growth-song 5, growth-between 9, growth-ear 8, growth-next 11, levels-model 15, roadmap-model 3, weekly-summary 13, precision-report 7, growth-range 19). Playwright 화면 테스트(`tests/*.spec.cjs`, 예: `growth-tabs.spec.cjs`, `growth-characterization.spec.cjs`)는 **실행하지 않았다**.

---

## 1. 범위

1. **현재 IA 전체**: 하단 내비(오늘·내 곡·기록·성장)와 떠 있는 녹음 버튼, `VZ.route`로 등록된 모든 경로(약 62개), 옛 주소 리다이렉트, 하단 내비부터의 탭 수.
2. **성장(성장 탭)**: 허브 `app/growth-hub.js`(요약·지표·곡 탭, 리포트 화면), `app/growth-month.js`(주·월·전체, 버킷), 곡 하나 화면, 곡별 변화(옛 growth-changes), 전체 리포트, 월별 리포트, 주간 요약, 발성 정밀 리포트, 귀와 숫자, 단계·로드맵.
3. **지표**: 무엇을 어떤 데이터로 재는지, 최소 데이터·판정 보류·비교 가능성 규칙.
4. **새 리포트 단위·지표**가 이미 있는지.
5. **작업지시서의 새 IA**(홈·플래너·녹음·보관함·성장)와 현재 IA 비교. 오너 추가 요청에 따라 **전체 서비스 화면 분류(유지/통합/개선/제거 후보)**, **AS-IS·TO-BE 화면 연결도(Mermaid)**, **4개 항목 점수**를 포함한다.
6. **디자인 시스템**: 새 화면이 따라야 할 규칙.

제외(다른 담당 파일과 겹치는 부분은 인용만): 목표·숙제·루틴의 저장 계약 세부(`docs/planning/GOAL_HOMEWORK_INTEGRITY_2026-11-09.md`), 연습 시간 계약(`docs/planning/PRACTICE_TIME_CONTRACT.md`), 녹음·미디어 저장, 정산(`billing/`).

참고한 기존 문서(재작성하지 않음): `docs/audit/2026-11-13-growth-unification.md`(성장·연구소 통합 감사), `docs/product/STUDENT_1_0_IA_DRAFT.md`(하단 5탭 초안: 홈·내 곡·녹음·캘린더·성장), `docs/UIUX_v6_개편_2026-11-04.md`(v6 당시 성장=연습 통계), `docs/design/VOCALZIP_DESIGN_SYSTEM_V4_2026-11-12.md`, `docs/design/VOCALZIP_DESIGN_SYSTEM_V5_2026-11-20.md`.

> 문서와 코드의 차이: V5 문서의 Flows 표는 성장을 "이번 달 · 곡 · 연구소" 3탭으로 적고 있으나, 코드는 2026-11-29 "성장 구조 정리"로 **요약 · 지표 · 곡 + 리포트 화면**이다 [코드: `app/growth-hub.js:1-16`, `:26`]. IA 초안(`STUDENT_1_0_IA_DRAFT.md` §1)의 "녹음·캘린더 탭"도 현재 코드와 다르다(녹음은 탭이 아닌 떠 있는 버튼, 캘린더는 "기록" 탭).

---

## 2. 기능별 현황 표

| 기능 | 상태 | 근거(파일:함수/줄) | 비고 |
|---|---|---|---|
| 하단 내비 4탭(오늘·내 곡·기록·성장) | 구현 완료 | `index.html:94-99` `<nav class="v-nav">`, `data-nav` home/songs/calendar/growth | 성장 링크는 `#/vocal-growth` [코드] |
| 탭 강조 규칙(`tab`, `keep`, `tabFrom`) | 구현 완료 | `app/core.js:425-431` `VZ.render` | `keep`=온 탭 유지, `tabFrom:['home']`=오늘에서 열면 오늘 유지(단계·다음 연습·소리 길) |
| 떠 있는 녹음 버튼 | 구현 완료 | `app/collection-ui.js:33` `.vz-collection-record` → `#/record`; 숨김 규칙 `design-system/global-app.css:79-104` | 오늘 화면(`vz-home-mode`)에서는 숨기고 홈 HTML 자체의 원형 녹음 버튼 사용(`design-system/student-home-app.js` `onRecord`). 곡 상세에서는 `#/record?song=<id>`로 바뀜(`app/views-main.js:853`) |
| 해시 라우터·옛 주소 리다이렉트 | 구현 완료 | `app/core.js:404-482` `parse`, `VZ.render`; 리다이렉트는 각 화면 `mount`에서 `location.replace` | 미등록 이름은 `home`으로 감(`parse`) |
| 성장 허브 3탭(요약·지표·곡) | 구현 완료 | `app/growth-hub.js:26` `TABS`, `V.growthTabs`, `go`(history replace) | 탭 전환은 기록을 쌓지 않음 |
| 성장 › 리포트 화면 | 구현 완료 | `app/growth-lab.js:125` route `growth-report`, `periodsHtml`, `aiHtml`, `TOOLS` | 헤더의 "리포트" 알약(`growth-hub.js header`) |
| 기간 선택(주·월·전체, ‹ ›) | 구현 완료 | `app/growth-month-model.js period`, `app/growth-month.js periodAt/go`; 기기 저장 `vzip:growth-period`(`growth-hub.js V.growthPeriod`) | 기본값 월 |
| 요약(한마디·달라진 것·다음 연습·연습량·목 상태·단계) | 구현 완료 | `app/growth-month.js paint` → `wordHtml`, `changedHtml`, `nextHtml`, `tilesHtml`, `levelHtml` | 주 기간에도 지표 수치는 "그 달 기준"(`metricsHtml` `data-gm-mx-month`) |
| 지표(6지표 타일·흐름·어느 곡에서 변했나·음역) | 구현 완료 | `app/growth-month.js metricsHtml`, `flowHtml`, `whereHtml`, `rangeHtml`; 버킷 `app/growth-me-model.js buckets` | 옛 곡마다 자세히(`#/growth-changes`)가 이 안 접힘으로 합쳐짐 |
| 곡 탭(곡별 한마디) | 구현 완료 | `app/growth-hub.js mountAnalysis`, `V.growthSong.verdicts` | 연습 녹음 포함 스위치 `vzip:growth-practice` |
| 곡 하나(`#/growth-song/<id>`) | 구현 완료 | `app/vocal-lab.js:1280`, `app/growth-song-page.js heroHtml/heardHtml/checkHtml` | 탭: 흐름·녹음별·약한 곳·다음 연습 |
| 기간 리포트: 주(주간 요약) | 구현 완료 | `app/weekly-summary.js`, 모델 `app/weekly-summary-model.js build` | 주간 AI 없음(서버가 monthly/overall만 받음, `weekly-summary.js:1-5`) |
| 기간 리포트: 월(월별 리포트) | 구현 완료 | `app/monthly-growth.js mount`, `archiveMonths` | 지난달 리포트를 **열 때 자동 저장**(쓰기) |
| 기간 리포트: 전체(전체 리포트·AI 종합·지표 목표) | 구현 완료 | `app/overall-growth-model.js calculate`, `app/overall-growth-ui.js`(`targetRow`, AI) | AI는 보내기 전 확인 |
| 연습 시간 자세히(`#/practice-stats`) | 구현 완료 / 개선 필요 | `app/views-more.js:284` | 이번 주·28일·전체·월별, 만족도 추이, 완료 숙제 수. 기록 탭의 월 요약과 중복 |
| 분석 기준·뺀 것(`#/growth-basis`) | 구현 완료 | `app/growth-lab.js subPage('growth-basis')` | 옛 분석 다시 하기 진입(`reanalyze-old`) |
| 리포트 보관함(`#/lab-reports`) | 구현 완료 | `app/vocal-lab.js:1368` | 월간 리포트·비교 리포트 목록. 새 IA의 "보관함"과 이름 충돌 |
| 듣고 고르기 + 들어 본 평가 + 귀와 숫자 | 구현 완료 | `app/listen-session.js:383` `#/listen`(`?ear=1`), `app/ear-agreement-model.js build` | `#/growth-ear` → `#/listen?ear=1` |
| 발성 정밀 측정 / 정밀 리포트 | 부분 구현 | `app/precision-session-ui.js:65`, `app/precision-report-ui.js:89`, 저장 `app/precision-result-store.js`(IndexedDB `vocalzip_precision_v1`) | **기기 전용**(클라우드 동기화 없음). 정밀 리포트 진입 행은 다른 화면에 MutationObserver로 주입(`precision-report-ui.js entry`) |
| 단계(큰 단계 Lv·기본기 8영역·로드맵) | 구현 완료 | `app/levels.js:251`, `app/levels-model.js`, `app/roadmap-model.js build`, `app/roadmap.js`(`#/roadmap`→`#/levels`) | 열 때 `keepReached`가 `practicePlans`에 쓰기 |
| 다음 연습 목록 | 구현 완료 / 개선 필요 | `app/next-practice.js:269` `#/next-practice`, 모델 `app/growth-next-model.js build` | `#/practice-review`도 제목이 "다음 연습"(`app/practice-review.js:3`) — 이름 중복 |
| 월간 곡 연습 계획 + 계획 결과 | 부분 구현 | `app/monthly-practice-plans.js`(practicePlans `kind:'monthly-vocal'`), `app/plan-outcome-model.js`, 저장 `vocalPlanReports`(`app/plan-outcome-ui.js:91-95`) | 월별 리포트 안에서만 보임. "계획 실천 n/m일 · %" |
| 일간 리포트 | 미구현 | — | 오늘 링(시간/목표), 기록 탭 일자 요약 한 줄(`app/record-week-model.js`)만 있음 |
| 연간 리포트 | 미구현 | — | 전체 기간의 월별 흐름(`overall-growth-model trend`)은 있음 |
| 역량별 리포트 | 부분 구현 | `app/levels.js`(`#/levels/<area>`), `app/growth-me-model.js tiles` | 기본기 8영역의 단계·최근 값. "리포트"로 묶이지는 않음 |
| 레슨 전후 리포트 | 미구현(부분 재료) | `app/growth-between-model.js`(두 녹음 사이의 레슨·연습·숙제) | 레슨 기준 전/후 비교는 없음 |
| 목표별 리포트 | 부분 구현 | `plan-outcome-model.js`(계획 지표 전/중 비교), `overall-growth-ui.js targetRow`(`settings.growthTargets`) | 일반 목표(dailyGoals)·숙제 단위 리포트는 없음 |
| 컨디션(목 상태) | 부분 구현 | `app/voice-check-model.js` `selfRating` 1–5, `app/growth-me-model.js condition` | 보이스 체크 안에서만 입력. 홈에서 바로 입력 없음 |
| 컨디션 상관 | 미구현 | grep `상관|correlat` 결과 성장 코드에 없음 | |
| 발성 감각 보관·재현율 | 미구현 | grep `재현|감각|sensation` 결과 해당 기능 없음 | |

---

## 3. 데이터 구조 (성장·리포트가 읽고 쓰는 것)

모든 앱 레코드는 localStorage `vocal-zip_mvp_v1`(계정 범위 저장소 `VzipAccountScope.storage`) 하나의 JSON이며, 클라우드에서는 Supabase `vocal_data.payload`로 동기화된다(`app/core.js:6-7` `KEY`, `ARRAYS`) [코드]. 목록 이름은 `ARRAYS` 화이트리스트로 고정되어 있다:
`categories, songs, lessons, assignments, practices, comparisonReports, performances, dailyGoals, practicePlans, videoFeedback, scoreAnnotations, monthlyGrowthReports, monthlyAiReports, overallAiReports, vocalPlanReports` [코드 `core.js:7`].
삭제는 행 제거 + `deleted[list]` id 목록 + `deletedAt[list][id] = {at, seen}`(`core.js:72-80`) [코드]. 성장 모델은 모두 `deleted`를 다시 걸러 읽는다(`live()` 함수, 예: `growth-month-model.js`, `levels-model.js`).

### 3.1 성장 화면이 **쓰는** 저장 형태

| 저장 위치(경로) | 형태(필드) | 쓰는 곳 | 읽는 곳 |
|---|---|---|---|
| `payload.monthlyGrowthReports[]` | `{id:'monthly-growth:<YYYY-MM>', month, created, recordingCount, analysisCount, metrics:[{key,title,value,count,comparison,withheld}], growthModel:2, recommendations:[{key,title,practice,minutes}]}` | `app/monthly-growth.js:136 archiveMonths` — **지난달이 끝난 뒤 성장 요약·리포트·보관함을 열면 자동 저장**(`growth-lab.js mount`, `vocal-lab.js lab-reports mount`) | 보관함, `growth-next-model fromMeasures`, 리포트 화면 개수 |
| `payload.monthlyAiReports[]` | `id:'monthly-ai:<YYYY-MM>'` + AI 결과 | `monthly-growth.js:343-347` (보내기 확인 후) | 월별 리포트 |
| `payload.overallAiReports[]` | `id:'overall-ai:all'`, `createdDate` … | `overall-growth-ui.js:316` | 리포트 화면 "마지막: n월 n일" |
| `payload.comparisonReports[]` | 비교 리포트 `{id, created, firstId, secondId, notes, goal, …}`(`song-vocal-growth.js:197`) / 들어 본 평가 `kind:'listen-verdict'`(`listen-verdict.js:226`) | 곡 분석, 듣고 고르기 | 보관함(listen-verdict 제외), 귀와 숫자, 곡 하나 |
| `payload.vocalPlanReports[]` | 계획 결과(`completedDays, scheduledDays, completionRate, …`) | `plan-outcome-ui.js:91-95` ("계획 결과 보관하기") | 월별 리포트 |
| `payload.practicePlans[]` `kind:'monthly-vocal'` | `{id, kind, sourceMonth, songId, metric, segmentStart, segmentEnd, minutes, days, reviewRecordingId, startDate, created, archived}` + 그 기간 `dailyGoals` 행(`id:<planId>:<date>`, `source:'personal'`, `sourceId:<planId>`) | `monthly-practice-plans.js:86-95` | 다음 연습, 계획 결과 |
| `payload.practicePlans[]` `kind:'level-state'` | `{id:'level-state', v, level, reached:{[n]:date}, first:{[area]:date}, rangeBase?, updated}` | `levels.js` `V.levels.keepReached` — **단계·오늘 화면을 열 때** | 단계, 오늘 칩 |
| `payload.practicePlans[]` `kind:'skill-step'` | `{id:'skill-step:<area>:<n>', area, step, earned, days:[{date,value,unit}], created}` | 오늘의 연습 세트 저장 시 | 단계 |
| `payload.settings.growthTargets[metricId]` | `{value, at}` | `overall-growth-ui.js:148` | 전체 리포트 그래프 기준선 |
| `payload.dailyGoals[]` (목표에 담기) | 기존 목표 형태(다음 연습 `VZ.nextPractice.addGoal`, 월별 `saveGrowthGoal` → `id:'monthly-growth:<month>:<metric>:<date>'`) | `growth-month.js bindWord`, `monthly-growth.js saveGrowthGoal` | 오늘 |
| localStorage(기기 편의, 계정 범위 아님) | `vzip:growth-period`(week/month/all), `vzip:growth-practice`('1'), `vzip:monthly-growth-song` | `growth-hub.js`, `growth-month.js` | 성장 화면 |
| localStorage `vzip_precision_session:<owner>` | 정밀 측정 세션(20과제) | `precision-session-ui.js:4` | 정밀 측정 |
| IndexedDB `vocalzip_precision_v1` / `results` | `{id, owner, key, result:{engineVersion, context, metrics, scope, recordedDate, source:{id,revision}, …}}` append only | `precision-result-store.js append` | 정밀 리포트, 같은 과제 변화, 다음 연습(정밀) |

### 3.2 성장 화면이 **읽는** 원천

| 원천 | 성장에서 쓰는 필드 |
|---|---|
| 미디어 목록(`VZ.media.list()`; IndexedDB `vocalzip_media_v1`/`recordings` + 클라우드 목록) | `id, songId, recordedDate, created, analysis{v, metrics, confidence{mrRemoved, aiSeparated, voiceOverMrDb}}, recordingCategory(song/lesson/training/room), type(video/*), voiceCheck, rating(녹음 만족도), durationSeconds` |
| `practices[]` | `date, manualMinutes/minutes, practiceTimeSource('unconfirmed'=0분), practiceMode('training'), songId, completed[](숙제 id), assignmentReps, rating(연습 별점), voiceCheck{selfRating 1–5, tags, metrics}, mediaIds, practiceSetId, dailySet.items[].measures[]` |
| `lessons[]` | `date, status(cancelled 제외), recordings[], feedback` |
| `assignments[]` | `status, doneAt, lessonIds/lessonId, dueDate, title` |
| `dailyGoals[]` | `date, completed, source, sourceId, routineId` |
| `practicePlans[]` | `period:'week'|'day'`, `id:'week:<monday>'|'day:<date>'`, `targetMinutes`(주간 목표), `kind:'routine'`, AI 초안(`period 'ai-review'/'ai-exercise'`) |
| `scoreAnnotations[]` | 레슨 지적 `kind:'score-point'`, 부르면서 체크 `kind:'score-point-run'` |
| `songs[]` | `title, vocalRange{highMidi}`(고음 기준) |

R2, `billing/`은 성장 화면에서 읽지 않는다 [코드: 성장 파일에서 grep 결과 없음].

---

## 4. 화면·경로

### 4.1 하단 내비와 녹음 버튼 [코드]

| 위치 | 라벨 | 경로 | 비고 |
|---|---|---|---|
| 내비 1 | 오늘 | `#/home` | `design-system/student-home-app.js:223` (승인 홈, `views-main.js:463`의 옛 홈을 덮어씀. `VZIP_APPROVED_HOME_ENABLED===false`면 옛 홈) |
| 내비 2 | 내 곡 | `#/songs` | 곡별 ↔ 전체 녹음(`#/library`) 전환(`views-main.js:680`) |
| 내비 3 | 기록 | `#/calendar` | 링크 줄: 레슨·숙제·연습 기록·나의 공연(`views-lessons.js` calendar render) |
| 내비 4 | 성장 | `#/vocal-growth` | 성장 안에서 다시 누르면 탭 전환(replace)(`growth-hub.js` click 핸들러) |
| 떠 있는 버튼 | 녹음 시작 | `#/record` | 녹음·곡 분석·보관함·선택 중 등에서 숨김 |
| 헤더 | 설정(톱니) | `#/settings` | `noSettings`가 아닌 화면만 |

### 4.2 전체 경로 표 (route → 화면 → 파일 → 들어오는 곳 → 하단 내비부터 탭 수 → 분류)

탭 수 = 하단 내비 항목을 누른 것을 1로 센 최소 탭 수(코드 링크 기준 추정, 시트 열기 포함). 분류는 **권고**이며 제거는 별도 승인 필요.

| route | 화면 | 파일 | 들어오는 곳 | 탭 | 분류·이유 |
|---|---|---|---|---|---|
| `home` | 오늘 | `design-system/student-home-app.js:223` | 내비 | 1 | **개선**: 새 홈(이번 주 목표·컨디션·다음 레슨) 기반 |
| `record` | 녹음(어두운 스튜디오) | `app/views-main.js:492` | 떠 있는 버튼, 홈 원형 버튼, 곡 상세 | 1 | **유지** |
| `practice-set` | 오늘의 연습 | `app/practice-set.js:819` | 오늘 카드 | 2 | **유지**(→ 플래너 일간/녹음) |
| `guided-practice` | 연습 따라 하기 | `app/guided-practice.js:204` | 오늘의 연습 | 3 | 유지 |
| `voice-check` | 보이스 체크 | `app/voice-check.js:352` | 오늘의 연습 첫 단계, 성장 요약 "목 상태" | 2–3 | **개선**: 컨디션 5단계 입력을 홈으로 |
| `practice-room` | 노래 연습실 | `app/practice-room.js:29` | 녹음 메뉴, 단계, 따라 하기 | 3+ | 유지(진입 깊음) |
| `practices` | 연습 기록 목록 | `student-home-app.js:298` | 기록 링크 줄, 가져오기 결과 | 2 | **통합**: 플래너 일지/보관함 |
| `songs` | 내 곡(곡별) | `views-main.js:738` | 내비 | 1 | 유지(→ 보관함 › 곡) |
| `song` | 곡 상세(녹음·가사·악보·활동 기록·레퍼런스) | `views-main.js:831` | 내 곡 | 2 | 유지 |
| `library` | 전체 녹음 | `views-more.js:125` | 내 곡 전환 | 2 | 유지(→ 보관함 › 녹음) |
| `library-tidy` | 녹음 정리 | `app/library-tidy.js:18` | 전체 녹음 | 3 | 유지 |
| `past-link` | 지난 녹음 묶기 | `app/past-link.js:47` | 녹음 정리, 레슨 | 4 | 유지(고아 경로에 가까움: 2곳) |
| `take` | 녹음 한 개(상세·분석) | `app/recording-detail.js:80` | 전체 녹음, 성장 곡 탭 "최근 분석한 녹음" | 3 | 유지 |
| `recording` | 녹음 재생(옛) | `app/collection-ui.js:24` | 옛 링크 | – | **통합**: 곡 있으면 `growth-song`으로 리다이렉트, 없으면 재생 |
| `import-hub` | 기존 자료 가져오기 | `app/import-hub.js:357` | 전체 녹음 +, 설정 | 3 | 유지 |
| `song-suggest` / `song-transcript` | 곡 확인 / 전사 확인 | `app/song-suggestions.js:632/679` | 오늘 알림 종, 가져오기 결과 | 2–3 | 유지 |
| `processing-log` | 처리 내역 | `app/processing-log.js:31` | 알림 종, 설정 | 2–3 | 유지 |
| `calendar` | 기록(달력) | `views-lessons.js:340` | 내비 | 1 | **통합**: 플래너 월간·주간 |
| `lessons` / `lesson` | 레슨 목록 / 레슨 | `views-lessons.js:187/208` | 기록, 오늘 다가오는 일 | 2–3 | 유지(→ 보관함 › 레슨) |
| `homework` | 숙제 | `views-lessons.js:89` | 기록, 곡 상세 | 2 | **통합**: 플래너·홈 |
| `lesson-ai` | 레슨 숙제 후보 | `app/lesson-ai.js:3` | 레슨, 레슨 지적 | 4 | 유지(깊음) |
| `performances` / `show` | 나의 공연 / 공연 | `app/repertoire.js:229/235` | 기록, 오늘, 곡 상세 | 2–3 | 유지 |
| `vocal-growth` | 성장 › 요약 | `app/growth-month.js:694` | 내비 | 1 | **유지**(성장 홈) |
| `growth-metrics` | 성장 › 지표 | `app/growth-month.js:694` | 성장 탭 | 2 | 유지 |
| `vocal-analysis` | 성장 › 곡 | `app/growth-hub.js:220` | 성장 탭 | 2 | 유지 |
| `growth-song` | 곡 분석(곡 하나) | `app/vocal-lab.js:1280` | 곡 탭, 곡 상세, 지표 행 | 3 | 유지 |
| `growth-report` | 리포트 / 기간 리포트(`/week/<monday>`, `/month/<YYYY-MM>`, `/all`) | `app/growth-lab.js:125` → `growth-month.js V.growthPeriodPage` | 성장 헤더 리포트 알약, 요약 한마디, 홈 지난주 요약 | 2 / 3 | **유지** |
| `growth-basis` | 분석 기준·뺀 것 | `app/growth-lab.js:167` | 지표 각주, 리포트 | 3 | 유지 |
| `practice-stats` | 연습 시간 자세히 | `app/views-more.js:284` | 요약 연습량 타일, 리포트, 기간 리포트 하단 | 2–3 | **통합**: 기록 탭 월 요약·주간 요약 연습 부분과 중복 |
| `lab-reports` | 리포트 보관함 | `app/vocal-lab.js:1368` | 리포트, 곡 탭, 곡 분석 더보기 | 3 | **개선**: 이름 "보관함"이 새 IA 탭명과 충돌 |
| `listen` | 듣고 고르기(+들어 본 평가·귀와 숫자) | `app/listen-session.js:383` | 곡 탭 상단, 곡 하나, 베스트 카드 | 3 | 유지 |
| `levels` (`/<area>`) | 단계 / 기본기 영역 | `app/levels.js:251` | 오늘 단계 칩, 요약 단계 카드 | 2 | 유지(역량별 리포트 후보) |
| `voice-path` | 소리 길 흔적(시험판) | `app/voice-path.js:593` | 곡 탭 하단, 단계 › 소리 길 | 3–4 | **제거 후보(검토)**: 시험판·진입 깊음. 사용량 데이터 없음 |
| `next-practice` | 다음 연습 | `app/next-practice.js:269` | 오늘 목표 시트 "전체 보기", 요약 다음 연습, 곡 분석 | 3 | **통합**: `practice-review`와 같은 제목 |
| `practice-review` | 다음 연습(추천 초안) | `app/practice-review.js:3` | 다음 연습 항목 | 4 | **통합 후보**: 이름 중복, V5 문서도 지적 |
| `precision-measurement` | 발성 정밀 측정 | `app/precision-session-ui.js:65` | 리포트, 다음 연습, 같은 과제 | 3 | **개선**: 기기 전용 저장 |
| `precision-report` | 발성 정밀 리포트 | `app/precision-report-ui.js:89` | 곡 탭·곡 분석에 주입된 행, 소리 길 | 3–4 | 개선(주입식 진입) |
| `song-mismatch` | 곡 점검 | `app/song-check.js:73` | 곡 탭 경고(조건부) | 3 | 유지 |
| `reanalyze-old` | 옛 분석 다시 하기 | `app/reanalyze-old.js:180` | 분석 기준 안 진입 | 4 | **제거 후보(검토)**: 일회성 이전 도구, 다 끝나면 숨김 |
| `settings` 및 `storage`, `data-export`, `shares`, `upload-check`, `bt-test` | 설정·관리 | `views-more.js:404` 등 | 헤더 톱니 | 1–2 | 유지(`upload-check`, `bt-test`는 진단 도구 → 설정 깊은 곳 유지) |

### 4.3 옛 주소 리다이렉트 [코드]

| 옛 주소 | 가는 곳 | 근거 |
|---|---|---|
| `#/growth` | `#/vocal-growth` | `views-more.js:282` |
| `#/vocal-growth/training`, `#/vocal-training` | `#/home`(연습하기 부분 스크롤) | `growth-month.js:701`, `growth-hub.js:244` |
| `#/vocal-growth/analysis` | `#/vocal-analysis` | `growth-month.js:702` |
| `#/vocal-growth?mode=monthly` | `#/vocal-growth?period=month` | `growth-month.js:705` |
| `#/vocal-growth?changes=1`, `?gc=<id>`, `#/growth-changes` | `#/growth-metrics?period=…&gc=<id>` | `growth-month.js:706,724` |
| `#/growth-flow?period=…` | `#/growth-report/<kind>/…` (`gc`가 있으면 지표) | `monthly-growth.js:412-421` |
| `#/weekly-summary?week=` | `#/growth-report/week/<monday>` | `weekly-summary.js:216-219` |
| `#/growth-lab`, `#/growth-report/<잘못된 값>` | `#/growth-report` | `growth-lab.js:130,136` |
| `#/growth-ear` | `#/listen?ear=1` | `listen-session.js:402` |
| `#/roadmap` | `#/levels` | `roadmap.js:24` |
| `#/vocal-lab/<songId>` | `#/growth-song/<songId>`(쿼리 유지) / 곡 없으면 `#/vocal-analysis` | `vocal-lab.js:1251,1270` |
| `#/recording/<id>` | 곡 있으면 `#/growth-song/<songId>?a=<id>` | `collection-ui.js:30` |
| `#/compare?a=&b=` | `#/vocal-lab/<songId>?…&compare=1` → `growth-song` | `views-more.js:270` (`VZ.nav`로 이동: replace가 아니라 기록이 한 단계 더 남음) |
| `#/analysis/<id>` | `#/take/<id>?detail=1&from=growth` | `analysis.js:489` |
| 미등록 이름 | `home` | `core.js parse` |

`student-home-app.js applyTheme`는 `#/growth`일 때 내비를 **오늘**로 강조하는 옛 규칙이 남아 있다(곧바로 `#/vocal-growth`로 바뀌므로 영향은 짧음) [코드] — 개선 필요(정리 대상).

### 4.4 AS-IS 화면 연결도 (Mermaid)

```mermaid
flowchart LR
  subgraph NAV[하단 내비 + 녹음 버튼]
    T1[오늘 #/home]
    T2[내 곡 #/songs]
    T3[기록 #/calendar]
    T4[성장 #/vocal-growth]
    MIC((녹음 #/record))
  end
  T1 --> PS[오늘의 연습 #/practice-set] --> GP[따라 하기 #/guided-practice]
  PS --> VC[보이스 체크 #/voice-check]
  T1 --> LV[단계 #/levels]
  T1 -->|목표 시트| NP[다음 연습 #/next-practice] --> PR[다음 연습 추천 #/practice-review]
  T1 -->|다가오는 일| LS[레슨 #/lesson/id]
  T1 -->|지난주 요약| RW[주간 요약 #/growth-report/week]
  T1 -->|알림 종| SS[곡 확인 #/song-suggest]
  T1 -->|알림 종| PL[처리 내역]
  T2 --> SONG[곡 상세 #/song/id] --> GS[곡 분석 #/growth-song/id]
  T2 --> LIB[전체 녹음 #/library] --> TAKE[녹음 #/take/id]
  LIB --> IMP[가져오기 #/import-hub]
  LIB --> TIDY[녹음 정리] --> PAST[지난 녹음 묶기]
  T3 --> LES[레슨 목록] --> LS --> LAI[레슨 숙제 후보]
  T3 --> HW[숙제 #/homework]
  T3 --> PRC[연습 기록 #/practices]
  T3 --> PERF[나의 공연] --> SHOW[공연]
  T3 -->|헤더 차트| CSUM[이번 달 연습 요약]
  T4 --> GM[지표 #/growth-metrics]
  T4 --> GA[곡 #/vocal-analysis]
  T4 -->|리포트 알약| GR[리포트 #/growth-report]
  T4 -->|연습량 타일| PST[연습 시간 #/practice-stats]
  T4 -->|목 상태 타일| VC
  T4 -->|단계 카드| LV
  T4 --> NP
  GM --> GS
  GM --> GB[분석 기준 #/growth-basis] --> RO[옛 분석 다시 하기]
  GA --> GS
  GA --> LIS[듣고 고르기 #/listen]
  GA --> LAB[리포트 보관함 #/lab-reports]
  GA --> VP[소리 길 흔적 #/voice-path]
  GA --> PRR[정밀 리포트 #/precision-report]
  GA --> SM[곡 점검 #/song-mismatch]
  GA --> TAKE
  GR --> RP[기간 리포트 주·월·전체]
  GR --> LAB
  GR --> PM[정밀 측정 #/precision-measurement]
  GR --> GB
  GR --> PST
  RP --> PST
  LV --> VP
  GS --> LIS
  GS --> LAB
  GS --> PRR
  MIC --> REC[녹음 저장 → 연습 기록/곡]
```

### 4.5 중복·깊은 진입·고아 경로

**중복 화면(같은 숫자를 다른 곳에서 다르게 보여 줌)** [코드]
1. **연습 시간**이 6곳: 오늘 링·이번 주 시트(`student-home-model.js`), 기록 달력 링(`views-lessons.js dayButton`), 기록 "이번 달 연습 요약"(`calendar-summary.js summarize`), 성장 요약 연습량(`growth-me-model.js practice`), 연습 시간 자세히(`views-more.js:284`), 주간 요약(`weekly-summary-model.js build`). 모두 `VzipPracticeTime`을 쓰지만 **포함 범위가 다르다**: 기록 월 요약은 트레이닝 제외·녹음 1개=1회, 연습 시간 자세히는 트레이닝 포함.
2. **"다음 연습" 이름의 화면 2개**: `#/next-practice`, `#/practice-review`(제목 모두 "다음 연습").
3. **"보관함"**: 성장의 `#/lab-reports`(리포트 보관함)와 새 IA의 보관함 탭이 이름이 겹침. V4 IA에서 옛 "보관함"은 내 곡 › 전체 녹음으로 사라졌다(V4 문서 Target IA).
4. **주간 보기 3종**: 오늘의 주 줄(월요일 시작, 기기 날짜), 기록 주 줄(`record-week-model.js`: **일요일 시작**), 성장 주(월요일, **한국 시간** `growth-month-model.period`). 같은 "이번 주"가 화면마다 다른 날짜 묶음이 될 수 있다.
5. **만족도**: 연습 별점 추이(`practice-stats`)와 녹음 만족도(`vocal-lab.js METRICS rating`)가 별개.

**깊은 진입(4탭 이상)**: 옛 분석 다시 하기(성장→리포트→분석 기준→진입 = 4), 레슨 숙제 후보(기록→레슨 목록→레슨→후보 = 4), 지난 녹음 묶기(4), 다음 연습 추천(오늘→목표 시트→전체 보기→항목 = 4), 소리 길 흔적(단계 경유 4).

**고아에 가까운 경로(들어오는 곳 1곳 또는 주입식)**: `reanalyze-old`(분석 기준 1곳), `song-mismatch`(곡 탭 조건부 경고 1곳), `precision-report`(다른 화면 DOM에 MutationObserver로 행을 끼워 넣음 — 진입 링크가 해당 화면 코드에 없음), `practice-review`(다음 연습 항목에서만).

**적게 쓰일 것으로 보이는 기능**: 사용량 측정 코드는 없다(분석 이벤트 수집 grep 결과 없음). 시험판 표기(`voice-path`), 진단 도구(`bt-test`, `upload-check`), 일회성 이전 도구(`reanalyze-old`), 기기 전용인 정밀 측정(20과제)은 코드 구조상 사용 빈도가 낮을 것으로 **추정**만 한다.

---

## 5. 관계·집계 규칙 (지표별 정의와 최소 데이터 규칙)

### 5.1 공통 규칙 [코드]
- **어떤 녹음이 성장에 들어가나**: `app/growth-dataset.js RULES` 하나에서 정한다. `verdict`(판정): 곡 녹음, 연습실 제출·트레이닝 연습 제외, 영상 포함. `verdictWithPractice`(연습 녹음 포함 스위치 ON). `songList`, `songCard`. 제외 사유 `REASONS`(no-song, song-missing, practice-room, training-practice, video, deleted, no-analysis, unreliable, no-date, unassigned).
- **신뢰도**: 분석 버전 v1/v2만 읽고(`VERSIONS=[1,2]`), 분석기 자체 판단 `VZ.analysisReliable`을 그대로 사용.
- **날짜**: 녹음 날짜 = `recordedDate`, 없으면 생성 시각의 **한국 날짜**(`growth-dataset.js dateOf/koreaDay`). 반면 `VZ.today()`는 **기기 날짜**(`core.js:141`).
- **연습 시간**: `VzipPracticeTime.actualMinutes` = `manualMinutes ?? minutes`, `practiceTimeSource==='unconfirmed'`이면 0. 같은 id는 `updatedAt`이 큰 것 하나(`records`). **녹음 길이는 연습 시간에 넣지 않는다**(`practice-time-model.js`, 계약 `docs/planning/PRACTICE_TIME_CONTRACT.md`).
- **판정 보류**: `growth-metrics-model.js HOLD`의 사유 문구 한 곳(no-data, no-pair, no-earlier, same-day, version-mixed, v1, reanalyze, confidence, few-notes, few-phrases, tempo, key-shift, no-stable, few-high, few-bands, few-recordings, scattered). "비슷함" = 변화가 `max(floor, rel×이전값)`보다 작음.
- **측정 방식 일치**: 녹음 그대로 / MR 빼고 / AI 분리 후(`overall-growth-model.js methodOf`)가 같아야 짝이 됨(`growth-changes-model.js`).

### 5.2 지표별

| 지표 | 무엇을 | 데이터 | 최소 데이터·보류 규칙 |
|---|---|---|---|
| 음정 정확도 `intonation` | 가장 가까운 반음과의 평균 오차(cent). 악보/원곡 비교가 있으면 "맞은 음 비율"을 근거로 보조 표시 | `analysis.metrics.intonation.meanAbsCents` | 음 5개 이상(`minIntonationNotes`), 악보 공통음 8개(`scoreNotes`), 비슷함 `floor 3, rel .10` |
| 음정 안정성 `stability` | 0.5초 이상 지속음의 흔들림(비브라토 제거) | `metrics.stability.wobbleCents` | 지속음 3개(`minStabilityNotes`), `floor 2, rel .10` |
| 음역 `range` | 안정 최고음·주 가창 음역. **좋고 나쁨 판정 안 함** | `metrics.range`(v2) | 키 이동 2반음 이상이면 보류. 음역 흐름은 한 달 녹음 3개 이상(`growth-range-model.js RULES.minSamples`) |
| 호흡 유지 `phrase` | 같은 프레이즈 길이(템포 보정) | `metrics.breath`, 프레이즈 매칭 | 매칭 3쌍 이상, 템포 0.85–1.15 |
| 고음 안정성 `high` | 같은 고음 구간 흔들림·유지 시간 | `G.single(...).high` | 고음 지속음 2개 이상 |
| 파사지오 `passaggio` | 흔들림이 튀는 음역. **참고만** | 녹음별 | 믿을 만한 녹음 5개 이상 중 50% 이상 재현 |
| 곡 한마디(verdict) | 처음 vs 최근 같은 방식 녹음 비교 결과 한 단어 | `growth-song-model.js verdict` | 분석 녹음 2개 미만이면 "녹음 하나"/"분석 전" |
| 기간 비교(달라진 것) | 그 기간 최신 vs 이전 기간 최신(같은 곡·방식·버전) | `periodReport`, `monthlyGrowthDetail` | 같은 날 쌍 제외, 같은 곡 없으면 빈 상태 문구 |
| 지표 흐름(버킷) | 기간 종류별 평균점: 주→하루, 월→주(월요일), 전체→월(18개월 넘으면 분기) | `growth-me-model.js buckets/bucketUnit` | 점 2개 미만이면 "쌓이면 그려요" |
| 처음·평균·최고 | 버킷 평균의 처음·최고, 전체 평균·개수 | `growth-me-model.js stats` | — |
| 연습량 | 기간 직접 입력 분, 일평균 누적선, 이전 기간 대비 | `growth-me-model.js practice` | 이전 기간 없으면 비교 없음 |
| 목 상태 | 보이스 체크 자기 평가 1–5의 하루 점, 평균과 단어(많이 지침…아주 좋음) | `practices[].voiceCheck.selfRating`, 보이스 체크 녹음 | 평가 없는 날은 "체크만" |
| 연습 구성 | 곡(분)·기본기(트레이닝 분)·녹음 길이 | `growth-me-model.js mix` | **합계가 연습 분 + 녹음 길이**(개선 필요, 7장) |
| 주간 요약 | 분·연습한 날·연속일·지난주 대비·주간 목표 대비 %, 곡 Top3, 목표 완료/전체, 반복 목표, 숙제 연결 연습 수, 녹음 수·분석 수, 성장 최대 3곡, 레슨, 새 숙제 | `weekly-summary-model.js build` | 보이스 체크·세트 섹션은 데이터 있을 때만 |
| 월별 리포트 | 6지표의 이 달 값(믿을 만한 녹음 평균)·지난달 대비(두 달 모두 부른 곡, 곡별 동일 가중) | `monthly-growth.js measure/monthlyAggregates` | "비교 가능한 동일 곡 녹음이 부족" 문구 |
| 전체 리포트 | 곡별 처음 vs 최근(같은 버전), 곡 동일 가중, 월별 흐름(한 버전만) | `overall-growth-model.js calculate` | v1/v2 섞지 않음 |
| 귀와 숫자 | 들어 본 평가와 숫자 움직임이 같은 쪽인지 | `ear-agreement-model.js build` | 사용 가능한 평가 3개 이상(`MIN_VERDICTS`) |
| 정밀 리포트 비교 | 같은 엔진·과제·모음·환경·음량·clean·범위·음높이 ±100cent·음량 ±3이면 비교 | `precision-report-model.js compare` | 추세는 비교 가능한 날짜 3개 이상(`trend`) |
| 큰 단계 Lv | 꾸준함 점수(세트 30, 시작 10, 기록 10, 보이스 체크 5, 곡 녹음 5, 지적 체크 10+…, 하루 60 상한) | `levels-model.js POINTS` | 도달한 최고 Lv는 내려가지 않음(저장) |
| 기본기 단계 | 8영역(호흡·음정·지속음·소리 길·음역·고음·비브라토·리듬) × 5단계 | `levels-model.js SKILLS`, 세트 `measures[]` | 서로 다른 2일 충족(`RULES.days`), 처음 3번 잴 때까지는 "기준 맞추는 중"(`RULES.calibrationTimes`, 2026-12-03 전에는 첫 측정 후 14일), 유지 = 최근 14일 |
| 로드맵(손볼 곳) | 최근 녹음 중앙값이 선을 넘은 영역, 없으면 기본기 초점 | `roadmap-model.js build`, `practice-tips.js` | 믿을 만한 녹음 3개 이상(`MIN_TAKES`), 최대 2개 |

### 5.3 연결 id
- 녹음↔곡 `media.songId`, 녹음↔연습 `practices[].mediaIds`, 녹음↔레슨 `lessons[].recordings[].id`.
- 숙제 수행 = `practices[].completed[]`에 숙제 id(`homeworkRows`). 목표↔출처 `dailyGoals.source/sourceId`(homework, recommendation, personal, 월간 계획 id).
- 다음 연습 항목 병합: 같은 정규화 제목+곡 또는 id 연결(`growth-next-model.js merge`).

---

## 6. 새 요구사항과의 겹침

### 6.1 리포트 단위

| 단위 | 지금 | 재사용 | 확장 | 새로 |
|---|---|---|---|---|
| 일간 | **미구현**(재료 있음) | 오늘 링·`todayPractice`, 기록 일자 요약 줄, 보이스 체크 결과 | `growth-month-model.period`에 `'day'` 추가, `growth-me-model.buckets`의 day 단위 | 일간 리포트 화면·일지 |
| 주간 | **구현 완료** | `weekly-summary-model.build`, `#/growth-report/week/<monday>` | 목표 달성률·컨디션 항목 추가 | — |
| 월간 | **구현 완료** | `monthly-growth.js`, `monthlyGrowthReports` 보관 | 플래너 월간 목표 대비 줄 | — |
| 연간 | **미구현** | `overall-growth-model trend`(월별), `period('all')` | `period('year')`, 연간 정체성(목표) | 연간 리포트 |
| 곡별 | **구현 완료** | `#/growth-song/<id>`, `V.growthSong.month` | 곡 레퍼토리 목표 연결 | — |
| 역량별 | **부분 구현** | `#/levels/<area>`, `growth-me-model.tiles` | 녹음 지표(6지표)와 기본기 8영역 연결표(`roadmap-model TIP_AREA`가 into→pitch, wob→sustain, vib→vibrato, phr→breath만 연결) | 호흡 지지·파사지오 역량 정의(현재 파사지오는 참고만) |
| 레슨 전후 | **미구현** | `growth-between-model.js`(두 녹음 사이 레슨) | 레슨 날짜를 기준으로 전/후 녹음 짝짓기 | 레슨 전후 리포트 |
| 목표별 | **부분 구현** | `plan-outcome-model`(계획 실천률·전/중 지표), `settings.growthTargets` | dailyGoals·루틴 단위 달성률 | 목표별 리포트 |

### 6.2 지표

| 지표 | 계산 여부 | 근거 |
|---|---|---|
| 총 연습 시간 | **있음** | `VzipPracticeTime.entries` 여러 화면 |
| 연습 횟수 | **있음(정의 3개)** | 기록 월 요약: 연습 기록 1건 또는 미연결 녹음 1개 = 1회(트레이닝 제외, `calendar-summary.js`); 연습 시간 자세히: 기록 건수(`views-more.js:388`); 성장: 연습한 날 수(`growth-month-model.done`) — **통일 필요** |
| 곡별 시간 | **있음** | `practice-stats` 곡별 연습량, 주간 Top3, 기록 월 요약 순위 |
| 목표 달성률 | **부분** | 주간 목표 시간 대비 %(`weekly-summary-model` `ratio`), 오늘 목표 완료 n/m, 월간 계획 실천률(`plan-outcome`) |
| 숙제 완료율 | **미구현(개수만)** | 완료 숙제 수·남은 수(`views-more.js:313,393`), 숙제 연결 연습 수(주간). 비율 없음 |
| 만족도 변화 | **부분** | 연습 별점 추이 최근 14개(`views-more.js:354`), 녹음 만족도는 곡 분석 표에만 |
| 음정 안정성 변화 | **있음** | `stability` 지표, 기간·곡 비교 |
| 비브라토 변화 | **부분** | 녹음 성장 지표에는 없음(`monthly-practice-plans.js` 주석: "vibrato has no growth measure"), 기본기 단계 `vibrato` 영역(세트 측정), 로드맵 `vib` 팁, 정밀 측정 비브라토 과제 |
| 역량별 자기평가 | **미구현** | 자기평가는 목 상태 1–5뿐 |
| 발성 재현율 | **미구현** | 발성 감각 보관 기능 없음 |
| 컨디션 상관 | **미구현** | 목 상태와 지표·연습의 상관 계산 없음 |

### 6.3 작업지시서의 새 IA와 현재 IA 비교

| 새 영역 | 현재 대응 화면 | 중복 | 옮기거나 깨지는 것 |
|---|---|---|---|
| **홈**: 오늘 일정·목표·숙제·컨디션 | 오늘(오늘의 연습 카드=목표+세트+타이머, 이번 주 링, 다가오는 일=레슨·무대+숙제 수, 단계 칩, 오늘 부를 곡, 지난주 요약, 알림 종) | 오늘 링 ↔ 기록 링 ↔ 성장 연습량 | 컨디션 5단계는 지금 보이스 체크 안에만 있음 → 홈 입력이 생기면 `voiceCheck.selfRating`과 **같은 값인지 다른 기록인지** 결정 필요. 단계 칩·오늘 부를 곡을 홈에 남길지 결정 |
| **플래너**: 연간·월간·주간 | 기록 달력(월·주 보기), 오늘의 목표 시트(시간 목표 `practicePlans week:/day:`), 반복 목표(`kind:'routine'`), 월간 곡 연습 계획(`kind:'monthly-vocal'`, 월별 리포트 안에 숨어 있음) | 주 정의 3종(4.5) | 기록 탭(`tab:'calendar'` 8곳, `#/calendar` 링크 3곳)이 사라지거나 이름이 바뀜. 레슨·숙제·연습 기록의 탭 귀속 재지정 필요. 연간은 신규 |
| **녹음** | 떠 있는 버튼 → `#/record`; 연습형 녹음(세트·보이스 체크·연습실·따라 하기·정밀 측정) | — | V4/V5 규칙 "녹음은 5번째 내비가 아님"과 충돌 → 오너 결정 필요. 오늘 탭의 연습하기 문(V5 Flows "one door")을 녹음 탭으로 옮길지 |
| **보관함**: 녹음·곡·악보·레슨·발성 감각 | 내 곡(곡별·전체 녹음·곡 상세의 악보 탭), 레슨 목록, 나의 공연, 리포트 보관함 | "보관함" 이름(리포트 보관함) | 내 곡 탭 → 보관함 탭으로 바뀌면 `tab:'songs'` 화면들과 `#/library` 링크 16곳 영향. 악보는 지금 곡 상세 안 탭만 있고 단독 목록 없음. 발성 감각은 신규 |
| **성장** | 요약·지표·곡·리포트·단계·듣고 고르기·정밀 | 연습 시간 자세히 ↔ 기록 월 요약 | 대부분 유지. "기간 리포트"에 일·연 추가, 역량별·레슨 전후·목표별은 리포트 목록에 행 추가가 자연스러움 |

**오너 요청(성장 하위 화면 기능별 합치기, 중복 싫음)과의 관계**: 성장은 2026-11-29 합치기에서 이미 옛 곡마다 자세히·지난 흐름·귀와 숫자·로드맵·연구소를 각각 지표·기간 리포트·듣고 고르기·단계·리포트로 합쳤다(`growth-hub.js:1-16`, `growth-lab.js:1-12`). 남은 중복은 **연습 시간 화면(성장 ↔ 기록)**, **다음 연습 두 화면**, **보관함 이름** 세 가지다.

### 6.4 TO-BE 화면 연결 초안 (Mermaid, 오너 제안 내비: 홈 · 플래너 · 녹음 · 보관함 · 성장)

점선(`-.->`)은 "기존 화면이 새 화면에 데이터를 공급"한다는 뜻이다. **초안이며 승인 전 구현하지 않는다.**

```mermaid
flowchart TB
  subgraph NAV2[새 하단 내비]
    H[홈]
    P[플래너]
    R((녹음))
    A[보관함]
    G[성장]
  end
  %% 홈
  H --> HW[이번 주 목표 진행]
  H --> HQ[빠른 실행: 연습 녹음 · 일지 작성 · 오늘의 컨디션 5단계 얼굴]
  H --> HL[다음 레슨까지: 남은 숙제 · 집중 곡]
  OLD_WEEK[오늘 이번 주 시트 student-home-model week]:::old -.-> HW
  OLD_PLANS[practicePlans week:/day: targetMinutes]:::old -.-> HW
  OLD_GOALS[dailyGoals · 반복 목표 routine]:::old -.-> HW
  OLD_VC[보이스 체크 selfRating 1-5]:::old -.-> HQ
  OLD_PS[practiceSheet 직접 적기]:::old -.-> HQ
  OLD_UP[다가오는 일 upcomingCards · lessonHomework]:::old -.-> HL
  OLD_PICK[오늘 부를 곡 song-pick-model]:::old -.-> HL
  %% 플래너
  P --> PY[연간 - 신규]
  P --> PM[월간]
  P --> PWK[주간]
  P --> PD[일간·일지]
  OLD_CAL[기록 달력 #/calendar]:::old -.-> PM
  OLD_MVP[월간 곡 연습 계획 monthly-vocal]:::old -.-> PM
  OLD_CSUM[이번 달 연습 요약]:::old -.-> PM
  OLD_STRIP[기록 주 줄 record-week-model]:::old -.-> PWK
  OLD_HWK[숙제 #/homework]:::old -.-> PWK
  OLD_SET[오늘의 연습 #/practice-set]:::old -.-> PD
  OLD_PRC[연습 기록 #/practices]:::old -.-> PD
  %% 녹음
  R --> RR[녹음 스튜디오 #/record]
  R --> RT[트레이닝 녹음]
  OLD_VCS[보이스 체크 · 연습실 · 따라 하기 · 정밀 측정]:::old -.-> RT
  %% 보관함
  A --> AR[녹음]
  A --> AS[곡]
  A --> AN[악보]
  A --> AL[레슨]
  A --> AV[발성 감각 - 신규]
  OLD_LIB[전체 녹음 #/library · #/take]:::old -.-> AR
  OLD_SONGS[내 곡 #/songs · #/song]:::old -.-> AS
  OLD_SC[곡 상세 악보 탭]:::old -.-> AN
  OLD_LES[레슨 목록 · 레슨 · 공연]:::old -.-> AL
  %% 성장
  G --> GSUM[요약]
  G --> GMET[지표]
  G --> GSONG[곡]
  G --> GREP[리포트: 일·주·월·연·곡·역량·레슨 전후·목표]
  OLD_GH[#/vocal-growth · #/growth-metrics · #/vocal-analysis]:::old -.-> GSUM
  OLD_GR[#/growth-report · 주간 요약 · 월별 · 전체]:::old -.-> GREP
  OLD_LV[단계 #/levels]:::old -.-> GREP
  OLD_PST[연습 시간 #/practice-stats]:::old -.-> GREP
  OLD_LAB[리포트 보관함 #/lab-reports]:::old -.-> GREP
  OLD_PO[계획 결과 vocalPlanReports]:::old -.-> GREP
  OLD_BTW[그 사이에 한 것 growth-between]:::old -.-> GREP
  classDef old fill:#F3ECFF,stroke:#7A32F5,color:#344054
```

이 초안에서 깨지는 것(사전 목록): 탭 키(`home/songs/calendar/growth`)와 `data-nav`, `tabFrom`, `growth-hub.js HOME_OF`, 하드코딩된 해시 링크(앱·디자인 시스템 JS 전체에 `#/…` 문자열 약 430개), 내비 관련 Playwright 테스트(`student-home.spec.cjs`, `growth-b4-lab.spec.cjs`, `calendar-summary.spec.cjs` 등), 승인 홈 HTML이 내비 4개를 검사하는 코드(`student-home-html.js source`: `.vz-nav-item` 4개가 아니면 오류). 옛 주소는 V5 규칙대로 **리다이렉트로 보존**해야 한다.

---

## 7. 통합 위험

| 위험 | 심각도 | 내용 | 근거 |
|---|---|---|---|
| 화면을 열면 저장(쓰기-읽기 혼합) | 중 | 성장 요약·리포트·보관함을 열면 끝난 달의 `monthlyGrowthReports`가 저장되고, 단계·오늘을 열면 `level-state`가 저장됨. 두 기기에서 동시에 열면 같은 id 행이 각각 생김(병합은 id 기준이라 손실은 적으나 동기화 횟수·충돌 검토 필요). 리포트가 "그때 값"으로 고정되므로 이후 재분석과 숫자가 달라질 수 있음 | `monthly-growth.js archiveMonths`, `levels.js keepReached` |
| 이중 집계 | 중 | 성장 "연습 구성" 합계 = 연습 분 + 녹음 길이(녹음하며 연습하면 같은 시간이 두 번). 화면에 구분 표시는 있음 | `growth-me-model.js mix` |
| 정의 불일치 | 중 | 주 시작(월/일), 날짜 기준(한국 시간/기기 시간), 연습 횟수 3정의, 트레이닝 포함 여부가 화면마다 다름 → 플래너의 "이번 주 목표 진행"과 성장 주간이 다를 수 있음 | 4.5, 6.2 |
| 기기 전용 데이터 | 중 | 정밀 측정 결과·세션이 IndexedDB·localStorage에만 있어 다른 기기·재설치 시 없음. 다음 연습·같은 과제 변화도 기기마다 다름 | `precision-result-store.js`, `precision-session-ui.js:4` |
| 새 목록 추가 시 핵심 파일 수정 | 중 | 새 최상위 목록은 `core.js ARRAYS`에 넣어야 추적·삭제 표식이 됨. V5 규칙은 "새 최상위 목록 금지, 기존 목록에 `kind` 행으로" | `core.js:7`, V5 Hard limits |
| 편집·삭제 일관성 | 낮음~중 | 성장 모델은 `deleted` 목록을 매번 걸러 읽음. 단 `calendar-summary.js`는 `deleted`를 다시 거르지 않음(행이 제거되면 영향 없음, 병합으로 되살아난 행이 있을 때만 차이) — 조사 필요 | `calendar-summary.js summarize` |
| 개인정보 | 낮음 | AI 종합은 지표 요약·청취 기록만 보내고 파일은 안 보냄(보내기 전 확인). 주간 AI 없음. 기기 편의 키(`vzip:growth-period` 등)는 계정 범위가 아닌 일반 localStorage(민감 정보 아님) | `growth-lab.js aiHtml`, `growth-hub.js` |
| iOS Safari 한계(검증 안 함) | 중 | `index.html`이 스크립트 188개를 순서대로 불러옴. 성장 화면은 열 때마다 전체 녹음 목록으로 모델을 다시 만듦(마이크로태스크 캐시). 큰 라이브러리에서 메모리·속도 확인 필요. localStorage 용량 한도(전체 JSON 한 키) | `index.html`, `growth-dataset.js V.growthDataset` |
| 내비 변경 시 기록 동작 | 중 | 성장 탭 전환은 `location.replace`(기록 안 쌓음). 새 내비에서 같은 규칙을 지키지 않으면 뒤로 동작이 바뀜 | `growth-hub.js go` |

---

## 8. 열린 질문

1. 녹음을 **하단 내비 항목**으로 둘지(오너 제안) 지금처럼 **떠 있는 버튼**으로 둘지(V4·V5 규칙). 둘 다면 중복 진입.
2. 홈의 "오늘의 컨디션 5단계 얼굴"은 보이스 체크의 `selfRating`(1–5, 단어: 많이 지침~아주 좋음)과 **같은 값**인가, 녹음 없이 남기는 **별도 기록**인가? 별도면 어느 기존 목록의 어떤 `kind`로?
3. 플래너의 "주"는 월요일 시작(성장·홈)인가 일요일 시작(기록 달력)인가? 날짜는 한국 시간 기준인가 기기 기준인가?
4. "연습 횟수"의 공식 정의(기록 건수 / 연습한 날 / 녹음 포함 회수)?
5. 기록 탭이 없어지면 레슨·숙제·연습 기록·나의 공연은 플래너와 보관함 중 어디에 속하나?
6. 리포트 보관함(`#/lab-reports`)의 새 이름(보관함 탭과 충돌).
7. `#/practice-review`와 `#/next-practice` 통합 여부.
8. 정밀 측정 결과를 클라우드에 동기화할지(지금은 기기 전용).
9. 비브라토·호흡 지지·파사지오를 "역량"으로 리포트할 때 녹음 지표(6지표)와 기본기 8영역 중 무엇을 기준으로 삼을지. 파사지오는 지금 "참고, 선생님 판단"으로만 표시됨.
10. 사용량(어떤 화면이 실제로 쓰이는지) 근거가 없음 — 제거 후보 판단 전에 기기 내 익명 화면 진입 횟수 같은 측정이 필요한가?

---

## 9. 서비스 점수 (1–5, 코드 근거 기준. 실제 기기 검증 없음)

| 항목 | 점수 | 근거(좋은 점 / 나쁜 점) |
|---|---|---|
| 사용 편의성 | **3** | 좋음: 내비 4개 + 떠 있는 녹음 버튼이 일관됨, "한 가지 일에 한 문"(V5 Flows), 성장 탭 전환이 기록을 쌓지 않음, 옛 주소가 모두 새 위치로 감, 빈 상태 문구가 무엇이 부족한지 말함(판정 보류 사유). 나쁨: 성장 아래 화면이 많고(요약·지표·곡·리포트 + 약 12개 하위) 4탭 이상 깊은 화면 5개, 같은 이름 화면(다음 연습 2개, 보관함), 연습 시간이 6곳에 서로 다른 범위로 표시, 정밀 리포트 진입이 주입식 |
| 데이터 정합성 | **3** | 좋음: 성장 녹음 포함 규칙 한 곳(`growth-dataset.js RULES`), 연습 시간 모델 한 곳(녹음 길이 제외, id 중복 제거), v1/v2·측정 방식·같은 날 쌍을 섞지 않는 비교 규칙, 삭제 표식에 `seen` 버전까지 기록. 나쁨: 주 시작·날짜 기준·연습 횟수 정의가 화면마다 다름, 연습 구성 합계에 녹음 길이 포함, 화면을 열 때 저장하는 리포트 고정본, 정밀 데이터 기기 전용 |
| 확장성 | **2** | 좋음: 순수 모델(UMD) + Node 테스트(성장 13파일 124개 통과), 새 기록은 기존 목록에 `kind` 행으로 넣는 규칙. 나쁨: 빌드·모듈 체계 없이 전역 `VZ`와 스크립트 188개 순서 의존, 경로 등록이 40여 파일에 흩어짐, 해시 링크 문자열 약 430개 하드코딩, 화면이 HTML 문자열 조립, 새 목록은 `core.js ARRAYS` 수정 필요 → 새 내비·플래너 도입 비용이 큼 |
| 안정성 | **3** | 좋음: `VZ.change` 실패 시 되돌림, 저장 안 한 시트·녹음 중 이동 확인, 화면마다 try/catch 후 "기록은 그대로" 문구, 옛 경로 보존, 목록 실패 시 기기 목록으로 표시. 나쁨: 실제 iPhone 검증은 이 분석에서 하지 않음, 열 때마다 전체 목록 재계산, 단일 localStorage 키 용량, 기기 전용 저장소, Playwright 화면 테스트는 이번에 실행하지 않음 |

---

## 10. 디자인 시스템 (새 화면이 따라야 할 규칙)

현재 기준 문서: **`docs/design/VOCALZIP_DESIGN_SYSTEM_V5_2026-11-20.md`**(초안, v4의 시각 규칙을 모두 유지) + **`docs/design/VOCALZIP_DESIGN_SYSTEM_V4_2026-11-12.md`**(토큰·컴포넌트 표). 값의 원본은 `design-system/tokens.css`(`design-system/TOKEN_REFERENCE.md`), 공통 셸 `design-system/global-app.css`, 컴포넌트 `design-system/components.css`.

새 화면 규칙(문서 + 코드 확인)
1. **저장 계약 불변**: `vocal-zip_mvp_v1`, `vocalzip_media_v1/recordings`, `vocal_data.payload`, billing. **새 최상위 목록 금지** — 기존 목록에 `kind`와 고정 `id`를 가진 행으로(V5 Hard limits).
2. **옛 경로는 리다이렉트로 보존**, 삭제 금지(V5).
3. **연습 시간은 녹음 길이에서 오지 않는다**(V5, `practice-time-model.js`).
4. 남의 소유 파일 수정 금지: `app/analysis.js`, `data-merge.js`, `sync/*`, `cloud-sync.js`, `app/score-ink*.js`, `worker/*`, `supabase/*`, `app/voice-path*.js`, `app/mr-cancel.js`, `app/precision-*.js`(V5).
5. **탭 키 규칙**: 화면은 `tab` 키로 내비 강조를 정함. 여러 탭에서 열리는 화면은 `keep`. 내비는 항상 하나가 켜져 있음(어두운 녹음 화면 제외)(V5 Information structure). 새 내비로 바꾸면 이 표를 함께 갱신해야 함.
6. **컴포넌트 한 번 정의**: 카드·칩·탭바·행·버튼은 `components.css`에만. 화면 CSS는 위치만(V5).
7. 토큰(V4): 바탕 `#F8F6FD`, 면 `#FFFFFF`, 입력 `#F2EFF7`, 강조 `#7A32F5`(눌림 `#6528CA`, 연한 `#F3ECFF`, 선택 `#EDE1FF`), 글자 `#101828/#344054/#475467/#667085/#98A2B3`, 성공·경고·오류 색, 범주색(레슨 `#078994`, 연습 `#7A32F5`, 무대 `#DE3E0A`). 글꼴 Pretendard, 자간 -0.02em. 카드 R20·16px, 버튼 52px R16(작은 44px), 입력 52px R15, 탭 알약 R99 44px, 간격 4·8·12·16·20·24·32·40.
8. **터치 44px 이상**, 320·390·430·820·1180px에서 가로 스크롤 없음(V5).
9. **빈 상태**: 흰 R20 카드, 20px 아이콘 `#98A2B3`, 첫 문장 14/20/600 + 보조 12/18, 행동 하나(`VZ.empty`). **로딩**은 최종 배치 모양의 회색 블록(`VZ.loadingRows`), 목록에 스피너 금지. **오류**는 `VZ.errorBox` + 다시 시도. 새 공통 도우미는 `VZ.helper?.()`로 부르고 없을 때 대체 표시(V5 Component rules).
10. **성장 숫자 고정 테스트**: 성장 화면 숫자는 `tests/growth-characterization.snapshot.json`에 고정 — 숫자가 바뀌면 PR에 이유를 적어야 함(V5 Build order 5).
11. **문구 원칙(코드 주석 공통)**: 숫자는 관찰이지 목소리 평가가 아님, "판정 보류"는 한 번만 + 사유, 분석 안 한 녹음에 값 만들지 않음, 음역·파사지오는 좋고 나쁨 판정 안 함(`growth-metrics-model.js` 머리말, 각 화면 disclaimer).
12. 완료 기준: 자동 테스트 통과 **+ 오너가 iPhone/iPad에서 확인**해야 "완료"(V5 Build order).
