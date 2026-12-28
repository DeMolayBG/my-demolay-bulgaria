-- M2h.2: the purge removes only comments older than 48 months, in batches, and is idempotent.
begin;
select plan(4);

insert into public.comments (post_id, author_id, body, created_at) values
  ('a0050000-0000-4000-8000-000000000005', tests.uid('u-member'), 'Old comment.', timestamptz '2022-01-01 10:00+00'),
  ('a0050000-0000-4000-8000-000000000005', tests.uid('u-member'), 'Recent comment.', timestamptz '2026-05-30 10:00+00');
select tests.set_now('2026-06-01 09:00:00+00');

select is(internal.comments_purge(), 1, 'the purge removes the comment past 48 months');
select is((select count(*)::int from public.comments where body = 'Recent comment.'), 1, 'and keeps the recent one');
select is(internal.comments_purge(), 0, 'a second run removes nothing');
select throws_ok('delete from public.comments', 'PT403', 'commentsDb.errors.forbidden', 'a delete outside the purge is refused');

select * from finish();
rollback;
