-- Donations follow-up (band 98, sub-range 9854): the functions a signed-in account calls.
--  * the donor: the own page (choices, consent, receipts, how each gift came), the choices, the receipts, the consent;
--  * national payment.record (the National Treasurer): records a bank transfer against a donor's account;
--  * national payment.read.all: the totals now also list, by name, the donors who chose to be named; the campaign list of
--    the accounts that agreed to fundraising contact, and its audited export, while the switch is on;
--  * system.manage: the switch of the campaign list and the consent.
-- Every write is audited with ids, cents and codes only (never a name, an e-mail or a reference text).

-- ---- the own page: 20260101985210 with the choices, the consent and the method and receipt of each gift --------------
create or replace function public.donation_my() returns jsonb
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
  select coalesce(pg_catalog.jsonb_agg(internal.donation_payment_json(h) order by h.received_on desc, h.created_at desc), '[]'::jsonb)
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
    'count', v_count,
    'preferences', internal.donation_prefs_json(v_uid),
    'campaignConsent', internal.donation_campaign_consent_json(v_uid));
end $$;

-- ---- 1. the donor's choices: named to the treasurer, receipts. Audited when they change. -----------------------------
create function public.donation_preferences_set(p_show_name boolean, p_wants_receipt boolean, p_request_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.donation_caller();
  d public.donation_preferences%rowtype;
begin
  if p_show_name is null or p_wants_receipt is null then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('preferences', 'invalid'));
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'donation.preferences_changed') then
    return internal.donation_prefs_json(v_uid);
  end if;
  select * into d from public.donation_preferences x where x.user_id = v_uid for update;
  if found and d.show_name = p_show_name and d.wants_receipt = p_wants_receipt then
    return internal.donation_prefs_json(v_uid);
  end if;
  if not found and not p_show_name and not p_wants_receipt then
    return internal.donation_prefs_json(v_uid);
  end if;
  insert into public.donation_preferences (user_id, show_name, wants_receipt) values (v_uid, p_show_name, p_wants_receipt)
  on conflict (user_id) do update set show_name = excluded.show_name, wants_receipt = excluded.wants_receipt, updated_at = internal.now();
  perform internal.audit_append('donation.preferences_changed', 'member', v_uid::text, null, v_uid,
    'donationsDb.audit.preferencesChanged', '{}',
    pg_catalog.jsonb_build_object('showName', p_show_name, 'wantsReceipt', p_wants_receipt), v_uid, false, p_request_id);
  return internal.donation_prefs_json(v_uid);
end $$;

