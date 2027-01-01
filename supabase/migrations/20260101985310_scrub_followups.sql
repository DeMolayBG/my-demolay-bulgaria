-- Hardening 2026-12-29, item 3: the known gaps of M2g.7 (docs/DECISIONS.md, M2g, item 20).
--
--  a. The size of a cleaned library file. A re-encoded image is smaller than the file the member submitted. When
--     the sweep cleans an object after submit_resource, `resources.file_size` kept the original size. The mark
--     now gives every resource stored under that name the clean object's size. public.resources has the
--     commit-time audit guard (20260101300020), so each changed row gets one system audit row `resource.scrubbed`
--     (ids and the two sizes, nothing else). `checksum_sha256` is the import source's checksum (930430 compares it
--     with the manifest), so it is left as it is.
--  b. Objects that keep failing. The sweep calls service_image_scrub_failed(bucket, name, error_key) when an object
--     fails; after IMAGE_SCRUB_MAX_ATTEMPTS (3) failures service_images_unscrubbed stops listing it, and a system
--     administrator sees it in public.image_scrub_stuck() and may send it back to the sweep with
--     public.image_scrub_retry(bucket, name) (audited `image_scrub.retried`). A successful mark clears the record.
--     The error key is an EdgeError key (`edgeErrors.errors.*`) or `unknown`: never a message, never personal data.
--  c. service_library_expired_objects listed every rejected or withdrawn submission past 30 days, also when its
--     object was already deleted, so after p_limit deleted rows a caller would never reach newer ones. It now lists
--     only objects that still exist. Its caller (the scheduled deleter) stays with koko's scheduler.
--
-- Replaced (create or replace; bodies copied from 20260101960150 and changed only as marked "-- 985310"):
--   public.service_image_scrub_mark, public.service_images_unscrubbed, public.service_library_expired_objects.

insert into app.audit_actions (code) values ('resource.scrubbed'), ('image_scrub.retried') on conflict do nothing;

-- Appended to the list earlier migrations registered (register_require_audit would replace it).
update internal.require_audit_registry
   set allowed_actions = (select array(select distinct a from unnest(allowed_actions || array['resource.scrubbed']) a order by a))
 where table_name = 'public.resources'::regclass;

create table public.image_scrub_failures (
  bucket         text not null check (bucket in ('avatars', 'post-photos', 'event-images', 'resources')),
  object_name    text not null check (char_length(object_name) between 1 and 1024),
  attempts       int not null default 1 check (attempts >= 1),
  last_error     text not null check (last_error ~ '^[A-Za-z0-9_.]{1,100}$'),
  first_failed_at timestamptz not null default internal.now(),
  last_failed_at timestamptz not null default internal.now(),
  primary key (bucket, object_name)
);
comment on table public.image_scrub_failures is 'Stored pictures and videos the scrub sweep failed to clean (attempts, last error key). No personal data beyond the object path.';
alter table public.image_scrub_failures enable row level security;
alter table public.image_scrub_failures force row level security;
revoke all on public.image_scrub_failures from public, anon, authenticated;

-- The number of failed sweeps after which an object is left for a system administrator.
create function internal.image_scrub_max_attempts() returns int
language sql immutable set search_path = '' as $$ select 3 $$;
revoke all on function internal.image_scrub_max_attempts() from public, anon, authenticated;

create or replace function public.service_image_scrub_mark(p_bucket text, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r record;  -- 985310
begin
  if p_bucket is null or not (p_bucket = any (array['avatars', 'post-photos', 'event-images', 'resources'])) then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('bucket', 'dbCore.errors.invalidInput'));
  end if;
  if p_name is null or char_length(p_name) not between 1 and 1024 then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('name', 'dbCore.errors.invalidInput'));
  end if;
  insert into public.image_scrub_marks (bucket, object_name, scrubbed_at) values (p_bucket, p_name, internal.now())
  on conflict (bucket, object_name) do update set scrubbed_at = excluded.scrubbed_at;
  -- 985310: a clean object is no longer a failure
  delete from public.image_scrub_failures f where f.bucket = p_bucket and f.object_name = p_name;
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
    -- 985310: a submitted or published item takes the clean size too (one system audit row per changed item)
    for r in
      update public.resources x
         set file_size = (o.metadata ->> 'size')::bigint
        from storage.objects o, (select y.id, y.file_size as old_size from public.resources y
                                  where y.storage_bucket = 'resources' and y.storage_path = p_name) old
       where x.id = old.id and o.bucket_id = 'resources' and o.name = p_name
         and (o.metadata ->> 'size') ~ '^\d{1,12}$'
         and (o.metadata ->> 'size')::bigint between 1 and 524288000
         and x.file_size <> (o.metadata ->> 'size')::bigint
      returning x.id, x.chapter_id, old.old_size, x.file_size
    loop
      perform internal.audit_append('resource.scrubbed', 'resource', r.id::text, r.chapter_id, null,
        'messages.audit.resourceScrubbed', '{}'::jsonb,
        pg_catalog.jsonb_build_object('oldSize', r.old_size, 'newSize', r.file_size), null, true, null);
    end loop;
  end if;
