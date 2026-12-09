# Login and session lifecycle

Team authentication lets ushers and admins sign in with email and password, stay signed in across reloads, and sign out safely from Doorway Preferences (warning if offline check-ins are still unsynced).

## Sub-features

- `login-password` signs in with valid email/password and lands on the check-in doorway view.
- `login-invalid` surfaces an inline `role="alert"` error for wrong credentials without leaving `/login`.
- `role-navigation` exposes `Follow-Up`, `Reports`, and `People` bottom tabs only to `admin`, hiding them for `usher`.
- `logout-clean` clears session cookie plus IndexedDB cache via `Prefs` -> `Sign Out` and returns to `/login`.

## How to get to it (user POV)

- Navigate to `/login` when unauthenticated (root `/` redirects to `/login`).
- Open `Prefs` (`Preferences and Church Setup` / `Doorway Preferences and Account`) in the top header and choose `Sign Out`.

## Driving it with playwright-cli

Preconditions:

- Isolated instance healthy via `verify-app.mjs doctor`; seeded users `pastor@church.local` (`admin`) and `hannah@church.local` (`usher`), password `church1234`.

- **Invalid login check.** Open `<url>/login` (`playwright-cli -s=<sessionName> open <url>/login`), snapshot, fill `Email` with `pastor@church.local`, fill `Password` with `wrongpass`, click `Sign In to Roster`. An alert displays `Invalid email or password`.
- **Admin sign-in.** Fill `Password` with `church1234` and click `Sign In to Roster`. The URL navigates to `<url>/`, header shows `Church Attendance` + `SyncStatusPill` + `Prefs`, and bottom navigation renders `Check-In`, `Follow-Up`, `Reports`, `People`.
- **Reload persistence.** Run `playwright-cli -s=<sessionName> reload` and `snapshot`. The user stays authenticated on `/`.
- **Sign out.** Click `Prefs`, inspect `Doorway Preferences` dialog showing `Pastor Daniel Reyes` (`ADMIN`), and click `Sign Out`. The browser returns to `/login` and `/api/auth/me` returns `{ "user": null }`.
- **Proof.** Capture `<evidenceDir>/login-role.png` and `<evidenceDir>/login-after-logout.png` alongside `query-db` checking `SELECT COUNT(*) AS active_sessions FROM sessions;`.

## Gotchas

- `Continue with Google` only appears on `/login` when `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are configured in `.dev.vars`; omit clicking it unless sandbox OAuth credentials are configured and mark that branch skipped with the unmet precondition.
- Doorway sign-out removes cached local snapshots and outbox items; if unsynced outbox items exist, `Sign Out` opens a confirmation prompt (`Try Sync Now` vs `Discard & Sign Out`).
