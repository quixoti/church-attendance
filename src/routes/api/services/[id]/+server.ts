import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiUser } from '$lib/server/auth/sessions';
import { getDbOrThrow } from '$lib/server/env';
import { getServiceDetail, ServiceError } from '$lib/server/services/attendance';

export const GET: RequestHandler = async (event) => {
	const user = requireApiUser(event);
	if (user instanceof Response) {return user;}

	try {
		const db = getDbOrThrow(event);
		const detail = await getServiceDetail(db, event.params.id);
		return json(detail);
	} catch (error) {
		if (error instanceof ServiceError) {
			return json({ error: error.message }, { status: error.status });
		}
		return json({ error: 'Failed to load service detail' }, { status: 500 });
	}
};
