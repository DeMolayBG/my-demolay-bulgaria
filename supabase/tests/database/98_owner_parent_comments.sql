-- Follow-up of M2h.2: comments on parents' posts (20260101985010). The read rule is the parents' post's own and only
-- a published post takes comments; moderators are the holders of parents.moderate and the system administrators;
-- the author (a parent) is told with the parents' keys; the key cascades; get_parent_post reads one post.
begin;
select plan(24);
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
create function pg_temp.submit(p text, title text) returns uuid language sql as $$
  select (pg_temp.call(p, format('public.submit_parent_post(%L)',
    jsonb_build_object('kind', 'idea', 'title', title, 'body', 'A fictional idea for the parents.'))) ->> 'id')::uuid
$$;
create temp table audit_mark as select coalesce(max(seq), 0) as seq from public.audit_log;
create temp table ids (k text primary key, v uuid);
grant select, insert on ids to public;
grant select on audit_mark to public;

insert into ids values ('pub', pg_temp.submit('u-parent', 'Fictional published'));
insert into ids values ('pending', pg_temp.submit('u-parent', 'Fictional pending'));
insert into ids values ('gone', pg_temp.submit('u-par1', 'Fictional withdrawn'));
do $$ begin
  perform pg_temp.call('x-nat-officer', format('public.approve_parent_post(%L)', (select v from ids where k = 'pub')));
  perform pg_temp.call('x-nat-officer', format('public.approve_parent_post(%L)', (select v from ids where k = 'gone')));
  perform pg_temp.call('u-par1', format('public.withdraw_parent_post(%L)', (select v from ids where k = 'gone')));
end $$;

create function pg_temp.add(p text, k text, body text) returns uuid language sql as $$
  select (pg_temp.call(p, format('public.add_comment(%L, %L, %L)', 'parent_post', (select v from ids where ids.k = $2), body)) ->> 'id')::uuid
$$;
create function pg_temp.list(p text, k text) returns jsonb language sql as $$
  select pg_temp.call(p, format('public.list_comments(%L, %L)', 'parent_post', (select v from ids where ids.k = $2)))
$$;

-- read rule
insert into ids values ('c1', pg_temp.add('u-member', 'pub', 'A member''s comment on a parents'' idea.'));
select isnt((select v from ids where k = 'c1'), null, 'a member comments on a published parents'' post');
select isnt(pg_temp.add('u-par1', 'pub', 'Another parent agrees.'), null, 'another parent comments too');
select is(jsonb_array_length(pg_temp.list('u-advisor', 'pub') -> 'items'), 2, 'everyone who reads the post reads its comments');
select is(pg_temp.err('u-member', format('select public.list_comments(%L, %L)', 'parent_post', (select v from ids where k = 'pending'))),
  'PT403|commentsDb.errors.notReadable', 'a pending parents'' post is not readable by a member');
select is(pg_temp.err('u-parent', format('select public.add_comment(%L, %L, %L)', 'parent_post', (select v from ids where k = 'pending'), 'Hi')),
  'PT403|commentsDb.errors.postNotPublished', 'its author reads it, but it takes no comment until published');
select is(pg_temp.err('u-member', format('select public.add_comment(%L, %L, %L)', 'parent_post', (select v from ids where k = 'gone'), 'Hi')),
  'PT403|commentsDb.errors.notReadable', 'a withdrawn post is gone for everyone but its author');
select is(pg_temp.err('u-member', format('select public.list_comments(%L, %L)', 'parent_post', gen_random_uuid())),
  'PT403|commentsDb.errors.notReadable', 'an unknown parents'' post answers as an unreadable one');

-- the author is told, in the parents' keys, with the parents' link
select is((select count(*)::int from public.notifications n
            where n.user_id = tests.uid('u-parent') and n.title ->> 'key' = 'commentsDb.notifications.newParentComment.title'
              and n.link ->> 'to' = '/parents?post=' || (select v from ids where k = 'pub')::text), 1,
  'the author gets one notification for two comments (one unread per post)');
select is((select count(*)::int from public.notifications n
            where n.title ->> 'key' = 'commentsDb.notifications.newParentComment.title' and n.title -> 'params' <> '{}'::jsonb), 0,
  'the notification carries no name and no text');

-- moderators
select is(pg_temp.list('u-member', 'pub') ->> 'canHide', 'false', 'a member does not moderate');
select is(pg_temp.list('u-advisor', 'pub') ->> 'canHide', 'false', 'nor does a Chapter Chairman');
select is(pg_temp.list('x-nat-officer', 'pub') ->> 'canHide', 'true', 'the National Secretary (parents.moderate) moderates');
select is(pg_temp.list('u-admin', 'pub') ->> 'canHide', 'true', 'and so does the system administrator');
select is(pg_temp.err('u-advisor', format('select public.hide_comment(%L, %L)', (select v from ids where k = 'c1'), 'spam')),
  'PT403|commentsDb.errors.forbidden', 'a Chairman cannot hide a comment on a parents'' post');
select is(pg_temp.call('x-nat-officer', format('public.hide_comment(%L, %L)', (select v from ids where k = 'c1'), 'spam')) ->> 'hidden',
  'true', 'the moderator hides it');
select is((select metadata from public.audit_log l where l.seq > (select seq from audit_mark) and l.action = 'comment.hidden'),
  jsonb_build_object('parentPostId', (select v from ids where k = 'pub'), 'reason', 'spam'), 'one audit row with the post id and the reason, no text');
select is((select x ->> 'body' from jsonb_array_elements(pg_temp.list('u-par1', 'pub') -> 'items') x where x ->> 'id' = (select v from ids where k = 'c1')::text), null, 'other readers see no body of a hidden comment');
select is(pg_temp.call('u-par1', format('public.comment_counts(%L, %L::uuid[])', 'parent_post',
    array[(select v from ids where k = 'pub'), (select v from ids where k = 'pending')])),
  jsonb_build_object((select v from ids where k = 'pub')::text, 1), 'counts leave out hidden comments and posts that are not published');

-- get_parent_post
select is(pg_temp.call('u-member', format('public.get_parent_post(%L)', (select v from ids where k = 'pub'))) ->> 'status', 'published',
  'a member reads one published parents'' post');
select is(pg_temp.err('u-member', format('select public.get_parent_post(%L)', (select v from ids where k = 'pending'))),
  'PT404|dbCore.errors.notFound', 'a pending one answers as unknown');
select is(pg_temp.call('u-parent', format('public.get_parent_post(%L)', (select v from ids where k = 'pending'))) ->> 'status', 'pending',
  'its author reads it');
select is(pg_temp.err('anon', format('select public.get_parent_post(%L)', (select v from ids where k = 'pub'))),
  '42501|permission denied for function get_parent_post', 'anon has no read');

-- the key
select throws_ok(format('insert into public.comments (parent_post_id, author_id, body) values (%L, %L, %L)',
  gen_random_uuid(), tests.uid('u-member'), 'x'), '23503', null, 'a comment needs an existing parents'' post');
delete from public.parent_posts where id = (select v from ids where k = 'pub');
select is((select count(*)::int from public.comments c where c.parent_post_id = (select v from ids where k = 'pub')), 0,
  'removing a parents'' post removes its comments');

select * from finish();
rollback;
