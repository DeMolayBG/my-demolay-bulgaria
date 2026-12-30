-- M5.1: the enquiries sent through the public website's form (answered from the member app). One table, personal data
-- that may concern minors. RLS is enabled and forced and there is no grant and no policy: every read and write goes
-- through the definer functions of 996020 to 996040. A row is deleted 12 months after it arrived (996040).

create table public.enquiries (
  id            uuid primary key default extensions.gen_random_uuid(),
  enquirer      text not null check (enquirer in ('young_man', 'parent', 'organisation', 'other')),
  age_band      text check (age_band is null or age_band in ('12_13', '14_17', '18_21')),
  parent_email  extensions.citext check (parent_email is null or char_length(parent_email::text) <= 254),
  parent_phone  text check (parent_phone is null or char_length(parent_phone) <= 40),
  -- null: "I'm not sure", for the national office
  chapter_id    uuid references public.chapters (id) on delete restrict,
  first_name    text not null check (char_length(first_name) between 1 and 80),
  last_name     text check (last_name is null or char_length(last_name) <= 80),
  email         extensions.citext check (email is null or char_length(email::text) <= 254),
  phone         text check (phone is null or char_length(phone) <= 40),
  message       text check (message is null or char_length(message) <= 1000),
  locale        text not null check (locale in ('bg', 'en')),
  privacy_accepted_at timestamptz not null,
  status        text not null default 'new' check (status in ('new', 'answered', 'closed')),
  answered_at   timestamptz,
  answered_by   uuid references public.members (user_id) on delete set null,
  reminded_at   timestamptz,
  -- millisecond precision, so the createdAt of the JSON is an exact cursor for enquiry_list
  created_at    timestamptz not null default pg_catalog.date_trunc('milliseconds', internal.now()),
  purge_after   timestamptz not null default (pg_catalog.date_trunc('milliseconds', internal.now()) + interval '12 months'),
  check (email is not null or phone is not null),
  check ((age_band is not null) = (enquirer = 'young_man')),
  check (case when age_band = '12_13' then parent_email is not null or parent_phone is not null
              else parent_email is null and parent_phone is null end)
);
create index enquiries_chapter_idx on public.enquiries (chapter_id, status, created_at desc);
create index enquiries_status_idx on public.enquiries (status, created_at desc);
create index enquiries_created_idx on public.enquiries (created_at desc);
create index enquiries_purge_idx on public.enquiries (purge_after);
create index enquiries_answered_by_idx on public.enquiries (answered_by);
comment on table public.enquiries is 'PII+MINORS: enquiries from the public website (M5): names, contacts and a free message, possibly of a 12-year-old. No grant: read and written only through the definer functions of 996020 to 996040. Deleted 12 months after it arrived.';

alter table public.enquiries enable row level security;
alter table public.enquiries force row level security;
revoke all on public.enquiries from public, anon, authenticated, service_role;
