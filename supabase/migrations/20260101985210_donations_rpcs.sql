-- Donations (band 98): the functions a signed-in account calls. Any active account may donate (members, seniors, advisors,
-- parents and role holders alike), so the check is the active account, not a grant. Each account reads only its own
-- donations. The totals report needs payment.read.all at national level (the National Treasurer and the other national
-- readers of the dues oversight) and carries aggregates only: no donor is named, and no member reads another's giving.

-- The signed-in, active caller.
create function internal.donation_caller() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() or not exists (select 1 from public.members m where m.user_id = v_uid) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  return v_uid;
end $$;

-- The limits, in one place (the app shows them and checks them first; this is the authority).
create function internal.donation_limits() returns jsonb
language sql immutable set search_path = '' as $$
  select pg_catalog.jsonb_build_object('oneOffMinCents', 500, 'oneOffMaxCents', 500000, 'monthlyMinCents', 500, 'monthlyMaxCents', 5000)
$$;

-- The caller's own page: the card state, the limits, the active monthly donation and the history (newest first, at most 100).
create function public.donation_my() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.donation_caller();
  v_monthly jsonb;
  v_history jsonb;
  v_total bigint;
  v_count int;
begin
  select pg_catalog.jsonb_build_object('id', s.id, 'amountCents', s.amount_cents, 'currency', 'EUR', 'startedAt', s.started_at)
    into v_monthly
    from public.donation_subscriptions s where s.user_id = v_uid and s.state = 'active';
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'id', h.id, 'kind', h.kind, 'amountCents', h.amount_cents, 'currency', h.currency, 'receivedOn', h.received_on)
           order by h.received_on desc, h.created_at desc), '[]'::jsonb)
    into v_history
    from (select p.* from public.donation_payments p where p.user_id = v_uid
           order by p.received_on desc, p.created_at desc limit 100) h;
  select coalesce(pg_catalog.sum(p.amount_cents), 0), pg_catalog.count(*)::int into v_total, v_count
    from public.donation_payments p where p.user_id = v_uid;
  return pg_catalog.jsonb_build_object(
    'paymentProvider', internal.dues_provider_state(),
    'limits', internal.donation_limits(),
    'monthly', v_monthly,
    'history', v_history,
    'totalCents', v_total,
    'count', v_count);
end $$;

-- A card donation is prepared here, so the amount the provider charges always comes from SQL. One-off: 5 to 5000 EUR;
-- monthly: 5 to 50 EUR and only when no monthly donation is active. Whole euros. Audited.
create function public.donation_checkout_prepare(p_kind text, p_amount_cents bigint, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.donation_caller();
  v_limits jsonb := internal.donation_limits();
  v_min bigint;
  v_max bigint;
  v_id uuid;
begin
  if p_kind is null or p_kind not in ('one_off', 'monthly') then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('kind', 'invalid'));
  end if;
  v_min := (v_limits ->> case when p_kind = 'monthly' then 'monthlyMinCents' else 'oneOffMinCents' end)::bigint;
  v_max := (v_limits ->> case when p_kind = 'monthly' then 'monthlyMaxCents' else 'oneOffMaxCents' end)::bigint;
  if p_amount_cents is null or p_amount_cents < v_min or p_amount_cents > v_max or p_amount_cents % 100 <> 0 then
    perform internal.raise_validation('donationsDb.errors.amount', pg_catalog.jsonb_build_object('amountCents', 'range'));
  end if;
  if p_kind = 'monthly' and exists (select 1 from public.donation_subscriptions s where s.user_id = v_uid and s.state = 'active') then
    perform internal.raise_conflict('donationsDb.errors.monthlyActive');
  end if;
  insert into public.donation_sessions (user_id, kind, amount_cents, expires_at)
  values (v_uid, p_kind, p_amount_cents, internal.now() + interval '24 hours') returning id into v_id;
  perform internal.audit_append('donation.checkout_started', 'payment', v_id::text, null, v_uid, 'donationsDb.audit.checkoutStarted', '{}',
    pg_catalog.jsonb_build_object('sessionId', v_id, 'kind', p_kind, 'amountCents', p_amount_cents), v_uid, false, p_request_id);
  return pg_catalog.jsonb_build_object('sessionId', v_id, 'kind', p_kind, 'amountCents', p_amount_cents, 'currency', 'EUR');
end $$;

