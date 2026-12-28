-- M2e.1 governance: row level security. Every governance table is reached only through the security-definer
-- RPCs of this band, which apply the per-office, per-minutes and ballot rules themselves (the ballot names
-- only with minutes.ballot.read). So the tables carry RLS, enabled and forced, and no grant to any client
-- role: a direct select or write by anon or authenticated is refused before any policy runs.
do $$
declare
  t text;
begin
  foreach t in array array['office_terms', 'chapter_minutes', 'minutes_stations', 'minutes_attendance',
                           'minutes_office_decisions', 'minutes_ballot', 'chapter_setup_answers',
                           'chapter_setup_progress'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
  end loop;
end $$;
