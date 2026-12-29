-- Follow-up of M2j decision 7 (spec question 4): a linked parent may turn off a minor's phone notifications, per
-- category or all. Phone notifications stay on by default for everyone (owner answer (e), 2026-12-28); the parent's
-- switch is the only thing that turns a minor's off besides the minor's own switches.
--
-- This file is in band 99, after 20260101990100: the objects it replaces (internal.push_enqueue, public.push_status)
-- are created in band 99, so a band-98 file would run before them on a fresh reset.
--
--  * public.minor_push_controls: one row per child (shared by the child's parents; the last change wins and names
--    who made it). RLS forced, no grant: read and written only through the functions below.
--  * Applied in internal.push_enqueue (latest body: 20260101990030), the one point every phone notification passes
--    (notify_users, notify_important, push_test): a minor whose parent turned the category, or everything, off gets
--    no phone notification there. In-app notifications and e-mail are not touched, important posts included. The
--    age is read at send time, so the switch lapses by itself on the child's 18th birthday.
--  * public.parent_minor_push_list(): the caller's linked minor children with their switches (a parent only; [] for
--    anyone else). public.parent_minor_push_set(child, all_off, categories, request_id): a parent linked to the
--    child (internal.parent_may_act_for), the child a minor; audited as parent.minor_push_changed with the switches
--    only. public.push_status (latest body: 20260101990070) also answers parentOff, so the minor's own settings say
--    what the parent turned off.

create table public.minor_push_controls (
  child_id       uuid primary key references public.members (user_id) on delete cascade,
  all_off        boolean not null default false,
  off_categories text[] not null default '{}'
    check (off_categories <@ array['announcements', 'events', 'resources', 'chapter', 'approvals', 'account', 'system']::text[]),
  updated_by     uuid references public.members (user_id) on delete set null,
  updated_at     timestamptz not null default internal.now()
);
comment on table public.minor_push_controls is 'PII+MINORS: phone-notification switches a linked parent set for a minor (M2j decision 7). Written only by parent_minor_push_set.';
create index minor_push_controls_updated_by_idx on public.minor_push_controls (updated_by);

alter table public.minor_push_controls enable row level security;
alter table public.minor_push_controls force row level security;
revoke all on public.minor_push_controls from public, anon, authenticated;

insert into app.audit_actions (code) values ('parent.minor_push_changed') on conflict do nothing;

-- The categories with a phone switch (chat has none, M2j).
create function internal.push_categories() returns text[]
language sql immutable set search_path = '' as $$
  select array['announcements', 'events', 'resources', 'chapter', 'approvals', 'account', 'system']
$$;

