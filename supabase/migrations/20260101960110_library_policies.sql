-- M2g.3: who reads a submission under review.
--
-- A pending or rejected row is readable only by its uploader and by the holders of resource.approve for its
-- scope (the Chairman for the chapter's items, a system administrator for every item; for a national row,
-- a national or system grant). This is a RESTRICTIVE policy, AND-ed with the permissive
-- resources_select_member, so band 98's replacement of that policy (20260101980200, which applies after
-- band 96 on a fresh reset) needs no change and keeps working for active and archived rows.
--
-- resources_select_member alone would show a pending row like an active one (its `else` branch); the
-- restrictive policy is what hides it. The definer RPCs apply the same rule through
-- internal.library_visible_to (…960120).

create policy resources_select_review on public.resources as restrictive for select to authenticated
  using (
    status in ('active', 'archived')
    or uploaded_by = (select auth.uid())
    or chapter_id = any ((select app.chapters_for('resource.approve'))::uuid[])
    or (chapter_id is null and (select app.holds_national('resource.approve'))) );
