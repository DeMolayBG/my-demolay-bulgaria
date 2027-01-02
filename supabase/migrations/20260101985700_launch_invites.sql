-- Launch invitations (2027-01-02): one claim link to every pre-loaded person at go-live, sent in throttled chunks by
-- the operator's script (scripts/launch-invites) through the claim-send function, independent of the rollout waves.
--
--  * person_records gains claim_delivery ('pending' while a link is being mailed, 'sent', 'failed') and
--    claim_delivered_at. A link is marked pending in the same transaction that creates it, and service_claim_delivery
--    records the outcome once the mail went out or failed. A link still pending after LAUNCH_IN_FLIGHT_MINUTES lost its
--    sender (no outcome was recorded): it is listed as "unknown" and re-sent only when forced, so a crash never mails a
--    person twice without the operator deciding it. A failed link is retried by a run that starts at least
--    LAUNCH_IN_FLIGHT_MINUTES later (retry_later until then), so one bad address is not retried chunk after chunk.
--  * internal.launch_class puts each record in one bucket. service_launch_preview (counts per chapter, DeM IDs and
--    record ids, never a name or an address) and service_launch_claim_batch (at most LAUNCH_CHUNK_MAX links per call)
--    both use it, so the dry run and the send cannot drift.
--  * A person is never mailed twice within p_days (default 14) of the last delivered link, or of the last link of the
--    wave path (claim_sent_at, before this change), unless forced. A failed delivery is retried by the next run.
--  * Every link is audited when it is created for mailing: one person.claim_sent row per person (ids only); whether the
--    mail went out is claim_delivery. The request id sits on the first row of a call, so a repeated call is a replay
--    and creates nothing. A corrected address gets a new invitation: the link to the old address is revoked.
--  * No DeM ID means no link: signup_start refuses a claim of a record without one. Those records are listed by
--    record id for the owner.

alter table public.person_records
  add column claim_delivery text check (claim_delivery in ('pending', 'sent', 'failed')),
  add column claim_delivered_at timestamptz;
comment on column public.person_records.claim_delivery is
  'State of the last claim link mail: pending (being sent, or its sender was lost), sent, failed. Null: never tracked.';
comment on column public.person_records.claim_delivered_at is 'When the last claim link mail was accepted by the provider.';

create function internal.launch_const(p_name text) returns int
language sql immutable set search_path = '' as $$
  select case p_name
    when 'LAUNCH_CHUNK_MAX' then 25
    when 'LAUNCH_DAYS_DEFAULT' then 14
    when 'LAUNCH_DAYS_MAX' then 365
    when 'LAUNCH_PREVIEW_LIMIT_MAX' then 2000
    when 'LAUNCH_IN_FLIGHT_MINUTES' then 15
  end
$$;

-- The bucket of one record: claimed, no_email, no_dem_id, retry_later, in_flight, unknown, address_in_use, recent,
-- invited or eligible. p_resend includes people whose link is still valid (a reminder, with a new link); p_force also ignores
-- p_days and re-sends an unknown delivery.
create function internal.launch_class(p public.person_records, p_days int, p_resend boolean, p_force boolean) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  v_state text := internal.person_claim_state(p);
  v_last timestamptz;
