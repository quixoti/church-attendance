import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import {
	ABSENTEE_STREAKS_SQL,
	FIRST_TIMER_WELCOMES_SQL
} from '../src/lib/server/services/follow-ups';
import type { AbsenteeStreakRow, FirstTimerWelcomeRow } from '../src/lib/shared/types';

function createSeededDb(): DatabaseSync {
	const db = new DatabaseSync(':memory:');
	const migrationSql = readFileSync(resolve('migrations/0001_initial_schema.sql'), 'utf8');
	const seedSql = readFileSync(resolve('seed/dev-seed.sql'), 'utf8');
	db.exec(migrationSql);
	db.exec(seedSql);
	return db;
}

describe('D1 schema, seed dataset, and absentee streak SQL', () => {
	it('seeds 50 members across 15 households + 5 individuals and 8 services', () => {
		const db = createSeededDb();
		const memberCount = db.prepare('SELECT COUNT(*) AS cnt FROM members').get() as { cnt: number };
		const householdCount = db.prepare('SELECT COUNT(*) AS cnt FROM households').get() as {
			cnt: number;
		};
		const serviceCount = db.prepare('SELECT COUNT(*) AS cnt FROM services').get() as { cnt: number };

		expect(memberCount.cnt).toBe(50);
		expect(householdCount.cnt).toBe(15);
		expect(serviceCount.cnt).toBe(8);
	});

	it('computes main and own_streak absentee alerts while respecting snoozes, follow_ups, and excused neutrality', () => {
		const db = createSeededDb();
		const rows = db
			.prepare(ABSENTEE_STREAKS_SQL)
			.all('2026-12-06') as unknown as Array<AbsenteeStreakRow>;

		const summary = rows.map((r) => ({
			name: r.fullName,
			event: r.eventTypeName,
			streakKey: r.streakKey,
			missed: r.consecutiveAbsent
		}));

		expect(summary).toEqual([
			{ name: 'Mateo Bautista', event: 'Sunday Worship', streakKey: 'main', missed: 3 },
			{ name: 'Carlos Mendoza', event: 'Sunday Worship', streakKey: 'main', missed: 2 },
			{ name: 'Elena Mendoza', event: 'Sunday Worship', streakKey: 'main', missed: 2 },
			{ name: 'Lorna Navarro', event: 'Sunday Worship', streakKey: 'main', missed: 2 },
			{ name: 'Paolo Santos', event: 'Youth Night', streakKey: '00000000-0000-4000-8000-000000000103', missed: 2 }
		]);

		// Grace Villanueva was already marked contacted on anchor service 2026-11-29
		expect(rows.some((r) => r.fullName === 'Grace Villanueva')).toBe(false);
		// Ramon Navarro is snoozed until 2026-12-15
		expect(rows.some((r) => r.fullName === 'Ramon Navarro')).toBe(false);
		// Joshua Pascual only missed 1 Sunday
		expect(rows.some((r) => r.fullName === 'Joshua Pascual')).toBe(false);
	});

	it('re-triggers a contacted member if they miss another closed service later', () => {
		const db = createSeededDb();
		db.prepare(
			`INSERT INTO services (id, event_type_id, service_date, status, closed_at, closed_by, created_at)
			 VALUES ('40000000-0000-4000-8000-000000000099', '00000000-0000-4000-8000-000000000101', '2026-12-06', 'closed', '2026-12-06T03:00:00.000Z', '10000000-0000-4000-8000-000000000001', '2026-12-06T01:00:00.000Z')`
		).run();

		db.prepare(
			`INSERT INTO attendance_logs (id, service_id, member_id, status, is_late, checked_in_at, updated_by, updated_at)
			 VALUES ('50000000-0000-4000-8000-000000000999', '40000000-0000-4000-8000-000000000099', '30000000-0000-4000-8000-000000000029', 'absent', 0, NULL, '10000000-0000-4000-8000-000000000001', '2026-12-06T03:00:00.000Z')`
		).run();

		const rows = db
			.prepare(ABSENTEE_STREAKS_SQL)
			.all('2026-12-06') as unknown as Array<AbsenteeStreakRow>;
		const grace = rows.find((r) => r.fullName === 'Grace Villanueva');

		expect(grace).toBeDefined();
		expect(grace?.consecutiveAbsent).toBe(3);
		expect(grace?.latestMissedDate).toBe('2026-12-06');
	});

	it('returns recent first-timer welcomes within the 14-day window', () => {
		const db = createSeededDb();
		const welcomes = db
			.prepare(FIRST_TIMER_WELCOMES_SQL)
			.all('2026-11-22') as unknown as Array<FirstTimerWelcomeRow>;

		expect(welcomes.map((w) => w.fullName)).toEqual(['Miguel Flores', 'Trisha Flores']);
	});
});
