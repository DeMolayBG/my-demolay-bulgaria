# 2026–27 calendar import (M2h.5)

Sysadmin script. Reads the schedule CSV (columns `Дата`, `Ден`, `Обител`, `Събитие`, `Бележки`) from a local path outside the
repository and, with `--apply`, writes the events through `service_calendar_import`. The default is a dry run that contacts
nothing. Export an `.xlsx` sheet to CSV first; the script does not read `.xlsx`.

    node scripts/calendar-import/index.ts --file <schedule.csv> --report-dir <dir outside the repository>
    node scripts/calendar-import/index.ts --file <schedule.csv> --report-dir <dir> --apply \
         --actor-email <your own sysadmin e-mail> --confirm-project <project ref> --confirm-production

Options: `--year-start` and `--year-end` (default 2026-09-01 to 2027-08-31), `--empty-chapter skip|national` (default skip),
`--status published|draft` (default published). `--apply` reads `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` from the
environment only.

- Chapters resolve by exact name or city (`chapter-names.json`); an unknown name is listed in `unknown-chapters.txt` and the
  row is skipped. Nothing is guessed.
- A time in `Бележки` (`18:30`, `18.30 ч.`, `18:30–20:00`) sets the start; otherwise the event is a whole day in Europe/Sofia.
- The category comes from `categories.json`; no match or two matches give `meeting` and are listed in `uncategorised.csv`.
- `[ЗА ПОПЪЛВАНЕ]` in `Бележки` marks a placeholder (`needs_details`); the marker is removed from the description.
- Re-running is safe: an unchanged row stays as it is, a changed row is updated, an event edited in the app is left alone.
- No notification, e-mail, RSVP or account is created.

The report directory gets `summary.json`, `events.csv`, `unknown-chapters.txt`, `skipped.csv`, `uncategorised.csv`,
`weekday-mismatch.csv` and `duplicates.csv`, each with mode 0600. The console shows counts, header names and paths only.
