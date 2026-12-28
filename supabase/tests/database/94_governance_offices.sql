-- Chapter governance (M2e.1): the recorder rule (rule 1) for the persona matrix, eligibility (rule 2), succession
-- (rule 3), the role projection with holding over and the office closing a manual role (rule 4, owner answer 4),
-- end_role refusing an office role and end_office (rule 5), the claim hook, the reads (rule 10) and the audit and
-- notification shapes (rule 11). Fictional subjects only; everything rolls back.
begin;
select plan(57);

select tests.set_now('2026-12-24 10:00:00+00');

create function pg_temp.mk(k text, p_type text, birth date, p_chapter uuid default 'c0a00000-0000-4000-8000-000000000001') returns uuid
language plpgsql as $$
begin
  insert into auth.users (id, email) values (tests.uid(k), k || '@example.org');
  insert into public.members (user_id, username, first_name_en, first_name_bg, last_name_en, last_name_bg, display_name_en, display_name_bg,
                              member_type, status, chapter_id, is_fictional, language)
  values (tests.uid(k), k, 'Gov', 'Гов', initcap(k), 'Тест', 'Gov ' || k, 'Гов ' || k, p_type, 'active', p_chapter, true, 'en');
  insert into public.member_private (user_id, email, phone, birth_date)
  values (tests.uid(k), k || '@example.org', '+3590000009' || lpad((abs(hashtext(k)) % 100)::text, 2, '0'), birth);
  return tests.uid(k);
end $$;

-- The refusal reason of a call (the PT403 hint), the SQLSTATE of another error, or 'ok'.
create function pg_temp.why(p text, q text) returns text language plpgsql as $$
declare
  v_state text;
  v_hint text;
begin
  perform tests.as_persona(p);
  begin
    execute q;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
    perform tests.reset();
    return case when v_state = 'PT403' then v_hint else v_state end;
  end;
  perform tests.reset();
  return 'ok';
end $$;

-- record_office as text: chapter key ('ch1', 'ch2' or null), office, person, user, basis, minutes, reason.
create function pg_temp.rec(c text, o text, person uuid, usr uuid, basis text, minutes uuid default null, reason text default null,
                            starts date default '2026-12-01') returns text language sql as $$
  select format('select public.record_office(%s, %L, %s, %s, %L, %L, %s, %s)',
    case c when 'ch1' then quote_literal('c0a00000-0000-4000-8000-000000000001') || '::uuid'
           when 'ch2' then quote_literal('c0a00000-0000-4000-8000-000000000002') || '::uuid' else 'null::uuid' end,
    o, coalesce(quote_literal(person) || '::uuid', 'null::uuid'), coalesce(quote_literal(usr) || '::uuid', 'null::uuid'),
    starts, basis, coalesce(quote_literal(minutes) || '::uuid', 'null::uuid'), coalesce(quote_literal(reason), 'null'))
$$;

alter table public.members disable trigger require_audit;
alter table public.member_private disable trigger require_audit;
alter table public.chapter_minutes disable trigger require_audit;
alter table public.minutes_office_decisions disable trigger require_audit;

select pg_temp.mk('g-act1', 'active', '2010-03-03');
select pg_temp.mk('g-act2', 'active', '2009-04-04');
select pg_temp.mk('g-senior', 'senior', '2001-05-05');
select pg_temp.mk('g-adv', 'advisor', '1980-06-06');
select pg_temp.mk('g-ch2', 'active', '2009-07-07', 'c0a00000-0000-4000-8000-000000000002');
select pg_temp.mk('g-claim', 'advisor', '1979-01-01');
insert into public.person_records (id, import_key, first_name_en, last_name_en, member_type, chapter_id, source, birth_date, is_fictional)
values (tests.uid('p-adult'), 'gov-p-adult', 'Rec', 'Adult', 'advisor', 'c0a00000-0000-4000-8000-000000000001', 'manual', '1975-01-01', true);

