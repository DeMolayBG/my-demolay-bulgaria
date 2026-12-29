-- Donations (band 98): the service functions the payment functions call with the service key. None trusts an amount from
-- the provider: an event pays only when its amount and currency equal what SQL fixed when the session was prepared.

create function public.service_donation_session_attach(p_session uuid, p_provider_session_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.donation_sessions%rowtype;
begin
  if p_provider_session_id is null or pg_catalog.btrim(p_provider_session_id) = '' or pg_catalog.char_length(p_provider_session_id) > 255 then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('providerSessionId', 'invalid'));
  end if;
  select * into v from public.donation_sessions x where x.id = p_session for update;
  if not found then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if v.state <> 'pending' or (v.provider_session_id is not null and v.provider_session_id <> p_provider_session_id) then
    perform internal.raise_conflict('dues.errors.sessionState');
  end if;
  update public.donation_sessions set provider_session_id = p_provider_session_id where id = v.id;
  return pg_catalog.jsonb_build_object('sessionId', v.id, 'state', v.state);
end $$;

-- Starts the monthly donation of a paid monthly session (idempotent on the session). Writes its audit row.
create function internal.donation_start_subscription(p_session public.donation_sessions, p_provider_subscription_id text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  select s.id into v_id from public.donation_subscriptions s where s.session_id = p_session.id;
  if found then
    return v_id;
  end if;
  insert into public.donation_subscriptions (user_id, session_id, amount_cents, provider_subscription_id)
  values (p_session.user_id, p_session.id, p_session.amount_cents, p_provider_subscription_id) returning id into v_id;
  update public.donation_sessions set state = 'paid' where id = p_session.id and state = 'pending';
  perform internal.audit_append('donation.subscription_started', 'payment', v_id::text, null, p_session.user_id,
    'donationsDb.audit.subscriptionStarted', '{}',
    pg_catalog.jsonb_build_object('sessionId', p_session.id, 'amountCents', p_session.amount_cents), null, true);
  return v_id;
end $$;

-- Records money received. Writes its audit row.
create function internal.donation_record_payment(p_user uuid, p_kind text, p_amount bigint, p_session uuid, p_subscription uuid,
                                                 p_provider_ref text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  insert into public.donation_payments (user_id, kind, amount_cents, received_on, session_id, subscription_id, provider_ref)
  values (p_user, p_kind, p_amount, internal.sofia_date(), p_session, p_subscription, p_provider_ref) returning id into v_id;
  perform internal.audit_append('donation.payment_received', 'payment', v_id::text, null, p_user, 'donationsDb.audit.paymentReceived', '{}',
    pg_catalog.jsonb_build_object('kind', p_kind, 'amountCents', p_amount), null, true);
  return v_id;
end $$;

-- A provider event for a donation. The payment-webhook function calls this first for a checkout event and falls back to
-- the dues when the answer is `not_donation` (the session is not a donation session; nothing is written then). Invoice and
-- subscription events are donation-only. A replay (the same event id) is ignored. The kinds:
--  * checkout.session.completed / async_payment_succeeded: a one-off gift is paid; a monthly session starts its monthly
--    donation (its months are paid by invoice.paid, the first one too, so the first month is never counted twice);
--  * checkout.session.expired: the session expires;
--  * invoice.paid: one month of a monthly donation, found by the provider's subscription id, or by the session the
--    subscription was started from (p_session_hint) when the invoice comes before the checkout event;
--  * customer.subscription.deleted: the monthly donation has ended at the provider.
create function public.service_donation_provider_event(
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
        if p_provider_subscription_id is null or pg_catalog.btrim(p_provider_subscription_id) = '' then
          v_state := 'rejected';
          v_reason := 'no_subscription';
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
      if v_has_session and v.state = 'pending' and p_provider_subscription_id is not null
         and v.amount_cents = p_amount_cents and pg_catalog.upper(coalesce(p_currency, '')) = 'EUR' then
        v_sub := internal.donation_start_subscription(v, p_provider_subscription_id);
        select * into sub from public.donation_subscriptions s where s.id = v_sub;
        v_has_sub := true;
      end if;
    end if;
    if not v_has_sub then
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
    if v_has_session and v.state = 'pending' and p_type like 'checkout.session.%' then
      update public.donation_sessions set state = 'rejected' where id = v.id;
    end if;
    perform internal.audit_append('donation.provider_event_rejected', 'payment', v_event::text, null, null,
      'donationsDb.audit.providerEventRejected', '{}',
      pg_catalog.jsonb_build_object('eventId', v_event, 'type', p_type, 'reason', v_reason, 'amountCents', p_amount_cents), null, true);
  end if;
  return pg_catalog.jsonb_build_object('state', v_state, 'reason', v_reason, 'paymentId', v_pay);
end $$;

-- The donor stopped the monthly donation and the provider confirmed it (the donation-cancel function calls this after the
-- provider's answer). Idempotent: an already cancelled one is returned as it is.
create function public.service_donation_subscription_cancel(p_subscription uuid, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  sub public.donation_subscriptions%rowtype;
begin
  select * into sub from public.donation_subscriptions s where s.id = p_subscription for update;
  if not found or sub.user_id is distinct from p_actor then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if sub.state = 'active' then
    update public.donation_subscriptions set state = 'cancelled', cancelled_at = internal.now(), cancelled_by = 'donor' where id = sub.id;
    perform internal.audit_append('donation.subscription_cancelled', 'payment', sub.id::text, null, sub.user_id,
      'donationsDb.audit.subscriptionCancelled', '{}', pg_catalog.jsonb_build_object('by', 'donor'), p_actor, false);
  end if;
  return pg_catalog.jsonb_build_object('subscriptionId', sub.id, 'state', 'cancelled');
end $$;

revoke all on function internal.donation_start_subscription(public.donation_sessions, text),
  internal.donation_record_payment(uuid, text, bigint, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.service_donation_session_attach(uuid, text),
  public.service_donation_provider_event(text, text, text, text, uuid, bigint, text, text),
  public.service_donation_subscription_cancel(uuid, uuid) from public, anon, authenticated;
grant execute on function public.service_donation_session_attach(uuid, text),
  public.service_donation_provider_event(text, text, text, text, uuid, bigint, text, text),
  public.service_donation_subscription_cancel(uuid, uuid) to service_role;
