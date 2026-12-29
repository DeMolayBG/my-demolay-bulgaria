-- Owner rule (2026-12-29): a member of chapter A cannot read chapter B's group chat. Pins
-- internal.chat_group_member / internal.chat_can_read (20260101970040) and the public read RPCs.
-- Personas: u-member (ch-1, a minor), u-p03 (ch-2; its office is ended below so it is a plain member),
-- u-parent (parent of u-member).
begin;
select plan(20);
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

update public.role_assignments set ended_at = internal.now() where user_id = tests.uid('u-p03') and ended_at is null;

create temp table ids (k text primary key, v uuid);
insert into ids values
  ('g1', (select c.id from public.conversations c join public.members m on m.chapter_id = c.chapter_id
           where c.kind = 'chapter_group' and m.user_id = tests.uid('u-member'))),
  ('g2', (select c.id from public.conversations c join public.members m on m.chapter_id = c.chapter_id
           where c.kind = 'chapter_group' and m.user_id = tests.uid('u-p03')));
create function pg_temp.id(k text) returns uuid language sql as $$ select v from ids where ids.k = $1 $$;

select ok(pg_temp.id('g1') is not null and pg_temp.id('g2') is not null and pg_temp.id('g1') <> pg_temp.id('g2'),
  'the two members sit in two different chapter groups');

select pg_temp.call(p, 'public.chat_ack_notice()') from unnest(array['u-member', 'u-p03']) p;
select is(pg_temp.err('u-p03', format('select public.send_message(%L, %L)', pg_temp.id('g2'), 'Only for chapter B')), 'no error',
  'a chapter-B member writes in the own group');
select is(pg_temp.err('u-member', format('select public.send_message(%L, %L)', pg_temp.id('g1'), 'Only for chapter A')), 'no error',
  'a chapter-A member writes in the own group');

-- the rule itself
select ok(internal.chat_can_read(pg_temp.id('g1'), tests.uid('u-member')), 'a chapter-A member reads the own group');
select ok(not internal.chat_can_read(pg_temp.id('g2'), tests.uid('u-member')), 'a chapter-A member cannot read chapter B''s group');
select ok(internal.chat_can_read(pg_temp.id('g2'), tests.uid('u-p03')), 'a chapter-B member reads the own group');
select ok(not internal.chat_can_read(pg_temp.id('g1'), tests.uid('u-p03')), 'a chapter-B member cannot read chapter A''s group');
select ok(not internal.chat_can_read(pg_temp.id('g1'), tests.uid('u-parent')), 'a parent cannot read the child''s chapter group');
select ok(not internal.chat_can_read(pg_temp.id('g2'), tests.uid('u-parent')), 'a parent cannot read another chapter group');

-- the public read RPCs
select is(pg_temp.err('u-member', format('select public.get_conversation(%L)', pg_temp.id('g1'))), 'no error',
  'get_conversation: a chapter-A member opens the own group');
select is((pg_temp.call('u-member', format('public.get_conversation(%L)', pg_temp.id('g1'))) -> 'messages') @> '[{"body":"Only for chapter A"}]'::jsonb,
  true, 'get_conversation: the own group''s message is there');
select is(pg_temp.err('u-member', format('select public.get_conversation(%L)', pg_temp.id('g2'))), 'PT404|chatDb.errors.notFound',
  'get_conversation: a chapter-A member is refused chapter B''s group');
select is(pg_temp.err('u-member', format('select public.group_members(%L)', pg_temp.id('g2'))), 'PT404|chatDb.errors.notFound',
  'group_members: a chapter-A member is refused chapter B''s member list');
select is(pg_temp.err('u-member', format('select public.send_message(%L, %L)', pg_temp.id('g2'), 'Let me in')), 'PT404|chatDb.errors.notFound',
  'send_message: a chapter-A member cannot write into chapter B''s group');
select ok(not (pg_temp.call('u-member', 'public.list_conversations()') @> pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('id', pg_temp.id('g2')))),
  'list_conversations: chapter B''s group is not listed for a chapter-A member');
select ok(pg_temp.call('u-member', 'public.list_conversations()') @> pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('id', pg_temp.id('g1'))),
  'list_conversations: the own group is listed');
select is(pg_temp.err('u-p03', format('select public.get_conversation(%L)', pg_temp.id('g1'))), 'PT404|chatDb.errors.notFound',
  'get_conversation: a chapter-B member is refused chapter A''s group');
select is(pg_temp.err('u-parent', format('select public.get_conversation(%L)', pg_temp.id('g1'))), 'PT404|chatDb.errors.notFound',
  'get_conversation: a parent is refused the child''s chapter group');
select is(pg_temp.err('u-parent', format('select public.get_conversation(%L)', pg_temp.id('g2'))), 'PT404|chatDb.errors.notFound',
  'get_conversation: a parent is refused another chapter group');
select ok(not (pg_temp.call('u-parent', 'public.list_conversations()') @> pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('kind', 'chapter_group'))),
  'list_conversations: a parent has no chapter group');

select * from finish();
rollback;
