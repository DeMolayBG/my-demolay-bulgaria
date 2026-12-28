-- Owner follow-ups 2026-12-28, item 4: reinstating a suspended member does not restore the roles or the special
-- permissions that the suspension ended; an administrator grants them again.
begin;
select plan(8);
select tests.set_now('2026-12-28T09:00:00Z');

create function pg_temp.set_status(p text, target text, to_status text) returns jsonb language sql as $$
  select tests.rows_as(p, format('select public.set_member_status(tests.uid(%L), %L, %L) as r', target, to_status, 'A valid reason')) -> 0 -> 'r'
$$;
create function pg_temp.open_roles() returns int language sql as $$
  select count(*)::int from public.role_assignments where user_id = tests.uid('u-treasurer') and ended_at is null
$$;

alter table public.special_assignments disable trigger require_audit;
insert into public.special_assignments (user_id, permission, scope_level, chapter_ids, starts_at, ends_at, reason)
values (tests.uid('u-treasurer'), 'event.create', 'chapter', array['c0a00000-0000-4000-8000-000000000001']::uuid[],
        '2026-12-27T00:00:00Z', '2027-01-10T00:00:00Z', 'Test grant');
alter table public.special_assignments enable trigger require_audit;
create temp table mark as select coalesce(max(seq), 0) as seq from public.audit_log;

select ok(pg_temp.open_roles() > 0, 'the treasurer holds an open role before the suspension');
select is(pg_temp.set_status('u-admin', 'u-treasurer', 'suspended') #>> '{account,status}', 'suspended', 'a system administrator suspends the treasurer');
select is(pg_temp.open_roles(), 0, 'the suspension ends every role');
select is(pg_temp.set_status('u-admin', 'u-treasurer', 'active') #>> '{account,status}', 'active', 'and reinstates the treasurer');
select is(pg_temp.open_roles(), 0, 'reinstating restores no role');
select is((select count(*)::int from public.special_assignments where user_id = tests.uid('u-treasurer') and revoked_at is null), 0,
  'reinstating restores no special permission');
select is((select count(*)::int from public.audit_log a where a.seq > (select seq from mark) and a.action in ('role.assigned', 'special_assignment.created')), 0,
  'no grant is written by the reinstatement');
select is((select count(*)::int from internal.effective_grants_for(tests.uid('u-treasurer'), internal.now()) g
            where g.permission = 'payment.record'), 0, 'the treasurer''s office permissions stay off until granted again');

select * from finish();
rollback;
