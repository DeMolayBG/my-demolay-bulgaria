-- M2h.1 (hardening 2026-12-29): sending and blocking, the cases 97_chat_direct_rules does not cover. A
-- non-participant gets nothing by any path; the notice comes first; a blocked caller gets the same error as a
-- forbidden pair and disappears from chat_people; unblocking restores sending; the per-minute limit; the read
-- pointer only moves forward; a replay adds no notification; a parent's conversation can be answered.
-- Note: the spec writes PT429 for the limits; the code raises PT409 chatDb.errors.rateLimited (hint rate_limited),
-- as 97_chat_direct_rules already pins.
begin;
select plan(27);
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

-- the notice comes first, for sending too
select pg_temp.call(p, 'public.chat_ack_notice()') from unnest(array['u-member', 'u-advisor', 'u-treasurer', 'u-parent', 'x-ch2-chairman']) p;
create temp table conv as select (pg_temp.call('u-member', format('public.start_direct(%L)', tests.uid('u-s06'))) ->> 'id')::uuid as id;
select is(pg_temp.err('u-s06', format('select public.send_message(%L, %L)', (select id from conv), 'hi')), 'PT409|chatDb.errors.noticeNeeded',
  'the other participant must accept the notice before sending');
select is(pg_temp.call('u-s06', 'public.chat_state()') ->> 'noticeAcked', 'false', 'chat_state says so');
select pg_temp.call('u-s06', 'public.chat_ack_notice()');
select is(pg_temp.err('u-s06', format('select public.send_message(%L, %L)', (select id from conv), 'hi')), 'no error', 'after accepting, the participant sends');
select is(pg_temp.err('u-member', format('select public.send_message(%L, %L)', (select id from conv), repeat('x', 2000))), 'no error', '2000 characters are accepted');

-- a non-participant gets nothing by any path
select is(pg_temp.err('u-s05', format('select public.get_conversation(%L)', (select id from conv))), 'PT404|chatDb.errors.notFound', 'a non-participant cannot open it');
select is(left(pg_temp.err('u-s05', 'select count(*) from public.messages'), 5), '42501', 'nor select the messages directly');
select is(left(pg_temp.err('u-member', 'select count(*) from public.conversation_participants'), 5), '42501', 'not even a participant reads the tables directly');
select is(pg_temp.err('u-s05', format('select public.mark_conversation_read(%L, 1)', (select id from conv))), 'PT404|chatDb.errors.notFound', 'nor move a read pointer in it');
select ok(not (pg_temp.call('u-s05', 'public.list_conversations()') @> format('[{"id":"%s"}]', (select id from conv))::jsonb), 'nor list it');

-- the read pointer moves forward only
select is((select (x ->> 'unread')::int from jsonb_array_elements(pg_temp.call('u-s06', 'public.list_conversations()')) x where x ->> 'id' = (select id::text from conv)),
  1, 'one unread for the recipient');
select pg_temp.call('u-s06', format('public.get_conversation(%L)', (select id from conv)));
select pg_temp.call('u-s06', format('public.mark_conversation_read(%L, 0)', (select id from conv)));
select is((select (x ->> 'unread')::int from jsonb_array_elements(pg_temp.call('u-s06', 'public.list_conversations()')) x where x ->> 'id' = (select id::text from conv)),
  0, 'marking an older message read does not move the pointer back');
select is((select last_read_message_id from public.conversation_participants where conversation_id = (select id from conv) and user_id = tests.uid('u-s06')),
  (select max(id) from public.messages where conversation_id = (select id from conv)), 'the pointer stays at the newest message');

-- a replay adds no notification
delete from public.notifications where user_id = tests.uid('u-s06');
select pg_temp.call('u-member', format('public.send_message(%L, %L, %L)', (select id from conv), 'Once', '00000000-0000-4000-8000-000000985201'));
delete from public.notifications where user_id = tests.uid('u-s06');
select pg_temp.call('u-member', format('public.send_message(%L, %L, %L)', (select id from conv), 'Once', '00000000-0000-4000-8000-000000985201'));
select is((select count(*)::int from public.notifications where user_id = tests.uid('u-s06')), 0, 'a replayed request id notifies nobody again');

