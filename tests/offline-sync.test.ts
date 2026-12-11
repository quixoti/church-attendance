import { describe, expect, it, vi } from 'vitest';
import { createSyncStore } from '../src/lib/client/sync-store.svelte';
import type {
	OfflinePersistence,
	SyncEnvironment,
	SyncResponseResult,
	SyncSocketHandle,
	SyncSocketHandlers,
	SyncTransport
} from '../src/lib/client/sync-store.svelte';
import type {
	BootstrapSnapshot,
	ClientAttendanceMutation,
	QueuedMutationEntry
} from '../src/lib/shared/types';

function makeSnapshot(): BootstrapSnapshot {
	return {
		user: { id: 'u1', email: 'usher@church.local', displayName: 'Hannah', role: 'usher' },
		households: [{ id: 'h1', familyName: 'Reyes Family', updatedAt: '2026-12-06T00:00:00Z' }],
		members: [
			{
				id: 'm1',
				householdId: 'h1',
				fullName: 'Daniel Reyes',
				role: 'member',
				contactNumber: null,
				messengerHandle: null,
				isActive: 1,
				updatedAt: '2026-12-06T00:00:00Z'
			},
			{
				id: 'm2',
				householdId: 'h1',
				fullName: 'Miriam Reyes',
				role: 'member',
				contactNumber: null,
				messengerHandle: null,
				isActive: 1,
				updatedAt: '2026-12-06T00:00:00Z'
			}
		],
		eventTypes: [
			{
				id: 'et-sun',
				name: 'Sunday Worship',
				color: 'emerald',
				defaultWeekday: 0,
				closeBehavior: 'infer_absent',
				streakMode: 'main_streak',
				streakThreshold: 2,
				includeRegularVisitors: 0,
				audienceScope: 'all_eligible',
				sortOrder: 1
			},
			{
				id: 'et-mid',
				name: 'Midweek Meeting',
				color: 'sky',
				defaultWeekday: 3,
				closeBehavior: 'present_only',
				streakMode: 'none',
				streakThreshold: 2,
				includeRegularVisitors: 0,
				audienceScope: 'all_eligible',
				sortOrder: 2
			}
		],
		eventTypeMembers: [],
		services: [
			{
				id: 's1',
				eventTypeId: 'et-sun',
				eventTypeName: 'Sunday Worship',
				eventColor: 'emerald',
				closeBehavior: 'infer_absent',
				streakMode: 'main_streak',
				includeRegularVisitors: 0,
				audienceScope: 'all_eligible',
				serviceDate: '2026-12-06',
				title: null,
				status: 'open',
				closedAt: null,
				createdAt: '2026-12-06T01:00:00Z'
			}
		],
		attendanceLogs: [
			{
				id: 'l1',
				serviceId: 's1',
				memberId: 'm1',
				status: 'present',
				isLate: 0,
				checkedInAt: '2026-12-06T01:40:00Z',
				updatedAt: '2026-12-06T01:40:00Z'
			}
		],
		syncedAt: '2026-12-06T01:40:00Z'
	};
}

