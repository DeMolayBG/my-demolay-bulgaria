-- Owner decision 2027-01-02: a parent's chapter follows their linked child (migrations 20260101986110, 986120, 986130).
-- A link to a child of another chapter, two children in two chapters, a child's transfer and an unlink: the parent's own
-- chapter follows the first open link (audited), the parent's chapter-level reading grants cover exactly the children's
-- chapters, the questionnaire offers one form per chapter, and the parent is never in a chapter chat group.
begin;
select plan(59);

create function pg_temp.call(p text, q text) returns jsonb language sql as $$
  select tests.rows_as(p, 'select ' || q || ' as r') -> 0 -> 'r'
$$;
create function pg_temp.chapters(p text, perm text) returns text language sql as $$
  select (select string_agg(right(x::text, 1), ',' order by x) from jsonb_array_elements_text(pg_temp.call(p, format('to_jsonb(app.chapters_for(%L))', perm))) x)
$$;
create function pg_temp.events_seen(p text, ch uuid) returns int language sql as $$
  select (tests.rows_as(p, format('select count(*)::int as n from public.events where chapter_id = %L and status = ''published''', ch)) -> 0 ->> 'n')::int
$$;
create function pg_temp.home(p text) returns text language sql as $$
  select right(chapter_id::text, 1) from public.members where user_id = tests.uid(p)
$$;
create function pg_temp.followed(p text) returns int language sql as $$
  select count(*)::int from public.audit_log where action = 'member.chapter_followed_child' and subject_user_id = tests.uid(p)
$$;
create function pg_temp.forms(p text) returns text language sql as $$
  select string_agg(coalesce(right(f ->> 'chapterId', 1), '-'), ',' order by n)
    from jsonb_array_elements(pg_temp.call(p, 'public.chapter_questionnaire_forms()')) with ordinality x(f, n)
$$;

-- ch-1 = ...0001, ch-2 = ...0002, ch-3 = ...0003. u-parent (Elena) is the parent of u-member (Martin, ch-1);
-- u-par1 (Daniela) of Nikola (ch-1). Ivan, Kristian and Asen (a minor) are active members of ch-2; Maria a parent without a link.
create temp table ids as select
  '665fdf19-9779-14c5-3142-5a443250250c'::uuid as ivan, '8d75b2f0-3c2d-fa5a-9dc0-14ebc74026e8'::uuid as kristian,
  '35cb0a68-4601-03ad-8c0e-733ddad7b6e1'::uuid as maria, '291a9dd0-b92f-3c4f-e9a3-9399b9b1556e'::uuid as asen,
  'c0a00000-0000-4000-8000-000000000001'::uuid as ch1, 'c0a00000-0000-4000-8000-000000000002'::uuid as ch2,
  'c0a00000-0000-4000-8000-000000000003'::uuid as ch3;

-- structure
select has_function('internal', 'parent_chapters', array['uuid'], 'internal.parent_chapters exists');
select is(has_function_privilege('authenticated', 'internal.parent_chapter_follow(uuid)', 'execute'), false, 'the sync is internal');
select is(has_function_privilege('authenticated', 'public.chapter_questionnaire_forms()', 'execute'), true, 'authenticated may list its questionnaire forms');
select is(has_function_privilege('anon', 'public.chapter_questionnaire_forms()', 'execute'), false, 'anon may not');
select ok(exists (select 1 from app.audit_actions where code = 'member.chapter_followed_child'), 'the audit action exists');

-- the real path: an administrator links a parent (Maria, own chapter ch-1, no link yet) to a minor of ch-2 (Asen). The
-- deferred audit guard runs at once here, so the audited chapter change is accepted as a commit would accept it.
select is(tests.rows_as('u-admin', format('select public.parent_link_add(%L, %L) as r', (select maria from ids), (select asen from ids))) -> 0 -> 'r' ->> 'linked',
          'true', 'parent_link_add links across chapters');
select is((select right(chapter_id::text, 1) from public.members where user_id = (select maria from ids)), '2', 'the parent moved to the child''s chapter');
select lives_ok('set constraints all immediate', 'the audit guard accepts the parent''s chapter change');
set constraints all deferred;
select is((select count(*)::int from public.audit_log where action = 'member.chapter_followed_child' and subject_user_id = (select maria from ids) and actor_id is null), 1,
          'audited once, as a system change');

-- baseline: one child in ch-1
select is(pg_temp.home('u-parent'), '1', 'the parent starts in the child''s chapter');
select is(pg_temp.chapters('u-parent', 'event.read'), '1', 'the parent reads the events of ch-1 only');
select is(pg_temp.events_seen('u-parent', (select ch2 from ids)), 0, 'no ch-2 event is visible');
select is(pg_temp.forms('u-parent'), '1', 'one questionnaire form, for ch-1');

