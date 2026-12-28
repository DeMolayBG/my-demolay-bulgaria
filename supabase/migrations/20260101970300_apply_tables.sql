-- M2h.4: the membership application of a candidate who is not in the registry (M2d Q16, decision 8 of "2026-12-22: M2h
-- scope"). Two tables: the core application (names, contacts, school, parents, the chapter's steps) and the restricted
-- part (the belief answer, the sponsors, the parents' Masonic status, Masonic relatives), which is special-category and
-- family data. RLS is enabled and forced in 970320 and neither table has any grant: every read and write goes through
-- the definer functions of 970330 to 970360. At initiation or withdrawal the core row is scrubbed (every name,
-- contact, address and school field nulled) and the restricted row deleted; the shell is purged 12 months later.

create table public.membership_applications (
  id                 uuid primary key default extensions.gen_random_uuid(),
  reference          text not null unique check (reference ~ '^[A-HJ-NP-Z2-9]{8}$'),
  chapter_id         uuid not null references public.chapters (id) on delete restrict,
  status             text not null default 'submitted'
    check (status in ('submitted', 'in_review', 'ready_for_ballot', 'elected', 'deferred', 'rejected', 'initiated', 'withdrawn')),
  submitted_by       text not null check (submitted_by in ('applicant', 'parent')),
  first_name_en      text check (first_name_en is null or char_length(first_name_en) between 1 and 80),
  last_name_en       text check (last_name_en is null or char_length(last_name_en) between 1 and 80),
  middle_name_en     text check (middle_name_en is null or char_length(middle_name_en) <= 80),
  first_name_bg      text check (first_name_bg is null or char_length(first_name_bg) between 1 and 80),
  last_name_bg       text check (last_name_bg is null or char_length(last_name_bg) between 1 and 80),
  birth_date         date,
  email              extensions.citext check (email is null or char_length(email::text) <= 254),
  phone              text check (phone is null or char_length(phone) <= 40),
  address_line       text check (address_line is null or char_length(address_line) <= 300),
  city               text check (city is null or char_length(city) <= 120),
  postal_code        text check (postal_code is null or char_length(postal_code) <= 20),
  school_name        text check (school_name is null or char_length(school_name) <= 200),
  school_grade       text check (school_grade is null or char_length(school_grade) <= 40),
  interests          text check (interests is null or char_length(interests) <= 500),
  how_heard          text check (how_heard is null or char_length(how_heard) <= 200),
  parent1_name       text check (parent1_name is null or char_length(parent1_name) <= 200),
  parent1_relation   text check (parent1_relation is null or char_length(parent1_relation) <= 60),
  parent1_email      extensions.citext check (parent1_email is null or char_length(parent1_email::text) <= 254),
  parent1_phone      text check (parent1_phone is null or char_length(parent1_phone) <= 40),
  parent2_name       text check (parent2_name is null or char_length(parent2_name) <= 200),
  parent2_relation   text check (parent2_relation is null or char_length(parent2_relation) <= 60),
  parent2_email      extensions.citext check (parent2_email is null or char_length(parent2_email::text) <= 254),
  parent2_phone      text check (parent2_phone is null or char_length(parent2_phone) <= 40),
  parent_consent     boolean not null default false,
  privacy_accepted_at timestamptz not null,
  first_reading_on   date,
  second_reading_on  date,
  interview_on       date,
  ballot_minutes_id  uuid references public.chapter_minutes (id) on delete restrict,
  ballot_result      text check (ballot_result is null or ballot_result in ('elected', 'deferred', 'rejected')),
  decided_by         uuid references public.members (user_id) on delete set null,
  decided_at         timestamptz,
  initiated_on       date,
  person_id          uuid references public.person_records (id) on delete restrict,
  created_at         timestamptz not null default internal.now(),
  updated_at         timestamptz not null default internal.now(),
  purge_after        date,
  check (second_reading_on is null or first_reading_on is null or second_reading_on >= first_reading_on)
);
create index membership_applications_chapter_idx on public.membership_applications (chapter_id, status, created_at desc);
create index membership_applications_dedupe_idx on public.membership_applications (email, birth_date) where email is not null;
create index membership_applications_purge_idx on public.membership_applications (purge_after) where purge_after is not null;
create index membership_applications_minutes_idx on public.membership_applications (ballot_minutes_id);
create index membership_applications_person_idx on public.membership_applications (person_id);
create index membership_applications_decided_by_idx on public.membership_applications (decided_by);
create trigger membership_applications_touch before update on public.membership_applications
  for each row execute function internal.touch_updated_at();
comment on table public.membership_applications is 'PII+MINORS+SPECIAL: membership applications of candidates not yet in the registry (M2h.4). No grant: read and written only through the definer functions of band 97 (970330 to 970360). Scrubbed at initiation or withdrawal, purged APPLICATION_RETENTION_MONTHS after the decision.';

create table public.application_restricted (
  application_id      uuid primary key references public.membership_applications (id) on delete cascade,
  belief_answer       text not null check (char_length(belief_answer) between 1 and 500),
  sponsor_names       text[] not null check (cardinality(sponsor_names) between 1 and 3),
  sponsor_lodge       text check (sponsor_lodge is null or char_length(sponsor_lodge) <= 200),
  sponsor_lodge_town  text check (sponsor_lodge_town is null or char_length(sponsor_lodge_town) <= 120),
  parent1_status      text check (parent1_status is null or parent1_status in ('mason', 'senior_demolay', 'both', 'neither', 'unknown')),
  parent2_status      text check (parent2_status is null or parent2_status in ('mason', 'senior_demolay', 'both', 'neither', 'unknown')),
  masonic_relatives   jsonb not null default '[]'
    check (pg_catalog.jsonb_typeof(masonic_relatives) = 'array' and pg_catalog.jsonb_array_length(masonic_relatives) <= 20)
);
comment on table public.application_restricted is 'PII+MINORS+SPECIAL: the belief answer, the sponsors, the parents'' Masonic status and Masonic relatives of an application. Never in a log, an audit row or a notification. No grant. Copied into person_restricted at initiation, then deleted.';
