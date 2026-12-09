import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiAdmin } from '$lib/server/auth/sessions';
import type { UserRole } from '$lib/server/auth/sessions';
import { getDbOrThrow } from '$lib/server/env';
import { HttpError } from '$lib/server/http-error';
import { updateTeamUser } from '$lib/server/services/admin';

export const PATCH: RequestHandler = async (event) => {
	const admin = requireApiAdmin(event);
	if (admin instanceof Response) {return admin;}

	try {
		const db = getDbOrThrow(event);
		const body = await event.request.json<{
			role?: UserRole;
			isActive?: boolean;
			displayName?: string;
		}>();

		await updateTeamUser(db, admin, event.params.id, body);
		return json({ ok: true });
	} catch (error) {
		if (error instanceof HttpError) {
			return json({ error: error.message }, { status: error.status });
		}
		return json({ error: 'Failed to update team user' }, { status: 500 });
	}
};
