-- M2k.1 points: the reads. Scoring is open (owner 2026-12-28): every reader of the chapter sees every brother's totals
-- and entries, reasons included. Never a rank, a bottom list or an ascending order by points: tables come ordered by
-- name. The national readers get per-chapter aggregates only. Locked accounts read nothing (PT403 account_inactive);
-- with the feature off, every read but points_status refuses (PT403 pointsDb.errors.disabled).

create function public.points_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform internal.admin_caller();
  return pg_catalog.jsonb_build_object('enabled', internal.points_enabled());
end $$;

create function public.points_catalogue() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform internal.points_caller();
  return coalesce((select pg_catalog.jsonb_agg(internal.points_category_json(c) order by c.sort_order)
                     from app.points_categories c), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Totals over a set of entries: net = awards - reversals. "Official" is what counted ×2.
-- ---------------------------------------------------------------------------------------------
create function internal.points_net(p_kind text, p_points int) returns int
language sql immutable set search_path = '' as $$
  select case when p_kind = 'reversal' then -p_points else p_points end
$$;

-- The term to read: the given MC term of the chapter (PT404 otherwise), else the term covering today, else the latest.
create function internal.points_read_term(p_chapter uuid, p_term uuid) returns public.office_terms
language plpgsql stable security definer set search_path = '' as $$
declare
  t public.office_terms%rowtype;
begin
  if p_term is not null then
    select * into t from public.office_terms x where x.id = p_term and x.chapter_id = p_chapter and x.office_code = 'mc';
    if not found then
      perform internal.raise_not_found('dbCore.errors.notFound');
    end if;
    return t;
  end if;
  t := internal.points_term(p_chapter, internal.points_today());
  if t.id is null then
    select * into t from public.office_terms x where x.chapter_id = p_chapter and x.office_code = 'mc'
     order by x.starts_on desc limit 1;
  end if;
  return t;
end $$;

-- ---------------------------------------------------------------------------------------------
-- The chapter table: one row per brother (scored today, or with entries in the term), ordered by name.
-- ---------------------------------------------------------------------------------------------
create function public.points_chapter_table(p_chapter uuid, p_term uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.points_caller();
  t public.office_terms%rowtype;
  v_rows jsonb;
begin
  if p_chapter is null or not exists (select 1 from public.chapters c where c.id = p_chapter) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if not internal.points_chapter_reader(v_uid, p_chapter) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  t := internal.points_read_term(p_chapter, p_term);
  with subjects as (
    select b.subject_key from internal.points_brothers(p_chapter, internal.points_today()) b
     where t.id is null or (t.closed_on is null or t.closed_on >= internal.points_today())
    union
    select distinct e.subject_key from public.points_entries e where e.term_id = t.id
  ), sums as (
    select s.subject_key,
           coalesce(sum(internal.points_net(e.kind, e.points)), 0)::int as total,
           coalesce(sum(internal.points_net(e.kind, e.points)) filter (where e.multiplier = 2), 0)::int as official,
           coalesce(sum(internal.points_net(e.kind, e.points)) filter (where e.multiplier = 1), 0)::int as unofficial
      from subjects s left join public.points_entries e on e.subject_key = s.subject_key and e.term_id = t.id
     group by s.subject_key
  ), cats as (
    select e.subject_key, pg_catalog.jsonb_object_agg(e.category_code, e.n) as by_category
      from (select x.subject_key, x.category_code,
                   sum(case when x.kind = 'award' then 1 else -1 end)::int as n
              from public.points_entries x where x.term_id = t.id group by x.subject_key, x.category_code) e
     where e.n > 0
     group by e.subject_key
  )
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'subjectId', s.subject_key, 'displayName', internal.points_subject_display(s.subject_key),
           'total', s.total, 'official', s.official, 'unofficial', s.unofficial,
           'byCategory', coalesce(c.by_category, '{}'::jsonb))
           order by internal.points_subject_display(s.subject_key) ->> 'bg', s.subject_key), '[]'::jsonb)
    into v_rows
    from sums s left join cats c on c.subject_key = s.subject_key;
  return pg_catalog.jsonb_build_object(
    'chapterId', p_chapter, 'term', internal.points_term_header(t),
    'chapterTotal', coalesce((select sum(internal.points_net(e.kind, e.points)) from public.points_entries e where e.term_id = t.id), 0),
    'rows', v_rows);
end $$;

