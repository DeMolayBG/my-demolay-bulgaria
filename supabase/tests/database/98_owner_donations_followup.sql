-- Donations follow-up (owner, 2026-12-29): the donor's choices (named, receipts), bank transfers recorded by the national
-- recorders, the thank-you notification, and the fundraising-contact consent with its campaign list behind the switch.
begin;
select plan(66);
select tests.set_now('2027-02-10T09:00:00Z');

create function pg_temp.rec(p text, q text) returns jsonb language sql as $$ select tests.rows_as(p, q) -> 0 -> 'r' $$;

-- ---- 1. the donor's choices --------------------------------------------------------------------------------------------
select is(pg_temp.rec('x-adult-member', 'select public.donation_my() r') -> 'preferences',
  '{"showName": false, "wantsReceipt": false}'::jsonb, 'by default a donor is not named and gets no receipts');
select is(pg_temp.rec('x-adult-member', 'select public.donation_preferences_set(true, true) r'),
  '{"showName": true, "wantsReceipt": true}'::jsonb, 'the donor chooses to be named and to get receipts');
select is((select count(*)::int from public.audit_log where action = 'donation.preferences_changed'), 1, 'the change is audited');
select is((select chapter_id from public.audit_log where action = 'donation.preferences_changed'), null::uuid, 'nationally');
select lives_ok($$ select tests.rows_as('x-adult-member', 'select public.donation_preferences_set(true, true) r') $$, 'the same choice again');
select is((select count(*)::int from public.audit_log where action = 'donation.preferences_changed'), 1, 'writes nothing');
select lives_ok($$ select tests.rows_as('u-member', 'select public.donation_preferences_set(false, false) r') $$,
  'choosing the defaults without a row');
select is((select count(*)::int from public.donation_preferences where user_id = tests.uid('u-member')), 0, 'writes nothing either');
select ok(tests.throws_code('u-member', 'select public.donation_preferences_set(null, true)', 'PT422'), 'both choices are needed');
select ok(not has_function_privilege('anon', 'public.donation_preferences_set(boolean, boolean, uuid)', 'execute'), 'anon cannot choose');
select ok(not has_table_privilege('authenticated', 'public.donation_preferences', 'select'), 'the table is not readable');

-- ---- a card gift of a donor who wants receipts: receipt, thanks, e-mail ----------------------------------------------
create temp table g1 on commit drop as select pg_temp.rec('x-adult-member', 'select public.donation_checkout_prepare(''one_off'', 2500) r') as r;
select public.service_donation_session_attach((select (r ->> 'sessionId')::uuid from g1), 'cs_fu_1');
select is(public.service_donation_provider_event('evt_fu_1', 'checkout.session.completed', 'cs_fu_1', null, null, 2500, 'EUR', 'pi_fu_1') ->> 'state',
  'applied', 'the gift is paid');
create temp table pay1 on commit drop as select id from public.donation_payments where provider_ref = 'pi_fu_1';
select matches((select number from public.donation_receipts where payment_id = (select id from pay1)), '^DM-D-2027-[0-9]{6}$',
  'a numbered receipt of its own series is issued');
select is((select count(*)::int from public.audit_log where action = 'donation.receipt_issued' and entity_id = (select id::text from pay1)), 1,
  'the receipt is audited');
select is((select title ->> 'key' from public.notifications where user_id = tests.uid('x-adult-member') and dedupe_key = 'donation:payment:' || (select id from pay1)),
  'donationsDb.notifications.thanksReceipt.title', 'the donor is thanked, with the receipt');
select is((select link ->> 'to' from public.notifications where dedupe_key = 'donation:payment:' || (select id from pay1)),
  '/donate/receipt/' || (select id from pay1), 'the thanks opens the receipt');
select is((select count(*)::int from public.email_outbox where user_id = tests.uid('x-adult-member') and key = 'donationsDb.notifications.thanksReceipt'), 1,
  'one e-mail with the receipt');

-- the donor reads it; nobody else does
create temp table rc on commit drop as select pg_temp.rec('x-adult-member', 'select public.donation_receipt_get(' || quote_literal((select id from pay1)) || ') r') as r;
select is(tests.keys((select r from rc)),
  array['amountCents','chapterName','currency','issuedAt','kind','method','number','payer','paymentId','receivedOn','reference'], 'receipt shape');
select is((select r ->> 'method' from rc), 'card', 'paid by card');
select ok(tests.throws_code('x-nat-officer', 'select public.donation_receipt_get(' || quote_literal((select id from pay1)) || ')', 'PT404'),
  'the treasurer does not read a donor''s receipt');

