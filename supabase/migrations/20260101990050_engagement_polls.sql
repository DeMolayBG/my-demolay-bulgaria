-- M2j.1: polls on a post or an event. One poll per post or event; 2 to 10 options; single or multiple choice; a closing
-- time; named or anonymous results. The audit rows carry the post or event as their entity, so the poll's history sits
-- with the item it belongs to.

-- Who may do what with the poll of a target: read (vote, see results), manage (create, edit, close), and see names.
-- Post: readers of the post; its editors (internal.post_can_edit, not on an archived post); names for the creator, the
-- officers of the audience (the leadership probe) and its publishers (system administrators hold post.publish everywhere).
-- Event: readers of the event; its managers (event.update) or the creator of a member-added event; names for the
-- creator and the holders of event.participants.read on its chapter.
create function internal.poll_rights(p_post_id uuid, p_event_id uuid, p_creator uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  p public.posts%rowtype;
  e public.events%rowtype;
begin
  if p_post_id is not null then
    select * into p from public.posts where id = p_post_id;
    if not found or not app.can_view_post_row(p.status, p.audience_scope, p.chapter_ids, p.audience_visibility, p.author_id) then
      return '{"read":false,"manage":false,"names":false,"open":false}'::jsonb;
    end if;
    return pg_catalog.jsonb_build_object(
      'read', true,
      'manage', p.status <> 'archived'
                and internal.post_can_edit(v_uid, p.status, internal.post_target(p.audience_scope, p.chapter_ids, p.chapter_id), p.author_id),
      'names', p_creator = v_uid or app.is_leadership_for(p.audience_scope, p.chapter_ids)
               or app.can_post('post.publish', p.audience_scope, p.chapter_ids),
      -- votes are taken only on a published post
      'open', p.status = 'published');
  end if;
  select * into e from public.events where id = p_event_id;
  if not found or not app.can_view_event_row(e.status, e.chapter_id) then
    return '{"read":false,"manage":false,"names":false,"open":false}'::jsonb;
  end if;
  return pg_catalog.jsonb_build_object(
    'read', true,
    'manage', e.status <> 'cancelled'
              and (app.can_obj('event.update', e.chapter_id)
                   or (e.open_added and e.created_by = v_uid and app.can_obj('event.add', e.chapter_id))),
    'names', p_creator = v_uid or app.can_obj('event.participants.read', e.chapter_id),
    'open', e.status = 'published');
end $$;

-- The poll as the caller may see it. Counts per option for a voter (after voting), for the managers and for everyone
-- after the close; names only for a named poll and only to the rights' "names" holders. An anonymous poll never
-- returns a user id or a name to anyone, system administrators included.
create function internal.poll_json(p_poll_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  pl public.polls%rowtype;
  v_rights jsonb;
  v_closed boolean;
  v_mine uuid[];
  v_show boolean;
  v_names boolean;
  v_voters int;
begin
  select * into pl from public.polls where id = p_poll_id;
  if not found then
    return null;
  end if;
  v_rights := internal.poll_rights(pl.post_id, pl.event_id, pl.created_by);
  v_closed := pl.closes_at <= internal.now() or pl.closed_early_at is not null;
  select coalesce(array_agg(v.option_id order by v.option_id), '{}'::uuid[]) into v_mine
    from public.poll_votes v where v.poll_id = pl.id and v.user_id = v_uid;
  v_show := v_closed or pg_catalog.cardinality(v_mine) > 0 or (v_rights ->> 'manage')::boolean or (v_rights ->> 'names')::boolean;
  v_names := pl.results = 'named' and (v_rights ->> 'names')::boolean;
  select count(distinct v.user_id)::int into v_voters from public.poll_votes v where v.poll_id = pl.id;
  return pg_catalog.jsonb_build_object(
    'id', pl.id,
    'postId', pl.post_id,
    'eventId', pl.event_id,
    'question', pg_catalog.jsonb_build_object('bg', pl.question_bg, 'en', pl.question_en),
    'kind', pl.kind,
    'maxChoices', pl.max_choices,
    'results', pl.results,
    'closesAt', internal.iso(pl.closes_at),
    'closedEarlyAt', internal.iso(pl.closed_early_at),
    'closed', v_closed,
    'createdBy', pl.created_by,
    'canManage', (v_rights ->> 'manage')::boolean,
    'canVote', not v_closed and (v_rights ->> 'open')::boolean,
    'canSeeNames', v_names,
    'hasVotes', v_voters > 0,
    'myChoices', pg_catalog.to_jsonb(v_mine),
    'voterCount', case when v_show then v_voters end,
    'options', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', o.id, 'position', o.position, 'label', pg_catalog.jsonb_build_object('bg', o.label_bg, 'en', o.label_en),
        'count', case when v_show then (select count(*)::int from public.poll_votes v where v.option_id = o.id) end,
        'voters', case when v_names then coalesce((
          select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                   'userId', m.user_id, 'displayName', internal.loc(m.display_name_en, m.display_name_bg)) order by m.display_name_en, m.user_id)
            from public.poll_votes v join public.members m on m.user_id = v.user_id
           where v.option_id = o.id), '[]'::jsonb) end) order by o.position)
        from public.poll_options o where o.poll_id = pl.id));
