-- M2k.2 points: automatic awards from real attendance only, never an RSVP.
--   1. Approved minutes: each `member` row marked present gets a ritual award (30 × 2), source minutes, dated the meeting.
--      Reopened minutes reverse them; re-approval awards again from the then-current list.
--   2. Attendance sheets: each present row of a published, started event gets the event's activity (national_event for
--      a national event), source attendance, dated the event's start (Sofia). Absent and excused give nothing; a change
--      away from present reverses; a cancelled event reverses everything.
--   3. No double count: a brother present in the approved minutes of the event scores only from the minutes.
-- Each sync computes, per brother, the live awards of the source (awards with no reversal) and inserts only the
-- difference, under an advisory lock on the source. An award an officer reversed by hand is never given back by the
-- sync. Brothers are scored only while active members (owner answer Q2), in their own chapter, in the MC term covering
-- the date; with no term the source waits in points_pending_sources and is booked when a term covers it.
-- The hooks are new AFTER triggers on chapter_minutes, attendance, events and office_terms; no RPC is replaced. With
-- the feature off (points_enabled unset) every sync returns at once: nothing is collected (owner answer Q1).

-- The brother of a minutes attendance row.
create function internal.points_subject_of_row(p_person uuid, p_user uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(p_person, internal.points_subject_of_user(p_user))
$$;

-- Writes the difference between the live awards of a source and the wanted ones.
-- p_wanted: (subject, chapter, category, activity date) rows that should hold one award each.
create function internal.points_sync_apply(p_source text, p_ref uuid, p_wanted jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  w record;
  e public.points_entries%rowtype;
  t public.office_terms%rowtype;
  v_changes int := 0;
  v_pending boolean := false;
begin
  -- reverse what is no longer wanted (or wanted under another category)
  for e in select x.* from public.points_entries x
            where x.source = p_source and x.source_ref = p_ref and x.kind = 'award'
              and not exists (select 1 from public.points_entries r where r.reverses_id = x.id) loop
    if not exists (select 1 from pg_catalog.jsonb_to_recordset(p_wanted) as j(subject uuid, chapter uuid, category text, on_date date)
                    where j.subject = e.subject_key and j.category = e.category_code and j.on_date = e.activity_date) then
      perform internal.points_write(e.subject_key, e.chapter_id, e.term_id, e.category_code, e.activity_date, 'reversal',
                                    e.id, p_source, p_ref, null, null, null);
      v_changes := v_changes + 1;
    end if;
  end loop;
  -- award what is wanted and not held
  for w in select * from pg_catalog.jsonb_to_recordset(p_wanted) as j(subject uuid, chapter uuid, category text, on_date date) loop
    continue when exists (select 1 from public.points_entries x
                           where x.source = p_source and x.source_ref = p_ref and x.kind = 'award'
                             and x.subject_key = w.subject and x.category_code = w.category
                             and (not exists (select 1 from public.points_entries r where r.reverses_id = x.id)
                                  -- reversed by hand: settled, never given back by the sync
                                  or exists (select 1 from public.points_entries r where r.reverses_id = x.id and r.created_by is not null)));
    t := internal.points_term(w.chapter, w.on_date);
    if t.id is null then
      v_pending := true;
      continue;
    end if;
    perform internal.points_write(w.subject, w.chapter, t.id, w.category, w.on_date, 'award', null, p_source, p_ref,
                                  null, null, null);
    v_changes := v_changes + 1;
  end loop;
  if v_pending then
    insert into public.points_pending_sources (source, source_ref, chapter_id)
    values (p_source, p_ref, (select (j ->> 'chapter')::uuid from pg_catalog.jsonb_array_elements(p_wanted) j limit 1))
    on conflict (source, source_ref) do nothing;
  else
    delete from public.points_pending_sources where source = p_source and source_ref = p_ref;
  end if;
  return v_changes;
end $$;

-- Is the brother present in the approved minutes of this event?
create function internal.points_in_event_minutes(p_event uuid, p_subject uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.chapter_minutes m
                   join public.minutes_attendance a on a.minutes_id = m.id and a.grp = 'member' and a.status = 'present'
                  where m.event_id = p_event and m.status = 'approved'
                    and internal.points_subject_of_row(a.person_id, a.user_id) = p_subject)
$$;

create function internal.points_sync_event(p_event uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  e public.events%rowtype;
  v_category text;
  v_on date;
  v_wanted jsonb := '[]'::jsonb;
begin
  if p_event is null or not internal.points_enabled() then
    return 0;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('points:attendance:' || p_event::text, 0));
  select * into e from public.events x where x.id = p_event;
  if found and e.status = 'published' and e.starts_at <= internal.now() then
    v_category := internal.points_event_effective(e);
    v_on := internal.sofia_date(e.starts_at);
    if v_category <> 'none' and exists (select 1 from app.points_categories c where c.code = v_category and c.active) then
      select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'subject', s.subject, 'chapter', internal.points_subject_chapter(s.subject), 'category', v_category, 'on_date', v_on)), '[]'::jsonb)
        into v_wanted
        from (select distinct internal.points_subject_of_user(a.user_id) as subject
                from public.attendance a where a.event_id = e.id and a.status = 'present') s
       where internal.points_scorable(s.subject, internal.points_subject_chapter(s.subject), v_on)
         and not internal.points_in_event_minutes(e.id, s.subject);
    end if;
  end if;
  return internal.points_sync_apply('attendance', p_event, v_wanted);
