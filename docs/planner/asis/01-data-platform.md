# Phase 0 AS-IS — 01. 데이터 플랫폼 (저장·동기화·서버·권한)

작성일: 2026-11-30 · 브랜치 `docs-planner-phase0` · 읽기 전용 분석 (코드·DB·운영 데이터 변경 없음)

표기
- **[코드]**: 이 저장소의 코드에서 직접 확인.
- **[문서]**: 문서에만 적혀 있음. 코드로 확인하지 못함.
- **[추정]**: 코드로부터 계산·추론. 실제 계정 데이터로 측정하지 않음.
- 실기기(iPhone/iPad)와 운영 Supabase·R2는 이번 분석에서 접속하지 않았다. "동작한다"는 표현은 모두 코드 경로 기준이다.

이미 정리된 문서는 다시 쓰지 않고 인용한다. 데이터 구조의 기본 표는 `docs/audit/2026-11-07-current-state.md` §3에 있다. 이 문서는 그 뒤로 바뀐 점과 플래너 설계에 필요한 사항만 다룬다.

---

## 0. 결론 요약: 플래너 엔터티는 어디에 둘까

**권고: 1단계는 `vocal_data.payload` 안에 새 컬렉션으로 둔다. 다만 아래 선행 조건을 먼저 처리한다. 일지(journal) 본문만 "이전 가능한 설계 + 크기 예산 + 이전 기준선"을 붙여 둔다.**

| 엔터티 | 권고 위치 | 레코드 수 (연간, 추정) | 이유 |
|---|---|---|---|
| 연간 목표·정체성 (annual goal) | payload 새 컬렉션 | 1~5 | 작고 거의 바뀌지 않는다. 오프라인에서도 읽어야 한다. |
| 월간·주간 계획 (monthly/weekly plan) | payload 새 컬렉션. id는 `month:YYYY-MM`, `week:<월요일>`처럼 결정적으로 만든다 | 12 + 52 | 이미 `practicePlans {id:'week:…', period:'week', targetMinutes}`라는 선례가 있다(`app/student-home-model.js:202-210`). 결정적 id라서 두 기기가 같은 행을 쓴다. |
| 컨디션 (condition) | payload 새 컬렉션. id는 `condition:YYYY-MM-DD` | ≤365 × ~0.3KB ≈ 0.1MB | 작은 숫자·태그 위주라 크기 부담이 작다. |
| 발견 (discovery, 성공 발성 감각) | payload 새 컬렉션. 미디어는 id로만 참조한다 | 50~200 × ~1KB | 녹음 링크와 짧은 글이다. 미디어 바이트는 절대 넣지 않는다. |
| 기술 평가 (skill assessment) | payload 새 컬렉션. 자동 측정값은 저장하지 않고 계산한다 | 12 × 5영역 | 자동 측정은 이미 `levels-model`·`vocal_media.metadata.analysis`에 있다. 사람의 평가(자기·선생님)만 저장한다. |
| 캘린더 일정 (calendar event) | payload 새 컬렉션. 단, 레슨과 공연은 기존 레코드를 그대로 쓴다 | 수십 | 레슨(`lessons`)과 공연(`performances.sessions`)이 이미 일정 역할을 한다. 이 둘과 중복 저장하지 않는다. |
| **일지 (journal)** | **1단계는 payload. 레코드당 본문 상한을 둔다(예: 4,000자). 다음 기준을 넘으면 Supabase 행 테이블로 옮긴다** | ≤365 × 1~4KB ≈ 0.4~1.5MB/년 | 가장 크고 가장 민감하며, 2.0에서 선생님과 선택 공유할 후보다. 테이블로 옮기려면 오프라인 행 동기화(outbox)라는 새 인프라가 필요한데, 이 인프라는 아직 없다(§1 F-17). |

**왜 지금은 테이블보다 payload인가 [코드]**
- 지금 앱에는 "행 단위 테이블 + 오프라인 큐"로 사용자 기록을 동기화하는 경로가 없다. payload 외의 테이블(`vocal_media`, `vocal_song_texts`)은 온라인일 때만 쓴다.
  - 필드 초안 outbox(`sync/field-draft-outbox.js`)는 "Not loaded by the application yet"이다.
  - 서버 쪽 표는 `supabase/proposals/`에만 있다.
- payload에 두면 다음이 자동으로 따라온다:
  - 저장: `VZ.change`
  - 시각 표시: `updatedAt`
  - 삭제 표식: `deleted`/`deletedAt`
  - 병합: `data-merge.js`
  - 서버 이력: `vocal_history`
  - 내보내기: `records:clone(db)`, `app/data-export.js:118`
  - 계정 분리: `account-scope`
  - 세션 가드: 제한 정책(restrictive policy)
- 새 테이블을 만들면 위 항목을 모두 새로 만들어야 하고, 운영 DB 마이그레이션 승인도 필요하다.

**payload에 둘 때 반드시 먼저 해야 할 것 (선행 PR 후보)**
1. **localStorage 압박 해소**(§7a). iPad "저장 공간 가득" 사고의 주원인 후보들이다.
   - `vzip_before_cloud_*`: 전체 사본 5개
   - 계정 분리 전의 원본 `vocal-zip_mvp_v1`
   - `vzip_song_suggest_v2:*`, `vzip_song_segment_v1:*`: 녹음마다 최대 1,600자 캐시
   - `vzip_before_import_*`: 정리되지 않는 사본
   - 필기 복구 사본: 최대 2MB

   이것을 먼저 줄이거나 IndexedDB로 옮기지 않으면, 새 컬렉션이 저장 실패를 앞당긴다.
2. **새 컬렉션 등록을 쓰기보다 먼저 배포한다(2단계 배포).**
   - `core.js` ARRAYS, `data-merge.js` COLLECTIONS, `account-scope.js` 이전 목록, `storage.js` SECTION에 등록한다.
   - 이유: 옛 클라이언트의 `merge()`는 모르는 컬렉션의 삭제 표식을 지우고(`data-merge.js:54` `out.deleted = deleted`), 모르는 최상위 키는 자기 기기 값으로 덮어쓴다(`out={...b,...a}`, `:19`). §7 R-3 참고.
3. **필드 단위 충돌을 피하는 레코드 설계.** 병합은 레코드 전체를 `updatedAt` 기준 LWW로 고른다. 그래서 다음을 지킨다.
   - 여러 기기에서 동시에 고칠 수 있는 큰 레코드를 만들지 않는다.
   - "변경 기록을 별도 행으로 추가만 하는" 패턴을 쓴다(`routine-change`, `app/goal-routines.js:5-10, 106-109`).
   - 하루·주·월 단위로 쪼갠 결정적 id를 쓴다.

**테이블로 옮기는 기준선 (일지 등)**: 다음 중 하나를 만족하면 해당 엔터티를 행 테이블과 오프라인 outbox로 옮기는 PR을 시작한다.
- payload 텍스트가 2MB를 넘는다(`VZ.storageReport` 기준).
- 엔터티 하나가 payload의 30%를 넘는다.
- 2.0에서 선생님이 행 단위로 읽어야 한다(RLS 공유). payload는 한 사람 한 행이라 일부만 공유할 수 없다(§5).

---

## 1. 범위

**포함**
- `vocal-zip_mvp_v1` payload 전체 모양: 모든 최상위 컬렉션과 레코드 필드
- 저장(`VZ.change`), 계정 분리(`app/account-scope.js`)
- 동기화(`cloud-sync.js`): CAS, 삭제 표식, `vocal_history`와 정리, 스냅샷 브리지, 기기 세션, 로컬 초안과 outbox
- Supabase
  - 테이블과 RLS: `supabase/migrations`, `supabase/proposals`, `billing/migrations`
  - edge function, `vocal_media`, `vocal_analysis_jobs`, `vzip_push_subscriptions`, 곡 텍스트 테이블, STT 사용량
- 미디어: IndexedDB `vocalzip_media_v1`, R2 Worker API 중 앱이 쓰는 부분
- 레슨비 정산 `billing/`
- 권한과 공유(`app/share-links.js`)
- 스키마 변경 방식
- (추가 요청) 저장·캐시·성능 예산, 유지·통합·개선·제거 분류, 데이터 라이프사이클

**제외**: 화면 UX, 분석 알고리즘의 정확도, 실기기 동작

