-- M5.1: the daily work on enquiries, run by the `enquiries-daily` job of the scheduled function (M5.3). Deletes what is
-- past purge_after (12 months after it arrived, whatever its status) and sends one reminder for each enquiry still new
-- after 7 days. Idempotent. No audit row (operational, like the other purges); counts only.

create function internal.enquiries_daily() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_now timestamptz := internal.now();
  v_purged int;
  v_reminded int := 0;
  r record;
begin
  delete from public.enquiries e where e.purge_after <= v_now;
  get diagnostics v_purged = row_count;
  -- marking first makes a concurrent run skip the row, so there is never a second reminder
  for r in
    update public.enquiries e set reminded_at = v_now
     where e.status = 'new' and e.reminded_at is null and e.created_at <= v_now - interval '7 days'
    returning e.id, e.chapter_id
  loop
    perform internal.enquiry_notify(r.id, r.chapter_id, 'reminder');
    v_reminded := v_reminded + 1;
  end loop;
  return pg_catalog.jsonb_build_object('purged', v_purged, 'reminded', v_reminded);
end $$;

-- The scheduled function reaches the database through the API, which serves schema public only.
create function public.service_enquiries_daily() returns jsonb
language sql security definer set search_path = '' as $$
  select internal.enquiries_daily()
$$;

revoke all on function internal.enquiries_daily() from public, anon, authenticated;
revoke all on function public.service_enquiries_daily() from public, anon, authenticated;
grant execute on function public.service_enquiries_daily() to service_role;
