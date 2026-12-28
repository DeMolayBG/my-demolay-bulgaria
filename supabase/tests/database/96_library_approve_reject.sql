-- M2g.3: approve, reject and withdraw a submission; the scrub gate; the two lists; the sweep's lists; and the
-- privileges of every band-96 library function.
begin;
select plan(51);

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

create temp table a on commit drop as select pg_temp.submit('u-member', 'Approve me') as j;
create temp table b on commit drop as select pg_temp.submit('u-member', 'Reject me') as j;
create temp table c on commit drop as select pg_temp.submit('u-member', 'Withdraw me') as j;
create temp table img on commit drop as select pg_temp.submit('u-member', 'A photo', 'jpg', 'image/jpeg', 'events', true) as j;
create temp table vid on commit drop as select pg_temp.submit('x-senior', 'A video', 'mp4', 'video/mp4', 'events', true) as j;
create temp table own on commit drop as select pg_temp.submit('u-advisor', 'Chairman''s own') as j;
create temp table par on commit drop as select pg_temp.submit('u-parent', 'Parents idea', cat => 'parents') as j;
create temp table ch2 on commit drop as select pg_temp.submit('u-p01', 'Plovdiv item') as j;
grant select on a, b, c, img, vid, own, par, ch2 to public;

-- gates
select is(pg_temp.err('x-senior', format('select public.approve_resource(%L)', (select j ->> 'id' from a))), 'PT404|dbCore.errors.notFound|', 'another member cannot approve (the item is hidden)');
select is(pg_temp.err('x-ch2-chairman', format('select public.approve_resource(%L)', (select j ->> 'id' from a))), 'PT403|dbCore.errors.forbidden|permission_denied', 'the ch-2 Chairman gets PT403');
select is(pg_temp.err('u-advisor', format('select public.approve_resource(%L)', (select j ->> 'id' from ch2))), 'PT403|dbCore.errors.forbidden|permission_denied', 'a Chairman cannot approve another chapter''s item');
select is(pg_temp.err('u-advisor', format('select public.approve_resource(%L)', (select j ->> 'id' from par))), 'PT403|dbCore.errors.forbidden|permission_denied', 'a Chairman cannot approve a parents'' item');
select is(pg_temp.err('u-advisor', format('select public.approve_resource(%L)', (select j ->> 'id' from own))), 'PT403|libraryDb.errors.ownItem|own_item', 'nobody approves their own item');
select is(pg_temp.err('u-member', format('select public.approve_resource(%L)', (select j ->> 'id' from a))), 'PT403|dbCore.errors.forbidden|permission_denied', 'the uploader cannot approve (no permission)');
select is(pg_temp.err('x-locked-suspended', format('select public.approve_resource(%L)', (select j ->> 'id' from a))), 'PT403|dbCore.errors.forbidden|account_inactive', 'a suspended member cannot');

-- approve
create temp table ap on commit drop as select pg_temp.call('u-advisor', format('public.approve_resource(%L, %L)', (select j ->> 'id' from a), '00000000-0000-4000-8000-0000000096b1')) as j;
select is((select j ->> 'status' from ap), 'active', 'the Chairman approves: the item is active');
select is((select count(*)::int from public.audit_log where action = 'resource.approved' and entity_id = (select j ->> 'id' from a)), 1, 'one resource.approved audit row');
select is((select decision || '/' || (reviewer_id = tests.uid('u-advisor'))::text from public.resource_reviews where resource_id = (select (j ->> 'id')::uuid from a)), 'approved/true', 'a review row records the decision');
select is(pg_temp.notes('u-member', 'messages.notifications.resourceApproved', (select j ->> 'id' from a)), 1, 'the uploader is told');
select is((select title -> 'params' from public.notifications where user_id = tests.uid('u-member') and title ->> 'key' = 'messages.notifications.resourceApproved.title'), '{}'::jsonb, 'the approval notification carries no params');
select ok((select count(*)::int from public.notifications where user_id = tests.uid('x-senior') and title ->> 'key' = 'messages.notifications.resourceAdded.title'
            and title -> 'params' ->> 'title' = 'Approve me') = 1, 'the chapter is told of the new resource, as for create_resource');