end $$;

create or replace function public.service_images_unscrubbed(p_bucket text, p_min_age interval default '15 minutes', p_limit int default 100)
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
               -- 985310: an object that failed too often waits for a system administrator
               and not exists (select 1 from public.image_scrub_failures f
                                where f.bucket = so.bucket_id and f.object_name = so.name
                                  and f.attempts >= internal.image_scrub_max_attempts())
             order by so.created_at, so.name
             limit least(greatest(coalesce(p_limit, 100), 1), 500)) o), '[]'::jsonb);
end $$;

create or replace function public.service_library_expired_objects(p_limit int default 100) returns jsonb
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
               -- 985310: only objects that are still stored
               and exists (select 1 from storage.objects o where o.bucket_id = r.storage_bucket and o.name = r.storage_path)
             order by v.decided_at, r.id
             limit least(greatest(coalesce(p_limit, 100), 1), 500)) x), '[]'::jsonb);
end $$;

-- The sweep records a failure (service_role only). Returns the attempts so far.
create function public.service_image_scrub_failed(p_bucket text, p_name text, p_error text default 'unknown') returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_error text := case when coalesce(p_error, '') ~ '^[A-Za-z0-9_.]{1,100}$' then p_error else 'unknown' end;
  v_attempts int;
begin
  if p_bucket is null or not (p_bucket = any (array['avatars', 'post-photos', 'event-images', 'resources'])) then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('bucket', 'dbCore.errors.invalidInput'));
  end if;
  if p_name is null or char_length(p_name) not between 1 and 1024 then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('name', 'dbCore.errors.invalidInput'));
  end if;
  insert into public.image_scrub_failures (bucket, object_name, attempts, last_error, first_failed_at, last_failed_at)
  values (p_bucket, p_name, 1, v_error, internal.now(), internal.now())
  on conflict (bucket, object_name) do update
    set attempts = public.image_scrub_failures.attempts + 1, last_error = excluded.last_error, last_failed_at = excluded.last_failed_at
  returning attempts into v_attempts;
  return v_attempts;
end $$;

-- ImageScrubStuck {bucket, name, attempts, lastError, firstFailedAt, lastFailedAt}: objects the sweep gave up on,
-- for a system administrator (system.manage), oldest failure first, at most 200. Objects already deleted are left out.
create function public.image_scrub_stuck() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.admin_caller();
begin
  if not app.can_anywhere('system.manage') then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
             'bucket', f.bucket, 'name', f.object_name, 'attempts', f.attempts, 'lastError', f.last_error,
             'firstFailedAt', internal.iso(f.first_failed_at), 'lastFailedAt', internal.iso(f.last_failed_at))
             order by f.first_failed_at, f.bucket, f.object_name)
      from (select * from public.image_scrub_failures x
             where x.attempts >= internal.image_scrub_max_attempts()
               and exists (select 1 from storage.objects o where o.bucket_id = x.bucket and o.name = x.object_name)
             order by x.first_failed_at, x.bucket, x.object_name
             limit 200) f), '[]'::jsonb);
end $$;

-- Sends a stuck object back to the sweep (its failure record is removed). Audited with the bucket only.
create function public.image_scrub_retry(p_bucket text, p_name text, p_request_id uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.admin_caller();
begin
  if not app.can_anywhere('system.manage') then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'image_scrub.retried') then
    return;
  end if;
  delete from public.image_scrub_failures f where f.bucket = p_bucket and f.object_name = p_name;
  if not found then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  perform internal.audit_append('image_scrub.retried', 'storage_object', p_bucket || '/' || p_name, null, null,
    'messages.audit.imageScrubRetried', '{}'::jsonb, pg_catalog.jsonb_build_object('bucket', p_bucket),
    null, false, p_request_id);
end $$;

revoke all on function public.service_image_scrub_mark(text, text),
  public.service_images_unscrubbed(text, interval, int), public.service_library_expired_objects(int),
  public.service_image_scrub_failed(text, text, text), public.image_scrub_stuck(), public.image_scrub_retry(text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.service_image_scrub_mark(text, text),
  public.service_images_unscrubbed(text, interval, int), public.service_library_expired_objects(int),
  public.service_image_scrub_failed(text, text, text)
  to service_role;
grant execute on function public.image_scrub_stuck(), public.image_scrub_retry(text, text, uuid) to authenticated;
