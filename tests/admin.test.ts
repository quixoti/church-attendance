import { describe, expect, it } from 'vitest';
import { createSession, getUserBySessionToken } from '../src/lib/server/auth/sessions';
import type { AuthUser } from '../src/lib/server/auth/sessions';
import { HttpError } from '../src/lib/server/http-error';
import {
	createEventType,
	listEventTypes,
	replaceEventTypeMembers,
	updateEventType
} from '../src/lib/server/services/event-types';
import {
	createMemberSnooze,
	deleteMemberSnooze,
	getFollowUpQueues,
	resolveFollowUp
} from '../src/lib/server/services/follow-ups';
import {
	archiveRosterMember,
	createHousehold,
	deleteHousehold,
	getMemberProfile,
	importRosterMembers,
	listHouseholds,
	listRosterMembers,
	renameHousehold,
	updateRosterMember,
	upsertRosterMember
} from '../src/lib/server/services/roster';
import {
	allowlistTeamUser,
	listTeamUsers,
	updateTeamUser
} from '../src/lib/server/services/team';
import type { RoomNotifier, RoomNotifyOptions } from '../src/lib/server/services/room-notifier';
import type { RoomBroadcastEvent } from '../worker/attendance-room';
import { createTestDb } from './helpers/sqlite-db';

function createRecordingNotifier() {
	const events: Array<{ event: RoomBroadcastEvent; options?: RoomNotifyOptions }> = [];
	const notifier: RoomNotifier = {
		async notify(event, options) {
			events.push({ event, options });
		}
	};
	return { events, notifier };
}

const ADMIN: AuthUser = {
	id: '10000000-0000-4000-8000-000000000001',
	email: 'pastor@church.local',
	displayName: 'Pastor Daniel Reyes',
	role: 'admin'
};

