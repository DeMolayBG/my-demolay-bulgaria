-- M2k.5 brothers' points: the MC's weekly plan (up to 15 tactics; text until the Sunday after the week, then `done`
-- only until the cycle's review week ends; audited with counts, never the text), the cycle view for every reader of
-- the chapter, and the lead and lag panel for the officers. The sysadmin's catalogue change.
begin;
select plan(20);
select tests.set_now('2026-12-20 10:00:00+00');
insert into app.settings (key, value) values ('points_enabled', 'true') on conflict (key) do update set value = 'true';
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
create function pg_temp.plan(week text, tactics jsonb) returns text language sql as $$
  select format('select public.points_plan_set(%L::uuid, %L::date, %L::jsonb)', 'c0a00000-0000-4000-8000-000000000001', week, tactics)
$$;
create function pg_temp.t(n int, done_n int) returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', 't' || i, 'text', 'Call brother ' || i, 'done', i <= done_n) order by i), '[]'::jsonb)
    from generate_series(1, n) i
$$;

-- ---------------------------------------------------------------- the plan
select is(pg_temp.why('u-s02', pg_temp.plan('2026-12-14', pg_temp.t(3, 0))), 'not_mc', 'only the MC plans');
select is(pg_temp.why('u-s01', pg_temp.plan('2026-12-15', pg_temp.t(3, 0))), 'PT422 pointsDb.errors.notMonday', 'a week starts on Monday');
select is(pg_temp.why('u-s01', pg_temp.plan('2026-12-14', pg_temp.t(16, 0))), 'PT422 pointsDb.errors.invalidTactics', 'at most 15 tactics');
select is(pg_temp.why('u-s01', pg_temp.plan('2026-12-14', '[{"id":"a","text":"","done":false}]')), 'PT422 pointsDb.errors.invalidTactics', 'a tactic has a text');
select is(pg_temp.why('u-s01', pg_temp.plan('2026-08-17', pg_temp.t(2, 0))), 'PT409 pointsDb.errors.termMissing', 'no term, no plan');
select is(pg_temp.why('u-s01', pg_temp.plan('2026-12-14', pg_temp.t(4, 1))), 'ok', 'the MC plans the week');
select is(pg_temp.call('u-s02', 'select public.points_week_plan(''c0a00000-0000-4000-8000-000000000001''::uuid, ''2026-12-14''::date)') ->> 'score', '0.2500',
          'the SC reads it: one of four done');
select ok(not exists (select 1 from public.audit_log where action = 'points.plan_updated' and metadata::text ~ 'Call brother'), 'the audit keeps counts, never the text');
select is(pg_temp.why('u-s07', 'select public.points_week_plan(''c0a00000-0000-4000-8000-000000000001''::uuid, ''2026-12-14''::date)'), 'not_officer', 'a member does not read the plan');

-- an old week: done only
select is(pg_temp.why('u-s01', pg_temp.plan('2026-12-07', pg_temp.t(2, 0))), 'ok', 'last week''s text changes until the Sunday after it');
select tests.set_now('2027-01-10 10:00:00+00');
select is(pg_temp.why('u-s01', pg_temp.plan('2026-11-30', pg_temp.t(3, 0))), 'PT409 pointsDb.errors.planLocked', 'after the cycle''s review week ends, nothing changes');
select is(pg_temp.why('u-s01', pg_temp.plan('2026-12-14', pg_temp.t(5, 1))), 'PT409 pointsDb.errors.planLocked', 'after the week, the text is locked');
select is(pg_temp.why('u-s01', pg_temp.plan('2026-12-14', pg_temp.t(4, 4))), 'ok', 'but done still changes until the review week ends');

-- ---------------------------------------------------------------- the cycle view and the lead and lag panel
select is(pg_temp.why('u-s07', 'select public.points_cycles(''c0a00000-0000-4000-8000-000000000001''::uuid)'), 'ok', 'a member reads the cycles');
select is(jsonb_array_length(pg_temp.call('u-s07', 'select public.points_cycles(''c0a00000-0000-4000-8000-000000000001''::uuid)') -> 'cycles'), 4, 'four cycles');
select is(pg_temp.why('u-s07', 'select public.points_lead_lag(''c0a00000-0000-4000-8000-000000000001''::uuid)'), 'not_officer', 'the panel is for the officers');
select is(pg_temp.call('u-advisor', 'select public.points_lead_lag(''c0a00000-0000-4000-8000-000000000001''::uuid)') ->> 'cycle', '2', 'the Chairman reads it: cycle 2');

-- ---------------------------------------------------------------- the catalogue (sysadmin)
select is(pg_temp.why('u-s01', format('select public.points_catalogue_set(%L, %L::jsonb, %L)', 'logistics', '{"basePoints": 12, "official": false, "active": true}', 'Board decision of January')),
          'permission_denied', 'the MC does not change the catalogue');
select is(pg_temp.why('u-admin', format('select public.points_catalogue_set(%L, %L::jsonb, %L)', 'logistics', '{"basePoints": 12, "official": false, "active": true}', 'Board decision of January')),
          'ok', 'a sysadmin does, with a reason');
select is((select base_points from app.points_categories where code = 'logistics'), 12, 'new entries take the new value');

select * from finish();
rollback;
