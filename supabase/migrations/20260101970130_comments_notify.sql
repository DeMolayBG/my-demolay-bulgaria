-- M2h.2: the post's author hears about a new comment: category chat, no body and no name, one unread per post
-- (dedupe key 'comment:' || post id). The commenter is the actor, so an author commenting on the own post is
-- not notified. Called by public.add_comment (970120).
create function internal.comments_notify_new(p_post uuid, p_author uuid, p_commenter uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_author is null then
    return;
  end if;
  perform internal.notify_users(array[p_author], 'chat', 'commentsDb.notifications.newComment', '{}'::jsonb,
    pg_catalog.jsonb_build_object('to', '/news/' || p_post::text, 'entityType', 'announcement', 'entityId', p_post),
    p_commenter, 'comment:' || p_post::text);
end $$;

revoke all on function internal.comments_notify_new(uuid, uuid, uuid) from public, anon, authenticated;
