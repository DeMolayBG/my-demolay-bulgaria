-- A chapter transfer in the DeMolay International import moves the claimed account (band 98, sub-range 9863).
--
-- Before this migration service_person_import changed person_records.chapter_id when a person moved chapter in the
-- DeMolay International data, but not members.chapter_id of the account that claimed the record, so the member stayed
-- in the old chapter in the app (gap noted in DECISIONS, "A parent's chapter follows the linked child", 7).
--
-- There is no administrator RPC that moves an account between chapters. The paths that do move one are a plain update
-- of members.chapter_id with one audit row (claim_chapter_pick, internal.parent_chapter_follow), and the triggers on
-- that column do the rest: internal.members_chapter_sync (the denormalized chapter of role and special assignments and
-- of parent links), members_child_chapter_follow (a linked parent follows the child, audited by itself),
-- members_at_large (advisors only in an at-large chapter). Chat groups and dues read members.chapter_id when they
-- run, so they follow without a write. This migration uses that same path and no new rule:
--
-- 1. internal.person_import_account_chapter(person, from, to): called by the import after it changed a record's
--    chapter. The account is found only through person_records.claimed_user_id (never by name). It moves when the
--    account is in the record's old chapter and nothing there needs a decision; it writes
--    'member.chapter_moved_by_import' as a system change with the ids only (from, to, personId).
-- 2. Nothing is moved, and an open registry exception of kind 'conflict' (no import id, external ref = the import
--    key) goes to the system administrators instead, when:
--      * the account holds an open role or special assignment that covers the old chapter, or an open office term
--        there: what happens to an officer who changes chapter is not decided anywhere, so a person decides;
--      * the account's chapter already differs from the record's old chapter (the two have diverged before);
--      * the new chapter is not an active chapter of kind 'chapter' (the hidden holding chapter, a closed chapter),
--        or is at large while the account is not an advisor.
--    An unclaimed record, or an account already in the new chapter, is left alone, as before.
-- 3. service_person_import (latest body 20260101930140_people_first_signin.sql, copied with one change: the update
--    of an existing record returns the new chapter and calls 1). Its signature, grants and result are unchanged.

insert into app.audit_actions (code) values ('member.chapter_moved_by_import') on conflict do nothing;

-- The list of 20260101986110 repeated in full (register_require_audit replaces it), plus member.dem_id_set (the
-- sign-up without a DeM ID, 20260101986210, which may land before or after this file) and the new action.
select internal.register_require_audit('public.members', 'member', 'user_id',
  array['member.status_changed', 'member.profile_updated', 'member.phone_changed', 'member.email_changed',
        'member.consent_changed', 'account.signup_submitted', 'account.approved', 'account.rejected',
        'invitation.accepted', 'member.promoted_senior', 'person.chapter_picked', 'member.admin_bootstrapped',
        'member.chapter_followed_child', 'member.dem_id_set', 'member.chapter_moved_by_import']);