-- approved minutes of ch-1 with four decisions, a draft of ch-1 and approved minutes of ch-2
insert into public.chapter_minutes (id, chapter_id, number, year, meeting_date, drafted_by, status, approved_by, approved_at) values
  (tests.uid('m-ok'), 'c0a00000-0000-4000-8000-000000000001', 1, 2026, '2026-11-20', tests.uid('u-officer'), 'approved', tests.uid('u-s01'), now()),
  (tests.uid('m-draft'), 'c0a00000-0000-4000-8000-000000000001', 2, 2026, '2026-12-10', tests.uid('u-officer'), 'draft', null, null),
  (tests.uid('m-ch2'), 'c0a00000-0000-4000-8000-000000000002', 1, 2026, '2026-11-20', tests.uid('u-p03'), 'approved', tests.uid('u-p01'), now());
insert into public.minutes_office_decisions (minutes_id, office_code, person_id, user_id, kind) values
  (tests.uid('m-ok'), 'scribe', tests.uid('p-adult'), null, 'appointed'),
  (tests.uid('m-ok'), 'sentinel', null, tests.uid('g-act1'), 'appointed'),
  (tests.uid('m-ok'), 'mc', null, tests.uid('g-act2'), 'elected'),
  (tests.uid('m-ok'), 'treasurer', null, tests.uid('g-act1'), 'appointed'),
  (tests.uid('m-draft'), 'sentinel', null, tests.uid('g-act2'), 'appointed'),
  (tests.uid('m-ch2'), 'sentinel', null, tests.uid('g-act1'), 'appointed');

create temp table audit_mark as select coalesce(max(seq), 0) as seq from public.audit_log;

-- ---------------------------------------------------------------- the recorder rule, in its refusal order
select ok(tests.throws_code('anon', pg_temp.rec('ch1', 'sentinel', null, tests.uid('g-act1'), 'minutes', tests.uid('m-ok')), '42501'),
  'anon cannot call record_office');
select is(pg_temp.why('u-member', pg_temp.rec('ch1', 'sentinel', null, tests.uid('g-act1'), 'minutes', tests.uid('m-ok'))), 'missing_permission', 'a member: missing_permission');
select is(pg_temp.why('u-parent', pg_temp.rec('ch1', 'sentinel', null, tests.uid('g-act1'), 'minutes', tests.uid('m-ok'))), 'missing_permission', 'a parent: missing_permission');
select is(pg_temp.why('u-national-officer', pg_temp.rec('ch1', 'sentinel', null, tests.uid('g-act1'), 'minutes', tests.uid('m-ok'))), 'missing_permission', 'the National Coordinator: missing_permission');
select is(pg_temp.why('u-treasurer', pg_temp.rec('ch1', 'sentinel', null, tests.uid('g-act1'), 'minutes', tests.uid('m-ok'))), 'missing_permission', 'the Treasurer: missing_permission');
select is(pg_temp.why('u-member', pg_temp.rec('ch1', 'sentinel', null, tests.uid('g-act1'), 'minutes', tests.uid('m-ok'))), 'missing_permission', 'a member: missing_permission');
select is(pg_temp.why('x-ch2-chairman', pg_temp.rec('ch1', 'scribe', tests.uid('p-adult'), null, 'minutes', tests.uid('m-ok'))), 'scope_not_covered', 'another chapter''s Chairman: scope_not_covered');
select is(pg_temp.why('u-s01', pg_temp.rec('ch1', 'mc', null, tests.uid('g-act2'), 'minutes', tests.uid('m-draft'))), 'minutes_required', 'the MC records the MC, but only from approved minutes (owner, 2026-12-28)');
select is(pg_temp.why('u-s01', pg_temp.rec('ch1', 'scribe', tests.uid('p-adult'), null, 'minutes', tests.uid('m-draft'))), 'minutes_required', 'the MC records the Scribe, but only from approved minutes (owner, 2026-12-28)');
select is(pg_temp.why('u-advisor', pg_temp.rec('ch1', 'mc', null, tests.uid('g-act1'), 'minutes', tests.uid('m-ok'))), 'minutes_required', 'the Chairman records the MC only from minutes electing that person');
select is(pg_temp.why('u-officer', pg_temp.rec('ch1', 'sentinel', null, tests.uid('g-act1'), 'minutes', tests.uid('m-ok'))), 'ok', 'the Scribe appoints the Sentinel too (owner, 2026-12-28)');
select is(pg_temp.why('u-advisor', pg_temp.rec('ch1', 'chairman', null, tests.uid('g-adv'), 'minutes', tests.uid('m-ok'))), 'office_not_recordable', 'only the sysadmin records the Chairman');
select is(pg_temp.why('u-advisor', pg_temp.rec('ch1', 'treasurer', null, tests.uid('u-advisor'), 'minutes', tests.uid('m-ok'))), 'self_action', 'nobody records himself into an office with a role');
select is(pg_temp.why('u-s01', pg_temp.rec('ch1', 'sentinel', null, tests.uid('g-act2'), 'minutes', tests.uid('m-draft'))), 'minutes_required', 'minutes that are not approved are refused');
select is(pg_temp.why('u-s01', pg_temp.rec('ch1', 'sentinel', null, tests.uid('g-act1'), 'minutes', tests.uid('m-ch2'))), 'minutes_required', 'minutes of another chapter are refused');
select is(pg_temp.why('u-s01', pg_temp.rec('ch1', 'sentinel', null, tests.uid('g-act2'), 'minutes', tests.uid('m-ok'))), 'minutes_required', 'minutes without that decision are refused');
select is(pg_temp.why('u-s01', pg_temp.rec('ch1', 'sentinel', null, tests.uid('g-act1'), 'admin', null, 'Because I say so')), 'minutes_required', 'an officer cannot use an admin reason');
select is(pg_temp.why('u-admin', pg_temp.rec(null, 'nat_mc', null, tests.uid('g-act2'), 'admin', null, 'abc')), 'PT422', 'the sysadmin''s reason needs five characters');

