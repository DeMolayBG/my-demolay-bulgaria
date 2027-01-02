-- Sign-up without a DeM ID from a national invitation (owner decision of 2 January 2027, band 98, sub-range 9862).
-- DeM IDs come only from DeMolay International, and some people the national staff invite have none yet. This answers
-- item 6 of the DECISIONS entry "2027-01-02: Launch invitations".
--  * internal.invitation_dem_id_optional: a staff invitation (kind 'staff') for a member who is not a parent, whose
--    inviter is an active account holding account.verify at the national level (national staff and system
--    administrators; chapter officers hold member.access.manage only). It is read at use time, as the pre-approval is
--    re-checked in signup_finalize: an inviter whose national role ended no longer waives the ID.
--  * public.signup_start (copied from 20260101986130_signup_parent_chapter.sql, which keeps its parent-chapter block) with
--    one change, in the "v_dem is null" branch: such an invitation lets the DeM ID stay empty. A typed ID is still checked. A self-signup, a chapter officer's
--    invitation and a claim still need one.
--  * public.signup_drafts: the table check allows an empty DeM ID for a member who is not a parent only with an
--    invitation (signup_start decides which invitation).
--  * internal.activate_pending (copied from 20260101930350_people_minor_gate.sql): a member who is not a parent opens
--    without a DeM ID only when the request came through a staff invitation. The rest of the body is unchanged.
--  * public.invitation_preview (copied from 20260101930080_people_claim_rpcs.sql) also answers demIdOptional, so the
--    form can leave the field optional.
--  * The account is "DeM ID pending" (a member who is not a parent, with no DeM ID): member_dem_id_pending_list lists
--    them and member_dem_id_set adds the ID, both for national account.verify holders. The ID is entered by a person,
--    from DeMolay International; it is never derived from a name, and nothing here matches by name.
--  * member_dem_id_set keeps the registry in one piece, so a later DeMolay International import never makes a second
--    person: when a registry record already holds the ID, it is linked to the account only when the caller confirms
--    it (p_link_record); when no record holds it, a manual record keyed by the ID (import_key = the DeM ID, the key the
--    people import gives a DeMolay International row) is created and linked, so the import updates that record.
-- No new permission: account.verify is national and system only.

insert into app.audit_actions (code) values ('member.dem_id_set'), ('person.account_linked') on conflict do nothing;
-- The list of 20260101986310_people_import_moves_account.sql (which already names member.dem_id_set), repeated in full
-- (register_require_audit replaces it): this file may be applied before or after 986310, and either way the last list
-- holds every action. Change both lists together.
select internal.register_require_audit('public.members', 'member', 'user_id',
  array['member.status_changed', 'member.profile_updated', 'member.phone_changed', 'member.email_changed',
        'member.consent_changed', 'account.signup_submitted', 'account.approved', 'account.rejected',
        'invitation.accepted', 'member.promoted_senior', 'person.chapter_picked', 'member.admin_bootstrapped',
        'member.chapter_followed_child', 'member.dem_id_set', 'member.chapter_moved_by_import']);

-- ---- May this invitation leave the DeM ID empty? ---------------------------------------------------------------------
create function internal.invitation_dem_id_optional(p_inv public.invitations) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_inv.kind = 'staff' and p_inv.member_type <> 'parent'
    and exists (select 1 from public.members m where m.user_id = p_inv.invited_by and m.status = 'active')
    and internal.can_for(p_inv.invited_by, 'account.verify', '{"chapterId":null,"level":"national"}'::jsonb, internal.now()), false)
$$;
revoke all on function internal.invitation_dem_id_optional(public.invitations) from public, anon, authenticated;

-- ---- Drafts: an empty DeM ID for a member only with an invitation ----------------------------------------------------
-- Old body: check ((member_type = 'parent' and child_dem_id is not null and dem_id is null)
--               or (member_type <> 'parent' and dem_id is not null and child_dem_id is null))
alter table public.signup_drafts drop constraint signup_drafts_check;
alter table public.signup_drafts add constraint signup_drafts_check
  check ((member_type = 'parent' and child_dem_id is not null and dem_id is null)
      or (member_type <> 'parent' and child_dem_id is null and (dem_id is not null or invitation_id is not null)));

