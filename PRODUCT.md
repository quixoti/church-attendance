# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Primary users:** Volunteer doorway ushers checking congregation members and guests in on personal phones as people arrive at church services (one-handed operation across bright entry foyers and dim evening/youth services).
- **Secondary users:** Church pastor and admins (`admin` role) managing services, pre-opening events, reviewing absentee streaks and first-timer follow-ups, importing household rosters, inviting volunteers, and exporting attendance records.
- **Scale & scope:** Single local congregation (~50–100+ active people, `Asia/Manila` timezone), operated internally by church leadership and trained volunteers.

## Product Purpose

Replace paper attendance clipboards and slow QR scanning at the church doorway with a single-tap, offline-first PWA roster built around a **"mark present, infer absent"** workflow: ushers tap arriving individuals or whole families (`Check In All`), services lock cleanly at close to infer absent/excused records, and leadership gets immediate follow-up visibility for consecutive absences and first-time guests without post-service spreadsheet data entry.

## Positioning

A focused, single-congregation doorway tool rather than multi-tenant church SaaS software: purpose-built for 1–2 ushers running real-time concurrent check-ins across unreliable church Wi-Fi (local offline outbox + Cloudflare Durable Object live sync) paired with instant household taps, optimistic undo, and automatic Google Sheets backup.

## Operating Context

- **Doorway check-in shift:** Volunteers select or open today's service (`Sunday Worship`, `Midweek Meeting`, `Youth Night`, or custom event types), filter or search by household or `A–Z`, tap arrivals or `Check In All` per family, add guests via `+ Visitor`, and close the service once started.
- **Spotty venue connectivity:** Ushers frequently move between entry doors and sanctuaries with weak mobile signal; taps must save locally first and sync seamlessly when signal returns.
- **Post-service pastoral care:** Admins review multi-week absentee streaks and un-welcomed first-timers via direct `Call`, `SMS`, `Messenger`, `Snooze`, or `Mark Contacted` actions, plus CSV export and Google Sheets mirroring.
- **Team onboarding & link sharing:** Volunteer accounts are provisioned via one-tap invite tokens shared cleanly over chat (including Facebook Messenger Open Graph previews via `og-card.png`).

## Capabilities and Constraints

- **Runtime & persistence:** Cloudflare Workers SvelteKit application backed by D1 SQLite (`church-attendance-db`), `AttendanceRoom` Durable Objects for live multi-usher WebSocket sync, Service Worker offline app shell caching, and persistent local mutation outbox + snapshot recovery. Local dev command: `npm run dev`.
- **Roles & workflows:** `usher` (doorway check-in, quick-add visitor, preferences) and `admin` (service open/close/reopen, event-type scheduling, household/member CRUD, CSV dry-run import, volunteer invites, follow-up actions, CSV export, and Google Sheets manual/auto sync).
- **Privacy & distribution:** `noindex, nofollow` across HTML routes; authentication required outside `/login`, `/setup`, and invite acceptance; built strictly for internal single-church operation (not public self-check-in or multi-tenant SaaS).
- **Superseded baseline note:** [project-idea.md](project-idea.md) reflects the original pre-build Supabase draft; [wrangler.jsonc](wrangler.jsonc) and [migrations/0001_initial_schema.sql](migrations/0001_initial_schema.sql) reflect the authoritative production architecture.

## Brand Commitments

- **Confirmed product name:** **Shepherd Door** (`APP_NAME` in [wrangler.jsonc](wrangler.jsonc), `og:site_name` in [src/lib/components/MetaHead.svelte](src/lib/components/MetaHead.svelte)).
- **Link sharing & preview:** Maintain reputable Facebook Messenger / Open Graph metadata and preview artwork ([static/og-card.png](static/og-card.png), [src/lib/components/MetaHead.svelte](src/lib/components/MetaHead.svelte)).
- **Voice & terminology:** Clear, warm, non-technical doorway and pastoral language (`Present`, `Absent`, `Excused`, `1st Timer`, `Regular Visitor`, `Pastoral Follow-Up`, `Warm Paper`, `AMOLED`).

## Evidence on Hand

- Production Cloudflare config and bindings: [wrangler.jsonc](wrangler.jsonc) (`DB`, `ATTENDANCE_ROOM`, `APP_NAME`, `DEFAULT_TIMEZONE`).
- Authoritative relational schema & dev fixture seed: [migrations/0001_initial_schema.sql](migrations/0001_initial_schema.sql), [seed/dev-seed.sql](seed/dev-seed.sql), and [tests/](tests/).
- PWA & Open Graph media assets: [static/manifest.webmanifest](static/manifest.webmanifest), [static/icon.svg](static/icon.svg), [static/icon-192.png](static/icon-192.png), [static/icon-512.png](static/icon-512.png), [static/icon-maskable-512.png](static/icon-maskable-512.png), [static/apple-touch-icon.png](static/apple-touch-icon.png), and [static/og-card.png](static/og-card.png).
- **Absences not to fabricate:** No external church customer logos, public testimonials, benchmarks, or multi-tenant pricing tiers exist or should be invented.

## Product Principles

1. **One-handed doorway speed first:** Individual taps, household batch check-ins, and guest intake must resolve immediately without modal ceremony, supported by frictionless undo.
2. **Offline resilience is baseline behavior:** Unreliable venue Wi-Fi must never lose, block, or invert a volunteer's tap; queue status and sync recovery stay transparent.
3. **Mark present, infer absent:** Volunteers only affirm arrivals at the door; absences and excused snoozes are inferred deterministically when closing a service.
4. **Actionable pastoral care without CRM bloat:** Surface consecutive absences and new visitors with direct phone/SMS/Messenger outreach and explicit snooze/contact resolution.
5. **Portable church ownership:** Congregation data stays exportable via instant CSV matrix download and mirrored cleanly to Google Sheets.

## Accessibility & Inclusion

- Designed for mixed-age volunteer ushers using one hand on mobile phones across varied foyer and evening lighting conditions, including scaled text sizes and optional haptic feedback.
- Maintain WCAG AA text and interactive contrast (`>= 4.5:1` text, `>= 3:1` UI graphics), non-color-only state cues, visible keyboard focus indicators, and `>= 44px` touch targets.
