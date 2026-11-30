# 05. 데이터 모델 · ERD · 저장 예산

작성: 2026-11-30 · 기준 코드 `main` `df6b85a1` · 상태: **설계안** (코드·DB 변경 없음)
기준: [00-설계결정](00-설계결정.md) §2·§2.2·§6·§7 · 요구: [04-FRD](04-FRD.md) · 근거: `asis/01~03`

표기
- 타입: `string`, `number`, `boolean`, `'a'|'b'`(정해진 값), `T[]`(배열), `?`(선택 — 없으면 키를 쓰지 않음), `YMD`(`'YYYY-MM-DD'` 기기 날짜), `ms`(기기 시계 밀리초).
- **기존** = 지금 코드에 있음(바꾸지 않음). **추가** = 기존 레코드에 붙는 선택 필드. **신규** = 새 컬렉션.
- 모든 동기화 레코드는 `id: string`, `updatedAt?: ms`(`core.js stampedText`가 찍음)를 가진다. 아래 표에서는 생략한다.
- 이 문서의 어떤 모양도 아직 코드에 없다(신규·추가 부분). 상태: 코드 구현 없음 / 자동 테스트 없음 / 실기기 검증 없음.

---

## 1. 한눈에 보기

| 구분 | 레코드 | 저장 위치 | 이번 설계에서 |
|---|---|---|---|
| 재사용 | 녹음 + 분석 요약 | IDB `vocalzip_media_v1/recordings` + `vocal_media.metadata` + R2 | 바꾸지 않음. id로만 참조 |
| 재사용 | `lessons` | payload | 바꾸지 않음 |
| 재사용 | `dailyGoals` | payload | 바꾸지 않음(숙제 목표 `source:'homework'`) |
| 확장 | `songs[].repertoire` | payload | `genre`, `purpose`, `targetEventIds` |
| 확장 | `practices` | payload | `segment`, `checklist`, `pointIds`, `mergedInto`, `mergedFrom` |
| 확장 | `practicePlans` | payload | `week:` 필드 추가(`restDays`·`loadApplied` 포함), `month:`·`year:`·`identity`·`planner-prefs` 새 행 |
| 확장 | `scoreAnnotations` kind `score-point` | payload | `rank`, `severity`, `issueId`, 곡·마디 선택 (숙제 연결 필드 없음) |
| 확장 | `assignments` | payload | `pointId` (지적 ↔ 숙제 연결은 여기에만), `doneWhen` (완료 조건, FR-HW-07) |
| 확장 | `performances` | payload | `kind` |
| 신규 | `journals` | payload | 하루 일지 |
| 신규 | `conditions` | payload | 컨디션 |
| 신규 | `discoveries` | payload | kind `discovery`, `trial` |
| 신규 | `skillRatings` | payload | 자기·선생님 평가 |
| 신규 | `issues` | payload | kind `issue`, `solution`, `status` |
| 신규(최상위 키) | `appFloor` | payload | 최소 앱 버전 표시(FR-X-02) |

**저장하지 않는 것**(모두 읽을 때 계산): 리포트, 달성률, 재현율, 문제의 최초·최근 지적일·횟수, 현재 상태, 컨디션 상관, "최근 n번 레슨에서 언급 없음", 역량 측정값, 하루의 세션 목록, 하루 체크리스트(FR-J-12), 숙제 완료 판정(FR-HW-07), 습관 격자·비율·연속(FR-M-08~10), 연습량 조절 제안(FR-W-10), 역량 기준표(코드 상수)·오늘의 연습 역량 순서(FR-S-07, S-11).

---

## 2. 전체 ERD

기존 엔티티와 신규 엔티티의 참조. 화살표 방향 대신 Mermaid 관계 표기를 쓴다. `practicePlans`, `scoreAnnotations`, `discoveries`, `issues`는 kind별로 나눠 그렸다(실제로는 같은 목록).

