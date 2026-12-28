-- Chapter governance (M2e.1): the minutes state machine (rule 7) with the drafting right of owner answer 2 (the Scribe;
-- the Master, Senior or Junior Councilor only by an office term and only while the chapter has no Scribe), the drafter
-- never approving, the Chairman approving when the MC drafted, the approval mirror into the event sheet without
-- overwriting it, and the ballot names only for minutes.ballot.read holders (a national reader is audited).
-- Fictional subjects only; everything rolls back.
begin;
select plan(45);

select tests.set_now('2026-12-24 10:00:00+00');

create function pg_temp.mk(k text, p_type text, birth date, p_chapter uuid) returns uuid language plpgsql as $$
begin
  insert into auth.users (id, email) values (tests.uid(k), k || '@example.org');
  insert into public.members (user_id, username, first_name_en, first_name_bg, last_name_en, last_name_bg, display_name_en, display_name_bg,
                              member_type, status, chapter_id, is_fictional, language)
  values (tests.uid(k), k, 'Min', 'Мин', initcap(k), 'Тест', 'Min ' || k, 'Мин ' || k, p_type, 'active', p_chapter, true, 'en');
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

-- Runs an RPC as the persona and returns its single jsonb result.
create function pg_temp.call(p text, q text) returns jsonb language sql as $$
  select (tests.rows_as(p, 'select (' || q || ') as r') -> 0 -> 'r')
$$;

alter table public.members disable trigger require_audit;
alter table public.member_private disable trigger require_audit;
alter table public.role_assignments disable trigger require_audit;
alter table public.attendance disable trigger require_audit;

create temp table ids (k text primary key, v uuid);
insert into ids values
  ('ch1', 'c0a00000-0000-4000-8000-000000000001'), ('ch3', 'c0a00000-0000-4000-8000-000000000003'),
  ('event', (select id from public.events where chapter_id = 'c0a00000-0000-4000-8000-000000000001' and category = 'meeting' order by id limit 1));
create function pg_temp.id(k text) returns uuid language sql stable as $$ select v from ids where ids.k = $1 $$;

select pg_temp.mk('n-ch2', 'active', '2009-01-01', 'c0a00000-0000-4000-8000-000000000002');
select pg_temp.mk('g3-mc', 'active', '2009-02-02', 'c0a00000-0000-4000-8000-000000000003');
select pg_temp.mk('g3-sc', 'active', '2009-03-03', 'c0a00000-0000-4000-8000-000000000003');
select pg_temp.mk('g3-jc', 'active', '2009-04-04', 'c0a00000-0000-4000-8000-000000000003');
select pg_temp.mk('g3-chair', 'advisor', '1970-05-05', 'c0a00000-0000-4000-8000-000000000003');
select pg_temp.mk('g3-scribe', 'advisor', '1971-06-06', 'c0a00000-0000-4000-8000-000000000003');
insert into public.role_assignments (user_id, role, scope_level, chapter_ids, source, reason) values
  (tests.uid('g3-jc'), 'ch_jc', 'chapter', array[pg_temp.id('ch3')], 'manual', 'by hand'),
  (tests.uid('g3-chair'), 'ch_chairman', 'chapter', array[pg_temp.id('ch3')], 'manual', 'by hand');

-- the event sheet already says u-member was absent
delete from public.attendance where event_id = pg_temp.id('event');
insert into public.attendance (event_id, user_id, status, recorded_by) values (pg_temp.id('event'), tests.uid('u-member'), 'absent', tests.uid('u-officer'));

