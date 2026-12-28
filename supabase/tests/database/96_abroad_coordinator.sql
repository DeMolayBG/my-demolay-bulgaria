-- M2g.6 follow-up: the Europe coordinator setting. Empty by default; a system administrator sets and
-- clears it; members and advisors read it; a parent and a non-administrator are refused.
begin;
select plan(10);

create function pg_temp.err(p text, q text) returns text language plpgsql as $$
declare v_state text; v_msg text; v_hint text;
begin
  perform tests.as_persona(p);
  begin
    execute q;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_hint = pg_exception_hint;
    perform tests.reset();
    return v_state || '|' || v_msg || '|' || coalesce(v_hint, '');
  end;
  perform tests.reset();
  return 'no error';
end $$;
create function pg_temp.read(p text) returns text language sql as $$
  select tests.rows_as(p, 'select public.europe_coordinator_email() as r') -> 0 ->> 'r'
$$;

select is(pg_temp.read('u-member'), null, 'the setting is empty by default');
select is(pg_temp.err('u-parent', 'select public.europe_coordinator_email()'), 'PT403|dbCore.errors.forbidden|permission_denied', 'a parent cannot read it');
select is(pg_temp.err('u-advisor', 'select public.set_europe_coordinator_email(''europe@example.org'')'), 'PT403|dbCore.errors.forbidden|permission_denied', 'a Chairman cannot set it');
select is(pg_temp.err('u-admin', 'select public.set_europe_coordinator_email(''not an address'')'), 'PT422|validation.invalidEmail|', 'a malformed address is refused');
select is(tests.rows_as('u-admin', 'select public.set_europe_coordinator_email('' Europe@Example.org '') as r') -> 0 ->> 'r', 'europe@example.org', 'the system administrator sets it (trimmed, lower case)');
select is(pg_temp.read('u-member'), 'europe@example.org', 'a member reads it');
select is(pg_temp.read('u-advisor'), 'europe@example.org', 'an advisor reads it');
select is((select metadata from public.audit_log where action = 'setting.europe_coordinator_set' order by seq desc limit 1), '{"set": true}'::jsonb, 'the audit row records the change, not the address');
select is(tests.rows_as('u-admin', 'select public.set_europe_coordinator_email('''') as r') -> 0 ->> 'r', null, 'an empty value clears it');
select is(pg_temp.read('u-member'), null, 'it reads empty again');

select * from finish();
rollback;
