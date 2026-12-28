-- M2h.4: the public submission (service_application_submit): the mandatory fields, the age and parent rules, the
-- limits, the idempotent resubmit, the notification and the audit row. Fictional data only; everything rolls back.
begin;
select plan(20);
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

create temp table first_ref as select pg_temp.submit(pg_temp.input()) as ref;
select ok((select ref from first_ref) ~ '^[A-HJ-NP-Z2-9]{8}$', 'a valid adult application returns a reference');
select is((select count(*)::int from public.membership_applications a join public.application_restricted r on r.application_id = a.id
            where a.reference = (select ref from first_ref)), 1, 'both rows are stored');
select is((select status from public.membership_applications where reference = (select ref from first_ref)), 'submitted', 'status submitted');
select ok(tests.notified(tests.uid('u-advisor'), 'applyDb.notifications.applicationReceived'), 'the Chairman is told');
select is_empty($$ select n.id from public.notifications n where n.title ->> 'key' like 'applyDb.%' and n.title -> 'params' <> '{}'::jsonb $$,
  'the notification carries no parameter (no name)');
select is((select l.metadata from public.audit_log l where l.action = 'application.submitted' order by l.seq desc limit 1),
  jsonb_build_object('applicationId', pg_temp.app_id((select ref from first_ref)), 'chapterId', 'c0a00000-0000-4000-8000-000000000001'),
  'the audit row holds the ids only, with the system actor');

-- a resubmit of the same e-mail and birth date: the same reference, nothing new
create temp table counts as select (select count(*) from public.membership_applications) as apps, (select count(*) from public.notifications) as notes;
select is(pg_temp.submit(pg_temp.input('{"firstNameEn":"Ivo"}'), repeat('b', 64)), (select ref from first_ref), 'a resubmit returns the same reference');
select ok((select apps from counts) = (select count(*) from public.membership_applications)
          and (select notes from counts) = (select count(*) from public.notifications), 'and adds no row or notification');

select is(pg_temp.submit(pg_temp.input('{"beliefAnswer":"  "}')), 'PT422 applyDb.errors.beliefRequired', 'the belief answer is mandatory');
select is(pg_temp.submit(pg_temp.input('{"sponsorNames":[]}')), 'PT422 applyDb.errors.sponsorRequired', 'an empty sponsor list is refused');
select is(pg_temp.submit(pg_temp.input('{"sponsorNames":["A","B","C","D"]}')), 'PT422 applyDb.errors.sponsorRequired', 'four sponsors are refused');
select is(pg_temp.submit(pg_temp.input(jsonb_build_object('chapterId', (select id from public.chapters where kind = 'at_large' limit 1)))),
  'PT422 applyDb.errors.chapterInvalid', 'a national placeholder is not a chapter');
select is(pg_temp.submit(pg_temp.input('{"birthDate":"2015-01-01","email":"young@example.org"}')), 'PT422 applyDb.errors.age', 'an age of 11 is refused');
select is(pg_temp.submit(pg_temp.input('{"birthDate":"2027-01-01"}')), 'PT422 applyDb.errors.age', 'a future birth date is refused');
select is(pg_temp.submit(pg_temp.input('{"birthDate":"2011-06-01","email":"minor@example.org","parents":[{"name":"Parent Testova","email":"parent@example.org","phone":"+359000000902"}]}')),
  'PT422 applyDb.errors.consentRequired', 'a minor without parent consent is refused');
select is(pg_temp.submit(pg_temp.input('{"birthDate":"2011-06-01","email":"minor@example.org","parentConsent":true}')),
  'PT422 applyDb.errors.parentRequired', 'a minor without a parent is refused');
select ok(pg_temp.submit(pg_temp.input('{"birthDate":"2011-06-01","email":"minor@example.org","parentConsent":true,"submittedBy":"parent","parents":[{"name":"Parent Testova","relation":"mother","email":"parent@example.org","phone":"+359000000902"}]}'))
  ~ '^[A-HJ-NP-Z2-9]{8}$', 'a minor with a parent and the consent is accepted');

-- five an hour per client hash, the sixth refused
select is((select string_agg(pg_temp.submit(pg_temp.input(jsonb_build_object('email', 'rate' || g || '@example.org')), repeat('c', 64)), ',')
             from generate_series(1, 6) g) ~ 'PT409 applyDb.errors.rateLimited$', true, 'the sixth submission from one client in an hour is refused');

-- at most 200 open applications per chapter
alter table public.membership_applications disable trigger membership_applications_touch;
insert into public.membership_applications (reference, chapter_id, submitted_by, privacy_accepted_at)
select substr(translate(encode(sha256(g::text::bytea), 'hex'), '01abcdef', 'ZYXWVUTS'), 1, 8) , 'c0a00000-0000-4000-8000-000000000002', 'applicant', now()
  from generate_series(1, 200) g;
select is(pg_temp.submit(pg_temp.input('{"chapterId":"c0a00000-0000-4000-8000-000000000002","email":"full@example.org"}'), repeat('d', 64)),
  'PT409 applyDb.errors.chapterFull', 'the 201st open application of a chapter is refused');
select ok(internal.audit_verify() is null, 'the audit chain verifies');

select * from finish();
rollback;
