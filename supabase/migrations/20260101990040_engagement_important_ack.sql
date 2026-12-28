-- M2j.1: important posts and read confirmations.
--  * post_set_engagement sets the two flags of a post (the composer calls it after saving, like the photos step), so
--    create_post, update_post and their input validation stay as they are.
--  * publish_post (latest body: 20260101100080_content_rpcs_workflow.sql) and internal.post_json (latest body:
--    20260101980210_feed_open_posts.sql) are replaced with the lines marked "M2j" added; nothing else changes.
--  * The important cap is enforced here, in SQL, on setting the flag of a published post and on publishing.

-- ---- the cap --------------------------------------------------------------------------------------------------------
-- How many more important posts the audience may get in the rolling 7 days: the national bucket for national and europe
-- posts, else the fullest of the addressed chapters. p_exclude leaves one post out (the one being checked).
create function internal.important_left(p_scope text, p_ids uuid[], p_exclude uuid) returns int
language sql stable security definer set search_path = '' as $$
  select app.limit('IMPORTANT_PER_AUDIENCE_PER_WEEK') - case
    when p_scope in ('national', 'europe') then
      (select count(*)::int from public.posts p
        where p.important and p.status in ('published', 'archived') and p.audience_scope in ('national', 'europe')
          and p.published_at > internal.now() - interval '7 days' and p.id is distinct from p_exclude)
    else coalesce((select max(n) from (
      select (select count(*)::int from public.posts p
               where p.important and p.status in ('published', 'archived') and c = any (p.chapter_ids)
                 and p.published_at > internal.now() - interval '7 days' and p.id is distinct from p_exclude) as n
        from unnest(coalesce(p_ids, '{}'::uuid[])) c) x), 0)
  end
$$;

create function internal.important_cap_check(p_scope text, p_ids uuid[], p_exclude uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if internal.important_left(p_scope, p_ids, p_exclude) <= 0 then
    raise exception using errcode = 'PT409', message = 'engagementDb.errors.importantCap', hint = 'rate_limited';
  end if;
end $$;

-- The readers asked to confirm: the post's audience (the feed's own function) without its author and without parents
-- (no audience targets parents before M2g's parents section).
create function internal.post_ack_audience(p_post_id uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(u order by u), '{}'::uuid[])
    from unnest(internal.post_audience_recipients(p_post_id)) u
    join public.members m on m.user_id = u
    join public.posts p on p.id = p_post_id
   where m.member_type <> 'parent' and u <> p.author_id
$$;

-- The weekly cap left for the caller's audience (the composer shows it next to the switch). Null without post.publish.
create function public.important_cap_left(p_scope text, p_chapter_ids uuid[]) returns jsonb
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
  if p_scope is null or p_scope not in ('national', 'europe', 'chapter', 'multi_chapter') then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('scope', 'invalid'));
  end if;
  if not app.can_post('post.publish', p_scope, coalesce(p_chapter_ids, '{}'::uuid[])) then
    return pg_catalog.jsonb_build_object('cap', app.limit('IMPORTANT_PER_AUDIENCE_PER_WEEK'), 'left', null);
  end if;
  return pg_catalog.jsonb_build_object('cap', app.limit('IMPORTANT_PER_AUDIENCE_PER_WEEK'),
    'left', greatest(internal.important_left(p_scope, coalesce(p_chapter_ids, '{}'::uuid[]), null), 0));
end $$;

