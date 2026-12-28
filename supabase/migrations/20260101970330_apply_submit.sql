-- M2h.4: the public submission of a membership application. public.service_application_submit is executable by the
-- service role only: the application-submit edge function (M2h.11) calls it after its honeypot, fill-time and size
-- checks, with a salted hash of the client address. Every rule is here, not in the function or the form.
--
-- Input (camelCase JSON): chapterId, submittedBy ('applicant'|'parent'), firstNameEn, middleNameEn?, lastNameEn,
--   firstNameBg?, lastNameBg?, birthDate (YYYY-MM-DD), email?, phone? (one of the two), addressLine?, city?,
--   postalCode?, schoolName?, schoolGrade?, interests?, howHeard?, parents? [{name, relation?, email?, phone?}] (at
--   most two; one with an e-mail and a phone for a minor), parentConsent (boolean), privacyAccepted (true),
--   beliefAnswer (1 to 500), sponsorNames (1 to 3, the first not empty), sponsorLodge?, sponsorLodgeTown?,
--   parent1Status?, parent2Status?, masonicRelatives? [{name, relationship, lodge?}] (at most 20).
-- Output: {reference} and nothing else, identical for a resubmit of an open application with the same e-mail and
--   birth date. Refusals: PT422 with applyDb.errors.* keys per field; PT409 hint rate_limited for the limits
--   (5 an hour and 30 a day per client hash, 200 open applications per chapter; DECISIONS 2026-12-24 M2h 5).

-- Today in Sofia: the date the chapter sees.
create function internal.apply_today() returns date
language sql stable set search_path = '' as $$
  select (internal.now() at time zone 'Europe/Sofia')::date
$$;

-- The statuses of an application that is still open (not decided against, initiated or withdrawn).
create function internal.apply_open_statuses() returns text[]
language sql immutable set search_path = '' as $$
  select array['submitted', 'in_review', 'ready_for_ballot', 'elected', 'deferred']
$$;

-- An eight-character reference without look-alikes (no I, O, 0 or 1).
create function internal.apply_new_reference() returns text
language plpgsql volatile set search_path = '' as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea;
  v_ref text;
  i int;
begin
  loop
    v_bytes := extensions.gen_random_bytes(8);
    v_ref := '';
    for i in 0..7 loop
      v_ref := v_ref || pg_catalog.substr(v_alphabet, (pg_catalog.get_byte(v_bytes, i) % 32) + 1, 1);
    end loop;
    exit when not exists (select 1 from public.membership_applications a where a.reference = v_ref);
  end loop;
  return v_ref;
end $$;

-- Trimmed text, null when empty.
create function internal.apply_text(p_input jsonb, p_key text) returns text
language sql immutable set search_path = '' as $$
  select nullif(pg_catalog.btrim(coalesce(p_input ->> p_key, '')), '')
$$;

-- Whole years between the birth date and the day.
create function internal.apply_age(p_birth date, p_on date) returns int
language sql immutable set search_path = '' as $$
  select pg_catalog.date_part('year', pg_catalog.age(p_on, p_birth))::int
$$;

