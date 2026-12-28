-- M2g.3: the scrub marks, written and read by the image-scrub function and its sweep (M2g.7).
--
--   service_image_scrub_mark(bucket, name)              marks one object as scrubbed (idempotent); an open library
--                                                       reservation takes the clean object's size (M2g.7)
--   service_images_unscrubbed(bucket, min_age, limit)   the sweep's list: image objects (and mp4 or mov in resources)
--                                                       older than min_age that have no mark, oldest first
--   service_library_expired_objects(limit)              rejected and withdrawn submissions 30 days after the
--                                                       decision, for the sweep to delete their objects
-- All three are service_role only.

create function public.service_image_scrub_mark(p_bucket text, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_bucket is null or not (p_bucket = any (array['avatars', 'post-photos', 'event-images', 'resources'])) then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('bucket', 'dbCore.errors.invalidInput'));
  end if;
  if p_name is null or char_length(p_name) not between 1 and 1024 then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('name', 'dbCore.errors.invalidInput'));
  end if;
  insert into public.image_scrub_marks (bucket, object_name, scrubbed_at) values (p_bucket, p_name, internal.now())
  on conflict (bucket, object_name) do update set scrubbed_at = excluded.scrubbed_at;
  -- M2g.7: a re-encoded library image is smaller than the file the member reserved. An open reservation takes
  -- the clean object's size, so submit_resource's size check compares against what is stored now.
  if p_bucket = 'resources' then
    update public.resource_uploads u
       set declared_size = (o.metadata ->> 'size')::bigint
      from storage.objects o
     where o.bucket_id = 'resources' and o.name = p_name
       and u.storage_path = p_name and u.consumed_at is null
       and (o.metadata ->> 'size') ~ '^\d{1,12}$'
       and u.declared_size <> (o.metadata ->> 'size')::bigint;
  end if;
end $$;

create function public.service_images_unscrubbed(p_bucket text, p_min_age interval default '15 minutes', p_limit int default 100)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_ext text := case when p_bucket = 'resources' then '\.(png|jpe?g|webp|mp4|mov)$' else '\.(png|jpe?g|webp)$' end;
begin
  if p_bucket is null or not (p_bucket = any (array['avatars', 'post-photos', 'event-images', 'resources'])) then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('bucket', 'dbCore.errors.invalidInput'));
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('bucket', o.bucket_id, 'name', o.name, 'createdAt', internal.iso(o.created_at))
                                order by o.created_at, o.name)
      from (select so.bucket_id, so.name, so.created_at from storage.objects so
             where so.bucket_id = p_bucket
               and so.name ~* v_ext
               and so.created_at <= internal.now() - greatest(coalesce(p_min_age, interval '15 minutes'), interval '0')
               and not exists (select 1 from public.image_scrub_marks s where s.bucket = so.bucket_id and s.object_name = so.name)
             order by so.created_at, so.name
             limit least(greatest(coalesce(p_limit, 100), 1), 500)) o), '[]'::jsonb);
end $$;

create function public.service_library_expired_objects(p_limit int default 100) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('resourceId', x.id, 'bucket', x.storage_bucket, 'path', x.storage_path)
                                order by x.decided_at, x.id)
      from (select r.id, r.storage_bucket, r.storage_path, v.decided_at
              from public.resources r
              join lateral (select rv.decided_at from public.resource_reviews rv where rv.resource_id = r.id
                             order by rv.decided_at desc, rv.id desc limit 1) v on true
             where r.status = 'rejected' and v.decided_at <= internal.now() - interval '30 days'
             order by v.decided_at, r.id
             limit least(greatest(coalesce(p_limit, 100), 1), 500)) x), '[]'::jsonb);
end $$;

revoke all on function public.service_image_scrub_mark(text, text),
  public.service_images_unscrubbed(text, interval, int), public.service_library_expired_objects(int)
  from public, anon, authenticated;
grant execute on function public.service_image_scrub_mark(text, text),
  public.service_images_unscrubbed(text, interval, int), public.service_library_expired_objects(int)
  to service_role;
