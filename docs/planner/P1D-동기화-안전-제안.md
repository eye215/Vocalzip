# P1D 동기화 안전·옛 앱 호환 — 설계와 제안 (Phase 1, 2026-11-30)

이 문서는 PR 1D(동기화 안정·하위 호환)의 설계 메모와, 앱 코드만으로 고칠 수 없어 **제안으로만** 남기는 서버 변경을 적는다.
서버·SQL은 이 PR에서 바꾸지 않는다.

## 1. 제안: `vzip_push_subscriptions` 를 로그인 세션 가드 목록에 추가 (SQL, 승인 필요)

- **현황.** 로그인 세션 가드(제한 정책 `vzip_session_{select,insert,update,delete}_guard`)를 거는 표 목록은
  `supabase/migrations/20261112_device_session_contract.sql` 의 `foreach t in array array['vocal_data','vocal_media',
  'vocal_history','vocal_song_texts','vocal_analysis_jobs','vocal_billing_documents','vzip_song_stt_quota','vzip_worker_wake']`
  **SQL 안에만** 있다. 앱 쪽에는 같은 목록이 없다(`tools/ops-audit.mjs` 의 `TABLES_EXPECTED`는 존재 확인용 읽기 목록,
  `tests/active-session.test.mjs` 는 SQL 검사). 그래서 이 PR에서는 코드를 바꾸지 않는다.
- **빈틈.** `vzip_push_subscriptions`(20261123 마이그레이션)는 이 목록보다 늦게 생겨 가드가 없다. 종료된(로그아웃·다른 기기에서
  끊긴) 로그인의 JWT가 남아 있으면 자기 계정의 푸시 구독 행을 **읽고 지울** 수 있다(`select`·`delete` 권한, 소유자 RLS만).
  `vzip_push_register`/`vzip_push_unregister`(security definer)도 `vzip_session_access_allowed()` 를 보지 않는다.
  영향: 낮음(남의 계정은 못 봄, 녹음·기록과 무관). 다만 "끊긴 세션은 아무것도 못 한다"는 계약과 어긋난다.
- **제안 SQL (새 마이그레이션, 소유자 승인 후 일회성 트랜잭션).**
  ```sql
  begin;
  do $$ declare op text; name text; allowed text; begin
   if to_regclass('public.vzip_push_subscriptions') is null then return; end if;
   foreach op in array array['select','delete'] loop
    name:='vzip_session_'||op||'_guard';
    allowed:=case when op='select' then 'vzip_session_read_allowed' else 'vzip_session_access_allowed' end;
    execute format('drop policy if exists %I on public.vzip_push_subscriptions',name);
    execute format('create policy %I on public.vzip_push_subscriptions as restrictive for %s to authenticated using ((select public.%I()))',name,op,allowed);
   end loop; end $$;
  -- vzip_push_register / vzip_push_unregister 첫 줄에: perform public.vzip_assert_session();
  commit;
  ```
- **검사.** `tests/active-session.test.mjs` 의 표 목록 두 곳에 `vzip_push_subscriptions` 추가, `tests/push-subscriptions.test.mjs` 에
  "끊긴 세션은 구독을 읽지도 지우지도 못한다" 1건. `tools/ops-audit.mjs` `TABLES_EXPECTED` 에도 추가.
- **되돌리기.** 두 정책 `drop policy`. 데이터 변경 없음.

## 2. 설계: 최소 앱 버전 쓰기 잠금 (D4 · T1-10 · FR-X-02) — 읽기·잠금만, 쓰기 없음

- **표시.** payload 최상위 `appFloor`(컬렉션 아님). 읽는 모양: 숫자, 또는 `{planner:<level>, at}`(05 §3.12). `at`·`mode` 외의
  숫자 필드는 모두 레벨로 본다(나중 영역 추가에 리더 변경 불필요). 읽을 수 없는 값은 "표시 없음"(잘못 막지 않음).
  **Phase 1 은 appFloor 를 쓰지 않는다.** 쓰기는 M4(첫 플래너 쓰기)에서 `appFloor.planner = 2`, 그 릴리스의 `CLIENT_LEVEL = 2`.
- **앱 레벨.** 앱에 버전 상수가 없었다(`VZ.version='6.0'` 고정, 셸 캐시도 버전 없음). 새 상수 `CLIENT_LEVEL = 1`
  (`sync/app-floor.js`). `#/storage` 에 "앱 버전 6.0 · 플래너 레벨 1" 한 줄(09 M2 "설정 › 앱 버전" 확인용).
- **잠금 위치.** `cloud-sync.js sync()` 가 서버 행을 읽은 직후, 기기 사본을 다시 쓰거나 올리기 **전**. 막히면 그대로 돌아간다:
  업로드 0회, 이 옛 `merge()` 결과로 기기 사본을 덮지 않음, `vzip_account_dirty` 유지. 리비전 브리지(꺼져 있음)의
  `recover()` 와 파일 삭제 엔진 `prepare` 도 같은 판단(마지막으로 본 floor 기억값 `vzip_app_floor_seen_v1`)으로 멈춘다.
