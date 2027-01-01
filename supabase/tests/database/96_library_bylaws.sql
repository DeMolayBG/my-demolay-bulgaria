-- Hardening 2026-12-29 (M2e-reverify "Library dependency"): a chapter's by-laws go to the library through the
-- M2g.5 submission flow, category `bylaws`, from the people who answer "About your chapter" in their own chapter;
-- the Chairman approves; the chapter page finds them with list_resources (category and chapter).
-- Personas: u-advisor (ch-1 Chairman), u-s01 (ch-1 Master Councilor), u-member (ch-1), u-parent, u-admin,
-- x-ch2-chairman (ch-2 Chairman).
begin;
select plan(11);
select tests.set_now('2026-06-01 12:30:00+00');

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
create function pg_temp.submit_sql(p text, cat text) returns text language plpgsql as $$
declare v_up jsonb;
begin
  v_up := tests.rows_as(p, format('select public.begin_resource_submission(%L, %L, 4000) as r', 'bylaws.pdf', 'pdf')) -> 0 -> 'r';
  insert into storage.objects (bucket_id, name, owner, owner_id, metadata)
  values ('resources', v_up ->> 'path', tests.uid(p), tests.uid(p)::text, jsonb_build_object('size', 4000, 'mimetype', 'application/pdf'));
  return format('select public.submit_resource(%L, %L, false)', v_up ->> 'uploadId',
    jsonb_build_object(
      'translations', jsonb_build_object('en', jsonb_build_object('title', 'Chapter by-laws', 'description', 'Fictional by-laws.'),
                                         'bg', jsonb_build_object('title', 'Устав на обителта', 'description', 'Измислен устав.')),
      'category', cat, 'language', 'bg', 'version', '1.0', 'visibility', 'all_members'));
end $$;

select is(pg_temp.err('u-member', pg_temp.submit_sql('u-member', 'bylaws')), 'PT422|libraryDb.errors.categoryNotAllowed', 'a member cannot send the by-laws');
select is(pg_temp.err('u-parent', pg_temp.submit_sql('u-parent', 'bylaws')), 'PT422|libraryDb.errors.categoryNotAllowed', 'nor a parent');
select is(pg_temp.err('u-s01', pg_temp.submit_sql('u-s01', 'bylaws')), 'no error', 'the Master Councilor sends them for the own chapter');
create temp table sub as select tests.rows_as('u-advisor', pg_temp.submit_sql('u-advisor', 'bylaws') || ' as r') -> 0 -> 'r' as j;
select is((select j ->> 'status' from sub), 'pending', 'the Chairman''s copy waits for review too');
select is((select j ->> 'category' from sub), 'bylaws', 'in the by-laws category');
select is((select chapter_id from public.resources where id = (select (j ->> 'id')::uuid from sub)),
  (select chapter_id from public.members where user_id = tests.uid('u-advisor')), 'as a document of the chapter');

-- reviewed like any chapter submission; then found by category and chapter
select is(pg_temp.call('u-admin', format('public.approve_resource(%L)', (select j ->> 'id' from sub))) ->> 'status', 'active', 'an approver publishes it');
select is((select jsonb_agg(i ->> 'id') from jsonb_array_elements(pg_temp.call('u-member',
            format('public.list_resources(%L, %L, null, %L, %L)', 'bylaws', 'all', 'all', (select chapter_id from public.members where user_id = tests.uid('u-member')))) -> 'items') i),
  jsonb_build_array((select j ->> 'id' from sub)), 'a member of the chapter finds it from the chapter page');
select is(jsonb_array_length(pg_temp.call('x-ch2-chairman',
            format('public.list_resources(%L, %L, null, %L, %L)', 'bylaws', 'all', 'all', (select chapter_id from public.members where user_id = tests.uid('x-ch2-chairman')))) -> 'items'),
  0, 'another chapter''s list holds none of them');
select is(pg_temp.err('u-member', $$select public.list_resources('nonsense')$$), 'PT422|validation.selectOption', 'an unknown category is still refused');
select is(pg_temp.err('u-member', $$select public.list_resources('bylaws')$$), 'no error', 'bylaws is a known category');

select * from finish();
rollback;
