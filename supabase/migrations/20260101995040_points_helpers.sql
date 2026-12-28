-- M2k.1 points: internal helpers. The switch, who the caller is at a chapter (the four by office capacity, the
-- Chairman, readers, the sysadmin), who a brother is (subject key: registry record, else account), who is scored (an
-- active member on the activity date), the MC term that is the period, the 12-week cycles, month booking and the one
-- ledger writer. The TypeScript twins live in apps/member/src/domain/rules/points.ts and the mock's points service.

-- ---------------------------------------------------------------------------------------------
-- The switch (owner answer Q1): off unless app.settings says "true".
-- ---------------------------------------------------------------------------------------------
create function internal.points_enabled() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(internal.setting_get('points_enabled'), '') = 'true'
$$;

-- The caller of a points function: signed in (PT401), active (PT403 account_inactive), the feature on (PT403 disabled).
create function internal.points_caller() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid;
begin
  v_uid := internal.admin_caller();
  if not internal.points_enabled() then
    perform internal.raise_forbidden('pointsDb.errors.disabled', 'points_disabled');
  end if;
  return v_uid;
end $$;

-- The points calendar day (Sofia), from the test-aware clock.
create function internal.points_today() returns date
language sql stable security definer set search_path = '' as $$
  select internal.sofia_date()
$$;

-- ---------------------------------------------------------------------------------------------
-- Who the caller is at a chapter.
-- ---------------------------------------------------------------------------------------------
-- The four capacities that run the points (mc, sc, jc, scribe), from the role or an open, started office term.
create function internal.points_capacities(p_actor uuid, p_chapter uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array(select c from unnest(internal.office_capacities(p_actor, p_chapter)) c
                         where c in ('mc', 'sc', 'jc', 'scribe') order by array_position(array['mc', 'sc', 'jc', 'scribe'], c)),
                  '{}'::text[])
$$;

create function internal.points_is_chairman(p_actor uuid, p_chapter uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select 'chairman' = any (internal.office_capacities(p_actor, p_chapter))
$$;

-- The system administrator (points.admin at system scope).
create function internal.points_is_admin(p_actor uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_actor is not null and internal.holds_at_scope(p_actor, 'points.admin', 'system', null)
$$;

-- The four, the Chairman and the sysadmin: the officers' reads (console, inactive list, plan, lead/lag).
create function internal.points_officer_reader(p_actor uuid, p_chapter uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select internal.points_is_admin(p_actor)
      or cardinality(internal.points_capacities(p_actor, p_chapter)) > 0
      or internal.points_is_chairman(p_actor, p_chapter)
$$;

-- A reader of the chapter's brothers: points.read granted at chapter scope covering the chapter (every member of the
-- chapter, the Chairman), or an officer reader. The national grant gives aggregates only, never names.
create function internal.points_chapter_reader(p_actor uuid, p_chapter uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_actor is not null and p_chapter is not null and (
       internal.points_officer_reader(p_actor, p_chapter)
    or exists (select 1 from internal.effective_grants_for(p_actor, internal.now()) g
                where g.permission = 'points.read' and g.scope_level in ('chapter', 'multi_chapter')
                  and p_chapter = any (coalesce(g.chapter_ids, '{}'::uuid[]))))
$$;

-- A national reader (aggregates only): points.read at national or system scope.
create function internal.points_national_reader(p_actor uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_actor is not null and exists (
    select 1 from internal.effective_grants_for(p_actor, internal.now()) g
     where g.permission = 'points.read' and g.scope_level in ('national', 'system'))
$$;

-- The accounts that sit in a seat (mc, sc, jc, scribe) at the chapter, by role or by an open, started term.
create function internal.points_seat_holders(p_chapter uuid, p_seat text) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct u), '{}'::uuid[]) from (
    select internal.office_person_user(t.person_id, t.user_id) as u from public.office_terms t
     where t.chapter_id = p_chapter and t.office_code = p_seat and t.closed_on is null
       and t.starts_on <= internal.points_today()
    union
    select ra.user_id from public.role_assignments ra
     where ra.role = case p_seat when 'mc' then 'ch_mc' when 'sc' then 'ch_sc' when 'jc' then 'ch_jc' when 'scribe' then 'ch_sec' end
       and ra.ended_at is null and ra.scope_level in ('chapter', 'multi_chapter') and p_chapter = any (ra.chapter_ids)) x
   where u is not null and exists (select 1 from public.members m where m.user_id = u and m.status = 'active')
$$;

-- The Chapter Chairman accounts of the chapter (active).
create function internal.points_chairmen(p_chapter uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct ra.user_id), '{}'::uuid[]) from public.role_assignments ra
    join public.members m on m.user_id = ra.user_id and m.status = 'active'
   where ra.role = 'ch_chairman' and ra.ended_at is null and p_chapter = any (ra.chapter_ids)
$$;

-- ---------------------------------------------------------------------------------------------
-- Who a brother is: the subject key is his registry record, or his account when he has none.
-- ---------------------------------------------------------------------------------------------
create function internal.points_subject_of_user(p_uid uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.id from public.person_records p where p.claimed_user_id = p_uid order by p.claimed_at nulls last limit 1), p_uid)
$$;

