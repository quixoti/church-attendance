import { json, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { generateToken, sha256Base64Url } from '$lib/server/auth/crypto';
import { sessionCookieOptions } from '$lib/server/auth/sessions';
import { getSecrets } from '$lib/server/env';

export const GET: RequestHandler = async (event) => {
	const secrets = getSecrets(event.platform?.env);
	if (!secrets.GOOGLE_CLIENT_ID || !secrets.GOOGLE_CLIENT_SECRET) {
		return json({ error: 'Google Sign-In is not configured' }, { status: 503 });
	}

	const state = generateToken(24);
	const codeVerifier = generateToken(32);
	const codeChallenge = await sha256Base64Url(codeVerifier);
	const redirectUri = `${event.url.origin}/api/auth/google/callback`;

	const cookieOpts = sessionCookieOptions(event.url, 600);
	event.cookies.set('ca_oauth_state', state, cookieOpts);
	event.cookies.set('ca_oauth_verifier', codeVerifier, cookieOpts);

	const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
	authUrl.searchParams.set('client_id', secrets.GOOGLE_CLIENT_ID);
	authUrl.searchParams.set('redirect_uri', redirectUri);
	authUrl.searchParams.set('response_type', 'code');
	authUrl.searchParams.set('scope', 'openid email profile');
	authUrl.searchParams.set('code_challenge', codeChallenge);
	authUrl.searchParams.set('code_challenge_method', 'S256');
	authUrl.searchParams.set('state', state);
	authUrl.searchParams.set('prompt', 'select_account');

	redirect(302, authUrl.toString());
};
