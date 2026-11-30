# Phase 0 AS-IS — 연습·목표·계획·레슨·숙제·캘린더·알림

작성: 2026-11-30 · 브랜치 `docs-planner-phase0` · 기준 커밋 `df6b85a1` (#592)
성격: **읽기 전용 분석**. 코드·DB·운영 데이터 변경 없음. 아래 검증은 가짜 데이터로 순수 모델만 Node에서 실행했다.

표기
- **[코드]**: 코드에서 직접 확인. 경로:함수(또는 줄).
- **[문서]**: 문서에만 적혀 있고 코드로 확인하지 않음.
- **[실행]**: 가짜 데이터로 순수 모델을 Node에서 돌려 확인함. 실제 iPhone·클라우드 검증이 아님.
- 상태: **구현 완료 / 부분 구현 / 미구현 / 개선 필요**
- "실기기 동작"은 어느 항목도 확인하지 않았다. 모든 상태는 코드 구현과 자동 테스트 기준이다.

자동 테스트 실행 결과 [실행]: `node --test`로 15개 파일을 돌렸고 168/168이 통과했다.
대상 파일: practice-time, recording-time-model, goal-routines, goal-routines-sync, goal-homework-integrity, student-home-model, weekly-summary, today-card-model, calendar-summary, record-week-model, daily-set-model, practice-set-model, voice-check-model, lesson-ai-model, practice-room-model.

새 작업 지시서의 4.3~4.8 원문은 이 분석 범위에서 받지 않았다. 그래서 다음처럼 해석했다.
- 4.3: 월간 플래너
- 4.4: 주간 플래너
- 4.5: 일일 연습 일지
- 4.6: 컨디션
- 4.8: 레슨→피드백→숙제→주간 목표→일일 연습→녹음→결과→다음 레슨 순환

---

## 1. 범위

| 영역 | 주요 파일 |
|---|---|
| 연습 기록 `practices` | `app/views-main.js` (`VZ.practiceSheet`, `VZ.practiceEntry`, `VZ.writePractice`, `VZ.recPracticeBlock`), `app/practice-time-model.js`, `app/recording-time-model.js`, `app/recording-time.js`, `app/free-timer.js`, `app/voice-check*.js`, `app/practice-room*.js`, `app/import-hub.js:297` |
| 시간 집계 | `app/core.js:174-176`, `app/student-home-model.js`, `app/today-practice.js`, `app/today-card.js`, `app/weekly-summary-model.js`, `app/calendar-summary.js`, `app/record-week-model.js`, `app/growth-month-model.js`, `app/growth-me-model.js`, `app/views-more.js` (`#/practice-stats`), `design-system/student-home-app.js` (`#/practices`) |
| 목표·계획 | `app/goal-routines.js`, `app/student-home-model.js` (`savePlan`, `setGoal`), `app/monthly-practice-plans.js`, `app/plan-outcome-*.js`, `app/next-practice.js`, `app/growth-next-model.js`, `app/practice-set*.js`, `app/daily-set-*.js`, `app/levels*.js`, `app/roadmap*.js`, `app/practice-review*.js` |
| 레슨·숙제 | `app/views-lessons.js`, `app/lesson-ai*.js`, `app/score-points*.js`, `app/lesson-deletion*.js`, `app/billing-lessons.js` (연결 부분만) |
| 캘린더·알림 | `app/views-lessons.js` (`#/calendar`), `app/record-week-model.js`, `app/calendar-summary.js`, `app/push-handoff.js`, `supabase/migrations/20261123_push_subscriptions.sql`, `design-system/student-home-app.js` (`attentionItems`) |
| 홈 | `design-system/student-home-app.js`, `app/student-home-model.js`, `app/today-card.js`, `app/today-practice.js` |

참고한 기존 문서는 다시 정리하지 않고 인용만 한다.
- `docs/planning/PRACTICE_TIME_CONTRACT.md`: 실제 시간 집계 계약
- `docs/planning/GOAL_HOMEWORK_INTEGRITY_2026-11-09.md`: 목표 저장과 숙제 수행 집계
- `docs/product/DAILY_GOALS_STUDENT_HOME_2026-11-07.md`: 초안. "오늘은 쉴래요" 같은 미구현 항목이 포함돼 있다.
- `docs/audit/2026-11-07-current-state.md` §연습·레슨: 당시 줄 번호는 지금 코드와 다르다.
- `docs/push-handoff-setup.md`: 실제 iPhone 수신은 확인되지 않았다.

---

## 2. 기능별 현황 표

### 2.1 연습 기록과 시간

| 기능 | 상태 | 근거(파일:함수) | 비고 |
|---|---|---|---|
| 연습 기록 직접 입력 (시트) | 구현 완료 | `app/views-main.js` `VZ.practiceSheet`, `VZ.writePractice` [코드] | 곡·트레이닝, 분류/세부, 분(**1분 이상 필수**), 숙제 수행·횟수·메모, 만족도 별 1–5, 메모, 녹음 연결, 녹음 길이로 채우기 버튼 |
| 녹음 저장 직후 "이 곡 연습 N분" 칩 | 구현 완료 | `app/views-main.js:121` `VZ.recPracticeBlock` [코드] | 같은 변경 안에서 그날 `rec-time:` 행을 지움 |
| 곡 녹음 → 자동 연습 시간 (`rec-time:`) | 구현 완료 | `app/recording-time-model.js` `plan`/`apply`, `app/recording-time.js` `run`/`eligible` [코드·실행] | 2026-11-22 소유자 결정. §5.2 R4 |
| 오늘의 목표 수행 기록 (`goal:`) | 구현 완료 | `app/goal-routines.js:203` `perform` [코드] | 목표 하나에 행 하나 |
| 오늘의 연습 (세트) | 구현 완료 | `app/daily-set-model.js` `build`/`save`, `app/practice-set-model.js` `save` [코드] | 행 하나와 단계별 행, 목표 행 |
| 따라 하기 (단계 하나짜리 세트) | 구현 완료 | `app/daily-set-model.js` `save` (`guide:` 단계), `app/guided-practice.js` | 옛 `guidedExerciseKey` 행은 읽기만 함 |
| 타이머만 켜기 | 구현 완료 / 개선 필요 | `app/free-timer.js` `stop` → `VZ.writePractice(..., mode:'training')` [코드·실행] | 녹음과 시간이 겹쳐도 연결되지 않음. §7 |
| 매일 보이스 체크 | 구현 완료 | `app/voice-check.js:315 save`, `:335 rate`, `app/voice-check-model.js` [코드] | 30초 녹음이 필수. 목 상태 1–5와 태그를 기록 |
| 노래 연습실 | 부분 구현 (읽기 전용) | `app/practice-room.js` (`past=1`), `app/practice-room-model.js` `record` [코드] | 새 과제는 오늘의 연습 › 곡에 적용하기로 옮겨짐. 과거 제출만 봄 |
| 기존 자료 가져오기 (시간 미입력 행) | 구현 완료 | `app/import-hub.js:297` [코드] | `practiceTimeSource:'unconfirmed'`, minutes 0 |
| 실제 시간 모델 | 구현 완료 | `app/practice-time-model.js` `actualMinutes`/`records`/`entries` [코드·실행] | 모든 주요 집계가 이 모델을 씀 |
| 연습 기록 목록 `#/practices` | 구현 완료 | `design-system/student-home-app.js:298` [코드] | 날짜별 합계 |
| 만족도 추이 | 부분 구현 | `app/views-more.js:314,354` (`#/practice-stats`), `app/growth-month.js:347` [코드] | 연습 별점 평균과 최근 14개. 녹음의 "내 만족도"(`media.rating`)는 따로 있음 |

### 2.2 목표·계획

| 기능 | 상태 | 근거 | 비고 |
|---|---|---|---|
| 오늘의 목표 (일일 목표) | 구현 완료 | `student-home-model.js` `savePlan`/`setGoal`/`keptGoal`, `design-system/student-home-app.js` `planSheet` [코드] | 하루 한 번 자동 제안. 기기 로컬 표시값 `vzip_daily_goal_prompt:<owner>` |
| 하루·주 목표 시간 | 구현 완료 | `student-home-model.js` `savePlan` (`day:<date>`, `week:<monday>`), `settings.dailyTargetMinutes`, 계정 metadata `daily_target_minutes` [코드] | 하루 기본값 30분. 지난 날은 30분 대체값을 씀 |
| 매일 반복 목표 (루틴) | 구현 완료 | `goal-routines.js` `create`/`rename`/`resize`/`end`/`reconcile`/`progress` [코드] | 2–60일. 숙제 루틴도 있음 |
| 녹음 자동 묶기 | 구현 완료 | `goal-routines.js:283 autoLinkGoal`, `:209 linkRecording`, `:222 unlinkRecording`, `:301 preselectRecordings` [코드] | 체크도 시간 기록도 하지 않음. **`songId`가 있는 목표에만** 동작 |
| 오늘 기록을 목표에 연결 | 구현 완료 | `app/today-card.js` `link` (`p.goalId`) [코드] | 행도 시간도 추가하지 않음 |
| 반복 습관 제안 | 구현 완료 | `app/today-card.js` `repeatHint` [코드] | 최근 7일 중 3일 이상 하면 루틴을 제안 |
| "월간" 집중 연습 계획 | 부분 구현 / 개선 필요 | `app/monthly-practice-plans.js` `create` (`kind:'monthly-vocal'`) [코드] | 실제로는 **1–14일 곡 구간 계획**이고 월 단위 플래너가 아니다. 성장 › 월별 리포트 안쪽에 있다. 만든 목표에 `songId`가 없다 |
| 계획 결과 리포트 | 구현 완료 | `plan-outcome-model.js` `report`/`measurement`, `plan-outcome-ui.js` → `vocalPlanReports` [코드] | 같은 곡에서 계획 전 녹음과 계획 중 녹음을 비교 |
| 다음 연습 (통합 목록) | 구현 완료 | `growth-next-model.js` `build`, `next-practice.js` `VZ.nextPractice` [코드] | 저장하지 않고 매번 계산. 순위: 숙제 > 레슨 지적 > 기본기 > 측정 > 계획·목표 > AI |
| AI 다음 연습 초안 | 구현 완료 | `practice-review.js` (`practicePlans` period `ai-review`) [코드] | 외부 AI로 보냄(버튼과 확인 뒤). 화면 문구는 NVIDIA |
| 오늘 연습 세트 템플릿 (요일·기본) | 구현 완료 | `practice-set-model.js` `saveTemplate` [코드] | 저장 위치는 `practicePlans` |
| 단계 (큰 단계 Lv, 기본기 8영역) | 구현 완료 | `levels-model.js` (`level-state`, `skill-step:*`) [코드] | 연습 시간은 점수가 아님. 기본기 영역에 "저음"은 없음 |
| 내 로드맵 | 통합됨 | `roadmap-model.js`, `roadmap.js` (`#/roadmap` → `#/levels`) [코드] | 저장하지 않는 계산값 |

### 2.3 레슨·숙제

| 기능 | 상태 | 근거 | 비고 |
|---|---|---|---|
| 레슨 일정·상태 | 구현 완료 | `views-lessons.js` `VZ.lessonSheet`, `#/lesson` `data-set`, `VZ.overdueCard` [코드] | 예정·완료·취소. 완료하면 정산 차감을 미리 보여 줌 |
| 레슨 준비 메모 | 구현 완료 | `views-lessons.js` `lessonSheet` (`prepMemo`, 로컬 임시 저장 `lesson:new:prep`) [코드] | 숙제·연습 메모와 연결되지 않음 |
| 레슨 피드백 | 구현 완료 | `views-lessons.js` `feedbackSheet` (`feedback`, `songFeedback{}`, `memo`) [코드] | 자유 텍스트 |
| 레슨 녹음 연결 | 구현 완료 | `views-main.js:607` (`#/record?lesson=`), `views-lessons.js` `linkMediaSheet` [코드] | `lesson.recordings[{id,note}]` |
| AI 레슨 숙제 후보 | 부분 구현 | `lesson-ai-model.js` `context`/`candidate`/`apply`, `lesson-ai.js` [코드] | **요약 기능은 없다**. 숙제 후보 하나만 뽑아서 숙제와 오늘 목표를 만든다 |
| 레슨 지적 (마디) | 구현 완료 | `score-points-model.js` (`scoreAnnotations` kind `score-point`, `score-point-run`) [코드] | 지켰어요·놓쳤어요 기록 → 다음 연습과 단계에 반영 |
| 레슨 삭제 (정산 연결) | 구현 완료 | `lesson-deletion-model.js` `plan`/`execute`, `lesson-deletion.js` [코드] | 즉시 영구 삭제. 정산 차감을 먼저 취소함. **숙제는 정리하지 않음** |
| 숙제 | 구현 완료 | `views-lessons.js` `VZ.addTask`/`taskSheet`/`taskRow`/`#/homework` [코드] | 기간 안에 연습을 기록할 때마다 "했나요?"를 물음. 완료는 수동 체크 |
| 숙제 수행 집계 | 구현 완료 | `practice-time-model.js` `homeworkProgress` [코드] | 세션 수와 횟수만 셈. 시간은 곱하지 않음 |
| 숙제 매일 반복 | 구현 완료 | `goal-routines.js` `create(source:'homework')` [코드] | |
| 선생님 확인 상태 | 미구현 | 해당 필드 없음 [코드] | `status`는 `active`와 `done`뿐 |

### 2.4 캘린더·알림·홈

| 기능 | 상태 | 근거 | 비고 |
|---|---|---|---|
| 기록 탭 (주 줄·월, 하루 카드) | 구현 완료 | `views-lessons.js` `#/calendar`, `record-week-model.js` [코드] | 레슨·무대·연습(+계획 목표)·따로 남긴 녹음 |
| 나의 공연 (무대) | 구현 완료 | `repertoire-model.js` `performance`/`session`, `VZ.repertoire.showsOn` [코드] | 회차(`sessions`)가 있음 |
| 리허설·오디션 구분 | 미구현 | 공연에 `kind` 필드가 없음 [코드] | 홈 `upcomingCards`가 `st.kind`를 읽지만 쓰는 곳이 없어 항상 '무대'로 보임 |
| 일반 일정 (schedule) | 미구현 | 해당 컬렉션 없음 [코드] | 레슨과 공연만 있음 |
| 월 연습 요약 | 구현 완료 / 개선 필요 | `calendar-summary.js` `summarize` [코드·실행] | **곡 연습만** 셈(트레이닝 제외). 홈 합계와 정의가 다름 |
| 웹 푸시 | 구현 완료 (운영 미검증) | `push-handoff.js`, `vzip_push_subscriptions` [코드]. iPhone 수신은 [문서] 미검증 | 용도는 "휴대폰으로 녹음" 전달뿐 |
| 연습·레슨·숙제 알림 | 미구현 | 해당 코드 없음 [코드] | 홈 벨은 서버 분석 건수만 보여 줌 (`attentionItems`) |
| 홈 오늘의 연습 카드 | 구현 완료 | `today-card.js` `build`, `today-practice.js` `compute`/`streak`/`moment` [코드] | 계획(목표)과 추가 기록, 링 |
| 홈 다가오는 일 | 구현 완료 | `student-home-app.js` `upcomingCards`, `student-home-model.js` `nextLesson`/`nextStage` [코드] | 레슨 카드에 숙제 개수 |
| 주간 요약 | 구현 완료 | `weekly-summary-model.js` `build`/`lines` [코드] | 월–일, 복사·이미지 |
| 휴식일 상태 ("오늘은 쉴래요") | 미구현 | [문서] DAILY_GOALS 초안에만 있음 | 코드에는 보이스 체크 목 상태 ≤2를 쓰는 `daily-set-model.js:172 restToday`만 있음 |

---

## 3. 데이터 구조

모든 동기화 레코드는 localStorage `vocal-zip_mvp_v1`(계정별 storage) 한 개의 JSON에 들어 있다. 같은 JSON이 Supabase `vocal_data.payload`의 **한 행 전체 문서**로 올라간다.
- 업로드할 때 `updated_at`이 같은지 확인한다 (`cloud-sync.js:296`).
- 배열 목록은 `app/core.js:7 ARRAYS`에 있다. `VZ.change`가 바뀐 행에 `updatedAt`을 찍고, 지운 행은 `deleted[k]`와 `deletedAt[k][id]={at,seen}` 묘비로 남긴다 (`core.js stampedText`).
- 병합은 `data-merge.js`가 한다. id별로 `updatedAt`이 더 새로운 쪽이 이긴다. 삭제한 뒤 다른 기기에서 고친 편집은 `dailyGoals`와 `practicePlans`에서만 살아남는다 (`EDIT_BEATS_DELETE`). 그 밖의 목록은 삭제가 항상 이긴다.

### 3.1 `practices[]` [코드]

| 필드 | 의미 / 쓰는 곳 |
|---|---|
| `id` | 패턴은 아래 표 참고 |
| `date` | `YYYY-MM-DD` (기기 로컬 날짜) |
| `minutes`, `manualMinutes` | 실제 시간. `manualMinutes`가 우선이고 0도 유효한 값 |
| `practiceTimeSource` | `manual` (시트·타이머·연습실), `goal`, `practice-set`, `voice-check`, `recording` (자동), `unconfirmed` (가져오기, 0으로 셈). 옛 행에는 없음 |
| `mediaSeconds` | 파일 길이 호환값. 시간으로 쓰지 않음 |
| `mediaIds[]` | 연결된 녹음 id (IndexedDB `vocalzip_media_v1/recordings` 또는 R2) |
| `practiceMode` | `song` / `training` |
| `songId`, `categoryId`, `categoryLabel`, `detail`, `detail2`, `technique[{name,minutes}]` | 무엇을 연습했는지 |
| `recommendationSource`, `recommendationSourceId` | 추천에서 왔을 때 |
| `rating` | **만족도 1–5** (0이면 없음) |
| `memo` | 자유 메모 (최대 5000). 화면이 만든 행은 `[오늘의 연습]`처럼 `[태그]`로 시작함 (`VZ.practiceSource`) |
| `completed[]`, `assignmentReps{}`, `assignmentNotes{}` | 숙제 수행 연결, 횟수, 메모 |
| `goalId`, `goalSource`, `performedAt` | 목표 행, 또는 `today-card link`로 연결한 행 |
| `fromUnconfirmed` | 가져온 행이 녹음 길이로 집계되는 중 |
| `practiceSetId`, `practiceSetStep`, `practiceSetBase`, `segmentStart/End` | 오늘의 연습 단계 |
| `dailySet{v,minutes,items[],recording}` | 세트 실행 행. `items[]`에 단계별 상태·초·`measures`·`aiCoach`가 있음 |
| `voiceCheck{v,protocol,refNote,highNote,tones,mediaId,at,metrics,analysisV,error,selfRating,tags}` | 보이스 체크 |
| `practiceRoom{task,mood,recommendation,draft{difficulty,comfort,symptoms[],memo,answers},aiCoach,aiConditionCheck,audioIds,seconds,…}`, `practiceRoomSeconds` | 노래 연습실 (과거 데이터) |
| `guidedExerciseKey` | 옛 따라 하기 행 |
| `created`, `updatedAt` | |

id 패턴과 생성 경로

| id | 생성 | 시간 출처 |
|---|---|---|
| `VZ.uid()` | 연습 기록 시트 (`writePractice`), 녹음 직후 칩 (`recPracticeBlock`), 타이머 (`free-timer.js stop`), 가져오기 (`import-hub.js:297`) | `manual` / `unconfirmed` |
| `rec-time:<date>:<songId>` | `recording-time-model.js plan` | `recording` |
| `goal:<goalId>` | `goal-routines.js perform`, 세트에서 목표 단계를 마쳤을 때 | `goal` |
| `practice-set:<sessionId>` | `daily-set-model.js save` (실행 행) | `practice-set` |
| `practice-set:<sessionId>:<stepId>` | `practice-set-model.js save` | `practice-set` |
| `voice-check:<mediaId>` | `voice-check.js save` | `voice-check` (최대 0.5분) |
| `practice-room:<id>` | `practice-room-model.js record` | `manual` (초/60, 소수) |

트레이닝 기록이나 일반 메모 기록을 따로 담는 컬렉션은 없다. 모두 `practices`에 들어간다.

### 3.2 `dailyGoals[]` [코드]

`{id, date, title, source:'personal'|'homework'|'recommendation', sourceId, songId?, recommendation?, completed, order, created, routineId?, routine?:true, performance?{minutes|null, mediaIds[], at}, updatedAt}`

id 패턴
- `uid`: 계획 시트
- `<routineId>:<date>`(`~k`): 루틴
- `monthly-plan:<uid>:<date>`
- `practice-room:<id>:next`
- `overall-growth:<date>:<metric>`
- `monthly-growth:<month>:<id>:<date>`
- `lesson-ai`: uid

### 3.3 `practicePlans[]` — 종류가 많이 섞인 목록 [코드]

| 행 | 모양 |
|---|---|
| 하루·주 목표 시간 | `{id:'day:<date>'\|'week:<monday>', period, date, targetMinutes}` |
| 루틴 | `{id:'routine:<uid>'\|'routine:hw:<assignmentId>:<startDate>', kind:'routine', title, days, startDate, endDate, archived, archivedAt?, endedOn?, changes[], source?, sourceId?, songId?}` |
| 루틴 변경 | `{id:'<routineId>~title~<at>'…, kind:'routine-change', routineId, from, title?/endDate?/end?, before?, at}` (추가만 함) |
| 집중 연습 계획 | `{id:'monthly-plan:<uid>', kind:'monthly-vocal', sourceMonth, songId, metric, segmentStart, segmentEnd, minutes, days, reviewRecordingId, startDate, archived, archivedAt?}` |
| 세트 설정·템플릿 | `{id:'daily-set-prefs', kind:'daily-set-prefs', off, groupsOff, replace, recording, …}`, 세트 템플릿 `{kind:TEMPLATE, slot:'default'\|'w0'..'w6', …}` |
| 단계 | `{id:'level-state', …}`, `{id:'skill-step:<area>:<n>', kind:'skill-step', …}` |
| AI 초안 | `{period:'ai-review', status:'draft'…}`, `{period:'ai-exercise'…}`, `{period:'vocal-growth-ai'…}` |
| 기타 | song-check 행, record-handoff 행 |

`vocalPlanReports[]`: `{id:'plan-outcome:<planId>', planId, songId, metric, rules:2, completedDays, scheduledDays, completionRate, …}`

### 3.4 `lessons[]`, `assignments[]`, `scoreAnnotations[]`, `performances[]` [코드]

- `lessons`: `{id, date, startTime, endTime, place, teacher(이름 텍스트), songIds[], songId, prepMemo, status:'scheduled'|'done'|'cancelled'|(없음=done), feedback, songFeedback{songId:text}, memo, recordings[{id,note}], created, completedAt?, importedFrom?:'billing', billingDeductionId?}`
- `assignments`: `{id, lessonId, lessonIds[], title, status:'active'|'done', songId, startDate, dueDate, created, doneAt?, source?:'ai-candidate', aiSourceLessonId?}`
- `scoreAnnotations`
  - 지적: `{id:'point:<uid>', kind:'score-point', songId, scoreId?, measures{from,to}, text≤80, lessonId?, tag?, retired?, stay?, fromMark?}`
  - 체크: `{id:'point-run:<uid>', kind:'score-point-run', songId, date, at, results{pointId:'kept'|'missed'}, mode?, recordingId?}`
- `performances`: `{id, ownerId, title, start, end, status:'preparing'|'completed'|'cancelled', venue, company, role, casting, team, memo, sessions[{id,date,time,number,role,memo,appeared,status}], songLinks[], assets[]}`. 종류(공연·리허설·오디션) 필드는 없다.

### 3.5 설정·로컬 전용·서버

- `settings.dailyTargetMinutes`, `settings.voiceCheck{voiceType,refNote,highNote,tones}`. 가입할 때 정한 값은 Supabase auth `user_metadata.daily_target_minutes`에 있다 (`cloud-sync.js:38`).
- 기기 로컬(계정별 storage)에만 있는 값. 동기화되지 않는다.
  - `vzip_daily_goal_prompt:<owner>`
  - `vzip_free_timer_live:<owner>` (실행 중인 타이머)
  - 실행 중인 세트 세션
  - 입력 임시 저장: `practice:<id>`, `lesson:<id>:prep`, `lesson:<id>:feedback`
  - `vzip_lesson_deletions_v1:<owner>`, `vzip_push_handoff_on`
- Supabase
  - `vocal_data.payload`: 위 전체
  - `vzip_push_subscriptions`: `endpoint, user_id, device_id, device_name, p256dh, auth`. RLS로 본인 행만 접근 (`supabase/migrations/20261123_push_subscriptions.sql`)
- 녹음 쪽(다른 분석 범위)에도 연습 관련 값이 있다. 녹음 메타데이터의 `review`(녹음 메모, `views-main.js:599`)와 `rating`(녹음 "내 만족도")이다.
- `billing/`: 레슨 일정은 `billingDeductionId`와 `importedFrom:'billing'`로만 연결된다.

---

## 4. 화면·경로

| 경로 | 화면 | 정의 |
|---|---|---|
| `#/home` | 홈: 이번 주 링, 오늘의 연습 카드(목표·세트·타이머), 다가오는 일, 단계 칩, 벨 | `design-system/student-home-app.js:223` |
| `#/calendar` (`?date=`) | 기록 탭: 레슨·숙제·연습 기록·나의 공연 바로가기, 주/월, 하루 카드, "직접 적기" 메뉴 | `views-lessons.js:340` |
| `#/practices` | 연습 기록 목록 | `student-home-app.js:298` |
| `#/lessons`, `#/lesson/<id>`, `#/lesson-ai/<id>` | 레슨 목록, 상세(피드백·숙제·녹음·지적), AI 숙제 후보 | `views-lessons.js`, `lesson-ai.js` |
| `#/homework` | 숙제 (진행 중·완료) | `views-lessons.js:89` |
| `#/performances`, `#/show/<id>` | 나의 공연 | `repertoire.js` |
| `#/practice-set`, `#/guided-practice`, `#/voice-check` | 오늘의 연습, 따라 하기, 보이스 체크 | |
| `#/next-practice`, `#/practice-review` | 다음 연습, AI 초안 | |
| `#/levels` (`#/roadmap` → 여기로) | 단계·내 로드맵 | |
| `#/weekly-summary`, `#/practice-stats`, `#/growth-*` | 주간 요약, 연습 시간 자세히, 성장 | 집중 연습 계획은 **성장 › 월별 리포트 안쪽** (`monthly-growth.js:371`) |
| `#/past-link?day=` | 지난 녹음 묶기 | |
| `#/practice-room` | 노래 연습실 과거 제출 (iframe) | |
| `#/record?song=&lesson=&goal=` | 녹음 | `views-main.js:492` |

---

## 5. 관계·집계 규칙

### 5.1 연결 (id)

```text
lesson.id ──< assignment.lessonIds[]                (숙제 → 레슨)
lesson.recordings[].id ── media.id                  (레슨 녹음)
assignment.id ──< practice.completed[] / assignmentReps / assignmentNotes   (수행 세션)
assignment.id ── dailyGoal.sourceId (source:'homework')   ── routine.sourceId (routine:hw:…)
dailyGoal.id ── practice 'goal:<goalId>' / practice.goalId (today-card link)
dailyGoal.routineId ── practicePlans routine ──< routine-change
dailyGoal.sourceId ── practicePlans monthly-vocal ── vocalPlanReports.planId
dailyGoal.performance.mediaIds / practice.mediaIds ── media.id
practice.songId / dailyGoal.songId / assignment.songId / lesson.songIds ── song.id
scoreAnnotations point.lessonId ── lesson.id ; point-run.recordingId ── media.id
practice.practiceSetId ── 세트 세션 (실행 행과 단계 행)
```

### 5.2 연습 시간 중복 집계 규칙

새 일지가 시간을 두 번 세지 않으려면 아래 규칙을 지켜야 한다.

| # | 규칙 | 근거 |
|---|---|---|
| R1 | 시간 = `practiceTimeSource==='unconfirmed'`이면 0, 아니면 `manualMinutes`(0 포함) → 없으면 `minutes` → 없으면 0. 녹음 길이(`mediaSeconds`, `durationSeconds`)는 **절대 더하지 않는다** | `practice-time-model.js:8 actualMinutes` |
| R2 | id가 같은 행이 여러 개면 `updatedAt`이 가장 큰 행 하나만 센다 | `:12 records` |
| R3 | id가 **다른** 행은 같은 녹음에 연결돼 있어도 각각 센다 | `PRACTICE_TIME_CONTRACT.md` |
| R4 | 자동 `rec-time:` 행. (날짜, 곡)마다 하나다. ① 그날 그 곡에 **직접 입력한 행**(출처가 `unconfirmed`·`recording`이 아니고, 트레이닝이 아니며, 분>0)이 있으면 자동 행을 만들지 않고, 있던 자동 행은 지운다. ② 그날 직접 입력한 **어떤 행이든**(다른 곡·트레이닝 포함) `mediaIds`에 넣은 녹음은 이미 센 것으로 본다. ③ 같은 묶음의 다른 행이 가진 녹음은 뺀다. ④ 남은 녹음 길이 합을 분 단위로 올림한다(1–600). ⑤ 사용자가 지운 자동 행은 다시 만들지 않는다(묶음 단위). ⑥ 사용자가 고친 자동 행(출처가 바뀐 행)은 건드리지 않는다. ⑦ 대상 녹음: 곡이 연결됨, 종류가 연습, 범주가 곡 녹음, 오늘의 연습 테이크가 아님, 길이 있음. ⑧ 녹음 목록 캐시가 비었거나 클라우드 조회가 실패하면 아무것도 지우지 않는다 (`media.js:76` 캐시는 성공했을 때만 바뀜) | `recording-time-model.js plan`, `recording-time.js eligible` |
| R5 | 목표: 목표 하나에 `goal:<goalId>` 행 하나. `perform`을 다시 하면 같은 행을 바꾼다. 시간이 없으면 0으로 남긴다. 숙제 목표는 그 행의 `completed`에 숙제 1회를 넣는다 | `goal-routines.js perform` |
| R6 | 세트에서 목표 단계를 마치면: 그 목표 행 = 이전에 적은 시간(base) + 이번 단계 시간. 같은 단계를 일반 행으로 저장해 둔 적이 있으면 그 행을 0분으로 만든다. 다른 단계는 `practice-set:<sid>:<step>`이다. 세션마다 같은 행에 다시 쓴다 | `practice-set-model.js save` |
| R7 | 세트 실행 행의 `minutes`에는 자기 행이 따로 있는 단계(`items[].row`)를 넣지 않는다. 보이스 체크 단계는 0초다. 따라 하기 시간은 실행 행에만 있고 목표에는 행을 만들지 않는다. `dailySet.minutes`는 전체를 표시하기 위한 값이라 합산하지 않는다 | `daily-set-model.js save`, `:41-44` 주석 |
| R8 | 오늘 기록 연결(`today-card link`)은 `goalId`만 적는다. 행과 시간은 늘지 않는다 | `today-card.js link` |
| R9 | 숙제 반복 횟수는 시간에 곱하지 않는다. 옛 연결에 횟수가 없으면 1회, 0이나 잘못된 값이면 0회 | `practice-time-model.js homeworkRepetitions` |
| R10 | 타이머와 세트는 동시에 켤 수 없다 | `free-timer.js blocked` |
| R11 | 단계 점수는 시간과 녹음 길이를 쓰지 않는다 | `levels-model.js` 머리 주석 |

**규칙에 빈틈이 있음** [실행: `scratchpad/p0/dc.cjs`, `dc2.cjs`]
- G1: 타이머 30분(트레이닝 행, 녹음 없음)과 같은 날 곡 녹음 5분이 있으면 합계는 35분이다. 타이머 행이 녹음을 갖지 않으므로 R4가 자동 행을 만든다. 시간이 겹쳤는지 판단하지 않는다.
- G2: 곡 직접 입력 20분(녹음 m1 연결)과 같은 곡 목표의 `perform`(20분, m1)이 있으면 합계는 40분이다. `suggestMinutes`/`otherMinutes`는 숙제 id와 따라 하기만 확인하고 일반 곡 행은 보지 않는다. 오늘 카드도 계획 20분과 추가 20분을 따로 보여 준다.
- G3: 트레이닝 직접 입력과 곡 녹음이 있을 때, 트레이닝 행에 녹음을 연결하지 않았다면 둘 다 센다. 이것은 의도된 동작일 수 있다.

### 5.3 시간을 합산하는 곳과 일치 여부

| 곳 | 계산 | 중복 제거·묶음 | 주 정의 | 홈과 일치 |
|---|---|---|---|---|
| 홈 이번 주 링, 날짜 칸, 연속 (`student-home-model.build`, `VZ.timeEntries`) | 모든 모드 | R1·R2 | **월–일** (로컬) | 기준 |
| 홈 오늘 / 연속 목표 (`today-practice.compute`/`streak`) | 홈 build | 같음 | 같음 | 일치 |
| 오늘 카드 계획·추가 분 (`today-card.build`) | 하루, 모든 모드 | R1·R2와 묘비 | — | 일치 (분은 반올림) |
| 주간 요약 (`weekly-summary-model.build`) | 모든 모드 | R1·R2와 묘비 | **월–일** (KST 문자열 계산) | 일치 |
| 성장 기간 (`growth-month-model.done`, `growth-me-model.practice`) | 같은 규칙 | 같음 | 월–일 | 일치 |
| `#/practice-stats` (`views-more.js`) | `VZ.timeEntries` | R1·R2 | 이번 주 월–일, 28일, 월 | 일치. 만족도는 별도 |
| 곡 상세 (`views-main.js:899`) | 곡 행만, 트레이닝 제외 | R1·R2 | — | 정의가 다름 (곡 한정) |
| 기록 탭 **날짜 링·하루 연습 합계** (`views-lessons.js dayButton`/`drawDay`) | `db.practices`를 그대로 씀 (`practiceHidden` 제외) | **id 중복 제거 없음** | **일–토** 주 줄 | 대부분 일치. id가 중복되면 다름 [실행: 25분 vs 15분] |
| 기록 탭 📊 월 요약 (`calendar-summary.summarize`) | **곡 연습만** (트레이닝 제외). 연결 안 된 녹음은 횟수만 | R2. 묘비 필터 없음 | 달력 월 | **불일치** (설명 문구 있음) [실행: 홈 40분 vs 월 요약 10분] |
| `#/practices` 날짜 머리 | 묘비와 숨긴 행 제외, 그대로 합산 | id 중복 제거 없음 | — | 대부분 일치 |
| 녹음 직후 칩 (`recPracticeBlock`) | 그날 그 곡의 직접 입력 행 합, 없으면 자동 행 | — | — | 곡 단위 |
| 숙제 수행 (`homeworkProgress`) | 세션·횟수만 | R2 | — | 시간이 아님 |
| 세트 요약 (`weekly-summary practiceSet`) | `practiceSetId` 행 합. 목표 행의 base 시간 포함 | R2 | 월–일 | 보조 표시라 세트 밖 시간이 섞일 수 있음 |
| 연습실 iframe 문맥 (`practice-room.js context`) | `timeEntries` 전체 초 | R2 | — | 일치 |

요약
- 홈, 주간 요약, 성장, 연습 시간 화면은 같은 모델을 쓰므로 일치한다.
- 기록 탭 월 요약은 **곡 연습만** 센다.
- 기록 탭 **주 줄은 일–토**이고 홈과 주간 요약은 **월–일**이다. "이번 주"가 화면마다 다르다.
- 기록 탭 하루 합계와 `#/practices`는 id 중복을 제거하지 않는다. 병합 덕분에 보통은 id가 하나뿐이라 실제 차이는 드물다.

### 5.4 개수

- 기록 탭 월 요약 "N회" = 곡 연습 행 수 + 어떤 행에도 연결되지 않은 연습 녹음 수 (같은 날 같은 곡 행이 있으면 녹음은 빼고 셈).
- 주간 요약: 목표 완료 수/전체 (연습실의 `:next` 목표는 날짜·제목별로 하나로 셈), 루틴 일수, 숙제를 연결한 연습 세션 수.
- 단계 점수: 하루마다 세트 완료·시작, 직접 남긴 기록, 보이스 체크, 곡 녹음, 지적 체크를 점수로 바꿈 (`levels-model.js POINTS`, 하루 상한 있음).

---

## 6. 새 요구사항과 겹치는 부분

### 6.1 (4.3) 월간 플래너

| 구분 | 내용 |
|---|---|
| 그대로 재사용 | `practicePlans` 행 패턴 (id·kind 규칙, 편집이 삭제를 이기는 병합). `growth-month-model.period('month')`, `done()` (한 달 시간·일수·녹음·레슨·지적). 월별 리포트 (`monthlyGrowthReports[].recommendations`). 계획 결과 리포트 (`plan-outcome-model.report`) |
| 확장 | `monthly-vocal`을 일반화: 곡 구간 계획을 월 목표의 하위 항목으로. 루틴(`routine`)으로 월 안의 반복 목표 만들기. `week:<monday>`처럼 `month:<YYYY-MM>` 목표 시간 행 추가. 다음 연습 `fromPlans` |
| 새로 필요 | 월 목표·집중 영역·월 회고 엔터티, 월 일정(공연·레슨 외 일정), 월 목표 → 주 목표로 나누기 |

### 6.2 (4.4) 주간 플래너

| 구분 | 내용 |
|---|---|
| 재사용 | `week:<monday>` 목표 시간, `student-home-model.build().week` (요일별 실제 시간과 목표·달성), `weekly-summary-model.build/lines` (주간 회고 초안으로 쓸 만한 집계), 루틴 진행, 숙제 수행 집계 |
| 확장 | 주 목표 행에 목표 항목 목록 추가 (지금은 시간만 있음). 기록 탭 주 줄(일–토)과 홈·주간 요약(월–일)의 주 시작 통일 |
| 새로 | 주간 목표(내용), 요일별 계획 배치(지금은 오늘의 목표를 그날 따로 만듦), 주간 회고 텍스트 |

### 6.3 (4.5) 일일 연습 일지

| 구분 | 내용 |
|---|---|
| 재사용 | `practices` 행: 날짜·분·곡/트레이닝·분류·`rating`(만족도 1–5)·`memo`·`mediaIds`·숙제 수행. 오늘 카드 "계획 vs 추가" 모델. `dailyGoals` 체크와 `performance`. 세트 `dailySet.items`(단계별 수행과 측정) |
| 확장 | 일지는 **새 시간 행을 만들지 않고**, 그날의 `practices`를 읽어 보여 주는 화면이어야 한다. 하루 단위 메모가 필요하면 시간 0인 일지 행(새 `practiceTimeSource:'journal'`처럼 집계에서 빠지는 값)이나 별도 컬렉션을 고려. 지금 시트는 **분 ≥1 필수**라 시간 없는 일지를 쓸 수 없다 (`views-main.js` `onsubmit`) |
| 새로 | 하루 회고 필드(잘된 점·어려운 점·다음에 할 것), "성공한 발성 감각" 기록, 하루 일지 한 장(여러 연습 행 묶음) |

### 6.4 (4.6) 컨디션

| 구분 | 내용 |
|---|---|
| 재사용 | `practices[].voiceCheck.selfRating`(목 상태 1–5: 많이 지침…아주 좋음), `tags`(피곤·쉰 소리·좋음), 측정값(`metrics`), 개인 기준선과 휴식 권고(`voice-check-model.baseline/flags`), 연속 기록(`streak`), 성장 › 목 상태 점(`growth-me-model.condition`), 세트의 휴식일 판단(`daily-set-model.restToday`). 연습실 옛 데이터 `practiceRoom.draft.comfort/symptoms/mood` |
| 확장 | 녹음 없이 목 상태만 남기는 길 (지금은 30초 녹음을 저장한 뒤에만 평가할 수 있음 — `voice-check.js save` → `rate`) |
| 새로 | 수면, 피로, 물 섭취, 컨디션 메모 같은 비음성 항목, 하루 한 번 컨디션 레코드(연습 행과 분리), 컨디션과 연습량·결과 상관 |

### 6.5 (4.8) 레슨 → 피드백 → 숙제 → 주간 목표 → 일일 연습 → 녹음 → 결과 → 다음 레슨

| 단계 | 있음 | 없음·끊김 |
|---|---|---|
| 레슨 | `lessons` 일정·상태·준비 메모·녹음 | 선생님은 이름 텍스트일 뿐 (계정 아님. 원칙대로) |
| 피드백 | `feedback`, `songFeedback`, `memo`, 레슨 지적 `score-point(lessonId)` | 피드백과 지적이 따로 입력됨. 구조화된 피드백 항목 없음 |
| 숙제 | 수동 추가, AI 후보 (`lesson-ai apply` → 숙제와 오늘 목표) | 피드백 문장 → 숙제를 고르는 UI가 없음 (AI 후보 1개 외에는 다시 타이핑) |
| 주간 목표 | 없음 (주 목표 시간만) | **숙제 → 주간 목표** 단계가 없음. 숙제 매일 반복(루틴)으로 대신 |
| 일일 연습 | 오늘의 목표(숙제 출처), 세트 1단계에 숙제·놓친 지적 (`daily-set-model build`), 연습 기록 시트의 숙제 질문 | — |
| 녹음 | `mediaIds`, 녹음 자동 묶기 (`songId` 목표만), 지적 체크 `recordingId` | 집중 연습 계획의 목표에는 `songId`가 없어서 자동 묶기가 안 됨 |
| 결과 | 숙제 수행 횟수, 지적 지켰어요/놓쳤어요, 계획 결과 리포트, 주간 요약 | 숙제 단위 결과 요약 없음. 선생님 확인 상태 없음 |
| 다음 레슨 | 홈 다음 레슨 카드(숙제 개수), 준비 메모 | 지난 레슨 이후 수행을 준비 메모로 모아 주는 기능 없음 (§8.4 "레슨 전 주") |

### 6.6 소유자의 레슨 후 정리법 ("레슨비 뽕뽑는 법")을 기존 데이터에 대응

소유자가 레슨 뒤에 쓰는 방법은 세 단계다.
1. 선생님이 많이 지적한 점을 빈도나 중요도 순으로 적는다.
2. 지적마다 선생님이 준 해결책을 적는다.
3. 해결책마다 내 상태(먹힌 것 같다 / 아직 이해 못해서 안 됨)와 내 변형("쌤 해결책 + 내가 이렇게도 해봤는데 괜찮았다")을 적는다.

현재 레슨 관련 저장소는 다섯 곳이다.
- `lessons.feedback` / `songFeedback{songId}` / `memo`: 자유 텍스트 (`views-lessons.js feedbackSheet`)
- 레슨 지적 `scoreAnnotations` kind `score-point`: `{songId(필수), measures{from,to}(필수), text≤80, lessonId?, tag?(소리 길·음정·호흡·소리 크기·힘·표현), retired?(이제 됐어요), stay?, fromMark?, created, updated}`. 체크는 `score-point-run.results{pointId:'kept'|'missed'}`, `recordingId?` (`score-points-model.js` 머리 주석·`point`·`run`) [코드]
- AI 레슨 기능 (`lesson-ai-model.js`): **요약은 없고** 피드백에서 "다음 시도" 숙제 후보 1개만 뽑는다 [코드]
- `assignments`: `{title, lessonId(s), songId, startDate, dueDate, status, source?:'ai-candidate', aiSourceLessonId?}`
- `lessons.prepMemo`: 다음 레슨 준비 텍스트
- 참고: 들어 보고 남기는 평가 `comparisonReports` kind `listen-verdict` `{judge:'me'|'teacher', teacher(이름), lessonId, tags{path,pitch,breath,power,expression}, memo, overall}` (`listen-verdict-model.js` 머리 주석). 녹음 두 개 비교용이다.

| 정리법 요소 | 지금 있는 것 | 상태 | 확장 필요 |
|---|---|---|---|
| ① 지적 목록 | 레슨 지적 행 (레슨·곡·마디·짧은 문장·태그). 피드백 자유 텍스트 | 부분 구현 | 지적은 **곡과 마디가 필수**라 "턱에 힘 빼기"처럼 곡·마디 없는 일반 지적을 담지 못함. 80자 제한 |
| ①-순위 (빈도·중요도) | 없음. 마디 순서로 정렬(`order`), 레슨별 분류 없음. 다음 연습은 "놓쳤어요"가 많은 순 | 미구현 | `priority` 또는 `rank` 필드, 같은 지적이 여러 레슨에 반복되면 묶는 빈도 계산(같은 문구·태그 → `repeatOf`) |
| ② 지적별 해결책 | 없음. 지적은 `text` 한 줄. 피드백 원문은 편집기에서 참고로만 보여 주고 저장하지 않음 (`score-points.js:250 lessonEntry` preset.feedback) | 미구현 | 지적 행에 `solution`(선생님 해결책) 텍스트 추가, 또는 해결책 하위 행 |
| ③ 해결책별 내 상태 | 없음. 가까운 것은 연주 단위 `kept/missed`(지켰어요·놓쳤어요)와 `retired`(이제 됐어요) | 미구현 | `selfStatus: 'works'|'not-yet'|'unclear'`, 상태 변경 날짜 기록(시간에 따라 바뀜) |
| ③ 내 변형·시도 | 없음. 연습 행 `memo`, 녹음 `review`, 레슨 `memo`에 흩어져 있음 | 미구현 | 해결책 아래 `attempts[{date, text, result, mediaId?, practiceId?}]`. "성공한 발성 감각" 아카이브와 합칠 수 있음 |
| 지적 → 숙제 | 간접만 가능: 숙제 `lessonId`, AI 후보 숙제. 지적 id와 숙제 사이 연결 필드 없음 | 미구현 | 숙제 `pointIds[]` 또는 지적 `assignmentIds[]` |
| 지적 → 연습 | 다음 연습 `fromLessonPoints`(놓친 지적), 세트 1단계, 단계 점수(지켰어요). 연습 행에는 지적 id가 없음 | 부분 구현 | 연습 행이나 일지 항목에 `pointIds[]` |
| 지적 → 녹음 | `score-point-run.recordingId` (체크한 회차의 녹음) | 부분 구현 | 시도(`attempts`)에 `mediaId` |
| 레슨 준비 메모에 반영 | 없음. 수동으로 다시 입력 | 미구현 | "아직 안 됨" 상태인 해결책을 다음 레슨 질문으로 모아 `prepMemo` 초안 만들기 |
| AI 레슨 요약 | 없음. 숙제 후보만 | 미구현 | 피드백 원문 → 지적·해결책 후보 목록. 사용자가 확인해야 저장. 현재 `lesson-ai` 확인 패턴과 스냅샷 충돌 검사를 재사용 |

정리
- 가장 가까운 기반은 **레슨 지적 행**이다. 레슨·곡·태그·결과 이력·다음 연습·단계 연결이 이미 있다.
- 여기에 다음 필드를 더하면 정리법을 거의 그대로 담을 수 있다: `solution`, `selfStatus`, `attempts[]`, `priority`, 마디 선택(필수 해제), 일반 지적 허용(곡 선택 해제는 `isPoint`의 `songId` 필수 조건을 바꿔야 함).
- 다만 `isPoint`의 필수 조건을 완화하면, 지적을 걸러 내는 기존 화면(`VzipScoreInk.valid`, 악보 뷰어, 옛 앱 버전)에서 어떻게 보일지 확인해야 한다.
- 또는 레슨 단위의 새 kind(`lesson-insight`)를 같은 `scoreAnnotations` 목록에 두고 마디 지적과 연결하는 방법도 있다. 목록은 이미 동기화·병합·묘비 처리가 된다.

---

## 7. 통합 위험

| 위험 | 심각도 | 설명·근거 |
|---|---|---|
| 같은 연습을 두 번 입력 (G2) | **높음** | 곡 직접 입력과 같은 곡 목표의 시간 기록이 둘 다 합산된다 [실행 40분]. 새 일지가 "목표 체크 + 시간 입력" UI를 하나 더 만들면 더 나빠진다 |
| 타이머와 녹음 겹침 (G1) | 중간 | 타이머 행이 녹음과 연결되지 않아 자동 행이 더해진다 [실행 35분] |
| 일지가 새 시간 행을 만듦 | 높음 | R1–R8 밖에서 시간을 쓰면 홈·주간·성장 합계가 모두 부풀어난다. 일지는 기존 행을 읽기만 하거나 `actualMinutes`가 0이 되는 행만 써야 한다 |
| 주 정의 불일치 | 중간 | 홈·주간 요약은 월–일, 기록 탭 주 줄은 일–토 |
| 월 요약 정의 불일치 | 낮음–중간 | 곡 연습만 셈. 새 월간 플래너가 이 값을 쓰면 홈과 숫자가 다르다 |
| 삭제 일관성 | 중간 | §8.3 표: 레슨 삭제 뒤 남는 숙제, 숙제 삭제 뒤 남는 목표·연결, 세트 실행 행만 지우면 단계·목표 행이 남음, 목표 행을 지워도 `goal.performance.minutes`가 남음 |
| 기기 간 충돌 | 중간 | `vocal_data.payload` 한 문서를 통째로 동기화한다. 레코드 단위로 최신 `updatedAt`이 이긴다(필드 병합 없음). `practices`·`lessons`·`assignments`는 삭제가 항상 이긴다. 루틴은 변경 기록과 `reconcile`로 보완돼 있다. 같은 연습을 두 기기에서 고치면 한쪽 편집이 사라진다 |
| 문서 크기 | 중간 | 일지·컨디션을 매일 추가하면 한 JSON이 계속 커진다. 저장할 때마다 전체를 다시 문자열로 만들고 업로드한다 (`core.js`, `cloud-sync.js:296`) |
| 로컬 전용 상태 | 낮음 | 타이머·세트 세션·입력 임시 저장은 기기에만 있다. 기기를 바꾸면 이어지지 않는다 (설계) |
| 개인정보 | 중간 | AI 다음 연습·숙제 후보는 연습 메모와 레슨 피드백을 외부 AI에 보낸다 (확인 뒤). 컨디션·증상 텍스트가 붙으면 민감도가 높아진다. 푸시 내용은 곡 제목과 기기 이름뿐 |
| iOS Safari | 중간 | 웹 푸시는 홈 화면에 추가한 앱에서만 되고(iOS 16.4+) **실기기 미검증**. 로컬 알림 예약 API가 없으므로 연습 리마인더는 서버 푸시가 필요하다. localStorage 용량 제한과 장기 미사용 시 삭제(ITP) 위험이 있다. 세트·타이머 시계는 벽시계 기준이라 잠금·백그라운드에서도 맞다 (`practice-set-model.js` 머리 주석) |
| 이름만 있는 선생님 | 원칙 | `lesson.teacher`는 텍스트다. 선생님 확인 상태를 넣으려면 2.0 권한 설계가 필요하다 |
| 숨은 표시 분기 | 낮음 | 홈 무대 카드의 `kind==='audition'` 분기는 데이터가 없어 쓰이지 않는다 |

---

## 8. 추가 요구 반영

### 8.1 (a) 기능 분류: 유지 / 통합 / 개선 / 제거 후보

제거는 권고일 뿐이다. 데이터는 지우지 않고 읽기 호환을 유지하는 것을 전제로 한다.

**연습 시간을 넣는 길은 지금 9개 이상이다.**
- 연습 기록 시트
- 녹음 직후 칩
- 자동 `rec-time`
- 목표 시간·녹음 시트 (`perform`)
- 오늘 기록 연결
- 오늘의 연습 세트
- 따라 하기
- 타이머
- 보이스 체크
- (연습실, 가져오기)

| 기능 | 분류 | 이유 |
|---|---|---|
| 연습 기록 시트 (`VZ.practiceSheet`) | **유지·개선** | 혼자 서는 일지 입력의 중심. 시간 없는 메모·컨디션 입력, 같은 곡 목표에 자동 연결(G2 방지)이 필요 |
| 녹음 직후 칩 | 유지 | 한 번만 기록하는 원칙에 맞음. 녹음 → 시간이 한 단계로 끝남 |
| 자동 `rec-time` | 유지·개선 | 녹음만 한 날도 시간이 잡힘. 타이머와 겹치는 문제(G1)와 "녹음으로 셈" 설명이 필요 |
| 목표 시간·녹음 시트 (`perform`)와 오늘 기록 연결 (`link`) | **통합** | 같은 목적(목표에 실적 붙이기)에 길이 두 개. 그날 같은 곡 기록이 있으면 새 시간 대신 "연결"을 먼저 제안하는 한 흐름으로 |
| 오늘의 연습 (daily-set) + 오늘 연습 세트 (practice-set) | **통합 (이미 진행 중)** | daily-set이 practice-set 엔진 위에 얹혀 있다. UI는 daily-set 하나로, 모델은 계층 유지 |
| 따라 하기 | 통합 | 이미 "단계 하나짜리 세트". 별도 경로(`#/guided-practice`)는 다음 연습의 버튼으로만 |
| 타이머만 켜기 | 유지·개선 | 녹음 없는 날의 가장 쉬운 입력. 멈춘 뒤 곡·분류를 묻거나 그날 녹음과 연결해야 함(G1) |
| 매일 보이스 체크 | 유지·통합 | 컨디션의 핵심 데이터. 플래너의 컨디션 입력에 합쳐 녹음 없는 목 상태 입력 추가 |
| 노래 연습실 (`#/practice-room`) | **제거 후보 (화면)** | 이미 과거 제출 읽기 전용(`past=1`). 과제는 세트로 옮겨짐. 데이터는 유지하고 녹음 상세·기록 탭에서 읽기 |
| 집중 연습 계획 (`monthly-vocal`) | **통합·개선** | 이름은 "월간"이지만 1–14일 곡 구간 계획이고, 성장 › 월별 리포트 안쪽에 있다(너무 깊음). 목표에 `songId`가 없다. 루틴(`routine`)에 곡·구간·지표를 더해 하나로 |
| 매일 반복 목표 | 유지 | 주간·월간 계획의 실행 단위로 재사용 |
| 계획 결과 리포트 | 유지 (계획과 통합) | 측정 규칙이 성장 리포트와 같음 |
| 다음 연습 | 유지 | 추천 출처 8개를 하나로 모은 집계기. 플래너 추천의 입력 |
| AI 다음 연습 초안 (`practice-review`) | 개선 | 다음 연습 안에 같은 기능이 있음. 화면 경로가 2개 |
| 월별·전체 리포트에서 목표 만들기 (`monthly-growth.js:156`, `overall-growth-ui.js:284`) | 통합 | `VZ.nextPractice.addGoal` 하나로 |
| 단계 / 내 로드맵 | 유지 (이미 통합) | `#/roadmap` → `#/levels` |
| 주간 요약 | 유지 | 주간 회고의 집계 기반 |
| `#/practice-stats` | 통합 | 성장 기간 화면과 겹침 |
| 기록 탭 월 요약 | 개선 | 곡만 세는 정의를 표시하거나 홈 정의와 맞추기 |
| 하루·주 목표 시간 | 유지 | 월 목표 시간 확장 |
| 오늘의 목표 시트 | 유지 | |
| 레슨 일정·피드백·준비 메모 | 유지·개선 | 피드백 → 숙제·지적 → 다음 레슨 준비가 한 흐름이 아님 |
| AI 레슨 숙제 후보 | 개선 | 숙제 후보 1개만. 피드백 문장 선택 → 숙제 여러 개, 요약 없음 |
| 레슨 지적 | 유지 | 결과(지켰어요·놓쳤어요)가 있는 유일한 피드백 구조 |
| 숙제 | 유지·개선 | 선생님 확인 없음. 레슨 삭제 뒤 남은 숙제 정리 정책 |
| 지난 레슨 결과 카드 (`overdueCard`) | 통합 | 완료 처리 길이 3개(카드, 상세 버튼, 피드백 체크) |
| 웹 푸시 (녹음 전달) | 유지 | 리마인더 기반으로 재사용할 수 있음 (서버·테이블 있음) |
| 홈 벨 | 개선 | 분석 건수만 보여 줌. 숙제 마감·지난 레슨 결과로 확장할 수 있음 |
| 홈 오디션 분기 | 개선 | 공연 종류 필드가 생기기 전까지 쓰이지 않음 |

경로가 너무 깊은 곳
- 집중 연습 계획: 성장 › 월별 › 리포트 › 집중 연습 계획 › 새 계획.
- 연습 기록 직접 입력: 기록 탭 › 직접 적기 › 연습 기록. 홈 카드에는 없다.
- 레슨 준비 메모: 레슨 상세 › 연필 › 시트 아래.
- 숙제 목록: 기록 탭 › 숙제.
- 주간 요약: 성장 › 기간 › 주 (홈의 주간 행에서도 들어갈 수 있음).

### 8.2 (b) 혼자 서는 기록 지원

"한 번만 기록"은 같은 내용을 두 번 입력하지 않는다는 뜻이다. 녹음 없이 쓰는 기록도 지원해야 한다.

| 혼자 서는 기록 | 지금 쓸 수 있는 것 | 한계 |
|---|---|---|
| 녹음 없는 연습 일지 | `practices` 행에 `mediaIds:[]`, `memo`, `rating`, 분 (시트) / 타이머 행 | **분 ≥1 필수**: 시간 없는 메모만으로는 저장 불가. 타이머 행은 곡·분류·메모가 비어 있고 나중에 오늘 카드에서 고쳐야 함 |
| 목표 | `dailyGoals` (녹음·시간 없이 체크만 가능: `setGoal`) | 주·월 목표 내용은 없음 |
| 컨디션 | `voiceCheck.selfRating/tags` | 30초 녹음이 필수. 녹음 없는 컨디션 입력 없음. 연습실 `draft.comfort/symptoms`는 옛 데이터만 |
| 회고·느낀 점 | `practices.memo` ("오늘 연습에서 느낀 점"), `lessons.memo` (내 메모), `prepMemo`, 녹음 `review` | 하루·주·월 단위 회고는 없음. 메모가 연습 행마다 흩어져 있음 |
| 레슨 피드백 | `lessons.feedback/songFeedback` (녹음 없이 가능) | — |
| 성공한 발성 감각 | 없음 (`memo` 자유 텍스트뿐) | 새 엔터티 필요 |

### 8.3 (c) 데이터 라이프사이클

일관되면 ✅, 일관되지 않으면 ⚠.

**practices**
- 생성: §3.1의 7가지 경로.
- 편집: 시트로 수정한다. `writePractice`가 `Object.assign`으로 고치고 `updatedAt`이 찍힌다. 자동 행을 고치면 `practiceTimeSource`가 `manual`로 바뀌어 사용자 행이 된다 ✅.
- 연결: `mediaIds`, `completed`, `goalId`. 녹음을 연결하거나 풀어도 시간은 바뀌지 않는다 ✅.
- 삭제: 상세 시트에서 삭제하면 묘비가 남고 녹음은 그대로다 ✅. 집계에서 바로 빠진다 ✅.
- ⚠ `rec-time` 행을 지우면 그날 그 곡의 녹음 시간은 다시 생기지 않는다 (의도된 동작, 안내 필요).
- ⚠ `goal:` 행을 지워도 `dailyGoal.performance.minutes`와 `completed`가 남는다. 시간 합계는 0이 되지만 목표 쪽 기록에는 분이 남는다.
- ⚠ 세트 실행 행만 지우면 단계 행과 목표 행은 남는다 (시간 일부가 남음).
- ⚠ 숙제 수행 연결 id는 숙제를 지운 뒤에도 남고 "삭제된 숙제"로 보인다.

**dailyGoals**
- 생성: 계획 시트, 루틴, 다음 연습, AI 숙제 후보, 집중 계획, 연습실, 리포트.
- 편집: 계획 시트(`savePlan`, 스냅샷 충돌 검사), 루틴 이름 변경 ✅.
- 연결: `performance`, `goal:` 행, `goalId`.
- 삭제: 계획 시트에서 빼면 지워진다. 단 **완료했거나 수행 기록이 있는 목표는 지우지 못하게 막는다** (`keptGoal`) ✅.
- 루틴을 끝내거나 줄이면 오늘 이후의 미완료 날만 지운다 ✅. 다른 기기에서 편집한 목표는 삭제를 이긴다 ✅.
- ⚠ 숙제·계획을 지워도 그 출처로 만든 목표는 남는다 (고아 `sourceId`).

**루틴 (`practicePlans` routine)**
- 생성 → 변경 기록(`routine-change`)은 추가만 한다 → `reconcile`로 기기 간 합의한다 ✅.
- 삭제(행 제거)하는 UI는 없고 종료만 있다 ✅.

**집중 계획 (`monthly-vocal`)**
- 생성하면 날짜별 목표를 미리 만든다.
- 종료하면 `archived`가 된다. ⚠ 남은 미래 날짜 목표는 지우지 않는다 (`monthly-practice-plans.js:98-104`는 `archived`만 바꿈).
- 결과 리포트는 `vocalPlanReports`에 갱신 저장한다.

**lessons**
- 생성(시트, 정산 가져오기) → 편집(상태는 별도 버튼, 피드백 시트) → 연결(녹음, 숙제, 지적 `lessonId`, 정산 차감) → 삭제(`lesson-deletion`: 정산 취소 → 선택한 녹음 삭제 → 레슨 삭제, 다시 시작할 수 있는 작업) ✅.
- ⚠ 연결된 숙제·지적(`lessonId`)·오늘 목표는 그대로 남는다. 레슨에서 나온 시간은 없으므로 시간 합계에는 영향이 없다.

**assignments**
- 생성(수동, AI) → 편집(시트) → 연결(연습 `completed`, 목표 `sourceId`, 루틴) → 완료(수동 체크, `doneAt`) → 삭제(확인창 "연습 기록은 그대로 남아요") ✅. 연습 시간은 그대로다 ✅.
- ⚠ 숙제 목표, 숙제 루틴, 연습 행의 `completed` id가 남는다.

**performances** (캘린더 무대)
- 다른 분석 범위. 회차 단위 `status`와 `appeared`. 홈과 세트(`PERFORMANCE_DAYS`)가 읽는다.

**calendar**
- 저장하는 것이 없다. 모두 위 레코드에서 계산한다 ✅.
- ⚠ 지운 목표가 하루 카드에 "계획"으로 보이는지는 `deleted.dailyGoals`로 거른다 ✅. 하루 연습 합계는 id 중복을 제거하지 않는다 ⚠.

### 8.4 (d) 현재 사용자 흐름

**🔁 = 같은 정보 두 번 입력, 🔍 = 화면 찾기 필요**

#### 레슨 날

1. (미리) 기록 탭 › `+ 직접 적기` › 레슨 일정, 또는 기록 탭 › 레슨 › `+`.
   - 날짜·시작 시간(필수)·장소·선생님(지난 값 자동 채움)·곡·준비 메모.
   - 정산 앱에서 차감하면 레슨이 따로 생긴다 (`billing-lessons.js`). 🔁 같은 레슨이 정산과 앱에 따로 존재할 수 있다(연결 로직 있음).
2. 레슨 중 녹음: 레슨 상세 › `+ 녹음`(`#/record?lesson=`)으로 들어가야 자동 연결된다. 마이크 탭에서 녹음하면 "레슨 녹음" 종류를 고른 뒤 연결 제안이 나온다. 🔍
3. 끝난 뒤: 레슨 상세 › 레슨 완료(정산 차감 확인), 또는 홈·목록의 "지난 레슨 결과" 카드, 또는 피드백 시트의 "완료로 표시". 🔍 완료 경로가 3개다.
4. 피드백 시트: 전체·곡별·내 메모를 입력한다.
5. 레슨 지적: 상세 › 마디별 지적으로 적기. 🔁 피드백에 쓴 내용을 마디 단위로 다시 입력한다.
6. 숙제: 상세 › 숙제 `+ 추가`에서 제목을 다시 입력한다. 🔁 피드백 문장을 옮겨 적는다. 또는 `피드백에서 AI 숙제 후보 찾기`(후보 1개)를 쓴다.
7. 숙제를 매일 하려면 오늘의 목표 시트 또는 숙제 매일 반복을 따로 설정해야 한다. 🔍

#### 녹음하는 연습 날

1. 홈 › 오늘의 연습 카드. 하루 첫 방문이면 목표 시트가 뜬다(다음 연습 3개 제안, 개인 목표, 반복).
2. A안: `오늘의 연습` 세트 실행 → ① 보이스 체크 30초(목 상태 평가) → 기본기 → 숙제·지적 → 곡에 적용하기 → (녹음 단계) → 요약 저장. 목표 체크와 시간 행이 자동으로 처리된다.
3. B안: 마이크 탭 또는 곡 › 녹음 → 저장 → 칩 "이 곡 연습 N분"(누르면 직접 입력 행), 누르지 않으면 자동 `rec-time`.
   - 오늘 이 곡 목표가 있으면 녹음 자동 묶기(되돌리기 가능). 체크는 하지 않는다.
4. 목표 체크: 홈 원(체크만), 또는 "시간 적고 체크"(`perform`), 또는 "오늘 기록 연결". 🔁 3단계에서 칩으로 시간을 적고 4단계에서 목표 시간을 또 적으면 **이중 집계**(G2).
5. 느낀 점·만족도: 연습 기록 시트(기록 탭이나 기록 상세에서 "자세히 적기")와 녹음 화면의 메모·내 만족도. 🔁 두 곳에 나뉘어 있다. 🔍 홈 카드에서 바로 쓸 수 없다.

#### 녹음 없는 연습 날

1. 홈 › 타이머 시작 → 멈추기. 곡·분류가 비어 있는 트레이닝 행("아직 안 정함")이 저장된다. 오늘 카드에서 나중에 고친다. 🔍
2. 또는 기록 탭 › `직접 적기` › 연습 기록: 분 ≥1 필수, 숙제 질문, 만족도, 메모. 🔍 홈에서 두 단계 이상.
3. 목표: 홈에서 체크만, 또는 시간 적고 체크. 🔁 타이머 시간과 목표 시간을 따로 적으면 이중 집계. 오늘 기록 연결로 피할 수 있지만 사용자가 알아야 한다.
4. 컨디션: 보이스 체크는 녹음이 필요하다. 녹음 없이 목 상태만 남길 방법이 없다.
5. 하루 회고: 연습 행 메모뿐. 시간 없는 메모는 저장할 수 없다.

#### 레슨 전 주

1. 홈 다가오는 일: 다음 레슨 D-n과 숙제 개수.
2. 숙제 진행: 기록 탭 › 숙제(세션·횟수). 🔍
3. 놓친 레슨 지적: 다음 연습 목록이나 세트 1단계에 나온다.
4. 한 주 돌아보기: 성장 › 기간 › 주(주간 요약, 복사). 🔍 홈 주간 행에서도 들어갈 수 있다.
5. 준비 메모: 레슨 상세 › 연필 › 준비 메모. 🔁 연습 메모·주간 요약·지적 결과를 직접 옮겨 적는다. 🔍 숙제와 주간 요약 화면에서 바로 가는 길이 없다.

---

## 9. 열린 질문

1. 4.3–4.8 원문의 정확한 필드 목록. 이 문서는 제목만 보고 해석했다.
2. 일지에서 "시간"의 기준을 무엇으로 할지. 타이머 벽시계 시간이 같은 날 녹음을 포함한다고 볼지(G1). 목표 시간과 일반 기록이 같은 연습일 때 자동으로 합칠지(G2).
3. 시간 없는 일지와 컨디션 레코드를 `practices`(새 `practiceTimeSource`, 분 0)에 둘지, 새 컬렉션(`ARRAYS`, `data-merge COLLECTIONS`에 추가)에 둘지. 새 컬렉션을 만들면 이전 버전 앱과의 병합 호환을 검토해야 한다.
4. 주 시작을 월요일과 일요일 중 어느 쪽으로 통일할지.
5. 기록 탭 월 요약을 곡 전용으로 둘지 전체 연습으로 바꿀지.
6. 레슨·숙제를 삭제할 때 연결된 목표·루틴·지적을 정리하는 정책. 영구 삭제 원칙(v1.2)과 맞춰야 한다.
7. 리허설·오디션·일반 일정을 `performances`의 종류로 넣을지, 새 일정 컬렉션을 만들지.
8. 연습 리마인더를 서버 푸시(`vzip_push_subscriptions`)로 만들지. iPhone 실기기 수신 검증이 먼저 필요하다.
9. 문서 크기: 일지를 매일 추가할 때 `vocal_data.payload` 한 행 구조를 유지할지.
10. "선생님 확인"을 1.0 학생용에서 숙제 상태로 둘지, 2.0까지 미룰지.
