-- M2j.1: phone notifications in the notify path.
--  * notification_prefs.categories gains a `push` boolean per category. Stored rows are not rewritten: a category without
--    the key reads as its default (internal.prefs_json merges the defaults in), and the validation accepts both shapes.
--  * internal.notify_users (latest body: 20260101970020_chat_notify_category.sql) keeps its signature and adds, after the
--    e-mail row, one push_outbox row per device of the reader when the reader's push switch of the category is on.
--  * internal.notify_important: the important-post path, which ignores every switch and the digest.
-- The bodies below are the latest ones with the lines marked "M2j" added; nothing else changes. Grants stay (create or replace).

create or replace function internal.default_notification_prefs() returns jsonb
language sql immutable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'categories', pg_catalog.jsonb_build_object(
      'announcements', '{"inApp":true,"email":true,"push":true}'::jsonb,
      'events',        '{"inApp":true,"email":true,"push":true}'::jsonb,
      'resources',     '{"inApp":true,"email":false,"push":false}'::jsonb,
      'chapter',       '{"inApp":true,"email":false,"push":true}'::jsonb,
      'approvals',     '{"inApp":true,"email":true,"push":true}'::jsonb,
      'account',       '{"inApp":true,"email":true,"push":true}'::jsonb,
      'system',        '{"inApp":true,"email":false,"push":false}'::jsonb,
      'chat',          '{"inApp":true,"email":false,"push":false}'::jsonb),
    'digest', 'off')
$$;