-- ---------------------------------------------------------------------------------------------
-- A brother's page: the brother, a linked parent, a reader of his chapter (members, the four, the Chairman, sysadmin).
-- ---------------------------------------------------------------------------------------------
create function public.points_person(p_subject uuid default null, p_term uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.points_caller();
  -- An account id (a parent's linked child) resolves to the brother's subject key, a record id stays itself.
  v_subject uuid := internal.points_subject_of_user(coalesce(p_subject, v_uid));
  v_chapter uuid := internal.points_subject_chapter(v_subject);
  t public.office_terms%rowtype;
begin
  if v_chapter is null then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if not internal.points_may_read_subject(v_uid, v_subject) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  t := internal.points_read_term(v_chapter, p_term);
  return pg_catalog.jsonb_build_object(
    'subjectId', v_subject, 'displayName', internal.points_subject_display(v_subject), 'chapterId', v_chapter,
    'term', internal.points_term_json(t),
    'total', coalesce((select sum(internal.points_net(e.kind, e.points)) from public.points_entries e
                        where e.subject_key = v_subject and e.term_id = t.id), 0),
    'officialBase', coalesce((select sum(internal.points_net(e.kind, e.base_points)) from public.points_entries e
                               where e.subject_key = v_subject and e.term_id = t.id and e.multiplier = 2), 0),
    'official', coalesce((select sum(internal.points_net(e.kind, e.points)) from public.points_entries e
                           where e.subject_key = v_subject and e.term_id = t.id and e.multiplier = 2), 0),
    'unofficial', coalesce((select sum(internal.points_net(e.kind, e.points)) from public.points_entries e
                             where e.subject_key = v_subject and e.term_id = t.id and e.multiplier = 1), 0),
    'cycles', (select pg_catalog.jsonb_agg(coalesce((select sum(internal.points_net(e.kind, e.points)) from public.points_entries e
                                                      where e.subject_key = v_subject and e.term_id = t.id and e.cycle = c), 0)
                                           order by c) from generate_series(1, 4) c),
    'entries', coalesce((select pg_catalog.jsonb_agg(internal.points_entry_json(e) order by e.activity_date desc, e.created_at desc)
                           from public.points_entries e where e.subject_key = v_subject and e.term_id = t.id), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------------------------------
-- Rates and scores shared by the term cards, the national overview and the lead/lag panel.
-- ---------------------------------------------------------------------------------------------
-- The official attendance rate between two dates: present ÷ eligible members on approved minutes and on the sheets of
-- the chapter's official events (ritual, rehearsal by the event's points activity). Null when nothing was eligible.
create function internal.points_official_rate(p_chapter uuid, p_from date, p_to date) returns numeric
language plpgsql stable security definer set search_path = '' as $$
declare
  v_present int;
  v_eligible int;
begin
  select count(*) filter (where x.status = 'present'), count(*) into v_present, v_eligible from (
    select a.status from public.chapter_minutes m
      join public.minutes_attendance a on a.minutes_id = m.id and a.grp = 'member'
     where m.chapter_id = p_chapter and m.status = 'approved' and m.meeting_date between p_from and p_to
    union all
    select at.status from public.events e
      join public.attendance at on at.event_id = e.id
     where e.chapter_id = p_chapter and e.status = 'published'
       and internal.sofia_date(e.starts_at) between p_from and p_to
       and internal.points_event_effective(e) in ('ritual', 'rehearsal')
       and not exists (select 1 from public.chapter_minutes m where m.event_id = e.id and m.status = 'approved')) x;
  return case when v_eligible = 0 then null else round(v_present::numeric / v_eligible, 4) end;
end $$;

-- The average weekly execution score of the planned weeks between two dates (null when nothing was planned).
create function internal.points_execution_average(p_chapter uuid, p_from date, p_to date) returns numeric
language sql stable security definer set search_path = '' as $$
  select round(avg(s.score), 4) from (
    select (select count(*) from pg_catalog.jsonb_array_elements(w.tactics) x where (x ->> 'done')::boolean)::numeric
           / pg_catalog.jsonb_array_length(w.tactics) as score
      from public.points_week_plans w
     where w.chapter_id = p_chapter and w.week_start between p_from and p_to and pg_catalog.jsonb_array_length(w.tactics) > 0) s
$$;

-- One MC term's summary card.
create function internal.points_term_summary(t public.office_terms) returns jsonb
language sql stable security definer set search_path = '' as $$
  with s as (
    select e.subject_key, sum(internal.points_net(e.kind, e.points)) as total
      from public.points_entries e where e.term_id = t.id group by e.subject_key
  )
  select internal.points_term_json(t) || pg_catalog.jsonb_build_object(
    'total', coalesce((select sum(total) from s), 0)::int,
    'scoredBrothers', (select count(*) from s where total > 0)::int,
    'averagePerBrother', (select round(sum(total)::numeric / nullif(count(*), 0), 1) from s where total > 0),
    'officialAttendanceRate', internal.points_official_rate(t.chapter_id, t.starts_on, internal.points_term_last_day(t)),
    'cycles', (select pg_catalog.jsonb_agg(coalesce((select sum(internal.points_net(e.kind, e.points)) from public.points_entries e
                                                      where e.term_id = t.id and e.cycle = c), 0) order by c)
                 from generate_series(1, 4) c),
    'executionAverage', internal.points_execution_average(t.chapter_id, t.starts_on, internal.points_term_last_day(t)))
$$;

create function public.points_chapter_terms(p_chapter uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.points_caller();
begin
  if p_chapter is null or not exists (select 1 from public.chapters c where c.id = p_chapter) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if not internal.points_chapter_reader(v_uid, p_chapter) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  return coalesce((select pg_catalog.jsonb_agg(internal.points_term_summary(t) order by t.starts_on desc)
                     from public.office_terms t
                    where t.chapter_id = p_chapter and t.office_code = 'mc'
                      and (t.closed_on is null or t.closed_on >= t.starts_on)), '[]'::jsonb);
end $$;

-- Per chapter, the current term: no brother's name.
create function public.points_national_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.points_caller();
begin
  if not (internal.points_national_reader(v_uid) or internal.points_is_admin(v_uid)) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
             'chapterId', c.id, 'chapterName', internal.loc(c.name_en, c.name_bg), 'termId', s ->> 'id',
             'total', coalesce((s ->> 'total')::int, 0),
             'averagePerBrother', (s ->> 'averagePerBrother')::numeric,
             'officialAttendanceRate', (s ->> 'officialAttendanceRate')::numeric,
             'executionAverage', (s ->> 'executionAverage')::numeric)
           order by c.name_en)
      from public.chapters c
      cross join lateral (select internal.points_term_summary(internal.points_term(c.id, internal.points_today())) as s) x),
    '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------------------------------
-- The officers' console (the four, the Chairman, the sysadmin).
-- ---------------------------------------------------------------------------------------------
create function internal.points_officer_or_403(p_uid uuid, p_chapter uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_chapter is null or not exists (select 1 from public.chapters c where c.id = p_chapter) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if not internal.points_officer_reader(p_uid, p_chapter) then
    perform internal.raise_forbidden('pointsDb.errors.notOfficer', 'not_officer');
  end if;
end $$;

create function public.points_console(p_chapter uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.points_caller();
  t public.office_terms%rowtype;
  v_months jsonb;
begin
  perform internal.points_officer_or_403(v_uid, p_chapter);
  t := internal.points_term(p_chapter, internal.points_today());
  if t.id is not null then
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
             'month', m, 'state', case when internal.points_month_closed(p_chapter, m) then 'closed'
                                       when m > internal.points_month_of(internal.points_today()) then 'future' else 'open' end,
             'closedAt', (select internal.iso(c.closed_at) from public.points_month_closes c where c.chapter_id = p_chapter and c.month = m),
             'entries', (select count(*) from public.points_entries e where e.chapter_id = p_chapter and e.term_id = t.id and e.booked_month = m),
             'brothers', (select count(distinct e.subject_key) from public.points_entries e
                           where e.chapter_id = p_chapter and e.term_id = t.id and e.booked_month = m),
             'total', coalesce((select sum(internal.points_net(e.kind, e.points)) from public.points_entries e
                                 where e.chapter_id = p_chapter and e.term_id = t.id and e.booked_month = m), 0),
             'closable', internal.points_close_check(p_chapter, m, t)) order by m)
      into v_months
      from generate_series(internal.points_month_of(t.starts_on),
                           internal.points_month_of(internal.points_term_last_day(t)), interval '1 month') g(mt)
      cross join lateral (select g.mt::date as m) x;
  end if;
  return pg_catalog.jsonb_build_object(
    'chapterId', p_chapter,
    'capacities', pg_catalog.to_jsonb(internal.points_capacities(v_uid, p_chapter)),
    'isChairman', internal.points_is_chairman(v_uid, p_chapter),
    'isSysadmin', internal.points_is_admin(v_uid),
    'term', internal.points_term_header(t),
    'brothers', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                  'subjectId', b.subject_key, 'displayName', internal.points_subject_display(b.subject_key),
                  'capacities', pg_catalog.to_jsonb(internal.points_subject_seats(b.subject_key, p_chapter)))
                  order by internal.points_subject_display(b.subject_key) ->> 'bg')
                  from internal.points_brothers(p_chapter, internal.points_today()) b), '[]'::jsonb),
    'months', coalesce(v_months, '[]'::jsonb),
    'awardsByGiver', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                       'month', g.booked_month, 'capacity', g.giver_capacity, 'source', g.source,
                       'entries', g.n, 'points', g.pts) order by g.booked_month desc, g.giver_capacity, g.source)
                       from (select e.booked_month, e.giver_capacity, e.source, count(*)::int n,
                                    sum(internal.points_net(e.kind, e.points))::int pts
                               from public.points_entries e
                              where e.chapter_id = p_chapter and e.term_id = t.id and e.giver_capacity is not null
                              group by e.booked_month, e.giver_capacity, e.source) g), '[]'::jsonb),
    'vacant', coalesce((select pg_catalog.jsonb_agg(s order by o) from unnest(array['mc', 'sc', 'jc', 'scribe']) with ordinality x(s, o)
                         where cardinality(internal.points_seat_holders(p_chapter, s)) = 0), '[]'::jsonb));
