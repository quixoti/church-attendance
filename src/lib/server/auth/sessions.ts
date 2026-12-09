import type { Cookies, RequestEvent } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import type { SqlDb } from '../db/client';
import { generateToken, sha256Base64Url } from './crypto';

export type UserRole = 'usher' | 'admin';

export interface AuthUser {
	id: string;
	email: string;
	displayName: string;
	role: UserRole;
}

export const SESSION_COOKIE_NAME = 'ca_session';
const SESSION_TTL_DAYS = 90;

export function sessionCookieOptions(url: URL, maxAgeSeconds: number) {
	return {
		path: '/',
		httpOnly: true,
		sameSite: 'lax' as const,
		secure: url.protocol === 'https:',
		maxAge: maxAgeSeconds
	};
}

export async function createSession(db: SqlDb, userId: string): Promise<{ rawToken: string; expiresAt: string }> {
	const rawToken = generateToken(32);
	const sessionId = await sha256Base64Url(rawToken);
	const now = new Date();
	const expires = new Date(now.getTime() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
	const createdAt = now.toISOString();
	const expiresAt = expires.toISOString();

	await db
		.prepare('INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?1, ?2, ?3, ?4)')
		.bind(sessionId, userId, expiresAt, createdAt)
		.run();

	return { rawToken, expiresAt };
}

export function setSessionCookie(cookies: Cookies, url: URL, rawToken: string): void {
	cookies.set(SESSION_COOKIE_NAME, rawToken, sessionCookieOptions(url, SESSION_TTL_DAYS * 24 * 60 * 60));
}

export function clearSessionCookie(cookies: Cookies, url: URL): void {
	cookies.delete(SESSION_COOKIE_NAME, sessionCookieOptions(url, 0));
}

export async function revokeSessionByRawToken(db: SqlDb, rawToken: string | undefined): Promise<void> {
	if (!rawToken) {return;}
	const sessionId = await sha256Base64Url(rawToken);
	await db.prepare('DELETE FROM sessions WHERE id = ?1').bind(sessionId).run();
}

export async function revokeUserSessions(db: SqlDb, userId: string): Promise<void> {
	await db.prepare('DELETE FROM sessions WHERE user_id = ?1').bind(userId).run();
}

export async function getUserBySessionToken(db: SqlDb, rawToken: string | undefined): Promise<AuthUser | null> {
	if (!rawToken) {return null;}
	const sessionId = await sha256Base64Url(rawToken);
	const nowIso = new Date().toISOString();

	const row = await db
		.prepare(
			`SELECT u.id, u.email, u.display_name AS displayName, u.role
			 FROM sessions s
			 JOIN users u ON u.id = s.user_id
			 WHERE s.id = ?1
			   AND s.expires_at > ?2
			   AND u.is_active = 1
			 LIMIT 1`
		)
		.bind(sessionId, nowIso)
		.first<{ id: string; email: string; displayName: string; role: UserRole }>();

	return row ?? null;
}

export function requireApiUser(event: RequestEvent): AuthUser | Response {
	if (!event.locals.user) {
		return json({ error: 'Authentication required' }, { status: 401 });
	}
	return event.locals.user;
}

export function requireApiAdmin(event: RequestEvent): AuthUser | Response {
	const userOrRes = requireApiUser(event);
	if (userOrRes instanceof Response) {return userOrRes;}
	if (userOrRes.role !== 'admin') {
		return json({ error: 'Admin role required' }, { status: 403 });
	}
	return userOrRes;
}
