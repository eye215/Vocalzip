-- CI database only (never Supabase). Runs after sql-setup, app-tables and the history migration; the lesson-delete
-- migration may or may not be there. Invented accounts and text only.
\set ON_ERROR_STOP on
-- Stand-in for the device-session check when the session migration is not in this database: active unless the test
-- says request.fixture_active = 'no' (same switch as tests/permanent-lesson-delete.test.mjs).
do $$ begin
 if to_regprocedure('public.vzip_session_read_allowed()') is null then
  execute $f$create function public.vzip_session_read_allowed() returns boolean language sql stable as
   $b$ select auth.uid() is not null and coalesce(current_setting('request.fixture_active',true),'yes')<>'no' $b$ $f$;
 end if;
 if to_regprocedure('public.vzip_assert_session()') is null then
  execute $f$create function public.vzip_assert_session() returns void language plpgsql as
   $b$ begin if not public.vzip_session_read_allowed() then raise exception 'inactive session' using errcode='42501';end if;end;$b$ $f$;
  grant execute on function public.vzip_assert_session() to authenticated;
 end if;
end $$;
-- Applying the migration twice is safe.
\i supabase/migrations/20261206_planner_permanent_delete.sql
\i supabase/migrations/20261206_planner_permanent_delete.sql

-- Two invented accounts: D (deletes) and E (another person with the same ids and words).
insert into auth.users(id) values ('44444444-4444-4444-8444-444444444444'),('55555555-5555-4555-8555-555555555555') on conflict do nothing;
create temp table fx(name text primary key, v jsonb);
insert into fx values ('payload', $j${
 "songs":[{"id":"s1","title":"keep song"}],
 "practices":[{"id":"p1","minutes":12,"memo":"keep practice"}],
 "lessons":[{"id":"l1","feedback":"keep lesson"}],
 "dailyGoals":[{"id":"g1","title":"keep goal","sourceId":"journal:2026-12-01"}],
 "scoreAnnotations":[{"id":"point:a","kind":"score-point","text":"keep point","issueId":"issue:x"}],
 "journals":[{"id":"journal:2026-12-01","date":"2026-12-01","memo":"secret journal one"},{"id":"journal:2026-12-02","date":"2026-12-02","memo":"keep journal two"}],
 "conditions":[{"id":"condition:2026-12-01:pre","memo":"secret condition"},{"id":"condition:2026-12-01:day","memo":"keep condition"}],
 "issues":[{"id":"issue:x","kind":"issue","title":"secret problem"},{"id":"sol:x1","kind":"solution","issueId":"issue:x","text":"secret solution"},
   {"id":"ist:issue:x:1","kind":"status","issueId":"issue:x","status":"open","note":"secret status"},{"id":"issue:y","kind":"issue","title":"keep problem"}],
 "discoveries":[{"id":"trial:sol:x1:1","kind":"trial","target":"sol:x1","result":"works","note":"secret trial"},{"id":"trial:sol:y1:1","kind":"trial","target":"sol:y1","result":"no","note":"keep trial"}],
 "deleted":{"songs":["s0"]},
 "futureThing":{"keep":true}
}$j$);
-- The app record before the delete, as it was saved (each save leaves a history copy through the trigger).
insert into public.vocal_data(user_id,payload) select '44444444-4444-4444-8444-444444444444',v from fx where name='payload';
insert into public.vocal_data(user_id,payload) select '55555555-5555-4555-8555-555555555555',v from fx where name='payload';
-- Older versions too (a snapshot, a few updates and a whole-row delete), as the history keeps them.
insert into public.vocal_history(user_id,source,row_id,op,data,at)
select u::uuid,'vocal_data',u,op,jsonb_build_object('user_id',u,'payload',(select v from fx where name='payload'),'updated_at','2026-12-0'||g||'T10:00:00Z'),now()-g*interval '1 day'
from (values ('44444444-4444-4444-8444-444444444444'),('55555555-5555-4555-8555-555555555555')) us(u),
     (values (1,'snapshot'),(2,'update'),(3,'update'),(4,'update'),(5,'delete')) ops(g,op);
