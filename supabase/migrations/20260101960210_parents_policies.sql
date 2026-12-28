-- M2g.8: who reads a parents' post by a direct select. No write grant: every change goes through the RPCs.
-- reject_reason is not granted: the author reads it through list_my_parent_posts.
create policy parent_posts_select on public.parent_posts for select to authenticated
  using (
    (status = 'published' and (select app.can_anywhere('parents.read')))
    or (author_id = (select auth.uid()) and (select app.is_active()))
    or (status in ('pending', 'rejected') and (select app.can_anywhere('parents.moderate')))
  );

revoke all on table public.parent_posts from public, anon, authenticated;
grant select (id, author_id, kind, title, body, status, created_at, published_at, decided_at)
  on table public.parent_posts to authenticated;

-- The read rule as one helper, for other features that show or attach to a parents' post (M2h comments):
-- a published post for an active holder of parents.read; any own post for an active author; a pending or
-- rejected post for a holder of parents.moderate. A withdrawn post only for its author.
create function internal.parent_post_visible_to(p_uid uuid, p_row public.parent_posts) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_uid is not null and (
    (p_row.status = 'published' and internal.can_for(p_uid, 'parents.read', '{}'::jsonb, internal.now()))
    or (p_row.author_id = p_uid and exists (select 1 from public.members m where m.user_id = p_uid and m.status = 'active'))
    or (p_row.status in ('pending', 'rejected') and internal.can_for(p_uid, 'parents.moderate', '{}'::jsonb, internal.now())))
$$;
revoke all on function internal.parent_post_visible_to(uuid, public.parent_posts) from public, anon, authenticated;