**참고 문서 (중복 서술 안 함)**
- `docs/audit/2026-11-07-current-state.md` §3~5
- `docs/audit/2026-11-07-risks-and-test-plan.md`
- `docs/product/DATA_CONTRACTS_AND_V2_EXTENSIBILITY_DRAFT.md` §1·6·7
- `docs/product/PRODUCT_DECISIONS_V1_2_2026-11-07.md` D04·D20~D24
- `docs/planning/PRACTICE_TIME_CONTRACT.md`
- `docs/planning/GOAL_HOMEWORK_INTEGRITY_2026-11-09.md`
- `docs/planning/STUDENT_1_0_EXECUTION_STATUS.md`
- `docs/planning/LOCAL_DRAFT_OUTBOX.md`, `FIELD_DRAFT_CONTRACT.md`

**2026-11-07 감사 이후 바뀐 점 [코드]**
- payload 최상위 컬렉션이 7개에서 15개로 늘었다.
- 삭제 표식 상한(5000)이 없어져 무제한으로 쌓인다.
- `deletedAt{at,seen}`가 생겼다.
- 계정 분리 저장(`vzip_account_v1:<owner>:`)과 2세션 계약이 켜져 있다(`account-config.js:2`).
- 영구 레슨 삭제 RPC와 `vzip_push_subscriptions`가 추가됐다.

---

## 2. 기능별 현황 표

| # | 기능 | 상태 | 근거(파일:함수) | 비고 |
|---|---|---|---|---|
| F-1 | 로컬 단일 JSON 저장 `vocal-zip_mvp_v1` | 구현 완료 | `app/core.js:6 KEY`, `:12 read`, `:87 VZ.change` | 스키마 버전 없음. 빠진 배열만 `[]`로 채운다. |
| F-2 | 변경 레코드 `updatedAt` 표시, 삭제 id 기록 | 구현 완료 | `app/core.js:48 stampedText` | ARRAYS 15개만 대상이다. 그 밖의 키(`settings` 등)는 통째로 저장하고 시각을 남기지 않는다. |
| F-3 | 저장 실패 시 롤백·안내 | 구현 완료 | `app/core.js:99-105`, `:119 saveFailed`, `:111 VZ.storageReport` | 가득 참과 기타 실패를 구분하고 가장 큰 키를 표시한다. |
| F-4 | 계정 분리 localStorage·IDB | 구현 완료 (플래그 켜짐) | `app/account-scope.js`, `account-config.js:2 VZIP_DEVICE_SESSIONS_ENABLED=true` | 키 `vzip_account_v1:<owner>:…`, IDB `vocalzip_media_v1_account_<owner>`. 원본(계정 분리 전) 데이터는 지우지 않는다. |
| F-5 | 계정 분리 전 데이터 가져오기 | 부분 구현 | `app/account-scope.js:59 copyLegacy` | **7개 컬렉션만** 복사한다. `dailyGoals`, `practicePlans` 등 8개는 빠진다. |
| F-6 | 클라우드 전체 동기화 (`vocal_data.payload`) | 구현 완료 | `cloud-sync.js:257 sync`, `:53 remoteData` | 매 저장 0.9초 뒤 전체 payload를 읽고, 병합하고, 전체 payload를 쓴다(`cloud-sync.js:1279`). |
| F-7 | CAS (조건부 쓰기) | 구현 완료 | `cloud-sync.js:97 sameVersion`, `:99 nextVersion`, `:292-305` | 버전 토큰은 `updated_at`. 최대 5회 재시도한다. 첫 저장은 `ignoreDuplicates` upsert. |
| F-8 | 병합 규칙 (id별 LWW, 삭제 표식) | 구현 완료 | `data-merge.js:17 merge` | 레코드 전체 LWW, 필드 병합 없음. `dailyGoals`, `practicePlans`만 "삭제 뒤에 한 편집"이 이긴다(`:13 EDIT_BEATS_DELETE`). |
| F-9 | 미디어 삭제 시 참조 정리 | 구현 완료 | `data-merge.js:63 unlinkMedia` | 텍스트·시간은 남기고 링크만 뺀다. |
| F-10 | 레슨 삭제 시 숙제 연결 정리 | 구현 완료 | `data-merge.js:103 deleteLesson`, `:93 unlinkLessons` | 숙제의 `lessonIds`만 정리한다. 숙제 자체는 남는다. |
| F-11 | 덮어쓰기 전 기기 사본 | 구현 완료 (개선 필요) | `cloud-sync.js:66 snapshot` | `vzip_before_cloud_<ts>` 전체 사본을 **최근 5개** localStorage에 둔다. 공간 압박의 주원인 후보(§7a). |
| F-12 | 서버 이력 `vocal_history` | 구현됨 [코드] / 운영 적용 [문서] | `supabase/migrations/20261106_keep_history.sql` | 저장할 때마다 **payload 전체를 한 행으로** 남긴다. 3일은 전부, 30일까지는 시간별, 그 뒤는 일별로 영구 보관한다. |
| F-13 | 영구 레슨 삭제와 이력 비식별화 | 구현됨 [코드] | `20261114_permanent_lesson_delete.sql:146 vzip_delete_lesson` | 이력 행을 100개씩 훑어 payload 안의 레슨을 지운다. 다른 엔터티에는 이런 경로가 없다. |
| F-14 | 기기 세션 2개 제한 | 구현 완료 [코드], 운영 반영 [문서] | `20261112_device_session_contract.sql`, `app/device-sessions.js` | 앱 테이블 8개에 제한 정책을 건다(`:252-270`). 운영 반영은 `STUDENT_1_0_EXECUTION_STATUS.md:175`. |
| F-15 | 스냅샷 revision 브리지 | 미구현 (휴면) | `cloud-sync.js:101 snapshotBridge`, `sync/snapshot-transport.js`, `supabase/proposals/20261113_*` | `VZIP_SNAPSHOT_REVISION_ENABLED=false`. 운영 DB에 열·RPC가 없다[문서]. |
| F-16 | 입력 필드 로컬 초안 | 구현 완료 (로컬 전용) | `app/field-draft-local.js` | 키 `vzip_field_draft_v1:<owner>:<entity>:<field>`, 최대 64KB. |
| F-17 | 서버 필드 초안·outbox | 미구현 (소스만) | `sync/field-draft-outbox.js` ("Not loaded"), `supabase/proposals/20261114_field_drafts.sql` | `memo`, `prepMemo`, `feedback` 필드만 대상이다. |
| F-18 | 미디어 IDB `vocalzip_media_v1/recordings` | 구현 완료 | `app/media.js:16 tx` | 25MB 이하는 기기에 보관(`LOCAL_LIMIT`). 계정별 DB 이름을 쓴다. |
| F-19 | 미디어 메타 `vocal_media` (행 단위) | 구현 완료 | `cloud-sync.js:375 importMedia`, `worker/analysis-worker.mjs:392` | 사용자 기록 중 유일한 행 단위 테이블이다. 분석 결과(`metadata.analysis`)는 서버 워커가 쓴다. |
| F-20 | R2 미디어 | 구현 완료 [코드], 운영 [문서] | `r2-storage.js`, `r2-worker/src/index.js` | 키 `u/<uid>/<mediaId>/original.<ext>`. **사용자별 용량 상한 없음.** |
| F-21 | 개별 녹음 공유 링크 | 구현 완료 | `app/share-links.js`, `r2-worker/src/index.js:207-209, 372-` | R2 객체 `shares/<sha256>`. 로그인 없이 재생. 기한과 회수 가능. |
| F-22 | 레슨비 정산 별도 원장 | 구현 완료 | `billing/*`, `billing/migrations/20261104_billing_cloud.sql` | `vocal_billing_documents` 한 행, `vocal_billing_save` RPC(revision). 앱 payload와 별개다. |
| F-23 | 곡 텍스트 클라우드 | 구현 완료 | `20261106_song_text_cloud_sync.sql`, `cloud-sync.js:1046 songTextTable` | 본인 행 RLS 4개. 삭제는 `deleted_at` 표식. |
| F-24 | STT 사용량 | 구현 완료 (상한 제거됨) | `20261108_vzip_song_stt_no_limit_usage.sql`, `20261113_ai_owner_only.sql`, `20261115_auto_stt_budget.sql` | 앱 측 STT는 소유자 전용 + 횟수만 센다. 자동 STT는 월 예산 원장이 있다. |
| F-25 | 서버 분석 큐 | 구현 완료 [코드] | `20261109_server_analysis_jobs.sql`, `worker/analysis-worker.mjs` | 워커가 `vocal_data.payload` 전체를 **읽는다**(`:229`). 쓰지는 않는다. |
| F-26 | Web Push 구독 | 구현됨 [코드], 운영 적용은 승인 필요 [문서] | `20261123_push_subscriptions.sql` | 실제 테이블명은 `vzip_push_subscriptions`. **세션 제한 정책 목록에 없다.** |
| F-27 | 기록 JSON 내보내기·불러오기 | 구현 완료 | `app/data-export.js:107 recordsJson`, `:464-470` | payload 전체를 내보낸다. 불러올 때 `vzip_before_import_<ts>` 사본을 남기고 **지우지 않는다.** |
| F-28 | 선생님·다중 사용자 접근 | 미구현 | grep 결과 `teacherId`·`studentId`·`groupId` 0건 | `lessons.teacher`는 이름 텍스트일 뿐이다. 남의 행을 읽는 RLS는 없다. |
| F-29 | 실시간 반영 | 부분 구현 | `cloud-sync.js:1098 vzipAnalysisLive` | `vocal_media`와 작업 큐만 구독한다. `vocal_data`는 다음 동기화 때 반영된다. |
| F-30 | 앱 기록 공간 화면 | 구현 완료 (읽기 전용) | `app/storage.js:37 VZ.appStorageHtml` | 키별·섹션별 크기를 보여 준다. 지우는 기능은 없다. |

