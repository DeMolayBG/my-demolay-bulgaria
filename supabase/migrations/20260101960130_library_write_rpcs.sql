-- M2g.3: member submissions to the library and their review.
--
--   begin_resource_submission  reserves an upload for a member submission (resource.submit; the server picks
--                              the chapter: the caller's own, or national for a parent or a member without one)
--   submit_resource            turns the uploaded file into a pending resource and notifies the approvers
--   withdraw_resource          the uploader takes a pending item back
--   approve_resource           an approver activates it (an image or video needs its scrub mark first)
--   reject_resource            an approver refuses it with a reason the uploader reads
--   list_my_submissions        the caller's own submissions in every state, with the reason
--   list_pending_resources     the approvers' queue for their scope, oldest first
--
-- Staff uploads (begin_resource_upload, create_resource) are unchanged and stay active at once.
-- A withdrawn item takes the state `rejected` with a `withdrawn` review row, not `archived` (as the spec
-- wrote): restore_resource turns any archived row active, and a withdrawn submission must never become
-- active without review. Both states are swept 30 days later (M2g.7).

-- ---------------------------------------------------------------------------------------------
-- Private helpers (no grants)
-- ---------------------------------------------------------------------------------------------

-- The chapter a member submits into and whether the caller is a parent: a parent submits into the parents'
-- section (national); everyone else into their own chapter, or nationally without one.
create function internal.library_target(p_uid uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'isParent', m.member_type = 'parent',
    'chapterId', case when m.member_type = 'parent' then null else m.chapter_id end)
    from public.members m where m.user_id = p_uid
$$;

-- The member file rules of Decisions 4 and 5: the allowed types, and the size limit of each kind read from
-- app.limits (a plan change is a limits edit, not a code change).
create function internal.library_check_file(p_file_type text, p_size bigint) returns void
language plpgsql stable security definer set search_path = '' as $$
declare
  v_mib int;
begin
  if p_file_type is null or not (p_file_type = any (array['pdf', 'docx', 'xlsx', 'pptx', 'txt', 'png', 'jpg', 'webp', 'mp4', 'mov'])) then
    perform internal.resource_invalid('libraryDb.errors.typeNotAllowed', 'fileType');
  end if;
  if p_size is null or p_size < 1 then
    perform internal.resource_invalid('validation.invalidNumber', 'fileSize');
  end if;
  v_mib := case when p_file_type in ('png', 'jpg', 'webp') then app.limit('LIBRARY_IMAGE_MAX_MIB')
                when p_file_type in ('mp4', 'mov') then app.limit('LIBRARY_VIDEO_MAX_MIB')
                else app.limit('LIBRARY_DOC_MAX_MIB') end;
  if p_size > v_mib::bigint * 1048576 then
    perform internal.raise_validation('libraryDb.errors.tooLarge',
      pg_catalog.jsonb_build_object('fileSize', pg_catalog.jsonb_build_object('count', v_mib)));
  end if;
end $$;

-- The approval target of a row: the chapter, or the national level for a national or parents' row.
create function internal.library_target_json(p_chapter uuid) returns jsonb
language sql immutable set search_path = '' as $$
  select case when p_chapter is null then '{"chapterId":null,"level":"national"}'::jsonb
              else pg_catalog.jsonb_build_object('chapterId', p_chapter) end
$$;

-- One submission as the uploader and the approvers read it: the ResourceView, the review state, the reason
-- of the last decision (rejections only) and the times.
create function internal.library_submission_dto(r public.resources) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'resource', internal.resource_dto(r),
    'state', case when r.status = 'pending' then 'pending' else coalesce(v.decision, 'approved') end,
    'reason', case when v.decision = 'rejected' then v.reason end,
    'submittedAt', internal.iso(r.submitted_at),
    'decidedAt', case when r.status = 'pending' then null else internal.iso(v.decided_at) end)
    from (select null::int) d
    left join lateral (select rv.decision, rv.reason, rv.decided_at from public.resource_reviews rv
                        where rv.resource_id = r.id order by rv.decided_at desc, rv.id desc limit 1) v on true
$$;

