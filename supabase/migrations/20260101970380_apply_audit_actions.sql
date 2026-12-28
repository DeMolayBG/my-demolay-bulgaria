-- M2h.4: the application audit codes (entity type application). Summary keys are messages.audit.application*; metadata
-- holds ids, a step name, a date, a result code or field names, never a name, a contact or an answer.
insert into app.audit_actions (code) values
  ('application.submitted'),
  ('application.updated'),
  ('application.review_started'),
  ('application.step_recorded'),
  ('application.marked_ready'),
  ('application.ballot_recorded'),
  ('application.initiated'),
  ('application.withdrawn'),
  ('application.restricted_viewed')
on conflict do nothing;
