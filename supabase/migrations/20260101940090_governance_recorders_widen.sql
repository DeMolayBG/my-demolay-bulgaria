-- Chapter governance, owner follow-ups of 2026-12-28 (DECISIONS, "2026-12-28: M2e owner follow-ups (owner)"): every
-- chapter office is recorded by any of five officers while they hold the office: the Chapter Chairman ('chairman'), the
-- Master Councilor ('mc'), the Scribe ('scribe'), the Senior Councilor ('sc') and the Junior Councilor ('jc'); the
-- sysadmin and the Scribe's path from minutes ('scribe_from_minutes') stay. The advisory row (the Chairman) and the
-- national row (the National Master Councillor) stay with the sysadmin. The applied migrations 20260101940010 to
-- 940040 are not edited; this file replaces the check on app.offices.recorded_by, the catalogue rows,
-- internal.office_capacities, internal.can_record_office and public.end_office.

-- Old body: check (cardinality(recorded_by) > 0 and recorded_by <@ array['scribe_from_minutes', 'mc', 'chairman', 'sysadmin'])
alter table app.offices drop constraint offices_recorded_by_check;
alter table app.offices add constraint offices_recorded_by_check
  check (cardinality(recorded_by) > 0
         and recorded_by <@ array['scribe_from_minutes', 'mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin']);

-- The rows between the markers are read by apps/member/src/domain/offices.catalogue.test.ts.
-- offices-recorders:begin
update app.offices o set recorded_by = v.recorded_by
  from (values
    ('mc', array['scribe_from_minutes', 'mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin']),
    ('sentinel', array['mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin']),
    ('sc', array['scribe_from_minutes', 'mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin']),
    ('standard_bearer', array['mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin']),
    ('jc', array['scribe_from_minutes', 'mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin']),
    ('almoner', array['mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin']),
    ('treasurer', array['mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin']),
    ('orator', array['mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin']),
    ('scribe', array['mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin']),
    ('preceptor_1', array['mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin']),
    ('preceptor_2', array['mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin']),
    ('preceptor_3', array['mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin']),
    ('preceptor_4', array['mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin']),
    ('preceptor_5', array['mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin']),
    ('preceptor_6', array['mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin']),
    ('preceptor_7', array['mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin']),
    ('chaplain', array['mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin']),
    ('senior_deacon', array['mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin']),
    ('junior_deacon', array['mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin']),
    ('senior_steward', array['mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin']),
    ('junior_steward', array['mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin']),
    ('marshal', array['mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin']),
    ('organist', array['mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin'])
  ) as v(code, recorded_by)
 where o.code = v.code and o.level = 'chapter';
-- offices-recorders:end

do $$
begin
  if exists (select 1 from app.offices where level = 'chapter'
              and not (recorded_by @> array['mc', 'chairman', 'scribe', 'sc', 'jc'])) then
    raise exception 'every chapter office must be recordable by the five chapter recorders';
  end if;
  if exists (select 1 from app.offices where level <> 'chapter' and recorded_by <> array['sysadmin']) then
    raise exception 'the advisory and national offices stay with the sysadmin';
  end if;
end $$;