-- The prepared session, read back by the payment-checkout function with the caller's own token (as dues_checkout_session):
-- only the account that prepared it, only while it is pending and not expired. Reads only.
create function public.donation_checkout_session(p_session uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.donation_caller();
  v public.donation_sessions%rowtype;
begin
  select * into v from public.donation_sessions x where x.id = p_session and x.user_id = v_uid;
  if not found then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if v.state <> 'pending' or v.expires_at <= internal.now() then
    perform internal.raise_conflict('dues.errors.sessionState');
  end if;
  return pg_catalog.jsonb_build_object(
    'sessionId', v.id,
    'kind', v.kind,
    'amountCents', v.amount_cents,
    'currency', v.currency,
    'expiresAt', v.expires_at,
    'providerSessionId', v.provider_session_id);
end $$;

-- The caller's own active monthly donation, read by the donation-cancel function with the caller's token before it asks the
-- provider to stop it. Anyone else's (or a cancelled one) is not found.
create function public.donation_cancel_target(p_subscription uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.donation_caller();
  v public.donation_subscriptions%rowtype;
begin
  select * into v from public.donation_subscriptions s where s.id = p_subscription and s.user_id = v_uid and s.state = 'active';
  if not found then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  return pg_catalog.jsonb_build_object('subscriptionId', v.id, 'providerSubscriptionId', v.provider_subscription_id);
end $$;

-- The totals for the treasurer: per month, one-off and monthly separately (sum and count), the totals of the range and the
-- monthly donations active now. payment.read.all at national level; aggregates only. Default range: the last 12 months
-- (this one included); at most 36 months. Reads only, like the dues oversight reads.
create function public.donation_report(p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.donation_caller();
  v_to date := pg_catalog.date_trunc('month', coalesce(p_to, internal.sofia_date()))::date;
  v_from date;
  v_months jsonb;
  v_totals jsonb;
  v_active jsonb;
begin
  if not internal.dues_reads_all(v_uid) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  v_from := pg_catalog.date_trunc('month', coalesce(p_from, (v_to - interval '11 months')::date))::date;
  if v_to < v_from or v_from < (v_to - interval '35 months')::date then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('from', 'range'));
  end if;
  with m as (
    select g::date as month from pg_catalog.generate_series(v_from, v_to, interval '1 month') g
  ), p as (
    select pg_catalog.date_trunc('month', x.received_on)::date as month, x.kind, x.amount_cents, x.user_id
      from public.donation_payments x
     where x.received_on >= v_from and x.received_on < (v_to + interval '1 month')::date
  )
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'month', m.month,
           'oneOffCents', coalesce((select pg_catalog.sum(p.amount_cents) from p where p.month = m.month and p.kind = 'one_off'), 0),
           'oneOffCount', (select pg_catalog.count(*) from p where p.month = m.month and p.kind = 'one_off'),
           'monthlyCents', coalesce((select pg_catalog.sum(p.amount_cents) from p where p.month = m.month and p.kind = 'monthly'), 0),
           'monthlyCount', (select pg_catalog.count(*) from p where p.month = m.month and p.kind = 'monthly'))
           order by m.month desc),
         (select pg_catalog.jsonb_build_object(
            'oneOffCents', coalesce(pg_catalog.sum(p.amount_cents) filter (where p.kind = 'one_off'), 0),
            'oneOffCount', pg_catalog.count(*) filter (where p.kind = 'one_off'),
            'monthlyCents', coalesce(pg_catalog.sum(p.amount_cents) filter (where p.kind = 'monthly'), 0),
            'monthlyCount', pg_catalog.count(*) filter (where p.kind = 'monthly'),
            'donors', pg_catalog.count(distinct p.user_id)) from p)
    into v_months, v_totals
    from m;
  select pg_catalog.jsonb_build_object('count', pg_catalog.count(*), 'monthlyCents', coalesce(pg_catalog.sum(s.amount_cents), 0))
    into v_active from public.donation_subscriptions s where s.state = 'active';
  return pg_catalog.jsonb_build_object('from', v_from, 'to', v_to, 'months', coalesce(v_months, '[]'::jsonb),
                                       'totals', v_totals, 'activeMonthly', v_active);
end $$;

revoke all on function internal.donation_caller(), internal.donation_limits() from public, anon, authenticated;
revoke all on function public.donation_my(), public.donation_checkout_prepare(text, bigint, uuid), public.donation_checkout_session(uuid),
  public.donation_cancel_target(uuid), public.donation_report(date, date) from public, anon;
grant execute on function public.donation_my(), public.donation_checkout_prepare(text, bigint, uuid), public.donation_checkout_session(uuid),
  public.donation_cancel_target(uuid), public.donation_report(date, date) to authenticated;