---

## 3. 데이터 구조

### 3.1 저장 위치 지도 [코드]

```
기기 (iPhone/iPad Safari 한 출처 origin)
 ├─ localStorage (origin 전체 약 5MB, 문자 수×2 바이트로 계산: app/core.js:113)
 │   ├─ vzip_account_v1:<owner>:vocal-zip_mvp_v1   ← 앱 기록 payload (계정 분리)
 │   ├─ vocal-zip_mvp_v1                            ← 계정 분리 전 원본. 남아 있음. legacy.html이 여전히 씀
 │   ├─ vzip_account_v1:<owner>:vzip_before_cloud_<ts> × 최대 5  ← payload 전체 사본
 │   └─ … 캐시·저널 키 70여 종 (§7a 표)
 ├─ IndexedDB
 │   ├─ vocalzip_media_v1[_account_<owner>] / recordings  (녹음 Blob/ArrayBuffer + 메타)
 │   ├─ …_practice (노래 연습실 iframe 녹음), vocalzip_cache_v1/lists, vocalzip_billing_v1[_account_]/…
 │   └─ vocalzip_precision_v1, vzip_score_pictures_v1, vocalzip_voice_path_v1[_account_], vzip_share_inbox_v1, vzip_stream_sessions_v1
 └─ Cache Storage: vzip-shell-v1 (앱 셸, share-worker.js)
서버
 ├─ Supabase Postgres: vocal_data(user_id PK, payload jsonb, updated_at) ← 계정당 1행
 │   vocal_media(id, user_id, metadata jsonb, updated_at) ← 녹음당 1행
 │   vocal_history, vocal_song_texts, vocal_analysis_jobs, vocal_billing_documents, vzip_* (세션·STT·푸시·가드)
 ├─ Supabase Storage: vocal-recordings (옛 미디어, 50MiB 초과는 24MiB 조각)
 └─ Cloudflare R2: vocalzip-media (u/<uid>/…, shares/…, share-index/…)
```

### 3.2 `vocal-zip_mvp_v1` = `vocal_data.payload` 최상위 키 [코드]

목록의 근거:
- `app/core.js:7 ARRAYS`와 `data-merge.js:12 COLLECTIONS`는 같은 15개다.
- `settings`, `deleted`, `deletedAt`이 더해진다.
- 쓰는 곳은 `grep "\.(push|unshift)\("` 결과다.

| 키 | 레코드 필드 (확인된 것) | 주로 쓰는 곳 | 비고 |
|---|---|---|---|
| `categories` | `{id,name,items[]}` | `app/views-main.js`, `views-more.js`, `guided-practice.js`, `inline-category.js`(미로딩) | 기본값 3개(`core.js:8`) |
| `songs` | `{id,title,show,created,aliases[],lyrics,translation,scores[{id,r2Key,mrSync,…}],repertoire{ownerId,status,skills{lyrics,melody,breathing,expression,overall:1-5},…keys,memo,takeId}}` | `core.js VZ.addSong`, `views-main.js`, `repertoire-model.js:11` | 서버 SQL이 `payload->'songs'`의 `lyrics`·`translation`을 읽는다(§3.4) |
| `lessons` | `{id,date,startTime,endTime,place,teacher(텍스트),songId,songIds[],prepMemo,status:scheduled/done/cancelled,feedback,recordings[{id,note}],songFeedback{},billingDeductionId,importedFrom}` | `views-lessons.js`, `billing-lessons.js` (id `bill-<deductionId>`) | 서버 SQL과 정산이 `payload->'lessons'`를 읽는다 |
| `assignments` | `{id,lessonId,lessonIds[],title,status,songId,startDate,dueDate,created}` | `views-lessons.js`, `lesson-ai-model.js` | |
| `practices` | 아래 레코드 예시 참고 | `views-main.js:147`, `practice-set-model.js`, `daily-set-model.js`, `goal-routines.js:224`, `voice-check.js:328`, `practice-room-model.js:47`, `import-hub.js` | 시간 규칙은 `PRACTICE_TIME_CONTRACT.md`. 세트 항목의 `measures`가 기본기 단계의 원천이다 |
| `comparisonReports` | `{id,created,firstId,secondId,notes,goal,kind?('listen-verdict'),firstName,secondName,song,songId,measures{first,second}…}` | `listen-session.js`, `listen-verdict.js`, `vocal-lab.js`, `song-vocal-growth.js` | 측정 스냅샷을 담아 크기가 커질 수 있다[추정] |
| `performances` | `{id,ownerId,title,start,end,status,venue,company,role,casting,team,memo,sessions[{id,date,time,number,role,memo,appeared}],songLinks[],assets[]}` | `repertoire.js`, `repertoire-model.js:22` | 업로드 전에 `forOwner`로 걸러진다 |
| `dailyGoals` | `{id,date,title,source:'personal'/'homework'/'recommendation',sourceId,routineId,routine,songId,completed,order,created,recommendation?}` | `goal-routines.js:56 dayGoal`, `next-practice.js`, `monthly-practice-plans.js:93`, `lesson-ai-model.js:15`, `practice-review.js`, `practice-room-model.js:59` | 루틴의 날짜별 id는 `<routineId>:<date>`(`goal-routines.js:54`) |
| `practicePlans` | **여러 종류를 `kind`/`period`로 구분하는 통** (아래 표) | 9개 파일 | 플래너 계획의 선례이자 혼잡 지점 |
| `videoFeedback` | `{id:'<exerciseKey>:<videoId>',exerciseKey,videoId,verdict,created}` | `guided-practice.js:149` | |
| `scoreAnnotations` | 필기 획 `{version,id,ownerId,songId,scoreId,r2Key,pdfHash,page,color,createdAt,tool,width,opacity,points[[x,y,p]…≤2048],note?,mark?}`, 메모, 그림 참조, `score-point`, `marker-preset` | `score-ink-model.js:2-25`, `score-points.js:91`, `score-ink-settings.js:38` | 바꾸지 않고 새 id로 교체하는 레코드. **payload 크기를 가장 크게 키울 후보**다(필기 점 배열)[추정] |
| `monthlyGrowthReports` / `monthlyAiReports` / `overallAiReports` | 월·전체 리포트 행(텍스트) | `monthly-growth.js:150,347`, `overall-growth-ui.js:316` | AI 문장이 쌓인다 |
| `vocalPlanReports` | `{id,…,measurement{beforeIds[],afterIds[]}}` | `plan-outcome-ui.js:95` | 미디어 삭제 시 id가 정리된다(`data-merge.js:77`) |
| `settings` | `{dailyTargetMinutes, growthTargets{}, voiceCheck{}}` | `views-more.js:417`, `overall-growth-ui.js:147`, `voice-check.js:39` | **추적하지 않는 키.** 병합 시 객체 전체를 기기 쪽이 덮는다(§5.3) |
| `deleted` | `{<컬렉션>:[id…], media:[id…], billingLessonLinks:[…]}` | `core.js:69-71`, `data-merge.js` | **상한 없이 쌓인다** |
| `deletedAt` | `{<컬렉션>:{<id>:{at,seen}}}` | `core.js:75-76` | 삭제와 편집 순서 판정에 쓴다 |