select is((select count(*)::int from public.notifications where user_id = tests.uid('u-member') and title ->> 'key' = 'messages.notifications.resourceAdded.title'
            and title -> 'params' ->> 'title' = 'Approve me'), 0, 'the uploader gets no second, new-resource notification');
select is((select count(*)::int from public.notifications where user_id = tests.uid('u-p01') and title -> 'params' ->> 'title' = 'Approve me'), 0, 'ch-2 is not told');
select ok((select count(*)::int from jsonb_array_elements(pg_temp.call('x-senior', 'public.list_resources(p_page_size => 100)') -> 'items') i where i ->> 'id' = (select j ->> 'id' from a)) = 1,
  'the approved item is listed for the chapter');
select is(pg_temp.call('u-advisor', format('public.approve_resource(%L, %L)', (select j ->> 'id' from a), '00000000-0000-4000-8000-0000000096b1')) ->> 'id', (select j ->> 'id' from a), 'a replay returns the same item');
select is((select count(*)::int from public.audit_log where action = 'resource.approved' and entity_id = (select j ->> 'id' from a)), 1, 'a replay writes no second audit row');
select is(pg_temp.err('u-admin', format('select public.approve_resource(%L)', (select j ->> 'id' from a))), 'PT409|libraryDb.errors.invalidState|', 'an active item cannot be approved again');

-- the scrub gate
select is(pg_temp.err('u-advisor', format('select public.approve_resource(%L)', (select j ->> 'id' from img))), 'PT409|libraryDb.errors.notScrubbed|', 'an image without a scrub mark cannot be approved');
select is(pg_temp.err('u-advisor', format('select public.approve_resource(%L)', (select j ->> 'id' from vid))), 'PT409|libraryDb.errors.notScrubbed|', 'nor a video');
create temp table imgpath on commit drop as select storage_path as p from public.resources where id = (select (j ->> 'id')::uuid from img);
grant select on imgpath to public;
select tests.as_service();
select public.service_image_scrub_mark('resources', (select p from imgpath));
select public.service_image_scrub_mark('resources', (select p from imgpath));
select tests.reset();
select is((select count(*)::int from public.image_scrub_marks), 1, 'marking is idempotent');
select is(pg_temp.call('u-advisor', format('public.approve_resource(%L)', (select j ->> 'id' from img))) ->> 'status', 'active', 'with its mark the image is approved');

-- parents' and national items: system administrators only
select is(pg_temp.call('u-admin', format('public.approve_resource(%L)', (select j ->> 'id' from par))) ->> 'status', 'active', 'a system administrator approves a parents'' item');
select ok((select count(*)::int from public.notifications where user_id = tests.uid('u-p01') and title -> 'params' ->> 'title' = 'Parents idea') = 1,
  'a parents'' item, once approved, is announced to every member type of every chapter');
select is(pg_temp.call('u-admin', format('public.approve_resource(%L)', (select j ->> 'id' from own))) ->> 'status', 'active', 'the system administrator approves the Chairman''s own item');

-- reject
select is(pg_temp.err('u-advisor', format('select public.reject_resource(%L, %L)', (select j ->> 'id' from b), 'shrt')), 'PT422|libraryDb.errors.reasonLength|', 'a reason under 5 characters is refused');
select is(pg_temp.err('u-advisor', format('select public.reject_resource(%L, %L)', (select j ->> 'id' from b), repeat('x', 301))), 'PT422|libraryDb.errors.reasonLength|', 'a reason over 300 characters is refused');
select is(pg_temp.call('u-advisor', format('public.reject_resource(%L, %L)', (select j ->> 'id' from b), 'Not for the library, sorry.')) ->> 'status', 'rejected', 'the Chairman rejects with a reason');
select is((select count(*)::int from public.audit_log where action = 'resource.rejected' and entity_id = (select j ->> 'id' from b)), 1, 'one resource.rejected audit row');
select is((select title -> 'params' || body -> 'params' from public.notifications where user_id = tests.uid('u-member') and title ->> 'key' = 'messages.notifications.resourceRejected.title'), '{}'::jsonb,
  'the rejection notification does not carry the reason');
select is((select metadata::text like '%sorry%' from public.audit_log where action = 'resource.rejected' and entity_id = (select j ->> 'id' from b)), false, 'nor does the audit row');
select is(pg_temp.err('x-senior', format('select public.get_resource(%L)', (select j ->> 'id' from b))), 'PT404|dbCore.errors.notFound|', 'a rejected item stays hidden from other members');

