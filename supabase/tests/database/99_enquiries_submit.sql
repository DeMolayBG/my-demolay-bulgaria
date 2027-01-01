-- M5.1: the public submission (service_enquiry_submit): every rule of the contract, the limits, the repeat rule and the
-- privileges. Fictional data only; everything rolls back.
begin;
select plan(56);
select tests.set_now('2027-01-10 10:00:00+00');
delete from public.enquiries;

-- A valid enquiry (a young man of 14 to 17 for chapter 1), merged with the overrides; a null override removes the key.
create function pg_temp.input(p jsonb default '{}') returns jsonb language sql as $$
  select coalesce(jsonb_object_agg(e.key, e.value) filter (where jsonb_typeof(e.value) <> 'null'), '{}'::jsonb)
    from jsonb_each(jsonb_build_object(
      'enquirer', 'young_man', 'ageBand', '14_17', 'chapterId', 'c0a00000-0000-4000-8000-000000000001',
      'firstName', 'Ivan', 'lastName', 'Testov', 'email', 'ivan.testov@example.org', 'message', 'Hello.',
      'locale', 'en', 'privacyAccepted', true) || p) e
$$;

-- 'ok' with the answer checked, or the SQLSTATE and the field errors (else the message).
create function pg_temp.submit(p jsonb, h text default repeat('a', 64)) returns text language plpgsql as $$
declare
  v_state text;
  v_msg text;
  v_detail text;
  v_out jsonb;
begin
  perform tests.as_persona('service');
  begin
    v_out := public.service_enquiry_submit(p, h);
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_detail = pg_exception_detail;
    perform tests.reset();
    return v_state || ' ' || case when v_state = 'PT422' and v_detail not in ('', '{}')
                                  then (select string_agg(key || ':' || replace(value, 'enquiriesDb.errors.', ''), ',' order by key)
                                          from jsonb_each_text(v_detail::jsonb))
                                  else v_msg end;
  end;
  perform tests.reset();
  return case when v_out = '{"received": true}'::jsonb then 'ok' else v_out::text end;
end $$;

create function pg_temp.hash(n int) returns text language sql as $$ select encode(sha256(n::text::bytea), 'hex') $$;
-- The same enquiry with a new e-mail and address hash each time.
create function pg_temp.fresh(n int, p jsonb default '{}') returns text language sql as $$
  select pg_temp.submit(pg_temp.input(jsonb_build_object('email', 'f' || n || '@example.org') || p), pg_temp.hash(n))
$$;
create function pg_temp.rows() returns int language sql as $$ select count(*)::int from public.enquiries $$;

-- Privileges ------------------------------------------------------------------------------------------------------
select ok(not has_table_privilege('anon', 'public.enquiries', 'select,insert,update,delete')
          and not has_table_privilege('authenticated', 'public.enquiries', 'select,insert,update,delete')
          and not has_table_privilege('service_role', 'public.enquiries', 'select,insert,update,delete'),
  'no grant on enquiries to anyone');
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.enquiries'::regclass), 'RLS enabled and forced');
select is_empty($$ select policyname from pg_policies where tablename = 'enquiries' $$, 'and no policy');
select ok(tests.throws_code('u-admin', 'select * from public.enquiries', '42501')
          and tests.throws_code('anon', 'select * from public.enquiries', '42501'), 'neither authenticated nor anon read the table');
select ok(not has_function_privilege('anon', 'public.service_enquiry_submit(jsonb, text)', 'execute')
          and not has_function_privilege('authenticated', 'public.service_enquiry_submit(jsonb, text)', 'execute')
          and has_function_privilege('service_role', 'public.service_enquiry_submit(jsonb, text)', 'execute'),
  'service_enquiry_submit is for the service role only');
select ok(not has_function_privilege('authenticated', 'public.service_enquiries_daily()', 'execute')
          and not has_function_privilege('anon', 'public.service_enquiries_daily()', 'execute')
          and has_function_privilege('service_role', 'public.service_enquiries_daily()', 'execute'),
  'service_enquiries_daily is for the service role only');
select is_empty($$ select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'internal') and (p.proname like 'enquiry\_%' or p.proname like '%enquir%')
     and (has_function_privilege('anon', p.oid, 'execute')
          or (n.nspname = 'internal' and has_function_privilege('authenticated', p.oid, 'execute'))
          or not coalesce(array_to_string(p.proconfig, ',') like '%search_path=""%', false)) $$,
  'no enquiry function is open to anon or (internal) to authenticated, and all pin the search_path');
select is((select count(*)::int from app.audit_actions where code like 'enquiry.%'), 4, 'the four audit codes are registered');
select is((select count(*)::int from app.usage_features where route_id in ('enquiries', 'enquiryDetail')), 2, 'the two route ids are usage features');

