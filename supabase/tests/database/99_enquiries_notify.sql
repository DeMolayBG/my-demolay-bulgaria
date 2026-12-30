-- M5.1: who is told about an enquiry, what the notification and e-mail say, the reminder after 7 days and the purge at
-- 12 months. Fictional data only; everything rolls back.
begin;
select plan(20);
select tests.set_now('2027-01-10 10:00:00+00');
delete from public.enquiries;
delete from public.notifications;
delete from public.email_outbox;

create function pg_temp.submit(n int, p_chapter text) returns void language plpgsql as $$
begin
  perform tests.as_persona('service');
  perform public.service_enquiry_submit(jsonb_strip_nulls(jsonb_build_object(
    'enquirer', 'parent', 'chapterId', p_chapter, 'firstName', 'Zornitsa', 'lastName', 'Exampleova',
    'email', 'z' || n || '@example.org', 'phone', '+359 000 000 777', 'message', 'My son is interested.',
    'locale', 'bg', 'privacyAccepted', true)), encode(sha256(n::text::bytea), 'hex'));
  perform tests.reset();
end $$;

-- The people told with a key, as persona keys.
create function pg_temp.told(p_key text) returns text[] language sql as $$
  select coalesce(array_agg(k order by k), '{}') from unnest(array['u-s12', 'u-advisor', 'x-ch2-chairman', 'x-nat-officer', 'u-admin', 't-exec']) k
   where exists (select 1 from public.notifications n where n.user_id = tests.uid(k) and n.title ->> 'key' = p_key || '.title')
$$;
create function pg_temp.clear() returns void language sql as $$
  delete from public.notifications; delete from public.email_outbox; delete from public.enquiries;
$$;

insert into auth.users (id, email) values (tests.uid('t-exec'), 't-exec@example.org');
insert into public.members (user_id, username, first_name_en, first_name_bg, last_name_en, last_name_bg, display_name_en, display_name_bg,
                            member_type, status, chapter_id, is_fictional, language)
values (tests.uid('t-exec'), 't-exec', 'Exec', 'Изп', 'Test', 'Тест', 'Exec Test', 'Изп Тест', 'advisor', 'active',
        'c0a00000-0000-4000-8000-000000000003', true, 'en');
alter table public.role_assignments disable trigger require_audit;
insert into public.role_assignments (user_id, role, scope_level, chapter_ids, source, reason)
values (tests.uid('t-exec'), 'exec_director', 'national', null, 'manual', 'test executive officer');

-- Who is told ------------------------------------------------------------------------------------------------------
select pg_temp.submit(1, 'c0a00000-0000-4000-8000-000000000001');
select is(pg_temp.told('enquiriesDb.notifications.received'), array['t-exec', 'u-advisor', 'u-s12', 'x-nat-officer'],
  'the Chairmen of the chapter, the Executive Officer and the National Secretary, not the system administrator');
select is((select array[count(*), count(distinct user_id)]::int[] from public.notifications), array[4, 4], 'each once');
select is((select array_agg(distinct (category, key, mode)::text) from public.email_outbox),
  array['(approvals,enquiriesDb.notifications.received,immediate)'], 'by e-mail too, in the approvals category');
select is((select count(*)::int from public.email_outbox), 4, 'one e-mail each');
select is((select params -> 'chapter' ->> 'en' from public.email_outbox limit 1), 'Sveta Sofia Chapter', 'it says which chapter');
select ok((select bool_and(n.link ->> 'to' = '/enquiries/' || e.id and n.link ->> 'entityType' = 'enquiry') from public.notifications n, public.enquiries e),
  'and links to the enquiry');
select is_empty($$
  select 1 from (select title::text || body::text || link::text as t from public.notifications
                 union all select key || params::text from public.email_outbox) x
   where x.t ~* 'zornitsa|exampleova|example\.org|\+359|interested' $$, 'no notification or e-mail holds a name, a contact or the message');

select pg_temp.clear();
select pg_temp.submit(2, null);
select is(pg_temp.told('enquiriesDb.notifications.receivedNoChapter'), array['t-exec', 'x-nat-officer'], 'without a chapter: the national office only');
select is((select distinct params from public.email_outbox), '{}'::jsonb, 'with no chapter named');

select pg_temp.clear();
select pg_temp.submit(3, 'c0a00000-0000-4000-8000-000000000003');
select is(pg_temp.told('enquiriesDb.notifications.received'), array['t-exec', 'x-nat-officer'], 'a chapter with no Chairman is still seen nationally');

-- The reminder -----------------------------------------------------------------------------------------------------
select pg_temp.clear();
select pg_temp.submit(7, 'c0a00000-0000-4000-8000-000000000001');
select pg_temp.submit(8, 'c0a00000-0000-4000-8000-000000000002');
update public.enquiries set status = 'answered' where email = 'z8@example.org';
select tests.set_now('2027-01-17 09:59:59+00');
select is(tests.rows_as('service', 'select public.service_enquiries_daily() as r') -> 0 -> 'r', '{"purged":0,"reminded":0}'::jsonb,
  'nothing before 7 days');
select tests.set_now('2027-01-17 10:00:00+00');
select is(tests.rows_as('service', 'select public.service_enquiries_daily() as r') -> 0 -> 'r', '{"purged":0,"reminded":1}'::jsonb,
  'after 7 days the one still new is reminded');
select is(pg_temp.told('enquiriesDb.notifications.reminder'), array['t-exec', 'u-advisor', 'u-s12', 'x-nat-officer'], 'to the same people');
select tests.set_now('2027-02-20 10:00:00+00');
select is(tests.rows_as('service', 'select public.service_enquiries_daily() as r') -> 0 -> 'r', '{"purged":0,"reminded":0}'::jsonb,
  'only once');

-- The purge --------------------------------------------------------------------------------------------------------
select tests.set_now('2028-01-10 09:59:59.999+00');
select is(tests.rows_as('service', 'select public.service_enquiries_daily() as r') -> 0 -> 'r' ->> 'purged', '0',
  'nothing is deleted before 12 months');
select tests.set_now('2028-01-10 10:00:00+00');
select is(tests.rows_as('service', 'select public.service_enquiries_daily() as r') -> 0 -> 'r' ->> 'purged', '2',
  'at exactly 12 months every status is deleted');
select is((select count(*)::int from public.enquiries), 0, 'the rows are gone');

-- Nobody else can be told: the system administrator is
select pg_temp.clear();
update public.role_assignments set ended_at = internal.now() where role in ('exec_director', 'nat_sec');
select pg_temp.submit(4, 'c0a00000-0000-4000-8000-000000000003');
select is(pg_temp.told('enquiriesDb.notifications.received'), array['u-admin'], 'with nobody else the system administrator is told');
select pg_temp.clear();
select pg_temp.submit(5, null);
select is(pg_temp.told('enquiriesDb.notifications.receivedNoChapter'), array['u-admin'], 'also without a chapter');
select pg_temp.clear();
select pg_temp.submit(6, 'c0a00000-0000-4000-8000-000000000001');
select is(pg_temp.told('enquiriesDb.notifications.received'), array['u-advisor', 'u-s12'], 'but not while a Chairman can be');

select * from finish();
rollback;
