import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getSecrets } from '$lib/server/env';
import { getBootstrapSyncPayload } from '$lib/server/services/attendance';

export const load: PageServerLoad = async ({ locals, platform }) => {
	if (!locals.user) {
		redirect(302, '/login');
	}

	const secrets = getSecrets(platform?.env);
	const initialBootstrap = locals.db
		? await getBootstrapSyncPayload(locals.db, locals.user)
		: null;

	return {
		user: locals.user,
		initialBootstrap,
		googleEnabled: Boolean(secrets.GOOGLE_CLIENT_ID && secrets.GOOGLE_CLIENT_SECRET)
	};
};
