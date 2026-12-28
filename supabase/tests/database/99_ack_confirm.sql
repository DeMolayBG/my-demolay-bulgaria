-- M2j.1: read confirmations. Readers confirm once; counts for every reader, names for the author and the publishers of
-- the audience only; the export is audited; the scheduled job sends one reminder per pending reader.
-- Fictional subjects only; every call is rolled back with the transaction.
begin;
select plan(29);
select tests.set_now('2026-06-01T09:00:00Z');

create function pg_temp.inp(p_title text) returns text language sql as $$
  select jsonb_build_object(
    'translations', jsonb_build_object(
      'en', jsonb_build_object('title', p_title, 'summary', 'Short', 'body', 'Body text'),
      'bg', jsonb_build_object('title', p_title || ' (bg)', 'summary', 'Кратко', 'body', 'Текст')),
    'audience', jsonb_build_object('scope', 'chapter', 'chapterIds', '["c0a00000-0000-4000-8000-000000000001"]'::jsonb, 'visibility', 'all_members'),
    'pinned', false, 'attachments', '[]'::jsonb, 'relatedIds', '[]'::jsonb, 'photos', '[]'::jsonb, 'publicMirror', false)::text $$;
create function pg_temp.mk(p_title text, p_ack boolean) returns text language plpgsql as $$
declare v_id text;
begin
  v_id := tests.rows_as('u-s12', format('select public.create_post(%L::jsonb) as r', pg_temp.inp(p_title))) -> 0 -> 'r' ->> 'id';
  if p_ack then
    perform tests.rows_as('u-s12', format('select public.post_set_engagement(%L::uuid, false, true, 3)', v_id));
  end if;
  perform tests.rows_as('u-s12', format('select public.publish_post(%L::uuid)', v_id));
  return v_id;
end $$;
create function pg_temp.status(p text, p_id text) returns jsonb language sql as $$
  select tests.rows_as(p, format('select public.post_ack_status(%L::uuid) as r', p_id)) -> 0 -> 'r' $$;
create function pg_temp.ack(p text, p_id text) returns jsonb language sql as $$
  select tests.rows_as(p, format('select public.post_ack(%L::uuid) as r', p_id)) -> 0 -> 'r' $$;

create temp table p as select pg_temp.mk('Please confirm', true) as a, pg_temp.mk('No confirmation', false) as b;
select is((select ack_reminder_at from public.posts where id = (select a from p)::uuid), '2026-06-04T09:00:00Z'::timestamptz, 'publishing starts the reminder clock (3 days)');
select is(tests.rows_as('u-member', format('select public.get_post(%L::uuid) as r', (select a from p))) -> 0 -> 'r' ->> 'ackRequired', 'true', 'the reader sees that a confirmation is asked');

-- ---- confirming -----------------------------------------------------------------------------------------------
select ok(pg_temp.ack('u-member', (select a from p)) ->> 'ackedAt' is not null, 'a member confirms');
select tests.set_now('2026-06-01T10:00:00Z');
select is(pg_temp.ack('u-member', (select a from p)) ->> 'ackedAt', '2026-06-01T09:00:00.000Z', 'a second confirmation keeps the first time');
select ok(pg_temp.ack('u-s08', (select a from p)) ->> 'ackedAt' is not null, 'a minor member confirms');
select ok(pg_temp.ack('x-senior', (select a from p)) ->> 'ackedAt' is not null, 'a senior confirms');
select ok(tests.throws_code('u-member', format('select public.post_ack(%L::uuid)', (select b from p)), 'PT409', 'engagementDb.errors.ackNotAsked'), 'a post that asks nothing cannot be confirmed');
select ok(tests.throws_code('u-p01', format('select public.post_ack(%L::uuid)', (select a from p)), 'PT404'), 'a member of another chapter cannot see it');
select ok(tests.throws_code('anon', format('select public.post_ack(%L::uuid)', (select a from p)), '42501'), 'anon cannot confirm');
select ok(tests.throws_code('u-s10', format('select public.post_ack(%L::uuid)', (select a from p)), 'PT403'), 'a suspended member cannot confirm');
select ok(tests.throws_code('u-member', 'insert into public.post_acks (post_id, user_id) values (gen_random_uuid(), auth.uid())', '42501'), 'nobody writes the table directly');

-- ---- who sees what --------------------------------------------------------------------------------------------
select is(pg_temp.status('u-member', (select a from p)) ->> 'named', 'false', 'a reader gets the counts only');
select is(pg_temp.status('u-member', (select a from p)) -> 'pendingList', 'null'::jsonb, 'and no names');
select is(pg_temp.status('u-member', (select a from p)) ->> 'acked', '3', 'three confirmed');
select is(pg_temp.status('u-officer', (select a from p)) ->> 'named', 'false', 'the Scribe (not a publisher) gets the counts only');
select is(pg_temp.status('u-s12', (select a from p)) ->> 'named', 'true', 'the author sees the names');
select is(pg_temp.status('u-s01', (select a from p)) ->> 'named', 'true', 'the Master Councilor (a publisher of the chapter) sees them');
select is(pg_temp.status('u-admin', (select a from p)) ->> 'named', 'true', 'the system administrator sees them');
select is(jsonb_array_length(pg_temp.status('u-s12', (select a from p)) -> 'ackedList'), 3, 'the confirmed list has three people');
select ok(not (pg_temp.status('u-s12', (select a from p)) -> 'pendingList' @> jsonb_build_array(jsonb_build_object('userId', tests.uid('u-member')))), 'a confirmed reader is not pending');
select ok(not (pg_temp.status('u-s12', (select a from p)) -> 'pendingList' @> jsonb_build_array(jsonb_build_object('userId', tests.uid('u-par1')))), 'parents are not asked to confirm');
select ok(pg_temp.status('u-s12', (select a from p))::text !~ '(@example|\+359)', 'the lists carry no contact data');

-- ---- export and the home card ---------------------------------------------------------------------------------
select ok(tests.throws_code('u-member', format('select public.post_ack_export(%L::uuid)', (select a from p)), 'PT403'), 'a member cannot export');
select is(jsonb_array_length(tests.rows_as('u-s12', format('select public.post_ack_export(%L::uuid) as r', (select a from p))) -> 0 -> 'r' -> 'ackedList'), 3, 'the Chairman exports the lists');
select is((select count(*)::int from public.audit_log where action = 'post.acks_exported' and entity_id = (select a from p)), 1, 'the export is audited');
select ok(tests.rows_as('u-s07', 'select public.my_pending_acks() as r') -> 0 -> 'r' @> jsonb_build_array(jsonb_build_object('postId', (select a from p))), 'a reader who has not confirmed sees it on the home card');

-- ---- the reminder ---------------------------------------------------------------------------------------------
select tests.set_now('2026-06-04T09:05:00Z');
select is(tests.rows_as('service', 'select public.service_ack_reminders() as r') -> 0 -> 'r' ->> 'posts', '1', 'the job reminds about the one due post');
select is(tests.rows_as('service', 'select public.service_ack_reminders() as r') -> 0 -> 'r' ->> 'posts', '0', 'and never twice');
-- the reminder went to the pending reader, not to those who confirmed
select is((select string_agg(case when tests.notified(tests.uid(x), 'messages.notifications.ackReminder') then x || '+' else x || '-' end, ',' order by x)
             from unnest(array['u-member', 'u-s07']) x), 'u-member-,u-s07+', 'the reminder reaches the pending reader only');

select * from finish();
rollback;
