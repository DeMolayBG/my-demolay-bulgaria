-- M2h.4: who reads and who acts, the state machine of the review steps and the corrections. Fictional data only;
-- everything rolls back.
begin;
select plan(22);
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

select pg_temp.mk_reader('a-eo', 'exec_director');
select pg_temp.mk_reader('a-nr', 'nat_rep');
create temp table app as select pg_temp.app_id(pg_temp.submit(pg_temp.input())) as id;
create function pg_temp.call(f text, extra text default '') returns text language sql as $$
  select format('select public.%s(%L::uuid%s)', f, (select id from app), extra)
$$;

select is(jsonb_array_length(tests.rows_as('u-advisor', 'select public.applications_list() as r') -> 0 -> 'r'), 1, 'the Chairman lists the chapter''s application');
select is(pg_temp.why('u-advisor', pg_temp.call('application_get')), 'ok', 'and reads it');
select is(pg_temp.why('x-ch2-chairman', pg_temp.call('application_get')), 'PT403 scope_not_covered', 'another chapter''s Chairman: PT403');
select is(jsonb_array_length(tests.rows_as('x-ch2-chairman', 'select public.applications_list() as r') -> 0 -> 'r'), 0, 'and lists none of them');
select is(pg_temp.why('u-s01', 'select public.applications_list()'), 'PT403 missing_permission', 'the Master Councilor: PT403');
select is(pg_temp.why('u-member', pg_temp.call('application_get')), 'PT403 missing_permission', 'a member: PT403');
select is(pg_temp.why('u-parent', 'select public.applications_list()'), 'PT403 missing_permission', 'a parent: PT403');
select is(pg_temp.why('u-national-officer', pg_temp.call('application_get')), 'PT403 missing_permission', 'the National Coordinator: PT403');
select is(pg_temp.why('a-eo', pg_temp.call('application_get')), 'ok', 'the Executive Officer reads');
select is(pg_temp.why('a-nr', 'select public.applications_list()'), 'ok', 'the National Representative lists');
select is(pg_temp.why('a-eo', pg_temp.call('application_start_review')), 'PT403 missing_permission', 'but the Executive Officer acts on nothing');
select is(pg_temp.why('a-nr', pg_temp.call('application_withdraw')), 'PT403 missing_permission', 'nor does the National Representative');

-- the state machine
select is(pg_temp.why('u-advisor', pg_temp.call('application_record_step', ', ''first_reading'', ''2026-12-24''')), 'PT409 applyDb.errors.wrongStatus', 'no step before the review starts');
select is(pg_temp.why('u-advisor', pg_temp.call('application_start_review')), 'ok', 'the Chairman starts the review');
select is(pg_temp.why('u-advisor', pg_temp.call('application_record_step', ', ''second_reading'', ''2026-12-24''')), 'PT422 applyDb.errors.stepOrder', 'the second reading needs the first');
select is(pg_temp.why('u-advisor', pg_temp.call('application_record_step', ', ''first_reading'', ''2027-03-01''')), 'PT422 applyDb.errors.stepFuture', 'no date more than 60 days ahead');
select is(pg_temp.why('u-advisor', pg_temp.call('application_mark_ready')), 'PT409 applyDb.errors.stepsMissing', 'ready needs both readings and the interview');
select is(pg_temp.why('u-advisor', pg_temp.call('application_record_step', ', ''first_reading'', ''2026-12-24''')), 'ok', 'the first reading');
select is(pg_temp.why('u-advisor', pg_temp.call('application_update', ', ''{"birthDate":"2007-01-01"}''::jsonb')), 'PT422 applyDb.errors.notEditable', 'the birth date cannot be corrected');
select is(pg_temp.why('u-advisor', pg_temp.call('application_update', ', ''{"firstNameBg":"Иво"}''::jsonb')), 'ok', 'a name can');
select is((select l.metadata -> 'fields' from public.audit_log l where l.action = 'application.updated' order by l.seq desc limit 1), '["firstNameBg"]'::jsonb,
  'the correction is audited with the field names only');
select ok(internal.audit_verify() is null, 'the audit chain verifies');

select * from finish();
rollback;
