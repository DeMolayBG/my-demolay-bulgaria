-- M2g.3: the read paths learn the two review states, and the library accepts webp and the parents' section.
--
-- Replaced objects (bodies copied from band 30; only the lines below differ):
--   internal.resource_mime_ok        + `webp` -> image/webp
--   internal.resource_parse_input    + category `parents`, + file type hint `webp`
--   public.list_resources            + category `parents`; lists active rows, and archived ones only with
--                                      p_include_archived (pending and rejected rows are listed by
--                                      list_my_submissions and list_pending_resources, never here)
--   public.get_resource              visibility through internal.library_visible_to
--   public.request_resource_download visibility through internal.library_visible_to; a pending or rejected
--                                      row returns its coordinates uncounted and unlogged (review only)
-- internal.resource_visible_to and resources_select_member are NOT replaced (band 98 owns their last body,
-- and it applies after band 96 on a fresh reset); library_visible_to wraps the former.

-- The read rule of one row for one user: a pending or rejected row only for its uploader and the holders of
-- resource.approve for its scope; any other row as internal.resource_visible_to decides.
create function internal.library_visible_to(p_uid uuid, p_row public.resources, p_at timestamptz) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_uid is null or p_row.id is null then
    return false;
  end if;
  if p_row.status in ('pending', 'rejected') then
    return p_row.uploaded_by = p_uid
        or internal.can_for(p_uid, 'resource.approve',
             case when p_row.chapter_id is null then '{"chapterId":null,"level":"national"}'::jsonb
                  else pg_catalog.jsonb_build_object('chapterId', p_row.chapter_id) end, p_at);
  end if;
  return internal.resource_visible_to(p_uid, p_row.chapter_id, p_row.status, p_row.category, p_row.visibility, p_at);
end $$;

revoke all on function internal.library_visible_to(uuid, public.resources, timestamptz) from public, anon, authenticated;

create or replace function internal.resource_mime_ok(p_file_type text, p_mime text) returns boolean
language sql immutable set search_path = '' as $$
  select p_mime = any (case p_file_type
    when 'pdf' then array['application/pdf']
    when 'docx' then array['application/vnd.openxmlformats-officedocument.wordprocessingml.document']
    when 'xlsx' then array['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']
    when 'pptx' then array['application/vnd.openxmlformats-officedocument.presentationml.presentation']
    when 'png' then array['image/png']
    when 'jpg' then array['image/jpeg']
    when 'webp' then array['image/webp']
    when 'svg' then array['image/svg+xml']
    when 'zip' then array['application/zip', 'application/x-zip-compressed']
    when 'mp4' then array['video/mp4']
    when 'mov' then array['video/quicktime']
    when 'txt' then array['text/plain']
    else array[]::text[] end)
$$;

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
  if (p_input ->> 'category') is null
     or not ((p_input ->> 'category') = any (array['new_members', 'meetings', 'events', 'policies', 'leadership', 'rituals', 'forms', 'branding', 'parents'])) then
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
  if p_category is not null and p_category <> 'all'
     and not (p_category = any (array['new_members', 'meetings', 'events', 'policies', 'leadership', 'rituals', 'forms', 'branding', 'parents'])) then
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

create or replace function public.get_resource(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.resources;
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  select * into v_row from public.resources r where r.id = p_id;
  if not found or not internal.library_visible_to(v_uid, v_row, internal.now()) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  return internal.resource_dto(v_row);
end $$;

create or replace function public.request_resource_download(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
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
  select * into v_row from public.resources r where r.id = p_id for share;
  -- identical for a missing and a hidden id
  if not found or not internal.library_visible_to(v_uid, v_row, v_at) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if v_row.status = 'archived' then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'invalid_transition');
  end if;
  -- a submission under review: the uploader and the approvers open it to review it, uncounted and unlogged
  -- (rituals are never submitted, so no ritual is ever pending)
  if v_row.status in ('pending', 'rejected') then
    return pg_catalog.jsonb_build_object(
      'resourceId', v_row.id, 'bucket', v_row.storage_bucket, 'path', v_row.storage_path,
      'fileName', v_row.file_name, 'contentType', v_row.content_type, 'fileSize', v_row.file_size,
      'watermark', false, 'reader', internal.person_ref(v_uid),
      'requestedAt', internal.iso(v_at));
  end if;
  insert into public.resource_download_counts as c (resource_id, download_count) values (v_row.id, 1)
  on conflict (resource_id) do update set download_count = c.download_count + 1;
  if v_row.category = 'rituals' then
    insert into public.resource_download_log (resource_id, user_id, chapter_id, downloaded_at, watermarked)
    values (v_row.id, v_uid, v_row.chapter_id, v_at, true);
  end if;
  return pg_catalog.jsonb_build_object(
    'resourceId', v_row.id, 'bucket', v_row.storage_bucket, 'path', v_row.storage_path,
    'fileName', v_row.file_name, 'contentType', v_row.content_type, 'fileSize', v_row.file_size,
    'watermark', v_row.category = 'rituals', 'reader', internal.person_ref(v_uid),
    'requestedAt', internal.iso(v_at));
end $$;

