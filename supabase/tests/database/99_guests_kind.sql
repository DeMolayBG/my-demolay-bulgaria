-- Owner rule 2026-12-28: no guests at a closed work or a rehearsal. A guest limit on such an event is refused, relabelling
-- an event closed clears its limit and the guests of its replies, and a reply never brings guests to it.
-- Fictional subjects only; every call is rolled back with the transaction.
begin;
select plan(15);
select tests.set_now('2026-06-01T09:00:00Z');

-- event 1 of the fixtures: published, ch-1, no capacity; a closed work by the safe default
create function pg_temp.ev() returns text language sql as $$ select 'e2000000-0000-4000-8000-000000000001' $$;
create function pg_temp.guests_sql(p_n int) returns text language sql as $$
  select format('select public.set_event_guests(%L::uuid, %s)', pg_temp.ev(), p_n) $$;
create function pg_temp.get(p text) returns jsonb language sql as $$
  select tests.rows_as(p, format('select public.get_event(%L::uuid) as r', pg_temp.ev())) -> 0 -> 'r' $$;

select ok(exists (select 1 from pg_catalog.pg_constraint where conname = 'events_guests_public_only' and conrelid = 'public.events'::regclass),
  'the table holds the rule as a check');
select is((select count(*)::int from public.events where kind <> 'public_ceremony' and guests_allowed > 0), 0, 'no closed event allows guests');
select is(pg_temp.get('u-s12') ->> 'kind', 'closed_work', 'the fixture is a closed work');

-- ---- a closed work -------------------------------------------------------------------------------------------
select ok(tests.throws_code('u-s12', pg_temp.guests_sql(2), 'PT422', 'engagementDb.errors.guestsClosedKind'), 'the Chairman cannot allow guests at a closed work');
select is(tests.rows_as('u-s12', pg_temp.guests_sql(0) || ' as r') -> 0 -> 'r' ->> 'guestsAllowed', '0', 'no guests is still accepted');
select ok(tests.throws_code('u-member', format('select public.rsvp_set(%L::uuid, %L, 1)', pg_temp.ev(), 'going'), 'PT422'), 'a member cannot bring a guest');
update public.rsvps set guests = 0 where event_id = pg_temp.ev()::uuid;
select throws_ok(format('update public.rsvps set guests = 1 where event_id = %L::uuid and status = %L', pg_temp.ev(), 'going'),
  'PT422', 'engagementDb.errors.guestsClosedKind', 'nor is a guest written to the table directly');
update public.events set kind = 'rehearsal' where id = pg_temp.ev()::uuid;
select ok(tests.throws_code('u-s12', pg_temp.guests_sql(1), 'PT422', 'engagementDb.errors.guestsClosedKind'), 'nor at a rehearsal');

-- ---- a public ceremony relabelled closed -------------------------------------------------------------------
update public.events set kind = 'public_ceremony' where id = pg_temp.ev()::uuid;
select is(tests.rows_as('u-s12', pg_temp.guests_sql(2) || ' as r') -> 0 -> 'r' ->> 'guestsAllowed', '2', 'a public ceremony allows 2 guests per member');
select is(tests.rows_as('u-member', format('select public.rsvp_set(%L::uuid, %L, 2) as r', pg_temp.ev(), 'going')) -> 0 -> 'r' ->> 'guests', '2',
  'a member goes with 2 guests');
update public.events set kind = 'closed_work' where id = pg_temp.ev()::uuid;
select is((select guests_allowed from public.events where id = pg_temp.ev()::uuid), 0, 'relabelled a closed work, the event allows no guests');
select is((select coalesce(sum(guests), 0)::int from public.rsvps where event_id = pg_temp.ev()::uuid), 0, 'and the replies lose their guests');
select is((select status from public.rsvps where event_id = pg_temp.ev()::uuid and user_id = tests.uid('u-member')), 'going', 'the member is still going');
select is(pg_temp.get('u-member') ->> 'guestCount', '0', 'the event counts no guests');
update public.events set kind = 'public_ceremony' where id = pg_temp.ev()::uuid;
select is((select guests_allowed from public.events where id = pg_temp.ev()::uuid), 0, 'labelled public again, guests stay off until the organiser allows them');

select * from finish();
rollback;
