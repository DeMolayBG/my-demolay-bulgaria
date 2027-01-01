-- M5.1: enquiry_list, enquiry_get, enquiry_set_status and enquiry_delete, for every fixture persona: who may call
-- them, what each sees, and the audit rows. Fictional data only; everything rolls back.
begin;
select plan(26);
select tests.set_now(clock_timestamp());

-- The result of a call as the persona: 'ok', or the SQLSTATE and the hint (PT403) or message.
create function pg_temp.why(p text, q text) returns text language plpgsql as $$
declare
  v_state text;
  v_msg text;
  v_hint text;
begin
  perform tests.as_persona(p);
  begin
    execute q;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_hint = pg_exception_hint;
    perform tests.reset();
    return v_state || ' ' || case when v_state = 'PT403' then v_hint else v_msg end;
  end;
  perform tests.reset();
  return 'ok';
end $$;

create function pg_temp.id(n int) returns uuid language sql as $$ select ('e9900000-0000-4000-8000-00000000000' || n)::uuid $$;

-- The seeded rows a persona sees, as their last digits.
create function pg_temp.sees(p text, args text default '') returns text language sql as $$
  select coalesce(string_agg(right(i ->> 'id', 1), '' order by right(i ->> 'id', 1)), '')
    from jsonb_array_elements(tests.rows_as(p, 'select public.enquiry_list(' || args || ') as r') -> 0 -> 'r' -> 'items') i
$$;

delete from public.enquiries where id::text not like 'e9900000-%';

-- Who may call ----------------------------------------------------------------------------------------------------
create temp table personas (k text primary key) on commit drop;
insert into personas
select unnest(array['x-adult-member', 'u-s01', 'u-s02', 'u-s03', 'u-s05', 'u-s06', 'u-s07', 'u-s08', 'u-s09', 'u-s10', 'u-s11', 'u-s12',
  'u-advisor', 'u-officer', 'u-treasurer', 'u-member', 'u-parent', 'u-par1', 'u-p01', 'u-p02', 'u-p03', 'u-national-officer',
  'u-admin', 'x-expelled', 'x-senior', 'x-parent-unlinked', 'x-minor-unlinked', 'x-ch2-chairman', 'x-multi', 'x-nat-officer',
  'x-locked-pending', 'x-locked-suspended', 'x-locked-expelled']);

select is(
  (select jsonb_object_agg(k, pg_temp.sees(k)) from personas where pg_temp.why(k, 'select public.enquiry_list()') = 'ok'),
  '{"u-s12":"123","u-advisor":"123","x-ch2-chairman":"4","x-nat-officer":"12345","u-admin":"12345"}'::jsonb,
  'only the Chairmen (own chapter), the national secretary and the system administrator list enquiries');
select is_empty($$ select k from personas
   where k not in ('u-s12', 'u-advisor', 'x-ch2-chairman', 'x-nat-officer', 'u-admin')
     and (pg_temp.why(k, 'select public.enquiry_list()') not like 'PT403 %'
       or pg_temp.why(k, format('select public.enquiry_get(%L)', pg_temp.id(1))) not like 'PT403 %'
       or pg_temp.why(k, format('select public.enquiry_set_status(%L, ''answered'')', pg_temp.id(1))) not like 'PT403 %'
       or pg_temp.why(k, format('select public.enquiry_delete(%L)', pg_temp.id(1))) not like 'PT403 %') $$,
  'every other persona is refused all four');
select ok(tests.throws_code('anon', 'select public.enquiry_list()', '42501')
          and tests.throws_code('anon', 'select public.enquiry_get(gen_random_uuid())', '42501')
          and tests.throws_code('anon', 'select public.enquiry_delete(gen_random_uuid())', '42501'), 'anon cannot execute them');
select is(pg_temp.why('u-member', 'select public.enquiry_list()'), 'PT403 missing_permission', 'the reason is the permission');

-- An Executive Officer (no fixture holds the role)
insert into auth.users (id, email) values (tests.uid('t-exec'), 't-exec@example.org');
insert into public.members (user_id, username, first_name_en, first_name_bg, last_name_en, last_name_bg, display_name_en, display_name_bg,
                            member_type, status, chapter_id, is_fictional, language)
