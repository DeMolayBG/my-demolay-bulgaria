-- M2g.3: member submissions to the library. The schema side: two review states on public.resources, the
-- parents' section, webp images, the review history and the scrub marks.
--
-- Changed objects of band 30 (constraints dropped and recreated; the old definition is in the comment):
--   resources_status_check     was  status in ('active', 'archived')
--   resources_category_check   was  category in ('new_members', 'meetings', 'events', 'policies', 'leadership',
--                                                'rituals', 'forms', 'branding')
--   resources_file_type_check  was  file_type in ('pdf', 'docx', 'xlsx', 'pptx', 'png', 'jpg', 'svg', 'zip', 'mp4', 'txt')
-- The visibility check is unchanged: a parents' item is national, category `parents` and visibility
-- `all_members`, so the read rule of band 98 (resource.read anywhere, which every member type holds) shows it
-- to everyone signed in without replacing that policy (DECISIONS, M2g 2026-12-28).

alter table public.resources drop constraint resources_status_check;
alter table public.resources add constraint resources_status_check
  check (status in ('active', 'archived', 'pending', 'rejected'));
alter table public.resources drop constraint resources_category_check;
alter table public.resources add constraint resources_category_check
  check (category in ('new_members', 'meetings', 'events', 'policies', 'leadership', 'rituals', 'forms', 'branding', 'parents'));
alter table public.resources drop constraint resources_file_type_check;
alter table public.resources add constraint resources_file_type_check
  check (file_type in ('pdf', 'docx', 'xlsx', 'pptx', 'png', 'jpg', 'webp', 'svg', 'zip', 'mp4', 'mov', 'txt'));

-- When a member sent the item for review; null for staff uploads. uploaded_by is the submitter.
alter table public.resources add column submitted_at timestamptz;
grant select (submitted_at) on public.resources to authenticated;
create index resources_pending_idx on public.resources (chapter_id, submitted_at) where status = 'pending';

-- The review history of a submission: approved, rejected (with the reason) or withdrawn by the uploader.
create table public.resource_reviews (
  id          bigint generated always as identity primary key,
  resource_id uuid not null references public.resources (id) on delete cascade,
  decision    text not null check (decision in ('approved', 'rejected', 'withdrawn')),
  reason      text check (reason is null or char_length(reason) between 5 and 300),
  reviewer_id uuid not null references public.members (user_id) on delete restrict,
  decided_at  timestamptz not null default internal.now()
);
comment on table public.resource_reviews is 'PII: who decided on a library submission, and the rejection reason. Read only through the definer RPCs.';
create index resource_reviews_resource_idx on public.resource_reviews (resource_id, decided_at desc);
create index resource_reviews_reviewer_idx on public.resource_reviews (reviewer_id);
alter table public.resource_reviews enable row level security;
alter table public.resource_reviews force row level security;
-- No grant to authenticated and no policy: the uploader and the approvers read a review through
-- list_my_submissions and list_pending_resources (definer RPCs).
revoke all on public.resource_reviews from public, anon, authenticated;

-- The scrub marker: image-scrub writes one row per object after the server scrub (images) or after the
-- location was removed and verified (mp4). The approval gate and the sweep read it. Service writes only.
create table public.image_scrub_marks (
  bucket      text not null check (bucket in ('avatars', 'post-photos', 'event-images', 'resources')),
  object_name text not null check (char_length(object_name) between 1 and 1024),
  scrubbed_at timestamptz not null default internal.now(),
  primary key (bucket, object_name)
);
comment on table public.image_scrub_marks is 'Which stored images and videos the server has scrubbed of metadata and location. No personal data.';
alter table public.image_scrub_marks enable row level security;
alter table public.image_scrub_marks force row level security;
revoke all on public.image_scrub_marks from public, anon, authenticated;

-- The bucket accepts webp images (member submissions). The 500 MiB bucket cap is unchanged; the member
-- limits are app.limits LIBRARY_*_MAX_MIB.
update storage.buckets
   set allowed_mime_types = array[
     'application/pdf',
     'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
     'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
     'application/vnd.openxmlformats-officedocument.presentationml.presentation',
     'image/png', 'image/jpeg', 'image/webp', 'image/svg+xml',
     'application/zip', 'application/x-zip-compressed',
     'video/mp4', 'video/quicktime', 'text/plain']
 where id = 'resources';
