-- M2h.4: privileges of the application objects. Fictional data only; everything rolls back.
begin;
select plan(8);

select ok(not has_table_privilege('anon', 'public.membership_applications', 'select,insert,update,delete')
          and not has_table_privilege('authenticated', 'public.membership_applications', 'select,insert,update,delete'),
  'no grant on membership_applications to anon or authenticated');
select ok(not has_table_privilege('anon', 'public.application_restricted', 'select,insert,update,delete')
          and not has_table_privilege('authenticated', 'public.application_restricted', 'select,insert,update,delete')
          and not has_table_privilege('service_role', 'public.application_restricted', 'select'),
  'no grant on application_restricted to anyone');
select ok((select bool_and(relrowsecurity and relforcerowsecurity) from pg_class
            where oid in ('public.membership_applications'::regclass, 'public.application_restricted'::regclass)),
  'RLS enabled and forced on both tables');
select ok(not has_function_privilege('anon', 'public.service_application_submit(jsonb, text)', 'execute')
          and not has_function_privilege('authenticated', 'public.service_application_submit(jsonb, text)', 'execute')
          and has_function_privilege('service_role', 'public.service_application_submit(jsonb, text)', 'execute'),
  'service_application_submit is for the service role only');
select is_empty($$
  select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'internal') and (p.proname like 'application%' or p.proname like 'apply_%' or p.proname = 'service_application_submit')
     and (not p.prosecdef and p.proname not in ('apply_today', 'apply_open_statuses', 'apply_new_reference', 'apply_text', 'apply_age',
                                                 'apply_target', 'apply_norm_name', 'apply_name_forms')
          or not coalesce(array_to_string(p.proconfig, ',') like '%search_path=""%', false))
$$, 'every application function is a definer (pure helpers aside) and pins the empty search_path');
select is_empty($$
  select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'internal') and (p.proname like 'application%' or p.proname like 'apply_%' or p.proname = 'service_application_submit')
     and has_function_privilege('anon', p.oid, 'execute')
$$, 'anon executes no application function');
select is_empty($$
  select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'internal' and (p.proname like 'application%' or p.proname like 'apply_%')
     and has_function_privilege('authenticated', p.oid, 'execute')
$$, 'the internal application functions are not executable by authenticated');
select is((select count(*)::int from app.audit_actions where code like 'application.%'), 9, 'the nine application audit codes are registered');

select * from finish();
rollback;