values (tests.uid('t-exec'), 't-exec', 'Exec', 'Изп', 'Test', 'Тест', 'Exec Test', 'Изп Тест', 'advisor', 'active',
        'c0a00000-0000-4000-8000-000000000003', true, 'en');
alter table public.role_assignments disable trigger require_audit;
insert into public.role_assignments (user_id, role, scope_level, chapter_ids, source, reason)
values (tests.uid('t-exec'), 'exec_director', 'national', null, 'manual', 'test executive officer');
alter table public.role_assignments enable trigger require_audit;
select is(pg_temp.sees('t-exec'), '12345', 'the Executive Officer sees every enquiry');

-- The list --------------------------------------------------------------------------------------------------------
select is(pg_temp.sees('x-nat-officer', 'p_chapter => ''c0a00000-0000-4000-8000-000000000001'''), '123', 'a national holder filters by chapter');
select is(pg_temp.sees('u-advisor', 'p_chapter => ''c0a00000-0000-4000-8000-000000000002'''), '', 'another chapter''s filter shows a Chairman nothing');
select is(pg_temp.sees('u-advisor', 'p_status => ''answered'''), '3', 'by status');
select is((select string_agg(right(i ->> 'id', 1), '' order by o) from jsonb_array_elements(
             tests.rows_as('x-nat-officer', 'select public.enquiry_list() as r') -> 0 -> 'r' -> 'items') with ordinality x (i, o)),
  '14523', 'newest first');
select is((select string_agg(right(i ->> 'id', 1), '' order by o) from jsonb_array_elements(
             tests.rows_as('x-nat-officer', 'select public.enquiry_list(p_limit => 2, p_before => '
               || quote_literal(tests.rows_as('x-nat-officer', 'select public.enquiry_list(p_limit => 2) as r') -> 0 -> 'r' -> 'items' -> 1 ->> 'createdAt')
               || ') as r') -> 0 -> 'r' -> 'items') with ordinality x (i, o)),
  '52', 'p_before pages backwards');
select is(array[(tests.rows_as('u-advisor', 'select public.enquiry_list() as r') -> 0 -> 'r' ->> 'newCount')::int,
                (tests.rows_as('x-ch2-chairman', 'select public.enquiry_list() as r') -> 0 -> 'r' ->> 'newCount')::int,
                (tests.rows_as('x-nat-officer', 'select public.enquiry_list(p_status => ''answered'') as r') -> 0 -> 'r' ->> 'newCount')::int],
  array[2, 1, 4], 'newCount counts the new ones in scope, whatever the status shown');
select is_empty($$ select k from jsonb_object_keys(tests.rows_as('u-advisor', 'select public.enquiry_list() as r') -> 0 -> 'r' -> 'items' -> 0) k
   where k in ('email', 'phone', 'parentEmail', 'parentPhone', 'message') $$, 'the list carries no contact details and no message');
select is(pg_temp.why('u-advisor', 'select public.enquiry_list(''open'')'), 'PT422 enquiriesDb.errors.invalidInput', 'an unknown status');

-- Out of scope is not found ---------------------------------------------------------------------------------------
select is(array[pg_temp.why('x-ch2-chairman', format('select public.enquiry_get(%L)', pg_temp.id(1))),
                pg_temp.why('u-advisor', format('select public.enquiry_get(%L)', pg_temp.id(5))),
                pg_temp.why('u-advisor', 'select public.enquiry_get(gen_random_uuid())')],
  array_fill('PT404 enquiriesDb.errors.notFound'::text, array[3]),
  'another chapter''s, one without a chapter and a missing one all answer not found');
select is(array[pg_temp.why('x-ch2-chairman', format('select public.enquiry_set_status(%L, ''closed'')', pg_temp.id(1))),
                pg_temp.why('x-ch2-chairman', format('select public.enquiry_delete(%L)', pg_temp.id(1)))],
  array_fill('PT404 enquiriesDb.errors.notFound'::text, array[2]), 'and cannot be changed or deleted');
