import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiAdmin } from '$lib/server/auth/sessions';
import { getDbOrThrow } from '$lib/server/env';
import { HttpError } from '$lib/server/http-error';
import { importRosterMembers } from '$lib/server/services/roster';
import type { ImportRowInput } from '$lib/server/services/roster';
import { createRoomNotifier } from '$lib/server/services/room-notifier';

export const POST: RequestHandler = async (event) => {
	const admin = requireApiAdmin(event);
	if (admin instanceof Response) {return admin;}

	try {
		const db = getDbOrThrow(event);
		const body = await event.request.json<{
			dryRun?: boolean;
			rows?: Array<ImportRowInput>;
		}>();

		const result = await importRosterMembers(
			db,
			{
				dryRun: Boolean(body.dryRun),
				rows: Array.isArray(body.rows) ? body.rows : []
			},
			createRoomNotifier(event.platform?.env, event.platform?.ctx)
		);
		return json(result);
	} catch (error) {
		if (error instanceof HttpError) {
			return json({ error: error.message }, { status: error.status });
		}
		return json({ error: 'Failed to import roster' }, { status: 500 });
	}
};
