-- M2e.1 governance: internal helpers for office terms. Term state, the recorder rule (rule 1), eligibility
-- (rule 2), the role projection (rule 4, with owner answer 4 of 2026-12-24: the office closes a matching
-- manual role) and the JSON shapes the RPCs return (supabase/contracts/governance.ts).

-- The governance calendar day (Sofia), from the test-aware clock.
create function internal.office_today() returns date
language sql stable security definer set search_path = '' as $$
  select internal.sofia_date()
$$;

-- Exactly one year: the start plus one year minus one day.
create function internal.office_term_end(p_start date) returns date
language sql immutable set search_path = '' as $$
  select (p_start + interval '1 year' - interval '1 day')::date
$$;

-- current (open, on or before the end), holding_over (open after the end, 317.8) or ended.
create function internal.office_term_state(t public.office_terms, p_today date) returns text
language sql immutable set search_path = '' as $$
  select case when t.closed_on is not null then 'ended'
              when p_today > t.ends_on then 'holding_over'
              else 'current' end
$$;

-- Does the user hold an open role row of this role covering the chapter (null chapter: a national row)?
create function internal.office_holds_role(p_uid uuid, p_role text, p_chapter uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_uid is not null and exists (
    select 1 from public.role_assignments ra
      join public.members m on m.user_id = ra.user_id and m.status = 'active'
     where ra.user_id = p_uid and ra.role = p_role and ra.ended_at is null
       and (case when p_chapter is null then ra.scope_level in ('national', 'system')
                 else ra.scope_level in ('chapter', 'multi_chapter') and p_chapter = any (ra.chapter_ids) end))
$$;

-- The capacities in which the actor records offices at the chapter: mc, chairman, scribe_from_minutes.
create function internal.office_capacities(p_actor uuid, p_chapter uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select array_remove(array[
    case when internal.office_holds_role(p_actor, 'ch_mc', p_chapter) then 'mc' end,
    case when internal.office_holds_role(p_actor, 'ch_chairman', p_chapter) then 'chairman' end,
    case when internal.office_holds_role(p_actor, 'ch_sec', p_chapter) then 'scribe_from_minutes' end], null)
$$;

-- System scope of office.record: the system administrator.
create function internal.office_is_sysadmin(p_actor uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_actor is not null and internal.holds_at_scope(p_actor, 'office.record', 'system', null)
$$;

-- The governance admins (EO, National Representative, National Secretary, sysadmin): person.read nationally.
create function internal.governance_is_admin(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_uid is not null
     and internal.can_for(p_uid, 'person.read', '{"chapterId":null,"level":"national"}'::jsonb, internal.now())
$$;

create function internal.office_target(p_chapter uuid) returns jsonb
language sql immutable set search_path = '' as $$
  select case when p_chapter is null then '{"chapterId":null,"level":"national"}'::jsonb
              else pg_catalog.jsonb_build_object('chapterId', p_chapter) end
$$;

-- Is the actor the person (by account or by the registry record they claimed)?
create function internal.office_is_self(p_actor uuid, p_person uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_actor is not null
     and (p_actor = p_user
          or exists (select 1 from public.person_records p where p.id = p_person and p.claimed_user_id = p_actor))
$$;

-- The account of a person: the given user, else the claimed account of the record when the member row exists.
create function internal.office_person_user(p_person uuid, p_user uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(p_user,
    (select p.claimed_user_id from public.person_records p
      where p.id = p_person and exists (select 1 from public.members m where m.user_id = p.claimed_user_id)))
$$;

-- The registry record of a person: the given one, else the record the account claimed.
create function internal.office_person_record(p_person uuid, p_user uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(p_person, (select p.id from public.person_records p where p.claimed_user_id = p_user limit 1))
$$;

-- Do approved minutes of the chapter hold a decision of one of the kinds for this office and person?
create function internal.office_minutes_decide(
  p_minutes uuid, p_chapter uuid, p_office text, p_person uuid, p_user uuid, p_kinds text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_minutes is not null and exists (
    select 1 from public.chapter_minutes cm
      join public.minutes_office_decisions d on d.minutes_id = cm.id
     where cm.id = p_minutes and cm.chapter_id = p_chapter and cm.status = 'approved'
       and d.office_code = p_office and d.kind = any (p_kinds)
       and ((p_person is not null and d.person_id = p_person) or (p_user is not null and d.user_id = p_user)))
$$;

-- Rule 1, the recorder rule. Null when allowed; otherwise, in this order: missing_permission,
-- scope_not_covered, office_not_recordable, self_action, minutes_required. p_via_gap is true only for the
-- gap-answer path (rule 6), where the Chairman and the MC may record any chapter office of their chapter.
create function internal.can_record_office(
  p_actor uuid, p_office text, p_chapter uuid, p_person uuid, p_user uuid, p_basis text, p_minutes uuid,
  p_via_gap boolean default false) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  o app.offices%rowtype;
  v_caps text[];
  v_kinds text[] := '{}';
  v_user uuid := internal.office_person_user(p_person, p_user);
  v_person uuid := internal.office_person_record(p_person, p_user);
begin
  select * into o from app.offices x where x.code = p_office;
  if not found then
    return 'office_not_recordable';
  end if;
  if not internal.can_for(p_actor, 'office.record', internal.office_target(p_chapter), internal.now()) then
    if internal.can_for(p_actor, 'office.record', '{}'::jsonb, internal.now()) then
      return 'scope_not_covered';
    end if;
    return 'missing_permission';
  end if;
  if internal.office_is_sysadmin(p_actor) then
    return null;
  end if;
  -- only the sysadmin records the Chairman and the National Master Councillor, and only the sysadmin's
  -- basis is a reason
  if o.recorded_by = array['sysadmin'] or p_chapter is null then
    return 'office_not_recordable';
  end if;
  v_caps := internal.office_capacities(p_actor, p_chapter);
  if p_via_gap then
    if not (v_caps && o.recorded_by or (o.level = 'chapter' and v_caps && array['mc', 'chairman'])) then
      return 'office_not_recordable';
    end if;
  elsif not (v_caps && o.recorded_by) then
    return 'office_not_recordable';
  end if;
  if o.grants_role is not null and internal.office_is_self(p_actor, v_person, v_user) then
    return 'self_action';
  end if;
  if p_via_gap and p_basis = 'gap_answer' then
    return null;
  end if;
  if p_basis is distinct from 'minutes' then
    return 'minutes_required';
  end if;
  -- the decision kind follows the capacity: the Scribe records elections, the MC and the Chairman appointments
  if 'scribe_from_minutes' = any (v_caps) and 'scribe_from_minutes' = any (o.recorded_by) then
    v_kinds := v_kinds || array['elected'];
  end if;
  if (('mc' = any (v_caps) and 'mc' = any (o.recorded_by)) or ('chairman' = any (v_caps) and 'chairman' = any (o.recorded_by))) then
    v_kinds := v_kinds || array['appointed'];
  end if;
  if not internal.office_minutes_decide(p_minutes, p_chapter, p_office, v_person, v_user, v_kinds) then
    return 'minutes_required';
  end if;
  return null;
end $$;

-- Rule 2, eligibility. Null when the person may hold the office at the chapter, otherwise a reason:
-- not_found, other_chapter, inactive, parent, not_active_member, not_adult_or_advisor, not_advisor.
create function internal.office_person_ok(p_office text, p_chapter uuid, p_person uuid, p_user uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  o app.offices%rowtype;
  p public.person_records%rowtype;
  m public.members%rowtype;
  v_user uuid := internal.office_person_user(p_person, p_user);
  v_chapter uuid;
  v_status text;
  v_type text;
  v_age int;
begin
  select * into o from app.offices x where x.code = p_office;
  if p_person is not null then
    select * into p from public.person_records x where x.id = p_person;
    if not found then
      return 'not_found';
    end if;
  elsif v_user is not null then
    select * into p from public.person_records x where x.claimed_user_id = v_user limit 1;
  end if;
  if v_user is not null then
    select * into m from public.members x where x.user_id = v_user;
    if not found then
      return 'not_found';
    end if;
    if p.id is not null and p.claimed_user_id is distinct from v_user then
      return 'not_found';
    end if;
    v_chapter := m.chapter_id;
    v_status := m.status;
    v_type := m.member_type;
    v_age := internal.age_on((select mp.birth_date from public.member_private mp where mp.user_id = v_user), internal.office_today());
    if v_age is null and p.id is not null then
      v_age := internal.person_age(p);
    end if;
  elsif p.id is not null then
    v_chapter := p.chapter_id;
    v_status := internal.person_effective_status(p);
    v_type := internal.person_effective_member_type(p);
    v_age := internal.person_age(p);
  else
    return 'not_found';
  end if;
  if p_chapter is not null and v_chapter is distinct from p_chapter then
    return 'other_chapter';
  end if;
  if v_status is null or v_status not in ('active', 'pending') then
    return 'inactive';
  end if;
  if v_type = 'parent' then
    return 'parent';
  end if;
  if p_office = 'chairman' then
    return case when v_type = 'advisor' then null else 'not_advisor' end;
  end if;
  if o.age_rule = 'active_member' and v_type <> 'active' then
    return 'not_active_member';
  end if;
  if o.age_rule = 'adult_or_advisor'
     and not (v_type in ('senior', 'advisor') or (v_type = 'active' and coalesce(v_age, 0) >= app.limit('ADULT_AGE'))) then
    return 'not_adult_or_advisor';
  end if;
  return null;
end $$;

-- A holder's names (no contact data): the account's display name, else the registry record's.
create function internal.office_holder_json(p_person uuid, p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'personId', internal.office_person_record(p_person, p_user),
    'userId', internal.office_person_user(p_person, p_user),
    'displayName', coalesce(
      (select internal.loc(m.display_name_en, m.display_name_bg) from public.members m
        where m.user_id = internal.office_person_user(p_person, p_user)),
      (select internal.person_display(p) from public.person_records p where p.id = p_person),
      internal.loc('', '')),
    'hasAccount', internal.office_person_user(p_person, p_user) is not null)
$$;

-- A term as screens show it. p_full adds the basis and who recorded (recorders and admins only).
create function internal.office_term_json(t public.office_terms, p_full boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'id', t.id,
    'chapterId', t.chapter_id,
    'officeCode', t.office_code,
    'state', internal.office_term_state(t, internal.office_today()),
    'holder', internal.office_holder_json(t.person_id, t.user_id),
    'startsOn', t.starts_on,
    'endsOn', t.ends_on,
    'closedOn', t.closed_on,
    'closeReason', t.close_reason,
    'basis', case when p_full then t.basis end,
    'minutesId', case when p_full then t.minutes_id end,
    'recordedBy', case when p_full then
      (select pg_catalog.jsonb_build_object('id', m.user_id, 'displayName', internal.loc(m.display_name_en, m.display_name_bg))
         from public.members m where m.user_id = t.recorded_by) end)
$$;

-- Rule 4, the projection: an open term with a role and an account opens a role row (source office) at the
-- term's scope, and closes the person's manual row of the same role and scope (owner answer 4). Each row
-- opened or closed writes its role.* audit entry (the role_assignments guard). Returns the new row's id,
-- or null when nothing was projected.
create function internal.office_project(t public.office_terms, p_actor uuid, p_system boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_role text := (select o.grants_role from app.offices o where o.code = t.office_code);
  v_level text := case when t.chapter_id is null then 'national' else 'chapter' end;
  v_ids uuid[] := case when t.chapter_id is null then null else array[t.chapter_id] end;
  v_member public.members%rowtype;
  v_ra public.role_assignments%rowtype;
  r public.role_assignments%rowtype;
begin
  if v_role is null or t.user_id is null or t.closed_on is not null then
    return null;
  end if;
  select * into v_member from public.members m where m.user_id = t.user_id;
  if not found or v_member.member_type = 'parent' then
    return null;
  end if;
  select * into v_ra from public.role_assignments ra
   where ra.office_term_id = t.id and ra.ended_at is null;
  if found then
    return v_ra.id;
  end if;
  for r in
    select * from public.role_assignments ra
     where ra.user_id = t.user_id and ra.role = v_role and ra.source = 'manual' and ra.ended_at is null
       and ra.chapter_ids is not distinct from v_ids
     for update
  loop
    update public.role_assignments
       set ended_at = internal.now(), ended_by = case when p_system then null else p_actor end,
           ended_reason = 'office'
     where id = r.id;
    perform internal.audit_append('role.removed', 'role_assignment', t.user_id::text, v_member.chapter_id, t.user_id,
      'governanceDb.audit.manualRoleReplaced', '{}'::jsonb,
      pg_catalog.jsonb_build_object('assignmentId', r.id, 'role', v_role, 'scopeLevel', r.scope_level,
                                    'chapterIds', pg_catalog.to_jsonb(r.chapter_ids), 'source', 'manual',
                                    'officeTermId', t.id),
      p_actor, p_system);
  end loop;
  begin
    insert into public.role_assignments (user_id, role, scope_level, chapter_ids, source, assigned_by, reason, office_term_id)
    values (t.user_id, v_role, v_level, v_ids, 'office', case when p_system then null else p_actor end, 'office:' || t.basis, t.id)
    returning * into v_ra;
  exception when unique_violation then
    -- another open office row of the same role and scope (the same person holds the office twice): keep it
    return null;
  end;
  perform internal.audit_append('role.assigned', 'role_assignment', t.user_id::text, v_member.chapter_id, t.user_id,
    'governanceDb.audit.roleFromOffice', '{}'::jsonb,
    pg_catalog.jsonb_build_object('assignmentId', v_ra.id, 'role', v_role, 'scopeLevel', v_level,
                                  'chapterIds', pg_catalog.to_jsonb(v_ids), 'source', 'office', 'officeTermId', t.id),
    p_actor, p_system);
  return v_ra.id;
end $$;

-- Ends the role row a term projected (when the term closes), with its role.removed entry.
create function internal.office_unproject(t public.office_terms, p_actor uuid, p_system boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_ra public.role_assignments%rowtype;
  v_chapter uuid;
begin
  select * into v_ra from public.role_assignments ra
   where ra.office_term_id = t.id and ra.ended_at is null for update;
  if not found then
    return null;
  end if;
  update public.role_assignments
     set ended_at = internal.now(), ended_by = case when p_system then null else p_actor end,
         ended_reason = 'office:' || coalesce(t.close_reason, 'closed')
   where id = v_ra.id;
  select m.chapter_id into v_chapter from public.members m where m.user_id = v_ra.user_id;
  perform internal.audit_append('role.removed', 'role_assignment', v_ra.user_id::text, v_chapter, v_ra.user_id,
    'governanceDb.audit.roleEndedWithOffice', '{}'::jsonb,
    pg_catalog.jsonb_build_object('assignmentId', v_ra.id, 'role', v_ra.role, 'scopeLevel', v_ra.scope_level,
                                  'chapterIds', pg_catalog.to_jsonb(v_ra.chapter_ids), 'source', 'office',
                                  'officeTermId', t.id),
    p_actor, p_system);
  return v_ra.id;
end $$;

-- The open Chairmen of a chapter (by role, any source), for notifications and reviews.
create function internal.chapter_chairmen(p_chapter uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct ra.user_id order by ra.user_id), '{}'::uuid[])
    from public.role_assignments ra
    join public.members m on m.user_id = ra.user_id and m.status = 'active'
   where ra.role = 'ch_chairman' and ra.ended_at is null and p_chapter = any (ra.chapter_ids)
$$;

revoke all on function internal.office_today(), internal.office_term_end(date),
  internal.office_term_state(public.office_terms, date), internal.office_holds_role(uuid, text, uuid),
  internal.office_capacities(uuid, uuid), internal.office_is_sysadmin(uuid), internal.governance_is_admin(uuid),
  internal.office_target(uuid), internal.office_is_self(uuid, uuid, uuid), internal.office_person_user(uuid, uuid),
  internal.office_person_record(uuid, uuid),
  internal.office_minutes_decide(uuid, uuid, text, uuid, uuid, text[]),
  internal.can_record_office(uuid, text, uuid, uuid, uuid, text, uuid, boolean),
  internal.office_person_ok(text, uuid, uuid, uuid), internal.office_holder_json(uuid, uuid),
  internal.office_term_json(public.office_terms, boolean),
  internal.office_project(public.office_terms, uuid, boolean),
  internal.office_unproject(public.office_terms, uuid, boolean), internal.chapter_chairmen(uuid)
  from public, anon, authenticated;