```mermaid
erDiagram
  songs ||--o{ media : "media.songId"
  media ||--|| analysis : "metadata.analysis (사본 금지)"
  songs ||--o| repertoire : "songs[].repertoire (확장)"
  repertoire }o--o{ performances : "targetEventIds (추가)"
  performances }o--o{ songs : "songLinks[]"
  lessons ||--o{ lesson_recording : "recordings[]"
  lesson_recording }o--|| media : "id"
  lessons ||--o{ assignments : "lessonIds[]"
  lessons ||--o{ score_point : "lessonId (발생)"
  score_point }o--o| songs : "songId (선택으로 완화)"
  assignments }o--o| score_point : "pointId (추가, 숙제 쪽에만 저장)"
  assignments }o--o| songs : "doneWhen.songId (추가)"
  score_point ||--o{ score_point_run : "results[pointId]"
  score_point_run }o--o| media : "recordingId"
  issue ||--o{ score_point : "score_point.issueId (추가)"
  issue |o--o| issue : "mergedInto"
  issue ||--o{ solution : "issueId"
  issue ||--o{ issue_status : "issueId (추가 전용)"
  issue }o--o{ songs : "songIds"
  solution }o--o| lessons : "lessonId"
  solution ||--o{ trial : "target = sol:id"
  discovery ||--o{ trial : "target = discovery:id"
  discovery }o--o| media : "mediaId + start + end"
  discovery }o--o| conditions : "conditionId"
  discovery }o--o| songs : "songId"
  trial }o--o| media : "mediaId"
  trial }o--o| songs : "songId"
  practices }o--o{ media : "mediaIds[]"
  practices }o--o| songs : "songId"
  practices }o--o{ assignments : "completed[] / assignmentReps"
  practices }o--o| daily_goals : "goal:goalId / goalId"
  practices }o--o{ score_point : "pointIds[] (추가)"
  daily_goals }o--o| assignments : "sourceId (source homework)"
  daily_goals }o--o| routine : "routineId"
  routine ||--o{ routine_change : "routineId (추가 전용)"
  plan_week }o--o{ songs : "focusSongIds"
  plan_week }o--o{ assignments : "homeworkTargets[].assignmentId"
  plan_week }o--o{ issue : "issueTargets[].issueId"
  plan_week }o--o{ discovery : "discoveriesTop3"
  plan_week ||--o{ plan_day : "loadApplied.days (되돌리기용 이전 값)"
  plan_month }o--o{ songs : "focusSongIds"
  plan_month }o--o{ routine : "habits[].routineId"
  plan_month }o--o{ issue : "issueTargets"
  plan_year }o--o{ songs : "goals[].songIds"
  plan_year }o--o{ performances : "goals[].eventIds"
  plan_identity }o--o{ songs : "dreamRoles[].songIds"
  journals }o--o{ daily_goals : "nextGoal 담기 (sourceId)"
  conditions }o--o| practices : "같은 날짜 (참조 없음, 날짜로 읽음)"
  skill_ratings }o--|| skill_registry : "skillKey (코드 상수)"
  issue }o--o{ skill_registry : "skillKeys"
```

엔티티 이름 대응: `score_point` = `scoreAnnotations` kind `score-point`, `score_point_run` = kind `score-point-run`, `issue`/`solution`/`issue_status` = `issues` kind `issue`/`solution`/`status`, `discovery`/`trial` = `discoveries` kind별, `plan_week`/`plan_day`/`plan_month`/`plan_year`/`plan_identity`/`routine`/`routine_change` = `practicePlans`(`plan_day` = 기존 `day:<날짜>` 하루 목표 행), `daily_goals` = `dailyGoals`, `skill_ratings` = `skillRatings`, `skill_registry` = 코드 상수(FR-X-18), `lesson_recording` = `lessons[].recordings[]`.

`practicePlans` `planner-prefs`(조절 기준, §3.4)는 다른 레코드를 가리키지 않아 그림에 없다. 습관 격자는 `conditions`·`practices`·루틴 목표·`week.restDays`를 날짜로 읽을 뿐 id 참조가 없다(`plan_month`의 `habits[].routineId`만 참조).

`journals`와 `conditions`는 다른 레코드를 id로 가리키지 않는다. 같은 날짜(`date`)로 그날 기록을 **읽어서** 모은다(00 §2: 세션 목록을 저장하지 않음).

---

## 3. 레코드 모양

### 3.1 재사용 (바꾸지 않음)

| 레코드 | 플래너가 읽는 필드 | 근거 |
|---|---|---|
| 녹음 (IDB + `vocal_media.metadata`) | `id`, `name`, `songId`, `recordedDate`, `created`, `durationSeconds`, `source`, `recordingCategory`, `occasion`, `rating`, `review`, `type`, `analysis` | asis/02 §3.2 |
| `analysis` | `v`, `confidence.{mrRemoved, aiSeparated, voiceOverMrDb, pitchConfidence}`, `metrics.{intonation, stability, vibrato, range, breath, phrases, pitchBands}` | asis/02 §3.3 |
| `lessons` | `id`, `date`, `startTime`, `status`, `teacher`(이름 텍스트), `songIds`, `songId`, `feedback`, `songFeedback`, `prepMemo`, `recordings` | asis/03 §3.4 |
| `dailyGoals` | `id`, `date`, `title`, `source:'personal'\|'homework'\|'recommendation'`, `sourceId`, `songId?`, `completed`, `routineId?`, `performance?` | asis/03 §3.2 |
| `practicePlans` routine·`monthly-vocal`·`skill-step`·`level-state` | 기존 그대로 | asis/03 §3.3 |
| `scoreAnnotations` kind `score-point-run` | `songId`, `date`, `results{[pointId]: 'kept'\|'missed'}`, `recordingId?` | `score-points-model.js:18` |

### 3.2 `practices[]` (확장)

기존 필드(asis/03 §3.1)는 그대로. 추가:

```ts
{
  segment?: {                         // 이 연습에서 다룬 구간 (FR-J-04)
    measures?: {from: number, to: number},   // 악보 마디, 1부터
    lyricLines?: number[],                    // 가사 줄 인덱스 (≤20)
    seconds?: {mediaId: string, start: number, end: number}  // 녹음 초
  },
  checklist?: {id: string, text: string /*≤80*/, done: boolean}[],   // ≤10
  pointIds?: string[],                // 다룬 지적 발생 id ('point:<uuid>'), ≤10
  mergedInto?: string,                // FR-X-08 합치기: 남긴 연습 행 id
  mergedFrom?: {manualMinutes?: number, minutes?: number,
                practiceTimeSource?: string, at: ms}   // 되돌리기용 원래 값
}
```

