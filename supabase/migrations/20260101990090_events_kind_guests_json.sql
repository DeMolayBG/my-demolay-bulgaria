-- Merge of owner follow-ups 2026-12-28 (#106) with M2j (#101): internal.event_json carries BOTH the key kind and the
-- M2j guest fields.
--  * 20260101980600_events_kind.sql added `kind` to internal.event_json (then latest: 20260101980030_events_json_open.sql).
--  * 20260101990060_engagement_guests.sql replaced the same function from the 980030 body, without `kind`, and sorts later,
--    so after both the key was lost.
--  * This file sorts after every band-99 M2j file and is the M2j body (20260101990060) with the one line marked
--    "owner 12-28" put back; nothing else changes.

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
    -- owner 12-28
    'kind', p_event.kind,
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

