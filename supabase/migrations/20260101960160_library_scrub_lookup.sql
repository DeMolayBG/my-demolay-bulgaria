-- M2g.7: the one lookup the image-scrub function needs before it touches a library object a member asked it to
-- clean. A member may name only an object of their own upload reservation: still open (uploaded, not yet
-- submitted) or already submitted and waiting for review. Anything else, including an approved item, answers
-- `allowed: false`, and the function refuses with 403. Service role only; nothing about other people is
-- returned (only whether the caller's path is theirs, and the declared file type).
create function public.service_resource_upload_scrubbable(p_user uuid, p_path text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_row public.resource_uploads;
  v_status text;
begin
  if p_user is null or p_path is null or char_length(p_path) not between 1 and 1024 then
    return pg_catalog.jsonb_build_object('allowed', false);
  end if;
  select * into v_row from public.resource_uploads u where u.storage_path = p_path and u.uploaded_by = p_user;
  if not found then
    return pg_catalog.jsonb_build_object('allowed', false);
  end if;
  if v_row.consumed_at is not null then
    select r.status into v_status from public.resources r where r.id = coalesce(v_row.resource_id, v_row.reserved_resource_id);
    if v_status is distinct from 'pending' then
      return pg_catalog.jsonb_build_object('allowed', false);
    end if;
  end if;
  return pg_catalog.jsonb_build_object('allowed', true, 'fileType', v_row.file_type);
end $$;

revoke all on function public.service_resource_upload_scrubbable(uuid, text) from public, anon, authenticated;
grant execute on function public.service_resource_upload_scrubbable(uuid, text) to service_role;
