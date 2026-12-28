-- M2k.1 brothers' points: the officer writes for the persona matrix. Recording a catalogue activity (one of the four),
-- the MC's discretion (1 to 30), reversals (once, never below zero), self_action for each officer, a JC by open term
-- without the role, the monthly close (the MC, in order) and after a close: a manual row refused, the sysadmin's change
-- alone. Fictional subjects only; everything rolls back.
begin;
select plan(52);
select tests.set_now('2026-12-20 10:00:00+00');
insert into app.settings (key, value) values ('points_enabled', 'true') on conflict (key) do update set value = 'true';

alter table public.office_terms disable trigger require_audit;
alter table public.members disable trigger require_audit;
alter table public.member_private disable trigger require_audit;

-- the MC's term (u-s01) from 1 September 2026: the period
insert into public.office_terms (id, chapter_id, office_code, user_id, starts_on, ends_on, basis, recorded_by, reason, change_id)
values (tests.uid('t-mc'), 'c0a00000-0000-4000-8000-000000000001', 'mc', tests.uid('u-s01'), '2026-09-01', '2027-08-31',
        'admin', tests.uid('u-admin'), 'Fictional test term', tests.uid('t-mc'));
-- a JC by open term without the ch_jc role (an active member of ch-1)
insert into auth.users (id, email) values (tests.uid('p-jcterm'), 'p-jcterm@example.org');
insert into public.members (user_id, username, first_name_en, first_name_bg, last_name_en, last_name_bg, display_name_en, display_name_bg,
                            member_type, status, chapter_id, is_fictional, language)
values (tests.uid('p-jcterm'), 'p-jcterm', 'Term', 'Терм', 'Holder', 'Държател', 'Term Holder', 'Терм Държател', 'active', 'active',
        'c0a00000-0000-4000-8000-000000000001', true, 'en');
insert into public.member_private (user_id, email, phone, birth_date) values (tests.uid('p-jcterm'), 'p-jcterm@example.org', '+359000000981', '2010-02-02');
insert into public.office_terms (id, chapter_id, office_code, user_id, starts_on, ends_on, basis, recorded_by, reason, change_id)
values (tests.uid('t-jc'), 'c0a00000-0000-4000-8000-000000000001', 'jc', tests.uid('p-jcterm'), '2026-09-01', '2027-08-31',
        'admin', tests.uid('u-admin'), 'Fictional test term', tests.uid('t-jc'));

-- The outcome of a call: 'ok', the PT403 hint, or the SQLSTATE and message of another error.
create function pg_temp.why(p text, q text) returns text language plpgsql as $$
declare
  v_state text; v_hint text; v_msg text;
begin
  perform tests.as_persona(p);
  begin
    execute q;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
    perform tests.reset();
    return case when v_state = 'PT403' then v_hint when v_state like 'PT%' then v_state || ' ' || v_msg else v_state end;
  end;
  perform tests.reset();
  return 'ok';
end $$;
create function pg_temp.rec(who text, d date default '2026-12-10', cat text default 'logistics') returns text language sql as $$
  select format('select public.points_record(%L::uuid, %L, %L::date, %L)', tests.uid(who), cat, d, 'Set up the hall')
$$;
create function pg_temp.total(who text) returns int language sql as $$
  select coalesce(sum(case when kind = 'award' then points else -points end), 0)::int from public.points_entries
   where subject_key = tests.uid(who)
$$;

