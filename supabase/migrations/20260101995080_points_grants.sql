-- M2k.1 points: execute grants. Every public points function is for signed-in members (each checks the caller's
-- capacity itself); anonymous callers get no execute privilege. Internal helpers are for the definer functions only.
do $$
declare
  f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'internal' and p.proname like 'points\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

revoke all on function
  public.points_status(),
  public.points_set_enabled(boolean, uuid),
  public.points_catalogue(),
  public.points_catalogue_set(text, jsonb, text, uuid),
  public.points_chapter_table(uuid, uuid),
  public.points_person(uuid, uuid),
  public.points_chapter_terms(uuid),
  public.points_national_overview(),
  public.points_console(uuid),
  public.points_suggestions(uuid),
  public.points_record(uuid, text, date, text, uuid),
  public.points_award_discretion(uuid, int, text, date, uuid),
  public.points_reverse(uuid, text, uuid),
  public.points_proposals(uuid),
  public.points_propose(jsonb, uuid),
  public.points_vote(uuid, text, text, text, uuid),
  public.points_withdraw(uuid, uuid),
  public.points_close_month(uuid, date, uuid),
  public.points_admin_apply(jsonb, uuid),
  public.points_inactive(uuid),
  public.points_inactive_reached(uuid, uuid),
  public.points_week_plan(uuid, date),
  public.points_plan_set(uuid, date, jsonb, uuid),
  public.points_cycles(uuid),
  public.points_lead_lag(uuid)
  from public, anon;

grant execute on function
  public.points_status(),
  public.points_set_enabled(boolean, uuid),
  public.points_catalogue(),
  public.points_catalogue_set(text, jsonb, text, uuid),
  public.points_chapter_table(uuid, uuid),
  public.points_person(uuid, uuid),
  public.points_chapter_terms(uuid),
  public.points_national_overview(),
  public.points_console(uuid),
  public.points_suggestions(uuid),
  public.points_record(uuid, text, date, text, uuid),
  public.points_award_discretion(uuid, int, text, date, uuid),
  public.points_reverse(uuid, text, uuid),
  public.points_proposals(uuid),
  public.points_propose(jsonb, uuid),
  public.points_vote(uuid, text, text, text, uuid),
  public.points_withdraw(uuid, uuid),
  public.points_close_month(uuid, date, uuid),
  public.points_admin_apply(jsonb, uuid),
  public.points_inactive(uuid),
  public.points_inactive_reached(uuid, uuid),
  public.points_week_plan(uuid, date),
  public.points_plan_set(uuid, date, jsonb, uuid),
  public.points_cycles(uuid),
  public.points_lead_lag(uuid)
  to authenticated;
