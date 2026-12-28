-- M2h.1: the chat audit codes (entity types conversation and message_report). Summary keys are
-- messages.audit.chat*; metadata holds ids and codes only, never a body or a name.
insert into app.audit_actions (code) values
  ('chat.conversation_reported'),
  ('chat.report_read'),
  ('chat.report_closed'),
  ('chat.message_hidden'),
  ('chat.message_unhidden'),
  ('chat.member_muted'),
  ('chat.member_unmuted')
on conflict do nothing;

