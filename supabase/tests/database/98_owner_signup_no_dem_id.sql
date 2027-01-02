-- Owner decision 2027-01-02 (20260101986210): a person invited by national staff signs up without a DeM ID; national staff
-- add the ID later (audited, unique, never from a name), and a later DeMolay International import does not add a second
-- person. Self-signup and a chapter officer's invitation still need an ID. Fictional subjects only.
begin;
select plan(49);
select tests.set_now('2026-06-01T00:00:00Z');

create function pg_temp.call(p text, q text) returns jsonb language sql as $$
  select tests.rows_as(p, 'select ' || q || ' as r') -> 0 -> 'r'
$$;
create function pg_temp.err(q text, p text default 'service') returns text language plpgsql as $$
declare v_state text; v_msg text;
begin
  perform tests.as_persona(p);
  begin
    execute q;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    perform tests.reset();
    return v_state || ':' || v_msg;
  end;
  perform tests.reset();
  return 'ok';
end $$;
-- an invitation without a DeM ID by persona p; returns the one-time token
create function pg_temp.invite(p text, email text) returns text language sql as $$
  select pg_temp.call(p, format('public.invitation_create(%L::jsonb)', jsonb_build_object('email', email, 'firstName', 'Nova',
    'lastName', 'Nodem', 'memberType', 'active', 'chapterId', 'c0a00000-0000-4000-8000-000000000001'))) ->> 'token'
