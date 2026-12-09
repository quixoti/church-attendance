# Project Specification: Mobile-First Church Attendance Tracker (PWA)

> **Status:** Finalized Specification (refined from [project-idea.md](./project-idea.md))  
> **Target Scale:** Single congregation (~50–100 active people + visitors)  
> **Operating Cost Target:** **\$0/month** (Cloudflare Free Tier + Google APIs Free Tier, no pausing, no credit-card dependency)

---

## 1. Concept & Operational Goals

Build a fast, mobile-first Progressive Web App (PWA) for tracking weekly Sunday worship, midweek meetings, and customizable recurring/special church events. It replaces paper sign-in sheets and QR code queues with a single-tap usher roster backed by a relational SQL database and mirrored near-realtime to Google Sheets for non-technical church leaders.

### Core Operational Principles
- **"Mark present, infer absent" (configurable per event):** 2+ ushers tap names or whole households on their phones as people arrive. Closing a service records unchecked eligible members as `absent` (for core services like Sunday Worship) or locks headcount as `present`-only (for optional midweek meetings).
- **Offline-first & concurrent:** Works reliably in church doorways with dead/spotty Wi-Fi, syncs live across multiple ushers' phones when online, and reconciles late offline check-ins safely without data loss.
- **Actionable pastoral care:** Turns attendance logs into automatic **Absentee Streak** and **First-Timer Welcome** follow-up queues while keeping sensitive pastoral notes private.
- **Viewable in Google Sheets:** Non-technical admins can view live-updated attendance tables in Google Sheets without risking corruption of the primary database.

---

## 2. Tech Stack & Architecture (\$0/month)

| Layer | Technology | Why It Fits |
| :--- | :--- | :--- |
| **Frontend PWA** | **SvelteKit (Svelte 5 Runes)**, TypeScript, Tailwind CSS | Tiny bundle, instant reactivity on budget Android/iOS phones, built-in Service Worker support |
| **Offline Storage** | **Service Worker** (static/SPA shell cache) + **IndexedDB** (local roster cache + idempotent outbox) | Cold-starts cleanly with zero signal; survives app reloads while offline |
| **Backend & Hosting** | **Cloudflare Workers** (`*.workers.dev` free HTTPS URL) | Single platform for static PWA + API + WebSockets; **never pauses**; automatic HTTPS for PWA install |
| **Primary Database** | **Cloudflare D1 (SQLite)** | Free tier: 500 MB storage, 5M reads/day, 100k writes/day, **7-day Time Travel recovery** |
| **Realtime + Sheets Batcher** | **Cloudflare Durable Objects (SQLite-backed, Free Plan)** | Free tier: 100k req/day. Broadcasts live check-in events to all connected ushers over WebSockets and debounces Google Sheets sync via Alarms |
| **Viewable Spreadsheet** | **Google Sheets API v4** via free **Google Cloud Service Account** | Signed directly in Workers via Web Crypto JWT (no Node SDK bloat); free 60 writes/min per service account |

### System Data Flow

```mermaid
flowchart LR
    U1["Usher Phone 1 (PWA + IndexedDB)"] <-->|"HTTPS / WebSocket"| DO["CF Durable Object (Live Room + Sync Alarm)"]
    U2["Usher Phone 2 (PWA + IndexedDB)"] <-->|"HTTPS / WebSocket"| DO
    Admin["Pastor / Admin Phone (PWA)"] <-->|"HTTPS / WebSocket"| Worker["CF Worker API (Auth + RBAC)"]
    U1 <-->|"Mutations + Sync"| Worker
    U2 <-->|"Mutations + Sync"| Worker
    Worker <-->|"SQL Reads/Writes"| D1[("Cloudflare D1 (SQLite)")]
    Worker -->|"Broadcast + Mark Dirty"| DO
    DO -->|"Debounced ~20s Alarm (batchUpdate)"| Sheets["Google Sheets (Read-Only Mirror)"]
```

---

## 3. Authentication, Roles & Privacy

