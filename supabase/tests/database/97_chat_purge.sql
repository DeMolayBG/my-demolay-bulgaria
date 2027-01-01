-- M2h.1 (hardening 2026-12-29): the 48-month purge. Batches; a message at 47 months stays; an open report holds a
-- conversation's old messages until it closes; the guard refuses a delete or a body edit outside the purge (and
-- after it, in the same transaction); a second run deletes nothing; an erased member's messages stay with a null
-- sender; empty old direct conversations, old closed reports and ended mutes go too.
begin;
select plan(20);
select tests.set_now('2031-01-01 09:00:00+00');  -- cutoff: 2027-01-01

create function pg_temp.conv(k text, a text, b text, at timestamptz) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.conversations (kind, direct_key, created_by, created_at)
  values ('direct', 'purge:' || k, tests.uid(a), at) returning id into v;
  insert into public.conversation_participants (conversation_id, user_id, joined_at) values (v, tests.uid(a), at), (v, tests.uid(b), at);
  return v;
end $$;
create function pg_temp.msg(c uuid, p text, body text, at timestamptz) returns bigint language sql as $$
  insert into public.messages (conversation_id, sender_id, body, created_at) values (c, tests.uid(p), body, at) returning id
$$;
create temp table ids (k text primary key, v text);
insert into ids values
  ('old',   pg_temp.conv('old', 'u-member', 'u-s05', '2026-11-01')),
  ('rep',   pg_temp.conv('rep', 'u-member', 'u-advisor', '2026-11-01')),
  ('empty', pg_temp.conv('empty', 'u-s05', 'u-advisor', '2026-10-01'));
create function pg_temp.id(k text) returns text language sql as $$ select v from ids where ids.k = $1 $$;
create function pg_temp.c(k text) returns uuid language sql as $$ select v::uuid from ids where ids.k = $1 $$;
select pg_temp.msg(pg_temp.c('old'), 'u-member', 'Old one', '2026-11-02');
select pg_temp.msg(pg_temp.c('old'), 'u-s05', 'Old two', '2026-11-02');
select pg_temp.msg(pg_temp.c('old'), 'u-member', 'Old three', '2026-11-03');
insert into ids values ('keep', pg_temp.msg(pg_temp.c('old'), 'u-s05', 'Forty-seven months', '2027-02-15'));
select pg_temp.msg(pg_temp.c('rep'), 'u-member', 'Reported old', '2026-11-03');
select pg_temp.msg(pg_temp.c('empty'), 'u-s05', 'Only old', '2026-10-02');
insert into public.message_reports (id, conversation_id, reporter_id, reason, status, created_at)
values ('00000000-0000-4000-8000-000000985001', pg_temp.c('rep'), tests.uid('u-member'), 'abuse', 'open', '2026-11-04');
insert into public.message_reports (conversation_id, reporter_id, reason, status, created_at, closed_by, closed_at, outcome)
values (pg_temp.c('old'), tests.uid('u-s05'), 'spam', 'closed', '2026-09-01', tests.uid('u-admin'), '2026-09-02', 'no_action'),
       (pg_temp.c('old'), tests.uid('u-s05'), 'other', 'closed', '2030-09-01', tests.uid('u-admin'), '2030-09-02', 'no_action');
insert into public.group_mutes (conversation_id, user_id, muted_by, reason, muted_until, lifted_at)
select c.id, tests.uid('u-s05'), tests.uid('u-advisor'), 'spam', '2030-12-31', '2030-12-30'
  from public.conversations c join public.chapters ch on ch.id = c.chapter_id where c.kind = 'chapter_group' and ch.slug = 'sveta-sofia';

-- an erased member: a synthetic pending account whose message stays with a null sender
insert into auth.users (id, email) values (tests.uid('e-erased-985'), 'e-erased-985@example.org');
insert into public.members (user_id, username, first_name_en, first_name_bg, last_name_en, last_name_bg, display_name_en, display_name_bg,
                            member_type, status, chapter_id, is_fictional, language)
values (tests.uid('e-erased-985'), 'e-erased-985', 'Gone', 'Няма', 'Person', 'Лице', 'Gone Person', 'Няма Лице', 'active', 'pending',
        (select chapter_id from public.members where user_id = tests.uid('u-member')), true, 'en');
insert into ids values ('erased', pg_temp.msg(pg_temp.c('old'), 'e-erased-985', 'From someone erased', '2027-03-01'));

-- the guard
select throws_ok(format('delete from public.messages where id = %s', pg_temp.id('keep')), 'PT403', 'chatDb.errors.forbidden', 'a delete outside the purge is refused');
select throws_ok(format('update public.messages set body = %L where id = %s', 'Edited', pg_temp.id('keep')), 'PT403', 'chatDb.errors.forbidden', 'a body edit is refused');
select lives_ok(format('update public.messages set hidden_at = %L, hidden_by = %L, hidden_reason = %L where id = %s',
  '2030-01-01', tests.uid('u-admin'), 'spam', pg_temp.id('keep')), 'only the hide columns may change');

-- the erasure
select internal.erase_pending_member(tests.uid('e-erased-985'));
select is((select sender_id from public.messages where id = pg_temp.id('erased')::bigint), null, 'an erased member''s message stays, with a null sender');
select is((select body from public.messages where id = pg_temp.id('erased')::bigint), 'From someone erased', 'and its text');

-- the purge, in batches
select is(internal.messages_purge(2), 2, 'a batch deletes at most its limit');
select throws_ok(format('delete from public.messages where id = %s', pg_temp.id('keep')), 'PT403', 'chatDb.errors.forbidden', 'the purge flag does not outlive the purge');
select is(internal.messages_purge(), 2, 'the next run takes the rest');
select is(internal.messages_purge(), 0, 'a second run deletes nothing');
select is((select array_agg(body order by id) from public.messages where conversation_id = pg_temp.c('old')),
  array['Forty-seven months', 'From someone erased'], 'the messages younger than 48 months stay');
select is((select count(*)::int from public.messages where conversation_id = pg_temp.c('rep')), 1, 'a conversation with an open report keeps its old messages');
select is((select count(*)::int from public.conversations where id = pg_temp.c('empty')), 0, 'an old direct conversation left empty is removed');
select is((select count(*)::int from public.conversations where id = pg_temp.c('rep')), 1, 'one with an open report is not');
select is((select count(*)::int from public.message_reports where conversation_id = pg_temp.c('old')), 1, 'a report closed more than 48 months ago is removed, a recent one stays');
select is((select count(*)::int from public.group_mutes where user_id = tests.uid('u-s05')), 0, 'a lifted mute is removed');

-- the report closes: the next run takes the held messages
update public.message_reports set status = 'closed', closed_by = tests.uid('u-admin'), closed_at = '2030-12-31', outcome = 'no_action'
 where id = '00000000-0000-4000-8000-000000985001';
select is(internal.messages_purge(), 1, 'after the report is closed, the held message goes');
select is((select count(*)::int from public.messages where conversation_id = pg_temp.c('rep')), 0, 'the conversation''s old messages are gone');
select is((select count(*)::int from public.conversations where id = pg_temp.c('rep')), 0, 'the emptied conversation is removed in the same run');
select is((select count(*)::int from public.message_reports where id = '00000000-0000-4000-8000-000000985001'), 0, 'and its report with it (nothing is left to read)');
select is(internal.messages_purge(), 0, 'the run after that deletes nothing');

select * from finish();
rollback;