-- ---- receipts: the donor issues the receipt of an own gift (at most one per gift) and reads it ------------------------
create function public.donation_receipt_issue(p_payment uuid, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.donation_caller();
  v_number text;
begin
  if not exists (select 1 from public.donation_payments p where p.id = p_payment and p.user_id = v_uid) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  v_number := internal.donation_issue_receipt(p_payment, v_uid, p_request_id);
  return pg_catalog.jsonb_build_object('paymentId', p_payment, 'number', v_number);
end $$;

-- The receipt of an own gift. Nobody else reads it (it names the donor); a gift without a receipt is not found.
create function public.donation_receipt_get(p_payment uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.donation_caller();
  p public.donation_payments%rowtype;
  r public.donation_receipts%rowtype;
  m public.members%rowtype;
begin
  select * into p from public.donation_payments x where x.id = p_payment and x.user_id = v_uid;
  if found then
    select * into r from public.donation_receipts x where x.payment_id = p.id;
  end if;
  if r.id is null then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  select * into m from public.members x where x.user_id = p.user_id;
  return pg_catalog.jsonb_build_object(
    'paymentId', p.id, 'number', r.number, 'issuedAt', internal.iso(r.issued_at),
    'amountCents', p.amount_cents, 'currency', p.currency, 'kind', p.kind, 'method', p.method,
    'receivedOn', p.received_on, 'reference', p.reference,
    'payer', pg_catalog.jsonb_build_object('displayName', internal.loc(m.display_name_en, m.display_name_bg), 'demId', m.dem_id),
    'chapterName', (select internal.loc(c.name_en, c.name_bg) from public.chapters c where c.id = m.chapter_id));
end $$;

-- ---- 4. the fundraising-contact consent ------------------------------------------------------------------------------
-- Giving it needs the switch on and an adult or a parent; withdrawing it is always possible. Each change is a new
-- evidence row with the current version; the same answer again writes nothing.
create function public.donation_campaign_consent_set(p_granted boolean, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.donation_caller();
  v_current boolean;
  v_version text := internal.donation_campaign_consent_version();
begin
  if p_granted is null then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('granted', 'invalid'));
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'donation.campaign_consent_changed') then
    return internal.donation_campaign_consent_json(v_uid);
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('donation_consent:' || v_uid::text));
  if p_granted then
    if not internal.donation_campaigns_enabled() then
      perform internal.raise_conflict('donationsDb.errors.campaignsOff');
    end if;
    if not internal.donation_campaign_eligible(v_uid) then
      perform internal.raise_forbidden('donationsDb.errors.consentAdultsOnly', 'permission_denied');
    end if;
  end if;
  select c.granted into v_current from public.donation_campaign_consents c where c.user_id = v_uid
   order by c.seq desc limit 1;
  if coalesce(v_current, false) = p_granted then
    return internal.donation_campaign_consent_json(v_uid);
  end if;
  insert into public.donation_campaign_consents (user_id, version, granted) values (v_uid, v_version, p_granted);
  perform internal.audit_append('donation.campaign_consent_changed', 'member', v_uid::text, null, v_uid,
    'donationsDb.audit.campaignConsentChanged', '{}',
    pg_catalog.jsonb_build_object('granted', p_granted, 'version', v_version), v_uid, false, p_request_id);
  return internal.donation_campaign_consent_json(v_uid);
end $$;

-- ---- 2. bank transfers ------------------------------------------------------------------------------------------------
-- The donors a national recorder can book a transfer for: active accounts by name or DeM ID (never an e-mail). 20 at most.
create function public.donation_donor_search(p_query text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.donation_caller();
  v_q text := pg_catalog.btrim(coalesce(p_query, ''));
  v_pat text;
begin
  if not internal.donation_records_transfers(v_uid) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if pg_catalog.char_length(v_q) < 2 or pg_catalog.char_length(v_q) > 80 then
    return '[]'::jsonb;
  end if;
  v_pat := '%' || pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
             'userId', x.user_id, 'displayName', internal.loc(x.display_name_en, x.display_name_bg), 'demId', x.dem_id,
             'memberType', x.member_type, 'chapterName', internal.loc(x.ch_en, x.ch_bg)) order by x.display_name_en, x.user_id)
      from (select m.user_id, m.display_name_en, m.display_name_bg, m.dem_id, m.member_type, c.name_en as ch_en, c.name_bg as ch_bg
              from public.members m join public.chapters c on c.id = m.chapter_id
             where m.status = 'active'
               and (m.display_name_en ilike v_pat escape '\'
                    or m.display_name_bg ilike v_pat escape '\'
                    or pg_catalog.upper(m.dem_id) = pg_catalog.upper(v_q))
             order by m.display_name_en, m.user_id limit 20) x), '[]'::jsonb);
end $$;

