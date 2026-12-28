-- M2e.1 governance: the office RPCs. record_office, end_office, correct_office_term, list_office_terms and
-- chapter_officers. Order in every write: identity, validation, lock, authorise, write, audit, notify.
-- Refusals of the recorder rule are PT403 dbCore.errors.forbidden with the reason as the hint.

-- The write core of record_office, shared with the gap-answer path (answer_chapter_setup and
-- review_chapter_setup, basis gap_answer). The caller has checked identity and input.
create function internal.office_record_core(
  p_actor uuid, p_office text, p_chapter uuid, p_person uuid, p_user uuid, p_starts_on date, p_basis text,
  p_minutes uuid, p_gap_answer uuid, p_reason text, p_request_id uuid, p_via_gap boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_denied text;
  v_ineligible text;
  v_user uuid := internal.office_person_user(p_person, p_user);
  v_person uuid := internal.office_person_record(p_person, p_user);
  v_old public.office_terms%rowtype;
  v_new public.office_terms%rowtype;
  v_id uuid := extensions.gen_random_uuid();
  v_today date := internal.office_today();
  v_role uuid;
  v_closed_manual uuid[];
  v_member_chapter uuid;
begin
  -- lock: one writer per chapter and office
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('office:' || coalesce(p_chapter::text, 'national') || ':' || p_office));
  -- authorise (rule 1), then eligibility (rule 2)
  v_denied := internal.can_record_office(p_actor, p_office, p_chapter, v_person, v_user, p_basis, p_minutes, p_via_gap);
  if v_denied is not null then
    perform internal.raise_forbidden('dbCore.errors.forbidden', v_denied);
  end if;
  v_ineligible := internal.office_person_ok(p_office, p_chapter, v_person, v_user);
  if v_ineligible = 'not_found' then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if v_ineligible is not null then
    perform internal.raise_validation('governanceDb.errors.ineligible',
      pg_catalog.jsonb_build_object('person', 'governanceDb.errors.ineligible', 'reason', v_ineligible));
  end if;
  -- one open MC term per person anywhere (317.2(b)); a re-election in the same chapter closes the old term
  if p_office = 'mc' and exists (
       select 1 from public.office_terms t
        where t.office_code = 'mc' and t.closed_on is null and t.chapter_id is distinct from p_chapter
          and ((v_person is not null and t.person_id = v_person) or (v_user is not null and t.user_id = v_user))) then
    perform internal.raise_conflict('governanceDb.errors.mcElsewhere');
  end if;
  -- rule 3, succession: close the open term of the office (another holder, or the same one re-elected)
  select * into v_old from public.office_terms t
   where t.office_code = p_office and t.closed_on is null and t.chapter_id is not distinct from p_chapter
   for update;
  if found then
    update public.office_terms
       set closed_on = greatest(p_starts_on - 1, v_today, v_old.starts_on - 1),
           close_reason = 'succeeded', closed_by = p_actor, change_id = v_id
     where id = v_old.id
    returning * into v_old;
    perform internal.office_unproject(v_old, p_actor, false);
  end if;
  insert into public.office_terms (id, chapter_id, office_code, person_id, user_id, starts_on, ends_on, basis,
                                   minutes_id, gap_answer_id, recorded_by, reason, change_id)
  values (v_id, p_chapter, p_office, v_person, v_user, p_starts_on, internal.office_term_end(p_starts_on), p_basis,
          p_minutes, p_gap_answer, p_actor, nullif(btrim(coalesce(p_reason, '')), ''), v_id)
  returning * into v_new;
  -- rule 4: the projection (closes a matching manual row first)
  select coalesce(array_agg(ra.id), '{}'::uuid[]) into v_closed_manual
    from public.role_assignments ra
   where v_user is not null and ra.user_id = v_user and ra.source = 'manual' and ra.ended_at is null
     and ra.role = (select o.grants_role from app.offices o where o.code = p_office)
     and ra.chapter_ids is not distinct from (case when p_chapter is null then null else array[p_chapter] end);
  v_role := internal.office_project(v_new, p_actor, false);
  if v_role is null then
    v_closed_manual := '{}'::uuid[];
  end if;
  -- rule 11: one office_term entry (ids, code, basis and dates only) and the person's notification
  select m.chapter_id into v_member_chapter from public.members m where m.user_id = v_user;
  perform internal.audit_append('office.recorded', 'office_term', v_id::text, coalesce(p_chapter, v_member_chapter), v_user,
    'governanceDb.audit.officeRecorded', '{}'::jsonb,
    pg_catalog.jsonb_build_object('termId', v_id, 'officeCode', p_office, 'chapterId', p_chapter, 'personId', v_person,
                                  'userId', v_user, 'basis', p_basis, 'minutesId', p_minutes, 'gapAnswerId', p_gap_answer,
                                  'startsOn', p_starts_on, 'endsOn', v_new.ends_on, 'succeededTermId', v_old.id,
                                  'roleAssignmentId', v_role),
    p_actor, false, p_request_id);
  if v_user is not null then
    perform internal.notify_users(array[v_user], 'chapter', 'governanceDb.notifications.officeRecorded', '{}'::jsonb,
      pg_catalog.jsonb_build_object('to', '/chapter/offices', 'entityType', 'office_term', 'entityId', v_id), p_actor);
  end if;
  return pg_catalog.jsonb_build_object(
    'term', internal.office_term_json(v_new, true),
    'closedTermId', v_old.id,
    'projectedRole', case when v_role is null then null else (select o.grants_role from app.offices o where o.code = p_office) end,
    'closedManualRoleIds', pg_catalog.to_jsonb(v_closed_manual));
