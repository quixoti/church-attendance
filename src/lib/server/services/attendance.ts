import type { AuthUser } from '../auth/sessions';
import type { SqlDb, SqlPrepared } from '../db/client';
import { HttpError } from '../http-error';
import {
	computeIsLate,
	resolveClearedCheckInOutcome,
	resolveInferredOutcome
} from '$lib/shared/attendance-rules';
import { normalizeMessengerHandle } from '$lib/shared/contact';
import type {
	AttendanceLogItem,
	AttendanceMutation,
	EventTypeItem,
	EventTypeMemberItem,
	HouseholdItem,
	MemberItem,
	ServiceItem
} from '$lib/shared/types';
import { noopRoomNotifier } from './room-notifier';
import type { RoomNotifier } from './room-notifier';

export type { AttendanceMutation };

export class ServiceError extends HttpError {}

export interface MutationResult {
	mutationId: string;
	applied: boolean;
	alreadyProcessed?: boolean;
	affectedServiceIds: Array<string>;
	rosterChanged?: boolean;
}

export interface ServiceDetailRow {
	id: string;
	eventTypeId: string;
	eventTypeName: string;
	eventColor: string;
	closeBehavior: 'infer_absent' | 'present_only';
	streakMode: 'none' | 'main_streak' | 'own_streak';
	includeRegularVisitors: number;
	audienceScope: 'all_eligible' | 'assigned_group';
	serviceDate: string;
	title: string | null;
	status: 'open' | 'closed';
	closedAt: string | null;
	closedBy: string | null;
	createdAt: string;
}

const SERVICE_DETAIL_SELECT = `SELECT
	s.id,
	s.event_type_id AS eventTypeId,
	et.name AS eventTypeName,
	et.color AS eventColor,
	et.close_behavior AS closeBehavior,
	et.streak_mode AS streakMode,
	et.include_regular_visitors AS includeRegularVisitors,
	et.audience_scope AS audienceScope,
	s.service_date AS serviceDate,
	s.title,
	s.status,
	s.closed_at AS closedAt,
	s.closed_by AS closedBy,
	s.created_at AS createdAt
 FROM services s
 JOIN event_types et ON et.id = s.event_type_id`;

export async function getServiceWithEventType(
	db: SqlDb,
	serviceId: string
): Promise<ServiceDetailRow | null> {
	return db
		.prepare(`${SERVICE_DETAIL_SELECT} WHERE s.id = ?1 LIMIT 1`)
		.bind(serviceId)
		.first<ServiceDetailRow>();
}

export async function listServices(db: SqlDb, limit = 30): Promise<Array<ServiceDetailRow>> {
	const safeLimit = Math.min(100, Math.max(1, Number.isFinite(limit) ? limit : 30));
	const { results } = await db
		.prepare(
			`${SERVICE_DETAIL_SELECT}
			 ORDER BY s.service_date DESC, s.created_at DESC
			 LIMIT ?1`
		)
		.bind(safeLimit)
		.all<ServiceDetailRow>();
	return results;
}

export async function getServiceDetail(
	db: SqlDb,
	serviceId: string
): Promise<{ service: ServiceDetailRow; logs: Array<AttendanceLogItem> }> {
	const service = await getServiceWithEventType(db, serviceId);
	if (!service) {
		throw new ServiceError('Service not found', 404);
	}

	const { results: logs } = await db
		.prepare(
			`SELECT id, service_id AS serviceId, member_id AS memberId, status,
			        is_late AS isLate, checked_in_at AS checkedInAt, updated_at AS updatedAt
			 FROM attendance_logs
			 WHERE service_id = ?1`
		)
		.bind(service.id)
		.all<AttendanceLogItem>();

	return { service, logs };
}