create function public.service_application_submit(p_input jsonb, p_client_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_today date := internal.apply_today();
  v_errors jsonb := '{}'::jsonb;
  v_chapter uuid;
  v_submitted_by text := internal.apply_text(p_input, 'submittedBy');
  v_first_en text := internal.apply_text(p_input, 'firstNameEn');
  v_middle_en text := internal.apply_text(p_input, 'middleNameEn');
  v_last_en text := internal.apply_text(p_input, 'lastNameEn');
  v_first_bg text := internal.apply_text(p_input, 'firstNameBg');
  v_last_bg text := internal.apply_text(p_input, 'lastNameBg');
  v_birth date;
  v_email text := pg_catalog.lower(internal.apply_text(p_input, 'email'));
  v_phone text := internal.apply_text(p_input, 'phone');
  v_parents jsonb := coalesce(p_input -> 'parents', '[]'::jsonb);
  v_p1 jsonb;
  v_p2 jsonb;
  v_consent boolean := coalesce(p_input ->> 'parentConsent', 'false') = 'true';
  v_belief text := internal.apply_text(p_input, 'beliefAnswer');
  v_sponsors text[];
  v_relatives jsonb := coalesce(p_input -> 'masonicRelatives', '[]'::jsonb);
  v_age int;
  v_key text;
  v_day_hits int;
  v_existing public.membership_applications;
  v_app public.membership_applications;
begin
  if p_input is null or pg_catalog.jsonb_typeof(p_input) <> 'object' then
    perform internal.raise_validation('applyDb.errors.invalidInput', '{}'::jsonb);
  end if;
  if coalesce(p_client_hash, '') !~ '^[0-9a-f]{64}$' then
    perform internal.raise_validation('applyDb.errors.invalidInput', '{}'::jsonb);
  end if;

  -- the limits first: 5 an hour and 30 a day from one client
  v_key := pg_catalog.encode(sha256(pg_catalog.convert_to('application_submit:' || p_client_hash, 'utf8')), 'hex');
  select coalesce(sum(r.hits), 0) into v_day_hits from public.rate_limits r
   where r.key = v_key and r.window_start > internal.now() - interval '1 day';
  if v_day_hits >= 30 then
    raise exception using errcode = 'PT409', message = 'applyDb.errors.rateLimited', hint = 'rate_limited';
  end if;
  begin
    perform internal.rate_limit_hit('application_submit', p_client_hash, 5);
  exception when sqlstate 'PT409' then
    raise exception using errcode = 'PT409', message = 'applyDb.errors.rateLimited', hint = 'rate_limited';
  end;

  -- the chapter: a real, active chapter (never a national placeholder)
  begin
    v_chapter := (p_input ->> 'chapterId')::uuid;
  exception when others then
    v_chapter := null;
  end;
  if v_chapter is null or not exists (select 1 from public.chapters c
                                       where c.id = v_chapter and c.status = 'active' and c.kind = 'chapter') then
    v_errors := v_errors || '{"chapterId":"applyDb.errors.chapterInvalid"}';
  end if;

  if v_submitted_by is null or v_submitted_by not in ('applicant', 'parent') then
    v_errors := v_errors || '{"submittedBy":"applyDb.errors.invalidInput"}';
  end if;
  if v_first_en is null or char_length(v_first_en) > 80 then v_errors := v_errors || '{"firstNameEn":"applyDb.errors.nameRequired"}'; end if;
  if v_last_en is null or char_length(v_last_en) > 80 then v_errors := v_errors || '{"lastNameEn":"applyDb.errors.nameRequired"}'; end if;
  if char_length(coalesce(v_middle_en, '')) > 80 then v_errors := v_errors || '{"middleNameEn":"applyDb.errors.tooLong"}'; end if;
  if char_length(coalesce(v_first_bg, '')) > 80 then v_errors := v_errors || '{"firstNameBg":"applyDb.errors.tooLong"}'; end if;
  if char_length(coalesce(v_last_bg, '')) > 80 then v_errors := v_errors || '{"lastNameBg":"applyDb.errors.tooLong"}'; end if;

  -- age at submission: MIN_AGE (12) to under 40; a future date is an age error too
  v_birth := internal.try_date(p_input ->> 'birthDate');
  if v_birth is null then
    v_errors := v_errors || '{"birthDate":"applyDb.errors.birthDateRequired"}';
  else
    v_age := internal.apply_age(v_birth, v_today);
    if v_birth > v_today or v_age < app.limit('MIN_AGE') or v_age >= 40 then
      v_errors := v_errors || '{"birthDate":"applyDb.errors.age"}';
      v_age := null;
    end if;
  end if;

  if v_email is null and v_phone is null then
    v_errors := v_errors || '{"email":"applyDb.errors.contactRequired"}';
  end if;
  if v_email is not null and (char_length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
    v_errors := v_errors || '{"email":"applyDb.errors.emailInvalid"}';
  end if;
  if v_phone is not null and v_phone !~ '^\+?[0-9 ()-]{6,40}$' then
    v_errors := v_errors || '{"phone":"applyDb.errors.phoneInvalid"}';
  end if;
  if char_length(coalesce(internal.apply_text(p_input, 'addressLine'), '')) > 300
     or char_length(coalesce(internal.apply_text(p_input, 'city'), '')) > 120
     or char_length(coalesce(internal.apply_text(p_input, 'postalCode'), '')) > 20 then
    v_errors := v_errors || '{"addressLine":"applyDb.errors.tooLong"}';
  end if;
  if char_length(coalesce(internal.apply_text(p_input, 'schoolName'), '')) > 200 then v_errors := v_errors || '{"schoolName":"applyDb.errors.tooLong"}'; end if;
  if char_length(coalesce(internal.apply_text(p_input, 'schoolGrade'), '')) > 40 then v_errors := v_errors || '{"schoolGrade":"applyDb.errors.tooLong"}'; end if;
  if char_length(coalesce(internal.apply_text(p_input, 'interests'), '')) > 500 then v_errors := v_errors || '{"interests":"applyDb.errors.tooLong"}'; end if;
  if char_length(coalesce(internal.apply_text(p_input, 'howHeard'), '')) > 200 then v_errors := v_errors || '{"howHeard":"applyDb.errors.tooLong"}'; end if;

  -- parents: at most two; a minor needs one with an e-mail and a phone, and the consent
  if (case when pg_catalog.jsonb_typeof(v_parents) <> 'array' then true else pg_catalog.jsonb_array_length(v_parents) > 2 end) then
    v_errors := v_errors || '{"parents":"applyDb.errors.invalidInput"}';
    v_parents := '[]'::jsonb;
  end if;
  v_p1 := coalesce(v_parents -> 0, '{}'::jsonb);
  v_p2 := coalesce(v_parents -> 1, '{}'::jsonb);
  if char_length(coalesce(v_p1 ->> 'name', '')) > 200 or char_length(coalesce(v_p2 ->> 'name', '')) > 200
     or char_length(coalesce(v_p1 ->> 'relation', '')) > 60 or char_length(coalesce(v_p2 ->> 'relation', '')) > 60
     or char_length(coalesce(v_p1 ->> 'email', '')) > 254 or char_length(coalesce(v_p2 ->> 'email', '')) > 254
     or char_length(coalesce(v_p1 ->> 'phone', '')) > 40 or char_length(coalesce(v_p2 ->> 'phone', '')) > 40 then
    v_errors := v_errors || '{"parents":"applyDb.errors.tooLong"}';
  end if;
  if v_age is not null and v_age < 18 then
    if not exists (select 1 from pg_catalog.jsonb_array_elements(v_parents) p
                    where internal.apply_text(p, 'name') is not null and internal.apply_text(p, 'email') is not null
                      and internal.apply_text(p, 'phone') is not null) then
      v_errors := v_errors || '{"parents":"applyDb.errors.parentRequired"}';
    end if;
    if not v_consent then
      v_errors := v_errors || '{"parentConsent":"applyDb.errors.consentRequired"}';
    end if;
  end if;

  if coalesce(p_input ->> 'privacyAccepted', 'false') <> 'true' then
    v_errors := v_errors || '{"privacyAccepted":"applyDb.errors.privacyRequired"}';
  end if;

  -- the belief answer and the first sponsor are mandatory (M2d Q16)
  if v_belief is null then
    v_errors := v_errors || '{"beliefAnswer":"applyDb.errors.beliefRequired"}';
  elsif char_length(v_belief) > 500 then
    v_errors := v_errors || '{"beliefAnswer":"applyDb.errors.tooLong"}';
  end if;
  if (case when pg_catalog.jsonb_typeof(coalesce(p_input -> 'sponsorNames', 'null'::jsonb)) <> 'array' then true
           when pg_catalog.jsonb_array_length(p_input -> 'sponsorNames') not between 1 and 3 then true
           else nullif(pg_catalog.btrim(coalesce((p_input -> 'sponsorNames') ->> 0, '')), '') is null end) then
    v_errors := v_errors || '{"sponsorNames":"applyDb.errors.sponsorRequired"}';
  else
    select array_agg(pg_catalog.btrim(s) order by o) into v_sponsors
      from pg_catalog.jsonb_array_elements_text(p_input -> 'sponsorNames') with ordinality as x (s, o)
     where pg_catalog.btrim(s) <> '';
    if (select bool_or(char_length(s) > 200) from unnest(v_sponsors) s) then
      v_errors := v_errors || '{"sponsorNames":"applyDb.errors.tooLong"}';
    end if;
  end if;
  if char_length(coalesce(internal.apply_text(p_input, 'sponsorLodge'), '')) > 200
     or char_length(coalesce(internal.apply_text(p_input, 'sponsorLodgeTown'), '')) > 120 then
    v_errors := v_errors || '{"sponsorLodge":"applyDb.errors.tooLong"}';
  end if;
  if coalesce(p_input ->> 'parent1Status', 'unknown') not in ('mason', 'senior_demolay', 'both', 'neither', 'unknown')
     or coalesce(p_input ->> 'parent2Status', 'unknown') not in ('mason', 'senior_demolay', 'both', 'neither', 'unknown') then
    v_errors := v_errors || '{"parentStatus":"applyDb.errors.invalidInput"}';
  end if;
  if pg_catalog.jsonb_typeof(v_relatives) <> 'array' then
    v_errors := v_errors || '{"masonicRelatives":"applyDb.errors.invalidInput"}';
    v_relatives := '[]'::jsonb;
  elsif pg_catalog.jsonb_array_length(v_relatives) > 20
     or exists (select 1 from pg_catalog.jsonb_array_elements(v_relatives) r
                 where pg_catalog.jsonb_typeof(r) <> 'object' or internal.apply_text(r, 'name') is null
                    or char_length(r ->> 'name') > 200 or char_length(coalesce(r ->> 'relationship', '')) > 60
                    or char_length(coalesce(r ->> 'lodge', '')) > 200) then
    v_errors := v_errors || '{"masonicRelatives":"applyDb.errors.invalidInput"}';
  end if;

  if v_errors <> '{}'::jsonb then
    perform internal.raise_validation('applyDb.errors.invalidInput', v_errors);
  end if;

  -- an open application with the same e-mail and birth date: the same reference, nothing written
  if v_email is not null then
    select a.* into v_existing from public.membership_applications a
     where a.email = v_email::extensions.citext and a.birth_date = v_birth
       and a.status = any (internal.apply_open_statuses())
     order by a.created_at limit 1;
    if v_existing.id is not null then
      return pg_catalog.jsonb_build_object('reference', v_existing.reference);
    end if;
  end if;

  -- at most 200 open applications per chapter
  perform 1 from public.chapters c where c.id = v_chapter for update;
  if (select count(*) from public.membership_applications a
       where a.chapter_id = v_chapter and a.status = any (internal.apply_open_statuses())) >= 200 then
    raise exception using errcode = 'PT409', message = 'applyDb.errors.chapterFull', hint = 'rate_limited';
  end if;

  insert into public.membership_applications (
    reference, chapter_id, submitted_by, first_name_en, middle_name_en, last_name_en, first_name_bg, last_name_bg,
    birth_date, email, phone, address_line, city, postal_code, school_name, school_grade, interests, how_heard,
    parent1_name, parent1_relation, parent1_email, parent1_phone, parent2_name, parent2_relation, parent2_email, parent2_phone,
    parent_consent, privacy_accepted_at)
  values (
    internal.apply_new_reference(), v_chapter, v_submitted_by, v_first_en, v_middle_en, v_last_en, v_first_bg, v_last_bg,
    v_birth, v_email::extensions.citext, v_phone, internal.apply_text(p_input, 'addressLine'), internal.apply_text(p_input, 'city'),
    internal.apply_text(p_input, 'postalCode'), internal.apply_text(p_input, 'schoolName'), internal.apply_text(p_input, 'schoolGrade'),
    internal.apply_text(p_input, 'interests'), internal.apply_text(p_input, 'howHeard'),
    internal.apply_text(v_p1, 'name'), internal.apply_text(v_p1, 'relation'), pg_catalog.lower(internal.apply_text(v_p1, 'email'))::extensions.citext,
    internal.apply_text(v_p1, 'phone'),
    internal.apply_text(v_p2, 'name'), internal.apply_text(v_p2, 'relation'), pg_catalog.lower(internal.apply_text(v_p2, 'email'))::extensions.citext,
    internal.apply_text(v_p2, 'phone'),
    v_consent, internal.now())
  returning * into v_app;

  insert into public.application_restricted (application_id, belief_answer, sponsor_names, sponsor_lodge, sponsor_lodge_town,
                                             parent1_status, parent2_status, masonic_relatives)
  values (v_app.id, v_belief, v_sponsors, internal.apply_text(p_input, 'sponsorLodge'), internal.apply_text(p_input, 'sponsorLodgeTown'),
          internal.apply_text(p_input, 'parent1Status'), internal.apply_text(p_input, 'parent2Status'),
          coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
                      'name', internal.apply_text(r, 'name'), 'relationship', internal.apply_text(r, 'relationship'),
                      'lodge', internal.apply_text(r, 'lodge'))))
                      from pg_catalog.jsonb_array_elements(v_relatives) r), '[]'::jsonb));

  perform internal.notify_users(internal.audience_with_permission('application.review', v_chapter), 'approvals',
    'applyDb.notifications.applicationReceived', '{}'::jsonb,
    pg_catalog.jsonb_build_object('to', '/applications/' || v_app.id, 'entityType', 'application', 'entityId', v_app.id), null);
  perform internal.audit_append('application.submitted', 'application', v_app.id::text, v_chapter, null,
    'messages.audit.applicationSubmitted', '{}'::jsonb,
    pg_catalog.jsonb_build_object('applicationId', v_app.id, 'chapterId', v_chapter), null, true, null);
  return pg_catalog.jsonb_build_object('reference', v_app.reference);
end $$;

comment on function public.service_application_submit(jsonb, text) is
  'M2h.4: the public application, called by the application-submit edge function only (service role). Returns {reference} only.';

revoke all on function internal.apply_today(), internal.apply_open_statuses(), internal.apply_new_reference(),
  internal.apply_text(jsonb, text), internal.apply_age(date, date)
  from public, anon, authenticated;
revoke all on function public.service_application_submit(jsonb, text) from public, anon, authenticated;
grant execute on function public.service_application_submit(jsonb, text) to service_role;
