import { revokeUserSessions } from '../auth/sessions';
import type { AuthUser, UserRole } from '../auth/sessions';
import type { SqlDb, SqlPrepared } from '../db/client';
import { HttpError } from '../http-error';
import { normalizeMessengerHandle } from '$lib/shared/contact';
import type {
	AbsenteeStreakRow,
	FirstTimerWelcomeRow,
	MemberRole
} from '$lib/shared/types';
import { noopRoomNotifier } from './room-notifier';
import type { RoomNotifier } from './room-notifier';

export type { AbsenteeStreakRow, FirstTimerWelcomeRow, MemberRole };

/**
 * Computes active absentee streaks across both:
 * 1. The shared `main` stream (`event_types.streak_mode = 'main_streak'`)
 * 2. Independent per-event streams (`event_types.streak_mode = 'own_streak'`)
 *
 * `excused` logs are treated as neutral (they neither break nor increment a streak).
 * Members are suppressed while an active `member_snoozes` row covers `todayIso`
 * or when `follow_ups` already resolved the current `latestMissedServiceId`.
 */
export const ABSENTEE_STREAKS_SQL = `
WITH streak_streams AS (
	SELECT
		'main' AS streak_key,
		NULL AS event_type_id,
		COALESCE(
			(SELECT name FROM event_types WHERE streak_mode = 'main_streak' AND is_active = 1 ORDER BY sort_order ASC LIMIT 1),
			'Sunday Worship'
		) AS stream_name,
		COALESCE(
			(SELECT color FROM event_types WHERE streak_mode = 'main_streak' AND is_active = 1 ORDER BY sort_order ASC LIMIT 1),
			'emerald'
		) AS stream_color,
		COALESCE(
			(SELECT MAX(streak_threshold) FROM event_types WHERE streak_mode = 'main_streak' AND is_active = 1),
			2
		) AS streak_threshold
	WHERE EXISTS (SELECT 1 FROM event_types WHERE streak_mode = 'main_streak' AND is_active = 1)

	UNION ALL

	SELECT
		et.id AS streak_key,
		et.id AS event_type_id,
		et.name AS stream_name,
		et.color AS stream_color,
		et.streak_threshold AS streak_threshold
	FROM event_types et
	WHERE et.streak_mode = 'own_streak'
		AND et.is_active = 1
),
stream_logs AS (
	SELECT
		CASE WHEN et.streak_mode = 'main_streak' THEN 'main' ELSE et.id END AS streak_key,
		al.member_id,
		al.service_id,
		al.status,
		s.service_date,
		s.created_at AS service_created_at
	FROM attendance_logs al
	JOIN services s ON s.id = al.service_id
	JOIN event_types et ON et.id = s.event_type_id
	WHERE s.status = 'closed'
		AND et.is_active = 1
		AND et.streak_mode IN ('main_streak', 'own_streak')
		AND al.status IN ('present', 'absent')
),
last_present AS (
	SELECT
		streak_key,
		member_id,
		MAX(service_date) AS last_attended_date
	FROM stream_logs
	WHERE status = 'present'
	GROUP BY streak_key, member_id
),
trailing_absences AS (
	SELECT
		sl.streak_key,
		sl.member_id,
		sl.service_id,
		sl.service_date,
		ROW_NUMBER() OVER (
			PARTITION BY sl.streak_key, sl.member_id
			ORDER BY sl.service_date DESC, sl.service_created_at DESC
		) AS miss_rank
	FROM stream_logs sl
	LEFT JOIN last_present lp
		ON lp.streak_key = sl.streak_key
		AND lp.member_id = sl.member_id
	WHERE sl.status = 'absent'
		AND (lp.last_attended_date IS NULL OR sl.service_date > lp.last_attended_date)
),
streak_summary AS (
	SELECT
		ta.streak_key,
		ta.member_id,
		COUNT(*) AS consecutive_absent,
		MAX(CASE WHEN ta.miss_rank = 1 THEN ta.service_id END) AS latest_missed_service_id,
		MAX(CASE WHEN ta.miss_rank = 1 THEN ta.service_date END) AS latest_missed_date
	FROM trailing_absences ta
	GROUP BY ta.streak_key, ta.member_id
)
SELECT
	m.id AS memberId,
	m.full_name AS fullName,
	m.household_id AS householdId,
	h.family_name AS familyName,
	m.contact_number AS contactNumber,
	m.messenger_handle AS messengerHandle,
	ss.streak_key AS streakKey,
	st.event_type_id AS eventTypeId,
	st.stream_name AS eventTypeName,
	st.stream_color AS eventColor,
	ss.consecutive_absent AS consecutiveAbsent,
	st.streak_threshold AS streakThreshold,
	ss.latest_missed_service_id AS latestMissedServiceId,
	ss.latest_missed_date AS latestMissedDate,
	lp.last_attended_date AS lastAttendedDate
FROM streak_summary ss
JOIN streak_streams st ON st.streak_key = ss.streak_key
JOIN members m ON m.id = ss.member_id
LEFT JOIN households h ON h.id = m.household_id
LEFT JOIN last_present lp
	ON lp.streak_key = ss.streak_key
	AND lp.member_id = ss.member_id
WHERE m.is_active = 1
	AND m.role != 'first_timer'
	AND ss.consecutive_absent >= st.streak_threshold
	AND NOT EXISTS (
		SELECT 1
		FROM follow_ups fu
		WHERE fu.member_id = m.id
			AND fu.kind = 'absentee_streak'
			AND fu.streak_key = ss.streak_key
			AND fu.anchor_service_id = ss.latest_missed_service_id
	)
	AND NOT EXISTS (
		SELECT 1
		FROM member_snoozes ms
		WHERE ms.member_id = m.id
			AND ms.snoozed_until >= ?1
			AND (
				ms.event_type_id IS NULL
				OR (st.event_type_id IS NOT NULL AND ms.event_type_id = st.event_type_id)
				OR (
					st.event_type_id IS NULL
					AND ms.event_type_id IN (
						SELECT id FROM event_types WHERE streak_mode = 'main_streak' AND is_active = 1
					)
				)
			)
	)
ORDER BY ss.consecutive_absent DESC, ss.latest_missed_date DESC, m.full_name ASC
`;

