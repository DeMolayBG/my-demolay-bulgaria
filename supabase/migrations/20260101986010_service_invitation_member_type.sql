-- invitation-email addressed every invitee as a member ("Поканен си", "Приеми поканата"), also a parent invited from
-- the Invitations screen (invitations.member_type = 'parent'), whom the app addresses in the formal form. The function
-- learns the invitee's type here and uses its formal template for a parent.
--
-- service_invitation_get: copied from 20260101920030 (its only definition). One difference: memberType. The function
-- treats a missing memberType as a member's invitation, so either deploy order is safe.
create or replace function public.service_invitation_get(p_id uuid, p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'id', i.id,
    'email', i.email,
    'invitedBy', i.invited_by,
    'chapterId', i.chapter_id,
    'chapterName', internal.loc(c.name_en, c.name_bg),
    'inviterName', i.inviter_name,
    'status', case when i.status = 'pending' and i.expires_at <= internal.now() then 'expired' else i.status end,
    'expiresAt', internal.iso(i.expires_at),
    'tokenOk', coalesce(i.token_hash = internal.invitation_token_hash(p_token), false),
    'memberType', i.member_type)
    from public.invitations i
    join public.chapters c on c.id = i.chapter_id
   where i.id = p_id
$$;

revoke all on function public.service_invitation_get(uuid, text) from public, anon, authenticated;
grant execute on function public.service_invitation_get(uuid, text) to service_role;