end $$;

-- Validates the shared input of record_office. Raises PT422 with field keys.
create function internal.office_validate_input(p_office text, p_chapter uuid, p_person uuid, p_user uuid, p_starts_on date)
returns void
language plpgsql stable security definer set search_path = '' as $$
declare
  v_today date := internal.office_today();
begin
  if p_office is null or not exists (select 1 from app.offices o where o.code = p_office) then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('officeCode', 'invalid'));
  end if;
  if (p_office = 'nat_mc') <> (p_chapter is null) then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('chapterId', 'invalid'));
  end if;
  if p_chapter is not null and not exists (select 1 from public.chapters c where c.id = p_chapter and c.kind = 'chapter') then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if p_person is null and p_user is null then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('person', 'required'));
  end if;
  if p_starts_on is null or p_starts_on < v_today - 730 or p_starts_on > v_today + 366 then
    perform internal.raise_validation('governanceDb.errors.startDate', pg_catalog.jsonb_build_object('startsOn', 'governanceDb.errors.startDate'));
  end if;
end $$;

create function public.record_office(
  p_chapter uuid, p_office text, p_person uuid, p_user uuid, p_starts_on date, p_basis text,
  p_minutes uuid default null, p_reason text default null, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  v_term public.office_terms%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  -- 0 identity and idempotency
  v_uid := internal.admin_caller();
  if internal.audit_replay(v_uid, p_request_id, 'office.recorded') then
    select t.* into v_term from public.office_terms t
      join public.audit_log a on a.entity_id = t.id::text
     where a.actor_id = v_uid and a.request_id = p_request_id;
    return pg_catalog.jsonb_build_object('term', internal.office_term_json(v_term, true), 'closedTermId', null,
      'projectedRole', null, 'closedManualRoleIds', '[]'::jsonb);
  end if;
  -- 1 validate input
  perform internal.office_validate_input(p_office, p_chapter, p_person, p_user, p_starts_on);
  if p_basis is null or p_basis not in ('minutes', 'admin') then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('basis', 'invalid'));
  end if;
  if p_basis = 'minutes' and p_minutes is null then
    perform internal.raise_validation('governanceDb.errors.minutesRequired', pg_catalog.jsonb_build_object('minutesId', 'governanceDb.errors.minutesRequired'));
  end if;
  if p_basis = 'admin' and char_length(v_reason) < app.limit('MIN_REASON_LENGTH') then
    perform internal.raise_validation('validation.tooShort', pg_catalog.jsonb_build_object('reason', pg_catalog.jsonb_build_object('count', app.limit('MIN_REASON_LENGTH'))));
  end if;
  if char_length(v_reason) > 500 then
    perform internal.raise_validation('validation.tooLong', pg_catalog.jsonb_build_object('reason', pg_catalog.jsonb_build_object('count', 500)));
  end if;
  -- 2 to 7 in the core
  return internal.office_record_core(v_uid, p_office, p_chapter, p_person, p_user, p_starts_on, p_basis,
    case when p_basis = 'minutes' then p_minutes end, null, case when p_basis = 'admin' then v_reason end,
    p_request_id, false);
