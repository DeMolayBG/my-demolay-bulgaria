-- M2k.1 points: the writes. The switch (sysadmin), recording a catalogue activity (one of the four), the MC's
-- discretion (1 to 30), reversals, exceptional credits and after-close changes (all four seats, the Chairman standing in
-- for a concerned or doubled officer, a sysadmin for a vacant seat), the monthly close (the MC), the sysadmin's
-- after-close change alone, the inactive list's "contacted" mark, the MC's weekly plan and the catalogue (sysadmin).
--
-- Refusal order, mirrored by the mock: PT401 signed out; PT403 account_inactive; PT403 pointsDb.errors.disabled;
-- PT404 the target; PT403 the capacity (notOfficer / notMc / permission_denied); PT403 selfAction; the request-id
-- replay; PT422 the input; PT409 the state (notScorable, termMissing, monthClosed, alreadyRecorded, ...).

-- ---------------------------------------------------------------------------------------------
-- The switch.
-- ---------------------------------------------------------------------------------------------
create function public.points_set_enabled(p_enabled boolean, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.admin_caller();
begin
  if not internal.points_is_admin(v_uid) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'setting.changed') then
    return pg_catalog.jsonb_build_object('enabled', internal.points_enabled());
  end if;
  if coalesce(p_enabled, false) then
    insert into app.settings (key, value, updated_at, updated_by) values ('points_enabled', 'true', internal.now(), v_uid)
    on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by;
  else
    delete from app.settings where key = 'points_enabled';
  end if;
  perform internal.audit_append('setting.changed', 'setting', 'points_enabled', null, null,
    'messages.audit.settingChanged', '{}'::jsonb,
    pg_catalog.jsonb_build_object('key', 'points_enabled', 'enabled', coalesce(p_enabled, false)), v_uid, false, p_request_id);
  return pg_catalog.jsonb_build_object('enabled', coalesce(p_enabled, false));
end $$;

-- ---------------------------------------------------------------------------------------------
-- Shared checks of the officer writes.
-- ---------------------------------------------------------------------------------------------
-- The subject's chapter, or PT404.
create function internal.points_subject_chapter_or_404(p_subject uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v uuid := internal.points_subject_chapter(p_subject);
begin
  if p_subject is null or v is null then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  return v;
end $$;

-- The activity date: given and not in the future (PT422 on activityDate).
create function internal.points_activity_date(p_on date) returns date
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_on is null or p_on > internal.points_today() then
    perform internal.raise_validation('pointsDb.errors.futureDate', pg_catalog.jsonb_build_object('activityDate', 'pointsDb.errors.futureDate'));
  end if;
  return p_on;
end $$;

-- The brother is scored on the date (PT409 notScorable) and a term covers it (PT409 termMissing). Returns the term.
create function internal.points_term_for(p_subject uuid, p_chapter uuid, p_on date) returns public.office_terms
language plpgsql stable security definer set search_path = '' as $$
declare
  t public.office_terms%rowtype;
begin
  if not internal.points_scorable(p_subject, p_chapter, p_on) then
    perform internal.raise_conflict('pointsDb.errors.notScorable');
  end if;
  t := internal.points_term(p_chapter, p_on);
  if t.id is null then
    perform internal.raise_conflict('pointsDb.errors.termMissing');
  end if;
  return t;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Recording a catalogue activity: one of the four, never for himself, once per brother, activity and date.
-- ---------------------------------------------------------------------------------------------
create function public.points_record(
  p_subject uuid, p_category text, p_activity_date date, p_reason text, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.points_caller();
  v_chapter uuid := internal.points_subject_chapter_or_404(p_subject);
  v_caps text[] := internal.points_capacities(v_uid, v_chapter);
  c app.points_categories%rowtype;
  t public.office_terms%rowtype;
  e public.points_entries%rowtype;
  v_reason text;
begin
  if cardinality(v_caps) = 0 then
    perform internal.raise_forbidden('pointsDb.errors.notOfficer', 'not_officer');
  end if;
  if internal.points_is_self(v_uid, p_subject) then
    perform internal.raise_forbidden('pointsDb.errors.selfAction', 'self_action');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'points.recorded') then
    select * into e from public.points_entries x
     where x.subject_key = p_subject and x.category_code = p_category and x.source = 'recorded' and x.kind = 'award'
     order by x.created_at desc limit 1;
    return internal.points_entry_json(e);
  end if;
  select * into c from app.points_categories x where x.code = p_category;
  if not found or not c.active or c.code in ('exceptional', 'discretion') then
    perform internal.raise_validation('pointsDb.errors.categoryNotRecorded', pg_catalog.jsonb_build_object('categoryCode', 'pointsDb.errors.categoryNotRecorded'));
  end if;
  perform internal.points_activity_date(p_activity_date);
  v_reason := internal.points_reason(p_reason);
  t := internal.points_term_for(p_subject, v_chapter, p_activity_date);
  if internal.points_month_closed(v_chapter, internal.points_month_of(p_activity_date)) then
    perform internal.raise_conflict('pointsDb.errors.monthClosed');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('points:' || p_subject::text, 0));
  if exists (select 1 from public.points_entries x
              where x.subject_key = p_subject and x.category_code = p_category and x.activity_date = p_activity_date
                and x.kind = 'award' and x.source in ('recorded', 'minutes', 'attendance', 'after_close')
                and not exists (select 1 from public.points_entries r where r.reverses_id = x.id)) then
    perform internal.raise_conflict('pointsDb.errors.alreadyRecorded');
  end if;
  e := internal.points_write(p_subject, v_chapter, t.id, p_category, p_activity_date, 'award', null, 'recorded', null,
                             v_reason, v_uid, v_caps[1]);
  perform internal.audit_append('points.recorded', 'points_entry', e.id::text, v_chapter, internal.points_user_of(p_subject),
    'pointsDb.audit.recorded', '{}'::jsonb,
    pg_catalog.jsonb_build_object('entryId', e.id, 'category', p_category, 'points', e.points, 'capacity', v_caps[1]),
    v_uid, false, p_request_id);
  return internal.points_entry_json(e);
