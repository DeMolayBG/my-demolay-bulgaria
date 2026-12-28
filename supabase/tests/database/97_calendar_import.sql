-- M2h.5: service_calendar_import. A non-sysadmin actor is refused; rows are created, a rerun is unchanged, a changed source
-- updates (not editedInApp), an event edited in the app is skipped; an invalid row is rejected with its line and the batch
-- continues; whole-day and timed rows get Europe/Sofia times; a placeholder sets needs_details; no notification, no RSVP;
-- one calendar.imported audit row per call without a title.
begin;
select plan(22);
select tests.set_now('2026-08-20 09:00:00+00');

create function pg_temp.row(line int, key text, title text, chapter text default 'CH-01', start_time text default null,
                            hash text default null, needs boolean default false, day text default '2026-09-15') returns jsonb
language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('line', line, 'key', key, 'sourceHash', coalesce(hash, encode(sha256(convert_to(key || title, 'UTF8')), 'hex')),
    'scope', case when chapter is null then 'national' else 'chapter' end, 'chapterCode', chapter, 'category', 'meeting',
    'titleBg', title, 'titleEn', '', 'descriptionBg', '', 'descriptionEn', '', 'date', day, 'startTime', start_time,
    'status', 'published', 'needsDetails', needs))
$$;
create function pg_temp.import(actor text, rows jsonb) returns jsonb language sql as $$
  select public.service_calendar_import(tests.uid(actor), rows)
$$;
create function pg_temp.err(q text) returns text language plpgsql as $$
declare v_state text; v_msg text;
begin
  execute q;
  return 'no error';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
  return v_state || '|' || v_msg;
end $$;
create temp table audit_mark as select coalesce(max(seq), 0) as seq from public.audit_log;
create temp table notif_mark as select count(*) as n from public.notifications;
create temp table rsvp_mark as select count(*) as n from public.rsvps;
create temp table result (k text primary key, v jsonb);

select is(pg_temp.err($$select pg_temp.import('u-member', '[]'::jsonb)$$), 'PT403|dbCore.errors.forbidden', 'a member who is not a system administrator is refused');

insert into result values ('first', pg_temp.import('u-admin', jsonb_build_array(
  pg_temp.row(2, repeat('a', 32), 'Измислена среща', 'CH-01', '18:30'),
  pg_temp.row(3, repeat('b', 32), 'Измислен национален ден', null),
  pg_temp.row(4, repeat('c', 32), 'Неизвестна обител', 'ZZ-99'),
  pg_temp.row(5, repeat('d', 32), 'Измислено място за попълване', 'CH-02', null, null, true),
  pg_temp.row(6, 'short', 'Лош ключ'))));
select is((select v -> 'created' from result where k = 'first'), '3'::jsonb, 'three rows are created');
select is((select v -> 'rejected' from result where k = 'first'),
  '[{"line": 4, "key": "calendarDb.errors.unknownChapter"}, {"line": 6, "key": "calendarDb.errors.invalidRow"}]'::jsonb,
  'invalid rows are rejected with their line and key, and the batch continues');
select is((select starts_at from public.events where import_key = 'cal:' || repeat('a', 32)), timestamptz '2026-09-15 18:30+03', 'a time in the note is the start, in Sofia time');
select is((select ends_at - starts_at from public.events where import_key = 'cal:' || repeat('a', 32)), interval '2 hours', 'and the event lasts two hours');
select is((select (starts_at, ends_at) from public.events where import_key = 'cal:' || repeat('b', 32)),
  (timestamptz '2026-09-15 00:00+03', timestamptz '2026-09-15 23:59+03'), 'a row without a time is a whole day in Sofia');
select is((select scope || ':' || coalesce(chapter_id::text, '-') from public.events where import_key = 'cal:' || repeat('b', 32)), 'national:-', 'an empty chapter code gives a national event');
select is((select needs_details from public.events where import_key = 'cal:' || repeat('d', 32)), true, 'a placeholder sets needs_details');
select is((select organizer_id = tests.uid('u-admin') and created_by = tests.uid('u-admin') and status = 'published' and published_at is not null
             from public.events where import_key = 'cal:' || repeat('a', 32)), true, 'the actor organizes a published event');