-- Loads and locks a submission for a review action and applies the shared gates: hidden (404, or 403 for a
-- holder of resource.approve elsewhere), not an approver of its scope (403), own item (403), not pending (409).
create function internal.library_lock_for_review(p_id uuid, p_uid uuid) returns public.resources
language plpgsql security definer set search_path = '' as $$
declare
  v public.resources;
  v_at timestamptz := internal.now();
begin
  select * into v from public.resources r where r.id = p_id for update;
  if not found or not internal.library_visible_to(p_uid, v, v_at) then
    if app.can_anywhere('resource.approve') then
      perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
    end if;
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if not internal.can_for(p_uid, 'resource.approve', internal.library_target_json(v.chapter_id), v_at) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if v.uploaded_by = p_uid then
    perform internal.raise_forbidden('libraryDb.errors.ownItem', 'own_item');
  end if;
  if v.status <> 'pending' then
    perform internal.raise_conflict('libraryDb.errors.invalidState');
  end if;
  return v;
end $$;

revoke all on function internal.library_target(uuid), internal.library_check_file(text, bigint),
  internal.library_target_json(uuid), internal.library_submission_dto(public.resources),
  internal.library_lock_for_review(uuid, uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- begin_resource_submission
-- ---------------------------------------------------------------------------------------------
create function public.begin_resource_submission(p_file_name text, p_file_type text, p_file_size bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_name text := btrim(coalesce(p_file_name, ''));
  v_target jsonb;
  v_chapter uuid;
  v_rid uuid := pg_catalog.gen_random_uuid();
  v_upload uuid := pg_catalog.gen_random_uuid();
  v_path text;
  v_row public.resource_uploads;
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  if char_length(v_name) not between 1 and 200 or v_name ~ '[/\\[:cntrl:]]' then
    perform internal.resource_invalid('resourcesDb.errors.fileNameInvalid', 'fileName');
  end if;
  perform internal.library_check_file(p_file_type, p_file_size);
  v_target := internal.library_target(v_uid);
  v_chapter := (v_target ->> 'chapterId')::uuid;
  if not (case when v_chapter is null then app.can_anywhere('resource.submit') else app.can_obj('resource.submit', v_chapter) end) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('resource_upload:' || v_uid::text, 0));
  if (select count(*) from public.resource_uploads u
       where u.uploaded_by = v_uid and u.consumed_at is null
         and u.created_at > internal.now() - interval '1 hour') >= 20 then
    perform internal.raise_conflict('resourcesDb.errors.uploadLimit');
  end if;
  v_path := case when v_chapter is null then 'national/' || v_rid::text
                 else 'chapter/' || v_chapter::text || '/' || v_rid::text end
            || '/' || v_upload::text || '.' || p_file_type;
  insert into public.resource_uploads (id, uploaded_by, chapter_id, reserved_resource_id, storage_path, file_name, file_type, declared_size)
  values (v_upload, v_uid, v_chapter, v_rid, v_path, v_name, p_file_type, p_file_size)
  returning * into v_row;
  return pg_catalog.jsonb_build_object(
    'uploadId', v_row.id, 'bucket', 'resources', 'path', v_row.storage_path,
    'expiresAt', internal.iso(v_row.created_at + interval '1 hour'));
end $$;

-- ---------------------------------------------------------------------------------------------
-- submit_resource
-- ---------------------------------------------------------------------------------------------
create function public.submit_resource(p_upload_id uuid, p_input jsonb, p_consent boolean, p_request_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_at timestamptz;
  v_target jsonb;
  v_chapter uuid;
  v_parent boolean;
  v_up public.resource_uploads;
  v_in jsonb;
  v_obj jsonb;
  v_size bigint;
  v_res public.resources;
  v_status jsonb;
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'resource.submitted') then
    select r.* into v_res from public.resources r
     where r.id::text = (select a.entity_id from public.audit_log a where a.actor_id = v_uid and a.request_id = p_request_id);
    if not found or v_res.uploaded_by <> v_uid then
      perform internal.raise_not_found('dbCore.errors.notFound');
    end if;
    return internal.resource_dto(v_res);
  end if;
  v_target := internal.library_target(v_uid);
  v_chapter := (v_target ->> 'chapterId')::uuid;
  v_parent := coalesce((v_target ->> 'isParent')::boolean, false);
  -- category rule (Decisions 5 and 18), before the reservation is claimed so a refused call leaves it usable
  if v_parent and (p_input ->> 'category') is distinct from 'parents' then
    perform internal.resource_invalid('libraryDb.errors.categoryNotAllowed', 'category');
  end if;
  if not v_parent and (p_input ->> 'category') in ('rituals', 'policies', 'branding', 'leadership', 'parents') then
    perform internal.resource_invalid('libraryDb.errors.categoryNotAllowed', 'category');
  end if;
  if not (case when v_chapter is null then app.can_anywhere('resource.submit') else app.can_obj('resource.submit', v_chapter) end) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  v_at := internal.now();
  v_up := internal.resource_claim_upload(p_upload_id, v_uid);
  v_in := internal.resource_parse_input(p_input);
  if v_up.chapter_id is distinct from v_chapter then
    perform internal.resource_invalid('resourcesDb.errors.uploadChapterMismatch', 'chapterId');
  end if;
  v_obj := internal.resource_read_object(v_up.storage_path, v_up.file_type, v_up.declared_size);
  v_size := (v_obj ->> 'size')::bigint;
  perform internal.resource_check_hints(v_in, v_up.file_name, v_up.file_type, v_size);
  perform internal.library_check_file(v_up.file_type, v_size);
  if v_up.file_type in ('png', 'jpg', 'webp', 'mp4', 'mov') and p_consent is distinct from true then
    perform internal.resource_invalid('libraryDb.errors.consentRequired', 'consent');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('resource_submit:' || v_uid::text, 0));
  if (select count(*) from public.resources r where r.uploaded_by = v_uid and r.status = 'pending') >= 10 then
    perform internal.raise_conflict('libraryDb.errors.tooManyPending');
  end if;
  v_status := internal.resource_translation_status(null,
    pg_catalog.jsonb_build_object('translations', pg_catalog.jsonb_build_object(
      'en', pg_catalog.jsonb_build_object('title', v_in ->> 'titleEn', 'description', v_in ->> 'descriptionEn'),
      'bg', pg_catalog.jsonb_build_object('title', v_in ->> 'titleBg', 'description', v_in ->> 'descriptionBg'))),
    false);
  insert into public.resources (
    id, title_en, title_bg, description_en, description_bg, translation_status_en, translation_status_bg,
    category, language, file_type, file_name, file_size, content_type, version, chapter_id, visibility, status,
    storage_bucket, storage_path, uploaded_by, created_at, updated_at, submitted_at)
  values (
    v_up.reserved_resource_id, v_in ->> 'titleEn', v_in ->> 'titleBg', v_in ->> 'descriptionEn', v_in ->> 'descriptionBg',
    v_status ->> 'en', v_status ->> 'bg',
    v_in ->> 'category', v_in ->> 'language', v_up.file_type, v_up.file_name, v_size, v_obj ->> 'mimetype',
    v_in ->> 'version', v_chapter, 'all_members', 'pending',
    'resources', v_up.storage_path, v_uid, v_at, v_at, v_at)
  returning * into v_res;
  insert into public.resource_download_counts (resource_id) values (v_res.id);
  update public.resource_uploads set consumed_at = v_at, resource_id = v_res.id where id = v_up.id;
  perform internal.audit_append('resource.submitted', 'resource', v_res.id::text, v_res.chapter_id, null,
    'messages.audit.resourceSubmitted', '{}'::jsonb,
    pg_catalog.jsonb_build_object('category', v_res.category, 'fileType', v_res.file_type, 'consent', coalesce(p_consent, false)),
    null, false, p_request_id);
  perform internal.library_notify_approvers(v_res);
  return internal.resource_dto(v_res);
