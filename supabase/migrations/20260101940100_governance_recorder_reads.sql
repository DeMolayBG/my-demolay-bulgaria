-- Chapter governance, owner follow-up of 2026-12-28 (DECISIONS, "2026-12-28: recorders read what they record"): whoever
-- may record an office at a chapter also reads its basis, its history and the 317.9 absence flags. Before, these
-- reads followed the office.record grant only, so the Senior and Junior Councilor (who record from their office,
-- 20260101940090) could not see them. The applied migrations 20260101940040 and 940060 are not edited; this file
-- replaces public.list_office_terms, public.chapter_officers and public.office_absence_flags with one rule.

-- May the user see the full office record of the chapter (null: the national office)? The office.record grant there,
-- a recording capacity at the chapter (role or open term: MC, Chairman, Scribe, SC, JC), or a governance admin.
create function internal.office_may_see_full(p_uid uuid, p_chapter uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_uid is not null and (
    internal.can_for(p_uid, 'office.record', internal.office_target(p_chapter), internal.now())
    or (p_chapter is not null and cardinality(internal.office_capacities(p_uid, p_chapter)) > 0)
    or internal.governance_is_admin(p_uid))
$$;

create or replace function public.list_office_terms(p_chapter uuid, p_office text default null, p_include_ended boolean default false)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.admin_caller();
  v_full boolean;
begin
  if p_chapter is not null and not exists (select 1 from public.chapters c where c.id = p_chapter and c.kind = 'chapter') then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if not internal.can_for(v_uid, 'chapter.read', internal.office_target(p_chapter), internal.now()) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  v_full := internal.office_may_see_full(v_uid, p_chapter);
  return coalesce((
    select pg_catalog.jsonb_agg(internal.office_term_json(t, v_full) order by o.sort_order, t.starts_on desc, t.created_at desc)
      from public.office_terms t
      join app.offices o on o.code = t.office_code
     where t.chapter_id is not distinct from p_chapter
       and (p_office is null or t.office_code = p_office)
       and (t.closed_on is null or (p_include_ended and v_full))), '[]'::jsonb);
end $$;

create or replace function public.chapter_officers(p_chapter uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.admin_caller();
  v_full boolean;
begin
  if p_chapter is null or not exists (select 1 from public.chapters c where c.id = p_chapter and c.kind = 'chapter') then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if not internal.can_for(v_uid, 'chapter.read', pg_catalog.jsonb_build_object('chapterId', p_chapter), internal.now()) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  v_full := internal.office_may_see_full(v_uid, p_chapter);
  return pg_catalog.jsonb_build_object(
    'chapterId', p_chapter,
    'canSeeHistory', v_full,
    'slots', (
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'officeCode', o.code,
               'term', (select internal.office_term_json(t, v_full) from public.office_terms t
                         where t.chapter_id = p_chapter and t.office_code = o.code and t.closed_on is null))
             order by o.sort_order)
        from app.offices o
       where o.level in ('chapter', 'advisory')));
end $$;

create or replace function public.office_absence_flags(p_chapter uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.admin_caller();
begin
  if p_chapter is null or not exists (select 1 from public.chapters c where c.id = p_chapter and c.kind = 'chapter') then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if not internal.office_may_see_full(v_uid, p_chapter) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('termId', s.term_id, 'officeCode', s.office_code,
             'count', s.streak, 'minutesIds', pg_catalog.to_jsonb(s.minutes_ids)) order by s.office_code)
      from internal.office_absence_streaks(p_chapter) s where s.streak >= 3), '[]'::jsonb);
end $$;

revoke all on function internal.office_may_see_full(uuid, uuid) from public, anon, authenticated;
revoke all on function public.list_office_terms(uuid, text, boolean), public.chapter_officers(uuid),
  public.office_absence_flags(uuid) from public, anon;
grant execute on function public.list_office_terms(uuid, text, boolean), public.chapter_officers(uuid),
  public.office_absence_flags(uuid) to authenticated;
