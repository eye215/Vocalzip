# 앱 기록 줄이기: 연습 기록 옮기기 (2026-12-06)

연습 기록(`practices`)을 하나의 큰 앱 기록(`vocal_data.payload`)에서 빼서, 한 줄에 기록 하나씩 저장하는 곳으로 옮기는 작업입니다.
어느 단계에서도 기록을 지우지 않습니다. 지운 연습 기록 표시(`deleted`, `deletedAt`)는 옮기지 않고 앱 기록에 그대로 둡니다.
악보 표시(`scoreAnnotations`)는 이번에는 옮기지 않습니다.

## 무엇이 새로 생기나

| 위치 | 새로 생기는 것 | 하는 일 |
|---|---|---|
| Supabase | `vocal_rows` 표 | 사용자·종류·번호마다 한 줄. 내용, 수정 시각(앱이 적은 값), 지움 표시, 서버 변경 시각 |
| Supabase | `vocal_rows_history` 표 | 바뀌거나 지워지기 전의 줄을 그대로 쌓음. 본인만 읽기 가능 |
| Supabase | `vocal_rows_put` 함수 | 여러 줄을 한 번에 저장. 더 새 것만 들어가고, 지움 표시는 되살리지 않음 |
| 각 기기 | IndexedDB `vocalzip_rows_v1` | 이 기기의 연습 기록 줄, 서버로 보낼 목록, 백업 |

기존 표(`vocal_data`, `vocal_media`, `vocal_history` 등)는 바꾸지 않습니다. 새 표에는 지우기 권한이 없습니다. 줄은 계정을 지울 때만 함께 사라집니다.

## 앱이 단계마다 보여주는 것 (#/storage → "연습 기록 옮기기")

| 단계 | 화면 | 기록이 있는 곳 |
|---|---|---|
| 서버 준비 전 | "서버 준비 전이에요 (SQL 적용 전). 지금은 예전처럼 앱 기록으로만 저장해요." | 앱 기록(예전과 같음) + 이 기기 저장소 사본 |
| 1단계 · 복사 중 | 앱 기록 안 / 이 기기 저장소 / 서버의 개수와 확인값, "서버로 보낼 것 없음" 또는 기다리는 개수 | 앱 기록 + 이 기기 저장소 + 서버 줄 (세 곳 모두) |
| 2단계 · 두 기기 같아요 | "✓ 두 기기 모두 같아요"와 "옮기기 마치기…" 버튼 | 1단계와 같음 |
| 아직 옮길 수 없어요 | 이유 한 줄씩 (서버 없음, 기기와 서버가 다름, 다른 기기 미확인 등) | 1단계와 같음 |
| 3단계 · 옮기기 마침 | "앱 기록 안 (서버로 가는 중인 것만)" 0개, 앱 기록 크기 전→후, "되돌리기" 버튼 | 이 기기 저장소 + 서버 줄. 앱 기록에는 아직 서버로 가지 않은 줄만 잠깐 남음 |
| 되돌린 뒤 | 다시 1단계 | 앱 기록에 다시 모두 들어감 |

화면의 연습 숫자(오늘, 기록, 성장, 캘린더)는 어느 단계에서도 같습니다.

## 순서

### 0. 적용 전 읽기 전용 확인

Supabase SQL 편집기에서 아래를 실행합니다. 읽기만 합니다. 내용은 보지 않고 개수와 크기만 봅니다.

```sql
-- 새 표가 아직 없어야 정상 (둘 다 null)
select to_regclass('public.vocal_rows') as rows_table,
       to_regclass('public.vocal_rows_history') as history_table;

-- 로그인 기기 제한 함수가 있는지 (있으면 새 표에도 같은 제한이 걸림)
select to_regprocedure('public.vzip_session_access_allowed()') is not null as session_guard;

-- 앱 기록 크기와 연습 기록 개수. 결과를 적어 두세요.
select user_id,
       octet_length(payload::text) as payload_bytes,
       jsonb_array_length(coalesce(payload->'practices', '[]'::jsonb)) as practices,
       payload->'rowsMoved' as rows_moved,
       payload->'appFloor' as app_floor
from public.vocal_data;
```

