import type { Handle } from '@sveltejs/kit';
import {
	SESSION_COOKIE_NAME,
	getUserBySessionToken
} from '$lib/server/auth/sessions';
import { asSqlDb } from '$lib/server/db/client';

export const handle: Handle = async ({ event, resolve }) => {
	const dbBinding = event.platform?.env?.DB;
	if (dbBinding) {
		const db = asSqlDb(dbBinding);
		event.locals.db = db;
		const token = event.cookies.get(SESSION_COOKIE_NAME);
		event.locals.user = await getUserBySessionToken(db, token);
	} else {
		event.locals.db = null;
		event.locals.user = null;
	}

	return resolve(event);
};