begin
  if v_state in ('claimed', 'minor_waiting') then
    return 'claimed';
  end if;
  if p.email is null or pg_catalog.btrim(p.email::text) = '' then
    return 'no_email';
  end if;
  if p.dem_id is null then
    return 'no_dem_id';
  end if;
  -- a link that just failed waits for the next run, so one bad address is not retried chunk after chunk
  if p.claim_delivery = 'failed'
     and p.claim_sent_at > internal.now() - pg_catalog.make_interval(mins => internal.launch_const('LAUNCH_IN_FLIGHT_MINUTES')) then
    return 'retry_later';
  end if;
  if p.claim_delivery = 'pending' then
    if p.claim_sent_at > internal.now() - pg_catalog.make_interval(mins => internal.launch_const('LAUNCH_IN_FLIGHT_MINUTES')) then
      return 'in_flight';
    end if;
    if not p_force then
      return 'unknown';
    end if;
  end if;
  -- another invitation holds the address or the DeM ID (a sibling's record, a staff invitation): one pending invitation
  -- per address and per DeM ID (invitations_pending_email_key, invitations_pending_dem_id_key). A lapsed one is closed by
  -- the batch, except a staff invitation, which keeps its row until an administrator revokes it.
  if exists (select 1 from public.invitations i
              where i.status = 'pending'
                and (i.email = p.email or pg_catalog.upper(i.dem_id) = pg_catalog.upper(p.dem_id))
                and not (i.kind = 'claim' and i.person_id = p.id)
                and (i.expires_at > internal.now() or i.kind = 'staff')) then
    return 'address_in_use';
  end if;
  v_last := case
    when p.claim_delivery = 'sent' then p.claim_delivered_at
    when p.claim_delivery is null then p.claim_sent_at
  end;
  if not p_force and v_last is not null
     and v_last > internal.now() - pg_catalog.make_interval(days => p_days) then
    return 'recent';
  end if;
  if v_state = 'invited' and p.claim_delivery is distinct from 'failed' and not p_resend and not p_force then
    return 'invited';
  end if;
  return 'eligible';
end $$;

-- The options of both service functions, checked once: {days?, resend?, force?, chapterId?, personId?, limit?}. personId
-- narrows a run to one record (a bounce fixed, an unknown delivery checked).
create function internal.launch_options(p jsonb, p_limit_max int) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_days int;
  v_limit int;
begin
  if p is null or pg_catalog.jsonb_typeof(p) <> 'object'
     or exists (select 1 from pg_catalog.jsonb_object_keys(p) k where k not in ('days', 'resend', 'force', 'chapterId', 'personId', 'limit')) then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('options', 'object'));
  end if;
  if (p ? 'days' and pg_catalog.jsonb_typeof(p -> 'days') <> 'number')
     or (p ? 'limit' and pg_catalog.jsonb_typeof(p -> 'limit') <> 'number')
     or (p ? 'resend' and pg_catalog.jsonb_typeof(p -> 'resend') <> 'boolean')
     or (p ? 'force' and pg_catalog.jsonb_typeof(p -> 'force') <> 'boolean')
     or (p ? 'chapterId' and internal.try_uuid(p ->> 'chapterId') is null)
     or (p ? 'personId' and internal.try_uuid(p ->> 'personId') is null) then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('options', 'invalid'));
  end if;
  v_days := coalesce((p ->> 'days')::numeric, internal.launch_const('LAUNCH_DAYS_DEFAULT'))::int;
  v_limit := coalesce((p ->> 'limit')::numeric, p_limit_max)::int;
  if v_days not between 1 and internal.launch_const('LAUNCH_DAYS_MAX') then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('days', 'range'));
  end if;
  if v_limit not between 1 and p_limit_max then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('limit', 'range'));
  end if;
  return pg_catalog.jsonb_build_object(
    'days', v_days, 'limit', v_limit,
    'resend', coalesce((p ->> 'resend')::boolean, false),
    'force', coalesce((p ->> 'force')::boolean, false),
    'chapterId', internal.try_uuid(p ->> 'chapterId'),
    'personId', internal.try_uuid(p ->> 'personId'));
end $$;

