-- M2k: the caller's own role in a chapter's points, without the officers' data. The chapter and brother pages ask this
-- first and open the console only for one of the four, the Chairman or the sysadmin, so a plain brother never gets a
-- `not_officer` refusal just for opening his page. Refuses only while the feature is off (as every points read does)
-- and for an unknown chapter.
create function public.points_my_role(p_chapter uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.points_caller();
begin
  if p_chapter is null or not exists (select 1 from public.chapters c where c.id = p_chapter) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  return pg_catalog.jsonb_build_object(
    'chapterId', p_chapter,
    'capacities', pg_catalog.to_jsonb(internal.points_capacities(v_uid, p_chapter)),
    'isChairman', internal.points_is_chairman(v_uid, p_chapter),
    'isSysadmin', internal.points_is_admin(v_uid));
end $$;

revoke all on function public.points_my_role(uuid) from public, anon;
grant execute on function public.points_my_role(uuid) to authenticated;
