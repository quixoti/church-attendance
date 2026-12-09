import { describe, expect, it } from 'vitest';
import { hashPassword, timingSafeEqualStrings, verifyPassword } from '../src/lib/server/auth/crypto';
import {
	acceptAuthToken,
	bootstrapFirstAdmin,
	createAuthToken,
	loginWithGoogleIdentity,
	loginWithPassword
} from '../src/lib/server/auth/service';
import { createSession, getUserBySessionToken, revokeSessionByRawToken } from '../src/lib/server/auth/sessions';
import { allowlistTeamUser } from '../src/lib/server/services/admin';
import { createTestDb } from './helpers/sqlite-db';

describe('Auth crypto, bootstrap, invites, Google allowlist, and sessions', () => {
	it('hashes and verifies passwords with PBKDF2-SHA256 and compares strings in constant time', async () => {
		const hash = await hashPassword('DoorwayUsher!2026');
		expect(hash.startsWith('pbkdf2_sha256$100000$')).toBe(true);
		expect(await verifyPassword('DoorwayUsher!2026', hash)).toBe(true);
		expect(await verifyPassword('wrong-password', hash)).toBe(false);
		expect(await timingSafeEqualStrings('secret-abc', 'secret-abc')).toBe(true);
		expect(await timingSafeEqualStrings('secret-abc', 'secret-xyz')).toBe(false);
	});

	it('enforces first-run bootstrap secret and disables bootstrap once an admin exists', async () => {
		const { db } = createTestDb(false);

		await expect(
			bootstrapFirstAdmin(db, 'top-secret', 'wrong-secret', {
				email: 'pastor@church.org',
				displayName: 'Pastor Dan',
				password: 'password123'
			})
		).rejects.toMatchObject({ status: 403 });

		const admin = await bootstrapFirstAdmin(db, 'top-secret', 'top-secret', {
			email: 'Pastor@Church.org',
			displayName: 'Pastor Dan',
			password: 'password123'
		});
		expect(admin.email).toBe('pastor@church.org');
		expect(admin.role).toBe('admin');

		await expect(
			bootstrapFirstAdmin(db, 'top-secret', 'top-secret', {
				email: 'attacker@evil.com',
				displayName: 'Attacker',
				password: 'password123'
			})
		).rejects.toMatchObject({ status: 409 });

		const signedIn = await loginWithPassword(db, {
			email: 'pastor@church.org',
			password: 'password123'
		});
		expect(signedIn.id).toBe(admin.id);
	});

	it('creates single-use invite and password reset tokens and issues revocable 90-day sessions', async () => {
		const { db } = createTestDb(false);
		const admin = await bootstrapFirstAdmin(db, 'sec', 'sec', {
			email: 'admin@church.org',
			displayName: 'Admin',
			password: 'password123'
		});

		const invite = await createAuthToken(db, admin, {
			tokenType: 'invite',
			email: 'usher1@church.org',
			role: 'usher'
		});

		const usher = await acceptAuthToken(db, {
			rawToken: invite.rawToken,
			displayName: 'Usher One',
			password: 'usherpass123'
		});
		expect(usher.role).toBe('usher');

		// Reusing the same invite token must fail
		await expect(
			acceptAuthToken(db, {
				rawToken: invite.rawToken,
				displayName: 'Usher Clone',
				password: 'usherpass123'
			})
		).rejects.toMatchObject({ status: 400 });

		// Session lifecycle
		const session = await createSession(db, usher.id);
		expect(await getUserBySessionToken(db, session.rawToken)).toMatchObject({
			id: usher.id,
			role: 'usher'
		});

		await revokeSessionByRawToken(db, session.rawToken);
		expect(await getUserBySessionToken(db, session.rawToken)).toBeNull();

		// Password reset token
		const reset = await createAuthToken(db, admin, {
			tokenType: 'password_reset',
			targetUserId: usher.id
		});
		await acceptAuthToken(db, { rawToken: reset.rawToken, password: 'newpassword99' });
		const relogin = await loginWithPassword(db, {
			email: 'usher1@church.org',
			password: 'newpassword99'
		});
		expect(relogin.id).toBe(usher.id);
	});

	it('enforces Google OAuth allowlist and links google_sub on first sign-in', async () => {
		const { db } = createTestDb(false);

		await expect(
			loginWithGoogleIdentity(db, {
				sub: 'google-sub-123',
				email: 'stranger@gmail.com',
				emailVerified: true
			})
		).rejects.toMatchObject({ status: 403 });

		await allowlistTeamUser(db, {
			email: 'usher@gmail.com',
			displayName: 'Google Usher',
			role: 'usher'
		});

		const linked = await loginWithGoogleIdentity(db, {
			sub: 'google-sub-123',
			email: 'USHER@gmail.com',
			emailVerified: true
		});
		expect(linked.role).toBe('usher');

		// Subsequent login matches by sub
		const again = await loginWithGoogleIdentity(db, {
			sub: 'google-sub-123',
			email: 'usher@gmail.com',
			emailVerified: true
		});
		expect(again.id).toBe(linked.id);
	});
});
