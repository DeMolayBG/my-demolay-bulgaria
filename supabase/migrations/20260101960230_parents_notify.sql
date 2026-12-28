-- M2g.8: the moderators of the parents' feed are told of a pending post in the app and by e-mail, as the
-- library approvers are (M2g Decision 9): the e-mail is queued directly for every moderator to whom
-- notify_users queued none, so no preference switches it off and nobody gets two. The params carry the
-- kind only: no author, title or body.
create function internal.parents_notify_moderators(p_post public.parent_posts) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_audience uuid[];
  v_params jsonb;
  v_key text := 'messages.notifications.parentPostPending';
  v_before jsonb;
begin
  select coalesce(pg_catalog.array_agg(a order by a), '{}'::uuid[]) into v_audience
    from unnest(internal.audience_with_permission('parents.moderate', null)) a
   where a <> p_post.author_id;
  if pg_catalog.cardinality(v_audience) = 0 then
    return;
  end if;
  v_params := pg_catalog.jsonb_build_object('kind', case p_post.kind
    when 'idea' then pg_catalog.jsonb_build_object('en', 'idea', 'bg', 'идея')
    when 'request' then pg_catalog.jsonb_build_object('en', 'request', 'bg', 'молба')
    else pg_catalog.jsonb_build_object('en', 'proposal', 'bg', 'предложение') end);
  select coalesce(pg_catalog.jsonb_object_agg(a::text, (select count(*) from public.email_outbox o where o.user_id = a and o.key = v_key and o.mode = 'immediate')), '{}'::jsonb)
    into v_before from unnest(v_audience) a;
  perform internal.notify_users(v_audience, 'approvals', v_key, v_params,
    pg_catalog.jsonb_build_object('entityType', 'parent_post', 'entityId', p_post.id, 'to', '/parents?view=review'),
    p_post.author_id);
  insert into public.email_outbox (user_id, category, key, params, mode)
  select a, 'approvals', v_key, v_params, 'immediate'
    from unnest(v_audience) a
    join public.members m on m.user_id = a and m.status = 'active'
   where (select count(*) from public.email_outbox o where o.user_id = a and o.key = v_key and o.mode = 'immediate') = (v_before ->> a::text)::bigint;
end $$;

revoke all on function internal.parents_notify_moderators(public.parent_posts) from public, anon, authenticated;
