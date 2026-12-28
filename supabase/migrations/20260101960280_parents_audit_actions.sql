-- M2g.8: the audit codes of the parents' feed and the commit-time guard on public.parent_posts.
insert into app.audit_actions (code) values
  ('parent_post.submitted'),
  ('parent_post.approved'),
  ('parent_post.rejected'),
  ('parent_post.withdrawn')
on conflict do nothing;

select internal.register_require_audit('public.parent_posts'::regclass, 'parent_post', 'id',
  array['parent_post.approved', 'parent_post.rejected', 'parent_post.submitted', 'parent_post.withdrawn']);
