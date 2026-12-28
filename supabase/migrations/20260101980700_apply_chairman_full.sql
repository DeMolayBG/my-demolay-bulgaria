-- Owner decision 2026-12-28 (DECISIONS, "Owner follow-ups: welcome page, install guide, event kinds, engagement rules"):
-- the Chapter Chairman (Представител на Обителта; application.review at the chapter) reads the FULL application of the
-- chapter, the belief answer text and the names of the Masonic relatives included, not only the summary (whether the
-- belief question is answered, how many relatives). The Master Councilor, the Scribe and the other members are still
-- refused. Every full read stays audited (application.restricted_viewed with full = true).
--
-- `create or replace` copies of the latest bodies (20260101970340), changed only in the lines marked "owner 12-28":
--  * internal.application_detail_json: canReadRestricted is also true for a reviewer of the chapter;
--  * public.application_restricted_get: a reviewer of the chapter (application.review) may call it, as the holders of
--    person.restricted.read may.

create or replace function internal.application_detail_json(a public.membership_applications, p_uid uuid, p_restricted boolean) returns jsonb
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
    -- owner 12-28: the Chapter Chairman (application.review at the chapter) reads the full part too
    'canReadRestricted', internal.apply_may_read_restricted(p_uid, a.chapter_id) or internal.apply_may_review(p_uid, a.chapter_id),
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

create or replace function public.application_restricted_get(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.admin_caller();
  a public.membership_applications;
  r public.application_restricted;
begin
  -- owner 12-28: the Chapter Chairman (application.review) reads the full part of the chapter's applications too
  if not internal.can_for(v_uid, 'person.restricted.read', '{}'::jsonb, internal.now())
     and not internal.can_for(v_uid, 'application.review', '{}'::jsonb, internal.now()) then
    perform internal.raise_forbidden('applyDb.errors.forbidden', 'missing_permission');
  end if;
  select * into a from public.membership_applications x where x.id = p_id;
  if a.id is null then
    perform internal.raise_not_found('applyDb.errors.notFound');
  end if;
  if not (internal.apply_may_read_restricted(v_uid, a.chapter_id) or internal.apply_may_review(v_uid, a.chapter_id)) then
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
