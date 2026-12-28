-- M2h.4: reading and reviewing applications. The Chapter Chairman (application.review at the chapter) and the system
-- administrators (application.review at system scope) read and act; the holders of person.restricted.read (the
-- Executive Officer, the National Representative, the system administrators) read every chapter's applications and
-- act on none. The Master Councilor, the Scribe and every other member are refused (PT403).
--
-- ApplicationSummary {id, reference, chapterId, chapterName {en,bg}, status, submittedBy, firstNameEn, lastNameEn,
--   firstNameBg, lastNameBg, age, submittedAt, firstReadingOn, secondReadingOn, interviewOn, ballotResult,
--   initiatedOn, scrubbed}
-- ApplicationDetail = summary + {middleNameEn, birthDate, email, phone, addressLine, city, postalCode, schoolName,
--   schoolGrade, interests, howHeard, parents [{name, relation, email, phone}], parentConsent, ballotMinutes
--   {id, number, year, meetingDate} | null, decidedAt, personId, updatedAt, canAct, canReadRestricted,
--   restricted {beliefGiven, sponsorNames, sponsorLodge, sponsorLodgeTown, parentStatuses [p1, p2], relativesCount} | null}
-- The belief text and the relatives' names are never in either: application_restricted_get (person.restricted.read
-- only, audited) returns them. Every detail read that includes the sponsors writes application.restricted_viewed.

create function internal.apply_target(p_chapter uuid) returns jsonb
language sql immutable set search_path = '' as $$
  select pg_catalog.jsonb_build_object('chapterId', p_chapter)
$$;

