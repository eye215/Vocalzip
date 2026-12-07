-- 앱 기록 줄이기 (2026-12-06, owner approved): one row per record for kinds moved out of vocal_data.payload.
-- Additive only. Does not alter, move or delete anything in vocal_data, vocal_media, vocal_history or any other table.
-- Safe to run twice.
--
--   public.vocal_rows          one row per (user, kind, id): the record (data), its own updatedAt (version, the LWW
--                              clock written by the app), deleted (a tombstone; data is then null), and updated_at (server
--                              time of the last change: the app pulls "changed since" with it).
--   public.vocal_rows_put      batched upsert with the merge rules enforced on the server: a newer version replaces an
--                              older one, an equal or older one changes nothing, a tombstone always wins and is never
--                              brought back. Returns, per id, whether it was applied and what the server now holds.
--   public.vocal_rows_history  per-row history: every replaced or deleted version (the old row), append-only, readable
--                              by its owner only. A change costs one row of that record, not a copy of the whole record
--                              as vocal_history does for vocal_data.
-- Kinds used by the app: 'practices' (연습 기록), later 'scoreAnnotations'; 'report' holds each device's check result.
-- Nothing here deletes a row: there is no DELETE grant; rows go only with the account (on delete cascade).

create table if not exists public.vocal_rows (
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind ~ '^[A-Za-z][A-Za-z0-9_:-]{0,63}$'),
  id text not null check (length(id) between 1 and 200),
  data jsonb,
  version bigint not null default 0,
  deleted boolean not null default false,
  deleted_at bigint,
  seen bigint,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, kind, id),
  constraint vocal_rows_live_has_data check (deleted or data is not null)
);
create index if not exists vocal_rows_pull on public.vocal_rows (user_id, kind, updated_at);
comment on table public.vocal_rows is 'VOCAL.zip records kept one row each (moved out of vocal_data.payload per kind). LWW by version; tombstones win.';

create table if not exists public.vocal_rows_history (
  hid bigserial primary key,
  user_id uuid not null,
  kind text not null,
  row_id text not null,
  op text not null check (op in ('update', 'delete')),
  data jsonb,
  version bigint,
  deleted boolean,
  at timestamptz not null default now()
);
create index if not exists vocal_rows_history_row on public.vocal_rows_history (user_id, kind, row_id, hid);
comment on table public.vocal_rows_history is 'VOCAL.zip append-only per-row history of vocal_rows: every replaced version. Read-only for the owner.';

-- Server time for the pull cursor, and the merge rules for any write that reaches the table directly.
create or replace function public.vocal_rows_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    if new.user_id <> old.user_id or new.kind <> old.kind or new.id <> old.id then raise exception 'vocal_rows key cannot change'; end if;
    -- A tombstone stays (permanent deletion); an equal or older live version changes nothing.
    if old.deleted then return null; end if;
    if not new.deleted and new.version <= old.version then return null; end if;
  end if;
  if new.deleted then new.data := null; end if;
  new.updated_at := clock_timestamp();
  return new;
end $$;
drop trigger if exists vocal_rows_guard on public.vocal_rows;
create trigger vocal_rows_guard before insert or update on public.vocal_rows for each row execute function public.vocal_rows_guard();

create or replace function public.vocal_rows_keep() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.data is not distinct from new.data and old.deleted = new.deleted then return null; end if;
  insert into public.vocal_rows_history (user_id, kind, row_id, op, data, version, deleted)
  values (old.user_id, old.kind, old.id, case when tg_op = 'DELETE' or (new.deleted and not old.deleted) then 'delete' else 'update' end, old.data, old.version, old.deleted);
  return null;
end $$;
revoke all on function public.vocal_rows_keep() from public;
drop trigger if exists vocal_rows_keep on public.vocal_rows;
create trigger vocal_rows_keep after update or delete on public.vocal_rows for each row execute function public.vocal_rows_keep();

