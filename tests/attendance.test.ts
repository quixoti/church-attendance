import { describe, expect, it } from 'vitest';
import type { RoomBroadcastEvent } from '../worker/attendance-room';
import type { AuthUser } from '../src/lib/server/auth/sessions';
import {
	applyAttendanceMutations,
	closeService,
	getServiceDetail,
	listServices,
	openOrGetService,
	reopenService
} from '../src/lib/server/services/attendance';
import type { RoomNotifier, RoomNotifyOptions } from '../src/lib/server/services/room-notifier';
import { createTestDb } from './helpers/sqlite-db';

interface RecordedNotification {
	event: RoomBroadcastEvent;
	options?: RoomNotifyOptions;
}

function createRecordingNotifier() {
	const events: Array<RecordedNotification> = [];
	const notifier: RoomNotifier = {
		async notify(event, options) {
			events.push({ event, options });
		}
	};
	return { events, notifier };
}

const USHER: AuthUser = {
	id: '10000000-0000-4000-8000-000000000002',
	email: 'hannah@church.local',
	displayName: 'Usher Hannah Lim',
	role: 'usher'
};

const SUNDAY_EVENT_ID = '00000000-0000-4000-8000-000000000101';
const MIDWEEK_EVENT_ID = '00000000-0000-4000-8000-000000000102';
const YOUTH_EVENT_ID = '00000000-0000-4000-8000-000000000103';

