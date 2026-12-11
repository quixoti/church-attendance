import { apiJson, readResponseError } from '$lib/client/api';
import {
	applyMutationsToSnapshot,
	buildCheckInViewModel,
	logKey,
	projectCheckInState,
	resolveServiceSelection
} from '$lib/client/checkin-state';
import type {
	CheckInFilterMode,
	CheckInViewModel,
	FamilyGroup,
	ProjectedCheckInState,
	ServiceSelectionResult,
	ServiceViewOverride
} from '$lib/client/checkin-state';
import {
	clearOfflineStorage,
	enqueueMutations,
	getAllQueuedMutations,
	loadBootstrapSnapshot,
	removeQueuedMutations,
	saveBootstrapSnapshot
} from '$lib/client/offline-db';
import type {
	AttendanceLogItem,
	BootstrapSnapshot,
	ClientAttendanceMutation,
	QueuedMutationEntry,
	ServiceItem
} from '$lib/shared/types';

export type {
	CheckInFilterMode,
	CheckInViewModel,
	FamilyGroup,
	ProjectedCheckInState,
	ServiceSelectionResult,
	ServiceViewOverride
};

export type SyncConnectionStatus =
	| 'live'
	| 'synced'
	| 'syncing'
	| 'sync_error'
	| 'offline'
	| 'auth_expired';

export interface OfflinePersistence {
	saveSnapshot(snapshot: BootstrapSnapshot): Promise<void>;
	loadSnapshot(): Promise<BootstrapSnapshot | null>;
	enqueueMutations(entries: Array<QueuedMutationEntry>): Promise<void>;
	getAllQueuedMutations(): Promise<Array<QueuedMutationEntry>>;
	removeQueuedMutations(ids: Array<string>): Promise<void>;
	clearAll(): Promise<void>;
}

export interface SyncSocketHandlers {
	onOpen(): void;
	onMessage(data: unknown): void;
	onClose(): void;
}

export interface SyncSocketHandle {
	send(data: string): void;
	close(): void;
}

export type SyncResponseResult<T> =
	| { kind: 'ok'; data: T }
	| { kind: 'unauthorized' }
	| { kind: 'rejected'; status: number; message: string }
	| { kind: 'transient_error'; status: number; message: string };

export interface SyncTransport {
	fetchBootstrap(): Promise<SyncResponseResult<BootstrapSnapshot>>;
	pushMutations(mutations: Array<ClientAttendanceMutation>): Promise<SyncResponseResult<void>>;
	openService(eventTypeId: string, serviceDate: string): Promise<string>;
	closeService(serviceId: string): Promise<{ markedAbsent: number; markedExcused: number }>;
	reopenService(serviceId: string): Promise<void>;
	openSocket(handlers: SyncSocketHandlers): SyncSocketHandle | null;
}

export interface SyncEnvironment {
	canRun(): boolean;
	isOnline(): boolean;
	subscribeConnectivity(onOnline: () => void, onOffline: () => void): () => void;
	nowIso(): string;
	newId(): string;
	setTimeout(fn: () => void, ms: number): ReturnType<typeof setTimeout>;
	clearTimeout(id: ReturnType<typeof setTimeout>): void;
	setInterval(fn: () => void, ms: number): ReturnType<typeof setInterval>;
	clearInterval(id: ReturnType<typeof setInterval>): void;
}

export interface SyncStoreDependencies {
	persistence: OfflinePersistence;
	transport: SyncTransport;
	env: SyncEnvironment;
}

function createBrowserPersistence(): OfflinePersistence {
	return {
		saveSnapshot: saveBootstrapSnapshot,
		loadSnapshot: loadBootstrapSnapshot,
		enqueueMutations,
		getAllQueuedMutations,
		removeQueuedMutations,
		clearAll: clearOfflineStorage
	};
}

