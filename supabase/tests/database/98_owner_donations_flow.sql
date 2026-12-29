-- Donations (owner, 2026-12-29): any signed-in account prepares a card donation; the provider's events pay it once; each
-- account reads only its own history; only payment.read.all at national level reads the totals, which name nobody.
begin;
select plan(42);
select tests.set_now('2027-02-10T09:00:00Z');

create function pg_temp.rec(p text, q text) returns jsonb language sql as $$ select tests.rows_as(p, q) -> 0 -> 'r' $$;

-- ---- prepare: limits and who may donate --------------------------------------------------------------------------
select ok(tests.throws_code('u-member', 'select public.donation_checkout_prepare(''one_off'', 400)', 'PT422', 'donationsDb.errors.amount'),
  'a one-off gift under 5 EUR is refused');
select ok(tests.throws_code('u-member', 'select public.donation_checkout_prepare(''one_off'', 1050)', 'PT422', 'donationsDb.errors.amount'),
  'whole euros only');
select ok(tests.throws_code('u-member', 'select public.donation_checkout_prepare(''monthly'', 5100)', 'PT422', 'donationsDb.errors.amount'),
  'a monthly gift over 50 EUR is refused');
select ok(tests.throws_code('u-member', 'select public.donation_checkout_prepare(''yearly'', 1000)', 'PT422'), 'an unknown kind is refused');
select ok(not has_function_privilege('anon', 'public.donation_checkout_prepare(text, bigint, uuid)', 'execute'), 'anon cannot donate');

create temp table a0 on commit drop as select count(*)::int n from public.audit_log;
create temp table one on commit drop as select pg_temp.rec('u-member', 'select public.donation_checkout_prepare(''one_off'', 2000) r') as r;
select is(tests.keys((select r from one)), array['amountCents','currency','kind','sessionId'], 'prepare answer shape');
select is((select count(*)::int from public.audit_log where action = 'donation.checkout_started'), 1, 'preparing is audited');
select is((select chapter_id from public.audit_log where action = 'donation.checkout_started'), null::uuid,
  'the audit row is national, never in a chapter''s audit view');

-- a parent and an advisor donate too
create temp table par on commit drop as select pg_temp.rec('u-parent', 'select public.donation_checkout_prepare(''monthly'', 1500) r') as r;
select is((select r ->> 'kind' from par), 'monthly', 'a parent starts a monthly donation');
select lives_ok($$ select tests.rows_as('u-treasurer', 'select public.donation_checkout_prepare(''one_off'', 500000) r') $$,
  'an advisor gives the maximum one-off amount');

-- ---- the session the payment-checkout function reads back ---------------------------------------------------------
select is(pg_temp.rec('u-member', 'select public.donation_checkout_session(' || quote_literal((select r ->> 'sessionId' from one)) || ') r') ->> 'amountCents',
  '2000', 'the function reads the SQL amount back');
select ok(tests.throws_code('u-parent', 'select public.donation_checkout_session(' || quote_literal((select r ->> 'sessionId' from one)) || ')', 'PT404'),
  'another account cannot read the session');

-- ---- a one-off gift is paid once ----------------------------------------------------------------------------------
select public.service_donation_session_attach((select (r ->> 'sessionId')::uuid from one), 'cs_test_don_1');
select is(public.service_donation_provider_event('evt_dues_like', 'checkout.session.completed', 'cs_not_a_donation', null, null, 2000, 'EUR', 'pi_x') ->> 'state',
  'not_donation', 'an unknown checkout session is left to the dues');
select is((select count(*)::int from public.donation_provider_events where provider_event_id = 'evt_dues_like'), 0,
  'and nothing is written for it');
select is(public.service_donation_provider_event('evt_don_1a', 'checkout.session.completed', 'cs_test_don_1', null, null, 1900, 'EUR', 'pi_don_1') ->> 'reason',
  'amount_mismatch', 'a different amount is rejected');
select is((select count(*)::int from public.audit_log where action = 'donation.provider_event_rejected'), 1, 'and audited');

create temp table one2 on commit drop as select pg_temp.rec('u-member', 'select public.donation_checkout_prepare(''one_off'', 5000) r') as r;
select public.service_donation_session_attach((select (r ->> 'sessionId')::uuid from one2), 'cs_test_don_2');
select is(public.service_donation_provider_event('evt_don_2', 'checkout.session.completed', 'cs_test_don_2', null, null, 5000, 'EUR', 'pi_don_2') ->> 'state',
  'applied', 'the right amount is paid');
select is(public.service_donation_provider_event('evt_don_2', 'checkout.session.completed', 'cs_test_don_2', null, null, 5000, 'EUR', 'pi_don_2') ->> 'reason',
  'replay', 'a replayed event is ignored');
select is(public.service_donation_provider_event('evt_don_2b', 'checkout.session.completed', 'cs_test_don_2', null, null, 5000, 'EUR', 'pi_don_2') ->> 'reason',
  'session_not_pending', 'a second event for a paid session does not pay again');
