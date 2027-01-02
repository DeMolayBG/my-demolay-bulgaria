-- Security review 2027-01-02 (20260101985800): two monthly sessions prepared before either is paid never leave a
-- provider subscription charging with nothing recorded. The second start is rejected (monthly_active), its invoices
-- too, and the answer asks the webhook to stop that subscription; a recorded subscription is never stopped this way.
begin;
select plan(15);
select tests.set_now('2027-02-10T09:00:00Z');

create function pg_temp.rec(p text, q text) returns jsonb language sql as $$ select tests.rows_as(p, q) -> 0 -> 'r' $$;
create function pg_temp.ev(p_id text, p_type text, p_cs text, p_sub text, p_hint uuid, p_amount bigint, p_ref text)
returns jsonb language sql as $$
  select public.service_donation_provider_event(p_id, p_type, p_cs, p_sub, p_hint, p_amount, 'EUR', p_ref)
$$;

-- three monthly sessions, all prepared while no monthly donation is active
create temp table s on commit drop as
select pg_temp.rec('u-member', 'select public.donation_checkout_prepare(''monthly'', 1000) r') as a,
       pg_temp.rec('u-member', 'select public.donation_checkout_prepare(''monthly'', 2000) r') as b,
       pg_temp.rec('u-member', 'select public.donation_checkout_prepare(''monthly'', 1500) r') as c,
       pg_temp.rec('u-member', 'select public.donation_checkout_prepare(''one_off'', 3000) r') as d;
select public.service_donation_session_attach((select (a ->> 'sessionId')::uuid from s), 'cs_sec_a');
select public.service_donation_session_attach((select (b ->> 'sessionId')::uuid from s), 'cs_sec_b');
select public.service_donation_session_attach((select (d ->> 'sessionId')::uuid from s), 'cs_sec_d');

select is(pg_temp.ev('evt_sec_a', 'checkout.session.completed', 'cs_sec_a', 'sub_sec_a', null, 1000, null) ->> 'state',
  'applied', 'the first monthly session starts its donation');

-- the second paid session: rejected instead of failing on the one-active index
create temp table rb on commit drop as
select pg_temp.ev('evt_sec_b', 'checkout.session.completed', 'cs_sec_b', 'sub_sec_b', null, 2000, null) as r;
select is((select r ->> 'state' from rb), 'rejected', 'a second monthly start while one is active is rejected');
select is((select r ->> 'reason' from rb), 'monthly_active', 'with the reason monthly_active');
select is((select (r ->> 'cancelSubscription')::boolean from rb), true, 'and the webhook is asked to stop that subscription');
select is((select state from public.donation_sessions where id = (select (b ->> 'sessionId')::uuid from s)), 'rejected',
  'the session is closed');
select is((select count(*)::int from public.donation_subscriptions where user_id = tests.uid('u-member')), 1,
  'one monthly donation is recorded');

-- its invoice names the closed session: rejected and stopped again, never booked
create temp table rbi on commit drop as
select pg_temp.ev('evt_sec_b_inv', 'invoice.paid', null, 'sub_sec_b', (select (b ->> 'sessionId')::uuid from s), 2000, 'in_sec_b') as r;
select is((select r ->> 'reason' from rbi), 'session_not_pending', 'the orphan subscription''s invoice is rejected');
select is((select (r ->> 'cancelSubscription')::boolean from rbi), true, 'and stopped');

-- an invoice that comes first for a third session while a monthly donation is active
create temp table rc on commit drop as
select pg_temp.ev('evt_sec_c_inv', 'invoice.paid', null, 'sub_sec_c', (select (c ->> 'sessionId')::uuid from s), 1500, 'in_sec_c') as r;
select is((select (r ->> 'state') || '/' || (r ->> 'reason') from rc), 'rejected/monthly_active',
  'an invoice before the checkout event cannot start a second monthly donation');
select is((select (r ->> 'cancelSubscription')::boolean from rc), true, 'and its subscription is stopped');
select is((select count(*)::int from public.donation_payments where user_id = tests.uid('u-member')), 0,
  'no month of an orphan subscription is booked');
select is((select count(*)::int from public.audit_log where action = 'donation.provider_event_rejected'), 3,
  'every rejection is audited');

-- a recorded subscription is never stopped by a rejection, and a one-off gift carries no subscription
select is((pg_temp.ev('evt_sec_a_bad', 'invoice.paid', null, 'sub_sec_a', null, 999, 'in_sec_a_bad') ->> 'cancelSubscription')::boolean,
  false, 'a wrong amount on a recorded subscription rejects the month but keeps the donation');
select is((pg_temp.ev('evt_sec_d', 'checkout.session.completed', 'cs_sec_d', null, null, 2999, 'pi_sec_d') ->> 'cancelSubscription')::boolean,
  false, 'a rejected one-off gift stops nothing');
select is(pg_temp.ev('evt_sec_a_inv', 'invoice.paid', null, 'sub_sec_a', null, 1000, 'in_sec_a') ->> 'state', 'applied',
  'the recorded monthly donation still books its month');

select * from finish();
rollback;