-- withdraw
select is(pg_temp.err('u-advisor', format('select public.withdraw_resource(%L)', (select j ->> 'id' from c))), 'PT403|dbCore.errors.forbidden|permission_denied', 'only the uploader withdraws');
select is(pg_temp.call('u-member', format('public.withdraw_resource(%L)', (select j ->> 'id' from c))) ->> 'status', 'rejected', 'the uploader withdraws a pending item (state rejected)');
select is((select decision from public.resource_reviews where resource_id = (select (j ->> 'id')::uuid from c)), 'withdrawn', 'with a withdrawn review row');
select is((select count(*)::int from public.audit_log where action = 'resource.withdrawn' and entity_id = (select j ->> 'id' from c)), 1, 'one resource.withdrawn audit row');
select is(pg_temp.err('u-member', format('select public.withdraw_resource(%L)', (select j ->> 'id' from b))), 'PT409|libraryDb.errors.invalidState|', 'a rejected item cannot be withdrawn');
select ok(pg_temp.err('u-advisor', format('select public.restore_resource(%L)', (select j ->> 'id' from c))) like 'PT403|%', 'a withdrawn item can never be restored into the library');

-- the two lists
create temp table mine on commit drop as select pg_temp.call('u-member', 'public.list_my_submissions()') as j;
select is((select jsonb_array_length(j -> 'items') from mine), 4, 'the uploader lists their four submissions');
select is((select i ->> 'state' || '|' || coalesce(i ->> 'reason', '') from mine, jsonb_array_elements(j -> 'items') i where i -> 'resource' ->> 'id' = (select j ->> 'id' from b)),
  'rejected|Not for the library, sorry.', 'the uploader reads the reason of a rejection');
select is((select i ->> 'state' from mine, jsonb_array_elements(j -> 'items') i where i -> 'resource' ->> 'id' = (select j ->> 'id' from c)), 'withdrawn', 'a withdrawn item shows as withdrawn');
select is((select jsonb_array_length(j -> 'items') from (select pg_temp.call('x-senior', 'public.list_my_submissions()') as j) x), 1, 'another member lists only their own');
select is(pg_temp.err('u-member', 'select public.list_pending_resources()'), 'PT403|dbCore.errors.forbidden|permission_denied', 'a member has no review queue');
select is((select array_agg(i -> 'resource' ->> 'id' order by i -> 'resource' ->> 'id') from jsonb_array_elements(pg_temp.call('u-advisor', 'public.list_pending_resources()') -> 'items') i),
  array[(select j ->> 'id' from vid)], 'the Chairman''s queue holds the chapter''s pending items only');
select is((select (j ->> 'total')::int from (select pg_temp.call('u-admin', 'public.list_pending_resources()') as j) x), 2, 'the system administrator''s queue holds every pending item');
select is((select jsonb_array_length(j -> 'items') from (select pg_temp.call('u-admin', format('public.list_pending_resources(%L)', 'c0a00000-0000-4000-8000-000000000002')) as j) x), 1, 'the queue filters by chapter');

-- the sweep's lists
select is((select jsonb_array_length(public.service_library_expired_objects())), 0, 'nothing has expired yet');
select tests.set_now('2026-07-02 12:30:00+00');
select is((select jsonb_array_length(public.service_library_expired_objects())), 2, 'rejected and withdrawn items expire 30 days after the decision');
update storage.objects set created_at = '2026-06-01 12:30:00+00' where bucket_id = 'resources'
   and name in (select storage_path from public.resources where submitted_at is not null);
create temp table sweep on commit drop as select public.service_images_unscrubbed('resources', '15 minutes') as j;
select ok(exists (select 1 from sweep, jsonb_array_elements(j) x where x ->> 'name' = (select storage_path from public.resources where id = (select (j ->> 'id')::uuid from vid))),
  'the sweep lists the unmarked video');
select ok(not exists (select 1 from sweep, jsonb_array_elements(j) x
                       where x ->> 'name' in (select storage_path from public.resources where id in (select (j ->> 'id')::uuid from img union all select (j ->> 'id')::uuid from a))),
  'but not the marked image or a document');

select * from finish();
rollback;