-- blocks
select pg_temp.call('u-s06', format('public.block_user(%L)', tests.uid('u-member')));
select is(pg_temp.call('u-s06', 'public.list_blocks()') -> 0 ->> 'id', tests.uid('u-member')::text, 'the blocker lists the block');
select is(pg_temp.call('u-s06', format('public.get_conversation(%L)', (select id from conv))) ->> 'blockedByMe', 'true', 'and sees it in the thread');
select is(pg_temp.call('u-member', format('public.get_conversation(%L)', (select id from conv))) ->> 'blockedByMe', 'false', 'the blocked person is not told');
select is(pg_temp.err('u-member', format('select public.send_message(%L, %L)', (select id from conv), 'hi')), 'PT403|chatDb.errors.cannotSend', 'the blocked person cannot send');
select is(pg_temp.err('u-s06', 'select public.block_user(null)'), 'PT422|chatDb.errors.invalidInput', 'blocking nobody is refused');
-- the blocked caller gets the same error as a forbidden pair, and the blocker is not offered
-- (the old conversation is removed the way the purge would, so that a new start is tried)
select set_config('app.purging', 'on', true);
delete from public.conversations where id = (select id from conv);
select set_config('app.purging', 'off', true);
select is(pg_temp.err('u-member', format('select public.start_direct(%L)', tests.uid('u-s06'))), 'PT403|chatDb.errors.cannotStart', 'a blocked caller cannot start: the same error as a forbidden pair');
select is(pg_temp.err('u-member', format('select public.start_direct(%L)', tests.uid('u-parent'))), 'PT403|chatDb.errors.cannotStart', '(a forbidden pair, for comparison)');
select ok(not (pg_temp.call('u-member', format('public.chat_people(%L)', (select display_name_en from public.members where user_id = tests.uid('u-s06'))))
               @> format('[{"id":"%s"}]', tests.uid('u-s06'))::jsonb), 'chat_people does not offer the person who blocked the caller');
select pg_temp.call('u-s06', format('public.unblock_user(%L)', tests.uid('u-member')));
select ok(pg_temp.call('u-member', format('public.chat_people(%L)', (select display_name_en from public.members where user_id = tests.uid('u-s06'))))
               @> format('[{"id":"%s"}]', tests.uid('u-s06'))::jsonb, 'after unblocking, the person is offered again');
select is(pg_temp.err('u-member', format('select public.start_direct(%L)', tests.uid('u-s06'))), 'no error', 'and the conversation can start');

-- 31 messages in a minute
create temp table conv2 as select (pg_temp.call('u-treasurer', format('public.start_direct(%L)', tests.uid('u-member'))) ->> 'id')::uuid as id;
insert into public.messages (conversation_id, sender_id, body, created_at)
  select (select id from conv2), tests.uid('u-treasurer'), 'm' || g, '2026-12-24 08:59:30+00' from generate_series(1, 30) g;
select is(pg_temp.err('u-treasurer', format('select public.send_message(%L, %L)', (select id from conv2), 'one more')), 'PT409|chatDb.errors.rateLimited',
  'the 31st message in a minute is refused');

-- a parent opens; the advisor answers
create temp table conv3 as select (pg_temp.call('u-parent', format('public.start_direct(%L)', tests.uid('u-advisor'))) ->> 'id')::uuid as id;
select is(pg_temp.err('u-advisor', format('select public.send_message(%L, %L)', (select id from conv3), 'Glad to help')), 'no error',
  'the advisor answers a conversation the parent opened');
select is(pg_temp.err('x-ch2-chairman', format('select public.send_message(%L, %L)', (select id from conv3), 'Hello')), 'PT404|chatDb.errors.notFound',
  'an advisor of another chapter cannot join it');

-- a suspended other participant
update public.members set status = 'suspended' where user_id = tests.uid('u-advisor');
select is(pg_temp.err('u-parent', format('select public.send_message(%L, %L)', (select id from conv3), 'Are you there?')), 'PT403|chatDb.errors.cannotSend',
  'nobody sends to a suspended member');

select * from finish();
rollback;
