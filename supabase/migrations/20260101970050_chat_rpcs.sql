-- M2h.1: the member-facing chat functions. A message is not an administrative act: nothing here writes an
-- audit row. Notifications carry no body, no sender name and no chapter (internal.chat_notify_message).
-- Shapes (camelCase, explicit keys; zod in supabase/contracts/chat.ts):
--   ConversationSummary {id, kind, chapterId, chapterName, other, lastMessageAt, preview, unread}
--   ChatMessage {id, conversationId, sender, body, hidden, hiddenReason, createdAt, mine}

-- The caller: signed in, active, holding chat.use. Returns the uid.
create function internal.chat_caller() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  if not internal.can_for(v_uid, 'chat.use', '{}'::jsonb, internal.now()) then
    perform internal.raise_forbidden('chatDb.errors.forbidden', 'permission_denied');
  end if;
  return v_uid;
end $$;

create function internal.chat_notice_acked(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.chat_users u where u.user_id = p_uid and u.notice_ack_at is not null)
$$;

-- One message as the viewer may see it. A hidden message keeps its body only for the group's moderators
-- (marked, with the reason) and for its sender (marked, without the reason); everyone else gets the marker.
create function internal.chat_message_json(p_message public.messages, p_viewer uuid, p_moderator boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'id', p_message.id,
    'conversationId', p_message.conversation_id,
    'sender', case when p_message.hidden_at is not null and not p_moderator and p_message.sender_id is distinct from p_viewer
                   then null
                   when p_message.sender_id is null then null
                   else internal.person_ref(p_message.sender_id) end,
    'body', case when p_message.hidden_at is not null and not p_moderator and p_message.sender_id is distinct from p_viewer
                 then null else p_message.body end,
    'hidden', p_message.hidden_at is not null,
    'hiddenReason', case when p_moderator then p_message.hidden_reason else null end,
    'createdAt', internal.iso(p_message.created_at),
    'mine', p_message.sender_id is not distinct from p_viewer and p_viewer is not null)
$$;

create function internal.chat_conversation_json(p_conversation public.conversations, p_viewer uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'id', p_conversation.id,
    'kind', p_conversation.kind,
    'chapterId', p_conversation.chapter_id,
    'chapterName', (select internal.loc(ch.name_en, ch.name_bg) from public.chapters ch where ch.id = p_conversation.chapter_id),
    'other', case when p_conversation.kind = 'direct' then
               (select internal.person_ref(p.user_id) from public.conversation_participants p
                 where p.conversation_id = p_conversation.id and p.user_id <> p_viewer limit 1) end,
    'lastMessageAt', case when p_conversation.last_message_at is null then null else internal.iso(p_conversation.last_message_at) end,
    'preview', (select pg_catalog.left(m.body, 80) from public.messages m
                 where m.conversation_id = p_conversation.id and m.hidden_at is null
                 order by m.id desc limit 1),
    'unread', (select count(*)::int from (
                 select 1 from public.messages m
                  where m.conversation_id = p_conversation.id and m.hidden_at is null
                    and m.sender_id is distinct from p_viewer
                    and m.id > coalesce((select p.last_read_message_id from public.conversation_participants p
                                          where p.conversation_id = p_conversation.id and p.user_id = p_viewer), 0)
                  limit 99) u))
$$;

