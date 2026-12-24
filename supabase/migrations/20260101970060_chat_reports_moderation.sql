-- M2h.1: reports, the audited read of a reported conversation, and group moderation (hide, mute).
-- report_read_conversation is the ONLY function that returns a direct conversation to a non-participant:
-- it needs a report, writes one chat.report_read audit row per call (ids and a count, never a body or a name)
-- and works on a closed report for 30 days after closing. Audit metadata holds ids and codes only.
-- ReportSummary {id, kind, chapterId, chapterName, reason, status, createdAt, closedAt, outcome, note, mine}

create function internal.chat_report_json(p_report public.message_reports, p_viewer uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'id', p_report.id,
    'conversationId', p_report.conversation_id,
    'kind', c.kind,
    'chapterId', c.chapter_id,
    'chapterName', (select internal.loc(ch.name_en, ch.name_bg) from public.chapters ch where ch.id = c.chapter_id),
    'messageId', p_report.message_id,
    'reason', p_report.reason,
    'note', p_report.note,
    'status', p_report.status,
    'createdAt', internal.iso(p_report.created_at),
    'closedAt', case when p_report.closed_at is null then null else internal.iso(p_report.closed_at) end,
    'outcome', p_report.outcome,
    'outcomeNote', p_report.outcome_note)
    from public.conversations c where c.id = p_report.conversation_id
$$;

create function internal.chat_require_reviewer(p_uid uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not internal.can_for(p_uid, 'chat.report.review', '{"chapterId":null,"level":"national"}'::jsonb, internal.now()) then
    perform internal.raise_forbidden('chatDb.errors.forbidden', 'permission_denied');
  end if;
end $$;

-- Reviewers: the system administrators (in-app and an e-mail they cannot switch off), plus, for a chapter
-- group, the chapter's moderators (in-app, through their own preferences). No name, no text, no members.
create function internal.chat_notify_reviewers(p_report public.message_reports) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_conv public.conversations;
  v_admins uuid[] := internal.audience_with_permission('chat.report.review', null);
  v_link jsonb := pg_catalog.jsonb_build_object('to', '/admin/reports?report=' || p_report.id::text,
                                                'entityType', 'message_report', 'entityId', p_report.id);
  v_params jsonb;
begin
  select * into v_conv from public.conversations where id = p_report.conversation_id;
  v_params := pg_catalog.jsonb_build_object('kind', v_conv.kind);
  perform internal.notify_users(v_admins, 'approvals', 'chatDb.notifications.reportOpened', v_params, v_link, p_report.reporter_id);
  insert into public.email_outbox (user_id, category, key, params, mode)
  select m.user_id, 'approvals', 'chatDb.notifications.reportOpened', v_params, 'immediate'
    from public.members m
   where m.user_id = any (v_admins) and m.status = 'active' and m.user_id is distinct from p_report.reporter_id
     and not exists (select 1 from public.email_outbox o
                      where o.user_id = m.user_id and o.key = 'chatDb.notifications.reportOpened'
                        and o.created_at = internal.now());
  if v_conv.kind = 'chapter_group' then
    perform internal.notify_users(
      (select coalesce(pg_catalog.array_agg(u), '{}'::uuid[])
         from pg_catalog.unnest(internal.audience_with_permission('chat.moderate', v_conv.chapter_id)) u
        where u <> all (v_admins)),
      'approvals', 'chatDb.notifications.reportOpened', v_params, null, p_report.reporter_id);
  end if;
end $$;

create function public.report_conversation(p_conversation uuid, p_message_id bigint default null, p_reason text default null,
  p_note text default null, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.chat_caller();
  v_conv public.conversations;
  v_note text := nullif(pg_catalog.btrim(coalesce(p_note, '')), '');
  v_report public.message_reports;
begin
  select * into v_conv from public.conversations where id = p_conversation;
  if v_conv.id is null or not internal.chat_can_read(v_conv.id, v_uid) then
    perform internal.raise_not_found('chatDb.errors.notFound');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'chat.conversation_reported') then
    select r.* into v_report from public.message_reports r
     where r.id = (select (a.metadata ->> 'reportId')::uuid from public.audit_log a
                    where a.actor_id = v_uid and a.request_id = p_request_id);
    return internal.chat_report_json(v_report, v_uid);
  end if;
  if coalesce(p_reason, '') not in ('abuse', 'harassment', 'inappropriate_adult', 'spam', 'personal_data', 'other') then
    perform internal.raise_validation('chatDb.errors.invalidInput', pg_catalog.jsonb_build_object('reason', 'chatDb.errors.invalidInput'));
  end if;
  if v_note is not null and char_length(v_note) > 500 then
    perform internal.raise_validation('chatDb.errors.invalidInput', pg_catalog.jsonb_build_object('note', 'chatDb.errors.invalidInput'));
  end if;
  if p_message_id is not null and not exists (select 1 from public.messages m where m.id = p_message_id and m.conversation_id = v_conv.id) then
    perform internal.raise_validation('chatDb.errors.invalidInput', pg_catalog.jsonb_build_object('message', 'chatDb.errors.invalidInput'));
  end if;
  if (select count(*) from public.message_reports r where r.reporter_id = v_uid and r.status = 'open') >= 3 then
    perform internal.raise_conflict('chatDb.errors.tooManyReports');
  end if;
  insert into public.message_reports (conversation_id, message_id, reporter_id, reason, note)
  values (v_conv.id, p_message_id, v_uid, p_reason, v_note)
  returning * into v_report;
  perform internal.audit_append('chat.conversation_reported', 'conversation', v_conv.id::text, v_conv.chapter_id, null,
    'messages.audit.chatConversationReported', '{}'::jsonb,
    pg_catalog.jsonb_build_object('reportId', v_report.id, 'reason', v_report.reason, 'kind', v_conv.kind),
    null, false, p_request_id);
  perform internal.chat_notify_reviewers(v_report);
  return internal.chat_report_json(v_report, v_uid);
end $$;

create function public.reports_list(p_status text default 'open') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.chat_caller();
begin
  perform internal.chat_require_reviewer(v_uid);
  if coalesce(p_status, '') not in ('open', 'closed', 'all') then
    perform internal.raise_validation('chatDb.errors.invalidInput', pg_catalog.jsonb_build_object('status', 'chatDb.errors.invalidInput'));
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(internal.chat_report_json(r, v_uid) order by r.created_at desc, r.id)
      from (select * from public.message_reports x where p_status = 'all' or x.status = p_status
             order by x.created_at desc, x.id limit 100) r), '[]'::jsonb);