- 시간 규칙 영향: `mergedInto`가 있는 행은 `manualMinutes:0`이라 A=0. 필드 자체는 시간 계산에 쓰이지 않는다(`practice-time-model.js` 불변).
- 옛 앱: `writePractice`가 `Object.assign`으로 고쳐 모르는 필드를 보존한다(asis/03 §8.3). 옛 앱에서 합친 행의 분을 다시 고치면 그 값이 이긴다(사용자 의도).

### 3.3 `songs[].repertoire` (확장)

```ts
repertoire: {
  /* 기존: ownerId, status, kind, role, language, memo, skills{…}, originalKey, practiceKey,
     stageKey, transposeNote, keysAt, takeId */
  genre?: 'musical'|'kpop'|'pop'|'ballad'|'classical'|'jazz'|'other',
  genreText?: string,                 // other일 때 ≤20
  purpose?: string[],                 // 'audition'|'performance'|'lesson'|'skill'|'fun'|'skill:<skillKey>' ≤6
  targetEventIds?: string[]           // performances id ≤5
}
```

- `repertoire-model.js repertoire()`는 `{...previous, ...values}`라 옛 앱도 보존한다. `forOwner`는 `ownerId`가 다르면 `repertoire`를 통째로 빼므로 새 필드도 같이 빠진다(의도대로).
- 곡 레코드 전체 LWW 위험(asis/02 §7.1) — 플래너 데이터를 곡에 더 얹지 않는다. 이 세 필드만.

### 3.4 `practicePlans[]` (확장 — 새 kind/id)

**주 `week:<월요일>`** (기존 행에 필드 추가)

```ts
{
  id: 'week:<YMD 월요일>', period: 'week', date: YMD,   // 기존
  targetMinutes?: number,                                 // 기존 (주 목표 분)
  exerciseTargetMinutes?: number, songTargetMinutes?: number, targetCount?: number,
  focusSongIds?: string[],                                // ≤5
  homeworkTargets?: {assignmentId: string, times: number /*1–14*/}[],   // ≤10
  issueTargets?: {issueId: string, times: number}[],      // ≤3
  skillTargets?: {skillKey: string, text: string /*≤80*/}[],  // ≤5
  discoveriesTop3?: string[],                             // 'discovery:…' | 'sol:…' ≤3
  reflection?: {good?: string, hard?: string, next?: string},  // 합계 ≤1,000
  nextWeek?: string,                                      // ≤300
  restDays?: YMD[],                                       // 계획한 쉬는 날 ≤3 (FR-W-13)
  loadApplied?: {                                         // 조절 제안 적용 기록, 되돌리기용 (FR-W-11)
    at: ms, option: 'a'|'b',
    weekTarget?: {before: number|null, after: number},    // (b)일 때만
    days: {date: YMD, before: number|null, after: number}[]   // ≤7, `day:<date>.targetMinutes`
  }
}
```

**하루 `day:<YMD>`** (기존 행, 모양 그대로 — `{id, period:'day', date, targetMinutes}`). 조절 제안 적용(FR-W-11)이 이 형식으로만 쓴다.

**월 `month:<YYYY-MM>`** (신규 행, 같은 모양 규약)

```ts
{
  id: 'month:<YYYY-MM>', period: 'month', date: '<YYYY-MM>-01',
  keyGoal?: string /*≤200*/, focusSongIds?: string[] /*≤8*/,
  targetMinutes?: number, targetCount?: number,
  issueTargets?: {issueId: string, times: number}[],
  habits?: {id: string, kind: 'sleep'|'water'|'stretch'|'practice'|'rest'|'routine',
           title?: string /*≤40*/, target?: number, routineId?: string}[],  // ≤6 (FR-M-08)
  // target: sleep 시간(기본 7, 0.5 단위 4–12), water 잔(기본 8, 1–20), rest 주당 쉬는 날(기본 1, 0–3),
  //         practice는 1분 고정(D2), stretch·routine은 없음. routineId는 kind 'routine'만.
  // habits가 없으면 기본 5개(sleep·water·stretch·practice·rest)를 보이되 저장하지 않는다.
  reflection?: {good?: string, hard?: string, next?: string},   // 합계 ≤2,000
  nextMonth?: string /*≤300*/
}
```

**연 `year:<YYYY>`** (신규 행)

```ts
{
  id: 'year:<YYYY>', kind: 'year-goal', year: number,
  targetMinutes?: number,
  goals?: {id: string, title: string /*≤100*/, skillKeys?: string[], songIds?: string[],
           eventIds?: string[], measure?: {kind: 'minutes'|'count'|'skill', target?: number}}[],  // ≤10
  reflection?: {good?: string, hard?: string, next?: string}   // 합계 ≤2,000
}
```

**정체성 `identity`** (신규 행, 계정당 1개)

```ts
{
  id: 'identity', kind: 'identity',
  why?: string /*≤500*/, success?: string /*≤500*/,
  idealSingers?: {name: string /*≤40*/, why?: string /*≤200*/}[],  // ≤5
  strengths?: string[] /*각 ≤80, ≤8*/, weaknesses?: string[] /*각 ≤80, ≤8*/,
  dreamRoles?: {show: string /*≤60*/, role: string /*≤60*/, songIds?: string[]}[]   // ≤5
}
```

