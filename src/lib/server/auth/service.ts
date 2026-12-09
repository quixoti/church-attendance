import type { SqlDb } from '../db/client';
import {
	generateToken,
	hashPassword,
	sha256Base64Url,
	timingSafeEqualStrings,
	verifyPassword
} from './crypto';
import type { AuthUser, UserRole } from './sessions';

export class AuthError extends Error {
	constructor(
		message: string,
		public readonly status: number = 400
	) {
		super(message);
	}
}

function normalizeEmail(email: string): string {
	return email.trim().toLowerCase();
}

function validatePasswordStrength(password: string): void {
	if (password.length < 8) {
		throw new AuthError('Password must be at least 8 characters long', 400);
	}
}

export async function hasAnyUsers(db: SqlDb): Promise<boolean> {
	const total = await db.prepare('SELECT COUNT(*) AS cnt FROM users').first<{ cnt: number }>();
	return (total?.cnt ?? 0) > 0;
}

export async function bootstrapFirstAdmin(
	db: SqlDb,
	configuredSecret: string | undefined,
	providedSecret: string,
	input: { email: string; displayName: string; password: string }
): Promise<AuthUser> {
	if (!configuredSecret) {
		throw new AuthError('BOOTSTRAP_SECRET is not configured on the server', 503);
	}
	const secretOk = await timingSafeEqualStrings(providedSecret, configuredSecret);
	if (!secretOk) {
		throw new AuthError('Invalid bootstrap secret', 403);
	}

	if (await hasAnyUsers(db)) {
		throw new AuthError('An account already exists; bootstrap is disabled', 409);
	}

	const email = normalizeEmail(input.email);
	const displayName = input.displayName.trim();
	if (!email || !email.includes('@') || !displayName) {
		throw new AuthError('Valid email and display name are required', 400);
	}
	validatePasswordStrength(input.password);

	const id = crypto.randomUUID();
	const passwordHash = await hashPassword(input.password);
	const now = new Date().toISOString();

	await db
		.prepare(
			`INSERT INTO users (id, email, display_name, role, password_hash, google_sub, is_active, created_at)
			 VALUES (?1, ?2, ?3, 'admin', ?4, NULL, 1, ?5)`
		)
		.bind(id, email, displayName, passwordHash, now)
		.run();

	return { id, email, displayName, role: 'admin' };
}

export async function loginWithPassword(
	db: SqlDb,
	input: { email: string; password: string }
): Promise<AuthUser> {
	const email = normalizeEmail(input.email);
	if (!email || !input.password) {
		throw new AuthError('Email and password are required', 400);
	}

	const row = await db
		.prepare(
			`SELECT id, email, display_name AS displayName, role, password_hash AS passwordHash, is_active AS isActive
			 FROM users
			 WHERE lower(email) = ?1
			 LIMIT 1`
		)
		.bind(email)
		.first<{
			id: string;
			email: string;
			displayName: string;
			role: UserRole;
			passwordHash: string | null;
			isActive: number;
		}>();

	if (!row || !row.isActive || !row.passwordHash) {
		throw new AuthError('Invalid email or password', 401);
	}

	const ok = await verifyPassword(input.password, row.passwordHash);
	if (!ok) {
		throw new AuthError('Invalid email or password', 401);
	}

	return {
		id: row.id,
		email: row.email,
		displayName: row.displayName,
		role: row.role
	};
}

