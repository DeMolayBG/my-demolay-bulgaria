-- M2g.8: the parents' feed. Parents post an idea, a request or a proposal; a national moderator approves
-- each post before everyone signed in reads it. Plain text only (no links, images or attachments; the
-- parents' library of M2g.3 carries files). The same workflow shape as submit_post, publish_post and
-- return_post (…100080), in its own small table so the News rules stay out of it.
create table public.parent_posts (
  id            uuid primary key default gen_random_uuid(),
  author_id     uuid not null references public.members (user_id) on delete restrict,
  kind          text not null check (kind in ('idea', 'request', 'proposal')),
  title         text not null check (char_length(title) between 3 and 120),
  body          text not null check (char_length(body) between 10 and 4000),
  status        text not null check (status in ('pending', 'published', 'rejected', 'withdrawn')),
  created_at    timestamptz not null default internal.now(),
  published_at  timestamptz,
  decided_by    uuid references public.members (user_id) on delete restrict,
  decided_at    timestamptz,
  reject_reason text check (reject_reason is null or char_length(reject_reason) between 5 and 300)
);
comment on table public.parent_posts is 'PII+MINORS: posts of parents (ideas, requests, proposals). Published rows for holders of parents.read, own rows for the author, pending and rejected rows for holders of parents.moderate. Written only by the parents RPCs.';

create index parent_posts_feed_idx on public.parent_posts (status, published_at desc);
create index parent_posts_author_idx on public.parent_posts (author_id, created_at desc);
create index parent_posts_decided_by_idx on public.parent_posts (decided_by);

alter table public.parent_posts enable row level security;
alter table public.parent_posts force row level security;
