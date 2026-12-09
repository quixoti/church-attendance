# Offline check-in, visitor intake & sync

Offline check-in preserves doorway check-ins and new visitors in IndexedDB while venue Wi-Fi drops, blocks premature closing while unsynced items remain for that service, and flushes queued mutations automatically on reconnect.

## Sub-features

- `offline-queue` queues single check-ins and family taps while `network-state-set offline`, showing `Offline · N` in the header pill.
- `offline-visitor-sheet` adds a new First-Timer or Regular Visitor (single or multi-member family) via `+ Visitor` while offline and immediately displays them checked in.
- `close-service-guard` disables/blocks closing a service when offline or while queued outbox mutations for that service remain unsynced.
- `reconnect-flush` drains the outbox on `network-state-set online`, restores `Synced` / `Live`, and writes visitor households plus check-ins into D1.

## How to get to it (user POV)

- Tap any member row or `Check In All` while the phone is offline.
- Tap the floating `+ Visitor` button at the bottom-right of the `Check-In` screen.

## Driving it with playwright-cli

Preconditions:

- Authenticated on `/` with an open service active on screen (`OPEN` badge visible) so bootstrap data and service worker/snapshot are loaded in IndexedDB.

- **Go offline.** Run `playwright-cli -s=<sessionName> network-state-set offline` and trigger browser offline visibility (`eval "() => window.dispatchEvent(new Event('offline'))"` only if Chromium waits to fire the event; verify the header pill reads `Offline`).
- **Queue check-in + visitor while offline.** Tap an unchecked member row and click `+ Visitor`. In `Quick-Add Visitor`, fill `Full name *` with `Elena Offline`, keep `First-Timer` pressed, and click `Add & Check In`.
- **Observe optimistic & outbox UI.** Header pill increments (`Offline · 2`), `Elena Offline` appears checked in under `Families` / `A–Z`, and `Switch or End Service` displays the offline lock notice preventing premature close.
- **Capture offline proof.** Save `snapshot` and `<evidenceDir>/offline-queued.png`.
- **Reconnect and verify flush.** Run `playwright-cli -s=<sessionName> network-state-set online` (`window.dispatchEvent(new Event('online'))` if needed), wait for `SyncStatusPill` to settle on `Live` or `Synced`, and run `verify-app.mjs query-db --sql "SELECT m.full_name, m.role, al.status FROM members m JOIN attendance_logs al ON al.member_id = m.id WHERE m.full_name = 'Elena Offline';"`. Confirm the row exists in D1 with `status = 'present'`.
- **Proof.** Capture `<evidenceDir>/offline-synced.png` after reload showing `Elena Offline` persisted from server bootstrap.

## Gotchas

- Going offline *before* `/login` or before any service is opened prevents creating a brand-new `service_id` (new services require server creation online). Always ensure an open service is loaded first.
- Wait for `SyncStatusPill` to leave `Offline · N` / `Syncing...` and show `Live` or `Synced` before querying D1.