function createBrowserTransport(): SyncTransport {
	return {
		async fetchBootstrap(): Promise<SyncResponseResult<BootstrapSnapshot>> {
			const res = await fetch('/api/sync/bootstrap', { cache: 'no-store' });
			if (res.status === 401) {
				return { kind: 'unauthorized' };
			}
			if (!res.ok) {
				const message = await readResponseError(res, 'Failed to refresh sync snapshot');
				return res.status >= 400 && res.status < 500
					? { kind: 'rejected', status: res.status, message }
					: { kind: 'transient_error', status: res.status, message };
			}
			return { kind: 'ok', data: await res.json<BootstrapSnapshot>() };
		},
		async pushMutations(
			mutations: Array<ClientAttendanceMutation>
		): Promise<SyncResponseResult<void>> {
			const res = await fetch('/api/mutations', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ mutations })
			});
			if (res.status === 401) {
				return { kind: 'unauthorized' };
			}
			if (!res.ok) {
				const message = await readResponseError(res, 'Sync failed');
				return res.status >= 400 && res.status < 500
					? { kind: 'rejected', status: res.status, message }
					: { kind: 'transient_error', status: res.status, message };
			}
			return { kind: 'ok', data: undefined };
		},
		async openService(eventTypeId: string, serviceDate: string): Promise<string> {
			const payload = await apiJson<{ service: { id: string } }>(
				'/api/services',
				{ method: 'POST', body: JSON.stringify({ eventTypeId, serviceDate }) },
				'Could not open service'
			);
			return payload.service.id;
		},
		async closeService(serviceId: string): Promise<{ markedAbsent: number; markedExcused: number }> {
			return apiJson<{ markedAbsent: number; markedExcused: number }>(
				`/api/services/${encodeURIComponent(serviceId)}/close`,
				{ method: 'POST' },
				'Could not close service'
			);
		},
		async reopenService(serviceId: string): Promise<void> {
			await apiJson(
				`/api/services/${encodeURIComponent(serviceId)}/reopen`,
				{ method: 'POST' },
				'Could not reopen service'
			);
		},
		openSocket(handlers: SyncSocketHandlers): SyncSocketHandle | null {
			if (typeof window === 'undefined') {return null;}
			const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
			const socket = new WebSocket(`${protocol}//${window.location.host}/api/ws`);
			socket.addEventListener('open', () => handlers.onOpen());
			socket.addEventListener('message', (event) => handlers.onMessage(event.data));
			socket.addEventListener('close', () => handlers.onClose());
			return {
				send(data: string) {
					if (socket.readyState === WebSocket.OPEN) {
						socket.send(data);
					}
				},
				close() {
					socket.close();
				}
			};
		}
	};
}

function createBrowserEnvironment(): SyncEnvironment {
	return {
		canRun: () => typeof window !== 'undefined',
		isOnline: () => (typeof navigator !== 'undefined' ? navigator.onLine : true),
		subscribeConnectivity(onOnline: () => void, onOffline: () => void): () => void {
			if (typeof window === 'undefined') {return () => {};}
			window.addEventListener('online', onOnline);
			window.addEventListener('offline', onOffline);
			return () => {
				window.removeEventListener('online', onOnline);
				window.removeEventListener('offline', onOffline);
			};
		},
		nowIso: () => new Date().toISOString(),
		newId: () => crypto.randomUUID(),
		setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
		clearTimeout: (id) => globalThis.clearTimeout(id),
		setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
		clearInterval: (id) => globalThis.clearInterval(id)
	};
}

export class SyncStore {
	snapshot = $state<BootstrapSnapshot | null>(null);
	outbox = $state<Array<QueuedMutationEntry>>([]);
	online = $state<boolean>(true);
	wsConnected = $state<boolean>(false);
	peerCount = $state<number>(1);
	syncing = $state<boolean>(false);
	authExpired = $state<boolean>(false);
	loading = $state<boolean>(true);
	lastError = $state<string | null>(null);

	projected = $derived(projectCheckInState(this.snapshot, this.outbox));

