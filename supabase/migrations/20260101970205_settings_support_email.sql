-- M2h.3: application settings and the support e-mail. Neither M2f (dues_settings) nor M2g on main created
-- app.settings, so M2h creates the mechanism: a key/value table, an allowlist of keys, a reader and one
-- audited writer for system administrators. `if not exists` and `create or replace` keep this safe if a
-- sibling milestone (M2g) creates the same objects first; the allowlist rows are inserted on conflict do nothing.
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
  ('support_email', 'The address shown in the help center answers (M2h.3).')
on conflict do nothing;

create or replace function internal.setting_get(p_key text) returns text
language sql stable security definer set search_path = '' as $$
  select s.value from app.settings s where s.key = p_key
$$;

-- The support address for every signed-in member (the help page and the FAQ show it). Empty when unset.
create or replace function public.get_support_email() returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then
    perform internal.raise_unauthorized();
  end if;
  return coalesce(internal.setting_get('support_email'), '');
end $$;

-- The audited writer (system administrators). An empty value clears the setting. The audit row carries the
-- key only, never the value.
create or replace function public.set_setting(p_key text, p_value text, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_value text := pg_catalog.btrim(coalesce(p_value, ''));
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() or not internal.can_for(v_uid, 'help.manage', '{}', internal.now()) then
    perform internal.raise_forbidden('faqDb.errors.forbidden', 'permission_denied');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'setting.changed') then
    return pg_catalog.jsonb_build_object('key', p_key, 'value', coalesce(internal.setting_get(p_key), ''));
  end if;
  if not exists (select 1 from app.setting_keys k where k.key = p_key) then
    perform internal.raise_validation('faqDb.errors.invalidInput', pg_catalog.jsonb_build_object('key', 'faqDb.errors.invalidInput'));
  end if;
  if char_length(v_value) > 254 then
    perform internal.raise_validation('faqDb.errors.invalidInput', pg_catalog.jsonb_build_object('value', 'faqDb.errors.invalidInput'));
  end if;
  if p_key = 'support_email' and v_value <> ''
     and v_value !~ '^[A-Za-z0-9._%+\-]+@[A-Za-z0-9](?:[A-Za-z0-9\-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9\-]*[A-Za-z0-9])?)+$' then
    perform internal.raise_validation('faqDb.errors.invalidEmail', pg_catalog.jsonb_build_object('value', 'faqDb.errors.invalidEmail'));
  end if;
  if v_value = '' then
    delete from app.settings where key = p_key;
  else
    insert into app.settings (key, value, updated_at, updated_by) values (p_key, v_value, internal.now(), v_uid)
    on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by;
  end if;
  perform internal.audit_append('setting.changed', 'setting', p_key, null, null,
    'messages.audit.settingChanged', '{}'::jsonb, pg_catalog.jsonb_build_object('key', p_key),
    null, false, p_request_id);
  return pg_catalog.jsonb_build_object('key', p_key, 'value', v_value);
end $$;

revoke all on function internal.setting_get(text) from public, anon, authenticated;
revoke all on function public.get_support_email(), public.set_setting(text, text, uuid) from public, anon;
grant execute on function public.get_support_email(), public.set_setting(text, text, uuid) to authenticated;
