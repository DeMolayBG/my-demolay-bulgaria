-- M2h.4: row-level security of the application tables. RLS is enabled and forced; anon, authenticated and the service
-- role hold no privilege and there is no policy, so every read and write goes through the definer functions.

alter table public.membership_applications enable row level security;
alter table public.membership_applications force row level security;
alter table public.application_restricted enable row level security;
alter table public.application_restricted force row level security;
revoke all on public.membership_applications from public, anon, authenticated, service_role;
revoke all on public.application_restricted from public, anon, authenticated, service_role;
