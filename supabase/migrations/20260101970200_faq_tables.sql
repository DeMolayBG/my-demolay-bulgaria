-- M2h.3: the help center FAQ. Bilingual questions and answers in position order, managed by system
-- administrators (help.manage) through the audited RPCs of 970230. No personal data.
create table public.faq_items (
  id          uuid primary key default gen_random_uuid(),
  position    int not null check (position between 1 and 1000),
  question_bg text not null check (char_length(question_bg) between 3 and 200),
  question_en text not null check (char_length(question_en) between 3 and 200),
  answer_bg   text not null check (char_length(answer_bg) between 3 and 1500),
  answer_en   text not null check (char_length(answer_en) between 3 and 1500),
  published   boolean not null default true,
  created_at  timestamptz not null default internal.now(),
  updated_at  timestamptz not null default internal.now(),
  updated_by  uuid references public.members (user_id) on delete set null,
  -- Deferrable, so a reorder is one statement.
  constraint faq_items_position_key unique (position) deferrable initially immediate
);

create index faq_items_updated_by_idx on public.faq_items (updated_by);

comment on table public.faq_items is
  'Help center FAQ (M2h.3): bilingual, position-ordered; written only by the help.manage RPCs. No personal data.';