-- The rule table of M2h.1 (who may start a one-to-one conversation). True when the pair is allowed.
create function internal.chat_may_start(p_caller uuid, p_target uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.members;
  t public.members;
  v_member_types text[] := array['active', 'senior', 'advisor'];
begin
  select * into c from public.members where user_id = p_caller;
  select * into t from public.members where user_id = p_target;
  if c.user_id is null or t.user_id is null or c.user_id = t.user_id
     or c.status <> 'active' or t.status <> 'active' then
    return false;
  end if;
  if exists (select 1 from public.user_blocks b where b.blocker_id = t.user_id and b.blocked_id = c.user_id) then
    return false;
  end if;
  -- R4: a parent writes only to an advisor of the chapter of one of the parent's linked children.
  if c.member_type = 'parent' then
    return t.member_type = 'advisor'
       and exists (select 1 from public.parent_child_links l join public.members ch on ch.user_id = l.child_id
                    where l.parent_id = c.user_id and l.ended_at is null and ch.chapter_id = t.chapter_id);
  end if;
  -- R5: nobody starts a conversation with a parent.
  if t.member_type = 'parent' or not (t.member_type = any (v_member_types)) then
    return false;
  end if;
  return
       -- R1: the same chapter
       c.chapter_id = t.chapter_id
       -- R2: an advisor or an office holder of any chapter
    or t.member_type = 'advisor' or internal.chat_office_holder(t.user_id)
       -- R3: an advisor or an office holder writes to any member (minors included; owner decision 1)
    or c.member_type = 'advisor' or internal.chat_office_holder(c.user_id);
end $$;

-- The people the caller may start a conversation with (the rule table), whose name contains the query
-- (at least two characters), at most 20, without the people who blocked the caller.
create function public.chat_people(p_query text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.chat_caller();
  v_q text := pg_catalog.btrim(coalesce(p_query, ''));
begin
  if char_length(v_q) < 2 or char_length(v_q) > 80 then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(internal.person_ref(x.user_id) order by x.display_name_bg, x.user_id)
      from (select m.user_id, m.display_name_bg from public.members m
             where m.status = 'active' and m.user_id <> v_uid
               and (m.display_name_en ilike '%' || v_q || '%' or m.display_name_bg ilike '%' || v_q || '%')
               and internal.chat_may_start(v_uid, m.user_id)
             order by m.display_name_bg, m.user_id
             limit 20) x), '[]'::jsonb);
end $$;

create function public.chat_ack_notice() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.chat_caller();
begin
  insert into public.chat_users (user_id, notice_ack_at) values (v_uid, internal.now())
  on conflict (user_id) do update set notice_ack_at = coalesce(public.chat_users.notice_ack_at, excluded.notice_ack_at);
  return public.chat_state();
end $$;

-- The caller's groups: the derived memberships plus the groups the caller moderates.
create function internal.chat_groups_for(p_uid uuid) returns setof public.conversations
language sql stable security definer set search_path = '' as $$
  select c.* from public.conversations c
   where c.kind <> 'direct'
     and (internal.chat_group_member(c.kind, c.chapter_id, p_uid) or internal.chat_can_moderate(c.kind, c.chapter_id, p_uid))
$$;

create function internal.chat_conversations_for(p_uid uuid) returns setof public.conversations
language sql stable security definer set search_path = '' as $$
  select c.* from public.conversations c
    join public.conversation_participants p on p.conversation_id = c.id and p.user_id = p_uid
   where c.kind = 'direct'
  union all
  select * from internal.chat_groups_for(p_uid)
$$;

create function public.chat_state() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.chat_caller();
begin
  return pg_catalog.jsonb_build_object(
    'noticeAcked', internal.chat_notice_acked(v_uid),
    'unreadTotal', coalesce((select sum((internal.chat_conversation_json(c, v_uid) ->> 'unread')::int)::int
                               from internal.chat_conversations_for(v_uid) c), 0));
end $$;

create function public.list_conversations() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.chat_caller();
begin
  return coalesce((
    select pg_catalog.jsonb_agg(internal.chat_conversation_json(x, v_uid)
             order by x.last_message_at desc nulls last, x.kind, x.created_at desc, x.id)
      from (select c.* from internal.chat_conversations_for(v_uid) c
             order by c.last_message_at desc nulls last, c.kind, c.created_at desc, c.id
             limit 100) x), '[]'::jsonb);
end $$;

