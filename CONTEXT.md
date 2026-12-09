# Church Attendance

Mobile-first doorway attendance tracking and pastoral follow-up system for a church congregation.

## Language

### Check-In & Sync

**Service**:
A dated gathering instance (for example, Sunday Worship or Midweek Meeting) whose status is either `open` for check-in or `closed`.
_Avoid_: Event instance, session

**Event Type**:
A recurring gathering template that defines schedule weekday, closing rule (`infer_absent` vs `present_only`), streak tracking mode, and roster scope.
_Avoid_: Service template, category

**Check-In**:
Recording a person's attendance outcome (`present`, `absent`, or `excused`) for a specific Service, including whether a check-in arrived after close (`isLate`).
_Avoid_: Attendance entry, tap log

**Snapshot**:
The locally cached server state (active user, households, members, event types, services, and attendance logs) used as the baseline for offline doorway projection.
_Avoid_: Bootstrap payload, cache dump

**Outbox**:
The persistent queue of unsynced check-in and visitor-intake mutations recorded while offline or awaiting delivery; closing a Service must block if any queued mutation for that Service remains in the Outbox.
_Avoid_: Mutation buffer, offline log