### A. Role-Based Access Control (Enforced on Every API Route & WebSocket)
1. **`usher`**
   - Access to **Check-In** tab, `+ Visitor` quick-add, and local device customization preferences only.
   - Cannot view pastoral `follow_ups` notes, cannot access `Follow-Up` / `Reports` / `People` tabs, cannot export CSV, cannot delete members or manage users.
2. **`admin` (Pastor / Church Admin)**
   - Full access to all 4 tabs: **`Check-In`**, **`Follow-Up`**, **`Reports`**, and **`People`**.
   - Manages members, households, event types, assigned groups, team invites, Google Sheets sync, and bulk imports.

### B. Dual \$0 Authentication Flow
1. **Admin Invite Link + Email/Password (Zero External Dependencies):**
   - Admins generate a one-time invite URL (specifying `usher` or `admin`) and share it via Messenger/SMS.
   - The volunteer opens the link, sets a password (hashed via Web Crypto `PBKDF2-SHA256` with per-user salt), and is immediately logged in.
   - Forgot password: Admin generates a 1-tap one-time password-reset link (no paid SMTP/email service required).
2. **Sign in with Google (100% Free OAuth 2.0):**
   - Uses standard non-sensitive scopes (`openid email profile`, no Google Cloud billing account required).
   - Admin allowlists the user's Google email and assigns their role in the `People -> Team` screen.
   - *Note on `*.workers.dev` URLs:* Because domain verification isn't available on the shared `workers.dev` root, the Google OAuth consent screen runs in **Testing mode** (supports up to **100 approved test users** — plenty for church volunteers and leaders). Add each Google-login volunteer to the test-user list in Google Cloud Console once; anyone else can use Invite Link + Password immediately.
3. **First-Run Admin Bootstrap:**
   - When `users` is empty on a fresh deployment, a protected first-run setup flow (guarded by a Worker secret `BOOTSTRAP_SECRET`) creates the initial `admin` account.
4. **Long-Lived Offline-Friendly Sessions:**
   - The Worker issues an **HttpOnly, Secure, SameSite=Lax 90-day session cookie** (stored as hashed session token in D1).
   - The client caches non-sensitive user identity (`id`, `name`, `role`) in IndexedDB so opening the PWA in a dead zone still renders the Check-In screen immediately. If a session expires while offline, queued mutations remain safely stored in IndexedDB and flush after re-authentication (never discarded).

### C. Privacy Boundary
- Private pastoral care data (`follow_ups.notes`, `member_snoozes.reason`) lives **strictly inside D1** and is visible only to `admin` accounts inside the app. It is **never** mirrored to Google Sheets.

---

## 4. Database Schema (Cloudflare D1 / SQLite)

All primary keys use **TEXT UUIDv4** (`crypto.randomUUID()`) so offline clients can safely generate IDs for new households, visitors, and check-ins without server round-trips. Timestamps are stored as ISO-8601 UTC strings (`TEXT`).

### 1. Auth & Team Tables
- **`users`**
  - `id` (TEXT PK)
  - `email` (TEXT NOT NULL UNIQUE, lowercase)
  - `display_name` (TEXT NOT NULL)
  - `role` (TEXT NOT NULL CHECK `role IN ('usher', 'admin')`)
  - `password_hash` (TEXT, nullable — null for Google-only accounts)
  - `google_sub` (TEXT UNIQUE, nullable — linked on first Google sign-in)
  - `is_active` (INTEGER NOT NULL DEFAULT `1`)
  - `created_at` (TEXT NOT NULL)
- **`sessions`**
  - `id` (TEXT PK — SHA-256 hash of cookie token)
  - `user_id` (TEXT NOT NULL FK → `users.id` ON DELETE CASCADE)
  - `expires_at` (TEXT NOT NULL)
  - `created_at` (TEXT NOT NULL)