end $$;

-- The audited read: the whole conversation (hidden messages included and marked), keyset by id, at most
-- 200 per call, with the participants' names. One chat.report_read audit row per call.
create function public.report_read_conversation(p_report uuid, p_before bigint default null, p_limit int default 100) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.chat_caller();
  v_report public.message_reports;
  v_conv public.conversations;
  v_limit int := least(greatest(coalesce(p_limit, 100), 1), 200);
  v_items jsonb;
begin
  perform internal.chat_require_reviewer(v_uid);
  select * into v_report from public.message_reports where id = p_report;
  if v_report.id is null then
    perform internal.raise_not_found('chatDb.errors.notFound');
  end if;
  if v_report.status = 'closed' and v_report.closed_at < internal.now() - interval '30 days' then
    perform internal.raise_forbidden('chatDb.errors.reportClosedTooLong', 'permission_denied');
  end if;
  select * into v_conv from public.conversations where id = v_report.conversation_id;
  select coalesce(pg_catalog.jsonb_agg(internal.chat_message_json(m, v_uid, true) order by m.id desc), '[]'::jsonb)
    into v_items
    from (select * from public.messages x where x.conversation_id = v_conv.id and (p_before is null or x.id < p_before)
           order by x.id desc limit v_limit) m;
  perform internal.audit_append('chat.report_read', 'message_report', v_report.id::text, v_conv.chapter_id, null,
    'messages.audit.chatReportRead', '{}'::jsonb,
    pg_catalog.jsonb_build_object('reportId', v_report.id, 'count', pg_catalog.jsonb_array_length(v_items)));
  return pg_catalog.jsonb_build_object(
    'report', internal.chat_report_json(v_report, v_uid),
    'participants', case when v_conv.kind = 'direct' then
        coalesce((select pg_catalog.jsonb_agg(internal.person_ref(p.user_id) order by p.joined_at, p.user_id)
                    from public.conversation_participants p where p.conversation_id = v_conv.id), '[]'::jsonb)
      else '[]'::jsonb end,
    'messages', v_items,
    'hasMore', (select count(*) from public.messages x where x.conversation_id = v_conv.id
                  and (p_before is null or x.id < p_before)) > v_limit);
