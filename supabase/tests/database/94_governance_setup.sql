-- Chapter governance (M2e.1, rule 6): the "About your chapter" answers. The Chairman's answer about the Scribe is
-- applied at once (basis gap_answer, with its role); an advisor's identical answer waits for the Chairman, who
-- applies or rejects it; an MC naming himself for the MC office waits; an advisor at large and a member are
-- refused; activity answers are proposals only; "Ask me later" stops at three. Fictional subjects only.
begin;
select plan(20);

select tests.set_now('2026-12-24 10:00:00+00');

create function pg_temp.mk(k text, p_type text, birth date, p_chapter uuid) returns uuid language plpgsql as $$
begin
  insert into auth.users (id, email) values (tests.uid(k), k || '@example.org');
  insert into public.members (user_id, username, first_name_en, first_name_bg, last_name_en, last_name_bg, display_name_en, display_name_bg,
                              member_type, status, chapter_id, is_fictional, language)
  values (tests.uid(k), k, 'Set', 'Сет', initcap(k), 'Тест', 'Set ' || k, 'Сет ' || k, p_type, 'active', p_chapter, true, 'en');
  insert into public.member_private (user_id, email, phone, birth_date)
  values (tests.uid(k), k || '@example.org', '+3590000006' || lpad((abs(hashtext(k)) % 100)::text, 2, '0'), birth);
  return tests.uid(k);
end $$;

create function pg_temp.why(p text, q text) returns text language plpgsql as $$
declare
  v_state text;
  v_hint text;
begin
  perform tests.as_persona(p);
  begin
    execute q;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
    perform tests.reset();
    return case when v_state = 'PT403' then v_hint else v_state end;
  end;
  perform tests.reset();
  return 'ok';
end $$;

create function pg_temp.call(p text, q text) returns jsonb language sql as $$
  select (tests.rows_as(p, 'select (' || q || ') as r') -> 0 -> 'r')
$$;

alter table public.members disable trigger require_audit;
alter table public.member_private disable trigger require_audit;
alter table public.role_assignments disable trigger require_audit;

-- ch-4 has a Chairman and an MC by hand, an advisor, two adults who may be Scribe and an active member
select pg_temp.mk('a-chair', 'advisor', '1970-01-01', 'c0a00000-0000-4000-8000-000000000004');
select pg_temp.mk('a-mc', 'active', '2009-01-01', 'c0a00000-0000-4000-8000-000000000004');
select pg_temp.mk('a-adv', 'advisor', '1975-01-01', 'c0a00000-0000-4000-8000-000000000004');
select pg_temp.mk('a-one', 'advisor', '1980-01-01', 'c0a00000-0000-4000-8000-000000000004');
select pg_temp.mk('a-two', 'senior', '2001-01-01', 'c0a00000-0000-4000-8000-000000000004');
select pg_temp.mk('a-act', 'active', '2010-01-01', 'c0a00000-0000-4000-8000-000000000004');
insert into public.role_assignments (user_id, role, scope_level, chapter_ids, source, reason) values
  (tests.uid('a-chair'), 'ch_chairman', 'chapter', array['c0a00000-0000-4000-8000-000000000004'::uuid], 'manual', 'by hand'),
  (tests.uid('a-mc'), 'ch_mc', 'chapter', array['c0a00000-0000-4000-8000-000000000004'::uuid], 'manual', 'by hand');

create function pg_temp.answer(p text, a jsonb) returns text language sql as $$
  select format('public.answer_chapter_setup(%L::uuid, %L::jsonb)', 'c0a00000-0000-4000-8000-000000000004', jsonb_build_array(a))
$$;

create temp table audit_mark as select coalesce(max(seq), 0) as seq from public.audit_log;

-- ---------------------------------------------------------------- who may answer
select is(pg_temp.why('a-act', 'select ' || pg_temp.answer('a-act', '{"kind":"office_holder","officeCode":"scribe","answer":"vacant"}')),
  'permission_denied', 'an active member cannot answer');
select is(pg_temp.why('u-treasurer', 'select ' || pg_temp.answer('u-treasurer', '{"kind":"office_holder","officeCode":"scribe","answer":"vacant"}')),
  'permission_denied', 'an advisor of another chapter cannot answer');
select ok(tests.throws_code('anon', 'select ' || pg_temp.answer('anon', '{"kind":"office_holder","officeCode":"scribe","answer":"vacant"}'), '42501'),
  'anon cannot call answer_chapter_setup');
