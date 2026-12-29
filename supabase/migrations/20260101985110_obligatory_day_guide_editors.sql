-- Obligatory-day guidance, owner decisions of 2026-12-29 (follows 20260101985100):
--  (c) the Executive Officer (EO) and the national staff edit the guidance too: the new permission
--      obligatory_day.manage (national; the sysadmin at system scope) replaces system.manage.
--  (d) no day has a responsible office ("each day can be by all"): office_code goes. Every active person
--      (parents included) may propose an idea for a day; an editor approves it (with the Bulgarian and English
--      wording, which is then appended to the day's ideas) or rejects it (with an optional reason). Each decision
--      is audited (obligatory_day.idea_approved / idea_rejected, ids only, never the text) and the proposer gets
--      an 'approvals' notification. The shown ideas are capped at 12 per language (was 8).
--
--  * public.obligatory_day_idea_proposals: RLS forced, no grant; read through the RPCs below.
--  * public.propose_obligatory_day_idea(day, body, request_id): any active person; at most 5 pending at once.
--  * public.my_obligatory_day_ideas(): the caller's own proposals, newest first.
--  * public.obligatory_day_idea_queue(): editors; the pending proposals, oldest first, with the proposer.
--  * public.decide_obligatory_day_idea(id, decision, input, request_id): editors.

-- (d) no responsible office
drop index public.obligatory_day_guides_office_idx;
alter table public.obligatory_day_guides drop column office_code;
comment on table public.obligatory_day_guides is 'Reference content: guidance per obligatory day (date window, ideas), editable by the EO, the national staff and system administrators.';

-- up to 12 ideas per language
alter table public.obligatory_day_guides drop constraint obligatory_day_guides_ideas_bg_check;
alter table public.obligatory_day_guides drop constraint obligatory_day_guides_ideas_en_check;
alter table public.obligatory_day_guides
  add constraint obligatory_day_guides_ideas_bg_check check (pg_catalog.cardinality(ideas_bg) between 1 and 12),
  add constraint obligatory_day_guides_ideas_en_check check (pg_catalog.cardinality(ideas_en) between 1 and 12);

create table public.obligatory_day_idea_proposals (
  id          uuid primary key default gen_random_uuid(),
  day         text not null references public.obligatory_day_guides (day) on delete cascade,
  body        text not null check (char_length(body) between 1 and 200),
  proposed_by uuid references public.members (user_id) on delete set null,
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reason      text check (reason is null or char_length(reason) between 1 and 300),
  decided_by  uuid references public.members (user_id) on delete set null,
  decided_at  timestamptz,
  created_at  timestamptz not null default internal.now(),
  check ((status = 'pending') = (decided_at is null))
);
comment on table public.obligatory_day_idea_proposals is 'Ideas for an obligatory day proposed by members and parents; an editor (obligatory_day.manage) approves or rejects each.';
create index obligatory_day_idea_proposals_day_idx on public.obligatory_day_idea_proposals (day);
create index obligatory_day_idea_proposals_pending_idx on public.obligatory_day_idea_proposals (created_at) where status = 'pending';
create index obligatory_day_idea_proposals_proposed_by_idx on public.obligatory_day_idea_proposals (proposed_by, created_at desc);
create index obligatory_day_idea_proposals_decided_by_idx on public.obligatory_day_idea_proposals (decided_by);

alter table public.obligatory_day_idea_proposals enable row level security;
alter table public.obligatory_day_idea_proposals force row level security;
revoke all on public.obligatory_day_idea_proposals from public, anon, authenticated;

insert into app.audit_actions (code) values ('obligatory_day.idea_approved'), ('obligatory_day.idea_rejected')
on conflict do nothing;

-- An editor of the guidance: obligatory_day.manage at national scope (the sysadmin's system grant covers it).
create function internal.obligatory_day_editor(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select internal.can_for(p_uid, 'obligatory_day.manage', '{"chapterId":null,"level":"national"}'::jsonb, internal.now())
$$;

create or replace function internal.obligatory_day_guides_json() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'day', g.day,
           'window', pg_catalog.jsonb_build_object('bg', g.window_bg, 'en', g.window_en),
           'ideas', pg_catalog.jsonb_build_object('bg', pg_catalog.to_jsonb(g.ideas_bg), 'en', pg_catalog.to_jsonb(g.ideas_en)),
           'updatedAt', internal.iso(g.updated_at))
         order by pg_catalog.array_position(array['frank_land', 'comfort', 'patriots', 'devotional', 'educational', 'parents', 'government'], g.day)),
         '[]'::jsonb)
    from public.obligatory_day_guides g
