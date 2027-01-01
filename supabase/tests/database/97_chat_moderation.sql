-- M2h.1 (hardening 2026-12-29): groups and their moderation. One group per chapter (a new chapter gets one) and
-- one national group; derived membership; hide and unhide (audited, the sender told, the body kept for the
-- moderators); a direct conversation is never moderated; mute stops sends, expires and can be lifted, and never
-- targets the moderator or a system administrator.
-- Personas: u-member (ch-1), u-s05 (ch-1), u-advisor (ch-1 Chairman), u-treasurer (ch-1 advisor), x-ch2-chairman
-- (ch-2 Chairman), u-parent (parent, ch-1), u-s10 (ch-1, suspended), u-p01 (ch-2), u-admin (system administrator).
begin;
select plan(42);
select tests.set_now('2026-12-24 09:00:00+00');

create function pg_temp.err(p text, q text) returns text language plpgsql as $$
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
create function pg_temp.call(p text, q text) returns jsonb language sql as $$
  select tests.rows_as(p, 'select ' || q || ' as r') -> 0 -> 'r'
$$;
create temp table audit_mark as select coalesce(max(seq), 0) as seq from public.audit_log;
create function pg_temp.audit_since(a text) returns int language sql as $$
  select count(*)::int from public.audit_log l where l.seq > (select seq from audit_mark) and l.action = a
$$;

select pg_temp.call(p, 'public.chat_ack_notice()') from unnest(array['u-member', 'u-s05', 'u-advisor', 'u-treasurer', 'x-ch2-chairman',
  'u-admin', 'u-p01']) p;
create temp table ids (k text primary key, v text);
insert into ids values
  ('g1', (select c.id::text from public.conversations c join public.chapters ch on ch.id = c.chapter_id where c.kind = 'chapter_group' and ch.slug = 'sveta-sofia')),
  ('g2', (select c.id::text from public.conversations c join public.chapters ch on ch.id = c.chapter_id where c.kind = 'chapter_group' and ch.slug = 'kapitan-petko-voyvoda')),
  ('nat', (select id::text from public.conversations where kind = 'national_group')),
  ('direct', pg_temp.call('u-member', format('public.start_direct(%L)', tests.uid('u-advisor'))) ->> 'id');
create function pg_temp.id(k text) returns text language sql as $$ select v from ids where ids.k = $1 $$;
create function pg_temp.msg(p text, k text, body text) returns text language sql as $$
  select pg_temp.call(p, format('public.send_message(%L, %L)', pg_temp.id(k), body)) ->> 'id'
$$;
create function pg_temp.in_group(p text, k text) returns boolean language sql as $$
  select pg_temp.err(p, format('select public.get_conversation(%L)', pg_temp.id(k))) = 'no error'
$$;

-- one group per chapter, and a new chapter gets one
select is((select count(*)::int from public.conversations where kind = 'national_group'), 1, 'exactly one national group');
select is_empty($$ select c.id from public.chapters c where c.kind = 'chapter'
  and (select count(*) from public.conversations g where g.kind = 'chapter_group' and g.chapter_id = c.id) <> 1 $$,
  'every chapter has exactly one group');
select is((select count(*)::int from public.conversations g join public.chapters c on c.id = g.chapter_id where c.kind <> 'chapter'), 0,
  'the registry placeholders have no group');
insert into public.chapters (slug, name_en, name_bg, city_en, city_bg, is_fictional)
values ('test-chapter-985', 'Test Chapter', 'Тестова обител', 'Test City', 'Тестов град', true);
select is((select count(*)::int from public.conversations g join public.chapters c on c.id = g.chapter_id
            where g.kind = 'chapter_group' and c.slug = 'test-chapter-985'), 1, 'a new chapter gets its group at once');