/**
 * Lists recent active `first_timer` guests who checked in `present` on or after `sinceDateIso`
 * and have not yet received a `first_timer_welcome` follow-up entry.
 */
export const FIRST_TIMER_WELCOMES_SQL = `
WITH latest_visit AS (
	SELECT
		al.member_id,
		al.service_id,
		s.service_date,
		et.name AS event_type_name,
		ROW_NUMBER() OVER (
			PARTITION BY al.member_id
			ORDER BY s.service_date DESC, s.created_at DESC
		) AS visit_rank
	FROM attendance_logs al
	JOIN services s ON s.id = al.service_id
	JOIN event_types et ON et.id = s.event_type_id
	WHERE al.status = 'present'
		AND s.service_date >= ?1
)
SELECT
	m.id AS memberId,
	m.full_name AS fullName,
	m.household_id AS householdId,
	h.family_name AS familyName,
	m.contact_number AS contactNumber,
	m.messenger_handle AS messengerHandle,
	lv.service_id AS firstVisitServiceId,
	lv.service_date AS firstVisitDate,
	lv.event_type_name AS eventTypeName
FROM members m
JOIN latest_visit lv ON lv.member_id = m.id AND lv.visit_rank = 1
LEFT JOIN households h ON h.id = m.household_id
WHERE m.is_active = 1
	AND m.role = 'first_timer'
	AND NOT EXISTS (
		SELECT 1
		FROM follow_ups fu
		WHERE fu.member_id = m.id
			AND fu.kind = 'first_timer_welcome'
	)
ORDER BY lv.service_date DESC, m.full_name ASC
`;

function normalizeMemberRole(role: string | undefined): MemberRole {
	if (role === 'regular_visitor' || role === 'first_timer') {return role;}
	return 'member';
}

async function emitRosterUpdated(notifier: RoomNotifier, dirtySheets = true): Promise<void> {
	await notifier.notify(
		{ type: 'roster_updated', emittedAt: new Date().toISOString() },
		{ dirtySheets }
	);
}

