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
