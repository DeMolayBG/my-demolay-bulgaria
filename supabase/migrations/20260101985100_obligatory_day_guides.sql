-- Obligatory-day guidance (owner decision: keep the obligatory-days document). Each of the seven obligatory days
-- (events.obligatory_day, 20260101700060) gets short guidance for the chapter: when it is usually held (the date
-- window), the officer who usually leads it (an app.offices code, shown with the office's own name) and a few ideas.
-- The text is editable content: a system administrator (system.manage) changes it without a deploy. The seed rows
-- below are short, generic text written for the app, in Bulgarian and English; they copy no document.
--
--  * public.obligatory_day_guides: one row per day. RLS forced, no grant; read through obligatory_day_guides().
--  * public.obligatory_day_guides(): every active signed-in person.
--  * public.set_obligatory_day_guide(day, input, request_id): system.manage; one audit row
--    obligatory_day.guide_changed with the day and the office only, never the text.

create table public.obligatory_day_guides (
  day         text primary key
              check (day in ('frank_land', 'comfort', 'patriots', 'devotional', 'educational', 'parents', 'government')),
  office_code text not null references app.offices (code),
  window_bg   text not null check (char_length(window_bg) between 1 and 160),
  window_en   text not null check (char_length(window_en) between 1 and 160),
  ideas_bg    text[] not null check (pg_catalog.cardinality(ideas_bg) between 1 and 8),
  ideas_en    text[] not null check (pg_catalog.cardinality(ideas_en) between 1 and 8),
  updated_at  timestamptz not null default internal.now(),
  updated_by  uuid references public.members (user_id) on delete set null
);
comment on table public.obligatory_day_guides is 'Reference content: guidance per obligatory day (date window, responsible office, ideas), editable by system administrators.';
create index obligatory_day_guides_office_idx on public.obligatory_day_guides (office_code);
create index obligatory_day_guides_updated_by_idx on public.obligatory_day_guides (updated_by);

alter table public.obligatory_day_guides enable row level security;
alter table public.obligatory_day_guides force row level security;
revoke all on public.obligatory_day_guides from public, anon, authenticated;

insert into app.audit_actions (code) values ('obligatory_day.guide_changed') on conflict do nothing;

insert into public.obligatory_day_guides (day, office_code, window_bg, window_en, ideas_bg, ideas_en) values
  ('frank_land', 'mc',
   'По избор на обителта; съгласувайте датата с националния календар.',
   'The chapter''s choice; agree the date with the national calendar.',
   array['Кратка беседа за живота на основателя', 'Благотворителна кампания с ясна цел', 'Обща снимка и кратък разказ за деня в новините'],
   array['A short talk on the founder''s life', 'A charity drive with a clear goal', 'A group photo and a short story of the day for the news']),
  ('comfort', 'almoner',
   '15 ноември – 31 декември.',
   '15 November – 31 December.',
   array['Посещение в дом за възрастни хора', 'Картички или малки подаръци, направени от членовете', 'Помощ за местна организация, която подкрепя хора в нужда'],
   array['A visit to a care home', 'Cards or small gifts made by the members', 'Help for a local group that supports people in need']),
  ('patriots', 'sc',
   'Около национален празник, например 3 март или 6 септември.',
   'Around a national holiday, for example 3 March or 6 September.',
   array['Посещение на паметник и полагане на цветя', 'Беседа за събитие от българската история', 'Разходка до исторически музей'],
   array['A visit to a monument, with flowers', 'A talk on an event from Bulgarian history', 'A trip to a history museum']),
  ('devotional', 'chaplain',
   'По избор на обителта, след одобрение от съветниците.',
   'The chapter''s choice, once the advisors have approved the place.',
   array['Обща служба в храм, одобрен от съветниците', 'Кратък разговор след службата за смисъла на деня', 'Покана към семействата да се присъединят'],
   array['A service together at a place the advisors approved', 'A short talk afterwards on what the day means', 'An invitation for families to join']),
  ('educational', 'orator',
   'По време на учебната година.',
   'During the school year.',
   array['Лекция или работилница с гост', 'Посещение на университет, училище или музей', 'Членовете представят тема, която са проучили'],
   array['A talk or workshop with a guest', 'A visit to a university, school or museum', 'Members present a topic they have researched']),
  ('parents', 'scribe',
   'По избор на обителта; изпратете поканите поне три седмици по-рано.',
   'The chapter''s choice; send the invitations at least three weeks ahead.',
   array['Вечеря или чаша чай за родителите', 'Кратка програма, в която членовете благодарят', 'Обща разходка или игри за цялото семейство'],
   array['A dinner or a cup of tea for the parents', 'A short programme in which the members say thank you', 'A walk or games for the whole family']),
  ('government', 'jc',
   'В работен ден, по договорка с институцията.',
   'On a working day, as agreed with the institution.',
   array['Посещение в общината или в съда', 'Среща с общински съветник или служител', 'Кратък разказ в новините за наученото'],
   array['A visit to the town hall or a court', 'A meeting with a councillor or an official', 'A short story in the news about what was learned']);

create function internal.obligatory_day_guides_json() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'day', g.day,
           'officeCode', g.office_code,
           'window', pg_catalog.jsonb_build_object('bg', g.window_bg, 'en', g.window_en),
           'ideas', pg_catalog.jsonb_build_object('bg', pg_catalog.to_jsonb(g.ideas_bg), 'en', pg_catalog.to_jsonb(g.ideas_en)),
           'updatedAt', internal.iso(g.updated_at))
         order by pg_catalog.array_position(array['frank_land', 'comfort', 'patriots', 'devotional', 'educational', 'parents', 'government'], g.day)),
         '[]'::jsonb)
    from public.obligatory_day_guides g
