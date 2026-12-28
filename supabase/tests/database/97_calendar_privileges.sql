-- M2h.5: the calendar import door is for the service role only; the new columns carry their checks.
begin;
select plan(5);

select ok(has_function_privilege('service_role', 'public.service_calendar_import(uuid, jsonb)', 'execute'), 'the service role may call it');
select ok(not has_function_privilege('authenticated', 'public.service_calendar_import(uuid, jsonb)', 'execute'), 'authenticated may not');
select ok(not has_function_privilege('anon', 'public.service_calendar_import(uuid, jsonb)', 'execute'), 'anon may not');
select ok((select prosecdef and array_to_string(proconfig, ',') like '%search_path=""%' from pg_proc
            where oid = 'public.service_calendar_import(uuid, jsonb)'::regprocedure), 'a definer with a pinned search_path');
select ok(exists (select 1 from app.audit_actions where code = 'calendar.imported'), 'calendar.imported is registered');

select * from finish();
rollback;
