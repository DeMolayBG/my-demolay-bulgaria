-- M2h.3: the support e-mail setting: read by members, written by system administrators only, audited with the
-- key and never the value; an address is checked; an unknown key is refused.
begin;
select plan(9);
select tests.set_now('2026-12-24 09:00:00+00');

create function pg_temp.err(p text, q text) returns text language plpgsql as $$
declare v_state text; v_msg text;
begin
  perform tests.as_persona(p);
  begin
    execute q;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    perform tests.reset();
    return v_state || '|' || v_msg;
  end;
  perform tests.reset();
  return 'no error';
end $$;
create function pg_temp.call(p text, q text) returns jsonb language sql as $$
  select tests.rows_as(p, 'select ' || q || ' as r') -> 0 -> 'r'
$$;
create temp table audit_mark as select coalesce(max(seq), 0) as seq from public.audit_log;

select is(pg_temp.err('u-member', $$select public.set_setting('support_email', 'x@example.org')$$), 'PT403|faqDb.errors.forbidden', 'a member cannot set it');
select is(pg_temp.err('u-admin', $$select public.set_setting('support_email', 'not an address')$$), 'PT422|faqDb.errors.invalidEmail', 'a non-address is refused');
select is(pg_temp.err('u-admin', $$select public.set_setting('no_such_key', 'x')$$), 'PT422|faqDb.errors.invalidInput', 'an unknown key is refused');
select pg_temp.call('u-admin', $$public.set_setting('support_email', 'help@example.org')$$);
select is(pg_temp.call('u-member', 'public.get_support_email()') #>> '{}', 'help@example.org', 'a member reads the address');
select is((select count(*)::int from public.audit_log l where l.seq > (select seq from audit_mark) and l.action = 'setting.changed'), 1, 'the change is audited once');
select is((select l.metadata from public.audit_log l where l.seq > (select seq from audit_mark) and l.action = 'setting.changed'), '{"key": "support_email"}'::jsonb, 'with the key only, never the value');
select pg_temp.call('u-admin', $$public.set_setting('support_email', '')$$);
select is(pg_temp.call('u-member', 'public.get_support_email()') #>> '{}', '', 'an empty value clears it');
select is(left(pg_temp.err('u-admin', 'select count(*) from app.settings'), 5), '42501', 'app.settings is not readable through the API');
select is(internal.audit_verify(), null, 'the audit chain is intact');

select * from finish();
rollback;