$$;
create function pg_temp.pl(email text, token text, over jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('memberType', 'active', 'firstName', 'Nova', 'lastName', 'Nodem', 'birthDate', '2000-03-03',
    'chapterId', 'c0a00000-0000-4000-8000-000000000001', 'demId', null, 'email', email, 'phone', '+3590000008' || (10 + length(email)),
    'password', 'Str0ng!Passw0rd', 'invitationToken', token, 'consents', jsonb_build_object('privacy', true, 'terms', true, 'photo', false),
    'consentVersions', jsonb_build_object('privacy', '2027-01', 'terms', '2027-01')) || over
$$;
create function pg_temp.start_sql(pl jsonb) returns text language sql as $$
  select format('select public.signup_start(%L::jsonb, %L, %L::bytea, %L::bytea)', pl, '10.9.0.1', '\xe1', '\xb1')
$$;
create function pg_temp.finish(p_id uuid, p_uid uuid, p_email text) returns jsonb language plpgsql as $$
begin
  insert into auth.users (id, email) values (p_uid, p_email);
  perform tests.rows_as('service', format('select public.signup_verify(%L, %L::bytea, %L::bytea) as r', p_id, '\xe1', '\xb1'));
  return tests.rows_as('service', format('select public.signup_finalize(%L, %L) as r', p_id, p_uid)) -> 0 -> 'r';
end $$;
create function pg_temp.set_sql(u uuid, dem text, link boolean default false) returns text language sql as $$
  select format('select public.member_dem_id_set(%L, %L, %L)', u, dem, link)
$$;
-- 20260101986110, 20260101986210 and 20260101986310 each repeat the members guard list in full; whichever runs last,
-- every action stays accepted.
select ok((select allowed_actions @> array['account.approved', 'account.rejected', 'account.signup_submitted', 'invitation.accepted', 'member.admin_bootstrapped',
        'member.chapter_followed_child', 'member.chapter_moved_by_import', 'member.consent_changed', 'member.dem_id_set',
        'member.email_changed', 'member.phone_changed', 'member.profile_updated', 'member.promoted_senior', 'member.status_changed',
        'person.chapter_picked'] from internal.require_audit_registry where table_name = 'public.members'::regclass),
  'the members guard accepts every action of the three migrations');
alter table public.registry_chapter_codes disable trigger require_audit;
insert into public.registry_chapter_codes (code, chapter_id) values ('066033', 'c0a00000-0000-4000-8000-000000000001') on conflict (code) do nothing;
alter table public.registry_chapter_codes enable trigger require_audit;

-- who waives the ID ------------------------------------------------------------------------------------------------------
create temp table tok as select
  pg_temp.invite('u-national-officer', 'nodem.national@example.org') as nat,
  pg_temp.invite('u-admin', 'nodem.sysadmin@example.org') as sys,
  pg_temp.invite('u-officer', 'nodem.chapter@example.org') as chap;
select is((select pre_approved from public.invitations where email = 'nodem.national@example.org'), false,
  'an invitation without a DeM ID is not pre-approved (the account waits for a verifier)');
select is(pg_temp.call('anon', format('public.invitation_preview(%L)', (select nat from tok))) -> 'demIdOptional', 'true'::jsonb,
  'the preview of a national coordinator''s invitation says the DeM ID is optional');
select is(pg_temp.call('anon', format('public.invitation_preview(%L)', (select sys from tok))) -> 'demIdOptional', 'true'::jsonb,
  'the preview of a system administrator''s invitation says the DeM ID is optional');
select is(pg_temp.call('anon', format('public.invitation_preview(%L)', (select chap from tok))) -> 'demIdOptional', 'false'::jsonb,
  'the preview of a chapter secretary''s invitation keeps the DeM ID required');
select is(pg_temp.err(pg_temp.start_sql(pg_temp.pl('nodem.chapter@example.org', (select chap from tok)))), 'PT422:signup.errors.demIdRequired',
  'a chapter secretary''s invitation still needs a DeM ID');
select is(pg_temp.err(pg_temp.start_sql(pg_temp.pl('nodem.self@example.org', null))), 'PT422:signup.errors.demIdRequired',
  'a self-signup still needs a DeM ID');
select is(pg_temp.err(pg_temp.start_sql(pg_temp.pl('nodem.national@example.org', (select nat from tok), '{"demId":"bad id!"}'))),
  'PT422:signup.errors.demIdFormat', 'a typed DeM ID is still checked on a national invitation');
select is(pg_temp.err(pg_temp.start_sql(pg_temp.pl('nodem.national@example.org', (select nat from tok), '{"memberType":"parent","childDemId":"DEM-BG-9016"}'))),
  'ok', 'the invitation, not the form, decides the member type (active, the ID optional)');

-- an inviter who is no longer an active account no longer waives the ID (read at use time). The members guard is
-- lifted for the rest of the file (fixture writes); the audit rows of member_dem_id_set are checked one by one below.
alter table public.members disable trigger require_audit;
update public.members set status = 'suspended' where user_id = tests.uid('u-national-officer');
select is(pg_temp.err(pg_temp.start_sql(pg_temp.pl('nodem.national@example.org', (select nat from tok)))), 'PT422:signup.errors.demIdRequired',
  'once the inviter is suspended, the invitation needs a DeM ID again');
update public.members set status = 'active' where user_id = tests.uid('u-national-officer');

-- sign-up, approval ------------------------------------------------------------------------------------------------------
create temp table d as select (pg_temp.call('service', format('public.signup_start(%L::jsonb, %L, %L::bytea, %L::bytea)',
  pg_temp.pl('nodem.national@example.org', (select nat from tok)), '10.9.0.2', '\xe1', '\xb1')) ->> 'signupId')::uuid as id;
select is((select dem_id is null and invitation_id is not null from public.signup_drafts where id = (select id from d)), true,
  'the draft of a national invitation holds no DeM ID');
select is(pg_temp.finish((select id from d), '70000000-0000-4000-8000-00000000d001', 'nodem.national@example.org') ->> 'status',
  'pending_verification', 'the account waits for a verifier');
select is((select count(*)::int from pg_temp.call('u-national-officer', 'public.member_dem_id_pending_list()') r, jsonb_array_elements(r -> 'items') e
            where e ->> 'userId' = '70000000-0000-4000-8000-00000000d001'), 0, 'a pending account is not listed yet (approval comes first)');
select is(pg_temp.err(pg_temp.set_sql('70000000-0000-4000-8000-00000000d001', 'DEM-ND-0001'), 'u-admin'), 'PT409:accounts.errors.demIdNotActive',
  'no ID is added before approval (approval copies the signup''s claimed ID over it)');
select is(pg_temp.err(format('select public.verification_decide(%L, %L, null)', '70000000-0000-4000-8000-00000000d001', 'approve'), 'u-national-officer'),
  'ok', 'a national verifier approves it without a DeM ID');
select is((select status || '/' || coalesce(dem_id, 'none') from public.members where user_id = '70000000-0000-4000-8000-00000000d001'),
  'active/none', 'the member is active with no DeM ID');

-- the DeM ID pending list ------------------------------------------------------------------------------------------------
select ok(tests.throws_code('u-officer', 'select public.member_dem_id_pending_list()', 'PT403'), 'a chapter secretary cannot list DeM ID pending accounts');
select ok(tests.throws_code('u-member', 'select public.member_dem_id_pending_list()', 'PT403'), 'a member cannot list them');
select ok(tests.throws_code('anon', 'select public.member_dem_id_pending_list()', '42501'), 'anon cannot list them');
create temp table pl1 as select pg_temp.call('u-national-officer', 'public.member_dem_id_pending_list()') as r;
select is((select e ->> 'viaInvitation' from pl1, jsonb_array_elements(r -> 'items') e where e ->> 'userId' = '70000000-0000-4000-8000-00000000d001'),
  'true', 'the new member is listed as DeM ID pending, through an invitation');
select is((select count(*)::int from pl1, jsonb_array_elements(r -> 'items') e where e ->> 'memberType' = 'parent'), 0, 'parents are never listed');
select is((select tests.keys(e) from pl1, jsonb_array_elements(r -> 'items') e limit 1),
  array['chapterId', 'createdAt', 'displayName', 'memberType', 'status', 'userId', 'viaInvitation'], 'a row carries no contact data and no ID');

-- adding the ID ----------------------------------------------------------------------------------------------------------
select ok(tests.throws_code('u-officer', pg_temp.set_sql('70000000-0000-4000-8000-00000000d001', 'DEM-ND-0001'), 'PT403'),
  'a chapter secretary cannot add a DeM ID');
select is(pg_temp.err(pg_temp.set_sql('70000000-0000-4000-8000-00000000d001', 'x'), 'u-admin'), 'PT422:signup.errors.demIdFormat', 'a malformed ID is refused');
select is(pg_temp.err(pg_temp.set_sql('70000000-0000-4000-8000-00000000d001', 'dem-bg-9016'), 'u-admin'), 'PT409:accounts.errors.demIdTaken',
  'an ID another member holds is refused (any case)');
select is(pg_temp.err(pg_temp.set_sql(tests.uid('u-parent'), 'DEM-ND-0009'), 'u-admin'), 'PT422:accounts.errors.demIdParent', 'a parent gets no DeM ID');
select is(pg_temp.err(pg_temp.set_sql(tests.uid('u-member'), 'DEM-ND-0009'), 'u-admin'), 'PT409:accounts.errors.demIdAlreadySet', 'an ID is never replaced here');

-- 1) no record holds the ID: a manual record keyed by the ID is created and linked
-- (the members guard is on again for this write: the check below runs it as a commit would)
alter table public.members enable trigger require_audit;
select is(pg_temp.call('u-national-officer', format('public.member_dem_id_set(%L, %L, false, %L)', '70000000-0000-4000-8000-00000000d001', ' dem-nd-0001 ',
  '70000000-0000-4000-8000-0000000d0001')) - 'personId', '{"userId":"70000000-0000-4000-8000-00000000d001","demId":"DEM-ND-0001","linked":false}'::jsonb,
  'a national coordinator adds the ID (trimmed, upper case)');
