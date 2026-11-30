# 02. TO-BE IA — 보컬 성장 플래너 정보 구조

작성: 2026-11-30 · 기준 코드 `main` `df6b85a1` · 상태: **설계안** (구현 전) · 기준 문서: [00-설계결정](00-설계결정.md) §2, §2.2, §4, §4.1

- AS-IS 근거: [01-AS-IS-요약](01-AS-IS-요약.md), `asis/04 §4`(경로 표), `asis/03 §8.4`(현재 흐름).
- 디자인 규칙: `docs/design/VOCALZIP_DESIGN_SYSTEM_V5_2026-11-20.md`(이하 V5)와 V4 토큰.
- 이 문서는 **어디에 무엇이 있는지**만 정한다. 화면 안의 칸·상태는 [07-화면별-상세요구사항](07-화면별-상세요구사항.md), 기능 범위는 [03-PRD](03-PRD.md)에 있다.

---

## 1. 결정: 하단 메뉴는 그대로 (D1 확정, 2026-11-30)

**하단 메뉴와 녹음 버튼은 바꾸지 않는다: 오늘 · 내 곡 · 기록 · 성장 + 떠 있는 녹음 버튼.** 지금 있는 경로(`#/…`)도 모두 그대로다. 새 기능은 기존 탭 안에서 확장한다(00 §4).

| 탭 (그대로) | 내부 키 | 맡는 플래너 기능 | 중심 화면 |
|---|---|---|---|
| 오늘 | `home` | 오늘의 연습 · 이번 주 목표 진행("3회 중 2회") · 빠른 실행(연습 녹음 / 일지 쓰기 / 오늘의 컨디션 5얼굴) · 다음 레슨까지(남은 숙제·집중 곡) · **미해결 지적과 집중 연습 목표** | `#/home` |
| 내 곡 | `songs` | 레퍼토리 확장 · 곡 상세에 **이 곡에서 지적받은 문제와 해결책** · 곡별 발성 감각 | `#/song/<id>` |
| 기록 | `calendar` | 캘린더(레슨·리허설·공연·오디션) · 일(일지) · 주·월·연 계획과 회고 · **레슨별 지적·해결책·실제 시도 이력** — 레슨 화면이 지적 추적의 중심 | `#/calendar`, `#/lesson/<id>` |
| 성장 | `growth` | 역량별 변화 · **문제별 개선 추이 · 해결책별 재현율** · 리포트(일·주·월·연·곡·역량·레슨 전후·목표) | `#/vocal-growth` |
| 녹음 버튼 | `record` | 그대로 (오늘 화면에서는 화면 안 원형 버튼) | `#/record` |

**공통 상세 화면은 하나다.** 문제 상세 `#/issue/<id>`(지적 이력·해결책·시도·상태·심각도 그래프)를 네 탭이 모두 연다. 탭마다 보이는 요약 카드는 같은 `issues`·`scoreAnnotations`(`score-point`)·`discoveries`(`trial`)를 **읽기만** 하고 따로 저장하지 않는다. 뒤로는 들어온 탭으로 돌아간다(§2.3).

> 기각된 대안 (기록용 한 줄): 소유자 원안 "홈·플래너·녹음·보관함·성장" 5탭과 "홈·플래너·보관함·성장 4탭 + 녹음 버튼" 안은 2026-11-30 D1에서 **채택하지 않았다**.

---

## 2. 새 화면 배치

### 2.1 탭별 화면 트리

표기: **[신규]** 새 화면 · **[확장]** 지금 화면에 블록 추가 · **[통합]** 다른 화면 안으로 합침 · **[유지]** 그대로 · **[제거 후보]** 별도 승인(D6) · **(읽기)** 같은 데이터를 읽기만 하는 요약 카드.

**오늘** `#/home` [확장]
- 이번 주 목표 진행 카드: "롱톤 숙제 3회 중 2회", 주 목표 시간 링 [확장: 지금 이번 주 링에 주간 계획 목표를 더함]
- 빠른 실행 3개: 연습 녹음(`#/record`) · 일지 쓰기(`#/journal/<오늘>`) · 오늘의 컨디션(5얼굴, 화면 안에서 바로 저장) [신규]
- 다음 레슨까지 카드: D-n · 남은 숙제 · 집중 곡 · "레슨 준비" → `#/lesson-prep/<lessonId>` [확장: 지금 다가오는 일]
- **미해결 지적·집중 연습 목표 카드** (읽기): 이번 주 집중 목표로 고른 문제, 상태가 안정화가 아닌 문제 최대 3개 → `#/issue/<id>` [신규]
- 오늘의 연습 카드(목표·세트·타이머), 단계 칩, 오늘 부를 곡 [유지]

