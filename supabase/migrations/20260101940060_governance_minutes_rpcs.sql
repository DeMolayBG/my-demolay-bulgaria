-- M2e.1 governance: the minutes (Протокол) and their attendance list. Rule 7 (the state machine: draft,
-- submitted, approved; return to draft with a note; the sysadmin reopens), the drafting right of owner answer 2
-- of 2026-12-24 (the Scribe, or the Master, Senior or Junior Councillor by their office term while the chapter
-- has no Scribe), the approval mirror into public.attendance and the 317.9 flag (rule 8). The ballot names go
-- only to minutes.ballot.read holders; a national reader of them writes minutes.ballot_viewed.

-- Does the chapter have a Scribe: an open scribe term or an open ch_sec role of any source?
create function internal.chapter_has_scribe(p_chapter uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.office_terms t
                  where t.chapter_id = p_chapter and t.office_code = 'scribe' and t.closed_on is null)
      or exists (select 1 from public.role_assignments ra
                   join public.members m on m.user_id = ra.user_id and m.status = 'active'
                  where ra.role = 'ch_sec' and ra.ended_at is null and p_chapter = any (ra.chapter_ids))
$$;

-- Does the user hold an open term of one of the offices in the chapter (started, current or holding over)?
create function internal.office_holds_term(p_uid uuid, p_chapter uuid, p_offices text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_uid is not null and exists (
    select 1 from public.office_terms t
      join public.members m on m.user_id = p_uid and m.status = 'active'
     where t.chapter_id = p_chapter and t.office_code = any (p_offices) and t.closed_on is null
       and t.starts_on <= internal.office_today()
       and (t.user_id = p_uid or t.person_id in (select p.id from public.person_records p where p.claimed_user_id = p_uid)))
$$;

-- The drafting right: the sysadmin; a holder of minutes.draft at the chapter (the Scribe's role); or, while the
-- chapter has no Scribe, the holder of an open mc, sc or jc term there (never a role given by hand).
create function internal.minutes_may_draft(p_chapter uuid, p_actor uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_actor is not null and (
       internal.holds_at_scope(p_actor, 'minutes.draft', 'system', null)
    or internal.can_for(p_actor, 'minutes.draft', pg_catalog.jsonb_build_object('chapterId', p_chapter), internal.now())
    or (not internal.chapter_has_scribe(p_chapter)
        and internal.office_holds_term(p_actor, p_chapter, array['mc', 'sc', 'jc'])))
$$;

-- Who sits in the MC seat: by term or by role. Null when the seat is vacant.
create function internal.chapter_mc_users(p_chapter uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct u), '{}'::uuid[]) from (
    select internal.office_person_user(t.person_id, t.user_id) as u from public.office_terms t
     where t.chapter_id = p_chapter and t.office_code = 'mc' and t.closed_on is null
    union
    select ra.user_id from public.role_assignments ra
      join public.members m on m.user_id = ra.user_id and m.status = 'active'
     where ra.role = 'ch_mc' and ra.ended_at is null and p_chapter = any (ra.chapter_ids)) x
   where u is not null
$$;

-- The approval right for one minutes: null when allowed, else the PT403 reason. The drafter never approves
-- (self_action); the MC approves; the Chairman only when the MC drafted or the MC seat is vacant; the sysadmin.
create function internal.minutes_may_approve(m public.chapter_minutes, p_actor uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  v_mc uuid[];
begin
  if not internal.can_for(p_actor, 'minutes.approve', pg_catalog.jsonb_build_object('chapterId', m.chapter_id), internal.now()) then
    return 'permission_denied';
  end if;
  if p_actor = m.drafted_by then
    return 'self_action';
  end if;
  if internal.holds_at_scope(p_actor, 'minutes.approve', 'system', null) then
    return null;
  end if;
  v_mc := internal.chapter_mc_users(m.chapter_id);
  if internal.office_holds_role(p_actor, 'ch_mc', m.chapter_id) then
    return null;
  end if;
  if internal.office_holds_role(p_actor, 'ch_chairman', m.chapter_id)
     and (cardinality(v_mc) = 0 or m.drafted_by = any (v_mc)) then
    return null;
  end if;
  return 'permission_denied';
end $$;

-- May the user see this minutes in its present state? Approved: minutes.read at the chapter. A draft or a
-- submitted one: the drafter, whoever may draft or approve it, the chapter's recorders and the sysadmin.
create function internal.minutes_visible(m public.chapter_minutes, p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when m.status = 'approved'
              then internal.can_for(p_uid, 'minutes.read', pg_catalog.jsonb_build_object('chapterId', m.chapter_id), internal.now())
              else p_uid = m.drafted_by
                or internal.minutes_may_draft(m.chapter_id, p_uid)
                or internal.minutes_may_approve(m, p_uid) is null
                or internal.can_for(p_uid, 'office.record', pg_catalog.jsonb_build_object('chapterId', m.chapter_id), internal.now())
         end
$$;

-- Reads the ballot as a member of the chapter (a chapter-level grant), as opposed to a national reader.
create function internal.minutes_ballot_chapter_reader(p_uid uuid, p_chapter uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from internal.effective_grants_for(p_uid, internal.now()) g
                  where g.permission = 'minutes.ballot.read' and g.scope_level in ('chapter', 'multi_chapter')
                    and p_chapter = any (coalesce(g.chapter_ids, '{}'::uuid[])))
$$;

-- A person on a minutes row: names only.
create function internal.minutes_person_json(p_person uuid, p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when p_person is null and p_user is null then null else internal.office_holder_json(p_person, p_user) end
$$;

-- The full minutes. p_ballot adds the candidate names; otherwise only the three counts.
create function internal.minutes_json(m public.chapter_minutes, p_ballot boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'id', m.id, 'chapterId', m.chapter_id, 'number', m.number, 'year', m.year, 'meetingDate', m.meeting_date,
    'place', m.place, 'eventId', m.event_id,
    'openedInitiatoryAt', pg_catalog.to_char(m.opened_initiatory_at, 'HH24:MI'),
    'openedDemolayAt', pg_catalog.to_char(m.opened_demolay_at, 'HH24:MI'),
    'closedAt', pg_catalog.to_char(m.closed_at, 'HH24:MI'),
    'visitorsWelcomedBy', m.visitors_welcomed_by, 'agenda', m.agenda,
    'money', pg_catalog.jsonb_build_object('currency', m.currency, 'openingBalanceCents', m.opening_balance_cents,
      'receivedCents', m.received_cents, 'spentCents', m.spent_cents, 'balanceCents', m.balance_cents,
      'balanceOn', m.balance_on, 'balanceDiffers', m.balance_differs),
    'ballotCounts', pg_catalog.jsonb_build_object('elected', m.ballot_elected, 'deferred', m.ballot_deferred,
      'rejected', m.ballot_rejected),
    'ballot', case when p_ballot then coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', b.id, 'candidateName', b.candidate_name,
               'reading', b.reading, 'result', b.result) order by b.reading, b.candidate_name, b.id)
        from public.minutes_ballot b where b.minutes_id = m.id), '[]'::jsonb) end,
    'status', m.status, 'draftedBy', internal.minutes_person_json(null, m.drafted_by),
    'submittedAt', internal.iso(m.submitted_at),
    'approvedBy', internal.minutes_person_json(null, m.approved_by), 'approvedAt', internal.iso(m.approved_at),
    'returnNote', m.return_note, 'resourceId', m.resource_id,
    'stations', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('officeCode', s.office_code,
               'person', internal.minutes_person_json(s.person_id, s.user_id)) order by o.sort_order)
        from public.minutes_stations s join app.offices o on o.code = s.office_code where s.minutes_id = m.id), '[]'::jsonb),
    'attendance', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', a.id, 'group', a.grp,
               'person', internal.minutes_person_json(a.person_id, a.user_id),
               'visitor', case when a.visitor_name is null then null
                               else pg_catalog.jsonb_build_object('name', a.visitor_name, 'chapter', a.visitor_chapter) end,
               'jurisdiction', a.jurisdiction, 'status', a.status,
               'excuseApproved', a.excuse_approved_by is not null) order by a.grp, a.id)
        from public.minutes_attendance a where a.minutes_id = m.id), '[]'::jsonb),
    'decisions', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', d.id, 'officeCode', d.office_code,
               'person', internal.minutes_person_json(d.person_id, d.user_id), 'kind', d.kind) order by d.id)
        from public.minutes_office_decisions d where d.minutes_id = m.id), '[]'::jsonb))
