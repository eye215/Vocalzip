# 04. 기능 요구사항 정의서 (FRD) — 보컬 성장 플래너

작성: 2026-11-30 · 기준 코드 `main` `df6b85a1` · 상태: **설계안** (구현된 것 없음, 코드 변경 없음)
기준 문서: [00-설계결정](00-설계결정.md) (충돌 시 00 우선) · 근거: `asis/01~04` · 데이터 모양: [05](05-데이터모델-ERD.md) · 연동: [06](06-기능간-데이터-연동정의서.md) · 이전: [09](09-마이그레이션-계획.md)

---

## 0. 읽는 법

### 0.1 ID와 영역 코드

`FR-<영역>-NN`. 영역 코드:

| 코드 | 영역 | 코드 | 영역 |
|---|---|---|---|
| X | 공통(중복 제거·시간 모델·동기화·저장·삭제) | W | 주간 플래너 |
| H | 오늘 탭(홈 `#/home`) | M | 월간 플래너 |
| J | 하루 일지 | Y | 연간 목표·보컬 정체성 |
| C | 컨디션 | D | 발성 감각(발견·재현) |
| L | 레슨·레슨 지적(발생) | R | 레퍼토리 |
| I | 레슨 지적 누적 추적(문제·해결책·상태) — 00 §2.2 | S | 보컬 역량 |
| HW | 숙제 | RP | 리포트 |

### 0.2 Phase 표기

00 문서와 소유자 우선순위 번호를 그대로 Phase 번호로 쓴다. 03·08·11과 같은 번호·우선순위다(2026-11-30 정합성 점검). 레퍼토리 새 필드(FR-R-01)는 일정 종류와 함께 Phase 4에서 한다.

| Phase | 내용 | 우선순위 |
|---|---|---|
| 1 | 데이터 연결 정리: 등록 릴리스, localStorage 정리, 주·날짜·시간·횟수 통일, 겹침 합치기 제안, 삭제 후 남는 참조 | P0 |
| 2 | 하루 일지 + 컨디션 (+ 홈 빠른 입력) | P0 |
| 3 | 숙제 ↔ 주간 목표, 레슨 지적 발생·누적 추적(issues) | P0 |
| 4 | 주간·월간 플래너 + 자동 합계 + 일정 종류 + 레퍼토리 필드 + 일·주·월 리포트 | P1 |
| 5 | 발성 감각 아카이브 (discoveries) | P1 |
| 6 | 연간 목표·꿈의 배역·연간·목표별 리포트 | P1 |
| 7 | 컨디션 vs 분석, 보컬 역량, 리포트 확장 | P1 |
| 8 | AI 계획 제안 | P2 |
| 9 | 통합 QA (회귀 + 기능 간 E2E) | — (우선순위 밖, 모든 Phase 공통 마무리) |

### 0.3 완료 기준 표기

모든 FR은 세 단계를 따로 적는다. **이 문서의 어떤 FR도 완료되지 않았다.**

- **코드**: 구현 PR이 머지됨.
- **자동**: 순수 모델 Node 테스트(`tests/*.test.cjs`) 또는 Playwright가 통과함. 가짜 데이터만 쓴다(예: 곡 *On My Own*, 롱톤).
- **실기기**: 소유자가 실제 iPhone/iPad와 운영 클라우드에서 확인함. 자동 테스트로 대신하지 않는다.

공통 회귀 조건(모든 FR에 붙는다): 기존 Node 테스트 전부 통과, `tests/growth-characterization.snapshot.json` 숫자 불변(바뀌면 PR에 이유), 홈·주간 요약·성장의 연습 시간 합계가 `VzipPracticeTime` 합계와 같음.

### 0.4 화면 위치 (00 §4 확정)

하단 메뉴와 녹음 버튼은 **바꾸지 않는다**: 오늘 · 내 곡 · 기록 · 성장 + 녹음 버튼. 기존 경로도 그대로다. 이 문서의 "홈"은 오늘 탭(`#/home`), "플래너"는 기록 탭(`#/calendar`) 안의 일·주·월·연 보기, "보관함"은 내 곡 탭이다. 새 화면 경로는 [02 §2.2](02-TO-BE-IA.md) 표대로 기존 탭 키 아래에 **추가만** 한다(기존 경로·리다이렉트 변경 없음). 네 탭이 함께 여는 공통 화면은 문제 상세 `#/issue/<id>` 하나다(FR-I-14). 탭 키·내비 이전 작업은 없다.

### 0.5 공통 용어 (모든 공식이 쓴다)

| 용어 | 정의 |
|---|---|
| live(목록) | 같은 id는 `updatedAt`이 큰 것 하나(`practice-time-model.js records`)이고, `deleted[목록]`에 id가 있으면 뺀 것 |
| 기간 | 하루 `[d,d]`, 주 `[월요일, 일요일]`(FR-X-04), 월 `[YYYY-MM-01, 말일]`, 연 `[YYYY-01-01, YYYY-12-31]`. 모두 기기 날짜 문자열 비교 |
| A(p) | `VzipPracticeTime.actualMinutes(p)`: `unconfirmed`이면 0, 아니면 `manualMinutes` → `minutes` → 0. 녹음 길이는 더하지 않는다 |
| T(기간) | Σ A(p), p ∈ live(practices), p.date ∈ 기간 |
| N(기간) | 연습 횟수 = \|{p ∈ live(practices), p.date ∈ 기간, A(p) ≥ 1}\| (FR-X-07) |
| 연습한 날 | {d ∈ 기간 : Σ A(p.date=d) ≥ 1}의 개수 |
| 출처 배지 | `측정` / `내 평가` / `선생님` / `참고값` (P5) |
| 부족 문구 | "아직 기록이 부족해요 (n/최소)" (P6) |

---

## 1. FR-X 공통 (Phase 1 데이터 정리 포함)

### FR-X-01 새 컬렉션 등록 릴리스
- 설명: 새 컬렉션 5개(`journals`, `conditions`, `discoveries`, `skillRatings`, `issues`)를 **쓰기 기능 없이** 먼저 등록해 배포한다(00 §7-1).
- 입력: 없음.
- 처리 규칙:
  1. `app/core.js ARRAYS`, `data-merge.js COLLECTIONS`, `app/account-scope.js` 복사 목록(`:59`), `app/storage.js SECTION` 라벨에 5개를 같은 순서로 추가한다.
  2. `EDIT_BEATS_DELETE`에는 넣지 않는다(삭제가 이긴다 — 영구 삭제 정책 D04).
  3. 이 릴리스는 새 컬렉션에 아무것도 쓰지 않는다. 화면도 추가하지 않는다.
  4. 최소 앱 버전 표시(FR-X-02)를 함께 넣는다.
- 출력: 옛 레코드는 그대로. 새 키 5개는 빈 배열로 읽힌다(`core.js read`가 채움).
- 우선순위 / Phase / 선행: P0 / 1 / —
- 데이터·영향: payload 최상위 키 5개(빈 배열). `data-merge.js`는 V5 규칙상 보호 파일 → 소유자 승인(D7).
- 완료 기준: 코드=4곳 등록 · 자동=`merge()`가 새 컬렉션의 삭제 표식을 보존(두 기기 시나리오), 옛 15개 결과 불변 · 실기기=등록 릴리스 후 두 기기 동기화로 payload가 바뀌지 않음을 `#/storage`로 확인.

### FR-X-02 최소 앱 버전 표시와 쓰기 잠금 (D4)
- 설명: 새 컬렉션에 처음 쓰는 기기가 payload에 "이 버전 이상만 써 주세요" 표시를 남긴다. 그보다 낮은 앱은 플래너 컬렉션을 **읽기만** 한다.
- 입력: 앱 빌드 상수 `VZIP_CLIENT_LEVEL`(정수, 등록 릴리스 = 1).
- 처리 규칙:
  1. 최상위 키 `appFloor: {planner: <level>, at}`(컬렉션 아님). `{...remote, ...local}` 병합에서 기기 쪽에 없으면 서버 값이 남는다(`data-merge.js:19`).
  2. 등록 릴리스부터 모든 앱은 `appFloor.planner > VZIP_CLIENT_LEVEL`이면 새로고침 안내를 띄우고 새 컬렉션 쓰기를 막는다.
  3. 등록 릴리스 **이전** 앱은 이 표시를 모른다. 그래서 등록 후 최소 7일 + 소유자 기기 전부가 등록 릴리스 이상인지 확인한 뒤 쓰기 Phase를 켠다(09 M2).
- 출력: 안내 배너, 쓰기 버튼 비활성.
- 우선순위 / Phase / 선행: P0 / 1 / FR-X-01
- 데이터·영향: payload 최상위 `appFloor`(새 키, 약 40B).
- 완료 기준: 코드 · 자동=낮은 레벨 앱이 쓰기를 거부 · 실기기=PWA를 오래 열어 둔 iPad에서 안내가 뜨는지.