**내 곡** `#/songs` [유지]
- 곡 상세 `#/song/<id>` [확장]
  - 레퍼토리 칸: 장르 · 연습 목적 · 목표 일정(`targetEventIds`) [확장]
  - **이 곡의 지적 문제와 해결책** (읽기): 이 곡과 연결된 문제, 상태, 효과 있었던 해결책 → `#/issue/<id>` [신규 블록]
  - **이 곡의 발성 감각** (읽기) → `#/discovery/<id>` [신규 블록]
  - 곡 연습 이력(연습 행·녹음·레슨 날짜 타임라인, 계산) [확장]
- 발성 감각 목록 `#/discoveries` [신규]: 내 곡 머리의 "발성 감각" 링크에서. 상세 `#/discovery/<id>` [신규], 재현 기록은 시트
- 전체 녹음 `#/library`, 녹음 하나 `#/take/<id>` [확장: "이 구간 저장 → 발성 감각"]
- 녹음 정리 · 지난 녹음 묶기 · 가져오기 · 곡 확인 [유지]

**기록** `#/calendar` [확장] — 레슨·리허설·공연·오디션이 달력에 보임(`performances.kind`)
- 일 `#/plan/day/<YYYY-MM-DD>` [신규]: 달력의 날짜 카드 "이 날 보기"에서. 그날 컨디션 · 연습 행(자동) · 녹음 칩(자동) · 숙제 체크 · 일지 본문 · 발견 · 시도
  - 일지 쓰기 `#/journal/<YYYY-MM-DD>` [신규]
  - 컨디션 자세히 `#/condition/<YYYY-MM-DD>?slot=pre|post|day` [신규] (나쁜 날 체크리스트 포함)
  - 연습 기록 목록 `#/practices` [통합: "이 날 기록 전체"로 진입, 경로 유지]
- 주 `#/plan/week/<월요일>` [신규]: 달력 주 줄 머리에서. 목표 vs 실제 · 집중 곡 · 숙제 목표 · 역량·문제 집중 목표 · 레슨/리허설 표시 · 품질·만족도 · 발견 TOP 3 · 다음 주 목표
  - 숙제 `#/homework` [유지]
  - 주간 요약 `#/growth-report/week/<월요일>` [유지: 성장 소속, 주 화면에서 링크]
- 월 `#/plan/month/<YYYY-MM>` [신규]: 달력 월 머리에서. 월 핵심 목표 · 집중 곡 · 목표 시간·횟수 · 습관 표 · 목표 vs 실제 · 월간 리포트 링크 · 월말 회고 · 다음 달 계획
  - 집중 연습 계획(`monthly-vocal`) [통합: 월 계획의 "곡 구간 계획" 블록으로. 성장 › 월별 리포트 안쪽에서 꺼냄]
- 연 `#/plan/year/<YYYY>` [신규]: 연간 목표 · 정체성(왜 노래하나 · 이상적인 가수 · 강점/약점 · 성공의 의미 · 꿈의 배역) · 목표 오디션/공연 · 목표별 필요 역량 · 연결 레퍼토리
- 레슨 목록 `#/lessons` [확장]: 위에 `레슨 | 지적 문제` 알약
  - **레슨 지적 문제 목록** `#/issues` [신규]: 여러 레슨에 걸친 문제(누적 횟수 · 최근 지적일 · 상태 · 심각도 미니 선)
- **레슨** `#/lesson/<id>` [확장, 지적 추적의 중심]: 피드백 · 녹음 · **이 레슨의 지적(순서·심각도)** · 지적별 문제 연결(비슷한 문제 추천) · 해결책 · 이 레슨 이후 실제 시도 · 숙제 만들기
  - 레슨 정리 시트(지적 1건 쓰기·고치기) [신규 시트]
  - 다음 레슨 준비 `#/lesson-prep/<lessonId>` [신규]: 자동 정리 목록 → 준비 메모(`prepMemo`)
  - AI 숙제 후보 `#/lesson-ai/<id>` [유지]
- 나의 공연 `#/performances`, 공연 `#/show/<id>` [확장: 종류 공연·오디션·리허설·기타]

