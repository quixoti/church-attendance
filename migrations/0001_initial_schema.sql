-- Initial Cloudflare D1 (SQLite) schema for Church Attendance PWA
-- All primary keys are TEXT UUIDv4 so offline clients can safely generate IDs.
-- Timestamps are ISO-8601 UTC strings (TEXT); dates are YYYY-MM-DD (TEXT).

PRAGMA foreign_keys = ON;

-- 1. Auth & Team
CREATE TABLE IF NOT EXISTS users (
	id TEXT PRIMARY KEY,
	email TEXT NOT NULL UNIQUE,
	display_name TEXT NOT NULL,
	role TEXT NOT NULL CHECK (role IN ('usher', 'admin')),
	password_hash TEXT,
	google_sub TEXT UNIQUE,
	is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
	created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
	id TEXT PRIMARY KEY,
	user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	expires_at TEXT NOT NULL,
	created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS auth_tokens (
	id TEXT PRIMARY KEY,
	token_type TEXT NOT NULL CHECK (token_type IN ('invite', 'password_reset')),
	email TEXT,
	role TEXT NOT NULL CHECK (role IN ('usher', 'admin')),
	target_user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
	expires_at TEXT NOT NULL,
	used_at TEXT,
	created_by TEXT NOT NULL REFERENCES users(id),
	created_at TEXT NOT NULL
);

-- 2. Congregation & Roster
CREATE TABLE IF NOT EXISTS households (
	id TEXT PRIMARY KEY,
	family_name TEXT NOT NULL,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS members (
	id TEXT PRIMARY KEY,
	household_id TEXT REFERENCES households(id) ON DELETE SET NULL,
	full_name TEXT NOT NULL,
	role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'regular_visitor', 'first_timer')),
	contact_number TEXT,
	messenger_handle TEXT,
	is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_members_household_id ON members(household_id);
CREATE INDEX IF NOT EXISTS idx_members_active_role ON members(is_active, role);

-- 3. Customizable Event Types & Services
CREATE TABLE IF NOT EXISTS event_types (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL UNIQUE,
	color TEXT NOT NULL DEFAULT 'emerald',
	default_weekday INTEGER CHECK (default_weekday IS NULL OR (default_weekday >= 0 AND default_weekday <= 6)),
	close_behavior TEXT NOT NULL DEFAULT 'infer_absent' CHECK (close_behavior IN ('infer_absent', 'present_only')),
	streak_mode TEXT NOT NULL DEFAULT 'none' CHECK (streak_mode IN ('none', 'main_streak', 'own_streak')),
	streak_threshold INTEGER NOT NULL DEFAULT 2 CHECK (streak_threshold >= 1),
	include_regular_visitors INTEGER NOT NULL DEFAULT 0 CHECK (include_regular_visitors IN (0, 1)),
	audience_scope TEXT NOT NULL DEFAULT 'all_eligible' CHECK (audience_scope IN ('all_eligible', 'assigned_group')),
	sort_order INTEGER NOT NULL DEFAULT 0,
	is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
	created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS event_type_members (
	event_type_id TEXT NOT NULL REFERENCES event_types(id) ON DELETE CASCADE,
	member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
	PRIMARY KEY (event_type_id, member_id)
);

CREATE TABLE IF NOT EXISTS services (
	id TEXT PRIMARY KEY,
	event_type_id TEXT NOT NULL REFERENCES event_types(id),
	service_date TEXT NOT NULL,
	title TEXT,
	status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
	closed_at TEXT,
	closed_by TEXT REFERENCES users(id),
	created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_services_event_date ON services(event_type_id, service_date);
CREATE INDEX IF NOT EXISTS idx_services_date_desc ON services(service_date DESC);

-- 4. Attendance, Pastoral Follow-Up & Sync State
CREATE TABLE IF NOT EXISTS attendance_logs (
	id TEXT PRIMARY KEY,
	service_id TEXT NOT NULL REFERENCES services(id) ON DELETE CASCADE,
	member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
	status TEXT NOT NULL CHECK (status IN ('present', 'absent', 'excused')),
	is_late INTEGER NOT NULL DEFAULT 0 CHECK (is_late IN (0, 1)),
	checked_in_at TEXT,
	updated_by TEXT REFERENCES users(id),
	updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_service_member ON attendance_logs(service_id, member_id);
CREATE INDEX IF NOT EXISTS idx_attendance_member_id ON attendance_logs(member_id);

CREATE TABLE IF NOT EXISTS follow_ups (
	id TEXT PRIMARY KEY,
	member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
	kind TEXT NOT NULL CHECK (kind IN ('absentee_streak', 'first_timer_welcome')),
	streak_key TEXT NOT NULL,
	anchor_service_id TEXT NOT NULL REFERENCES services(id) ON DELETE CASCADE,
	resolved_at TEXT NOT NULL,
	resolved_by TEXT NOT NULL REFERENCES users(id),
	notes TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_follow_ups_anchor
	ON follow_ups(member_id, kind, streak_key, anchor_service_id);

CREATE TABLE IF NOT EXISTS member_snoozes (
	id TEXT PRIMARY KEY,
	member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
	event_type_id TEXT REFERENCES event_types(id) ON DELETE CASCADE,
	snoozed_until TEXT NOT NULL,
	reason TEXT,
	created_by TEXT NOT NULL REFERENCES users(id),
	created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_member_snoozes_lookup
	ON member_snoozes(member_id, snoozed_until);

CREATE TABLE IF NOT EXISTS processed_mutations (
	mutation_id TEXT PRIMARY KEY,
	user_id TEXT NOT NULL,
	processed_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_processed_mutations_at ON processed_mutations(processed_at);

CREATE TABLE IF NOT EXISTS sync_state (
	key TEXT PRIMARY KEY,
	last_synced_at TEXT,
	status TEXT NOT NULL DEFAULT 'idle' CHECK (status IN ('idle', 'syncing', 'ok', 'error')),
	last_error TEXT
);

-- Seed default event types & initial sync_state row
INSERT OR IGNORE INTO event_types (
	id, name, color, default_weekday, close_behavior, streak_mode,
	streak_threshold, include_regular_visitors, audience_scope, sort_order, is_active, created_at
) VALUES
	(
		'00000000-0000-4000-8000-000000000101',
		'Sunday Worship',
		'emerald',
		0,
		'infer_absent',
		'main_streak',
		2,
		0,
		'all_eligible',
		1,
		1,
		'2026-01-01T00:00:00.000Z'
	),
	(
		'00000000-0000-4000-8000-000000000102',
		'Midweek Meeting',
		'sky',
		3,
		'present_only',
		'none',
		2,
		0,
		'all_eligible',
		2,
		1,
		'2026-01-01T00:00:00.000Z'
	);

INSERT OR IGNORE INTO sync_state (key, last_synced_at, status, last_error)
VALUES ('google_sheets', NULL, 'idle', NULL);
