-- M2h.2: privileges of the comment objects. No direct read or write; the RPCs are definers with a pinned
-- search_path, executable by authenticated and not by anon; the internal helpers by neither.
begin;
select plan(7);

select ok(not has_table_privilege('anon', 'public.comments', 'select'), 'anon reads no comment');
select ok(not has_table_privilege('authenticated', 'public.comments', 'select')
          and not has_table_privilege('authenticated', 'public.comments', 'insert')
          and not has_table_privilege('authenticated', 'public.comments', 'update')
          and not has_table_privilege('authenticated', 'public.comments', 'delete'), 'authenticated has no grant on comments');
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.comments'::regclass), 'RLS enabled and forced on comments');
select is_empty($$
  select p.oid::regprocedure::text from pg_proc p
   where p.oid in ('public.add_comment(text, uuid, text, uuid)'::regprocedure, 'public.list_comments(text, uuid, timestamptz, int)'::regprocedure,
                   'public.comment_counts(text, uuid[])'::regprocedure, 'public.delete_comment(uuid, uuid)'::regprocedure,
                   'public.hide_comment(uuid, text, uuid)'::regprocedure, 'public.unhide_comment(uuid, uuid)'::regprocedure)
     and (not p.prosecdef or not coalesce(array_to_string(p.proconfig, ',') like '%search_path=""%', false)
          or has_function_privilege('anon', p.oid, 'execute') or not has_function_privilege('authenticated', p.oid, 'execute'))
$$, 'every public comment function is a definer with a pinned search_path, for authenticated and not anon');
select is_empty($$
  select p.oid::regprocedure::text from pg_proc p
   where p.oid in ('internal.comments_caller()'::regprocedure, 'internal.comment_post(text, uuid)'::regprocedure,
                   'internal.comment_moderates(uuid, uuid)'::regprocedure, 'internal.comment_for(uuid)'::regprocedure,
                   'internal.comments_notify_new(uuid, uuid, uuid)'::regprocedure, 'internal.comments_purge(int)'::regprocedure)
     and has_function_privilege('authenticated', p.oid, 'execute')
$$, 'the internal comment functions are not executable by authenticated');
select ok((select count(*) from app.audit_actions where code in ('comment.hidden', 'comment.unhidden')) = 2, 'both audit codes are registered');
select ok(obj_description('public.comments'::regclass) like 'PII+MINORS%', 'the table is marked PII+MINORS');

select * from finish();
rollback;
