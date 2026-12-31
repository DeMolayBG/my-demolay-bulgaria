-- M5.9: reading and changing the public sign-off of an event. New functions on purpose: event_json and update_event are
-- not replaced.
--
-- EventPublicState {eventId, isPublic, approvedAt, approvedBy (person ref) | null, city {en,bg}, chapterCity {en,bg},
--   canChange, blockers [adultOnly | notPublished | notPublicCeremony | titleMissing], removedByEdit}
-- Anyone who can read the event may read the state; approvedBy, blockers and removedByEdit are filled only for a caller
-- who holds event.approve for it. An event the caller cannot read is PT404.

-- What stands between this event and the public site, apart from the city, which the call that turns it on brings.
create function internal.event_public_blockers(e public.events, p_uid uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select pg_catalog.array_remove(array[
    case when not internal.is_adult(p_uid) then 'adultOnly' end,
    case when e.status <> 'published' then 'notPublished' end,
    case when e.kind <> 'public_ceremony' then 'notPublicCeremony' end,
    case when btrim(e.title_en) = '' or btrim(e.title_bg) = '' then 'titleMissing' end
  ], null)
$$;

create function internal.event_public_json(e public.events, p_uid uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_can boolean := app.can_obj('event.approve', e.chapter_id);
  v_on boolean := e.public_approved_at is not null;
  v_last text;
  v_chapter_city jsonb;
begin
  -- approved last, yet not on the site: an edit took the sign-off away
  if v_can and not v_on then
    select a.action into v_last from public.audit_log a
     where a.entity_type = 'event' and a.entity_id = e.id::text
       and a.action in ('event.public_approved', 'event.public_withdrawn')
     order by a.seq desc limit 1;
  end if;
  select internal.loc(c.city_en, c.city_bg) into v_chapter_city from public.chapters c where c.id = e.chapter_id;
  return pg_catalog.jsonb_build_object(
    'eventId', e.id,
    'isPublic', v_on,
    'approvedAt', case when v_on then internal.iso(e.public_approved_at) end,
    'approvedBy', case when v_on and v_can then internal.person_ref(e.public_approved_by) end,
    'city', internal.loc(e.public_city_en, e.public_city_bg),
    'chapterCity', coalesce(v_chapter_city, internal.loc('', '')),
    'canChange', v_can,
    'blockers', case when v_can then pg_catalog.to_jsonb(internal.event_public_blockers(e, p_uid)) else '[]'::jsonb end,
    'removedByEdit', coalesce(v_last = 'event.public_approved', false));
end $$;

create function public.event_public_get(p_event_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.events_actor();
begin
  return internal.event_public_json(internal.event_load(p_event_id, false), v_uid);
end $$;

-- p_city {en,bg} is read only when turning on. Turning on an event that is already there with the same city, or off one
-- that is not there, changes and records nothing. Turning off needs no adult: taking something down is always allowed
-- to whoever may approve it.
create function public.event_public_set(p_event_id uuid, p_on boolean, p_city jsonb default null, p_request_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.events_actor();
  v_action text;
  v_blockers text[];
  v_en text;
  v_bg text;
  v_fields jsonb := '{}'::jsonb;
  e public.events;
begin
  if p_on is null then
    perform internal.raise_validation('eventsPublicDb.errors.invalidInput', '{"on":"eventsPublicDb.errors.invalidInput"}'::jsonb);
  end if;
  v_action := case when p_on then 'event.public_approved' else 'event.public_withdrawn' end;
  e := internal.event_load(p_event_id, true);
  if not app.can_obj('event.approve', e.chapter_id) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if internal.audit_replay(v_uid, p_request_id, v_action) then
    if not exists (select 1 from public.audit_log a
                    where a.actor_id = v_uid and a.request_id = p_request_id and a.entity_id = p_event_id::text) then
      perform internal.raise_conflict('dbCore.errors.requestIdReused');
    end if;
    return internal.event_public_json(e, v_uid);
  end if;

  if p_on then
    v_blockers := internal.event_public_blockers(e, v_uid);
    if 'adultOnly' = any (v_blockers) then
      perform internal.raise_forbidden('eventsPublicDb.errors.adultOnly', 'adult_only');
    end if;
    if pg_catalog.cardinality(v_blockers) > 0 then
      perform internal.raise_conflict(case v_blockers[1]
        when 'notPublished' then 'eventsPublicDb.errors.notPublished'
        when 'notPublicCeremony' then 'eventsPublicDb.errors.notPublicCeremony'
        else 'eventsPublicDb.errors.titleMissing' end);
    end if;
    v_en := btrim(coalesce(case when pg_catalog.jsonb_typeof(p_city -> 'en') = 'string' then p_city ->> 'en' end, ''));
    v_bg := btrim(coalesce(case when pg_catalog.jsonb_typeof(p_city -> 'bg') = 'string' then p_city ->> 'bg' end, ''));
    if v_en = '' then
      v_fields := v_fields || '{"city.en":"eventsPublicDb.errors.cityRequired"}'::jsonb;
    elsif pg_catalog.char_length(v_en) > 80 then
      v_fields := v_fields || '{"city.en":"eventsPublicDb.errors.cityTooLong"}'::jsonb;
    end if;
    if v_bg = '' then
      v_fields := v_fields || '{"city.bg":"eventsPublicDb.errors.cityRequired"}'::jsonb;
    elsif pg_catalog.char_length(v_bg) > 80 then
      v_fields := v_fields || '{"city.bg":"eventsPublicDb.errors.cityTooLong"}'::jsonb;
    end if;
    if v_fields <> '{}'::jsonb then
      perform internal.raise_validation('eventsPublicDb.errors.invalidInput', v_fields);
    end if;
    if e.public_approved_at is not null and e.public_city_en = v_en and e.public_city_bg = v_bg then
      return internal.event_public_json(e, v_uid);
    end if;
    update public.events x
       set public_approved_by = v_uid, public_approved_at = internal.now(), public_city_en = v_en, public_city_bg = v_bg
     where x.id = p_event_id
    returning * into e;
  else
    if e.public_approved_at is null then
      return internal.event_public_json(e, v_uid);
    end if;
    update public.events x set public_approved_by = null, public_approved_at = null
     where x.id = p_event_id
    returning * into e;
  end if;

  perform internal.audit_append(v_action, 'event', p_event_id::text, e.chapter_id, null,
    case when p_on then 'eventsPublicDb.audit.approved' else 'eventsPublicDb.audit.withdrawn' end,
    pg_catalog.jsonb_build_object('title', internal.event_title(e)),
    pg_catalog.jsonb_build_object('eventId', p_event_id), v_uid, false, p_request_id);
  return internal.event_public_json(e, v_uid);
end $$;

revoke all on function internal.event_public_blockers(public.events, uuid), internal.event_public_json(public.events, uuid)
  from public, anon, authenticated;
revoke all on function public.event_public_get(uuid), public.event_public_set(uuid, boolean, jsonb, uuid) from public, anon;
grant execute on function public.event_public_get(uuid), public.event_public_set(uuid, boolean, jsonb, uuid) to authenticated;
