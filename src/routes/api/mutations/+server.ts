import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiUser } from '$lib/server/auth/sessions';
import { getDbOrThrow } from '$lib/server/env';
import { applyAttendanceMutations, ServiceError } from '$lib/server/services/attendance';
import type { AttendanceMutation } from '$lib/server/services/attendance';
import { createRoomNotifier } from '$lib/server/services/room-notifier';

export const POST: RequestHandler = async (event) => {
	const user = requireApiUser(event);
	if (user instanceof Response) {return user;}

	try {
		const db = getDbOrThrow(event);
		const body = await event.request.json<{ mutations?: Array<AttendanceMutation> }>();
		const mutations = Array.isArray(body.mutations) ? body.mutations : [];
		if (mutations.length === 0) {
			return json({ results: [], affectedServiceIds: [], rosterChanged: false });
		}

		const outcome = await applyAttendanceMutations(
			db,
			user,
			mutations,
			createRoomNotifier(event.platform?.env, event.platform?.ctx)
		);

		return json(outcome);
	} catch (error) {
		if (error instanceof ServiceError) {
			return json({ error: error.message }, { status: error.status });
		}
		return json({ error: 'Failed to process attendance mutations' }, { status: 500 });
	}
};
