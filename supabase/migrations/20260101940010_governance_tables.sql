-- M2e.1 chapter governance (band 94): the office catalogue, office terms, the meeting minutes with their
-- stations, attendance list, office decisions and ballot, the "About your chapter" answers and their
-- progress, the audit vocabulary and the guards. Every table is written only by the security-definer RPCs of
-- this band and read only through them (no table grant; RLS forced in 940020).
-- A fresh reset applies this band before M2f's band 95; production applies it after (build order). Nothing
-- here names a dues_* object.

-- ---------------------------------------------------------------------------------------------
-- The office catalogue (DI Rules and Regulations 317.1; 314 for the Chairman). The TypeScript
-- catalogue apps/member/src/domain/offices.ts holds the same literal list; offices.catalogue.test.ts
-- reads the rows between the markers below, and 94_governance_catalogue.sql asserts them.
-- ---------------------------------------------------------------------------------------------
create table app.offices (
  code        text primary key check (code ~ '^[a-z][a-z0-9_]{1,30}$'),
  station_no  int check (station_no is null or station_no between 1 and 22),
  level       text not null check (level in ('chapter', 'advisory', 'national')),
  grants_role text references app.roles (code),
  recorded_by text[] not null check (cardinality(recorded_by) > 0
                                     and recorded_by <@ array['scribe_from_minutes', 'mc', 'chairman', 'sysadmin']),
  elected     boolean not null,
  age_rule    text not null check (age_rule in ('active_member', 'adult_or_advisor', 'any_member')),
  sort_order  int not null unique
);
comment on table app.offices is 'Reference: the chapter offices of DI 317.1, the Chairman and the National Master Councillor.';
alter table app.offices enable row level security;
alter table app.offices force row level security;
revoke all on app.offices from public, anon, authenticated, service_role;
create index offices_grants_role_idx on app.offices (grants_role);

-- offices:begin
insert into app.offices (code, station_no, level, grants_role, recorded_by, elected, age_rule, sort_order) values
  ('mc', 1, 'chapter', 'ch_mc', array['scribe_from_minutes', 'sysadmin'], true, 'active_member', 1),
  ('sentinel', 2, 'chapter', null, array['mc', 'sysadmin'], false, 'active_member', 2),
  ('sc', 3, 'chapter', null, array['scribe_from_minutes', 'sysadmin'], true, 'active_member', 3),
  ('standard_bearer', 4, 'chapter', null, array['mc', 'sysadmin'], false, 'active_member', 4),
  ('jc', 5, 'chapter', null, array['scribe_from_minutes', 'sysadmin'], true, 'active_member', 5),
  ('almoner', 6, 'chapter', null, array['mc', 'sysadmin'], false, 'active_member', 6),
  ('treasurer', 7, 'chapter', 'ch_treas', array['chairman', 'sysadmin'], false, 'any_member', 7),
  ('orator', 8, 'chapter', null, array['mc', 'sysadmin'], false, 'active_member', 8),
  ('scribe', 9, 'chapter', 'ch_sec', array['chairman', 'sysadmin'], false, 'adult_or_advisor', 9),
  ('preceptor_1', 10, 'chapter', null, array['mc', 'sysadmin'], false, 'active_member', 10),
  ('preceptor_2', 11, 'chapter', null, array['mc', 'sysadmin'], false, 'active_member', 11),
  ('preceptor_3', 12, 'chapter', null, array['mc', 'sysadmin'], false, 'active_member', 12),
  ('preceptor_4', 13, 'chapter', null, array['mc', 'sysadmin'], false, 'active_member', 13),
  ('preceptor_5', 14, 'chapter', null, array['mc', 'sysadmin'], false, 'active_member', 14),
  ('preceptor_6', 15, 'chapter', null, array['mc', 'sysadmin'], false, 'active_member', 15),
  ('preceptor_7', 16, 'chapter', null, array['mc', 'sysadmin'], false, 'active_member', 16),
  ('chaplain', 17, 'chapter', null, array['mc', 'sysadmin'], false, 'active_member', 17),
  ('senior_deacon', 18, 'chapter', null, array['mc', 'sysadmin'], false, 'active_member', 18),
  ('junior_deacon', 19, 'chapter', null, array['mc', 'sysadmin'], false, 'active_member', 19),
  ('senior_steward', 20, 'chapter', null, array['mc', 'sysadmin'], false, 'active_member', 20),
  ('junior_steward', 21, 'chapter', null, array['mc', 'sysadmin'], false, 'active_member', 21),
  ('marshal', 22, 'chapter', null, array['mc', 'sysadmin'], false, 'active_member', 22),
  ('organist', null, 'chapter', null, array['mc', 'sysadmin'], false, 'active_member', 23),
  ('chairman', null, 'advisory', 'ch_chairman', array['sysadmin'], false, 'adult_or_advisor', 24),
  ('nat_mc', null, 'national', 'nat_mc', array['sysadmin'], false, 'active_member', 25);
