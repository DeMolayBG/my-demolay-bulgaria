-- Owner decision 2027-01-02 (20260101985610): ten sign-up starts an hour from one address (members signing up together
-- on one hotspot or mobile network); six an hour per e-mail and per phone stay. Fictional subjects only.
begin;
select plan(6);
select tests.set_now('2026-06-01T00:00:00Z');

create function pg_temp.pl(over jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('memberType', 'active', 'firstName', 'Test', 'lastName', 'Applicant', 'birthDate', '2009-03-03',
    'chapterId', 'c0a00000-0000-4000-8000-000000000001', 'demId', 'DEM-T-0001', 'email', 'applicant@example.org', 'phone', '+359000000911',
    'password', 'Str0ng!Passw0rd', 'consents', jsonb_build_object('privacy', true, 'terms', true, 'photo', true),
    'consentVersions', jsonb_build_object('privacy', '2027-01', 'terms', '2027-01', 'photo', '2027-01')) || over
$$;
-- 'ok' or 'SQLSTATE:message' of one start, as the signup function (service_role) calls it
create function pg_temp.start(pl jsonb, ip text) returns text language plpgsql as $$
declare v_state text; v_msg text;
begin
  perform tests.as_persona('service');
  begin
    execute format('select public.signup_start(%L::jsonb, %L, %L::bytea, %L::bytea)', pl, ip, '\xe1', '\xb1');
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    perform tests.reset();
    return v_state || ':' || v_msg;
  end;
  perform tests.reset();
  return 'ok';
end $$;
create function pg_temp.person(i int) returns jsonb language sql as $$
  select pg_temp.pl(jsonb_build_object('email', 'ip-limit-' || i || '@example.org', 'phone', '+3590000009' || (50 + i)))
$$;

select is((select count(*)::int from generate_series(1, 10) i where pg_temp.start(pg_temp.person(i), '198.51.100.7') = 'ok'), 10,
  'ten people start a sign-up from one address within an hour');
select is(pg_temp.start(pg_temp.person(11), '198.51.100.7'), 'PT409:accounts.errors.rateLimited', 'the eleventh start from that address is refused');
select is(pg_temp.start(pg_temp.person(12), '198.51.100.8'), 'ok', 'another address is not affected');
select tests.set_now('2026-06-01T01:00:00Z');
select is(pg_temp.start(pg_temp.person(13), '198.51.100.7'), 'ok', 'the next hour the address starts again');

-- six per e-mail and per phone stay (each start from its own address)
select is((select string_agg(pg_temp.start(pg_temp.pl('{"email":"one-email@example.org"}') || jsonb_build_object('phone', '+3590000009' || (70 + i)), '203.0.113.' || i), ',' order by i)
             from generate_series(1, 7) i), 'ok,ok,ok,ok,ok,ok,PT409:accounts.errors.rateLimited', 'the seventh start for one e-mail is refused');
select is((select string_agg(pg_temp.start(pg_temp.pl('{"phone":"+359000000990"}') || jsonb_build_object('email', 'one-phone-' || i || '@example.org'), '203.0.113.' || (20 + i)), ',' order by i)
             from generate_series(1, 7) i), 'ok,ok,ok,ok,ok,ok,PT409:accounts.errors.rateLimited', 'the seventh start for one phone is refused');

select * from finish();
rollback;
