-- M2j.1: guest counts on event replies. Capacity counts the going replies plus their guests everywhere it is checked.
--  * internal.event_totals (latest body: 20260101200040_events_helpers.sql) adds `guests` and counts them in spotsLeft.
--  * internal.rsvps_capacity_guard (latest body: 20260101200010_events_tables.sql) counts guests; its trigger also
--    fires on a change of guests alone.
--  * internal.events_capacity_floor: a new trigger on events.capacity, so update_event and set_event_capacity keep their
--    latest bodies (their own check counts replies; this one adds the guests).
--  * public.rsvp_set (latest body: 20260101200050_events_rpcs.sql) takes p_guests. The two-argument function is dropped,
--    not overloaded, so PostgREST resolves a call without p_guests to the one function.
--  * internal.event_json (latest body: 20260101980030_events_json_open.sql), public.event_participants and
--    public.event_attendance_sheet (latest bodies: 20260101200060_events_read_rpcs.sql) add the guest fields.
--  * public.set_event_guests sets events.guests_allowed (audited as event.guests_changed).
-- The replaced bodies are the latest ones with the lines marked "M2j" added; nothing else changes.

create or replace function internal.event_totals(p_event_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  e public.events%rowtype;
  v_going int;
  v_maybe int;
  v_not int;
  v_left int;
  v_guests int;
begin
  select * into e from public.events where id = p_event_id;
  if not found or not app.can_view_event_row(e.status, e.chapter_id) then
    return null;
  end if;
  select count(*) filter (where r.status = 'going'), count(*) filter (where r.status = 'maybe'),
         count(*) filter (where r.status = 'not_going'),
         -- M2j
         coalesce(sum(r.guests) filter (where r.status = 'going'), 0)
    into v_going, v_maybe, v_not, v_guests
    from public.rsvps r where r.event_id = p_event_id;
  -- M2j: guests take places too
  v_left := case when e.capacity is null then null else greatest(0, e.capacity - v_going - v_guests) end;
  return pg_catalog.jsonb_build_object('going', v_going, 'maybe', v_maybe, 'notGoing', v_not,
    'capacity', e.capacity, 'spotsLeft', v_left, 'isFull', coalesce(v_left = 0, false),
    -- M2j
    'guests', v_guests);
end $$;

-- Second line of defence for RSVP overbooking: the events row is locked (the same lock rsvp_set,
-- set_event_capacity and update_event take) and the other going replies, with their guests, are counted under it.
create or replace function internal.rsvps_capacity_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_capacity int;
begin
  -- M2j: a going reply that brings more guests is checked too
  if new.status = 'going' and (tg_op = 'INSERT' or old.status is distinct from 'going' or new.guests > old.guests) then
    select e.capacity into v_capacity from public.events e where e.id = new.event_id for update;
    if v_capacity is not null
       and (select count(*) + coalesce(sum(r.guests), 0) from public.rsvps r
             where r.event_id = new.event_id and r.status = 'going' and r.user_id <> new.user_id) + 1 + new.guests > v_capacity then
      perform internal.raise_conflict('messages.errors.eventFull');
    end if;
  end if;
  return new;
end $$;
drop trigger rsvps_capacity_guard on public.rsvps;
create trigger rsvps_capacity_guard before insert or update of status, guests on public.rsvps
  for each row execute function internal.rsvps_capacity_guard();

-- M2j: a capacity below the going replies plus their guests is refused, whichever function sets it.
create function internal.events_capacity_floor() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_taken int;
begin
  if new.capacity is not null and new.capacity is distinct from old.capacity then
    select count(*) + coalesce(sum(r.guests), 0) into v_taken from public.rsvps r where r.event_id = new.id and r.status = 'going';
    if new.capacity < v_taken then
      perform internal.raise_validation('messages.validation.capacityBelowGoing',
        pg_catalog.jsonb_build_object('capacity', pg_catalog.jsonb_build_object('count', v_taken)));
    end if;
  end if;
  return new;
end $$;
create trigger events_capacity_floor before update of capacity on public.events
  for each row execute function internal.events_capacity_floor();

drop function public.rsvp_set(uuid, text);
create function public.rsvp_set(p_event_id uuid, p_status text, p_guests int default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  e public.events;
  v_current text;
  v_current_guests int;
  v_others int;
  v_now timestamptz := internal.now();
  -- M2j
  v_guests int := coalesce(p_guests, 0);
begin
  v_uid := internal.events_actor();
  if p_status is null or p_status not in ('going', 'maybe', 'not_going') then
    perform internal.raise_validation('validation.selectOption', pg_catalog.jsonb_build_object('status', 'validation.selectOption'));
  end if;
  e := internal.event_load(p_event_id, false);
  if not app.can('event.rsvp', pg_catalog.jsonb_build_object('ownerId', v_uid)) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  -- the lock shared with capacity changes and the rsvps trigger; the count below runs inside it
  select * into e from public.events where id = p_event_id for update;
  if e.status = 'draft' then
    perform internal.raise_conflict('messages.errors.eventNotPublished');
  end if;
  if e.status = 'cancelled' then
    perform internal.raise_conflict('messages.errors.eventCancelled');
  end if;
  if v_now >= e.starts_at then
    perform internal.raise_conflict('messages.errors.eventPast');
  end if;
  if v_now >= least(coalesce(e.registration_deadline, e.starts_at), e.starts_at) then
    perform internal.raise_conflict('messages.errors.registrationClosed');
  end if;
  -- M2j: guests come only with a going reply, and at most as many as the event allows
  if v_guests < 0 or (v_guests > 0 and p_status <> 'going') then
    perform internal.raise_validation('engagementDb.errors.guestsOnlyGoing', pg_catalog.jsonb_build_object('guests', 'engagementDb.errors.guestsOnlyGoing'));
  end if;
  if v_guests > e.guests_allowed then
    perform internal.raise_validation('engagementDb.errors.guestsNotAllowed',
      pg_catalog.jsonb_build_object('guests', pg_catalog.jsonb_build_object('count', e.guests_allowed)));
  end if;
  select r.status, r.guests into v_current, v_current_guests from public.rsvps r where r.event_id = e.id and r.user_id = v_uid;
  -- M2j: the check also runs when a going reply brings more guests, and counts the guests
  if p_status = 'going' and (v_current is distinct from 'going' or v_guests > v_current_guests) and e.capacity is not null then
    select count(*) + coalesce(sum(r.guests), 0) into v_others
      from public.rsvps r where r.event_id = e.id and r.status = 'going' and r.user_id <> v_uid;
    if v_others + 1 + v_guests > e.capacity then
      perform internal.raise_conflict('messages.errors.eventFull');
    end if;
  end if;
  insert into public.rsvps (event_id, user_id, status, responded_at, guests) values (e.id, v_uid, p_status, v_now, v_guests)
  on conflict (event_id, user_id) do update
     set status = excluded.status,
         -- M2j
         guests = excluded.guests,
         responded_at = case when public.rsvps.status = excluded.status then public.rsvps.responded_at else excluded.responded_at end;
  return pg_catalog.jsonb_build_object('status', p_status, 'totals', internal.event_totals(e.id),
    -- M2j
    'guests', v_guests);
end $$;

-- The most guests one member may bring (0 to 10). Whoever may update the event sets it; replies already made keep
-- their guests when the limit goes down (only new replies are held to it).
create function public.set_event_guests(p_event_id uuid, p_guests_allowed int, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  e public.events;
  v_old int;
begin
  v_uid := internal.events_actor();
  if p_guests_allowed is null or p_guests_allowed < 0 or p_guests_allowed > 10 then
    perform internal.raise_validation('engagementDb.errors.guestsAllowed', pg_catalog.jsonb_build_object('guestsAllowed', 'engagementDb.errors.guestsAllowed'));
  end if;
  e := internal.event_load(p_event_id, false);
  if not (app.can_obj('event.update', e.chapter_id)
          or (e.open_added and e.created_by = v_uid and app.can_obj('event.add', e.chapter_id))) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if e.status = 'cancelled' then
    perform internal.raise_conflict('messages.errors.eventCancelled');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'event.guests_changed') then
    return internal.event_json(e, false);
  end if;
  select * into e from public.events where id = p_event_id for update;
  if e.guests_allowed = p_guests_allowed then
    return internal.event_json(e, false);
  end if;
  v_old := e.guests_allowed;
  update public.events set guests_allowed = p_guests_allowed where id = e.id returning * into e;
  perform internal.audit_append('event.guests_changed', 'event', e.id::text, e.chapter_id, null, 'messages.audit.eventGuestsChanged',
    pg_catalog.jsonb_build_object('title', internal.event_title(e), 'guests', p_guests_allowed),
    pg_catalog.jsonb_build_object('from', v_old, 'to', p_guests_allowed), null, false, p_request_id);
  return internal.event_json(e, false);
end $$;

create or replace function internal.event_json(p_event public.events, p_with_notes boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_my text;
  v_manager boolean;
  v_notes jsonb := '[]'::jsonb;
  v_translations jsonb := '{}'::jsonb;
  v_photos jsonb;
  v_hide boolean;
  -- M2j
  v_my_guests int;
  v_going int;
  v_guest_count int;
begin
  select r.status, r.guests into v_my, v_my_guests from public.rsvps r where r.event_id = p_event.id and r.user_id = v_uid;
  -- M2j
  select count(*), coalesce(sum(r.guests), 0) into v_going, v_guest_count
    from public.rsvps r where r.event_id = p_event.id and r.status = 'going';
  v_manager := app.can_obj('event.update', p_event.chapter_id);
  -- an event a member added: its creator (and organizer) is shown only to that creator and to the managers
  v_hide := p_event.open_added and not v_manager and p_event.created_by is distinct from v_uid;
  -- the creator is the organizer of such an event, which must not unlock the managers' notes
  if p_with_notes and internal.can_see_event_notes(p_event) and (v_manager or not p_event.open_added) then
    select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', n.id, 'authorId', n.author_id, 'body', n.body,
             'createdAt', internal.iso(n.created_at)) order by n.created_at, n.id), '[]'::jsonb)
      into v_notes from public.event_notes n where n.event_id = p_event.id;
  end if;
  -- The gallery: every photo for the detail read, only the cover for list items (photoCount tells the rest).
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', x.id, 'path', x.path, 'position', x.position,
           'caption', internal.loc(x.caption_en, x.caption_bg)) order by x.position, x.id), '[]'::jsonb)
    into v_photos
    from (select ph.id, ph.path, ph.position, ph.caption_en, ph.caption_bg from public.event_photos ph
           where ph.event_id = p_event.id order by ph.position, ph.id limit case when p_with_notes then 200 else 1 end) x;
  if btrim(p_event.title_en || p_event.summary_en || p_event.description_en) <> '' then
    v_translations := v_translations || pg_catalog.jsonb_build_object('en', pg_catalog.jsonb_build_object(
      'title', p_event.title_en, 'summary', p_event.summary_en, 'description', p_event.description_en));
  end if;
  if btrim(p_event.title_bg || p_event.summary_bg || p_event.description_bg) <> '' then
    v_translations := v_translations || pg_catalog.jsonb_build_object('bg', pg_catalog.jsonb_build_object(
      'title', p_event.title_bg, 'summary', p_event.summary_bg, 'description', p_event.description_bg));
  end if;
  return pg_catalog.jsonb_build_object(
    'id', p_event.id,
    'status', p_event.status,
    'scope', p_event.scope,
    'chapterId', p_event.chapter_id,
    'category', p_event.category,
    'translations', v_translations,
    'translationStatus', pg_catalog.jsonb_build_object('en', p_event.translation_status_en, 'bg', p_event.translation_status_bg),
    'startsAt', internal.iso(p_event.starts_at),
    'endsAt', internal.iso(p_event.ends_at),
    'registrationDeadline', internal.iso(p_event.registration_deadline),
    'location', pg_catalog.jsonb_build_object(
      'name', internal.loc(p_event.location_name_en, p_event.location_name_bg),
      'address', internal.loc(p_event.address_en, p_event.address_bg),
      'online', p_event.online,
      'url', case when v_manager or v_my in ('going', 'maybe') then p_event.location_url else null end),
    'organizerId', case when v_hide then null else p_event.organizer_id end,
    'capacity', p_event.capacity,
    'participantVisibility', p_event.participant_visibility,
    'obligatoryDay', p_event.obligatory_day,
    'notes', v_notes,
    'cancelledReason', p_event.cancelled_reason,
    'cancelledAt', internal.iso(p_event.cancelled_at),
    'publishedAt', internal.iso(p_event.published_at),
    'imageUrl', p_event.image_path,
    'datePrecision', p_event.date_precision,
    'photoCount', (select count(*) from public.event_photos ph where ph.event_id = p_event.id),
    'photos', v_photos,
    'needsDetails', p_event.needs_details,
    'revision', p_event.revision,
    'addedByMember', p_event.open_added,
    'createdBy', case when v_hide then null else p_event.created_by end,
    'createdAt', internal.iso(p_event.created_at),
    'updatedAt', internal.iso(p_event.updated_at),
    'organizer', case when v_hide then null else internal.person_ref(p_event.organizer_id) end,
    'chapterName', (select internal.loc(c.name_en, c.name_bg) from public.chapters c where c.id = p_event.chapter_id),
    'myRsvp', v_my,
    'totals', internal.event_totals(p_event.id))
    -- M2j: the guest fields
    || pg_catalog.jsonb_build_object(
    'guestsAllowed', p_event.guests_allowed,
    'myGuests', coalesce(v_my_guests, 0),
    'goingCount', v_going,
    'guestCount', v_guest_count,
    'pollId', (select pl.id from public.polls pl where pl.event_id = p_event.id));