export async function createAuthToken(
	db: SqlDb,
	actor: AuthUser,
	input: {
		tokenType: 'invite' | 'password_reset';
		email?: string | null;
		role?: UserRole;
		targetUserId?: string | null;
	}
): Promise<{ id: string; rawToken: string; expiresAt: string; tokenType: 'invite' | 'password_reset' }> {
	const now = new Date();
	const ttlHours = input.tokenType === 'invite' ? 24 * 7 : 24;
	const expiresAt = new Date(now.getTime() + ttlHours * 60 * 60 * 1000).toISOString();
	const rawToken = generateToken(24);
	const tokenId = await sha256Base64Url(rawToken);
	const email = input.email ? normalizeEmail(input.email) : null;
	let role: UserRole = input.role === 'admin' ? 'admin' : 'usher';
	let resolvedEmail = email;

	if (input.tokenType === 'password_reset') {
		if (!input.targetUserId) {
			throw new AuthError('targetUserId is required for password reset tokens', 400);
		}
		const target = await db
			.prepare('SELECT id, email, role, is_active AS isActive FROM users WHERE id = ?1 LIMIT 1')
			.bind(input.targetUserId)
			.first<{ id: string; email: string; role: UserRole; isActive: number }>();
		if (!target || !target.isActive) {
			throw new AuthError('Active user not found', 404);
		}
		role = target.role;
		resolvedEmail = target.email;
	}

	await db
		.prepare(
			`INSERT INTO auth_tokens (id, token_type, email, role, target_user_id, expires_at, used_at, created_by, created_at)
			 VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, ?7, ?8)`
		)
		.bind(
			tokenId,
			input.tokenType,
			resolvedEmail,
			role,
			input.targetUserId ?? null,
			expiresAt,
			actor.id,
			now.toISOString()
		)
		.run();

	return { id: tokenId, rawToken, expiresAt, tokenType: input.tokenType };
}

export interface TokenPreview {
	tokenType: 'invite' | 'password_reset';
	email: string | null;
	role: UserRole;
	expiresAt: string;
}

export async function inspectAuthToken(db: SqlDb, rawToken: string): Promise<TokenPreview> {
	if (!rawToken) {
		throw new AuthError('Token is required', 400);
	}
	const tokenId = await sha256Base64Url(rawToken);
	const nowIso = new Date().toISOString();

	const row = await db
		.prepare(
			`SELECT token_type AS tokenType, email, role, expires_at AS expiresAt, used_at AS usedAt
			 FROM auth_tokens
			 WHERE id = ?1
			 LIMIT 1`
		)
		.bind(tokenId)
		.first<{
			tokenType: 'invite' | 'password_reset';
			email: string | null;
			role: UserRole;
			expiresAt: string;
			usedAt: string | null;
		}>();

	if (!row || row.usedAt !== null || row.expiresAt <= nowIso) {
		throw new AuthError('This link is invalid or has expired', 404);
	}

	return {
		tokenType: row.tokenType,
		email: row.email,
		role: row.role,
		expiresAt: row.expiresAt
	};
}