**성장** `#/vocal-growth` [유지]
- 요약 · 지표 · 곡 [유지]. 요약에 **문제별 개선 추이** 카드 (읽기) [신규 블록]
- 역량 `#/skills`, `#/skill/<skillKey>` [신규]: 호흡 지지 · 파사지오 · 저음 · 음정 안정성 · 비브라토 (+기본기 8영역 별칭). 역량마다 관련 문제·해결책 재현율 (읽기)
- 리포트 `#/growth-report` [확장]: 기존 주 `/week/<월요일>` · 월 `/month/<YYYY-MM>` · 전체 `/all` + 신규 일 `/day/<날짜>` · 연 `/year/<YYYY>` · 역량 `/skill/<key>` · 레슨 전후 `/lesson/<lessonId>` · 목표 `/goal/<id>`. 곡은 `#/growth-song/<id>` [유지]
- 연습 시간 자세히 `#/practice-stats` [통합: 리포트의 연습 시간 블록, 경로 유지]
- 리포트 보관함 `#/lab-reports` [유지] (이름 충돌이 없어졌으므로 바꾸지 않음)
- 단계 `#/levels`, 다음 연습 `#/next-practice` [유지]

**공통 (어느 탭에서나)**: 문제 상세 `#/issue/<id>` [신규]

### 2.2 새 경로 목록

경로 이름은 제안이다. 라우터는 첫 칸을 이름, 나머지를 `params`로 읽는다(`app/core.js parse`). 등록되지 않은 이름은 `home`으로 간다. 그래서 **새 경로를 링크하는 화면은 그 경로 등록과 같은 PR에 배포**한다.

| 경로 | 화면 | 탭 키 | `tabFrom` | 뒤로 기록이 없을 때 | Phase |
|---|---|---|---|---|---|
| `#/plan/day/<date>` | 기록 › 일 | `calendar` | `home` | `#/calendar?date=<date>` | 2 |
| `#/journal/<date>` | 일지 쓰기 | `calendar` | `home` | `#/plan/day/<date>` | 2 |
| `#/condition/<date>` | 컨디션 자세히·나쁜 날 체크리스트 | `calendar` | `home` | `#/plan/day/<date>` | 2 |
| `#/issues` | 레슨 지적 문제 목록 | `calendar` | `growth` | `#/lessons` | 3 |
| `#/issue/<issueId>` | **문제 상세 (공통)** | `calendar` | `home`, `songs`, `growth` | `#/issues` | 3 |
| `#/lesson-prep/<lessonId>` | 다음 레슨 준비 | `calendar` | `home` | `#/lesson/<lessonId>` | 3 |
| `#/plan/week/<monday>` | 기록 › 주 계획·회고 | `calendar` | `home` | `#/calendar` | 3·4 |
| `#/plan/month/<YYYY-MM>` | 기록 › 월 계획·회고 | `calendar` | — | `#/calendar` | 4 |
| `#/discoveries` | 발성 감각 목록 | `songs` | `calendar`, `growth` | `#/songs` | 5 |
| `#/discovery/<id>` | 발성 감각 상세 | `songs` | `home`, `calendar`, `growth` | `#/discoveries` | 5 |
| `#/plan/year/<YYYY>` | 기록 › 연 목표·정체성 | `calendar` | — | `#/calendar` | 6 |
| `#/skills`, `#/skill/<key>` | 역량 | `growth` | `home` | `#/vocal-growth` | 7 |
| `#/growth-report/day\|year\|skill\|lesson\|goal/…` | 새 리포트 단위 | `growth` | — | `#/growth-report` | 4·6·7 |

`#/growth-report/<잘못된 값>`은 지금 `#/growth-report`로 리다이렉트된다(`growth-lab.js:130,136`). 새 단위를 넣을 때 이 허용 목록을 함께 넓힌다.

### 2.3 공통 문제 상세와 탭별 카드 규칙

| 규칙 | 내용 |
|---|---|
| 한 화면 | 문제 상세는 `#/issue/<id>` 하나뿐. 탭별 복사 화면을 만들지 않는다 |
| 읽기 전용 카드 | 오늘(미해결·집중 목표), 내 곡(이 곡의 문제), 기록(레슨의 지적), 성장(개선 추이·재현율) 카드는 같은 데이터에서 **계산만** 한다. 누적 횟수·최근 지적일·재현율은 저장하지 않는다(00 §2.2) |
| 쓰기 위치 | 지적 발생은 레슨 화면, 묶기·합치기·나누기·상태·해결책은 문제 상세, 시도는 문제 상세·일지·발성 감각 상세의 시트. 카드에서는 쓰지 않는다 (예외 없음) |
| 탭 강조 | 문제 상세의 키는 `calendar`(레슨이 중심). `tabFrom:['home','songs','growth']`로 들어온 탭이 계속 켜진다 (`app/core.js VZ.render`) |
| 뒤로 | 기록이 있으면 브라우저 뒤로(들어온 화면). 새 창·붙여 넣은 주소처럼 기록이 없으면 `#/issues`. 성장의 `HOME_OF`와 같은 방식 |
| 판단 규칙 | 시도가 3회 미만이어도 개별 시도는 항상 보이고 **비율만** "아직 부족해요 (2/3)". "최근 n번 레슨에서 언급 없음"은 사실로만 보이고 상태를 바꾸지 않는다. 앱이 제안하는 상태는 "재발일까요?" 하나 (00 §4.1) |

