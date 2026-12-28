-- M2e.1 governance, rule 5: public.end_role is replaced, copied from 20260101600040_admin_role_rpcs.sql with
-- one change: a role projected from an office term (source office) is refused like a mapped one, so an office
-- role ends only through end_office. Nothing else differs.
create or replace function public.end_role(p_assignment_id uuid, p_reason text, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  v_replay boolean;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_ra public.role_assignments%rowtype;
  m public.members%rowtype;
  v_denied text;
  v_admin_role boolean;
begin
  v_uid := internal.admin_caller();
  v_replay := internal.audit_replay(v_uid, p_request_id, 'role.removed');
  if char_length(v_reason) < app.limit('MIN_REASON_LENGTH') then
    perform internal.raise_validation('validation.tooShort', pg_catalog.jsonb_build_object('reason', pg_catalog.jsonb_build_object('count', app.limit('MIN_REASON_LENGTH'))));
  end if;
  if char_length(v_reason) > 500 then
    perform internal.raise_validation('validation.tooLong', pg_catalog.jsonb_build_object('reason', pg_catalog.jsonb_build_object('count', 500)));
  end if;
  select * into v_ra from public.role_assignments ra where ra.id = p_assignment_id for update;
  -- an ended, unknown or invisible assignment look the same (a replay may find its own ended row)
  if not found or (v_ra.ended_at is not null and not v_replay)
     or not internal.admin_member_visible(v_ra.member_chapter_id) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  select * into m from public.members x where x.user_id = v_ra.user_id for update;
  if v_ra.source in ('mapping', 'office') then
    -- change the position or the mapping and run reapply_position_mappings instead
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'invalid_transition');
  end if;
  v_denied := internal.check_assign_role(v_uid, v_ra.role, v_ra.scope_level, v_ra.chapter_ids, v_ra.user_id, v_ra.id);
  v_admin_role := exists (select 1 from app.role_grants g
                           where g.role = v_ra.role
                             and (g.permission = 'system.manage' or (g.permission = 'role.assign' and g.scope_level = 'system')));
  -- ending the last administrator's own administrator role reports lastAdmin rather than self_action
  if v_denied = 'self_assignment' and v_admin_role and internal.would_orphan_system_admin(v_ra.user_id) then
    perform internal.raise_conflict('dbCore.errors.lastAdmin');
  end if;
  if v_denied is not null then
    perform internal.raise_forbidden('dbCore.errors.forbidden', internal.admin_denial_reason(v_denied));
  end if;
  if not v_replay then
    if v_admin_role and internal.would_orphan_system_admin(v_ra.user_id) then
      perform internal.raise_conflict('dbCore.errors.lastAdmin');
    end if;
    update public.role_assignments
       set ended_at = internal.now(), ended_by = v_uid, ended_reason = v_reason
     where id = v_ra.id
    returning * into v_ra;
    perform internal.audit_append('role.removed', 'role_assignment', v_ra.user_id::text, m.chapter_id, v_ra.user_id,
      'messages.audit.roleRemoved',
      pg_catalog.jsonb_build_object('name', internal.loc(m.display_name_en, m.display_name_bg), 'role', v_ra.role,
                                    'scope', v_ra.scope_level, 'reason', v_reason),
      pg_catalog.jsonb_build_object('assignmentId', v_ra.id, 'role', v_ra.role, 'scopeLevel', v_ra.scope_level,
                                    'chapterIds', pg_catalog.to_jsonb(v_ra.chapter_ids), 'source', v_ra.source),
      null, false, p_request_id);
    perform internal.notify_users(array[v_ra.user_id], 'chapter', 'messages.notifications.roleRemoved',
      pg_catalog.jsonb_build_object('role', v_ra.role, 'scope', v_ra.scope_level), null, v_uid);
  end if;
  return internal.role_assignment_json(v_ra);
end $$;