-- What a parent turned off for this member: {allOff, categories}, or null when nothing is off or the member is not a
-- minor (any more).
create function internal.minor_push_off(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object('allOff', c.all_off, 'categories', pg_catalog.to_jsonb(c.off_categories))
    from public.minor_push_controls c
   where c.child_id = p_user and (c.all_off or pg_catalog.cardinality(c.off_categories) > 0)
     and coalesce(internal.child_age(p_user) < app.limit('ADULT_AGE'), false)
$$;

-- Does a parent's switch stop this phone notification?
create function internal.minor_push_blocked(p_user uuid, p_category text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.minor_push_controls c
     where c.child_id = p_user and (c.all_off or p_category = any (c.off_categories))
       and coalesce(internal.child_age(p_user) < app.limit('ADULT_AGE'), false))
$$;

-- One push_outbox row per device of the reader (body of 20260101990030), unless a parent turned the category off.
create or replace function internal.push_enqueue(p_user uuid, p_category text, p_title_key text, p_link jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_count int;
  v_link text := p_link ->> 'to';
begin
  if internal.minor_push_blocked(p_user, p_category) then  -- parent's switch (M2j decision 7)
    return 0;
  end if;
  if v_link is not null and v_link !~ '^/(?!/)[A-Za-z0-9/_?=&.-]*$' then
    v_link := null;
  end if;
  insert into public.push_outbox (subscription_id, user_id, category, title_key, link)
  select s.id, s.user_id, p_category, p_title_key, v_link
    from public.push_subscriptions s where s.user_id = p_user;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- Whether this device is registered for the caller, how many devices the caller has, and what a parent turned off.
create or replace function public.push_status(p_endpoint text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  return pg_catalog.jsonb_build_object(
    'subscribed', p_endpoint is not null
                  and exists (select 1 from public.push_subscriptions s where s.endpoint = p_endpoint and s.user_id = v_uid),
    'devices', (select count(*)::int from public.push_subscriptions s where s.user_id = v_uid),
    'parentOff', internal.minor_push_off(v_uid));
end $$;

-- The caller, when an active parent; else null.
create function internal.minor_push_parent() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  if exists (select 1 from public.members m where m.user_id = v_uid and m.member_type = 'parent' and m.status = 'active') then
    return v_uid;
  end if;
  return null;
end $$;

create function internal.minor_push_json(p_child uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'childId', m.user_id,
    'displayName', internal.loc(m.display_name_en, m.display_name_bg),
    'allOff', coalesce(c.all_off, false),
    'offCategories', pg_catalog.to_jsonb(coalesce(c.off_categories, '{}'::text[])),
    'updatedAt', case when c.updated_at is null then null else internal.iso(c.updated_at) end)
    from public.members m
    left join public.minor_push_controls c on c.child_id = m.user_id
   where m.user_id = p_child
$$;

-- The children this parent may act for who are minors and active members.
create function internal.minor_push_children(p_parent uuid) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select c.user_id from public.members c
   where c.member_type <> 'parent' and c.status = 'active'
     and coalesce(internal.child_age(c.user_id) < app.limit('ADULT_AGE'), false)
     and internal.parent_may_act_for(p_parent, c.user_id)
$$;

create function public.parent_minor_push_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.minor_push_parent();
begin
  if v_uid is null then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(internal.minor_push_json(x.id) order by x.id)
      from internal.minor_push_children(v_uid) x (id)), '[]'::jsonb);
end $$;

create function public.parent_minor_push_set(p_child_id uuid, p_all_off boolean, p_off_categories text[], p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.minor_push_parent();
  v_cats text[];
  v_chapter uuid;
begin
  if v_uid is null then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if p_child_id is null or not exists (select 1 from internal.minor_push_children(v_uid) x (id) where x.id = p_child_id) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'parent.minor_push_changed') then
    return internal.minor_push_json(p_child_id);
  end if;
  if p_all_off is null or (p_off_categories is not null and not (p_off_categories <@ internal.push_categories())) then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('categories', 'dbCore.errors.invalidInput'));
  end if;
  select coalesce(pg_catalog.array_agg(distinct x order by x), '{}'::text[]) into v_cats
    from unnest(coalesce(p_off_categories, '{}'::text[])) x;
  insert into public.minor_push_controls (child_id, all_off, off_categories, updated_by, updated_at)
  values (p_child_id, p_all_off, v_cats, v_uid, internal.now())
  on conflict (child_id) do update
     set all_off = excluded.all_off, off_categories = excluded.off_categories,
         updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  select m.chapter_id into v_chapter from public.members m where m.user_id = p_child_id;
  perform internal.audit_append('parent.minor_push_changed', 'member', p_child_id::text, v_chapter, p_child_id,
    'messages.audit.minorPushChanged', '{}'::jsonb,
    pg_catalog.jsonb_build_object('allOff', p_all_off, 'categories', pg_catalog.to_jsonb(v_cats)),
    null, false, p_request_id);
  return internal.minor_push_json(p_child_id);
end $$;

revoke all on function internal.push_categories(), internal.minor_push_off(uuid), internal.minor_push_blocked(uuid, text),
  internal.minor_push_parent(), internal.minor_push_json(uuid), internal.minor_push_children(uuid)
  from public, anon, authenticated;
revoke all on function public.parent_minor_push_list(), public.parent_minor_push_set(uuid, boolean, text[], uuid) from public, anon;
grant execute on function public.parent_minor_push_list(), public.parent_minor_push_set(uuid, boolean, text[], uuid) to authenticated;
