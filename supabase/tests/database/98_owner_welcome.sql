-- Owner follow-ups 2026-12-28, item 1: the welcome page texts. Every active person reads them, system
-- administrators (help.manage) write one audience and language at a time, '' restores the default, the audit row
-- names the variant and never the text, and 'welcome' is a tour key so the page is acknowledged once per account.
begin;
select plan(16);
select tests.set_now('2026-12-28 09:00:00+00');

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

select is(pg_temp.call('u-parent', 'public.welcome_texts()') #> '{member,bg}',
  '{"whatsNew": "", "rules": "", "advice": "", "requests": ""}'::jsonb, 'nothing is stored at first (the app shows its defaults)');
select is((select array_agg(k order by k) from jsonb_object_keys(pg_temp.call('u-member', 'public.welcome_texts()')) k),
  array['member', 'parent'], 'both audiences are returned');
select ok(tests.throws_code('anon', 'select public.welcome_texts()', '42501'), 'anon cannot read the texts');
select ok(tests.throws_code('x-locked-suspended', 'select public.welcome_texts()', 'PT403'), 'a suspended account is refused');

select is(pg_temp.err('u-officer', $$select public.set_welcome_texts('member', 'bg', '{"whatsNew":"x","rules":"","advice":"","requests":""}')$$),
  'PT403|faqDb.errors.forbidden', 'a chapter officer cannot write them');
select is(pg_temp.err('u-admin', $$select public.set_welcome_texts('guest', 'bg', '{"whatsNew":"x","rules":"","advice":"","requests":""}')$$),
  'PT422|faqDb.errors.invalidInput', 'an unknown audience is refused');
select is(pg_temp.err('u-admin', $$select public.set_welcome_texts('member', 'de', '{"whatsNew":"x","rules":"","advice":"","requests":""}')$$),
  'PT422|faqDb.errors.invalidInput', 'an unknown language is refused');
select is(pg_temp.err('u-admin', $$select public.set_welcome_texts('member', 'bg', '{"whatsNew":"x"}')$$),
  'PT422|faqDb.errors.invalidInput', 'all four sections are required');
select is(pg_temp.err('u-admin', format($$select public.set_welcome_texts('member', 'bg', %L)$$,
  jsonb_build_object('whatsNew', repeat('x', 2001), 'rules', '', 'advice', '', 'requests', ''))),
  'PT422|faqDb.errors.invalidInput', 'a section over 2000 characters is refused');

select is(pg_temp.call('u-admin', $$public.set_welcome_texts('parent', 'bg', '{"whatsNew":"  Ново за вас.  ","rules":"","advice":"","requests":""}')$$) #>> '{parent,bg,whatsNew}',
  'Ново за вас.', 'a system administrator stores a trimmed text');
select is(pg_temp.call('u-parent', 'public.welcome_texts()') #>> '{parent,bg,whatsNew}', 'Ново за вас.', 'a parent reads it');
select is((select l.metadata from public.audit_log l where l.seq > (select seq from audit_mark) and l.action = 'setting.changed'),
  '{"key": "welcome", "lang": "bg", "audience": "parent"}'::jsonb, 'the audit row names the variant, never the text');
select pg_temp.call('u-admin', $$public.set_welcome_texts('parent', 'bg', '{"whatsNew":"","rules":"","advice":"","requests":""}')$$);
select is((select count(*)::int from app.settings where key like 'welcome_%'), 0, 'an empty section stores nothing (back to the default)');

select ok('welcome' = any (internal.tour_keys()), 'welcome is a tour key');
select is(pg_temp.call('u-s01', 'public.tours_mark_seen(array[''welcome'', ''install''])'), '["install", "welcome"]'::jsonb,
  'the welcome page and the install guide are acknowledged through the tour keys');
select is(internal.audit_verify(), null, 'the audit chain is intact');

select * from finish();
rollback;
