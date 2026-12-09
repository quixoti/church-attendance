# Pastoral follow-up queues

Pastoral follow-up surfaces unresolved multi-week absentee streaks (`main_streak` and `own_streak`) and recent first-timers to admins, supporting Outreach links, `Mark Contacted`, `Snooze` (excusing future inferred absences), and Member Profile drill-down.

## Sub-features

- `absentee-streak-queue` displays active members at or above event `streakThreshold` with consecutive miss count and last attended date.
- `first-timer-welcome-queue` displays recent `first_timer` guests within the 14-day window awaiting welcome contact.
- `mark-contacted` opens the resolution modal, posts `/api/follow-ups`, and removes the resolved card from the queue.
- `snooze-and-unsnooze` creates an excused `member_snoozes` window (`Snooze`) and removes/ends active snoozes.
- `member-profile-drawer` opens a member's attendance rate, recent service history, and past pastoral notes on name tap.

## How to get to it (user POV)

- Sign in as `pastor@church.local` (`admin` role) and tap `Follow-Up` in the bottom navigation bar.

## Driving it with playwright-cli

Preconditions:

- Authenticated as `pastor@church.local` (`admin`), healthy online instance with `seed/dev-seed.sql`.

- **Navigate to Follow-Up.** Click the `Follow-Up` tab in `Primary navigation`. Heading `Pastoral Follow-Up` appears with `Absentee Streaks (5)` (when host clock is near `2026-12-06`; see Gotchas if running on a later calendar date).
- **Inspect Member Profile.** Click `Carlos Mendoza`. The Member Profile sheet opens displaying attendance rate `50%` and history; close the sheet.
- **Resolve Follow-Up.** On `Carlos Mendoza`, click `Mark Contacted`, enter note `Called and encouraged`, and submit. Toast displays `Follow-up marked complete`, and `Carlos Mendoza` leaves the active absentee list.
- **Verify D1 persistence.** Run `verify-app.mjs query-db --sql "SELECT notes FROM follow_ups ORDER BY resolved_at DESC LIMIT 1;"` and confirm `Called and encouraged` is stored.
- **Snooze & End Snooze.** Click `Snooze` on another absentee card, save a future `snoozedUntil` date, verify the card moves into `Active Snoozes / Excused`, then cancel/end the snooze.
- **Proof.** Save `<evidenceDir>/followup-queues.png` and `<evidenceDir>/followup-resolved.png` plus `snapshot`.

## Gotchas

- `seed/dev-seed.sql` dates services around `2026-11-08` to `2026-11-29` and seeds Ramon Navarro's snooze until `2026-12-15`. If running after `2026-12-13`, `First-Timer Welcomes — Last 14 Days` or Ramon's seeded snooze may be empty/expired relative to the browser's current clock; verify exact queue counts against `today` or add a fresh first-timer via `+ Visitor` first, and report date-window skew honestly rather than altering queries.
- Usher logins (`hannah@church.local`) do not have access to `Follow-Up` (admin-only privacy boundary).
