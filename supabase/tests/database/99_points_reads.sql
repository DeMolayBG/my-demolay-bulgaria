-- M2k.1 brothers' points: who reads what. Open scoring (owner 2026-12-28): every reader of the chapter sees every
-- brother's totals and entries, reasons included; a parent sees his own child's; another chapter, an unlinked parent
-- and a locked account see nothing; the national readers get aggregates without a name. The switch: off by default,
-- every read and write refuses while off; only a sysadmin turns it on. Never-scored: posts, comments, read
-- confirmations, dues, donations and payments have no category and no trigger.
begin;
select plan(40);
select tests.set_now('2026-12-20 10:00:00+00');
alter table public.office_terms disable trigger require_audit;
insert into public.office_terms (id, chapter_id, office_code, user_id, starts_on, ends_on, basis, recorded_by, reason, change_id)
values (tests.uid('t-mc'), 'c0a00000-0000-4000-8000-000000000001', 'mc', tests.uid('u-s01'), '2026-09-01', '2027-08-31',
        'admin', tests.uid('u-admin'), 'Fictional test term', tests.uid('t-mc'));

create function pg_temp.why(p text, q text) returns text language plpgsql as $$
declare
  v_state text; v_hint text; v_msg text;
begin
  perform tests.as_persona(p);
  begin
    execute q;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
    perform tests.reset();
    return case when v_state = 'PT403' then v_hint when v_state like 'PT%' then v_state || ' ' || v_msg else v_state end;
  end;
  perform tests.reset();
  return 'ok';