end $$;

-- ---------------------------------------------------------------------------------------------
-- The MC's discretion: the MC alone, 1 to 30 (×1), with a reason, never for himself.
-- ---------------------------------------------------------------------------------------------
create function public.points_award_discretion(
  p_subject uuid, p_points int, p_reason text, p_activity_date date, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.points_caller();
  v_chapter uuid := internal.points_subject_chapter_or_404(p_subject);
  t public.office_terms%rowtype;
  e public.points_entries%rowtype;
  v_reason text;
begin
  if not ('mc' = any (internal.points_capacities(v_uid, v_chapter))) then
    perform internal.raise_forbidden('pointsDb.errors.notMc', 'not_mc');
  end if;
  if internal.points_is_self(v_uid, p_subject) then
    perform internal.raise_forbidden('pointsDb.errors.selfAction', 'self_action');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'points.discretion_awarded') then
    select * into e from public.points_entries x
     where x.subject_key = p_subject and x.source = 'discretion' and x.created_by = v_uid order by x.created_at desc limit 1;
    return internal.points_entry_json(e);
  end if;
  if p_points is null or p_points < 1 or p_points > 30 then
    perform internal.raise_validation('pointsDb.errors.outOfRange', pg_catalog.jsonb_build_object('points', pg_catalog.jsonb_build_object('min', 1, 'max', 30)));
  end if;
  perform internal.points_activity_date(p_activity_date);
  v_reason := internal.points_reason(p_reason);
  t := internal.points_term_for(p_subject, v_chapter, p_activity_date);
  if internal.points_month_closed(v_chapter, internal.points_month_of(p_activity_date)) then
    perform internal.raise_conflict('pointsDb.errors.monthClosed');
  end if;
  e := internal.points_write(p_subject, v_chapter, t.id, 'discretion', p_activity_date, 'award', null, 'discretion', null,
                             v_reason, v_uid, 'mc', p_points);
  perform internal.audit_append('points.discretion_awarded', 'points_entry', e.id::text, v_chapter,
    internal.points_user_of(p_subject), 'pointsDb.audit.discretionAwarded', '{}'::jsonb,
    pg_catalog.jsonb_build_object('entryId', e.id, 'points', e.points), v_uid, false, p_request_id);
  return internal.points_entry_json(e);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Reversal: one of the four, an award of an open month, never about himself; cancels exactly one award, once.
-- ---------------------------------------------------------------------------------------------
create function public.points_reverse(p_entry uuid, p_reason text, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.points_caller();
  o public.points_entries%rowtype;
  e public.points_entries%rowtype;
  v_caps text[];
  v_reason text;
begin
  select * into o from public.points_entries x where x.id = p_entry;
  if not found or not internal.points_officer_reader(v_uid, o.chapter_id) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  v_caps := internal.points_capacities(v_uid, o.chapter_id);
  if cardinality(v_caps) = 0 then
    perform internal.raise_forbidden('pointsDb.errors.notOfficer', 'not_officer');
  end if;
  if internal.points_is_self(v_uid, o.subject_key) then
    perform internal.raise_forbidden('pointsDb.errors.selfAction', 'self_action');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'points.reversed') then
    select * into e from public.points_entries x where x.reverses_id = o.id;
    return internal.points_entry_json(e);
  end if;
  v_reason := internal.points_reason(p_reason);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('points:' || o.subject_key::text, 0));
  if o.kind <> 'award' then
    perform internal.raise_conflict('pointsDb.errors.invalidReversal');
  end if;
  if exists (select 1 from public.points_entries r where r.reverses_id = o.id) then
    perform internal.raise_conflict('pointsDb.errors.alreadyReversed');
  end if;
  if internal.points_month_closed(o.chapter_id, o.booked_month) then
    perform internal.raise_conflict('pointsDb.errors.monthClosed');
  end if;
  e := internal.points_write(o.subject_key, o.chapter_id, o.term_id, o.category_code, o.activity_date, 'reversal', o.id,
                             'recorded', null, v_reason, v_uid, v_caps[1]);
  perform internal.audit_append('points.reversed', 'points_entry', e.id::text, o.chapter_id, internal.points_user_of(o.subject_key),
    'pointsDb.audit.reversed', '{}'::jsonb, pg_catalog.jsonb_build_object('entryId', e.id, 'reverses', o.id, 'points', o.points),
    v_uid, false, p_request_id);
  return internal.points_entry_json(e);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Proposals. A seat (mc, sc, jc, scribe) is filled by its holder; by the Chairman when the brother holds it himself