$$;

-- Reads the minutes for the caller: the ballot only with minutes.ballot.read; a national-scope reader of the
-- ballot (not a member of the chapter) writes minutes.ballot_viewed (ids only).
create function public.get_minutes(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.admin_caller();
  m public.chapter_minutes%rowtype;
  v_ballot boolean;
begin
  select * into m from public.chapter_minutes x where x.id = p_id;
  if not found or not internal.minutes_visible(m, v_uid) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  v_ballot := internal.can_for(v_uid, 'minutes.ballot.read', pg_catalog.jsonb_build_object('chapterId', m.chapter_id), internal.now());
  if v_ballot and not internal.minutes_ballot_chapter_reader(v_uid, m.chapter_id)
     and exists (select 1 from public.minutes_ballot b where b.minutes_id = m.id) then
    perform internal.audit_append('minutes.ballot_viewed', 'minutes', m.id::text, m.chapter_id, null,
      'governanceDb.audit.ballotViewed', '{}'::jsonb, pg_catalog.jsonb_build_object('minutesId', m.id), v_uid);
  end if;
  return internal.minutes_json(m, v_ballot);
end $$;

-- The minutes a caller may see: one chapter (p_chapter), or with no chapter every chapter for a national
-- reader and the home chapter otherwise. Newest first; no ballot names.
create function public.list_minutes(p_chapter uuid default null, p_status text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.admin_caller();
  v_national boolean;
  v_home uuid;
begin
  if p_status is not null and p_status not in ('draft', 'submitted', 'approved') then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('status', 'invalid'));
  end if;
  v_national := internal.can_for(v_uid, 'minutes.read', '{"chapterId":null,"level":"national"}'::jsonb, internal.now());
  select m.chapter_id into v_home from public.members m where m.user_id = v_uid;
  if p_chapter is not null
     and not internal.can_for(v_uid, 'minutes.read', pg_catalog.jsonb_build_object('chapterId', p_chapter), internal.now()) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
             'id', m.id, 'chapterId', m.chapter_id, 'number', m.number, 'year', m.year,
             'meetingDate', m.meeting_date, 'status', m.status, 'submittedAt', internal.iso(m.submitted_at),
             'approvedAt', internal.iso(m.approved_at),
             'ballotCounts', pg_catalog.jsonb_build_object('elected', m.ballot_elected, 'deferred', m.ballot_deferred,
               'rejected', m.ballot_rejected))
           order by m.meeting_date desc, m.number desc)
      from public.chapter_minutes m
     where (p_chapter is not null and m.chapter_id = p_chapter
            or p_chapter is null and (v_national or m.chapter_id = v_home))
       and (p_status is null or m.status = p_status)
       and internal.minutes_visible(m, v_uid)), '[]'::jsonb);
