-- M2h.2: row-level security of public.comments. RLS is enabled and forced; anon and authenticated hold no
-- privilege and there is no policy, so every read and write goes through the definer RPCs of 970120, which
-- apply the post's own read rule.

alter table public.comments enable row level security;
alter table public.comments force row level security;
revoke all on public.comments from anon, authenticated;