create temp table payload as select jsonb_build_object(
  'meetingDate', '2026-12-18', 'place', 'Chapter hall (demo)', 'eventId', pg_temp.id('event'),
  'openedInitiatoryAt', '18:00', 'openedDemolayAt', '18:20',
  'agenda', jsonb_build_object('reportMessages', 'None', 'previousAdopted', true),
  'money', jsonb_build_object('openingBalanceCents', 10000, 'receivedCents', 2500, 'spentCents', 500, 'balanceCents', 12000, 'balanceOn', '2026-12-18'),
  'stations', jsonb_build_array(jsonb_build_object('officeCode', 'mc', 'userId', tests.uid('u-s01'))),
  'attendance', jsonb_build_array(
    jsonb_build_object('group', 'member', 'userId', tests.uid('u-member'), 'status', 'present'),
    jsonb_build_object('group', 'member', 'userId', tests.uid('u-s05'), 'status', 'absent'),
    jsonb_build_object('group', 'visitor', 'visitorName', 'Guest Visitor', 'visitorChapter', 'Another chapter', 'status', 'present')),
  'decisions', jsonb_build_array(jsonb_build_object('officeCode', 'sentinel', 'userId', tests.uid('u-s06'), 'kind', 'appointed')),
  'ballot', jsonb_build_array(
    jsonb_build_object('candidateName', 'Cand One', 'reading', 'first'),
    jsonb_build_object('candidateName', 'Cand Two', 'reading', 'vote', 'result', 'elected'),
    jsonb_build_object('candidateName', 'Cand Three', 'reading', 'vote', 'result', 'rejected'))) as d;
create function pg_temp.save(p_id uuid, p_chapter text, d jsonb) returns text language sql as $$
  select format('public.save_minutes(%s, %L::uuid, %L::jsonb)', coalesce(quote_literal(p_id) || '::uuid', 'null::uuid'), pg_temp.id(p_chapter), d)
$$;

create temp table audit_mark as select coalesce(max(seq), 0) as seq from public.audit_log;

-- ---------------------------------------------------------------- who drafts (ch-1 has a Scribe)
select is(pg_temp.why('u-member', 'select ' || pg_temp.save(null, 'ch1', (select d from payload))), 'permission_denied', 'a member cannot draft');
select is(pg_temp.why('u-s01', 'select ' || pg_temp.save(null, 'ch1', (select d from payload))), 'permission_denied', 'the MC cannot draft while the chapter has a Scribe');
select ok(tests.throws_code('anon', 'select ' || pg_temp.save(null, 'ch1', (select d from payload)), '42501'), 'anon cannot call save_minutes');
create temp table m1 as select pg_temp.call('u-officer', pg_temp.save(null, 'ch1', (select d from payload))) as r;
select is((select r ->> 'status' from m1), 'draft', 'the Scribe starts a draft');
select is((select r -> 'ballotCounts' from m1), '{"elected":1,"deferred":0,"rejected":1}'::jsonb, 'the ballot counts are kept on the minutes');
select is((select r ->> 'number' from m1), '1', 'the first minutes of the year is number 1');
select is(pg_temp.why('u-officer', 'select ' || pg_temp.save(null, 'ch1', (select d from payload))), 'PT409', 'one open draft per chapter');
select is(pg_temp.why('u-officer', format('select public.submit_minutes(%L::uuid)', (select (r ->> 'id')::uuid from m1))), 'PT422', 'submitting needs the closing time');
select is(pg_temp.why('u-officer', 'select ' || pg_temp.save((select (r ->> 'id')::uuid from m1), 'ch1',
  (select d || jsonb_build_object('closedAt', '20:00', 'money', d -> 'money' || '{"balanceCents": 11000}') from payload))
  || format('; select public.submit_minutes(%L::uuid)', (select (r ->> 'id')::uuid from m1))), 'PT422', 'a balance that does not add up is refused');