-- An older copy without the planner lists, a copy where journals is not a list, and a media row with the same words.
insert into public.vocal_history(user_id,source,row_id,op,data) values
 ('44444444-4444-4444-8444-444444444444','vocal_data','44444444-4444-4444-8444-444444444444','update','{"payload":{"songs":[{"id":"s1"}]}}'),
 ('44444444-4444-4444-8444-444444444444','vocal_data','44444444-4444-4444-8444-444444444444','update','{"payload":{"journals":{"id":"journal:2026-12-01"}}}'),
 ('44444444-4444-4444-8444-444444444444','vocal_media','m-x','update','{"metadata":{"name":"secret journal one","journals":[{"id":"journal:2026-12-01"}]}}');
-- D deletes: the journal of 12-01, the condition pre, the problem issue:x (with its solution, status and trial). The app
-- removes them and writes tombstones; that save also lands in the history. journal:2026-12-02 is live (not deleted).
update public.vocal_data set payload=jsonb_set(jsonb_set(jsonb_set(jsonb_set(payload,
  '{journals}',jsonb_path_query_array(payload->'journals','$[*] ? (@.id != "journal:2026-12-01")')),
  '{conditions}',jsonb_path_query_array(payload->'conditions','$[*] ? (@.id != "condition:2026-12-01:pre")')),
  '{issues}','[{"id":"issue:y","kind":"issue","title":"keep problem"}]'),
  '{discoveries}','[{"id":"trial:sol:y1:1","kind":"trial","target":"sol:y1","result":"no","note":"keep trial"}]')
 || jsonb_build_object('deleted',jsonb_build_object('songs',jsonb_build_array('s0'),'journals',jsonb_build_array('journal:2026-12-01'),
   'conditions',jsonb_build_array('condition:2026-12-01:pre'),'issues',jsonb_build_array('issue:x','sol:x1','ist:issue:x:1'),'discoveries',jsonb_build_array('trial:sol:x1:1')),
   'deletedAt',jsonb_build_object('journals',jsonb_build_object('journal:2026-12-01',jsonb_build_object('at',1,'seen',0)))),
 updated_at=now()
 where user_id='44444444-4444-4444-8444-444444444444';
-- What everything looked like before (as the database owner).
create temp table before_hist as select id,user_id,source,row_id,op,at,data from public.vocal_history;
create temp table before_data as select user_id,payload::text p,updated_at from public.vocal_data;
create temp table before_media as select id,metadata::text m,updated_at from public.vocal_media;
do $$ begin
 if (select count(*) from before_hist where user_id='44444444-4444-4444-8444-444444444444' and source='vocal_data' and data::text like '%secret journal one%')<>6 then
  raise exception 'fixture: expected 6 history copies with the journal text';end if;
end $$;

-- Runs one kind to the end as the signed-in caller, in small pages. Returns the summed result.
create function pg_temp.purge_all(k text, ids text[], page integer) returns jsonb language plpgsql as $$
declare r jsonb; after bigint:=0; total integer:=0; calls integer:=0; acc jsonb; sk jsonb;
begin
 loop
  r:=public.vzip_purge_history_entries(k,ids,after,page);
  calls:=calls+1; total:=total+(r->>'purged')::int; after:=(r->>'next')::bigint; acc:=r->'accepted'; sk:=r->'skipped';
  exit when (r->>'done')::boolean or calls>1000;
 end loop;
 return jsonb_build_object('purged',total,'calls',calls,'accepted',acc,'skipped',sk);
end $$;

