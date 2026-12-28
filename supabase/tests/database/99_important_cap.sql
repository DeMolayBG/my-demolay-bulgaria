-- M2j.1: important posts. Who may set the flag, the weekly cap per audience (enforced in SQL), and the delivery that
-- ignores every switch: one in-app notification, one immediate e-mail and one push row per device of each reader.
-- Fictional subjects only; every call is rolled back with the transaction.
begin;
select plan(33);
select tests.set_now('2026-06-01T09:00:00Z');

create function pg_temp.inp(p_scope text, p_ids text, p_title text) returns text language sql as $$
  select jsonb_build_object(
    'translations', jsonb_build_object(
      'en', jsonb_build_object('title', p_title, 'summary', 'Short', 'body', 'Body text'),
      'bg', jsonb_build_object('title', p_title || ' (bg)', 'summary', 'Кратко', 'body', 'Текст')),
    'audience', jsonb_build_object('scope', p_scope, 'chapterIds', p_ids::jsonb, 'visibility', 'all_members'),
    'pinned', false, 'attachments', '[]'::jsonb, 'relatedIds', '[]'::jsonb, 'photos', '[]'::jsonb, 'publicMirror', false)::text $$;
create function pg_temp.mk(p text, p_title text, p_scope text default 'chapter', p_ids text default '["c0a00000-0000-4000-8000-000000000001"]') returns text language sql as $$
  select tests.rows_as(p, format('select public.create_post(%L::jsonb) as r', pg_temp.inp(p_scope, p_ids, p_title))) -> 0 -> 'r' ->> 'id' $$;
create function pg_temp.flags(p_id text, p_important boolean, p_ack boolean default false) returns text language sql as $$
  select format('select public.post_set_engagement(%L::uuid, %L, %L) as r', p_id, p_important, p_ack) $$;
create function pg_temp.publish(p text, p_id text) returns jsonb language sql as $$
  select tests.rows_as(p, format('select public.publish_post(%L::uuid) as r', p_id)) -> 0 -> 'r' $$;

-- a reader who turned e-mail and push for announcements off, and has one phone registered
select tests.set_prefs('u-member', '{"categories":{"announcements":{"inApp":true,"email":false,"push":false}},"digest":"weekly"}');
select tests.rows_as('u-member', $$select public.push_subscribe('https://push.example.org/u-member-1', 'p256dh-key', 'auth-key', 'Test phone')$$);

-- ---- who sets the flag ----------------------------------------------------------------------------------------
create temp table p as select pg_temp.mk('u-s12', 'Important one') as a, pg_temp.mk('u-s12', 'Important two') as b,
  pg_temp.mk('u-s12', 'Important three') as c, pg_temp.mk('u-member', 'Member draft') as m;
select is(tests.rows_as('u-s12', pg_temp.flags((select a from p), true)) -> 0 -> 'r' ->> 'important', 'true', 'the Chairman marks a draft important');
select is(tests.rows_as('u-s01', pg_temp.flags((select b from p), true)) -> 0 -> 'r' ->> 'important', 'true', 'the Master Councilor (a publisher of the chapter) marks one too');
select ok(tests.throws_code('u-member', pg_temp.flags((select m from p), true), 'PT403'), 'a member cannot mark the own draft important');
select is(tests.rows_as('u-member', pg_temp.flags((select m from p), false, true)) -> 0 -> 'r' ->> 'ackRequired', 'true', 'but may ask readers to confirm');
select ok(tests.throws_code('u-officer', pg_temp.flags((select c from p), true), 'PT403'), 'the Scribe (no post.publish) cannot mark a post important');
select ok(tests.throws_code('x-senior', pg_temp.flags((select c from p), true), 'PT404'), 'a senior cannot touch another author''s draft');
select ok(tests.throws_code('u-par1', pg_temp.flags((select c from p), true), 'PT404'), 'nor a parent');
select ok(tests.throws_code('u-s08', pg_temp.flags((select c from p), true), 'PT404'), 'nor a minor member');
select ok(tests.throws_code('u-p01', pg_temp.flags((select c from p), true), 'PT404'), 'nor the Master Councilor of another chapter');
select ok(tests.throws_code('anon', pg_temp.flags((select c from p), true), '42501'), 'anon cannot call it');
select ok(tests.throws_code('u-s12', format('select public.post_set_engagement(%L::uuid, false, true, 5)', (select c from p)), 'PT422', 'engagementDb.errors.reminderDays'), 'the reminder is 1, 3 or 7 days');
select is((select count(*)::int from public.audit_log where action = 'post.engagement_set' and entity_id in ((select a from p), (select b from p), (select m from p))), 3, 'each change writes one audit row');