-- ---- a card gift without a receipt; the donor asks for one later ------------------------------------------------------
create temp table g2 on commit drop as select pg_temp.rec('u-member', 'select public.donation_checkout_prepare(''one_off'', 1000) r') as r;
select public.service_donation_session_attach((select (r ->> 'sessionId')::uuid from g2), 'cs_fu_2');
select public.service_donation_provider_event('evt_fu_2', 'checkout.session.completed', 'cs_fu_2', null, null, 1000, 'EUR', 'pi_fu_2');
create temp table pay2 on commit drop as select id from public.donation_payments where provider_ref = 'pi_fu_2';
select is((select count(*)::int from public.donation_receipts where payment_id = (select id from pay2)), 0, 'no receipt unless wanted');
select is((select title ->> 'key' from public.notifications where dedupe_key = 'donation:payment:' || (select id from pay2)),
  'donationsDb.notifications.thanks.title', 'a member is thanked (ти)');
select ok(tests.throws_code('u-member', 'select public.donation_receipt_get(' || quote_literal((select id from pay2)) || ')', 'PT404'),
  'no receipt to read yet');
select ok(tests.throws_code('u-parent', 'select public.donation_receipt_issue(' || quote_literal((select id from pay2)) || ')', 'PT404'),
  'nobody else asks for it');
create temp table iss on commit drop as select pg_temp.rec('u-member', 'select public.donation_receipt_issue(' || quote_literal((select id from pay2)) || ') r') as r;
select matches((select r ->> 'number' from iss), '^DM-D-2027-[0-9]{6}$', 'the donor asks for the receipt later');
select is(pg_temp.rec('u-member', 'select public.donation_receipt_issue(' || quote_literal((select id from pay2)) || ') r') ->> 'number',
  (select r ->> 'number' from iss), 'asking again gives the same receipt');
select is((select r -> 'history' -> 0 ->> 'receiptNumber' from (select pg_temp.rec('u-member', 'select public.donation_my() r') r) x),
  (select r ->> 'number' from iss), 'the history shows the receipt number');

-- ---- 2. bank transfers --------------------------------------------------------------------------------------------------
select ok(tests.throws_code('u-treasurer', 'select public.donation_donor_search(''Park'')', 'PT403'),
  'a chapter treasurer does not record donations');
select ok(tests.throws_code('x-nat-officer', 'select public.donation_donor_search(''Park'')', 'PT403'),
  'nor a national reader without payment.record');
create temp table found on commit drop as
  select pg_temp.rec('u-admin', 'select public.donation_donor_search(' || quote_literal((select display_name_en from public.members where user_id = tests.uid('u-parent'))) || ') r') as r;
select ok((select r @> pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('userId', tests.uid('u-parent'))) from found),
  'the national recorder finds a donor by name');
select ok((select not (r::text ilike '%@%') from found), 'without an e-mail address');
select is(pg_temp.rec('u-admin', 'select public.donation_donor_search(''%'') r'), '[]'::jsonb, 'a query under two characters finds nothing');

select ok(tests.throws_code('u-admin', format('select public.donation_transfer_record(%L, 0, %L, %L)', tests.uid('u-parent'), '2027-02-01', 'BANK-1'),
  'PT422', 'donationsDb.errors.transferAmount'), 'an amount is needed');
select ok(tests.throws_code('u-admin', format('select public.donation_transfer_record(%L, 1250, %L, %L)', tests.uid('u-parent'), '2027-02-11', 'BANK-1'),
  'PT422', 'donationsDb.errors.transferDate'), 'not in the future');
select ok(tests.throws_code('u-admin', format('select public.donation_transfer_record(%L, 1250, %L, %L)', tests.uid('u-parent'), '2027-02-01', '  '),
  'PT422', 'donationsDb.errors.transferReference'), 'a bank reference is needed');
select ok(tests.throws_code('u-treasurer', format('select public.donation_transfer_record(%L, 1250, %L, %L)', tests.uid('u-parent'), '2027-02-01', 'BANK-1'),
  'PT403'), 'a chapter treasurer cannot record it');

create temp table tr on commit drop as
  select pg_temp.rec('u-admin', format('select public.donation_transfer_record(%L, 1250, %L, %L) r', tests.uid('u-parent'), '2027-02-01', 'BANK-1')) as r;
select is((select r ->> 'method' from tr), 'bank_transfer', 'the national recorder books the transfer');
select is((select count(*)::int from public.audit_log where action = 'donation.transfer_recorded' and actor_id = tests.uid('u-admin')
            and subject_user_id = tests.uid('u-parent')), 1, 'audited, with the donor as the subject');
select ok(not exists (select 1 from public.audit_log where action = 'donation.transfer_recorded' and metadata::text ilike '%BANK-1%'),
  'the audit row carries no reference text');
select ok(tests.throws_code('u-admin', format('select public.donation_transfer_record(%L, 1250, %L, %L)', tests.uid('u-parent'), '2027-02-01', 'bank-1'),
  'PT409', 'donationsDb.errors.transferReferenceUsed'), 'the same reference is never booked twice');
