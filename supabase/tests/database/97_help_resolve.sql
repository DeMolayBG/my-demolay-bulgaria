-- M2h.3: the {support_email} token is replaced by the setting, and its clause is dropped cleanly in both
-- languages when the setting is empty.
begin;
select plan(6);
select tests.set_now('2026-12-24 09:00:00+00');

create function pg_temp.call(p text, q text) returns jsonb language sql as $$
  select tests.rows_as(p, 'select ' || q || ' as r') -> 0 -> 'r'
$$;

delete from app.settings where key = 'support_email';
select is(pg_temp.call('u-member', 'public.list_faq()') -> 0 -> 'answer' ->> 'en',
  'Open the link in your invitation email. If it has expired, write to us from Help.', 'without an address the English clause is dropped');
select is(pg_temp.call('u-member', 'public.list_faq()') -> 0 -> 'answer' ->> 'bg',
  'Отвори връзката от поканата си по имейл. Ако е изтекла, пиши ни от „Помощ“.', 'and the Bulgarian one');
select is(internal.faq_resolve('Write to us, or at {support_email}.', ''), 'Write to us.', 'a comma before the clause goes too');

select pg_temp.call('u-admin', $$public.set_setting('support_email', 'help@example.org')$$);
select is(pg_temp.call('u-member', 'public.list_faq()') -> 0 -> 'answer' ->> 'en',
  'Open the link in your invitation email. If it has expired, write to us from Help or at help@example.org.', 'the address replaces the token');
select is(pg_temp.call('u-member', 'public.list_faq()') -> 0 -> 'answer' ->> 'bg',
  'Отвори връзката от поканата си по имейл. Ако е изтекла, пиши ни от „Помощ“ или на help@example.org.', 'in both languages');
select is(pg_temp.call('u-admin', 'public.faq_list_all()') -> 0 -> 'answer' ->> 'en' ~ '\{support_email\}', true, 'the editor keeps the token');

select * from finish();
rollback;