export async function getMemberProfile(db: SqlDb, memberId: string) {
	const member = await db
		.prepare(
			`SELECT m.id, m.household_id AS householdId, h.family_name AS familyName,
			        m.full_name AS fullName, m.role, m.contact_number AS contactNumber,
			        m.messenger_handle AS messengerHandle, m.is_active AS isActive,
			        m.created_at AS createdAt
			 FROM members m
			 LEFT JOIN households h ON h.id = m.household_id
			 WHERE m.id = ?1
			 LIMIT 1`
		)
		.bind(memberId)
		.first<{
			id: string;
			householdId: string | null;
			familyName: string | null;
			fullName: string;
			role: MemberRole;
			contactNumber: string | null;
			messengerHandle: string | null;
			isActive: number;
			createdAt: string;
		}>();

	if (!member) {
		throw new HttpError('Member not found', 404);
	}

	const [historyRes, followUpsRes, snoozesRes] = await Promise.all([
		db
			.prepare(
				`SELECT s.id AS serviceId, s.service_date AS serviceDate, s.title,
				        et.id AS eventTypeId, et.name AS eventTypeName, et.color AS eventColor,
				        al.status, al.is_late AS isLate, al.checked_in_at AS checkedInAt
				 FROM attendance_logs al
				 JOIN services s ON s.id = al.service_id
				 JOIN event_types et ON et.id = s.event_type_id
				 WHERE al.member_id = ?1
				 ORDER BY s.service_date DESC, s.created_at DESC
				 LIMIT 40`
			)
			.bind(memberId)
			.all<{
				serviceId: string;
				serviceDate: string;
				title: string | null;
				eventTypeId: string;
				eventTypeName: string;
				eventColor: string;
				status: 'present' | 'absent' | 'excused';
				isLate: number;
				checkedInAt: string | null;
			}>(),
		db
			.prepare(
				`SELECT fu.id, fu.kind, fu.streak_key AS streakKey, fu.resolved_at AS resolvedAt,
				        fu.notes, u.display_name AS resolvedByName
				 FROM follow_ups fu
				 JOIN users u ON u.id = fu.resolved_by
				 WHERE fu.member_id = ?1
				 ORDER BY fu.resolved_at DESC
				 LIMIT 20`
			)
			.bind(memberId)
			.all<{
				id: string;
				kind: 'absentee_streak' | 'first_timer_welcome';
				streakKey: string;
				resolvedAt: string;
				notes: string | null;
				resolvedByName: string;
			}>(),
		db
			.prepare(
				`SELECT ms.id, ms.event_type_id AS eventTypeId, et.name AS eventTypeName,
				        ms.snoozed_until AS snoozedUntil, ms.reason, ms.created_at AS createdAt
				 FROM member_snoozes ms
				 LEFT JOIN event_types et ON et.id = ms.event_type_id
				 WHERE ms.member_id = ?1
				 ORDER BY ms.snoozed_until DESC
				 LIMIT 10`
			)
			.bind(memberId)
			.all<{
				id: string;
				eventTypeId: string | null;
				eventTypeName: string | null;
				snoozedUntil: string;
				reason: string | null;
				createdAt: string;
			}>()
	]);

	const history = historyRes.results;
	let presentCount = 0;
	let absentCount = 0;
	for (const row of history) {
		if (row.status === 'present') {presentCount += 1;}
		else if (row.status === 'absent') {absentCount += 1;}
	}
	const denominator = presentCount + absentCount;
	const attendanceRate = denominator > 0 ? Math.round((presentCount / denominator) * 100) : null;

	return {
		member,
		stats: {
			presentCount,
			absentCount,
			attendanceRate
		},
		history,
		followUps: followUpsRes.results,
		snoozes: snoozesRes.results
	};
}

export async function getFollowUpQueues(db: SqlDb, todayIso: string, welcomeDays = 14) {
	const cutoffDate = new Date(`${todayIso}T00:00:00.000Z`);
	cutoffDate.setUTCDate(cutoffDate.getUTCDate() - welcomeDays);
	const sinceIso = cutoffDate.toISOString().slice(0, 10);

	const [streaksRes, welcomesRes, snoozesRes] = await Promise.all([
		db.prepare(ABSENTEE_STREAKS_SQL).bind(todayIso).all<AbsenteeStreakRow>(),
		db.prepare(FIRST_TIMER_WELCOMES_SQL).bind(sinceIso).all<FirstTimerWelcomeRow>(),
		db
			.prepare(
				`SELECT ms.id, ms.member_id AS memberId, m.full_name AS fullName,
				        ms.event_type_id AS eventTypeId, et.name AS eventTypeName,
				        ms.snoozed_until AS snoozedUntil, ms.reason
				 FROM member_snoozes ms
				 JOIN members m ON m.id = ms.member_id
				 LEFT JOIN event_types et ON et.id = ms.event_type_id
				 WHERE ms.snoozed_until >= ?1
				 ORDER BY ms.snoozed_until ASC`
			)
			.bind(todayIso)
			.all<{
				id: string;
				memberId: string;
				fullName: string;
				eventTypeId: string | null;
				eventTypeName: string | null;
				snoozedUntil: string;
				reason: string | null;
			}>()
	]);

	return {
		todayIso,
		sinceIso,
		absenteeStreaks: streaksRes.results,
		firstTimerWelcomes: welcomesRes.results,
		activeSnoozes: snoozesRes.results
	};
}

