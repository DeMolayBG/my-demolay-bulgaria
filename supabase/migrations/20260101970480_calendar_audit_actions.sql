-- M2h.5: one calendar.imported audit row per call of service_calendar_import (entity type event, metadata the counts only,
-- never a title). Each created or updated event also gets event.imported (registered by 930300 and allowed on events).
insert into app.audit_actions (code) values ('calendar.imported') on conflict do nothing;
