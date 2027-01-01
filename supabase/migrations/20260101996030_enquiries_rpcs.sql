-- M5.1: reading and answering enquiries (enquiry.manage: the Chapter Chairman for his chapter, the Executive Officer
-- and the National Secretary for all, system administrators by rule). An enquiry with no chapter is national only.
--
-- EnquirySummary {id, enquirer, ageBand, chapterId, chapterName {en,bg} | null, firstName, lastName, locale, status,
--   createdAt, answeredAt}
-- EnquiryList {items [summary], newCount}: newCount counts the new ones the caller may see (of p_chapter, if given).
-- EnquiryDetail = summary + {email, phone, parentEmail, parentPhone, message, answeredBy (person ref) | null}
-- A caller without the permission anywhere gets PT403; an enquiry outside the caller's scope is PT404, the same as one
-- that does not exist. Changing and deleting are audited with ids only, never a name, a contact or the message.

-- The signed-in, active caller who holds enquiry.manage somewhere.
create function internal.enquiry_caller() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.admin_caller();
begin
  if not internal.can_for(v_uid, 'enquiry.manage', '{}'::jsonb, internal.now()) then
    perform internal.raise_forbidden('enquiriesDb.errors.forbidden', 'missing_permission');
  end if;
  return v_uid;
end $$;

create function internal.enquiry_may(p_uid uuid, p_chapter uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select internal.can_for(p_uid, 'enquiry.manage', internal.enquiry_target(p_chapter), internal.now())
$$;

create function internal.enquiry_summary_json(e public.enquiries) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'id', e.id,
    'enquirer', e.enquirer,
    'ageBand', e.age_band,
    'chapterId', e.chapter_id,
    'chapterName', (select internal.loc(c.name_en, c.name_bg) from public.chapters c where c.id = e.chapter_id),
    'firstName', e.first_name,
    'lastName', e.last_name,
    'locale', e.locale,
    'status', e.status,
    'createdAt', internal.iso(e.created_at),
    'answeredAt', case when e.answered_at is null then null else internal.iso(e.answered_at) end)
$$;

create function internal.enquiry_detail_json(e public.enquiries) returns jsonb
language sql stable security definer set search_path = '' as $$
  select internal.enquiry_summary_json(e) || pg_catalog.jsonb_build_object(
    'email', e.email,
    'phone', e.phone,
    'parentEmail', e.parent_email,
    'parentPhone', e.parent_phone,
    'message', e.message,
    'answeredBy', case when e.answered_by is null then null else internal.person_ref(e.answered_by) end)
$$;

-- Loads an enquiry the caller may manage, locking it when asked; PT404 for unknown and out of scope alike.
create function internal.enquiry_load(p_uid uuid, p_id uuid, p_lock boolean) returns public.enquiries
language plpgsql security definer set search_path = '' as $$
declare
  e public.enquiries;
begin
  if p_lock then
    select * into e from public.enquiries x where x.id = p_id for update;
  else
    select * into e from public.enquiries x where x.id = p_id;
  end if;
  if e.id is null or not internal.enquiry_may(p_uid, e.chapter_id) then
    perform internal.raise_not_found('enquiriesDb.errors.notFound');
  end if;
  return e;
end $$;

