-- Follow-up of M2h.2 and M2g.8: comments on parents' posts. M2h built public.comments with a parent_post_id column
-- but no key, and its RPCs refused the parent_post subject (commentsDb.errors.notReadable) until M2g's
-- public.parent_posts reached main. It has; this migration wires the subject.
--
--  * comments.parent_post_id references public.parent_posts on delete cascade, as post_id references posts.
--    internal.comments_guard lets that cascade through (latest body: 20260101970100).
--  * The read rule is the parents' post's own: internal.parent_post_visible_to (20260101960210), and only a
--    published post takes or shows comments, as for news posts. Unknown or unreadable: PT403 notReadable;
--    readable but not published (the author's or a moderator's pending post): PT403 postNotPublished.
--  * Moderators of a parents' post are the holders of parents.moderate (the Executive Officer, the National
--    Representative and the National Secretary) and the system administrators (system.manage).
--  * The post's author (always a parent) is told of a new comment with its own keys, written for parents ("вие"),
--    dedupe key 'comment:parent_post:' || id, link /parents?post=<id>.
--  * Replaced with the same signatures (latest bodies: 20260101970120): add_comment, list_comments, comment_counts,
--    internal.comment_for, delete_comment, hide_comment, unhide_comment. The news-post path is unchanged line for
--    line; each function only gains the parent_post branch.

alter table public.comments
  add constraint comments_parent_post_fk foreign key (parent_post_id) references public.parent_posts (id) on delete cascade;

-- The guard of 20260101970100, with the cascade from a removed parents' post allowed like the one from a post.
create or replace function internal.comments_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if coalesce(pg_catalog.current_setting('app.comments_purging', true), '') = 'on'
       or (old.post_id is not null and not exists (select 1 from public.posts p where p.id = old.post_id))
       or (old.parent_post_id is not null and not exists (select 1 from public.parent_posts p where p.id = old.parent_post_id)) then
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

-- The parents' post a comment call is about, after its read rule (the same answers as internal.comment_post).
create function internal.comment_parent_post(p_id uuid) returns public.parent_posts
language plpgsql stable security definer set search_path = '' as $$
declare
  v_row public.parent_posts;
begin
  select * into v_row from public.parent_posts p where p.id = p_id;
  if v_row.id is null or not internal.parent_post_visible_to((select auth.uid()), v_row) then
    perform internal.raise_forbidden('commentsDb.errors.notReadable', 'permission_denied');
  end if;
  if v_row.status <> 'published' then
    perform internal.raise_forbidden('commentsDb.errors.postNotPublished', 'permission_denied');
  end if;
  return v_row;
end $$;

-- Moderators of every parents' post: holders of parents.moderate and system administrators, active.
create function internal.comment_parent_moderates(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m where m.user_id = p_uid and m.status = 'active')
     and (internal.can_for(p_uid, 'system.manage', '{}'::jsonb, internal.now())
          or internal.can_for(p_uid, 'parents.moderate', '{}'::jsonb, internal.now()))
$$;