- **막지 않는 것과 이유.**
  - 녹음 파일 업로드(R2·Supabase 저장소 + `vocal_media` 행): payload 모양과 무관하고, 막으면 녹음이 기기에만 오래 남아
    기기 분실·Safari 정리 위험이 커진다. 파일은 업로드가 성공할 때까지 IndexedDB 에 `pendingUpload` 로 남는 기존 규칙 그대로.
    → **허용이 더 안전**하다고 판단. 녹음과 기록의 연결(practices.mediaIds 등)은 payload 라 업데이트 후 합쳐진다.
  - 기존(legacy) 파일 삭제의 `unlinkCloudMedia`: 서버 사본 자체를 복사해 묘비 한 줄만 더하는 조건부 수정(CAS)이라
    옛 모양으로 덮어쓰지 않는다(모르는 키·컬렉션 보존). 허용.
  - 레슨 영구 삭제: 서버 RPC(`vzip_delete_lesson`). 허용.
  - 임시 저장 글(`vzip_field_draft_v1:*`), 업로드 일지(`vzip_pending_media_parts_v1`): 동기화가 건드리지 않음.
- **안내.** 배너 "앱을 새로 고쳐 주세요 … 이 기기에서 쓴 기록·임시 저장 글·녹음은 모두 이 기기에 그대로 보관돼요." 버튼은
  "새로 고치기" 하나뿐(버리기·초기화 없음). 셸은 network-first(`share-worker.js`)라 새로 고치면 새 파일을 받는다.
- **업데이트 후.** 새 앱(레벨 ≥ floor)이 평소처럼 `merge(기기, 서버)` → 합집합·LWW·묘비 → 업로드.
- **되돌리기 스위치(막기 → 경고만).** `account-config.js` `VZIP_APP_FLOOR_MODE = 'warn'`(배포), 또는 floor 를 쓴 쪽이
  `appFloor.mode = 'warn'`(배포 없이 옛 앱에 도달), 또는 기기 하나의 `localStorage['vzip_app_floor_mode_v1'] = 'warn'`.
- **한계.** 이 릴리스 **이전** 앱은 표시를 못 읽는다 → 09 M2 대로 등록 릴리스 후 7일 + 소유자 기기 레벨 확인 뒤 쓰기를 켠다.

## 3. 남은 위험: `settings` 는 기기 쪽이 통째로 이긴다 (변경하지 않음)

- `merge()` 는 컬렉션이 아닌 최상위 키를 `{...서버, ...기기}` 로 합친다. `settings` 는 행 id·`updatedAt` 이 없는 객체라
  동기화하는 기기의 `settings` 전체가 서버 것을 덮는다. A 기기에서 바꾼 설정 항목이, 그 뒤 B 기기가(바꾼 적 없어도) 동기화하면
  B 의 예전 값으로 돌아갈 수 있다. 기록(곡·레슨·연습) 손실은 아니고 설정값 되돌아감이다.
- 필드별 병합을 하려면 필드별 시각이 필요하다(지금 없음). 시각 없이 "다른 쪽에만 있는 필드 보존" 정도는 가능하지만
  지운 필드가 되살아나는 새 문제가 생긴다. 그래서 **이번에는 바꾸지 않는다.** 제안: `settings` 를 쓰는 곳에서
  `settingsAt:{[field]:ms}` 를 함께 저장하고(구 앱은 무시), 병합에서 필드별 최신을 고르는 변경을 별도 PR 로.

## 4. `legacy.html` 읽기 전용 (T1-23, D6 — 화면은 남김)

- 운영(`VZIP_DEVICE_SESSIONS_ENABLED=true`)에서 이 주소는 원래부터 바로 `index.html` 로 넘어간다. 다만 넘어가기 전 본문
  스크립트가 돌 수 있어, 쓰기 막기를 `<head>` 맨 앞에 둔다.
- 막는 쓰기: `localStorage` 의 `vocal-zip_mvp_v1`, 옛 레슨 작성 임시 글 `vocalzip_lesson_draft_v1`(덮어쓰기·지우기 모두),
  `localStorage.clear()`, IndexedDB `vocalzip_media_v1` 의 put/add/delete/clear 와 DB 삭제. 다른 키(화면 설정 등)는 그대로.
- 이 화면에 남아 있을 수 있던 "저장 안 된 것"은 옛 레슨 작성 임시 글뿐이다(나머지는 입력 중인 폼 값으로 저장 시점에 사라짐).
  배너에서 읽기 전용으로 보여 주고 파일로 내려받게 한다. 기록 전체도 파일로 내려받을 수 있다. 앱으로 가는 링크.
- 옛 v5 화면 자체의 저장 코드를 시험하는 `tests/ui.spec.cjs`·`audio-import.spec.cjs`·`chunk-stream.spec.cjs` 만
  `window.VZIP_LEGACY_WRITABLE = true` 로 예전처럼 쓰게 한다(배포 파일은 이 값을 넣지 않는다).