export async function openOrGetService(
	db: SqlDb,
	input: { eventTypeId: string; serviceDate: string; title?: string | null },
	notifier: RoomNotifier = noopRoomNotifier
): Promise<{ service: ServiceDetailRow; created: boolean }> {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(input.serviceDate)) {
		throw new ServiceError('serviceDate must be YYYY-MM-DD', 400);
	}

	const eventType = await db
		.prepare('SELECT id FROM event_types WHERE id = ?1 AND is_active = 1 LIMIT 1')
		.bind(input.eventTypeId)
		.first<{ id: string }>();
	if (!eventType) {
		throw new ServiceError('Active event type not found', 404);
	}

	const existing = await db
		.prepare('SELECT id FROM services WHERE event_type_id = ?1 AND service_date = ?2 LIMIT 1')
		.bind(input.eventTypeId, input.serviceDate)
		.first<{ id: string }>();

	if (existing) {
		const service = await getServiceWithEventType(db, existing.id);
		if (!service) {throw new ServiceError('Service lookup failed', 500);}
		return { service, created: false };
	}

	const newId = crypto.randomUUID();
	const nowIso = new Date().toISOString();
	await db
		.prepare(
			`INSERT OR IGNORE INTO services (id, event_type_id, service_date, title, status, closed_at, closed_by, created_at)
			 VALUES (?1, ?2, ?3, ?4, 'open', NULL, NULL, ?5)`
		)
		.bind(newId, input.eventTypeId, input.serviceDate, input.title?.trim() || null, nowIso)
		.run();

	const resolved = await db
		.prepare('SELECT id FROM services WHERE event_type_id = ?1 AND service_date = ?2 LIMIT 1')
		.bind(input.eventTypeId, input.serviceDate)
		.first<{ id: string }>();
	if (!resolved) {
		throw new ServiceError('Unable to create or load service', 500);
	}

	const service = await getServiceWithEventType(db, resolved.id);
	if (!service) {throw new ServiceError('Service lookup failed', 500);}
	const created = resolved.id === newId;
	if (created) {
		await notifier.notify(
			{
				type: 'service_status_changed',
				serviceId: service.id,
				payload: { status: service.status, created: true },
				emittedAt: new Date().toISOString()
			},
			{ dirtySheets: true }
		);
	}
	return { service, created };
}

async function loadAssignedMemberSet(
	db: SqlDb,
	service: ServiceDetailRow
): Promise<Set<string> | null> {
	if (service.audienceScope !== 'assigned_group') {
		return null;
	}
	const res = await db
		.prepare('SELECT member_id AS memberId FROM event_type_members WHERE event_type_id = ?1')
		.bind(service.eventTypeId)
		.all<{ memberId: string }>();
	return new Set(res.results.map((r) => r.memberId));
}

async function loadActiveSnoozedSet(
	db: SqlDb,
	serviceDate: string,
	eventTypeId: string,
	memberIds: Array<string> | null = null
): Promise<Set<string>> {
	if (memberIds !== null && memberIds.length === 0) {
		return new Set();
	}
	if (memberIds === null) {
		const res = await db
			.prepare(
				`SELECT DISTINCT member_id AS memberId
				 FROM member_snoozes
				 WHERE snoozed_until >= ?1
					AND (event_type_id IS NULL OR event_type_id = ?2)`
			)
			.bind(serviceDate, eventTypeId)
			.all<{ memberId: string }>();
		return new Set(res.results.map((r) => r.memberId));
	}

	const snoozed = new Set<string>();
	for (let i = 0; i < memberIds.length; i += 88) {
		const chunk = memberIds.slice(i, i + 88);
		const placeholders = chunk.map((_, idx) => `?${idx + 3}`).join(', ');
		const res = await db
			.prepare(
				`SELECT DISTINCT member_id AS memberId
				 FROM member_snoozes
				 WHERE snoozed_until >= ?1
					AND (event_type_id IS NULL OR event_type_id = ?2)
					AND member_id IN (${placeholders})`
			)
			.bind(serviceDate, eventTypeId, ...chunk)
			.all<{ memberId: string }>();
		for (const row of res.results) {snoozed.add(row.memberId);}
	}
	return snoozed;
}

