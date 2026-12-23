import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiAdmin } from '$lib/server/auth/sessions';
import { getDbOrThrow } from '$lib/server/env';
import { HttpError } from '$lib/server/http-error';
import { createHousehold, listHouseholds } from '$lib/server/services/roster';
import { createRoomNotifier } from '$lib/server/services/room-notifier';

export const GET: RequestHandler = async (event) => {
	const admin = requireApiAdmin(event);
	if (admin instanceof Response) {return admin;}

	const db = getDbOrThrow(event);
	const households = await listHouseholds(db);
	return json({ households });
};

export const POST: RequestHandler = async (event) => {
	const admin = requireApiAdmin(event);
	if (admin instanceof Response) {return admin;}

	try {
		const db = getDbOrThrow(event);
		const body = await event.request.json<{ familyName?: string }>();
		const created = await createHousehold(
			db,
			String(body.familyName ?? ''),
			createRoomNotifier(event.platform?.env, event.platform?.ctx)
		);
		return json(created, { status: 201 });
	} catch (error) {
		if (error instanceof HttpError) {
			return json({ error: error.message }, { status: error.status });
		}
		return json({ error: 'Failed to create household' }, { status: 500 });
	}
};