function createHarness(
	options: {
		online?: boolean;
		initialStoredSnapshot?: BootstrapSnapshot | null;
		fetchBootstrap?: () => Promise<SyncResponseResult<BootstrapSnapshot>>;
	} = {}
) {
	let storedSnapshot: BootstrapSnapshot | null = options.initialStoredSnapshot ?? null;
	let storedOutbox: Array<QueuedMutationEntry> = [];
	let isOnline = options.online ?? true;
	let seq = 0;
	let onOnlineCb: (() => void) | null = null;
	let onOfflineCb: (() => void) | null = null;

	const scheduledTimeouts = new Map<number, { fn: () => void; ms: number }>();
	let timerSeq = 1;

	let socketHandlers: SyncSocketHandlers | null = null;
	const sentSocketMessages: Array<string> = [];
	let socketClosed = false;

	const pushedBatches: Array<Array<ClientAttendanceMutation>> = [];
	const closedServices: Array<string> = [];

	let nextBootstrapResult: SyncResponseResult<BootstrapSnapshot> = {
		kind: 'ok',
		data: makeSnapshot()
	};
	let nextPushResult: SyncResponseResult<void> = { kind: 'ok', data: undefined };

	const persistence: OfflinePersistence = {
		async saveSnapshot(snapshot) {
			storedSnapshot = snapshot;
		},
		async loadSnapshot() {
			return storedSnapshot;
		},
		async enqueueMutations(entries) {
			storedOutbox = [...storedOutbox, ...entries];
		},
		async getAllQueuedMutations() {
			return [...storedOutbox];
		},
		async removeQueuedMutations(ids) {
			const set = new Set(ids);
			storedOutbox = storedOutbox.filter((e) => !set.has(e.id));
		},
		async clearAll() {
			storedSnapshot = null;
			storedOutbox = [];
		}
	};

	const transport: SyncTransport = {
		fetchBootstrap: vi.fn(async () =>
			options.fetchBootstrap ? options.fetchBootstrap() : nextBootstrapResult
		),
		pushMutations: vi.fn(async (mutations) => {
			pushedBatches.push(mutations);
			return nextPushResult;
		}),
		openService: vi.fn(async () => 's2'),
		closeService: vi.fn(async (serviceId) => {
			closedServices.push(serviceId);
			return { markedAbsent: 1, markedExcused: 0 };
		}),
		reopenService: vi.fn(async () => {}),
		openSocket(handlers): SyncSocketHandle {
			socketHandlers = handlers;
			socketClosed = false;
			return {
				send(data) {
					sentSocketMessages.push(data);
				},
				close() {
					socketClosed = true;
				}
			};
		}
	};

	const env: SyncEnvironment = {
		canRun: () => true,
		isOnline: () => isOnline,
		subscribeConnectivity(onOnline, onOffline) {
			onOnlineCb = onOnline;
			onOfflineCb = onOffline;
			return () => {
				onOnlineCb = null;
				onOfflineCb = null;
			};
		},
		nowIso: () => '2026-12-06T01:45:00Z',
		newId: () => {
			seq += 1;
			return `id-${seq}`;
		},
		setTimeout(fn, ms) {
			const id = timerSeq;
			timerSeq += 1;
			scheduledTimeouts.set(id, { fn, ms });
			return id as unknown as ReturnType<typeof setTimeout>;
		},
		clearTimeout(id) {
			scheduledTimeouts.delete(id as unknown as number);
		},
		setInterval(fn, ms) {
			const id = timerSeq;
			timerSeq += 1;
			scheduledTimeouts.set(id, { fn, ms });
			return id as unknown as ReturnType<typeof setInterval>;
		},
		clearInterval(id) {
			scheduledTimeouts.delete(id as unknown as number);
		}
	};

	const store = createSyncStore({ persistence, transport, env });

	return {
		store,
		transport,
		pushedBatches,
		closedServices,
		scheduledTimeouts,
		sentSocketMessages,
		isSocketClosed: () => socketClosed,
		getStoredOutbox: () => storedOutbox,
		getStoredSnapshot: () => storedSnapshot,
		setBootstrapResult: (res: SyncResponseResult<BootstrapSnapshot>) => {
			nextBootstrapResult = res;
		},
		setPushResult: (res: SyncResponseResult<void>) => {
			nextPushResult = res;
		},
		triggerOnline() {
			isOnline = true;
			onOnlineCb?.();
		},
		triggerOffline() {
			isOnline = false;
			onOfflineCb?.();
		},
		emitSocketOpen() {
			socketHandlers?.onOpen();
		},
		emitSocketMessage(payload: unknown) {
			socketHandlers?.onMessage(JSON.stringify(payload));
		},
		runPendingRetries() {
			const pending = Array.from(scheduledTimeouts.entries());
			scheduledTimeouts.clear();
			for (const [, entry] of pending) {
				entry.fn();
			}
		}
	};
}

