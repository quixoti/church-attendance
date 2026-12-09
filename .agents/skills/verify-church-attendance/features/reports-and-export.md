# Reports, CSV export & Google Sheets sync

Reports let admins inspect headcounts and Member Rate % across the last 8 services, switch weeks via trend bars, filter by Event Type, download a formatted CSV matrix, and trigger/inspect Google Sheets mirror status.

## Sub-features

- `reports-summary-and-trend` loads `/api/reports` showing selected service `Total Present`, `Member Rate`, guest/absent counts, and clickable trend bars.
- `event-type-filter` narrows both the selected breakdown and CSV download link (`?eventTypeId=...`) via top filter pills.
- `csv-matrix-export` downloads `/api/reports/export.csv` containing active roster members and `P` / `P (Late)` / `A` / `E` codes while omitting private pastoral notes.
- `sheets-sync-trigger` calls `POST /api/sheets/sync` when linked, or renders a clear unlinked status when Google Sheets credentials are absent.

## How to get to it (user POV)

- Sign in as `pastor@church.local` (`admin` role) and tap `Reports` in the bottom navigation bar.

## Driving it with playwright-cli

Preconditions:

- Authenticated as `pastor@church.local` (`admin`), healthy online instance with `seed/dev-seed.sql`.

- **Open Reports.** Click `Reports` in `Primary navigation`. Heading `Reports & Export` renders along with `Total Present`, `Member Rate`, and `Trend (Last 8)`.
- **Filter & inspect week bar.** Click a specific event-type pill (for example `Sunday Worship`), then tap an earlier trend bar button (`Sunday Worship on 2026-11-22...`). The selected service summary card updates its date and breakdown numbers, and `Export CSV` href updates with `eventTypeId=...`.
- **Verify CSV export endpoint & privacy boundary.** Fetch `/api/reports/export.csv` inside the authenticated browser session (or inspect download network request after clicking `Export CSV`). Response status is `200`, `Content-Type` includes `text/csv`, header starts with `Full Name,Household,Role,`, and body excludes private `follow_ups` text (`recovering from flu`).
- **Verify Sheets Mirror state.** Inspect the Google Sheets card (`Sync Now` / unlinked notice) and confirm `query-db --sql "SELECT key, status FROM sync_state WHERE key = 'google_sheets';"` matches the UI status (`idle` when unconfigured).
- **Proof.** Capture `snapshot`, `<evidenceDir>/reports-trend.png`, and CSV response sample in `<evidenceDir>/export-sample.csv`.

## Gotchas

- Without real Google Service Account credentials in `.dev.vars`, `Google Sheets` reports `Google Sheets mirror is not linked yet.` and does not push externally; record that precondition if reporting Google Sheets sync as unconfigured.
- When `offline`, `Export CSV` disables itself cleanly and displays `CSV Offline`.
