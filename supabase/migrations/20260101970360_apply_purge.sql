-- M2h.4: the retention of applications, run daily by the schedule of M2h.11 (supabase/ops/schedules.sql). Deletes the
-- shells whose purge_after has passed (rejected, withdrawn and initiated, APPLICATION_RETENTION_MONTHS after the
-- decision) and the submitted or in-review applications nobody touched for that long; the restricted row goes with
-- them (cascade). Idempotent; no audit row (operational, like the messages purge).
create function internal.applications_purge(p_limit int default 200) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_today date := internal.apply_today();
  v_stale timestamptz := internal.now() - pg_catalog.make_interval(months => app.limit('APPLICATION_RETENTION_MONTHS'));
  v_limit int := least(greatest(coalesce(p_limit, 200), 1), 10000);
  v_count int;
begin
  delete from public.membership_applications a
   where a.id in (select x.id from public.membership_applications x
                   where (x.purge_after is not null and x.purge_after < v_today)
                      or (x.status in ('submitted', 'in_review') and x.updated_at < v_stale)
                   order by x.created_at, x.id
                   limit v_limit);
  get diagnostics v_count = row_count;
  return v_count;
end $$;

revoke all on function internal.applications_purge(int) from public, anon, authenticated;
