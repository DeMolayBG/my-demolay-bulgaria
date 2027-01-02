-- Security review 2027-01-02 (band 98, sub-range 9858): a monthly card donation that nothing records is stopped.
-- public.service_donation_provider_event (only body: 20260101985220) is copied; the changes are marked "-- 985800".
--  * donation_checkout_prepare refuses a monthly session while one is active, but two monthly sessions prepared
--    before either was paid could both be paid. The second start then broke the one-active index and the event
--    failed on every retry, while the provider went on charging that subscription each month. Now a monthly start
--    while another monthly donation is active is rejected with reason `monthly_active`; an advisory lock per account
--    serialises two starts of one account.
--  * An invoice whose subscription is unknown but whose session hint names one of our monthly sessions that cannot
--    start (not pending, no subscription, a different amount or currency, a monthly donation already active) is now
--    rejected with the reason (audited as donation.provider_event_rejected), no longer ignored as unknown.
--  * The answer gains `cancelSubscription`: true when a rejected event carries a provider subscription of one of our
--    monthly sessions and no monthly donation records that subscription. The payment-webhook function then asks the
--    provider to stop it, so no later month is charged. A month already charged stays with the National Treasurer
--    (the rejection is audited with the amount).
-- Grants stay (create or replace).

create or replace function public.service_donation_provider_event(
  p_event_id text, p_type text, p_provider_session_id text, p_provider_subscription_id text, p_session_hint uuid,
  p_amount_cents bigint, p_currency text, p_provider_ref text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.donation_sessions%rowtype;
  sub public.donation_subscriptions%rowtype;
  v_has_session boolean := false;
  v_has_sub boolean := false;
  v_state text;
  v_reason text;
  v_pay uuid;
  v_sub uuid;
  v_event uuid;
  v_cancel boolean := false;  -- 985800
begin
  if p_event_id is null or pg_catalog.btrim(p_event_id) = '' or p_type is null or pg_catalog.btrim(p_type) = '' then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('event', 'invalid'));
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('donation_event:' || p_event_id));
  if exists (select 1 from public.donation_provider_events e where e.provider_event_id = p_event_id) then
    return pg_catalog.jsonb_build_object('state', 'ignored', 'reason', 'replay', 'paymentId', null);
  end if;

  if p_type like 'checkout.session.%' then
    select * into v from public.donation_sessions x where x.provider_session_id = p_provider_session_id for update;
    if not found then
      -- not a donation: the dues take it
      return pg_catalog.jsonb_build_object('state', 'not_donation', 'reason', null, 'paymentId', null);
    end if;
    v_has_session := true;
    if p_type in ('checkout.session.completed', 'checkout.session.async_payment_succeeded') then
      if v.kind = 'monthly' and exists (select 1 from public.donation_subscriptions s where s.session_id = v.id) then
        v_state := 'ignored';
        v_reason := 'already_started';
      elsif v.state <> 'pending' then
        v_state := 'rejected';
        v_reason := 'session_not_pending';
      elsif p_amount_cents is distinct from v.amount_cents then
        v_state := 'rejected';
        v_reason := 'amount_mismatch';
      elsif pg_catalog.upper(coalesce(p_currency, '')) <> 'EUR' then
        v_state := 'rejected';
        v_reason := 'currency_mismatch';
      elsif v.kind = 'monthly' then
        -- 985800: one monthly donation start per account at a time
        perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('donation_monthly:' || v.user_id::text));
        if p_provider_subscription_id is null or pg_catalog.btrim(p_provider_subscription_id) = '' then
          v_state := 'rejected';
          v_reason := 'no_subscription';
        elsif exists (select 1 from public.donation_subscriptions s where s.user_id = v.user_id and s.state = 'active') then
          -- 985800: a second session paid while a monthly donation is active
          v_state := 'rejected';
          v_reason := 'monthly_active';
        else
          v_sub := internal.donation_start_subscription(v, p_provider_subscription_id);
          v_state := 'applied';
        end if;
      else
        v_pay := internal.donation_record_payment(v.user_id, 'one_off', v.amount_cents, v.id, null,
                                                  coalesce(p_provider_ref, 'event:' || p_event_id));
        update public.donation_sessions set state = 'paid' where id = v.id;
        v_state := 'applied';
      end if;
    elsif p_type = 'checkout.session.expired' then
      if v.state = 'pending' then
        update public.donation_sessions set state = 'expired' where id = v.id;
        v_state := 'applied';
      else
        v_state := 'ignored';
        v_reason := 'session_not_pending';
      end if;
    else
      v_state := 'ignored';
      v_reason := 'unhandled_type';
    end if;

  elsif p_type in ('invoice.paid', 'invoice.payment_succeeded') then
    select * into sub from public.donation_subscriptions s where s.provider_subscription_id = p_provider_subscription_id for update;
    v_has_sub := found;
    if not v_has_sub and p_session_hint is not null then
      select * into v from public.donation_sessions x where x.id = p_session_hint and x.kind = 'monthly' for update;
      v_has_session := found;
      -- 985800: a session that cannot start its monthly donation is a rejection (its provider subscription is
      -- stopped by the webhook), no longer an unknown subscription
      if v_has_session then
        perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('donation_monthly:' || v.user_id::text));
        -- the checkout event may have started it while this event waited for the session
        select * into sub from public.donation_subscriptions s where s.provider_subscription_id = p_provider_subscription_id;
        v_has_sub := found;
        if v_has_sub then
          null;
        elsif v.state <> 'pending' then
          v_reason := 'session_not_pending';
        elsif p_provider_subscription_id is null or pg_catalog.btrim(p_provider_subscription_id) = '' then
          v_reason := 'no_subscription';
        elsif v.amount_cents is distinct from p_amount_cents then
          v_reason := 'amount_mismatch';
        elsif pg_catalog.upper(coalesce(p_currency, '')) <> 'EUR' then
          v_reason := 'currency_mismatch';
        elsif exists (select 1 from public.donation_subscriptions s where s.user_id = v.user_id and s.state = 'active') then
          v_reason := 'monthly_active';
        else
          v_sub := internal.donation_start_subscription(v, p_provider_subscription_id);
          select * into sub from public.donation_subscriptions s where s.id = v_sub;
          v_has_sub := true;
        end if;
      end if;
    end if;
    if not v_has_sub and v_reason is not null then
      v_state := 'rejected';
    elsif not v_has_sub then
      v_state := 'ignored';
      v_reason := 'unknown_subscription';
    elsif p_provider_ref is null or pg_catalog.btrim(p_provider_ref) = '' then
      v_state := 'rejected';
      v_reason := 'no_invoice';
    elsif exists (select 1 from public.donation_payments p where p.provider_ref = p_provider_ref) then
      v_state := 'ignored';
      v_reason := 'already_paid';
    elsif p_amount_cents is distinct from sub.amount_cents then
      v_state := 'rejected';
      v_reason := 'amount_mismatch';
    elsif pg_catalog.upper(coalesce(p_currency, '')) <> 'EUR' then
      v_state := 'rejected';
      v_reason := 'currency_mismatch';
    else
      v_pay := internal.donation_record_payment(sub.user_id, 'monthly', sub.amount_cents, sub.session_id, sub.id, p_provider_ref);
      v_state := 'applied';
    end if;
    v_sub := case when v_has_sub then sub.id end;

  elsif p_type = 'customer.subscription.deleted' then
    select * into sub from public.donation_subscriptions s where s.provider_subscription_id = p_provider_subscription_id for update;
    v_has_sub := found;
    if not v_has_sub then
      v_state := 'ignored';
      v_reason := 'unknown_subscription';
    elsif sub.state = 'active' then
      update public.donation_subscriptions set state = 'cancelled', cancelled_at = internal.now(), cancelled_by = 'provider' where id = sub.id;
      perform internal.audit_append('donation.subscription_cancelled', 'payment', sub.id::text, null, sub.user_id,
        'donationsDb.audit.subscriptionCancelled', '{}', pg_catalog.jsonb_build_object('by', 'provider'), null, true);
      v_state := 'applied';
    else
      v_state := 'ignored';
      v_reason := 'already_cancelled';
    end if;
    v_sub := case when v_has_sub then sub.id end;

  else
    v_state := 'ignored';
    v_reason := 'unhandled_type';
  end if;

  insert into public.donation_provider_events (provider_event_id, type, state, reason, session_id, subscription_id, amount_cents)
  values (p_event_id, p_type, v_state, v_reason, case when v_has_session then v.id end, v_sub, p_amount_cents) returning id into v_event;
  if v_state = 'rejected' then
    -- 985800: a provider subscription of one of our monthly sessions that no monthly donation records is stopped by
    -- the webhook, so it never charges a month that nothing books
    v_cancel := v_has_session and v.kind = 'monthly' and p_provider_subscription_id is not null
                and pg_catalog.btrim(p_provider_subscription_id) <> ''
                and not exists (select 1 from public.donation_subscriptions s where s.provider_subscription_id = p_provider_subscription_id);
    if v_has_session and v.state = 'pending' and p_type like 'checkout.session.%' then
      update public.donation_sessions set state = 'rejected' where id = v.id;
    end if;
    perform internal.audit_append('donation.provider_event_rejected', 'payment', v_event::text, null, null,
      'donationsDb.audit.providerEventRejected', '{}',
      pg_catalog.jsonb_build_object('eventId', v_event, 'type', p_type, 'reason', v_reason, 'amountCents', p_amount_cents), null, true);
  end if;
  return pg_catalog.jsonb_build_object('state', v_state, 'reason', v_reason, 'paymentId', v_pay, 'cancelSubscription', v_cancel);
end $$;

