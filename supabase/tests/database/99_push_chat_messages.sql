-- Owner decision 2027-01-02 (20260101985600): chat phone notifications are always on. Every new message, direct or
-- group, queues one push row per device of every recipient: never the sender, never a parent outside the group, never
-- another chapter, an inactive member or a recipient who blocked the sender. No switch stops it (the in-app switch,
-- the chat push key, a parent's "all off"), the row holds only the fixed title key and the conversation link, and a
-- recipient gets at most one chat push per conversation in 5 minutes. A replayed send and a chat notice push nothing.
-- Personas: u-member (ch-1, a minor; u-parent is the linked parent), u-s05, u-s06, u-s08, u-advisor (ch-1), u-p03 (ch-2).
-- Fictional subjects only; every call is rolled back with the transaction.
begin;
select plan(26);
select tests.set_now('2026-12-24 09:00:00+00');

create function pg_temp.call(p text, q text) returns jsonb language sql as $$
  select tests.rows_as(p, 'select ' || q || ' as r') -> 0 -> 'r'
$$;
create function pg_temp.send(p text, c uuid, body text, rid uuid default null) returns void language plpgsql as $$
begin
  perform pg_temp.call(p, format('public.send_message(%L, %L, %L)', c, body, rid));
end $$;
-- chat push rows for a persona, for one conversation or all
create function pg_temp.n(p text, c uuid default null) returns int language sql as $$
  select count(*)::int from public.push_outbox o
   where o.user_id = tests.uid(p) and o.category = 'chat' and (c is null or o.link = '/messages?c=' || c::text)
$$;
create function pg_temp.later(mins int) returns void language sql as $$
  select tests.set_now(current_setting('dm.test_now')::timestamptz + make_interval(mins => mins))
$$;

select pg_temp.call(p, 'public.chat_ack_notice()')
  from unnest(array['u-member', 'u-s05', 'u-s06', 'u-s08', 'u-advisor', 'u-p03']) p;
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
select tests.uid(p), 'https://push.example.org/fictional-' || p || '-' || d, 'k', 'a'
  from unnest(array['u-member', 'u-member', 'u-s05', 'u-s06', 'u-s08', 'u-advisor', 'u-p03', 'u-parent']) with ordinality x (p, d);

create temp table ids (k text primary key, v uuid);
insert into ids values
  ('d', (pg_temp.call('u-member', format('public.start_direct(%L)', tests.uid('u-s06'))) ->> 'id')::uuid),
  ('g1', (select c.id from public.conversations c join public.members m on m.chapter_id = c.chapter_id
           where c.kind = 'chapter_group' and m.user_id = tests.uid('u-member')));
create function pg_temp.id(k text) returns uuid language sql as $$ select v from ids where ids.k = $1 $$;

-- ---- direct --------------------------------------------------------------------------------------------------------
select pg_temp.send('u-s06', pg_temp.id('d'), 'Fictional secret words');
select is(pg_temp.n('u-member', pg_temp.id('d')), 2, 'a direct message pushes every device of the recipient');
select is(pg_temp.n('u-s06'), 0, 'the sender gets no push');
select is(pg_temp.n('u-parent') + pg_temp.n('u-s05'), 0, 'nobody outside the conversation gets one, the recipient''s parent included');
select is((select count(*)::int from public.push_outbox o where o.category = 'chat'
            and (o.title_key <> 'push.titles.chat' or o.link <> '/messages?c=' || pg_temp.id('d')::text)), 0,
  'the row holds the fixed chat title and the conversation link');
select is((select count(*)::int from public.push_outbox o where to_jsonb(o)::text ~* 'secret|fictional|u-s06'
            or to_jsonb(o)::text ~ tests.uid('u-s06')::text), 0, 'no message text and no sender in the row');

select pg_temp.send('u-s06', pg_temp.id('d'), 'Second');
select is(pg_temp.n('u-member', pg_temp.id('d')), 2, 'a second message within 5 minutes pushes nothing more');
select pg_temp.send('u-member', pg_temp.id('d'), 'Reply');
select is(pg_temp.n('u-s06', pg_temp.id('d')), 1, 'the reply pushes the other side (the guard is per recipient)');
select is(pg_temp.n('u-member', pg_temp.id('d')), 2, 'and never the replying sender');
select pg_temp.later(4);
select pg_temp.send('u-s06', pg_temp.id('d'), 'Four minutes later');
select is(pg_temp.n('u-member', pg_temp.id('d')), 2, 'four minutes later still nothing more');
select pg_temp.later(2);
select pg_temp.send('u-s06', pg_temp.id('d'), 'Six minutes later');
select is(pg_temp.n('u-member', pg_temp.id('d')), 4, 'after 5 minutes the next message pushes again');

-- ---- no switch stops it ----------------------------------------------------------------------------------------------
select tests.set_prefs('u-member', '{"categories":{"chat":{"inApp":false,"email":false,"push":false}}}');
select pg_temp.call('u-parent', format('public.parent_minor_push_set(%L, true, null)', tests.uid('u-member')));
select is(pg_temp.call('u-parent', 'public.parent_minor_push_list()') -> 0 ->> 'allOff', 'true', 'the parent turned all phone notifications off');
select is(internal.notify_users(array[tests.uid('u-member')], 'announcements', 'messages.notifications.postPublished', '{"title":"t","summary":"x"}', '{"to":"/news/abc"}'),
  1, 'an announcement reaches the minor in the app');
select is((select count(*)::int from public.push_outbox o where o.user_id = tests.uid('u-member') and o.category = 'announcements'), 0,
  'but not on the phone: the parent''s switch holds for other categories');
delete from public.notifications where user_id = tests.uid('u-member');
select pg_temp.later(6);
select pg_temp.send('u-s06', pg_temp.id('d'), 'Switches off');
select is(pg_temp.n('u-member', pg_temp.id('d')), 6, 'a chat message still pushes: in-app off, chat push key off, parent''s all off');
select is((select count(*)::int from public.notifications n where n.user_id = tests.uid('u-member') and n.category = 'chat'), 0,
  'the in-app switch still governs the in-app notification');

-- ---- groups ----------------------------------------------------------------------------------------------------------
select pg_temp.send('u-advisor', pg_temp.id('g1'), 'Group hello');
select is((select string_agg(k, ',' order by k) from unnest(array['u-member', 'u-s05', 'u-s06', 'u-s08', 'u-advisor', 'u-p03', 'u-parent']) k
            where pg_temp.n(k, pg_temp.id('g1')) > 0), 'u-member,u-s05,u-s06,u-s08',
  'a group message pushes the group''s members: not the sender, not another chapter, not a parent');
select is(pg_temp.n('u-member', pg_temp.id('g1')), 2, 'one row per device');
select is(pg_temp.n('u-member', pg_temp.id('d')), 6, 'another conversation has its own guard');
select pg_temp.send('u-s06', pg_temp.id('g1'), 'Group again');
select is((select count(*)::int from public.push_outbox o where o.link = '/messages?c=' || pg_temp.id('g1')::text), 6,
  'a second group message within 5 minutes pushes only the member not yet told (the first sender)');
select is(pg_temp.n('u-advisor', pg_temp.id('g1')), 1, 'that is the first sender');

select pg_temp.call('u-s05', format('public.block_user(%L)', tests.uid('u-s08')));
update public.members set status = 'suspended' where user_id = tests.uid('u-s06');
select pg_temp.later(6);
select pg_temp.send('u-s08', pg_temp.id('g1'), 'After the block');
select is(pg_temp.n('u-member', pg_temp.id('g1')), 4, 'after 5 minutes a group message pushes again');
select is(pg_temp.n('u-s05', pg_temp.id('g1')), 1, 'but not to a member who blocked the sender');
select is(pg_temp.n('u-s06', pg_temp.id('g1')), 1, 'nor to a member who is no longer active');
update public.members set status = 'active' where user_id = tests.uid('u-s06');

-- ---- a replay and the chat notices push nothing ----------------------------------------------------------------------
select pg_temp.later(6);
select pg_temp.send('u-s06', pg_temp.id('d'), 'Once', '00000000-0000-4000-8000-000000985601');
select pg_temp.later(6);
select pg_temp.send('u-s06', pg_temp.id('d'), 'Once', '00000000-0000-4000-8000-000000985601');
select is(pg_temp.n('u-member', pg_temp.id('d')), 8, 'a replayed send (same request id) pushes nothing');
select is(internal.notify_users(array[tests.uid('u-s05')], 'chat', 'chatDb.notifications.muted', '{}'::jsonb, null), 1,
  'a chat notice (a mute) reaches the app');
select is(pg_temp.n('u-s05'), 1, 'and queues no phone notification: only new messages push');

select * from finish();
rollback;
