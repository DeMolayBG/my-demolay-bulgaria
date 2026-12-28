-- M2g.8: approve, reject and withdraw: who may decide, the state machine, the reason, replay.
begin;
select plan(20);

select tests.set_now('2026-06-01 12:30:00+00');

create function pg_temp.err(p text, q text) returns text language plpgsql as $$
declare v_state text; v_msg text; v_hint text;
begin
  perform tests.as_persona(p);
  begin
    execute q;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_hint = pg_exception_hint;
    perform tests.reset();
    return v_state || '|' || v_msg || '|' || coalesce(v_hint, '');
  end;
  perform tests.reset();
  return 'no error';
end $$;
create function pg_temp.input(title text, kind text default 'idea', body text default 'A fictional idea for the parents.') returns jsonb language sql as $$
  select jsonb_build_object('kind', kind, 'title', title, 'body', body)
$$;
create function pg_temp.post(p text, title text) returns uuid language sql as $$
  select (tests.rows_as(p, format('select public.submit_parent_post(%L) as r',
    jsonb_build_object('kind', 'request', 'title', title, 'body', 'A fictional request for the parents.'))) -> 0 -> 'r' ->> 'id')::uuid
$$;
create function pg_temp.call(p text, q text) returns jsonb language sql as $$
  select tests.rows_as(p, 'select ' || q || ' as r') -> 0 -> 'r'
$$;

create temp table ids on commit drop as
select pg_temp.post('u-parent', 'Fictional one') as a, pg_temp.post('u-parent', 'Fictional two') as b, pg_temp.post('u-par1', 'Fictional three') as c;
grant select on ids to public;

-- who may decide
select is(pg_temp.err('u-member', format('select public.approve_parent_post(%L)', (select a from ids))), 'PT403|parentsDb.errors.forbidden|permission_denied', 'a member cannot approve');
select is(pg_temp.err('u-advisor', format('select public.approve_parent_post(%L)', (select a from ids))), 'PT403|parentsDb.errors.forbidden|permission_denied', 'a Chairman cannot approve');
select is(pg_temp.err('u-national-officer', format('select public.approve_parent_post(%L)', (select a from ids))), 'PT403|parentsDb.errors.forbidden|permission_denied', 'a National Coordinator cannot approve');
select is(pg_temp.err('u-parent', format('select public.approve_parent_post(%L)', (select a from ids))), 'PT403|parentsDb.errors.forbidden|permission_denied', 'the author cannot approve');
select is(pg_temp.err('x-nat-officer', format('select public.reject_parent_post(%L, %L)', (select a from ids), 'No')), 'PT422|parentsDb.errors.reasonLength|', 'a reason under 5 characters is refused');
select is(pg_temp.err('x-nat-officer', format('select public.reject_parent_post(%L, %L)', (select a from ids), repeat('r', 301))), 'PT422|parentsDb.errors.reasonLength|', 'a reason over 300 characters is refused');

-- approve
select is(pg_temp.call('x-nat-officer', format('public.approve_parent_post(%L, %L)', (select a from ids), '00000000-0000-4000-8000-0000000096c1')) ->> 'status', 'published', 'the National Secretary approves');
select is((select decided_by from public.parent_posts where id = (select a from ids)), tests.uid('x-nat-officer'), 'decided_by is the moderator');
select is((select published_at from public.parent_posts where id = (select a from ids)), '2026-06-01 12:30:00+00'::timestamptz, 'published_at is set');
select is(pg_temp.call('x-nat-officer', format('public.approve_parent_post(%L, %L)', (select a from ids), '00000000-0000-4000-8000-0000000096c1')) ->> 'id', (select a::text from ids), 'replaying the approval returns the same post');
select is((select count(*)::int from public.audit_log where action = 'parent_post.approved' and entity_id = (select a::text from ids)), 1, 'one approval audit row after the replay');
select is((select count(*)::int from public.notifications where user_id = tests.uid('u-parent') and title ->> 'key' = 'messages.notifications.parentPostApproved.title'), 1, 'the author is told once of the approval');
select is(pg_temp.err('u-admin', format('select public.approve_parent_post(%L)', (select a from ids))), 'PT409|parentsDb.errors.invalidState|', 'a published post cannot be approved again');

-- reject
select is(pg_temp.call('u-admin', format('public.reject_parent_post(%L, %L)', (select b from ids), 'Please write it as a proposal.')) ->> 'status', 'rejected', 'the system administrator rejects');
select is((select title -> 'params' from public.notifications where user_id = tests.uid('u-parent') and title ->> 'key' = 'messages.notifications.parentPostRejected.title'), '{}'::jsonb, 'the rejection notification carries no reason');
select is((select x ->> 'rejectReason' from jsonb_array_elements(pg_temp.call('u-parent', 'public.list_my_parent_posts()') -> 'items') x where x ->> 'id' = (select b::text from ids)),
  'Please write it as a proposal.', 'the author reads the reason in the own list');

-- withdraw
select is(pg_temp.err('u-par1', format('select public.withdraw_parent_post(%L)', (select a from ids))), 'PT403|parentsDb.errors.forbidden|permission_denied', 'another parent cannot withdraw a published post');
select is(pg_temp.call('u-parent', format('public.withdraw_parent_post(%L)', (select a from ids))) ->> 'status', 'withdrawn', 'the author withdraws a published post');
select is(pg_temp.err('u-parent', format('select public.withdraw_parent_post(%L)', (select b from ids))), 'PT409|parentsDb.errors.invalidState|', 'a rejected post cannot be withdrawn');
select is(pg_temp.err('u-admin', format('select public.approve_parent_post(%L)', (select a from ids))), 'PT404|dbCore.errors.notFound|', 'a withdrawn post cannot be decided');

select * from finish();
rollback;
