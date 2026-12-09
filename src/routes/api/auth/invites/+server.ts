import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { AuthError, createAuthToken } from '$lib/server/auth/service';
import { requireApiAdmin } from '$lib/server/auth/sessions';
import type { UserRole } from '$lib/server/auth/sessions';
import { getDbOrThrow } from '$lib/server/env';

export const GET: RequestHandler = async (event) => {
	const admin = requireApiAdmin(event);
	if (admin instanceof Response) {return admin;}

	const db = getDbOrThrow(event);
	const nowIso = new Date().toISOString();
	const { results } = await db
		.prepare(
			`SELECT id, token_type AS tokenType, email, role, target_user_id AS targetUserId,
			        expires_at AS expiresAt, created_at AS createdAt
			 FROM auth_tokens
			 WHERE used_at IS NULL AND expires_at > ?1
			 ORDER BY created_at DESC`
		)
		.bind(nowIso)
		.all();

	return json({ tokens: results });
};

export const POST: RequestHandler = async (event) => {
	const admin = requireApiAdmin(event);
	if (admin instanceof Response) {return admin;}

	try {
		const db = getDbOrThrow(event);
		const body = await event.request.json<{
			tokenType?: 'invite' | 'password_reset';
			email?: string | null;
			role?: UserRole;
			targetUserId?: string | null;
		}>();

		const tokenType = body.tokenType === 'password_reset' ? 'password_reset' : 'invite';
		const created = await createAuthToken(db, admin, {
			tokenType,
			email: body.email ?? null,
			role: body.role === 'admin' ? 'admin' : 'usher',
			targetUserId: body.targetUserId ?? null
		});

		const inviteUrl = `${event.url.origin}/setup?token=${encodeURIComponent(created.rawToken)}`;
		return json({ ...created, inviteUrl }, { status: 201 });
	} catch (error) {
		if (error instanceof AuthError) {
			return json({ error: error.message }, { status: error.status });
		}
		return json({ error: 'Failed to create token' }, { status: 500 });
	}
};