-- derived membership
select ok(pg_temp.in_group('u-member', 'g1'), 'a member reads the own chapter group');
select ok(pg_temp.in_group('u-advisor', 'g1'), 'the Chairman is in it');
select ok(pg_temp.in_group('u-treasurer', 'g1'), 'an advisor of the chapter is in it');
select ok(not pg_temp.in_group('u-parent', 'g1'), 'a parent is not');
select ok(not pg_temp.in_group('u-p01', 'g1'), 'a member of another chapter is not');
select is(pg_temp.err('u-s10', format('select public.get_conversation(%L)', pg_temp.id('g1'))), 'PT403|dbCore.errors.forbidden', 'a suspended member is in nothing');
select ok(not pg_temp.in_group('u-parent', 'nat'), 'a parent is not in the national group');
select ok(pg_temp.in_group('u-p01', 'nat'), 'every member is in the national group');
select ok((select bool_and(x -> 'person' ->> 'id' <> tests.uid('u-parent')::text) from jsonb_array_elements(pg_temp.call('u-member', format('public.group_members(%L)', pg_temp.id('g1')))) x),
  '"who is here" lists no parent');
select ok(pg_temp.call('u-member', format('public.group_members(%L)', pg_temp.id('g1'))) @> format('[{"person":{"id":"%s"},"role":"chairman"}]', tests.uid('u-advisor'))::jsonb,
  'and labels the Chairman');

-- a group message is readable by every member
insert into ids values ('m1', pg_temp.msg('u-member', 'g1', 'Group hello'));
select is((select x ->> 'body' from jsonb_array_elements(pg_temp.call('u-s05', format('public.get_conversation(%L)', pg_temp.id('g1'))) -> 'messages') x
            where x ->> 'id' = pg_temp.id('m1')), 'Group hello', 'another member reads the group message');

-- hide
select is(pg_temp.err('u-advisor', format('select public.hide_message(%s, %L)', pg_temp.id('m1'), 'rude')), 'PT422|chatDb.errors.invalidInput', 'an unknown reason is refused');
select is(pg_temp.err('u-member', format('select public.hide_message(%s, %L)', pg_temp.id('m1'), 'spam')), 'PT403|chatDb.errors.forbidden', 'a member cannot hide');
select is(pg_temp.call('u-advisor', format('public.hide_message(%s, %L)', pg_temp.id('m1'), 'spam')) ->> 'hidden', 'true', 'the Chairman hides it');
select is(pg_temp.audit_since('chat.message_hidden'), 1, 'one audit row');
select is((select l.metadata::text ~ 'Group hello' from public.audit_log l where l.seq > (select seq from audit_mark) and l.action = 'chat.message_hidden'), false, 'without the body');
select ok(tests.notified(tests.uid('u-member'), 'chatDb.notifications.messageHidden'), 'the sender is told');
select is((select x from jsonb_array_elements(pg_temp.call('u-s05', format('public.get_conversation(%L)', pg_temp.id('g1'))) -> 'messages') x
            where x ->> 'id' = pg_temp.id('m1')) - 'createdAt' - 'conversationId' - 'id',
  '{"body": null, "mine": false, "hidden": true, "sender": null, "hiddenReason": null}'::jsonb, 'another member gets the marker only');
select is((select x ->> 'body' from jsonb_array_elements(pg_temp.call('u-member', format('public.get_conversation(%L)', pg_temp.id('g1'))) -> 'messages') x
            where x ->> 'id' = pg_temp.id('m1')), 'Group hello', 'the sender still sees the own text');
select is((select x ->> 'hiddenReason' from jsonb_array_elements(pg_temp.call('u-advisor', format('public.get_conversation(%L)', pg_temp.id('g1'))) -> 'messages') x
            where x ->> 'id' = pg_temp.id('m1')), 'spam', 'the moderator sees it with the reason');
select is((select x ->> 'preview' from jsonb_array_elements(pg_temp.call('u-s05', 'public.list_conversations()')) x where x ->> 'id' = pg_temp.id('g1')),
  null, 'the conversation preview never shows a hidden body');