set role authenticated;
select set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',false),set_config('request.fixture_active','yes',false);
do $$
declare r jsonb;
begin
 if (public.vzip_history_purge_capabilities()->>'version')<>'1' then raise exception 'capabilities version';end if;
 -- Kinds outside D9 are refused, whatever the ids.
 begin perform public.vzip_purge_history_entries('songs',array['s1']); raise exception 'songs accepted'; exception when sqlstate '22023' then null; end;
 begin perform public.vzip_purge_history_entries('lessons',array['l1']); raise exception 'lessons accepted'; exception when sqlstate '22023' then null; end;
 begin perform public.vzip_purge_history_entries('practices',array['p1']); raise exception 'practices accepted'; exception when sqlstate '22023' then null; end;
 begin perform public.vzip_purge_history_entries('scoreAnnotations',array['point:a']); raise exception 'points accepted'; exception when sqlstate '22023' then null; end;
 begin perform public.vzip_purge_history_entries('deleted',array['journals']); raise exception 'deleted accepted'; exception when sqlstate '22023' then null; end;
 begin perform public.vzip_purge_history_entries(null,array['x']); raise exception 'null kind accepted'; exception when sqlstate '22023' then null; end;
 begin perform public.vzip_purge_history_entries('journals','{}'::text[]); raise exception 'no ids accepted'; exception when sqlstate '22023' then null; end;
 begin perform public.vzip_purge_history_entries('journals',array[null::text]); raise exception 'null id accepted'; exception when sqlstate '22023' then null; end;
 begin perform public.vzip_purge_history_entries('journals',array(select 'j'||g from generate_series(1,201) g)); raise exception '201 ids accepted'; exception when sqlstate '22023' then null; end;
 begin perform public.vzip_purge_history_entries('journals',array['journal:2026-12-01'],-1); raise exception 'negative cursor accepted'; exception when sqlstate '22023' then null; end;
 -- The caller cannot write the history directly (unchanged from keep_history).
 begin update public.vocal_history set data='{}'; raise exception 'history update accepted'; exception when insufficient_privilege then null; end;
 -- Journals: one deleted id, one live id, one unknown id. Small pages so the cursor is used.
 r:=pg_temp.purge_all('journals',array['journal:2026-12-01','journal:2026-12-02','journal:never'],3);
 if r->'accepted'<>'["journal:2026-12-01"]' then raise exception 'journals accepted %',r;end if;
 if r->'skipped'<>'["journal:2026-12-02", "journal:never"]' then raise exception 'journals skipped %',r;end if;
 if (r->>'purged')::int<>6 or (r->>'calls')::int<3 then raise exception 'journals paging %',r;end if;
 r:=pg_temp.purge_all('conditions',array['condition:2026-12-01:pre'],50);
 if (r->>'purged')::int<>6 then raise exception 'conditions %',r;end if;
 r:=pg_temp.purge_all('issues',array['issue:x','sol:x1','ist:issue:x:1'],200);
 if (r->>'purged')::int<>6 or jsonb_array_length(r->'accepted')<>3 then raise exception 'issues %',r;end if;
 r:=pg_temp.purge_all('discoveries',array['trial:sol:x1:1'],50);
 if (r->>'purged')::int<>6 then raise exception 'discoveries %',r;end if;
end $$;
reset role;

