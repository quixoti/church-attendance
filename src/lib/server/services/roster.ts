import type { SqlDb, SqlPrepared } from '../db/client';
import { HttpError } from '../http-error';
import { normalizeMessengerHandle } from '$lib/shared/contact';
import type { MemberRole } from '$lib/shared/types';
import { emitRosterUpdated, noopRoomNotifier } from './room-notifier';
import type { RoomNotifier } from './room-notifier';

export type { MemberRole };

function normalizeMemberRole(role: string | undefined): MemberRole {
	if (role === 'regular_visitor' || role === 'first_timer') {return role;}
	return 'member';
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
