-- Hardening 2026-12-29 (DECISIONS M2g item 20): the clean size reaches a submitted library item (audited, the
-- commit-time guard satisfied); failed sweeps are counted and an object is left out after three; a system
-- administrator lists and retries it; the expired-objects list skips objects already deleted.
begin;
select plan(24);
select tests.set_now('2026-06-01 12:30:00+00');

create function pg_temp.err(p text, q text) returns text language plpgsql as $$
declare v_state text; v_msg text;
begin
  perform tests.as_persona(p);
  begin
    execute q;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    perform tests.reset();
    return v_state || '|' || v_msg;
  end;
  perform tests.reset();
  return 'no error';
end $$;
create function pg_temp.call(p text, q text) returns jsonb language sql as $$
  select tests.rows_as(p, 'select ' || q || ' as r') -> 0 -> 'r'
$$;
create function pg_temp.submit(p text, title text, cat text default 'forms') returns jsonb language plpgsql as $$
declare v_up jsonb;
begin
  v_up := tests.rows_as(p, format('select public.begin_resource_submission(%L, %L, 4000) as r', 'photo.png', 'png')) -> 0 -> 'r';
  insert into storage.objects (bucket_id, name, owner, owner_id, metadata)
  values ('resources', v_up ->> 'path', tests.uid(p), tests.uid(p)::text, jsonb_build_object('size', 4000, 'mimetype', 'image/png'));
  return tests.rows_as(p, format('select public.submit_resource(%L, %L, true) as r', v_up ->> 'uploadId',
    jsonb_build_object(
      'translations', jsonb_build_object('en', jsonb_build_object('title', title, 'description', 'Fictional submission.'),
                                         'bg', jsonb_build_object('title', 'Заглавие', 'description', 'Измислено описание.')),
      'category', cat, 'language', 'both', 'version', '1.0', 'visibility', 'all_members'))) -> 0 -> 'r';
end $$;
create function pg_temp.svc(q text) returns jsonb language plpgsql as $$
declare v text;
begin
  perform tests.as_service();
  execute 'select (' || q || ')::text' into v;
  perform tests.reset();
  return nullif(v, '')::jsonb;
end $$;
create temp table audit_mark as select coalesce(max(seq), 0) as seq from public.audit_log;

-- a. the sweep cleans a submitted picture: the item takes the clean size, with one system audit row
create temp table sub as select pg_temp.submit('u-member', 'Trip photo') as j;
select is((select file_size from public.resources where id = (select (j ->> 'id')::uuid from sub)), 4000::bigint, 'the item is stored with the original size');
update storage.objects set metadata = jsonb_build_object('size', 3100, 'mimetype', 'image/png')
 where bucket_id = 'resources' and name = (select storage_path from public.resources where id = (select (j ->> 'id')::uuid from sub));
select pg_temp.svc(format('public.service_image_scrub_mark(%L, %L)', 'resources',
  (select storage_path from public.resources where id = (select (j ->> 'id')::uuid from sub))));
select is((select file_size from public.resources where id = (select (j ->> 'id')::uuid from sub)), 3100::bigint, 'the mark gives the item the clean size');
select is((select count(*)::int from public.audit_log l where l.seq > (select seq from audit_mark) and l.action = 'resource.scrubbed'), 1, 'one resource.scrubbed row');
select is((select l.metadata from public.audit_log l where l.seq > (select seq from audit_mark) and l.action = 'resource.scrubbed'),
  '{"newSize": 3100, "oldSize": 4000}'::jsonb, 'holding the two sizes only');
select is((select l.actor_id is null and l.actor_role = 'system' from public.audit_log l where l.seq > (select seq from audit_mark) and l.action = 'resource.scrubbed'),
  true, 'written by the system');
select lives_ok('set constraints all immediate', 'the commit-time audit guard on resources is satisfied');
set constraints all deferred;
select pg_temp.svc(format('public.service_image_scrub_mark(%L, %L)', 'resources',
  (select storage_path from public.resources where id = (select (j ->> 'id')::uuid from sub))));
select is((select count(*)::int from public.audit_log l where l.seq > (select seq from audit_mark) and l.action = 'resource.scrubbed'), 1, 'marking again with the same size writes nothing');
select ok(exists (select 1 from internal.require_audit_registry r where r.table_name = 'public.resources'::regclass
                   and r.allowed_actions @> array['resource.submitted', 'resource.imported', 'resource.created', 'resource.scrubbed']),
  'the guard''s list gained resource.scrubbed and kept the earlier codes');

-- b. failures: counted, left out after three, cleared by a mark
insert into storage.objects (bucket_id, name, owner, owner_id, metadata, created_at)
values ('post-photos', 'p-985310/broken.jpg', tests.uid('u-member'), tests.uid('u-member')::text, '{"size": 10}'::jsonb, '2026-06-01 10:00:00+00'),
       ('post-photos', 'p-985310/fine.jpg', tests.uid('u-member'), tests.uid('u-member')::text, '{"size": 10}'::jsonb, '2026-06-01 10:00:00+00');
