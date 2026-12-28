-- M2h.4: the ballot link: approved minutes of the same chapter whose ballot holds the candidate; the result is read
-- from the minutes, never typed. Fictional data only; everything rolls back.
begin;
select plan(10);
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
update public.membership_applications set status = 'ready_for_ballot', first_reading_on = '2026-12-01', second_reading_on = '2026-12-08',
  interview_on = '2026-12-10' where id = (select id from app);
insert into public.chapter_minutes (id, chapter_id, number, year, meeting_date, drafted_by, status, approved_by, approved_at) values
  (tests.uid('am-ok'), 'c0a00000-0000-4000-8000-000000000001', 88, 2026, '2026-12-15', tests.uid('u-officer'), 'approved', tests.uid('u-s01'), now()),
  (tests.uid('am-draft'), 'c0a00000-0000-4000-8000-000000000001', 89, 2026, '2026-12-16', tests.uid('u-officer'), 'draft', null, null),
  (tests.uid('am-ch2'), 'c0a00000-0000-4000-8000-000000000002', 88, 2026, '2026-12-15', tests.uid('u-p03'), 'approved', tests.uid('u-p01'), now()),
  (tests.uid('am-none'), 'c0a00000-0000-4000-8000-000000000001', 90, 2026, '2026-12-17', tests.uid('u-officer'), 'approved', tests.uid('u-s01'), now()),
  (tests.uid('am-defer'), 'c0a00000-0000-4000-8000-000000000001', 91, 2026, '2026-12-18', tests.uid('u-officer'), 'approved', tests.uid('u-s01'), now());
insert into public.minutes_ballot (minutes_id, candidate_name, reading, result) values
  (tests.uid('am-ok'), '  ИВАН   тестов ', 'vote', 'elected'),
  (tests.uid('am-draft'), 'Ivan Testov', 'vote', 'elected'),
  (tests.uid('am-ch2'), 'Ivan Testov', 'vote', 'elected'),
  (tests.uid('am-none'), 'Someone Else', 'vote', 'rejected'),
  (tests.uid('am-defer'), 'Testov Ivan', 'vote', 'deferred');
create function pg_temp.ballot(p text, m text) returns text language sql as $$
  select pg_temp.why(p, format('select public.application_record_ballot(%L::uuid, %L::uuid)', (select id from app), tests.uid(m)))
$$;

select is(pg_temp.ballot('u-advisor', 'am-draft'), 'PT409 applyDb.errors.minutesNotApproved', 'draft minutes are refused');
select is(pg_temp.ballot('u-advisor', 'am-ch2'), 'PT409 applyDb.errors.minutesNotApproved', 'minutes of another chapter are refused');
select is(pg_temp.ballot('u-advisor', 'am-none'), 'PT409 applyDb.errors.notInMinutes', 'minutes without the candidate are refused');
select is(pg_temp.ballot('u-s01', 'am-ok'), 'PT403 missing_permission', 'the Master Councilor cannot record the ballot');
select is(pg_temp.ballot('u-advisor', 'am-defer'), 'ok', 'the Chairman links the minutes (the name in another order)');
select is((select status || '/' || ballot_result from public.membership_applications where id = (select id from app)), 'deferred/deferred',
  'the result is read from the minutes: deferred');
select is(pg_temp.ballot('u-advisor', 'am-ok'), 'ok', 'a deferred candidate gets a second ballot (Cyrillic spelling, odd case and spaces)');
select is((select status || '/' || ballot_minutes_id::text from public.membership_applications where id = (select id from app)),
  'elected/' || tests.uid('am-ok')::text, 'elected, with the minutes kept');
select is((select l.metadata - 'applicationId' from public.audit_log l where l.action = 'application.ballot_recorded' order by l.seq desc limit 1),
  jsonb_build_object('minutesId', tests.uid('am-ok'), 'result', 'elected'), 'the audit row holds the minutes id and the result code, no name');
select is(pg_temp.ballot('u-advisor', 'am-ok'), 'PT409 applyDb.errors.wrongStatus', 'an elected candidate is not balloted again');

select * from finish();
rollback;