`practices` 레코드 예시 (`views-main.js:147`):

```
{id,date,minutes,manualMinutes,practiceTimeSource:'manual'|'unconfirmed'|'voice-check'|'recording',
 mediaSeconds,mediaIds[],practiceMode:'song'|'training',technique[],songId,categoryId,categoryLabel,
 detail,detail2,rating,memo,completed[],assignmentReps{},assignmentNotes{},created,
 practiceSetId?,dailySet{items[{…,measures[{area,kind,value,unit}]}]}?,practiceRoom{…,audioIds[]}?}
```

**`practicePlans` 안의 종류 [코드]**

| 판별값 | id 규칙 | 의미 | 근거 |
|---|---|---|---|
| `period:'day'` / `'week'` | `day:YYYY-MM-DD`, `week:<월요일>` | 하루·주 목표 시간 `{targetMinutes}` | `student-home-model.js:55, 202-210` |
| `kind:'routine'` | `routine:<uuid>`, `routine:hw:<assignmentId>:<date>` | N일 반복 목표 `{title,days,startDate,endDate,archived,changes[],source,sourceId,songId}` | `goal-routines.js:89-97` |
| `kind:'routine-change'` | `<routineId>~<kind>~<at>` | 루틴 변경. 추가만 하고 고치지 않는다 | `goal-routines.js:106-109` |
| `kind:'monthly-vocal'` | uid | 월간 성장에서 만든 곡 연습 계획 `{sourceMonth,songId,metric,segmentStart,segmentEnd,minutes,days,reviewRecordingId,startDate,archived}` | `monthly-practice-plans.js:89` |
| `kind:'level-state'` | `level-state` | 큰 단계 도달 기록 `{level,reached{},first{},rangeBase}` | `levels-model.js:551-559` |
| `kind:'skill-step'` | `skill-step:<area>:<step>` | 기본기 단계 획득. 한 번 저장하면 바꾸지 않는다 `{area,step,earned,days}`. 영역은 breath·pitch·sustain·path·range·high·vibrato·rhythm | `levels-model.js:184-255, 534` |
| `kind:'daily-set-prefs'` | `daily-set-prefs` | 오늘의 연습 세트 설정 | `daily-set-model.js:64` |
| `practice-set-template` 등 | | 연습 세트 템플릿 | `practice-set-model.js:107,151` |
| `record-handoff`, `song-check-ok` | 고정 id | 기기 간 녹음 넘기기 상태, 곡 확인 | `record-handoff.js:32`, `song-check.js:65` |
| `period:'ai-review'`, `'ai-exercise'`, `'vocal-growth-ai'` | uid | AI 제안 저장 | `practice-review.js:29`, `vocal-lab.js:970,1230` |

→ 플래너의 "주간 목표 시간", "반복 목표", "기술 단계"가 이미 이 통 안에 흩어져 있다. 새 계획 엔터티를 여기에 더 넣으면 읽는 쪽(`student-home-model.js:167` 등)이 `kind`를 걸러야 하는 부담이 커진다. 크기 보고서(`storage.js` SECTION)에서도 따로 구분되지 않는다.

### 3.3 IndexedDB 미디어 레코드 [코드]

DB와 저장소: `vocalzip_media_v1` (계정 분리 시 `_account_<owner>`) / `recordings` (keyPath `id`)

```
{id,name,nameMode,autoName,blob|bytes,type,song,songId,created,recordedDate,dateSource,source,
 durationSeconds,waveform,review,rating,occasion,recordingCategory,originalMedia,audioExtraction,
 analysis?,cloud?,storageProvider?,r2Key?,local?,pendingUpload?,accountOwner?}
```

- 클라우드 사본은 `vocal_media.metadata`에 같은 이름으로 들어간다(`cloud-sync.js:409 baseMetadata`).
- 기기에서 고친 메타는 허용된 필드만 patch로 보낸다(`cloud-sync.js:334 EDITABLE`).

### 3.4 Supabase 객체 [코드: SQL 소스 / 운영 적용 여부는 문서]

| 객체 | 정의 | 권한·RLS | 비고 |
|---|---|---|---|
| `vocal_data(user_id PK, payload jsonb, updated_at)` | **저장소에 DDL 없음**. CI 대역 `supabase/tests/app-tables.sql:2` | 대역: own-row FOR ALL. 세션 제한 정책(`device_session_contract.sql:252`) | 운영 DDL·RLS는 미확인(2026-11-07 감사와 같음) |
| `vocal_media(id PK, user_id, metadata, updated_at)` | DDL 없음. 대역 `:3` | 같음 | insert 트리거가 분석 작업을 쌓는다 |
| `vocal_history(id, user_id, source, row_id, op, data, at)` | `20261106_keep_history.sql` | 본인 select만. 삭제 레슨 숨김 정책(`permanent_lesson_delete.sql:133`) | 트리거 대상은 `vocal_data`, `vocal_media`, `vocal_billing_documents`. 5% 확률로 `vocal_history_trim`을 실행한다 |
| `vocal_song_texts(user_id, kind, record_id, transcript≤1600, source, deleted_at, updated_at)` | `20261106_song_text_*` | own-row 4개 | kind는 reference 또는 recognition |
| `vocal_analysis_jobs` | `20261109_*`, `20261110_retry_*`, `20261111_recheck_*` | 본인 select만 | 워커가 RLS를 우회해 쓴다 |
| `vzip_song_stt_quota`, `vzip_auto_stt_budget`, `vzip_auto_stt_ledger`, `vzip_ai_owner_policy` | STT·AI 마이그레이션 | 앱 접근 없음. RPC로만 | STT 사용량 |
| `vzip_account_session_state`, `vzip_device_sessions` (+ rollout) | `20261112_device_session_contract.sql` | 접근 없음. RPC `vzip_register/list/revoke/release_session` | 제한 정책 대상: `vocal_data`, `vocal_media`, `vocal_history`, `vocal_song_texts`, `vocal_analysis_jobs`, `vocal_billing_documents`, `vzip_song_stt_quota`, `vzip_worker_wake`, 그리고 Storage `vocal-recordings` |
| `vzip_permanent_delete_guards` | `20261114_*` | 접근 없음 | 레슨과 청구 삭제 가드 |
| `vzip_push_subscriptions` | `20261123_*` | 본인 select·delete. 등록은 RPC | **세션 제한 정책 목록에 없다** |
| `vocal_billing_documents` | `billing/migrations/20261104_*` | 본인 select. 쓰기는 `vocal_billing_save`(revision, 10MB 상한) | |
| 제안만 있음 | `supabase/proposals/*` (`vzip_data_write_requests`, `vzip_field_*`, `vzip_snapshot_rollout`, `vzip_media_*`) | — | **운영 미설치** [문서: `STUDENT_1_0_EXECUTION_STATUS.md:136`] |
| `docs/planning/migrations` | 없음 | — | |

**payload 모양에 묶인 서버 코드 [코드]**: payload의 키 이름은 서버 계약이기도 하다. 이름을 바꾸거나 옮기면 아래가 깨진다.
- `vzip_song_refs_sig` (`20261112_song_refs_sig_translation.sql`): `payload->'songs'`, `->'deleted'->'songs'`
- `vzip_recheck_review_jobs`
- `vzip_delete_lesson`: `payload->'lessons'`
- 정산: `payload->'lessons'` (`billing/cloud.js:44`)
- 미디어 삭제 확인: `payload->'deleted'->'media'` (`cloud-sync.js:374`)
- 워커: payload 전체 (`worker/analysis-worker.mjs:229`)

**edge function [코드]**

| 함수 | 하는 일 |
|---|---|
| `vzip-song-stt` | 소유자 확인 + `vzip_song_stt_reserve` |
| `vzip-score-vision`, `vzip-nvidia-coach` | 소유자 확인 |
| `vzip-voice-path` | `vocal_media` 읽기 |
| `vzip-push-handoff` | 서비스 역할로 `vzip_push_subscriptions` 읽기 |
| `vzip-precision-coach` | 접근 테이블 확인 필요 |

payload를 읽거나 쓰는 edge function은 없다.

### 3.5 R2 (앱이 의존하는 부분) [코드]

