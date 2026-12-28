-- M2k.1 brothers' points (band 99, sub-range 995): the catalogue, the append-only ledger, the held sources, the
-- exceptional-credit proposals and their votes, the monthly closes, the MC's weekly plans and the "contacted" marks
-- of the inactive list. Owner rules of 2026-12-28 (docs/milestones/M2k.md, DECISIONS "brothers' points system").
--
-- Every table is written only by the security-definer functions of this sub-range and read only through them: no
-- table grant, RLS forced (995030). A brother is keyed by his subject key: his registry record when he has one, his
-- account otherwise (as the dues ledger, 20260101950010). Nothing here names posts, comments, read confirmations,
-- messages, dues, payments or donations: those are never scored.

-- ---------------------------------------------------------------------------------------------
-- The feature switch. Off by default: nothing is collected or shown until a system administrator turns it on,
-- after the privacy notice describes the open scoring of minors (owner answer Q1).
-- ---------------------------------------------------------------------------------------------
insert into app.setting_keys (key, description) values
  ('points_enabled', 'Brothers'' points (M2k): "true" turns the feature on; off until the privacy notice covers it.')
on conflict do nothing;

-- ---------------------------------------------------------------------------------------------
-- The catalogue (versioned). A change applies to entries written after it (the stored row carries its own points).
-- ---------------------------------------------------------------------------------------------
create table app.points_categories (
  code           text primary key
                 check (code ~ '^[a-z][a-z_]{1,30}$'
                        and code not in ('post', 'comment', 'ack', 'dues', 'donation', 'payment', 'message', 'time_resources')),
  name_bg        text not null check (char_length(name_bg) between 1 and 200),
  name_en        text not null check (char_length(name_en) between 1 and 200),
  base_points    int not null check (base_points between 1 and 100),
  official       boolean not null,
  source         text not null check (source in ('auto', 'recorded')),
  event_activity text check (event_activity is null or event_activity in
                   ('ritual', 'rehearsal', 'sports', 'mason_meeting', 'informal_event', 'brotherly_dinner', 'training')),
  sort_order     int not null unique,
  active         boolean not null default true,
  version        int not null default 1 check (version >= 1)
);
comment on table app.points_categories is 'Reference: the activities of the board document "СИСТЕМА ЗА ТОЧКУВАНЕ НА БРАТЯ" without donations (owner 2026-12-28).';

create table app.points_catalogue_versions (
  version        int primary key check (version >= 1),
  effective_from date not null,
  changed_by     uuid references public.members (user_id) on delete set null,
  reason         text not null check (char_length(reason) between 5 and 300),
  changed_at     timestamptz not null default internal.now()
);
create index points_catalogue_versions_changed_by_idx on app.points_catalogue_versions (changed_by);

-- ---------------------------------------------------------------------------------------------
-- The ledger: append-only. Totals are sum(award) - sum(reversal); every reversal cancels exactly one earlier award,
-- once, so a total never goes below zero.
-- ---------------------------------------------------------------------------------------------
create table public.points_entries (
  id            uuid primary key default extensions.gen_random_uuid(),
  chapter_id    uuid not null references public.chapters (id) on delete restrict,
  term_id       uuid not null references public.office_terms (id) on delete restrict,
  person_id     uuid references public.person_records (id) on delete restrict,
  user_id       uuid references public.members (user_id) on delete restrict,
  subject_key   uuid generated always as (coalesce(person_id, user_id)) stored,
  category_code text not null references app.points_categories (code),
  activity_date date not null,
  booked_month  date not null check (extract(day from booked_month) = 1),
  cycle         smallint not null check (cycle between 1 and 4),
  base_points   int not null check (base_points between 1 and 100),
  multiplier    smallint not null check (multiplier in (1, 2)),
  points        int not null check (points > 0 and points = base_points * multiplier),
  kind          text not null check (kind in ('award', 'reversal')),
  reverses_id   uuid unique references public.points_entries (id) on delete restrict,
  source        text not null check (source in ('minutes', 'attendance', 'recorded', 'discretion', 'exceptional', 'after_close', 'system')),
  source_ref    uuid,
  reason        text check (reason is null or char_length(reason) between 5 and 300),
  giver_capacity text check (giver_capacity is null or giver_capacity in ('mc', 'sc', 'jc', 'scribe', 'chairman', 'sysadmin')),
  created_by    uuid references public.members (user_id) on delete restrict,
  created_at    timestamptz not null default internal.now(),
  check (person_id is not null or user_id is not null),
  check ((kind = 'award') = (reverses_id is null)),
  -- a reversal says why, unless the automatic sync wrote it (minutes reopened, a sheet changed)
  check (kind = 'award' or reason is not null or source in ('minutes', 'attendance')),
  check (source not in ('recorded', 'discretion', 'exceptional', 'after_close') or reason is not null),
  check ((source in ('minutes', 'attendance', 'system')) = (created_by is null))
);
create index points_entries_chapter_term_idx on public.points_entries (chapter_id, term_id);
create index points_entries_subject_idx on public.points_entries (subject_key, term_id);
create index points_entries_term_idx on public.points_entries (term_id);
create index points_entries_person_idx on public.points_entries (person_id);
create index points_entries_user_idx on public.points_entries (user_id);
create index points_entries_category_idx on public.points_entries (category_code);
create index points_entries_source_idx on public.points_entries (source, source_ref);
create index points_entries_created_by_idx on public.points_entries (created_by);
create index points_entries_month_idx on public.points_entries (chapter_id, booked_month);
comment on table public.points_entries is 'PII+MINORS: the brothers'' points ledger. Append-only; written and read only through the points functions.';

