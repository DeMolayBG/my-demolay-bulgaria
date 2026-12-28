-- Chapter governance, owner follow-up of 2026-12-28 (20260101940090): the Chapter Chairman, the Master Councilor, the
-- Scribe, the Senior Councilor and the Junior Councilor record every chapter office from approved minutes, from their
-- role or their open office term, the decision kind following the office (elected for the MC, SC and JC, appointed
-- otherwise), and end any appointed chapter office; an elected one only a sysadmin or the EO ends early (20260101940110). Fictional subjects only; everything rolls back.
begin;
select plan(22);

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
alter table public.role_assignments disable trigger require_audit;

select pg_temp.mk('r-act1', 'active', '2010-03-03');
select pg_temp.mk('r-act2', 'active', '2009-04-04');
select pg_temp.mk('r-adult', 'advisor', '1980-06-06');
select pg_temp.mk('r-act3', 'active', '2008-05-05');
select pg_temp.mk('r-act4', 'active', '2008-07-07');
select pg_temp.mk('r-jc', 'active', '2009-08-08');
insert into public.role_assignments (user_id, role, scope_level, chapter_ids, source)
values (tests.uid('r-jc'), 'ch_jc', 'chapter', array['c0a00000-0000-4000-8000-000000000001'::uuid], 'manual');
-- the Executive Officer (exec_director), without the sysadmin role (owner decision 2026-12-28, 20260101940110)
select pg_temp.mk('r-eo', 'advisor', '1975-02-02');
insert into public.role_assignments (user_id, role, scope_level, chapter_ids, source, reason)
values (tests.uid('r-eo'), 'exec_director', 'national', null, 'manual', 'test reader');

insert into public.chapter_minutes (id, chapter_id, number, year, meeting_date, drafted_by, status, approved_by, approved_at) values
  (tests.uid('rm-ok'), 'c0a00000-0000-4000-8000-000000000001', 77, 2026, '2026-11-25', tests.uid('u-officer'), 'approved', tests.uid('u-s01'), now());
insert into public.minutes_office_decisions (minutes_id, office_code, person_id, user_id, kind) values
  (tests.uid('rm-ok'), 'sc', null, tests.uid('r-act1'), 'elected'),
  (tests.uid('rm-ok'), 'jc', null, tests.uid('r-act2'), 'appointed'),
  (tests.uid('rm-ok'), 'orator', null, tests.uid('r-act2'), 'appointed'),
  (tests.uid('rm-ok'), 'scribe', null, tests.uid('r-adult'), 'appointed'),
  (tests.uid('rm-ok'), 'chaplain', null, tests.uid('r-act3'), 'appointed'),
  (tests.uid('rm-ok'), 'marshal', null, tests.uid('r-act4'), 'appointed');

select is((select recorded_by from app.offices where code = 'orator'), array['mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin'],
  'the five chapter recorders and the sysadmin record an appointed office');
select is(pg_temp.why('u-advisor', pg_temp.rec('sc', tests.uid('r-act1'), tests.uid('rm-ok'))), 'ok',
  'the Chairman records an elected Senior Councilor from approved minutes');
select is(pg_temp.why('u-s01', pg_temp.rec('jc', tests.uid('r-act2'), tests.uid('rm-ok'))), 'minutes_required',
  'an elected office needs an election in the minutes, not an appointment');
select is(pg_temp.why('r-act1', pg_temp.rec('orator', tests.uid('r-act2'), tests.uid('rm-ok'))), 'ok',
  'the Senior Councilor records from the open term, without the role');
select is(pg_temp.why('u-officer', pg_temp.rec('chaplain', tests.uid('r-act3'), tests.uid('rm-ok'))), 'ok',
  'the Scribe appoints the Chaplain from approved minutes');
select is(pg_temp.why('r-jc', pg_temp.rec('marshal', tests.uid('r-act4'), tests.uid('rm-ok'))), 'ok',
  'the Junior Councilor records from the role');
