-- M5.9: what the public website reads of events. A plain projection (owner privileges, so it bypasses the forced RLS of
-- events), security_barrier, with an explicit column list: no venue, address, link, description, organiser, creator,
-- capacity, approver or cancellation reason. The owner allows the date only, so the hour is cut off here: both moments
-- are the start of their day in Sofia. Signed-off events only, until their day (Europe/Sofia) has passed; an event
-- known only to the month, until the month has. The clock is pg_catalog.now() because anon can execute no clock function.
-- Registered in tests.lint_allow(anon_object) by seeds/99_events_public.sql; its exact column list is asserted.
create view public.public_events with (security_barrier = true) as
select e.id,
       e.title_en,
       e.title_bg,
       pg_catalog.date_trunc('day', e.starts_at, 'Europe/Sofia') as starts_at,
       pg_catalog.date_trunc('day', e.ends_at, 'Europe/Sofia') as ends_at,
       e.date_precision,
       e.public_city_en as city_en,
       e.public_city_bg as city_bg,
       e.chapter_id,
       e.scope,
       e.obligatory_day,
       (e.status = 'cancelled') as cancelled
  from public.events e
 where e.public_approved_at is not null
   and e.status in ('published', 'cancelled')
   and pg_catalog.date_trunc(case when e.date_precision = 'month' then 'month' else 'day' end,
                             e.ends_at at time zone 'Europe/Sofia')
       >= pg_catalog.date_trunc(case when e.date_precision = 'month' then 'month' else 'day' end,
                                pg_catalog.now() at time zone 'Europe/Sofia');

revoke all on public.public_events from public, anon, authenticated, service_role;
grant select on public.public_events to anon, authenticated;
