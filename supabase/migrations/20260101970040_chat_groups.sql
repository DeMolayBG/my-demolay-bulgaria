-- M2h.1: the group conversations and the membership rules. One chapter group per chapter of kind 'chapter'
-- (the registry's placeholders get none) and one national group. Membership is derived, never stored:
--   chapter group: active members of type active, senior or advisor whose chapter is the group's, plus the
--                  holder of ch_chairman for that chapter;
--   national group: active members of type active, senior or advisor, plus every national role holder.
-- Parents are in no group. A suspended or pending member is in nothing.

-- Holds an office: any current role assignment (chapter or national).
create function internal.chat_office_holder(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.role_assignments ra
     where ra.user_id = p_uid and ra.started_at <= internal.now()
       and (ra.ended_at is null or ra.ended_at > internal.now()))
$$;

create function internal.chat_group_member(p_kind text, p_chapter uuid, p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.members m
     where m.user_id = p_uid and m.status = 'active'
       and case p_kind
         when 'chapter_group' then
              (m.member_type in ('active', 'senior', 'advisor') and m.chapter_id = p_chapter)
           or exists (select 1 from public.role_assignments ra
                       where ra.user_id = p_uid and ra.role = 'ch_chairman' and p_chapter = any (ra.chapter_ids)
                         and ra.started_at <= internal.now() and (ra.ended_at is null or ra.ended_at > internal.now()))
         when 'national_group' then
              m.member_type in ('active', 'senior', 'advisor')
           or exists (select 1 from public.role_assignments ra join app.roles r on r.code = ra.role
                       where ra.user_id = p_uid and r.level = 'national'
                         and ra.started_at <= internal.now() and (ra.ended_at is null or ra.ended_at > internal.now()))
         else false end)
$$;

-- Moderates a group: chat.moderate covering the group's chapter; the national group needs a national grant,
-- which only the system administrator holds. Never a direct conversation.
create function internal.chat_can_moderate(p_kind text, p_chapter uuid, p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case p_kind
    when 'chapter_group' then internal.can_for(p_uid, 'chat.moderate', pg_catalog.jsonb_build_object('chapterId', p_chapter), internal.now())
    when 'national_group' then internal.can_for(p_uid, 'chat.moderate', '{"chapterId":null,"level":"national"}'::jsonb, internal.now())
    else false end
    and exists (select 1 from public.members m where m.user_id = p_uid and m.status = 'active')
$$;

-- Reads a conversation: a participant of a direct one; a member or a moderator of a group.
create function internal.chat_can_read(p_conversation uuid, p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.conversations c
     where c.id = p_conversation
       and case c.kind
         when 'direct' then exists (select 1 from public.conversation_participants p
                                     where p.conversation_id = c.id and p.user_id = p_uid)
         else internal.chat_group_member(c.kind, c.chapter_id, p_uid)
           or internal.chat_can_moderate(c.kind, c.chapter_id, p_uid) end)
    and exists (select 1 from public.members m where m.user_id = p_uid and m.status = 'active')
$$;

-- A new chapter of kind 'chapter' gets its group.
create function internal.chat_chapter_group() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'chapter' then
    insert into public.conversations (kind, chapter_id) values ('chapter_group', new.id)
    on conflict do nothing;
  end if;
  return new;
end $$;

create trigger chapters_chat_group after insert or update of kind on public.chapters
  for each row execute function internal.chat_chapter_group();

insert into public.conversations (kind) values ('national_group') on conflict do nothing;
insert into public.conversations (kind, chapter_id)
  select 'chapter_group', c.id from public.chapters c where c.kind = 'chapter'
  on conflict do nothing;

revoke all on function internal.chat_office_holder(uuid), internal.chat_group_member(text, uuid, uuid),
  internal.chat_can_moderate(text, uuid, uuid), internal.chat_can_read(uuid, uuid), internal.chat_chapter_group()
  from public, anon, authenticated;