---

## 3. 지금 경로 → TO-BE 위치 (전체)

**지금 경로와 탭 소속은 모두 그대로다.** 바뀌는 것은 화면 안에 블록이 늘거나, 화면이 다른 화면 안으로 진입점이 옮겨지는 것뿐이다. 옛 주소 리다이렉트(`asis/04 §4.3`)는 하나도 지우지 않는다.

| 지금 경로 | 화면 | 키 (그대로) | TO-BE 위치 | 처리 |
|---|---|---|---|---|
| `home` | 오늘 | home | 오늘 | **확장**: 빠른 실행 3개, 이번 주 목표 진행, 미해결 지적·집중 목표 카드, 레슨 준비 버튼 |
| `record` | 녹음 | record | 녹음 버튼 | 유지 (저장 뒤 "숙제 했나요?"·"이 구간 저장" 연결만 추가) |
| `practice-set` | 오늘의 연습 | home | 오늘 | 유지 |
| `guided-practice` | 따라 하기 | home | 오늘의 연습 안 | 통합 (세트의 한 단계) |
| `voice-check` | 보이스 체크 | home | 오늘의 연습 / 컨디션에서 링크 | 유지·통합 (목 상태로 컨디션 미리 채움, D5) |
| `practice-room` | 노래 연습실 (지난 제출) | home | 녹음 상세에서만 | **제거 후보 (화면)** — 데이터 유지 |
| `vocal-training` | (리다이렉트 → 오늘) | home | — | 유지 |
| `levels` | 단계 | growth (`tabFrom` home) | 성장 › 단계 | 유지 |
| `next-practice` | 다음 연습 | growth (`tabFrom` home) | 성장 / 오늘 목표 시트 | 유지 (효과 있던 해결책을 출처로 추가, Phase 8) |
| `practice-review` | 다음 연습 추천 | keep | 다음 연습 안 | 통합 후보 |
| `roadmap` | (→ `#/levels`) | growth | — | 유지 |
| `songs` | 내 곡 | songs | 내 곡 | 유지 (머리에 "발성 감각" 링크) |
| `song` | 곡 상세 | songs | 내 곡 › 곡 | **확장**: 레퍼토리 칸, 이 곡의 문제·해결책, 이 곡의 발성 감각, 연습 이력 |
| `library` | 전체 녹음 | songs | 내 곡 › 전체 녹음 | 유지 |
| `library-tidy`, `past-link` | 녹음 정리, 지난 녹음 묶기 | keep 계열 | 내 곡 › 관리 | 유지 |
| `take` | 녹음 하나 | songs | 내 곡 › 녹음 | **확장**: 구간 → 발성 감각 저장 |
| `recording`, `compare`, `analysis` | (리다이렉트) | — | — | 유지 |
| `import-hub` | 가져오기 | keep | 내 곡 › + | 유지 |
| `song-suggest`, `song-transcript` | 곡 확인, 전사 | keep | 내 곡 / 알림 | 통합 후보 (곡 확인 한 큐) |
| `processing-log` | 처리 내역 | keep | 설정 / 알림 | 유지 |
| `calendar` | 기록(달력) | calendar | 기록 | **확장**: 일·주·월·연 계획 진입, 일정 종류 표시 |
| `lessons` | 레슨 목록 | calendar | 기록 › 레슨 | **확장**: `레슨 \| 지적 문제` 알약 |
| `lesson` | 레슨 | calendar | 기록 › 레슨 하나 | **확장 (지적 추적 중심)** |
| `lesson-ai` | AI 숙제 후보 | calendar | 레슨 안 | 유지 |
| `homework` | 숙제 | calendar | 기록 › 숙제 / 주 계획에서 링크 | 유지 (주 횟수 목표 표시) |
| `practices` | 연습 기록 목록 | calendar | 기록 › 일 › 이 날 기록 전체 | 통합 (경로 유지) |
| `performances`, `show` | 나의 공연, 공연 | calendar | 기록 › 일정 | **확장**: `kind` (공연·오디션·리허설·기타) |
| `vocal-growth` | 성장 › 요약 | growth | 성장 | **확장**: 문제별 개선 추이 카드 |
| `growth-metrics`, `vocal-analysis` | 지표, 곡 | growth | 성장 | 유지 |
| `growth-song`, `vocal-lab` | 곡 분석 | growth | 성장 › 곡 | 유지 |
| `growth-report` | 리포트 | growth | 성장 › 리포트 | **확장**: 새 단위 |
| `growth-basis` | 분석 기준 | growth | 리포트 › 기준 | 유지 |
| `practice-stats` | 연습 시간 자세히 | growth | 리포트 › 연습 시간 | 통합 (정의 통일, 경로 유지) |
| `lab-reports` | 리포트 보관함 | growth | 리포트 | 유지 |
| `listen` | 듣고 고르기 | growth | 성장 › 곡 | 유지 |
| `weekly-summary`, `growth`, `growth-flow`, `growth-changes`, `growth-ear`, `growth-lab` | (리다이렉트) | growth | — | 유지 |
| `precision-measurement`, `precision-report` | 정밀 측정·리포트 | growth | 리포트 › 도구 | 개선 ("이 기기에만" 표시) |
| `voice-path` | 소리 길 흔적 | growth (`tabFrom` home) | 성장 › 곡 하단 | **제거 후보 (검토)** |
| `song-mismatch` | 곡 점검 | growth | 성장 › 곡 경고 | 통합 후보 |
| `reanalyze-old` | 옛 분석 다시 하기 | growth | 분석 기준 | **제거 후보 (검토)** |
| `settings`, `storage`, `data-export`, `shares`, `upload-check`, `bt-test` | 설정·관리 | keep | 설정 | 유지 |
| `/legacy.html` | v5 화면 | — | — | **제거 후보** (D6) |