-- ---------------------------------------------------------------- recording, projection
select is(pg_temp.why('u-officer', pg_temp.rec('ch1', 'mc', null, tests.uid('g-act2'), 'minutes', tests.uid('m-ok'))), 'ok', 'the Scribe records an elected MC from approved minutes');
select is((select role || '/' || source from public.role_assignments where user_id = tests.uid('g-act2') and ended_at is null and role = 'ch_mc'),
  'ch_mc/office', 'the MC term projects ch_mc with source office');
select is((select count(*)::int from public.role_assignments where user_id = tests.uid('u-s01') and role = 'ch_mc' and ended_at is null), 1,
  'the mapped MC role of the other holder is not touched');
select is(pg_temp.why('u-s01', pg_temp.rec('ch1', 'sentinel', null, tests.uid('g-act1'), 'minutes', tests.uid('m-ok'))), 'ok', 'the MC appoints the Sentinel from approved minutes');
select is((select count(*)::int from public.role_assignments where user_id = tests.uid('g-act1') and ended_at is null), 0, 'a title-only office projects no role');
select is(pg_temp.why('u-advisor', pg_temp.rec('ch1', 'scribe', tests.uid('p-adult'), null, 'minutes', tests.uid('m-ok'))), 'ok', 'the Chairman records a Scribe who has no account yet');
select is((select user_id from public.office_terms where person_id = tests.uid('p-adult') and closed_on is null), null::uuid, 'the term has no account yet');
select is(pg_temp.why('u-admin', pg_temp.rec(null, 'nat_mc', null, tests.uid('g-act2'), 'admin', null, 'Elected at the national assembly')), 'ok', 'the sysadmin records the National Master Councilor with a reason');
select is((select scope_level from public.role_assignments where user_id = tests.uid('g-act2') and role = 'nat_mc' and ended_at is null), 'national', 'nat_mc is projected nationally');
select is((select ends_on from public.office_terms where office_code = 'nat_mc' and closed_on is null), '2027-11-30'::date, 'a term lasts exactly one year');