`rows_moved`는 비어 있어야 합니다.

### 1. SQL 적용

1. 저장소의 `supabase/migrations/20261206_vocal_rows.sql` 파일 내용을 전부 SQL 편집기에 붙여 넣고 실행합니다.
2. 두 번 실행해도 괜찮습니다. 기존 표는 건드리지 않습니다.

### 2. 적용 후 읽기 전용 확인

```sql
-- 둘 다 이름이 나와야 함
select to_regclass('public.vocal_rows') as rows_table,
       to_regclass('public.vocal_rows_history') as history_table;

-- 두 표 모두 rls_on = true
select relname, relrowsecurity as rls_on
from pg_class where relname in ('vocal_rows', 'vocal_rows_history');

-- 정책: vocal_rows는 own_select / own_insert / own_update (delete 없음), history는 select만.
-- 로그인 기기 제한 함수가 있으면 vzip_session_*_guard 정책도 보임.
select tablename, policyname, cmd, permissive
from pg_policies where tablename in ('vocal_rows', 'vocal_rows_history') order by 1, 2;

-- 함수가 있어야 함
select to_regprocedure('public.vocal_rows_put(text, jsonb)') is not null as put_ok;

-- 아직 비어 있어야 함
select kind, count(*) from public.vocal_rows group by kind;

-- 앱 기록은 0번과 같아야 함 (이 SQL은 앱 기록을 바꾸지 않음)
select user_id, octet_length(payload::text) as payload_bytes,
       jsonb_array_length(coalesce(payload->'practices', '[]'::jsonb)) as practices
from public.vocal_data;
```

### 3. 두 기기 모두 새 앱으로 업데이트

1. 새 앱이 배포된 뒤 iPad와 iPhone에서 앱을 열고, 새로 고칩니다.
2. #/storage 아래쪽에 "앱 버전 6.0 · 플래너 레벨 2"가 보이면 새 앱입니다.
3. 두 기기에서 "연습 기록 옮기기" 카드가 "1단계 · 복사 중"이고 "서버 연습 기록 칸에 연결됐어요."가 보이는지 확인합니다.
4. 처음 열 때 이 기기의 연습 기록이 서버로 복사됩니다. 1,000개가 넘으면 몇 번의 동기화가 필요할 수 있습니다. "서버로 보낼 것 없음"이 될 때까지 기다립니다.

복사가 진행되는지는 SQL로도 볼 수 있습니다 (읽기 전용).

```sql
select kind, count(*) filter (where not deleted) as live, count(*) filter (where deleted) as deleted
from public.vocal_rows group by kind;
```

`practices`의 `live` 개수가 0번에서 적어 둔 `practices` 개수에 가까워집니다. 기기 확인 결과는 `report` 종류로 기기마다 한 줄 생깁니다.

### 4. 확인 (2단계)

1. iPad에서 "두 기기 확인하기"를 누릅니다. 처음에는 "다른 기기에서 아직 확인하지 않았어요."가 나오는 것이 정상입니다.
2. iPhone에서 "두 기기 확인하기"를 누릅니다.
3. iPad에서 한 번 더 "두 기기 확인하기"를 누릅니다.
4. "✓ 두 기기 모두 같아요"가 나오고, 앱 기록 안 / 이 기기 저장소 / 서버 세 줄의 개수와 확인값이 같아야 합니다.

초록색이 아니면 이유가 한 줄씩 나옵니다. 동기화가 끝난 뒤 다시 누르면 됩니다. 이 단계에서는 아무것도 지우지 않습니다.

### 5. 마치기 (3단계)

