---
name: verify-church-attendance
description: End-to-end verification for the Church Attendance SvelteKit + Cloudflare Worker + D1 + Durable Object web app using wrangler dev and playwright-cli. Use after UI, auth, offline-sync, follow-up, report, or Worker changes to prove real user behavior, inspect D1 side effects, and capture visual proof.
---

# Verify Church Attendance

Drives the built Church Attendance Cloudflare Worker (`wrangler dev` backed by isolated D1 SQLite and the `AttendanceRoom` Durable Object) with `playwright-cli` and verifies real D1 persistence.

Read [`features/README.md`](features/README.md) first for baseline preconditions, driving rules, and feature recipes.

## Launch

Start an isolated local Worker instance backed by a disposable D1 database (migrations + [`seed/dev-seed.sql`](../../../seed/dev-seed.sql)) on dedicated port `8799` (never shares state with `.wrangler/state`):

```powershell
node .agents/skills/verify-church-attendance/scripts/verify-app.mjs launch
```

- Reuses `.svelte-kit/cloudflare/_worker.js` when present; pass `--rebuild` after code edits to run `vite build` first.
- Fails immediately if `http://127.0.0.1:8799` already has a listener, preventing collisions with a user dev server.
- Ready means `GET /login` returns HTTP `200` with `Church Attendance` AND `GET /api/auth/me` returns HTTP `200` with `needsBootstrap: false`, confirming D1 bindings are migrated and seeded.
- Prints JSON `{ runId, pid, port, url, persistDir, evidenceDir, sessionName }`. Seeded logins (`church1234`):
  - Admin: `pastor@church.local`
  - Usher: `hannah@church.local`

## Doctor

Run this read-only check before driving or whenever behavior looks unexpected:

```powershell
node .agents/skills/verify-church-attendance/scripts/verify-app.mjs doctor
```

Verifies the tracked `wrangler dev` PID is alive, the disposable `persistDir` and built `_worker.js` exist, `GET /login` serves `Church Attendance`, and `GET /api/auth/me` responds `200` with `needsBootstrap: false`. Exits non-zero if any check fails.

## Drive

1. Open an isolated browser session bound to the run's `sessionName` (`ca-<runId>`) and mobile-first viewport (`390x844`):
   ```powershell
   playwright-cli -s=<sessionName> open <url>/login
   playwright-cli -s=<sessionName> resize 390 844
   ```
2. Capture a `snapshot`, inspect accessible labels (`Email`, `Password`, `Sign In`), fill credentials, submit, and follow the exact steps in the matching [`features/`](features/README.md) recipe:
   ```powershell
   playwright-cli -s=<sessionName> snapshot
   playwright-cli -s=<sessionName> fill <emailRef> pastor@church.local
   playwright-cli -s=<sessionName> fill <passwordRef> church1234
   playwright-cli -s=<sessionName> click <signInButtonRef>
   ```
3. Run offline/reconnect flows natively with `playwright-cli -s=<sessionName> network-state-set offline` and `network-state-set online` (never mock internal store methods).
4. Always pass `--filename=<evidenceDir>/...` on `snapshot` and `screenshot` so artifacts stay outside the workspace (avoid leaving `.playwright-cli/` in the repo).
5. **Windows Job Object / Sandbox note:** Antigravity terminates non-daemon child processes when a `run_command` finishes. Run `launch`, `doctor`, `playwright-cli` (or `playwright-cli run-code --filename=...`), `query-db`, and `finally { cleanup }` within a single `run_command` (`BypassSandbox: true` on Windows so `playwright-cli` can access `Local\ms-playwright\daemon` and `127.0.0.1:8799`).

## Evidence

Save all proof inside `<evidenceDir>` (outside the repo and outside the disposable scratch folder):

- **Proof standards**:
  - Exercise real UI controls on the built Worker (never inject state via store globals or test-only endpoints).
  - Record both the action state (`snapshot` / `screenshot --filename=<evidenceDir>/...`) and the persistent result (reload or second view + D1 row verification).
  - Verify D1 persistence using the read-only query helper:
    ```powershell
    node .agents/skills/verify-church-attendance/scripts/verify-app.mjs query-db --sql "SELECT status, COUNT(*) AS cnt FROM attendance_logs GROUP BY status;"
    ```

## Cleanup

Always tear down after both passing and failing runs:

```powershell
node .agents/skills/verify-church-attendance/scripts/verify-app.mjs cleanup
```

Closes only `<sessionName>`, terminates only the tracked `wrangler dev` process tree by PID, deletes `persist/`, `xdg/`, `wrangler.log`, and `state.json`, and preserves `<evidenceDir>` intact (listing preserved files on stdout). Never kill processes globally by name (`taskkill /IM` or `playwright-cli close-all`).

## Helpers

[`scripts/verify-app.mjs`](scripts/verify-app.mjs):

- `launch [--port 8799] [--run-id <id>] [--evidence-dir <dir>] [--rebuild] [--unseeded]` — migrate, seed (unless `--unseeded`), launch isolated `wrangler dev`, verify readiness (`needsBootstrap: true` when `--unseeded`).
- `doctor [--run-id <id>]` — read-only PID, build, D1, and HTTP check.
- `query-db --sql "<sql>" [--run-id <id>]` — run SQL against the isolated `--persist-to` D1 database cleanly.
- `cleanup [--run-id <id>]` — close browser session, stop tracked PID, remove scratch dir while preserving `evidenceDir`.
