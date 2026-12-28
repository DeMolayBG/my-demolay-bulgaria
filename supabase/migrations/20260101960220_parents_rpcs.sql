-- M2g.8: the parents' feed RPCs. A parent submits; a national moderator (not the author) approves or
-- rejects; the author withdraws; everyone signed in and active reads the published feed. Every write is
-- idempotent by p_request_id (audit_replay) and leaves one audit row.

-- The DTO. rejectReason only when p_with_reason (the author's own list); authorName is the display name.
create function internal.parent_post_dto(p_row public.parent_posts, p_with_reason boolean default false) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'id', p_row.id,
    'kind', p_row.kind,
    'title', p_row.title,
    'body', p_row.body,
    'status', p_row.status,
    'authorName', internal.member_name(p_row.author_id),
    'createdAt', internal.iso(p_row.created_at),
    'publishedAt', case when p_row.published_at is null then null else internal.iso(p_row.published_at) end,
    'decidedAt', case when p_row.decided_at is null then null else internal.iso(p_row.decided_at) end,
    'rejectReason', case when p_with_reason then p_row.reject_reason else null end)
$$;

create function internal.parents_guard() returns uuid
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

-- The row behind a replayed request of this caller, or not found.
create function internal.parents_replayed(p_uid uuid, p_request_id uuid) returns public.parent_posts
language plpgsql stable security definer set search_path = '' as $$
declare
  v_row public.parent_posts;
begin
  select p.* into v_row from public.parent_posts p
   where p.id::text = (select a.entity_id from public.audit_log a where a.actor_id = p_uid and a.request_id = p_request_id);
  if not found then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  return v_row;
end $$;

-- A pending post locked for a decision: moderators only, never the author.
create function internal.parents_lock_for_review(p_id uuid, p_uid uuid) returns public.parent_posts
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.parent_posts;
begin
  if not app.can_anywhere('parents.moderate') then
    perform internal.raise_forbidden('parentsDb.errors.forbidden', 'permission_denied');
  end if;
  select * into v_row from public.parent_posts p where p.id = p_id for update;
  if not found or v_row.status in ('withdrawn') then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if v_row.author_id = p_uid then
    perform internal.raise_forbidden('parentsDb.errors.ownPost', 'own_item');
  end if;
  if v_row.status <> 'pending' then
    perform internal.raise_conflict('parentsDb.errors.invalidState');
  end if;
  return v_row;
end $$;

-- ---------------------------------------------------------------------------------------------
-- submit_parent_post
-- ---------------------------------------------------------------------------------------------
create function public.submit_parent_post(p_input jsonb, p_request_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.parents_guard();
  v_kind text := p_input ->> 'kind';
  v_title text := btrim(coalesce(p_input ->> 'title', ''));
  v_body text := btrim(coalesce(p_input ->> 'body', ''));
  v_fields jsonb := '{}'::jsonb;
  v_row public.parent_posts;
begin
  if not app.can_anywhere('parents.post') then
    perform internal.raise_forbidden('parentsDb.errors.forbidden', 'permission_denied');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'parent_post.submitted') then
    return internal.parent_post_dto(internal.parents_replayed(v_uid, p_request_id), true);
  end if;
  if v_kind is null or v_kind not in ('idea', 'request', 'proposal') then
    v_fields := v_fields || '{"kind":"invalid"}';
  end if;
  if char_length(v_title) not between 3 and 120 then
    v_fields := v_fields || '{"title":"invalid"}';
  end if;
  if char_length(v_body) not between 10 and 4000 then
    v_fields := v_fields || '{"body":"invalid"}';
  end if;
  if v_fields <> '{}'::jsonb then
    perform internal.raise_validation('parentsDb.errors.invalidInput', v_fields);
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('parent_post_submit:' || v_uid::text, 0));
  if (select count(*) from public.parent_posts p where p.author_id = v_uid and p.status = 'pending') >= 5 then
    perform internal.raise_conflict('parentsDb.errors.tooManyPending');
  end if;
  insert into public.parent_posts (author_id, kind, title, body, status, created_at)
  values (v_uid, v_kind, v_title, v_body, 'pending', internal.now())
  returning * into v_row;
  perform internal.audit_append('parent_post.submitted', 'parent_post', v_row.id::text, null, null,
    'messages.audit.parentPostSubmitted', '{}'::jsonb, pg_catalog.jsonb_build_object('kind', v_row.kind),
    null, false, p_request_id);
  perform internal.parents_notify_moderators(v_row);
  return internal.parent_post_dto(v_row, true);
