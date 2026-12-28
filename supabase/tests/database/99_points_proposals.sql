-- M2k.1 brothers' points: exceptional credits need all four (MC, SC, Scribe, JC). The Chairman stands in for a concerned
-- officer and for a doubled seat; a sysadmin fills a vacant office with a reason; any reject ends it; 30 days expire it;
-- the proposer withdraws while open. After a monthly close a change goes through the same four.
begin;
select plan(38);
select tests.set_now('2026-12-20 10:00:00+00');
insert into app.settings (key, value) values ('points_enabled', 'true') on conflict (key) do update set value = 'true';
alter table public.office_terms disable trigger require_audit;
alter table public.members disable trigger require_audit;
insert into public.office_terms (id, chapter_id, office_code, user_id, starts_on, ends_on, basis, recorded_by, reason, change_id)
values (tests.uid('t-mc'), 'c0a00000-0000-4000-8000-000000000001', 'mc', tests.uid('u-s01'), '2026-09-01', '2027-08-31',
        'admin', tests.uid('u-admin'), 'Fictional test term', tests.uid('t-mc'));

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
create function pg_temp.propose(p text, who text, pts int, reason text default 'Led the charity drive for the town') returns uuid
language plpgsql as $$
declare r jsonb;
begin
  perform tests.as_persona(p);
  r := public.points_propose(jsonb_build_object('subjectId', tests.uid(who), 'points', pts, 'reason', reason, 'activityDate', '2026-12-15'));
  perform tests.reset();
  return (r ->> 'id')::uuid;
end $$;
create function pg_temp.vote(p text, id uuid, v text default 'approve', seat text default null, reason text default null) returns text
language sql as $$
  select pg_temp.why(p, format('select public.points_vote(%L::uuid, %L, %L, %L)', id, v, seat, reason))
$$;
create function pg_temp.state(id uuid) returns text language sql as $$ select state from public.points_proposals where id = $1 $$;
create function pg_temp.total(who text) returns int language sql as $$
  select coalesce(sum(case when kind = 'award' then points else -points end), 0)::int from public.points_entries
   where subject_key = tests.uid(who)
$$;

-- ---------------------------------------------------------------- opening
select is(pg_temp.why('u-s07', format('select public.points_propose(%L::jsonb)', jsonb_build_object('subjectId', tests.uid('u-s09'), 'points', 10, 'reason', 'Led the drive', 'activityDate', '2026-12-15'))),
          'not_officer', 'a member does not propose');
select is(pg_temp.why('u-advisor', format('select public.points_propose(%L::jsonb)', jsonb_build_object('subjectId', tests.uid('u-s09'), 'points', 10, 'reason', 'Led the drive', 'activityDate', '2026-12-15'))),
          'not_officer', 'the Chairman does not propose (he only stands in)');
select is(pg_temp.why('u-s02', format('select public.points_propose(%L::jsonb)', jsonb_build_object('subjectId', tests.uid('u-s09'), 'points', 51, 'reason', 'Led the drive', 'activityDate', '2026-12-15'))),
          'PT422 pointsDb.errors.outOfRange', 'at most 50');
select is(pg_temp.why('u-s02', format('select public.points_propose(%L::jsonb)', jsonb_build_object('subjectId', tests.uid('u-s02'), 'points', 10, 'reason', 'Led the drive', 'activityDate', '2026-12-15'))),
          'self_action', 'never for himself');
select is(pg_temp.why('u-s02', format('select public.points_propose(%L::jsonb)', jsonb_build_object('subjectId', tests.uid('x-senior'), 'points', 10, 'reason', 'Led the drive', 'activityDate', '2026-12-15'))),
          'PT409 pointsDb.errors.notScorable', 'a senior is never scored');

create temp table pr (n text primary key, id uuid);
grant all on pr to public;
insert into pr values ('a', pg_temp.propose('u-s02', 'u-s09', 40));
select is(pg_temp.state((select id from pr where n = 'a')), 'open', 'the SC opens a proposal');
select is((select seat || ':' || vote from public.points_proposal_votes where proposal_id = (select id from pr where n = 'a')), 'sc:approve', 'his opening is his approve in his seat');
select ok(tests.notified(tests.uid('u-s01'), 'pointsDb.notifications.proposalOpened') and tests.notified(tests.uid('u-officer'), 'pointsDb.notifications.proposalOpened'),
          'the other officers are asked');
select is(pg_temp.total('u-s09'), 0, 'no points while open');

