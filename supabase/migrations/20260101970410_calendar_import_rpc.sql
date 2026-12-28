-- M2h.5: public.service_calendar_import, the one door for scripts/calendar-import (service role only). The actor must be an
-- active holder of system.manage; that member becomes organizer_id and created_by. Up to 50 rows per call, each checked and
-- written in its own sub-transaction: an invalid row is rejected with its line and an error key and the batch continues.
--
-- Row payload: { line, key (32 hex), sourceHash (64 hex), scope ('national'|'chapter'), chapterCode?, category, titleBg,
--   titleEn, descriptionBg, descriptionEn, date (YYYY-MM-DD), startTime? (HH:MM), endTime? (HH:MM), status
--   ('published'|'draft'), needsDetails (boolean) }
--
-- Times are computed here in Europe/Sofia (DST included): a row without a time is a whole day, 00:00 to 23:59; a start
-- without an end lasts two hours. A key already written by the import is updated when the source changed, left alone when
-- the hash is the same, and skipped as editedInApp when the event changed in the app after the import (updated_at later than
-- imported_at, or a placeholder that an officer filled). A key that belongs to the past-events import is rejected.
-- No notification, no RSVP, no attendance; the status of an existing event is never changed.
--
-- Band order: needs_details and revision come from band 98 (980010), after this file on a fresh reset. The body is plpgsql, so
-- those names are resolved at call time, and no band 98 object is replaced here.

