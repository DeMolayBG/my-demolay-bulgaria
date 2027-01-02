-- The system administrators' read-only data screen (owner, 2027-01-02; band 98, sub-range 9864). The owner chose a
-- screen in the app instead of giving the system administrators the Supabase dashboard.
--
-- * Two client functions: public.data_browse (one page of 25 rows) and public.data_browse_export (up to 5000 rows for
--   the CSV the app builds). Both need data.browse (system scope, the sysadmin only; not special-assignable) and an
--   active account; the two-step rule applies through internal.effective_grants_for like every other gate.
-- * Both read through internal.data_browse_rows, one static query per table key with an explicit column list, so the
--   page and the export cannot drift and no column outside the list can leave. Never returned: passwords, token and
--   code hashes, link tokens, MFA factors, push endpoints and keys, provider (Stripe) ids, session ids, request ids,
--   import keys and source hashes. person_restricted (belief, Masonic and family data) and signup_drafts are not
--   browsable at all. A donor who did not choose to be named stays unnamed (donation_preferences.show_name).
-- * Nothing here writes data: the only write is the audit row. Every call writes exactly one: data.browsed or
--   data.exported, entity type data_table, the table key, the filter KEYS used (never the values or the search text),
--   the row count and, for an export, whether it holds minors' rows.
-- * An export that holds a row about a minor (an active member under 18, or of unknown age) is refused unless the
--   caller confirms (p_confirm_minors); its audit row carries minors = true.

insert into app.audit_actions (code) values ('data.browsed'), ('data.exported') on conflict do nothing;

-- A person counts as a minor for this screen when they are an active member (or of unknown type) under 18 or
-- without a known date of birth. Seniors, advisors and parents are adults by their type.
create function internal.data_browse_minor(p_member_type text, p_birth date) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_member_type, 'active') = 'active'
     and (p_birth is null or internal.age_on(p_birth, internal.sofia_date()) < app.limit('ADULT_AGE'))
$$;

-- Display name of an account for the rows (Bulgarian first).
create function internal.data_browse_name(p_uid uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(m.display_name_bg, ''), m.display_name_en) from public.members m where m.user_id = p_uid
$$;

-- Display name of a registry person.
create function internal.data_browse_person_name(p public.person_records) returns text
language sql stable set search_path = '' as $$
  select nullif(pg_catalog.concat_ws(' ', coalesce(p.first_name_bg, p.first_name_en), coalesce(p.last_name_bg, p.last_name_en)), '')
$$;

