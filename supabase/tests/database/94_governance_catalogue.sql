-- Chapter governance (M2e.1): the office catalogue, the audit vocabulary, the tables' privileges and the
-- functions' hygiene. Synthetic data only; everything rolls back.
begin;
select plan(18);

select is((select count(*)::int from app.offices), 25, 'the catalogue has 25 offices');
select is((select array_agg(code order by sort_order) from app.offices),
  array['mc', 'sentinel', 'sc', 'standard_bearer', 'jc', 'almoner', 'treasurer', 'orator', 'scribe', 'preceptor_1',
        'preceptor_2', 'preceptor_3', 'preceptor_4', 'preceptor_5', 'preceptor_6', 'preceptor_7', 'chaplain',
        'senior_deacon', 'junior_deacon', 'senior_steward', 'junior_steward', 'marshal', 'organist', 'chairman', 'nat_mc'],
  'in the order of the minutes template');
select is((select jsonb_object_agg(code, grants_role) from app.offices where grants_role is not null),
  '{"mc":"ch_mc","treasurer":"ch_treas","scribe":"ch_sec","chairman":"ch_chairman","nat_mc":"nat_mc"}'::jsonb,
  'five offices give a role');
select is((select array_agg(code order by sort_order) from app.offices where elected), array['mc', 'sc', 'jc'],
  'the three elected offices');
select is((select recorded_by from app.offices where code = 'chairman'), array['sysadmin'], 'only the sysadmin records the Chairman');
select is((select recorded_by from app.offices where code = 'mc'), array['scribe_from_minutes', 'mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin'], 'the five chapter recorders record the MC, the Scribe also from minutes');
select is((select recorded_by from app.offices where code = 'scribe'), array['mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin'], 'the five chapter recorders record the Scribe');
select is((select recorded_by from app.offices where code = 'sentinel'), array['mc', 'chairman', 'scribe', 'sc', 'jc', 'sysadmin'], 'the five chapter recorders appoint the Sentinel');
select is_empty($$ select code from app.offices where level = 'chapter' and not (recorded_by @> array['mc', 'chairman', 'scribe', 'sc', 'jc']) $$,
  'the five chapter recorders record every chapter office (owner, 2026-12-28)');
select is((select recorded_by from app.offices where code = 'nat_mc'), array['sysadmin'], 'only the sysadmin records the National Master Councillor');
select is((select count(*)::int from app.audit_actions where code in ('office.recorded', 'office.ended', 'office.corrected',
  'office.vacancy_flagged', 'minutes.drafted', 'minutes.updated', 'minutes.submitted', 'minutes.returned', 'minutes.approved',
  'minutes.reopened', 'minutes.ballot_viewed', 'chapter_setup.answered', 'chapter_setup.applied', 'chapter_setup.rejected')), 14,
  'the 14 governance audit actions are registered');

create temp table gov_tables (name text);
insert into gov_tables values ('office_terms'), ('chapter_minutes'), ('minutes_stations'), ('minutes_attendance'),
  ('minutes_office_decisions'), ('minutes_ballot'), ('chapter_setup_answers'), ('chapter_setup_progress');
select is_empty($$ select t.name from gov_tables t join pg_class c on c.relname = t.name and c.relnamespace = 'public'::regnamespace
  where not (c.relrowsecurity and c.relforcerowsecurity) $$, 'every governance table has RLS enabled and forced');
select is_empty($$ select t.name from gov_tables t
  where has_table_privilege('anon', 'public.' || t.name, 'select,insert,update,delete')
     or has_table_privilege('authenticated', 'public.' || t.name, 'select,insert,update,delete')
     or has_table_privilege('service_role', 'public.' || t.name, 'select,insert,update,delete') $$,
  'no governance table has a grant: the definer RPCs are the only door');

create temp table gov_fns as
  select p.oid, n.nspname || '.' || p.proname as name, p.prosecdef, p.proconfig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'internal')
     and (p.proname ~ '^(office|minutes|chapter_setup|governance)_' or p.proname in ('can_record_office', 'record_office',
          'end_office', 'correct_office_term', 'list_office_terms', 'chapter_officers', 'chapter_has_scribe', 'chapter_mc_users',
          'chapter_chairmen', 'get_minutes', 'list_minutes', 'save_minutes', 'submit_minutes', 'return_minutes', 'approve_minutes',
          'reopen_minutes', 'approve_excuse', 'answer_chapter_setup', 'review_chapter_setup'));
select ok((select count(*) from gov_fns) >= 40, 'the governance functions are found');
select is_empty($$ select name from gov_fns
  where name not in ('internal.office_target', 'internal.minutes_agenda_ok', 'internal.office_term_end', 'internal.office_term_state')
  and not prosecdef $$, 'every governance function is security definer (four immutable helpers aside)');
select is_empty($$ select name from gov_fns where not coalesce(array_to_string(proconfig, ',') like '%search_path=""%', false) $$,
  'every governance function pins the empty search_path');
select is_empty($$ select name from gov_fns where has_function_privilege('anon', oid, 'execute') $$, 'anon executes none');
select ok(has_function_privilege('service_role', 'public.office_sweep()', 'execute')
          and not has_function_privilege('authenticated', 'public.office_sweep()', 'execute'), 'the sweep is service-only');

select * from finish();
rollback;
