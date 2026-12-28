-- M2j.1: polls on posts and events. Managers create and close; readers vote until the close; counts after voting;
-- names only for a named poll and only for the creator, the officers and the publishers of the audience. An anonymous
-- poll never returns a user id or a name to anyone, the system administrator included.
-- Fictional subjects only; every call is rolled back with the transaction.
begin;
select plan(41);
select tests.set_now('2026-06-01T09:00:00Z');

create function pg_temp.inp(p_title text) returns text language sql as $$
  select jsonb_build_object(
    'translations', jsonb_build_object(
      'en', jsonb_build_object('title', p_title, 'summary', 'Short', 'body', 'Body text'),
      'bg', jsonb_build_object('title', p_title || ' (bg)', 'summary', 'Кратко', 'body', 'Текст')),
    'audience', jsonb_build_object('scope', 'chapter', 'chapterIds', '["c0a00000-0000-4000-8000-000000000001"]'::jsonb, 'visibility', 'all_members'),
    'pinned', false, 'attachments', '[]'::jsonb, 'relatedIds', '[]'::jsonb, 'photos', '[]'::jsonb, 'publicMirror', false)::text $$;
create function pg_temp.post(p_title text) returns text language plpgsql as $$
declare v_id text;
begin
  v_id := tests.rows_as('u-s12', format('select public.create_post(%L::jsonb) as r', pg_temp.inp(p_title))) -> 0 -> 'r' ->> 'id';
  perform tests.rows_as('u-s12', format('select public.publish_post(%L::uuid)', v_id));
  return v_id;
end $$;
create function pg_temp.poll(p_kind text, p_results text, p_closes text default '2026-06-08T09:00:00Z', p_max int default null, p_n int default 3) returns text language sql as $$
  select jsonb_build_object('question', jsonb_build_object('bg', 'Кога?', 'en', 'When?'), 'kind', p_kind, 'maxChoices', p_max,
    'results', p_results, 'closesAt', p_closes,
    'options', (select jsonb_agg(jsonb_build_object('label', jsonb_build_object('bg', 'Вариант ' || i, 'en', 'Option ' || i))) from generate_series(1, p_n) i))::text $$;
create function pg_temp.save(p text, p_type text, p_id text, p_input text) returns jsonb language sql as $$
  select tests.rows_as(p, format('select public.poll_save(%L, %L::uuid, %L::jsonb) as r', p_type, p_id, p_input)) -> 0 -> 'r' $$;
create function pg_temp.opt(p_poll text, p_pos int) returns text language sql as $$
  select id::text from public.poll_options where poll_id = p_poll::uuid and position = p_pos $$;
create function pg_temp.vote(p text, p_poll text, p_opts text) returns jsonb language sql as $$
  select tests.rows_as(p, format('select public.poll_vote(%L::uuid, %L::uuid[]) as r', p_poll, p_opts)) -> 0 -> 'r' $$;
create function pg_temp.res(p text, p_poll text) returns jsonb language sql as $$
  select tests.rows_as(p, format('select public.poll_results(%L::uuid) as r', p_poll)) -> 0 -> 'r' $$;

create temp table t as select pg_temp.post('Anonymous poll') as anon_post, pg_temp.post('Named poll') as named_post;

