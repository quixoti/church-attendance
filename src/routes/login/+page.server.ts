import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { hasAnyUsers } from '$lib/server/auth/service';
import { getSecrets } from '$lib/server/env';

export const load: PageServerLoad = async ({ locals, platform, url }) => {
	if (locals.user) {
		redirect(302, '/');
	}

	const secrets = getSecrets(platform?.env);
	const anyUsers = locals.db ? await hasAnyUsers(locals.db) : true;
	if (!anyUsers) {
		redirect(302, '/setup');
	}

	return {
		googleEnabled: Boolean(secrets.GOOGLE_CLIENT_ID && secrets.GOOGLE_CLIENT_SECRET),
		error: url.searchParams.get('error')
	};
};
