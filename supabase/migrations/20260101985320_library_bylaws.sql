-- Hardening 2026-12-29, item 4 (M2e-reverify "Library dependency"; M2e.5 "Chapter detail gaps"): a chapter's by-laws
-- go to the library through the M2g.5 submission flow, as a pending chapter document, and are found from the
-- chapter page. Simplest reading of the spec (docs/DECISIONS.md, hardening 2026-12-29):
--   * a new library category `bylaws`;
--   * submit_resource accepts it from a holder of chapter.setup.answer at the caller's own chapter (the Chairman,
--     the Master Councilor, an advisor of the chapter); everyone else gets libraryDb.errors.categoryNotAllowed,
--     like the other restricted categories. It is reviewed like any chapter submission (the Chairman approves);
--   * an administrator can also add it directly with create_resource (resource_parse_input accepts it);
--   * My Chapter lists the chapter's by-laws (list_resources with p_category 'bylaws' and p_chapter_id).
-- The setup wizard's "attach a file" step is not built here.
--
-- Replaced objects (bodies copied unchanged except the lines marked "-- 985320"):
--   resources_category_check   was  category in ('new_members', 'meetings', 'events', 'policies', 'leadership',
--                                                'rituals', 'forms', 'branding', 'parents')   (20260101960100)
--   internal.resource_parse_input(jsonb), public.list_resources(...)                             (20260101960120)
--   public.submit_resource(uuid, jsonb, boolean, uuid)                                         (20260101960130)
-- Grants are unchanged (create or replace keeps them).

alter table public.resources drop constraint resources_category_check;
alter table public.resources add constraint resources_category_check
  check (category in ('new_members', 'meetings', 'events', 'policies', 'leadership', 'rituals', 'forms', 'branding', 'parents', 'bylaws'));