end $$;

create function public.report_close(p_report uuid, p_outcome text, p_note text default null, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.chat_caller();
  v_report public.message_reports;
  v_note text := nullif(pg_catalog.btrim(coalesce(p_note, '')), '');
  v_chapter uuid;
begin
  perform internal.chat_require_reviewer(v_uid);
  select * into v_report from public.message_reports where id = p_report for update;
  if v_report.id is null then
    perform internal.raise_not_found('chatDb.errors.notFound');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'chat.report_closed') then
    return internal.chat_report_json(v_report, v_uid);
  end if;
  if coalesce(p_outcome, '') not in ('no_action', 'warned', 'member_suspended', 'referred') then
    perform internal.raise_validation('chatDb.errors.invalidInput', pg_catalog.jsonb_build_object('outcome', 'chatDb.errors.invalidInput'));
  end if;
  if v_note is not null and char_length(v_note) > 500 then
    perform internal.raise_validation('chatDb.errors.invalidInput', pg_catalog.jsonb_build_object('note', 'chatDb.errors.invalidInput'));
  end if;
  if v_report.status <> 'open' then
    perform internal.raise_conflict('chatDb.errors.reportNotOpen');
  end if;
  update public.message_reports
     set status = 'closed', closed_by = v_uid, closed_at = internal.now(), outcome = p_outcome, outcome_note = v_note
   where id = v_report.id
  returning * into v_report;
  select c.chapter_id into v_chapter from public.conversations c where c.id = v_report.conversation_id;
  perform internal.audit_append('chat.report_closed', 'message_report', v_report.id::text, v_chapter, null,
    'messages.audit.chatReportClosed', '{}'::jsonb,
    pg_catalog.jsonb_build_object('reportId', v_report.id, 'outcome', v_report.outcome), null, false, p_request_id);
  perform internal.notify_users(array[v_report.reporter_id], 'chat', 'chatDb.notifications.reportClosed', '{}'::jsonb, null, v_uid);
  return internal.chat_report_json(v_report, v_uid);
end $$;

-- Moderation of a group message. A direct conversation is never moderated (report it instead).
create function internal.chat_moderated_message(p_message bigint, p_uid uuid) returns public.messages
language plpgsql security definer set search_path = '' as $$
declare
  v_msg public.messages;
  v_conv public.conversations;
begin
  select * into v_msg from public.messages where id = p_message for update;
  if v_msg.id is null then
    perform internal.raise_not_found('chatDb.errors.notFound');
  end if;
  select * into v_conv from public.conversations where id = v_msg.conversation_id;
  if not internal.chat_can_read(v_conv.id, p_uid) then
    perform internal.raise_not_found('chatDb.errors.notFound');
  end if;
  if v_conv.kind = 'direct' then
    perform internal.raise_forbidden('chatDb.errors.directNotModerated', 'permission_denied');
  end if;
  if not internal.chat_can_moderate(v_conv.kind, v_conv.chapter_id, p_uid) then
    perform internal.raise_forbidden('chatDb.errors.forbidden', 'permission_denied');
  end if;
  return v_msg;
end $$;