export async function closeService(
	db: SqlDb,
	actor: AuthUser,
	serviceId: string,
	notifier: RoomNotifier = noopRoomNotifier
): Promise<{ service: ServiceDetailRow; markedAbsent: number; markedExcused: number }> {
	const service = await getServiceWithEventType(db, serviceId);
	if (!service) {
		throw new ServiceError('Service not found', 404);
	}

	const nowIso = new Date().toISOString();
	let markedAbsent = 0;
	let markedExcused = 0;
	const statements: Array<SqlPrepared> = [];

	if (service.closeBehavior === 'infer_absent') {
		const [membersRes, existingLogsRes, assignedMemberIds, snoozedMemberIds] = await Promise.all([
			db
				.prepare(
					'SELECT id, role, is_active AS isActive FROM members WHERE is_active = 1'
				)
				.all<Pick<MemberItem, 'id' | 'role' | 'isActive'>>(),
			db
				.prepare('SELECT member_id AS memberId FROM attendance_logs WHERE service_id = ?1')
				.bind(service.id)
				.all<{ memberId: string }>(),
			loadAssignedMemberSet(db, service),
			loadActiveSnoozedSet(db, service.serviceDate, service.eventTypeId)
		]);

		const existingMemberIds = new Set(existingLogsRes.results.map((r) => r.memberId));
		for (const member of membersRes.results) {
			if (existingMemberIds.has(member.id)) {continue;}
			const status = resolveInferredOutcome(
				member,
				service,
				assignedMemberIds,
				snoozedMemberIds.has(member.id)
			);
			if (!status) {continue;}
			if (status === 'excused') {markedExcused += 1;}
			else {markedAbsent += 1;}

			statements.push(
				db
					.prepare(
						`INSERT OR IGNORE INTO attendance_logs
						 (id, service_id, member_id, status, is_late, checked_in_at, updated_by, updated_at)
						 VALUES (?1, ?2, ?3, ?4, 0, NULL, ?5, ?6)`
					)
					.bind(crypto.randomUUID(), service.id, member.id, status, actor.id, nowIso)
			);
		}
	}

	if (statements.length > 0) {
		await db.batch(statements);
	}

	await db
		.prepare(
			`UPDATE services
			 SET status = 'closed', closed_at = COALESCE(closed_at, ?2), closed_by = COALESCE(closed_by, ?3)
			 WHERE id = ?1`
		)
		.bind(service.id, nowIso, actor.id)
		.run();

	const updated = await getServiceWithEventType(db, service.id);
	if (!updated) {throw new ServiceError('Service lookup failed', 500);}

	await notifier.notify(
		{
			type: 'service_status_changed',
			serviceId: updated.id,
			payload: {
				status: 'closed',
				markedAbsent,
				markedExcused
			},
			emittedAt: new Date().toISOString()
		},
		{ dirtySheets: true, immediateSheets: true }
	);

	return { service: updated, markedAbsent, markedExcused };
}

export async function reopenService(
	db: SqlDb,
	serviceId: string,
	notifier: RoomNotifier = noopRoomNotifier
): Promise<ServiceDetailRow> {
	const existing = await getServiceWithEventType(db, serviceId);
	if (!existing) {
		throw new ServiceError('Service not found', 404);
	}
	await db
		.prepare(`UPDATE services SET status = 'open', closed_at = NULL, closed_by = NULL WHERE id = ?1`)
		.bind(serviceId)
		.run();
	const updated = await getServiceWithEventType(db, serviceId);
	if (!updated) {throw new ServiceError('Service lookup failed', 500);}

	await notifier.notify(
		{
			type: 'service_status_changed',
			serviceId: updated.id,
			payload: { status: 'open' },
			emittedAt: new Date().toISOString()
		},
		{ dirtySheets: true }
	);

	return updated;
}

async function loadMembersRuleByIds(
	db: SqlDb,
	memberIds: Array<string>
): Promise<Map<string, Pick<MemberItem, 'id' | 'role' | 'isActive'>>> {
	const map = new Map<string, Pick<MemberItem, 'id' | 'role' | 'isActive'>>();
	for (let i = 0; i < memberIds.length; i += 90) {
		const chunk = memberIds.slice(i, i + 90);
		const placeholders = chunk.map((_, idx) => `?${idx + 1}`).join(', ');
		const res = await db
			.prepare(
				`SELECT id, role, is_active AS isActive
				 FROM members
				 WHERE id IN (${placeholders})`
			)
			.bind(...chunk)
			.all<Pick<MemberItem, 'id' | 'role' | 'isActive'>>();
		for (const row of res.results) {map.set(row.id, row);}
	}
	return map;
}

