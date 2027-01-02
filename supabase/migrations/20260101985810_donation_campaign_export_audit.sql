-- Security review 2027-01-02 (band 98, sub-range 9858): the audit row of a campaign export records only the known
-- filter keys. public.donation_campaign_export (only body: 20260101985420) stored the caller's filter object minus
-- `email` and `name`, so any other key and any text the caller put in it went into the audit log as it was. The
-- audited filter is now rebuilt from the six keys internal.donation_campaign_rows reads (chapterId, giving,
-- lastAfter, lastBefore, minTotalCents, maxTotalCents), each as the value the list used, nulls left out.
-- Changed lines are marked "-- 985810". Grants stay (create or replace).

-- The filter as internal.donation_campaign_rows reads it: the six keys only, each typed, nulls left out.
create function internal.donation_campaign_filter_audit(p_filter jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
    'chapterId', internal.try_uuid(p_filter ->> 'chapterId'),
    'giving', case when p_filter ->> 'giving' in ('all', 'monthly', 'one_off', 'none') then p_filter ->> 'giving' end,
    'lastAfter', internal.try_date(p_filter ->> 'lastAfter'),
    'lastBefore', internal.try_date(p_filter ->> 'lastBefore'),
    'minTotalCents', case when pg_catalog.jsonb_typeof(p_filter -> 'minTotalCents') = 'number' then p_filter -> 'minTotalCents' end,
    'maxTotalCents', case when pg_catalog.jsonb_typeof(p_filter -> 'maxTotalCents') = 'number' then p_filter -> 'maxTotalCents' end))
$$;
revoke all on function internal.donation_campaign_filter_audit(jsonb) from public, anon, authenticated;

create or replace function public.donation_campaign_export(p_filter jsonb default '{}', p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.donation_caller();
  v_rows jsonb;
begin
  if not internal.dues_reads_all(v_uid) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if not internal.donation_campaigns_enabled() then
    perform internal.raise_conflict('donationsDb.errors.campaignsOff');
  end if;
  v_rows := internal.donation_campaign_rows(coalesce(p_filter, '{}'::jsonb));
  perform internal.audit_append('donation.campaign_exported', 'payment', 'export:campaign', null, null,
    'donationsDb.audit.campaignExported', '{}',
    pg_catalog.jsonb_build_object('rows', pg_catalog.jsonb_array_length(v_rows),
      'filter', internal.donation_campaign_filter_audit(coalesce(p_filter, '{}'::jsonb))), v_uid, false, p_request_id);  -- 985810
  return pg_catalog.jsonb_build_object('rows', v_rows);
end $$;
