-- Owner answer 2026-12-28: an iPhone video (.mov, often HEVC) is accepted and cleaned on the server. A mov is
-- a video for every rule: the consent tick, the video size limit, the scrub gate and the sweep.
begin;
select plan(8);

select tests.set_now('2026-06-01 12:30:00+00');

create function pg_temp.err(p text, q text) returns text language plpgsql as $$
declare v_state text; v_msg text; v_hint text;
begin
  perform tests.as_persona(p);
  begin
    execute q;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_hint = pg_exception_hint;
    perform tests.reset();
    return v_state || '|' || v_msg || '|' || coalesce(v_hint, '');
  end;
  perform tests.reset();
  return 'no error';
end $$;
create function pg_temp.submit(p text, title text, ft text default 'pdf', mime text default 'application/pdf',
                               cat text default 'forms', consent boolean default false) returns jsonb language plpgsql as $$
declare v_up jsonb;
begin
  v_up := tests.rows_as(p, format('select public.begin_resource_submission(%L, %L, 4000) as r', 'file.' || ft, ft)) -> 0 -> 'r';
  insert into storage.objects (bucket_id, name, owner, owner_id, metadata)
  values ('resources', v_up ->> 'path', tests.uid(p), tests.uid(p)::text, jsonb_build_object('size', 4000, 'mimetype', mime));
  return tests.rows_as(p, format('select public.submit_resource(%L, %L, %L) as r', v_up ->> 'uploadId',
    jsonb_build_object(
      'translations', jsonb_build_object('en', jsonb_build_object('title', title, 'description', 'Fictional submission.'),
                                         'bg', jsonb_build_object('title', 'Заглавие: ' || title, 'description', 'Измислено описание.')),
      'category', cat, 'language', 'both', 'version', '1.0', 'visibility', 'all_members'), consent)) -> 0 -> 'r';
end $$;
create function pg_temp.call(p text, q text) returns jsonb language sql as $$
  select tests.rows_as(p, 'select ' || q || ' as r') -> 0 -> 'r'
$$;
create function pg_temp.notes(p text, key text, rid text) returns int language sql as $$
  select count(*)::int from public.notifications n
   where n.user_id = tests.uid(p) and n.title ->> 'key' = key || '.title' and n.link ->> 'entityId' = rid
$$;


create function pg_temp.submit_err(title text, mime text, consent boolean) returns text language plpgsql as $$
declare v_state text; v_msg text; v_hint text;
begin
  perform pg_temp.submit('x-senior', title, 'mov', mime, 'events', consent);
  return 'no error';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_hint = pg_exception_hint;
  perform tests.reset();
  return v_state || '|' || v_msg || '|' || coalesce(v_hint, '');
end $$;

select is(pg_temp.submit_err('No consent', 'video/quicktime', false), 'PT422|libraryDb.errors.consentRequired|', 'a mov needs the consent tick like any video');
select is(pg_temp.err('x-senior', format('select public.begin_resource_submission(%L, %L, %s)', 'clip.mov', 'mov', 51 * 1048576)),
  'PT422|libraryDb.errors.tooLarge|', 'and stays under the video limit');
create temp table mov on commit drop as select pg_temp.submit('x-senior', 'An iPhone video', 'mov', 'video/quicktime', 'events', true) as j;
create temp table movpath on commit drop as select storage_path as p from public.resources where id = (select (j ->> 'id')::uuid from mov);
grant select on mov, movpath to public;
select is((select file_type || '|' || status from public.resources where id = (select (j ->> 'id')::uuid from mov)), 'mov|pending', 'a mov is submitted and waits');
select is(pg_temp.err('u-advisor', format('select public.approve_resource(%L)', (select j ->> 'id' from mov))),
  'PT409|libraryDb.errors.notScrubbed|', 'an unmarked mov cannot be approved');
update storage.objects set created_at = '2026-05-01 12:30:00+00' where bucket_id = 'resources'
   and name = (select p from movpath);
select tests.as_service();
create temp table sweep on commit drop as select public.service_images_unscrubbed('resources', '15 minutes') as j;
select tests.reset();
grant select on sweep to public;
select ok(exists (select 1 from sweep, jsonb_array_elements(j) x where x ->> 'name' = (select p from movpath)),
  'the sweep lists the unmarked mov');
select is(public.service_resource_upload_scrubbable(tests.uid('x-senior'), (select p from movpath)) ->> 'fileType',
  'mov', 'its uploader may ask image-scrub to clean it');
select tests.as_service();
select public.service_image_scrub_mark('resources', (select p from movpath));
select tests.reset();
select is(pg_temp.call('u-advisor', format('public.approve_resource(%L)', (select j ->> 'id' from mov))) ->> 'status', 'active', 'with its mark the mov is approved');
select is(pg_temp.submit_err('Wrong type', 'video/mp4', true), 'PT422|resourcesDb.errors.fileTypeMismatch|', 'a mov stored as video/mp4 is refused');

select * from finish();
rollback;