end $$;

-- Suggestions for the record form: organisers of held events, approved library items by brothers, held events with no
-- sheet (the last 60 days; already recorded ones are left out).
create function public.points_suggestions(p_chapter uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.points_caller();
  v_from timestamptz := internal.now() - interval '60 days';
begin
  perform internal.points_officer_or_403(v_uid, p_chapter);
  return coalesce((select pg_catalog.jsonb_agg(x.j order by x.d desc) from (
    select internal.sofia_date(e.starts_at) d, pg_catalog.jsonb_build_object(
             'kind', 'organiser', 'subjectId', internal.points_subject_of_user(e.organizer_id),
             'displayName', internal.points_subject_display(internal.points_subject_of_user(e.organizer_id)),
             'categoryCode', 'organise_event', 'activityDate', internal.sofia_date(e.starts_at),
             'title', internal.loc(coalesce(nullif(e.title_en, ''), e.title_bg), coalesce(nullif(e.title_bg, ''), e.title_en)),
             'refId', e.id) j
      from public.events e
     where e.chapter_id = p_chapter and e.status = 'published' and e.ends_at between v_from and internal.now()
       and internal.points_scorable(internal.points_subject_of_user(e.organizer_id), p_chapter, internal.sofia_date(e.starts_at))
       and not exists (select 1 from public.points_entries x
                        where x.subject_key = internal.points_subject_of_user(e.organizer_id) and x.category_code = 'organise_event'
                          and x.activity_date = internal.sofia_date(e.starts_at) and x.kind = 'award')
    union all
    select internal.sofia_date(rv.decided_at), pg_catalog.jsonb_build_object(
             'kind', 'library', 'subjectId', internal.points_subject_of_user(r.uploaded_by),
             'displayName', internal.points_subject_display(internal.points_subject_of_user(r.uploaded_by)),
             'categoryCode', 'training_material', 'activityDate', internal.sofia_date(rv.decided_at),
             'title', internal.loc(coalesce(nullif(r.title_en, ''), r.title_bg), coalesce(nullif(r.title_bg, ''), r.title_en)),
             'refId', r.id)
      from public.resource_reviews rv join public.resources r on r.id = rv.resource_id
     where rv.decision = 'approved' and rv.decided_at >= v_from
       and internal.points_scorable(internal.points_subject_of_user(r.uploaded_by), p_chapter, internal.sofia_date(rv.decided_at))
       and not exists (select 1 from public.points_entries x
                        where x.subject_key = internal.points_subject_of_user(r.uploaded_by) and x.category_code = 'training_material'
                          and x.activity_date = internal.sofia_date(rv.decided_at) and x.kind = 'award')
    union all
    select internal.sofia_date(e.starts_at), pg_catalog.jsonb_build_object(
             'kind', 'no_sheet', 'subjectId', null, 'displayName', null,
             'categoryCode', internal.points_event_effective(e), 'activityDate', internal.sofia_date(e.starts_at),
             'title', internal.loc(coalesce(nullif(e.title_en, ''), e.title_bg), coalesce(nullif(e.title_bg, ''), e.title_en)),
             'refId', e.id)
      from public.events e
     where e.chapter_id = p_chapter and e.status = 'published' and e.ends_at between v_from and internal.now()
       and internal.points_event_effective(e) <> 'none'
       and not exists (select 1 from public.attendance a where a.event_id = e.id)
       and not exists (select 1 from public.chapter_minutes m where m.event_id = e.id and m.status = 'approved')
  ) x), '[]'::jsonb);
end $$;

create function public.points_proposals(p_chapter uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.points_caller();
begin
  perform internal.points_officer_or_403(v_uid, p_chapter);
  return coalesce((select pg_catalog.jsonb_agg(internal.points_proposal_json(p, v_uid)
                                               order by (internal.points_proposal_live(p) = 'open') desc, p.created_at desc)
                     from (select * from public.points_proposals x where x.chapter_id = p_chapter
                            order by x.created_at desc limit 200) p), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------------------------------
-- The inactive list: no "present" in approved minutes or on any sheet in the last 42 days. Officers only; by name;
-- the date last present, never points. Left out: a brother excused at every meeting of the window, a member of less
-- than 42 days, a brother marked contacted in the last 14 days.
-- ---------------------------------------------------------------------------------------------
create function internal.points_presence(p_subject uuid)
returns table (on_date date, status text)
language sql stable security definer set search_path = '' as $$
  select m.meeting_date, a.status from public.chapter_minutes m
    join public.minutes_attendance a on a.minutes_id = m.id and a.grp = 'member'
   where m.status = 'approved'
     and (a.person_id = p_subject or a.user_id = p_subject
          or (a.user_id is not null and a.user_id = internal.points_user_of(p_subject))
          or (a.person_id is not null and internal.points_user_of(a.person_id) = p_subject))
  union all
  select internal.sofia_date(e.starts_at), at.status from public.attendance at
    join public.events e on e.id = at.event_id and e.status = 'published'
   where at.user_id = internal.points_user_of(p_subject)
$$;

create function internal.points_member_since(p_subject uuid) returns date
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select coalesce(m.joined_at, internal.sofia_date(m.created_at)) from public.members m where m.user_id = internal.points_user_of(p_subject)),
    (select internal.sofia_date(p.created_at) from public.person_records p where p.id = p_subject))
$$;

create function public.points_inactive(p_chapter uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.points_caller();
  v_today date := internal.points_today();
begin
  perform internal.points_officer_or_403(v_uid, p_chapter);
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
             'subjectId', b.subject_key, 'displayName', internal.points_subject_display(b.subject_key),
             'lastPresent', (select max(p.on_date) from internal.points_presence(b.subject_key) p where p.status = 'present'))
           order by internal.points_subject_display(b.subject_key) ->> 'bg', b.subject_key)
      from internal.points_brothers(p_chapter, v_today) b
     where not exists (select 1 from internal.points_presence(b.subject_key) p
                        where p.status = 'present' and p.on_date > v_today - 42 and p.on_date <= v_today)
       and not (exists (select 1 from internal.points_presence(b.subject_key) p where p.on_date > v_today - 42 and p.on_date <= v_today)
                and not exists (select 1 from internal.points_presence(b.subject_key) p
                                 where p.on_date > v_today - 42 and p.on_date <= v_today and p.status <> 'excused'))
       and coalesce(internal.points_member_since(b.subject_key), v_today) <= v_today - 42
       and not exists (select 1 from public.points_inactive_contacts c
                        where c.chapter_id = p_chapter and c.subject_key = b.subject_key and c.contacted_on > v_today - 14)),
    '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------------------------------
