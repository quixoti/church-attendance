import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiAdmin } from '$lib/server/auth/sessions';
import type { UserRole } from '$lib/server/auth/sessions';
import { getDbOrThrow } from '$lib/server/env';
import { HttpError } from '$lib/server/http-error';
import { allowlistTeamUser, listTeamUsers } from '$lib/server/services/admin';

export const GET: RequestHandler = async (event) => {
	const admin = requireApiAdmin(event);
	if (admin instanceof Response) {return admin;}

	const db = getDbOrThrow(event);
	const users = await listTeamUsers(db);
	return json({ users });
};

export const POST: RequestHandler = async (event) => {
	const admin = requireApiAdmin(event);
	if (admin instanceof Response) {return admin;}

	try {
		const db = getDbOrThrow(event);
		const body = await event.request.json<{
			email?: string;
			displayName?: string;
			role?: UserRole;
		}>();

		const user = await allowlistTeamUser(db, {
			email: String(body.email ?? ''),
			displayName: String(body.displayName ?? ''),
			role: body.role === 'admin' ? 'admin' : 'usher'
		});

		return json({ user }, { status: 201 });
	} catch (error) {
		if (error instanceof HttpError) {
			return json({ error: error.message }, { status: error.status });
		}
		return json({ error: 'Failed to add team user' }, { status: 500 });
	}
};