select is(pg_temp.why('u-officer', 'select ' || pg_temp.save((select (r ->> 'id')::uuid from m1), 'ch1', (select d || '{"closedAt":"20:00"}' from payload))), 'ok', 'the Scribe completes the draft');
select is(pg_temp.call('u-officer', format('public.submit_minutes(%L::uuid)', (select (r ->> 'id')::uuid from m1))) ->> 'status', 'submitted', 'and submits it');
select ok(tests.notified(tests.uid('u-s01'), 'governanceDb.notifications.minutesSubmitted'), 'the MC is asked to approve');
select is(pg_temp.why('u-officer', format('select public.approve_minutes(%L::uuid)', (select (r ->> 'id')::uuid from m1))), 'permission_denied', 'the Scribe cannot approve');
select is(pg_temp.why('u-member', format('select public.get_minutes(%L::uuid)', (select (r ->> 'id')::uuid from m1))), 'PT404', 'a member cannot see submitted minutes');

-- ---------------------------------------------------------------- return, approve, mirror
select is(pg_temp.why('u-s01', format('select public.return_minutes(%L::uuid, ''no'')', (select (r ->> 'id')::uuid from m1))), 'PT422', 'returning needs a note');
select is(pg_temp.call('u-s01', format('public.return_minutes(%L::uuid, ''Please add the visitors'')', (select (r ->> 'id')::uuid from m1))) ->> 'status', 'draft', 'the MC returns the minutes');
select ok(tests.notified(tests.uid('u-officer'), 'governanceDb.notifications.minutesReturned'), 'the drafter is told');
select is(pg_temp.call('u-officer', format('public.submit_minutes(%L::uuid)', (select (r ->> 'id')::uuid from m1))) ->> 'status', 'submitted', 'the Scribe submits again');
create temp table appr as select pg_temp.call('u-s01', format('public.approve_minutes(%L::uuid)', (select (r ->> 'id')::uuid from m1))) as r;
select is((select r -> 'minutes' ->> 'status' from appr), 'approved', 'the MC approves');
select is((select (r ->> 'mirrored')::int from appr), 1, 'one row is mirrored into the event sheet');
select is((select status from public.attendance where event_id = pg_temp.id('event') and user_id = tests.uid('u-member')), 'absent', 'a recorded sheet row is not overwritten');
select is((select status from public.attendance where event_id = pg_temp.id('event') and user_id = tests.uid('u-s05')), 'absent', 'a missing sheet row is filled');
select is((select r -> 'differences' -> 0 ->> 'sheet' from appr), 'absent', 'the reply lists the difference');
select is(pg_temp.why('u-officer', 'select ' || pg_temp.save((select (r ->> 'id')::uuid from m1), 'ch1', (select d from payload))), 'PT409', 'approved minutes cannot be edited');

-- ---------------------------------------------------------------- ballot visibility
select is(pg_temp.call('u-national-officer', format('public.get_minutes(%L::uuid)', (select (r ->> 'id')::uuid from m1))) -> 'ballot', 'null'::jsonb,
  'the National Coordinator reads the approved minutes without ballot names');
select is(pg_temp.call('u-national-officer', format('public.get_minutes(%L::uuid)', (select (r ->> 'id')::uuid from m1))) -> 'ballotCounts' ->> 'elected', '1', 'but with the counts');
select is(pg_temp.why('n-ch2', format('select public.get_minutes(%L::uuid)', (select (r ->> 'id')::uuid from m1))), 'PT404', 'a member of another chapter reads nothing');
select is(jsonb_array_length(pg_temp.call('u-member', format('public.get_minutes(%L::uuid)', (select (r ->> 'id')::uuid from m1))) -> 'ballot'), 3, 'a member of the chapter reads the ballot');
select is(jsonb_array_length(pg_temp.call('u-treasurer', format('public.get_minutes(%L::uuid)', (select (r ->> 'id')::uuid from m1))) -> 'ballot'), 3, 'so does an advisor of the chapter');
select is(jsonb_array_length(pg_temp.call('u-advisor', format('public.get_minutes(%L::uuid)', (select (r ->> 'id')::uuid from m1))) -> 'ballot'), 3, 'and the Chairman');
select is((select count(*)::int from public.audit_log l where l.seq > (select seq from audit_mark) and l.action = 'minutes.ballot_viewed'), 0, 'chapter reads of the ballot are not audited');
select is(jsonb_array_length(pg_temp.call('u-admin', format('public.get_minutes(%L::uuid)', (select (r ->> 'id')::uuid from m1))) -> 'ballot'), 3, 'the sysadmin reads the ballot');
select is((select count(*)::int from public.audit_log l where l.seq > (select seq from audit_mark) and l.action = 'minutes.ballot_viewed' and l.actor_id = tests.uid('u-admin')), 1,
  'a national read of the ballot writes minutes.ballot_viewed');