-- ("concerned") or when its holders have already voted in another seat ("doubled": one person, one vote); by a
-- sysadmin, with a reason, when it has no holder ("vacant") or needs a stand-in nobody can give.
-- ---------------------------------------------------------------------------------------------
create function internal.points_proposal_live(p public.points_proposals) returns text
language sql stable security definer set search_path = '' as $$
  select case when p.state = 'open' and p.created_at < internal.now() - interval '30 days' then 'expired' else p.state end
$$;

-- The seat's state for a proposal: holders, whether the brother holds it, whether its holders already voted elsewhere.
create function internal.points_seat_needs(p public.points_proposals, p_seat text) returns text
language sql stable security definer set search_path = '' as $$
  with h as (select internal.points_seat_holders(p.chapter_id, p_seat) as holders)
  select case
    when p_seat = any (internal.points_subject_seats(p.subject_key, p.chapter_id)) then 'stand_in'
    when cardinality((select holders from h)) = 0 then 'vacant'
    when not exists (select 1 from unnest((select holders from h)) u
                      where not exists (select 1 from public.points_proposal_votes v where v.proposal_id = p.id and v.user_id = u))
      then 'stand_in'
    else 'holder' end
$$;

-- The seat the actor fills now (null when none), and as what.
create function internal.points_my_seat(p public.points_proposals, p_actor uuid, out seat text, out capacity text)
language plpgsql stable security definer set search_path = '' as $$
declare
  s text;
begin
  if exists (select 1 from public.points_proposal_votes v where v.proposal_id = p.id and v.user_id = p_actor)
     or internal.points_is_self(p_actor, p.subject_key) then
    return;
  end if;
  foreach s in array array['mc', 'sc', 'jc', 'scribe'] loop
    if not exists (select 1 from public.points_proposal_votes v where v.proposal_id = p.id and v.seat = s)
       and p_actor = any (internal.points_seat_holders(p.chapter_id, s))
       and internal.points_seat_needs(p, s) = 'holder' then
      seat := s; capacity := s; return;
    end if;
  end loop;
  if internal.points_is_chairman(p_actor, p.chapter_id) then
    foreach s in array array['mc', 'sc', 'jc', 'scribe'] loop
      if not exists (select 1 from public.points_proposal_votes v where v.proposal_id = p.id and v.seat = s)
         and internal.points_seat_needs(p, s) = 'stand_in' then
        seat := s; capacity := 'chairman'; return;
      end if;
    end loop;
  end if;
end $$;

create function internal.points_proposal_json(p public.points_proposals, p_viewer uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'id', p.id, 'chapterId', p.chapter_id, 'subjectId', p.subject_key,
    'displayName', internal.points_subject_display(p.subject_key),
    'kind', p.kind, 'categoryCode', p.category_code, 'points', p.points, 'reason', p.reason,
    'activityDate', p.activity_date, 'reversesId', p.reverses_id, 'proposerCapacity', p.proposer_capacity,
    'state', internal.points_proposal_live(p), 'createdAt', internal.iso(p.created_at),
    'decidedAt', case when p.decided_at is null then null else internal.iso(p.decided_at) end,
    'seats', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                'seat', s,
                'vote', (select pg_catalog.jsonb_build_object('capacity', v.capacity, 'seat', v.seat, 'vote', v.vote,
                                                              'votedAt', internal.iso(v.voted_at))
                           from public.points_proposal_votes v where v.proposal_id = p.id and v.seat = s),
                'standIn', (select case when v.capacity in ('chairman', 'sysadmin') then v.capacity end
                              from public.points_proposal_votes v where v.proposal_id = p.id and v.seat = s))
                order by o)
                from unnest(array['mc', 'sc', 'jc', 'scribe']) with ordinality x(s, o)),
    'mySeat', case when internal.points_proposal_live(p) = 'open' then (internal.points_my_seat(p, p_viewer)).seat end,
    'mine', p.proposed_by = p_viewer)
$$;