select is((select count(*)::int from public.audit_log where seq > (select seq from audit_mark) and action = 'event.imported'), 3, 'one event.imported row per created event');
select is((select count(*)::int from public.audit_log where seq > (select seq from audit_mark) and action = 'calendar.imported'), 1, 'one calendar.imported row per call');
select ok((select bool_and(metadata::text not like '%Измислен%' and summary::text not like '%Измислен%') from public.audit_log
            where seq > (select seq from audit_mark) and action = 'calendar.imported'), 'the call row holds counts, never a title');

-- rerun: unchanged
insert into result values ('second', pg_temp.import('u-admin', jsonb_build_array(
  pg_temp.row(2, repeat('a', 32), 'Измислена среща', 'CH-01', '18:30'),
  pg_temp.row(3, repeat('b', 32), 'Измислен национален ден', null))));
select is((select v - 'rejected' from result where k = 'second'), '{"created": 0, "updated": 0, "unchanged": 2, "editedInApp": 0}'::jsonb, 'a rerun changes nothing');

-- changed source, twice: updated both times, never editedInApp
select tests.set_now('2026-08-21 09:00:00+00');
insert into result values ('third', pg_temp.import('u-admin', jsonb_build_array(pg_temp.row(2, repeat('a', 32), 'Измислена среща (нов час)', 'CH-01', '19:00'))));
select is((select v -> 'updated' from result where k = 'third'), '1'::jsonb, 'a changed source updates the event');
select tests.set_now('2026-08-22 09:00:00+00');
insert into result values ('fourth', pg_temp.import('u-admin', jsonb_build_array(pg_temp.row(2, repeat('a', 32), 'Измислена среща (трети вариант)', 'CH-01', '19:30'))));
select is((select v - 'rejected' from result where k = 'fourth'), '{"created": 0, "updated": 1, "unchanged": 0, "editedInApp": 0}'::jsonb, 'a second change updates again, not editedInApp');
select is((select count(*)::int from public.events where import_key = 'cal:' || repeat('a', 32)), 1, 'the key never duplicates the event');

-- edited in the app afterwards: skipped
select tests.set_now('2026-08-23 09:00:00+00');
update public.events set title_bg = 'Променено в приложението' where import_key = 'cal:' || repeat('b', 32);
insert into result values ('fifth', pg_temp.import('u-admin', jsonb_build_array(pg_temp.row(3, repeat('b', 32), 'Измислен национален ден (нов)', null))));
select is((select v -> 'editedInApp' from result where k = 'fifth'), '1'::jsonb, 'an event edited in the app is skipped and counted');
select is((select title_bg from public.events where import_key = 'cal:' || repeat('b', 32)), 'Променено в приложението', 'and keeps the app''s edit');

-- a placeholder an officer filled is not reset
update public.events set needs_details = false, imported_at = updated_at where import_key = 'cal:' || repeat('d', 32);
select tests.set_now('2026-08-24 09:00:00+00');
insert into result values ('sixth', pg_temp.import('u-admin', jsonb_build_array(pg_temp.row(5, repeat('d', 32), 'Измислено място за попълване', 'CH-02', null, repeat('e', 64), true))));
select is((select v -> 'editedInApp' from result where k = 'sixth'), '1'::jsonb, 'a filled placeholder counts as edited in the app');

-- an unreadable date
insert into result values ('seventh', pg_temp.import('u-admin', jsonb_build_array(
  pg_temp.row(7, repeat('a', 32), 'x', 'CH-01', '20:00', null, false, 'not-a-date'))));
select is((select v -> 'rejected' -> 0 ->> 'key' from result where k = 'seventh'), 'calendarDb.errors.invalidRow', 'an unreadable date is rejected');

select is((select count(*) from public.notifications) - (select n from notif_mark), 0::bigint, 'no notification is produced');
select is((select count(*) from public.rsvps) - (select n from rsvp_mark), 0::bigint, 'no RSVP is produced');

select * from finish();
rollback;
