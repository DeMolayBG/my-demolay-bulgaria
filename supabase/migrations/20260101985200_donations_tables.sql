-- Donations (owner, 2026-12-29: "each user can donate through their log in"; band 98). Every signed-in account gives a
-- one-off amount or a monthly amount by card, through the same provider plumbing as the dues (M2f.5: SQL prepares the
-- session and fixes the amount, the payment-checkout function opens the hosted page, the payment-webhook function applies
-- the provider's events). Money is whole cents in EUR. Every table has forced RLS and NO policy and NO grant: every read
-- and write goes through the definer functions of this band. A donation is never scored by the points system and is never
-- shown to other members; only the holders of payment.read.all read the totals (aggregates, no names).

-- Prepared card sessions: one per click on "Donate" ------------------------------------------------------------------
create table public.donation_sessions (
  id                   uuid primary key default extensions.gen_random_uuid(),
  user_id              uuid not null references public.members (user_id) on delete restrict,
  kind                 text not null check (kind in ('one_off', 'monthly')),
  amount_cents         bigint not null check (amount_cents >= 500 and amount_cents <= 500000 and amount_cents % 100 = 0),
  currency             text not null default 'EUR' check (currency = 'EUR'),
  state                text not null default 'pending' check (state in ('pending', 'paid', 'expired', 'rejected')),
  provider_session_id  text unique check (provider_session_id is null or pg_catalog.char_length(provider_session_id) <= 255),
  expires_at           timestamptz not null,
  created_at           timestamptz not null default internal.now(),
  check (kind = 'one_off' or amount_cents <= 5000)
);
create index donation_sessions_user_idx on public.donation_sessions (user_id, created_at desc);

-- Monthly donations: one row per started subscription; only the state changes ----------------------------------------
create table public.donation_subscriptions (
  id                        uuid primary key default extensions.gen_random_uuid(),
  user_id                   uuid not null references public.members (user_id) on delete restrict,
  session_id                uuid not null unique references public.donation_sessions (id) on delete restrict,
  amount_cents              bigint not null check (amount_cents between 500 and 5000 and amount_cents % 100 = 0),
  provider_subscription_id  text not null unique check (pg_catalog.char_length(provider_subscription_id) <= 255),
  state                     text not null default 'active' check (state in ('active', 'cancelled')),
  started_at                timestamptz not null default internal.now(),
  cancelled_at              timestamptz,
  cancelled_by              text check (cancelled_by in ('donor', 'provider')),
  check ((state = 'cancelled') = (cancelled_at is not null)),
  check ((state = 'cancelled') = (cancelled_by is not null))
);
-- at most one active monthly donation per account (a new amount is a cancel and a new start)
create unique index donation_subscriptions_one_active on public.donation_subscriptions (user_id) where state = 'active';
create index donation_subscriptions_user_idx on public.donation_subscriptions (user_id);

-- Money received: append-only ----------------------------------------------------------------------------------------
create table public.donation_payments (
  id               uuid primary key default extensions.gen_random_uuid(),
  user_id          uuid not null references public.members (user_id) on delete restrict,
  kind             text not null check (kind in ('one_off', 'monthly')),
  amount_cents     bigint not null check (amount_cents > 0),
  currency         text not null default 'EUR' check (currency = 'EUR'),
  received_on      date not null,
  session_id       uuid references public.donation_sessions (id) on delete restrict,
  subscription_id  uuid references public.donation_subscriptions (id) on delete restrict,
  -- the provider's payment (a payment intent for a one-off gift, an invoice for a month): a replayed event never pays twice
  provider_ref     text not null unique check (pg_catalog.char_length(provider_ref) <= 255),
  created_at       timestamptz not null default internal.now(),
  check ((kind = 'monthly') = (subscription_id is not null)),
  check (kind = 'monthly' or session_id is not null)
);
create unique index donation_payments_one_off_session_key on public.donation_payments (session_id) where kind = 'one_off';
create index donation_payments_user_idx on public.donation_payments (user_id, received_on desc);
create index donation_payments_received_idx on public.donation_payments (received_on);
create index donation_payments_session_idx on public.donation_payments (session_id);
create index donation_payments_subscription_idx on public.donation_payments (subscription_id);

-- Provider events: idempotency of the webhook for donations; no payload is stored ------------------------------------
create table public.donation_provider_events (
  id                uuid primary key default extensions.gen_random_uuid(),
  provider_event_id text not null unique check (pg_catalog.char_length(provider_event_id) <= 255),
  type              text not null check (pg_catalog.char_length(type) <= 80),
  session_id        uuid references public.donation_sessions (id) on delete restrict,
  subscription_id   uuid references public.donation_subscriptions (id) on delete restrict,
  state             text not null check (state in ('applied', 'ignored', 'rejected')),
  reason            text check (reason is null or pg_catalog.char_length(reason) <= 80),
  amount_cents      bigint,
  created_at        timestamptz not null default internal.now()
);
create index donation_provider_events_session_idx on public.donation_provider_events (session_id);
create index donation_provider_events_subscription_idx on public.donation_provider_events (subscription_id);

-- Immutability -------------------------------------------------------------------------------------------------------
create trigger donation_payments_immutable before update or delete on public.donation_payments
  for each row execute function internal.deny_mutation();
create trigger donation_provider_events_immutable before update or delete on public.donation_provider_events
  for each row execute function internal.deny_mutation();
create trigger donation_sessions_no_delete before delete on public.donation_sessions
  for each row execute function internal.deny_mutation();
create trigger donation_subscriptions_no_delete before delete on public.donation_subscriptions
  for each row execute function internal.deny_mutation();

-- A session changes only its state and its provider id (never the amount, the kind or the donor).
create function internal.donation_sessions_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (pg_catalog.to_jsonb(new) - 'state' - 'provider_session_id') <> (pg_catalog.to_jsonb(old) - 'state' - 'provider_session_id') then
    raise exception using errcode = 'PT403', message = 'dbCore.errors.forbidden', hint = 'immutable';
  end if;
  return new;
end $$;
create trigger donation_sessions_guard before update on public.donation_sessions
  for each row execute function internal.donation_sessions_guard();

-- A monthly donation changes only from active to cancelled.
create function internal.donation_subscriptions_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.state = 'cancelled' or new.state <> 'cancelled'
     or (pg_catalog.to_jsonb(new) - 'state' - 'cancelled_at' - 'cancelled_by')
        <> (pg_catalog.to_jsonb(old) - 'state' - 'cancelled_at' - 'cancelled_by') then
    raise exception using errcode = 'PT403', message = 'dbCore.errors.forbidden', hint = 'immutable';
  end if;
  return new;
end $$;
create trigger donation_subscriptions_guard before update on public.donation_subscriptions
  for each row execute function internal.donation_subscriptions_guard();

-- RLS: forced, no policy, no grant -----------------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['donation_sessions', 'donation_subscriptions', 'donation_payments', 'donation_provider_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
  end loop;
end $$;

comment on table public.donation_sessions is 'PII: card donation sessions prepared in SQL (amount fixed here, never taken from the client). No grant.';
comment on table public.donation_subscriptions is 'PII: monthly donations (5 to 50 EUR) of an account; cancelled, never deleted. No grant.';
comment on table public.donation_payments is 'PII: donations received (account, amount, date). Append-only, kept for the accounting records. No grant.';
comment on table public.donation_provider_events is 'Idempotency of the provider webhook for donations: event ids only, no payload. No grant.';

-- Audit: the action codes and the commit-time guards ------------------------------------------------------------------
insert into app.audit_actions (code) values
  ('donation.checkout_started'),
  ('donation.payment_received'),
  ('donation.subscription_started'),
  ('donation.subscription_cancelled'),
  ('donation.provider_event_rejected')
on conflict do nothing;

select internal.register_require_audit('public.donation_payments'::regclass, 'payment', 'id', array['donation.payment_received']);
select internal.register_require_audit('public.donation_subscriptions'::regclass, 'payment', 'id',
  array['donation.subscription_started', 'donation.subscription_cancelled']);

revoke all on function internal.donation_sessions_guard(), internal.donation_subscriptions_guard() from public, anon, authenticated;
