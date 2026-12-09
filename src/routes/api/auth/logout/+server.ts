import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	SESSION_COOKIE_NAME,
	clearSessionCookie,
	revokeSessionByRawToken
} from '$lib/server/auth/sessions';
import { getDbOrThrow } from '$lib/server/env';

export const POST: RequestHandler = async (event) => {
	const db = getDbOrThrow(event);
	const rawToken = event.cookies.get(SESSION_COOKIE_NAME);
	await revokeSessionByRawToken(db, rawToken);
	clearSessionCookie(event.cookies, event.url);
	return json({ ok: true });
};
