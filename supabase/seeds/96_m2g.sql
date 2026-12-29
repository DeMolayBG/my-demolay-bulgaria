-- M2g (band 96): test registrations only, no data. The service functions of band 96 for the lint allowlist and
-- the audited per-person usage reads for the audited-RPC meta-test (72_meta_audit.sql).
set local dm.seeding = 'on';

insert into tests.lint_allow (kind, name, domain, reason) values
  ('service_function', 'public.service_usage_record_session', 'usage', 'Called by the usage-session edge function with the verified user id and the client address.'),
  ('service_function', 'public.service_usage_geo_attribution_set', 'usage', 'Called by scripts/build-geo-db.mjs after loading the geo database.'),
  ('service_function', 'public.service_image_scrub_mark', 'library', 'Called by the image-scrub edge function after it scrubbed an image or verified a video.'),
  ('service_function', 'public.service_images_unscrubbed', 'library', 'Called by the sweep of the image-scrub edge function.'),
  ('service_function', 'public.service_image_scrub_failed', 'library', 'Called by the sweep of the image-scrub edge function when an object fails (hardening 2026-12-29).'),
  ('service_function', 'public.service_resource_upload_scrubbable', 'library', 'Called by the image-scrub edge function before it cleans a library object a member named.'),
  ('service_function', 'public.service_library_expired_objects', 'library', 'Called by the scrub sweep to delete the files of rejected and withdrawn submissions.');

insert into tests.audited_rpcs (rpc, action, persona, args) values
  ('usage_user_detail', 'usage.user_viewed', 'u-admin', '{"p_user": "uid:x-senior", "p_from": "2026-01-01", "p_to": "2026-01-31"}'),
  ('usage_recent_sessions', 'usage.user_viewed', 'u-admin', '{"p_limit": 10}');