-- ---- who creates --------------------------------------------------------------------------------------------
select ok(tests.throws_code('u-member', format('select public.poll_save(%L, %L::uuid, %L::jsonb)', 'post', (select anon_post from t), pg_temp.poll('single', 'anonymous')), 'PT403'), 'a member cannot add a poll to someone else''s post');
select ok(tests.throws_code('u-p01', format('select public.poll_save(%L, %L::uuid, %L::jsonb)', 'post', (select anon_post from t), pg_temp.poll('single', 'anonymous')), 'PT404'), 'another chapter cannot see the post');
select ok(tests.throws_code('anon', format('select public.poll_save(%L, %L::uuid, %L::jsonb)', 'post', (select anon_post from t), pg_temp.poll('single', 'anonymous')), '42501'), 'anon cannot call it');
select ok(tests.throws_code('u-s12', format('select public.poll_save(%L, %L::uuid, %L::jsonb)', 'post', (select anon_post from t), pg_temp.poll('single', 'anonymous', p_n => 1)), 'PT422', 'engagementDb.errors.pollOptions'), 'one option is too few');
select ok(tests.throws_code('u-s12', format('select public.poll_save(%L, %L::uuid, %L::jsonb)', 'post', (select anon_post from t), pg_temp.poll('single', 'anonymous', p_n => 11)), 'PT422', 'engagementDb.errors.pollOptions'), 'eleven are too many');
select ok(tests.throws_code('u-s12', format('select public.poll_save(%L, %L::uuid, %L::jsonb)', 'post', (select anon_post from t), pg_temp.poll('single', 'anonymous', '2026-05-01T00:00:00Z')), 'PT422', 'engagementDb.errors.pollClosesAt'), 'a closing time in the past is refused');
create temp table a as select (pg_temp.save('u-s12', 'post', (select anon_post from t), pg_temp.poll('single', 'anonymous')) ->> 'id') as id;
select ok((select id from a) is not null, 'the Chairman adds an anonymous single-choice poll');
create temp table n as select (pg_temp.save('u-s12', 'post', (select named_post from t), pg_temp.poll('multiple', 'named', p_max => 2)) ->> 'id') as id;
select ok((select id from n) is not null, 'and a named multiple-choice poll (at most 2)');
select is((select count(*)::int from public.audit_log where action = 'poll.created'), 2, 'each creation is audited');
select is(tests.rows_as('u-member', format('select public.get_post(%L::uuid) as r', (select anon_post from t))) -> 0 -> 'r' ->> 'pollId', (select id from a), 'the post points to its poll');
select is((tests.rows_as('u-member', format('select public.get_post(%L::uuid) as r', (select anon_post from t))) -> 0 -> 'r' ->> 'pollClosesAt')::timestamptz, (select closes_at from public.polls where id::text = (select id from a)::text), 'the post carries its poll''s closing time for the card');

-- ---- voting -------------------------------------------------------------------------------------------------
select is(pg_temp.res('u-member', (select id from a)) -> 'options' -> 0 -> 'count', 'null'::jsonb, 'a reader who has not voted sees no counts');
select is(jsonb_array_length(pg_temp.vote('u-member', (select id from a), '{' || pg_temp.opt((select id from a), 0) || '}') -> 'myChoices'), 1, 'a member votes');
select is(pg_temp.vote('u-s08', (select id from a), '{' || pg_temp.opt((select id from a), 0) || '}') -> 'options' -> 0 ->> 'count', '2', 'a minor member votes and then sees the counts');
select is(pg_temp.vote('x-senior', (select id from a), '{' || pg_temp.opt((select id from a), 1) || '}') ->> 'voterCount', '3', 'a senior votes');
select ok(tests.throws_code('u-member', format('select public.poll_vote(%L::uuid, %L::uuid[])', (select id from a), '{' || pg_temp.opt((select id from a), 0) || ',' || pg_temp.opt((select id from a), 1) || '}'), 'PT422', 'engagementDb.errors.pollChoice'), 'two choices on a single-choice poll are refused');
select ok(tests.throws_code('u-member', format('select public.poll_vote(%L::uuid, %L::uuid[])', (select id from a), '{' || pg_temp.opt((select id from n), 0) || '}'), 'PT422', 'engagementDb.errors.pollChoice'), 'an option of another poll is refused');
select is(pg_temp.vote('u-member', (select id from a), '{' || pg_temp.opt((select id from a), 2) || '}') -> 'options' -> 2 ->> 'count', '1', 'a member changes the choice');
select is((select count(*)::int from public.poll_votes where poll_id = (select id from a)::uuid and user_id = tests.uid('u-member')), 1, 'and still holds one vote');
select ok(tests.throws_code('u-p01', format('select public.poll_vote(%L::uuid, %L::uuid[])', (select id from a), '{' || pg_temp.opt((select id from a), 0) || '}'), 'PT404'), 'another chapter cannot vote');
select ok(tests.throws_code('u-member', 'select * from public.poll_votes', '42501'), 'nobody reads the votes table directly');

-- ---- anonymous stays anonymous ----------------------------------------------------------------------------------
select ok(pg_temp.res('u-admin', (select id from a))::text !~ tests.uid('u-member')::text, 'the system administrator gets no user id from an anonymous poll');
select ok(pg_temp.res('u-s12', (select id from a))::text !~ '(Daniel|Даниел|voters": \[)', 'nor does its creator get a name');
select is(pg_temp.res('u-s12', (select id from a)) ->> 'canSeeNames', 'false', 'names are off for an anonymous poll');