create function public.start_direct(p_user uuid, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.chat_caller();
  v_key text;
  v_conv public.conversations;
begin
  if p_user is null or p_user = v_uid then
    perform internal.raise_forbidden('chatDb.errors.cannotStart', 'permission_denied');
  end if;
  v_key := least(v_uid::text, p_user::text) || ':' || greatest(v_uid::text, p_user::text);
  select * into v_conv from public.conversations where direct_key = v_key;
  if v_conv.id is not null then
    return internal.chat_conversation_json(v_conv, v_uid);
  end if;
  if not internal.chat_notice_acked(v_uid) then
    perform internal.raise_conflict('chatDb.errors.noticeNeeded');
  end if;
  if not internal.chat_may_start(v_uid, p_user) then
    perform internal.raise_forbidden('chatDb.errors.cannotStart', 'permission_denied');
  end if;
  if (select count(*) from public.conversations c
       where c.kind = 'direct' and c.created_by = v_uid and c.created_at > internal.now() - interval '1 day')
     >= app.limit('CHAT_NEW_DIRECT_PER_DAY') then
    raise exception using errcode = 'PT409', message = 'chatDb.errors.rateLimited', hint = 'rate_limited';
  end if;
  insert into public.conversations (kind, direct_key, created_by) values ('direct', v_key, v_uid)
  on conflict (direct_key) do nothing
  returning * into v_conv;
  if v_conv.id is null then
    select * into v_conv from public.conversations where direct_key = v_key;
  end if;
  insert into public.conversation_participants (conversation_id, user_id) values (v_conv.id, v_uid), (v_conv.id, p_user)
  on conflict do nothing;
  return internal.chat_conversation_json(v_conv, v_uid);
end $$;

-- In-app only (messages are never e-mailed): the other participant of a direct conversation, one unread
-- notification per conversation, no body, no name. Groups send no per-message notification.
create function internal.chat_notify_message(p_conversation uuid, p_sender uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_to uuid;
begin
  select p.user_id into v_to from public.conversations c
    join public.conversation_participants p on p.conversation_id = c.id and p.user_id <> p_sender
   where c.id = p_conversation and c.kind = 'direct';
  if v_to is null then
    return;
  end if;
  insert into public.notifications (user_id, category, title, body, link, actor_id, dedupe_key)
  select v_to, 'chat',
         '{"kind":"key","key":"chatDb.notifications.newMessage.title","params":{}}'::jsonb,
         '{"kind":"key","key":"chatDb.notifications.newMessage.body","params":{}}'::jsonb,
         pg_catalog.jsonb_build_object('to', '/messages?c=' || p_conversation::text, 'entityType', 'conversation',
                                       'entityId', p_conversation),
         null, 'chat:' || p_conversation::text
    from public.members m
   where m.user_id = v_to and m.status = 'active'
     and coalesce((select (np.categories -> 'chat' ->> 'inApp')::boolean from public.notification_prefs np
                    where np.user_id = v_to), true)
  on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;
end $$;

create function public.send_message(p_conversation uuid, p_body text, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.chat_caller();
  v_conv public.conversations;
  v_body text := pg_catalog.btrim(coalesce(p_body, ''), E' \t\r\n');
  v_other uuid;
  v_mute public.group_mutes;
  v_msg public.messages;
begin
  select * into v_conv from public.conversations where id = p_conversation;
  if v_conv.id is null or not internal.chat_can_read(v_conv.id, v_uid) then
    perform internal.raise_not_found('chatDb.errors.notFound');
  end if;
  if p_request_id is not null then
    select * into v_msg from public.messages m where m.sender_id = v_uid and m.request_id = p_request_id;
    if v_msg.id is not null then
      return internal.chat_message_json(v_msg, v_uid, internal.chat_can_moderate(v_conv.kind, v_conv.chapter_id, v_uid));
    end if;
  end if;
  if not internal.chat_notice_acked(v_uid) then
    perform internal.raise_conflict('chatDb.errors.noticeNeeded');
  end if;
  if char_length(v_body) not between 1 and app.limit('MESSAGE_MAX_CHARS')
     or v_body ~ '[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]' then
    perform internal.raise_validation('chatDb.errors.invalidBody', pg_catalog.jsonb_build_object('body', 'chatDb.errors.invalidBody'));
  end if;
  if v_conv.kind = 'direct' then
    select p.user_id into v_other from public.conversation_participants p
     where p.conversation_id = v_conv.id and p.user_id <> v_uid;
    if v_other is null
       or not exists (select 1 from public.members m where m.user_id = v_other and m.status = 'active')
       or exists (select 1 from public.user_blocks b
                   where (b.blocker_id = v_uid and b.blocked_id = v_other) or (b.blocker_id = v_other and b.blocked_id = v_uid)) then
      perform internal.raise_forbidden('chatDb.errors.cannotSend', 'permission_denied');
    end if;
  else
    if not internal.chat_group_member(v_conv.kind, v_conv.chapter_id, v_uid)
       and not internal.chat_can_moderate(v_conv.kind, v_conv.chapter_id, v_uid) then
      perform internal.raise_forbidden('chatDb.errors.cannotSend', 'permission_denied');
    end if;
    select * into v_mute from public.group_mutes g
     where g.conversation_id = v_conv.id and g.user_id = v_uid and g.lifted_at is null and g.muted_until > internal.now();
    if v_mute.user_id is not null then
      raise exception using errcode = 'PT403', message = 'chatDb.errors.muted', hint = 'permission_denied',
        detail = pg_catalog.jsonb_build_object('params', pg_catalog.jsonb_build_object('until', internal.iso(v_mute.muted_until)))::text;
    end if;
  end if;
  if (select count(*) from public.messages m where m.sender_id = v_uid and m.created_at > internal.now() - interval '1 minute') >= 30
     or (select count(*) from public.messages m where m.sender_id = v_uid and m.created_at > internal.now() - interval '1 day') >= 600 then
    raise exception using errcode = 'PT409', message = 'chatDb.errors.rateLimited', hint = 'rate_limited';
  end if;
  insert into public.messages (conversation_id, sender_id, body, request_id)
  values (v_conv.id, v_uid, v_body, p_request_id)
  returning * into v_msg;
  update public.conversations set last_message_at = v_msg.created_at where id = v_conv.id;
  insert into public.conversation_participants (conversation_id, user_id, last_read_message_id)
  values (v_conv.id, v_uid, v_msg.id)
  on conflict (conversation_id, user_id) do update set last_read_message_id = excluded.last_read_message_id;
  perform internal.chat_notify_message(v_conv.id, v_uid);
  return internal.chat_message_json(v_msg, v_uid, internal.chat_can_moderate(v_conv.kind, v_conv.chapter_id, v_uid));
end $$;

-- A page of messages, newest first (keyset by id), at most 100, and the caller's flags. Moves the read pointer.
create function public.get_conversation(p_id uuid, p_before bigint default null, p_limit int default 50) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.chat_caller();
  v_conv public.conversations;
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_mod boolean;
  v_items jsonb;
  v_max bigint;
  v_other uuid;
  v_mute timestamptz;
begin
  select * into v_conv from public.conversations where id = p_id;
  if v_conv.id is null or not internal.chat_can_read(v_conv.id, v_uid) then
    perform internal.raise_not_found('chatDb.errors.notFound');
  end if;
  v_mod := internal.chat_can_moderate(v_conv.kind, v_conv.chapter_id, v_uid);
  select coalesce(pg_catalog.jsonb_agg(internal.chat_message_json(m, v_uid, v_mod) order by m.id desc), '[]'::jsonb), max(m.id)
    into v_items, v_max
    from (select * from public.messages x
           where x.conversation_id = v_conv.id and (p_before is null or x.id < p_before)
           order by x.id desc limit v_limit + 1) m;
  if pg_catalog.jsonb_array_length(v_items) > v_limit then
    v_items := v_items - v_limit;
  end if;
  if p_before is null and v_max is not null then
    insert into public.conversation_participants (conversation_id, user_id, last_read_message_id)
    values (v_conv.id, v_uid, v_max)
    on conflict (conversation_id, user_id) do update
      set last_read_message_id = greatest(coalesce(public.conversation_participants.last_read_message_id, 0), excluded.last_read_message_id);
  end if;
  if v_conv.kind = 'direct' then
    select p.user_id into v_other from public.conversation_participants p where p.conversation_id = v_conv.id and p.user_id <> v_uid;
  else
    select g.muted_until into v_mute from public.group_mutes g
     where g.conversation_id = v_conv.id and g.user_id = v_uid and g.lifted_at is null and g.muted_until > internal.now();
  end if;
  return pg_catalog.jsonb_build_object(
    'conversation', internal.chat_conversation_json(v_conv, v_uid),
    'messages', v_items,
    'hasMore', (select count(*) from public.messages x where x.conversation_id = v_conv.id
                  and (p_before is null or x.id < p_before)) > v_limit,
    'canReport', true,
    'canModerate', v_mod,
    'mutedUntil', case when v_mute is null then null else internal.iso(v_mute) end,
    'blockedByMe', v_other is not null and exists (select 1 from public.user_blocks b where b.blocker_id = v_uid and b.blocked_id = v_other),
    'reportedByMe', exists (select 1 from public.message_reports r
                             where r.conversation_id = v_conv.id and r.reporter_id = v_uid and r.status = 'open'));
end $$;

create function public.mark_conversation_read(p_id uuid, p_up_to bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.chat_caller();
begin
  if not internal.chat_can_read(p_id, v_uid) then
    perform internal.raise_not_found('chatDb.errors.notFound');
  end if;
  insert into public.conversation_participants (conversation_id, user_id, last_read_message_id)
  values (p_id, v_uid, p_up_to)
  on conflict (conversation_id, user_id) do update
    set last_read_message_id = greatest(coalesce(public.conversation_participants.last_read_message_id, 0), excluded.last_read_message_id);
end $$;

-- Blocking is a private choice: no audit row, never shown to anyone else, never stops a report or moderation.
create function public.block_user(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.chat_caller();
begin
  if p_user is null or p_user = v_uid or not exists (select 1 from public.members m where m.user_id = p_user) then
    perform internal.raise_validation('chatDb.errors.invalidInput', pg_catalog.jsonb_build_object('user', 'chatDb.errors.invalidInput'));
  end if;
  insert into public.user_blocks (blocker_id, blocked_id) values (v_uid, p_user) on conflict do nothing;
end $$;

create function public.unblock_user(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.chat_caller();
begin
  delete from public.user_blocks where blocker_id = v_uid and blocked_id = p_user;
end $$;

create function public.list_blocks() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.chat_caller();
begin
  return coalesce((select pg_catalog.jsonb_agg(internal.person_ref(b.blocked_id) order by b.created_at desc)
                     from public.user_blocks b where b.blocker_id = v_uid), '[]'::jsonb);
end $$;

-- "Who is here": the derived members of a group with a role label; moderators also see who is muted.
create function public.group_members(p_conversation uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.chat_caller();
  v_conv public.conversations;
  v_mod boolean;
begin
  select * into v_conv from public.conversations where id = p_conversation;
  if v_conv.id is null or v_conv.kind = 'direct' or not internal.chat_can_read(v_conv.id, v_uid) then
    perform internal.raise_not_found('chatDb.errors.notFound');
  end if;
  v_mod := internal.chat_can_moderate(v_conv.kind, v_conv.chapter_id, v_uid);
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
             'person', internal.person_ref(x.user_id),
             'role', x.role,
             'mutedUntil', case when v_mod then x.muted_until else null end)
           order by x.sort_name, x.user_id)
      from (select m.user_id, m.display_name_bg as sort_name,
                   case when exists (select 1 from public.role_assignments ra
                                      where ra.user_id = m.user_id and ra.role = 'ch_chairman'
                                        and (v_conv.chapter_id is null or v_conv.chapter_id = any (ra.chapter_ids))
                                        and ra.started_at <= internal.now() and (ra.ended_at is null or ra.ended_at > internal.now()))
                        then 'chairman'
                        when m.member_type = 'advisor' then 'advisor' else 'member' end as role,
                   (select internal.iso(g.muted_until) from public.group_mutes g
                     where g.conversation_id = v_conv.id and g.user_id = m.user_id and g.lifted_at is null
                       and g.muted_until > internal.now()) as muted_until
              from public.members m
             where m.status = 'active' and internal.chat_group_member(v_conv.kind, v_conv.chapter_id, m.user_id)
             limit 500) x), '[]'::jsonb);
end $$;

revoke all on function internal.chat_caller(), internal.chat_notice_acked(uuid),
  internal.chat_message_json(public.messages, uuid, boolean), internal.chat_conversation_json(public.conversations, uuid),
  internal.chat_may_start(uuid, uuid), internal.chat_groups_for(uuid), internal.chat_conversations_for(uuid),
  internal.chat_notify_message(uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.chat_ack_notice(), public.chat_state(), public.list_conversations(),
  public.start_direct(uuid, uuid), public.send_message(uuid, text, uuid), public.get_conversation(uuid, bigint, int),
  public.mark_conversation_read(uuid, bigint), public.block_user(uuid), public.unblock_user(uuid), public.list_blocks(),
  public.group_members(uuid), public.chat_people(text)
  from public, anon;
grant execute on function public.chat_ack_notice(), public.chat_state(), public.list_conversations(),
  public.start_direct(uuid, uuid), public.send_message(uuid, text, uuid), public.get_conversation(uuid, bigint, int),
  public.mark_conversation_read(uuid, bigint), public.block_user(uuid), public.unblock_user(uuid), public.list_blocks(),
  public.group_members(uuid), public.chat_people(text)
  to authenticated;
