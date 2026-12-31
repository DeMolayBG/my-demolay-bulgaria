-- M5.9: event_public_get and event_public_set. Who may, each condition on its own, the audit rows, and every change that
-- takes the sign-off away again. Fictional data only; everything rolls back.
begin;
select plan(57);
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

create function pg_temp.iso(d interval) returns text language sql as $$
  select to_char((clock_timestamp() + d) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;
-- The dates are fixed once, so that an edit that changes nothing really changes nothing.
create temp table d as select pg_temp.iso('30 days') as s, pg_temp.iso('30 days 2 hours') as e;
create function pg_temp.inp(over jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object(
    'translations', jsonb_build_object('en', jsonb_build_object('title', 'Installation', 'summary', 's', 'description', 'd'),
                                       'bg', jsonb_build_object('title', 'Инсталиране', 'summary', 'с', 'description', 'о')),
    'scope', 'chapter', 'chapterId', 'c0a00000-0000-4000-8000-000000000001', 'category', 'ceremony', 'kind', 'public_ceremony',
    'startsAt', d.s, 'endsAt', d.e,
    'location', jsonb_build_object('name', jsonb_build_object('en', 'Hall', 'bg', 'Зала'), 'address', jsonb_build_object('en', '', 'bg', ''), 'online', false, 'url', null),
    'capacity', null, 'registrationDeadline', null, 'participantVisibility', 'members') || over
  from d
$$;
create function pg_temp.mk(over jsonb default '{}', publish boolean default true) returns uuid language sql as $$
  select (tests.rows_as('u-s12', format('select public.create_event(%L::jsonb, %L) as e', pg_temp.inp(over), publish)) -> 0 -> 'e' ->> 'id')::uuid
$$;
create function pg_temp.upd(id uuid, over jsonb default '{}', p text default 'u-s12') returns text language sql as $$
  select pg_temp.why(p, format('select public.update_event(%L, %L::jsonb)', id, pg_temp.inp(over)))
$$;
create function pg_temp.q(id uuid, turn_on boolean default true, city jsonb default '{"en":"Sofia","bg":"София"}', req uuid default null)
returns text language sql as $$
  select format('select public.event_public_set(%L, %L, %L::jsonb, %L) as s', id, turn_on, city, req)
$$;
create function pg_temp.turn_on(id uuid, p text default 'u-s12') returns text language sql as $$
  select pg_temp.why(p, pg_temp.q(id))
$$;
create function pg_temp.state(id uuid, p text default 'u-s12') returns jsonb language sql as $$
  select tests.rows_as(p, format('select public.event_public_get(%L) as s', id)) -> 0 -> 's'
$$;
create function pg_temp.is_public(id uuid) returns boolean language sql as $$
  select public_approved_at is not null from public.events where events.id = $1
$$;
create function pg_temp.audits(id uuid) returns text language sql as $$
  select coalesce(string_agg(replace(action, 'event.public_', ''), ',' order by seq), '') from public.audit_log
   where entity_id = id::text and action like 'event.public\_%'
$$;

-- A step that must work and prints no line the test runner could read as a result.
create function pg_temp.must(r text) returns void language plpgsql as $$
begin
  if r <> 'ok' then
    raise exception 'step failed: %', r;
  end if;
end $$;

create temp table ev as select pg_temp.mk() as main, pg_temp.mk() as other;

-- ---- the columns --------------------------------------------------------------------------------------------
select is((select count(*)::int from information_schema.columns
  where table_schema = 'public' and table_name = 'events'
    and column_name in ('public_approved_by', 'public_approved_at', 'public_city_en', 'public_city_bg')), 4,
  'events has the four columns of the public sign-off');
select is(pg_temp.is_public((select main from ev)), false, 'a new event is not public');
select throws_ok(format('update public.events set public_approved_at = internal.now() where id = %L', (select main from ev)),
  '23514', null, 'a time of approval without the approver and the cities is refused by the table');

-- ---- who may ------------------------------------------------------------------------------------------------
create temp table personas (k text primary key) on commit drop;
insert into personas
select unnest(array['x-adult-member', 'u-s01', 'u-s02', 'u-s03', 'u-s05', 'u-s06', 'u-s07', 'u-s08', 'u-s09', 'u-s10', 'u-s11', 'u-s12',
  'u-advisor', 'u-officer', 'u-treasurer', 'u-member', 'u-parent', 'u-par1', 'u-p01', 'u-p02', 'u-p03', 'u-national-officer',
  'u-admin', 'x-expelled', 'x-senior', 'x-parent-unlinked', 'x-minor-unlinked', 'x-ch2-chairman', 'x-multi', 'x-nat-officer',
  'x-locked-pending', 'x-locked-suspended', 'x-locked-expelled']);
create temp table tried as select k, pg_temp.turn_on((select main from ev), k) as r from personas;
create temp table holders as select k from personas
 where internal.can_for(tests.uid(k), 'event.approve', '{"chapterId":"c0a00000-0000-4000-8000-000000000001"}');
select set_eq($$ select k from tried where r = 'ok' $$, $$ select k from holders $$, 'exactly the holders of event.approve for the chapter turn it on');
select set_has($$ select k from holders $$, $$ values ('u-s12'), ('u-advisor'), ('u-national-officer'), ('x-nat-officer'), ('u-admin') $$,
  'the Chairman of the chapter and the national holders are among them');
select is_empty($$ select k from tried where r <> 'ok' and r !~ '^(PT403|PT404) ' $$, 'everyone else is refused as not permitted or not found');
select is_empty($$ select t.k from tried t where t.k in ('x-ch2-chairman', 'u-officer', 'u-member', 'u-s01', 'u-parent') and t.r = 'ok' $$,
  'another chapter''s Chairman, officers without the permission, members and parents do not');
select ok(tests.throws_code('anon', 'select public.event_public_get(gen_random_uuid())', '42501')
          and tests.throws_code('anon', 'select public.event_public_set(gen_random_uuid(), true)', '42501'), 'anon cannot execute them');
select is(pg_temp.why('u-s12', 'select public.event_public_get(gen_random_uuid())'), 'PT404 dbCore.errors.notFound', 'an unknown event is not found');

-- ---- the state ----------------------------------------------------------------------------------------------
select is(pg_temp.state((select main from ev)) ->> 'isPublic', 'true', 'the state says it is public');
select is(pg_temp.state((select main from ev)) -> 'city', '{"en":"Sofia","bg":"София"}'::jsonb, 'with its city');
select ok(pg_temp.state((select main from ev)) -> 'approvedBy' ->> 'id' is not null, 'and who approved, for a caller who may change it');
select is((select jsonb_build_array(s -> 'canChange', s -> 'approvedBy', s -> 'blockers', s -> 'removedByEdit', s -> 'isPublic')
             from pg_temp.state((select main from ev), 'u-member') s), '[false, null, [], false, true]'::jsonb,
  'a member reads that it is public, cannot change it and is not told who approved');
select is(pg_temp.state((select other from ev)) -> 'chapterCity',
  (select internal.loc(city_en, city_bg) from public.chapters where id = 'c0a00000-0000-4000-8000-000000000001'),
  'the chapter''s city is offered to fill the form');
select is((select jsonb_build_array(s -> 'canChange', s -> 'blockers') from pg_temp.state((select other from ev)) s), '[true, []]'::jsonb,
  'nothing blocks a published public ceremony with both titles');

-- ---- audit ----------------------------------------------------------------------------------------------------
select is(pg_temp.audits((select main from ev)), 'approved', 'many turns with the same city write one audit row');
select is(pg_temp.why('u-s12', pg_temp.q((select main from ev), true, '{"en":"Plovdiv","bg":"Пловдив"}')), 'ok', 'the city can be changed');
select is(pg_temp.audits((select main from ev)), 'approved,approved', 'which is a new approval');
select is(pg_temp.why('u-s12', pg_temp.q((select main from ev), false, null)), 'ok', 'it can be taken down');
select is(pg_temp.why('u-s12', pg_temp.q((select main from ev), false, null)), 'ok', 'a second time changes nothing');
select is(pg_temp.audits((select main from ev)), 'approved,approved,withdrawn', 'withdrawing is audited once');
select is(pg_temp.state((select main from ev)) ->> 'removedByEdit', 'false', 'a withdrawal is not a removal by an edit');
select is(pg_temp.why('u-s12', pg_temp.q((select main from ev), true, '{"en":"Sofia","bg":"София"}', tests.uid('req-public'))), 'ok', 'with a request id');
select is(pg_temp.why('u-s12', pg_temp.q((select main from ev), true, '{"en":"Sofia","bg":"София"}', tests.uid('req-public'))), 'ok', 'the repeat answers the same');
select is(pg_temp.why('u-s12', pg_temp.q((select other from ev), true, '{"en":"Sofia","bg":"София"}', tests.uid('req-public'))),
  'PT409 dbCore.errors.requestIdReused', 'a request id is not reused for another event');
select is(pg_temp.audits((select main from ev)), 'approved,approved,withdrawn,approved', 'the repeat writes nothing');

-- ---- each condition on its own --------------------------------------------------------------------------------
select is(pg_temp.turn_on(pg_temp.mk('{}', false)), 'PT409 eventsPublicDb.errors.notPublished', 'a draft is refused');
create temp table c as select pg_temp.mk() as id;
select pg_temp.must(pg_temp.why('u-s12', format('select public.cancel_event(%L, ''off'')', id))) from c;
select is(pg_temp.turn_on((select id from c)), 'PT409 eventsPublicDb.errors.notPublished', 'a cancelled event is refused');
select is(pg_temp.turn_on(pg_temp.mk('{"kind":"closed_work"}')), 'PT409 eventsPublicDb.errors.notPublicCeremony', 'a closed work is refused');
select is(pg_temp.turn_on(pg_temp.mk('{"kind":"rehearsal"}')), 'PT409 eventsPublicDb.errors.notPublicCeremony', 'a rehearsal is refused');
select is(pg_temp.why('u-s12', pg_temp.q((select other from ev), true, '{"en":"","bg":"София"}')), 'PT422 eventsPublicDb.errors.invalidInput', 'no English city is refused');
select is(pg_temp.why('u-s12', pg_temp.q((select other from ev), true, '{"en":"Sofia","bg":"  "}')), 'PT422 eventsPublicDb.errors.invalidInput', 'no Bulgarian city is refused');
select is(pg_temp.why('u-s12', pg_temp.q((select other from ev), true, null)), 'PT422 eventsPublicDb.errors.invalidInput', 'no city at all is refused');
select is(pg_temp.why('u-s12', pg_temp.q((select other from ev), true, jsonb_build_object('en', repeat('a', 81), 'bg', 'София'))),
  'PT422 eventsPublicDb.errors.invalidInput', 'a city of 81 characters is refused');

-- ---- an event a member added ------------------------------------------------------------------------------------
create temp table m as select (tests.rows_as('u-member', format('select public.add_event(%L::jsonb) as e',
  pg_temp.inp('{"translations":{"bg":{"title":"Открита вечер","summary":"","description":""}}}'))) -> 0 -> 'e' ->> 'id')::uuid as id;
select is((select count(*)::int from public.public_events where id = (select id from m)), 0, 'an event a member added is absent');
select is(pg_temp.turn_on((select id from m)), 'PT409 eventsPublicDb.errors.titleMissing', 'a title in one language only is refused');
select pg_temp.must(pg_temp.upd((select id from m)));
select is((select count(*)::int from public.public_events where id = (select id from m)), 0, 'still absent with both titles');
select is(pg_temp.turn_on((select id from m)), 'ok', 'the Chairman approves it');
select is((select count(*)::int from public.public_events where id = (select id from m)), 1, 'and then it shows');

-- ---- what takes the sign-off away --------------------------------------------------------------------------------
-- One edit of an approved event: true when the sign-off is gone afterwards and the state says an edit removed it.
create function pg_temp.removes(over jsonb) returns boolean language plpgsql as $$
declare
  v_id uuid := pg_temp.mk();
  r text;
begin
  r := pg_temp.turn_on(v_id);
  if r <> 'ok' then
    raise exception 'turn on: %', r;
  end if;
  r := pg_temp.upd(v_id, over);
  if r <> 'ok' then
    raise exception 'update: %', r;
  end if;
  return not pg_temp.is_public(v_id) and (pg_temp.state(v_id) ->> 'removedByEdit')::boolean;
end $$;
select ok(pg_temp.removes('{"translations":{"en":{"title":"Another","summary":"s","description":"d"},"bg":{"title":"Инсталиране","summary":"с","description":"о"}}}'), 'the English title');
select ok(pg_temp.removes('{"translations":{"en":{"title":"Installation","summary":"s","description":"d"},"bg":{"title":"Друго","summary":"с","description":"о"}}}'), 'the Bulgarian title');
select ok(pg_temp.removes(jsonb_build_object('startsAt', pg_temp.iso('29 days'))), 'the start');
select ok(pg_temp.removes(jsonb_build_object('endsAt', pg_temp.iso('31 days'))), 'the end');
select ok(pg_temp.removes('{"kind":"closed_work"}'), 'the kind');

create temp table direct as select pg_temp.mk() as id;
select pg_temp.must(pg_temp.turn_on(id)) from direct;
update public.events set scope = 'national', chapter_id = null where id = (select id from direct);
select is(pg_temp.is_public((select id from direct)), false, 'a move to national scope');
select pg_temp.must(pg_temp.turn_on(id, 'x-nat-officer')) from direct;
update public.events set scope = 'chapter', chapter_id = 'c0a00000-0000-4000-8000-000000000002' where id = (select id from direct);
select is(pg_temp.is_public((select id from direct)), false, 'a move to another chapter');
select pg_temp.must(pg_temp.turn_on(id, 'x-nat-officer')) from direct;
update public.events set date_precision = 'month' where id = (select id from direct);
select is(pg_temp.is_public((select id from direct)), false, 'the precision of the date');
select pg_temp.must(pg_temp.turn_on(id, 'x-nat-officer')) from direct;
update public.events set obligatory_day = 'devotional' where id = (select id from direct);
select is(pg_temp.is_public((select id from direct)), false, 'the obligatory day, which the site shows');

-- what the site does not show keeps it, and so does cancelling
create temp table kept as select pg_temp.mk() as id;
select pg_temp.must(pg_temp.turn_on(id)) from kept;
select pg_temp.must(pg_temp.upd(id, '{"location":{"name":{"en":"Other hall","bg":"Друга зала"},"address":{"en":"1 Test St","bg":"ул. Тестова 1"},"online":false,"url":null},"capacity":20}')) from kept;
select is(pg_temp.is_public((select id from kept)), true, 'a new venue, address or capacity keeps the sign-off');
select pg_temp.must(pg_temp.why('u-s12', format('select public.cancel_event(%L, ''off'')', id))) from kept;
select is((select cancelled from public.public_events where id = (select id from kept)), true, 'cancelling keeps it, shown as cancelled');
select is(pg_temp.why('u-s12', pg_temp.q((select id from kept), false, null)), 'ok', 'a cancelled event can still be taken down');

-- ---- adults only ------------------------------------------------------------------------------------------------
create temp table a as select pg_temp.mk() as id;
select is(pg_temp.turn_on((select id from a), 'u-s01'), 'PT403 permission_denied', 'the Master Councillor cannot approve');
update public.member_private set birth_date = (clock_timestamp() - interval '17 years')::date
 where user_id in (tests.uid('u-s01'), tests.uid('u-s12'));
select is(pg_temp.turn_on((select id from a), 'u-s01'), 'PT403 permission_denied', 'nor a minor Master Councillor');
select is(pg_temp.turn_on((select id from a)), 'PT403 adult_only', 'a holder of event.approve who is a minor is refused');
select is(pg_temp.state((select id from a)) -> 'blockers', '["adultOnly"]'::jsonb, 'and the state says why');
update public.member_private set birth_date = null where user_id = tests.uid('u-s12');
select is(pg_temp.turn_on((select id from a)), 'PT403 adult_only', 'an approver of unknown age is refused');
select is(pg_temp.why('u-s12', pg_temp.q((select id from m), false, null)), 'ok', 'taking down needs no adult');

select * from finish();
rollback;
