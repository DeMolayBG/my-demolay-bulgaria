-- M2h.3: the FAQ functions. list_faq for every active signed-in member (published rows, the support address
-- resolved); faq_list_all, faq_upsert, faq_delete and faq_reorder for help.manage holders (the system
-- administrators), each write audited once with ids only (never the text).
-- FaqItem {id, position, question {en,bg}, answer {en,bg}, published, updatedAt}

-- Replaces {support_email} with the address; when the address is empty, the clause "or at {support_email}" /
-- "или на {support_email}" (with its comma, if any) is dropped, and any other token is removed.
create function internal.faq_resolve(p_text text, p_email text) returns text
language sql immutable set search_path = '' as $$
  select case
    when coalesce(p_email, '') <> '' then pg_catalog.replace(p_text, '{support_email}', p_email)
    else pg_catalog.replace(
      pg_catalog.regexp_replace(p_text, ',?\s+(or at|или на)\s+\{support_email\}', '', 'g'),
      '{support_email}', '')
  end
$$;

create function internal.faq_json(p_item public.faq_items, p_email text, p_resolve boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'id', p_item.id,
    'position', p_item.position,
    'question', internal.loc(p_item.question_en, p_item.question_bg),
    'answer', case when p_resolve
                   then internal.loc(internal.faq_resolve(p_item.answer_en, p_email), internal.faq_resolve(p_item.answer_bg, p_email))
                   else internal.loc(p_item.answer_en, p_item.answer_bg) end,
    'published', p_item.published,
    'updatedAt', internal.iso(p_item.updated_at))
$$;

create function internal.faq_member() returns uuid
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
  return v_uid;
end $$;

create function internal.faq_manager() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.faq_member();
begin
  if not internal.can_for(v_uid, 'help.manage', '{}', internal.now()) then
    perform internal.raise_forbidden('faqDb.errors.forbidden', 'permission_denied');
  end if;
  return v_uid;
end $$;

create function public.list_faq() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_email text;
begin
  perform internal.faq_member();
  v_email := coalesce(internal.setting_get('support_email'), '');
  return coalesce((select pg_catalog.jsonb_agg(internal.faq_json(f, v_email, true) order by f.position)
                     from public.faq_items f where f.published), '[]'::jsonb);
end $$;

create function public.faq_list_all() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform internal.faq_manager();
  return coalesce((select pg_catalog.jsonb_agg(internal.faq_json(f, '', false) order by f.position)
                     from public.faq_items f), '[]'::jsonb);
end $$;