-- The contract ----------------------------------------------------------------------------------------------------
select is(pg_temp.submit(pg_temp.input()), 'ok', 'a valid enquiry is received');
select is((select (e.status, e.age_band, e.chapter_id::text, e.email::text, e.locale, e.purge_after = e.created_at + interval '12 months',
                   e.privacy_accepted_at is not null)::text from public.enquiries e),
  '(new,14_17,c0a00000-0000-4000-8000-000000000001,ivan.testov@example.org,en,t,t)', 'it is saved as new, with a purge date 12 months on');
select is(pg_temp.submit(pg_temp.input('{"extra":"x"}')), 'PT422 enquiriesDb.errors.invalidInput', 'an unknown key is refused');
select is(pg_temp.submit(pg_temp.input('{"firstName":5}')), 'PT422 enquiriesDb.errors.invalidInput', 'a non-string value is refused');
select is(pg_temp.submit(pg_temp.input('{"privacyAccepted":"true"}')), 'PT422 enquiriesDb.errors.invalidInput', 'privacyAccepted must be a boolean');
select is(pg_temp.submit('[]'::jsonb), 'PT422 enquiriesDb.errors.invalidInput', 'an array is refused');
select is(pg_temp.submit(pg_temp.input(), 'not-a-hash'), 'PT422 enquiriesDb.errors.invalidInput', 'the address hash is required');
select is(pg_temp.fresh(1, '{"enquirer":"teacher","ageBand":null}'), 'PT422 enquirer:invalidInput', 'an unknown enquirer');
select is(pg_temp.fresh(2, '{"ageBand":null}'), 'PT422 ageBand:ageBandRequired', 'a young man needs an age band');
select is(pg_temp.fresh(3, '{"ageBand":"22_30"}'), 'PT422 ageBand:ageBandRequired', 'a known one');
select is(pg_temp.fresh(4, '{"enquirer":"parent"}'), 'PT422 ageBand:ageBandRefused', 'a parent gives no age band');
select is(pg_temp.fresh(5, '{"ageBand":"12_13"}'), 'PT422 parentEmail:parentRequired', '12 or 13 without a parent''s contact is refused');
select is(pg_temp.fresh(6, '{"ageBand":"12_13","parentEmail":"  "}'), 'PT422 parentEmail:parentRequired', 'a blank one does not count');
select is(pg_temp.fresh(7, '{"ageBand":"12_13","parentEmail":"mum@example.org"}'), 'ok', '12 or 13 with a parent''s e-mail');
select is(pg_temp.fresh(8, '{"ageBand":"12_13","parentPhone":"+359 000 000 111"}'), 'ok', 'or a parent''s phone');
select is(pg_temp.fresh(9, '{"parentEmail":"mum@example.org"}'), 'PT422 parentEmail:parentRefused', 'a parent''s contact is refused at 14 to 17');
select is(pg_temp.fresh(10, '{"enquirer":"parent","ageBand":null,"parentPhone":"+359000000111"}'), 'PT422 parentPhone:parentRefused', 'and for a parent');
select is(pg_temp.fresh(11, '{"ageBand":"12_13","parentEmail":"nope","parentPhone":"abc"}'),
  'PT422 parentEmail:emailInvalid,parentPhone:phoneInvalid', 'a parent''s contact is checked');
select is(pg_temp.fresh(12, '{"chapterId":""}'), 'ok', 'an empty chapter is "I''m not sure"');
select is(pg_temp.fresh(13, '{"chapterId":"not-a-uuid"}'), 'PT422 chapterId:chapterInvalid', 'a chapter must be an id');
select is(pg_temp.fresh(14, '{"chapterId":"c0a00000-0000-4000-8000-0000000000ff"}'), 'PT422 chapterId:chapterInvalid', 'of an existing chapter');
select is(pg_temp.submit(pg_temp.input(jsonb_build_object('chapterId',
      (select id from public.chapters where kind <> 'chapter' order by id limit 1), 'email', 'n@example.org')), pg_temp.hash(15)),
  'PT422 chapterId:chapterInvalid', 'never a national placeholder');
select is(pg_temp.fresh(16, '{"firstName":"  "}'), 'PT422 firstName:nameRequired', 'the first name is required');
select is(pg_temp.fresh(17, jsonb_build_object('firstName', repeat('a', 81), 'lastName', repeat('b', 81), 'message', repeat('c', 1001))),
  'PT422 firstName:tooLong,lastName:tooLong,message:tooLong', 'the sizes are bounded');
select is(pg_temp.fresh(18, jsonb_build_object('firstName', repeat('я', 80), 'lastName', repeat('b', 80), 'message', repeat('c', 1000))),
  'ok', 'at the limits they pass');
select is(pg_temp.submit(pg_temp.input('{"email":null}'), pg_temp.hash(19)), 'PT422 email:contactRequired', 'one way to reach the person');
select is(pg_temp.submit(pg_temp.input('{"email":null,"phone":"+359 000 000 222","message":null,"lastName":null}'), pg_temp.hash(20)), 'ok',
  'a phone alone is enough; the last name and message are optional');