create or replace function internal.resource_parse_input(p_input jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_limit int := app.limit('LIMIT_TITLE');
  v_loc text;
  v_t jsonb;
  v_title text;
  v_desc text;
  v_titles jsonb := '{}'::jsonb;
  v_descs jsonb := '{}'::jsonb;
  v_text text;
  v_chapter uuid;
  v_has_chapter boolean;
  v_file_name text;
  v_file_type text;
  v_file_size bigint;
begin
  if p_input is null or pg_catalog.jsonb_typeof(p_input) <> 'object' then
    perform internal.resource_invalid('dbCore.errors.invalidInput', 'input');
  end if;
  foreach v_loc in array array['en', 'bg'] loop
    v_t := p_input -> 'translations' -> v_loc;
    v_title := btrim(case when pg_catalog.jsonb_typeof(v_t -> 'title') = 'string' then v_t ->> 'title' else '' end);
    v_desc := btrim(case when pg_catalog.jsonb_typeof(v_t -> 'description') = 'string' then v_t ->> 'description' else '' end);
    if char_length(v_title) > v_limit then
      perform internal.raise_validation('validation.tooLong', pg_catalog.jsonb_build_object(
        'translations.' || v_loc || '.title', pg_catalog.jsonb_build_object('count', v_limit)));
    end if;
    if char_length(v_desc) > 5000 then
      perform internal.raise_validation('validation.tooLong', pg_catalog.jsonb_build_object(
        'translations.' || v_loc || '.description', pg_catalog.jsonb_build_object('count', 5000)));
    end if;
    v_titles := v_titles || pg_catalog.jsonb_build_object(v_loc, v_title);
    v_descs := v_descs || pg_catalog.jsonb_build_object(v_loc, v_desc);
  end loop;
  if (v_titles ->> 'en') = '' and (v_titles ->> 'bg') = '' then
    perform internal.resource_invalid('messages.validation.titleInOneLanguage', 'translations.en.title');
  end if;
  -- 985320: + bylaws (next line but one)
  if (p_input ->> 'category') is null
     or not ((p_input ->> 'category') = any (array['new_members', 'meetings', 'events', 'policies', 'leadership', 'rituals', 'forms', 'branding', 'parents', 'bylaws'])) then
    perform internal.resource_invalid('validation.selectOption', 'category');
  end if;
  if (p_input ->> 'language') is null or not ((p_input ->> 'language') = any (array['en', 'bg', 'both'])) then
    perform internal.resource_invalid('validation.selectOption', 'language');
  end if;
  if (p_input ->> 'visibility') is null or not ((p_input ->> 'visibility') = any (array['all_members', 'leadership'])) then
    perform internal.resource_invalid('validation.selectOption', 'visibility');
  end if;
  v_text := btrim(coalesce(case when pg_catalog.jsonb_typeof(p_input -> 'version') = 'string' then p_input ->> 'version' end, ''));
  if v_text !~ '^\d{1,3}(\.\d{1,3}){0,2}$' then
    perform internal.resource_invalid('messages.validation.versionFormat', 'version');
  end if;
  v_has_chapter := p_input ? 'chapterId';
  if v_has_chapter and pg_catalog.jsonb_typeof(p_input -> 'chapterId') = 'string' then
    v_chapter := internal.try_uuid(p_input ->> 'chapterId');
    if v_chapter is null then
      perform internal.resource_invalid('messages.validation.unknownChapter', 'chapterId');
    end if;
  elsif v_has_chapter and pg_catalog.jsonb_typeof(p_input -> 'chapterId') <> 'null' then
    perform internal.resource_invalid('messages.validation.unknownChapter', 'chapterId');
  end if;
  -- hints
  if p_input ? 'fileName' then
    v_file_name := btrim(case when pg_catalog.jsonb_typeof(p_input -> 'fileName') = 'string' then p_input ->> 'fileName' else '' end);
    if char_length(v_file_name) not between 1 and 200 or v_file_name ~ '[/\\[:cntrl:]]' then
      perform internal.resource_invalid('resourcesDb.errors.fileNameInvalid', 'fileName');
    end if;
  end if;
  if p_input ? 'fileType' then
    v_file_type := p_input ->> 'fileType';
    if v_file_type is null or not (v_file_type = any (array['pdf', 'docx', 'xlsx', 'pptx', 'png', 'jpg', 'webp', 'svg', 'zip', 'mp4', 'mov', 'txt'])) then
      perform internal.resource_invalid('validation.selectOption', 'fileType');
    end if;
  end if;
  if p_input ? 'fileSize' then
    if pg_catalog.jsonb_typeof(p_input -> 'fileSize') <> 'number' or (p_input ->> 'fileSize') !~ '^\d{1,12}$' then
      perform internal.resource_invalid('validation.invalidNumber', 'fileSize');
    end if;
    v_file_size := (p_input ->> 'fileSize')::bigint;
    if v_file_size < 1 or v_file_size > 524288000 then
      perform internal.resource_invalid('validation.invalidNumber', 'fileSize');
    end if;
  end if;
  return pg_catalog.jsonb_build_object(
    'titleEn', v_titles ->> 'en', 'titleBg', v_titles ->> 'bg',
    'descriptionEn', v_descs ->> 'en', 'descriptionBg', v_descs ->> 'bg',
    'category', p_input ->> 'category', 'language', p_input ->> 'language', 'visibility', p_input ->> 'visibility',
    'version', v_text, 'hasChapterId', v_has_chapter, 'chapterId', v_chapter,
    'fileName', v_file_name, 'fileType', v_file_type, 'fileSize', v_file_size);
end $$;

create or replace function public.list_resources(
  p_category text default null, p_language text default 'all', p_search text default null,
  p_scope text default 'all', p_chapter_id uuid default null, p_include_archived boolean default false,
  p_page integer default 1, p_page_size integer default 50) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_at timestamptz;
  v_page int := greatest(coalesce(p_page, 1), 1);
  v_size int := least(greatest(coalesce(p_page_size, 50), 1), 100);
  v_like text;
  v_items jsonb;
  v_total int;
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  -- 985320: + bylaws (next line but one)
  if p_category is not null and p_category <> 'all'
     and not (p_category = any (array['new_members', 'meetings', 'events', 'policies', 'leadership', 'rituals', 'forms', 'branding', 'parents', 'bylaws'])) then
    perform internal.resource_invalid('validation.selectOption', 'category');
  end if;
  if p_language is not null and not (p_language = any (array['all', 'en', 'bg', 'both'])) then
    perform internal.resource_invalid('validation.selectOption', 'language');
  end if;
  if p_scope is not null and not (p_scope = any (array['all', 'national', 'chapter'])) then
    perform internal.resource_invalid('validation.selectOption', 'scope');
  end if;
  v_at := internal.now();
  v_like := case when btrim(coalesce(p_search, '')) = '' then null
                 else '%' || replace(replace(replace(lower(btrim(p_search)), '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  with f as (
    select r.id, row_number() over (order by r.updated_at desc, r.id) as ord
      from public.resources r
     where (p_category is null or p_category = 'all' or r.category = p_category)
       and (p_language is null or p_language = 'all' or (p_language = 'both' and r.language = 'both')
            or (p_language <> 'both' and r.language in (p_language, 'both')))
       and (p_scope is null or p_scope = 'all' or (p_scope = 'national' and r.chapter_id is null)
            or (p_scope = 'chapter' and r.chapter_id is not null))
       and (p_chapter_id is null or r.chapter_id = p_chapter_id)
       and (r.status = 'active' or (coalesce(p_include_archived, false) and r.status = 'archived'))
       and (v_like is null or r.search_text like v_like escape '\')
       and internal.resource_visible_to(v_uid, r.chapter_id, r.status, r.category, r.visibility, v_at))
  select (select count(*)::int from f),
         (select coalesce(pg_catalog.jsonb_agg(internal.resource_dto(r) order by f.ord), '[]'::jsonb)
            from f join public.resources r on r.id = f.id
           where f.ord > (v_page - 1)::bigint * v_size and f.ord <= v_page::bigint * v_size)
    into v_total, v_items;
  return pg_catalog.jsonb_build_object('items', v_items, 'total', v_total);
end $$;

create or replace function public.submit_resource(p_upload_id uuid, p_input jsonb, p_consent boolean, p_request_id uuid default null)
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
  -- 985320: a chapter's by-laws come from the people who answer "About your chapter" (chapter.setup.answer:
  -- the Chairman, the Master Councilor, an advisor of the chapter), for their own chapter only
  if (p_input ->> 'category') = 'bylaws'
     and (v_chapter is null or not app.can_obj('chapter.setup.answer', v_chapter)) then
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