---

## 4. 화면 연결도

### 4.1 지금 (AS-IS)

`asis/04 §4.4`를 플래너 관점에서 줄였다. 점선은 깊은 진입(4탭 이상)이다.

```mermaid
flowchart LR
  subgraph NAV["하단 내비 + 녹음 버튼"]
    T1["오늘 #/home"]
    T2["내 곡 #/songs"]
    T3["기록 #/calendar"]
    T4["성장 #/vocal-growth"]
    MIC(("녹음 #/record"))
  end
  T1 --> PS["오늘의 연습 #/practice-set"]
  PS --> VC["보이스 체크 (목 상태 1-5)"]
  T1 --> TIMER["타이머"]
  T1 -->|"다가오는 일"| LS["레슨 #/lesson/id"]
  T1 --> NP["다음 연습"]
  NP -.-> PRV["다음 연습 추천"]
  T2 --> SONG["곡 상세 #/song/id"]
  T2 --> LIB["전체 녹음 #/library"] --> TAKE["녹음 #/take/id"]
  T3 --> LES["레슨 목록"] --> LS
  LS --> FB["피드백 시트 (자유 글)"]
  LS --> PT["레슨 지적 (곡·마디 필수)"]
  LS -.-> LAI["AI 숙제 후보"]
  LS --> PREP["준비 메모 (직접 옮겨 적기)"]
  T3 --> HW["숙제 #/homework"]
  T3 --> PRC["연습 기록 #/practices"]
  T3 -->|"직접 적기"| SHEET["연습 기록 시트 (분 1 이상 필수)"]
  T3 --> PERF["나의 공연"]
  T4 --> GM["지표"]
  T4 --> GA["곡"]
  T4 --> GR["리포트 주·월·전체"]
  GR -.-> MVP["집중 연습 계획 monthly-vocal"]
  T4 --> PST["연습 시간 자세히"]
  MIC --> SAVE["저장"] --> CHIP["이 곡 연습 N분 칩"]
  SAVE --> REC["자동 rec-time 행"]
```

### 4.2 TO-BE (같은 탭, 새 블록과 새 화면)

