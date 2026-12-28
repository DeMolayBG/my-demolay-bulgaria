-- M2h.2: the 48-month purge of comments (MESSAGE_RETENTION_MONTHS, the same window as messages), run daily by
-- the schedule of M2h.11. Deletes in batches through the guard's purge flag, which is set only here,
-- transaction-local. Idempotent. No audit row (operational, like the messages purge).
create function internal.comments_purge(p_limit int default 5000) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_cutoff timestamptz := internal.now() - pg_catalog.make_interval(months => app.limit('MESSAGE_RETENTION_MONTHS'));
  v_limit int := least(greatest(coalesce(p_limit, 5000), 1), 50000);
  v_count int;
begin
  perform pg_catalog.set_config('app.comments_purging', 'on', true);
  delete from public.comments c
   where c.id in (select x.id from public.comments x where x.created_at < v_cutoff order by x.created_at, x.id limit v_limit);
  get diagnostics v_count = row_count;
  perform pg_catalog.set_config('app.comments_purging', 'off', true);
  return v_count;
end $$;

revoke all on function internal.comments_purge(int) from public, anon, authenticated;