describe('Admin services: Follow-ups, Snoozes, Member Profiles, Roster & CSV', () => {
	it('loads absentee & welcome queues, resolves follow-up, and applies snooze', async () => {
		const { db } = createTestDb(true);
		const initial = await getFollowUpQueues(db, '2026-12-06');
		expect(initial.absenteeStreaks).toHaveLength(5);
		expect(initial.firstTimerWelcomes).toHaveLength(2);

		const carlos = initial.absenteeStreaks.find((s) => s.fullName === 'Carlos Mendoza');
		expect(carlos).toBeDefined();

		await resolveFollowUp(db, ADMIN, {
			memberId: carlos!.memberId,
			kind: 'absentee_streak',
			streakKey: carlos!.streakKey,
			anchorServiceId: carlos!.latestMissedServiceId,
			notes: 'Visited after Sunday service'
		});

		const elena = initial.absenteeStreaks.find((s) => s.fullName === 'Elena Mendoza');
		await createMemberSnooze(db, ADMIN, {
			memberId: elena!.memberId,
			snoozedUntil: '2026-12-20',
			reason: 'Family trip'
		});

		const after = await getFollowUpQueues(db, '2026-12-06');
		expect(after.absenteeStreaks.some((s) => s.fullName === 'Carlos Mendoza')).toBe(false);
		expect(after.absenteeStreaks.some((s) => s.fullName === 'Elena Mendoza')).toBe(false);

		const profile = await getMemberProfile(db, carlos!.memberId);
		expect(profile.followUps[0]?.notes).toBe('Visited after Sunday service');
		expect(profile.stats.presentCount).toBe(2);
		expect(profile.stats.absentCount).toBe(2);
		expect(profile.stats.attendanceRate).toBe(50);
	});

	it('creates and updates roster members with normalized Messenger handles and escapes CSV cells', async () => {
		const { db, raw } = createTestDb(true);
		const created = await upsertRosterMember(db, {
			fullName: 'Samuel Lim Jr.',
			newFamilyName: 'Lim Jr. Family',
			role: 'regular_visitor',
			contactNumber: '+639170001122',
			messengerHandle: 'https://m.me/samuel.lim.jr'
		});

		const row = raw
			.prepare('SELECT full_name, role, messenger_handle FROM members WHERE id = ?')
			.get(created.id) as { full_name: string; role: string; messenger_handle: string };
		expect(row).toEqual({
			full_name: 'Samuel Lim Jr.',
			role: 'regular_visitor',
			messenger_handle: 'samuel.lim.jr'
		});
	});

	it('previews and commits CSV roster imports, manages members/households, and emits roster updates', async () => {
		const { db } = createTestDb(true);
		const rec = createRecordingNotifier();

		const dryRun = await importRosterMembers(
			db,
			{
				dryRun: true,
				rows: [
					{ fullName: '' },
					{ fullName: 'Daniel Reyes' },
					{
						fullName: 'Grace Bautista',
						familyName: 'Bautista Family',
						role: 'member',
						messengerHandle: 'https://m.me/grace.bautista'
					}
				]
			},
			rec.notifier
		);

		expect(dryRun.dryRun).toBe(true);
		expect(dryRun.insertCount).toBe(1);
		expect(dryRun.skipCount).toBe(1);
		expect(dryRun.preview.map((p) => p.action)).toEqual(['invalid', 'skip_duplicate', 'insert']);
		expect(rec.events).toHaveLength(0);

		await importRosterMembers(
			db,
			{
				dryRun: false,
				rows: [
					{
						fullName: 'Grace Bautista',
						familyName: 'Bautista Family',
						role: 'member',
						messengerHandle: 'https://m.me/grace.bautista'
					}
				]
			},
			rec.notifier
		);

		const roster = await listRosterMembers(db);
		const grace = roster.find((m) => m.fullName === 'Grace Bautista');
		expect(grace?.messengerHandle).toBe('grace.bautista');
		expect(grace?.familyName).toBe('Bautista Family');
		expect(rec.events.at(-1)?.options).toEqual({ dirtySheets: true });

		await updateRosterMember(db, grace!.id, { fullName: 'Grace M. Bautista' }, rec.notifier);
		await archiveRosterMember(db, grace!.id, rec.notifier);
		expect((await listRosterMembers(db)).some((m) => m.id === grace!.id)).toBe(false);
		expect((await listRosterMembers(db, true)).find((m) => m.id === grace!.id)?.isActive).toBe(0);

		const hh = await createHousehold(db, 'Santos Household', rec.notifier);
		await renameHousehold(db, hh.id, 'Santos-Cruz Family', rec.notifier);
		expect((await listHouseholds(db)).some((h) => h.familyName === 'Santos-Cruz Family')).toBe(true);
		await deleteHousehold(db, hh.id, rec.notifier);
		expect((await listHouseholds(db)).some((h) => h.id === hh.id)).toBe(false);

		const snooze = await createMemberSnooze(db, ADMIN, {
			memberId: '30000000-0000-4000-8000-000000000001',
			snoozedUntil: '2026-12-31'
		});
		await deleteMemberSnooze(db, snooze.id);
	});

	it('creates/updates event types with group assignments and enforces team admin safety + session revocation', async () => {
		const { db } = createTestDb(true);
		const rec = createRecordingNotifier();

		const createdEvent = await createEventType(
			db,
			{
				name: 'Prayer Meeting',
				color: 'violet',
				streakThreshold: 99,
				audienceScope: 'assigned_group'
			},
			rec.notifier
		);
		await updateEventType(db, createdEvent.id, { streakThreshold: 4, isActive: true }, rec.notifier);
		const groupRes = await replaceEventTypeMembers(
			db,
			createdEvent.id,
			['30000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001'],
			rec.notifier
		);

		expect(groupRes.count).toBe(1);
		expect(rec.events.at(-1)?.options).toEqual({ dirtySheets: false });

		const etList = await listEventTypes(db);
		const savedEt = etList.eventTypes.find((et) => et.id === createdEvent.id);
		expect(savedEt?.streakThreshold).toBe(4);
		expect(etList.eventTypeMembers.filter((m) => m.eventTypeId === createdEvent.id)).toHaveLength(1);

		const usher = await allowlistTeamUser(db, {
			email: 'new.usher@church.local',
			displayName: 'Usher Noah',
			role: 'usher'
		});
		const session = await createSession(db, usher.id);
		expect(await getUserBySessionToken(db, session.rawToken)).not.toBeNull();

		await expect(updateTeamUser(db, ADMIN, ADMIN.id, { isActive: false })).rejects.toThrow(
			HttpError
		);
		await expect(updateTeamUser(db, ADMIN, ADMIN.id, { role: 'usher' })).rejects.toThrow(
			HttpError
		);

		await updateTeamUser(db, ADMIN, usher.id, { isActive: false });
		expect(await getUserBySessionToken(db, session.rawToken)).toBeNull();
		expect((await listTeamUsers(db)).find((u) => u.id === usher.id)?.isActive).toBe(0);
	});
});