do $$
declare n integer;
begin
 -- D's app-record history no longer holds the deleted text, in any copy.
 select count(*) into n from public.vocal_history where user_id='44444444-4444-4444-8444-444444444444' and source='vocal_data'
  and (data::text like '%secret journal one%' or data::text like '%secret condition%' or data::text like '%secret problem%'
   or data::text like '%secret solution%' or data::text like '%secret status%' or data::text like '%secret trial%');
 if n<>0 then raise exception '% history copies still hold deleted text',n;end if;
 -- Same row count, same row identity: nothing was added or removed.
 if (select count(*) from public.vocal_history)<>(select count(*) from before_hist) then raise exception 'history row count changed';end if;
 if exists(select 1 from public.vocal_history h join before_hist b using(id) where (h.user_id,h.source,h.row_id,h.op,h.at) is distinct from (b.user_id,b.source,b.row_id,b.op,b.at))
  then raise exception 'history row fields changed';end if;
 -- Every changed row differs only in those four lists, and each list lost exactly the deleted ids, in order.
 select count(*) into n from public.vocal_history h join before_hist b using(id)
  where h.data<>b.data and (h.user_id<>'44444444-4444-4444-8444-444444444444' or h.source<>'vocal_data');
 if n<>0 then raise exception '% rows of another account or source changed',n;end if;
 select count(*) into n from public.vocal_history h join before_hist b using(id)
  where h.data<>b.data and ((h.data#>'{payload}')-'journals'-'conditions'-'issues'-'discoveries')::text<>((b.data#>'{payload}')-'journals'-'conditions'-'issues'-'discoveries')::text;
 if n<>0 then raise exception '% rows changed outside the planner lists',n;end if;
 select count(*) into n from public.vocal_history h join before_hist b using(id)
  where h.data<>b.data and (h.data-'payload')::text<>(b.data-'payload')::text;
 if n<>0 then raise exception '% rows changed outside the payload',n;end if;
 select count(*) into n from public.vocal_history h join before_hist b using(id)
  where h.data<>b.data and (
   h.data#>'{payload,journals}'<>jsonb_path_query_array(b.data#>'{payload,journals}','$[*] ? (@.id != "journal:2026-12-01")')
   or h.data#>'{payload,conditions}'<>jsonb_path_query_array(b.data#>'{payload,conditions}','$[*] ? (@.id != "condition:2026-12-01:pre")')
   or h.data#>'{payload,issues}'<>jsonb_path_query_array(b.data#>'{payload,issues}','$[*] ? (@.id != "issue:x" && @.id != "sol:x1" && @.id != "ist:issue:x:1")')
   or h.data#>'{payload,discoveries}'<>jsonb_path_query_array(b.data#>'{payload,discoveries}','$[*] ? (@.id != "trial:sol:x1:1")'));
 if n<>0 then raise exception '% rows lost more than the deleted ids',n;end if;
 -- The live journal of 12-02, the other problem and the trial of another solution stay in every copy that had them.
 if exists(select 1 from before_hist b join public.vocal_history h using(id) where b.data::text like '%keep journal two%' and h.data::text not like '%keep journal two%')
  then raise exception 'a live journal was removed';end if;
 if exists(select 1 from before_hist b join public.vocal_history h using(id) where b.data::text like '%keep trial%' and h.data::text not like '%keep trial%')
  then raise exception 'a kept trial was removed';end if;
 -- Tombstones stay (the latest copy still has them), and the not-a-list copy is untouched.
 if not exists(select 1 from public.vocal_history where user_id='44444444-4444-4444-8444-444444444444' and source='vocal_data'
  and data#>'{payload,deleted,journals}' ? 'journal:2026-12-01' and data#>'{payload,deleted,issues}' ? 'sol:x1' and data#>'{payload,deletedAt,journals}' ? 'journal:2026-12-01')
  then raise exception 'tombstones were not kept';end if;
 if not exists(select 1 from public.vocal_history where data='{"payload":{"journals":{"id":"journal:2026-12-01"}}}'::jsonb) then raise exception 'a non-list copy was changed';end if;
 -- The media history with the same words, E's history, vocal_data and vocal_media are exactly as before.
 if not exists(select 1 from public.vocal_history where source='vocal_media' and row_id='m-x' and data::text like '%secret journal one%') then raise exception 'media history changed';end if;
 if (select count(*) from public.vocal_history where user_id='55555555-5555-4555-8555-555555555555' and data::text like '%secret journal one%')<6 then raise exception 'another account lost history';end if;
 if exists(select 1 from public.vocal_data d full join before_data b using(user_id) where d.payload::text is distinct from b.p or d.updated_at is distinct from b.updated_at)
  then raise exception 'vocal_data changed';end if;
 if exists(select 1 from public.vocal_media m full join before_media b using(id) where m.metadata::text is distinct from b.m or m.updated_at is distinct from b.updated_at)
  then raise exception 'vocal_media changed';end if;
end $$;

-- Running it all again changes nothing (no row written).
drop table if exists after_first;
create temp table after_first as select id,data::text t,xmin::text x from public.vocal_history;
set role authenticated;
do $$
declare r jsonb;k text;ids text[];
begin
 for k,ids in select * from (values ('journals',array['journal:2026-12-01']),('conditions',array['condition:2026-12-01:pre']),
  ('issues',array['issue:x','sol:x1','ist:issue:x:1']),('discoveries',array['trial:sol:x1:1'])) v loop
  r:=pg_temp.purge_all(k,ids,2);
  if (r->>'purged')::int<>0 then raise exception 'second run of % wrote % rows',k,r->>'purged';end if;
 end loop;
end $$;
reset role;
do $$ begin
 if exists(select 1 from public.vocal_history h full join after_first a using(id) where h.data::text is distinct from a.t or h.xmin::text is distinct from a.x)
  then raise exception 'second run changed or rewrote history rows';end if;
end $$;

-- E asks for the same ids: E never deleted them, so nothing of E's changes.
set role authenticated;
select set_config('request.jwt.claim.sub','55555555-5555-4555-8555-555555555555',false);
do $$ declare r jsonb; begin
 r:=pg_temp.purge_all('journals',array['journal:2026-12-01'],50);
 if (r->>'purged')::int<>0 or r->'skipped'<>'["journal:2026-12-01"]' then raise exception 'E without tombstone: %',r;end if;
end $$;
-- A signed-out caller and an inactive session are refused; an account without an app record is told to sync.
select set_config('request.fixture_active','no',false);
do $$ begin
 begin perform public.vzip_purge_history_entries('journals',array['journal:2026-12-01']); raise exception 'inactive session accepted'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.fixture_active','yes',false),set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
do $$ begin
 if exists(select 1 from public.vocal_data where user_id='22222222-2222-4222-8222-222222222222') then return;end if;
 begin perform public.vzip_purge_history_entries('journals',array['journal:2026-12-01']); raise exception 'no record accepted'; exception when sqlstate 'PT409' then null; end;
end $$;
reset role;
set role anon;
do $$ begin
 begin perform public.vzip_purge_history_entries('journals',array['journal:2026-12-01']); raise exception 'anon accepted'; exception when insufficient_privilege then null; end;
 begin perform public.vzip_history_purge_capabilities(); raise exception 'anon capabilities'; exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
 if has_function_privilege('anon','public.vzip_purge_history_entries(text,text[],bigint,integer)','execute') then raise exception 'anon can execute';end if;
 if not has_function_privilege('authenticated','public.vzip_purge_history_entries(text,text[],bigint,integer)','execute') then raise exception 'authenticated cannot execute';end if;
 if exists(select 1 from pg_proc p, aclexplode(p.proacl) a where p.proname in ('vzip_purge_history_entries','vzip_history_purge_capabilities') and a.grantee=0)
  then raise exception 'PUBLIC can execute';end if;
 if exists(select 1 from pg_proc where proname in ('vzip_purge_history_entries','vzip_history_purge_capabilities')
  and (not prosecdef or not exists(select 1 from unnest(proconfig) c where c like 'search_path=%'))) then raise exception 'definer without a fixed search_path';end if;
end $$;
-- Leave nothing behind for later steps of the same CI database.
delete from public.vocal_data where user_id in ('44444444-4444-4444-8444-444444444444','55555555-5555-4555-8555-555555555555');
delete from public.vocal_history where user_id in ('44444444-4444-4444-8444-444444444444','55555555-5555-4555-8555-555555555555');
\echo 'history purge checks passed'
