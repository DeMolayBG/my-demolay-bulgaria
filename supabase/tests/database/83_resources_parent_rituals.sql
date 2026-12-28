-- Parents do not read ritual material (owner decision 2026-12-28, docs/DECISIONS.md; supersedes the M3 rule that
-- every member type, parents included, holds ritual.read). A parent reads every other library item: books, general
-- information and all-members rows. Proved on every path a ritual can surface: the table, list_resources (with and
-- without a category or a search term), get_resource, request_resource_download, the download counters and the
-- grant itself. A member under 18 keeps the full access.
begin;
select plan(22);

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
-- ids a persona sees through a select on the table
create function pg_temp.table_ids(p text) returns uuid[] language sql as $$
  select coalesce(array_agg((x ->> 'id')::uuid), '{}')
    from jsonb_array_elements(tests.rows_as(p, 'select id from public.resources')) x
$$;
-- ids a persona gets from list_resources(category, search)
create function pg_temp.listed(p text, p_category text, p_search text) returns uuid[] language sql as $$
  select coalesce(array_agg((x ->> 'id')::uuid), '{}')
    from jsonb_array_elements(tests.rows_as(p, format(
      'select public.list_resources(%L, ''all'', %L, ''all'', null, false, 1, 100) as l', p_category, p_search)) -> 0 -> 'l' -> 'items') x
$$;
-- total a persona gets from list_resources(category, search): the count the page shows
create function pg_temp.total(p text, p_category text, p_search text) returns int language sql as $$
  select (tests.rows_as(p, format(
    'select public.list_resources(%L, ''all'', %L, ''all'', null, false, 1, 100) as l', p_category, p_search)) -> 0 -> 'l' ->> 'total')::int
$$;
create function pg_temp.cnt(mock text) returns bigint language sql as $$
  select download_count from public.resource_download_counts where resource_id = tests.uid(mock)
$$;

-- the grant
select is((select count(*)::int from app.member_type_grants where member_type = 'parent' and permission = 'ritual.read'), 0,
  'the parent member type holds no ritual.read grant');
select is((select array_agg(member_type::text order by member_type) from app.member_type_grants where permission = 'ritual.read'),
  array['active', 'advisor', 'senior'], 'active members, advisors and seniors keep ritual.read');
select is((select count(*)::int from app.member_type_grants where member_type = 'parent' and permission in ('feed.read', 'event.read', 'resource.read')), 3,
  'parents keep feed.read, event.read and resource.read');

-- fixture sanity: the two rituals exist and are active
select is((select count(*)::int from public.resources where id in (tests.uid('res-ritual-initiatory'), tests.uid('res-ch1-ritual-study')) and category = 'rituals' and status = 'active'), 2,
  'a national and a ch-1 ritual are active');

-- a parent: nothing of the Rituals category, anywhere
select ok(not (pg_temp.table_ids('u-par1') && array[tests.uid('res-ritual-initiatory'), tests.uid('res-ch1-ritual-study')]),
  'a parent selects no ritual row from the table');
select is(pg_temp.listed('u-par1', 'rituals', null), '{}'::uuid[], 'list_resources in the Rituals category is empty for a parent');
select is(pg_temp.total('u-par1', 'rituals', null), 0, 'and its total (the count shown) is 0');
select is(pg_temp.listed('u-par1', null, 'Initiatory'), '{}'::uuid[], 'searching for a ritual title finds nothing for a parent');
select ok(not (pg_temp.listed('u-par1', null, 'ritual') && array[tests.uid('res-ritual-initiatory'), tests.uid('res-ch1-ritual-study')]),
  'searching for "ritual" returns no ritual row to a parent');
select is(pg_temp.err('u-par1', format('select public.get_resource(%L)', tests.uid('res-ritual-initiatory'))), 'PT404|dbCore.errors.notFound|',
  'get_resource on a national ritual is PT404 for a parent');
select is(pg_temp.err('u-par1', format('select public.get_resource(%L)', tests.uid('res-ch1-ritual-study'))), 'PT404|dbCore.errors.notFound|',
  'get_resource on a chapter ritual is PT404 for a parent');
select is(pg_temp.err('u-par1', format('select public.request_resource_download(%L)', tests.uid('res-ch1-ritual-study'))), 'PT404|dbCore.errors.notFound|',
  'request_resource_download (download, signed URL and the PDF reader) on a ritual is PT404 for a parent');
select ok(not exists (select 1 from jsonb_array_elements(tests.rows_as('u-par1', 'select resource_id from public.resource_download_counts')) x
                        where (x ->> 'resource_id')::uuid in (tests.uid('res-ritual-initiatory'), tests.uid('res-ch1-ritual-study'))),
  'a parent cannot read the download counters of rituals');

-- a parent still reads every other library item
select ok(pg_temp.table_ids('u-par1') @> array[tests.uid('res-welcome-guide'), tests.uid('res-ch1-welcome-pack'), tests.uid('res-parents-day-guide'), tests.uid('res-code-of-conduct')],
  'a parent selects the general and all-members rows');
select ok(pg_temp.listed('u-par1', null, null) @> array[tests.uid('res-welcome-guide'), tests.uid('res-ch1-welcome-pack'), tests.uid('res-parents-day-guide')],
  'list_resources gives a parent the general and all-members rows');
select ok(pg_temp.listed('u-par1', null, 'Parents') @> array[tests.uid('res-parents-day-guide')], 'searching finds a non-ritual row for a parent');
select is(pg_temp.err('u-par1', format('select public.get_resource(%L)', tests.uid('res-welcome-guide'))), 'no error', 'get_resource on a general row works for a parent');
select is(tests.rows_as('u-par1', format('select public.request_resource_download(%L) as r', tests.uid('res-parents-day-guide'))) -> 0 -> 'r' ->> 'watermark', 'false',
  'a parent downloads a non-ritual row');

-- a member under 18 is unchanged
select ok(pg_temp.table_ids('u-member') @> array[tests.uid('res-ritual-initiatory'), tests.uid('res-ch1-ritual-study')], 'a minor member still selects both rituals');
select ok(pg_temp.listed('u-member', 'rituals', null) @> array[tests.uid('res-ritual-initiatory'), tests.uid('res-ch1-ritual-study')],
  'list_resources in the Rituals category still lists both for a minor member');
select is(tests.rows_as('u-member', format('select public.request_resource_download(%L) as r', tests.uid('res-ritual-initiatory'))) -> 0 -> 'r' ->> 'watermark', 'true',
  'a minor member still downloads a ritual, watermarked');
select is(pg_temp.err('u-member', format('select public.get_resource(%L)', tests.uid('res-ch1-ritual-study'))), 'no error', 'get_resource on a chapter ritual still works for a minor member');

select * from finish();
rollback;