-- ---------------------------------------------------------------- recording: who may
select is(pg_temp.why('anon', pg_temp.rec('u-member')), '42501', 'anon cannot call');
select is(pg_temp.why('x-locked-suspended', pg_temp.rec('u-member')), 'account_inactive', 'a locked Scribe reads and writes nothing');
select is(pg_temp.why('u-s07', pg_temp.rec('u-member')), 'not_officer', 'an ordinary minor member does not record');
select is(pg_temp.why('x-senior', pg_temp.rec('u-member')), 'not_officer', 'a senior does not record');
select is(pg_temp.why('u-advisor', pg_temp.rec('u-member')), 'not_officer', 'the Chairman records nothing (Q12)');
select is(pg_temp.why('u-parent', pg_temp.rec('u-member')), 'not_officer', 'a parent does not record');
select is(pg_temp.why('u-admin', pg_temp.rec('u-member')), 'not_officer', 'the sysadmin does not record (he applies after a close)');
select is(pg_temp.why('u-p01', pg_temp.rec('u-member')), 'not_officer', 'another chapter''s MC does not record here');
select is(pg_temp.why('u-officer', pg_temp.rec('u-member')), 'ok', 'the Scribe records');
select is(pg_temp.why('u-s02', pg_temp.rec('u-s05')), 'ok', 'the SC records');
select is(pg_temp.why('u-s03', pg_temp.rec('u-s06')), 'ok', 'the JC records');
select is(pg_temp.why('p-jcterm', pg_temp.rec('u-s07')), 'ok', 'a JC by open term without the role records');
select is(pg_temp.why('u-s01', pg_temp.rec('u-s08')), 'ok', 'the MC records');
select is(pg_temp.why('u-officer', pg_temp.rec('u-member')), 'PT409 pointsDb.errors.alreadyRecorded', 'once per brother, activity and date');
select is((select points from public.points_entries where subject_key = tests.uid('u-member') and source = 'recorded'), 10, 'logistics is 10, unofficial ×1');
select is((select giver_capacity from public.points_entries where subject_key = tests.uid('u-member') and source = 'recorded'), 'scribe', 'the giver is stored as his office');
select is((select count(*)::int from public.audit_log where action = 'points.recorded'), 5, 'every recording is audited');

-- self_action for each officer
select is(pg_temp.why('u-s01', pg_temp.rec('u-s01')), 'self_action', 'the MC never records for himself');
select is(pg_temp.why('u-s02', pg_temp.rec('u-s02')), 'self_action', 'nor the SC');
select is(pg_temp.why('u-s03', pg_temp.rec('u-s03')), 'self_action', 'nor the JC');
select is(pg_temp.why('u-officer', pg_temp.rec('u-officer')), 'self_action', 'nor the Scribe');

-- who is scored, and the input
select is(pg_temp.why('u-officer', pg_temp.rec('x-senior')), 'PT409 pointsDb.errors.notScorable', 'a senior is never scored (Q2)');
select is(pg_temp.why('u-officer', pg_temp.rec('u-advisor')), 'PT409 pointsDb.errors.notScorable', 'an advisor is never scored');
select is(pg_temp.why('u-officer', pg_temp.rec('u-s09', '2026-12-25')), 'PT422 pointsDb.errors.futureDate', 'no activity in the future');
select is(pg_temp.why('u-officer', pg_temp.rec('u-s09', '2026-08-15')), 'PT409 pointsDb.errors.termMissing', 'no MC term covers the date');
select is(pg_temp.why('u-officer', pg_temp.rec('u-s09', '2026-12-10', 'exceptional')), 'PT422 pointsDb.errors.categoryNotRecorded', 'exceptional credits are not recorded');
select is(pg_temp.why('u-officer', format('select public.points_record(%L::uuid, %L, %L::date, %L)', tests.uid('u-s09'), 'project', '2026-12-10', 'abc')),
          'PT422 validation.tooShort', 'a reason of at least 5 characters');

-- ---------------------------------------------------------------- the MC's discretion
create function pg_temp.disc(who text, pts int) returns text language sql as $$
  select format('select public.points_award_discretion(%L::uuid, %s, %L, %L::date)', tests.uid(who), pts, 'Helped a brother after school', '2026-12-12')
$$;
select is(pg_temp.why('u-s02', pg_temp.disc('u-s09', 10)), 'not_mc', 'only the MC awards at his discretion');
select is(pg_temp.why('u-advisor', pg_temp.disc('u-s09', 10)), 'not_mc', 'not the Chairman');
select is(pg_temp.why('u-s01', pg_temp.disc('u-s01', 10)), 'self_action', 'never for himself');
select is(pg_temp.why('u-s01', pg_temp.disc('u-s09', 31)), 'PT422 pointsDb.errors.outOfRange', 'at most 30');
select is(pg_temp.why('u-s01', pg_temp.disc('u-s09', 0)), 'PT422 pointsDb.errors.outOfRange', 'at least 1');
select is(pg_temp.why('u-s01', pg_temp.disc('u-s09', 30)), 'ok', 'the MC awards 30 with a reason');
select is((select (points, multiplier, reason) from public.points_entries where subject_key = tests.uid('u-s09') and source = 'discretion')::text,
          '(30,1,"Helped a brother after school")', 'one discretion row, ×1, with his reason');
