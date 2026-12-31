-- M5.1: the enquiry audit codes (entity type enquiry; metadata holds the enquiry id only) and the route ids of the
-- inbox in the usage allowlist.
insert into app.audit_actions (code) values
  ('enquiry.answered'),
  ('enquiry.reopened'),
  ('enquiry.closed'),
  ('enquiry.deleted')
on conflict do nothing;

insert into app.usage_features (route_id) values ('enquiries'), ('enquiryDetail') on conflict do nothing;
