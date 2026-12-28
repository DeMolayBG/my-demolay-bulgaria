-- Chapter governance, owner follow-up of 2026-12-28: the Chapter Chairman and the Master Councilor may both record
-- every chapter office, not only the Scribe and the Treasurer (Chairman) or the appointed offices (MC). The
-- catalogue keeps each office's existing recorders and adds 'mc' and 'chairman' to every level = 'chapter' row;
-- the advisory row (the Chairman) and the national row (the National Master Councillor) stay with the sysadmin.
-- The applied catalogue migration (20260101940010) is not edited.
--
-- The rows between the markers are read by apps/member/src/domain/offices.catalogue.test.ts.
-- offices-recorders:begin
update app.offices o set recorded_by = v.recorded_by
  from (values
    ('mc', array['scribe_from_minutes', 'mc', 'chairman', 'sysadmin']),
    ('sentinel', array['mc', 'chairman', 'sysadmin']),
    ('sc', array['scribe_from_minutes', 'mc', 'chairman', 'sysadmin']),
    ('standard_bearer', array['mc', 'chairman', 'sysadmin']),
    ('jc', array['scribe_from_minutes', 'mc', 'chairman', 'sysadmin']),
    ('almoner', array['mc', 'chairman', 'sysadmin']),
    ('treasurer', array['mc', 'chairman', 'sysadmin']),
    ('orator', array['mc', 'chairman', 'sysadmin']),
    ('scribe', array['mc', 'chairman', 'sysadmin']),
    ('preceptor_1', array['mc', 'chairman', 'sysadmin']),
    ('preceptor_2', array['mc', 'chairman', 'sysadmin']),
    ('preceptor_3', array['mc', 'chairman', 'sysadmin']),
    ('preceptor_4', array['mc', 'chairman', 'sysadmin']),
    ('preceptor_5', array['mc', 'chairman', 'sysadmin']),
    ('preceptor_6', array['mc', 'chairman', 'sysadmin']),
    ('preceptor_7', array['mc', 'chairman', 'sysadmin']),
    ('chaplain', array['mc', 'chairman', 'sysadmin']),
    ('senior_deacon', array['mc', 'chairman', 'sysadmin']),
    ('junior_deacon', array['mc', 'chairman', 'sysadmin']),
    ('senior_steward', array['mc', 'chairman', 'sysadmin']),
    ('junior_steward', array['mc', 'chairman', 'sysadmin']),
    ('marshal', array['mc', 'chairman', 'sysadmin']),
    ('organist', array['mc', 'chairman', 'sysadmin'])
  ) as v(code, recorded_by)
 where o.code = v.code and o.level = 'chapter';
-- offices-recorders:end

do $$
begin
  if exists (select 1 from app.offices where level = 'chapter' and not (recorded_by @> array['mc', 'chairman'])) then
    raise exception 'every chapter office must be recordable by the MC and the Chairman';
  end if;
  if exists (select 1 from app.offices where level <> 'chapter' and recorded_by <> array['sysadmin']) then
    raise exception 'the advisory and national offices stay with the sysadmin';
  end if;
end $$;

-- Rule 1, the recorder rule, as in 20260101940030 except the minutes decision kind: it now follows the office
-- (an elected office needs an 'elected' decision, any other an 'appointed' one) instead of the capacity, so the
-- MC and the Chairman record the elected MC, SC and JC from the same approved minutes the Scribe uses.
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
  if not internal.office_minutes_decide(p_minutes, p_chapter, p_office, v_person, v_user,
                                        array[case when o.elected then 'elected' else 'appointed' end]) then
    return 'minutes_required';
  end if;
  return null;
end $$;

revoke all on function internal.can_record_office(uuid, text, uuid, uuid, uuid, text, uuid, boolean) from public, anon, authenticated;