-- offices:end

-- ---------------------------------------------------------------------------------------------
-- Audit vocabulary (the TypeScript AUDIT_ACTIONS alone does not register codes).
-- ---------------------------------------------------------------------------------------------
insert into app.audit_actions (code) values
  ('office.recorded'),
  ('office.ended'),
  ('office.corrected'),
  ('office.vacancy_flagged'),
  ('minutes.drafted'),
  ('minutes.updated'),
  ('minutes.submitted'),
  ('minutes.returned'),
  ('minutes.approved'),
  ('minutes.reopened'),
  ('minutes.ballot_viewed'),
  ('chapter_setup.answered'),
  ('chapter_setup.applied'),
  ('chapter_setup.rejected')
on conflict do nothing;

-- ---------------------------------------------------------------------------------------------
-- Minutes (Протокол). The agenda texts of the eight items live in `agenda` (validated by save_minutes:
-- known keys, strings of at most 2000 characters); money is in euro cents.
-- ---------------------------------------------------------------------------------------------
create table public.chapter_minutes (
  id                   uuid primary key default extensions.gen_random_uuid(),
  chapter_id           uuid not null references public.chapters (id) on delete restrict,
  number               int not null check (number between 1 and 9999),
  year                 int not null check (year between 2000 and 2100),
  meeting_date         date not null,
  place                text not null default '' check (char_length(place) <= 200),
  event_id             uuid references public.events (id) on delete set null,
  opened_initiatory_at time,
  opened_demolay_at    time,
  closed_at            time,
  visitors_welcomed_by text check (visitors_welcomed_by is null or char_length(visitors_welcomed_by) <= 120),
  agenda               jsonb not null default '{}' check (pg_catalog.jsonb_typeof(agenda) = 'object'),
  currency             text not null default 'EUR' check (currency = 'EUR'),
  opening_balance_cents bigint,
  received_cents       bigint check (received_cents is null or received_cents >= 0),
  spent_cents          bigint check (spent_cents is null or spent_cents >= 0),
  balance_cents        bigint,
  balance_on           date,
  balance_differs      boolean not null default false,
  ballot_elected       int not null default 0 check (ballot_elected >= 0),
  ballot_deferred      int not null default 0 check (ballot_deferred >= 0),
  ballot_rejected      int not null default 0 check (ballot_rejected >= 0),
  status               text not null default 'draft' check (status in ('draft', 'submitted', 'approved')),
  drafted_by           uuid not null references public.members (user_id) on delete restrict,
  submitted_at         timestamptz,
  approved_by          uuid references public.members (user_id) on delete restrict,
  approved_at          timestamptz,
  return_note          text check (return_note is null or char_length(return_note) <= 500),
  resource_id          uuid references public.resources (id) on delete set null,
  created_at           timestamptz not null default internal.now(),
  updated_at           timestamptz not null default internal.now(),
  unique (chapter_id, year, number),
  check ((status = 'approved') = (approved_at is not null))
);
-- One open draft per chapter at a time.
create unique index chapter_minutes_one_draft on public.chapter_minutes (chapter_id) where status = 'draft';
create index chapter_minutes_chapter_date_idx on public.chapter_minutes (chapter_id, meeting_date);
create index chapter_minutes_event_idx on public.chapter_minutes (event_id);
create index chapter_minutes_drafted_by_idx on public.chapter_minutes (drafted_by);
create index chapter_minutes_approved_by_idx on public.chapter_minutes (approved_by);
create index chapter_minutes_resource_idx on public.chapter_minutes (resource_id);
comment on table public.chapter_minutes is 'PII+MINORS: chapter meeting minutes (Протокол). Written and read only through the governance RPCs.';

