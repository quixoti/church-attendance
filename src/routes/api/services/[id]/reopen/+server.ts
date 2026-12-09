import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiUser } from '$lib/server/auth/sessions';
import { getDbOrThrow } from '$lib/server/env';
import { reopenService, ServiceError } from '$lib/server/services/attendance';
import { createRoomNotifier } from '$lib/server/services/room-notifier';

export const POST: RequestHandler = async (event) => {
	const user = requireApiUser(event);
	if (user instanceof Response) {return user;}

	try {
		const db = getDbOrThrow(event);
		const service = await reopenService(
			db,
			event.params.id,
			createRoomNotifier(event.platform?.env, event.platform?.ctx)
		);
		return json({ service });
	} catch (error) {
		if (error instanceof ServiceError) {
			return json({ error: error.message }, { status: error.status });
		}
		return json({ error: 'Failed to reopen service' }, { status: 500 });
	}
};