select is((select m.dem_id || '/' || p.import_key || '/' || p.source || '/' || p.claim_step from public.members m join public.person_records p on p.claimed_user_id = m.user_id
            where m.user_id = '70000000-0000-4000-8000-00000000d001'), 'DEM-ND-0001/DEM-ND-0001/manual/done',
  'the account holds the ID and a manual record keyed by it is linked (no claim wizard)');
select is((select string_agg(action, ',' order by seq) from public.audit_log where subject_user_id = '70000000-0000-4000-8000-00000000d001'
            and action in ('member.dem_id_set', 'person.account_linked')), 'person.account_linked,member.dem_id_set', 'both writes are audited');
select is((select actor_id = tests.uid('u-national-officer') and request_id = '70000000-0000-4000-8000-0000000d0001' from public.audit_log
            where action = 'member.dem_id_set' and subject_user_id = '70000000-0000-4000-8000-00000000d001'), true, 'by the caller, with the request id');
select is(pg_temp.call('u-national-officer', format('public.member_dem_id_set(%L, %L, false, %L)', '70000000-0000-4000-8000-00000000d001', 'DEM-ND-0001',
  '70000000-0000-4000-8000-0000000d0001')) ->> 'demId', 'DEM-ND-0001', 'a replay writes nothing and answers the ID');