select ok(tests.throws_code('u-member', 'select * from public.minutes_ballot', '42501'), 'the ballot table cannot be read directly');
select is((select count(*)::int from jsonb_array_elements(pg_temp.call('u-parent', 'public.list_minutes()'))), 0, 'a parent lists no minutes');

-- ---------------------------------------------------------------- reopen
select is(pg_temp.why('u-s01', format('select public.reopen_minutes(%L::uuid, ''Typo in the date'')', (select (r ->> 'id')::uuid from m1))), 'permission_denied', 'only the sysadmin reopens');
select is(pg_temp.call('u-admin', format('public.reopen_minutes(%L::uuid, ''Typo in the date'')', (select (r ->> 'id')::uuid from m1))) ->> 'status', 'submitted', 'the sysadmin reopens to submitted');

-- ---------------------------------------------------------------- ch-3 has no Scribe: drafting follows the office term
select pg_temp.call('u-admin', format('public.record_office(%L::uuid, ''mc'', null, %L::uuid, ''2026-12-01'', ''admin'', null, ''Elected in December'')', pg_temp.id('ch3'), tests.uid('g3-mc')));
select pg_temp.call('u-admin', format('public.record_office(%L::uuid, ''sc'', null, %L::uuid, ''2026-12-01'', ''admin'', null, ''Elected in December'')', pg_temp.id('ch3'), tests.uid('g3-sc')));
select is(pg_temp.why('g3-jc', 'select ' || pg_temp.save(null, 'ch3', (select d - 'eventId' from payload))), 'permission_denied', 'a Junior Councilor role given by hand gives no drafting right');
create temp table m3 as select pg_temp.call('g3-mc', pg_temp.save(null, 'ch3', (select (d - 'eventId' - 'attendance' - 'stations' - 'decisions') || '{"closedAt":"20:00","attendance":[{"group":"visitor","visitorName":"Guest","status":"present"}]}' from payload))) as r;
select is((select r ->> 'status' from m3), 'draft', 'the MC drafts by his office term while there is no Scribe');
select is(pg_temp.call('g3-mc', format('public.submit_minutes(%L::uuid)', (select (r ->> 'id')::uuid from m3))) ->> 'status', 'submitted', 'and submits');
select is(pg_temp.why('g3-mc', format('select public.approve_minutes(%L::uuid)', (select (r ->> 'id')::uuid from m3))), 'self_action', 'the drafter never approves');
select is(pg_temp.call('g3-chair', format('public.approve_minutes(%L::uuid)', (select (r ->> 'id')::uuid from m3))) -> 'minutes' ->> 'status', 'approved', 'the Chairman approves what the MC drafted');
select pg_temp.call('u-admin', format('public.record_office(%L::uuid, ''scribe'', null, %L::uuid, ''2026-12-01'', ''admin'', null, ''Appointed in December'')', pg_temp.id('ch3'), tests.uid('g3-scribe')));
select is(pg_temp.why('g3-sc', 'select ' || pg_temp.save(null, 'ch3', (select d - 'eventId' from payload))), 'permission_denied', 'once a Scribe is recorded the Senior Councilor no longer drafts');

select is(internal.audit_verify(), null, 'the audit chain stays clean');
select lives_ok('set constraints all immediate', 'every write carried the audit entries its guards require');

select * from finish();
rollback;