$$;

create function public.obligatory_day_guides() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  return internal.obligatory_day_guides_json();
end $$;

-- A list of 1 to 8 ideas, each 1 to 200 characters after trimming; null when the value is not one.
create function internal.obligatory_day_ideas(p_value jsonb) returns text[]
language plpgsql immutable set search_path = '' as $$
declare
  v_out text[] := '{}';
  v_item jsonb;
  v_text text;
begin
  if p_value is null or pg_catalog.jsonb_typeof(p_value) <> 'array' or pg_catalog.jsonb_array_length(p_value) not between 1 and 8 then
    return null;
  end if;
  for v_item in select * from pg_catalog.jsonb_array_elements(p_value) loop
    if pg_catalog.jsonb_typeof(v_item) <> 'string' then
      return null;
    end if;
    v_text := pg_catalog.btrim(v_item #>> '{}', E' \t\r\n');
    if char_length(v_text) not between 1 and 200 or v_text ~ '[\x01-\x1F\x7F]' then
      return null;
    end if;
    v_out := v_out || v_text;
  end loop;
  return v_out;
end $$;

create function public.set_obligatory_day_guide(p_day text, p_input jsonb, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_office text := p_input ->> 'officeCode';
  v_window_bg text := pg_catalog.btrim(coalesce(p_input #>> '{window,bg}', ''));
  v_window_en text := pg_catalog.btrim(coalesce(p_input #>> '{window,en}', ''));
  v_ideas_bg text[] := internal.obligatory_day_ideas(p_input #> '{ideas,bg}');
  v_ideas_en text[] := internal.obligatory_day_ideas(p_input #> '{ideas,en}');
  v_fields jsonb := '{}'::jsonb;
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() or not internal.can_for(v_uid, 'system.manage', '{}', internal.now()) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'obligatory_day.guide_changed') then
    return internal.obligatory_day_guides_json();
  end if;
  if not exists (select 1 from public.obligatory_day_guides g where g.day = p_day) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if v_office is null or not exists (select 1 from app.offices o where o.code = v_office and o.level in ('chapter', 'advisory')) then
    v_fields := v_fields || '{"officeCode":"validation.selectOption"}';
  end if;
  if char_length(v_window_bg) not between 1 and 160 then
    v_fields := v_fields || '{"window.bg":"validation.required"}';
  end if;
  if char_length(v_window_en) not between 1 and 160 then
    v_fields := v_fields || '{"window.en":"validation.required"}';
  end if;
  if v_ideas_bg is null then
    v_fields := v_fields || '{"ideas.bg":"dbCore.errors.invalidInput"}';
  end if;
  if v_ideas_en is null then
    v_fields := v_fields || '{"ideas.en":"dbCore.errors.invalidInput"}';
  end if;
  if v_fields <> '{}'::jsonb then
    perform internal.raise_validation('dbCore.errors.invalidInput', v_fields);
  end if;
  update public.obligatory_day_guides
     set office_code = v_office, window_bg = v_window_bg, window_en = v_window_en,
         ideas_bg = v_ideas_bg, ideas_en = v_ideas_en, updated_at = internal.now(), updated_by = v_uid
   where day = p_day;
  perform internal.audit_append('obligatory_day.guide_changed', 'setting', 'obligatory_day_guide:' || p_day, null, null,
    'messages.audit.obligatoryDayGuideChanged', '{}'::jsonb,
    pg_catalog.jsonb_build_object('day', p_day, 'officeCode', v_office), null, false, p_request_id);
  return internal.obligatory_day_guides_json();
end $$;

revoke all on function internal.obligatory_day_guides_json(), internal.obligatory_day_ideas(jsonb) from public, anon, authenticated;
revoke all on function public.obligatory_day_guides(), public.set_obligatory_day_guide(text, jsonb, uuid) from public, anon;
grant execute on function public.obligatory_day_guides(), public.set_obligatory_day_guide(text, jsonb, uuid) to authenticated;