-- Applies an approved proposal (or the sysadmin's change): one ledger row, written as the proposer, booked in the
-- closed month for an after-close change and as any manual row for an exceptional credit.
create function internal.points_apply(p public.points_proposals, p_actor uuid, p_capacity text) returns public.points_entries
language plpgsql security definer set search_path = '' as $$
declare
  o public.points_entries%rowtype;
begin
  if p.kind = 'after_close_reversal' then
    select * into o from public.points_entries x where x.id = p.reverses_id;
    if exists (select 1 from public.points_entries r where r.reverses_id = o.id) then
      perform internal.raise_conflict('pointsDb.errors.alreadyReversed');
    end if;
    return internal.points_write(o.subject_key, o.chapter_id, o.term_id, o.category_code, o.activity_date, 'reversal', o.id,
                                 'after_close', p.id, p.reason, p_actor, p_capacity);
  elsif p.kind = 'after_close_award' then
    return internal.points_write(p.subject_key, p.chapter_id, p.term_id, p.category_code, p.activity_date, 'award', null,
                                 'after_close', p.id, p.reason, p_actor, p_capacity, null,
                                 internal.points_month_of(p.activity_date));
  else
    return internal.points_write(p.subject_key, p.chapter_id, p.term_id, 'exceptional', p.activity_date, 'award', null,
                                 'exceptional', p.id, p.reason, p_actor, p_capacity, p.points);
  end if;
end $$;

-- Builds a proposal row from the input (shared by points_propose and points_admin_apply). The kind follows the input:
-- reversesId: an after-close reversal (its month must be closed); categoryCode: an after-close catalogue award (its
-- month must be closed); otherwise an exceptional credit of 1 to 50.
create function internal.points_proposal_from(p_input jsonb, p_actor uuid, p_capacity text, p_admin boolean)
returns public.points_proposals
language plpgsql security definer set search_path = '' as $$
declare
  p public.points_proposals%rowtype;
  o public.points_entries%rowtype;
  c app.points_categories%rowtype;
  t public.office_terms%rowtype;
  v_subject uuid := internal.try_uuid(p_input ->> 'subjectId');
  v_reverses uuid := internal.try_uuid(p_input ->> 'reversesId');
  v_category text := nullif(p_input ->> 'categoryCode', '');
  v_points int;
  v_on date;
begin
  if v_reverses is not null then
    select * into o from public.points_entries x where x.id = v_reverses;
    if not found or not (p_admin or internal.points_officer_reader(p_actor, o.chapter_id)) then
      perform internal.raise_not_found('dbCore.errors.notFound');
    end if;
    v_subject := o.subject_key;
  end if;
  p.chapter_id := internal.points_subject_chapter_or_404(v_subject);
  if not p_admin and cardinality(internal.points_capacities(p_actor, p.chapter_id)) = 0 then
    perform internal.raise_forbidden('pointsDb.errors.notOfficer', 'not_officer');
  end if;
  if internal.points_is_self(p_actor, v_subject) then
    perform internal.raise_forbidden('pointsDb.errors.selfAction', 'self_action');
  end if;
  p.reason := internal.points_reason(p_input ->> 'reason');
  if v_reverses is not null then
    if o.kind <> 'award' then
      perform internal.raise_conflict('pointsDb.errors.invalidReversal');
    end if;
    if exists (select 1 from public.points_entries r where r.reverses_id = o.id) then
      perform internal.raise_conflict('pointsDb.errors.alreadyReversed');
    end if;
    if not internal.points_month_closed(o.chapter_id, o.booked_month) then
      perform internal.raise_conflict('pointsDb.errors.monthOpen');
    end if;
    p.kind := 'after_close_reversal'; p.category_code := o.category_code; p.points := o.points;
    p.activity_date := o.activity_date; p.term_id := o.term_id; p.reverses_id := o.id;
  else
    begin
      v_on := (p_input ->> 'activityDate')::date;
    exception when others then
      v_on := null;
    end;
    perform internal.points_activity_date(v_on);
    if v_category is not null and v_category <> 'exceptional' then
      select * into c from app.points_categories x where x.code = v_category;
      if not found or not c.active or c.code = 'discretion' then
        perform internal.raise_validation('pointsDb.errors.categoryNotRecorded', pg_catalog.jsonb_build_object('categoryCode', 'pointsDb.errors.categoryNotRecorded'));
      end if;
      t := internal.points_term_for(v_subject, p.chapter_id, v_on);
      if not internal.points_month_closed(p.chapter_id, internal.points_month_of(v_on)) then
        perform internal.raise_conflict('pointsDb.errors.monthOpen');
      end if;
      p.kind := 'after_close_award'; p.category_code := c.code;
      p.points := c.base_points * case when c.official then 2 else 1 end;
    else
      begin
        v_points := (p_input ->> 'points')::int;
      exception when others then
        v_points := null;
      end;
      if v_points is null or v_points < 1 or v_points > 50 then
        perform internal.raise_validation('pointsDb.errors.outOfRange', pg_catalog.jsonb_build_object('points', pg_catalog.jsonb_build_object('min', 1, 'max', 50)));
      end if;
      t := internal.points_term_for(v_subject, p.chapter_id, v_on);
      p.kind := 'exceptional'; p.category_code := 'exceptional'; p.points := v_points;
    end if;
    p.activity_date := v_on; p.term_id := t.id;
  end if;
  p.id := extensions.gen_random_uuid();
  p.person_id := internal.points_person_of(v_subject);
  p.user_id := internal.points_user_of(v_subject);
  p.subject_key := v_subject; -- the generated column is not filled in a record variable
  p.proposed_by := p_actor;
  p.proposer_capacity := coalesce(p_capacity, 'mc');
  p.after_close := p.kind <> 'exceptional';
  p.state := 'open';
  p.created_at := internal.now();
  return p;
end $$;

-- Approves the proposal when every seat approved; notifies and audits. Returns the proposal.
create function internal.points_proposal_settle(p public.points_proposals, p_actor uuid, p_request_id uuid)
returns public.points_proposals
language plpgsql security definer set search_path = '' as $$
declare
  e public.points_entries%rowtype;
  v_user uuid;
begin
  if exists (select 1 from public.points_proposal_votes v where v.proposal_id = p.id and v.vote = 'reject') then
    update public.points_proposals set state = 'rejected', decided_at = internal.now() where id = p.id returning * into p;
    perform internal.audit_append('points.proposal_rejected', 'points_proposal', p.id::text, p.chapter_id, null,
      'pointsDb.audit.proposalRejected', '{}'::jsonb, pg_catalog.jsonb_build_object('proposalId', p.id), p_actor);
    perform internal.notify_users(array[p.proposed_by], 'approvals', 'pointsDb.notifications.proposalRejected', '{}'::jsonb,
      pg_catalog.jsonb_build_object('to', '/chapter/points/manage?tab=proposals', 'entityType', 'points_proposal', 'entityId', p.id), p_actor);
  elsif (select count(*) from public.points_proposal_votes v where v.proposal_id = p.id and v.vote = 'approve') = 4 then
    e := internal.points_apply(p, p.proposed_by, p.proposer_capacity);
    update public.points_proposals set state = 'approved', decided_at = internal.now(), entry_id = e.id
     where id = p.id returning * into p;
    perform internal.audit_append('points.proposal_approved', 'points_proposal', p.id::text, p.chapter_id,
      internal.points_user_of(p.subject_key), 'pointsDb.audit.proposalApproved', '{}'::jsonb,
      pg_catalog.jsonb_build_object('proposalId', p.id, 'entryId', e.id, 'points', e.points), p_actor);
    perform internal.notify_users(array[p.proposed_by], 'approvals', 'pointsDb.notifications.proposalApproved', '{}'::jsonb,
      pg_catalog.jsonb_build_object('to', '/chapter/points/manage?tab=proposals', 'entityType', 'points_proposal', 'entityId', p.id), p_actor);
  end if;
  return p;
end $$;

create function public.points_propose(p_input jsonb, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.points_caller();
  p public.points_proposals%rowtype;
  v_seat record;
  v_notify uuid[];
  v_caps text[];
begin
  if p_input is null or pg_catalog.jsonb_typeof(p_input) <> 'object' then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('input', 'object'));
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'points.proposal_opened') then
    select * into p from public.points_proposals x where x.proposed_by = v_uid order by x.created_at desc limit 1;
    return internal.points_proposal_json(p, v_uid);
  end if;
  -- the capacity is the first of the caller's seats; points_proposal_from refuses a caller who holds none
  v_caps := internal.points_capacities(v_uid, internal.points_subject_chapter(
              coalesce((select x.subject_key from public.points_entries x where x.id = internal.try_uuid(p_input ->> 'reversesId')),
                       internal.try_uuid(p_input ->> 'subjectId'))));
  p := internal.points_proposal_from(p_input, v_uid, v_caps[1], false);
  insert into public.points_proposals (id, chapter_id, term_id, person_id, user_id, kind, category_code, points, reason,
                                       activity_date, reverses_id, proposed_by, proposer_capacity, state, after_close, created_at)
  values (p.id, p.chapter_id, p.term_id, p.person_id, p.user_id, p.kind, p.category_code, p.points, p.reason,
          p.activity_date, p.reverses_id, p.proposed_by, p.proposer_capacity, 'open', p.after_close, p.created_at)
  returning * into p;
  -- the opening is the proposer's approve in his seat
  v_seat := internal.points_my_seat(p, v_uid);
  if v_seat.seat is not null then
    insert into public.points_proposal_votes (proposal_id, seat, capacity, user_id, vote)
    values (p.id, v_seat.seat, v_seat.capacity, v_uid, 'approve');
    update public.points_proposals set proposer_capacity = v_seat.seat where id = p.id returning * into p;
  end if;
  perform internal.audit_append('points.proposal_opened', 'points_proposal', p.id::text, p.chapter_id,
    internal.points_user_of(p.subject_key), 'pointsDb.audit.proposalOpened', '{}'::jsonb,
    pg_catalog.jsonb_build_object('proposalId', p.id, 'kind', p.kind, 'points', p.points), v_uid, false, p_request_id);
  select coalesce(array_agg(distinct u), '{}'::uuid[]) into v_notify
    from (select unnest(internal.points_seat_holders(p.chapter_id, s)) u from unnest(array['mc', 'sc', 'jc', 'scribe']) s
          union select unnest(internal.points_chairmen(p.chapter_id))) x
   where u <> v_uid and not internal.points_is_self(u, p.subject_key);
  perform internal.notify_users(v_notify, 'approvals', 'pointsDb.notifications.proposalOpened', '{}'::jsonb,
    pg_catalog.jsonb_build_object('to', '/chapter/points/manage?tab=proposals', 'entityType', 'points_proposal', 'entityId', p.id), v_uid);
  return internal.points_proposal_json(p, v_uid);