end $$;

-- ---------------------------------------------------------------------------------------------
-- withdraw_resource
-- ---------------------------------------------------------------------------------------------
create function public.withdraw_resource(p_id uuid, p_request_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_at timestamptz;
  v_row public.resources;
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  v_at := internal.now();
  select * into v_row from public.resources r where r.id = p_id for update;
  if not found or not internal.library_visible_to(v_uid, v_row, v_at) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if v_row.uploaded_by <> v_uid then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'resource.withdrawn') then
    return internal.resource_dto(v_row);
  end if;
  if v_row.status <> 'pending' then
    perform internal.raise_conflict('libraryDb.errors.invalidState');
  end if;
  update public.resources set status = 'rejected', updated_at = v_at where id = p_id returning * into v_row;
  insert into public.resource_reviews (resource_id, decision, reviewer_id, decided_at) values (v_row.id, 'withdrawn', v_uid, v_at);
  perform internal.audit_append('resource.withdrawn', 'resource', v_row.id::text, v_row.chapter_id, null,
    'messages.audit.resourceWithdrawn', '{}'::jsonb, pg_catalog.jsonb_build_object('category', v_row.category),
    null, false, p_request_id);
  return internal.resource_dto(v_row);
end $$;

-- ---------------------------------------------------------------------------------------------
-- approve_resource
-- ---------------------------------------------------------------------------------------------
create function public.approve_resource(p_id uuid, p_request_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_at timestamptz;
  v_row public.resources;
  v_audience uuid[];
  v_title text;
  v_desc text;
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'resource.approved') then
    select r.* into v_row from public.resources r
     where r.id::text = (select a.entity_id from public.audit_log a where a.actor_id = v_uid and a.request_id = p_request_id);
    if not found or not internal.library_visible_to(v_uid, v_row, internal.now()) then
      perform internal.raise_not_found('dbCore.errors.notFound');
    end if;
    return internal.resource_dto(v_row);
  end if;
  v_row := internal.library_lock_for_review(p_id, v_uid);
  -- the scrub gate (Decision 6): an image or a video is approved only after image-scrub marked its object
  if v_row.file_type in ('png', 'jpg', 'webp', 'mp4', 'mov')
     and not exists (select 1 from public.image_scrub_marks s where s.bucket = v_row.storage_bucket and s.object_name = v_row.storage_path) then
    perform internal.raise_conflict('libraryDb.errors.notScrubbed');
  end if;
  v_at := internal.now();
  update public.resources set status = 'active', updated_at = v_at where id = p_id returning * into v_row;
  insert into public.resource_reviews (resource_id, decision, reviewer_id, decided_at) values (v_row.id, 'approved', v_uid, v_at);
  v_title := coalesce(nullif(v_row.title_en, ''), v_row.title_bg);
  perform internal.audit_append('resource.approved', 'resource', v_row.id::text, v_row.chapter_id, null,
    'messages.audit.resourceApproved', '{}'::jsonb, pg_catalog.jsonb_build_object('category', v_row.category),
    null, false, p_request_id);
  perform internal.notify_users(array[v_row.uploaded_by], 'approvals', 'messages.notifications.resourceApproved', '{}'::jsonb,
    pg_catalog.jsonb_build_object('entityType', 'resource', 'entityId', v_row.id, 'to', '/resources?view=mine'),
    v_uid);
  -- the audience of a new resource, as create_resource (…910010): active members who can see the row; a
  -- chapter row goes to that chapter's members. The uploader was told above.
  select coalesce(pg_catalog.array_agg(m.user_id), '{}'::uuid[]) into v_audience
    from public.members m
   where m.status = 'active'
     and m.user_id <> v_row.uploaded_by
     and (v_row.chapter_id is null or m.chapter_id = v_row.chapter_id)
     and internal.resource_visible_to(m.user_id, v_row.chapter_id, v_row.status, v_row.category, v_row.visibility, v_at);
  v_desc := coalesce(nullif(v_row.description_en, ''), v_row.description_bg);
  perform internal.notify_users(v_audience, 'resources', 'messages.notifications.resourceAdded',
    pg_catalog.jsonb_build_object('title', v_title, 'description', v_desc),
    pg_catalog.jsonb_build_object('entityType', 'resource', 'entityId', v_row.id,
                                  'to', '/resources?q=' || internal.resource_url_q(v_title)),
    v_uid);
  return internal.resource_dto(v_row);
