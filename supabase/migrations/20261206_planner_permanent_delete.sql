-- VOCAL.zip: remove permanently deleted planner text from the server history (T2-11, D3 · D9).
--
-- What it does
--   * Adds public.vzip_purge_history_entries(kind, ids, after, limit). A signed-in person calls it for their OWN account
--     (auth.uid()) after deleting 일지 (journals), 컨디션 (conditions), 발성 감각·시도·전후 표시 (discoveries) or
--     문제·해결책·상태 (issues) in the app. It rewrites that person's public.vocal_history rows whose source is
--     'vocal_data' (the copies of the app record) so that payload.<kind> no longer holds rows with those ids.
--   * Adds public.vzip_history_purge_capabilities(): the app asks it whether the function is there (version 1).
--
-- What is checked first (only text the person EXPLICITLY deleted — D9)
--   * kind must be one of journals, conditions, discoveries, issues. Anything else raises (22023).
--   * An id is used only if the account's CURRENT vocal_data.payload has it in deleted.<kind> (a tombstone the app wrote
--     when the person tapped 지우기) and has no live row with that id in payload.<kind>. Other ids are returned in
--     `skipped` and nothing is done with them (not synced yet, or brought back by an edit on another device).
--
-- What it never touches
--   * vocal_data, vocal_media, vocal_billing_documents, other users' rows, other sources, other collections of the payload
--     (songs, lessons, practices, recordings, goals, 레슨 지적 points …), the tombstones (deleted / deletedAt are kept so no
--     device brings the rows back), and the row's other fields (id, op, at, updated_at).
--   * Nothing in the payload copies the text of these rows elsewhere: points (scoreAnnotations) and 연습 계획 hold only an
--     issueId link, and 내일 목표 (dailyGoals) is a separate goal the person made — an independent record (D9), kept.
--
-- Cost and locking (expected)
--   * One call scans at most `limit` (default 50, at most 200) of the caller's vocal_data history rows, in id order after
--     `after`, and rewrites only those whose payload.<kind> contains one of the ids (jsonb containment @>). Work per call
--     is about limit × payload size; the whole pass is (that account's history rows) × (payload size), once. The app
--     calls again with `next` until `done` is true, so no single statement runs long.
--   * Row locks only on the history rows it rewrites; vocal_data is only read (no lock), so saving from the app is not
--     blocked. Calls for one account run one after another (transaction advisory lock). lock_timeout 5s.
--   * Running it again finds nothing to change (idempotent): rows without those ids are not written.
--
-- Already purged text cannot be brought back: that is the purpose. Rollback = drop the two functions (see
-- docs/ops/2026-12-06-history-purge.md); that restores nothing and changes no data.
--
-- Needs: 20261106_keep_history.sql (vocal_history) and 20261112_device_session_contract.sql (vzip_assert_session).
-- Safe to run more than once (create or replace).

begin;

create or replace function public.vzip_history_purge_capabilities()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform public.vzip_assert_session();
 return jsonb_build_object('version',1,'kinds',jsonb_build_array('journals','conditions','discoveries','issues'),'max_ids',200,'max_limit',200);
end;
$$;
revoke all on function public.vzip_history_purge_capabilities() from public,anon;
grant execute on function public.vzip_history_purge_capabilities() to authenticated;

create or replace function public.vzip_purge_history_entries(
 p_kind text,p_ids text[],p_after bigint default 0,p_limit integer default 50
) returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $$
declare
 uid uuid:=auth.uid();
 doc jsonb;
 accepted text[];
 skipped text[];
 patterns jsonb[];
 batch bigint[];
 lim integer;
 scanned integer:=0;
 changed integer:=0;
 last_id bigint:=coalesce(p_after,0);
begin
 perform public.vzip_assert_session();
 if uid is null then raise exception 'Sign in first' using errcode='42501';end if;
 if p_kind is null or p_kind not in ('journals','conditions','discoveries','issues') then
  raise exception 'This kind of record cannot be removed from the history' using errcode='22023';end if;
 if p_ids is null or cardinality(p_ids) not between 1 and 200
    or exists(select 1 from unnest(p_ids) i where i is null or length(i) not between 1 and 300)
    or last_id<0 or (p_limit is not null and p_limit<1)
 then raise exception 'Invalid history purge request' using errcode='22023';end if;
 lim:=least(coalesce(p_limit,50),200);

 select payload into doc from public.vocal_data where user_id=uid;
 if not found then raise exception 'Sync the account before removing history' using errcode='PT409';end if;
 -- Only ids this account deleted: tombstoned now on the server and not live again.
 select array_agg(distinct i order by i) into accepted from unnest(p_ids) i
  where exists(select 1 from jsonb_array_elements_text(case when jsonb_typeof(doc#>array['deleted',p_kind])='array' then doc#>array['deleted',p_kind] else '[]'::jsonb end) t where t=i)
    and not exists(select 1 from jsonb_array_elements(case when jsonb_typeof(doc->p_kind)='array' then doc->p_kind else '[]'::jsonb end) r where jsonb_typeof(r)='object' and r->>'id'=i);
 select array_agg(distinct i order by i) into skipped from unnest(p_ids) i where not (i=any(coalesce(accepted,'{}'::text[])));
 if accepted is null then
  return jsonb_build_object('ok',true,'kind',p_kind,'done',true,'next',last_id,'scanned',0,'purged',0,'accepted','[]'::jsonb,'skipped',to_jsonb(coalesce(skipped,'{}'::text[])));
 end if;

 perform pg_advisory_xact_lock(hashtextextended('vzip-history-purge:'||uid::text,0));
 patterns:=array(select jsonb_build_array(jsonb_build_object('id',i)) from unnest(accepted) i);
 select array_agg(id order by id) into batch from (
  select id from public.vocal_history where user_id=uid and source='vocal_data' and id>last_id order by id limit lim
 ) b;
 scanned:=coalesce(cardinality(batch),0);
 if scanned>0 then
  update public.vocal_history h
   set data=jsonb_set(h.data,array['payload',p_kind],(
    select coalesce(jsonb_agg(e.v order by e.n),'[]'::jsonb)
    from jsonb_array_elements(h.data#>array['payload',p_kind]) with ordinality e(v,n)
    where not (jsonb_typeof(e.v)='object' and coalesce(e.v->>'id'=any(accepted),false))))
   where h.id=any(batch) and h.user_id=uid and h.source='vocal_data'
    and jsonb_typeof(h.data#>array['payload',p_kind])='array'
    and (h.data#>array['payload',p_kind])@>any(patterns);
  get diagnostics changed=row_count;
  last_id:=batch[scanned];
 end if;
 return jsonb_build_object('ok',true,'kind',p_kind,'done',scanned<lim,'next',last_id,'scanned',scanned,'purged',changed,
  'accepted',to_jsonb(accepted),'skipped',to_jsonb(coalesce(skipped,'{}'::text[])));
end;
$$;
revoke all on function public.vzip_purge_history_entries(text,text[],bigint,integer) from public,anon;
grant execute on function public.vzip_purge_history_entries(text,text[],bigint,integer) to authenticated;

comment on function public.vzip_purge_history_entries(text,text[],bigint,integer) is
 'VOCAL.zip T2-11: remove the caller''s permanently deleted journals/conditions/discoveries/issues rows (tombstoned ids only) from their vocal_data history copies, in bounded pages.';

commit;

notify pgrst,'reload schema';