-- Records a bank transfer the Foundation received as a one-off donation of the account: amount (cents, up to 5000 EUR),
-- the day it arrived (not in the future) and the bank reference (each reference once). It counts in the totals, shows in
-- the donor's history as a bank transfer, and is thanked (and receipted when the donor wants receipts). Audited.
create function public.donation_transfer_record(p_user uuid, p_amount_cents bigint, p_received_on date, p_reference text,
                                                p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.donation_caller();
  v_ref text := pg_catalog.btrim(coalesce(p_reference, ''));
  v_id uuid;
  p public.donation_payments%rowtype;
begin
  if not internal.donation_records_transfers(v_uid) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'donation.transfer_recorded') then
    select * into p from public.donation_payments x
     where x.method = 'bank_transfer' and pg_catalog.upper(x.reference) = pg_catalog.upper(v_ref);
    return internal.donation_payment_json(p) || pg_catalog.jsonb_build_object('userId', p.user_id);
  end if;
  if p_user is null or not exists (select 1 from public.members m where m.user_id = p_user) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if p_amount_cents is null or p_amount_cents < 1 or p_amount_cents > 500000 then
    perform internal.raise_validation('donationsDb.errors.transferAmount', pg_catalog.jsonb_build_object('amountCents', 'range'));
  end if;
  if p_received_on is null or p_received_on > internal.sofia_date() or p_received_on < (internal.sofia_date() - interval '3 years')::date then
    perform internal.raise_validation('donationsDb.errors.transferDate', pg_catalog.jsonb_build_object('receivedOn', 'range'));
  end if;
  if pg_catalog.char_length(v_ref) not between 1 and 140 then
    perform internal.raise_validation('donationsDb.errors.transferReference', pg_catalog.jsonb_build_object('reference', 'invalid'));
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('donation_transfer:' || pg_catalog.upper(v_ref)));
  if exists (select 1 from public.donation_payments x where x.method = 'bank_transfer' and pg_catalog.upper(x.reference) = pg_catalog.upper(v_ref)) then
    perform internal.raise_conflict('donationsDb.errors.transferReferenceUsed');
  end if;
  insert into public.donation_payments (user_id, kind, method, amount_cents, received_on, reference, recorded_by, provider_ref)
  values (p_user, 'one_off', 'bank_transfer', p_amount_cents, p_received_on, v_ref, v_uid,
          'transfer:' || extensions.gen_random_uuid()::text)
  returning * into p;
  perform internal.audit_append('donation.transfer_recorded', 'payment', p.id::text, null, p_user,
    'donationsDb.audit.transferRecorded', '{}',
    pg_catalog.jsonb_build_object('paymentId', p.id, 'amountCents', p_amount_cents, 'receivedOn', p_received_on),
    v_uid, false, p_request_id);
  perform internal.donation_booked(p.id, v_uid);
  return internal.donation_payment_json(p) || pg_catalog.jsonb_build_object('userId', p.user_id);
end $$;

-- ---- the totals: 20260101985210 plus transfers and the named donors -------------------------------------------------
-- Aggregates for everyone; by name only the donors who chose to be named (their gifts in the range). Reads only.
create or replace function public.donation_report(p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.donation_caller();
  v_to date := pg_catalog.date_trunc('month', coalesce(p_to, internal.sofia_date()))::date;
  v_from date;
  v_months jsonb;
  v_totals jsonb;
  v_active jsonb;
  v_named jsonb;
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
    select pg_catalog.date_trunc('month', x.received_on)::date as month, x.kind, x.method, x.amount_cents, x.user_id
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
            'transferCents', coalesce(pg_catalog.sum(p.amount_cents) filter (where p.method = 'bank_transfer'), 0),
            'transferCount', pg_catalog.count(*) filter (where p.method = 'bank_transfer'),
            'donors', pg_catalog.count(distinct p.user_id)) from p)
    into v_months, v_totals
    from m;
  select pg_catalog.jsonb_build_object('count', pg_catalog.count(*), 'monthlyCents', coalesce(pg_catalog.sum(s.amount_cents), 0))
    into v_active from public.donation_subscriptions s where s.state = 'active';
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'userId', n.user_id, 'displayName', internal.loc(n.display_name_en, n.display_name_bg),
           'chapterName', internal.loc(n.ch_en, n.ch_bg), 'totalCents', n.total, 'count', n.cnt, 'lastOn', n.last_on,
           'monthlyActive', n.monthly_active) order by n.total desc, n.display_name_en, n.user_id), '[]'::jsonb)
    into v_named
    from (select mb.user_id, mb.display_name_en, mb.display_name_bg, c.name_en as ch_en, c.name_bg as ch_bg,
                 pg_catalog.sum(x.amount_cents)::bigint as total, pg_catalog.count(*)::int as cnt, pg_catalog.max(x.received_on) as last_on,
                 exists (select 1 from public.donation_subscriptions s where s.user_id = mb.user_id and s.state = 'active') as monthly_active
            from public.donation_payments x
            join public.donation_preferences d on d.user_id = x.user_id and d.show_name
            join public.members mb on mb.user_id = x.user_id
            join public.chapters c on c.id = mb.chapter_id
           where x.received_on >= v_from and x.received_on < (v_to + interval '1 month')::date
           group by mb.user_id, mb.display_name_en, mb.display_name_bg, c.name_en, c.name_bg) n;
  return pg_catalog.jsonb_build_object('from', v_from, 'to', v_to, 'months', coalesce(v_months, '[]'::jsonb),
                                       'totals', v_totals, 'activeMonthly', v_active, 'named', v_named);