-- The rows of one table key, filtered, numbered in display order. p_like is an ILIKE pattern (or null), p_chapter and
-- p_status are exact filters (or null). Each branch names its columns; there is no dynamic SQL.
create function internal.data_browse_rows(p_table text, p_like text, p_chapter uuid, p_status text)
returns table (r jsonb, minor boolean, rn bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_table = 'people' then
    return query
      select pg_catalog.jsonb_build_object(
               'id', p.id, 'demId', p.dem_id, 'firstNameBg', p.first_name_bg, 'lastNameBg', p.last_name_bg,
               'firstNameEn', p.first_name_en, 'lastNameEn', p.last_name_en, 'memberType', p.member_type,
               'diStatus', p.di_status, 'chapterId', p.chapter_id, 'birthDate', p.birth_date, 'email', p.email::text,
               'phone', p.phone, 'city', p.city, 'country', p.country, 'rolloutWave', p.rollout_wave,
               'claimedUserId', p.claimed_user_id, 'claimedAt', internal.iso(p.claimed_at), 'source', p.source,
               'createdAt', internal.iso(p.created_at), 'updatedAt', internal.iso(p.updated_at)),
             internal.data_browse_minor(p.member_type, p.birth_date),
             pg_catalog.row_number() over (order by p.last_name_bg nulls last, p.first_name_bg nulls last, p.last_name_en, p.id)
        from public.person_records p
       where (p_chapter is null or p.chapter_id = p_chapter)
         and (p_status is null or p.member_type = p_status)
         and (p_like is null or pg_catalog.concat_ws(' ', p.dem_id, p.first_name_bg, p.last_name_bg, p.first_name_en,
                                                     p.last_name_en, p.email::text, p.phone) ilike p_like);
  elsif p_table = 'members' then
    return query
      select pg_catalog.jsonb_build_object(
               'userId', m.user_id, 'username', m.username::text, 'demId', m.dem_id, 'firstNameBg', m.first_name_bg,
               'lastNameBg', m.last_name_bg, 'firstNameEn', m.first_name_en, 'lastNameEn', m.last_name_en,
               'memberType', m.member_type, 'status', m.status, 'statusReason', m.status_reason,
               'statusChangedAt', internal.iso(m.status_changed_at), 'chapterId', m.chapter_id,
               'email', v.email::text, 'phone', v.phone, 'birthDate', v.birth_date, 'language', m.language,
               'joinedAt', m.joined_at, 'lastLoginAt', internal.iso(m.last_login_at),
               'createdAt', internal.iso(m.created_at)),
             internal.data_browse_minor(m.member_type, v.birth_date),
             pg_catalog.row_number() over (order by m.last_name_bg nulls last, m.first_name_bg nulls last, m.last_name_en, m.user_id)
        from public.members m
        left join public.member_private v on v.user_id = m.user_id
       where (p_chapter is null or m.chapter_id = p_chapter)
         and (p_status is null or m.status = p_status)
         and (p_like is null or pg_catalog.concat_ws(' ', m.username::text, m.dem_id, m.first_name_bg, m.last_name_bg,
                                                     m.first_name_en, m.last_name_en, v.email::text, v.phone) ilike p_like);
  elsif p_table = 'chapters' then
    return query
      select pg_catalog.jsonb_build_object(
               'id', c.id, 'slug', c.slug, 'nameBg', c.name_bg, 'nameEn', c.name_en, 'cityBg', c.city_bg,
               'cityEn', c.city_en, 'kind', c.kind, 'status', c.status, 'foundedAt', c.founded_at,
               'isFictional', c.is_fictional, 'createdAt', internal.iso(c.created_at),
               'updatedAt', internal.iso(c.updated_at)),
             false,
             pg_catalog.row_number() over (order by c.name_bg, c.id)
        from public.chapters c
       where (p_chapter is null or c.id = p_chapter)
         and (p_status is null or c.status = p_status)
         and (p_like is null or pg_catalog.concat_ws(' ', c.slug, c.name_bg, c.name_en, c.city_bg, c.city_en) ilike p_like);
  elsif p_table = 'parentLinks' then
    return query
      select pg_catalog.jsonb_build_object(
               'id', l.id, 'parentId', l.parent_id, 'parentName', internal.data_browse_name(l.parent_id),
               'childId', l.child_id, 'childName', internal.data_browse_name(l.child_id),
               'chapterId', l.child_chapter_id, 'source', l.source, 'createdAt', internal.iso(l.created_at),
               'endedAt', internal.iso(l.ended_at)),
             internal.data_browse_minor(c.member_type, v.birth_date),
             pg_catalog.row_number() over (order by l.created_at desc, l.id)
        from public.parent_child_links l
        left join public.members c on c.user_id = l.child_id
        left join public.member_private v on v.user_id = l.child_id
       where (p_chapter is null or l.child_chapter_id = p_chapter)
         and (p_status is null or (p_status = 'active' and l.ended_at is null) or (p_status = 'ended' and l.ended_at is not null))
         and (p_like is null or pg_catalog.concat_ws(' ', internal.data_browse_name(l.parent_id),
                                                     internal.data_browse_name(l.child_id)) ilike p_like);
  elsif p_table = 'events' then
    return query
      select pg_catalog.jsonb_build_object(
               'id', e.id, 'titleBg', e.title_bg, 'titleEn', e.title_en, 'kind', e.kind, 'category', e.category,
               'scope', e.scope, 'status', e.status, 'chapterId', e.chapter_id, 'startsAt', internal.iso(e.starts_at),
               'endsAt', internal.iso(e.ends_at), 'locationBg', e.location_name_bg, 'capacity', e.capacity,
               'organizerName', internal.data_browse_name(e.organizer_id), 'publishedAt', internal.iso(e.published_at),
               'cancelledAt', internal.iso(e.cancelled_at), 'createdAt', internal.iso(e.created_at)),
             false,
             pg_catalog.row_number() over (order by e.starts_at desc, e.id)
        from public.events e
       where (p_chapter is null or e.chapter_id = p_chapter)
         and (p_status is null or e.status = p_status)
         and (p_like is null or pg_catalog.concat_ws(' ', e.title_bg, e.title_en, e.location_name_bg, e.location_name_en) ilike p_like);
  elsif p_table = 'posts' then
    return query
      select pg_catalog.jsonb_build_object(
               'id', p.id, 'titleBg', tb.title, 'titleEn', te.title, 'status', p.status,
               'audienceScope', p.audience_scope, 'chapterId', p.chapter_id,
               'authorName', internal.data_browse_name(p.author_id), 'important', p.important, 'pinned', p.pinned,
               'publishedAt', internal.iso(p.published_at), 'createdAt', internal.iso(p.created_at)),
             false,
             pg_catalog.row_number() over (order by p.created_at desc, p.id)
        from public.posts p
        left join public.post_translations tb on tb.post_id = p.id and tb.locale = 'bg'
        left join public.post_translations te on te.post_id = p.id and te.locale = 'en'
       where (p_chapter is null or p.chapter_id = p_chapter)
         and (p_status is null or p.status = p_status)
         and (p_like is null or pg_catalog.concat_ws(' ', tb.title, te.title) ilike p_like);
  elsif p_table = 'duesCharges' then
    return query
      select pg_catalog.jsonb_build_object(
               'id', d.id, 'subjectName', coalesce(internal.data_browse_person_name(p), internal.data_browse_name(d.user_id)),
               'demId', coalesce(p.dem_id, m.dem_id), 'chapterId', coalesce(p.chapter_id, m.chapter_id),
               'cadence', d.cadence, 'periodStart', d.period_start, 'periodEnd', d.period_end, 'dueDate', d.due_date,
               'amountCents', d.amount_cents, 'state', d.state, 'voidReason', d.void_reason,
               'createdAt', internal.iso(d.created_at)),
             internal.data_browse_minor(coalesce(p.member_type, m.member_type), coalesce(p.birth_date, v.birth_date)),
             pg_catalog.row_number() over (order by d.due_date desc, d.id)
        from public.dues_charges d
        left join public.person_records p on p.id = d.person_id
        left join public.members m on m.user_id = d.user_id
        left join public.member_private v on v.user_id = d.user_id
       where (p_chapter is null or coalesce(p.chapter_id, m.chapter_id) = p_chapter)
         and (p_status is null or d.state = p_status)
         and (p_like is null or pg_catalog.concat_ws(' ', internal.data_browse_person_name(p), internal.data_browse_name(d.user_id),
                                                     p.dem_id, m.dem_id) ilike p_like);
  elsif p_table = 'duesPayments' then
    return query
      select pg_catalog.jsonb_build_object(
               'id', d.id, 'subjectName', coalesce(internal.data_browse_person_name(p), internal.data_browse_name(d.user_id)),
               'demId', coalesce(p.dem_id, m.dem_id), 'chapterId', coalesce(p.chapter_id, m.chapter_id),
               'ledger', d.ledger, 'method', d.method, 'amountCents', d.amount_cents, 'receivedOn', d.received_on,
               'reference', d.reference, 'state', d.state, 'voidReason', d.void_reason,
               'recordedByName', internal.data_browse_name(d.recorded_by), 'createdAt', internal.iso(d.created_at)),
             internal.data_browse_minor(coalesce(p.member_type, m.member_type), coalesce(p.birth_date, v.birth_date)),
             pg_catalog.row_number() over (order by d.received_on desc, d.created_at desc, d.id)
        from public.dues_payments d
        left join public.person_records p on p.id = d.person_id
        left join public.members m on m.user_id = d.user_id
        left join public.member_private v on v.user_id = d.user_id
       where (p_chapter is null or coalesce(p.chapter_id, m.chapter_id) = p_chapter)
         and (p_status is null or d.state = p_status)
         and (p_like is null or pg_catalog.concat_ws(' ', internal.data_browse_person_name(p), internal.data_browse_name(d.user_id),
                                                     p.dem_id, m.dem_id, d.reference) ilike p_like);
  elsif p_table = 'donations' then
    -- A donor is named only when they chose to be (the treasurer's report does the same); no chapter filter, which
    -- would reveal an unnamed donor's chapter.
    return query
      select pg_catalog.jsonb_build_object(
               'id', d.id, 'donorName', case when coalesce(pr.show_name, false) then internal.data_browse_name(d.user_id) end,
               'named', coalesce(pr.show_name, false), 'kind', d.kind, 'method', d.method,
               'amountCents', d.amount_cents, 'currency', d.currency, 'receivedOn', d.received_on,
               'createdAt', internal.iso(d.created_at)),
             internal.data_browse_minor(m.member_type, v.birth_date),
             pg_catalog.row_number() over (order by d.received_on desc, d.created_at desc, d.id)
        from public.donation_payments d
        left join public.donation_preferences pr on pr.user_id = d.user_id
        left join public.members m on m.user_id = d.user_id
        left join public.member_private v on v.user_id = d.user_id
       where (p_status is null or d.kind = p_status)
         and (p_like is null or (coalesce(pr.show_name, false) and internal.data_browse_name(d.user_id) ilike p_like));
  elsif p_table = 'invitations' then
    return query
      select pg_catalog.jsonb_build_object(
               'id', i.id, 'kind', i.kind, 'email', i.email::text, 'firstName', i.first_name, 'lastName', i.last_name,
               'demId', i.dem_id, 'memberType', i.member_type, 'chapterId', i.chapter_id, 'status', i.status,
               'inviterName', coalesce(i.inviter_name ->> 'bg', i.inviter_name ->> 'en'), 'preApproved', i.pre_approved, 'createdAt', internal.iso(i.created_at),
               'expiresAt', internal.iso(i.expires_at), 'acceptedAt', internal.iso(i.accepted_at),
               'revokedAt', internal.iso(i.revoked_at)),
             i.kind = 'minor_claim' or internal.data_browse_minor(coalesce(p.member_type, i.member_type), p.birth_date),
             pg_catalog.row_number() over (order by i.created_at desc, i.id)
        from public.invitations i
        left join public.person_records p on p.id = i.person_id
       where (p_chapter is null or i.chapter_id = p_chapter)
         and (p_status is null or i.status = p_status)
         and (p_like is null or pg_catalog.concat_ws(' ', i.email::text, i.first_name, i.last_name, i.dem_id) ilike p_like);
  elsif p_table = 'claims' then
    return query
      select pg_catalog.jsonb_build_object(
               'id', p.id, 'demId', p.dem_id, 'name', internal.data_browse_person_name(p), 'chapterId', p.chapter_id,
               'claimStep', p.claim_step, 'claimDelivery', p.claim_delivery, 'claimSendCount', p.claim_send_count,
               'claimSentAt', internal.iso(p.claim_sent_at), 'claimDeliveredAt', internal.iso(p.claim_delivered_at),
               'claimConfirmedAt', internal.iso(p.claim_confirmed_at), 'claimedAt', internal.iso(p.claimed_at),
               'claimedUserId', p.claimed_user_id),
             internal.data_browse_minor(p.member_type, p.birth_date),
             pg_catalog.row_number() over (order by p.claim_sent_at desc nulls last, p.claimed_at desc nulls last, p.id)
        from public.person_records p
       where (p.claim_sent_at is not null or p.claimed_at is not null)
         and (p_chapter is null or p.chapter_id = p_chapter)
         and (p_status is null or p.claim_step = p_status)
         and (p_like is null or pg_catalog.concat_ws(' ', p.dem_id, p.first_name_bg, p.last_name_bg, p.first_name_en,
                                                     p.last_name_en) ilike p_like);
  else
    perform internal.raise_validation('dbCore.errors.invalidInput', '{"table":"validation.invalid"}'::jsonb);
  end if;
end $$;

-- The gate and the parsed query, shared by both client functions. Returns the caller; raises on a bad query.
create function internal.data_browse_gate() returns uuid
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
  if not app.can_anywhere('data.browse') then
    perform internal.raise_forbidden('dataBrowserDb.errors.forbidden', 'permission_denied');
  end if;
  return v_uid;
end $$;

-- {search, chapterId, status} → the ILIKE pattern, the chapter, the status and the sorted filter keys for the audit row.
create function internal.data_browse_query(p_query jsonb, out o_like text, out o_chapter uuid, out o_status text, out o_keys jsonb)
language plpgsql stable set search_path = '' as $$
declare
  v_search text := pg_catalog.btrim(coalesce(p_query ->> 'search', ''));
  v_chapter text := nullif(p_query ->> 'chapterId', '');
  v_status text := nullif(p_query ->> 'status', '');
begin
  if pg_catalog.char_length(v_search) > 100 then
    perform internal.raise_validation('dbCore.errors.invalidInput', '{"search":"validation.invalid"}'::jsonb);
  end if;
  if v_chapter is not null then
    o_chapter := internal.try_uuid(v_chapter);
    if o_chapter is null then
      perform internal.raise_validation('dbCore.errors.invalidInput', '{"chapterId":"validation.invalid"}'::jsonb);
    end if;
  end if;
  if v_status is not null and v_status !~ '^[a-z_]{1,40}$' then
    perform internal.raise_validation('dbCore.errors.invalidInput', '{"status":"validation.invalid"}'::jsonb);
  end if;
  o_status := v_status;
  if v_search <> '' then
    o_like := '%' || pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;
  o_keys := pg_catalog.to_jsonb(pg_catalog.array_remove(array[
    case when o_chapter is not null then 'chapterId' end,
    case when o_like is not null then 'search' end,
    case when o_status is not null then 'status' end], null));
end $$;

-- One page (25 rows) of a table. Audited: data.browsed with the table, filter keys, page and row count.
create function public.data_browse(p_table text, p_query jsonb default '{}', p_page int default 1) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.data_browse_gate();
  q record;
  v_page int := greatest(coalesce(p_page, 1), 1);
  v_rows jsonb;
  v_total int;
  v_minors int;
begin
  select * into q from internal.data_browse_query(coalesce(p_query, '{}'::jsonb));
  select coalesce(pg_catalog.jsonb_agg(x.r order by x.rn) filter (where x.rn > (v_page - 1) * 25 and x.rn <= v_page * 25), '[]'::jsonb),
         pg_catalog.count(*)::int, (pg_catalog.count(*) filter (where x.minor))::int
    into v_rows, v_total, v_minors
    from internal.data_browse_rows(p_table, q.o_like, q.o_chapter, q.o_status) x;
  perform internal.audit_append('data.browsed', 'data_table', p_table, null, null,
    'dataBrowserDb.audit.browsed', pg_catalog.jsonb_build_object('table', p_table),
    pg_catalog.jsonb_build_object('table', p_table, 'filterKeys', q.o_keys, 'page', v_page,
      'rows', pg_catalog.jsonb_array_length(v_rows), 'total', v_total), v_uid);
  return pg_catalog.jsonb_build_object('table', p_table, 'page', v_page, 'pageSize', 25, 'total', v_total,
    'minorRows', v_minors, 'rows', v_rows);
end $$;

-- Up to 5000 rows for the CSV. Refused without p_confirm_minors when a row is about a minor. Audited: data.exported
-- with the table, filter keys, row count and the minors flag.
create function public.data_browse_export(p_table text, p_query jsonb default '{}', p_confirm_minors boolean default false)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := internal.data_browse_gate();
  q record;
  v_rows jsonb;
  v_total int;
  v_minors int;
begin
  select * into q from internal.data_browse_query(coalesce(p_query, '{}'::jsonb));
  select coalesce(pg_catalog.jsonb_agg(x.r order by x.rn) filter (where x.rn <= 5000), '[]'::jsonb),
         pg_catalog.count(*)::int, (pg_catalog.count(*) filter (where x.minor and x.rn <= 5000))::int
    into v_rows, v_total, v_minors
    from internal.data_browse_rows(p_table, q.o_like, q.o_chapter, q.o_status) x;
  if v_minors > 0 and not coalesce(p_confirm_minors, false) then
    perform internal.raise_conflict('dataBrowserDb.errors.minorsConfirm');
  end if;
  perform internal.audit_append('data.exported', 'data_table', p_table, null, null,
    'dataBrowserDb.audit.exported', pg_catalog.jsonb_build_object('table', p_table),
    pg_catalog.jsonb_build_object('table', p_table, 'filterKeys', q.o_keys,
      'rows', pg_catalog.jsonb_array_length(v_rows), 'total', v_total, 'minors', v_minors > 0), v_uid);
  return pg_catalog.jsonb_build_object('table', p_table, 'total', v_total, 'truncated', v_total > 5000,
    'minorRows', v_minors, 'rows', v_rows);
end $$;

revoke all on function internal.data_browse_minor(text, date), internal.data_browse_name(uuid),
  internal.data_browse_person_name(public.person_records), internal.data_browse_rows(text, text, uuid, text),
  internal.data_browse_gate(), internal.data_browse_query(jsonb) from public, anon, authenticated;
revoke all on function public.data_browse(text, jsonb, int), public.data_browse_export(text, jsonb, boolean) from public, anon;
grant execute on function public.data_browse(text, jsonb, int), public.data_browse_export(text, jsonb, boolean) to authenticated;