	status = $derived.by<SyncConnectionStatus>(() => {
		if (this.authExpired) {return 'auth_expired';}
		if (!this.online) {return 'offline';}
		if (this.syncing) {return 'syncing';}
		if (this.outbox.length > 0 && this.lastError) {return 'sync_error';}
		if (this.outbox.length > 0) {return 'syncing';}
		if (this.wsConnected) {return 'live';}
		return 'synced';
	});

	private readonly persistence: OfflinePersistence;
	private readonly transport: SyncTransport;
	private readonly env: SyncEnvironment;

	private unsubscribeConnectivity: (() => void) | null = null;
	private socket: SyncSocketHandle | null = null;
	private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
	private retryFlushTimer: ReturnType<typeof setTimeout> | null = null;
	private pingTimer: ReturnType<typeof setInterval> | null = null;
	private reconnectAttempts = 0;
	private flushPromise: Promise<void> | null = null;
	private bootstrapPromise: Promise<void> | null = null;
	private bootstrapDirty = false;
	private mutationEpoch = 0;
	private authEpoch = 0;

	constructor(deps: SyncStoreDependencies) {
		this.persistence = deps.persistence;
		this.transport = deps.transport;
		this.env = deps.env;
	}

	async init(initialSnapshot: BootstrapSnapshot | null = null): Promise<void> {
		if (!this.env.canRun()) {return;}

		const cached = await this.persistence.loadSnapshot();
		// A cached Service Worker HTML shell can carry an older SSR initialSnapshot than
		// IndexedDB if the user opened a service or synced online after the shell was cached.
		if (initialSnapshot && (!cached || initialSnapshot.syncedAt >= cached.syncedAt)) {
			this.snapshot = initialSnapshot;
			await this.persistence.saveSnapshot(initialSnapshot);
		} else if (cached) {
			this.snapshot = cached;
		} else if (!this.snapshot && initialSnapshot) {
			this.snapshot = initialSnapshot;
			await this.persistence.saveSnapshot(initialSnapshot);
		}

		this.outbox = await this.persistence.getAllQueuedMutations();
		this.online = this.env.isOnline();
		this.loading = false;

		if (!this.unsubscribeConnectivity) {
			this.unsubscribeConnectivity = this.env.subscribeConnectivity(
				() => {
					this.online = true;
					void this.flushOutbox();
					this.connectWebSocket();
				},
				() => {
					this.online = false;
					this.wsConnected = false;
				}
			);
		}

		if (this.online) {
			void this.refreshBootstrap();
			if (this.outbox.length > 0) {
				void this.flushOutbox();
			}
			this.connectWebSocket();
		}
	}

	selectService(
		todayDate: string,
		weekday: number,
		override: ServiceViewOverride
	): ServiceSelectionResult {
		return resolveServiceSelection(
			this.snapshot?.services ?? [],
			this.snapshot?.eventTypes ?? [],
			todayDate,
			weekday,
			override
		);
	}

	getViewModel(
		service: ServiceItem | null,
		searchQuery: string,
		filterMode: CheckInFilterMode
	): CheckInViewModel {
		return buildCheckInViewModel({
			households: this.projected.households,
			members: this.projected.members,
			logsMap: this.projected.logsByServiceAndMember,
			service,
			eventTypeMembers: this.snapshot?.eventTypeMembers ?? [],
			searchQuery,
			filterMode
		});
	}

	getAttendanceLog(serviceId: string, memberId: string): AttendanceLogItem | undefined {
		return this.projected.logsByServiceAndMember.get(logKey(serviceId, memberId));
	}

	markAuthExpired(): void {
		this.authEpoch += 1;
		this.authExpired = true;
		this.wsConnected = false;
		if (this.retryFlushTimer) {
			this.env.clearTimeout(this.retryFlushTimer);
			this.retryFlushTimer = null;
		}
		if (this.reconnectTimer) {
			this.env.clearTimeout(this.reconnectTimer);
			this.reconnectTimer = null;
		}
		if (this.pingTimer) {
			this.env.clearInterval(this.pingTimer);
			this.pingTimer = null;
		}
		if (this.socket) {
			this.socket.close();
			this.socket = null;
		}
	}

