-- Chapter governance (M2e.1): the 317.9 flag (rule 8) over approved minutes, the Chairman's excuse that breaks a
-- run, and the daily office sweep (rule 9): aged out, removed, holding over kept, idempotent, service only.
-- Fictional subjects only; everything rolls back.
begin;
select plan(25);

select tests.set_now('2026-12-24 10:00:00+00');

create function pg_temp.mk(k text, p_type text, birth date, p_chapter uuid) returns uuid language plpgsql as $$
begin
  insert into auth.users (id, email) values (tests.uid(k), k || '@example.org');
  insert into public.members (user_id, username, first_name_en, first_name_bg, last_name_en, last_name_bg, display_name_en, display_name_bg,
                              member_type, status, chapter_id, is_fictional, language)
  values (tests.uid(k), k, 'Flag', 'Флаг', initcap(k), 'Тест', 'Flag ' || k, 'Флаг ' || k, p_type, 'active', p_chapter, true, 'en');
  insert into public.member_private (user_id, email, phone, birth_date)
  values (tests.uid(k), k || '@example.org', '+3590000007' || lpad((abs(hashtext(k)) % 100)::text, 2, '0'), birth);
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

create function pg_temp.call(p text, q text) returns jsonb language sql as $$
  select (tests.rows_as(p, 'select (' || q || ') as r') -> 0 -> 'r')
$$;

alter table public.members disable trigger require_audit;
alter table public.member_private disable trigger require_audit;
alter table public.role_assignments disable trigger require_audit;

-- ch-3 (no seeded officers) for the flag, ch-4 for the sweep
select pg_temp.mk('f-mc', 'active', '2009-02-02', 'c0a00000-0000-4000-8000-000000000003');
select pg_temp.mk('f-sc', 'active', '2009-03-03', 'c0a00000-0000-4000-8000-000000000003');
select pg_temp.mk('f-scribe', 'advisor', '1971-06-06', 'c0a00000-0000-4000-8000-000000000003');
select pg_temp.mk('f-chair', 'advisor', '1970-05-05', 'c0a00000-0000-4000-8000-000000000003');
select pg_temp.mk('s-old', 'active', '2005-01-01', 'c0a00000-0000-4000-8000-000000000004');
select pg_temp.mk('s-gone', 'active', '2008-01-01', 'c0a00000-0000-4000-8000-000000000004');
select pg_temp.mk('s-hold', 'active', '2009-01-01', 'c0a00000-0000-4000-8000-000000000004');
select pg_temp.mk('s-scribe', 'advisor', '1972-01-01', 'c0a00000-0000-4000-8000-000000000004');
select pg_temp.mk('s-chair', 'advisor', '1969-01-01', 'c0a00000-0000-4000-8000-000000000004');
insert into public.role_assignments (user_id, role, scope_level, chapter_ids, source, reason) values
  (tests.uid('f-chair'), 'ch_chairman', 'chapter', array['c0a00000-0000-4000-8000-000000000003'::uuid], 'manual', 'by hand'),
  (tests.uid('s-chair'), 'ch_chairman', 'chapter', array['c0a00000-0000-4000-8000-000000000004'::uuid], 'manual', 'by hand');

create function pg_temp.rec(p_chapter int, p_office text, p_user text, p_start date) returns jsonb language sql as $$
  select pg_temp.call('u-admin', format('public.record_office(%L::uuid, %L, null, %L::uuid, %L::date, ''admin'', null, ''Recorded for the test'')',
    ('c0a00000-0000-4000-8000-00000000000' || p_chapter)::uuid, p_office, tests.uid(p_user), p_start))
$$;

select pg_temp.rec(3, 'mc', 'f-mc', '2026-11-01');
select pg_temp.rec(3, 'sc', 'f-sc', '2026-11-01');
select pg_temp.rec(3, 'scribe', 'f-scribe', '2026-11-01');

-- One approved meeting of ch-3: the Scribe drafts and submits, the MC approves. The SC's mark is p_sc.
create function pg_temp.meet(p_day date, p_sc text) returns uuid language plpgsql as $$
declare
  v jsonb;
begin
  v := pg_temp.call('f-scribe', format('public.save_minutes(null, %L::uuid, %L::jsonb)', 'c0a00000-0000-4000-8000-000000000003',
    jsonb_build_object('meetingDate', p_day, 'place', 'Hall (demo)', 'openedDemolayAt', '18:00', 'closedAt', '19:00',
      'attendance', jsonb_build_array(
        jsonb_build_object('group', 'member', 'userId', tests.uid('f-mc'), 'status', 'present'),
        jsonb_build_object('group', 'member', 'userId', tests.uid('f-sc'), 'status', p_sc)))));
  perform pg_temp.call('f-scribe', format('public.submit_minutes(%L::uuid)', v ->> 'id'));
  perform pg_temp.call('f-mc', format('public.approve_minutes(%L::uuid)', v ->> 'id'));
  return (v ->> 'id')::uuid;
end $$;

create function pg_temp.flags() returns jsonb language sql as $$
  select pg_temp.call('f-chair', format('public.office_absence_flags(%L::uuid)', 'c0a00000-0000-4000-8000-000000000003'))
$$;
create function pg_temp.flag_notes() returns int language sql as $$
  select count(*)::int from public.notifications n
   where n.user_id = tests.uid('f-chair') and n.title ->> 'key' like 'governanceDb.notifications.officerAbsences%'
