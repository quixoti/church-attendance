# PWA offline cold-start & 2-usher WebSocket concurrency verification

Verifies installable PWA assets/Service Worker shell caching, offline cold reload behavior, and real-time multi-usher updates via the `AttendanceRoom` Durable Object.

## Preconditions

- Built Worker (`npm run build`) launched via `verify-app.mjs launch` (seeded) and confirmed healthy with `doctor`.
- Run against `http://127.0.0.1:8799` (a secure context where `navigator.serviceWorker` and Cache Storage are active in Chromium).

## Core flow

1. **Manifest, Icons, OG Card & Service Worker Cache Registration**
   - Verify `GET /manifest.webmanifest` returns `200` with PNG icons (`/icon-192.png`, `/icon-512.png`, `/icon-maskable-512.png`) and each referenced icon returns `200`.
   - Verify `/apple-touch-icon.png` and `/og-card.png` return `200`, and `/login` renders `og:title`, `og:description`, `og:image`, and `twitter:card` tags.
   - Sign in as admin (`pastor@church.local`) on session `ca-<runId>`, wait until `navigator.serviceWorker.ready` resolves and `caches.keys()` contains a `church-attendance-*` cache holding `/`.
   - **Redirect cache safety check**: In an unauthenticated context visiting `/` (which redirects `302` → `/login`), verify the Service Worker never caches `/login` under cache key `'/'`.

2. **Offline Cold-Start Navigation**
   - While authenticated on `/` and after confirming `/` is in Cache Storage, open today's `Sunday Worship` service if not yet open (`Open Today`).
   - Switch connectivity offline via `playwright-cli -s=ca-<runId> network-state-set offline`.
   - Reload `/` (`page.reload()` or open `http://127.0.0.1:8799/` in a second tab of the offline context).
   - Confirm the doorway Check-In UI loads from the Service Worker shell + IndexedDB `Snapshot` (not `/login` and not a browser offline error page) and displays `Offline` in `SyncStatusPill`.
   - Restore online connectivity via `playwright-cli -s=ca-<runId> network-state-set online`.

3. **2-Usher Concurrent WebSocket Sync**
   - Open a second isolated browser session (`ca-<runId>-u2`, viewport `390x844`) and sign in as usher (`hannah@church.local` / `church1234`).
   - Wait until both sessions connect to `/api/ws` and `SyncStatusPill` shows `Live · 2` on both devices.
   - In session 2 (`ca-<runId>-u2`), tap `Benjamin Aquino` to check him in.
   - Without reloading session 1 (`ca-<runId>`), wait for session 1 to update `Benjamin Aquino` to `aria-pressed="true"` (`Aquino Family` updates to `1/3 present`) over the Durable Object `attendance_updated` broadcast.

## Expected D1 side effects

- `SELECT m.full_name, al.status FROM attendance_logs al JOIN members m ON m.id = al.member_id WHERE m.full_name = 'Benjamin Aquino' ORDER BY al.updated_at DESC LIMIT 1;` shows `status = 'present'`.
