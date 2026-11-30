# Phase 0 AS-IS — 02. 녹음·분석·곡·레퍼토리·악보

- 작성일: 2026-11-30 · 기준 커밋 `df6b85a1` (branch `docs-planner-phase0`)
- 성격: **읽기 전용 분석**. 코드·DB·미디어는 바꾸지 않았다.
- 표기
  - **[코드]**: 소스에서 직접 확인했다.
  - **[주석]**: 파일 머리 주석(설계 설명)에서만 확인했고, 해당 로직을 모두 따라가지는 않았다.
  - **[문서]**: docs에만 적혀 있다.
  - **[테스트]**: 로컬에서 `node --test`를 실행해 통과했다. 실행한 테스트는 13개 파일(81건)이다: vocal-analysis, repertoire-model, song-keys, best-take-model, listen-session-model, growth-method-fix, growth-ear, past-link-model, library-tidy-model, song-pick-model, score-points-model, lyrics-memo-model, song-check-model. Playwright spec은 실행하지 않았다.
- 실제 iPhone·실제 Supabase·R2·서버 워커 동작은 **검증하지 않았다**. 아래의 "구현 완료"는 코드 기준이며, 운영에서 검증됐다는 뜻이 아니다.

---

## 1. 범위

| 영역 | 포함 |
|---|---|
| 녹음·가져오기 | 녹음 엔진 `M.capture`, 녹음 화면 `#/record`, 녹음 유형(`recording-kind*.js`)<br>영상→음성 추출, 가져오기 허브, 업로드·재개, 미디어 항목 형태<br>녹음 화면 `#/take`, 녹음 정리, 지난 녹음 묶기<br>양쪽 귀 사본(`playback`) |
| 분석 | 기기 분석: `analysis.js`, `vocal-analysis.js`<br>MR 빼기(`mr-cancel.js`, `mr-reanalyze.js`), 서버 분석 작업 큐, AI 분리<br>정밀 측정 `precision-*`, 소리 길 `voice-path*`<br>측정 방식 비교 규칙(growth-method-fix), 귀와 숫자 |
| 듣기 | 듣고 고르기(listen verdict, listen session), 베스트 테이크, 구간 A/B, 음높이 확인 구간(weak-phrase) |
| 곡·레퍼토리 | 곡 레코드·중복 방지, STT 곡 제안·곡 확인·곡 점검<br>레퍼토리, 키, MR·AR·레퍼런스, 가사·가사 외우기 |
| 악보·추천 | PDF·OMR·필기·표기·레슨 지적·마디·MR 싱크·악보 음역·음표 비교<br>오늘 부를 곡, 곡 룰렛 |
| 제외(다른 문서 담당) | 연습 시간 계약, 목표·숙제, 레슨·정산, 동기화 엔진 상세. 경계에서 만나는 부분만 적는다. |

참고(중복 서술하지 않음):
- `docs/audit/2026-11-13-growth-unification.md`: 성장·보컬 연구소 통합 감사
- `docs/Phase8C_레퍼토리_공연아카이브.md`
- `docs/planning/R2_RESUMABLE_UPLOAD_CONTRACT.md`, `MEDIA_UPLOAD_RECOVERY.md`, `MEDIA_METADATA_CAS_2026-11-10.md`, `MEDIA_DELETE_APP_CONTRACT_2026-11-10.md`
- `docs/planning/SCORE_WORKSPACE_V2_2026-11-10.md`, `SCORE_PRIVATE_INK_2026-11-10.md`, `REANALYZE_UNRELIABLE.md`
- `docs/product/PRODUCT_DECISIONS_V1_2_2026-11-07.md`: D04 즉시 영구 삭제, D05·D17 OMR/MusicXML, D07 트레이닝 녹음, D11 레퍼토리
- `docs/pitch-accuracy-v2.md`, `docs/precision/*.md`

---

## 2. 기능별 현황 표

### 2.1 녹음·가져오기