-- ---------------------------------------------------------------- succession
select is(pg_temp.why('u-advisor', pg_temp.rec('ch1', 'treasurer', null, tests.uid('g-act1'), 'minutes', tests.uid('m-ok'))), 'ok', 'the Chairman records a minor Treasurer');
select is((select count(*)::int from public.role_assignments where user_id = tests.uid('g-act1') and role = 'ch_treas' and ended_at is null), 1, 'who gets ch_treas');
select is(pg_temp.why('u-admin', pg_temp.rec('ch1', 'treasurer', null, tests.uid('g-senior'), 'admin', null, 'Appointed by the advisory council', '2026-12-20')), 'ok', 'the sysadmin records a senior Treasurer');
select is((select close_reason || '/' || closed_on from public.office_terms where office_code = 'treasurer' and user_id = tests.uid('g-act1')), 'succeeded/2026-12-24',
  'succession closes the old term (today, as the new start is earlier)');
select is((select count(*)::int from public.role_assignments where user_id = tests.uid('g-act1') and role = 'ch_treas' and ended_at is null), 0, 'and ends the old holder''s role');
select is((select count(*)::int from public.role_assignments where user_id = tests.uid('g-senior') and role = 'ch_treas' and source = 'office' and ended_at is null), 1, 'the new holder has it');

-- ---------------------------------------------------------------- the office closes a manual role (owner answer 4)
insert into public.role_assignments (user_id, role, scope_level, chapter_ids, source, reason)
values (tests.uid('g-adv'), 'ch_chairman', 'chapter', array['c0a00000-0000-4000-8000-000000000001'::uuid], 'manual', 'by hand');
create temp table chair as
  select tests.rows_as('u-admin', pg_temp.rec('ch1', 'chairman', null, tests.uid('g-adv'), 'admin', null, 'Named by the Executive Officer')) -> 0 -> 'record_office' as r;
select is(jsonb_array_length((select r -> 'closedManualRoleIds' from chair)), 1, 'recording the Chairman reports the closed manual role');
select is((select array_agg(source order by source) from public.role_assignments where user_id = tests.uid('g-adv') and role = 'ch_chairman' and ended_at is null),
  array['office'], 'only the office row remains');
select is((select count(*)::int from public.audit_log l where l.seq > (select seq from audit_mark) and l.action = 'role.removed'
             and l.metadata ->> 'source' = 'manual' and l.subject_user_id = tests.uid('g-adv')), 1, 'the manual row is closed with its role.removed entry');

-- ---------------------------------------------------------------- eligibility
select is(pg_temp.why('u-admin', pg_temp.rec('ch1', 'sentinel', null, tests.uid('g-senior'), 'admin', null, 'Testing the age rule')), 'PT422', 'a senior cannot hold an active-member office');
select is(pg_temp.why('u-admin', pg_temp.rec('ch1', 'scribe', null, tests.uid('g-act1'), 'admin', null, 'Testing the age rule')), 'PT422', 'a minor cannot be Scribe');
select is(pg_temp.why('u-admin', pg_temp.rec('ch1', 'chairman', null, tests.uid('g-act1'), 'admin', null, 'Testing the age rule')), 'PT422', 'the Chairman must be an advisor');
select is(pg_temp.why('u-admin', pg_temp.rec('ch1', 'sentinel', null, tests.uid('g-ch2'), 'admin', null, 'Testing the chapter rule')), 'PT422', 'a member of another chapter cannot hold an office here');
select throws_ok($$ insert into public.office_terms (chapter_id, office_code, user_id, starts_on, ends_on, basis, reason, recorded_by, change_id)
  values ('c0a00000-0000-4000-8000-000000000002', 'mc', tests.uid('g-act2'), '2026-12-01', '2027-11-30', 'admin', 'second term', tests.uid('u-admin'), gen_random_uuid()) $$,
  '23505', null, 'one open MC term per person across chapters');

