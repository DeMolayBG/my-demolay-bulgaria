-- The daily `dm-purge` job (functions/scheduled/jobs/purge.ts) reaches the M2h purges through this one service
-- function: chat messages and comments past their retention (20260101970070, 970140) and applications past
-- their purge date (20260101970360). Counts only; nothing else is returned.
create function public.service_purge_communication() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  return pg_catalog.jsonb_build_object(
    'messages', internal.messages_purge(),
    'comments', internal.comments_purge(),
    'applications', internal.applications_purge());
end $$;

revoke all on function public.service_purge_communication() from public, anon, authenticated;
grant execute on function public.service_purge_communication() to service_role;