select lives_ok('set constraints all immediate', 'the audit guard accepts the DeM ID write');
set constraints all deferred;
alter table public.members disable trigger require_audit;
select is((select count(*)::int from pg_temp.call('u-national-officer', 'public.member_dem_id_pending_list()') r, jsonb_array_elements(r -> 'items') e
            where e ->> 'userId' = '70000000-0000-4000-8000-00000000d001'), 0, 'the member leaves the DeM ID pending list');

-- a later DeMolay International import keyed by the ID updates that record: one person, one dues subject
select is(tests.rows_as('service', format('select public.service_person_import(%L::jsonb, %L::uuid) as r', jsonb_build_object('people', jsonb_build_array(
  jsonb_build_object('core', jsonb_build_object('importKey', 'DEM-ND-0001', 'demId', 'DEM-ND-0001', 'firstNameEn', 'Nova', 'lastNameEn', 'Nodem',
    'memberType', 'active', 'diStatus', 'Active', 'chapterCode', '066033', 'source', 'di_csv', 'isFictional', true),
    'restricted', '{}'::jsonb, 'extraColumns', '{}'::jsonb, 'sourceHash', repeat('e', 64)))), tests.uid('u-admin'))) -> 0 -> 'r',
  '{"created":0,"updated":1,"unchanged":0}'::jsonb, 'the import updates the linked record instead of adding a person');
select is((select count(*)::int from internal.dues_subjects() s left join public.person_records p on p.id = s.person_id
            where s.user_id = '70000000-0000-4000-8000-00000000d001' or p.claimed_user_id = '70000000-0000-4000-8000-00000000d001'), 1,
  'the member is one dues subject');

-- 2) an unclaimed record already holds the ID: linked only when the caller confirms
insert into auth.users (id, email) values ('70000000-0000-4000-8000-00000000d002', 'nodem.two@example.org');
insert into public.members (user_id, username, first_name_en, first_name_bg, last_name_en, last_name_bg, display_name_en, display_name_bg,
                            member_type, status, chapter_id, is_fictional)
values ('70000000-0000-4000-8000-00000000d002', 'nodem.two', 'Nova', 'Нова', 'Second', 'Втора', 'Nova Second', 'Нова Втора', 'active', 'active',
        'c0a00000-0000-4000-8000-000000000001', true);
insert into public.person_records (id, import_key, dem_id, first_name_en, last_name_en, member_type, chapter_id, source, is_fictional)
values ('70000000-0000-4000-8000-00000000e002', 'DEM-ND-0002', 'DEM-ND-0002', 'Someone', 'Else', 'active', 'c0a00000-0000-4000-8000-000000000001', 'di_csv', true),
       ('70000000-0000-4000-8000-00000000e003', 'DEM-ND-0003', 'DEM-ND-0003', 'Nova', 'Second', 'active', 'c0a00000-0000-4000-8000-000000000001', 'di_csv', true);
select is(pg_temp.err(pg_temp.set_sql('70000000-0000-4000-8000-00000000d002', 'DEM-ND-0002'), 'u-admin'), 'PT409:accounts.errors.demIdRecordExists',
  'an unclaimed record with that ID is not linked without a confirmation');
select is((select claimed_user_id from public.person_records where id = '70000000-0000-4000-8000-00000000e003'), null,
  'a record with the same name and another ID is never linked');
alter table public.members enable trigger require_audit;
select is(pg_temp.call('u-admin', format('public.member_dem_id_set(%L, %L, true)', '70000000-0000-4000-8000-00000000d002', 'DEM-ND-0002')) ->> 'linked', 'true',
  'confirmed, the record is linked');
select lives_ok('set constraints all immediate', 'the audit guard accepts the linked DeM ID write');
set constraints all deferred;
alter table public.members disable trigger require_audit;
select is((select claimed_user_id::text || '/' || claim_step from public.person_records where id = '70000000-0000-4000-8000-00000000e002'),
  '70000000-0000-4000-8000-00000000d002/done', 'the record belongs to the account');
select is(pg_temp.err(pg_temp.set_sql('70000000-0000-4000-8000-00000000d001', 'DEM-ND-0002'), 'u-admin'), 'PT409:accounts.errors.demIdAlreadySet',
  'a member who has an ID cannot take another one');