-- May the user act on the chapter's applications?
create function internal.apply_may_review(p_uid uuid, p_chapter uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_uid is not null and internal.can_for(p_uid, 'application.review', internal.apply_target(p_chapter), internal.now())
$$;

-- May the user read the full restricted part (and so read every chapter's applications)?
create function internal.apply_may_read_restricted(p_uid uuid, p_chapter uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_uid is not null and internal.can_for(p_uid, 'person.restricted.read', internal.apply_target(p_chapter), internal.now())
$$;

-- The signed-in, active caller who holds application.review or person.restricted.read somewhere.
create function internal.apply_caller() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.admin_caller();
begin
  if not internal.can_for(v_uid, 'application.review', '{}'::jsonb, internal.now())
     and not internal.can_for(v_uid, 'person.restricted.read', '{}'::jsonb, internal.now()) then
    perform internal.raise_forbidden('applyDb.errors.forbidden', 'missing_permission');
  end if;
  return v_uid;
end $$;

-- Loads an application the caller may read (p_act: may act on), locking it when acting. PT404 for an unknown id,
-- PT403 scope_not_covered for another chapter's application (the caller holds the permission elsewhere).
create function internal.apply_load(p_uid uuid, p_id uuid, p_act boolean) returns public.membership_applications
language plpgsql security definer set search_path = '' as $$
declare
  a public.membership_applications;
begin
  if p_act then
    select * into a from public.membership_applications x where x.id = p_id for update;
  else
    select * into a from public.membership_applications x where x.id = p_id;
  end if;
  if a.id is null then
    perform internal.raise_not_found('applyDb.errors.notFound');
  end if;
  if p_act then
    if not internal.apply_may_review(p_uid, a.chapter_id) then
      perform internal.raise_forbidden('applyDb.errors.forbidden',
        case when internal.can_for(p_uid, 'application.review', '{}'::jsonb, internal.now()) then 'scope_not_covered'
             else 'missing_permission' end);
    end if;
  elsif not internal.apply_may_review(p_uid, a.chapter_id) and not internal.apply_may_read_restricted(p_uid, a.chapter_id) then
    perform internal.raise_forbidden('applyDb.errors.forbidden', 'scope_not_covered');
  end if;
  return a;
end $$;

create function internal.application_summary_json(a public.membership_applications) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'id', a.id,
    'reference', a.reference,
    'chapterId', a.chapter_id,
    'chapterName', (select internal.loc(c.name_en, c.name_bg) from public.chapters c where c.id = a.chapter_id),
    'status', a.status,
    'submittedBy', a.submitted_by,
    'firstNameEn', a.first_name_en,
    'lastNameEn', a.last_name_en,
    'firstNameBg', a.first_name_bg,
    'lastNameBg', a.last_name_bg,
    'age', case when a.birth_date is null then null else internal.apply_age(a.birth_date, internal.apply_today()) end,
    'submittedAt', internal.iso(a.created_at),
    'firstReadingOn', a.first_reading_on,
    'secondReadingOn', a.second_reading_on,
    'interviewOn', a.interview_on,
    'ballotResult', a.ballot_result,
    'initiatedOn', a.initiated_on,
    'scrubbed', a.first_name_en is null)
$$;

-- The detail; p_restricted adds the Chairman's summary of the restricted part (never the belief text or relatives).
create function internal.application_detail_json(a public.membership_applications, p_uid uuid, p_restricted boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select internal.application_summary_json(a) || pg_catalog.jsonb_build_object(
    'middleNameEn', a.middle_name_en,
    'birthDate', a.birth_date,
    'email', a.email,
    'phone', a.phone,
    'addressLine', a.address_line,
    'city', a.city,
    'postalCode', a.postal_code,
    'schoolName', a.school_name,
    'schoolGrade', a.school_grade,
    'interests', a.interests,
    'howHeard', a.how_heard,
    'parents', (select coalesce(pg_catalog.jsonb_agg(p.j order by p.n), '[]'::jsonb) from (values
                  (1, pg_catalog.jsonb_build_object('name', a.parent1_name, 'relation', a.parent1_relation,
                                                    'email', a.parent1_email, 'phone', a.parent1_phone), a.parent1_name),
                  (2, pg_catalog.jsonb_build_object('name', a.parent2_name, 'relation', a.parent2_relation,
                                                    'email', a.parent2_email, 'phone', a.parent2_phone), a.parent2_name)) as p (n, j, nm)
                 where p.nm is not null),
    'parentConsent', a.parent_consent,
    'ballotMinutes', (select pg_catalog.jsonb_build_object('id', m.id, 'number', m.number, 'year', m.year, 'meetingDate', m.meeting_date)
                        from public.chapter_minutes m where m.id = a.ballot_minutes_id),
    'decidedAt', case when a.decided_at is null then null else internal.iso(a.decided_at) end,
    'personId', a.person_id,
    'updatedAt', internal.iso(a.updated_at),
    'canAct', internal.apply_may_review(p_uid, a.chapter_id),
    'canReadRestricted', internal.apply_may_read_restricted(p_uid, a.chapter_id),
    'restricted', case when p_restricted then
                    (select pg_catalog.jsonb_build_object(
                        'beliefGiven', char_length(r.belief_answer) > 0,
                        'sponsorNames', pg_catalog.to_jsonb(r.sponsor_names),
                        'sponsorLodge', r.sponsor_lodge,
                        'sponsorLodgeTown', r.sponsor_lodge_town,
                        'parentStatuses', pg_catalog.jsonb_build_array(r.parent1_status, r.parent2_status),
                        'relativesCount', pg_catalog.jsonb_array_length(r.masonic_relatives))
                       from public.application_restricted r where r.application_id = a.id)
                  end)
$$;

-- Scrubs an application: every name, contact, address, school and parent field nulled, the restricted row deleted.
create function internal.apply_scrub(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.membership_applications set
    first_name_en = null, last_name_en = null, middle_name_en = null, first_name_bg = null, last_name_bg = null,
    birth_date = null, email = null, phone = null, address_line = null, city = null, postal_code = null,
    school_name = null, school_grade = null, interests = null, how_heard = null,
    parent1_name = null, parent1_relation = null, parent1_email = null, parent1_phone = null,
    parent2_name = null, parent2_relation = null, parent2_email = null, parent2_phone = null
   where id = p_id;
  delete from public.application_restricted where application_id = p_id;
end $$;

-- Newest first, at most 100; p_chapter and p_status filter. Readers see only the chapters they may read.
create function public.applications_list(p_chapter uuid default null, p_status text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.apply_caller();
begin
  if p_status is not null and p_status not in ('submitted', 'in_review', 'ready_for_ballot', 'elected', 'deferred',
                                                'rejected', 'initiated', 'withdrawn') then
    perform internal.raise_validation('applyDb.errors.invalidInput', '{"status":"applyDb.errors.invalidInput"}'::jsonb);
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(internal.application_summary_json(x) order by x.created_at desc, x.id)
      from (select a.* from public.membership_applications a
             where (p_chapter is null or a.chapter_id = p_chapter)
               and (p_status is null or a.status = p_status)
               and (internal.apply_may_review(v_uid, a.chapter_id) or internal.apply_may_read_restricted(v_uid, a.chapter_id))
             order by a.created_at desc, a.id
             limit 100) x), '[]'::jsonb);
end $$;

create function public.application_get(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.apply_caller();
  a public.membership_applications;
  v_has boolean;
begin
  a := internal.apply_load(v_uid, p_id, false);
  v_has := exists (select 1 from public.application_restricted r where r.application_id = a.id);
  if v_has then
    perform internal.audit_append('application.restricted_viewed', 'application', a.id::text, a.chapter_id, null,
      'messages.audit.applicationRestrictedViewed', '{}'::jsonb,
      pg_catalog.jsonb_build_object('applicationId', a.id, 'full', false), v_uid, false, null);
  end if;
  return internal.application_detail_json(a, v_uid, v_has);
end $$;

-- The full restricted part: person.restricted.read only (the system administrator, the Executive Officer, the
-- National Representative). Audited on every call.
create function public.application_restricted_get(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.admin_caller();
  a public.membership_applications;
  r public.application_restricted;
begin
  if not internal.can_for(v_uid, 'person.restricted.read', '{}'::jsonb, internal.now()) then
    perform internal.raise_forbidden('applyDb.errors.forbidden', 'missing_permission');
  end if;
  select * into a from public.membership_applications x where x.id = p_id;
  if a.id is null then
    perform internal.raise_not_found('applyDb.errors.notFound');
  end if;
  if not internal.apply_may_read_restricted(v_uid, a.chapter_id) then
    perform internal.raise_forbidden('applyDb.errors.forbidden', 'scope_not_covered');
  end if;
  select * into r from public.application_restricted x where x.application_id = a.id;
  if r.application_id is null then
    perform internal.raise_not_found('applyDb.errors.notFound');
  end if;
  perform internal.audit_append('application.restricted_viewed', 'application', a.id::text, a.chapter_id, null,
    'messages.audit.applicationRestrictedViewed', '{}'::jsonb,
    pg_catalog.jsonb_build_object('applicationId', a.id, 'full', true), v_uid, false, null);
  return pg_catalog.jsonb_build_object(
    'beliefAnswer', r.belief_answer,
    'sponsorNames', pg_catalog.to_jsonb(r.sponsor_names),
    'sponsorLodge', r.sponsor_lodge,
    'sponsorLodgeTown', r.sponsor_lodge_town,
    'parent1Status', r.parent1_status,
    'parent2Status', r.parent2_status,
    'masonicRelatives', r.masonic_relatives);
end $$;

-- Corrects core fields while the application is submitted or in review. Never the birth date (a new application),
-- the belief answer or the sponsors. Audit: field names only.
create function public.application_update(p_id uuid, p_patch jsonb, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.apply_caller();
  a public.membership_applications;
  v_allowed constant text[] := array['firstNameEn', 'middleNameEn', 'lastNameEn', 'firstNameBg', 'lastNameBg', 'email',
    'phone', 'addressLine', 'city', 'postalCode', 'schoolName', 'schoolGrade', 'interests', 'howHeard',
    'parent1Name', 'parent1Relation', 'parent1Email', 'parent1Phone', 'parent2Name', 'parent2Relation', 'parent2Email', 'parent2Phone'];
  v_keys text[];
  v_errors jsonb := '{}'::jsonb;
  k text;
  v text;
begin
  a := internal.apply_load(v_uid, p_id, true);
  if internal.audit_replay(v_uid, p_request_id, 'application.updated') then
    return internal.application_detail_json(a, v_uid, false);
  end if;
  if p_patch is null or pg_catalog.jsonb_typeof(p_patch) <> 'object' then
    perform internal.raise_validation('applyDb.errors.invalidInput', '{}'::jsonb);
  end if;
  select coalesce(array_agg(x order by x), '{}') into v_keys from pg_catalog.jsonb_object_keys(p_patch) x;
  if cardinality(v_keys) = 0 then
    perform internal.raise_validation('applyDb.errors.invalidInput', '{}'::jsonb);
  end if;
  foreach k in array v_keys loop
    if not (k = any (v_allowed)) then
      v_errors := v_errors || pg_catalog.jsonb_build_object(k, 'applyDb.errors.notEditable');
    end if;
  end loop;
  if v_errors <> '{}'::jsonb then
    perform internal.raise_validation('applyDb.errors.notEditable', v_errors);
  end if;
  if a.status not in ('submitted', 'in_review') then
    perform internal.raise_conflict('applyDb.errors.wrongStatus');
  end if;
  foreach k in array v_keys loop
    v := internal.apply_text(p_patch, k);
    if k in ('firstNameEn', 'lastNameEn') and v is null then
      v_errors := v_errors || pg_catalog.jsonb_build_object(k, 'applyDb.errors.nameRequired');
    elsif char_length(coalesce(v, '')) > (case when k in ('addressLine', 'parent1Name', 'parent2Name', 'schoolName', 'howHeard') then 200
                                              when k = 'interests' then 500 when k in ('email', 'parent1Email', 'parent2Email') then 254
                                              when k in ('postalCode') then 20 else 80 end) then
      v_errors := v_errors || pg_catalog.jsonb_build_object(k, 'applyDb.errors.tooLong');
    elsif k in ('email', 'parent1Email', 'parent2Email') and v is not null and v !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      v_errors := v_errors || pg_catalog.jsonb_build_object(k, 'applyDb.errors.emailInvalid');
    end if;
  end loop;
  if v_errors <> '{}'::jsonb then
    perform internal.raise_validation('applyDb.errors.invalidInput', v_errors);
  end if;
  update public.membership_applications set
    first_name_en = case when p_patch ? 'firstNameEn' then internal.apply_text(p_patch, 'firstNameEn') else first_name_en end,
    middle_name_en = case when p_patch ? 'middleNameEn' then internal.apply_text(p_patch, 'middleNameEn') else middle_name_en end,
    last_name_en = case when p_patch ? 'lastNameEn' then internal.apply_text(p_patch, 'lastNameEn') else last_name_en end,
    first_name_bg = case when p_patch ? 'firstNameBg' then internal.apply_text(p_patch, 'firstNameBg') else first_name_bg end,
    last_name_bg = case when p_patch ? 'lastNameBg' then internal.apply_text(p_patch, 'lastNameBg') else last_name_bg end,
    email = case when p_patch ? 'email' then pg_catalog.lower(internal.apply_text(p_patch, 'email'))::extensions.citext else email end,
    phone = case when p_patch ? 'phone' then internal.apply_text(p_patch, 'phone') else phone end,
    address_line = case when p_patch ? 'addressLine' then internal.apply_text(p_patch, 'addressLine') else address_line end,
    city = case when p_patch ? 'city' then internal.apply_text(p_patch, 'city') else city end,
    postal_code = case when p_patch ? 'postalCode' then internal.apply_text(p_patch, 'postalCode') else postal_code end,
    school_name = case when p_patch ? 'schoolName' then internal.apply_text(p_patch, 'schoolName') else school_name end,
    school_grade = case when p_patch ? 'schoolGrade' then internal.apply_text(p_patch, 'schoolGrade') else school_grade end,
    interests = case when p_patch ? 'interests' then internal.apply_text(p_patch, 'interests') else interests end,
    how_heard = case when p_patch ? 'howHeard' then internal.apply_text(p_patch, 'howHeard') else how_heard end,
    parent1_name = case when p_patch ? 'parent1Name' then internal.apply_text(p_patch, 'parent1Name') else parent1_name end,
    parent1_relation = case when p_patch ? 'parent1Relation' then internal.apply_text(p_patch, 'parent1Relation') else parent1_relation end,
    parent1_email = case when p_patch ? 'parent1Email' then pg_catalog.lower(internal.apply_text(p_patch, 'parent1Email'))::extensions.citext else parent1_email end,
    parent1_phone = case when p_patch ? 'parent1Phone' then internal.apply_text(p_patch, 'parent1Phone') else parent1_phone end,
    parent2_name = case when p_patch ? 'parent2Name' then internal.apply_text(p_patch, 'parent2Name') else parent2_name end,
    parent2_relation = case when p_patch ? 'parent2Relation' then internal.apply_text(p_patch, 'parent2Relation') else parent2_relation end,
    parent2_email = case when p_patch ? 'parent2Email' then pg_catalog.lower(internal.apply_text(p_patch, 'parent2Email'))::extensions.citext else parent2_email end,
    parent2_phone = case when p_patch ? 'parent2Phone' then internal.apply_text(p_patch, 'parent2Phone') else parent2_phone end
   where id = a.id
  returning * into a;
  perform internal.audit_append('application.updated', 'application', a.id::text, a.chapter_id, null,
    'messages.audit.applicationUpdated', '{}'::jsonb,
    pg_catalog.jsonb_build_object('applicationId', a.id, 'fields', pg_catalog.to_jsonb(v_keys)), v_uid, false, p_request_id);
  return internal.application_detail_json(a, v_uid, false);
end $$;

-- submitted -> in_review.
create function public.application_start_review(p_id uuid, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.apply_caller();
  a public.membership_applications;
begin
  a := internal.apply_load(v_uid, p_id, true);
  if internal.audit_replay(v_uid, p_request_id, 'application.review_started') then
    return internal.application_detail_json(a, v_uid, false);
  end if;
  if a.status <> 'submitted' then
    perform internal.raise_conflict('applyDb.errors.wrongStatus');
  end if;
  update public.membership_applications set status = 'in_review' where id = a.id returning * into a;
  perform internal.audit_append('application.review_started', 'application', a.id::text, a.chapter_id, null,
    'messages.audit.applicationReviewStarted', '{}'::jsonb, pg_catalog.jsonb_build_object('applicationId', a.id),
    v_uid, false, p_request_id);
  return internal.application_detail_json(a, v_uid, false);
end $$;

-- A reading or the interview, while in review: the second reading needs the first and is not before it; no date more
-- than 60 days ahead and none before the application was submitted.
create function public.application_record_step(p_id uuid, p_step text, p_on date, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.apply_caller();
  a public.membership_applications;
begin
  a := internal.apply_load(v_uid, p_id, true);
  if internal.audit_replay(v_uid, p_request_id, 'application.step_recorded') then
    return internal.application_detail_json(a, v_uid, false);
  end if;
  if p_step is null or p_step not in ('first_reading', 'second_reading', 'interview') then
    perform internal.raise_validation('applyDb.errors.invalidInput', '{"step":"applyDb.errors.invalidInput"}'::jsonb);
  end if;
  if p_on is null then
    perform internal.raise_validation('applyDb.errors.invalidInput', '{"on":"applyDb.errors.dateRequired"}'::jsonb);
  end if;
  if a.status <> 'in_review' then
    perform internal.raise_conflict('applyDb.errors.wrongStatus');
  end if;
  if p_on > internal.apply_today() + 60 then
    perform internal.raise_validation('applyDb.errors.stepFuture', '{"on":"applyDb.errors.stepFuture"}'::jsonb);
  end if;
  if p_on < (a.created_at at time zone 'Europe/Sofia')::date then
    perform internal.raise_validation('applyDb.errors.stepBeforeSubmission', '{"on":"applyDb.errors.stepBeforeSubmission"}'::jsonb);
  end if;
  if (p_step = 'second_reading' and (a.first_reading_on is null or p_on < a.first_reading_on))
     or (p_step = 'first_reading' and a.second_reading_on is not null and p_on > a.second_reading_on) then
    perform internal.raise_validation('applyDb.errors.stepOrder', '{"on":"applyDb.errors.stepOrder"}'::jsonb);
  end if;
  update public.membership_applications set
    first_reading_on = case when p_step = 'first_reading' then p_on else first_reading_on end,
    second_reading_on = case when p_step = 'second_reading' then p_on else second_reading_on end,
    interview_on = case when p_step = 'interview' then p_on else interview_on end
   where id = a.id returning * into a;
  perform internal.audit_append('application.step_recorded', 'application', a.id::text, a.chapter_id, null,
    'messages.audit.applicationStepRecorded', '{}'::jsonb,
    pg_catalog.jsonb_build_object('applicationId', a.id, 'step', p_step, 'on', p_on), v_uid, false, p_request_id);
  return internal.application_detail_json(a, v_uid, false);
end $$;

-- in_review -> ready_for_ballot, with both readings and the interview recorded.
create function public.application_mark_ready(p_id uuid, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.apply_caller();
  a public.membership_applications;
begin
  a := internal.apply_load(v_uid, p_id, true);
  if internal.audit_replay(v_uid, p_request_id, 'application.marked_ready') then
    return internal.application_detail_json(a, v_uid, false);
  end if;
  if a.status <> 'in_review' then
    perform internal.raise_conflict('applyDb.errors.wrongStatus');
  end if;
  if a.first_reading_on is null or a.second_reading_on is null or a.interview_on is null then
    perform internal.raise_conflict('applyDb.errors.stepsMissing');
  end if;
  update public.membership_applications set status = 'ready_for_ballot' where id = a.id returning * into a;
  perform internal.audit_append('application.marked_ready', 'application', a.id::text, a.chapter_id, null,
    'messages.audit.applicationMarkedReady', '{}'::jsonb, pg_catalog.jsonb_build_object('applicationId', a.id),
    v_uid, false, p_request_id);
  return internal.application_detail_json(a, v_uid, false);
end $$;

-- Any open status -> withdrawn (the candidate or the parent told the Chairman). Scrubs at once; the shell is purged
-- APPLICATION_RETENTION_MONTHS later.
create function public.application_withdraw(p_id uuid, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.apply_caller();
  a public.membership_applications;
begin
  a := internal.apply_load(v_uid, p_id, true);
  if internal.audit_replay(v_uid, p_request_id, 'application.withdrawn') then
    return internal.application_detail_json(a, v_uid, false);
  end if;
  if not (a.status = any (internal.apply_open_statuses())) then
    perform internal.raise_conflict('applyDb.errors.wrongStatus');
  end if;
  perform internal.apply_scrub(a.id);
  update public.membership_applications
     set status = 'withdrawn', decided_by = v_uid, decided_at = internal.now(),
         purge_after = (internal.apply_today() + pg_catalog.make_interval(months => app.limit('APPLICATION_RETENTION_MONTHS')))::date
   where id = a.id returning * into a;
  perform internal.audit_append('application.withdrawn', 'application', a.id::text, a.chapter_id, null,
    'messages.audit.applicationWithdrawn', '{}'::jsonb, pg_catalog.jsonb_build_object('applicationId', a.id),
    v_uid, false, p_request_id);
  return internal.application_detail_json(a, v_uid, false);
end $$;

revoke all on function internal.apply_target(uuid), internal.apply_may_review(uuid, uuid),
  internal.apply_may_read_restricted(uuid, uuid), internal.apply_caller(), internal.apply_load(uuid, uuid, boolean),
  internal.application_summary_json(public.membership_applications),
  internal.application_detail_json(public.membership_applications, uuid, boolean), internal.apply_scrub(uuid)
  from public, anon, authenticated;
revoke all on function public.applications_list(uuid, text), public.application_get(uuid),
  public.application_restricted_get(uuid), public.application_update(uuid, jsonb, uuid),
  public.application_start_review(uuid, uuid), public.application_record_step(uuid, text, date, uuid),
  public.application_mark_ready(uuid, uuid), public.application_withdraw(uuid, uuid)
  from public, anon;
grant execute on function public.applications_list(uuid, text), public.application_get(uuid),
  public.application_restricted_get(uuid), public.application_update(uuid, jsonb, uuid),
  public.application_start_review(uuid, uuid), public.application_record_step(uuid, text, date, uuid),
  public.application_mark_ready(uuid, uuid), public.application_withdraw(uuid, uuid)
  to authenticated;
