-- M2h.1: row-level security of the chat tables. RLS is enabled and forced on every table; no table grants a
-- write to anon or authenticated. The only direct read is the blocker's own user_blocks rows; everything else
-- is read through the definer RPCs, which apply the participant, group and report rules.

do $$
declare
  t text;
begin
  foreach t in array array['conversations', 'conversation_participants', 'messages', 'user_blocks', 'group_mutes',
                           'message_reports', 'chat_users'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

grant select (blocker_id, blocked_id, created_at) on public.user_blocks to authenticated;
create policy user_blocks_select_own on public.user_blocks for select to authenticated
  using (blocker_id = (select auth.uid()) and (select app.is_active()));