create temp table pmine on commit drop as select pg_temp.rec('u-parent', 'select public.donation_my() r') as r;
select is((select r -> 'history' -> 0 ->> 'method' from pmine), 'bank_transfer', 'the transfer is in the donor''s history');
select is((select (r ->> 'totalCents')::int from pmine), 1250, 'and counts in the donor''s total');
select is((select title ->> 'key' from public.notifications where user_id = tests.uid('u-parent') and dedupe_key = 'donation:payment:' || (select r ->> 'id' from tr)),
  'donationsDb.notifications.thanksParent.title', 'a parent is thanked (вие)');

-- ---- the totals and the named donors -------------------------------------------------------------------------------------
create temp table rep on commit drop as select pg_temp.rec('x-nat-officer', 'select public.donation_report() r') as r;
select is((select (r -> 'totals' ->> 'transferCents')::int from rep), 1250, 'the transfer counts in the totals');
select is((select (r -> 'totals' ->> 'donors')::int from rep), 3, 'three donors in all');
select is((select jsonb_array_length(r -> 'named') from rep), 1, 'only the donor who chose it is named');
select is((select r -> 'named' -> 0 ->> 'userId' from rep), tests.uid('x-adult-member')::text, 'by account');
select is((select (r -> 'named' -> 0 ->> 'totalCents')::int from rep), 2500, 'with the gifts of the range');

-- ---- 4. the fundraising-contact consent and the campaign list -----------------------------------------------------------
select ok(tests.throws_code('x-adult-member', 'select public.donation_campaign_consent_set(true)', 'PT409', 'donationsDb.errors.campaignsOff'),
  'no consent is collected while the switch is off');
select ok(tests.throws_code('x-nat-officer', 'select public.donation_campaigns_set_enabled(true)', 'PT403'), 'only a system administrator switches it');
select is(pg_temp.rec('u-admin', 'select public.donation_campaigns_set_enabled(true) r') ->> 'enabled', 'true', 'the sysadmin turns it on');
select ok(tests.throws_code('u-s08', 'select public.donation_campaign_consent_set(true)', 'PT403', 'donationsDb.errors.consentAdultsOnly'),
  'a minor can never give the consent');
select is(pg_temp.rec('x-adult-member', 'select public.donation_campaign_consent_set(true) r') ->> 'granted', 'true', 'an adult gives it');
select is(pg_temp.rec('u-parent', 'select public.donation_campaign_consent_set(true) r') ->> 'version', '2026-12', 'a parent gives it, with the version');
select is((select count(*)::int from public.audit_log where action = 'donation.campaign_consent_changed'), 2, 'each consent is audited');

create temp table camp on commit drop as select pg_temp.rec('x-nat-officer', 'select public.donation_campaign_list() r') as r;
select is((select jsonb_array_length(r -> 'rows') from camp), 2, 'the list holds the two consenting accounts');
select is(tests.keys((select r -> 'rows' -> 0 from camp)),
  array['chapterId','chapterName','consentAt','consentVersion','count','email','firstOn','lastOn','memberType','monthlyActive','name','totalCents','userId'],
  'campaign row shape');
select is(jsonb_array_length(pg_temp.rec('x-nat-officer', 'select public.donation_campaign_list(''{"minTotalCents": 2000}'') r') -> 'rows'), 1,
  'filtered by the amount given');

select is(jsonb_array_length(pg_temp.rec('x-nat-officer', 'select public.donation_campaign_export(''{"giving": "all"}'') r') -> 'rows'), 2,
  'the export gives the same rows');
select is((select (metadata ->> 'rows')::int from public.audit_log where action = 'donation.campaign_exported'), 2,
  'the export is audited with the row count');

-- withdrawal is always possible and takes the account off the list
select is(pg_temp.rec('u-parent', 'select public.donation_campaign_consent_set(false) r') ->> 'granted', 'false', 'the parent withdraws it');
select is(jsonb_array_length(pg_temp.rec('x-nat-officer', 'select public.donation_campaign_list() r') -> 'rows'), 1, 'and is off the list');
select is(pg_temp.rec('u-admin', 'select public.donation_campaigns_set_enabled(false) r') ->> 'enabled', 'false', 'the switch is turned off');
select is(pg_temp.rec('x-adult-member', 'select public.donation_campaign_consent_set(false) r') ->> 'granted', 'false', 'withdrawn while the switch is off');
select is(pg_temp.rec('x-nat-officer', 'select public.donation_campaign_list() r'), '{"enabled": false, "rows": []}'::jsonb,
  'the list is closed while the switch is off');
select ok(tests.throws_code('x-nat-officer', 'select public.donation_campaign_export()', 'PT409', 'donationsDb.errors.campaignsOff'),
  'and cannot be exported');

select * from finish();
rollback;
