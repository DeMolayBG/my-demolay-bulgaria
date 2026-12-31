-- M5.1: the public submission of an enquiry. public.service_enquiry_submit is executable by the service role only: the
-- enquiry-submit edge function (M5.3) calls it after its robot checks, with a salted hash of the client address (the
-- address itself is never stored). Every rule of the contract (supabase/contracts/functions.ts, enquiryInputSchema) is
-- checked again here. Whether a boy of 12 or 13 may write himself is the function's setting, not SQL's.
--
-- Input (camelCase JSON): enquirer, ageBand?, parentEmail?, parentPhone?, chapterId?, firstName, lastName?, email?,
--   phone?, message?, locale ('bg'|'en'), privacyAccepted (true). Unknown keys are refused.
-- Output: {received: true}, identical for a repeat (same chapter, within 24 hours, at least one contact and nothing
--   new), which writes nothing. A changed message, such as a request to delete, is always stored. Refusals: PT422 with enquiriesDb.errors.* keys per field; PT409 hint rate_limited for the limits (5 an hour
--   and 20 a day per client hash, 500 new enquiries in total).

-- The permission target of an enquiry. Without a chapter it is a national object, which no chapter role covers.
create function internal.enquiry_target(p_chapter uuid) returns jsonb
language sql immutable set search_path = '' as $$
  select case when p_chapter is null then '{"chapterId":null,"level":"national"}'::jsonb
              else pg_catalog.jsonb_build_object('chapterId', p_chapter) end
$$;

