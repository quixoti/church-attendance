import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { AuthError, loginWithGoogleIdentity } from '$lib/server/auth/service';
import {
	createSession,
	sessionCookieOptions,
	setSessionCookie
} from '$lib/server/auth/sessions';
import { getDbOrThrow, getSecrets } from '$lib/server/env';

export const GET: RequestHandler = async (event) => {
	const secrets = getSecrets(event.platform?.env);
	const db = getDbOrThrow(event);
	const code = event.url.searchParams.get('code');
	const state = event.url.searchParams.get('state');
	const savedState = event.cookies.get('ca_oauth_state');
	const codeVerifier = event.cookies.get('ca_oauth_verifier');

	event.cookies.delete('ca_oauth_state', sessionCookieOptions(event.url, 0));
	event.cookies.delete('ca_oauth_verifier', sessionCookieOptions(event.url, 0));

	if (!secrets.GOOGLE_CLIENT_ID || !secrets.GOOGLE_CLIENT_SECRET) {
		redirect(302, '/login?error=Google+Sign-In+is+not+configured');
	}
	if (!code || !state || !savedState || state !== savedState || !codeVerifier) {
		redirect(302, '/login?error=Invalid+or+expired+Google+sign-in+state');
	}

	const redirectUri = `${event.url.origin}/api/auth/google/callback`;
	const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
		method: 'POST',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({
			code,
			client_id: secrets.GOOGLE_CLIENT_ID,
			client_secret: secrets.GOOGLE_CLIENT_SECRET,
			redirect_uri: redirectUri,
			grant_type: 'authorization_code',
			code_verifier: codeVerifier
		})
	});

	if (!tokenRes.ok) {
		redirect(302, '/login?error=Google+token+exchange+failed');
	}

	const tokenData = await tokenRes.json<{ access_token?: string }>();
	if (!tokenData.access_token) {
		redirect(302, '/login?error=Missing+Google+access+token');
	}

	const userInfoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
		headers: { Authorization: `Bearer ${tokenData.access_token}` }
	});
	if (!userInfoRes.ok) {
		redirect(302, '/login?error=Could+not+load+Google+profile');
	}

	const profile = await userInfoRes.json<{
		sub?: string;
		email?: string;
		email_verified?: boolean;
	}>();
	if (!profile.sub || !profile.email) {
		redirect(302, '/login?error=Incomplete+Google+profile');
	}

	try {
		const user = await loginWithGoogleIdentity(db, {
			sub: profile.sub,
			email: profile.email,
			emailVerified: Boolean(profile.email_verified)
		});
		const session = await createSession(db, user.id);
		setSessionCookie(event.cookies, event.url, session.rawToken);
	} catch (error) {
		const msg = error instanceof AuthError ? error.message : 'Google sign-in rejected';
		redirect(302, `/login?error=${encodeURIComponent(msg)}`);
	}

	redirect(302, '/');
};