-- 3) the account's own record has no ID (a ledger-only person): it takes the ID and is keyed by it, so a later import
--    of that ID updates it (the record's unique DeM ID would otherwise refuse the import's new row)
insert into auth.users (id, email) values ('70000000-0000-4000-8000-00000000d004', 'nodem.four@example.org'),
                                          ('70000000-0000-4000-8000-00000000d005', 'nodem.five@example.org');
insert into public.members (user_id, username, first_name_en, first_name_bg, last_name_en, last_name_bg, display_name_en, display_name_bg,
                            member_type, status, chapter_id, is_fictional)
values ('70000000-0000-4000-8000-00000000d004', 'nodem.four', 'Nova', 'Нова', 'Fourth', 'Четвърта', 'Nova Fourth', 'Нова Четвърта', 'active', 'active',
        'c0a00000-0000-4000-8000-000000000001', true),
       ('70000000-0000-4000-8000-00000000d005', 'nodem.five', 'Nova', 'Нова', 'Fifth', 'Пета', 'Nova Fifth', 'Нова Пета', 'active', 'active',
        'c0a00000-0000-4000-8000-000000000001', true);
insert into public.person_records (id, import_key, dem_id, first_name_en, last_name_en, member_type, chapter_id, source, is_fictional,
                                   claimed_user_id, claimed_at, claim_step)
values ('70000000-0000-4000-8000-00000000e004', 'ledger-row-9004', null, 'Nova', 'Fourth', 'active', 'c0a00000-0000-4000-8000-000000000001', 'ledger', true,
        '70000000-0000-4000-8000-00000000d004', now(), 'done'),
       ('70000000-0000-4000-8000-00000000e005', 'DEM-ND-0005', 'DEM-ND-0005', 'Nova', 'Fifth', 'active', 'c0a00000-0000-4000-8000-000000000001', 'di_csv', true,
        '70000000-0000-4000-8000-00000000d005', now(), 'done');
alter table public.members enable trigger require_audit;
select is(pg_temp.call('u-admin', format('public.member_dem_id_set(%L, %L)', '70000000-0000-4000-8000-00000000d004', 'DEM-ND-0004')) ->> 'personId',
  '70000000-0000-4000-8000-00000000e004', 'the account''s own record without an ID takes it');
select lives_ok('set constraints all immediate', 'the audit guard accepts the own-record DeM ID write');
set constraints all deferred;
alter table public.members disable trigger require_audit;
select is((select dem_id || '/' || import_key from public.person_records where id = '70000000-0000-4000-8000-00000000e004'), 'DEM-ND-0004/DEM-ND-0004',
  'the record is keyed by the ID');
select is((select metadata ->> 'rekeyedRecord' from public.audit_log where action = 'member.dem_id_set'
            and subject_user_id = '70000000-0000-4000-8000-00000000d004'), 'true', 'the audit row says the record was re-keyed');
select is(tests.rows_as('service', format('select public.service_person_import(%L::jsonb, %L::uuid) as r', jsonb_build_object('people', jsonb_build_array(
  jsonb_build_object('core', jsonb_build_object('importKey', 'DEM-ND-0004', 'demId', 'DEM-ND-0004', 'firstNameEn', 'Nova', 'lastNameEn', 'Fourth',
    'memberType', 'active', 'diStatus', 'Active', 'chapterCode', '066033', 'source', 'di_csv', 'isFictional', true),
    'restricted', '{}'::jsonb, 'extraColumns', '{}'::jsonb, 'sourceHash', repeat('f', 64)))), tests.uid('u-admin'))) -> 0 -> 'r',
  '{"created":0,"updated":1,"unchanged":0}'::jsonb, 'a later import of that ID updates the same record');
-- 4) the account's own record holds another ID: refused, nothing written
select is(pg_temp.err(pg_temp.set_sql('70000000-0000-4000-8000-00000000d005', 'DEM-ND-0006'), 'u-admin'), 'PT409:accounts.errors.demIdOtherRecord',
  'an ID other than the one on the account''s own record is refused');
select is((select coalesce(dem_id, 'none') from public.members where user_id = '70000000-0000-4000-8000-00000000d005'), 'none', 'and the account keeps no ID');

select * from finish();
rollback;
