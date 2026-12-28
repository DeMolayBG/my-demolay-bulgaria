-- M2h.3: privileges of the help center objects.
begin;
select plan(8);

select ok(not has_table_privilege('anon', 'public.faq_items', 'select'), 'anon reads no FAQ');
select ok(not has_table_privilege('authenticated', 'public.faq_items', 'insert')
          and not has_table_privilege('authenticated', 'public.faq_items', 'update')
          and not has_table_privilege('authenticated', 'public.faq_items', 'delete'), 'authenticated writes no FAQ row');
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.faq_items'::regclass), 'RLS enabled and forced on faq_items');
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'app.settings'::regclass), 'RLS enabled and forced on app.settings');
select ok(not has_table_privilege('authenticated', 'app.settings', 'select'), 'authenticated has no grant on app.settings');
select is_empty($$
  select p.oid::regprocedure::text from pg_proc p
   where p.oid in ('public.list_faq()'::regprocedure, 'public.faq_list_all()'::regprocedure,
                   'public.faq_upsert(uuid, jsonb, uuid)'::regprocedure, 'public.faq_delete(uuid, uuid)'::regprocedure,
                   'public.faq_reorder(uuid[], uuid)'::regprocedure, 'public.get_support_email()'::regprocedure,
                   'public.set_setting(text, text, uuid)'::regprocedure)
     and (not p.prosecdef or not coalesce(array_to_string(p.proconfig, ',') like '%search_path=""%', false) or has_function_privilege('anon', p.oid, 'execute'))
$$, 'every public help function is a definer with a pinned search_path and no anon execute');
select is_empty($$
  select p.oid::regprocedure::text from pg_proc p
   where p.oid in ('internal.faq_member()'::regprocedure, 'internal.faq_manager()'::regprocedure,
                   'internal.faq_json(public.faq_items, text, boolean)'::regprocedure, 'internal.setting_get(text)'::regprocedure)
     and has_function_privilege('authenticated', p.oid, 'execute')
$$, 'the internal help functions are not executable by authenticated');
select ok(exists (select 1 from app.audit_actions where code = 'setting.changed'), 'setting.changed is registered');

select * from finish();
rollback;
