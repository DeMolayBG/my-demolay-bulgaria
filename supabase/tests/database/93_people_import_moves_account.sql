-- A chapter transfer in the DeMolay International import moves the claimed account (migration 20260101986310).
-- A claimed member without a role moves, the linked parent follows, the chat group and the assignments' denormalized
-- chapter follow, one system audit row with ids only; a member with only ended roles moves; an open role, an open
-- office term or an account that already diverged from the record is held as an open 'conflict' exception and nothing
-- of the account changes; an unclaimed record moves alone; a person without a chapter in the file keeps the account
-- where it is; one held person does not stop the batch; a re-run changes nothing.
begin;
select plan(40);
select tests.set_now('2027-01-02 09:00:00+00');

create function pg_temp.imp(p jsonb) returns jsonb language sql as $$
  select tests.rows_as('service', format('select public.service_person_import(%L::jsonb, %L::uuid) as r', p, tests.uid('u-admin'))) -> 0 -> 'r'
$$;
create function pg_temp.entry(key text, hash text, over jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object(
    'core', jsonb_build_object('importKey', key, 'demId', 'DEM-MV-' || key, 'firstNameEn', 'Moved', 'lastNameEn', 'Person' || key,
      'memberType', 'active', 'diStatus', 'Active', 'chapterCode', 'CH-01', 'source', 'di_csv', 'isFictional', true) || over,
    'restricted', '{}'::jsonb, 'extraColumns', '{}'::jsonb, 'sourceHash', hash)
$$;
create function pg_temp.ch(u uuid) returns text language sql as $$
  select right(chapter_id::text, 1) from public.members where user_id = u
$$;
create function pg_temp.rec(key text) returns text language sql as $$
  select right(chapter_id::text, 1) from public.person_records where import_key = key
$$;

-- ch-1 ... ch-3 = c0a0...0001 ... 0003 (codes CH-01 ... CH-03). Seeded accounts (fictional):
--   martin: active, ch-1, no role, the child of the parent elena;   rosen: senior, ch-1, an open special assignment in ch-1;
--   plamen: active, ch-1, no role (an ended ch-1 role is added);
--   stefan: active, ch-1, open ch_sc role in ch-1;                   aleks: active, ch-1, no role (an office term is added);
--   boris: active, ch-1, no role (his record is in ch-3);            dimitar: active, ch-1, no role.
create temp table ids as select
  '41c4e061-592c-49bf-eb2a-7daa499faf2a'::uuid as martin, tests.uid('u-parent') as elena,
  'fef1bc71-c77b-c43c-5a11-bfbafea37bca'::uuid as rosen, 'eeb13a1e-7f47-a21d-1269-466d329662eb'::uuid as stefan,
  '0001f8f7-b356-d461-9bc2-73969890fd06'::uuid as aleks, '62d12c30-9eea-a83e-6b0e-21ae2882b512'::uuid as boris,
  'cfa69de0-42fe-0b77-1a2d-519cd50a426a'::uuid as dimitar, '8e1ae093-53c2-d08c-8b14-2a65d5378d9b'::uuid as plamen,
  'c0a00000-0000-4000-8000-000000000001'::uuid as ch1, 'c0a00000-0000-4000-8000-000000000002'::uuid as ch2,
  'c0a00000-0000-4000-8000-000000000003'::uuid as ch3;

-- structure
select has_function('internal', 'person_import_account_chapter', array['uuid', 'uuid', 'uuid'], 'the move helper exists');
select is(has_function_privilege('authenticated', 'internal.person_import_account_chapter(uuid, uuid, uuid)', 'execute'), false, 'the helper is internal');
select ok(exists (select 1 from app.audit_actions where code = 'member.chapter_moved_by_import'), 'the audit action exists');
select ok((select 'member.chapter_moved_by_import' = any (allowed_actions) and 'member.chapter_followed_child' = any (allowed_actions)
             from internal.require_audit_registry where table_name = 'public.members'::regclass),
          'the members audit guard accepts the new action and keeps the parent follow');

-- fixtures: the records, then the claims (no name matching: the claim is the record link)
select is(pg_temp.imp(jsonb_build_object('people', jsonb_build_array(
  pg_temp.entry('mv1', repeat('1', 64)), pg_temp.entry('ro1', repeat('2', 64), '{"memberType":"senior","diStatus":"Senior DeMolay"}'),
  pg_temp.entry('st1', repeat('3', 64)), pg_temp.entry('al1', repeat('4', 64)), pg_temp.entry('un1', repeat('5', 64)),
  pg_temp.entry('bo1', repeat('6', 64), '{"chapterCode":"CH-03"}'), pg_temp.entry('di1', repeat('7', 64)), pg_temp.entry('pl1', repeat('8', 64))))),
  '{"created":8,"updated":0,"unchanged":0}'::jsonb, 'eight records are created');
update public.person_records p set claimed_user_id = x.uid, claimed_at = now()
  from (values ('mv1', (select martin from ids)), ('ro1', (select rosen from ids)), ('st1', (select stefan from ids)),
               ('al1', (select aleks from ids)), ('bo1', (select boris from ids)), ('di1', (select dimitar from ids)), ('pl1', (select plamen from ids))) x(key, uid)
 where p.import_key = x.key;
alter table public.office_terms disable trigger require_audit;
insert into public.office_terms (chapter_id, office_code, person_id, user_id, starts_on, ends_on, basis, reason, recorded_by, change_id)
select (select ch1 from ids), 'sentinel', p.id, (select aleks from ids), '2026-10-01', '2027-09-30', 'admin', 'test fixture', tests.uid('u-admin'), gen_random_uuid()
  from public.person_records p where p.import_key = 'al1';
alter table public.office_terms enable trigger require_audit;
alter table public.role_assignments disable trigger require_audit;
insert into public.role_assignments (user_id, role, scope_level, chapter_ids, source, assigned_by, reason, started_at, ended_at, ended_by, ended_reason)
values ((select plamen from ids), 'ch_sec', 'chapter', array[(select ch1 from ids)], 'manual', tests.uid('u-admin'), 'test fixture',
        '2025-01-01', '2026-01-01', tests.uid('u-admin'), 'test fixture');
alter table public.role_assignments enable trigger require_audit;
create temp table mark as select coalesce(max(seq), 0) as seq from public.audit_log;
create temp table roles_before as select id, ended_at, chapter_ids from public.role_assignments where user_id = (select stefan from ids);

-- one batch: martin, rosen, aleks and un1 go to ch-2, stefan to ch-2, boris's record from ch-3 to ch-2, dimitar without a chapter
select is(pg_temp.imp(jsonb_build_object('people', jsonb_build_array(
  pg_temp.entry('mv1', repeat('a', 64), '{"chapterCode":"CH-02"}'),
  pg_temp.entry('ro1', repeat('b', 64), '{"chapterCode":"CH-03","memberType":"senior","diStatus":"Senior DeMolay"}'),
  pg_temp.entry('st1', repeat('c', 64), '{"chapterCode":"CH-02"}'),
  pg_temp.entry('al1', repeat('d', 64), '{"chapterCode":"CH-02"}'),
  pg_temp.entry('un1', repeat('e', 64), '{"chapterCode":"CH-02"}'),
  pg_temp.entry('bo1', repeat('f', 64), '{"chapterCode":"CH-02"}'),
  pg_temp.entry('di1', repeat('9', 64), '{"chapterCode":null,"needsChapter":true}'),
  pg_temp.entry('pl1', repeat('7', 64), '{"chapterCode":"CH-03"}')))),
  '{"created":0,"updated":8,"unchanged":0}'::jsonb, 'the batch is applied in full although some accounts are held');
select lives_ok('set constraints all immediate', 'the audit guards accept every account change of the batch');
set constraints all deferred;

-- a clean move; the parent follows
select is(pg_temp.ch((select martin from ids)), '2', 'the claimed account moved with its record');
select is(pg_temp.ch((select elena from ids)), '2', 'the linked parent followed the child');
select is((select right(child_chapter_id::text, 1) from public.parent_child_links where child_id = (select martin from ids) and ended_at is null), '2',
          'the parent link carries the new chapter');
select ok(internal.chat_group_member('chapter_group', (select ch2 from ids), (select martin from ids))
      and not internal.chat_group_member('chapter_group', (select ch1 from ids), (select martin from ids)), 'the chapter chat group follows');
select is((select count(*)::int from public.audit_log where seq > (select seq from mark) and action = 'member.chapter_moved_by_import'
             and subject_user_id = (select martin from ids) and actor_id is null and chapter_id = (select ch2 from ids)), 1,
          'one audit row, a system change in the new chapter');
select is((select metadata from public.audit_log where seq > (select seq from mark) and action = 'member.chapter_moved_by_import'
             and subject_user_id = (select martin from ids)),
          jsonb_build_object('from', (select ch1 from ids), 'to', (select ch2 from ids),
                             'personId', (select id from public.person_records where import_key = 'mv1')), 'the audit row holds ids only');
select is((select count(*)::int from public.audit_log where seq > (select seq from mark) and action = 'member.chapter_followed_child'
             and subject_user_id = (select elena from ids)), 1, 'the parent''s move is audited by its own trigger');

-- only ended roles: moves; the ended role keeps its chapter, its denormalized member chapter follows
select is(pg_temp.ch((select plamen from ids)), '3', 'a member with only ended roles moves');
select is((select right(chapter_ids::text, 3) || right(member_chapter_id::text, 1) from public.role_assignments where user_id = (select plamen from ids)),
          '01}3', 'the ended role keeps its chapter; the member chapter column follows');

-- an open special assignment in the old chapter: held
select is(pg_temp.ch((select rosen from ids)), '1', 'a holder of a special assignment in the old chapter stays');
select is((select count(*)::int from public.registry_exceptions where kind = 'conflict' and status = 'open' and external_ref = 'ro1'), 1,
          'and is an exception');

-- an open role in the old chapter: held
select is(pg_temp.rec('st1'), '2', 'the record of an officer takes the new chapter');
select is(pg_temp.ch((select stefan from ids)), '1', 'the account of an officer stays where it is');
select ok((select bool_and(r.ended_at is not distinct from b.ended_at and r.chapter_ids = b.chapter_ids)
             from public.role_assignments r join roles_before b using (id)), 'the officer''s roles are untouched');
select is((select count(*)::int from public.registry_exceptions where kind = 'conflict' and status = 'open' and external_ref = 'st1'
             and import_id is null and chapter_code = 'CH-02'), 1, 'an open conflict exception asks a system administrator');
select ok((select details::text from public.registry_exceptions where external_ref = 'st1' and status = 'open') ~ 'role or an office',
          'the exception says why');

-- an open office term in the old chapter: held
select is(pg_temp.ch((select aleks from ids)), '1', 'an office holder stays where he is');
select is((select count(*)::int from public.registry_exceptions where kind = 'conflict' and status = 'open' and external_ref = 'al1'), 1,
          'an office holder is an exception too');
select is((select count(*)::int from public.office_terms where user_id = (select aleks from ids) and closed_on is null), 1, 'the office term stays open');

-- the account had already diverged from the record: held
select is(pg_temp.ch((select boris from ids)), '1', 'an account that was not in the record''s chapter is not moved');
select ok((select details::text from public.registry_exceptions where external_ref = 'bo1' and status = 'open') ~ 'already differed',
          'its exception says the chapters had diverged');

-- an unclaimed record: the record moves, nothing else
select is(pg_temp.rec('un1'), '2', 'an unclaimed record takes the new chapter');
select is((select count(*)::int from public.registry_exceptions where external_ref = 'un1'), 0, 'an unclaimed record raises no exception');

-- no chapter in the file: the record keeps its real chapter and so does the account
select is(pg_temp.rec('di1'), '1', 'a person without a chapter in the file keeps the record''s chapter');
select is(pg_temp.ch((select dimitar from ids)), '1', 'and the account stays');

-- counts
select is((select count(*)::int from public.audit_log where seq > (select seq from mark) and action = 'member.chapter_moved_by_import'), 2,
          'two accounts moved (martin, plamen)');
select is((select count(*)::int from public.registry_exceptions where kind = 'conflict' and status = 'open' and external_ref in ('st1', 'ro1', 'al1', 'bo1')), 4,
          'four accounts held');

-- a re-run with the same hashes changes nothing
select is(pg_temp.imp(jsonb_build_object('people', jsonb_build_array(
  pg_temp.entry('mv1', repeat('a', 64), '{"chapterCode":"CH-02"}'), pg_temp.entry('st1', repeat('c', 64), '{"chapterCode":"CH-02"}')))),
  '{"created":0,"updated":0,"unchanged":2}'::jsonb, 'a re-run is unchanged');
select is((select count(*)::int from public.audit_log where seq > (select seq from mark) and action = 'member.chapter_moved_by_import'), 2, 'no new move');
select is((select count(*)::int from public.registry_exceptions where external_ref = 'st1'), 1, 'no second exception');

-- a changed row that keeps the chapter moves nothing and opens nothing
select is(pg_temp.imp(jsonb_build_object('people', jsonb_build_array(
  pg_temp.entry('st1', repeat('0', 64), '{"chapterCode":"CH-02","diStatus":"Active "}')))),
  '{"created":0,"updated":1,"unchanged":0}'::jsonb, 'an update without a chapter change');
select is(pg_temp.ch((select stefan from ids)), '1', 'still no move without a chapter change');
select is((select count(*)::int from public.registry_exceptions where external_ref = 'st1'), 1, 'and no new exception');

select * from finish();
rollback;