async function loadSeenMutationIds(db: SqlDb, mutationIds: Array<string>): Promise<Set<string>> {
	const seen = new Set<string>();
	for (let i = 0; i < mutationIds.length; i += 90) {
		const chunk = mutationIds.slice(i, i + 90);
		const placeholders = chunk.map((_, idx) => `?${idx + 1}`).join(', ');
		const res = await db
			.prepare(`SELECT mutation_id AS id FROM processed_mutations WHERE mutation_id IN (${placeholders})`)
			.bind(...chunk)
			.all<{ id: string }>();
		for (const row of res.results) {seen.add(row.id);}
	}
	return seen;
}

async function loadServicesByIds(
	db: SqlDb,
	serviceIds: Array<string>
): Promise<Map<string, ServiceDetailRow>> {
	const map = new Map<string, ServiceDetailRow>();
	for (let i = 0; i < serviceIds.length; i += 90) {
		const chunk = serviceIds.slice(i, i + 90);
		const placeholders = chunk.map((_, idx) => `?${idx + 1}`).join(', ');
		const res = await db
			.prepare(`${SERVICE_DETAIL_SELECT} WHERE s.id IN (${placeholders})`)
			.bind(...chunk)
			.all<ServiceDetailRow>();
		for (const row of res.results) {map.set(row.id, row);}
	}
	return map;
}

