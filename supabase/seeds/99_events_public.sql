-- The public sign-off of events (M5.9). Fictional data only. The installation of officers (event 2, "Public installation
-- ceremony" in its own description) is marked as the public ceremony it is, so that it can be put on the public site.
-- Nothing is approved by the seed: the dates of the fixtures are fixed, and the tests approve what they need.
set local dm.seeding = 'on';

update public.events set kind = 'public_ceremony' where id = 'e2000000-0000-4000-8000-000000000002';

insert into tests.lint_allow (kind, name, domain, reason) values
  ('anon_object', 'public.public_events', 'events', 'The public website: approved upcoming events, title, date and city only.');

insert into tests.audited_rpcs (rpc, action, persona, args) values
  ('event_public_set', 'event.public_approved', 'u-s12',
   '{"p_event_id":"e2000000-0000-4000-8000-000000000002","p_on":true,"p_city":{"en":"Sofia","bg":"София"}}');
