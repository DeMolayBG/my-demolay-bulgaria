-- Obligatory-day guidance, owner decisions of 2026-12-29 (20260101985110): the EO and the national staff edit it
-- (obligatory_day.manage), no day has a responsible office, every active person proposes ideas, editors approve
-- (the idea joins the day's ideas, at most 12) or reject; decisions are audited and the proposer is notified.
begin;
select plan(43);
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
create function pg_temp.mk(p text, p_role text) returns uuid language plpgsql as $$
begin
  insert into auth.users (id, email) values (tests.uid(p), p || '@example.org');
  insert into public.members (user_id, username, first_name_en, first_name_bg, last_name_en, last_name_bg, display_name_en, display_name_bg,
                              member_type, status, chapter_id, is_fictional)
  values (tests.uid(p), p, 'Test', 'Тест', p, p, 'Test ' || p, 'Тест ' || p, 'advisor', 'active', 'c0a00000-0000-4000-8000-000000000002', true);
  insert into public.role_assignments (user_id, role, scope_level, source) values (tests.uid(p), p_role, 'national', 'manual');
  return tests.uid(p);
end $$;
create function pg_temp.input() returns jsonb language sql as $$
  select jsonb_build_object(
    'window', jsonb_build_object('bg', 'Целия декември', 'en', 'All of December'),
    'ideas', jsonb_build_object('bg', jsonb_build_array('Идея едно'), 'en', jsonb_build_array('Idea one')))
$$;
create function pg_temp.set_guide(p text) returns text language sql as $$
  select pg_temp.err(p, format('select public.set_obligatory_day_guide(%L, %L)', 'comfort', pg_temp.input()))
$$;
create function pg_temp.propose(p text, day text, body text) returns text language sql as $$
  select pg_temp.err(p, format('select public.propose_obligatory_day_idea(%L, %L)', day, body))
$$;
create function pg_temp.pending_id(body text) returns uuid language sql as $$
  select id from public.obligatory_day_idea_proposals where obligatory_day_idea_proposals.body = $1
$$;
create temp table audit_mark as select coalesce(max(seq), 0) as seq from public.audit_log;
create function pg_temp.audit_since(a text) returns int language sql as $$
  select count(*)::int from public.audit_log l where l.seq > (select seq from audit_mark) and l.action = a
$$;

alter table public.members disable trigger require_audit;
alter table public.role_assignments disable trigger require_audit;
select pg_temp.mk('x-test-exec', 'exec_director');
select pg_temp.mk('x-test-natmc', 'nat_mc');
select pg_temp.mk('x-test-nattreas', 'nat_treas');
alter table public.members enable trigger require_audit;
alter table public.role_assignments enable trigger require_audit;

-- (d) no responsible office
select hasnt_column('public', 'obligatory_day_guides', 'office_code', 'no day has a responsible office');
select ok(not (pg_temp.call('u-member', 'public.obligatory_day_guides()') -> 0 ? 'officeCode'), 'the guidance carries no office');

-- (c) who edits
select is(pg_temp.set_guide('u-admin'), 'no error', 'a system administrator edits the guidance');
select is(pg_temp.set_guide('x-test-exec'), 'no error', 'the Executive Officer (EO) edits the guidance');
select is(pg_temp.set_guide('x-nat-officer'), 'no error', 'the National Secretary edits the guidance');
select is(pg_temp.set_guide('u-national-officer'), 'no error', 'the National Coordinator edits the guidance');
select is(pg_temp.set_guide('x-test-natmc'), 'no error', 'the National Master Councilor edits the guidance (owner, 2026-12-29)');
select is(pg_temp.set_guide('x-test-nattreas'), 'no error', 'the National Treasurer edits the guidance (owner, 2026-12-29)');
select ok(internal.can_for(tests.uid('x-test-natmc'), 'obligatory_day.manage', '{"chapterId":null,"level":"national"}'::jsonb, internal.now())
          and internal.can_for(tests.uid('x-test-nattreas'), 'obligatory_day.manage', '{"chapterId":null,"level":"national"}'::jsonb, internal.now()),
  'both hold obligatory_day.manage at national scope');
select is(pg_temp.set_guide('u-advisor'), 'PT403|dbCore.errors.forbidden', 'a Chairman does not');
select is(pg_temp.set_guide('u-member'), 'PT403|dbCore.errors.forbidden', 'a member does not');
select is((select metadata from public.audit_log l where l.seq > (select seq from audit_mark) and l.action = 'obligatory_day.guide_changed'
            order by l.seq desc limit 1), '{"day": "comfort"}'::jsonb, 'the change is audited with the day only');
select is(pg_temp.err('u-admin', format('select public.set_obligatory_day_guide(%L, %L)', 'comfort',
    pg_temp.input() || jsonb_build_object('ideas', jsonb_build_object('bg', to_jsonb(array_fill('x'::text, array[13])), 'en', jsonb_build_array('x'))))),
  'PT422|dbCore.errors.invalidInput', 'at most 12 ideas per language');
select is(pg_temp.err('u-admin', format('select public.set_obligatory_day_guide(%L, %L)', 'comfort',
    pg_temp.input() || jsonb_build_object('ideas', jsonb_build_object('bg', to_jsonb(array_fill('x'::text, array[12])), 'en', jsonb_build_array('x'))))),
  'no error', '12 ideas are allowed');
select is(pg_temp.set_guide('u-admin'), 'no error', 'back to one idea');

-- (d) proposals: every active person, parents included
select is(pg_temp.propose('u-member', 'comfort', '  Песни в дом за възрастни  '), 'no error', 'a member proposes an idea');
select is(pg_temp.propose('u-parent', 'parents', 'Обща вечеря с родителите'), 'no error', 'a parent proposes an idea');
select is(pg_temp.call('u-member', 'public.my_obligatory_day_ideas()') -> 0 ->> 'body', 'Песни в дом за възрастни', 'the text is trimmed');
select is(pg_temp.call('u-member', 'public.my_obligatory_day_ideas()') -> 0 -> 'proposer', 'null'::jsonb, 'the own list carries no proposer');
select is(jsonb_array_length(pg_temp.call('u-member', 'public.my_obligatory_day_ideas()')), 1, 'a member sees only the own proposals');
select is(pg_temp.propose('u-member', 'comfort', '   '), 'PT422|dbCore.errors.invalidInput', 'an empty idea is refused');
select is(pg_temp.propose('u-member', 'comfort', repeat('x', 201)), 'PT422|dbCore.errors.invalidInput', '201 characters are refused');
select is(pg_temp.propose('u-member', 'unknown', 'x'), 'PT404|dbCore.errors.notFound', 'an unknown day');
select is(pg_temp.propose('x-locked-suspended', 'comfort', 'x'), 'PT403|dbCore.errors.forbidden', 'a suspended account cannot propose');
select is(pg_temp.err('anon', format('select public.propose_obligatory_day_idea(%L, %L)', 'comfort', 'x')),
  '42501|permission denied for function propose_obligatory_day_idea', 'anon cannot propose');
select pg_temp.propose('u-member', 'patriots', 'Идея ' || n) from generate_series(2, 5) n;
select is(pg_temp.propose('u-member', 'patriots', 'Идея 6'), 'PT422|eventsDb.errors.tooManyIdeas', 'at most 5 pending proposals per person');

-- the queue
select is(pg_temp.err('u-member', 'select public.obligatory_day_idea_queue()'), 'PT403|dbCore.errors.forbidden', 'a member has no queue');
select is(pg_temp.err('u-parent', 'select public.obligatory_day_idea_queue()'), 'PT403|dbCore.errors.forbidden', 'nor a parent');
select is(jsonb_array_length(pg_temp.call('x-test-exec', 'public.obligatory_day_idea_queue()')), 6, 'the EO sees every pending proposal');
select is((select x -> 'proposer' ->> 'id' from jsonb_array_elements(pg_temp.call('x-test-exec', 'public.obligatory_day_idea_queue()')) x
            where x ->> 'body' = 'Обща вечеря с родителите'), tests.uid('u-parent')::text, 'with the proposer');

-- deciding
select is(pg_temp.err('u-member', format('select public.decide_obligatory_day_idea(%L, %L, %L)', pg_temp.pending_id('Песни в дом за възрастни'), 'approve',
    '{"bg":"Песни","en":"Songs"}')), 'PT403|dbCore.errors.forbidden', 'a member cannot decide');
select is(pg_temp.err('x-nat-officer', format('select public.decide_obligatory_day_idea(%L, %L, %L)', pg_temp.pending_id('Песни в дом за възрастни'), 'approve',
    '{"bg":"Песни","en":" "}')), 'PT422|dbCore.errors.invalidInput', 'an approval needs both wordings');
select is(pg_temp.err('x-nat-officer', format('select public.decide_obligatory_day_idea(%L, %L, %L)', pg_temp.pending_id('Песни в дом за възрастни'), 'approve',
    '{"bg":"Песни в дом за възрастни хора","en":"Songs at a care home"}')), 'no error', 'the National Secretary approves');
select is(pg_temp.call('u-parent', 'public.obligatory_day_guides()') -> 1 -> 'ideas',
  '{"bg": ["Идея едно", "Песни в дом за възрастни хора"], "en": ["Idea one", "Songs at a care home"]}'::jsonb,
  'the approved idea joins the day''s ideas in both languages');
select is(pg_temp.err('u-admin', format('select public.decide_obligatory_day_idea(%L, %L)', pg_temp.pending_id('Песни в дом за възрастни'), 'reject')),
  'PT409|eventsDb.errors.ideaDecided', 'a decided proposal is not decided again');
select is(pg_temp.err('u-admin', format('select public.decide_obligatory_day_idea(%L, %L, %L)', pg_temp.pending_id('Обща вечеря с родителите'), 'reject',
    '{"reason":"Вече е в насоките"}')), 'no error', 'a system administrator rejects with a reason');
select is((pg_temp.call('u-parent', 'public.my_obligatory_day_ideas()') -> 0) - 'createdAt' - 'decidedAt' - 'id',
  '{"day": "parents", "body": "Обща вечеря с родителите", "status": "rejected", "reason": "Вече е в насоките", "proposer": null}'::jsonb,
  'the parent sees the outcome and the reason');
select is(pg_temp.err('u-admin', format('select public.decide_obligatory_day_idea(%L, %L)', pg_temp.pending_id('Идея 2'), 'maybe')),
  'PT422|dbCore.errors.invalidInput', 'an unknown decision');

select is(pg_temp.audit_since('obligatory_day.idea_approved'), 1, 'the approval is audited');
select is(pg_temp.audit_since('obligatory_day.idea_rejected'), 1, 'the rejection is audited');
select is((select metadata - 'proposalId' from public.audit_log l where l.seq > (select seq from audit_mark) and l.action = 'obligatory_day.idea_rejected'),
  '{"day": "parents"}'::jsonb, 'with the day and the proposal id, never the text');
select is((select array_agg(n.category || ':' || (n.title ->> 'key') order by n.title ->> 'key') from public.notifications n
            where n.user_id in (tests.uid('u-member'), tests.uid('u-parent')) and n.title ->> 'key' like 'messages.notifications.obligatoryIdea%'),
  array['approvals:messages.notifications.obligatoryIdeaApproved.title', 'approvals:messages.notifications.obligatoryIdeaRejected.title'],
  'each proposer is notified under approvals');

-- full day: an approval past 12 ideas is refused
select pg_temp.err('u-admin', format('select public.set_obligatory_day_guide(%L, %L)', 'patriots',
    pg_temp.input() || jsonb_build_object('ideas', jsonb_build_object('bg', to_jsonb(array_fill('x'::text, array[12])), 'en', jsonb_build_array('x')))));
select is(pg_temp.err('u-admin', format('select public.decide_obligatory_day_idea(%L, %L, %L)', pg_temp.pending_id('Идея 2'), 'approve',
    '{"bg":"Идея 2","en":"Idea 2"}')), 'PT422|eventsDb.errors.guideFull', 'a full day takes no more ideas');

select * from finish();
rollback;
