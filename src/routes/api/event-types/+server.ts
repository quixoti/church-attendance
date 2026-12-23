import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiAdmin } from '$lib/server/auth/sessions';
import { getDbOrThrow } from '$lib/server/env';
import { HttpError } from '$lib/server/http-error';
import { createEventType, listEventTypes } from '$lib/server/services/event-types';
import { createRoomNotifier } from '$lib/server/services/room-notifier';

export const GET: RequestHandler = async (event) => {
	const admin = requireApiAdmin(event);
	if (admin instanceof Response) {return admin;}

	const db = getDbOrThrow(event);
	const data = await listEventTypes(db);
	return json(data);
};

export const POST: RequestHandler = async (event) => {
	const admin = requireApiAdmin(event);
	if (admin instanceof Response) {return admin;}

	try {
		const db = getDbOrThrow(event);
		const body = await event.request.json<{
			name?: string;
			color?: string;
			defaultWeekday?: number | null;
			closeBehavior?: 'infer_absent' | 'present_only';
			streakMode?: 'none' | 'main_streak' | 'own_streak';
			streakThreshold?: number;
			includeRegularVisitors?: boolean;
			audienceScope?: 'all_eligible' | 'assigned_group';
		}>();

		const created = await createEventType(
			db,
			body,
			createRoomNotifier(event.platform?.env, event.platform?.ctx)
		);
		return json(created, { status: 201 });
	} catch (error) {
		if (error instanceof HttpError) {
			return json({ error: error.message }, { status: error.status });
		}
		return json({ error: 'Failed to create event type' }, { status: 500 });
	}
};