end $$;

create function public.points_vote(
  p_proposal uuid, p_vote text, p_seat text default null, p_reason text default null, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.points_caller();
  p public.points_proposals%rowtype;
  v_seat text;
  v_capacity text;
  v_my record;
  v_reason text;
begin
  select * into p from public.points_proposals x where x.id = p_proposal for update;
  if not found or not internal.points_officer_reader(v_uid, p.chapter_id) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if internal.points_is_self(v_uid, p.subject_key) then
    perform internal.raise_forbidden('pointsDb.errors.selfAction', 'self_action');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'points.proposal_voted') then
    return internal.points_proposal_json(p, v_uid);
  end if;
  if p_vote is null or p_vote not in ('approve', 'reject') then
    perform internal.raise_validation('validation.selectOption', pg_catalog.jsonb_build_object('vote', 'validation.selectOption'));
  end if;
  if internal.points_proposal_live(p) <> 'open' then
    perform internal.raise_conflict('pointsDb.errors.proposalClosed');
  end if;
  if exists (select 1 from public.points_proposal_votes v where v.proposal_id = p.id and v.user_id = v_uid) then
    perform internal.raise_conflict('pointsDb.errors.alreadyVoted');
  end if;
  if p_seat is not null then
    -- a system administrator fills a vacant seat, or one that needs a stand-in, with a reason
    if not internal.points_is_admin(v_uid) then
      perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
    end if;
    if p_seat not in ('mc', 'sc', 'jc', 'scribe')
       or exists (select 1 from public.points_proposal_votes v where v.proposal_id = p.id and v.seat = p_seat)
       or internal.points_seat_needs(p, p_seat) = 'holder' then
      perform internal.raise_conflict('pointsDb.errors.vacantOffice');
    end if;
    v_reason := internal.points_reason(p_reason);
    v_seat := p_seat; v_capacity := 'sysadmin';
  else
    v_my := internal.points_my_seat(p, v_uid);
    if v_my.seat is null then
      if cardinality(internal.points_capacities(v_uid, p.chapter_id)) > 0 or internal.points_is_chairman(v_uid, p.chapter_id) then
        perform internal.raise_conflict('pointsDb.errors.alreadyVoted');
      end if;
      perform internal.raise_forbidden('pointsDb.errors.notOfficer', 'not_officer');
    end if;
    v_seat := v_my.seat; v_capacity := v_my.capacity;
  end if;
  insert into public.points_proposal_votes (proposal_id, seat, capacity, user_id, vote, reason)
  values (p.id, v_seat, v_capacity, v_uid, p_vote, v_reason);
  perform internal.audit_append('points.proposal_voted', 'points_proposal', p.id::text, p.chapter_id, null,
    'pointsDb.audit.proposalVoted', '{}'::jsonb,
    pg_catalog.jsonb_build_object('proposalId', p.id, 'seat', v_seat, 'capacity', v_capacity, 'vote', p_vote),
    v_uid, false, p_request_id);
  p := internal.points_proposal_settle(p, v_uid, p_request_id);
  return internal.points_proposal_json(p, v_uid);
