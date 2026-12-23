import type { RoomBroadcastEvent } from '../../../../worker/attendance-room';

export interface RoomNotifyOptions {
	dirtySheets?: boolean;
	immediateSheets?: boolean;
}

export interface RoomNotifier {
	notify(event: RoomBroadcastEvent, options?: RoomNotifyOptions): Promise<void>;
}

export const noopRoomNotifier: RoomNotifier = {
	async notify() {
		// Intentional no-op adapter when no Durable Object namespace is bound.
	}
};

export async function emitRosterUpdated(
	notifier: RoomNotifier,
	dirtySheets = true
): Promise<void> {
	await notifier.notify(
		{ type: 'roster_updated', emittedAt: new Date().toISOString() },
		{ dirtySheets }
	);
}

export function createRoomNotifier(
	env: App.Platform['env'] | undefined,
	ctx: ExecutionContext | undefined
): RoomNotifier {
	const ns = env?.ATTENDANCE_ROOM;
	if (!ns) {
		return noopRoomNotifier;
	}

	return {
		async notify(event: RoomBroadcastEvent, options: RoomNotifyOptions = {}): Promise<void> {
			const stub = ns.getByName('main-church');
			const work = (async () => {
				await stub.broadcastUpdate(event);
				if (options.dirtySheets) {
					await stub.markSheetsDirty(Boolean(options.immediateSheets));
				}
			})().catch((error: unknown) => {
				console.error(JSON.stringify({ message: 'room_notify_failed', error: String(error) }));
			});

			if (ctx) {
				ctx.waitUntil(work);
			} else {
				await work;
			}
		}
	};
}
