import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { AuthError, loginWithPassword } from '$lib/server/auth/service';
import { createSession, setSessionCookie } from '$lib/server/auth/sessions';
import { getDbOrThrow } from '$lib/server/env';

export const POST: RequestHandler = async (event) => {
	try {
		const db = getDbOrThrow(event);
		const body = await event.request.json<{ email?: string; password?: string }>();

		const user = await loginWithPassword(db, {
			email: String(body.email ?? ''),
			password: String(body.password ?? '')
		});

		const session = await createSession(db, user.id);
		setSessionCookie(event.cookies, event.url, session.rawToken);

		return json({ user });
	} catch (error) {
		if (error instanceof AuthError) {
			return json({ error: error.message }, { status: error.status });
		}
		return json({ error: 'Unable to sign in' }, { status: 500 });
	}
};
