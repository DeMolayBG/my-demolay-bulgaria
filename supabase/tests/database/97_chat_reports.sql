-- M2h.1: reports and the audited read, group membership, moderation (hide, mute) and the 48-month purge.
begin;
select plan(41);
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

select pg_temp.call(p, 'public.chat_ack_notice()') from unnest(array['u-member', 'u-advisor', 'u-s05', 'x-ch2-chairman', 'u-admin', 'u-national-officer', 'x-senior']) p;
create temp table ids (k text primary key, v text);
insert into ids values
  ('direct', pg_temp.call('u-member', format('public.start_direct(%L)', tests.uid('u-advisor'))) ->> 'id'),
  ('g1', (select c.id::text from public.conversations c join public.chapters ch on ch.id = c.chapter_id where c.kind = 'chapter_group' and ch.slug = 'sveta-sofia')),
  ('g2', (select c.id::text from public.conversations c join public.chapters ch on ch.id = c.chapter_id where c.kind = 'chapter_group' and ch.slug = 'kapitan-petko-voyvoda')),
  ('nat', (select id::text from public.conversations where kind = 'national_group'));
create function pg_temp.id(k text) returns text language sql as $$ select v from ids where ids.k = $1 $$;
select pg_temp.call('u-member', format('public.send_message(%L, %L)', pg_temp.id('direct'), 'A private line'));
select pg_temp.call('u-advisor', format('public.send_message(%L, %L)', pg_temp.id('direct'), 'A reply'));

-- before any report: nobody but the participants reads it
select is(pg_temp.err('u-admin', format('select public.report_read_conversation(%L)', gen_random_uuid())), 'PT404|chatDb.errors.notFound', 'no report, no read');
select is(pg_temp.err('u-advisor', 'select public.reports_list()'), 'PT403|chatDb.errors.forbidden', 'a Chairman is not a reviewer');
select is(pg_temp.err('u-s05', format('select public.report_conversation(%L, null, %L)', pg_temp.id('direct'), 'abuse')), 'PT404|chatDb.errors.notFound', 'a non-participant cannot report the conversation');

-- the report
insert into ids values ('report', pg_temp.call('u-member', format('public.report_conversation(%L, null, %L, %L)', pg_temp.id('direct'), 'inappropriate_adult', 'Please look')) ->> 'id');
select is(pg_temp.audit_since('chat.conversation_reported'), 1, 'the report is audited once');
select is((select l.metadata::text from public.audit_log l where l.seq > (select seq from audit_mark) and l.action = 'chat.conversation_reported') ~ '(private line|reply|Please look)', false, 'the audit row holds no text');
select ok(tests.notified(tests.uid('u-admin'), 'chatDb.notifications.reportOpened'), 'the system administrator is notified in-app');
select is((select count(*)::int from public.email_outbox o where o.user_id = tests.uid('u-admin') and o.key = 'chatDb.notifications.reportOpened'), 1, 'and by e-mail, once');
select ok(not tests.notified(tests.uid('u-national-officer'), 'chatDb.notifications.reportOpened'), 'nobody else is notified');
select is((select o.params::text from public.email_outbox o where o.user_id = tests.uid('u-admin') and o.key = 'chatDb.notifications.reportOpened') ~ '(private|reply|Please)', false, 'the e-mail holds no text');
select is(pg_temp.call('u-member', format('public.get_conversation(%L)', pg_temp.id('direct'))) ->> 'reportedByMe', 'true', 'the reporter sees "Reported"');
select is(pg_temp.call('u-advisor', format('public.get_conversation(%L)', pg_temp.id('direct'))) ->> 'reportedByMe', 'false', 'the other participant does not');

-- the audited read
select is(jsonb_array_length(pg_temp.call('u-admin', format('public.report_read_conversation(%L)', pg_temp.id('report'))) -> 'messages'), 2, 'the administrator reads the whole conversation');
select pg_temp.call('u-admin', format('public.report_read_conversation(%L)', pg_temp.id('report')));
select is(pg_temp.audit_since('chat.report_read'), 2, 'each read writes exactly one audit row');
select is((select bool_and(l.metadata::text !~ '(private|reply)') from public.audit_log l where l.seq > (select seq from audit_mark) and l.action = 'chat.report_read'), true, 'the read audit holds no body');
select is(pg_temp.err('u-advisor', format('select public.report_read_conversation(%L)', pg_temp.id('report'))), 'PT403|chatDb.errors.forbidden', 'a participant cannot use the audited read');
select is(pg_temp.err('u-national-officer', format('select public.report_read_conversation(%L)', pg_temp.id('report'))), 'PT403|chatDb.errors.forbidden', 'nor a national officer');

-- three open reports at most
select pg_temp.call('u-member', format('public.report_conversation(%L, null, %L)', pg_temp.id('direct'), 'spam'));
select pg_temp.call('u-member', format('public.report_conversation(%L, null, %L)', pg_temp.id('direct'), 'other'));
select is(pg_temp.err('u-member', format('select public.report_conversation(%L, null, %L)', pg_temp.id('direct'), 'abuse')), 'PT409|chatDb.errors.tooManyReports', 'a fourth open report is refused');