- **`auth_tokens`** *(one-time invite & password-reset links)*
  - `id` (TEXT PK — SHA-256 hash of URL token)
  - `token_type` (TEXT NOT NULL CHECK `token_type IN ('invite', 'password_reset')`)
  - `email` (TEXT, nullable — optional pre-fill for invite; required for reset)
  - `role` (TEXT NOT NULL CHECK `role IN ('usher', 'admin')`)
  - `target_user_id` (TEXT, nullable FK → `users.id` ON DELETE CASCADE)
  - `expires_at` (TEXT NOT NULL)
  - `used_at` (TEXT, nullable)
  - `created_by` (TEXT NOT NULL FK → `users.id`)
  - `created_at` (TEXT NOT NULL)

### 2. Congregation & Roster Tables
- **`households`**
  - `id` (TEXT PK)
  - `family_name` (TEXT NOT NULL)
  - `created_at` (TEXT NOT NULL)
  - `updated_at` (TEXT NOT NULL)
- **`members`**
  - `id` (TEXT PK)
  - `household_id` (TEXT, nullable FK → `households.id` ON DELETE SET NULL)
  - `full_name` (TEXT NOT NULL)
  - `role` (TEXT NOT NULL DEFAULT `'member'` CHECK `role IN ('member', 'regular_visitor', 'first_timer')`)
  - `contact_number` (TEXT, nullable)
  - `messenger_handle` (TEXT, nullable — normalized Facebook username or numeric profile ID for `https://m.me/<handle>`)
  - `is_active` (INTEGER NOT NULL DEFAULT `1`)
  - `created_at` (TEXT NOT NULL)
  - `updated_at` (TEXT NOT NULL)

### 3. Customizable Event Types & Services Tables
- **`event_types`**
  - `id` (TEXT PK)
  - `name` (TEXT NOT NULL UNIQUE — e.g. `'Sunday Worship'`, `'Midweek Meeting'`, `'Youth Night'`)
  - `color` (TEXT NOT NULL DEFAULT `'emerald'` — semantic badge token)
  - `default_weekday` (INTEGER, nullable — `0` = Sun … `6` = Sat, used for smart auto-selection)
  - `close_behavior` (TEXT NOT NULL DEFAULT `'infer_absent'` CHECK `close_behavior IN ('infer_absent', 'present_only')`)
  - `streak_mode` (TEXT NOT NULL DEFAULT `'none'` CHECK `streak_mode IN ('none', 'main_streak', 'own_streak')`)
  - `streak_threshold` (INTEGER NOT NULL DEFAULT `2` CHECK `streak_threshold >= 1`)
  - `include_regular_visitors` (INTEGER NOT NULL DEFAULT `0` — `0` = track `member` only; `1` = track `member` + `regular_visitor`; `first_timer` is **never** auto-marked absent)
  - `audience_scope` (TEXT NOT NULL DEFAULT `'all_eligible'` CHECK `audience_scope IN ('all_eligible', 'assigned_group')`)
  - `sort_order` (INTEGER NOT NULL DEFAULT `0`)
  - `is_active` (INTEGER NOT NULL DEFAULT `1`)
  - `created_at` (TEXT NOT NULL)
- **`event_type_members`** *(used only when `event_types.audience_scope = 'assigned_group'`)*
  - `event_type_id` (TEXT NOT NULL FK → `event_types.id` ON DELETE CASCADE)
  - `member_id` (TEXT NOT NULL FK → `members.id` ON DELETE CASCADE)
  - `PRIMARY KEY (event_type_id, member_id)`
- **`services`**
  - `id` (TEXT PK)
  - `event_type_id` (TEXT NOT NULL FK → `event_types.id`)
  - `service_date` (TEXT NOT NULL — `YYYY-MM-DD`)
  - `title` (TEXT, nullable — optional label e.g. `"Easter Sunday"`)
  - `status` (TEXT NOT NULL DEFAULT `'open'` CHECK `status IN ('open', 'closed')`)
  - `closed_at` (TEXT, nullable)
  - `closed_by` (TEXT, nullable FK → `users.id`)
  - `created_at` (TEXT NOT NULL)
  - *Unique index on `(event_type_id, service_date)`* (allows multiple different event types on the same day without duplicate services of the same type)