-- The registry record of a subject (null for an account without one).
create function internal.points_person_of(p_subject uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select p.id from public.person_records p where p.id = p_subject
$$;

-- The account of a subject (null for a record nobody claimed).
create function internal.points_user_of(p_subject uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select p.claimed_user_id from public.person_records p
      where p.id = p_subject and exists (select 1 from public.members m where m.user_id = p.claimed_user_id)),
    (select m.user_id from public.members m where m.user_id = p_subject
        and not exists (select 1 from public.person_records p where p.id = p_subject)))
$$;

-- The subject's chapter: the record's, else the account's.
create function internal.points_subject_chapter(p_subject uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.chapter_id from public.person_records p where p.id = p_subject),
                  (select m.chapter_id from public.members m where m.user_id = p_subject))
$$;

-- The display name: the account's when there is one, else the record's.
create function internal.points_subject_display(p_subject uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select internal.loc(m.display_name_en, m.display_name_bg) from public.members m
      where m.user_id = internal.points_user_of(p_subject)),
    (select internal.person_display(p) from public.person_records p where p.id = p_subject),
    internal.loc('', ''))
$$;

-- Is the subject scored on the date at the chapter (owner answer Q2): an active member then (not yet a senior by
-- age), of this chapter, whose account (if any) is not locked.
create function internal.points_scorable(p_subject uuid, p_chapter uuid, p_on date) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select p.chapter_id = p_chapter
        and p.member_type = 'active'
        and coalesce(internal.person_age(p, p_on), 0) < app.limit('SENIOR_AGE')
        and coalesce(internal.person_effective_status(p), 'active') = 'active'
       from public.person_records p where p.id = p_subject),
    (select m.chapter_id = p_chapter and m.member_type = 'active' and m.status = 'active'
       from public.members m where m.user_id = p_subject),
    false)
$$;

-- The brothers of a chapter who are scored on the date: records, and accounts without a record.
create function internal.points_brothers(p_chapter uuid, p_on date)
returns table (subject_key uuid, person_id uuid, user_id uuid)
language sql stable security definer set search_path = '' as $$
  select p.id, p.id, internal.points_user_of(p.id) from public.person_records p
   where p.chapter_id = p_chapter and internal.points_scorable(p.id, p_chapter, p_on)
  union all
  select m.user_id, null::uuid, m.user_id from public.members m
   where m.chapter_id = p_chapter and m.member_type = 'active' and m.status = 'active'
     and not exists (select 1 from public.person_records p where p.claimed_user_id = m.user_id)
$$;

-- The capacities a subject holds himself at the chapter (a credit for him needs a stand-in in that seat).
create function internal.points_subject_seats(p_subject uuid, p_chapter uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array(select s from unnest(array['mc', 'sc', 'jc', 'scribe']) s
                         where internal.points_user_of(p_subject) = any (internal.points_seat_holders(p_chapter, s))
                            or exists (select 1 from public.office_terms t
                                        where t.chapter_id = p_chapter and t.office_code = s and t.closed_on is null
                                          and t.starts_on <= internal.points_today() and t.person_id = p_subject)),
                  '{}'::text[])
$$;

