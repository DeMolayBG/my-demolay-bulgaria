-- M2h.4: the ballot link to M2e's minutes and the initiation into M2d's registry.
--
-- application_record_ballot: the Chairman picks approved minutes of the same chapter; SQL finds the candidate in that
-- minutes' ballot (public.minutes_ballot, reading 'vote') by the normalised full name of the application (case,
-- spaces, the Latin or the Cyrillic name set) and reads the result from there. The result is never typed.
-- application_initiate: creates the person (person_records, source 'application', no DeM ID; person_restricted with
-- the belief answer, the sponsors and the parents' status), then scrubs the application in the same transaction.

-- Lower case, single spaces, no dots or commas: the form of a name the ballot is matched on.
create function internal.apply_norm_name(p_name text) returns text
language sql immutable set search_path = '' as $$
  select nullif(pg_catalog.btrim(pg_catalog.regexp_replace(pg_catalog.lower(pg_catalog.translate(coalesce(p_name, ''), '.,', '  ')), '\s+', ' ', 'g')), '')
$$;

-- The spellings of the application's name the Scribe may have typed: first last, first middle last, last first, in
-- Latin and in Cyrillic.
create function internal.apply_name_forms(a public.membership_applications) returns text[]
language sql immutable set search_path = '' as $$
  select array_remove(array[
    internal.apply_norm_name(a.first_name_en || ' ' || a.last_name_en),
    internal.apply_norm_name(a.first_name_en || ' ' || a.middle_name_en || ' ' || a.last_name_en),
    internal.apply_norm_name(a.last_name_en || ' ' || a.first_name_en),
    internal.apply_norm_name(a.first_name_bg || ' ' || a.last_name_bg),
    internal.apply_norm_name(a.last_name_bg || ' ' || a.first_name_bg)], null)
$$;

create function public.application_record_ballot(p_id uuid, p_minutes_id uuid, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.apply_caller();
  a public.membership_applications;
  m public.chapter_minutes;
  v_result text;
begin
  a := internal.apply_load(v_uid, p_id, true);
  if internal.audit_replay(v_uid, p_request_id, 'application.ballot_recorded') then
    return internal.application_detail_json(a, v_uid, false);
  end if;
  if not internal.can_for(v_uid, 'minutes.ballot.read', internal.apply_target(a.chapter_id), internal.now()) then
    perform internal.raise_forbidden('applyDb.errors.forbidden', 'missing_permission');
  end if;
  if a.status not in ('ready_for_ballot', 'deferred') then
    perform internal.raise_conflict('applyDb.errors.wrongStatus');
  end if;
  select * into m from public.chapter_minutes x where x.id = p_minutes_id;
  if m.id is null or m.chapter_id <> a.chapter_id or m.status <> 'approved' then
    perform internal.raise_conflict('applyDb.errors.minutesNotApproved');
  end if;
  select b.result into v_result from public.minutes_ballot b
   where b.minutes_id = m.id and b.reading = 'vote'
     and internal.apply_norm_name(b.candidate_name) = any (internal.apply_name_forms(a))
   order by b.id limit 1;
  if v_result is null then
    perform internal.raise_conflict('applyDb.errors.notInMinutes');
  end if;
  update public.membership_applications
     set ballot_minutes_id = m.id, ballot_result = v_result, status = v_result, decided_by = v_uid, decided_at = internal.now(),
         purge_after = case when v_result = 'rejected'
                            then (internal.apply_today() + pg_catalog.make_interval(months => app.limit('APPLICATION_RETENTION_MONTHS')))::date
                            else null end
   where id = a.id returning * into a;
  perform internal.audit_append('application.ballot_recorded', 'application', a.id::text, a.chapter_id, null,
    'messages.audit.applicationBallotRecorded', '{}'::jsonb,
    pg_catalog.jsonb_build_object('applicationId', a.id, 'minutesId', m.id, 'result', v_result), v_uid, false, p_request_id);
  return internal.application_detail_json(a, v_uid, false);
end $$;

create function public.application_initiate(p_id uuid, p_on date, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.apply_caller();
  a public.membership_applications;
  r public.application_restricted;
  v_ballot_on date;
  v_person uuid;
begin
  a := internal.apply_load(v_uid, p_id, true);
  if internal.audit_replay(v_uid, p_request_id, 'application.initiated') then
    return pg_catalog.jsonb_build_object('application', internal.application_detail_json(a, v_uid, false), 'personId', a.person_id);
  end if;
  if a.status <> 'elected' then
    perform internal.raise_conflict('applyDb.errors.wrongStatus');
  end if;
  select m.meeting_date into v_ballot_on from public.chapter_minutes m where m.id = a.ballot_minutes_id;
  if p_on is null or p_on > internal.apply_today() or (v_ballot_on is not null and p_on < v_ballot_on) then
    perform internal.raise_validation('applyDb.errors.initiateDate', '{"on":"applyDb.errors.initiateDate"}'::jsonb);
  end if;
  if a.email is not null and exists (select 1 from public.person_records p
                                      where p.email = a.email and p.birth_date is not distinct from a.birth_date) then
    perform internal.raise_conflict('applyDb.errors.duplicatePerson');
  end if;
  select * into r from public.application_restricted x where x.application_id = a.id;

  insert into public.person_records (import_key, first_name_en, last_name_en, middle_name_en, first_name_bg, last_name_bg,
                                     member_type, chapter_id, birth_date, birth_date_self_declared, email, phone,
                                     address_line, city, postal_code, source)
  values ('application-' || a.id, a.first_name_en, a.last_name_en, a.middle_name_en, a.first_name_bg, a.last_name_bg,
          'active', a.chapter_id, a.birth_date, false, a.email, a.phone, a.address_line, a.city, a.postal_code, 'application')
  returning id into v_person;
  insert into public.person_restricted (person_id, belief_answer, is_mason, sponsor_names, sponsor_lodge, sponsor_lodge_town,
                                        parent1_name, parent1_status, parent2_name, parent2_status)
  values (v_person, r.belief_answer,
          -- a Masonic family link, from the parents' status and the relatives listed
          case when r.application_id is null then null
               else coalesce(r.parent1_status in ('mason', 'both'), false) or coalesce(r.parent2_status in ('mason', 'both'), false)
                    or pg_catalog.jsonb_array_length(r.masonic_relatives) > 0 end,
          r.sponsor_names, r.sponsor_lodge, r.sponsor_lodge_town, a.parent1_name, r.parent1_status, a.parent2_name, r.parent2_status);

  perform internal.apply_scrub(a.id);
  update public.membership_applications
     set status = 'initiated', initiated_on = p_on, person_id = v_person,
         purge_after = (p_on + pg_catalog.make_interval(months => app.limit('APPLICATION_RETENTION_MONTHS')))::date
   where id = a.id returning * into a;

  perform internal.notify_users(internal.audience_with_permission('system.manage', null), 'approvals',
    'applyDb.notifications.initiated', '{}'::jsonb,
    pg_catalog.jsonb_build_object('to', '/admin/people', 'entityType', 'person', 'entityId', v_person), v_uid);
  perform internal.audit_append('application.initiated', 'application', a.id::text, a.chapter_id, null,
    'messages.audit.applicationInitiated', '{}'::jsonb,
    pg_catalog.jsonb_build_object('applicationId', a.id, 'personId', v_person), v_uid, false, p_request_id);
  return pg_catalog.jsonb_build_object('application', internal.application_detail_json(a, v_uid, false), 'personId', v_person);
end $$;

revoke all on function internal.apply_norm_name(text), internal.apply_name_forms(public.membership_applications)
  from public, anon, authenticated;
revoke all on function public.application_record_ballot(uuid, uuid, uuid), public.application_initiate(uuid, date, uuid)
  from public, anon;
grant execute on function public.application_record_ballot(uuid, uuid, uuid), public.application_initiate(uuid, date, uuid)
  to authenticated;