-- ---- setting the flags ----------------------------------------------------------------------------------------------
-- Whoever may edit the post sets "ask readers to confirm"; "important" needs post.publish on the audience, both to set
-- and to clear it. On a published post, turning important on checks the cap and tells the audience at once; turning
-- the confirmation on starts the reminder clock from now.
create function public.post_set_engagement(
  p_post_id uuid, p_important boolean, p_ack_required boolean, p_ack_reminder_days int default 3,
  p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_at timestamptz := internal.now();
  v_post public.posts%rowtype;
  v_target jsonb;
  v_days int;
  v_link jsonb;
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  if p_important is null or p_ack_required is null then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('flags', 'required'));
  end if;
  if p_ack_reminder_days is not null and p_ack_reminder_days not in (1, 3, 7) then
    perform internal.raise_validation('engagementDb.errors.reminderDays', pg_catalog.jsonb_build_object('ackReminderDays', 'engagementDb.errors.reminderDays'));
  end if;
  v_post := internal.post_load(p_post_id);
  if internal.audit_replay(v_uid, p_request_id, 'post.engagement_set') then
    return internal.post_json(p_post_id, v_uid);
  end if;
  v_target := internal.post_target(v_post.audience_scope, v_post.chapter_ids, v_post.chapter_id);
  if v_post.status = 'archived' or not internal.post_can_edit(v_uid, v_post.status, v_target, v_post.author_id) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if p_important is distinct from v_post.important
     and not app.can_post('post.publish', v_post.audience_scope, v_post.chapter_ids) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  v_days := case when p_ack_required then p_ack_reminder_days end;
  if p_important = v_post.important and p_ack_required = v_post.ack_required
     and v_days is not distinct from v_post.ack_reminder_days then
    return internal.post_json(p_post_id, v_uid);
  end if;
  if p_important and not v_post.important and v_post.status = 'published' then
    perform internal.important_cap_check(v_post.audience_scope, v_post.chapter_ids, p_post_id);
  end if;
  update public.posts
     set important = p_important,
         ack_required = p_ack_required,
         ack_reminder_days = v_days,
         ack_reminder_at = case
           when not p_ack_required or v_days is null then null
           when v_post.status <> 'published' then null
           when v_post.ack_required and v_days is not distinct from v_post.ack_reminder_days then v_post.ack_reminder_at
           else v_at + pg_catalog.make_interval(days => v_days) end,
         ack_reminded_at = case when p_ack_required then v_post.ack_reminded_at end,
         updated_at = v_at
   where id = p_post_id;
  perform internal.audit_append('post.engagement_set', 'announcement', p_post_id::text, v_post.chapter_id, null,
    'messages.audit.postEngagementSet', pg_catalog.jsonb_build_object('title', internal.post_title(p_post_id)),
    pg_catalog.jsonb_build_object('important', p_important, 'ackRequired', p_ack_required, 'ackReminderDays', v_days,
      'from', pg_catalog.jsonb_build_object('important', v_post.important, 'ackRequired', v_post.ack_required)),
    null, false, p_request_id);
  if p_important and not v_post.important and v_post.status = 'published' then
    v_link := pg_catalog.jsonb_build_object('to', '/news/' || p_post_id::text, 'entityType', 'announcement', 'entityId', p_post_id);
    perform internal.notify_important(internal.post_audience_recipients(p_post_id), 'messages.notifications.postImportant',
      pg_catalog.jsonb_build_object('title', internal.post_title(p_post_id), 'summary', internal.post_field(p_post_id, 'summary')),
      v_link, v_uid, 'important:' || p_post_id::text);
  end if;
  return internal.post_json(p_post_id, v_uid);
end $$;

