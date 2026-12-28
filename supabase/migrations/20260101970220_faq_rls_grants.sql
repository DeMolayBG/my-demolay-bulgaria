-- M2h.3: the FAQ is readable by every active signed-in member (published rows; every row for help.manage
-- holders). No write grant: changes go through the audited RPCs of 970230.
alter table public.faq_items enable row level security;
alter table public.faq_items force row level security;
revoke all on public.faq_items from anon, authenticated;
grant select on public.faq_items to authenticated;

create policy faq_items_select on public.faq_items for select to authenticated
  using ((select app.is_active())
         and (published or (select app.can_anywhere('help.manage'))));
