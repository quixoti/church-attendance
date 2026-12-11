import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiUser } from '$lib/server/auth/sessions';
import { getDbOrThrow } from '$lib/server/env';
import { getBootstrapSyncPayload } from '$lib/server/services/attendance';

export const GET: RequestHandler = async (event) => {
	const user = requireApiUser(event);
	if (user instanceof Response) {return user;}

	const db = getDbOrThrow(event);
	const payload = await getBootstrapSyncPayload(db, user);
	return json(payload, { headers: { 'Cache-Control': 'no-store' } });
};
