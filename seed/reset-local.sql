-- Resets local D1 tables cleanly before re-applying migrations and seed data.
PRAGMA foreign_keys = OFF;

DROP TABLE IF EXISTS sync_state;
DROP TABLE IF EXISTS processed_mutations;
DROP TABLE IF EXISTS member_snoozes;
DROP TABLE IF EXISTS follow_ups;
DROP TABLE IF EXISTS attendance_logs;
DROP TABLE IF EXISTS services;
DROP TABLE IF EXISTS event_type_members;
DROP TABLE IF EXISTS event_types;
DROP TABLE IF EXISTS members;
DROP TABLE IF EXISTS households;
DROP TABLE IF EXISTS auth_tokens;
DROP TABLE IF EXISTS sessions;
DROP TABLE IF EXISTS users;
DROP TABLE IF EXISTS d1_migrations;

PRAGMA foreign_keys = ON;
