-- M2h.4 replaces one M2d object: the check on public.person_records.source (20260101930010) gains 'application', the
-- source of a person created at the initiation of an application (application_initiate, 970350).
-- Old body: check (source in ('di_csv', 'ledger', 'manual'))
-- New body: check (source in ('di_csv', 'ledger', 'manual', 'application'))
alter table public.person_records drop constraint person_records_source_check;
alter table public.person_records
  add constraint person_records_source_check check (source in ('di_csv', 'ledger', 'manual', 'application'));