export async function applyAttendanceMutations(
	db: SqlDb,
	actor: AuthUser,
	mutations: Array<AttendanceMutation>,
	notifier: RoomNotifier = noopRoomNotifier
): Promise<{
	results: Array<MutationResult>;
	affectedServiceIds: Array<string>;
	rosterChanged: boolean;
}> {
	if (mutations.length === 0) {
		return { results: [], affectedServiceIds: [], rosterChanged: false };
	}

	for (const mut of mutations) {
		if (!mut.mutationId) {
			throw new ServiceError('mutationId is required for every mutation', 400);
		}
	}

	const uniqueMutationIds = Array.from(new Set(mutations.map((m) => m.mutationId)));
	const uniqueServiceIds = Array.from(new Set(mutations.map((m) => m.serviceId)));
	const [seenIds, servicesById] = await Promise.all([
		loadSeenMutationIds(db, uniqueMutationIds),
		loadServicesByIds(db, uniqueServiceIds)
	]);

	// Resolve cleared outcomes using the shared Check-In rules module for closed `infer_absent` services.
	const clearTargets: Array<{
		mut: Extract<AttendanceMutation, { type: 'clear_checkin' }>;
		service: ServiceDetailRow;
	}> = [];
	for (const mut of mutations) {
		if (mut.type !== 'clear_checkin') {continue;}
		const svc = servicesById.get(mut.serviceId);
		if (svc?.status === 'closed' && svc.closeBehavior === 'infer_absent') {
			clearTargets.push({ mut, service: svc });
		}
	}
	const clearedOutcomeByKey = new Map<string, 'absent' | 'excused' | null>();
	if (clearTargets.length > 0) {
		const targetMemberIds = Array.from(new Set(clearTargets.map((t) => t.mut.memberId)));
		const targetServices = Array.from(
			new Map(clearTargets.map((t) => [t.service.id, t.service])).values()
		);
		const [membersById, assignedEntries, snoozedEntries] = await Promise.all([
			loadMembersRuleByIds(db, targetMemberIds),
			Promise.all(
				targetServices.map(async (svc) => [svc.id, await loadAssignedMemberSet(db, svc)] as const)
			),
			Promise.all(
				targetServices.map(
					async (svc) =>
						[
							svc.id,
							await loadActiveSnoozedSet(db, svc.serviceDate, svc.eventTypeId, targetMemberIds)
						] as const
				)
			)
		]);
		const assignedByService = new Map(assignedEntries);
		const snoozedByService = new Map(snoozedEntries);

		for (const { mut, service } of clearTargets) {
			const member = membersById.get(mut.memberId);
			const isSnoozed = snoozedByService.get(service.id)?.has(mut.memberId) ?? false;
			const outcome = resolveClearedCheckInOutcome(
				member,
				service,
				assignedByService.get(service.id) ?? null,
				isSnoozed
			);
			clearedOutcomeByKey.set(`${mut.serviceId}:${mut.memberId}`, outcome);
		}
	}

	const results: Array<MutationResult> = [];
	const serviceSet = new Set<string>();
	const statements: Array<SqlPrepared> = [];
	const nowIso = new Date().toISOString();
	let rosterChanged = false;

	for (const mut of mutations) {
		if (seenIds.has(mut.mutationId)) {
			results.push({
				mutationId: mut.mutationId,
				applied: false,
				alreadyProcessed: true,
				affectedServiceIds: []
			});
			continue;
		}
		seenIds.add(mut.mutationId);

		const service = servicesById.get(mut.serviceId);
		if (!service) {
			throw new ServiceError(`Service ${mut.serviceId} not found`, 404);
		}

		if (mut.type === 'set_present' || mut.type === 'mark_late_present') {
			const checkedInAt = mut.checkedInAt || nowIso;
			const isLate = computeIsLate(mut.type, service, checkedInAt);

			statements.push(
				db
					.prepare(
						`INSERT INTO attendance_logs
						 (id, service_id, member_id, status, is_late, checked_in_at, updated_by, updated_at)
						 VALUES (?1, ?2, ?3, 'present', ?4, ?5, ?6, ?7)
						 ON CONFLICT(service_id, member_id) DO UPDATE SET
							status = 'present',
							is_late = excluded.is_late,
							checked_in_at = excluded.checked_in_at,
							updated_by = excluded.updated_by,
							updated_at = excluded.updated_at`
					)
					.bind(
						crypto.randomUUID(),
						mut.serviceId,
						mut.memberId,
						isLate,
						checkedInAt,
						actor.id,
						nowIso
					)
			);
			serviceSet.add(mut.serviceId);
		} else if (mut.type === 'clear_checkin') {
			const clearedStatus = clearedOutcomeByKey.get(`${mut.serviceId}:${mut.memberId}`) ?? null;
			if (clearedStatus) {
				statements.push(
					db
						.prepare(
							`UPDATE attendance_logs
							 SET status = ?3, is_late = 0, checked_in_at = NULL, updated_by = ?4, updated_at = ?5
							 WHERE service_id = ?1 AND member_id = ?2`
						)
						.bind(mut.serviceId, mut.memberId, clearedStatus, actor.id, nowIso)
				);
			} else {
				statements.push(
					db
						.prepare('DELETE FROM attendance_logs WHERE service_id = ?1 AND member_id = ?2')
						.bind(mut.serviceId, mut.memberId)
				);
			}
			serviceSet.add(mut.serviceId);
		} else if (mut.type === 'create_visitor_household') {
			if (!Array.isArray(mut.members) || mut.members.length === 0) {
				throw new ServiceError('Visitor submission must include at least one person', 400);
			}

			const familyName = mut.familyName?.trim() || null;
			const householdId = familyName ? (mut.householdId ?? crypto.randomUUID()) : null;

			if (householdId && familyName) {
				statements.push(
					db
						.prepare(
							`INSERT OR IGNORE INTO households (id, family_name, created_at, updated_at)
							 VALUES (?1, ?2, ?3, ?4)`
						)
						.bind(householdId, familyName, nowIso, nowIso)
				);
			}

			const checkedInAt = mut.checkedInAt || nowIso;
			const isLate = computeIsLate('set_present', service, checkedInAt);

			for (const person of mut.members) {
				const fullName = person.fullName.trim();
				if (!fullName) {
					throw new ServiceError('Every visitor must have a full name', 400);
				}
				const role = person.role === 'regular_visitor' ? 'regular_visitor' : 'first_timer';
				const memberId = person.id || crypto.randomUUID();
				const contactNumber = person.contactNumber?.trim() || null;
				const messengerHandle = normalizeMessengerHandle(person.messengerHandle);

				statements.push(
					db
						.prepare(
							`INSERT OR IGNORE INTO members
							 (id, household_id, full_name, role, contact_number, messenger_handle, is_active, created_at, updated_at)
							 VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, ?7, ?8)`
						)
						.bind(
							memberId,
							householdId,
							fullName,
							role,
							contactNumber,
							messengerHandle,
							nowIso,
							nowIso
						),
					db
						.prepare(
							`INSERT INTO attendance_logs
							 (id, service_id, member_id, status, is_late, checked_in_at, updated_by, updated_at)
							 VALUES (?1, ?2, ?3, 'present', ?4, ?5, ?6, ?7)
							 ON CONFLICT(service_id, member_id) DO UPDATE SET
								status = 'present',
								is_late = excluded.is_late,
								checked_in_at = excluded.checked_in_at,
								updated_by = excluded.updated_by,
								updated_at = excluded.updated_at`
						)
						.bind(
							crypto.randomUUID(),
							mut.serviceId,
							memberId,
							isLate,
							checkedInAt,
							actor.id,
							nowIso
						)
				);
			}

			serviceSet.add(mut.serviceId);
			rosterChanged = true;
		}

		statements.push(
			db
				.prepare(
					'INSERT OR IGNORE INTO processed_mutations (mutation_id, user_id, processed_at) VALUES (?1, ?2, ?3)'
				)
				.bind(mut.mutationId, actor.id, nowIso)
		);

		results.push({
			mutationId: mut.mutationId,
			applied: true,
			affectedServiceIds: [mut.serviceId],
			rosterChanged: mut.type === 'create_visitor_household'
		});
	}

	if (statements.length > 0) {
		await db.batch(statements);
	}

	const affectedServiceIds = Array.from(serviceSet);
	if (affectedServiceIds.length > 0 || rosterChanged) {
		await notifier.notify(
			{
				type: rosterChanged ? 'roster_updated' : 'attendance_updated',
				serviceId: affectedServiceIds[0],
				payload: { affectedServiceIds },
				emittedAt: new Date().toISOString()
			},
			{ dirtySheets: true }
		);
	}

	return {
		results,
		affectedServiceIds,
		rosterChanged
	};
}