select is((tests.rows_as('u-advisor', format('select public.enquiry_get(%L) as r', pg_temp.id(2))) -> 0 -> 'r')
            - 'id' - 'createdAt' - 'chapterName',
  '{"enquirer":"young_man","ageBand":"12_13","chapterId":"c0a00000-0000-4000-8000-000000000001","firstName":"Боян","lastName":null,
    "locale":"bg","status":"new","answeredAt":null,"email":null,"phone":"+359 000 000 901","parentEmail":"parent.primerova@example.org",
    "parentPhone":"+359 000 000 902","message":"Искам да науча повече.","answeredBy":null}'::jsonb,
  'one enquiry in full');

-- Status and delete ------------------------------------------------------------------------------------------------
create temp table mark on commit drop as select coalesce(max(seq), 0) as seq from public.audit_log;
create temp table rid on commit drop as select gen_random_uuid() as id;
grant select on rid to authenticated;
select is((tests.rows_as('u-advisor', format('select public.enquiry_set_status(%L, ''answered'', (select id from rid)) as r', pg_temp.id(1)))
             -> 0 -> 'r' -> 'answeredBy' ->> 'id'), tests.uid('u-advisor')::text, 'answering records who');
select ok((select e.status = 'answered' and e.answered_at is not null from public.enquiries e where e.id = pg_temp.id(1)), 'and when');
select is(pg_temp.why('u-advisor', format('select public.enquiry_set_status(%L, ''answered'', (select id from rid))', pg_temp.id(1))) || ' '
          || pg_temp.why('u-advisor', format('select public.enquiry_set_status(%L, ''answered'')', pg_temp.id(1))), 'ok ok',
  'a repeat of the request and of the status are harmless');
select is(pg_temp.why('u-advisor', format('select public.enquiry_set_status(%L, ''answered'', (select id from rid))', pg_temp.id(2))),
  'PT409 dbCore.errors.requestIdReused', 'a request id is not reused for another enquiry');
select is(pg_temp.why('u-advisor', format('select public.enquiry_set_status(%L, ''gone'')', pg_temp.id(1))),
  'PT422 enquiriesDb.errors.invalidInput', 'an unknown status is refused');
select tests.rows_as('u-advisor', format('select public.enquiry_set_status(%L, ''closed'') as r', pg_temp.id(1)));
select tests.rows_as('u-advisor', format('select public.enquiry_set_status(%L, ''new'') as r', pg_temp.id(1)));
select ok((select e.status = 'new' and e.answered_at is null and e.answered_by is null from public.enquiries e where e.id = pg_temp.id(1)),
  'closing and reopening work, and reopening clears the answer');
create temp table did on commit drop as select gen_random_uuid() as id;
grant select on did to authenticated;
create temp table gone on commit drop as
  select pg_temp.why('x-nat-officer', format('select public.enquiry_delete(%L, (select id from did))', pg_temp.id(1))) as first;
select is((select first from gone) || ' '
          || pg_temp.why('x-nat-officer', format('select public.enquiry_delete(%L, (select id from did))', pg_temp.id(1))), 'ok ok',
  'delete works and its repeat is harmless');
select is((select count(*)::int from public.enquiries e where e.id = pg_temp.id(1)), 0, 'the row is gone');
select is((select array_agg(a.action order by a.seq) from public.audit_log a where a.seq > (select seq from mark)),
  array['enquiry.answered', 'enquiry.closed', 'enquiry.reopened', 'enquiry.deleted'], 'one audit row per change');
select is_empty($$ select a.action from public.audit_log a where a.seq > (select seq from mark)
   and (a.entity_type <> 'enquiry' or a.metadata <> jsonb_build_object('enquiryId', a.entity_id) or a.subject_user_id is not null
        or a.summary -> 'params' <> '{}'::jsonb
        or (a.summary::text || a.metadata::text) ~* 'primer|@|\+359|meet') $$,
  'audit rows hold ids only: no name, contact or message');

select * from finish();
rollback;
