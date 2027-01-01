-- Hardening 2026-12-29: the generic set_setting writes only its own keys. A key with its own writer
-- (europe_coordinator_email, points_enabled, welcome_*) is refused like an unknown key, writes nothing and is not
-- audited; a replayed request id cannot read another key; support_email still works.
begin;
select plan(10);
select tests.set_now('2026-12-29 09:00:00+00');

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

select is(pg_temp.err('u-admin', $$select public.set_setting('europe_coordinator_email', 'not an address')$$),
  'PT422|faqDb.errors.invalidInput', 'the Europe coordinator key is refused (it has its own checked setter)');
select is(pg_temp.err('u-admin', $$select public.set_setting('europe_coordinator_email', 'europe@example.org')$$),
  'PT422|faqDb.errors.invalidInput', 'even with a valid address');
select is(pg_temp.err('u-admin', $$select public.set_setting('points_enabled', 'true')$$),
  'PT422|faqDb.errors.invalidInput', 'points_enabled is refused (points_set_enabled owns it)');
select is(pg_temp.err('u-admin', $$select public.set_setting('welcome_rules_member_en', 'Be kind')$$),
  'PT422|faqDb.errors.invalidInput', 'a welcome text key is refused (set_welcome_texts owns it)');
select is(pg_temp.err('u-admin', $$select public.set_setting(null, 'x')$$), 'PT422|faqDb.errors.invalidInput', 'a null key is refused');
select is((select count(*)::int from app.settings where key in ('europe_coordinator_email', 'points_enabled', 'welcome_rules_member_en')), 0,
  'nothing was written');
select is((select count(*)::int from public.audit_log l where l.seq > (select seq from audit_mark)), 0, 'and nothing audited');

-- the dedicated setter still validates, and a replayed request id of the generic setter cannot read its key
select is(pg_temp.err('u-admin', $$select public.set_europe_coordinator_email('not an address')$$),
  'PT422|validation.invalidEmail', 'the dedicated setter refuses a non-address');
select pg_temp.call('u-admin', $$public.set_europe_coordinator_email('europe@example.org')$$);
select pg_temp.call('u-admin', $$public.set_setting('support_email', 'help@example.org', '00000000-0000-4000-8000-000000985301')$$);
select is(pg_temp.err('u-admin', $$select public.set_setting('europe_coordinator_email', '', '00000000-0000-4000-8000-000000985301')$$),
  'PT422|faqDb.errors.invalidInput', 'a replayed request id with another key is refused, not answered with its value');
select is(pg_temp.call('u-member', 'public.get_support_email()') #>> '{}', 'help@example.org', 'support_email is still written by the generic setter');

select * from finish();
rollback;