describe('Attendance engine, Close Service rules, and offline conflict safety', () => {
	it('opens or fetches a service idempotently for the same event type and date', async () => {
		const { db } = createTestDb(true);
		const first = await openOrGetService(db, {
			eventTypeId: SUNDAY_EVENT_ID,
			serviceDate: '2026-12-06'
		});
		const second = await openOrGetService(db, {
			eventTypeId: SUNDAY_EVENT_ID,
			serviceDate: '2026-12-06'
		});

		expect(first.created).toBe(true);
		expect(second.created).toBe(false);
		expect(second.service.id).toBe(first.service.id);
	});

	it('Close Service marks eligible members absent, snoozed members excused, and excludes first-timers & regular visitors', async () => {
		const { db, raw } = createTestDb(true);
		const { service } = await openOrGetService(db, {
			eventTypeId: SUNDAY_EVENT_ID,
			serviceDate: '2026-12-06'
		});

		// Check in Daniel Reyes (member)
		await applyAttendanceMutations(db, USHER, [
			{
				mutationId: 'mut-1',
				type: 'set_present',
				serviceId: service.id,
				memberId: '30000000-0000-4000-8000-000000000001',
				checkedInAt: '2026-12-06T01:40:00.000Z'
			}
		]);

		const closed = await closeService(db, USHER, service.id);
		// 44 total members: 1 checked in, 1 snoozed (Ramon Navarro until 2026-12-15) -> 42 absent, 1 excused
		expect(closed.markedAbsent).toBe(42);
		expect(closed.markedExcused).toBe(1);
		expect(closed.service.status).toBe('closed');

		// Regular visitors & first-timers should NOT have absent logs
		const visitorAbsences = raw
			.prepare(
				`SELECT COUNT(*) AS cnt FROM attendance_logs al
				 JOIN members m ON m.id = al.member_id
				 WHERE al.service_id = ? AND m.role != 'member'`
			)
			.get(service.id) as { cnt: number };
		expect(visitorAbsences.cnt).toBe(0);
	});

	it('Midweek Meeting (present_only) closes without marking anyone absent, and Youth Night tracks only its assigned group', async () => {
		const { db, raw } = createTestDb(true);

		const midweek = await openOrGetService(db, {
			eventTypeId: MIDWEEK_EVENT_ID,
			serviceDate: '2026-12-02'
		});
		const closedMidweek = await closeService(db, USHER, midweek.service.id);
		expect(closedMidweek.markedAbsent).toBe(0);
		expect(closedMidweek.markedExcused).toBe(0);

		const youth = await openOrGetService(db, {
			eventTypeId: YOUTH_EVENT_ID,
			serviceDate: '2026-12-04'
		});
		const closedYouth = await closeService(db, USHER, youth.service.id);
		// 6 youth members in assigned_group, none checked in -> 6 absent
		expect(closedYouth.markedAbsent).toBe(6);

		const totalYouthLogs = raw
			.prepare('SELECT COUNT(*) AS cnt FROM attendance_logs WHERE service_id = ?')
			.get(youth.service.id) as { cnt: number };
		expect(totalYouthLogs.cnt).toBe(6);
	});

	it('upgrades inferred absent to present (late) when offline check-in syncs after Close Service, and deduplicates retries', async () => {
		const { db, raw } = createTestDb(true);
		const { service } = await openOrGetService(db, {
			eventTypeId: SUNDAY_EVENT_ID,
			serviceDate: '2026-12-06'
		});

		await closeService(db, USHER, service.id);

		// Usher B reconnects after Close Service with a queued present tap from after closedAt
		const lateIso = new Date(Date.now() + 60_000).toISOString();
		const firstFlush = await applyAttendanceMutations(db, USHER, [
			{
				mutationId: 'offline-mut-late-1',
				type: 'set_present',
				serviceId: service.id,
				memberId: '30000000-0000-4000-8000-000000000002',
				checkedInAt: lateIso
			}
		]);
		expect(firstFlush.results[0].applied).toBe(true);

		// Retry same mutationId -> idempotent no-op
		const retryFlush = await applyAttendanceMutations(db, USHER, [
			{
				mutationId: 'offline-mut-late-1',
				type: 'set_present',
				serviceId: service.id,
				memberId: '30000000-0000-4000-8000-000000000002',
				checkedInAt: lateIso
			}
		]);
		expect(retryFlush.results[0].alreadyProcessed).toBe(true);

		const row = raw
			.prepare('SELECT status, is_late FROM attendance_logs WHERE service_id = ? AND member_id = ?')
			.get(service.id, '30000000-0000-4000-8000-000000000002') as {
			status: string;
			is_late: number;
		};
		expect(row).toEqual({ status: 'present', is_late: 1 });

		// Reopen returns status to open
		const reopened = await reopenService(db, service.id);
		expect(reopened.status).toBe('open');
	});

	it('creates a multi-member visitor household and checks everyone in atomically', async () => {
		const { db, raw } = createTestDb(true);
		const { service } = await openOrGetService(db, {
			eventTypeId: SUNDAY_EVENT_ID,
			serviceDate: '2026-12-06'
		});

		const householdId = '20000000-0000-4000-8000-000000000099';
		const outcome = await applyAttendanceMutations(db, USHER, [
			{
				mutationId: 'visitor-family-1',
				type: 'create_visitor_household',
				serviceId: service.id,
				checkedInAt: '2026-12-06T01:55:00.000Z',
				householdId,
				familyName: 'Morales Family',
				members: [
					{
						id: '30000000-0000-4000-8000-000000000091',
						fullName: 'Marco Morales',
						role: 'first_timer',
						contactNumber: '+639179990001',
						messengerHandle: 'https://m.me/marco.morales'
					},
					{
						id: '30000000-0000-4000-8000-000000000092',
						fullName: 'Nina Morales',
						role: 'first_timer'
					}
				]
			}
		]);

		expect(outcome.rosterChanged).toBe(true);
		const logs = raw
			.prepare(
				`SELECT m.full_name, m.messenger_handle, al.status
				 FROM attendance_logs al
				 JOIN members m ON m.id = al.member_id
				 WHERE m.household_id = ?
				 ORDER BY m.full_name ASC`
			)
			.all(householdId) as Array<{
			full_name: string;
			messenger_handle: string | null;
			status: string;
		}>;

		expect(logs).toEqual([
			{ full_name: 'Marco Morales', messenger_handle: 'marco.morales', status: 'present' },
			{ full_name: 'Nina Morales', messenger_handle: null, status: 'present' }
		]);
	});

	it('emits scoped room broadcasts and sheets-dirty flags through RoomNotifier and exposes service queries', async () => {
		const { db } = createTestDb(true);
		const rec = createRecordingNotifier();

		const opened = await openOrGetService(
			db,
			{ eventTypeId: SUNDAY_EVENT_ID, serviceDate: '2026-12-06' },
			rec.notifier
		);
		expect(opened.created).toBe(true);
		// Idempotent repeat does not re-emit service creation broadcast
		await openOrGetService(
			db,
			{ eventTypeId: SUNDAY_EVENT_ID, serviceDate: '2026-12-06' },
			rec.notifier
		);

		await applyAttendanceMutations(
			db,
			USHER,
			[
				{
					mutationId: 'rec-mut-1',
					type: 'set_present',
					serviceId: opened.service.id,
					memberId: '30000000-0000-4000-8000-000000000001',
					checkedInAt: '2026-12-06T01:40:00.000Z'
				}
			],
			rec.notifier
		);
		// Idempotent retry emits nothing
		await applyAttendanceMutations(
			db,
			USHER,
			[
				{
					mutationId: 'rec-mut-1',
					type: 'set_present',
					serviceId: opened.service.id,
					memberId: '30000000-0000-4000-8000-000000000001',
					checkedInAt: '2026-12-06T01:40:00.000Z'
				}
			],
			rec.notifier
		);

		await closeService(db, USHER, opened.service.id, rec.notifier);

		// Clearing check-in after close on an infer_absent member restores inferred absent cleanly
		await applyAttendanceMutations(
			db,
			USHER,
			[
				{
					mutationId: 'rec-mut-clear',
					type: 'clear_checkin',
					serviceId: opened.service.id,
					memberId: '30000000-0000-4000-8000-000000000001'
				}
			],
			rec.notifier
		);

		const detail = await getServiceDetail(db, opened.service.id);
		const clearedLog = detail.logs.find(
			(l) => l.memberId === '30000000-0000-4000-8000-000000000001'
		);
		expect(clearedLog?.status).toBe('absent');

		const services = await listServices(db);
		expect(services.some((s) => s.id === opened.service.id)).toBe(true);

		await reopenService(db, opened.service.id, rec.notifier);

		expect(rec.events.map((e) => e.event.type)).toEqual([
			'service_status_changed',
			'attendance_updated',
			'service_status_changed',
			'attendance_updated',
			'service_status_changed'
		]);
		expect(rec.events[0].options).toEqual({ dirtySheets: true });
		expect(rec.events[2].options).toEqual({ dirtySheets: true, immediateSheets: true });
		expect(rec.events[2].event.payload).toEqual({
			status: 'closed',
			markedAbsent: 42,
			markedExcused: 1
		});
		expect(rec.events[4].event.payload).toEqual({ status: 'open' });
	});
});
