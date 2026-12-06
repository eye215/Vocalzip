# 서버 백업 기록에서 지운 일지·컨디션 지우기 — 적용 안내 (T2-11, 2026-12-06)

이 문서는 소유자가 Supabase 대시보드의 **SQL Editor**에서 직접 따라 하는 순서예요. 개발 쪽에서는 운영 서버에 아무것도 적용하지 않았어요.

## 0. 이게 하는 일

- 앱에서 **지우기**를 누른 일지·컨디션·발성 감각(시도)·문제·해결책·상태 기록의 글이, 서버의 **복구용 백업 기록**(`vocal_history`)에 남은 예전 사본에서도 지워지게 해요.
- 지운 기록만 지워요. 서버가 한 번 더 확인해요: 지금 내 앱 기록에 "지움 표시"(`deleted`)가 있고, 다시 살아난 기록이 아닌 것만.
- **건드리지 않는 것:** 녹음, 곡, 연습, 레슨, 숙제, 목표, 레슨 지적, 레슨비 정산, 지금의 앱 기록(`vocal_data`), 녹음 목록(`vocal_media`), 다른 사람의 기록, 지움 표시 자체.
- 백업에서 지운 글은 **되돌릴 수 없어요.** 그게 이 기능의 목적이에요.

붙여 넣을 파일: `supabase/migrations/20261206_planner_permanent_delete.sql` (전체)

아래의 1·2·4번 SQL은 모두 **읽기만** 해요. 아무것도 바꾸지 않아요.

## 1. 먼저 확인 (읽기 전용)

```sql
select to_regclass('public.vocal_history') as history_table,
       to_regprocedure('public.vzip_assert_session()') as session_check;
```

- 두 칸 모두 비어 있지 않아야 해요(`vocal_history`, `vzip_assert_session()`).
- 하나라도 비어 있으면(null) **멈추세요.** 이전 설치(백업 기록 / 로그인 세션)가 먼저 필요해요. 이 경우 아무것도 붙여 넣지 말고 알려 주세요.

## 2. 적용 전 숫자 적어 두기 (읽기 전용)

```sql
-- (가) 앱 기록 백업 사본 수와 크기
select count(*) as copies,
       pg_size_pretty(sum(pg_column_size(data))) as data_size,
       pg_size_pretty(pg_total_relation_size('public.vocal_history')) as table_size
from public.vocal_history
where source = 'vocal_data';
```

```sql
-- (나) 지운 기록이 아직 남아 있는 백업 사본 수 (계정·종류별)
select h.user_id, k.kind, count(*) as copies_with_deleted_rows
from public.vocal_history h
join public.vocal_data d on d.user_id = h.user_id
cross join (values ('journals'), ('conditions'), ('discoveries'), ('issues')) k(kind)
where h.source = 'vocal_data'
  and jsonb_typeof(h.data->'payload'->k.kind) = 'array'
  and jsonb_typeof(d.payload->'deleted'->k.kind) = 'array'
  and exists (
    select 1 from jsonb_array_elements(h.data->'payload'->k.kind) r
    where r->>'id' in (select jsonb_array_elements_text(d.payload->'deleted'->k.kind))
      and r->>'id' not like 'take:%'
      and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(d.payload->k.kind) = 'array' then d.payload->k.kind else '[]'::jsonb end) l
                      where l->>'id' = r->>'id'))
group by 1, 2
order by 1, 2;
```

- (가)의 `copies`, `data_size`, `table_size`와 (나)의 결과를 적어 두세요.
- (나)는 백업 기록 전체를 한 번 읽어요. 기록이 많으면 몇십 초 걸릴 수 있지만 아무것도 바꾸지 않아요.

## 3. 적용

1. Supabase 대시보드 → **SQL Editor** → **New query**.
2. `supabase/migrations/20261206_planner_permanent_delete.sql` 파일 내용을 **처음부터 끝까지** 붙여 넣어요.
3. **Run**. `Success. No rows returned`가 나오면 돼요.
4. 두 번 실행해도 괜찮아요(같은 함수를 다시 만들 뿐이에요).

이 단계에서는 데이터가 바뀌지 않아요. 함수 두 개(`vzip_purge_history_entries`, `vzip_history_purge_capabilities`)만 생겨요. 실제 정리는 앱에서 지우기를 누르거나 아래 5번 버튼을 눌렀을 때 일어나요.

## 4. 잘 들어갔는지 확인 (읽기 전용)

```sql
select proname, prosecdef as runs_as_owner, proconfig
from pg_proc
where proname in ('vzip_purge_history_entries', 'vzip_history_purge_capabilities');

select has_function_privilege('anon', 'public.vzip_purge_history_entries(text,text[],bigint,integer)', 'execute') as anon_can,
       has_function_privilege('authenticated', 'public.vzip_purge_history_entries(text,text[],bigint,integer)', 'execute') as signed_in_can;
```

- 첫 결과: 2줄, `runs_as_owner`가 `true`, `proconfig`에 `search_path=`가 있어야 해요.
- 둘째 결과: `anon_can = false`, `signed_in_can = true`.

