import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { hasAnyUsers } from '$lib/server/auth/service';
import { getDbOrThrow, getSecrets } from '$lib/server/env';

export const GET: RequestHandler = async (event) => {
	const db = getDbOrThrow(event);
	const secrets = getSecrets(event.platform?.env);
	const anyUsers = await hasAnyUsers(db);

	return json({
		user: event.locals.user,
		needsBootstrap: !anyUsers,
		googleEnabled: Boolean(secrets.GOOGLE_CLIENT_ID && secrets.GOOGLE_CLIENT_SECRET)
	});
};
