-- Owner follow-ups 2026-12-28, item 1: the "Welcome to My DeMolay" page. Its four sections (what is new, the
-- community rules, advice, requests from the leadership) ship as default text in the app (i18n); a system
-- administrator may replace any of them without a deploy. The replacements live in app.settings (M2h.3,
-- 20260101970205), one key per section, audience (member or parent: parents are addressed with "вие") and
-- language. A missing key means "use the default text".
--
--  * app.settings.value may now hold 2000 characters (was 500); set_setting keeps its own 254 cap for the keys
--    it writes, so the support address is unchanged.
--  * 16 allowlisted keys welcome_<section>_<audience>_<lang>.
--  * public.welcome_texts(): every active signed-in person reads the stored replacements ('' when unset).
--  * public.set_welcome_texts(audience, lang, texts): help.manage (system administrators) writes the four
--    sections of one audience and language at once; '' restores the default. One audit row, `setting.changed`,
--    with the audience and language only, never the text.
--  * internal.tour_keys() gains 'welcome': the page is acknowledged once per account through tours_mark_seen,
--    next to the existing 'install' key that the install guide now uses on its own.

alter table app.settings drop constraint if exists settings_value_check;
alter table app.settings add constraint settings_value_check check (char_length(value) <= 2000);

insert into app.setting_keys (key, description)
select 'welcome_' || s || '_' || a || '_' || l,
       'Welcome page, section ' || s || ', ' || a || ' audience, ' || l || ' (owner follow-ups 2026-12-28). Unset: the default text.'
  from unnest(array['whats_new', 'rules', 'advice', 'requests']) s,
       unnest(array['member', 'parent']) a,
       unnest(array['en', 'bg']) l
on conflict do nothing;

-- The sections: API name (camelCase) and key part.
create function internal.welcome_sections() returns table (api text, part text)
language sql immutable set search_path = '' as $$
  values ('whatsNew', 'whats_new'), ('rules', 'rules'), ('advice', 'advice'), ('requests', 'requests')
$$;

-- {member: {en: {whatsNew, rules, advice, requests}, bg: {...}}, parent: {...}}; '' where no text is stored.
create function internal.welcome_texts_json() returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_object_agg(a.audience, (
           select pg_catalog.jsonb_object_agg(l.lang, (
                    select pg_catalog.jsonb_object_agg(s.api,
                             coalesce(internal.setting_get('welcome_' || s.part || '_' || a.audience || '_' || l.lang), ''))
                      from internal.welcome_sections() s))
             from (values ('en'), ('bg')) l (lang)))
    from (values ('member'), ('parent')) a (audience)
$$;

create function public.welcome_texts() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  return internal.welcome_texts_json();
end $$;

create function public.set_welcome_texts(p_audience text, p_lang text, p_texts jsonb, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  s record;
  v_key text;
  v_value text;
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() or not internal.can_for(v_uid, 'help.manage', '{}', internal.now()) then
    perform internal.raise_forbidden('faqDb.errors.forbidden', 'permission_denied');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'setting.changed') then
    return internal.welcome_texts_json();
  end if;
  if p_audience is null or p_audience not in ('member', 'parent') then
    perform internal.raise_validation('faqDb.errors.invalidInput', pg_catalog.jsonb_build_object('audience', 'faqDb.errors.invalidInput'));
  end if;
  if p_lang is null or p_lang not in ('en', 'bg') then
    perform internal.raise_validation('faqDb.errors.invalidInput', pg_catalog.jsonb_build_object('lang', 'faqDb.errors.invalidInput'));
  end if;
  if p_texts is null or pg_catalog.jsonb_typeof(p_texts) <> 'object'
     or (select pg_catalog.array_agg(k order by k) from pg_catalog.jsonb_object_keys(p_texts) k)
        is distinct from array['advice', 'requests', 'rules', 'whatsNew'] then
    perform internal.raise_validation('faqDb.errors.invalidInput', pg_catalog.jsonb_build_object('texts', 'faqDb.errors.invalidInput'));
  end if;
  for s in select * from internal.welcome_sections() loop
    if pg_catalog.jsonb_typeof(p_texts -> s.api) <> 'string'
       or char_length(pg_catalog.btrim(p_texts ->> s.api)) > 2000 then
      perform internal.raise_validation('faqDb.errors.invalidInput', pg_catalog.jsonb_build_object(s.api, 'faqDb.errors.invalidInput'));
    end if;
  end loop;

  for s in select * from internal.welcome_sections() loop
    v_key := 'welcome_' || s.part || '_' || p_audience || '_' || p_lang;
    v_value := pg_catalog.btrim(p_texts ->> s.api);
    if v_value = '' then
      delete from app.settings where key = v_key;
    else
      insert into app.settings (key, value, updated_at, updated_by) values (v_key, v_value, internal.now(), v_uid)
      on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by;
    end if;
  end loop;
  perform internal.audit_append('setting.changed', 'setting', 'welcome_' || p_audience || '_' || p_lang, null, null,
    'messages.audit.settingChanged', '{}'::jsonb,
    pg_catalog.jsonb_build_object('key', 'welcome', 'audience', p_audience, 'lang', p_lang),
    null, false, p_request_id);
  return internal.welcome_texts_json();
end $$;

-- The tour keys: 'welcome' joins the allowlist (body otherwise as 20260101960310).
create or replace function internal.tour_keys() returns text[]
language sql immutable set search_path = '' as $$
  select array['member', 'active_dues', 'parent', 'ch_mc', 'ch_sec', 'ch_treas', 'ch_chairman',
               'national', 'nat_treas', 'sysadmin', 'install', 'welcome']
$$;

revoke all on function internal.welcome_sections(), internal.welcome_texts_json() from public, anon, authenticated;
revoke all on function public.welcome_texts(), public.set_welcome_texts(text, text, jsonb, uuid) from public, anon;
grant execute on function public.welcome_texts(), public.set_welcome_texts(text, text, jsonb, uuid) to authenticated;