export async function resolveFollowUp(
	db: SqlDb,
	actor: AuthUser,
	input: {
		memberId: string;
		kind: 'absentee_streak' | 'first_timer_welcome';
		streakKey: string;
		anchorServiceId: string;
		notes?: string | null;
	}
) {
	const id = crypto.randomUUID();
	const nowIso = new Date().toISOString();
	await db
		.prepare(
			`INSERT INTO follow_ups (id, member_id, kind, streak_key, anchor_service_id, resolved_at, resolved_by, notes)
			 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
			 ON CONFLICT(member_id, kind, streak_key, anchor_service_id) DO UPDATE SET
				resolved_at = excluded.resolved_at,
				resolved_by = excluded.resolved_by,
				notes = COALESCE(excluded.notes, follow_ups.notes)`
		)
		.bind(
			id,
			input.memberId,
			input.kind,
			input.streakKey,
			input.anchorServiceId,
			nowIso,
			actor.id,
			input.notes?.trim() || null
		)
		.run();
	return { id, resolvedAt: nowIso };
}

export async function createMemberSnooze(
	db: SqlDb,
	actor: AuthUser,
	input: {
		memberId: string;
		eventTypeId?: string | null;
		snoozedUntil: string;
		reason?: string | null;
	}
) {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(input.snoozedUntil)) {
		throw new HttpError('snoozedUntil must be YYYY-MM-DD', 400);
	}
	const id = crypto.randomUUID();
	const nowIso = new Date().toISOString();
	await db
		.prepare(
			`INSERT INTO member_snoozes (id, member_id, event_type_id, snoozed_until, reason, created_by, created_at)
			 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`
		)
		.bind(
			id,
			input.memberId,
			input.eventTypeId || null,
			input.snoozedUntil,
			input.reason?.trim() || null,
			actor.id,
			nowIso
		)
		.run();
	return { id, snoozedUntil: input.snoozedUntil };
}

export async function deleteMemberSnooze(db: SqlDb, snoozeId: string): Promise<void> {
	await db.prepare('DELETE FROM member_snoozes WHERE id = ?1').bind(snoozeId).run();
}

export interface RosterMemberListItem {
	id: string;
	householdId: string | null;
	familyName: string | null;
	fullName: string;
	role: MemberRole;
	contactNumber: string | null;
	messengerHandle: string | null;
	isActive: number;
	createdAt: string;
	updatedAt: string;
}

export async function listRosterMembers(
	db: SqlDb,
	includeInactive = false
): Promise<Array<RosterMemberListItem>> {
	const { results } = await db
		.prepare(
			`SELECT m.id, m.household_id AS householdId, h.family_name AS familyName,
			        m.full_name AS fullName, m.role, m.contact_number AS contactNumber,
			        m.messenger_handle AS messengerHandle, m.is_active AS isActive,
			        m.created_at AS createdAt, m.updated_at AS updatedAt
			 FROM members m
			 LEFT JOIN households h ON h.id = m.household_id
			 WHERE (?1 = 1 OR m.is_active = 1)
			 ORDER BY m.is_active DESC, m.full_name ASC`
		)
		.bind(includeInactive ? 1 : 0)
		.all<RosterMemberListItem>();
	return results;
}

export async function upsertRosterMember(
	db: SqlDb,
	input: {
		id?: string;
		fullName: string;
		householdId?: string | null;
		newFamilyName?: string | null;
		role?: string;
		contactNumber?: string | null;
		messengerHandle?: string | null;
		isActive?: boolean;
	},
	notifier: RoomNotifier = noopRoomNotifier
) {
	const fullName = input.fullName.trim();
	if (!fullName) {
		throw new HttpError('fullName is required', 400);
	}

	const nowIso = new Date().toISOString();
	let householdId = input.householdId ?? null;
	if (!householdId && input.newFamilyName?.trim()) {
		householdId = crypto.randomUUID();
		await db
			.prepare(
				'INSERT INTO households (id, family_name, created_at, updated_at) VALUES (?1, ?2, ?3, ?4)'
			)
			.bind(householdId, input.newFamilyName.trim(), nowIso, nowIso)
			.run();
	}

	const role = normalizeMemberRole(input.role);
	const contactNumber = input.contactNumber?.trim() || null;
	const messengerHandle = normalizeMessengerHandle(input.messengerHandle);
	const isActive = input.isActive === false ? 0 : 1;

	if (input.id) {
		await db
			.prepare(
				`UPDATE members
				 SET household_id = ?2, full_name = ?3, role = ?4, contact_number = ?5,
				     messenger_handle = ?6, is_active = ?7, updated_at = ?8
				 WHERE id = ?1`
			)
			.bind(input.id, householdId, fullName, role, contactNumber, messengerHandle, isActive, nowIso)
			.run();
		await emitRosterUpdated(notifier, true);
		return { id: input.id, householdId };
	}

	const id = crypto.randomUUID();
	await db
		.prepare(
			`INSERT INTO members
			 (id, household_id, full_name, role, contact_number, messenger_handle, is_active, created_at, updated_at)
			 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`
		)
		.bind(id, householdId, fullName, role, contactNumber, messengerHandle, isActive, nowIso, nowIso)
		.run();
	await emitRosterUpdated(notifier, true);
	return { id, householdId };
}