end $$;

create function internal.points_sync_minutes(p_minutes uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  m public.chapter_minutes%rowtype;
  v_wanted jsonb := '[]'::jsonb;
  v_changes int;
begin
  if p_minutes is null or not internal.points_enabled() then
    return 0;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('points:minutes:' || p_minutes::text, 0));
  select * into m from public.chapter_minutes x where x.id = p_minutes;
  if found and m.status = 'approved'
     and exists (select 1 from app.points_categories c where c.code = 'ritual' and c.active) then
    select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
             'subject', s.subject, 'chapter', m.chapter_id, 'category', 'ritual', 'on_date', m.meeting_date)), '[]'::jsonb)
      into v_wanted
      from (select distinct internal.points_subject_of_row(a.person_id, a.user_id) as subject
              from public.minutes_attendance a
             where a.minutes_id = m.id and a.grp = 'member' and a.status = 'present') s
     where s.subject is not null and internal.points_scorable(s.subject, m.chapter_id, m.meeting_date);
  end if;
  v_changes := internal.points_sync_apply('minutes', p_minutes, v_wanted);
  -- the event's sheet: the minutes now cover (or no longer cover) the brothers present there
  if m.event_id is not null then
    v_changes := v_changes + internal.points_sync_event(m.event_id);
  end if;
  return v_changes;
end $$;

-- Books every waiting source a term now covers (called when an MC term is recorded or corrected).
create function internal.points_book_pending() returns int
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v int := 0;
begin
  for r in select * from public.points_pending_sources order by queued_at loop
    if r.source = 'minutes' then
      v := v + internal.points_sync_minutes(r.source_ref);
    else
      v := v + internal.points_sync_event(r.source_ref);
    end if;
  end loop;
  return v;
end $$;

-- ---------------------------------------------------------------------------------------------
-- The triggers (new; no RPC replaced).
-- ---------------------------------------------------------------------------------------------
create function internal.points_on_minutes_status() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform internal.points_sync_minutes(new.id);
  return null;
end $$;

create trigger chapter_minutes_points after update of status on public.chapter_minutes
  for each row when (old.status is distinct from new.status) execute function internal.points_on_minutes_status();

create function internal.points_on_attendance_new() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform internal.points_sync_event(x.event_id) from (select distinct event_id from points_new) x;
  return null;
end $$;

create function internal.points_on_attendance_old() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform internal.points_sync_event(x.event_id) from (select distinct event_id from points_old) x;
  return null;
end $$;

create trigger attendance_points_insert after insert on public.attendance
  referencing new table as points_new for each statement execute function internal.points_on_attendance_new();
create trigger attendance_points_update after update on public.attendance
  referencing new table as points_new for each statement execute function internal.points_on_attendance_new();
create trigger attendance_points_delete after delete on public.attendance
  referencing old table as points_old for each statement execute function internal.points_on_attendance_old();

create function internal.points_on_event_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.attendance a where a.event_id = new.id)
     or exists (select 1 from public.points_entries x where x.source = 'attendance' and x.source_ref = new.id) then
    perform internal.points_sync_event(new.id);
  end if;
  return null;
end $$;

-- a cancelled event reverses its awards; a moved start re-dates them
create trigger events_points after update of status, starts_at, points_activity, category on public.events
  for each row when (old.status is distinct from new.status or old.starts_at is distinct from new.starts_at
                     or old.points_activity is distinct from new.points_activity or old.category is distinct from new.category)
  execute function internal.points_on_event_change();

create function internal.points_on_mc_term() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.office_code = 'mc' and internal.points_enabled() and exists (select 1 from public.points_pending_sources) then
    perform internal.points_book_pending();
  end if;
  return null;
end $$;

create trigger office_terms_points after insert or update of starts_on, closed_on on public.office_terms
  for each row execute function internal.points_on_mc_term();