end $$;

-- Rule 5: end_office closes the term with a reason and ends the projected role. The Chairman ends the Scribe
-- and the Treasurer, the MC his appointees, the Scribe an elected office only from approved minutes recording
-- the resignation or vacancy, the Chairman any chapter office for 317.9 (vacated_absence), the sysadmin any.
create function public.end_office(
  p_term uuid, p_reason text, p_note text default null, p_minutes uuid default null, p_request_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  v_note text := btrim(coalesce(p_note, ''));
  t public.office_terms%rowtype;
  o app.offices%rowtype;
  v_caps text[];
  v_ok boolean := false;
  v_chapter uuid;
begin
  v_uid := internal.admin_caller();
  if internal.audit_replay(v_uid, p_request_id, 'office.ended') then
    select * into t from public.office_terms x where x.id = p_term;
    return internal.office_term_json(t, true);
  end if;
  if p_reason is null or p_reason not in ('resigned', 'removed', 'vacated_absence', 'other') then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('reason', 'invalid'));
  end if;
  if p_reason = 'other' and char_length(v_note) < app.limit('MIN_REASON_LENGTH') then
    perform internal.raise_validation('validation.tooShort', pg_catalog.jsonb_build_object('note', pg_catalog.jsonb_build_object('count', app.limit('MIN_REASON_LENGTH'))));
  end if;
  if char_length(v_note) > 500 then
    perform internal.raise_validation('validation.tooLong', pg_catalog.jsonb_build_object('note', pg_catalog.jsonb_build_object('count', 500)));
  end if;
  select * into t from public.office_terms x where x.id = p_term for update;
  if not found or t.closed_on is not null
     or not internal.can_for(v_uid, 'chapter.read', internal.office_target(t.chapter_id), internal.now()) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  select * into o from app.offices x where x.code = t.office_code;
  if not internal.can_for(v_uid, 'office.record', internal.office_target(t.chapter_id), internal.now()) then
    perform internal.raise_forbidden('dbCore.errors.forbidden',
      case when internal.can_for(v_uid, 'office.record', '{}'::jsonb, internal.now()) then 'scope_not_covered' else 'missing_permission' end);
  end if;
  if internal.office_is_sysadmin(v_uid) then
    v_ok := true;
  elsif t.chapter_id is not null and o.recorded_by <> array['sysadmin'] then
    v_caps := internal.office_capacities(v_uid, t.chapter_id);
    if ('chairman' = any (v_caps) and ('chairman' = any (o.recorded_by) or p_reason = 'vacated_absence'))
       or ('mc' = any (v_caps) and 'mc' = any (o.recorded_by)) then
      v_ok := true;
    elsif 'scribe_from_minutes' = any (v_caps) and 'scribe_from_minutes' = any (o.recorded_by) then
      if not internal.office_minutes_decide(p_minutes, t.chapter_id, t.office_code, t.person_id, t.user_id,
                                            array['resigned', 'vacated']) then
        perform internal.raise_forbidden('dbCore.errors.forbidden', 'minutes_required');
      end if;
      v_ok := true;
    end if;
  end if;
  if not v_ok then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'office_not_recordable');
  end if;
  if o.grants_role is not null and not internal.office_is_sysadmin(v_uid)
     and internal.office_is_self(v_uid, t.person_id, t.user_id) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'self_action');
  end if;
  update public.office_terms
     set closed_on = greatest(internal.office_today(), starts_on - 1), close_reason = p_reason, closed_by = v_uid,
         close_note = nullif(v_note, ''), change_id = id
   where id = t.id
  returning * into t;
  perform internal.office_unproject(t, v_uid, false);
  select m.chapter_id into v_chapter from public.members m where m.user_id = t.user_id;
  perform internal.audit_append('office.ended', 'office_term', t.id::text, coalesce(t.chapter_id, v_chapter), t.user_id,
    'governanceDb.audit.officeEnded', '{}'::jsonb,
    pg_catalog.jsonb_build_object('termId', t.id, 'officeCode', t.office_code, 'chapterId', t.chapter_id,
                                  'closeReason', p_reason, 'closedOn', t.closed_on, 'minutesId', p_minutes),
    v_uid, false, p_request_id);
  if t.user_id is not null then
    perform internal.notify_users(array[t.user_id], 'chapter', 'governanceDb.notifications.officeEnded', '{}'::jsonb,
      pg_catalog.jsonb_build_object('to', '/chapter/offices', 'entityType', 'office_term', 'entityId', t.id), v_uid);
  end if;
  return internal.office_term_json(t, true);