-- ---------------------------------------------------------------- holding over
select tests.set_now('2028-01-10 10:00:00+00');
select is((select s -> 'term' ->> 'state' from jsonb_array_elements(tests.rows_as('u-member',
  'select public.chapter_officers(''c0a00000-0000-4000-8000-000000000001''::uuid) as r') -> 0 -> 'r' -> 'slots') s where s ->> 'officeCode' = 'mc'),
  'holding_over', 'after the end and without a successor the MC holds over');
select is((select count(*)::int from public.role_assignments where user_id = tests.uid('g-act2') and role = 'ch_mc' and ended_at is null), 1, 'and keeps the role');
select tests.set_now('2026-12-24 10:00:00+00');

-- ---------------------------------------------------------------- end_role and end_office
select is(pg_temp.why('u-admin', format('select public.end_role(%L::uuid, ''Trying by hand'')',
  (select id from public.role_assignments where user_id = tests.uid('g-act2') and role = 'ch_mc' and ended_at is null))), 'invalid_transition',
  'end_role refuses a role that comes from an office');
create temp table treas as select id from public.office_terms where office_code = 'treasurer' and closed_on is null;
select is(pg_temp.why('u-member', format('select public.end_office(%L::uuid, ''resigned'')', (select id from treas))), 'missing_permission', 'a member cannot end the Treasurer');
select is(pg_temp.why('u-officer', format('select public.end_office(%L::uuid, ''resigned'')',
  (select id from public.office_terms where office_code = 'mc' and closed_on is null and chapter_id is not null))), 'minutes_required', 'the Scribe ends an elected office only from approved minutes (owner, 2026-12-28, 20260101940110)');
select is(pg_temp.why('u-advisor', format('select public.end_office(%L::uuid, ''other'', ''no'')', (select id from treas))), 'PT422', '"other" needs a note');
select is(pg_temp.why('u-advisor', format('select public.end_office(%L::uuid, ''resigned'')', (select id from treas))), 'ok', 'the Chairman ends the Treasurer');
select is((select count(*)::int from public.role_assignments where user_id = tests.uid('g-senior') and role = 'ch_treas' and ended_at is null), 0, 'ending the office ends its role');
select ok(tests.notified(tests.uid('g-senior'), 'governanceDb.notifications.officeEnded'), 'the holder is told the office ended');

-- ---------------------------------------------------------------- the claim hook
update public.person_records set claimed_user_id = tests.uid('g-claim'), claimed_at = now() where id = tests.uid('p-adult');
select is((select user_id from public.office_terms where person_id = tests.uid('p-adult') and closed_on is null), tests.uid('g-claim'), 'claiming fills the term''s account');
select is((select source from public.role_assignments where user_id = tests.uid('g-claim') and role = 'ch_sec' and ended_at is null), 'office', 'and opens the Scribe role');

-- ---------------------------------------------------------------- reads
select is((select (r -> 'canSeeHistory')::text || '/' || jsonb_array_length(r -> 'slots') || '/' || coalesce(
  (select s -> 'term' ->> 'basis' from jsonb_array_elements(r -> 'slots') s where s ->> 'officeCode' = 'mc'), 'none')
  from (select tests.rows_as('u-member', 'select public.chapter_officers(''c0a00000-0000-4000-8000-000000000001''::uuid) as r') -> 0 -> 'r' as r) x),
  'false/24/none', 'a member reads 24 stations and holders, without the basis');
select ok(tests.throws_code('u-parent', 'select public.chapter_officers(''c0a00000-0000-4000-8000-000000000001''::uuid)', 'PT403'), 'a parent cannot read the officers');

-- ---------------------------------------------------------------- audit shapes
select is((select count(*)::int from public.audit_log l where l.seq > (select seq from audit_mark) and l.entity_type = 'office_term'
             and (l.metadata::text || l.summary::text) ~ '(Gov|Гов|Adult|example)'), 0, 'office entries carry ids and codes, never names');
select lives_ok('set constraints all immediate', 'every write carried the audit entries its guards require');

select * from finish();
rollback;
