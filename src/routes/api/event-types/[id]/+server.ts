import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiAdmin } from '$lib/server/auth/sessions';
import { getDbOrThrow } from '$lib/server/env';
import { HttpError } from '$lib/server/http-error';
import { updateEventType } from '$lib/server/services/event-types';
import { createRoomNotifier } from '$lib/server/services/room-notifier';

export const PATCH: RequestHandler = async (event) => {
	const admin = requireApiAdmin(event);
	if (admin instanceof Response) {return admin;}

	try {
		const db = getDbOrThrow(event);
		const body = await event.request.json<
			Partial<{
				name: string;
				color: string;
				defaultWeekday: number | null;
				closeBehavior: 'infer_absent' | 'present_only';
				streakMode: 'none' | 'main_streak' | 'own_streak';
				streakThreshold: number;
				includeRegularVisitors: boolean;
				audienceScope: 'all_eligible' | 'assigned_group';
				isActive: boolean;
			}>
		>();

		await updateEventType(
			db,
			event.params.id,
			body,
			createRoomNotifier(event.platform?.env, event.platform?.ctx)
		);
		return json({ ok: true });
	} catch (error) {
		if (error instanceof HttpError) {
			return json({ error: error.message }, { status: error.status });
		}
		return json({ error: 'Failed to update event type' }, { status: 500 });
	}
};