-- ---------------------------------------------------------------------------------------------
-- service_launch_preview: what the next runs would send, and the records the owner must look at. Counts per chapter,
-- DeM IDs and record ids only: no name, no address, no link. eligibleDemIds is in send order, so its first `limit`
-- entries are the next run's. Writes nothing.
-- ---------------------------------------------------------------------------------------------
create function public.service_launch_preview(p_actor uuid, p_options jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  o jsonb;
  v_chapter uuid;
  v_person uuid;
  p public.person_records%rowtype;
  v_class text;
  v_age int;
  v_per jsonb := '{}'::jsonb;
  v_totals jsonb := '{}'::jsonb;
  v_eligible jsonb := '[]'::jsonb;
  v_no_email jsonb := '[]'::jsonb;
  v_no_dem jsonb := '[]'::jsonb;
  v_unknown jsonb := '[]'::jsonb;
  v_in_use jsonb := '[]'::jsonb;
  v_minors int := 0;
  v_inactive int := 0;
  v_out jsonb := '[]'::jsonb;
  r record;
begin
  if not internal.people_actor_ok(p_actor, 'system.manage') then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  o := internal.launch_options(p_options, internal.launch_const('LAUNCH_PREVIEW_LIMIT_MAX'));
  v_chapter := (o ->> 'chapterId')::uuid;
  v_person := (o ->> 'personId')::uuid;
  for p in select * from public.person_records x
            where (v_chapter is null or x.chapter_id = v_chapter) and (v_person is null or x.id = v_person)
            order by x.id loop
    v_class := internal.launch_class(p, (o ->> 'days')::int, (o ->> 'resend')::boolean, (o ->> 'force')::boolean);
    v_totals := pg_catalog.jsonb_set(v_totals, array[v_class], pg_catalog.to_jsonb(coalesce((v_totals ->> v_class)::int, 0) + 1), true);
    v_per := pg_catalog.jsonb_set(v_per, array[p.chapter_id::text],
      coalesce(v_per -> p.chapter_id::text, '{}'::jsonb)
        || pg_catalog.jsonb_build_object(v_class, coalesce((v_per -> p.chapter_id::text ->> v_class)::int, 0) + 1,
                                         'records', coalesce((v_per -> p.chapter_id::text ->> 'records')::int, 0) + 1), true);
    case v_class
      when 'eligible' then
        v_eligible := v_eligible || pg_catalog.to_jsonb(pg_catalog.upper(p.dem_id));
        v_age := internal.person_age(p);
        if v_age is not null and v_age < app.limit('ADULT_AGE') then
          v_minors := v_minors + 1;
        end if;
        if internal.person_registry_inactive(p.di_status) then
          v_inactive := v_inactive + 1;
        end if;
      when 'no_email' then
        v_no_email := v_no_email || pg_catalog.jsonb_build_object('recordId', p.id, 'demId', pg_catalog.upper(p.dem_id));
      when 'no_dem_id' then
        v_no_dem := v_no_dem || pg_catalog.jsonb_build_object('recordId', p.id);
      when 'unknown' then
        v_unknown := v_unknown || pg_catalog.jsonb_build_object('recordId', p.id, 'demId', pg_catalog.upper(p.dem_id));
      when 'address_in_use' then
        v_in_use := v_in_use || pg_catalog.jsonb_build_object('recordId', p.id, 'demId', pg_catalog.upper(p.dem_id));
      else
        null;
    end case;
  end loop;
  for r in select c.id, c.name_en from public.chapters c where v_per ? c.id::text order by c.name_en, c.id loop
    v_out := v_out || pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object('chapterId', r.id, 'name', r.name_en) || (v_per -> r.id::text));
  end loop;
  return pg_catalog.jsonb_build_object(
    'options', o,
    'totals', v_totals || pg_catalog.jsonb_build_object('minorsAmongEligible', v_minors, 'inactiveAmongEligible', v_inactive),
    'perChapter', v_out,
    'eligibleDemIds', v_eligible,
    'withoutEmail', v_no_email,
    'withoutDemId', v_no_dem,
    'unknown', v_unknown,
    'addressInUse', v_in_use);
end $$;

-- ---------------------------------------------------------------------------------------------
-- service_launch_claim_batch: creates (or renews) the claim links of up to `limit` (at most LAUNCH_CHUNK_MAX) eligible
-- people and marks each pending. Returns {items: [{invitationId, token, personId}], remaining} once: only the hash of a
-- token is stored. The caller mails each link and reports every outcome with service_claim_delivery.
-- ---------------------------------------------------------------------------------------------
create function public.service_launch_claim_batch(p_actor uuid, p_options jsonb default '{}', p_request_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  o jsonb;
  v_chapter uuid;
  v_person uuid;
  v_days int;
  v_resend boolean;
  v_force boolean;
  v_limit int;
  v_actor public.members%rowtype;
  p public.person_records%rowtype;
  v_inv public.invitations%rowtype;
  v_token text;
  v_age int;
  v_renewed boolean;
  v_sent int := 0;
  v_remaining int := 0;
  v_out jsonb := '[]'::jsonb;
  v_expires timestamptz := internal.now() + pg_catalog.make_interval(days => internal.people_const('CLAIM_TTL_DAYS'));
begin
  if not internal.people_actor_ok(p_actor, 'system.manage') then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  o := internal.launch_options(p_options, internal.launch_const('LAUNCH_CHUNK_MAX'));
  if internal.audit_replay(p_actor, p_request_id, 'person.claim_sent') then
    return pg_catalog.jsonb_build_object('items', '[]'::jsonb, 'remaining', 0, 'replay', true);
  end if;
  v_chapter := (o ->> 'chapterId')::uuid;
  v_person := (o ->> 'personId')::uuid;
  v_days := (o ->> 'days')::int;
  v_resend := (o ->> 'resend')::boolean;
  v_force := (o ->> 'force')::boolean;
  v_limit := (o ->> 'limit')::int;
  select * into v_actor from public.members m where m.user_id = p_actor;

  for p in
    select * from public.person_records x
     where (v_chapter is null or x.chapter_id = v_chapter) and (v_person is null or x.id = v_person)
     order by x.id
       for update skip locked
  loop
    continue when internal.launch_class(p, v_days, v_resend, v_force) <> 'eligible';
    if v_sent >= v_limit then
      v_remaining := v_remaining + 1;
      continue;
    end if;
    v_token := internal.new_invitation_token();
    -- a lapsed invitation of this person, address or DeM ID is closed (a staff one keeps its row, as in the wave batch)
    update public.invitations set status = 'revoked', revoked_at = internal.now()
     where status = 'pending' and expires_at <= internal.now() and kind <> 'staff'
       and (person_id = p.id or email = p.email or pg_catalog.upper(dem_id) = pg_catalog.upper(p.dem_id));
    -- the person's own link to an address (or DeM ID) the record no longer has is closed: the new one goes to the record's
    update public.invitations set status = 'revoked', revoked_at = internal.now()
     where person_id = p.id and kind = 'claim' and status = 'pending'
       and (email is distinct from p.email or pg_catalog.upper(dem_id) is distinct from pg_catalog.upper(p.dem_id));
    update public.invitations set token_hash = internal.invitation_token_hash(v_token), expires_at = v_expires
     where person_id = p.id and kind = 'claim' and status = 'pending'
    returning * into v_inv;
    v_renewed := found;
    if not v_renewed then
      v_age := internal.person_age(p);
      insert into public.invitations (token_hash, email, first_name, last_name, member_type, chapter_id, dem_id, invited_by, inviter_name,
                                      pre_approved, expires_at, kind, person_id)
      values (internal.invitation_token_hash(v_token), p.email, pg_catalog.left(p.first_name_en, 60), pg_catalog.left(p.last_name_en, 60),
              p.member_type, p.chapter_id, pg_catalog.upper(p.dem_id), p_actor,
              internal.loc(v_actor.display_name_en, v_actor.display_name_bg),
              not (v_age is not null and v_age < app.limit('ADULT_AGE')), v_expires, 'claim', p.id)
      returning * into v_inv;
    end if;
    update public.person_records
       set claim_sent_at = internal.now(), claim_send_count = least(claim_send_count + 1, 32767), claim_delivery = 'pending'
     where id = p.id;
    perform internal.audit_append('person.claim_sent', 'person', p.id::text, p.chapter_id, null, 'peopleDb.audit.claimSent', '{}',
      pg_catalog.jsonb_build_object('launch', true, 'renewed', v_renewed), p_actor, false,
      case when v_sent = 0 then p_request_id end);
    v_out := v_out || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('invitationId', v_inv.id, 'token', v_token, 'personId', p.id));
    v_sent := v_sent + 1;
  end loop;
  return pg_catalog.jsonb_build_object('items', v_out, 'remaining', v_remaining);
