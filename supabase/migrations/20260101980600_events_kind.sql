-- Owner follow-ups 2026-12-28, item 3: every event says what kind it is.
--   public_ceremony  "Публична церемония": open, guests welcome
--   closed_work      "Закрита работа": a secret degree or ritual work, members only, no guests
--   rehearsal        "Репетиция": closed like a work (a board review asked for it)
--
--  * public.events gains kind (not null, one of the three). Existing rows, and every insert that does not name a kind (the
--    calendar and past-events imports, placeholders), get closed_work: the default that fails closed. An officer relabels a
--    public event in the editor.
--  * Who may see an event does not change: a closed work or rehearsal is seen by exactly the people who see any event of its
--    chapter (event.read), and every role that holds event.read holds ritual.read at the same scope, so the ritual rule is met
--    too. pgTAP 98_events_kind.sql pins that equality, so a future split of the two permissions fails the build until the
--    visibility rule is changed with it.
--  * Guests: main has no guests yet. The rule "no guests on a closed work or rehearsal" (a check on the events row and on the
--    replies) comes with the M2j guest columns, in the follow-up migration that sorts after M2j.
--  * The functions below are `create or replace` copies of their latest bodies, changed ONLY in the lines marked "owner 12-28":
--      internal.event_parse_input   (latest: 20260101700060) reads kind; absent or JSON null: null; anything but the three:
--                                    PT422 validation.selectOption on the field kind;
--      internal.event_json          (latest: 20260101980030) adds the key kind;
--      public.create_event          (latest: 20260101700060) inserts kind, closed_work when none is given;
--      public.update_event          (latest: 20260101980050) keeps the stored kind when none is given; a change is listed in
--                                    the audit fields and is a material change (repliers are told: who may come changed);
--      public.add_event             (latest: 20260101980400) inserts kind, closed_work when none is given;
--      public.fill_event_details    (latest: 20260101980060) sets kind, keeps the stored one when none is given;
--      internal.events_revision_bump (latest: 20260101980010) counts a change of kind as a content change.

alter table public.events
  add column kind text not null default 'closed_work' check (kind in ('public_ceremony', 'closed_work', 'rehearsal'));
comment on column public.events.kind is 'public_ceremony (open, guests welcome), closed_work (members only, no guests) or rehearsal (closed like a work). Required in every form; closed_work when an import or an older client gives none (owner follow-ups 2026-12-28).';

create or replace function internal.event_parse_input(p_input jsonb) returns public.events
language plpgsql stable security definer set search_path = '' as $$
declare
  r public.events;
  v_loc jsonb;
  v_url text;
  v_n numeric;