select is((select count(*)::int from public.donation_payments where user_id = tests.uid('u-member')), 1, 'one payment');

-- ---- a monthly donation: the checkout starts it, each invoice pays a month -----------------------------------------
select public.service_donation_session_attach((select (r ->> 'sessionId')::uuid from par), 'cs_test_don_m');
select is(public.service_donation_provider_event('evt_m_inv1', 'invoice.paid', null, 'sub_test_1', (select (r ->> 'sessionId')::uuid from par),
  1500, 'EUR', 'in_test_1') ->> 'state', 'applied', 'an invoice before the checkout event starts the donation and pays the month');
select is(public.service_donation_provider_event('evt_m_done', 'checkout.session.completed', 'cs_test_don_m', 'sub_test_1', null, 1500, 'EUR', null) ->> 'reason',
  'already_started', 'the checkout event then changes nothing');
select is(public.service_donation_provider_event('evt_m_inv1b', 'invoice.paid', null, 'sub_test_1', null, 1500, 'EUR', 'in_test_1') ->> 'reason',
  'already_paid', 'the same invoice never pays twice');
select tests.set_now('2027-03-10T09:00:00Z');
select is(public.service_donation_provider_event('evt_m_inv2', 'invoice.paid', null, 'sub_test_1', null, 1500, 'EUR', 'in_test_2') ->> 'state',
  'applied', 'the next month is paid');
select is((select count(*)::int from public.donation_payments where user_id = tests.uid('u-parent') and kind = 'monthly'), 2, 'two months');
select ok(tests.throws_code('u-parent', 'select public.donation_checkout_prepare(''monthly'', 1000)', 'PT409', 'donationsDb.errors.monthlyActive'),
  'a second monthly donation is refused while one is active');

-- ---- the own page -------------------------------------------------------------------------------------------------
create temp table mine on commit drop as select pg_temp.rec('u-parent', 'select public.donation_my() r') as r;
select is(tests.keys((select r from mine)), array['campaignConsent','count','history','limits','monthly','paymentProvider','preferences','totalCents'], 'own page shape');
select is((select (r -> 'monthly' ->> 'amountCents')::int from mine), 1500, 'the active monthly donation is shown');
select is((select (r ->> 'totalCents')::int from mine), 3000, 'the own total');
select is((select r -> 'history' -> 0 ->> 'receivedOn' from mine), '2027-03-10', 'history is newest first');
select is(pg_temp.rec('u-member', 'select public.donation_my() r') -> 'monthly', 'null'::jsonb, 'another account sees nothing of it');
select is((pg_temp.rec('u-member', 'select public.donation_my() r') ->> 'count')::int, 1, 'and only its own history');

-- ---- cancelling ---------------------------------------------------------------------------------------------------
create temp table sub on commit drop as select id from public.donation_subscriptions where provider_subscription_id = 'sub_test_1';
select ok(tests.throws_code('u-member', 'select public.donation_cancel_target(' || quote_literal((select id from sub)) || ')', 'PT404'),
  'another account cannot cancel it');
select is(pg_temp.rec('u-parent', 'select public.donation_cancel_target(' || quote_literal((select id from sub)) || ') r') ->> 'providerSubscriptionId',
  'sub_test_1', 'the donor reads the provider id to cancel');
select is(public.service_donation_subscription_cancel((select id from sub), tests.uid('u-parent')) ->> 'state', 'cancelled', 'cancelled by the donor');
select is((select cancelled_by from public.donation_subscriptions where id = (select id from sub)), 'donor', 'the donor stopped it');
select is(public.service_donation_provider_event('evt_m_del', 'customer.subscription.deleted', null, 'sub_test_1', null, null, null, null) ->> 'reason',
  'already_cancelled', 'the provider''s confirmation changes nothing more');

-- ---- the totals report -------------------------------------------------------------------------------------------
select ok(tests.throws_code('u-member', 'select public.donation_report()', 'PT403'), 'a member cannot read the totals');
select ok(tests.throws_code('u-treasurer', 'select public.donation_report()', 'PT403'), 'nor a chapter treasurer');
create temp table rep on commit drop as select pg_temp.rec('x-nat-officer', 'select public.donation_report() r') as r;
select is(tests.keys((select r from rep)), array['activeMonthly','from','months','named','to','totals'], 'report shape');
select is((select r -> 'totals' from rep),
  '{"donors": 2, "oneOffCents": 5000, "oneOffCount": 1, "monthlyCents": 3000, "monthlyCount": 2, "transferCents": 0, "transferCount": 0}'::jsonb,
  'totals by kind, with the number of donors');
-- nobody chose to be named here
select is((select r -> 'months' -> 0 from rep), '{"month": "2027-03-01", "oneOffCents": 0, "oneOffCount": 0, "monthlyCents": 1500, "monthlyCount": 1}'::jsonb,
  'per month, newest first');

select * from finish();
rollback;