| 기능 | 상태 | 근거(파일:함수) | 비고 |
|---|---|---|---|
| 마이크 녹음 엔진 | 구현 완료 | `app/media.js:799 M.capture` | 음성만 녹음(카메라는 v5.8에서 제거).<br>EC·NS·AGC를 끄고 모노로 받으며, 모노가 아니면 mix로 녹음한다.<br>파형 피크 ≤512개(`waveform`).<br>계정 전환 시 녹음을 보호 저장한다(`recovered:true`). [코드] |
| 녹음 화면 `#/record?song=&lesson=&goal=` | 구현 완료 | `app/views-main.js:492` route, `:598 save` | 저장 시 `source:'practice'\|'lesson'`, `dateSource:'recorded'`.<br>레슨에서 열면 `lessons[].recordings[]`에 `{id,note}`를 추가한다.<br>곡 녹음은 `VZ.recPracticeBlock`으로 연습 시간을 바로 입력받는다.<br>`VZ.goalRecordingSaved`로 목표에 자동 연결한다. [코드] |
| 녹음 유형 (곡 녹음·레슨 녹음·트레이닝·연습실 + 공연 태그) | 구현 완료 | `app/media.js:166 M.recordingCategory`<br>`app/recording-kind-menu.js` 적용<br>`app/recording-kind.js` 추정 | 명시값 `recordingCategory`가 이긴다.<br>없으면 출처·연결로 유도한다.<br>공연은 `occasion:'performance'` 태그다. [코드] |
| 영상 가져오기 → 음성 추출 | 구현 완료(코드) | `media-import.js window.vzipPrepareMedia`<br>`app/media.js:204 M.importFile` | 영상은 원본 음성만 남는다(무손실 copy, 필요 시 FLAC).<br>클라우드 업로드 측에서 영상을 거부한다(`cloud-sync.js:378`). [코드]<br>실기기 MOV 검증은 미확인. |
| 기존 자료 가져오기 허브 `#/import-hub` | 구현 완료 | `app/import-hub.js` | 다중 선택, 날짜·길이 필터.<br>중복 판정: `fileHash`, 이름+크기.<br>곡 제안: 파일명 매칭 `VZ.suggestSongs`.<br>가져오기 시 연습 행 `practiceTimeSource:'unconfirmed'`를 자동 생성한다(`:297`). [코드] |
| 업로드·재개 | 구현 완료(코드) | `M.backupLocal`(`media.js:546`)<br>`cloud-sync.js:530 vzipCloudImport`<br>`r2-resumable-upload.js`, `media-upload-recovery.js` | 25MB 초과 또는 bulk 파일은 클라우드로 바로 올린다.<br>그 외에는 기기에 먼저 저장(`pendingUpload`)한 뒤 백그라운드로 업로드한다.<br>지수 백오프 재시도. [코드] 운영 R2 검증은 [문서]. |
| 녹음 화면 `#/take/<id>` (분석 결과·자세히) | 구현 완료 | `app/recording-detail.js` | 내 만족도·감상 메모, 분석 요약 6개, 처음 녹음과 비교, 자세히(기기 재분석). [주석+코드 일부] |
| 녹음 정보 수정(만족도·감상 메모·유형·날짜·곡) | 구현 완료 | `app/views-main.js:58 VZ.editMedia` | 변경한 필드만 `M.update`. 곡 지정 시 `songSource:'user'`. [코드] |
| 녹음 정리 `#/library-tidy` | 구현 완료 | `app/library-tidy-model.js groups` | 5초 미만, 목소리 2초 미만, 같은 날 같은 곡 4개 이상을 제안만 한다. [코드][테스트] |
| 지난 녹음 묶기 `#/past-link` | 구현 완료 | `app/past-link-model.js` | 지난 녹음 → 같은 날·같은 곡의 목표·연습 행에 연결.<br>일·곡별 연습 시간이 불변인지 검사한다. [주석][테스트] |
| 양쪽 귀 사본 `playback` | 구현 완료(신규 #592) | `app/media.js:391-480`, `app/one-side.js` | 원본은 그대로 두고 FLAC 사본(`<id>-both` R2)을 만든다. 기기에는 `playbackBlob` 저장. [코드] |
| 업로드 상태 진단 `#/upload-check` | 구현 완료 | `app/upload-check.js` | 읽기 전용. 기기·`vocal_media`·R2를 비교한다. [주석] |
| 저장 공간 관리 `#/storage` | 구현 완료 | `app/storage.js` | R2 이전, localStorage 사용량 표시. [주석] |
| 레거시 v5 파일 (`media-hub.js`, `media-upload-queue.js`, `comparison-reports.js`, `lesson-recorder.js` 등) | 개선 필요(정리 후보) | `legacy.html`에서만 참조. `index.html`은 로드하지 않음 | 별도의 곡 생성 로직이 있다(`media-upload-queue.js:39`).<br>legacy.html로 접근하면 v6 규칙을 우회할 수 있다. [코드] |

### 2.2 분석

| 기능 | 상태 | 근거 | 비고 |
|---|---|---|---|
| 기기 보컬 분석 v2 (음정·흔들림·비브라토·음역·프레이즈) | 구현 완료 | `app/vocal-analysis.js:479 analyze`, `:418 measure`<br>`app/analysis.js:109 VZ.analyzeRecording` | 8kHz 디코드, 워커에서 실행, 최대 15분·250MB. 요약만 저장한다. [코드][테스트] |
| 저장 요약 `analysis` (v, metrics, confidence, history≤5) | 구현 완료 | `app/analysis.js:53 summaryOf` | 3장 참고. [코드] |
| 신뢰 판정 / 비교 가능 | 구현 완료 | `analysis.js:134 VZ.analysisReliable`, `VZ.analysisComparable` | 목소리 ≥10초<br>voiceOverMrDb ≥3 (또는 null)<br>v2이면 pitchConfidence ≥0.8 [코드] |
| 자동 분석(앱이 쉴 때) | 구현 완료 | `app/auto-analysis.js` | 분석이 없는 녹음을 순서대로 처리한다.<br>60MB 초과는 건너뛰고, 서버 큐가 있으면 멈춘다. 설정에서 끌 수 있다. [주석] |
| 서버 분석 작업 큐 | 구현 완료(코드), 운영 검증 미확인 | `supabase/migrations/20261109_server_analysis_jobs.sql`<br>`worker/analysis-worker.mjs`, `app/server-analysis.js` | 작업 종류 `vocal`, `song`. 상태 queued/running/done/review/failed/skipped.<br>`vocal_media` insert 트리거로 등록된다. [코드] |
| MR 빼고 분석 (곡 MR 파일 사용) | 구현 완료 | `analysis.js:83 withoutMr`<br>`mr-cancel.js`, `mr-reanalyze.js` | 신뢰할 수 없는 녹음만 자동으로 MR을 뺀다.<br>`mrAlt`로 두 번째 측정을 따로 보관한다. [코드] |
| AI 분리 후 측정 (Demucs, 서버) | 부분 구현 | `worker/separation-worker.mjs` | `confidence.aiSeparated`, "참고" 라벨. [주석] 운영 실행은 미확인. |
| 측정 방식별 비교·혼합 쌍 처리 | 구현 완료 | `growth-metrics-model.js:268 compareMetric`<br>`growth-changes-model.js:26 methodOf`, `:51 viaAlt` | 5.4 참고. [코드][테스트] |
| 귀와 숫자 (청취 평가 vs 측정 이동) | 구현 완료 | `app/ear-agreement-model.js` | 같은 방법·같은 버전의 쌍만 사용한다. 저장하는 것은 없다. [주석][테스트] |
| 성장 지표 정의 (음정 정확도·음정 안정성·음역·호흡 유지·고음 안정성·파사지오) | 구현 완료 | `app/growth-metrics-model.js` METRICS, HOLD | 판정 보류 사유를 한곳에서 관리한다. [코드] |
| 정밀 측정 (발성 과제 8종, jitter/shimmer/HNR/CPP 등) | 부분 구현(연구·시험판) | `precision-session-model.js` GROUPS, `precision-report-model.js`<br>`precision-result-store.js` | 결과는 **기기 전용 IndexedDB**(`vocalzip_precision_v1`)에 쌓이고 동기화되지 않는다. [코드] |
| 소리 길 흔적 (전환·이어짐·울림·숨소리·시작) | 부분 구현(시험판) | `voice-path-model.js`, `voice-path.js` | 결과 캐시는 기기 전용 IDB(최대 60개).<br>`songs[].voicePathBaseIds`만 동기화된다. [코드] |
| 곡 점검 (곡 확인이 필요해 보이는 녹음) | 구현 완료 | `app/song-check-model.js`, `song-check.js` | 주 음역이 5반음 이상 벗어나면 의심.<br>"맞아요"를 누르면 `practicePlans` 행(kind=ROW)에 기록한다. [코드][테스트] |

### 2.3 듣기

| 기능 | 상태 | 근거 | 비고 |
|---|---|---|---|
| 들어 본 평가 (listen verdict) | 구현 완료 | `listen-verdict-model.js`, `listen-verdict.js` | `comparisonReports` 중 kind `listen-verdict`. 구간 `firstRange`/`secondRange`가 있다. [주석+코드] |
| 듣고 고르기 세션 `#/listen` | 구현 완료 | `listen-session-model.js pairs/queue`, `listen-session.js` | 블라인드 A/B. "예전 vs 요즘"은 간격 14일 이상. [테스트] |
| 베스트 테이크 후보 | 구현 완료 | `best-take-model.js`, `best-take-card.js`<br>`repertoire.js:108 bestHtml` | 측정 순위 + `rating` + 평가 결과. 제안만 하며, 저장은 `repertoire.takeId`에만 한다. [테스트] |
| 구간 A/B (음정 편차 비교) | 부분 구현 | `segment-ab-model.js measure/compare`, `segment-ab-ui.js` | 구간은 수동 입력이고 결과는 저장하지 않는다.<br>진입점은 월간 계획 카드(`monthly-practice-plans.js data-ab-plan`)뿐이다. [코드] |
| 음높이 확인 구간 (weak phrase) | 구현 완료(후보 제시만) | `weak-phrase.js candidates`<br>사용처: `monthly-practice-plans.js:186`, `vocal-lab.js:692` | 반음 편차가 25cent 이상인 음을 후보로 낸다. 저장하지 않으며 "정답 판정 아님". [코드] |

### 2.4 곡·레퍼토리

| 기능 | 상태 | 근거 | 비고 |
|---|---|---|---|
| 곡 추가·수정·중복 방지 | 구현 완료(약한 규칙) | `core.js:177 VZ.addSong`, `views-main.js:663` | 규칙: `title.trim().toLowerCase()` 일치 + `show` 완전 일치.<br>NFKC·공백·괄호 정규화는 없다. 5.3 참고. [코드] |
| 별칭 `aliases`, AR 링크 `arLinks` | 구현 완료 | `views-main.js:655` | 별칭은 최대 20개. 파일명 매칭과 picker 검색에 쓰인다. [코드] |
| STT 곡 제안 (탭할 때마다 유료) | 구현 완료 | `app/song-suggestions.js` (Edge `vzip-song-stt`) | 30초 클립. 결과는 `vocal_song_texts(kind='recognition')`에 저장한다.<br>지정은 `M.assignSongSafe` CAS로 한다. [코드] |
| 서버 자동 곡 인식 (월 상한 $2) | 구현 완료(코드) | `worker/analysis-worker.mjs` 'song' 작업<br>`20261115_auto_stt_budget.sql` | 자동 지정은 하지 않는다. top3를 `review`에 두고 사용자 승인을 받는다. [주석] |
| 레퍼토리 (상태·숙련도·구분·원어·역할·메모·대표 테이크) | 구현 완료 | `repertoire-model.js repertoire()`, `repertoire.js` | `songs[].repertoire`, `ownerId` 필수(로그인). [코드][테스트] |
| 키 (원키·연습키·공연키·조옮김 메모) | 구현 완료 | `song-keys.js parse/relative/of`<br>`repertoire.js saveKeys` | 텍스트 그대로 저장한다. 악보 조표로 자동 제안. [코드][테스트] |
| MR 파일·YouTube MR | 구현 완료 | `song-mr.js addFile`, `songs[].mrTracks` | R2 원본, 최대 100MB. MR 키 맞추기는 `mr-key-shift.js`. [코드] |
| 원곡(AR) 파일·멜로디 추출 | 구현 완료 | `song-ar.js`: `arFile`, `arReference` | 원곡 기준 맞은 음 비율에 쓰인다. [주석] |
| 가사·번역·가사 외우기 | 구현 완료 | `songs[].lyrics`, `translation`, `lyricsMemo`<br>`lyrics-memo*.js` | `lyricsMemo.hard` / `known`: 줄 인덱스. [코드][테스트] |
| 공연 아카이브 | 구현 완료 | `repertoire-model.js performance/session/stats`, `performances[]` | 상태 preparing / completed / cancelled. 오디션 종류는 없다. [코드] |

### 2.5 악보·추천

| 기능 | 상태 | 근거 | 비고 |
|---|---|---|---|
| PDF 악보 보관 | 구현 완료 | `scores.js`, `songs[].scores[]` | R2 `u/<user>/<scoreId>/original.pdf`, 50MB. [코드] |
| OMR → MusicXML | 부분 구현(PoC) | `score-omr.js`, `worker/omr-worker.mjs` | Audiveris. 미리보기·다운로드. 채점에는 쓰지 않는다. [주석] |
| 필기·스티커 메모·표기(숨표·반복·컷·시작점) | 구현 완료 | `score-ink-model.js`, `score-mark-model.js`<br>`scoreAnnotations[]` | 스트로크는 불변이고 수정하면 새 id로 저장된다. [주석] |
| 레슨 지적 체크(마디 범위) | 구현 완료 | `score-points-model.js` kind `score-point` / `score-point-run` | 마디 `{from,to}`, 태그, `lessonId`, 실행 결과 kept/missed. [주석][테스트] |
| 마디 ↔ MR 싱크 | 구현 완료 | `score-sync-model.js`, `scores[].mrSync` | 악보당 MR 최대 4개. [코드] |
| 악보 기준 음역 | 구현 완료 | `score-range-model.js:305 reference` → `songs[].vocalRange` | 사용자가 확인해야 저장된다. [코드] |
| 음표 단위 악보 비교 | 구현 완료 | `score-note-compare.js` → `songs[].noteCompare.takes[recId]` | 성장 지표 "악보 기준 맞은 음 비율"의 근거. [주석] |
| 오늘 부를 곡 | 구현 완료 | `song-pick-model.js pick`<br>`design-system/student-home-app.js:70` | 공연 D-30, 레슨 D-14, 숙제, 14일 미가창, 처음. 저장하지 않는다. [코드][테스트] |
| 곡 룰렛 | 구현 완료 | `song-roulette.js`, `VzipSongPick.random` | 저장하지 않는다. [코드] |

---

## 3. 데이터 구조

### 3.1 저장 위치

| 데이터 | 기기 | 클라우드 | 작성자 → 독자 |
|---|---|---|---|
| 녹음 원본 바이트 | IndexedDB `vocalzip_media_v1`/`recordings` (계정별 DB 이름 `VzipAccountScope.mediaDb()`)<br>필드 `blob`, Safari 실패 시 `bytes`(ArrayBuffer) | R2 `u/<user>/<id>/…`<br>예전 Supabase Storage `vocal-recordings/<user>/<id>.<ext>` | `M.saveBlob` / `M.importFile` / `backupLocal` → `M.src`, analysis |
| 녹음 메타데이터 | 같은 IDB 레코드(바이트 포함) | Supabase `vocal_media(id, user_id, metadata jsonb, updated_at)` | `M.update` → `vzipCloudMediaUpdate`(patchMedia, CAS 경로)<br>서버 워커는 `metadata.analysis` 키만 쓴다 |
| 양쪽 귀 사본 | 같은 IDB 레코드의 `playbackBlob` / `playbackBytes` | R2 `u/<user>/<id>-both/…`, 메타 `playback` | `M.savePlayback` |
| 곡·레퍼토리·악보 목록·MR·AR·가사·평가·지적·계획 | localStorage `vocal-zip_mvp_v1` (`app/core.js:6`) | Supabase `vocal_data.payload` (같은 JSON) | `VZ.change` → cloud-sync merge (`data-merge.js`) |
| 참고 가사·STT 전사 | localStorage 캐시(`vzip_song_suggest_v2:*` 등) | `vocal_song_texts(user_id, kind 'reference'\|'recognition', record_id, transcript ≤1600, source, deleted_at)` | `song-suggestions.js` / 서버 워커 |
| 서버 분석 작업 | — | `vocal_analysis_jobs` (소유자는 읽기만 가능) | 워커 → `server-analysis.js` |
| 정밀 측정 결과 | IDB `vocalzip_precision_v1`/`results` (append-only) | 없음 | `precision-analysis.js` |
| 소리 길 캐시 | IDB `vocalzip_voice_path_v1[_account_…]` (최대 60개) | 없음 (`songs[].voicePathBaseIds`만 동기화) | `voice-path.js` |
| 악보 PDF, MXL, 필기 그림, MR·AR 파일, 공연 첨부 | — | R2 | 각 모듈 |
| 설정·체크포인트 | localStorage `vzip_auto_analysis_v1`, `vzip_mr_reanalyze_rate_v1`, `vzip_lyrics_memo_stage`, `vzip_import_hub_conditions_v1` 등 | 없음 | 기기별 편의 설정 |

### 3.2 미디어 항목 (IDB 레코드 = `vocal_media.metadata` + 바이트)

`M.capture` → `views-main.js:600`, `M.importFile` (`media.js:228`), `cloud-sync.js:409 baseMetadata`를 합쳤다. [코드]

```
{ id, name, nameMode:'auto'|'manual', autoName,
  created(ms), recordedDate:'YYYY-MM-DD', dateSource:'recorded'|'metadata'|'filename'|'manual'|'file-modified', dateTag,
  type, size, durationSeconds, waveform:[≤512 peaks]           // waveform: 녹음 화면에서 녹음한 것만 있음
  source:'practice'|'lesson'|'import'|'record'|'practice-room'
  songId, song(표시용 라벨 사본), songSource('user' 등)
  recordingCategory?:'song'|'lesson'|'training'|'room', occasion?:'performance'|'lesson'|'practice'
  rating?:1..5|null (내 만족도), review?:string≤3000 (감상 메모)
  storageProvider?:'r2', r2Key, r2Etag, path(예전 Supabase), legacyStorage
  originalMedia, audioExtraction, losslessFlac, originalFilename, fileHash, importedAt, sourceType, recordedAtSource
  accountOwner, localRevision, pendingUpload, recovered, cloudEditBase
  analysis?: (3.3) , playback?: {v:1,on,kind:'both-ears',type:'audio/flac',size,r2Key?,storageProvider?}
  voicePathSeparation?: {version:'vp-sep-1', requestId, source, state, …} }
```

- 목록을 만들 때 `local` / `cloud` 플래그를 붙인다.
  - 같은 id이면 클라우드 메타가 이긴다. 바이트는 기기 것을 유지한다(`media.js:84 mergeCloud`).
  - 정렬 키는 `M.dateOf`: `recordedDate`가 있으면 그것, 없으면 `created`. [코드]
- `rating`, `review`, `waveform`은 importer의 화이트리스트에 없다.
  - 백업이 끝난 뒤 별도의 `vzipCloudMediaUpdate`로 올라간다(`media.js:583`). [코드]

### 3.3 분석 요약 `analysis` (`vocal_media.metadata.analysis`)

```
{ v:2, at, seconds,
  scope:{kind:'whole-recording', cut, separationWanted?, separationTried?},
  confidence:{ pitchConfidence, pitchMethod:'harmonic-octave-continuity-v2', sourceVerified:false,
               octaveFoldedFrames, spikeFramesRemoved, lowConfidenceFrames,
               voiceOverMrDb, separated, tuningFrom:'a440'|'mr', voicedShare,
               mrRemoved?:{trackId, offsetSeconds, speed, removedDb}, aiSeparated? },
  metrics:{ voicedSeconds,
    intonation:{meanAbsCents, within20(%), tuningCents, notes},
    stability:{wobbleCents, notes},                              // ≥0.5s 지속음, 비브라토 성분 제외 흔들림(중앙값)
    vibrato:{share(%), rateHz, extentCents, regularity, notes},  // ≥0.6s 음 기준
    range:{low, high, lowCents, highCents, peak,
           instantaneous:{note,cents,t,confidence,scope},        // 성장 비교에 사용 안 함
           validHigh:{note,cents,t,duration,confidence,spreadCents,times:[{t,duration}×≤3]},
           stableHigh:{…같은 형태}, main:{low,high,lowCents,highCents,percentiles:[10,90]}, criteria:{…}},
    breath:{phrases, medianPhrase, longestPhrase, medianGap},
    phrases:{v:1, rows:[[start s, dur s, medianMIDI, intonation|null, wobble|null] ×≤160]},
    pitchBands:{v:1, minSeconds, wobbleSeconds:0.5, rows:[[MIDI, n≥0.2s, meanHeld, longest, n≥0.5s, meanWobble|null]]} },
  history?:[이전 요약 ×≤5], mrAlt?:{…MR 빼고 잰 두 번째 측정} }
```

- 근거
  - `vocal-analysis.js:466-475`, `:514-516`
  - `analysis.js:52-57 HISTORY_KEEP=5`
  - `mr-reanalyze.js:136` [코드]
- 곡선(curve)과 음표(notes)는 **저장하지 않는다**.
  - 자세히·시트·구간 A/B·음높이 확인 구간은 매번 기기에서 다시 디코드·분석한다(`analysis.js:282 openRecordingAnalysisSheet` "save:false"). [코드]

### 3.4 곡 레코드 `songs[]` (`vocal_data.payload.songs`)

```
{ id, title, show, created, updatedAt(core.js가 찍음), aliases:[≤20], arLinks:[{id,label,url}],
  lyrics, translation, lyricsMemo:{level, source, hard:[줄], known:[줄], translationHard, translationKnown, updatedAt},
  repertoire:{ ownerId, status:'interest'|'planned'|'practicing'|'ready'|'paused', kind:'solo'|'duet'|'ensemble',
               role, language, memo, skills:{lyrics,melody,breathing,expression,overall: 1..5},
               originalKey, practiceKey, stageKey, transposeNote, keysAt, takeId },
  mrTracks:[{id, kind:'file'|'youtube', title, r2Key, size, deleted?, …}],
  arFile:{id, r2Key, …}, arReference:{packed notes, model/analyzer version, sha256}, arCompare,
  scores:[{id, songId, fileName, r2Key, size, uploadedAt, updatedAt, title?, originalKey?(구), practiceKey?(구),
           mrSync:{[trackId]: packed anchors}, deleted?}],
  vocalRange:{version:1, low, high, lowMidi, highMidi, source:'score'|'manual', scoreId?, part?, partId?, transposition?, confirmedByUser, updatedAt},
  noteCompare:{takes:{[recordingId]: {state, s, score, ver, part, shift, …}}},
  voicePathBaseIds:[…] }
```

- 근거: `repertoire-model.js:10-20`, `song-keys.js:1-8`, `song-mr.js:2-3`, `song-ar.js:1-11`, `scores.js:80`, `score-sync.js:544`, `score-range-model.js:305`, `lyrics-memo.js:2-3`, `voice-path.js:23`. [코드·주석]
- **장르·음역대(가수 기준)·연습 목적·완성도 %·목표 공연 링크 필드는 곡에 없다.**
  - 목표 공연은 반대 방향으로만 연결된다: `performances[].songLinks[{songId,title,show}]`.

### 3.5 `vocal_data.payload`의 다른 목록 (이 영역의 kind)

| 목록 | kind / id 접두 | 형태 | 근거 |
|---|---|---|---|
| `comparisonReports` | `listen-verdict` (`listen:…`) | `{songId, firstId, secondId, firstDate, secondDate, firstRange:{start,end}\|null, secondRange, overall:'first'\|'same'\|'second', tags:{path,pitch,breath,power,expression}, memo, judge:'me'\|'teacher', teacher(이름 텍스트), lessonId, blind, judgedDate, created}` | `listen-verdict-model.js:12-18` |
| `comparisonReports` | `vocal-lab` | `{songId, song, mediaIds, activeId, metric, snapshots:[{id,date,name,rating,analysis}]}` | `vocal-lab.js:1240` |
| `practicePlans` | `monthly-vocal` | `{songId, metric:'intonation'\|'stability'\|'phrase'\|'vibrato', segmentStart, segmentEnd(초), minutes, days, reviewRecordingId, sourceMonth}` + 날짜별 `dailyGoals` | `monthly-practice-plans.js:89` |
| `practicePlans` | `period:'ai-exercise'` | `{songId, mediaId, segmentStart, tip{…}}` | `vocal-lab.js:1230` |
| `practicePlans` | `period:'vocal-growth-ai'` | `{songId, mediaIds, evidenceKey, text}` | `vocal-lab.js:968` |
| `practicePlans` | 곡 점검 "맞아요" ROW | `{kind:ROW, v:1, ids:[recId]}` | `song-check.js:61` |
| `practicePlans` | `level-state`, `skill-step:<area>:<n>` | 기본기 단계 (4.9 참고) | `levels-model.js:20-25` |
| `scoreAnnotations` | stroke / memo / mark, `marker-preset` | 스트로크 레코드 `{version:1, ownerId, songId, scoreId, r2Key, pdfHash, page, tool, points/rect, mark?, role?, measures?}` | `score-ink-model.js:1-45` |
| `scoreAnnotations` | `score-point` / `score-point-run` | `{songId, scoreId?, measures:{from,to}, text, lessonId?, tag?, retired?, stay?, fromMark?}` / `{date, at, results:{[pointId]:'kept'\|'missed'}, mode, recordingId?}` | `score-points-model.js:10-20` |
| `performances` | — | `{ownerId, title, start, end, status, venue, company, role, casting, team, memo, sessions[], songLinks[], assets[]}` | `repertoire-model.js:22` |
| `lessons[].recordings` | — | `[{id, note}]` (레슨에서 녹음할 때 추가) | `views-main.js:607` |
| `practices[].mediaIds` | — | 연습 행 ↔ 녹음 | `media.js:146 owners()` |

---

## 4. 화면·경로

| 경로 | 화면 | 탭 | 진입 |
|---|---|---|---|
| `#/record?song=&lesson=&goal=` | 녹음 | record | 하단 탭, 곡 상세, 레슨, 목표 행, 룰렛 "이 곡 부르기" |
| `#/songs`, `#/library` | 내 곡 / 전체 녹음 | songs | 하단 탭 |
| `#/song/<id>` | 곡 상세: 녹음·가사·악보·레퍼런스(`ar`) 탭 + 레퍼토리 슬롯 | songs | 내 곡 |
| `#/take/<id>[?detail=1&from=growth]` | 녹음 화면(분석 결과·자세히) | songs / growth | 곡 상세 녹음 행, 성장 |
| `#/analysis/<id>` | → `#/take/<id>?detail=1`로 리다이렉트 | growth | 예전 링크 |
| `#/import-hub` | 기존 자료 가져오기 | keep | 전체 녹음 + |
| `#/song-suggest`, `#/song-transcript` | 곡 확인(STT), 전사 확인 | keep | 보관함 |
| `#/song-mismatch` | 곡 점검 | growth | 성장 |
| `#/library-tidy`, `#/past-link` | 녹음 정리, 지난 녹음 묶기 | keep | 보관함 |
| `#/upload-check`, `#/storage`, `#/processing-log` | 진단·저장 공간·처리 기록 | keep | 설정 |
| `#/listen` | 듣고 고르기 | growth | 성장 |
| `#/growth-song/<id>` (= vocal-lab), `#/vocal-lab` | 곡 분석 | growth | 성장, 녹음 화면 |
| `#/growth-changes`, `#/growth-ear`, `#/growth-report` | 무엇이 달라졌나, 귀와 숫자, 결과 리포트 | growth | 성장 |
| `#/voice-path[/<songId>]` | 소리 길 흔적 | growth | 단계, 성장·곡, 곡 분석 |
| `#/precision-measurement`, `#/precision-report` | 정밀 측정 | growth | 성장 |
| `#/performances`, `#/show/<id>` | 나의 공연 | calendar | 캘린더 |
| 시트(경로 없음) | 레퍼토리 상태·숙련도·키·메모, 대표 테이크 선택, 악보 필기·싱크·OMR·음역, 곡 룰렛, 녹음 정보 수정 | — | 각 화면 |

---

## 5. 관계·집계 규칙

### 5.1 연결 id

- **녹음 → 곡**: `media.songId`. `media.song`은 표시용 사본이다.
  - 곡 삭제(`views-main.js:871`)는 곡 레코드만 지운다. 녹음의 `songId`는 지워진 id를 그대로 가리킨다.
  - 화면에서는 `VZ.songTitle` = '' 이므로 "곡 미지정"으로 보인다. [코드]
- **녹음 → 레슨·연습**: 녹음 쪽에는 필드가 없다. 반대 방향으로만 연결된다.
  - `lessons[].recordings[].id`
  - `practices[].mediaIds[]`
  - 목표 수행 기록(goal-routines)
  - 첫 번째로 찾은 것이 소유자다(`media.js:146-160 M.owner`). [코드]
- **유형**: `M.recordingCategory` = 명시값 → 출처·연결 → 'song'. 공연은 태그.
- **대표 테이크**: `songs[].repertoire.takeId`. 녹음이 삭제되면 `data-merge.unlinkMedia`가 비운다. [코드]
- **평가**: `comparisonReports.firstId` / `secondId`. 녹음이 삭제되면 ''로 바뀌고 평가·날짜는 남는다. [코드]
- **월간 계획 구간**: `practicePlans.reviewRecordingId`. 녹음이 삭제되면 ''. [코드]
- **삭제 시 정리되지 않는 참조**(위험 7.3)
  - `practicePlans(ai-exercise).mediaId`
  - `scoreAnnotations(score-point-run).recordingId`
  - `songs[].noteCompare.takes[recId]`
  - `comparisonReports(vocal-lab).mediaIds` / `snapshots`
  - `unlinkMedia`가 이 필드들을 다루지 않는다(`data-merge.js:63-91`). [코드]

### 5.2 시간·개수

- 녹음 길이 = `durationSeconds`.
  - 녹음은 엔진 경과 시간, 가져오기는 메타데이터 또는 `M.measure`를 쓴다.
  - 연습 시간으로 환산하는 규칙은 `PRACTICE_TIME_CONTRACT.md`, `recording-time-model.js`(`rec-time:<day>:<song>` 자동 행)이 담당한다. 이 문서의 범위 밖이다.
- 날짜 = `M.dateOf`(recordedDate 우선).
  - 녹음은 **시작 시각** 기준이다(`views-main.js:581`).
- 곡 최근 활동 `VZ.songActivity` = 연습 행·완료 레슨·녹음 중 가장 최근 날짜(`core.js:185`).
  - 같은 값을 오늘 부를 곡(`song-pick-model`)이 따로 계산한다(중복 로직).

### 5.3 중복 방지

| 대상 | 규칙 | 한계 |
|---|---|---|
| 곡 | `VZ.addSong` / 곡 폼: `title.trim().toLowerCase()` + `show` 정확히 일치 (`core.js:180`, `views-main.js:663`) | NFKC·전각·공백·괄호("(Reprise)")·띄어쓰기 차이는 다른 곡으로 취급한다.<br>legacy `media-upload-queue.js:39`는 `show`를 무시한다.<br>STT 매칭(`song-text-match.mjs normalizeText`: NFKC+소문자+기호 제거)과 규칙이 다르다. |
| 녹음 파일 | 가져오기: `fileHash` 또는 원래 이름+크기 또는 base+크기 (`import-hub.js:111-139`) | 녹음 화면 녹음은 해시가 없다(새 Blob). |
| 녹음 이름 | `M.autoName`: "곡 YYYY.MM.DD" 이후 번호 (`media.js:122`) | 표시 이름일 뿐 id가 아니다. |
| 공연 회차 | 날짜·시간·회차가 같으면 거부 (`repertoire-model.js:29`) | — |
| 평가 쌍 | 세션에서 이미 평가한 쌍은 제외 (`listen-session-model.js pairKey`) | 시트에서 직접 남기면 중복 가능. |
| 원키·연습키 | 곡 한곳(`repertoire`)에 저장한다. 예전 `scores[]` 키는 `keysAt` 전까지만 읽는다. | — |

### 5.4 측정 비교 가능성 (녹음 조건 차이)

- **방법**: `methodOf` = `aiSeparated` / `mrRemoved` / `asRecorded` (`overall-growth-model.js:25`).
  - "같은 곡 같은 방법"만 짝을 짓는다(`growth-changes-model.js:107-128`).
  - 방법이 다르면 "비교할 수 없어 뺀 것"으로 보내고, MR을 빼고 다시 재도록 제안한다(`remeasure`).
- **mrAlt**(growth-method-fix #474): 녹음 그대로 믿을 만한 녹음도 MR 빼고 잰 결과를 `analysis.mrAlt`로 남긴다.
  - 그 쌍에서만 대체해 견준다(`viaAlt`). [코드][테스트]
- **안정성·고음**은 다음 경우 `state:'changed'`(변화 관찰, 판정 없음)가 된다(`growth-metrics-model.js:268-275`).
  - 한쪽이라도 MR을 뺀 녹음
  - AI 분리 여부가 다른 쌍
- **판정 보류**: 같은 날 쌍, v1/v2 혼합, 신뢰 미달, 음 수 부족, 프레이즈 매칭 3개 미만, 템포 비율이 0.85–1.15 밖, 키 이동(주 음역 양끝이 같은 방향으로 2반음 이상).
- **같은 날 여러 테이크**: 모두 / 하루 평균 / 신뢰도 높은 것 / 가장 좋은 것 (`SAME_DAY`).
- **귀와 숫자**: 같은 방법·같은 버전의 쌍만 집계한다(`ear-agreement-model.js` 머리 주석).
- **정밀 측정 비교**: task·vowel·environment·loudness·source='clean'·파라미터·구간이 모두 같아야 한다(`precision-report-model.js compare`). [코드]
- **기록되지 않는 녹음 조건**: 마이크·장소·거리·이어폰·MR 볼륨. 분석에는 `voiceOverMrDb`와 `tuningFrom`만 남는다.

### 5.5 직접 측정 vs 추정

| 값 | 성격 |
|---|---|
| 음높이(f0) 궤적, 음정 편차(cent), 지속음 흔들림, 비브라토 rate/extent/regularity, 프레이즈 길이·숨 간격, 음역(유효·안정·주 가창) | **직접 측정**(신호처리). 다만 목소리·반주 분리는 추정이다(`sourceVerified:false`). |
| 음정 "정확도" | 가장 가까운 반음과의 거리다. **맞는 음인지는 판정하지 않는다.**<br>악보·원곡 비교가 저장돼 있을 때만 "맞은 음 비율"을 쓴다. |
| 파사지오 | **추정·참고만**. 음높이별 흔들림이 급증하는 대역이 녹음 5개 이상 중 절반 이상에서 반복될 때만 표시한다. "음정 데이터만으로 판별 불가". |
| MR 뺀/AI 분리 결과 | 분리 흔적이 섞인 **추정**. 흔들림 지표는 참고로만 쓴다. |
| 정밀 측정 jitter·shimmer·HNR·CPP·H1-H2·포먼트 | 측정. 다만 "생리 추론·임상 보정 없음", 전환 후보는 M1/M2 분류가 아니다(`precision-transitions.js:1`). |
| 호흡 "지지" | **측정값 없음**. 프레이즈 길이와 "스~" 지속 시간(기본기)은 호흡 "유지·길이"의 대리 지표다. |

---

## 6. 새 요구사항과의 겹침

### 6.1 4.2 레퍼토리 필드 매핑

| 요구 필드 | 기존 필드·함수 | 판정 |
|---|---|---|
| 배역 | `repertoire.role` (텍스트)<br>공연 쪽 `performances[].role`, `sessions[].role` | **재사용** |
| 언어 | `repertoire.language` (곡 정보 시트 "원어", 자유 텍스트) | **재사용**(선택지 정규화는 확장) |
| 장르 | 없음. `repertoire.kind`는 솔로/듀엣/앙상블 구분이다. | **신규** (`repertoire.genre` 권장) |
| 원키 / 연습키 | `repertoire.originalKey`, `practiceKey` (+`stageKey`, `transposeNote`), `VzipSongKeys.of/parse/relative` | **재사용** |
| 음역 | 곡 기준: `songs[].vocalRange` (악보·수동, 확인됨)<br>내 실측: 녹음별 `analysis.metrics.range`, 기간별 `growth-range-model.js`(자주 닿은 최저·최고음), 악보 파트 자동 범위(저장 안 함) | **재사용 + 확장**: 곡 상세에 "곡 음역 vs 내 음역"을 한곳에 보여 주기 |
| 연습 목적 | 곡 단위 필드는 없다.<br>근접: 월간 계획 `practicePlans(monthly-vocal).metric`, `practices[].practiceMode` / `technique`, `repertoire.status`(연습 예정/연습 중) | **신규** (`repertoire.purpose` 다중 선택). 계획의 metric과 어휘를 맞춘다. |
| 어려운 구간 | 세 가지 단위로 흩어져 있다.<br>① 가사 줄: `lyricsMemo.hard`<br>② 악보 마디: `score-point.measures{from,to}`(+text, tag, lessonId)<br>③ 녹음 초: `practicePlans(monthly-vocal).segmentStart/End` + `reviewRecordingId`<br>후보 제시: weak-phrase, `analysis.metrics.phrases.rows` | **확장**: 통합 "구간" 엔티티 또는 뷰가 필요하다. 마디 ↔ 초 변환은 `score-sync` 앵커로 일부 가능(MR 기준). |
| 악보·MR | `songs[].scores[]`, `mrTracks[]`, `arFile`, `arLinks` | **재사용** |
| 관련 녹음 | `media.songId`로 필터(`M.list`), 유형 필터 `M.songSearchEligible` | **재사용** |
| 완성도 | `repertoire.skills.overall` (1–5)<br>`VzipArchive.proficiency` = 5개 숙련도 평균<br>상태 'ready'(공연 가능) | **재사용**(수동). 자동 완성도는 없다. |
| 목표 공연·오디션 | `performances[]`(status 'preparing', start, songLinks) → `song-pick` "공연 D-n"<br>오디션 종류는 없다. | **확장**: performances에 `kind:'audition'` 추가, 또는 목표(goal) 엔티티와 연결 |
| 연습 이력 | `VZ.songActivity`, `practices.filter(songId)`, 녹음 날짜, 레슨 `songIds`, `score-point-run` | **재사용**(곡 상세 집계 뷰는 확장) |
| 관련 분석 | `#/growth-song/<id>` (vocal-lab)<br>`VzipGrowthMetrics.songReport`<br>`best-take-model`, `listen-verdict` 목록<br>`noteCompare`, `song-check` | **재사용** |

### 6.2 4.7 우수 녹음 "구간" 저장(타임스탬프)

**결론: "잘된 구간"을 저장하는 전용 모델은 없다.** 재료가 되는 구간·타임스탬프 모델은 아래와 같다.

| 기존 모델 | 단위 | 저장 | 재사용 가능성 |
|---|---|---|---|
| 평가 `firstRange` / `secondRange {start,end}` | 녹음 초 | 동기화됨(`comparisonReports`) | 구간 형식으로 가장 가깝다. 다만 "두 녹음 비교" 맥락에 묶여 있다. |
| `practicePlans(monthly-vocal).segmentStart/End + reviewRecordingId` | 녹음 초 | 동기화, 녹음 삭제 시 id 정리 | "연습할 약한 구간". 의미가 반대다. |
| `practicePlans(ai-exercise).segmentStart + mediaId` | 시작 초만 | 동기화, 삭제 정리 없음 | — |
| `score-point.measures` / `score-point-run.recordingId` | 악보 마디 | 동기화 | 마디 단위 메모. 녹음 시각이 없다. |
| `analysis.metrics.range.validHigh.times[]`, `phrases.rows[start,dur]` | 녹음 초 (자동) | `vocal_media` | 자동 "순간"이다. 사용자 선택이 아니다. |
| weak-phrase 후보, 구간 A/B | 녹음 초 | **저장 안 함** | UI 재사용(구간 재생·A/B) |
| 재생 구간(`listen-verdict.js`, `segment-ab-ui.js` 플레이어) | — | — | 구간 재생 코드 재사용 |
| 감상 메모 `media.review`, 레슨 `recordings[].note`, 만족도 `rating` | 녹음 전체 | 동기화 | 타임스탬프 없음 |
| `lyricsMemo.hard` / `known` | 가사 줄 | 동기화(곡 레코드) | 시각 없음 |
| 성공 감각 아카이브 | — | — | **신규** |

**권장 신규 엔티티**(설계 단계에서 확정)
- 동기화 목록의 새 kind로 둔다. 예: `comparisonReports` 또는 새 `vocalMoments`.
- 형태(안): `{id, kind:'take-moment', mediaId, songId?, start, end, label, sensation(감각 메모), tags(listen TAGS 재사용), source:'me'|'teacher', lessonId?, created, updatedAt}`
- 녹음 삭제 시 `data-merge.unlinkMedia`에 정리 규칙을 반드시 추가해야 한다.

### 6.3 4.9 기술 지표 — 측정값 현황

| 지표 | 곡 녹음 분석(`analysis.metrics`) | 기본기 단계(`levels-model.js` SKILLS, 오늘의 연습 측정) | 정밀 측정·소리 길 | 판정 |
|---|---|---|---|---|
| 음정 안정성 | `stability.wobbleCents`(≥0.5s, 비브라토 제외) → 성장 'stability'<br>고음 구간 `pitchBands` → 'high' | 'sustain' 롱톤 SD(cent)<br>'pitch' 홀드 개수, 스케일 % | 정밀 `stability`, `drift`, jitter<br>소리 길 이어짐(pitch SD·drift) | **측정 있음**. 재사용 |
| 비브라토 | `vibrato.{share,rateHz,extentCents,regularity}`. 성장 판정 지표는 아니다(월간 계획 "참고") | 'vibrato' 5단계(tail·value 초·regular·cued·variants·vowels) | 소리 길 VIB 임계값<br>정밀 과제 'vibrato' | **측정 있음**. 성장 판정은 미정 |
| 파사지오 | `pitchBands` → `passaggioOf` / `passaggioRecurring` (참고만) | 'path' 사이렌(반음 수·breaks·flips) | 정밀 transitions(acoustic change 후보, `source:'clean'`일 때만)<br>소리 길 전환(break·flip 시각) | **추정·참고**. "판정 불가" 원칙 유지 |
| 저음 | `range.low` / `lowCents`, `main.low`<br>growth-range "자주 닿은 최저음"<br>저음 안정성(흔들림) 지표는 **없다**(`pitchBands`로 계산 가능) | 'range' comfortable(low, high) | — | **부분**. 저음 구간 흔들림·유지 지표는 신규(high와 대칭으로 `zoneStats` 재사용 가능) |
| 호흡 지지 | `breath.medianPhrase` / `longestPhrase` / `medianGap`<br>성장 'phrase' = 같은 프레이즈 길이 비교(템포 보정) | 'breath' "스~" 지속 초 + `even`(세기 SD dB) | 소리 길 숨소리(HNR), 정밀 HNR·loudnessConsistency | **"지지"라는 직접 측정은 없다**. 길이·고른 세기만 측정한다. 자가 평가·선생님 평가가 필요하다. |

- 기본기 단계 측정은 곡 녹음이 아니라 오늘의 연습 아이템의 `practices[].dailySet.items[].measures`에 저장된다(`levels-model.js:323 measurements`). 다른 문서(연습)와 경계가 겹친다.

### 6.4 재사용 / 확장 / 신규 요약

- **재사용**: 미디어 저장·업로드 계약, `analysis` 요약, 성장 지표 모듈(`VzipGrowthMetrics`), 평가·세션·베스트 테이크, 레퍼토리·키·MR·악보·지적, 곡 추천.
- **확장**
  - 레퍼토리: 장르, 연습 목적, 목표 공연·오디션
  - 구간 통합 뷰
  - 저음 구간 지표
  - 녹음 조건 메타데이터(마이크·장소·MR 유무)
  - 곡 정규화 키
- **신규**
  - 성공 감각 구간 아카이브
  - 호흡 지지 자가·교사 평가
  - 곡별 연습 이력 타임라인(뷰)

---

## 7. 통합 위험

| # | 위험 | 심각도 | 내용 |
|---|---|---|---|
| 7.1 | 곡 레코드 단위 LWW | **높음** | `data-merge.js:30-36`은 레코드 전체를 `updatedAt`으로 비교한다.<br>곡 한 레코드에 레퍼토리·키·가사·lyricsMemo·scores(mrSync)·mrTracks·noteCompare·arReference가 모두 들어 있다.<br>두 기기가 같은 곡의 **다른 필드**를 동시에 고치면 한쪽 수정이 사라진다.<br>planner가 곡에 필드를 더 얹으면 위험이 커진다. **곡과 분리된 레코드를 권장한다.** |
| 7.2 | localStorage 용량 | **높음** | `vocal-zip_mvp_v1`은 iPhone Safari에서 약 5MB다(`storage.js:37` 주석).<br>곡마다 `arReference` 팩, `noteCompare.takes`, 가사, mrSync, 필기 스트로크(`scoreAnnotations`)가 쌓인다.<br>planner 일지·계획까지 들어가면 "저장하지 못했어요"가 날 수 있다. |
| 7.3 | 녹음 삭제 시 남는 참조 | 중간 | `ai-exercise.mediaId`, `score-point-run.recordingId`, `noteCompare.takes`, vocal-lab `snapshots`가 정리되지 않는다.<br>새 구간 엔티티를 만들면 반드시 `unlinkMedia`에 추가해야 한다. |
| 7.4 | 곡 삭제 시 dangling `songId` | 중간 | 녹음·평가·지적·계획이 지워진 곡 id를 그대로 갖는다.<br>서버 곡 인식 큐는 `songId`가 비어 있을 때만 작업을 등록하므로 다시 분류되지 않는다.<br>R2의 악보·MR·AR 객체가 고아로 남는다. [코드: 곡 삭제는 `d.songs.filter`만 한다] |
| 7.5 | 곡 중복 | 중간 | 정규화가 약해서(5.3) 중복 곡이 생기면 녹음·성장·레퍼토리가 쪼개진다.<br>legacy 경로는 규칙이 다르다. |
| 7.6 | 측정 이중 기록 | 중간 | 기기 분석·서버 vocal·AI 분리·mr-reanalyze가 같은 `analysis`를 덮어쓴다(이전 것은 history 5개).<br>대체 규칙은 "신뢰 결과만 덮어쓴다"(`mr-reanalyze.js` 머리 주석)지만, 경로가 4개라 planner가 "몇 번째 측정"인지 고정해 참조하면 바뀐다. **planner에는 값 사본이 아니라 녹음 id 참조를 권장한다.** |
| 7.7 | 연습 시간 이중 집계 | 중간 | 가져오기가 연습 행(`unconfirmed`)을 자동 생성한다(`import-hub.js:297`).<br>녹음 시간 자동 행 `rec-time:`과 지난 녹음 묶기도 있다.<br>planner 일지가 녹음 길이를 다시 더하면 이중 집계된다(연습 문서 참고). |
| 7.8 | 기기 전용 결과 | 중간 | 정밀 측정(`vocalzip_precision_v1`)과 소리 길 캐시는 동기화되지 않는다.<br>다른 기기·재설치·Safari 데이터 삭제 시 사라진다. planner 기술 지표의 근거로 쓰면 기기마다 다르게 보인다. |
| 7.9 | 개인정보 | 중간 | STT 전사(`vocal_song_texts`), 평가 `teacher` 이름 텍스트, 공연 첨부가 있다.<br>`teacher`는 계정이 아니다(CLAUDE.md 4-4). 2.0 공유 시 레퍼토리 `forOwner` 투영만으로 격리된다(`repertoire-model.js:43`). |
| 7.10 | 계정 전환 | 낮음(대비됨) | `VzipAccountScope` 보호 저장, `accountOwner` 검사, 계정별 IDB 이름. [코드] |
| 7.11 | iOS Safari 제약 | 중간 | 8.2 참고. |
| 7.12 | 레거시 앱 | 낮음~중간 | `legacy.html` + 루트 v5 스크립트가 여전히 같은 저장소를 쓸 수 있다. 규칙 우회(곡 생성·업로드) 가능성이 있다. |

---

## 8. 추가 요청 (a)~(d)

### 8.1 (a) 기능 분류: 유지 / 통합 / 개선 / 제거 후보

제거는 권고일 뿐이다. 사용 빈도 데이터는 없으므로 진입 깊이와 중복으로 판단했다.

| 기능 | 분류 | 이유 |
|---|---|---|
| `M.capture` / 녹음 화면 / 녹음 유형 | 유지 | 핵심 흐름. 저장 실패 시 다운로드 대비가 있다. |
| 가져오기 허브 + 빠른 파일 가져오기 | 유지(통합 완료) | 전체 녹음 +가 허브로 통합됐다(2026-11-26). |
| 녹음 화면 `#/take` 분석 결과·자세히 | 유지(중심 화면으로) | `#/analysis`를 흡수했다(merge 6). |
| 녹음 분석 결과 보기 6종 (자세히, `openRecordingAnalysisSheet`, vocal-lab 녹음 자세히, 성장 리포트 카드, song-vocal-growth 표, 측정 방식별 비교) | **통합** | 같은 `analysis`를 화면마다 다른 렌더러로 보여 준다.<br>planner에서는 "녹음 화면 한 곳 + 요약 칩"만 쓰도록 정리하길 권장한다. |
| 비교 화면 (vocal-lab 두 녹음 비교, 처음 녹음과 비교, 구간 A/B, 듣기 평가 시트, 듣고 고르기 세션, 무엇이 달라졌나, 소리 길 기준·비교, 정밀 비교) | **통합** | "두 녹음 비교"의 입구가 8개다.<br>숫자 비교(vocal-lab)·귀 비교(listen)·구간 비교(segment-ab)를 **하나의 비교 시트**(구간 선택 → 듣기 → 평가 저장 → 숫자 보기)로 합치길 권장한다.<br>`segment-ab-ui.js`는 이미 평가 시트로 넘긴다. |
| 베스트 테이크 (곡 카드, 곡 분석 한 줄, 대표 테이크 시트) | 유지(통합 완료) | 같은 모델 `best-take-model`을 쓴다. |
| 구간 A/B | **개선**(또는 비교 시트로 통합) | 진입점이 월간 계획 카드 안에만 있어 깊다. 결과를 저장하지 않는다. |
| 음높이 확인 구간(weak-phrase) | 개선 | 월간 계획·vocal-lab 두 곳에 있다. 구간 엔티티(6.2)와 연결해야 한다. |
| 정밀 측정 | 개선(또는 시험판 유지) | 기기 전용 저장이라 planner 지표로 쓰기 어렵다.<br>동기화하든지, "연구용"으로 분리하든지 결정해야 한다. |
| 소리 길 흔적 | 개선 | 시험판. 기본기 '소리 길'(사이렌)과 이름이 겹쳐 혼동된다. |
| 곡 점검 / 곡 확인 / 서버 곡 인식 | 통합 | "이 녹음의 곡이 맞나"가 세 경로로 나뉜다(STT 제안, 서버 review, 음역 이상치). 한 큐로 합칠 것을 권장한다. |
| 녹음 정리 / 지난 녹음 묶기 / 업로드 진단 / 저장 공간 / 처리 기록 | 유지(보관함 하위) | 관리 도구. planner와 무관하다. |
| 오늘 부를 곡 / 곡 룰렛 | 유지 → planner와 **통합** | 일간 계획 추천의 원천이 될 수 있다(`song-pick-model` 사유 체계). |
| 레퍼토리·공연 | 유지 + 확장 | 4.2의 기반. |
| 키 / MR / AR / 가사 외우기 / 악보 전체 | 유지 | 성숙한 기능. |
| OMR | 개선(PoC) | 정확도 검증 전이다. 채점에 사용하지 않는다. |
| 레거시 v5 루트 스크립트 + `legacy.html` | **제거 후보** | 데이터 규칙 우회 위험이 있다. 접근 경로·사용자를 확인한 뒤 결정한다. |
| `#/analysis/<id>` 리다이렉트 | 유지(호환) | 예전 링크 보호. |

### 8.2 (b) 대용량 녹음·영상: 성능·저장 공간

| 경로 | 현재 동작 [코드] | iPhone 영향 |
|---|---|---|
| 녹음 | `MediaRecorder` chunk 1초. 메모리에 `chunks[]`를 계속 쌓다가 stop 시 하나의 Blob으로 합친다. 파형 피크는 6프레임마다 기록한다. | 긴 녹음(수십 분)은 메모리에 계속 남는다. 중간 저장이 없어 앱이 종료되면 유실된다(R05 "지속 기록" 미구현). |
| 기기 저장 | 25MB 이하만 IDB에 넣는다. 그 이상은 클라우드 필수. Blob 저장이 실패하면 `bytes` ArrayBuffer로 fallback한다(`media.js:39-46`). | `bytes` fallback 레코드는 **`M.list` → `getAll()`이 모든 바이트를 메모리로 읽는다**(Blob은 지연 로딩, ArrayBuffer는 즉시).<br>`M.list`를 부르는 곳은 82개(캐시됨). 기기 파일이 많으면 메모리 급증. |
| 업로드 후 기기 사본 | 백업 후에도 IDB 사본을 **지우지 않는다**. R2 이전 후 정리는 "별도 확인 동작"이다(`storage.js:1-4`). | 기기 저장 공간이 계속 늘어난다. Safari 저장 공간 축출 시 업로드 전 파일이 유실될 위험이 있다(R04). |
| 가져오기·영상 | `vzipPrepareMedia`가 OPFS 임시 폴더(`vzip-audio-temp-v1`)에서 추출한다. 1GB 제한. bulk(`direct`)는 기기 사본 없이 클라우드로 올린다. | 기기 사본을 만들지 않는 bulk가 적합하다. 영상 원본 자체는 보관하지 않는다. |
| 재생 | 기기 Blob → objectURL, R2 → 서명 URL. `M.prefetch`가 100개 단위로 미리 서명한다. | 스트리밍 재생이라 메모리 영향이 작다. |
| 양쪽 귀 사본 | 무손실 모노 FLAC을 같은 IDB 레코드에 `playbackBlob`(또는 `playbackBytes`)으로 저장한다. R2 `-both`로도 올린다. | **기기 저장량이 녹음 한 개당 최대 약 2배**. `bytes` fallback이면 위의 `getAll` 메모리 문제가 2배가 된다. FLAC을 재생하지 못하는 브라우저는 원본을 재생한다. |
| 분석 디코드 | 파일 전체를 읽어(≤250MB) `OfflineAudioContext` 8kHz로 디코드한다. 15분까지 Float32 모노. MR 빼기는 MR 3개까지 디코드(배치 캐시 24MB). | 압축 파일 + 디코드 버퍼 + 사본이 동시에 메모리에 있다. 15분 녹음이면 8kHz × 900s × 4B ≈ 29MB만으로는 끝나지 않는다. 원본 바이트·decodeAudioData 내부 버퍼가 더해진다. 자동 분석은 60MB 초과를 건너뛰고, 정밀 측정은 25MB 제한. |
| 분석 캐시 | 곡선은 저장하지 않으므로 자세히를 열 때마다 **재다운로드·재디코드**한다. 소리 길은 IDB 60개 캐시, 정밀 측정은 append-only로 무한 증가, MR 재분석은 속도만 기록한다. | 반복 열람 비용이 크다. 정밀 측정 store에는 상한이 없다. |
| 목록 | 곡 녹음 목록은 50개씩 그린다(`views-main.js:877`). 파형은 `waveform`이 있는 녹음 화면 녹음만 그린다. | — |

**planner가 녹음을 더 많은 곳(일지·계획 목록 썸네일·파형)에 보여 주면 나빠지는 점**
1. 가져온 파일에는 `waveform`이 없다. 파형을 보여 주려면 **디코드가 필요하다**(파일당 전체 다운로드).
   - 목록 썸네일 용도로는 불가능하다. 업로드할 때 서버에서 파형 요약을 만들어 메타에 넣는 방식이 필요하다.
2. 화면마다 `M.list()`(전체 IDB `getAll` + 클라우드 전체 페이지)를 부르게 된다. 캐시 무효화 이벤트가 많아 재조회도 잦다.
   - planner는 `M.cached()` / `M.peek()`를 쓰고, id 기반 소량 조회 API가 필요하다.
3. 미리 듣기 플레이어가 여러 개 생기면 서명 URL 요청과 동시 `<audio>`가 늘어난다. iOS는 동시 오디오와 자동재생을 제한한다(`M.stopAll`으로 하나만 재생).
4. 분석 수치를 일지에 사본으로 넣으면 localStorage 5MB 한도를 압박한다(7.2). id 참조를 권장한다.

### 8.3 (c) 데이터 라이프사이클

| 대상 | 생성 | 수정 | 연결 | 삭제 → 연결 레코드 |
|---|---|---|---|---|
| 미디어 항목 | 녹음(`views-main save` → `M.saveBlob`), 가져오기(`M.importFile`), 계정 전환 보호 저장 | `M.update`(이름·곡·유형·날짜·만족도·메모·analysis). 클라우드 CAS. 곡만 바꾸면 `assignSongSafe`. | `songId`(녹음 쪽), 레슨 `recordings[]`, 연습 `mediaIds`, 목표 수행, `repertoire.takeId`, 평가 `firstId`/`secondId`, 계획 `reviewRecordingId` | `M.remove`: 즉시 영구 삭제(D04). 클라우드 → `deleted.media` tombstone → IDB 순서.<br>`unlinkMedia`가 takeId·mediaIds·레슨 recordings·reviewRecordingId·평가 id·vocalPlanReports id를 정리한다.<br>연습 시간·메모·평가 본문은 남는다.<br>**정리되지 않는 것**: ai-exercise mediaId, score-point-run recordingId, noteCompare.takes, vocal-lab snapshots(분석 사본 포함). |
| 곡 | `VZ.addSong`, 곡 폼, GoodNotes 가져오기, legacy 큐 | 곡 폼(title·show·aliases·arLinks), 레퍼토리 시트, 키, 가사, 악보·MR·AR 추가. 레코드 전체 LWW. | 녹음 `songId`, 연습·레슨 `songId(s)`, 숙제, 공연 `songLinks`, 평가·지적·계획 `songId` | 목록에서 제거하고 `deleted.songs` tombstone을 남긴다.<br>공연 songLinks는 `unlinked:true`로 바뀐다(제목 스냅샷 유지).<br>**녹음·평가·지적·계획의 songId는 그대로 남는다(dangling)**. R2 악보·MR·AR 파일도 남는다. |
| 분석 결과 | 기기(`analyzeRecording save`), 서버 vocal 작업, AI 분리, mr-reanalyze | 재분석하면 이전 결과는 `history`로(5개). `mrAlt`는 옆에 추가. | 성장·베스트·귀와 숫자·평가 표시가 **읽기 시점에 계산**한다(사본 없음). 예외: vocal-lab 리포트 `snapshots`, `vocal-growth-ai` 텍스트. | 미디어와 함께 삭제된다. 단 vocal-lab `snapshots` 안의 분석 사본은 남는다. 정밀·소리 길은 기기 IDB에 남는다. |
| 들어 본 평가 | 평가 시트, 듣고 고르기 세션 | 편집 가능 | `songId`, `firstId`/`secondId`, `lessonId`, `teacher`(텍스트) | 삭제하면 tombstone이 남는다. 녹음이 삭제되면 id만 ''이 되고 판정·날짜는 남는다(성장 이력 보존). |
| 악보 데이터 | PDF 업로드 → `scores[]` 항목 → OMR 자동 요청. 필기·표기·지적은 `scoreAnnotations`. | 스트로크는 불변(수정 = 삭제 + 새 id). 지적은 retired/stay. mrSync는 덮어쓴다. | `songId`, `scoreId`, 지적 `lessonId`·`fromMark`, 실행 `recordingId` | 악보 항목은 `deleted` 표시(`scoresOf` 필터). 필기 ledger는 ownerId가 있는 행만 지운다. 지적은 표기가 지워져도 남는다(`markGone`). 곡을 삭제해도 R2 PDF는 남는다(7.4). |

### 8.4 (d) 영역을 넘는 사용자 흐름과 중복 입력

**흐름 A: 녹음 → 곡 → 연습 → 성장**
1. `#/record?song=` → 저장(`songId`, 유형, 메모).
2. 곡 녹음이면 `recPracticeBlock`에서 그날 그 곡의 연습 시간을 입력한다.
   - 또는 목표에 자동 연결(`goalRecordingSaved`).
   - 또는 `rec-time:` 자동 행.
   - 나중에 지난 녹음 묶기.
3. 업로드 → 서버·기기 분석 → `analysis`.
4. 성장(같은 곡 같은 방법 쌍) / 듣고 고르기 / 베스트 → 대표 테이크.

**흐름 B: 가져오기 → 곡 제안 → 레퍼토리**
1. 허브: 파일명으로 곡 제안. 0.9 이상이면 자동 선택되지만 확인은 사용자가 한다.
2. 연습 행이 자동 생성된다(`unconfirmed`).
3. 곡이 없으면 서버 STT → `#/song-suggest` 승인 → `assignSongSafe`.
4. 곡 점검(음역 이상치).
5. **레퍼토리 상태·숙련도·대표 테이크는 사용자가 따로 설정한다**(자동 반영 없음).

**같은 내용을 두 번 입력하는 지점**

| 중복 입력 | 위치 |
|---|---|
| "만족도" | 녹음 `rating` vs 연습 행 `rating`(녹음 화면은 녹음 것이 없으면 연습 것을 읽기만 함). 레퍼토리 숙련도(1–5)·평가 `overall`도 비슷한 개념이다. |
| "메모" | 녹음 `review`(감상 메모) / 연습 메모 / 레슨 `recordings[].note` / 레퍼토리 memo / 지적 text. 녹음 직후 메모가 연습 기록 메모로 이어지지 않는다. |
| 곡 | 녹음할 때 곡을 고르고, 연습 기록 시트에서 다시 고른다(`practiceSheet({songId})`로 일부 전달). 가져오기에서 곡을 지정해도 레퍼토리 상태는 별도로 바꿔야 한다. |
| 선생님 | 평가 `teacher` 텍스트와 레슨의 선생님 정보가 별도다(계정 아님). |
| 어려운 구간 | 가사 줄(외우기), 악보 마디(지적), 녹음 초(월간 계획). 같은 구간을 세 번 표시하게 된다. |
| 키 | 통합됐다(곡 한곳). 단 예전 악보 키는 첫 저장 시에만 이전된다. |
| 녹음 유형 | 녹음할 때 정하고, 레슨 녹음이면 "그날 레슨에 연결?"을 다시 묻는다. |

---

## 9. 열린 질문

1. 성공 감각 구간(4.7)은 녹음 초 단위인가, 악보 마디·가사 줄도 허용하는가? 저장 목록은 `comparisonReports` kind 추가인가, 새 컬렉션인가?
2. planner 데이터는 곡 레코드에 얹는가, 분리된 레코드인가? 7.1과 7.2 때문에 분리를 권장한다.
3. 정밀 측정·소리 길 결과를 planner 기술 지표로 쓸 것인가? 쓴다면 동기화 저장소가 필요하다(지금은 기기 전용).
4. 호흡 "지지"를 측정 지표로 둘 것인가, 자가·교사 평가로 둘 것인가?
5. 곡 정규화 키(NFKC·공백·괄호)를 도입할 때, 기존 중복 곡 병합은 사용자 확인으로만 할 것인가?
6. 비교 화면 통합(8.1)을 planner 전에 할지, 이후에 할지?
7. 업로드 완료 후 기기 사본 자동 정리 정책을 둘 것인가? iPhone 저장 공간과 R04 "최소 임시 저장"의 관계는?
8. 목록 파형을 위해 서버에서 파형 요약을 생성하는가? 지금 가져온 파일에는 `waveform`이 없다.
9. `legacy.html`과 v5 루트 스크립트를 계속 배포하는가?
10. 곡을 삭제할 때 남는 `songId`·R2 파일 처리 규칙(정리, 또는 "곡 미지정"으로 명시적 변경)?
