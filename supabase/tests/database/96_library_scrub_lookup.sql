-- M2g.7: service_resource_upload_scrubbable, the lookup image-scrub makes before it cleans a library object a
-- member named: only the caller's own reservation, open or submitted and pending; never someone else's, never an
-- approved item, never a made-up path.
begin;
select plan(10);

select tests.set_now('2026-06-01 12:30:00+00');

create function pg_temp.reserve(p text, fname text, ft text, size bigint) returns jsonb language sql as $$
  select tests.rows_as(p, format('select public.begin_resource_submission(%L, %L, %s) as r', fname, ft, size)) -> 0 -> 'r'
$$;
create function pg_temp.call(p text, q text) returns jsonb language sql as $$
  select tests.rows_as(p, 'select ' || q || ' as r') -> 0 -> 'r'
$$;
create function pg_temp.lookup(p text, path text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform tests.as_service();
  v := public.service_resource_upload_scrubbable(tests.uid(p), path);
  perform tests.reset();
  return v;
end $$;

create temp table up on commit drop as select pg_temp.reserve('u-member', 'trip.jpg', 'jpg', 5000) as j;
grant select on up to public;

select is(pg_temp.lookup('u-member', (select j ->> 'path' from up)), '{"allowed": true, "fileType": "jpg"}'::jsonb,
  'the open reservation of the caller may be scrubbed');
select is(pg_temp.lookup('u-advisor', (select j ->> 'path' from up)), '{"allowed": false}'::jsonb,
  'another member may not name it');
select is(pg_temp.lookup('u-member', 'chapter/c0a00000-0000-4000-8000-000000000001/x/y.jpg'), '{"allowed": false}'::jsonb,
  'a path that is no reservation is refused');
select is(pg_temp.lookup('u-member', null), '{"allowed": false}'::jsonb, 'no path is refused');

-- the scrub replaced the object with a smaller one: marking it moves the open reservation's size
insert into storage.objects (bucket_id, name, owner, owner_id, metadata)
values ('resources', (select j ->> 'path' from up), tests.uid('u-member'), tests.uid('u-member')::text,
        jsonb_build_object('size', 4200, 'mimetype', 'image/jpeg'));
select tests.as_service();
select public.service_image_scrub_mark('resources', (select j ->> 'path' from up));
select tests.reset();
select is((select declared_size from public.resource_uploads where storage_path = (select j ->> 'path' from up)), 4200::bigint,
  'the mark gives the open reservation the clean object''s size');
select is((select count(*)::int from public.image_scrub_marks where object_name = (select j ->> 'path' from up)), 1, 'and marks it');

-- submitted: pending, still the caller's
create temp table sub on commit drop as select pg_temp.call('u-member', format('public.submit_resource(%L, %L, %L)', (select j ->> 'uploadId' from up),
  jsonb_build_object(
    'translations', jsonb_build_object('en', jsonb_build_object('title', 'Trip photo', 'description', 'Fictional submission.'),
                                       'bg', jsonb_build_object('title', 'Снимка', 'description', 'Измислено описание.')),
    'category', 'forms', 'language', 'both', 'version', '1.0', 'visibility', 'all_members'), true)) as j;
grant select on sub to public;
select is((select j ->> 'status' from sub), 'pending', 'the submission waits for review');
select is(pg_temp.lookup('u-member', (select j ->> 'path' from up)), '{"allowed": true, "fileType": "jpg"}'::jsonb,
  'a submitted, pending item may still be scrubbed by its uploader');

-- approved: no longer
select tests.as_service();
select public.service_image_scrub_mark('resources', (select j ->> 'path' from up));
select tests.reset();
select is(pg_temp.call('u-advisor', format('public.approve_resource(%L)', (select j ->> 'id' from sub))) ->> 'status', 'active', 'the Chairman approves it');
select is(pg_temp.lookup('u-member', (select j ->> 'path' from up)), '{"allowed": false}'::jsonb,
  'an approved item is no longer the uploader''s to rewrite');

select * from finish();
rollback;
