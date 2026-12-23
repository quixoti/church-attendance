import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiAdmin } from '$lib/server/auth/sessions';
import { getDbOrThrow } from '$lib/server/env';
import { HttpError } from '$lib/server/http-error';
import { deleteHousehold, renameHousehold } from '$lib/server/services/roster';
import { createRoomNotifier } from '$lib/server/services/room-notifier';

export const PATCH: RequestHandler = async (event) => {
	const admin = requireApiAdmin(event);
	if (admin instanceof Response) {return admin;}

	try {
		const db = getDbOrThrow(event);
		const body = await event.request.json<{ familyName?: string }>();
		await renameHousehold(
			db,
			event.params.id,
			String(body.familyName ?? ''),
			createRoomNotifier(event.platform?.env, event.platform?.ctx)
		);
		return json({ ok: true });
	} catch (error) {
		if (error instanceof HttpError) {
			return json({ error: error.message }, { status: error.status });
		}
		return json({ error: 'Failed to rename household' }, { status: 500 });
	}
};

export const DELETE: RequestHandler = async (event) => {
	const admin = requireApiAdmin(event);
	if (admin instanceof Response) {return admin;}

	const db = getDbOrThrow(event);
	await deleteHousehold(
		db,
		event.params.id,
		createRoomNotifier(event.platform?.env, event.platform?.ctx)
	);
	return json({ ok: true });
};