end $$;

-- ---------------------------------------------------------------------------------------------
-- reject_resource
-- ---------------------------------------------------------------------------------------------
create function public.reject_resource(p_id uuid, p_reason text, p_request_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_at timestamptz;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_row public.resources;
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'resource.rejected') then
    select r.* into v_row from public.resources r
     where r.id::text = (select a.entity_id from public.audit_log a where a.actor_id = v_uid and a.request_id = p_request_id);
    if not found or not internal.library_visible_to(v_uid, v_row, internal.now()) then
      perform internal.raise_not_found('dbCore.errors.notFound');
    end if;
    return internal.resource_dto(v_row);
  end if;
  if char_length(v_reason) not between 5 and 300 then
    perform internal.resource_invalid('libraryDb.errors.reasonLength', 'reason');
  end if;
  v_row := internal.library_lock_for_review(p_id, v_uid);
  v_at := internal.now();
  update public.resources set status = 'rejected', updated_at = v_at where id = p_id returning * into v_row;
  insert into public.resource_reviews (resource_id, decision, reason, reviewer_id, decided_at)
  values (v_row.id, 'rejected', v_reason, v_uid, v_at);
  perform internal.audit_append('resource.rejected', 'resource', v_row.id::text, v_row.chapter_id, null,
    'messages.audit.resourceRejected', '{}'::jsonb, pg_catalog.jsonb_build_object('category', v_row.category),
    null, false, p_request_id);
  -- the reason is never copied into the notification (M2a decision 11): the uploader reads it in My submissions
  perform internal.notify_users(array[v_row.uploaded_by], 'approvals', 'messages.notifications.resourceRejected', '{}'::jsonb,
    pg_catalog.jsonb_build_object('entityType', 'resource', 'entityId', v_row.id, 'to', '/resources?view=mine'),
    v_uid);
  return internal.resource_dto(v_row);