### 4. Attendance, Pastoral Follow-Up & Sync Tables
- **`attendance_logs`**
  - `id` (TEXT PK)
  - `service_id` (TEXT NOT NULL FK → `services.id` ON DELETE CASCADE)
  - `member_id` (TEXT NOT NULL FK → `members.id` ON DELETE CASCADE)
  - `status` (TEXT NOT NULL CHECK `status IN ('present', 'absent', 'excused')`)
  - `is_late` (INTEGER NOT NULL DEFAULT `0`)
  - `checked_in_at` (TEXT, nullable)
  - `updated_by` (TEXT, nullable FK → `users.id`)
  - `updated_at` (TEXT NOT NULL)
  - *Unique index on `(service_id, member_id)`*
- **`follow_ups`** *(Admin/Pastor only — never exported to shared Sheets)*
  - `id` (TEXT PK)
  - `member_id` (TEXT NOT NULL FK → `members.id` ON DELETE CASCADE)
  - `kind` (TEXT NOT NULL CHECK `kind IN ('absentee_streak', 'first_timer_welcome')`)
  - `streak_key` (TEXT NOT NULL — `'main'` for main church streak, `event_type_id` for `own_streak`, or `'first_timer'`)
  - `anchor_service_id` (TEXT NOT NULL FK → `services.id` — the latest missed service or first-visit service that triggered this follow-up)
  - `resolved_at` (TEXT NOT NULL)
  - `resolved_by` (TEXT NOT NULL FK → `users.id`)
  - `notes` (TEXT, nullable)
- **`member_snoozes`** *(Admin/Pastor only — pauses absentee alerts & auto-marks `excused` on Close Service)*
  - `id` (TEXT PK)
  - `member_id` (TEXT NOT NULL FK → `members.id` ON DELETE CASCADE)
  - `event_type_id` (TEXT, nullable FK → `event_types.id` ON DELETE CASCADE — `NULL` applies to all events)
  - `snoozed_until` (TEXT NOT NULL — `YYYY-MM-DD` inclusive)
  - `reason` (TEXT, nullable — e.g. `"Family vacation"`, `"Hospitalized"`)
  - `created_by` (TEXT NOT NULL FK → `users.id`)
  - `created_at` (TEXT NOT NULL)
- **`processed_mutations`** *(idempotency guard for offline retry safety, periodically pruned after 30 days)*
  - `mutation_id` (TEXT PK)
  - `user_id` (TEXT NOT NULL)
  - `processed_at` (TEXT NOT NULL)
- **`sync_state`** *(single-row or keyed status for Google Sheets mirror)*
  - `key` (TEXT PK — e.g. `'google_sheets'`)
  - `last_synced_at` (TEXT, nullable)
  - `status` (TEXT NOT NULL DEFAULT `'idle'` CHECK `status IN ('idle', 'syncing', 'ok', 'error')`)
  - `last_error` (TEXT, nullable)

### Default Pre-Seeded Event Types
| Event Type | Default Day | Close Behavior | Streak Mode | Threshold | Tracked Roles | Audience |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Sunday Worship** | Sunday (`0`) | `infer_absent` | `main_streak` | `2` | `member` only | `all_eligible` |
| **Midweek Meeting** | Wednesday (`3`) | `present_only` | `none` | — | — | `all_eligible` |

Admins can create additional weekly or special event types at any time (e.g. *Youth Night* with `infer_absent` + `own_streak` + `audience_scope = 'assigned_group'`). Anyone in the church can still be searched and checked into any service as a guest even if they are not in its `assigned_group`.

---

## 5. Absentee Streak & Follow-Up Logic

### A. Close Service Rules
When an usher or admin triggers **Close Service** for a `service`:
1. If `event_types.close_behavior = 'present_only'`: simply lock `services.status = 'closed'`, `closed_at = now`. No `absent` rows are generated.
2. If `event_types.close_behavior = 'infer_absent'`:
   - Find all active members (`members.is_active = 1`) who:
     - Have `role = 'member'` (or also `'regular_visitor'` if `include_regular_visitors = 1`) — **`first_timer` is always excluded**, AND
     - Match the audience (`audience_scope = 'all_eligible'` OR present in `event_type_members`), AND
     - Have no existing `attendance_logs` row for this `service_id`.
   - For each remaining person:
     - If they have an active `member_snoozes` row where `snoozed_until >= service.service_date` (matching `event_type_id` or `NULL`), insert `status = 'excused'`.
     - Otherwise, insert `status = 'absent'`.
   - Lock `services.status = 'closed'`.

