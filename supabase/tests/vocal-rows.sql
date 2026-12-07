-- 앱 기록 줄이기: public.vocal_rows (CI database only, invented rows). Runs after sql-setup.sql and app-tables.sql.
\set ON_ERROR_STOP on
\i supabase/migrations/20261206_vocal_rows.sql
-- Running it again changes nothing and does not fail.
\i supabase/migrations/20261206_vocal_rows.sql
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
do $$
declare r record; t1 timestamptz; t2 timestamptz;
begin
  -- New rows go in; the result says each was applied.
  if (select count(*) from public.vocal_rows_put('practices', '[{"id":"p1","data":{"id":"p1","minutes":20,"updatedAt":100,"future":{"keep":true}},"version":100},{"id":"p2","data":{"id":"p2","minutes":10,"updatedAt":100},"version":100}]') where applied) <> 2 then raise exception 'new rows not applied'; end if;
  select updated_at into t1 from public.vocal_rows where kind = 'practices' and id = 'p1';
  -- Unknown fields are kept as they are.
  if (select data->'future'->>'keep' from public.vocal_rows where id = 'p1') <> 'true' then raise exception 'unknown field lost'; end if;
  -- Older and equal versions change nothing; a newer one replaces.
  select * into r from public.vocal_rows_put('practices', '[{"id":"p1","data":{"id":"p1","minutes":5,"updatedAt":90},"version":90}]');
  if r.applied or r.version <> 100 then raise exception 'older version applied'; end if;
  select * into r from public.vocal_rows_put('practices', '[{"id":"p1","data":{"id":"p1","minutes":7,"updatedAt":100},"version":100}]');
  if r.applied then raise exception 'equal version applied'; end if;
  select * into r from public.vocal_rows_put('practices', '[{"id":"p1","data":{"id":"p1","minutes":30,"updatedAt":200},"version":200}]');
  if not r.applied or (select data->>'minutes' from public.vocal_rows where id = 'p1') <> '30' then raise exception 'newer version not applied'; end if;
  select updated_at into t2 from public.vocal_rows where kind = 'practices' and id = 'p1';
  if t2 <= t1 then raise exception 'updated_at (pull cursor) did not advance'; end if;
  -- A tombstone wins, clears the data, and is never brought back, not even by a much newer edit.
  select * into r from public.vocal_rows_put('practices', '[{"id":"p2","deleted":true,"version":100,"deleted_at":500,"seen":100}]');
  if not r.applied or not r.deleted then raise exception 'tombstone not applied'; end if;
  if (select data from public.vocal_rows where id = 'p2') is not null then raise exception 'deleted row kept its data'; end if;
  select * into r from public.vocal_rows_put('practices', '[{"id":"p2","data":{"id":"p2","minutes":99,"updatedAt":9999},"version":9999}]');
  if r.applied or not r.deleted then raise exception 'deleted row came back'; end if;
  -- A tombstone for an id never seen is kept too (deleted on another device before it synced).
  select * into r from public.vocal_rows_put('practices', '[{"id":"p9","deleted":true,"version":0}]');
  if not r.applied or not r.deleted then raise exception 'unknown tombstone not kept'; end if;
  -- A direct write follows the same rules (trigger): an older update is ignored, a deleted row stays deleted.
  update public.vocal_rows set data = '{"id":"p1","minutes":1,"updatedAt":150}', version = 150 where id = 'p1';
  if (select version from public.vocal_rows where id = 'p1') <> 200 then raise exception 'direct older update applied'; end if;
  update public.vocal_rows set data = '{"id":"p2","minutes":1,"updatedAt":99999}', version = 99999, deleted = false where id = 'p2';
  if not (select deleted from public.vocal_rows where id = 'p2') then raise exception 'direct write undeleted a row'; end if;
  -- A live row must carry a record with its own id.
  begin perform public.vocal_rows_put('practices', '[{"id":"p3","data":{"id":"other"},"version":1}]'); raise exception 'mismatched id accepted'; exception when raise_exception then if sqlerrm like 'mismatched%' then raise; end if; end;
  begin perform public.vocal_rows_put('practices', '[{"id":"p3","version":1}]'); raise exception 'row without data accepted'; exception when raise_exception then if sqlerrm like 'row without%' then raise; end if; end;
  -- Nothing can be deleted by the owner.
  begin delete from public.vocal_rows where id = 'p1'; raise exception 'delete accepted'; exception when insufficient_privilege then null; end;
  -- History: the replaced versions and the deleted row's last content, read-only.
  if (select count(*) from public.vocal_rows_history where row_id = 'p1' and op = 'update') <> 1 then raise exception 'replaced version not kept once'; end if;
  if (select data->>'minutes' from public.vocal_rows_history where row_id = 'p1') <> '20' then raise exception 'history holds the wrong version'; end if;
  if (select data->>'minutes' from public.vocal_rows_history where row_id = 'p2' and op = 'delete') <> '10' then raise exception 'deleted content not kept in history'; end if;
  begin insert into public.vocal_rows_history (user_id, kind, row_id, op) values (auth.uid(), 'practices', 'x', 'update'); raise exception 'history insert accepted'; exception when insufficient_privilege then null; end;
  begin update public.vocal_rows_history set data = null; raise exception 'history update accepted'; exception when insufficient_privilege then null; end;
  begin delete from public.vocal_rows_history; raise exception 'history delete accepted'; exception when insufficient_privilege then null; end;
  -- Reports are rows of their own kind.
  perform public.vocal_rows_put('report', '[{"id":"device-a:practices","data":{"id":"device-a:practices","hash":"h","count":1,"updatedAt":1},"version":1}]');