end $$;

-- ---- 4. the campaign list (national payment.read.all; only while the switch is on) ----------------------------------
create function public.donation_campaign_list(p_filter jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.donation_caller();
begin
  if not internal.dues_reads_all(v_uid) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if not internal.donation_campaigns_enabled() then
    return pg_catalog.jsonb_build_object('enabled', false, 'rows', '[]'::jsonb);
  end if;
  return pg_catalog.jsonb_build_object('enabled', true, 'rows', internal.donation_campaign_rows(coalesce(p_filter, '{}'::jsonb)));
end $$;

-- The same rows for the CSV the app builds. Audited: the filter and the row count, never a name or an address.
create function public.donation_campaign_export(p_filter jsonb default '{}', p_request_id uuid default null) returns jsonb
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
      'filter', coalesce(p_filter, '{}'::jsonb) - 'email' - 'name'), v_uid, false, p_request_id);
  return pg_catalog.jsonb_build_object('rows', v_rows);
end $$;

-- The switch (system administrators), as points_set_enabled. Audited as a setting change.
create function public.donation_campaigns_set_enabled(p_enabled boolean, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.donation_caller();
begin
  if not internal.can_for(v_uid, 'system.manage', '{}'::jsonb, internal.now()) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'setting.changed') then
    return pg_catalog.jsonb_build_object('enabled', internal.donation_campaigns_enabled());
  end if;
  if coalesce(p_enabled, false) then
    insert into app.settings (key, value, updated_at, updated_by) values ('donation_campaigns_enabled', 'true', internal.now(), v_uid)
    on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by;
  else
    delete from app.settings where key = 'donation_campaigns_enabled';
  end if;
  perform internal.audit_append('setting.changed', 'setting', 'donation_campaigns_enabled', null, null,
    'messages.audit.settingChanged', '{}'::jsonb,
    pg_catalog.jsonb_build_object('key', 'donation_campaigns_enabled', 'enabled', coalesce(p_enabled, false)), v_uid, false, p_request_id);
  return pg_catalog.jsonb_build_object('enabled', coalesce(p_enabled, false));
end $$;

revoke all on function public.donation_preferences_set(boolean, boolean, uuid), public.donation_receipt_issue(uuid, uuid),
  public.donation_receipt_get(uuid), public.donation_campaign_consent_set(boolean, uuid), public.donation_donor_search(text),
  public.donation_transfer_record(uuid, bigint, date, text, uuid), public.donation_campaign_list(jsonb),
  public.donation_campaign_export(jsonb, uuid), public.donation_campaigns_set_enabled(boolean, uuid) from public, anon;
grant execute on function public.donation_preferences_set(boolean, boolean, uuid), public.donation_receipt_issue(uuid, uuid),
  public.donation_receipt_get(uuid), public.donation_campaign_consent_set(boolean, uuid), public.donation_donor_search(text),
  public.donation_transfer_record(uuid, bigint, date, text, uuid), public.donation_campaign_list(jsonb),
  public.donation_campaign_export(jsonb, uuid), public.donation_campaigns_set_enabled(boolean, uuid) to authenticated;
