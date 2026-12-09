import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireApiAdmin } from '$lib/server/auth/sessions';
import { getDbOrThrow } from '$lib/server/env';
import { getAttendanceReports } from '$lib/server/sheets/mirror';

export const GET: RequestHandler = async (event) => {
	const admin = requireApiAdmin(event);
	if (admin instanceof Response) {return admin;}

	const db = getDbOrThrow(event);
	const reports = await getAttendanceReports(db, {
		eventTypeId: event.url.searchParams.get('eventTypeId') || null,
		serviceId: event.url.searchParams.get('serviceId') || null,
		env: event.platform?.env
	});

	return json(reports);
};