export async function updateRosterMember(
	db: SqlDb,
	memberId: string,
	patch: {
		fullName?: string;
		householdId?: string | null;
		newFamilyName?: string | null;
		role?: string;
		contactNumber?: string | null;
		messengerHandle?: string | null;
		isActive?: boolean;
	},
	notifier: RoomNotifier = noopRoomNotifier
) {
	const existing = await db
		.prepare(
			`SELECT id, household_id AS householdId, full_name AS fullName, role,
			        contact_number AS contactNumber, messenger_handle AS messengerHandle,
			        is_active AS isActive
			 FROM members WHERE id = ?1 LIMIT 1`
		)
		.bind(memberId)
		.first<{
			id: string;
			householdId: string | null;
			fullName: string;
			role: string;
			contactNumber: string | null;
			messengerHandle: string | null;
			isActive: number;
		}>();

	if (!existing) {
		throw new HttpError('Member not found', 404);
	}

	return upsertRosterMember(
		db,
		{
			id: existing.id,
			fullName: patch.fullName ?? existing.fullName,
			householdId: patch.householdId !== undefined ? patch.householdId : existing.householdId,
			newFamilyName: patch.newFamilyName ?? null,
			role: patch.role ?? existing.role,
			contactNumber:
				patch.contactNumber !== undefined ? patch.contactNumber : existing.contactNumber,
			messengerHandle:
				patch.messengerHandle !== undefined ? patch.messengerHandle : existing.messengerHandle,
			isActive: patch.isActive !== undefined ? patch.isActive : Boolean(existing.isActive)
		},
		notifier
	);
}

export async function archiveRosterMember(
	db: SqlDb,
	memberId: string,
	notifier: RoomNotifier = noopRoomNotifier
): Promise<void> {
	await db
		.prepare('UPDATE members SET is_active = 0, updated_at = ?2 WHERE id = ?1')
		.bind(memberId, new Date().toISOString())
		.run();
	await emitRosterUpdated(notifier, true);
}

export interface ImportRowInput {
	fullName: string;
	familyName?: string | null;
	role?: string;
	contactNumber?: string | null;
	messengerHandle?: string | null;
}

export interface ImportPreviewItem {
	fullName: string;
	familyName: string | null;
	role: MemberRole;
	action: 'insert' | 'skip_duplicate' | 'invalid';
	reason?: string;
}