end $$;

-- Reads the poll of a post or an event (null when it has none). @throws PT404 when the caller cannot read the target.
create function public.poll_get(p_target_type text, p_target_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_poll uuid;
  v_rights jsonb;
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  if p_target_type is null or p_target_type not in ('post', 'event') then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('targetType', 'invalid'));
  end if;
  v_rights := internal.poll_rights(case when p_target_type = 'post' then p_target_id end,
                                   case when p_target_type = 'event' then p_target_id end, null);
  if not (v_rights ->> 'read')::boolean then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  select pl.id into v_poll from public.polls pl
   where (p_target_type = 'post' and pl.post_id = p_target_id) or (p_target_type = 'event' and pl.event_id = p_target_id);
  return case when v_poll is null then null else internal.poll_json(v_poll) end;
end $$;

-- Creates the poll of a post or an event, or edits it. Input:
--   {question:{bg,en}, kind:'single'|'multiple', maxChoices:int|null, results:'named'|'anonymous', closesAt:iso,
--    options:[{label:{bg,en}}, ...]}
-- Once a vote exists only closesAt may change, and only to a later time. An event poll closes before the event starts.
create function public.poll_save(p_target_type text, p_target_id uuid, p_input jsonb, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_now timestamptz := internal.now();
  v_post_id uuid := case when p_target_type = 'post' then p_target_id end;
  v_event_id uuid := case when p_target_type = 'event' then p_target_id end;
  v_rights jsonb;
  pl public.polls%rowtype;
  v_question_bg text := btrim(coalesce(p_input -> 'question' ->> 'bg', ''));
  v_question_en text := btrim(coalesce(p_input -> 'question' ->> 'en', ''));
  v_kind text := p_input ->> 'kind';
  v_max int;
  v_results text := p_input ->> 'results';
  v_closes timestamptz;
  v_options jsonb := p_input -> 'options';
  v_starts timestamptz;
  v_chapter uuid;
  v_has_votes boolean;
  v_i int;
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  if p_target_type is null or p_target_type not in ('post', 'event') or p_target_id is null then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('targetType', 'invalid'));
  end if;
  if pg_catalog.jsonb_typeof(p_input) is distinct from 'object' then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('input', 'invalid'));
  end if;
  v_rights := internal.poll_rights(v_post_id, v_event_id, null);
  if not (v_rights ->> 'read')::boolean then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if not (v_rights ->> 'manage')::boolean then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'poll.created') then
    select * into pl from public.polls where post_id = v_post_id or event_id = v_event_id;
    return internal.poll_json(pl.id);
  end if;
  -- the closing time
  begin
    v_closes := (p_input ->> 'closesAt')::timestamptz;
  exception when others then
    v_closes := null;
  end;
  if v_closes is null then
    perform internal.raise_validation('engagementDb.errors.pollClosesAt', pg_catalog.jsonb_build_object('closesAt', 'engagementDb.errors.pollClosesAt'));
  end if;
  if v_event_id is not null then
    select e.starts_at, e.chapter_id into v_starts, v_chapter from public.events e where e.id = v_event_id;
    if v_closes > v_starts then
      perform internal.raise_validation('engagementDb.errors.pollAfterEvent', pg_catalog.jsonb_build_object('closesAt', 'engagementDb.errors.pollAfterEvent'));
    end if;
  else
    select p.chapter_id into v_chapter from public.posts p where p.id = v_post_id;
  end if;

  select * into pl from public.polls where (post_id = v_post_id or event_id = v_event_id) for update;
  v_has_votes := found and exists (select 1 from public.poll_votes v where v.poll_id = pl.id);
  if v_has_votes then
    -- options and settings are locked once someone voted; the closing time may only move later
    if v_closes < pl.closes_at or v_closes <= v_now then
      perform internal.raise_conflict('engagementDb.errors.pollLocked');
    end if;
    update public.polls set closes_at = v_closes, updated_at = v_now where id = pl.id;
    return internal.poll_json(pl.id);
  end if;

  -- full validation for a new poll or one nobody voted in yet
  if v_closes <= v_now then
    perform internal.raise_validation('engagementDb.errors.pollClosesAt', pg_catalog.jsonb_build_object('closesAt', 'engagementDb.errors.pollClosesAt'));
  end if;
  if v_question_bg = '' and v_question_en = '' or char_length(v_question_bg) > 300 or char_length(v_question_en) > 300 then
    perform internal.raise_validation('engagementDb.errors.pollQuestion', pg_catalog.jsonb_build_object('question', 'engagementDb.errors.pollQuestion'));
  end if;
  if v_kind is null or v_kind not in ('single', 'multiple') or v_results is null or v_results not in ('named', 'anonymous') then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('kind', 'invalid'));
  end if;
  if pg_catalog.jsonb_typeof(v_options) is distinct from 'array' or pg_catalog.jsonb_array_length(v_options) not between 2 and 10 then
    perform internal.raise_validation('engagementDb.errors.pollOptions', pg_catalog.jsonb_build_object('options', 'engagementDb.errors.pollOptions'));
  end if;
  if exists (select 1 from pg_catalog.jsonb_array_elements(v_options) o
              where btrim(coalesce(o -> 'label' ->> 'bg', '')) = '' and btrim(coalesce(o -> 'label' ->> 'en', '')) = ''
                 or char_length(coalesce(o -> 'label' ->> 'bg', '')) > 120 or char_length(coalesce(o -> 'label' ->> 'en', '')) > 120) then
    perform internal.raise_validation('engagementDb.errors.pollOptionLabel', pg_catalog.jsonb_build_object('options', 'engagementDb.errors.pollOptionLabel'));
  end if;
  if v_kind = 'multiple' then
    begin
      v_max := (p_input ->> 'maxChoices')::int;
    exception when others then
      v_max := -1;
    end;
    if v_max is not null and (v_max < 2 or v_max > pg_catalog.jsonb_array_length(v_options)) then
      perform internal.raise_validation('engagementDb.errors.pollMaxChoices', pg_catalog.jsonb_build_object('maxChoices', 'engagementDb.errors.pollMaxChoices'));
    end if;
  end if;

  if pl.id is null then
    insert into public.polls (post_id, event_id, question_bg, question_en, kind, max_choices, results, closes_at, created_by)
    values (v_post_id, v_event_id, v_question_bg, v_question_en, v_kind, v_max, v_results, v_closes, v_uid)
    returning * into pl;
    perform internal.audit_append('poll.created', case when v_post_id is null then 'event' else 'announcement' end,
      p_target_id::text, v_chapter, null, 'messages.audit.pollCreated',
      pg_catalog.jsonb_build_object('question', internal.loc(v_question_en, v_question_bg)),
      pg_catalog.jsonb_build_object('pollId', pl.id, 'kind', v_kind, 'results', v_results,
        'options', pg_catalog.jsonb_array_length(v_options), 'closesAt', internal.iso(v_closes)), null, false, p_request_id);
  else
    update public.polls
       set question_bg = v_question_bg, question_en = v_question_en, kind = v_kind, max_choices = v_max,
           results = v_results, closes_at = v_closes, updated_at = v_now
     where id = pl.id;
    delete from public.poll_options where poll_id = pl.id;
  end if;
  for v_i in 0 .. pg_catalog.jsonb_array_length(v_options) - 1 loop
    insert into public.poll_options (poll_id, position, label_bg, label_en)
    values (pl.id, v_i, btrim(coalesce(v_options -> v_i -> 'label' ->> 'bg', '')), btrim(coalesce(v_options -> v_i -> 'label' ->> 'en', '')));
  end loop;
  return internal.poll_json(pl.id);
