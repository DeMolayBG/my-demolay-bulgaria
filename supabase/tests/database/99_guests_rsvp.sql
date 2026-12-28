-- M2j.1: guest counts. The organiser sets the guests per member (audited); a member replying "going" brings up to that
-- many; capacity counts members plus guests wherever it is checked; guests are a count, never names.
-- Fictional subjects only; every call is rolled back with the transaction.
begin;
select plan(24);
select tests.set_now('2026-06-01T09:00:00Z');

-- event 1 of the fixtures: published, ch-1, no capacity; nine going replies (two of them locked accounts)
create function pg_temp.ev() returns text language sql as $$ select 'e2000000-0000-4000-8000-000000000001' $$;
create function pg_temp.rsvp(p text, p_status text, p_guests int) returns jsonb language sql as $$
  select tests.rows_as(p, format('select public.rsvp_set(%L::uuid, %L, %s) as r', pg_temp.ev(), p_status, p_guests)) -> 0 -> 'r' $$;
create function pg_temp.rsvp_sql(p_status text, p_guests int) returns text language sql as $$
  select format('select public.rsvp_set(%L::uuid, %L, %s)', pg_temp.ev(), p_status, p_guests) $$;

-- Guests come only to a public ceremony (owner 2026-12-28); the fixture is a closed work by the safe default.
update public.events set kind = 'public_ceremony' where id = pg_temp.ev()::uuid;

-- ---- the organiser's setting -----------------------------------------------------------------------------------
select is((select guests_allowed from public.events where id = pg_temp.ev()::uuid), 0, 'events allow no guests by default');
select ok(tests.throws_code('u-member', pg_temp.rsvp_sql('going', 1), 'PT422', 'engagementDb.errors.guestsNotAllowed'), 'so a guest is refused');
select ok(tests.throws_code('u-member', format('select public.set_event_guests(%L::uuid, 2)', pg_temp.ev()), 'PT403'), 'a member cannot allow guests');
select ok(tests.throws_code('u-officer', format('select public.set_event_guests(%L::uuid, 2)', pg_temp.ev()), 'PT403'), 'nor the Scribe (no event.update)');
select ok(tests.throws_code('u-p01', format('select public.set_event_guests(%L::uuid, 2)', pg_temp.ev()), 'PT404'), 'nor the Master Councilor of another chapter');
select ok(tests.throws_code('anon', format('select public.set_event_guests(%L::uuid, 2)', pg_temp.ev()), '42501'), 'nor anon');
select ok(tests.throws_code('u-s12', format('select public.set_event_guests(%L::uuid, 11)', pg_temp.ev()), 'PT422', 'engagementDb.errors.guestsAllowed'), 'more than 10 is refused');
select is(tests.rows_as('u-s12', format('select public.set_event_guests(%L::uuid, 2) as r', pg_temp.ev())) -> 0 -> 'r' ->> 'guestsAllowed', '2', 'the Chairman allows 2 guests per member');
select is((select count(*)::int from public.audit_log where action = 'event.guests_changed' and entity_id = pg_temp.ev()), 1, 'the change is audited');

-- ---- replies ---------------------------------------------------------------------------------------------------
select is(pg_temp.rsvp('u-member', 'going', 2) ->> 'guests', '2', 'a member goes with 2 guests');
select is(pg_temp.rsvp('u-member', 'going', 2) -> 'totals' ->> 'guests', '2', 'the totals count the guests');
select ok(tests.throws_code('u-member', pg_temp.rsvp_sql('going', 3), 'PT422', 'engagementDb.errors.guestsNotAllowed'), 'a third guest is over the limit');
select ok(tests.throws_code('u-member', pg_temp.rsvp_sql('maybe', 1), 'PT422', 'engagementDb.errors.guestsOnlyGoing'), 'guests come only with "going"');
select is(pg_temp.rsvp('x-senior', 'going', 1) ->> 'guests', '1', 'a senior brings a guest');
select is(pg_temp.rsvp('u-s08', 'going', 1) ->> 'guests', '1', 'a minor member brings a guest');
select ok(tests.throws_code('u-par1', pg_temp.rsvp_sql('going', 1), 'PT403'), 'a parent does not reply');
select is(tests.rows_as('u-member', format('select public.get_event(%L::uuid) as r', pg_temp.ev())) -> 0 -> 'r' ->> 'myGuests', '2', 'the reader sees the own guests');
select is((select (jsonb_agg(r -> 'guests') filter (where r -> 'person' ->> 'id' = tests.uid('u-member')::text)) -> 0
             from jsonb_array_elements(tests.rows_as('u-s12', format('select public.event_participants(%L::uuid) as r', pg_temp.ev()))) x, lateral (select x -> 'r' as r) y),
  '2'::jsonb, 'the organiser''s participant list carries the guest count');

-- ---- capacity: members plus guests -------------------------------------------------------------------------------
-- going now: 11 replies (9 seeded, the senior and the minor) and 4 guests = 15
select ok(tests.throws_code('u-s12', format('select public.set_event_capacity(%L::uuid, 14)', pg_temp.ev()), 'PT422', 'messages.validation.capacityBelowGoing'), 'a capacity below members plus guests is refused');
select is(tests.rows_as('u-s12', format('select public.set_event_capacity(%L::uuid, 16) as r', pg_temp.ev())) -> 0 -> 'r' -> 'totals' ->> 'spotsLeft', '1', 'with 16 places one is left');
select ok(tests.throws_code('u-s03', pg_temp.rsvp_sql('going', 1), 'PT409', 'messages.errors.eventFull'), 'a reply with a guest does not fit');
select is(pg_temp.rsvp('u-s03', 'going', 0) -> 'totals' ->> 'isFull', 'true', 'a reply alone does');
select ok(tests.throws_code('x-senior', pg_temp.rsvp_sql('going', 2), 'PT409', 'messages.errors.eventFull'), 'a going reply cannot add a guest once full');
select is(pg_temp.rsvp('u-member', 'maybe', 0) -> 'totals' ->> 'spotsLeft', '3', 'changing to maybe frees the member and both guests');

select * from finish();
rollback;
