-- M2j.1: engagement (important posts, read confirmations, polls, guest counts, phone notifications), the columns and tables.
-- Every new table: RLS enabled and forced, no write grant to anyone (writes only through the band 99 definer functions),
-- indexed foreign keys. Enums are text plus check.

-- ---- posts: the important flag and the read confirmation ------------------------------------------------------------
alter table public.posts
  add column important boolean not null default false,
  add column ack_required boolean not null default false,
  -- days after publication at which the one reminder goes out; null = no reminder
  add column ack_reminder_days int check (ack_reminder_days is null or ack_reminder_days in (1, 3, 7)),
  -- set at publication from ack_reminder_days; null means no reminder
  add column ack_reminder_at timestamptz,
  -- when the scheduled job sent the reminder (it is sent once)
  add column ack_reminded_at timestamptz,
  add constraint posts_ack_reminder_needs_ack check (ack_required or (ack_reminder_days is null and ack_reminder_at is null));
comment on column public.posts.important is 'M2j: an important post reaches every reader by e-mail and push whatever their settings; capped per audience and week.';
comment on column public.posts.ack_required is 'M2j: readers are asked to confirm they have read the post.';
create index posts_important_idx on public.posts (published_at) where important and status = 'published';
create index posts_ack_reminder_idx on public.posts (ack_reminder_at) where ack_required and ack_reminded_at is null and ack_reminder_at is not null;

create table public.post_acks (
  post_id  uuid not null references public.posts (id) on delete cascade,
  user_id  uuid not null references public.members (user_id) on delete cascade,
  acked_at timestamptz not null default internal.now(),
  primary key (post_id, user_id)
);
create index post_acks_user_idx on public.post_acks (user_id);
comment on table public.post_acks is 'PII+MINORS: who confirmed reading a post, and when. Written only by post_ack.';

-- ---- polls ----------------------------------------------------------------------------------------------------------
create table public.polls (
  id          uuid primary key default extensions.gen_random_uuid(),
  post_id     uuid references public.posts (id) on delete cascade,
  event_id    uuid references public.events (id) on delete cascade,
  question_bg text not null default '' check (char_length(question_bg) <= 300),
  question_en text not null default '' check (char_length(question_en) <= 300),
  kind        text not null check (kind in ('single', 'multiple')),
  max_choices int check (max_choices is null or max_choices between 2 and 10),
  results     text not null check (results in ('named', 'anonymous')),
  closes_at   timestamptz not null,
  closed_early_at timestamptz,
  created_by  uuid not null references public.members (user_id) on delete restrict,
  created_at  timestamptz not null default internal.now(),
  updated_at  timestamptz not null default internal.now(),
  constraint polls_one_target check ((post_id is null) <> (event_id is null)),
  constraint polls_question_present check (char_length(btrim(question_bg)) + char_length(btrim(question_en)) > 0),
  constraint polls_max_choices_kind check (kind = 'multiple' or max_choices is null)
);
-- full unique indexes (NULLs never collide), so each foreign key also leads an index
create unique index polls_post_key on public.polls (post_id);
create unique index polls_event_key on public.polls (event_id);
create index polls_created_by_idx on public.polls (created_by);
comment on table public.polls is 'PII: one poll on a post or an event. Written only by the poll RPCs.';

create table public.poll_options (
  id       uuid primary key default extensions.gen_random_uuid(),
  poll_id  uuid not null references public.polls (id) on delete cascade,
  position int not null check (position between 0 and 9),
  label_bg text not null default '' check (char_length(label_bg) <= 120),
  label_en text not null default '' check (char_length(label_en) <= 120),
  constraint poll_options_label_present check (char_length(btrim(label_bg)) + char_length(btrim(label_en)) > 0),
  constraint poll_options_position_key unique (poll_id, position) deferrable initially deferred
);
comment on table public.poll_options is 'The 2 to 10 options of a poll.';

-- user_id is kept only to enforce one vote per person; for an anonymous poll it never leaves the database.
create table public.poll_votes (
  poll_id   uuid not null references public.polls (id) on delete cascade,
  option_id uuid not null references public.poll_options (id) on delete cascade,
  user_id   uuid not null references public.members (user_id) on delete cascade,
  voted_at  timestamptz not null default internal.now(),
  primary key (poll_id, option_id, user_id)
);
create index poll_votes_option_idx on public.poll_votes (option_id);
create index poll_votes_user_idx on public.poll_votes (user_id, poll_id);
comment on table public.poll_votes is 'PII+MINORS: poll choices. For an anonymous poll user_id is never returned to anyone.';

-- ---- guests ---------------------------------------------------------------------------------------------------------
alter table public.events
  add column guests_allowed int not null default 0 check (guests_allowed between 0 and 10);
comment on column public.events.guests_allowed is 'M2j: the most guests one member may bring; 0 = none.';
alter table public.rsvps
  add column guests int not null default 0 check (guests >= 0),
  add constraint rsvps_guests_only_going check (status = 'going' or guests = 0);
comment on column public.rsvps.guests is 'M2j: guests coming with a member who replied going. Guests are never named.';

-- ---- push -----------------------------------------------------------------------------------------------------------
create table public.push_subscriptions (
  id          uuid primary key default extensions.gen_random_uuid(),
  user_id     uuid not null references public.members (user_id) on delete cascade,
  endpoint    text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh      text not null check (char_length(p256dh) between 1 and 200),
  auth        text not null check (char_length(auth) between 1 and 100),
  user_agent  text not null default '' check (char_length(user_agent) <= 200),
  created_at  timestamptz not null default internal.now(),
  last_ok_at  timestamptz,
  failures    int not null default 0 check (failures >= 0)
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);
comment on table public.push_subscriptions is 'PII: Web Push subscriptions per device. Own rows only; the sender reads them through push_claim.';

-- Mirrors email_outbox. title_key is a fixed per-category title, never the post title, a name or a chapter (payload rule).
create table public.push_outbox (
  id              uuid primary key default extensions.gen_random_uuid(),
  subscription_id uuid not null references public.push_subscriptions (id) on delete cascade,
  user_id         uuid not null references public.members (user_id) on delete cascade,
  category        text not null check (category in ('announcements', 'events', 'resources', 'chapter', 'approvals', 'account', 'system', 'chat')),
  title_key       text not null check (title_key ~ '^push\.titles\.[a-zA-Z]+$'),
  link            text check (link is null or link ~ '^/(?!/)[A-Za-z0-9/_?=&.-]*$'),
  state           text not null default 'pending' check (state in ('pending', 'sent', 'failed', 'skipped')),
  attempts        int not null default 0,
  last_error      text,
  next_attempt_at timestamptz not null default internal.now(),
  locked_by       text,
  locked_until    timestamptz,
  created_at      timestamptz not null default internal.now(),
  sent_at         timestamptz
);
create index push_outbox_subscription_idx on public.push_outbox (subscription_id);
create index push_outbox_user_idx on public.push_outbox (user_id);
create index push_outbox_pending_idx on public.push_outbox (state, next_attempt_at) where state = 'pending';
comment on table public.push_outbox is 'Push queue for push-send. Holds no text: a title key per category and a link path. service_role only.';

do $$
declare
  t text;
begin
  foreach t in array array['post_acks', 'polls', 'poll_options', 'poll_votes', 'push_subscriptions', 'push_outbox'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- push_subscriptions: a member may list the own devices (not their keys); the functions write.
grant select (id, user_id, user_agent, created_at, last_ok_at) on public.push_subscriptions to authenticated;
create policy push_subscriptions_select_own on public.push_subscriptions for select to authenticated
  using (user_id = (select auth.uid()));