-- Does the user hold an open term of the office at the chapter (an active member)?
create function internal.office_holds_term(p_uid uuid, p_office text, p_chapter uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_uid is not null and exists (
    select 1 from public.office_terms t
      join public.members m on m.user_id = t.user_id and m.status = 'active'
     where t.user_id = p_uid and t.office_code = p_office and t.chapter_id = p_chapter and t.closed_on is null
       and t.starts_on <= internal.office_today())
$$;

-- The capacities in which the actor records offices at the chapter, from a role or an open office term:
-- mc, chairman, scribe (and scribe_from_minutes), sc, jc.
create or replace function internal.office_capacities(p_actor uuid, p_chapter uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select array_remove(array[
    case when internal.office_holds_role(p_actor, 'ch_mc', p_chapter) or internal.office_holds_term(p_actor, 'mc', p_chapter) then 'mc' end,
    case when internal.office_holds_role(p_actor, 'ch_chairman', p_chapter) then 'chairman' end,
    case when internal.office_holds_role(p_actor, 'ch_sec', p_chapter) or internal.office_holds_term(p_actor, 'scribe', p_chapter) then 'scribe_from_minutes' end,
    case when internal.office_holds_role(p_actor, 'ch_sec', p_chapter) or internal.office_holds_term(p_actor, 'scribe', p_chapter) then 'scribe' end,
    case when internal.office_holds_role(p_actor, 'ch_sc', p_chapter) or internal.office_holds_term(p_actor, 'sc', p_chapter) then 'sc' end,
    case when internal.office_holds_role(p_actor, 'ch_jc', p_chapter) or internal.office_holds_term(p_actor, 'jc', p_chapter) then 'jc' end], null)
$$;

-- Rule 1, the recorder rule, as in 20260101940030 with two changes: a holder of a recording office at the chapter has
-- the right there even without the office.record grant of a role (the Senior and Junior Councilor recorded through
-- their term), and the minutes decision kind follows the office (an elected office needs an 'elected' decision, any
-- other an 'appointed' one) instead of the capacity, so every recorder uses the same approved minutes.
create or replace function internal.can_record_office(
  p_actor uuid, p_office text, p_chapter uuid, p_person uuid, p_user uuid, p_basis text, p_minutes uuid,
  p_via_gap boolean default false) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  o app.offices%rowtype;
  v_caps text[];
  v_user uuid := internal.office_person_user(p_person, p_user);
  v_person uuid := internal.office_person_record(p_person, p_user);
begin
  select * into o from app.offices x where x.code = p_office;
  if not found then
    return 'office_not_recordable';
  end if;
  v_caps := case when p_chapter is null then '{}'::text[] else internal.office_capacities(p_actor, p_chapter) end;
  if not internal.can_for(p_actor, 'office.record', internal.office_target(p_chapter), internal.now())
     and cardinality(v_caps) = 0 then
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
  if not internal.office_minutes_decide(p_minutes, p_chapter, p_office, v_person, v_user,
                                        array[case when o.elected then 'elected' else 'appointed' end]) then
    return 'minutes_required';
  end if;
  return null;
end $$;

-- Rule 5, as in 20260101940040, for the five recorders: the Chairman, the MC, the Scribe, the SC and the JC end any
-- chapter office (the Chairman also for 317.9); the Scribe's path from minutes stays for the elected offices.
create or replace function public.end_office(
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
  -- a holder of a recording office at the chapter (a term, not only a role) has the right there
  if not internal.can_for(v_uid, 'office.record', internal.office_target(t.chapter_id), internal.now())
     and (t.chapter_id is null or cardinality(internal.office_capacities(v_uid, t.chapter_id)) = 0) then
    perform internal.raise_forbidden('dbCore.errors.forbidden',
      case when internal.can_for(v_uid, 'office.record', '{}'::jsonb, internal.now()) then 'scope_not_covered' else 'missing_permission' end);
  end if;
  if internal.office_is_sysadmin(v_uid) then
    v_ok := true;
  elsif t.chapter_id is not null and o.recorded_by <> array['sysadmin'] then
    v_caps := internal.office_capacities(v_uid, t.chapter_id);
    if ('chairman' = any (v_caps) and ('chairman' = any (o.recorded_by) or p_reason = 'vacated_absence'))
       or (pg_catalog.array_remove(pg_catalog.array_remove(v_caps, 'scribe_from_minutes'), 'chairman') && o.recorded_by) then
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

revoke all on function internal.office_holds_term(uuid, text, uuid), internal.office_capacities(uuid, uuid),
  internal.can_record_office(uuid, text, uuid, uuid, uuid, text, uuid, boolean)
  from public, anon, authenticated;
revoke all on function public.end_office(uuid, text, text, uuid, uuid) from public, anon;
grant execute on function public.end_office(uuid, text, text, uuid, uuid) to authenticated;