end $$;
-- User B: sees none of A's rows or history, cannot write as A, and its own rows are separate.
set request.jwt.claim.sub = '22222222-2222-4222-8222-222222222222';
do $$
declare r record;
begin
  if (select count(*) from public.vocal_rows) <> 0 then raise exception 'another account can read the rows'; end if;
  if (select count(*) from public.vocal_rows_history) <> 0 then raise exception 'another account can read the row history'; end if;
  begin insert into public.vocal_rows (user_id, kind, id, data, version) values ('11111111-1111-4111-8111-111111111111', 'practices', 'evil', '{"id":"evil"}', 1); raise exception 'wrote a row for another account'; exception when insufficient_privilege then null; end;
  update public.vocal_rows set data = '{"id":"p1"}', version = 999999 where id = 'p1';
  select * into r from public.vocal_rows_put('practices', '[{"id":"p1","data":{"id":"p1","minutes":1,"updatedAt":5},"version":5}]');
  if not r.applied then raise exception 'B could not write its own row'; end if;
end $$;
set request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
do $$ begin
  if (select data->>'minutes' from public.vocal_rows where kind = 'practices' and id = 'p1') <> '30' then raise exception 'another account changed this row'; end if;
  if (select count(*) from public.vocal_rows) <> 4 then raise exception 'unexpected row count %', (select count(*) from public.vocal_rows); end if;
end $$;
-- Signed out: nothing at all.
reset role;
set role anon;
do $$ begin
  begin perform 1 from public.vocal_rows; raise exception 'anon can read'; exception when insufficient_privilege then null; end;
  begin perform public.vocal_rows_put('practices', '[]'); raise exception 'anon can call put'; exception when insufficient_privilege then null; end;
end $$;
reset role;
-- With the active-login guard installed (stand-ins here, CI only), a login that is not active reads and writes nothing.
create or replace function public.vzip_session_access_allowed() returns boolean language sql stable as $$ select current_setting('test.session_ok', true) = 'on' $$;
create or replace function public.vzip_session_read_allowed() returns boolean language sql stable as $$ select current_setting('test.session_ok', true) = 'on' $$;
grant execute on function public.vzip_session_access_allowed(), public.vzip_session_read_allowed() to authenticated;
\i supabase/migrations/20261206_vocal_rows.sql
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
do $$ begin
  if (select count(*) from public.vocal_rows) <> 0 then raise exception 'an inactive login can read rows'; end if;
  perform set_config('test.session_ok', 'on', true);
  if (select count(*) from public.vocal_rows) <> 4 then raise exception 'an active login cannot read its rows'; end if;
end $$;
reset role;
drop function public.vzip_session_access_allowed(), public.vzip_session_read_allowed() cascade;
\echo 'vocal_rows checks passed'
