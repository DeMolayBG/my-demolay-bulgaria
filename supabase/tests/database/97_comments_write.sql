-- M2h.2: writing a comment. Trimmed plain text of 1 to 1000 characters; idempotent by request id; 10 per
-- 10 minutes and 100 a day (PT409 rate_limited); a suspended account refused; the post's author notified once
-- while unread, without body or name; the author deletes the own comment only, leaving a tombstone.
begin;
select plan(17);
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
create function pg_temp.post(n int) returns uuid language sql immutable as $$
  select ('a0' || lpad(n::text, 2, '0') || '0000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid
$$;
create function pg_temp.add(p text, n int, body text) returns uuid language sql as $$
  select (pg_temp.call(p, format('public.add_comment(%L, %L, %L)', 'post', pg_temp.post(n), body)) ->> 'id')::uuid
$$;
create function pg_temp.list(p text, n int) returns jsonb language sql as $$
  select pg_temp.call(p, format('public.list_comments(%L, %L)', 'post', pg_temp.post(n)))
$$;

create temp table ids (k text primary key, v uuid);
insert into ids values ('first', pg_temp.add('u-member', 5, '  Looking forward to it.  '));
select is((select body from public.comments where id = (select v from ids where k = 'first')), 'Looking forward to it.', 'the body is trimmed');
select is(pg_temp.err('u-member', format('select public.add_comment(%L, %L, %L)', 'post', pg_temp.post(5), '   ')), 'PT422|commentsDb.errors.invalidBody', 'an empty comment is refused');
select is(pg_temp.err('u-member', format('select public.add_comment(%L, %L, %L)', 'post', pg_temp.post(5), repeat('a', 1001))), 'PT422|commentsDb.errors.invalidBody', 'more than 1000 characters is refused');
select is(pg_temp.err('u-member', format('select public.add_comment(%L, %L, %L)', 'post', pg_temp.post(5), 'bell' || chr(7))), 'PT422|commentsDb.errors.invalidBody', 'control characters are refused');
select is(pg_temp.call('u-member', format('public.add_comment(%L, %L, %L, %L)', 'post', pg_temp.post(5), 'Once.', '11111111-1111-4111-8111-111111111111')) ->> 'id',
          pg_temp.call('u-member', format('public.add_comment(%L, %L, %L, %L)', 'post', pg_temp.post(5), 'Once.', '11111111-1111-4111-8111-111111111111')) ->> 'id',
          'the same request id returns the same comment');
select is((select count(*)::int from public.comments where body = 'Once.'), 1, 'and writes it once');

-- the notification to the post's author (u-s12 wrote post 5)
select is((select count(*)::int from public.notifications where user_id = tests.uid('u-s12') and dedupe_key = 'comment:' || pg_temp.post(5)), 1, 'the post''s author has one notification for the post');
select is((select title ->> 'key' from public.notifications where user_id = tests.uid('u-s12') and dedupe_key = 'comment:' || pg_temp.post(5)), 'commentsDb.notifications.newComment.title', 'with the new-comment key');
select is((select title -> 'params' || body -> 'params' from public.notifications where user_id = tests.uid('u-s12') and dedupe_key = 'comment:' || pg_temp.post(5)), '{}'::jsonb, 'and no body or name in its params');
select is((select count(*)::int from public.notifications where user_id = tests.uid('u-member') and dedupe_key = 'comment:' || pg_temp.post(5)), 0, 'the commenter is not notified');

-- delete: the author only, a tombstone
select is(pg_temp.err('u-officer', format('select public.delete_comment(%L)', (select v from ids where k = 'first'))), 'PT403|commentsDb.errors.forbidden', 'no one else deletes a comment');
select is(pg_temp.call('u-member', format('public.delete_comment(%L)', (select v from ids where k = 'first'))) ->> 'deleted', 'true', 'the author deletes the own comment');
select is((select body from public.comments where id = (select v from ids where k = 'first')), '', 'the body is blanked');
select is((select x from jsonb_array_elements(pg_temp.list('u-officer', 5) -> 'items') x where x ->> 'id' = (select v from ids where k = 'first')::text) - 'createdAt' - 'id', '{"author":null,"body":null,"hidden":false,"hiddenReason":null,"deleted":true,"mine":false}'::jsonb, 'readers see a deleted marker only');
select throws_ok(format('update public.comments set body = %L where id = %L', 'edited', (select v from ids where k = 'first')), 'PT403', 'commentsDb.errors.forbidden', 'the guard refuses an edit');

-- rate limit: 10 in 10 minutes
select pg_temp.add('u-officer', 5, 'Comment ' || g) from generate_series(1, 10) g;
select is(pg_temp.err('u-officer', format('select public.add_comment(%L, %L, %L)', 'post', pg_temp.post(5), 'One more')), 'PT409|commentsDb.errors.rateLimited', 'the 11th comment in 10 minutes is refused');

-- a suspended account
update public.members set status = 'suspended' where user_id = tests.uid('u-treasurer');
select is(pg_temp.err('u-treasurer', format('select public.add_comment(%L, %L, %L)', 'post', pg_temp.post(5), 'Hello')), 'PT403|dbCore.errors.forbidden', 'a suspended account is refused');

select * from finish();
rollback;