end $$;

create function public.points_withdraw(p_proposal uuid, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.points_caller();
  p public.points_proposals%rowtype;
begin
  select * into p from public.points_proposals x where x.id = p_proposal for update;
  if not found or not internal.points_officer_reader(v_uid, p.chapter_id) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if p.proposed_by <> v_uid then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'points.proposal_withdrawn') then
    return internal.points_proposal_json(p, v_uid);
  end if;
  if internal.points_proposal_live(p) <> 'open' then
    perform internal.raise_conflict('pointsDb.errors.proposalClosed');
  end if;
  update public.points_proposals set state = 'withdrawn', decided_at = internal.now() where id = p.id returning * into p;
  perform internal.audit_append('points.proposal_withdrawn', 'points_proposal', p.id::text, p.chapter_id, null,
    'pointsDb.audit.proposalWithdrawn', '{}'::jsonb, pg_catalog.jsonb_build_object('proposalId', p.id), v_uid, false, p_request_id);
  return internal.points_proposal_json(p, v_uid);
end $$;

-- The sysadmin applies an after-close change alone, with a reason (source after_close, booked in the closed month).
create function public.points_admin_apply(p_input jsonb, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.points_caller();
  p public.points_proposals%rowtype;
  e public.points_entries%rowtype;
begin
  if not internal.points_is_admin(v_uid) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if p_input is null or pg_catalog.jsonb_typeof(p_input) <> 'object' then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('input', 'object'));
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'points.after_close_applied') then
    select * into e from public.points_entries x where x.created_by = v_uid and x.source = 'after_close'
     order by x.created_at desc limit 1;
    return internal.points_entry_json(e);
  end if;
  p := internal.points_proposal_from(p_input, v_uid, 'mc', true);
  if p.kind = 'exceptional' then
    perform internal.raise_conflict('pointsDb.errors.monthOpen');
  end if;
  if p.kind = 'after_close_reversal' then
    e := internal.points_write(p.subject_key, p.chapter_id, p.term_id, p.category_code, p.activity_date, 'reversal',
                               p.reverses_id, 'after_close', null, p.reason, v_uid, 'sysadmin');
  else
    e := internal.points_write(p.subject_key, p.chapter_id, p.term_id, p.category_code, p.activity_date, 'award', null,
                               'after_close', null, p.reason, v_uid, 'sysadmin', null, internal.points_month_of(p.activity_date));
  end if;
  perform internal.audit_append('points.after_close_applied', 'points_entry', e.id::text, p.chapter_id,
    internal.points_user_of(e.subject_key), 'pointsDb.audit.afterCloseApplied', '{}'::jsonb,
    pg_catalog.jsonb_build_object('entryId', e.id, 'kind', e.kind, 'points', e.points, 'month', e.booked_month),
    v_uid, false, p_request_id);
  return internal.points_entry_json(e);
end $$;

-- ---------------------------------------------------------------------------------------------
-- The monthly close: the MC; an ended month of the current term; in order. Notifies the other three officers.
-- ---------------------------------------------------------------------------------------------
create function internal.points_close_check(p_chapter uuid, p_month date, t public.office_terms) returns boolean
language sql stable security definer set search_path = '' as $$
  select t.id is not null
     and p_month = internal.points_month_of(p_month)
     and p_month >= internal.points_month_of(t.starts_on)
     and p_month <= internal.points_month_of(internal.points_term_last_day(t))
     and (p_month + interval '1 month')::date <= internal.points_today()
     and not internal.points_month_closed(p_chapter, p_month)
     and (p_month = internal.points_month_of(t.starts_on)
          or internal.points_month_closed(p_chapter, (p_month - interval '1 month')::date))
$$;

