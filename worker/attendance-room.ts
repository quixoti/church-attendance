import { DurableObject } from 'cloudflare:workers';
import { asSqlDb } from '../src/lib/server/db/client';
import { syncGoogleSheetsMirror } from '../src/lib/server/sheets/mirror';

export interface RoomPeerAttachment {
	userId: string;
	displayName: string;
	role: 'usher' | 'admin';
	connectedAt: string;
}

export type RoomBroadcastPayload =
	| { peerCount: number }
	| { affectedServiceIds: Array<string> }
	| {
			status: 'open' | 'closed';
			created?: boolean;
			markedAbsent?: number;
			markedExcused?: number;
	  };

export interface RoomBroadcastEvent {
	type: 'attendance_updated' | 'service_status_changed' | 'roster_updated' | 'peers_changed';
	serviceId?: string;
	payload?: RoomBroadcastPayload;
	emittedAt: string;
}

const SHEETS_DEBOUNCE_MS = 20_000;

/**
 * SQLite-backed Durable Object coordinating live multi-usher WebSockets (Hibernation API)
 * and debounced ~20s Google Sheets mirror alarms.
 */
export class AttendanceRoom extends DurableObject<Env> {
	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		void ctx.blockConcurrencyWhile(async () => {
			this.ctx.storage.sql.exec(`
				CREATE TABLE IF NOT EXISTS room_sync_state (
					id INTEGER PRIMARY KEY CHECK (id = 1),
					sheets_dirty INTEGER NOT NULL DEFAULT 0,
					last_dirty_at TEXT
				)
			`);
			this.ctx.storage.sql.exec(`
				INSERT OR IGNORE INTO room_sync_state (id, sheets_dirty, last_dirty_at)
				VALUES (1, 0, NULL)
			`);
		});
	}

	async fetch(request: Request): Promise<Response> {
		if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
			return new Response('Expected WebSocket upgrade', { status: 426 });
		}

		const pair = new WebSocketPair();
		const [client, server] = Object.values(pair);

		const attachment: RoomPeerAttachment = {
			userId: request.headers.get('X-User-Id') ?? 'unknown',
			displayName: request.headers.get('X-User-Name') ?? 'Usher',
			role: request.headers.get('X-User-Role') === 'admin' ? 'admin' : 'usher',
			connectedAt: new Date().toISOString()
		};

		this.ctx.acceptWebSocket(server);
		server.serializeAttachment(attachment);

		this.emitToAll({
			type: 'peers_changed',
			payload: { peerCount: this.ctx.getWebSockets().length },
			emittedAt: new Date().toISOString()
		});

		return new Response(null, { status: 101, webSocket: client });
	}

	async broadcastUpdate(event: RoomBroadcastEvent): Promise<number> {
		return this.emitToAll(event);
	}

	async getConnectedPeerCount(): Promise<number> {
		return this.ctx.getWebSockets().length;
	}

	async markSheetsDirty(immediate = false): Promise<void> {
		const now = new Date().toISOString();
		this.ctx.storage.sql.exec(
			`UPDATE room_sync_state SET sheets_dirty = 1, last_dirty_at = ? WHERE id = 1`,
			now
		);

		const existingAlarm = await this.ctx.storage.getAlarm();
		const targetTime = immediate ? Date.now() + 250 : Date.now() + SHEETS_DEBOUNCE_MS;
		if (!existingAlarm || immediate) {
			await this.ctx.storage.setAlarm(targetTime);
		}
	}

	async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
		if (typeof message === 'string' && message === 'ping') {
			ws.send('pong');
		}
	}

	async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
		if (code !== 1006) {
			try {
				ws.close(code, reason);
			} catch {
				// Ignore already-closed sockets.
			}
		}
		this.emitToAll({
			type: 'peers_changed',
			payload: { peerCount: Math.max(0, this.ctx.getWebSockets().length - 1) },
			emittedAt: new Date().toISOString()
		});
	}

	async alarm(): Promise<void> {
		const row = this.ctx.storage.sql
			.exec<{ sheets_dirty: number; last_dirty_at: string | null }>(
				`SELECT sheets_dirty, last_dirty_at FROM room_sync_state WHERE id = 1`
			)
			.one();

		if (!row.sheets_dirty) {return;}

		const result = await syncGoogleSheetsMirror(asSqlDb(this.env.DB), this.env);
		if (result.status === 'error') {
			await this.ctx.storage.setAlarm(Date.now() + 60_000);
		} else {
			this.ctx.storage.sql.exec(
				`UPDATE room_sync_state SET sheets_dirty = 0 WHERE id = 1 AND last_dirty_at IS ?`,
				row.last_dirty_at
			);
		}

		console.log(
			JSON.stringify({
				message: 'sheets_sync_alarm_completed',
				lastDirtyAt: row.last_dirty_at,
				status: result.status,
				lastSyncedAt: result.lastSyncedAt,
				detail: result.message ?? null
			})
		);
	}

	private emitToAll(event: RoomBroadcastEvent): number {
		const serialized = JSON.stringify(event);
		let delivered = 0;
		for (const socket of this.ctx.getWebSockets()) {
			try {
				socket.send(serialized);
				delivered += 1;
			} catch {
				// Stale sockets are cleaned up by the runtime.
			}
		}
		return delivered;
	}
}
