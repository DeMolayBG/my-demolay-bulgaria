-- Dues reminders are on from the start (owner decision of 2 January 2027, band 98, sub-range 9862).
-- Rule R7 (nothing is overdue until reminders are switched on) and R8 (the reminders) read public.dues_settings.reminders_from:
-- null means off. It stays the switch; only the starting value changes.
--  * The column default becomes 2027-01-01, the start month of the dues (start_month), for a row written from now on.
--  * The one settings row of a new install (inserted by 20260101950010 with reminders_from null) is switched on here:
--    reminders_from = start_month. A database that already has accounts is NOT changed, because switching it on would
--    send reminders at the next daily run. Production (one account on 2 January 2027) keeps null until a system
--    administrator switches it on in Treasury > Settings (dues_set_settings, audited); the runbook of the DECISIONS entry
--    gives the value and what happens then.
-- The settings row is guarded (require_audit); this is a reference value written once by a migration, as
-- 20260101930010 does for its reference rows, so the guard is lifted for this update only.

alter table public.dues_settings alter column reminders_from set default date '2027-01-01';

alter table public.dues_settings disable trigger require_audit;
update public.dues_settings
   set reminders_from = start_month
 where id and reminders_from is null and updated_by is null and not exists (select 1 from public.members);
alter table public.dues_settings enable trigger require_audit;

comment on table public.dues_settings is 'One row. reminders_from is the switch of rules R7 and R8: null means off (nothing is overdue and no reminder is sent); a date means on from that date. A new install starts on at the start month (owner 2027-01-02).';
