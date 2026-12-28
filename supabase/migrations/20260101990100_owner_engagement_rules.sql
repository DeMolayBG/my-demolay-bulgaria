-- Owner rules 2026-12-28 for M2j (item 5 of the owner follow-ups):
--  * The weekly cap on important posts is 5 per audience (each chapter, and the national audience): DB_LIMITS
--    IMPORTANT_PER_AUDIENCE_PER_WEEK, written into app.limits by the generated authz_reference migration.
--  * Everyone who can see an important post sees its named read confirmations. public.post_ack_status (latest body:
--    20260101990040_engagement_important_ack.sql) is replaced with the line marked "owner 12-28" changed. A post that asks
--    for confirmation without being important keeps the M2j rule (names for its author and the publishers of its
--    audience). The CSV export stays with the publishers.
--  * Phone notifications are on by default for everyone: internal.default_notification_prefs (latest body:
--    20260101990030_engagement_notify.sql) has push true in every category that has a phone switch (resources and
--    system notices were off). Chat stays off: it has no phone switch (M2j), so a member could not turn it off.
--    Stored switches a member set are kept.
--  * No guests at a closed work or a rehearsal: a check on events, a trigger that clears the guests when an event is
--    relabelled closed (and refuses a guest limit on a closed event), and a trigger that refuses guests on a reply.

-- ---- read confirmations: names for every reader of an important post -------------------------------------------------
-- Counts for anyone who can read the post; the named lists for every reader of an important post (owner 12-28), else
-- for its author and the publishers of its audience (system administrators hold post.publish everywhere).
create or replace function public.post_ack_status(p_post_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_post public.posts%rowtype;
  v_audience uuid[];
  v_named boolean;
  v_lists jsonb;
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  select * into v_post from public.posts where id = p_post_id;
  if not found or not app.can_view_post_row(v_post.status, v_post.audience_scope, v_post.chapter_ids, v_post.audience_visibility, v_post.author_id) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if not v_post.ack_required then
    return pg_catalog.jsonb_build_object('postId', p_post_id, 'audience', 0, 'acked', 0, 'named', false, 'ackedList', null, 'pendingList', null);
  end if;
  v_audience := internal.post_ack_audience(p_post_id);
  v_named := v_post.important  -- owner 12-28
    or v_post.author_id = v_uid or app.can_post('post.publish', v_post.audience_scope, v_post.chapter_ids);
  v_lists := case when v_named then internal.post_ack_lists(p_post_id) end;
  return pg_catalog.jsonb_build_object(
    'postId', p_post_id,
    'audience', pg_catalog.cardinality(v_audience),
    'acked', (select count(*)::int from public.post_acks k where k.post_id = p_post_id and k.user_id = any (v_audience)),
    'named', v_named,
    'ackedList', v_lists -> 'acked',
    'pendingList', v_lists -> 'pending');
end $$;

-- ---- phone notifications on by default ------------------------------------------------------------------------------
create or replace function internal.default_notification_prefs() returns jsonb
language sql immutable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'categories', pg_catalog.jsonb_build_object(
      'announcements', '{"inApp":true,"email":true,"push":true}'::jsonb,
      'events',        '{"inApp":true,"email":true,"push":true}'::jsonb,
      -- owner 12-28: push on in every category with a phone switch (resources and system were off)
      'resources',     '{"inApp":true,"email":false,"push":true}'::jsonb,
      'chapter',       '{"inApp":true,"email":false,"push":true}'::jsonb,
      'approvals',     '{"inApp":true,"email":true,"push":true}'::jsonb,
      'account',       '{"inApp":true,"email":true,"push":true}'::jsonb,
      'system',        '{"inApp":true,"email":false,"push":true}'::jsonb,
      'chat',          '{"inApp":true,"email":false,"push":false}'::jsonb),
    'digest', 'off')
$$;

-- ---- no guests at a closed work or a rehearsal ----------------------------------------------------------------------
-- Rows from before this rule: a closed event loses its guest limit and its replies their guests.
update public.rsvps r set guests = 0
  from public.events e
 where e.id = r.event_id and e.kind <> 'public_ceremony' and r.guests > 0;
update public.events set guests_allowed = 0 where kind <> 'public_ceremony' and guests_allowed > 0;

alter table public.events
  add constraint events_guests_public_only check (kind = 'public_ceremony' or guests_allowed = 0);
comment on constraint events_guests_public_only on public.events is
  'Owner 2026-12-28: guests come only to a public ceremony, never to a closed work or a rehearsal.';

-- A guest limit on a closed event is refused (set_event_guests); relabelling an event closed clears its limit, and
-- the AFTER trigger below clears the guests of its replies.
create function internal.events_guests_kind() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.kind <> 'public_ceremony' and new.guests_allowed > 0 then
    if tg_op = 'UPDATE' and new.kind is distinct from old.kind then
      new.guests_allowed := 0;
    else
      perform internal.raise_validation('engagementDb.errors.guestsClosedKind',
        pg_catalog.jsonb_build_object('guestsAllowed', 'engagementDb.errors.guestsClosedKind'));
    end if;
  end if;
  return new;
end $$;
create trigger events_guests_kind before insert or update of kind, guests_allowed on public.events
  for each row execute function internal.events_guests_kind();

create function internal.events_guests_clear() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.kind <> 'public_ceremony' and old.kind = 'public_ceremony' then
    update public.rsvps set guests = 0 where event_id = new.id and guests > 0;
  end if;
  return null;
end $$;
create trigger events_guests_clear after update of kind on public.events
  for each row execute function internal.events_guests_clear();

-- Second line of defence: a reply never brings guests to a closed event (rsvp_set already holds replies to the limit).
create function internal.rsvps_guests_kind() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.guests > 0 and exists (select 1 from public.events e where e.id = new.event_id and e.kind <> 'public_ceremony') then
    perform internal.raise_validation('engagementDb.errors.guestsClosedKind',
      pg_catalog.jsonb_build_object('guests', 'engagementDb.errors.guestsClosedKind'));
  end if;
  return new;
end $$;
create trigger rsvps_guests_kind before insert or update of guests on public.rsvps
  for each row execute function internal.rsvps_guests_kind();

revoke all on function internal.events_guests_kind(), internal.events_guests_clear(), internal.rsvps_guests_kind()
  from public, anon, authenticated;
