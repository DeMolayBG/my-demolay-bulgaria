-- M2k.2 brothers' points: automatic awards from real attendance only. A present row on a started event's sheet scores
-- the event's activity; approved minutes score the ritual (and win over the sheet for the same event); a change away
-- from present, reopened minutes and a cancelled event reverse; a hand reversal is never given back; no term queues
-- the source until a term covers it; a senior is never scored; with the feature off nothing is collected.
begin;
select plan(29);
select tests.set_now('2026-12-20 10:00:00+00');
insert into app.settings (key, value) values ('points_enabled', 'true') on conflict (key) do update set value = 'true';
alter table public.office_terms disable trigger require_audit;
alter table public.events disable trigger require_audit;
alter table public.attendance disable trigger require_audit;
alter table public.chapter_minutes disable trigger require_audit;
alter table public.minutes_attendance disable trigger require_audit;
insert into public.office_terms (id, chapter_id, office_code, user_id, starts_on, ends_on, basis, recorded_by, reason, change_id)
values (tests.uid('t-mc'), 'c0a00000-0000-4000-8000-000000000001', 'mc', tests.uid('u-s01'), '2026-09-01', '2027-08-31',
        'admin', tests.uid('u-admin'), 'Fictional test term', tests.uid('t-mc'));

create function pg_temp.ev(n text, cat text, starts timestamptz, activity text default null) returns uuid language sql as $$
  insert into public.events (id, status, scope, chapter_id, category, title_bg, starts_at, ends_at, organizer_id, created_by,
                             participant_visibility, published_at, points_activity)
  values (tests.uid(n), 'published', 'chapter', 'c0a00000-0000-4000-8000-000000000001', cat, 'Тест ' || n, starts, starts + interval '3 hours',
          tests.uid('u-s01'), tests.uid('u-s01'), 'members', '2026-09-01 10:00+00', activity)
  returning id
$$;
create function pg_temp.mark(n text, who text, st text) returns void language sql as $$
  insert into public.attendance (event_id, user_id, status, recorded_by) values (tests.uid(n), tests.uid(who), st, tests.uid('u-s01'))
  on conflict (event_id, user_id) do update set status = excluded.status
$$;
create function pg_temp.total(who text) returns int language sql as $$
  select coalesce(sum(case when kind = 'award' then points else -points end), 0)::int from public.points_entries
   where subject_key = tests.uid(who)
$$;
create function pg_temp.live(who text, src text) returns text language sql as $$
  select coalesce(string_agg(x.category_code || ':' || x.points, ',' order by x.category_code), '') from public.points_entries x
   where x.subject_key = tests.uid(who) and x.source = src and x.kind = 'award'
     and not exists (select 1 from public.points_entries r where r.reverses_id = x.id)
$$;