### B. Absentee Streak Computation (SQLite Window Query)
Computed separately for:
1. **`streak_key = 'main'`**: All closed services whose `event_types.streak_mode = 'main_streak'`, ordered newest-first by `service_date`.
2. **`streak_key = <event_type_id>`**: For each active event type with `streak_mode = 'own_streak'`, its closed services ordered newest-first.

For each active member in a streak stream:
- Walk backward from the most recent closed service in that stream where the member has a log row (`present`, `absent`, or `excused`):
  - **`excused`** rows are neutral (do not increment the missed streak and do not hide active snoozes).
  - Count consecutive **`absent`** services before the most recent **`present`** service.
- A member appears in the **Absentee Streaks** queue if:
  1. `consecutive_absent >= streak_threshold`, AND
  2. They are not currently snoozed (`snoozed_until >= today`), AND
  3. No `follow_ups` row exists for `(member_id, kind='absentee_streak', streak_key, anchor_service_id = latest_missed_service_id)`.
- **Re-trigger behavior:** Clicking **Mark Contacted** saves `anchor_service_id = latest_missed_service_id`. That clears the alert for the current streak; if they miss *another* closed service next week (or return and miss 2+ weeks months later), `latest_missed_service_id` changes and the member automatically re-enters the Follow-Up queue.

### C. First-Timer Welcome Queue
- Lists active members with `role = 'first_timer'` who were marked `present` at any service within the **last 14 days** and do not yet have a `follow_ups` row with `kind = 'first_timer_welcome'`.

---

## 6. Offline-First & Multi-Usher Concurrency Architecture

### A. Explicit Idempotent Mutations (Never Blind Toggles)
Every doorway action writes an explicit intent to the IndexedDB `outbox` with a client-generated `mutation_id` (UUID) and `client_ts`:
- `set_present { service_id, member_id, checked_in_at }`
- `clear_checkin { service_id, member_id }`
- `mark_late_present { service_id, member_id, checked_in_at }`
- `create_visitor_household { household_id?, family_name?, members: [{ id, full_name, role, contact_number, messenger_handle }], service_id, checked_in_at }`

### B. Conflict Resolution & Race Conditions
- **Concurrent ushers on an `open` service:** Server applies idempotent upsert/delete and broadcasts the normalized row change via the Durable Object WebSocket room. Two ushers tapping the same person both send `set_present` — never accidentally unchecking them.
- **Offline check-in vs. Close Service race:** If Usher A taps `set_present` while offline and Usher B closes the service (inserting `absent`), when Usher A reconnects, the server **upgrades `absent → present`** (preserving `checked_in_at` and setting `is_late = 1` if `checked_in_at > closed_at`). Real attendance is never dropped.
- **Latecomers on a `closed` service:** Tapping an `absent` member on a closed service shows a 1-tap confirmation (*"Mark [Name] as Present (Late)?"*), sending `mark_late_present` without needing to unlock the entire service. A `Reopen Service` button is also available.
- **Offline visitor family creation:** Because `household_id` and `member_id` are UUIDv4s generated on the client, an usher can create a new visiting family offline, immediately see them checked in locally, and flush them atomically when connectivity returns.

### C. Connection & Sync Status Pill (Header)
- `Live` / `Synced` (with live peer count when 2+ ushers are connected, e.g. `Live • 2 ushers`)
- `Offline — X queued` (amber badge)
- `Syncing...` (animated pulse while flushing outbox)

---

## 7. Core Features & Views

Bottom navigation adapts automatically to the user's role:
- **Usher:** Single focused Check-In experience (no extra tab clutter) + header Settings/Preferences button.
- **Admin:** Fixed 4-tab bottom nav (`Check-In`, `Follow-Up`, `Reports`, `People`).

