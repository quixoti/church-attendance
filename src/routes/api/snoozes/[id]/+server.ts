import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiAdmin } from '$lib/server/auth/sessions';
import { getDbOrThrow } from '$lib/server/env';
import { deleteMemberSnooze } from '$lib/server/services/follow-ups';

export const DELETE: RequestHandler = async (event) => {
	const admin = requireApiAdmin(event);
	if (admin instanceof Response) {return admin;}

	const db = getDbOrThrow(event);
	await deleteMemberSnooze(db, event.params.id);
	return json({ ok: true });
};