alter table public.vocal_rows enable row level security;
alter table public.vocal_rows_history enable row level security;
revoke all on public.vocal_rows, public.vocal_rows_history from anon, authenticated;
grant select, insert, update on public.vocal_rows to authenticated;
grant select on public.vocal_rows_history to authenticated;
drop policy if exists vocal_rows_own_select on public.vocal_rows;
drop policy if exists vocal_rows_own_insert on public.vocal_rows;
drop policy if exists vocal_rows_own_update on public.vocal_rows;
create policy vocal_rows_own_select on public.vocal_rows for select to authenticated using (auth.uid() = user_id);
create policy vocal_rows_own_insert on public.vocal_rows for insert to authenticated with check (auth.uid() = user_id);
create policy vocal_rows_own_update on public.vocal_rows for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists vocal_rows_history_own on public.vocal_rows_history;
create policy vocal_rows_history_own on public.vocal_rows_history for select to authenticated using (auth.uid() = user_id);

-- The same active-login guard as vocal_data / vocal_media (20261112_device_session_contract.sql), when it is installed.
do $$
declare t text; op text; name text; allowed text;
begin
  if to_regprocedure('public.vzip_session_access_allowed()') is null or to_regprocedure('public.vzip_session_read_allowed()') is null then return; end if;
  foreach t in array array['vocal_rows', 'vocal_rows_history'] loop
    foreach op in array array['select', 'insert', 'update', 'delete'] loop
      name := 'vzip_session_' || op || '_guard';
      allowed := case when op = 'select' then 'vzip_session_read_allowed' else 'vzip_session_access_allowed' end;
      execute format('drop policy if exists %I on public.%I', name, t);
      if op = 'insert' then
        execute format('create policy %I on public.%I as restrictive for insert to authenticated with check ((select public.%I()))', name, t, allowed);
      elsif op = 'update' then
        execute format('create policy %I on public.%I as restrictive for update to authenticated using ((select public.%I())) with check ((select public.%I()))', name, t, allowed, allowed);
      else
        execute format('create policy %I on public.%I as restrictive for %s to authenticated using ((select public.%I()))', name, t, op, allowed);
      end if;
    end loop;
  end loop;
end $$;

-- Batched upsert, as the signed-in user (RLS applies). p_rows: [{id, data, version, deleted, deleted_at, seen}], at most 500.
create or replace function public.vocal_rows_put(p_kind text, p_rows jsonb)
returns table (id text, applied boolean, version bigint, deleted boolean, updated_at timestamptz)
language plpgsql security invoker set search_path = public as $$
#variable_conflict use_column
declare me uuid := auth.uid(); r jsonb; n int;
begin
  if me is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then raise exception 'p_rows must be an array of at most 500 rows'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    if coalesce((r->>'deleted')::boolean, false) is false and (jsonb_typeof(r->'data') <> 'object' or r->'data'->>'id' is distinct from r->>'id') then
      raise exception 'row % has no record with its id', r->>'id';
    end if;
    insert into public.vocal_rows as v (user_id, kind, id, data, version, deleted, deleted_at, seen)
    values (me, p_kind, r->>'id', case when coalesce((r->>'deleted')::boolean, false) then null else r->'data' end,
            coalesce((r->>'version')::bigint, 0), coalesce((r->>'deleted')::boolean, false), (r->>'deleted_at')::bigint, (r->>'seen')::bigint)
    on conflict on constraint vocal_rows_pkey do update
      set data = excluded.data, version = greatest(v.version, excluded.version), deleted = excluded.deleted,
          deleted_at = excluded.deleted_at, seen = excluded.seen
      where not v.deleted and (excluded.deleted or excluded.version > v.version);
    get diagnostics n = row_count;
    return query select v.id, n > 0, v.version, v.deleted, v.updated_at from public.vocal_rows v where v.user_id = me and v.kind = p_kind and v.id = r->>'id';
  end loop;
end $$;
revoke all on function public.vocal_rows_put(text, jsonb) from public, anon;
grant execute on function public.vocal_rows_put(text, jsonb) to authenticated;
