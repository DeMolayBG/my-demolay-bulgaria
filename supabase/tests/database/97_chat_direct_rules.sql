-- M2h.1: privileges, the rule table of start_direct, sending, blocks, limits, the read pointer and the
-- new-message notification. Personas: u-member (ch-1, a minor), u-s05 (ch-1), u-advisor (ch-1 Chairman),
-- u-p03 (ch-2; its office is ended below so it is a plain member), x-ch2-chairman (ch-2 advisor),
-- u-parent (parent of u-member), u-admin (system administrator), u-s10 (suspended).
begin;
select plan(41);
select tests.set_now('2026-12-24 09:00:00+00');

create function pg_temp.err(p text, q text) returns text language plpgsql as $$
declare v_state text; v_msg text;
begin
  perform tests.as_persona(p);
  begin
    execute q;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    perform tests.reset();
    return v_state || '|' || v_msg;
  end;
  perform tests.reset();
  return 'no error';
end $$;
create function pg_temp.call(p text, q text) returns jsonb language sql as $$
  select tests.rows_as(p, 'select ' || q || ' as r') -> 0 -> 'r'
$$;
create function pg_temp.start(p text, target text) returns text language sql as $$
  select pg_temp.err(p, format('select public.start_direct(%L)', tests.uid(target)))
$$;

-- privileges
select is_empty($$ select t from unnest(array['messages', 'message_reports', 'group_mutes', 'conversation_participants',
    'conversations', 'chat_users']) t
  where has_table_privilege('authenticated', 'public.' || t, 'select') or has_table_privilege('authenticated', 'public.' || t, 'insert')
     or has_table_privilege('authenticated', 'public.' || t, 'update') or has_table_privilege('authenticated', 'public.' || t, 'delete')
     or has_table_privilege('anon', 'public.' || t, 'select') $$,
  'authenticated and anon read and write none of the chat tables');
select ok(not has_table_privilege('authenticated', 'public.user_blocks', 'insert'), 'user_blocks takes no direct insert');
select ok(not has_function_privilege('anon', 'public.send_message(uuid, text, uuid)', 'execute'), 'anon cannot send');
select ok(not has_function_privilege('authenticated', 'internal.messages_purge(int)', 'execute'), 'the purge is not a client function');
select is((select count(*)::int from public.conversations where kind = 'national_group'), 1, 'one national group');
select is((select count(*)::int from public.chapters c where c.kind = 'chapter'
            and not exists (select 1 from public.conversations g where g.kind = 'chapter_group' and g.chapter_id = c.id)), 0,
  'every chapter has its group');

-- make u-p03 a plain member of ch-2 for the cross-chapter cases
update public.role_assignments set ended_at = internal.now() where user_id = tests.uid('u-p03') and ended_at is null;

-- the notice comes first
select is(pg_temp.start('u-member', 'u-s05'), 'PT409|chatDb.errors.noticeNeeded', 'starting needs the notice');
select is(pg_temp.call('u-member', 'public.chat_ack_notice()') ->> 'noticeAcked', 'true', 'the member accepts the notice');
select pg_temp.call(p, 'public.chat_ack_notice()') from unnest(array['u-s05', 'u-advisor', 'u-p03', 'x-ch2-chairman', 'u-parent', 'u-admin']) p;

-- R1 to R5 and the refused neighbours
select is(pg_temp.start('u-member', 'u-s05'), 'no error', 'R1: a member writes to a member of the same chapter');
select is(pg_temp.start('u-member', 'u-p03'), 'PT403|chatDb.errors.cannotStart', 'a member of ch-1 cannot start with a member of ch-2');
select is(pg_temp.start('u-member', 'x-ch2-chairman'), 'no error', 'R2: a member writes to an advisor of another chapter');
select is(pg_temp.start('x-ch2-chairman', 'u-s05'), 'no error', 'R3: an advisor writes to a member of another chapter, a minor included');
select is(pg_temp.start('u-advisor', 'u-parent'), 'PT403|chatDb.errors.cannotStart', 'R5: nobody starts a conversation with a parent (before the parent opened one)');
select is(pg_temp.start('u-parent', 'u-advisor'), 'no error', 'R4: a parent writes to an advisor of the child''s chapter');
select is(pg_temp.start('u-parent', 'x-ch2-chairman'), 'PT403|chatDb.errors.cannotStart', 'a parent cannot write to an advisor of another chapter');
select is(pg_temp.start('u-parent', 'u-s05'), 'PT403|chatDb.errors.cannotStart', 'a parent cannot write to a member');
select is(pg_temp.start('u-member', 'u-member'), 'PT403|chatDb.errors.cannotStart', 'not with oneself');
select is(pg_temp.start('u-member', 'u-s10'), 'PT403|chatDb.errors.cannotStart', 'not with a suspended member');
select is(pg_temp.err('u-s10', format('select public.start_direct(%L)', tests.uid('u-member'))), 'PT403|dbCore.errors.forbidden', 'a suspended caller is refused');