create function public.hide_message(p_message bigint, p_reason text, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.chat_caller();
  v_msg public.messages := internal.chat_moderated_message(p_message, v_uid);
  v_chapter uuid := (select c.chapter_id from public.conversations c where c.id = v_msg.conversation_id);
begin
  if internal.audit_replay(v_uid, p_request_id, 'chat.message_hidden') then
    return internal.chat_message_json(v_msg, v_uid, true);
  end if;
  if coalesce(p_reason, '') not in ('abuse', 'harassment', 'spam', 'personal_data', 'other') then
    perform internal.raise_validation('chatDb.errors.invalidInput', pg_catalog.jsonb_build_object('reason', 'chatDb.errors.invalidInput'));
  end if;
  if v_msg.hidden_at is not null then
    return internal.chat_message_json(v_msg, v_uid, true);
  end if;
  update public.messages set hidden_at = internal.now(), hidden_by = v_uid, hidden_reason = p_reason
   where id = v_msg.id returning * into v_msg;
  perform internal.audit_append('chat.message_hidden', 'conversation', v_msg.conversation_id::text, v_chapter, v_msg.sender_id,
    'messages.audit.chatMessageHidden', '{}'::jsonb,
    pg_catalog.jsonb_build_object('messageId', v_msg.id, 'reason', p_reason), null, false, p_request_id);
  perform internal.notify_users(array[v_msg.sender_id], 'chat', 'chatDb.notifications.messageHidden', '{}'::jsonb, null, v_uid);
  return internal.chat_message_json(v_msg, v_uid, true);
end $$;

create function public.unhide_message(p_message bigint, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.chat_caller();
  v_msg public.messages := internal.chat_moderated_message(p_message, v_uid);
  v_chapter uuid := (select c.chapter_id from public.conversations c where c.id = v_msg.conversation_id);
begin
  if internal.audit_replay(v_uid, p_request_id, 'chat.message_unhidden') or v_msg.hidden_at is null then
    return internal.chat_message_json(v_msg, v_uid, true);
  end if;
  update public.messages set hidden_at = null, hidden_by = null, hidden_reason = null
   where id = v_msg.id returning * into v_msg;
  perform internal.audit_append('chat.message_unhidden', 'conversation', v_msg.conversation_id::text, v_chapter, v_msg.sender_id,
    'messages.audit.chatMessageUnhidden', '{}'::jsonb,
    pg_catalog.jsonb_build_object('messageId', v_msg.id), null, false, p_request_id);
  return internal.chat_message_json(v_msg, v_uid, true);
end $$;

create function internal.chat_moderated_group(p_conversation uuid, p_uid uuid) returns public.conversations
language plpgsql security definer set search_path = '' as $$
declare
  v_conv public.conversations;
begin
  select * into v_conv from public.conversations where id = p_conversation;
  if v_conv.id is null or not internal.chat_can_read(v_conv.id, p_uid) then
    perform internal.raise_not_found('chatDb.errors.notFound');
  end if;
  if v_conv.kind = 'direct' then
    perform internal.raise_forbidden('chatDb.errors.directNotModerated', 'permission_denied');
  end if;
  if not internal.chat_can_moderate(v_conv.kind, v_conv.chapter_id, p_uid) then
    perform internal.raise_forbidden('chatDb.errors.forbidden', 'permission_denied');
  end if;
  return v_conv;
end $$;

-- Mute a member of the group for 1 to 720 hours. Never the moderator, never a system administrator, never
-- someone outside the group. A later mute replaces the earlier one.
create function public.mute_member(p_conversation uuid, p_user uuid, p_hours int, p_reason text, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.chat_caller();
  v_conv public.conversations := internal.chat_moderated_group(p_conversation, v_uid);
  v_until timestamptz;
begin
  if internal.audit_replay(v_uid, p_request_id, 'chat.member_muted') then
    return pg_catalog.jsonb_build_object('userId', p_user, 'mutedUntil',
      (select internal.iso(g.muted_until) from public.group_mutes g where g.conversation_id = v_conv.id and g.user_id = p_user));
  end if;
  if p_hours is null or p_hours not between 1 and 720 then
    perform internal.raise_validation('chatDb.errors.invalidInput', pg_catalog.jsonb_build_object('hours', 'chatDb.errors.invalidInput'));
  end if;
  if coalesce(p_reason, '') not in ('abuse', 'harassment', 'spam', 'other') then
    perform internal.raise_validation('chatDb.errors.invalidInput', pg_catalog.jsonb_build_object('reason', 'chatDb.errors.invalidInput'));
  end if;
  if p_user is null or p_user = v_uid or not internal.chat_group_member(v_conv.kind, v_conv.chapter_id, p_user)
     or internal.can_for(p_user, 'chat.report.review', '{"chapterId":null,"level":"national"}'::jsonb, internal.now()) then
    perform internal.raise_forbidden('chatDb.errors.forbidden', 'permission_denied');
  end if;
  v_until := internal.now() + pg_catalog.make_interval(hours => p_hours);
  insert into public.group_mutes (conversation_id, user_id, muted_by, reason, muted_until)
  values (v_conv.id, p_user, v_uid, p_reason, v_until)
  on conflict (conversation_id, user_id) do update
    set muted_by = excluded.muted_by, reason = excluded.reason, muted_until = excluded.muted_until,
        created_at = internal.now(), lifted_at = null;
  perform internal.audit_append('chat.member_muted', 'conversation', v_conv.id::text, v_conv.chapter_id, p_user,
    'messages.audit.chatMemberMuted', '{}'::jsonb,
    pg_catalog.jsonb_build_object('hours', p_hours, 'reason', p_reason), null, false, p_request_id);
  perform internal.notify_users(array[p_user], 'chat', 'chatDb.notifications.muted',
    pg_catalog.jsonb_build_object('until', internal.iso(v_until)), null, v_uid);
  return pg_catalog.jsonb_build_object('userId', p_user, 'mutedUntil', internal.iso(v_until));
end $$;

create function public.unmute_member(p_conversation uuid, p_user uuid, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.chat_caller();
  v_conv public.conversations := internal.chat_moderated_group(p_conversation, v_uid);
begin
  if internal.audit_replay(v_uid, p_request_id, 'chat.member_unmuted')
     or not exists (select 1 from public.group_mutes g where g.conversation_id = v_conv.id and g.user_id = p_user
                     and g.lifted_at is null and g.muted_until > internal.now()) then
    return pg_catalog.jsonb_build_object('userId', p_user, 'mutedUntil', null);
  end if;
  update public.group_mutes set lifted_at = internal.now() where conversation_id = v_conv.id and user_id = p_user;
  perform internal.audit_append('chat.member_unmuted', 'conversation', v_conv.id::text, v_conv.chapter_id, p_user,
    'messages.audit.chatMemberUnmuted', '{}'::jsonb, '{}'::jsonb, null, false, p_request_id);
  return pg_catalog.jsonb_build_object('userId', p_user, 'mutedUntil', null);
end $$;

revoke all on function internal.chat_report_json(public.message_reports, uuid), internal.chat_require_reviewer(uuid),
  internal.chat_notify_reviewers(public.message_reports), internal.chat_moderated_message(bigint, uuid),
  internal.chat_moderated_group(uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.report_conversation(uuid, bigint, text, text, uuid), public.reports_list(text),
  public.report_read_conversation(uuid, bigint, int), public.report_close(uuid, text, text, uuid),
  public.hide_message(bigint, text, uuid), public.unhide_message(bigint, uuid),
  public.mute_member(uuid, uuid, int, text, uuid), public.unmute_member(uuid, uuid, uuid)
  from public, anon;
grant execute on function public.report_conversation(uuid, bigint, text, text, uuid), public.reports_list(text),
  public.report_read_conversation(uuid, bigint, int), public.report_close(uuid, text, text, uuid),
  public.hide_message(bigint, text, uuid), public.unhide_message(bigint, uuid),
  public.mute_member(uuid, uuid, int, text, uuid), public.unmute_member(uuid, uuid, uuid)
  to authenticated;