select is((select count(*)::int from public.audit_log where action = 'points.discretion_awarded'), 1, 'audited');

-- ---------------------------------------------------------------- reversals
create temp table ent as select id from public.points_entries where subject_key = tests.uid('u-member') and source = 'recorded';
select is(pg_temp.why('u-s07', format('select public.points_reverse(%L::uuid, %L)', (select id from ent), 'Entered twice')), 'PT404 dbCore.errors.notFound', 'a member cannot reach an entry');
select is(pg_temp.why('u-s02', format('select public.points_reverse(%L::uuid, %L)', (select id from ent), 'Entered twice')), 'ok', 'the SC reverses a mistaken entry');
select is(pg_temp.total('u-member'), 0, 'the reversal cancels it');
select is(pg_temp.why('u-s03', format('select public.points_reverse(%L::uuid, %L)', (select id from ent), 'Entered twice')), 'PT409 pointsDb.errors.alreadyReversed', 'only once');
select is(pg_temp.total('u-member'), 0, 'a total never goes below zero');
select is(pg_temp.why('u-s03', format('select public.points_reverse(%L::uuid, %L)', (select id from public.points_entries where kind = 'reversal' limit 1), 'Undo it')),
          'PT409 pointsDb.errors.invalidReversal', 'a reversal is never reversed');
select is(pg_temp.why('u-s02', format('select public.points_reverse(%L::uuid, %L)', (select id from public.points_entries where subject_key = tests.uid('u-s05')), 'Wrong brother')),
          'ok', 'an officer reverses another officer''s row');

-- ---------------------------------------------------------------- the ledger is append-only
select throws_ok(format('update public.points_entries set points = 1 where id = %L', (select id from ent)), 'PT409', 'pointsDb.errors.appendOnly', 'no update, even for the owner');
select throws_ok(format('delete from public.points_entries where id = %L', (select id from ent)), 'PT409', 'pointsDb.errors.appendOnly', 'no delete');

-- ---------------------------------------------------------------- the monthly close
select is(pg_temp.why('u-s02', format('select public.points_close_month(%L::uuid, %L::date)', 'c0a00000-0000-4000-8000-000000000001', '2026-09-01')), 'not_mc', 'only the MC closes');
select is(pg_temp.why('u-s01', format('select public.points_close_month(%L::uuid, %L::date)', 'c0a00000-0000-4000-8000-000000000001', '2026-10-01')),
          'PT409 pointsDb.errors.notClosable', 'in order: September first');
select is(pg_temp.why('u-s01', format('select public.points_close_month(%L::uuid, %L::date)', 'c0a00000-0000-4000-8000-000000000001', '2026-12-01')),
          'PT409 pointsDb.errors.notClosable', 'never a month that has not ended');
select ok(pg_temp.why('u-s01', format('select public.points_close_month(%L::uuid, %L::date)', 'c0a00000-0000-4000-8000-000000000001', '2026-09-01')) = 'ok'
      and pg_temp.why('u-s01', format('select public.points_close_month(%L::uuid, %L::date)', 'c0a00000-0000-4000-8000-000000000001', '2026-10-01')) = 'ok'
      and pg_temp.why('u-s01', format('select public.points_close_month(%L::uuid, %L::date)', 'c0a00000-0000-4000-8000-000000000001', '2026-11-01')) = 'ok',
      'the MC closes September, October and November in order');
select ok(tests.notified(tests.uid('u-s02'), 'pointsDb.notifications.monthClosed') and tests.notified(tests.uid('u-officer'), 'pointsDb.notifications.monthClosed'),
          'the other officers are told');
select is(pg_temp.why('u-officer', pg_temp.rec('u-s09', '2026-11-20')), 'PT409 pointsDb.errors.monthClosed', 'a manual row in a closed month is refused');
select is(pg_temp.why('u-admin', format('select public.points_admin_apply(%L::jsonb)',
          jsonb_build_object('subjectId', tests.uid('u-s09'), 'categoryCode', 'project', 'activityDate', '2026-11-20', 'reason', 'Late correction of November'))),
          'ok', 'the sysadmin applies an after-close change alone');
select is((select (booked_month, source, giver_capacity, points) from public.points_entries where subject_key = tests.uid('u-s09') and source = 'after_close')::text,
          '(2026-11-01,after_close,sysadmin,25)', 'booked in the closed month as after_close');

select * from finish();
rollback;