end $$;
create function pg_temp.call(p text, q text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform tests.as_persona(p);
  execute 'select (' || q || ')::jsonb' into r;
  perform tests.reset();
  return r;
end $$;
create function pg_temp.table_q() returns text language sql as $$ select 'select public.points_chapter_table(''c0a00000-0000-4000-8000-000000000001''::uuid)' $$;
create function pg_temp.person_q(who text) returns text language sql as $$ select format('select public.points_person(%L::uuid)', tests.uid(who)) $$;

-- ---------------------------------------------------------------- the switch
select is(coalesce((select value from app.settings where key = 'points_enabled'), 'false'), 'false', 'the seed keeps the feature off');
select is(pg_temp.why('u-member', pg_temp.table_q()), 'points_disabled', 'while off, the table refuses');
select is(pg_temp.why('u-s01', format('select public.points_record(%L::uuid, %L, %L::date, %L)', tests.uid('u-s09'), 'logistics', '2026-12-10', 'Set up the hall')),
          'points_disabled', 'and recording refuses');
select is(pg_temp.call('u-member', 'select public.points_status()') ->> 'enabled', 'false', 'the status reads off');
select is(pg_temp.why('u-s01', 'select public.points_set_enabled(true)'), 'permission_denied', 'the MC does not switch it on');
select is(pg_temp.why('u-national-officer', 'select public.points_set_enabled(true)'), 'permission_denied', 'nor a national officer');
select is(pg_temp.why('u-admin', 'select public.points_set_enabled(true)'), 'ok', 'a sysadmin switches it on');
select is((select count(*)::int from public.audit_log where action = 'setting.changed' and metadata ->> 'key' = 'points_enabled'), 1, 'audited');
select is(pg_temp.call('u-member', 'select public.points_status()') ->> 'enabled', 'true', 'now on');

-- entries to read
select is(pg_temp.why('u-officer', format('select public.points_record(%L::uuid, %L, %L::date, %L)', tests.uid('u-member'), 'logistics', '2026-12-10', 'Set up the hall for the ceremony')), 'ok', 'the Scribe records an entry to read');
select is(pg_temp.why('u-s01', format('select public.points_award_discretion(%L::uuid, 12, %L, %L::date)', tests.uid('u-s07'), 'Helped a younger brother', '2026-12-11')), 'ok', 'the MC awards one');

-- ---------------------------------------------------------------- the chapter table: open to the chapter
select is(pg_temp.why('u-s07', pg_temp.table_q()), 'ok', 'a member reads the chapter table');
select is(pg_temp.why('u-advisor', pg_temp.table_q()), 'ok', 'the Chairman reads it');
select is(pg_temp.why('x-senior', pg_temp.table_q()), 'ok', 'a senior of the chapter reads it');
select is(pg_temp.why('u-admin', pg_temp.table_q()), 'ok', 'a sysadmin reads it');
select is(pg_temp.why('u-p01', pg_temp.table_q()), 'permission_denied', 'another chapter does not');
select is(pg_temp.why('u-parent', pg_temp.table_q()), 'permission_denied', 'a parent does not read the whole chapter');
select is(pg_temp.why('x-locked-suspended', pg_temp.table_q()), 'account_inactive', 'a locked account reads nothing');
select is(pg_temp.why('anon', pg_temp.table_q()), '42501', 'anon cannot call');
select is((select r ->> 'total' from jsonb_array_elements(pg_temp.call('u-s07', pg_temp.table_q()) -> 'rows') r where (r ->> 'subjectId')::uuid = tests.uid('u-member')),
          '10', 'a member sees another brother''s total');
select ok(not exists (select 1 from jsonb_array_elements(pg_temp.call('u-s07', pg_temp.table_q()) -> 'rows') r
                       where (r ->> 'subjectId')::uuid in (tests.uid('x-senior'), tests.uid('u-advisor'))), 'seniors and advisors are not rows');
select ok((select bool_and(r ->> 'rank' is null) from jsonb_array_elements(pg_temp.call('u-s07', pg_temp.table_q()) -> 'rows') r), 'no rank');

-- ---------------------------------------------------------------- a brother's page: open, reasons included
select is(pg_temp.call('u-s07', pg_temp.person_q('u-member')) -> 'entries' -> 0 ->> 'reason', 'Set up the hall for the ceremony', 'a member reads another''s reason (Q10)');
select is(pg_temp.call('u-member', 'select public.points_person()') ->> 'total', '10', 'a brother reads his own page');
select is(pg_temp.call('u-parent', pg_temp.person_q('u-member')) ->> 'total', '10', 'a linked parent reads his child''s');
select is(pg_temp.why('u-parent', pg_temp.person_q('u-s07')), 'permission_denied', 'not another brother''s');
select is(pg_temp.why('x-parent-unlinked', pg_temp.person_q('u-member')), 'permission_denied', 'an unlinked parent reads nothing');
select is(pg_temp.why('u-p01', pg_temp.person_q('u-member')), 'permission_denied', 'another chapter''s MC does not');
select is(pg_temp.call('u-s07', pg_temp.person_q('u-s07')) -> 'entries' -> 0 ->> 'giverCapacity', 'mc', 'who gave it is shown by office');

-- ---------------------------------------------------------------- national: aggregates, no names
select is(pg_temp.why('u-national-officer', 'select public.points_national_overview()'), 'ok', 'a national officer reads the overview');
select is(pg_temp.why('u-s01', 'select public.points_national_overview()'), 'permission_denied', 'a chapter officer does not');
select ok(pg_temp.call('u-national-officer', 'select public.points_national_overview()')::text !~ 'displayName|subjectId', 'no brother in it');
select is(pg_temp.why('u-national-officer', pg_temp.person_q('u-member')), 'permission_denied', 'nor a brother''s page');

-- ---------------------------------------------------------------- officers only: the console and the inactive list
select is(pg_temp.why('u-s07', 'select public.points_inactive(''c0a00000-0000-4000-8000-000000000001''::uuid)'), 'not_officer', 'the inactive list is for officers');
select is(pg_temp.why('u-advisor', 'select public.points_inactive(''c0a00000-0000-4000-8000-000000000001''::uuid)'), 'ok', 'the Chairman reads it');
select is(pg_temp.call('u-s07', 'select public.points_my_role(''c0a00000-0000-4000-8000-000000000001''::uuid)'),
          jsonb_build_object('chapterId', 'c0a00000-0000-4000-8000-000000000001', 'capacities', '[]'::jsonb, 'isChairman', false, 'isSysadmin', false),
          'a plain brother reads his own (empty) role without a refusal');
select is(pg_temp.call('u-s01', 'select public.points_my_role(''c0a00000-0000-4000-8000-000000000001''::uuid)') -> 'capacities', '["mc"]'::jsonb,
          'the MC reads his seat');
select is(pg_temp.call('u-advisor', 'select public.points_my_role(''c0a00000-0000-4000-8000-000000000001''::uuid)') ->> 'isChairman', 'true',
          'the Chairman reads his flag');

-- ---------------------------------------------------------------- never scored
select ok(not exists (select 1 from app.points_categories where code in ('post', 'comment', 'ack', 'dues', 'donation', 'payment', 'time_resources')),
          'no category for posts, comments, read confirmations, dues or donations');
select is(array(select distinct c.relname::text from pg_trigger tg join pg_class c on c.oid = tg.tgrelid join pg_proc p on p.oid = tg.tgfoid
                  where p.proname like 'points%' and c.relname not like 'points%' order by 1),
          array['attendance', 'chapter_minutes', 'events', 'office_terms'],
          'points come only from attendance, minutes, events and terms: no trigger on posts, comments, acknowledgements, dues or payments');

select * from finish();
rollback;