end $$;

-- ---------------------------------------------------------------------------------------------
-- service_claim_delivery: the outcome of each mailed link, [{personId, invitationId, outcome: 'sent' | 'failed'}]. A
-- failed (or never attempted) link stays valid but unmailed, and the next launch run renews and re-sends it. Only the
-- record whose pending claim invitation is the named one changes, so a late report never touches a newer link.
-- Returns the number of records updated.
-- ---------------------------------------------------------------------------------------------
create function public.service_claim_delivery(p_items jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  e jsonb;
  v_person uuid;
  v_invitation uuid;
  v_outcome text;
  v_count int := 0;
  v_rows int;
begin
  if p_items is null or pg_catalog.jsonb_typeof(p_items) <> 'array'
     or pg_catalog.jsonb_array_length(p_items) > internal.people_const('WAVE_BATCH_MAX') then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('items', 'size'));
  end if;
  for e in select * from pg_catalog.jsonb_array_elements(p_items) loop
    v_person := internal.try_uuid(e ->> 'personId');
    v_invitation := internal.try_uuid(e ->> 'invitationId');
    v_outcome := e ->> 'outcome';
    if v_person is null or v_invitation is null or v_outcome is null or v_outcome not in ('sent', 'failed') then
      perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('items', 'invalid'));
    end if;
    update public.person_records x
       set claim_delivery = v_outcome,
           claim_delivered_at = case when v_outcome = 'sent' then internal.now() else x.claim_delivered_at end
     where x.id = v_person
       and exists (select 1 from public.invitations i
                    where i.id = v_invitation and i.person_id = v_person and i.kind = 'claim' and i.status = 'pending');
    get diagnostics v_rows = row_count;
    v_count := v_count + v_rows;
  end loop;
  return v_count;
end $$;

revoke all on function internal.launch_const(text), internal.launch_class(public.person_records, int, boolean, boolean),
  internal.launch_options(jsonb, int) from public, anon, authenticated;
revoke all on function public.service_launch_preview(uuid, jsonb), public.service_launch_claim_batch(uuid, jsonb, uuid),
  public.service_claim_delivery(jsonb) from public, anon, authenticated;
grant execute on function public.service_launch_preview(uuid, jsonb), public.service_launch_claim_batch(uuid, jsonb, uuid),
  public.service_claim_delivery(jsonb) to service_role;
