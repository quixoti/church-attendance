import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiAdmin } from '$lib/server/auth/sessions';
import { getDbOrThrow } from '$lib/server/env';
import { syncGoogleSheetsMirror } from '$lib/server/sheets/mirror';

export const POST: RequestHandler = async (event) => {
	const admin = requireApiAdmin(event);
	if (admin instanceof Response) {return admin;}

	const db = getDbOrThrow(event);
	const result = await syncGoogleSheetsMirror(db, event.platform?.env);

	return json(result, { status: result.status === 'error' ? 502 : 200 });
};