- Worker 경로: `/v1/me`, `/v1/uploads(/…)`, `/v1/media/`, `/v1/sign`, `/v1/objects`, `/v1/usage`, `/v1/shares`, `/v1/clip/`, `/v1/omr` (`r2-storage.js`, `r2-worker/src/index.js`)
- 인증: Supabase JWT. 세션 가드가 켜져 있다(`wrangler.toml SESSION_GUARD_ENABLED="true"`).
- 키는 `u/<uid>/…`로만 접근할 수 있다. 공유는 `shares/<hash>` + `share-index/<uid>/`.
- 파일 하나의 상한은 `MAX_FILE_BYTES`(기본 2GiB)뿐이다. 계정 총량 상한은 없다.

### 3.6 정산 `billing/` [코드]

- 기기: IDB `vocalzip_billing_v1[_account_user:<uid>]`
- 클라우드: `vocal_billing_documents.payload {schemaVersion:1, owner:'user:<uid>', revision, passes[], payments[], deductions[], adjustments[], imports[], importRows[], history[]}`
- 앱 payload와의 연결점은 세 가지뿐이다.
  1. 앱 레슨 `billingDeductionId` / id `bill-<deductionId>` (`app/billing-lessons.js`)
  2. 정산이 `payload->lessons`를 읽기 전용으로 조회한다(`billing/cloud.js:44`).
  3. 삭제 시 `deleted.billingLessonLinks`
- 금액은 payload에 없다. **플래너는 정산 데이터를 읽지도 쓰지도 않는 것이 맞다.** CLAUDE.md §4-6의 "세 가지 장부 분리"를 지킨다.

---

## 4. 화면·경로 (데이터 플랫폼 관련)

| 경로·진입점 | 역할 | 근거 |
|---|---|---|
| `#/settings` | 로그인, 동기화 버튼, 기기 세션 관리, 계정 분리 전 데이터 가져오기 | `views-more.js:404`, `cloud-sync.js` UI, `device-sessions.js` |
| `#/storage` | 앱 기록 공간(읽기 전용), 파일 위치, R2 이동, 옛 사본 정리 | `app/storage.js:64` |
| `#/data-export` | 기록 JSON·CSV, 원본 ZIP 파트, 기록 불러오기(병합) | `app/data-export.js:428` |
| `#/upload-check` | 기기·클라우드·R2 대조(읽기 전용) | `app/upload-check.js:133` |
| `#/shares` | 공유 중인 링크 | `app/share-links.js:77` |
| `#/processing-log` | 파일 처리 내역, 분석 재시도 | `app/processing-log.js` |
| `/billing/` | 별도 정산 페이지. 앱이 숨은 iframe으로 자동 차감한다 | `billing/index.html` |
| `/recover.html` | 녹음 찾기 | 루트 |
| `/share.html` | 공유받은 녹음 재생 | 루트 |
| `/legacy.html` | v5 화면. 링크 없음, URL로 접근 가능 | 루트 |
| `practice-room/index.html?past=1` | 옛 노래 연습실 iframe(지난 제출 보기) | `app/practice-room.js:30` |

---

## 5. 관계·집계 규칙

### 5.1 id
- 새 id는 `VZ.uid()`로 만든다(`crypto.randomUUID`, `core.js:137`).
- 결정적 id를 쓰는 곳:
  - 목표: `day:`, `week:`
  - 루틴: `routine:hw:<assignment>:<date>`, `<routineId>:<date>`
  - 기본기: `skill-step:<area>:<step>`, `level-state`
  - 연습: `practice-room:<id>`, `practice-set:<session>`, `goal:<goalId>`
  - 정산: `bill-<deductionId>`
- 결정적 id는 두 기기가 오프라인에서 같은 레코드를 만들 때 중복을 막는다. **플래너의 하루·주·월 엔터티는 결정적 id를 따르는 것이 일관된다.**

### 5.2 시각
- 날짜는 기기 로컬 `YYYY-MM-DD`.
- `created`, `updatedAt`은 기기 시계 기준 ms다.
- 서버 `updated_at`은 CAS 토큰으로만 쓴다(`nextVersion`).

### 5.3 병합·중복 제거 (`data-merge.js`)
- 컬렉션 15개는 id 합집합이다. 같은 id면 `updatedAt`이 큰 레코드 **전체**가 이긴다. 같으면 기기 쪽이 이긴다.
- 삭제 표식은 이긴다. 예외로 `dailyGoals`·`practicePlans`는 `updatedAt > deletedAt.seen`이면 편집이 이긴다.
- **컬렉션이 아닌 최상위 키**(`settings` 및 미래의 새 키)는 `{...remote, ...local}`이다. 그래서 기기 쪽 객체가 통째로 이긴다. 계정 분리가 켜져 있고 기기가 dirty가 아니면 서버 사본으로 통째로 교체한다(`cloud-sync.js:270 mergedWith`).
- 집계 규칙(연습 시간, 숙제 횟수)은 `PRACTICE_TIME_CONTRACT.md`와 `GOAL_HOMEWORK_INTEGRITY` 문서를 따른다. 같은 id는 최신 버전 하나만 센다.

### 5.4 소유권
- `performances.ownerId`와 `songs.repertoire.ownerId`만 업로드 전에 `forOwner`로 걸러진다(`repertoire-model.js:42`).
- 다른 레코드는 "계정당 1행"이라는 구조 자체로 격리된다.

---

## 6. 새 요구사항과의 겹침

| 새 요구 | 그대로 재사용 | 확장 (필드·함수) | 새로 만들기 |
|---|---|---|---|
| 연간 목표·정체성 | `VZ.change`, 병합, 내보내기 | — | `plannerGoals` 같은 새 컬렉션(등록 4곳: §0-2) |
| 월간·주간 계획 | `practicePlans` `period:'week'` 목표 시간(`student-home-model.js:202`), `monthly-vocal` 계획 | `period:'month'` 추가, 또는 새 컬렉션에서 같은 결정적 id 사용 | 계획 본문(목표 문장, 우선순위) |
| 반복 실천 | `goal-routines.js` 루틴과 `dailyGoals` | 루틴에 상위 계획 id(`planId`) 연결 | — |
| 일일 연습 일지 | `practices`(시간·메모·녹음), `dailyGoals` 완료 | `practices.memo`를 일지와 연결할지 결정(이중 입력 방지) | 일지 본문 엔터티와 본문 크기 상한 |
| 컨디션 | — (`settings.voiceCheck`는 설정이지 기록이 아니다) | — | `condition:<date>` 레코드 |
| 발견(성공 감각) | 미디어 id 참조, `scoreAnnotations`의 마디 지점 개념 | — | 새 컬렉션. 미디어 삭제 시 `unlinkMedia`에 정리 규칙을 추가해야 한다 |
| 기술 평가 (호흡 지지·파사지오·저음·음정 안정성·비브라토) | `levels-model` 8영역(breath·pitch·sustain·path·range·high·vibrato·rhythm), `skill-step`, `vocal_media.metadata.analysis` | 새 영역 이름과 기존 영역 매핑(파사지오↔path, 저음↔range 등). 결정 필요 | 자기·선생님 평가 레코드(저장값) |
| 캘린더 | `lessons`, `performances.sessions`, `dailyGoals` | — | 기타 일정만 새 레코드 |
| 통합 리포트 | 월·전체 리포트 컬렉션 | — | 리포트는 **저장하지 않고 계산**하는 쪽이 payload 예산에 유리하다 |
| 백업·내보내기 | `records:clone(db)`가 payload 전체를 담는다 | 테이블로 옮기는 엔터티가 생기면 `recordsJson`에 명시적으로 추가해야 한다 | — |
| 2.0 선생님 공유 | — | — | 행 단위 테이블과 공유 RLS(payload로는 불가) |

---

## 7. 통합 위험

