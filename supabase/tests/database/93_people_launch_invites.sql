-- Launch invitations (2027-01-02): service_launch_preview (counts, DeM IDs and record ids only), service_launch_claim_batch
-- (wave-independent chunks, one audit row per link, replay by request id) and service_claim_delivery (a failed or unsent
-- link is re-sent by a later run, an unknown one only when forced, never twice within the days given). Fictional people
-- in two fixture chapters that hold no other record.
begin;
select plan(60);
select tests.set_now('2027-01-10 09:00:00+00');

create function pg_temp.err_as(p text, q text) returns text language plpgsql as $$
declare v_state text; v_msg text;
begin
  perform tests.as_persona(p);
  begin
    execute q;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    perform tests.reset();
    return v_state || '|' || v_msg;
  end;
  perform tests.reset();
  return 'no error';
end $$;
create function pg_temp.err(q text) returns text language plpgsql as $$
declare v_state text; v_msg text;
begin
  perform tests.as_persona('service');
  begin
    execute q;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    perform tests.reset();
    return v_state || '|' || v_msg;
  end;
  perform tests.reset();
  return 'no error';
end $$;
-- chapter 4 holds the launch subjects, chapter 5 one more person
create function pg_temp.person(k text, over jsonb default '{}') returns uuid language plpgsql as $$
begin
  insert into public.person_records (id, import_key, first_name_en, last_name_en, member_type, chapter_id, source, dem_id, email, birth_date, is_fictional)
  values (tests.uid(k), k, 'Launchfirst', 'Launchlast-' || k, 'active',
          coalesce((over ->> 'chapter')::uuid, 'c0a00000-0000-4000-8000-000000000004'), 'manual',
          case when over ? 'noDem' then null else 'LX' || upper(left(md5(k), 6)) end,
          case when over ? 'noEmail' then null when over ? 'email' then over ->> 'email' else k || '@launch.example.org' end,
          coalesce((over ->> 'birth')::date, '2001-03-03'), true);
  return tests.uid(k);
end $$;
create function pg_temp.dem(k text) returns text language sql as $$ select 'LX' || upper(left(md5(k), 6)) $$;
create function pg_temp.preview(p_options jsonb default '{"chapterId":"c0a00000-0000-4000-8000-000000000004"}', p_actor text default 'u-admin') returns jsonb language sql as $$
  select tests.rows_as('service', format('select public.service_launch_preview(%L::uuid, %L::jsonb) as r', tests.uid(p_actor), p_options)) -> 0 -> 'r'
$$;
create function pg_temp.batch(p_options jsonb, p_request uuid default gen_random_uuid()) returns jsonb language sql as $$
  select tests.rows_as('service', format('select public.service_launch_claim_batch(%L::uuid, %L::jsonb, %L::uuid) as r',
    tests.uid('u-admin'), jsonb_build_object('chapterId', 'c0a00000-0000-4000-8000-000000000004') || p_options, p_request)) -> 0 -> 'r'
$$;
create function pg_temp.deliver(p_items jsonb, p_outcomes text[]) returns int language sql as $$
  select (tests.rows_as('service', format('select public.service_claim_delivery(%L::jsonb) as r',
    (select jsonb_agg(jsonb_build_object('personId', e ->> 'personId', 'invitationId', e ->> 'invitationId', 'outcome', p_outcomes[i]))
       from jsonb_array_elements(p_items) with ordinality as t(e, i)))) -> 0 ->> 'r')::int
$$;
create function pg_temp.person_of(p_items jsonb, i int) returns uuid language sql as $$ select (p_items -> i ->> 'personId')::uuid $$;

alter table public.members disable trigger require_audit;
alter table public.member_private disable trigger require_audit;

