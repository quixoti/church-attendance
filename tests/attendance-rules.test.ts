import { describe, expect, it } from 'vitest';
import { logKey, projectCheckInState } from '../src/lib/client/checkin-state';
import type { AuthUser } from '../src/lib/server/auth/sessions';
import {
	applyAttendanceMutations,
	closeService,
	getServiceDetail,
	openOrGetService
} from '../src/lib/server/services/attendance';
import {
	buildAssignedMemberSet,
	computeIsLate,
	isMemberExpectedForService,
	resolveClearedCheckInOutcome,
	resolveInferredOutcome
} from '../src/lib/shared/attendance-rules';
import type { BootstrapSnapshot, MemberRole, ServiceItem } from '../src/lib/shared/types';
import { createTestDb } from './helpers/sqlite-db';

const USHER: AuthUser = {
	id: '10000000-0000-4000-8000-000000000002',
	email: 'hannah@church.local',
	displayName: 'Usher Hannah Lim',
	role: 'usher'
};

const SUNDAY_EVENT_ID = '00000000-0000-4000-8000-000000000101';
const MIDWEEK_EVENT_ID = '00000000-0000-4000-8000-000000000102';
const YOUTH_EVENT_ID = '00000000-0000-4000-8000-000000000103';

// Seeded fixtures from seed/dev-seed.sql
const DANIEL_MEMBER_ID = '30000000-0000-4000-8000-000000000001'; // member, NOT in Youth Night assigned_group
const RAMON_SNOOZED_ID = '30000000-0000-4000-8000-000000000031'; // member, snoozed until 2026-12-15

function makeClientSnapshot(params: {
	service: ServiceItem;
	memberId: string;
	memberRole: MemberRole;
	assignedMemberIds: Array<string>;
}): BootstrapSnapshot {
	return {
		user: USHER,
		households: [],
		members: [
			{
				id: params.memberId,
				householdId: null,
				fullName: 'Test Person',
				role: params.memberRole,
				contactNumber: null,
				messengerHandle: null,
				isActive: 1,
				updatedAt: '2026-12-06T00:00:00.000Z'
			}
		],
		eventTypes: [],
		eventTypeMembers: params.assignedMemberIds.map((id) => ({
			eventTypeId: params.service.eventTypeId,
			memberId: id
		})),
		services: [params.service],
		attendanceLogs: [
			{
				id: 'log-1',
				serviceId: params.service.id,
				memberId: params.memberId,
				status: 'present',
				isLate: 0,
				checkedInAt: '2026-12-06T01:40:00.000Z',
				updatedAt: '2026-12-06T01:40:00.000Z'
			}
		],
		syncedAt: '2026-12-06T01:40:00.000Z'
	};
}

