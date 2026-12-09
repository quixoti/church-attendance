# Church Attendance verification map

This directory is the maintained source for verifying the user-facing behavior of **Church Attendance**. Read this index before driving the app, then follow the matching feature recipe.

## Baseline preconditions

- Launch an isolated Worker via `node .agents/skills/verify-church-attendance/scripts/verify-app.mjs launch` (port `8799`, disposable `--persist-to` D1 database seeded from `seed/dev-seed.sql`).
- Run `node .agents/skills/verify-church-attendance/scripts/verify-app.mjs doctor` and require `healthy: true`, `loginStatus: 200`, `meStatus: 200`, and `needsBootstrap: false`.
- Drive browser steps in a dedicated session `playwright-cli -s=<sessionName>` at mobile-first viewport `390x844` (matching doorway usher usage).
- Never drive an instance not launched by the verification helper, and never run cleanup commands against non-run processes.

## Driving conventions

- Inspect `playwright-cli -s=<sessionName> snapshot` before referencing any element `<ref>`, targeting exact visible labels, accessible names, and roles rather than brittle CSS selectors or pixel coordinates.
- Capture both UI proof (`snapshot` + `screenshot --filename=<evidenceDir>/...`) and database side-effect proof (`verify-app.mjs query-db --sql "..."`) in `<evidenceDir>`.
- Restore or launch a fresh run if a previous journey closed services or added records that would alter baseline counts.
- Always run `verify-app.mjs cleanup` when finished; it deletes the scratch `persist` directory while keeping `<evidenceDir>` intact.

## Proof and skip reporting

- UI proof includes both the action state (toast, sheet, or offline badge) and the durable result (page reload or D1 row query).
- Offline sync proof must drop browser connectivity (`network-state-set offline`), perform real UI taps/submissions, verify local queuing, restore `network-state-set online`, and verify D1 persistence.
- Report any blocked entry point (for example Google OAuth when `GOOGLE_CLIENT_ID` is unconfigured) honestly with its unmet precondition rather than substituting a different login method.

## Features

- [Login and session lifecycle](./login-and-session.md) covers password sign-in, admin vs. usher roles, and Doorway Preferences sign-out with offline outbox guard.
- [Doorway check-in workflow](./doorway-check-in.md) covers opening today's service, search/filter chips, single & family batch check-in, undo, close service (absent/excused inference), and post-close reopen/late check-in.
- [Offline check-in, visitor intake & sync](./offline-visitor-sync.md) covers offline check-ins, Quick-Add Visitor bottom sheet, close-service unsynced guard, and reconnect flush to D1.
- [Pastoral follow-up queues](./pastoral-follow-up.md) covers admin absentee streaks, first-timer welcomes, Contacted resolution, Snooze/Excused rules, and Member Profile drawer.
- [Reports, CSV export & Google Sheets sync](./reports-and-export.md) covers event-type filter chips, weekly trend bar selection, CSV matrix export, and Sheets mirror status.
- [First-run setup, roster import & team invite](./admin-setup-and-roster.md) covers `/setup` admin bootstrap (`--unseeded`), CSV dry-run + commit import, member editing, and one-tap usher invite activation.
- [PWA offline cold-start & 2-usher concurrency](./pwa-offline-boot-and-concurrency.md) covers PWA icon/manifest checks, Service Worker `/` shell caching while offline, and 2-usher WebSocket sync (`Live · 2`).
