import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiAdmin } from '$lib/server/auth/sessions';
import { getDbOrThrow } from '$lib/server/env';
import { HttpError } from '$lib/server/http-error';
import { listRosterMembers, upsertRosterMember } from '$lib/server/services/roster';
import { createRoomNotifier } from '$lib/server/services/room-notifier';

export const GET: RequestHandler = async (event) => {
	const admin = requireApiAdmin(event);
	if (admin instanceof Response) {return admin;}

	const db = getDbOrThrow(event);
	const includeInactive = event.url.searchParams.get('includeInactive') === '1';
	const members = await listRosterMembers(db, includeInactive);
	return json({ members });
};

export const POST: RequestHandler = async (event) => {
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
		}>();

		const created = await upsertRosterMember(
			db,
			{
				fullName: String(body.fullName ?? ''),
				householdId: body.householdId ?? null,
				newFamilyName: body.newFamilyName ?? null,
				role: body.role,
				contactNumber: body.contactNumber ?? null,
				messengerHandle: body.messengerHandle ?? null
			},
			createRoomNotifier(event.platform?.env, event.platform?.ctx)
		);

		return json(created, { status: 201 });
	} catch (error) {
		if (error instanceof HttpError) {
			return json({ error: error.message }, { status: error.status });
		}
		return json({ error: 'Failed to create member' }, { status: 500 });
	}
};
