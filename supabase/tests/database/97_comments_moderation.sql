-- M2h.2: hiding. The post's approvers hide (the Chairman for the chapter's post, the national approver for a
-- national post, the system administrator anywhere); the author of the post, a Chairman of another chapter
-- and a treasurer do not. Ordinary readers see a marker without body or author; the moderator sees the body.
-- Each hide and show-again writes one audit row without text; counts leave hidden comments out.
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
create temp table audit_mark as select coalesce(max(seq), 0) as seq from public.audit_log;
create function pg_temp.audit_since(a text) returns int language sql as $$
  select count(*)::int from public.audit_log l where l.seq > (select seq from audit_mark) and l.action = a
$$;

create temp table ids (k text primary key, v uuid);
insert into ids values ('c5', pg_temp.add('u-member', 5, 'Rude remark on the chapter post.'));
insert into ids values ('c1', pg_temp.add('u-member', 1, 'Rude remark on the national post.'));
insert into ids values ('c6', pg_temp.add('u-officer', 6, 'A remark on my own post.'));
insert into ids values ('c3', pg_temp.add('u-member', 3, 'A remark on the joint evening.'));

select is(pg_temp.err('u-s12', format('select public.hide_comment(%L, %L)', (select v from ids where k = 'c6'), 'spam')), 'no error', 'the Chairman reviewer of a chapter post hides');
select is(pg_temp.err('u-officer', format('select public.hide_comment(%L, %L)', (select v from ids where k = 'c5'), 'abuse')), 'PT403|commentsDb.errors.forbidden', 'a member who wrote posts but holds no approver rule does not');
select is(pg_temp.err('x-ch2-chairman', format('select public.hide_comment(%L, %L)', (select v from ids where k = 'c5'), 'abuse')), 'PT403|commentsDb.errors.notReadable', 'a Chairman of another chapter does not');
select is(pg_temp.err('u-treasurer', format('select public.hide_comment(%L, %L)', (select v from ids where k = 'c5'), 'abuse')), 'PT403|commentsDb.errors.forbidden', 'a treasurer does not');
select is(pg_temp.err('u-national-officer', format('select public.hide_comment(%L, %L)', (select v from ids where k = 'c5'), 'abuse')), 'PT403|commentsDb.errors.forbidden', 'the national approver does not hide on a chapter post');
select is(pg_temp.err('u-national-officer', format('select public.hide_comment(%L, %L)', (select v from ids where k = 'c1'), 'abuse')), 'no error', 'the national approver hides on a national post');
select is(pg_temp.err('u-advisor', format('select public.hide_comment(%L, %L)', (select v from ids where k = 'c5'), 'nonsense')), 'PT422|commentsDb.errors.invalidInput', 'the reason is a known code');
select is(pg_temp.call('u-advisor', format('public.hide_comment(%L, %L)', (select v from ids where k = 'c5'), 'abuse')) ->> 'hidden', 'true', 'the Chairman of the chapter hides');
select is(pg_temp.err('u-admin', format('select public.hide_comment(%L, %L)', (select v from ids where k = 'c3'), 'other')), 'no error', 'the system administrator hides anywhere');
select is(pg_temp.audit_since('comment.hidden'), 4, 'one audit row per hide');
select ok((select bool_and(l.metadata ? 'postId' and not (l.metadata::text ilike '%remark%') and not (l.summary::text ilike '%remark%'))
             from public.audit_log l where l.seq > (select seq from audit_mark) and l.action = 'comment.hidden'), 'the audit rows hold ids and the reason, no text');
select ok(tests.notified(tests.uid('u-member'), 'commentsDb.notifications.commentHidden'), 'the comment''s author is told');

-- what readers see
select is(((select x from jsonb_array_elements(pg_temp.list('u-treasurer', 5) -> 'items') x where x ->> 'id' = (select v from ids where k = 'c5')::text)) - 'createdAt' - 'id', '{"author":null,"body":null,"hidden":true,"hiddenReason":null,"deleted":false,"mine":false}'::jsonb, 'an ordinary reader sees a marker without body or author');
select is((select x from jsonb_array_elements(pg_temp.list('u-member', 5) -> 'items') x where x ->> 'id' = (select v from ids where k = 'c5')::text) ->> 'body', 'Rude remark on the chapter post.', 'the author sees the own comment with the marker');
select is((select x from jsonb_array_elements(pg_temp.list('u-advisor', 5) -> 'items') x where x ->> 'id' = (select v from ids where k = 'c5')::text) ->> 'hiddenReason', 'abuse', 'the moderator sees the body and the reason');
select is(pg_temp.call('u-member', format('public.comment_counts(%L, %L::uuid[])', 'post', array[pg_temp.post(5)])) ->> pg_temp.post(5)::text, '0', 'counts leave hidden comments out');

-- show again
select pg_temp.call('u-advisor', format('public.unhide_comment(%L)', (select v from ids where k = 'c5')));
select is(pg_temp.audit_since('comment.unhidden'), 1, 'showing again is audited once');

select * from finish();
rollback;
