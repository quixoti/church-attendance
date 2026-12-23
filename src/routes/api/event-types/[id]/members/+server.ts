import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiAdmin } from '$lib/server/auth/sessions';
import { getDbOrThrow } from '$lib/server/env';
import { replaceEventTypeMembers } from '$lib/server/services/event-types';
import { createRoomNotifier } from '$lib/server/services/room-notifier';

export const PUT: RequestHandler = async (event) => {
	const admin = requireApiAdmin(event);
	if (admin instanceof Response) {return admin;}

	const db = getDbOrThrow(event);
	const body = await event.request.json<{ memberIds?: Array<string> }>();
	const { count } = await replaceEventTypeMembers(
		db,
		event.params.id,
		Array.isArray(body.memberIds) ? body.memberIds : [],
		createRoomNotifier(event.platform?.env, event.platform?.ctx)
	);
	return json({ ok: true, count });
};
