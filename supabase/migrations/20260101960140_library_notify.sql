-- M2g.3: the approvers of a pending submission are told in the app and by e-mail (Decision 9).
--
-- Audience: the active holders of resource.approve for the item's scope (the Chairman of the chapter and the
-- system administrators; for a national or parents' item the system administrators only), never the uploader.
-- notify_users writes the in-app row (and an e-mail only for those who opted in); the e-mail is then queued
-- directly for every approver who has none yet, so no preference or setting can switch it off.
-- The params carry the chapter (or the section) and the file type only: no uploader, title or file name.
create function internal.library_notify_approvers(p_resource public.resources) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_audience uuid[];
  v_params jsonb;
  v_key text := 'messages.notifications.resourcePending';
  v_before jsonb;
begin
  select coalesce(pg_catalog.array_agg(a order by a), '{}'::uuid[]) into v_audience
    from unnest(internal.audience_with_permission('resource.approve', p_resource.chapter_id)) a
   where a <> p_resource.uploaded_by;
  if pg_catalog.cardinality(v_audience) = 0 then
    return;
  end if;
  v_params := pg_catalog.jsonb_build_object(
    'type', pg_catalog.upper(p_resource.file_type),
    'chapter', case
      when p_resource.category = 'parents' then pg_catalog.jsonb_build_object('en', 'the parents'' section', 'bg', 'раздела за родители')
      when p_resource.chapter_id is null then pg_catalog.jsonb_build_object('en', 'the national library', 'bg', 'националната библиотека')
      else (select internal.loc(c.name_en, c.name_bg) from public.chapters c where c.id = p_resource.chapter_id) end);
  -- outbox rows of this key per approver before the call, so the rows notify_users adds can be told apart
  select coalesce(pg_catalog.jsonb_object_agg(a::text, (select count(*) from public.email_outbox o where o.user_id = a and o.key = v_key and o.mode = 'immediate')), '{}'::jsonb)
    into v_before from unnest(v_audience) a;
  perform internal.notify_users(v_audience, 'approvals', v_key, v_params,
    pg_catalog.jsonb_build_object('entityType', 'resource', 'entityId', p_resource.id, 'to', '/resources?view=review'),
    p_resource.uploaded_by);
  insert into public.email_outbox (user_id, category, key, params, mode)
  select a, 'approvals', v_key, v_params, 'immediate'
    from unnest(v_audience) a
    join public.members m on m.user_id = a and m.status = 'active'
   where (select count(*) from public.email_outbox o where o.user_id = a and o.key = v_key and o.mode = 'immediate') = (v_before ->> a::text)::bigint;
end $$;

revoke all on function internal.library_notify_approvers(public.resources) from public, anon, authenticated;