export async function getBootstrapSyncPayload(db: SqlDb, user: AuthUser) {
	const [householdsRes, membersRes, eventTypesRes, eventMembersRes, servicesRes, logsRes] =
		await Promise.all([
			db
				.prepare('SELECT id, family_name AS familyName, updated_at AS updatedAt FROM households ORDER BY family_name ASC')
				.all<HouseholdItem>(),
			db
				.prepare(
					`SELECT id, household_id AS householdId, full_name AS fullName, role,
					        contact_number AS contactNumber, messenger_handle AS messengerHandle,
					        is_active AS isActive, updated_at AS updatedAt
					 FROM members
					 WHERE is_active = 1
					 ORDER BY full_name ASC`
				)
				.all<MemberItem>(),
			db
				.prepare(
					`SELECT id, name, color, default_weekday AS defaultWeekday, close_behavior AS closeBehavior,
					        streak_mode AS streakMode, streak_threshold AS streakThreshold,
					        include_regular_visitors AS includeRegularVisitors, audience_scope AS audienceScope,
					        sort_order AS sortOrder
					 FROM event_types
					 WHERE is_active = 1
					 ORDER BY sort_order ASC, name ASC`
				)
				.all<EventTypeItem>(),
			db
				.prepare('SELECT event_type_id AS eventTypeId, member_id AS memberId FROM event_type_members')
				.all<EventTypeMemberItem>(),
			db
				.prepare(
					`SELECT s.id, s.event_type_id AS eventTypeId, et.name AS eventTypeName, et.color AS eventColor,
					        et.close_behavior AS closeBehavior, et.streak_mode AS streakMode,
					        et.include_regular_visitors AS includeRegularVisitors, et.audience_scope AS audienceScope,
					        s.service_date AS serviceDate, s.title, s.status, s.closed_at AS closedAt, s.created_at AS createdAt
					 FROM services s
					 JOIN event_types et ON et.id = s.event_type_id
					 ORDER BY s.service_date DESC, s.created_at DESC
					 LIMIT 24`
				)
				.all<ServiceItem>(),
			db
				.prepare(
					`SELECT al.id, al.service_id AS serviceId, al.member_id AS memberId, al.status,
					        al.is_late AS isLate, al.checked_in_at AS checkedInAt, al.updated_at AS updatedAt
					 FROM attendance_logs al
					 WHERE al.service_id IN (
						SELECT id FROM services ORDER BY service_date DESC, created_at DESC LIMIT 24
					 )`
				)
				.all<AttendanceLogItem>()
		]);

	return {
		user,
		households: householdsRes.results,
		members: membersRes.results,
		eventTypes: eventTypesRes.results,
		eventTypeMembers: eventMembersRes.results,
		services: servicesRes.results,
		attendanceLogs: logsRes.results,
		syncedAt: new Date().toISOString()
	};
}
