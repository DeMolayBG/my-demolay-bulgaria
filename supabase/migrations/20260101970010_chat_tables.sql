-- M2h.1 chat: conversations, participants, messages, blocks, group mutes, reports and the first-use notice.
-- Reads go through definer RPCs (20260101970050 and 20260101970060); nobody but the owner writes these tables
-- directly. A group's membership is derived from the registry (internal.chat_group_member), never stored;
-- conversation_participants holds the two members of a direct conversation and, for a group, only the read
-- pointer of whoever opened it.

create table public.conversations (
  id              uuid primary key default extensions.gen_random_uuid(),
  kind            text not null check (kind in ('direct', 'chapter_group', 'national_group')),
  chapter_id      uuid references public.chapters (id) on delete cascade,
  direct_key      text unique,
  created_by      uuid references public.members (user_id) on delete set null,
  created_at      timestamptz not null default internal.now(),
  last_message_at timestamptz,
  constraint conversations_kind_shape check (
       (kind = 'direct' and direct_key is not null and chapter_id is null)
    or (kind = 'chapter_group' and direct_key is null and chapter_id is not null)
    or (kind = 'national_group' and direct_key is null and chapter_id is null))
);
create unique index conversations_one_chapter_group on public.conversations (chapter_id) where kind = 'chapter_group';
create unique index conversations_one_national_group on public.conversations (kind) where kind = 'national_group';
create index conversations_created_by_idx on public.conversations (created_by, created_at) where kind = 'direct';
comment on table public.conversations is 'PII+MINORS: private and group conversations (M2h). Read through chat RPCs only.';

create table public.conversation_participants (
  conversation_id      uuid not null references public.conversations (id) on delete cascade,
  user_id              uuid not null references public.members (user_id) on delete cascade,
  last_read_message_id bigint,
  joined_at            timestamptz not null default internal.now(),
  primary key (conversation_id, user_id)
);
create index conversations_chapter_idx on public.conversations (chapter_id);
create index conversations_creator_idx on public.conversations (created_by);
create index conversation_participants_user_idx on public.conversation_participants (user_id);
comment on table public.conversation_participants is 'PII+MINORS: the two members of a direct conversation; read pointers of group readers.';

create table public.messages (
  id              bigint generated always as identity primary key,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id       uuid references public.members (user_id) on delete set null,
  body            text not null check (char_length(body) between 1 and 2000),
  request_id      uuid,
  created_at      timestamptz not null default internal.now(),
  hidden_at       timestamptz,
  hidden_by       uuid references public.members (user_id) on delete set null,
  hidden_reason   text check (hidden_reason in ('abuse', 'harassment', 'spam', 'personal_data', 'other')),
  constraint messages_hidden_shape check ((hidden_at is null) = (hidden_reason is null))
);
create index messages_conversation_idx on public.messages (conversation_id, id desc);
create index messages_sender_idx on public.messages (sender_id, created_at);
create index messages_hidden_by_idx on public.messages (hidden_by);
create index messages_created_idx on public.messages (created_at);
create unique index messages_request_idx on public.messages (sender_id, request_id) where request_id is not null;
comment on table public.messages is 'PII+MINORS: message bodies (plain text). Kept MESSAGE_RETENTION_MONTHS, then purged.';

create table public.user_blocks (
  blocker_id uuid not null references public.members (user_id) on delete cascade,
  blocked_id uuid not null references public.members (user_id) on delete cascade,
  created_at timestamptz not null default internal.now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index user_blocks_blocked_idx on public.user_blocks (blocked_id);
comment on table public.user_blocks is 'PII: who blocked whom. Visible to the blocker only.';

create table public.group_mutes (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id         uuid not null references public.members (user_id) on delete cascade,
  muted_by        uuid references public.members (user_id) on delete set null,
  reason          text not null check (reason in ('abuse', 'harassment', 'spam', 'other')),
  muted_until     timestamptz not null,
  created_at      timestamptz not null default internal.now(),
  lifted_at       timestamptz,
  primary key (conversation_id, user_id)
);
create index group_mutes_muted_by_idx on public.group_mutes (muted_by);
create index group_mutes_user_idx on public.group_mutes (user_id);
comment on table public.group_mutes is 'PII: mutes in a group chat (1 hour to 30 days).';

create table public.message_reports (
  id              uuid primary key default extensions.gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  message_id      bigint references public.messages (id) on delete set null,
  reporter_id     uuid references public.members (user_id) on delete set null,
  reason          text not null check (reason in ('abuse', 'harassment', 'inappropriate_adult', 'spam', 'personal_data', 'other')),
  note            text check (note is null or char_length(note) <= 500),
  status          text not null default 'open' check (status in ('open', 'closed')),
  created_at      timestamptz not null default internal.now(),
  closed_by       uuid references public.members (user_id) on delete set null,
  closed_at       timestamptz,
  outcome         text check (outcome in ('no_action', 'warned', 'member_suspended', 'referred')),
  outcome_note    text check (outcome_note is null or char_length(outcome_note) <= 500),
  constraint report_closed_shape check ((status = 'closed') = (closed_at is not null and outcome is not null))
);
create index message_reports_conversation_idx on public.message_reports (conversation_id, status);
create index message_reports_reporter_idx on public.message_reports (reporter_id, status);
create index message_reports_message_idx on public.message_reports (message_id);
create index message_reports_closed_by_idx on public.message_reports (closed_by);
create index message_reports_status_idx on public.message_reports (status, created_at desc);
comment on table public.message_reports is 'PII+MINORS: reports of conversations; the only key to the audited read.';

create table public.chat_users (
  user_id       uuid primary key references public.members (user_id) on delete cascade,
  notice_ack_at timestamptz
);
comment on table public.chat_users is 'PII: when a member accepted the safe messaging notice.';

-- Guard: a message is never edited (only the hide columns change) and never deleted, except by the
-- purge, which sets the transaction-local flag app.purging inside internal.messages_purge.
create function internal.messages_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if coalesce(pg_catalog.current_setting('app.purging', true), '') = 'on' then
      return old;
    end if;
    raise exception using errcode = 'PT403', message = 'chatDb.errors.forbidden', hint = 'permission_denied';
  end if;
  if new.id is distinct from old.id or new.conversation_id is distinct from old.conversation_id
     or new.body is distinct from old.body or new.created_at is distinct from old.created_at
     or new.request_id is distinct from old.request_id
     or (new.sender_id is distinct from old.sender_id and new.sender_id is not null) then
    raise exception using errcode = 'PT403', message = 'chatDb.errors.forbidden', hint = 'permission_denied';
  end if;
  return new;
end $$;

create trigger messages_guard before update or delete on public.messages
  for each row execute function internal.messages_guard();

revoke all on function internal.messages_guard() from public, anon, authenticated;
