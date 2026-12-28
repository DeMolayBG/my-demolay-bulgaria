/**
 * Role tips after the first sign-in (M2g.10). The keys are the card sets; they match
 * `internal.tour_keys()` in the database (migration 20260101960310). `active_dues` is reserved for
 * the dues cards of M2f and has no cards yet. `install` and `welcome` are the install guide and the
 * welcome page shown after the tour (owner follow-ups 2026-12-28, migration 20260101980500).
 */
export const TOUR_KEYS = [
  'member',
  'active_dues',
  'parent',
  'ch_mc',
  'ch_sec',
  'ch_treas',
  'ch_chairman',
  'national',
  'nat_treas',
  'sysadmin',
  'install',
  'welcome',
] as const;
export type TourKey = (typeof TOUR_KEYS)[number];