	async refreshBootstrap(): Promise<void> {
		if (!this.env.canRun() || !this.env.isOnline()) {return;}
		if (this.bootstrapPromise) {
			this.bootstrapDirty = true;
			return this.bootstrapPromise;
		}

		const run = this.executeRefreshLoop();
		this.bootstrapPromise = run;
		try {
			await run;
		} finally {
			this.bootstrapPromise = null;
		}
	}

	private async executeRefreshLoop(): Promise<void> {
		do {
			this.bootstrapDirty = false;
			if (this.outbox.length > 0 || this.flushPromise) {
				// Let the active or pending outbox flush finish first; it will trigger
				// a fresh bootstrap once all queued mutations have landed on the server.
				return;
			}
			const authEpochAtStart = this.authEpoch;
			const mutationEpochAtStart = this.mutationEpoch;
			try {
				const res = await this.transport.fetchBootstrap();
				if (res.kind === 'unauthorized') {
					this.markAuthExpired();
					return;
				}
				if (res.kind !== 'ok' || this.authEpoch !== authEpochAtStart) {return;}

				// Discard any snapshot fetched before or during a local mutation queue/flush
				// so a stale pre-undo server state never overwrites the outbox-emptied UI.
				if (this.mutationEpoch !== mutationEpochAtStart) {
					if (this.outbox.length > 0 || this.flushPromise) {
						return;
					}
					this.bootstrapDirty = true;
					continue;
				}

				this.snapshot = res.data;
				this.authExpired = false;
				this.lastError = null;
				await this.persistence.saveSnapshot(res.data);
			} catch {
				// Offline or transient network blip; keep cached snapshot.
				return;
			}
		} while (this.bootstrapDirty && this.env.canRun() && this.env.isOnline() && !this.authExpired);
	}

	private async appendAndSync(entries: Array<QueuedMutationEntry>): Promise<void> {
		if (entries.length === 0) {return;}
		this.mutationEpoch += 1;
		this.outbox = [...this.outbox, ...entries];
		await this.persistence.enqueueMutations(entries);
		if (this.online && !this.authExpired) {
			void this.flushOutbox();
		}
	}

	async queueMutation(mutation: ClientAttendanceMutation): Promise<void> {
		await this.appendAndSync([
			{
				id: mutation.mutationId,
				queuedAt: this.env.nowIso(),
				mutation
			}
		]);
	}

	async setPresent(serviceId: string, memberId: string, isLate = false): Promise<void> {
		await this.queueMutation({
			mutationId: this.env.newId(),
			type: isLate ? 'mark_late_present' : 'set_present',
			serviceId,
			memberId,
			checkedInAt: this.env.nowIso()
		});
	}

	async clearCheckIn(serviceId: string, memberId: string): Promise<void> {
		await this.queueMutation({
			mutationId: this.env.newId(),
			type: 'clear_checkin',
			serviceId,
			memberId
		});
	}

	async checkInHousehold(serviceId: string, uncheckedMemberIds: Array<string>): Promise<void> {
		if (uncheckedMemberIds.length === 0) {return;}
		const nowIso = this.env.nowIso();
		const entries: Array<QueuedMutationEntry> = uncheckedMemberIds.map((memberId) => {
			const mutationId = this.env.newId();
			return {
				id: mutationId,
				queuedAt: nowIso,
				mutation: {
					mutationId,
					type: 'set_present',
					serviceId,
					memberId,
					checkedInAt: nowIso
				}
			};
		});
		await this.appendAndSync(entries);
	}

