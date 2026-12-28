-- M2g.6 follow-up: the DeMolay Europe coordinator's address for /abroad lives in app.settings under the key
-- `europe_coordinator_email`. app.settings, app.setting_keys and internal.setting_get are created here with
-- exactly the definitions of M2h.3 (20260101970205_settings_support_email.sql): `if not exists` and
-- `create or replace` keep the two milestones compatible in either merge order. A system administrator sets
-- or clears the address; every person who may open /abroad (event.rsvp or chapter.read, so not a parent)
-- reads it. The page hides the contact button while it is empty. The audit row records that it changed,
-- not the address.
create table if not exists app.setting_keys (
  key         text primary key check (key ~ '^[a-z][a-z0-9_]{1,62}$'),
  description text not null
);

create table if not exists app.settings (
  key        text primary key references app.setting_keys (key),
  value      text not null check (char_length(value) <= 500),
  updated_at timestamptz not null default internal.now(),
  updated_by uuid references public.members (user_id) on delete set null
);

create index if not exists settings_updated_by_idx on app.settings (updated_by);

alter table app.setting_keys enable row level security;
alter table app.setting_keys force row level security;
alter table app.settings enable row level security;
alter table app.settings force row level security;
revoke all on app.setting_keys, app.settings from public, anon, authenticated;

comment on table app.settings is 'Application settings by key (M2h.3); read through internal.setting_get, written only by public.set_setting (audited, key only).';

insert into app.setting_keys (key, description) values
  ('europe_coordinator_email', 'The DeMolay Europe coordinator''s address on the "DeMolay around the world" page (M2g.6).')
on conflict do nothing;

create or replace function internal.setting_get(p_key text) returns text
language sql stable security definer set search_path = '' as $$
  select s.value from app.settings s where s.key = p_key
$$;
revoke all on function internal.setting_get(text) from public, anon, authenticated;

insert into app.audit_actions (code) values ('setting.europe_coordinator_set') on conflict do nothing;

create function public.europe_coordinator_email() returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  if not (app.can_anywhere('event.rsvp') or app.can_anywhere('chapter.read')) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  return nullif(btrim(internal.setting_get('europe_coordinator_email')), '');
end $$;

create function public.set_europe_coordinator_email(p_email text, p_request_id uuid default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text := nullif(pg_catalog.lower(btrim(coalesce(p_email, ''))), '');
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  if not app.can_anywhere('system.manage') then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if not internal.audit_replay(v_uid, p_request_id, 'setting.europe_coordinator_set') then
    if v_email is not null and (char_length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then
      perform internal.raise_validation('validation.invalidEmail', '{"email":"invalid"}'::jsonb);
    end if;
    if v_email is null then
      delete from app.settings where key = 'europe_coordinator_email';
    else
      insert into app.settings (key, value, updated_at, updated_by) values ('europe_coordinator_email', v_email, internal.now(), v_uid)
      on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by;
    end if;
    perform internal.audit_append('setting.europe_coordinator_set', 'setting', 'europe_coordinator_email', null, null,
      'abroad.audit.coordinatorSet', '{}'::jsonb, pg_catalog.jsonb_build_object('set', v_email is not null),
      null, false, p_request_id);
  end if;
  return nullif(btrim(internal.setting_get('europe_coordinator_email')), '');
end $$;

revoke all on function public.europe_coordinator_email(), public.set_europe_coordinator_email(text, uuid) from public, anon;
grant execute on function public.europe_coordinator_email(), public.set_europe_coordinator_email(text, uuid) to authenticated;
