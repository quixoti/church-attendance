import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { AuthError, inspectAuthToken } from '$lib/server/auth/service';
import { getDbOrThrow } from '$lib/server/env';

export const GET: RequestHandler = async (event) => {
	try {
		const db = getDbOrThrow(event);
		const rawToken = event.url.searchParams.get('token') ?? '';
		const preview = await inspectAuthToken(db, rawToken);
		return json(preview);
	} catch (error) {
		if (error instanceof AuthError) {
			return json({ error: error.message }, { status: error.status });
		}
		return json({ error: 'Invalid link' }, { status: 400 });
	}
};