-- ---------------------------------------------------------------------------------------------
-- The scheduled safety net (service role; the M4b scheduler calls it daily — see the PR's open points):
--   * re-syncs the minutes and sheets changed in the last 7 days;
--   * expires open proposals older than 30 days (audited);
--   * closes, 14 days after an MC term closed, the term's months left open (audited, closed_by null);
--   * deletes the entries, proposals, closes and plans of terms that closed more than two years ago (owner answer
--     Q11: kept for the term plus two years).
-- ---------------------------------------------------------------------------------------------
create function public.service_points_nightly() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_resynced int := 0;
  v_expired int := 0;
  v_closed int := 0;
  v_purged int := 0;
  r record;
  m date;
  v_terms uuid[];
begin
  if not internal.points_enabled() then
    return pg_catalog.jsonb_build_object('enabled', false, 'resynced', 0, 'expired', 0, 'closed', 0, 'purged', 0);
  end if;
  for r in select x.id from public.chapter_minutes x where x.updated_at >= internal.now() - interval '7 days' loop
    v_resynced := v_resynced + internal.points_sync_minutes(r.id);
  end loop;
  for r in select distinct a.event_id as id from public.attendance a where a.recorded_at >= internal.now() - interval '7 days'
           union select e.id from public.events e where e.updated_at >= internal.now() - interval '7 days' loop
    v_resynced := v_resynced + internal.points_sync_event(r.id);
  end loop;
  v_resynced := v_resynced + internal.points_book_pending();

  for r in select * from public.points_proposals p where p.state = 'open' and p.created_at < internal.now() - interval '30 days'
           for update loop
    update public.points_proposals set state = 'expired', decided_at = internal.now() where id = r.id;
    perform internal.audit_append('points.proposal_expired', 'points_proposal', r.id::text, r.chapter_id, null,
      'pointsDb.audit.proposalExpired', '{}'::jsonb, pg_catalog.jsonb_build_object('proposalId', r.id), null, true);
    v_expired := v_expired + 1;
  end loop;

  for r in select t.* from public.office_terms t
            where t.office_code = 'mc' and t.chapter_id is not null and t.closed_on is not null and t.closed_on >= t.starts_on
              and t.closed_on + 14 <= internal.points_today() and t.closed_on >= internal.points_today() - 400 loop
    for m in select g::date from generate_series(internal.points_month_of(r.starts_on), internal.points_month_of(r.closed_on),
                                                 interval '1 month') g loop
      if not internal.points_month_closed(r.chapter_id, m) then
        insert into public.points_month_closes (chapter_id, term_id, month, closed_by) values (r.chapter_id, r.id, m, null);
        perform internal.audit_append('points.month_closed', 'chapter', r.chapter_id::text, r.chapter_id, null,
          'pointsDb.audit.monthClosed', pg_catalog.jsonb_build_object('month', m),
          pg_catalog.jsonb_build_object('month', m, 'termId', r.id, 'automatic', true), null, true);
        v_closed := v_closed + 1;
      end if;
    end loop;
  end loop;

  select coalesce(array_agg(t.id), '{}'::uuid[]) into v_terms from public.office_terms t
   where t.office_code = 'mc' and t.closed_on is not null and t.closed_on < internal.points_today() - interval '2 years';
  if cardinality(v_terms) > 0 then
    perform pg_catalog.set_config('dm.points_purge', 'on', true);
    delete from public.points_proposal_votes v using public.points_proposals p where v.proposal_id = p.id and p.term_id = any (v_terms);
    delete from public.points_proposals where term_id = any (v_terms);
    with d as (delete from public.points_entries where term_id = any (v_terms) and kind = 'reversal' returning 1)
    select count(*) into v_purged from d;
    with d as (delete from public.points_entries where term_id = any (v_terms) returning 1)
    select v_purged + count(*) into v_purged from d;
    delete from public.points_month_closes where term_id = any (v_terms);
    delete from public.points_week_plans where term_id = any (v_terms);
    perform pg_catalog.set_config('dm.points_purge', 'off', true);
  end if;
  return pg_catalog.jsonb_build_object('enabled', true, 'resynced', v_resynced, 'expired', v_expired, 'closed', v_closed,
                                       'purged', v_purged);
end $$;

revoke all on function
  internal.points_subject_of_row(uuid, uuid), internal.points_sync_apply(text, uuid, jsonb),
  internal.points_in_event_minutes(uuid, uuid), internal.points_sync_event(uuid), internal.points_sync_minutes(uuid),
  internal.points_book_pending(), internal.points_on_minutes_status(), internal.points_on_attendance_new(),
  internal.points_on_attendance_old(), internal.points_on_event_change(), internal.points_on_mc_term()
  from public, anon, authenticated;
revoke all on function public.service_points_nightly() from public, anon, authenticated;
grant execute on function public.service_points_nightly() to service_role;
