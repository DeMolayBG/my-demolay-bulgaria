-- M2k.1 points: the audit vocabulary. Automatic awards are system operations: they write ledger rows, not audit rows
-- (the ledger is their trace). `points.inactive_contacted` lists the "contacted" mark of the inactive list in the
-- officers' activity (it writes no ledger entry). The setting switch is audited as setting.changed.
insert into app.audit_actions (code) values
  ('points.recorded'),
  ('points.discretion_awarded'),
  ('points.reversed'),
  ('points.proposal_opened'),
  ('points.proposal_voted'),
  ('points.proposal_approved'),
  ('points.proposal_rejected'),
  ('points.proposal_withdrawn'),
  ('points.proposal_expired'),
  ('points.month_closed'),
  ('points.after_close_applied'),
  ('points.plan_updated'),
  ('points.catalogue_changed'),
  ('points.inactive_contacted')
on conflict do nothing;