select is(pg_temp.why('r-act2', pg_temp.rec('marshal', tests.uid('r-act4'), tests.uid('rm-ok'))), 'missing_permission',
  'the Orator records nothing');
select is((tests.rows_as('r-act1', 'select public.chapter_officers(''c0a00000-0000-4000-8000-000000000001''::uuid) as r') -> 0 -> 'r' ->> 'canSeeHistory'),
  'true', 'the Senior Councilor reads the basis and the history from the term (20260101940100)');
select is(pg_temp.why('r-act1', 'select public.office_absence_flags(''c0a00000-0000-4000-8000-000000000001''::uuid)'), 'ok',
  'and the absence flags');
select is((tests.rows_as('r-act2', 'select public.chapter_officers(''c0a00000-0000-4000-8000-000000000001''::uuid) as r') -> 0 -> 'r' ->> 'canSeeHistory'),
  'false', 'the Orator does not');
select is(pg_temp.why('r-act2', 'select public.office_absence_flags(''c0a00000-0000-4000-8000-000000000001''::uuid)'), 'permission_denied',
  'nor the absence flags');
select is(pg_temp.why('u-s01', pg_temp.rec('scribe', tests.uid('r-adult'), tests.uid('rm-ok'))), 'ok',
  'the MC records the Scribe from approved minutes');
select is((select source from public.role_assignments where user_id = tests.uid('r-adult') and role = 'ch_sec' and ended_at is null),
  'office', 'the Scribe term projects ch_sec');

select is(pg_temp.why('r-jc', format('select public.end_office(%L::uuid, ''resigned'')',
  (select id from public.office_terms where office_code = 'orator' and user_id = tests.uid('r-act2') and closed_on is null))), 'ok',
  'the Junior Councilor ends the Orator');
select is(pg_temp.why('r-act1', format('select public.end_office(%L::uuid, ''resigned'')',
  (select id from public.office_terms where office_code = 'chaplain' and user_id = tests.uid('r-act3') and closed_on is null))), 'ok',
  'the Senior Councilor ends the Chaplain from the open term');
select is(pg_temp.why('u-officer', format('select public.end_office(%L::uuid, ''resigned'')',
  (select id from public.office_terms where office_code = 'marshal' and user_id = tests.uid('r-act4') and closed_on is null))), 'ok',
  'the Scribe ends the Marshal');
select is(pg_temp.why('u-s01', format('select public.end_office(%L::uuid, ''resigned'')',
  (select id from public.office_terms where office_code = 'scribe' and user_id = tests.uid('r-adult') and closed_on is null))), 'ok',
  'the MC ends the Scribe');
-- owner decision 2026-12-28 (20260101940110): an elected office is ended early only by a sysadmin or the EO
select is(pg_temp.why('u-advisor', format('select public.end_office(%L::uuid, ''resigned'')',
  (select id from public.office_terms where office_code = 'sc' and user_id = tests.uid('r-act1') and closed_on is null))), 'office_not_recordable',
  'the Chairman no longer ends an elected office');
select is(pg_temp.why('r-jc', format('select public.end_office(%L::uuid, ''resigned'')',
  (select id from public.office_terms where office_code = 'sc' and user_id = tests.uid('r-act1') and closed_on is null))), 'office_not_recordable',
  'nor does the Junior Councilor');
select is(pg_temp.why('r-eo', format('select public.end_office(%L::uuid, ''resigned'')',
  (select id from public.office_terms where office_code = 'sc' and user_id = tests.uid('r-act1') and closed_on is null))), 'ok',
  'the Executive Officer ends the elected Senior Councilor');
select is((select count(*)::int from public.role_assignments where user_id = tests.uid('r-adult') and role = 'ch_sec' and ended_at is null), 0,
  'ending the Scribe ends ch_sec');
select is(pg_temp.why('r-act1', pg_temp.rec('orator', tests.uid('r-act2'), tests.uid('rm-ok'))), 'missing_permission',
  'the right ends with the term');

select * from finish();
rollback;