**조절 기준 `planner-prefs`** (신규 행, 계정당 1개 — FR-W-12)

```ts
{
  id: 'planner-prefs', kind: 'planner-prefs',
  load?: {
    lesson?: 'light'|'review'|'none',     // 기본 'light' (당일 0.5)
    rehearsal?: number,                   // 리허설 당일·전날 배율 0–1, 기본 0.5
    showBeforeDays?: 0|1|2|3,             // 목 아끼기 날 수, 기본 2
    showBefore?: number,                  // 목 아끼기 배율, 기본 0.3
    showDay?: number,                     // 공연·오디션 당일, 기본 0.2
    showAfter?: 'rest'|'light'|'none',    // 다음 날, 기본 'rest'
    light?: number,                       // 컨디션 light 배율, 기본 0.5
    cap?: number                          // 하루 상한 배율 1.2–2.0, 기본 1.5
  }                                        // 컨디션 rest·계획한 쉬는 날 = 0 고정(칸 없음)
}
```

- `settings`(통째 LWW, asis/01 R-6)에 두지 않고 결정적 id 한 행으로 둔다(기존 `daily-set-prefs`와 같은 방식). 행이 없으면 기본값을 읽고 저장하지 않는다.

- 읽는 쪽 안전: 기존 `practicePlans` 독자는 모두 `kind`/`period`/고정 id로 거른다(`student-home-model.js:55 target`, `goal-routines.js:34`, `growth-next-model.js:262`, `levels-model.js:132` 등). `period:'month'`, `kind:'year-goal'|'identity'|'planner-prefs'`는 어느 독자에도 걸리지 않는다.
- `practicePlans`는 `EDIT_BEATS_DELETE` 대상이다: 지운 계획을 다른 기기가 나중에 고치면 되살아난다(계획에는 허용, asis/01 F-8).

### 3.5 `scoreAnnotations` kind `score-point` = 지적 발생 (확장)

```ts
{
  id: 'point:<uuid>', kind: 'score-point',              // 기존
  text: string /*≤80, 기존 TEXT_MAX*/, created: ms, updated: ms,   // 기존
  songId?: string,                     // 기존 필수 → 선택으로 완화 (FR-L-02)
  measures?: {from: number, to: number},   // 기존 필수 → 선택
  scoreId?: string, lessonId?: string, tag?: 'path'|'pitch'|'breath'|'power'|'expression',
  retired?: ms, stay?: ms, fromMark?: string,           // 기존
  rank?: number,                       // 추가: 그 레슨 안의 순서 1..n
  severity?: 1|2|3|4|5,                // 추가: 주관 심각도 ("내 평가")
  issueId?: string                     // 추가: 'issue:<uuid>' (사용자 확인 후에만)
}
```

- 00 §2.2: 이전 안의 `solution`, `selfStatus`, `attempts`는 **두지 않는다**(문제·해결책·시도로 대체).
- 옛 앱: `isPoint`는 곡·마디가 없으면 false → 그 발생을 보이지 않는다(지우지도 않는다). `edit()`는 모르는 필드를 보존한다(`score-points-model.js:73-78`). `VzipScoreInk.valid()`는 false라 필기 레저가 건드리지 않는다(`score-points-model.js` 머리 주석).
- 숙제 연결은 **숙제 쪽 `assignments.pointId`에만** 저장한다(00 §2). 숙제를 만들 때 함께 쓰므로 기존 지적 레코드를 고치지 않는다. 지적 쪽의 "이 지적으로 만든 숙제"는 읽을 때 `pointId`로 역참조한다. `score-point`에 `assignmentId`는 두지 않는다.

### 3.6 `assignments[]` (확장), `performances[]` (확장)

```ts
assignments: { /* 기존 id, lessonId, lessonIds, title, status, songId, startDate, dueDate, created, doneAt?, source? */
  pointId?: string,                    // 'point:<uuid>'
  doneWhen?: {                         // 완료 조건 (FR-HW-07). 횟수는 week.homeworkTargets[].times
    minMinutes?: number,               // 세션당 최소 분 1–120 (없으면 1)
    songId?: string,                   // 없으면 숙제 songId
    measures?: {from: number, to: number},
    metric?: {key: 'intonation.meanAbsCents'|'intonation.within20'|'stability.wobbleCents',
              op: '<='|'>=', value: number},
    note?: string                      // ≤80, 앱이 판단할 수 없는 조건 → 항상 사용자에게 묻는다
  } }
performances: { /* 기존 id, ownerId, title, start, end, status, venue, company, role, casting, team, memo,
                   sessions[], songLinks[], assets[] */
  kind?: 'performance'|'audition'|'rehearsal'|'event' }   // 없으면 'performance'로 읽음
```

- `views-lessons.js` 숙제 편집은 필드를 하나씩 바꿔 모르는 필드를 보존한다(`:76-80`). 옛 앱은 `doneWhen`을 보존만 하고 판정하지 않는다(완료는 어차피 수동 체크). `repertoire-model.js performance()`는 `{...old, ...values}`로 보존한다.

### 3.7 `journals[]` (신규)