end $$;

-- Closes a poll now (before its closing time). Audited.
create function public.poll_close(p_poll_id uuid, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  pl public.polls%rowtype;
  v_rights jsonb;
  v_chapter uuid;
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  select * into pl from public.polls where id = p_poll_id for update;
  if not found then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  v_rights := internal.poll_rights(pl.post_id, pl.event_id, pl.created_by);
  if not (v_rights ->> 'read')::boolean then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if not (v_rights ->> 'manage')::boolean then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  if internal.audit_replay(v_uid, p_request_id, 'poll.closed')
     or pl.closed_early_at is not null or pl.closes_at <= internal.now() then
    return internal.poll_json(pl.id);
  end if;
  update public.polls set closed_early_at = internal.now(), updated_at = internal.now() where id = pl.id;
  v_chapter := coalesce((select p.chapter_id from public.posts p where p.id = pl.post_id),
                        (select e.chapter_id from public.events e where e.id = pl.event_id));
  perform internal.audit_append('poll.closed', case when pl.post_id is null then 'event' else 'announcement' end,
    coalesce(pl.post_id, pl.event_id)::text, v_chapter, null, 'messages.audit.pollClosed',
    pg_catalog.jsonb_build_object('question', internal.loc(pl.question_en, pl.question_bg)),
    pg_catalog.jsonb_build_object('pollId', pl.id), null, false, p_request_id);
  return internal.poll_json(pl.id);
end $$;

-- Replaces the caller's choice until the poll closes. One option for a single-choice poll; 1 to maxChoices (or every
-- option) for a multiple-choice poll. An empty array withdraws the vote.
create function public.poll_vote(p_poll_id uuid, p_option_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  pl public.polls%rowtype;
  v_rights jsonb;
  v_ids uuid[];
  v_n int;
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  select * into pl from public.polls where id = p_poll_id;
  if not found then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  v_rights := internal.poll_rights(pl.post_id, pl.event_id, pl.created_by);
  if not (v_rights ->> 'read')::boolean then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if pl.closes_at <= internal.now() or pl.closed_early_at is not null or not (v_rights ->> 'open')::boolean then
    perform internal.raise_conflict('engagementDb.errors.pollClosed');
  end if;
  select coalesce(array_agg(distinct x), '{}'::uuid[]) into v_ids from unnest(coalesce(p_option_ids, '{}'::uuid[])) x where x is not null;
  v_n := pg_catalog.cardinality(v_ids);
  if exists (select 1 from unnest(v_ids) x where not exists (select 1 from public.poll_options o where o.id = x and o.poll_id = pl.id)) then
    perform internal.raise_validation('engagementDb.errors.pollChoice', pg_catalog.jsonb_build_object('options', 'engagementDb.errors.pollChoice'));
  end if;
  if (pl.kind = 'single' and v_n > 1) or (pl.kind = 'multiple' and pl.max_choices is not null and v_n > pl.max_choices) then
    perform internal.raise_validation('engagementDb.errors.pollChoice', pg_catalog.jsonb_build_object('options', 'engagementDb.errors.pollChoice'));
  end if;
  delete from public.poll_votes v where v.poll_id = pl.id and v.user_id = v_uid and v.option_id <> all (v_ids);
  insert into public.poll_votes (poll_id, option_id, user_id)
  select pl.id, x, v_uid from unnest(v_ids) x
  on conflict (poll_id, option_id, user_id) do nothing;
  return internal.poll_json(pl.id);
end $$;

-- The results (the same object as poll_get). Kept as its own call for the spec's name.
create function public.poll_results(p_poll_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  pl public.polls%rowtype;
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  select * into pl from public.polls where id = p_poll_id;
  if not found or not (internal.poll_rights(pl.post_id, pl.event_id, pl.created_by) ->> 'read')::boolean then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  return internal.poll_json(pl.id);
end $$;
