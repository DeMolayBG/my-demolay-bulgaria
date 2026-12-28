-- M2h.1: the route ids messages and adminReports in M2g's usage allowlist, when that table exists (M2g is
-- built in parallel; on a database without it this migration does nothing).
do $$
begin
  if pg_catalog.to_regclass('app.usage_features') is not null then
    execute $sql$insert into app.usage_features (route_id) values ('messages'), ('adminReports') on conflict do nothing$sql$;
  end if;
end $$;