```ts
{
  id: 'journal:<YMD>', date: YMD,
  satisfaction?: 1|2|3|4|5,            // 하루 만족도 (연습·녹음 만족도와 별개)
  memo?: string,                       // ≤2,000 (00 §6)
  nextGoal?: string,                   // ≤200
  links?: {url: string /*≤500, https만*/, label?: string /*≤40*/}[],  // ≤5
  checklist?: {id: string, text: string /*≤80*/, done: boolean, tag?: 'condition'}[],  // ≤20
  created: ms
}
```

### 3.8 `conditions[]` (신규)

```ts
{
  id: 'condition:<YMD>:<'pre'|'post'|'day'>', date: YMD, phase: 'pre'|'post'|'day',
  throat?: 1|2|3|4|5,                  // 목 상태 (얼굴 5개; 단어는 voice-check RATINGS와 같음)
  sleepHours?: number /*0–24, 0.5 단위*/, sleepQuality?: 1|2|3|4|5,
  meal?: 'none'|'light'|'normal'|'heavy', mealHoursBefore?: number /*0–12*/,
  water?: number /*0–20 잔*/,          // 습관 '수분' (FR-C-09)
  stress?: 1|2|3|4|5, fatigue?: 1|2|3|4|5, dryness?: 1|2|3|4|5, voiceFatigue?: 1|2|3|4|5,
  tension?: {neck?: 0|1|2|3, jaw?: 0|1|2|3, tongue?: 0|1|2|3, shoulder?: 0|1|2|3},
  voiceUseYesterday?: 'low'|'normal'|'high', exerciseYesterdayMin?: number,
  humidity?: number /*0–100*/,
  warmup?: number /*0–120 분, 발성 워밍업*/,
  stretch?: boolean,                   // 습관 '스트레칭' — 했어요 true / 안 했어요 false / 없음
  rest?: boolean,                      // 습관 '휴식' — 오늘은 노래를 쉬는 날 true / 아니요 false / 없음
  keyFit?: 'low'|'ok'|'high',          // post만
  memo?: string,                       // ≤300 (00 §6)
  created: ms
}
```

- "최근 연습·휴식"은 저장하지 않는다(T로 계산 — P1).
- 습관 칸(`sleepHours`, `sleepQuality`, `water`, `stretch`, `warmup`, `rest`)은 모두 선택이다. 빠른 입력(얼굴 1탭)은 `throat`만 쓴다. 격자 빠른 기록(FR-M-09)은 `day` 레코드에 한 칸만 쓴다. 한 날의 습관 값은 `day` → `pre` → `post` 순서로 처음 있는 값(FR-C-09). `false`와 키 없음은 다르다(안 했어요 / 기록 없음).
- 이름 변경 메모: 이전 판의 `waterCups`·`warmupMin`은 이 판에서 `water`·`warmup`으로 바뀌었다(아직 코드·저장 데이터 없음).
- 보이스 체크 `selfRating`은 복사하지 않는다(FR-C-04, D5). 읽을 때 대신 보인다.

### 3.9 `discoveries[]` (신규)

```ts
// kind 'discovery' — 성공한 발성 감각
{
  id: 'discovery:<uuid>', kind: 'discovery', date: YMD, title: string /*≤60*/,
  mediaId?: string, start?: number, end?: number,      // 녹음 구간(초). 셋 다 있거나 셋 다 없음
  songId?: string, conditionId?: string,               // 'condition:<YMD>:<phase>'
  sense?: {breath?: string, resonance?: string, neckJawTongue?: string,
           posture?: string, vowel?: string, image?: string},   // 각 ≤200
  teacherCue?: string /*≤200*/, voiceMemoId?: string,  // 녹음 id
  scoreRef?: {songId: string, scoreId: string, page?: number, measures?: {from: number, to: number}},
  text?: string /*≤1,000*/, keywords?: string[] /*≤8, 각 ≤20*/,
  created: ms
}
// kind 'trial' — 재현·효과 시도 (추가 전용)
{
  id: 'trial:<targetId>:<시각36진수><난수4>', kind: 'trial',   // 예 trial:sol:…:lq3k9x2a7f3q
  target: string,                      // 'discovery:<uuid>' 또는 'sol:<uuid>'
  date: YMD, at: ms,
  result: 'works'|'partial'|'not-yet'|'no',
  songId?: string, mediaId?: string, note?: string /*≤200*/,
  created: ms
}
```

- id 끝부분 = `at`(ms)의 base36 + 임의 4글자(00 §2). 순번을 쓰지 않으므로 두 기기가 오프라인에서 같은 id를 만들지 않는다. `target`은 발성 감각 id 또는 해결책 id.

### 3.10 `skillRatings[]` (신규)

```ts
{
  id: 'skill:<skillKey>:<YMD>:<'self'|'teacher'>', skillKey: string, date: YMD,
  source: 'self'|'teacher', score: 1|2|3|4|5, note?: string /*≤200*/,
  created: ms
}
```

- `teacher`는 학생이 옮겨 적은 값이다. 선생님 계정·권한과 무관(CLAUDE.md §4-4).

### 3.11 `issues[]` (신규) — 00 §2.2

