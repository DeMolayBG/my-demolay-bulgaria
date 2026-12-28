-- M2h.3: the help center audit codes (entity types faq_item and setting). Metadata holds ids, a count or the
-- setting key, never a text or a value.
insert into app.audit_actions (code) values
  ('faq.created'),
  ('faq.updated'),
  ('faq.deleted'),
  ('faq.reordered'),
  ('setting.changed')
on conflict do nothing;