select pg_temp.person('l-a');
select pg_temp.person('l-b');
select pg_temp.person('l-c');
select pg_temp.person('l-minor', '{"birth":"2011-06-06"}');
select pg_temp.person('l-no-email', '{"noEmail":true}');
select pg_temp.person('l-no-dem', '{"noDem":true}');
select pg_temp.person('l-shared-1', '{"email":"shared-home@launch.example.org"}');
select pg_temp.person('l-shared-2', '{"email":"shared-home@launch.example.org"}');
select pg_temp.person('l-revoked');
select pg_temp.person('l-waved');
select pg_temp.person('l-claimed');
select pg_temp.person('l-other-chapter', '{"chapter":"c0a00000-0000-4000-8000-000000000005"}');
-- claimed
insert into auth.users (id, email) values (tests.uid('l-claimed'), 'l-claimed@launch.example.org');
insert into public.members (user_id, username, first_name_en, first_name_bg, last_name_en, last_name_bg, display_name_en, display_name_bg, member_type, status, chapter_id, is_fictional)
values (tests.uid('l-claimed'), 'l-claimed', 'Launchfirst', 'Лаунч', 'Claimed', 'Claimed', 'Launch Claimed', 'Лаунч Claimed', 'active', 'active', 'c0a00000-0000-4000-8000-000000000004', true);
update public.person_records set claimed_user_id = tests.uid('l-claimed'), claimed_at = now() where id = tests.uid('l-claimed');
-- a link of the wave path, revoked yesterday: not mailed again within the days given
update public.person_records set claim_sent_at = '2027-01-09 09:00:00+00', claim_send_count = 1 where id = tests.uid('l-revoked');
-- a valid link of the wave path, mailed 20 days ago: kept, unless a reminder is asked for
update public.person_records set claim_sent_at = '2026-12-21 09:00:00+00', claim_send_count = 1 where id = tests.uid('l-waved');
insert into public.invitations (token_hash, email, first_name, last_name, member_type, chapter_id, invited_by, inviter_name, expires_at, kind, person_id, dem_id, pre_approved)
values (sha256('waved'::bytea), 'l-waved@launch.example.org', 'Launchfirst', 'Waved', 'active', 'c0a00000-0000-4000-8000-000000000004', tests.uid('u-admin'),
        '{"en":"Admin","bg":"Админ"}'::jsonb, '2027-01-20 09:00:00+00', 'claim', tests.uid('l-waved'), pg_temp.dem('l-waved'), true);

create temp table audit_mark as select coalesce(max(seq), 0) as seq from public.audit_log;
create function pg_temp.audit_since(a text) returns int language sql as $$
  select count(*)::int from public.audit_log l where l.seq > (select seq from audit_mark) and l.action = a
$$;

-- ---- who may ----------------------------------------------------------------------------------------
select is(pg_temp.err(format('select public.service_launch_preview(%L::uuid)', tests.uid('u-officer'))), 'PT403|dbCore.errors.forbidden', 'a non-sysadmin actor may not preview');
select is(pg_temp.err(format('select public.service_launch_claim_batch(%L::uuid, %L::jsonb)', tests.uid('u-officer'), '{"limit":5}')), 'PT403|dbCore.errors.forbidden', 'nor send');
select is(pg_temp.err_as('u-admin', format('select public.service_launch_preview(%L::uuid)', tests.uid('u-admin'))), '42501|permission denied for function service_launch_preview', 'the service role only: a signed-in sysadmin has no grant');
select is(pg_temp.err(format('select public.service_launch_claim_batch(%L::uuid, %L::jsonb)', tests.uid('u-admin'), '{"limit":26}')), 'PT422|dbCore.errors.invalidInput', 'at most 25 links a call');
select is(pg_temp.err(format('select public.service_launch_preview(%L::uuid, %L::jsonb)', tests.uid('u-admin'), '{"days":0}')), 'PT422|dbCore.errors.invalidInput', 'days from 1');
select is(pg_temp.err(format('select public.service_launch_preview(%L::uuid, %L::jsonb)', tests.uid('u-admin'), '{"email":"x@launch.example.org"}')), 'PT422|dbCore.errors.invalidInput', 'an unknown option is refused');