```ts
// kind 'issue' — 여러 레슨에 걸친 문제 하나
{
  id: 'issue:<uuid>', kind: 'issue', title: string /*≤80*/,
  skillKeys?: string[] /*≤3*/, songIds?: string[] /*≤10*/,
  mergedInto?: string,                 // 'issue:<uuid>' — 합치기 (지우지 않음)
  created: ms
}
// kind 'solution' — 해결책 (선생님 것 / 내 시도)
{
  id: 'sol:<uuid>', kind: 'solution', issueId: string,
  source: 'teacher'|'self', lessonId?: string, text: string /*≤500*/,
  created: ms
}
// kind 'status' — 상태 변경 이력 (추가 전용)
{
  id: 'ist:<issueId>:<at>', kind: 'status', issueId: string, at: ms,
  status: 'open'|'understanding'|'practicing'|'improving'|'stable'|'relapsed',
  note?: string /*≤200*/
}
```

- 문제 행에는 상태·최초/최근 지적일·횟수를 저장하지 않는다(계산 — FR-I-05, FR-I-07).
- `ist:` id는 `issueId` 안의 `:` 때문에 `ist:issue:<uuid>:<at>` 모양이 된다. 파싱은 마지막 `:` 뒤를 `at`으로.

### 3.12 payload 최상위 `appFloor` (신규 키)

```ts
appFloor?: {planner: number, at: ms}   // FR-X-02. 컬렉션이 아님 → 병합은 {...remote, ...local}
```

---

## 4. id 규칙과 병합

병합 엔진은 그대로다(`data-merge.js merge`): id 합집합, 같은 id면 `updatedAt`이 큰 **레코드 전체**가 이긴다, 삭제 표식은 이긴다(예외 `dailyGoals`·`practicePlans`는 삭제 뒤 편집이 이김).

| 레코드 | id | 결정적? | 병합 | 삭제 | 왜 이렇게 |
|---|---|---|---|---|---|
| journals | `journal:<YMD>` | 예 | 레코드 LWW | 묘비 이김 | 두 기기가 같은 날 일지를 따로 만들어도 한 행. 하루 단위라 동시 편집 범위가 작다 |
| conditions | `condition:<YMD>:<phase>` | 예 | LWW | 묘비 이김 | 하루·단계별로 쪼개 충돌 범위 최소 |
| discovery | `discovery:<uuid>` | 아니오 | LWW | 묘비 이김 | 한 사람이 한 기기에서 쓰는 글 |
| trial | `trial:<targetId>:<시각36진수><난수4>` | 아니오(시각+난수) | **추가 전용**(이미 저장한 행은 그 행의 결과·메모만 고침) | 묘비 이김 | 시도는 사건이다. 고치는 대신 새 행 → 두 기기의 시도가 모두 남고 재현율이 맞다 |
| skillRatings | `skill:<key>:<YMD>:<source>` | 예 | **추가 전용**(같은 날 같은 출처는 덮어씀) | 묘비 이김 | 날마다 다른 행이라 이력이 남고, 같은 날 다시 고른 값은 최신 하나 |
| issue | `issue:<uuid>` | 아니오 | LWW | 묘비 이김 | 제목·역량·곡만. 합치기는 `mergedInto` 한 칸 |
| solution | `sol:<uuid>` | 아니오 | LWW | 묘비 이김 | — |
| status | `ist:<issueId>:<at>` | 예(시각) | **추가 전용** | 묘비 이김 | 상태를 문제 행에 두면 두 기기의 변경 중 하나가 사라진다(R-4). 행을 쌓으면 둘 다 남고 최신이 현재 |
| `week:`/`month:`/`year:`/`identity` | 결정적 | 예 | LWW | 편집이 삭제를 이김 | 기존 `week:`/`day:` 규약(`student-home-model.js:202`) |
| `planner-prefs` | `planner-prefs` | 예 | LWW | 편집이 삭제를 이김 | 계정당 한 행, 드물게 고침. `settings` 통째 LWW를 피함 |
| score-point 추가 필드 | 기존 `point:<uuid>` | — | LWW | 묘비 이김 | 기존 레코드 |

**레코드 전체 LWW 위험과 대책** (asis/01 R-4)
- `week:` 행 하나에 목표·회고가 같이 있다. 두 기기가 같은 주의 다른 칸을 동시에 고치면 한쪽이 사라진다. 대책: 시트를 열 때의 행과 저장 직전 행을 비교해 다르면 "다른 기기에서 바뀌었어요 — 다시 불러올까요?"(FR-X-17, `planSnapshot` 방식). 시도·평가·상태처럼 자주 생기는 것은 추가 전용 행으로 뺐다.
- 곡 레코드는 더 얹지 않는다(3필드만).

**새 컬렉션과 옛 앱** (asis/01 R-3): 옛 `merge()`는 `COLLECTIONS` 밖의 `deleted[k]`를 버리고(`data-merge.js:54`), 모르는 최상위 키는 기기 값이 이긴다(`:19`). 그래서 등록 릴리스가 먼저다(09 M2).

---

## 5. 저장 위치