end $$;

-- Validates and writes the child rows of a draft from the payload (stations, attendance, decisions, ballot).
create function internal.minutes_write_children(p_minutes uuid, p_chapter uuid, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  x jsonb;
  v_person uuid;
  v_user uuid;
begin
  delete from public.minutes_stations where minutes_id = p_minutes;
  delete from public.minutes_attendance where minutes_id = p_minutes;
  delete from public.minutes_office_decisions where minutes_id = p_minutes;
  delete from public.minutes_ballot where minutes_id = p_minutes;
  for x in select * from pg_catalog.jsonb_array_elements(coalesce(p_data -> 'stations', '[]'::jsonb)) loop
    if not exists (select 1 from app.offices o where o.code = x ->> 'officeCode' and o.level = 'chapter') then
      perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('stations', 'invalid'));
    end if;
    insert into public.minutes_stations (minutes_id, office_code, person_id, user_id)
    values (p_minutes, x ->> 'officeCode', internal.try_uuid(x ->> 'personId'), internal.try_uuid(x ->> 'userId'));
  end loop;
  for x in select * from pg_catalog.jsonb_array_elements(coalesce(p_data -> 'attendance', '[]'::jsonb)) loop
    v_person := internal.try_uuid(x ->> 'personId');
    v_user := internal.try_uuid(x ->> 'userId');
    if coalesce(x ->> 'group', '') not in ('advisor', 'member', 'visitor')
       or coalesce(x ->> 'status', '') not in ('present', 'absent', 'excused') then
      perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('attendance', 'invalid'));
    end if;
    insert into public.minutes_attendance (minutes_id, person_id, user_id, visitor_name, visitor_chapter, grp, jurisdiction, status)
    values (p_minutes, v_person, v_user, nullif(btrim(coalesce(x ->> 'visitorName', '')), ''),
            nullif(btrim(coalesce(x ->> 'visitorChapter', '')), ''), x ->> 'group',
            nullif(btrim(coalesce(x ->> 'jurisdiction', '')), ''), x ->> 'status');
  end loop;
  for x in select * from pg_catalog.jsonb_array_elements(coalesce(p_data -> 'decisions', '[]'::jsonb)) loop
    insert into public.minutes_office_decisions (minutes_id, office_code, person_id, user_id, kind)
    values (p_minutes, x ->> 'officeCode', internal.try_uuid(x ->> 'personId'), internal.try_uuid(x ->> 'userId'), x ->> 'kind');
  end loop;
  for x in select * from pg_catalog.jsonb_array_elements(coalesce(p_data -> 'ballot', '[]'::jsonb)) loop
    insert into public.minutes_ballot (minutes_id, candidate_name, reading, result)
    values (p_minutes, btrim(coalesce(x ->> 'candidateName', '')), x ->> 'reading', x ->> 'result');
  end loop;
exception
  when check_violation or not_null_violation or foreign_key_violation or unique_violation or invalid_text_representation then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('minutes', 'invalid'));
end $$;

