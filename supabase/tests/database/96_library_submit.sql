-- M2g.3: member submissions. begin_resource_submission and submit_resource (rules, limits, consent, the
-- parents' section, the pending cap, replay), who reads a pending item by every read path, and the approver
-- notification with its e-mail that no preference switches off.
begin;
select plan(49);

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
create function pg_temp.reserve(p text, fname text, ft text, size bigint) returns jsonb language sql as $$
  select tests.rows_as(p, format('select public.begin_resource_submission(%L, %L, %s) as r', fname, ft, size)) -> 0 -> 'r'
$$;
create function pg_temp.put(j jsonb, p text, size bigint, mime text) returns void language sql as $$
  insert into storage.objects (bucket_id, name, owner, owner_id, metadata)
  values ('resources', j ->> 'path', tests.uid(p), tests.uid(p)::text, jsonb_build_object('size', size, 'mimetype', mime))
$$;
create function pg_temp.input(title_en text, cat text default 'forms') returns jsonb language sql as $$
  select jsonb_build_object(
    'translations', jsonb_build_object('en', jsonb_build_object('title', title_en, 'description', 'Fictional submission.'),
                                       'bg', jsonb_build_object('title', 'Заглавие: ' || title_en, 'description', 'Измислено описание.')),
    'category', cat, 'language', 'both', 'version', '1.0', 'visibility', 'all_members')
$$;
-- reserve, upload and submit in one go; returns the DTO
create function pg_temp.submit(p text, title text, ft text default 'pdf', mime text default 'application/pdf',
                               size bigint default 4000, cat text default 'forms', consent boolean default false,
                               req uuid default null) returns jsonb language plpgsql as $$
declare v_up jsonb;
begin
  v_up := pg_temp.reserve(p, 'file.' || ft, ft, size);
  perform pg_temp.put(v_up, p, size, mime);
  return tests.rows_as(p, format('select public.submit_resource(%L, %L, %L, %L) as r', v_up ->> 'uploadId',
    pg_temp.input(title, cat), consent, req)) -> 0 -> 'r';
end $$;
create function pg_temp.notified(p text, rid text) returns int language sql as $$
  select count(*)::int from public.notifications n
   where n.user_id = tests.uid(p) and n.title ->> 'key' = 'messages.notifications.resourcePending.title' and n.link ->> 'entityId' = rid
$$;
create function pg_temp.mailed(p text) returns int language sql as $$
  select count(*)::int from public.email_outbox o where o.user_id = tests.uid(p) and o.key = 'messages.notifications.resourcePending'
$$;

create temp table k on commit drop as select 'c0a00000-0000-4000-8000-000000000001'::uuid as ch1, 'c0a00000-0000-4000-8000-000000000002'::uuid as ch2;
grant select on k to public;

-- the reservation
create temp table r1 on commit drop as select pg_temp.reserve('u-member', 'minutes.pdf', 'pdf', 5000) as j;
select ok((select j ->> 'path' from r1) like 'chapter/c0a00000-0000-4000-8000-000000000001/%/%.pdf', 'a member reserves a path in the own chapter');
select ok(pg_temp.reserve('u-parent', 'idea.pdf', 'pdf', 100) ->> 'path' like 'national/%', 'a parent reserves a national path (the parents'' section)');
select is(pg_temp.err('u-member', 'select public.begin_resource_submission(''a.svg'', ''svg'', 100)'), 'PT422|libraryDb.errors.typeNotAllowed|', 'svg is refused for a member');
select is(pg_temp.err('u-member', 'select public.begin_resource_submission(''a.zip'', ''zip'', 100)'), 'PT422|libraryDb.errors.typeNotAllowed|', 'zip is refused for a member');
select is(pg_temp.err('u-member', format('select public.begin_resource_submission(''a.pdf'', ''pdf'', %s)', 25 * 1048576 + 1)), 'PT422|libraryDb.errors.tooLarge|', 'a document over 25 MiB is refused');
select is(pg_temp.err('u-member', format('select public.begin_resource_submission(''a.jpg'', ''jpg'', %s)', 10 * 1048576 + 1)), 'PT422|libraryDb.errors.tooLarge|', 'an image over 10 MiB is refused');
select is(pg_temp.err('u-member', format('select public.begin_resource_submission(''a.mp4'', ''mp4'', %s)', 50 * 1048576)), 'no error', 'a video of 50 MiB is accepted');
update app.limits set value = 5 where key = 'LIBRARY_VIDEO_MAX_MIB';
select is(pg_temp.err('u-member', format('select public.begin_resource_submission(''a.mp4'', ''mp4'', %s)', 6 * 1048576)), 'PT422|libraryDb.errors.tooLarge|', 'the limit follows app.limits');
update app.limits set value = 50 where key = 'LIBRARY_VIDEO_MAX_MIB';
select is(pg_temp.err('x-locked-suspended', 'select public.begin_resource_submission(''a.pdf'', ''pdf'', 100)'), 'PT403|dbCore.errors.forbidden|account_inactive', 'a suspended member cannot submit');

-- submit: a pdf of a ch-1 member
create temp table s1 on commit drop as select pg_temp.submit('u-member', 'Fictional minutes', req => '00000000-0000-4000-8000-0000000096a1') as j;
select is((select j ->> 'status' from s1), 'pending', 'a submission is pending');
select is((select j ->> 'chapterId' from s1), 'c0a00000-0000-4000-8000-000000000001', 'it belongs to the member''s chapter');
select is((select j ->> 'visibility' from s1), 'all_members', 'its visibility is all_members');
select is((select submitted_at from public.resources where id = (select (j ->> 'id')::uuid from s1)), '2026-06-01 12:30:00+00'::timestamptz, 'submitted_at is set');
select is((select count(*)::int from public.audit_log where action = 'resource.submitted' and entity_id = (select j ->> 'id' from s1)), 1, 'one resource.submitted audit row');
select is((select metadata from public.audit_log where action = 'resource.submitted' and entity_id = (select j ->> 'id' from s1)),
  '{"consent": false, "category": "forms", "fileType": "pdf"}'::jsonb, 'the audit metadata holds the category, the type and the consent flag');
-- replay
select is(tests.rows_as('u-member', format('select public.submit_resource(%L, %L, false, %L) as r', (select j ->> 'uploadId' from r1),
  pg_temp.input('Fictional minutes'), '00000000-0000-4000-8000-0000000096a1')) -> 0 -> 'r' ->> 'id', (select j ->> 'id' from s1), 'a replay returns the same item');
select is((select count(*)::int from public.audit_log where action = 'resource.submitted' and entity_id = (select j ->> 'id' from s1)), 1, 'a replay writes no second audit row');

-- the approvers are told, in the app and by e-mail, and no one else
select is(pg_temp.notified('u-advisor', (select j ->> 'id' from s1)) + pg_temp.notified('u-s12', (select j ->> 'id' from s1)), 2, 'both ch-1 Chairmen are notified');
select is(pg_temp.notified('u-admin', (select j ->> 'id' from s1)), 1, 'the system administrator is notified');
select is((select count(*)::int from public.notifications n where n.link ->> 'entityId' = (select j ->> 'id' from s1)
            and n.title ->> 'key' = 'messages.notifications.resourcePending.title'),
  (select count(*)::int from unnest(internal.audience_with_permission('resource.approve', (select ch1 from k))) a where a <> tests.uid('u-member')),
  'exactly the holders of resource.approve for ch-1 are notified');
select is(pg_temp.notified('x-ch2-chairman', (select j ->> 'id' from s1)) + pg_temp.notified('u-member', (select j ->> 'id' from s1)), 0, 'neither the ch-2 Chairman nor the uploader is notified');
select ok(pg_temp.mailed('u-advisor') = 1 and pg_temp.mailed('u-admin') = 1, 'each approver gets exactly one e-mail, never a second one next to notify_users''s own');
select is((select params from public.email_outbox where user_id = tests.uid('u-advisor') and key = 'messages.notifications.resourcePending'),
  (select jsonb_build_object('type', 'PDF', 'chapter', internal.loc(name_en, name_bg)) from public.chapters where id = (select ch1 from k)),
  'the e-mail carries the chapter and the type, and no name, title or file name');
select is((select mode || '/' || category from public.email_outbox where user_id = tests.uid('u-advisor') and key = 'messages.notifications.resourcePending'), 'immediate/approvals', 'the e-mail is immediate, category approvals');
-- an approver who switched every e-mail off is still mailed
insert into public.notification_prefs (user_id, categories)
values (tests.uid('u-s12'), jsonb_set(internal.default_notification_prefs() -> 'categories', '{approvals,email}', 'false'))
  on conflict (user_id) do update set categories = excluded.categories;
create temp table s2 on commit drop as select pg_temp.submit('u-member', 'Second minutes') as j;
select is(pg_temp.mailed('u-s12'), 2, 'no preference suppresses the approver e-mail');

-- who reads a pending item
select is(jsonb_array_length(tests.rows_as('u-member', format('select id from public.resources where id = %L', (select j ->> 'id' from s1)))), 1, 'the uploader reads it by a direct select');
select is(jsonb_array_length(tests.rows_as('u-advisor', format('select id from public.resources where id = %L', (select j ->> 'id' from s1)))), 1, 'the Chairman reads it');
select is(jsonb_array_length(tests.rows_as('u-admin', format('select id from public.resources where id = %L', (select j ->> 'id' from s1)))), 1, 'the system administrator reads it');
select is(jsonb_array_length(tests.rows_as('x-senior', format('select id from public.resources where id = %L', (select j ->> 'id' from s1)))), 0, 'another member of the chapter does not read it by a direct select');
select is(jsonb_array_length(tests.rows_as('u-officer', format('select id from public.resources where id = %L', (select j ->> 'id' from s1)))), 0, 'a chapter officer who is not an approver does not read it');
select is(jsonb_array_length(tests.rows_as('u-p01', format('select id from public.resources where id = %L', (select j ->> 'id' from s1)))), 0, 'a ch-2 member does not read it');
select is(pg_temp.err('x-senior', format('select public.get_resource(%L)', (select j ->> 'id' from s1))), 'PT404|dbCore.errors.notFound|', 'get_resource hides it from another member');
select is(pg_temp.err('x-senior', format('select public.request_resource_download(%L)', (select j ->> 'id' from s1))), 'PT404|dbCore.errors.notFound|', 'request_resource_download hides it from another member');
select is(tests.rows_as('u-member', format('select public.get_resource(%L) ->> ''status'' as s', (select j ->> 'id' from s1))) -> 0 ->> 's', 'pending', 'get_resource shows it to the uploader');
select is(tests.rows_as('u-advisor', format('select public.request_resource_download(%L) ->> ''watermark'' as w', (select j ->> 'id' from s1))) -> 0 ->> 'w', 'false', 'the Chairman may open the file to review it');
select is((select download_count from public.resource_download_counts where resource_id = (select (j ->> 'id')::uuid from s1)), 0::bigint, 'a review download is not counted');
select is((select count(*)::int from jsonb_array_elements(tests.rows_as('u-member', 'select public.list_resources(p_page_size => 100) as l') -> 0 -> 'l' -> 'items') i
            where i ->> 'status' = 'pending'), 0, 'list_resources never lists a pending item, even to its uploader');
select is((select count(*)::int from jsonb_array_elements(tests.rows_as('u-admin', 'select public.list_resources(p_include_archived => true, p_page_size => 100) as l') -> 0 -> 'l' -> 'items') i
            where i ->> 'status' = 'pending'), 0, 'nor with archived rows included');

-- the category and file rules
select is(pg_temp.err('u-member', format('select public.submit_resource(%L, %L, false)', (select (pg_temp.reserve('u-member', 'r.pdf', 'pdf', 10)) ->> 'uploadId'), pg_temp.input('Ritual', 'rituals'))),
  'PT422|libraryDb.errors.categoryNotAllowed|', 'rituals are refused');
select is(pg_temp.err('u-member', format('select public.submit_resource(gen_random_uuid(), %L, false)', pg_temp.input('Policy', 'policies'))), 'PT422|libraryDb.errors.categoryNotAllowed|', 'policies are refused');
select is(pg_temp.err('u-member', format('select public.submit_resource(gen_random_uuid(), %L, false)', pg_temp.input('Brand', 'branding'))), 'PT422|libraryDb.errors.categoryNotAllowed|', 'branding is refused');
select is(pg_temp.err('u-member', format('select public.submit_resource(gen_random_uuid(), %L, false)', pg_temp.input('Lead', 'leadership'))), 'PT422|libraryDb.errors.categoryNotAllowed|', 'leadership is refused');
select is(pg_temp.err('u-member', format('select public.submit_resource(gen_random_uuid(), %L, false)', pg_temp.input('Parents', 'parents'))), 'PT422|libraryDb.errors.categoryNotAllowed|', 'a member cannot submit into the parents'' section');
select is(pg_temp.err('u-parent', format('select public.submit_resource(gen_random_uuid(), %L, false)', pg_temp.input('Forms', 'forms'))), 'PT422|libraryDb.errors.categoryNotAllowed|', 'a parent cannot submit outside the parents'' section');
create temp table img on commit drop as select pg_temp.reserve('u-member', 'photo.jpg', 'jpg', 3000) as j;
select pg_temp.put((select j from img), 'u-member', 3000, 'image/jpeg');
select is(pg_temp.err('u-member', format('select public.submit_resource(%L, %L, false)', (select j ->> 'uploadId' from img), pg_temp.input('Photo', 'events'))),
  'PT422|libraryDb.errors.consentRequired|', 'an image without the consent tick is refused');
-- a parent's item: national, parents' section, approved by system administrators only
create temp table p1 on commit drop as select pg_temp.submit('u-parent', 'Parents idea', cat => 'parents') as j;
select ok((select j ->> 'chapterId' is null and j ->> 'category' = 'parents' and j ->> 'status' = 'pending' from p1), 'a parent''s item is a pending national item of the parents'' section');
select ok(pg_temp.notified('u-admin', (select j ->> 'id' from p1)) = 1 and pg_temp.notified('u-advisor', (select j ->> 'id' from p1)) = 0, 'only system administrators are told of a parents'' item');

-- the pending cap: ten per uploader
do $$ begin for i in 3..10 loop perform pg_temp.submit('u-member', 'Filler ' || i); end loop; end $$;
select is(pg_temp.err('u-member', format('select public.submit_resource(%L, %L, false)',
  (select (pg_temp.reserve('u-member', 'eleventh.pdf', 'pdf', 10)) ->> 'uploadId'), pg_temp.input('Eleventh'))), 'PT422|resourcesDb.errors.fileMissing|',
  'without a stored object the eleventh call fails on the file first');
create temp table r11 on commit drop as select pg_temp.reserve('u-member', 'eleventh.pdf', 'pdf', 10) as j;
select pg_temp.put((select j from r11), 'u-member', 10, 'application/pdf');
select is(pg_temp.err('u-member', format('select public.submit_resource(%L, %L, false)', (select j ->> 'uploadId' from r11), pg_temp.input('Eleventh'))),
  'PT409|libraryDb.errors.tooManyPending|', 'an eleventh pending item is refused');

select * from finish();
rollback;
