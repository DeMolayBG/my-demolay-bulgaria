-- Owner decision 2027-01-02 (20260101986220): dues reminders are on from the start. reminders_from stays the switch of R7 and
-- R8; a new install starts at the start month, and a database that already has accounts is not switched by the migration.
begin;
select plan(4);

select is((select column_default from information_schema.columns
            where table_schema = 'public' and table_name = 'dues_settings' and column_name = 'reminders_from'),
  '''2027-01-01''::date', 'the default of reminders_from is the start month');
select is((select start_month from public.dues_settings), '2027-01-01'::date, 'the start month is January 2027');

-- The migration's update, run again on this database (which has accounts): nothing is switched on.
alter table public.dues_settings disable trigger require_audit;
update public.dues_settings set reminders_from = null, updated_by = null where id;
update public.dues_settings
   set reminders_from = start_month
 where id and reminders_from is null and updated_by is null and not exists (select 1 from public.members);
select is((select reminders_from from public.dues_settings), null::date, 'a database with accounts keeps reminders off (production is switched by hand)');
alter table public.dues_settings enable trigger require_audit;

-- With reminders off nothing is overdue (R7), whatever the date.
select is((select count(*)::int from internal.dues_charge_status('2027-06-01') where is_overdue), 0, 'with the switch off nothing is overdue');

select * from finish();
rollback;
