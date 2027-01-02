-- Inactive DeMolay International members request access (owner decision of 2 January 2027, band 98, sub-range 9855).
-- Replaces decision 4 of "2026-12-23: Production goes live after M2d" (inactive members cannot sign in: the claim moved
-- them to suspended). An inactive member is not blocked: the claim opens the account as a request that waits in the
-- existing verification queue, and a national verifier (account.verify) approves it or declines it with a reason.
--  * internal.inactive_claim_suspend and its trigger go: an approved request is an ordinary active member. Approval
--    goes through internal.activate_pending, which grants no role, so no earlier role comes back (decision 2026-12-28).
--    A decline erases the pending account (verification_decide) and the record is claimable again (state lost).
--  * signup_finalize (copied from 20260101930410_phone_verification_switch.sql): a claim invitation whose record has
--    di_status "inactive" (any case, trimmed) is never pre-approved, even when sent before this change. The DeM ID of
--    the invitation still wins over a typed one. The verifiers get their own notification that carries ids only
--    (the link's entity id), not the name or the chapter.
--  * internal.verification_row_json (copied from 20260101500050_accounts_verification_rpcs.sql): checks.registryInactive
--    tells the verifier why the request waits.
-- Accounts already suspended with reason inactive_in_registry are not touched here: an administrator reinstates them
-- with set_member_status.

drop trigger members_inactive_claim on public.members;
drop function internal.inactive_claim_suspend();

-- Whether the record claimed (or about to be claimed) by an invitation is listed as inactive in the registry.
create function internal.person_registry_inactive(p_di_status text) returns boolean
language sql immutable set search_path = '' as $$
  select pg_catalog.lower(pg_catalog.btrim(coalesce(p_di_status, ''))) = 'inactive'
$$;
revoke all on function internal.person_registry_inactive(text) from public, anon, authenticated;

create or replace function public.signup_finalize(p_signup_id uuid, p_auth_user_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  d public.signup_drafts%rowtype;
  v_inv public.invitations%rowtype;
  v_dem text;
  v_child text;
  v_name_en text;
  v_chapter_name text;
  v_pre boolean := false;
  v_review boolean := false;
begin
  select * into d from public.signup_drafts where id = p_signup_id for update;
  if not found then
    raise exception using errcode = 'PT404', message = 'signup.errors.expired';
  end if;
  if d.verified_at is null then
    perform internal.accounts_invalid('dbCore.errors.invalidInput', 'signupId');
  end if;

  -- Existing account (same user, e-mail or phone): identical response, nothing written (enumeration).
  if p_auth_user_id is null
     or exists (select 1 from public.members m where m.user_id = p_auth_user_id)
     or exists (select 1 from public.member_private mp where mp.email = d.email
                  or (internal.phone_verification_on() and mp.phone = d.phone)) then
    delete from public.signup_drafts where id = p_signup_id;
    return pg_catalog.jsonb_build_object('status', 'pending_verification');
  end if;

  v_dem := d.dem_id;
  v_child := d.child_dem_id;
  if d.invitation_id is not null then
    select * into v_inv from public.invitations i where i.id = d.invitation_id for update;
    if not found or v_inv.status <> 'pending' or v_inv.expires_at <= internal.now() then
      perform internal.accounts_invalid('invitations.errors.invalidLink', 'invitationToken');
    end if;
    if v_inv.pre_approved then
      -- Bug 1: a typed ID never overrides the invitation row.
      v_dem := pg_catalog.upper(v_inv.dem_id);
      v_child := pg_catalog.upper(v_inv.child_dem_id);
      -- The inviter must still be allowed to approve (re-checked: roles can end after the invite).
      v_pre := internal.can_for(v_inv.invited_by, 'account.verify', pg_catalog.jsonb_build_object('chapterId', v_inv.chapter_id), internal.now());
    end if;
    -- 2027-01-02: a record listed as inactive in the registry is a request for review, never opened by the link.
    if v_inv.kind = 'claim' and exists (select 1 from public.person_records x
                                         where x.id = v_inv.person_id and internal.person_registry_inactive(x.di_status)) then
      v_pre := false;
      v_review := true;
    end if;
  end if;

  v_name_en := d.first_name || ' ' || d.last_name;
  insert into public.members (user_id, username, first_name_en, first_name_bg, last_name_en, last_name_bg,
                              display_name_en, display_name_bg, member_type, status, dem_id, chapter_id, is_fictional, language)
  values (p_auth_user_id, internal.new_username(d.first_name, d.last_name), d.first_name, d.first_name, d.last_name, d.last_name,
          v_name_en, v_name_en, d.member_type, 'pending', null, d.chapter_id, false, d.language);
  insert into public.member_private (user_id, email, phone, birth_date) values (p_auth_user_id, d.email, d.phone, d.birth_date);
  insert into public.member_consents (user_id, kind, version, granted, accepted_at)
  select p_auth_user_id, c.key, c.value #>> '{}', true, d.verified_at from pg_catalog.jsonb_each(d.consents) c
   where pg_catalog.jsonb_typeof(c.value) = 'string';
  insert into public.signup_requests (user_id, chapter_id, submitted_at, email_verified_at, phone_verified_at,
                                      claimed_dem_id, child_dem_id, invitation_id, invited_by)
  values (p_auth_user_id, d.chapter_id, internal.now(), d.verified_at, case when d.phone_code_required then d.verified_at end,
          v_dem, v_child, v_inv.id, v_inv.invited_by);

  perform internal.audit_append('account.signup_submitted', 'member', p_auth_user_id::text, d.chapter_id, p_auth_user_id,
    'accounts.audit.signupSubmitted', pg_catalog.jsonb_build_object('memberType', d.member_type),
    pg_catalog.jsonb_build_object('memberType', d.member_type, 'chapterId', d.chapter_id, 'viaInvitation', d.invitation_id is not null),
    null, true);
  if d.invitation_id is not null then
    update public.invitations
       set status = 'accepted', accepted_at = internal.now(), accepted_user_id = p_auth_user_id
     where id = v_inv.id;
    perform internal.audit_append('invitation.accepted', 'invitation', v_inv.id::text, v_inv.chapter_id, p_auth_user_id,
      'accounts.audit.invitationAccepted', pg_catalog.jsonb_build_object('memberType', v_inv.member_type),
      pg_catalog.jsonb_build_object('memberType', v_inv.member_type, 'preApproved', v_pre), null, true);
  end if;

  perform internal.person_claim_apply(p_signup_id, p_auth_user_id);
  delete from public.signup_drafts where id = p_signup_id;

  if v_pre then
    perform internal.activate_pending(p_auth_user_id, v_inv.invited_by, 'invitation');
    return pg_catalog.jsonb_build_object('status', 'active');
  end if;
  if v_review then
    perform internal.notify_users(internal.audience_with_permission('account.verify', d.chapter_id), 'approvals',
      'messages.notifications.inactiveAccessRequested', '{}',
      pg_catalog.jsonb_build_object('to', '/verification', 'entityType', 'member', 'entityId', p_auth_user_id));
    return pg_catalog.jsonb_build_object('status', 'pending_verification');
  end if;
  select c.name_en into v_chapter_name from public.chapters c where c.id = d.chapter_id;
  perform internal.notify_users(internal.audience_with_permission('account.verify', d.chapter_id), 'approvals',
    'messages.notifications.signupSubmitted', pg_catalog.jsonb_build_object('name', v_name_en, 'chapter', v_chapter_name),
    pg_catalog.jsonb_build_object('to', '/verification', 'entityType', 'member', 'entityId', p_auth_user_id));
  return pg_catalog.jsonb_build_object('status', 'pending_verification');
end $$;

-- ---- the verifier's row: 20260101500050 with checks.registryInactive ------------------------------------------------
create or replace function internal.verification_row_json(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  m public.members%rowtype;
  mp public.member_private%rowtype;
  r public.signup_requests%rowtype;
  v_child public.members%rowtype;
  v_child_found boolean := false;
  v_in_scope boolean := false;
  v_child_json jsonb := null;
  v_problem jsonb;
begin
  select * into m from public.members where user_id = p_user;
  select * into mp from public.member_private where user_id = p_user;
  select * into r from public.signup_requests where user_id = p_user;
  v_problem := internal.accounts_age_problem(m.member_type, mp.birth_date);

  if m.member_type = 'parent' then
    select c.* into v_child from public.members c
     where upper(c.dem_id) = upper(r.child_dem_id) and c.member_type <> 'parent' and c.status = 'active' and c.user_id <> p_user;
    v_child_found := found;
    if v_child_found then
      v_in_scope := app.can_obj('account.verify', v_child.chapter_id);
    end if;
    v_child_json := pg_catalog.jsonb_build_object('found', v_child_found, 'inVerifierScope', v_in_scope)
      || case when v_in_scope then (internal.person_ref(v_child.user_id)) || pg_catalog.jsonb_build_object('chapterId', v_child.chapter_id)
              else '{}'::jsonb end;
  end if;

  return pg_catalog.jsonb_build_object(
    'userId', m.user_id,
    'displayName', internal.loc(m.display_name_en, m.display_name_bg),
    'memberType', m.member_type,
    'chapterId', m.chapter_id,
    'email', mp.email,
    'phone', mp.phone,
    'birthDate', mp.birth_date,
    'consents', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('kind', c.kind, 'version', c.version, 'acceptedAt', internal.iso(c.accepted_at)) order by c.kind)
        from (select distinct on (kind) * from public.member_consents where user_id = p_user order by kind, accepted_at desc, created_at desc) c
       where c.granted), '[]'::jsonb),
    'claimedDemId', r.claimed_dem_id,
    'childDemId', r.child_dem_id,
    'submittedAt', internal.iso(r.submitted_at),
    'emailVerifiedAt', internal.iso(r.email_verified_at),
    'phoneVerifiedAt', internal.iso(r.phone_verified_at),
    'invitedBy', case when r.invited_by is null then null else internal.person_ref(r.invited_by) end,
    'checks', pg_catalog.jsonb_build_object(
      'age', internal.age_on(mp.birth_date, internal.today()),
      'ageProblem', v_problem ->> 'key',
      'demIdHolder', (select internal.person_ref(o.user_id) from public.members o
                       where r.claimed_dem_id is not null and upper(o.dem_id) = upper(r.claimed_dem_id) and o.user_id <> p_user limit 1),
      'child', v_child_json,
      'registryInactive', exists (select 1 from public.person_records x
                                   where x.claimed_user_id = p_user and internal.person_registry_inactive(x.di_status))));
end $$;