	async createVisitorHousehold(input: {
		serviceId: string;
		familyName?: string | null;
		members: Array<{
			fullName: string;
			role: 'first_timer' | 'regular_visitor';
			contactNumber?: string | null;
			messengerHandle?: string | null;
		}>;
	}): Promise<void> {
		const householdId = input.familyName?.trim() ? this.env.newId() : null;
		await this.queueMutation({
			mutationId: this.env.newId(),
			type: 'create_visitor_household',
			serviceId: input.serviceId,
			checkedInAt: this.env.nowIso(),
			householdId,
			familyName: input.familyName?.trim() || null,
			members: input.members.map((m) => ({
				id: this.env.newId(),
				fullName: m.fullName.trim(),
				role: m.role,
				contactNumber: m.contactNumber?.trim() || null,
				messengerHandle: m.messengerHandle?.trim() || null
			}))
		});
	}

	async flushOutbox(): Promise<void> {
		while (this.flushPromise) {
			await this.flushPromise;
			if (!this.online || this.outbox.length === 0 || this.authExpired) {return;}
		}
		if (!this.online || this.outbox.length === 0 || this.authExpired) {return;}

		let sentAny = false;
		const run = this.executeFlushLoop(() => {
			sentAny = true;
		});
		this.flushPromise = run;
		try {
			await run;
		} finally {
			this.flushPromise = null;
		}

		// Run bootstrap refresh outside flushPromise so new taps made during refresh
		// flush immediately instead of blocking behind the snapshot GET.
		if (sentAny && this.online && this.outbox.length === 0 && !this.authExpired) {
			await this.refreshBootstrap();
		}
	}

	private scheduleRetryFlush(): void {
		if (!this.online || this.outbox.length === 0 || this.authExpired) {return;}
		if (this.retryFlushTimer) {
			this.env.clearTimeout(this.retryFlushTimer);
		}
		this.retryFlushTimer = this.env.setTimeout(() => {
			this.retryFlushTimer = null;
			void this.flushOutbox();
		}, 2500);
	}

	private async executeFlushLoop(onBatchSent: () => void): Promise<void> {
		this.syncing = true;
		if (this.retryFlushTimer) {
			this.env.clearTimeout(this.retryFlushTimer);
			this.retryFlushTimer = null;
		}

		let shouldRetryBackoff = false;
		try {
			while (this.online && this.outbox.length > 0 && !this.authExpired) {
				const batch = [...this.outbox];
				const res = await this.transport.pushMutations(batch.map((item) => item.mutation));

				if (res.kind === 'unauthorized') {
					this.markAuthExpired();
					return;
				}
				if (res.kind === 'rejected') {
					this.lastError = res.message;
					return;
				}
				if (res.kind === 'transient_error') {
					this.lastError = res.message;
					shouldRetryBackoff = true;
					return;
				}

				const sentIds = batch.map((b) => b.id);
				this.mutationEpoch += 1;
				await this.persistence.removeQueuedMutations(sentIds);
				const sentSet = new Set(sentIds);
				const nextSnapshot = applyMutationsToSnapshot(this.snapshot, batch);
				if (nextSnapshot) {
					this.snapshot = nextSnapshot;
				}
				this.outbox = this.outbox.filter((item) => !sentSet.has(item.id));
				this.authExpired = false;
				this.lastError = null;
				onBatchSent();
				if (nextSnapshot) {
					await this.persistence.saveSnapshot(nextSnapshot);
				}
			}
		} catch {
			this.online = this.env.isOnline();
			if (this.online && !this.authExpired) {
				this.lastError = 'Network sync retry pending';
				shouldRetryBackoff = true;
			}
		} finally {
			this.syncing = false;
			if (shouldRetryBackoff) {
				this.scheduleRetryFlush();
			}
		}
	}

	async openService(eventTypeId: string, serviceDate: string): Promise<string | null> {
		this.mutationEpoch += 1;
		const id = await this.transport.openService(eventTypeId, serviceDate);
		this.mutationEpoch += 1;
		await this.refreshBootstrap();
		return id;
	}