begin
  if p_input is null or pg_catalog.jsonb_typeof(p_input) <> 'object' then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('input', 'object'));
  end if;
  r.title_en := btrim(coalesce(p_input #>> '{translations,en,title}', ''));
  r.title_bg := btrim(coalesce(p_input #>> '{translations,bg,title}', ''));
  r.summary_en := btrim(coalesce(p_input #>> '{translations,en,summary}', ''));
  r.summary_bg := btrim(coalesce(p_input #>> '{translations,bg,summary}', ''));
  r.description_en := btrim(coalesce(p_input #>> '{translations,en,description}', ''));
  r.description_bg := btrim(coalesce(p_input #>> '{translations,bg,description}', ''));
  if char_length(r.title_en) > 160 then perform internal.raise_validation('validation.tooLong', pg_catalog.jsonb_build_object('translations.en.title', pg_catalog.jsonb_build_object('count', 160))); end if;
  if char_length(r.title_bg) > 160 then perform internal.raise_validation('validation.tooLong', pg_catalog.jsonb_build_object('translations.bg.title', pg_catalog.jsonb_build_object('count', 160))); end if;
  if char_length(r.summary_en) > 300 then perform internal.raise_validation('validation.tooLong', pg_catalog.jsonb_build_object('translations.en.summary', pg_catalog.jsonb_build_object('count', 300))); end if;
  if char_length(r.summary_bg) > 300 then perform internal.raise_validation('validation.tooLong', pg_catalog.jsonb_build_object('translations.bg.summary', pg_catalog.jsonb_build_object('count', 300))); end if;
  if char_length(r.description_en) > 20000 then perform internal.raise_validation('validation.tooLong', pg_catalog.jsonb_build_object('translations.en.description', pg_catalog.jsonb_build_object('count', 20000))); end if;
  if char_length(r.description_bg) > 20000 then perform internal.raise_validation('validation.tooLong', pg_catalog.jsonb_build_object('translations.bg.description', pg_catalog.jsonb_build_object('count', 20000))); end if;
  if r.title_en = '' and r.title_bg = '' then
    perform internal.raise_validation('messages.validation.titleInOneLanguage', pg_catalog.jsonb_build_object('translations.en.title', 'messages.validation.titleInOneLanguage'));
  end if;

  r.scope := p_input ->> 'scope';
  if r.scope is null or r.scope not in ('national', 'chapter') then
    perform internal.raise_validation('validation.selectOption', pg_catalog.jsonb_build_object('scope', 'validation.selectOption'));
  end if;
  if r.scope = 'national' then
    r.chapter_id := null;
  else
    r.chapter_id := internal.try_uuid(p_input ->> 'chapterId');
    if r.chapter_id is null then
      perform internal.raise_validation('validation.selectOption', pg_catalog.jsonb_build_object('chapterId', 'validation.selectOption'));
    end if;
    if not exists (select 1 from public.chapters c where c.id = r.chapter_id) then
      perform internal.raise_validation('messages.validation.unknownChapter', pg_catalog.jsonb_build_object('chapterId', 'messages.validation.unknownChapter'));
    end if;
  end if;
  r.category := p_input ->> 'category';
  if r.category is null or r.category not in ('meeting', 'ceremony', 'service', 'social', 'education', 'sports', 'conference', 'fundraiser') then
    perform internal.raise_validation('validation.selectOption', pg_catalog.jsonb_build_object('category', 'validation.selectOption'));
  end if;

  r.starts_at := internal.try_timestamptz(p_input ->> 'startsAt');
  if r.starts_at is null then
    perform internal.raise_validation('validation.invalidDate', pg_catalog.jsonb_build_object('startsAt', 'validation.invalidDate'));
  end if;
  r.ends_at := internal.try_timestamptz(p_input ->> 'endsAt');
  if r.ends_at is null then
    perform internal.raise_validation('validation.invalidDate', pg_catalog.jsonb_build_object('endsAt', 'validation.invalidDate'));
  end if;
  if r.ends_at <= r.starts_at then
    perform internal.raise_validation('validation.endBeforeStart', pg_catalog.jsonb_build_object('endsAt', 'validation.endBeforeStart'));
  end if;
  if p_input ->> 'registrationDeadline' is not null then
    r.registration_deadline := internal.try_timestamptz(p_input ->> 'registrationDeadline');
    if r.registration_deadline is null then
      perform internal.raise_validation('validation.invalidDate', pg_catalog.jsonb_build_object('registrationDeadline', 'validation.invalidDate'));
    end if;
    if r.registration_deadline > r.starts_at then
      perform internal.raise_validation('messages.validation.deadlineAfterStart', pg_catalog.jsonb_build_object('registrationDeadline', 'messages.validation.deadlineAfterStart'));
    end if;
  end if;

  v_loc := p_input -> 'location';
  if pg_catalog.jsonb_typeof(v_loc) is distinct from 'object' then
    perform internal.raise_validation('validation.required', pg_catalog.jsonb_build_object('location', 'validation.required'));
  end if;
  r.location_name_en := btrim(coalesce(v_loc #>> '{name,en}', ''));
  r.location_name_bg := btrim(coalesce(v_loc #>> '{name,bg}', ''));
  r.address_en := btrim(coalesce(v_loc #>> '{address,en}', ''));
  r.address_bg := btrim(coalesce(v_loc #>> '{address,bg}', ''));
  if char_length(r.location_name_en) > 200 or char_length(r.location_name_bg) > 200 then
    perform internal.raise_validation('validation.tooLong', pg_catalog.jsonb_build_object('location.name', pg_catalog.jsonb_build_object('count', 200)));
  end if;
  if char_length(r.address_en) > 300 or char_length(r.address_bg) > 300 then
    perform internal.raise_validation('validation.tooLong', pg_catalog.jsonb_build_object('location.address', pg_catalog.jsonb_build_object('count', 300)));
  end if;
  if pg_catalog.jsonb_typeof(v_loc -> 'online') is distinct from 'boolean' then
    perform internal.raise_validation('validation.required', pg_catalog.jsonb_build_object('location.online', 'validation.required'));
  end if;
  r.online := (v_loc ->> 'online')::boolean;
  v_url := nullif(btrim(coalesce(v_loc ->> 'url', '')), '');
  if v_url is null and r.online then
    perform internal.raise_validation('validation.required', pg_catalog.jsonb_build_object('location.url', 'validation.required'));
  end if;
  if v_url is not null then
    if char_length(v_url) > 2048 then
      perform internal.raise_validation('validation.tooLong', pg_catalog.jsonb_build_object('location.url', pg_catalog.jsonb_build_object('count', 2048)));
    end if;
    if v_url !~ '^https://\S+$' then
      perform internal.raise_validation('validation.invalidUrl', pg_catalog.jsonb_build_object('location.url', 'validation.invalidUrl'));
    end if;
  end if;
  r.location_url := v_url;

  if pg_catalog.jsonb_typeof(p_input -> 'capacity') = 'number' then
    v_n := (p_input ->> 'capacity')::numeric;
    if v_n <> pg_catalog.trunc(v_n) then
      perform internal.raise_validation('validation.invalidNumber', pg_catalog.jsonb_build_object('capacity', 'validation.invalidNumber'));
    end if;
    if v_n < 1 then
      perform internal.raise_validation('validation.tooSmall', pg_catalog.jsonb_build_object('capacity', pg_catalog.jsonb_build_object('count', 1)));
    end if;
    if v_n > 10000 then
      perform internal.raise_validation('validation.tooBig', pg_catalog.jsonb_build_object('capacity', pg_catalog.jsonb_build_object('count', 10000)));
    end if;
    r.capacity := v_n::int;
  elsif p_input -> 'capacity' is not null and pg_catalog.jsonb_typeof(p_input -> 'capacity') <> 'null' then
    perform internal.raise_validation('validation.invalidNumber', pg_catalog.jsonb_build_object('capacity', 'validation.invalidNumber'));
  else
    r.capacity := null;
  end if;

  r.participant_visibility := p_input ->> 'participantVisibility';
  if r.participant_visibility is null or r.participant_visibility not in ('members', 'organizers') then
    perform internal.raise_validation('validation.selectOption', pg_catalog.jsonb_build_object('participantVisibility', 'validation.selectOption'));
  end if;
  -- obligatory day: absent or JSON null means no day; the update RPC keeps the stored value when the key is absent
  if p_input ? 'obligatoryDay' and pg_catalog.jsonb_typeof(p_input -> 'obligatoryDay') <> 'null' then
    r.obligatory_day := case when pg_catalog.jsonb_typeof(p_input -> 'obligatoryDay') = 'string' then p_input ->> 'obligatoryDay' end;
    if r.obligatory_day is null or r.obligatory_day not in ('frank_land', 'comfort', 'patriots', 'devotional', 'educational', 'parents', 'government') then
      perform internal.raise_validation('validation.selectOption', pg_catalog.jsonb_build_object('obligatoryDay', 'validation.selectOption'));
    end if;
  else
    r.obligatory_day := null;
  end if;
  -- owner 12-28: the kind of event. Absent or JSON null: null here; create_event and add_event then store the safe default
  -- (closed_work), update_event and fill_event_details keep the stored kind. Any other value: PT422 on the field kind.
  if p_input ? 'kind' and pg_catalog.jsonb_typeof(p_input -> 'kind') <> 'null' then
    r.kind := case when pg_catalog.jsonb_typeof(p_input -> 'kind') = 'string' then p_input ->> 'kind' end;
    if r.kind is null or r.kind not in ('public_ceremony', 'closed_work', 'rehearsal') then
      perform internal.raise_validation('validation.selectOption', pg_catalog.jsonb_build_object('kind', 'validation.selectOption'));
    end if;
  else
    r.kind := null;
  end if;
  return r;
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
begin
  select r.status into v_my from public.rsvps r where r.event_id = p_event.id and r.user_id = v_uid;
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
    'totals', internal.event_totals(p_event.id));
end $$;

create or replace function public.create_event(
  p_input jsonb, p_publish boolean default false, p_event_id uuid default null, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  v_replay boolean;
  r public.events;
  e public.events;
  v_id uuid;
  v_review boolean;
  v_issues jsonb;
  v_publish boolean := coalesce(p_publish, false);
begin
  v_uid := internal.events_actor();
  v_replay := internal.audit_replay(v_uid, p_request_id, 'event.created');
  if v_replay then
    select a.entity_id::uuid into v_id from public.audit_log a where a.actor_id = v_uid and a.request_id = p_request_id;
    return internal.event_json(internal.event_load(v_id, false), true);
  end if;

  r := internal.event_parse_input(p_input);
  if not app.can_obj('event.create', r.chapter_id) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if v_publish and not app.can_obj('event.approve', r.chapter_id) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;

  v_review := app.can_obj('translation.review', r.chapter_id);
  r.translation_status_en := internal.events_translation_state(null, null,
    pg_catalog.jsonb_build_object('title', r.title_en, 'summary', r.summary_en, 'description', r.description_en), v_review);
  r.translation_status_bg := internal.events_translation_state(null, null,
    pg_catalog.jsonb_build_object('title', r.title_bg, 'summary', r.summary_bg, 'description', r.description_bg), v_review);
  if v_publish then
    v_issues := internal.event_ready_issues(r);
    if v_issues <> '{}'::jsonb then
      perform internal.raise_validation('eventsDb.errors.notReady', v_issues);
    end if;
  end if;

  v_id := coalesce(p_event_id, extensions.gen_random_uuid());
  insert into public.events (id, status, scope, chapter_id, category, title_en, title_bg, summary_en, summary_bg,
    description_en, description_bg, translation_status_en, translation_status_bg, starts_at, ends_at, registration_deadline,
    location_name_en, location_name_bg, address_en, address_bg, online, location_url, organizer_id, created_by, capacity,
    participant_visibility, obligatory_day, published_at, kind)
  values (v_id, case when v_publish then 'published' else 'draft' end, r.scope, r.chapter_id, r.category, r.title_en, r.title_bg,
    r.summary_en, r.summary_bg, r.description_en, r.description_bg, r.translation_status_en, r.translation_status_bg,
    r.starts_at, r.ends_at, r.registration_deadline, r.location_name_en, r.location_name_bg, r.address_en, r.address_bg,
    r.online, r.location_url, v_uid, v_uid, r.capacity, r.participant_visibility, r.obligatory_day,
    case when v_publish then internal.now() else null end,
    -- owner 12-28: no kind given is a closed work (the safe default)
    coalesce(r.kind, 'closed_work'))
  returning * into e;

  perform internal.audit_append('event.created', 'event', v_id::text, e.chapter_id, null, 'messages.audit.eventCreated',
    pg_catalog.jsonb_build_object('title', internal.event_title(e)),
    pg_catalog.jsonb_build_object('eventId', v_id, 'published', v_publish), null, false, p_request_id);
  if v_publish then
    perform internal.audit_append('event.published', 'event', v_id::text, e.chapter_id, null, 'messages.audit.eventPublished',
      pg_catalog.jsonb_build_object('title', internal.event_title(e)), pg_catalog.jsonb_build_object('eventId', v_id));
    perform internal.notify_users(internal.event_audience(v_id), 'events', 'messages.notifications.eventPublished',
      internal.event_notify_params(e), internal.event_link(v_id), v_uid, 'event.published:' || v_id::text);
  end if;
  return internal.event_json(e, true);
end $$;

create or replace function public.update_event(p_event_id uuid, p_input jsonb, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  v_replay boolean;
  r public.events;
  e public.events;
  v_going int;
  v_review boolean;
  v_moved boolean;
  v_material boolean;
  v_issues jsonb;
  v_fields text[];
  v_obligatory text;
  v_manager boolean;
  v_lenient boolean;
begin
  v_uid := internal.events_actor();
  v_replay := internal.audit_replay(v_uid, p_request_id, 'event.updated');
  r := internal.event_parse_input(p_input);
  e := internal.event_load(p_event_id, true);
  -- managers (event.update) edit any event; the creator of a member-added event edits their own while they may still add events
  v_manager := app.can_obj('event.update', e.chapter_id);
  if not (v_manager or (e.open_added and e.created_by = v_uid and app.can_obj('event.add', e.chapter_id))) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if not v_replay then
    if e.status = 'cancelled' then
      perform internal.raise_conflict('eventsDb.errors.invalidTransition');
    end if;
    v_moved := r.scope is distinct from e.scope or r.chapter_id is distinct from e.chapter_id;
    -- a creator who is not a manager changes neither the place of the event nor who may see its participant list
    if not v_manager then
      if v_moved then
        perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
      end if;
      r.participant_visibility := e.participant_visibility;
    end if;
    if v_moved then
      if not app.can_obj('event.create', r.chapter_id) then
        perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
      end if;
      -- notes and attendance carry the denormalized chapter and are guarded; moving such an event is refused
      if exists (select 1 from public.event_notes n where n.event_id = e.id)
         or exists (select 1 from public.attendance a where a.event_id = e.id) then
        perform internal.raise_conflict('eventsDb.errors.moveBlocked');
      end if;
    end if;
    -- member-added events and placeholders need a title in one language only (like add_event), so they are not held to the
    -- both-languages rule of a published event on later edits
    v_lenient := e.open_added or e.needs_details or exists (select 1 from public.event_fills f where f.event_id = e.id);
    if e.status = 'published' and not v_lenient then
      v_issues := internal.event_ready_issues(r);
      if v_issues <> '{}'::jsonb then
        perform internal.raise_validation('eventsDb.errors.notReady', v_issues);
      end if;
    end if;
    if r.capacity is not null then
      select count(*) into v_going from public.rsvps x where x.event_id = e.id and x.status = 'going';
      if r.capacity < v_going then
        perform internal.raise_validation('messages.validation.capacityBelowGoing',
          pg_catalog.jsonb_build_object('capacity', pg_catalog.jsonb_build_object('count', v_going)));
      end if;
    end if;

    -- the tag is kept when the input has no obligatoryDay key, cleared by JSON null
    -- owner 12-28: the kind is kept when the input has none
    r.kind := coalesce(r.kind, e.kind);
    v_obligatory := case when p_input ? 'obligatoryDay' and v_manager then r.obligatory_day else e.obligatory_day end;
    v_review := app.can_obj('translation.review', r.chapter_id);
    v_material := e.starts_at is distinct from r.starts_at or e.ends_at is distinct from r.ends_at
      or e.registration_deadline is distinct from r.registration_deadline
      or e.location_name_en is distinct from r.location_name_en or e.location_name_bg is distinct from r.location_name_bg
      or e.address_en is distinct from r.address_en or e.address_bg is distinct from r.address_bg
      or e.online is distinct from r.online or e.location_url is distinct from r.location_url
      or e.kind is distinct from r.kind  -- owner 12-28: who may come (guests) follows the kind
      or v_moved;
    v_fields := pg_catalog.array_remove(array[
      case when e.title_en is distinct from r.title_en or e.title_bg is distinct from r.title_bg then 'title' end,
      case when e.summary_en is distinct from r.summary_en or e.summary_bg is distinct from r.summary_bg then 'summary' end,
      case when e.description_en is distinct from r.description_en or e.description_bg is distinct from r.description_bg then 'description' end,
      case when e.category is distinct from r.category then 'category' end,
      case when e.kind is distinct from r.kind then 'kind' end,  -- owner 12-28
      case when e.starts_at is distinct from r.starts_at or e.ends_at is distinct from r.ends_at then 'schedule' end,
      case when e.registration_deadline is distinct from r.registration_deadline then 'registrationDeadline' end,
      case when e.location_name_en is distinct from r.location_name_en or e.location_name_bg is distinct from r.location_name_bg
             or e.address_en is distinct from r.address_en or e.address_bg is distinct from r.address_bg
             or e.online is distinct from r.online or e.location_url is distinct from r.location_url then 'location' end,
      case when v_moved then 'scope' end,
      case when e.capacity is distinct from r.capacity then 'capacity' end,
      case when e.participant_visibility is distinct from r.participant_visibility then 'participantVisibility' end,
      case when e.obligatory_day is distinct from v_obligatory then 'obligatoryDay' end], null);

    update public.events set
      scope = r.scope, chapter_id = r.chapter_id, category = r.category, kind = r.kind,  -- owner 12-28
      title_en = r.title_en, title_bg = r.title_bg, summary_en = r.summary_en, summary_bg = r.summary_bg,
      description_en = r.description_en, description_bg = r.description_bg,
      translation_status_en = internal.events_translation_state(e.translation_status_en,
        pg_catalog.jsonb_build_object('title', e.title_en, 'summary', e.summary_en, 'description', e.description_en),
        pg_catalog.jsonb_build_object('title', r.title_en, 'summary', r.summary_en, 'description', r.description_en), v_review),
      translation_status_bg = internal.events_translation_state(e.translation_status_bg,
        pg_catalog.jsonb_build_object('title', e.title_bg, 'summary', e.summary_bg, 'description', e.description_bg),
        pg_catalog.jsonb_build_object('title', r.title_bg, 'summary', r.summary_bg, 'description', r.description_bg), v_review),
      starts_at = r.starts_at, ends_at = r.ends_at, registration_deadline = r.registration_deadline,
      location_name_en = r.location_name_en, location_name_bg = r.location_name_bg,
      address_en = r.address_en, address_bg = r.address_bg, online = r.online, location_url = r.location_url,
      capacity = r.capacity, participant_visibility = r.participant_visibility, obligatory_day = v_obligatory,
      date_precision = case when e.date_precision = 'month' and (e.starts_at is distinct from r.starts_at or e.ends_at is distinct from r.ends_at)
                            then 'exact' else e.date_precision end
     where id = e.id;
    if v_moved then
      update public.rsvps set event_chapter_id = r.chapter_id where event_id = e.id;
    end if;
    select * into r from public.events where id = e.id;

    perform internal.audit_append('event.updated', 'event', e.id::text, r.chapter_id, null, 'messages.audit.eventUpdated',
      pg_catalog.jsonb_build_object('title', internal.event_title(r)),
      pg_catalog.jsonb_build_object('eventId', e.id, 'fields', pg_catalog.to_jsonb(v_fields)), null, false, p_request_id);
    if e.capacity is distinct from r.capacity then
      perform internal.audit_append('event.capacity_changed', 'event', e.id::text, r.chapter_id, null,
        case when r.capacity is null then 'messages.audit.eventCapacityUnlimited' else 'messages.audit.eventCapacityChanged' end,
        pg_catalog.jsonb_build_object('title', internal.event_title(r), 'capacity', r.capacity),
        pg_catalog.jsonb_build_object('from', e.capacity, 'to', r.capacity));
    end if;
    if e.participant_visibility is distinct from r.participant_visibility then
      perform internal.audit_append('event.visibility_changed', 'event', e.id::text, r.chapter_id, null,
        'messages.audit.eventVisibilityChanged',
        pg_catalog.jsonb_build_object('title', internal.event_title(r), 'visibility',
          case r.participant_visibility when 'members' then internal.loc('all members', 'всички членове')
                                        else internal.loc('organizers only', 'само организаторите') end),
        pg_catalog.jsonb_build_object('from', e.participant_visibility, 'to', r.participant_visibility));
    end if;
    -- repliers hear about material changes of a published event only (never on every save)
    if r.status = 'published' and v_material then
      perform internal.notify_users(internal.event_repliers(e.id), 'events', 'messages.notifications.eventUpdated',
        pg_catalog.jsonb_build_object('title', internal.event_title(r)), internal.event_link(e.id),
        case when e.open_added then null else v_uid end);
    end if;
  else
    select * into r from public.events where id = e.id;
  end if;
  return internal.event_json(r, true);
end $$;

create or replace function public.add_event(p_input jsonb, p_event_id uuid default null, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  v_replay boolean;
  v_now timestamptz := internal.now();
  r public.events;
  e public.events;
  v_id uuid;
  v_review boolean;
begin
  v_uid := internal.events_actor();
  v_replay := internal.audit_replay(v_uid, p_request_id, 'event.added');
  if v_replay then
    select a.entity_id::uuid into v_id from public.audit_log a where a.actor_id = v_uid and a.request_id = p_request_id;
    return internal.event_json(internal.event_load(v_id, false), true);
  end if;

  if p_input is null or pg_catalog.jsonb_typeof(p_input) <> 'object' then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('input', 'object'));
  end if;
  r := internal.event_parse_input(p_input || '{"participantVisibility":"organizers"}'::jsonb);

  -- 1. authorise: a chapter event of the caller's own chapter (event.add is held at chapter scope)
  if r.scope <> 'chapter' or not app.can_obj('event.add', r.chapter_id) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  -- 2. window
  if r.starts_at < v_now - pg_catalog.make_interval(days => app.limit('EVENT_ADD_MAX_DAYS_BACK'))
     or r.starts_at > v_now + pg_catalog.make_interval(days => app.limit('EVENT_ADD_MAX_DAYS_AHEAD')) then
    perform internal.raise_validation('eventsOpenDb.errors.dateWindow', pg_catalog.jsonb_build_object('startsAt', 'eventsOpenDb.errors.dateWindow'));
  end if;
  -- 3. abuse guard
  perform internal.rate_limit_hit('event_add', v_uid::text, app.limit('EVENT_ADD_PER_HOUR'));
  if (select count(*) from public.events x
       where x.created_by = v_uid and x.open_added and x.created_at > v_now - interval '24 hours') >= app.limit('EVENT_ADD_PER_DAY') then
    perform internal.raise_conflict('eventsOpenDb.errors.dailyLimit');
  end if;
  if (select count(*) from public.events x
       where x.chapter_id = r.chapter_id and x.open_added and x.status <> 'cancelled' and x.ends_at >= v_now)
       >= app.limit('EVENT_OPEN_UPCOMING_PER_CHAPTER') then
    perform internal.raise_conflict('eventsOpenDb.errors.chapterFull');
  end if;

  -- 4. content: one language is enough, no image, the participant list stays with the organizers
  v_review := app.can_obj('translation.review', r.chapter_id);
  r.translation_status_en := internal.events_translation_state(null, null,
    pg_catalog.jsonb_build_object('title', r.title_en, 'summary', r.summary_en, 'description', r.description_en), v_review);
  r.translation_status_bg := internal.events_translation_state(null, null,
    pg_catalog.jsonb_build_object('title', r.title_bg, 'summary', r.summary_bg, 'description', r.description_bg), v_review);

  -- 5. write
  v_id := coalesce(p_event_id, extensions.gen_random_uuid());
  if exists (select 1 from public.events x where x.id = v_id) then
    perform internal.raise_conflict('eventsOpenDb.errors.unavailable');
  end if;
  insert into public.events (id, status, scope, chapter_id, category, title_en, title_bg, summary_en, summary_bg,
    description_en, description_bg, translation_status_en, translation_status_bg, starts_at, ends_at, registration_deadline,
    location_name_en, location_name_bg, address_en, address_bg, online, location_url, organizer_id, created_by, capacity,
    participant_visibility, published_at, open_added, needs_details, kind)
  values (v_id, 'published', 'chapter', r.chapter_id, r.category, r.title_en, r.title_bg, r.summary_en, r.summary_bg,
    r.description_en, r.description_bg, r.translation_status_en, r.translation_status_bg, r.starts_at, r.ends_at, r.registration_deadline,
    r.location_name_en, r.location_name_bg, r.address_en, r.address_bg, r.online, r.location_url, v_uid, v_uid, r.capacity,
    'organizers', v_now, true, false, coalesce(r.kind, 'closed_work'))  -- owner 12-28
  returning * into e;

  -- 6. audit: ids only (no title, no name, no text)
  perform internal.audit_append('event.added', 'event', v_id::text, e.chapter_id, null, 'messages.audit.eventAdded', '{}'::jsonb,
    pg_catalog.jsonb_build_object('eventId', v_id, 'chapterId', e.chapter_id), null, false, p_request_id);
  -- 7. notify (params are ids only: no title, no creator). In-app at once; e-mail too unless the person switched events e-mail off.
  -- No actor is recorded: the notification read returns actorId to the client, which would name the creator to the chapter.
  -- The creator is dropped from every list instead. Three wordings: members and advisors ("your chapter"), parents ("your child's
  -- chapter") and sysadmins outside the chapter (neutral). The three lists are disjoint, so nobody gets two e-mails.
  declare
    v_people uuid[] := pg_catalog.array_remove(internal.event_chapter_people(e.chapter_id), v_uid);
    v_parents uuid[] := (select coalesce(pg_catalog.array_agg(x order by x), '{}'::uuid[])
                           from unnest(internal.event_chapter_parents(e.chapter_id)) x
                          where x is distinct from v_uid and x <> all (internal.event_chapter_people(e.chapter_id)));
    v_admins uuid[] := (select coalesce(pg_catalog.array_agg(x order by x), '{}'::uuid[])
                          from unnest(internal.event_sysadmins()) x
                         where x is distinct from v_uid and x <> all (internal.event_chapter_people(e.chapter_id))
                           and x <> all (internal.event_chapter_parents(e.chapter_id)));
    v_params jsonb := pg_catalog.jsonb_build_object('eventId', v_id, 'chapterId', e.chapter_id);
    v_link jsonb := internal.event_link(v_id);
    v_key text := 'event.added:' || v_id::text;
  begin
    perform internal.notify_users(v_people, 'events', 'messages.notifications.eventAdded', v_params, v_link, null, v_key);
    perform internal.notify_users(v_parents, 'events', 'messages.notifications.eventAddedParent', v_params, v_link, null, v_key);
    perform internal.notify_users(v_admins, 'events', 'messages.notifications.eventAddedAdmin', v_params, v_link, null, v_key);
  end;
  return internal.event_json(e, true);
end $$;

create or replace function public.fill_event_details(p_event_id uuid, p_input jsonb, p_expected_revision int, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  v_replay boolean;
  e public.events;
  r public.events;
  v_n int;
  v_review boolean;
  v_at timestamptz;
begin
  v_uid := internal.events_actor();
  v_replay := internal.audit_replay(v_uid, p_request_id, 'event.details_filled');
  e := internal.event_load(p_event_id, true);
  if not app.can_obj('event.details.fill', e.chapter_id) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if v_replay then
    return internal.event_json(e, true);
  end if;
  if not e.needs_details then
    select f.filled_at into v_at from public.event_fills f where f.event_id = e.id;
    raise exception using errcode = 'PT409', message = 'eventsOpenDb.errors.alreadyFilled',
      detail = pg_catalog.jsonb_build_object('filledAt', internal.iso(v_at))::text;
  end if;
  if p_expected_revision is distinct from e.revision then
    perform internal.raise_conflict('eventsOpenDb.errors.changedMeanwhile');
  end if;

  -- the same checks as a draft; scope, chapter, status, capacity and the deadline are not taken from the input
  if p_input is null or pg_catalog.jsonb_typeof(p_input) <> 'object' then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('input', 'object'));
  end if;
  r := internal.event_parse_input((p_input - 'capacity' - 'registrationDeadline') || pg_catalog.jsonb_build_object(
    'scope', e.scope, 'chapterId', e.chapter_id, 'participantVisibility', e.participant_visibility));
  v_review := app.can_obj('translation.review', e.chapter_id);

  update public.events set
    category = r.category,
    kind = coalesce(r.kind, e.kind),  -- owner 12-28
    title_en = r.title_en, title_bg = r.title_bg, summary_en = r.summary_en, summary_bg = r.summary_bg,
    description_en = r.description_en, description_bg = r.description_bg,
    translation_status_en = internal.events_translation_state(null, null,
      pg_catalog.jsonb_build_object('title', r.title_en, 'summary', r.summary_en, 'description', r.description_en), v_review),
    translation_status_bg = internal.events_translation_state(null, null,
      pg_catalog.jsonb_build_object('title', r.title_bg, 'summary', r.summary_bg, 'description', r.description_bg), v_review),
    starts_at = r.starts_at, ends_at = r.ends_at,
    location_name_en = r.location_name_en, location_name_bg = r.location_name_bg,
    address_en = r.address_en, address_bg = r.address_bg, online = r.online, location_url = r.location_url,
    date_precision = 'exact', needs_details = false
   where id = e.id and needs_details and revision = p_expected_revision
  returning * into e;
  get diagnostics v_n = row_count;
  if v_n = 0 then
    perform internal.raise_conflict('eventsOpenDb.errors.changedMeanwhile');
  end if;
  insert into public.event_fills (event_id, filled_by, filled_at, kind) values (e.id, v_uid, internal.now(), 'filled');
  perform internal.audit_append('event.details_filled', 'event', e.id::text, e.chapter_id, null, 'messages.audit.eventDetailsFilled', '{}'::jsonb,
    pg_catalog.jsonb_build_object('eventId', e.id, 'chapterId', e.chapter_id), null, false, p_request_id);
  return internal.event_json(e, true);
end $$;

create or replace function internal.events_revision_bump() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.title_en, new.title_bg, new.summary_en, new.summary_bg, new.description_en, new.description_bg,
      new.starts_at, new.ends_at, new.registration_deadline, new.location_name_en, new.location_name_bg,
      new.address_en, new.address_bg, new.online, new.location_url, new.category, new.status, new.capacity, new.needs_details, new.kind)
     is distinct from
     (old.title_en, old.title_bg, old.summary_en, old.summary_bg, old.description_en, old.description_bg,
      old.starts_at, old.ends_at, old.registration_deadline, old.location_name_en, old.location_name_bg,
      old.address_en, old.address_bg, old.online, old.location_url, old.category, old.status, old.capacity, old.needs_details, old.kind) then
    new.revision := old.revision + 1;
  end if;
  return new;
end $$;