$$;

create temp table audit_mark as select coalesce(max(seq), 0) as seq from public.audit_log;

-- ---------------------------------------------------------------- 317.9
create temp table mt (k text primary key, v uuid);
insert into mt values ('m1', pg_temp.meet('2026-11-05', 'absent'));
insert into mt values ('m2', pg_temp.meet('2026-11-12', 'excused'));
select is(jsonb_array_length(pg_temp.flags()), 0, 'two meetings missed raise no flag');
insert into mt values ('m3', pg_temp.meet('2026-11-19', 'absent'));
select is(pg_temp.flags() -> 0 ->> 'officeCode', 'sc', 'the third missed meeting flags the Senior Councilor (an excused mark by the Scribe alone does not break the run)');
select is((pg_temp.flags() -> 0 ->> 'count')::int, 3, 'with a count of three');
select is(pg_temp.flag_notes(), 1, 'the Chairman is told once');
select is((select coalesce(n.body -> 'params', '{}'::jsonb) from public.notifications n
            where n.user_id = tests.uid('f-chair') and n.title ->> 'key' like 'governanceDb.notifications.officerAbsences%' limit 1)
           ?| array['name', 'displayName', 'firstName'], false, 'the notification carries no name');
select is((select count(*)::int from public.audit_log l where l.seq > (select seq from audit_mark) and l.action = 'office.vacancy_flagged'), 1,
  'the flag writes office.vacancy_flagged once');
select is((select closed_on from public.office_terms where office_code = 'sc' and user_id = tests.uid('f-sc')), null::date, 'a flag never ends the office');
insert into mt values ('m4', pg_temp.meet('2026-11-26', 'absent'));
select is((pg_temp.flags() -> 0 ->> 'count')::int, 4, 'a fourth missed meeting extends the run');
select is(pg_temp.flag_notes(), 1, 'without a second notification');

-- the Chairman approves the newest absence; the Scribe and a member cannot
create temp table att as select a.id from public.minutes_attendance a where a.minutes_id = (select v from mt where k = 'm4') and a.user_id = tests.uid('f-sc');
select is(pg_temp.why('f-scribe', format('select public.approve_excuse(%L::uuid, ''ill'')', (select id from att))), 'permission_denied', 'the Scribe cannot approve an excuse');
select is(pg_temp.why('u-member', format('select public.approve_excuse(%L::uuid, ''ill'')', (select id from att))), 'PT404', 'a member of another chapter sees nothing');
select is(pg_temp.call('f-chair', format('public.approve_excuse(%L::uuid, ''Ill, told the MC'')', (select id from att))) ->> 'status', 'approved', 'the Chairman approves the excuse');
select is(jsonb_array_length(pg_temp.flags()), 0, 'an approved excuse breaks the run');
insert into mt values ('m5', pg_temp.meet('2026-12-03', 'present'));
select is(jsonb_array_length(pg_temp.flags()), 0, 'a present row keeps the run broken');
select ok(tests.throws_code('u-member', format('select public.office_absence_flags(%L::uuid)', 'c0a00000-0000-4000-8000-000000000003'), 'PT403'),
  'a member cannot read the flags');

-- ---------------------------------------------------------------- the sweep
select pg_temp.rec(4, 'mc', 's-old', '2025-11-01');
select pg_temp.rec(4, 'sentinel', 's-gone', '2025-11-01');
select pg_temp.rec(4, 'orator', 's-hold', '2025-11-01');
select pg_temp.rec(4, 'scribe', 's-scribe', '2025-11-01');
update public.members set member_type = 'senior' where user_id = tests.uid('s-old');
update public.members set status = 'suspended' where user_id = tests.uid('s-gone');
update public.members set member_type = 'senior' where user_id = tests.uid('s-scribe');

select ok(tests.throws_code('u-admin', 'select public.office_sweep()', '42501'), 'a signed-in user cannot run the sweep');
create temp table sw as select pg_temp.call('service', 'public.office_sweep()') as r;
select is((select (r ->> 'closed')::int from sw), 2, 'the sweep closes two terms');
select is((select close_reason from public.office_terms where office_code = 'mc' and user_id = tests.uid('s-old')), 'aged_out', 'a senior Master Councilor ages out');
select is((select count(*)::int from public.role_assignments where user_id = tests.uid('s-old') and role = 'ch_mc' and ended_at is null), 0, 'and loses the role');
select is((select close_reason from public.office_terms where office_code = 'sentinel' and user_id = tests.uid('s-gone')), 'removed', 'a suspended holder is removed');
select is((select closed_on from public.office_terms where office_code = 'orator' and user_id = tests.uid('s-hold')), null::date, 'an eligible holder holds over');
select is((select closed_on from public.office_terms where office_code = 'scribe' and user_id = tests.uid('s-scribe')), null::date, 'a senior Scribe keeps the office');
select ok(tests.notified(tests.uid('s-chair'), 'governanceDb.notifications.officesSwept'), 'the Chairman is told');
select is((pg_temp.call('service', 'public.office_sweep()') ->> 'closed')::int, 0, 'a second run closes nothing');

select is(internal.audit_verify(), null, 'the audit chain stays clean');

select * from finish();
rollback;
