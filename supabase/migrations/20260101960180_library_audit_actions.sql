-- M2g.3: the audit codes of member submissions, and the commit-time guard on public.resources widened to them
-- (the list already registered, by band 30 and band 90, is kept as it is and the four codes are appended).
insert into app.audit_actions (code) values
  ('resource.submitted'),
  ('resource.approved'),
  ('resource.rejected'),
  ('resource.withdrawn')
on conflict do nothing;

select internal.register_require_audit('public.resources'::regclass, 'resource', 'id',
  (select array(select distinct a from unnest(r.allowed_actions
                  || array['resource.submitted', 'resource.approved', 'resource.rejected', 'resource.withdrawn']) a order by a)
     from internal.require_audit_registry r where r.table_name = 'public.resources'::regclass));