-- an existing pair returns the same conversation
select is(pg_temp.call('u-s05', format('public.start_direct(%L)', tests.uid('u-member'))) ->> 'id',
          pg_temp.call('u-member', format('public.start_direct(%L)', tests.uid('u-s05'))) ->> 'id', 'one conversation per pair');

-- sending
create temp table conv as select (pg_temp.call('u-member', format('public.start_direct(%L)', tests.uid('u-s05'))) ->> 'id')::uuid as id;
select is(pg_temp.call('u-member', format('public.send_message(%L, %L)', (select id from conv), '  Hello there  ')) ->> 'body',
  'Hello there', 'a participant sends; the body is trimmed');
select is(pg_temp.err('u-member', format('select public.send_message(%L, %L)', (select id from conv), '   ')), 'PT422|chatDb.errors.invalidBody', 'an empty body is refused');
select is(pg_temp.err('u-member', format('select public.send_message(%L, %L)', (select id from conv), repeat('x', 2001))), 'PT422|chatDb.errors.invalidBody', '2001 characters are refused');
select is(pg_temp.err('u-member', format('select public.send_message(%L, %L)', (select id from conv), 'a' || chr(7) || 'b')), 'PT422|chatDb.errors.invalidBody', 'a control character is refused');
select is(pg_temp.err('u-advisor', format('select public.send_message(%L, %L)', (select id from conv), 'hi')), 'PT404|chatDb.errors.notFound', 'a non-participant cannot send');
select is(pg_temp.err('u-admin', format('select public.get_conversation(%L)', (select id from conv))), 'PT404|chatDb.errors.notFound', 'a system administrator cannot read a direct conversation without a report');
select is(pg_temp.err('u-parent', format('select public.get_conversation(%L)', (select id from conv))), 'PT404|chatDb.errors.notFound', 'a parent cannot read the child''s conversation');

-- the notification: one unread per conversation, no body, no name
select is((select count(*)::int from public.notifications n where n.user_id = tests.uid('u-s05') and n.dedupe_key = 'chat:' || (select id from conv)), 1, 'the other participant is notified');
select pg_temp.call('u-member', format('public.send_message(%L, %L)', (select id from conv), 'Second'));
select is((select count(*)::int from public.notifications n where n.user_id = tests.uid('u-s05') and n.dedupe_key = 'chat:' || (select id from conv)), 1, 'a second message while unread adds no notification');
select is((select n.title::text || n.body::text from public.notifications n where n.user_id = tests.uid('u-s05') and n.dedupe_key = 'chat:' || (select id from conv)) ~ '(Hello|Second|Ivan|Иван)', false, 'the notification holds no body and no name');
select is((select count(*)::int from public.email_outbox o where o.key like 'chatDb.notifications.newMessage%'), 0, 'messages are never e-mailed');

-- replay of a request id
select is(pg_temp.call('u-member', format('public.send_message(%L, %L, %L)', (select id from conv), 'Once', '00000000-0000-4000-8000-000000009701')) ->> 'id',
          pg_temp.call('u-member', format('public.send_message(%L, %L, %L)', (select id from conv), 'Once', '00000000-0000-4000-8000-000000009701')) ->> 'id',
  'replaying a request id returns the same message');
select is((select count(*)::int from public.messages where conversation_id = (select id from conv)), 3, 'without a second row');

-- unread and the read pointer
select is((pg_temp.call('u-s05', 'public.list_conversations()') -> 0 ->> 'unread')::int, 3, 'the recipient has three unread');
select is(jsonb_array_length(pg_temp.call('u-s05', format('public.get_conversation(%L)', (select id from conv))) -> 'messages'), 3, 'the recipient reads the thread');
select is((select (x ->> 'unread')::int from jsonb_array_elements(pg_temp.call('u-s05', 'public.list_conversations()')) x where x ->> 'id' = (select id::text from conv)), 0, 'reading moves the pointer');

-- blocks: both ways, generic error, no reveal
select pg_temp.call('u-s05', format('public.block_user(%L)', tests.uid('u-member')));
select is(pg_temp.err('u-member', format('select public.send_message(%L, %L)', (select id from conv), 'hi')), 'PT403|chatDb.errors.cannotSend', 'the blocked person cannot send, with the generic error');
select is(pg_temp.err('u-s05', format('select public.send_message(%L, %L)', (select id from conv), 'hi')), 'PT403|chatDb.errors.cannotSend', 'the blocker cannot send either');
select is(jsonb_array_length(tests.rows_as('u-member', 'select * from public.user_blocks')), 0, 'the blocked person does not see the block');
select is(pg_temp.err('u-member', format('select public.report_conversation(%L, null, %L)', (select id from conv), 'harassment')), 'no error', 'a block never stops a report');

-- the daily cap of new conversations
update public.chat_users set notice_ack_at = '2026-12-01' where user_id = tests.uid('u-admin');
insert into public.conversations (kind, direct_key, created_by, created_at)
  select 'direct', 'cap:' || g, tests.uid('u-admin'), '2026-12-24 08:00:00+00' from generate_series(1, 20) g;
select is(pg_temp.start('u-admin', 'u-s05'), 'PT409|chatDb.errors.rateLimited', 'the 21st new conversation in a day is refused');

select * from finish();
rollback;
