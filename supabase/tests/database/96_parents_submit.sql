-- M2g.8: a parent submits a post: input rules, the pending cap, who may submit, replay.
begin;
select plan(16);

select tests.set_now('2026-06-01 12:30:00+00');

create function pg_temp.err(p text, q text) returns text language plpgsql as $$
declare v_state text; v_msg text; v_hint text;
begin
  perform tests.as_persona(p);
  begin
    execute q;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_hint = pg_exception_hint;
    perform tests.reset();
    return v_state || '|' || v_msg || '|' || coalesce(v_hint, '');
  end;
  perform tests.reset();
  return 'no error';
end $$;
create function pg_temp.input(title text, kind text default 'idea', body text default 'A fictional idea for the parents.') returns jsonb language sql as $$
  select jsonb_build_object('kind', kind, 'title', title, 'body', body)
$$;
create function pg_temp.post(p text, title text, req uuid default null) returns jsonb language sql as $$
  select tests.rows_as(p, format('select public.submit_parent_post(%L, %L) as r', pg_temp.input(title), req)) -> 0 -> 'r'
$$;

create temp table s1 on commit drop as select pg_temp.post('u-parent', 'Fictional picnic', '00000000-0000-4000-8000-0000000096b1') as j;
grant select on s1 to public;
select is((select j ->> 'status' from s1), 'pending', 'a submitted post is pending');
select is((select j -> 'authorName' ->> 'en' from s1), (select display_name_en from public.members where user_id = tests.uid('u-parent')), 'the DTO carries the author''s display name');
select is((select created_at from public.parent_posts where id = (select (j ->> 'id')::uuid from s1)), '2026-06-01 12:30:00+00'::timestamptz, 'created_at follows internal.now()');
select is((select count(*)::int from public.audit_log where action = 'parent_post.submitted' and entity_id = (select j ->> 'id' from s1)), 1, 'one parent_post.submitted audit row');
select is((select metadata from public.audit_log where action = 'parent_post.submitted' and entity_id = (select j ->> 'id' from s1)), '{"kind": "idea"}'::jsonb, 'the audit metadata holds the kind only');

-- replay
select is(pg_temp.post('u-parent', 'Fictional picnic', '00000000-0000-4000-8000-0000000096b1') ->> 'id', (select j ->> 'id' from s1), 'replaying the request id returns the same post');
select is((select count(*)::int from public.parent_posts where author_id = tests.uid('u-parent')), 1, 'the replay writes no second row');

-- input rules
select is(pg_temp.err('u-parent', format('select public.submit_parent_post(%L)', pg_temp.input('Hi'))), 'PT422|parentsDb.errors.invalidInput|', 'a title under 3 characters is refused');
select is(pg_temp.err('u-parent', format('select public.submit_parent_post(%L)', pg_temp.input(repeat('t', 121)))), 'PT422|parentsDb.errors.invalidInput|', 'a title over 120 characters is refused');
select is(pg_temp.err('u-parent', format('select public.submit_parent_post(%L)', pg_temp.input('Fictional title', 'idea', 'Too short'))), 'PT422|parentsDb.errors.invalidInput|', 'a body under 10 characters is refused');
select is(pg_temp.err('u-parent', format('select public.submit_parent_post(%L)', pg_temp.input('Fictional title', 'complaint'))), 'PT422|parentsDb.errors.invalidInput|', 'an unknown kind is refused');

-- who may submit
select is(pg_temp.err('u-member', format('select public.submit_parent_post(%L)', pg_temp.input('Fictional title'))), 'PT403|parentsDb.errors.forbidden|permission_denied', 'a member cannot submit');
select is(pg_temp.err('u-advisor', format('select public.submit_parent_post(%L)', pg_temp.input('Fictional title'))), 'PT403|parentsDb.errors.forbidden|permission_denied', 'an advisor cannot submit');
select is(pg_temp.err('u-admin', format('select public.submit_parent_post(%L)', pg_temp.input('Fictional title'))), 'PT403|parentsDb.errors.forbidden|permission_denied', 'a system administrator cannot submit');

-- the cap: five pending posts per author
create temp table more on commit drop as select pg_temp.post('u-parent', 'Fictional post ' || i) as j from generate_series(2, 5) i;
select is(pg_temp.err('u-parent', format('select public.submit_parent_post(%L)', pg_temp.input('Fictional sixth'))), 'PT409|parentsDb.errors.tooManyPending|', 'a sixth pending post is refused');
select is(pg_temp.err('u-par1', format('select public.submit_parent_post(%L)', pg_temp.input('Fictional other parent'))), 'no error', 'the cap counts per author');

select * from finish();
rollback;
