import { revokeUserSessions } from '../auth/sessions';
import type { AuthUser, UserRole } from '../auth/sessions';
import type { SqlDb } from '../db/client';
import { HttpError } from '../http-error';

export async function listTeamUsers(db: SqlDb) {
	const { results } = await db
		.prepare(
			`SELECT id, email, display_name AS displayName, role,
			        (password_hash IS NOT NULL) AS hasPassword,
			        (google_sub IS NOT NULL) AS hasGoogleLinked,
			        is_active AS isActive, created_at AS createdAt
			 FROM users
			 ORDER BY role ASC, display_name ASC`
		)
		.all<{
			id: string;
			email: string;
			displayName: string;
			role: UserRole;
			hasPassword: number;
			hasGoogleLinked: number;
			isActive: number;
			createdAt: string;
		}>();
	return results;
}

export async function allowlistTeamUser(
	db: SqlDb,
	input: { email: string; displayName: string; role: UserRole }
) {
	const email = input.email.trim().toLowerCase();
	const displayName = input.displayName.trim();
	const role: UserRole = input.role === 'admin' ? 'admin' : 'usher';
	if (!email || !email.includes('@') || !displayName) {
		throw new HttpError('Valid email and display name are required', 400);
	}

	const existing = await db
		.prepare('SELECT id FROM users WHERE lower(email) = ?1 LIMIT 1')
		.bind(email)
		.first<{ id: string }>();

	if (existing) {
		await db
			.prepare('UPDATE users SET display_name = ?2, role = ?3, is_active = 1 WHERE id = ?1')
			.bind(existing.id, displayName, role)
			.run();
		return { id: existing.id, email, displayName, role };
	}

	const id = crypto.randomUUID();
	await db
		.prepare(
			`INSERT INTO users (id, email, display_name, role, password_hash, google_sub, is_active, created_at)
			 VALUES (?1, ?2, ?3, ?4, NULL, NULL, 1, ?5)`
		)
		.bind(id, email, displayName, role, new Date().toISOString())
		.run();
	return { id, email, displayName, role };
}

export async function updateTeamUser(
	db: SqlDb,
	actor: AuthUser,
	targetId: string,
	patch: Partial<{ role: UserRole; isActive: boolean; displayName: string }>
): Promise<void> {
	if (targetId === actor.id && patch.isActive === false) {
		throw new HttpError('You cannot deactivate your own admin account', 400);
	}
	if (targetId === actor.id && patch.role === 'usher') {
		throw new HttpError('You cannot demote yourself', 400);
	}

	const existing = await db
		.prepare('SELECT id, display_name AS displayName, role, is_active AS isActive FROM users WHERE id = ?1 LIMIT 1')
		.bind(targetId)
		.first<{ id: string; displayName: string; role: UserRole; isActive: number }>();

	if (!existing) {
		throw new HttpError('Team user not found', 404);
	}

	const nextRole: UserRole = patch.role ?? existing.role;
	const nextActive = patch.isActive !== undefined ? (patch.isActive ? 1 : 0) : existing.isActive;
	const nextName = (patch.displayName ?? existing.displayName).trim() || existing.displayName;

	await db
		.prepare('UPDATE users SET display_name = ?2, role = ?3, is_active = ?4 WHERE id = ?1')
		.bind(targetId, nextName, nextRole, nextActive)
		.run();

	if (nextActive === 0) {
		await revokeUserSessions(db, targetId);
	}
}
