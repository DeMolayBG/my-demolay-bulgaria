-- Owner rule 2026-12-28: everyone who can see an important post sees its named read confirmations. A post that asks for
-- confirmation without being important keeps the M2j rule (names for its author and the publishers of its audience);
-- the CSV export stays with the publishers.
-- Fictional subjects only; every call is rolled back with the transaction.
begin;
select plan(10);
select tests.set_now('2026-06-01T09:00:00Z');

create function pg_temp.inp(p_title text) returns text language sql as $$
  select jsonb_build_object(
    'translations', jsonb_build_object(
      'en', jsonb_build_object('title', p_title, 'summary', 'Short', 'body', 'Body text'),
      'bg', jsonb_build_object('title', p_title || ' (bg)', 'summary', 'Кратко', 'body', 'Текст')),
    'audience', jsonb_build_object('scope', 'chapter', 'chapterIds', '["c0a00000-0000-4000-8000-000000000001"]'::jsonb, 'visibility', 'all_members'),
    'pinned', false, 'attachments', '[]'::jsonb, 'relatedIds', '[]'::jsonb, 'photos', '[]'::jsonb, 'publicMirror', false)::text $$;
create function pg_temp.mk(p_title text, p_important boolean) returns text language plpgsql as $$
declare v_id text;
begin
  v_id := tests.rows_as('u-s12', format('select public.create_post(%L::jsonb) as r', pg_temp.inp(p_title))) -> 0 -> 'r' ->> 'id';
  perform tests.rows_as('u-s12', format('select public.post_set_engagement(%L::uuid, %L, true, 3)', v_id, p_important));
  perform tests.rows_as('u-s12', format('select public.publish_post(%L::uuid)', v_id));
  return v_id;
end $$;
create function pg_temp.status(p text, p_id text) returns jsonb language sql as $$
  select tests.rows_as(p, format('select public.post_ack_status(%L::uuid) as r', p_id)) -> 0 -> 'r' $$;

create temp table p as select pg_temp.mk('Important, please confirm', true) as imp, pg_temp.mk('Please confirm', false) as plain;
select tests.rows_as('u-member', format('select public.post_ack(%L::uuid)', (select imp from p)));

-- ---- an important post: names for every reader ----------------------------------------------------------------
select is(pg_temp.status('u-member', (select imp from p)) ->> 'named', 'true', 'a reader of an important post sees the names');
select ok(pg_temp.status('u-member', (select imp from p)) -> 'ackedList' @> jsonb_build_array(jsonb_build_object('userId', tests.uid('u-member'))),
  'the confirmed list names who confirmed');
select ok(jsonb_array_length(pg_temp.status('u-member', (select imp from p)) -> 'pendingList') > 0, 'and who has not yet');
select is(pg_temp.status('u-officer', (select imp from p)) ->> 'named', 'true', 'the Scribe (not a publisher) sees them too');
select is(pg_temp.status('x-senior', (select imp from p)) ->> 'named', 'true', 'so does a senior of the chapter');
select ok(pg_temp.status('u-member', (select imp from p))::text !~ '(@example|\+359)', 'the lists carry no contact data');
select ok(tests.throws_code('u-p01', format('select public.post_ack_status(%L::uuid)', (select imp from p)), 'PT404'), 'a member of another chapter cannot see the post or its names');
select ok(tests.throws_code('u-member', format('select public.post_ack_export(%L::uuid)', (select imp from p)), 'PT403'), 'the export stays with the publishers');

-- ---- a post that is not important: the M2j rule ----------------------------------------------------------------
select is(pg_temp.status('u-member', (select plain from p)) ->> 'named', 'false', 'a reader of a plain post gets the counts only');
select is(pg_temp.status('u-s01', (select plain from p)) ->> 'named', 'true', 'its publishers still see the names');

select * from finish();
rollback;
