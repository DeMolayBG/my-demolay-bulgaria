-- M2h.4: the restricted part: the Chairman sees the sponsors and that the belief answer was given, never its text;
-- the full part only for person.restricted.read; every read audited without a value. Fictional data; rolls back.
begin;
select plan(13);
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
create temp table app as select pg_temp.app_id(pg_temp.submit(pg_temp.input('{"beliefAnswer":"A distinctive belief text"}'))) as id;
create temp table mark as select coalesce(max(seq), 0) as seq from public.audit_log;

create temp table got as select tests.rows_as('u-advisor', format('select public.application_get(%L::uuid) as r', (select id from app))) -> 0 -> 'r' as r;
select is((select r -> 'restricted' -> 'sponsorNames' from got), '["Sponsor Exampleov"]'::jsonb, 'the Chairman sees the sponsors');
select is((select (r -> 'restricted' ->> 'beliefGiven')::boolean from got), true, 'and that the belief answer was given');
select ok((select r::text not like '%distinctive belief%' and r::text not like '%Uncle Exampleov%' from got), 'the detail itself carries neither the belief text nor the relatives (the full part is its own audited read)');
select is((select count(*)::int from public.audit_log l where l.seq > (select seq from mark) and l.action = 'application.restricted_viewed'), 1,
  'the Chairman''s read writes one restricted_viewed row');
select ok((select bool_and(l.metadata::text not like '%belief%' and l.metadata::text not like '%Sponsor%') from public.audit_log l
            where l.seq > (select seq from mark)), 'with no value in it');

-- owner decision 2026-12-28 (20260101980700): the Chapter Chairman reads the full application
select is((select (r ->> 'canReadRestricted')::boolean from got), true, 'the Chairman is offered the full part');
select is((tests.rows_as('u-advisor', format('select public.application_restricted_get(%L::uuid) as r', (select id from app))) -> 0 -> 'r' ->> 'beliefAnswer'),
  'A distinctive belief text', 'the Chairman reads the belief text');
select ok((tests.rows_as('u-advisor', format('select public.application_restricted_get(%L::uuid) as r', (select id from app))) -> 0 -> 'r' -> 'masonicRelatives')::text like '%Uncle Exampleov%',
  'and the names of the Masonic relatives');
select is(pg_temp.why('u-officer', format('select public.application_restricted_get(%L::uuid)', (select id from app))), 'PT403 missing_permission',
  'the Scribe cannot read the full part');
select is((tests.rows_as('a-eo', format('select public.application_restricted_get(%L::uuid) as r', (select id from app))) -> 0 -> 'r' ->> 'beliefAnswer'),
  'A distinctive belief text', 'the Executive Officer reads it');
select is(pg_temp.why('a-nr', format('select public.application_restricted_get(%L::uuid)', (select id from app))), 'ok', 'so does the National Representative');
select is(pg_temp.why('u-admin', format('select public.application_restricted_get(%L::uuid)', (select id from app))), 'ok', 'and the system administrator');
select is((select count(*)::int from public.audit_log l where l.seq > (select seq from mark) and l.action = 'application.restricted_viewed'
             and (l.metadata ->> 'full')::boolean), 5, 'every full read is audited');

select * from finish();
rollback;
