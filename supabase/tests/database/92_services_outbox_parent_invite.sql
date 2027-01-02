-- The parent invitation of a minor's claim (20260101985900). internal.minor_parent_invite queues it with to_email and no
-- user_id; outbox_claim now hands it to the sender with that address, in bg, with the one-time link; the link stays through
-- a retry or a release and is removed once the row ends. to_email is read for this one template only: a to_email-only row
-- of a member template, or of the same key in another category, is still skipped as no_address, and a row with a user_id
-- never falls back to to_email.
begin;
select plan(22);
select tests.set_now('2027-01-02 09:00:00+00');

delete from public.email_outbox;

create function pg_temp.claim(w text default 'w1') returns jsonb language sql as $$
  select tests.rows_as('service', format('select * from public.outbox_claim(10, %L)', w))
$$;
create function pg_temp.done(p_id uuid, outcome text, err text default null) returns int language sql as $$
  select (tests.rows_as('service', format('select public.outbox_complete(array[%L]::uuid[], %L, %L) as r', p_id, outcome, err)) -> 0 ->> 'r')::int
$$;
create function pg_temp.of_key(j jsonb, k text) returns jsonb language sql as $$
  select e from jsonb_array_elements(j) e where e ->> 'key' = k
$$;

-- A minor member and their person record, then the function the claim calls.
insert into public.person_records (id, import_key, first_name_en, last_name_en, first_name_bg, last_name_bg, member_type, chapter_id,
                                   source, dem_id, email, birth_date, rollout_wave, is_fictional)
values (tests.uid('pi-minor'), 'pi-minor', 'Minor', 'Invite', 'Минор', 'Покана', 'active', 'c0a00000-0000-4000-8000-000000000001',
        'manual', 'PI-MINOR', 'pi-minor@example.org', '2011-03-03', 2, true);
select internal.minor_parent_invite(tests.uid('u-member'), tests.uid('pi-minor'), ' PI-Parent@Example.org ');

create temp table inv on commit drop as
  select o.id, o.user_id, o.to_email::text as to_email, o.params from public.email_outbox o
   where o.key = 'peopleDb.notifications.parentInvite';
select is((select count(*)::int from inv), 1, 'the parent invitation is queued once');
select is((select user_id from inv), null::uuid, 'without a user_id');
select is((select to_email from inv), 'pi-parent@example.org', 'addressed by to_email');

-- Rows the claim must refuse or treat as before.
insert into public.email_outbox (user_id, to_email, category, key, params, mode) values
  (null, 'stranger1@example.org', 'announcements', 'messages.notifications.postPublished', '{"title":{"en":"x","bg":"x"}}', 'immediate'),
  (null, 'stranger2@example.org', 'announcements', 'peopleDb.notifications.parentInvite', '{"link":"/invite/x"}', 'immediate'),
  (null, 'stranger3@example.org', 'account', 'dbCore.notifications.accountSuspended', '{}', 'immediate');
update public.member_private set email = null where user_id = tests.uid('u-s05');
insert into public.email_outbox (user_id, to_email, category, key, params, mode)
values (tests.uid('u-s05'), 'fallback@example.org', 'account', 'peopleDb.notifications.parentInvite', '{"link":"/invite/y"}', 'immediate'),
       (tests.uid('u-officer'), null, 'account', 'peopleDb.notifications.seniorCongrats',
        '{"firstName":{"en":"A","bg":"А"},"link":"/helpdesk?new=1"}', 'immediate');

create temp table c1 on commit drop as select pg_temp.claim() as j;
select is((select jsonb_array_length(j) from c1), 2, 'two rows are claimed: the parent invitation and the member''s notice');
select is((select pg_temp.of_key(j, 'peopleDb.notifications.parentInvite') ->> 'email' from c1), 'pi-parent@example.org',
  'the parent invitation is claimed with its to_email');
select is((select pg_temp.of_key(j, 'peopleDb.notifications.parentInvite') ->> 'language' from c1), 'bg', 'in Bulgarian');
select is((select pg_temp.of_key(j, 'peopleDb.notifications.parentInvite') -> 'user_id' from c1), 'null'::jsonb, 'with no user_id');
select ok((select pg_temp.of_key(j, 'peopleDb.notifications.parentInvite') -> 'params' ->> 'link' from c1) ~ '^/invite/[0-9a-f]{64}$',
  'with the invitation link in params');
select is((select internal.invitation_token_hash(substr(pg_temp.of_key(j, 'peopleDb.notifications.parentInvite') -> 'params' ->> 'link', 9)) from c1),
          (select i.token_hash from public.invitations i where i.id = ((select params from inv) ->> 'invitationId')::uuid),
  'the link''s token is the invitation''s own');
select is((select pg_temp.of_key(j, 'peopleDb.notifications.seniorCongrats') ->> 'email' from c1),
          (select email::text from public.member_private where user_id = tests.uid('u-officer')), 'a member row still takes member_private''s address');

select is((select string_agg(o.to_email::text || ':' || o.state || ':' || o.last_error, ',' order by o.to_email::text collate "C") from public.email_outbox o
            where o.to_email is not null and o.key <> 'peopleDb.notifications.parentInvite' or o.to_email like 'stranger2%'),
  'stranger1@example.org:skipped:no_address,stranger2@example.org:skipped:no_address,stranger3@example.org:skipped:no_address',
  'a to_email-only row of a member template, or of the key in another category, is refused as no_address');
select is((select o.state || ':' || o.last_error from public.email_outbox o where o.user_id = tests.uid('u-s05')), 'skipped:no_address',
  'a member without an address never falls back to to_email');

-- A transient failure and a release keep the link; sent removes it and keeps the rest.
select is(pg_temp.done((select id from inv), 'transient', 'provider_500'), 1, 'a transient failure is recorded');
select ok((select params ? 'link' from public.email_outbox where id = (select id from inv)), 'the link is kept for the retry');
select tests.set_now('2027-01-02 09:02:00+00');
select is((select jsonb_array_length(pg_temp.claim('w2'))), 1, 'the retry is claimed again');
select is(pg_temp.done((select id from inv), 'release'), 1, 'a release (daily cap) is recorded');
select ok((select params ? 'link' from public.email_outbox where id = (select id from inv)), 'the link is kept after a release');
select tests.set_now('2027-01-02 09:10:00+00');
select is((select pg_temp.of_key(pg_temp.claim('w3'), 'peopleDb.notifications.parentInvite') -> 'params' ->> 'link'), (select params ->> 'link' from inv), 'the released row comes back with its link');
select is(pg_temp.done((select id from inv), 'sent'), 1, 'sent is recorded');
select is((select state || ':' || (params ? 'link')::text || ':' || (params ? 'invitationId')::text from public.email_outbox where id = (select id from inv)),
  'sent:false:true', 'once sent the one-time link is gone, the rest of params stays');
select is(pg_temp.done((select id from public.email_outbox where key = 'peopleDb.notifications.seniorCongrats'), 'sent'), 1, 'the member''s notice is sent');
select ok((select params ? 'link' from public.email_outbox where key = 'peopleDb.notifications.seniorCongrats'),
  'a member row keeps its params after sending');

select * from finish();
rollback;
