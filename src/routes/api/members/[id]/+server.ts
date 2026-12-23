import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiAdmin } from '$lib/server/auth/sessions';
import { getDbOrThrow } from '$lib/server/env';
import { HttpError } from '$lib/server/http-error';
import { archiveRosterMember, updateRosterMember } from '$lib/server/services/roster';
import { createRoomNotifier } from '$lib/server/services/room-notifier';

export const PATCH: RequestHandler = async (event) => {
	const admin = requireApiAdmin(event);
	if (admin instanceof Response) {return admin;}

	try {
		const db = getDbOrThrow(event);
		const body = await event.request.json<{
			fullName?: string;
			householdId?: string | null;
			newFamilyName?: string | null;
			role?: string;
			contactNumber?: string | null;
			messengerHandle?: string | null;
			isActive?: boolean;
		}>();

		const updated = await updateRosterMember(
			db,
			event.params.id,
			body,
			createRoomNotifier(event.platform?.env, event.platform?.ctx)
		);
		return json(updated);
	} catch (error) {
		if (error instanceof HttpError) {
			return json({ error: error.message }, { status: error.status });
		}
		return json({ error: 'Failed to update member' }, { status: 500 });
	}
};

export const DELETE: RequestHandler = async (event) => {
	const admin = requireApiAdmin(event);
	if (admin instanceof Response) {return admin;}

	const db = getDbOrThrow(event);
	await archiveRosterMember(
		db,
		event.params.id,
		createRoomNotifier(event.platform?.env, event.platform?.ctx)
	);
	return json({ ok: true });
};
