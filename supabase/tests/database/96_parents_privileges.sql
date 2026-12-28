-- M2g.8: hygiene of the parents' feed objects: function settings and grants, RLS and grants of the table,
-- the audit registration and the audit chain.
begin;
select plan(11);

create temp table par_fns on commit drop as
select p.oid, n.nspname as schema, p.proname as name
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where (n.nspname = 'public' and p.proname in ('submit_parent_post', 'withdraw_parent_post', 'approve_parent_post', 'reject_parent_post',
          'list_parent_posts', 'list_my_parent_posts', 'list_pending_parent_posts'))
    or (n.nspname = 'internal' and (p.proname like 'parents\_%' or p.proname in ('parent_post_dto', 'parent_post_visible_to')));

select is((select count(*)::int from par_fns), 7 + 6, 'the parents'' feed adds 7 public functions and 6 internal helpers');
select is_empty($$ select schema || '.' || name from par_fns where not coalesce(array_to_string((select proconfig from pg_proc where oid = par_fns.oid), ',') like '%search_path=""%', false) $$,
  'every parents function sets an empty search_path');
select is_empty($$ select schema || '.' || name from par_fns where has_function_privilege('anon', oid, 'execute') or has_function_privilege('public'::name, oid, 'execute') $$,
  'no parents function is executable by PUBLIC or anon');
select is_empty($$ select name from par_fns where schema = 'public' and not has_function_privilege('authenticated', oid, 'execute') $$,
  'every client RPC is executable by authenticated');
select is_empty($$ select name from par_fns where schema = 'internal' and has_function_privilege('authenticated', oid, 'execute') $$,
  'no internal helper is executable by authenticated');
select is_empty($$ select b.name from par_fns b join pg_proc p on p.oid = b.oid where b.schema = 'public' and not p.prosecdef $$,
  'every public parents function is SECURITY DEFINER');
select is_empty($$ select b.name from par_fns b join pg_proc p on p.oid = b.oid where p.prosrc ~* '(^|[^._a-z0-9])(now\(\)|current_date)' $$,
  'no bare now() or current_date');
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.parent_posts'::regclass), 'RLS is enabled and forced on parent_posts');
select is_empty($$ select grantee || ':' || privilege_type from information_schema.role_table_grants
  where table_schema = 'public' and table_name = 'parent_posts' and grantee in ('authenticated', 'anon') and privilege_type <> 'SELECT' $$,
  'authenticated and anon hold no write privilege on parent_posts');
select ok(not has_column_privilege('authenticated', 'public.parent_posts', 'reject_reason', 'select'), 'the reject reason is not granted for a direct select');
select is((select allowed_actions from internal.require_audit_registry where table_name = 'public.parent_posts'::regclass),
  array['parent_post.approved', 'parent_post.rejected', 'parent_post.submitted', 'parent_post.withdrawn'], 'the guard on parent_posts takes the four audit codes');

select * from finish();
rollback;