create function pg_temp.waiting() returns text[] language sql as $$
  select coalesce(array_agg(x ->> 'name' order by x ->> 'name'), '{}') from jsonb_array_elements(pg_temp.svc($q$public.service_images_unscrubbed('post-photos', '15 minutes', 500)$q$)) x
   where x ->> 'name' like 'p-985310/%'
$$;
select is(pg_temp.waiting(), array['p-985310/broken.jpg', 'p-985310/fine.jpg'], 'both unmarked objects are listed');
select is(pg_temp.svc($$public.service_image_scrub_failed('post-photos', 'p-985310/broken.jpg', 'edgeErrors.errors.imageUnreadable')$$)::int, 1, 'a first failure is recorded');
select pg_temp.svc($$public.service_image_scrub_failed('post-photos', 'p-985310/broken.jpg', 'edgeErrors.errors.imageUnreadable')$$);
select is(pg_temp.waiting(), array['p-985310/broken.jpg', 'p-985310/fine.jpg'], 'after two failures it is still tried');
select is(pg_temp.svc($$public.service_image_scrub_failed('post-photos', 'p-985310/broken.jpg', 'Some message with a name')$$)::int, 3, 'a third failure');
select is(pg_temp.waiting(), array['p-985310/fine.jpg'], 'after three failures the sweep leaves it out');
select is((select last_error from public.image_scrub_failures where object_name = 'p-985310/broken.jpg'), 'unknown', 'an error that is not a key is stored as unknown');
select is(pg_temp.err('u-admin', $$select public.service_image_scrub_failed('post-photos', 'x.jpg', 'unknown')$$), '42501|permission denied for function service_image_scrub_failed', 'only the service records failures');

-- the system administrator sees it and sends it back
select is(pg_temp.err('u-advisor', 'select public.image_scrub_stuck()'), 'PT403|dbCore.errors.forbidden', 'a Chairman does not see the list');
select is((select x ->> 'name' from jsonb_array_elements(pg_temp.call('u-admin', 'public.image_scrub_stuck()')) x where x ->> 'name' like 'p-985310/%'),
  'p-985310/broken.jpg', 'the system administrator sees the stuck object');
select is(pg_temp.err('u-advisor', $$select public.image_scrub_retry('post-photos', 'p-985310/broken.jpg')$$), 'PT403|dbCore.errors.forbidden', 'a Chairman cannot retry');
select pg_temp.call('u-admin', $$public.image_scrub_retry('post-photos', 'p-985310/broken.jpg')$$);
select is(pg_temp.waiting(), array['p-985310/broken.jpg', 'p-985310/fine.jpg'], 'a retry sends it back to the sweep');
select is((select count(*)::int from public.audit_log l where l.seq > (select seq from audit_mark) and l.action = 'image_scrub.retried'
            and l.metadata = '{"bucket": "post-photos"}'::jsonb), 1, 'the retry is audited with the bucket only');
select pg_temp.svc($$public.service_image_scrub_failed('post-photos', 'p-985310/broken.jpg', 'unknown')$$);
select pg_temp.svc($$public.service_image_scrub_mark('post-photos', 'p-985310/broken.jpg')$$);
select is((select count(*)::int from public.image_scrub_failures where object_name = 'p-985310/broken.jpg'), 0, 'a successful mark clears the failure record');

-- c. expired library objects: an object already deleted is not listed again
select pg_temp.call('u-advisor', format('public.reject_resource(%L, %L)', (select j ->> 'id' from sub), 'Not for the library, sorry.'));
create temp table sub2 as select pg_temp.submit('u-member', 'Second photo') as j;
select pg_temp.call('u-advisor', format('public.reject_resource(%L, %L)', (select j ->> 'id' from sub2), 'Not for the library, sorry.'));
select tests.set_now('2026-07-02 12:30:00+00');
select is((select array_agg(x ->> 'resourceId' order by x ->> 'resourceId') from jsonb_array_elements(pg_temp.svc('public.service_library_expired_objects(1)')) x),
  array[least((select j ->> 'id' from sub), (select j ->> 'id' from sub2))]::text[], 'the deleter gets the first expired object');
select set_config('storage.allow_delete_query', 'true', true);
delete from storage.objects where bucket_id = 'resources'
   and name in (select storage_path from public.resources where id in ((select (j ->> 'id')::uuid from sub), (select (j ->> 'id')::uuid from sub2)))
   and name = (select storage_path from public.resources where id = (select (x ->> 'resourceId')::uuid from jsonb_array_elements(pg_temp.svc('public.service_library_expired_objects(1)')) x));
select is(jsonb_array_length(pg_temp.svc('public.service_library_expired_objects(10)')), 1, 'once deleted it is not listed again, and the next one is reached');

select is(internal.audit_verify(), null, 'the audit chain is intact');

select * from finish();
rollback;
