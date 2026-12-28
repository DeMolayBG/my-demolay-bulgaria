-- M2g.8: who reads a parents' post, by every read path: the feed RPC, the own list, the queue and a direct
-- select. A pending or rejected post is read only by its author and the moderators.
begin;
select plan(26);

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
    jsonb_build_object('kind', 'proposal', 'title', title, 'body', 'A fictional proposal for the parents.'))) -> 0 -> 'r' ->> 'id')::uuid
$$;
create function pg_temp.call(p text, q text) returns jsonb language sql as $$
  select tests.rows_as(p, 'select ' || q || ' as r') -> 0 -> 'r'
$$;
create function pg_temp.sees(p text, id uuid) returns int language sql as $$
  select jsonb_array_length(tests.rows_as(p, format('select id from public.parent_posts where id = %L', id)))
$$;
create function pg_temp.in_feed(p text, id uuid) returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements(pg_temp.call(p, 'public.list_parent_posts()') -> 'items') x where x ->> 'id' = id::text)
$$;

create temp table ids on commit drop as
select pg_temp.post('u-parent', 'Fictional pending') as pend, pg_temp.post('u-parent', 'Fictional rejected') as rej, pg_temp.post('u-parent', 'Fictional published') as pub;
grant select on ids to public;
create temp table d on commit drop as
select pg_temp.call('u-admin', format('public.reject_parent_post(%L, %L)', (select rej from ids), 'Fictional reason.')) as r,
       pg_temp.call('u-admin', format('public.approve_parent_post(%L)', (select pub from ids))) as a;

-- pending and rejected
select is(pg_temp.sees('u-parent', (select pend from ids)), 1, 'the author reads the pending post by a direct select');
select is(pg_temp.sees('u-admin', (select pend from ids)), 1, 'a moderator reads it');
select is(pg_temp.sees('x-nat-officer', (select rej from ids)), 1, 'a moderator reads a rejected post');
select is(pg_temp.sees('u-par1', (select pend from ids)), 0, 'another parent does not read a pending post');
select is(pg_temp.sees('u-member', (select pend from ids)), 0, 'a member does not read a pending post');
select is(pg_temp.sees('u-advisor', (select rej from ids)), 0, 'a Chairman does not read a rejected post');
select is(pg_temp.sees('u-national-officer', (select pend from ids)), 0, 'a National Coordinator does not read a pending post');
select ok(not pg_temp.in_feed('u-member', (select pend from ids)), 'the feed leaves out a pending post');
select ok(not pg_temp.in_feed('u-parent', (select rej from ids)), 'the feed leaves out a rejected post, also for the author');
select is(jsonb_array_length(pg_temp.call('u-admin', 'public.list_pending_parent_posts()') -> 'items'), 1, 'the queue lists the one pending post');
select is(pg_temp.call('u-admin', 'public.list_pending_parent_posts()') -> 'items' -> 0 ->> 'rejectReason', null, 'the queue carries no reason');
select is(pg_temp.err('u-member', 'select public.list_pending_parent_posts()'), 'PT403|parentsDb.errors.forbidden|permission_denied', 'a member has no queue');
select is(pg_temp.err('u-advisor', 'select public.list_pending_parent_posts()'), 'PT403|parentsDb.errors.forbidden|permission_denied', 'a Chairman has no queue');

-- published: every active signed-in type reads it
select ok(pg_temp.in_feed('u-member', (select pub from ids)), 'an active member reads the published post');
select ok(pg_temp.in_feed('x-senior', (select pub from ids)), 'a senior reads it');
select ok(pg_temp.in_feed('u-advisor', (select pub from ids)), 'an advisor reads it');
select ok(pg_temp.in_feed('u-par1', (select pub from ids)), 'another parent reads it');
select is(pg_temp.sees('u-member', (select pub from ids)), 1, 'a member reads it by a direct select');
select is(pg_temp.err('x-locked-suspended', 'select public.list_parent_posts()'), 'PT403|dbCore.errors.forbidden|account_inactive', 'a suspended member reads no feed');
select is(pg_temp.sees('x-locked-suspended', (select pub from ids)), 0, 'a suspended member reads nothing by a direct select');
select is(pg_temp.sees('u-s11', (select pub from ids)), 0, 'a pending member reads nothing by a direct select');
select is(pg_temp.call('u-member', 'public.list_parent_posts()') -> 'items' -> 0 -> 'authorName' ->> 'en', (select display_name_en from public.members where user_id = tests.uid('u-parent')), 'the feed shows the author''s display name');

-- the shared read rule (internal.parent_post_visible_to) agrees with RLS
select ok(internal.parent_post_visible_to(tests.uid('u-member'), (select p from public.parent_posts p where p.id = (select pub from ids))), 'the helper: a member sees a published post');
select ok(not internal.parent_post_visible_to(tests.uid('u-member'), (select p from public.parent_posts p where p.id = (select pend from ids))), 'the helper: a member does not see a pending post');
select ok(internal.parent_post_visible_to(tests.uid('x-nat-officer'), (select p from public.parent_posts p where p.id = (select rej from ids))), 'the helper: a moderator sees a rejected post');
select ok(not internal.parent_post_visible_to(tests.uid('x-locked-suspended'), (select p from public.parent_posts p where p.id = (select pub from ids))), 'the helper: a suspended member sees nothing');

select * from finish();
rollback;
