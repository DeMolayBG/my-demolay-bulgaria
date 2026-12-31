-- M5.9: the public sign-off of an event. An adult who may approve the event turns it on for the public website; any later
-- change of what the website shows removes that sign-off again, whatever path made the change.

alter table public.events
  add column public_approved_by uuid references public.members (user_id) on delete restrict,
  add column public_approved_at timestamptz,
  add column public_city_en     text not null default '' check (char_length(public_city_en) <= 80),
  add column public_city_bg     text not null default '' check (char_length(public_city_bg) <= 80),
  add constraint events_public_signoff check ((public_approved_by is null) = (public_approved_at is null)),
  -- the backstop of event_public_set and the trigger below: nothing else can stand on the public site
  add constraint events_public_ready check (public_approved_at is null or (
    status <> 'draft' and kind = 'public_ceremony'
    and btrim(title_en) <> '' and btrim(title_bg) <> ''
    and btrim(public_city_en) <> '' and btrim(public_city_bg) <> ''));
create index events_public_approved_by_idx on public.events (public_approved_by);
comment on column public.events.public_approved_by is 'The adult who put the event on the public website; null when it is not there. Cleared when what the website shows changes.';
comment on column public.events.public_city_en is 'City shown on the public website (English). Never the venue or the address.';
comment on column public.events.public_city_bg is 'City shown on the public website (Bulgarian). Never the venue or the address.';

-- Title, dates (and their precision), kind, chapter, scope or obligatory day: what was signed off is no longer what would
-- be shown. Cancelling changes none of them, so a visitor sees that the event is off.
create function internal.events_public_reset() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.public_approved_at is not null
     and (new.title_en, new.title_bg, new.starts_at, new.ends_at, new.date_precision, new.kind, new.scope, new.chapter_id,
          new.obligatory_day)
         is distinct from
         (old.title_en, old.title_bg, old.starts_at, old.ends_at, old.date_precision, old.kind, old.scope, old.chapter_id,
          old.obligatory_day) then
    new.public_approved_by := null;
    new.public_approved_at := null;
  end if;
  return new;
end $$;
revoke all on function internal.events_public_reset() from public, anon, authenticated;
create trigger events_public_reset before update on public.events
  for each row execute function internal.events_public_reset();

insert into app.audit_actions (code) values
  ('event.public_approved'),
  ('event.public_withdrawn')
on conflict do nothing;

-- Appended: register_require_audit would replace the list the earlier bands built.
update internal.require_audit_registry
   set allowed_actions = allowed_actions || array['event.public_approved', 'event.public_withdrawn']
 where table_name = 'public.events'::regclass and not ('event.public_approved' = any (allowed_actions));
