-- M2k.1 points: row level security. Every points table is read and written only through the security-definer
-- functions of this sub-range, so RLS is enabled and forced with no policy, and no role holds a table privilege.
-- The service role reads nothing directly either: the scheduled work goes through service_points_* functions.

alter table app.points_categories enable row level security;
alter table app.points_categories force row level security;
alter table app.points_catalogue_versions enable row level security;
alter table app.points_catalogue_versions force row level security;
alter table public.points_entries enable row level security;
alter table public.points_entries force row level security;
alter table public.points_pending_sources enable row level security;
alter table public.points_pending_sources force row level security;
alter table public.points_proposals enable row level security;
alter table public.points_proposals force row level security;
alter table public.points_proposal_votes enable row level security;
alter table public.points_proposal_votes force row level security;
alter table public.points_month_closes enable row level security;
alter table public.points_month_closes force row level security;
alter table public.points_week_plans enable row level security;
alter table public.points_week_plans force row level security;
alter table public.points_inactive_contacts enable row level security;
alter table public.points_inactive_contacts force row level security;

revoke all on app.points_categories, app.points_catalogue_versions from public, anon, authenticated, service_role;
revoke all on public.points_entries, public.points_pending_sources, public.points_proposals, public.points_proposal_votes,
  public.points_month_closes, public.points_week_plans, public.points_inactive_contacts
  from public, anon, authenticated, service_role;

revoke all on function internal.points_entries_immutable(), internal.points_entries_reversal_check() from public, anon, authenticated;