create function pg_temp.rev(id uuid, reason text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform tests.as_persona('u-officer');
  r := public.points_reverse(id, reason);
  perform tests.reset();
  return r;
end $$;

-- ---------------------------------------------------------------- sheets
select pg_temp.ev('e-sport', 'sports', '2026-12-05 15:00+00') is not null as created;
select pg_temp.mark('e-sport', 'u-s07', 'present');
select pg_temp.mark('e-sport', 'u-s08', 'absent');
select pg_temp.mark('e-sport', 'u-s09', 'excused');
select pg_temp.mark('e-sport', 'x-senior', 'present');
select is(pg_temp.live('u-s07', 'attendance'), 'sports:10', 'present on a sports sheet: 10, unofficial');
select is(pg_temp.total('u-s08'), 0, 'absent gives nothing');
select is(pg_temp.total('u-s09'), 0, 'excused gives nothing');
select is(pg_temp.total('x-senior'), 0, 'a senior is never scored');
select is((select (activity_date, booked_month, cycle, created_by)::text from public.points_entries where subject_key = tests.uid('u-s07')),
          '(2026-12-05,2026-12-01,2,)', 'dated the event, booked in its month, cycle 2, written by the system');
select pg_temp.mark('e-sport', 'u-s07', 'present');
select is((select count(*)::int from public.points_entries where subject_key = tests.uid('u-s07')), 1, 'marking again changes nothing');
select pg_temp.mark('e-sport', 'u-s07', 'absent');
select is(pg_temp.total('u-s07'), 0, 'a change away from present reverses');
select pg_temp.mark('e-sport', 'u-s07', 'present');
select is(pg_temp.total('u-s07'), 10, 'present again awards again');

-- a hand reversal is never given back
select pg_temp.rev((select id from public.points_entries where subject_key = tests.uid('u-s07') and kind = 'award' and source = 'attendance'
                                and not exists (select 1 from public.points_entries r where r.reverses_id = points_entries.id)), 'Left after ten minutes') is not null as reversed;
select pg_temp.mark('e-sport', 'u-s07', 'present');
select is(pg_temp.total('u-s07'), 0, 'the sync never gives back what an officer reversed by hand');

-- activity per event: rehearsal is scored, official ×2; none scores nothing
select pg_temp.ev('e-reh', 'meeting', '2026-12-08 15:00+00', 'rehearsal') is not null as created;
select pg_temp.mark('e-reh', 'u-s05', 'present');
select is(pg_temp.live('u-s05', 'attendance'), 'rehearsal:30', 'a rehearsal: 15 × 2');
select pg_temp.ev('e-none', 'meeting', '2026-12-09 15:00+00') is not null as created;
select pg_temp.mark('e-none', 'u-s05', 'present');
select is(pg_temp.live('u-s05', 'attendance'), 'rehearsal:30', 'an ordinary meeting scores nothing by default');
select is((select public.event_points_activity(tests.uid('e-none')) from (select tests.as_persona('u-s01')) x) ->> 'effective', 'none', 'its effective activity is none');
select tests.reset();
-- the event kind of #106: a rehearsal by kind, with no activity of its own, scores as a rehearsal
select pg_temp.ev('e-reh-kind', 'meeting', '2026-12-09 17:00+00') is not null as created;
update public.events set kind = 'rehearsal' where id = tests.uid('e-reh-kind');
select is((select public.event_points_activity(tests.uid('e-reh-kind')) from (select tests.as_persona('u-s01')) x) ->> 'effective', 'rehearsal', 'a rehearsal by kind scores as a rehearsal');
select tests.reset();
select is((select points from public.points_entries where subject_key = tests.uid('u-s05')), 30, 'one row');

-- a future event: no sheet row is possible yet (the guard), so nothing
select pg_temp.ev('e-future', 'sports', '2026-12-28 15:00+00') is not null as created;
select throws_ok($$ select pg_temp.mark('e-future', 'u-s05', 'present') $$, null, null, 'no sheet before the start');

-- a cancelled event reverses everything
select pg_temp.ev('e-cancel', 'social', '2026-12-10 15:00+00') is not null as created;
select pg_temp.mark('e-cancel', 'u-s06', 'present');
select is(pg_temp.total('u-s06'), 5, 'a social event: informal, 5');
update public.events set status = 'cancelled', cancelled_at = now(), cancelled_reason = 'Rain' where id = tests.uid('e-cancel');
select is(pg_temp.total('u-s06'), 0, 'cancelled: reversed');

-- ---------------------------------------------------------------- minutes: ritual, and they win over the sheet
select pg_temp.ev('e-rit', 'ceremony', '2026-12-12 15:00+00') is not null as created;
select pg_temp.mark('e-rit', 'u-member', 'present');
select is(pg_temp.live('u-member', 'attendance'), 'ritual:60', 'a ceremony sheet scores the ritual, 30 × 2');
insert into public.chapter_minutes (id, chapter_id, number, year, meeting_date, drafted_by, status, event_id)
values (tests.uid('m-1'), 'c0a00000-0000-4000-8000-000000000001', 91, 2026, '2026-12-12', tests.uid('u-officer'), 'draft', tests.uid('e-rit'));
insert into public.minutes_attendance (minutes_id, user_id, grp, status) values
  (tests.uid('m-1'), tests.uid('u-member'), 'member', 'present'),
  (tests.uid('m-1'), tests.uid('u-s08'), 'member', 'present'),
  (tests.uid('m-1'), tests.uid('u-s09'), 'member', 'absent'),
  (tests.uid('m-1'), tests.uid('u-advisor'), 'advisor', 'present');
select is(pg_temp.total('u-s08'), 0, 'draft minutes score nothing');
update public.chapter_minutes set status = 'approved', approved_by = tests.uid('u-s01'), approved_at = now() where id = tests.uid('m-1');
select is(pg_temp.live('u-s08', 'minutes'), 'ritual:60', 'approved minutes: the ritual for a present member');
select is(pg_temp.live('u-member', 'minutes') || '|' || pg_temp.live('u-member', 'attendance'), 'ritual:60|', 'the minutes replace the sheet: never counted twice');
select is(pg_temp.total('u-member'), 60, 'one ritual');
select is(pg_temp.total('u-advisor'), 0, 'an advisor in the minutes scores nothing');
update public.chapter_minutes set status = 'draft', approved_by = null, approved_at = null where id = tests.uid('m-1');
select is(pg_temp.total('u-s08'), 0, 'reopened minutes reverse');
select is(pg_temp.live('u-member', 'attendance'), 'ritual:60', 'and the sheet scores again');

-- ---------------------------------------------------------------- no term: queued, then booked
select pg_temp.ev('e-old', 'sports', '2026-08-20 15:00+00') is not null as created;
select pg_temp.mark('e-old', 'u-s10', 'present');
select pg_temp.mark('e-old', 'u-s07', 'present');
select is((select count(*)::int from public.points_pending_sources where source_ref = tests.uid('e-old')), 1, 'no MC term on the date: queued');
insert into public.office_terms (id, chapter_id, office_code, user_id, starts_on, ends_on, basis, recorded_by, reason, change_id, closed_on, close_reason)
values (tests.uid('t-old'), 'c0a00000-0000-4000-8000-000000000001', 'mc', tests.uid('u-s02'), '2025-09-01', '2026-08-31',
        'admin', tests.uid('u-admin'), 'Fictional earlier term', tests.uid('t-old'), '2026-08-31', 'succeeded');
select is(pg_temp.live('u-s07', 'attendance'), 'sports:10', 'a term recorded later books it');
select is((select term_id from public.points_entries where source_ref = tests.uid('e-old') and subject_key = tests.uid('u-s07')), tests.uid('t-old'), 'in that term');

-- ---------------------------------------------------------------- off: nothing collected
update app.settings set value = 'false' where key = 'points_enabled';
select pg_temp.ev('e-off', 'sports', '2026-12-15 15:00+00') is not null as created;
select pg_temp.mark('e-off', 'u-s09', 'present');
select is(pg_temp.total('u-s09'), 0, 'with the feature off, nothing is collected');

select * from finish();
rollback;