-- The weekly plan (the four and the Chairman), the cycles (every chapter reader: percentages only) and the lead/lag
-- panel (the four and the Chairman).
-- ---------------------------------------------------------------------------------------------
create function public.points_week_plan(p_chapter uuid, p_week_start date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.points_caller();
begin
  perform internal.points_officer_or_403(v_uid, p_chapter);
  if p_week_start is null or extract(isodow from p_week_start) <> 1 then
    perform internal.raise_validation('pointsDb.errors.notMonday', pg_catalog.jsonb_build_object('weekStart', 'pointsDb.errors.notMonday'));
  end if;
  return internal.points_plan_json(p_chapter, p_week_start);
end $$;

create function public.points_cycles(p_chapter uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.points_caller();
  t public.office_terms%rowtype;
begin
  if p_chapter is null or not exists (select 1 from public.chapters c where c.id = p_chapter) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if not internal.points_chapter_reader(v_uid, p_chapter) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  t := internal.points_read_term(p_chapter, null);
  return pg_catalog.jsonb_build_object(
    'chapterId', p_chapter, 'term', internal.points_term_header(t),
    'weeks', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'weekStart', w.week_start, 'cycle', internal.points_cycle(t.starts_on, w.week_start),
               'week', internal.points_cycle_week(t.starts_on, w.week_start),
               'score', (internal.points_plan_json(p_chapter, w.week_start) -> 'score')) order by w.week_start)
               from public.points_week_plans w where w.term_id = t.id), '[]'::jsonb),
    'cycles', case when t.id is null then '[]'::jsonb else (
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'cycle', c,
               'executionAverage', internal.points_execution_average(p_chapter, t.starts_on + (c - 1) * 91, t.starts_on + c * 91 - 1),
               'total', coalesce((select sum(internal.points_net(e.kind, e.points)) from public.points_entries e
                                   where e.term_id = t.id and e.cycle = c), 0)) order by c)
        from generate_series(1, 4) c) end);
