-- M2j decision 7 follow-up (20260101990500): a linked parent turns off a minor's phone notifications, per category or
-- all. Only a linked parent, only for a minor; audited with the switches only; applied where every push is queued;
-- the minor's push_status says what is off; the switch lapses at 18.
begin;
select plan(20);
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
create temp table audit_mark as select coalesce(max(seq), 0) as seq from public.audit_log;
grant select on audit_mark to public;
create function pg_temp.audits() returns int language sql as $$
  select count(*)::int from public.audit_log l where l.seq > (select seq from audit_mark) and l.action = 'parent.minor_push_changed'
$$;

insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
values (tests.uid('u-member'), 'https://push.example.org/fictional-minor', 'k', 'a');

-- who
select is(jsonb_array_length(pg_temp.call('u-parent', 'public.parent_minor_push_list()')), 1, 'a parent lists the linked minor');
select is(pg_temp.call('u-parent', 'public.parent_minor_push_list()') -> 0 ->> 'childId', tests.uid('u-member')::text, 'the linked child');
select is(pg_temp.call('u-parent', 'public.parent_minor_push_list()') -> 0 ->> 'allOff', 'false', 'everything on by default');
select is(pg_temp.call('x-parent-unlinked', 'public.parent_minor_push_list()'), '[]'::jsonb, 'a parent without a link lists nobody');
select is(pg_temp.call('u-member', 'public.parent_minor_push_list()'), '[]'::jsonb, 'a member lists nobody');
select is(pg_temp.err('u-member', format('select public.parent_minor_push_set(%L, false, array[%L])', tests.uid('x-minor-unlinked'), 'events')),
  'PT403|dbCore.errors.forbidden', 'a member cannot set anything');
select is(pg_temp.err('u-parent', format('select public.parent_minor_push_set(%L, false, array[%L])', tests.uid('u-s03'), 'events')),
  'PT404|dbCore.errors.notFound', 'a parent cannot set another family''s child');
select is(pg_temp.err('u-parent', format('select public.parent_minor_push_set(%L, false, array[%L])', tests.uid('u-member'), 'chat')),
  'PT422|dbCore.errors.invalidInput', 'chat has no phone switch');

-- one category off
select is(pg_temp.call('u-parent', format('public.parent_minor_push_set(%L, false, array[%L, %L], %L)', tests.uid('u-member'), 'events', 'events',
  '00000000-0000-4000-8000-0000000099a1')) -> 'offCategories', '["events"]'::jsonb, 'the parent turns events off');
select is(pg_temp.audits(), 1, 'one audit row');
select is((select metadata from public.audit_log l where l.seq > (select seq from audit_mark) and l.action = 'parent.minor_push_changed'),
  '{"allOff": false, "categories": ["events"]}'::jsonb, 'with the switches only');
do $$ begin
  perform pg_temp.call('u-parent', format('public.parent_minor_push_set(%L, false, array[%L], %L)', tests.uid('u-member'), 'events',
    '00000000-0000-4000-8000-0000000099a1'));
end $$;
select is(pg_temp.audits(), 1, 'a replay writes nothing');
select is(internal.push_enqueue(tests.uid('u-member'), 'events', 'push.titles.events', '{"to":"/events"}'), 0, 'no phone notification for events');
select is(internal.push_enqueue(tests.uid('u-member'), 'announcements', 'push.titles.announcements', '{"to":"/news"}'), 1, 'other categories still go');
select is(pg_temp.call('u-member', 'public.push_status(null)') -> 'parentOff', '{"allOff": false, "categories": ["events"]}'::jsonb,
  'the minor sees what the parent turned off');

-- all off
select is(pg_temp.call('u-parent', format('public.parent_minor_push_set(%L, true, null)', tests.uid('u-member'))) ->> 'allOff', 'true', 'the parent turns everything off');
select is(internal.push_enqueue(tests.uid('u-member'), 'announcements', 'push.titles.important', '{"to":"/news"}'), 0, 'important posts too: nothing goes to the phone');
select is(pg_temp.call('u-member', 'public.push_test()') ->> 'queued', '0', 'not even the test notification');

-- at 18 the switch lapses
update public.member_private set birth_date = '2000-01-15' where user_id = tests.uid('u-member');
select is(internal.push_enqueue(tests.uid('u-member'), 'events', 'push.titles.events', '{"to":"/events"}'), 1, 'an adult gets phone notifications again');
select is(pg_temp.err('anon', 'select public.parent_minor_push_list()'), '42501|permission denied for function parent_minor_push_list', 'anon has no call');

select * from finish();
rollback;