create function public.service_calendar_import(p_actor uuid, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_now timestamptz := internal.now();
  v_created int := 0;
  v_updated int := 0;
  v_unchanged int := 0;
  v_edited int := 0;
  v_rejected jsonb := '[]'::jsonb;
  r jsonb;
  v_line int;
  v_key text;
  v_hash text;
  v_scope text;
  v_chapter uuid;
  v_category text;
  v_title_bg text;
  v_title_en text;
  v_desc_bg text;
  v_desc_en text;
  v_on date;
  v_start text;
  v_end text;
  v_status text;
  v_needs boolean;
  v_starts timestamptz;
  v_ends timestamptz;
  v_old public.events%rowtype;
  v_id uuid;
  v_state text;
  v_msg text;
begin
  if not internal.people_actor_ok(p_actor, 'system.manage') then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if p_rows is null or pg_catalog.jsonb_typeof(p_rows) <> 'array' or pg_catalog.jsonb_array_length(p_rows) > 50 then
    perform internal.raise_validation('calendarDb.errors.invalidBatch', pg_catalog.jsonb_build_object('rows', 'calendarDb.errors.invalidBatch'));
  end if;

  for r in select x from pg_catalog.jsonb_array_elements(p_rows) x loop
    v_line := case when (r ->> 'line') ~ '^[0-9]{1,7}$' then (r ->> 'line')::int else null end;
    v_key := coalesce(r ->> 'key', '');
    begin
      v_hash := coalesce(r ->> 'sourceHash', '');
      v_scope := coalesce(r ->> 'scope', '');
      v_category := coalesce(r ->> 'category', '');
      v_title_bg := pg_catalog.btrim(coalesce(r ->> 'titleBg', ''));
      v_title_en := pg_catalog.btrim(coalesce(r ->> 'titleEn', ''));
      v_desc_bg := pg_catalog.btrim(coalesce(r ->> 'descriptionBg', ''));
      v_desc_en := pg_catalog.btrim(coalesce(r ->> 'descriptionEn', ''));
      v_start := nullif(r ->> 'startTime', '');
      v_end := nullif(r ->> 'endTime', '');
      v_status := coalesce(nullif(r ->> 'status', ''), 'published');
      v_needs := coalesce((r ->> 'needsDetails') = 'true', false);
      v_on := internal.try_date(r ->> 'date');
      if v_line is null or v_key !~ '^[0-9a-f]{32}$' or v_hash !~ '^[0-9a-f]{64}$' or v_on is null
         or v_scope not in ('national', 'chapter') or v_status not in ('published', 'draft')
         or v_category not in ('meeting', 'ceremony', 'service', 'social', 'education', 'sports', 'conference', 'fundraiser')
         or (v_title_bg = '' and v_title_en = '') or char_length(v_title_bg) > 160 or char_length(v_title_en) > 160
         or (v_start is not null and v_start !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
         or (v_end is not null and (v_start is null or v_end !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')) then
        perform internal.raise_validation('calendarDb.errors.invalidRow', pg_catalog.jsonb_build_object('line', v_line));
      end if;
      v_key := 'cal:' || v_key;
      if v_scope = 'national' then
        v_chapter := null;
      else
        select rc.chapter_id into v_chapter from public.registry_chapter_codes rc where rc.code = pg_catalog.upper(coalesce(r ->> 'chapterCode', ''));
        if v_chapter is null then
          perform internal.raise_validation('calendarDb.errors.unknownChapter', pg_catalog.jsonb_build_object('line', v_line));
        end if;
      end if;
      if v_start is null then
        v_starts := (v_on::timestamp) at time zone 'Europe/Sofia';
        v_ends := ((v_on::text || ' 23:59')::timestamp) at time zone 'Europe/Sofia';
      else
        v_starts := ((v_on::text || ' ' || v_start)::timestamp) at time zone 'Europe/Sofia';
        v_ends := case when v_end is null then v_starts + interval '2 hours'
                       else ((v_on::text || ' ' || v_end)::timestamp) at time zone 'Europe/Sofia' end;
      end if;
      if v_ends <= v_starts then
        perform internal.raise_validation('calendarDb.errors.endsBeforeStart', pg_catalog.jsonb_build_object('line', v_line));
      end if;

      select * into v_old from public.events e where e.import_key = v_key;
      if v_old.id is null then
        insert into public.events (status, scope, chapter_id, category, title_bg, title_en, description_bg, description_en,
          translation_status_bg, translation_status_en, starts_at, ends_at, organizer_id, created_by, published_at,
          import_key, imported_at, source_hash, needs_details, created_at, updated_at)
        values (v_status, v_scope, v_chapter, v_category, v_title_bg, v_title_en, v_desc_bg, v_desc_en,
          case when v_title_bg = '' then 'missing' else 'reviewed' end, case when v_title_en = '' then 'missing' else 'reviewed' end,
          v_starts, v_ends, p_actor, p_actor, case when v_status = 'published' then v_now end,
          v_key, v_now, v_hash, v_needs, v_now, v_now)
        returning id into v_id;
        perform internal.audit_append('event.imported', 'event', v_id::text, v_chapter, null, 'eventsDb.audit.imported', '{}'::jsonb,
          pg_catalog.jsonb_build_object('source', 'calendar'), p_actor, false, null);
        v_created := v_created + 1;
      elsif v_old.imported_at is null then
        perform internal.raise_validation('calendarDb.errors.keyTaken', pg_catalog.jsonb_build_object('line', v_line));
      elsif v_old.updated_at > v_old.imported_at
            or (v_needs and not v_old.needs_details and v_old.revision > 1) then
        v_edited := v_edited + 1;
      elsif v_old.source_hash = v_hash then
        v_unchanged := v_unchanged + 1;
      else
        update public.events
           set scope = v_scope, chapter_id = v_chapter, category = v_category, title_bg = v_title_bg, title_en = v_title_en,
               description_bg = v_desc_bg, description_en = v_desc_en,
               translation_status_bg = case when v_title_bg = '' then 'missing' else 'reviewed' end,
               translation_status_en = case when v_title_en = '' then 'missing' else 'reviewed' end,
               starts_at = v_starts, ends_at = v_ends, needs_details = v_needs, imported_at = v_now, source_hash = v_hash
         where id = v_old.id;
        perform internal.audit_append('event.imported', 'event', v_old.id::text, v_chapter, null, 'eventsDb.audit.imported', '{}'::jsonb,
          pg_catalog.jsonb_build_object('source', 'calendar'), p_actor, false, null);
        v_updated := v_updated + 1;
      end if;
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
      v_rejected := v_rejected || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
        'line', v_line,
        'key', case when v_state = 'PT422' and v_msg like 'calendarDb.errors.%' then v_msg else 'calendarDb.errors.invalidRow' end));
    end;
    v_old := null;
  end loop;

  perform internal.audit_append('calendar.imported', 'event', null, null, null, 'messages.audit.calendarImported', '{}'::jsonb,
    pg_catalog.jsonb_build_object('rows', pg_catalog.jsonb_array_length(p_rows), 'created', v_created, 'updated', v_updated,
      'unchanged', v_unchanged, 'editedInApp', v_edited, 'rejected', pg_catalog.jsonb_array_length(v_rejected)),
    p_actor, false, null);
  return pg_catalog.jsonb_build_object('created', v_created, 'updated', v_updated, 'unchanged', v_unchanged,
    'editedInApp', v_edited, 'rejected', v_rejected);
end $$;

comment on function public.service_calendar_import(uuid, jsonb) is
  'M2h.5: the calendar import of scripts/calendar-import (service role only). Returns counts and {line, key} rejections only.';

revoke all on function public.service_calendar_import(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.service_calendar_import(uuid, jsonb) to service_role;