-- closing
select is(pg_temp.call('u-admin', format('public.report_close(%L, %L)', pg_temp.id('report'), 'warned')) ->> 'status', 'closed', 'the administrator closes the report');
select is(pg_temp.audit_since('chat.report_closed'), 1, 'closing is audited');
select ok(tests.notified(tests.uid('u-member'), 'chatDb.notifications.reportClosed'), 'the reporter is told it was handled');
select is(pg_temp.err('u-admin', format('select public.report_close(%L, %L)', pg_temp.id('report'), 'warned')), 'PT409|chatDb.errors.reportNotOpen', 'a closed report cannot close again');
select tests.set_now('2027-02-01 09:00:00+00');
select is(pg_temp.err('u-admin', format('select public.report_read_conversation(%L)', pg_temp.id('report'))), 'PT403|chatDb.errors.reportClosedTooLong', 'thirty days after closing the report is no longer readable');
select tests.set_now('2026-12-24 09:00:00+00');

-- groups: derived membership
select ok(pg_temp.call('u-member', 'public.list_conversations()') @> format('[{"id":"%s"}]', pg_temp.id('g1'))::jsonb, 'a member is in the own chapter group');
select ok(pg_temp.call('u-member', 'public.list_conversations()') @> format('[{"id":"%s"}]', pg_temp.id('nat'))::jsonb, 'and in the national group');
select ok(not (pg_temp.call('u-member', 'public.list_conversations()') @> format('[{"id":"%s"}]', pg_temp.id('g2'))::jsonb), 'not in another chapter''s group');
select is(pg_temp.err('u-parent', format('select public.get_conversation(%L)', pg_temp.id('g1'))), 'PT404|chatDb.errors.notFound', 'a parent is in no group');
update public.members set chapter_id = (select chapter_id from public.conversations where id = pg_temp.id('g2')::uuid) where user_id = tests.uid('x-senior');
select is(pg_temp.err('x-senior', format('select public.send_message(%L, %L)', pg_temp.id('g2'), 'Moved')), 'no error', 'a member who moves chapter joins the new group at once');
select is(pg_temp.err('x-senior', format('select public.get_conversation(%L)', pg_temp.id('g1'))), 'PT404|chatDb.errors.notFound', 'and leaves the old one');

-- moderation
insert into ids values ('gm', pg_temp.call('u-member', format('public.send_message(%L, %L)', pg_temp.id('g1'), 'Group line')) ->> 'id');
select is(pg_temp.call('u-advisor', format('public.hide_message(%s, %L)', pg_temp.id('gm'), 'spam')) ->> 'hidden', 'true', 'the Chairman hides a message in the own group');
select is(pg_temp.audit_since('chat.message_hidden'), 1, 'hiding is audited');
select is((select x from jsonb_array_elements(pg_temp.call('u-s05', format('public.get_conversation(%L)', pg_temp.id('g1'))) -> 'messages') x where x ->> 'id' = pg_temp.id('gm')) ->> 'body', null, 'a member sees no body of a hidden message');
select is((select x from jsonb_array_elements(pg_temp.call('u-advisor', format('public.get_conversation(%L)', pg_temp.id('g1'))) -> 'messages') x where x ->> 'id' = pg_temp.id('gm')) ->> 'body', 'Group line', 'the moderator still sees it');
select is(pg_temp.err('x-ch2-chairman', format('select public.hide_message(%s, %L)', pg_temp.id('gm'), 'spam')), 'PT404|chatDb.errors.notFound', 'another chapter''s Chairman cannot reach it');
insert into ids values ('nm', pg_temp.call('u-member', format('public.send_message(%L, %L)', pg_temp.id('nat'), 'National line')) ->> 'id');
select is(pg_temp.err('u-advisor', format('select public.hide_message(%s, %L)', pg_temp.id('nm'), 'spam')), 'PT403|chatDb.errors.forbidden', 'a Chairman does not moderate the national group');
insert into ids values ('dm', (select max(id)::text from public.messages where conversation_id = pg_temp.id('direct')::uuid));
select is(pg_temp.err('u-admin', format('select public.hide_message(%s, %L)', pg_temp.id('dm'), 'spam')), 'PT404|chatDb.errors.notFound', 'a direct message is not reachable for moderation');
select is(pg_temp.call('u-advisor', format('public.mute_member(%L, %L, 1, %L)', pg_temp.id('g1'), tests.uid('u-member'), 'spam')) ->> 'userId', tests.uid('u-member')::text, 'the Chairman mutes a member');
select is(pg_temp.err('u-member', format('select public.send_message(%L, %L)', pg_temp.id('g1'), 'x')), 'PT403|chatDb.errors.muted', 'a muted member cannot send');
select is(pg_temp.err('u-advisor', format('select public.mute_member(%L, %L, 1, %L)', pg_temp.id('g1'), tests.uid('u-admin'), 'spam')), 'PT403|chatDb.errors.forbidden', 'a system administrator cannot be muted');

-- purge: 48 months, the open-report hold, idempotent
select pg_temp.call('u-s05', format('public.report_conversation(%L, null, %L)', pg_temp.id('g1'), 'spam'));
select tests.set_now('2031-01-01 09:00:00+00');
select ok(internal.messages_purge() >= 1, 'messages older than 48 months are purged');
select is((select count(*)::int from public.messages where conversation_id = pg_temp.id('g1')::uuid), 1, 'a conversation with an open report keeps its messages');
select is(internal.messages_purge(), 0, 'a second run deletes nothing more');

select * from finish();
rollback;