-- Creates (p_id null) or edits one item. The four texts are required in both languages; a new item goes last.
create function public.faq_upsert(p_id uuid, p_input jsonb, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.faq_manager();
  v_qbg text := pg_catalog.btrim(coalesce(p_input ->> 'questionBg', ''));
  v_qen text := pg_catalog.btrim(coalesce(p_input ->> 'questionEn', ''));
  v_abg text := pg_catalog.btrim(coalesce(p_input ->> 'answerBg', ''));
  v_aen text := pg_catalog.btrim(coalesce(p_input ->> 'answerEn', ''));
  v_published boolean := coalesce((p_input ->> 'published')::boolean, true);
  v_errors jsonb := '{}'::jsonb;
  v_item public.faq_items;
  v_action text := case when p_id is null then 'faq.created' else 'faq.updated' end;
begin
  if internal.audit_replay(v_uid, p_request_id, v_action) then
    select f.* into v_item from public.faq_items f
     where f.id = coalesce(p_id, (select (a.entity_id)::uuid from public.audit_log a
                                   where a.actor_id = v_uid and a.request_id = p_request_id));
    return internal.faq_json(v_item, '', false);
  end if;
  if char_length(v_qbg) not between 3 and 200 then v_errors := v_errors || '{"questionBg":"faqDb.errors.invalidInput"}'; end if;
  if char_length(v_qen) not between 3 and 200 then v_errors := v_errors || '{"questionEn":"faqDb.errors.invalidInput"}'; end if;
  if char_length(v_abg) not between 3 and 1500 then v_errors := v_errors || '{"answerBg":"faqDb.errors.invalidInput"}'; end if;
  if char_length(v_aen) not between 3 and 1500 then v_errors := v_errors || '{"answerEn":"faqDb.errors.invalidInput"}'; end if;
  if v_errors <> '{}'::jsonb then
    perform internal.raise_validation('faqDb.errors.invalidInput', v_errors);
  end if;
  if p_id is null then
    perform 1 from public.faq_items for update;
    if (select count(*) from public.faq_items) >= 60 then
      perform internal.raise_validation('faqDb.errors.tooMany', '{}'::jsonb);
    end if;
    insert into public.faq_items (position, question_bg, question_en, answer_bg, answer_en, published, updated_by)
    values ((select coalesce(max(f.position), 0) + 1 from public.faq_items f), v_qbg, v_qen, v_abg, v_aen, v_published, v_uid)
    returning * into v_item;
  else
    update public.faq_items
       set question_bg = v_qbg, question_en = v_qen, answer_bg = v_abg, answer_en = v_aen,
           published = v_published, updated_at = internal.now(), updated_by = v_uid
     where id = p_id
    returning * into v_item;
    if v_item.id is null then
      perform internal.raise_not_found('faqDb.errors.notFound');
    end if;
  end if;
  perform internal.audit_append(v_action, 'faq_item', v_item.id::text, null, null,
    case when p_id is null then 'messages.audit.faqCreated' else 'messages.audit.faqUpdated' end,
    '{}'::jsonb, pg_catalog.jsonb_build_object('published', v_item.published), null, false, p_request_id);
  return internal.faq_json(v_item, '', false);
end $$;

create function public.faq_delete(p_id uuid, p_request_id uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.faq_manager();
begin
  if internal.audit_replay(v_uid, p_request_id, 'faq.deleted') then
    return;
  end if;
  delete from public.faq_items where id = p_id;
  if not found then
    perform internal.raise_not_found('faqDb.errors.notFound');
  end if;
  perform internal.audit_append('faq.deleted', 'faq_item', p_id::text, null, null,
    'messages.audit.faqDeleted', '{}'::jsonb, '{}'::jsonb, null, false, p_request_id);
end $$;

-- p_ids is every item id in the new order; positions become 1..n in one statement (the key is deferrable).
create function public.faq_reorder(p_ids uuid[], p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.faq_manager();
begin
  if not internal.audit_replay(v_uid, p_request_id, 'faq.reordered') then
    perform 1 from public.faq_items for update;
    if p_ids is null
       or pg_catalog.cardinality(p_ids) <> (select count(*) from public.faq_items)
       or (select count(distinct u) from pg_catalog.unnest(p_ids) u) <> pg_catalog.cardinality(p_ids)
       or exists (select 1 from pg_catalog.unnest(p_ids) u where not exists (select 1 from public.faq_items f where f.id = u)) then
      perform internal.raise_validation('faqDb.errors.invalidInput', pg_catalog.jsonb_build_object('ids', 'faqDb.errors.invalidInput'));
    end if;
    update public.faq_items f
       set position = o.n, updated_at = internal.now(), updated_by = v_uid
      from pg_catalog.unnest(p_ids) with ordinality as o (id, n)
     where f.id = o.id and f.position <> o.n;
    perform internal.audit_append('faq.reordered', 'faq_item', 'all', null, null,
      'messages.audit.faqReordered', '{}'::jsonb,
      pg_catalog.jsonb_build_object('count', pg_catalog.cardinality(p_ids)), null, false, p_request_id);
  end if;
  return coalesce((select pg_catalog.jsonb_agg(internal.faq_json(f, '', false) order by f.position)
                     from public.faq_items f), '[]'::jsonb);
end $$;

revoke all on function internal.faq_resolve(text, text), internal.faq_json(public.faq_items, text, boolean),
  internal.faq_member(), internal.faq_manager()
  from public, anon, authenticated;
revoke all on function public.list_faq(), public.faq_list_all(), public.faq_upsert(uuid, jsonb, uuid),
  public.faq_delete(uuid, uuid), public.faq_reorder(uuid[], uuid)
  from public, anon;
grant execute on function public.list_faq(), public.faq_list_all(), public.faq_upsert(uuid, jsonb, uuid),
  public.faq_delete(uuid, uuid), public.faq_reorder(uuid[], uuid)
  to authenticated;
