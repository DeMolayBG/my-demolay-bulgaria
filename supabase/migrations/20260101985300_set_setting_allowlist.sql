-- Hardening 2026-12-29, item 2: the generic setter public.set_setting (M2h.3, 20260101970205) writes only the keys
-- that have no writer of their own. Until now any allowlisted key in app.setting_keys was writable through it by a
-- help.manage holder, so `europe_coordinator_email` skipped the address check of set_europe_coordinator_email
-- (20260101960400), `points_enabled` skipped points_set_enabled (20260101995050) and the sixteen `welcome_*` keys
-- skipped set_welcome_texts (20260101980500). The only app caller (faqRepository.setSupportEmail) passes
-- `support_email`.
--
-- Diff against 20260101970205 (body otherwise copied unchanged):
--   + the key is checked against the generic setter's own allowlist (today: support_email) BEFORE the request-id
--     replay, so a replay can no longer return the value of another key; a key with its own writer is refused
--     with the same error as an unknown key (PT422 faqDb.errors.invalidInput, field `key`).
-- A new key that should be written through this function is added to internal.set_setting_keys().

create function internal.set_setting_keys() returns text[]
language sql immutable set search_path = '' as $$
  select array['support_email']::text[]
$$;
revoke all on function internal.set_setting_keys() from public, anon, authenticated;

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
  if p_key is null or not (p_key = any (internal.set_setting_keys()))
     or not exists (select 1 from app.setting_keys k where k.key = p_key) then
    perform internal.raise_validation('faqDb.errors.invalidInput', pg_catalog.jsonb_build_object('key', 'faqDb.errors.invalidInput'));
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'setting.changed') then
    return pg_catalog.jsonb_build_object('key', p_key, 'value', coalesce(internal.setting_get(p_key), ''));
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

revoke all on function public.set_setting(text, text, uuid) from public, anon;
grant execute on function public.set_setting(text, text, uuid) to authenticated;