### A. Check-In Tab (`usher` + `admin`)
- **Smart Active Service Bar:** Auto-selects or offers 1-tap creation of today's service matching the current weekday (`default_weekday`), with a quick picker to switch dates or create/switch to any Event Type.
- **Sticky Search & Filter Chips:** Instant client-side filtering across names and family names + chips (`All`, `Unchecked`, `Present`, `Visitors`).
- **Two View Modes:**
  - **Families View (Default):** Household cards with member pills and a single **"Check In All"** button per household (shows checked count e.g. `2/4`), plus a clean **"Individuals"** group at the bottom for members with `household_id = NULL`.
  - **A–Z View:** Flat alphabetical list for fast individual lookup.
- **Quick-Add Visitor (`+ Visitor`):** FAB or top-bar button opening a lightweight bottom sheet:
  - Fields: Full Name, Role (`first_timer` default or `regular_visitor`), Contact Number (optional), Messenger Handle (optional).
  - Optional **"+ Add another family member"** button inside the same bottom sheet (auto-creates a `household` using the family name) to check in an entire visiting family in one submit.
- **Close Service Action:** Shows a confirmation summary (e.g. *"64 Present · 18 active members will be marked Absent"* or *"Headcount Only — locks 22 Present"*), locks the service, triggers immediate Google Sheets sync, and supports latecomer 1-tap override or full Reopen.

### B. Follow-Up Tab (`admin` only)
- **Absentee Streaks Section:** Cards sorted by highest streak first, showing member name, **Event Badge** (e.g., `Sunday Worship · 3 missed` or `Youth Night · 2 missed`), and last attended date.
- **First-Timer Welcomes Section:** Cards for recent `first_timer` guests (last 14 days) with visit date and household info.
- **Quick-Action Buttons on Every Card:**
  - `Call` (`tel:<contact_number>`)
  - `SMS` (`sms:<contact_number>`)
  - `Messenger`: opens `https://m.me/<messenger_handle>` directly when saved; if blank, copies a customizable check-in greeting + member name to the clipboard and opens Messenger (`https://m.me/`).
  - `Mark Contacted` / `Mark Welcomed` (optional short pastoral note saved privately in D1).
  - `Snooze / Excused` (pick resume date + optional reason like *"Out of town"* — pauses alerts and marks future services `excused` until that date).

### C. Reports Tab (`admin` only)
- **Live Headcount Summary:** Total Present, Members, Regular Visitors, First-Timers, Absent, Excused, and Attendance Rate % for the selected service.
- **Multi-Week Trend Chart:** Clean responsive chart of the last 6–8 services, filterable by Event Type (`Sunday Worship`, `Midweek Meeting`, etc.).
- **Member Attendance Profile:** Tapping any member (from Reports or People) opens a slide-up sheet showing their personal attendance history, attendance %, active streaks, and past pastoral follow-ups.
- **One-Tap Export CSV:** Downloads the attendance matrix for the selected Event Type / date range.
- **Google Sheets Mirror Status Card:** Shows last sync time, health badge, direct link to open the Google Sheet, and a manual **"Sync Now"** button.

### D. People Tab (`admin` only)
- **Members & Households:** Searchable directory with full CRUD, move between households, archive/restore inactive members, and 1-tap role promotion (`first_timer` → `regular_visitor` → `member`).
- **Event Types & Groups Manager:** Add/edit/archive event types, configure `close_behavior`, `streak_mode`, `streak_threshold`, `include_regular_visitors`, and manage the `assigned_group` checklist when `audience_scope = 'assigned_group'`.
- **Team & Invites:** View ushers/admins, copy 1-tap Invite Links or Password Reset Links, add/remove Google Sign-In allowlist emails, deactivate accounts.
- **Bulk Roster Import:** One-way import from CSV (or pasted/fetched Google Sheet roster template) with dry-run preview before inserting households and members.

---

## 8. Google Sheets Mirror Specification

