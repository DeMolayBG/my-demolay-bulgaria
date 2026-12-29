-- Donations follow-up (owner, 2026-12-29; band 98, sub-range 9854). Four owner decisions on top of 20260101985200:
--  1. the donor chooses whether the treasurer may see the name with the donations (default: not named) and whether a
--     receipt is wanted (default: no); both can be changed later (one row per donor, `donation_preferences`);
--  2. a bank transfer the Foundation received is recorded by a national payment.record holder against the donor's account
--     and shows in the donor's history (columns `method`, `reference`, `recorded_by` of `donation_payments`);
--  3. every booked donation thanks the donor (in-app, phone and e-mail by the `account` category);
--  4. an optional, separate consent to be contacted about fundraising campaigns (`donation_campaign_consents`, append-only
--     evidence with its version). Adults and parents only, never minors. The campaign list stays behind the switch
--     `donation_campaigns_enabled`, off until the privacy notice describes it.
-- As in 985200: forced RLS, no policy, no grant; every read and write goes through the definer functions of this band.

-- ---- 2. bank transfers in donation_payments --------------------------------------------------------------------------
alter table public.donation_payments
  add column method      text not null default 'card' check (method in ('card', 'bank_transfer')),
  add column reference   text check (reference is null or pg_catalog.char_length(reference) between 1 and 140),
  add column recorded_by uuid references public.members (user_id) on delete restrict;

-- A card payment comes from a session (a one-off gift) or a subscription (a month); a recorded transfer from neither.
do $$
declare
  v_name text;
begin
  select c.conname into v_name from pg_catalog.pg_constraint c
   where c.conrelid = 'public.donation_payments'::regclass and c.contype = 'c'
     and pg_catalog.pg_get_constraintdef(c.oid) ilike '%session_id IS NOT NULL%';
  if v_name is null then
    raise exception 'donation_payments: the session check was not found';
  end if;
  execute format('alter table public.donation_payments drop constraint %I', v_name);
end $$;
alter table public.donation_payments
  add constraint donation_payments_source_check check (
    (method = 'card' and (kind = 'monthly' or session_id is not null) and reference is null and recorded_by is null)
    or (method = 'bank_transfer' and kind = 'one_off' and session_id is null and subscription_id is null
        and reference is not null and recorded_by is not null));
-- the same bank reference is never booked twice
create unique index donation_payments_transfer_reference_key on public.donation_payments (pg_catalog.upper(reference))
  where method = 'bank_transfer';
create index donation_payments_recorded_by_idx on public.donation_payments (recorded_by);

-- ---- 1. the donor's choices ------------------------------------------------------------------------------------------
create table public.donation_preferences (
  user_id        uuid primary key references public.members (user_id) on delete restrict,
  show_name      boolean not null default false,
  wants_receipt  boolean not null default false,
  updated_at     timestamptz not null default internal.now()
);
create trigger donation_preferences_no_delete before delete on public.donation_preferences
  for each row execute function internal.deny_mutation();

-- Receipts of donations: their own gapless series per year (DM-D-YYYY-NNNNNN), one per payment, issued when the donor
-- wants receipts (at booking) or asks for one from the history.
create table public.donation_receipt_counters (
  year    smallint primary key,
  last_no int not null check (last_no >= 0)
);
create table public.donation_receipts (
  id          uuid primary key default extensions.gen_random_uuid(),
  payment_id  uuid not null unique references public.donation_payments (id) on delete restrict,
  number      text not null unique check (number ~ '^DM-D-[0-9]{4}-[0-9]{6}$'),
  issued_at   timestamptz not null default internal.now()
);
create trigger donation_receipts_immutable before update or delete on public.donation_receipts
  for each row execute function internal.deny_mutation();
create trigger donation_receipt_counters_no_delete before delete on public.donation_receipt_counters
  for each row execute function internal.deny_mutation();

-- ---- 4. the fundraising-contact consent: append-only evidence, the newest row counts ---------------------------------
create table public.donation_campaign_consents (
  id         uuid primary key default extensions.gen_random_uuid(),
  -- the order of the rows of one account (two answers can share an instant in one transaction)
  seq        bigint generated always as identity unique,
  user_id    uuid not null references public.members (user_id) on delete restrict,
  version    text not null check (pg_catalog.char_length(version) between 1 and 40),
  granted    boolean not null,
  given_at   timestamptz not null default internal.now()
);
create index donation_campaign_consents_user_idx on public.donation_campaign_consents (user_id, seq desc);
create trigger donation_campaign_consents_immutable before update or delete on public.donation_campaign_consents
  for each row execute function internal.deny_mutation();

insert into app.setting_keys (key, description) values
  ('donation_campaigns_enabled',
   'Donation campaigns: "true" offers the fundraising-contact consent and opens the campaign list; off until the privacy notice covers it.')
on conflict do nothing;

-- ---- RLS: forced, no policy, no grant --------------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['donation_preferences', 'donation_receipt_counters', 'donation_receipts', 'donation_campaign_consents'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
  end loop;
end $$;

comment on table public.donation_preferences is 'PII: a donor''s choices (named to the treasurer, receipts). No grant.';
comment on table public.donation_receipt_counters is 'The gapless donation receipt number counter per year, locked by the issuing transaction. No grant.';
comment on table public.donation_receipts is 'PII: numbered donation receipts, one per payment. Append-only. No grant.';
comment on table public.donation_campaign_consents is 'PII: consent evidence for fundraising contact (append-only; the newest row counts). No grant.';

-- ---- audit -----------------------------------------------------------------------------------------------------------
insert into app.audit_actions (code) values
  ('donation.transfer_recorded'),
  ('donation.preferences_changed'),
  ('donation.receipt_issued'),
  ('donation.campaign_consent_changed'),
  ('donation.campaign_exported')
on conflict do nothing;

select internal.register_require_audit('public.donation_payments'::regclass, 'payment', 'id',
  array['donation.payment_received', 'donation.transfer_recorded']);
select internal.register_require_audit('public.donation_preferences'::regclass, 'member', 'user_id',
  array['donation.preferences_changed']);
select internal.register_require_audit('public.donation_receipts'::regclass, 'payment', 'payment_id',
  array['donation.receipt_issued']);
select internal.register_require_audit('public.donation_campaign_consents'::regclass, 'member', 'user_id',
  array['donation.campaign_consent_changed']);
