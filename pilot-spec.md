# Pilot Launch & Operations Specification

> **Status:** Ready for Pre-Sunday Dry Run & Live Pilot (Sundays 1–2)  
> **Live Worker URL:** https://church-attendance.chamberamen.workers.dev  
> **Primary Database:** Cloudflare D1 `church-attendance-db` (`f44b3145-81e3-4df3-8efe-dccb39a31842`, APAC)  
> **Related Docs:** [project-spec.md](./project-spec.md) · [README.md](./README.md) · [verify-church-attendance](.agents/skills/verify-church-attendance/SKILL.md)

---

## 1. Current Production Baseline

Verified live as of `2026-12-10`:

- **Deployment & Auth:** Deployed on Cloudflare Workers (`APP_NAME = "Church Attendance"`, `DEFAULT_TIMEZONE = "Asia/Manila"`). Bootstrapped with `1` admin user (`needsBootstrap: false`).
- **Authentication Mode:** **1-Tap Invite Links + Email/Password** (`PBKDF2-SHA256`, 90-day `HttpOnly` sessions). Google OAuth (`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`) is intentionally omitted (`googleEnabled: false`), hiding Google Sign-In UI automatically.
- **Congregation Roster:** `39` members across `7` households imported cleanly into remote D1; `0` recorded services (`services = 0`).
- **Google Sheets Mirror:** Dedicated Production Google Sheet connected via Service Account secrets (`status = 'ok'`, `last_error = null`).
- **Automated Verification:** CI workflow in [.github/workflows/ci.yml](./.github/workflows/ci.yml) (`lint`, `check`, `test`, `build`); `oxlint` (`0` issues), `svelte-check` (`0` issues), Vitest (`27/27`), and all 7 Playwright E2E feature recipes passing via [verify-app.mjs](.agents/skills/verify-church-attendance/scripts/verify-app.mjs).

---

## 2. Pre-Sunday Execution Checklist

### Step A — Sync GitHub Repository
Push the remote D1 binding commit (`2cf6ca6` on `wrangler.jsonc`) to `origin/main` so GitHub CI matches production:

```powershell
git push
```

- Local `.wrangler/state` stays intentionally unmigrated for this `database_id`; local verification continues to use isolated disposable D1 runs via [verify-app.mjs](.agents/skills/verify-church-attendance/scripts/verify-app.mjs).

---

### Step B — Invite Doorway Ushers & Install Phone PWAs
1. Sign in as admin on https://church-attendance.chamberamen.workers.dev.
2. Open **People → Setup → Team → Generate 1-Tap Invite Link**.
3. Create `Usher (Check-In only)` invite links for 1–2 doorway ushers and send each link via Messenger/SMS.
4. Have each usher open their `/setup?token=...` link on their phone (`iOS Safari` or `Android Chrome`), set their name & 8+ character password, and install to Home Screen:
   - **iOS Safari:** **Share → Add to Home Screen** (uses `/apple-touch-icon.png` + `apple-mobile-web-app-capable`).
   - **Android Chrome:** **Install App** / **Add to Home Screen** (uses `/manifest.webmanifest` + PNG / maskable icons).

---

### Step C — Real-Phone 2-Device Dry Run
Conduct one simulated check-in session across 2 real phones (e.g., iOS + Android) before Sunday 1:

1. **Live Multi-Usher Concurrency:** Open a test service from the admin phone, confirm both phones show `Live · 2`, tap check-ins on Phone 2, and verify Phone 1 updates via WebSocket without manual reload.
2. **Offline Resilience & Cold Reload:** Enable **Airplane Mode** on one usher phone, add a dummy first-timer (`+ Visitor`) and tap a member, verify the `Offline · N` outbox badge and offline close-service guard, force-close/reopen (or reload) the PWA while still offline to confirm Service Worker + IndexedDB restoration, then reconnect and confirm automatic flush to `Live` / `Synced`.
3. **End-of-Service & Mirror Check:** Close the test service (`Confirm Close`), reopen it (`Reopen Service for Edits`), check **Reports → Export CSV** (verifying private notes never export), and tap **Reports → Sync Now** to confirm the Production Google Sheet updates cleanly (`Attendance Matrix`, `Service Summary`, `Directory`).

---

### Step D — Pre-Sunday Clean-Slate Reset
After the dry run passes, wipe only the dry-run test service (and any dummy dry-run visitor) so Sunday 1 begins at `0` services:

```powershell
# Remove dry-run services (ON DELETE CASCADE clears test attendance_logs & follow_ups)
npx wrangler d1 execute DB --remote --command "DELETE FROM services;"

# Also delete any dummy visitor created during the dry run (replace name before running)
npx wrangler d1 execute DB --remote --command "DELETE FROM members WHERE full_name = '<DRY_RUN_VISITOR_NAME>';"
```

Then open **Reports → Sync Now** once in the live app (`values:batchClear` clears `A1:ZZ5000` and rewrites all 3 tabs cleanly from D1, leaving the Production Sheet with `0` test services and your `39` real members).

Verify clean state before Sunday:

```powershell
npx wrangler d1 execute DB --remote --command "SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM members) AS members, (SELECT COUNT(*) FROM services) AS services;"
```

---

## 3. Pilot Sundays 1–2 Operating Rules (Code Freeze)

- **Code Freeze:** Hold all feature additions, styling tweaks, and unscheduled deploys across **Pilot Sundays 1 and 2** unless an urgent doorway-blocking bug occurs.
- **Real-Doorway Observation Log:** Record actual friction from ushers and leadership after Sundays 1–2, including:
  - Time/tap comfort during peak doorway arrival (~50–100 congregation)
  - Accuracy of **Families** grouping and quick visitor intake spelling/duplicates
  - Phone sleep/lock-screen WebSocket reconnect behavior and offline flush smoothness on venue Wi-Fi/cellular
  - Utility of **Pastoral Follow-Up** (`Absentee Streaks`, `First-Timer Welcomes`, `Snooze`) and leadership readability of the mirrored Google Sheet

---

## 4. Explicitly Deferred Until Post-Pilot Review

The following items are intentionally deferred until after Pilot Sundays 1–2 field feedback is collected:

- **Google OAuth (`Continue with Google`):** Skipped in favor of 1-tap invite links + password auth (`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` left unset).
- **Self-hosted web fonts:** App relies on system sans-serif fallback offline (`Bricolage Grotesque` / `Public Sans` load when online).
- **Automated scheduled D1 backups:** Off-platform visibility relies on the live Google Sheets mirror + manual **Export CSV** + Cloudflare D1 Time Travel for now.
- **GitHub Actions auto-deploy:** CI stays check-only; deploys stay manual via `npm run deploy`.
- **New product scope:** Wait for real Sunday doorway bottlenecks before adding features (e.g., kids/ministry check-in, custom domain, custom pastoral fields).