export async function importRosterMembers(
	db: SqlDb,
	input: { dryRun?: boolean; rows: Array<ImportRowInput> },
	notifier: RoomNotifier = noopRoomNotifier
): Promise<{
	dryRun: boolean;
	insertCount: number;
	skipCount: number;
	preview: Array<ImportPreviewItem>;
}> {
	const rows = Array.isArray(input.rows) ? input.rows : [];
	if (rows.length === 0) {
		throw new HttpError('No rows provided', 400);
	}

	const [existingHouseholdsRes, existingMembersRes] = await Promise.all([
		db.prepare('SELECT id, family_name AS familyName FROM households').all<{
			id: string;
			familyName: string;
		}>(),
		db.prepare('SELECT id, full_name AS fullName FROM members').all<{
			id: string;
			fullName: string;
		}>()
	]);

	const householdByName = new Map(
		existingHouseholdsRes.results.map((h) => [h.familyName.trim().toLowerCase(), h.id])
	);
	const existingMemberNames = new Set(
		existingMembersRes.results.map((m) => m.fullName.trim().toLowerCase())
	);

	const preview: Array<ImportPreviewItem> = [];
	const statements: Array<SqlPrepared> = [];
	const nowIso = new Date().toISOString();

	for (const raw of rows) {
		const fullName = String(raw.fullName ?? '').trim();
		const familyName = raw.familyName?.trim() || null;
		const role = normalizeMemberRole(raw.role);

		if (!fullName) {
			preview.push({ fullName: '', familyName, role, action: 'invalid', reason: 'Missing name' });
			continue;
		}
		const key = fullName.toLowerCase();
		if (existingMemberNames.has(key)) {
			preview.push({
				fullName,
				familyName,
				role,
				action: 'skip_duplicate',
				reason: 'Already exists'
			});
			continue;
		}
		existingMemberNames.add(key);

		let householdId: string | null = null;
		if (familyName) {
			const hKey = familyName.toLowerCase();
			householdId = householdByName.get(hKey) ?? null;
			if (!householdId) {
				householdId = crypto.randomUUID();
				householdByName.set(hKey, householdId);
				statements.push(
					db
						.prepare(
							'INSERT INTO households (id, family_name, created_at, updated_at) VALUES (?1, ?2, ?3, ?4)'
						)
						.bind(householdId, familyName, nowIso, nowIso)
				);
			}
		}

		statements.push(
			db
				.prepare(
					`INSERT INTO members
					 (id, household_id, full_name, role, contact_number, messenger_handle, is_active, created_at, updated_at)
					 VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, ?7, ?8)`
				)
				.bind(
					crypto.randomUUID(),
					householdId,
					fullName,
					role,
					raw.contactNumber?.trim() || null,
					normalizeMessengerHandle(raw.messengerHandle),
					nowIso,
					nowIso
				)
		);

		preview.push({ fullName, familyName, role, action: 'insert' });
	}

	const insertCount = preview.filter((p) => p.action === 'insert').length;
	const skipCount = preview.filter((p) => p.action === 'skip_duplicate').length;

	if (!input.dryRun && statements.length > 0) {
		await db.batch(statements);
		await emitRosterUpdated(notifier, true);
	}

	return {
		dryRun: Boolean(input.dryRun),
		insertCount,
		skipCount,
		preview
	};
}

export async function listHouseholds(db: SqlDb) {
	const { results } = await db
		.prepare('SELECT id, family_name AS familyName, created_at AS createdAt FROM households ORDER BY family_name ASC')
		.all<{ id: string; familyName: string; createdAt: string }>();
	return results;
}

export async function createHousehold(
	db: SqlDb,
	familyNameInput: string,
	notifier: RoomNotifier = noopRoomNotifier
) {
	const familyName = familyNameInput.trim();
	if (!familyName) {
		throw new HttpError('familyName is required', 400);
	}

	const id = crypto.randomUUID();
	const nowIso = new Date().toISOString();
	await db
		.prepare('INSERT INTO households (id, family_name, created_at, updated_at) VALUES (?1, ?2, ?3, ?4)')
		.bind(id, familyName, nowIso, nowIso)
		.run();

	await emitRosterUpdated(notifier, true);
	return { id, familyName };
}

export async function renameHousehold(
	db: SqlDb,
	householdId: string,
	familyNameInput: string,
	notifier: RoomNotifier = noopRoomNotifier
): Promise<void> {
	const familyName = familyNameInput.trim();
	if (!familyName) {
		throw new HttpError('familyName is required', 400);
	}

	await db
		.prepare('UPDATE households SET family_name = ?2, updated_at = ?3 WHERE id = ?1')
		.bind(householdId, familyName, new Date().toISOString())
		.run();
	await emitRosterUpdated(notifier, true);
}

export async function deleteHousehold(
	db: SqlDb,
	householdId: string,
	notifier: RoomNotifier = noopRoomNotifier
): Promise<void> {
	await db.prepare('DELETE FROM households WHERE id = ?1').bind(householdId).run();
	await emitRosterUpdated(notifier, true);
}

export interface EventTypeAdminRow {
	id: string;
	name: string;
	color: string;
	defaultWeekday: number | null;
	closeBehavior: 'infer_absent' | 'present_only';
	streakMode: 'none' | 'main_streak' | 'own_streak';
	streakThreshold: number;
	includeRegularVisitors: number;
	audienceScope: 'all_eligible' | 'assigned_group';
	sortOrder: number;
	isActive: number;
	createdAt: string;
}

export async function listEventTypes(db: SqlDb) {
	const [typesRes, membersRes] = await Promise.all([
		db
			.prepare(
				`SELECT id, name, color, default_weekday AS defaultWeekday, close_behavior AS closeBehavior,
				        streak_mode AS streakMode, streak_threshold AS streakThreshold,
				        include_regular_visitors AS includeRegularVisitors, audience_scope AS audienceScope,
				        sort_order AS sortOrder, is_active AS isActive, created_at AS createdAt
				 FROM event_types
				 ORDER BY is_active DESC, sort_order ASC, name ASC`
			)
			.all<EventTypeAdminRow>(),
		db
			.prepare('SELECT event_type_id AS eventTypeId, member_id AS memberId FROM event_type_members')
			.all<{ eventTypeId: string; memberId: string }>()
	]);

	return {
		eventTypes: typesRes.results,
		eventTypeMembers: membersRes.results
	};
}