-- 1, 2 -----------------------------------------------------------------------------------------------------------------
-- Returns 'moved', 'held' (an exception was opened) or 'none'. Never raises for a held person, so one person does not
-- stop a batch.
create function internal.person_import_account_chapter(p_person uuid, p_from uuid, p_to uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p public.person_records%rowtype;
  m public.members%rowtype;
  c public.chapters%rowtype;
  v_now timestamptz := internal.now();
  v_en text;
  v_bg text;
begin
  if p_from is not distinct from p_to or p_to is null then
    return 'none';
  end if;
  select * into p from public.person_records x where x.id = p_person;
  if not found or p.claimed_user_id is null then
    return 'none';
  end if;
  select * into m from public.members x where x.user_id = p.claimed_user_id for update;
  if not found or m.chapter_id = p_to then
    return 'none';
  end if;
  select * into c from public.chapters x where x.id = p_to;

  if m.chapter_id is distinct from p_from then
    v_en := 'The account was not moved: its chapter already differed from the chapter of the record.';
    v_bg := 'Профилът не е преместен: обителта му вече се различаваше от обителта в записа.';
  elsif c.status is distinct from 'active'
        or not (c.kind = 'chapter' or (c.kind = 'at_large' and m.member_type = 'advisor')) then
    v_en := 'The account was not moved: the new chapter cannot take it.';
    v_bg := 'Профилът не е преместен: новата обител не може да го приеме.';
  elsif exists (select 1 from public.role_assignments ra
                 where ra.user_id = m.user_id and p_from = any (ra.chapter_ids)
                   and (ra.ended_at is null or ra.ended_at > v_now))
     or exists (select 1 from public.special_assignments sa
                 where sa.user_id = m.user_id and p_from = any (sa.chapter_ids)
                   and (sa.revoked_at is null or sa.revoked_at > v_now) and sa.ends_at > v_now)
     or exists (select 1 from public.office_terms t
                 where t.chapter_id = p_from and t.closed_on is null
                   and (t.person_id = p.id or t.user_id = m.user_id)) then
    v_en := 'The account was not moved: it holds a role or an office in its current chapter.';
    v_bg := 'Профилът не е преместен: има роля или длъжност в сегашната си обител.';
  end if;

  if v_en is not null then
    perform internal.registry_open_exception(null, 'conflict', p.import_key, p.dem_id, null, p.chapter_code,
      'DeMolay International moved this person to another chapter. ' || v_en,
      'DeMolay International премести този човек в друга обител. ' || v_bg);
    return 'held';
  end if;

  update public.members set chapter_id = p_to where user_id = m.user_id;
  perform internal.audit_append('member.chapter_moved_by_import', 'member', m.user_id::text, p_to, m.user_id,
    'peopleDb.audit.chapterMovedByImport', '{}',
    pg_catalog.jsonb_build_object('from', p_from, 'to', p_to, 'personId', p.id), null, true);
  return 'moved';
end $$;

revoke all on function internal.person_import_account_chapter(uuid, uuid, uuid) from public, anon, authenticated;

-- 3 --------------------------------------------------------------------------------------------------------------------
create or replace function public.service_person_import(p jsonb, p_actor uuid, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_people jsonb;
  v_n int;
  v_i int;
  e jsonb;
  c jsonb;
  r jsonb;
  v_created int := 0;
  v_updated int := 0;
  v_unchanged int := 0;
  v_replay boolean;
  v_chapters uuid[] := '{}';
  v_chapter uuid;
  v_code text;
  v_row public.person_records%rowtype;
  v_claimed boolean;
  v_hash text;
  v_key text;
  v_dem text;
  v_type text;
  v_source text;
  v_email text;
  v_new_id uuid;
  v_holding uuid;
  v_needs_chapter boolean;
  v_needs_birth boolean;
  v_kind text;
  v_new_chapter uuid;
begin
  if not internal.people_actor_ok(p_actor, 'system.manage') then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  v_replay := internal.audit_replay(p_actor, p_request_id, 'person.imported');
  v_people := p -> 'people';
  if p is null or pg_catalog.jsonb_typeof(p) <> 'object' or v_people is null or pg_catalog.jsonb_typeof(v_people) <> 'array' then
    perform internal.raise_validation('peopleDb.errors.invalidImport', pg_catalog.jsonb_build_object('field', 'people'));
  end if;
  v_n := pg_catalog.jsonb_array_length(v_people);
  if v_n < 1 or v_n > internal.people_const('IMPORT_MAX') then
    perform internal.raise_validation('peopleDb.errors.invalidImport', pg_catalog.jsonb_build_object('field', 'people', 'max', internal.people_const('IMPORT_MAX')));
  end if;

  -- Pass 1: validate every person and resolve every chapter code before any write.
  for v_i in 0 .. v_n - 1 loop
    e := v_people -> v_i;
    c := e -> 'core';
    if pg_catalog.jsonb_typeof(e) <> 'object' or pg_catalog.jsonb_typeof(c) <> 'object'
       or internal.people_text(c, 'importKey') is null or internal.people_text(c, 'firstNameEn') is null
       or internal.people_text(c, 'lastNameEn') is null or coalesce(c ->> 'memberType', '') not in ('active', 'senior', 'advisor')
       or coalesce(c ->> 'source', '') not in ('di_csv', 'ledger', 'manual')
       or coalesce(e ->> 'sourceHash', '') !~ '^[0-9a-f]{64}$'
       or (e ? 'restricted' and pg_catalog.jsonb_typeof(e -> 'restricted') not in ('object', 'null'))
       or (e ? 'extraColumns' and pg_catalog.jsonb_typeof(e -> 'extraColumns') not in ('object', 'null'))
       or (e ? 'ledger' and pg_catalog.jsonb_typeof(e -> 'ledger') not in ('object', 'null')) then
      perform internal.raise_validation('peopleDb.errors.invalidImport', pg_catalog.jsonb_build_object('index', v_i));
    end if;
    perform internal.people_date(c ->> 'majorityOn', v_i, 'majorityOn');
    perform internal.people_date(c ->> 'birthDate', v_i, 'birthDate');
    perform internal.people_array(c -> 'positions', v_i, 'positions', 20);
    v_code := pg_catalog.upper(internal.people_text(c, 'chapterCode'));
    v_needs_chapter := coalesce((c ->> 'needsChapter')::boolean, false);
    if v_code is null and v_needs_chapter then
      -- No chapter: the person waits in the hidden national holding chapter (code 066000) and picks a chapter at the
      -- first sign-in. Only a ledger-created person whose town did not resolve arrives like this.
      v_code := '066000';
    end if;
    select rc.chapter_id into v_chapter from public.registry_chapter_codes rc where rc.code = v_code;
    if v_chapter is null then
      perform internal.raise_validation('peopleDb.errors.unknownChapterCode', pg_catalog.jsonb_build_object('index', v_i));
    end if;
    select ch.kind into v_kind from public.chapters ch where ch.id = v_chapter;
    if v_kind = 'at_large' and c ->> 'memberType' <> 'advisor' then
      perform internal.raise_validation('peopleDb.errors.atLargeAdvisorsOnly', pg_catalog.jsonb_build_object('index', v_i));
    end if;
    v_chapters := pg_catalog.array_append(v_chapters, v_chapter);
  end loop;

  if v_replay then
    return pg_catalog.jsonb_build_object('created', 0, 'updated', 0, 'unchanged', v_n);
  end if;

  -- Pass 2: write.
  for v_i in 0 .. v_n - 1 loop
    e := v_people -> v_i;
    c := e -> 'core';
    r := coalesce(nullif(e -> 'restricted', 'null'::jsonb), '{}'::jsonb);
    v_chapter := v_chapters[v_i + 1];
    v_key := internal.people_text(c, 'importKey');
    v_hash := e ->> 'sourceHash';
    v_dem := pg_catalog.upper(internal.people_text(c, 'demId'));
    v_type := c ->> 'memberType';
    v_source := c ->> 'source';
    v_email := pg_catalog.lower(internal.people_text(c, 'email'));
    v_needs_chapter := coalesce((c ->> 'needsChapter')::boolean, false) and internal.people_text(c, 'chapterCode') is null;
    v_needs_birth := coalesce((c ->> 'needsBirthDateConfirm')::boolean, false);
    select rc.chapter_id into v_holding from public.registry_chapter_codes rc where rc.code = '066000';

    select * into v_row from public.person_records x where x.import_key = v_key for update;
    if not found then
      insert into public.person_records (dem_id, import_key, first_name_en, last_name_en, middle_name_en, first_name_bg, last_name_bg,
                                         middle_name_bg, member_type, di_status, advisor_status, chapter_id, chapter_code, majority_on,
                                         birth_date, email, phone, address_line, city, postal_code, country, positions, source,
                                         source_hash, ledger_matched, is_fictional, needs_chapter, needs_birth_date_confirm)
      values (v_dem, v_key, internal.people_text(c, 'firstNameEn'), internal.people_text(c, 'lastNameEn'), internal.people_text(c, 'middleNameEn'),
              internal.people_text(c, 'firstNameBg'), internal.people_text(c, 'lastNameBg'), internal.people_text(c, 'middleNameBg'),
              v_type, internal.people_text(c, 'diStatus'), internal.people_text(c, 'advisorStatus'), v_chapter,
              pg_catalog.upper(internal.people_text(c, 'chapterCode')), internal.people_date(c ->> 'majorityOn', v_i, 'majorityOn'),
              internal.people_date(c ->> 'birthDate', v_i, 'birthDate'), v_email, internal.people_text(c, 'phone'),
              internal.people_text(c, 'addressLine'), internal.people_text(c, 'city'), internal.people_text(c, 'postalCode'),
              internal.people_text(c, 'country'), internal.people_array(c -> 'positions', v_i, 'positions', 20), v_source, v_hash,
              coalesce((c ->> 'ledgerMatched')::boolean, false), coalesce((c ->> 'isFictional')::boolean, false), v_needs_chapter, v_needs_birth)
      returning id into v_new_id;
      v_created := v_created + 1;
      insert into public.person_restricted (person_id) values (v_new_id);
      v_row.id := v_new_id;
    elsif v_row.source_hash is not distinct from v_hash then
      v_unchanged := v_unchanged + 1;
      continue;
    else
      v_claimed := internal.person_claim_state(v_row) in ('claimed', 'minor_waiting');
      update public.person_records set
        dem_id = coalesce(v_dem, dem_id),
        first_name_en = case when v_claimed then first_name_en else internal.people_text(c, 'firstNameEn') end,
        last_name_en = case when v_claimed then last_name_en else internal.people_text(c, 'lastNameEn') end,
        middle_name_en = case when v_claimed then middle_name_en else internal.people_text(c, 'middleNameEn') end,
        first_name_bg = case when v_claimed then first_name_bg else coalesce(internal.people_text(c, 'firstNameBg'), first_name_bg) end,
        last_name_bg = case when v_claimed then last_name_bg else coalesce(internal.people_text(c, 'lastNameBg'), last_name_bg) end,
        middle_name_bg = case when v_claimed then middle_name_bg else coalesce(internal.people_text(c, 'middleNameBg'), middle_name_bg) end,
        member_type = v_type,
        di_status = internal.people_text(c, 'diStatus'),
        advisor_status = internal.people_text(c, 'advisorStatus'),
        -- A person who already has a real chapter (picked at sign-in or set by an administrator) keeps it when the
        -- file still has none.
        chapter_id = case when v_needs_chapter and chapter_id is distinct from v_holding then chapter_id else v_chapter end,
        chapter_code = case when v_needs_chapter and chapter_id is distinct from v_holding then chapter_code
                            else pg_catalog.upper(internal.people_text(c, 'chapterCode')) end,
        needs_chapter = case when v_needs_chapter and chapter_id is distinct from v_holding then false else v_needs_chapter end,
        needs_birth_date_confirm = case when v_claimed or birth_date_self_declared then needs_birth_date_confirm else v_needs_birth end,
        majority_on = coalesce(internal.people_date(c ->> 'majorityOn', v_i, 'majorityOn'), majority_on),
        birth_date = case when v_claimed or birth_date_self_declared then birth_date
                          else coalesce(internal.people_date(c ->> 'birthDate', v_i, 'birthDate'), birth_date) end,
        email = case when v_claimed then email else coalesce(v_email, email) end,
        phone = case when v_claimed then phone else coalesce(internal.people_text(c, 'phone'), phone) end,
        address_line = case when v_claimed then address_line else coalesce(internal.people_text(c, 'addressLine'), address_line) end,
        city = case when v_claimed then city else coalesce(internal.people_text(c, 'city'), city) end,
        postal_code = case when v_claimed then postal_code else coalesce(internal.people_text(c, 'postalCode'), postal_code) end,
        country = case when v_claimed then country else coalesce(internal.people_text(c, 'country'), country) end,
        positions = internal.people_array(c -> 'positions', v_i, 'positions', 20),
        source = v_source,
        source_hash = v_hash,
        ledger_matched = coalesce((c ->> 'ledgerMatched')::boolean, false),
        is_fictional = coalesce((c ->> 'isFictional')::boolean, false)
      where id = v_row.id
      returning chapter_id into v_new_chapter;
      v_updated := v_updated + 1;
      -- A chapter transfer moves the claimed account, or leaves an exception for a system administrator.
      perform internal.person_import_account_chapter(v_row.id, v_row.chapter_id, v_new_chapter);
      insert into public.person_restricted (person_id) values (v_row.id) on conflict (person_id) do nothing;
    end if;

    update public.person_restricted set
      belief_answer = internal.people_text(r, 'beliefAnswer'),
      is_mason = (r ->> 'isMason')::boolean,
      sponsor_names = (select pg_catalog.array_agg(x) from pg_catalog.jsonb_array_elements_text(coalesce(nullif(r -> 'sponsorNames', 'null'::jsonb), '[]'::jsonb)) x),
      sponsor_lodge = internal.people_text(r, 'sponsorLodge'),
      sponsor_lodge_town = internal.people_text(r, 'sponsorLodgeTown'),
      parent1_name = internal.people_text(r, 'parent1Name'),
      parent1_status = internal.people_text(r, 'parent1Status'),
      parent2_name = internal.people_text(r, 'parent2Name'),
      parent2_status = internal.people_text(r, 'parent2Status'),
      employer_name = internal.people_text(r, 'employerName'),
      job_title = internal.people_text(r, 'jobTitle'),
      employer_city = internal.people_text(r, 'employerCity'),
      spouse_name = internal.people_text(r, 'spouseName'),
      spouse_job = internal.people_text(r, 'spouseJob'),
      children = internal.people_array(r -> 'children', v_i, 'children'),
      degree_dates = internal.people_array(r -> 'degreeDates', v_i, 'degreeDates'),
      awards = internal.people_array(r -> 'awards', v_i, 'awards'),
      advisory_council_history = internal.people_array(r -> 'advisoryCouncilHistory', v_i, 'advisoryCouncilHistory'),
      di_history = internal.people_array(r -> 'diHistory', v_i, 'diHistory'),
      lcc_courses = internal.people_array(r -> 'lccCourses', v_i, 'lccCourses'),
      di_sessions = internal.people_array(r -> 'diSessions', v_i, 'diSessions'),
      social_networks = internal.people_array(r -> 'socialNetworks', v_i, 'socialNetworks'),
      ledger_import = coalesce(nullif(e -> 'ledger', 'null'::jsonb), '{}'::jsonb),
      extra_columns = coalesce(nullif(e -> 'extraColumns', 'null'::jsonb), '{}'::jsonb)
    where person_id = v_row.id;
  end loop;

  -- A run that changes nothing leaves no audit row (a re-run of the script is idempotent, without noise).
  if v_created + v_updated > 0 then
    perform internal.audit_append('person.imported', 'person', coalesce(p_request_id::text, pg_catalog.gen_random_uuid()::text), null, null,
      'peopleDb.audit.imported', pg_catalog.jsonb_build_object('created', v_created, 'updated', v_updated, 'unchanged', v_unchanged),
      pg_catalog.jsonb_build_object('created', v_created, 'updated', v_updated, 'unchanged', v_unchanged),
      p_actor, false, p_request_id);
  end if;
  return pg_catalog.jsonb_build_object('created', v_created, 'updated', v_updated, 'unchanged', v_unchanged);
end $$;