describe('Shared Check-In attendance rules', () => {
	it('computes Late Check-In consistently', () => {
		const closed = { status: 'closed' as const, closedAt: '2026-12-06T02:00:00.000Z' };
		const open = { status: 'open' as const, closedAt: null };

		expect(computeIsLate('mark_late_present', open, '2026-12-06T01:00:00.000Z')).toBe(1);
		expect(computeIsLate('set_present', open, '2026-12-06T03:00:00.000Z')).toBe(0);
		expect(computeIsLate('set_present', closed, '2026-12-06T01:59:59.000Z')).toBe(0);
		expect(computeIsLate('set_present', closed, '2026-12-06T02:00:01.000Z')).toBe(1);
	});

	it('excludes inactive members, first-timers, non-opted-in regular visitors, and out-of-group members', () => {
		const service = {
			status: 'closed' as const,
			eventTypeId: 'et-youth',
			closeBehavior: 'infer_absent' as const,
			includeRegularVisitors: 0,
			audienceScope: 'assigned_group' as const
		};
		const assigned = buildAssignedMemberSet(service, [{ eventTypeId: 'et-youth', memberId: 'm1' }]);

		expect(isMemberExpectedForService({ id: 'm1', role: 'member', isActive: 1 }, service, assigned)).toBe(true);
		expect(isMemberExpectedForService({ id: 'm1', role: 'member', isActive: 0 }, service, assigned)).toBe(false);
		expect(isMemberExpectedForService({ id: 'm2', role: 'member', isActive: 1 }, service, assigned)).toBe(false);
		expect(resolveInferredOutcome({ id: 'm1', role: 'first_timer', isActive: 1 }, service, assigned, false)).toBeNull();
		expect(resolveInferredOutcome({ id: 'm1', role: 'member', isActive: 1 }, service, assigned, true)).toBe('excused');
		expect(resolveClearedCheckInOutcome({ id: 'm1', role: 'member', isActive: 1 }, { ...service, status: 'open' }, assigned, true)).toBeNull();
	});

	it('matches client projection and server persistence for clear_checkin across the full matrix', async () => {
		const cases: Array<{
			name: string;
			eventTypeId: string;
			serviceDate: string;
			closeFirst: boolean;
			includeRegularVisitors?: number;
			role: MemberRole;
			inAssignedGroup?: boolean;
			expectedStatus: 'absent' | undefined;
		}> = [
			{
				name: 'member on closed infer_absent (all_eligible)',
				eventTypeId: SUNDAY_EVENT_ID,
				serviceDate: '2026-12-06',
				closeFirst: true,
				role: 'member',
				expectedStatus: 'absent'
			},
			{
				name: 'first_timer on closed infer_absent',
				eventTypeId: SUNDAY_EVENT_ID,
				serviceDate: '2026-12-06',
				closeFirst: true,
				role: 'first_timer',
				expectedStatus: undefined
			},
			{
				name: 'regular_visitor when include_regular_visitors = 0',
				eventTypeId: SUNDAY_EVENT_ID,
				serviceDate: '2026-12-06',
				closeFirst: true,
				includeRegularVisitors: 0,
				role: 'regular_visitor',
				expectedStatus: undefined
			},
			{
				name: 'regular_visitor when include_regular_visitors = 1',
				eventTypeId: SUNDAY_EVENT_ID,
				serviceDate: '2026-12-06',
				closeFirst: true,
				includeRegularVisitors: 1,
				role: 'regular_visitor',
				expectedStatus: 'absent'
			},
			{
				name: 'member outside assigned_group on closed infer_absent',
				eventTypeId: YOUTH_EVENT_ID,
				serviceDate: '2026-12-04',
				closeFirst: true,
				role: 'member',
				inAssignedGroup: false,
				expectedStatus: undefined
			},
			{
				name: 'member inside assigned_group on closed infer_absent',
				eventTypeId: YOUTH_EVENT_ID,
				serviceDate: '2026-12-04',
				closeFirst: true,
				role: 'member',
				inAssignedGroup: true,
				expectedStatus: 'absent'
			},
			{
				name: 'member on closed present_only',
				eventTypeId: MIDWEEK_EVENT_ID,
				serviceDate: '2026-12-02',
				closeFirst: true,
				role: 'member',
				expectedStatus: undefined
			},
			{
				name: 'member on open infer_absent',
				eventTypeId: SUNDAY_EVENT_ID,
				serviceDate: '2026-12-06',
				closeFirst: false,
				role: 'member',
				expectedStatus: undefined
			}
		];

		for (let i = 0; i < cases.length; i++) {
			const c = cases[i];
			const { db, raw } = createTestDb(true);

			if (c.includeRegularVisitors !== undefined) {
				raw
					.prepare('UPDATE event_types SET include_regular_visitors = ? WHERE id = ?')
					.run(c.includeRegularVisitors, c.eventTypeId);
			}

			// Configure Daniel Reyes role and assigned_group membership for this case
			raw.prepare('UPDATE members SET role = ? WHERE id = ?').run(c.role, DANIEL_MEMBER_ID);
			raw
				.prepare('DELETE FROM event_type_members WHERE event_type_id = ? AND member_id = ?')
				.run(c.eventTypeId, DANIEL_MEMBER_ID);
			if (c.inAssignedGroup) {
				raw
					.prepare('INSERT INTO event_type_members (event_type_id, member_id) VALUES (?, ?)')
					.run(c.eventTypeId, DANIEL_MEMBER_ID);
			}

			const opened = await openOrGetService(db, {
				eventTypeId: c.eventTypeId,
				serviceDate: c.serviceDate
			});

			await applyAttendanceMutations(db, USHER, [
				{
					mutationId: `setup-present-${i}`,
					type: 'set_present',
					serviceId: opened.service.id,
					memberId: DANIEL_MEMBER_ID,
					checkedInAt: `${c.serviceDate}T01:40:00.000Z`
				}
			]);

			const activeService = c.closeFirst
				? (await closeService(db, USHER, opened.service.id)).service
				: opened.service;

			const clearMutation = {
				mutationId: `clear-${i}`,
				type: 'clear_checkin' as const,
				serviceId: activeService.id,
				memberId: DANIEL_MEMBER_ID
			};

			// Client optimistic projection
			const snapshot = makeClientSnapshot({
				service: activeService,
				memberId: DANIEL_MEMBER_ID,
				memberRole: c.role,
				assignedMemberIds: c.inAssignedGroup ? [DANIEL_MEMBER_ID] : []
			});
			const projected = projectCheckInState(snapshot, [
				{ id: clearMutation.mutationId, queuedAt: `${c.serviceDate}T02:10:00.000Z`, mutation: clearMutation }
			]);
			const clientStatus = projected.logsByServiceAndMember.get(
				logKey(activeService.id, DANIEL_MEMBER_ID)
			)?.status;

			// Server mutation application
			await applyAttendanceMutations(db, USHER, [clearMutation]);
			const detail = await getServiceDetail(db, activeService.id);
			const serverStatus = detail.logs.find((l) => l.memberId === DANIEL_MEMBER_ID)?.status;

			expect(clientStatus, `client mismatch for: ${c.name}`).toBe(c.expectedStatus);
			expect(serverStatus, `server mismatch for: ${c.name}`).toBe(c.expectedStatus);
			expect(clientStatus, `client/server parity for: ${c.name}`).toBe(serverStatus);
		}
	});

	it('keeps snooze privacy server-side: client projects absent, server reconciles excused', async () => {
		const { db } = createTestDb(true);
		const opened = await openOrGetService(db, {
			eventTypeId: SUNDAY_EVENT_ID,
			serviceDate: '2026-12-06'
		});
		await applyAttendanceMutations(db, USHER, [
			{
				mutationId: 'snooze-present-1',
				type: 'set_present',
				serviceId: opened.service.id,
				memberId: RAMON_SNOOZED_ID,
				checkedInAt: '2026-12-06T01:40:00.000Z'
			}
		]);
		const { service: closed } = await closeService(db, USHER, opened.service.id);

		const clearMutation = {
			mutationId: 'snooze-clear-1',
			type: 'clear_checkin' as const,
			serviceId: closed.id,
			memberId: RAMON_SNOOZED_ID
		};

		const snapshot = makeClientSnapshot({
			service: closed,
			memberId: RAMON_SNOOZED_ID,
			memberRole: 'member',
			assignedMemberIds: []
		});
		const projected = projectCheckInState(snapshot, [
			{ id: clearMutation.mutationId, queuedAt: '2026-12-06T02:10:00.000Z', mutation: clearMutation }
		]);
		expect(
			projected.logsByServiceAndMember.get(logKey(closed.id, RAMON_SNOOZED_ID))?.status
		).toBe('absent');

		await applyAttendanceMutations(db, USHER, [clearMutation]);
		const detail = await getServiceDetail(db, closed.id);
		expect(detail.logs.find((l) => l.memberId === RAMON_SNOOZED_ID)?.status).toBe('excused');
	});
});