```mermaid
flowchart LR
  subgraph NAV2["하단 내비 그대로 + 녹음 버튼"]
    T1["오늘"]
    T2["내 곡"]
    T3["기록"]
    T4["성장"]
    MIC2(("녹음"))
  end
  T1 --> HWEEK["이번 주 목표 진행"]
  T1 --> QC["오늘의 컨디션 5얼굴"]
  T1 --> QJ["일지 쓰기 #/journal/date"]
  T1 --> QR["연습 녹음"] --> MIC2
  T1 --> HNEXT["다음 레슨까지"] --> PREP2["다음 레슨 준비 #/lesson-prep/id"]
  T1 --> HISS["미해결 지적·집중 목표 카드 (읽기)"]
  QC --> COND["컨디션 자세히 + 나쁜 날 체크리스트"]
  T2 --> SONG2["곡 상세"]
  SONG2 --> SREP["레퍼토리 칸 확장"]
  SONG2 --> SISS["이 곡의 문제·해결책 (읽기)"]
  SONG2 --> SDIS["이 곡의 발성 감각 (읽기)"]
  T2 --> TAKE2["녹음 하나"] -->|"이 구간 저장"| DS["발성 감각 상세 #/discovery/id"]
  T2 --> DL["발성 감각 목록"] --> DS
  T3 --> PD["일 #/plan/day"]
  PD --> QJ
  PD --> COND
  PD --> PRC2["이 날 기록 전체 #/practices"]
  T3 --> PW["주 #/plan/week"]
  T3 --> PM["월 #/plan/month"]
  T3 --> PY["연 #/plan/year"]
  T3 --> LES2["레슨 목록"]
  LES2 --> L2["레슨 (지적 추적 중심)"]
  LES2 --> ISS["지적 문제 목록 #/issues"]
  L2 --> PREP2
  L2 -->|"숙제 만들기"| HW2["숙제"]
  PW --> HW2
  T4 --> GSUM["요약 + 문제별 개선 추이 (읽기)"]
  T4 --> SK["역량 #/skills (재현율 읽기)"]
  T4 --> GREP["리포트 일·주·월·연·곡·역량·레슨 전후·목표"]
  ISD["문제 상세 #/issue/id (공통 하나)"]
  HISS --> ISD
  SISS --> ISD
  L2 --> ISD
  ISS --> ISD
  PREP2 --> ISD
  GSUM --> ISD
  SK --> ISD
```

---

## 5. 사용자 흐름 (예시: *On My Own* / 롱톤)

**예시 데이터(가짜)**: 곡 *On My Own*(레퍼토리: 연습 중). 레슨 지적 "후렴 롱톤 끝에서 음이 처진다". 선생님 해결책 "숨을 끝까지 배에 남기고 '오' 모음을 유지". 숙제 "롱톤 8박 × 5회, 주 3회".

표기: 초록 = **자동으로 채워짐**(사용자가 입력하지 않음), 보라 = **사용자가 입력**(한 번만), 회색 = 화면 이동.

### 5.1 레슨 날

```mermaid
flowchart TD
  classDef auto fill:#E7F6EC,stroke:#1E7B3C,color:#101828
  classDef input fill:#F3ECFF,stroke:#7A32F5,color:#101828
  classDef nav fill:#F2EFF7,stroke:#98A2B3,color:#344054
  A1["오늘 › 다음 레슨까지 D-0"]:::nav --> A2["레슨 화면 › + 녹음"]:::nav
  A2 --> A3["레슨 녹음 저장<br/>레슨 연결·날짜·곡 자동"]:::auto
  A3 --> A4["레슨 완료 표시 (1탭)"]:::input
  A4 --> A5["레슨 화면 › 지적 추가 시트"]:::nav
  A5 --> A6["지적 1건 입력<br/>문장 · 순서 1 · 심각도 4"]:::input
  A6 --> A7["비슷한 문제 추천<br/>'롱톤 끝 음 처짐' 누적 6회"]:::auto
  A7 --> A8["묶기 확인 (1탭)"]:::input
  A8 --> A9["누적 7회 · 최근 지적일<br/>읽을 때 계산"]:::auto
  A8 --> A10["해결책 추가<br/>출처 선생님 · 레슨 자동"]:::input
  A8 --> A11["상태 '재발일까요?' 제안<br/>안정화·부분 개선이었던 문제일 때만, 확인해야 기록"]:::auto
  A6 --> A12["숙제 만들기 버튼"]:::nav
  A12 --> A13["숙제 제목·곡·레슨·기간 자동<br/>제목 = 지적 문장, 기간 = 다음 레슨까지"]:::auto
  A13 --> A14["주 횟수만 입력: 주 3회"]:::input
  A14 --> A15["이번 주 계획에 숙제 목표<br/>오늘 '3회 중 0회'"]:::auto
```

### 5.2 녹음하는 연습 날

