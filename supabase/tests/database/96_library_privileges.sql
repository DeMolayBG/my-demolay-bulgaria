-- M2g.3: hygiene of the library objects of band 96: function settings and grants, the service-only
-- functions, RLS and grants of the two new tables, the restrictive read policy, the audit registration and
-- the constraint changes.
begin;
select plan(16);

create temp table lib_fns on commit drop as
select p.oid, n.nspname as schema, p.proname as name
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where (n.nspname = 'public' and p.proname in ('begin_resource_submission', 'submit_resource', 'withdraw_resource', 'approve_resource',
          'reject_resource', 'list_my_submissions', 'list_pending_resources', 'service_image_scrub_mark', 'service_images_unscrubbed',
          'service_library_expired_objects', 'service_resource_upload_scrubbable'))
    or (n.nspname = 'internal' and p.proname like 'library\_%');

select is((select count(*)::int from lib_fns), 11 + 7, 'the library adds 11 public functions and 7 internal helpers');
select is_empty($$ select schema || '.' || name from lib_fns where not coalesce(array_to_string((select proconfig from pg_proc where oid = lib_fns.oid), ',') like '%search_path=""%', false) $$,
  'every library function sets an empty search_path');
select is_empty($$ select schema || '.' || name from lib_fns where has_function_privilege('anon', oid, 'execute') or has_function_privilege('public'::name, oid, 'execute') $$,
  'no library function is executable by PUBLIC or anon');
select is_empty($$ select name from lib_fns where schema = 'public' and name not like 'service\_%' and not has_function_privilege('authenticated', oid, 'execute') $$,
  'every client RPC is executable by authenticated');
select is_empty($$ select name from lib_fns where (schema = 'internal' or name like 'service\_%') and has_function_privilege('authenticated', oid, 'execute') $$,
  'no internal helper and no service function is executable by authenticated');
select is_empty($$ select name from lib_fns where name like 'service\_%' and not has_function_privilege('service_role', oid, 'execute') $$,
  'the four service functions are executable by service_role');
select is_empty($$ select b.name from lib_fns b join pg_proc p on p.oid = b.oid where b.schema = 'public' and not p.prosecdef $$,
  'every public library function is SECURITY DEFINER');
select is_empty($$ select b.name from lib_fns b join pg_proc p on p.oid = b.oid where p.prosrc ~* '(^|[^._a-z0-9])(now\(\)|current_date)' $$,
  'no bare now() or current_date');

select is_empty($$ select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace
  and c.relname in ('resource_reviews', 'image_scrub_marks') and not (c.relrowsecurity and c.relforcerowsecurity) $$, 'RLS is enabled and forced on the two new tables');
select is_empty($$ select table_name || ':' || grantee || ':' || privilege_type from information_schema.role_table_grants
  where table_schema = 'public' and table_name in ('resource_reviews', 'image_scrub_marks') and grantee in ('authenticated', 'anon') $$,
  'authenticated and anon hold no privilege on the two new tables');
select is((select permissive || '/' || cmd from pg_policies where tablename = 'resources' and policyname = 'resources_select_review'), 'RESTRICTIVE/SELECT',
  'the review rule is a restrictive select policy');
select ok((select allowed_actions from internal.require_audit_registry where table_name = 'public.resources'::regclass)
  @> array['resource.created', 'resource.updated', 'resource.archived', 'resource.restored', 'resource.submitted', 'resource.approved', 'resource.rejected', 'resource.withdrawn'],
  'the guard on public.resources keeps its actions and gains the four of the library');
select is((select count(*)::int from app.audit_actions where code in ('resource.submitted', 'resource.approved', 'resource.rejected', 'resource.withdrawn')), 4, 'the four audit codes are registered');
select ok(pg_get_constraintdef((select oid from pg_constraint where conname = 'resources_status_check')) like '%pending%rejected%', 'the status check allows pending and rejected');
select ok(pg_get_constraintdef((select oid from pg_constraint where conname = 'resources_category_check')) like '%parents%', 'the category check allows the parents'' section');
select ok((select 'image/webp' = any (allowed_mime_types) from storage.buckets where id = 'resources'), 'the bucket accepts webp');

select * from finish();
rollback;
