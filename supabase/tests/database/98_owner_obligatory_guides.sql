-- Obligatory-day guidance (20260101985100): seven seeded rows in day order, read by every active person, changed by a
-- system administrator only, validated, audited with the day and the office only.
begin;
select plan(13);
select tests.set_now('2026-06-01 09:00:00+00');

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
create function pg_temp.input(office text default 'almoner') returns jsonb language sql as $$
  select jsonb_build_object('officeCode', office,
    'window', jsonb_build_object('bg', ' Целия декември ', 'en', 'All of December'),
    'ideas', jsonb_build_object('bg', jsonb_build_array('Идея едно', ' Идея две '), 'en', jsonb_build_array('Idea one')))
$$;
create temp table audit_mark as select coalesce(max(seq), 0) as seq from public.audit_log;
grant select on audit_mark to public;

select is(jsonb_array_length(pg_temp.call('u-member', 'public.obligatory_day_guides()')), 7, 'a member reads the seven days');
select is((select array_agg(x ->> 'day') from jsonb_array_elements(pg_temp.call('u-parent', 'public.obligatory_day_guides()')) x),
  array['frank_land', 'comfort', 'patriots', 'devotional', 'educational', 'parents', 'government'], 'a parent too, in the order of the days');
select is(pg_temp.call('u-member', 'public.obligatory_day_guides()') -> 1 ->> 'officeCode', 'almoner', 'the Almoner leads the comfort day');
select is(pg_temp.err('anon', 'select public.obligatory_day_guides()'), '42501|permission denied for function obligatory_day_guides', 'anon reads nothing');
select is(pg_temp.err('x-locked-suspended', 'select public.obligatory_day_guides()'), 'PT403|dbCore.errors.forbidden', 'a suspended account reads nothing');

select is(pg_temp.err('u-advisor', format('select public.set_obligatory_day_guide(%L, %L)', 'comfort', pg_temp.input())),
  'PT403|dbCore.errors.forbidden', 'a Chairman cannot change the guidance');
select is(pg_temp.err('x-nat-officer', format('select public.set_obligatory_day_guide(%L, %L)', 'comfort', pg_temp.input())),
  'PT403|dbCore.errors.forbidden', 'nor a national officer');
select is(pg_temp.err('u-admin', format('select public.set_obligatory_day_guide(%L, %L)', 'comfort', pg_temp.input('nat_mc'))),
  'PT422|dbCore.errors.invalidInput', 'the office must be a chapter office or the Chairman');
select is(pg_temp.err('u-admin', format('select public.set_obligatory_day_guide(%L, %L)', 'comfort',
    pg_temp.input() || jsonb_build_object('ideas', jsonb_build_object('bg', '[]'::jsonb, 'en', jsonb_build_array('x'))))),
  'PT422|dbCore.errors.invalidInput', 'at least one idea per language');
select is(pg_temp.err('u-admin', format('select public.set_obligatory_day_guide(%L, %L)', 'unknown', pg_temp.input())),
  'PT404|dbCore.errors.notFound', 'an unknown day');

select is(pg_temp.call('u-admin', format('public.set_obligatory_day_guide(%L, %L)', 'comfort', pg_temp.input('chaplain'))) -> 1,
  jsonb_build_object('day', 'comfort', 'officeCode', 'chaplain', 'window', jsonb_build_object('bg', 'Целия декември', 'en', 'All of December'),
    'ideas', jsonb_build_object('bg', jsonb_build_array('Идея едно', 'Идея две'), 'en', jsonb_build_array('Idea one')),
    'updatedAt', '2026-06-01T09:00:00.000Z'), 'the system administrator changes a day; the text is trimmed');
select is((select count(*)::int from public.audit_log l where l.seq > (select seq from audit_mark) and l.action = 'obligatory_day.guide_changed'), 1, 'one audit row');
select is((select metadata from public.audit_log l where l.seq > (select seq from audit_mark) and l.action = 'obligatory_day.guide_changed'),
  '{"day": "comfort", "officeCode": "chaplain"}'::jsonb, 'with the day and the office, never the text');

select * from finish();
rollback;