```mermaid
flowchart TD
  classDef auto fill:#E7F6EC,stroke:#1E7B3C,color:#101828
  classDef input fill:#F3ECFF,stroke:#7A32F5,color:#101828
  classDef nav fill:#F2EFF7,stroke:#98A2B3,color:#344054
  B1["오늘"]:::nav --> B2["오늘의 컨디션 얼굴 1탭"]:::input
  B2 --> B3["condition 날짜 day 저장"]:::auto
  B1 --> B4["연습 녹음 버튼"]:::nav
  B4 --> B5["곡 미리 선택: On My Own<br/>오늘 목표·숙제에서"]:::auto
  B5 --> B6["녹음 → 저장"]:::input
  B6 --> B7["연습 시간 rec-time 행<br/>목표 자동 묶기 · 분석 요청"]:::auto
  B6 --> B8["숙제 했나요? 1탭"]:::input
  B8 --> B9["오늘 '3회 중 2회'"]:::auto
  B6 --> B10["녹음 하나 › 이 구간 저장<br/>0:42–0:51 + 감각 한 줄"]:::input
  B10 --> B11["발성 감각: 녹음 id·곡·날짜<br/>그날 컨디션 자동 연결"]:::auto
  B1 --> B12["일지 쓰기"]:::nav
  B12 --> B13["오늘 연습 행·시간·녹음 칩<br/>숙제 체크·발견 자동"]:::auto
  B13 --> B14["하루 만족도 · 메모 · 다음 목표"]:::input
  B13 --> B15["해결책 시도 기록<br/>결과 '효과 있음' · 녹음 자동 제안"]:::input
  B15 --> B16["시도 목록 1건 추가 즉시 보임<br/>재현율은 3회부터"]:::auto
```

### 5.3 녹음 없는 연습 날

```mermaid
flowchart TD
  classDef auto fill:#E7F6EC,stroke:#1E7B3C,color:#101828
  classDef input fill:#F3ECFF,stroke:#7A32F5,color:#101828
  classDef nav fill:#F2EFF7,stroke:#98A2B3,color:#344054
  C1["오늘"]:::nav --> C2["오늘의 컨디션: 얼굴 2<br/>'조금 불편'"]:::input
  C2 --> C3["나쁜 날 체크리스트 제안<br/>쉬기·가볍게 안내, 진단 아님"]:::auto
  C3 --> C4["체크 3개 · 강도 '가볍게'"]:::input
  C1 --> C5["타이머 시작 → 멈춤"]:::input
  C5 --> C6["시간 20분 = 타이머<br/>연습 행 1개"]:::auto
  C6 --> C7["곡·분류 확인<br/>On My Own · 롱톤 미리 선택"]:::input
  C7 --> C8["숙제 했나요? 1탭"]:::input
  C1 --> C9["일지 쓰기"]:::nav
  C9 --> C10["타이머 행·숙제 체크·컨디션 자동"]:::auto
  C10 --> C11["메모 · 만족도"]:::input
  C10 --> C12["시도 기록: 해결책 '숨을 배에 남기기'<br/>결과 '아직 모르겠음' · 녹음 없음"]:::input
  C12 --> C13["다음 레슨 준비 질문 후보에 올라감"]:::auto
```

### 5.4 레슨 전 주

```mermaid
flowchart TD
  classDef auto fill:#E7F6EC,stroke:#1E7B3C,color:#101828
  classDef input fill:#F3ECFF,stroke:#7A32F5,color:#101828
  classDef nav fill:#F2EFF7,stroke:#98A2B3,color:#344054
  D1["오늘 › 다음 레슨까지 D-2<br/>남은 숙제 롱톤 1회 · 집중 곡 On My Own"]:::auto
  D1 --> D2["기록 › 주"]:::nav
  D2 --> D3["목표 vs 실제: 시간·숙제 2/3<br/>컨디션 평균 · 녹음 4개"]:::auto
  D3 --> D4["발견 TOP 3 후보<br/>이번 주 발성 감각에서"]:::auto
  D4 --> D5["TOP 3 고르기 · 회고 한 줄"]:::input
  D1 --> D6["레슨 준비"]:::nav
  D6 --> D7["자동 목록<br/>안정화 아닌 문제 · 효과 있던 해결책<br/>'아직 모르겠음' → 질문 후보<br/>최근 n번 레슨 언급 없음 = 사실만<br/>이번 주 대표 녹음"]:::auto
  D7 --> D8["질문 고르기·고치기"]:::input
  D8 --> D9["준비 메모 저장<br/>lessons.prepMemo"]:::auto
  D9 --> D10["레슨 날로"]:::nav
```

