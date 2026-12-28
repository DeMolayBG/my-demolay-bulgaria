-- M2h.5: the columns of the 2026–27 calendar import on public.events. import_key already exists (930300, the past-events
-- import, unique, 1 to 200 characters); the calendar import uses it with the prefix 'cal:' and 32 hex characters, so the two
-- imports never share a key. imported_at is the time the import last wrote the row and source_hash the hash of the source row
-- it wrote; an event whose updated_at is later than imported_at was edited in the app and the import leaves it alone.
alter table public.events
  add column imported_at timestamptz,
  add column source_hash text check (source_hash is null or source_hash ~ '^[0-9a-f]{64}$'),
  add constraint events_calendar_import_key check (imported_at is null or import_key ~ '^cal:[0-9a-f]{32}$');
comment on column public.events.imported_at is 'When the calendar import (scripts/calendar-import) last wrote this event; null for events made in the app or by the past-events import.';
comment on column public.events.source_hash is 'sha256 of the calendar row the import last wrote; a rerun with the same hash changes nothing.';
