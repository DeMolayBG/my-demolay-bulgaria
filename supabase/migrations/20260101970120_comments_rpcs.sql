-- M2h.2: the comment functions. The read rule is the post's own: app.can_view_post_row evaluated for the caller
-- on the post row (the function behind posts_select_member), and only a published post takes or shows comments.
-- Moderators of a news post are its reviewers (internal.post_reviewers: holders of post.approve and
-- post.publish for the post's target, chapter-level first) and system administrators. The parent_post subject is
-- refused with commentsDb.errors.notReadable until M2g adds public.parent_posts (follow-up noted in the PR).

create function internal.comments_caller() returns uuid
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
  return v_uid;
end $$;

-- The post a comment call is about, after the read rule. Unknown or unreadable: PT403 notReadable (the same
-- answer for both, so the call does not reveal that a post exists). Readable but not published: PT403
-- postNotPublished.
create function internal.comment_post(p_subject_type text, p_subject_id uuid) returns public.posts
language plpgsql stable security definer set search_path = '' as $$
declare
  v_post public.posts;
begin
  if coalesce(p_subject_type, '') not in ('post', 'parent_post') then
    perform internal.raise_validation('commentsDb.errors.invalidInput', pg_catalog.jsonb_build_object('subjectType', 'commentsDb.errors.invalidInput'));
  end if;
  if p_subject_type = 'parent_post' then
    perform internal.raise_forbidden('commentsDb.errors.notReadable', 'permission_denied');
  end if;
  select * into v_post from public.posts p where p.id = p_subject_id;
  if v_post.id is null
     or not app.can_view_post_row(v_post.status, v_post.audience_scope, v_post.chapter_ids, v_post.audience_visibility, v_post.author_id) then
    perform internal.raise_forbidden('commentsDb.errors.notReadable', 'permission_denied');
  end if;
  if v_post.status <> 'published' then
    perform internal.raise_forbidden('commentsDb.errors.postNotPublished', 'permission_denied');
  end if;
  return v_post;
end $$;

create function internal.comment_moderates(p_post uuid, p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m where m.user_id = p_uid and m.status = 'active')
     and (internal.can_for(p_uid, 'system.manage', '{}'::jsonb, internal.now())
          or p_uid = any (internal.post_reviewers(p_post)))
$$;

create function internal.comment_json(p_comment public.comments, p_viewer uuid, p_moderator boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'id', p_comment.id,
    'author', case when p_comment.deleted_at is not null or p_comment.author_id is null then null
                   when p_comment.hidden_at is not null and not p_moderator and p_comment.author_id is distinct from p_viewer then null
                   else internal.person_ref(p_comment.author_id) end,
    'body', case when p_comment.deleted_at is not null then null
                 when p_comment.hidden_at is not null and not p_moderator and p_comment.author_id is distinct from p_viewer then null
                 else p_comment.body end,
    'hidden', p_comment.hidden_at is not null and p_comment.deleted_at is null,
    'hiddenReason', case when p_moderator and p_comment.deleted_at is null then p_comment.hidden_reason end,
    'deleted', p_comment.deleted_at is not null,
    'createdAt', internal.iso(p_comment.created_at),
    'mine', p_viewer is not null and p_comment.author_id is not distinct from p_viewer)
$$;

create function public.add_comment(p_subject_type text, p_subject_id uuid, p_body text, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.comments_caller();
  v_post public.posts;
  v_body text := pg_catalog.btrim(coalesce(p_body, ''), E' \t\r\n');
  v_row public.comments;
begin
  if not internal.can_for(v_uid, 'comment.create', '{}'::jsonb, internal.now()) then
    perform internal.raise_forbidden('commentsDb.errors.forbidden', 'permission_denied');
  end if;
  v_post := internal.comment_post(p_subject_type, p_subject_id);
  if p_request_id is not null then
    select * into v_row from public.comments c where c.author_id = v_uid and c.request_id = p_request_id;
    if v_row.id is not null then
      return internal.comment_json(v_row, v_uid, internal.comment_moderates(v_post.id, v_uid));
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
  insert into public.comments (post_id, author_id, body, request_id)
  values (v_post.id, v_uid, v_body, p_request_id)
  returning * into v_row;
  perform internal.comments_notify_new(v_post.id, v_post.author_id, v_uid);
  return internal.comment_json(v_row, v_uid, internal.comment_moderates(v_post.id, v_uid));
end $$;

-- A page of comments: the newest p_limit (at most 50) before the cursor, returned oldest first, and the
-- caller's rights on the post.
create function public.list_comments(p_subject_type text, p_subject_id uuid, p_before timestamptz default null, p_limit int default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.comments_caller();
  v_post public.posts := internal.comment_post(p_subject_type, p_subject_id);
  v_limit int := least(greatest(coalesce(p_limit, 30), 1), 50);
  v_mod boolean := internal.comment_moderates(v_post.id, v_uid);
  v_items jsonb;
  v_more boolean;
begin
  with page as (
    select c.id, row_number() over (order by c.created_at desc, c.id desc) as rn
      from public.comments c
     where c.post_id = v_post.id and (p_before is null or c.created_at < p_before)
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

-- Visible (not hidden, not deleted) comments per post, only for posts the caller can read and that are
-- published; other ids are left out. At most 50 ids.
create function public.comment_counts(p_subject_type text, p_ids uuid[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.comments_caller();
begin
  if coalesce(p_subject_type, '') not in ('post', 'parent_post') or coalesce(cardinality(p_ids), 0) > 50 then
    perform internal.raise_validation('commentsDb.errors.invalidInput', pg_catalog.jsonb_build_object('ids', 'commentsDb.errors.invalidInput'));
  end if;
  if p_subject_type = 'parent_post' or v_uid is null then
    return '{}'::jsonb;
  end if;
  return coalesce((
    select pg_catalog.jsonb_object_agg(p.id, (select count(*) from public.comments c
                                               where c.post_id = p.id and c.hidden_at is null and c.deleted_at is null))
      from public.posts p
     where p.id = any (p_ids) and p.status = 'published'
       and app.can_view_post_row(p.status, p.audience_scope, p.chapter_ids, p.audience_visibility, p.author_id)), '{}'::jsonb);
end $$;

-- The comment a caller acts on, after the read rule of its post.
create function internal.comment_for(p_id uuid) returns public.comments
language plpgsql stable security definer set search_path = '' as $$
declare
  v_row public.comments;
begin
  select * into v_row from public.comments c where c.id = p_id;
  if v_row.id is null or v_row.post_id is null then
    perform internal.raise_not_found('commentsDb.errors.notFound');
  end if;
  perform internal.comment_post('post', v_row.post_id);
  return v_row;
end $$;

create function public.delete_comment(p_id uuid, p_request_id uuid default null) returns jsonb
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
  return internal.comment_json(v_row, v_uid, internal.comment_moderates(v_row.post_id, v_uid));
end $$;

create function public.hide_comment(p_id uuid, p_reason text, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.comments_caller();
  v_row public.comments := internal.comment_for(p_id);
  v_chapter uuid := (select p.chapter_id from public.posts p where p.id = v_row.post_id);
begin
  if not internal.comment_moderates(v_row.post_id, v_uid) then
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
    pg_catalog.jsonb_build_object('postId', v_row.post_id, 'reason', p_reason), null, false, p_request_id);
  if v_row.author_id is not null then
    perform internal.notify_users(array[v_row.author_id], 'chat', 'commentsDb.notifications.commentHidden', '{}'::jsonb,
      pg_catalog.jsonb_build_object('to', '/news/' || v_row.post_id::text, 'entityType', 'announcement', 'entityId', v_row.post_id),
      v_uid);
  end if;
  return internal.comment_json(v_row, v_uid, true);
end $$;

create function public.unhide_comment(p_id uuid, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.comments_caller();
  v_row public.comments := internal.comment_for(p_id);
  v_chapter uuid := (select p.chapter_id from public.posts p where p.id = v_row.post_id);
begin
  if not internal.comment_moderates(v_row.post_id, v_uid) then
    perform internal.raise_forbidden('commentsDb.errors.forbidden', 'permission_denied');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'comment.unhidden') or v_row.hidden_at is null then
    return internal.comment_json(v_row, v_uid, true);
  end if;
  update public.comments set hidden_at = null, hidden_by = null, hidden_reason = null
   where id = v_row.id returning * into v_row;
  perform internal.audit_append('comment.unhidden', 'comment', v_row.id::text, v_chapter, v_row.author_id,
    'messages.audit.commentUnhidden', '{}'::jsonb,
    pg_catalog.jsonb_build_object('postId', v_row.post_id), null, false, p_request_id);
  return internal.comment_json(v_row, v_uid, true);
end $$;

revoke all on function internal.comments_caller(), internal.comment_post(text, uuid), internal.comment_moderates(uuid, uuid),
  internal.comment_json(public.comments, uuid, boolean), internal.comment_for(uuid)
  from public, anon, authenticated;
revoke all on function public.add_comment(text, uuid, text, uuid), public.list_comments(text, uuid, timestamptz, int),
  public.comment_counts(text, uuid[]), public.delete_comment(uuid, uuid), public.hide_comment(uuid, text, uuid),
  public.unhide_comment(uuid, uuid)
  from public, anon;
grant execute on function public.add_comment(text, uuid, text, uuid), public.list_comments(text, uuid, timestamptz, int),
  public.comment_counts(text, uuid[]), public.delete_comment(uuid, uuid), public.hide_comment(uuid, text, uuid),
  public.unhide_comment(uuid, uuid)
  to authenticated;