-- Trimmed text of a string key, null when absent or empty.
create function internal.enquiry_text(p_input jsonb, p_key text) returns text
language sql immutable set search_path = '' as $$
  select nullif(pg_catalog.regexp_replace(coalesce(p_input ->> p_key, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), '')
$$;

-- A phone number compared by its digits and leading plus, so that spacing does not make a repeat look new.
create function internal.enquiry_phone_key(p_phone text) returns text
language sql immutable set search_path = '' as $$
  select pg_catalog.regexp_replace(p_phone, '[^0-9+]', '', 'g')
$$;

-- Who is told about an enquiry: the holders of enquiry.manage for its chapter (the Chairman, the Executive Officer and
-- the National Secretary). Someone who holds it only as a system administrator is told only when nobody else can be, so
-- that no enquiry goes unseen.
create function internal.enquiry_recipients(p_chapter uuid) returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
declare
  v_all uuid[] := internal.audience_with_permission('enquiry.manage', p_chapter);
  v_target jsonb := internal.enquiry_target(p_chapter);
  v_others uuid[];
begin
  select coalesce(array_agg(u.uid order by u.uid), '{}'::uuid[]) into v_others
    from unnest(v_all) as u (uid)
   where exists (
     select 1 from internal.effective_grants_for(u.uid, internal.now()) g
       left join public.role_assignments ra on g.source = 'role' and ra.id = g.source_id
      where g.permission = 'enquiry.manage'
        and ra.role is distinct from 'sysadmin'
        and internal.scope_covers(g.scope_level, g.chapter_ids, u.uid, v_target));
  return case when cardinality(v_others) > 0 then v_others else v_all end;
end $$;

-- The new-enquiry and reminder notifications. They say that there is an enquiry and for which chapter, never a name,
-- a contact or the message. p_kind: 'received' or 'reminder'.
create function internal.enquiry_notify(p_id uuid, p_chapter uuid, p_kind text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_key text;
  v_params jsonb := '{}'::jsonb;
begin
  if p_chapter is null then
    v_key := case p_kind when 'reminder' then 'enquiriesDb.notifications.reminderNoChapter'
                         else 'enquiriesDb.notifications.receivedNoChapter' end;
  else
    v_key := case p_kind when 'reminder' then 'enquiriesDb.notifications.reminder'
                         else 'enquiriesDb.notifications.received' end;
    select pg_catalog.jsonb_build_object('chapter', internal.loc(c.name_en, c.name_bg)) into v_params
      from public.chapters c where c.id = p_chapter;
  end if;
  perform internal.notify_users(internal.enquiry_recipients(p_chapter), 'approvals', v_key, v_params,
    pg_catalog.jsonb_build_object('to', '/enquiries/' || p_id, 'entityType', 'enquiry', 'entityId', p_id),
    null, 'enquiry:' || p_id || ':' || p_kind);
end $$;

create function public.service_enquiry_submit(p_input jsonb, p_client_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c_keys constant text[] := array['enquirer', 'ageBand', 'parentEmail', 'parentPhone', 'chapterId', 'firstName',
                                  'lastName', 'email', 'phone', 'message', 'locale', 'privacyAccepted'];
  c_email constant text := '^[^@\s]+@[^@\s]+\.[^@\s]+$';
  c_phone constant text := '^\+?[0-9 ()-]{6,40}$';
  v_errors jsonb := '{}'::jsonb;
  v_enquirer text;
  v_age_band text;
  v_parent_email text;
  v_parent_phone text;
  v_chapter_text text;
  v_chapter uuid;
  v_first text;
  v_last text;
  v_email text;
  v_phone text;
  v_message text;
  v_locale text;
  v_key text;
  v_day_hits int;
  v_id uuid;
begin
  if p_input is null or pg_catalog.jsonb_typeof(p_input) <> 'object' or coalesce(p_client_hash, '') !~ '^[0-9a-f]{64}$' then
    perform internal.raise_validation('enquiriesDb.errors.invalidInput', '{}'::jsonb);
  end if;
  -- only the contract's keys, and only strings (privacyAccepted: a boolean)
  if exists (select 1 from pg_catalog.jsonb_each(p_input) e
              where not (e.key = any (c_keys))
                 or pg_catalog.jsonb_typeof(e.value) <> case e.key when 'privacyAccepted' then 'boolean' else 'string' end) then
    perform internal.raise_validation('enquiriesDb.errors.invalidInput', '{}'::jsonb);
  end if;

  -- the limits first: 5 an hour and 20 a day from one client
  v_key := pg_catalog.encode(sha256(pg_catalog.convert_to('enquiry_submit:' || p_client_hash, 'utf8')), 'hex');
  select coalesce(sum(r.hits), 0) into v_day_hits from public.rate_limits r
   where r.key = v_key and r.window_start > internal.now() - interval '1 day';
  if v_day_hits >= 20 then
    raise exception using errcode = 'PT409', message = 'enquiriesDb.errors.rateLimited', hint = 'rate_limited';
  end if;
  begin
    perform internal.rate_limit_hit('enquiry_submit', p_client_hash, 5);
  exception when sqlstate 'PT409' then
    raise exception using errcode = 'PT409', message = 'enquiriesDb.errors.rateLimited', hint = 'rate_limited';
  end;

  v_enquirer := internal.enquiry_text(p_input, 'enquirer');
  v_age_band := internal.enquiry_text(p_input, 'ageBand');
  v_parent_email := pg_catalog.lower(internal.enquiry_text(p_input, 'parentEmail'));
  v_parent_phone := internal.enquiry_text(p_input, 'parentPhone');
  v_chapter_text := internal.enquiry_text(p_input, 'chapterId');
  v_first := internal.enquiry_text(p_input, 'firstName');
  v_last := internal.enquiry_text(p_input, 'lastName');
  v_email := pg_catalog.lower(internal.enquiry_text(p_input, 'email'));
  v_phone := internal.enquiry_text(p_input, 'phone');
  v_message := internal.enquiry_text(p_input, 'message');
  v_locale := internal.enquiry_text(p_input, 'locale');

  if v_enquirer is null or v_enquirer not in ('young_man', 'parent', 'organisation', 'other') then
    v_errors := v_errors || '{"enquirer":"enquiriesDb.errors.invalidInput"}';
  elsif v_enquirer = 'young_man' then
    if v_age_band is null or v_age_band not in ('12_13', '14_17', '18_21') then
      v_errors := v_errors || '{"ageBand":"enquiriesDb.errors.ageBandRequired"}';
    end if;
  elsif v_age_band is not null then
    v_errors := v_errors || '{"ageBand":"enquiriesDb.errors.ageBandRefused"}';
  end if;

  -- a parent's contact: required for 12 or 13, refused otherwise
  if v_enquirer = 'young_man' and v_age_band = '12_13' then
    if v_parent_email is null and v_parent_phone is null then
      v_errors := v_errors || '{"parentEmail":"enquiriesDb.errors.parentRequired"}';
    end if;
    if v_parent_email is not null and (char_length(v_parent_email) > 254 or v_parent_email !~ c_email) then
      v_errors := v_errors || '{"parentEmail":"enquiriesDb.errors.emailInvalid"}';
    end if;
    if v_parent_phone is not null and v_parent_phone !~ c_phone then
      v_errors := v_errors || '{"parentPhone":"enquiriesDb.errors.phoneInvalid"}';
    end if;
  else
    if v_parent_email is not null then
      v_errors := v_errors || '{"parentEmail":"enquiriesDb.errors.parentRefused"}';
    end if;
    if v_parent_phone is not null then
      v_errors := v_errors || '{"parentPhone":"enquiriesDb.errors.parentRefused"}';
    end if;
  end if;

  -- an active chapter (never a national placeholder); empty is "I'm not sure"
  if v_chapter_text is not null then
    v_chapter := internal.try_uuid(v_chapter_text);
    if v_chapter is null or not exists (select 1 from public.chapters c
                                         where c.id = v_chapter and c.status = 'active' and c.kind = 'chapter') then
      v_errors := v_errors || '{"chapterId":"enquiriesDb.errors.chapterInvalid"}';
    end if;
  end if;

  if v_first is null then
    v_errors := v_errors || '{"firstName":"enquiriesDb.errors.nameRequired"}';
  elsif char_length(v_first) > 80 then
    v_errors := v_errors || '{"firstName":"enquiriesDb.errors.tooLong"}';
  end if;
  if char_length(v_last) > 80 then v_errors := v_errors || '{"lastName":"enquiriesDb.errors.tooLong"}'; end if;
  if v_email is null and v_phone is null then
    v_errors := v_errors || '{"email":"enquiriesDb.errors.contactRequired"}';
  end if;
  if v_email is not null and (char_length(v_email) > 254 or v_email !~ c_email) then
    v_errors := v_errors || '{"email":"enquiriesDb.errors.emailInvalid"}';
  end if;
  if v_phone is not null and v_phone !~ c_phone then
    v_errors := v_errors || '{"phone":"enquiriesDb.errors.phoneInvalid"}';
  end if;
  if char_length(v_message) > 1000 then v_errors := v_errors || '{"message":"enquiriesDb.errors.tooLong"}'; end if;
  if v_locale is null or v_locale not in ('bg', 'en') then
    v_errors := v_errors || '{"locale":"enquiriesDb.errors.invalidInput"}';
  end if;
  if (p_input -> 'privacyAccepted') is distinct from 'true'::jsonb then
    v_errors := v_errors || '{"privacyAccepted":"enquiriesDb.errors.privacyRequired"}';
  end if;

  if v_errors <> '{}'::jsonb then
    perform internal.raise_validation('enquiriesDb.errors.invalidInput', v_errors);
  end if;

  -- one submission at a time, so the repeat rule and the total limit hold under concurrency
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('enquiry_submit'));

  -- a repeat: the same answer, no second row and no second notification. It must bring nothing new, because /privacy
  -- tells people to ask for deletion through this form with the same contact, and that must never be swallowed.
  if exists (select 1 from public.enquiries e
              where e.chapter_id is not distinct from v_chapter
                and e.created_at > internal.now() - interval '24 hours'
                and e.enquirer = v_enquirer
                and e.age_band is not distinct from v_age_band
                and e.first_name = v_first
                and (v_last is null or e.last_name is not distinct from v_last)
                and e.message is not distinct from v_message
                -- every contact given now is the one already stored (at least one is given)
                and (v_email is null or e.email is not distinct from v_email::extensions.citext)
                and (v_phone is null
                     or internal.enquiry_phone_key(e.phone) is not distinct from internal.enquiry_phone_key(v_phone))
                and (v_parent_email is null or e.parent_email is not distinct from v_parent_email::extensions.citext)
                and (v_parent_phone is null
                     or internal.enquiry_phone_key(e.parent_phone)
                        is not distinct from internal.enquiry_phone_key(v_parent_phone))) then
    return '{"received": true}'::jsonb;
  end if;

  if (select count(*) from public.enquiries e where e.status = 'new') >= 500 then
    raise exception using errcode = 'PT409', message = 'enquiriesDb.errors.tooManyOpen', hint = 'rate_limited';
  end if;

  insert into public.enquiries (enquirer, age_band, parent_email, parent_phone, chapter_id, first_name, last_name,
                                email, phone, message, locale, privacy_accepted_at)
  values (v_enquirer, v_age_band, v_parent_email::extensions.citext, v_parent_phone, v_chapter, v_first, v_last,
          v_email::extensions.citext, v_phone, v_message, v_locale, internal.now())
  returning id into v_id;

  perform internal.enquiry_notify(v_id, v_chapter, 'received');
  return '{"received": true}'::jsonb;
end $$;

comment on function public.service_enquiry_submit(jsonb, text) is
  'M5.1: an enquiry from the public website, called by the enquiry-submit edge function only (service role). Returns {received} only.';

revoke all on function internal.enquiry_target(uuid), internal.enquiry_text(jsonb, text), internal.enquiry_phone_key(text),
  internal.enquiry_recipients(uuid), internal.enquiry_notify(uuid, uuid, text)
  from public, anon, authenticated;
revoke all on function public.service_enquiry_submit(jsonb, text) from public, anon, authenticated;
grant execute on function public.service_enquiry_submit(jsonb, text) to service_role;