create function public.points_close_month(p_chapter uuid, p_month date, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.points_caller();
  t public.office_terms%rowtype;
  v_notify uuid[];
begin
  if p_chapter is null or not exists (select 1 from public.chapters c where c.id = p_chapter) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if not ('mc' = any (internal.points_capacities(v_uid, p_chapter))) then
    perform internal.raise_forbidden('pointsDb.errors.notMc', 'not_mc');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'points.month_closed') then
    return public.points_console(p_chapter);
  end if;
  t := internal.points_term(p_chapter, internal.points_today());
  if not internal.points_close_check(p_chapter, p_month, t) then
    perform internal.raise_conflict('pointsDb.errors.notClosable');
  end if;
  insert into public.points_month_closes (chapter_id, term_id, month, closed_by) values (p_chapter, t.id, p_month, v_uid);
  perform internal.audit_append('points.month_closed', 'chapter', p_chapter::text, p_chapter, null,
    'pointsDb.audit.monthClosed', pg_catalog.jsonb_build_object('month', p_month),
    pg_catalog.jsonb_build_object('month', p_month, 'termId', t.id), v_uid, false, p_request_id);
  select coalesce(array_agg(distinct u), '{}'::uuid[]) into v_notify
    from (select unnest(internal.points_seat_holders(p_chapter, s)) u from unnest(array['sc', 'jc', 'scribe']) s) x
   where u <> v_uid;
  perform internal.notify_users(v_notify, 'chapter', 'pointsDb.notifications.monthClosed',
    pg_catalog.jsonb_build_object('month', pg_catalog.to_char(p_month, 'YYYY-MM')),
    pg_catalog.jsonb_build_object('to', '/chapter/points/manage?tab=close'), v_uid);
  return public.points_console(p_chapter);
end $$;

-- ---------------------------------------------------------------------------------------------
-- The inactive list's mark: "contacted on <date>" by the caller, no free text; hides the brother for 14 days.
-- ---------------------------------------------------------------------------------------------
create function public.points_inactive_reached(p_subject uuid, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.points_caller();
  v_chapter uuid := internal.points_subject_chapter_or_404(p_subject);
begin
  if not internal.points_officer_reader(v_uid, v_chapter) then
    perform internal.raise_forbidden('pointsDb.errors.notOfficer', 'not_officer');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'points.inactive_contacted') then
    return pg_catalog.jsonb_build_object('subjectId', p_subject, 'contactedOn', internal.points_today());
  end if;
  insert into public.points_inactive_contacts (chapter_id, subject_key, contacted_on, contacted_by)
  values (v_chapter, p_subject, internal.points_today(), v_uid);
  perform internal.audit_append('points.inactive_contacted', 'chapter', v_chapter::text, v_chapter,
    internal.points_user_of(p_subject), 'pointsDb.audit.inactiveContacted', '{}'::jsonb,
    pg_catalog.jsonb_build_object('subjectId', p_subject), v_uid, false, p_request_id);
  return pg_catalog.jsonb_build_object('subjectId', p_subject, 'contactedOn', internal.points_today());
end $$;