-- ---- publish_post ---------------------------------------------------------------------------------------------------
create or replace function public.publish_post(p_id uuid, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_at timestamptz := internal.now();
  v_post public.posts%rowtype;
  v_replay boolean;
  v_signer uuid;
  v_link jsonb;
  v_audience uuid[];
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  v_replay := internal.audit_replay(v_uid, p_request_id, 'post.published');
  v_post := internal.post_load(p_id);
  if not app.can_post('post.publish', v_post.audience_scope, v_post.chapter_ids)
     or (v_post.status = 'submitted' and not app.can_post('post.approve', v_post.audience_scope, v_post.chapter_ids)) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if v_replay then
    return internal.post_json(p_id, v_uid);
  end if;
  perform internal.post_check_transition(v_post.status, 'publish');
  perform internal.post_validate(internal.post_input(p_id), true, p_id, false);
  -- M2j: the weekly cap of important posts
  if v_post.important then
    perform internal.important_cap_check(v_post.audience_scope, v_post.chapter_ids, p_id);
  end if;
  v_signer := case when v_post.public_requested
                   then internal.public_signoff_by(v_uid, v_post.author_id, app.can_post('post.approve', v_post.audience_scope, v_post.chapter_ids)) end;
  update public.posts
     set status = 'published', published_at = v_at, archived_at = null, reviewer_id = v_uid, review_note = null,
         public_approved_by = v_signer, public_approved_at = case when v_signer is null then null else v_at end,
         -- M2j: the reminder clock of a read confirmation starts at publication
         ack_reminder_at = case when v_post.ack_required and v_post.ack_reminder_days is not null
                                then v_at + pg_catalog.make_interval(days => v_post.ack_reminder_days) end,
         updated_at = v_at
   where id = p_id;
  if v_signer is not null then
    perform internal.post_assign_slug(p_id);
  end if;
  perform internal.audit_append('post.published', 'announcement', p_id::text, v_post.chapter_id, null, 'messages.audit.postPublished',
    pg_catalog.jsonb_build_object('title', internal.post_title(p_id)),
    pg_catalog.jsonb_build_object('status', 'published', 'audience', v_post.audience_scope), null, false, p_request_id);
  v_link := pg_catalog.jsonb_build_object('to', '/news/' || p_id::text, 'entityType', 'announcement', 'entityId', p_id);
  select coalesce(array_agg(u), '{}'::uuid[]) into v_audience from unnest(internal.post_audience_recipients(p_id)) u where u <> v_post.author_id;
  -- M2j: an important post reaches every reader by every channel, whatever their switches
  if v_post.important then
    perform internal.notify_important(v_audience, 'messages.notifications.postImportant',
      pg_catalog.jsonb_build_object('title', internal.post_title(p_id), 'summary', internal.post_field(p_id, 'summary')),
      v_link, v_uid, 'important:' || p_id::text);
  else
    perform internal.notify_users(v_audience, 'announcements', 'messages.notifications.postPublished',
      pg_catalog.jsonb_build_object('title', internal.post_title(p_id), 'summary', internal.post_field(p_id, 'summary')), v_link, v_uid);
  end if;
  if v_post.author_id <> v_uid then
    perform internal.notify_users(array[v_post.author_id], 'approvals', 'messages.notifications.postPublishedAuthor',
      pg_catalog.jsonb_build_object('title', internal.post_title(p_id)), v_link, v_uid);
  end if;
  if v_post.public_requested and v_signer is null then
    perform internal.notify_users(internal.post_public_approvers(p_id), 'approvals', 'messages.notifications.postPublicSignOff',
      pg_catalog.jsonb_build_object('title', internal.post_title(p_id), 'author', internal.member_name(v_post.author_id)),
      pg_catalog.jsonb_build_object('to', '/content/' || p_id::text || '/edit', 'entityType', 'announcement', 'entityId', p_id), v_uid);
  end if;
  return internal.post_json(p_id, v_uid);
end $$;

-- ---- post_json ------------------------------------------------------------------------------------------------------
create or replace function internal.post_json(p_id uuid, p_viewer uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  p record;
  v_at timestamptz := internal.now();
  v_target jsonb;
  v_manages boolean;
  v_state text;
  v_on_site boolean;
  v_mirror jsonb;
  v_state_out text;
  v_approver jsonb;
  v_translations jsonb;
  v_status jsonb;
begin
  select * into p from public.posts where id = p_id;
  if not found then
    return null;
  end if;
  v_target := internal.post_target(p.audience_scope, p.chapter_ids, p.chapter_id);
  v_manages := p.author_id = p_viewer
    or internal.post_can_edit(p_viewer, p.status, v_target, p.author_id)
    or internal.can_for(p_viewer, 'post.approve', v_target, v_at);
  v_state := case when not p.public_requested then 'off' when p.public_approved_by is not null then 'approved' else 'awaiting_adult' end;
  v_on_site := p.status = 'published' and v_state = 'approved';
  if v_manages then
    v_mirror := pg_catalog.jsonb_build_object('requested', p.public_requested,
      'approvedBy', p.public_approved_by, 'approvedAt', internal.iso(p.public_approved_at));
    v_state_out := v_state;
    v_approver := case when p.public_approved_by is null then null else internal.person_ref(p.public_approved_by) end;
  else
    v_mirror := pg_catalog.jsonb_build_object('requested', v_on_site, 'approvedBy', null, 'approvedAt', null);
    v_state_out := case when v_on_site then 'approved' else 'off' end;
    v_approver := null;
  end if;
  select coalesce(pg_catalog.jsonb_object_agg(t.locale, pg_catalog.jsonb_build_object('title', t.title, 'summary', t.summary, 'body', t.body)), '{}'::jsonb)
    into v_translations from public.post_translations t where t.post_id = p_id;
  v_status := pg_catalog.jsonb_build_object(
    'en', coalesce((select t.state from public.post_translations t where t.post_id = p_id and t.locale = 'en'), 'missing'),
    'bg', coalesce((select t.state from public.post_translations t where t.post_id = p_id and t.locale = 'bg'), 'missing'));
  return pg_catalog.jsonb_build_object(
    'id', p.id,
    'status', p.status,
    'audience', pg_catalog.jsonb_build_object('scope', p.audience_scope, 'chapterIds', pg_catalog.to_jsonb(p.chapter_ids), 'visibility', p.audience_visibility),
    'chapterId', p.chapter_id,
    'pinned', p.pinned,
    'translations', v_translations,
    'translationStatus', v_status,
    'authorId', p.author_id,
    'createdAt', internal.iso(p.created_at),
    'updatedAt', internal.iso(p.updated_at),
    'submittedAt', internal.iso(p.submitted_at),
    'publishedAt', internal.iso(p.published_at),
    'archivedAt', internal.iso(p.archived_at),
    'reviewerId', p.reviewer_id,
    'reviewNote', p.review_note,
    'attachments', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', a.id, 'name', a.name, 'fileType', a.file_type, 'size', a.size_bytes, 'storagePath', a.storage_path) order by a.position)
        from public.post_attachments a where a.post_id = p_id), '[]'::jsonb),
    'relatedIds', coalesce((select pg_catalog.jsonb_agg(r.related_post_id order by r.position)
        from public.post_related r where r.post_id = p_id), '[]'::jsonb),
    'photos', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', ph.id, 'storagePath', ph.storage_path, 'width', ph.width, 'height', ph.height,
        'alt', internal.loc(ph.alt_en, ph.alt_bg)) order by ph.position)
        from public.post_photos ph where ph.post_id = p_id), '[]'::jsonb),
    'publicMirror', v_mirror,
    'author', internal.person_ref(p.author_id),
    'reviewer', case when p.reviewer_id is null then null else internal.person_ref(p.reviewer_id) end,
    'chapterName', (select internal.loc(c.name_en, c.name_bg) from public.chapters c where c.id = p.chapter_id),
    'isRead', exists (select 1 from public.post_reads r where r.post_id = p_id and r.user_id = p_viewer),
    'publicState', v_state_out,
    'publicApprover', v_approver,
    'canApprovePublic', p.status = 'published' and p.public_requested and p.public_approved_by is null
                        and internal.is_adult(p_viewer, v_at) and internal.can_for(p_viewer, 'post.approve', v_target, v_at))
    -- M2j: the engagement fields
    || pg_catalog.jsonb_build_object(
    'important', p.important,
    'ackRequired', p.ack_required,
    'ackReminderDays', p.ack_reminder_days,
    'ackedAt', (select internal.iso(k.acked_at) from public.post_acks k where k.post_id = p_id and k.user_id = p_viewer),
    'pollId', (select pl.id from public.polls pl where pl.post_id = p_id),
    -- the card's "Poll, closes <date>": the closing time, or the early close when there was one
    'pollClosesAt', (select internal.iso(coalesce(pl.closed_early_at, pl.closes_at)) from public.polls pl where pl.post_id = p_id));