-- True when this request id already did this action to this enquiry (the repeat of a lost answer).
create function internal.enquiry_replayed(p_uid uuid, p_request_id uuid, p_action text, p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not internal.audit_replay(p_uid, p_request_id, p_action) then
    return false;
  end if;
  if not exists (select 1 from public.audit_log a
                  where a.actor_id = p_uid and a.request_id = p_request_id and a.entity_id = p_id::text) then
    perform internal.raise_conflict('dbCore.errors.requestIdReused');
  end if;
  return true;
end $$;

-- Newest first. p_before (the createdAt of the last row shown) pages backwards.
create function public.enquiry_list(
  p_status text default null, p_chapter uuid default null, p_limit int default 50, p_before timestamptz default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.enquiry_caller();
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_chapters uuid[];
  v_national boolean;
begin
  if p_status is not null and p_status not in ('new', 'answered', 'closed') then
    perform internal.raise_validation('enquiriesDb.errors.invalidInput', '{"status":"enquiriesDb.errors.invalidInput"}'::jsonb);
  end if;
  -- the scope once per chapter, not once per row
  select coalesce(array_agg(c.id), '{}'::uuid[]) into v_chapters from public.chapters c
   where internal.enquiry_may(v_uid, c.id);
  v_national := internal.enquiry_may(v_uid, null);
  return pg_catalog.jsonb_build_object(
    'items', coalesce((
      select pg_catalog.jsonb_agg(internal.enquiry_summary_json(x) order by x.created_at desc, x.id desc)
        from (select e.* from public.enquiries e
               where (e.chapter_id = any (v_chapters) or (e.chapter_id is null and v_national))
                 and (p_status is null or e.status = p_status)
                 and (p_chapter is null or e.chapter_id = p_chapter)
                 and (p_before is null or e.created_at < p_before)
               order by e.created_at desc, e.id desc
               limit v_limit) x), '[]'::jsonb),
    'newCount', (select count(*)::int from public.enquiries e
                  where e.status = 'new'
                    and (e.chapter_id = any (v_chapters) or (e.chapter_id is null and v_national))
                    and (p_chapter is null or e.chapter_id = p_chapter)));
end $$;

create function public.enquiry_get(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.enquiry_caller();
begin
  return internal.enquiry_detail_json(internal.enquiry_load(v_uid, p_id, false));
end $$;

-- Answered, closed, or new again. Setting the status it already has changes and records nothing.
create function public.enquiry_set_status(p_id uuid, p_status text, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.enquiry_caller();
  v_action text;
  v_summary text;
  e public.enquiries;
begin
  case p_status
    when 'answered' then v_action := 'enquiry.answered'; v_summary := 'enquiriesDb.audit.answered';
    when 'closed' then v_action := 'enquiry.closed'; v_summary := 'enquiriesDb.audit.closed';
    when 'new' then v_action := 'enquiry.reopened'; v_summary := 'enquiriesDb.audit.reopened';
    else
      perform internal.raise_validation('enquiriesDb.errors.invalidInput', '{"status":"enquiriesDb.errors.invalidInput"}'::jsonb);
  end case;
  e := internal.enquiry_load(v_uid, p_id, true);
  if internal.enquiry_replayed(v_uid, p_request_id, v_action, p_id) or e.status = p_status then
    return internal.enquiry_detail_json(e);
  end if;
  update public.enquiries x set
    status = p_status,
    -- answered sets who and when; new clears them; closed keeps what is there
    answered_at = case p_status when 'answered' then internal.now() when 'new' then null else x.answered_at end,
    answered_by = case p_status when 'answered' then v_uid when 'new' then null else x.answered_by end
   where x.id = p_id
  returning * into e;
  perform internal.audit_append(v_action, 'enquiry', p_id::text, e.chapter_id, null, v_summary, '{}'::jsonb,
    pg_catalog.jsonb_build_object('enquiryId', p_id), v_uid, false, p_request_id);
  return internal.enquiry_detail_json(e);
end $$;

-- For a person who asks to be forgotten: the row goes; the audit row keeps the id only.
create function public.enquiry_delete(p_id uuid, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.enquiry_caller();
  e public.enquiries;
begin
  if not internal.enquiry_replayed(v_uid, p_request_id, 'enquiry.deleted', p_id) then
    e := internal.enquiry_load(v_uid, p_id, true);
    delete from public.enquiries x where x.id = p_id;
    perform internal.audit_append('enquiry.deleted', 'enquiry', p_id::text, e.chapter_id, null,
      'enquiriesDb.audit.deleted', '{}'::jsonb, pg_catalog.jsonb_build_object('enquiryId', p_id), v_uid, false, p_request_id);
  end if;
  return pg_catalog.jsonb_build_object('id', p_id, 'deleted', true);
end $$;

revoke all on function internal.enquiry_caller(), internal.enquiry_may(uuid, uuid),
  internal.enquiry_summary_json(public.enquiries), internal.enquiry_detail_json(public.enquiries),
  internal.enquiry_load(uuid, uuid, boolean), internal.enquiry_replayed(uuid, uuid, text, uuid)
  from public, anon, authenticated;
revoke all on function public.enquiry_list(text, uuid, int, timestamptz), public.enquiry_get(uuid),
  public.enquiry_set_status(uuid, text, uuid), public.enquiry_delete(uuid, uuid)
  from public, anon;
grant execute on function public.enquiry_list(text, uuid, int, timestamptz), public.enquiry_get(uuid),
  public.enquiry_set_status(uuid, text, uuid), public.enquiry_delete(uuid, uuid)
  to authenticated;
