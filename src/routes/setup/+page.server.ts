import type { PageServerLoad } from './$types';
import { hasAnyUsers, inspectAuthToken } from '$lib/server/auth/service';

export const load: PageServerLoad = async ({ locals, url }) => {
	const token = url.searchParams.get('token') ?? '';
	const anyUsers = locals.db ? await hasAnyUsers(locals.db) : true;

	if (token && locals.db) {
		try {
			const preview = await inspectAuthToken(locals.db, token);
			return {
				mode: preview.tokenType,
				token,
				preview,
				tokenError: null
			};
		} catch (error) {
			return {
				mode: 'invalid' as const,
				token,
				preview: null,
				tokenError: error instanceof Error ? error.message : 'Invalid or expired link'
			};
		}
	}

	return {
		mode: anyUsers ? ('closed' as const) : ('bootstrap' as const),
		token: '',
		preview: null,
		tokenError: null
	};
};
