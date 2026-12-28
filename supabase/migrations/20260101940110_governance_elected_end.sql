-- Owner decision 2026-12-28 (DECISIONS, "Owner follow-ups: welcome page, install guide, event kinds, engagement rules"):
-- an ELECTED chapter office (Master Councilor, Senior Councilor, Junior Councilor) is ended early only by a system
-- administrator or the Executive Officer (role exec_director; the EO is also a sysadmin today, but the rule names the
-- role so it holds if the two are split). The five recorders (Представител на Обителта, MC, Scribe, SC, JC) still record
-- every chapter office and end the APPOINTED ones. Elected terms still end at term end (the sweep) and through approved
-- minutes: the Scribe's path from minutes that record a resignation or a vacancy ('scribe_from_minutes') stays.
--
--  * internal.office_may_end_elected(uid): a sysadmin (office.record at system scope) or an active holder of an open
--    exec_director assignment.
--  * public.end_office: a `create or replace` copy of its latest body (20260101940090), changed only in the lines marked
--    "owner 12-28". The refusal for a recorder is the existing reason office_not_recordable.

create function internal.office_may_end_elected(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select internal.office_is_sysadmin(p_uid) or internal.office_holds_role(p_uid, 'exec_director', null)
$$;
revoke all on function internal.office_may_end_elected(uuid) from public, anon, authenticated;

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
  v_admin boolean;  -- owner 12-28: a sysadmin or the Executive Officer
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
  v_admin := internal.office_may_end_elected(v_uid);  -- owner 12-28
  -- a holder of a recording office at the chapter (a term, not only a role) has the right there
  if not internal.can_for(v_uid, 'office.record', internal.office_target(t.chapter_id), internal.now())
     and (t.chapter_id is null or cardinality(internal.office_capacities(v_uid, t.chapter_id)) = 0)
     and not (v_admin and o.elected and t.chapter_id is not null) then  -- owner 12-28: the EO ends an elected office
    perform internal.raise_forbidden('dbCore.errors.forbidden',
      case when internal.can_for(v_uid, 'office.record', '{}'::jsonb, internal.now()) then 'scope_not_covered' else 'missing_permission' end);
  end if;
  if internal.office_is_sysadmin(v_uid) then
    v_ok := true;
  -- owner 12-28: an elected chapter office (MC, SC, JC) is ended early only by a sysadmin or the EO, or by the Scribe
  -- from approved minutes that record the resignation or the vacancy; the five recorders no longer end it directly
  elsif o.elected and t.chapter_id is not null then
    if v_admin then
      v_ok := true;
    elsif 'scribe_from_minutes' = any (internal.office_capacities(v_uid, t.chapter_id))
          and 'scribe_from_minutes' = any (o.recorded_by) then
      if not internal.office_minutes_decide(p_minutes, t.chapter_id, t.office_code, t.person_id, t.user_id,
                                            array['resigned', 'vacated']) then
        perform internal.raise_forbidden('dbCore.errors.forbidden', 'minutes_required');
      end if;
      v_ok := true;
    end if;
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
