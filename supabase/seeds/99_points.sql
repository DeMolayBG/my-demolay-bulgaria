-- Brothers' points (M2k): the feature stays off in the seed (owner answer Q1: off until the privacy notice describes
-- it). Tests switch it on inside their own rolled-back transaction; no points row is seeded.

-- Lint allowlist: the nightly safety net is executable by service_role only.
insert into tests.lint_allow (kind, name, domain, reason) values
  ('service_function', 'public.service_points_nightly', 'points', 'The nightly safety net: re-sync, expiry, auto-close and retention purge.');