end $$;

-- The sysadmin corrects a term's start (the end follows) or its closing date. Closing an open term this way
-- uses the close reason `correction` and ends the projected role.
create function public.correct_office_term(
  p_term uuid, p_starts_on date default null, p_closed_on date default null, p_reason text default null,
  p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  v_reason text := btrim(coalesce(p_reason, ''));
  t public.office_terms%rowtype;
  v_start date;
  v_chapter uuid;
begin
  v_uid := internal.admin_caller();
  if internal.audit_replay(v_uid, p_request_id, 'office.corrected') then
    select * into t from public.office_terms x where x.id = p_term;
    return internal.office_term_json(t, true);
  end if;
  if char_length(v_reason) < app.limit('MIN_REASON_LENGTH') then
    perform internal.raise_validation('validation.tooShort', pg_catalog.jsonb_build_object('reason', pg_catalog.jsonb_build_object('count', app.limit('MIN_REASON_LENGTH'))));
  end if;
  if char_length(v_reason) > 500 then
    perform internal.raise_validation('validation.tooLong', pg_catalog.jsonb_build_object('reason', pg_catalog.jsonb_build_object('count', 500)));
  end if;
  if p_starts_on is null and p_closed_on is null then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('startsOn', 'required'));
  end if;
  select * into t from public.office_terms x where x.id = p_term for update;
  if not found then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if not internal.office_is_sysadmin(v_uid) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  v_start := coalesce(p_starts_on, t.starts_on);
  if p_closed_on is not null and p_closed_on < v_start - 1 then
    perform internal.raise_validation('governanceDb.errors.closedBeforeStart', pg_catalog.jsonb_build_object('closedOn', 'governanceDb.errors.closedBeforeStart'));
  end if;
  update public.office_terms
     set starts_on = v_start, ends_on = internal.office_term_end(v_start),
         closed_on = coalesce(p_closed_on, closed_on),
         close_reason = case when p_closed_on is not null and closed_on is null then 'correction' else close_reason end,
         closed_by = case when p_closed_on is not null and closed_on is null then v_uid else closed_by end,
         close_note = case when p_closed_on is not null and closed_on is null then v_reason else close_note end,
         change_id = id
   where id = t.id
  returning * into t;
  if t.closed_on is not null then
    perform internal.office_unproject(t, v_uid, false);
  end if;
  select m.chapter_id into v_chapter from public.members m where m.user_id = t.user_id;
  perform internal.audit_append('office.corrected', 'office_term', t.id::text, coalesce(t.chapter_id, v_chapter), t.user_id,
    'governanceDb.audit.officeCorrected', '{}'::jsonb,
    pg_catalog.jsonb_build_object('termId', t.id, 'officeCode', t.office_code, 'startsOn', t.starts_on,
                                  'endsOn', t.ends_on, 'closedOn', t.closed_on),
    v_uid, false, p_request_id);
  return internal.office_term_json(t, true);