-- ---- signup_start: 20260101986130 with the national invitation's empty DeM ID ----------------------------------------
create or replace function public.signup_start(p jsonb, p_ip text, p_email_code_hash bytea, p_phone_code_hash bytea) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_inv public.invitations%rowtype;
  v_token text := pg_catalog.btrim(coalesce(p ->> 'invitationToken', ''));
  v_type text;
  v_first text;
  v_last text;
  v_birth date;
  v_chapter uuid;
  v_dem text;
  v_child text;
  v_email text;
  v_phone text;
  v_password text;
  v_lang text := case when p ->> 'language' in ('bg', 'en') then p ->> 'language' else 'bg' end;
  v_problem jsonb;
  v_kind text;
  v_current text;
  v_versions jsonb := '{}'::jsonb;
  v_id uuid;
  v_expires timestamptz := internal.now() + interval '30 minutes';
  v_person public.person_records%rowtype;
  v_parent text;
  v_age int;
  v_child_chapter uuid;
begin
  if p is null or pg_catalog.jsonb_typeof(p) <> 'object' or p_email_code_hash is null or p_phone_code_hash is null then
    perform internal.raise_validation('dbCore.errors.invalidInput', '{"field":"p"}');
  end if;

  v_type := p ->> 'memberType';
  v_first := pg_catalog.btrim(coalesce(p ->> 'firstName', ''));
  v_last := pg_catalog.btrim(coalesce(p ->> 'lastName', ''));
  v_birth := internal.try_date(p ->> 'birthDate');
  v_chapter := internal.try_uuid(p ->> 'chapterId');
  v_dem := nullif(pg_catalog.upper(pg_catalog.btrim(coalesce(p ->> 'demId', ''))), '');
  v_child := nullif(pg_catalog.upper(pg_catalog.btrim(coalesce(p ->> 'childDemId', ''))), '');
  v_email := pg_catalog.lower(pg_catalog.btrim(coalesce(p ->> 'email', '')));
  v_phone := pg_catalog.btrim(coalesce(p ->> 'phone', ''));
  v_password := coalesce(p ->> 'password', '');

  -- Invitation: the row, not the form, decides e-mail, member type and chapter (bug 1); a
  -- pre-approved row also decides the DeM IDs. An unknown, used, revoked or lapsed token is invalidLink.
  if v_token <> '' then
    select * into v_inv from public.invitations i
     where i.token_hash = internal.invitation_token_hash(v_token) and i.status = 'pending' and i.expires_at > internal.now();
    if not found then
      perform internal.accounts_invalid('invitations.errors.invalidLink', 'invitationToken');
    end if;
    v_type := v_inv.member_type;
    v_email := pg_catalog.lower(v_inv.email::text);
    v_chapter := v_inv.chapter_id;
    if v_inv.pre_approved then
      v_dem := pg_catalog.upper(v_inv.dem_id);
      v_child := pg_catalog.upper(v_inv.child_dem_id);
    end if;
    -- A claim is bound to one person: the record, not the form, decides member type, chapter, names and DeM ID;
    -- the birth date comes from the record when present and from the form otherwise. A parent invited by a
    -- minor's claim is bound to that child.
    if v_inv.kind = 'claim' then
      select * into v_person from public.person_records x where x.id = v_inv.person_id for update;
      if not found or internal.person_claim_state(v_person) in ('claimed', 'minor_waiting') then
        perform internal.accounts_invalid('invitations.errors.invalidLink', 'invitationToken');
      end if;
      if v_person.dem_id is null then
        perform internal.accounts_invalid('peopleDb.errors.demIdMissing', 'demId');
      end if;
      v_type := v_person.member_type;
      v_chapter := v_person.chapter_id;
      v_first := pg_catalog.btrim(v_person.first_name_en);
      v_last := pg_catalog.btrim(v_person.last_name_en);
      v_dem := pg_catalog.upper(v_person.dem_id);
      v_child := null;
      v_birth := coalesce(internal.person_birth_date(v_person), v_birth);
    elsif v_inv.kind = 'minor_claim' then
      v_type := 'parent';
      v_child := pg_catalog.upper(v_inv.child_dem_id);
      v_dem := null;
    end if;
  end if;

  if v_type is null or v_type not in ('active', 'senior', 'advisor', 'parent') then
    perform internal.accounts_invalid('validation.selectOption', 'memberType');
  end if;
  if v_first = '' or v_last = '' then
    perform internal.accounts_invalid('validation.required', case when v_first = '' then 'firstName' else 'lastName' end);
  end if;
  if pg_catalog.char_length(v_first) > 60 or pg_catalog.char_length(v_last) > 60 then
    perform internal.accounts_invalid('validation.tooLong', case when pg_catalog.char_length(v_first) > 60 then 'firstName' else 'lastName' end);
  end if;
  if v_birth is null then
    perform internal.accounts_invalid('validation.invalidDate', 'birthDate');
  end if;
  v_problem := internal.accounts_age_problem(v_type, v_birth);
  if v_problem is not null and (v_problem ->> 'blocking')::boolean then
    perform internal.accounts_invalid(v_problem ->> 'key', 'birthDate');
  end if;
  if v_inv.kind = 'claim' then
    -- under 18 on the Sofia date: a parent's address is required; the claim of a minor is never pre-approved
    v_age := internal.age_on(v_birth, internal.sofia_date());
    if v_age < app.limit('ADULT_AGE') then
      v_parent := pg_catalog.lower(pg_catalog.btrim(coalesce(p ->> 'parentEmail', '')));
      if v_parent !~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$' or pg_catalog.char_length(v_parent) > 254 or v_parent = v_email then
        perform internal.accounts_invalid('peopleDb.errors.parentEmailRequired', 'parentEmail');
      end if;
      if v_inv.pre_approved then
        update public.invitations set pre_approved = false where id = v_inv.id;
      end if;
    end if;
  end if;
  -- owner 2027-01-02: a parent's chapter follows the child. When the child's DeM ID is known (a member account first, then
  -- a person record) in an active, non-fictional chapter, that chapter is used and the one in the form is ignored. An
  -- unknown DeM ID changes nothing and is not reported (this call is anonymous), so the form's "child's chapter" stays the
  -- fallback; the link made at approval moves the parent to the child's chapter in any case (20260101986110).
  if v_type = 'parent' and v_child is not null then
    select c.chapter_id into v_child_chapter
      from public.members c join public.chapters ch on ch.id = c.chapter_id and ch.status = 'active' and not ch.is_fictional
     where pg_catalog.upper(c.dem_id) = v_child and c.member_type <> 'parent' and c.status in ('active', 'pending')
     order by (c.status = 'active') desc, c.user_id limit 1;
    if v_child_chapter is null then
      select pr.chapter_id into v_child_chapter
        from public.person_records pr join public.chapters ch on ch.id = pr.chapter_id and ch.status = 'active' and not ch.is_fictional
       where pg_catalog.upper(pr.dem_id) = v_child
       order by pr.id limit 1;
    end if;
    if v_child_chapter is not null then
      v_chapter := v_child_chapter;
    end if;
  end if;
  if v_chapter is null or not exists (select 1 from public.chapters c where c.id = v_chapter and c.status = 'active' and not c.is_fictional) then
    perform internal.accounts_invalid('validation.selectOption', 'chapterId');
  end if;
  if v_type = 'parent' then
    if v_child is null then
      perform internal.accounts_invalid('signup.errors.childDemIdRequired', 'childDemId');
    elsif not internal.valid_dem_id(v_child) then
      perform internal.accounts_invalid('signup.errors.demIdFormat', 'childDemId');
    end if;
    v_dem := null;
  else
    if v_dem is null then
      -- owner 2027-01-02: a national invitation lets the person sign up without a DeM ID (added later by national staff)
      if v_token = '' or not internal.invitation_dem_id_optional(v_inv) then
        perform internal.accounts_invalid('signup.errors.demIdRequired', 'demId');
      end if;
    elsif not internal.valid_dem_id(v_dem) then
      perform internal.accounts_invalid('signup.errors.demIdFormat', 'demId');
    end if;
    v_child := null;
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$' or pg_catalog.char_length(v_email) > 254 then
    perform internal.accounts_invalid('validation.invalidEmail', 'email');
  end if;
  if v_phone !~ '^\+[1-9][0-9]{7,14}$' then
    perform internal.accounts_invalid('messages.validation.phoneFormat', 'phone');
  end if;
  if pg_catalog.char_length(v_password) < 10 or pg_catalog.char_length(v_password) > 128
     or v_password !~ '[a-z]' or v_password !~ '[A-Z]' or v_password !~ '[0-9]' or v_password !~ '[^A-Za-z0-9]' then
    perform internal.accounts_invalid('validation.passwordTooWeak', 'password');
  end if;

  -- Consents: privacy and terms are required, photo is optional; a ticked box must carry the current version.
  foreach v_kind in array array['privacy', 'terms', 'photo'] loop
    select d.version into v_current from public.consent_documents d where d.kind = v_kind and d.is_current;
    if coalesce(p #>> array['consents', v_kind], 'false') = 'true' then
      if v_current is distinct from (p #>> array['consentVersions', v_kind]) then
        perform internal.accounts_invalid('signup.errors.consentRequired', 'consents.' || v_kind);
      end if;
      v_versions := v_versions || pg_catalog.jsonb_build_object(v_kind, v_current);
    elsif v_kind <> 'photo' then
      perform internal.accounts_invalid('signup.errors.consentRequired', 'consents.' || v_kind);
    end if;
  end loop;

  -- Rate limit: 6 starts per hour per e-mail and phone, 10 per address (literals private to this function).
  perform internal.rate_limit_hit('email', v_email, 6);
  perform internal.rate_limit_hit('phone', v_phone, 6);
  if p_ip is not null and pg_catalog.btrim(p_ip) <> '' then
    perform internal.rate_limit_hit('ip', p_ip, 10);  -- owner 2027-01-02 (was 6)
  end if;

  insert into public.signup_drafts (member_type, first_name, last_name, birth_date, chapter_id, dem_id, child_dem_id, email, phone,
                                    password_hash, invitation_id, consents, email_code_hash, phone_code_hash, expires_at, last_sent_at, language, parent_email)
  values (v_type, v_first, v_last, v_birth, v_chapter, v_dem, v_child, v_email, v_phone,
          extensions.crypt(v_password, extensions.gen_salt('bf', 8)), v_inv.id, v_versions,
          p_email_code_hash, p_phone_code_hash, v_expires, internal.now(), v_lang, v_parent)
  returning id into v_id;
  return pg_catalog.jsonb_build_object('signupId', v_id, 'expiresAt', internal.iso(v_expires));
end $$;

-- ---- activate_pending: 20260101930350 with the staff invitation's empty DeM ID ---------------------------------------
create or replace function internal.activate_pending(p_uid uuid, p_actor uuid, p_via text, p_request_id uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m public.members%rowtype;
  r public.signup_requests%rowtype;
  v_child public.members%rowtype;
  v_birth date;
  v_problem jsonb;
  v_dem text;
  v_children uuid[] := '{}';
begin
  select * into m from public.members where user_id = p_uid for update;
  if not found then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if m.status <> 'pending' then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'invalid_transition');
  end if;
  select * into r from public.signup_requests where user_id = p_uid for update;
  if not found then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;

  select p.birth_date into v_birth from public.member_private p where p.user_id = p_uid;
  v_problem := internal.accounts_age_problem(m.member_type, v_birth);
  if v_problem is not null and (v_problem ->> 'blocking')::boolean then
    perform internal.raise_validation(v_problem ->> 'key', pg_catalog.jsonb_build_object('field', 'birthDate'));
  end if;

  if m.member_type = 'parent' then
    -- The child is resolved server-side (bug 1): active, not a parent, matched by DeM ID.
    select c.* into v_child from public.members c
     where upper(c.dem_id) = upper(r.child_dem_id) and c.member_type <> 'parent' and c.status = 'active'
       and c.user_id <> p_uid;
    if not found then
      -- The typed DeM ID is unverified. When an administrator linked this parent to an active child (an open link of
      -- source 'admin' or 'minor_claim'), that link is the trust step and names the child.
      select c.* into v_child
        from public.parent_child_links l
        join public.members c on c.user_id = l.child_id
       where l.parent_id = p_uid and l.ended_at is null and l.source in ('admin', 'minor_claim')
         and c.member_type <> 'parent' and c.status = 'active' and c.user_id <> p_uid
       order by l.created_at, l.id limit 1;
    end if;
    if not found then
      perform internal.raise_conflict('signup.errors.childNotFound');
    end if;
    if p_actor is not null
       and not internal.can_for(p_actor, 'account.verify', pg_catalog.jsonb_build_object('chapterId', v_child.chapter_id), internal.now()) then
      perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
    end if;
    -- Link first; the foundation trigger accepts a parent that is pending or active and an active child.
    perform internal.link_parent_child(p_uid, v_child.user_id, 'verification', p_actor);
    v_children := array[v_child.user_id];
    v_dem := null;
  else
    v_dem := upper(r.claimed_dem_id);
    -- owner 2027-01-02: an account that came through a staff invitation may open without a DeM ID ("DeM ID pending");
    -- national staff add it later with member_dem_id_set. signup_start lets only a national invitation get this far.
    if v_dem is null and not exists (select 1 from public.invitations i
                                      where i.id = r.invitation_id and i.kind = 'staff' and i.member_type <> 'parent') then
      perform internal.raise_validation('signup.errors.demIdRequired', pg_catalog.jsonb_build_object('field', 'demId'));
    end if;
    if v_dem is not null and not internal.valid_dem_id(v_dem) then
      perform internal.raise_validation('signup.errors.demIdRequired', pg_catalog.jsonb_build_object('field', 'demId'));
    end if;
    if exists (select 1 from public.members o where upper(o.dem_id) = v_dem and o.user_id <> p_uid) then
      perform internal.raise_conflict('accounts.errors.demIdTaken');
    end if;
  end if;

  update public.members
     set status = 'active', dem_id = v_dem, joined_at = internal.today(),
         status_changed_at = internal.now(), status_changed_by = p_actor, status_reason = null
   where user_id = p_uid;
  insert into public.member_status_events (user_id, from_status, to_status, reason, actor_id, request_id)
  values (p_uid, 'pending', 'active', p_via, p_actor, p_request_id);
  delete from public.signup_requests where user_id = p_uid;

  perform internal.audit_append('account.approved', 'member', p_uid::text, m.chapter_id, p_uid,
    'messages.audit.accountApproved', pg_catalog.jsonb_build_object('name', m.display_name_en),
    pg_catalog.jsonb_build_object('memberType', m.member_type, 'linkedChildIds', pg_catalog.to_jsonb(v_children), 'via', p_via),
    p_actor, p_actor is null, p_request_id);
  perform internal.notify_users(array[p_uid], 'account', 'messages.notifications.accountVerified', '{}', null, p_actor);
end $$;

-- ---- invitation_preview: 20260101930080 with demIdOptional ----------------------------------------------------------
create or replace function public.invitation_preview(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  i public.invitations%rowtype;
  v_chapter public.chapters%rowtype;
  v_local text;
  v_person public.person_records%rowtype;
  v_birth date;
  v_age int;
  v_needs boolean := false;
  v_minor boolean := false;
begin
  select * into i from public.invitations x
   where x.token_hash = internal.invitation_token_hash(coalesce(p_token, ''))
     and x.status = 'pending' and x.expires_at > internal.now();
  if not found then
    perform internal.raise_not_found('invitations.errors.invalidLink');
  end if;
  if i.kind = 'claim' then
    select * into v_person from public.person_records x where x.id = i.person_id;
    if not found or internal.person_claim_state(v_person) in ('claimed', 'minor_waiting') then
      perform internal.raise_not_found('invitations.errors.invalidLink');
    end if;
    i.chapter_id := v_person.chapter_id;
    v_birth := internal.person_birth_date(v_person);
    v_needs := v_birth is null;
    v_age := internal.age_on(v_birth, internal.sofia_date());
    v_minor := case when v_birth is not null then v_age < app.limit('ADULT_AGE') else v_person.member_type = 'active' end;
  end if;
  select * into v_chapter from public.chapters c where c.id = i.chapter_id;
  v_local := pg_catalog.split_part(i.email::text, '@', 1);
  return pg_catalog.jsonb_build_object(
    'valid', true,
    'chapterName', internal.loc(v_chapter.name_en, v_chapter.name_bg),
    'memberType', i.member_type,
    'inviterName', i.inviter_name,
    'expiresAt', internal.iso(i.expires_at),
    'emailHint', pg_catalog.left(v_local, 1) || '***@' || pg_catalog.split_part(i.email::text, '@', 2),
    'kind', i.kind,
    'needsBirthDate', v_needs,
    'isMinor', v_minor,
    'underParentConsentAge', v_birth is not null and v_age < app.limit('PARENT_CONSENT_AGE'),
    'requiresParentEmail', v_minor,
    'demIdOptional', internal.invitation_dem_id_optional(i));
end $$;


-- ---- DeM ID pending: the list -----------------------------------------------------------------------------------------
-- Accounts of members who are not parents and have no DeM ID yet, for national account.verify holders. No contact data.
create function public.member_dem_id_pending_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_items jsonb;
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  if not app.can_national('account.verify') then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'userId', m.user_id,
           'displayName', internal.loc(m.display_name_en, m.display_name_bg),
           'chapterId', m.chapter_id,
           'memberType', m.member_type,
           'status', m.status,
           'createdAt', internal.iso(m.created_at),
           'viaInvitation', exists (select 1 from public.invitations i where i.accepted_user_id = m.user_id and i.kind = 'staff'))
         order by m.created_at, m.user_id), '[]'::jsonb)
    into v_items
    from public.members m
   where m.member_type <> 'parent' and m.dem_id is null and m.status in ('active', 'suspended');
  return pg_catalog.jsonb_build_object('items', v_items, 'total', pg_catalog.jsonb_array_length(v_items));