export async function acceptAuthToken(
	db: SqlDb,
	input: { rawToken: string; email?: string; displayName?: string; password: string }
): Promise<AuthUser> {
	validatePasswordStrength(input.password);
	const tokenId = await sha256Base64Url(input.rawToken);
	const nowIso = new Date().toISOString();

	const tokenRow = await db
		.prepare(
			`SELECT id, token_type AS tokenType, email, role, target_user_id AS targetUserId, expires_at AS expiresAt, used_at AS usedAt
			 FROM auth_tokens
			 WHERE id = ?1
			 LIMIT 1`
		)
		.bind(tokenId)
		.first<{
			id: string;
			tokenType: 'invite' | 'password_reset';
			email: string | null;
			role: UserRole;
			targetUserId: string | null;
			expiresAt: string;
			usedAt: string | null;
		}>();

	if (!tokenRow || tokenRow.usedAt !== null || tokenRow.expiresAt <= nowIso) {
		throw new AuthError('This link is invalid or has expired', 400);
	}

	const passwordHash = await hashPassword(input.password);

	if (tokenRow.tokenType === 'password_reset') {
		if (!tokenRow.targetUserId) {
			throw new AuthError('Malformed reset token', 400);
		}
		const target = await db
			.prepare(
				'SELECT id, email, display_name AS displayName, role, is_active AS isActive FROM users WHERE id = ?1 LIMIT 1'
			)
			.bind(tokenRow.targetUserId)
			.first<{ id: string; email: string; displayName: string; role: UserRole; isActive: number }>();

		if (!target || !target.isActive) {
			throw new AuthError('User account is inactive', 403);
		}

		// Atomically mark the token unused->used and update password.
		const consume = await db
			.prepare('UPDATE auth_tokens SET used_at = ?1 WHERE id = ?2 AND used_at IS NULL')
			.bind(nowIso, tokenId)
			.run();
		if ((consume.changes ?? 1) === 0) {
			throw new AuthError('This link has already been used', 409);
		}

		await db
			.prepare('UPDATE users SET password_hash = ?1 WHERE id = ?2')
			.bind(passwordHash, target.id)
			.run();

		return {
			id: target.id,
			email: target.email,
			displayName: target.displayName,
			role: target.role
		};
	}

	// Invite flow
	const resolvedEmail = normalizeEmail(tokenRow.email ?? input.email ?? '');
	const displayName = (input.displayName ?? '').trim();
	if (!resolvedEmail || !resolvedEmail.includes('@') || !displayName) {
		throw new AuthError('Email and display name are required', 400);
	}

	const existing = await db
		.prepare('SELECT id, is_active AS isActive FROM users WHERE lower(email) = ?1 LIMIT 1')
		.bind(resolvedEmail)
		.first<{ id: string; isActive: number }>();

	if (existing && !existing.isActive) {
		throw new AuthError('This email belongs to a deactivated account', 403);
	}

	const consume = await db
		.prepare('UPDATE auth_tokens SET used_at = ?1 WHERE id = ?2 AND used_at IS NULL')
		.bind(nowIso, tokenId)
		.run();
	if ((consume.changes ?? 1) === 0) {
		throw new AuthError('This invite link has already been used', 409);
	}

	if (existing) {
		// Allows attaching password login to an allowlisted Google-only user invited via link.
		await db
			.prepare('UPDATE users SET display_name = ?1, role = ?2, password_hash = ?3 WHERE id = ?4')
			.bind(displayName, tokenRow.role, passwordHash, existing.id)
			.run();
		return { id: existing.id, email: resolvedEmail, displayName, role: tokenRow.role };
	}

	const userId = crypto.randomUUID();
	await db
		.prepare(
			`INSERT INTO users (id, email, display_name, role, password_hash, google_sub, is_active, created_at)
			 VALUES (?1, ?2, ?3, ?4, ?5, NULL, 1, ?6)`
		)
		.bind(userId, resolvedEmail, displayName, tokenRow.role, passwordHash, nowIso)
		.run();

	return { id: userId, email: resolvedEmail, displayName, role: tokenRow.role };
}

export async function loginWithGoogleIdentity(
	db: SqlDb,
	identity: { sub: string; email: string; emailVerified: boolean }
): Promise<AuthUser> {
	if (!identity.emailVerified) {
		throw new AuthError('Google account email is not verified', 403);
	}
	const email = normalizeEmail(identity.email);

	const bySub = await db
		.prepare(
			`SELECT id, email, display_name AS displayName, role, is_active AS isActive
			 FROM users WHERE google_sub = ?1 LIMIT 1`
		)
		.bind(identity.sub)
		.first<{ id: string; email: string; displayName: string; role: UserRole; isActive: number }>();

	if (bySub) {
		if (!bySub.isActive) {
			throw new AuthError('Account is deactivated', 403);
		}
		return { id: bySub.id, email: bySub.email, displayName: bySub.displayName, role: bySub.role };
	}

	const byEmail = await db
		.prepare(
			`SELECT id, email, display_name AS displayName, role, google_sub AS googleSub, is_active AS isActive
			 FROM users WHERE lower(email) = ?1 LIMIT 1`
		)
		.bind(email)
		.first<{
			id: string;
			email: string;
			displayName: string;
			role: UserRole;
			googleSub: string | null;
			isActive: number;
		}>();

	if (!byEmail) {
		throw new AuthError(
			'Your Google email is not on the church allowlist yet. Ask an admin to add you in People -> Team.',
			403
		);
	}
	if (!byEmail.isActive) {
		throw new AuthError('Account is deactivated', 403);
	}
	if (byEmail.googleSub && byEmail.googleSub !== identity.sub) {
		throw new AuthError('Google account mismatch for this email', 403);
	}

	await db.prepare('UPDATE users SET google_sub = ?1 WHERE id = ?2').bind(identity.sub, byEmail.id).run();

	return {
		id: byEmail.id,
		email: byEmail.email,
		displayName: byEmail.displayName,
		role: byEmail.role
	};
}