| # | 위험 | 심각도 | 근거 | 영향 |
|---|---|---|---|---|
| R-1 | **localStorage 가득 참** | 높음 | §7a | 새 기록 저장이 실패한다. 롤백되므로 데이터 손실은 없지만 입력한 내용이 저장되지 않는다. 플래너 데이터가 이 압박을 더 키운다. |
| R-2 | **저장 한 번에 payload 전체 왕복과 이력 1행** | 높음 | `cloud-sync.js:1279`(0.9초 디바운스), `:53/267 select payload`, `:296 update payload`, `keep_history.sql` 트리거 | payload 1.2MB 기준 저장 1회 비용[추정]: 내려받기 1.2MB + 올리기 1.2MB + 이력 1.2MB(jsonb, TOAST 압축 전). 체크 하나에도 같은 비용이 든다. 이력은 일별 1행씩 영구 보관하므로 약 0.4GB/년/사용자(압축 전 상한 추정). |
| R-3 | **옛 클라이언트가 새 컬렉션의 삭제 표식을 지운다** | 높음 | `data-merge.js:54`는 COLLECTIONS 외의 `deleted[k]`를 버린다. `:19`는 모르는 키에서 기기 값이 이긴다 | 새 앱이 지운 플래너 레코드가 다른 기기에서 되살아난다. 옛 기기의 오래된 값이 새 값을 덮는다. 대책: 등록만 하는 버전을 먼저 배포하고, 최소 버전 확인을 넣는다. |
| R-4 | 레코드 전체 LWW | 중간 | `data-merge.js:30-33` | 두 기기가 같은 계획 레코드의 다른 필드를 고치면 한쪽 편집이 사라진다. 대책: 레코드를 잘게 쪼개고, 변경은 추가 행으로 남긴다. |
| R-5 | **영구 삭제와 이력의 충돌** (D04) | 높음 (일지 등 민감 글) | `vzip_delete_lesson`만 이력을 비식별화한다(`permanent_lesson_delete.sql:170-178`) | 일지·컨디션을 "영구 삭제"해도 `vocal_history`의 payload 사본에 본문이 남는다. 엔터티마다 비식별화 함수가 필요하고, 비용은 이력 행 수 × payload 크기다. 행 테이블이면 행 단위 삭제와 이력 처리로 끝난다. |
| R-6 | `settings` 통째 덮어쓰기 | 중간 | `data-merge.js:19` | 플래너 설정을 `settings`에 넣으면 기기 간 마지막 쓰기만 남는다. |
| R-7 | 계정 분리 전 데이터 가져오기 누락 | 중간 | `account-scope.js:59` 7개 컬렉션 | 분리 전 기기에만 있던 `dailyGoals`, `practicePlans`, `scoreAnnotations` 등이 계정으로 옮겨지지 않는다. 원본은 남아 있어 손실은 아니다. 실제 영향은 확인 필요. |
| R-8 | VZ.change를 거치지 않는 쓰기 | 중간 | `legacy.html`(+`inline-category.js`, `comparison-reports.js`, `media-upload-queue.js:42`, `archive.js`), 지금 `index.html`에서는 로딩하지 않음 | 계정 분리 전 원본 키에 `updatedAt`·삭제 표식 없이 쓴다. 클라우드 동기화는 `cloud-sync.js:4`에서 꺼진다. |
| R-9 | 삭제 표식 무제한 증가 | 낮음→중간 | `core.js:69-76`(상한 없음) | 루틴 날짜 id, AI 리포트 교체 등 삭제가 잦은 엔터티일수록 `deleted`와 `deletedAt`이 커진다. |
| R-10 | 개인정보 | 중간 | 공유 링크는 bearer, 일지·컨디션은 건강 관련 정보 | 플래너 기록은 녹음 공유 링크와 분리한다. 내보내기 JSON에 일지 본문이 그대로 들어간다는 사실을 알린다. |
| R-11 | iOS Safari 제약 | 높음 | origin당 localStorage 약 5MB. 저장소 축출(ITP 7일) 정책 [문서·일반 지식] | 설치하지 않은 Safari 탭은 오래 쓰지 않으면 저장소가 지워질 수 있다. 클라우드 동기화가 유일한 안전망이다. |
| R-12 | 세션 가드 누락 | 낮음 | `vzip_push_subscriptions`가 제한 정책 루프에 없다 | 새 플래너 테이블을 만들면 루프(`device_session_contract.sql:257`)와 이력 트리거에 **꼭** 넣어야 한다. |
| R-13 | 녹음 삭제 뒤 남는 텍스트 | 중간 | `cloud-sync.js:887`은 `record_id=id`에만 `deleted_at`을 표시하고 본문(`transcript`)은 남긴다. 구간 행 `id@start`는 남는다[코드]. 분석 작업 행도 남는다 | 영구 삭제 정책(D04)과 어긋난다. 확인 필요. |

### 7a. 저장소·캐시 전수 조사 (추가 요청 a)

**localStorage 키** (모두 같은 origin의 약 5MB를 나눠 쓴다. 계정 분리 시 `vzip_account_v1:<owner>:` 접두사가 붙는다) [코드]

| 키 (패턴) | 쓰는 곳 | 크기·증가 요인 | 상한 |
|---|---|---|---|
| `vocal-zip_mvp_v1` (계정 분리) | `core.js:96` | **payload 전체. 보고된 수치 1.2MB** | 없음 |
| `vocal-zip_mvp_v1` (분리 전 원본) | 분리 전 앱, `legacy.html` | 분리 시점의 payload 크기 | **안 지움** (`account-scope.js` copy-only) |
| `vzip_before_cloud_<ts>` | `cloud-sync.js:66` | **payload × 최대 5** (1.2MB면 6MB가 되어 한도를 넘는다) | 5개. 단, 쓰기가 실패하면 정리 코드가 돌지 않는다(같은 try 안) |
| `vzip_before_import_<ts>` | `data-export.js:467` | payload × 불러오기 횟수 | **없음** |
| `vzip_song_suggest_v2:<owner>:<mediaId>` (+v1) | `song-suggestions.js:8,198-202` | 녹음당 결과와 전사(≤1600자) ≈ 최대 3~4KB. 녹음 수백 개면 MB 단위[추정] | **없음 (축출 없음)** |
| `vzip_song_segment_v1:<owner>:<mediaId>@<start>` | `song-suggestions.js:40,90,326` | 구간당 ≤1600자 | **없음** |
| `vzip_song_assignment_backup:…:<ts>` / `_last` | `song-suggestions.js:580` | 일괄 곡 지정마다 1개 | **없음** |
| `vzip_song_stt_references_v1` | 같은 파일 | 참조 가사(이전 후 삭제) | 이전 시 삭제 |
| `vzip_score_ink_v1:<owner>` | `score-ink-model.js:45` | 필기 복구 사본 | 2MB, 4000획 |
| `vzip_score_view/text/measures/sync/marks/markers_moved_v1:*`, `vzip_score_picture_pending_v1:*` | `score-*.js` | 악보별 보기·메모·마디 | 악보 수에 비례 |
| `vzip_field_draft_v1:*` | `field-draft-local.js` | 필드당 ≤64KB | 저장 시 삭제 |
| `vzip_processing_log_v1` | `processing-log.js:10` | 처리 내역 | 200행 |
| `vzip_r2_links_v2` | `r2-storage.js:134-136` | 서명 URL 캐시 | 만료분 정리 |
| `vzip_r2_multipart_v2:*`, `vzip_r2_library_receipts_v1:*`, `vzip_pending_media_parts_v1`, `vzip_upload_queue_v1`, `vzip_r2_orphans_v1`, `vzip_media_edit_v1:*`, `vzip_media_delete_v1:*`, `vzip_lesson_deletions_v1:*`, `vzip_snapshot_transport_v1:*`, `vzip_performance_pending:*` | 업로드·삭제 저널 | 진행 중인 작업만 | 완료 시 정리(설계상) |
| `vzip_auto_analysis_v1`, `_failed_v1` | `auto-analysis.js:11` | 처리한 id 목록 | 확인 필요 |
| 기타 작은 설정 30여 개 | 각 화면 | 작음 | — |

**IndexedDB** [코드]

| DB / store | 내용 | 비고 |
|---|---|---|
| `vocalzip_media_v1[_account_<owner>]` / `recordings` | 녹음 바이트(≤25MB는 기기에 보관) + 메타 | 분리 전 원본 DB는 `copyLegacy` 뒤에도 남는다(중복 바이트) |
| `…_practice` | 노래 연습실 iframe 녹음 | 클라우드 업로드 경로 확인 필요 |
| `vocalzip_cache_v1` / `lists` | 클라우드 미디어 목록 캐시(24시간) | |
| `vocalzip_billing_v1[_account_]` / documents, sync, recovery | 정산 | |
| `vocalzip_precision_v1` / `results` | 정밀 측정 결과 | 추가만 함 |
| `vzip_score_pictures_v1`, `vocalzip_voice_path_v1[_account_]`, `vzip_share_inbox_v1`, `vzip_stream_sessions_v1` | 그림, 분리 음원, 공유받은 파일, 스트림 세션 | |