end $$;

-- ---- read confirmations ---------------------------------------------------------------------------------------------
-- The caller confirms reading a published post that asks for it. Idempotent: a repeat keeps the first time.
create function public.post_ack(p_post_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_post public.posts%rowtype;
  v_at timestamptz;
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  select * into v_post from public.posts where id = p_post_id;
  if not found or not app.can_view_post_row(v_post.status, v_post.audience_scope, v_post.chapter_ids, v_post.audience_visibility, v_post.author_id) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if v_post.status <> 'published' or not v_post.ack_required then
    perform internal.raise_conflict('engagementDb.errors.ackNotAsked');
  end if;
  insert into public.post_acks (post_id, user_id) values (p_post_id, v_uid)
  on conflict (post_id, user_id) do nothing;
  select k.acked_at into v_at from public.post_acks k where k.post_id = p_post_id and k.user_id = v_uid;
  return pg_catalog.jsonb_build_object('postId', p_post_id, 'ackedAt', internal.iso(v_at));
end $$;

-- The named lists of a post: confirmed (with the time) and not yet, each with display name and chapter. No contact data.
create function internal.post_ack_lists(p_post_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with aud as (select unnest(internal.post_ack_audience(p_post_id)) as user_id),
  rows as (
    select a.user_id, k.acked_at, m.chapter_id, m.display_name_en, m.display_name_bg
      from aud a
      join public.members m on m.user_id = a.user_id
      left join public.post_acks k on k.post_id = p_post_id and k.user_id = a.user_id)
  select pg_catalog.jsonb_build_object(
    'acked', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'userId', r.user_id, 'displayName', internal.loc(r.display_name_en, r.display_name_bg),
        'chapterId', r.chapter_id,
        'chapterName', (select internal.loc(c.name_en, c.name_bg) from public.chapters c where c.id = r.chapter_id),
        'ackedAt', internal.iso(r.acked_at)) order by r.acked_at, r.user_id)
        from rows r where r.acked_at is not null), '[]'::jsonb),
    'pending', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'userId', r.user_id, 'displayName', internal.loc(r.display_name_en, r.display_name_bg),
        'chapterId', r.chapter_id,
        'chapterName', (select internal.loc(c.name_en, c.name_bg) from public.chapters c where c.id = r.chapter_id),
        'ackedAt', null) order by r.display_name_en, r.user_id)
        from rows r where r.acked_at is null), '[]'::jsonb))
