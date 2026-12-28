-- M2g.8: the moderators are told of a pending post in the app and by e-mail (no preference switches the
-- e-mail off, nobody gets two), and no one else is; the params carry the kind only.
begin;
select plan(9);

select tests.set_now('2026-06-01 12:30:00+00');

create function pg_temp.post(p text, title text) returns uuid language sql as $$
  select (tests.rows_as(p, format('select public.submit_parent_post(%L) as r',
    jsonb_build_object('kind', 'idea', 'title', title, 'body', 'A fictional idea for the parents.'))) -> 0 -> 'r' ->> 'id')::uuid
$$;
create function pg_temp.notified(p_id uuid) returns text[] language sql as $$
  select coalesce(array_agg(m.username::text order by m.username), '{}') from public.notifications n join public.members m on m.user_id = n.user_id
   where n.title ->> 'key' = 'messages.notifications.parentPostPending.title' and n.link ->> 'entityId' = p_id::text
$$;
create function pg_temp.mailed(p text) returns int language sql as $$
  select count(*)::int from public.email_outbox o where o.user_id = tests.uid(p) and o.key = 'messages.notifications.parentPostPending'
$$;

-- the National Secretary switched the e-mail of approvals off: the e-mail is still queued, once
update public.notification_prefs set categories = jsonb_set(categories, '{approvals,email}', 'false')
 where user_id = tests.uid('x-nat-officer');

create temp table ids on commit drop as select pg_temp.post('u-parent', 'Fictional idea') as a;
grant select on ids to public;

select is(pg_temp.notified((select a from ids)),
  (select array_agg(m.username::text order by m.username) from public.members m where m.user_id = any (internal.audience_with_permission('parents.moderate', null))),
  'the in-app notification goes to the moderators and no one else');
select ok(tests.uid('u-admin') = any (internal.audience_with_permission('parents.moderate', null)) and tests.uid('x-nat-officer') = any (internal.audience_with_permission('parents.moderate', null)),
  'the moderators are the National Representative, the National Secretary and the system administrator');
select is(pg_temp.mailed('u-admin'), 1, 'the system administrator gets one e-mail');
select is(pg_temp.mailed('x-nat-officer'), 1, 'the National Secretary gets one e-mail although the e-mail of approvals is off');
select is(pg_temp.mailed('u-advisor'), 0, 'a Chairman gets no e-mail');
select is(pg_temp.mailed('u-parent'), 0, 'the author gets no e-mail');
select is((select title -> 'params' from public.notifications where title ->> 'key' = 'messages.notifications.parentPostPending.title' limit 1),
  '{"kind": {"bg": "идея", "en": "idea"}}'::jsonb, 'the params carry the kind only: no name, title or body');
select is((select count(*)::int from public.email_outbox where key = 'messages.notifications.parentPostPending' and params::text like '%Fictional idea%'), 0, 'no e-mail carries the title');
select is(internal.audit_verify(), null, 'the audit chain verifies');

select * from finish();
rollback;