export async function createEventType(
	db: SqlDb,
	input: {
		name?: string;
		color?: string;
		defaultWeekday?: number | null;
		closeBehavior?: 'infer_absent' | 'present_only';
		streakMode?: 'none' | 'main_streak' | 'own_streak';
		streakThreshold?: number;
		includeRegularVisitors?: boolean;
		audienceScope?: 'all_eligible' | 'assigned_group';
	},
	notifier: RoomNotifier = noopRoomNotifier
) {
	const name = String(input.name ?? '').trim();
	if (!name) {
		throw new HttpError('Event type name is required', 400);
	}

	const id = crypto.randomUUID();
	const nowIso = new Date().toISOString();
	const closeBehavior = input.closeBehavior === 'present_only' ? 'present_only' : 'infer_absent';
	const streakMode =
		input.streakMode === 'main_streak' || input.streakMode === 'own_streak'
			? input.streakMode
			: 'none';
	const streakThreshold = Math.max(1, Math.min(12, Number(input.streakThreshold ?? 2) || 2));
	const defaultWeekday =
		input.defaultWeekday === null || input.defaultWeekday === undefined
			? null
			: Math.max(0, Math.min(6, Number(input.defaultWeekday)));
	const audienceScope = input.audienceScope === 'assigned_group' ? 'assigned_group' : 'all_eligible';

	await db
		.prepare(
			`INSERT INTO event_types (
				id, name, color, default_weekday, close_behavior, streak_mode,
				streak_threshold, include_regular_visitors, audience_scope, sort_order, is_active, created_at
			) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 10, 1, ?10)`
		)
		.bind(
			id,
			name,
			input.color?.trim() || 'teal',
			defaultWeekday,
			closeBehavior,
			streakMode,
			streakThreshold,
			input.includeRegularVisitors ? 1 : 0,
			audienceScope,
			nowIso
		)
		.run();

	await emitRosterUpdated(notifier, true);
	return { id, name };
}

export async function updateEventType(
	db: SqlDb,
	eventTypeId: string,
	patch: Partial<{
		name: string;
		color: string;
		defaultWeekday: number | null;
		closeBehavior: 'infer_absent' | 'present_only';
		streakMode: 'none' | 'main_streak' | 'own_streak';
		streakThreshold: number;
		includeRegularVisitors: boolean;
		audienceScope: 'all_eligible' | 'assigned_group';
		isActive: boolean;
	}>,
	notifier: RoomNotifier = noopRoomNotifier
): Promise<void> {
	const existing = await db
		.prepare(
			`SELECT id, name, color, default_weekday AS defaultWeekday, close_behavior AS closeBehavior,
			        streak_mode AS streakMode, streak_threshold AS streakThreshold,
			        include_regular_visitors AS includeRegularVisitors, audience_scope AS audienceScope,
			        is_active AS isActive
			 FROM event_types WHERE id = ?1 LIMIT 1`
		)
		.bind(eventTypeId)
		.first<{
			id: string;
			name: string;
			color: string;
			defaultWeekday: number | null;
			closeBehavior: 'infer_absent' | 'present_only';
			streakMode: 'none' | 'main_streak' | 'own_streak';
			streakThreshold: number;
			includeRegularVisitors: number;
			audienceScope: 'all_eligible' | 'assigned_group';
			isActive: number;
		}>();

	if (!existing) {
		throw new HttpError('Event type not found', 404);
	}

	const name = (patch.name ?? existing.name).trim();
	if (!name) {
		throw new HttpError('name cannot be empty', 400);
	}

	await db
		.prepare(
			`UPDATE event_types
			 SET name = ?2, color = ?3, default_weekday = ?4, close_behavior = ?5,
			     streak_mode = ?6, streak_threshold = ?7, include_regular_visitors = ?8,
			     audience_scope = ?9, is_active = ?10
			 WHERE id = ?1`
		)
		.bind(
			existing.id,
			name,
			(patch.color ?? existing.color).trim() || 'emerald',
			patch.defaultWeekday !== undefined ? patch.defaultWeekday : existing.defaultWeekday,
			patch.closeBehavior ?? existing.closeBehavior,
			patch.streakMode ?? existing.streakMode,
			Math.max(1, Math.min(12, Number(patch.streakThreshold ?? existing.streakThreshold) || 2)),
			patch.includeRegularVisitors !== undefined
				? patch.includeRegularVisitors
					? 1
					: 0
				: existing.includeRegularVisitors,
			patch.audienceScope ?? existing.audienceScope,
			patch.isActive !== undefined ? (patch.isActive ? 1 : 0) : existing.isActive
		)
		.run();

	await emitRosterUpdated(notifier, true);
}

