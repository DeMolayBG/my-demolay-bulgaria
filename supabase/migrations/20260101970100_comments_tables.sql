-- M2h.2: comments on news posts (and, once M2g lands public.parent_posts, on parents' posts). Flat, plain text,
-- no edit and no reactions. The author may delete their own (a tombstone: deleted_at set, body blanked);
-- a moderator of the post may hide one. Reads go through the definer RPCs of 970120 only.
-- parent_post_id has no foreign key yet: public.parent_posts belongs to M2g, and the RPCs refuse the
-- parent_post subject until the follow-up migration adds the key and the read rule.

create table public.comments (
  id             uuid primary key default extensions.gen_random_uuid(),
  post_id        uuid references public.posts (id) on delete cascade,
  parent_post_id uuid,
  author_id      uuid references public.members (user_id) on delete set null,
  body           text not null,
  request_id     uuid,
  created_at     timestamptz not null default internal.now(),
  deleted_at     timestamptz,
  hidden_at      timestamptz,
  hidden_by      uuid references public.members (user_id) on delete set null,
  hidden_reason  text check (hidden_reason in ('abuse', 'harassment', 'spam', 'personal_data', 'other')),
  constraint comments_one_subject check ((post_id is null) <> (parent_post_id is null)),
  constraint comments_body_length check (char_length(body) <= 1000 and (deleted_at is not null or char_length(body) >= 1)),
  constraint comments_tombstone check (deleted_at is null or body = ''),
  constraint comments_hidden_shape check ((hidden_at is null) = (hidden_reason is null))
);
create index comments_post_idx on public.comments (post_id, created_at);
create index comments_parent_post_idx on public.comments (parent_post_id, created_at);
create index comments_author_idx on public.comments (author_id, created_at);
create index comments_hidden_by_idx on public.comments (hidden_by);
create index comments_created_idx on public.comments (created_at);
create unique index comments_request_idx on public.comments (author_id, request_id) where request_id is not null;
comment on table public.comments is 'PII+MINORS: comments on posts (plain text). Kept MESSAGE_RETENTION_MONTHS, then purged.';

-- Guard: the only updates are the tombstone (deleted_at once, body to ''), the hide columns, and the
-- on-delete-set-null of a removed member. A delete happens only through the purge (transaction-local
-- flag app.comments_purging) or by cascade from a removed post.
create function internal.comments_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if coalesce(pg_catalog.current_setting('app.comments_purging', true), '') = 'on'
       or (old.post_id is not null and not exists (select 1 from public.posts p where p.id = old.post_id)) then
      return old;
    end if;
    raise exception using errcode = 'PT403', message = 'commentsDb.errors.forbidden', hint = 'permission_denied';
  end if;
  if new.id is distinct from old.id or new.post_id is distinct from old.post_id
     or new.parent_post_id is distinct from old.parent_post_id or new.created_at is distinct from old.created_at
     or new.request_id is distinct from old.request_id
     or (new.author_id is distinct from old.author_id and new.author_id is not null)
     or (old.deleted_at is not null and new.deleted_at is distinct from old.deleted_at)
     or (new.body is distinct from old.body and not (old.deleted_at is null and new.deleted_at is not null and new.body = '')) then
    raise exception using errcode = 'PT403', message = 'commentsDb.errors.forbidden', hint = 'permission_denied';
  end if;
  return new;
end $$;

create trigger comments_guard before update or delete on public.comments
  for each row execute function internal.comments_guard();

revoke all on function internal.comments_guard() from public, anon, authenticated;