-- Validates the agenda object: at most 40 keys of letters, each a string of at most 2000 characters, a
-- boolean, a number or null.
create function internal.minutes_agenda_ok(p_agenda jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select p_agenda is null or (
    pg_catalog.jsonb_typeof(p_agenda) = 'object'
    and (select count(*) from pg_catalog.jsonb_object_keys(p_agenda)) <= 40
    and not exists (
      select 1 from pg_catalog.jsonb_each(p_agenda) e
       where e.key !~ '^[A-Za-z][A-Za-z0-9]{0,39}$'
          or pg_catalog.jsonb_typeof(e.value) not in ('string', 'boolean', 'number', 'null')
          or (pg_catalog.jsonb_typeof(e.value) = 'string' and char_length(e.value #>> '{}') > 2000)))
$$;

-- Creates (p_id null) or updates a draft. Header fields, the agenda, the money and the child rows are replaced
-- from the payload. Audited minutes.drafted or minutes.updated (ids only).
create function public.save_minutes(p_id uuid, p_chapter uuid, p_data jsonb, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  m public.chapter_minutes%rowtype;
  v_date date;
  v_year int;
  v_number int;
  v_event uuid;
  v_action text := case when p_id is null then 'minutes.drafted' else 'minutes.updated' end;
begin
  v_uid := internal.admin_caller();
  if internal.audit_replay(v_uid, p_request_id, v_action) then
    select x.* into m from public.chapter_minutes x
      join public.audit_log a on a.entity_id = x.id::text and a.actor_id = v_uid and a.request_id = p_request_id;
    return internal.minutes_json(m, false);
  end if;
  -- 1 validate
  if p_data is null or pg_catalog.jsonb_typeof(p_data) <> 'object' then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('minutes', 'invalid'));
  end if;
  v_date := (p_data ->> 'meetingDate')::date;
  if v_date is null then
    perform internal.raise_validation('validation.required', pg_catalog.jsonb_build_object('meetingDate', 'validation.required'));
  end if;
  if char_length(coalesce(p_data ->> 'place', '')) > 200 then
    perform internal.raise_validation('validation.tooLong', pg_catalog.jsonb_build_object('place', pg_catalog.jsonb_build_object('count', 200)));
  end if;
  if not internal.minutes_agenda_ok(p_data -> 'agenda') then
    perform internal.raise_validation('governanceDb.errors.agenda', pg_catalog.jsonb_build_object('agenda', 'governanceDb.errors.agenda'));
  end if;
  v_year := coalesce((p_data ->> 'year')::int, pg_catalog.date_part('year', v_date)::int);
  v_event := internal.try_uuid(p_data ->> 'eventId');
  -- 2 load and lock
  if p_id is null then
    if p_chapter is null or not exists (select 1 from public.chapters c where c.id = p_chapter and c.kind = 'chapter') then
      perform internal.raise_not_found('dbCore.errors.notFound');
    end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('minutes:' || p_chapter::text));
  else
    select * into m from public.chapter_minutes x where x.id = p_id for update;
    if not found or not internal.minutes_visible(m, v_uid) then
      perform internal.raise_not_found('dbCore.errors.notFound');
    end if;
    p_chapter := m.chapter_id;
  end if;
  -- 3 authorise
  if not internal.minutes_may_draft(p_chapter, v_uid) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if p_id is not null and m.status <> 'draft' then
    perform internal.raise_conflict('governanceDb.errors.notEditable');
  end if;
  if v_event is not null and not exists (select 1 from public.events e
                                           where e.id = v_event and e.chapter_id = p_chapter and e.category = 'meeting') then
    perform internal.raise_validation('governanceDb.errors.event', pg_catalog.jsonb_build_object('eventId', 'governanceDb.errors.event'));
  end if;
  v_number := coalesce((p_data ->> 'number')::int,
    case when p_id is not null and m.year = v_year then m.number end,
    (select coalesce(max(x.number), 0) + 1 from public.chapter_minutes x where x.chapter_id = p_chapter and x.year = v_year));
  -- 5 write
  begin
    if p_id is null then
      insert into public.chapter_minutes (chapter_id, number, year, meeting_date, drafted_by)
      values (p_chapter, v_number, v_year, v_date, v_uid)
      returning * into m;
    end if;
    update public.chapter_minutes set
      number = v_number, year = v_year, meeting_date = v_date,
      place = btrim(coalesce(p_data ->> 'place', '')), event_id = v_event,
      opened_initiatory_at = (p_data ->> 'openedInitiatoryAt')::time,
      opened_demolay_at = (p_data ->> 'openedDemolayAt')::time,
      closed_at = (p_data ->> 'closedAt')::time,
      visitors_welcomed_by = nullif(btrim(coalesce(p_data ->> 'visitorsWelcomedBy', '')), ''),
      agenda = coalesce(p_data -> 'agenda', '{}'::jsonb),
      opening_balance_cents = (p_data #>> '{money,openingBalanceCents}')::bigint,
      received_cents = (p_data #>> '{money,receivedCents}')::bigint,
      spent_cents = (p_data #>> '{money,spentCents}')::bigint,
      balance_cents = (p_data #>> '{money,balanceCents}')::bigint,
      balance_on = (p_data #>> '{money,balanceOn}')::date,
      balance_differs = coalesce((p_data #>> '{money,balanceDiffers}')::boolean, false),
      updated_at = internal.now()
     where id = m.id
    returning * into m;
  exception
    when unique_violation then
      perform internal.raise_conflict('governanceDb.errors.duplicateMinutes');
    when check_violation or invalid_datetime_format or invalid_text_representation or numeric_value_out_of_range then
      perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('minutes', 'invalid'));
  end;
  perform internal.minutes_write_children(m.id, p_chapter, p_data);
  update public.chapter_minutes set
    ballot_elected = (select count(*) from public.minutes_ballot b where b.minutes_id = m.id and b.result = 'elected'),
    ballot_deferred = (select count(*) from public.minutes_ballot b where b.minutes_id = m.id and b.result = 'deferred'),
    ballot_rejected = (select count(*) from public.minutes_ballot b where b.minutes_id = m.id and b.result = 'rejected')
   where id = m.id
  returning * into m;
  -- 6 audit
  perform internal.audit_append(v_action, 'minutes', m.id::text, m.chapter_id, null,
    case when p_id is null then 'governanceDb.audit.minutesDrafted' else 'governanceDb.audit.minutesUpdated' end, '{}'::jsonb,
    pg_catalog.jsonb_build_object('minutesId', m.id, 'number', m.number, 'year', m.year), v_uid, false, p_request_id);
  return internal.minutes_json(m, internal.can_for(v_uid, 'minutes.ballot.read',
    pg_catalog.jsonb_build_object('chapterId', m.chapter_id), internal.now()));
end $$;

-- draft -> submitted: the required fields and the balance check (unless the drafter ticked "differs").
create function public.submit_minutes(p_id uuid, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  m public.chapter_minutes%rowtype;
  v_missing jsonb := '{}'::jsonb;
begin
  v_uid := internal.admin_caller();
  select * into m from public.chapter_minutes x where x.id = p_id for update;
  if not found or not internal.minutes_visible(m, v_uid) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'minutes.submitted') then
    return internal.minutes_json(m, false);
  end if;
  if not internal.minutes_may_draft(m.chapter_id, v_uid) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if m.status <> 'draft' then
    perform internal.raise_conflict('governanceDb.errors.invalidTransition');
  end if;
  if btrim(m.place) = '' then
    v_missing := v_missing || '{"place":"validation.required"}'::jsonb;
  end if;
  if m.opened_demolay_at is null then
    v_missing := v_missing || '{"openedDemolayAt":"validation.required"}'::jsonb;
  end if;
  if m.closed_at is null then
    v_missing := v_missing || '{"closedAt":"validation.required"}'::jsonb;
  end if;
  if not exists (select 1 from public.minutes_attendance a where a.minutes_id = m.id) then
    v_missing := v_missing || '{"attendance":"validation.required"}'::jsonb;
  end if;
  if not m.balance_differs and m.opening_balance_cents is not null and m.received_cents is not null
     and m.spent_cents is not null and m.balance_cents is not null
     and m.balance_cents <> m.opening_balance_cents + m.received_cents - m.spent_cents then
    v_missing := v_missing || '{"balanceCents":"governanceDb.errors.balanceMismatch"}'::jsonb;
  end if;
  if v_missing <> '{}'::jsonb then
    perform internal.raise_validation('governanceDb.errors.incomplete', v_missing);
  end if;
  update public.chapter_minutes set status = 'submitted', submitted_at = internal.now(), return_note = null,
         updated_at = internal.now()
   where id = m.id returning * into m;
  perform internal.audit_append('minutes.submitted', 'minutes', m.id::text, m.chapter_id, null,
    'governanceDb.audit.minutesSubmitted', '{}'::jsonb, pg_catalog.jsonb_build_object('minutesId', m.id), v_uid, false, p_request_id);
  perform internal.notify_users(
    array(select distinct u from unnest(internal.chapter_mc_users(m.chapter_id) || internal.chapter_chairmen(m.chapter_id)) u
           where internal.minutes_may_approve(m, u) is null),
    'approvals', 'governanceDb.notifications.minutesSubmitted', '{}'::jsonb,
    pg_catalog.jsonb_build_object('to', '/minutes/' || m.id::text, 'entityType', 'minutes', 'entityId', m.id), v_uid);
  return internal.minutes_json(m, false);
end $$;

-- submitted -> draft with a note.
create function public.return_minutes(p_id uuid, p_note text, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  m public.chapter_minutes%rowtype;
  v_note text := btrim(coalesce(p_note, ''));
  v_denied text;
begin
  v_uid := internal.admin_caller();
  if char_length(v_note) < app.limit('MIN_REASON_LENGTH') then
    perform internal.raise_validation('validation.tooShort', pg_catalog.jsonb_build_object('note', pg_catalog.jsonb_build_object('count', app.limit('MIN_REASON_LENGTH'))));
  end if;
  if char_length(v_note) > 500 then
    perform internal.raise_validation('validation.tooLong', pg_catalog.jsonb_build_object('note', pg_catalog.jsonb_build_object('count', 500)));
  end if;
  select * into m from public.chapter_minutes x where x.id = p_id for update;
  if not found or not internal.minutes_visible(m, v_uid) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'minutes.returned') then
    return internal.minutes_json(m, false);
  end if;
  v_denied := internal.minutes_may_approve(m, v_uid);
  if v_denied is not null then
    perform internal.raise_forbidden('dbCore.errors.forbidden', v_denied);
  end if;
  if m.status <> 'submitted' then
    perform internal.raise_conflict('governanceDb.errors.invalidTransition');
  end if;
  update public.chapter_minutes set status = 'draft', return_note = v_note, submitted_at = null, updated_at = internal.now()
   where id = m.id returning * into m;
  perform internal.audit_append('minutes.returned', 'minutes', m.id::text, m.chapter_id, null,
    'governanceDb.audit.minutesReturned', '{}'::jsonb, pg_catalog.jsonb_build_object('minutesId', m.id), v_uid, false, p_request_id);
  perform internal.notify_users(array[m.drafted_by], 'approvals', 'governanceDb.notifications.minutesReturned', '{}'::jsonb,
    pg_catalog.jsonb_build_object('to', '/minutes/' || m.id::text, 'entityType', 'minutes', 'entityId', m.id), v_uid);
  return internal.minutes_json(m, false);
end $$;

-- 317.9: per open term of the chapter, the count of consecutive approved meetings (newest first, from the term's
-- start) at which the holder was absent or excused without the Chairman's approval. A present row, an approved
-- excuse or a meeting without a row for the holder ends the run.
create function internal.office_absence_streaks(p_chapter uuid)
returns table (term_id uuid, office_code text, person_id uuid, user_id uuid, streak int, minutes_ids uuid[])
language plpgsql stable security definer set search_path = '' as $$
declare
  t public.office_terms%rowtype;
  m record;
  a public.minutes_attendance%rowtype;
  v_user uuid;
  v_person uuid;
begin
  for t in select * from public.office_terms x where x.chapter_id = p_chapter and x.closed_on is null order by x.office_code loop
    v_user := internal.office_person_user(t.person_id, t.user_id);
    v_person := internal.office_person_record(t.person_id, t.user_id);
    term_id := t.id; office_code := t.office_code; person_id := v_person; user_id := v_user;
    streak := 0; minutes_ids := '{}';
    for m in select cm.id from public.chapter_minutes cm
              where cm.chapter_id = p_chapter and cm.status = 'approved' and cm.meeting_date >= t.starts_on
              order by cm.meeting_date desc, cm.number desc loop
      select * into a from public.minutes_attendance x
       where x.minutes_id = m.id
         and ((v_person is not null and x.person_id = v_person) or (v_user is not null and x.user_id = v_user))
       limit 1;
      exit when not found or a.status = 'present' or a.excuse_approved_by is not null;
      streak := streak + 1;
      minutes_ids := minutes_ids || m.id;
    end loop;
    return next;
  end loop;
end $$;

-- After an approval: a run that has just reached three notifies the Chairmen once per officer and run (no name)
-- and writes office.vacancy_flagged (ids only). A flag never ends the office.
create function internal.office_absence_check(p_chapter uuid, p_minutes uuid, p_actor uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_n int := 0;
begin
  for r in select * from internal.office_absence_streaks(p_chapter) s where s.streak = 3 and s.minutes_ids[1] = p_minutes loop
    perform internal.notify_users(internal.chapter_chairmen(p_chapter), 'chapter', 'governanceDb.notifications.officerAbsences',
      pg_catalog.jsonb_build_object('count', r.streak),
      pg_catalog.jsonb_build_object('to', '/chapter/offices?office=' || r.office_code, 'entityType', 'office_term', 'entityId', r.term_id),
      p_actor, 'office_absence:' || r.term_id::text || ':' || r.minutes_ids[3]::text);
    perform internal.audit_append('office.vacancy_flagged', 'office_term', r.term_id::text, p_chapter, r.user_id,
      'governanceDb.audit.vacancyFlagged', '{}'::jsonb,
      pg_catalog.jsonb_build_object('termId', r.term_id, 'officeCode', r.office_code, 'count', r.streak,
                                    'minutesIds', pg_catalog.to_jsonb(r.minutes_ids)),
      p_actor);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- submitted -> approved. Mirrors present, absent and excused of people with accounts into public.attendance for
-- the linked meeting event without overwriting recorded rows, lists the differences, runs the 317.9 check.
create function public.approve_minutes(p_id uuid, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  m public.chapter_minutes%rowtype;
  v_denied text;
  v_mirrored int := 0;
  v_differences jsonb := '[]'::jsonb;
begin
  v_uid := internal.admin_caller();
  select * into m from public.chapter_minutes x where x.id = p_id for update;
  if not found or not internal.minutes_visible(m, v_uid) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'minutes.approved') then
    return pg_catalog.jsonb_build_object('minutes', internal.minutes_json(m, false), 'mirrored', 0, 'differences', '[]'::jsonb);
  end if;
  v_denied := internal.minutes_may_approve(m, v_uid);
  if v_denied is not null then
    perform internal.raise_forbidden('dbCore.errors.forbidden', v_denied);
  end if;
  if m.status <> 'submitted' then
    perform internal.raise_conflict('governanceDb.errors.invalidTransition');
  end if;
  update public.chapter_minutes set status = 'approved', approved_by = v_uid, approved_at = internal.now(),
         updated_at = internal.now()
   where id = m.id returning * into m;
  perform internal.audit_append('minutes.approved', 'minutes', m.id::text, m.chapter_id, null,
    'governanceDb.audit.minutesApproved', '{}'::jsonb, pg_catalog.jsonb_build_object('minutesId', m.id), v_uid, false, p_request_id);
  if m.event_id is not null then
    select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('userId', x.u, 'sheet', x.sheet, 'minutes', x.status)), '[]'::jsonb)
      into v_differences
      from (select internal.office_person_user(a.person_id, a.user_id) u, a.status, at.status sheet
              from public.minutes_attendance a
              join public.attendance at on at.event_id = m.event_id
                                      and at.user_id = internal.office_person_user(a.person_id, a.user_id)
             where a.minutes_id = m.id and at.status <> a.status) x;
    with src as (
      select distinct on (u) u, a.status
        from (select internal.office_person_user(a.person_id, a.user_id) u, a.status, a.id
                from public.minutes_attendance a where a.minutes_id = m.id) a
       where u is not null and exists (select 1 from public.members mm where mm.user_id = u)
       order by u, a.id
    ), ins as (
      insert into public.attendance (event_id, user_id, status, recorded_by)
      select m.event_id, s.u, s.status, v_uid from src s
      on conflict (event_id, user_id) do nothing
      returning 1
    )
    select count(*) into v_mirrored from ins;
    if v_mirrored > 0 then
      perform internal.audit_append('attendance.recorded', 'event', m.event_id::text, m.chapter_id, null,
        'governanceDb.audit.attendanceMirrored', '{}'::jsonb,
        pg_catalog.jsonb_build_object('eventId', m.event_id, 'minutesId', m.id, 'count', v_mirrored), v_uid);
    end if;
  end if;
  perform internal.office_absence_check(m.chapter_id, m.id, v_uid);
  perform internal.notify_users(array[m.drafted_by], 'approvals', 'governanceDb.notifications.minutesApproved', '{}'::jsonb,
    pg_catalog.jsonb_build_object('to', '/minutes/' || m.id::text, 'entityType', 'minutes', 'entityId', m.id), v_uid);
  return pg_catalog.jsonb_build_object('minutes', internal.minutes_json(m, false), 'mirrored', v_mirrored,
                                       'differences', v_differences);
end $$;

-- The sysadmin reopens approved minutes with a reason: back to submitted.
create function public.reopen_minutes(p_id uuid, p_reason text, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  m public.chapter_minutes%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  v_uid := internal.admin_caller();
  if char_length(v_reason) < app.limit('MIN_REASON_LENGTH') then
    perform internal.raise_validation('validation.tooShort', pg_catalog.jsonb_build_object('reason', pg_catalog.jsonb_build_object('count', app.limit('MIN_REASON_LENGTH'))));
  end if;
  if char_length(v_reason) > 500 then
    perform internal.raise_validation('validation.tooLong', pg_catalog.jsonb_build_object('reason', pg_catalog.jsonb_build_object('count', 500)));
  end if;
  select * into m from public.chapter_minutes x where x.id = p_id for update;
  if not found then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'minutes.reopened') then
    return internal.minutes_json(m, false);
  end if;
  if not internal.holds_at_scope(v_uid, 'minutes.approve', 'system', null) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if m.status <> 'approved' then
    perform internal.raise_conflict('governanceDb.errors.invalidTransition');
  end if;
  update public.chapter_minutes set status = 'submitted', approved_by = null, approved_at = null, updated_at = internal.now()
   where id = m.id returning * into m;
  perform internal.audit_append('minutes.reopened', 'minutes', m.id::text, m.chapter_id, null,
    'governanceDb.audit.minutesReopened', '{}'::jsonb, pg_catalog.jsonb_build_object('minutesId', m.id), v_uid, false, p_request_id);
  return internal.minutes_json(m, false);
end $$;

-- 317.9: the Chairman approves an excuse on an absent or excused row of approved minutes (with a note of up to
-- 200 characters); the row then breaks the run. Audited minutes.updated (ids only).
create function public.approve_excuse(p_attendance uuid, p_note text default null, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  a public.minutes_attendance%rowtype;
  m public.chapter_minutes%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  v_uid := internal.admin_caller();
  if char_length(coalesce(v_note, '')) > 200 then
    perform internal.raise_validation('validation.tooLong', pg_catalog.jsonb_build_object('note', pg_catalog.jsonb_build_object('count', 200)));
  end if;
  select * into a from public.minutes_attendance x where x.id = p_attendance for update;
  if not found then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  select * into m from public.chapter_minutes x where x.id = a.minutes_id for update;
  if not internal.minutes_visible(m, v_uid) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'minutes.updated') then
    return internal.minutes_json(m, false);
  end if;
  if not (internal.office_holds_role(v_uid, 'ch_chairman', m.chapter_id) or internal.holds_at_scope(v_uid, 'office.record', 'system', null)) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if m.status <> 'approved' or a.status = 'present' or a.visitor_name is not null then
    perform internal.raise_conflict('governanceDb.errors.invalidTransition');
  end if;
  update public.minutes_attendance set excuse_approved_by = v_uid, excuse_note = v_note where id = a.id;
  perform internal.audit_append('minutes.updated', 'minutes', m.id::text, m.chapter_id, null,
    'governanceDb.audit.excuseApproved', '{}'::jsonb,
    pg_catalog.jsonb_build_object('minutesId', m.id, 'attendanceId', a.id), v_uid, false, p_request_id);
  return internal.minutes_json(m, internal.can_for(v_uid, 'minutes.ballot.read',
    pg_catalog.jsonb_build_object('chapterId', m.chapter_id), internal.now()));
end $$;

-- The open 317.9 flags of a chapter (runs of three or more), to recorders and admins. Ids, codes and counts;
-- the holder's names come with the Offices panel.
create function public.office_absence_flags(p_chapter uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.admin_caller();
begin
  if p_chapter is null or not exists (select 1 from public.chapters c where c.id = p_chapter and c.kind = 'chapter') then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if not (internal.can_for(v_uid, 'office.record', pg_catalog.jsonb_build_object('chapterId', p_chapter), internal.now())
          or internal.governance_is_admin(v_uid)) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('termId', s.term_id, 'officeCode', s.office_code,
             'count', s.streak, 'minutesIds', pg_catalog.to_jsonb(s.minutes_ids)) order by s.office_code)
      from internal.office_absence_streaks(p_chapter) s where s.streak >= 3), '[]'::jsonb);
end $$;

revoke all on function internal.chapter_has_scribe(uuid), internal.office_holds_term(uuid, uuid, text[]),
  internal.minutes_may_draft(uuid, uuid), internal.chapter_mc_users(uuid),
  internal.minutes_may_approve(public.chapter_minutes, uuid), internal.minutes_visible(public.chapter_minutes, uuid),
  internal.minutes_ballot_chapter_reader(uuid, uuid), internal.minutes_person_json(uuid, uuid),
  internal.minutes_json(public.chapter_minutes, boolean), internal.minutes_write_children(uuid, uuid, jsonb),
  internal.minutes_agenda_ok(jsonb), internal.office_absence_streaks(uuid), internal.office_absence_check(uuid, uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.get_minutes(uuid), public.list_minutes(uuid, text), public.save_minutes(uuid, uuid, jsonb, uuid),
  public.submit_minutes(uuid, uuid), public.return_minutes(uuid, text, uuid), public.approve_minutes(uuid, uuid),
  public.reopen_minutes(uuid, text, uuid), public.approve_excuse(uuid, text, uuid), public.office_absence_flags(uuid)
  from public, anon;
grant execute on function public.get_minutes(uuid), public.list_minutes(uuid, text), public.save_minutes(uuid, uuid, jsonb, uuid),
  public.submit_minutes(uuid, uuid), public.return_minutes(uuid, text, uuid), public.approve_minutes(uuid, uuid),
  public.reopen_minutes(uuid, text, uuid), public.approve_excuse(uuid, text, uuid), public.office_absence_flags(uuid)
  to authenticated;
