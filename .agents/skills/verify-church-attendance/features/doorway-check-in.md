# Doorway check-in workflow

Doorway check-in lets ushers open today's service, filter and search households or A–Z members, check people in individually or by whole family, undo accidental taps, close the service to infer absences, and handle latecomers.

## Sub-features

- `open-today` opens today's scheduled service from the doorway prompt or `Service & End-of-Service` picker.
- `search-filter` filters by search query (`Search name or family...`), chips (`All`, `Unchecked`, `Present`, `Visitors`), and view mode (`Families` vs `A–Z`).
- `single-and-family-checkin` checks in one person (`Check In`) or a whole family (`Check In All`), shows the Undo toast on uncheck, and updates headcounts immediately.
- `close-and-infer-absent` closes an open `infer_absent` service via `Wrap Up & Close Service` -> `Confirm Close`, marking unchecked members `absent` and snoozed members `excused`.
- `reopen-and-late` reopens a closed service (`Reopen Service for Edits`) or logs a late arrival (`Mark Present` confirmation modal).

## How to get to it (user POV)

- Sign in as `hannah@church.local` or `pastor@church.local` on `/` (`Check-In` tab).
- Click the top service card (`Switch or End Service`), `Open Today` / `Choose Event` when no service is selected yet, or `Open Now` when reviewing a past service.

## Driving it with playwright-cli

Preconditions:

- Authenticated on `/` as `pastor@church.local` or `hannah@church.local`; instance healthy via `verify-app.mjs doctor`.

- **Open today's service.** Click `Open Today` on the prompt card (or click `Choose Event` / `Open Now` to pick an event type and date in `Service & End-of-Service`). The service badge shows `OPEN` and `0 present`.
- **Single & Family check-in.** Click `Check In All` on `Reyes Family` (or search `Reyes` in `Search name or family...`). Family button switches to `All Checked In`, and the top counter increments (`tnum` `Present` count matches).
- **Undo & filter chips.** Tap a checked-in member row (or toggle `Present` / `Unchecked` filter chips) and click `Undo` in the bottom status toast within 4.5s. The member returns to checked-in state.
- **Close Service.** Click `Switch or End Service` (or `End Service` footer button), click `Wrap Up & Close Service`, verify predicted absent count, and click `Confirm Close`. Status toast summarizes `Closed ... — X present, Y absent, Z excused`, and service badge changes to `CLOSED`.
- **Verify D1 persistence.** Reload page and run `verify-app.mjs query-db --sql "SELECT status, COUNT(*) AS cnt FROM attendance_logs WHERE service_id = (SELECT id FROM services ORDER BY created_at DESC LIMIT 1) GROUP BY status;"`. Present/absent/excused counts match the summary toast.
- **Proof.** Capture `snapshot` and screenshots (`<evidenceDir>/checkin-open.png`, `<evidenceDir>/checkin-closed.png`).

## Gotchas

- `seed/dev-seed.sql` seeds services dated `2026-11-08` through `2026-11-29`. Because today's date has no service initially, `/` first prompts to start today's service (or switch to a past service via `Switch or End Service`).
- Searching or switching chips (`Unchecked`, `Present`, `Visitors`) persists across taps; click `Clear search` or `All` before checking overall family counts.
- Checking a member row while a service is `CLOSED` opens the `Late Check-In` confirmation sheet (`Mark Present`) rather than toggling immediately.