-- Automatic sources that waited for an MC term (no term covered their date). Booked when a term covers them.
create table public.points_pending_sources (
  source     text not null check (source in ('minutes', 'attendance')),
  source_ref uuid not null,
  chapter_id uuid references public.chapters (id) on delete cascade,
  queued_at  timestamptz not null default internal.now(),
  primary key (source, source_ref)
);
create index points_pending_sources_chapter_idx on public.points_pending_sources (chapter_id);
comment on table public.points_pending_sources is 'Automatic points sources waiting for an MC term (ids only).';

-- ---------------------------------------------------------------------------------------------
-- Proposals: exceptional credits (all four seats approve) and changes to a closed month.
-- ---------------------------------------------------------------------------------------------
create table public.points_proposals (
  id                uuid primary key default extensions.gen_random_uuid(),
  chapter_id        uuid not null references public.chapters (id) on delete restrict,
  term_id           uuid not null references public.office_terms (id) on delete restrict,
  person_id         uuid references public.person_records (id) on delete restrict,
  user_id           uuid references public.members (user_id) on delete restrict,
  subject_key       uuid generated always as (coalesce(person_id, user_id)) stored,
  kind              text not null check (kind in ('exceptional', 'after_close_award', 'after_close_reversal')),
  category_code     text not null references app.points_categories (code),
  points            int not null check (points between 1 and 100),
  reason            text not null check (char_length(reason) between 5 and 300),
  activity_date     date not null,
  reverses_id       uuid references public.points_entries (id) on delete restrict,
  proposed_by       uuid not null references public.members (user_id) on delete restrict,
  proposer_capacity text not null check (proposer_capacity in ('mc', 'sc', 'jc', 'scribe')),
  state             text not null default 'open' check (state in ('open', 'approved', 'rejected', 'withdrawn', 'expired')),
  after_close       boolean not null,
  entry_id          uuid references public.points_entries (id) on delete restrict,
  created_at        timestamptz not null default internal.now(),
  decided_at        timestamptz,
  check (person_id is not null or user_id is not null),
  check ((state = 'open') = (decided_at is null)),
  check (kind <> 'exceptional' or (points between 1 and 50 and category_code = 'exceptional' and not after_close)),
  check ((kind = 'after_close_reversal') = (reverses_id is not null)),
  check (kind = 'exceptional' or after_close),
  check ((state = 'approved') = (entry_id is not null))
);
create index points_proposals_chapter_idx on public.points_proposals (chapter_id, state);
create index points_proposals_term_idx on public.points_proposals (term_id);
create index points_proposals_person_idx on public.points_proposals (person_id);
create index points_proposals_user_idx on public.points_proposals (user_id);
create index points_proposals_category_idx on public.points_proposals (category_code);
create index points_proposals_reverses_idx on public.points_proposals (reverses_id);
create index points_proposals_proposed_by_idx on public.points_proposals (proposed_by);
create index points_proposals_entry_idx on public.points_proposals (entry_id);
comment on table public.points_proposals is 'PII+MINORS: proposals of exceptional credits and after-close changes.';

