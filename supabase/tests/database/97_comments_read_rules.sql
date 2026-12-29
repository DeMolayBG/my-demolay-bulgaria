-- M2h.2: the read rule is the post's own. A member reads and writes on a published post of the own chapter or
-- a national one; nothing on another chapter's post, a leadership post, a draft or an archived post. A parent
-- comments where the parent reads the post. Parents' posts: 98_owner_parent_comments.sql.
begin;
select plan(14);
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

select isnt(pg_temp.add('u-member', 5, 'A comment on the chapter calendar.'), null, 'a member comments on a published post of the own chapter');
select isnt(pg_temp.add('u-member', 1, 'A comment on the national post.'), null, 'a member comments on a national post');
select is(jsonb_array_length(pg_temp.list('u-member', 5) -> 'items'), 1, 'and reads the comment back');
select is(pg_temp.err('u-member', format('select public.list_comments(%L, %L)', 'post', pg_temp.post(9))), 'PT403|commentsDb.errors.notReadable', 'another chapter''s post shows nothing');
select is(pg_temp.err('u-member', format('select public.add_comment(%L, %L, %L)', 'post', pg_temp.post(9), 'Hello')), 'PT403|commentsDb.errors.notReadable', 'and takes nothing');
select is(pg_temp.err('u-member', format('select public.list_comments(%L, %L)', 'post', pg_temp.post(8))), 'PT403|commentsDb.errors.notReadable', 'a leadership post is not readable by a member');
select is(pg_temp.err('u-member', format('select public.add_comment(%L, %L, %L)', 'post', pg_temp.post(12), 'Hello')), 'PT403|commentsDb.errors.notReadable', 'nor a draft');
select is(pg_temp.err('u-officer', format('select public.add_comment(%L, %L, %L)', 'post', pg_temp.post(17), 'Hello')), 'PT403|commentsDb.errors.postNotPublished', 'an archived post takes no comment, even from someone who reads it');
select is(pg_temp.err('u-member', format('select public.add_comment(%L, %L, %L)', 'post', gen_random_uuid(), 'Hello')), 'PT403|commentsDb.errors.notReadable', 'an unknown post answers as an unreadable one');
select isnt(pg_temp.add('u-parent', 5, 'A parent''s comment.'), null, 'a parent comments on a post the parent reads');
select is(pg_temp.err('u-parent', format('select public.add_comment(%L, %L, %L)', 'post', pg_temp.post(9), 'Hello')), 'PT403|commentsDb.errors.notReadable', 'and gets PT403 elsewhere');
select is(pg_temp.err('u-member', format('select public.add_comment(%L, %L, %L)', 'parent_post', gen_random_uuid(), 'Hello')), 'PT403|commentsDb.errors.notReadable', 'an unknown parents'' post answers as an unreadable one');
select is(pg_temp.call('x-ch2-chairman', format('public.comment_counts(%L, %L::uuid[])', 'post', array[pg_temp.post(5), pg_temp.post(9), pg_temp.post(1)])),
  jsonb_build_object(pg_temp.post(9)::text, 0, pg_temp.post(1)::text, 1), 'counts leave out posts the caller cannot read');
select is(pg_temp.err('anon', format('select public.list_comments(%L, %L)', 'post', pg_temp.post(1))), '42501|permission denied for function list_comments', 'anon has no read');

select * from finish();
rollback;