end $$;

create or replace function public.event_participants(p_event_id uuid) returns setof jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid;
  e public.events;
  v_organizer boolean;
  v_type text;
begin
  v_uid := internal.events_actor();
  e := internal.event_load(p_event_id, false);
  v_organizer := app.can_obj('event.participants.read', e.chapter_id);
  if not v_organizer then
    select m.member_type into v_type from public.members m where m.user_id = v_uid;
    if e.participant_visibility <> 'members' or v_type = 'parent' then
      perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
    end if;
  end if;
  return query
    select pg_catalog.jsonb_build_object('person', internal.person_ref(r.user_id), 'chapterId', m.chapter_id,
             'status', r.status, 'respondedAt', internal.iso(r.responded_at),
             -- M2j: a count only; guests are never named
             'guests', r.guests)
      from public.rsvps r
      join public.members m on m.user_id = r.user_id
     where r.event_id = p_event_id and m.status = 'active'
       and (v_organizer or r.status in ('going', 'maybe'))
     order by case r.status when 'going' then 0 when 'maybe' then 1 else 2 end, r.responded_at, r.user_id;
end $$;

create or replace function public.event_attendance_sheet(p_event_id uuid) returns setof jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid;
  e public.events;
begin
  v_uid := internal.events_actor();
  e := internal.event_load(p_event_id, false);
  if not app.can_obj('attendance.read', e.chapter_id) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  return query
    select pg_catalog.jsonb_build_object('person', internal.person_ref(m.user_id), 'chapterId', m.chapter_id, 'rsvp', r.status,
             'record', case when a.user_id is null then null else pg_catalog.jsonb_build_object(
               'id', a.event_id::text || ':' || a.user_id::text, 'eventId', a.event_id, 'userId', a.user_id,
               'status', a.status, 'recordedBy', a.recorded_by, 'recordedAt', internal.iso(a.recorded_at)) end,
             -- M2j
             'guests', coalesce(r.guests, 0))
      from internal.event_eligible_attendees(p_event_id) u(uid)
      join public.members m on m.user_id = u.uid
      left join public.rsvps r on r.event_id = p_event_id and r.user_id = m.user_id
      left join public.attendance a on a.event_id = p_event_id and a.user_id = m.user_id
     order by case r.status when 'going' then 0 when 'maybe' then 1 when 'not_going' then 2 else 3 end, m.display_name_en, m.user_id;
end $$;