$$;

-- One idea: 1 to 200 characters after trimming, no control character; null when the value is not one.
create function internal.obligatory_day_idea_text(p_value text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  v_text text := pg_catalog.btrim(coalesce(p_value, ''), E' \t\r\n');
begin
  if char_length(v_text) not between 1 and 200 or v_text ~ '[\x01-\x1F\x7F]' then
    return null;
  end if;
  return v_text;
end $$;

-- A list of 1 to 12 ideas, each a valid idea; null when the value is not one.
create or replace function internal.obligatory_day_ideas(p_value jsonb) returns text[]
language plpgsql immutable set search_path = '' as $$
declare
  v_out text[] := '{}';
  v_item jsonb;
  v_text text;
begin
  if p_value is null or pg_catalog.jsonb_typeof(p_value) <> 'array' or pg_catalog.jsonb_array_length(p_value) not between 1 and 12 then
    return null;
  end if;
  for v_item in select * from pg_catalog.jsonb_array_elements(p_value) loop
    if pg_catalog.jsonb_typeof(v_item) <> 'string' then
      return null;
    end if;
    v_text := internal.obligatory_day_idea_text(v_item #>> '{}');
    if v_text is null then
      return null;
    end if;
    v_out := v_out || v_text;
  end loop;
  return v_out;
end $$;

create or replace function public.set_obligatory_day_guide(p_day text, p_input jsonb, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_window_bg text := pg_catalog.btrim(coalesce(p_input #>> '{window,bg}', ''));
  v_window_en text := pg_catalog.btrim(coalesce(p_input #>> '{window,en}', ''));
  v_ideas_bg text[] := internal.obligatory_day_ideas(p_input #> '{ideas,bg}');
  v_ideas_en text[] := internal.obligatory_day_ideas(p_input #> '{ideas,en}');
  v_fields jsonb := '{}'::jsonb;
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() or not internal.obligatory_day_editor(v_uid) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'obligatory_day.guide_changed') then
    return internal.obligatory_day_guides_json();
  end if;
  if not exists (select 1 from public.obligatory_day_guides g where g.day = p_day) then
    perform internal.raise_not_found('dbCore.errors.notFound');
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
     set window_bg = v_window_bg, window_en = v_window_en,
         ideas_bg = v_ideas_bg, ideas_en = v_ideas_en, updated_at = internal.now(), updated_by = v_uid
   where day = p_day;
  perform internal.audit_append('obligatory_day.guide_changed', 'setting', 'obligatory_day_guide:' || p_day, null, null,
    'messages.audit.obligatoryDayGuideChanged', '{}'::jsonb,
    pg_catalog.jsonb_build_object('day', p_day), null, false, p_request_id);
  return internal.obligatory_day_guides_json();
end $$;

-- One proposal; the proposer only for an editor's queue.
create function internal.obligatory_day_idea_json(p public.obligatory_day_idea_proposals, p_with_proposer boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'id', p.id,
    'day', p.day,
    'body', p.body,
    'status', p.status,
    'reason', p.reason,
    'proposer', case when p_with_proposer and p.proposed_by is not null then internal.person_ref(p.proposed_by) end,
    'createdAt', internal.iso(p.created_at),
    'decidedAt', case when p.decided_at is null then null else internal.iso(p.decided_at) end)
$$;

create function internal.obligatory_day_ideas_mine_json(p_uid uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(pg_catalog.jsonb_agg(internal.obligatory_day_idea_json(x, false) order by x.created_at desc, x.id), '[]'::jsonb)
    from (select * from public.obligatory_day_idea_proposals p
           where p.proposed_by = p_uid
           order by p.created_at desc, p.id limit 50) x
$$;

create function internal.obligatory_day_idea_queue_json() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(pg_catalog.jsonb_agg(internal.obligatory_day_idea_json(x, true) order by x.created_at, x.id), '[]'::jsonb)
    from (select * from public.obligatory_day_idea_proposals p
           where p.status = 'pending'
           order by p.created_at, p.id limit 200) x
$$;

create function public.propose_obligatory_day_idea(p_day text, p_body text, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_body text := internal.obligatory_day_idea_text(p_body);
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  -- A repeated request (same id, same caller) returns the list without a second row.
  if p_request_id is not null and exists (
       select 1 from public.obligatory_day_idea_proposals p where p.proposed_by = v_uid and p.id = p_request_id) then
    return internal.obligatory_day_ideas_mine_json(v_uid);
  end if;
  if not exists (select 1 from public.obligatory_day_guides g where g.day = p_day) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if v_body is null then
    perform internal.raise_validation('dbCore.errors.invalidInput', '{"body":"validation.required"}'::jsonb);
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('obligatory_day_idea:' || v_uid::text, 0));
  if (select count(*) from public.obligatory_day_idea_proposals p where p.proposed_by = v_uid and p.status = 'pending') >= 5 then
    perform internal.raise_validation('eventsDb.errors.tooManyIdeas', '{"body":"eventsDb.errors.tooManyIdeas"}'::jsonb);
  end if;
  insert into public.obligatory_day_idea_proposals (id, day, body, proposed_by)
  values (coalesce(p_request_id, gen_random_uuid()), p_day, v_body, v_uid);
  return internal.obligatory_day_ideas_mine_json(v_uid);
end $$;

create function public.my_obligatory_day_ideas() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  return internal.obligatory_day_ideas_mine_json(v_uid);
end $$;

create function public.obligatory_day_idea_queue() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() or not internal.obligatory_day_editor(v_uid) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  return internal.obligatory_day_idea_queue_json();
end $$;

-- p_decision 'approve': p_input {bg, en} (each a valid idea) is appended to the day's ideas (at most 12 each).
-- p_decision 'reject': p_input {reason} is optional (1 to 300 characters when given).
create function public.decide_obligatory_day_idea(p_id uuid, p_decision text, p_input jsonb default '{}', p_request_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_action text := case p_decision when 'approve' then 'obligatory_day.idea_approved' when 'reject' then 'obligatory_day.idea_rejected' end;
  p public.obligatory_day_idea_proposals;
  g public.obligatory_day_guides;
  v_bg text;
  v_en text;
  v_reason text;
  v_fields jsonb := '{}'::jsonb;
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() or not internal.obligatory_day_editor(v_uid) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if v_action is null then
    perform internal.raise_validation('dbCore.errors.invalidInput', '{"decision":"validation.selectOption"}'::jsonb);
  end if;
  if internal.audit_replay(v_uid, p_request_id, v_action) then
    return internal.obligatory_day_idea_queue_json();
  end if;
  select * into p from public.obligatory_day_idea_proposals x where x.id = p_id for update;
  if p.id is null then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if p.status <> 'pending' then
    perform internal.raise_conflict('eventsDb.errors.ideaDecided');
  end if;

  if p_decision = 'approve' then
    v_bg := internal.obligatory_day_idea_text(p_input ->> 'bg');
    v_en := internal.obligatory_day_idea_text(p_input ->> 'en');
    if v_bg is null then
      v_fields := v_fields || '{"bg":"validation.required"}';
    end if;
    if v_en is null then
      v_fields := v_fields || '{"en":"validation.required"}';
    end if;
    if v_fields <> '{}'::jsonb then
      perform internal.raise_validation('dbCore.errors.invalidInput', v_fields);
    end if;
    select * into g from public.obligatory_day_guides x where x.day = p.day for update;
    if pg_catalog.cardinality(g.ideas_bg) >= 12 or pg_catalog.cardinality(g.ideas_en) >= 12 then
      perform internal.raise_validation('eventsDb.errors.guideFull', '{"bg":"eventsDb.errors.guideFull"}'::jsonb);
    end if;
    update public.obligatory_day_guides
       set ideas_bg = ideas_bg || v_bg, ideas_en = ideas_en || v_en, updated_at = internal.now(), updated_by = v_uid
     where day = p.day;
    update public.obligatory_day_idea_proposals
       set status = 'approved', decided_by = v_uid, decided_at = internal.now()
     where id = p.id;
    perform internal.audit_append(v_action, 'setting', 'obligatory_day_idea:' || p.id, null, p.proposed_by,
      'messages.audit.obligatoryDayIdeaApproved', '{}'::jsonb,
      pg_catalog.jsonb_build_object('day', p.day, 'proposalId', p.id), null, false, p_request_id);
    perform internal.notify_users(array[p.proposed_by], 'approvals', 'messages.notifications.obligatoryIdeaApproved', '{}'::jsonb,
      pg_catalog.jsonb_build_object('to', '/events', 'entityType', 'setting', 'entityId', 'obligatory_day_idea:' || p.id), v_uid);
  else
    v_reason := nullif(pg_catalog.btrim(coalesce(p_input ->> 'reason', '')), '');
    if v_reason is not null and (char_length(v_reason) > 300 or v_reason ~ '[\x01-\x09\x0B-\x1F\x7F]') then
      perform internal.raise_validation('dbCore.errors.invalidInput', '{"reason":"dbCore.errors.invalidInput"}'::jsonb);
    end if;
    update public.obligatory_day_idea_proposals
       set status = 'rejected', reason = v_reason, decided_by = v_uid, decided_at = internal.now()
     where id = p.id;
    perform internal.audit_append(v_action, 'setting', 'obligatory_day_idea:' || p.id, null, p.proposed_by,
      'messages.audit.obligatoryDayIdeaRejected', '{}'::jsonb,
      pg_catalog.jsonb_build_object('day', p.day, 'proposalId', p.id), null, false, p_request_id);
    perform internal.notify_users(array[p.proposed_by], 'approvals', 'messages.notifications.obligatoryIdeaRejected', '{}'::jsonb,
      pg_catalog.jsonb_build_object('to', '/events', 'entityType', 'setting', 'entityId', 'obligatory_day_idea:' || p.id), v_uid);
  end if;
  return internal.obligatory_day_idea_queue_json();
end $$;

revoke all on function internal.obligatory_day_editor(uuid), internal.obligatory_day_idea_text(text),
  internal.obligatory_day_idea_json(public.obligatory_day_idea_proposals, boolean), internal.obligatory_day_ideas_mine_json(uuid),
  internal.obligatory_day_idea_queue_json()
  from public, anon, authenticated;
revoke all on function public.propose_obligatory_day_idea(text, text, uuid), public.my_obligatory_day_ideas(),
  public.obligatory_day_idea_queue(), public.decide_obligatory_day_idea(uuid, text, jsonb, uuid)
  from public, anon;
grant execute on function public.propose_obligatory_day_idea(text, text, uuid), public.my_obligatory_day_ideas(),
  public.obligatory_day_idea_queue(), public.decide_obligatory_day_idea(uuid, text, jsonb, uuid)
  to authenticated;
