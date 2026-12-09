# Project Specification: Mobile-First Church Attendance Tracker (PWA)

## 1. Concept & Goal
Build a lightweight, mobile-first web application (PWA) for tracking weekly church attendance for a congregation of ~50–100 people. It replaces paper sign-in sheets and QR code scanning with a fast, single-tap usher roster backed by a relational database.

The primary operational workflow is **"mark present, infer absent"**: 1–2 ushers tap names on their phones as people arrive. Once the service begins, an usher triggers "Close Service," which logs all remaining unchecked members as absent.

---

## 2. Tech Stack
- **Frontend:** SvelteKit (Svelte 5 Runes), TypeScript, Tailwind CSS
- **Backend / Database:** Supabase (PostgreSQL + Auth)
- **Offline Support:** Service Worker (PWA) + `localStorage` / IndexedDB mutation queue for unreliable venue Wi-Fi
- **Deployment:** Static/SSR adapter (Vercel, Cloudflare Pages, or Docker/Node)

---

## 3. Database Schema (PostgreSQL)
Design and migrate the following relational tables:

1. **`households`**
   - `id` (uuid, PK)
   - `family_name` (text, not null)
   - `created_at` (timestamptz)

2. **`members`**
   - `id` (uuid, PK)
   - `household_id` (uuid, FK -> `households.id`, nullable)
   - `full_name` (text, not null)
   - `role` (enum/text: `'member'`, `'regular_visitor'`, `'first_timer'`)
   - `contact_number` (text, nullable)
   - `is_active` (boolean, default `true`)
   - `created_at` (timestamptz)

3. **`services`**
   - `id` (uuid, PK)
   - `service_date` (date, not null)
   - `event_type` (text, default `'Sunday Worship'`)
   - `status` (enum/text: `'open'`, `'closed'`, default `'open'`)
   - `created_at` (timestamptz)

4. **`attendance_logs`**
   - `id` (uuid, PK)
   - `service_id` (uuid, FK -> `services.id`, not null)
   - `member_id` (uuid, FK -> `members.id`, not null)
   - `status` (enum/text: `'present'`, `'absent'`, not null)
   - `checked_in_at` (timestamptz, nullable)
   - *Unique constraint on `(service_id, member_id)`*

5. **`follow_ups`** (Optional tracking for pastoral care)
   - `id` (uuid, PK)
   - `member_id` (uuid, FK -> `members.id`)
   - `resolved_at` (timestamptz)
   - `notes` (text)

---

## 4. Core Features & Views

### A. Check-In Tab (Default View)
- **Active Service Selector:** Automatically opens or creates today's service; allows switching between dates/event types.
- **Instant Search & Filters:** Sticky search bar + filter chips (`All`, `Unchecked`, `Present`, `Visitors`).
- **Two View Modes:**
  - **Families View (Default):** Groups members into household cards with a single **"Check In All"** button per family to check in 3–5 people in one tap.
  - **A–Z View:** Flat alphabetical list for fast individual lookup.
- **Optimistic Single-Tap Toggle:** Tapping a member immediately toggles their state (`present` <-> unchecked) with instant visual feedback and syncs in the background.
- **Quick-Add Visitor (`+ Visitor`):** Floating action button or top-bar button opening a minimal bottom sheet (Name, Contact Number, Role) that creates the member and marks them `present` in one submit.
- **Close Service Action:** Button that prompts for confirmation, marks all active unchecked members as `absent` for the current `service_id`, and locks the service as `closed` (with an option to reopen for latecomers).

### B. Offline-First Sync Queue
- Display a compact connection/sync status indicator in the header (`Synced`, `Offline — X queued`, `Syncing...`).
- If a check-in toggle or visitor creation happens offline, persist the mutation in local storage/IndexedDB and flush it automatically once connectivity returns.

### C. Follow-Up Tab (Absentee Streaks)
- Query a PostgreSQL view or RPC that identifies active members who have been marked `absent` for **2 or more consecutive `closed` Sunday services**.
- Display consecutive weeks missed, last attended date, and quick-action buttons (`Call` via `tel:`, `SMS` via `sms:`, and `Mark Contacted`).

### D. Reports & Export Tab
- Live headcount summary for the selected service (Total Present, Absent, First-Timers, Attendance Rate %).
- Multi-week attendance trend chart (last 6–8 services).
- One-tap **Export CSV** button that downloads the attendance matrix for non-technical church admins.

---

## 5. UI / UX Guidelines
- **Mobile-first ergonomics:** Designed for one-handed use on a phone screen at a church doorway. Minimum 48px touch targets.
- **Visual design:** Clean, high-contrast dark mode using off-black (`#0F1115`) surfaces and off-white (`#F4F4F5`) typography, with clear semantic accents (emerald for checked-in, amber for follow-up alerts).
- **Zero clutter:** Avoid heavy tables on mobile; use compact cards, bottom sheets, and a fixed bottom navigation bar (`Check-In`, `Follow-Up`, `Reports`).

---

## 6. Execution Plan
1. Propose the project folder structure and SQL migration file (including the absentee streak SQL view and a seed script with 50 sample members grouped into ~15 households across 4 past services).
2. Confirm the schema and setup before scaffolding the frontend components.
3. Build the Check-In view with optimistic updates and offline queue first, then implement the Follow-Up and Reports tabs.