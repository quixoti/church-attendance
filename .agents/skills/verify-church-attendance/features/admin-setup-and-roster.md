# First-run setup, roster import & team invite verification

Verifies administrator bootstrap on an unseeded D1 database (`/setup`), bulk CSV dry-run and commit import, member profile editing, and one-time volunteer invite acceptance.

## Preconditions

- Start an **unseeded** disposable Worker for the `/setup` bootstrap flow:
  - `node .agents/skills/verify-church-attendance/scripts/verify-app.mjs launch --run-id bootstrap --unseeded`
  - Confirm `doctor` reports `healthy: true` and `probe.needsBootstrap: true`.
- `.dev.vars` defines `BOOTSTRAP_SECRET` (never print or log the secret value in outputs).
- Open `ca-<runId>` at `/setup` with mobile viewport `390x844`.

## Core flow

1. **Fresh Admin Bootstrap (`/setup`)**
   - Verify heading `First-Run Admin Setup` and form fields: `Bootstrap Secret`, `Full Name`, `Email`, `Password (8+ characters)`, `Confirm Password`.
   - Submit with valid `BOOTSTRAP_SECRET`, a primary admin name/email, and matching 8+ character password via `Save & Continue`.
   - Confirm redirect to `/`, `Primary navigation` visible (`Check-In`, `Follow-Up`, `Reports`, `People`), and D1 `users` table contains the bootstrapped `admin` user.
   - Verify revisiting `/setup` while already bootstrapped shows `Setup Already Completed`.

2. **Bulk CSV Dry-Run & Import (`Church Setup → CSV Import`)**
   - Navigate to `People` in `Primary navigation`, tap `Setup`, and switch to `CSV Import`.
   - Click `Load Example CSV`, verify `Commit Import` stays disabled before previewing (`Run Preview Import to verify rows before committing.`), then click `Preview Import`.
   - Confirm preview shows `3 to add · 0 duplicates skipped` (`Mark Villanueva`, `Liza Villanueva`, `Paul Gomez`), then click `Commit Import`.
   - Confirm confirmation message (`Imported 3 members (0 duplicates skipped).`), close Setup (`Done`), and verify all 3 imported names appear in `People`.

3. **Member Edit (`People`)**
   - Click `Edit` on `Paul Gomez`, update `Phone Number` (and/or `Role`), and submit (`Save`).
   - Reload `/`, navigate back to `People`, and confirm the edited field persists via UI and D1 `members` table.

4. **One-Tap Invite Link & Second Usher Activation (`Church Setup → Team`)**
   - Open `Setup` → `Team`, select role `Usher (Check-In only)` and enter an optional invite email, then click `Create Invite Link`.
   - Read the generated `/setup?token=...` URL from the `One-time invite link` card.
   - Open the invite URL in a **second isolated browser session** (`playwright-cli -s=ca-<runId>-u2 open <inviteUrl>`), verify heading `Activate Your Account` and `USHER` role badge, enter display name + password, and click `Save & Continue`.
   - Confirm the second browser lands on `/` with `Doorway Preferences and Account` visible and zero `Primary navigation` admin tabs.

## Expected D1 side effects

- `SELECT email, role, is_active FROM users ORDER BY created_at;` shows both the bootstrapped `admin` and activated `usher`.
- `SELECT full_name, role, contact_number FROM members WHERE full_name IN ('Mark Villanueva', 'Liza Villanueva', 'Paul Gomez');` confirms imported and edited rows.
- `SELECT token_type, accepted_at IS NOT NULL AS accepted FROM auth_tokens ORDER BY created_at DESC LIMIT 1;` confirms `accepted = 1`.
