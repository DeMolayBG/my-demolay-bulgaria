-- M2h.2: the comment audit codes (entity type comment). Summary keys are messages.audit.comment*; metadata
-- holds ids and the reason code only, never a body or a name. Adding and deleting a comment is not audited.
insert into app.audit_actions (code) values
  ('comment.hidden'),
  ('comment.unhidden')
on conflict do nothing;