end $$;

-- The indicators of one cycle of a term (dates clipped to today).
create function internal.points_cycle_values(t public.office_terms, p_cycle int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_from date := t.starts_on + (p_cycle - 1) * 91;
  v_to date := least(case when p_cycle = 4 then internal.points_term_last_day(t) else t.starts_on + p_cycle * 91 - 1 end,
                     internal.points_today());
  v_points int;
  v_active int;
begin
  select coalesce(sum(internal.points_net(e.kind, e.points)), 0) into v_points
    from public.points_entries e where e.term_id = t.id and e.cycle = p_cycle;
  select count(*) into v_active from (
    select e.subject_key from public.points_entries e where e.term_id = t.id and e.cycle = p_cycle
     group by e.subject_key having sum(internal.points_net(e.kind, e.points)) > 0) x;
  return pg_catalog.jsonb_build_object(
    'executionAverage', internal.points_execution_average(t.chapter_id, v_from, v_to),
    'officialAttendanceRate', internal.points_official_rate(t.chapter_id, v_from, v_to),
    'eventsHeld', (select count(*) from public.events e where e.chapter_id = t.chapter_id and e.status = 'published'
                    and internal.sofia_date(e.starts_at) between v_from and v_to and e.ends_at <= internal.now())::int,
    'eventsPlanned', (select count(*) from public.events e where e.chapter_id = t.chapter_id and e.status in ('published', 'cancelled')
                       and internal.sofia_date(e.starts_at) between v_from and v_to)::int,
    'contacted', (select count(*) from public.points_inactive_contacts c where c.chapter_id = t.chapter_id
                   and c.contacted_on between v_from and v_to)::int,
    'points', v_points,
    'averagePerBrother', case when v_active = 0 then null else round(v_points::numeric / v_active, 1) end,
    'activeBrothers', v_active,
    'newInitiates', (select coalesce(sum(m.ballot_elected), 0) from public.chapter_minutes m
                      where m.chapter_id = t.chapter_id and m.status = 'approved' and m.meeting_date between v_from and v_to)::int);
end $$;

create function public.points_lead_lag(p_chapter uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.points_caller();
  t public.office_terms%rowtype;
  v_cycle int;
begin
  perform internal.points_officer_or_403(v_uid, p_chapter);
  t := internal.points_read_term(p_chapter, null);
  if t.id is null then
    return pg_catalog.jsonb_build_object('chapterId', p_chapter, 'cycle', null,
      'current', internal.points_cycle_values(t, 1), 'previous', null);
  end if;
  v_cycle := internal.points_cycle(t.starts_on, least(internal.points_today(), internal.points_term_last_day(t)));
  return pg_catalog.jsonb_build_object('chapterId', p_chapter, 'cycle', v_cycle,
    'current', internal.points_cycle_values(t, v_cycle),
    'previous', case when v_cycle > 1 then internal.points_cycle_values(t, v_cycle - 1) end);
end $$;
