-- M2e.1 governance: the daily sweep (rule 9) and the claim hook (rule 4). office_absence_flags, which the
-- spec's file table lists here, lives with the minutes RPCs (940060) because it reads their streaks.

-- Opens the role rows of every open term of a person record that now has an account: fills
-- office_terms.user_id from person_records.claimed_user_id and projects. Each term changed writes one system
-- office.recorded entry (metadata cause "claimed"), the office_terms guard's key being the term's change_id.
-- M2d's migrations and internal.person_claim_apply are not edited.
create function internal.office_project_roles(p_person uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  p public.person_records%rowtype;
  t public.office_terms%rowtype;
  v_n int := 0;
begin
  select * into p from public.person_records x where x.id = p_person;
  if not found or p.claimed_user_id is null
     or not exists (select 1 from public.members m where m.user_id = p.claimed_user_id) then
    return 0;
  end if;
  for t in
    select * from public.office_terms x
     where x.person_id = p_person and x.closed_on is null and x.user_id is null
     order by x.starts_on, x.id
     for update
  loop
    begin
      update public.office_terms set user_id = p.claimed_user_id, change_id = id where id = t.id returning * into t;
    exception when unique_violation then
      -- the account already holds an open MC term elsewhere (317.2(b)); the record keeps the term unprojected
      continue;
    end;
    perform internal.audit_append('office.recorded', 'office_term', t.id::text, t.chapter_id, t.user_id,
      'governanceDb.audit.officeClaimed', '{}'::jsonb,
      pg_catalog.jsonb_build_object('termId', t.id, 'officeCode', t.office_code, 'chapterId', t.chapter_id,
                                    'personId', t.person_id, 'cause', 'claimed'),
      null, true);
    perform internal.office_project(t, null, true);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

create function internal.office_claim_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.claimed_user_id is null and new.claimed_user_id is not null then
    perform internal.office_project_roles(new.id);
  end if;
  return null;
end $$;

create trigger person_records_office_claim
  after update of claimed_user_id on public.person_records
  for each row execute function internal.office_claim_trigger();

-- The sweep. Closes open terms that are past ends_on (holding over) whose holder no longer fits the office:
-- a senior on an active-member office (aged_out), or a holder suspended, expelled, gone to another chapter
-- or no longer in the registry (removed). Holding over otherwise continues. Idempotent: a second run on the
-- same day closes nothing. Tells each affected chapter's Chairman once a day. Service role only.
create function public.office_sweep() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  t public.office_terms%rowtype;
  v_today date := internal.office_today();
  v_why text;
  v_reason text;
  v_closed int := 0;
  v_chapters uuid[] := '{}'::uuid[];
  v_chapter uuid;
  v_count int;
begin
  for t in
    select * from public.office_terms x
     where x.closed_on is null and x.ends_on < v_today
     order by x.chapter_id nulls first, x.office_code
     for update
  loop
    v_why := internal.office_person_ok(t.office_code, t.chapter_id, t.person_id, t.user_id);
    v_reason := case
      when v_why in ('not_active_member', 'not_adult_or_advisor', 'not_advisor') then 'aged_out'
      when v_why in ('not_found', 'other_chapter', 'inactive', 'parent') then 'removed'
      else null end;
    continue when v_reason is null;
    update public.office_terms
       set closed_on = greatest(v_today, starts_on - 1), close_reason = v_reason, closed_by = null, change_id = id
     where id = t.id
    returning * into t;
    perform internal.office_unproject(t, null, true);
    perform internal.audit_append('office.ended', 'office_term', t.id::text, t.chapter_id, t.user_id,
      'governanceDb.audit.officeSwept', '{}'::jsonb,
      pg_catalog.jsonb_build_object('termId', t.id, 'officeCode', t.office_code, 'chapterId', t.chapter_id,
                                    'closeReason', v_reason, 'closedOn', t.closed_on, 'cause', 'sweep', 'why', v_why),
      null, true);
    v_closed := v_closed + 1;
    if t.chapter_id is not null and not (t.chapter_id = any (v_chapters)) then
      v_chapters := v_chapters || t.chapter_id;
    end if;
  end loop;
  foreach v_chapter in array v_chapters loop
    select count(*) into v_count from public.office_terms x
     where x.chapter_id = v_chapter and x.closed_on = v_today and x.close_reason in ('aged_out', 'removed');
    perform internal.notify_users(internal.chapter_chairmen(v_chapter), 'chapter',
      'governanceDb.notifications.officesSwept', pg_catalog.jsonb_build_object('count', v_count),
      pg_catalog.jsonb_build_object('to', '/chapter/offices', 'entityType', 'office_term', 'entityId', v_chapter),
      null, 'office_sweep:' || v_chapter::text || ':' || v_today::text);
  end loop;
  return pg_catalog.jsonb_build_object('closed', v_closed, 'chapters', pg_catalog.cardinality(v_chapters));
end $$;

revoke all on function internal.office_project_roles(uuid), internal.office_claim_trigger()
  from public, anon, authenticated;
revoke all on function public.office_sweep() from public, anon, authenticated;
grant execute on function public.office_sweep() to service_role;
