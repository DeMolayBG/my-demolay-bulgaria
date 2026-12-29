-- Donations follow-up (band 98, sub-range 9854): the helpers. The receipt series, the booking hook that every donation
-- payment passes (card or recorded transfer): the receipt when the donor wants one, the thank-you notification (in-app,
-- phone and e-mail by the `account` category, as the dues payments) and the receipt e-mail. Members read "ти", parents
-- "вие": the two voices are two notification keys, picked here by the member type.

-- The switch of the campaign list and the fundraising-contact consent (mirrors points_enabled: off unless "true").
create function internal.donation_campaigns_enabled() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(internal.setting_get('donation_campaigns_enabled'), '') = 'true'
$$;

-- The version of the consent text (the app shows the same text; a new wording is a new version here and there).
create function internal.donation_campaign_consent_version() returns text
language sql immutable set search_path = '' as $$
  select '2026-12'::text
$$;

-- Who may give the fundraising-contact consent: an adult (18+ by the recorded birth date) or a parent; never a minor and
-- never someone of unknown age (fail safe, as internal.is_adult).
create function internal.donation_campaign_eligible(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m where m.user_id = p_uid and m.member_type = 'parent')
      or internal.is_adult(p_uid)
$$;

-- The newest consent row of an account (null when it never answered).
create function internal.donation_campaign_consent_json(p_uid uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'offered', internal.donation_campaigns_enabled(),
    'eligible', internal.donation_campaign_eligible(p_uid),
    'currentVersion', internal.donation_campaign_consent_version(),
    'granted', coalesce(c.granted, false),
    'version', c.version,
    'givenAt', case when c.given_at is null then null else internal.iso(c.given_at) end)
    from (select 1) one
    left join lateral (select x.* from public.donation_campaign_consents x where x.user_id = p_uid
                        order by x.seq desc limit 1) c on true
$$;