-- ---- the dry run ------------------------------------------------------------------------------------
create temp table p0 as select pg_temp.preview() as r;
select is((select r -> 'totals' from p0),
  '{"eligible":6,"no_email":1,"no_dem_id":1,"claimed":1,"recent":1,"invited":1,"minorsAmongEligible":1,"inactiveAmongEligible":0}'::jsonb,
  'the buckets: six to send (both of a shared address, until one of them holds it), the rest skipped with a reason');
select is((select jsonb_array_length(r -> 'eligibleDemIds') from p0), 6, 'six DeM IDs to send');
select ok((select r -> 'eligibleDemIds' ? pg_temp.dem('l-a') from p0), 'listed by DeM ID');
select is((select r -> 'withoutEmail' from p0), jsonb_build_array(jsonb_build_object('recordId', tests.uid('l-no-email'), 'demId', pg_temp.dem('l-no-email'))), 'no email: record id and DeM ID');
select is((select r -> 'withoutDemId' from p0), jsonb_build_array(jsonb_build_object('recordId', tests.uid('l-no-dem'))), 'no DeM ID: record id only');
select is((select jsonb_array_length(r -> 'perChapter') from p0), 1, 'one chapter with the filter');
select is((select r -> 'perChapter' -> 0 ->> 'records' from p0), '11', 'eleven records in it');
select ok((select r::text !~* 'launchfirst|launchlast|launch\.example\.org|@' from p0), 'no name and no address anywhere in the preview');
select ok((select pg_temp.preview('{}') -> 'perChapter' @> jsonb_build_array(jsonb_build_object('chapterId', 'c0a00000-0000-4000-8000-000000000005', 'eligible', 1))),
  'without the filter every chapter is counted');
select is((select count(*)::int from public.invitations where email like '%@launch.example.org' and status = 'pending'), 1, 'the dry run created no invitation');
select is(pg_temp.audit_since('person.claim_sent'), 0, 'and wrote no audit row');

-- ---- the first chunk: two links, then a capped mail ---------------------------------------------------
create temp table b1 as select pg_temp.batch('{"limit":2}', '11111111-1111-4111-8111-000000000001') as r;
select is((select jsonb_array_length(r -> 'items') from b1), 2, 'two links');
select is((select (r ->> 'remaining')::int from b1), 4, 'four more remain (both of the shared address, as neither holds it yet)');
select ok((select bool_and(length(e ->> 'token') > 20) from b1, jsonb_array_elements(r -> 'items') e), 'a raw token per link, once');
select is(pg_temp.audit_since('person.claim_sent'), 2, 'one audit row per link');
select is((select count(*)::int from public.audit_log l where l.seq > (select seq from audit_mark) and l.request_id = '11111111-1111-4111-8111-000000000001'), 1,
  'the request id sits on one row');
select ok((select bool_and(l.entity_type = 'person' and l.metadata = '{"launch":true,"renewed":false}'::jsonb and l.actor_id = tests.uid('u-admin'))
             from public.audit_log l where l.seq > (select seq from audit_mark) and l.action = 'person.claim_sent'), 'ids and flags only, by the actor');
select is((select array_agg(claim_delivery) from public.person_records where id in (select (e ->> 'personId')::uuid from b1, jsonb_array_elements(r -> 'items') e)),
  array['pending', 'pending'], 'both marked pending');
select is((pg_temp.batch('{"limit":2}', '11111111-1111-4111-8111-000000000001') ->> 'replay'), 'true', 'the same request id is a replay');
select is(pg_temp.audit_since('person.claim_sent'), 2, 'and created nothing');
select is((select (pg_temp.preview() -> 'totals' ->> 'in_flight')::int), 2, 'the two are being sent: no other run takes them');
-- the first mail went out, the second hit the daily budget
select is((select pg_temp.deliver(r -> 'items', array['sent', 'failed']) from b1), 2, 'both outcomes are recorded');
select is((select claim_delivery from public.person_records where id = (select pg_temp.person_of(r -> 'items', 0) from b1)), 'sent', 'sent');
select isnt((select claim_delivered_at from public.person_records where id = (select pg_temp.person_of(r -> 'items', 0) from b1)), null, 'with its time');
select is((select (pg_temp.preview() -> 'totals' ->> 'retry_later')::int), 1, 'the failed one waits for the next run');