-- Moderates the subject of this comment?
create function internal.comment_row_moderates(p_row public.comments, p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when p_row.parent_post_id is not null then internal.comment_parent_moderates(p_uid)
              else internal.comment_moderates(p_row.post_id, p_uid) end
$$;

-- The in-app link and entity of a comment's subject (notifications).
create function internal.comment_subject_link(p_row public.comments) returns jsonb
language sql immutable set search_path = '' as $$
  select case when p_row.parent_post_id is not null
    then pg_catalog.jsonb_build_object('to', '/parents?post=' || p_row.parent_post_id::text, 'entityType', 'parent_post', 'entityId', p_row.parent_post_id)
    else pg_catalog.jsonb_build_object('to', '/news/' || p_row.post_id::text, 'entityType', 'announcement', 'entityId', p_row.post_id) end
$$;

-- The author of a parents' post hears about a new comment: category chat, no body and no name, one unread per
-- post. Parents are addressed with "вие", so the keys are their own.
create function internal.comments_notify_new_parent(p_post uuid, p_author uuid, p_commenter uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_author is null then
    return;
  end if;
  perform internal.notify_users(array[p_author], 'chat', 'commentsDb.notifications.newParentComment', '{}'::jsonb,
    pg_catalog.jsonb_build_object('to', '/parents?post=' || p_post::text, 'entityType', 'parent_post', 'entityId', p_post),
    p_commenter, 'comment:parent_post:' || p_post::text);
end $$;

create or replace function public.add_comment(p_subject_type text, p_subject_id uuid, p_body text, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.comments_caller();
  v_post public.posts;
  v_parent public.parent_posts;
  v_mod boolean;
  v_body text := pg_catalog.btrim(coalesce(p_body, ''), E' \t\r\n');
  v_row public.comments;
begin
  if not internal.can_for(v_uid, 'comment.create', '{}'::jsonb, internal.now()) then
    perform internal.raise_forbidden('commentsDb.errors.forbidden', 'permission_denied');
  end if;
  if p_subject_type = 'parent_post' then
    v_parent := internal.comment_parent_post(p_subject_id);
    v_mod := internal.comment_parent_moderates(v_uid);
  else
    v_post := internal.comment_post(p_subject_type, p_subject_id);
    v_mod := internal.comment_moderates(v_post.id, v_uid);
  end if;
  if p_request_id is not null then
    select * into v_row from public.comments c where c.author_id = v_uid and c.request_id = p_request_id;
    if v_row.id is not null then
      return internal.comment_json(v_row, v_uid, v_mod);
    end if;
  end if;
  if char_length(v_body) not between 1 and app.limit('COMMENT_MAX_CHARS')
     or v_body ~ '[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]' then
    perform internal.raise_validation('commentsDb.errors.invalidBody', pg_catalog.jsonb_build_object('body', 'commentsDb.errors.invalidBody'));
  end if;
  if (select count(*) from public.comments c where c.author_id = v_uid and c.created_at > internal.now() - interval '10 minutes') >= 10
     or (select count(*) from public.comments c where c.author_id = v_uid and c.created_at > internal.now() - interval '1 day') >= 100 then
    raise exception using errcode = 'PT409', message = 'commentsDb.errors.rateLimited', hint = 'rate_limited';
  end if;
  insert into public.comments (post_id, parent_post_id, author_id, body, request_id)
  values (v_post.id, v_parent.id, v_uid, v_body, p_request_id)
  returning * into v_row;
  if v_parent.id is not null then
    perform internal.comments_notify_new_parent(v_parent.id, v_parent.author_id, v_uid);
  else
    perform internal.comments_notify_new(v_post.id, v_post.author_id, v_uid);
  end if;
  return internal.comment_json(v_row, v_uid, v_mod);
end $$;

create or replace function public.list_comments(p_subject_type text, p_subject_id uuid, p_before timestamptz default null, p_limit int default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.comments_caller();
  v_post public.posts;
  v_parent public.parent_posts;
  v_limit int := least(greatest(coalesce(p_limit, 30), 1), 50);
  v_mod boolean;
  v_items jsonb;
  v_more boolean;
begin
  if p_subject_type = 'parent_post' then
    v_parent := internal.comment_parent_post(p_subject_id);
    v_mod := internal.comment_parent_moderates(v_uid);
  else
    v_post := internal.comment_post(p_subject_type, p_subject_id);
    v_mod := internal.comment_moderates(v_post.id, v_uid);
  end if;
  with page as (
    select c.id, row_number() over (order by c.created_at desc, c.id desc) as rn
      from public.comments c
     where (case when v_parent.id is not null then c.parent_post_id = v_parent.id else c.post_id = v_post.id end)
       and (p_before is null or c.created_at < p_before)
     order by c.created_at desc, c.id desc
     limit v_limit + 1)
  select coalesce(pg_catalog.jsonb_agg(internal.comment_json(c, v_uid, v_mod) order by c.created_at, c.id)
                    filter (where p.rn <= v_limit), '[]'::jsonb),
         count(*) > v_limit
    into v_items, v_more
    from page p join public.comments c on c.id = p.id;
  return pg_catalog.jsonb_build_object(
    'items', v_items,
    'hasMore', coalesce(v_more, false),
    'canHide', v_mod,
    'canComment', internal.can_for(v_uid, 'comment.create', '{}'::jsonb, internal.now()));
end $$;

create or replace function public.comment_counts(p_subject_type text, p_ids uuid[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.comments_caller();
begin
  if coalesce(p_subject_type, '') not in ('post', 'parent_post') or coalesce(cardinality(p_ids), 0) > 50 then
    perform internal.raise_validation('commentsDb.errors.invalidInput', pg_catalog.jsonb_build_object('ids', 'commentsDb.errors.invalidInput'));
  end if;
  if v_uid is null then
    return '{}'::jsonb;
  end if;
  if p_subject_type = 'parent_post' then
    return coalesce((
      select pg_catalog.jsonb_object_agg(p.id, (select count(*) from public.comments c
                                                 where c.parent_post_id = p.id and c.hidden_at is null and c.deleted_at is null))
        from public.parent_posts p
       where p.id = any (p_ids) and p.status = 'published' and internal.parent_post_visible_to(v_uid, p)), '{}'::jsonb);
  end if;
  return coalesce((
    select pg_catalog.jsonb_object_agg(p.id, (select count(*) from public.comments c
                                               where c.post_id = p.id and c.hidden_at is null and c.deleted_at is null))
      from public.posts p
     where p.id = any (p_ids) and p.status = 'published'
       and app.can_view_post_row(p.status, p.audience_scope, p.chapter_ids, p.audience_visibility, p.author_id)), '{}'::jsonb);
end $$;

-- The comment a caller acts on, after the read rule of its subject.
create or replace function internal.comment_for(p_id uuid) returns public.comments
language plpgsql stable security definer set search_path = '' as $$
declare
  v_row public.comments;
begin
  select * into v_row from public.comments c where c.id = p_id;
  if v_row.id is null or (v_row.post_id is null and v_row.parent_post_id is null) then
    perform internal.raise_not_found('commentsDb.errors.notFound');
  end if;
  if v_row.parent_post_id is not null then
    perform internal.comment_parent_post(v_row.parent_post_id);
  else
    perform internal.comment_post('post', v_row.post_id);
  end if;
  return v_row;
end $$;

create or replace function public.delete_comment(p_id uuid, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.comments_caller();
  v_row public.comments := internal.comment_for(p_id);
begin
  if v_row.author_id is distinct from v_uid then
    perform internal.raise_forbidden('commentsDb.errors.forbidden', 'permission_denied');
  end if;
  if v_row.deleted_at is null then
    update public.comments set deleted_at = internal.now(), body = '' where id = v_row.id returning * into v_row;
  end if;
  return internal.comment_json(v_row, v_uid, internal.comment_row_moderates(v_row, v_uid));
end $$;

create or replace function public.hide_comment(p_id uuid, p_reason text, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.comments_caller();
  v_row public.comments := internal.comment_for(p_id);
  v_chapter uuid := (select p.chapter_id from public.posts p where p.id = v_row.post_id);
begin
  if not internal.comment_row_moderates(v_row, v_uid) then
    perform internal.raise_forbidden('commentsDb.errors.forbidden', 'permission_denied');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'comment.hidden') then
    return internal.comment_json(v_row, v_uid, true);
  end if;
  if coalesce(p_reason, '') not in ('abuse', 'harassment', 'spam', 'personal_data', 'other') then
    perform internal.raise_validation('commentsDb.errors.invalidInput', pg_catalog.jsonb_build_object('reason', 'commentsDb.errors.invalidInput'));
  end if;
  if v_row.hidden_at is not null or v_row.deleted_at is not null then
    return internal.comment_json(v_row, v_uid, true);
  end if;
  update public.comments set hidden_at = internal.now(), hidden_by = v_uid, hidden_reason = p_reason
   where id = v_row.id returning * into v_row;
  perform internal.audit_append('comment.hidden', 'comment', v_row.id::text, v_chapter, v_row.author_id,
    'messages.audit.commentHidden', '{}'::jsonb,
    case when v_row.parent_post_id is not null
         then pg_catalog.jsonb_build_object('parentPostId', v_row.parent_post_id, 'reason', p_reason)
         else pg_catalog.jsonb_build_object('postId', v_row.post_id, 'reason', p_reason) end,
    null, false, p_request_id);
  if v_row.author_id is not null then
    perform internal.notify_users(array[v_row.author_id], 'chat', 'commentsDb.notifications.commentHidden', '{}'::jsonb,
      internal.comment_subject_link(v_row), v_uid);
  end if;
  return internal.comment_json(v_row, v_uid, true);
end $$;

create or replace function public.unhide_comment(p_id uuid, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.comments_caller();
  v_row public.comments := internal.comment_for(p_id);
  v_chapter uuid := (select p.chapter_id from public.posts p where p.id = v_row.post_id);
begin
  if not internal.comment_row_moderates(v_row, v_uid) then
    perform internal.raise_forbidden('commentsDb.errors.forbidden', 'permission_denied');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'comment.unhidden') or v_row.hidden_at is null then
    return internal.comment_json(v_row, v_uid, true);
  end if;
  update public.comments set hidden_at = null, hidden_by = null, hidden_reason = null
   where id = v_row.id returning * into v_row;
  perform internal.audit_append('comment.unhidden', 'comment', v_row.id::text, v_chapter, v_row.author_id,
    'messages.audit.commentUnhidden', '{}'::jsonb,
    case when v_row.parent_post_id is not null
         then pg_catalog.jsonb_build_object('parentPostId', v_row.parent_post_id)
         else pg_catalog.jsonb_build_object('postId', v_row.post_id) end,
    null, false, p_request_id);
  return internal.comment_json(v_row, v_uid, true);
end $$;

-- One published parents' post by id, for the post's own page (/parents?post=<id>): the read rule of
-- internal.parent_post_visible_to; unknown and unreadable answer alike (PT404). The author's own post comes with
-- its rejection reason, as in list_my_parent_posts.
create function public.get_parent_post(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.parents_guard();
  v_row public.parent_posts;
begin
  select * into v_row from public.parent_posts p where p.id = p_id;
  if v_row.id is null or not internal.parent_post_visible_to(v_uid, v_row) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  return internal.parent_post_dto(v_row, v_row.author_id = v_uid);
end $$;

revoke all on function internal.comment_parent_post(uuid), internal.comment_parent_moderates(uuid),
  internal.comment_row_moderates(public.comments, uuid), internal.comment_subject_link(public.comments),
  internal.comments_notify_new_parent(uuid, uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.get_parent_post(uuid) from public, anon;
grant execute on function public.get_parent_post(uuid) to authenticated;