-- ---- named results ----------------------------------------------------------------------------------------------
select is(jsonb_array_length(pg_temp.vote('u-member', (select id from n), '{' || pg_temp.opt((select id from n), 0) || ',' || pg_temp.opt((select id from n), 1) || '}') -> 'myChoices'), 2, 'two choices on the multiple-choice poll');
select ok(tests.throws_code('u-s08', format('select public.poll_vote(%L::uuid, %L::uuid[])', (select id from n), '{' || pg_temp.opt((select id from n), 0) || ',' || pg_temp.opt((select id from n), 1) || ',' || pg_temp.opt((select id from n), 2) || '}'), 'PT422'), 'three are over its maximum');
select is(pg_temp.res('u-s12', (select id from n)) -> 'options' -> 0 -> 'voters' -> 0 ->> 'userId', tests.uid('u-member')::text, 'the creator sees who chose what');
select is(pg_temp.res('u-s01', (select id from n)) ->> 'canSeeNames', 'true', 'the Master Councilor (an officer of the chapter) sees the names');
select is(pg_temp.res('u-member', (select id from n)) -> 'options' -> 0 -> 'voters', 'null'::jsonb, 'a member sees counts only');

-- ---- locking and closing ----------------------------------------------------------------------------------------
select ok(tests.throws_code('u-s12', format('select public.poll_save(%L, %L::uuid, %L::jsonb)', 'post', (select anon_post from t), pg_temp.poll('single', 'anonymous', '2026-06-05T09:00:00Z')), 'PT409', 'engagementDb.errors.pollLocked'), 'once voted, the closing time cannot move earlier');
select is(pg_temp.save('u-s12', 'post', (select anon_post from t), pg_temp.poll('single', 'anonymous', '2026-06-10T09:00:00Z')) ->> 'closesAt', '2026-06-10T09:00:00.000Z', 'but it may move later');
select ok(tests.throws_code('u-member', format('select public.poll_close(%L::uuid)', (select id from n)), 'PT403'), 'a member cannot close a poll');
select is(tests.rows_as('u-s12', format('select public.poll_close(%L::uuid) as r', (select id from n))) -> 0 -> 'r' ->> 'closed', 'true', 'the Chairman closes it early (audited)');
select ok(tests.throws_code('u-member', format('select public.poll_vote(%L::uuid, %L::uuid[])', (select id from n), '{' || pg_temp.opt((select id from n), 2) || '}'), 'PT409', 'engagementDb.errors.pollClosed'), 'nobody votes after the close');

-- ---- event polls ------------------------------------------------------------------------------------------------
-- event 1 of the fixtures: published, ch-1, starts 2026-06-06 11:00 Sofia time
select ok(tests.throws_code('u-s12', format('select public.poll_save(%L, %L::uuid, %L::jsonb)', 'event', 'e2000000-0000-4000-8000-000000000001', pg_temp.poll('single', 'named', '2026-06-07T09:00:00Z')), 'PT422', 'engagementDb.errors.pollAfterEvent'), 'an event poll closes before the event starts');
create temp table ev as select (pg_temp.save('u-s12', 'event', 'e2000000-0000-4000-8000-000000000001', pg_temp.poll('single', 'named', '2026-06-05T09:00:00Z')) ->> 'id') as id;
select ok((select id from ev) is not null, 'the Chairman adds a poll to an event');
select ok(tests.throws_code('u-member', format('select public.poll_save(%L, %L::uuid, %L::jsonb)', 'event', 'e2000000-0000-4000-8000-000000000001', pg_temp.poll('single', 'named', '2026-06-05T09:00:00Z')), 'PT403'), 'a member cannot');
select is(pg_temp.vote('u-member', (select id from ev), '{' || pg_temp.opt((select id from ev), 0) || '}') ->> 'voterCount', '1', 'a member votes on the event poll');
select is(tests.rows_as('u-member', 'select public.get_event(''e2000000-0000-4000-8000-000000000001''::uuid) as r') -> 0 -> 'r' ->> 'pollId', (select id from ev), 'the event points to its poll');
select tests.set_now('2026-06-05T09:00:01Z');
select ok(tests.throws_code('u-member', format('select public.poll_vote(%L::uuid, %L::uuid[])', (select id from ev), '{}'), 'PT409', 'engagementDb.errors.pollClosed'), 'a poll is closed at its closing time');
select is(pg_temp.res('u-s07', (select id from ev)) -> 'options' -> 0 ->> 'count', '1', 'after the close everyone sees the counts');

select * from finish();
rollback;