select is(pg_temp.err('x-ch2-chairman', format('select public.hide_message(%s, %L)', pg_temp.id('m1'), 'spam')), 'PT404|chatDb.errors.notFound', 'another chapter''s Chairman cannot reach it');
insert into ids values ('n1', pg_temp.msg('u-member', 'nat', 'National hello'));
select is(pg_temp.err('u-advisor', format('select public.hide_message(%s, %L)', pg_temp.id('n1'), 'spam')), 'PT403|chatDb.errors.forbidden', 'a Chairman does not moderate the national group');
select is(pg_temp.call('u-admin', format('public.hide_message(%s, %L)', pg_temp.id('n1'), 'other')) ->> 'hidden', 'true', 'a system administrator hides in the national group');
insert into ids values ('m2', pg_temp.msg('u-p01', 'g2', 'Chapter two line'));
select is(pg_temp.call('u-admin', format('public.hide_message(%s, %L)', pg_temp.id('m2'), 'abuse')) ->> 'hidden', 'true', 'and in any chapter group');
insert into ids values ('d1', pg_temp.msg('u-member', 'direct', 'A private line'));
select is(pg_temp.err('u-advisor', format('select public.hide_message(%s, %L)', pg_temp.id('d1'), 'spam')), 'PT403|chatDb.errors.directNotModerated',
  'a direct conversation is never moderated, even by a Chairman who takes part in it');
select is(pg_temp.err('u-advisor', format('select public.mute_member(%L, %L, 1, %L)', pg_temp.id('direct'), tests.uid('u-member'), 'spam')),
  'PT403|chatDb.errors.directNotModerated', 'nor is anyone muted in one');

-- unhide
select is(pg_temp.call('u-advisor', format('public.unhide_message(%s)', pg_temp.id('m1'))) ->> 'hidden', 'false', 'the Chairman shows it again');
select is(pg_temp.audit_since('chat.message_unhidden'), 1, 'which is audited');

-- mute
select is(pg_temp.err('u-advisor', format('select public.mute_member(%L, %L, 0, %L)', pg_temp.id('g1'), tests.uid('u-member'), 'spam')), 'PT422|chatDb.errors.invalidInput', 'zero hours is refused');
select is(pg_temp.err('u-advisor', format('select public.mute_member(%L, %L, 1, %L)', pg_temp.id('g1'), tests.uid('u-advisor'), 'spam')), 'PT403|chatDb.errors.forbidden', 'the moderator cannot mute himself');
select is(pg_temp.err('u-advisor', format('select public.mute_member(%L, %L, 1, %L)', pg_temp.id('g1'), tests.uid('u-p01'), 'spam')), 'PT403|chatDb.errors.forbidden', 'nor someone outside the group');
select pg_temp.call('u-advisor', format('public.mute_member(%L, %L, 2, %L)', pg_temp.id('g1'), tests.uid('u-member'), 'spam'));
select is(pg_temp.audit_since('chat.member_muted'), 1, 'a mute is audited');
select is(pg_temp.err('u-member', format('select public.send_message(%L, %L)', pg_temp.id('g1'), 'x')), 'PT403|chatDb.errors.muted', 'a muted member cannot send to the group');
select tests.set_now('2026-12-24 11:30:00+00');
select is(pg_temp.err('u-member', format('select public.send_message(%L, %L)', pg_temp.id('g1'), 'Back again')), 'no error', 'the mute expires');
select pg_temp.call('u-advisor', format('public.mute_member(%L, %L, 24, %L)', pg_temp.id('g1'), tests.uid('u-member'), 'spam'));
select pg_temp.call('u-advisor', format('public.unmute_member(%L, %L)', pg_temp.id('g1'), tests.uid('u-member')));
select is(pg_temp.err('u-member', format('select public.send_message(%L, %L)', pg_temp.id('g1'), 'Lifted')), 'no error', 'a lifted mute stops nothing');
select is(pg_temp.audit_since('chat.member_unmuted'), 1, 'lifting is audited');

select is(internal.audit_verify(), null, 'the audit chain is intact');

select * from finish();
rollback;