describe('Deepened SyncStore doorway engine', () => {
	it('projects offline clear, check-in, visitor creation, and service selection view-model cleanly', async () => {
		const h = createHarness({ online: false });
		await h.store.init(makeSnapshot());

		expect(h.store.status).toBe('offline');

		await h.store.clearCheckIn('s1', 'm1');
		await h.store.setPresent('s1', 'm2');
		await h.store.createVisitorHousehold({
			serviceId: 's1',
			familyName: 'Alvarez Visitors',
			members: [
				{ fullName: 'Ana Alvarez', role: 'first_timer' },
				{ fullName: 'Ben Alvarez', role: 'first_timer' }
			]
		});

		expect(h.store.outbox).toHaveLength(3);
		expect(h.getStoredOutbox()).toHaveLength(3);

		const selToday = h.store.selectService('2026-12-06', 0, null);
		expect(selToday.displayedService?.id).toBe('s1');
		expect(selToday.needsTodayBanner).toBe(false);

		const vm = h.store.getViewModel(selToday.displayedService, '', 'all');
		expect(vm.presentCount).toBe(3);
		expect(vm.predictedAbsentOnClose).toBe(1);
		expect(h.store.getAttendanceLog('s1', 'm1')).toBeUndefined();
		expect(h.store.getAttendanceLog('s1', 'm2')?.status).toBe('present');
		expect(vm.groupedFamilies.some((g) => g.familyName === 'Alvarez Visitors')).toBe(true);

		const promptNextDay = h.store.selectService('2026-12-07', 1, null);
		expect(promptNextDay.needsTodayBanner).toBe(true);
		expect(promptNextDay.displayedService).toBeNull();

		const reviewedPast = h.store.selectService('2026-12-07', 1, { kind: 'past_fallback' });
		expect(reviewedPast.displayedService?.id).toBe('s1');

		const midweekSuggestion = h.store.selectService('2026-12-09', 3, null);
		expect(midweekSuggestion.defaultPick.suggestedEventType?.id).toBe('et-mid');

		h.store.destroy();
	});

	it('flushes queued household check-ins on reconnect and updates from live WebSocket events', async () => {
		const h = createHarness({ online: false });
		await h.store.init(makeSnapshot());

		await h.store.checkInHousehold('s1', ['m2']);
		expect(h.store.outbox).toHaveLength(1);
		expect(h.pushedBatches).toHaveLength(0);

		h.triggerOnline();
		await h.store.flushOutbox();

		expect(h.pushedBatches).toHaveLength(1);
		expect(h.store.outbox).toHaveLength(0);
		expect(h.getStoredOutbox()).toHaveLength(0);

		h.emitSocketOpen();
		expect(h.store.status).toBe('live');

		h.emitSocketMessage({ type: 'peers_changed', payload: { peerCount: 3 } });
		expect(h.store.peerCount).toBe(3);

		h.emitSocketMessage({ type: 'attendance_updated', serviceId: 's1' });
		expect(h.transport.fetchBootstrap).toHaveBeenCalled();

		h.store.destroy();
	});

	it('blocks closeService if queued mutations for that service remain unsynced, but permits closing other services', async () => {
		const h = createHarness({ online: false });
		const snap = makeSnapshot();
		snap.services.push({
			id: 's2',
			eventTypeId: 'et-mid',
			eventTypeName: 'Midweek Meeting',
			eventColor: 'sky',
			closeBehavior: 'present_only',
			streakMode: 'none',
			includeRegularVisitors: 0,
			audienceScope: 'all_eligible',
			serviceDate: '2026-12-09',
			title: null,
			status: 'open',
			closedAt: null,
			createdAt: '2026-12-09T01:00:00Z'
		});
		h.setBootstrapResult({ kind: 'ok', data: snap });
		await h.store.init(snap);

		await h.store.setPresent('s1', 'm2');

		await expect(h.store.closeService('s1')).rejects.toThrow(
			/Cannot close service while 1 offline check-in remains unsynced/
		);
		expect(h.closedServices).toEqual([]);

		// Queued check-in on s1 does not block closing unrelated s2.
		const s2Result = await h.store.closeService('s2');
		expect(s2Result).toEqual({ markedAbsent: 1, markedExcused: 0 });
		expect(h.closedServices).toEqual(['s2']);

		h.store.destroy();
	});

	it('halts auto-retry on 4xx rejections, expires auth on 401, and retries 5xx with backoff', async () => {
		const h = createHarness({ online: true });
		await h.store.init(makeSnapshot());
		await h.store.flushOutbox();

		// 1. Non-401 4xx rejection -> sync_error, keeps outbox, NO retry timer scheduled.
		h.setPushResult({ kind: 'rejected', status: 400, message: 'Invalid member reference' });
		await h.store.setPresent('s1', 'm2');
		await h.store.flushOutbox();

		expect(h.store.status).toBe('sync_error');
		expect(h.store.lastError).toBe('Invalid member reference');
		expect(h.store.outbox).toHaveLength(1);
		expect(h.scheduledTimeouts.size).toBe(0);

		// 2. Transient 5xx -> sync_error, schedules 2500ms retry backoff, succeeds on retry.
		h.setPushResult({ kind: 'transient_error', status: 503, message: 'D1 busy' });
		await h.store.flushOutbox();
		expect(h.store.status).toBe('sync_error');
		expect(h.scheduledTimeouts.size).toBe(1);

		h.setPushResult({ kind: 'ok', data: undefined });
		h.runPendingRetries();
		await h.store.flushOutbox();
		expect(h.store.outbox).toHaveLength(0);
		expect(h.store.lastError).toBeNull();

		// 3. 401 unauthorized -> auth_expired, keeps mutation safely queued, clears socket.
		h.setPushResult({ kind: 'unauthorized' });
		await h.store.clearCheckIn('s1', 'm1');
		await h.store.flushOutbox();

		expect(h.store.authExpired).toBe(true);
		expect(h.store.status).toBe('auth_expired');
		expect(h.store.outbox).toHaveLength(1);
		expect(h.isSocketClosed()).toBe(true);

		await h.store.clearLocalData();
		expect(h.store.snapshot).toBeNull();
		expect(h.store.outbox).toEqual([]);
		expect(h.getStoredOutbox()).toEqual([]);
		expect(h.getStoredSnapshot()).toBeNull();
	});

	it('keeps a newer IndexedDB snapshot when an offline Service Worker shell supplies stale SSR data', async () => {
		const staleSsrSnapshot = makeSnapshot();
		const newerCachedSnapshot: BootstrapSnapshot = {
			...makeSnapshot(),
			syncedAt: '2026-12-06T02:00:00Z',
			services: [
				...makeSnapshot().services,
				{
					id: 's2',
					eventTypeId: 'et-sun',
					eventTypeName: 'Sunday Worship',
					eventColor: 'emerald',
					closeBehavior: 'infer_absent',
					streakMode: 'main_streak',
					includeRegularVisitors: 0,
					audienceScope: 'all_eligible',
					serviceDate: '2026-12-13',
					title: null,
					status: 'open',
					closedAt: null,
					createdAt: '2026-12-06T02:00:00Z'
				}
			]
		};

		const h = createHarness({
			online: false,
			initialStoredSnapshot: newerCachedSnapshot
		});
		await h.store.init(staleSsrSnapshot);

		expect(h.store.snapshot?.syncedAt).toBe('2026-12-06T02:00:00Z');
		expect(h.store.snapshot?.services).toHaveLength(2);
		expect(h.getStoredSnapshot()?.syncedAt).toBe('2026-12-06T02:00:00Z');

		h.store.destroy();
	});

	it('discards stale pre-undo bootstrap responses and drains unchecks queued mid-refresh', async () => {
		const deferreds: Array<{
			resolve: (res: SyncResponseResult<BootstrapSnapshot>) => void;
		}> = [];
		const baseSnapshot = makeSnapshot();
		const presentSnapshot: BootstrapSnapshot = {
			...baseSnapshot,
			syncedAt: '2026-12-06T01:41:00Z',
			attendanceLogs: [
				...baseSnapshot.attendanceLogs,
				{
					id: 'l2',
					serviceId: 's1',
					memberId: 'm2',
					status: 'present',
					isLate: 0,
					checkedInAt: '2026-12-06T01:41:00Z',
					updatedAt: '2026-12-06T01:41:00Z'
				}
			]
		};
		const clearedSnapshot: BootstrapSnapshot = {
			...baseSnapshot,
			syncedAt: '2026-12-06T01:42:00Z'
		};

		const h = createHarness({
			online: true,
			fetchBootstrap: () =>
				new Promise<SyncResponseResult<BootstrapSnapshot>>((resolve) => {
					deferreds.push({ resolve });
				})
		});

		await h.store.init(baseSnapshot);
		// Resolve initial init() refresh with clean baseline.
		expect(deferreds.length).toBe(1);
		deferreds.shift()?.resolve({ kind: 'ok', data: baseSnapshot });
		await Promise.resolve();

		// 1. Tap m2 present -> push finishes, post-flush refreshBootstrap #1 is in flight.
		await h.store.setPresent('s1', 'm2');
		await vi.waitFor(() => {
			expect(deferreds.length).toBe(1);
		});
		expect(h.store.getAttendanceLog('s1', 'm2')?.status).toBe('present');

		// 2. While stale refresh #1 (which saw m2=present) is STILL in flight, user taps m2 to uncheck!
		await h.store.clearCheckIn('s1', 'm2');
		expect(h.store.getAttendanceLog('s1', 'm2')).toBeUndefined();

		// Resolve stale refresh #1 with m2='present'. SyncStore must discard it because
		// mutationEpoch advanced, trigger fresh refresh #2 after draining clear_checkin, and keep m2 unchecked!
		deferreds.shift()?.resolve({ kind: 'ok', data: presentSnapshot });

		await vi.waitFor(() => {
			expect(h.pushedBatches.flat().map((m) => m.type)).toEqual(['set_present', 'clear_checkin']);
			expect(deferreds.length).toBeGreaterThanOrEqual(1);
		});

		while (deferreds.length > 0) {
			deferreds.shift()?.resolve({ kind: 'ok', data: clearedSnapshot });
		}
		await h.store.flushOutbox();

		expect(h.store.outbox).toEqual([]);
		expect(h.store.getAttendanceLog('s1', 'm2')).toBeUndefined();

		// 3. Even if a WebSocket event starts a bootstrap before a subsequent uncheck completes,
		// stale present payloads are rejected and never flip m2 back to present.
		await h.store.setPresent('s1', 'm2');
		await vi.waitFor(() => {
			expect(deferreds.length).toBeGreaterThanOrEqual(1);
		});
		while (deferreds.length > 0) {
			deferreds.shift()?.resolve({ kind: 'ok', data: presentSnapshot });
		}
		await vi.waitFor(() => {
			expect(h.store.snapshot?.syncedAt).toBe(presentSnapshot.syncedAt);
		});
		expect(h.store.getAttendanceLog('s1', 'm2')?.status).toBe('present');

		// Delayed WS notification arrives from set_present right before user unchecks m2.
		h.emitSocketMessage({ type: 'attendance_updated', serviceId: 's1' });
		await vi.waitFor(() => {
			expect(deferreds.length).toBe(1);
		});
		await h.store.clearCheckIn('s1', 'm2');
		deferreds.shift()?.resolve({ kind: 'ok', data: presentSnapshot });

		await vi.waitFor(() => {
			expect(h.store.outbox).toEqual([]);
			expect(deferreds.length).toBeGreaterThanOrEqual(1);
		});
		while (deferreds.length > 0) {
			deferreds.shift()?.resolve({ kind: 'ok', data: clearedSnapshot });
		}
		await Promise.resolve();

		expect(h.store.getAttendanceLog('s1', 'm2')).toBeUndefined();
		h.store.destroy();
	});
});