### FR-X-03 localStorage 정리 (선행 조치)
- 설명: payload 바깥의 사본·캐시를 IndexedDB로 옮기고 개수·용량을 제한한다(00 §6, asis/01 §7a). 상세는 [05 §7](05-데이터모델-ERD.md#7-localstorage-캐시저장-공간-정리-계획).
- 입력: 기존 키 `vzip_before_cloud_<ts>`, `vzip_before_import_<ts>`, `vzip_song_suggest_v2:*`(+v1), `vzip_song_segment_v1:*`, `vzip_song_assignment_backup:*`, `vzip_score_ink_v1:<owner>`.
- 처리 규칙:
  1. 옮기기 순서: IDB에 쓰기 → 다시 읽어 길이·JSON 검사 → 그다음에만 localStorage 키 삭제. 실패하면 아무것도 지우지 않는다.
  2. 기기 사본 `before_cloud`는 IDB에 최근 2개, `before_import`는 최근 1개. 서버 `vocal_history`가 같은 역할을 한다.
  3. 곡 추천·구간 캐시는 IDB LRU 200개. 원본은 서버 `vocal_song_texts`.
  4. `vzip_before_cloud` 쓰기 실패 시에도 오래된 사본 정리가 돌도록 정리를 쓰기 **앞**으로 옮긴다(`cloud-sync.js:66`의 같은 try 문제).
  5. 계정 분리 전 원본 `vocal-zip_mvp_v1`과 원본 IDB는 **지우지 않는다**(승인 항목, 09 M1-4).
  6. 목표: localStorage 전체 ≤ 2.5MB. `#/storage`에 2.5MB 초과 경고.
- 출력: `#/storage`에 옮긴 항목·남은 용량 표시.
- 우선순위 / Phase / 선행: P0 / 1 / —
- 데이터·영향: localStorage 키, 새 IDB `vzip_device_backups_v1`, `vzip_text_cache_v1`. `cloud-sync.js`는 보호 파일 → 승인.
- 완료 기준: 코드 · 자동=가득 찬 가짜 storage(4.7MB)에서 이전 후 ≤2.5MB, 실패 주입 시 키 보존 · 실기기=소유자 iPad의 `#/storage` 수치 전후 기록.

### FR-X-04 주 시작 = 월요일 (D2)
- 설명: 모든 "이번 주"를 월–일로 맞춘다.
- 처리 규칙: `record-week-model.js:13 weekStart`(일요일 시작)를 월요일 시작으로 바꾼다. 다른 곳(`student-home-model.js:22`, `weekly-summary-model.js:24`, `growth-month-model`)은 이미 월요일. 주 id는 `week:<월요일 YYYY-MM-DD>`.
- 출력: 기록 탭 주 줄이 월–일.
- 우선순위 / Phase / 선행: P0 / 1 / D2 승인
- 데이터·영향: 저장값 없음(표시만). `tests/calendar-summary.spec.cjs` 등 주 줄 테스트 갱신.
- 완료 기준: 코드 · 자동=같은 가짜 데이터로 오늘 탭 주·주간 요약·기록 탭 주의 날짜 묶음이 같다 · 실기기=일요일 밤에 세 화면이 같은 주를 보인다.

### FR-X-05 날짜 기준 = 기기 날짜 (00 §3, 확인 필요)
- 설명: 플래너가 만드는 모든 레코드의 날짜는 `VZ.today()`(기기 로컬)이다.
- 처리 규칙:
  1. 플래너 레코드: 기기 날짜.
  2. 녹음 날짜: `M.dateOf`(= `recordedDate`, 없으면 `created`). 성장 화면의 `growth-dataset.js dateOf`(한국 날짜)를 기기 날짜로 바꾸는 것은 **성장 숫자 고정 테스트가 바뀌므로 별도 PR + 소유자 확인**으로 한다. 그때까지 플래너는 녹음 날짜에 `M.dateOf`를 쓰고, 성장 리포트 링크는 성장 규칙 날짜를 쓴다는 각주를 단다.
- 우선순위 / Phase / 선행: P0 / 1 / 소유자 확인
- 완료 기준: 자동=시간대를 바꾼 가짜 시계로 플래너 날짜가 기기 날짜와 같음.

### FR-X-06 연습 시간 모델 하나로
- 설명: 연습 시간을 보이는 모든 곳이 `T(기간)`(§0.5)을 쓴다(P4).
- 처리 규칙 (asis/03 §5.3, asis/04 §4.5):

| 곳 | 지금 | 바꾸는 것 |
|---|---|---|
| 기록 탭 날짜 링·하루 합계 (`views-lessons.js dayButton/drawDay`) | id 중복 제거 없음 | `records()`+묘비 필터 |
| `#/practices` 날짜 머리 (`student-home-app.js:298`) | 중복 제거 없음 | 같음 |
| 기록 월 요약 (`calendar-summary.js summarize`) | 곡 연습만, 묘비 필터 없음 | 전체 T를 큰 숫자로, "곡 연습 n분"은 보조 줄로. 묘비 필터 추가 |
| 성장 연습 구성 (`growth-me-model.js mix`) | 연습 분 + 녹음 길이 | 합계 = T. 녹음 길이는 "녹음 n분(참고)"로 합계 밖에 |
| 세트 요약 (`weekly-summary practiceSet`) | 세트 밖 시간 섞임 | 보조 표시 유지, 합계에 쓰지 않음 |

- 출력: 모든 화면 같은 숫자.
- 우선순위 / Phase / 선행: P0 / 1 / —
- 데이터·영향: 저장 없음. 성장 숫자 고정 테스트에서 "연습 구성" 값이 바뀐다 → PR에 이유 기록.
- 완료 기준: 자동=회귀 테스트 "같은 db → 6개 화면 합계 동일"(G1·G2 데이터 포함) · 실기기=소유자 기기에서 오늘·기록·성장 숫자 대조.

### FR-X-07 연습 횟수 정의 하나로 (D2)
- 설명: "연습 횟수"는 `N(기간)` = 중복 제거 후 `A(p) ≥ 1`인 연습 기록 수.
- 처리 규칙: 보이스 체크 행(최대 0.5분), 시간 미입력 가져오기 행(0분), 합치기로 0분이 된 행(FR-X-08)은 세지 않는다. "연습한 날"은 따로 표시한다. 기존 정의 3개(`calendar-summary` 녹음 포함 회수, `views-more.js:388` 건수, `growth-month-model.done` 일수)는 화면 문구에서 "연습 n회 · 연습한 날 n일"로 바꾼다.
- 우선순위 / Phase / 선행: P0 / 1 / D2
- 완료 기준: 자동=0.5분 행·0분 행·중복 id가 섞인 가짜 데이터로 N 검증.

### FR-X-08 같은 연습 겹침 → 합치기 제안 (자동 삭제 없음)
- 설명: 같은 연습이 두 번 들어간 경우(asis/03 G1·G2)를 찾아 **제안만** 한다.
- 입력: 하루치 live(practices), 그날 녹음 목록(`M.cached()`).
- 처리 규칙:
  1. 감지 G2(같은 곡 두 번): 같은 날, 같은 `songId`, `practiceMode≠training`, A>0인 행이 2개 이상이고 그중 하나가 `goal:` 또는 `practice-set:` 행, 또는 두 행이 같은 `mediaId`를 가짐.
  2. 감지 G1(타이머 + 녹음): 같은 날 `free-timer` 트레이닝 행(A>0, `mediaIds` 비어 있음)과 `rec-time:` 행이 있음.
  3. 제안 문구: "같은 연습인가요? 합치면 오늘 합계가 40분 → 20분이 돼요." 미리보기에 전·후 합계를 보인다.
  4. 합치기(사용자 탭): 남길 행을 사용자가 고른다(기본값: `mediaIds`·`goalId`가 있는 행). 나머지 행은 **지우지 않고** `mergedFrom:{manualMinutes, minutes, practiceTimeSource, at}`에 원래 값을 적은 뒤 `manualMinutes:0`, `practiceTimeSource:'manual'`, `mergedInto:<남긴 id>`로 바꾼다. `rec-time:` 행도 같은 방식(출처가 `manual`이 되어 자동 행 엔진이 다시 건드리지 않음 — `recording-time-model.js` 머리 주석).
  5. 되돌리기: `mergedFrom` 값으로 복원하고 `mergedInto`·`mergedFrom`을 지운다. 다른 기기에서도 가능(레코드 안에 원래 값이 있음).
  6. "다르게 한 연습이에요"를 고르면 그 짝(id 두 개)을 기기 로컬 `vzip_overlap_ok_v1:<owner>`에 남겨 다시 묻지 않는다.
- 출력: 오늘 카드·하루 일지·주간 화면의 노란 칩 "겹친 기록 1건".
- 우선순위 / Phase / 선행: P0 / 1 / FR-X-06
- 데이터·영향: `practices` 선택 필드 `mergedInto`, `mergedFrom`(05 §3.2).
- 완료 기준: 자동=G1(35→30분), G2(40→20분), 되돌리기 후 원래 합계 · 실기기=소유자가 일부러 겹친 기록을 만들어 확인.

### FR-X-09 가져오기가 만든 연습 행
- 설명: `import-hub.js:297`이 만든 `practiceTimeSource:'unconfirmed'` 0분 행을 플래너가 일관되게 다룬다.
- 처리 규칙:
  1. 시간·횟수에 넣지 않는다(A=0). 자동 행 엔진이 녹음 길이로 바꾼 행(`practiceTimeSource:'recording'`, `fromUnconfirmed`)은 엔진 규칙대로 센다.
  2. 하루 일지에서 "가져온 녹음 n개 · 시간 확인 필요"로 묶어 보인다. 탭하면 기존 연습 시트(분 입력)로 간다.
  3. 일괄 변환·삭제는 하지 않는다.
- 우선순위 / Phase / 선행: P0 / 1 / —
- 완료 기준: 자동=가져온 행만 있는 날의 T=0, N=0, 일지 항목 1묶음.

### FR-X-10 삭제 후 남는 참조 정리
- 설명: 지운 레코드를 가리키는 id를 읽을 때 걸러 내고, 일부는 병합 정리 함수에 추가한다.
- 처리 규칙:

| 지운 것 | 남는 참조 (asis 근거) | 처리 |
|---|---|---|
| 녹음 | `practicePlans(ai-exercise).mediaId`, `score-point-run.recordingId`, `songs.noteCompare.takes[id]`, vocal-lab `snapshots` (asis/02 §5.1) | 읽을 때 `deleted.media`로 거름. `unlinkMedia`(보호 파일, 승인)에 `ai-exercise.mediaId`, `score-point-run.recordingId`, 새 `discoveries.mediaId`, `discoveries(trial).mediaId`, `conditions` 없음 추가 |
| 곡 | 녹음·평가·지적·계획의 `songId` (asis/02 §7.4) | 읽을 때 "삭제된 곡"으로 표시. 새 필드(`issues.songIds`, `week.focusSongIds`, `month.focusSongIds`, `year.goals[].songIds`)도 읽을 때 거름 |
| 레슨 | 지적 `lessonId`, 오늘 목표 (asis/03 §8.3) | 지적(발생)은 남음. 날짜는 `created`로 대신 표시, "삭제된 레슨" 배지. 레슨 삭제 화면에서 발생 n건 함께 지우기를 **선택**으로 제공(FR-L-07) |
| 숙제 | `dailyGoals.sourceId`, 루틴, `practices.completed[]`, `week.homeworkTargets` | 지금처럼 "삭제된 숙제" 표시. 지적 쪽에는 숙제 참조가 없다(연결은 `assignments.pointId`에만) |
| 발생(지적) | `assignments.pointId`, `practices.pointIds` | 읽을 때 거름(숙제의 `pointId`는 고치지 않음) |
| 발성 감각·해결책 | `trial.target`, `week.discoveriesTop3` | 삭제 시 trial을 함께 지움(미리보기). `discoveriesTop3`는 읽을 때 거름 |

- 우선순위 / Phase / 선행: P0 / 1 (새 컬렉션 항목은 해당 Phase) / FR-X-01
- 완료 기준: 자동=각 삭제 뒤 화면 모델이 오류 없이 "삭제된 …"을 표시, 합계 불변.

### FR-X-11 저장 예산·글자 수 제한
- 설명: 새 기록이 예산(00 §6) 안에 있도록 막는다.
- 처리 규칙: 글자 수 제한(05 §6.3)을 입력 칸과 모델 둘 다에서 검사. 새 컬렉션 합계가 연 300KB(JSON 글자 기준 추정)를 넘거나, payload가 2MB를 넘거나, 한 컬렉션이 payload의 30%를 넘으면 `#/storage`에 표시하고 행 테이블 이전 PR 후보로 올린다(승인).
- 우선순위 / Phase / 선행: P0 / 1(예산 표시, 08 T1-07) · 2(글자 수 제한) / FR-X-01
- 완료 기준: 자동=예산 테스트(1년치 가짜 데이터 생성 → 크기 측정).

### FR-X-12 새 컬렉션 삭제 = 즉시 영구 삭제
- 설명: 일지·컨디션·발성 감각·자기평가·문제 기록의 삭제는 휴지통 없이 즉시 지운다(v1.2 D04).
- 처리 규칙: 행 제거 → `deleted`·`deletedAt` 묘비(`core.js stampedText`). 서버 이력의 사본 삭제는 D3 승인 후 서버 함수(09 M8). 승인 전에는 삭제 확인 창에 "서버 복구용 기록에는 최대 n일 남을 수 있어요"를 적는다.
- 우선순위 / Phase / 선행: P0 / 2 / FR-X-01, D3
- 완료 기준: 자동=삭제 후 두 기기 병합에서 되살아나지 않음 · 실기기(승인 후)=이력 행에서 본문이 사라짐을 읽기 전용 쿼리로 확인.

### FR-X-13 출처 배지와 비교 규칙
- 설명: 측정·내 평가·선생님·참고값을 섞지 않는다(P5).
- 처리 규칙: 녹음 지표는 `growth-dataset.js RULES.verdict`(곡 녹음, 연습실·트레이닝 제외)와 `VZ.analysisReliable`(목소리 ≥10초, voiceOverMrDb ≥3, v2 pitchConfidence ≥0.8)을 통과한 것만 쓴다. 두 값 비교는 `growth-metrics-model.js compareMetric` 규칙을 그대로 쓴다: 같은 곡, 같은 방법(`asRecorded`/`mrRemoved`/`aiSeparated`), 같은 분석 버전, 같은 날 쌍 제외, 템포 0.85–1.15, 키 이동 2반음 미만. 안정성·고음은 방법이 섞이면 `changed`(판정 없음). 정밀 측정은 기기 전용이므로 플래너 지표로 쓰지 않는다.
- 우선순위 / Phase / 선행: P0 / 4·7 / —
- 완료 기준: 자동=리포트 스냅샷 테스트에서 방법이 다른 쌍이 비교에 0개.

### FR-X-14 부족 문구·상관 문구
- 처리 규칙: 표본이 최소(§RP-10 표) 미만이면 값 대신 부족 문구. 상관은 "같이 나타났어요 / 함께 움직이지 않았어요"만. "때문에", "덕분에", "원인" 금지. 컨디션 조언은 의료 진단을 하지 않는다(FR-C-06).
- 우선순위 / Phase / 선행: P0 / 2 / —
- 완료 기준: 자동=문구 테스트(금지어 grep, 표본 경계값).

### FR-X-15 내보내기·계정 분리
- 처리 규칙: 기록 JSON 내보내기(`data-export.js:107 recordsJson`)는 payload 전체라 새 컬렉션이 자동 포함된다. 내보내기 화면에 "일지·컨디션 글이 파일에 그대로 들어가요"를 적는다(asis/01 R-10). 계정 전환 시 새 컬렉션도 계정 범위 저장소에만 있다.
- 우선순위 / Phase / 선행: P0 / 2 / FR-X-01
- 완료 기준: 자동=내보내기 JSON에 5개 키 존재.

### FR-X-16 입력 중 초안
- 처리 규칙: 긴 글(일지 메모, 회고, 해결책)은 입력 중 `field-draft-local.js`(`vzip_field_draft_v1:<owner>:<entity>:<field>`, ≤64KB)에 두고, 저장 버튼에서만 `VZ.change`를 부른다. 키 입력마다 동기화하지 않는다(asis/01 "플래너 쓰기 규칙").
- 우선순위 / Phase / 선행: P0 / 2 / —
- 완료 기준: 자동=입력 100자 동안 `VZ.change` 호출 0회.

### FR-X-17 동기화·병합 규칙
- 처리 규칙: 새 레코드는 모두 레코드 전체 LWW(`updatedAt`). 동시 편집 손실을 줄이려고 (a) 결정적 id로 하루·주·월 단위로 쪼개고, (b) 시도·자기평가·상태는 **추가만 하는 행**으로 둔다(05 §4). 편집 시트는 열 때의 레코드 사본과 저장 직전 레코드를 비교해 다르면 "다른 기기에서 바뀌었어요"를 보인다(`student-home-model.js planSnapshot` 방식 재사용).
- 우선순위 / Phase / 선행: P0 / 2 / FR-X-01
- 완료 기준: 자동=두 기기 동시 편집 시나리오에서 경고 표시, 시도 행은 둘 다 남음.

### FR-X-18 보컬 역량 레지스트리
- 설명: 역량 키는 코드 상수 하나(00 §2.1). 저장하지 않는다.
- 처리 규칙: `SKILLS = [{key:'breath-support', alias:['breath','sustain']}, {key:'passaggio', alias:['path']}, {key:'low-range', alias:['range']}, {key:'pitch-stability', alias:['pitch','sustain']}, {key:'vibrato', alias:['vibrato']}]` + 나머지 `levels-model` 영역(`high`, `rhythm`)은 그대로 이름만. 지적 태그 → 역량 기본 매핑: `pitch→pitch-stability`, `breath→breath-support`, `path→passaggio`(제안값, 사용자가 바꿈), `power`·`expression`은 매핑 없음.
- 우선순위 / Phase / 선행: P0 / 3 (지적 묶기 FR-I-01에 필요) / —
- 완료 기준: 자동=새 역량 한 줄 추가 시 다른 코드 변경 없이 화면 목록에 나타남.

---

## 2. FR-H 오늘 탭 (홈)

### FR-H-01 이번 주 목표 진행
- 설명: 홈 첫 카드에 이번 주 목표를 "3회 중 2회"처럼 보인다.
- 입력: `week:<월요일>` 행(05 §3.4), live(practices), live(dailyGoals), live(assignments).
- 처리 규칙: 항목별 진행 = 실적 / 목표.
  - 시간: T(주) / `targetMinutes`.
  - 횟수: N(주) / `targetCount`.
  - 숙제: 숙제 i마다 sessions_i(주) / `homeworkTargets[i].times`. sessions_i = 주 안의 날짜를 가진 `homeworkRows(db, i)` 수(`practice-time-model.js homeworkProgress`의 세션 정의).
  - 집중 문제(`issueTargets`): 그 문제의 해결책을 대상으로 한 이번 주 시도 수 / 목표 수.
  목표가 없는 항목은 숨긴다. 목표가 하나도 없으면 "이번 주 목표 정하기" 버튼.
- 출력: 최대 3줄 + "더 보기" → 기록 탭 주간 보기.
- 우선순위 / Phase / 선행: P0 / 3 / FR-HW-01, FR-W-02
- 데이터: 읽기만.
- 완료 기준: 자동=*On My Own* 숙제 "롱톤 주 3회", 연습 2회 → "3회 중 2회" · 실기기=홈 첫 화면 표시.

### FR-H-02 빠른 실행: 연습 녹음 / 일지 작성 / 오늘의 컨디션
- 설명: 홈에서 한 번 탭으로 세 가지를 시작한다.
- 처리 규칙: 연습 녹음 = 기존 `#/record`(홈 원형 버튼). 일지 작성 = 오늘의 하루 일지(FR-J-01). 오늘의 컨디션 = 얼굴 5개(FR-C-01) — 탭 한 번이 곧 저장.
- 우선순위 / Phase / 선행: P0 / 2 / FR-J-01, FR-C-01
- 완료 기준: 자동=얼굴 탭 → `condition:<오늘>:day` 1행 · 실기기=한 손 탭 확인.

### FR-H-03 다음 레슨까지
- 설명: 다음 레슨 D-n, 남은 숙제, 집중 곡, 레슨 질문 후보 수를 보인다.
- 입력: `VZ.nextLesson()`, live(assignments) `status:'active'`, `week.focusSongIds`, `song-pick-model` 사유, FR-I-10 결과.
- 처리 규칙: 남은 숙제 = active이고 `dueDate`가 없거나 ≥ 오늘. 숙제마다 이번 주 진행(FR-H-01). 집중 곡 = `week.focusSongIds` 없으면 `song-pick-model.pick`의 "레슨 D-14" 사유 곡.
- 우선순위 / Phase / 선행: P0 / 3 / FR-I-10
- 완료 기준: 자동=레슨 없음·숙제 없음 빈 상태 문구.

### FR-H-04 오늘의 휴식·강도 안내
- 설명: 컨디션이 나쁠 때 홈 상단에 안내 한 줄(FR-C-06 규칙)을 보인다.
- 우선순위 / Phase / 선행: P1 / 2 / FR-C-06

### FR-H-05 미해결 지적·집중 연습 목표 카드
- 처리 규칙: 오늘 탭에 이번 주 `issueTargets`로 고른 문제를 먼저, 그다음 사용자가 고른 상태가 `stable`이 아닌 문제를 FR-I-09 순서로, 합쳐 최대 3개. 행: 제목·상태·누적 횟수·최근 시도 결과. 탭하면 `#/issue/<id>`. 읽기만.
- 우선순위 / Phase / 선행: P0 / 3 / FR-I-14

---

## 3. FR-J 하루 일지

### FR-J-01 하루 화면 (기록을 모아 보기)
- 설명: 날짜 하나의 모든 기록을 한 화면에 모은다. **세션 목록은 저장하지 않는다**(00 §2).
- 입력: 날짜 d. live(practices d), 그날 녹음(`M.cached()`를 `M.dateOf`로 거름 — 파형·디코드 없음), live(dailyGoals d), 그날 레슨(`lessons.date=d`)과 그 발생(지적), `conditions` d, `journals` d, 그날 만든 `discoveries`·`trial`.
- 처리 규칙:
  1. 연습 항목 = 연습 행 하나. 표시: 곡/트레이닝·분·만족도·메모 앞 40자·녹음 칩(제목·길이만).
  2. 어떤 행에도 연결되지 않은 그날 녹음은 "따로 남긴 녹음"으로.
  3. 하루 합계 T(d), N(d). 겹침 칩(FR-X-08), 가져온 행 묶음(FR-X-09).
- 출력: 기록 › 일 화면 `#/plan/day/<d>`(02 §2.2, 기록 달력의 날짜 카드 "이 날 보기"에서 진입). 기존 `#/calendar?date=d` 하루 카드는 그대로 두고 링크만 더한다. 일지 쓰기는 `#/journal/<d>`.
- 우선순위 / Phase / 선행: P0 / 2 / FR-X-06
- 데이터: 읽기만.
- 완료 기준: 자동=녹음 0개, 연습 3개(곡 2·트레이닝 1) 날의 모델 출력 · 실기기=녹음 100개 이상 계정에서 열기 1초 이내(측정만, 목표치는 소유자 확인).

### FR-J-02 하루 일지 기록 (혼자 서는 기록)
- 설명: 녹음·시간 없이도 하루 기록을 저장한다(P2).
- 입력: 하루 만족도 1–5(선택), 메모(≤2,000자), 다음 연습 목표(≤200자), 링크(≤5개 URL), 체크리스트(하루용, ≤20개).
- 처리 규칙: id `journal:<d>` 하나. 있으면 고치고 없으면 만든다. 모든 칸이 비면 저장 버튼 비활성. 빈 칸으로 고쳐 모두 비면 "일지 지우기" 확인으로 간다.
- 출력: `journals` 1행.
- 우선순위 / Phase / 선행: P0 / 2 / FR-X-01, FR-X-02
- 데이터: `journals`(05 §3.7).
- 완료 기준: 자동=녹음 0·연습 0 상태 저장 E2E(P2) · 실기기=오프라인 저장 후 다른 기기에서 보임.

### FR-J-03 하루 여러 세션·여러 곡
- 설명: 하루에 연습 행이 여러 개, 곡이 여러 개여도 모두 보인다. 새 세션 추가는 기존 연습 시트(`VZ.practiceSheet`)를 날짜를 채워 연다.
- 처리 규칙: 시트에 새 필드 입력(FR-J-04)을 더한다. 일지에서 연 경우만 "시간 모름"을 허용: `manualMinutes:0`, `practiceTimeSource:'manual'`. A=0이라 합계·횟수에 들어가지 않는다.
- 우선순위 / Phase / 선행: P0 / 2 / —
- 데이터: `practices`.
- 완료 기준: 자동=시간 모름 행 추가 후 T 불변, N 불변.

### FR-J-04 연습 항목 상세: 구간·체크리스트·지적
- 입력: `segment {measures?:{from,to}, lyricLines?:[n…], seconds?:{start,end}}`, `checklist [{id,text≤80,done}] ≤10`, `pointIds[]`(이 연습에서 다룬 지적 발생 id).
- 처리 규칙: 곡이 있을 때만 마디·가사 줄 선택. 지적 목록은 그 곡의 활성 발생 + 문제 제목(FR-I-05). 녹음 구간 `seconds`는 `mediaIds`가 있을 때만.
- 우선순위 / Phase / 선행: P1 / 2(segment, checklist) · 3(pointIds) / FR-L-02
- 데이터: `practices` 선택 필드(05 §3.2).

### FR-J-05 녹음·파일·링크
- 처리 규칙: 녹음은 연습 행 `mediaIds` 또는 발성 감각의 `mediaId`로만 연결(P3). 일지 레코드는 녹음 id를 갖지 않는다. 링크는 `journals.links[]`. 사진·PDF 업로드는 1.0 범위 밖(R2 사용량 상한 없음 — asis/01 F-20); 악보는 발성 감각의 악보 참조로.
- 우선순위 / Phase / 선행: P1 / 2 / —

### FR-J-06 그날 레슨 피드백 보기
- 처리 규칙: 그날 레슨이 있으면 `feedback`·`songFeedback` 앞부분과 그 레슨의 발생(지적) 목록을 읽기 전용으로. 고치기는 레슨 화면으로 이동.
- 우선순위 / Phase / 선행: P1 / 2 / —

### FR-J-07 다음 목표 → 내일 목표
- 처리 규칙: `journals.nextGoal`을 "내일 목표로 담기"(탭)하면 `dailyGoals`에 `{date:d+1, source:'personal', sourceId:'journal:<d>'}` 1행. 자동으로 만들지 않는다.
- 우선순위 / Phase / 선행: P1 / 2 / —
- 완료 기준: 자동=두 번 탭해도 같은 날 같은 sourceId 목표는 1개.

### FR-J-08 만족도 두 층
- 처리 규칙: 하루 만족도(`journals.satisfaction`)와 연습 만족도(`practices.rating`), 녹음 만족도(`media.rating`)는 서로 복사하지 않는다. 일지에는 셋을 따로 보인다. 리포트 추이는 출처별 선(FR-RP-10).
- 우선순위 / Phase / 선행: P0 / 2 / —

### FR-J-09 하루 체크리스트
- 처리 규칙: 오늘의 목표(`dailyGoals`)가 하루 체크리스트의 기본이다. 일지의 `checklist`는 목표로 만들 필요 없는 작은 항목용. 숙제 체크는 숙제 목표로만(중복 금지 P1).
- 우선순위 / Phase / 선행: P1 / 2 / —

### FR-J-10 일지 삭제
- 처리 규칙: FR-X-12. 연습 행·녹음·컨디션은 지우지 않는다(확인 창에 적음).
- 우선순위 / Phase / 선행: P0 / 2 / FR-X-12

### FR-J-11 타이머 멈춘 뒤 곡·분류만 고르기
- 처리 규칙: 자유 타이머를 멈추면 곡·분류 고르기 시트를 연다(오늘 목표·숙제 곡을 미리 선택). 저장은 타이머가 만든 연습 행을 **고친다**(새 행 아님, 시간은 타이머 값 그대로). 같은 날 곡 녹음이 있으면 겹침 제안(FR-X-08)을 함께 보인다.
- 우선순위 / Phase / 선행: P1 / 2 / FR-X-08
- 완료 기준: 자동=타이머 20분 → 시트 저장 후 연습 행 1개, T 불변.

---

## 4. FR-C 컨디션

### FR-C-01 빠른 입력: 얼굴 5개
- 입력: 목 상태 1–5(1 많이 지침 … 5 아주 좋음 — `voice-check.js:97 RATINGS`와 같은 단어).
- 처리 규칙: id `condition:<d>:day`. 탭 = 저장. 다시 탭하면 값만 바꾼다. 녹음 필요 없음.
- 우선순위 / Phase / 선행: P0 / 2 / FR-X-01
- 데이터: `conditions.throat`.
- 완료 기준: 자동=녹음 없이 저장 · 실기기=홈에서 1탭.

### FR-C-02 자세히 입력
- 입력(모두 선택): 수면 시간(0–24, 0.5 단위), 수면 질 1–5, 식사(`none|light|normal|heavy`) + 연습 전 몇 시간, 물(잔 수 0–20), 스트레스 1–5, 피로 1–5, 목 건조 1–5, 목소리 피로 1–5, 긴장(목·턱·혀·어깨 각각 0–3), 어제 목 사용(`low|normal|high`), 어제 운동(분), 습도(%, 선택, 직접 입력), 워밍업(분), 최근 연습/휴식(자동 표시: 최근 3일 T, 쉰 날 수 — 저장 안 함), 키 맞음(`low|ok|high`, 연습 후만), 메모 ≤300자.
- 처리 규칙: 빠른 입력과 같은 레코드에 필드를 더한다. 비운 칸은 저장하지 않는다(키 없음). "최근 연습/휴식"은 계산값이라 저장하지 않는다(P1).
- 우선순위 / Phase / 선행: P0 / 2 / FR-C-01
- 완료 기준: 자동=필드 범위 검사, 빈 칸 키 없음.

### FR-C-03 연습 전·후
- 처리 규칙: id `condition:<d>:pre`, `condition:<d>:post`. 하루에 각 1개. 연습 전 입력은 세트 시작·녹음 시작 전에 **선택**으로 묻는다(끌 수 있음, 기기 설정). 연습 후는 키 맞음·목소리 피로·메모만.
- 우선순위 / Phase / 선행: P0 / 2 / FR-C-01

### FR-C-04 보이스 체크 값과 연결 (D5)
- 처리 규칙: 그날 `condition:<d>:day`가 없고 보이스 체크 `practices[].voiceCheck.selfRating`이 있으면 하루 목 상태를 **읽을 때** 그 값으로 보이고 배지 "보이스 체크"를 단다. 저장은 하지 않는다. 사용자가 컨디션을 고치면 그때 `conditions`에 쓴다. 보이스 체크 평가 화면은 바꾸지 않는다. 같은 날 둘 다 있으면 컨디션 레코드가 우선이고 보이스 체크 값은 "보이스 체크 n점"으로 옆에 보인다.
- 우선순위 / Phase / 선행: P0 / 2 / D5
- 완료 기준: 자동=보이스 체크만 있는 날 → 목 상태 표시, `conditions` 0행.

### FR-C-05 나쁜 날 체크리스트
- 처리 규칙: 목 상태 ≤2 또는 목 건조·목소리 피로 ≥4이면 체크리스트를 보인다: 물 마시기, 가습, 허밍·립트릴만 5분, 고음·큰 소리 줄이기, 오늘은 짧게(15분). 체크 결과는 그날 일지 `checklist`에 `tag:'condition'`으로 저장(탭할 때만, 05 §3.7). 컨디션 레코드에는 체크 칸을 따로 두지 않는다.
- 우선순위 / Phase / 선행: P0 / 2 / FR-J-02

### FR-C-06 휴식·강도 안내 (진단 아님)
- 처리 규칙: 안내 단계 3개. 규칙은 기존 `voice-check-model.js flags`(최근 2회 연속 ≤2 = 휴식 권고)와 `daily-set-model.js:172 restToday`를 재사용하고 컨디션 값을 더한다.
  - `rest`: 목 상태 ≤2가 2일 연속, 또는 목소리 피로 5 → "오늘은 쉬거나 가볍게만 해요."
  - `light`: 목 상태 ≤2, 또는 수면 <5시간, 또는 목소리 피로 ≥4 → "강도를 낮춰요."
  - `normal`: 그 밖.
  - 3일 이상 `rest`면 "불편이 계속되면 전문가와 상의해 보세요." 한 줄만. 병명·원인·치료 문구 금지.
  - 안내 단계는 계산값이라 저장하지 않는다. `rest`인 날은 오늘의 연습 세트에 `restToday`와 같은 쉬기 모드를 **제안**한다(자동 적용 없음).
- 우선순위 / Phase / 선행: P0 / 2 / FR-C-02
- 완료 기준: 자동=경계값 표, 금지어 테스트.

### FR-C-07 옛 노래 연습실 컨디션 읽기
- 처리 규칙: `practices[].practiceRoom.draft.comfort`, `symptoms[]`, `mood`는 그날 컨디션 화면에 "노래 연습실 기록(읽기 전용)"으로 보인다. 옮겨 쓰지 않는다.
- 우선순위 / Phase / 선행: P2 / 2 / —

### FR-C-08 컨디션 삭제
- 처리 규칙: FR-X-12. 하루 단위 3개(pre/post/day)를 따로 지울 수 있다.
- 우선순위 / Phase / 선행: P0 / 2 / FR-X-12

---

## 5. FR-L 레슨·레슨 지적(발생)

> 00 §2.2: `score-point` 한 행 = **그 레슨에서 들은 지적 1건(발생)**. 해결책·상태·시도는 발생이 아니라 문제(`issues`)에 붙는다. 이전 안(발생 안의 `solution`·`selfStatus`·`attempts`)은 쓰지 않는다.

### FR-L-01 레슨 후 지적 정리 화면
- 설명: 레슨 하나의 지적을 순서대로 빠르게 적는다(소유자 정리법 ①).
- 입력: 레슨 id, 지적 문장(≤80자, 기존 `TEXT_MAX`), 곡(선택), 마디(선택), 태그(선택), 심각도 1–5(선택, "내 평가"), 순서(드래그).
- 처리 규칙: 행마다 `scoreAnnotations` `{kind:'score-point', id:'point:<uuid>', lessonId, rank, severity?, songId?, measures?}`. 피드백 원문(`lessons.feedback`)은 위에 참고로 보이고 저장 내용을 바꾸지 않는다. 저장 직후 문제 묶기 추천(FR-I-01).
- 우선순위 / Phase / 선행: P0 / 3 / FR-L-02
- 데이터: `scoreAnnotations`(05 §3.5).
- 완료 기준: 자동=곡·마디 없는 일반 지적("턱에 힘 빼기") 저장 · 실기기=레슨 직후 5건 입력 시간 측정.

### FR-L-02 지적 발생의 곡·마디 선택화
- 처리 규칙: `score-points-model.js isPoint`의 `songId`·`measures` 필수 조건을 완화한 새 판별 `isOccurrence`를 둔다. 곡·마디가 있는 발생은 지금처럼 악보 체크(`score-point-run`)에 쓰이고, 없는 발생은 체크 목록에 나오지 않는다. 옛 앱은 곡·마디 없는 발생을 `isPoint=false`로 **보이지 않을 뿐** 지우거나 고치지 않는다(`edit()`는 모르는 필드를 보존 — `score-points-model.js:73`).
- 우선순위 / Phase / 선행: P0 / 3 / —
- 완료 기준: 자동=옛 `points()`가 새 발생을 무시, 옛 `edit()`가 `issueId`·`rank`를 보존.

### FR-L-03 지적 → 숙제
- 처리 규칙: 발생에서 "숙제로"를 누르면 숙제 시트를 제목·곡·레슨·기간(오늘 ~ 다음 레슨, 없으면 7일 뒤)을 채워 연다. 저장 시 숙제를 만들면서 `assignments.pointId = 발생 id`를 **숙제 쪽에만** 쓴다(00 §2). 기존 지적 레코드는 고치지 않는다. 지적 쪽의 "이 지적으로 만든 숙제"는 읽을 때 `assignments`에서 `pointId`로 역참조한다. 주 횟수를 고르면 FR-HW-01.
- 우선순위 / Phase / 선행: P0 / 3 / FR-L-01
- 완료 기준: 자동=숙제 저장 전후 발생 레코드가 깊은 비교로 같음, 역참조로 숙제 1개를 찾음.

### FR-L-04 다음 레슨 준비 메모 초안
- 처리 규칙: FR-I-10 결과를 `lessons.prepMemo` 초안으로 **채워 보이기만** 한다. 사용자가 고친 뒤 저장해야 `prepMemo`에 쓴다(기존 필드, 새 필드 없음). 기존 `prepMemo`가 있으면 덮어쓰지 않고 아래에 붙일지 묻는다.
- 우선순위 / Phase / 선행: P0 / 3 / FR-I-10
- 완료 기준: 자동=초안 열기만으로는 쓰기 0회.

### FR-L-05 레슨 일정 종류
- 처리 규칙: 레슨은 `lessons` 그대로. 리허설·오디션·공연·기타 일정은 `performances.kind`(FR-M-01).
- 우선순위 / Phase / 선행: P1 / 4 / —

### FR-L-06 레슨 기록 불변
- 처리 규칙: 기존 `lessons`와 기존 `score-point` 행의 기존 필드는 플래너가 바꾸지 않는다. 플래너가 발생에 쓰는 것은 선택 필드(`rank`, `severity`, `issueId`)뿐이고 사용자 동작일 때만. 숙제 연결은 숙제 쪽 `pointId`에만 있다(FR-L-03).
- 우선순위 / Phase / 선행: P0 / 3 / —
- 완료 기준: 자동=플래너 모델 전체 실행 전후 기존 필드 해시 동일.

### FR-L-07 레슨 삭제와 발생
- 처리 규칙: 기존 영구 레슨 삭제(`lesson-deletion-model.js plan/execute`, `vzip_delete_lesson`)는 그대로. 삭제 계획 화면에 "이 레슨의 지적 n건"을 보이고 함께 지울지 **선택**(기본: 남김 — 지금 동작과 같음). 남긴 발생은 FR-X-10 규칙(문제 이력 보존, "삭제된 레슨" 표시). 기본값은 소유자 결정 D8(권장: 남김). 서버 이력 비식별화(`vzip_delete_lesson`)는 `payload->'lessons'`만 다루므로 함께 지운 발생의 이력 정리는 D3·D9와 같은 승인 항목.
- 우선순위 / Phase / 선행: P0 / 3 / FR-X-10

---

## 6. FR-I 레슨 지적 누적 추적 (문제·해결책·상태)

구조: 발생(`score-point`) → 문제(`issues` kind `issue`) → 해결책(kind `solution`) → 시도(`discoveries` kind `trial`, target=해결책). 상태 이력(kind `status`, 추가 전용). 00 §2.2.

### FR-I-01 비슷한 문제 묶기 추천
- 입력: 새 발생 1건(또는 묶이지 않은 옛 발생 목록), live 문제 목록(`mergedInto` 없는 것).
- 처리 규칙:
  1. 정규화: NFKC → 소문자 → 공백·문장부호 제거 → 한글은 글자 2-gram 집합.
  2. 점수 = Dice(2-gram) + 0.2(같은 역량 키: 발생 태그 → FR-X-18 매핑) + 0.1(같은 곡이 문제 `songIds`에 있음). 점수 ≥ 0.6인 문제 최대 3개를 추천. 정규화 문장이 같으면 1.0.
  3. 추천은 **저장하지 않는다**. "새 문제로" 선택지도 항상 보인다.
  4. AI 추천은 선택(Phase 8, 보내기 전 확인).
- 출력: 추천 시트.
- 우선순위 / Phase / 선행: P0 / 3 / FR-X-18
- 완료 기준: 자동=가짜 지적 "롱톤 끝에서 음이 처짐" vs "롱톤 끝 음 처짐" → 추천 1순위.

### FR-I-02 묶기 확정
- 처리 규칙: 사용자가 고르면 `발생.issueId = 문제 id`. "새 문제로"면 `issues`에 `{kind:'issue', id:'issue:<uuid>', title:<발생 문장>, skillKeys, songIds}` + 상태 행 `open` 1개를 같은 `VZ.change`로.
- 우선순위 / Phase / 선행: P0 / 3 / FR-I-01
- 완료 기준: 자동=확정 전 쓰기 0회.

### FR-I-03 문제 합치기
- 처리 규칙: A를 B에 합치면 `A.mergedInto = B.id`만 쓴다. 발생의 `issueId`는 바꾸지 않는다. 읽을 때 `resolve(id)`: `mergedInto`를 따라가 끝 문제(최대 10단계, 고리면 멈추고 원래 id). 해결책·상태·시도는 B 아래에 "합친 문제 A에서" 묶음으로 보인다. 되돌리기 = `mergedInto` 지우기. 고리를 만드는 합치기는 거부.
- 우선순위 / Phase / 선행: P0 / 3 / FR-I-02
- 완료 기준: 자동=합치기·되돌리기 후 통계 원래대로.

### FR-I-04 문제 나누기
- 처리 규칙: 문제 B의 발생 일부를 골라 새 문제 C로 옮긴다: 고른 발생의 `issueId = C`. 해결책은 옮기지 않는다(필요하면 사용자가 복사 → 새 `sol:` 행). 상태는 C에 `open` 1행.
- 우선순위 / Phase / 선행: P0 / 3 / FR-I-02

### FR-I-05 계산 통계 (저장 안 함)
- 입력: 문제 X, X로 resolve되는 live 발생들 E, 레슨 목록.
- 처리 규칙:
  - 발생 날짜 date(e) = 레슨 `date`, 레슨이 없으면 `created`의 기기 날짜.
  - 최초 지적일 = min date(e), 최근 지적일 = max date(e), 누적 횟수 = |E|.
  - 레슨별 빈도 = 레슨마다 그 레슨의 E 수(같은 레슨에서 여러 번 = 여러 건).
  - 심각도 추이 = 레슨별 severity 평균(값 있는 것만), 배지 "내 평가". 점 2개 미만이면 선을 그리지 않는다.
- 출력: 문제 상세의 숫자·그래프.
- 우선순위 / Phase / 선행: P0 / 3 / FR-I-02
- 완료 기준: 자동=레슨 3번에 걸친 가짜 발생 4건으로 값 검증.

### FR-I-06 해결책 여러 개
- 입력: 문제 id, 출처 `teacher|self`, 레슨 id(선택), 내용 ≤500자.
- 처리 규칙: `issues` `{kind:'solution', id:'sol:<uuid>', issueId, source, lessonId?, text}`. 문제당 개수 제한 없음(화면은 20개까지 펼침).
- 우선순위 / Phase / 선행: P0 / 3 / FR-I-02

### FR-I-07 상태 6단계와 규칙
- 상태: `open` 미해결 · `understanding` 이해 중 · `practicing` 연습 중 · `improving` 부분 개선 · `stable` 안정화 · `relapsed` 재발.
- 처리 규칙:
  1. 상태 변경 = 새 행 `{kind:'status', id:'ist:<issueId>:<at>', issueId, status, at, note?≤200}`. 고치지 않고 추가만.
  2. 현재 상태 = 그 문제(합친 문제 포함)의 상태 행 중 `at`이 가장 큰 것. 없으면 `open`.
  3. 상태는 **사용자가 고른다.** 앱이 제안하는 상태 변화는 하나뿐이다(00 §4.1):
     - 재발 제안: 현재 상태가 `stable` 또는 `improving`이고, 그 상태 행의 `at`보다 늦은 날짜의 새 발생이 이 문제에 묶이면 "재발일까요?"를 보인다. 사용자가 확인해야 `relapsed` 행을 쓴다. 닫으면 아무것도 쓰지 않는다.
     - 그 밖의 상태(이해 중·연습 중·부분 개선·안정화)는 제안하지 않는다. 숙제 연결·시도 기록·재현율로 상태를 추측하지 않는다.
  4. **지적이 없었다는 이유로 해결·안정화를 판단하거나 제안하지 않는다.** 대신 사실만 보인다: "최근 n번 레슨에서 언급 없음" — n = 이 문제의 마지막 발생 레슨 뒤에 있었던 레슨 수(`status≠cancelled`, `date ≤ 오늘`). 0이면 문구를 숨긴다. 이 값은 상태·목표 제안·정렬에 쓰지 않는다.
  5. 어떤 상태에서 어떤 상태로든 사용자가 바꿀 수 있다.
- 우선순위 / Phase / 선행: P0 / 3 / FR-I-02
- 완료 기준: 자동=두 기기에서 동시에 상태를 바꿔도 두 행 모두 남고 최신이 현재 상태 · `stable` 뒤 새 발생 → 재발 제안 1개, 확인 전 쓰기 0회 · 레슨 5번 동안 발생이 없어도 상태 제안 0개, "최근 5번 레슨에서 언급 없음"만 표시(문구 테스트).

### FR-I-08 해결책 효과·재현율
- 입력: 해결책 S, live `trial` 중 `target = S.id`.
- 처리 규칙: 시도 = `discoveries` `{kind:'trial', id:'trial:<targetId>:<시각36진수><난수4>', target, result: works|partial|not-yet|no, date, at, mediaId?, songId?, note?}`. id는 오프라인 두 기기에서도 겹치지 않고, 행은 추가만 한다(00 §2).
  - 효과(최근) = `date`·`at`이 가장 늦은 시도의 `result`.
  - 개별 시도(날짜·결과·곡·녹음·메모)는 시도가 1회여도 **항상 보인다**(00 §4.1).
  - 재현율 = works 수 / 시도 수 × 100. 시도 < 3이면 **비율만** "아직 부족해요 (2/3)"로 가린다. `partial`은 분모에 들어가고 분자에 들어가지 않는다. 옆에 "works n · partial n · not-yet n · no n"을 같이 보인다.
  - 발성 감각 재현율(FR-D-06)과 **같은 함수**를 쓴다.
- 우선순위 / Phase / 선행: P0 / 3 / FR-X-01(discoveries 등록)
- 완료 기준: 자동=시도 2회 → 시도 2줄은 보이고 비율 자리는 "아직 부족해요 (2/3)", 4회(works 3, no 1) → 75%.

### FR-I-09 주간·월간 집중 목표 제안
- 처리 규칙: 최근 4번 레슨 = `status≠cancelled`이고 `date ≤ 오늘`인 레슨 중 늦은 순 4개. 문제 X의 발생이 그 4번 안에 2건 이상이고 현재 상태가 `stable`이 아니면 후보. 정렬: 건수 내림차순 → 심각도 평균 내림차순 → 최근 지적일. 최대 3개. 사용자가 확인하면 `week:<월요일>.issueTargets`에 `{issueId, times}` 추가(월간은 `month:<YYYY-MM>.issueTargets`).
- 우선순위 / Phase / 선행: P0 / 3(주간) · 4(월간) / FR-I-05, FR-W-02
- 완료 기준: 자동=레슨 4번 중 2번 지적 + `improving` → 후보, `stable` → 제외.

### FR-I-10 다음 레슨 준비 자동 정리
- 처리 규칙(계산, 저장 안 함): 다음 레슨까지의 질문 후보 =
  1. 사용자가 고른 현재 상태가 `stable`이 아닌 문제(FR-I-09 순서). "최근 n번 레슨에서 언급 없음"은 사실로 옆에 적을 뿐 후보에서 빼는 근거로 쓰지 않는다;
  2. 문제마다 효과 있었던 해결책(재현율 내림차순, 시도 ≥3만 비율 표시);
  3. 결과 `not-yet`이 최근 시도인 해결책 → "아직 잘 안 돼요: <해결책>"을 질문 후보로;
  4. 지난 레슨 이후 숙제 진행(FR-HW-03).
  출력 문장은 FR-L-04로 `prepMemo` 초안이 된다.
- 우선순위 / Phase / 선행: P0 / 3 / FR-I-07, FR-I-08
- 완료 기준: 자동=롱톤 예시에서 질문 후보 순서 고정 테스트.

### FR-I-11 문제·해결책 삭제
- 처리 규칙: 문제 삭제 확인 창에 묶인 발생 n건(남김, `issueId` 지움), 해결책 m건(지움), 상태 행(지움), 그 해결책을 대상으로 한 시도 k건(지움)을 미리 보인다. 녹음은 지우지 않는다. 해결책 하나 삭제 = 그 시도도 함께(미리보기). 합쳐진 문제를 가리키던 문제(`mergedInto`)는 합치기를 풀어 원래 문제로 돌아간다. 서버 이력의 본문 정리 범위는 D9.
- 우선순위 / Phase / 선행: P0 / 3 / FR-X-12

### FR-I-12 문제와 측정 지표
- 처리 규칙: 문제 `skillKeys`로 역량 측정값(FR-S-03)을 찾아 "측정" 배지로 **따로** 보인다. 값을 문제에 복사하지 않는다(P3). 측정 조건이 다르면 비교하지 않는다(FR-X-13).
- 우선순위 / Phase / 선행: P1 / 7 / FR-S-03

### FR-I-13 AI 연습 추천은 효과 있는 해결책 먼저
- 처리 규칙: Phase 8 계획 제안(FR-W-09)이 문제를 다룰 때 재현율 ≥50%이고 시도 ≥3인 해결책을 먼저 쓰고, `no`가 최근 2회인 해결책은 빼고 보낸다. 보내기 전 확인(기존 AI 패턴).
- 우선순위 / Phase / 선행: P2 / 8 / FR-I-08

### FR-I-14 공통 문제 상세 화면 `#/issue/<id>`
- 설명: 문제 하나의 지적 이력·해결책·시도·상태·심각도 그래프를 보여 주는 **화면 하나**(00 §4). 네 탭이 함께 여는 공통 화면은 이것 하나다(다른 새 경로는 02 §2.2).
- 처리 규칙:
  1. 네 탭이 모두 이 화면을 연다: 오늘(미해결 지적·집중 목표 카드), 내 곡(곡 상세 "이 곡에서 지적받은 문제"), 기록(레슨 화면 — 지적 추적의 중심, 레슨별 지적·해결책·시도 이력), 성장(문제별 개선 추이·해결책별 재현율).
  2. 탭마다의 요약 카드는 같은 `issues`·`score-point`·`trial`을 **읽기만** 한다. 카드용 사본·캐시 레코드를 저장하지 않는다.
  3. 쓰기(해결책·시도·상태·묶기)는 이 화면과 레슨 화면에서만 한다. 두 화면은 같은 모델 함수를 부른다.
  4. '뒤로'는 들어온 탭으로 돌아간다(기존 `tabFrom`/`keep` 규칙). 탭 강조는 들어온 탭을 유지한다.
  5. 합쳐진 문제 id로 들어오면 끝 문제로 `location.replace`(FR-I-03 resolve).
- 우선순위 / Phase / 선행: P0 / 3 / FR-I-02
- 데이터: 읽기 + FR-I-06~08 쓰기.
- 완료 기준: 코드 · 자동=네 진입점에서 연 화면의 숫자가 같음, 카드 렌더 중 `VZ.change` 0회 · 실기기=각 탭에서 열고 뒤로가 원래 탭으로.

---

## 7. FR-HW 숙제

### FR-HW-01 숙제 → 주간 목표
- 처리 규칙: 숙제 시트에 "이번 주 n회"(1–14) 칸. 저장하면 `week:<그 주 월요일>.homeworkTargets`에 `{assignmentId, times}`. 숙제 자체(`assignments`)에는 횟수를 저장하지 않는다(주마다 다를 수 있음). 다음 주로 넘기기는 FR-W-08.
- 우선순위 / Phase / 선행: P0 / 3 / FR-L-03, FR-W-02
- 데이터: `practicePlans` `week:` 행.
- 완료 기준: 자동=*On My Own* 롱톤 "주 3회" 저장 → 홈 "3회 중 0회".

### FR-HW-02 숙제 → 하루 체크리스트
- 처리 규칙: 기존 경로를 그대로 쓴다: 오늘의 목표(`dailyGoals source:'homework', sourceId`), 숙제 매일 반복(`goal-routines.js create(source:'homework')`). 주간 계획에서 요일을 고르면 그 날짜에 숙제 목표를 만든다(탭할 때). 출처 값은 기존 코드 값 `source:'homework'`이다(00 §2, `goal-routines.js:69,95`). 새 값 `'assignment'`는 만들지 않는다.
- 우선순위 / Phase / 선행: P0 / 3 / FR-HW-01

### FR-HW-03 숙제 진행·완료율
- 처리 규칙:
  - 숙제 i의 주 진행 = sessions_i(주) / times_i (FR-H-01). sessions_i = 주 안 날짜의 `homeworkRows(db, i)` 수.
  - 주간 숙제 이행률 = Σ min(sessions_i, times_i) / Σ times_i × 100 (목표가 있는 숙제만). 대상 1개 이상이면 표시.
  - 기간 숙제 완료율 = 기간 안에서 끝난 숙제 수 / 기간 대상 숙제 수 × 100. 대상 = `created`(또는 `startDate`) ≤ 기간 끝이고 (`dueDate` 없음 또는 `dueDate` ≥ 기간 시작). 끝남 = `status:'done'`이고 `doneAt` ≤ 기간 끝. 대상 <2면 개수만 보이고 %는 숨김.
  - 반복 횟수(`assignmentReps`)는 시간에 곱하지 않는다(R9).
- 우선순위 / Phase / 선행: P0 / 3 / —
- 완료 기준: 자동=경계 날짜 테스트.

### FR-HW-04 숙제 완료
- 처리 규칙: 완료는 지금처럼 수동 체크(`status:'done'`, `doneAt`). 주간 목표를 채워도 자동 완료하지 않는다. "이번 주 목표를 채웠어요. 숙제를 끝낼까요?" 제안만.
- 우선순위 / Phase / 선행: P1 / 3 / —

### FR-HW-05 숙제 삭제 후 정리
- 처리 규칙: 기존 삭제 확인은 그대로. 남는 숙제 목표·루틴·`homeworkTargets`는 읽을 때 "삭제된 숙제"로 표시(FR-X-10). 지적(발생) 레코드에는 숙제 참조가 없으므로 고칠 것이 없다. 이번 주 이후 미완료 숙제 목표를 지울지 묻는 선택지를 추가(탭할 때만).
- 우선순위 / Phase / 선행: P0 / 3 / FR-X-10

### FR-HW-06 연습 저장 뒤 "숙제 했나요?" 1탭
- 처리 규칙: 녹음 저장·타이머 멈춤·연습 기록 시트 저장 뒤, 그 곡(또는 곡 없는 숙제)의 active 숙제가 있으면 "숙제 했나요?"를 1탭으로 묻는다. 예 = 그 연습 행 `completed[]`에 숙제 id(기존 숙제 질문 경로 재사용). 새 시간 행을 만들지 않는다.
- 우선순위 / Phase / 선행: P0 / 3 / FR-HW-01
- 완료 기준: 자동=1탭 후 `homeworkProgress` 세션 +1, T 불변.

---

## 8. FR-W 주간 플래너

### FR-W-01 주 일정
- 처리 규칙: 월–일 7칸. 레슨(`lessons`), 일정(`performances` 회차, `kind`별 색), 오늘의 목표 개수, 연습 T(d), 컨디션 얼굴.
- 우선순위 / Phase / 선행: P1 / 4 / FR-X-04

### FR-W-02 주간 목표 입력
- 입력: 발성 연습 목표 분(`exerciseTargetMinutes`), 곡 연습 목표 분(`songTargetMinutes`), 전체 목표 분(`targetMinutes`, 기존 필드), 목표 횟수(`targetCount`), 집중 곡(`focusSongIds` ≤5), 숙제 목표(`homeworkTargets`), 역량 목표(`skillTargets [{skillKey, text≤80}]`), 집중 문제(`issueTargets`).
- 처리 규칙: 모두 `week:<월요일>` 한 행(00 §2). 기존 `savePlan`의 `{...old, …}` 방식으로 다른 필드를 보존한다. `targetMinutes`가 비고 두 세부 목표만 있으면 표시용 합계는 둘의 합(저장 안 함).
- 우선순위 / Phase / 선행: P0 / 3(숙제·문제) · 4(나머지) / FR-X-01
- 완료 기준: 자동=기존 홈 주 링이 같은 행의 `targetMinutes`를 계속 읽음.

### FR-W-03 목표 대비 실적 (자동 합계)
- 처리 규칙:
  - 시간 달성률 = T(주) / targetMinutes × 100.
  - 곡 연습 = Σ A(p) (practiceMode≠training) / songTargetMinutes; 발성 연습 = Σ A(p) (training) / exerciseTargetMinutes.
  - 횟수 달성률 = N(주) / targetCount × 100.
  - 오늘의 목표 완료율 = 완료 / 전체 (live dailyGoals, `visibleGoals` 중복 제거, 연습실 `:next`는 날짜·제목별 1개 — `weekly-summary-model` 규칙).
  - 집중 곡별 시간 = Σ A(p, songId).
  - 숙제 이행률 FR-HW-03.
  - 100% 넘으면 숫자는 그대로(예 130%), 막대는 100%에서 멈춤.
  - 공식은 FR-RP-10 표와 같다. 오늘 탭(FR-H-01)과 숙제(FR-HW-03)는 Phase 3에서 같은 공식을 먼저 쓴다.
- 우선순위 / Phase / 선행: P1 / 4 / FR-X-06
- 완료 기준: 자동=주간 요약(`weekly-summary-model.build`)의 같은 값과 일치.

### FR-W-04 레슨·리허설 주변 부하 조정 제안
- 처리 규칙: 레슨·리허설·공연·오디션 날짜 e에 대해 e 전날과 당일의 하루 목표를 주 평균의 50%로 줄이자고 **제안**(공연·오디션 전 2일은 "목 아끼기"). 컨디션 `rest`가 있는 날도 같은 제안. 적용은 탭(그날 `day:<d>` 목표 분을 씀 — 기존 형식).
- 우선순위 / Phase / 선행: P1 / 4 / FR-M-01
- 완료 기준: 자동=레슨 수요일 → 화·수 제안.

### FR-W-05 질·만족도
- 처리 규칙: 주 연습 만족도 평균 = `practices.rating`(1–5, 0 제외) 평균(n≥3), 하루 만족도 평균 = `journals.satisfaction` 평균(n≥3). 따로 보인다. 녹음 만족도는 곡별 리포트에만.
- 우선순위 / Phase / 선행: P1 / 4 / FR-J-02

### FR-W-06 이번 주 발견 TOP 3
- 처리 규칙: 그 주에 만든 발성 감각과 `works` 시도가 있었던 해결책을 후보로 보이고 사용자가 최대 3개를 고른다 → `discoveriesTop3`(id 배열: `discovery:` 또는 `sol:`).
- 우선순위 / Phase / 선행: P1 / 5 / FR-D-01

### FR-W-07 주간 회고·다음 주 목표
- 입력: 회고 `reflection` ≤1,000자(잘된 점/어려운 점/다음에 할 것 칸 3개로 나눠 입력, 저장은 `{good, hard, next}`), 다음 주 목표 `nextWeek` ≤300자.
- 처리 규칙: 회고 화면 위에 자동 요약(주간 요약 모델 + 컨디션 평균 + 문제 상태 변화)을 보이고, 글은 사용자가 쓴다.
- 우선순위 / Phase / 선행: P1 / 4 / FR-W-03

### FR-W-08 다음 주로 넘기기
- 처리 규칙: "다음 주 계획 만들기" 탭 → 다음 주 `week:` 행에 집중 곡·숙제 목표(아직 active인 숙제만)·집중 문제(안정화 아님만)·목표 분을 복사(미리보기 후). 자동 생성 없음.
- 우선순위 / Phase / 선행: P1 / 4 / FR-W-02

### FR-W-09 AI 주간 계획 제안
- 처리 규칙: 입력 = 지난 4주 T·N, 숙제·문제·컨디션 요약(글 본문은 보내지 않음, 보내기 전 확인). 출력 = `week:` 초안(저장 안 함) → 사용자가 고르면 FR-W-02로 저장. FR-I-13 규칙 포함.
- 우선순위 / Phase / 선행: P2 / 8 / FR-W-02

---

## 9. FR-M 월간 플래너

### FR-M-01 월 캘린더와 일정 종류
- 처리 규칙: 월 격자. 레슨, `performances` 회차를 `kind`(`performance|audition|rehearsal|event`, 없으면 `performance`)별 색과 글자로. 새 일정 = `performances` 1행(`ownerId` 필수 — `repertoire-model.js forOwner`). 연습 T(d) 점, 목표 달성 표시.
- 우선순위 / Phase / 선행: P1 / 4 / —
- 데이터: `performances.kind`(선택 필드). 홈 `upcomingCards`의 `st.kind` 분기가 이때 살아난다(asis/03 §2.4).
- 완료 기준: 자동=`kind` 없는 옛 공연이 '무대'로 보임.

### FR-M-02 월 목표
- 입력: 핵심 목표 `keyGoal` ≤200자, 집중 레퍼토리 `focusSongIds` ≤8, 목표 분 `targetMinutes`, 목표 횟수 `targetCount`, 집중 문제 `issueTargets`, 습관 목록 `habits [{id, title≤40, routineId?}] ≤6`.
- 처리 규칙: `practicePlans` `{id:'month:<YYYY-MM>', period:'month', date:'<YYYY-MM>-01', …}`.
- 우선순위 / Phase / 선행: P1 / 4 / FR-X-01

### FR-M-03 습관 추적
- 처리 규칙: 습관이 루틴(`routineId`)이면 루틴의 날짜별 완료(`goal-routines.js progress`)를 격자로. 루틴이 아니면 "연습한 날" 또는 "컨디션 기록한 날" 같은 계산 습관만 허용(직접 체크용 새 저장 없음 — P1). 
- 우선순위 / Phase / 선행: P1 / 4 / FR-M-02

### FR-M-04 월 목표 대비 실적
- 처리 규칙: FR-W-03과 같은 공식, 기간=월. 주별 막대(월요일 기준 주 — 달 경계에 걸친 주는 그 달 날짜만).
- 우선순위 / Phase / 선행: P1 / 4 / FR-X-06

### FR-M-05 월간 리포트 연결
- 처리 규칙: 기존 월별 리포트(`monthly-growth.js`, `#/growth-report/month/<YYYY-MM>`)로 링크. 플래너 월 화면에는 목표 대비 줄만 더한다.
- 우선순위 / Phase / 선행: P1 / 4 / —

### FR-M-06 월말 회고·다음 달 계획
- 입력: 회고 `reflection {good, hard, next}` 합계 ≤2,000자, 다음 달 메모 `nextMonth` ≤300자.
- 처리 규칙: "다음 달 계획 만들기" = 다음 `month:` 행에 집중 곡·문제·습관 복사(미리보기, 탭).
- 우선순위 / Phase / 선행: P1 / 4 / FR-M-02

### FR-M-07 집중 연습 계획(`monthly-vocal`) 보이기
- 처리 규칙: `startDate`가 그 달인 `monthly-vocal` 계획을 월 화면 아래 "곡 구간 계획"으로 보인다(읽기, 기존 화면 링크). 통합(루틴으로 합치기)은 08 T4-09에서 별도 작업.
- 우선순위 / Phase / 선행: P1 / 4 / —

---

## 10. FR-Y 연간 목표·보컬 정체성

### FR-Y-01 보컬 정체성
- 입력: 왜 노래하나 `why` ≤500, 닮고 싶은 가수 `idealSingers [{name≤40, why≤200}] ≤5`, 강점 `strengths [≤80] ≤8`, 약점 `weaknesses [≤80] ≤8`, 성공의 뜻 `success` ≤500, 꿈의 배역 `dreamRoles [{show≤60, role≤60, songIds[]}] ≤5`.
- 처리 규칙: `practicePlans` `{id:'identity', kind:'identity'}` 한 행. 바꾸면 그 행을 고친다(드문 편집이라 LWW 위험이 낮다).
- 우선순위 / Phase / 선행: P1 / 6 / FR-X-01

### FR-Y-02 연간 목표
- 입력: 연도 Y. 목표 목록 `goals [{id, title≤100, skillKeys[], songIds[], eventIds[], measure?{kind:'minutes'|'count'|'skill', target}}] ≤10`, 목표 오디션·공연 `eventIds`(performances id), 연 목표 분 `targetMinutes`.
- 처리 규칙: `{id:'year:<YYYY>', kind:'year-goal'}`. 필요한 역량 = 목표의 `skillKeys`. 연결 레퍼토리 = `songIds`.
- 우선순위 / Phase / 선행: P1 / 6 / FR-Y-01

### FR-Y-03 연간 진행 (계산)
- 처리 규칙: T(연)/targetMinutes, 목표별: `minutes`/`count`는 연간 합계, `skill`은 FR-S-06의 처음 vs 최근(같은 조건만). 연결 곡의 레퍼토리 상태 분포. 목표 일정 D-n.
- 우선순위 / Phase / 선행: P1 / 6 / FR-S-06

### FR-Y-04 연말 회고
- 입력: `reflection {good, hard, next}` ≤2,000자.
- 우선순위 / Phase / 선행: P2 / 6 / FR-Y-02

---

## 11. FR-D 발성 감각 (발견·재현)

### FR-D-01 발성 감각 만들기
- 입력: 녹음 구간(`mediaId`, `start`, `end` 초 — 선택), 곡(선택), 날짜, 제목 ≤60자.
- 처리 규칙: `discoveries` `{kind:'discovery', id:'discovery:<uuid>'}`. 녹음 화면(`#/take/<id>`)의 "잘된 구간 남기기", 하루 일지, 내 곡 탭 곡 상세에서 시작. 녹음 없이 글만도 된다(P2). 구간 재생은 기존 구간 재생 코드(`listen-verdict.js`, `segment-ab-ui.js`) 재사용. 파형은 그리지 않는다.
- 우선순위 / Phase / 선행: P1 / 5 / FR-X-01
- 완료 기준: 자동=녹음 없는 발견 저장 · 실기기=녹음 구간 재생.

### FR-D-02 감각 기록
- 입력: 호흡·공명·목/턱/혀·자세·모음·이미지 감각(각 ≤200자), 그때 컨디션(`conditionId` 참조 — 복사 안 함), 선생님 신호(`teacherCue` ≤200), 음성 메모(녹음 id), 글 ≤1,000자, 키워드 ≤8개(각 ≤20자).
- 우선순위 / Phase / 선행: P1 / 5 / FR-D-01

### FR-D-03 악보·그림 첨부
- 처리 규칙: 악보는 `scoreRef {songId, scoreId, page?, measures?}` 참조. 사진 업로드는 1.0 범위 밖(FR-J-05와 같은 이유).
- 우선순위 / Phase / 선행: P2 / 5 / —

### FR-D-04 재현 시도 기록
- 입력: 대상 발견 id, 결과 `works|partial|not-yet|no`, 날짜(기본 오늘), 곡(선택 — 다른 곡에 적용), 녹음(선택), 메모 ≤200자.
- 처리 규칙: `trial` 행 추가만(id `trial:<발견 id>:<시각36진수><난수4>`, FR-I-08과 같은 모양). 이미 저장한 시도를 고칠 때는 그 행의 결과·메모만 바꾼다(새 행을 만들지 않는다).
- 우선순위 / Phase / 선행: P1 / 5 / FR-D-01

### FR-D-05 다음에 재현됐나
- 처리 규칙: 발견 상세에 최근 시도 결과와 "다음 연습 때 해보기" 버튼(오늘의 목표 1개, 탭할 때). 
- 우선순위 / Phase / 선행: P1 / 5 / FR-D-04

### FR-D-06 재현율
- 처리 규칙: FR-I-08과 같은 함수: works / 시도 × 100, 시도 ≥3. 시도 목록은 1회부터 항상 보이고 비율만 가린다.
- 우선순위 / Phase / 선행: P1 / 5 / FR-I-08

### FR-D-07 여러 곡에 적용·비교
- 처리 규칙: 시도의 `songId`별로 재현율을 나눠 보인다(곡별 시도 ≥3일 때만 %). 녹음이 있는 시도끼리는 같은 곡·같은 방법일 때만 측정값 비교(FR-X-13).
- 우선순위 / Phase / 선행: P1 / 5 / FR-D-06

### FR-D-08 발견 삭제
- 처리 규칙: FR-X-12. 그 발견을 대상으로 한 시도도 지운다(미리보기). 녹음은 남는다.
- 우선순위 / Phase / 선행: P1 / 5 / FR-X-12

---

## 12. FR-R 레퍼토리

### FR-R-01 새 레퍼토리 필드
- 입력: 장르 `genre`(`musical|kpop|pop|ballad|classical|jazz|other` + 자유 ≤20자), 연습 목적 `purpose[]`(`audition|performance|lesson|skill|fun`; 역량 목적은 `skill:<skillKey>`), 목표 일정 `targetEventIds[]`(performances id).
- 처리 규칙: `songs[].repertoire`에 추가. `repertoire-model.js repertoire()`는 `{...previous, ...values}`라 옛 앱도 모르는 필드를 보존한다. 곡 레코드 전체 LWW 위험(asis/02 §7.1)이 있으므로 레퍼토리 시트는 FR-X-17 충돌 경고를 쓴다. 목표 일정(`targetEventIds`)이 일정 종류(FR-M-01)를 쓰므로 Phase 4에서 함께 한다.
- 우선순위 / Phase / 선행: P1 / 4 / FR-M-01
- 완료 기준: 자동=옛 `repertoire()` 호출 후 새 필드 보존.

### FR-R-02 곡 음역 vs 내 음역
- 처리 규칙: `songs.vocalRange`(곡)와 `growth-range-model` 기간 음역(내 것, 녹음 3개 이상)을 한 줄에. 판정 없음.
- 우선순위 / Phase / 선행: P2 / 6 / —

### FR-R-03 어려운 구간 한곳에 보기
- 처리 규칙: 가사 줄(`lyricsMemo.hard`), 마디(발생 `measures`), 녹음 초(`monthly-vocal.segmentStart/End`, 연습 `segment.seconds`)를 곡 상세에 한 목록으로(읽기). 새 저장 없음.
- 우선순위 / Phase / 선행: P2 / 6 / —

### FR-R-04 곡별 연습 이력
- 처리 규칙: 곡의 T(전체), 최근 연습일(`VZ.songActivity`), 연습 행·녹음·레슨·발생·문제 수. 계산.
- 우선순위 / Phase / 선행: P1 / 6 / —

### FR-R-05 AI 곡 분류 → 레퍼토리 후보
- 처리 규칙: 곡이 정해진 녹음(STT 제안 승인 `assignSongSafe`, 서버 곡 인식 review 승인)이 같은 곡으로 3개 이상 쌓이고 그 곡에 `repertoire`가 없으면 "레퍼토리에 넣을까요?"(상태 `practicing` 제안). 탭할 때만 저장. 자동 지정 없음.
- 우선순위 / Phase / 선행: P1 / 6 / —

### FR-R-06 꿈의 배역 → 레퍼토리 추천
- 처리 규칙: `identity.dreamRoles[].show`와 곡 `show`가 같은(정규화 비교) 곡 중 레퍼토리 상태가 없거나 `interest`인 곡을 후보로. 앱에 없는 곡 추천은 Phase 8 AI(보내기 전 확인, 결과는 "관심 곡 추가" 탭으로만 저장).
- 우선순위 / Phase / 선행: P1 / 6(앱 안 곡) · 8(AI) / FR-Y-01

---

## 13. FR-S 보컬 역량

### FR-S-01 역량 목록
- 처리 규칙: FR-X-18 레지스트리. 화면은 역량마다 측정 / 참고값 / 내 평가 / 선생님 네 칸.
- 우선순위 / Phase / 선행: P1 / 7 / FR-X-18

### FR-S-02 자기·선생님 평가
- 입력: 역량, 점수 1–5, 출처 `self|teacher`, 메모 ≤200자, 날짜. 선생님 점수는 학생이 옮겨 적은 것(선생님 계정 아님 — CLAUDE.md §4-4).
- 처리 규칙: `skillRatings` `{id:'skill:<skillKey>:<date>:<self|teacher>'}`. 같은 날 같은 출처는 같은 행(다시 저장하면 바뀜). 다른 날은 새 행(추가 전용 이력).
- 우선순위 / Phase / 선행: P1 / 7 / FR-X-01

### FR-S-03 측정값 연결
- 처리 규칙 (00 §2.1):

| 역량 | 측정(직접) | 참고값 | 규칙 |
|---|---|---|---|
| 음정 안정성 | `metrics.stability.wobbleCents`(지속음 ≥3), `intonation.meanAbsCents`(음 ≥5) | — | `compareMetric` |
| 비브라토 | `metrics.vibrato.rateHz/extentCents/regularity` | 기본기 `vibrato` 단계 | 판정 없음, 변화 관찰만 |
| 파사지오 | — | `pitchBands` → `passaggioRecurring`(믿을 만한 녹음 ≥5, 50% 재현) | "판별 불가" 문구 유지 |
| 저음 | `range.low`, `main.low` | 저음 구간 흔들림 = `pitchBands` 아래쪽 대역 `meanWobble`(Phase 7 새 계산, `zoneStats` 재사용) | 키 이동 2반음 이상 보류 |
| 호흡 지지 | — | `breath.medianPhrase/longestPhrase`, 기본기 `breath` "스~" 초(`dailySet.items[].measures`) | 측정값 아님 표시 |

- 우선순위 / Phase / 선행: P1 / 7 / FR-X-13

### FR-S-04 역량 목표
- 처리 규칙: 목표 문장은 `week.skillTargets`, 연간 목표 `goals[].skillKeys`. 숫자 목표는 기존 `settings.growthTargets`(전체 리포트 기준선)를 읽기만 하고, 새 숫자 목표 저장은 하지 않는다(settings 통째 LWW 위험 — asis/01 R-6).
- 우선순위 / Phase / 선행: P2 / 7 / —

### FR-S-05 관련 기록
- 처리 규칙: 역량별로 관련 녹음(측정이 있는 것), 연습(`technique`, 트레이닝 분류, `dailySet` 측정 영역), 레퍼토리(`purpose` `skill:<key>`), 문제(`skillKeys`).
- 우선순위 / Phase / 선행: P1 / 7 / FR-S-03

### FR-S-06 주간·월간 변화
- 처리 규칙: 측정 = 기간 버킷 평균(`growth-me-model.js buckets`, 점 2개 이상)과 기간 비교(같은 곡·같은 방법·같은 버전). 내 평가·선생님 = 기간 마지막 값 − 이전 기간 마지막 값(각 1개 이상). 셋은 다른 선·다른 배지. 서로 합치지 않는다.
- 우선순위 / Phase / 선행: P1 / 7 / FR-S-02, FR-S-03

---

## 14. FR-RP 리포트

### FR-RP-01 일간 리포트
- 처리 규칙: 리포트 단위 `#/growth-report/day/<d>`(02 §2.2). 내용은 기록 › 일 화면(FR-J-01) 요약과 **같은 계산**: T(d), N(d), 곡별 시간, 목표 완료/전체, 컨디션, 그날 녹음 수·분석 수, 그날 시도 결과. 계산 함수를 새로 만들지 않는다.
- 우선순위 / Phase / 선행: P1 / 4 / FR-J-01

### FR-RP-02 주간 리포트
- 처리 규칙: 기존 `#/growth-report/week/<monday>`(`weekly-summary-model.build`)에 목표 달성률(FR-W-03), 숙제 이행률, 컨디션 평균, 문제 상태 변화, 발견 TOP3 줄을 더한다.
- 우선순위 / Phase / 선행: P1 / 4 / FR-W-03

### FR-RP-03 월간 리포트
- 처리 규칙: 기존 월별 리포트에 월 목표 대비(FR-M-04), 습관 격자 요약을 더한다. 지난달 자동 저장(`archiveMonths`)은 바꾸지 않는다.
- 우선순위 / Phase / 선행: P1 / 4 / FR-M-04

### FR-RP-04 연간 리포트
- 처리 규칙: `growth-month-model.period`에 `'year'`를 더하고 버킷 = 월. FR-Y-03 + 월별 T·N + 레퍼토리 변화 + 문제 안정화 수. 저장 안 함(계산).
- 우선순위 / Phase / 선행: P1 / 6 / FR-Y-03

### FR-RP-05 곡별 리포트
- 처리 규칙: 기존 `#/growth-song/<id>`에 곡별 T, 발생·문제, 레퍼토리 목표 일정 D-n 줄을 더한다.
- 우선순위 / Phase / 선행: P1 / 6 / FR-R-04

### FR-RP-06 역량별 리포트
- 처리 규칙: FR-S-06 화면. 기존 `#/levels/<area>`와 연결.
- 우선순위 / Phase / 선행: P1 / 7 / FR-S-06

### FR-RP-07 레슨 전후 리포트
- 입력: 레슨 L(날짜 d), 이전 레슨 날짜 p, 다음 레슨 날짜 n.
- 처리 규칙: 전 구간 = [max(p, d−14), d), 후 구간 = (d, min(n, d+14)]. 곡마다 전 구간 마지막 믿을 만한 녹음 vs 후 구간 마지막 믿을 만한 녹음을 `compareMetric`로 비교(같은 곡·방법·버전, 각 쪽 1개 이상). 연습 T 전 7일 vs 후 7일. 그 레슨 발생이 묶인 문제의 상태 변화. 재료는 `growth-between-model.js`.
- 우선순위 / Phase / 선행: P1 / 7 / FR-X-13

### FR-RP-08 목표별 리포트
- 처리 규칙: 연·월·주 목표마다 달성률, 연결 숙제 이행률, 연결 역량 변화(역량 변화 줄은 Phase 7 FR-S-06 이후에 켠다). 기존 `plan-outcome-model`(계획 실천률·전/중 비교)은 그대로 보이고 겹치는 계산을 새로 만들지 않는다.
- 우선순위 / Phase / 선행: P1 / 6 / FR-RP-02~04

### FR-RP-09 컨디션 상관
- 입력: 기간(최소 28일), 컨디션 변수 x(수면 시간, 수면 질, 스트레스, 피로, 목 상태 …), 결과 변수 y(그날 연습 만족도 평균, 그날 T, 그날 믿을 만한 곡 녹음의 `wobbleCents` 중앙값 — 같은 곡·같은 방법만 모은 경우).
- 처리 규칙:
  1. 짝 = x와 y가 모두 있는 날. 짝 수 n ≥ 10, x와 y 각각 서로 다른 값 ≥3개.
  2. 스피어만 순위 상관 ρ. |ρ| ≥ 0.3이면 "같이 나타났어요(n일)", 아니면 "뚜렷하게 함께 움직이지 않았어요".
  3. 두 묶음 비교(예: 수면 <6시간 vs ≥6시간)는 각 묶음 ≥5일일 때만, 중앙값 차이만 보인다.
  4. 측정 y는 측정 조건이 같은 녹음만. 인과 문구 금지(FR-X-14). 화면 아래 "상관은 원인이 아니에요" 고정 문구.
- 우선순위 / Phase / 선행: P1 / 7 / FR-C-02
- 완료 기준: 자동=n=9 → 부족 문구, 금지어 테스트.

### FR-RP-10 지표 정의·최소 표본 (모든 리포트 공통)

| 지표 | 공식 | 최소 표본 | 출처 배지 |
|---|---|---|---|
| 총 연습 시간 | T(기간) | 없음(0분 표시) | — |
| 연습 횟수 | N(기간) | 없음 | — |
| 연습한 날 | §0.5 | 없음 | — |
| 곡별 시간 | Σ A(p, songId) | 없음 | — |
| 목표 달성률 | 실적 / 목표 × 100 (시간 T/`targetMinutes`, 횟수 N/`targetCount`, 숙제 sessions_i/times_i 각각) | 목표 > 0 | — |
| 오늘의 목표 완료율 | 완료/전체 | 전체 ≥1 | — |
| 숙제 이행률(주) | Σ min(s_i, t_i) / Σ t_i × 100 | 목표 숙제 ≥1 | — |
| 숙제 완료율(기간) | 끝난 숙제 / 대상 숙제 × 100 (FR-HW-03 정의) | 대상 ≥2 (미만이면 개수만) | — |
| 만족도 추이 | 버킷 평균(연습·하루·녹음 따로) | 버킷당 ≥3, 버킷 ≥2 | 내 평가 |
| 음정 안정성 추이 | `stability` 버킷·비교 | 기존 규칙(지속음 ≥3, 점 ≥2, 같은 조건 쌍) | 측정 |
| 비브라토 추이 | `vibrato` 값 버킷 평균, 판정 없음 | 녹음당 `vibrato.notes` ≥3, 기간당 녹음 ≥3 | 측정 |
| 자기평가 추이 | `skillRatings` 출처별 선 | 다른 날짜 ≥2 | 내 평가 / 선생님 |
| 재현율 | works 수 / 시도 수 × 100 (`partial`·`not-yet`·`no`는 분모에만) | 시도 ≥3 (미만이면 비율만 숨기고 개별 시도는 표시) | 내 평가 |
| 컨디션 상관 | 스피어만 ρ, \|ρ\| ≥ 0.3이면 "같이 나타났어요" | 짝 ≥10일, x·y 각각 값 ≥3종, 두 묶음 비교는 묶음당 ≥5일 | — |
| 문제 심각도 추이 | 레슨별 평균 | 점 ≥2 | 내 평가 |
| 레슨 전후 | `compareMetric` | 각 쪽 녹음 ≥1, 같은 조건 | 측정 |

- 우선순위 / Phase / 선행: P0 / 해당 Phase / FR-X-13, FR-X-14

### FR-RP-11 리포트는 저장하지 않는다
- 처리 규칙: 새 리포트는 모두 계산값. 예외는 기존 동작(`monthlyGrowthReports` 지난달 자동 저장, `vocalPlanReports`)만. 새 리포트 컬렉션을 만들지 않는다(P7).
- 우선순위 / Phase / 선행: P0 / 전체 / —

---

## 15. 추적 표 (요구 → FR)

| 작업지시 | FR |
|---|---|
| 4.1 연간 목표·정체성 | Y-01~04, R-06 |
| 4.2 레퍼토리 | R-01~06 |
| 4.3 월간 | M-01~07, RP-03 |
| 4.4 주간 | W-01~09, HW-01, I-09, RP-02 |
| 4.5 하루 일지 | J-01~11, X-08, X-09, RP-01 |
| 4.6 컨디션 | C-01~08, H-04 |
| 4.7 발성 감각 | D-01~08, W-06 |
| 4.8 레슨 순환 + 정리법 + 누적 추적 | L-01~07, I-01~14, HW-01~06, H-03, H-05 |
| 4.9 역량 | S-01~06, X-18 |
| 4.10 리포트 | RP-01~11 |
| IA (00 §4: 탭 유지) | H-01~05, I-14 |
| Phase 1 정리 | X-01~10 |

## 16. 00과의 정합성 · 추가한 것

00과의 정합성: 2026-11-30 점검에서 모두 반영됨.

- 숙제 출처 값 `source:'assignment'` → 00 §2가 기존 코드 값 `'homework'`로 고쳐짐(FR-HW-02).
- 00 §5 흐름도의 옛 "지적 안 해결책·나한테는·내 시도"·`selfStatus` → 00 §5·§2.2가 문제 → 해결책 → `trial` 구조로 통일됨(FR-I 전체).
- 문제의 "상태" 칸 → 00 §2.2: 현재 상태 = 최신 `status` 행. 문제 행에 상태 필드 없음(FR-I-07).
- V5 "새 최상위 목록 금지" vs 새 컬렉션 5개 → 00 §2 메모의 의도된 예외. V5 문서에 한 줄 추가는 08 T0-04.
- `week:` 추가 필드 → 00 §2가 10개 필드(`exerciseTargetMinutes`, `songTargetMinutes`, `targetCount`, `focusSongIds`, `skillTargets`, `homeworkTargets`, `issueTargets`, `reflection`, `discoveriesTop3`, `nextWeek`)를 모두 적음.
- 숙제 ↔ 지적 연결 → `assignments.pointId`에만 저장, `score-point.assignmentId` 없음(FR-L-03, FR-L-06, FR-X-10, FR-HW-05).
- 새 경로 → 02 §2.2 표대로 추가, 공통 화면은 `#/issue/<id>` 하나(§0.4, FR-J-01, FR-I-14).

이 문서가 00 밖에서 더한 것(00과 충돌 없음):

| 추가 | 근거 | 처리 |
|---|---|---|
| `practices`의 `mergedInto`, `mergedFrom` | 00 §3 "합치기 제안" | 되돌리기 가능한 합치기용 선택 필드(FR-X-08) |
| payload 최상위 `appFloor` | 00 §7, D4 | 최소 앱 버전 표시(FR-X-02) |
| FR-HW-06, FR-J-11 | 03 US-W-02, US-J-04 | "숙제 했나요?" 1탭, 타이머 멈춘 뒤 곡·분류 고르기 |
