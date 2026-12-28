-- M2h.4: initiation creates the registry person and scrubs the application in the same transaction; withdrawal
-- scrubs too. Fictional data only; everything rolls back.
begin;
select plan(15);
select tests.set_now('2026-12-24 10:00:00+00');

-- A valid application (an adult of chapter 1), merged with the overrides.
create function pg_temp.input(p jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object(
    'chapterId', 'c0a00000-0000-4000-8000-000000000001', 'submittedBy', 'applicant',
    'firstNameEn', 'Ivan', 'lastNameEn', 'Testov', 'firstNameBg', 'Иван', 'lastNameBg', 'Тестов',
    'birthDate', '2006-05-05', 'email', 'ivan.testov@example.org', 'phone', '+359000000901',
    'privacyAccepted', true, 'parentConsent', false, 'beliefAnswer', 'Yes.',
    'sponsorNames', jsonb_build_array('Sponsor Exampleov'), 'sponsorLodge', 'Example Lodge No. 1',
    'parent1Status', 'mason', 'masonicRelatives', jsonb_build_array(jsonb_build_object('name', 'Uncle Exampleov', 'relationship', 'uncle'))) || p
$$;

-- The reference of a submission as the service role, or the SQLSTATE and the first field error.
create function pg_temp.submit(p jsonb, h text default repeat('a', 64)) returns text language plpgsql as $$
declare
  v_state text;
  v_msg text;
  v_detail text;
  v_ref text;
begin
  perform tests.as_persona('service');
  begin
    v_ref := public.service_application_submit(p, h) ->> 'reference';
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_detail = pg_exception_detail;
    perform tests.reset();
    return v_state || ' ' || case when v_state = 'PT422' and v_detail <> '' and v_detail <> '{}'
                                  then (select string_agg(value, ',' order by key) from jsonb_each_text(v_detail::jsonb)) else v_msg end;
  end;
  perform tests.reset();
  return v_ref;
end $$;

-- The refusal of a call as the persona: the PT403 hint, the message of another error, or 'ok'.
create function pg_temp.why(p text, q text) returns text language plpgsql as $$
declare
  v_state text;
  v_msg text;
  v_hint text;
begin
  perform tests.as_persona(p);
  begin
    execute q;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_hint = pg_exception_hint;
    perform tests.reset();
    return v_state || ' ' || case when v_state = 'PT403' then v_hint else v_msg end;
  end;
  perform tests.reset();
  return 'ok';
end $$;

create function pg_temp.app_id(p_ref text) returns uuid language sql as $$
  select id from public.membership_applications where reference = p_ref
$$;

-- Two custom national readers: an Executive Officer and a National Representative (person.restricted.read only).
create function pg_temp.mk_reader(k text, p_role text) returns void language plpgsql as $$
begin
  insert into auth.users (id, email) values (tests.uid(k), k || '@example.org');
  insert into public.members (user_id, username, first_name_en, first_name_bg, last_name_en, last_name_bg, display_name_en, display_name_bg,
                              member_type, status, chapter_id, is_fictional, language)
  values (tests.uid(k), k, 'Read', 'Чет', initcap(k), 'Тест', 'Read ' || k, 'Чет ' || k, 'advisor', 'active',
          'c0a00000-0000-4000-8000-000000000002', true, 'en');
  insert into public.role_assignments (user_id, role, scope_level, chapter_ids, source, reason)
  values (tests.uid(k), p_role, 'national', null, 'manual', 'test reader');
end $$;

alter table public.members disable trigger require_audit;
alter table public.role_assignments disable trigger require_audit;
alter table public.chapter_minutes disable trigger require_audit;

create temp table app as select pg_temp.app_id(pg_temp.submit(pg_temp.input())) as id;
insert into public.chapter_minutes (id, chapter_id, number, year, meeting_date, drafted_by, status, approved_by, approved_at) values
  (tests.uid('im-ok'), 'c0a00000-0000-4000-8000-000000000001', 92, 2026, '2026-12-15', tests.uid('u-officer'), 'approved', tests.uid('u-s01'), now());
update public.membership_applications set status = 'ready_for_ballot' where id = (select id from app);
update public.membership_applications set status = 'elected', ballot_result = 'elected', ballot_minutes_id = tests.uid('im-ok')
 where id = (select id from app);
create function pg_temp.init(p text, d text) returns text language sql as $$
  select pg_temp.why(p, format('select public.application_initiate(%L::uuid, %L::date)', (select id from app), d))
$$;

select is(pg_temp.init('u-advisor', '2026-12-10'), 'PT422 applyDb.errors.initiateDate', 'not before the ballot');
select is(pg_temp.init('u-advisor', '2026-12-30'), 'PT422 applyDb.errors.initiateDate', 'not in the future');
select is(pg_temp.init('u-s01', '2026-12-20'), 'PT403 missing_permission', 'the Master Councilor cannot initiate');

-- a person with the same e-mail and birth date exists already
insert into public.person_records (id, import_key, first_name_en, last_name_en, member_type, chapter_id, source, birth_date, email, is_fictional)
values (tests.uid('dup'), 'apply-dup', 'Ivan', 'Testov', 'active', 'c0a00000-0000-4000-8000-000000000001', 'manual', '2006-05-05', 'ivan.testov@example.org', true);
select is(pg_temp.init('u-advisor', '2026-12-20'), 'PT409 applyDb.errors.duplicatePerson', 'a duplicate person is refused');
delete from public.person_records where id = tests.uid('dup');

select is(pg_temp.init('u-advisor', '2026-12-20'), 'ok', 'the Chairman initiates the elected candidate');
create temp table p as select * from public.person_records where import_key = 'application-' || (select id from app);
select is((select source || '/' || member_type || '/' || coalesce(dem_id, 'none') from p), 'application/active/none',
  'the person has source application, member type active and no DeM ID');
select is((select first_name_en || ' ' || last_name_en || ' ' || birth_date || ' ' || email from p), 'Ivan Testov 2006-05-05 ivan.testov@example.org',
  'with the names, the birth date and the contacts');
select is((select belief_answer || '/' || array_to_string(sponsor_names, ',') || '/' || parent1_status || '/' || is_mason from public.person_restricted
            where person_id = (select id from p)), 'Yes./Sponsor Exampleov/mason/true', 'person_restricted holds the copied values');
select is((select status || '/' || initiated_on || '/' || person_id from public.membership_applications where id = (select id from app)),
  'initiated/2026-12-20/' || (select id from p), 'the application is initiated and points at the person');
select ok((select first_name_en is null and last_name_en is null and email is null and phone is null and birth_date is null
            from public.membership_applications where id = (select id from app)), 'no name or contact is left on the application');
select is((select count(*)::int from public.application_restricted where application_id = (select id from app)), 0, 'the restricted row is gone');
select is((select purge_after from public.membership_applications where id = (select id from app)), '2027-12-20'::date, 'the shell is purged 12 months later');
select ok(tests.notified(tests.uid('u-admin'), 'applyDb.notifications.initiated'), 'the system administrators are told a person waits');

-- withdrawal scrubs too
create temp table w as select pg_temp.app_id(pg_temp.submit(pg_temp.input('{"email":"withdraw@example.org"}'), repeat('e', 64))) as id;
select is(pg_temp.why('u-advisor', format('select public.application_withdraw(%L::uuid)', (select id from w))), 'ok', 'the Chairman withdraws an application');
select is((select status || coalesce(first_name_en, '-') from public.membership_applications where id = (select id from w)),
  'withdrawn-', 'a withdrawn application is scrubbed');

select * from finish();
rollback;