-- One vote per seat; one vote per person (a person holding two seats votes once, the Chairman fills the other).
create table public.points_proposal_votes (
  proposal_id uuid not null references public.points_proposals (id) on delete cascade,
  seat        text not null check (seat in ('mc', 'sc', 'jc', 'scribe')),
  capacity    text not null check (capacity in ('mc', 'sc', 'jc', 'scribe', 'chairman', 'sysadmin')),
  user_id     uuid not null references public.members (user_id) on delete restrict,
  vote        text not null check (vote in ('approve', 'reject')),
  reason      text check (reason is null or char_length(reason) between 5 and 300),
  voted_at    timestamptz not null default internal.now(),
  primary key (proposal_id, seat),
  unique (proposal_id, user_id),
  check (capacity in ('chairman', 'sysadmin') or capacity = seat),
  check (capacity <> 'sysadmin' or reason is not null)
);
create index points_proposal_votes_user_idx on public.points_proposal_votes (user_id);
comment on table public.points_proposal_votes is 'The votes on points proposals, one per seat and one per person.';

-- ---------------------------------------------------------------------------------------------
-- Monthly closes (the MC closes; in order; an ended month only).
-- ---------------------------------------------------------------------------------------------
create table public.points_month_closes (
  chapter_id uuid not null references public.chapters (id) on delete restrict,
  term_id    uuid not null references public.office_terms (id) on delete restrict,
  month      date not null check (extract(day from month) = 1),
  closed_by  uuid references public.members (user_id) on delete restrict,
  closed_at  timestamptz not null default internal.now(),
  primary key (chapter_id, month)
);
create index points_month_closes_term_idx on public.points_month_closes (term_id);
create index points_month_closes_closed_by_idx on public.points_month_closes (closed_by);
comment on table public.points_month_closes is 'The closed points months of a chapter; null closed_by: closed automatically after the term ended.';

-- ---------------------------------------------------------------------------------------------
-- The MC's weekly plan (the lightweight 12-week-year tactics list).
-- ---------------------------------------------------------------------------------------------
create table public.points_week_plans (
  chapter_id uuid not null references public.chapters (id) on delete restrict,
  term_id    uuid not null references public.office_terms (id) on delete restrict,
  week_start date not null check (extract(isodow from week_start) = 1),
  tactics    jsonb not null default '[]' check (pg_catalog.jsonb_typeof(tactics) = 'array' and pg_catalog.jsonb_array_length(tactics) <= 15),
  updated_by uuid not null references public.members (user_id) on delete restrict,
  updated_at timestamptz not null default internal.now(),
  primary key (chapter_id, week_start)
);
create index points_week_plans_term_idx on public.points_week_plans (term_id);
create index points_week_plans_updated_by_idx on public.points_week_plans (updated_by);
comment on table public.points_week_plans is 'The MC''s weekly tactics (text up to 140 characters each); brothers see only the weekly percentage.';

-- "Contacted on <date>" marks of the inactive list: no free text.
create table public.points_inactive_contacts (
  id           uuid primary key default extensions.gen_random_uuid(),
  chapter_id   uuid not null references public.chapters (id) on delete restrict,
  subject_key  uuid not null,
  contacted_on date not null,
  contacted_by uuid not null references public.members (user_id) on delete restrict,
  created_at   timestamptz not null default internal.now()
);
create index points_inactive_contacts_subject_idx on public.points_inactive_contacts (chapter_id, subject_key, contacted_on desc);
create index points_inactive_contacts_by_idx on public.points_inactive_contacts (contacted_by);
comment on table public.points_inactive_contacts is 'PII+MINORS: who of the officers marked an inactive brother as contacted, and when.';

-- ---------------------------------------------------------------------------------------------
-- The ledger is append-only: no update, no delete, even for the owner outside the retention purge.
-- ---------------------------------------------------------------------------------------------
create function internal.points_entries_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and coalesce(pg_catalog.current_setting('dm.points_purge', true), '') = 'on' then
    return old;
  end if;
  raise exception using errcode = 'PT409', message = 'pointsDb.errors.appendOnly';
end $$;

create trigger points_entries_no_update before update on public.points_entries
  for each row execute function internal.points_entries_immutable();
create trigger points_entries_no_delete before delete on public.points_entries
  for each row execute function internal.points_entries_immutable();
create trigger points_entries_no_truncate before truncate on public.points_entries
  for each statement execute function internal.points_entries_immutable();

-- A reversal cancels exactly one earlier award of the same brother, category and points.
create function internal.points_entries_reversal_check() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  o public.points_entries%rowtype;
begin
  if new.kind = 'reversal' then
    select * into o from public.points_entries x where x.id = new.reverses_id;
    if not found or o.kind <> 'award' or o.subject_key is distinct from coalesce(new.person_id, new.user_id)
       or o.category_code <> new.category_code or o.points <> new.points or o.term_id <> new.term_id then
      raise exception using errcode = 'PT409', message = 'pointsDb.errors.invalidReversal';
    end if;
  end if;
  return new;
end $$;

create trigger points_entries_reversal before insert on public.points_entries
  for each row execute function internal.points_entries_reversal_check();