export async function replaceEventTypeMembers(
	db: SqlDb,
	eventTypeId: string,
	rawMemberIds: Array<string>,
	notifier: RoomNotifier = noopRoomNotifier
): Promise<{ count: number }> {
	const memberIds = Array.from(
		new Set((Array.isArray(rawMemberIds) ? rawMemberIds : []).filter(Boolean))
	);

	const statements = [
		db.prepare('DELETE FROM event_type_members WHERE event_type_id = ?1').bind(eventTypeId),
		...memberIds.map((memberId) =>
			db
				.prepare('INSERT OR IGNORE INTO event_type_members (event_type_id, member_id) VALUES (?1, ?2)')
				.bind(eventTypeId, memberId)
		)
	];

	await db.batch(statements);
	await emitRosterUpdated(notifier, false);
	return { count: memberIds.length };
}

export async function listTeamUsers(db: SqlDb) {
	const { results } = await db
		.prepare(
			`SELECT id, email, display_name AS displayName, role,
			        (password_hash IS NOT NULL) AS hasPassword,
			        (google_sub IS NOT NULL) AS hasGoogleLinked,
			        is_active AS isActive, created_at AS createdAt
			 FROM users
			 ORDER BY role ASC, display_name ASC`
		)
		.all<{
			id: string;
			email: string;
			displayName: string;
			role: UserRole;
			hasPassword: number;
			hasGoogleLinked: number;
			isActive: number;
			createdAt: string;
		}>();
	return results;
}

export async function allowlistTeamUser(
	db: SqlDb,
	input: { email: string; displayName: string; role: UserRole }
) {
	const email = input.email.trim().toLowerCase();
	const displayName = input.displayName.trim();
	const role: UserRole = input.role === 'admin' ? 'admin' : 'usher';
	if (!email || !email.includes('@') || !displayName) {
		throw new HttpError('Valid email and display name are required', 400);
	}

	const existing = await db
		.prepare('SELECT id FROM users WHERE lower(email) = ?1 LIMIT 1')
		.bind(email)
		.first<{ id: string }>();

	if (existing) {
		await db
			.prepare('UPDATE users SET display_name = ?2, role = ?3, is_active = 1 WHERE id = ?1')
			.bind(existing.id, displayName, role)
			.run();
		return { id: existing.id, email, displayName, role };
	}

	const id = crypto.randomUUID();
	await db
		.prepare(
			`INSERT INTO users (id, email, display_name, role, password_hash, google_sub, is_active, created_at)
			 VALUES (?1, ?2, ?3, ?4, NULL, NULL, 1, ?5)`
		)
		.bind(id, email, displayName, role, new Date().toISOString())
		.run();
	return { id, email, displayName, role };
}

export async function updateTeamUser(
	db: SqlDb,
	actor: AuthUser,
	targetId: string,
	patch: Partial<{ role: UserRole; isActive: boolean; displayName: string }>
): Promise<void> {
	if (targetId === actor.id && patch.isActive === false) {
		throw new HttpError('You cannot deactivate your own admin account', 400);
	}
	if (targetId === actor.id && patch.role === 'usher') {
		throw new HttpError('You cannot demote yourself', 400);
	}

	const existing = await db
		.prepare('SELECT id, display_name AS displayName, role, is_active AS isActive FROM users WHERE id = ?1 LIMIT 1')
		.bind(targetId)
		.first<{ id: string; displayName: string; role: UserRole; isActive: number }>();

	if (!existing) {
		throw new HttpError('Team user not found', 404);
	}

	const nextRole: UserRole = patch.role ?? existing.role;
	const nextActive = patch.isActive !== undefined ? (patch.isActive ? 1 : 0) : existing.isActive;
	const nextName = (patch.displayName ?? existing.displayName).trim() || existing.displayName;

	await db
		.prepare('UPDATE users SET display_name = ?2, role = ?3, is_active = ?4 WHERE id = ?1')
		.bind(targetId, nextName, nextRole, nextActive)
		.run();

	if (nextActive === 0) {
		await revokeUserSessions(db, targetId);
	}
}