- **Sync Strategy:** One-way mirror (`D1 → Google Sheets`), triggered automatically via the Durable Object's **~20-second debounced Alarm** after check-ins/roster edits, **immediately** on `Close Service`, and on demand via **"Sync Now"**.
- **Quota Safety:** Uses `spreadsheets.values.batchUpdate` / `spreadsheets.batchUpdate` so a full refresh of all 3 tabs takes only **1–2 API requests** (far below Google's free 60 writes/min per service account).
- **Tabs Maintained Automatically (read-only mirror; church admins can freely add custom chart/summary tabs alongside them):**
  1. **`Attendance Matrix`** — Top rows show service date, event type, and live headcount totals; body rows list active members (Full Name, Household, Role) with cells `P` (Present), `P (Late)`, `A` (Absent), `E` (Excused), or blank.
  2. **`Service Summary`** — Chronological log: Date, Event Type, Status, Total Present, Members Present, Regular Visitors, First-Timers, Absent, Excused, Attendance Rate %.
  3. **`Directory`** — Active congregation roster: Full Name, Household, Role, Contact Number, Messenger Handle, Last Attended Date.
- **Excluded for Privacy:** `follow_ups` and `member_snoozes` are never written to Google Sheets.

---

## 9. UI / UX & Local Doorway Ergonomics

- **Mobile-first ergonomics:** Designed for one-handed doorway operation with minimum **48px touch targets**, generous tap spacing, bottom sheets, and zero wide tables on phones.
- **Per-Device Local Customization (`localStorage` via Svelte 5 `$state` rune store):**
  - **Theme Mode:** `System` / `Light` / `Dark` (`#0F1115` surface, `#F4F4F5` ink) / **`High-Contrast Sunlight`** (extra-bold ink on crisp white surface for bright sunlit church lobbies).
  - **Accent Color:** Preset palette (Emerald default, Teal, Sky, Indigo, Amber) keeping semantic clarity for checked-in vs. alert states.
  - **Text & Target Scale:** `Normal` vs. `Large` (accessibility boost for older volunteers).
  - **Default Check-In View:** `Families` vs. `A–Z`.
  - **Card Density:** `Compact` (more families on screen) vs. `Comfortable` (larger tap targets).
  - **Haptic Tap Feedback:** Optional `navigator.vibrate(15)` toggle on check-in taps.

---

## 10. Phased Execution Plan

1. **Phase 1 — Project Scaffold, D1 Schema & Seed Data:**
   - Initialize SvelteKit (Svelte 5 + TypeScript + Tailwind CSS) configured for Cloudflare Workers (`@sveltejs/adapter-cloudflare`), `wrangler.jsonc` (D1 + SQLite Durable Object bindings), D1 SQL migrations, streak SQL queries, and a realistic seed script (~50 members in ~15 households, `Sunday Worship` + `Midweek Meeting` + a sample `Youth Night` group event across 4 past services).
2. **Phase 2 — Auth, RBAC & Core API:**
   - Implement Worker session middleware (`usher` vs `admin`), first-run bootstrap, Invite Link + PBKDF2 password auth, Google OAuth 2.0 allowlist flow, and REST endpoints for roster, event types, services, and idempotent attendance mutations.
3. **Phase 3 — Offline-First Check-In PWA & Realtime Durable Object:**
   - Build the Service Worker, IndexedDB cache + mutation outbox, Durable Object WebSocket broadcast room, and the `Check-In` tab (Families + A–Z views, `+ Visitor` family sheet, latecomer-friendly Close Service, and Local Doorway Ergonomics panel).
4. **Phase 4 — Follow-Up, People & Reports Tabs:**
   - Implement the Absentee Streak + First-Timer Welcome queries and cards (with `Call` / `SMS` / `Messenger` + Snooze), Member Attendance Profile drill-down, trend chart, CSV export, and Admin `People` / Event Types / Team / CSV Import screens.
5. **Phase 5 — Google Sheets Near-Realtime Mirror:**
   - Implement Web Crypto Google Service Account JWT signing + Durable Object 20-second Alarm batch sync to the 3 mirrored tabs + manual "Sync Now" + step-by-step zero-cost setup guide for Google Cloud Console & Cloudflare deployment.