end $$;

-- ---------------------------------------------------------------------------------------------
-- withdraw_parent_post: the author, while pending or published
-- ---------------------------------------------------------------------------------------------
create function public.withdraw_parent_post(p_id uuid, p_request_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.parents_guard();
  v_row public.parent_posts;
begin
  select * into v_row from public.parent_posts p where p.id = p_id for update;
  if not found then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if v_row.author_id <> v_uid then
    if v_row.status = 'published' or app.can_anywhere('parents.moderate') then
      perform internal.raise_forbidden('parentsDb.errors.forbidden', 'permission_denied');
    end if;
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'parent_post.withdrawn') then
    return internal.parent_post_dto(v_row, true);
  end if;
  if v_row.status not in ('pending', 'published') then
    perform internal.raise_conflict('parentsDb.errors.invalidState');
  end if;
  update public.parent_posts set status = 'withdrawn' where id = p_id returning * into v_row;
  perform internal.audit_append('parent_post.withdrawn', 'parent_post', v_row.id::text, null, null,
    'messages.audit.parentPostWithdrawn', '{}'::jsonb, pg_catalog.jsonb_build_object('kind', v_row.kind),
    null, false, p_request_id);
  return internal.parent_post_dto(v_row, true);
end $$;

-- ---------------------------------------------------------------------------------------------
-- approve_parent_post, reject_parent_post: parents.moderate, not the author, while pending
-- ---------------------------------------------------------------------------------------------
create function public.approve_parent_post(p_id uuid, p_request_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.parents_guard();
  v_at timestamptz;
  v_row public.parent_posts;
begin
  if internal.audit_replay(v_uid, p_request_id, 'parent_post.approved') then
    return internal.parent_post_dto(internal.parents_replayed(v_uid, p_request_id));
  end if;
  v_row := internal.parents_lock_for_review(p_id, v_uid);
  v_at := internal.now();
  update public.parent_posts
     set status = 'published', published_at = v_at, decided_by = v_uid, decided_at = v_at
   where id = p_id returning * into v_row;
  perform internal.audit_append('parent_post.approved', 'parent_post', v_row.id::text, null, null,
    'messages.audit.parentPostApproved', '{}'::jsonb, pg_catalog.jsonb_build_object('kind', v_row.kind),
    null, false, p_request_id);
  perform internal.notify_users(array[v_row.author_id], 'approvals', 'messages.notifications.parentPostApproved', '{}'::jsonb,
    pg_catalog.jsonb_build_object('entityType', 'parent_post', 'entityId', v_row.id, 'to', '/parents?view=mine'),
    v_uid);
  return internal.parent_post_dto(v_row);
end $$;

create function public.reject_parent_post(p_id uuid, p_reason text, p_request_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.parents_guard();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_at timestamptz;
  v_row public.parent_posts;
begin
  if internal.audit_replay(v_uid, p_request_id, 'parent_post.rejected') then
    return internal.parent_post_dto(internal.parents_replayed(v_uid, p_request_id));
  end if;
  v_row := internal.parents_lock_for_review(p_id, v_uid);
  if char_length(v_reason) not between 5 and 300 then
    perform internal.raise_validation('parentsDb.errors.reasonLength', '{"reason":"invalid"}'::jsonb);
  end if;
  v_at := internal.now();
  update public.parent_posts
     set status = 'rejected', decided_by = v_uid, decided_at = v_at, reject_reason = v_reason
   where id = p_id returning * into v_row;
  perform internal.audit_append('parent_post.rejected', 'parent_post', v_row.id::text, null, null,
    'messages.audit.parentPostRejected', '{}'::jsonb, pg_catalog.jsonb_build_object('kind', v_row.kind),
    null, false, p_request_id);
  -- the reason is never copied into the notification (M2a decision 11): the author reads it in My posts
  perform internal.notify_users(array[v_row.author_id], 'approvals', 'messages.notifications.parentPostRejected', '{}'::jsonb,
    pg_catalog.jsonb_build_object('entityType', 'parent_post', 'entityId', v_row.id, 'to', '/parents?view=mine'),
    v_uid);
  return internal.parent_post_dto(v_row);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Reads
-- ---------------------------------------------------------------------------------------------
-- The published feed, newest first, keyset by published_at; nextBefore is set when more rows exist.
create function public.list_parent_posts(p_before timestamptz default null, p_limit int default 20) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.parents_guard();
  v_limit int := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_items jsonb;
  v_count int;
  v_last timestamptz;
begin
  if not app.can_anywhere('parents.read') then
    perform internal.raise_forbidden('parentsDb.errors.forbidden', 'permission_denied');
  end if;
  with page as (
    select p.* from public.parent_posts p
     where p.status = 'published' and (p_before is null or p.published_at < p_before)
     order by p.published_at desc, p.id desc
     limit v_limit + 1)
  select coalesce(pg_catalog.jsonb_agg(internal.parent_post_dto(s) order by s.published_at desc, s.id desc), '[]'::jsonb),
         (select count(*)::int from page),
         min(s.published_at)
    into v_items, v_count, v_last
    from (select * from page order by published_at desc, id desc limit v_limit) s;
  return pg_catalog.jsonb_build_object('items', v_items,
    'nextBefore', case when v_count > v_limit then internal.iso(v_last) else null end);
end $$;

-- The author's own posts in every state, newest first, with the reason of a rejection.
create function public.list_my_parent_posts() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.parents_guard();
begin
  return pg_catalog.jsonb_build_object('items', coalesce((
    select pg_catalog.jsonb_agg(internal.parent_post_dto(s, true) order by s.created_at desc, s.id)
      from (select p.* from public.parent_posts p where p.author_id = v_uid
             order by p.created_at desc, p.id limit 100) s), '[]'::jsonb));
end $$;

-- The moderation queue: pending posts oldest first, at most 100; total counts them all. A moderator's own
-- posts are left out (they cannot decide them).
create function public.list_pending_parent_posts() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.parents_guard();
begin
  if not app.can_anywhere('parents.moderate') then
    perform internal.raise_forbidden('parentsDb.errors.forbidden', 'permission_denied');
  end if;
  return pg_catalog.jsonb_build_object(
    'items', coalesce((
      select pg_catalog.jsonb_agg(internal.parent_post_dto(s) order by s.created_at, s.id)
        from (select p.* from public.parent_posts p where p.status = 'pending' and p.author_id <> v_uid
               order by p.created_at, p.id limit 100) s), '[]'::jsonb),
    'total', (select count(*)::int from public.parent_posts p where p.status = 'pending' and p.author_id <> v_uid));
end $$;

revoke all on function internal.parent_post_dto(public.parent_posts, boolean), internal.parents_guard(),
  internal.parents_replayed(uuid, uuid), internal.parents_lock_for_review(uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.submit_parent_post(jsonb, uuid), public.withdraw_parent_post(uuid, uuid),
  public.approve_parent_post(uuid, uuid), public.reject_parent_post(uuid, text, uuid),
  public.list_parent_posts(timestamptz, int), public.list_my_parent_posts(), public.list_pending_parent_posts()
  from public, anon;
grant execute on function public.submit_parent_post(jsonb, uuid), public.withdraw_parent_post(uuid, uuid),
  public.approve_parent_post(uuid, uuid), public.reject_parent_post(uuid, text, uuid),
  public.list_parent_posts(timestamptz, int), public.list_my_parent_posts(), public.list_pending_parent_posts()
  to authenticated;