-- ---- publish: delivery whatever the switches --------------------------------------------------------------------
select is(pg_temp.publish('u-s12', (select a from p)) ->> 'status', 'published', 'the first important post is published');
select is((select count(*)::int from public.notifications where user_id = tests.uid('u-member') and dedupe_key = 'important:' || (select a from p)), 1, 'the reader gets one in-app notification');
select is((select mode from public.email_outbox where user_id = tests.uid('u-member') and key = 'messages.notifications.postImportant'), 'immediate', 'and one immediate e-mail, although e-mail is off and the digest weekly');
select is((select title_key from public.push_outbox where user_id = tests.uid('u-member')), 'push.titles.important', 'and one push row for the phone, although push is off');
select is((select link from public.push_outbox where user_id = tests.uid('u-member')), '/news/' || (select a from p), 'the push row carries the in-app link only');
select is((select count(*)::int from public.notifications where user_id = tests.uid('u-s12') and dedupe_key = 'important:' || (select a from p)), 0, 'the publisher is not told about the own post');
select is((select count(*)::int from public.notifications where user_id = tests.uid('u-p01') and dedupe_key = 'important:' || (select a from p)), 0, 'another chapter is not told');

-- ---- the cap: 5 per chapter per rolling 7 days (owner 2026-12-28) ------------------------------------------------
select is(tests.rows_as('u-s12', $$select public.important_cap_left('chapter', array['c0a00000-0000-4000-8000-000000000001'::uuid]) as r$$) -> 0 -> 'r', '{"cap": 5, "left": 4}'::jsonb, 'the composer sees four left');
select is(pg_temp.publish('u-s12', (select b from p)) ->> 'important', 'true', 'the second important post is published');
create function pg_temp.important_out(p_title text) returns text language plpgsql as $$
declare v_id text;
begin
  v_id := pg_temp.mk('u-s12', p_title);
  perform tests.rows_as('u-s12', pg_temp.flags(v_id, true));
  return pg_temp.publish('u-s12', v_id) ->> 'important';
end $$;
select is(array[pg_temp.important_out('Important three b'), pg_temp.important_out('Important four'), pg_temp.important_out('Important five')],
  array['true', 'true', 'true'], 'three more go out: five in the week');
select is(tests.rows_as('u-s12', $$select public.important_cap_left('chapter', array['c0a00000-0000-4000-8000-000000000001'::uuid]) as r$$) -> 0 -> 'r' ->> 'left', '0', 'none left');
select is(tests.rows_as('u-s12', pg_temp.flags((select c from p), true)) -> 0 -> 'r' ->> 'important', 'true', 'a third draft may still be marked');
select ok(tests.throws_code('u-s12', format('select public.publish_post(%L::uuid)', (select c from p)), 'PT409', 'engagementDb.errors.importantCap'), 'but publishing it is over the cap (PT409)');
select is(tests.rows_as('u-member', $$select public.important_cap_left('chapter', array['c0a00000-0000-4000-8000-000000000001'::uuid]) as r$$) -> 0 -> 'r' -> 'left', 'null'::jsonb, 'a member without post.publish sees no count');
select is(tests.rows_as('u-p01', $$select public.important_cap_left('chapter', array['c0a00000-0000-4000-8000-000000000002'::uuid]) as r$$) -> 0 -> 'r' ->> 'left', '5', 'another chapter has its own cap');
select is(tests.rows_as('x-nat-officer', $$select public.important_cap_left('national', '{}') as r$$) -> 0 -> 'r' ->> 'left', '5', 'the national cap is separate');
create temp table d as select pg_temp.mk('u-s12', 'Plain news') as id;
select is(pg_temp.publish('u-s12', (select id from d)) ->> 'important', 'false', 'a plain post is published');
select ok(tests.throws_code('u-s12', pg_temp.flags((select id from d), true), 'PT409', 'engagementDb.errors.importantCap'),
  'marking a published post important afterwards is checked against the cap too');
select tests.set_now('2026-06-08T09:30:00Z');
select is(pg_temp.publish('u-s12', (select c from p)) ->> 'important', 'true', 'seven days later the sixth goes out');
select is((select count(*)::int from public.notifications where user_id = tests.uid('u-member') and dedupe_key like 'important:%'), 6, 'the reader got six important notifications in all');
select is((select count(*)::int from public.push_outbox where title_key = 'push.titles.important' and link !~ '^/news/[0-9a-f-]+$'), 0, 'no push row carries more than the link');

select * from finish();
rollback;
