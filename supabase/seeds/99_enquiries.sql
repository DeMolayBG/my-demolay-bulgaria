-- Website enquiries (M5.1): fictional rows for the inbox. Only fictional data: example.org addresses and +359 000 000 xxx
-- phones. Inserted directly, so no notification and no audit row is written (other bands count those). The dates are
-- relative to the clock, so that no seeded row is past its purge date.
set local dm.seeding = 'on';

insert into public.enquiries (id, enquirer, age_band, parent_email, parent_phone, chapter_id, first_name, last_name,
                              email, phone, message, locale, privacy_accepted_at, status, answered_at, answered_by,
                              created_at, purge_after)
select v.id::uuid, v.enquirer, v.age_band, v.parent_email, v.parent_phone, v.chapter_id::uuid, v.first_name, v.last_name,
       v.email, v.phone, v.message, v.locale, v.at, v.status,
       case when v.status = 'answered' then v.at + interval '1 day' end,
       case when v.status = 'answered' then tests.uid('u-advisor') end,
       v.at, v.at + interval '12 months'
  from (values
    -- chapter 1, new
    ('e9900000-0000-4000-8000-000000000001', 'young_man', '14_17', null, null, 'c0a00000-0000-4000-8000-000000000001',
     'Kamen', 'Primerov', 'kamen.primerov@example.org', null, 'When do you meet?', 'en', 'new',
     pg_catalog.date_trunc('milliseconds', internal.now() - interval '1 day')),
    -- chapter 1, new, a boy of 12 or 13 with his parent's contact
    ('e9900000-0000-4000-8000-000000000002', 'young_man', '12_13', 'parent.primerova@example.org', '+359 000 000 902',
     'c0a00000-0000-4000-8000-000000000001', 'Боян', null, null, '+359 000 000 901', 'Искам да науча повече.', 'bg', 'new',
     pg_catalog.date_trunc('milliseconds', internal.now() - interval '4 days')),
    -- chapter 1, answered
    ('e9900000-0000-4000-8000-000000000003', 'parent', null, null, null, 'c0a00000-0000-4000-8000-000000000001',
     'Ralitsa', 'Primerova', 'ralitsa.primerova@example.org', '+359 000 000 903', null, 'bg', 'answered',
     pg_catalog.date_trunc('milliseconds', internal.now() - interval '20 days')),
    -- chapter 2, new
    ('e9900000-0000-4000-8000-000000000004', 'organisation', null, null, null, 'c0a00000-0000-4000-8000-000000000002',
     'Vera', 'Primerova', 'vera.primerova@example.org', null, 'We would like to work together.', 'en', 'new',
     pg_catalog.date_trunc('milliseconds', internal.now() - interval '2 days')),
    -- no chapter: national only
    ('e9900000-0000-4000-8000-000000000005', 'other', null, null, null, null,
     'Stoyan', null, null, '+359 000 000 905', null, 'bg', 'new',
     pg_catalog.date_trunc('milliseconds', internal.now() - interval '3 days'))
  ) as v (id, enquirer, age_band, parent_email, parent_phone, chapter_id, first_name, last_name, email, phone, message,
          locale, status, at);

insert into tests.lint_allow (kind, name, domain, reason) values
  ('service_function', 'public.service_enquiry_submit', 'enquiries', 'The public form, through the enquiry-submit edge function.'),
  ('service_function', 'public.service_enquiries_daily', 'enquiries', 'The daily purge and reminder, through the scheduled function.');

insert into tests.audited_rpcs (rpc, action, persona, args) values
  ('enquiry_set_status', 'enquiry.answered', 'u-advisor',
   '{"p_id":"e9900000-0000-4000-8000-000000000001","p_status":"answered"}'),
  ('enquiry_delete', 'enquiry.deleted', 'u-advisor', '{"p_id":"e9900000-0000-4000-8000-000000000002"}');
