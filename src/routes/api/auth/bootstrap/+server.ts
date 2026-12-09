import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { AuthError, bootstrapFirstAdmin } from '$lib/server/auth/service';
import { createSession, setSessionCookie } from '$lib/server/auth/sessions';
import { getDbOrThrow, getSecrets } from '$lib/server/env';

export const POST: RequestHandler = async (event) => {
	try {
		const db = getDbOrThrow(event);
		const secrets = getSecrets(event.platform?.env);
		const body = await event.request.json<{
			bootstrapSecret?: string;
			email?: string;
			displayName?: string;
			password?: string;
		}>();

		const user = await bootstrapFirstAdmin(
			db,
			secrets.BOOTSTRAP_SECRET,
			String(body.bootstrapSecret ?? ''),
			{
				email: String(body.email ?? ''),
				displayName: String(body.displayName ?? ''),
				password: String(body.password ?? '')
			}
		);

		const session = await createSession(db, user.id);
		setSessionCookie(event.cookies, event.url, session.rawToken);

		return json({ user }, { status: 201 });
	} catch (error) {
		if (error instanceof AuthError) {
			return json({ error: error.message }, { status: error.status });
		}
		console.error(JSON.stringify({ message: 'bootstrap_failed', error: String(error) }));
		return json({ error: 'Failed to initialize admin account' }, { status: 500 });
	}
};