-- ---- the rest of the run ----------------------------------------------------------------------------
create temp table b2 as select pg_temp.batch('{"limit":25}') as r;
select is((select jsonb_array_length(r -> 'items') from b2), 3, 'the rest: three links (the shared address goes to the first of the two)');
select is((select (r ->> 'remaining')::int from b2), 0, 'nothing remains');
select is((select pg_temp.deliver(r -> 'items', array['sent', 'sent', 'sent']) from b2), 3, 'all three sent');
select is((select (pg_temp.preview() -> 'totals' ->> 'address_in_use')::int), 1, 'the second person of the shared address is counted, not mailed');
select is((select jsonb_array_length(pg_temp.preview() -> 'addressInUse')), 1, 'and listed by record id');
select is((select jsonb_array_length(pg_temp.batch('{"limit":25}') -> 'items')), 0, 'a run right after sends nothing');

-- ---- a later run retries the failed link and never re-mails a delivered one -----------------------
select tests.set_now('2027-01-10 09:30:00+00');
create temp table b3 as select pg_temp.batch('{"limit":25}') as r;
select is((select jsonb_array_length(r -> 'items') from b3), 1, 'half an hour later the failed link is sent again');
select is((select pg_temp.person_of(r -> 'items', 0) from b3), (select pg_temp.person_of(r -> 'items', 1) from b1), 'the same person');
select is((select metadata ->> 'renewed' from public.audit_log where action = 'person.claim_sent' order by seq desc limit 1), 'true', 'with the same invitation renewed');
select is((select count(*)::int from public.invitations where person_id = (select pg_temp.person_of(r -> 'items', 0) from b3) and status = 'pending'), 1, 'one pending invitation per person');
-- the function was lost before it recorded the outcome
select tests.set_now('2027-01-10 10:00:00+00');
select is((select (pg_temp.preview() -> 'totals' ->> 'unknown')::int), 1, 'an outcome never recorded is unknown');
select is((select pg_temp.preview() -> 'unknown' -> 0 ->> 'recordId' from b3), (select r -> 'items' -> 0 ->> 'personId' from b3), 'listed by record id');
select is((select jsonb_array_length(pg_temp.batch('{"limit":25}') -> 'items')), 0, 'and not re-sent without force');
select is((select jsonb_array_length(pg_temp.batch('{"limit":25,"force":true}') -> 'items')), 7,
  'force re-sends the unknown one and every unclaimed person with an address of their own, whatever the days and valid links (seven)');

-- ---- reminders and the days ---------------------------------------------------------------------------
select tests.set_now('2027-01-30 10:00:00+00');
update public.person_records set claim_delivery = 'sent', claim_delivered_at = '2027-01-10 10:00:00+00'
 where chapter_id = 'c0a00000-0000-4000-8000-000000000004' and claim_delivery = 'pending';
select is((select (pg_temp.preview() -> 'totals' ->> 'invited')::int), 7, 'twenty days later the valid links are kept');
select is((select (pg_temp.preview('{"chapterId":"c0a00000-0000-4000-8000-000000000004","resend":true}') -> 'totals' ->> 'eligible')::int), 7,
  'resend includes them');
select is((select (pg_temp.preview('{"chapterId":"c0a00000-0000-4000-8000-000000000004","resend":true,"days":30}') -> 'totals' ->> 'recent')::int), 7,
  'unless delivered within the days given');

-- ---- delivery reports --------------------------------------------------------------------------------
select is(pg_temp.err('select public.service_claim_delivery(''[{"personId":"x","invitationId":"y","outcome":"sent"}]''::jsonb)'), 'PT422|dbCore.errors.invalidInput', 'a malformed report is refused');
select is((tests.rows_as('service', format('select public.service_claim_delivery(%L::jsonb) as r',
  jsonb_build_array(jsonb_build_object('personId', tests.uid('l-a'), 'invitationId', gen_random_uuid(), 'outcome', 'failed')))) -> 0 ->> 'r')::int, 0,
  'a report about another invitation changes nothing');
