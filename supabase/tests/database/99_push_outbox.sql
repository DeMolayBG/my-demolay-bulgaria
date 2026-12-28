-- M2j.1: phone notifications. Own devices only; the push switch per category (old rows read as the defaults); the
-- outbox holds a title key and a link, nothing personal; push-send claims and reports through service_role only; a
-- device is removed after a 404/410 or three failures in a row.
-- Fictional subjects only; every call is rolled back with the transaction.
begin;
select plan(27);
select tests.set_now('2026-06-01T09:00:00Z');

create function pg_temp.sub(p text, p_endpoint text) returns jsonb language sql as $$
  select tests.rows_as(p, format('select public.push_subscribe(%L, %L, %L, %L) as r', p_endpoint, 'p256dh-' || p, 'auth-' || p, 'Fictional phone')) -> 0 -> 'r' $$;

-- ---- devices ---------------------------------------------------------------------------------------------------
select is(pg_temp.sub('u-member', 'https://push.example.org/a') ->> 'devices', '1', 'a member registers a phone');
select is(pg_temp.sub('u-member', 'https://push.example.org/b') ->> 'devices', '2', 'and a laptop');
select is(pg_temp.sub('u-s08', 'https://push.example.org/c') ->> 'devices', '1', 'a minor member registers a phone');
select is(pg_temp.sub('u-par1', 'https://push.example.org/d') ->> 'devices', '1', 'a parent registers a phone');
select ok(tests.throws_code('u-member', $$select public.push_subscribe('http://push.example.org/x', 'k', 'a')$$, 'PT422', 'engagementDb.errors.pushEndpoint'), 'a plain-http endpoint is refused');
select ok(tests.throws_code('anon', $$select public.push_subscribe('https://push.example.org/x', 'k', 'a')$$, '42501'), 'anon cannot register');
select is(jsonb_array_length(tests.rows_as('u-s08', 'select id from public.push_subscriptions')), 1, 'a member lists the own devices only');
select ok(tests.throws_code('u-member', 'select p256dh from public.push_subscriptions', '42501'), 'the device keys are not readable');
select ok(tests.throws_code('u-member', $$insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values (auth.uid(), 'https://push.example.org/z', 'k', 'a')$$, '42501'), 'nobody writes the table directly');
select ok(tests.throws_code('u-admin', 'select * from public.push_outbox', '42501'), 'the outbox is not readable by signed-in users, administrators included');
select is(tests.rows_as('u-s08', $$select public.push_unsubscribe('https://push.example.org/a') as r$$) -> 0 -> 'r' ->> 'removed', 'false', 'a member cannot remove another member''s device');
select is(tests.rows_as('u-member', $$select public.push_status('https://push.example.org/a') as r$$) -> 0 -> 'r' ->> 'subscribed', 'true', 'the device knows it is registered');

-- ---- the switch per category -----------------------------------------------------------------------------------
select is(internal.prefs_json(tests.uid('u-member')) -> 'categories' -> 'announcements' ->> 'push', 'true', 'push for announcements is on by default');
select is(internal.prefs_json(tests.uid('u-member')) -> 'categories' -> 'resources' ->> 'push', 'true', 'push for resources is on by default too (owner 2026-12-28)');
select is(internal.notify_users(array[tests.uid('u-member'), tests.uid('u-s08')], 'announcements', 'messages.notifications.postPublished', '{"title":"Secret title","summary":"x"}', '{"to":"/news/abc"}'), 2, 'an announcement goes out');
select is((select count(*)::int from public.push_outbox where title_key = 'push.titles.announcements'), 3, 'one push row per device (two phones and a laptop)');
select is((select count(*)::int from public.push_outbox o where (to_jsonb(o)::text) ~ 'Secret title'), 0, 'no push row carries the title of the post');
select tests.set_prefs('u-member', '{"categories":{"resources":{"inApp":true,"email":false,"push":false}}}');
select is(internal.notify_users(array[tests.uid('u-member')], 'resources', 'messages.notifications.postPublished', '{"title":"t","summary":"x"}', null), 1, 'a resource notice goes out');
select is((select count(*)::int from public.push_outbox where category = 'resources'), 0, 'with no push, as the member chose');
select is(tests.rows_as('u-member', format('select public.notification_preferences_update(%L::jsonb) as r',
  jsonb_set(internal.prefs_json(tests.uid('u-member')), '{categories,announcements,push}', 'false'))) -> 0 -> 'r' -> 'categories' -> 'announcements' ->> 'push', 'false', 'a member turns push for announcements off');
select is(tests.rows_as('u-member', format('select public.notification_preferences_update(%L::jsonb) as r',
  jsonb_build_object('digest', 'off', 'categories', (select jsonb_object_agg(k, v - 'push') from jsonb_each(internal.prefs_json(tests.uid('u-member')) -> 'categories') x(k, v))))) -> 0 -> 'r' -> 'categories' -> 'announcements' ->> 'push', 'false', 'saving without push keeps the stored switch');
select ok(tests.throws_code('u-member', 'insert into public.push_outbox (subscription_id, user_id, category, title_key) values (gen_random_uuid(), auth.uid(), ''account'', ''push.titles.account'')', '42501'), 'nobody queues push directly');

-- ---- push-send ---------------------------------------------------------------------------------------------------
select ok(tests.throws_code('u-admin', 'select * from public.push_claim(10, ''w'')', '42501'), 'only service_role claims');
select is(jsonb_array_length(tests.rows_as('service', 'select * from public.push_claim(10, ''w'')')), 3, 'push-send claims the three rows with their keys and language');
select is(tests.rows_as('service', format('select public.push_complete(%L::uuid, %L) as r',
  (select o.id from public.push_outbox o join public.push_subscriptions s on s.id = o.subscription_id where s.endpoint = 'https://push.example.org/b'), 'gone')) -> 0 -> 'r' ->> 'deviceRemoved', 'true', 'a 410 removes the device');
select tests.rows_as('service', format('select public.push_complete(%L::uuid, %L)', o.id, 'transient')) from public.push_outbox o
  join public.push_subscriptions s on s.id = o.subscription_id where s.endpoint = 'https://push.example.org/c';
update public.push_subscriptions set failures = 2 where endpoint = 'https://push.example.org/a';
select is(tests.rows_as('service', format('select public.push_complete(%L::uuid, %L) as r',
  (select o.id from public.push_outbox o join public.push_subscriptions s on s.id = o.subscription_id where s.endpoint = 'https://push.example.org/a'), 'transient')) -> 0 -> 'r' ->> 'deviceRemoved', 'true', 'the third failure in a row removes the device');
select is((select string_agg(endpoint, ',' order by endpoint) from public.push_subscriptions), 'https://push.example.org/c,https://push.example.org/d', 'two devices remain');

select * from finish();
rollback;