-- Is the actor the subject (by account, or by the record he claimed)?
create function internal.points_is_self(p_actor uuid, p_subject uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_actor is not null and (p_actor = p_subject or internal.points_user_of(p_subject) = p_actor)
$$;

-- May the actor read this brother's page: himself, a linked parent, a reader of his chapter.
create function internal.points_may_read_subject(p_actor uuid, p_subject uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select internal.points_is_self(p_actor, p_subject)
      or exists (select 1 from public.parent_child_links l
                  where l.parent_id = p_actor and l.ended_at is null and l.child_id = internal.points_user_of(p_subject))
      or internal.points_chapter_reader(p_actor, internal.points_subject_chapter(p_subject))
$$;

-- ---------------------------------------------------------------------------------------------
-- The period: the MC's office term. A term holds over past its end until it closes (317.8), so it covers the dates
-- from its start to its close; the latest start wins where a corrected history overlaps.
-- ---------------------------------------------------------------------------------------------
create function internal.points_term(p_chapter uuid, p_on date) returns public.office_terms
language sql stable security definer set search_path = '' as $$
  select t.* from public.office_terms t
   where t.chapter_id = p_chapter and t.office_code = 'mc'
     and t.starts_on <= p_on and (t.closed_on is null or p_on <= t.closed_on)
     and (t.closed_on is null or t.closed_on >= t.starts_on)
   order by t.starts_on desc, t.created_at desc
   limit 1
$$;

-- The last day a term covers today: its close, else (still open) today or its end, whichever is later.
create function internal.points_term_last_day(t public.office_terms) returns date
language sql stable security definer set search_path = '' as $$
  select coalesce(t.closed_on, greatest(t.ends_on, internal.points_today()))
$$;

-- The 12-week cycles (M2k.5): the term is four cycles of 12 execution weeks and one review week, counted from the
-- term start; any days after week 52 belong to cycle 4's review. Golden table: supabase/fixtures/points-rules.golden.json.
create function internal.points_cycle(p_start date, p_on date) returns smallint
language sql immutable set search_path = '' as $$
  select case when p_on < p_start then 1
              else least(4, ((p_on - p_start) / 7) / 13 + 1) end::smallint
$$;

-- The week within the cycle, 1 to 13 (13 is the review week).
create function internal.points_cycle_week(p_start date, p_on date) returns smallint
language sql immutable set search_path = '' as $$
  select case when p_on < p_start then 1
              when (p_on - p_start) / 7 >= 52 then 13
              else ((p_on - p_start) / 7) % 13 + 1 end::smallint
$$;

-- ---------------------------------------------------------------------------------------------
-- Months: a closed month's totals never change except through an after-close change.
-- ---------------------------------------------------------------------------------------------
create function internal.points_month_of(p_on date) returns date
language sql immutable set search_path = '' as $$
  select pg_catalog.date_trunc('month', p_on)::date
$$;

create function internal.points_month_closed(p_chapter uuid, p_month date) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.points_month_closes c where c.chapter_id = p_chapter and c.month = p_month)
$$;

-- An automatic row keeps its real date but is booked in the current open month when its own month is closed.
create function internal.points_book_month(p_chapter uuid, p_on date) returns date
language sql stable security definer set search_path = '' as $$
  select case when internal.points_month_closed(p_chapter, internal.points_month_of(p_on))
              then internal.points_month_of(internal.points_today())
              else internal.points_month_of(p_on) end
$$;

-- ---------------------------------------------------------------------------------------------
-- The ledger writer. Every row goes through here: the term covering the date, the cycle, the booked month, the
-- multiplier (official ×2, except exceptional and discretion, which are ×1) and the "you received points"
-- notification (no reason, no giver, no amount; one per automatic source).
-- ---------------------------------------------------------------------------------------------
create function internal.points_write(
  p_subject uuid, p_chapter uuid, p_term uuid, p_category text, p_on date, p_kind text, p_reverses uuid,
  p_source text, p_source_ref uuid, p_reason text, p_actor uuid, p_capacity text, p_points int default null,
  p_booked date default null) returns public.points_entries
language plpgsql security definer set search_path = '' as $$
declare
  c app.points_categories%rowtype;
  t public.office_terms%rowtype;
  o public.points_entries%rowtype;
  e public.points_entries%rowtype;
  v_base int;
  v_mult smallint;
  v_user uuid;
begin
  select * into t from public.office_terms x where x.id = p_term;
  if p_kind = 'reversal' then
    select * into o from public.points_entries x where x.id = p_reverses;
    v_base := o.base_points;
    v_mult := o.multiplier;
  else
    select * into c from app.points_categories x where x.code = p_category;
    v_base := coalesce(p_points, c.base_points);
    v_mult := case when p_source in ('discretion', 'exceptional') or p_points is not null then 1
                   when c.official then 2 else 1 end;
  end if;
  insert into public.points_entries (chapter_id, term_id, person_id, user_id, category_code, activity_date, booked_month,
                                     cycle, base_points, multiplier, points, kind, reverses_id, source, source_ref, reason,
                                     giver_capacity, created_by)
  values (p_chapter, p_term, internal.points_person_of(p_subject), internal.points_user_of(p_subject), p_category, p_on,
          coalesce(p_booked, case when p_kind = 'reversal' then o.booked_month end, internal.points_book_month(p_chapter, p_on)),
          internal.points_cycle(t.starts_on, p_on), v_base, v_mult, v_base * v_mult, p_kind, p_reverses, p_source,
          p_source_ref, p_reason, p_capacity, p_actor)
  returning * into e;
  if p_kind = 'award' then
    v_user := internal.points_user_of(p_subject);
    if v_user is not null then
      perform internal.notify_users(array[v_user], 'chapter', 'pointsDb.notifications.awarded', '{}'::jsonb,
        pg_catalog.jsonb_build_object('to', '/points', 'entityType', 'points_entry', 'entityId', e.id), p_actor,
        'points.awarded:' || coalesce(p_source_ref, e.id)::text);
    end if;
  end if;
  return e;
end $$;

-- An entry as the pages show it. The giver is his office, never his name; the reason is open (owner answer Q10).
create function internal.points_entry_json(e public.points_entries) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'id', e.id, 'kind', e.kind, 'categoryCode', e.category_code, 'activityDate', e.activity_date,
    'bookedMonth', e.booked_month, 'cycle', e.cycle, 'basePoints', e.base_points, 'multiplier', e.multiplier,
    'points', e.points, 'source', e.source, 'giverCapacity', e.giver_capacity, 'reason', e.reason,
    'reversesId', e.reverses_id,
    'reversed', exists (select 1 from public.points_entries r where r.reverses_id = e.id),
    'createdAt', internal.iso(e.created_at))
