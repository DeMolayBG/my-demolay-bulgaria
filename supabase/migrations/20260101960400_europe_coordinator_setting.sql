-- M2g.6 follow-up: the DeMolay Europe coordinator's address for /abroad lives in the setting
-- `europe_coordinator_email` (internal.settings, no grants). A system administrator sets or clears it;
-- every person who may open /abroad (event.rsvp or chapter.read, so not a parent) reads it. The page
-- hides the contact button while it is empty. The audit row records that it changed, not the address.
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
  return (select nullif(btrim(s.value), '') from internal.settings s where s.key = 'europe_coordinator_email');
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
      delete from internal.settings where key = 'europe_coordinator_email';
    else
      insert into internal.settings (key, value) values ('europe_coordinator_email', v_email)
      on conflict (key) do update set value = excluded.value;
    end if;
    perform internal.audit_append('setting.europe_coordinator_set', 'setting', 'europe_coordinator_email', null, null,
      'abroad.audit.coordinatorSet', '{}'::jsonb, pg_catalog.jsonb_build_object('set', v_email is not null),
      null, false, p_request_id);
  end if;
  return (select nullif(btrim(s.value), '') from internal.settings s where s.key = 'europe_coordinator_email');
end $$;

revoke all on function public.europe_coordinator_email(), public.set_europe_coordinator_email(text, uuid) from public, anon;
grant execute on function public.europe_coordinator_email(), public.set_europe_coordinator_email(text, uuid) to authenticated;