	async closeService(serviceId: string): Promise<{ markedAbsent: number; markedExcused: number }> {
		await this.flushOutbox();
		const pendingForService = this.outbox.filter(
			(entry) => entry.mutation.serviceId === serviceId
		).length;
		if (pendingForService > 0) {
			throw new Error(
				`Cannot close service while ${pendingForService} offline check-in${pendingForService === 1 ? '' : 's'} remain${pendingForService === 1 ? 's' : ''} unsynced. Retry sync first.`
			);
		}
		this.mutationEpoch += 1;
		const result = await this.transport.closeService(serviceId);
		this.mutationEpoch += 1;
		await this.refreshBootstrap();
		return result;
	}

	async reopenService(serviceId: string): Promise<void> {
		this.mutationEpoch += 1;
		await this.transport.reopenService(serviceId);
		this.mutationEpoch += 1;
		await this.refreshBootstrap();
	}

	connectWebSocket(): void {
		if (!this.env.canRun() || !this.online || this.authExpired) {return;}
		if (this.socket) {return;}

		const handle = this.transport.openSocket({
			onOpen: () => {
				this.wsConnected = true;
				this.reconnectAttempts = 0;
				if (this.pingTimer) {this.env.clearInterval(this.pingTimer);}
				this.pingTimer = this.env.setInterval(() => {
					this.socket?.send('ping');
				}, 30_000);
			},
			onMessage: (data) => {
				if (data === 'pong') {return;}
				try {
					const msg: unknown = JSON.parse(String(data));
					if (typeof msg !== 'object' || msg === null || !('type' in msg)) {
						return;
					}
					if (
						msg.type === 'peers_changed' &&
						'payload' in msg &&
						typeof msg.payload === 'object' &&
						msg.payload !== null &&
						'peerCount' in msg.payload &&
						typeof msg.payload.peerCount === 'number'
					) {
						this.peerCount = Math.max(1, msg.payload.peerCount);
						return;
					}
					if (
						msg.type === 'attendance_updated' ||
						msg.type === 'service_status_changed' ||
						msg.type === 'roster_updated'
					) {
						void this.refreshBootstrap();
					}
				} catch {
					// Ignore unparseable messages.
				}
			},
			onClose: () => {
				this.socket = null;
				this.wsConnected = false;
				if (this.pingTimer) {
					this.env.clearInterval(this.pingTimer);
					this.pingTimer = null;
				}
				if (this.online && !this.authExpired) {
					const delay = Math.min(30_000, 1500 * 2 ** this.reconnectAttempts);
					this.reconnectAttempts += 1;
					if (this.reconnectTimer) {this.env.clearTimeout(this.reconnectTimer);}
					this.reconnectTimer = this.env.setTimeout(() => {
						this.reconnectTimer = null;
						this.connectWebSocket();
					}, delay);
				}
			}
		});

		this.socket = handle;
	}

	async clearLocalData(): Promise<void> {
		this.destroy();
		this.mutationEpoch += 1;
		this.bootstrapDirty = false;
		this.snapshot = null;
		this.outbox = [];
		this.lastError = null;
		this.peerCount = 1;
		await this.persistence.clearAll();
	}

	destroy(): void {
		if (this.unsubscribeConnectivity) {
			this.unsubscribeConnectivity();
			this.unsubscribeConnectivity = null;
		}
		if (this.reconnectTimer) {
			this.env.clearTimeout(this.reconnectTimer);
			this.reconnectTimer = null;
		}
		if (this.retryFlushTimer) {
			this.env.clearTimeout(this.retryFlushTimer);
			this.retryFlushTimer = null;
		}
		if (this.pingTimer) {
			this.env.clearInterval(this.pingTimer);
			this.pingTimer = null;
		}
		if (this.socket) {
			this.socket.close();
			this.socket = null;
		}
		this.wsConnected = false;
	}
}

export function createSyncStore(
	overrides: Partial<SyncStoreDependencies> = {}
): SyncStore {
	return new SyncStore({
		persistence: overrides.persistence ?? createBrowserPersistence(),
		transport: overrides.transport ?? createBrowserTransport(),
		env: overrides.env ?? createBrowserEnvironment()
	});
}

export const syncStore = createSyncStore();