$$;

-- Counts for anyone who can read the post; the named lists only for its author and the publishers of its audience
-- (system administrators hold post.publish everywhere).
create function public.post_ack_status(p_post_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_post public.posts%rowtype;
  v_audience uuid[];
  v_named boolean;
  v_lists jsonb;
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  select * into v_post from public.posts where id = p_post_id;
  if not found or not app.can_view_post_row(v_post.status, v_post.audience_scope, v_post.chapter_ids, v_post.audience_visibility, v_post.author_id) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if not v_post.ack_required then
    return pg_catalog.jsonb_build_object('postId', p_post_id, 'audience', 0, 'acked', 0, 'named', false, 'ackedList', null, 'pendingList', null);
  end if;
  v_audience := internal.post_ack_audience(p_post_id);
  v_named := v_post.author_id = v_uid or app.can_post('post.publish', v_post.audience_scope, v_post.chapter_ids);
  v_lists := case when v_named then internal.post_ack_lists(p_post_id) end;
  return pg_catalog.jsonb_build_object(
    'postId', p_post_id,
    'audience', pg_catalog.cardinality(v_audience),
    'acked', (select count(*)::int from public.post_acks k where k.post_id = p_post_id and k.user_id = any (v_audience)),
    'named', v_named,
    'ackedList', v_lists -> 'acked',
    'pendingList', v_lists -> 'pending');
end $$;

-- The CSV export of the lists, for the publishers of the audience; one audit row per export.
create function public.post_ack_export(p_post_id uuid, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_post public.posts%rowtype;
  v_lists jsonb;
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  select * into v_post from public.posts where id = p_post_id;
  if not found or not app.can_view_post_row(v_post.status, v_post.audience_scope, v_post.chapter_ids, v_post.audience_visibility, v_post.author_id) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if not app.can_post('post.publish', v_post.audience_scope, v_post.chapter_ids) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if not v_post.ack_required then
    perform internal.raise_conflict('engagementDb.errors.ackNotAsked');
  end if;
  v_lists := internal.post_ack_lists(p_post_id);
  if not internal.audit_replay(v_uid, p_request_id, 'post.acks_exported') then
    perform internal.audit_append('post.acks_exported', 'announcement', p_post_id::text, v_post.chapter_id, null,
      'messages.audit.postAcksExported', pg_catalog.jsonb_build_object('title', internal.post_title(p_post_id)),
      pg_catalog.jsonb_build_object('acked', pg_catalog.jsonb_array_length(v_lists -> 'acked'),
        'pending', pg_catalog.jsonb_array_length(v_lists -> 'pending')), null, false, p_request_id);
  end if;
  return pg_catalog.jsonb_build_object('postId', p_post_id, 'ackedList', v_lists -> 'acked', 'pendingList', v_lists -> 'pending');
end $$;

-- The caller's posts that still wait for a confirmation (the home card): published in the last 60 days, newest first.
create function public.my_pending_acks() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
             'postId', p.id, 'title', internal.post_title(p.id), 'important', p.important,
             'publishedAt', internal.iso(p.published_at)) order by p.published_at desc, p.id)
      from public.posts p
     where p.status = 'published' and p.ack_required
       and p.published_at > internal.now() - interval '60 days'
       and p.author_id <> v_uid
       and not exists (select 1 from public.post_acks k where k.post_id = p.id and k.user_id = v_uid)
       and app.can_view_post_row(p.status, p.audience_scope, p.chapter_ids, p.audience_visibility, p.author_id)
       and v_uid = any (internal.post_ack_audience(p.id))), '[]'::jsonb);
