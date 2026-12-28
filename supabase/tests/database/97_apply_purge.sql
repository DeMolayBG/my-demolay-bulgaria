-- M2h.4: the purge deletes only past-due shells and applications untouched for 12 months; idempotent. Fictional data;
-- everything rolls back.
begin;
select plan(7);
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

create temp table a1 as select pg_temp.app_id(pg_temp.submit(pg_temp.input('{"email":"p1@example.org"}'), repeat('1', 64))) as id;
create temp table a2 as select pg_temp.app_id(pg_temp.submit(pg_temp.input('{"email":"p2@example.org"}'), repeat('2', 64))) as id;
create temp table a3 as select pg_temp.app_id(pg_temp.submit(pg_temp.input('{"email":"p3@example.org"}'), repeat('3', 64))) as id;
create temp table a4 as select pg_temp.app_id(pg_temp.submit(pg_temp.input('{"email":"p4@example.org"}'), repeat('4', 64))) as id;
alter table public.membership_applications disable trigger membership_applications_touch;
-- a1: a withdrawn shell past its date; a2: a withdrawn shell not yet due; a3: submitted, untouched for 13 months; a4: fresh
update public.membership_applications set status = 'withdrawn', purge_after = '2026-12-01' where id = (select id from a1);
update public.membership_applications set status = 'withdrawn', purge_after = '2027-06-01' where id = (select id from a2);
update public.membership_applications set updated_at = '2025-11-01' where id = (select id from a3);

select is(internal.applications_purge(), 2, 'the purge deletes two rows');
select ok(not exists (select 1 from public.membership_applications where id in ((select id from a1), (select id from a3))),
  'the past-due shell and the stale application');
select is((select count(*)::int from public.membership_applications where id in ((select id from a2), (select id from a4))), 2,
  'and keeps the others');
select is((select count(*)::int from public.application_restricted where application_id = (select id from a3)), 0, 'the restricted row goes with them');
select is(internal.applications_purge(), 0, 'a second run deletes nothing');
select is((tests.rows_as('service', 'select public.service_purge_communication() as r') -> 0 -> 'r' ->> 'applications')::int, 0,
  'the dm-purge job reaches the applications purge');
select ok(tests.throws_code('u-admin', 'select public.service_purge_communication()', '42501'), 'only the service role runs it');

select * from finish();
rollback;