-- Who sat at each station (the template's 22 stations plus the Organist).
create table public.minutes_stations (
  minutes_id  uuid not null references public.chapter_minutes (id) on delete cascade,
  office_code text not null references app.offices (code),
  person_id   uuid references public.person_records (id) on delete restrict,
  user_id     uuid references public.members (user_id) on delete restrict,
  primary key (minutes_id, office_code)
);
create index minutes_stations_person_idx on public.minutes_stations (person_id);
create index minutes_stations_user_idx on public.minutes_stations (user_id);
create index minutes_stations_office_idx on public.minutes_stations (office_code);
comment on table public.minutes_stations is 'PII+MINORS: who sat at each station of a meeting.';

-- The attendance list (Присъствен списък): advisors, members, visitors.
create table public.minutes_attendance (
  id                 uuid primary key default extensions.gen_random_uuid(),
  minutes_id         uuid not null references public.chapter_minutes (id) on delete cascade,
  person_id          uuid references public.person_records (id) on delete restrict,
  user_id            uuid references public.members (user_id) on delete restrict,
  visitor_name       text check (visitor_name is null or char_length(visitor_name) between 1 and 120),
  visitor_chapter    text check (visitor_chapter is null or char_length(visitor_chapter) <= 120),
  grp                text not null check (grp in ('advisor', 'member', 'visitor')),
  jurisdiction       text check (jurisdiction is null or char_length(jurisdiction) <= 120),
  status             text not null check (status in ('present', 'absent', 'excused')),
  excuse_approved_by uuid references public.members (user_id) on delete restrict,
  excuse_note        text check (excuse_note is null or char_length(excuse_note) <= 200),
  -- exactly one of a person (record or account) or a visitor's name
  check ((visitor_name is null) = (person_id is not null or user_id is not null)),
  check (visitor_name is null or grp = 'visitor'),
  check (excuse_approved_by is null or status in ('absent', 'excused'))
);
create unique index minutes_attendance_person_key on public.minutes_attendance (minutes_id, person_id) where person_id is not null;
create unique index minutes_attendance_user_key on public.minutes_attendance (minutes_id, user_id) where user_id is not null;
create index minutes_attendance_minutes_idx on public.minutes_attendance (minutes_id);
create index minutes_attendance_person_idx on public.minutes_attendance (person_id);
create index minutes_attendance_user_idx on public.minutes_attendance (user_id);
create index minutes_attendance_excuse_idx on public.minutes_attendance (excuse_approved_by);
comment on table public.minutes_attendance is 'PII+MINORS: the minutes attendance list; visitors are a name and a chapter only.';

-- The offices a meeting decided (agenda item 7): elections, appointments, resignations, vacancies. The term
-- recorded from a decision points back through office_terms.minutes_id (no column here, so recording an office
-- never rewrites approved minutes).
create table public.minutes_office_decisions (
  id               uuid primary key default extensions.gen_random_uuid(),
  minutes_id       uuid not null references public.chapter_minutes (id) on delete cascade,
  office_code      text not null references app.offices (code),
  person_id        uuid references public.person_records (id) on delete restrict,
  user_id          uuid references public.members (user_id) on delete restrict,
  kind             text not null check (kind in ('elected', 'appointed', 'resigned', 'vacated')),
  check (person_id is not null or user_id is not null)
);
create index minutes_office_decisions_minutes_idx on public.minutes_office_decisions (minutes_id);
create index minutes_office_decisions_person_idx on public.minutes_office_decisions (person_id);
create index minutes_office_decisions_user_idx on public.minutes_office_decisions (user_id);
create index minutes_office_decisions_office_idx on public.minutes_office_decisions (office_code);
comment on table public.minutes_office_decisions is 'PII+MINORS: the office decisions recorded in minutes.';

-- The ballot on candidates (agenda item 5): in its own table, read only with minutes.ballot.read.
create table public.minutes_ballot (
  id             uuid primary key default extensions.gen_random_uuid(),
  minutes_id     uuid not null references public.chapter_minutes (id) on delete cascade,
  candidate_name text not null check (char_length(candidate_name) between 1 and 120),
  reading        text not null check (reading in ('first', 'second', 'vote')),
  result         text check (result is null or result in ('elected', 'deferred', 'rejected')),
  check ((reading = 'vote') = (result is not null))
);
create index minutes_ballot_minutes_idx on public.minutes_ballot (minutes_id);
comment on table public.minutes_ballot is 'PII+MINORS: candidate names and ballot results. Only minutes.ballot.read holders read them.';

-- ---------------------------------------------------------------------------------------------
-- Office terms (one year, holding over until a successor, 317.8). State is derived, never stored.
-- `change_id` is the audit entity of the write that last touched the row (its own id when recorded, the
-- successor's id when succeeded, the sweep or flag run otherwise): the commit-time guard keys on it.
-- ---------------------------------------------------------------------------------------------
create table public.office_terms (
  id            uuid primary key default extensions.gen_random_uuid(),
  chapter_id    uuid references public.chapters (id) on delete restrict,
  office_code   text not null references app.offices (code),
  person_id     uuid references public.person_records (id) on delete restrict,
  user_id       uuid references public.members (user_id) on delete restrict,
  starts_on     date not null,
  ends_on       date not null,
  closed_on     date,
  close_reason  text check (close_reason is null or close_reason in
                  ('succeeded', 'resigned', 'vacated_absence', 'aged_out', 'removed', 'ineligible', 'correction', 'other')),
  basis         text not null check (basis in ('minutes', 'gap_answer', 'admin')),
  minutes_id    uuid references public.chapter_minutes (id) on delete restrict,
  gap_answer_id uuid,
  recorded_by   uuid not null,
  reason        text check (reason is null or char_length(reason) <= 500),
  closed_by     uuid,
  close_note    text check (close_note is null or char_length(close_note) <= 500),
  change_id     uuid not null,
  created_at    timestamptz not null default internal.now(),
  check (person_id is not null or user_id is not null),
  check (ends_on = (starts_on + interval '1 year' - interval '1 day')::date),
  check ((closed_on is null) = (close_reason is null)),
  check (closed_on is null or closed_on >= starts_on - 1),
  check (basis <> 'minutes' or minutes_id is not null),
  check (basis <> 'gap_answer' or gap_answer_id is not null),
  check (basis <> 'admin' or char_length(btrim(coalesce(reason, ''))) >= 5),
  check ((office_code = 'nat_mc') = (chapter_id is null))
);
-- One open term per chapter and office (the national office: one open term overall).
create unique index office_terms_open_chapter_key on public.office_terms (chapter_id, office_code)
  where closed_on is null and chapter_id is not null;
create unique index office_terms_open_national_key on public.office_terms (office_code)
  where closed_on is null and chapter_id is null;
-- One open MC term per person across chapters (317.2(b)), by record and by account.
create unique index office_terms_open_mc_person_key on public.office_terms (person_id)
  where closed_on is null and office_code = 'mc' and person_id is not null;
create unique index office_terms_open_mc_user_key on public.office_terms (user_id)
  where closed_on is null and office_code = 'mc' and user_id is not null;
create index office_terms_person_idx on public.office_terms (person_id);
create index office_terms_user_idx on public.office_terms (user_id);
create index office_terms_minutes_idx on public.office_terms (minutes_id);
create index office_terms_chapter_idx on public.office_terms (chapter_id, office_code, starts_on desc);
create index office_terms_office_idx on public.office_terms (office_code);
comment on table public.office_terms is 'PII+MINORS: who holds which office and when. Written and read only through the governance RPCs.';

-- ---------------------------------------------------------------------------------------------
-- Role projection: an open office term with a role projects a role_assignments row (source office).
-- The applied foundation file is not edited; the check is widened here.
-- ---------------------------------------------------------------------------------------------
alter table public.role_assignments drop constraint role_assignments_source_check;
alter table public.role_assignments
  add constraint role_assignments_source_check check (source in ('mapping', 'manual', 'office'));
alter table public.role_assignments
  add column office_term_id uuid references public.office_terms (id) on delete restrict;
alter table public.role_assignments
  add constraint role_assignments_office_term_check check ((source = 'office') = (office_term_id is not null));
create unique index role_assignments_open_office_key on public.role_assignments (user_id, role, chapter_ids)
  where source = 'office' and ended_at is null;
create index role_assignments_office_term_idx on public.role_assignments (office_term_id);

-- ---------------------------------------------------------------------------------------------
-- "About your chapter" (M2e.5): answers about office holders and active people, and each person's
-- progress through the step (owner answer 5: its own state; M2d's claim step is not touched).
-- ---------------------------------------------------------------------------------------------
create table public.chapter_setup_answers (
  id          uuid primary key default extensions.gen_random_uuid(),
  chapter_id  uuid not null references public.chapters (id) on delete restrict,
  answered_by uuid not null references public.members (user_id) on delete restrict,
  kind        text not null check (kind in ('office_holder', 'person_active')),
  office_code text references app.offices (code),
  person_id   uuid references public.person_records (id) on delete restrict,
  user_id     uuid references public.members (user_id) on delete restrict,
  answer      text not null check (answer in ('person', 'vacant', 'unknown', 'active', 'inactive')),
  starts_on   date,
  status      text not null check (status in ('applied', 'pending', 'rejected')),
  reviewed_by uuid references public.members (user_id) on delete restrict,
  reviewed_at timestamptz,
  term_id     uuid references public.office_terms (id) on delete restrict,
  created_at  timestamptz not null default internal.now(),
  check ((kind = 'office_holder') = (office_code is not null)),
  check (kind <> 'office_holder' or answer in ('person', 'vacant', 'unknown')),
  check (kind <> 'person_active' or (answer in ('active', 'inactive', 'unknown') and (person_id is not null or user_id is not null))),
  check (answer <> 'person' or (person_id is not null or user_id is not null))
);
create index chapter_setup_answers_chapter_idx on public.chapter_setup_answers (chapter_id, status);
create index chapter_setup_answers_answered_by_idx on public.chapter_setup_answers (answered_by);
create index chapter_setup_answers_person_idx on public.chapter_setup_answers (person_id);
create index chapter_setup_answers_user_idx on public.chapter_setup_answers (user_id);
create index chapter_setup_answers_reviewed_by_idx on public.chapter_setup_answers (reviewed_by);
create index chapter_setup_answers_term_idx on public.chapter_setup_answers (term_id);
create index chapter_setup_answers_office_idx on public.chapter_setup_answers (office_code);
comment on table public.chapter_setup_answers is 'PII+MINORS: answers to the "About your chapter" questions. Read and written only through the governance RPCs.';

alter table public.office_terms
  add constraint office_terms_gap_answer_fkey foreign key (gap_answer_id)
  references public.chapter_setup_answers (id) on delete restrict;
create index office_terms_gap_answer_idx on public.office_terms (gap_answer_id);

create table public.chapter_setup_progress (
  user_id      uuid not null references public.members (user_id) on delete cascade,
  chapter_id   uuid not null references public.chapters (id) on delete cascade,
  deferrals    int not null default 0 check (deferrals between 0 and 3),
  completed_at timestamptz,
  updated_at   timestamptz not null default internal.now(),
  primary key (user_id, chapter_id)
);
create index chapter_setup_progress_chapter_idx on public.chapter_setup_progress (chapter_id);
comment on table public.chapter_setup_progress is 'Interface state: how far a person got with "About your chapter". Own rows only, not audited.';

-- ---------------------------------------------------------------------------------------------
-- Commit-time guards (role_assignments and attendance keep their foundation and events guards).
-- ---------------------------------------------------------------------------------------------
select internal.register_require_audit('public.office_terms'::regclass, 'office_term', 'change_id',
  array['office.recorded', 'office.ended', 'office.corrected']);
select internal.register_require_audit('public.chapter_minutes'::regclass, 'minutes', 'id',
  array['minutes.drafted', 'minutes.updated', 'minutes.submitted', 'minutes.returned', 'minutes.approved', 'minutes.reopened']);
select internal.register_require_audit('public.minutes_stations'::regclass, 'minutes', 'minutes_id',
  array['minutes.drafted', 'minutes.updated']);
select internal.register_require_audit('public.minutes_attendance'::regclass, 'minutes', 'minutes_id',
  array['minutes.drafted', 'minutes.updated']);
select internal.register_require_audit('public.minutes_office_decisions'::regclass, 'minutes', 'minutes_id',
  array['minutes.drafted', 'minutes.updated']);
select internal.register_require_audit('public.minutes_ballot'::regclass, 'minutes', 'minutes_id',
  array['minutes.drafted', 'minutes.updated']);
select internal.register_require_audit('public.chapter_setup_answers'::regclass, 'chapter_setup', 'id',
  array['chapter_setup.answered', 'chapter_setup.applied', 'chapter_setup.rejected']);