-- ---------------------------------------------------------------------------------------------
-- The MC's weekly plan: up to 15 tactics of 1 to 140 characters. Text changes until the Sunday after the week; after
-- that only `done` changes, until the cycle's review week ends. Audited with the counts, never the text.
-- ---------------------------------------------------------------------------------------------
create function internal.points_plan_json(p_chapter uuid, p_week date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  w public.points_week_plans%rowtype;
  t public.office_terms%rowtype := internal.points_term(p_chapter, p_week);
  v_planned int;
  v_done int;
  v_review_end date;
begin
  select * into w from public.points_week_plans x where x.chapter_id = p_chapter and x.week_start = p_week;
  v_planned := coalesce(pg_catalog.jsonb_array_length(w.tactics), 0);
  v_done := coalesce((select count(*) from pg_catalog.jsonb_array_elements(w.tactics) x where (x ->> 'done')::boolean), 0);
  v_review_end := case when t.id is null then p_week + 13
                       else t.starts_on + internal.points_cycle(t.starts_on, p_week) * 91 - 1 end;
  return pg_catalog.jsonb_build_object(
    'chapterId', p_chapter, 'weekStart', p_week, 'tactics', coalesce(w.tactics, '[]'::jsonb),
    'score', case when v_planned = 0 then null else round(v_done::numeric / v_planned, 4) end,
    'editable', internal.points_today() <= p_week + 13,
    'doneEditable', internal.points_today() <= greatest(p_week + 13, v_review_end),
    'updatedAt', case when w.updated_at is null then null else internal.iso(w.updated_at) end);
end $$;

create function public.points_plan_set(p_chapter uuid, p_week_start date, p_tactics jsonb, p_request_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.points_caller();
  t public.office_terms%rowtype;
  w public.points_week_plans%rowtype;
  v_plan jsonb;
  v_tactic jsonb;
  v_done int;
begin
  if p_chapter is null or not exists (select 1 from public.chapters c where c.id = p_chapter) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if not ('mc' = any (internal.points_capacities(v_uid, p_chapter))) then
    perform internal.raise_forbidden('pointsDb.errors.notMc', 'not_mc');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'points.plan_updated') then
    return internal.points_plan_json(p_chapter, p_week_start);
  end if;
  if p_week_start is null or extract(isodow from p_week_start) <> 1 then
    perform internal.raise_validation('pointsDb.errors.notMonday', pg_catalog.jsonb_build_object('weekStart', 'pointsDb.errors.notMonday'));
  end if;
  if p_tactics is null or pg_catalog.jsonb_typeof(p_tactics) <> 'array' or pg_catalog.jsonb_array_length(p_tactics) > 15 then
    perform internal.raise_validation('pointsDb.errors.invalidTactics', pg_catalog.jsonb_build_object('tactics', 'pointsDb.errors.invalidTactics'));
  end if;
  for v_tactic in select value from pg_catalog.jsonb_array_elements(p_tactics) loop
    if pg_catalog.jsonb_typeof(v_tactic) <> 'object' or pg_catalog.jsonb_typeof(v_tactic -> 'done') is distinct from 'boolean'
       or char_length(coalesce(v_tactic ->> 'id', '')) not between 1 and 40
       or char_length(pg_catalog.btrim(coalesce(v_tactic ->> 'text', ''))) not between 1 and 140
       or (v_tactic - 'id' - 'text' - 'done') <> '{}'::jsonb then
      perform internal.raise_validation('pointsDb.errors.invalidTactics', pg_catalog.jsonb_build_object('tactics', 'pointsDb.errors.invalidTactics'));
    end if;
  end loop;
  t := internal.points_term(p_chapter, p_week_start);
  if t.id is null then
    perform internal.raise_conflict('pointsDb.errors.termMissing');
  end if;
  v_plan := internal.points_plan_json(p_chapter, p_week_start);
  select * into w from public.points_week_plans wp where wp.chapter_id = p_chapter and wp.week_start = p_week_start for update;
  if not (v_plan ->> 'editable')::boolean then
    -- only `done` may change: the same ids and texts in the same order
    if not (v_plan ->> 'doneEditable')::boolean
       or (select coalesce(pg_catalog.jsonb_agg(y - 'done'), '[]'::jsonb) from pg_catalog.jsonb_array_elements(p_tactics) y)
          is distinct from
          (select coalesce(pg_catalog.jsonb_agg(y - 'done'), '[]'::jsonb) from pg_catalog.jsonb_array_elements(coalesce(w.tactics, '[]'::jsonb)) y) then
      perform internal.raise_conflict('pointsDb.errors.planLocked');
    end if;
  end if;
  insert into public.points_week_plans (chapter_id, term_id, week_start, tactics, updated_by, updated_at)
  values (p_chapter, t.id, p_week_start, p_tactics, v_uid, internal.now())
  on conflict (chapter_id, week_start) do update set tactics = excluded.tactics, updated_by = excluded.updated_by,
                                                     updated_at = excluded.updated_at, term_id = excluded.term_id;
  select count(*) into v_done from pg_catalog.jsonb_array_elements(p_tactics) y where (y ->> 'done')::boolean;
  perform internal.audit_append('points.plan_updated', 'points_plan', p_chapter::text || ':' || p_week_start::text, p_chapter,
    null, 'pointsDb.audit.planUpdated', '{}'::jsonb,
    pg_catalog.jsonb_build_object('weekStart', p_week_start, 'planned', pg_catalog.jsonb_array_length(p_tactics), 'done', v_done),
    v_uid, false, p_request_id);
  return internal.points_plan_json(p_chapter, p_week_start);
end $$;

-- ---------------------------------------------------------------------------------------------
-- The catalogue (sysadmin): points, official flag and the active switch; new entries take the new values.
-- ---------------------------------------------------------------------------------------------
create function internal.points_category_json(c app.points_categories) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object('code', c.code, 'name', internal.loc(c.name_en, c.name_bg),
    'basePoints', c.base_points, 'official', c.official, 'source', c.source, 'sortOrder', c.sort_order, 'active', c.active)
$$;

create function public.points_catalogue_set(p_code text, p_input jsonb, p_reason text, p_request_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.points_caller();
  c app.points_categories%rowtype;
  v_reason text;
  v_base int;
  v_version int;
begin
  if not internal.points_is_admin(v_uid) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  select * into c from app.points_categories x where x.code = p_code for update;
  if not found or c.code in ('exceptional', 'discretion') then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'points.catalogue_changed') then
    return internal.points_category_json(c);
  end if;
  v_reason := internal.points_reason(p_reason);
  begin
    v_base := (p_input ->> 'basePoints')::int;
  exception when others then
    v_base := null;
  end;
  if v_base is null or v_base < 1 or v_base > 100 or pg_catalog.jsonb_typeof(p_input -> 'official') is distinct from 'boolean'
     or pg_catalog.jsonb_typeof(p_input -> 'active') is distinct from 'boolean' then
    perform internal.raise_validation('pointsDb.errors.outOfRange', pg_catalog.jsonb_build_object('basePoints', pg_catalog.jsonb_build_object('min', 1, 'max', 100)));
  end if;
  select coalesce(max(version), 0) + 1 into v_version from app.points_catalogue_versions;
  insert into app.points_catalogue_versions (version, effective_from, changed_by, reason)
  values (v_version, internal.points_today(), v_uid, v_reason);
  update app.points_categories set base_points = v_base, official = (p_input ->> 'official')::boolean,
         active = (p_input ->> 'active')::boolean, version = v_version
   where code = c.code returning * into c;
  perform internal.audit_append('points.catalogue_changed', 'setting', 'points_catalogue', null, null,
    'pointsDb.audit.catalogueChanged', '{}'::jsonb,
    pg_catalog.jsonb_build_object('code', c.code, 'basePoints', c.base_points, 'official', c.official, 'active', c.active,
                                  'version', v_version), v_uid, false, p_request_id);
  return internal.points_category_json(c);
end $$;