-- a cross-chapter link, made later than the first: the parent stays in ch-1 and now also reads ch-2
insert into public.parent_child_links (parent_id, child_id, source, created_at)
  values (tests.uid('u-parent'), (select ivan from ids), 'admin_test', '2099-01-01T00:00:00Z');
select is(pg_temp.home('u-parent'), '1', 'a second link does not move the parent (the first link decides)');
select is(pg_temp.followed('u-parent'), 0, 'nothing to audit when the chapter does not change');
select is(pg_temp.chapters('u-parent', 'event.read'), '1,2', 'events: both children''s chapters');
select is(pg_temp.chapters('u-parent', 'feed.read'), '1,2', 'the feed: both children''s chapters');
select is(pg_temp.chapters('u-parent', 'resource.read'), '1,2', 'the library: both children''s chapters');
select is(pg_temp.chapters('u-parent', 'parents.read'), '1,2', 'the parents'' section: both children''s chapters');
select cmp_ok(pg_temp.events_seen('u-parent', (select ch2 from ids)), '>', 0, 'a ch-2 event is now visible');
select is(pg_temp.events_seen('u-parent', (select ch3 from ids)), 0, 'a chapter without a child stays closed');
select ok(not (pg_temp.call('u-parent', 'app.can_anywhere(''ritual.read'')'))::text::boolean, 'still no ritual material for a parent');
select ok(not internal.chat_group_member('chapter_group', (select ch1 from ids), tests.uid('u-parent'))
      and not internal.chat_group_member('chapter_group', (select ch2 from ids), tests.uid('u-parent')), 'the parent is in neither chapter chat group');
select ok(pg_temp.call('u-parent', 'to_jsonb(app.my_chapter_ids())') ? (select ch2::text from ids), 'the feed''s "my chapters" lists ch-2');
select ok(tests.uid('u-parent') = any (internal.post_audience_recipients('a0090000-0000-4000-8000-000000000009')), 'a ch-2 post reaches the parent');
select ok(tests.uid('u-parent') = any (internal.broadcast_audience('chapter', (select ch2 from ids), tests.uid('u-admin'))), 'a broadcast to ch-2 reaches the parent');
select ok(tests.uid('u-parent') = any (internal.audience_with_permission('event.read', (select ch2 from ids))), 'so does a notice to the readers of ch-2 events');
select ok(not tests.uid('u-parent') = any (internal.broadcast_audience('chapter', (select ch3 from ids), tests.uid('u-admin'))), 'a broadcast to a chapter without a child does not');

-- two forms, one per chapter; a save picks its chapter, a foreign chapter is refused
select tests.rows_as('u-admin', 'select public.chapter_questionnaire_set_enabled(true) as r');
select is(pg_temp.forms('u-parent'), '1,2', 'two questionnaire forms, in the order of the links');
select is(pg_temp.call('u-parent', 'public.chapter_questionnaire_mine()') ->> 'chapterId', (select ch1::text from ids), 'mine keeps answering for the first chapter');
select is(tests.rows_as('u-parent', format('select public.chapter_questionnaire_save(%L::jsonb) as r',
            jsonb_build_object('chapterId', (select ch2 from ids), 'generalNote', 'За ch-2.'))) -> 0 -> 'r' ->> 'chapterId',
          (select ch2::text from ids), 'a save with chapterId answers for that chapter');
select is((select chapter_id from public.chapter_questionnaire_responses where user_id = tests.uid('u-parent')), (select ch2 from ids), 'the answer is stored under ch-2');
select ok(tests.throws_code('u-parent', format('select public.chapter_questionnaire_save(%L::jsonb)', jsonb_build_object('chapterId', (select ch3 from ids))),
          'PT422', 'validation.invalid'), 'a chapter without a child is refused');
select ok(tests.throws_code('u-parent', $$ select public.chapter_questionnaire_save('{"chapterId":"nope"}') $$, 'PT422', 'validation.invalid'), 'a malformed chapter id is refused');
select ok(tests.throws_code('u-member', format('select public.chapter_questionnaire_save(%L::jsonb)', jsonb_build_object('chapterId', (select ch2 from ids))),
          'PT422', 'validation.invalid'), 'a member answers only for the own chapter');
select ok(tests.throws_code('u-parent', format('select public.chapter_questionnaire_save(%L::jsonb)',
            jsonb_build_object('chapterId', (select ch2 from ids), 'wrongEventIds', jsonb_build_array((select id from public.events where chapter_id = (select ch1 from ids) and status = 'published' limit 1)))),
          'PT422', 'validation.invalid'), 'a wrong event is checked against the chosen chapter');
select is(jsonb_array_length(pg_temp.call('u-parent', 'public.chapter_questionnaire_forms()') -> 1 -> 'upcomingEvents') >= 0, true, 'the second form lists its upcoming events');
select is((select (f ->> 'answered')::boolean from jsonb_array_elements(pg_temp.call('u-parent', 'public.chapter_questionnaire_forms()')) f
            where f ->> 'chapterId' = (select ch2::text from ids)), true, 'the ch-2 form shows the answer');