$$;

-- A term as the pages show it.
create function internal.points_term_json(t public.office_terms) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when t.id is null then null else pg_catalog.jsonb_build_object(
    'id', t.id, 'chapterId', t.chapter_id,
    'mcName', internal.points_subject_display(coalesce(t.person_id, t.user_id)),
    'startsOn', t.starts_on, 'endsOn', t.ends_on, 'closedOn', t.closed_on,
    'current', t.starts_on <= internal.points_today()
               and (t.closed_on is null or internal.points_today() <= t.closed_on)) end
$$;

-- The term header: the term plus today's cycle and week while the term covers today.
create function internal.points_term_header(t public.office_terms) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when t.id is null then null else internal.points_term_json(t) || pg_catalog.jsonb_build_object(
    'cycle', case when (internal.points_term_json(t) ->> 'current')::boolean
                  then internal.points_cycle(t.starts_on, internal.points_today()) end,
    'week', case when (internal.points_term_json(t) ->> 'current')::boolean
                 then internal.points_cycle_week(t.starts_on, internal.points_today()) end) end
$$;

-- The reason of a manual action: 5 to 300 characters (PT422 on the field reason).
create function internal.points_reason(p_reason text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  v text := pg_catalog.btrim(coalesce(p_reason, ''));
begin
  if char_length(v) < 5 then
    perform internal.raise_validation('validation.tooShort', pg_catalog.jsonb_build_object('reason', pg_catalog.jsonb_build_object('count', 5)));
  end if;
  if char_length(v) > 300 then
    perform internal.raise_validation('validation.tooLong', pg_catalog.jsonb_build_object('reason', pg_catalog.jsonb_build_object('count', 300)));
  end if;
  return v;
end $$;

-- Live awards of a subject for a key: awards with no reversal.
create function internal.points_live_awards(p_subject uuid, p_category text, p_source text, p_source_ref uuid)
returns setof public.points_entries
language sql stable security definer set search_path = '' as $$
  select e.* from public.points_entries e
   where e.subject_key = p_subject and e.category_code = p_category and e.source = p_source
     and e.source_ref is not distinct from p_source_ref and e.kind = 'award'
     and not exists (select 1 from public.points_entries r where r.reverses_id = e.id)
$$;