## 5. 앱에서 확인

1. 새 앱 버전(이 PR이 main에 들어간 뒤)을 열고 로그인해요. 순서는 상관없어요: 함수가 없을 때 앱은 조용히 기다리고, 앱이 옛 버전이면 함수는 그냥 쓰이지 않아요.
2. **저장 공간 관리**(`#/storage`)에 "지운 기록의 백업" 카드가 보이면, 이 기능이 생기기 전에 지운 기록이 있다는 뜻이에요.
3. **지운 일지·컨디션을 백업 기록에서도 지우기** → 확인 → "N개를 백업 기록에서 지웠어요."가 나오면 끝이에요. 카드가 다시 보이지 않아요.
4. **백업 기록이 크면 한 번에 끝나지 않아요.** 앱 기록이 몇 MB라서 사본을 몇 개씩만 나눠 정리해요. 서버가 오래 걸린다고 멈추면 앱이 한 번에 다루는 사본 수를 줄여서 다시 하고, 남은 것은 다음에 앱을 열 때 멈춘 자리부터 이어서 해요. 끝날 때까지 앱을 여러 번 열어야 할 수 있는데, **정상이에요.** 그동안 앱 기록·녹음에는 아무 영향이 없어요.
5. 앞으로는 일지·컨디션 지우기 확인 창에 "서버 백업 기록에서도 지워요."가 보이고, 지운 뒤 동기화가 끝나면 앱이 알아서 정리해요.

### 됐는지 판단하는 법

2번 SQL을 다시 실행해요.

- (나)가 **0줄**이면 됐어요. 정리할 것이 남지 않았어요.
- (가)의 `copies`는 **같아야** 해요. 사본을 지우지 않고 사본 안의 지운 기록만 빼기 때문이에요.
- `data_size`는 조금 줄 수 있어요. `table_size`는 바로 줄지 않을 수 있어요(Postgres가 나중에 자리를 정리해요). 이건 정상이에요.
- (나)에 몇 줄이 남아 있으면: 아직 동기화되지 않은 기기가 있거나, 앱이 다음 시도를 기다리는 중이에요. 하루 뒤에 다시 보세요.

## 6. 오류가 나면

| 상황 | 할 일 |
|---|---|
| 3번 실행 중 오류 | 파일 전체가 한 번에 들어가요(begin/commit). 오류가 나면 아무것도 바뀌지 않아요. 오류 문구를 그대로 알려 주세요. 다시 실행해도 안전해요. |
| `function public.vzip_assert_session() does not exist` | 1번 확인이 빠진 경우예요. 아래 7번으로 함수를 지우고 알려 주세요. |
| `lock timeout` / `statement timeout` (앱에서 정리하다가) | 앱이 한 번에 다루는 사본 수를 반으로 줄여(10개에서 시작, 최소 1개) 같은 자리부터 다시 해요. 1개도 시간이 넘으면 그 회차는 멈추고 나중에 이어서 해요. 따로 할 일은 없어요. |
| 카드에서 "지금은 서버에 연결하지 못했어요" | 네트워크나 로그인 문제예요. 나중에 다시 눌러요. 앱의 기록은 그대로예요. |

어떤 경우에도 앱에서 지운 기록은 이미 지워진 상태이고, 정리가 실패해도 앱 기록·녹음에는 영향이 없어요.

## 7. 되돌리기

```sql
drop function if exists public.vzip_purge_history_entries(text, text[], bigint, integer);
drop function if exists public.vzip_history_purge_capabilities();
notify pgrst, 'reload schema';
```

- 앞으로의 정리만 멈춰요. 앱은 다시 "서버의 복구용 백업에는 한동안 남아 있을 수 있어요."라고 말하고, 지운 id를 기기에 모아 둔 채 기다려요.
- **이미 백업에서 지운 글은 돌아오지 않아요.** 이 기능의 목적이 그것이기 때문이에요.
- 데이터는 바뀌지 않아요(함수만 지워요).

## 8. 비용과 잠금 (참고)

- 비용 = 그 계정의 앱 기록 백업 사본 수 × 앱 기록 크기. 앱 기록이 약 2.8MB면 사본 50개가 약 140MB예요. 그래서 앱은 한 번에 사본 10개로 시작하고, 시간이 넘으면 반으로 줄이고(최소 1개), 3번 잘 되면 두 배로 늘려요(최대 50개). 잘 된 크기와 멈춘 자리는 기기에 기억해 두고 다음에 이어서 해요. 각 호출은 그 사본들만 읽고 지운 기록이 든 사본만 고쳐 써요.
- 잠금: 고쳐 쓰는 백업 사본에만 걸려요. 지금의 앱 기록(`vocal_data`)은 읽기만 해서 앱 저장을 막지 않아요. 같은 계정의 정리는 한 번에 하나씩 차례로 돌아요.
- 같은 정리를 다시 해도 바뀌는 것이 없어요(고쳐 쓸 사본이 없으면 쓰지 않아요).
