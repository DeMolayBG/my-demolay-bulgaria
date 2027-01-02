-- The system administrators' read-only data screen (owner 2027-01-02, 20260101986410_data_browser.sql): only data.browse
-- (the sysadmin) reads it; every table returns exactly its listed columns and no secret; each call writes one audit row
-- without the search text; an export holding minors' rows needs the confirmation and is flagged; an unnamed donor stays
-- unnamed.
begin;
select plan(52);
select tests.set_now('2027-01-02T10:00:00Z');

-- ---- privileges --------------------------------------------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.data_browse(text, jsonb, int)', 'execute'), 'anon cannot browse');
select ok(not has_function_privilege('anon', 'public.data_browse_export(text, jsonb, boolean)', 'execute'), 'anon cannot export');
select ok(has_function_privilege('authenticated', 'public.data_browse(text, jsonb, int)', 'execute'), 'authenticated may call browse (the gate is inside)');
select is_empty($$ select p.oid::regprocedure::text from pg_proc p
  where p.proname ~ '^data_browse' and p.pronamespace = 'internal'::regnamespace
    and has_function_privilege('authenticated', p.oid, 'execute') $$, 'no internal data_browse function is callable by clients');
select is_empty($$ select p.proname from pg_proc p
  where p.proname in ('data_browse', 'data_browse_export') and p.pronamespace = 'public'::regnamespace
    and not (p.prosecdef and coalesce(array_to_string(p.proconfig, ','), '') like '%search_path=""%') $$,
  'both client functions are definers with the empty search_path');
select is((select count(*)::int from app.special_assignable_permissions where permission = 'data.browse'), 0,
  'data.browse cannot be given by a special assignment');
select is((select array_agg(distinct g.role order by g.role) from app.role_grants g where g.permission = 'data.browse'),
  array['sysadmin']::text[], 'only the sysadmin role holds data.browse');

-- ---- refusals ----------------------------------------------------------------------------------------------------------
select ok(tests.throws_code(p, $$ select public.data_browse('people') $$, 'PT403'), format('%s is refused', p))
  from unnest(array['u-member', 'u-officer', 'u-advisor', 'u-treasurer', 'x-ch2-chairman', 'u-national-officer', 'x-nat-officer', 'u-parent']) p;
select ok(tests.throws_code('x-nat-officer', $$ select public.data_browse_export('members', '{}', true) $$, 'PT403'),
  'national staff cannot export');
select ok(tests.throws_code('anon', $$ select public.data_browse('people') $$, '42501'), 'anon has no execute right');

-- ---- every table: exact columns, no secret ----------------------------------------------------------------------------
create temp table expected_keys (t text primary key, keys text[]);
insert into expected_keys values
  ('people', array['birthDate','chapterId','city','claimedAt','claimedUserId','country','createdAt','demId','diStatus','email','firstNameBg','firstNameEn','id','lastNameBg','lastNameEn','memberType','phone','rolloutWave','source','updatedAt']),
  ('members', array['birthDate','chapterId','createdAt','demId','email','firstNameBg','firstNameEn','joinedAt','language','lastLoginAt','lastNameBg','lastNameEn','memberType','phone','status','statusChangedAt','statusReason','userId','username']),
  ('chapters', array['cityBg','cityEn','createdAt','foundedAt','id','isFictional','kind','nameBg','nameEn','slug','status','updatedAt']),
  ('parentLinks', array['chapterId','childId','childName','createdAt','endedAt','id','parentId','parentName','source']),
  ('events', array['cancelledAt','capacity','category','chapterId','createdAt','endsAt','id','kind','locationBg','organizerName','publishedAt','scope','startsAt','status','titleBg','titleEn']),
  ('posts', array['audienceScope','authorName','chapterId','createdAt','id','important','pinned','publishedAt','status','titleBg','titleEn']),
  ('duesCharges', array['amountCents','cadence','chapterId','createdAt','demId','dueDate','id','periodEnd','periodStart','state','subjectName','voidReason']),
  ('duesPayments', array['amountCents','chapterId','createdAt','demId','id','ledger','method','receivedOn','recordedByName','reference','state','subjectName','voidReason']),
  ('donations', array['amountCents','createdAt','currency','donorName','id','kind','method','named','receivedOn']),
  ('invitations', array['acceptedAt','chapterId','createdAt','demId','email','expiresAt','firstName','id','inviterName','kind','lastName','memberType','preApproved','revokedAt','status']),
  ('claims', array['chapterId','claimConfirmedAt','claimDeliveredAt','claimDelivery','claimSendCount','claimSentAt','claimStep','claimedAt','claimedUserId','demId','id','name']);

-- a donation by a member who did not choose to be named, a claim link sent, a parent link: every table has rows
alter table public.donation_payments disable trigger require_audit;
insert into public.donation_payments (user_id, kind, method, amount_cents, received_on, reference, provider_ref, recorded_by)
values (tests.uid('u-member'), 'one_off', 'bank_transfer', 2500, '2026-12-20', 'SENTINEL-REF', 'pi_SENTINELPROVIDER', tests.uid('u-admin'));
update public.person_records set claim_sent_at = '2026-12-30T10:00:00Z', claim_send_count = 1
 where id = (select id from public.person_records order by id limit 1);
alter table public.donation_payments enable trigger require_audit;

create temp table pages as
  select e.t, tests.rows_as('u-admin', format('select public.data_browse(%L) r', e.t)) -> 0 -> 'r' as page from expected_keys e;

