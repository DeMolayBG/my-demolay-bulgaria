-- M2g.8: a file of the parents' section (category parents, M2g.3), once approved, is read by every active
-- member type (member, senior, advisor, parent) and by no suspended member.
begin;
select plan(7);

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
create function pg_temp.reserve(p text, fname text, ft text, size bigint) returns jsonb language sql as $$
  select tests.rows_as(p, format('select public.begin_resource_submission(%L, %L, %s) as r', fname, ft, size)) -> 0 -> 'r'
$$;
create function pg_temp.put(j jsonb, p text, size bigint, mime text) returns void language sql as $$
  insert into storage.objects (bucket_id, name, owner, owner_id, metadata)
  values ('resources', j ->> 'path', tests.uid(p), tests.uid(p)::text, jsonb_build_object('size', size, 'mimetype', mime))
$$;
create function pg_temp.input(title_en text, cat text default 'forms') returns jsonb language sql as $$
  select jsonb_build_object(
    'translations', jsonb_build_object('en', jsonb_build_object('title', title_en, 'description', 'Fictional submission.'),
                                       'bg', jsonb_build_object('title', 'Заглавие: ' || title_en, 'description', 'Измислено описание.')),
    'category', cat, 'language', 'both', 'version', '1.0', 'visibility', 'all_members')
$$;
-- reserve, upload and submit in one go; returns the DTO
create function pg_temp.submit(p text, title text, ft text default 'pdf', mime text default 'application/pdf',
                               size bigint default 4000, cat text default 'forms', consent boolean default false,
                               req uuid default null) returns jsonb language plpgsql as $$
declare v_up jsonb;
begin
  v_up := pg_temp.reserve(p, 'file.' || ft, ft, size);
  perform pg_temp.put(v_up, p, size, mime);
  return tests.rows_as(p, format('select public.submit_resource(%L, %L, %L, %L) as r', v_up ->> 'uploadId',
    pg_temp.input(title, cat), consent, req)) -> 0 -> 'r';
end $$;
create function pg_temp.reads(p text, id text) returns text language sql as $$
  select pg_temp.err(p, format('select public.get_resource(%L)', id))
$$;

create temp table par on commit drop as select pg_temp.submit('u-parent', 'Fictional parents guide', cat => 'parents') as j;
grant select on par to public;
select is(tests.rows_as('u-admin', format('select public.approve_resource(%L) ->> %L as s', (select j ->> 'id' from par), 'status')) -> 0 ->> 's', 'active', 'the system administrator approves the parents'' file');

select is(pg_temp.reads('u-member', (select j ->> 'id' from par)), 'no error', 'an active member reads it');
select is(pg_temp.reads('x-senior', (select j ->> 'id' from par)), 'no error', 'a senior reads it');
select is(pg_temp.reads('u-advisor', (select j ->> 'id' from par)), 'no error', 'an advisor reads it');
select is(pg_temp.reads('u-par1', (select j ->> 'id' from par)), 'no error', 'another parent reads it');
select is(pg_temp.reads('u-p01', (select j ->> 'id' from par)), 'no error', 'a member of another chapter reads it');
select ok(pg_temp.reads('x-locked-suspended', (select j ->> 'id' from par)) like 'PT40%', 'a suspended member does not');

select * from finish();
rollback;