-- The eight categories, each {inApp, email} booleans and (M2j) an optional push boolean.
create or replace function internal.valid_notification_categories(p_categories jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select pg_catalog.jsonb_typeof(p_categories) = 'object'
     and (select pg_catalog.array_agg(k order by k) from pg_catalog.jsonb_object_keys(p_categories) k)
         = array['account', 'announcements', 'approvals', 'chapter', 'chat', 'events', 'resources', 'system']
     and not exists (
       select 1 from pg_catalog.jsonb_each(p_categories) e
        where pg_catalog.jsonb_typeof(e.value) <> 'object'
           or pg_catalog.jsonb_typeof(e.value -> 'inApp') <> 'boolean'
           or pg_catalog.jsonb_typeof(e.value -> 'email') <> 'boolean'
           -- M2j
           or (pg_catalog.jsonb_exists(e.value, 'push') and pg_catalog.jsonb_typeof(e.value -> 'push') <> 'boolean')
           or exists (select 1 from pg_catalog.jsonb_object_keys(e.value) k where k not in ('inApp', 'email', 'push')))
$$;

-- The stored categories with every missing key read as its default (M2j: old rows have no push key).
create or replace function internal.prefs_json(p_uid uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'categories', (select pg_catalog.jsonb_object_agg(d.key, d.value || coalesce(p.categories -> d.key, '{}'::jsonb))
                     from pg_catalog.jsonb_each((internal.default_notification_prefs()) -> 'categories') d),
    'digest', coalesce(p.digest, 'off'))
    from (select 1) x left join public.notification_prefs p on p.user_id = p_uid
$$;

-- Whether the reader's push switch of a category is on (absent = the default).
create function internal.push_wanted(p_user uuid, p_category text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    ((select p.categories from public.notification_prefs p where p.user_id = p_user) -> p_category ->> 'push')::boolean,
    ((internal.default_notification_prefs()) -> 'categories' -> p_category ->> 'push')::boolean,
    false)
$$;

-- One push_outbox row per device of the reader. The title is a fixed text per category (payload rule: no post title,
-- no name, no chapter); the link is the in-app path only.
create function internal.push_enqueue(p_user uuid, p_category text, p_title_key text, p_link jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_count int;
  v_link text := p_link ->> 'to';
begin
  if v_link is not null and v_link !~ '^/(?!/)[A-Za-z0-9/_?=&.-]*$' then
    v_link := null;
  end if;
  insert into public.push_outbox (subscription_id, user_id, category, title_key, link)
  select s.id, s.user_id, p_category, p_title_key, v_link
    from public.push_subscriptions s where s.user_id = p_user;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

create or replace function internal.notify_users(
  p_users uuid[], p_category text, p_key text, p_params jsonb default '{}', p_link jsonb default null,
  p_actor uuid default null, p_dedupe_key text default null, p_broadcast_id uuid default null) returns int
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_prefs jsonb;
  v_digest text;
  v_in_app boolean;
  v_email boolean;
  v_count int := 0;
  v_inserted int;
  v_title jsonb := pg_catalog.jsonb_build_object('kind', 'key', 'key', p_key || '.title', 'params', coalesce(p_params, '{}'::jsonb));
  v_body jsonb := pg_catalog.jsonb_build_object('kind', 'key', 'key', p_key || '.body', 'params', coalesce(p_params, '{}'::jsonb));
begin
  if p_category not in ('announcements', 'events', 'resources', 'chapter', 'approvals', 'account', 'system', 'chat') then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('category', p_category));
  end if;
  for r in
    select distinct m.user_id
      from unnest(coalesce(p_users, '{}'::uuid[])) u
      join public.members m on m.user_id = u
     where m.status = 'active' and m.user_id is distinct from p_actor
  loop
    select p.categories, p.digest into v_prefs, v_digest from public.notification_prefs p where p.user_id = r.user_id;
    if v_prefs is null then
      v_prefs := (internal.default_notification_prefs()) -> 'categories';
      v_digest := 'off';
    end if;
    v_in_app := coalesce((v_prefs -> p_category ->> 'inApp')::boolean, true);
    v_email := coalesce((v_prefs -> p_category ->> 'email')::boolean, false);
    v_inserted := 1;
    if v_in_app then
      insert into public.notifications (user_id, category, title, body, link, actor_id, dedupe_key, broadcast_id)
      values (r.user_id, p_category, v_title, v_body, p_link, p_actor, p_dedupe_key, p_broadcast_id)
      on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;
      get diagnostics v_inserted = row_count;
      v_count := v_count + v_inserted;
    end if;
    if v_email and v_inserted > 0 then
      insert into public.email_outbox (user_id, category, key, params, mode)
      values (r.user_id, p_category, p_key, coalesce(p_params, '{}'::jsonb),
              case when v_digest <> 'off' then 'digest' else 'immediate' end);
    end if;
    -- M2j: phone notifications, per device, when the reader's push switch of the category is on
    if v_inserted > 0 and internal.push_wanted(r.user_id, p_category) then
      perform internal.push_enqueue(r.user_id, p_category, 'push.titles.' || p_category, p_link);
    end if;
  end loop;
  return v_count;
end $$;

-- M2j: an important post. Every reader gets the in-app notification, one immediate e-mail and one push per device,
-- whatever their switches and digest; the dedupe key makes a second call a no-op for a reader already told.
create function internal.notify_important(
  p_users uuid[], p_key text, p_params jsonb, p_link jsonb, p_actor uuid, p_dedupe_key text) returns int
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_count int := 0;
  v_inserted int;
  v_title jsonb := pg_catalog.jsonb_build_object('kind', 'key', 'key', p_key || '.title', 'params', coalesce(p_params, '{}'::jsonb));
  v_body jsonb := pg_catalog.jsonb_build_object('kind', 'key', 'key', p_key || '.body', 'params', coalesce(p_params, '{}'::jsonb));
begin
  for r in
    select distinct m.user_id
      from unnest(coalesce(p_users, '{}'::uuid[])) u
      join public.members m on m.user_id = u
     where m.status = 'active' and m.user_id is distinct from p_actor
  loop
    insert into public.notifications (user_id, category, title, body, link, actor_id, dedupe_key)
    values (r.user_id, 'announcements', v_title, v_body, p_link, p_actor, p_dedupe_key)
    on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;
    get diagnostics v_inserted = row_count;
    if v_inserted > 0 then
      v_count := v_count + 1;
      insert into public.email_outbox (user_id, category, key, params, mode)
      values (r.user_id, 'announcements', p_key, coalesce(p_params, '{}'::jsonb), 'immediate');
      perform internal.push_enqueue(r.user_id, 'announcements', 'push.titles.important', p_link);
    end if;
  end loop;
  return v_count;
end $$;

-- Validates all eight categories ({inApp, email} booleans, M2j: push boolean optional) and the digest; stores only
-- those keys. A category saved without push keeps the stored push switch (or its default).
create or replace function public.notification_preferences_update(p_prefs jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_cat text;
  v_cats jsonb := '{}'::jsonb;
  v_digest text;
  v_current jsonb;
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  if pg_catalog.jsonb_typeof(p_prefs) is distinct from 'object' then
    perform internal.raise_validation('comms.errors.invalidPreferences', pg_catalog.jsonb_build_object('field', 'prefs'));
  end if;
  if pg_catalog.jsonb_typeof(p_prefs -> 'categories') is distinct from 'object' then
    perform internal.raise_validation('comms.errors.invalidPreferences', pg_catalog.jsonb_build_object('field', 'categories'));
  end if;
  v_current := internal.prefs_json(v_uid) -> 'categories';
  foreach v_cat in array array['announcements', 'events', 'resources', 'chapter', 'approvals', 'account', 'system', 'chat'] loop
    if pg_catalog.jsonb_typeof(p_prefs -> 'categories' -> v_cat) is distinct from 'object'
       or pg_catalog.jsonb_typeof(p_prefs -> 'categories' -> v_cat -> 'inApp') is distinct from 'boolean'
       or pg_catalog.jsonb_typeof(p_prefs -> 'categories' -> v_cat -> 'email') is distinct from 'boolean'
       -- M2j
       or (pg_catalog.jsonb_exists(p_prefs -> 'categories' -> v_cat, 'push')
           and pg_catalog.jsonb_typeof(p_prefs -> 'categories' -> v_cat -> 'push') is distinct from 'boolean') then
      perform internal.raise_validation('comms.errors.invalidPreferences', pg_catalog.jsonb_build_object('field', 'categories.' || v_cat));
    end if;
    v_cats := v_cats || pg_catalog.jsonb_build_object(v_cat, pg_catalog.jsonb_build_object(
      'inApp', (p_prefs -> 'categories' -> v_cat -> 'inApp'), 'email', (p_prefs -> 'categories' -> v_cat -> 'email'),
      'push', coalesce(p_prefs -> 'categories' -> v_cat -> 'push', v_current -> v_cat -> 'push')));
  end loop;
  if pg_catalog.jsonb_typeof(p_prefs -> 'digest') is distinct from 'string'
     or (p_prefs ->> 'digest') not in ('off', 'daily', 'weekly') then
    perform internal.raise_validation('comms.errors.invalidDigest', pg_catalog.jsonb_build_object('field', 'digest'));
  end if;
  v_digest := p_prefs ->> 'digest';
  insert into public.notification_prefs (user_id, categories, digest) values (v_uid, v_cats, v_digest)
  on conflict (user_id) do update set categories = excluded.categories, digest = excluded.digest;
  return internal.prefs_json(v_uid);
end $$;

revoke all on function internal.push_wanted(uuid, text), internal.push_enqueue(uuid, text, text, jsonb),
  internal.notify_important(uuid[], text, jsonb, jsonb, uuid, text) from public, anon, authenticated;