end $$;

-- The scheduler's reminder run: one reminder per pending reader of each post whose reminder time has come, then the
-- post is marked so it is never reminded again. The dedupe key keeps a second run from repeating a reminder.
create function public.service_ack_reminders() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_pending uuid[];
  v_posts int := 0;
  v_sent int := 0;
begin
  for r in
    select p.id, p.chapter_id, p.author_id from public.posts p
     where p.status = 'published' and p.ack_required and p.ack_reminded_at is null
       and p.ack_reminder_at is not null and p.ack_reminder_at <= internal.now()
     order by p.ack_reminder_at, p.id
     limit 50
     for update skip locked
  loop
    select coalesce(array_agg(u), '{}'::uuid[]) into v_pending
      from unnest(internal.post_ack_audience(r.id)) u
     where not exists (select 1 from public.post_acks k where k.post_id = r.id and k.user_id = u);
    v_sent := v_sent + internal.notify_users(v_pending, 'announcements', 'messages.notifications.ackReminder',
      pg_catalog.jsonb_build_object('title', internal.post_title(r.id)),
      pg_catalog.jsonb_build_object('to', '/news/' || r.id::text, 'entityType', 'announcement', 'entityId', r.id),
      null, 'ack-reminder:' || r.id::text);
    update public.posts set ack_reminded_at = internal.now() where id = r.id;
    perform internal.audit_append('post.ack_reminders_sent', 'announcement', r.id::text, r.chapter_id, null,
      'messages.audit.postAckRemindersSent', pg_catalog.jsonb_build_object('title', internal.post_title(r.id)),
      pg_catalog.jsonb_build_object('pending', pg_catalog.cardinality(v_pending)), null, true);
    v_posts := v_posts + 1;
  end loop;
  return pg_catalog.jsonb_build_object('posts', v_posts, 'reminders', v_sent);
end $$;