---

## 6. 내비 영향 (구현 PR이 함께 고칠 것)

하단 메뉴가 그대로라서 영향은 작다.

| 대상 | 지금 | TO-BE | 근거 |
|---|---|---|---|
| 내비 HTML | `index.html:94-99` 오늘·내 곡·기록·성장 | **바꾸지 않음** | [코드] |
| 승인 홈 내비 | `design-system/student-home-html.js:15` `.vz-nav-item` 4개 검사, `:259` 라벨 배열 | **바꾸지 않음**. 오늘 화면 블록만 추가 | [코드] |
| 탭 키 | `tab:'growth'` 24 · `keep` 13 · `calendar` 8 · `songs` 6 · `home` 5 | 지금 경로는 그대로. 새 경로만 §2.2 표대로 키 지정 | [코드] grep |
| `tabFrom` | `levels`·`next-practice`·`voice-path`·`roadmap`이 `['home']` (`app/core.js VZ.render`) | 규칙은 그대로. 새 경로에 §2.2 값 추가. 문제 상세는 `['home','songs','growth']` | [코드] |
| 성장 `HOME_OF` | `app/growth-hub.js:57` — 성장 화면을 기록 없이 열었을 때 뒤로 목적지 | `skill` → `#/skills`, 새 리포트 단위 → `#/growth-report` 추가. 문제 상세는 성장 소속이 아니므로 넣지 않음 | [코드] |
| 다른 탭의 뒤로 목적지 | 성장에만 있음 | 기록·내 곡의 새 화면에도 같은 방식이 필요(§2.2 "뒤로 기록이 없을 때") | 제안 |
| 하드코딩 링크 | `#/…` 문자열 약 430개 | 경로를 바꾸지 않으므로 **수정 없음** | [코드] grep |
| 내비 테스트 | `data-nav`를 쓰는 spec 18개, `student-home.spec.cjs:208,211,376` (아이콘 순서·4개·라벨) | **기대값 그대로**. 회귀 테스트로 계속 통과해야 함 | [코드] |
| 새 경로 테스트 | 없음 | 새 경로마다 ① 탭 강조(직접 열기·다른 탭에서 열기) ② 뒤로 ③ 미등록 시 `home`으로 가지 않음 | 제안 (10 테스트 시나리오) |
| V5 문서 | Information structure 표, 규칙 3 "기록 stays the only place for lessons, homework and calendar" | 표에 새 경로 추가. 규칙 3은 그대로 지켜짐 | 문서 |
| 기기 저장 | `vzip:growth-period` 등 | 새 키 없음 (기록 › 일·주·월·연은 경로로 구분) | 제안 |
| 옛 주소 | `asis/04 §4.3` 13종 | 모두 유지 | V5 |

---

## 7. 열린 질문 (이 문서에서 추가)

| # | 질문 | 권장 |
|---|---|---|
| Q-IA1 | 일·주·월·연 계획 화면을 달력 안 탭(알약)으로 둘지, 달력에서 들어가는 별도 화면으로 둘지 | 별도 화면(경로 `#/plan/...`). 달력은 지금 모양 유지 |
| Q-IA2 | 발성 감각 목록을 내 곡에 둘지 성장(역량)에도 둘지 | 목록은 내 곡 하나, 성장 역량에서는 링크만 |
| Q-IA3 | 오늘 화면에 블록이 늘어남(이번 주 목표·빠른 실행·다음 레슨·미해결 지적). 스크롤이 길어지는 순서 | 07 §1의 순서: 빠른 실행 → 이번 주 → 오늘의 연습 → 다음 레슨 → 미해결 지적 |
| Q-IA4 | 지적 문제 목록 `#/issues`의 탭 키를 기록으로 둘지 | 기록 (레슨이 중심) |

## 8. 00과의 정합성

00과의 정합성: 2026-11-30 점검에서 모두 반영됨.

- 신규 최상위 컬렉션 5개와 V5 "새 최상위 목록 금지" 규칙의 충돌 → 00 §2 메모에 **의도된 예외**로 기록됨. V5 문서에 예외 한 줄 추가는 Phase 1 작업(08)으로 남김.
- 00 §5 흐름도의 옛 "지적 1건 안 해결책·내 시도·`selfStatus`" → 00 §5가 문제 → 해결책 → `trial` 구조로 고쳐짐. 이 문서도 같은 구조를 쓴다.
- 오늘 탭 중심 경로 `#/` → 00 §4가 `#/home`으로 고쳐짐.
