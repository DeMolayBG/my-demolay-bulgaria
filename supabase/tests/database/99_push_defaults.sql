-- Owner rule 2026-12-28: phone notifications are on by default for everyone, in every category with a phone switch
-- (chat has none, so it stays off). A switch a member turned off stays off.
-- Fictional subjects only; every call is rolled back with the transaction.
begin;
select plan(7);

select is((select array_agg(c.key order by c.key) from jsonb_each(internal.default_notification_prefs() -> 'categories') c where not (c.value ->> 'push')::boolean),
  array['chat'], 'the default has push on in every category but chat');
delete from public.notification_prefs where user_id = tests.uid('u-member');
select is((select count(*)::int from jsonb_each(tests.rows_as('u-member', 'select public.notification_preferences_get() as r') -> 0 -> 'r' -> 'categories') c
            where (c.value ->> 'push')::boolean), 7, 'a member who never chose sees push on in the seven categories');
select ok(internal.push_wanted(tests.uid('u-member'), 'resources') and internal.push_wanted(tests.uid('u-member'), 'system'),
  'and is sent pushes for resources and system notices too');
delete from public.notification_prefs where user_id in (tests.uid('u-s08'), tests.uid('u-par1'));
select ok(internal.push_wanted(tests.uid('u-s08'), 'announcements') and internal.push_wanted(tests.uid('u-s08'), 'events'), 'a minor member gets pushes by default');
select ok(internal.push_wanted(tests.uid('u-par1'), 'announcements') and internal.push_wanted(tests.uid('u-par1'), 'events'), 'so does a parent');
select tests.set_prefs('u-member', '{"categories":{"system":{"inApp":true,"email":false,"push":false}},"digest":"off"}');
select ok(not internal.push_wanted(tests.uid('u-member'), 'system'), 'a member who turned system pushes off keeps them off');
select ok(internal.push_wanted(tests.uid('u-member'), 'resources'), 'while the other categories keep the default');

select * from finish();
rollback;