-- ---------------------------------------------------------------- voting
select is(pg_temp.vote('u-s02', (select id from pr where n = 'a')), 'PT409 pointsDb.errors.alreadyVoted', 'one vote each');
select is(pg_temp.vote('u-s07', (select id from pr where n = 'a')), 'PT404 dbCore.errors.notFound', 'a member does not reach the vote');
select is(pg_temp.vote('u-advisor', (select id from pr where n = 'a')), 'PT409 pointsDb.errors.alreadyVoted', 'the Chairman has no seat to fill here');
select is(pg_temp.vote('u-admin', (select id from pr where n = 'a'), 'approve', 'mc', 'The MC is away'), 'PT409 pointsDb.errors.vacantOffice', 'a sysadmin never fills a held office');
select is(pg_temp.vote('u-s01', (select id from pr where n = 'a')), 'ok', 'the MC approves');
select is(pg_temp.vote('u-officer', (select id from pr where n = 'a')), 'ok', 'the Scribe approves');
select is(pg_temp.state((select id from pr where n = 'a')), 'open', 'three of four is not enough');
select is(pg_temp.vote('u-s03', (select id from pr where n = 'a')), 'ok', 'the JC approves');
select is(pg_temp.state((select id from pr where n = 'a')), 'approved', 'all four: approved');
select is(pg_temp.total('u-s09'), 40, 'the credit is written once, ×1');
select is((select source || ':' || giver_capacity from public.points_entries where subject_key = tests.uid('u-s09')), 'exceptional:sc', 'as the proposer''s');
select ok(tests.notified(tests.uid('u-s02'), 'pointsDb.notifications.proposalApproved'), 'the proposer is told');

-- ---------------------------------------------------------------- any reject ends it
insert into pr values ('b', pg_temp.propose('u-s01', 'u-s08', 20));
select is(pg_temp.vote('u-s03', (select id from pr where n = 'b'), 'reject'), 'ok', 'the JC rejects');
select is(pg_temp.state((select id from pr where n = 'b')), 'rejected', 'one reject ends it');
select is(pg_temp.vote('u-officer', (select id from pr where n = 'b')), 'PT409 pointsDb.errors.proposalClosed', 'no votes after');
select is(pg_temp.total('u-s08'), 0, 'no points');

-- ---------------------------------------------------------------- the concerned officer: the Chairman stands in
insert into pr values ('c', pg_temp.propose('u-s01', 'u-s03', 30));
select is(pg_temp.vote('u-s03', (select id from pr where n = 'c')), 'self_action', 'the JC never votes on his own credit');
select is(pg_temp.vote('u-s02', (select id from pr where n = 'c')), 'ok', 'the SC approves');
select is(pg_temp.vote('u-officer', (select id from pr where n = 'c')), 'ok', 'the Scribe approves');
select is(pg_temp.vote('u-advisor', (select id from pr where n = 'c')), 'ok', 'the Chairman stands in for the JC');
select is((select capacity from public.points_proposal_votes where proposal_id = (select id from pr where n = 'c') and seat = 'jc'), 'chairman', 'recorded in the JC''s seat as the Chairman');
select is(pg_temp.state((select id from pr where n = 'c')), 'approved', 'approved with the stand-in');

-- ---------------------------------------------------------------- a vacant office: a sysadmin, with a reason
update public.members set status = 'suspended' where user_id = tests.uid('u-s03');
insert into pr values ('d', pg_temp.propose('u-s01', 'u-s06', 15));
select is(pg_temp.vote('u-admin', (select id from pr where n = 'd'), 'approve', 'jc', null), 'PT422 validation.tooShort', 'the sysadmin gives a reason');
select is(pg_temp.vote('u-admin', (select id from pr where n = 'd'), 'approve', 'jc', 'No JC this month'), 'ok', 'the sysadmin fills the vacant JC seat');

-- ---------------------------------------------------------------- expiry and withdrawal
insert into pr values ('e', pg_temp.propose('u-s01', 'u-s05', 5));
select is(pg_temp.why('u-s02', format('select public.points_withdraw(%L::uuid)', (select id from pr where n = 'e'))), 'permission_denied', 'only the proposer withdraws');
select is(pg_temp.why('u-s01', format('select public.points_withdraw(%L::uuid)', (select id from pr where n = 'e'))), 'ok', 'the proposer withdraws while open');
select is(pg_temp.state((select id from pr where n = 'e')), 'withdrawn', 'withdrawn');
insert into pr values ('f', pg_temp.propose('u-s01', 'u-s05', 6));
select tests.set_now('2027-01-25 10:00:00+00');
select is(pg_temp.vote('u-s02', (select id from pr where n = 'f')), 'PT409 pointsDb.errors.proposalClosed', 'after 30 days a proposal has expired');
select is((select r ->> 'state' from (select tests.as_persona('u-s01')) x, jsonb_array_elements(public.points_proposals('c0a00000-0000-4000-8000-000000000001'::uuid)) r where (r ->> 'id')::uuid = (select id from pr where n = 'f')), 'expired', 'and reads as expired');
select tests.reset();

select * from finish();
rollback;
