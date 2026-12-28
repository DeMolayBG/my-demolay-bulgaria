-- M2h.3: the FAQ seed, the member read, and the system administrator's create, edit, unpublish, reorder and
-- delete, each audited once without text; the 60-item cap.
begin;
select plan(23);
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

-- the seed
select is((select count(*)::int from public.faq_items), 10, 'ten seeded questions');
select is((select array_agg(position order by position) from public.faq_items), array[1,2,3,4,5,6,7,8,9,10], 'positions 1 to 10');
select is((select count(*)::int from public.faq_items where question_bg <> '' and question_en <> '' and answer_bg <> '' and answer_en <> ''), 10, 'both languages on every row');
select is(pg_temp.call('u-member', 'public.list_faq()') -> 0 -> 'question' ->> 'en', 'How do I sign in the first time?', 'a member reads the FAQ in position order');
select is(jsonb_array_length(pg_temp.call('u-parent', 'public.list_faq()')), 10, 'a parent reads it too');
select is(pg_temp.err('u-member', 'select public.faq_list_all()'), 'PT403|faqDb.errors.forbidden', 'a member cannot open the editor list');
select is(pg_temp.err('u-advisor', $$select public.faq_upsert(null, '{"questionBg":"Въпрос?","questionEn":"Question?","answerBg":"Отговор.","answerEn":"Answer."}')$$), 'PT403|faqDb.errors.forbidden', 'a Chairman cannot write');
select is(pg_temp.err('u-member', format('select public.faq_delete(%L)', (select id from public.faq_items where position = 1))), 'PT403|faqDb.errors.forbidden', 'a member cannot delete');

-- create, edit, unpublish
create temp table ids (k text primary key, v uuid);
insert into ids values ('new', (pg_temp.call('u-admin', $$public.faq_upsert(null, '{"questionBg":"Нов въпрос?","questionEn":"A new question?","answerBg":"Нов отговор.","answerEn":"A new answer."}')$$) ->> 'id')::uuid);
select is((select position from public.faq_items where id = (select v from ids where k = 'new')), 11, 'a new question goes last');
select is(pg_temp.audit_since('faq.created'), 1, 'creating is audited once');
select is(pg_temp.err('u-admin', $$select public.faq_upsert(null, '{"questionBg":"Ъ","questionEn":"Question?","answerBg":"Отговор.","answerEn":"Answer."}')$$), 'PT422|faqDb.errors.invalidInput', 'every text is required in both languages');
select pg_temp.call('u-admin', format($$public.faq_upsert(%L, '{"questionBg":"Нов въпрос?","questionEn":"A new question?","answerBg":"Нов отговор.","answerEn":"A new answer.","published":false}')$$, (select v from ids where k = 'new')));
select is(pg_temp.audit_since('faq.updated'), 1, 'editing is audited once');
select is(jsonb_array_length(pg_temp.call('u-member', 'public.list_faq()')), 10, 'an unpublished question is hidden from members');
select is(jsonb_array_length(pg_temp.call('u-admin', 'public.faq_list_all()')), 11, 'and shown in the editor');
select is(tests.rows_as('u-member', 'select count(*) as n from public.faq_items') -> 0 ->> 'n', '10', 'the select policy shows members published rows only');

-- reorder in one call
select pg_temp.call('u-admin', format('public.faq_reorder(%L::uuid[])',
  (select array_agg(id order by case when position = 11 then 0 else position end) from public.faq_items)));
select is((select position from public.faq_items where id = (select v from ids where k = 'new')), 1, 'reorder moves the question first');
select is((select count(distinct position)::int from public.faq_items), 11, 'positions stay unique');
select is(pg_temp.audit_since('faq.reordered'), 1, 'reordering is audited once');
select is(pg_temp.err('u-admin', format('select public.faq_reorder(%L::uuid[])', (select array_agg(id) from (select id from public.faq_items limit 3) x))), 'PT422|faqDb.errors.invalidInput', 'a partial order is refused');

-- delete
select pg_temp.call('u-admin', format('public.faq_delete(%L)', (select v from ids where k = 'new')));
select is(pg_temp.audit_since('faq.deleted'), 1, 'deleting is audited once');
select is((select bool_and(l.metadata::text !~ '(въпрос|question|answer|отговор)') from public.audit_log l where l.seq > (select seq from audit_mark) and l.action like 'faq.%'), true, 'no audit row holds a text');

-- the cap of 60
insert into public.faq_items (position, question_bg, question_en, answer_bg, answer_en)
select 100 + g, 'Въпрос ' || g, 'Question ' || g, 'Отговор ' || g, 'Answer ' || g from generate_series(1, 50) g;
select is(pg_temp.err('u-admin', $$select public.faq_upsert(null, '{"questionBg":"Още един?","questionEn":"One more?","answerBg":"Отговор.","answerEn":"Answer."}')$$), 'PT422|faqDb.errors.tooMany', 'a 61st question is refused');
select is(internal.audit_verify(), null, 'the audit chain is intact');

select * from finish();
rollback;
