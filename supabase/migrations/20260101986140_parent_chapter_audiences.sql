-- Owner decision 2027-01-02: a parent's chapter follows their linked child (20260101986110). Two audiences picked people
-- by their own members.chapter_id before checking a permission, so a parent with children in two chapters missed the
-- second chapter even though their grants now cover it. Both are copied with one change, marked "owner 2027-01-02":
-- a parent also counts for the chapters of their linked children (internal.parent_chapters).
--   * internal.post_audience_recipients (latest body 20260101980200): who is told of a published chapter post; the
--     feed.read check that follows is unchanged.
--   * internal.broadcast_audience (latest body 20260101400030): the members of a chapter for an administrator's
--     broadcast.
-- The new-event audience (internal.event_chapter_parents) already read the links. Grants stay (create or replace).

create or replace function internal.post_audience_recipients(p_id uuid) returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
declare
  p record;
  v_at timestamptz := internal.now();
  v_org boolean;
begin
  select * into p from public.posts where id = p_id;
  if not found then
    return '{}'::uuid[];
  end if;
  v_org := p.audience_scope in ('national', 'europe');
  return (
    select coalesce(array_agg(m.user_id order by m.user_id), '{}'::uuid[])
      from public.members m
     where m.status = 'active'
       and (v_org
            or m.chapter_id = any (p.chapter_ids)
            or (m.member_type = 'parent' and internal.parent_chapters(m.user_id) && p.chapter_ids)  -- owner 2027-01-02
            or exists (select 1 from public.role_assignments ra
                        where ra.user_id = m.user_id and ra.ended_at is null
                          and ra.scope_level in ('chapter', 'multi_chapter') and ra.chapter_ids && p.chapter_ids))
       and (case when v_org then internal.can_for(m.user_id, 'feed.read', '{}'::jsonb, v_at)
                 else exists (select 1 from unnest(p.chapter_ids) c
                               where internal.can_for(m.user_id, 'feed.read', pg_catalog.jsonb_build_object('chapterId', c), v_at)) end)
       and (p.audience_visibility = 'all_members'
            or (case when v_org then internal.can_for(m.user_id, 'translation.create', '{}'::jsonb, v_at)
                                  or internal.can_for(m.user_id, 'event.create', '{}'::jsonb, v_at)
                     else exists (select 1 from unnest(p.chapter_ids) c
                                   where internal.can_for(m.user_id, 'translation.create', pg_catalog.jsonb_build_object('chapterId', c), v_at)
                                      or internal.can_for(m.user_id, 'event.create', pg_catalog.jsonb_build_object('chapterId', c), v_at)) end)));
end $$;

create or replace function internal.broadcast_audience(p_scope text, p_chapter uuid, p_sender uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(pg_catalog.array_agg(m.user_id order by m.user_id), '{}'::uuid[])
    from public.members m
   where m.status = 'active'
     and m.user_id <> p_sender
     and (p_scope = 'national' or m.chapter_id = p_chapter
          or (m.member_type = 'parent' and p_chapter = any (internal.parent_chapters(m.user_id))))  -- owner 2027-01-02
$$;
