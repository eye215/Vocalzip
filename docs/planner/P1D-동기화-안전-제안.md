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
