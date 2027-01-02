-- Security review 2027-01-02 (20260101985810): the audit row of a campaign export keeps only the known filter keys,
-- never other keys or text the caller put in the filter.
begin;
select plan(4);
select tests.set_now('2027-02-10T09:00:00Z');

select lives_ok($$ select tests.rows_as('u-admin', 'select public.donation_campaigns_set_enabled(true) r') $$, 'the list is on');
select lives_ok($$ select tests.rows_as('x-nat-officer',
  'select public.donation_campaign_export(''{"giving": "all", "minTotalCents": 100, "note": "Ivan Petrov, +359888000000", "phone": "+359888000000", "lastAfter": "2026-01-01"}'') r') $$,
  'an export with extra keys in its filter');
select is((select metadata -> 'filter' from public.audit_log where action = 'donation.campaign_exported'),
  '{"giving": "all", "lastAfter": "2026-01-01", "minTotalCents": 100}'::jsonb,
  'the audit row keeps the known keys only');
select ok((select metadata::text not ilike '%359888%' and metadata::text not ilike '%Petrov%'
             from public.audit_log where action = 'donation.campaign_exported'),
  'no text from the filter reaches the audit log');

select * from finish();
rollback;
