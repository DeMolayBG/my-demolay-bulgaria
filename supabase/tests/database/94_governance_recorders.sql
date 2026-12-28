-- Chapter governance, owner follow-up of 2026-12-28 (20260101940090): the Chapter Chairman and the Master Councilor
-- record every chapter office from approved minutes, the decision kind following the office (elected for the MC, SC
-- and JC, appointed otherwise), and end any chapter office. Fictional subjects only; everything rolls back.
begin;
select plan(9);

select tests.set_now('2026-12-24 10:00:00+00');

create function pg_temp.mk(k text, p_type text, birth date) returns uuid
language plpgsql as $$
begin
  insert into auth.users (id, email) values (tests.uid(k), k || '@example.org');
  insert into public.members (user_id, username, first_name_en, first_name_bg, last_name_en, last_name_bg, display_name_en, display_name_bg,
                              member_type, status, chapter_id, is_fictional, language)
  values (tests.uid(k), k, 'Rec', 'Рек', initcap(k), 'Тест', 'Rec ' || k, 'Рек ' || k, p_type, 'active',
          'c0a00000-0000-4000-8000-000000000001', true, 'en');
  insert into public.member_private (user_id, email, phone, birth_date)
  values (tests.uid(k), k || '@example.org', '+3590000008' || lpad((abs(hashtext(k)) % 100)::text, 2, '0'), birth);
  return tests.uid(k);
end $$;

create function pg_temp.why(p text, q text) returns text language plpgsql as $$
declare
  v_state text;
  v_hint text;
begin
  perform tests.as_persona(p);
  begin
    execute q;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
    perform tests.reset();
    return case when v_state = 'PT403' then v_hint else v_state end;
  end;
  perform tests.reset();
  return 'ok';
end $$;

create function pg_temp.rec(o text, usr uuid, minutes uuid) returns text language sql as $$
  select format('select public.record_office(%L::uuid, %L, null::uuid, %L::uuid, %L, ''minutes'', %L::uuid, null)',
    'c0a00000-0000-4000-8000-000000000001', o, usr, '2026-12-01', minutes)
$$;

alter table public.members disable trigger require_audit;
alter table public.member_private disable trigger require_audit;
alter table public.chapter_minutes disable trigger require_audit;
alter table public.minutes_office_decisions disable trigger require_audit;

select pg_temp.mk('r-act1', 'active', '2010-03-03');
select pg_temp.mk('r-act2', 'active', '2009-04-04');
select pg_temp.mk('r-adult', 'advisor', '1980-06-06');

insert into public.chapter_minutes (id, chapter_id, number, year, meeting_date, drafted_by, status, approved_by, approved_at) values
  (tests.uid('rm-ok'), 'c0a00000-0000-4000-8000-000000000001', 77, 2026, '2026-11-25', tests.uid('u-officer'), 'approved', tests.uid('u-s01'), now());
insert into public.minutes_office_decisions (minutes_id, office_code, person_id, user_id, kind) values
  (tests.uid('rm-ok'), 'sc', null, tests.uid('r-act1'), 'elected'),
  (tests.uid('rm-ok'), 'jc', null, tests.uid('r-act2'), 'appointed'),
  (tests.uid('rm-ok'), 'orator', null, tests.uid('r-act2'), 'appointed'),
  (tests.uid('rm-ok'), 'scribe', null, tests.uid('r-adult'), 'appointed');

select is(pg_temp.why('u-officer', pg_temp.rec('orator', tests.uid('r-act2'), tests.uid('rm-ok'))), 'office_not_recordable',
  'the Scribe still records elected offices only');
select is(pg_temp.why('u-advisor', pg_temp.rec('sc', tests.uid('r-act1'), tests.uid('rm-ok'))), 'ok',
  'the Chairman records an elected Senior Councilor from approved minutes');
select is(pg_temp.why('u-s01', pg_temp.rec('jc', tests.uid('r-act2'), tests.uid('rm-ok'))), 'minutes_required',
  'an elected office needs an election in the minutes, not an appointment');
select is(pg_temp.why('u-advisor', pg_temp.rec('orator', tests.uid('r-act2'), tests.uid('rm-ok'))), 'ok',
  'the Chairman appoints the Orator from approved minutes');
select is(pg_temp.why('u-s01', pg_temp.rec('scribe', tests.uid('r-adult'), tests.uid('rm-ok'))), 'ok',
  'the MC records the Scribe from approved minutes');
select is((select source from public.role_assignments where user_id = tests.uid('r-adult') and role = 'ch_sec' and ended_at is null),
  'office', 'the Scribe term projects ch_sec');

select is(pg_temp.why('u-s01', format('select public.end_office(%L::uuid, ''resigned'')',
  (select id from public.office_terms where office_code = 'scribe' and user_id = tests.uid('r-adult') and closed_on is null))), 'ok',
  'the MC ends the Scribe');
select is(pg_temp.why('u-advisor', format('select public.end_office(%L::uuid, ''resigned'')',
  (select id from public.office_terms where office_code = 'sc' and user_id = tests.uid('r-act1') and closed_on is null))), 'ok',
  'the Chairman ends an elected office without minutes');
select is((select count(*)::int from public.role_assignments where user_id = tests.uid('r-adult') and role = 'ch_sec' and ended_at is null), 0,
  'ending the Scribe ends ch_sec');

select * from finish();
rollback;
