-- Owner follow-ups 2026-12-28, item 3: the kind of an event (public ceremony, closed work, rehearsal).
begin;
select plan(23);
select tests.set_now('2026-06-01T09:00:00Z');

create function pg_temp.inp(over jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object(
    'translations', jsonb_build_object('en', jsonb_build_object('title', 'Initiation', 'summary', 's', 'description', 'd'),
                                       'bg', jsonb_build_object('title', 'Посвещение', 'summary', 'с', 'description', 'о')),
    'scope', 'chapter', 'chapterId', 'c0a00000-0000-4000-8000-000000000001', 'category', 'ceremony',
    'startsAt', '2026-07-01T15:00:00.000Z', 'endsAt', '2026-07-01T17:00:00.000Z',
    'location', jsonb_build_object('name', jsonb_build_object('en', 'Hall', 'bg', 'Зала'), 'address', jsonb_build_object('en', '', 'bg', ''), 'online', false, 'url', null),
    'capacity', null, 'registrationDeadline', null, 'participantVisibility', 'members') || over
$$;
create function pg_temp.create(p text, over jsonb default '{}') returns jsonb language sql as $$
  select tests.rows_as(p, format('select public.create_event(%L::jsonb, true) as e', pg_temp.inp(over))) -> 0 -> 'e'
$$;
create function pg_temp.upd(p text, id text, over jsonb default '{}') returns jsonb language sql as $$
  select tests.rows_as(p, format('select public.update_event(%L, %L::jsonb) as e', id, pg_temp.inp(over))) -> 0 -> 'e'
$$;

-- ---- the column ----------------------------------------------------------------------------------------
select col_not_null('public', 'events', 'kind', 'every event has a kind');
select col_default_is('public', 'events', 'kind', 'closed_work', 'an insert that names no kind is a closed work (the safe default)');
select is((select count(*)::int from public.events where kind not in ('public_ceremony', 'closed_work', 'rehearsal')), 0, 'every stored event has one of the three kinds');
select throws_ok($$ update public.events set kind = 'party' where id = (select id from public.events limit 1) $$, '23514', null, 'a fourth kind is refused by the table');

-- ---- create_event ----------------------------------------------------------------------------------------
create temp table ev as
  select (pg_temp.create('u-s12', '{"kind":"public_ceremony"}') ->> 'id') as pub,
         (pg_temp.create('u-s12', '{"kind":"rehearsal"}') ->> 'id') as reh,
         (pg_temp.create('u-s12') ->> 'id') as nokind;
select is((select kind from public.events where id = (select pub::uuid from ev)), 'public_ceremony', 'create_event stores a public ceremony');
select is((select kind from public.events where id = (select reh::uuid from ev)), 'rehearsal', 'create_event stores a rehearsal');
select is((select kind from public.events where id = (select nokind::uuid from ev)), 'closed_work', 'create_event with no kind stores a closed work');
select ok(tests.throws_code('u-s12', format('select public.create_event(%L::jsonb)', pg_temp.inp('{"kind":"party"}')), 'PT422'), 'an unknown kind is refused');
select ok(tests.throws_code('u-s12', format('select public.create_event(%L::jsonb)', pg_temp.inp('{"kind":3}')), 'PT422'), 'a kind that is not a string is refused');

-- ---- event_json ----------------------------------------------------------------------------------------
select is(tests.rows_as('u-member', format('select public.get_event(%L) as e', (select pub from ev))) -> 0 -> 'e' ->> 'kind', 'public_ceremony',
  'a member reads the kind of the event');

-- ---- update_event --------------------------------------------------------------------------------------
select is(pg_temp.upd('u-s12', (select pub from ev), '{"kind":"closed_work"}') ->> 'kind', 'closed_work', 'update_event changes the kind');
select is(pg_temp.upd('u-s12', (select pub from ev)) ->> 'kind', 'closed_work', 'update_event with no kind keeps the stored one');
select ok((select (a.metadata -> 'fields') ? 'kind' from public.audit_log a
            where a.action = 'event.updated' and a.entity_id = (select pub from ev) order by a.seq limit 1),
  'the audit row lists the kind among the changed fields');
select ok(tests.throws_code('u-s12', format('select public.update_event(%L, %L::jsonb)', (select pub from ev), pg_temp.inp('{"kind":"party"}')), 'PT422'),
  'update_event refuses an unknown kind');

-- ---- add_event (a member adds an event) ----------------------------------------------------------------
select is(tests.rows_as('u-member', format('select public.add_event(%L::jsonb) as e',
            pg_temp.inp('{"kind":"public_ceremony","category":"social"}'))) -> 0 -> 'e' ->> 'kind', 'public_ceremony', 'add_event stores the kind the member chose');
select is(tests.rows_as('u-s05', format('select public.add_event(%L::jsonb) as e',
            pg_temp.inp('{"category":"social"}'))) -> 0 -> 'e' ->> 'kind', 'closed_work', 'add_event with no kind stores a closed work');

-- ---- the revision moves with the kind ------------------------------------------------------------------
create temp table rev as select revision as r from public.events where id = (select reh::uuid from ev);
create temp table upd_reh as select pg_temp.upd('u-s12', (select reh from ev), '{"kind":"closed_work"}') as e;
select is((select revision from public.events where id = (select reh::uuid from ev)), (select r + 1 from rev), 'a change of kind moves the revision');

-- ---- visibility: event visibility and ritual material are separate rules (owner 2026-12-28) ----------
-- Parents see every event of their chapter, closed works and rehearsals included, but no longer read ritual material
-- (the library). Every other holder of event.read still holds ritual.read at the same scope.
select is((select count(*)::int from (
            select role, scope_level, national_only, linked from app.role_grants where permission = 'event.read'
            except select role, scope_level, national_only, linked from app.role_grants where permission = 'ritual.read') x), 0,
  'every role that reads events reads rituals at the same scope');
select is((select count(*)::int from (
            select member_type, scope_level, linked from app.member_type_grants where permission = 'event.read' and member_type <> 'parent'
            except select member_type, scope_level, linked from app.member_type_grants where permission = 'ritual.read') x), 0,
  'every member type but parents that reads events reads rituals at the same scope');
select ok(exists (select 1 from app.member_type_grants where member_type = 'parent' and permission = 'event.read')
          and not exists (select 1 from app.member_type_grants where member_type = 'parent' and permission = 'ritual.read'),
  'parents read events but not ritual material');
create temp table ev2 as select (pg_temp.create('u-s12', '{"kind":"rehearsal"}') ->> 'id') as reh;
select is(tests.rows_as('u-par1', format('select public.get_event(%L) as e', (select nokind from ev))) -> 0 -> 'e' ->> 'kind', 'closed_work',
  'a parent opens a closed work');
select is(tests.rows_as('u-par1', format('select public.get_event(%L) as e', (select reh from ev2))) -> 0 -> 'e' ->> 'kind', 'rehearsal',
  'and a rehearsal');
select is((select count(*)::int from jsonb_array_elements(tests.rows_as('u-par1', $q$ select public.list_events('{"month":"2026-07"}') as l $q$) -> 0 -> 'l' -> 'items') i
            where i ->> 'id' in ((select pub from ev), (select nokind from ev), (select reh from ev2))), 3,
  'the parent''s list has the public ceremony, the closed work and the rehearsal');

select * from finish();
rollback;
