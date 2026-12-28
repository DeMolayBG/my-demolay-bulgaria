-- M2h.1: the 48-month purge (MESSAGE_RETENTION_MONTHS), run daily by the schedule of M2h.11. Deletes in
-- batches through the guard's purge flag, which is set only here, transaction-local. Messages of a
-- conversation with an open report are kept until the report closes; the next run takes them. Also removes
-- direct conversations left without messages and older than the cutoff, closed reports 48 months after
-- closing, and mutes that ended. No audit row (operational, like the accounts purge).
create function internal.messages_purge(p_limit int default 5000) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_cutoff timestamptz := internal.now() - pg_catalog.make_interval(months => app.limit('MESSAGE_RETENTION_MONTHS'));
  v_limit int := least(greatest(coalesce(p_limit, 5000), 1), 50000);
  v_count int;
begin
  perform pg_catalog.set_config('app.purging', 'on', true);
  delete from public.messages m
   where m.id in (
     select x.id from public.messages x
      where x.created_at < v_cutoff
        and not exists (select 1 from public.message_reports r where r.conversation_id = x.conversation_id and r.status = 'open')
      order by x.id
      limit v_limit);
  get diagnostics v_count = row_count;
  perform pg_catalog.set_config('app.purging', 'off', true);
  delete from public.conversations c
   where c.kind = 'direct' and c.created_at < v_cutoff
     and not exists (select 1 from public.messages m where m.conversation_id = c.id)
     and not exists (select 1 from public.message_reports r where r.conversation_id = c.id and r.status = 'open');
  delete from public.message_reports r where r.status = 'closed' and r.closed_at < v_cutoff;
  delete from public.group_mutes g where g.lifted_at is not null or g.muted_until < internal.now() - interval '30 days';
  return v_count;
end $$;

revoke all on function internal.messages_purge(int) from public, anon, authenticated;