| 데이터 | 기기 | 서버 | 비고 |
|---|---|---|---|
| 신규 5컬렉션 + 확장 필드 | localStorage `vzip_account_v1:<owner>:vocal-zip_mvp_v1` | `vocal_data.payload` (계정당 1행) + `vocal_history` 사본 | 1단계는 payload(asis/01 §0) |
| 녹음 바이트 | IDB `vocalzip_media_v1[_account_<owner>]/recordings` (≤25MB) | R2 `u/<uid>/<id>/…` | 플래너는 id만 |
| 녹음 메타·분석 | 같은 IDB 레코드 | `vocal_media.metadata` | 플래너는 읽기만 |
| 입력 중 초안 | `vzip_field_draft_v1:<owner>:<entity>:<field>` (≤64KB) | 없음 | 저장 시 지움 |
| 기기 사본(이전 후) | IDB `vzip_device_backups_v1` | — | §7 |
| 겹침 "다른 연습" 표시 | localStorage `vzip_overlap_ok_v1:<owner>` (≤200쌍) | 없음 | 기기 편의 |
| 리포트·통계 | 없음(계산) | 없음 | P7 |
| (나중) 일지 행 테이블 | — | 새 테이블 + outbox | §6.4 기준선, 승인 |

플래너는 정산(`billing/`)을 읽지도 쓰지도 않는다(asis/01 §3.6).

---

## 6. 저장 예산

### 6.1 레코드당 크기 (추정, JSON 글자 수)

localStorage 비용 = 글자 × 2바이트(`core.js:113`). 서버 UTF-8은 영문 키 1바이트, 한글 3바이트. 아래 "보통"은 짧게 쓰는 사용자, "최대"는 글자 수 상한까지 쓴 경우.

| 레코드 | 고정부(키·id·숫자) | 글 보통 | 보통 합계 | 최대 |
|---|---|---|---|---|
| journal | 180 | 메모 150 + 목표 40 | ~370자 | ~2,900자 |
| condition (day, 빠른 입력) | 90 | 0 | ~90자 | — |
| condition (자세히) | 380 | 메모 40 | ~420자 | ~700자 |
| discovery | 300 | 감각·글 250 | ~550자 | ~2,800자 |
| trial | 140 | 20 | ~160자 | ~360자 |
| skillRating | 110 | 10 | ~120자 | ~310자 |
| issue | 160 | 제목 30 | ~190자 | ~400자 |
| solution | 150 | 80 | ~230자 | ~650자 |
| status | 110 | 0–30 | ~120자 | ~320자 |
| `week:` 확장분 | 300 | 회고 200 | ~500자 | ~1,900자 |
| `week:` `restDays`·`loadApplied` | 0–450 | 0 | ~150자 | ~600자 |
| `planner-prefs` | 250 | 0 | ~250자 | ~300자 |
| `assignments.doneWhen` | 60 | 조건 20 | ~80자 | ~250자 |
| `month:` | 400 | 300 | ~700자 | ~3,000자 |
| `year:` + `identity` | 800 | 1,200 | ~2,000자 | ~8,000자 |
| score-point 추가 필드 | 70 | 0 | ~70자 | — |
| practices 추가 필드 | 60 | 0–100 | ~60자 | ~1,200자 |

### 6.2 연간 (보통 사용자, 추정)

| 컬렉션 | 연간 개수 | 연간 글자 |
|---|---|---|
| journals | 250 | ~93K |
| conditions | 300 (day 250 빠른 + 자세히·pre/post 50) | ~44K |
| discoveries: discovery | 50 | ~28K |
| discoveries: trial | 300 (발견 150 + 해결책 150) | ~48K |
| skillRatings | 80 | ~10K |
| issues: issue | 30 | ~6K |
| issues: solution | 60 | ~14K |
| issues: status | 150 | ~18K |
| **신규 5컬렉션 합계** | | **~261K자 ≈ 260–320KB(UTF-8)** |
| 확장분(week 52·month 12·year/identity·score-point 150·practices 500) | | ~70K자 |

- 00 §6 목표 **신규 5컬렉션 보통 사용 ≤ 300KB/년**(약 260K자 추정): 보통 사용자는 경계에 가깝다. 가장 큰 몫은 일지 메모다. 한 기록 상한은 일지 본문 2,000자, 컨디션 메모 300자(§6.3).
- 최대로 쓰는 사용자(일지 365 × 2,000자)는 일지만 ~0.9MB/년으로 예산을 넘는다. 이것은 막지 않고 §6.4 전환 조건(00 §6)으로 관리한다.
- 비용은 크기뿐 아니라 **저장 1회마다 payload 전체 왕복 + 이력 1행**(asis/01 R-2)이다. 그래서 입력 중에는 저장하지 않는다(FR-X-16). 얼굴 탭처럼 작은 저장은 기존 0.9초 디바운스에 묶인다.

### 6.3 글자 수 제한 (입력 칸 + 모델 둘 다 검사)

| 칸 | 상한 |
|---|---|
| 일지 `memo` | 2,000 (00 §6) |
| 일지 `nextGoal` | 200 |
| 컨디션 `memo` | 300 (00 §6) |
| 발견 `text` / 감각 칸 각각 / `teacherCue` | 1,000 / 200 / 200 |
| 시도·상태·평가 `note` | 200 |
| 문제 `title` / 해결책 `text` | 80 / 500 |
| 지적 발생 `text` | 80 (기존) |
| 주 회고 합계 / `nextWeek` | 1,000 / 300 |
| 월·연 회고 합계 | 2,000 |
| 정체성 `why`·`success` | 각 500 |
| 체크리스트 항목 | 80 |
| 숙제 `doneWhen.note` | 80 |
| 월 `habits` / 주 `restDays` | 6개 / 3개 |