select ok((select 'scribe' = any (array(select jsonb_array_elements_text(pg_temp.call('a-adv',
  format('public.chapter_setup_gaps(%L::uuid)', 'c0a00000-0000-4000-8000-000000000004')) -> 'vacantOffices')))),
  'the gaps list the vacant Scribe office');

-- ---------------------------------------------------------------- applied versus pending
create temp table r1 as select pg_temp.call('a-adv', pg_temp.answer('a-adv',
  jsonb_build_object('kind', 'office_holder', 'officeCode', 'scribe', 'answer', 'person', 'userId', tests.uid('a-one'), 'startsOn', '2026-12-01'))) -> 0 as r;
select is((select r ->> 'status' from r1), 'pending', 'an advisor''s answer waits for the Chairman');
select ok(tests.notified(tests.uid('a-chair'), 'governanceDb.notifications.setupPending'), 'the Chairman is told');
select is(jsonb_array_length(pg_temp.call('a-chair', format('public.chapter_setup_gaps(%L::uuid)', 'c0a00000-0000-4000-8000-000000000004')) -> 'pending'), 1,
  'the Chairman sees the pending answer');
select is(jsonb_array_length(pg_temp.call('a-adv', format('public.chapter_setup_gaps(%L::uuid)', 'c0a00000-0000-4000-8000-000000000004')) -> 'pending'), 0,
  'the advisor does not review');
select is(pg_temp.call('a-chair', format('public.review_chapter_setup(%L::uuid, ''reject'')', (select r ->> 'id' from r1))) ->> 'status', 'rejected',
  'the Chairman rejects it');
select is((select count(*)::int from public.office_terms where chapter_id = 'c0a00000-0000-4000-8000-000000000004' and office_code = 'scribe'), 0,
  'rejecting changes nothing');

create temp table r2 as select pg_temp.call('a-chair', pg_temp.answer('a-chair',
  jsonb_build_object('kind', 'office_holder', 'officeCode', 'scribe', 'answer', 'person', 'userId', tests.uid('a-two'), 'startsOn', '2026-12-01'))) -> 0 as r;
select is((select r ->> 'status' from r2), 'applied', 'the Chairman''s answer about the Scribe is applied at once');
select is((select basis from public.office_terms where office_code = 'scribe' and user_id = tests.uid('a-two') and closed_on is null), 'gap_answer',
  'with basis gap_answer');
select is((select source from public.role_assignments where user_id = tests.uid('a-two') and role = 'ch_sec' and ended_at is null), 'office',
  'and the Scribe role is projected');

create temp table r3 as select pg_temp.call('a-mc', pg_temp.answer('a-mc',
  jsonb_build_object('kind', 'office_holder', 'officeCode', 'mc', 'answer', 'person', 'userId', tests.uid('a-mc')))) -> 0 as r;
select is((select r ->> 'status' from r3), 'pending', 'an MC naming himself for the MC office waits (self_action)');
create temp table r4 as select pg_temp.call('a-mc', pg_temp.answer('a-mc',
  jsonb_build_object('kind', 'office_holder', 'officeCode', 'sentinel', 'answer', 'person', 'userId', tests.uid('a-act')))) -> 0 as r;
select is((select r ->> 'status' from r4), 'applied', 'the MC''s answer about an office of his chapter is applied');
create temp table r5 as select pg_temp.call('a-chair', pg_temp.answer('a-chair',
  jsonb_build_object('kind', 'person_active', 'userId', tests.uid('a-act'), 'answer', 'inactive'))) -> 0 as r;
select is((select r ->> 'status' from r5), 'pending', 'an activity answer is a proposal');
select is((select status from public.members where user_id = tests.uid('a-act')), 'active', 'and never changes the person''s status');

-- ---------------------------------------------------------------- "Ask me later"
select pg_temp.call('a-adv', format('public.chapter_setup_defer(%L::uuid)', 'c0a00000-0000-4000-8000-000000000004'));
select pg_temp.call('a-adv', format('public.chapter_setup_defer(%L::uuid)', 'c0a00000-0000-4000-8000-000000000004'));
select pg_temp.call('a-adv', format('public.chapter_setup_defer(%L::uuid)', 'c0a00000-0000-4000-8000-000000000004'));
select is((pg_temp.call('a-adv', format('public.chapter_setup_defer(%L::uuid)', 'c0a00000-0000-4000-8000-000000000004')) ->> 'deferrals')::int, 3,
  '"Ask me later" stops counting at three');

select is((select count(*)::int from public.audit_log l where l.seq > (select seq from audit_mark) and l.action = 'chapter_setup.answered'), 5,
  'every answer writes chapter_setup.answered');
select is(internal.audit_verify(), null, 'the audit chain stays clean');

select * from finish();
rollback;
