-- M5.9: the view public_events, which anon reads: its exact columns, approved events only, from today on in Sofia, and
-- nothing else newly readable. The view reads the real clock, so the rows are dated from it. Everything rolls back.
begin;
select plan(9);

select is((select array_agg(column_name::text order by ordinal_position) from information_schema.columns
            where table_schema = 'public' and table_name = 'public_events'),
  array['id', 'title_en', 'title_bg', 'starts_at', 'ends_at', 'date_precision', 'city_en', 'city_bg', 'chapter_id', 'scope',
        'obligatory_day', 'cancelled'],
  'public_events exposes exactly the columns of publicEventRowSchema');
select ok((select 'security_barrier=true' = any (reloptions) from pg_class where oid = 'public.public_events'::regclass),
  'it is a security barrier view');
select ok(has_table_privilege('anon', 'public.public_events', 'select')
          and not has_table_privilege('anon', 'public.public_events', 'insert, update, delete'), 'anon reads it and writes nothing');
select set_eq($$ select distinct table_name::text from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public' $$,
  $$ values ('public_chapters'), ('public_posts'), ('public_events'), ('consent_documents') $$,
  'anon reads what it read before and public_events, nothing else');
select ok(tests.throws_code('anon', 'select id from public.events', '42501'), 'anon cannot read events itself');

-- Rows at noon Sofia time of a day counted from today. No commit, so the audit guard of events does not run.
create function pg_temp.ev(n int, days int, approved boolean default true, prec text default 'exact') returns void language sql as $$
  insert into public.events (id, status, scope, chapter_id, category, kind, title_en, title_bg, starts_at, ends_at, date_precision,
                             organizer_id, created_by, published_at, public_approved_by, public_approved_at, public_city_en, public_city_bg)
  select ('e2990000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'published', 'national', null, 'ceremony', 'public_ceremony',
         'T', 'Т', s.at, s.at + interval '1 hour', prec, tests.uid('u-s12'), tests.uid('u-s12'), now(),
         case when approved then tests.uid('u-s12') end, case when approved then now() end, 'Sofia', 'София'
    from (select (((now() at time zone 'Europe/Sofia')::date + days) + time '00:00') at time zone 'Europe/Sofia' as at) s
$$;
create function pg_temp.shown() returns text language sql as $$
  select coalesce(string_agg(right(i ->> 'id', 1), '' order by i ->> 'id'), '')
    from jsonb_array_elements(tests.rows_as('anon', 'select id from public.public_events where id::text like ''e2990000-%''')) i
$$;
select pg_temp.ev(1, 10);
select pg_temp.ev(2, 0);              -- earlier today: its date has not passed
select pg_temp.ev(3, -1);             -- yesterday
select pg_temp.ev(4, 10, false);      -- not approved
select is(pg_temp.shown(), '12', 'approved events from today on, and no others');

-- known only to the month: the first day of this month stays, the last day of the month before does not
select pg_temp.ev(5, (date_trunc('month', now() at time zone 'Europe/Sofia')::date - (now() at time zone 'Europe/Sofia')::date), true, 'month');
select pg_temp.ev(6, (date_trunc('month', now() at time zone 'Europe/Sofia')::date - (now() at time zone 'Europe/Sofia')::date - 1), true, 'month');
select is(pg_temp.shown(), '125', 'a month-only date stays until its month has passed');
select is(tests.rows_as('anon', 'select city_en, city_bg, scope, chapter_id, cancelled from public.public_events where id = ''e2990000-0000-4000-8000-000000000001'''),
  '[{"city_en":"Sofia","city_bg":"София","scope":"national","chapter_id":null,"cancelled":false}]'::jsonb, 'the row as the site reads it');

-- an evening event: the site gets its day, never its hour
select pg_temp.ev(7, 10);
update public.events set starts_at = starts_at + interval '18 hours 30 minutes', ends_at = ends_at + interval '20 hours',
       public_approved_by = tests.uid('u-s12'), public_approved_at = now() where id = 'e2990000-0000-4000-8000-000000000007';
update public.events set public_approved_by = tests.uid('u-s12'), public_approved_at = now() where id = 'e2990000-0000-4000-8000-000000000007';
select is((select array[to_char(v.starts_at at time zone 'Europe/Sofia', 'HH24:MI:SS'), to_char(v.ends_at at time zone 'Europe/Sofia', 'HH24:MI:SS'),
                        ((v.starts_at at time zone 'Europe/Sofia')::date = (e.starts_at at time zone 'Europe/Sofia')::date)::text]
             from public.public_events v join public.events e using (id) where v.id = 'e2990000-0000-4000-8000-000000000007'),
  array['00:00:00', '00:00:00', 'true'], 'the hour of an event is not given out');

select * from finish();
rollback;