select is((select claim_delivery from public.person_records where id = tests.uid('l-claimed')), null, 'a claimed record was never touched');

-- ---- held addresses and DeM IDs, a corrected address, one record (chapter 5) -----------------------
alter table public.invitations disable trigger require_audit;
select pg_temp.person('l-staff-exp', '{"chapter":"c0a00000-0000-4000-8000-000000000005"}');
select pg_temp.person('l-staff-dem', '{"chapter":"c0a00000-0000-4000-8000-000000000005"}');
select pg_temp.person('l-fix', '{"chapter":"c0a00000-0000-4000-8000-000000000005"}');
-- a staff invitation that lapsed but was never revoked still holds its address
insert into public.invitations (token_hash, email, first_name, last_name, member_type, chapter_id, invited_by, inviter_name, expires_at, kind, pre_approved)
values (sha256('staff-exp'::bytea), 'l-staff-exp@launch.example.org', 'Launchfirst', 'Staff', 'active', 'c0a00000-0000-4000-8000-000000000005', tests.uid('u-admin'),
        '{"en":"Admin","bg":"Админ"}'::jsonb, '2027-01-01 09:00:00+00', 'staff', false);
-- a live staff invitation to another address holds the DeM ID
insert into public.invitations (token_hash, email, first_name, last_name, member_type, chapter_id, invited_by, inviter_name, expires_at, kind, dem_id, pre_approved)
values (sha256('staff-dem'::bytea), 'other-address@launch.example.org', 'Launchfirst', 'Staff', 'active', 'c0a00000-0000-4000-8000-000000000005', tests.uid('u-admin'),
        '{"en":"Admin","bg":"Админ"}'::jsonb, '2027-02-20 09:00:00+00', 'staff', pg_temp.dem('l-staff-dem'), true);
create temp table c5 as select pg_temp.preview('{"chapterId":"c0a00000-0000-4000-8000-000000000005"}') as r;
select is((select r -> 'totals' ->> 'address_in_use' from c5), '2', 'a lapsed staff invitation on the address and a live one on the DeM ID hold their records');
select is((select r -> 'totals' ->> 'eligible' from c5), '2', 'the other two are to send');
create temp table b5 as select pg_temp.batch('{"chapterId":"c0a00000-0000-4000-8000-000000000005","limit":25}') as r;
select is((select jsonb_array_length(r -> 'items') from b5), 2, 'the held records do not stop the chunk: two links');
select is((select status from public.invitations where email = 'l-staff-exp@launch.example.org'), 'pending', 'the staff invitation keeps its row');
select pg_temp.deliver(r -> 'items', array['sent', 'sent']) from b5;
-- the address bounced and was corrected in the registry
update public.person_records set email = 'l-fix-new@launch.example.org' where id = tests.uid('l-fix');
select is(pg_temp.err(format('select public.service_launch_preview(%L::uuid, %L::jsonb)', tests.uid('u-admin'), '{"personId":"x"}')), 'PT422|dbCore.errors.invalidInput', 'a malformed record id is refused');
create temp table b6 as select pg_temp.batch(jsonb_build_object('chapterId', 'c0a00000-0000-4000-8000-000000000005', 'personId', tests.uid('l-fix'), 'force', true, 'limit', 25)) as r;
select is((select jsonb_array_length(r -> 'items') from b6), 1, 'force with one record id sends one link');
select is((select pg_temp.person_of(r -> 'items', 0) from b6), tests.uid('l-fix'), 'to that record');
select is((select email::text from public.invitations where person_id = tests.uid('l-fix') and status = 'pending'), 'l-fix-new@launch.example.org', 'at the corrected address');
select is((select count(*)::int from public.invitations where person_id = tests.uid('l-fix') and status = 'revoked' and email = 'l-fix@launch.example.org'), 1,
  'and the link to the old address is revoked');

select * from finish();
rollback;
