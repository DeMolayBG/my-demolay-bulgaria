-- M2k.2 points: the event's "points for attendance". The event kind of PR #106 (public ceremony, closed work, rehearsal)
-- was not on main when M2k started, and its three values do not tell a sports event, a Mason meeting, a dinner or a
-- training apart, so the event gets its own field (DECISIONS "brothers' points system", point 8):
--   null       the default from the category: ceremony -> ritual, sports -> sports, social -> informal_event,
--              education -> training, every other category -> none; a rehearsal by kind (once #106 has merged) ->
--              rehearsal. A closed work is never taken as a ritual: every imported event defaults to a closed work.
--   a value    set by whoever may update the event, until its sheet has a row.
-- A national event (no chapter) always scores national_event. The field is set through its own call, so update_event
-- and internal.event_json keep their latest bodies (M2j and #106 both replace event_json).

alter table public.events
  add column points_activity text check (points_activity is null or points_activity in
    ('ritual', 'rehearsal', 'sports', 'mason_meeting', 'informal_event', 'brotherly_dinner', 'training', 'none'));
comment on column public.events.points_activity is 'What attendance scores (M2k); null: the default from the category. Set only through event_points_activity_set.';

-- What the event's attendance scores: a catalogue code, or none. `kind` is read from the row's JSON, so this works
-- before and after PR #106 adds the column.
create function internal.points_event_effective(e public.events) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when e.id is null then 'none'
    when e.chapter_id is null then 'national_event'
    when e.points_activity is not null then e.points_activity
    when pg_catalog.to_jsonb(e) ->> 'kind' = 'rehearsal' then 'rehearsal'
    else case e.category when 'ceremony' then 'ritual' when 'sports' then 'sports' when 'social' then 'informal_event'
                         when 'education' then 'training' else 'none' end end
$$;

-- The points a present brother gets for the event (0 for none).
create function internal.points_event_points(e public.events) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce((select c.base_points * case when c.official then 2 else 1 end from app.points_categories c
                    where c.code = internal.points_event_effective(e) and c.active), 0)
$$;

create function internal.points_event_activity_json(e public.events) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'eventId', e.id, 'activity', e.points_activity, 'effective', internal.points_event_effective(e),
    'points', internal.points_event_points(e),
    'locked', exists (select 1 from public.attendance a where a.event_id = e.id))
$$;

create function public.event_points_activity(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  e public.events;
begin
  perform internal.points_caller();
  e := internal.event_load(p_event, false);
  return internal.points_event_activity_json(e);
end $$;

create function public.event_points_activity_set(p_event uuid, p_activity text, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.points_caller();
  e public.events;
  v_old text;
begin
  e := internal.event_load(p_event, false);
  if not (app.can_obj('event.update', e.chapter_id)
          or (e.open_added and e.created_by = v_uid and app.can_obj('event.add', e.chapter_id))) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'event.updated') then
    return internal.points_event_activity_json(e);
  end if;
  if p_activity is not null and p_activity not in
     ('ritual', 'rehearsal', 'sports', 'mason_meeting', 'informal_event', 'brotherly_dinner', 'training', 'none') then
    perform internal.raise_validation('validation.selectOption', pg_catalog.jsonb_build_object('pointsActivity', 'validation.selectOption'));
  end if;
  if e.status = 'cancelled' then
    perform internal.raise_conflict('messages.errors.eventCancelled');
  end if;
  select * into e from public.events where id = p_event for update;
  if e.points_activity is not distinct from p_activity then
    return internal.points_event_activity_json(e);
  end if;
  if exists (select 1 from public.attendance a where a.event_id = e.id) then
    perform internal.raise_conflict('pointsDb.errors.activityLocked');
  end if;
  v_old := e.points_activity;
  update public.events set points_activity = p_activity where id = e.id returning * into e;
  perform internal.audit_append('event.updated', 'event', e.id::text, e.chapter_id, null, 'messages.audit.eventUpdated',
    pg_catalog.jsonb_build_object('title', internal.event_title(e)),
    pg_catalog.jsonb_build_object('fields', pg_catalog.jsonb_build_array('pointsActivity'), 'from', v_old, 'to', p_activity),
    null, false, p_request_id);
  return internal.points_event_activity_json(e);
end $$;

revoke all on function internal.points_event_effective(public.events), internal.points_event_points(public.events),
  internal.points_event_activity_json(public.events) from public, anon, authenticated;
revoke all on function public.event_points_activity(uuid), public.event_points_activity_set(uuid, text, uuid) from public, anon;
grant execute on function public.event_points_activity(uuid), public.event_points_activity_set(uuid, text, uuid) to authenticated;
