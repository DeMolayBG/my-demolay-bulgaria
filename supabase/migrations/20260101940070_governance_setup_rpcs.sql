-- M2e.1 governance, rule 6: the "About your chapter" questions (M2e.5). Officer questions only (owner answer 3
-- of 2026-12-24: the chapter details stay with the beta questionnaire). An answer naming a holder is applied
-- at once with basis gap_answer when the answerer may record it on this path (the Chairman and the MC for any
-- chapter office of their chapter, never themselves into an office with a role); otherwise it waits for the
-- Chairman, or for an admin when the chapter has no Chairman. "Who is active" answers are proposals only:
-- M2e never changes a person's status. The step's own progress (owner answer 5) is chapter_setup_progress.

-- May the user answer for the chapter: chapter.setup.answer there, and for the advisor member type only an
-- advisor of that chapter (an advisor at large answers nothing).
create function internal.chapter_setup_may_answer(p_uid uuid, p_chapter uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select internal.can_for(p_uid, 'chapter.setup.answer', pg_catalog.jsonb_build_object('chapterId', p_chapter), internal.now())
     and exists (select 1 from public.chapters c where c.id = p_chapter and c.kind = 'chapter')
$$;

-- May the user review the chapter's pending answers: its Chairman, an admin when it has none, the sysadmin.
create function internal.chapter_setup_may_review(p_uid uuid, p_chapter uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select internal.office_is_sysadmin(p_uid)
      or internal.office_holds_role(p_uid, 'ch_chairman', p_chapter)
      or (cardinality(internal.chapter_chairmen(p_chapter)) = 0 and internal.governance_is_admin(p_uid))
$$;

create function internal.chapter_setup_answer_json(a public.chapter_setup_answers) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object('id', a.id, 'chapterId', a.chapter_id, 'kind', a.kind, 'officeCode', a.office_code,
    'person', internal.minutes_person_json(a.person_id, a.user_id), 'answer', a.answer, 'startsOn', a.starts_on,
    'status', a.status, 'termId', a.term_id, 'createdAt', internal.iso(a.created_at),
    'answeredBy', internal.minutes_person_json(null, a.answered_by))
$$;

-- What the step needs: the offices without an open term (the 23 chapter offices and the Chairman), the
-- chapter's people (names, member type, whether they have an account: the roster slice that people without
-- person.chapter.read need), the pending answers for a reviewer, and the caller's progress.
create function public.chapter_setup_gaps(p_chapter uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := internal.admin_caller();
  v_review boolean;
  pr public.chapter_setup_progress%rowtype;
begin
  if not internal.chapter_setup_may_answer(v_uid, p_chapter) and not internal.chapter_setup_may_review(v_uid, p_chapter) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  v_review := internal.chapter_setup_may_review(v_uid, p_chapter);
  select * into pr from public.chapter_setup_progress x where x.user_id = v_uid and x.chapter_id = p_chapter;
  return pg_catalog.jsonb_build_object(
    'chapterId', p_chapter,
    'vacantOffices', coalesce((
      select pg_catalog.jsonb_agg(o.code order by o.sort_order) from app.offices o
       where o.level in ('chapter', 'advisory')
         and not exists (select 1 from public.office_terms t
                          where t.chapter_id = p_chapter and t.office_code = o.code and t.closed_on is null)), '[]'::jsonb),
    'people', coalesce((
      select pg_catalog.jsonb_agg(x.j order by x.j #>> '{displayName,en}') from (
        select pg_catalog.jsonb_build_object('personId', p.id, 'userId', internal.office_person_user(p.id, null),
                 'displayName', internal.office_holder_json(p.id, null) -> 'displayName',
                 'memberType', internal.person_effective_member_type(p),
                 'hasAccount', internal.office_person_user(p.id, null) is not null) j
          from public.person_records p
         where p.chapter_id = p_chapter and coalesce(internal.person_effective_status(p), '') in ('active', 'pending')
        union all
        select pg_catalog.jsonb_build_object('personId', null, 'userId', m.user_id,
                 'displayName', internal.loc(m.display_name_en, m.display_name_bg), 'memberType', m.member_type,
                 'hasAccount', true)
          from public.members m
         where m.chapter_id = p_chapter and m.status in ('active', 'pending') and m.member_type <> 'parent'
           and not exists (select 1 from public.person_records p where p.claimed_user_id = m.user_id)) x), '[]'::jsonb),
    'pending', case when v_review then coalesce((
      select pg_catalog.jsonb_agg(internal.chapter_setup_answer_json(a) order by a.created_at)
        from public.chapter_setup_answers a where a.chapter_id = p_chapter and a.status = 'pending'), '[]'::jsonb)
      else '[]'::jsonb end,
    'canReview', v_review,
    'progress', pg_catalog.jsonb_build_object('deferrals', coalesce(pr.deferrals, 0),
      'completedAt', internal.iso(pr.completed_at)));
end $$;

-- Applies one office_holder answer through the office core (basis gap_answer). Returns the term id.
create function internal.chapter_setup_apply(a public.chapter_setup_answers, p_actor uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_res jsonb;
begin
  v_res := internal.office_record_core(p_actor, a.office_code, a.chapter_id, a.person_id, a.user_id,
    coalesce(a.starts_on, internal.office_today()), 'gap_answer', null, a.id, null, null, true);
  return (v_res #>> '{term,id}')::uuid;
end $$;

-- Saves 1 to 30 answers: [{kind, officeCode?, personId?, userId?, answer, startsOn?}]. Each is audited
-- chapter_setup.answered; an applied holder answer also writes the office entries.
create function public.answer_chapter_setup(p_chapter uuid, p_answers jsonb, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  x jsonb;
  a public.chapter_setup_answers%rowtype;
  v_out jsonb := '[]'::jsonb;
  v_status text;
  v_term uuid;
  v_person uuid;
  v_user uuid;
begin
  v_uid := internal.admin_caller();
  if internal.audit_replay(v_uid, p_request_id, 'chapter_setup.answered') then
    return '[]'::jsonb;
  end if;
  if p_answers is null or pg_catalog.jsonb_typeof(p_answers) <> 'array'
     or pg_catalog.jsonb_array_length(p_answers) not between 1 and 30 then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('answers', 'invalid'));
  end if;
  if not internal.chapter_setup_may_answer(v_uid, p_chapter) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  for x in select * from pg_catalog.jsonb_array_elements(p_answers) loop
    v_person := internal.try_uuid(x ->> 'personId');
    v_user := internal.try_uuid(x ->> 'userId');
    if coalesce(x ->> 'kind', '') = 'office_holder'
       and not exists (select 1 from app.offices o where o.code = x ->> 'officeCode' and o.level in ('chapter', 'advisory')) then
      perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('officeCode', 'invalid'));
    end if;
    -- vacant and unknown change nothing; activity answers are proposals for the reviewer
    v_status := case when x ->> 'kind' = 'office_holder' and x ->> 'answer' = 'person' then 'pending'
                     when x ->> 'kind' = 'person_active' then 'pending'
                     else 'applied' end;
    begin
      insert into public.chapter_setup_answers (chapter_id, answered_by, kind, office_code, person_id, user_id, answer, starts_on, status)
      values (p_chapter, v_uid, x ->> 'kind', x ->> 'officeCode', v_person, v_user, x ->> 'answer',
              (x ->> 'startsOn')::date, v_status)
      returning * into a;
    exception when check_violation or not_null_violation or foreign_key_violation or invalid_datetime_format
                   or invalid_text_representation then
      perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('answers', 'invalid'));
    end;
    perform internal.audit_append('chapter_setup.answered', 'chapter_setup', a.id::text, p_chapter, null,
      'governanceDb.audit.setupAnswered', '{}'::jsonb,
      pg_catalog.jsonb_build_object('answerId', a.id, 'kind', a.kind, 'officeCode', a.office_code, 'answer', a.answer,
                                    'status', a.status),
      v_uid, false, case when v_out = '[]'::jsonb then p_request_id end);
    -- apply at once when the recorder rule of the gap path allows it (rule 6)
    if a.kind = 'office_holder' and a.answer = 'person'
       and internal.can_record_office(v_uid, a.office_code, p_chapter, a.person_id, a.user_id, 'gap_answer', null, true) is null then
      v_term := internal.chapter_setup_apply(a, v_uid);
      update public.chapter_setup_answers set status = 'applied', term_id = v_term, reviewed_by = v_uid,
             reviewed_at = internal.now()
       where id = a.id returning * into a;
      perform internal.audit_append('chapter_setup.applied', 'chapter_setup', a.id::text, p_chapter, null,
        'governanceDb.audit.setupApplied', '{}'::jsonb,
        pg_catalog.jsonb_build_object('answerId', a.id, 'officeCode', a.office_code, 'termId', v_term), v_uid);
    end if;
    v_out := v_out || internal.chapter_setup_answer_json(a);
  end loop;
  insert into public.chapter_setup_progress (user_id, chapter_id, completed_at)
  values (v_uid, p_chapter, internal.now())
  on conflict (user_id, chapter_id) do update set completed_at = internal.now(), updated_at = internal.now();
  if exists (select 1 from pg_catalog.jsonb_array_elements(v_out) e where e ->> 'status' = 'pending') then
    perform internal.notify_users(
      case when cardinality(internal.chapter_chairmen(p_chapter)) > 0 then internal.chapter_chairmen(p_chapter)
           else internal.audience_with_permission('person.read', null) end,
      'approvals', 'governanceDb.notifications.setupPending', '{}'::jsonb,
      pg_catalog.jsonb_build_object('to', '/chapter/offices', 'entityType', 'chapter_setup', 'entityId', p_chapter), v_uid);
  end if;
  return v_out;
end $$;

-- Applies or rejects a pending answer. Applying a holder answer records the office (basis gap_answer) in the
-- reviewer's name; applying an activity answer only acknowledges it.
create function public.review_chapter_setup(p_answer uuid, p_decision text, p_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  a public.chapter_setup_answers%rowtype;
  v_term uuid;
  v_action text := case when p_decision = 'apply' then 'chapter_setup.applied' else 'chapter_setup.rejected' end;
begin
  v_uid := internal.admin_caller();
  if p_decision is null or p_decision not in ('apply', 'reject') then
    perform internal.raise_validation('dbCore.errors.invalidInput', pg_catalog.jsonb_build_object('decision', 'invalid'));
  end if;
  select * into a from public.chapter_setup_answers x where x.id = p_answer for update;
  if not found or not internal.chapter_setup_may_review(v_uid, a.chapter_id) then
    perform internal.raise_not_found('dbCore.errors.notFound');
  end if;
  if internal.audit_replay(v_uid, p_request_id, v_action) then
    return internal.chapter_setup_answer_json(a);
  end if;
  if a.status <> 'pending' then
    perform internal.raise_conflict('governanceDb.errors.invalidTransition');
  end if;
  if p_decision = 'apply' and a.kind = 'office_holder' then
    v_term := internal.chapter_setup_apply(a, v_uid);
  end if;
  update public.chapter_setup_answers
     set status = case when p_decision = 'apply' then 'applied' else 'rejected' end, term_id = v_term,
         reviewed_by = v_uid, reviewed_at = internal.now()
   where id = a.id returning * into a;
  perform internal.audit_append(v_action, 'chapter_setup', a.id::text, a.chapter_id, null,
    case when p_decision = 'apply' then 'governanceDb.audit.setupApplied' else 'governanceDb.audit.setupRejected' end, '{}'::jsonb,
    pg_catalog.jsonb_build_object('answerId', a.id, 'officeCode', a.office_code, 'termId', v_term), v_uid, false, p_request_id);
  return internal.chapter_setup_answer_json(a);
end $$;

-- "Ask me later": at most three times; then the card stays and nothing blocks sign-in. Own row, not audited.
create function public.chapter_setup_defer(p_chapter uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.admin_caller();
  pr public.chapter_setup_progress%rowtype;
begin
  if not internal.chapter_setup_may_answer(v_uid, p_chapter) then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'permission_denied');
  end if;
  insert into public.chapter_setup_progress (user_id, chapter_id, deferrals)
  values (v_uid, p_chapter, 1)
  on conflict (user_id, chapter_id) do update
     set deferrals = least(public.chapter_setup_progress.deferrals + 1, 3), updated_at = internal.now()
  returning * into pr;
  return pg_catalog.jsonb_build_object('deferrals', pr.deferrals, 'completedAt', internal.iso(pr.completed_at));
end $$;

revoke all on function internal.chapter_setup_may_answer(uuid, uuid), internal.chapter_setup_may_review(uuid, uuid),
  internal.chapter_setup_answer_json(public.chapter_setup_answers),
  internal.chapter_setup_apply(public.chapter_setup_answers, uuid)
  from public, anon, authenticated;
revoke all on function public.chapter_setup_gaps(uuid), public.answer_chapter_setup(uuid, jsonb, uuid),
  public.review_chapter_setup(uuid, text, uuid), public.chapter_setup_defer(uuid)
  from public, anon;
grant execute on function public.chapter_setup_gaps(uuid), public.answer_chapter_setup(uuid, jsonb, uuid),
  public.review_chapter_setup(uuid, text, uuid), public.chapter_setup_defer(uuid)
  to authenticated;