**Cache Storage**: `vzip-shell-v1` 하나뿐이다. 같은 파일의 이전 `?v=` 버전은 교체되고, 다른 이름의 캐시는 삭제된다(`share-worker.js:9, 19-21, 60`). 범위가 정해져 있다.

**서버**
- `vocal_data`: 계정당 1행(payload 크기).
- `vocal_history`: 저장마다 payload 1행. 일별 보관은 **영구**(R-2).
- `vocal_media.metadata`: 녹음당. 분석 결과 크기는 확인 필요.
- R2: 원본, 악보 그림, 공연 자료. **계정 총량 상한이 없다.**

**iPad 사고가 뜻하는 것 [추정]**
- localStorage 4.7MB 중 payload는 1.2MB(약 25%)다. 나머지 약 3.5MB는 payload가 아닌 키들이다.
- 코드상 가장 유력한 구성은 아래와 같다.
  - `vzip_before_cloud_*`: payload 크기 × 최대 5
  - 분리 전 원본 `vocal-zip_mvp_v1`
  - 곡 추천·구간 캐시(녹음 수에 비례, 축출 없음)
  - `vzip_before_import_*`
  - 필기 복구 사본(최대 2MB)
- 이 중 `before_cloud`는 공간이 부족해 쓰기가 실패하면 오래된 사본을 지우는 코드도 실행되지 않는다. 그래서 가득 찬 상태가 스스로 풀리지 않는다.
- 결론: **payload를 줄이는 것보다 payload 바깥의 사본과 캐시를 localStorage 밖으로 옮기는 것이 먼저다.** payload는 한 번 저장할 때마다 동기화 비용으로 이어지므로, 그다음 순서로 줄인다.

---

## 저장·성능 예산 (추가 요청 a)

권고 수치는 모두 제안이며 소유자 결정이 필요하다.

| 항목 | 현재 | 권고 예산 | 조치 |
|---|---|---|---|
| localStorage 전체 | 4.7MB(사고 당시) | **≤2.5MB** (한도 약 5MB의 절반) | 아래 이동 작업 + `#/storage`에 경고 표시 |
| payload(`vocal-zip_mvp_v1`) | 1.2MB | **≤1.5MB 경고, 2MB에서 다음 단계(테이블 이전) 시작** | 큰 컬렉션을 분리(아래 hot/cold) |
| `vzip_before_cloud_*` | ×5 | **localStorage 0개.** IndexedDB로 옮기고 2개만 유지 | 서버 `vocal_history`가 같은 역할을 한다 |
| `vzip_before_import_*` | 무제한 | IndexedDB 1개 | |
| 곡 추천·구간 캐시 | 무제한 | IndexedDB 또는 `vocal_song_texts`(이미 서버에 있음)를 원본으로 삼고, 로컬은 LRU 200개 | 전사는 서버 테이블이 원본이다 |
| 분리 전 원본(키, IDB) | 남아 있음 | 이전이 확인되면 사용자 확인 후 정리. **승인 필요** | 데이터 무손실 원칙(CLAUDE.md §4-1) |
| 저장 1회 동기화 비용 | payload 전체 × 2 + 이력 1행 | 단기: 디바운스를 늘리고 체크처럼 사소한 변경은 묶는다. 중기: 스냅샷 revision 브리지(F-15)와 함께 diff 또는 컬렉션 단위 행 | 서버 변경이라 승인 필요 |
| `vocal_history` | 일별 영구 | 소유자 결정: 90일 뒤 주별, 1년 뒤 월별 등 | 승인 필요 |
| 플래너 신규 데이터 | 0 | **연 ≤300KB 목표**(일지 본문 상한 포함) | 리포트는 저장하지 않고 계산 |

**hot / cold 분리**
- **hot**: 매일 읽고 쓰며 오프라인에서도 필요하다. payload에 남긴다.
  - 오늘·이번 주 목표, 루틴, 최근 연습, 이번 달 계획, 최근 컨디션, 레퍼토리 상태
- **cold**: 거의 읽지 않는다. payload 밖(행 테이블 또는 기기 IDB 캐시)으로 옮길 후보다.
  - 지난 월·전체 AI 리포트(`monthlyAiReports`, `overallAiReports`, `monthlyGrowthReports`)
  - `comparisonReports`의 측정 스냅샷
  - `scoreAnnotations`의 필기 점 배열
  - 1년 넘은 일지 본문
- 이 문서에서는 실제 계정의 컬렉션별 크기를 재지 않았다. `#/storage`의 "앱 기록 안에서 큰 것"(`app/storage.js:51-57`)으로 소유자 기기에서 읽기 전용으로 측정하는 것을 첫 조사로 권한다.

**플래너 쓰기 규칙 (성능)**
- 입력 중에는 `field-draft-local`에 초안으로 두고, 완료할 때만 `VZ.change`를 호출한다. 키 입력마다 동기화하지 않는다.
- 계산할 수 있는 값(진척률, 연속 일수, 리포트)은 저장하지 않는다. `levels-model`의 "points are DERIVED" 원칙과 같다.
- 미디어 바이트와 파형은 payload에 넣지 않는다. id만 넣는다.

---

## 유지 / 통합 / 개선 / 제거 후보 (추가 요청 b, 권고일 뿐이며 아무것도 지우지 않는다)

| 대상 | 분류 | 이유 |
|---|---|---|
| `vocal_data.payload` + `VZ.change` + `data-merge.js` | **유지** | 모든 기록의 계약이다. 서버 SQL과 정산이 이 모양을 직접 읽는다. |
| `vocal_media` 행 단위 메타 | **유지** | 무거운 녹음별 데이터를 payload 밖에 두는 좋은 선례다. |
| `vocal_history` | **유지 + 개선** | 복구 안전망이다. 다만 보관 정책과 엔터티별 영구 삭제 비식별화가 필요하다(R-2, R-5). |
| `practicePlans` 통 | **통합·개선** | 종류 10여 개가 섞여 있다. 새 플래너 엔터티는 여기에 넣지 말고 전용 컬렉션에 둔다. 기존 종류는 그대로 유지한다. |
| `settings` | **개선** | 통째 LWW다. 플래너 설정은 id가 있는 레코드로 둔다. |
| `deleted`·`deletedAt` | **개선** | 상한과 보관 기간을 정한다. 서버 가드(`vzip_permanent_delete_guards`)가 있는 종류부터 적용한다. |
| `vzip_before_cloud_*`, `vzip_before_import_*` | **개선 (IDB 이동)** | localStorage 압박의 주원인 후보다. 서버 이력과 역할이 겹친다. |
| 곡 추천·구간·배정 백업 캐시 | **개선 (IDB, LRU)** | 무제한으로 쌓인다. 서버 `vocal_song_texts`가 원본이다. |
| 분리 전 원본 `vocal-zip_mvp_v1`, `vocalzip_media_v1` | **제거 후보 (확인 후)** | 계정 분리 뒤에는 중복이다. 다만 `copyLegacy`가 7개 컬렉션만 옮기므로(R-7) 먼저 이전을 보완해야 한다. |
| `legacy.html` (+ 로딩되지 않는 `inline-category.js`, `comparison-reports.js`, `media-hub.js`, `media-upload-queue.js`, `archive.js`, `ia-v3.js`, `ux-layout.js`, `library-growth-ux.js`, `lesson-wizard.js`) | **제거 후보** | v6 `index.html`에서 쓰지 않는다. 그런데도 분리 전 원본 키에 `VZ.change` 없이 쓴다(R-8). 최소한 읽기 전용 안내로 바꾸는 것을 권한다. |
| `practice-room/` iframe + `vocalzip-practice-room-v1` + `…_practice` IDB | **통합 후보** | 지금은 지난 제출 보기 전용이다(`?past=1`). 연습 기록은 이미 `practices.practiceRoom`으로 들어와 있다. 남은 녹음 바이트의 클라우드 보존 여부를 확인한 뒤 통합한다. |
| `sync/field-draft-outbox.js`, `supabase/proposals/*` | **유지 (휴면)** | 플래너 일지를 테이블로 옮길 때 재사용할 outbox와 revision 설계다. |
| `vzip_push_subscriptions` | **개선** | 세션 제한 정책 목록에 추가한다(R-12). |
| `billing/` | **유지 (분리)** | 플래너와 연결하지 않는다. |