-- The donor's choices; a donor who never chose is not named and gets no receipts.
create function internal.donation_prefs_json(p_uid uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object('showName', coalesce(p.show_name, false), 'wantsReceipt', coalesce(p.wants_receipt, false))
    from (select 1) one left join public.donation_preferences p on p.user_id = p_uid
$$;

-- The next donation receipt number of the year, gapless (the counter row is locked by the issuing transaction).
create function internal.donation_next_receipt_number(p_year int) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_no int;
begin
  insert into public.donation_receipt_counters (year, last_no) values (p_year, 0) on conflict (year) do nothing;
  update public.donation_receipt_counters set last_no = last_no + 1 where year = p_year returning last_no into v_no;
  return 'DM-D-' || pg_catalog.lpad(p_year::text, 4, '0') || '-' || pg_catalog.lpad(v_no::text, 6, '0');
end $$;

-- Issues the receipt of a payment once (an existing one is returned). Audited.
create function internal.donation_issue_receipt(p_payment uuid, p_actor uuid, p_request_id uuid default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p public.donation_payments%rowtype;
  v_number text;
  v_id uuid;
begin
  select * into p from public.donation_payments x where x.id = p_payment;
  if not found then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('donation_receipt:' || p.id::text));
  select r.number into v_number from public.donation_receipts r where r.payment_id = p.id;
  if found then
    return v_number;
  end if;
  v_number := internal.donation_next_receipt_number(pg_catalog.date_part('year', internal.sofia_date())::int);
  insert into public.donation_receipts (payment_id, number) values (p.id, v_number) returning id into v_id;
  perform internal.audit_append('donation.receipt_issued', 'payment', p.id::text, null, p.user_id,
    'donationsDb.audit.receiptIssued', '{}', pg_catalog.jsonb_build_object('receiptId', v_id, 'paymentId', p.id),
    p_actor, p_actor is null, p_request_id);
  return v_number;
end $$;

-- Every booked donation passes here (card events and recorded transfers): the receipt when the donor wants one, then
-- the thanks. The thanks goes through notify_users (in-app, phone and, when the account category e-mails, e-mail). A
-- receipt the donor asked for is e-mailed even when the account category does not e-mail: it was asked for.
create function internal.donation_booked(p_payment uuid, p_actor uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p public.donation_payments%rowtype;
  v_parent boolean;
  v_wants boolean;
  v_number text;
  v_key text;
  v_params jsonb;
  v_link jsonb;
  v_prefs jsonb;
  v_sent int;
begin
  select * into p from public.donation_payments x where x.id = p_payment;
  select m.member_type = 'parent' into v_parent from public.members m where m.user_id = p.user_id;
  select coalesce(d.wants_receipt, false) into v_wants from public.donation_preferences d where d.user_id = p.user_id;
  v_wants := coalesce(v_wants, false);
  if v_wants then
    v_number := internal.donation_issue_receipt(p.id, p_actor);
  end if;
  v_key := case
    when v_number is null and coalesce(v_parent, false) then 'donationsDb.notifications.thanksParent'
    when v_number is null then 'donationsDb.notifications.thanks'
    when coalesce(v_parent, false) then 'donationsDb.notifications.thanksReceiptParent'
    else 'donationsDb.notifications.thanksReceipt'
  end;
  v_params := pg_catalog.jsonb_build_object(
    'amount', pg_catalog.to_char(p.amount_cents / 100.0, 'FM999999990.00'),
    'receiptNumber', coalesce(v_number, ''),
    'method', p.method);
  v_link := pg_catalog.jsonb_build_object(
    'to', case when v_number is null then '/donate' else '/donate/receipt/' || p.id::text end,
    'entityType', 'payment', 'entityId', p.id::text);
  v_sent := internal.notify_users(array[p.user_id], 'account', v_key, v_params, v_link,
    case when p_actor = p.user_id then null else p_actor end, 'donation:payment:' || p.id::text);
  if v_number is not null then
    select n.categories into v_prefs from public.notification_prefs n where n.user_id = p.user_id;
    -- notify_users e-mailed when the account category e-mails (the default) and the in-app row was new or in-app is off
    if not (coalesce((v_prefs -> 'account' ->> 'email')::boolean, true)
            and (v_sent > 0 or not coalesce((v_prefs -> 'account' ->> 'inApp')::boolean, true))) then
      insert into public.email_outbox (user_id, category, key, params, mode)
      select p.user_id, 'account', v_key, v_params, 'immediate'
       where exists (select 1 from public.members m where m.user_id = p.user_id and m.status = 'active');
    end if;
  end if;
end $$;

-- The one place a card donation is written (body of 20260101985220, now followed by the booking hook).
create or replace function internal.donation_record_payment(p_user uuid, p_kind text, p_amount bigint, p_session uuid, p_subscription uuid,
                                                            p_provider_ref text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  insert into public.donation_payments (user_id, kind, amount_cents, received_on, session_id, subscription_id, provider_ref)
  values (p_user, p_kind, p_amount, internal.sofia_date(), p_session, p_subscription, p_provider_ref) returning id into v_id;
  perform internal.audit_append('donation.payment_received', 'payment', v_id::text, null, p_user, 'donationsDb.audit.paymentReceived', '{}',
    pg_catalog.jsonb_build_object('kind', p_kind, 'amountCents', p_amount), null, true);
  perform internal.donation_booked(v_id, null);
  return v_id;
end $$;

-- A payment as the donor's history reads it.
create function internal.donation_payment_json(p public.donation_payments) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'id', p.id, 'kind', p.kind, 'method', p.method, 'amountCents', p.amount_cents, 'currency', p.currency,
    'receivedOn', p.received_on, 'reference', p.reference,
    'receiptNumber', (select r.number from public.donation_receipts r where r.payment_id = p.id))
$$;

-- The national recorders of transfers (payment.record at national level: the National Treasurer, the sysadmin).
create function internal.donation_records_transfers(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select internal.dues_can_record_national(p_uid)
$$;

-- The rows of the campaign list: consenting, eligible, active accounts only (the newest consent row is a grant and the
-- account is an adult or a parent today). Filters: chapterId, giving (all | monthly | one_off | none), lastAfter,
-- lastBefore (the last donation's date), minTotalCents, maxTotalCents. At most 2000 rows, by name.
create function internal.donation_campaign_rows(p_filter jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_chapter uuid := internal.try_uuid(p_filter ->> 'chapterId');
  v_giving text := coalesce(nullif(p_filter ->> 'giving', ''), 'all');
  v_after date := internal.try_date(p_filter ->> 'lastAfter');
  v_before date := internal.try_date(p_filter ->> 'lastBefore');
  v_min bigint;
  v_max bigint;
begin
  if p_filter is null or pg_catalog.jsonb_typeof(p_filter) <> 'object' or v_giving not in ('all', 'monthly', 'one_off', 'none')
     or (p_filter ? 'minTotalCents' and pg_catalog.jsonb_typeof(p_filter -> 'minTotalCents') not in ('number', 'null'))
     or (p_filter ? 'maxTotalCents' and pg_catalog.jsonb_typeof(p_filter -> 'maxTotalCents') not in ('number', 'null')) then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('filter', 'invalid'));
  end if;
  v_min := (p_filter ->> 'minTotalCents')::bigint;
  v_max := (p_filter ->> 'maxTotalCents')::bigint;
  return coalesce((
    select pg_catalog.jsonb_agg(r.item order by r.sort_name, r.user_id) from (
      select m.user_id, m.display_name_en as sort_name,
             pg_catalog.jsonb_build_object(
               'userId', m.user_id,
               'name', internal.loc(m.display_name_en, m.display_name_bg),
               'email', mp.email,
               'chapterId', m.chapter_id,
               'chapterName', internal.loc(ch.name_en, ch.name_bg),
               'memberType', m.member_type,
               'firstOn', s.first_on,
               'lastOn', s.last_on,
               'totalCents', coalesce(s.total, 0),
               'count', coalesce(s.n, 0),
               'monthlyActive', exists (select 1 from public.donation_subscriptions ds where ds.user_id = m.user_id and ds.state = 'active'),
               'consentAt', internal.iso(c.given_at),
               'consentVersion', c.version) as item
        from public.members m
        join lateral (select x.* from public.donation_campaign_consents x where x.user_id = m.user_id
                       order by x.seq desc limit 1) c on c.granted
        join public.chapters ch on ch.id = m.chapter_id
        left join public.member_private mp on mp.user_id = m.user_id
        left join lateral (select pg_catalog.min(p.received_on) as first_on, pg_catalog.max(p.received_on) as last_on,
                                  pg_catalog.sum(p.amount_cents)::bigint as total, pg_catalog.count(*)::int as n
                             from public.donation_payments p where p.user_id = m.user_id) s on true
       where m.status = 'active'
         and internal.donation_campaign_eligible(m.user_id)
         and (v_chapter is null or m.chapter_id = v_chapter)
         and (v_after is null or s.last_on >= v_after)
         and (v_before is null or s.last_on <= v_before)
         and (v_min is null or coalesce(s.total, 0) >= v_min)
         and (v_max is null or coalesce(s.total, 0) <= v_max)
         and (v_giving = 'all'
              or (v_giving = 'monthly' and exists (select 1 from public.donation_subscriptions ds where ds.user_id = m.user_id and ds.state = 'active'))
              or (v_giving = 'one_off' and coalesce(s.n, 0) > 0
                  and not exists (select 1 from public.donation_subscriptions ds where ds.user_id = m.user_id and ds.state = 'active'))
              or (v_giving = 'none' and coalesce(s.n, 0) = 0))
       order by m.display_name_en, m.user_id
       limit 2000) r), '[]'::jsonb);
end $$;

revoke all on function internal.donation_campaigns_enabled(), internal.donation_campaign_consent_version(),
  internal.donation_campaign_eligible(uuid), internal.donation_campaign_consent_json(uuid), internal.donation_prefs_json(uuid),
  internal.donation_next_receipt_number(int), internal.donation_issue_receipt(uuid, uuid, uuid), internal.donation_booked(uuid, uuid),
  internal.donation_payment_json(public.donation_payments), internal.donation_records_transfers(uuid),
  internal.donation_campaign_rows(jsonb) from public, anon, authenticated;
revoke all on function internal.donation_record_payment(uuid, text, bigint, uuid, uuid, text) from public, anon, authenticated;