1. 초록색이 나온 기기에서 "옮기기 마치기…"를 누릅니다.
2. 안내 창에서 "백업하고 마치기"를 누릅니다. 앱이 조건을 모두 다시 확인하고, 연습 기록 전체를 이 기기에 백업한 뒤 마칩니다.
3. "백업 파일 받기"를 눌러 백업 파일을 받아 둡니다. 파일 안에는 개인 연습 기록이 있으니 공유하지 마세요.
4. 다른 기기에서 앱을 새로 고치고 #/storage를 열면 "3단계 · 옮기기 마침"으로 바뀝니다.
5. 마친 뒤에는 이 표시를 모르는 예전 앱이 서버로 앱 기록을 보내지 못하고 "새로 고쳐 주세요" 안내가 나옵니다. 예전 앱이 연습 기록을 빼고 덮어쓰는 일을 막기 위한 것입니다.

마친 뒤 읽기 전용 확인입니다.

```sql
select user_id, octet_length(payload::text) as payload_bytes,
       jsonb_array_length(coalesce(payload->'practices', '[]'::jsonb)) as practices_in_payload,
       payload->'rowsMoved' as rows_moved,
       payload->'appFloor' as app_floor
from public.vocal_data;

select count(*) filter (where not deleted) as live
from public.vocal_rows where kind = 'practices';
```

* `practices_in_payload`가 0이거나 아주 작아야 합니다 (서버로 가는 중인 것만 남음).
* `rows_moved`의 `practices.state`가 `moved`이고, `app_floor`의 `rows`가 2여야 합니다.
* `live`는 마치기 전의 연습 기록 개수와 같아야 합니다.

## 되돌리기

### 앱에서 되돌리기 (언제든)

#/storage에서 "되돌리기 (앱 기록으로 다시 넣기)"를 누르고 확인합니다. 연습 기록이 앱 기록에 다시 모두 들어가고 1단계로 돌아갑니다. 서버 줄과 이 기기 저장소의 사본은 그대로 남습니다.

되돌린 뒤에도 "예전 앱은 서버로 보내지 못함" 표시(`appFloor.rows = 2`)는 내려가지 않습니다. 기기는 새 앱을 계속 쓰면 됩니다.

### 서버 표 지우기 (마지막 수단)

**어느 기기도 3단계를 마치지 않았을 때만** 새 표를 지울 수 있습니다. 그때는 연습 기록이 모두 앱 기록 안에 있고, 새 표는 사본일 뿐이기 때문입니다.

**한 기기라도 3단계를 마쳤다면 표를 지우지 마세요.** 그때 연습 기록은 앱 기록 밖, 이 표와 기기 저장소에만 있습니다. 표를 지우면 서버 사본이 사라집니다. 먼저 앱에서 "되돌리기"를 하고, 두 기기가 동기화된 뒤 아래 확인을 다시 하세요.

지우기 전 읽기 전용 확인입니다.

```sql
-- 모든 사용자에서 state가 'moved'인 것이 없어야 함 (비어 있거나 'copy')
select user_id, payload->'rowsMoved' as rows_moved from public.vocal_data;

-- 앱 기록 안의 연습 기록 개수가 서버 줄 개수 이상이어야 함
select d.user_id,
       jsonb_array_length(coalesce(d.payload->'practices', '[]'::jsonb)) as in_payload,
       (select count(*) from public.vocal_rows r where r.user_id = d.user_id and r.kind = 'practices' and not r.deleted) as in_rows
from public.vocal_data d;
```

두 기기 화면에서도 "3단계"가 아닌지 확인합니다. 그런 다음에만 아래를 실행합니다.

```sql
drop function if exists public.vocal_rows_put(text, jsonb);
drop table if exists public.vocal_rows_history;
drop table if exists public.vocal_rows;
drop function if exists public.vocal_rows_guard();
drop function if exists public.vocal_rows_keep();
```

표가 없어지면 앱은 "서버 준비 전이에요"를 보여주고 예전처럼 앱 기록으로만 저장합니다. 기기 저장소의 사본과 백업은 그대로 남습니다.

## 실제 기기·서버에서 아직 확인하지 않은 것

이 작업은 가짜 서버와 가짜 기록으로만 자동 테스트했습니다. 실제 Supabase 프로젝트, 실제 iPad와 iPhone, 1,000개가 넘는 실제 연습 기록으로는 아직 확인하지 않았습니다. 위 순서대로 할 때 각 단계의 읽기 전용 확인 결과를 적어 두세요.
