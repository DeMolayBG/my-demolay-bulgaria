-- Owner decision 2027-01-02: a parent's chapter follows their linked child.
--
-- Before this migration a parent's own members.chapter_id could differ from the child's: at sign-up the parent picked a
-- chapter in the form while the child was found by DeM ID in any chapter, parent_link_add could link across chapters,
-- and a child's move to another chapter did not move the parent. The parent's chapter-level member-type grants
-- (event.read, feed.read, resource.read, parents.read, ...) were resolved against that own chapter.
--
-- 1. internal.parent_chapters(uid): the chapters of the parent's children on open links (active, non-parent children,
--    the same predicate as internal.event_chapter_parents), ordered by the first link. For a parent, "their chapters".
-- 2. internal.effective_grants_raw (latest body 20260101930420, copied with one change): a parent's member-type grants
--    of chapter scope cover internal.parent_chapters instead of the parent's own chapter. A parent with one child keeps
--    the level 'chapter' (the child's chapter is also the parent's own, see 3); children in several chapters give
--    'multi_chapter'; a parent with no active linked child keeps the own chapter, as before (the golden corpus pins
--    that case). Role and special-assignment grants are unchanged. Every app.can*, app.chapters_for, internal.can_for and RLS policy follows.
-- 3. members.chapter_id of a parent is kept in sync, so older code paths stay right: on a new link, an ended link and a
--    child's chapter change it becomes the chapter of the first open link by link date (an active child first). With no
--    open link left it stays as it is (the column is not null). Each change is audited as
--    'member.chapter_followed_child' (system, the parent as subject); existing parents are backfilled below.
-- 4. The guard of parent_child_links (latest body 20260101930340) let no column but ended_at change, so the maintenance
--    update of child_chapter_id in internal.members_chapter_sync refused to move any child who had a parent link. It now
--    accepts child_chapter_id changing to the child's current chapter.
-- 5. app.my_chapter_ids (the feed's "my chapters" filter) also lists a parent's children's chapters.

insert into app.audit_actions (code) values ('member.chapter_followed_child') on conflict do nothing;

-- The list of 20260101930400 repeated in full (register_require_audit replaces it), plus the new action.
select internal.register_require_audit('public.members', 'member', 'user_id',
  array['member.status_changed', 'member.profile_updated', 'member.phone_changed', 'member.email_changed',
        'member.consent_changed', 'account.signup_submitted', 'account.approved', 'account.rejected',
        'invitation.accepted', 'member.promoted_senior', 'person.chapter_picked', 'member.admin_bootstrapped',
        'member.chapter_followed_child']);

-- 1 --------------------------------------------------------------------------------------------------------------------
create function internal.parent_chapters(p_uid uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(pg_catalog.array_agg(x.chapter_id order by x.first_at, x.first_id), '{}'::uuid[])
    from (select c.chapter_id, pg_catalog.min(l.created_at) as first_at,
                 (pg_catalog.array_agg(l.id order by l.created_at, l.id))[1] as first_id
            from public.parent_child_links l
            join public.members c on c.user_id = l.child_id and c.status = 'active' and c.member_type <> 'parent'
           where l.parent_id = p_uid and l.ended_at is null
           group by c.chapter_id) x
$$;

-- 2 --------------------------------------------------------------------------------------------------------------------
create or replace function internal.effective_grants_raw(p_uid uuid, p_at timestamptz default internal.now())
returns table (permission text, scope_level text, chapter_ids uuid[], national_only boolean, linked boolean, source text, source_id uuid)
language sql stable security definer set search_path = '' as $$
  with m as (
    select user_id, member_type, chapter_id as home,
           case when member_type = 'parent' then nullif(internal.parent_chapters(user_id), '{}'::uuid[]) end as linked_chapters
      from public.members where user_id = p_uid and status = 'active'
  )
  select g.permission, r.level, r.chapter_ids, false, g.linked, 'member_type'::text, null::uuid
    from m
    join app.member_type_grants g using (member_type)
    cross join lateral internal.resolve_scope(g.scope_level,
      case when m.linked_chapters is null or m.linked_chapters = array[m.home] then 'chapter' else 'multi_chapter' end,
      coalesce(m.linked_chapters, array[m.home]), m.home) r
  union all
  select g.permission, r.level, r.chapter_ids, g.national_only, g.linked, 'role'::text, ra.id
    from m
    join public.role_assignments ra on ra.user_id = m.user_id and ra.ended_at is null
    join app.role_grants g on g.role = ra.role
    cross join lateral internal.resolve_scope(g.scope_level, ra.scope_level, ra.chapter_ids, m.home) r
  union all
  select sa.permission, sa.scope_level, sa.chapter_ids, false, false, 'special_assignment'::text, sa.id
    from m
    join public.special_assignments sa on sa.user_id = m.user_id
   where (sa.revoked_at is null or sa.revoked_at > p_at) and sa.starts_at <= p_at and p_at < sa.ends_at
$$;

-- 3 --------------------------------------------------------------------------------------------------------------------
create function internal.parent_chapter_follow(p_parent uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_from uuid;
  v_to uuid;
begin
  select m.chapter_id into v_from from public.members m where m.user_id = p_parent and m.member_type = 'parent' for update;
  if not found then
    return;
  end if;
  select c.chapter_id into v_to
    from public.parent_child_links l
    join public.members c on c.user_id = l.child_id and c.member_type <> 'parent'
   where l.parent_id = p_parent and l.ended_at is null
   order by (c.status = 'active') desc, l.created_at, l.id
   limit 1;
  if v_to is null or v_to = v_from then
    return;
  end if;
  update public.members set chapter_id = v_to where user_id = p_parent;
  perform internal.audit_append('member.chapter_followed_child', 'member', p_parent::text, v_to, p_parent,
    'peopleDb.audit.parentChapterFollowed', '{}', pg_catalog.jsonb_build_object('from', v_from, 'to', v_to), null, true);
end $$;

create function internal.parent_links_follow() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform internal.parent_chapter_follow(new.parent_id);
  return null;
end $$;

create trigger parent_child_links_follow after insert or update of ended_at on public.parent_child_links
  for each row execute function internal.parent_links_follow();

create function internal.child_chapter_follow() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_parent uuid;
begin
  for v_parent in select distinct l.parent_id from public.parent_child_links l
                   where l.child_id = new.user_id and l.ended_at is null order by l.parent_id loop
    perform internal.parent_chapter_follow(v_parent);
  end loop;
  return null;
end $$;

create trigger members_child_chapter_follow after update of chapter_id on public.members
  for each row when (old.chapter_id is distinct from new.chapter_id and new.member_type <> 'parent')
  execute function internal.child_chapter_follow();

-- 4 --------------------------------------------------------------------------------------------------------------------
create or replace function internal.parent_child_links_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_parent public.members%rowtype;
  v_child public.members%rowtype;
begin
  if tg_op = 'INSERT' then
    select * into v_parent from public.members m where m.user_id = new.parent_id;
    select * into v_child from public.members m where m.user_id = new.child_id;
    if v_parent.user_id is null or v_parent.member_type <> 'parent' or v_parent.status not in ('pending', 'active') then
      raise exception using errcode = 'PT422', message = 'dbCore.errors.invalidLink', detail = 'parent';
    end if;
    if v_child.user_id is null or v_child.member_type = 'parent'
       or not (v_child.status = 'active' or (v_child.status = 'pending' and new.source = 'admin')) then
      raise exception using errcode = 'PT422', message = 'dbCore.errors.invalidLink', detail = 'child';
    end if;
    new.child_chapter_id := v_child.chapter_id;
    return new;
  end if;
  -- UPDATE: ended_at may change, once; child_chapter_id only to the child's current chapter (internal.members_chapter_sync).
  if (new.id, new.parent_id, new.child_id, new.source, new.created_at, new.created_by)
     is distinct from (old.id, old.parent_id, old.child_id, old.source, old.created_at, old.created_by)
     or (old.ended_at is not null and new.ended_at is distinct from old.ended_at)
     or (new.child_chapter_id is distinct from old.child_chapter_id
         and new.child_chapter_id is distinct from (select m.chapter_id from public.members m where m.user_id = new.child_id)) then
    raise exception using errcode = 'PT403', message = 'dbCore.errors.forbidden', hint = 'immutable';
  end if;
  return new;
end $$;

-- 5 --------------------------------------------------------------------------------------------------------------------
create or replace function app.my_chapter_ids() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct c), '{}'::uuid[])
    from (
      select m.chapter_id as c from public.members m where m.user_id = (select auth.uid()) and m.status = 'active'
      union
      select unnest(ra.chapter_ids)
        from public.role_assignments ra
        join public.members m on m.user_id = ra.user_id and m.status = 'active'
       where ra.user_id = (select auth.uid()) and ra.ended_at is null and ra.chapter_ids is not null
      union
      select unnest(internal.parent_chapters(m.user_id))
        from public.members m
       where m.user_id = (select auth.uid()) and m.status = 'active' and m.member_type = 'parent'
    ) x
$$;

revoke all on function internal.parent_chapters(uuid), internal.parent_chapter_follow(uuid), internal.parent_links_follow(),
  internal.child_chapter_follow() from public, anon, authenticated;

-- Backfill: every parent with an open link follows the child now (audited per changed parent).
do $$
declare
  v_parent uuid;
begin
  for v_parent in select distinct l.parent_id from public.parent_child_links l where l.ended_at is null order by l.parent_id loop
    perform internal.parent_chapter_follow(v_parent);
  end loop;
end $$;