### 6.4 일지를 행 테이블로 옮기는 기준 (00 §6, asis/01 §0)

00 §6의 두 조건(1·2)과 2.0 조건(3) 중 하나면 해당 컬렉션의 행 테이블 + 오프라인 outbox 이전 PR을 **시작 제안**한다(서버 변경 → 소유자 승인):
1. payload 텍스트 > 2MB(`VZ.storageReport` 기준),
2. 한 컬렉션 > payload의 30%,
3. 2.0에서 선생님이 행 단위로 읽어야 함(payload는 일부만 공유할 수 없음).

이전 시 재사용: `sync/field-draft-outbox.js`(휴면), `supabase/proposals/*`. 새 테이블은 세션 제한 정책 루프(`device_session_contract.sql:257`)와 이력 트리거에 반드시 넣는다(asis/01 R-12). 내보내기 `recordsJson`에 명시적으로 추가한다.

---

## 7. localStorage·캐시·저장 공간 정리 계획

근거: asis/01 §7a. 목표: localStorage 전체 ≤ 2.5MB, `vzip_before_cloud_*` localStorage 0개.

| 키 (패턴) | 지금 | 옮길 곳 | 제한 | 원본 |
|---|---|---|---|---|
| `vzip_before_cloud_<ts>` | payload 전체 × 최대 5, 쓰기 실패 시 정리도 안 돎 | IDB `vzip_device_backups_v1` store `cloud` | 최근 2개 | 서버 `vocal_history`가 같은 역할 |
| `vzip_before_import_<ts>` | 무제한 | 같은 DB store `import` | 최근 1개 | — |
| `vzip_song_suggest_v2:<owner>:<mediaId>` (+v1) | 녹음당 ≤3–4KB, 축출 없음 | IDB `vzip_text_cache_v1` store `suggest` | LRU 200 | `vocal_song_texts` |
| `vzip_song_segment_v1:<owner>:<mediaId>@<start>` | 구간당 ≤1,600자 | 같은 DB store `segment` | LRU 200 | `vocal_song_texts` |
| `vzip_song_assignment_backup:…:<ts>` / `_last` | 무제한 | `vzip_device_backups_v1` store `songAssign` | 최근 3개 | — |
| `vzip_score_ink_v1:<owner>` | 필기 복구 사본 ≤2MB | IDB `vzip_device_backups_v1` store `ink` | 2MB, 4,000획(기존 상한 유지) | payload `scoreAnnotations` |
| 계정 분리 전 원본 `vocal-zip_mvp_v1`, 원본 IDB | 남아 있음 | **그대로 둠** | — | 정리는 `copyLegacy` 보완(8개 컬렉션 추가) 뒤 별도 승인 |
| `vzip_processing_log_v1` | 200행 | 그대로 | 200행 | — |
| 업로드·삭제 저널(`vzip_r2_*`, `vzip_media_*` 등) | 진행 중만 | 그대로 | 완료 시 정리(설계상) | — |

옮기기 규칙(FR-X-03): IDB 쓰기 → 다시 읽어 확인 → 그다음 localStorage 삭제. 어느 단계든 실패하면 localStorage를 그대로 둔다. IDB를 쓸 수 없는 브라우저(사생활 보호 모드 등)에서는 지금 동작을 유지하되 `before_cloud`를 1개로 줄이고 정리를 쓰기 앞으로 옮긴다.

캐시·목록 성능 규칙(00 §6, asis/02 §8.2)
- 플래너 화면은 `M.cached()`/`M.peek()`만 쓰고 `M.list()` 전체 조회를 새로 부르지 않는다.
- 녹음은 제목·날짜·길이 칩만. 파형·디코드·서명 URL 미리 받기 없음. 재생은 탭할 때 기존 미니 플레이어 하나(`M.stopAll`).
- 분석 값은 저장된 `analysis` 요약만 읽는다.

---

## 8. 00과의 정합성

00과의 정합성: 2026-11-30 점검에서 모두 반영됨.

- 숙제 ↔ 지적 연결이 양쪽에 있던 문제 → 00 §2: `assignments.pointId`에만 저장. `score-point.assignmentId` 삭제(§1, §2 ERD, §3.5).
- trial id의 순번 `<n>` 충돌 → 00 §2: `trial:<targetId>:<시각36진수><난수4>`(§3.9, §4).
- 숙제 출처 `source:'assignment'` → 00 §2: 기존 값 `'homework'`(§1, §3.1).
- 문제의 "상태" → 00 §2.2: 최신 `status` 행. 문제 행에 상태 필드 없음(§3.11).
- V5 "새 최상위 목록 금지" → 00 §2 메모의 의도된 예외(새 컬렉션 정확히 5개).
- 저장 예산 → 00 §6: 보통 사용 ≤300KB/년(약 260K자), 일지 2,000자·컨디션 메모 300자, 전환 조건은 §6.4(§6.2).
- 소유자 추가 2차(00 §2.3) → 새 컬렉션 없음. `assignments.doneWhen`, `week.restDays`·`loadApplied`, `month.habits[].kind`·`target`, `practicePlans` kind `planner-prefs`, `conditions` `water`·`stretch`·`warmup`·`rest`(§3.4, §3.6, §3.8). 추가분은 연 수 KB라 §6.2 합계를 바꾸지 않는다.