select is(pg_temp.fresh(21, '{"email":"a@b","phone":"12"}'), 'PT422 email:emailInvalid,phone:phoneInvalid', 'contacts are checked');
select is(pg_temp.fresh(22, '{"locale":"de"}'), 'PT422 locale:invalidInput', 'bg or en');
select is(pg_temp.fresh(23, '{"privacyAccepted":false}'), 'PT422 privacyAccepted:privacyRequired', 'the privacy box is required');

-- The repeat rule -------------------------------------------------------------------------------------------------
delete from public.enquiries;
delete from public.notifications;
select is(pg_temp.submit(pg_temp.input('{"phone":"+359 000 000 333"}'), pg_temp.hash(30)), 'ok', 'a first enquiry');
create temp table told on commit drop as select count(*)::int as n from public.notifications;
select is(pg_temp.submit(pg_temp.input('{"email":"IVAN.testov@example.org"}'), pg_temp.hash(31)), 'ok',
  'the same e-mail again gets the same answer');
select is(pg_temp.submit(pg_temp.input('{"email":null,"phone":"+359000000333"}'), pg_temp.hash(32)), 'ok', 'and so does the same phone');
select is(array[pg_temp.rows(), (select count(*)::int from public.notifications)], array[1, (select n from told)],
  'with no second row and no second notification');
select is(pg_temp.submit(pg_temp.input('{"chapterId":"c0a00000-0000-4000-8000-000000000002"}'), pg_temp.hash(33)) || ' ' || pg_temp.rows(),
  'ok 2', 'another chapter is not a repeat');
-- anything new is stored and told: /privacy asks for deletion through this form, with the same contact
select is(pg_temp.submit(pg_temp.input('{"message":"Please delete my data."}'), pg_temp.hash(35)) || ' ' || pg_temp.rows(),
  'ok 3', 'a different message within 24 hours is stored');
select ok((select count(*) from public.notifications) > (select n from told)
          and exists (select 1 from public.enquiries where message = 'Please delete my data.'),
  'and the chapter is told');
select is(pg_temp.submit(pg_temp.input('{"phone":"+359 000 000 444"}'), pg_temp.hash(36)) || ' ' || pg_temp.rows(),
  'ok 4', 'so is a new contact');
select tests.set_now('2027-01-11 10:00:01+00');
select is(pg_temp.submit(pg_temp.input(), pg_temp.hash(34)) || ' ' || pg_temp.rows(), 'ok 5', 'nor is one after 24 hours');

-- The limits ------------------------------------------------------------------------------------------------------
select tests.set_now('2027-02-01 08:00:00+00');
delete from public.enquiries;
select is((select string_agg(pg_temp.submit(pg_temp.input(jsonb_build_object('email', 'h' || i || '@example.org')), repeat('b', 64)), ',')
             from generate_series(1, 6) i),
  'ok,ok,ok,ok,ok,PT409 enquiriesDb.errors.rateLimited', 'five an hour from one address');
do $$
begin
  for h in 1..3 loop
    perform tests.set_now(timestamptz '2027-02-01 08:00:00+00' + make_interval(hours => h));
    for i in 1..5 loop
      perform pg_temp.submit(pg_temp.input(jsonb_build_object('email', 'd' || h || '-' || i || '@example.org')), repeat('b', 64));
    end loop;
  end loop;
end $$;
select tests.set_now('2027-02-01 13:00:00+00');
select is(pg_temp.submit(pg_temp.input('{"email":"d9@example.org"}'), repeat('b', 64)), 'PT409 enquiriesDb.errors.rateLimited', 'twenty a day');
select is(pg_temp.submit(pg_temp.input('{"email":"d9@example.org"}'), repeat('c', 64)), 'ok', 'another address is not affected');
select is((select count(*)::int from public.rate_limits where key like '%bbbbbbbbbbbbbbbb%'), 0, 'the address hash itself is not stored');

-- 500 new ones at most
delete from public.enquiries;
insert into public.enquiries (enquirer, chapter_id, first_name, email, locale, privacy_accepted_at)
select 'other', null, 'Fill', 'fill' || i || '@example.org', 'en', internal.now() from generate_series(1, 499) i;
select is(pg_temp.fresh(40), 'ok', 'the 500th new enquiry is taken');
select is(pg_temp.fresh(41), 'PT409 enquiriesDb.errors.tooManyOpen', 'the 501st is not');
select is(pg_temp.submit(pg_temp.input('{"email":"f40@example.org"}'), pg_temp.hash(42)), 'ok', 'a repeat still gets the usual answer');
update public.enquiries set status = 'answered' where first_name = 'Fill' and email = 'fill1@example.org';
select is(pg_temp.fresh(43), 'ok', 'an answered one no longer counts');

select * from finish();
rollback;