end $$;

-- ---------------------------------------------------------------------------------------------
-- list_my_submissions, list_pending_resources
-- ---------------------------------------------------------------------------------------------
create function public.list_my_submissions() returns jsonb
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
  return pg_catalog.jsonb_build_object('items', coalesce((
    select pg_catalog.jsonb_agg(internal.library_submission_dto(s) order by s.submitted_at desc, s.id)
      from (select r.* from public.resources r
             where r.uploaded_by = v_uid and r.submitted_at is not null
             order by r.submitted_at desc, r.id limit 100) s), '[]'::jsonb));
end $$;

create function public.list_pending_resources(p_chapter_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_at timestamptz;
  v_items jsonb;
  v_total int;
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  if not app.can_anywhere('resource.approve') then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  v_at := internal.now();
  with f as (
    select r.id, row_number() over (order by r.submitted_at, r.id) as ord
      from public.resources r
     where r.status = 'pending'
       and r.uploaded_by <> v_uid
       and (p_chapter_id is null or r.chapter_id = p_chapter_id)
       and internal.can_for(v_uid, 'resource.approve', internal.library_target_json(r.chapter_id), v_at))
  select (select count(*)::int from f),
         (select coalesce(pg_catalog.jsonb_agg(internal.library_submission_dto(r) order by f.ord), '[]'::jsonb)
            from f join public.resources r on r.id = f.id where f.ord <= 100)
    into v_total, v_items;
  return pg_catalog.jsonb_build_object('items', v_items, 'total', v_total);
end $$;

revoke all on function public.begin_resource_submission(text, text, bigint),
  public.submit_resource(uuid, jsonb, boolean, uuid), public.withdraw_resource(uuid, uuid),
  public.approve_resource(uuid, uuid), public.reject_resource(uuid, text, uuid),
  public.list_my_submissions(), public.list_pending_resources(uuid)
  from public, anon;
grant execute on function public.begin_resource_submission(text, text, bigint),
  public.submit_resource(uuid, jsonb, boolean, uuid), public.withdraw_resource(uuid, uuid),
  public.approve_resource(uuid, uuid), public.reject_resource(uuid, text, uuid),
  public.list_my_submissions(), public.list_pending_resources(uuid)
  to authenticated;
