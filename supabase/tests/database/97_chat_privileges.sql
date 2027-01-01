-- M2h.1 (hardening 2026-12-29): privileges of the chat objects. No direct read or write of a chat table except the
-- blocker's own user_blocks rows; every public chat function is a definer with a pinned search_path, executable by
-- authenticated and never by anon; the internal helpers by nobody; the audit codes are registered.
begin;
select plan(14);
select tests.set_now('2026-12-24 09:00:00+00');

select is_empty($$ select t from unnest(array['messages', 'message_reports', 'group_mutes', 'conversation_participants',
    'conversations', 'chat_users']) t
  where has_table_privilege('authenticated', 'public.' || t, 'select') or has_table_privilege('authenticated', 'public.' || t, 'insert')
     or has_table_privilege('authenticated', 'public.' || t, 'update') or has_table_privilege('authenticated', 'public.' || t, 'delete')
     or has_table_privilege('anon', 'public.' || t, 'select') or has_table_privilege('anon', 'public.' || t, 'insert')
     or has_table_privilege('anon', 'public.' || t, 'update') or has_table_privilege('anon', 'public.' || t, 'delete') $$,
  'anon and authenticated have no select, insert, update or delete on the chat tables');
select ok(not has_table_privilege('anon', 'public.user_blocks', 'select'), 'anon reads no block');
select ok(not has_table_privilege('authenticated', 'public.user_blocks', 'insert')
          and not has_table_privilege('authenticated', 'public.user_blocks', 'update')
          and not has_table_privilege('authenticated', 'public.user_blocks', 'delete'), 'blocks are written only through block_user and unblock_user');
select is_empty($$ select t from unnest(array['conversations', 'conversation_participants', 'messages', 'user_blocks', 'group_mutes',
    'message_reports', 'chat_users']) t
  join pg_class c on c.oid = ('public.' || t)::regclass where not (c.relrowsecurity and c.relforcerowsecurity) $$,
  'RLS is enabled and forced on every chat table');
select is_empty($$ select t from unnest(array['conversations', 'conversation_participants', 'messages', 'message_reports']) t
  where obj_description(('public.' || t)::regclass) not like 'PII+MINORS%' $$, 'the conversation tables are marked PII+MINORS');

-- the select policy on user_blocks shows only the blocker's own rows
select tests.rows_as('u-member', 'select public.chat_ack_notice()');
select tests.rows_as('u-s05', 'select public.chat_ack_notice()');
select tests.rows_as('u-s05', format('select public.block_user(%L)', tests.uid('u-member')));
select tests.rows_as('u-advisor', format('select public.block_user(%L)', tests.uid('u-s05')));
select is((select jsonb_agg(x ->> 'blocked_id') from jsonb_array_elements(tests.rows_as('u-s05', 'select blocker_id, blocked_id from public.user_blocks')) x),
  jsonb_build_array(tests.uid('u-member')::text), 'the blocker sees exactly the own block');
select is(jsonb_array_length(tests.rows_as('u-member', 'select * from public.user_blocks')), 0, 'the blocked person sees nothing');
select is(jsonb_array_length(tests.rows_as('u-admin', 'select * from public.user_blocks')), 0, 'nor does a system administrator');
update public.members set status = 'suspended' where user_id = tests.uid('u-s05');
select is(jsonb_array_length(tests.rows_as('u-s05', 'select * from public.user_blocks')), 0, 'a suspended blocker reads none');
update public.members set status = 'active' where user_id = tests.uid('u-s05');

-- functions
create temp table chat_public (f regprocedure);
insert into chat_public values
  ('public.chat_people(text)'), ('public.chat_ack_notice()'), ('public.chat_state()'), ('public.list_conversations()'),
  ('public.start_direct(uuid, uuid)'), ('public.send_message(uuid, text, uuid)'), ('public.get_conversation(uuid, bigint, int)'),
  ('public.mark_conversation_read(uuid, bigint)'), ('public.block_user(uuid)'), ('public.unblock_user(uuid)'),
  ('public.list_blocks()'), ('public.group_members(uuid)'),
  ('public.report_conversation(uuid, bigint, text, text, uuid)'), ('public.reports_list(text)'),
  ('public.report_read_conversation(uuid, bigint, int)'), ('public.report_close(uuid, text, text, uuid)'),
  ('public.hide_message(bigint, text, uuid)'), ('public.unhide_message(bigint, uuid)'),
  ('public.mute_member(uuid, uuid, int, text, uuid)'), ('public.unmute_member(uuid, uuid, uuid)');
select is_empty($$
  select f::text from chat_public c join pg_proc p on p.oid = c.f
   where not p.prosecdef or not coalesce(array_to_string(p.proconfig, ',') like '%search_path=""%', false)
$$, 'every public chat function is security definer with a pinned search_path');
select is_empty($$
  select f::text from chat_public where has_function_privilege('anon', f, 'execute') or not has_function_privilege('authenticated', f, 'execute')
$$, 'anon executes none of them; authenticated executes each');

create temp table chat_internal (f regprocedure);
insert into chat_internal values
  ('internal.messages_guard()'), ('internal.chat_office_holder(uuid)'), ('internal.chat_group_member(text, uuid, uuid)'),
  ('internal.chat_can_moderate(text, uuid, uuid)'), ('internal.chat_can_read(uuid, uuid)'), ('internal.chat_chapter_group()'),
  ('internal.chat_caller()'), ('internal.chat_notice_acked(uuid)'), ('internal.chat_message_json(public.messages, uuid, boolean)'),
  ('internal.chat_conversation_json(public.conversations, uuid)'), ('internal.chat_may_start(uuid, uuid)'),
  ('internal.chat_groups_for(uuid)'), ('internal.chat_conversations_for(uuid)'), ('internal.chat_notify_message(uuid, uuid)'),
  ('internal.chat_report_json(public.message_reports, uuid)'), ('internal.chat_require_reviewer(uuid)'),
  ('internal.chat_notify_reviewers(public.message_reports)'), ('internal.chat_moderated_message(bigint, uuid)'),
  ('internal.chat_moderated_group(uuid, uuid)'), ('internal.messages_purge(int)');
select is_empty($$
  select f::text from chat_internal
   where has_function_privilege('public', f, 'execute') or has_function_privilege('anon', f, 'execute')
      or has_function_privilege('authenticated', f, 'execute')
$$, 'no internal chat function is executable by public, anon or authenticated');
select is_empty($$
  select f::text from chat_internal c join pg_proc p on p.oid = c.f
   where p.prorettype <> 'trigger'::regtype
     and (not p.prosecdef or not coalesce(array_to_string(p.proconfig, ',') like '%search_path=""%', false))
$$, 'and each (but the trigger function) is a definer with a pinned search_path');
select is((select count(*)::int from app.audit_actions where code in ('chat.conversation_reported', 'chat.report_read', 'chat.report_closed',
  'chat.message_hidden', 'chat.message_unhidden', 'chat.member_muted', 'chat.member_unmuted')), 7, 'the seven chat audit codes are registered');

select * from finish();
rollback;