end $$;

-- ---- DeM ID pending: adding the ID ------------------------------------------------------------------------------------
-- member_dem_id_set(user, DeM ID, link the registry record that holds it?, request id) -> {userId, demId, personId, linked}.
-- Only an empty ID is filled (a wrong ID is a correction for the registry, not this screen). Refusals, in order:
-- format, not found, a parent, already set, held by another member or a pending invitation, held by a record another
-- account claimed, held by a record while the account already has another one, and held by an unclaimed record without
-- p_link_record (accounts.errors.demIdRecordExists: the screen asks, then calls again with p_link_record), and an own
-- record that holds another ID (accounts.errors.demIdOtherRecord). An own record without an ID takes it and is re-keyed
-- by it (import_key), so a later DeMolay International import updates that record.
create function public.member_dem_id_set(p_user_id uuid, p_dem_id text, p_link_record boolean default false,
                                         p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_dem text := nullif(pg_catalog.upper(pg_catalog.btrim(coalesce(p_dem_id, ''))), '');
  m public.members%rowtype;
  mp public.member_private%rowtype;
  v_own public.person_records%rowtype;
  v_holder public.person_records%rowtype;
  v_person uuid;
  v_linked boolean := false;
  v_created boolean := false;
  v_rekeyed boolean := false;
  v_inv record;
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  if not app.can_national('account.verify') then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  -- replay: same actor, same action, same request id -> nothing is written
  if internal.audit_replay(v_uid, p_request_id, 'member.dem_id_set') then
    select * into m from public.members x where x.user_id = p_user_id;
    return pg_catalog.jsonb_build_object('userId', p_user_id, 'demId', m.dem_id,
      'personId', (select x.id from public.person_records x where x.claimed_user_id = p_user_id limit 1), 'linked', false);
  end if;
  -- the registry's own rule (3 to 20 letters, digits or dashes) and the accounts rule
  if v_dem is null or not internal.valid_dem_id(v_dem) or v_dem !~ '^[0-9A-Z-]{3,20}$' then
    perform internal.accounts_invalid('signup.errors.demIdFormat', 'demId');
  end if;

  select * into m from public.members x where x.user_id = p_user_id for update;
  if not found then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if m.member_type = 'parent' then
    perform internal.accounts_invalid('accounts.errors.demIdParent', 'demId');
  end if;
  if m.dem_id is not null then
    perform internal.raise_conflict('accounts.errors.demIdAlreadySet');
  end if;
  -- only a decided account: approving a pending one copies the signup's claimed ID over
  -- members.dem_id, and rejecting it would leave a manual registry record behind
  if m.status not in ('active', 'suspended') then
    perform internal.raise_conflict('accounts.errors.demIdNotActive');
  end if;
  if exists (select 1 from public.members o where upper(o.dem_id) = v_dem and o.user_id <> p_user_id)
     or exists (select 1 from public.signup_requests s where upper(s.claimed_dem_id) = v_dem and s.user_id <> p_user_id) then
    perform internal.raise_conflict('accounts.errors.demIdTaken');
  end if;
  if exists (select 1 from public.invitations i where i.status = 'pending' and i.expires_at > internal.now()
              and upper(i.dem_id) = v_dem and i.kind <> 'claim') then
    perform internal.raise_conflict('invitations.errors.alreadyInvited');
  end if;

  select * into v_own from public.person_records x where x.claimed_user_id = p_user_id order by x.claimed_at, x.id limit 1 for update;
  select * into v_holder from public.person_records x where upper(x.dem_id) = v_dem for update;
  if v_holder.id is not null and v_holder.id is distinct from v_own.id then
    if internal.person_claim_state(v_holder) in ('claimed', 'minor_waiting') then
      perform internal.raise_conflict('accounts.errors.demIdRecordClaimed');
    end if;
    if v_own.id is not null then
      perform internal.raise_conflict('accounts.errors.demIdOtherRecord');
    end if;
    if not coalesce(p_link_record, false) then
      perform internal.raise_conflict('accounts.errors.demIdRecordExists');
    end if;
    -- The record's own claim link is no longer needed: the person already has an account.
    for v_inv in select i.id, i.chapter_id, i.member_type from public.invitations i
                  where i.person_id = v_holder.id and i.kind = 'claim' and i.status = 'pending' for update loop
      update public.invitations set status = 'revoked', revoked_at = internal.now() where id = v_inv.id;
      perform internal.audit_append('invitation.revoked', 'invitation', v_inv.id::text, v_inv.chapter_id, null,
        'accounts.audit.invitationRevoked', pg_catalog.jsonb_build_object('memberType', v_inv.member_type),
        pg_catalog.jsonb_build_object('memberType', v_inv.member_type, 'reason', 'account_linked'), v_uid, false);
    end loop;
    update public.person_records
       set claimed_user_id = p_user_id, claimed_at = internal.now(), claim_step = 'done', claim_confirmed_at = internal.now()
     where id = v_holder.id;
    v_person := v_holder.id;
    v_linked := true;
  elsif v_own.id is not null then
    -- The account's own record holds another ID: that is a registry correction, not this screen.
    if v_own.dem_id is not null and pg_catalog.upper(v_own.dem_id) <> v_dem then
      perform internal.raise_conflict('accounts.errors.demIdOtherRecord');
    end if;
    -- A record without an ID (a ledger-only person, import_key 'ledger-row-N') takes the ID and is keyed by it, the key
    -- the people import gives a DeMolay International row, so a later import updates it instead of colliding with it.
    if v_own.dem_id is null then
      update public.person_records set dem_id = v_dem, import_key = v_dem where id = v_own.id;
      v_rekeyed := true;
    end if;
    v_person := v_own.id;
  else
    -- No record holds the ID: a manual record keyed as the people import keys a DeMolay International row (the DeM ID),
    -- so a later import updates this record instead of adding a second person.
    select * into mp from public.member_private x where x.user_id = p_user_id;
    insert into public.person_records (dem_id, import_key, first_name_en, last_name_en, member_type, chapter_id, birth_date,
                                       birth_date_self_declared, email, phone, source, claimed_user_id, claimed_at, claim_step,
                                       claim_confirmed_at, is_fictional)
    values (v_dem, v_dem, pg_catalog.left(m.first_name_en, 80), pg_catalog.left(m.last_name_en, 80), m.member_type, m.chapter_id,
            mp.birth_date, mp.birth_date is not null, mp.email, pg_catalog.left(mp.phone, 40), 'manual', p_user_id, internal.now(),
            'done', internal.now(), m.is_fictional)
    returning id into v_person;
    insert into public.person_restricted (person_id) values (v_person);
    v_created := true;
  end if;

  update public.members set dem_id = v_dem where user_id = p_user_id;
  if v_linked or v_created then
    perform internal.audit_append('person.account_linked', 'person', v_person::text, m.chapter_id, p_user_id,
      'peopleDb.audit.accountLinked', '{}', pg_catalog.jsonb_build_object('created', v_created, 'via', 'dem_id'), v_uid, false);
  end if;
  perform internal.audit_append('member.dem_id_set', 'member', p_user_id::text, m.chapter_id, p_user_id,
    'accounts.audit.demIdSet', pg_catalog.jsonb_build_object('name', m.display_name_en),
    pg_catalog.jsonb_build_object('linkedRecord', v_linked, 'createdRecord', v_created, 'rekeyedRecord', v_rekeyed), v_uid, false,
    p_request_id);
  return pg_catalog.jsonb_build_object('userId', p_user_id, 'demId', v_dem, 'personId', v_person, 'linked', v_linked);
end $$;

revoke all on function public.member_dem_id_pending_list(), public.member_dem_id_set(uuid, text, boolean, uuid) from public, anon;
grant execute on function public.member_dem_id_pending_list(), public.member_dem_id_set(uuid, text, boolean, uuid) to authenticated;
