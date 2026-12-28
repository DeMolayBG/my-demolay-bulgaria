-- M2h.11: the route ids apply, applications and applicationDetail in M2g's usage allowlist, when that table exists (M2g
-- is built in parallel; on a database without it this migration does nothing). It changes nothing else.
do $$
begin
  if pg_catalog.to_regclass('app.usage_features') is not null then
    execute $sql$insert into app.usage_features (route_id) values ('apply'), ('applications'), ('applicationDetail') on conflict do nothing$sql$;
  end if;
end $$;
