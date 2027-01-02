-- Owner decision 2027-01-02: chat phone notifications are always on. Before this file a new chat message wrote only the
-- in-app notification of a direct conversation (internal.chat_notify_message, 20260101970050) and never a phone
-- notification; groups sent nothing per message.
--
-- internal.chat_notify_message (only body: 20260101970050) is replaced. The in-app part is unchanged (direct
-- conversations only, one unread notification per conversation, the member's in-app switch for chat). New:
--  * Every new message, direct or group, queues one push_outbox row per device of every recipient: the other
--    participant of a direct conversation, or every member of the group (internal.chat_group_member: moderators who
--    are not members and parents are not in a group). Never the sender, never an inactive member, never a recipient
--    who blocked the sender.
--  * No switch: not the member's chat push key (which stays false in the defaults and keeps governing the chat
--    notices sent through notify_users: a hidden message, a closed report, a mute), not the in-app switch, and not a
--    parent's phone switch for a minor (minor_push_controls, applied in internal.push_enqueue, which this path does
--    not call). The phone switch a parent sets stops every other category; chat messages still arrive.
--  * Payload: the fixed title push.titles.chat ("Ново съобщение в My DeMolay" / "New message in My DeMolay") and the
--    link /messages?c=<conversation id>. No message text, no sender, no chapter.
--  * Burst guard: no new row for a recipient who already got a chat push for this conversation in the last 5 minutes
--    (any state, any device). send_message updates the conversation row before calling this, so two sends to one
--    conversation are serialised and cannot both pass the check.
-- plpgsql on purpose: push_outbox and push_subscriptions are created in band 99, after this file, and a plpgsql body
-- binds them when it runs. Grants stay (create or replace; internal, revoked from every client role).

create or replace function internal.chat_notify_message(p_conversation uuid, p_sender uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_kind text;
  v_chapter uuid;
  v_to uuid;
  v_link text := '/messages?c=' || p_conversation::text;
begin
  select c.kind, c.chapter_id into v_kind, v_chapter from public.conversations c where c.id = p_conversation;
  if v_kind is null then
    return;
  end if;

  -- In-app, direct conversations only (body of 20260101970050).
  if v_kind = 'direct' then
    select p.user_id into v_to from public.conversation_participants p
     where p.conversation_id = p_conversation and p.user_id <> p_sender;
    if v_to is not null then
      insert into public.notifications (user_id, category, title, body, link, actor_id, dedupe_key)
      select v_to, 'chat',
             '{"kind":"key","key":"chatDb.notifications.newMessage.title","params":{}}'::jsonb,
             '{"kind":"key","key":"chatDb.notifications.newMessage.body","params":{}}'::jsonb,
             pg_catalog.jsonb_build_object('to', v_link, 'entityType', 'conversation', 'entityId', p_conversation),
             null, 'chat:' || p_conversation::text
        from public.members m
       where m.user_id = v_to and m.status = 'active'
         and coalesce((select (np.categories -> 'chat' ->> 'inApp')::boolean from public.notification_prefs np
                        where np.user_id = v_to), true)
      on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;
    end if;
  end if;

  -- Phone, always on (owner 2027-01-02): every device of every recipient, at most once per conversation and
  -- recipient in 5 minutes.
  insert into public.push_outbox (subscription_id, user_id, category, title_key, link)
  select s.id, s.user_id, 'chat', 'push.titles.chat', v_link
    from public.push_subscriptions s
    join public.members m on m.user_id = s.user_id and m.status = 'active'
   where s.user_id <> p_sender
     and case when v_kind = 'direct'
              then exists (select 1 from public.conversation_participants p
                            where p.conversation_id = p_conversation and p.user_id = s.user_id)
              else internal.chat_group_member(v_kind, v_chapter, s.user_id) end
     and not exists (select 1 from public.user_blocks b where b.blocker_id = s.user_id and b.blocked_id = p_sender)
     and not exists (select 1 from public.push_outbox o
                      where o.user_id = s.user_id and o.title_key = 'push.titles.chat' and o.link = v_link
                        and o.created_at > internal.now() - interval '5 minutes');
end $$;