-- unlink the first child: the parent moves to the remaining child's chapter (audited) and loses ch-1
update public.parent_child_links set ended_at = internal.now() where parent_id = tests.uid('u-parent') and child_id = tests.uid('u-member') and ended_at is null;
select is(pg_temp.home('u-parent'), '2', 'after the unlink the parent follows the remaining child');
select is(pg_temp.followed('u-parent'), 1, 'the change is audited once');
select is((select metadata from public.audit_log where action = 'member.chapter_followed_child' and subject_user_id = tests.uid('u-parent')),
          jsonb_build_object('from', (select ch1 from ids), 'to', (select ch2 from ids)), 'the audit row names both chapters, nothing else');
select is(pg_temp.chapters('u-parent', 'event.read'), '2', 'events: only ch-2 now');
select is(pg_temp.events_seen('u-parent', (select ch1 from ids)), 0, 'ch-1 events are closed after the unlink');
select is(pg_temp.forms('u-parent'), '2', 'one form, for ch-2');

-- the child transfers to ch-3: the link's chapter and the parent follow
update public.members set chapter_id = (select ch3 from ids) where user_id = (select ivan from ids);
select is((select right(child_chapter_id::text, 1) from public.parent_child_links where child_id = (select ivan from ids) and ended_at is null), '3',
          'a child with a parent link can move (the link''s chapter follows)');
select is(pg_temp.home('u-parent'), '3', 'the parent follows the child''s transfer');
select is(pg_temp.followed('u-parent'), 2, 'the transfer is audited too');
select is(pg_temp.chapters('u-parent', 'event.read'), '3', 'events follow the transfer');
select throws_ok(format('update public.parent_child_links set child_chapter_id = %L where child_id = %L', (select ch1 from ids), (select ivan from ids)),
          'PT403', 'dbCore.errors.forbidden', 'child_chapter_id still cannot be set to anything but the child''s chapter');

-- the last link ends: the parent keeps the last chapter (not null) and reads it, like a parent who was never linked
update public.parent_child_links set ended_at = internal.now() where parent_id = tests.uid('u-parent') and ended_at is null;
select is(pg_temp.home('u-parent'), '3', 'with no link left the parent keeps the last chapter');
select is(pg_temp.chapters('u-parent', 'event.read'), '3', 'and reads that chapter, as an unlinked parent always did');
select ok(pg_temp.call('u-parent', 'app.can_anywhere(''event.read'')')::text::boolean, 'national events stay readable');
select is(pg_temp.forms('u-parent'), '3', 'the questionnaire offers the own chapter');

-- two children in two chapters from the start
insert into public.parent_child_links (parent_id, child_id, source, created_at)
  values (tests.uid('u-par1'), (select kristian from ids), 'admin_test', '2099-01-01T00:00:00Z');
select is(pg_temp.home('u-par1'), '1', 'two children in two chapters: the first link''s chapter is the parent''s own');
select is(pg_temp.forms('u-par1'), '1,2', 'and there is one form per chapter');

-- sign-up: a parent's chapter is derived from the child's DeM ID (a member first, then a person record); an unknown DeM ID
-- is neither refused nor reported, and the form's chapter stays the fallback
create function pg_temp.start(child text) returns uuid language plpgsql as $$
declare
  v jsonb;
  vers jsonb := (select jsonb_object_agg(d.kind, d.version) from public.consent_documents d where d.is_current and d.kind in ('privacy', 'terms'));
begin
  perform tests.as_persona('service');
  v := public.signup_start(jsonb_build_object('memberType', 'parent', 'firstName', 'Test', 'lastName', 'Parent', 'birthDate', '1980-03-03',
    'chapterId', 'c0a00000-0000-4000-8000-000000000001', 'childDemId', child, 'email', 'parent-' || lower(child) || '@example.org',
    'phone', '+35900000' || lpad((abs(hashtext(child)) % 10000)::text, 4, '0'), 'password', 'Str0ng!Passw0rd',
    'consents', jsonb_build_object('privacy', true, 'terms', true),
    'consentVersions', vers),
    '198.51.100.40', '\xe1'::bytea, '\xb1'::bytea);
  perform tests.reset();
  return (select d.chapter_id from public.signup_drafts d where d.id = (v ->> 'signupId')::uuid);
end $$;
select is(pg_temp.start('DEM-BG-9018'), (select ch2 from ids), 'a parent who picks ch-1 for a ch-2 child is filed under ch-2');
select is(pg_temp.start('DEM-BG-9016'), (select ch1 from ids), 'a ch-1 child gives ch-1');
select is(pg_temp.start('990120'), (select ch2 from ids), 'a child known only from a person record gives that record''s chapter');
select is(pg_temp.start('DEM-BG-0999'), (select ch1 from ids), 'an unknown DeM ID keeps the form''s chapter, without an error');

select * from finish();
rollback;
