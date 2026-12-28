-- M2j.1: the audit actions of band 99, and the commit-time guards of public.posts and public.events learn the ones written
-- to those tables. The guard lists are APPENDED to (register_require_audit would replace what the earlier bands built).
insert into app.audit_actions (code) values
  ('post.engagement_set'),
  ('post.acks_exported'),
  ('post.ack_reminders_sent'),
  ('poll.created'),
  ('poll.closed'),
  ('event.guests_changed')
on conflict do nothing;

update internal.require_audit_registry
   set allowed_actions = allowed_actions || array['post.engagement_set', 'post.ack_reminders_sent']
 where table_name = 'public.posts'::regclass
   and not ('post.engagement_set' = any (allowed_actions));

update internal.require_audit_registry
   set allowed_actions = allowed_actions || array['event.guests_changed']
 where table_name = 'public.events'::regclass
   and not ('event.guests_changed' = any (allowed_actions));