select ok((select (page -> 'rows') <> '[]'::jsonb from pages where t = x.t), format('%s has rows', x.t))
  from unnest(array['people', 'members', 'chapters', 'parentLinks', 'events', 'posts', 'duesCharges', 'duesPayments', 'donations', 'invitations', 'claims']) x(t);
select is_empty($$ select p.t || ': ' || array_to_string(tests.keys(r), ',') from pages p
  join expected_keys e using (t) cross join lateral jsonb_array_elements(p.page -> 'rows') r
  where tests.keys(r) is distinct from (select array_agg(k order by k) from unnest(e.keys) k) $$,
  'every row of every table carries exactly its listed columns');
select is_empty($$ select distinct p.t || '.' || k from pages p cross join lateral jsonb_array_elements(p.page -> 'rows') r
  cross join lateral jsonb_object_keys(r) k where k ~* '(token|hash|password|secret|endpoint|p256dh|provider|session|import_?key|factor)' $$,
  'no secret-looking column leaves');
select ok((select bool_and(p.page::text not like '%' || encode(i.token_hash, 'hex') || '%') from pages p, public.invitations i),
  'no invitation token hash leaves');
select ok((select p.page::text not like '%SENTINELPROVIDER%' from pages p where t = 'donations'), 'no provider id leaves');
select ok((select bool_and(p.page::text not like '%' || pr.import_key || '%') from pages p, public.person_records pr
             where pr.import_key is not null and pr.import_key is distinct from pr.dem_id),
  'no import key leaves (other than the DeM ID it often equals)');
select is((select page -> 'rows' -> 0 ->> 'donorName' from pages where t = 'donations'), null, 'a donor who did not choose to be named stays unnamed');
select is((select (page -> 'rows' -> 0 ->> 'named')::boolean from pages where t = 'donations'), false, 'and the row says so');

-- ---- audit: one row per call, the filter keys, never the search text ---------------------------------------------------
select is((select count(*)::int from public.audit_log where action = 'data.browsed'), 11, 'one audit row per page load');
select lives_ok($$ select tests.rows_as('u-admin',
  'select public.data_browse(''members'', ''{"search": "Ангелов", "status": "active", "chapterId": "c0a00000-0000-4000-8000-000000000001", "note": "+359000"}'', 1) r') $$,
  'a filtered page with an extra key');
select is((select metadata from public.audit_log where action = 'data.browsed' order by seq desc limit 1) - 'rows' - 'total',
  '{"page": 1, "table": "members", "filterKeys": ["chapterId", "search", "status"]}'::jsonb, 'the audit row keeps the table, page and filter keys');
select ok((select metadata::text || summary::text not like '%Ангелов%' and metadata::text not like '%359000%'
             from public.audit_log where action = 'data.browsed' order by seq desc limit 1), 'no search text or filter value in the audit row');
select is((select entity_type || ':' || entity_id from public.audit_log where action = 'data.browsed' order by seq desc limit 1),
  'data_table:members', 'the entity is the table');
select ok(tests.throws_code('u-admin', $$ select public.data_browse('members', '{"status": "Bad Value"}') $$, 'PT422'), 'a bad status is refused');
select ok(tests.throws_code('u-admin', $$ select public.data_browse('person_restricted') $$, 'PT422'), 'an unlisted table is refused');
select ok(tests.throws_code('u-admin', $$ select public.data_browse('signup_drafts') $$, 'PT422'), 'signup drafts are not browsable');

-- ---- export: minors need the confirmation, and the export is flagged ----------------------------------------------------
select ok(tests.throws_code('u-admin', $$ select public.data_browse_export('members', '{}', false) $$, 'PT409', 'dataBrowserDb.errors.minorsConfirm'),
  'an export with minors is refused without the confirmation');
select is((select count(*)::int from public.audit_log where action = 'data.exported'), 0, 'a refused export writes no audit row');
select is((tests.rows_as('u-admin', 'select public.data_browse_export(''members'', ''{}'', true) r') -> 0 -> 'r' ->> 'truncated')::boolean, false,
  'the confirmed export runs');
select is((select metadata ->> 'minors' from public.audit_log where action = 'data.exported' order by seq desc limit 1), 'true',
  'its audit row is flagged');
select is((tests.rows_as('u-admin', 'select public.data_browse_export(''chapters'') r') -> 0 -> 'r' ->> 'minorRows')::int, 0,
  'chapters hold no minors and need no confirmation');
select is((select metadata ->> 'minors' from public.audit_log where action = 'data.exported' order by seq desc limit 1), 'false',
  'that export is not flagged');

-- ---- the two-step rule and an inactive administrator --------------------------------------------------------------------
insert into internal.settings (key, value) values ('mfa_enforcement', 'on');
select tests.set_aal('aal1');
select ok(tests.throws_code('u-admin', $$ select public.data_browse('people') $$, 'PT403'), 'an administrator without the second step is refused');
select tests.set_aal('aal2');
select lives_ok($$ select tests.rows_as('u-admin', 'select public.data_browse(''people'') r') $$, 'with the second step the administrator reads');
alter table public.members disable trigger require_audit;
update public.members set status = 'suspended' where user_id = tests.uid('u-admin');
alter table public.members enable trigger require_audit;
select ok(tests.throws_code('u-admin', $$ select public.data_browse('people') $$, 'PT403'), 'a suspended administrator is refused');

select * from finish();
rollback;