---

## 데이터 라이프사이클 (추가 요청 c)

형식: 만든다 → 고친다 → 연결된 곳 → 지우는 방법 → 연결 레코드에 생기는 일. ✅는 일관됨, ⚠️는 불일치 또는 확인이 필요한 곳이다.

| 엔터티 | 라이프사이클 | 일관성 |
|---|---|---|
| songs | 곡 화면·가져오기·미디어 라벨에서 복원(`core.js` 복원) → 곡 시트·레퍼토리 → practices·lessons·assignments·dailyGoals·media·performances·scoreAnnotations가 `songId`로 참조 → 목록에서 삭제(`views-main.js:871`, 삭제 표식) → `performances.songLinks`만 끊긴다(`data-merge.js:59`). 나머지는 남은 `songId`가 "곡 미지정"으로 표시된다 | ⚠️ 참조 정리가 일부만 된다. 미디어 라벨로 복원하는 경로가 삭제 표식을 존중하는지 확인 필요 |
| lessons | 레슨 화면 또는 정산 차감(`bill-<id>`) → 레슨 화면 → assignments(`lessonIds`), 녹음(`recordings[]`), 정산(`billingDeductionId`) → 영구 삭제 RPC(`vzip_delete_lesson`) + 가드 + 이력 비식별화 → 숙제의 레슨 연결만 해제, 정산 링크는 `deleted.billingLessonLinks`, 녹음 파일은 선택 삭제 | ✅ 가장 완비된 경로 |
| assignments | 레슨 상세·AI 제안 → 숙제 화면 → `dailyGoals(source:'homework', sourceId)`, 루틴 `routine:hw:<id>`, `practices.assignmentReps/Notes{<id>}` → 숙제 삭제(`views-lessons.js:66`) → 목표·루틴·횟수 기록은 남는다(고아) | ⚠️ 정리 규칙 없음 |
| practices | 여러 기록 경로(수동, 세트, 목표, 보이스 체크, 연습실, 가져오기) → 기록 시트 → `mediaIds`, `songId`, 목표(`goal:<id>`), 숙제 → 삭제(`views-main.js:445`) → 녹음은 남는다. 목표의 수행 기록 연결이 사라진다 | ✅ (시간 규칙은 계약 문서) |
| dailyGoals | 홈, 루틴, 숙제, 추천, 월간 계획 → 홈 체크와 시간 → 연습 기록, 루틴 → 사용자 삭제, 루틴 종료 시 미완료만 제거(`goal-routines.js:131`) → 완료된 목표와 수행 기록은 유지. 삭제 뒤 편집이 이기는 규칙 | ✅ |
| practicePlans(루틴·목표 시간·기본기) | 각 모델 → 루틴은 변경 기록으로만, `skill-step`은 변경 불가 → dailyGoals → 루틴 종료는 `archived` + 변경 기록(행을 지우지 않음) | ✅ (추가 중심 설계) |
| media (IDB + `vocal_media` + R2) | 녹음·가져오기 → 메타 patch(허용 필드) → practices·lessons·songs.repertoire·comparisonReports·vocalPlanReports·practicePlans → 확인 후 삭제(사본 → R2 → Storage → 행 CAS) + `deleted.media` → `unlinkMedia`로 링크만 해제 | ⚠️ `vocal_song_texts` 본문, 구간 행, `vocal_analysis_jobs`, 로컬 추천 캐시, 공유 링크(`shares/…`) 정리 여부는 확인 필요(R-13) |
| comparisonReports | 듣고 고르기·비교 → 판정 갱신 → `firstId`/`secondId` → 삭제 → 미디어 삭제 시 id만 비운다 | ✅ |
| performances | 공연 화면 → 세션·곡 링크·자료 → R2 자료 → **자료가 남아 있으면 삭제를 거부**(`repertoire.js:226`) → 곡 삭제 시 링크 해제 | ✅ |
| scoreAnnotations | 필기(바꾸지 않음, 편집은 삭제 + 새 id) → 악보 `scoreId`/`r2Key` → 삭제 표식 → 악보가 삭제되면 `exists()` 검사에서 제외 | ⚠️ 악보를 삭제할 때 획 레코드를 정리하는지 확인 필요 |
| AI·월간 리포트 | 생성·교체 → 날짜·곡 → 교체 시 삭제 표식이 쌓인다 | ⚠️ 쌓이기만 함(R-9) |
| settings | 설정 화면 → 통째 저장 | ⚠️ 기기 간 LWW(R-6) |
| billing 원장 | 정산 페이지 → revision RPC → 앱 레슨 → 정산 자체 이력 | ✅ 분리됨 |
| (미래) 플래너 엔터티 | 위 원칙에 따라 정한다: 결정적 id, 추가 중심, 미디어는 id 참조, 영구 삭제 시 이력 비식별화 계획 | — |

---

## 스키마 변경 방식과 승인 범위

**지금 하는 방식 [코드]**
1. **payload JSON 필드나 컬렉션 추가**: SQL 없이 앱 코드만 바꾼다. 예로 컬렉션이 7개에서 15개로 늘었고 `practicePlans`에 `kind`가 계속 추가됐다. 버전 필드와 마이그레이션 코드는 없고, 읽을 때 기본값만 채운다.
2. **SQL 마이그레이션**: `supabase/migrations/*.sql`은 손으로 실행한다(SQL editor). 각 파일 머리말에 "Additive only", "needs approval before it runs on production"이 적혀 있다. 운영에 적용하기 전 안은 `supabase/proposals/`에 둔다.
3. **정산**: `schemaVersion:1`과 서버 검증이 있는 유일한 문서다.

**소유자 승인이 필요한 "스키마 변경"으로 보는 것 (권고 해석)**
- Supabase에 DDL·RLS·함수·트리거·cron을 추가하거나 바꾸는 것. 예: 새 플래너 테이블, 이력 보관 정책, 세션 정책 목록.
- CLAUDE.md §4-2의 계약을 바꾸는 것.
  - 기존 payload 키의 이름·의미를 바꾸거나 위치를 옮기는 것
  - id 규칙을 바꾸는 것
  - 병합·삭제 표식 규칙을 바꾸는 것
  - `vocalzip_media_v1` 버전이나 저장소를 바꾸는 것
  - `billing` `schemaVersion`을 바꾸는 것
- **운영 payload에 새 최상위 컬렉션을 쓰기 시작하는 것.** DDL은 없지만 동기화·이력·옛 클라이언트(R-3)·서버 이력 크기에 영향을 준다. "운영 데이터에 영향을 주는 변경"(CLAUDE.md 마지막 줄)으로 보고 승인을 받는 것을 권한다.
- 기존 레코드에 필드를 추가하는 것만으로는 승인 대상이 아니라고 본다. 단, 서버 SQL이 읽는 `songs`·`lessons`·`deleted`는 예외다.

---

## 8. 열린 질문

1. 운영 `vocal_data`·`vocal_media`의 실제 DDL·RLS·PK가 CI 대역과 같은가? (2026-11-07 감사 때부터 미확인)
2. 실제 계정의 payload에서 컬렉션별 크기는 얼마인가? 특히 `scoreAnnotations`, `comparisonReports`, AI 리포트. iPad localStorage의 나머지 약 3.5MB는 어떤 키들인가? (`#/storage` 화면으로 소유자가 읽기 전용으로 확인)
3. `vocal_history`의 운영 크기와 보관 정책을 어떻게 정할까?
4. 플래너 새 컬렉션을 운영에 쓰기 전에 "최소 앱 버전" 강제 수단(옛 PWA 차단)을 둘 것인가? (R-3)
5. 일지·컨디션을 영구 삭제할 때 이력 비식별화를 요구하는가? (D04와 같은 수준인가)
6. 기술 평가 5영역(호흡 지지·파사지오·저음·음정 안정성·비브라토)과 기존 `levels-model` 8영역을 어떻게 매핑할까?
7. 2.0에서 선생님과 공유할 플래너 데이터는 무엇인가? 이 범위가 테이블로 옮길 시점을 정한다.
8. 분리 전 원본 데이터 정리와 `copyLegacy` 보완(8개 컬렉션 추가)의 우선순위는?
9. 녹음을 삭제할 때 `vocal_song_texts.transcript` 본문과 구간 행을 남기는 것이 의도된 동작인가?