end $$;

-- Terms of a chapter (or the national office with a null chapter). Open terms to chapter.read; ended terms,
-- the basis and who recorded only to office.record holders at the chapter and the admins.
create function public.list_office_terms(p_chapter uuid, p_office text default null, p_include_ended boolean default false)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.admin_caller();
  v_full boolean;
begin
  if p_chapter is not null and not exists (select 1 from public.chapters c where c.id = p_chapter and c.kind = 'chapter') then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if not internal.can_for(v_uid, 'chapter.read', internal.office_target(p_chapter), internal.now()) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  v_full := internal.can_for(v_uid, 'office.record', internal.office_target(p_chapter), internal.now())
         or internal.governance_is_admin(v_uid);
  return coalesce((
    select pg_catalog.jsonb_agg(internal.office_term_json(t, v_full) order by o.sort_order, t.starts_on desc, t.created_at desc)
      from public.office_terms t
      join app.offices o on o.code = t.office_code
     where t.chapter_id is not distinct from p_chapter
       and (p_office is null or t.office_code = p_office)
       and (t.closed_on is null or (p_include_ended and v_full))), '[]'::jsonb);
end $$;

-- The Offices panel: the 23 chapter offices and the Chairman with their open terms (titles and holders,
-- never contact data), to every chapter.read holder.
create function public.chapter_officers(p_chapter uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.admin_caller();
  v_full boolean;
begin
  if p_chapter is null or not exists (select 1 from public.chapters c where c.id = p_chapter and c.kind = 'chapter') then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if not internal.can_for(v_uid, 'chapter.read', pg_catalog.jsonb_build_object('chapterId', p_chapter), internal.now()) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  v_full := internal.can_for(v_uid, 'office.record', pg_catalog.jsonb_build_object('chapterId', p_chapter), internal.now())
         or internal.governance_is_admin(v_uid);
  return pg_catalog.jsonb_build_object(
    'chapterId', p_chapter,
    'canSeeHistory', v_full,
    'slots', (
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'officeCode', o.code,
               'term', (select internal.office_term_json(t, v_full) from public.office_terms t
                         where t.chapter_id = p_chapter and t.office_code = o.code and t.closed_on is null))
             order by o.sort_order)
        from app.offices o
       where o.level in ('chapter', 'advisory')));
end $$;

revoke all on function
  internal.office_record_core(uuid, text, uuid, uuid, uuid, date, text, uuid, uuid, text, uuid, boolean),
  internal.office_validate_input(text, uuid, uuid, uuid, date)
  from public, anon, authenticated;
revoke all on function
  public.record_office(uuid, text, uuid, uuid, date, text, uuid, text, uuid),
  public.end_office(uuid, text, text, uuid, uuid),
  public.correct_office_term(uuid, date, date, text, uuid),
  public.list_office_terms(uuid, text, boolean),
  public.chapter_officers(uuid)
  from public, anon;
grant execute on function
  public.record_office(uuid, text, uuid, uuid, date, text, uuid, text, uuid),
  public.end_office(uuid, text, text, uuid, uuid),
  public.correct_office_term(uuid, date, date, text, uuid),
  public.list_office_terms(uuid, text, boolean),
  public.chapter_officers(uuid)
  to authenticated;
